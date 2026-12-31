import {expect, test} from '@playwright/test';
import {eachWithServer, isPhone, cards, idOf, open, showList} from './new-version-helpers.mjs';

eachWithServer();

const toMarket = async (page, name) => {
  await page.evaluate(market => { const tab = document.querySelector('[data-market-v249=' + market + ']'); if (tab && tab.offsetWidth) return tab.click(); const box = document.querySelector('.jsm-search-v1 select'); box.value = market; box.dispatchEvent(new Event('change', {bubbles: true})); }, name);
  await expect(page.locator('#list .item.listing-' + (name === 'land_sale' ? 'land-card-v4' : 'building-card-v5')).first()).toBeAttached();
};
const slide = (handle, value) => handle.evaluate((node, to) => { node.value = to; node.dispatchEvent(new Event('input', {bubbles: true})); }, String(value));
const start = async (page, info, name) => {
  if (isPhone(info)) { await page.locator('[data-mobile-view=more]').click(); await page.locator('#nv' + name + 'More').click(); await expect(page.locator('.jsm-more-sheet-v1')).toBeHidden(); }
  else await page.locator('#nvRail [data-nv=' + name.toLowerCase() + ']').click();
};
const shot = async (box, info, name) => { await box.scrollIntoViewIfNeeded(); await box.page().waitForTimeout(700); await box.screenshot({path: info.outputPath(name + '.png')}); };
const neat = async scope => expect(await scope.locator('.nv-graph:visible').evaluateAll(all => all.filter(one => one.scrollWidth > one.clientWidth + 1 || one.getBoundingClientRect().right > innerWidth + 1).map(one => one.dataset.graph))).toEqual([]);

test('inheritance: the share of each, the stairs of the rates, and the ten years of a gift', async ({page}, info) => {
  const errors = await open(page, info), dialog = page.locator('#nvEstate'), box = name => dialog.locator('[data-graph=' + name + ']');
  if (!isPhone(info)) await page.setViewportSize({width: 1612, height: 1000});
  await start(page, info, 'Estate'); await expect(box('stairs')).toBeHidden(); await expect(box('gift')).toBeHidden();
  const more = dialog.locator('[data-estate-act=more]'); while (await box('family').locator('.nv-people > div').count() < 3) await more.click();
  await expect(box('family').locator('strong')).toHaveText(['3/7', '2/7', '2/7']); await expect(box('family').locator('small')).toHaveText(['42.9%', '28.6%', '28.6%']); await shot(box('family'), info, 'family');
  await dialog.locator('[data-building=price]').first().fill('30억'); await expect(box('stairs')).toBeVisible();
  // The parts of the stairs add up to the tax that the table works out.
  const sum = await page.evaluate(() => { const core = JSEstateCalculatorV1.inherit({spouse: true, children: 2, real: 300000}); let from = 0, all = 0; [[1e4, 10], [5e4, 20], [1e5, 30], [3e5, 40], [Infinity, 50]].forEach(([to, rate]) => { all += Math.max(0, Math.min(core.base, to) - from) * rate / 100; from = to; }); return Math.abs(all - core.full); });
  expect(sum).toBeLessThan(.01); await expect(box('stairs').locator('[data-off]')).not.toHaveCount(5); await shot(box('stairs'), info, 'stairs'); await neat(dialog);
  await dialog.getByRole('button', {name: '미리 증여', exact: true}).click(); await dialog.getByRole('button', {name: '5억', exact: true}).click(); await expect(box('gift')).toBeVisible();
  await slide(box('gift').locator('input'), 7); await expect(box('gift').locator('strong')).toHaveText('증여하고 7년, 아직 상속재산에 더합니다 (3년 남음)'); await expect(box('gift').locator('[data-on]')).toHaveCount(7); await shot(box('gift'), info, 'gift');
  await slide(box('gift').locator('input'), 12); await expect(box('gift').locator('strong')).toContainText('빠집니다'); await expect(dialog.locator('[data-estate=give]')).toHaveValue(/^5억$|^50,?000$/); await neat(dialog); expect(errors).toEqual([]);
});

test('lease: the days to ask for a renewal, and the deposit against the price of the house', async ({page}, info) => {
  await page.clock.setFixedTime(new Date('2027-01-20T10:00:00+09:00'));
  const errors = await open(page, info), dialog = page.locator('#nvLease'), box = name => dialog.locator('[data-graph=' + name + ']'), press = name => dialog.getByRole('button', {name, exact: true}).click();
  await start(page, info, 'Lease'); await dialog.locator('[data-lease=deposit]').fill('20000'); await press('재계약'); await box('renew').locator('input').fill('2027-08-31');
  await expect(box('renew').locator('.nv-ends span')).toHaveText(['2027년 2월 28일부터', '2027년 7월 31일까지']); await expect(box('renew').locator('strong')).toHaveText('39일 뒤부터 말할 수 있습니다');
  await box('renew').locator('input').fill('2027-04-30'); await expect(box('renew').locator('strong')).toHaveText('지금 말할 수 있습니다. 69일 남았습니다'); await shot(box('renew'), info, 'renew');
  await press('주택'); await expect(box('renew').locator('strong')).toHaveText('지금 말할 수 있습니다. 39일 남았습니다'); await expect(box('renew').locator('.nv-ends span').last()).toHaveText('2027년 2월 28일까지');
  await box('renew').locator('input').fill('2027-02-10'); await expect(box('renew').locator('strong')).toHaveText('말할 수 있는 기간이 지났습니다'); await neat(dialog);
  await press('세입자 보호'); await expect(box('house')).toBeVisible(); await expect(box('house').locator('input[type=range]')).toBeHidden(); await box('house').locator('input').nth(0).fill('3억'); await box('house').locator('input').nth(1).fill('5000');
  await expect(box('house').locator('strong')).toHaveText('보증금이 집값 안에 있습니다'); await slide(box('house').locator('input[type=range]'), 70); await expect(box('house').locator('strong')).toHaveText('보증금 4,000만원이 집값 밖에 있습니다'); await shot(box('house'), info, 'house');
  await expect(dialog.locator('[data-lease=deposit]')).toHaveValue(/^20,?000$/); await press('상가'); await expect(box('house')).toBeHidden(); await neat(dialog); expect(errors).toEqual([]);
});

test('purchase: where the VAT falls, two ways to pay back, and drawings on the printed review', async ({page}, info) => {
  const errors = await open(page, info); if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 950});
  await toMarket(page, 'building_sale'); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first()));
  const panel = page.locator('#nvPurchase'), box = name => panel.locator('[data-graph=' + name + ']'), field = name => panel.locator('[data-buy="' + name + '"]');
  if (isPhone(info)) await page.locator('#unifiedDetailDrawerV8 .nv-buy-open').click(); await expect(panel).toBeVisible();
  await field('price').fill('100000'); await field('deposit').fill('5000'); await field('rent').fill('450'); await field('loan').fill('50000'); await field('rate').fill('4.8');
  await expect(box('repay').locator('strong')).toHaveText('한 달에 200만원'); await box('repay').getByRole('button', {name: '원금도 같이'}).click(); await expect(box('repay').locator('strong')).toHaveText('한 달에 324만원'); await expect(box('repay').locator('.nv-owed b').last()).toHaveText('없음'); await shot(box('repay'), info, 'repay');
  await expect(field('rate')).toHaveValue('4.8'); await panel.locator('[data-buy-act=vatOpen]').click(); await field('vatBuilding').fill('30000'); await expect(box('vat').locator('em')).toHaveText(['부가세 없음', '여기에만 10%']); await shot(box('vat'), info, 'vat');
  await panel.locator('[data-buy-act=vatWay][data-value=take]').click(); await expect(box('vat').locator('em')).toHaveText(['부가세 없음', '부가세 없음']); await neat(panel);
  if (isPhone(info)) await page.keyboard.press('Escape'); await page.locator('#unifiedDetailDrawerV8 [data-sale-action=report]').click();
  const sheet = page.locator('.sale-single-report-dialog-v8');
  await sheet.locator('[data-nv-report-graph]').check(); await expect(sheet.locator('.nv-paper-graph h4')).toHaveCount(2); await shot(sheet.locator('.nv-paper-graph'), info, 'report'); await sheet.locator('[data-nv-report-graph]').uncheck(); await expect(sheet.locator('.nv-paper-graph')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a new building: one floor at a time, and the land with the cost of building', async ({page}, info) => {
  const errors = await open(page, info); if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 900});
  await toMarket(page, 'land_sale'); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first()));
  const drawer = page.locator('#unifiedDetailDrawerV8'); await expect(drawer.locator('.nv-land-facts')).toBeVisible(); if (isPhone(info)) await drawer.locator('[data-nv-capacity]').click();
  const out = page.locator('.bc-dialog [data-result]'), tower = out.locator('[data-graph=tower]'), cost = out.locator('[data-graph=cost]'); await expect(tower).toHaveCount(1);
  await tower.locator('.nv-floor').nth(1).dispatchEvent('click'); await expect(tower.locator('p')).toContainText(/^2층은 [\d.]+평입니다/); await expect(tower.locator('[data-out]')).toHaveCount(1); await shot(tower, info, 'floor');
  await expect(cost).toBeVisible(); await expect(cost.locator('small')).toContainText('설계비'); await expect(cost.locator('p').last()).toContainText('한국부동산원 2025년');
  const [land, area, per] = [0, 1, 2].map(at => cost.locator('.nv-ask input').nth(at)); expect(['635', '688', '679']).toContain(await per.inputValue()); await land.fill('8억'); await area.fill('200'); await per.fill('700');
  await expect(cost.locator('strong')).toHaveText('모두 22억원'); await expect(cost.locator('.nv-keys span')).toHaveText(['땅값 8억원', '공사비 14억원']); await shot(cost, info, 'cost'); await neat(out); expect(errors).toEqual([]);
});
