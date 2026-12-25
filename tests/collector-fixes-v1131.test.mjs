import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {sanitizeAutomationRunReport} from "../cloudflare/src/automation-run-reports.js";
import {loadOriginalPresentation} from "../cloudflare/src/source-original-display.js";
import {refreshOperationsDashboard, adjustOperationsDashboard} from "../cloudflare/src/d1-api.js";

const background = fs.readFileSync("edge-automation/extension/background.js", "utf8");
const content = fs.readFileSync("edge-automation/extension/content.js", "utf8");
const RUN = "jsAutoCollectorRunStateV2";
const REPORT = "jsAutoCollectorRunReportV1";
const UPLOAD = "jsAutoCollectorPendingReportV1";
const LAST = "jsAutoCollectorLastScheduleV1";
const CIRCUIT = "jsAutoCollectorSourceCircuitsV1";
const local = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

function extension({now, startedAt = now, reason = "schedule", runState = {}, statuses = ["running", "pending"]} = {}) {
  let clock = now;
  const targets = ["서구", "동구"].map((label, i) => ({key: "naver-" + label, source: "naver", label, district: label, enabled: true, tradeType: "lease",
    url: "https://fin.land.naver.com/map?tradeTypes=B2&d=" + i}));
  const runId = `run-${startedAt}-now`;
  const data = {jsAutoCollectorConfigV1: {enabled: true, schedule: "11:00", targets},
    [RUN]: {active: true, runId, reason, market: "lease", targets, index: 0, currentTabId: 42, targetRunId: "seo", phase: "collecting",
      targetAttempt: 1, startedAt, targetStartedAt: now, retryQueue: [], summary: {completed: 0, failed: 0, errors: []}, ...runState},
    [REPORT]: {runId, market: "lease", active: true, startedAt, updatedAt: now,
      items: targets.map((t, i) => ({key: t.key, source: "naver", label: t.label, status: statuses[i], counts: {}}))}};
  const messages = [], opened = [], notices = [], events = {};
  const event = name => ({addListener(fn) { events[name] = fn; }});
  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(clock); }
    static now() { return clock; }
  }
  const context = vm.createContext({console, URL, clearTimeout, Date: FakeDate, setTimeout: fn => setTimeout(fn, 0), fetch: async () => ({ok: false}),
    chrome: {
      storage: {local: {
        async get(keys) { return structuredClone(Object.fromEntries([keys].flat().map(k => [k, data[k]]))); },
        async set(values) { Object.assign(data, structuredClone(values)); },
        async remove(keys) { for (const key of [keys].flat()) delete data[key]; }
      }},
      alarms: {async get() {}, async clear() {}, create() {}, onAlarm: event("alarm")},
      tabs: {async get(id) { return {id, status: "complete"}; }, async query() { return []; }, async remove() {},
        async update(id, options) { opened.push(options.url); return {id, status: "complete"}; },
        async create(options) { opened.push(options.url); return {id: 43, status: "complete"}; },
        async sendMessage(_id, message) { messages.push(message); return {ok: true, started: true}; }, onRemoved: event("removed"), onUpdated: event("updated")},
      runtime: {getManifest: () => ({version: "1.1.31"}), getURL: value => "chrome-extension://test/" + value,
        onMessage: event("message"), onStartup: event("startup"), onInstalled: event("installed")},
      notifications: {async create(value) { notices.push(value); }}
    }});
  vm.runInContext(background, context);
  const dispatch = (message, url = "chrome-extension://test/options.html") => new Promise(resolve => events.message(message, {url}, resolve));
  return {context, data, messages, opened, notices, dispatch, runId, at: value => { clock = value; }};
}

test("a scheduled run that ends after midnight does not use up the next day's schedule", async () => {
  const finish = async (startedAt, now) => {
    const h = extension({now, startedAt, statuses: ["completed", "completed"]});
    await h.context.finalizeRun(h.data[RUN], 42);
    return h;
  };
  const late = await finish(local(24, 23, 10), local(25, 0, 40));
  assert.equal(late.data[LAST], "2026-12-24");
  // The next morning the ordinary schedule really starts a run.
  late.at(local(25, 11, 0));
  const started = await late.context.runScheduled("schedule");
  assert.notEqual(started.skipped, true);
  assert.ok(late.opened.length > 0);
  assert.equal((await finish(local(24, 11), local(24, 12, 57))).data[LAST], "2026-12-24");
  // Resumed next day and finished after that day's own time: it stands for that day.
  assert.equal((await finish(local(24, 20), local(25, 11, 40))).data[LAST], "2026-12-25");
});

test("a refused site rests for this run only and is tried again at the next schedule", async () => {
  const h = extension({now: local(24, 11, 40)});
  await h.context.finishCurrentTarget({ok: false, runId: h.runId, targetRunId: "seo", message: "HTTP 403"}, 42);
  assert.deepEqual(h.data[REPORT].items.map(item => item.status), ["failed", "failed"], "no second attempt in the same run");
  assert.equal(h.opened.length, 0);
  const until = h.data[CIRCUIT].naver.expiresAt;
  assert.ok(until > local(25, 10, 50) && until < local(25, 11, 0));
  h.at(local(25, 11, 0));
  assert.deepEqual(Object.keys(await h.context.getSourceCircuits()), []);
});

test("stop uses the page's safe stop, keeps what was saved and opens nothing else", async () => {
  const h = extension({now: local(24, 11, 40)});
  assert.equal((await h.dispatch({type: "JS_AUTO_STOP"}, "https://fin.land.naver.com/")).ok, false, "only the settings screen may stop");
  const reply = await h.dispatch({type: "JS_AUTO_STOP"});
  assert.equal(reply.stopped, false);
  assert.deepEqual(h.messages.filter(m => m.type === "JS_AUTO_STOP_TARGET").map(m => m.targetRunId), ["seo"]);
  assert.equal(h.data[RUN].active, true, "the batch being saved is allowed to finish");
  assert.equal((await h.dispatch({type: "JS_AUTO_RUN_NOW", market: "lease"})).busy, true);
  await h.context.finishCurrentTarget({ok: false, runId: h.runId, targetRunId: "seo", message: "사용자 안전중단"}, 42);
  assert.equal(h.data[RUN], undefined);
  assert.deepEqual(h.data[REPORT].items.map(item => item.status), ["partial", "skipped"]);
  assert.equal(h.data[REPORT].active, false);
  assert.equal(h.opened.length, 0);
  assert.equal(h.notices.length, 0);
  assert.equal(h.data[CIRCUIT], undefined);
  assert.equal(h.data[LAST], "2026-12-24", "a stopped daily run is not restarted the same day");
});

test("stop while waiting to retry, and a target that finishes first, both end the run", async () => {
  const idle = extension({now: local(24, 12), runState: {phase: "retry-wait", currentTabId: null, retryAt: local(24, 12, 10)}, statuses: ["retry_wait", "completed"]});
  assert.equal((await idle.dispatch({type: "JS_AUTO_STOP"})).stopped, true);
  assert.deepEqual(idle.data[REPORT].items.map(item => item.status), ["partial", "completed"]);
  const h = extension({now: local(24, 12)});
  await h.dispatch({type: "JS_AUTO_STOP"});
  await h.context.finishCurrentTarget({ok: true, runId: h.runId, targetRunId: "seo", result: {source: "naver",
    session: {ok: true, state: "completed", complete: true, expectedCount: 5, processedCount: 5}}}, 42);
  assert.deepEqual(h.data[REPORT].items.map(item => item.status), ["completed", "skipped"]);
  assert.equal(h.opened.length, 0);
});

test("the page stop only presses an enabled stop button of the current collector", () => {
  let listener, clicks = 0, button = {click() { clicks += 1; }};
  const context = vm.createContext({console, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    location: {href: "https://fin.land.naver.com/map", hostname: "fin.land.naver.com", search: ""},
    window: {addEventListener() {}, postMessage() {}}, document: {querySelector: query => {
      assert.match(query, /#js-naver-collector-panel \[data-action="stop"\]:not\(:disabled\)/); return button;
    }},
    chrome: {runtime: {sendMessage(_message, reply) { reply?.({ok: true}); }, getManifest: () => ({version: "1.1.31"}), onMessage: {addListener(fn) { listener = fn; }}}}});
  vm.runInContext(content, context);
  const send = targetRunId => { let reply; listener({type: "JS_AUTO_STOP_TARGET", targetRunId}, {}, value => { reply = value; }); return reply.ok; };
  assert.equal(send("other"), false);
  assert.equal(clicks, 0);
  vm.runInContext("collectorSessions.set('seo', {})", context);
  assert.equal(send("seo"), true);
  assert.equal(clicks, 1);
  button = null;
  assert.equal(send("seo"), false);
});

test("each failure gets one plain reason and the server keeps only known reasons", async () => {
  const h = extension({now: Date.now()});
  const reason = (message, patch = {}) => h.context.failureReason({status: "failed", message, counts: {}, ...patch});
  for (const [message, expected] of [["HTTP 403", "blocked"], ["PersistedQueryNotFound", "site_changed"], ["당근 로그인 조회가 준비되지 않았습니다", "not_ready"],
    ["당근 로그인 조회가 만료됐습니다. 다시 로그인", "login"], ["네이버 목록 조회 중 원본 전체 건수가 변경되었습니다", "count_changed"],
    ["D1_ERROR: D1 DB is overloaded", "server_busy"], ["자동수집 탭이 수집 완료 전에 닫혔습니다.", "tab_closed"], ["자동수집 제한시간을 초과했습니다.", "timeout"],
    ["Failed to fetch", "network"], ["처음 보는 오류", "unknown"]]) assert.equal(reason(message), expected, message);
  assert.equal(reason("", {status: "partial", counts: {failed: 2}}), "save_failed");
  assert.equal(reason("", {status: "partial", counts: {presenceTrackingIssue: "x"}}), "presence_unverified");
  assert.equal(reason("수집 완료", {status: "completed"}), "");

  h.data[REPORT].items[0] = {...h.data[REPORT].items[0], status: "failed", message: "로그인이 만료되었습니다 010-1234-5678", finishedAt: Date.now()};
  await h.context.saveRunReport(h.data[REPORT]);
  const queued = h.data[UPLOAD].at(-1);
  assert.equal(queued.items[0].reason, "login");
  assert.doesNotMatch(JSON.stringify(queued), /010-1234/, "free text stays on this PC");
  assert.equal(sanitizeAutomationRunReport(queued).items[0].reason, "login");
  queued.items[0].reason = "<b>free text</b>";
  assert.equal(Object.hasOwn(sanitizeAutomationRunReport(queued).items[0], "reason"), false);
});

test("the merge lookup starts at the few merge records, not at every lease listing", async () => {
  let sql = "";
  await loadOriginalPresentation({DB: {prepare: text => { sql = text; return {bind: () => ({all: async () => ({results: []})})}; }}}, ["a"], true);
  assert.match(sql, /FROM listing_history choice CROSS JOIN listings l ON l\.id=choice\.listing_id/);
});

function dashboardEnv(snapshot) {
  const statements = [], saved = [];
  return {statements, saved, env: {DB: {prepare(sql) {
    statements.push(sql);
    const row = /operations_snapshots WHERE/.test(sql) ? snapshot : {active_master: 3, raw_count: 5, pending_review: 0,
      candidate_ad_count: 2, transaction_candidates: 1, manual_completed: 0, history_count: 9};
    return {async first() { return row; }, bind(...args) { return {async run() { saved.push(args); }, async first() { return row; }}; }};
  }}}};
}

test("dashboard counts are separate short statements and a recent count is reused", async () => {
  const fresh = {payload_json: JSON.stringify({advertisementPolicyVersion: 3, activeMaster: 7, history: 4}), calculated_at: new Date(Date.now() - 60000).toISOString()};
  const full = dashboardEnv(fresh);
  assert.equal((await refreshOperationsDashboard(full.env)).activeMaster, 3);
  const counts = full.statements.filter(sql => /COUNT\(/.test(sql));
  assert.equal(counts.length, 3);
  assert.equal(counts.filter(sql => /listing_history/.test(sql) && /listing_sources/.test(sql)).length, 0);
  const reused = dashboardEnv(fresh);
  assert.equal((await refreshOperationsDashboard(reused.env, {reuseWithinMs: 300000})).activeMaster, 7);
  assert.equal(reused.statements.some(sql => /COUNT\(/.test(sql)), false);
  assert.match(fs.readFileSync("cloudflare/src/worker.js", "utf8"), /refreshOperationsDashboard\(env, \{ reuseWithinMs: 60 \* 60_000 \}\)/);
  const old = dashboardEnv({...fresh, calculated_at: new Date(Date.now() - 600000).toISOString()});
  assert.equal((await refreshOperationsDashboard(old.env, {reuseWithinMs: 300000})).activeMaster, 3);
});

test("saving a memo skips the heavy recount without postponing the next one", async () => {
  const fresh = {payload_json: JSON.stringify({advertisementPolicyVersion: 3, activeMaster: 7, history: 4}), calculated_at: "2026-12-25T01:00:00.000Z"};
  const memo = dashboardEnv(fresh);
  const result = await adjustOperationsDashboard(memo.env, {history: 1, availabilityUnchanged: true});
  assert.equal(result.history, 5);
  assert.equal(memo.statements.some(sql => /COUNT\(/.test(sql)), false);
  assert.equal(memo.saved[0][1], "2026-12-25T01:00:00.000Z");
  const edit = dashboardEnv(fresh);
  await adjustOperationsDashboard(edit.env, {history: 1});
  assert.equal(edit.statements.filter(sql => /COUNT\(/.test(sql)).length, 1);
});

test("collecting one area again keeps the rest of that day's result", async () => {
  const h = extension({now: local(24, 12, 30), startedAt: local(24, 11), statuses: ["completed", "failed"]});
  await h.context.saveRunReport({...h.data[REPORT], active: false, finishedAt: local(24, 12)});
  delete h.data[RUN];
  const again = status => ({runId: "run-again", market: "lease", active: status === "running", startedAt: local(24, 12, 30), updatedAt: local(24, 12, 40),
    items: [{key: "naver-동구", source: "naver", label: "동구", tradeType: "lease", status, counts: {}}]});
  const day = async () => (await h.dispatch({type: "JS_AUTO_GET_STATE"})).dayReports.lease;
  await h.context.saveRunReport(again("pending"));
  assert.deepEqual((await day()).items.map(item => item.status), ["completed", "failed"], "not started yet: the earlier result stands");
  await h.context.saveRunReport(again("completed"));
  assert.deepEqual((await day()).items.map(item => item.status), ["completed", "completed"]);
  assert.equal((await day()).startedAt, local(24, 11));
  assert.equal((await day()).rerun, true);
  assert.equal(h.data[REPORT].items.length, 1, "the run report itself is still exactly one run");
  assert.equal(h.data[UPLOAD].at(-1).items.length, 1);
  await h.context.saveRunReport({...again("completed"), runId: "run-next-day", startedAt: local(25, 11), updatedAt: local(25, 11)});
  assert.equal((await day()).items.length, 1, "another day starts empty");
});

test("an area that failed earlier the same day can still be collected again after another retry", async () => {
  const h = extension({now: local(24, 12, 30), startedAt: local(24, 11), statuses: ["failed", "failed"]});
  await h.context.saveRunReport({...h.data[REPORT], active: false, finishedAt: local(24, 12)});
  delete h.data[RUN];
  await h.context.saveRunReport({runId: "run-again", market: "lease", active: false, startedAt: local(24, 12, 30), updatedAt: local(24, 12, 40),
    items: [{key: "naver-동구", source: "naver", label: "동구", tradeType: "lease", status: "completed", counts: {}}]});
  const reply = await h.dispatch({type: "JS_AUTO_RUN_SELECTED", market: "lease", keys: ["naver-서구", "naver-동구"], failedOnly: true});
  assert.equal(reply.ok, true);
  assert.deepEqual(h.data[RUN].targets.map(target => target.key), ["naver-서구"]);
});
