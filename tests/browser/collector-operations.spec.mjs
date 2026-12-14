import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";

const screenScript = fileURLToPath(new URL("../../js/operations-collection-v8.js", import.meta.url));
const screenStyle = fileURLToPath(new URL("../../css/operations-collection-v8.css", import.meta.url));

test.beforeEach(async ({page}) => {
  await page.goto("/__fixture/health");
  await page.clock.setFixedTime(new Date("2026-12-10T00:00:00Z"));
  await page.setContent('<div id="operationsCenter" class="open"><div id="operationsCenterMessage"></div>' +
    '<div id="operationsCollectionsPanel" hidden></div><div id="operationsReviewsPanel" hidden></div></div>');
  await page.evaluate(() => {
    const now = Date.parse("2026-12-09T15:00:00Z"); // Dec 10, midnight in Seoul
    window.addressHoldRequests = [];
    window.JSDataAccessV6 = {read(action, filters) {
      if (action === "collectionStatus") {
        return Promise.resolve({addressHoldsAvailable: true, automation: {runs: [{
          startedAt: now, reportedAt: new Date(now + 10 * 60000).toISOString(),
          finishedAt: now + 11 * 60000, active: false, stale: true, reconciled: true,
          items: [{source: "naver", district: "서구", tradeType: "lease", status: "completed", serverConfirmed: true}]
        }]}, daySummary: {policy: filters.tradeType || "모든 거래"},
        recent: [{source: "공실박스", addressDeferred: 1, failed: 0, requiredFieldRejected: 0,
          diagnostics: [{stage: "주소 보류", sourceId: "4050", message: "정확한 지번주소 없음"}]}]});
      }
      if (action !== "collectorAddressHolds") return Promise.resolve({});
      window.addressHoldRequests.push(filters);
      const linked = filters.group === "linked";
      return Promise.resolve({group: filters.group, tradeType: filters.tradeType, offset: filters.offset, limit: 20, counts: {unlinked: 246, linked: 28},
        rows: [{sourceId: linked ? "2002" : "1001", tradeType: filters.tradeType || "lease",
          firstAt: new Date(now - 86400000).toISOString(), lastAt: new Date(now).toISOString(), occurrences: 2}]});
    }};
    window.addEventListener("message", event => {
      if (event.data?.type === "JS_AUTO_COLLECTOR_STATE_REQUEST") {
        window.postMessage({type: "JS_AUTO_COLLECTOR_STATE_RESULT", requestId: event.data.requestId, ok: false}, "*");
      }
    });
  });
  await page.addStyleTag({path: screenStyle});
  await page.addScriptTag({path: screenScript});
  await page.evaluate(() => window.switchOperationsTab("collections"));
  await expect(page.locator(".collection-day-summary")).toContainText("모든 거래");
});

test("collection operations show server completion and separate both address-hold lists", async ({page}) => {
  await expect(page.getByText("실행 종료 · 서버 기록 확인")).toBeVisible();
  await page.getByText("출처·구별 실행 결과").click();
  await expect(page.getByText("네이버 서구 임대 · 완료 (서버 확인)")).toBeVisible();
  expect(await page.evaluate(() => window.addressHoldRequests)).toEqual([]);

  await page.getByRole("button", {name: "보류 내역 보기"}).click();
  const holds = page.locator("#operationsAddressHolds");
  await expect(holds.getByRole("cell", {name: "1001"})).toBeVisible();
  await expect(holds.getByRole("button", {name: "미등록 246건"})).toHaveAttribute("aria-pressed", "true");
  await holds.getByRole("button", {name: "기존 매물 연결 28건"}).click();
  await expect(holds.getByRole("cell", {name: "2002"})).toBeVisible();
  await expect(holds.getByRole("cell", {name: "1001"})).toHaveCount(0);
  await expect(holds.getByRole("button", {name: "기존 매물 연결 28건"})).toHaveAttribute("aria-pressed", "true");
});

test("the selected date never borrows another day's completion and recent holds keep their reasons", async ({page}) => {
  const server = page.locator("article").filter({hasText: "서버에 저장된 전체 실행"});
  await expect(server).toContainText("실행 종료 · 서버 기록 확인");
  await page.evaluate(() => window.setCollectionReportFilter("date", "2026-12-09"));
  await expect(server).toContainText("2026-12-09");
  await expect(server).not.toContainText("정상 1");
  await page.evaluate(() => window.setCollectionReportFilter("date", "2026-12-10"));
  await page.getByText("보류·제외·실패 사유 보기").click();
  await expect(page.getByText("주소 보류 · 매물번호 4050 · 정확한 지번주소 없음")).toBeVisible();
});

test("rapid trade changes keep the latest summary and holds even after stale success or failure", async ({page}) => {
  await page.evaluate(() => window.loadCollectorAddressHolds("unlinked", 0));
  await page.evaluate(() => {
    const read = window.JSDataAccessV6.read;
    window.late = [];
    window.JSDataAccessV6.read = (action, filters) => {
      if (filters?.tradeType !== "lease") return read(action, filters);
      return new Promise((resolve, reject) => window.late.push((fail) => {
        if (fail) reject(new Error("이전 임대 오류"));
        else resolve(read(action, filters));
      }));
    };
  });
  const summary = page.locator(".collection-day-summary");
  for (const fail of [false, true]) {
    await page.evaluate(() => { window.pendingLease = window.setCollectionReportFilter("trade", "lease"); });
    await expect(summary).not.toContainText(/모든 거래|sale/);
    await page.evaluate(() => window.setCollectionReportFilter("trade", "sale"));
    await page.evaluate(async (fail) => {
      window.late.splice(0).forEach(complete => complete(fail));
      await window.pendingLease;
    }, fail);
    await expect(summary).toContainText("sale");
    await expect(page.locator("#operationsAddressHolds").getByRole("cell", {name: "매매"})).toBeVisible();
    await expect(page.locator("#operationsCenterMessage")).not.toContainText("이전 임대 오류");
  }
});

test("refresh only reloads opened holds and preserves their current group and offset", async ({page}) => {
  await page.evaluate(() => window.refreshCollectionStatus());
  expect(await page.evaluate(() => window.addressHoldRequests)).toEqual([]);
  await page.evaluate(() => window.loadCollectorAddressHolds("linked", 20));
  await page.evaluate(() => window.refreshCollectionStatus());
  expect(await page.evaluate(() => window.addressHoldRequests)).toEqual([
    {group: "linked", offset: 20, tradeType: ""}, {group: "linked", offset: 20, tradeType: ""}
  ]);
  await page.evaluate(() => window.setCollectionReportFilter("trade", "sale"));
  expect(await page.evaluate(() => window.addressHoldRequests.at(-1))).toEqual({group: "linked", offset: 0, tradeType: "sale"});
});
