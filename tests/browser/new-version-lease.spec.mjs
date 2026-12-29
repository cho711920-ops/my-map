import {expect, test} from '@playwright/test';
import {eachWithServer, isPhone, badge, open, showList, showMap} from './new-version-helpers.mjs';

eachWithServer();

test('the lease calculator opens under the size of a new building and works out shops and homes', async ({page}, info) => {
  const errors = await open(page, info), phone = isPhone(info), dialog = page.locator('#nvLease');
  const start = async () => {
    if (phone) { await page.locator('[data-mobile-view=more]').click(); await page.locator('#nvLeaseMore').click(); await expect(page.locator('.jsm-more-sheet-v1')).toBeHidden(); }
    else await page.locator('#nvRail [data-nv=lease]').click();
    await expect(dialog).toBeVisible();
  };
  const put = (name, value) => dialog.locator(`[data-lease=${name}]`).fill(value), press = name => dialog.getByRole('button', {name, exact: true}).click(), told = name => dialog.locator(`[data-lease-out=${name}]`);
  await start();
  await expect(told('swapTold')).toHaveText('지금 보증금을 넣어 주세요.');
  await page.screenshot({path: info.outputPath('lease-empty.png')});
  // A shop: 2,000 more deposit takes 20 off the rent at 12% a year.
  await put('deposit', '3000'); await put('rent', '150'); await put('nextDeposit', '5000');
  await expect(told('swap')).toHaveText('130만원'); await expect(told('swapTold')).toContainText('20만원 내려갑니다');
  await expect(told('raiseRent')).toContainText('157'); await expect(told('sum')).toHaveText('1억 8,000만원'); await expect(told('verdict')).toHaveText('5억 4,000만원 기준 안에 있습니다');
  await page.screenshot({path: info.outputPath('lease-shop.png')});
  await press('전세로'); await expect(told('swap')).toHaveText('1억 8,000만원');
  await press('월세 정하기'); await put('nextRent', '100'); await expect(told('swap')).toHaveText('8,000만원');
  await press('보증금 정하기'); await put('nextDeposit', '1000'); await put('rate', '15');
  await expect(told('swapWarn')).toContainText('12%가 법 상한'); await put('rate', '');
  await put('rent', '600'); await expect(told('verdict')).toHaveText('5억 4,000만원 기준을 9,000만원 넘습니다'); await expect(told('raiseTold')).toContainText('5% 상한이 없습니다');
  await put('rent', '백오십'); await expect(dialog.locator('[data-lease=rent]')).toHaveAttribute('aria-invalid', ''); await expect(told('swap')).toHaveText('-');
  // A home: the base rate of the bank and 2 points.
  await press('주택'); await put('deposit', '8000'); await put('rent', '0'); await put('nextDeposit', '2000');
  await expect(dialog.locator('[data-lease=base]')).toBeVisible(); await expect(told('swap')).toHaveText('26.25만원');
  await expect(told('first')).toHaveText('최대 2,800만원'); await press('세종'); await expect(told('first')).toHaveText('최대 4,800만원');
  await page.screenshot({path: info.outputPath('lease-home.png')});
  // Nothing is cut off, nothing is too small for a finger, and the end can be reached.
  const fit = await dialog.evaluate(node => {
    const all = [...node.querySelectorAll('button, .nv-lease-input')].filter(one => one.offsetWidth), body = node.querySelector('.nv-lease-body'), box = node.getBoundingClientRect(); body.scrollTop = 1e5;
    return {low: Math.min(...all.map(one => one.offsetHeight)), wide: body.scrollWidth - body.clientWidth, cut: all.filter(one => one.scrollWidth > one.clientWidth + 1).map(one => one.textContent), inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, end: body.lastElementChild.getBoundingClientRect().bottom <= box.bottom};
  });
  expect(fit).toEqual({low: fit.low, wide: 0, cut: [], inside: true, end: true}); expect(fit.low).toBeGreaterThanOrEqual(phone ? 44 : 32);
  await page.screenshot({path: info.outputPath('lease-end.png')});
  if (phone) await page.goBack(); else await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden(); await expect(badge(page)).toHaveCount(1);
  // It opens again with what was written, and the round button closes it.
  await start(); await expect(dialog.locator('[data-lease=deposit]')).toHaveValue('8000'); await dialog.locator('[data-lease-close]').click(); await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('the lease of the chosen listing is filled in, and a listing for sale is not', async ({page}, info) => {
  await open(page, info);
  const item = await page.evaluate(() => { const one = currentItems.find(row => Number(row.deposit) > 0 && Number(row.rent) > 0), other = currentItems.find(row => row !== one && Number(row.deposit) > 0 && row.deposit !== one.deposit); allItems = [one, other]; selectedItemKey = one.key; JSLeaseCalculatorV1.open(); return {deposit: String(Number(one.deposit)), rent: String(Number(one.rent)), other: other.key, next: String(Number(other.deposit))}; });
  const input = name => page.locator(`#nvLease [data-lease=${name}]`);
  await expect(input('deposit')).toHaveValue(item.deposit); await expect(input('rent')).toHaveValue(item.rent); await expect(page.locator('#nvLease [data-lease-from]')).toBeVisible();
  // What was typed stays for the same listing; another listing brings its own.
  await input('deposit').fill('777'); await expect(page.locator('#nvLease [data-lease-from]')).toBeHidden();
  const again = key => page.evaluate(key => { document.getElementById('nvLease').close(); if (key) selectedItemKey = key; JSLeaseCalculatorV1.open(); }, key);
  await again(); await expect(input('deposit')).toHaveValue('777');
  await again(item.other); await expect(input('deposit')).toHaveValue(item.next);
  await page.evaluate(() => { allItems.forEach(row => { row.tradeType = 'building_sale'; }); }); await page.locator('#nvLease [data-lease-clear]').click(); await again(); await expect(input('deposit')).toHaveValue('');
});

test('held listings are named beside the total that the clusters leave out', async ({page}, info) => {
  await open(page, info);
  const title = page.locator('#mapListTitleV1'), words = number => '보류 ' + number + '개 포함';
  const held = () => page.evaluate(() => [jsLastRenderedItemsV639, visibleListItems].map(rows => rows.filter(row => row.state === '보류').length));
  const told = async () => { const [all, listed] = await held(); return [all, await badge(page).getAttribute('data-nv-held') === words(all), await title.getAttribute('data-nv-held') === words(listed)]; };
  await expect.poll(told).toEqual([(await held())[0], true, true]); expect((await held())[0]).toBeGreaterThan(0);
  // The whole city by districts: the clusters and the held ones make the total.
  await page.evaluate(() => map.setLevel(9)); await page.evaluate(() => { jsLastIdleViewportKeyV638 = ''; scheduleMapIdleRefreshV638(); });
  await expect.poll(() => page.evaluate(() => overlays.length > 0 && overlays.every(one => one.__cluster.regionMode === 'district'))).toBe(true);
  await expect.poll(async () => (await told()).slice(1)).toEqual([true, true]);
  expect(await page.evaluate(() => { const all = getFilteredItems({ignoreMapBounds: true}); return overlays.reduce((sum, one) => sum + one.__cluster.items.length, 0) + all.filter(row => row.state === '보류').length === all.length; })).toBe(true);
  // A phone shows the total on the button of its map, a computer over the list.
  if (isPhone(info)) await page.setViewportSize({width: 360, height: 780});
  await showMap(page, info); const shown = isPhone(info) ? page.locator('#jsPhoneMapListV2') : title; await expect(shown).toBeVisible(); await expect(shown).toHaveAttribute('data-nv-held', words((await held())[0]));
  expect(await shown.evaluate(node => { const box = node.getBoundingClientRect(); return node.scrollWidth <= node.clientWidth + 1 && box.left >= 0 && box.right <= innerWidth; })).toBe(true); await page.screenshot({path: info.outputPath('held.png')});
  // Without held ones there is nothing to explain.
  await page.evaluate(() => { [...jsLastRenderedItemsV639, ...visibleListItems].forEach(row => { if (row.state === '보류') row.state = '미확인'; }); updateMapListingCountV825(jsLastRenderedItemsV639); });
  await expect(badge(page)).not.toHaveAttribute('data-nv-held', /.+/); await expect(title).not.toHaveAttribute('data-nv-held', /.+/);
});
test('after a move the clusters stand at once and the list follows the pictures of the map', async ({page}, info) => {
  await open(page, info); await showMap(page, info);
  const seen = await page.evaluate(async () => {
    const wait = ms => new Promise(done => setTimeout(done, ms)), log = [], draw = drawMapClustersOnlyV639, list = window.showList, handlers = [], events = kakao.maps.event, add = events.addListener;
    events.addListener = function(target, name, job) { if (name === 'tilesloaded') { handlers.push(job); return; } return add.apply(events, arguments); };
    drawMapClustersOnlyV639 = Object.assign(function() { log.push('clusters'); return draw.apply(this, arguments); }, draw); window.showList = function() { log.push('list'); return list.apply(this, arguments); };
    // The redraws of a page just opened come first; begin when it has been still for a second.
    for (let still = 0, before = 0; still < 10; still++) { await wait(100); if (log.length !== before) { before = log.length; still = -1; } }
    log.length = 0; handlers.length = 0; const from = performance.now();
    const move = () => { jsLastIdleViewportKeyV638 = ''; scheduleMapIdleRefreshV638(); };
    move(); while (!handlers.length && performance.now() - from < 3000) await wait(5);
    const early = log.join(); handlers.pop()(); while (!log.includes('list') && performance.now() - from < 3000) await wait(5); const tiles = log.join();
    // Pictures that never come do not keep the list back.
    log.length = 0; move(); while (!log.includes('list') && performance.now() - from < 6000) await wait(5); await wait(200); const late = log.join();
    // A cluster chosen meanwhile keeps its own list.
    log.length = 0; handlers.length = 0; move(); while (!handlers.length) await wait(5); selectedGroupKey = 'chosen'; await wait(250); const chosen = log.join(); selectedGroupKey = '';
    return {early, tiles, late, chosen};
  });
  expect(seen).toEqual({early: 'clusters', tiles: 'clusters,list', late: 'clusters,list', chosen: 'clusters'});
});

test('the big lists with finished contracts wait until the page is left alone or the view menu opens', async ({page}, info) => {
  const asked = []; page.on('request', request => { if (request.url().includes('availability=259')) asked.push(request.url()); });
  await open(page, info); await showMap(page, info); await page.waitForTimeout(2500); expect(asked).toHaveLength(0);
  const waited = await page.evaluate(async () => {
    const from = performance.now(); let ran = 0; JSNewVersionV1.whenQuiet(() => { ran = performance.now() - from; }, 300);
    await new Promise(done => setTimeout(done, 200)); window.dispatchEvent(new Event('pointerdown'));
    while (!ran && performance.now() - from < 8000) await new Promise(done => setTimeout(done, 50));
    return ran;
  });
  expect(waited).toBeGreaterThan(4000); expect(waited).toBeLessThan(6000);
  await page.evaluate(() => { document.getElementById('mapQuickViewBtn').click(); }); await expect.poll(() => asked.length).toBeGreaterThan(0);
});