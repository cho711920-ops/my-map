import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { normalizeCollectionCounts, collectionDateRange, summarizeCollectionDay, collectorActionGuidance } from "../cloudflare/src/collection-status-summary.js";
import { saveAutomationRunReport, sanitizeAutomationRunReport, readAutomationRunReports } from "../cloudflare/src/automation-run-reports.js";

test("legacy completed reports with failures or absence deferrals render partial without rewriting history", async () => {
  const now=Date.now();
  const original={runId:`run-${now}-audit`,startedAt:now,revision:now,active:false,
    items:[{source:'naver',status:'completed',counts:{failed:1}},
      {source:'gongsil',status:'completed',counts:{presenceTrackingIssue:'동일 범위·전체목록 확인 필요'}},
      {source:'daangn',status:'deferred',counts:{addressDeferred:19,failed:0}},
      {source:'naver',status:'completed',counts:{failed:0}}]};
  const expected=['partial','partial','deferred','completed'];
  assert.deepEqual(sanitizeAutomationRunReport(original).items.map(item=>item.status),expected);
  const statements=[];
  const env={DB:{prepare(sql){statements.push(sql);return {all:async()=>({results:[{
    report_json:JSON.stringify(original),reported_at:new Date(now).toISOString()}]})};}}};
  const result=await readAutomationRunReports(env);
  assert.deepEqual(result.runs[0].items.map(item=>item.status),expected);
  assert.equal(original.items[0].status,'completed');
  assert.equal(statements.length,1); assert.match(statements[0],/^SELECT /);
});
import { handleCollectorApi, handleCollectorAdminGet } from "../cloudflare/src/collector-api.js";

function database(t, fullSchema = false) {
  const db = new DatabaseSync(":memory:");
  const folder = new URL("../cloudflare/migrations/", import.meta.url);
  const migrations = fullSchema ? readdirSync(folder).filter(name => name.endsWith(".sql")).sort()
    : ["0001_initial.sql", "0022_collector_automation_reports.sql"];
  for (const name of migrations) db.exec(readFileSync(new URL(name, folder), "utf8"));
  t.after(() => db.close());
  const prepare = (sql, values = []) => {
    const indexes = [];
    const query = sql.replace(/\?(\d+)/g, (_, n) => { indexes.push(Number(n) - 1); return "?"; });
    const args = () => indexes.length ? indexes.map(index => values[index]) : values;
    return { bind(...bindings) { return prepare(sql, bindings); },
      async first() { return db.prepare(query).get(...args()) || null; },
      async all() { return {results: db.prepare(query).all(...args())}; },
      async run() { return {meta: {changes: Number(db.prepare(query).run(...args()).changes)}}; } };
  };
  return {db, env: {DB: {prepare, batch: statements => Promise.all(statements.map(stmt => stmt.run()))},
    COLLECTOR_ACCESS_KEY: "test-secret"}};
}
for (const [source, stage, addressMissing] of [["네이버", "상세조회", 1], ["공실박스", "목록조회", 0]]) {
  test(`${source} failures survive finalization, replay and operations totals without a saved batch`, async t => {
    const {db, env} = database(t, true);
    const call = async body => {
      const response = await handleCollectorApi(new Request("https://js-map.com/api/collector", {
        method: "POST", headers: {"content-type": "application/json"},
        body: JSON.stringify({source, sessionId: "no-write", validationVersion: 3, collectorVersion: "fixture",
          tradeType: "lease", collectorKey: env.COLLECTOR_ACCESS_KEY, ...body})
      }), env);
      const result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      return result;
    };
    await call({action: "classifySourceManifest", entries: [{sourceId: "123", tradeType: "lease", listSnapshot: {}}]});
    const finish = {action: "finalizeCollectionSession", complete: false, failed: 1, addressMissing,
      diagnostics: [{stage, sourceId: "456", message: "fixture"}]};
    const receipt = await call(finish);
    const replay = await call(finish);
    assert.equal(receipt.failed, 1);
    assert.equal(replay.replayed, true);
    const date = new Date(Date.parse(db.prepare("SELECT started_at FROM collector_sessions").get().started_at) + 9 * 3600000)
      .toISOString().slice(0, 10);
    const status = await handleCollectorAdminGet(env, {role: "admin"}, {action: "collectionStatus", date});
    for (const row of [status.sources.find(card => card.source === source).lastResult, status.recent[0],
      status.daySummary.items[0], status.daySummary.totals]) {
      assert.equal(row.failed, 1);
      assert.equal(row.addressDeferred, addressMissing);
      assert.equal(row.legacyUnclassifiedFailures, 0);
    }
    assert.equal(receipt.failureCount, 1);
    assert.equal(replay.failureCount, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM listings").get().n, 0);
  });
}
test("previous receipts distinguish Naver detail errors, legacy city exclusions and Gongsil list failures", async t => {
  const {db, env} = database(t);
  const at = "2026-09-14T03:00:00.000Z";
  const insert = db.prepare("INSERT INTO collector_sessions(id,source,state,totals_json,started_at,finished_at,updated_at) VALUES(?,?,?,?,?,?,?)");
  for (const [id, source, totals] of [
    ["detail", "네이버", {manifest: 90, failed: 1, addressMissing: 81, diagnostics: [{stage: "상세조회"}]}],
    ["city", "네이버", {failed: 2, addressMissing: 2, note: "대전 전체 수집 완료 · 주소미확인 2건"}],
    ["list", "공실박스", {manifest: 5, failed: 1, addressMissing: 2, clientAddressMissing: 2, diagnostics: [{stage: "목록조회"}]}]
  ]) insert.run(id, source, "partial", JSON.stringify(totals), at, at, at);
  const status = await handleCollectorAdminGet(env, {role: "admin"}, {action: "collectionStatus", date: "2026-09-14"});
  const errors = Object.fromEntries(status.recent.map(item => [item.sessionId, item.failed]));
  assert.deepEqual(errors, {detail: 1, city: 0, list: 1});
  assert.equal(status.daySummary.totals.failed, 2);
  assert.equal(status.daySummary.totals.legacyUnclassifiedFailures, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM collector_sessions WHERE json_extract(totals_json,'$.failureCount') IS NOT NULL").get().n, 0);
});
test("web counts map persisted observed/manifest fields and keep unknown distinct from zero", () => {
  assert.equal(normalizeCollectionCounts({observed: 123, created: 5}).found, 123);
  assert.equal(normalizeCollectionCounts({manifestCount: 456}).found, 456);
  assert.equal(normalizeCollectionCounts({manifest: 50}).found, 50);
  assert.equal(normalizeCollectionCounts({found: 9}).found, 9);
  assert.equal(normalizeCollectionCounts({observed: 0, manifestCount: 456}).found, 0);
  assert.equal(normalizeCollectionCounts({expectedCount: 456}).found, null);
});
test("stale running reports use the matching durable receipt without rewriting the report", async t => {
  const {db, env} = database(t);
  const now = Date.now();
  const startedAt = now - 30 * 60000;
  const lastReport = now - 15 * 60000;
  const recorded = report({runId: `run-${startedAt}-receipt`, startedAt, revision: lastReport,
    items: [{source: "naver", district: "서구", tradeType: "lease", status: "running",
      counts: {expected: 200, processed: 189}}]});
  const iso = time => new Date(time).toISOString();
  db.prepare("INSERT INTO collector_automation_runs VALUES(?,?,?,?,?,?)")
    .run(recorded.runId, lastReport, 1, iso(startedAt), iso(lastReport), JSON.stringify(recorded));
  const add = (id, market, started, finished, extras, state = "completed") => db.prepare(
    "INSERT INTO collector_sessions(id,source,state,totals_json,started_at,finished_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .run(id, "네이버", state, JSON.stringify({scope: "대전 서구 전체", presenceScopeKind: "provider-region",
      tradeType: market, completionValidated: true, observed: 200, processedCount: 200, ...extras}), iso(started), iso(finished), iso(finished));
  add("unrelated-market", "sale", lastReport - 2000, lastReport + 2000, {});
  add("unrelated-manual", "lease", lastReport + 1000, lastReport + 5000, {});
  assert.equal((await readAutomationRunReports(env)).runs[0].items[0].status, "running");
  add("legacy-same-scope", "lease", lastReport - 3000, lastReport + 3000, {});
  let resolved = (await readAutomationRunReports(env)).runs[0];
  assert.equal(resolved.items[0].status, "completed");
  assert.equal(resolved.items[0].counts.processed, 200);
  assert.equal(resolved.active, false);
  assert.equal(resolved.reconciled, true);
  assert.equal(db.prepare("SELECT active FROM collector_automation_runs").get().active, 1);
  add("ambiguous-legacy", "lease", lastReport - 2000, lastReport + 2000, {});
  assert.equal((await readAutomationRunReports(env)).runs[0].items[0].status, "running");
  add("exact", "lease", lastReport - 2000, lastReport + 6000,
    {automationRunId: recorded.runId, automationTargetIndex: 0, observed: 215, processedCount: 215});
  resolved = (await readAutomationRunReports(env)).runs[0];
  assert.equal(resolved.items[0].counts.processed, 215);
  assert.equal(resolved.finishedAt, lastReport + 6000);
  add("retry", "lease", lastReport + 7000, lastReport + 8000,
    {automationRunId: recorded.runId, automationTargetIndex: 0, completionValidated: false}, "running");
  assert.equal((await readAutomationRunReports(env)).runs[0].items[0].status, "running");
  db.prepare("UPDATE collector_sessions SET state='partial' WHERE id='retry'").run();
  resolved = (await readAutomationRunReports(env)).runs[0];
  assert.equal(resolved.items[0].status, "partial");
  assert.equal(resolved.active, false);
});

test("공실박스 client exclusions and server address holds do not consume operational failure counts twice", () => {
  const result = normalizeCollectionCounts({failed: 22, failureCount: 4, addressMissing: 22,
    clientAddressMissing: 4, requiredFieldRejected: 7});
  assert.equal(result.addressDeferred, 22);
  assert.equal(result.failed, 4);
  assert.equal(result.requiredFieldExcluded, 3);
});

test("only overlapping server address rejections are subtracted from manifest failures", () => {
  for (const source of ["네이버", "공실박스"]) {
    const totals = {source, manifest: 120, failed: 3, addressMissing: 82, serverAddressMissing: 2,
      clientAddressMissing: 80, serverFailureCountsComplete: true};
    const row = normalizeCollectionCounts(totals);
    assert.equal(row.failed, 1);
    assert.equal(row.addressDeferred, 82);
    assert.equal(normalizeCollectionCounts(row).failed, 1);
    assert.equal(normalizeCollectionCounts({...totals, failureCount: 0}).failed, 0);
  }
});

test("당근 주소 보류 pages by active same-market link, ignores later saves and allows owners and admins", async t => {
  const {db, env} = database(t);
  db.exec(readFileSync(new URL("../cloudflare/migrations/0019_listing_trade_foundation.sql", import.meta.url), "utf8"));
  const today = new Date().toISOString();
  const old = new Date(Date.parse(today) - 2 * 86400000).toISOString();
  const later = new Date(Date.parse(today) + 5000).toISOString();
  db.prepare("INSERT INTO collector_sessions(id,source) VALUES('round','당근')").run();
  const held = db.prepare(`INSERT INTO collector_raw(id,session_id,source,source_listing_id,trade_type,payload_json,
    processing_state,result_json,error_text,created_at) VALUES(?,'round','당근',?,?,'{"private":"hidden"}','error',
    ?,'건물번호가 있는 지번·도로명주소 없음',?)`);
  const audit = JSON.stringify({firstErrorAt: old, errorOccurrences: 3});
  held.run("h1", "123::lease", "lease", audit, today);
  held.run("h2", "456::lease", "lease", "{}", today);
  held.run("h3", "789::lease", "lease", "{}", today);
  held.run("h4", "456::sale", "sale", "{}", today);
  db.prepare(`INSERT INTO listings(id,trade_type) VALUES('lease-master','lease'),('sale-master','sale')`).run();
  const linked = db.prepare(`INSERT INTO listing_sources(id,listing_id,source,source_listing_id,trade_type,last_collected_at)
    VALUES(?,?,'당근',?,?,?)`);
  linked.run("l1", "lease-master", "123", "lease", old);
  linked.run("l2", "sale-master", "456::sale", "sale", old);
  linked.run("l3", "lease-master", "789::lease", "lease", later);

  const params = {action: "collectorAddressHolds", group: "unlinked", tradeType: "lease", limit: 1};
  await assert.rejects(handleCollectorAdminGet(env, {role: "member"}, params), {statusCode: 403});
  for (const [role, available] of [["owner", true], ["admin", true], ["member", false]]) {
    const status = await handleCollectorAdminGet(env, {role}, {action: "collectionStatus"});
    assert.equal(status.addressHoldsAvailable, available, role);
  }
  const result = await handleCollectorAdminGet(env, {role: "admin"}, params);
  assert.deepEqual(result.counts, {linked: 1, unlinked: 1});
  assert.deepEqual(result.rows.map(row => row.sourceId), ["456"]);
  assert.deepEqual(Object.keys(result.rows[0]).sort(), ["firstAt", "lastAt", "occurrences", "sourceId", "tradeType"]);
  const linkedResult = await handleCollectorAdminGet(env, {role: "owner"}, {...params, group: "linked"});
  assert.equal(linkedResult.rows[0].firstAt, old);
  assert.equal(linkedResult.rows[0].occurrences, 3);
  assert.equal(linkedResult.rows[0].sourceId, "123");
});

test("당근 반복 보류 keeps first and last times and starts a new episode after a confirmed save", async t => {
  const {db, env} = database(t);
  db.exec(readFileSync(new URL("../cloudflare/migrations/0019_listing_trade_foundation.sql", import.meta.url), "utf8"));
  db.prepare("INSERT INTO collector_sessions(id,source) VALUES('round','당근')").run();
  const source = readFileSync(new URL("../cloudflare/src/collector-api.js", import.meta.url), "utf8");
  const start = source.indexOf("async function saveCollectorError");
  const end = source.indexOf("async function completePublishedSaleReviews", start);
  let now = "2026-12-10T02:00:00.000Z";
  const save = runInNewContext(source.slice(start, end) + "\nsaveCollectorError", {
    snapshotKey: value => JSON.stringify(value), collectorTradeType: value => value,
    clean: value => String(value || ""), nowIso: () => now
  });
  const row = () => db.prepare("SELECT result_json,created_at FROM collector_raw").get();
  const record = {source: "당근", sourceId: "123::lease", tradeType: "lease", saleCategory: "", salePrice: 0};
  const reason = "건물번호가 있는 지번·도로명주소 없음";
  await save(env, record, "round", reason);
  now = "2026-12-10T03:00:00.000Z";
  await save(env, record, "round", reason);
  assert.equal(JSON.parse(row().result_json).firstErrorAt, "2026-12-10T02:00:00.000Z");
  assert.equal(JSON.parse(row().result_json).errorOccurrences, 2);
  assert.equal(row().created_at, now);
  now = "2026-12-10T05:00:00.000Z";
  await save(env, record, "round", reason, null, "2026-12-10T04:00:00.000Z");
  assert.equal(JSON.parse(row().result_json).firstErrorAt, now);
  assert.equal(JSON.parse(row().result_json).errorOccurrences, 1);
});
test("address-only exclusion is not an operational failure and normalization is idempotent", () => {
  const result = normalizeCollectionCounts({failed: 23, addressMissing: 23, requiredFieldRejected: 23,
    completionIssues: ["실패 23건", "주소·층 오류 23건"]});
  assert.equal(result.failed, 0);
  assert.equal(result.addressDeferred, 23);
  assert.equal(result.requiredFieldExcluded, 0);
  assert.ok(result.completionIssues.every(issue => !/^실패/.test(issue)));
  assert.equal(normalizeCollectionCounts(result).failed, 0);
  assert.equal(normalizeCollectionCounts({failed: 25, addressMissing: 23}).failed, 2);
});
test("Korean calendar date boundaries are explicit and invalid dates rejected", () => {
  assert.deepEqual(collectionDateRange("2026-09-14"), {date: "2026-09-14", start: "2026-09-13T15:00:00.000Z", end: "2026-09-14T15:00:00.000Z", baselineStart: "2026-08-30T15:00:00.000Z"});
  assert.throws(() => collectionDateRange("2026-02-31"), /올바른/);
});
const row = (id, district, created, extra = {}) => ({sessionId: id, source: "당근", scope: `대전 ${district} 완전수집`, tradeType: "lease",
  startedAt: "2026-09-14T02:00:00.000Z", endedAt: "2026-09-14T03:00:00.000Z", complete: true, observed: 1000, created, ...extra});
test("Gongsil contact counts use successful receipts, distinct from listing totals and older unrecorded runs", () => {
  const current = { source: "공실박스", contactCountsComplete: true, contactConfirmed: 3, contactDeferred: 2 };
  const rows = [row("a", "서구", 5, current), row("b", "중구", 7, {contactDeferred: 99})];
  const totals = summarizeCollectionDay(rows, "2026-09-14").totals;
  assert.equal(totals.created, 12);
  assert.equal(totals.contactCountsComplete, true);
  assert.equal(totals.contactConfirmed, 3);
  assert.equal(totals.contactDeferred, 2);
  rows.push(row("c", "유성구", 2, {source: "공실박스"}));
  assert.equal(summarizeCollectionDay(rows, "2026-09-14").totals.contactCountsComplete, false);
});
test("five districts aggregate 22 new while latest retry replaces, never adds the same scope", () => {
  const rows = [row("1", "유성구", 3), row("2", "대덕구", 8), row("3", "중구", 2), row("4", "서구", 4), row("5", "동구", 5)];
  assert.equal(summarizeCollectionDay(rows, "2026-09-14").totals.created, 22);
  rows.push(row("6", "동구", 1, {startedAt: "2026-09-14T04:00:00.000Z"}));
  const summary = summarizeCollectionDay(rows, "2026-09-14");
  assert.equal(summary.totals.created, 18);
  assert.equal(summary.totals.scopes, 5);
  assert.match(summary.policy, /최신 실행 1회/);
});
test("sale/lease and selected clusters do not overwrite a full-district result", () => {
  const rows = [row("1", "서구", 2), row("2", "서구", 3, {tradeType: "sale"}), row("3", "서구", 4, {scope: "서구 선택클러스터"})];
  assert.equal(summarizeCollectionDay(rows, "2026-09-14").items.length, 3);
  assert.equal(summarizeCollectionDay(rows, "2026-09-14", {tradeType: "sale"}).totals.created, 3);
  const coverage = summarizeCollectionDay([], "2026-09-14").districtCoverage;
  assert.ok(coverage.every(source => source.districts.every(d => d.state === "missing")));
});
test("inventory drop is a review warning only after three previous complete days", () => {
  const rows = [row("today", "서구", 0, {observed: 200})];
  for (const day of ["11", "12", "13"]) rows.push(row(day, "서구", 1, {startedAt: `2026-09-${day}T02:00:00.000Z`, observed: 1000}));
  const item = summarizeCollectionDay(rows, "2026-09-14").items[0];
  assert.equal(item.dropWarning, true);
  assert.equal(item.complete, true);
  assert.equal(summarizeCollectionDay(rows.slice(0, 3), "2026-09-14").items[0].dropWarning, false);
});
test("collectionStatus maps actual SQLite session totals through to both cards and date summary", async t => {
  const {db, env} = database(t);
  db.prepare(`INSERT INTO collector_sessions(id,source,state,totals_json,started_at,finished_at,updated_at) VALUES(?,?,?,?,?,?,?)`)
    .run("one", "당근", "completed", JSON.stringify({scope: "대전 동구 완전수집", observed: 1800, created: 5, failed: 23, addressMissing: 23}),
      "2026-09-14T02:00:00.000Z", "2026-09-14T03:00:00.000Z", "2026-09-14T03:00:00.000Z");
  const result = await handleCollectorAdminGet(env, {role: "admin"}, {action: "collectionStatus", date: "2026-09-14"});
  assert.equal(result.sources.find(source => source.source === "당근").lastResult.found, 1800);
  assert.equal(result.recent[0].failed, 0);
  assert.equal(result.daySummary.totals.addressDeferred, 23);
});
test("legacy 공실박스 receipts classify address holds by authoritative surviving error records", async t => {
  const {db, env} = database(t);
  const insert = db.prepare("INSERT INTO collector_sessions(id,source,state,totals_json,started_at,finished_at,updated_at) VALUES(?,?,?,?,?,?,?)");
  const at = "2026-09-14T03:00:00.000Z";
  insert.run("gongsil", "공실박스", "partial", JSON.stringify({observed: 110, failed: 4, addressMissing: 1, requiredFieldRejected: 2}), at, at, at);
  const error = db.prepare(`INSERT INTO collector_raw(id,session_id,source,source_listing_id,payload_json,
    processing_state,error_text,created_at) VALUES(?,'gongsil','공실박스',?,'{}','error',?,?)`);
  error.run("a", "A", "정확한 지번주소 없음", at);
  error.run("b", "B", "정확한 지번주소 없음", at);
  error.run("c", "C", "서버 저장 실패", at);
  const result = await handleCollectorAdminGet(env, {role: "admin"}, {action: "collectionStatus", date: "2026-09-14"});
  const item = result.daySummary.items[0];
  assert.equal(item.addressDeferred, 3);
  assert.equal(item.failed, 0);
  assert.equal(item.legacyUnclassifiedFailures, 2);
  assert.equal(item.requiredFieldExcluded, 1);
  assert.equal(item.complete, false);
  assert.equal(JSON.parse(db.prepare("SELECT totals_json FROM collector_sessions").get().totals_json).failed, 4);
});
function report(extra = {}) {
  const now = Date.now();
  return {runId: `run-${now}-example`, startedAt: now, revision: now + 1, active: true,
    extensionVersion: "1.1.9", readiness: {schedule: "11:00", windowsTaskState: "Unknown"},
    items: [{source: "daangn", district: "동구", tradeType: "lease", status: "running", counts: {created: 5}}], ...extra};
}
test("run upload strips URLs, contacts, keys and arbitrary diagnostics", () => {
  const input = report({collectorKey: "secret", url: "https://private.example/?token=secret", message: "010-1234-5678"});
  input.items[0].raw = {phone: "010-1234-5678"}; input.items[0].key = "https://secret.example";
  const result = JSON.stringify(sanitizeAutomationRunReport(input));
  assert.doesNotMatch(result, /secret|010-1234|private|https|collectorKey|raw/);
});
test("invalid and unfinished final reports are rejected", () => {
  assert.throws(() => sanitizeAutomationRunReport(report({runId: "bad"})), /실행번호/);
  assert.throws(() => sanitizeAutomationRunReport(report({active: false})), /미완료/);
  assert.throws(() => sanitizeAutomationRunReport(report({items: Array.from({length: 41}, () => ({source: "daangn"}))})), /대상/);
  assert.throws(() => sanitizeAutomationRunReport(report({startedAt: Date.now() - 31 * 86400000})), /시각/);
});
test("same revision is idempotent and completed reports cannot regress to running", async t => {
  const {env} = database(t);
  const input = report();
  assert.equal((await saveAutomationRunReport(env, input)).changed, true);
  assert.equal((await saveAutomationRunReport(env, input)).changed, false);
  const final = {...input, active: false, revision: input.revision + 1, finishedAt: input.revision + 1,
    items: [{source: "daangn", district: "동구", status: "completed", counts: {created: 5}}]};
  await saveAutomationRunReport(env, final);
  assert.equal((await saveAutomationRunReport(env, {...input, revision: input.revision + 2})).changed, false);
  assert.equal((await readAutomationRunReports(env)).runs[0].active, false);
});
test("external report action requires collector authentication and cannot mutate listing data", async t => {
  const {env, db} = database(t);
  const request = key => new Request("https://js-map.com/api/collector", {method: "POST", headers: {origin: "https://realty.daangn.com", "content-type": "text/plain"},
    body: JSON.stringify({action: "saveAutomationRunReport", collectorKey: key, report: report(), updateProperty: {deposit: 1}})});
  assert.equal((await handleCollectorApi(request("wrong"), env)).status, 403);
  assert.equal((await handleCollectorApi(request("test-secret"), env)).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM listings").get().n, 0);
});
test("provider errors provide concrete next actions without recommending blind retries", () => {
  assert.match(collectorActionGuidance("HTTP 403"), /로그인/);
  assert.match(collectorActionGuidance("PersistedQueryNotFound"), /업데이트/);
  assert.match(collectorActionGuidance("정확한 지번 없음"), /보류/);
});
