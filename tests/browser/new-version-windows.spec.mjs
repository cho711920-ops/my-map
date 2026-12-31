import {expect, test} from '@playwright/test';
import {eachWithServer, server, isPhone, cards, badge, count, idOf, decoded, showMap, showList, open} from './new-version-helpers.mjs';

eachWithServer();

test('every market names the place first and the price under it, with nothing written over another', async ({page}, info) => {
  await open(page, info);
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    await showMap(page, info);
    if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(market); else await page.locator('[data-market-v249=' + market + ']').click();
    await showList(page, info);
    await expect(page.locator('#list .item .price-main').first()).toBeVisible();
    // The rows of the market before may still be leaving, so read until the new ones stand.
    const read = () => page.locator('#list .item').evaluateAll(cards => cards.slice(0, 8).map(card => {
      const box = one => { const node = card.querySelector(one); return node && node.offsetWidth ? node.getBoundingClientRect() : null; }, place = box('.item-address-text'), price = box('.price-main'), rate = box('.sale-headline-v356');
      if (!place || !price) return ['not drawn'];
      return [place.bottom <= price.top + 1, !rate || rate.left >= price.right || rate.top >= price.bottom - 1];
    }));
    await expect.poll(async () => [...new Set((await read()).flat())], {message: market}).toEqual([true]);
  }
});

test('region labels are small, white and clear of the buttons on the map', async ({page}, info) => {
  await open(page, info);
  await showMap(page, info);
  const read = () => page.evaluate(() => {
    const box = node => node.getBoundingClientRect(), frame = box(document.getElementById('map'));
    const labels = [...document.querySelectorAll('.admin-region-cluster-v655')].filter(node => { const one = box(node); return one.left >= frame.left && one.right <= frame.right && one.top >= frame.top && one.bottom <= frame.bottom; });
    const tools = [...document.querySelectorAll('#mapQuickTools button, #jsPhoneMapListV2, #nvZoom')].filter(node => node.offsetWidth && getComputedStyle(node).visibility !== 'hidden');
    const covered = labels.filter(label => tools.some(tool => { const one = box(label), two = box(tool); return one.left < two.right && one.right > two.left && one.top < two.bottom && one.bottom > two.top; })).map(label => label.textContent);
    return {some: labels.length > 1, covered, looks: [...new Set(labels.map(label => getComputedStyle(label).backgroundColor + ' ' + label.offsetHeight))]};
  });
  await expect.poll(read).toEqual({some: true, covered: [], looks: ['rgb(255, 255, 255) 28']});
  // One lying right under a button moves aside, and goes back when the button is gone.
  const shifted = await page.evaluate(() => {
    const phone = document.getElementById('jsPhoneMapListV2'), tool = phone && phone.offsetWidth ? phone : document.getElementById('nvZoom'), to = tool.getBoundingClientRect();
    const node = document.querySelector('.admin-region-cluster-v655').parentElement, host = document.createElement('div');
    const from = node.getBoundingClientRect(), one = {__clusterMarkerV321: host};
    host.innerHTML = node.innerHTML; host.style.cssText = 'position:fixed;width:max-content;z-index:1;left:' + (to.left + to.width / 2 - from.width / 2) + 'px;top:' + (to.top + 2) + 'px'; document.body.append(host);
    JSNewVersionV1.arrangeRegions([one]);
    const next = host.getBoundingClientRect(), clear = next.right <= to.left || next.left >= to.right || next.bottom <= to.top || next.top >= to.bottom;
    tool.style.setProperty('visibility', 'hidden', 'important'); JSNewVersionV1.arrangeRegions([one]); const back = host.style.translate; tool.style.removeProperty('visibility'); host.remove();
    return {clear, back};
  });
  expect(shifted).toEqual({clear: true, back: ''});
});

test('the heart, the floor and the facts of a lease never lie on each other', async ({page}, info) => {
  test.skip(!isPhone(info), 'the heart is on phone cards');
  for (const width of [360, 390, 673]) {
    await page.setViewportSize({width, height: 844});
    await open(page, info);
    const seen = await page.locator('#list .lease-actions-card-v283[data-nv-floor]').first().evaluate(card => {
      card.dataset.nvFloor = '지하1층'; card.querySelector('.price-premium').lastChild.textContent = ' 7,000'; card.querySelector('.price-fee').lastChild.textContent = ' 150';
      const box = node => { const one = node.getBoundingClientRect(); return {left: one.left, right: one.right, top: one.top, bottom: one.bottom}; }, frame = card.getBoundingClientRect(), style = getComputedStyle(card, '::after');
      const floor = {top: frame.top + parseFloat(style.top), right: frame.right - parseFloat(style.right)}; floor.bottom = floor.top + parseFloat(style.height); floor.left = floor.right - parseFloat(style.width);
      const heart = box(card.querySelector('.nv-heart > svg')), texts = [...card.querySelectorAll('.item-address-text, .price-main, .type-badge, .price-area, .price-fee, .price-premium')].filter(node => node.offsetWidth).map(node => [node.className, box(node)]);
      // They may touch (the heart ends where the floor begins); half a pixel is only rounding.
      const hit = (one, two) => one.left < two.right - .5 && one.right > two.left + .5 && one.top < two.bottom - .5 && one.bottom > two.top + .5;
      return {signs: hit(heart, floor), under: texts.filter(([, one]) => hit(one, floor) || hit(one, heart)).map(([name]) => name), row: floor.bottom <= card.querySelector('.item-action-row').getBoundingClientRect().top + 1};
    });
    expect(seen, String(width)).toEqual({signs: false, under: [], row: true});
  }
});

test('nothing on record is no return of 0%, and the title and conditions say only what is true', async ({page}, info) => {
  for (const item of server.listings) if (item.tradeType === 'sale' && item.saleDetails) { item.saleDetails.totalDeposit = 0; item.saleDetails.monthlyIncome = 0; }
  await open(page, info);
  await showMap(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale'); else await page.locator('[data-market-v249=building_sale]').click();
  await showList(page, info);
  const card = page.locator('#list .listing-building-card-v5[data-nv-noincome]').first();
  await expect(card.locator('.sale-headline-v356 > b')).toHaveText('0.00%');
  expect(await card.locator('.sale-headline-v356 > b').evaluate(node => [getComputedStyle(node).fontSize, getComputedStyle(node, '::after').content])).toEqual(['0px', '"미산정"']);
  // The market is named by its tab, not a second time as a condition.
  await expect(page.locator('#activeFilterChipsV844 button:visible')).toHaveCount(0);
  // A title over the whole list does not call all of it chosen; a real choice keeps its word.
  const said = await page.evaluate(async () => {
    const title = document.getElementById('mapListTitleV1'), all = Number(document.getElementById('mapListingCountV825').dataset.listingCount), out = [];
    for (const number of [all, all - 1]) { title.textContent = '선택한 매물 ' + number.toLocaleString('ko-KR') + '개'; await Promise.resolve(); await new Promise(done => setTimeout(done, 0)); out.push(title.textContent.replace(/ [\d,]+개$/, '')); }
    return out;
  });
  expect(said).toEqual(['현재 지도 매물', '선택한 매물']);
});

const toMarket = async (page, info, market) => {
  await showMap(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(market); else await page.locator('[data-market-v249=' + market + ']').click();
  await showList(page, info);
};

test('the heart asks for the folder first, and one press on a folder keeps the listing', async ({page}, info) => {
  const errors = await open(page, info);
  // One heart on a card, also where a phone had another one.
  await expect(page.locator('#list .phone-card-favorite-v2:visible')).toHaveCount(0);
  const heart = n => page.locator('#list .item > .nv-heart').nth(n), panel = page.locator('#nvFavorite');
  const ids = await cards(page).evaluateAll(nodes => nodes.slice(0, 2).map(node => 'property:' + node.dataset.propertyId));
  const kept = () => page.evaluate(() => JSV6ListStore.load('favorite').map(folder => [folder.name, folder.itemKeys]));
  // No folder yet: its name comes first.
  await heart(0).click();
  await expect(panel.locator('input')).toBeFocused();
  await expect(heart(0)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.type('카페 손님'); await page.keyboard.press('Enter');
  await expect(heart(0)).toHaveAttribute('aria-pressed', 'true');
  expect(await kept()).toEqual([['카페 손님', [ids[0]]]]);
  await expect(panel).toBeHidden();
  // Nothing is saved by the heart itself, also when the window is left again.
  await heart(1).click();
  await expect(panel.locator('p')).toHaveText('어느 폴더에 담을까요?'); await expect(panel.locator('[data-fav=off]')).toBeHidden();
  await page.keyboard.press('Escape'); await expect(panel).toBeHidden();
  await expect(heart(1)).toHaveAttribute('aria-pressed', 'false'); expect(await kept()).toEqual([['카페 손님', [ids[0]]]]);
  // The next heart works while the window of another is open. One press on the folder, and it is done.
  await heart(0).click(); await expect(panel.locator('p')).toHaveText('찜한 매물');
  await heart(1).click(); await expect(panel.locator('p')).toHaveText('어느 폴더에 담을까요?');
  const from = Date.now(); await panel.locator('[data-folder]').click(); await expect(heart(1)).toHaveAttribute('aria-pressed', 'true', {timeout: 1000});
  // The folder wears its own heart, and the window goes by itself about two seconds later.
  await expect(panel.locator('[data-folder][data-nv-loved] > i')).toBeVisible(); await expect(panel.locator('p')).toContainText('폴더에 담았습니다');
  await expect(panel).toBeHidden(); expect(Date.now() - from).toBeGreaterThan(1900); await expect(heart(1)).toBeFocused();
  await expect(page.locator('#unifiedDetailDrawerV8.open')).toHaveCount(0);
  expect((await kept())[0][1].slice().sort()).toEqual(ids.slice().sort());
  // A new folder from the same window, chosen instead of the first. The same name twice is refused.
  await heart(1).click(); await panel.locator('[data-fav=off]').click(); await heart(1).click();
  await panel.locator('[data-fav=new]').click(); await panel.locator('input').fill('카페 손님'); await page.keyboard.press('Enter');
  await expect(panel.locator('p')).toHaveText('같은 이름의 폴더가 있습니다');
  await panel.locator('input').fill('공장 자리'); await page.keyboard.press('Enter');
  await expect(panel).toBeHidden(); await expect(heart(1)).toHaveAttribute('aria-pressed', 'true');
  expect(await kept()).toEqual([['카페 손님', [ids[0]]], ['공장 자리', [ids[1]]]]);
  // Kept before: opening changes nothing, and it can be in two folders.
  await heart(0).click(); await expect(panel.locator('p')).toHaveText('찜한 매물');
  await panel.locator('[data-folder]', {hasText: '공장 자리'}).click();
  await expect(panel.locator('[aria-pressed=true]')).toHaveCount(2);
  await panel.locator('[data-fav=off]').click();
  await expect(panel).toBeHidden(); await expect(heart(0)).toHaveAttribute('aria-pressed', 'false');
  expect(await kept()).toEqual([['카페 손님', []], ['공장 자리', [ids[1]]]]);
  await page.reload(); await expect(badge(page)).toHaveAttribute('data-pending', 'false'); await showList(page, info);
  await expect(page.locator('#list .item[data-property-id="' + ids[1].slice(9) + '"] > .nv-heart')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#list .item[data-property-id="' + ids[0].slice(9) + '"] > .nv-heart')).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('a heart that could not be saved stays empty and says so', async ({page}, info) => {
  await open(page, info);
  const heart = page.locator('#list .item > .nv-heart').first(), panel = page.locator('#nvFavorite');
  await page.waitForFunction(() => window.JSV6ListStore);
  await page.evaluate(() => { JSV6ListStore.save('favorite', [{id: 'fav_a', name: '손님', itemKeys: [], createdAt: '2026-01-01', updatedAt: '2026-01-01'}]); JSV6ListStore.save = () => false; });
  await heart.click(); await panel.locator('[data-folder]').click();
  await expect(panel.locator('p')).toContainText('저장하지 못했습니다');
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
});

test('a heart pressed before the folders are there asks as soon as they are', async ({page}, info) => {
  await open(page, info);
  const heart = page.locator('#list .item > .nv-heart').first(), panel = page.locator('#nvFavorite'), folder = {id: 'fav_a', name: '손님', itemKeys: [], createdAt: '2026-01-01', updatedAt: '2026-01-01'};
  await page.waitForFunction(() => window.JSV6ListStore);
  await page.evaluate(one => { JSV6ListStore.save('favorite', [one]); window.__store = JSV6ListStore; window.JSV6ListStore = undefined; }, folder);
  await heart.click(); await expect(panel.locator('p')).toHaveText('찜 폴더를 불러오는 중입니다'); await expect(heart).toHaveAttribute('aria-pressed', 'false');
  // The rows still settle at this moment: that does not lose the press.
  await page.evaluate(() => { document.getElementById('list').dispatchEvent(new Event('scroll')); window.dispatchEvent(new Event('resize')); });
  await page.evaluate(() => { window.JSV6ListStore = window.__store; });
  await expect(panel.locator('p')).toHaveText('어느 폴더에 담을까요?'); await panel.locator('[data-folder]').click(); await expect(heart).toHaveAttribute('aria-pressed', 'true');
  // A new device: the window asks for a first folder, then the folders of the account arrive.
  await expect(panel).toBeHidden(); await page.evaluate(() => JSV6ListStore.save('favorite', []));
  await heart.click(); await expect(panel.locator('input')).toBeVisible();
  await page.evaluate(one => { JSV6ListStore.save('favorite', [one]); }, folder);
  await expect(panel.locator('input')).toBeHidden(); await expect(panel.locator('p')).toHaveText('어느 폴더에 담을까요?');
  await panel.locator('[data-folder]').click(); await expect(heart).toHaveAttribute('aria-pressed', 'true');
});

for (const [device, width] of [['mobile', 360], ['mobile', 390], ['mobile', 673], ['desktop', 1400], ['desktop', 1000]]) test('the heart sits in the lower right corner of the photo in every market and covers no text, ' + device + ' ' + width, async ({page}, info) => {
    test.skip(info.project.name !== device, 'a width of the other device');
    await page.setViewportSize({width, height: 860});
    await open(page, info);
    for (const market of ['lease', 'building_sale', 'land_sale']) {
      await toMarket(page, info, market);
      const read = () => page.locator('#list .item').evaluateAll(all => all.slice(0, 10).flatMap(card => {
        const heart = card.querySelector(':scope > .nv-heart'); if (!heart) return ['no heart'];
        const frame = card.getBoundingClientRect(), sign = heart.querySelector('svg').getBoundingClientRect(), style = getComputedStyle(card, '::after'), out = [], photo = card.querySelector('.unified-thumb-v8').getBoundingClientRect();
        const inset = [photo.right - sign.right, photo.bottom - sign.bottom]; if (inset.some(one => one < 0 || one > 8)) out.push('not in the corner ' + inset);
        const hit = (one, two) => one.left < two.right - .5 && one.right > two.left + .5 && one.top < two.bottom - .5 && one.bottom > two.top + .5;
        if (card.dataset.nvFloor) { const right = frame.right - parseFloat(style.right), top = frame.top + parseFloat(style.top); if (hit(sign, {right, left: right - parseFloat(style.width), top, bottom: top + parseFloat(style.height)})) out.push('floor'); }
        card.querySelectorAll('.item-address-text, .item-building-name, .price-main, .sale-headline-v356 > *, .price-area, .nv-lift, .action-select-check, .item-action-row').forEach(node => { if (node.offsetWidth && hit(node.getBoundingClientRect(), sign)) out.push(node.className); });
        return out;
      }));
      await expect.poll(read, {message: width + ' ' + market}).toEqual([]);
    }
});

test('large amounts of a sale read in 억, and its phone detail has one way button and small photo signs', async ({page}, info) => {
  for (const item of server.listings) if (item.tradeType === 'sale' && item.saleDetails) { item.saleDetails.totalDeposit = 80000; item.saleDetails.monthlyIncome = 300; }
  await open(page, info);
  await toMarket(page, info, 'building_sale');
  await page.locator('#list .listing-building-card-v5[data-nv-floor="3층 301호"] .unified-thumb-v8').first().click();
  const drawer = page.locator('#unifiedDetailDrawerV8'), shown = selector => drawer.locator(selector).first().evaluate(node => getComputedStyle(node, '::after').content);
  await expect(drawer.locator('.building-money-grid-v183 dd').first()).toHaveAttribute('data-nv-word', '8억원');
  expect(await shown('.building-money-grid-v183 dd')).toBe('"8억원"');
  await expect(drawer.locator('.building-money-grid-v183 dd').nth(1)).toHaveText('300만원');
  expect(await shown('.building-floor-v183')).toBe('"3층 301호"');
  await expect(drawer.locator('.building-floor-v183')).toHaveCSS('font-size', '0px');
  await expect(drawer.locator('[data-wide-action-v26=navigation]:visible')).toHaveCount(isPhone(info) ? 0 : 1);
  if (isPhone(info)) {
    await expect(drawer.locator('.phone-detail-actions-v2 button', {hasText: '길찾기'})).toBeVisible();
    const arrow = drawer.locator('.unified-detail-photo-nav-v8.next'), size = await arrow.evaluate(node => [getComputedStyle(node, '::before').width, node.offsetWidth >= 44 && node.offsetHeight >= 44]);
    expect(size).toEqual(['36px', true]);
  }
});

test('a description keeps its lines, and the other advertisements say price, size and rent', async ({page}, info) => {
  await open(page, info);
  for (const market of ['lease', 'building_sale']) {
    await toMarket(page, info, market);
    // Which rows are drawn first depends on the part of the map in sight: look further down for one.
    const several = page.locator(market === 'lease' ? '#list .item.lease-actions-card-v283[data-nv-several] .unified-thumb-v8' : '#list .listing-building-card-v5[data-nv-several] .unified-thumb-v8').first();
    await expect.poll(async () => { if (await several.count()) return true; await cards(page).last().evaluate(node => node.scrollIntoView()).catch(() => {}); return false; }).toBe(true);
    await several.click();
    const drawer = page.locator('#unifiedDetailDrawerV8'), rows = drawer.locator('.unified-detail-originals-v8 .unified-original-row-v8');
    await expect(rows.first()).toHaveAttribute('data-nv-short', '');
    await expect(drawer.locator('.unified-detail-memo-v8').first()).toHaveCSS('white-space', /pre-line|preserve-breaks/);
    const inner = drawer.locator('.unified-detail-memo-v8 > .source-description-clean-v140').first(); if (await inner.count()) await expect(inner).toHaveCSS('white-space', /pre-line|preserve-breaks/);
    const read = await rows.evaluateAll(nodes => nodes.map(node => { const words = node.querySelector('.unified-original-body-v8 > span:not(.unified-original-head-v8)'); return {price: words.dataset.nvPrice, facts: words.dataset.nvFacts, painted: getComputedStyle(words, '::before').content.slice(1, -1), address: !!node.querySelector('small:last-child').offsetWidth, chosen: node.classList.contains('selected')}; }));
    expect(read.length).toBeGreaterThan(1);
    expect(read.filter(one => one.chosen)).toHaveLength(1);
    for (const one of read) {
      expect(one.price).toMatch(market === 'lease' ? /^보증금 [\d,.-]+ \/ 월세 [\d,.-]+$/ : /^[\d,억 ]+만?원$/);
      expect(one.painted).toBe(one.price); expect(one.facts).toMatch(/평/); expect(one.address).toBe(false);
    }
    await page.keyboard.press('Escape'); await expect(page.locator('#unifiedDetailDrawerV8.open')).toHaveCount(0);
    if (isPhone(info)) await expect(page.locator('[data-mobile-view=map]')).toBeVisible();
  }
});

test('a sale in the list says 억 for large amounts and leaves out a line of zeros', async ({page}, info) => {
  let at = 0; for (const item of server.listings) if (item.tradeType === 'sale' && item.saleDetails) { const none = at++ % 3 === 1; item.saleDetails.totalDeposit = none ? 0 : 15500; item.saleDetails.monthlyIncome = none ? 0 : 480; }
  await open(page, info); await toMarket(page, info, 'building_sale');
  const read = () => page.locator('#list .listing-building-card-v5').evaluateAll(all => all.map(card => { const line = card.querySelector('.sale-income-v357'), values = [...line.querySelectorAll('b')]; return [values.map(one => one.textContent.trim()).join(' '), !!line.offsetHeight, getComputedStyle(values[0], '::after').content, getComputedStyle(values[0]).fontSize]; }));
  await expect.poll(async () => [...new Set((await read()).map(one => one[0]))].sort()).toEqual(['0만원 0만원', '15,500만원 480만원']);
  for (const [words, seen, painted, size] of await read()) {
    if (words.startsWith('0')) expect(seen).toBe(false); else expect([seen, painted, size]).toEqual([true, '"1억 5,500만원"', '0px']);
  }
});

test('the facts inside a description stand under each other and not a word is lost', async ({page}, info) => {
  const memo = ['내동 2층 단독주택 소개합니다.', '매물 정보 · 대지면적 : 276㎡ · 건축면적 : 80.48㎡', '층별 정보 · 지하 1층 : 대피소 · 지상 1층 : 주택 (73.24㎡)',
    '넓은 거실 입주가능일 :20260328 방향기준 :거실 방수 : 5개 위반건축물여부 : 해당없음 사용승인일 :19841117 햇볕 잘 드는 집입니다.', '보증금 : 3000만원', '월세 : 50만원', '상담 시간 : 언제든지 전화 주세요', '끝 문장입니다.'].join('\n');
  for (const item of server.listings) item.memo = item.advertisedMemo = memo;
  await open(page, info);
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    await toMarket(page, info, market);
    await page.locator('#list .item .unified-thumb-v8').first().click();
    const content = page.locator('#unifiedDetailDrawerV8 .unified-detail-memo-v8').first();
    await expect(content.locator('.nv-table').first(), market).toBeVisible();
    const read = await content.evaluate(node => ({
      text: node.textContent, empty: [...node.querySelectorAll('mark')].filter(one => !one.textContent).length, inMark: !!node.querySelector('mark .nv-table'),
      rows: [...node.querySelectorAll('.nv-table')].map(box => [...box.children].filter(one => one.offsetWidth).map(one => one.dataset.word ? getComputedStyle(one, '::after').content.slice(1, -1) : one.textContent)),
      even: [...node.querySelectorAll('.nv-key')].every(key => { let value = key.nextElementSibling; while (!value.matches('.nv-value')) value = value.nextElementSibling; return Math.abs(value.getBoundingClientRect().top - key.getBoundingClientRect().top) < 2 && value.getBoundingClientRect().left >= key.getBoundingClientRect().right; })
    }));
    expect(read.text.trim().split(/\s+/).join(' '), market).toContain(memo.split(/\s+/).join(' '));
    expect(read.rows, market).toEqual([['매물 정보', '대지면적', '276㎡', '건축면적', '80.48㎡'], ['층별 정보', '지하 1층', '대피소', '지상 1층', '주택 (73.24㎡)'],
      ['입주가능일', '2026.03.28', '방향기준', '거실', '방수', '5개', '위반건축물여부', '해당없음', '사용승인일', '1984.11.17'], ['보증금', '3000만원'], ['월세', '50만원']]);
    expect([read.empty, read.inMark, read.even], market).toEqual([0, false, true]);
    await page.keyboard.press('Escape'); await expect(page.locator('#unifiedDetailDrawerV8.open')).toHaveCount(0);
  }
  // What cannot be divided with certainty stays as it was written.
  expect(await page.evaluate(() => ['오전 10:30 · 오후 11:20 가능', '문의 : 언제든지 전화 주세요', '주소 https://example.test/a · 사진 : 있음', '방수 : 2개 욕실수 : 1개', '1층 상가 · 2층 주택 · 3층 주택', ''].map(line => JSTidyV1.pairs(line)))).toEqual([null, null, null, null, null, null]);
});

test('my own lines keep their red box beside the facts of a description', async ({page}, info) => {
  for (const item of server.listings) item.memo = item.advertisedMemo = '단독주택입니다.\n매물 정보 · 대지면적 : 276㎡ · 연면적 : 117㎡';
  await open(page, info);
  await showList(page, info);
  const row = page.locator('#list .item').first(), drawer = page.locator('#unifiedDetailDrawerV8');
  await row.locator('.item-memo-toggle').click(); await row.locator('.memo-add-btn').click();
  await row.locator('.item-memo-editor').fill('보증금 : 네고 가능 · 월세 : 주인 통화함'); await row.locator('.memo-save-btn').click();
  await expect(row.locator('.nv-my-memo')).toHaveCount(1);
  await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), await idOf(row));
  await expect(drawer.locator('.nv-my-memo')).toContainText('보증금 : 네고 가능 · 월세 : 주인 통화함');
  await expect(drawer.locator('.unified-detail-memo-v8 .nv-table')).toHaveCount(1); await expect(drawer.locator('.nv-my-memo .nv-table')).toHaveCount(0);
  // Lines of mine that stand in the description itself: boxed as one piece, the facts around them stay a table.
  expect(await page.evaluate(() => { const box = document.createElement('div'); box.textContent = '소개\n매물 정보 · 대지면적 : 276㎡ · 연면적 : 117㎡\n끝'; const before = box.textContent; JSTidyV1.table(box); const divided = box.querySelectorAll('.nv-table').length, plain = JSTidyV1.plain(box); return [divided, plain, box.querySelectorAll('*').length, box.textContent === before]; })).toEqual([1, true, 0, true]);
});

test('the window for a new listing speaks plainly, and on a phone keeps two large buttons at hand', async ({page}, info) => {
  await open(page, info);
  await page.evaluate(() => openQuickAddModal());
  const modal = page.locator('#quickAddModal'), foot = modal.locator('.quick-add-actions button:visible');
  expect(await modal.locator('.quick-add-desc, .quick-add-actions button, .quick-add-tip').allInnerTexts().then(all => all.join(' '))).not.toMatch(/D1|AI 분석/);
  await expect(foot).toHaveText(isPhone(info) ? ['등록하기', '모두 지우기'] : ['등록하기', '모두 지우기']);
  await modal.locator('#qaRaw').fill('대전 서구 용문동 272-14 1층 상가 보증금 2000 월세 110 관리비 5 권리금 1000 30평 010-0000-0000');
  await modal.getByRole('button', {name: '글로 채우기'}).click();
  await expect(modal.locator('#qaDeposit')).toHaveValue('2000'); await expect(modal.locator('#quickAddPreview b').first()).toHaveAttribute('data-word', '읽은 내용');
  // Every field stands under its heading and says its unit; a sale's own fields come after the text that fills them.
  expect(await modal.locator('.nv-group').evaluateAll(all => all.map(one => one.dataset.word))).toEqual(['자리', '값', '연락처와 메모']);
  // Where it is comes first; what is seldom filled in waits under one line and nothing is gone.
  const shown = () => modal.locator('.quick-add-grid [id^="qa"]:is(input, textarea, select):visible').evaluateAll(all => all.map(one => one.id).filter(id => id !== 'qaTradeMode'));
  const often = ['qaRaw', 'qaAddress', 'qaRoom', 'qaArea', 'qaDeposit', 'qaRent', 'qaFee', 'qaPremium', 'qaLandlordPhone', 'qaMemo'], more = modal.locator('.nv-add-more');
  expect(await shown()).toEqual(often); await more.click(); await expect(more).toHaveAttribute('aria-expanded', 'true'); expect(await shown()).toEqual([...often, 'qaName', 'qaType', 'qaSource', 'qaState', 'qaTenantPhone', 'qaRegDate']); await more.click(); expect(await shown()).toEqual(often);
  await expect(modal.getByRole('button', {name: '입력값 복사'})).toHaveCount(1);
  expect(await modal.locator('label[data-unit]').evaluateAll(all => all.map(one => one.textContent.trim() + one.dataset.unit))).toEqual(['평수평', '보증금만원', '월세만원', '관리비만원', '권리금만원']);
  expect(await modal.locator('#qaState option').first().evaluate(one => [one.label, one.value])).toEqual(['계약가능', '']);
  const kinds = modal.locator('.nv-add-kinds button'), on = () => kinds.evaluateAll(all => all.map(one => one.getAttribute('aria-pressed')));
  expect(await on()).toEqual(['true', 'false', 'false']); await modal.getByRole('button', {name: '건물매매'}).click(); await expect(modal.locator('#qaTradeMode')).toHaveValue('building_sale'); await expect.poll(on).toEqual(['false', 'true', 'false']); const [text, price] = await Promise.all(['#qaRaw', '#qaSalePrice'].map(one => modal.locator(one).boundingBox())); expect(price.y).toBeGreaterThan(text.y + text.height); await modal.getByRole('button', {name: '상가임대'}).click(); await expect(modal.locator('#qaSalePrice')).toBeHidden();
  if (!isPhone(info)) { await modal.getByRole('button', {name: '매물 등록 닫기'}).click(); await expect(modal).toBeHidden(); return; }
  for (const button of await foot.all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  // The white sheet goes down to the last line.
  const rest = modal.locator('.nv-add-rest'); await rest.scrollIntoViewIfNeeded();
  expect(await modal.evaluate(node => node.querySelector('.quick-add-tip').getBoundingClientRect().bottom <= node.querySelector('.quick-add-box').getBoundingClientRect().bottom + 1)).toBe(true);
  await modal.getByRole('button', {name: '모두 지우기'}).click(); await expect(modal.locator('#qaDeposit')).toHaveValue('');
  await modal.getByRole('button', {name: '매물 등록 닫기'}).click(); await expect(modal).toBeHidden();
});

test('the choice of a state shows the present one in the colours of the list', async ({page}, info) => {
  await open(page, info);
  for (const state of ['미확인', '확인']) {
    const button = page.locator('#list .lease-state-button-v283[data-state-v283="' + state + '"]').first(); await button.click();
    const color = await button.evaluate(node => getComputedStyle(node).backgroundColor);
    const dialog = page.locator('dialog.lease-popup-v283'), now = dialog.locator('[aria-current=true]');
    await expect(now).toHaveCount(1); await expect(now).toHaveAttribute('data-state-v283', state); await expect(now).toHaveCSS('background-color', color);
    expect(await now.evaluate(node => getComputedStyle(node, '::after').content)).toBe('"지금 상태 ✓"');
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
  }
});

test('folders of saved listings on a computer show their photos and keep renaming and deleting aside', async ({page}, info) => {
  test.skip(isPhone(info), 'a phone has its own list of folders');
  await open(page, info); await page.waitForFunction(() => window.JSV6ListStore);
  await expect.poll(() => page.locator('#list .item .unified-thumb-v8 img').count()).toBeGreaterThan(1);
  const ids = await page.locator('#list .item').evaluateAll(all => all.filter(one => one.querySelector('.unified-thumb-v8 img')).slice(0, 2).map(one => 'property:' + one.dataset.propertyId));
  await page.evaluate(refs => { const at = '2026-12-20T00:00:00Z', one = (id, name, itemKeys) => ({id, name, itemKeys, createdAt: at, updatedAt: at}); JSV6ListStore.save('favorite', [one('fav_1', '카페 손님', refs), one('fav_2', '빈 폴더', [])]); openUnifiedFavoritesV7(); }, ids);
  const dialog = page.locator('.unified-favorite-dialog-v7'), folder = dialog.locator('.unified-favorite-folder-v7'), more = folder.first().getByRole('button', {name: '카페 손님 폴더 관리'}), rename = folder.first().getByRole('button', {name: '이름변경'});
  await expect(folder.first().locator('.nv-fav-photos img')).toHaveCount(2); await decoded(folder.first().locator('.nv-fav-photos img').first());
  await expect(folder.nth(1).locator('.nv-fav-photos img')).toHaveCount(0); await expect(folder.nth(1).locator('button[onclick^="showUnified"]')).toBeHidden();
  await expect(rename).toBeHidden(); await more.click(); await expect(rename).toBeVisible(); await expect(rename).toBeFocused();
  // The answer of the account draws the folders anew: nothing someone has open goes away.
  const redraw = () => page.evaluate(() => { document.querySelector('.unified-favorite-folder-v7').dataset.old = ''; dispatchEvent(new CustomEvent('js-v6-list-store-change', {detail: {type: 'favorite'}})); });
  await redraw(); await expect(dialog.locator('[data-old]')).toHaveCount(0); await expect(rename).toBeVisible(); await expect(rename).toBeFocused();
  await page.keyboard.press('Escape'); await expect(rename).toBeHidden(); await expect(dialog).toBeVisible(); await expect(more).toBeFocused();
  await redraw(); await expect(dialog.locator('[data-old]')).toHaveCount(0); await expect(rename).toBeHidden(); await expect(more).toBeFocused();
  for (const width of [1280, 760, 500]) {
    await page.setViewportSize({width, height: 800});
    expect(await dialog.evaluate(box => box.scrollWidth <= box.clientWidth + 1 && [...box.querySelectorAll('.unified-favorite-folder-v7')].every(one => { const name = one.querySelector('.unified-favorite-folder-name-v7').getBoundingClientRect(), side = one.querySelector('.unified-favorite-folder-actions-v7').getBoundingClientRect(); return (name.right <= side.left + 1 || name.bottom <= side.top + 1) && name.width > 80 && side.right <= box.getBoundingClientRect().right; })), String(width)).toBe(true);
  }
  await more.click(); await folder.first().getByRole('button', {name: '폴더삭제'}).evaluate(node => node.offsetHeight >= 40);
  await folder.first().locator('.unified-favorite-folder-name-v7').click(); await expect(folder.first()).toHaveClass(/open/); await expect(rename).toBeHidden();
  await expect(folder.first().locator('.nv-fav-photos img')).toHaveCount(2);
});

test('the arrows on a large photo are light, and as easy to press as before', async ({page}, info) => {
  await open(page, info); await page.locator('#list .item .unified-thumb-v8').first().click();
  const arrow = page.locator('#unifiedDetailDrawerV8 .unified-detail-photo-nav-v8.next');
  await expect(arrow).toBeVisible();
  const [width, pressed] = await arrow.evaluate(node => [parseFloat(getComputedStyle(node, '::before').width), Math.min(node.offsetWidth, node.offsetHeight)]);
  expect(width).toBeLessThanOrEqual(38); expect(pressed).toBeGreaterThanOrEqual(44);
});

test('the button that closes the conditions says how many listings are left', async ({page}, info) => {
  await open(page, info); await showList(page, info);
  const panel = page.locator('#leaseMapFilterPanelV308'), done = panel.locator('[data-finish]'), painted = () => done.evaluate(node => getComputedStyle(node, '::after').content);
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    await toMarket(page, info, market); await page.locator('[data-lease-open=all]').click();
    await expect.poll(async () => await painted() === '"매물 ' + (await count(page)).toLocaleString('ko-KR') + '개 보기"').toBe(true);
    expect((await done.boundingBox()).width).toBeGreaterThan(150);
    if (market === 'lease') {
      const before = await count(page); await panel.locator('[data-preset]').first().click();
      await expect.poll(() => count(page)).toBeLessThan(before);
      await expect.poll(async () => await painted() === '"매물 ' + (await count(page)).toLocaleString('ko-KR') + '개 보기"').toBe(true);
      await panel.locator('[data-clear]').click();
    }
    await done.click(); await expect(panel).toBeHidden();
  }
});

test('ticked listings show their number, even buttons and a way to let them go', async ({page}, info) => {
  await open(page, info); await showList(page, info);
  for (const n of [0, 1]) { const box = page.locator('#list .action-select-check').nth(n); await expect(async () => { await box.check({force: true, timeout: 800}); await expect(box).toBeChecked({timeout: 500}); }).toPass(); }
  const bar = page.locator('#selectionActionBar'); await expect(page.locator('#selectionActionCount')).toHaveAttribute('data-word', '2개 선택함');
  const sizes = await bar.locator('button:visible:not(.nv-chosen-clear)').evaluateAll(all => all.map(one => { const box = one.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height), Math.round(box.top), one.scrollWidth <= one.clientWidth + 1]; }));
  expect(sizes).toHaveLength(5); expect(new Set(sizes.map(one => one[2])).size).toBe(1); for (const one of sizes) { expect(Math.abs(one[0] - sizes[0][0])).toBeLessThanOrEqual(1); expect(one[1]).toBe(40); expect(one[3]).toBe(true); }
  await bar.getByRole('button', {name: '선택 해제'}).click();
  await expect(bar).toBeHidden(); await expect(page.locator('#list .action-select-check:checked')).toHaveCount(0);
});

test('an order is one choice with one tick, in plain words, for sales too', async ({page}, info) => {
  await open(page, info); await showList(page, info);
  const options = page.locator('.sort-menu-check:visible'), painted = (node, side) => node.evaluate((one, name) => getComputedStyle(one, name).content, side);
  for (const market of ['lease', 'building_sale']) {
    await toMarket(page, info, market); await page.locator('#sortDropdownBtn').click();
    await expect(options.first()).toBeVisible(); await expect(page.locator('.sort-choice-check:visible')).toHaveCount(0);
    expect((await options.evaluateAll(all => all.map(one => getComputedStyle(one, '::after').content))).filter(one => one === '"✓"')).toHaveLength(1);
    await expect(options.first()).toHaveClass(/selected/); expect(await painted(options.first().locator('span').last(), '::after')).toBe('"최근 등록순"');
    if (market === 'lease') { expect(await painted(options.nth(1).locator('span').last(), '::after')).toBe('"낮은 층부터"'); await options.nth(1).click(); await expect(page.locator('#sortFilter')).toHaveValue('floorLow'); await page.evaluate(() => selectSortOption('latest')); }
    else await page.keyboard.press('Escape');
  }
});

test('the menu of a phone keeps the conditions found nowhere else and drops the second way to the folders', async ({page}, info) => {
  test.skip(!isPhone(info), 'the menu belongs to a phone');
  await open(page, info); await page.locator('[data-mobile-view=more]').click();
  const items = page.locator('.jsm-more-grid-v1 > button:visible'); await expect(items).toHaveCount(8);
  await expect(page.locator('.jsm-more-grid-v1 [data-mobile-action=favorites]')).toBeHidden(); await expect(page.locator('.jsm-bottom-nav-v1 [data-mobile-view=favorites]')).toBeVisible();
  expect(new Set(await items.locator('svg').evaluateAll(all => all.map(one => one.innerHTML))).size).toBe(8);
  await page.locator('.jsm-more-grid-v1 [data-mobile-action=filter]').click(); await expect(page.locator('.v6-detail-sheet')).toBeVisible();
});

test('the operations center begins with what waits for a person, with the same numbers', async ({page}, info) => {
  await open(page, info); await page.waitForFunction(() => window.openOperationsCenter); await page.evaluate(() => openOperationsCenter('dashboard'));
  const cards = page.locator('.operations-stat-card'); await expect(cards).toHaveCount(6);
  // The two that wait for a person are the rings at the top; the cards with the same numbers are not shown a second time.
  const jobs = page.locator('.nv-today [data-job]'), todo = page.locator('.operations-stat-card[data-nv-todo]'); await expect(jobs).toHaveCount(2); await expect(todo).toHaveCount(2);
  await expect(jobs.locator('b')).toHaveText(['같은 매물인지 볼 것', '거래된 것 같은 매물']); for (const at of [0, 1]) { await expect(todo.nth(at)).toBeHidden(); await expect(jobs.nth(at)).toBeVisible(); }
  const digits = texts => texts.map(text => text.replace(/\D/g, '')); expect(digits(await jobs.locator('strong').allTextContents())).toEqual(digits(await todo.locator('strong').allTextContents()));
  const read = await cards.evaluateAll(all => all.filter(card => card.offsetWidth).map(card => ({top: card.getBoundingClientRect().top, left: card.getBoundingClientRect().left, was: card.querySelector('span').textContent, now: getComputedStyle(card.querySelector('span'), '::after').content, size: getComputedStyle(card.querySelector('em') || card.querySelector('span')).fontSize, value: card.querySelector('strong').offsetWidth})).sort((a, b) => a.top - b.top || a.left - b.left));
  expect(read.map(one => one.was)).toEqual(['활성 통합매물', '수집 원본', '변경 이력', '최근 자동정리']); expect(read[0].top).toBeGreaterThan((await jobs.last().boundingBox()).y);
  expect(read.map(one => one.now)).toEqual(['"전체 매물"', '"모아온 광고"', '"고친 기록"', isPhone(info) ? '"정리한 중복"' : '"자동으로 정리한 중복"']);
  for (const one of read) { expect(one.size).toBe('0px'); expect(one.value).toBeGreaterThan(0); }
  // The live numbers have six digits: the name beside them stays on one line.
  await cards.locator('strong').evaluateAll(all => all.forEach(one => { one.textContent = '350,832'; }));
  expect((await cards.locator('span').evaluateAll(all => all.map(one => one.offsetHeight))).filter(one => one > 34)).toEqual([]);
  await jobs.first().click(); await expect(page.locator('#operationsReviewsPanel')).toBeVisible();
});

test('the edit window of a phone names its units and shows a whole phone number', async ({page}, info) => {
  await open(page, info); await showList(page, info);
  await page.locator('#list [onclick*="openPropertyEdit"]').first().click();
  const modal = page.locator('#propertyEditModalV630'); await expect(modal.locator('#peDepositV630')).toBeVisible();
  expect(await modal.locator('label').first().innerText()).not.toContain('변경가능');
  if (!isPhone(info)) return;
  const unit = id => modal.locator('#' + id).evaluate(node => { const mark = getComputedStyle(node.parentElement, '::after'); return [mark.content, parseFloat(getComputedStyle(node).paddingRight) >= 44]; });
  for (const id of ['peDepositV630', 'peRentV630', 'peFeeV630', 'pePremiumV630']) expect(await unit(id)).toEqual(['"만원"', true]);
  expect(await unit('peAreaV630')).toEqual(['"평"', true]);
  expect((await modal.locator('#peTenantPhoneV630').boundingBox()).width).toBeGreaterThan(220);
});

test('a phone reviews a purchase over the whole screen, the back button closes only that, and what was typed stays', async ({page}, info) => {
  test.skip(!isPhone(info), 'computers have it beside the building');
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /updateProperty"/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  const errors = await open(page, info), asked = []; page.on('dialog', one => { asked.push(one.message()); return one.accept(); });
  await toMarket(page, info, 'building_sale'); await showList(page, info);
  const id = await idOf(cards(page).first()); await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), id);
  const opener = page.locator('#unifiedDetailDrawerV8 .nv-buy-open'), panel = page.locator('#nvPurchase'), drawer = page.locator('#unifiedDetailDrawerV8');
  await expect(drawer.locator('.building-calculator-entry-v199 > [data-sale-action]')).toBeHidden(); await opener.click();
  await expect(panel).toBeVisible(); const area = await panel.boundingBox(), size = page.viewportSize(); expect([area.x, area.y, Math.round(area.width), Math.round(area.height)]).toEqual([0, 0, size.width, size.height]);
  expect(await panel.locator('button:visible').evaluateAll(all => all.filter(one => one.offsetHeight < 40).map(one => one.textContent))).toEqual([]);
  await panel.locator('[data-buy=deposit]').fill('7000'); await panel.locator('[data-buy=rent]').fill('333'); await panel.locator('[data-buy=rate]').fill('4.5'); await panel.locator('[data-share="40"]').click();
  await expect(panel.locator('[data-buy-out=yield]')).toHaveText(/%$/);
  await page.goBack(); await expect(panel).toBeHidden(); await expect(drawer).toBeVisible(); expect(asked).toEqual([]);
  await opener.click(); await expect(panel.locator('[data-buy=rent]')).toHaveValue('333');
  // Its amounts go into this one listing after they are confirmed; the loan of the customer does not.
  await panel.locator('[data-buy-act=apply]').click(); await page.locator('#nvPurchaseApply button[value=ok]').click(); await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].key).toEqual({propertyId: id}); expect(sent[0].saleEdit.patch).toMatchObject({totalDeposit: 7000, monthlyIncome: 333}); expect(sent[0].saleEdit.patch.loanAmount ?? null).toBeNull();
  await expect(panel.locator('[data-buy-status]')).toContainText('내 계정에 저장됨');
  await panel.locator('[data-buy-act=close]').click(); await expect(panel).toBeHidden(); await expect(drawer).toBeVisible(); await page.goBack(); await expect(drawer).toBeHidden(); expect(errors).toEqual([]);
});

test('the edit window of a sale has headings, and a size shown short is not changed by looking at it', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /updateProperty"/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  await open(page, info); await toMarket(page, info, 'building_sale'); await showList(page, info);
  await page.locator('#list [onclick*="openPropertyEdit"]').first().click();
  const dialog = page.locator('dialog.sale-property-edit-v1'), size = dialog.locator('[data-sale-edit=grossAreaM2]'); await expect(size).toBeVisible();
  await expect(dialog.locator('[data-sale-close]')).toHaveCSS('font-size', '0px');
  expect(await dialog.locator('.nv-group').evaluateAll(all => all.sort((a, b) => a.style.order - b.style.order).map(one => one.dataset.word))).toEqual(['값', '연락처와 메모', '건물', '대출 · 수익']);
  // What is changed often comes first; a field says its own unit.
  const spot = key => dialog.locator('[data-sale-edit=' + key + ']').evaluate(node => { const box = node.getBoundingClientRect(); return box.top * 1e4 + box.left; }), spots = []; for (const key of ['salePrice', 'totalDeposit', 'monthlyIncome', 'landlordPhone', 'tenantPhone', 'memo', 'name', 'landAreaM2', 'state', 'loanAmount']) spots.push(await spot(key));
  expect(spots).toEqual([...spots].sort((a, b) => a - b)); expect(await dialog.locator('.sale-edit-grid-v1 > *').evaluateAll(all => all.filter(one => !one.style.order).length)).toBe(0);
  const rent = dialog.locator('[data-sale-edit=monthlyIncome]').locator('..'); await expect(rent).toHaveAttribute('data-unit', '만원'); await dialog.locator('[data-sale-edit=monthlyIncome]').fill('12000'); await expect(rent).not.toHaveAttribute('data-unit'); await expect(rent.locator('small')).toHaveText('1억 2,000만원'); await dialog.locator('[data-sale-edit=monthlyIncome]').fill('');
  await dialog.locator('[data-sale-edit-cancel]').click(); await page.locator('.nv-unsaved').getByRole('button', {name: '저장 안 하고 닫기'}).click(); await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); await expect(size).toBeVisible();
  await expect(dialog.locator('.sale-edit-notice-v1')).toBeHidden(); expect(await dialog.locator('[data-sale-money-preview][data-empty=true]:visible').count()).toBe(0);
  const whole = await size.inputValue(), shown = () => size.evaluate(node => [node.parentElement.dataset.word, getComputedStyle(node).color]);
  expect(whole).toMatch(/\.\d{3,}$/); expect(await shown()).toEqual([String(Math.round(whole * 100) / 100), 'rgba(0, 0, 0, 0)']);
  await size.focus(); expect((await shown())[1]).not.toBe('rgba(0, 0, 0, 0)'); await size.blur();
  await dialog.locator('[data-sale-edit=memo]').fill('메모만 고침'); await dialog.locator('[data-sale-edit-save]').click();
  await expect.poll(() => sent.length).toBe(1); expect(sent[0].saleEdit.patch).toEqual({}); expect(sent[0].updated).toEqual({memo: '메모만 고침'});
});

test('an empty search says what was looked for and where, and offers the way back', async ({page}, info) => {
  await open(page, info); await showList(page, info);
  const search = page.locator('#listSearchV313'), told = page.locator('#list > .jsm-list-empty-v1');
  await search.fill('없는건물'); await expect(told.locator('b')).toHaveText('‘없는건물’ 매물이 없습니다'); await expect(told.locator('span')).toHaveText('지금 지도에 보이는 곳에서만 찾았습니다');
  await expect(told.getByRole('button')).toHaveText(['검색어 지우기']);
  expect(await told.evaluate(node => { const box = node.getBoundingClientRect(), title = node.querySelector('b').getBoundingClientRect(); return Math.abs((box.left + box.right) / 2 - (title.left + title.right) / 2); })).toBeLessThan(2);
  await told.getByRole('button', {name: '검색어 지우기'}).click(); await expect(search).toHaveValue(''); await expect(cards(page).first()).toBeVisible();
  // With a condition set there is a second way, which keeps the words.
  await page.evaluate(() => { document.getElementById('maxRent').value = '100'; applyFilter(); }); await expect(page.locator('#leaseMapFiltersV308 [data-lease-open].is-applied').first()).toBeAttached();
  await search.fill('없는건물'); await told.getByRole('button', {name: '조건 모두 풀기'}).click();
  await expect.poll(() => page.evaluate(() => document.getElementById('maxRent').value)).toBe(''); await expect(search).toHaveValue('없는건물');
});

test('choosing several places tells what to do, how many there are and how to stop', async ({page}, info) => {
  await open(page, info); const bar = page.locator('#nvSeveral');
  if (isPhone(info)) { await expect(bar).toBeHidden(); return; }
  await page.locator('#multiClusterBtn').click(); await expect(bar).toContainText('지도를 확대하면 여러 묶음을 고를 수 있습니다');
  await page.evaluate(() => map.setLevel(3)); await expect(bar).toContainText('지도에서 묶음을 눌러 고르세요');
  for (const chosen of [1, 2]) {
    const place = await page.evaluate(() => { const one = [...document.querySelectorAll('#map .circle-marker:not(.selected)')].map(node => { const box = node.getBoundingClientRect(); return {x: box.x + box.width / 2, y: box.y + box.height / 2, node}; }).find(at => document.elementFromPoint(at.x, at.y)?.closest('.circle-marker') === at.node); return {x: one.x, y: one.y}; });
    await page.mouse.click(place.x, place.y); await expect(bar).toContainText('묶음 ' + chosen + '개'); await page.waitForTimeout(600);
  }
  await expect(bar.locator('b')).toHaveText('매물 ' + await page.evaluate(() => selectedClusterItemsV166().length) + '개');
  await expect(page.locator('#multiClusterStatus')).toBeHidden(); await expect(page.locator('[data-building-create]').first()).toBeVisible();
  await bar.getByRole('button', {name: '끝내기'}).click(); await expect(bar).toBeHidden(); expect(await page.evaluate(() => [multiClusterMode, selectedGroupKeys.length])).toEqual([false, 0]);
});

test('the view menu marks one choice of three in plain words and does what it did', async ({page}, info) => {
  await open(page, info); await showMap(page, info); if (isPhone(info)) await page.locator('.nv-tools-btn').click(); await page.locator('#mapQuickViewBtn').click();
  const words = () => page.locator('#mapQuickPopoverView button:visible').evaluateAll(all => all.map(one => { const text = one.querySelector('span'); return (one.getAttribute('aria-checked') === 'true' ? '✓' : '') + (text.dataset.word || text.textContent.trim()); }));
  expect(await words()).toEqual(['모든 매물', '✓거래중인 매물만', '계약완료만', '오늘 새로 들어온 매물', ...isPhone(info) ? [] : ['거리 재기', '지도 종류']]);
  expect(await page.locator('#mapQuickAllBtnV261 span').evaluate(node => [getComputedStyle(node).fontSize, getComputedStyle(node, '::after').content])).toEqual(['0px', '"모든 매물"']);
  const tick = id => page.locator(id).evaluate(node => getComputedStyle(node, '::after').content); expect([await tick('#mapQuickHideDoneBtn'), await tick('#mapQuickAllBtnV261')]).toEqual(['""', 'none']);
  await page.locator('#mapQuickDoneOnlyBtn').click(); await expect.poll(() => page.evaluate(() => [doneOnly, hideDone])).toEqual([true, false]);
});

test('the window for a lot checks what is typed by itself, and says so when it cannot', async ({page}, info) => {
  await open(page, info); await page.evaluate(() => JSSaleWorkbenchV1.openTopLookup());
  const dialog = page.locator('#saleWorkbenchDialogV1'), link = dialog.locator('[data-parcel-link=eum]'), input = dialog.locator('input'); await expect(link).toHaveAttribute('aria-disabled', 'true');
  await input.pressSequentially('도마동 34-42'); await expect(link).toHaveAttribute('href', /pnu=/); await expect(dialog.locator('[data-lookup-status]')).toHaveAttribute('data-word', /도마동 34-42 확인됨$/);
  await expect(dialog.locator('[data-check-parcel]')).toBeHidden(); expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(48);
  await input.fill('도마동'); await expect(link).not.toHaveAttribute('href'); await page.waitForTimeout(900); await expect(dialog).toHaveAttribute('data-nv-parcel', 'typing');
  await page.evaluate(() => { JSParcelExternalLinksV1.resolve = async () => { throw Error('지번을 찾지 못했습니다.'); }; }); await input.fill('도마동 1-1');
  await expect(dialog).toHaveAttribute('data-nv-parcel', 'failed'); await expect(dialog.locator('[data-check-parcel]')).toBeVisible(); await expect(dialog.getByRole('link', {name: '토지이음 홈'})).toBeVisible(); await expect(link).toBeHidden();
});

const manage = async (page, info, tab, change) => {
  await page.route(/action=(?:listingHistory|reviewWorkspace|userProfile)(?:&|$)/, async route => { const got = await route.fetch(), data = await got.json(); change?.(data); await route.fulfill({response: got, json: data}); });
  await page.addInitScript(() => document.addEventListener('js-user-profile', () => { window.profileKnown = true; }));
  const errors = await open(page, info); await page.waitForFunction(() => window.openOperationsCenter && window.profileKnown); await page.evaluate(one => openOperationsCenter(one), tab); return errors;
};
const told = locator => locator.evaluateAll(all => all.map(one => one.dataset.word));

test('the history says who changed what in plain words, and of a long memo only what differs', async ({page}, info) => {
  const memo = '(확인매물) 부가세별도. 식당과 배달은 안 됩니다. 주차 가능하고 화이트톤 인테리어, 무권리 점포, 열 평 정도 되는 깨끗한 자리입니다';
  const errors = await manage(page, info, 'history', data => { if (data.action !== 'listingHistory') return;
    const put = (n, actorEmail, ...changes) => Object.assign(data.items[n], {actorEmail, changes});
    put(0, 'admin@example.invalid', {field: 'status', before: 'active', after: '확인'}, {field: 'deposit', before: 8000, after: 12500}); put(1, 'someone.new@example.invalid', {field: 'operating_memo', before: memo, after: memo + ' 12월 퇴거 예정'});
    put(2, '', {field: 'operating_memo', before: memo, after: memo.replace('무권리 점포', '권리금 500')}, {field: 'sale_price', before: 65000, after: 124000}, {field: 'saleDetails.landAreaM2', before: 201.12345, after: null}); });
  const card = page.locator('.operations-history-card-v1'), line = (n, at) => card.nth(n).locator('li').nth(at);
  await expect(card.nth(0).locator('.operations-history-meta-v1 span')).toHaveAttribute('data-word', '실장');
  expect(await told(line(0, 0).locator('b, span, em'))).toEqual(['상태', '계약가능', undefined]); expect(await told(line(0, 1).locator('b, span, em'))).toEqual(['보증금', '8,000만원', '1억 2,500만원']);
  expect(await told(card.nth(1).locator('.operations-history-meta-v1 span'))).toEqual(['someone.new']); await expect(line(1, 0)).toHaveAttribute('data-nv-change', 'added'); expect(await told(line(1, 0).locator('em'))).toEqual(['12월 퇴거 예정']); await expect(line(1, 0).locator('span')).toBeHidden();
  expect(await told(card.nth(2).locator('.operations-history-meta-v1 span'))).toEqual(['자동 처리']); expect(await told(line(2, 0).locator('span, em'))).toEqual(['무권리 점포', '권리금 500']);
  expect(await told(line(2, 1).locator('b, span, em'))).toEqual(['매매가', '6억 5,000만원', '12억 4,000만원']); expect(await told(line(2, 2).locator('b, span, em'))).toEqual(['대지·토지면적', '201.12㎡', undefined]);
  expect(await told(card.nth(0).locator('time'))).toEqual([expect.stringMatching(/^(오전|오후) [1-9]\d?:\d\d$/)]);
  expect((await card.nth(0).locator('footer button').boundingBox()).height).toBeGreaterThanOrEqual(40); expect(errors).toEqual([]);
});

test('checking advertisements tells in plain words what the server thinks, and each button still does its own work', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /applyReviewBatch|decide/i.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  const errors = await manage(page, info, 'reviews', data => { if (data.action !== 'reviewWorkspace') return; const [, two] = data.groups; Object.assign(two, {score: 90, risk: '낮음', recommendation: '별도 신규등록 가능'}); two.items.forEach(item => Object.assign(item, {autoDecision: 'create', matchReason: '층·호실이 다름'})); });
  const panel = page.locator('#operationsReviewsPanel'), group = panel.locator('.review-group-button'); await expect(group).toHaveCount(3);
  // "낮음" is said of the surely different ones too.
  expect((await told(group.locator('span'))).map(text => text.split(' · ')[1])).toEqual(['같은 매물로 보임', '다른 매물로 보임', '직접 비교']);
  await expect(panel.locator('.review-risk')).toHaveAttribute('data-word', '같은 매물로 보임'); await expect(panel.locator('.review-filter-buttons button:visible')).toHaveText(['전체', '높음', '낮음']);
  await group.nth(1).click(); await expect(panel.locator('.review-risk')).toHaveAttribute('data-word', '다른 매물로 보임'); await expect(panel.locator('.review-compact-title strong')).toHaveAttribute('data-word', '달라 보임 · 층·호실이 다름');
  await group.nth(0).click(); const actions = panel.locator('.review-action-buttons button'); expect(await told(actions)).toEqual(['같은 매물입니다', '다른 매물입니다', '나중에 볼게요']); await expect(actions.nth(0)).toBeDisabled();
  expect(await panel.locator('.review-candidate-compact .review-rental-values > span').evaluateAll(all => all.map(one => one.querySelector('b').dataset.word + one.dataset.unit))).toEqual(['보증금만', '월세만', '면적평']);
  await panel.locator('.review-item-checkbox').click(); await expect(actions.nth(0)).toBeEnabled(); expect(await told(actions)).toEqual(['같은 매물입니다', '다른 매물입니다', '나중에 볼게요']);
  await actions.nth(1).click(); await page.locator('#reviewDecisionConfirm').click(); await expect.poll(() => sent.length).toBe(1); expect(JSON.stringify(sent[0])).toContain('create'); expect(errors).toEqual([]);
});

test('of the people who may come in only a changed line can be saved', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /saveAllowedUser|saveLocalAccount/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  const errors = await manage(page, info, 'users', data => { if (data.action === 'userProfile') data.canManageLocalAccounts = true; });
  const row = page.locator('.operations-user-list-v1 article'), save = row.locator('button'); await expect(row).toHaveCount(4); await expect(row.locator('button:visible')).toHaveCount(0);
  await row.nth(2).locator('input').click(); await expect(row.nth(2).locator('button')).toBeVisible(); await expect(save.locator('visible=true')).toHaveCount(1); expect(await told(row.nth(2).locator('.operations-user-active-v1 span'))).toEqual(['막아 둠']);
  await row.nth(2).locator('input').click(); await expect(row.locator('button:visible')).toHaveCount(0);
  await row.nth(2).locator('select').selectOption('viewer'); await row.nth(2).locator('button').click(); await expect.poll(() => sent.length).toBe(1); expect(sent[0]).toMatchObject({action: 'saveAllowedUser', email: 'member@example.invalid', role: 'viewer', active: true});
  const local = page.locator('.operations-local-user-list-v1 article'); await expect(local.locator('button')).toBeHidden(); await local.locator('[data-local-name]').fill('새 이름'); await expect(local.locator('button')).toBeVisible(); expect(errors).toEqual([]);
});

test('an amount of a sale has a space after 억 in the list, the detail and the comparison', async ({page}, info) => {
  await open(page, info); await toMarket(page, info, 'building_sale'); await showList(page, info); await expect(cards(page).first()).toBeVisible();
  const tight = () => page.locator('body').evaluate(body => (body.innerText.match(/억\d/g) || []).length); expect(await page.locator('#list').innerText()).toMatch(/\d억 \d/); expect(await tight()).toBe(0);
  await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), await idOf(cards(page).first())); await expect(page.locator('.sale-overview-price-v2 strong')).toHaveText(/^\d+억 \d/); expect(await tight()).toBe(0);
  await page.evaluate(() => JSSaleWorkbenchV1.modal('비교', '<p>12억4,000만원</p>')); await expect(page.locator('#saleWorkbenchDialogV1 p')).toHaveText('12억 4,000만원');
});

test('what the collectors brought is told as it is: finished, still going, stopped, partly failed or not started', async ({page}, info) => {
  let change = () => {}; await page.route(/action=collectionStatus(?:&|$)/, async route => { const got = await route.fetch(), data = await got.json(); change(data.automation.runs[0], data.automation); await route.fulfill({response: got, json: data}); });
  const errors = await manage(page, info, 'collections'), panel = page.locator('#operationsCollectionsPanel'), head = panel.locator('.collection-toolbar').first(), numbers = () => panel.locator('.nv-run > span').evaluateAll(all => all.map(one => one.dataset.name + ' ' + one.dataset.value));
  await expect(page.locator('#operationsCenterTitle')).toHaveAttribute('data-word', '수집현황'); await expect(head.locator('strong')).toHaveAttribute('data-word', '오늘 새벽 5시 수집이 끝났습니다'); await expect(head.locator('span')).toHaveAttribute('data-word', '05:00 시작, 05:51 끝');
  expect(await numbers()).toEqual(['새 광고 69건', '새 매물 42건', '잘 끝난 구역 2곳', '주소를 못 찾은 구역 1곳']); await expect(panel.locator('.edge-automation-card.disconnected')).toBeHidden();
  await panel.locator('.edge-automation-card[data-nv-run] summary').click(); await expect(panel.locator('.collection-run-items li')).toHaveCount(3); await expect(panel.locator('.collection-run-items')).toBeVisible();
  // No word of the machine is left on what is seen first.
  expect((await told(panel.locator('.collection-day-summary .collection-result-grid small'))).every(Boolean)).toBe(true); expect((await told(panel.locator('.collection-day-summary th'))).filter(Boolean).length).toBeGreaterThanOrEqual(9);
  const again = async (how, title, more) => { change = how; await head.getByRole('button', {name: '새로고침'}).click(); await expect(head.locator('strong')).toHaveAttribute('data-word', title); if (more) expect(await numbers()).toContain(more); };
  await again(run => Object.assign(run, {active: true, finishedAt: '', reportedAt: new Date().toISOString()}), '오늘 새벽 5시 수집을 하고 있습니다'); await again(run => Object.assign(run, {active: true, stale: true, finishedAt: ''}), '오늘 새벽 5시 수집이 멈춘 것 같습니다');
  await again((run, all) => { all.runs = []; }, '매일 하는 수집'); await expect(panel.locator('.nv-run')).toHaveCount(0); await expect(panel.locator('.edge-automation-card:not(.disconnected) p').first()).toBeVisible();
  await again(run => { run.items[2].status = 'failed'; }, '오늘 새벽 5시 수집이 끝났습니다', '실패한 구역 1곳'); expect(errors).toEqual([]);
});

test('the operations center is titled after its page, a phone shows all five, and only good news goes untold', async ({page}, info) => {
  await manage(page, info, 'dashboard'); const title = page.locator('#operationsCenterTitle'), tabs = page.locator('.operations-center-tabs button'), said = page.locator('#operationsCenterMessage');
  for (const [id, name] of [['Dashboard', '운영현황'], ['Collections', '수집현황'], ['Reviews', '매물검증'], ['History', '변경이력'], ['Users', '사용자 관리'], ['Dashboard', '운영현황']]) { await page.locator('#operationsTab' + id).click(); await expect(title).toHaveAttribute('data-word', name); }
  if (isPhone(info)) { const boxes = await tabs.evaluateAll(all => all.map(one => one.getBoundingClientRect()).map(({left, right, top}) => ({left, right, top}))); expect(new Set(boxes.map(one => Math.round(one.top))).size).toBe(1); expect(Math.min(...boxes.map(one => one.left))).toBeGreaterThanOrEqual(0); expect(Math.max(...boxes.map(one => one.right))).toBeLessThanOrEqual(page.viewportSize().width); }
  // The answers of the pages just left may write their own line in between: then once more.
  const tells = (text, shown) => expect(async () => expect(await seen(text)).toBe(shown)).toPass({timeout: 8000});
  const seen = async text => { await said.evaluate((node, value) => { node.textContent = value; }, text); await page.waitForTimeout(50); return said.evaluate(node => node.offsetHeight > 5 && getComputedStyle(node).clipPath === 'none'); };
  await tells('사용자 권한을 확인했습니다.', false); for (const text of ['사용자를 저장했습니다. 새 권한은 다음 요청부터 적용됩니다.', '불러오지 못했습니다.', '변경이력을 불러오는 중입니다.']) await tells(text, true);
});

test('going back shows each value now and before in one line, and sends only what is ticked', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /restoreListingHistory/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  await page.route(/action=listingHistoryRestorePreview/, async route => { const got = await route.fetch(), data = await got.json(); if (!/reopenCompleted=1/.test(route.request().url())) data.fields = [{field: 'monthly_rent', current: 80, target: 90, changedSinceHistory: false}, {field: 'deposit', current: 2000, target: 13000, changedSinceHistory: true}, {field: 'operating_memo', current: '', target: '조용한 자리', changedSinceHistory: false}]; await route.fulfill({response: got, json: data}); });
  const errors = await manage(page, info, 'history'), dialog = page.locator('#listingHistoryRestoreDialogV1'), row = dialog.locator('tbody tr'); await page.evaluate(() => restoreListingHistoryV1(90));
  await expect(dialog.locator('h3')).toHaveAttribute('data-word', '이전으로 되돌릴까요?'); await expect(dialog.locator('p').first()).toHaveAttribute('data-word', '예시빌딩 · 지금 값도 기록에 남습니다');
  expect(await told(row.nth(0).locator('pre'))).toEqual(['80만원', '90만원']); expect(await told(row.nth(1).locator('pre'))).toEqual(['2,000만원', '1억 3,000만원']); await expect(row.nth(1).locator('small')).toHaveAttribute('data-word', '그 뒤에 또 바뀜');
  expect((await row.nth(0).boundingBox()).height).toBeLessThan(70); await expect(row.locator('input:checked')).toHaveCount(2); await expect(dialog.locator('[data-result]')).toHaveAttribute('data-word', '그 뒤에 또 바뀐 칸은 직접 골라야 되돌립니다');
  await row.nth(0).locator('input').uncheck(); await row.nth(2).locator('input').uncheck(); await dialog.locator('[data-apply]').click(); await expect(dialog.locator('[data-result]')).toHaveText('복구할 항목을 하나 이상 선택하세요.'); await expect(dialog.locator('[data-result]')).not.toHaveAttribute('data-word'); expect(sent).toEqual([]);
  await row.nth(0).locator('input').check(); await dialog.locator('[data-apply]').click(); await expect.poll(() => sent.length).toBe(1); expect(sent[0].fields).toEqual(['monthly_rent']); expect(sent[0].expectedValues).toEqual({monthly_rent: 80});
  await page.evaluate(() => { document.getElementById('listingHistoryRestoreDialogV1')?.close(); return restoreListingHistoryV1(90, true); }); await expect(dialog.locator('h3')).toHaveAttribute('data-word', '계약완료를 해제할까요?'); await expect(dialog.locator('p').first()).toContainText('현재 임대조건과 메모는 유지됩니다'); await expect(dialog.locator('[data-apply]')).toHaveText('계약완료 해제'); expect(errors).toEqual([]);
});

test('the calculation of a new building says what it will tell, until it can', async ({page}, info) => {
  await open(page, info); await page.waitForFunction(() => window.openBuildCapacity); await page.evaluate(() => openBuildCapacity()); const dialog = page.locator('dialog.bc-dialog'), empty = dialog.locator('.bc-empty'); await expect(empty).toHaveAttribute('data-nv-first', '');
  const before = await empty.evaluate(node => getComputedStyle(node, '::before').content); if (isPhone(info)) expect(before).toBe('none'); else expect(before).toContain('주소를 넣고 조회하면 나옵니다');
  await dialog.locator('[name=land]').fill('100'); await expect(dialog.locator('[data-nv-first]')).toHaveCount(0);
});

test('the storeys of the register are there before the rest of it', async ({page}, info) => {
  const errors = await open(page, info), asked = []; let release; const rest = new Promise(done => { release = done; });
  await page.route(/action=buildingRegister/, async route => { const mode = new URL(route.request().url()).searchParams.get('mode'); asked.push(mode); if (mode === 'full') await rest; return route.fallback(); });
  await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(page.locator('#list .item').first()));
  await page.locator('#unifiedDetailDrawerV8').getByRole('button', {name: '대장', exact: true}).click();
  const modal = page.locator('#buildingRegisterModalV640'), rows = modal.locator('.reg-sheet table').first().locator('tbody tr'), zone = modal.locator('.reg-cell').filter({hasText: /^※?지역/});
  await expect(rows.nth(1)).toBeVisible(); await expect(zone.locator('b')).toHaveText('-'); expect(asked.sort()).toEqual(['floors', 'full']);
  // A part is not kept on this device as the whole register.
  expect(await page.evaluate(() => Object.values(localStorage).some(value => /"partial":true/.test(value) && /"floors":\[\{/.test(value)))).toBe(false);
  release(); await expect(zone.locator('b')).toHaveText('제2종일반주거지역'); await expect(modal.locator('#buildingRegisterRefreshV640')).toBeEnabled(); expect(errors).toEqual([]);
});

test('without a number the contact window leads to the field for it', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); const first = await idOf(page.locator('#list .item').first());
  await page.evaluate(id => { const item = allItems.find(one => one.propertyId === id); Object.assign(item, {landlordPhone: '', tenantPhone: '', phone: '', memo: '', contactListRaw: '', gongsilContactCountV8: 0, gongsilContactsV8: []}); openListContactPopupV654(encodeURIComponent('id:' + id)); }, first);
  const modal = page.locator('#listContactModalV654'), empty = modal.locator('.list-contact-empty-v654'), write = modal.getByRole('button', {name: '연락처 적기'});
  await expect(empty).toHaveAttribute('data-word', '아직 적어 둔 번호가 없습니다'); await expect(modal.locator('.list-contact-note-v654')).toBeHidden(); await page.screenshot({path: info.outputPath('contact-none.png')});
  await write.click(); await expect(modal).not.toHaveClass(/open/); await expect(page.locator('#peLandlordPhoneV630')).toBeFocused(); await page.screenshot({path: info.outputPath('contact-write.png')});
  // As soon as a number is known the window is the ordinary one again.
  await page.evaluate(() => closePropertyEditModalV630()); await page.evaluate(id => { window.extractListContactsV650 = () => [{role: '임', phone: normalizeListPhoneV650('010-1234-5678')}]; openListContactPopupV654(encodeURIComponent('id:' + id)); }, first);
  await expect(modal.locator('.list-contact-row-v654')).toHaveCount(1); await expect(write).toHaveCount(0); await expect(modal.locator('.list-contact-note-v654')).toBeVisible(); expect(errors).toEqual([]);
});

test('before the first folder the favourites say how to begin', async ({page}, info) => {
  const errors = await open(page, info); await page.waitForFunction(() => window.openUnifiedFavoritesV7 && window.JSV6ListStore); await page.evaluate(() => { JSV6ListStore.save('favorite', []); openUnifiedFavoritesV7(); });
  const dialog = page.locator('.unified-favorite-dialog-v7'), empty = dialog.locator('.unified-favorite-empty-v7'); await expect(empty.locator('strong')).toHaveAttribute('data-word', '아직 찜한 매물이 없습니다'); await expect(empty.locator('span')).toHaveAttribute('data-word', /하트를 누르면/);
  await page.waitForTimeout(300); await page.screenshot({path: info.outputPath('favourites-none.png')}); if (!isPhone(info)) expect((await dialog.boundingBox()).height).toBeLessThan(400);
  await page.locator('#unifiedFavoriteNameV7').fill('손님용'); await page.locator('#unifiedFavoriteAddV7').click(); await expect(empty).toHaveCount(0); await expect(dialog).not.toHaveAttribute('data-nv-begin'); if (!isPhone(info)) await expect.poll(async () => (await dialog.boundingBox()).height).toBeGreaterThan(480);
  expect(errors).toEqual([]);
});

test('the memo of a row reads well, and a part of the rows ticked shows a line', async ({page}, info) => {
  await open(page, info); await showList(page, info);
  await page.locator('#list .item button:visible', {hasText: '메모'}).first().click(); const panel = page.locator('#list .item-memo-panel:visible').first(); await expect(panel).toBeVisible();
  expect(await panel.locator('.item-memo-content').evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBe(15); for (const button of await panel.locator('.item-memo-actions button').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(36);
  await page.locator('#list .item-head-select-v650 input').nth(1).click(); const master = page.locator('.list-master-select input'); expect(await master.evaluate(node => node.indeterminate)).toBe(true); await page.screenshot({path: info.outputPath('memo.png')});
  if (!isPhone(info)) expect(await page.locator('#listToolbar .list-master-checkmark').evaluate(node => getComputedStyle(node).backgroundImage)).toContain('M5 10h10');
});

test('the open map tools stand under two headings', async ({page}, info) => {
  await open(page, info); await showMap(page, info); const heads = page.locator('.nv-tools-head'); if (!isPhone(info)) { await expect(heads.first()).toBeHidden(); return; }
  await expect(heads.first()).toBeHidden(); await page.locator('.nv-tools-btn').click(); await expect(heads.first()).toBeVisible();
  const order = () => page.locator('#mapQuickTools').evaluate(box => [...box.querySelectorAll('.nv-tools-head, .map-quick-tool-btn, .map-quick-popover')].filter(one => one.offsetWidth && !one.matches('.nv-tools-btn')).map(one => { const at = one.getBoundingClientRect(); return {name: one.dataset.word || one.querySelector('span')?.textContent.trim() || '', top: at.top, left: at.left, right: at.right}; }).sort((a, b) => Math.round(a.top) - Math.round(b.top) || a.left - b.left));
  expect((await order()).map(one => one.name)).toEqual(['지도', '보기', '지도 종류', '로드뷰', '측정', '현위치', '사무실', '주변 정보', '주차장', '트램/지하철', '학군', '최근 영업신고', '담배 판매점', '복권 판매점', '더보기']);
  await page.screenshot({path: info.outputPath('tools-open.png')}); const box = await page.locator('.map-quick-tools-inner').boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  await page.locator('#mapQuickViewBtn').click(); await expect(page.locator('#mapQuickPopoverView')).toBeVisible(); await page.screenshot({path: info.outputPath('tools-view.png')}); await page.locator('#mapMoreBtnV249').click(); await expect(page.locator('#detailBtn')).toBeVisible(); await page.screenshot({path: info.outputPath('tools-more.png')});
});

test('what is kept off the map and the old records are told in plain words', async ({page}, info) => {
  let late = false; await page.route(/action=operationsRetentionStatus/, async route => { const got = await route.fetch(), data = await got.json(); if (late) Object.assign(data.lastReport, {ok: false, error: '최근 자동 정리에 실패했습니다.'}); await route.fulfill({response: got, json: data}); });
  const errors = await manage(page, info, 'collections'), panel = page.locator('#operationsCollectionsPanel'), box = panel.locator('.operations-quality-box'), card = box.locator('.operations-quality-item:visible'), old = panel.locator('.operations-retention-box');
  await expect(box.locator('strong').first()).toHaveAttribute('data-word', '한 번 확인할 매물');
  expect(await told(card.locator(':scope > p'))).toEqual([expect.stringMatching(/ · 보증금 3,000만원 \/ 월세 90만원$/), '공실박스 광고에서 월세가 0원으로 들어왔습니다']); await expect(card.locator(':scope > button')).toHaveAttribute('data-word', '광고 보고 확인하기');
  await expect(old.locator('.nv-kept')).toHaveAttribute('data-word', /^잘 돌고 있습니다/); await expect(old.locator('p:not(.nv-kept):visible')).toHaveCount(0); await box.scrollIntoViewIfNeeded(); await page.screenshot({path: info.outputPath('kept.png')});
  await old.locator('.nv-kept-more').click(); expect(await old.locator('p:not(.nv-kept):visible').count()).toBeGreaterThan(3); await old.scrollIntoViewIfNeeded(); await page.screenshot({path: info.outputPath('kept-open.png')});
  // A failure is never folded away.
  late = true; await panel.locator('.collection-toolbar').first().getByRole('button', {name: '새로고침'}).click(); await expect(old.locator('.nv-kept')).toHaveAttribute('data-word', /^확인이 필요합니다/); await expect(old).toContainText('최근 자동 정리에 실패했습니다.'); await expect(old.locator('p:not(.nv-kept):visible').first()).toBeVisible();
  await card.locator(':scope > button').click(); await expect(page.locator('#operationsQualityDialog')).toBeVisible(); expect(errors).toEqual([]);
});

test('an error of the collectors goes once their numbers came, and no other error does', async ({page}, info) => {
  let fail = false; await page.route(/action=collectionStatus(?:&|$)/, route => fail ? route.fulfill({status: 503, json: {ok: false, message: '잠시 연결되지 않았습니다.'}}) : route.fallback());
  await manage(page, info, 'collections'); const said = page.locator('#operationsCenterMessage'), again = page.locator('#operationsCollectionsPanel .collection-toolbar').first().getByRole('button', {name: '새로고침'}), quiet = () => expect(said).toHaveAttribute('data-nv-quiet', '');
  await quiet(); fail = true; await again.click(); await expect(said).not.toHaveAttribute('data-nv-quiet'); const words = await said.textContent(); expect(words).not.toBe('');
  const ask = () => page.evaluate(() => JSDataAccessV6.read('collectionStatus', {}, {errorMessage: '자료를 불러오지 못했습니다.'}).then(() => 1, () => 0));
  fail = false; expect(await ask()).toBe(1); await quiet(); await expect(said).toHaveText(words);
  // Failing again it is told again, and what another page says stays.
  fail = true; await again.click(); await expect(said).not.toHaveAttribute('data-nv-quiet'); await said.evaluate(node => { node.textContent = '저장하지 못했습니다.'; }); fail = false; await ask(); await expect(said).not.toHaveAttribute('data-nv-quiet');
});

test('listings to look at once more stand in three lists', async ({page}, info) => {
  const errors = await manage(page, info, 'collections'), box = page.locator('#operationsCollectionsPanel .operations-quality-box'), cards = box.locator('.operations-quality-item:visible'), list = name => box.locator('.nv-holds [data-list=' + name + ']');
  await expect(box.locator('.nv-holds button')).toHaveCount(3); expect(await told(box.locator('.nv-holds button'))).toEqual(['지도에서 뺀 매물 1', '지도에 보이는 매물 1', '확인을 마친 것 5']); await expect(box.locator('select')).toBeHidden();
  await expect(list('off')).toHaveAttribute('aria-pressed', 'true'); await expect(cards).toHaveCount(1); const first = await told(cards.locator(':scope > b'));
  await list('shown').click(); await expect(list('shown')).toHaveAttribute('aria-pressed', 'true'); await expect(cards).toHaveCount(1); expect(await told(cards.locator(':scope > b'))).not.toEqual(first);
  await list('done').click(); await expect(cards).toHaveCount(5); await expect(list('done')).toHaveAttribute('aria-pressed', 'true'); await expect(list('done')).toBeFocused(); await expect(cards.locator(':scope > button')).toHaveCount(0);
  await expect(cards.first().locator('p[data-word$="확인을 마쳤습니다"]')).toBeVisible(); await expect(cards.last().locator('p[data-word$="확인에서 뺐습니다"]')).toBeVisible(); await page.screenshot({path: info.outputPath('holds-done.png')});
  await list('off').click(); await expect(cards).toHaveCount(1); expect(await told(cards.locator(':scope > b'))).toEqual(first); for (const button of await box.locator('.nv-holds button').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(errors).toEqual([]);
});

test('a longer queue never says that a list is empty while the next page may hold some', async ({page}, info) => {
  await page.route(/action=operationsQualityHolds/, async route => { const got = await route.fetch(), data = await got.json(); if (data.state === 'open') { data.rows = data.rows.filter(row => row.blocksPublication); data.total = 53; Object.assign(data.summary, {openBlocking: 50, openNonBlocking: 3}); } await route.fulfill({response: got, json: data}); });
  await manage(page, info, 'collections'); const box = page.locator('#operationsCollectionsPanel .operations-quality-box'); await box.locator('[data-list=shown]').click();
  await expect(box.locator('.nv-holds-none')).toHaveAttribute('data-word', /이 쪽에는 없습니다/); await expect(box.locator('.nv-holds-none')).toBeVisible(); await expect(box.getByRole('button', {name: '다음', exact: true})).toBeVisible();
});

test('looking at the advertisement goes in three steps and sends what was seen', async ({page}, info) => {
  const errors = await manage(page, info, 'collections'), card = page.locator('#operationsCollectionsPanel .operations-quality-item:visible'); await card.locator(':scope > button').click();
  const dialog = page.locator('#operationsQualityDialog'), form = dialog.locator('form'), submit = form.locator('button[type=submit]'); await expect(dialog).toBeVisible(); await expect(form.locator('.nv-hold-now')).toHaveAttribute('data-price', '지금 적힌 값: 보증금 3,000만원 / 월세 90만원'); await expect(submit).toHaveAttribute('data-word', '지도에 다시 보이기');
  expect(await form.locator('select').inputValue()).toMatch(/original$/); await page.screenshot({path: info.outputPath('hold.png')});
  await page.evaluate(() => { window.open = (...given) => { window.openedAd = given; }; }); await form.getByRole('button', {name: '고른 광고 새 창으로 열기'}).click(); expect(await page.evaluate(() => window.openedAd)).toEqual([expect.stringMatching(/original$/), '_blank', 'noopener,noreferrer']);
  // Nothing goes out before the person has said everything.
  let sent = null; await page.route('**/api/data*', async route => { const body = route.request().method() === 'POST' ? route.request().postData() || '' : ''; if (/resolveOperationsQualityHold/.test(body)) sent = body; await route.fallback(); });
  await submit.click(); await expect(dialog).toBeVisible(); expect(sent).toBeNull();
  await form.locator('[name=deposit]').fill('3000'); await form.locator('[name=monthlyRent]').fill('90'); await form.locator('textarea').fill('광고를 열어 보니 월세 90만원이 맞습니다'); await form.locator('[name=confirmed]').check();
  const box = await dialog.boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width); expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await submit.click(); await expect.poll(() => sent).not.toBeNull(); expect(sent).toContain('3000'); expect(errors).toEqual([]);
});

test('without an advertisement to open the window says why it cannot be finished', async ({page}, info) => {
  await page.route(/action=operationsQualityHolds/, async route => { const got = await route.fetch(), data = await got.json(); data.rows.forEach(row => row.sources.forEach(source => { source.active = false; })); await route.fulfill({response: got, json: data}); });
  await manage(page, info, 'collections'); await page.locator('#operationsCollectionsPanel .operations-quality-item:visible > button').click(); const form = page.locator('#operationsQualityReviewForm');
  await expect(form.locator('.nv-hold-steps + p')).toHaveAttribute('data-word', /확인을 마칠 수 없습니다/); await expect(form.locator('.nv-hold-open')).toBeDisabled();
});

test('listings whose advertisement went away tell place and price first', async ({page}, info) => {
  const errors = await manage(page, info, 'dashboard'); await page.evaluate(() => openTransactionCandidates()); const box = page.locator('#operationsTransactionCandidatesV1'), card = box.locator('article').first(), button = card.locator('.operations-transaction-summary-v2 > button'), line = card.locator('.operations-transaction-summary-text-v2 small');
  await expect(box.locator('header strong')).toHaveAttribute('data-word', '거래된 것 같은 매물 2'); await expect(box.locator(':scope > p:visible')).toHaveCount(0); await expect(line).toHaveAttribute('data-price', /^보증금 [\d,억 ]+만원 \/ 월세 [\d,]+만원$/); await expect(line).toHaveAttribute('data-word', /평 · .+ · 내려간 광고 1개, 아직 있는 광고 1개$/);
  const gap = await card.locator('.operations-transaction-summary-text-v2').evaluate(node => { const top = part => node.querySelector(':scope > ' + part).getBoundingClientRect().top; return top('small') - top('span'); }); expect(gap).toBeGreaterThan(0); await expect(button).toHaveAttribute('data-word', '매물 보기'); await box.scrollIntoViewIfNeeded(); await page.screenshot({path: info.outputPath('gone.png')});
  await button.click(); await expect(card).toHaveClass(/expanded/); await expect(card.locator('.operations-transaction-original-v3 button')).toHaveAttribute('data-word', '광고 열기'); await expect(card.locator('.operations-transaction-original-v3 > p').last()).toHaveAttribute('data-word', /계약됐는지는 확인해야 합니다$/); await expect(card.locator('.operations-transaction-terms-v2:visible')).toHaveCount(1); await page.screenshot({path: info.outputPath('gone-open.png')});
  expect(errors).toEqual([]);
});

test('the history of one listing tells its address and what changed', async ({page}, info) => {
  const errors = await manage(page, info, 'reviews'), place = await page.evaluate(() => { const item = allItems[0]; openPropertyTimeline(item.propertyId); return item.address; }), modal = page.locator('#propertyTimelineModal'), cards = modal.locator('.property-timeline-item');
  await expect(cards).toHaveCount(2); await expect(modal.locator('h3')).toHaveAttribute('data-word', place + ' 바뀐 기록'); expect(await told(cards.locator(':scope > b'))).toEqual(['매물을 고쳤습니다', '처음 들어온 날']);
  const change = cards.first().locator(':scope > div'); await expect(change).toHaveAttribute('data-before', '90만원'); await expect(change).toHaveAttribute('data-after', '80만원'); await expect(cards.last().locator(':scope > small')).toHaveAttribute('data-word', /^\d+월 \d+일 \d\d:\d\d · 네이버 광고$/);
  await page.waitForTimeout(300); await page.screenshot({path: info.outputPath('time.png')});
  // A listing that is not among those on the map is told by the card it was opened from, or by no address at all.
  await page.evaluate(() => openPropertyTimeline('NOT-HERE')); await expect(modal.locator('h3')).toHaveAttribute('data-word', '바뀐 기록'); expect(errors).toEqual([]);
});

test('on a phone the four numbers stand two by two', async ({page}, info) => {
  await manage(page, info, 'dashboard'); if (!isPhone(info)) return; const cards = page.locator('.operations-stat-card:not([data-nv-todo])'); await expect(cards).toHaveCount(4);
  const at = await cards.evaluateAll(all => all.map(one => { const box = one.getBoundingClientRect(); return {x: Math.round(box.x), y: Math.round(box.y), right: box.right, bottom: box.bottom, wide: one.scrollWidth <= one.clientWidth}; }));
  expect(new Set(at.map(one => one.x)).size).toBe(2); expect(new Set(at.map(one => one.y)).size).toBe(2); expect(at.every(one => one.wide && one.right <= page.viewportSize().width)).toBe(true); await page.screenshot({path: info.outputPath('numbers.png')});
  // Six digits fit as well.
  await cards.first().locator('strong').evaluate(node => { node.textContent = '215,014'; }); expect(await cards.first().evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test('what a collector brought is four numbers, and the rest on asking', async ({page}, info) => {
  const errors = await manage(page, info, 'collections'), card = page.locator('.collection-source-card').nth(1), shown = card.locator('.collection-result-grid > div:visible'), more = card.locator('.nv-source-more');
  await expect(shown).toHaveCount(4); expect(await told(shown.locator('small'))).toEqual(['새 광고', '새 매물', '내려간 광고']); await expect(card.locator('.nv-source-check')).toHaveAttribute('data-value', /^[1-9]/); await expect(card.locator(':scope > p')).toHaveAttribute('data-late', '끝까지 보지 못했습니다'); await expect(page.locator('.collection-source-card').first().locator(':scope > p')).not.toHaveAttribute('data-late');
  // Everything the person has to look at is in that one number.
  const parts = await card.locator('.collection-result-grid > :is(.review, .fail) > b').allTextContents(); expect(parts.reduce((sum, one) => sum + Number(one.replace(/,/g, '')), 0)).toBe(Number((await card.locator('.nv-source-check').getAttribute('data-value')).replace(/,/g, '')));
  await more.click(); await expect(more).toHaveAttribute('aria-expanded', 'true'); expect(await shown.count()).toBeGreaterThan(10); await card.scrollIntoViewIfNeeded(); await page.screenshot({path: info.outputPath('source-open.png')});
  // It stays open when the numbers are read again.
  await page.locator('#operationsCollectionsPanel .collection-toolbar').first().getByRole('button', {name: '새로고침'}).click(); await page.waitForTimeout(700); await expect(more).toHaveAttribute('aria-expanded', 'true'); await more.click(); await expect(shown).toHaveCount(4); expect(errors).toEqual([]);
});

test('the window of attachments says what belongs there, and shows the files that are', async ({page}, info) => {
  await open(page, info); await page.evaluate(() => { const tab = document.querySelector('[data-market-v249=building_sale]'); if (tab && tab.offsetWidth) return tab.click(); const box = document.querySelector('.jsm-search-v1 select'); box.value = 'building_sale'; box.dispatchEvent(new Event('change', {bubbles: true})); }); await expect(page.locator('#list .item.listing-building-card-v5').first()).toBeAttached();
  const dialog = page.locator('#listingAttachmentsDialogV181'), add = dialog.locator('[data-add]');
  // The list is drawn once more just after the market was changed; a press in that moment is made again.
  await expect(async () => { if (!await dialog.isVisible()) await page.locator('#list .item button', {hasText: '첨부'}).nth(4 + info.retry).evaluate(node => node.click()); await expect(dialog).toBeVisible({timeout: 1500}); }).toPass({timeout: 15000});
  await expect(dialog.locator('.attachment-empty-v181')).toHaveAttribute('data-word', '아직 올린 자료가 없습니다'); await expect(add).toBeVisible(); await expect(dialog.locator('.attachment-toolbar-v181 button:visible')).toHaveCount(1); await page.screenshot({path: info.outputPath('files-none.png')});
  const close = await dialog.locator('[data-close]').boundingBox(); expect(close.width).toBeGreaterThanOrEqual(44); expect(close.height).toBeGreaterThanOrEqual(44);
  const box = await dialog.locator('[data-files]').boundingBox(), button = await add.boundingBox(); expect(button.y).toBeGreaterThan(box.y); expect(button.y + button.height).toBeLessThan(box.y + box.height);
  const choosing = page.waitForEvent('filechooser'); await add.click(); await (await choosing).setFiles({name: '도면.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')});
  await expect(dialog.locator('.attachment-file-v181')).toHaveCount(1); await expect(dialog).not.toHaveAttribute('data-nv-none'); await page.waitForTimeout(300); await page.screenshot({path: info.outputPath('files-one.png')});
  const file = await dialog.locator('.attachment-file-v181').boundingBox(), after = await add.boundingBox(); expect(after.y + after.height).toBeLessThanOrEqual(file.y); expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test('changing several listings says how many and what each state means', async ({page}, info) => {
  await open(page, info); if (isPhone(info)) await page.locator('[data-mobile-view="list"]').click(); await page.evaluate(() => [...document.querySelectorAll('#list .item .action-select-check')].slice(0, 3).forEach(one => one.click())); await page.evaluate(() => document.querySelector('.selection-bulk-btn').click());
  const dialog = page.locator('dialog.lease-popup-v283[open]'), hold = dialog.locator('[data-state-v283="보류"]'); await expect(dialog.locator('h2')).toHaveAttribute('data-word', '3개 상태 바꾸기'); await expect(hold).toHaveAttribute('data-more', '잠시 미뤄 두는 매물'); await expect(dialog.locator('[data-state-v283="확인"]')).toHaveAttribute('data-more', '직접 보고 온 매물'); await page.screenshot({path: info.outputPath('several.png')});
  await hold.click(); await expect(dialog.locator('h2')).toHaveText('보류 사유 선택'); await expect(dialog.locator('h2')).toHaveAttribute('data-word', '왜 미뤄 두나요?');
});

test('without a list of visits the window tells how to make one', async ({page}, info) => {
  await page.route(/scope=visitSession/, route => route.request().method() === 'GET' ? route.fulfill({json: {ok: true, found: false, version: 0}}) : route.fallback()); await open(page, info); await page.waitForFunction(() => window.startAiVisitPreview && window.JSV6ListStore && window.JSAiVisitV6); await page.evaluate(() => { JSV6ListStore.load = () => []; startAiVisitPreview(); }); const modal = page.locator('#aiVisitLauncherModal'), go = modal.locator('.nv-visit-go');
  await expect(modal.locator('.aiv-modal-title')).toHaveAttribute('data-word', '임장 시작하기'); await expect(modal.locator('.aiv-empty strong')).toHaveAttribute('data-word', '아직 만든 임장목록이 없습니다'); await page.screenshot({path: info.outputPath('visit-none.png')});
  await go.click(); await expect(modal.locator('.aiv-empty')).toBeHidden(); await expect(page.locator('#list .item').first()).toBeVisible();
  // What it says is right: a folder of saved listings is what can be visited.
  await page.evaluate(() => { const item = allItems[0]; JSV6ListStore.load = () => [{id: 'F1', name: '봉명동 손님', itemKeys: ['property:' + item.propertyId]}]; startAiVisitPreview(); }); await expect(modal).toContainText('봉명동 손님'); await expect(go).toHaveCount(0); await expect(modal.locator('.aiv-modal-subtitle')).toHaveAttribute('data-word', '어느 폴더로 갈까요?');
});

test('the prices an advertisement had are asked for in plain words', async ({page}, info) => {
  await open(page, info); await page.evaluate(() => { const tab = document.querySelector('[data-market-v249=building_sale]'); if (tab && tab.offsetWidth) return tab.click(); const box = document.querySelector('.jsm-search-v1 select'); box.value = 'building_sale'; box.dispatchEvent(new Event('change', {bubbles: true})); }); await expect(page.locator('#list .item.listing-building-card-v5').first()).toBeAttached(); await page.evaluate(() => JSUnifiedListingsV8.toggleCardDetail(document.querySelector('#list .item').dataset.propertyId)); const drawer = page.locator('#unifiedDetailDrawerV8'), box = drawer.locator('.sale-asking-history-v9'), ask = box.locator('[data-history-load]');
  await expect(box).toHaveAttribute('data-nv-plain', ''); await box.evaluate(node => { for (let one = node; one; one = one.parentElement) if (one.tagName === 'DETAILS') one.open = true; });
  await expect(drawer.locator('.building-more-v183 > summary')).toHaveAttribute('data-word', '검토서 · 값이 바뀐 기록'); await expect(ask).toHaveAttribute('data-word', '매매가 기록 보기'); await box.scrollIntoViewIfNeeded(); await page.screenshot({path: info.outputPath('prices.png')});
  await ask.click(); await expect(box.locator('[data-history-status]')).toHaveAttribute('data-word', /^모아 둔 기록/); await page.screenshot({path: info.outputPath('prices-told.png')});
});

const widths = page => page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
const inside = async page => { const [all, view] = await widths(page); expect(all).toBeLessThanOrEqual(view); };

test('the sheet of a sale starts with the place and the price, and paper gets no advice for the screen', async ({page}, info) => {
  const errors = await open(page, info); await toMarket(page, info, 'building_sale'); await showList(page, info); await expect(cards(page).first()).toBeVisible();
  await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), await idOf(cards(page).first())); await page.locator('#unifiedDetailDrawerV8 [data-sale-action="report"]').evaluate(one => one.click());
  const dialog = page.locator('#saleWorkbenchDialogV1'), print = dialog.getByRole('button', {name: '인쇄하기'}), place = dialog.locator('article > header > p'), price = dialog.locator('article > header > strong'); await expect(print).toBeVisible();
  expect((await print.boundingBox()).height).toBeGreaterThanOrEqual(44); expect((await place.boundingBox()).y).toBeLessThan((await price.boundingBox()).y); expect((await price.boundingBox()).y).toBeLessThan((await dialog.locator('h4').first().boundingBox()).y);
  // Only one wording of a line is seen; the words of the app stay in the page.
  await expect(dialog.locator('.sale-report-controls-v8 label[data-word]')).toHaveCSS('font-size', '0px'); await expect(dialog.locator('.sale-report-controls-v8 label[data-word]')).toHaveAttribute('data-word', '내가 적어 둔 메모도 넣기'); await expect(dialog.locator('[data-report-status]')).toBeHidden();
  await expect(dialog.locator('dt').first()).toHaveText('광고 대지면적'); await expect(dialog.locator('dt').first()).toHaveAttribute('data-word', '대지면적'); await inside(page); await page.screenshot({path: info.outputPath('sheet.png')});
  await dialog.locator('[data-report-include-note]').check(); await expect(dialog.locator('[data-report-status]')).toBeVisible(); await expect(dialog.locator('[data-report-status]')).toContainText('메모');
  await page.emulateMedia({media: 'print'}); await expect(print).toBeHidden(); await expect(dialog.locator(':scope > header')).toBeHidden(); await expect(place).toBeVisible(); await expect(dialog.locator('[data-nv-none]').first()).toBeHidden(); expect(errors).toEqual([]);
});

test('the official price of a lot is one sentence, right for a rise, a fall and no change', async ({page}, info) => {
  let last = 0; await page.route(/action=saleLandPriceHistory/, async route => { const got = await route.fetch(), data = await got.json(), all = data.records, before = all.at(-2).wonPerM2; if (last) all.at(-1).wonPerM2 = before * last; await route.fulfill({response: got, json: data}); });
  const errors = await open(page, info); await toMarket(page, info, 'land_sale'); await showList(page, info); const box = page.locator('.nv-land-price'), says = box.locator('.nv-lot-says'), list = await cards(page).evaluateAll(all => all.slice(0, 3).map(one => one.dataset.propertyId));
  for (const [index, [times, words]] of [[0, /^2026년 1월 기준 평당 (?:약 [\d,]+만원|[\d,]+원) 1년 전보다 +[\d.]+% 올랐고, +2017년보다 +[\d.]+% 올랐습니다$/], [.9, /1년 전보다 +10% 내렸고, /], [1, /1년 전보다 +그대로이고, /]].entries()) {
    last = times; await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), list[index]); await expect(says).toHaveAttribute('aria-label', words); await expect(box.locator('.land-history-summary-v39')).toBeHidden();
  }
  if (isPhone(info)) { await expect(box.locator('.land-history-plot-v39')).toBeHidden(); await box.locator('.nv-lot-more').click(); await expect(box.locator('.nv-lot-more')).toHaveAttribute('aria-expanded', 'true'); }
  await expect(box.locator('[data-history-selection]')).toHaveAttribute('data-word', '그래프를 누르면 그해 금액이 나옵니다'); await box.locator('circle').last().focus(); await expect(box.locator('[data-history-selection]')).toHaveAttribute('data-word', /^2026년 1월 · 평당 [\d,.]+원 · 1년 전과 같음$/);
  await box.getByRole('button', {name: '㎡'}).click(); await expect(says).toHaveAttribute('aria-label', /기준 1㎡에 /); const note = box.locator('.land-history-note-v39'); await expect(note).toBeHidden(); await box.locator('summary').click(); await expect(note).toBeVisible(); await inside(page); expect(errors).toEqual([]);
});

test('the reason of a hold says what to write, goes back, and saves what was written', async ({page}, info) => {
  const errors = await open(page, info), sent = []; await page.evaluate(() => { window.__held = []; const save = window.JSQueryListingsV152; if (save) save.setSelectedStateV225 = async (...all) => { window.__held.push(all[0], all[2], all[3] && all[3].text); return true; }; window.markSelectedVerificationV160 = async (...all) => { window.__held.push(all[0], all[2], all[3] && all[3].text); return true; }; });
  await page.locator('#list .lease-state-button-v283[data-state-v283="미확인"]').first().click(); const dialog = page.locator('dialog.lease-popup-v283'); await dialog.locator('[data-state-v283="보류"]').click();
  await expect(dialog.locator('h2')).toHaveAttribute('data-word', '왜 미뤄 두나요?'); await dialog.getByRole('button', {name: '직접 적기'}).click(); const text = dialog.locator('textarea'), save = dialog.getByRole('button', {name: '보류로 저장'}); await expect(text).toHaveAttribute('placeholder', /^예: /); await expect(text).toBeFocused();
  expect((await save.boundingBox()).height).toBeGreaterThanOrEqual(44); await page.screenshot({path: info.outputPath('hold.png')}); await dialog.getByRole('button', {name: '뒤로'}).click(); await dialog.getByRole('button', {name: '직접 적기'}).click();
  await text.fill('다음 주에 통화'); await save.click(); await expect(dialog).toHaveCount(0); expect(await page.evaluate(() => window.__held)).toEqual(['보류', 'other', '다음 주에 통화']); expect(sent).toEqual([]); expect(errors).toEqual([]);
});

test('one day of the collectors is four numbers and a table with each district under its own name', async ({page}, info) => {
  let change = () => {}; await page.route(/action=collectionStatus(?:&|$)/, async route => { const got = await route.fetch(), data = await got.json(); change(data); await route.fulfill({response: got, json: data}); });
  change = data => { data.daySummary.districtCoverage.push({source: '당근', districts: ['서구', '유성구', '중구', '동구', '대덕구'].map((district, n) => ({district, state: ['attention', 'scope-only', 'missing', 'complete', 'missing'][n]}))});
    Object.assign(data.sources[1], {completionIssues: ['주소 미확인 33건', '정확한 주소 미제공 · 지도 등록 보류 33건', 'D1_ERROR: D1 DB is overloaded', '모르는 까닭'], guidance: '정확한 주소가 확인될 때까지 지도 등록을 보류합니다. 원본에서 주소가 확인되면 검수해 주세요.'}); };
  const errors = await manage(page, info, 'collections'), box = page.locator('.collection-day-summary'), grid = box.locator('.collection-result-grid'); await expect(grid.locator(':scope > div:visible')).toHaveCount(4);
  await box.getByRole('button', {name: '날짜별 나머지 숫자 보기'}).click(); expect(await grid.locator(':scope > div:visible').count()).toBeGreaterThan(10); await box.getByRole('button', {name: '날짜별 숫자 접기'}).click();
  // Every word stands in the column of its own district.
  const rows = await box.locator('.nv-day-seen [role="row"]').evaluateAll(all => all.map(row => [...row.children].filter(one => one.dataset.word).map(one => { const at = one.getBoundingClientRect(); return [one.dataset.word, Math.round(at.left + at.width / 2)]; })));
  expect(rows.map(row => row.map(one => one[0]))).toEqual([['서구', '유성구', '중구', '동구', '대덕구'], ['네이버', '다 봄', '다 봄', '다 봄', '기록 없음', '기록 없음'], ['당근', '덜 봄', '일부만 봄', '기록 없음', '다 봄', '기록 없음']]);
  for (const row of rows.slice(1)) row.slice(1).forEach((one, at) => expect(Math.abs(one[1] - rows[0][at][1])).toBeLessThanOrEqual(2));
  const runs = box.locator('.collection-table-wrap'); await expect(runs).toBeHidden(); await box.getByRole('button', {name: '수집 기록 하나씩 보기'}).click(); await expect(runs).toBeVisible(); await inside(page); await page.screenshot({path: info.outputPath('day.png')});
  await expect(page.locator('.collection-source-card').nth(1).locator(':scope > p')).toHaveAttribute('data-word', /\n주소를 알 수 없어 지도에 못 올린 광고 33건\n그때 서버가 붐볐습니다\n모르는 까닭\n주소를 알게 되면 지도에 올립니다$/);
  // A run with a warning is seen without asking for it.
  await box.getByRole('button', {name: '수집 기록 접기'}).click(); await expect(runs).toBeHidden(); change = data => { data.daySummary.items[0].anomaly = '평소보다 광고가 크게 줄었습니다'; }; await page.locator('#operationsCollectionsPanel .collection-toolbar').first().getByRole('button', {name: '새로고침'}).click(); await expect(runs).toBeVisible(); await expect(runs).toContainText('평소보다'); expect(errors).toEqual([]);
});

test('the conditions on a phone say what to write, and their button how many listings are left', async ({page}, info) => {
  if (!isPhone(info)) return;
  // The preview sends no catalog of the figures; the real service does.
  await page.route('**/api/data?*action=listingQuery*', async route => {
    const answer = await route.fetch(), packet = await answer.json(), at = name => packet.fields ? packet.fields.indexOf(name) : -1;
    if (packet.rows && packet.completeQuery && !packet.numericCatalogV177 && at('queryMatchedOriginalCountV152') >= 0) packet.numericCatalogV177 = {version: 177, format: 'row-deltas-v177', complete: true, revision: packet.revision, marketV215: JSON.parse(new URL(route.request().url()).searchParams.get('spec')).mode,
      groups: packet.rows.filter(row => row[at('queryMatchedOriginalCountV152')] > 1).map(row => [row[at('propertyId')], Array.from({length: row[at('queryMatchedOriginalCountV152')]}, (_, one) => [[at('queryMatchedOriginalCountV152'), 1], ...(one ? [[at('querySelectedOriginalIdV152'), row[at('querySelectedOriginalIdV152')] + '-' + one]] : [])])])};
    await route.fulfill({response: answer, json: packet});
  });
  const errors = await open(page, info), sheet = page.locator('#v6DetailSheetPortal'), finish = sheet.locator('.js-phone-filter-apply'), badge = page.locator('#mapListingCountV825'), left = async () => Number(await badge.getAttribute('data-listing-count'));
  await expect.poll(() => page.evaluate(() => JSQueryListingsV152.canApplyLeaseRangesV308({maxRent: '100'}))).toBe(true);
  await page.evaluate(() => toggleDetailFilter()); await expect(sheet).toHaveClass(/open/);
  expect(await sheet.locator('.v6-detail-sheet-row input:visible').evaluateAll(all => all.map(one => one.placeholder))).toEqual(['얼마부터', '얼마까지', '얼마부터', '얼마까지', '얼마부터', '얼마까지', '몇 평부터', '몇 평까지', '몇 층부터', '몇 층까지', '예: 식당, 카페']);
  const all = await left(); await expect(finish).toHaveAttribute('data-word', '매물 ' + all + '개 보기');
  // The number of a draft is the number that is there once it is applied; the draft itself changes nothing.
  await sheet.locator('#v6DetailSheet_maxRent').fill('100'); await expect(finish).not.toHaveAttribute('data-word', '매물 ' + all + '개 보기'); await expect(finish).toHaveAttribute('data-word', /^매물 [\d,]+개 보기$/); const said = Number((await finish.getAttribute('data-word')).replace(/\D/g, ''));
  expect(said).toBeLessThan(all); expect(await left()).toBe(all); await expect(page.locator('#maxRent')).toHaveValue('');
  // What cannot be counted gets no number.
  await sheet.locator('#v6DetailSheet_minRent').fill('200'); await expect(finish).toHaveAttribute('data-word', '조건에 맞는 매물 보기'); await page.waitForTimeout(400); await expect(finish).toHaveAttribute('data-word', '조건에 맞는 매물 보기');
  await sheet.locator('#v6DetailSheet_minRent').fill(''); await expect(finish).toHaveAttribute('data-word', '매물 ' + said + '개 보기'); await finish.click(); await expect(sheet).not.toHaveClass(/open/); await expect.poll(left).toBe(said);
  await page.evaluate(() => toggleDetailFilter()); await sheet.getByRole('button', {name: '모두 지우기'}).click(); await expect(finish).toHaveAttribute('data-word', '매물 ' + all + '개 보기'); expect(await left()).toBe(said); await finish.click(); await expect.poll(left).toBe(all);
  expect(errors).toEqual([]);
});

test('the window of one condition says its name once and the chosen range large', async ({page}, info) => {
  const errors = await open(page, info); await page.locator('#leaseMapFiltersV308 button').filter({hasText: '보증금'}).first().click(); const panel = page.locator('#leaseMapFilterPanelV308');
  await expect(panel.getByText('보증금', {exact: true})).toHaveCount(2); await expect(panel.locator('strong:visible')).toHaveCount(1);
  expect(await panel.locator('[data-range-value]').evaluate(one => parseFloat(getComputedStyle(one).fontSize))).toBeGreaterThanOrEqual(20); expect(await panel.locator('.lease-filter-range-v308').evaluate(one => getComputedStyle(one).borderTopWidth)).toBe('0px');
  // Larger letters of the scale do not run into each other.
  expect(await panel.locator('.lease-filter-ticks-v308 span').evaluateAll(all => all.map(one => one.getBoundingClientRect()).every((box, at, boxes) => !at || box.left >= boxes[at - 1].right))).toBe(true); expect(errors).toEqual([]);
});

test('a new sale has short names with the unit inside each field, and a lot is asked for as a lot', async ({page}, info) => {
  const errors = await open(page, info); await page.evaluate(() => openQuickAddModal()); const box = page.locator('#qaSaleFieldsV1'), mode = {selectOption: async value => { await page.locator('.nv-add-kinds [data-kind="' + value + '"]').click(); await expect(page.locator('#qaTradeMode')).toHaveValue(value); }}, told = () => box.locator(':scope > div:visible').evaluateAll(all => all.map(one => { const name = one.querySelector('label'); return (name.dataset.word || name.textContent) + '/' + (one.dataset.unit || ''); }));
  await mode.selectOption('building_sale'); expect(await told()).toEqual(['매매가 · 꼭 적기/만원', '건물 종류/', '대지면적/㎡', '연면적/㎡', '보증금 합계/만원', '한 달 월세 합계/만원']);
  // The unit stands in the field and not over what is typed.
  for (const id of ['qaSalePrice', 'qaMonthlyIncome', 'qaFee']) expect(await page.locator('#' + id).evaluate(one => { const field = one.parentElement.getBoundingClientRect(), input = one.getBoundingClientRect(); return [Math.abs(field.bottom - input.bottom) <= 1, parseFloat(getComputedStyle(one).paddingRight) >= 40, getComputedStyle(one.parentElement, '::after').content]; })).toEqual([true, true, '"만원"']);
  await page.locator('#qaSalePrice').fill('124000'); expect(await page.evaluate(() => quickTradeFieldV1('qaSalePrice'))).toBe('124000'); await mode.selectOption('land_sale'); expect((await told())[2]).toBe('토지면적/㎡'); await expect(box.locator(':scope > p')).toHaveAttribute('data-word', '모르는 칸은 비워 두세요.'); await inside(page); expect(errors).toEqual([]);
});

test('a building is told in lines, and all there is to look up stands together', async ({page}, info) => {
  const errors = await open(page, info); await toMarket(page, info, 'building_sale'); await showList(page, info); const ids = await cards(page).evaluateAll(all => all.slice(0, 2).map(one => one.dataset.propertyId)); await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), ids[0]);
  const drawer = page.locator('#unifiedDetailDrawerV8'), know = drawer.locator('.nv-know'), facts = drawer.locator('.nv-fact'); await expect(know).toBeVisible();
  await expect(facts.first()).toHaveAttribute('aria-label', /^층수 (?!.*미확인$).+/); await expect(facts.last()).toHaveAttribute('aria-label', /^용도지역 .+지역/); await expect(drawer.locator('.building-floor-v183')).toBeHidden();
  for (const name of [...isPhone(info) ? ['매입검토'] : [], '검토서 인쇄', '매매가 기록', '밸류맵 ↗', '토지이음 ↗']) { const button = know.getByRole('button', {name, exact: true}); await expect(button).toHaveCount(1); expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44); }
  // No empty part for phones that nobody collected, only the closing line says so.
  await expect(know.locator('.nv-know-lot')).toHaveAttribute('data-word', '이 지번에서 모은 연락처는 아직 없습니다'); await expect(drawer.locator('.nv-lot-contacts')).toBeHidden();
  const prices = know.getByRole('button', {name: '매매가 기록', exact: true}), told1 = know.locator('.sale-asking-history-v9'); await expect(told1).toBeHidden(); await prices.click(); await expect(told1.locator('[data-history-status]')).toHaveAttribute('data-word', /^모아 둔 기록/); await expect(prices).toHaveAttribute('aria-expanded', 'true'); await page.screenshot({path: info.outputPath('know.png')}); await prices.click(); await expect(told1).toBeHidden();
  await know.getByRole('button', {name: '검토서 인쇄', exact: true}).click(); await expect(page.locator('#saleWorkbenchDialogV1').getByRole('button', {name: '인쇄하기'})).toBeVisible(); await page.locator('#saleWorkbenchDialogV1 [data-sale-close]').click();
  // Every listing gets it once, and a unit pressed there changes the numbers.
  await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), ids[1]); await expect(know).toHaveCount(1); await expect(facts).toHaveCount(2); await drawer.locator('.building-areas-v183').getByRole('button', {name: '㎡'}).click(); await expect(drawer.locator('.building-areas-v183 dd').first()).toContainText('㎡'); await inside(page); expect(errors).toEqual([]);
});

test('the register says whose it is and when it was received, and a phone goes straight to its parts', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first())); await page.locator('#unifiedDetailDrawerV8').getByRole('button', {name: '대장', exact: true}).click();
  const modal = page.locator('#buildingRegisterModalV640'), body = modal.locator('.building-register-body'), jump = modal.locator('.reg-jump'), ways = jump.locator('button'), again = modal.locator('#buildingRegisterRefreshV640'); await expect(again).toBeEnabled(); await expect(again).toHaveAttribute('aria-label', '새로 받기'); await expect(modal.locator('.reg-told')).toHaveAttribute('data-word', /^(\d{4}년 )?\d+월 \d+일에 받은 자료$/);
  if (!isPhone(info)) { await expect(jump).toBeHidden(); return; }
  await expect(modal.locator('.reg-place')).toHaveAttribute('data-word', /동 \d/); await expect(modal.locator('.building-register-close')).toBeHidden(); expect(await told(ways)).toEqual(['기본 정보', '층별 현황', '주차 · 변동']); await expect(ways.nth(0)).toHaveAttribute('aria-current', 'true');
  for (const [at, table] of [[1, '.reg-main table'], [2, '.reg-pair:not(.reg-main)']]) { await ways.nth(at).click(); await expect(ways.nth(at)).toHaveAttribute('aria-current', 'true'); await expect(jump.locator('[aria-current]')).toHaveCount(1); await expect(body.locator(table).first()).toBeInViewport(); }
  const cell = body.locator('.reg-main td[data-short]').first(); await expect(cell).toHaveText('철근콘크리트구조'); await expect(cell).toHaveAttribute('data-short', '철근콘크리트'); await expect(body.locator('.reg-main tbody td').first()).toHaveCSS('font-size', '15px');
  await ways.nth(0).click(); expect(await body.evaluate(node => node.scrollTop)).toBe(0); await inside(page); expect(errors).toEqual([]);
});

test('the history is a list by day, and one field finds a place in it', async ({page}, info) => {
  // The page shows days in Korea, while this file may run on a machine in another zone.
  const hours = 9 * 3600000, now = new Date(Date.now() + hours), days = [0, 0, 1, 5]; const errors = await manage(page, info, 'history', data => { if (data.action !== 'listingHistory') return; data.items = data.items.slice(0, 4); data.items.forEach((one, at) => { one.createdAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days[at], 0, 1) - hours).toISOString(); one.address = '대전 서구 괴정동 1-' + at; }); });
  const panel = page.locator('#operationsHistoryPanel'), day = panel.locator('.nv-day'), old = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 5)), card = panel.locator('.operations-history-card-v1'); await expect(card).toHaveCount(4);
  expect(await told(day)).toEqual(['오늘', '어제', expect.stringMatching(new RegExp('^(\\d{4}년 )?' + (old.getUTCMonth() + 1) + '월 ' + old.getUTCDate() + '일$'))]); await expect(card.first().locator('header span')).toHaveAttribute('data-word', /^서구 괴정동 1-0/);
  const asked = []; page.on('request', one => { const url = new URL(one.url()); if (url.searchParams.get('action') === 'listingHistory') asked.push(url.searchParams); }); const field = panel.getByPlaceholder('주소나 건물 이름으로 찾기'), only = panel.getByText('계약완료만');
  await field.fill('괴정동'); await field.press('Enter'); await expect.poll(() => asked.length).toBe(1); expect(asked[0].toString()).toContain(encodeURIComponent('괴정동')); await expect(day).toHaveCount(3); await field.fill(''); await expect.poll(() => asked.length).toBe(2);
  await expect(card).toHaveCount(4); await only.click(); await expect.poll(() => asked.length).toBe(3); await expect(panel.locator('label[data-nv-on]')).toHaveCount(1); await expect(day).toHaveCount(3); await inside(page); expect(errors).toEqual([]);
});

test('people come first, each with what they may do, and the form for a new one opens when asked', async ({page}, info) => {
  const errors = await manage(page, info, 'users', () => {}), panel = page.locator('#operationsUsersPanel'), row = panel.locator('.operations-user-list-v1 article'), form = panel.locator('.operations-user-form-v1:not(.operations-local-user-form-v1)'), add = panel.locator('.nv-user-add'), can = at => row.nth(at).locator('.nv-can > li[data-on]'); await expect(row).toHaveCount(4);
  await expect(can(1)).toHaveText(['매물 보기 됨', '매물 고치기 됨', '되돌리기 됨', '사람 추가 됨']); await expect(can(2)).toHaveText(['매물 보기 됨', '매물 고치기 됨']); await row.nth(2).locator('select').selectOption('viewer'); await expect(can(2)).toHaveText(['매물 보기 됨']);
  await expect(form).toBeHidden(); expect((await row.last().boundingBox()).y).toBeLessThan((await add.boundingBox()).y); await add.click(); await expect(form.locator('[name=email]')).toBeFocused(); await expect(add).toHaveAttribute('aria-expanded', 'true'); await inside(page); await add.click(); await expect(form).toBeHidden(); expect(errors).toEqual([]);
});

test('land on a phone keeps its graph folded and its tools together', async ({page}, info) => {
  test.skip(!isPhone(info), 'a computer shows the graph at once');
  const errors = await open(page, info); await toMarket(page, info, 'land_sale'); await showList(page, info); await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), await idOf(cards(page).first()));
  const drawer = page.locator('#unifiedDetailDrawerV8'), know = drawer.locator('.nv-know'), price = drawer.locator('.nv-land-price'); await expect(price.locator('.nv-lot-says')).toBeVisible(); await expect(price.locator('.land-history-summary-v39')).toBeHidden();
  const boxes = []; for (const name of ['밸류맵 ↗', '토지이음 ↗', '신축 규모 계산', '땅 정보 조회']) { const button = know.getByRole('button', {name, exact: true}); await expect(button).toHaveCount(1); boxes.push(await button.boundingBox()); }
  expect(new Set(boxes.map(one => Math.round(one.width) + 'x' + Math.round(one.height))).size).toBe(1); expect(boxes[0].height).toBeGreaterThanOrEqual(44); expect(boxes[0].y).toBe(boxes[1].y); expect(boxes[2].y).toBe(boxes[3].y);
  await expect(know.locator('.nv-know-lot')).toHaveAttribute('data-word', '이 지번에서 모은 연락처는 아직 없습니다'); await expect(drawer.locator('.nv-lot-contacts')).toBeHidden();
  const fold = price.locator('.nv-lot-more'); await fold.click(); await expect(price.locator('.history-line')).toBeVisible(); await price.getByRole('button', {name: '5년'}).click(); await expect(price.locator('circle')).toHaveCount(5); await expect(fold).toHaveCount(1); await expect(fold).toHaveAttribute('aria-expanded', 'true'); await fold.click(); await expect(price.locator('.history-line')).toBeHidden();
  await know.getByRole('button', {name: '땅 정보 조회'}).click(); const found = know.locator('[data-official-land-data]'); await expect(found).toContainText('공부면적'); expect((await found.boundingBox()).width).toBeGreaterThan(boxes[0].width * 1.8); await page.screenshot({path: info.outputPath('land-know.png')}); await inside(page); expect(errors).toEqual([]);
});

test('the edit window of a lease starts with the price, whom to call and the memo', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /updateProperty"/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  const errors = await open(page, info); await showList(page, info); await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); const modal = page.locator('#propertyEditModalV630'), fee = modal.locator('#peFeeV630'); await expect(fee).toBeVisible();
  await expect(modal.getByRole('dialog', {name: '매물 고치기'})).toBeVisible(); await expect(modal.locator('#propertyEditIdentityV630')).toHaveAttribute('data-word', /^대전 .+ \S*층/); await expect(modal.locator('#peAddressV630')).toBeHidden();
  const spots = await modal.evaluate(node => ['peDepositV630', 'peRentV630', 'peFeeV630', 'pePremiumV630', 'peLandlordPhoneV630', 'peTenantPhoneV630', 'peMemoV630', 'peRoomV630', 'peAreaV630', 'peStateV630', 'peNameV630'].map(id => { const box = node.querySelector('#' + id).getBoundingClientRect(); return Math.round(box.top) * 1e4 + box.left; })); expect(spots).toEqual([...spots].sort((a, b) => a - b));
  expect(await modal.locator('.nv-group').evaluateAll(all => all.sort((a, b) => a.style.order - b.style.order).map(one => one.dataset.word))).toEqual(['값', '연락처와 메모', '자리']); for (const name of ['건물이름을 건물공통으로 적용', '건물 공통으로 사용']) await expect(modal.getByRole('button', {name})).toBeVisible();
  await page.screenshot({path: info.outputPath('lease-edit.png')}); await inside(page); const kept = await Promise.all(['peDepositV630', 'peRentV630', 'peRoomV630', 'peAreaV630'].map(id => modal.locator('#' + id).inputValue()));
  await fee.fill('17'); await modal.locator('#propertyEditSaveBtnV630').click(); await expect.poll(() => sent.length).toBe(1); const saved = sent[0].updated, bare = value => String(value).replace(/,/g, ''); expect(bare(saved.fee)).toBe('17'); expect([saved.deposit, saved.rent, saved.room, saved.area].map(bare)).toEqual(kept.map(bare)); expect(errors).toEqual([]);
});

test('joining listings asks which one stays, with the price first', async ({page}, info) => {
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /consolidateExistingMasters/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  const errors = await open(page, info); await showList(page, info); await expect(cards(page).first()).toBeVisible(); const ids = await cards(page).evaluateAll(all => all.slice(0, 3).map(one => one.dataset.propertyId));
  await page.evaluate(() => [...document.querySelectorAll('#list .item .action-select-check')].slice(0, 3).forEach(one => one.click())); await page.locator('#mergeSelectedListingsBtnV99').evaluate(one => one.click());
  const dialog = page.getByRole('dialog', {name: '같은 매물 3개를 하나로 합치기'}), row = dialog.locator('label'); await expect(row).toHaveCount(3); await expect(row.first().locator('input')).toBeFocused();
  for (const at of [0, 1, 2]) { await expect(row.nth(at).locator('.merge-condition-v102')).toHaveAttribute('data-word', /^[\d,]+ \/ [\d,]+만원$/); await expect(row.nth(at).locator('.merge-title-v102')).toHaveAttribute('data-word', /^\S+구 \S+동 .+평$/); }
  await page.screenshot({path: info.outputPath('merge.png')}); await inside(page); await row.nth(1).click(); await expect(row.nth(1).locator('input')).toBeChecked(); await dialog.getByRole('button', {name: '이 매물로 합치기'}).click();
  await expect.poll(() => sent.length).toBe(1); expect(sent[0].primaryMasterId).toBe(ids[1]); expect([...sent[0].duplicateMasterIds].sort()).toEqual([ids[0], ids[2]].sort()); expect(errors).toEqual([]);
});

test('on a computer the detail is as high as the map, and no place name hides under a condition', async ({page}, info) => {
  test.skip(isPhone(info), 'a phone keeps its own order');
  const errors = await open(page, info); await expect(page.locator('.lease-filter-tools-v308 > button').first()).toBeVisible();
  const under = () => page.evaluate(() => { const pills = [...document.querySelectorAll('.lease-filter-tools-v308 > button')].map(one => one.getBoundingClientRect()); return [...document.querySelectorAll('.admin-region-cluster-v655')].map(one => one.getBoundingClientRect()).filter(box => box.width && pills.some(one => box.left < one.right && box.right > one.left && box.top < one.bottom && box.bottom > one.top)).length; });
  await expect.poll(under).toBe(0);
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    if (market !== 'lease') await toMarket(page, info, market); await expect(page.locator('#leaseMapFiltersV308')).toHaveAttribute('data-market', market); await expect.poll(under).toBe(0);
    await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), await idOf(cards(page).first())); await expect(page.locator('#unifiedDetailDrawerV8')).toBeInViewport();
    // It holds to the head, the right edge and the bottom, also when the window grows as it does by zooming out.
    const off = () => page.evaluate(() => { const box = document.querySelector('#unifiedDetailDrawerV8').getBoundingClientRect(), map = document.querySelector('#map').getBoundingClientRect(); return [box.top - map.top, innerWidth - box.right, innerHeight - box.bottom].map(Math.round); });
    for (const size of [{width: 1280, height: 800}, {width: 1727, height: 1400}, {width: 1100, height: 700}]) { await page.setViewportSize(size); await expect.poll(off, {message: market + ' ' + size.width}).toEqual([0, 0, 0]); }
    await page.setViewportSize({width: 1280, height: 800});
    await page.screenshot({path: info.outputPath(market + '.png')}); await page.evaluate(() => JSUnifiedListingsV8.closeDetail?.());
  }
  await inside(page); expect(errors).toEqual([]);
});

test('a floor with its room leaves the price free on every phone', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info);
  for (const width of isPhone(info) ? [360, 390, 673] : [1400, 1000]) {
    await page.setViewportSize({width, height: 860}); await expect(page.locator('#list .lease-actions-card-v283').first()).toBeVisible();
    await expect(async () => {
      const gaps = await page.locator('#list .lease-actions-card-v283').first().evaluate(card => [['1층 105호', 1, ['2,000', '110']], ['1층 105호', 1, ['10,000', '1,000']], ['12층 1205호', 12, ['5,000', '350']], ['12층 1205호', 12, ['10,000', '1,000']], ['지하1층 B102호', -1, ['2,000', '110']], ['지하1층 B102호', -1, ['10,000', '1,000']]].map(([said, floor, money]) => {
        card.querySelector('.item-room-badge').textContent = said; const price = card.querySelector('.price-main'), walk = document.createTreeWalker(price, NodeFilter.SHOW_TEXT); let at = 0; for (let node = walk.nextNode(); node; node = walk.nextNode()) if (/\d/.test(node.data)) node.data = node.data.replace(/[\d,]+/g, () => money[at++] || '0');
        JSNewVersionV1.markFloor(card, {tradeType: 'lease', floor, sourceFloorVerifiedV1: true}); const box = card.getBoundingClientRect(), style = getComputedStyle(card, '::after'), range = document.createRange(); range.selectNodeContents(price); return Math.round(box.right - parseFloat(style.right) - parseFloat(style.width) - range.getBoundingClientRect().right); }));
      expect(Math.min(...gaps), width + ' ' + gaps).toBeGreaterThanOrEqual(6);
    }).toPass({timeout: 8000});
  }
  expect(errors).toEqual([]);
});

for (const letters of ['the web font', 'the letters of the computer', 'very wide letters']) test('the sign of an unknown floor leaves room for a long rent, in ' + letters, async ({page}, info) => {
  if (letters !== 'the web font') await page.route(/pretendard.*\.(css|woff2)/, route => route.fulfill({status: 200, contentType: 'text/css', body: ''}));
  const errors = await open(page, info); await showList(page, info);
  if (letters === 'very wide letters') await page.addStyleTag({content: ':root:root:root, :root:root:root body { --js-app-font: Verdana, "DejaVu Sans", "Malgun Gothic", sans-serif !important; }'});
  for (const width of isPhone(info) ? [360, 390, 673] : [1400, 1000]) {
    await page.setViewportSize({width, height: 860}); await expect(page.locator('#list .lease-actions-card-v283').first()).toBeVisible();
    // The list may draw its rows again after the size changed.
    await expect(async () => {
    const seen = await page.locator('#list .lease-actions-card-v283').first().evaluate(card => {
      card.querySelector('.item-room-badge').textContent = '층수 미확인';
      const price = card.querySelector('.price-main'), walk = document.createTreeWalker(price, NodeFilter.SHOW_TEXT); let at = 0;
      for (let node = walk.nextNode(); node; node = walk.nextNode()) if (/\d/.test(node.data)) node.data = node.data.replace(/[\d,]+/g, () => ['10,000', '1,000'][at++] || '0');
      // The sign is made for the price beside it, as when the row is drawn.
      JSNewVersionV1.markFloor(card, {tradeType: 'lease', floor: null, sourceFloorVerifiedV1: true});
      const frame = card.getBoundingClientRect(), style = getComputedStyle(card, '::after'), sign = {top: frame.top + parseFloat(style.top), right: frame.right - parseFloat(style.right)}; sign.left = sign.right - parseFloat(style.width); sign.bottom = sign.top + parseFloat(style.height);
      const range = document.createRange(); range.selectNodeContents(price); const box = range.getBoundingClientRect(); return {word: style.content, text: price.innerText.replace(/\s+/g, ' '), gap: Math.round(sign.left - box.right), row: sign.bottom <= card.querySelector('.item-action-row').getBoundingClientRect().top + 1};
    });
    expect(seen.word).toBe('"층 미확인"'); expect(seen.gap, width + ' ' + seen.text).toBeGreaterThanOrEqual(0); expect(seen.row).toBe(true);
    }).toPass({timeout: 8000});
  }
  expect(errors).toEqual([]);
});

for (const letters of ['the web font', 'the letters of the computer', 'very wide letters']) test('the search stands in the middle of the window and leaves its neighbours whole, in ' + letters, async ({page}, info) => {
  if (letters !== 'the web font') await page.route(/pretendard.*\.(css|woff2)/, route => route.fulfill({status: 200, contentType: 'text/css', body: ''}));
  test.skip(isPhone(info), 'the head of a computer');
  await open(page, info);
  if (letters === 'very wide letters') await page.addStyleTag({content: ':root:root:root, :root:root:root body { --js-app-font: Verdana, "DejaVu Sans", "Malgun Gothic", sans-serif !important; }'});
  for (const width of [1280, 1314, 1440, 1727, 1920]) {
    await page.setViewportSize({width, height: 860});
    const seen = await page.evaluate(() => { const box = one => document.querySelector(one).getBoundingClientRect(), tell = box('.search-tell-v8'), send = box('.search-row .search-btn'), field = document.querySelector('#keyword'), tabs = [...document.querySelectorAll('.market-tabs-v249 button')].at(-1).getBoundingClientRect(), next = box('.filters > .customer-shortcut-v287');
      const pen = document.createElement('canvas').getContext('2d'); pen.font = getComputedStyle(field).font; return {off: Math.abs((tell.left + send.right) / 2 - innerWidth / 2), left: tell.left - tabs.right, right: next.left - send.right, word: field.clientWidth - 2 * parseFloat(getComputedStyle(field).paddingLeft) - pen.measureText(field.placeholder).width}; });
    expect(seen.off, String(width)).toBeLessThan(1); expect(seen.left, String(width)).toBeGreaterThanOrEqual(8); expect(seen.right, String(width)).toBeGreaterThanOrEqual(8); expect(seen.word, String(width)).toBeGreaterThanOrEqual(0);
  }
});

test('half of the map shows through a listing marker and its words stay dark enough to read', async ({page}, info) => {
  await open(page, info); await page.evaluate(() => globalThis.map.setLevel(3)); await expect(page.locator('.nv-banner').first()).toBeAttached();
  const worst = await page.evaluate(() => {
    const light = rgb => { const [r, g, b] = rgb.map(one => one / 255).map(one => one <= .03928 ? one / 12.92 : ((one + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, numbers = text => text.match(/[\d.]+/g).map(Number);
    const one = document.querySelector('.nv-banner').cloneNode(true); one.removeAttribute('onclick'); document.querySelector('#map').append(one);
    // The usual grounds of the map: plain, a main road, a park, a school.
    return ['', 'visit-confirmed-v89', 'verification-held-v160', 'done', 'active', 'visit-confirmed-v89 active'].map(state => { one.className = 'circle-marker nv-banner ' + state; const style = getComputedStyle(one), stops = style.backgroundImage.match(/rgba?\([^)]+\)/g).map(numbers), ink = light(numbers(getComputedStyle(one.querySelector('small')).color).slice(0, 3));
      return {state, seen: stops.map(stop => stop[3]), least: Math.min(...stops.flatMap(stop => [[245, 243, 238], [251, 224, 138], [207, 230, 196], [207, 227, 234]].map(ground => { const mixed = light(ground.map((part, at) => part * (1 - stop[3]) + stop[at] * stop[3])); return (Math.max(mixed, ink) + .05) / (Math.min(mixed, ink) + .05); })))}; });
  });
  // No light ring around a marker, whatever its state; only the chosen one is outlined.
  const rings = await page.evaluate(() => { const one = document.querySelector('.nv-banner').cloneNode(true); one.removeAttribute('onclick'); document.querySelector('#map').append(one); return ['', 'nv-banner', 'visit-confirmed-v89', 'verification-held-v160', 'cluster-hold-v333', 'done', 'nv-banner visit-confirmed-v89', 'nv-banner verification-held-v160', 'nv-banner done'].map(state => { one.className = 'circle-marker ' + state; const style = getComputedStyle(one); return [state, style.borderTopWidth, /0px 0px 0px [1-9]|inset|255, 255, 255/.test(style.boxShadow)]; }); });
  expect(rings.filter(one => one[1] !== '0px' || one[2])).toEqual([]);
  for (const one of worst) { expect(one.seen, one.state).toEqual([.5, .5]); expect(one.least, one.state).toBeGreaterThanOrEqual(4.5); }
});

test('a marker that lies on another one hides it, and only that one', async ({page}, info) => {
  await open(page, info); await page.evaluate(() => globalThis.map.setLevel(3)); await expect(page.locator('.nv-banner').first()).toBeAttached();
  const seen = await page.evaluate(() => {
    const hosts = [0, 40, 400].map(left => { const host = document.createElement('div'); host.style.cssText = 'position:absolute;top:0;left:' + left + 'px'; host.innerHTML = '<div class="circle-marker nv-banner"><b>1,000/50</b><small>1층 10평</small></div>'; document.querySelector('#map').append(host); return host; }), drawn = hosts.map(host => ({__clusterMarkerV321: host}));
    const state = () => hosts.map(host => [host.firstChild.hasAttribute('data-nv-over'), getComputedStyle(host.firstChild).backgroundImage.includes('rgb(244, 242, 237)')]);
    JSNewVersionV1.arrangeRegions(drawn); const before = state(); hosts[1].style.left = '200px'; JSNewVersionV1.arrangeRegions(drawn); const after = state(); hosts.forEach(host => host.remove()); return {before, after};
  });
  expect(seen).toEqual({before: [[false, false], [true, true], [false, false]], after: [[false, false], [false, false], [false, false]]});
});

test('dressing the rows asks for the width of the window once, and a new width is seen right after', async ({page}, info) => {
  const errors = await open(page, info);
  const seen = await page.evaluate(() => {
    const real = Object.getOwnPropertyDescriptor(window, 'innerWidth'); let asked = 0;
    Object.defineProperty(window, 'innerWidth', {...real, get() { asked++; return real.get.call(window); }});
    const list = document.getElementById('list'), words = list.textContent, rows = list.querySelectorAll('.item').length; JSDesignReviewV261.list(list);
    const during = asked, after = typeof Object.getOwnPropertyDescriptor(window, 'innerWidth').get; Object.defineProperty(window, 'innerWidth', real);
    // An error on the way leaves the window as it was.
    let failed = false; try { JSDesignReviewV261.list({classList: {toggle() {}}, querySelectorAll() { throw Error('stop'); }}); } catch { failed = true; }
    return {rows: rows > 2, during, after, same: list.textContent === words, failed, still: typeof Object.getOwnPropertyDescriptor(window, 'innerWidth').get};
  });
  expect(seen).toEqual({rows: true, during: 1, after: 'function', same: true, failed: true, still: 'function'});
  const next = isPhone(info) ? 360 : 1500; await page.setViewportSize({width: next, height: 800}); await expect.poll(() => page.evaluate(() => innerWidth)).toBe(next);
  expect(errors).toEqual([]);
});

test('taking a listing out of a folder on the map is beside its memo, in one row, in every market', async ({page}, info) => {
  await open(page, info); if (!isPhone(info)) await page.setViewportSize({width: 1794, height: 866}); await showList(page, info);
  await page.waitForFunction(() => window.JSV6ListStore && window.showUnifiedFavoriteOnMapV7);
  const rows = page.locator('#list .item'), remove = page.locator('#list .item-action-row > .favorite-map-remove-v1');
  for (const market of ['land_sale', 'building_sale', 'lease']) {
    await page.locator('[data-market-v249=' + market + ']').first().evaluate(node => node.click()); await showList(page, info); await expect(rows.first()).toBeVisible(); await expect.poll(() => page.evaluate(() => currentItems.length)).toBeGreaterThan(5);
    await page.evaluate(() => { const at = '2026-12-20T00:00:00Z', refs = currentItems.slice(0, 6).map(one => 'property:' + one.propertyId); JSV6ListStore.save('favorite', [{id: 'fav_1', name: '카페 손님', itemKeys: refs, createdAt: at, updatedAt: at}]); showUnifiedFavoriteOnMapV7('fav_1'); });
    await showList(page, info); await expect(remove).toHaveCount(6); await expect(page.locator('#list .item-compact-head-v650 .favorite-map-remove-v1')).toHaveCount(0);
    for (const width of isPhone(info) ? [390, 360] : [1794, 1024]) {
      await page.setViewportSize({width, height: 850});
      // One row, nothing over its neighbour, and the memo stays at the end.
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#list .item-action-row')].every(row => { const all = [...row.querySelectorAll('button')].filter(one => one.offsetWidth), at = all.map(one => one.getBoundingClientRect()); return all.at(-1).matches('.item-memo-toggle') && all.at(-2).matches('.favorite-map-remove-v1') && at.every((one, n) => Math.abs(one.top + one.height / 2 - at[0].top - at[0].height / 2) < 2 && (!n || one.left >= at[n - 1].right - 1)) && at.at(-1).right <= row.getBoundingClientRect().right + 1; }))).toBe(true);
    }
    // A listing with more than ten of the same: its number is read whole beside the removal.
    await page.evaluate(() => { const row = document.querySelector('#list .item-action-row'), left = row.querySelector('.item-action-left'); row.closest('.item').setAttribute('data-nv-several', ''); let button = row.querySelector('.unified-expand-btn-v8'); if (!button) { button = document.createElement('button'); button.className = 'unified-expand-btn-v8'; left.querySelector('.item-source-link-btn').replaceWith(button); } button.textContent = '동일매물 14개'; });
    for (const width of isPhone(info) ? [390, 360] : [1794, 1024]) { await page.setViewportSize({width, height: 850}); await expect.poll(() => page.evaluate(() => { const row = document.querySelector('#list .item-action-row'), button = row.querySelector('.unified-expand-btn-v8'); return button.scrollWidth <= button.clientWidth && row.lastElementChild.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1; })).toBe(true); }
    await page.screenshot({path: info.outputPath('folder-remove-' + market + '.png')});
    if (market !== 'lease') await page.evaluate(() => { window.favoriteOnly = false; window.activeFavoriteFolderId = ''; applyFilter(); });
  }
  // It asks first; a yes takes out this listing alone, and the ordinary list has no such button.
  page.once('dialog', dialog => dialog.dismiss()); await remove.first().click(); await expect(remove).toHaveCount(6);
  const first = await rows.first().getAttribute('data-property-id'); page.once('dialog', dialog => dialog.accept()); await remove.first().click(); await expect(remove).toHaveCount(5);
  expect(await page.evaluate(() => JSV6ListStore.load('favorite')[0].itemKeys)).not.toContain('property:' + first); await expect(page.locator('#unifiedDetailDrawerV8[aria-hidden="false"]')).toHaveCount(0);
  await page.evaluate(() => { window.favoriteOnly = false; window.activeFavoriteFolderId = ''; applyFilter(); }); await expect(remove).toHaveCount(0); await expect(page.locator('#list .nv-with-remove')).toHaveCount(0);
});
