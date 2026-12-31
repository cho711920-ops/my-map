import {expect, test} from '@playwright/test';
import {server, eachWithServer, isPhone, cards, idOf, open, showList} from './new-version-helpers.mjs';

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
const shot = (page, info, name) => page.waitForTimeout(900).then(() => page.screenshot({path: info.outputPath(name + '.png')}));
// Nothing is wider than its place, and no drawing leaves its box.
const neat = async scope => expect(await scope.locator('.nv-graph:visible').evaluateAll(all => all.filter(one => one.scrollWidth > one.clientWidth + 1 || one.getBoundingClientRect().right > innerWidth + 1).map(one => one.dataset.graph))).toEqual([]);

test('inheritance: another price is a question only, and the ways stand side by side', async ({page}, info) => {
  const errors = await open(page, info), dialog = page.locator('#nvEstate'), box = name => dialog.locator('[data-graph=' + name + ']'), told = name => dialog.locator(`[data-estate-out=${name}]`);
  if (!isPhone(info)) await page.setViewportSize({width: 1612, height: 1000});
  await start(page, info, 'Estate'); await expect(dialog).toBeVisible(); await expect(box('price')).toBeHidden(); await expect(box('pay')).toBeHidden();
  await dialog.locator('[data-building=price]').first().fill('30억'); const tax = await told('tax').textContent();
  await expect(box('price').locator('svg circle')).toHaveCount(1); await expect(box('pay').locator('.nv-bars i')).toHaveCount(11);
  await box('price').scrollIntoViewIfNeeded(); await shot(page, info, 'estate-price');
  await slide(box('price').locator('input'), 130); await expect(box('price').locator('p')).toHaveText(/^시세가 39억원이면 상속세 .+ 더\)$/);
  await expect(told('tax')).toHaveText(tax); await expect(dialog.locator('[data-building=price]').first()).toHaveValue(/^30억$|^300,000$/);
  await box('pay').scrollIntoViewIfNeeded(); await shot(page, info, 'estate-pay'); await neat(dialog);
  // The bars say the same totals as the table.
  await dialog.getByRole('button', {name: '미리 증여', exact: true}).click(); await expect(box('giftWays')).toBeHidden(); await dialog.getByRole('button', {name: '5억', exact: true}).click(); await expect(box('giftWays').locator('.nv-ways > p')).toHaveCount(3); await expect(box('giftWays').locator('[data-best]')).toHaveCount(1);
  await box('giftWays').scrollIntoViewIfNeeded(); await shot(page, info, 'estate-gift'); await neat(dialog); expect(errors).toEqual([]);
});

test('lease: the handle fills the new deposit, 5% has its mark, and ten years are counted', async ({page}, info) => {
  const errors = await open(page, info), dialog = page.locator('#nvLease'), box = name => dialog.locator('[data-graph=' + name + ']'), put = (name, value) => dialog.locator(`[data-lease=${name}]`).fill(value), press = name => dialog.getByRole('button', {name, exact: true}).click();
  await start(page, info, 'Lease'); await expect(dialog).toBeVisible(); await expect(box('swap')).toBeHidden();
  await put('deposit', '3000'); await put('rent', '150'); await expect(box('swap')).toBeVisible();
  await slide(box('swap').locator('input'), 9000); await expect(dialog.locator('[data-lease=nextDeposit]')).toHaveValue(/^9,?000$/); await expect(dialog.locator('[data-lease=nextRent]')).toHaveValue('90'); await expect(dialog.locator('[data-lease=deposit]')).toHaveValue(/^3,?000$/);
  await box('swap').scrollIntoViewIfNeeded(); await shot(page, info, 'lease-swap'); await neat(dialog);
  await press('재계약'); await expect(box('raise')).not.toHaveAttribute('data-over'); await put('percent', '7'); await expect(box('raise')).toHaveAttribute('data-over', ''); await box('raise').scrollIntoViewIfNeeded(); await shot(page, info, 'lease-raise');
  await press('세입자 보호'); await slide(box('years').locator('input'), 6); await expect(box('years').locator('p')).toContainText('4년 더'); await expect(box('years').locator('[data-gone]')).toHaveCount(6); await box('years').scrollIntoViewIfNeeded(); await shot(page, info, 'lease-years'); await neat(dialog);
  if (isPhone(info)) {
    // The answer below the fold keeps its line at the bottom of the window.
    await press('전세·월세 바꾸기'); const jump = dialog.locator('.nv-lease-jump'); await page.setViewportSize({width: 390, height: 430}); await dialog.locator('.nv-lease-body').evaluate(node => { node.scrollTop = 0; });
    await expect(jump).toBeVisible(); await expect(jump.locator('b')).toHaveText('보증금 9,000만원 / 월세 90만원'); await jump.click(); await expect(dialog.locator('[data-lease-out=swap]')).toBeInViewport(); await expect(jump).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('purchase: what is missing leads to its field, and the rate handle keeps what was typed', async ({page}, info) => {
  const errors = await open(page, info); if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 950});
  await toMarket(page, 'building_sale'); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first()));
  if (isPhone(info)) await page.locator('#unifiedDetailDrawerV8 .nv-buy-open').click();
  const panel = page.locator('#nvPurchase'), field = name => panel.locator('[data-buy=' + name + ']'), box = name => panel.locator('[data-graph=' + name + ']'), answer = panel.locator('[data-buy-out=yield]'); await expect(panel).toBeVisible();
  await field('rent').fill(''); await field('price').fill('10억'); await expect(answer).toHaveAttribute('data-nv-ask', 'rent'); await expect(answer).toHaveAttribute('role', 'button'); await answer.click(); await expect(field('rent')).toBeFocused(); await expect(field('rent').locator('..')).toHaveAttribute('data-nv-lit', ''); await shot(page, info, 'buy-ask');
  await field('deposit').fill('1억'); await field('rent').fill('500'); await field('rate').fill('4.5'); await panel.locator('[data-share="50"]').click(); await field('funds').fill('3억');
  await expect(answer).not.toHaveAttribute('role'); await expect(answer).toHaveText(/%$/); const rate = await answer.textContent();
  await expect(panel.locator('[data-share="50"]')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(box('funds')).toHaveAttribute('data-short', ''); await box('funds').scrollIntoViewIfNeeded(); await shot(page, info, 'buy-funds');
  await slide(box('rate').locator('input'), 7); await expect(box('rate').locator('p')).toContainText('금리가 7%면 수익률'); await expect(answer).toHaveText(rate); await expect(field('rate')).toHaveValue('4.5'); await box('rate').scrollIntoViewIfNeeded(); await shot(page, info, 'buy-rate');
  await expect(box('flow').locator('.nv-ways > p')).toHaveCount(4); await box('flow').scrollIntoViewIfNeeded(); await shot(page, info, 'buy-flow'); await neat(panel);
  await field('loan').fill('이억'); await expect(field('loan').locator('..')).toHaveAttribute('data-wrong', ''); await expect(panel.locator('[data-buy-note=loan]')).toContainText('다시 적어 주세요'); await field('loan').scrollIntoViewIfNeeded(); await shot(page, info, 'buy-wrong'); expect(errors).toEqual([]);
});

test('a new building stands floor by floor on its land, as many as the calculation says', async ({page}, info) => {
  const errors = await open(page, info); if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 900});
  await toMarket(page, 'land_sale'); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first()));
  const drawer = page.locator('#unifiedDetailDrawerV8'); await expect(drawer.locator('.nv-land-facts')).toBeVisible(); if (isPhone(info)) await drawer.locator('[data-nv-capacity]').click();
  const out = page.locator('.bc-dialog [data-result]'), tower = out.locator('[data-graph=tower]'); await expect(page.locator('.bc-status')).toContainText('불러왔습니다'); await expect(tower).toHaveCount(1);
  await expect(tower.locator('.nv-floor')).toHaveCount(parseInt(await out.locator('.bc-top strong').textContent(), 10));
  const part = out.locator('[data-graph=parcel]'); await expect(part).toHaveCount(1); await expect(part.locator('b')).toHaveCount(2); await part.scrollIntoViewIfNeeded(); await shot(page, info, 'capacity-top'); await tower.scrollIntoViewIfNeeded(); await shot(page, info, 'capacity'); await neat(out); expect(errors).toEqual([]);
});

test('a building shows how much of its land it covers and what was asked over time', async ({page}, info) => {
  const errors = await open(page, info); await toMarket(page, 'building_sale'); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first()));
  const drawer = page.locator('#unifiedDetailDrawerV8'), plot = drawer.locator('[data-graph=plot]'); await expect(plot).toHaveCount(1); await plot.scrollIntoViewIfNeeded(); await shot(page, info, 'plot');
  await drawer.locator('.building-areas-v183').getByRole('button', {name: '㎡'}).click(); await expect(plot).toContainText('㎡'); await drawer.locator('.building-areas-v183').getByRole('button', {name: '평', exact: true}).click();
  await drawer.locator('.nv-know').getByRole('button', {name: '매매가 기록', exact: true}).click(); await expect(drawer.locator('.sale-asking-history-v9 [data-history-status]')).toHaveAttribute('data-word', /^모아 둔 기록/);
  // One day and one price make no line; several do, with the last one last.
  await drawer.locator('[data-history-entries]').evaluate(list => { list.innerHTML = [['2026. 11. 2.', '11억 5,000만원 → 11억원'], ['2026. 9. 14.', '12억원 → 11억 5,000만원'], ['2026. 6. 3.', '12억원']].map(one => '<li><span>' + one[0] + '</span><strong>' + one[1] + '</strong><small>가격 변경</small></li>').join(''); });
  const past = drawer.locator('[data-graph=past]'); await expect(past.locator('circle')).toHaveCount(3); expect(await past.locator('.nv-spot').allTextContents()).toEqual(['12억', '11.5억', '11억']); await past.scrollIntoViewIfNeeded(); await shot(page, info, 'past'); await neat(drawer);
  await drawer.locator('[data-history-entries]').evaluate(list => { list.innerHTML = '<li><span>2026. 6. 3.</span><strong>12억원</strong><small>가격 변경</small></li>'; }); await expect(past).toHaveCount(0); expect(errors).toEqual([]);
});

test('the register ticks only what is finished, and draws each floor by its use', async ({page}, info) => {
  const errors = await open(page, info); let free, more; const first = new Promise(done => { free = done; }), rest = new Promise(done => { more = done; });
  await page.route(/action=buildingRegister/, async route => { await (new URL(route.request().url()).searchParams.get('mode') === 'full' ? rest : first); return route.fallback(); });
  await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first())); await page.locator('#unifiedDetailDrawerV8').getByRole('button', {name: '대장', exact: true}).click();
  const body = page.locator('#buildingRegisterModalV640 .building-register-body'), steps = body.locator('.nv-steps'); await expect(steps.locator('[data-done]')).toHaveCount(1); await expect(steps.locator('[data-on]')).toHaveText('건축물대장 찾기'); await shot(page, info, 'register-steps');
  free(); await expect(steps.locator('[data-done]')).toHaveCount(2); await expect(body.locator('[data-graph=floors] .nv-stack > p').first()).toBeVisible();
  more(); await expect(page.locator('#buildingRegisterRefreshV640')).toBeEnabled(); await expect(steps).toHaveCount(0); await expect(body.locator('[data-graph=floors] .nv-limits > p').first()).toBeVisible(); await shot(page, info, 'register'); await neat(body); expect(errors).toEqual([]);
});

test('editing marks what was changed with its old value, and only that', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); const modal = page.locator('#propertyEditModalV630'), rent = modal.locator('#peRentV630'), save = modal.locator('#propertyEditSaveBtnV630'), marked = modal.locator('[data-nv-was]'); await expect(rent).toBeVisible();
  const old = await rent.inputValue(); await rent.fill('77'); await modal.locator('#peMemoV630').fill('열쇠는 관리실'); await expect(marked).toHaveCount(2); await expect(marked.first()).toHaveAttribute('data-nv-was', old ? '전 ' + old : '전에는 빈칸'); await expect(save).toHaveAttribute('data-nv-word', '고친 2곳 저장'); await expect(save).toHaveText('저장'); await shot(page, info, 'edit');
  await rent.fill(old); await expect(marked).toHaveCount(1); await expect(save).toHaveAttribute('data-nv-word', '고친 1곳 저장');
  await page.evaluate(() => { document.getElementById('propertyEditModalV630').classList.remove('open'); }); await expect(marked).toHaveCount(0); expect(errors).toEqual([]);
});

test('the operations center shows the shape of what is coming and one bar of the whole', async ({page}, info) => {
  const errors = await open(page, info); await page.waitForFunction(() => window.openOperationsCenter); await page.evaluate(() => openOperationsCenter('dashboard')); await expect(page.locator('.operations-stat-card')).toHaveCount(6);
  await shot(page, info, 'operations'); await expect(page.locator('.nv-bones')).toHaveCount(0);
  await page.evaluate(() => { const said = document.getElementById('operationsCenterMessage'); document.getElementById('operationsDashboardPanel').replaceChildren(); said.classList.add('loading'); said.textContent = '운영자료를 불러오는 중입니다…'; });
  await expect(page.locator('.nv-bones')).toHaveCount(1); await expect(page.locator('#operationsCenterMessage')).toHaveText('운영자료를 불러오는 중입니다…'); await shot(page, info, 'bones');
  await page.evaluate(() => document.getElementById('operationsCenterMessage').classList.remove('loading')); await expect(page.locator('.nv-bones')).toHaveCount(0);
  // A narrow window of a computer keeps the words of the tabs.
  if (!isPhone(info)) { await page.setViewportSize({width: 700, height: 800}); await page.reload(); await page.waitForFunction(() => window.openOperationsCenter && window.JSUnifiedListingsV8); await page.evaluate(() => openOperationsCenter('dashboard')); const tabs = page.locator('.operations-center-tabs button:visible'); await expect(tabs.first()).toBeVisible(); expect(await tabs.evaluateAll(all => [all.length, new Set(all.map(one => Math.round(one.getBoundingClientRect().top))).size, all.at(-1).getBoundingClientRect().right <= innerWidth])).toEqual([5, 1, true]); expect(await tabs.evaluateAll(all => all.filter(one => parseFloat(getComputedStyle(one).fontSize) < 13 && parseFloat(getComputedStyle(one, '::after').fontSize) < 13).length)).toBe(0); expect(await tabs.evaluateAll(all => all.filter(one => one.classList.contains('active')).length)).toBe(1); await shot(page, info, 'operations-narrow'); }
  expect(errors).toEqual([]);
});

test('the menu of a phone is pulled down to close, and a short pull lets it stay', async ({page}, info) => {
  test.skip(!isPhone(info), 'the menu belongs to a phone'); const errors = await open(page, info); await page.locator('[data-mobile-view=more]').click(); const sheet = page.locator('.jsm-more-sheet-v1'); await expect(sheet).toBeInViewport(); await shot(page, info, 'more');
  const pull = async far => { const at = await sheet.locator('.jsm-sheet-handle-v1').boundingBox(), x = at.x + at.width / 2, y = at.y + at.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + far / 2); await page.mouse.move(x, y + far); await page.mouse.up(); };
  await pull(40); await page.waitForTimeout(400); await expect(page.locator('#jsMobileMoreLayerV1')).toHaveClass(/open/); await pull(160); await expect(page.locator('#jsMobileMoreLayerV1')).not.toHaveClass(/open/); expect(errors).toEqual([]);
});

test('whoever asked for less motion gets the same numbers at rest', async ({page}, info) => {
  await page.emulateMedia({reducedMotion: 'reduce'}); const errors = await open(page, info), dialog = page.locator('#nvEstate'); await start(page, info, 'Estate'); await dialog.locator('[data-building=price]').first().fill('30억'); await expect(dialog.locator('[data-graph=price]')).toBeVisible();
  expect(await dialog.evaluate(node => [node.querySelectorAll('[data-count]').length, node.getAnimations({subtree: true}).filter(one => /^nv-/.test(one.animationName)).length])).toEqual([0, 0]); expect(errors).toEqual([]);
});

test('on a computer the button of the street leaves its zoom free, and the wheel still scrolls the detail', async ({page}, info) => {
  test.skip(isPhone(info), 'a finger keeps the whole picture as one button'); for (const item of server.listings) if (item.tradeType === 'lease') item.photos = 0; const errors = await open(page, info);
  await page.evaluate(() => { const maps = kakao.maps, listen = maps.event.addListener; window.__wheel = 0; maps.RoadviewClient = function() { this.getNearestPanoId = (at, radius, done) => setTimeout(() => done(7), 0); }; maps.Roadview = function(box) { box.addEventListener('wheel', event => { window.__wheel += 1; event.preventDefault(); }, {passive: false}); Object.assign(this, {setPanoId(pano, at) { this.at = at; setTimeout(() => this.started?.(), 0); }, getPosition() { return this.at; }, setViewpoint() {}, relayout() {}}); }; maps.event.addListener = function(target, name, act) { if (target instanceof maps.Roadview) { if (name === 'init') target.started = act; return; } return listen.apply(this, arguments); }; });
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first())); const street = page.locator('#unifiedDetailDrawerV8 .nv-street'), button = street.getByRole('button', {name: '로드뷰 크게 보기'}); await expect(button).toBeVisible(); await shot(page, info, 'street');
  const [all, small] = [await street.boundingBox(), await button.boundingBox()]; expect(small.width).toBeLessThan(all.width / 2); expect(small.x - all.x).toBeLessThan(20);
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.nv-street-view'), [all.x + all.width - 24, all.y + all.height / 2])).toBe(true);
  const top = () => street.evaluate(node => node.getBoundingClientRect().top), before = await top(); await page.mouse.move(all.x + all.width / 2, all.y + all.height / 2); await page.mouse.wheel(0, 120); await expect.poll(top).toBeLessThan(before); expect(await page.evaluate(() => window.__wheel)).toBe(0); expect(errors).toEqual([]);
});

test('joined listings gather in the one that stays, and nothing is left on the screen', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /consolidateExistingMasters/.test(request.postData() || '')) sent.push(1); });
  const errors = await open(page, info); await page.evaluate(() => [...document.querySelectorAll('#list .item .action-select-check')].slice(0, 3).forEach(one => one.click())); await page.locator('#mergeSelectedListingsBtnV99').evaluate(one => one.click());
  await page.evaluate(() => { window.__gather = 0; new MutationObserver(seen => { for (const one of seen) for (const node of one.addedNodes) if (node.className === 'nv-gather') window.__gather = node.childElementCount; }).observe(document.body, {childList: true}); });
  await page.getByRole('button', {name: '이 매물로 합치기'}).click(); await expect.poll(() => page.evaluate(() => window.__gather)).toBe(3); await expect.poll(() => sent.length).toBe(1); await expect(page.locator('.nv-gather')).toHaveCount(0); expect(errors).toEqual([]);
});

test('a saved review shows its tick only after the account answered, and a sale marks its changed fields', async ({page}, info) => {
  const errors = await open(page, info); if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 950}); await toMarket(page, 'building_sale'); await showList(page, info);
  await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); const dialog = page.locator('dialog.sale-property-edit-v1'), save = dialog.locator('[data-sale-edit-save]'); await dialog.locator('[data-sale-edit=monthlyIncome]').fill('12'); await expect(dialog.locator('[data-nv-was]')).toHaveCount(1); await expect(save).toHaveAttribute('data-nv-word', '고친 1곳 저장'); await shot(page, info, 'sale-edit'); await dialog.locator('[data-sale-edit-cancel]').click(); await page.locator('.nv-unsaved').getByRole('button', {name: '저장 안 하고 닫기'}).click();
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first())); if (isPhone(info)) await page.locator('#unifiedDetailDrawerV8 .nv-buy-open').click();
  const panel = page.locator('#nvPurchase'), button = panel.locator('[data-buy-act=save]'); await panel.locator('[data-buy=rent]').fill('321'); await expect(button).not.toHaveAttribute('data-nv-done'); await button.click(); await expect(button).toHaveAttribute('data-nv-done', ''); await page.screenshot({path: info.outputPath('saved.png')}); await expect(panel.locator('[data-buy-status]')).toContainText('저장'); await expect(button).not.toHaveAttribute('data-nv-done'); expect(errors).toEqual([]);
});

test('the heart answers the press, then the folder that was chosen, and the folders open with a small motion', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info);
  await page.waitForFunction(() => window.JSV6ListStore && window.JSGraphV1);
  await page.evaluate(() => { JSV6ListStore.save('favorite', ['카페 손님', '병원 자리', '공장'].map((name, i) => ({id: 'fav_' + i, name, itemKeys: [], createdAt: '2026-01-01', updatedAt: '2026-01-01'}))); });
  // What moved, and what the heart said at that moment.
  await page.evaluate(() => { window.__moved = []; document.addEventListener('animationstart', event => window.__moved.push([event.animationName, event.target.closest('.nv-heart')?.getAttribute('aria-pressed') ?? null]), true); });
  const heart = page.locator('#list .item > .nv-heart').first(), panel = page.locator('#nvFavorite'), moved = name => page.evaluate(name => window.__moved.filter(one => one[0] === name), name);
  await heart.click(); await expect(panel).toBeVisible(); await expect.poll(() => moved('nv-love')).toEqual([['nv-love', 'false']]);
  await panel.locator('[data-folder]').first().click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  // The second one is the heart of the folder: the photo in the list keeps still.
  await expect.poll(() => moved('nv-love')).toEqual([['nv-love', 'false'], ['nv-love', null]]); await expect.poll(() => moved('nv-ring')).toEqual([['nv-ring', 'false'], ['nv-ring', null]]);
  await expect(heart).toHaveCSS('color', 'rgb(224, 68, 42)');
  await page.screenshot({path: info.outputPath('heart.png')});
  await expect(heart).not.toHaveAttribute('data-nv-loved');
  // Taken out again: no ring.
  await expect(panel).toBeHidden(); await heart.click(); await panel.locator('[data-fav=off]').click(); await expect(heart).toHaveAttribute('aria-pressed', 'false');
  expect(await moved('nv-ring')).toHaveLength(3); // The press on the photo again, and none for the taking out.
  await heart.click(); await panel.locator('[data-folder]').first().click(); await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => openUnifiedFavoritesV7({source: 'browse'}));
  const modal = page.locator('#unifiedFavoriteModalV7'), rows = modal.locator('.unified-favorite-folder-v7, .phone-favorite-folder-card-v2');
  await expect(rows).toHaveCount(3); await expect.poll(async () => (await moved('nv-rise')).length).toBeGreaterThanOrEqual(3);
  if (info.project.name === 'mobile') {
    await rows.first().click(); await expect(page.locator('#phoneFavoriteFolderScreenV2')).toBeVisible(); await expect.poll(async () => (await moved('nv-aside')).length).toBe(1);
  } else {
    await rows.first().locator('.unified-favorite-folder-name-v7').click(); await expect(rows.first().locator('.unified-favorite-items-v7')).toBeVisible(); await expect.poll(async () => (await moved('nv-unfold')).length).toBe(1);
  }
  await page.waitForTimeout(450); await page.screenshot({path: info.outputPath('folders.png')});
  expect(errors).toEqual([]);
});
