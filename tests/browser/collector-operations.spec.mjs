import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";

const screenScript = fileURLToPath(new URL("../../js/operations-collection-v8.js", import.meta.url));
const screenStyle = fileURLToPath(new URL("../../css/operations-collection-v8.css", import.meta.url));

test("collection operations show server completion and separate both address-hold lists", async ({page}) => {
  await page.goto("/__fixture/health");
  await page.setContent('<div id="operationsCenter" class="open"><div id="operationsCenterMessage"></div>' +
    '<div id="operationsCollectionsPanel" hidden></div><div id="operationsReviewsPanel" hidden></div></div>');
  await page.evaluate(() => {
    const now = Date.now();
    window.addressHoldRequests = [];
    window.JSDataAccessV6 = {read(action, filters) {
      if (action === "collectionStatus") {
        return Promise.resolve({addressHoldsAvailable: true, automation: {runs: [{
          startedAt: now - 30 * 60000, reportedAt: new Date(now - 20 * 60000).toISOString(),
          finishedAt: now - 19 * 60000, active: false, stale: true, reconciled: true,
          items: [{source: "naver", district: "서구", tradeType: "lease", status: "completed", serverConfirmed: true}]
        }]}});
      }
      if (action !== "collectorAddressHolds") return Promise.resolve({});
      window.addressHoldRequests.push(filters);
      const linked = filters.group === "linked";
      return Promise.resolve({group: filters.group, offset: 0, limit: 40, counts: {unlinked: 246, linked: 28},
        rows: [{sourceId: linked ? "2002" : "1001", tradeType: "lease",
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
