"use strict";

const EXPECTED_COLLECTOR_BUILD = "1.1.31";
let updateReloadPending = false;

let state = { config: { targets: [] }, logs: [], runState: null, runReport: null, runReports: {} };
const selectedOnce = new Set();
let runPreviewMode = "all";
let runPreviewMarket = "lease";
let runLaunchPending = false;
let settingsDirty = false;
function keyForTarget(target) { return String(target.key || [target.source, target.district, target.url].join("|")); }
document.getElementById("autoVersion").textContent = `v${chrome.runtime.getManifest().version}`;

const SOURCE_ORDER = ["naver", "daangn", "gongsil"];
const SOURCE_LABELS = { naver: "네이버", daangn: "당근", gongsil: "공실박스" };
const MARKET_LABELS = { lease: "상가임대", sale: "매매" };

function compatibleWorker(response = state) {
  return Boolean(response && response.backgroundBuild === EXPECTED_COLLECTOR_BUILD &&
    chrome.runtime.getManifest().version === EXPECTED_COLLECTOR_BUILD);
}

function canQueueFailed(market) {
  const run = state.runState;
  return Boolean(run && run.active && run.market === market && run.runId &&
    reportForMarket(market)?.runId === run.runId);
}

function executionBlocked(market, mode) {
  return runLaunchPending || !compatibleWorker() || Boolean(state.runState?.active &&
    !(mode === "failed" && canQueueFailed(market)));
}

function marketForTarget(target) {
  const explicit = String(target && target.tradeType || "").toLowerCase();
  if (explicit === "sale" || explicit === "lease") return explicit;
  const searchable = [target && target.key, target && target.label, target && target.marketMode,
    target && target.saleCategory].filter(Boolean).join(" ");
  if (/(?:^|[-_\s])(sale|매매)(?:$|[-_\s])|건물매매|토지매매/i.test(searchable)) return "sale";
  try {
    const url = new URL(String(target && target.url || ""));
    if (String(url.searchParams.get("tradeType") || url.searchParams.get("tradeTypes") || "").toUpperCase().split(/[,:]/).includes("A1")) return "sale";
    const filter = JSON.parse(url.searchParams.get("af") || "{}");
    if (Array.isArray(filter.tradeTypes) && filter.tradeTypes.some(value => /BUY|SALE/i.test(String(value)))) return "sale";
  } catch (_) {}
  return "lease";
}

function reportForMarket(market) {
  const saved = state.runReports && state.runReports[market];
  if (saved && Array.isArray(saved.items)) return saved;
  const latest = state.runReport;
  if (!latest || !Array.isArray(latest.items)) return null;
  const targets = Array.isArray(state.config && state.config.targets) ? state.config.targets : [];
  const items = latest.items.filter(item => {
    const target = targets.find(candidate => keyForTarget(candidate) === item.key);
    return (target ? marketForTarget(target) : latest.market || marketForTarget(item)) === market;
  });
  return items.length ? { ...latest, items } : null;
}

// The whole day's result per area; one area collected again replaces only itself.
function dayReportForMarket(market) {
  const day = state.dayReports && state.dayReports[market], latest = reportForMarket(market);
  return day && Array.isArray(day.items) && latest && day.runId === latest.runId ? day : latest;
}

function message(value) {
  document.getElementById("status").textContent = value;
}

function runtime(payload) {
  return new Promise((resolve) => chrome.runtime.sendMessage(payload, (response) => resolve(response || { ok: false })));
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function registeredTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function targetSummary(target) {
  const registered = registeredTime(target.registeredAt);
  const market = MARKET_LABELS[marketForTarget(target)];
  const execution = marketForTarget(target) === "sale" ? "수동 실행 전용" : target.enabled !== false ? "매일 자동실행" : "자동실행 꺼짐 · 수동 수집 가능";
  if (target.source === "gongsil") {
    let zoom = "";
    try { zoom = new URL(target.url).searchParams.get("zoom") || ""; } catch (_) {}
    const count = Number(target.selectedCount || 0);
    return [market, "현재 화면 전체클러스터", execution, zoom ? `확대 ${zoom}` : "", count ? `등록 ${count.toLocaleString("ko-KR")}개` : "", registered ? `${registered} 등록` : ""].filter(Boolean).join(" · ");
  }
  const district = typeof target.district === "string" ? target.district : target.district && target.district.name;
  return [market, district ? `${district} 구 단위` : "구 단위", execution, registered ? `${registered} 등록` : ""].filter(Boolean).join(" · ");
}

const STATUS_TEXT = {
  pending: "대기",
  running: "진행 중",
  retrying: "즉시 재시도",
  retry_wait: "재시도 대기",
  completed: "완료",
  deferred: "수집완료·주소보류",
  partial: "부분완료",
  failed: "실패"
};

function reportItem(target) {
  const report = reportForMarket(marketForTarget(target));
  if (!report || !Array.isArray(report.items)) return null;
  const key = String(target.key || [target.source, target.district, target.url].join("|"));
  return report.items.find((item) => item.key === key) || null;
}

function displayCounts(item, target) {
  let counts = { ...(item && item.counts || {}) };
  const source = String(item && item.source || target && target.source || "").toLowerCase();
  const daangn = /daangn|danggeun|당근/.test(source);
  const naver = /naver|네이버/.test(source);
  const terminalComplete = item && ["completed", "partial", "deferred"].includes(item.status);
  const provisionalStage = Boolean((daangn || naver) && item && item.progressStage && item.progressStage.provisional === true);
  const stage = (daangn || naver) && !terminalComplete && !provisionalStage && item && item.progressStage && typeof item.progressStage === "object"
    ? item.progressStage
    : null;
  if (stage) {
    const number = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    };
    const unchanged = number(stage.unchanged);
    const processed = number(stage.processed) + (daangn ? unchanged : 0);
    const detailProcessed = naver ? Math.max(0, processed - unchanged) : number(stage.processed);
    const progress = {
      version: 2,
      expected: number(stage.found),
      processed,
      detailProcessed,
      unchanged,
      created: number(stage.created),
      ...(stage.newSourceAdsReported === true && Number.isSafeInteger(stage.newSourceAds) && stage.newSourceAds >= 0
        ? {newSourceAds: stage.newSourceAds, newSourceAdsReported: true} : {}),
      updated: number(stage.updated),
      review: number(stage.review),
      addressDeferred: number(stage.addressMissing),
      failed: number(stage.failed),
      listComplete: false
    };
    const numericKeys = new Set([
      "expected", "processed", "detailProcessed", "unchanged",
      "created", "updated", "review", "addressDeferred", "failed", "newSourceAds"
    ]);
    Object.entries(progress).forEach(([key, value]) => {
      if (naver) counts[key] = value;
      else if (numericKeys.has(key)) counts[key] = Math.max(Number(counts[key] || 0), Number(value || 0));
      else if (key === "listComplete") counts[key] = counts[key] === true || value === true;
      else counts[key] = value;
    });
  }
  if (provisionalStage && counts.version !== 2) counts.version = 2;
  if (counts.version !== 2 && daangn) {
    // Old reports did not persist unchanged counts. Never invent a full census.
    counts.legacyDaangn = true;
    const match = String(item && item.message || "").match(/(?:주소·층 오류|주소 미확인) (\d+)건/);
    if (match) {
      counts.addressDeferred = Math.min(Number(counts.failed || 0), Number(match[1]));
      counts.failed = Math.max(0, Number(counts.failed || 0) - counts.addressDeferred);
    }
  }
  const registeredExpected = Number(target && target.selectedCount || item && item.selectedCount || 0);
  if (daangn && !counts.listComplete && !Number(counts.expected || 0) && registeredExpected > 0) {
    counts.expected = registeredExpected;
    counts.registeredExpected = true;
    counts.legacyDaangn = false;
  }
  return counts;
}

function countText(item, target) {
  const counts = displayCounts(item, target);
  const parts = [];
  if (counts.legacyDaangn) {
    parts.push(`이전 기록: 대상 ${Number(counts.expected || 0).toLocaleString("ko-KR")} · 상세 처리 ${Number(counts.processed || 0).toLocaleString("ko-KR")}건`);
  } else if (Number(counts.expected || 0)) {
    parts.push(`${Number(counts.processed || 0).toLocaleString("ko-KR")} / ${Number(counts.expected).toLocaleString("ko-KR")}건 확인${counts.registeredExpected ? " (등록 기준)" : ""}`);
  } else if (Number(counts.processed || 0)) {
    parts.push(`${Number(counts.processed).toLocaleString("ko-KR")}건 확인`);
  } else if (counts.version === 2) {
    parts.push(counts.listComplete ? "목록 0건 · 확인 0건" : "목록 0건 · 확인 0건 (집계 전)");
  }
  if (counts.newSourceAdsReported === true && Number.isSafeInteger(counts.newSourceAds) && counts.newSourceAds >= 0) {
    parts.push(`신규광고 ${counts.newSourceAds.toLocaleString("ko-KR")}건`);
  }
  if (Number(counts.created || 0)) parts.push(`통합신규 ${Number(counts.created).toLocaleString("ko-KR")}`);
  if (Number(counts.updated || 0)) parts.push(`변경 ${Number(counts.updated).toLocaleString("ko-KR")}`);
  if (Number(counts.review || 0)) parts.push(`검증 ${Number(counts.review).toLocaleString("ko-KR")}`);
  if (Number(counts.unchanged || 0)) parts.push(`기존 동일 ${Number(counts.unchanged).toLocaleString("ko-KR")}`);
  if (Number(counts.addressDeferred || 0)) parts.push(`주소 보류 ${Number(counts.addressDeferred).toLocaleString("ko-KR")}`);
  if (Number(counts.failed || 0)) parts.push(`오류 ${Number(counts.failed).toLocaleString("ko-KR")}`);
  if (counts.presenceReported) {
    if (counts.presenceTrackingIssue) parts.push("종료판정보류");
    else if (counts.presenceScopeEstablished) parts.push("비교기준저장");
    else if (counts.presenceTracking) parts.push(`원본광고 미노출 ${Number(counts.deactivated || 0).toLocaleString("ko-KR")}건`);
    if (Number(counts.adsReappeared || 0)) parts.push(`원본광고 재등장 ${Number(counts.adsReappeared).toLocaleString("ko-KR")}건`);
  }
  return parts.join(" · ");
}

function statusDetail(item, target) {
  if (!item) return "아직 실행 기록 없음";
  const counts = countText(item, target);
  const at = item.finishedAt || item.startedAt || item.updatedAt;
  const time = at ? registeredTime(at) : "";
  const display = displayCounts(item, target);
  const detail = display.legacyDaangn && display.addressDeferred
    ? "정확한 지번 미제공 · 지도 등록 보류" + (display.failed ? " · 조회·저장 실패도 확인 필요" : "")
    : item.message;
  const help = item && item.status === "failed" ? failureGuidance(item) : "";
  return [counts, detail, help, time].filter(Boolean).join(" · ");
}

function failureGuidance(item) {
  const message = String(item.terminalCode || "") + " " + String(item.message || "");
  if (/provider_auth|401|403|로그인|보안키|승인되지/.test(message)) return "조치: 공급처 로그인과 수집 승인을 먼저 확인하세요.";
  if (/provider_schema|provider_persisted_query|GraphQL|스키마|최신 수집기/.test(message)) return "조치: 공급처 API·수집기 업데이트 확인 후 다시 실행하세요.";
  if (/주소|지번/.test(message)) return "조치: 원본에서 정확한 주소 확인이 필요합니다.";
  return "조치: 연결 상태를 확인한 뒤 실패한 지역만 다시 실행할 수 있습니다.";
}

function reportStatus(item) {
  const counts = displayCounts(item);
  if (item && item.status === "deferred") return "수집완료·주소보류";
  return item && item.status === "partial" && counts.version === 2 && counts.listComplete &&
    counts.addressDeferred > 0 && !counts.failed ? "완료·주소보류" : STATUS_TEXT[item && item.status] || "대기";
}

const DISTRICTS = ["유성구", "서구", "중구", "동구", "대덕구"];
const REASONS = {
  login: ["로그인이 풀렸어요", "전용 수집 창에서 이 사이트에 로그인한 뒤 다시 수집해 주세요."],
  blocked: ["사이트가 접속을 막았어요", "전용 수집 창에서 이 사이트가 열리는지, 로그인되어 있는지 확인해 주세요."],
  site_changed: ["사이트 방식이 바뀌어 읽지 못했어요", "수집기를 고쳐야 합니다. 이 화면을 캡처해 알려 주세요."],
  not_ready: ["사이트 화면이 늦게 열렸어요", "잠시 뒤 다시 수집해 주세요."],
  count_changed: ["수집 중에 매물 수가 바뀌었어요", "매물은 저장했습니다. 내려간 광고만 다음 수집에서 다시 확인합니다."],
  server_busy: ["서버가 붐벼 저장이 늦어졌어요", "잠시 뒤 다시 수집해 주세요."],
  save_failed: ["일부 매물을 저장하지 못했어요", "덜 된 곳만 다시 수집하면 이어서 저장합니다."],
  presence_unverified: ["내려간 광고를 확인하지 못했어요", "매물은 저장했습니다. 다음 수집에서 다시 확인합니다."],
  tab_closed: ["수집 창이 닫혔어요", "수집하는 동안에는 전용 수집 창을 닫지 말아 주세요."],
  timeout: ["너무 오래 걸려 멈췄어요", "덜 된 곳만 다시 수집해 주세요."],
  network: ["인터넷 연결이 끊겼어요", "연결을 확인한 뒤 다시 수집해 주세요."],
  unknown: ["끝까지 수집하지 못했어요", "덜 된 곳만 다시 수집해 주세요."]
};
const BOARD_STATUS = {
  completed: ["완료", "done"], deferred: ["완료", "done"], running: ["수집 중", "now"], retrying: ["수집 중", "now"],
  retry_wait: ["곧 다시", "now"], pending: ["대기", "wait"], partial: ["일부만", "check"], failed: ["안 됨", "fail"], skipped: ["안 함", "wait"]
};
const number = value => Number(value || 0).toLocaleString("ko-KR");
const dayKey = value => new Date(value).toLocaleDateString("sv-SE");
const clockText = value => new Date(value).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
const dayText = value => new Date(value).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" });

function boardMarket() {
  return state.runState && state.runState.active && state.runState.market === "sale" ? "sale" : "lease";
}

function targetDistrict(target) {
  const name = target && (typeof target.district === "string" ? target.district : target.district && target.district.name);
  return DISTRICTS.find(value => String(name || "").includes(value)) ||
    DISTRICTS.find(value => String(target && target.label || "").includes(value)) || "";
}

// Everything the first screen says comes from the saved run report. Unknown
// stays unknown: a missing count is never shown as zero.
function todaySummary(now = Date.now()) {
  const market = boardMarket();
  const run = state.runState && state.runState.active ? state.runState : null;
  const latest = reportForMarket(market);
  const active = Boolean(run && latest && latest.active !== false);
  const dayReport = dayReportForMarket(market);
  const report = active ? latest : dayReport;
  const items = report ? report.items : [];
  const dayItems = dayReport ? dayReport.items : [];
  const config = state.config || {};
  const targets = (config.targets || []).filter(target => marketForTarget(target) === market &&
    (market === "sale" || target.enabled !== false || dayItems.some(item => item.key === keyForTarget(target))));
  const isToday = Boolean(report && report.startedAt && dayKey(report.startedAt) === dayKey(now));
  const settled = items.filter(item => ["completed", "deferred", "partial", "failed", "skipped"].includes(item.status)).length;
  const stopped = items.some(item => item.stoppedByUser);
  const problems = items.filter(item => ["failed", "partial"].includes(item.status) && !item.stoppedByUser);
  const urgent = problems.filter(item => !["count_changed", "presence_unverified"].includes(item.reason));
  const retry = items.filter(item => ["failed", "partial"].includes(item.status)).length;
  const label = market === "sale" ? "매매" : "상가임대";
  const period = report && report.startedAt ? `${isToday ? "오늘" : dayText(report.startedAt)} ${clockText(report.startedAt)}` +
    (report.finishedAt ? `부터 ${dayKey(report.finishedAt) !== dayKey(report.startedAt) ? dayText(report.finishedAt) + " " : ""}${clockText(report.finishedAt)}까지` : "에 시작") : "";
  const [hour, minute] = String(config.schedule || "11:00").split(":").map(Number);
  const due = new Date(now).setHours(hour, minute, 0, 0);
  const missed = targets.filter(target => !items.some(item => item.key === keyForTarget(target) && item.status !== "skipped")).length;
  let title = "", detail = "", tone = "calm";
  if (run && run.stopRequestedAt) {
    title = "수집을 멈추고 있어요"; detail = "저장 중인 매물까지만 마치고 멈춥니다."; tone = "now";
  } else if (active) {
    const target = (run.targets || [])[Number(run.index || 0)];
    title = run.phase === "retry-wait" ? "잠시 쉬었다가 이어서 수집해요" : `${label} 매물을 수집하고 있어요`;
    detail = run.phase === "retry-wait" && Number(run.retryAt) ? `${clockText(run.retryAt)}에 덜 된 곳부터 다시 시작합니다.`
      : `${target && target.label || "다음 지역 준비 중"}`;
    tone = "now";
  } else if (isToday && settled < items.length) {
    title = "오늘 수집이 중간에 멈췄어요"; detail = `${items.length}곳 중 ${settled}곳까지 확인했습니다. '지금 전체 수집'을 누르면 다시 시작합니다.`; tone = "check";
  } else if (isToday) {
    title = stopped ? "오늘 수집을 중지했어요" : urgent.length ? `수집은 끝났고, ${retry}곳이 덜 됐어요` : missed ? `${label} ${targets.length}곳 중 ${targets.length - missed}곳만 수집했어요` : "오늘 수집이 잘 끝났어요";
    detail = period + (missed && market === "lease" && config.enabled && now < due ? `. 전체 수집은 ${clockText(due)}에 시작합니다.` : ""); tone = stopped || missed && !urgent.length ? "calm" : urgent.length ? "check" : "done";
  } else if (!config.enabled) {
    title = "매일 자동수집이 꺼져 있어요"; detail = "켜려면 아래 '자동수집 시간과 설정'을 열어 주세요."; tone = "check";
  } else {
    // Windows starts the run within a few minutes of the set time.
    const late = now > due + 10 * 60000;
    title = late ? "오늘 수집이 아직 시작되지 않았어요" : `오늘 ${clockText(due)}에 자동으로 시작해요`;
    detail = late ? "PC가 꺼져 있었을 수 있습니다. 바로 하려면 '지금 전체 수집'을 눌러 주세요."
      : report ? "아래는 지난 수집 결과입니다." : "아직 수집한 기록이 없습니다.";
    tone = late ? "check" : "calm";
  }
  const counts = dayItems.map(item => ({ item, value: displayCounts(item) }));
  const known = counts.filter(({ value }) => value.newSourceAdsReported === true && Number.isSafeInteger(value.newSourceAds));
  const judged = counts.filter(({ value }) => value.presenceTracking && !value.presenceTrackingIssue && !value.presenceScopeEstablished);
  const sum = (rows, key) => rows.reduce((total, { value }) => total + Number(value[key] || 0), 0);
  const note = (rows) => rows.length && rows.length < dayItems.length ? `${dayItems.length}곳 중 ${rows.length}곳 기준` : "";
  return { market, label, active, stopping: Boolean(run && run.stopRequestedAt), isToday, title, detail, tone, items, dayItems, rerun: Boolean(dayReport && dayReport.rerun), targets, settled, retry, problems, period,
    numbers: [
      { label: "확인한 매물", value: dayItems.length ? number(sum(counts, "processed")) : "기록 없음", note: "" },
      { label: "새로 들어온 매물", value: known.length ? number(sum(known, "newSourceAds")) : "기록 없음", note: note(known) },
      { label: "내려간 광고", value: judged.length ? number(sum(judged, "deactivated")) : "기록 없음", note: note(judged) }
    ] };
}

// A simplified drawing of the five districts: outline, then where the name goes.
const DISTRICT_SHAPES = {
  유성구: ["M20 90 110 20 190 40 185 110 150 150 150 210 90 250 40 200Z", 100, 130],
  서구: ["M150 150 185 110 215 165 195 210 205 290 160 345 110 310 90 250 150 210Z", 153, 258],
  중구: ["M215 165 262 200 285 270 250 330 205 290 195 210Z", 239, 240],
  동구: ["M270 140 300 70 375 100 385 230 330 330 285 270 262 200 215 165Z", 324, 180],
  대덕구: ["M190 40 270 10 300 70 270 140 215 165 185 110Z", 240, 80]
};

// Colours the districts from the same states as the table, never from a guess.
// The drawing stays in the page so that only a district that changed moves.
function renderMap(statesOf) {
  const map = document.getElementById("todayMap");
  if (!map.children.length) {
    map.innerHTML = DISTRICTS.map((name, i) => `<path d="${DISTRICT_SHAPES[name][0]}" style="--i:${i}"/>`).join("") + '<path class="now-line" d=""/>' +
      DISTRICTS.map(name => `<text x="${DISTRICT_SHAPES[name][1]}" y="${DISTRICT_SHAPES[name][2]}">${name}<tspan x="${DISTRICT_SHAPES[name][1]}" dy="19"></tspan></text>`).join("");
  }
  const areas = map.querySelectorAll("path:not(.now-line)"), words = map.querySelectorAll("text");
  let current = "";
  const said = DISTRICTS.map((name, i) => {
    const states = statesOf(name), of = tone => states.find(state => state.tone === tone), done = states.filter(state => state.tone === "done");
    const shown = of("now") || of("fail") || of("check");
    const text = !states.length ? "등록 안 됨" : shown ? `${shown.site} ${shown.text}` : done.length === states.length ? "완료" : done.length ? `${done[0].site} 완료` : states[0].text;
    const fill = !states.length ? "none" : of("fail") ? "fail" : of("check") ? "check" : done.length === states.length ? "full" : done.length ? "half" : "wait";
    if (of("now")) current = name;
    if (areas[i].dataset.fill !== fill) areas[i].dataset.fill = fill;
    if (words[i].dataset.fill !== fill) words[i].dataset.fill = fill;
    const small = words[i].querySelector("tspan");
    if (small.textContent !== text) small.textContent = text;
    return `${name} ${text}`;
  });
  const line = map.querySelector(".now-line"), path = current ? DISTRICT_SHAPES[current][0] : "";
  if ((line.getAttribute("d") || "") !== path) line.setAttribute("d", path);
  map.setAttribute("aria-label", "대전 다섯 구의 수집 상태: " + said.join(", "));
}

function renderToday() {
  const view = todaySummary();
  const byId = id => document.getElementById(id);
  byId("todayDate").textContent = dayText(Date.now());
  byId("todayTitle").textContent = view.title;
  byId("todayDetail").textContent = view.detail;
  document.querySelector(".today").dataset.tone = view.tone;
  const progress = byId("todayProgress");
  progress.hidden = !view.active;
  progress.max = Math.max(1, view.items.length);
  progress.value = view.settled;
  if (view.active) byId("todayDetail").textContent += ` · ${view.items.length}곳 중 ${view.settled}곳 끝`;
  const run = byId("todayRun");
  run.textContent = view.stopping ? "멈추는 중" : view.active ? "수집 중지" : "지금 전체 수집";
  run.classList.toggle("primary", !view.active);
  run.classList.toggle("danger", view.active);
  run.disabled = view.active ? view.stopping || !compatibleWorker() : executionBlocked("lease", "all") || !view.targets.length;
  const retry = byId("todayRetry");
  retry.textContent = view.retry ? `덜 된 ${view.retry}곳만 다시` : "다시 수집할 곳 없음";
  retry.disabled = !view.retry || view.stopping || executionBlocked(view.market, "failed");
  byId("todayNumbers").innerHTML = view.numbers.map(row => `<div><dt>${row.label}</dt><dd${/\d/.test(row.value) ? "" : ' class="none"'}>${row.value}</dd>${row.note ? `<small>${row.note}</small>` : ""}</div>`).join("");

  const statusOf = new Map(view.dayItems.concat(view.active ? view.items : []).map(item => [item.key, item]));
  // Two registrations can share a cell; show the one that needs a look.
  const stateOf = targets => {
    const order = ["fail", "check", "now", "wait", "done"];
    return targets.map(target => BOARD_STATUS[(statusOf.get(keyForTarget(target)) || { status: view.dayItems.length && !(view.active && view.items.some(item => item.key === keyForTarget(target))) ? "skipped" : "pending" }).status] || BOARD_STATUS.pending)
      .sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]))[0];
  };
  const cell = targets => {
    if (!targets.length) return '<td class="empty-cell"><span aria-label="등록 안 됨">–</span></td>';
    const [text, tone] = stateOf(targets);
    return `<td><span class="mark mark-${tone}">${text}</span></td>`;
  };
  renderMap(name => SOURCE_ORDER.filter(source => source !== "gongsil").map(source => {
    const mine = view.targets.filter(target => target.source === source && targetDistrict(target) === name);
    if (!mine.length) return null;
    const [text, tone] = stateOf(mine);
    return { site: SOURCE_LABELS[source], text, tone };
  }).filter(Boolean));
  const rows = SOURCE_ORDER.filter(source => source !== "gongsil").map(source => {
    const mine = view.targets.filter(target => target.source === source);
    return `<tr><th scope="row">${SOURCE_LABELS[source]}</th>${DISTRICTS.map(name => cell(mine.filter(target => targetDistrict(target) === name))).join("")}</tr>`;
  }).join("");
  byId("todayBoard").innerHTML = `<table><caption>${view.label} ${view.isToday || view.active ? "오늘 수집" : view.period ? "지난 수집 · " + escapeHtml(view.period) : "수집할 곳"}</caption>
    <thead><tr><td></td>${DISTRICTS.map(name => `<th scope="col">${name}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
    <p>${view.rerun ? "다시 수집한 곳은 마지막 결과를 보여줍니다. " : ""}공실박스는 자동으로 돌지 않습니다. 공실박스 지도에서 직접 실행해 주세요.</p>`;

  const groups = new Map();
  for (const item of view.problems) {
    const reason = REASONS[item.reason] ? item.reason : "unknown";
    const key = (["login", "blocked"].includes(reason) ? item.source : "") + reason;
    if (!groups.has(key)) groups.set(key, { reason, items: [] });
    groups.get(key).items.push(item);
  }
  byId("todayTodo").innerHTML = groups.size ? `<h3>확인할 일</h3><ul>${[...groups.values()].map(({ reason, items }) =>
    `<li><b>${escapeHtml(items.map(item => item.label || SOURCE_LABELS[item.source] || item.source).join(", "))}</b><span>${REASONS[reason][0]}. ${REASONS[reason][1]}</span></li>`).join("")}</ul>` : "";
}

function askConfirm({ title, text, ok }) {
  const dialog = document.getElementById("confirmDialog");
  document.getElementById("confirmTitle").textContent = title;
  document.getElementById("confirmText").textContent = text;
  document.getElementById("confirmOk").textContent = ok;
  dialog.returnValue = "cancel";
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true }));
}

function openRunPreview(market, mode) {
  if (!compatibleWorker()) return message("실행기 버전 확인 필요 · 전용 수집 브라우저를 재시작한 뒤 실행해 주세요.");
  runPreviewMarket = market;
  runPreviewMode = mode;
  if (!previewRows().length) return message(`${MARKET_LABELS[market]}: ` +
    (mode === "failed" ? "실패·부분완료 대상이 없습니다." : mode === "selected" ? "이번에 수집할 대상을 체크해 주세요." : "등록된 수집 대상이 없습니다."));
  document.getElementById("runPreview").showModal();
}

function renderDiagnostics(item) {
  const rows = item && Array.isArray(item.diagnostics) ? item.diagnostics : [];
  if (!rows.length) return "";
  return `<details class="target-diagnostics"><summary>보류·실패 내역 (최근 ${rows.length}건)</summary>
    <p>정확한 번지 없는 원본은 보존하며 지도 등록은 보류합니다. 다음 수집에서 다시 확인합니다. 아래는 재시도 중 발생한 오류도 포함한 최근 기록입니다.</p>
    <ul>${rows.map(row => {
      const id = String(row.sourceId || "");
      const label = /^\d+$/.test(id)
        ? `<a href="https://realty.daangn.com/?article_id=%22${id}%22&amp;panel_stack=article" target="_blank" rel="noopener noreferrer">당근 ${id} ↗</a>`
        : escapeHtml(id || "번호 미확인");
      return `<li>${label} · ${escapeHtml(row.message || "확인 필요")}</li>`;
    }).join("")}</ul></details>`;
}

function renderRunSummary(report = state.runReport) {
  if (!report || !Array.isArray(report.items)) {
    return '<div class="run-summary-empty">아직 실행 기록이 없습니다. 이 거래유형의 수집 결과만 여기에 표시됩니다.</div>';
  }
  const counts = report.items.reduce((output, item) => {
    const normalizedStatus = reportStatus(item) === "완료·주소보류" ? "deferred" : item.status;
    output[normalizedStatus] = Number(output[normalizedStatus] || 0) + 1;
    return output;
  }, {});
  const finished = Number(counts.completed || 0) + Number(counts.partial || 0);
  const deferred = Number(counts.deferred || 0);
  const skipped = Number(counts.skipped || 0);
  const processed = finished + deferred + skipped;
  const running = Number(counts.running || 0) + Number(counts.retrying || 0);
  const waiting = Number(counts.pending || 0) + Number(counts.retry_wait || 0);
  const failed = Number(counts.failed || 0);
  const presence = report.items.reduce((output, item) => {
    const value = displayCounts(item);
    if (!value.presenceReported) return output;
    output.reported += 1;
    if (value.presenceTracking && !value.presenceTrackingIssue && !value.presenceScopeEstablished) output.tracked += 1;
    output.ended += Number(value.deactivated || 0);
    output.reappeared += Number(value.adsReappeared || 0);
    if (value.presenceTrackingIssue) output.deferred += 1;
    else if (value.presenceScopeEstablished) output.baselines += 1;
    return output;
  }, {reported: 0, tracked: 0, ended: 0, reappeared: 0, deferred: 0, baselines: 0});
  const presenceSummary = [presence.tracked ? `원본광고 미노출 ${presence.ended.toLocaleString("ko-KR")}건` : "",
    presence.reappeared ? `원본광고 재등장 ${presence.reappeared.toLocaleString("ko-KR")}건` : "",
    presence.baselines ? `비교기준저장 ${presence.baselines}개 범위` : "",
    presence.deferred ? `종료판정보류 ${presence.deferred}개 범위` : ""].filter(Boolean).join(" · ");
  return `<div class="run-summary-grid">
    <span><b>${report.active ? "수집 실행 중" : "최근 실행 결과"}</b><small>${registeredTime(report.startedAt)}</small></span>
    <span><b>${processed} / ${report.items.length}개 처리 종료</b><small>정상 ${Number(counts.completed || 0)} · 주소보류 ${deferred} · 부분 ${Number(counts.partial || 0)}${skipped ? ` · 제외 ${skipped}` : ""}</small></span>
    <span><b>${running}개 진행</b><small>${waiting}개 대기</small></span>
    <span class="${failed ? "has-failure" : ""}"><b>${failed}개 실패</b><small>${failed ? "실패 내역 확인" : counts.partial ? "부분완료 내역 확인" : deferred ? "주소보류 검토 가능" : report.active ? "진행 중" : "정상"}</small></span>
  </div>${presenceSummary ? `<div class="run-summary-presence">${presenceSummary}</div>` : ""}`;
}

function portableTarget(target) {
  return {
    source: target.source,
    key: target.key,
    label: target.label,
    url: target.url,
    district: target.district,
    selectionMode: target.selectionMode,
    selectedCount: target.selectedCount,
    mode: target.mode,
    tradeType: target.tradeType,
    marketMode: target.marketMode,
    saleCategory: target.saleCategory,
    enabled: marketForTarget(target) === "lease" && target.enabled !== false,
    registeredAt: target.registeredAt
  };
}

function renderTarget(target, index) {
  const item = reportItem(target);
  const status = item ? item.status : "pending";
  const schedule = marketForTarget(target) === "lease"
    ? `<label><input type="checkbox" data-toggle="${index}" ${target.enabled !== false ? "checked" : ""}>매일 자동실행</label>`
    : '<span class="manual-only">자동수집 안 함</span>';
  return `<div class="item target-item" data-report-key="${escapeHtml(String(target.key || index))}">
    <div class="target-state state-${escapeHtml(status)}"><span>${escapeHtml(reportStatus(item))}</span></div>
    <div class="item-info" title="${escapeHtml(target.url)}"><b>${escapeHtml(target.label || target.source)}</b><small class="target-result">${escapeHtml(statusDetail(item, target))}</small><small class="target-registration">${escapeHtml(targetSummary(target))}</small>${renderDiagnostics(item)}</div>
    <div class="item-actions"><label><input type="checkbox" data-once="${index}" ${selectedOnce.has(keyForTarget(target)) ? "checked" : ""}>이번에 수집</label>${schedule}<button data-remove="${index}">삭제</button></div>
  </div>`;
}

function renderSourceGroups(indexed, market) {
  if (!indexed.length) return `<div class="empty">등록된 ${MARKET_LABELS[market]} 대상이 없습니다. 공급처에서 거래유형을 선택한 뒤 수집 대상으로 등록해 주세요.</div>`;
  const sources = SOURCE_ORDER.concat([...new Set(indexed.map(({ target }) => target.source).filter((source) => !SOURCE_ORDER.includes(source)))]);
  return `<div class="target-groups">${sources.map((source) => {
    const items = indexed.filter(({ target }) => target.source === source);
    if (!items.length) return "";
    const scheduled = market === "lease" ? ` · ${items.filter(({ target }) => target.enabled !== false).length}개 자동실행 선택` : " · 수동 전용";
    return `<div class="target-group"><div class="target-group-title"><h3>${escapeHtml(SOURCE_LABELS[source] || source)}</h3><span>${items.length}개 등록${scheduled}</span></div><div class="target-group-list">${items.map(({ target, index }) => renderTarget(target, index)).join("")}</div></div>`;
  }).join("")}</div>`;
}

function renderTargets(targets) {
  const indexed = targets.map((target, index) => ({ target, index }));
  const busy = runLaunchPending || !compatibleWorker() || Boolean(state.runState && state.runState.active);
  return ["lease", "sale"].map(market => {
    const items = indexed.filter(({ target }) => marketForTarget(target) === market);
    const label = MARKET_LABELS[market];
    const selected = items.filter(({ target }) => selectedOnce.has(keyForTarget(target))).length;
    const schedule = market === "lease"
      ? state.config.enabled ? `매일 ${escapeHtml(state.config.schedule || "11:00")} 자동실행` : "매일 자동실행 꺼짐"
      : "수동 실행 전용 · 자동수집 안 함";
    const hint = market === "lease"
      ? "매일 자동실행에 체크한 대상만 예약 수집합니다. 아래 버튼으로는 자동실행 설정과 관계없이 상가임대만 수동 수집합니다."
      : "등록한 매매 대상은 보관만 합니다. 아래 버튼을 눌렀을 때만 실행하며 상가임대는 함께 실행하지 않습니다. 건물·토지는 수집한 매물의 유형에 따라 분류됩니다.";
    return `<section class="market-panel market-${market}" data-market="${market}" aria-labelledby="marketTitle-${market}">
      <div class="section-title market-heading"><div><h2 id="marketTitle-${market}">${label} 수집 <span class="market-count">${items.length}개 등록</span></h2><p>${hint}</p></div><span class="market-schedule">${schedule}</span></div>
      <div class="market-actions">
        <button class="primary" data-run-market="${market}" data-run-mode="all" ${busy ? "disabled" : ""}>${label} 전체 수집</button>
        <button data-run-market="${market}" data-run-mode="selected" ${busy ? "disabled" : ""}>${label} 선택만 수집</button>
        <button data-run-market="${market}" data-run-mode="failed" ${executionBlocked(market, "failed") ? "disabled" : ""}>${label} 실패·부분완료 재수집</button>
        <span class="selection-count" data-selection-market="${market}" aria-live="polite">이번에 수집 ${selected}개 선택</span>
      </div>
      <div class="market-panel-summary run-summary">${renderRunSummary(reportForMarket(market))}</div>
      <div class="market-targets">${renderSourceGroups(items, market)}</div>
    </section>`;
  }).join("");
}

function render() {
  const config = state.config || {};
  if (!settingsDirty) {
    document.getElementById("enabled").checked = Boolean(config.enabled);
    document.getElementById("schedule").value = config.schedule || "11:00";
    document.getElementById("closeTabs").checked = config.closeTabs !== false;
    document.getElementById("notifyComplete").checked = config.notifyComplete === true;
    document.getElementById("notifyPartial").checked = config.notifyPartial !== false;
    document.getElementById("notifyFailure").checked = config.notifyFailure !== false;
  }
  const ready = state.readiness || {};
  const windows = ready.windowsCheckedAt ? `Windows ${ready.windowsSchedule || "시각 미확인"} · ${ready.windowsTaskState} · ${registeredTime(ready.windowsCheckedAt)} 확인` : "Windows 실제 예약 미확인";
  const mismatch = ready.schedule && ready.windowsSchedule && ready.schedule !== ready.windowsSchedule;
  document.getElementById("scheduleReadiness").textContent =
    `상가임대 다음 자동실행: ${ready.nextAlarmAt ? registeredTime(ready.nextAlarmAt) : "미확인/꺼짐"} · ${windows}` +
    (mismatch ? " · ⚠ 예약 시각 불일치: Windows 설치 도구에서 같은 시각으로 갱신 필요" : "") +
    (ready.windowsCheckedAt && Date.now() - ready.windowsCheckedAt > 86400000 ? " · Windows 확인이 하루 이상 지남" : "") +
    (state.reportPending ? " · 서버 보고 전송 대기(다음 공급처 연결에서 재시도)" : "");
  const targets = Array.isArray(config.targets) ? config.targets : [];
  document.getElementById("runConfirmed").disabled = executionBlocked(runPreviewMarket, runPreviewMode);
  const targetList = document.getElementById("targets");
  const openDetails = new Set([...targetList.querySelectorAll(".target-item")]
    .filter(node => node.querySelector("details[open]"))
    .map(node => node.dataset.reportKey));
  targetList.innerHTML = renderTargets(targets);
  targetList.querySelectorAll(".target-item").forEach(node => {
    const details = node.querySelector("details");
    if (details && openDetails.has(node.dataset.reportKey)) details.open = true;
  });
  const logs = Array.isArray(state.logs) ? state.logs.slice(0, 30) : [];
  document.getElementById("logs").classList.add("log-list");
  document.getElementById("logs").innerHTML = logs.length ? logs.map((log) => `
    <div class="item"><div class="item-info"><b class="${escapeHtml(log.level)}">${escapeHtml(log.message)}</b><small>${escapeHtml(new Date(log.at).toLocaleString("ko-KR"))}</small></div></div>`).join("") : '<div class="empty">실행 기록이 없습니다.</div>';
  renderDeferredReview();
  renderToday();
}

function renderDeferredReview() {
  const host = document.getElementById("deferredReview");
  if (!host) return;
  const rows = [];
  let deferredTotal = 0;
  const reports = ["lease", "sale"].map(market => ({ market, report: reportForMarket(market) }));
  reports.forEach(({ market, report }) => (report && Array.isArray(report.items) ? report.items : []).forEach((item) => {
    const counts = displayCounts(item);
    if (!Number(counts.addressDeferred || 0)) return;
    deferredTotal += Number(counts.addressDeferred || 0);
    (Array.isArray(item.diagnostics) ? item.diagnostics : []).forEach((row) => {
      if (!/지번주소 없음|주소/.test(String(row.message || ""))) return;
      rows.push({ target: `${MARKET_LABELS[market]} · ${item.label || item.source}`, sourceId: row.sourceId, message: row.message });
    });
  }));
  if (!deferredTotal) {
    host.innerHTML = '<div class="empty">현재 지번 보류 매물이 없습니다.</div>';
    return;
  }
  if (!rows.length) {
    host.innerHTML = `<div class="deferred-summary"><b>전체 ${deferredTotal.toLocaleString("ko-KR")}건</b><span>이전 기록에는 개별 매물번호가 없어 다음 수집 때 사유 목록이 채워집니다.</span></div>`;
    return;
  }
  host.innerHTML = `<div class="deferred-summary"><b>전체 ${deferredTotal.toLocaleString("ko-KR")}건</b><span>최근 사유 ${rows.length.toLocaleString("ko-KR")}건 표시 · 원본은 보존되어 다음 수집에서 다시 확인됩니다.</span></div><div class="deferred-list">${rows.map((row) => {
    const id = String(row.sourceId || "");
    const link = /^\d+$/.test(id)
      ? `<a href="https://realty.daangn.com/?article_id=%22${escapeHtml(id)}%22&amp;panel_stack=article" target="_blank" rel="noopener noreferrer">당근 ${escapeHtml(id)} ↗</a>`
      : escapeHtml(id || "번호 미확인");
    return `<div><b>${escapeHtml(row.target)}</b><span>${link} · ${escapeHtml(row.message || "확인 필요")}</span></div>`;
  }).join("")}</div>`;
}

function currentRunStatus(response) {
  const runState = response && response.runState;
  if (!runState || !runState.active) return "준비됨";
  const targets = Array.isArray(runState.targets) ? runState.targets : [];
  const index = Math.max(0, Math.min(Number(runState.index || 0), Math.max(0, targets.length - 1)));
  const target = targets[index];
  const label = target && (target.label || SOURCE_LABELS[target.source] || target.source);
  const position = targets.length ? `${index + 1}/${targets.length}` : "";
  const phaseLabels = {
    loading: "수집 화면 여는 중",
    "starting-collector": "실제 수집 시작 확인 중",
    collecting: "수집 실행 중",
    starting: "실행 준비 중",
    resuming: "중단 지점 복구 중",
    "between-targets": "다음 지역 연결 중",
    "retry-wait": "재시도 대기",
    retrying: "즉시 재시도 중"
  };
  const phase = phaseLabels[runState.phase] || "실행 상태 확인 필요";
  const progressAt = Number(runState.lastProgressAt || runState.runtimeStartedAt || runState.targetStartedAt || runState.phaseEnteredAt || runState.startedAt || 0);
  const progressAge = progressAt ? Math.max(0, Math.floor((Date.now() - progressAt) / 60000)) : null;
  const progress = String(runState.progressMessage || "").trim();
  const stage = runState.progressStage && typeof runState.progressStage === "object" ? runState.progressStage : null;
  const stageText = stage ? `${stage.label || "수집"} ${Number(stage.percent || 0)}%` : "";
  const market = MARKET_LABELS[runState.market || marketForTarget(target)];
  if (runState.phase === "retry-wait") {
    const retryAt = Number(runState.retryAt || 0);
    const remaining = retryAt - Date.now();
    const retryText = Number.isFinite(retryAt) && retryAt > 0
      ? `다음 재시도 ${new Date(retryAt).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit"
      })} · ${remaining > 0 ? `약 ${Math.ceil(remaining / 60000)}분 후` : "실행 재개 확인 중"}`
      : "재시도 시각 확인 중";
    return [market, phase, position, label, retryText, progress, stageText].filter(Boolean).join(" · ");
  }
  return [market, phase, position, label, progress,
    stageText,
    progressAge === null ? "" : progressAge ? `마지막 진행 ${progressAge}분 전` : "방금 진행 확인"
  ].filter(Boolean).join(" · ");
}

async function load() {
  const response = await runtime({ type: "JS_AUTO_GET_STATE" });
  if (response.ok) state = response;
  render();
  const workerMismatch = response.ok && !compatibleWorker(response);
  // Never unload a collector in progress or discard settings being edited.
  // A saved retry-wait with no owned tab and a future alarm has no active
  // provider request. Do not reload from an expired/missing retry snapshot.
  // An old manifest and old worker can agree while both differ from this file.
  if (workerMismatch && chrome.runtime.getManifest().version !== EXPECTED_COLLECTOR_BUILD &&
      !updateReloadPending && !settingsDirty && (!(response.runState && response.runState.active) ||
        response.runState.phase === "retry-wait" && response.runState.currentTabId === null &&
        Number(response.runState.retryAt) > Date.now() + 10000)) {
    const key = "js-auto-reload-" + EXPECTED_COLLECTOR_BUILD;
    let attempted = false;
    try { attempted = !!sessionStorage.getItem(key); sessionStorage.setItem(key, "1"); } catch (_) {}
    if (!attempted) {
      updateReloadPending = true;
      message("수집 종료 또는 재시도 대기를 확인했습니다. 저장 지점을 유지하고 새 실행기를 적용합니다.");
      chrome.runtime.reload();
      return;
    }
  }
  message(response.ok ? (workerMismatch ? "이전 실행기 사용 중 · 전용 수집 브라우저 재시작 필요 · " : "") + currentRunStatus(response) : "연결 오류");
}

document.getElementById("save").addEventListener("click", async () => {
  state.config.enabled = document.getElementById("enabled").checked;
  state.config.schedule = document.getElementById("schedule").value || "11:00";
  state.config.closeTabs = document.getElementById("closeTabs").checked;
  state.config.notifyComplete = document.getElementById("notifyComplete").checked;
  state.config.notifyPartial = document.getElementById("notifyPartial").checked;
  state.config.notifyFailure = document.getElementById("notifyFailure").checked;
  const response = await runtime({ type: "JS_AUTO_SAVE_CONFIG", config: state.config });
  if (response.ok) { state.config = response.config; settingsDirty = false; }
  message(response.ok ? "저장 완료" : "저장 실패");
  render();
});

function previewRows() {
  const targets = Array.isArray(state.config.targets) ? state.config.targets.filter(target => marketForTarget(target) === runPreviewMarket).filter(target => {
    if (runPreviewMode === "selected") return selectedOnce.has(keyForTarget(target));
    const source = state.runState && state.runState.active ? reportForMarket(runPreviewMarket) : dayReportForMarket(runPreviewMarket);
    const previous = source && source.items.find(item => item.key === keyForTarget(target));
    return runPreviewMode !== "failed" || previous && ["failed", "partial"].includes(previous.status);
  }) : [];
  const body = document.getElementById("runPreviewBody");
  if (!body) return targets;
  const label = MARKET_LABELS[runPreviewMarket];
  document.getElementById("runPreviewTitle").textContent = `${label} 수집 실행 전 확인`;
  document.getElementById("runPreviewHint").textContent = runPreviewMarket === "sale"
    ? "매매만 이번에 수동 실행합니다. 상가임대 수집과 매일 예약 설정은 변경하지 않습니다."
    : "상가임대만 이번에 수동 실행합니다. 매매는 실행하지 않으며 매일 예약 설정은 변경하지 않습니다.";
  if (runPreviewMode === "failed" && canQueueFailed(runPreviewMarket)) {
    document.getElementById("runPreviewHint").textContent = "실패·부분완료 대상만 다시 실행합니다. 현재 지역 수집 중이면 끝난 뒤 이어서 실행하고, 재시도 대기 중이면 선택한 실패 대상부터 실행합니다. 기존 저장 지점과 예약 설정은 유지됩니다.";
  }
  document.getElementById("runConfirmed").textContent = `${label} ${targets.length}개 실행`;
  const rows = targets.map((target) => {
    const previous = reportItem(target);
    const expected = Number(displayCounts(previous, target).expected || target.selectedCount || 0);
    return `<div><b>${escapeHtml(target.label || target.source)}</b><span>${escapeHtml(targetSummary(target))}${expected ? ` · 이전 기준 ${expected.toLocaleString("ko-KR")}건` : " · 예상 개수는 목록 확인 후 확정"}</span></div>`;
  });
  body.innerHTML = targets.length
    ? `<div class="preview-total"><b>${label} 실행 대상 ${targets.length}개</b><span>등록 지역 수 기준이며, 매물 개수는 직전 수집 또는 등록 당시 기준입니다. 수집 사이트 창 하나에서 순서대로 실행합니다.</span></div>${rows.join("")}`
    : `<div class="empty">실행할 ${label} 대상이 없습니다.</div>`;
  return targets;
}

document.getElementById("targets").addEventListener("click", event => {
  const button = event.target.closest("button[data-run-market]");
  if (!button || button.disabled) return;
  openRunPreview(button.dataset.runMarket, button.dataset.runMode);
});
document.getElementById("todayRetry").addEventListener("click", () => openRunPreview(boardMarket(), "failed"));
document.getElementById("todayRun").addEventListener("click", async () => {
  if (!(state.runState && state.runState.active)) return openRunPreview("lease", "all");
  if (!await askConfirm({ title: "수집을 중지할까요?", text: "저장 중인 매물까지만 마치고 멈춥니다. 이미 저장한 매물은 그대로 있습니다. 오늘 예약 수집이었다면 오늘은 다시 자동으로 시작하지 않습니다.", ok: "중지" })) return;
  const response = await runtime({ type: "JS_AUTO_STOP" });
  await load();
  message(response.message || (response.ok ? "중지를 요청했습니다." : "중지하지 못했습니다. 다시 눌러 주세요."));
});
for (const id of ["enabled", "schedule", "closeTabs", "notifyComplete", "notifyPartial", "notifyFailure"]) {
  document.getElementById(id).addEventListener("input", () => { settingsDirty = true; });
}
document.getElementById("targets").addEventListener("change", event => {
  const index = Number(event.target.dataset.once);
  if (!Number.isInteger(index) || !state.config.targets[index]) return;
  const key = keyForTarget(state.config.targets[index]);
  if (event.target.checked) selectedOnce.add(key); else selectedOnce.delete(key);
  for (const market of ["lease", "sale"]) {
    const count = state.config.targets.filter(target => marketForTarget(target) === market && selectedOnce.has(keyForTarget(target))).length;
    document.querySelector(`[data-selection-market="${market}"]`).textContent = `이번에 수집 ${count}개 선택`;
  }
});

document.getElementById("runConfirmed").addEventListener("click", async (event) => {
  event.preventDefault();
  if (runLaunchPending) return;
  runLaunchPending = true;
  render();
  const label = MARKET_LABELS[runPreviewMarket];
  message(`${label} 실행 상태 확인 중`);
  try {
    const fresh = await runtime({ type: "JS_AUTO_GET_STATE" });
    if (fresh.ok) state = fresh;
    else state = { ...state, backgroundBuild: null };
    if (!fresh.ok || !compatibleWorker(fresh)) {
      document.getElementById("runPreview").close();
      message("실행을 중단했습니다. 최신 실행기 연결 확인 후 전용 수집 브라우저를 재시작해 주세요.");
      return;
    }
    document.getElementById("runPreview").close();
    if (fresh.runState && fresh.runState.active && !(runPreviewMode === "failed" && canQueueFailed(runPreviewMarket))) {
      message("이미 진행 중인 수집이 있습니다. 현재 수집이 끝난 뒤 실행해 주세요.");
      return;
    }
    const response = await runtime(runPreviewMode === "all" ? { type: "JS_AUTO_RUN_NOW", market: runPreviewMarket } :
      {type: "JS_AUTO_RUN_SELECTED", market: runPreviewMarket, keys: previewRows().map(keyForTarget), failedOnly: runPreviewMode === "failed"});
    await load();
    message(response.message || (response.ok ? `${label} ${Number(response.total || 0)}개 실행 시작` : `${label} 실행 실패`));
  } finally {
    runLaunchPending = false;
    render();
  }
});

document.getElementById("targets").addEventListener("change", async (event) => {
  const index = Number(event.target.dataset.toggle);
  if (!Number.isInteger(index) || !state.config.targets[index]) return;
  if (marketForTarget(state.config.targets[index]) !== "lease") return;
  state.config.targets[index].enabled = event.target.checked;
  const response = await runtime({ type: "JS_AUTO_SAVE_CONFIG", config: state.config });
  if (response.ok) state.config = response.config;
  else message("자동실행 설정 저장 실패 · 다시 확인해 주세요.");
  render();
});

document.getElementById("targets").addEventListener("click", async (event) => {
  const index = Number(event.target.dataset.remove);
  if (!Number.isInteger(index) || !state.config.targets[index]) return;
  const target = state.config.targets[index];
  const key = keyForTarget(target);
  if (!await askConfirm({ title: `'${target.label || SOURCE_LABELS[target.source] || target.source}'를 수집 목록에서 뺄까요?`,
    text: "앞으로 이 지역은 수집하지 않습니다. 이미 저장한 매물은 지워지지 않습니다. 다시 넣으려면 사이트에서 새로 등록해야 합니다.", ok: "목록에서 빼기" })) return;
  // The list may have been refreshed while the question was open.
  const targets = state.config.targets.filter(item => keyForTarget(item) !== key);
  const response = await runtime({ type: "JS_AUTO_SAVE_CONFIG", config: { ...state.config, targets } });
  if (response.ok) { state.config = response.config; selectedOnce.delete(key); }
  message(response.ok ? "수집 목록에서 뺐습니다." : "목록을 저장하지 못했습니다. 다시 눌러 주세요.");
  render();
});

document.getElementById("clear").addEventListener("click", async () => {
  if (!await askConfirm({ title: "지난 기록을 지울까요?", text: "이 PC에 남은 실행 기록만 지웁니다. 매물과 설정은 그대로입니다.", ok: "기록 지우기" })) return;
  await runtime({ type: "JS_AUTO_CLEAR_LOGS" });
  await load();
});

document.getElementById("exportConfig").addEventListener("click", () => {
  const config = state.config || {};
  const payload = {
    format: "js-map-auto-collector",
    version: 1,
    exportedAt: new Date().toISOString(),
    config: {
      enabled: Boolean(config.enabled),
      schedule: config.schedule || "11:00",
      closeTabs: config.closeTabs !== false,
      notifyComplete: config.notifyComplete === true,
      notifyPartial: config.notifyPartial !== false,
      notifyFailure: config.notifyFailure !== false,
      targets: Array.isArray(config.targets) ? config.targets.map(portableTarget) : []
    }
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `js-map-auto-collector-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message("설정 파일 저장 완료");
});

document.getElementById("importConfig").addEventListener("change", async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    if (payload.format && payload.format !== "js-map-auto-collector") throw new Error("다른 종류의 설정 파일입니다.");
    const response = await runtime({ type: "JS_AUTO_IMPORT_CONFIG", config: payload });
    if (!response.ok) throw new Error(response.message || "설정을 가져오지 못했습니다.");
    state.config = response.config;
    render();
    message(`${state.config.targets.length}개 대상 복원 완료`);
  } catch (error) {
    message(error && error.message ? error.message : "설정 파일 오류");
  } finally {
    event.target.value = "";
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.jsAutoCollectorConfigV1 || changes.jsAutoCollectorLogsV1 || changes.jsAutoCollectorRunStateV2 || changes.jsAutoCollectorRunReportV1 || changes.jsAutoCollectorRunReportsByMarketV1) load();
});

window.setInterval(load, 5000);

load();
