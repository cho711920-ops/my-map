"use strict";

// A code build ID, deliberately independent of getManifest(): an unpacked
// extension may show a new manifest while an old worker is still in memory.
const BACKGROUND_BUILD = "1.1.31";
let mutationQueue = Promise.resolve();
let healthCheckPending = false;
let lastHealthCheckAt = 0;

function serializeMutation(operation) {
  const next = mutationQueue.then(operation);
  mutationQueue = next.catch(() => {});
  return next;
}

async function logAutomationError(error) {
  await appendLog({ level: "error", message: "자동수집 제어 오류: " + String(error && error.message || error).slice(0, 300) });
}

// The status page and content heartbeats also wake the recovery guard. Do not
// depend solely on one alarm, and do not queue hundreds of checks while loading.
function requestHealthCheck() {
  if (healthCheckPending || Date.now() - lastHealthCheckAt < 60000) return;
  healthCheckPending = true;
  lastHealthCheckAt = Date.now();
  serializeMutation(async () => {
    await ensureWatchdogAlarm();
    return recoverAutomaticRun();
  }).catch(logAutomationError).catch(() => {}).finally(() => { healthCheckPending = false; });
}

const STORAGE_KEY = "jsAutoCollectorConfigV1";
const LOG_KEY = "jsAutoCollectorLogsV1";
const RUN_LOCK_KEY = "jsAutoCollectorRunLockV1";
const RUN_STATE_KEY = "jsAutoCollectorRunStateV2";
const RUN_REPORT_KEY = "jsAutoCollectorRunReportV1";
const RUN_REPORTS_KEY = "jsAutoCollectorRunReportsByMarketV1";
const DAY_REPORTS_KEY = "jsAutoCollectorDayReportsV1";
const LAST_SCHEDULE_KEY = "jsAutoCollectorLastScheduleV1";
const PENDING_SCHEDULE_KEY = "jsAutoCollectorPendingLeaseScheduleV1";
const LAST_VERSION_RUN_KEY = "jsAutoCollectorLastVersionRunV1";
const REPORT_UPLOAD_KEY = "jsAutoCollectorPendingReportV1";
let reportUploadBusy = false;
let reportUploadAt = 0;
const reportUploadFailures = new Map();
const SOURCE_CIRCUIT_KEY = "jsAutoCollectorSourceCircuitsV1";
const ALARM_NAME = "js-auto-collector-daily";
const RECOVERY_ALARM_NAME = "js-auto-collector-recovery";
const WATCHDOG_ALARM_NAME = "js-auto-collector-watchdog";
const SOURCE_ORDER = { naver: 1, daangn: 2, gongsil: 3 };
const MAX_IMMEDIATE_ATTEMPTS = 2;
const MAX_DEFERRED_RETRY_CYCLES = 3;
const MAX_RUN_AGE_MS = 6 * 60 * 60 * 1000;
const SOURCE_CIRCUIT_TTL_MS = 24 * 60 * 60 * 1000;
const LOAD_STALL_TIMEOUT_MS = 3 * 60 * 1000;
const COLLECTOR_START_TIMEOUT_MS = 2 * 60 * 1000;
const COLLECTION_STALL_TIMEOUT_MS = 20 * 60 * 1000;
const COLLECTION_HEARTBEAT_TIMEOUT_MS = 8 * 60 * 1000;
const COLLECTION_PROBE_TIMEOUT_MS = 12 * 1000;
// Provider collectors can legitimately take more than 90 minutes after a large
// inventory increase. Keep one shared upper bound with the page bridge so a
// healthy long-running target is not mistaken for a stalled target.
const MAX_TARGET_RUNTIME_MS = 3 * 60 * 60 * 1000;
const DEFAULT_CONFIG = {
  enabled: false,
  schedule: "11:00",
  closeTabs: true,
  notifyComplete: false,
  notifyPartial: true,
  notifyFailure: true,
  targets: []
};

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function failureText(message, result) {
  const payload = result && result.result || {};
  const error = payload && payload.error || {};
  const graphqlErrors = Array.isArray(payload && payload.errors) ? payload.errors : [];
  return [message,
    result && result.status != null ? `status:${result.status}` : "", result && result.code,
    payload.status != null ? `status:${payload.status}` : "", payload.code,
    error.status != null ? `status:${error.status}` : "", error.code, error.message,
    ...graphqlErrors.flatMap((item) => [item && item.message, item && item.extensions && item.extensions.code])]
    .filter((value) => value !== undefined && value !== null && value !== "").join(" ");
}

function classifyTargetFailure(message, result) {
  const text = failureText(message, result);
  if (/(?:HTTP(?:\s*오류)?|status(?:\s*code)?|상태(?:\s*코드)?|응답)\s*[:=]?\s*(?:401|403)\b|\b(?:UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN)\b/i.test(text)) {
    return { retryable: false, sourceCircuit: true, code: "provider_auth" };
  }
  if (/(?:PersistedQueryNotFound|PERSISTED_QUERY_NOT_FOUND|persisted[\s_-]*query|sha256Hash)/i.test(text)) {
    return { retryable: false, sourceCircuit: true, code: "provider_persisted_query" };
  }
  if (/(?:GRAPHQL_VALIDATION_FAILED|GraphQL[^\n]*(?:validation|schema)|Cannot query field|Unknown (?:argument|field|type|operation)|Expected type|Variable [^\n]* got invalid value|Field [^\n]*(?:is not defined|does not exist)|스키마(?:\s*오류|\s*변경)?)/i.test(text)) {
    return { retryable: false, immediateRetryable: false, sourceCircuit: true, code: "provider_schema" };
  }
  // The page had not issued its own signed-in request yet. A fresh tab usually
  // fixes this; an expired login ("만료") still stops below.
  if (/당근 로그인 조회(?: 모듈을 불러오지 못|가 준비되지 않|를 확인하지 못)/.test(text)) {
    return { retryable: true, immediateRetryable: true, sourceCircuit: false, code: "transient" };
  }
  if (/(?:로그인|보안키|승인되지 않은|당근 거래유형 설정)/
      .test(text)) {
    return { retryable: false, immediateRetryable: false, sourceCircuit: false, code: "terminal" };
  }
  if (/(?:주소·층 오류|한 지역 수집이 3시간|자동수집할 .* 정보가 없습니다|최신 수집기를 불러오지 못했습니다)/
      .test(text)) {
    return { retryable: true, immediateRetryable: false, sourceCircuit: false, code: "deferred" };
  }
  return { retryable: true, immediateRetryable: true, sourceCircuit: false, code: "transient" };
}

// One plain reason per target, for the settings screen and the server report.
function failureReason(item) {
  if (!item || !["failed", "partial", "retry_wait", "retrying", "skipped"].includes(item.status)) return "";
  const text = String(item.message || "");
  const counts = item.counts || {};
  if (item.stoppedByUser === true || /사용자 안전중단/.test(text)) return "stopped";
  if (item.status === "skipped") return "";
  const code = item.terminalCode || classifyTargetFailure(text, {}).code;
  if (code === "provider_auth") return "blocked";
  if (code === "provider_schema" || code === "provider_persisted_query") return "site_changed";
  if (/당근 로그인 조회(?: 모듈을 불러오지 못|가 준비되지 않|를 확인하지 못)|시작 신호를|화면을 찾지 못|준비가 \d+초/.test(text)) return "not_ready";
  if (/로그인|보안키|승인되지 않은/.test(text)) return "login";
  if (/전체 건수가 변경|건수가 바뀌|내려간 광고 확인(?:만| 보류)/.test(text)) return "count_changed";
  if (/D1_ERROR|overloaded|queued for too long|서버[^\n]*(?:혼잡|지연)/i.test(text)) return "server_busy";
  if (/탭이[^\n]*닫/.test(text)) return "tab_closed";
  if (/제한시간|시간[^\n]*초과|timed?\s*out|timeout|응답[^\n]*(?:없|멈)|진행[^\n]*(?:없|멈)|한 지역 수집이 3시간/i.test(text)) return "timeout";
  if (/network|failed to fetch|fetch failed|연결[^\n]*(?:끊|실패)/i.test(text)) return "network";
  if (Number(counts.failed) > 0 || /저장 실패/.test(text)) return "save_failed";
  if (counts.presenceTrackingIssue) return "presence_unverified";
  return "unknown";
}

function withFailureReasons(report) {
  if (!report || !Array.isArray(report.items)) return report;
  return { ...report, items: report.items.map(item => {
    const reason = failureReason(item);
    return reason ? { ...item, reason } : item;
  }) };
}

function retryableTargetFailure(message, result) {
  const classification = classifyTargetFailure(message, result);
  return classification.retryable && classification.immediateRetryable !== false;
}

async function getConfig() {
  const saved = await chrome.storage.local.get(STORAGE_KEY);
  const value = saved[STORAGE_KEY] || {};
  return {
    ...DEFAULT_CONFIG,
    ...value,
    targets: Array.isArray(value.targets) ? value.targets.map(normalizeStoredTarget) : []
  };
}

function inferredTradeType(target) {
  const explicit = String(target && target.tradeType || "").toLowerCase();
  if (explicit === "sale" || explicit === "lease") return explicit;
  const searchable = [target && target.key, target && target.label, target && target.marketMode,
    target && target.saleCategory].filter(Boolean).join(" ");
  if (/(?:^|[-_\s])(sale|매매)(?:$|[-_\s])|건물매매|토지매매/i.test(searchable)) return "sale";
  try {
    const url = new URL(String(target && target.url || ""));
    const naverTrades = String(url.searchParams.get("tradeTypes") || url.searchParams.get("tradeType") || url.searchParams.get("t") || "").toUpperCase().split(/[-,:|\s]+/);
    if (naverTrades.includes("A1")) return "sale";
    const daangnFilter = JSON.parse(url.searchParams.get("af") || "{}");
    const daangnTrades = Array.isArray(daangnFilter.tradeTypes) ? daangnFilter.tradeTypes : [];
    if (daangnTrades.some((value) => /BUY|SALE/i.test(String(value)))) return "sale";
  } catch (_) {}
  return "lease";
}

function normalizeStoredTarget(target) {
  if (!target || typeof target !== "object") return target;
  const tradeType = inferredTradeType(target);
  return {
    ...target,
    tradeType,
    // Registration and manual execution remain available; only leases may
    // participate in the daily schedule, including imported legacy targets.
    enabled: tradeType === "lease" && target.enabled !== false,
    marketMode: String(target.marketMode || tradeType)
  };
}

function normalizeRunMarket(market = "lease") {
  if (market !== "lease" && market !== "sale") throw new Error("상가임대 또는 매매 수집을 선택해 주세요.");
  return market;
}

function isScheduledRunReason(reason) {
  return ["schedule", "browser-startup", "windows-schedule"].includes(reason);
}

function marketForRun(state) {
  const targets = [...(state && state.allTargets || []), ...(state && state.targets || []),
    ...(state && state.retryQueue || []), ...(state && state.items || [])];
  const markets = new Set(targets.map(inferredTradeType));
  if (state && (state.market === "lease" || state.market === "sale")) markets.add(state.market);
  return markets.size > 1 ? "mixed" : [...markets][0] || "lease";
}

async function saveConfig(next) {
  const config = { ...DEFAULT_CONFIG, ...next };
  config.targets = Array.isArray(config.targets)
    ? config.targets.slice(0, 40).map(normalizeStoredTarget)
    : [];
  config.targets.forEach(validateTarget);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(config.schedule || ""))) throw new Error("실행 시간은 HH:mm 형식으로 입력해 주세요.");
  await chrome.storage.local.set({ [STORAGE_KEY]: config });
  await resetAlarm(config);
  return config;
}

function nextAlarmAt(schedule) {
  const match = String(schedule || "11:00").match(/^(\d{1,2}):(\d{2})$/);
  const hour = match ? Math.min(23, Number(match[1])) : 11;
  const minute = match ? Math.min(59, Number(match[2])) : 0;
  const next = new Date();
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= Date.now() + 30000) next.setDate(next.getDate() + 1);
  return next.getTime();
}

async function resetAlarm(config) {
  await chrome.alarms.clear(ALARM_NAME);
  await ensureWatchdogAlarm();
  if (!config.enabled) return;
  chrome.alarms.create(ALARM_NAME, {
    when: nextAlarmAt(config.schedule),
    periodInMinutes: 24 * 60
  });
}

async function ensureWatchdogAlarm() {
  const existing = await chrome.alarms.get(WATCHDOG_ALARM_NAME).catch(() => null);
  if (!existing || existing.periodInMinutes !== 1) {
    // Keep the safety deadlines, but do not add another five-minute wait
    // before noticing a lost content-script heartbeat.
    chrome.alarms.create(WATCHDOG_ALARM_NAME, { periodInMinutes: 1 });
  }
}

function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function scheduleIsDue(config, now = new Date()) {
  const match = String(config.schedule || "11:00").match(/^(\d{1,2}):(\d{2})$/);
  const targetMinutes = (match ? Number(match[1]) : 11) * 60 + (match ? Number(match[2]) : 0);
  return now.getHours() * 60 + now.getMinutes() >= targetMinutes;
}

async function appendLog(entry) {
  const saved = await chrome.storage.local.get(LOG_KEY);
  const logs = Array.isArray(saved[LOG_KEY]) ? saved[LOG_KEY] : [];
  logs.unshift({ at: new Date().toISOString(), ...entry });
  await chrome.storage.local.set({ [LOG_KEY]: logs.slice(0, 100) });
}

function targetKey(target) {
  return String(target && (target.key || [target.source, target.district, target.url].join("|")) || "");
}

function uniqueTargets(targets) {
  const seen = new Set();
  return (Array.isArray(targets) ? targets : []).filter((target) => {
    const key = targetKey(target);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function terminalReportStatus(status) {
  return ["completed", "deferred", "partial", "failed", "skipped"].includes(String(status || ""));
}

function ensureRunCollections(state, report) {
  if (!state || typeof state !== "object") return state;
  state.targets = uniqueTargets(state.targets);
  state.retryQueue = uniqueTargets(state.retryQueue);
  state.allTargets = uniqueTargets([...(Array.isArray(state.allTargets) ? state.allTargets : []),
    ...state.targets, ...state.retryQueue]);
  const completed = new Set(Array.isArray(state.completedKeys) ? state.completedKeys.map(String) : []);
  if (report && report.runId === state.runId) {
    (Array.isArray(report.items) ? report.items : []).forEach((item) => {
      if (terminalReportStatus(item.status) && item.key) completed.add(String(item.key));
    });
  }
  state.completedKeys = [...completed];
  state.sourceCircuits = state.sourceCircuits && typeof state.sourceCircuits === "object"
    ? state.sourceCircuits
    : {};
  return state;
}

function rememberCompletedTarget(state, target) {
  const completed = new Set(Array.isArray(state.completedKeys) ? state.completedKeys.map(String) : []);
  const key = targetKey(target);
  if (key) completed.add(key);
  state.completedKeys = [...completed];
}

function deriveRunSummary(report, previous = {}) {
  const items = report && Array.isArray(report.items) ? report.items : [];
  const statuses = items.reduce((counts, item) => {
    const status = String(item && item.status || "pending");
    counts[status] = Number(counts[status] || 0) + 1;
    return counts;
  }, {});
  const deferred = Number(statuses.deferred || 0);
  const partial = Number(statuses.partial || 0);
  const skipped = Number(statuses.skipped || 0);
  const completed = Number(statuses.completed || 0) + deferred + partial + skipped;
  const failedItems = items.filter((item) => item && item.status === "failed");
  const retries = items.reduce((total, item) => total + Math.max(0, Number(item && item.retryCount || 0)), 0);
  const settled = completed + failedItems.length;
  const errorTimestamp = (value) => {
    const date = new Date(value || Date.now());
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  };
  return {
    ...previous,
    total: items.length,
    completed,
    deferred,
    partial,
    skipped,
    failed: failedItems.length,
    retries,
    errors: failedItems.map((item) => ({
      target: item.label || item.key,
      message: String(item.message || "자동수집 실패").slice(0, 300),
      attempts: Math.max(1, Number(item.attempt || 1)),
      at: errorTimestamp(item.finishedAt)
    })),
    ok: items.length > 0 && failedItems.length === 0 && (report.active === true || settled === items.length)
  };
}

async function getSourceCircuits() {
  const saved = await chrome.storage.local.get(SOURCE_CIRCUIT_KEY);
  const stored = saved[SOURCE_CIRCUIT_KEY] && typeof saved[SOURCE_CIRCUIT_KEY] === "object"
    ? saved[SOURCE_CIRCUIT_KEY]
    : {};
  const now = Date.now();
  const active = {};
  Object.entries(stored).forEach(([source, circuit]) => {
    if (circuit && Number(circuit.expiresAt || 0) > now) active[source] = circuit;
  });
  if (Object.keys(active).length !== Object.keys(stored).length) {
    await chrome.storage.local.set({ [SOURCE_CIRCUIT_KEY]: active });
  }
  return active;
}

async function setSourceCircuit(state, target, classification, message) {
  const source = cleanSource(target && target.source);
  if (!source) return null;
  const now = Date.now();
  // Rest for the remainder of this run, then let the next daily run try once.
  // A flat 24 hours also silenced the next morning's schedule.
  const nextRunAt = nextAlarmAt((await getConfig()).schedule) - 60000;
  const circuit = {
    source,
    code: classification.code,
    message: String(message || "공급처 오류").slice(0, 300),
    openedAt: now,
    expiresAt: Math.max(now + 60000, Math.min(now + SOURCE_CIRCUIT_TTL_MS, nextRunAt))
  };
  state.sourceCircuits = { ...(state.sourceCircuits || {}), [source]: circuit };
  const persisted = await getSourceCircuits();
  await chrome.storage.local.set({ [SOURCE_CIRCUIT_KEY]: { ...persisted, [source]: circuit } });
  return circuit;
}

async function clearSourceCircuit(state, target) {
  const source = cleanSource(target && target.source);
  if (!source) return;
  if (state && state.sourceCircuits) delete state.sourceCircuits[source];
  const persisted = await getSourceCircuits();
  if (!persisted[source]) return;
  delete persisted[source];
  await chrome.storage.local.set({ [SOURCE_CIRCUIT_KEY]: persisted });
}

function activeSourceCircuit(state, target) {
  const source = cleanSource(target && target.source);
  const circuit = source && state && state.sourceCircuits && state.sourceCircuits[source];
  return circuit && Number(circuit.expiresAt || 0) > Date.now() ? circuit : null;
}

function validateTarget(target) {
  const source = String(target && target.source || "");
  const patterns = {
    naver: /^(?:new|fin)\.land\.naver\.com$/i,
    daangn: /^realty\.daangn\.com$/i,
    gongsil: /(?:^|\.)gongsilbox\.com$/i
  };
  let url;
  try {
    url = new URL(String(target && target.url || ""));
  } catch {
    throw new Error("자동수집 대상 주소가 올바르지 않습니다.");
  }
  if (url.protocol !== "https:" || !patterns[source] || !patterns[source].test(url.hostname)) {
    throw new Error("허용되지 않은 자동수집 대상입니다.");
  }
  // Do not let a saved URL silently override the selected market. The Fin
  // collector uses plural tradeTypes directly in district list requests.
  let trades = [];
  if (source === "naver") {
    if (url.hostname.toLowerCase() === "fin.land.naver.com") {
      const finTrades = String(url.searchParams.get("tradeTypes") || "").toUpperCase().split(/[-,:|\s]+/).filter(Boolean);
      if (!finTrades.length || finTrades.some(value => !/^(?:A1|B[123])$/.test(value))) {
        throw new Error("네이버 수집 주소의 거래유형이 불명확합니다. 상가임대 또는 매매만 선택한 뒤 다시 등록해 주세요.");
      }
    }
    trades = [url.searchParams.get("tradeTypes"), url.searchParams.get("tradeType"), url.searchParams.get("t")]
      .filter(Boolean).flatMap(value => String(value).toUpperCase().split(/[-,:|\s]+/));
  } else if (source === "daangn") {
    let filter;
    try { filter = JSON.parse(url.searchParams.get("af") || "{}"); }
    catch { throw new Error("당근 거래유형 설정을 확인하고 수집 대상을 다시 등록해 주세요."); }
    if (filter && Object.prototype.hasOwnProperty.call(filter, "tradeTypes")) {
      if (!Array.isArray(filter.tradeTypes)) throw new Error("당근 거래유형 설정이 올바르지 않습니다.");
      trades = filter.tradeTypes.map(value => String(value).toUpperCase());
    }
  }
  const sale = trades.some(value => /^(?:A1|BUY|SALE)$/.test(value));
  const lease = trades.some(value => /^(?:B[123]|LEASE|RENT|MONTH|MONTHLY_RENT|MONTHLY|JEONSE|WOLSE)$/.test(value));
  if (sale && lease) throw new Error("상가임대와 매매가 함께 선택된 대상은 수집할 수 없습니다. 거래유형을 하나만 선택해 다시 등록해 주세요.");
  if ((sale && inferredTradeType(target) !== "sale") || (lease && inferredTradeType(target) !== "lease")) {
    throw new Error("등록한 거래유형과 수집 주소의 거래유형이 다릅니다. 상가임대 또는 매매를 확인해 다시 등록해 주세요.");
  }
  return { source, url: url.toString() };
}

function automaticTargetRuntimeUrl(target) {
  const validated = validateTarget(target);
  if (validated.source !== "daangn" || !String(target && target.district || "").trim()) {
    return validated.url;
  }
  const url = new URL(validated.url);
  const viewport = String(url.searchParams.get("mv") || "").split(",");
  if (viewport.length === 5 && viewport.slice(0, 4).every(value => Number.isFinite(Number(value)))) {
    // Clicking a district cluster changes Daangn's saved map to the neighborhood
    // view. Keep the district cluster id, but reopen unattended runs one level out
    // so the visible map agrees with the district-wide collection scope.
    viewport[4] = "11";
    url.searchParams.set("mv", viewport.join(","));
  }
  return url.toString();
}

function normalizePortableConfig(value) {
  const input = value && value.config && typeof value.config === "object" ? value.config : value;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("자동수집 설정 파일의 형식이 올바르지 않습니다.");
  }
  const schedule = String(input.schedule || DEFAULT_CONFIG.schedule);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule)) {
    throw new Error("실행 시간 형식이 올바르지 않습니다.");
  }
  const targets = (Array.isArray(input.targets) ? input.targets : []).slice(0, 40).map((target) => {
    const storedTarget = normalizeStoredTarget(target);
    const validated = validateTarget(storedTarget);
    const district = typeof storedTarget.district === "string"
      ? storedTarget.district.slice(0, 80)
      : storedTarget.district && typeof storedTarget.district === "object"
        ? { name: String(storedTarget.district.name || "").slice(0, 80), cortarNo: String(storedTarget.district.cortarNo || "").slice(0, 20) }
        : "";
    return {
      source: validated.source,
      url: validated.url,
      key: targetKey(storedTarget) || [validated.source, storedTarget && storedTarget.district, validated.url].join("|"),
      label: String(storedTarget && storedTarget.label || validated.source).slice(0, 120),
      district,
      selectionMode: String(storedTarget && storedTarget.selectionMode || "").slice(0, 40),
      selectedCount: Math.max(0, Number(storedTarget && storedTarget.selectedCount || 0)),
      mode: String(storedTarget && storedTarget.mode || "").slice(0, 40),
      tradeType: String(storedTarget && storedTarget.tradeType || "").slice(0, 20),
      marketMode: String(storedTarget && storedTarget.marketMode || "").slice(0, 40),
      saleCategory: String(storedTarget && storedTarget.saleCategory || "").slice(0, 40),
      enabled: storedTarget && storedTarget.enabled !== false,
      registeredAt: storedTarget && storedTarget.registeredAt || new Date().toISOString()
    };
  });
  return {
    enabled: Boolean(input.enabled),
    schedule,
    closeTabs: input.closeTabs !== false,
    notifyComplete: input.notifyComplete === true,
    notifyPartial: input.notifyPartial !== false,
    notifyFailure: input.notifyFailure !== false,
    targets
  };
}

async function registerTarget(target) {
  if (!target || !target.source || !target.url) throw new Error("자동수집 대상 정보가 부족합니다.");
  const schedulePreferenceSupplied = Object.prototype.hasOwnProperty.call(target, "enabled");
  target = normalizeStoredTarget(target);
  const validated = validateTarget(target);
  const config = await getConfig();
  const key = targetKey(target);
  const normalized = {
    ...target,
    source: validated.source,
    url: validated.url,
    key,
    enabled: target.enabled !== false,
    registeredAt: target.registeredAt || new Date().toISOString()
  };
  const index = config.targets.findIndex((item) => targetKey(item) === key);
  if (index >= 0 && normalized.tradeType === "lease" && !schedulePreferenceSupplied) {
    normalized.enabled = config.targets[index].enabled !== false;
  }
  if (index >= 0) config.targets[index] = { ...config.targets[index], ...normalized };
  else config.targets.push(normalized);
  await saveConfig(config);
  await appendLog({ level: "info", source: target.source, message: `대상 등록: ${target.label || key}` });
  return config;
}

async function waitForTabComplete(tabId, timeoutMs = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) throw new Error("자동수집 탭이 닫혔습니다.");
    if (tab.status === "complete") return tab;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  throw new Error("사이트 화면 로딩 시간을 초과했습니다.");
}

async function sendRunMessage(tabId, target, runId, parentRunId) {
  const report = await getRunReport().catch(() => null);
  const targetIndex = report?.runId === parentRunId && Array.isArray(report.items)
    ? report.items.findIndex(item => item.key === targetKey(target)) : -1;
  const runtimeTarget = {...target, automationRunId: parentRunId,
    ...(targetIndex >= 0 ? {automationTargetIndex: targetIndex} : {})};
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      let timer;
      let response;
      try {
        response = await Promise.race([
          chrome.tabs.sendMessage(tabId, { type: "JS_AUTO_RUN_TARGET", target: runtimeTarget, runId, parentRunId }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("수집 탭 시작 응답이 40초 안에 없어 다시 연결합니다.")), 40000);
          })
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (response && response.started === true) return response;
      if (response && response.ok === false) throw new Error(response.message || "자동수집 시작에 실패했습니다.");
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw lastError || new Error("자동수집 실행기에 연결하지 못했습니다.");
}

async function acquireRunLock() {
  const saved = await chrome.storage.local.get([RUN_LOCK_KEY, RUN_STATE_KEY]);
  const lock = saved[RUN_LOCK_KEY];
  const state = saved[RUN_STATE_KEY];
  if (lock && state && state.active && Date.now() - Number(lock.startedAt || 0) < 6 * 60 * 60 * 1000) return false;
  if (lock && (!state || !state.active)) await chrome.storage.local.remove(RUN_LOCK_KEY);
  await chrome.storage.local.set({ [RUN_LOCK_KEY]: { startedAt: Date.now() } });
  return true;
}

async function getRunState() {
  const saved = await chrome.storage.local.get(RUN_STATE_KEY);
  return saved[RUN_STATE_KEY] || null;
}

async function saveRunState(state) {
  const now = Date.now();
  if (state.savedPhase !== state.phase || !state.phaseEnteredAt) state.phaseEnteredAt = now;
  state.savedPhase = state.phase;
  state.updatedAt = now;
  await chrome.storage.local.set({ [RUN_STATE_KEY]: state });
  return state;
}

function normalizeFinishedReport(report) {
  if (!report || !Array.isArray(report.items)) return report;
  let changed = false;
  const items = report.items.map(item => {
    if (item.status !== "completed" || !(Number(item.counts?.failed) > 0 || item.counts?.presenceTrackingIssue)) return item;
    changed = true;
    return {...item, status: "partial"};
  });
  if (!changed) return report;
  const corrected = {...report, items};
  corrected.summary = deriveRunSummary(corrected, report.summary || {});
  return corrected;
}

async function getRunReport(market = null) {
  if (market !== null) return (await getRunReports())[normalizeRunMarket(market)] || null;
  const saved = await chrome.storage.local.get(RUN_REPORT_KEY);
  return normalizeFinishedReport(saved[RUN_REPORT_KEY] || null);
}

async function reportsByMarket(report, config) {
  const reports = {};
  if (!report || !Array.isArray(report.items)) return reports;
  const items = report.items.map(item => {
    const target = (config.targets || []).find(target => targetKey(target) === item.key);
    return { ...item, tradeType: item.tradeType === "sale" || item.tradeType === "lease"
      ? item.tradeType : inferredTradeType(target || item) };
  });
  for (const market of ["lease", "sale"]) {
    const scoped = items.filter(item => item.tradeType === market);
    if (!scoped.length) continue;
    const scopedReport = { ...report, market, items: scoped, total: scoped.length };
    scopedReport.summary = deriveRunSummary(scopedReport, { ...(report.summary || {}), market });
    reports[market] = scopedReport;
  }
  return reports;
}

async function getRunReports() {
  const saved = await chrome.storage.local.get([RUN_REPORT_KEY, RUN_REPORTS_KEY]);
  const stored = saved[RUN_REPORTS_KEY] || {};
  const reports = { lease: stored.lease || null, sale: stored.sale || null };
  // Migrate the last legacy report lazily, including old mixed-market runs.
  // Keep the latest legacy report for recovery while presenting separate rows.
  const latest = await reportsByMarket(saved[RUN_REPORT_KEY], await getConfig());
  for (const market of ["lease", "sale"]) {
    if (latest[market] && (!reports[market] ||
        Number(latest[market].updatedAt || 0) >= Number(reports[market].updatedAt || 0))) reports[market] = latest[market];
  }
  return Object.fromEntries(Object.entries(reports).map(([market, report]) => [market, normalizeFinishedReport(report)]));
}

// One day's result per area for the first screen. Collecting one area again
// replaces that area only. The run report itself stays exactly one run.
function mergeDayReport(previous, report) {
  const day = value => new Date(value).toLocaleDateString("sv-SE");
  if (!previous || !Array.isArray(previous.items) || day(previous.startedAt) !== day(report.startedAt)) return report;
  const fresh = new Map(report.items.map(item => [item.key, item]));
  const keep = (old, item) => !item || ["pending", "skipped"].includes(item.status) ? old : item;
  const known = new Set(previous.items.map(item => item.key));
  return { ...report, startedAt: Math.min(previous.startedAt, report.startedAt), rerun: previous.rerun === true || previous.runId !== report.runId,
    items: previous.items.map(item => keep(item, fresh.get(item.key))).concat(report.items.filter(item => !known.has(item.key))) };
}

async function saveDayReports(report) {
  const days = (await chrome.storage.local.get(DAY_REPORTS_KEY))[DAY_REPORTS_KEY] || {};
  for (const [market, scoped] of Object.entries(await reportsByMarket(report, await getConfig()))) days[market] = mergeDayReport(days[market], scoped);
  await chrome.storage.local.set({ [DAY_REPORTS_KEY]: days });
}

async function getDayReports(runReports) {
  const days = (await chrome.storage.local.get(DAY_REPORTS_KEY))[DAY_REPORTS_KEY] || {};
  return Object.fromEntries(["lease", "sale"].map(market => [market,
    days[market] && days[market].runId === runReports[market]?.runId ? normalizeFinishedReport(days[market]) : runReports[market] || null]));
}

async function saveRunReport(report) {
  if (!report) return null;
  const previous = await getRunReport();
  report.updatedAt = Math.max(Number(report.updatedAt) || Date.now(), previous && previous.runId === report.runId ? Number(previous.updatedAt || 0) + 1 : 0);
  const reports = await getRunReports();
  Object.assign(reports, await reportsByMarket(report, await getConfig()));
  await chrome.storage.local.set({ [RUN_REPORT_KEY]: report, [RUN_REPORTS_KEY]: reports });
  await saveDayReports(report).catch(() => {});
  try {
    const stored = (await chrome.storage.local.get(REPORT_UPLOAD_KEY))[REPORT_UPLOAD_KEY];
    const queue = (Array.isArray(stored) ? stored : stored ? [stored] : []).filter(item => item.runId !== report.runId);
    queue.push(await minimalAutomationReport(report));
    await chrome.storage.local.set({ [REPORT_UPLOAD_KEY]: queue.slice(-10) });
    publishPendingAutomationReport().catch(() => {});
  } catch (_) {}
  return report;
}

async function automationReadiness(config) {
  config = config || await getConfig();
  const alarm = await chrome.alarms.get(ALARM_NAME).catch(() => null);
  let windows = {};
  try {
    const response = await fetch(chrome.runtime.getURL("windows-schedule.json"), {cache: "no-store"});
    if (response.ok) windows = await response.json();
  } catch (_) {}
  return { enabled: config.enabled === true, schedule: config.schedule,
    nextAlarmAt: alarm && Number(alarm.scheduledTime) || null,
    windowsSchedule: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(windows.schedule || "")) ? windows.schedule : "",
    windowsCheckedAt: Number(windows.checkedAt) || null, windowsNextRunAt: Number(windows.nextRunAt) || null,
    windowsTaskState: ["Ready", "Running", "Disabled"].includes(windows.taskState) ? windows.taskState : "Unknown" };
}

async function minimalAutomationReport(report) {
  const config = await getConfig();
  const allowedCounts = ["expected", "processed", "detailProcessed", "unchanged", "created", "updated", "review", "addressDeferred", "failed",
    "missingMarked", "deactivated", "adsReappeared"];
  return { version: 1, runId: report.runId, revision: Number(report.updatedAt), startedAt: Number(report.startedAt),
    active: report.active === true, finishedAt: report.finishedAt || null, extensionVersion: BACKGROUND_BUILD,
    readiness: await automationReadiness(config),
    items: (report.items || []).slice(0, 40).map((item, index) => {
      const target = (config.targets || []).find(target => targetKey(target) === item.key) || {};
      const districtText = [typeof target.district === "object" ? target.district && target.district.name : target.district,
        target.label, item.label].filter(Boolean).join(" ");
      const reason = failureReason(item);
      return { targetIndex: index, source: item.source, district: ["유성구", "대덕구", "중구", "서구", "동구"].find(value => districtText.includes(value)) || "",
        tradeType: item.tradeType || inferredTradeType(target), status: item.status,
        ...(item.firstInterruption?.code === "tab_frozen" && Number.isSafeInteger(item.firstInterruption.at)
          ? {firstInterruption: {code: "tab_frozen", at: item.firstInterruption.at}} : {}),
        ...(reason ? {reason} : {}),
        terminalCode: ["provider_auth", "provider_persisted_query", "provider_schema", "terminal", "deferred", "transient"].includes(item.terminalCode) ? item.terminalCode : "",
        counts: {...Object.fromEntries(allowedCounts.map(key => [key, Math.max(0, Math.floor(Number(item.counts && item.counts[key]) || 0))])),
          ...(item.counts?.newSourceAdsReported === true && Number.isSafeInteger(item.counts.newSourceAds) && item.counts.newSourceAds >= 0
            ? {newSourceAds: item.counts.newSourceAds, newSourceAdsReported: true} : {newSourceAdsReported: false}),
          presenceReported: item.counts?.presenceReported === true,
          presenceTracking: item.counts?.presenceTracking === true,
          presenceScopeEstablished: item.counts?.presenceScopeEstablished === true,
          presenceTrackingIssue: item.counts?.presenceTrackingIssue ? "동일 범위·전체목록 확인 필요" : ""} };
    }) };
}

async function publishPendingAutomationReport(tabId = null, force = false) {
  if (reportUploadBusy || (!force && Date.now() - reportUploadAt < 30000)) return false;
  const state = await getRunState();
  tabId = Number.isInteger(tabId) ? tabId : state && state.currentTabId;
  if (!Number.isInteger(tabId)) return false;
  const stored = (await chrome.storage.local.get(REPORT_UPLOAD_KEY))[REPORT_UPLOAD_KEY];
  const queue = Array.isArray(stored) ? stored : stored ? [stored] : [];
  // During a run, first deliver an earlier run's unsent final result: the
  // current run is saved again every few seconds and would always win. A final
  // result that keeps failing gives way so it cannot block live progress.
  const latest = queue[queue.length - 1];
  const waiting = force ? null : queue.find(item => item !== latest && item.active !== true &&
    Number(reportUploadFailures.get(item.runId) || 0) < 3);
  const pending = waiting || latest;
  if (!pending) return true;
  reportUploadBusy = true;
  reportUploadAt = Date.now();
  try {
    const response = await Promise.race([
      chrome.tabs.sendMessage(tabId, {type: "JS_AUTO_PUBLISH_REPORT", report: pending}),
      delay(6000).then(() => ({ok: false}))
    ]);
    if (!response || !response.ok) {
      reportUploadFailures.set(pending.runId, Number(reportUploadFailures.get(pending.runId) || 0) + 1);
      return false;
    }
    reportUploadFailures.delete(pending.runId);
    const stillQueued = (await chrome.storage.local.get(REPORT_UPLOAD_KEY))[REPORT_UPLOAD_KEY];
    const remaining = (Array.isArray(stillQueued) ? stillQueued : stillQueued ? [stillQueued] : []).filter(item => item.runId !== pending.runId || item.revision !== pending.revision);
    await chrome.storage.local.set({ [REPORT_UPLOAD_KEY]: remaining });
    return true;
  } catch (_) { return false; }
  finally { reportUploadBusy = false; }
}

function resultCounts(result) {
  const payload = result && result.result || {};
  const session = payload.session || {};
  const totals = payload.totals || session.totals || {};
  const number = (...values) => {
    for (const value of values) {
      if (value == null || value === "") continue;
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return 0;
  };
  const presence = {...session, ...(session.totals || {}), ...totals, ...payload};
  const newSourceCounts = presence.newSourceAdsReported === true && Number.isSafeInteger(presence.newSourceAds) && presence.newSourceAds >= 0
    ? {newSourceAds: presence.newSourceAds, newSourceAdsReported: true} : {newSourceAdsReported: false};
  const presenceKnown = Object.prototype.hasOwnProperty.call(presence, "presenceReported")
    ? presence.presenceReported === true
    : ["missingMarked", "deactivated", "presenceTracking", "presenceScopeEstablished", "presenceTrackingIssue", "adsReappeared"]
      .some(key => Object.prototype.hasOwnProperty.call(presence, key));
  const presenceCounts = presenceKnown ? {presenceReported: true,
    missingMarked: number(presence.missingMarked), deactivated: number(presence.deactivated), adsReappeared: number(presence.adsReappeared),
    presenceTracking: presence.presenceTracking === true, presenceScopeEstablished: presence.presenceScopeEstablished === true,
    presenceTrackingIssue: String(presence.presenceTrackingIssue || "").slice(0, 500)} : {};
  if (cleanSource(payload.source) === "daangn") {
    const unchanged = number(totals.skippedUnchanged);
    const detailProcessed = number(totals.processed);
    const excluded = number(totals.failed);
    const addressDeferred = Math.min(excluded, number(totals.addressMissing));
    const proof = totals.completionProof || {};
    const selectedComplete = proof.version === 1 && proof.listExhausted === true &&
      Number(proof.expected) >= 0 && Number(proof.expected) === Number(proof.observed) &&
      Number(proof.observed) === Number(proof.processed) &&
      Number(proof.observed) === Number(totals.found) && Number(proof.processed) === unchanged + detailProcessed;
    const hasProviderProof = Object.prototype.hasOwnProperty.call(proof, "terminalReached");
    const providerComplete = proof.terminalReached === true && proof.listComplete === true && proof.scopeVerified === true &&
      Number.isInteger(proof.observedUniqueCount) && proof.observedUniqueCount >= 0 &&
      Number.isFinite(Date.parse(proof.capturedAt)) && Array.isArray(proof.issueCodes) && !proof.issueCodes.length &&
      (proof.observedUniqueCount > 0 || proof.emptyConfirmed === true) &&
      (proof.expectedCountKnown !== true || Number.isInteger(proof.providerExpectedCount) &&
        proof.providerExpectedCount === proof.observedUniqueCount);
    return {
      version: 2, expected: number(totals.found),
      processed: unchanged + detailProcessed, detailProcessed, unchanged,
      listComplete: selectedComplete && (hasProviderProof ? providerComplete : Number(proof.expected) > 0),
      created: number(totals.created), updated: number(totals.updated), review: number(totals.review),
      addressDeferred, failed: excluded - addressDeferred, ...presenceCounts, ...newSourceCounts
    };
  }
  return {
    expected: number(session.expectedCount, session.manifestCount, totals.found, totals.total, payload.expectedCount, payload.selectedCount),
    processed: number(session.processedCount, session.observed, totals.processed, payload.processedCount, payload.processed, payload.selectedCount),
    created: number(payload.created, totals.created, session.created),
    updated: number(payload.updated, totals.updated, session.updated),
    review: number(payload.review, totals.review, session.review),
    unchanged: number(payload.unchanged, totals.unchanged, session.unchanged),
    addressDeferred: number(session.addressMissing, totals.addressDeferred, totals.addressMissing),
    failed: number(session.failureCount, payload.failed, totals.failed, session.failed), ...presenceCounts, ...newSourceCounts
  };
}

function mergeCountSnapshots(previous, incoming) {
  const output = { ...(previous || {}) };
  const numericKeys = new Set([
    "expected", "processed", "detailProcessed", "unchanged",
    "created", "updated", "review", "addressDeferred", "failed", "missingMarked", "deactivated", "adsReappeared", "newSourceAds"
  ]);
  Object.entries(incoming || {}).forEach(([key, value]) => {
    if (numericKeys.has(key)) {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      output[key] = Math.max(Number(output[key] || 0), parsed);
      return;
    }
    if (key === "listComplete") {
      output[key] = output[key] === true || value === true;
      return;
    }
    if (value !== undefined) output[key] = value;
  });
  return output;
}

function progressCounts(target, stage) {
  const source = cleanSource(target && target.source);
  if (!["naver", "daangn"].includes(source) || !stage || typeof stage !== "object" || stage.provisional === true) return {};
  const number = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };
  const unchanged = number(stage.unchanged);
  // Naver's dashboard already includes unchanged listings in processed.
  // Daangn reports detail work separately, so its unchanged count is added.
  const processed = number(stage.processed) + (source === "daangn" ? unchanged : 0);
  const detailProcessed = source === "naver" ? Math.max(0, processed - unchanged) : number(stage.processed);
  return {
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
}

function resultDiagnostics(result) {
  const payload = result && result.result || {};
  if (cleanSource(payload.source) !== "daangn") return [];
  // Only public IDs and reasons enter the report; never raw detail/contact data.
  return (Array.isArray(payload.totals?.detailErrors) ? payload.totals.detailErrors : []).slice(-60)
    .map(error => ({ sourceId: String(error.sourceId || "").slice(0, 40),
      message: String(error.message || "확인 필요").slice(0, 300) }));
}

function resultNotice(result) {
  const payload = result && result.result || {};
  const counts = resultCounts(result);
  const presence = counts.presenceReported ? [counts.presenceTrackingIssue ? "종료판정보류" : counts.presenceScopeEstablished
    ? "비교기준저장" : counts.presenceTracking ? `원본광고 미노출 ${Number(counts.deactivated || 0)}건` : "",
    counts.adsReappeared ? `원본광고 재등장 ${counts.adsReappeared}건` : ""].filter(Boolean) : [];
  if (counts.version === 2) {
    const issues = (payload.completionIssues || []).filter(issue =>
      !/^(?:실패 \d+건|주소·층 오류 \d+건)$/.test(String(issue)));
    if (counts.addressDeferred) issues.push(`정확한 지번 미제공 ${counts.addressDeferred}건 · 지도 등록 보류`);
    if (counts.failed) issues.push(`조회·저장 실패 ${counts.failed}건`);
    return [counts.listComplete ? "전체 목록 확인 완료" : "목록 완전성 확인 필요", ...issues, ...presence].join(" · ");
  }
  const issues = [...(payload.completionIssues || payload.session?.completionIssues || [])];
  if (counts.failed && !issues.some(issue => /실패/.test(String(issue)))) issues.push(`조회·저장 실패 ${counts.failed}건`);
  return ["목록 처리 완료 · 확인사항: " + (issues.join(", ") || "일부 제공처 정보 누락"), ...presence].join(" · ");
}

async function updateRunReport(state, target, status, details = {}) {
  if (!state || !target) return null;
  const report = await getRunReport();
  if (!report || report.runId !== state.runId) return null;
  const key = targetKey(target);
  const item = report.items.find((entry) => entry.key === key);
  if (!item) return report;
  const nextDetails = { ...details };
  const replaceCounts = nextDetails.replaceCounts === true;
  const incrementRetry = nextDetails.incrementRetry === true;
  delete nextDetails.replaceCounts;
  delete nextDetails.incrementRetry;
  if (nextDetails.counts) {
    nextDetails.counts = replaceCounts
      ? { ...nextDetails.counts }
      : mergeCountSnapshots(item.counts, nextDetails.counts);
  }
  if (incrementRetry) nextDetails.retryCount = Math.max(0, Number(item.retryCount || 0)) + 1;
  Object.assign(item, { status, updatedAt: Date.now(), ...nextDetails });
  report.active = Boolean(state.active);
  report.summary = deriveRunSummary(report, state.summary || {});
  state.summary = { ...report.summary };
  report.updatedAt = Date.now();
  return saveRunReport(report);
}

async function finalizeRun(state, reportTabId = null) {
  if (!state) return { ok: false, completed: 0, failed: 0, errors: [] };
  const existingReport = await getRunReport();
  if (state.finalizedAt || (existingReport && existingReport.runId === state.runId &&
      existingReport.active === false && existingReport.finishedAt)) {
    return existingReport && existingReport.summary || state.summary || { ok: false, completed: 0, failed: 0, errors: [] };
  }
  state.active = false;
  state.phase = "finalizing";
  state.finalizedAt = Date.now();
  await saveRunState(state);
  const report = existingReport && existingReport.runId === state.runId ? existingReport : null;
  if (report) report.active = false;
  const summary = report
    ? deriveRunSummary(report, state.summary || {})
    : { ...(state.summary || { completed: 0, failed: 0, errors: [] }), ok: false };
  state.summary = { ...summary };
  const normal = Math.max(0, Number(summary.completed || 0) -
    Number(summary.deferred || 0) - Number(summary.partial || 0) - Number(summary.skipped || 0));
  await appendLog({
    level: summary.ok && !summary.partial ? "success" : "warning",
    message: `자동수집 종료: 정상 ${normal}, 주소보류 ${Number(summary.deferred || 0)}, 부분완료 ${Number(summary.partial || 0)}, 실패 ${summary.failed}${summary.skipped ? `, 제외 ${summary.skipped}` : ""}`,
    result: summary
  });
  if (report) {
    report.active = false;
    report.finishedAt = state.finalizedAt;
    report.updatedAt = state.finalizedAt;
    report.summary = { ...summary };
    await saveRunReport(report);
  }
  // Report upload failure never changes the collection result. Keep it queued.
  if (reportUploadBusy) await delay(6100);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await publishPendingAutomationReport(reportTabId, true)) break;
    if (attempt < 2) await delay(2000);
  }
  const scheduledReason = isScheduledRunReason(state.reason) && marketForRun(state) === "lease";
  const fullySettled = Boolean(report && Array.isArray(report.items) && report.items.length &&
    report.items.every((item) => terminalReportStatus(item.status)));
  if (scheduledReason && fullySettled) {
    await chrome.storage.local.set({
      [LAST_SCHEDULE_KEY]: scheduledRunDateKey(state, await getConfig()),
      [LAST_VERSION_RUN_KEY]: chrome.runtime.getManifest().version
    });
  }
  await chrome.alarms.clear(RECOVERY_ALARM_NAME);
  const notificationConfig = await getConfig();
  const hasPartial = Number(summary.partial || 0) > 0 || Number(summary.deferred || 0) > 0;
  const notify = summary.failed ? notificationConfig.notifyFailure !== false : hasPartial ? notificationConfig.notifyPartial !== false : notificationConfig.notifyComplete === true;
  if (notify && !state.stopRequestedAt) {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icon.svg",
      title: `${marketForRun(state) === "sale" ? "매매" : "상가임대"} ${summary.failed || hasPartial ? "수집 확인 필요" : "수집 완료"}`,
      message: `정상 ${normal}개 · 주소보류 ${Number(summary.deferred || 0)}개 · 부분완료 ${Number(summary.partial || 0)}개 · 실패 ${summary.failed}개`
    }).catch(() => {});
  }
  await restoreSaleCollectorTabPolicy(state);
  await chrome.storage.local.remove([RUN_STATE_KEY, RUN_LOCK_KEY]);
  await cleanupAuxiliaryTabs();
  // Launch only on a later serialized alarm. Starting the lease here could
  // reuse the just-finished sale tab before its caller closes that tab.
  if ((await chrome.storage.local.get(PENDING_SCHEDULE_KEY))[PENDING_SCHEDULE_KEY]) {
    chrome.alarms.create(RECOVERY_ALARM_NAME, { when: Date.now() + 1000 });
  }
  return summary;
}

// A run that ends after midnight still belongs to the day it started. Using
// the finish date made the next 11:00 run look finished before it began.
// Once today's own time has passed, a late finish does stand for today.
function scheduledRunDateKey(state, config) {
  const finished = new Date(Number(state.finalizedAt) || Date.now());
  if (scheduleIsDue(config, finished)) return localDateKey(finished);
  return localDateKey(new Date(Number(state.startedAt) || finished.getTime()));
}

// The user pressed stop. Saved listings stay; nothing further is opened.
async function finishStoppedRun(state, tabId = null) {
  const report = await getRunReport();
  const now = Date.now();
  if (report && report.runId === state.runId) {
    for (const item of report.items || []) {
      if (terminalReportStatus(item.status)) continue;
      const started = item.status !== "pending";
      Object.assign(item, { status: started ? "partial" : "skipped", stoppedByUser: true, finishedAt: now, updatedAt: now,
        progressStage: null, message: started ? "직접 중지 · 여기까지 저장한 매물은 그대로 있습니다." : "직접 중지 · 이번에는 수집하지 않았습니다." });
    }
    report.updatedAt = now;
    await saveRunReport(report);
  }
  state.retryQueue = [];
  await appendLog({ level: "info", message: "사용자가 수집을 중지했습니다. 저장한 매물은 그대로 있습니다." });
  const result = await finalizeRun(state, tabId);
  if (state.closeTabs && tabId) await chrome.tabs.remove(tabId).catch(() => {});
  return result;
}

async function stopActiveRun() {
  const state = await getRunState();
  if (!state || !state.active) return { ok: true, stopped: true, message: "진행 중인 수집이 없습니다." };
  state.stopRequestedAt = state.stopRequestedAt || Date.now();
  await saveRunState(state);
  if (!Number.isInteger(state.currentTabId)) {
    await finishStoppedRun(state);
    return { ok: true, stopped: true, message: "수집을 중지했습니다. 저장한 매물은 그대로 있습니다." };
  }
  // The page's own safe stop finishes the batch being saved, then reports back.
  const response = await Promise.race([
    chrome.tabs.sendMessage(state.currentTabId, { type: "JS_AUTO_STOP_TARGET", targetRunId: state.targetRunId }).catch(() => null),
    delay(5000).then(() => null)
  ]);
  return { ok: true, stopped: false, message: response && response.ok
    ? "저장 중인 매물까지만 마치고 멈춥니다." : "지금 지역이 끝나는 대로 멈춥니다." };
}

async function restartPersistedRun(state, reason) {
  const staleTabId = state.currentTabId;
  state.currentTabId = null;
  state.targetRunId = null;
  state.targetStartedAt = null;
  state.runtimeStartedAt = null;
  state.lastHeartbeatAt = null;
  state.lastProgressAt = null;
  state.lastProgressFingerprint = "";
  state.progressMessage = "";
  state.progressStage = null;
  state.initialPageSignalPending = false;
  state.phase = "resuming";
  await saveRunState(state);
  await chrome.storage.local.set({ [RUN_LOCK_KEY]: { startedAt: Date.now() } });
  if (staleTabId) await chrome.tabs.remove(staleTabId).catch(() => {});
  await appendLog({ level: "info", message: reason || "중단된 자동수집을 저장 지점부터 이어서 실행합니다." });
  return launchCurrentTarget(state);
}

async function reconcileRunAfterUpdate(state, config) {
  if (!state?.active || state.resultPolicyBuild === BACKGROUND_BUILD) return state;
  const report = await getRunReport();
  if (!report || report.runId !== state.runId) return state;
  ensureRunCollections(state, report);
  const registered = new Set((config.targets || []).map(targetKey));
  const enabled = new Set((config.targets || []).filter(target => target.enabled !== false).map(targetKey));
  let changed = 0;
  for (const item of report.items || []) {
    const source = cleanSource(item.source);
    const counts = item.counts || {};
    const target = state.allTargets.find(target => targetKey(target) === item.key);
    const retrySaveFailure = source === "naver" && ["partial", "completed"].includes(item.status) &&
      registered.has(item.key) && target && inferredTradeType(target) === marketForRun(state) && Number(counts.failed) > 0 &&
      Number(target.retryCycle || 0) < MAX_DEFERRED_RETRY_CYCLES &&
      Date.now() - Number(state.startedAt || Date.now()) < MAX_RUN_AGE_MS;
    if (retrySaveFailure) {
      item.previousStatus = item.status;
      item.previousMessage = item.message || "";
      item.status = "retry_wait";
      item.finishedAt = null;
      item.updatedAt = Date.now();
      item.message = `저장 실패 ${counts.failed}건 · 최신 목록으로 자동 재확인`;
      state.completedKeys = state.completedKeys.filter(key => key !== item.key);
      if (!state.retryQueue.some(target => targetKey(target) === item.key)) {
        state.retryQueue.push({...target, retryCycle: Number(target.retryCycle || 0) + 1});
      }
      changed += 1;
      continue;
    }
    const removedGongsil = source === "gongsil" && !enabled.has(item.key);
    const addressOnly = source === "daangn" && ["retry_wait", "retrying", "partial"].includes(item.status) &&
      counts.version === 2 && counts.listComplete === true && Number(counts.expected) > 0 &&
      Number(counts.processed) === Number(counts.expected) && Number(counts.addressDeferred) > 0 &&
      Number(counts.failed) === 0;
    if (!removedGongsil && !addressOnly) continue;
    item.previousStatus = item.status;
    item.previousMessage = item.message || "";
    item.status = removedGongsil ? "skipped" : "deferred";
    item.finishedAt = Date.now();
    item.updatedAt = Date.now();
    item.message = removedGongsil ? "사용자가 자동수집 대상에서 제외 · 수동 수집"
      : `전체목록 확인 완료 · 주소 보류 ${counts.addressDeferred}건 · 불필요한 재시도 해제`;
    rememberCompletedTarget(state, item);
    changed += 1;
  }
  state.resultPolicyBuild = BACKGROUND_BUILD;
  if (changed) {
    report.summary = deriveRunSummary(report, state.summary || {});
    report.updatedAt = Date.now();
    state.summary = { ...report.summary };
    const completed = new Set(state.completedKeys);
    const retryByKey = new Map((state.retryQueue || []).map(target => [targetKey(target), target]));
    state.targets = state.allTargets.filter(target => !completed.has(targetKey(target)))
      .map(target => retryByKey.get(targetKey(target)) || target);
    state.index = 0;
    state.retryQueue = [];
    state.retryAt = null;
    await saveRunReport(report);
    await appendLog({level: "info", message: `업데이트 수집 판정 정리 ${changed}개 · 저장 실패 자동 재확인 · 완료 지역 보존`});
  }
  await saveRunState(state);
  return state;
}

async function reconnectReloadedCollectorPage(senderTabId) {
  const state = await getRunState();
  const reconnectable = new Set(["loading", "starting-collector", "collecting"]);
  if (!state || !state.active || !reconnectable.has(state.phase)) {
    return { ok: true, skipped: true };
  }
  if (!Number.isInteger(senderTabId) || state.currentTabId !== senderTabId) {
    return { ok: true, skipped: true };
  }
  // The content script sends one ready signal for the normal first document
  // load. It is not a reload and must not start the collector a second time.
  if (state.initialPageSignalPending === true) {
    state.initialPageSignalPending = false;
    await saveRunState(state);
    return { ok: true, skipped: true, initialLoad: true };
  }
  const target = (state.targets || [])[state.index];
  if (!target || !state.targetRunId) return { ok: true, skipped: true };
  try {
    state.phase = "starting-collector";
    state.progressMessage = "새로고침된 수집 화면 재연결 중";
    await saveRunState(state);
    await sendRunMessage(senderTabId, target, state.targetRunId, state.runId);
    const latest = await getRunState();
    if (!latest || latest.runId !== state.runId || latest.targetRunId !== state.targetRunId) {
      return { ok: true, skipped: true };
    }
    const now = Date.now();
    latest.phase = "collecting";
    latest.runtimeStartedAt = now;
    latest.lastHeartbeatAt = now;
    latest.lastProgressAt = now;
    latest.lastProgressFingerprint = "";
    latest.progressMessage = "수집 재연결 완료";
    await saveRunState(latest);
    await appendLog({
      level: "info",
      source: target.source,
      target: target.label,
      message: "수집 탭 새로고침을 감지해 마지막 저장 지점부터 즉시 다시 연결했습니다."
    });
    return { ok: true, reconnected: true };
  } catch (error) {
    await appendLog({
      level: "warning",
      source: target.source,
      target: target.label,
      message: "새로고침된 수집 탭 재연결에 실패해 새 탭으로 복구합니다."
    });
    await restartPersistedRun(state, "새로고침된 수집 탭을 새 탭에서 저장 지점부터 복구합니다.");
    return { ok: true, restarted: true, message: String(error && error.message || error) };
  }
}

async function updateTargetHeartbeat(message, senderTabId) {
  const state = await getRunState();
  const heartbeatPhases = new Set(["starting-collector", "collecting"]);
  if (!state || !state.active || !heartbeatPhases.has(state.phase)) return { ok: true, skipped: true };
  if (message.runId !== state.runId || message.targetRunId !== state.targetRunId) {
    return { ok: true, skipped: true };
  }
  if (!Number.isInteger(senderTabId) || senderTabId !== state.currentTabId) {
    return { ok: true, skipped: true };
  }
  await ensureWatchdogAlarm();
  const now = Date.now();
  const fingerprint = String(message.progressFingerprint || "").slice(0, 1_000);
  const progressMessage = String(message.progressMessage || "").slice(0, 180);
  const progressStage = message.progressStage && typeof message.progressStage === "object"
    ? JSON.parse(JSON.stringify(message.progressStage)).valueOf()
    : null;
  state.lastHeartbeatAt = now;
  if (!state.lastProgressAt || (fingerprint && fingerprint !== state.lastProgressFingerprint)) {
    state.lastProgressAt = now;
    state.lastProgressFingerprint = fingerprint;
  }
  state.progressMessage = progressMessage;
  state.progressStage = progressStage;
  await saveRunState(state);
  const target = (state.targets || [])[state.index];
  if (target) {
    const counts = progressCounts(target, progressStage);
    await updateRunReport(state, target, "running", {
      message: progressMessage,
      progressStage,
      progressUpdatedAt: now,
      // Naver resets its comparison counter before detail work. Its latest
      // dashboard snapshot is authoritative; monotonic merging overstates it.
      ...(Object.keys(counts).length ? {
        counts,
        replaceCounts: cleanSource(target.source) === "naver"
      } : {})
    });
  }
  return { ok: true, heartbeat: true };
}

async function thawFrozenSaleTarget(state, tab) {
  const target = state?.targets?.[state.index];
  if (!state?.active || !state.targetRunId ||
      !["loading", "starting-collector", "collecting"].includes(state.phase) ||
      !Number.isInteger(tab?.id) || tab.id !== state.currentTabId || tab.frozen !== true || tab.discarded ||
      !target || providerSourceFromTab(tab) !== cleanSource(target.source) ||
      Date.now() - Number(state.targetStartedAt || state.startedAt || 0) > MAX_TARGET_RUNTIME_MS) return false;
  const report = await getRunReport();
  const item = report?.runId === state.runId && report.items?.find(entry => entry.key === targetKey(target));
  if (item && !item.firstInterruption) await updateRunReport(state, target, item.status,
    {firstInterruption: {code: "tab_frozen", at: Date.now()}});
  try {
    // autoDiscardable protects against discard, not freeze. Activation resumes
    // timers/handlers without reloading the provider or replacing its checkpoint.
    // Restore only this collector window, without requesting foreground focus.
    if (Number.isInteger(tab.windowId) && chrome.windows?.get && chrome.windows?.update) {
      const window = await chrome.windows.get(tab.windowId);
      if (window.state === "minimized") await chrome.windows.update(tab.windowId, {state: "normal", focused: false});
    }
    await chrome.tabs.update(tab.id, {active: true});
    return true;
  } catch (_) {
    state.connectionIssueV42 = "tab_frozen";
    return false;
  }
}

async function probeCurrentTarget(state, knownTab = null) {
  if (!state?.active || !Number.isInteger(state.currentTabId) || !state.targetRunId) return false;
  const tab = knownTab || await chrome.tabs.get(state.currentTabId).catch(() => null);
  state.connectionIssueV42 = !tab ? "tab_missing" : tab.discarded ? "tab_discarded"
    : tab.frozen ? "tab_frozen" : tab.status === "loading" ? "tab_loading" : "no_response";
  if (!tab || tab.discarded) return false;
  if (tab.frozen && !await thawFrozenSaleTarget(state, tab)) return false;
  let timer;
  try {
    const response = await Promise.race([
      chrome.tabs.sendMessage(state.currentTabId, {
        type: "JS_AUTO_PING_TARGET",
        runId: state.runId,
        targetRunId: state.targetRunId
      }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), COLLECTION_PROBE_TIMEOUT_MS);
      })
    ]).catch(() => null);
    if (!response || response.ok !== true || response.active !== true) {
      if (response && response.ok === true && response.active !== true) state.connectionIssueV42 = "runtime_missing";
      return false;
    }
    state.connectionIssueV42 = "";
    await updateTargetHeartbeat({
      runId: state.runId,
      targetRunId: state.targetRunId,
      progressFingerprint: response.progressFingerprint,
      progressMessage: response.progressMessage,
      progressStage: response.progressStage
    }, state.currentTabId);
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function scheduleRecovery(state, delayMinutes, message) {
  state.phase = "retry-wait";
  state.retryAt = Date.now() + Math.max(1, Number(delayMinutes) || 1) * 60 * 1000;
  await saveRunState(state);
  chrome.alarms.create(RECOVERY_ALARM_NAME, { when: state.retryAt });
  await appendLog({ level: "warning", message });
  return { ok: true, retryScheduled: true, retryAt: state.retryAt };
}

function resetTargetRuntimeState(state) {
  state.currentTabId = null;
  state.targetRunId = null;
  state.targetStartedAt = null;
  state.runtimeStartedAt = null;
  state.lastHeartbeatAt = null;
  state.lastProgressAt = null;
  state.lastProgressFingerprint = "";
  state.progressMessage = "";
  state.progressStage = null;
  state.initialPageSignalPending = false;
  state.targetAttempt = 1;
}

async function failPendingSourceTargets(state, target, circuit) {
  const source = cleanSource(target && target.source);
  if (!source) return null;
  state.retryQueue = uniqueTargets(state.retryQueue).filter((item) => cleanSource(item.source) !== source);
  const report = await getRunReport();
  if (!report || report.runId !== state.runId) return null;
  const now = Date.now();
  const currentKey = targetKey(target);
  const message = `동일 공급처 ${source} 오류로 자동 재시도를 중단했습니다. · ${String(circuit.message || "확인 필요").slice(0, 220)}`;
  (Array.isArray(report.items) ? report.items : []).forEach((item) => {
    if (cleanSource(item.source) !== source || terminalReportStatus(item.status) || item.key === currentKey) return;
    Object.assign(item, {
      status: "failed",
      finishedAt: now,
      updatedAt: now,
      message,
      terminalCode: circuit.code,
      circuitBlocked: true
    });
    rememberCompletedTarget(state, item);
  });
  report.summary = deriveRunSummary(report, state.summary || {});
  report.updatedAt = now;
  state.summary = { ...report.summary };
  await saveRunReport(report);
  return report;
}

async function continueOrRetryCycle(state, completedTabId) {
  if (state.stopRequestedAt) return finishStoppedRun(state, completedTabId);
  if (state.index < state.targets.length) return launchCurrentTarget(state, completedTabId);
  const completed = new Set(Array.isArray(state.completedKeys) ? state.completedKeys.map(String) : []);
  const retryQueue = uniqueTargets(state.retryQueue).filter((target) =>
    !completed.has(targetKey(target)) && !activeSourceCircuit(state, target));
  if (!retryQueue.length) {
    const result = await finalizeRun(state, completedTabId);
    if (state.closeTabs && completedTabId) await chrome.tabs.remove(completedTabId).catch(() => {});
    return result;
  }
  const cycle = Math.max(...retryQueue.map((target) => Number(target.retryCycle || 1)), 1);
  const ordinaryRetryAt = Date.now() + Math.min(30, 5 * cycle) * 60000;
  const dueAt = target => Number(target.pendingSaveRetryAtV56) || ordinaryRetryAt;
  state.targets = retryQueue.sort((a, b) => dueAt(a) - dueAt(b));
  state.retryQueue = [];
  state.index = 0;
  state.currentTabId = null;
  state.targetRunId = null;
  state.targetStartedAt = null;
  state.targetAttempt = 1;
  if (completedTabId) await chrome.tabs.remove(completedTabId).catch(() => {});
  const delayMinutes = Math.max(1, (dueAt(state.targets[0]) - Date.now()) / 60000);
  return scheduleRecovery(state, delayMinutes,
    `미완료 대상 ${state.targets.length}개를 ${Math.max(1, Math.ceil(delayMinutes))}분 뒤 마지막 저장 지점부터 다시 실행합니다.`);
}

async function cleanupAuxiliaryTabs() {
  const extensionBase = `chrome-extension://${chrome.runtime.id}/`;
  const pages = await chrome.tabs.query({}).catch(() => []);
  const statusTabs = pages.filter((tab) => tab.url === `${extensionBase}options.html`);
  const removable = pages.filter((tab) =>
    tab.url && (tab.url.startsWith(`${extensionBase}autorun.html`) ||
      tab.url.startsWith("edge://newtab") || tab.url.startsWith("about:blank")));
  statusTabs.slice(1).forEach((tab) => removable.push(tab));
  await Promise.all(removable.map((tab) => chrome.tabs.remove(tab.id).catch(() => {})));
}

function providerSourceFromUrl(value) {
  try {
    const host = new URL(String(value || "")).hostname.toLowerCase();
    if (/^(?:new|fin)\.land\.naver\.com$/.test(host)) return "naver";
    if (host === "realty.daangn.com") return "daangn";
    if (/(?:^|\.)gongsilbox\.com$/.test(host)) return "gongsil";
  } catch (_) {}
  return "";
}

function providerSourceFromTab(tab) {
  return providerSourceFromUrl(tab && tab.pendingUrl) || providerSourceFromUrl(tab && tab.url);
}

async function protectSaleCollectorTab(state, tab) {
  if (!state?.active || !Number.isInteger(tab && tab.id) || !providerSourceFromTab(tab)) return;
  if (!state.saleTabPolicyV42 || state.saleTabPolicyV42.tabId !== tab.id) {
    state.saleTabPolicyV42 = {tabId: tab.id, autoDiscardable: tab.autoDiscardable !== false};
  }
  // Persist the previous per-tab policy before changing it. MV3 worker restarts
  // must not turn a temporary collection guard into a permanent tab setting.
  await saveRunState(state);
  await chrome.tabs.update(tab.id, {autoDiscardable: false}).catch(() => appendLog({
    level: "warning", market: marketForRun(state), message: "수집 탭의 메모리 회수 방지를 적용하지 못했습니다. 진행 신호를 계속 확인합니다."
  }));
}

async function restoreSaleCollectorTabPolicy(state) {
  const policy = state && state.saleTabPolicyV42;
  if (!policy || !Number.isInteger(policy.tabId) || typeof policy.autoDiscardable !== "boolean") return;
  const tab = await chrome.tabs.get(policy.tabId).catch(() => null);
  if (tab && providerSourceFromTab(tab) && tab.autoDiscardable === false) {
    await chrome.tabs.update(tab.id, {autoDiscardable: policy.autoDiscardable}).catch(() => {});
  }
}

async function removeRedundantProviderTabs(keepTabId = null) {
  const pages = await chrome.tabs.query({}).catch(() => []);
  const providerTabs = pages.filter((tab) =>
    Number.isInteger(tab && tab.id) && providerSourceFromTab(tab));
  const keep = Number.isInteger(keepTabId)
    ? providerTabs.find((tab) => tab.id === keepTabId)
    : null;
  const removable = providerTabs.filter((tab) => !keep || tab.id !== keep.id);
  await Promise.all(removable.map((tab) => chrome.tabs.remove(tab.id).catch(() => {})));
  return { keep: keep || null, removed: removable.length, providerTabs };
}

async function acquireSingleProviderTab(runtimeTarget, reuseTabId = null) {
  const pages = await chrome.tabs.query({}).catch(() => []);
  const providerTabs = pages.filter((tab) =>
    Number.isInteger(tab && tab.id) && providerSourceFromTab(tab));
  const targetSource = cleanSource(runtimeTarget && runtimeTarget.source);
  let tab = null;
  if (Number.isInteger(reuseTabId)) {
    tab = pages.find((candidate) => candidate && candidate.id === reuseTabId) ||
      await chrome.tabs.get(reuseTabId).catch(() => null);
  }
  if (!tab) {
    tab = providerTabs.find((candidate) =>
      providerSourceFromTab(candidate) === targetSource) || providerTabs[0] || null;
  }
  await Promise.all(providerTabs
    .filter((candidate) => !tab || candidate.id !== tab.id)
    .map((candidate) => chrome.tabs.remove(candidate.id).catch(() => {})));
  if (tab) {
    const candidateId = tab.id;
    tab = await chrome.tabs.update(candidateId, { url: runtimeTarget.url, active: false }).catch(() => null);
    if (!tab) await chrome.tabs.remove(candidateId).catch(() => {});
  }
  if (!tab) tab = await chrome.tabs.create({ url: runtimeTarget.url, active: false });
  return tab;
}

async function launchCurrentTarget(state, reuseTabId = null) {
  if (!state || !state.active) return { ok: false, message: "실행 중인 자동수집이 없습니다." };
  if (state.stopRequestedAt) return finishStoppedRun(state, reuseTabId);
  const report = await getRunReport();
  ensureRunCollections(state, report);
  const completed = new Set(state.completedKeys);
  while (state.index < state.targets.length) {
    const candidate = state.targets[state.index];
    const key = targetKey(candidate);
    if (completed.has(key)) {
      state.index += 1;
      continue;
    }
    let scopeError = "";
    const market = isScheduledRunReason(state.reason) ? "lease"
      : state.market === "sale" || state.market === "lease" ? state.market : marketForRun(state);
    if (inferredTradeType(candidate) !== market) {
      scopeError = "실행 중인 거래유형과 다른 대상은 수집하지 않았습니다. 임대·매매 영역에서 따로 실행해 주세요.";
    } else {
      try { validateTarget(candidate); }
      catch (error) { scopeError = String(error && error.message || error); }
    }
    if (scopeError) {
      await updateRunReport(state, candidate, "failed", {
        finishedAt: Date.now(), message: scopeError, terminalCode: "terminal"
      });
      rememberCompletedTarget(state, candidate);
      completed.add(key);
      state.index += 1;
      continue;
    }
    const circuit = activeSourceCircuit(state, candidate);
    if (!circuit) break;
    await updateRunReport(state, candidate, "failed", {
      finishedAt: Date.now(),
      message: `공급처 자동 재시도 차단 중 · ${String(circuit.message || "확인 필요").slice(0, 240)}`,
      terminalCode: circuit.code,
      circuitBlocked: true
    });
    rememberCompletedTarget(state, candidate);
    completed.add(key);
    state.index += 1;
  }
  if (state.index >= state.targets.length) {
    resetTargetRuntimeState(state);
    state.phase = "between-targets";
    await saveRunState(state);
    return continueOrRetryCycle(state, reuseTabId);
  }

  const target = state.targets[state.index];
  const notBefore = Math.max(Number(target.pendingSaveRetryAtV56) || 0, Number(target.retryNotBefore) || 0);
  if (notBefore > Date.now()) return scheduleRecovery(state,
    (notBefore - Date.now()) / 60000,
    "예약된 재시도 시각까지 대기한 뒤 미완료 지역만 자동으로 이어갑니다.");
  delete target.pendingSaveRetryAtV56;
  delete target.retryNotBefore;
  const runtimeTarget = { ...target, url: automaticTargetRuntimeUrl(target) };
  const startedAt = Date.now();
  const targetRunId = `${state.runId}-${state.index}-${Math.random().toString(36).slice(2, 8)}`;
  let tab = null;
  try {
    // Persist the new attempt before navigation can fail. Otherwise the catch
    // result has a different ID from storage and gets ignored as an old event.
    state.currentTabId = null;
    state.targetRunId = targetRunId;
    state.targetStartedAt = startedAt;
    state.phase = "launching";
    await saveRunState(state);
    await updateRunReport(state, target, "running", {
      startedAt,
      finishedAt: null,
      message: "",
      attempt: Math.max(1, Number(state.targetAttempt || 1))
    });
    tab = await acquireSingleProviderTab(runtimeTarget, reuseTabId);
    state.currentTabId = tab.id;
    state.targetRunId = targetRunId;
    state.targetStartedAt = startedAt;
    state.runtimeStartedAt = null;
    state.lastHeartbeatAt = startedAt;
    state.lastProgressAt = startedAt;
    state.lastProgressFingerprint = "";
    state.progressMessage = "수집 화면 연결 중";
    state.progressStage = null;
    state.initialPageSignalPending = true;
    state.connectionIssueV42 = "";
    state.phase = "loading";
    await saveRunState(state);
    await protectSaleCollectorTab(state, tab);
    await waitForTabComplete(tab.id);
    state.phase = "starting-collector";
    state.progressMessage = "수집 기능 시작 확인 중";
    await saveRunState(state);
    await sendRunMessage(tab.id, runtimeTarget, targetRunId, state.runId);
    const latest = await getRunState();
    if (latest && latest.runId === state.runId && latest.targetRunId === targetRunId) {
      const runtimeStartedAt = Date.now();
      latest.phase = "collecting";
      latest.runtimeStartedAt = runtimeStartedAt;
      latest.lastHeartbeatAt = runtimeStartedAt;
      latest.lastProgressAt = runtimeStartedAt;
      latest.progressMessage = "수집 기능 시작 확인 완료";
      await saveRunState(latest);
    }
    await appendLog({ level: "info", source: target.source, target: target.label, message: `${target.label || target.source} 자동수집 실행 중` });
    return { ok: true, started: true, target: target.label || target.source };
  } catch (error) {
    return finishCurrentTarget({
      runId: state.runId,
      targetRunId,
      ok: false,
      message: String(error && error.message || error)
    }, tab && tab.id);
  }
}

function completedTargetWithWarnings(result) {
  const payload = result && result.result || {};
  if (cleanSource(payload.source) === "gongsil") {
    const session = payload.session || {};
    const counts = resultCounts(result);
    // A saved partial result is terminal for this target. Preserve the warning
    // without collecting the same cluster repeatedly during this run.
    const saved = session.ok === true && ["completed", "partial"].includes(session.state);
    const legacyFinished = !payload.session && payload.partial === false &&
      counts.presenceReported === true && Boolean(counts.presenceTrackingIssue);
    return result.ok === true && (saved || legacyFinished) &&
      counts.expected > 0 && counts.processed >= counts.expected;
  }
  if (cleanSource(payload.source) === "daangn") {
    const job = payload.totals || {};
    const proof = job.completionProof || {};
    const issues = payload.completionIssues;
    const failed = Number(job.failed || 0);
    const addressMissing = Number(job.addressMissing || 0);
    const listComplete = Object.prototype.hasOwnProperty.call(proof, "terminalReached")
      ? resultCounts(result).listComplete === true
      : proof.version === 1 && proof.listExhausted === true && Number(proof.expected) > 0 &&
        Number(proof.expected) === Number(proof.observed) && Number(proof.processed) === Number(proof.observed) &&
        Number(job.found) === Number(proof.observed);
    // A finished small scope is NOT a validated full census. Keep missing-ad
    // protection on the server, but don't refetch an exhausted list all day.
    return result.ok === true && job.status === "complete" && job.phase === "complete" &&
      listComplete && failed >= 0 && failed <= addressMissing &&
      Array.isArray(issues) && issues.every(issue =>
        /^(?:관찰 원본 100건 미만|실패 \d+건|(?:주소·층 오류|주소 미확인) \d+건)$/.test(String(issue)));
  }
  if (cleanSource(payload.source) !== "naver") return false;
  const session = payload.session || {};
  const expected = Number(session.expectedCount || session.manifestCount || 0);
  const observed = Number(session.processedCount || session.observed || 0);
  return session.completeRequested === true && expected > 0 && observed >= expected;
}

function targetResultIsPartial(result) {
  const payload = result && result.result || {};
  const session = payload.session || {};
  const counts = resultCounts(result);
  return payload.partial === true || session.complete === false ||
    session.completionValidated === false || ["partial", "paused", "failed", "abandoned"].includes(session.state) ||
    counts.failed > 0 || Boolean(counts.presenceTrackingIssue);
}

function cleanSource(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text.includes("naver") || text.includes("네이버")) return "naver";
  if (text.includes("daangn") || text.includes("danggeun") || text.includes("당근")) return "daangn";
  if (text.includes("gongsil") || text.includes("공실")) return "gongsil";
  return text;
}

async function finishCurrentTarget(result, senderTabId) {
  const state = await getRunState();
  if (!state || !state.active || result.runId !== state.runId || result.targetRunId !== state.targetRunId) {
    return { ok: true, ignored: true };
  }
  if (state.currentTabId && senderTabId && state.currentTabId !== senderTabId) {
    return { ok: true, ignored: true };
  }
  ensureRunCollections(state, await getRunReport());
  state.summary = state.summary || { completed: 0, failed: 0, errors: [], retryErrors: [] };

  const target = state.targets[state.index];
  const completedTabId = state.currentTabId;
  const elapsedMs = Date.now() - Number(state.targetStartedAt || Date.now());
  const targetAttempt = Math.max(1, Number(state.targetAttempt || 1));
  const warningCompletion = completedTargetWithWarnings(result);
  const payloadPartial = targetResultIsPartial(result);
  const failureMessage = String(result.message || (result.result && result.result.completionIssues || []).join(", ") ||
    "자동수집이 오류로 종료됐습니다.");
  const invalidTradeConfig = /당근 거래유형 설정/.test(failureMessage);
  const failureClass = classifyTargetFailure(failureMessage, result);
  const successful = result.ok === true && !payloadPartial;
  const interruptedCounts = mergeCountSnapshots(
    progressCounts(target, result.progressStage || state.progressStage),
    resultCounts(result)
  );
  if (state.stopRequestedAt && !successful && !warningCompletion) {
    // Stopping is not a failure: no retry, no blocked source.
    await updateRunReport(state, target, "partial", { finishedAt: Date.now(), elapsedMs, stoppedByUser: true,
      message: "직접 중지 · 여기까지 저장한 매물은 그대로 있습니다.", counts: interruptedCounts, progressStage: null });
    return finishStoppedRun(state, completedTabId);
  }
  const wait = result && result.result && result.result.recoveryWaitV56;
  const retryAt = Number(wait && wait.retryAt);
  if (cleanSource(target.source) === "naver" && cleanSource(result.result && result.result.source) === "naver" &&
      wait && wait.code === "naver_save_result_pending" && Number.isFinite(retryAt) &&
      retryAt >= Date.now() - 60000 && retryAt <= Date.now() + 16 * 60000 &&
      Date.now() - Number(state.startedAt || Date.now()) < MAX_RUN_AGE_MS) {
    // This is a known uncertain receipt, not another failed collection attempt.
    // Preserve the ordinary retry budget until the old write can be verified.
    const waitingTarget = {...target, pendingSaveRetryAtV56: Math.max(Date.now() + 60000, retryAt)};
    state.retryQueue = uniqueTargets([...(state.retryQueue || []), waitingTarget]);
    await updateRunReport(state, target, "retry_wait", {finishedAt: null,
      message: "이전 저장 결과 확인 대기 · 다른 지역 완료 후 자동 확인 · 저장 재전송 없음",
      counts: interruptedCounts, progressStage: null});
    await appendLog({level: "warning", source: target.source, target: target.label,
      message: "이전 저장 결과가 미확인이라 일반 재시도 횟수를 차감하지 않고 자동 확인을 예약했습니다."});
    state.index += 1;
    resetTargetRuntimeState(state);
    state.phase = "between-targets";
    await saveRunState(state);
    return continueOrRetryCycle(state, completedTabId);
  }
  if (!successful && !warningCompletion && elapsedMs < MAX_TARGET_RUNTIME_MS &&
      targetAttempt < MAX_IMMEDIATE_ATTEMPTS && !invalidTradeConfig && retryableTargetFailure(failureMessage, result)) {
    const message = failureMessage;
    await appendLog({
      level: "warning",
      source: target.source,
      target: target.label,
      elapsedMs,
      message: `${message} · 같은 대상을 저장 지점부터 즉시 재시도 ${targetAttempt + 1}/${MAX_IMMEDIATE_ATTEMPTS}`
    });
    await updateRunReport(state, target, "retrying", {
      message,
      attempt: targetAttempt + 1,
      counts: interruptedCounts,
      incrementRetry: true
    });
    state.currentTabId = null;
    state.targetRunId = null;
    state.targetStartedAt = null;
    state.runtimeStartedAt = null;
    state.lastHeartbeatAt = null;
    state.lastProgressAt = null;
    state.lastProgressFingerprint = "";
    state.progressMessage = "";
    state.targetAttempt = targetAttempt + 1;
    state.phase = "retrying";
    await saveRunState(state);
    await delay(Math.min(10000, targetAttempt * 2500));
    return launchCurrentTarget(state, completedTabId);
  }
  if (successful || warningCompletion) {
    const counts = resultCounts(result);
    const presenceNotice = counts.presenceReported ? [counts.presenceTrackingIssue ? "종료판정보류" : counts.presenceScopeEstablished
      ? "비교기준저장" : counts.presenceTracking ? `원본광고 미노출 ${Number(counts.deactivated || 0)}건` : "",
      counts.adsReappeared ? `원본광고 재등장 ${counts.adsReappeared}건` : ""].filter(Boolean).join(" · ") : "";
    const addressDeferred = warningCompletion && counts.version === 2 && counts.listComplete &&
      Number(counts.addressDeferred || 0) > 0 && !Number(counts.failed || 0);
    const partial = !addressDeferred && (result.ok !== true || payloadPartial);
    // Exhausting the list is not a successful save. Keep operational failures
    // in the bounded retry queue; address-only holds must not rescan all day.
    const listDrift = result.result && result.result.listDrift === true;
    const retryIncompleteNaver = partial && cleanSource(target.source) === "naver" &&
      (counts.failed > 0 || listDrift) && Number(target.retryCycle || 0) < MAX_DEFERRED_RETRY_CYCLES &&
      Date.now() - Number(state.startedAt || Date.now()) < MAX_RUN_AGE_MS;
    if (retryIncompleteNaver && !state.retryQueue.some(item => targetKey(item) === targetKey(target))) {
      state.retryQueue.push({...target, retryCycle: Number(target.retryCycle || 0) + 1});
    }
    await appendLog({
      level: partial ? "warning" : "success",
      source: target.source,
      target: target.label,
      elapsedMs,
      result: result.result || {},
      message: addressDeferred
        ? `${target.label || target.source} 수집완료 · 정확한 지번 미제공 ${Number(counts.addressDeferred).toLocaleString("ko-KR")}건 지도 등록 보류`
        : partial
        ? `${target.label || target.source} ${resultNotice(result)}`
        : `${target.label || target.source} 자동수집 완료${presenceNotice ? " · " + presenceNotice : ""}`
    });
    await updateRunReport(state, target, retryIncompleteNaver ? "retry_wait" : addressDeferred ? "deferred" : partial ? "partial" : "completed", {
      finishedAt: retryIncompleteNaver ? null : Date.now(),
      elapsedMs,
      message: retryIncompleteNaver ? (counts.failed > 0 ? `저장 실패 ${counts.failed}건` : "매물 저장 완료 · 내려간 광고 확인 보류") +
        " · 다른 지역 처리 후 최신 목록으로 자동 재확인" : addressDeferred
        ? `수집완료 · 정확한 지번 미제공 ${Number(counts.addressDeferred).toLocaleString("ko-KR")}건 지도 등록 보류`
        : partial ? resultNotice(result) : "수집 완료" + (presenceNotice ? " · " + presenceNotice : ""),
      counts, replaceCounts: true, progressStage: null, diagnostics: resultDiagnostics(result)
    });
    if (retryIncompleteNaver) {
      await appendLog({level: "warning", source: target.source, target: target.label,
        message: counts.failed > 0
          ? `목록 확인 후 저장 실패 ${counts.failed}건이 남아 자동 재확인을 예약했습니다. 실패 묶음 재전송 없이 최신 목록으로 대조합니다.`
          : "수집 중 네이버 건수가 바뀌었습니다. 매물은 저장했고, 내려간 광고만 최신 목록으로 다시 확인합니다."});
    } else rememberCompletedTarget(state, target);
    await clearSourceCircuit(state, target);
  } else {
    const message = failureMessage;
    const retryTarget = { ...target, retryCycle: Number(target.retryCycle || 0) + 1 };
    state.summary.retryErrors = Array.isArray(state.summary.retryErrors) ? state.summary.retryErrors : [];
    state.summary.retryErrors.push({ target: target.label || target.key, message,
      cycle: retryTarget.retryCycle, at: new Date().toISOString() });
    state.summary.retryErrors = state.summary.retryErrors.slice(-40);
    const canRetry = failureClass.retryable && !invalidTradeConfig &&
      retryTarget.retryCycle <= MAX_DEFERRED_RETRY_CYCLES &&
      Date.now() - Number(state.startedAt || Date.now()) < MAX_RUN_AGE_MS;
    const circuit = failureClass.sourceCircuit
      ? await setSourceCircuit(state, target, failureClass, message)
      : null;
    state.retryQueue = Array.isArray(state.retryQueue) ? state.retryQueue : [];
    if (canRetry && !state.retryQueue.some((item) => targetKey(item) === targetKey(retryTarget))) {
      state.retryQueue.push(retryTarget);
    }
    await appendLog({ level: canRetry ? "warning" : "error", source: target.source, target: target.label, elapsedMs,
      message: canRetry
        ? `${message} · 다른 지역을 계속한 뒤 미완료 목록에서 다시 이어서 수집합니다.`
        : failureClass.sourceCircuit
          ? `${message} · 같은 사이트는 이번 수집에서 더 시도하지 않고 다음 예약 때 다시 확인합니다.`
          : `${message} · 자동 재시도 없이 최종 실패로 기록했습니다.` });
    await updateRunReport(state, target, canRetry ? "retry_wait" : "failed", {
      finishedAt: canRetry ? null : Date.now(),
      elapsedMs,
      message,
      attempt: targetAttempt,
      counts: interruptedCounts,
      diagnostics: resultDiagnostics(result),
      terminalCode: canRetry ? null : failureClass.code,
      incrementRetry: canRetry
    });
    if (!canRetry) rememberCompletedTarget(state, target);
    if (circuit) await failPendingSourceTargets(state, target, circuit);
  }

  state.index += 1;
  resetTargetRuntimeState(state);
  state.phase = "between-targets";
  await saveRunState(state);
  return continueOrRetryCycle(state, completedTabId);
}

async function retryFailedInActiveRun(state, targets, market) {
  if (marketForRun(state) !== market || targets.some(target => inferredTradeType(target) !== market)) {
    return {ok: false, busy: true, message: "다른 거래유형 수집이 진행 중입니다."};
  }
  const report = await getRunReport(market);
  if (!report || report.runId !== state.runId || !Array.isArray(report.items)) {
    return {ok: false, message: "현재 실행의 실패 기록을 확인하지 못했습니다. 현황을 다시 확인해 주세요."};
  }
  const failed = new Set(report.items.filter(item => ["failed", "partial"].includes(item.status)).map(item => item.key));
  const retries = uniqueTargets(targets).filter(target => failed.has(targetKey(target)));
  if (!retries.length) return {ok: false, message: "다시 실행할 실패·부분완료 대상이 없습니다."};
  ensureRunCollections(state, report);
  const keys = new Set(retries.map(targetKey));
  state.completedKeys = state.completedKeys.filter(key => !keys.has(key));
  state.allTargets = uniqueTargets(state.allTargets.concat(retries));
  state.retryQueue = state.retryQueue.filter(target => !keys.has(targetKey(target)));
  const idle = state.phase === "retry-wait" && state.currentTabId === null;
  if (idle) {
    // No provider tab is executing. Run the selected failures now and retain
    // the waiting targets' checkpoints and original earliest retry time.
    const waiting = state.targets.slice(Number(state.index || 0)).filter(target => !keys.has(targetKey(target)))
      .map(target => ({...target, retryNotBefore: Math.max(Number(target.retryNotBefore) || 0, Number(state.retryAt) || 0)}));
    state.targets = retries.concat(waiting);
    state.index = 0;
    state.retryAt = null;
    state.phase = "between-targets";
  } else {
    // Keep the current tab, targetRunId and index intact; never interrupt an
    // in-flight save or start a second collector alongside it.
    state.targets = state.targets.concat(retries);
  }
  for (const target of retries) await clearSourceCircuit(state, target);
  for (const item of report.items) {
    if (!keys.has(item.key)) continue;
    item.previousAttempt = {status: item.status, message: item.message, counts: item.counts, finishedAt: item.finishedAt};
    Object.assign(item, {status: "pending", attempt: 0, startedAt: null, finishedAt: null,
      updatedAt: Date.now(), counts: {}, progressStage: null, terminalCode: "", circuitBlocked: false,
      message: idle ? "실패 대상 수동 재실행 준비" : "현재 지역 수집 후 실패 대상 재실행 예약"});
  }
  report.summary = deriveRunSummary(report, state.summary || {});
  state.summary = {...report.summary};
  report.updatedAt = Date.now();
  await saveRunState(state);
  await saveRunReport(report);
  await appendLog({level: "info", market, message: `실패·부분완료 ${retries.length}개만 ${idle ? "재실행합니다" : "재실행 대기열에 추가했습니다"}.`});
  if (idle) {
    await chrome.alarms.clear(RECOVERY_ALARM_NAME);
    await launchCurrentTarget(state);
  }
  return {ok: true, started: idle, queued: !idle, added: retries.length, total: retries.length,
    message: idle ? `실패·부분완료 ${retries.length}개 재실행 시작` : `현재 지역 수집 후 실패·부분완료 ${retries.length}개를 이어서 실행합니다.`};
}

async function resumeOrExtendActiveRun(state, targets, reason) {
  const market = marketForRun(state);
  if (market === "mixed" || targets.some(target => inferredTradeType(target) !== market)) {
    return { ok: false, started: false, busy: true, message: "다른 거래유형을 진행 중인 수집에 추가할 수 없습니다. 현재 수집 완료 후 실행해 주세요." };
  }
  await ensureWatchdogAlarm();
  await recoverAutomaticRun();
  state = await getRunState();
  if (!state || !state.active) return { ok: true, message: "미완료 실행을 정리했습니다. 현황을 확인해주세요." };
  let report = await getRunReport();
  ensureRunCollections(state, report);
  const reportKeys = new Set(report && report.runId === state.runId
    ? (report.items || []).map((item) => String(item.key || "")).filter(Boolean)
    : []);
  const allTargetKeys = new Set(state.allTargets.map(targetKey));
  // Legacy retry-cycle state replaced `targets` with only the retry queue. Rebuild
  // its immutable run inventory from the report/config without scheduling the
  // already completed rows again.
  targets.forEach((target) => {
    const key = targetKey(target);
    if (reportKeys.has(key) && !allTargetKeys.has(key)) {
      state.allTargets.push(target);
      allTargetKeys.add(key);
    }
  });
  const existingKeys = new Set([...allTargetKeys, ...reportKeys, ...state.completedKeys]);
  const addedTargets = targets.filter((target) => !existingKeys.has(targetKey(target)));
  if (addedTargets.length) {
    state.allTargets = uniqueTargets(state.allTargets.concat(addedTargets));
    state.targets = uniqueTargets(state.targets.concat(addedTargets));
    await appendLog({
      level: "info",
      message: `진행 중인 자동수집에 누락 대상 ${addedTargets.length}개를 추가했습니다. (전체 ${state.allTargets.length}개)`
    });
  }
  await saveRunState(state);

  if (!report || report.runId !== state.runId) {
    const currentKey = targetKey((state.targets || [])[state.index]);
    const completed = new Set(state.completedKeys);
    report = {
      runId: state.runId,
      reason: state.reason || reason,
      market: marketForRun(state),
      active: true,
      startedAt: state.startedAt || Date.now(),
      updatedAt: Date.now(),
      finishedAt: null,
      total: state.allTargets.length,
      summary: { ...state.summary },
      items: state.allTargets.map((target) => ({
        key: targetKey(target),
        source: target.source,
        tradeType: inferredTradeType(target),
        label: target.label || target.source,
        status: completed.has(targetKey(target)) ? "completed" : targetKey(target) === currentKey ? "running" : "pending",
        attempt: targetKey(target) === currentKey ? Math.max(1, Number(state.targetAttempt || 1)) : 0,
        startedAt: targetKey(target) === currentKey ? Number(state.targetStartedAt || Date.now()) : null,
        finishedAt: null,
        updatedAt: Date.now(),
        message: completed.has(targetKey(target)) ? "이전 실행에서 완료" : "",
        counts: {}
      }))
    };
  } else if (addedTargets.length) {
    const reportKeys = new Set((report.items || []).map((item) => item.key));
    report.items = (report.items || []).concat(addedTargets
      .filter((target) => !reportKeys.has(targetKey(target)))
      .map((target) => ({
        key: targetKey(target),
        source: target.source,
        tradeType: inferredTradeType(target),
        label: target.label || target.source,
        status: "pending",
        attempt: 0,
        startedAt: null,
        finishedAt: null,
        updatedAt: Date.now(),
        message: "",
        counts: {}
      })));
  }
  report.active = true;
  report.total = report.items.length;
  report.summary = deriveRunSummary(report, state.summary || {});
  state.summary = { ...report.summary };
  report.updatedAt = Date.now();
  await saveRunReport(report);
  await saveRunState(state);

  let currentTab = null;
  if (Number.isInteger(state.currentTabId)) {
    currentTab = await chrome.tabs.get(state.currentTabId).catch(() => null);
  }
  const waitingForRetry = state.phase === "retry-wait" && Date.now() < Number(state.retryAt || 0);
  if (!currentTab && !waitingForRetry) {
    await restartPersistedRun(state, "멈춘 실행 지점을 복구해 자동수집을 계속합니다.");
  } else {
    if (currentTab) await removeRedundantProviderTabs(currentTab.id);
    await chrome.storage.local.set({ [RUN_LOCK_KEY]: { startedAt: Date.now() } });
  }

  const currentTarget = (state.targets || [])[Math.min(Number(state.index || 0), Math.max(0, state.targets.length - 1))];
  return {
    ok: true,
    started: true,
    resumed: true,
    added: addedTargets.length,
    total: state.allTargets.length,
    currentTarget: currentTarget && (currentTarget.label || currentTarget.source),
    reason,
    message: addedTargets.length
      ? `진행 중인 수집에 ${addedTargets.length}개를 추가해 전체 ${state.allTargets.length}개를 계속 실행합니다.`
      : `자동수집 정체 여부를 점검했습니다.${currentTarget ? ` 현재: ${currentTarget.label || currentTarget.source}` : ""}`
  };
}

async function runAll(reason = "manual", selection = null, market = "lease") {
  market = normalizeRunMarket(market);
  const scheduled = isScheduledRunReason(reason);
  if (scheduled && market !== "lease") throw new Error("매매는 예약 자동실행 없이 필요할 때 수동으로 수집합니다.");
  await ensureWatchdogAlarm();
  const config = await getConfig();
  const targets = config.targets
    .filter((target) => inferredTradeType(target) === market)
    .filter((target) => !scheduled || target.enabled !== false)
    .filter((target) => !Array.isArray(selection) || selection.includes(targetKey(target)))
    .sort((a, b) => (SOURCE_ORDER[a.source] || 99) - (SOURCE_ORDER[b.source] || 99));
  if (!targets.length) {
    return { ok: false, started: false, message: `${market === "sale" ? "매매" : "상가임대"} ${scheduled ? "매일 자동실행 설정된" : "실행할"} 수집 대상이 없습니다.` };
  }
  targets.forEach(validateTarget);

  const activeState = await getRunState();
  if (activeState && activeState.active) {
    if (activeState.stopRequestedAt) return { ok: false, started: false, busy: true, message: "수집을 멈추는 중입니다. 멈춘 뒤 다시 눌러 주세요." };
    if (marketForRun(activeState) !== market) {
      return { ok: false, started: false, busy: true, message: "다른 거래유형의 수집이 진행 중입니다. 현재 수집 완료 후 실행해 주세요." };
    }
    if (reason === "manual-failed") return retryFailedInActiveRun(activeState, targets, market);
    return resumeOrExtendActiveRun(activeState, targets, reason);
  }
  if (!await acquireRunLock()) return { ok: false, message: "자동수집 실행 상태를 확인하지 못했습니다. 다시 눌러주세요." };

  const manualCircuitOverride = ["manual", "manual-verification", "windows-force", "manual-selected", "manual-failed"].includes(reason);
  const sourceCircuits = manualCircuitOverride ? {} : await getSourceCircuits();
  const summary = { ok: true, started: true, reason, market, total: targets.length,
    completed: 0, deferred: 0, partial: 0, failed: 0, retries: 0, errors: [], retryErrors: [] };
  const state = {
    active: true,
    runId: `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    reason,
    market,
    startedAt: Date.now(),
    index: 0,
    targets,
    allTargets: targets.slice(),
    completedKeys: [],
    retryQueue: [],
    sourceCircuits,
    closeTabs: config.closeTabs !== false,
    currentTabId: null,
    targetRunId: null,
    targetAttempt: 1,
    phase: "starting",
    summary
  };
  await saveRunReport({
    runId: state.runId,
    reason,
    market,
    active: true,
    startedAt: state.startedAt,
    updatedAt: state.startedAt,
    finishedAt: null,
    total: targets.length,
    summary: { ...summary },
    items: targets.map((target) => ({
      key: targetKey(target),
      source: target.source,
      tradeType: inferredTradeType(target),
      label: target.label || target.source,
      status: "pending",
      attempt: 0,
      startedAt: null,
      finishedAt: null,
      updatedAt: state.startedAt,
      message: "",
      counts: {}
    }))
  });
  await appendLog({ level: "info", market, message: `${market === "sale" ? "매매 수동" : "상가임대"} 자동수집 시작 (${reason}, ${targets.length}개 대상)` });
  await saveRunState(state);
  // The persisted run can now recover independently if the worker stops.
  // Consume a deferred schedule only after its lease run state is durable.
  if (scheduled) await chrome.storage.local.remove(PENDING_SCHEDULE_KEY);
  await launchCurrentTarget(state);
  return { ...state.summary };
}

async function runScheduled(reason) {
  const config = await getConfig();
  if (!config.enabled || !scheduleIsDue(config)) return { ok: true, skipped: true, message: "예약 시간이 아직 되지 않았습니다." };
  const saved = await chrome.storage.local.get(LAST_SCHEDULE_KEY);
  const today = localDateKey();
  // Updating the extension must not start a second automatic run today.
  // Version is diagnostic only; an unfinished run resumes before this gate.
  if (saved[LAST_SCHEDULE_KEY] === today) {
    await chrome.storage.local.remove(PENDING_SCHEDULE_KEY);
    return { ok: true, skipped: true, message: "오늘 자동수집은 이미 실행했습니다." };
  }
  const result = await runAll(reason);
  if (result && result.busy) {
    const pending = (await chrome.storage.local.get(PENDING_SCHEDULE_KEY))[PENDING_SCHEDULE_KEY];
    if (!pending || pending.date !== today) {
      await chrome.storage.local.set({ [PENDING_SCHEDULE_KEY]: { date: today, requestedAt: Date.now(), reason } });
      await appendLog({ level: "info", market: "lease", message: "매매 수집 완료 후 상가임대 예약수집을 실행하도록 대기합니다." });
    }
    return { ok: true, started: false, queued: true, message: "매매 완료 후 상가임대 예약실행 대기 중입니다. 현재 수집은 그대로 계속합니다." };
  }
  return result;
}

async function resumePendingLeaseSchedule() {
  const pending = (await chrome.storage.local.get(PENDING_SCHEDULE_KEY))[PENDING_SCHEDULE_KEY];
  if (!pending) return { ok: true, skipped: true };
  const config = await getConfig();
  if (!config.enabled || !config.targets.some(target => inferredTradeType(target) === "lease" && target.enabled !== false)) {
    await chrome.storage.local.remove(PENDING_SCHEDULE_KEY);
    return { ok: true, skipped: true, message: "상가임대 자동실행이 해제되어 대기 중인 예약수집을 취소했습니다." };
  }
  const state = await getRunState();
  if (state && state.active) return { ok: true, waiting: true };
  return runScheduled(isScheduledRunReason(pending.reason) ? pending.reason : "schedule");
}

async function recoverAutomaticRun({ allowPendingSchedule = false } = {}) {
  const state = await getRunState();
  if (!state || !state.active) return allowPendingSchedule
    ? resumePendingLeaseSchedule() : { ok: true, skipped: true };
  if (state.phase === "retry-wait") {
    if (Date.now() + 1000 < Number(state.retryAt || 0)) return { ok: true, waiting: true };
    state.retryAt = null;
    state.phase = "resuming";
    await saveRunState(state);
    return launchCurrentTarget(state);
  }
  const now = Date.now();
  // Old/reloaded workers can persist a transition without target timestamps.
  // Use the per-target report before the cycle start; never treat "missing" as now.
  const report = await getRunReport();
  const target = (state.targets || [])[state.index];
  const reportItem = report && report.runId === state.runId &&
    (report.items || []).find((item) => item.key === targetKey(target));
  const targetStartedAt = Number(state.targetStartedAt || reportItem && reportItem.startedAt ||
    state.phaseEnteredAt || state.startedAt || 0);
  const elapsed = now - targetStartedAt;
  const transitionAge = now - Number(state.phaseEnteredAt || targetStartedAt);
  const knownRunningPhase = ["loading", "starting-collector", "collecting"].includes(state.phase);
  const stalledTransition = !knownRunningPhase && transitionAge > LOAD_STALL_TIMEOUT_MS;
  const missingTargetIdentity = !state.targetRunId || !Number.isInteger(state.currentTabId);
  if (stalledTransition || (missingTargetIdentity && elapsed > LOAD_STALL_TIMEOUT_MS)) {
    return restartPersistedRun(state, "자동수집 단계 연결이 3분 이상 중단돼 미완료 대상부터 복구합니다.");
  }
  const stalledLoading = state.phase === "loading" && elapsed > LOAD_STALL_TIMEOUT_MS;
  const stalledStart = state.phase === "starting-collector" && elapsed > COLLECTOR_START_TIMEOUT_MS;
  let stalledCollection = state.phase === "collecting" &&
    now - Number(state.lastProgressAt || state.runtimeStartedAt || targetStartedAt) > COLLECTION_STALL_TIMEOUT_MS;
  let disconnectedCollection = state.phase === "collecting" &&
    now - Number(state.lastHeartbeatAt || state.runtimeStartedAt || targetStartedAt) > COLLECTION_HEARTBEAT_TIMEOUT_MS;
  const targetRuntimeExceeded = ["loading", "starting-collector", "collecting"].includes(state.phase) &&
    elapsed > MAX_TARGET_RUNTIME_MS;
  // A frozen page cannot send its own heartbeat. Check the owned collector tab on
  // each worker alarm instead of waiting eight minutes before attempting thaw.
  const providerTab = knownRunningPhase && !missingTargetIdentity && !targetRuntimeExceeded
    ? await chrome.tabs.get(state.currentTabId).catch(() => null) : null;
  if ((disconnectedCollection || stalledCollection || providerTab?.frozen === true) &&
      !targetRuntimeExceeded && await probeCurrentTarget(state, providerTab)) {
    // A minimized page may have advanced without delivering its timer-based
    // heartbeat. Re-read actual progress before restarting a healthy target.
    const refreshed = await getRunState();
    if (!refreshed || !refreshed.active || refreshed.targetRunId !== state.targetRunId) {
      return { ok: true, skipped: true };
    }
    Object.assign(state, refreshed);
    stalledCollection = now - Number(refreshed.lastProgressAt || refreshed.runtimeStartedAt || targetStartedAt) > COLLECTION_STALL_TIMEOUT_MS;
    disconnectedCollection = false;
    if (!stalledCollection && !stalledLoading && !stalledStart) return { ok: true, active: true, probed: true };
  }
  if (stalledLoading || stalledStart || stalledCollection || disconnectedCollection || targetRuntimeExceeded) {
    const target = (state.targets || [])[state.index];
    let recoveryMessage = stalledLoading
      ? "수집 화면 로딩이 3분 동안 끝나지 않아 다시 시작합니다."
      : stalledStart
        ? "실제 수집 시작 확인이 2분 동안 없어 다시 시작합니다."
        : targetRuntimeExceeded
          ? "한 지역 수집이 3시간을 넘어 다음 지역을 먼저 처리하고, 미완료 지역은 저장 지점부터 다시 시도합니다."
        : disconnectedCollection
          ? "수집 화면의 상태 신호가 8분 동안 없어 마지막 저장 지점부터 복구합니다."
          : "수집 화면의 숫자가 20분 동안 진행되지 않아 마지막 저장 지점부터 복구합니다.";
    const connectionLabels = {tab_missing: "수집 탭 종료", tab_discarded: "브라우저 메모리 회수",
      tab_frozen: "브라우저 탭 동결", tab_loading: "공급처 화면 다시 로딩 중",
      runtime_missing: "화면은 열려 있으나 수집 연결 없음", no_response: "수집 탭 직접 확인에도 응답 없음"};
    if (disconnectedCollection && connectionLabels[state.connectionIssueV42]) {
      recoveryMessage += " · " + connectionLabels[state.connectionIssueV42];
    }
    if (now - Number(state.lastRecoveryNotificationAt || 0) > 15 * 60 * 1000) {
      state.lastRecoveryNotificationAt = now;
      await saveRunState(state);
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icon.svg",
        title: "JS 자동수집 자동복구",
        message: `${target && (target.label || target.source) || "현재 대상"} · ${recoveryMessage}`
      }).catch(() => {});
    }
    return finishCurrentTarget({
      runId: state.runId,
      targetRunId: state.targetRunId,
      ok: false,
      message: recoveryMessage
    }, state.currentTabId);
  }
  return { ok: true, active: true };
}

chrome.runtime.onInstalled.addListener(() => serializeMutation(async () => {
  const config = await getConfig();
  await resetAlarm(config);
  const state = await getRunState();
  const reopenOptions = state && state.active && state.phase === "retry-wait" && state.currentTabId === null;
  if (state && state.active) {
    await reconcileRunAfterUpdate(state, config);
    if (reopenOptions && Number(state.retryAt) > Date.now() && state.targets[state.index]) {
      const target = state.targets[state.index];
      target.retryNotBefore = Math.max(Number(target.retryNotBefore) || 0, Number(state.retryAt));
    }
    state.upgradeRecoveredAt = Date.now();
    await restartPersistedRun(state, "자동수집기 업데이트 후 미완료 대상을 저장 지점부터 복구합니다.");
  } else {
    await restoreSaleCollectorTabPolicy(state);
    await chrome.storage.local.remove(RUN_LOCK_KEY);
  }
  if (reopenOptions) await chrome.runtime.openOptionsPage?.();
}).catch(logAutomationError));

chrome.runtime.onStartup.addListener(() => serializeMutation(async () => {
  const config = await getConfig();
  await resetAlarm(config);
  const state = await getRunState();
  if (state && state.active) {
    // onInstalled may already have started this same target in this process.
    if (state.upgradeRecoveredAt && Date.now() - state.upgradeRecoveredAt < 60000 &&
        state.phase === "collecting" && await probeCurrentTarget(state)) return;
    await reconcileRunAfterUpdate(state, config);
    if (state.phase === "retry-wait" && Date.now() < Number(state.retryAt || 0)) {
      await chrome.storage.local.set({ [RUN_LOCK_KEY]: { startedAt: Date.now() } });
      chrome.alarms.create(RECOVERY_ALARM_NAME, { when: Number(state.retryAt) });
      return;
    }
    await restartPersistedRun(state, "Edge 재시작 후 미완료 대상을 저장 지점부터 이어서 실행합니다.");
    return;
  }
  await restoreSaleCollectorTabPolicy(state);
  await chrome.storage.local.remove(RUN_LOCK_KEY);
  await runScheduled("browser-startup");
}).catch(logAutomationError));

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) serializeMutation(() => runScheduled("schedule")).catch(logAutomationError);
  if (alarm.name === RECOVERY_ALARM_NAME || alarm.name === WATCHDOG_ALARM_NAME) {
    serializeMutation(() => recoverAutomaticRun({ allowPendingSchedule: true })).catch(logAutomationError);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  serializeMutation(async () => {
    const state = await getRunState();
    if (!state || !state.active || state.currentTabId !== tabId) return;
    return finishCurrentTarget({
      runId: state.runId,
      targetRunId: state.targetRunId,
      ok: false,
      message: "자동수집 탭이 수집 완료 전에 닫혔습니다."
    }, tabId);
  }).catch(logAutomationError);
});

chrome.tabs.onUpdated?.addListener((tabId, changeInfo) => {
  if (changeInfo?.frozen !== true) return;
  serializeMutation(async () => {
    const state = await getRunState();
    if (state?.active && state.currentTabId === tabId) {
      return recoverAutomaticRun();
    }
  }).catch(logAutomationError);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handle = async () => {
    if (!message || !message.type) return { ok: false };
    if (message.type === "JS_AUTO_REGISTER_TARGET") {
      return { ok: true, config: await registerTarget(message.target) };
    }
    if (message.type === "JS_AUTO_TARGET_FINISHED") {
      return finishCurrentTarget(message, sender && sender.tab && sender.tab.id);
    }
    if (message.type === "JS_AUTO_TARGET_HEARTBEAT") {
      const response = await updateTargetHeartbeat(message, sender && sender.tab && sender.tab.id);
      requestHealthCheck();
      return response;
    }
    if (message.type === "JS_AUTO_GET_STATE") {
      const [config, stored, runState, runReport, runReports] = await Promise.all([
        getConfig(),
        chrome.storage.local.get(LOG_KEY),
        getRunState(),
        getRunReport(),
        getRunReports()
      ]);
      const dayReports = await getDayReports(runReports);
      return { ok: true, config, logs: stored[LOG_KEY] || [], runState, runReport: withFailureReasons(runReport),
        runReports: Object.fromEntries(Object.entries(runReports).map(([market, report]) => [market, withFailureReasons(report)])),
        dayReports: Object.fromEntries(Object.entries(dayReports).map(([market, report]) => [market, withFailureReasons(report)])),
        readiness: await automationReadiness(config), reportPending: Boolean(((await chrome.storage.local.get(REPORT_UPLOAD_KEY))[REPORT_UPLOAD_KEY] || []).length),
        backgroundBuild: BACKGROUND_BUILD };
    }
    if (message.type === "JS_AUTO_SAVE_CONFIG") {
      return { ok: true, config: await saveConfig(message.config || {}) };
    }
    if (message.type === "JS_AUTO_IMPORT_CONFIG") {
      return { ok: true, config: await saveConfig(normalizePortableConfig(message.config)) };
    }
    if (message.type === "JS_AUTO_STOP") {
      if (!sender || sender.url !== chrome.runtime.getURL("options.html")) throw new Error("확장 설정 화면에서 중지해 주세요.");
      return stopActiveRun();
    }
    if (message.type === "JS_AUTO_RUN_NOW") {
      return runAll("manual", null, normalizeRunMarket(message.market));
    }
    if (message.type === "JS_AUTO_RUN_SELECTED") {
      if (!sender || sender.url !== chrome.runtime.getURL("options.html")) throw new Error("확장 설정 화면에서 실행 대상을 확인해 주세요.");
      const market = normalizeRunMarket(message.market);
      const keys = Array.isArray(message.keys) ? [...new Set(message.keys.map(String))].slice(0, 40) : [];
      if (!keys.length) return {ok: false, message: "이번에 실행할 대상을 선택해 주세요."};
      const activeRun = await getRunState();
      const previous = activeRun && activeRun.active ? await getRunReport(market) : (await getDayReports(await getRunReports()))[market];
      const selected = message.failedOnly ? keys.filter(key => (previous && previous.items || []).some(item => item.key === key && ["failed", "partial"].includes(item.status))) : keys;
      if (!selected.length) return {ok: false, message: "선택한 실패·부분완료 대상이 없습니다."};
      return runAll(message.failedOnly ? "manual-failed" : "manual-selected", selected, market);
    }
    if (message.type === "JS_AUTO_RUN_REQUEST") {
      const runState = await getRunState();
      if (runState && runState.active) {
        if (marketForRun(runState) !== "lease") {
          if (!message.forceRun) return runScheduled("windows-schedule");
          return { ok: false, busy: true, message: "매매 수집이 진행 중이므로 상가임대 예약실행을 시작하지 않았습니다. 현재 수집을 계속합니다." };
        }
        await ensureWatchdogAlarm();
        await recoverAutomaticRun();
        return { ok: true, resumed: true, runState: await getRunState() };
      }
      return message.forceRun ? runAll("windows-force") : runScheduled("windows-schedule");
    }
    if (message.type === "JS_AUTO_COLLECTOR_PAGE_LOADED") {
      return reconnectReloadedCollectorPage(sender && sender.tab && sender.tab.id);
    }
    if (message.type === "JS_AUTO_CLEAR_LOGS") {
      await chrome.storage.local.set({ [LOG_KEY]: [] });
      return { ok: true };
    }
    if (message.type === "JS_AUTO_PAGE_READY" && message.autorun) {
      const runState = await getRunState();
      if (runState && runState.active) {
        if (sender && sender.tab && sender.tab.id) setTimeout(() => chrome.tabs.remove(sender.tab.id).catch(() => {}), 1500);
        if (marketForRun(runState) !== "lease") {
          if (!message.forceRun) return runScheduled("windows-schedule");
          return { ok: false, busy: true, message: "매매 수집이 진행 중이므로 상가임대 예약실행을 시작하지 않았습니다. 현재 수집을 계속합니다." };
        }
        return { ok: true, resumed: true };
      }
      if (message.forceRun) await runAll("manual-verification");
      else await runScheduled("windows-schedule");
      if (sender && sender.tab && sender.tab.id) setTimeout(() => chrome.tabs.remove(sender.tab.id).catch(() => {}), 1500);
      return { ok: true };
    }
    return { ok: false };
  };
  // Read-only status remains responsive even while a tab is loading. All
  // transitions/heartbeats are serialized so an old heartbeat cannot resurrect
  // a completed target or erase the next target's watchdog timestamps.
  const readOnly = message && message.type === "JS_AUTO_GET_STATE";
  if (readOnly) requestHealthCheck();
  (readOnly ? handle() : serializeMutation(handle)).then(sendResponse).catch((error) => {
    logAutomationError(error).catch(() => {});
    sendResponse({ ok: false, message: String(error && error.message || error) });
  });
  return true;
});
