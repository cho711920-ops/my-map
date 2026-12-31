import {readFile} from "node:fs/promises";
import {test, expect} from "@playwright/test";

const hosts = {
  naver: "fin.land.naver.com",
  daangn: "realty.daangn.com",
  gongsil: "www.gongsilbox.com"
};
const automation = await readFile(new URL("../../edge-automation/extension/content.js", import.meta.url), "utf8");
const snapshot = automation.slice(automation.indexOf("function stableProgressText"), automation.indexOf("function reportTargetHeartbeat"));

for (const [provider, host] of Object.entries(hosts)) {
  test(`${provider}: dock stays visible and keeps automation progress when folded`, async ({page, context}) => {
    const url = `https://${host}/__collector_dock_fixture`;
    await context.route("**/*", route => route.request().url() === url
      ? route.fulfill({contentType: "text/html", body: "<!doctype html><meta name=viewport content='width=device-width'><body>검수용 지도</body>"})
      : route.abort());
    await page.goto(url);
    const source = await readFile(new URL(`../../js/${provider}-collector.js`, import.meta.url), "utf8");
    // Drive Gongsil's real dashboard reducer in the isolated fixture.
    const fixture = provider === "gongsil"
      ? source.replace("    getCapture: function () {", "    updateFixtureDashboard: updateDashboard,\n    getCapture: function () {")
      : source;
    await page.addScriptTag({content: fixture});
    await page.addScriptTag({content: snapshot});

    const panel = page.locator(`#js-${provider}-collector-panel`);
    const fold = panel.getByRole("button", {name: "접기", exact: true});
    await expect(fold).toBeVisible();
    const box = await panel.boundingBox();
    const viewport = page.viewportSize();
    // Large enough to read, whole on the screen, and in the middle of it.
    expect(await panel.evaluate(node => Math.min(...[...node.querySelectorAll("*")].filter(one => one.getClientRects().length && [...one.childNodes].some(text => text.nodeType === 3 && text.data.trim())).map(one => parseFloat(getComputedStyle(one).fontSize))))).toBeGreaterThanOrEqual(16);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    if (viewport.width > 560) {
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(3); expect(box.y).toBeGreaterThan(viewport.height / 5);
      // Dragged by its head it stays there, keeps the place, and the drag does not fold it.
      const body = panel.locator("[data-role=dock-body]");
      await page.mouse.move(box.x + 150, box.y + 25); await page.mouse.down(); await page.mouse.move(box.x + 110, box.y + 5, {steps: 5}); await page.mouse.move(400, 120, {steps: 5}); await page.mouse.up();
      const placed = await panel.boundingBox(); expect([Math.round(placed.x), Math.round(placed.y)]).toEqual([250, 95]); await expect(body).toBeVisible();
      expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), `js-${provider}-collector-panel-place`)).toEqual({left: 250, top: 95});
    }
    for (const role of ["status", "detail", "percent", "progress-bar"]) {
      await expect(panel.locator(`[data-role=${role}]`)).toHaveCount(1);
    }
    for (const key of ["merged", "detailedDuplicates", "skippedUnchanged"]) {
      await expect(panel.locator(`[data-metric=${key}]`)).toBeHidden();
    }

    await panel.evaluate(node => {
      node.querySelector("[data-role=status]").textContent = "상세 확인 중";
      node.querySelector("[data-role=percent]").textContent = "40%";
      node.querySelector("[data-role=progress-bar]").style.width = "40%";
      node.querySelector("[data-metric=found]").textContent = "10";
      node.querySelector("[data-metric=processed]").textContent = "4";
      node.querySelector("[data-metric=skippedUnchanged]").textContent = "2";
      node.querySelector("[data-action=stop]").disabled = false;
    });
    await expect(panel.getByRole("button", {name: "안전중단", exact: true})).toBeVisible();
    const before = await page.evaluate(() => globalThis.collectorProgressSnapshot());
    await fold.click();
    await expect(panel.getByRole("button", {name: "펼치기", exact: true})).toBeVisible();
    expect((await panel.boundingBox()).width).toBeLessThan(box.width);
    await expect(panel.locator("[data-role=dock-summary]")).toContainText("4 / 10건");
    await expect(panel.getByRole("button", {name: "안전중단", exact: true})).toBeHidden();
    expect(await page.evaluate(() => globalThis.collectorProgressSnapshot())).toEqual(before);

    await panel.evaluate(node => {
      node.querySelector("[data-metric=processed]").textContent = "5";
    });
    await expect(panel.locator("[data-role=dock-summary]")).toContainText("5 / 10건");
    expect((await page.evaluate(() => globalThis.collectorProgressSnapshot())).stage.processed).toBe(5);
    await panel.locator("[data-role=dock-summary]").click();
    await expect(panel.getByRole("button", {name: "안전중단", exact: true})).toBeVisible();

    await panel.evaluate(node => {
      node.querySelector("[data-role=percent]").textContent = "100%";
      node.querySelector("[data-role=progress-bar]").style.width = "100%";
      node.querySelector("[data-metric=found]").textContent = "48";
      node.querySelector("[data-metric=processed]").textContent = "48";
      node.querySelector("[data-role=status]").textContent = "수집 완료";
      node.querySelector("[data-role=detail]").textContent = "JS매물 반영 결과 확인 중";
    });
    await expect(panel.locator("[data-role=dock-title]")).toHaveText("저장 결과 확인 중");
    await expect(panel.locator("[data-role=dock-count]")).not.toContainText("건 저장");

    if (provider === "gongsil") {
      await panel.evaluate(node => {
        node.querySelector("[data-action=stop]").disabled = true;
        node.querySelector("[data-role=status]").textContent = "수집 완료 · 제외/실패 2건";
        node.querySelector("[data-role=detail]").textContent = "연락처 보류 3개 · 매물은 정상 저장됨";
        globalThis.__JS_GONGSIL_COLLECTOR__.updateFixtureDashboard({
          created: 21, merged: 20, updated: 5, conditionUpdated: 3, refreshed: 2, addressMissing: 2, contactDeferred: 3
        });
      });
      await expect(panel.locator("[data-role=dock-count]")).toHaveText("46건 저장");
      await expect(panel.locator("[data-metric=addressMissing]")).toBeVisible();
      await expect(panel.locator("[data-metric=contactDeferred]")).toBeVisible();
      await expect(panel.locator("[data-metric=merged]")).toBeHidden();
      await expect(panel.locator("[data-role=dock-note]")).toHaveText("연락처가 보류된 매물은 저장했습니다.");
    } else {
      await panel.evaluate(node => {
        node.querySelector("[data-action=stop]").disabled = true;
        node.querySelector("[data-role=detail]").textContent = "";
        node.querySelector("[data-metric=created]").textContent = "21";
        node.querySelector("[data-metric=merged]").textContent = "20";
        node.querySelector("[data-metric=updated]").textContent = "5";
      });
      await expect(panel.locator("[data-role=dock-count]")).toHaveText(provider === "naver" ? "신규 21건" : "46건 저장");
    }
    await panel.locator("[data-action=stop]").evaluate(button => { button.disabled = true; });
    await panel.getByText("자동수집 설정", {exact: true}).click();
    await expect(panel.locator("[data-action=auto-register]")).toBeVisible();
  });
}
