import {test, expect} from "@playwright/test";
import {readFile} from "node:fs/promises";

// The office PC and the schedule are on Korean time; the test runner may not be.
test.use({timezoneId: "Asia/Seoul"});
const extensionRoot = new URL("../../edge-automation/extension/", import.meta.url);
const now = new Date("2026-12-25T14:20:00+09:00").getTime();
const at = text => new Date("2026-12-" + text + ":00+09:00").getTime();
const districts = ["유성구", "대덕구", "중구", "서구", "동구"];
const targets = ["naver", "daangn"].flatMap(source => districts.map(district => ({key: `${source}-${district}`, source,
  label: `${source === "naver" ? "네이버" : "당근"} ${district}`, district, tradeType: "lease", enabled: true,
  url: source === "naver" ? "https://fin.land.naver.com/" : "https://realty.daangn.com/"})));
const item = (target, patch = {}) => ({key: target.key, source: target.source, tradeType: "lease", label: target.label, status: "completed", finishedAt: at("25T12:40"),
  counts: {version: 2, expected: 800, processed: 800, listComplete: true, newSourceAds: 6, newSourceAdsReported: true, deactivated: 3,
    presenceReported: true, presenceTracking: true}, message: "수집 완료", ...patch});
const report = (items, patch = {}) => ({runId: "run-today", market: "lease", active: false, startedAt: at("25T11:00"), finishedAt: at("25T12:57"), items, ...patch});

async function open(page, baseURL, patch = {}) {
  const lease = patch.lease === undefined ? report(targets.map(target => item(target))) : patch.lease;
  const snapshot = {ok: true, backgroundBuild: "1.1.31", config: {enabled: true, schedule: "11:00", closeTabs: true, targets, ...patch.config}, logs: [],
    runState: patch.runState || null, runReport: lease, runReports: {lease}, dayReports: {lease: patch.day || lease}, readiness: {}};
  await page.clock.setFixedTime(patch.now || now);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url()), name = url.pathname.split("/").at(-1);
    if (url.origin === baseURL && url.pathname.startsWith("/__collector/") && ["options.html", "options.js", "options.css"].includes(name)) {
      return route.fulfill({contentType: name.endsWith("html") ? "text/html" : name.endsWith("css") ? "text/css" : "text/javascript",
        body: await readFile(new URL(name, extensionRoot), "utf8")});
    }
    return route.abort();
  });
  await page.addInitScript(({snapshot}) => {
    window.__snapshot = snapshot; window.__messages = [];
    window.chrome = {runtime: {getManifest: () => ({version: "1.1.31"}), sendMessage: (message, callback) => {
      window.__messages.push(structuredClone(message));
      if (message.type === "JS_AUTO_GET_STATE") return callback(structuredClone(window.__snapshot));
      if (message.type === "JS_AUTO_SAVE_CONFIG") { window.__snapshot.config = structuredClone(message.config); return callback({ok: true, config: structuredClone(message.config)}); }
      if (message.type === "JS_AUTO_STOP") { window.__snapshot.runState.stopRequestedAt = 1; return callback({ok: true, message: "저장 중인 매물까지만 마치고 멈춥니다."}); }
      return callback({ok: true});
    }}, storage: {onChanged: {addListener() {}}}};
  }, {snapshot});
  await page.goto(baseURL + "/__collector/options.html");
  await expect(page.locator("#todayTitle")).not.toHaveText("확인하고 있어요");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
const sent = (page, type) => page.evaluate(type => window.__messages.filter(message => message.type === type), type);

test("a clean day reads as finished with real totals and nothing to do", async ({page, baseURL}, info) => {
  await open(page, baseURL);
  await expect(page.locator("#todayTitle")).toHaveText("오늘 수집이 잘 끝났어요");
  await expect(page.locator("#todayDetail")).toHaveText("오늘 오전 11:00부터 오후 12:57까지");
  await expect(page.locator("#todayNumbers dd")).toHaveText(["8,000", "60", "30"]);
  await expect(page.locator("#todayBoard .mark")).toHaveText(Array(10).fill("완료"));
  await expect(page.locator("#todayTodo")).toBeEmpty();
  await expect(page.locator('#todayMap path[data-fill="full"]')).toHaveCount(5);
  await expect(page.locator("#todayMap tspan")).toHaveText(Array(5).fill("완료"));
  await expect(page.locator("#todayRetry")).toBeDisabled();
  await expect(page.locator("#targets")).toBeHidden();
  await page.screenshot({path: info.outputPath("today-done.png"), fullPage: true, animations: "disabled"});
});

test("problems are named in plain words, and unknown totals are not shown as zero", async ({page, baseURL}, info) => {
  const items = targets.map(target => item(target));
  Object.assign(items[3], {status: "partial", reason: "count_changed", counts: {...items[3].counts, newSourceAds: null, newSourceAdsReported: false, presenceTrackingIssue: "x"}});
  Object.assign(items[8], {status: "failed", reason: "login", message: "당근 로그인 조회가 만료됐습니다.", counts: {}});
  await open(page, baseURL, {lease: report(items)});
  await expect(page.locator("#todayTitle")).toHaveText("수집은 끝났고, 2곳이 덜 됐어요");
  await expect(page.locator("#todayBoard .mark-check")).toHaveText("일부만");
  await expect(page.locator("#todayBoard .mark-fail")).toHaveText("안 됨");
  await expect(page.locator("#todayNumbers small")).toHaveText(["10곳 중 8곳 기준", "10곳 중 8곳 기준"]);
  await expect(page.locator("#todayTodo li")).toHaveCount(2);
  await expect(page.locator("#todayMap text")).toHaveText(["유성구완료", "서구당근 안 됨", "중구완료", "동구완료", "대덕구완료"]);
  await expect(page.locator('#todayMap path[data-fill="fail"]')).toHaveCount(1);
  await expect(page.locator("#todayTodo")).toContainText("당근 서구로그인이 풀렸어요");
  await expect(page.locator("#todayTodo")).toContainText("내려간 광고만 다음 수집에서 다시 확인합니다");
  await page.screenshot({path: info.outputPath("today-check.png"), fullPage: true, animations: "disabled"});
  await page.locator("#todayRetry").click();
  await expect(page.locator("#runPreviewBody")).toContainText("당근 서구");
  await page.locator("#runConfirmed").click();
  await expect.poll(() => sent(page, "JS_AUTO_RUN_SELECTED")).toEqual([{type: "JS_AUTO_RUN_SELECTED", market: "lease", keys: ["naver-서구", "daangn-서구"], failedOnly: true}]);
});

test("a running collection shows progress and stops only after confirmation", async ({page, baseURL}, info) => {
  const items = targets.map((target, i) => item(target, i < 3 ? {} : {status: i === 3 ? "running" : "pending", counts: {}, finishedAt: null}));
  await open(page, baseURL, {lease: report(items, {active: true, finishedAt: null}),
    runState: {active: true, runId: "run-today", market: "lease", phase: "collecting", index: 3, targets, startedAt: at("25T11:00")}});
  await expect(page.locator("#todayTitle")).toHaveText("상가임대 매물을 수집하고 있어요");
  await expect(page.locator("#todayDetail")).toHaveText("네이버 서구 · 10곳 중 3곳 끝");
  await expect(page.locator("#todayBoard .mark-now")).toHaveText("수집 중");
  await expect(page.locator("#todayMap text")).toHaveText(["유성구네이버 완료", "서구네이버 수집 중", "중구네이버 완료", "동구대기", "대덕구네이버 완료"]);
  await expect(page.locator("#todayMap .now-line")).toHaveAttribute("d", /^M150 150/);
  // The next refresh keeps the drawing, so that only what changed moves.
  await page.evaluate(async () => { document.querySelector("#todayMap path").dataset.same = "yes"; await window.load(); });
  await expect(page.locator('#todayMap path[data-same="yes"]')).toHaveCount(1);
  await page.screenshot({path: info.outputPath("today-running.png"), fullPage: true, animations: "disabled"});
  await page.getByRole("button", {name: "수집 중지"}).click();
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await page.screenshot({path: info.outputPath("today-stop.png")});
  await page.locator("#confirmCancel").click();
  expect(await sent(page, "JS_AUTO_STOP")).toEqual([]);
  await page.getByRole("button", {name: "수집 중지"}).click();
  await page.locator("#confirmOk").click();
  await expect.poll(() => sent(page, "JS_AUTO_STOP")).toHaveLength(1);
  await expect(page.locator("#todayTitle")).toHaveText("수집을 멈추고 있어요");
  await expect(page.locator("#todayRun")).toBeDisabled();
});

test("before, after and without a schedule the headline never claims a collection happened", async ({page, baseURL}) => {
  const yesterday = report(targets.map(target => item(target)), {startedAt: at("24T11:00"), finishedAt: at("25T00:40")});
  await open(page, baseURL, {lease: yesterday, now: at("25T09:00")});
  await expect(page.locator("#todayTitle")).toHaveText("오늘 오전 11:00에 자동으로 시작해요");
  await expect(page.locator("#todayBoard caption")).toContainText("지난 수집 · 12월 24일");
  const check = async (patch, expected) => {
    await page.evaluate(async patch => { Object.assign(window.__snapshot, patch); await window.load(); }, patch);
    await expect(page.locator("#todayTitle")).toHaveText(expected);
  };
  await page.clock.setFixedTime(at("25T13:00"));
  await check({}, "오늘 수집이 아직 시작되지 않았어요");
  await check({config: {enabled: false, schedule: "11:00", targets}}, "매일 자동수집이 꺼져 있어요");
  const broken = report(targets.map((target, i) => item(target, i ? {status: "pending"} : {})), {finishedAt: null, active: true});
  await check({runReport: broken, runReports: {lease: broken}, dayReports: {lease: broken}}, "오늘 수집이 중간에 멈췄어요");
  await check({runReport: null, runReports: {}, dayReports: {}, config: {enabled: true, schedule: "18:00", targets}}, "오늘 오후 6:00에 자동으로 시작해요");
  await expect(page.locator("#todayNumbers dd")).toHaveText(["기록 없음", "기록 없음", "기록 없음"]);
  await expect(page.locator('#todayMap path[data-fill="wait"]')).toHaveCount(5);
  await expect(page.locator("#todayMap .now-line")).toHaveAttribute("d", "");
});

test("removing a registered area and clearing the log ask first", async ({page, baseURL}) => {
  await open(page, baseURL);
  await page.locator("#targetsPanel > summary").click();
  await page.locator('[data-remove="0"]').click();
  await expect(page.locator("#confirmTitle")).toHaveText("'네이버 유성구'를 수집 목록에서 뺄까요?");
  await page.keyboard.press("Escape");
  expect(await sent(page, "JS_AUTO_SAVE_CONFIG")).toEqual([]);
  await page.locator('[data-remove="0"]').click();
  // The list is refreshed while the question is open: still only the named area goes.
  await page.evaluate(async () => { window.__snapshot.config.targets.reverse(); await window.load(); });
  await page.locator("#confirmOk").click();
  await expect.poll(async () => (await sent(page, "JS_AUTO_SAVE_CONFIG")).map(message => message.config.targets.length)).toEqual([9]);
  expect((await sent(page, "JS_AUTO_SAVE_CONFIG"))[0].config.targets.some(target => target.key === "naver-유성구")).toBe(false);
  await page.locator("#logsPanel > summary").click();
  await page.locator("#clear").click();
  await page.locator("#confirmCancel").click();
  expect(await sent(page, "JS_AUTO_CLEAR_LOGS")).toEqual([]);
});

test("after one area is collected again the whole day stays on the board", async ({page, baseURL}, info) => {
  const items = targets.map(target => item(target));
  Object.assign(items[8], {status: "failed", reason: "login", counts: {}});
  const again = report([item(targets[3])], {runId: "run-again", startedAt: at("25T13:10"), finishedAt: at("25T13:20")});
  await open(page, baseURL, {lease: again, day: report(items, {runId: "run-again", finishedAt: at("25T13:20"), rerun: true})});
  await expect(page.locator("#todayTitle")).toHaveText("수집은 끝났고, 1곳이 덜 됐어요");
  await expect(page.locator("#todayDetail")).toHaveText("오늘 오전 11:00부터 오후 1:20까지");
  await expect(page.locator("#todayBoard .mark-done")).toHaveCount(9);
  await expect(page.locator("#todayNumbers dd").first()).toHaveText("7,200");
  await expect(page.locator("#todayBoard p")).toContainText("다시 수집한 곳은 마지막 결과를 보여줍니다.");
  await page.screenshot({path: info.outputPath("today-again.png"), fullPage: true, animations: "disabled"});
  await page.locator("#todayRetry").click();
  await page.locator("#runConfirmed").click();
  await expect.poll(async () => (await sent(page, "JS_AUTO_RUN_SELECTED")).map(message => message.keys)).toEqual([["daangn-서구"]]);
});

test("collecting only one area by hand is not called a finished day", async ({page, baseURL}) => {
  const one = report([item(targets[3])], {startedAt: at("25T09:00"), finishedAt: at("25T09:10")});
  await open(page, baseURL, {lease: one, now: at("25T09:30")});
  await expect(page.locator("#todayTitle")).toHaveText("상가임대 10곳 중 1곳만 수집했어요");
  await expect(page.locator("#todayDetail")).toHaveText("오늘 오전 9:00부터 오전 9:10까지. 전체 수집은 오전 11:00에 시작합니다.");
  await expect(page.locator("#todayRetry")).toBeDisabled();
});