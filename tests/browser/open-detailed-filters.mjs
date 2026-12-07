export async function openDetailedFilters(page) {
  const phone = page.locator('[data-mobile-view="more"]');
  if (await phone.isVisible()) {
    await phone.click();
    await page.locator('#jsMobileMoreLayerV1 [data-mobile-action="filter"]').click();
    return;
  }
  if (!await page.evaluate(() => typeof toggleMapQuickPopoverV657 === "function")) {
    await page.addScriptTag({url: "/js/map-quick-tools-v657.js"});
  }
  const trigger = page.locator('#mapQuickPopoverMoreV249 #detailBtn');
  if (!await trigger.isVisible()) await page.locator('#mapMoreBtnV249').click();
  await trigger.click();
}
