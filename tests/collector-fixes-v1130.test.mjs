import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {collectorCompletionAudit} from "../cloudflare/src/collector-api.js";
import {advertisementCensusAudit} from "../cloudflare/src/advertisement-presence.js";

const naver = fs.readFileSync("js/naver-collector.js", "utf8");
const background = fs.readFileSync("edge-automation/extension/background.js", "utf8");
const district = {name: "서구", cortarNo: "3017000000"};
const ids = (from, count) => Array.from({length: count}, (_, i) => ({articleNumber: String(from + i)}));
const page = (list, total, next) => ({result: {list, totalCount: total, hasNextPage: next, lastInfo: next ? [{c: 1}] : []}});

function naverApi(pages) {
  const names = ["articleList", "articleId", "hasMore", "naverProviderTotal", "naverPresenceScope", "checkedNaverList", "naverListResult",
    "checkedNaverTotal", "naverDriftLimit", "driftingNaverTotal", "naverDriftedListResult", "collectFinDistrictRaw"];
  const context = {state: {clickedClusterCount: 0}, FIN_MAX_PAGES: 9, FIN_ARTICLE_LIST_PATH: "/list", CITY_PAGE_DELAY: 0,
    clean: v => String(v ?? "").trim(), formatNumber: String, throwIfStopRequested() {}, setStatus() {}, updateDashboard() {},
    setProgress() {}, delay: async () => {},
    buildFinDistrictRequest: d => ({filter: {legalDivisionNumbers: [d.cortarNo], legalDivisionType: "GUN",
      tradeTypes: ["B2"], realEstateTypes: ["D02"]}}),
    fetchPageWithRetry: async () => {
      const next = pages.shift(); assert.ok(next, "unexpected page");
      return {ok: true, json: async () => next};
    }};
  const source = names.map(name => naver.match(new RegExp(`^  (?:async )?function ${name}\\([^]*?^  }`, "m"))[0]).join("\n");
  vm.runInNewContext(source + "\nthis.collect=collectFinDistrictRaw;", context);
  return () => context.collect(district, {}, null, null, true);
}

test("a few ads appearing while Naver pages are read keeps every row but proves no full list", async () => {
  const rows = await naverApi([page(ids(1, 30), 60, true), page(ids(31, 31), 61, false)])();
  assert.equal(rows.length, 61);
  assert.equal(rows.listDrift, true);
  assert.equal(rows.completionProof.listComplete, false);
  // The server's own checks must refuse to end any ad from this list.
  const body = {source: "네이버", complete: true, validationVersion: 3, collectorVersion: "6.0.17", scope: "대전 서구 전체",
    expectedCount: 61, manifestCount: 61, processedCount: 61, presenceScope: rows.presenceScope, completionProof: rows.completionProof};
  assert.equal(advertisementCensusAudit("네이버", body, 61).valid, false);
  const audit = collectorCompletionAudit(body, 61);
  assert.equal(audit.requested, true);
  assert.equal(audit.complete, false);
});

test("the same total with one shifted row is saved without a full-list claim", async () => {
  const rows = await naverApi([page(ids(1, 30), 60, true), page(ids(30, 30), 60, false)])();
  assert.equal(rows.length, 59);
  assert.equal(rows.completionProof.listComplete, false);
});

test("an unchanged total is still a full proof, and a large change is still an error", async () => {
  const rows = await naverApi([page(ids(1, 30), 60, true), page(ids(31, 30), 60, false)])();
  assert.equal(rows.listDrift, undefined);
  assert.equal(rows.completionProof.listComplete, true);
  await assert.rejects(naverApi([page(ids(1, 30), 60, true), page(ids(31, 30), 90, false)])(), /건수가 변경/);
  await assert.rejects(naverApi([page(ids(1, 30), 60, true), page(ids(31, 5), 60, false)])(), /검증 실패/);
});

const RUN = "jsAutoCollectorRunStateV2";
const REPORT = "jsAutoCollectorRunReportV1";
const UPLOAD = "jsAutoCollectorPendingReportV1";
const CONFIG = "jsAutoCollectorConfigV1";

function extension({accept = () => true} = {}) {
  const now = Date.now();
  const targets = ["서구", "동구"].map((label, i) => ({key: "naver-" + label, source: "naver", label, district: label, enabled: true,
    url: "https://fin.land.naver.com/map?tradeTypes=B2&d=" + i}));
  const data = {[CONFIG]: {enabled: true, schedule: "11:00", targets},
    [RUN]: {active: true, runId: `run-${now}-now`, targets, index: 0, currentTabId: 42, targetRunId: "seo", phase: "collecting",
      targetAttempt: 1, startedAt: now, targetStartedAt: now, retryQueue: [], summary: {completed: 0, failed: 0, errors: []}},
    [REPORT]: {runId: `run-${now}-now`, active: true, startedAt: now, updatedAt: now,
      items: targets.map((t, i) => ({key: t.key, source: "naver", label: t.label, status: i ? "pending" : "running", counts: {}}))}};
  const sent = [];
  const event = {addListener() {}};
  const context = vm.createContext({console, URL, clearTimeout, setTimeout: fn => setTimeout(fn, 0),
    fetch: async () => ({ok: false}),
    chrome: {
      storage: {local: {
        async get(keys) { return structuredClone(Object.fromEntries([keys].flat().map(k => [k, data[k]]))); },
        async set(values) { Object.assign(data, structuredClone(values)); },
        async remove(keys) { for (const key of [keys].flat()) delete data[key]; }
      }},
      alarms: {async get() {}, async clear() {}, create() {}, onAlarm: event},
      tabs: {async get(id) { return {id, status: "complete"}; }, async query() { return []; }, async remove() {},
        async update(id) { return {id, status: "complete"}; }, async create() { return {id: 43, status: "complete"}; },
        async sendMessage(_id, message) {
          if (message.type !== "JS_AUTO_PUBLISH_REPORT") return {started: true};
          sent.push(message.report);
          return {ok: accept(message.report, sent.length)};
        }, onRemoved: event, onUpdated: event},
      runtime: {getManifest: () => ({version: "1.1.30"}), getURL: value => value, onMessage: event, onStartup: event, onInstalled: event},
      notifications: {async create() {}}
    }});
  vm.runInContext(background, context);
  return {context, data, sent};
}

test("a Daangn page that is not ready is retried; an expired login or refused key is not", () => {
  const {context} = extension();
  const classify = message => context.classifyTargetFailure(message, {});
  for (const message of [
    "당근 로그인 조회가 준비되지 않았습니다. 로그인된 당근 지도를 새로 연 뒤 수집을 이어가 주세요. · 저장 지점은 서버에 보존됩니다.",
    "당근 로그인 조회 모듈을 불러오지 못했습니다.",
    "당근 로그인 조회를 확인하지 못했습니다."
  ]) {
    assert.equal(classify(message).retryable, true, message);
    assert.equal(classify(message).immediateRetryable, true, message);
  }
  for (const message of ["당근 로그인 조회가 만료됐습니다. 다시 로그인한 뒤 수집을 이어가 주세요.",
    "네이버 로그인이 만료되었습니다.", "승인되지 않은 요청"]) {
    assert.equal(classify(message).retryable, false, message);
  }
});

test("an earlier run's final report is delivered first during a run and cannot block live progress", async () => {
  const oldRun = {runId: "run-1700000000000-old", revision: 5, active: false};
  const live = {runId: "run-1800000000000-live", revision: 9, active: true};
  const publish = h => {
    vm.runInContext("reportUploadAt = 0", h.context);
    return h.context.publishPendingAutomationReport(42);
  };
  const h = extension();
  h.data[UPLOAD] = [oldRun, live];
  assert.equal(await publish(h), true);
  assert.equal(h.sent[0].runId, oldRun.runId);
  assert.deepEqual(h.data[UPLOAD].map(row => row.runId), [live.runId]);

  const refused = extension({accept: report => report.runId === live.runId});
  refused.data[UPLOAD] = [oldRun, live];
  for (let i = 0; i < 4; i += 1) await publish(refused);
  assert.equal(refused.sent.at(-1).runId, live.runId);
  assert.deepEqual(refused.data[UPLOAD].map(row => row.runId), [oldRun.runId], "the refused result is kept, not dropped");
});

test("the finishing report is sent again when its first delivery fails", async () => {
  const h = extension({accept: (_report, n) => n >= 2});
  h.data[REPORT].items.forEach(item => { item.status = "completed"; });
  h.data[UPLOAD] = [];
  vm.runInContext("reportUploadAt = Date.now()", h.context);
  await h.context.finalizeRun(h.data[RUN], 42);
  assert.ok(h.sent.filter(report => report.active === false).length >= 2);
  assert.deepEqual(h.data[UPLOAD], []);
});

test("a drifted Naver list waits for one more check instead of failing or claiming completion", async () => {
  const h = extension();
  const state = h.data[RUN];
  await h.context.finishCurrentTarget({ok: true, runId: state.runId, targetRunId: "seo", result: {
    source: "naver", partial: true, listDrift: true, completionIssues: ["수집 중 네이버 건수가 바뀌어 내려간 광고 확인만 미룸"],
    session: {ok: true, state: "partial", complete: false, completeRequested: true, expectedCount: 61, processedCount: 61}}}, 42);
  const item = h.data[REPORT].items[0];
  assert.equal(item.status, "retry_wait");
  assert.match(item.message, /저장 완료.*내려간 광고 확인 보류/);
  assert.equal(h.data[RUN].retryQueue[0].retryCycle, 1);
});
