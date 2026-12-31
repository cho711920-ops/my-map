import {expect, test} from '@playwright/test';
import {eachWithServer, isPhone, badge, open} from './new-version-helpers.mjs';

eachWithServer();

test('the inheritance calculator opens over the size of a new building and compares giving and selling', async ({page}, info) => {
  const errors = await open(page, info), phone = isPhone(info), dialog = page.locator('#nvEstate'); if (!phone) await page.setViewportSize({width: 1612, height: 1000});
  // A shop of 400㎡ on 200㎡ of land.
  await page.route('**/api/data?**', route => {
    const query = new URL(route.request().url()).searchParams, action = query.get('action');
    if (action === 'buildingRegister') return route.fulfill({json: {ok: true, buildings: [{registerType: '일반 · 일반건축물', siteArea: 200, approvalDate: '20030510', structure: '철근콘크리트구조', floors: [{area: 400, mainUse: '제1종근린생활시설', otherUse: '소매점', structure: '철근콘크리트구조'}]}]}});
    if (action === 'saleLandPriceHistory') return route.fulfill({json: {ok: true, pnu: query.get('pnu'), address: '', records: [{baseYear: 2026, baseMonth: 1, wonPerM2: 1500000}]}});
    return route.fallback();
  });
  const start = async () => {
    if (phone) { await page.locator('[data-mobile-view=more]').click(); expect(await page.evaluate(() => document.getElementById('nvEstateMore').nextElementSibling.dataset.mobileAction)).toBe('build-capacity'); await page.locator('#nvEstateMore').click(); await expect(page.locator('.jsm-more-sheet-v1')).toBeHidden(); }
    else { expect(await page.evaluate(() => document.querySelector('#nvRail [data-nv=estate]').nextElementSibling.dataset.nv)).toBe('capacity'); await page.locator('#nvRail [data-nv=estate]').click(); }
    await expect(dialog).toBeVisible();
  };
  const house = index => dialog.locator('[data-estate-building]').nth(index), put = (name, value, at = 0) => house(at).locator(`[data-building=${name}]`).fill(value), type = (name, value) => dialog.locator(`[data-estate=${name}]`).fill(value), press = name => dialog.getByRole('button', {name, exact: true}).click(), told = name => dialog.locator(`[data-estate-out=${name}]`);
  await start(); await expect(told('tax')).toHaveText('-'); await expect(told('range')).toHaveText('부동산 시세부터 넣어 주세요.'); await expect(told('cash')).toBeHidden(); await page.screenshot({path: info.outputPath('estate-empty.png')});
  // 30억 with 5억 of debts and little cash, a spouse and two children.
  await put('price', '30억'); await put('loan', '3억'); await put('deposit', '2억'); await put('rent', '800'); await type('money', '5천');
  const tax = await page.evaluate(() => JSEstateCalculatorV1.inherit({real: 300000, loan: 30000, deposit: 20000, money: 5000, spouse: true, children: 2}).tax);
  await expect(told('tax')).toHaveText(await page.evaluate(value => JSPurchaseReviewV1.won(Math.round(value / 10) * 10), tax)); await expect(told('range')).toContainText('시세가 10% 낮으면'); await expect(told('off')).toHaveText(/^일괄공제 5억원, 배우자공제 [0-9억 ,만]+원을 뺀 금액$/); await expect(told('cash')).toContainText('부족합니다'); await expect(told('years')).toContainText('10년까지'); await expect(dialog.locator('[data-estate-list] [data-part=entry] dd')).toHaveText('공시가격 필요');
  // The official price is found by the address: 400 × the table and 3억 of land. The tax of taking over is 3.16% of it.
  await put('address', '괴정동 46-1'); await house(0).locator('[data-estate-act=find]').click(); await expect(house(0).locator('[data-building-told]')).toHaveText('공시가격은 땅 3억원, 건물 2억 280만원입니다.', {timeout: 15000}); await expect(house(0).locator('[data-building=official]')).toHaveValue('50,280'); await expect(dialog.locator('[data-estate-list] [data-part=entry] dd')).toHaveText('1,589만원');
  await dialog.evaluate(node => { node.querySelector('.nv-estate-result').scrollIntoView(); }); await page.screenshot({path: info.outputPath('estate-now.png')});
  await dialog.locator('.nv-estate-result summary').click(); await expect(dialog.locator('[data-estate-lines]')).toContainText('일괄공제- 5억원'); await expect(dialog.locator('[data-estate-lines]')).toContainText('공시가격으로만 신고하면'); await dialog.locator('[data-estate-lines]').evaluate(node => node.scrollIntoView({block: 'end'})); await page.screenshot({path: info.outputPath('estate-lines.png')});
  // The family changes it at once.
  await press('없음'); await expect(told('tax')).not.toHaveText('없음'); const alone = await told('tax').textContent(); await press('자녀 한 명 더하기'); await expect(told('children')).toHaveText('3명'); await expect(told('tax')).toHaveText(alone); await press('자녀 한 명 빼기'); await press('있음');
  await press('미리 증여'); await expect(told('giftTold')).toContainText('금액을 넣으면'); await press('5억'); await expect(dialog.locator('[data-estate=give]')).toHaveValue('50,000'); await expect(told('gift').locator('tbody tr')).toHaveCount(3); await expect(told('gift')).toContainText('10년 뒤 상속'); await expect(told('gift')).toContainText('취득세 2,000만원'); await dialog.evaluate(node => { node.querySelector('.nv-estate-result').scrollIntoView(); }); await page.screenshot({path: info.outputPath('estate-gift.png')});
  await type('give', '40억'); await expect(told('giftTold')).toContainText('보다 큽니다'); await expect(told('gift')).toBeHidden();
  await press('일부 매각'); await expect(told('sellTold')).toContainText('산 금액과'); await type('cost', '12억'); await type('held', '15'); await expect(told('sell')).toContainText('더 냅니다대신 상속세 낼 현금은 마련됩니다'); await expect(told('sell')).toContainText('30%를 뺐습니다'); await dialog.evaluate(node => { node.querySelector('.nv-estate-result').scrollIntoView(); }); await page.screenshot({path: info.outputPath('estate-sell.png')});
  // A second building without a price counts by its official one, and can be chosen for sale.
  await press('부동산 하나 더 넣기'); await put('official', '4억', 1); await expect(told('told')).toContainText('시세가 빈 곳은 공시가격'); await expect(dialog.locator('[data-estate-sell]')).toHaveCount(2); await press('부동산 2'); await expect(told('sellTold')).toContainText('시세를 먼저'); await dialog.locator('[data-estate-act=remove]').last().click(); await expect(dialog.locator('[data-estate-building]')).toHaveCount(1);
  await press('그대로 상속'); await put('price', '삼십억'); await expect(house(0).locator('[data-building=price]')).toHaveAttribute('aria-invalid', ''); await expect(told('tax')).toHaveText('-'); await put('price', '30억');
  await dialog.locator('.nv-estate-more > summary').click(); await type('giftKids', '3억'); await expect(dialog.locator('[data-estate-lines]')).toContainText('10년 안에 증여한 재산+ 3억원'); await expect(dialog.locator('[data-estate-lines]')).toContainText('증여 때 낸 세금');
  // Nothing is cut off, nothing is too small for a finger, and both ends can be reached.
  const fit = await dialog.evaluate(node => {
    node.querySelectorAll('.nv-estate-body, .nv-estate-asks, .nv-estate-result').forEach(one => { one.scrollTop = 1e5; });
    const all = [...node.querySelectorAll('button, .nv-estate-input')].filter(one => one.offsetWidth), body = node.querySelector('.nv-estate-body'), box = node.getBoundingClientRect(), last = node.querySelector('.nv-estate-result > :last-child').getBoundingClientRect();
    return {low: Math.min(...all.map(one => one.offsetHeight)), wide: [body, ...body.children].filter(one => one.scrollWidth > one.clientWidth).length, cut: all.filter(one => one.scrollWidth > one.clientWidth + 1).map(one => one.textContent), inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, end: last.bottom <= box.bottom};
  });
  expect(fit).toEqual({low: fit.low, wide: 0, cut: [], inside: true, end: true}); expect(fit.low).toBeGreaterThanOrEqual(phone ? 44 : 40);
  if (phone) { await dialog.locator('.nv-estate-body').evaluate(node => { node.scrollTop = 0; }); const jump = dialog.locator('.nv-estate-jump'); await expect(jump).toBeVisible(); await page.screenshot({path: info.outputPath('estate-asks.png')}); await jump.click(); await expect(jump).toBeHidden(); await page.goBack(); } else { await page.screenshot({path: info.outputPath('estate-more.png')}); await page.keyboard.press('Escape'); }
  await expect(dialog).toBeHidden(); await expect(badge(page)).toHaveCount(1);
  await start(); await expect(house(0).locator('[data-building=price]')).toHaveValue('300,000'); await press('새로 하기'); await expect(house(0).locator('[data-building=price]')).toHaveValue(''); await expect(told('tax')).toHaveText('-'); await dialog.locator('[data-estate-act=close]').click(); await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('the building for sale that was opened last is filled in, and a lease is not', async ({page}, info) => {
  await open(page, info); await page.route('**/api/data?**', route => /buildingRegister|saleLandPriceHistory/.test(route.request().url()) ? route.fulfill({status: 503, json: {ok: false}}) : route.fallback());
  const item = await page.evaluate(() => {
    const [one, two, three] = currentItems.slice(0, 3); [one, two].forEach((row, index) => { row.tradeType = 'sale'; row.salePrice = 150000 + index; row.saleDetails = {...row.saleDetails, totalDeposit: 7000, monthlyIncome: 450}; });
    window.saleRows = allItems = [one, two, three]; selectedItemKey = three.key; JSEstateCalculatorV1.open(); const lease = document.querySelector('[data-building=address]').value; document.getElementById('nvEstate').close(); selectedItemKey = one.key; JSEstateCalculatorV1.open(); return {lease, address: one.address, next: two.address, key: two.key};
  });
  const box = name => page.locator(`#nvEstate [data-building=${name}]`);
  expect(item.lease).toBe(''); await expect(box('address')).toHaveValue(item.address); await expect(box('price')).toHaveValue('150,000'); await expect(box('deposit')).toHaveValue('7,000'); await expect(box('rent')).toHaveValue('450');
  // Another listing takes its place; a building written by hand does not go away.
  // The list may load again meanwhile, so the rows of this test are put back.
  const again = key => page.evaluate(key => { document.getElementById('nvEstate').close(); allItems = window.saleRows; if (key) selectedItemKey = key; JSEstateCalculatorV1.open(); }, key);
  await again(item.key); await expect(box('address')).toHaveValue(item.next); await expect(box('address')).toHaveCount(1);
  await page.locator('#nvEstate [data-estate-act=reset]').click(); await box('price').fill('9억'); await again(); await expect(box('price')).toHaveValue('90,000');
});

test('a flat is found by the name of its block, its 동 and its 호', async ({page}, info) => {
  const errors = await open(page, info); await page.setViewportSize(isPhone(info) ? {width: 390, height: 844} : {width: 1612, height: 1000});
  await page.route('**/api/vworld-config', route => route.fulfill({json: {key: 'test-key', domain: 'test'}}));
  const asked = [], flat = (dongNm, hoNm, won) => ({stdrYear: '2026', aphusNm: '수정타운', dongNm, hoNm, prvuseAr: '71.7', pblntfPc: String(won), lastUpdtDt: '2026-05-14'}), rows = [flat('14동', '1502', 189000000), flat('2동', '1502', 188000000), flat('2동', 'A 101', 150000000)];
  await page.route('https://api.vworld.kr/**', route => {
    const query = new URL(route.request().url()).searchParams, ho = query.get('hoNm'), all = rows.filter(one => !ho || one.hoNm === ho); asked.push(ho);
    return route.fulfill({contentType: 'text/javascript', body: 'answer(' + JSON.stringify(all.length && route.request().url().includes('getApart') ? {apartHousingPrices: {totalCount: String(all.length), field: all.slice(0, Number(query.get('numOfRows')))}} : {response: {totalCount: '0'}}) + ')'});
  });
  await page.evaluate(() => {
    const place = (place_name, category_name, address_name) => ({place_name, category_name, address_name});
    kakao.maps.services.Places = function() { this.keywordSearch = (query, done) => done(query === '대전 수정타운' ? [place('수정타운아파트', '부동산 > 주거시설 > 아파트', '대전 서구 괴정동 46-1'), place('수정타운공인중개사', '부동산 > 부동산서비스', '대전 서구 괴정동 46-1'), place('수정타운', '부동산 > 주거시설 > 빌라,주택', '대전 서구 갈마동 352-14')] : [], query === '대전 수정타운' ? 'OK' : 'ZERO_RESULT'); };
    kakao.maps.services.Status.ZERO_RESULT = 'ZERO_RESULT'; JSEstateCalculatorV1.open();
  });
  const box = page.locator('#nvEstate [data-estate-building]'), told = box.locator('[data-building-told]'), official = box.locator('[data-building=official]'), type = (name, value) => box.locator('[data-flat=' + name + ']').fill(value), find = async text => { await box.locator('[data-building=address]').fill(text); await box.locator('[data-estate-act=find]').click(); };
  await expect(box.locator('.nv-estate-flat')).toBeHidden(); await find('없는아파트'); await expect(told).toContainText('지번 주소로 넣어');
  // Two places of that name: the user says which. The first is the one that is meant.
  await find('대전 수정타운'); await expect(box.locator('[data-estate-pick]')).toHaveText(['수정타운아파트 (괴정동 46-1)', '수정타운 (갈마동 352-14)']); await page.screenshot({path: info.outputPath('flat-pick.png')}); await box.locator('[data-estate-pick]').first().click();
  await expect(told).toHaveText('동과 호수를 넣으면 공시가격을 찾습니다.'); await expect(box.locator('[data-building=address]')).toHaveValue('수정타운아파트');
  await type('ho', '1502'); await page.keyboard.press('Enter'); await expect(told).toHaveText('1502호가 있는 동은 2, 14입니다. 동을 넣어 주세요.');
  await type('dong', '14'); await page.keyboard.press('Enter'); await expect(told).toHaveText('2026년 공동주택가격입니다. 수정타운 14동 1502호, 전용 71.7㎡.'); await expect(official).toHaveValue('18,900'); await box.locator('[data-building=price]').fill('12억'); await page.screenshot({path: info.outputPath('flat-found.png')});
  // Another flat takes the price of the first away; one written as A 101 is found as well.
  await type('ho', 'a101호'); await expect(official).toHaveValue(''); await type('dong', '2'); await page.keyboard.press('Enter'); await expect(official).toHaveValue('15,000');
  // A home is taxed in its own way when it is sold, so nothing is worked out for it.
  await page.getByRole('button', {name: '일부 매각', exact: true}).click(); await expect(page.locator('#nvEstate [data-estate-out=sellTold]')).toContainText('1세대 1주택'); await expect(page.locator('#nvEstate [data-estate-out=sell]')).toBeHidden();
  // All in one line, by the number of the lot.
  await find('괴정동 46-1 14동 1502호'); await expect(official).toHaveValue('18,900'); await expect(box.locator('[data-flat=dong]')).toHaveValue('14'); expect(asked).toContain('1502');
  await box.locator('[data-building=address]').fill('괴정동 4'); await expect(official).toHaveValue(''); await expect(box.locator('.nv-estate-flat')).toBeHidden();
  // Playwright's own service worker switch complains inside a sandboxed frame.
  expect(errors.filter(one => !/^Failed to read the 'serviceWorker' property .* sandboxed/.test(one))).toEqual([]);
});
