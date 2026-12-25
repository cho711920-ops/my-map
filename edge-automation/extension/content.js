"use strict";

const RESULT_TIMEOUT_MS = 3 * 60 * 60 * 1000;
const START_ACK_TIMEOUT_MS = 35 * 1000;
const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const collectorSessions = new Map();

function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      resolve(response || { ok: false, message: chrome.runtime.lastError && chrome.runtime.lastError.message });
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stableProgressText(value) {
  return String(value || "")
    // Korean syllables are not ASCII word characters: a trailing \b after
    // "경과" never matches a newline/space and made a clock look like progress.
    .replace(/\b[\d,.]+\s*초\s*경과/g, "시간 경과")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, "시각")
    .replace(/\s+/g, " ")
    .trim();
}

function collectorProgressSnapshot() {
  const panel = document.querySelector(
    "#js-naver-collector-panel,#js-daangn-collector-panel,#js-gongsil-collector-panel"
  );
  if (!panel) return {
    fingerprint: "panel-waiting",
    message: "공급처 수집 기능 연결 중",
    stage: { key: "loading", label: "화면 연결", percent: 0 }
  };
  const status = String(panel.querySelector("[data-role=status]")?.textContent || "").trim();
  const percent = String(panel.querySelector("[data-role=percent]")?.textContent || "").trim();
  const detail = String(panel.querySelector("[data-role=detail]")?.textContent || "").trim();
  const progress = String(panel.querySelector("[data-role=progress-bar]")?.style?.width || "").trim();
  const metrics = Array.from(panel.querySelectorAll("[data-metric],[data-role^=metric-]")).map((node) =>
    String(node.textContent || "").trim()).filter(Boolean).join("|");
  const metricValues = {};
  panel.querySelectorAll("[data-metric]").forEach((node) => {
    const key = String(node.getAttribute("data-metric") || "");
    if (!key) return;
    metricValues[key] = Math.max(0, Number(String(node.textContent || "0").replace(/[^\d.-]/g, "")) || 0);
  });
  const numericPercent = Math.max(0, Math.min(100, Number(percent.replace(/[^\d.]/g, "")) || 0));
  const provisional = panel.id === "js-daangn-collector-panel" &&
    /클러스터 선택 완료|자동수집 등록 (?:완료|준비)|지도에서 .*클러스터|수량을 확인한 뒤 수집 시작/.test(`${status} ${detail}`);
  const stageKey = provisional ? "selection"
    : /완료/.test(status) ? "complete"
    : /저장/.test(status) && !/상세/.test(status) ? "save"
      : /상세|중복/.test(status) ? "detail"
        : /목록|클러스터/.test(status) ? "list" : "collect";
  const stageLabels = { loading: "화면 연결", selection: "대상 선택", list: "목록 확인", detail: "상세 조회", save: "저장", complete: "완료", collect: "수집" };
  const stage = {
    key: stageKey,
    label: stageLabels[stageKey] || "수집",
    percent: stageKey === "complete" ? 100 : provisional ? 0 : numericPercent,
    found: metricValues.found || 0,
    processed: metricValues.processed || 0,
    unchanged: metricValues.skippedUnchanged || 0,
    remaining: metricValues.remaining || 0,
    created: metricValues.created || 0,
    updated: metricValues.updated || 0,
    review: metricValues.review || 0,
    addressMissing: metricValues.addressMissing || 0,
    failed: metricValues.failed || 0
  };
  if (provisional) stage.provisional = true;
  // Elapsed seconds and clocks change even when the provider request is stuck.
  // Exclude them so the watchdog measures real page/count changes.
  const fingerprint = [stableProgressText(status), percent, stableProgressText(detail), progress, metrics].join("|")
    .replace(/\s+/g, " ").slice(0, 1_000);
  return {
    fingerprint: fingerprint || "panel-ready",
    message: [status, percent].filter(Boolean).join(" · ").slice(0, 180) || "수집 진행 확인 중",
    stage
  };
}

function reportTargetHeartbeat(parentRunId, targetRunId) {
  const progress = collectorProgressSnapshot();
  return sendRuntimeMessage({
    type: "JS_AUTO_TARGET_HEARTBEAT",
    runId: parentRunId,
    targetRunId,
    progressFingerprint: progress.fingerprint,
    progressMessage: progress.message,
    progressStage: progress.stage
  });
}

async function reportTargetFinished(message) {
  let response = null;
  // A long collection can outlive the MV3 service worker. Completion messages
  // wake it again, but retry briefly so a cold restart cannot strand the run.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    response = await sendRuntimeMessage(message);
    if (response && response.ok) return response;
    await delay(1000);
  }
  return response || { ok: false, message: "자동수집 완료 결과를 전달하지 못했습니다." };
}

async function signalScheduledRun(autorun, forceRun) {
  let response = null;
  // On a cold Edge start the page can be ready before the Manifest V3 service
  // worker accepts messages. Retry instead of losing the day's only signal.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    response = await sendRuntimeMessage({ type: "JS_AUTO_PAGE_READY", autorun, forceRun });
    if (response && response.ok) return response;
    await delay(1000);
  }
  return response || { ok: false, message: "자동수집 실행기에 연결하지 못했습니다." };
}

async function signalCollectorPageLoaded() {
  const response = await sendRuntimeMessage({ type: "JS_AUTO_COLLECTOR_PAGE_LOADED" });
  return response || { ok: false };
}

window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data || event.data.type !== "JS_COLLECTOR_REGISTER_TARGET") return;
  sendRuntimeMessage({ type: "JS_AUTO_REGISTER_TARGET", target: event.data.target }).then((response) => {
    window.postMessage({
      type: "JS_COLLECTOR_REGISTER_RESULT",
      requestId: event.data.requestId,
      ok: Boolean(response && response.ok),
      message: response && response.ok
        ? event.data.target && event.data.target.tradeType === "sale"
          ? "매매 수동수집 대상으로 등록했습니다. 설정 화면의 매매 수집에서 필요할 때 실행해 주세요."
          : "상가임대 수집 대상으로 등록했습니다. 설정 화면에서 매일 자동실행 여부를 확인해 주세요."
        : response && response.message
    }, "*");
  });
});

function runPageCollector(target, runId, parentRunId) {
  const existing = collectorSessions.get(runId);
  if (existing) return existing;

  let startedResolve;
  let startedReject;
  const started = new Promise((resolve, reject) => {
    startedResolve = resolve;
    startedReject = reject;
  });
  const result = new Promise((resolve) => {
    let finished = false;
    let runtimeStarted = false;
    let heartbeatTimer = null;
    let startTimer = null;
    let resultTimer = null;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (startTimer) clearTimeout(startTimer);
      if (resultTimer) clearTimeout(resultTimer);
      window.removeEventListener("message", onMessage);
      if (!runtimeStarted) startedReject(new Error(value.message || "실제 수집 시작 신호를 받지 못했습니다."));
      resolve(value);
    };
    const onMessage = (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.runId !== runId) return;
      if (event.data.type === "JS_COLLECTOR_AUTOMATION_STARTED") {
        if (!runtimeStarted) {
          runtimeStarted = true;
          if (startTimer) clearTimeout(startTimer);
          startedResolve({ ok: true, started: true });
        }
        return;
      }
      if (event.data.type !== "JS_COLLECTOR_AUTOMATION_RESULT") return;
      const progress = collectorProgressSnapshot();
      finish({
        ok: Boolean(event.data.ok),
        message: event.data.message || "",
        result: event.data.result || {},
        progressStage: progress.stage
      });
    };
    window.addEventListener("message", onMessage);
    heartbeatTimer = setInterval(() => {
      reportTargetHeartbeat(parentRunId, runId).catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);
    setTimeout(() => reportTargetHeartbeat(parentRunId, runId).catch(() => {}), 5000);
    startTimer = setTimeout(() => {
      const progress = collectorProgressSnapshot();
      finish({
        ok: false,
        message: progress.fingerprint === "panel-waiting"
          ? "수집 기능 화면을 찾지 못했습니다. 공급처 화면 구조 변경 또는 수집기 로딩 오류를 확인해주세요."
          : "실제 수집 시작 신호를 35초 안에 받지 못했습니다. 공급처 응답과 수집기 버전을 확인해주세요.",
        progressStage: progress.stage
      });
    }, START_ACK_TIMEOUT_MS);
    resultTimer = setTimeout(() => {
      const progress = collectorProgressSnapshot();
      finish({ ok: false, message: "자동수집 제한시간을 초과했습니다.", progressStage: progress.stage });
    }, RESULT_TIMEOUT_MS);
    window.postMessage({ type: "JS_AUTO_START_MAIN", target, runId }, "*");
  });
  const session = { started, result, reportAttached: false };
  collectorSessions.set(runId, session);
  result.finally(() => collectorSessions.delete(runId));
  return session;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === "JS_AUTO_PUBLISH_REPORT") {
    const requestId = "report-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    let finished = false;
    const finish = ok => { if (finished) return; finished = true; clearTimeout(timer); window.removeEventListener("message", receive); sendResponse({ok}); };
    const receive = event => {
      if (event.source === window && event.data && event.data.type === "JS_AUTO_REPORT_RESULT" && event.data.requestId === requestId) finish(event.data.ok === true);
    };
    const timer = setTimeout(() => finish(false), 5500);
    window.addEventListener("message", receive);
    window.postMessage({type: "JS_AUTO_REPORT_MAIN", requestId, report: message.report}, "*");
    return true;
  }
  if (message && message.type === "JS_AUTO_PING_TARGET") {
    const progress = collectorProgressSnapshot();
    sendResponse({
      ok: true,
      active: collectorSessions.has(message.targetRunId),
      progressFingerprint: progress.fingerprint,
      progressMessage: progress.message,
      progressStage: progress.stage
    });
    return false;
  }
  if (message && message.type === "JS_AUTO_STOP_TARGET") {
    // Use the collector's own safe-stop button; it never cuts a save in half.
    const button = collectorSessions.has(message.targetRunId) && document.querySelector(
      ["naver", "daangn", "gongsil"].map(name => `#js-${name}-collector-panel [data-action="stop"]:not(:disabled)`).join(","));
    if (button) button.click();
    sendResponse({ ok: Boolean(button) });
    return false;
  }
  if (!message || message.type !== "JS_AUTO_RUN_TARGET") return false;
  const session = runPageCollector(message.target || {}, message.runId, message.parentRunId);
  session.started.then(() => sendResponse({ ok: true, started: true })).catch((error) => {
    sendResponse({ ok: false, started: false, message: String(error && error.message || error) });
  });
  if (!session.reportAttached) {
    session.reportAttached = true;
    session.result.then((result) => {
      return reportTargetFinished({
        type: "JS_AUTO_TARGET_FINISHED",
        runId: message.parentRunId,
        targetRunId: message.runId,
        ok: Boolean(result && result.ok),
        message: result && result.message || "",
        result: result && result.result || {},
        progressStage: result && result.progressStage || null
      });
    }).catch((error) => {
      return reportTargetFinished({
        type: "JS_AUTO_TARGET_FINISHED",
        runId: message.parentRunId,
        targetRunId: message.runId,
        ok: false,
        message: String(error && error.message || error)
      });
    });
  }
  return true;
});

async function acknowledgeWindowsStartup(query) {
  const token = query.get("js_auto_token") || "";
  if (!/^\d{10,16}$/.test(token)) return false;
  const status = document.createElement("p");
  status.id = "js-auto-startup-status";
  status.textContent = "자동수집 실행기의 실제 응답을 확인하고 있습니다.";
  (document.querySelector("main") || document.body).prepend(status);
  const acknowledge = (state, message) => {
    // No key, target URL, contact, user account or raw record enters the page.
    document.title = `JS_AUTO_ACK_V79:${token}:${chrome.runtime.getManifest().version}:${state}`;
    status.textContent = message;
  };
  let current = null;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    current = await sendRuntimeMessage({type:"JS_AUTO_GET_STATE"});
    if (current && current.ok && current.backgroundBuild) break;
    await delay(1000);
  }
  if (!current || !current.ok || !current.backgroundBuild) {
    acknowledge("unavailable","자동수집 확장 응답을 확인하지 못했습니다. 확장 관리 화면에서 상태를 확인해 주세요.");
    return true;
  }
  if (current.backgroundBuild !== "1.1.31" || chrome.runtime.getManifest().version !== "1.1.31") {
    acknowledge("update-required","실행 중인 수집은 유지합니다. 수집 종료 후 확장 업데이트를 적용해 주세요.");
    return true;
  }
  if (query.get("js_auto_run") !== "1" && query.get("js_auto_force") !== "1") {
    acknowledge(current.runState?.active ? "active" : "idle",current.runState?.active ? "자동수집이 진행 중입니다." : "자동수집 실행기가 연결됐습니다. 현재 실행 중인 수집은 없습니다.");
    return true;
  }
  // The existing run-request contract deduplicates today's schedule and keeps
  // an active sale/lease run. Never use a page-ready message that closes this
  // page before the launcher can observe its acknowledgement.
  const result = await sendRuntimeMessage({type:"JS_AUTO_RUN_REQUEST",forceRun:query.get("js_auto_force")==="1"});
  if (!result?.ok) {
    acknowledge("failed","수집 시작이 확인되지 않았습니다. 설정 화면의 실행 상태를 확인해 주세요.");
    return true;
  }
  const after = await sendRuntimeMessage({type:"JS_AUTO_GET_STATE"});
  const state = after?.ok && after.runState?.active ? "active" : result.queued ? "queued" : result.skipped ? "skipped" : "unconfirmed";
  acknowledge(state,state === "active" ? "자동수집의 실제 실행을 확인했습니다." : state === "queued" ? "현재 수집을 유지하며 상가임대 예약실행을 대기합니다." : state === "skipped" ? "오늘 예약 실행 여부와 예약 조건을 확인했습니다. 새 수집을 중복 시작하지 않았습니다." : "실행 요청은 전달됐지만 실제 시작은 아직 확인되지 않았습니다.");
  return true;
}

if (/^https:\/\/(?:www\.)?js-map\.com\/collector-install(?:\.html)?\/?(?:[?#]|$)/i.test(location.href)) {
  const query = new URLSearchParams(location.search);
  const forceRun = query.get("js_auto_force") === "1";
  if (/^\d{10,16}$/.test(query.get("js_auto_token") || "")) {
    acknowledgeWindowsStartup(query).catch(() => {
      document.title = `JS_AUTO_ACK_V79:${query.get("js_auto_token")}:${chrome.runtime.getManifest().version}:failed`;
    });
  } else signalScheduledRun(query.get("js_auto_run") === "1" || forceRun, forceRun);
}

if (/^(?:www\.)?js-map\.com$/i.test(location.hostname)) {
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.type !== "JS_AUTO_COLLECTOR_STATE_REQUEST") return;
    const requestId = String(event.data.requestId || "");
    sendRuntimeMessage({ type: "JS_AUTO_GET_STATE" }).then((response) => {
      const config = response && response.config || {};
      const runState = response && response.runState || null;
      const report = response && response.runReport || null;
      const logs = Array.isArray(response && response.logs) ? response.logs : [];
      window.postMessage({
        type: "JS_AUTO_COLLECTOR_STATE_RESULT",
        requestId,
        ok: Boolean(response && response.ok),
        state: {
          version: chrome.runtime.getManifest().version,
          enabled: Boolean(config.enabled),
          schedule: String(config.schedule || ""),
          targetCount: Array.isArray(config.targets) ? config.targets.filter((target) => target.enabled !== false).length : 0,
          runState,
          runReport: report,
          readiness: response && response.readiness || null,
          reportPending: Boolean(response && response.reportPending),
          recentProblems: logs.filter((row) => /warning|error/.test(String(row.level || ""))).slice(0, 5)
        }
      }, "*");
    });
  });
}

if (/^(?:new|fin)\.land\.naver\.com$|^realty\.daangn\.com$|(?:^|\.)gongsilbox\.com$/i.test(location.hostname)) {
  // A provider SPA can reload the document while the extension still owns the
  // tab. Reconnect immediately instead of leaving a visually alive but idle tab.
  setTimeout(() => signalCollectorPageLoaded().catch(() => {}), 600);
}
