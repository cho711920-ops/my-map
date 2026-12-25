import { normalizeCollectionCounts, normalizeNewSourceAdCounts } from "./collection-status-summary.js";

const statuses = new Set(["pending", "running", "completed", "partial", "deferred", "failed", "retrying", "retry_wait", "skipped"]);
const codes = new Set(["provider_auth", "provider_persisted_query", "provider_schema", "terminal", "deferred", "transient"]);
// Why a target did not finish cleanly. A fixed list only: free text from a
// provider page never reaches the server.
const reasonCodes = new Set(["login", "blocked", "site_changed", "not_ready", "count_changed", "server_busy", "save_failed",
  "presence_unverified", "tab_closed", "timeout", "network", "stopped", "unknown"]);
const numericKeys = ["expected", "processed", "detailProcessed", "unchanged", "created", "updated", "review", "addressDeferred", "failed",
  "missingMarked", "deactivated", "adsReappeared"];
const count = value => Math.min(10000000, Math.max(0, Math.floor(Number(value) || 0)));
const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
const sources = {naver: "네이버", daangn: "당근", gongsil: "공실박스"};
const staleAfterMs = 10 * 60000;
const legacyReceiptWindowMs = 3 * 60000;
const maxRunMs = 6 * 3600000;
const finishedStatuses = new Set(["completed", "partial", "deferred", "failed", "skipped"]);

export function automationReceiptIdentity(value) {
  const runId = String(value?.automationRunId || "");
  const targetIndex = value?.automationTargetIndex;
  return /^run-\d{10,16}-[a-z0-9]{1,20}$/.test(runId) &&
    Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < 40
    ? {automationRunId: runId, automationTargetIndex: targetIndex} : {};
}
function normalizedItemStatus(item) {
  return item.status === "completed" && (count(item.counts?.failed) > 0 || item.counts?.presenceTrackingIssue)
    ? "partial" : item.status;
}
export function sanitizeAutomationRunReport(input, now = Date.now()) {
  if (!input || typeof input !== "object" || JSON.stringify(input).length > 48000) fail("자동수집 보고서 크기가 올바르지 않습니다.");
  if (!/^run-\d{10,16}-[a-z0-9]{1,20}$/.test(String(input.runId || ""))) fail("자동수집 실행번호가 올바르지 않습니다.");
  const startedAt = Number(input.startedAt);
  const revision = Number(input.revision || input.updatedAt);
  if (!Number.isSafeInteger(startedAt) || startedAt < now - 30 * 86400000 || startedAt > now + 300000 ||
      !Number.isSafeInteger(revision) || revision < startedAt || revision > now + 300000) fail("자동수집 보고시각을 확인해 주세요.");
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 40) fail("자동수집 보고 대상이 올바르지 않습니다.");
  const items = input.items.map((item, index) => {
    if (!["naver", "daangn", "gongsil"].includes(item.source) || !statuses.has(item.status)) fail("자동수집 보고 상태가 올바르지 않습니다.");
    const counters = Object.fromEntries(numericKeys.map(key => [key, count(item.counts?.[key])]));
    Object.assign(counters, normalizeNewSourceAdCounts(item.counts || {}));
    Object.assign(counters, {presenceReported: item.counts?.presenceReported === true,
      presenceTracking: item.counts?.presenceTracking === true,
      presenceScopeEstablished: item.counts?.presenceScopeEstablished === true,
      presenceTrackingIssue: item.counts?.presenceTrackingIssue ? "동일 범위·전체목록 확인 필요" : ""});
    return { targetIndex: index, source: item.source,
      district: ["유성구", "대덕구", "중구", "서구", "동구"].includes(item.district) ? item.district : "",
      tradeType: item.tradeType === "sale" ? "sale" : "lease", status: normalizedItemStatus({...item, counts: counters}),
      counts: counters, terminalCode: codes.has(item.terminalCode) ? item.terminalCode : "",
      ...(reasonCodes.has(item.reason) ? {reason: item.reason} : {}),
      ...(["tab_frozen"].includes(item.firstInterruption?.code) &&
        Number.isSafeInteger(item.firstInterruption.at) && item.firstInterruption.at >= startedAt && item.firstInterruption.at <= revision
        ? {firstInterruption: {code: item.firstInterruption.code, at: item.firstInterruption.at}} : {}) };
  });
  const readiness = input.readiness || {};
  const timeText = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || "")) ? value : "";
  const timestamp = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const finishedAt = timestamp(input.finishedAt);
  const active = input.active === true && !finishedAt;
  if (!active && items.some(item => ["pending", "running", "retrying", "retry_wait"].includes(item.status))) fail("미완료 대상이 남은 보고서를 종료할 수 없습니다.");
  return { version: 1, runId: input.runId, revision, startedAt, active,
    finishedAt: active ? null : finishedAt || revision,
    extensionVersion: /^\d+\.\d+\.\d+$/.test(String(input.extensionVersion || "")) ? input.extensionVersion : "",
    readiness: { enabled: readiness.enabled === true, schedule: timeText(readiness.schedule),
      nextAlarmAt: timestamp(readiness.nextAlarmAt), windowsSchedule: timeText(readiness.windowsSchedule),
      windowsCheckedAt: timestamp(readiness.windowsCheckedAt), windowsNextRunAt: timestamp(readiness.windowsNextRunAt),
      windowsTaskState: ["Ready", "Running", "Disabled", "Unknown"].includes(readiness.windowsTaskState) ? readiness.windowsTaskState : "Unknown" },
    items };
}
export async function saveAutomationRunReport(env, input) {
  const report = sanitizeAutomationRunReport(input);
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`INSERT INTO collector_automation_runs
    (run_id, revision, active, started_at, reported_at, report_json) VALUES (?1,?2,?3,?4,?5,?6)
    ON CONFLICT(run_id) DO UPDATE SET revision=excluded.revision, active=excluded.active,
      reported_at=excluded.reported_at, report_json=excluded.report_json
    WHERE excluded.revision>collector_automation_runs.revision
      AND (collector_automation_runs.active=1 OR excluded.active=0)`)
    .bind(report.runId, report.revision, report.active ? 1 : 0, new Date(report.startedAt).toISOString(), now, JSON.stringify(report)).run();
  // Bounded pruning of telemetry only. Collection originals/backup policy is separate.
  await env.DB.prepare(`DELETE FROM collector_automation_runs WHERE run_id IN
    (SELECT run_id FROM collector_automation_runs WHERE active=0 AND started_at<?1 ORDER BY started_at LIMIT 25)`)
    .bind(new Date(Date.now() - 30 * 86400000).toISOString()).run();
  return { ok: true, action: "saveAutomationRunReport", runId: report.runId, changed: Number(result?.meta?.changes || 0) > 0 };
}

function matchLegacyReceipt(item, session, report, lastReportAt) {
  const { totals, started, finished } = session;
  // Older district runs have no target ID. Require the exact full scope,
  // inventory count and a narrow time overlap with the last reported progress.
  return !totals.automationRunId && item.source === "naver" && item.district &&
    totals.presenceScopeKind === "provider-region" && totals.scope === `대전 ${item.district} 전체` &&
    session.state === "completed" && totals.completionValidated === true &&
    count(item.counts?.expected) > 0 && totals.observed === count(item.counts.expected) &&
    started >= report.startedAt && started <= lastReportAt &&
    finished >= lastReportAt - legacyReceiptWindowMs && finished <= lastReportAt + legacyReceiptWindowMs;
}

function reconcileReport(report, sessions) {
  if (!report.active || !report.stale || !report.items.length) return report;
  const received = Date.parse(report.reportedAt);
  let finalizedAt = received;
  let reconciled = false;
  const items = report.items.map((item, index) => {
    if (item.status !== "running") return item;
    const candidates = sessions.filter(session =>
      session.source === sources[item.source] && session.totals.tradeType === item.tradeType &&
      session.started >= report.startedAt && session.started <= report.startedAt + maxRunMs);
    const exact = candidates.filter(({totals}) => totals.automationRunId === report.runId &&
      totals.automationTargetIndex === (item.targetIndex ?? index));
    const legacy = exact.length ? [] : candidates.filter(session => matchLegacyReceipt(item, session, report, received));
    const session = exact[0] || (legacy.length === 1 ? legacy[0] : null);
    if (!session || !Number.isFinite(session.finished) || session.finished < session.started ||
        session.finished > report.startedAt + maxRunMs ||
        (session.state !== "completed" && session.state !== "partial")) return item;
    if (session.state === "completed" && session.totals.completionValidated !== true) return item;
    const totals = normalizeCollectionCounts(session.totals, session.source);
    const counts = {...item.counts};
    for (const key of numericKeys) if (Object.hasOwn(totals, key)) counts[key] = count(totals[key]);
    counts.expected = totals.foundKnown ? totals.found : counts.expected;
    counts.processed = count(totals.processedCount ?? counts.processed);
    Object.assign(counts, normalizeNewSourceAdCounts(totals));
    counts.presenceTrackingIssue = totals.presenceTrackingIssue ? "동일 범위·전체목록 확인 필요" : "";
    const status = session.state === "partial" || totals.failed || counts.presenceTrackingIssue
      ? "partial" : totals.addressDeferred ? "deferred" : "completed";
    finalizedAt = Math.max(finalizedAt, session.finished);
    reconciled = true;
    const {reason, ...confirmed} = item;
    return {...confirmed, ...(reason && status === "partial" ? {reason} : {}), counts, status, serverConfirmed: true};
  });
  if (!reconciled && !items.every(item => finishedStatuses.has(item.status))) return report;
  const active = items.some(item => !finishedStatuses.has(item.status));
  return {...report, items, active, reconciled: true, finishedAt: active ? null : finalizedAt};
}

export async function readAutomationRunReports(env) {
  try {
    const rows = await env.DB.prepare("SELECT report_json,reported_at FROM collector_automation_runs ORDER BY started_at DESC LIMIT 10").all();
    const runs = (rows.results || []).map(row => {
      const report = JSON.parse(row.report_json);
      // Correct legacy display on read; preserve the original stored report.
      return {...report, items: report.items.map(item => ({...item, status: normalizedItemStatus(item)})),
        reportedAt: row.reported_at, stale: Date.now() - Date.parse(row.reported_at) > staleAfterMs};
    });
    const windows = runs.filter(report => report.active && report.stale && Number.isSafeInteger(report.startedAt))
      .flatMap(report => [...new Set(report.items.filter(item => item.status === "running")
        .map(item => sources[item.source]).filter(Boolean))].map(source => ({
        source, start: new Date(report.startedAt).toISOString(), end: new Date(report.startedAt + maxRunMs).toISOString()
      })));
    const receipts = windows.length ? await env.DB.prepare(`WITH windows AS (
      SELECT json_extract(value,'$.source') AS source,json_extract(value,'$.start') AS start,
             json_extract(value,'$.end') AS end FROM json_each(?1)
    ) SELECT DISTINCT s.id, s.source, s.state, s.totals_json, s.started_at, s.finished_at
      FROM windows w JOIN collector_sessions s ON s.source=w.source AND s.started_at>=w.start AND s.started_at<=w.end
      ORDER BY s.started_at DESC, s.id DESC LIMIT 1001`).bind(JSON.stringify(windows)).all().catch(() => null) : {results: []};
    if (!receipts) return {available: true, runs, reconciliationAvailable: false};
    const sessions = (receipts.results || []).map(row => ({
      source: row.source, state: row.state, totals: JSON.parse(row.totals_json),
      started: Date.parse(row.started_at), finished: Date.parse(row.finished_at)
    }));
    return {available: true, runs: sessions.length > 1000 ? runs : runs.map(run => reconcileReport(run, sessions))};
  } catch (error) {
    if (/no such table/.test(String(error?.message || error))) return { available: false, runs: [], message: "자동수집 보고서 저장소 업데이트가 필요합니다." };
    throw error;
  }
}
