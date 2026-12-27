import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {expect, test} from '@playwright/test';
import {createPreviewServer} from '../preview/server.mjs';
import {openDetailedFilters} from './open-detailed-filters.mjs';

let server, origin;
// Memos carry the date in Korea; the machines of GitHub live in UTC.
test.use({timezoneId: 'Asia/Seoul'});

test.beforeEach(async () => {
  server = createPreviewServer({count: 600});
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  origin = 'http://127.0.0.1:' + server.address().port;
});
test.afterEach(() => { server.closeAllConnections(); return new Promise(done => server.close(done)); });

const isPhone = info => info.project.name === 'mobile';
const cards = page => page.locator('#list .item');
const badge = page => page.locator('#mapListingCountV825');
const count = page => badge(page).getAttribute('data-listing-count').then(Number);
const idOf = card => card.getAttribute('data-memo-key-v104').then(value => value.replace('property:', ''));
const control = (request, query) => request.get(origin + '/__preview/control?' + query);
const decoded = locator => expect.poll(() => locator.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
async function showMap(page, info) { if (isPhone(info)) await page.locator('[data-mobile-view=map]').click(); }
async function showList(page, info) { if (isPhone(info)) await page.locator('[data-mobile-view=list]').click(); }
async function open(page, info, path = '/new') {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + path);
  await expect(badge(page)).toHaveAttribute('data-pending', 'false');
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await showList(page, info);
  await expect(cards(page).first()).toBeVisible();
  return errors;
}
// Index of the first marker that is not covered by a control.
const clickable = (page, selector) => page.evaluate(query => [...document.querySelectorAll(query)].findIndex(node => {
  const box = node.getBoundingClientRect();
  return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(query) === node;
}), selector);

test('the first screen lists real rows with photos and floor tiles, without page overflow', async ({page}, info) => {
  const errors = await open(page, info);
  await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
  await expect(page.locator('#list .item[data-nv-floor]').first()).toBeVisible();
  if (!isPhone(info)) await expect(page.locator('#nvRail')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('each market shows only its own rows', async ({page}, info) => {
  const errors = await open(page, info);
  for (const [value, category] of [['building_sale', 'building'], ['land_sale', 'land'], ['lease', '']]) {
    await showMap(page, info);
    if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(value);
    else await page.locator(`[data-market-v249=${value}]`).click();
    await showList(page, info);
    await expect.poll(async () => {
      const ids = await cards(page).evaluateAll(nodes => nodes.slice(0, 6).map(node => (node.dataset.memoKeyV104 || '').replace('property:', '')));
      return ids.length > 0 && ids.every(id => (server.listings.find(item => item.propertyId === id)?.saleCategory || '') === category);
    }).toBe(true);
    await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
  }
  expect(errors).toEqual([]);
});

test('a filter narrows the count and reset restores it', async ({page}, info) => {
  await open(page, info);
  await showMap(page, info);
  const before = await count(page);
  await page.locator('[data-lease-open=Rent]').click();
  await page.locator('#leaseMapFilterPanelV308 .lease-filter-presets-v308 button').first().click();
  await expect.poll(() => count(page)).toBeLessThan(before);
  await page.locator('#leaseMapFilterPanelV308 [data-close]').click();
  await page.locator('[data-lease-reset]').first().click();
  await expect.poll(() => count(page)).toBe(before);
});

test('new listings of today are one switch away and the strip above the map holds only conditions', async ({page}, info) => {
  test.skip(isPhone(info), 'the phone keeps these in its own menus');
  await open(page, info);
  await expect(page.locator('#nvWork button')).toHaveCount(0);
  const before = await count(page);
  await page.locator('#mapQuickViewBtn').click();
  const today = page.locator('#mapQuickTodayBtn');
  await today.click();
  await expect(today).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => count(page)).toBeLessThan(before);
  expect(await count(page)).toBeGreaterThan(0);
  if (!await today.isVisible()) await page.locator('#mapQuickViewBtn').click();
  await today.click();
  await expect.poll(() => count(page)).toBe(before);
});

test('conditions sit in the middle and open their window under the pressed button', async ({page}, info) => {
  test.skip(isPhone(info), 'the phone opens conditions as a sheet');
  await open(page, info);
  for (const width of [1920, 1280, 900]) {
    await page.setViewportSize({width, height: 850});
    const off = await page.evaluate(() => { const row = document.querySelector('#leaseMapFiltersV308').getBoundingClientRect(), rail = document.querySelector('#nvRail').getBoundingClientRect(); return Math.abs((row.left - rail.right) - (innerWidth - row.right)); });
    expect(off).toBeLessThanOrEqual(2);
    const buttons = page.locator('#leaseMapFiltersV308 [data-lease-open]');
    for (let n = 0; n < await buttons.count(); n++) {
      await buttons.nth(n).click();
      const seen = await buttons.nth(n).evaluate(button => {
        const box = button.getBoundingClientRect(), panel = document.querySelector('#leaseMapFilterPanelV308').getBoundingClientRect();
        return {below: panel.top >= box.bottom && panel.top - box.bottom < 20, under: panel.left < box.right && panel.right > box.left, inside: panel.left >= 0 && panel.right <= innerWidth,
          start: Math.abs(panel.left - box.left) <= 2 || Math.abs(innerWidth - 12 - panel.right) <= 2};
      });
      expect(seen, width + ' button ' + n).toEqual({below: true, under: true, inside: true, start: true});
      await page.keyboard.press('Escape');
    }
  }
});

test('the calculator writes its totals and the loan into that one listing after a confirmation', async ({page}, info) => {
  test.skip(isPhone(info), 'the calculator is for computers');
  const sent = []; page.on('request', request => { if (request.method() === 'POST' && /updateProperty"/.test(request.postData() || '')) sent.push(JSON.parse(request.postData())); });
  await open(page, info);
  await page.setViewportSize({width: 1612, height: 1000});
  await page.locator('.market-tabs-v249 button', {hasText: '건물매매'}).click();
  const card = page.locator('#list .sale-photo-card-v356').first(), panel = page.locator('#nvPurchase'), apply = panel.locator('[data-buy-act=apply]'), ask = page.locator('#nvPurchaseApply');
  await expect(card).toBeVisible(); const id = await card.getAttribute('data-property-id');
  await card.click({position: {x: 250, y: 30}});
  await expect(panel).toBeVisible(); await expect(apply).toBeDisabled();
  await panel.locator('[data-buy=deposit]').fill('7000'); await panel.locator('[data-buy=rent]').fill('333');
  await panel.locator('[data-buy=loan]').fill('2억'); await panel.locator('[data-buy=funds]').fill('1000');
  await apply.click();
  await expect(ask.locator('label')).toHaveCount(3); await expect(ask).toContainText('7,000만원'); await expect(ask).toContainText('333만원'); await expect(ask).toContainText('2억원');
  await ask.locator('button[value=cancel]').click(); await page.waitForTimeout(300); expect(sent).toEqual([]);
  // A loan worked out for this customer is not the owner's, so it starts unticked.
  await panel.locator('[data-buy-act=borrow]').click(); await apply.click();
  await expect(ask.locator('label', {hasText: '융자금'}).locator('input')).not.toBeChecked();
  await ask.locator('button[value=cancel]').click();
  await panel.locator('[data-buy=loan]').fill('2억'); await apply.click();
  await expect(ask.locator('input:checked')).toHaveCount(3);
  await ask.locator('button[value=ok]').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].key).toEqual({propertyId: id});
  expect(sent[0].saleEdit.patch).toMatchObject({totalDeposit: 7000, monthlyIncome: 333, loanAmount: 20000});
  expect(sent[0].updated).toEqual({});
  await expect(page.locator('dialog.sale-property-edit-v1[open]')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-nv-applying');
  await expect(page.locator(`#list .item[data-property-id="${id}"]`)).toContainText('7,000만원');
  await expect(page.locator(`#list .item[data-property-id="${id}"]`)).toContainText('333만원');
  // The list and the investment follow the new amounts: 333 x 12 / (price - 7,000), price - 7,000 - 20,000.
  const price = sent[0].saleEdit.patch.salePrice;
  await expect(page.locator(`#list .item[data-property-id="${id}"]`)).toContainText((333 * 12 / (price - 7000) * 100).toFixed(2) + '%');
  expect(sent[0].saleEdit.patch.investmentAmount).toBe(price - 27000);
  await expect(panel.locator('[data-buy-status]')).toContainText('내 계정에 저장됨');
  await expect(apply).toBeDisabled();
  // The open detail shows them too, also after it is opened again; the advertisement keeps its own.
  const detail = page.locator('#unifiedDetailDrawerV8');
  const facts = () => detail.evaluate(node => { const text = node.innerText.replace(/\s+/g, ' '); return [/보증금 합계 ([\d,]+)/.exec(text)?.[1], /월 임대수입 ([\d,]+)/.exec(text)?.[1], /단순 연 수익률 ([\d.]+)/.exec(text)?.[1]]; });
  const edited = ['7,000', '333', (333 * 12 / (price - 7000) * 100).toFixed(2)];
  await expect.poll(facts).toEqual(edited);
  await page.locator('#unifiedDetailDrawerV8 > header button').last().click(); await card.click({position: {x: 250, y: 30}});
  await expect(panel).toBeVisible(); await expect.poll(facts).toEqual(edited); await expect(apply).toBeDisabled();
});

test('the contact window closes with Escape, or the back button of a phone, and leaves the rest open', async ({page}, info) => {
  await open(page, info);
  await showList(page, info);
  const id = await page.locator('#list .item[data-property-id]').first().getAttribute('data-property-id'), popup = page.locator('#listContactModalV654'), detail = page.locator('#unifiedDetailDrawerV8');
  await page.evaluate(value => JSUnifiedListingsV8.toggleCardDetail(value), id);
  await expect(detail).toHaveClass(/open/);
  for (let round = 0; round < 2; round++) {
    await page.evaluate(value => openListContactPopupV654(encodeURIComponent('id:' + value)), id);
    await expect(popup).toBeVisible();
    // The phone records an opened window in the history a moment later.
    if (isPhone(info)) { await expect.poll(() => page.evaluate(() => history.state?.jsmMobileLayerToken || '')).not.toBe(''); await page.waitForTimeout(300); await page.goBack(); }
    else await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    await expect(detail).toHaveClass(/open/);
    await page.waitForTimeout(300);
  }
  expect(new URL(page.url()).pathname).toBe('/new');
});

test('the edit window has even rows and deletes the tenant number inside its field', async ({page}, info) => {
  await open(page, info);
  await showList(page, info);
  await page.locator('#list .item').first().locator('[onclick*="openPropertyEdit"]').first().click();
  const field = page.locator('#peTenantPhoneV630'), button = page.locator('#nvTenantRemove'), old = page.locator('.tenant-contact-actions-v255 button:visible');
  await expect(field).toBeVisible(); await expect(button).toBeHidden();
  if (!isPhone(info)) {
    const rows = await page.evaluate(() => [['peNameV630', 'peAddressV630'], ['peRoomV630', 'peDepositV630', 'peRentV630', 'peFeeV630', 'pePremiumV630', 'peAreaV630'], ['peLandlordPhoneV630', 'peTenantPhoneV630', 'peStateV630']].map(ids => {
      const boxes = ids.map(id => document.getElementById(id).getBoundingClientRect());
      return {top: Math.max(...boxes.map(box => Math.abs(box.top - boxes[0].top))), height: Math.max(...boxes.map(box => Math.abs(box.height - boxes[0].height))), left: Math.round(boxes[0].left), right: Math.round(boxes.at(-1).right)};
    }));
    for (const row of rows) { expect(row.top).toBeLessThan(1); expect(row.height).toBeLessThan(1); expect(Math.abs(row.left - rows[0].left)).toBeLessThan(2); expect(Math.abs(row.right - rows[0].right)).toBeLessThan(2); }
  }
  // A number from the memo is the case that used to add a large red button.
  await page.locator('#peMemoV630').fill('세입자 010-1234-5678');
  await expect(field).toHaveValue('010-1234-5678');
  await expect(button).toHaveAttribute('aria-label', '세입자 번호 삭제'); await expect(old).toHaveCount(0);
  const inside = await page.evaluate(() => { const a = document.getElementById('peTenantPhoneV630').getBoundingClientRect(), b = document.getElementById('nvTenantRemove').getBoundingClientRect(); return b.left > a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom; });
  expect(inside).toBe(true);
  await button.click();
  await expect(field).toHaveValue(''); await expect(page.locator('#propertyEditStatusV630')).toContainText('세입자 번호 삭제를 선택');
  await expect(button).toHaveAttribute('aria-label', '세입자 번호 삭제 취소'); await expect(old).toHaveCount(0);
  await button.click();
  await expect(field).toHaveValue('010-1234-5678');
  // A number that is only being typed is simply cleared.
  await field.fill('010-99'); await button.click(); await expect(field).toHaveValue('');
});

test('a card tells whether a phone number is known before anything is pressed', async ({page}, info) => {
  await open(page, info);
  await showList(page, info);
  const row = page.locator('#list .item').first(), button = row.locator('.item-contact-button-v654'), id = await row.getAttribute('data-property-id');
  const look = () => button.evaluate(node => ({known: node.classList.contains('has-contacts'), fill: getComputedStyle(node).backgroundColor, icon: getComputedStyle(node, '::before').content !== 'none', word: getComputedStyle(node.querySelector('.item-action-text-v280'), '::after').content}));
  await expect.poll(look).toEqual({known: false, fill: 'rgba(0, 0, 0, 0)', icon: false, word: isPhone(info) ? '"번호없음"' : '" 없음"'});
  await row.locator('.item-memo-toggle').click();
  await row.locator('.memo-add-btn').click();
  await row.locator('.item-memo-editor').fill('임대인 010-0000-0000');
  await row.locator('.memo-save-btn').click();
  await expect(row.locator('.nv-my-memo')).toHaveCount(1);
  await page.reload();
  await showList(page, info);
  await expect(page.locator(`#list .item[data-property-id="${id}"] .item-contact-button-v654`)).toHaveClass(/has-contacts/);
  await page.mouse.move(0, 0);
  await expect.poll(() => page.locator(`#list .item[data-property-id="${id}"] .item-contact-button-v654`).evaluate(node => [getComputedStyle(node).backgroundColor, getComputedStyle(node, '::before').content !== 'none'])).toEqual(['rgb(211, 239, 224)', !isPhone(info)]);
  // The longer words still fit into one row.
  expect(await page.locator('#list .item-action-row').evaluateAll(rows => rows.filter(one => one.scrollWidth > one.clientWidth + 1 || [...one.querySelectorAll('button')].some(node => node.offsetWidth && node.scrollWidth > node.clientWidth + 1)).map(one => one.innerText))).toEqual([]);
});

test('a description that the editor tidied is not taken for my own words', async ({page}, info) => {
  const memo = '(확인매물) / 부가세별도. 식당,배달 불가. 주차가능 · 화이트톤 인테리어, 무권리 점포, 10평 / 허위광고 NO! 실제매물, 실제사진만 등록! / 임대가격 : 보증금 1000만 / 월세 80만 / 주차장 공용화장실 설치되어 있습니다.';
  await fetch(origin + '/__preview/control?memo=' + encodeURIComponent(memo));
  await open(page, info);
  await showList(page, info);
  const row = page.locator('#list .item').first(), box = row.locator('.nv-my-memo'), editor = row.locator('.item-memo-editor');
  await row.locator('.item-memo-toggle').click();
  await row.locator('.memo-edit-btn').click();
  // The editor really opens other lines than the saved text has.
  const opened = await editor.inputValue();
  expect(opened).not.toBe(memo); expect(opened.split('\n').length).toBeGreaterThan(2);
  await editor.fill(opened + '\nㅇㅇㅇㅇ');
  await row.locator('.memo-save-btn').click();
  await expect(box).toHaveCount(1);
  expect((await box.innerText()).trim()).toBe('ㅇㅇㅇㅇ');
  await expect(box).toHaveAttribute('data-when', / 추가$/);
});

test('a memo shows the property, not the office, and what I typed stays', async ({page}, info) => {
  const memo = '(확인매물) 1층 40평 무권리, 주차 2대 가능\n안녕하세요. 새봄부동산입니다.\n대전 전 지역 매물 최다보유\n상담시간 : 오전 8:00 ~ 오후 11:00';
  await fetch(origin + '/__preview/control?memo=' + encodeURIComponent(memo));
  await open(page, info);
  await showList(page, info);
  const row = page.locator('#list .item').first(), shown = row.locator('.source-description-clean-v140'), raw = row.locator('.source-description-original-v140');
  await row.locator('.item-memo-toggle').click();
  await expect(shown).toContainText('1층 40평 무권리, 주차 2대 가능');
  for (const word of ['새봄부동산', '최다보유', '상담시간']) { await expect(shown).not.toContainText(word); await expect(raw.locator('> div')).toContainText(word); }
  await page.screenshot({path: info.outputPath('memo.png')});
  // Typed without a date, and worded like an office's promise.
  await row.locator('.memo-edit-btn').click();
  const editor = row.locator('.item-memo-editor');
  await editor.fill(await editor.inputValue() + '\n새봄부동산에 전화하면 친절히 안내해 준다고 함');
  await row.locator('.memo-save-btn').click();
  await expect(row.locator('.nv-my-memo')).toHaveText('새봄부동산에 전화하면 친절히 안내해 준다고 함');
  await expect(shown).not.toContainText('최다보유');
});

test('lines I add to or change in a memo get a red box, the rest does not', async ({page}, info) => {
  await open(page, info);
  await showList(page, info);
  const row = page.locator('#list .item').first(), box = row.locator('.nv-my-memo');
  await row.locator('.item-memo-toggle').click();
  await expect(row.locator('.item-memo-content')).toBeVisible();
  await expect(box).toHaveCount(0);
  await row.locator('.memo-add-btn').click();
  await row.locator('.item-memo-editor').fill('주인 통화 완료');
  await row.locator('.memo-save-btn, .item-memo-actions button').filter({hasText: '저장'}).first().click();
  await expect(box).toHaveCount(1);
  await expect(box).toContainText('주인 통화 완료');
  await expect(box).toHaveAttribute('data-when', /^20\d\d\.\d\d\.\d\d 추가$/);
  // The date saved with an added line is not shown next to the same date again.
  await expect(box.locator('.nv-memo-stamp')).toBeHidden();
  expect(await box.innerText()).not.toContain('[');
  await row.locator('.memo-edit-btn').click();
  await expect(row.locator('.item-memo-editor')).toHaveValue(/\[\d\d\.\d\d\.\d\d\] 주인 통화 완료$/);
  await row.locator('.memo-cancel-btn').click();
  await expect(box).toHaveCount(1);
  expect(await box.evaluate(node => getComputedStyle(node).borderTopColor)).toBe('rgb(214, 58, 47)');
  const whole = await row.locator('.item-memo-content').innerText();
  expect(whole.length).toBeGreaterThan((await box.innerText()).length);
});

test('my own memo lines get the red box in every market, on the list and in the detail', async ({page}, info) => {
  await open(page, info);
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(market); else await page.locator('[data-market-v249=' + market + ']').click();
    await showList(page, info);
    const row = page.locator('#list .item').first();
    await expect.poll(() => row.evaluate(node => node.classList.contains('listing-land-card-v4') ? 'land_sale' : node.classList.contains('listing-building-card-v5') ? 'building_sale' : 'lease')).toBe(market);
    const id = await idOf(row), text = market + ' 주인 통화 완료';
    await row.locator('.item-memo-toggle').click();
    await row.locator('.memo-add-btn').click();
    await row.locator('.item-memo-editor').fill(text);
    await row.locator('.memo-save-btn').click();
    await expect(row.locator('.nv-my-memo')).toHaveCount(1);
    await expect(row.locator('.nv-my-memo')).toContainText(text);
    await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), id);
    const drawer = page.locator('#unifiedDetailDrawerV8'), box = drawer.locator('.nv-my-memo');
    await expect(box).toHaveCount(1); await expect(box).toBeVisible(); await expect(box).toContainText(text);
    await expect(drawer.locator('.nv-own-memo h3')).toHaveText('내가 쓴 메모');
    // It stays inside the detail and above the text of the advertisement.
    await expect(drawer.locator('.unified-detail-memo-v8')).not.toContainText(text);
    // The detail is drawn again when newer data arrives: read it from the drawer each time.
    await expect.poll(() => drawer.evaluate(node => { const mine = node.querySelector('.nv-own-memo'), told = node.querySelector('.wide-detail-description-v35'); return !!mine && !!told && !!(mine.compareDocumentPosition(told) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);
    await expect.poll(() => drawer.evaluate(node => { const mine = node.querySelector('.nv-my-memo'); return mine && getComputedStyle(mine).borderTopColor; })).toBe('rgb(214, 58, 47)');
    await expect(() => box.scrollIntoViewIfNeeded({timeout: 1000})).toPass(); await page.screenshot({path: info.outputPath('own-memo-' + market + '.png')});
    await page.keyboard.press('Escape'); await expect(page.locator('#unifiedDetailDrawerV8')).toHaveAttribute('aria-hidden', 'true');
  }
});

test('my memo stays when another advertisement of the same listing is chosen', async ({page}, info) => {
  await open(page, info);
  const drawer = page.locator('#unifiedDetailDrawerV8'), box = drawer.locator('.nv-own-memo .nv-my-memo'), rows = drawer.locator('.unified-detail-originals-v8 [data-original-id]');
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    const item = server.listings.find(one => market === 'lease' ? one.tradeType === 'lease' : one.saleCategory + '_sale' === market);
    item.twoAds = true;
    item.memo = (item.memo || '') + '\n' + market + ' 비번 7120\n남이 쓴 줄';
    item.memoEdits = [{at: '2026-11-03T03:00:00Z', added: true, lines: [market + ' 비번 7120', '지금은 지운 줄']}];
  }
  await page.reload(); await expect(page.locator('#mapListingCountV825')).toHaveAttribute('data-pending', 'false');
  for (const market of ['lease', 'building_sale', 'land_sale']) {
    if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(market); else await page.locator('[data-market-v249=' + market + ']').click();
    await showList(page, info);
    await expect.poll(() => page.locator('#list .item').first().evaluate(node => node.classList.contains('listing-land-card-v4') ? 'land_sale' : node.classList.contains('listing-building-card-v5') ? 'building_sale' : 'lease')).toBe(market);
    const item = server.listings.find(one => String(one.memo).includes(market + ' 비번 7120'));
    await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), item.propertyId);
    await expect.poll(() => rows.evaluateAll((nodes, id) => nodes.filter(node => node.dataset.originalId.startsWith(id)).length, item.propertyId)).toBe(2);
    for (const at of [1, 0]) {
      const id = await rows.nth(at).getAttribute('data-original-id');
      await page.evaluate(([one, original]) => JSUnifiedListingsV8.open(one, original), [item.propertyId, id]);
      await expect.poll(() => drawer.evaluate(node => node.__detailPresentationV2.originalId)).toBe(id);
      await expect(box).toHaveCount(1); await expect(box).toBeVisible(); await expect(box).toContainText(market + ' 비번 7120');
      await expect(drawer.locator('.nv-own-memo')).not.toContainText('남이 쓴 줄'); await expect(drawer.locator('.nv-own-memo')).not.toContainText('지금은 지운 줄');
    }
    await page.keyboard.press('Escape'); await expect(drawer).toHaveAttribute('aria-hidden', 'true');
  }
});

// One lot with two buildings of numbered units, the way the public record lists them.
function sharedBuildings(address) {
  const title = (key, dongName) => ({managementKey: key, registerType: '집합 · 표제부', buildingName: '예시아파트', dongName, lotAddress: address + '번지', roadAddress: '대전광역시 서구 예시로 10', mainAnnex: '주건축물', mainUse: '공동주택', otherUse: '아파트', structure: '철근콘크리트구조', roof: '평지붕', groundFloors: 3, undergroundFloors: 1, siteArea: 0, buildingArea: 400, totalArea: 1600, floorArea: 1200, buildingCoverageRatio: 20, floorAreaRatio: 60, householdCount: 6, familyCount: 0, passengerElevators: 1, emergencyElevators: 0, indoorSelfParking: 0, outdoorSelfParking: 12, approvalDate: '20020304', zones: [{type: '용도지역', name: '제2종일반주거지역'}], floors: [{floorType: '지상', floorNo: 1, floorName: '1층', structure: '철근콘크리트구조', mainUse: '아파트', area: 400}]});
  const unit = (key, dongName, room) => ({managementKey: key, buildingName: '예시아파트', dongName, lotAddress: address, registerType: '집합 · 전유부', floorType: '지상', floorNo: Number(room[0]), floorName: room[0] + '층', roomName: room + '호', mainUse: '아파트', structure: '철근콘크리트구조', area: null,
    areas: [{areaType: '전유', floorType: '지상', floorNo: Number(room[0]), floorName: room[0] + '층', structure: '철근콘크리트구조', mainUse: '아파트', area: 84.97}, {areaType: '공용', floorType: '지상', floorNo: 1, floorName: '각층', structure: '철근콘크리트구조', mainUse: '계단실', area: 21.5}]});
  return {buildings: [title('A', '101동'), title('B', '102동')], recaps: [{...title('R', ''), registerType: '집합 · 총괄표제부', mainAnnex: ''}], units: ['101', '102', '201'].map(room => unit('A', '101동', room)).concat(['101', '301'].map(room => unit('B', '102동', room)))};
}
test('the register button opens the building register in the form of the original', async ({page, context}, info) => {
  const errors = await open(page, info), popups = []; context.on('page', one => popups.push(one.url()));
  await showList(page, info);
  const first = await idOf(page.locator('#list .item').first()), lease = server.listings.find(item => item.propertyId === first), modal = page.locator('#buildingRegisterModalV640'), sheet = modal.locator('.reg-sheet'), detail = page.locator('#unifiedDetailDrawerV8');
  let shared = null, room = lease.room, asked = [];
  await page.route('**/api/data?**', async route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get('action') !== 'buildingRegister') return route.fallback();
    if (q.get('mode') === 'full') asked.push(q.get('propertyId'));
    if (!shared) return route.fallback();
    const text = await (await route.fetch()).text(), start = text.indexOf('{'), end = text.lastIndexOf('}') + 1, summary = q.get('mode') === 'summary';
    const data = {...JSON.parse(text.slice(start, end)), ...shared, units: summary ? [] : shared.units, partial: summary};
    return route.fulfill({contentType: 'application/javascript; charset=utf-8', body: text.slice(0, start) + JSON.stringify(data) + text.slice(end)});
  });
  const press = async () => {
    await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), lease.propertyId);
    await expect(detail).toHaveAttribute('aria-hidden', 'false');
    asked = [];
    // The unit is set on this page only; the button passes the opened listing.
    if (shared) await page.evaluate(room => { const open = window.openBuildingRegisterV640; window.openBuildingRegisterV640 = (key, item) => { window.openBuildingRegisterV640 = open; open(key, {...item, room}); }; }, room);
    await detail.getByRole('button', {name: '대장', exact: true}).click();
  };
  await press();
  await expect(sheet.locator('h3')).toHaveText('일반건축물대장(갑)');
  await expect(sheet).toContainText('건축물 현황'); await expect(sheet).toContainText('소유자 현황');
  await expect(sheet.locator('table').first().locator('tbody tr')).not.toHaveCount(1);
  for (const label of ['고유번호', '대지위치', '지번', '도로명주소', '용적률 산정용 연면적', '주구조', '사용승인일', '승용 승강기']) await expect(sheet.locator('.reg-cell > span').filter({hasText: new RegExp('^※?' + label + '$')})).toHaveCount(1);
  // What the public record does not carry is never shown as an empty cell.
  await expect(sheet.locator('.reg-cell').filter({hasText: '위반건축물'})).toContainText('미제공');
  // Looking is not saving: the server is not told which listing it is for.
  expect(asked.length).toBeGreaterThan(0); expect(asked.filter(Boolean)).toEqual([]);
  expect(await sheet.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.screenshot({path: info.outputPath('register.png')});
  if (!isPhone(info)) await page.setViewportSize({width: 1280, height: 1500});
  await sheet.screenshot({path: info.outputPath('register-sheet.png')});
  if (!isPhone(info)) await page.setViewportSize({width: 1280, height: 800});
  await page.keyboard.press('Escape');
  await expect(modal).not.toHaveClass(/open/); await expect(detail).toHaveAttribute('aria-hidden', 'false');
  await page.keyboard.press('Escape'); await expect(page.locator('#unifiedDetailDrawerV8')).toHaveAttribute('aria-hidden', 'true');

  // Units: 301 exists once on the lot, so it opens by itself.
  shared = sharedBuildings(lease.address); room = '3층 301호';
  await page.evaluate(() => Object.keys(localStorage).filter(key => /building/.test(key)).forEach(key => localStorage.removeItem(key)));
  await press();
  await expect(sheet.locator('h3')).toHaveText('집합건축물대장(전유부, 갑)');
  await expect(sheet.locator('.reg-cell').filter({hasText: '호명칭'})).toContainText('301호'); await expect(modal.locator('[data-reg-building]')).toHaveValue('1');
  await expect(sheet).toContainText('84.97'); await expect(sheet).toContainText('21.5');
  await sheet.screenshot({path: info.outputPath('register-unit.png')});
  await modal.locator('[data-reg-view=recap]').click();
  await expect(sheet.locator('h3')).toHaveText('건축물대장 총괄표제부(갑)'); await expect(sheet.locator('table').first().locator('tbody tr')).toHaveCount(2);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(page.locator('#unifiedDetailDrawerV8')).toHaveAttribute('aria-hidden', 'true');

  // 101 exists in both buildings: nothing is guessed.
  room = '1층 101호'; await press();
  await expect(sheet.locator('h3')).toHaveText('집합건축물대장(표제부, 갑)');
  await expect(modal.locator('.reg-hint')).toContainText('같은 호수가 2곳');
  await modal.locator('[data-reg-building]').selectOption('1'); await modal.locator('[data-reg-view=rooms]').click();
  await expect(modal.locator('.reg-rooms button')).toHaveText(['301호', '101호']);
  await page.screenshot({path: info.outputPath('register-rooms.png')});
  await modal.locator('.reg-rooms button', {hasText: '101호'}).click();
  await expect(sheet.locator('.reg-cell').filter({hasText: '명칭'}).first()).toContainText('102동');
  await expect(sheet.locator('h3')).toHaveText('집합건축물대장(전유부, 갑)');
  expect(popups).toEqual([]); expect(errors).toEqual([]);
});

test('markers on the map carry the color of the state shown on the list', async ({page}, info) => {
  await open(page, info);
  await showMap(page, info);
  await page.evaluate(() => map.setLevel(3));
  await expect.poll(() => page.evaluate(() => overlays.filter(one => one.__cluster?.items.length === 1 && !isDone(one.__cluster.items[0])).length)).toBeGreaterThan(0);
  // States are set on this page only; the drawing is the one the app uses.
  const seen = await page.evaluate(() => {
    const overlay = overlays.find(one => one.__cluster?.items.length === 1 && !isDone(one.__cluster.items[0]));
    const draw = (state, holdReason) => {
      Object.assign(overlay.__cluster.items[0], {state, holdReason}); redrawSelectedMarkers([overlay]);
      const node = overlay.__clusterMarkerV321.firstElementChild;
      return {fill: getComputedStyle(node).backgroundColor, dot: getComputedStyle(node, '::after').content};
    };
    return {open: draw('미확인', ''), checked: draw('확인', ''), held: draw('보류', ''), phone: draw('보류', 'phone'), done: draw('계약완료', '')};
  });
  expect(new Set([seen.open.fill, seen.checked.fill, seen.held.fill, seen.done.fill]).size).toBe(4);
  expect(seen.phone.fill).toBe(seen.held.fill);
  // Checked listings are light blue on the map, as on the basic version, and on the list.
  const blue = color => { const [r, g, b] = color.match(/\d+/g).map(Number); return b > g && g > r; };
  expect(blue(seen.checked.fill)).toBe(true);
  // A card drawn anew at this very moment has no color yet.
  const listed = () => page.locator('#list .lease-state-button-v283[data-state-v283="확인"]').first().evaluate(node => getComputedStyle(node).backgroundColor);
  await expect.poll(listed).not.toBe(''); await expect.poll(async () => { const color = await listed(); return color !== '' && blue(color); }).toBe(true);
  expect(Object.values(seen).map(one => one.dot)).toEqual(Array(5).fill('none'));
});

test('the tools above the list share one height, one center line and even gaps', async ({page}, info) => {
  test.skip(isPhone(info), 'the row belongs to the computer screen');
  await open(page, info);
  for (const width of [1920, 1400, 1100, 800]) {
    await page.setViewportSize({width, height: 850});
    const row = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const [check, search, type, sort, photo, bar] = ['.list-master-checkmark', '.list-search-v313', '#typeFilter', '#sortDropdownBtn', '#list .unified-thumb-v8', '#listToolbar'].map(box);
      return {centers: [check, search, type, sort].map(one => one.top + one.height / 2), heights: [search, type, sort].map(one => one.height),
        gaps: [search.left - check.right, type.left - search.right, sort.left - type.right].map(Math.round), left: Math.round(check.left - photo.left), right: Math.round(bar.right - sort.right), search: search.width};
    });
    expect(Math.max(...row.centers) - Math.min(...row.centers), 'width ' + width).toBeLessThan(0.6);
    expect(row.heights).toEqual([38, 38, 38]);
    expect(row.gaps[0]).toBeGreaterThanOrEqual(12); expect(row.gaps.slice(1)).toEqual([8, 8]);
    expect(row.left).toBe(0); expect(row.right).toBeGreaterThanOrEqual(14); expect(row.search).toBeGreaterThan(150);
  }
  await page.locator('#sortDropdownBtn').click();
  await page.locator('[data-sort-value=floorLow]').click();
  await expect(page.locator('#sortDropdownBtn')).toContainText('층수↑');
  expect(await page.locator('#sortDropdownBtn .v6-sort-label').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  await page.locator('.list-master-select').click();
  await expect(page.locator('#listMasterCheckbox')).toBeChecked();
});

test('saved site memos are on the map after a reload without pressing anything', async ({page}, info) => {
  test.skip(isPhone(info), 'phones keep the button in the More menu');
  await open(page, info);
  await expect(page.locator('#mapOfficePhoneV313')).toHaveCount(1);
  await expect(page.locator('#mapSiteNotesV313')).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => {
    const lat = Number(map.getCenter().getLat().toFixed(5)), lng = Number(map.getCenter().getLng().toFixed(5));
    localStorage.setItem('js-map-site-memos-v313:' + JSAuthenticatedAccountEmail.trim().toLowerCase(), JSON.stringify({[lat.toFixed(5) + ':' + lng.toFixed(5)]: {lat, lng, address: '', text: '시험 메모'}}));
  });
  await page.reload();
  await expect(page.locator('#mapSiteNotesV313')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mapSiteStatusV313')).toBeHidden();
  // Only at the 20m and 30m scales, and again each time the map comes that close.
  const pin = page.locator('.map-site-pin-v313[data-note]');
  for (const [level, shown] of [[3, false], [2, true], [1, true], [4, false], [2, true]]) {
    await page.evaluate(value => map.setLevel(value), level);
    await expect(pin, 'level ' + level).toBeVisible({visible: shown});
  }
});

test('the menu on a map point opens the shops of that lot in Naver Map', async ({page}, info) => {
  await open(page, info);
  if (await page.locator('[data-mobile-view=map]').isVisible()) await page.locator('[data-mobile-view=map]').click();
  await expect(page.locator('.map-site-panel-v313')).toHaveCount(1);
  await page.evaluate(() => {
    window.opened = []; window.open = (...args) => { window.opened.push(args); return null; };
    geocoder.coord2Address = (lng, lat, done) => done([{address: {address_name: '대전 서구 괴정동 423-4'}}], kakao.maps.services.Status.OK);
  });
  await page.locator('#map').evaluate(node => { const box = node.getBoundingClientRect(); (node.querySelector('canvas') || node).dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2})); });
  const buttons = page.locator('.map-site-panel-v313 [data-view=menu] button');
  await expect(buttons).toHaveText(['현장 메모', '지번 보기', '건축물대장', '로드뷰', '네이버 플레이스 보기']);
  await expect(buttons.last()).toBeEnabled();
  await page.screenshot({path: info.outputPath('places.png')});
  await buttons.last().click();
  expect(await page.evaluate(() => window.opened)).toEqual([['https://map.naver.com/p/search/' + encodeURIComponent('대전 서구 괴정동 423-4'), '_blank', 'noopener,noreferrer']]);
  await expect(page.locator('.map-site-panel-v313')).toBeHidden();
});
test('a row advertised several times stands out from one with a single link', async ({page}, info) => {
  await open(page, info);
  const looks = await page.evaluate(() => {
    const row = [...document.querySelectorAll('#list .item')].find(node => node.querySelector('.item-source-link-btn:not(.unified-expand-btn-v8)'));
    const button = row.querySelector('.item-source-link-btn'), photo = row.querySelector('.unified-thumb-v8');
    const read = () => [getComputedStyle(button).backgroundColor, getComputedStyle(photo).boxShadow];
    const single = read(); button.classList.add('unified-expand-btn-v8'); button.textContent = '동일매물 12개'; JSNewVersionV1.markFloor(row, {});
    return {single, several: read(), wide: row.querySelector('.item-action-row').scrollWidth - row.querySelector('.item-action-row').clientWidth, height: button.offsetHeight};
  });
  expect(looks.several[0]).not.toBe(looks.single[0]);
  expect(looks.several[1]).not.toBe(looks.single[1]);
  expect(looks.wide).toBeLessThanOrEqual(0);
  expect(looks.height).toBeLessThanOrEqual(28);
});
test('the map tools continue the rail under the land lookup, and unused menus are gone', async ({page}, info) => {
  await open(page, info);
  await expect(page.locator('#brokerageFeeFilter')).toBeHidden();
  if (isPhone(info)) {
    await openDetailedFilters(page);
    await page.locator('.js-phone-filter-advanced summary').click();
    await expect(page.locator('#v6DetailSheet_typeFilter')).toBeVisible();
    await expect(page.locator('#v6DetailSheet_brokerageFeeFilter')).toBeHidden();
    return;
  }
  const shown = () => page.locator('#nvRail button').evaluateAll(all => all.filter(one => one.offsetWidth).map(one => one.textContent));
  expect(await shown()).toEqual(['찜', '신축규모', '토지조회', '등록', '운영센터', '로그아웃']);
  await expect(page.locator('#mapMoreBtnV249')).toBeHidden();
  // Nothing folds the list away here, so the rail needs no button to bring it back.
  await expect(page.locator('#mapListCloseV1')).toBeHidden();
  // A narrower window has no switch in the top row, so the rail offers it, whole even when the window is low.
  await page.setViewportSize({width: 1100, height: 560});
  await expect(page.locator('#nvBasic')).toBeHidden();
  expect(await shown()).toEqual(['찜', '신축규모', '토지조회', '등록', '운영센터', '기본버전', '로그아웃']);
  expect(await page.locator('#nvRail [data-nv=logout]').evaluate(node => node.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
  await page.evaluate(() => { document.querySelector('.top-parcel-lookup-v1').onclick = () => { window.__parcel = true; }; });
  await page.locator('#nvRail [data-nv=parcel]').click();
  expect(await page.evaluate(() => window.__parcel)).toBe(true);
  await page.setViewportSize({width: 1280, height: 720});
  await page.evaluate(() => { window.jsSecureLogout = button => { window.__loggedOut = button.id; }; });
  await page.locator('#nvRail [data-nv=logout]').click();
  expect(await page.evaluate(() => window.__loggedOut)).toBe('topLogoutBtnV1');
  await page.locator('#nvRail [data-nv=capacity]').click();
  await expect(page.locator('#buildCapacityDialog, dialog[open]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // The map tools continue the rail under 토지조회 and never reach the buttons at its foot.
  const onRail = () => page.locator('.map-quick-tools-inner .map-quick-tool-btn').evaluateAll(all => all.filter(one => one.offsetWidth && !one.closest('.map-quick-popover, .map-quick-layer-tools')).map(one => one.textContent.trim()));
  for (const [width, height] of [[1920, 1000], [1400, 850], [1200, 768], [1024, 700], [800, 560]]) {
    await page.setViewportSize({width, height});
    await expect.poll(onRail).toEqual(['보기', '로드뷰', '다중선택', '주변정보']);
    await expect.poll(() => page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect(), rail = box('#nvRail'), bar = box('.map-quick-tools-inner');
      return bar.left >= rail.left && bar.right <= rail.right && bar.top >= box('#nvRail [data-nv=parcel]').bottom && bar.bottom <= box('#nvRail [data-nv=add]').top;
    }), {message: 'width ' + width}).toBe(true);
  }
  await page.setViewportSize({width: 1280, height: 720});
  for (const [button, menu, inside] of [['#mapQuickViewBtn', '#mapQuickPopoverView'], ['#mapQuickViewBtn', '#mapQuickPopoverMeasureV243', 'measure'], ['#mapQuickViewBtn', '#saleMapViewsV3', 'mapType'], ['.nv-around-btn', '.map-quick-layer-tools']]) {
    await page.locator(button).click();
    if (inside) { await page.locator(`#mapQuickPopoverView [data-nv=${inside}]`).click(); await expect(page.locator('#mapQuickPopoverView')).toBeHidden(); }
    await expect(page.locator(menu)).toBeVisible();
    expect(await page.locator(menu).evaluate(node => {
      const box = node.getBoundingClientRect(), top = document.elementFromPoint(box.left + box.width / 2, box.top + 20);
      return box.left >= document.querySelector('#nvRail').getBoundingClientRect().right && box.top >= 64 && box.bottom <= innerHeight && node.contains(top);
    }), menu).toBe(true);
    await page.locator('#map').click({position: {x: 700, y: 300}});
    await expect(page.locator(menu)).toBeHidden();
  }
  // Whatever is opened next, only one of these windows is on the screen.
  const windows = () => page.evaluate(() => ['#mapQuickPopoverView', '#mapQuickPopoverMeasureV243', '#saleMapViewsV3', '.nv-around > .map-quick-layer-tools'].filter(one => document.querySelector(one).getClientRects().length));
  const inView = async name => { await page.locator('#mapQuickViewBtn').click(); if (name) await page.locator(`#mapQuickPopoverView [data-nv=${name}]`).click(); };
  await inView('measure'); await inView('mapType'); expect(await windows()).toEqual(['#saleMapViewsV3']);
  const rows = await page.locator('#saleMapViewsV3 button:visible').evaluateAll(all => all.map(one => one.getBoundingClientRect()).map(box => [box.left, box.top, box.width]));
  expect(rows.length).toBeGreaterThan(2);
  expect(rows.every((row, n) => row[0] === rows[0][0] && row[2] === rows[0][2] && (!n || row[1] > rows[n - 1][1]))).toBe(true);
  await inView(); expect(await windows()).toEqual(['#mapQuickPopoverView']);
  await page.locator('#mapQuickPopoverView [data-nv=mapType]').click(); await page.locator('.nv-around-btn').click(); expect(await windows()).toEqual(['.nv-around > .map-quick-layer-tools']);
  await inView('mapType'); await inView('measure'); expect(await windows()).toEqual(['#mapQuickPopoverMeasureV243']);
  await inView('mapType'); await page.locator('#saleMapViewsV3 [data-sale-map-view=satellite]').click();
  await expect(page.locator('#saleMapViewsV3 [data-sale-map-view=satellite]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#map').click({position: {x: 700, y: 300}}); expect(await windows()).toEqual([]);
  // The office is only a mark on the map; my location stands with the zoom buttons.
  await expect(page.locator('#mapOfficeV313')).toBeHidden();
  await page.evaluate(() => { window.__located = 0; document.querySelector('#mapCurrentLocationBtnV96').addEventListener('click', event => { window.__located++; event.stopImmediatePropagation(); }, true); });
  await page.locator('#nvZoom [data-nv=locate]').click();
  expect(await page.evaluate(() => window.__located)).toBe(1);
  await page.locator('#list .item .item-address-text').first().click();
  await expect(page.locator('#unifiedDetailDrawerV8.open')).toBeVisible();
  expect(await onRail()).toEqual(['보기', '로드뷰', '다중선택', '주변정보']);
});
test('the floor is one short label, and a building for sale shows its unit instead of its height', async ({page}, info) => {
  await open(page, info);
  await showList(page, info);
  const labels = await page.evaluate(() => {
    const card = document.querySelector('#list .lease-actions-card-v283'), style = () => getComputedStyle(card, '::after');
    const draw = row => { JSNewVersionV1.markFloor(card, {tradeType: 'lease', ...row}); return [card.dataset.nvFloor || '', style().height]; };
    return [draw({floor: 3, totalFloors: 14}), draw({floor: 14, totalFloors: 45}), draw({floor: 2}), draw({floor: -1, totalFloors: 5}), draw({floor: -1}), draw({floor: null, sourceFloorVerifiedV1: true, totalFloors: 14})[0]];
  });
  expect(labels).toEqual([['3층', '26px'], ['14층', '26px'], ['2층', '26px'], ['지하1층', '26px'], ['지하1층', '26px'], '']);
  await showMap(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale');
  else await page.locator('[data-market-v249=building_sale]').click();
  await showList(page, info);
  const unit = page.locator('#list .sale-photo-card-v356').filter({hasText: '3층 301호 매매'}).first(), whole = page.locator('#list .sale-photo-card-v356').filter({hasText: '건물 전체 매매'}).first();
  await expect(unit).toHaveAttribute('data-nv-floor', '3층 301호');
  // The floors of the building do not stand beside the floor on offer.
  await expect(unit.locator('.sale-spec-v357').filter({hasText: '지상 14층'})).toBeHidden();
  await expect(whole).toBeVisible();
  await expect(whole).not.toHaveAttribute('data-nv-floor');
  await expect(whole.locator('.building-sale-target-v203')).toHaveAttribute('data-nv-height', /^지상 \d+층$/);
});

test('a building for sale shows four lines and keeps its buttons on one row', async ({page}, info) => {
  await open(page, info);
  await showMap(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale');
  else await page.locator('[data-market-v249=building_sale]').click();
  await showList(page, info);
  const row = page.locator('#list .sale-photo-card-v356').first();
  await expect(row.locator('.sale-list-metrics-v16')).toBeVisible();
  for (const known of [true, false]) {
  const seen = await row.evaluate((node, known) => {
    const contact = node.querySelector('.item-contact-button-v654'); contact.classList.toggle('has-contacts', known); contact.classList.toggle('no-contacts', !known);
    // The longest texts the source can bring, on this page only.
    const source = node.querySelector('.item-source-link-btn'); source.classList.add('unified-expand-btn-v8'); source.textContent = '동일매물 12개'; node.querySelector('.lease-state-button-v283').textContent = '미확인'; JSNewVersionV1.markFloor(node, {});
    node.querySelectorAll('.building-sale-target-v203').forEach(one => one.remove()); delete node.dataset.nvFloor;
    node.querySelector('.sale-identity-v356').insertAdjacentHTML('beforeend', '<span class="building-sale-target-v203" title="건물 전체 매매">건물 전체 매매</span><span class="building-sale-target-v203" title="3층 301호 매매">3층 301호 매매</span>');
    const targets = [...node.querySelectorAll('.building-sale-target-v203')].map(one => one.offsetParent !== null);
    const headline = node.querySelector('.sale-headline-v356'); headline.classList.add('unavailable');
    const buttons = [...node.querySelectorAll('.item-action-row button')].filter(one => one.offsetParent).map(one => one.getBoundingClientRect());
    return {targets, unknownReturn: getComputedStyle(headline).display, middles: new Set(buttons.map(box => Math.round(box.top + box.height / 2))).size, out: Math.max(...buttons.map(box => box.right)) - node.getBoundingClientRect().right};
  }, known);
  expect(seen).toMatchObject({targets: [false, true], unknownReturn: 'none', middles: 1});
  expect(seen.out).toBeLessThanOrEqual(0);
  }
});
test('selecting one cluster after another replaces the list each time', async ({page}, info) => {
  await open(page, info);
  await showMap(page, info);
  // The phone list slides away first.
  await expect.poll(() => clickable(page, '.admin-region-cluster-v655')).toBeGreaterThanOrEqual(0);
  const names = await page.evaluate(() => [...document.querySelectorAll('.admin-region-cluster-v655')].filter(node => {
    const box = node.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') === node;
  }).slice(0, 3).map(node => node.querySelector('strong').textContent));
  expect(names.length).toBeGreaterThan(1);
  for (const name of names) {
    await showMap(page, info);
    await page.locator('.admin-region-cluster-v655').filter({has: page.locator('strong').getByText(name, {exact: true})}).click();
    await expect.poll(() => cards(page).evaluateAll((nodes, dong) => nodes.length > 0 && nodes.every(node => node.textContent.includes(dong)), name)).toBe(true);
  }
});

test('one listing at a close zoom shows its price and selects that listing', async ({page}, info) => {
  await open(page, info);
  await showMap(page, info);
  await page.evaluate(() => globalThis.map.setLevel(3));
  await expect(page.locator('.nv-banner').first()).toBeAttached();
  await expect.poll(() => clickable(page, '.nv-banner')).toBeGreaterThanOrEqual(0);
  const marker = page.locator('.nv-banner').nth(await clickable(page, '.nv-banner'));
  const [deposit, rent] = (await marker.locator('b').textContent()).split('/').map(value => Number(value.replace(/\D/g, '')));
  await marker.click();
  await expect(cards(page)).toHaveCount(1);
  const id = await idOf(cards(page).first()), selected = server.listings.find(item => item.propertyId === id);
  expect([selected.deposit, selected.rent]).toEqual([deposit, rent]);
});

test('detail opens with its photo and moves to the next one', async ({page}, info) => {
  const errors = await open(page, info);
  const withPhotos = server.listings.filter(item => item.photos > 2).map(item => item.propertyId);
  const index = await cards(page).evaluateAll((nodes, ids) => nodes.findIndex(node => ids.includes((node.dataset.memoKeyV104 || '').replace('property:', ''))), withPhotos);
  await cards(page).nth(index).locator('.price-main').click();
  const drawer = page.locator('#unifiedDetailDrawerV8.open'), photo = drawer.locator('.unified-detail-hero-v8 img');
  await expect(drawer).toBeVisible();
  await decoded(photo);
  const first = await photo.getAttribute('src');
  await drawer.locator('.unified-detail-photo-nav-v8.next').click();
  await expect(photo).not.toHaveAttribute('src', first);
  await decoded(photo);
  await drawer.locator('.unified-detail-hero-v8').click();
  await expect(page.locator('#unifiedGalleryV8')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('a saved memo changes only that listing and survives a reload', async ({page}, info) => {
  await open(page, info);
  const before = new Map(server.listings.map(item => [item.propertyId, item.memo]));
  const id = await idOf(cards(page).first());
  await cards(page).first().locator('.item-memo-toggle').click();
  await cards(page).first().locator('.memo-edit-btn').click();
  await page.locator('textarea:visible').first().fill('새 화면 시험 메모');
  await cards(page).first().locator('.item-memo-panel').getByRole('button', {name: /^저장/}).click();
  await expect.poll(() => server.listings.find(item => item.propertyId === id).memo).toBe('새 화면 시험 메모');
  expect(server.listings.filter(item => item.memo !== before.get(item.propertyId)).map(item => item.propertyId)).toEqual([id]);
  await page.reload();
  await showList(page, info);
  const card = page.locator(`#list .item[data-memo-key-v104="property:${id}"]`);
  await card.locator('.item-memo-toggle').click();
  await expect(card.locator('.item-memo-content')).toHaveText('새 화면 시험 메모');
});

for (const role of ['owner', 'admin']) test('the ' + role + ' can switch both ways', async ({page, request}, info) => {
  await control(request, 'role=' + role);
  await open(page, info, '/');
  const more = () => page.locator(isPhone(info) ? '[data-mobile-view=more]' : '[aria-controls=mapQuickPopoverMoreV249]').first().click();
  await more();
  await page.locator(isPhone(info) ? '#versionSwitchPhoneV1' : '#versionSwitchV1').click();
  await expect(page).toHaveURL(origin + '/new');
  if (isPhone(info)) await more();
  await page.locator(isPhone(info) ? '#versionSwitchPhoneV1' : '#nvBasic').click();
  await expect(page).toHaveURL(origin + '/');
  await expect(page.locator('html')).not.toHaveAttribute('data-ui', 'new');
});

test('the basic version shows the owner a button beside customer management', async ({page}, info) => {
  test.skip(isPhone(info), 'phones use the More menu');
  await open(page, info, '/');
  const button = page.locator('#versionSwitchBarV1');
  await expect(button).toHaveText('최신버전으로 가기');
  for (const width of [800, 960, 1110, 1280, 1440, 1920]) {
    await page.setViewportSize({width, height: 860});
    const gap = await page.evaluate(() => {
      const box = node => node.getBoundingClientRect(), bar = document.querySelector('#versionSwitchBarV1');
      const next = [...document.querySelectorAll('.filters > *, .filters button')].filter(node => node !== bar && box(node).width && box(node).left >= box(bar).left);
      return {before: box(bar).left - box(bar.previousElementSibling).right, right: innerWidth - box(bar).right, hit: next.some(node => box(node).left < box(bar).right && box(node).top < box(bar).bottom && box(node).bottom > box(bar).top), page: document.documentElement.scrollWidth - innerWidth};
    });
    expect(gap.before, String(width)).toBeGreaterThanOrEqual(8);
    expect(gap.right, String(width)).toBeGreaterThanOrEqual(0);
    expect(gap.hit, String(width)).toBe(false);
    expect(gap.page, String(width)).toBeLessThanOrEqual(0);
  }
  await button.click();
  await expect(page).toHaveURL(origin + '/new');
});
for (const role of ['member', 'viewer']) test('a ' + role + ' stays on the basic version and sees no switch', async ({page, request}) => {
  await control(request, 'role=' + role);
  await page.goto(origin + '/new');
  await expect(page).toHaveURL(origin + '/');
  await expect(cards(page).first()).toBeAttached();
  await expect(page.locator('#versionSwitchV1, #versionSwitchPhoneV1, #versionSwitchBarV1')).toHaveCount(0);
});

test('a signed-out visit shows the login screen and no listing', async ({page, request}) => {
  await control(request, 'session=0');
  await page.goto(origin + '/new');
  await expect(page.locator('input[type=password]')).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
});

test('slow data is not shown as zero listings', async ({page, request}) => {
  await control(request, 'delay=2500');
  await page.goto(origin + '/new');
  await expect(badge(page)).toHaveAttribute('data-pending', 'true');
  await expect(badge(page)).toContainText('불러오는 중');
  await expect(badge(page)).toHaveAttribute('data-pending', 'false', {timeout: 15000});
});

test('the basic version loads nothing from the new design', async ({page}, info) => {
  const loaded = [];
  page.on('request', request => loaded.push(request.url()));
  await open(page, info, '/');
  expect(loaded.filter(url => /new-version/.test(url))).toEqual([]);
  await expect(page.locator('#nvRail, #nvWork, #nvZoom')).toHaveCount(0);
});

test('one line of search fills the conditions and keeps the place as keyword', async ({page}, info) => {
  const errors = await open(page, info);
  await showMap(page, info);
  const before = await count(page);
  const box = page.locator(isPhone(info) ? '#jsMobileKeywordV1' : '#keyword');
  await box.fill('둔산동 월세 200 이하');
  await box.press('Enter');
  await expect(box).toHaveValue('둔산동');
  await expect(page.locator('#maxRent')).toHaveValue('200');
  await showList(page, info);
  const wanted = server.listings.filter(item => item.address.includes('둔산동') && item.tradeType !== 'sale' && Number(item.rent) <= 200).map(item => item.propertyId);
  await expect.poll(async () => {
    const ids = await Promise.all((await cards(page).all()).slice(0, 8).map(idOf));
    return ids.length > 0 && ids.every(id => wanted.includes(id));
  }).toBe(true);
  await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
  await showMap(page, info);
  await box.fill(''); await box.press('Enter');
  await showMap(page, info);
  await page.locator('[data-lease-reset]').first().click();
  await expect.poll(() => count(page)).toBe(before);
  expect(errors).toEqual([]);
});

for (const [way, line, all] of [['with conditions', '둔산동 월세 200 이하', false], ['alone', '둔산동', false], ['from the window of all conditions', '둔산동 월세 200 이하', true]]) test('reset clears the keyword ' + way, async ({page}, info) => {
  const errors = await open(page, info);
  await showMap(page, info);
  const before = await count(page), box = page.locator(isPhone(info) ? '#jsMobileKeywordV1' : '#keyword');
  await expect(page.locator('#keyword')).toHaveAttribute('autocomplete', 'off');
  await box.fill(line); await box.press('Enter');
  await expect(box).toHaveValue('둔산동');
  await showMap(page, info);
  await expect.poll(() => count(page)).toBeLessThan(before);
  if (all) { await page.locator('[data-lease-open=all]').click(); await page.locator('#leaseMapFilterPanelV308 [data-clear]').click(); }
  else await page.locator('[data-lease-reset]').first().click();
  await expect(box).toHaveValue(''); await expect(page.locator('#keyword')).toHaveValue('');
  await expect(page.locator('#maxRent')).toHaveValue('');
  await expect.poll(() => count(page)).toBe(before);
  expect(errors).toEqual([]);
});

test('the lookups and the purchase review of a building come after its description', async ({page}, info) => {
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale');
  else await page.locator('[data-market-v249=building_sale]').click();
  await showList(page, info);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first()));
  const drawer = page.locator('.unified-detail-drawer-v8');
  await expect(drawer.locator('.building-parcel-links-v183')).toBeVisible();
  // On a computer the review opens beside the detail by itself; a phone has no room for that and keeps the button.
  await expect(drawer.locator('.building-calculator-entry-v199')).toBeVisible({visible: isPhone(info)});
  const tops = await drawer.evaluate((node, phone) => ['.building-areas-v183', '.wide-detail-description-v35', '.building-parcel-links-v183', ...phone ? ['.building-calculator-entry-v199'] : [], '.building-more-v183'].map(name => { const part = node.querySelectorAll(name); return part.length === 1 ? part[0].getBoundingClientRect().top : -1; }), isPhone(info));
  expect(tops).not.toContain(-1);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await expect(drawer.locator('[data-building-parcel-v183]')).toHaveCount(2);
  // Attachments are one of the buttons that are always in reach.
  await expect(drawer.locator('.attachment-entry-v181')).toHaveCount(1);
  await expect(drawer.locator('.unified-detail-utility-actions-v8 > .attachment-entry-v181')).toBeVisible();
  // What the top already says is not said again, and comparing is gone.
  await drawer.locator('.building-more-v183 > summary').click();
  await expect(drawer.getByRole('button', {name: '검토서 만들어 인쇄하기'})).toBeVisible();
  await expect(drawer.getByRole('button', {name: '선택 매물 비교'})).toHaveCount(0);
  const facts = await drawer.locator('.building-more-v183 .listing-sale-details-v1 dl > div > dt').evaluateAll(nodes => nodes.filter(node => node.getClientRects().length).map(node => node.textContent.trim()));
  for (const said of ['대지면적', '연면적', '기존 보증금 합계', '기존 월 임대수입', '단순 연 수익률']) expect(facts).not.toContain(said);
  expect(errors).toEqual([]);
});

test('several kinds of building are chosen at once, in the list, on the map and from the server', async ({page}, info) => {
  const kinds = ['house', 'multifamily', 'commercial', 'building'], buildings = server.listings.filter(item => item.tradeType === 'sale' && item.saleCategory === 'building');
  buildings.forEach((item, index) => { item.saleCategory = kinds[index % 4]; });
  const wanted = (...chosen) => buildings.filter(item => chosen.includes(item.saleCategory) && item.state !== '계약완료').map(item => item.propertyId).sort();
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale');
  else await page.locator('[data-market-v249=building_sale]').click();
  await showMap(page, info);
  // The count is of what is in view, and a phone shows less of the city.
  await page.evaluate(() => map.setLevel(9));
  await expect.poll(() => count(page)).toBe(wanted(...kinds).length);
  const button = page.locator('[data-lease-open=saleCategoryFilter]'), group = page.locator('.nv-kinds'), kind = name => group.getByRole('button', {name, exact: true});
  await button.click();
  await expect(kind('전체')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#leaseMapFilterPanelV308 select')).toBeHidden();
  await kind('다가구').click();
  await expect.poll(() => count(page)).toBe(wanted('multifamily').length);
  await kind('상가').click();
  await expect.poll(() => count(page)).toBe(wanted('multifamily', 'commercial').length);
  for (const name of ['다가구', '상가']) await expect(kind(name)).toHaveAttribute('aria-pressed', 'true');
  await expect(kind('전체')).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toContainText('상가 외 1');
  const box = await page.locator('#leaseMapFilterPanelV308').boundingBox(), size = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(size.width); expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  // What the browser cannot filter by itself is asked from the server, in the same order as always.
  const asked = await page.evaluate(async () => {
    const ids = async kind => { const packet = await JSDataAccessV6.read('listingQuery', {spec: JSON.stringify({mode: 'building_sale', filters: {saleCategoryFilter: kind, sortFilter: 'latest'}, hideDone: true, doneOnly: false, gongsilOnly: false, newListingDays: 0})}); return packet.rows.map(row => row[packet.fields.indexOf('propertyId')]); };
    return [await ids('multifamily,commercial'), await ids('')];
  });
  expect([...asked[0]].sort()).toEqual(wanted('multifamily', 'commercial'));
  expect(asked[0]).toEqual(asked[1].filter(id => asked[0].includes(id)));
  await kind('다가구').click();
  await expect.poll(() => count(page)).toBe(wanted('commercial').length);
  await kind('다가구').click(); await page.locator('#leaseMapFilterPanelV308 [data-finish]').click();
  await showList(page, info);
  const shown = await cards(page).evaluateAll(nodes => nodes.map(node => node.dataset.propertyId));
  expect(shown.length).toBeGreaterThan(0); for (const id of shown) expect(wanted('multifamily', 'commercial')).toContain(id);
  await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
  await showMap(page, info);
  await page.locator('[data-lease-reset]').first().click();
  await expect.poll(() => count(page)).toBe(wanted(...kinds).length);
  await button.click(); await expect(kind('전체')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('a sale shows the phones collected for its lot as a reference, a lease and a flat do not ask', async ({page, request}, info) => {
  const all = [['010-1111-2222', '임대인', '1층', 'lease'], ['010-3333-4444', '사모', '', 'sale'], ['010-5555-6666', '세입자', '2층', 'lease'], ['010-7777-8888', '부동산', '3층', 'lease']];
  const contacts = all.map(([phone, role, room, tradeType]) => ({phone, role, room, tradeType, title: '예시빌딩', lastSeen: '2026-03-11T16:00:00Z'}));
  await control(request, 'lot=' + encodeURIComponent(JSON.stringify({contacts})));
  const asked = []; page.on('request', one => { const url = new URL(one.url()); if (url.searchParams.get('action') === 'parcelContacts') asked.push(url.searchParams); });
  const errors = await open(page, info), drawer = page.locator('#unifiedDetailDrawerV8'), box = drawer.locator('.nv-lot-contacts');
  const show = id => page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), id), market = async value => { if (isPhone(info)) { await drawer.getByRole('button', {name: /닫기/}).first().click(); await expect(drawer).not.toHaveClass(/open/); } await showMap(page, info); if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(value); else await page.locator('[data-market-v249=' + value + ']').click(); await showList(page, info); };
  const open1 = kind => server.listings.filter(item => (item.saleCategory || '') === kind && item.state !== '계약완료');
  await show(open1('')[0].propertyId); await expect(drawer.locator('.unified-detail-summary-v8')).toBeVisible(); await page.waitForTimeout(700); await expect(box).toHaveCount(0);

  for (const [value, kind] of [['building_sale', 'building'], ['land_sale', 'land']]) {
    const item = open1(kind)[0];
    await market(value); await show(item.propertyId);
    await expect(box.locator('li')).toHaveCount(3);
    await expect(box.locator('li').first()).toContainText('1층 예시빌딩, 임대 매물, 2026년 3월 12일 수집');
    await expect(box.locator('li a').first()).toHaveAttribute('href', 'tel:01011112222');
    await expect(box.locator('p')).toContainText('건물 주인이 맞는지 통화로 확인하세요');
    await box.getByRole('button', {name: '1개 더 보기'}).click(); await expect(box.locator('li')).toHaveCount(4); await expect(box.locator('li a').last()).toBeFocused();
    expect((await box.locator('li a').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(asked.at(-1).get('propertyId')).toBe(item.propertyId); expect(asked.at(-1).get('expectedAccountEmail')).toBe('preview@example.invalid');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && !JSON.stringify({...localStorage, ...sessionStorage}).includes('1111-2222'))).toBe(true);
  }
  expect(asked.length).toBe(2); expect(server.writes).toEqual([]);

  // Nothing collected and a failure are told apart; a failure can be tried again.
  await control(request, 'lot=' + encodeURIComponent('{"fail":true}')); await show(open1('land')[1].propertyId);
  await expect(box.locator('p')).toContainText('불러오지 못했습니다', {timeout: 15000});
  await control(request, 'lot=' + encodeURIComponent('{}')); await box.getByRole('button', {name: '다시 불러오기'}).click();
  await expect(box.locator('p')).toHaveText('공실박스에서 수집한 번호가 없습니다.');
  expect(errors).toEqual([]);
});

test('land is read like a building: photo, price, facts, description, tools and official records', async ({page}, info) => {
  const lands = server.listings.filter(item => item.saleCategory === 'land' && item.state !== '계약완료');
  lands.forEach((item, index) => { item.name = item.saleDetails.landUse; if (index % 2) Object.assign(item.saleDetails, {roadAccess: '진입도로 있음', currentUse: '교회'}); });
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('land_sale'); else await page.locator('[data-market-v249=land_sale]').click();
  await expect(page.locator('#list .listing-land-card-v4').first()).toBeVisible();
  const drawer = page.locator('#unifiedDetailDrawerV8'), show = id => page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), id);
  // A card says the land use once and leaves out what the advertisement does not tell.
  const known = lands.find((item, index) => index % 2 && item.photos), bare = lands.find((item, index) => index % 2 === 0);
  const card = page.locator('#list .listing-land-card-v4').first();
  await expect(card.locator('.item-building-name')).toBeHidden();
  await expect(card.locator('.land-use-badge-v1')).toBeVisible();
  await expect(card.locator('.land-facts-v93 > .unavailable').first()).toBeHidden();

  await show(known.propertyId);
  await expect(drawer.locator('.nv-land-facts')).toBeVisible();
  await expect(page.locator('#unifiedDetailTitleV8')).toHaveText(known.address);
  for (const gone of ['.sale-detail-pager-v12', '.sale-dossier-nav-v3', '.sale-land-basics-v93', '.sale-evidence-calculation-v36']) await expect(drawer.locator(gone)).toBeHidden();
  const tops = await drawer.evaluate(node => ['.wide-detail-media-v26', '.sale-overview-price-v2', '.nv-land-facts', '.wide-detail-description-v35', '.nv-land-price', '.nv-land-tools', '.sale-public-review-v6', '.nv-land-more'].map(part => node.querySelector(part).getBoundingClientRect().top));
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await decoded(drawer.locator('.unified-detail-gallery-v8 img').first());
  const unit = known.salePrice / (known.saleDetails.landAreaM2 / 3.305785);
  await expect(drawer.locator('.nv-land-unit')).toContainText(unit.toLocaleString('ko-KR', {maximumFractionDigits: 1}) + '만원');
  await expect(drawer.locator('.nv-land-facts dl')).toContainText('진입도로 있음');
  await expect(drawer.locator('.nv-land-missing')).not.toContainText('도로에 닿은');
  await expect(drawer.locator('.nv-land-facts .sale-unit-switch-v9')).toBeVisible();

  // The graph has asked for this lot by itself: count only the buttons.
  await expect(page.locator('.nv-land-price .history-line')).toBeVisible();
  // Each button opens this very lot, never another one.
  await page.evaluate(() => { window.asked = []; window.openBuildCapacity = address => window.asked.push(address); window.open = () => ({closed: false, close() {}, location: {replace: url => window.asked.push(url)}}); JSParcelExternalLinksV1.resolve = async address => { window.asked.push(address); return {pnu: '3017010700104190037'}; }; });
  const names = ['밸류맵 ↗', '토지이음 ↗', ...(isPhone(info) ? ['신축 규모 계산'] : [])];
  await expect(drawer.locator('.nv-land-tools button:visible')).toHaveText(names); await expect(drawer.locator('[data-sale-section=transactions]')).toBeHidden();
  for (const name of names) await drawer.locator('.nv-land-tools').getByRole('button', {name}).click();
  const asked = await page.evaluate(() => window.asked);
  expect(asked.filter(one => one === known.address)).toHaveLength(names.length);
  expect(asked.filter(one => /^https:\/\/www\.(valueupmap\.com|eum\.go\.kr)\/.*3017010700104190037$/.test(one))).toHaveLength(2);

  // Where the road is not told, the detail says so.
  await show(bare.propertyId);
  await expect(page.locator('#unifiedDetailTitleV8')).toHaveText(bare.address);
  await expect(drawer.locator('.nv-land-missing')).toHaveText(/^도로에 닿은 땅인지 꼭 확인하세요\. 광고에 .*도로.* 적혀 있지 않습니다\.$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

// The preview has no street pictures, so the test brings its own.
const withStreet = (page, found) => page.evaluate(found => {
  const maps = kakao.maps, listen = maps.event.addListener, asked = window.__street = {radius: [], pan: [], made: 0};
  maps.RoadviewClient = function() { this.getNearestPanoId = (at, radius, done) => { asked.radius.push(radius); setTimeout(() => done(found ? 7 : null), 0); }; };
  maps.Roadview = function(box) {
    asked.made += 1; box.style.background = 'linear-gradient(#bcd3e2 55%, #8d938f 55%)';
    Object.assign(this, {setPanoId(pano, at) { this.at = at; setTimeout(() => this.started?.(), 0); }, getPosition() { return new maps.LatLng(this.at.getLat() - .0002, this.at.getLng()); },
      getViewpoint: () => ({pan: 0, tilt: 0, zoom: 0}), setViewpoint: view => asked.pan.push(Math.round(view.pan)), relayout() {}});
  };
  maps.event.addListener = function(target, name, act) { if (target instanceof maps.Roadview) { if (name === 'init') target.started = act; return; } return listen.apply(this, arguments); };
}, found);

test('a listing without a photo says so first, and its street picture is never taken for one', async ({page}, info) => {
  for (const item of server.listings) if (item.tradeType === 'lease') { item.photos = 0; item.fee = null; item.premium = null; }
  const errors = await open(page, info);
  const empty = page.locator('#list .item[data-thumbnail-state-v159=empty]').first();
  await expect(empty.locator('.unified-thumb-v8')).toHaveText('사진 없음');
  // Rows are drawn again while photos arrive: look the row up anew each time.
  await expect.poll(() => empty.locator('.unified-thumb-v8').evaluate(node => [getComputedStyle(node).borderStyle, getComputedStyle(node.querySelector('span') || node, '::before').maskImage.startsWith('url')])).toEqual(['none', true]);
  await info.attach('no-photo-list', {body: await page.screenshot({path: info.outputPath('no-photo-list.png')}), contentType: 'image/png'});
  await withStreet(page, true);
  await empty.locator('.unified-thumb-v8').click();
  const drawer = page.locator('#unifiedDetailDrawerV8'), media = drawer.locator('.wide-detail-media-v26');
  await expect(media.locator('.unified-gallery-empty-v8')).toHaveText('등록된 사진 없음');
  await expect(media.locator('.nv-street')).toHaveAttribute('data-ready', '');
  await expect(media.locator('.nv-street-label')).toHaveText('로드뷰 (매물 사진 아님)');
  const said = await media.locator('.unified-gallery-empty-v8').boundingBox(), street = await media.locator('.nv-street').boundingBox();
  expect(said.height).toBeLessThan(70); expect(street.y).toBeGreaterThanOrEqual(said.y + said.height - 1);
  expect(await page.evaluate(() => window.__street)).toEqual({radius: [50], pan: [0], made: 1});
  await expect(drawer.locator('.nv-missing')).toHaveText('광고에 없음: 관리비, 권리금');
  await expect(drawer.locator('.wide-detail-facts-v26 dd:visible').filter({hasText: '미제공'})).toHaveCount(0);
  await info.attach('no-photo', {body: await page.screenshot({path: info.outputPath('no-photo.png')}), contentType: 'image/png'});
  await media.getByRole('button', {name: '로드뷰 크게 보기'}).click();
  await expect(page.locator('#roadviewModal')).toHaveClass(/open/);
  expect(errors).toEqual([]);
});

test('the address is said once, and a building name keeps its address below it', async ({page}, info) => {
  const plain = server.listings.find(item => item.tradeType === 'lease' && !item.name), named = server.listings.find(item => item.tradeType === 'lease' && item.name);
  const errors = await open(page, info), drawer = page.locator('#unifiedDetailDrawerV8'), title = page.locator('#unifiedDetailTitleV8'), under = drawer.locator('.wide-detail-address-v35');
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), plain.propertyId);
  await expect(title).toHaveText(plain.address); await expect(under).toHaveCount(0);
  await expect(drawer.locator('.wide-detail-facts-v26')).toContainText('층·호실');
  await info.attach('address', {body: await page.screenshot({path: info.outputPath('address.png')}), contentType: 'image/png'});
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), named.propertyId);
  await expect(title).toHaveText(named.name); await expect(under).toContainText(named.address);
  expect(errors).toEqual([]);
});

test.describe('opening the new version again', () => {
  test.use({serviceWorkers: 'allow'});
  test('it comes from this device, moves on to the next release, and is kept only for an allowed account', async ({context}, info) => {
    test.skip(isPhone(info), 'The saved page is the same file on every device.');
    const hash = body => createHash('sha256').update(body).digest('hex'), builds = ['a'.repeat(24), 'b'.repeat(24)];
    const code = build => 'window.ran=' + JSON.stringify(build) + ';', codePath = build => '/js/new-fixture.js?build=' + hash(code(build)).slice(0, 16);
    const html = build => '<html><head><template id="jsAuthenticatedHeadAssets"></template></head><body><p id="build">' + build + '</p><script src="' + codePath(build) + '"></script></body></html>';
    const worker = (await readFile('sw.js', 'utf8')).replace('"__JS_MAP_BUILD_VERSION__"', JSON.stringify(builds[0])).replace('"__JS_MAP_STARTUP_SHELL__"', JSON.stringify('/startup-shell-v216-' + builds[0])).replace('/* __JS_MAP_PUBLIC_ASSETS__ */ []', '[]');
    let live = builds[0], allowed = false, reads = 0;
    const site = createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      const send = (type, body, headers) => { response.writeHead(200, {'content-type': type, 'cache-control': 'public,max-age=0,must-revalidate', ...headers}); response.end(body); };
      if (url.pathname === '/sw.js') return send('text/javascript', worker);
      if (url.pathname === '/public-release-v240.json') return send('application/json', request.method === 'HEAD' ? '' : JSON.stringify({version: 240, build: live, shellUrl: '/startup-shell-v216-' + live, shellSha256: hash(html(live)), assets: [], newShellUrl: '/startup-shell-new-' + live, newShellSha256: hash(html(live))}));
      if (url.pathname === '/new') { reads += 1; return send('text/html', html(live).replace('<head>', allowed ? '<head><script type="application/json" id="jsNavigationSessionV149">{"email":"private"}</script>' : '<head>'), allowed ? {'cache-control': 'private, no-store', 'x-js-session-bootstrap': 'verified-navigation-v149'} : {}); }
      if (url.pathname.startsWith('/startup-shell-')) return send('text/html', html(live));
      // A new release leaves nothing of the old one on the server.
      if (url.pathname === '/js/new-fixture.js') return send('text/javascript', code(live));
      return send(url.pathname.endsWith('.png') ? 'image/png' : url.pathname.endsWith('.webmanifest') ? 'application/manifest+json' : 'text/html', 'public');
    });
    await new Promise(done => site.listen(0, '127.0.0.1', done));
    const at = 'http://127.0.0.1:' + site.address().port, page = await context.newPage();
    const saved = () => page.evaluate(async () => (await (await caches.open('js-map-public-new-shell-v1')).match(location.origin + '/startup-current-new'))?.headers.get('x-js-public-shell-build-v240') || '');
    try {
      await page.goto(at + '/new');
      await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
      await page.reload(); await page.reload();
      expect(reads).toBe(3); expect(await saved()).toBe('');
      allowed = true; await page.reload();
      await expect.poll(saved).toBe(builds[0]);
      expect(await page.evaluate(async () => (await (await (await caches.open('js-map-public-new-shell-v1')).match(location.origin + '/startup-current-new')).text()).includes('private'))).toBe(false);
      await page.reload(); expect(reads).toBe(4);
      // The old page still runs whole while the next release is being fetched.
      live = builds[1]; await page.reload();
      await expect(page.locator('#build')).toHaveText(builds[0]); expect(await page.evaluate(() => window.ran)).toBe(builds[0]);
      await expect.poll(saved).toBe(builds[1]);
      await page.reload();
      await expect(page.locator('#build')).toHaveText(builds[1]); expect(await page.evaluate(() => window.ran)).toBe(builds[1]);
      expect(reads).toBe(4);
    } finally { await page.close(); await new Promise(done => { site.close(done); site.closeAllConnections(); }); }
  });
});

test.describe('the first list is asked for while the page is still arriving', () => {
  const watch = page => { const sent = []; page.on('request', request => { const url = new URL(request.url()); if (url.pathname === '/api/data' && url.searchParams.get('action') === 'listingQuery' && url.searchParams.get('navigation') === '228') sent.push(url.searchParams); }); return sent; };
  const used = page => page.evaluate(() => document.documentElement.dataset.queryEarlyV361 || '');
  const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('js-query-saved-v361') || 'null'));

  test('one request serves the opening, before the account check has ended, in every market', async ({page}, info) => {
    const errors = await open(page, info);
    expect(await used(page)).toBe('');
    let answered = 0, first = 0;
    await page.route('**/api/session', async route => { await new Promise(done => setTimeout(done, 700)); answered = Date.now(); await route.continue(); });
    for (const market of ['lease', 'building_sale', 'land_sale']) {
      if (market !== 'lease') { await showMap(page, info); if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(market); else await page.locator('[data-market-v249=' + market + ']').click(); }
      await expect.poll(async () => (await saved(page))?.modes[market]?.since || '').not.toBe('');
      const sent = watch(page); first = 0;
      page.on('request', request => { if (!first && request.url().includes('listingQuery')) first = Date.now(); });
      await page.reload();
      await expect(badge(page)).toHaveAttribute('data-pending', 'false'); await expect.poll(() => count(page)).toBeGreaterThan(0);
      await expect.poll(() => used(page)).toBe('used');
      expect(first).toBeGreaterThan(0); expect(first).toBeLessThan(answered);
      expect(sent.length).toBe(1); expect(sent[0].get('expectedAccountEmail')).toBe('preview@example.invalid'); expect(sent[0].get('since')).not.toBeNull();
      expect(JSON.parse(sent[0].get('spec')).mode).toBe(market);
      await showList(page, info); await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
    }
    expect(errors).toEqual([]);
  });

  test('an answer for another account, another save or a refused one is dropped, and the ordinary request follows', async ({page}, info) => {
    await open(page, info);
    await expect.poll(async () => (await saved(page))?.modes.lease?.since || '').not.toBe('');
    const again = async change => {
      if (change) await page.evaluate(change);
      const sent = watch(page); await page.reload();
      await expect(badge(page)).toHaveAttribute('data-pending', 'false'); await expect.poll(() => count(page)).toBeGreaterThan(0);
      return sent;
    };
    let sent = await again(() => { const value = JSON.parse(localStorage.getItem('js-query-saved-v361')); value.account = 'another@example.invalid'; localStorage.setItem('js-query-saved-v361', JSON.stringify(value)); });
    expect(await used(page)).toBe(''); expect(sent.length).toBe(2); expect(sent[1].has('expectedAccountEmail')).toBe(false);
    await expect.poll(async () => (await saved(page))?.account).toBe('preview@example.invalid');
    sent = await again(() => { const value = JSON.parse(localStorage.getItem('js-query-saved-v361')); value.modes.lease.since = 'older'; localStorage.setItem('js-query-saved-v361', JSON.stringify(value)); });
    expect(await used(page)).toBe(''); expect(sent.length).toBe(2);
    await expect.poll(async () => (await saved(page))?.modes.lease.since).not.toBe('older');
    await page.route('**/api/data?**expectedAccountEmail=**', route => route.request().url().includes('listingQuery') ? route.fulfill({status: 409, contentType: 'application/json', body: '{"ok":false,"code":"account_changed"}'}) : route.continue());
    sent = await again(); expect(await used(page)).toBe('refused'); expect(sent.length).toBe(2);
  });

  test('a signed-out page shows only the sign-in, and "/" keeps asking as before', async ({page, request}, info) => {
    await open(page, info);
    await expect.poll(async () => (await saved(page))?.modes.lease?.since || '').not.toBe('');
    const sent = watch(page); await page.goto(origin + '/');
    await expect(badge(page)).toHaveAttribute('data-pending', 'false');
    expect(sent.length).toBe(1); expect(sent[0].has('expectedAccountEmail')).toBe(false);
    await control(request, 'session=0'); await page.goto(origin + '/new');
    await expect(page.locator('#jsAuthGate')).toBeVisible(); await expect(page.locator('#list .item')).toHaveCount(0);
    expect(await used(page)).toBe('');
  });
});

test('without a street picture the empty photo area shrinks to one line, and missing money is named once', async ({page}, info) => {
  for (const item of server.listings) if (item.saleCategory === 'building') { item.photos = 0; item.saleDetails.totalDeposit = null; item.saleDetails.monthlyIncome = null; }
  await open(page, info);
  await withStreet(page, false);
  await showMap(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale'); else await page.locator('[data-market-v249=building_sale]').click();
  await showList(page, info);
  await page.locator('#list .sale-photo-card-v356[data-thumbnail-state-v159=empty] .unified-thumb-v8').first().click();
  const drawer = page.locator('#unifiedDetailDrawerV8'), media = drawer.locator('.wide-detail-media-v26');
  await expect(media.locator('.unified-gallery-empty-v8')).toHaveText('등록된 사진 없음');
  await expect.poll(() => page.evaluate(() => window.__street.radius.length)).toBe(1);
  await expect(media.locator('.nv-street')).toHaveCount(0);
  expect((await media.boundingBox()).height).toBeLessThan(70);
  await expect(drawer.locator('.nv-missing')).toHaveText('광고에 없음: 보증금 합계, 월 임대수입');
  await expect(drawer.locator('.building-money-grid-v183')).toBeHidden();
  await info.attach('no-street', {body: await page.screenshot({path: info.outputPath('no-street.png')}), contentType: 'image/png'});
});

test('a building detail shows its photo large, with the price below it and two links', async ({page}, info) => {
  if (!isPhone(info)) await page.setViewportSize({width: 1612, height: 1000});
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('building_sale'); else await page.locator('[data-market-v249=building_sale]').click();
  const item = server.listings.find(one => one.saleCategory === 'building' && one.photos), drawer = page.locator('#unifiedDetailDrawerV8');
  await expect(page.locator('#list .sale-photo-card-v356').first()).toBeAttached();
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), item.propertyId);
  const hero = drawer.locator('.unified-detail-hero-v8'), price = drawer.locator('.sale-overview-price-v2');
  await expect(price).toBeVisible(); await decoded(drawer.locator('.unified-detail-gallery-v8 img').first());
  const [frame, photo, below] = [await drawer.boundingBox(), await hero.boundingBox(), await price.boundingBox()];
  expect(photo.width).toBeGreaterThan(frame.width - 24); expect(photo.height).toBeGreaterThan(200); expect(below.y).toBeGreaterThanOrEqual(photo.y + photo.height);
  await expect(drawer.locator('.building-parcel-links-v183 button:visible')).toHaveText(['밸류맵 ↗', '토지이음 ↗']);
  if (!isPhone(info)) { await expect(drawer.locator('.building-calculator-entry-v199')).toBeHidden(); await expect(page.locator('#nvPurchase')).toBeVisible(); await expect(page.locator('#nvPurchase .nv-buy-body [data-buy]').first()).toHaveAttribute('data-buy', 'funds'); }
  await page.screenshot({path: info.outputPath('building-photo.png')});
  expect(errors).toEqual([]);
});

test('a land detail opens with the new building size beside it, and stays usable', async ({page}, info) => {
  if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 900});
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('land_sale'); else await page.locator('[data-market-v249=land_sale]').click();
  const rows = page.locator('#list .listing-land-card-v4'), drawer = page.locator('#unifiedDetailDrawerV8'), panel = page.locator('#nvCapacity'), tab = page.locator('#nvCapacityTab');
  const item = async at => { const id = await rows.nth(at).getAttribute('data-property-id'); return server.listings.find(one => one.propertyId === id); };
  const first = await item(0), second = await item(1), show = one => page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), one.propertyId);
  // The first lookup is held, so that what is shown before the answer can be read.
  let release; const held = new Promise(done => { release = done; });
  await page.route('**/api/data?**', async route => { if (new URL(route.request().url()).searchParams.get('action') === 'saleParcelFacts') await held; return route.fallback(); });
  await show(first);
  await expect(drawer.locator('.nv-land-facts')).toBeVisible();
  if (isPhone(info)) {
    release(); await expect(panel).toHaveCount(0);
    await drawer.locator('[data-nv-capacity]').click();
    await expect(page.locator('dialog.bc-dialog')).toBeVisible();
    await expect(page.locator('.bc-status')).toContainText('불러왔습니다');
    expect(errors).toEqual([]);
    return;
  }
  await expect(panel.locator('.bc-status')).toContainText('광고에 적힌 값으로 먼저 계산했습니다');
  await expect(panel.locator('[name=address]')).toHaveValue(first.address);
  expect(Number(await panel.locator('[name=land]').inputValue())).toBeCloseTo(first.saleDetails.landAreaM2, 3);
  release();
  await expect(panel.locator('.bc-status')).toContainText('불러왔습니다');
  await expect(panel.locator('.bc-top strong')).toHaveText(/^\d+층$/);
  await expect(panel).toContainText('광고 면적은');
  // Beside the detail, inside the screen, and nothing behind it is blocked.
  const [card, detail] = [await panel.boundingBox(), await drawer.boundingBox()];
  expect(card.width).toBeLessThanOrEqual(392); expect(card.x).toBeGreaterThanOrEqual((await page.locator('#sidebar').boundingBox()).x + (await page.locator('#sidebar').boundingBox()).width); expect(card.x + card.width).toBeLessThanOrEqual(detail.x); expect(card.y + card.height).toBeLessThanOrEqual(page.viewportSize().height);
  expect(await page.evaluate(() => [document.querySelectorAll('dialog[open]').length, !!document.activeElement.closest('#nvCapacity')])).toEqual([0, false]);
  await page.screenshot({path: info.outputPath('land-beside.png')});
  // The widest way to build with parking above ground is chosen, and a choice by hand stays.
  const ways = panel.locator('.bc-ways button'), chosen = panel.locator('.bc-ways [aria-pressed=true]'), area = async node => Number((await node.locator('strong').innerText()).replace(/[^\d.]/g, '')), park = panel.locator('[name=park]');
  await expect(chosen).toHaveCount(1); await expect(panel.locator('.bc-compare')).toContainText('지상 주차로 가장 넓게');
  for (const one of await ways.filter({hasNotText: '지하'}).all()) expect(await area(one)).toBeLessThanOrEqual(await area(chosen));
  await expect(panel.locator('.bc-areas')).toContainText(await chosen.locator('strong').innerText());
  await page.screenshot({path: info.outputPath('land-auto.png')});
  await ways.filter({hasText: '지하'}).first().click(); await expect(park).toHaveValue('지하·기계식 주차'); await expect(chosen).toBeFocused(); await expect(panel.locator('.bc-compare')).toContainText('직접 고른 방식입니다');
  await park.selectOption('1층 필로티 주차'); await expect(chosen).toContainText('필로티');
  await panel.locator('.bc-auto').click(); await expect(panel.locator('.bc-compare')).toContainText('지상 주차로 가장 넓게');
  await panel.locator('.bc-close').click();
  await expect(panel).toBeHidden(); await expect(drawer).toBeVisible();
  await tab.click(); await expect(panel).toBeVisible();
  await panel.locator('.bc-close').click();
  // Another lot opens it again, with its own values.
  await rows.nth(1).locator('.item-address-text').first().click();
  await expect(panel.locator('[name=address]')).toHaveValue(second.address);
  await expect(panel.locator('.bc-status')).toContainText('불러왔습니다');
  // The menu still opens the calculator as a window; afterwards the card is back.
  await page.evaluate(() => window.openBuildCapacity());
  await expect(page.locator('dialog.bc-dialog')).toBeVisible();
  await page.locator('dialog.bc-dialog .bc-close').click();
  await expect(panel.locator('[name=address]')).toHaveValue(second.address);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden(); await expect(tab).toBeHidden();
  // Without room for it beside the detail, only the handle is offered.
  await page.setViewportSize({width: 1280, height: 800});
  await show(first); await expect(tab).toBeVisible(); await expect(panel).toBeHidden();
  await tab.click(); await expect(panel.locator('[name=address]')).toHaveValue(first.address);
  await page.keyboard.press('Escape'); await expect(panel).toBeHidden();
  await page.setViewportSize({width: 1680, height: 900});
  // A building keeps its purchase review and gets no land calculator.
  await page.locator('[data-market-v249=building_sale]').click();
  await page.locator('#list .sale-photo-card-v356').first().click();
  await expect(page.locator('#nvPurchase')).toBeVisible(); await expect(panel).toBeHidden(); await expect(tab).toBeHidden();
  expect(errors).toEqual([]);
});

test('while the land service is down, the zoning comes from the building register and says so', async ({page}, info) => {
  if (!isPhone(info)) await page.setViewportSize({width: 1680, height: 900});
  let zones = [{type: '용도지역', name: '제2종일반주거지역'}];
  const errors = await open(page, info), asked = [];
  await page.route('**/api/data?**', async route => {
    const q = new URL(route.request().url()).searchParams, action = q.get('action');
    if (action === 'saleParcelFacts') return route.fulfill({json: {ok: false, code: 'source_unavailable', message: '토지이음의 필지 기본정보를 검증하지 못했습니다. 공식 원문을 확인해 주세요.'}});
    if (action !== 'buildingRegister' || q.get('mode') !== 'full') return route.fallback();
    asked.push(q.get('propertyId')); return route.fulfill({json: {ok: true, action, buildings: [{siteArea: 279, zones}]}});
  });
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('land_sale'); else await page.locator('[data-market-v249=land_sale]').click();
  await expect(page.locator('#list .listing-land-card-v4').first()).toBeAttached();
  const address = server.listings.find(one => one.propertyId === '' || one.saleDetails?.landAreaM2)?.address;
  const calculate = known => page.evaluate(([lot, facts]) => window.openBuildCapacity(lot, {advertised: facts}), [address, known]);
  const box = page.locator('dialog.bc-dialog'), zone = box.locator('[name=zone]'), status = box.locator('.bc-status');
  await calculate({landAreaM2: 1218, zoning: ''});
  await expect(status).toHaveText('토지이음이 응답하지 않아 용도지역은 건축물대장에서 가져왔습니다.');
  await expect(zone).toHaveValue('제2종일반주거지역'); await expect(box.locator('[name=land]')).toHaveValue('1218');
  await expect(box.locator('.bc-top strong')).toHaveText(/^\d+층$/); await expect(box).toContainText('계약 전에 토지이음에서 다시 확인해 주세요');
  expect(asked).toEqual([null]);
  await page.screenshot({path: info.outputPath('zoning-from-register.png')});
  // The zoning of the advertisement is kept, and nothing is guessed from an unclear register.
  await calculate({landAreaM2: 1218, zoning: '준주거지역'});
  await expect(status).toContainText('광고에 적힌 값으로 계산한 결과입니다'); await expect(zone).toHaveValue('준주거지역'); expect(asked).toHaveLength(1);
  zones = [{type: '용도지역', name: '일반주거지역'}];
  await calculate({landAreaM2: 1218, zoning: ''});
  await expect(status).toContainText('건축물대장에서도 용도지역을 찾지 못했습니다'); await expect(zone).toHaveValue('');
  expect(errors).toEqual([]);
});

test('an empty lot gets its zoning from VWorld while the land service is down', async ({page}, info) => {
  const box = (left, bottom, right, top) => [[[left, bottom], [right, bottom], [right, top], [left, top], [left, bottom]]];
  const zone = (uname, shape) => ({type: 'Feature', properties: {uname}, geometry: {type: 'Polygon', coordinates: shape}});
  let mode = 'mixed', errors; const asked = [], registers = [];
  // The policy of the real site has to allow the answer.
  const policy = (await readFile('_headers', 'utf8')).match(/Content-Security-Policy: ([^\r\n]+)/)[1].replace('; upgrade-insecure-requests', '');
  await page.route(url => url.pathname === '/new', async route => { const response = await route.fetch(); return route.fulfill({response, headers: {...response.headers(), 'content-security-policy': policy}}); });
  await page.route('**/api/vworld-config', route => route.fulfill({json: {key: 'fixture-map-key', domain: 'js-map.com'}}));
  await page.route('https://api.vworld.kr/**', route => {
    const q = Object.fromEntries(new URL(route.request().url()).searchParams); asked.push(q);
    const send = value => route.fulfill({contentType: 'application/javascript;charset=UTF-8', body: q.callback + '(' + JSON.stringify({response: value}) + ')'});
    if (mode === 'refused') return send({status: 'ERROR', error: {code: 'INCORRECT_KEY'}});
    const features = q.data === 'LP_PA_CBND_BUBUN' ? [{type: 'Feature', properties: {pnu: q.attrFilter.split(':').pop()}, geometry: {type: 'MultiPolygon', coordinates: [box(127.38, 36.35, 127.3802, 36.3502)]}}]
      : [zone('제2종일반주거지역', box(127.37, 36.34, 127.3802, 36.36)), zone('일반상업지역', box(127.3802, 36.34, 127.39, 36.36))].map(one => q.geometry === 'false' ? {...one, geometry: null} : one);
    return send({status: 'OK', record: {total: String(features.length)}, result: {featureCollection: {features}}});
  });
  await page.route('**/api/data?**', route => {
    const q = new URL(route.request().url()).searchParams, action = q.get('action');
    if (action === 'saleParcelFacts') return route.fulfill({json: {ok: false, code: 'source_unavailable', message: '토지이음의 필지 기본정보를 검증하지 못했습니다.'}});
    if (action !== 'buildingRegister' || q.get('mode') !== 'full' || q.has('propertyId')) return route.fallback();
    registers.push(1); return route.fulfill({json: {ok: true, action, buildings: []}});
  });
  errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('land_sale'); else await page.locator('[data-market-v249=land_sale]').click();
  await expect(page.locator('#list .listing-land-card-v4').first()).toBeAttached();
  const address = server.listings.find(one => one.saleDetails?.landAreaM2).address;
  const calculate = () => page.evaluate(lot => window.openBuildCapacity(lot, {advertised: {landAreaM2: 210, zoning: ''}}), address);
  const dialog = page.locator('dialog.bc-dialog'), status = dialog.locator('.bc-status');
  await calculate();
  await expect(status).toHaveText('토지이음이 응답하지 않아 용도지역은 브이월드(국토교통부)에서 가져왔습니다.');
  await expect(dialog.locator('[name=zone]')).toHaveValue('제2종일반주거지역'); await expect(dialog.locator('[name=land]')).toHaveValue('210');
  await expect(dialog.locator('.bc-top strong')).toHaveText(/^\d+층$/); await expect(dialog).toContainText('지구단위계획구역과 계획도로는');
  expect(asked.map(q => q.data)).toEqual(['LP_PA_CBND_BUBUN', 'LT_C_UQ111', 'LT_C_UQ111']); expect(asked.every(q => q.domain === 'js-map.com')).toBe(true); expect(registers).toEqual([]);
  // The answers ran apart from this page and left nothing behind.
  expect(await page.evaluate(() => [typeof window.answer, document.querySelectorAll('iframe[srcdoc]').length])).toEqual(['undefined', 0]);
  await page.screenshot({path: info.outputPath('zoning-from-vworld.png')});
  mode = 'refused'; await calculate();
  await expect(status).toContainText('(브이월드: INCORRECT_KEY)'); await expect(dialog.locator('[name=zone]')).toHaveValue(''); expect(registers).toEqual([1]);
  // Playwright's own service worker switch complains inside a sandboxed frame.
  expect(errors.filter(one => !/^Failed to read the 'serviceWorker' property .* sandboxed/.test(one))).toEqual([]);
});

test('the memo of a land is followed by a graph of its official price', async ({page}, info) => {
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('land_sale'); else await page.locator('[data-market-v249=land_sale]').click();
  const id = await page.locator('#list .listing-land-card-v4').first().getAttribute('data-property-id');
  let fail = true, asked = 0;
  await page.route('**/api/data?**', route => {
    if (new URL(route.request().url()).searchParams.get('action') !== 'saleLandPriceHistory') return route.fallback();
    asked++; return fail ? route.fulfill({json: {ok: false, code: 'history_unavailable', message: '연도별 공시지가를 확인하지 못했습니다.'}}) : route.fallback();
  });
  await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), id);
  const chart = page.locator('.nv-land-price');
  await expect(chart).toContainText('확인하지 못했습니다'); await expect(chart.locator('svg')).toHaveCount(0);
  fail = false;
  await chart.getByRole('button', {name: '다시 불러오기'}).click();
  await expect(chart.locator('.history-line')).toBeVisible();
  await expect(chart.locator('circle')).toHaveCount(10);
  await expect(chart.locator('.land-history-summary-v39')).toContainText('2017년보다+66.1%');
  await expect(chart.locator('.land-history-summary-v39 strong').first()).toHaveText(/^[\d,]+원\/평$/);
  await chart.getByRole('button', {name: '5년'}).click();
  await expect(chart.locator('circle')).toHaveCount(5); await expect(chart.locator('.land-history-summary-v39')).toContainText('2022년보다');
  await chart.locator('circle').last().focus();
  await expect(chart.locator('.land-history-selection-v39')).toContainText('2026.01');
  expect(asked).toBe(2);
  // The official records below do not draw the same graph a second time.
  await page.locator('[data-sale-section="publicland"] [data-public-load]').click();
  await expect(page.locator('[data-official-land-data]')).toContainText('공부면적');
  await expect(page.locator('.land-price-history-v39:visible')).toHaveCount(1);
  expect(await page.locator('#unifiedDetailBodyV8').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await chart.scrollIntoViewIfNeeded(); await page.mouse.move(2, 2);
  await page.screenshot({path: info.outputPath('land-price.png')});
  expect(errors).toEqual([]);
});

test('the official price of the lot is set against the asking price', async ({page}, info) => {
  const errors = await open(page, info);
  if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption('land_sale'); else await page.locator('[data-market-v249=land_sale]').click();
  const id = await page.locator('#list .listing-land-card-v4').first().getAttribute('data-property-id'), item = server.listings.find(one => one.propertyId === id);
  await page.evaluate(one => JSUnifiedListingsV8.toggleCardDetail(one), id);
  const line = page.locator('.nv-land-official');
  await expect(page.locator('.nv-land-facts')).toBeVisible(); await expect(line).toBeHidden();
  const answer = (address, areaM2) => page.evaluate(([place, area]) => { const body = document.getElementById('unifiedDetailBodyV8'); JSWideDetailV26.referenceArea(body, body._saleCalculationItemV38, 'land', {address: place, areaM2: area, price: {available: true, wonPerM2: 1000000}, complete: true}); }, [address, areaM2]);
  await answer(item.address, item.saleDetails.landAreaM2);
  await expect(line).toContainText('매매가는 공시지가의 ' + (item.salePrice / 100 / item.saleDetails.landAreaM2).toLocaleString('ko-KR', {maximumFractionDigits: 1}) + '배');
  await expect(line).toContainText('330.6만원'); await expect(line).toContainText('광고면적과 같습니다');
  await answer(item.address, item.saleDetails.landAreaM2 / 2);
  await expect(line).toContainText('광고면적과 다릅니다');
  await answer('대전 서구 둔산동 1', item.saleDetails.landAreaM2);
  await expect(line).toBeHidden();
  expect(errors).toEqual([]);
});

const snapshot = () => JSON.stringify(server.listings);

test('editing one listing changes that listing only and stays after a reload', async ({page}, info) => {
  const errors = await open(page, info);
  const card = cards(page).nth(1), id = await idOf(card), others = JSON.stringify(server.listings.filter(item => item.propertyId !== id));
  await card.locator('[onclick*="openPropertyEdit"], .item-edit-btn-v630').first().click();
  const dialog = page.locator('.property-edit-dialog-v630');
  await expect(dialog).toBeVisible();
  await dialog.locator('#peRentV630').fill('123');
  await dialog.locator('#propertyEditSaveBtnV630').click();
  await expect.poll(() => Number(server.listings.find(item => item.propertyId === id).rent)).toBe(123);
  expect(JSON.stringify(server.listings.filter(item => item.propertyId !== id))).toBe(others);
  await expect(page.locator(`#list .item[data-memo-key-v104="property:${id}"] .price-main`)).toContainText('123');
  await page.reload(); await showList(page, info);
  await expect(page.locator(`#list .item[data-memo-key-v104="property:${id}"] .price-main`)).toContainText('123');
  expect(errors).toEqual([]);
});

test('a failed edit is reported and keeps the old value on the server', async ({page, request}, info) => {
  await open(page, info);
  const before = snapshot(), card = cards(page).nth(1);
  await card.locator('[onclick*="openPropertyEdit"], .item-edit-btn-v630').first().click();
  await page.locator('#peRentV630').fill('321');
  await control(request, 'fail=1');
  await page.locator('#propertyEditSaveBtnV630').click();
  await expect(card.locator('[data-state-saving-v225]')).toContainText('저장 중');
  // The shared save code tries again for about 11 seconds before it gives the form back.
  await expect(page.locator('#propertyEditStatusV630')).toContainText('저장하지 못했습니다', {timeout: 30000});
  await expect(page.locator('#peRentV630')).toHaveValue('321');
  expect(snapshot()).toBe(before);
  await control(request, 'fail=0');
});

test('every window wears the new design', async ({page}, info) => {
  test.slow();
  const errors = await open(page, info);
  await page.waitForFunction(() => window.openOperationsCenter && window.openUnifiedFavoritesV7 && window.openBuildCapacity);
  const go = 'rgb(12, 103, 82)';
  for (const [name, args, root, button, close] of [
    ['openQuickAddModal', [], '.quick-add-box', '.auto-save-btn', () => page.evaluate(() => closeQuickAddModal())],
    ['openBuildCapacity', ['서구 괴정동 46-1'], '.bc-dialog', '.bc-lookup', () => page.locator('.bc-close').click()],
    ['openUnifiedFavoritesV7', [], '.unified-favorite-dialog-v7', '#unifiedFavoriteAddV7', () => page.evaluate(() => closeUnifiedFavoritesV7())],
    ['openOperationsCenter', ['users'], '.operations-center-dialog', '#operationsTabUsers', () => page.locator('.operations-center-close').click()]
  ]) {
    await page.evaluate(([call, values]) => window[call](...values), [name, args]);
    const box = page.locator(root);
    await expect(box).toBeVisible();
    await expect(box.locator(button)).toBeVisible();
    if (name !== 'openOperationsCenter' || isPhone(info)) await expect(box.locator(button)).toHaveCSS('background-color', go);
    const over = await box.evaluate(node => node.getBoundingClientRect().right - innerWidth);
    expect(over, name).toBeLessThanOrEqual(0);
    await close();
    await expect(box).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('lot numbers are never cut on a computer', async ({page}, info) => {
  test.skip(isPhone(info), 'phones wrap the line');
  for (const width of [820, 1110, 1280, 1440]) {
    await page.setViewportSize({width, height: 860}); await page.goto(origin + '/new'); await page.locator('#list .item').first().waitFor();
    // Leave the width that a visible scroll bar takes.
    await page.addStyleTag({content: '#list { padding-right: 15px !important; }'}); const cut = [];
    for (let n = 0; n < 6; n++) {
      cut.push(...await page.locator('#list .item-address-text').evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent)));
      await page.locator('#list').evaluate(node => { (node.scrollHeight > node.clientHeight ? node : node.parentElement).scrollTop += 700; }); await page.waitForTimeout(100);
    }
    expect(cut).toEqual([]);
  }
});

test('a computer window as narrow as a phone wears the new design too', async ({page}, info) => {
  test.skip(isPhone(info), 'phones are covered above');
  await page.setViewportSize({width: 520, height: 860});
  await page.goto(origin + '/new'); await page.locator('#list .item').first().waitFor({state: 'attached'});
  for (const part of ['.jsm-app-header-v1', '.jsm-bottom-nav-v1']) await expect(page.locator(part)).toHaveCSS('background-color', 'rgb(20, 61, 52)');
  await page.locator('.jsm-bottom-nav-v1 button', {hasText: '매물'}).click();
  await expect(page.locator('#listToolbar')).toBeVisible();
  expect((await page.locator('#listToolbar').boundingBox()).height).toBeLessThan(64);
  await page.locator('#list .item .unified-thumb-v8').first().click();
  await expect(page.locator('#unifiedDetailDrawerV8')).toHaveClass(/open/);
  await expect.poll(async () => (await page.locator('#unifiedDetailDrawerV8').boundingBox()).width).toBe(520);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(520);
});

test('a printed memo leaves the advertising out and keeps what was typed', async ({page}, info) => {
  const memo = '(확인매물) / 롯백에서 오래 성업중인 자리\n[26.11.09] 임01000000000\n\n주차가능 · 괴정동 코너 상가 🏡저희가 직접 현장 확인하여 광고하는 매물입니다 🏡광고를 하지 못한 매물들도 많이 보유중입니다 🏡1층 17평 5000/250 🏡실전상가공인중개사사무소🏡';
  await fetch(origin + '/__preview/control?memo=' + encodeURIComponent(memo));
  await open(page, info); await showList(page, info);
  await page.waitForFunction(() => typeof window.printSelectedList === 'function');
  await page.locator('#list .item .action-select-check').first().evaluate(node => node.click());
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.printSelectedList(); })]), printed = popup.locator('.print-memo');
  for (const text of ['롯백에서 오래 성업중인 자리', '[26.11.09] 임01000000000', '괴정동 코너 상가', '1층 17평 5000/250']) await expect(printed).toContainText(text);
  for (const text of ['보유중', '공인중개사']) await expect(printed).not.toContainText(text);
  await popup.screenshot({path: info.outputPath('print.png')});
  // Only the paper is tidied: the listing keeps every word.
  expect(server.listings.every(one => one.memo === memo)).toBe(true);
});

test('the part of homes comes from the register by itself, and a failure says so and can be repeated', async ({page}, info) => {
  test.skip(isPhone(info), 'the calculator is for computers');
  const item = server.listings.find(one => one.saleCategory === 'building'); let asked = 0, broken = true;
  await open(page, info); await page.setViewportSize({width: 1612, height: 1000});
  await page.route('**/api/data?**', route => {
    const q = new URL(route.request().url()).searchParams; if (q.get('action') !== 'buildingRegister' || q.get('mode') !== 'full' || q.has('propertyId')) return route.fallback();
    asked++; return route.fulfill({json: broken ? {ok: true, buildings: [{floors: []}], endpointErrors: [{endpoint: 'floor'}]} : {ok: true, buildings: [{floors: [{mainUse: '소매점', area: 89.24}, {mainUse: '기타사무소', area: 89.24}, {mainUse: '단독주택', area: 86.6}, {mainUse: '단독주택', area: 86.6}]}]}});
  });
  await page.locator('[data-market-v249=building_sale]').click(); await showList(page, info);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), item.propertyId);
  const panel = page.locator('#nvPurchase'), tax = panel.locator('#nvPurchaseTax'), row = tax.locator('[data-tax-row=share]'), share = row.locator('input');
  await expect(panel).toBeVisible(); await panel.locator('[data-buy-act=taxOpen]').click(); await tax.getByRole('button', {name: '상가주택'}).click();
  await expect(row).toContainText('건축물대장에서 찾는 중'); await expect(row).toContainText('건축물대장을 받지 못했습니다'); expect(asked).toBe(2);
  broken = false; await row.getByRole('button', {name: '대장에서 다시 찾기'}).click();
  await expect(share).toHaveValue('49.2'); await expect(row).toContainText('건축물대장 층별 면적으로 계산'); await expect(row.getByRole('button')).toBeHidden(); expect(asked).toBe(3);
  await panel.locator('[data-buy-act=taxOpen]').evaluate(node => node.scrollIntoView()); await page.screenshot({path: info.outputPath('share-found.png')});
  // A ratio typed in wins; emptied, the one of the register is back.
  await share.fill('70'); await expect(row).toContainText('직접 넣은 비율'); await share.fill(''); await share.blur(); await expect(share).toHaveValue('49.2');
});

test('a plain house advertised as a building is taxed as a home without pressing anything', async ({page}, info) => {
  test.skip(isPhone(info), 'the calculator is for computers');
  const item = server.listings.find(one => one.saleCategory === 'building'); let asked = 0, release;
  const answer = new Promise(done => { release = done; }); item.saleDetails.buildingUse = '';
  await open(page, info); await page.setViewportSize({width: 1612, height: 1000});
  await page.route('**/api/data?**', async route => {
    const q = new URL(route.request().url()).searchParams; if (q.get('action') !== 'buildingRegister' || q.get('mode') !== 'full' || q.has('propertyId')) return route.fallback();
    asked++; await answer; return route.fulfill({json: {ok: true, buildings: [{registerType: '일반 · 일반건축물', familyCount: 1, floors: [{otherUse: '지하실', area: 49.08}, {mainUse: '단독주택', otherUse: '주택', area: 85.02}, {mainUse: '단독주택', otherUse: '주택', area: 49.62}]}]}});
  });
  await page.locator('[data-market-v249=building_sale]').click(); await showList(page, info);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), item.propertyId);
  const panel = page.locator('#nvPurchase'), tax = panel.locator('#nvPurchaseTax'), basis = panel.locator('[data-buy-basis]'), price = panel.locator('[data-buy=price]');
  await expect(basis).toContainText('건축물대장 확인 중');
  // What is being typed stays as typed when the register arrives.
  await price.fill('5억'); release();
  await expect(basis).toHaveText('주택 1채, 1.3%'); await expect(price).toHaveValue('5억'); await expect(panel.locator('[data-buy-out=tax]')).toHaveText('650만원'); expect(asked).toBe(1);
  await panel.locator('[data-buy-act=taxOpen]').click(); await expect(tax.getByRole('button', {name: '주택', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(tax.locator('[data-tax-check=big]')).toBeChecked(); await expect(tax.locator('[data-tax-help]')).toContainText('건축물대장에 주택만 있어');
  await panel.locator('[data-buy-act=taxOpen]').evaluate(node => node.scrollIntoView()); await page.screenshot({path: info.outputPath('tax-house.png')});
  // A choice made by hand wins.
  await tax.getByRole('button', {name: '상가·건물'}).click(); await expect(basis).toHaveText('상가·건물, 4.6%'); expect(asked).toBe(1);
});

test('the calculator takes the tax rules of the place from the address', async ({page}, info) => {
  test.skip(isPhone(info), 'the calculator is for computers');
  const item = server.listings.find(one => one.saleCategory === 'building' && !one.propertyId.endsWith('3')); item.address = '서울 강남구 역삼동 12-3'; item.saleCategory = 'house';
  await open(page, info); await page.setViewportSize({width: 1612, height: 1000});
  await page.locator('[data-market-v249=building_sale]').click(); await showList(page, info);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), item.propertyId);
  const panel = page.locator('#nvPurchase'), tax = panel.locator('#nvPurchaseTax'), total = panel.locator('[data-buy-out=tax]');
  await expect(panel).toBeVisible();
  // The price stands beside the vacancy, and the deposit beside the rent.
  const at = await panel.evaluate(node => Object.fromEntries(['price', 'vacancy', 'deposit', 'rent'].map(name => { const box = node.querySelector('[data-buy=' + name + ']').getBoundingClientRect(); return [name, [Math.round(box.left), Math.round(box.top)]]; })));
  expect([at.vacancy[1], at.rent[1], at.deposit[0], at.rent[0]]).toEqual([at.price[1], at.deposit[1], at.price[0], at.vacancy[0]]); expect(at.deposit[1]).toBeGreaterThan(at.price[1]); expect(at.rent[0]).toBeGreaterThan(at.deposit[0]);
  await panel.screenshot({path: info.outputPath('purchase-order.png')});
  await panel.locator('[data-buy=price]').fill('10억'); await panel.locator('[data-buy-act=taxOpen]').click();
  await tax.getByRole('button', {name: '주택', exact: true}).click(); await expect(tax.locator('[data-tax-check=zone]')).toBeChecked(); await expect(tax.locator('[data-tax-help]')).toContainText('서울 기준으로 계산했습니다 (조정대상지역)');
  await tax.getByRole('button', {name: '2채', exact: true}).click(); await expect(total).toHaveText('8,400만원'); await expect(tax).toContainText('공시가격이 1억원 이하');
  await tax.locator('[data-tax-check=moving]').check(); await expect(total).toHaveText('3,300만원');
  await panel.locator('[data-buy-act=taxOpen]').evaluate(node => node.scrollIntoView()); await page.screenshot({path: info.outputPath('tax-seoul.png')});
  await tax.getByRole('button', {name: '상가·건물'}).click(); await tax.getByRole('button', {name: '법인'}).click(); await expect(total).toHaveText('4,600만원');
  await tax.locator('[data-tax-check=young]').check(); await expect(total).toHaveText('9,400만원');
});

test('a building for sale opens with the purchase calculator beside it', async ({page}, info) => {
  await open(page, info);
  if (isPhone(info)) { await expect(page.locator('#nvPurchase')).toHaveCount(0); return; }
  await page.setViewportSize({width: 1612, height: 1000});
  await page.locator('.market-tabs-v249 button', {hasText: '건물매매'}).click();
  const cards = page.locator('#list .sale-photo-card-v356'), panel = page.locator('#nvPurchase'), field = name => panel.locator(`[data-buy="${name}"]`), value = name => panel.locator(`[data-buy-out="${name}"]`);
  await expect(cards.nth(2)).toBeVisible();
  // The register answers once the tax is opened below, so the amounts before it stand still.
  let release; const answer = new Promise(done => { release = done; });
  await page.route('**/api/data?**', async route => {
    if (new URL(route.request().url()).searchParams.get('action') !== 'buildingRegister') return route.fallback();
    await answer; return route.fulfill({json: {ok: true, buildings: [{floors: [{mainUse: '제1종근린생활시설', area: 100}, {mainUse: '다가구주택', area: 150}]}]}});
  });
  await cards.first().click({position: {x: 250, y: 30}});
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => {
    const box = id => document.getElementById(id).getBoundingClientRect();
    const card = box('nvPurchase'), detail = box('unifiedDetailDrawerV8');
    return [detail.left - card.right, card.top - detail.top].every(gap => Math.abs(gap - 12) < 2) && card.left >= box('sidebar').right + 11 && card.bottom <= innerHeight - 11;
  })).toBe(true);
  await expect(panel.locator('[data-buy-status]')).toHaveText('반영을 눌러야 매물 정보가 바뀝니다');
  // The tax of a building is there already, no brokerage is counted; the rate has to be told.
  await expect(field('taxRate')).toHaveValue('4.6'); await expect(panel).not.toContainText('중개보수');
  await expect(panel.locator('table input, textarea, [data-buy-act=add], [data-buy-act=paste]')).toHaveCount(0);
  await field('price').fill('10억'); await field('deposit').fill('1억5천'); await field('rent').fill('500');
  await panel.locator('[data-share="40"]').click();
  await expect(field('loan')).toHaveValue('40,000'); await expect(panel.locator('[data-share="40"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(value('yield')).toHaveText('대출 금리를 넣어 주세요'); await expect(value('net')).toHaveText('-');
  await field('rate').fill('6');
  await expect(value('interest')).toHaveText('200만원'); await expect(value('net')).toHaveText('300만원'); await expect(value('need')).toHaveText('4억 9,600만원');
  await expect(value('yield')).toHaveText('7.26%'); await expect(value('plain')).toHaveText('대출 없이 사면 6.7%');
  await panel.evaluate(node => { node.querySelector('.nv-buy-body').scrollTop = 0; }); await page.screenshot({path: info.outputPath('purchase-top.png')});
  // Pressing the tax asks only what changes it: the building, the buyer and their homes.
  const tax = panel.locator('#nvPurchaseTax'), choose = (name, text) => tax.locator(`[data-tax-row=${name}]`).getByRole('button', {name: text, exact: true});
  // Homes above shops are found in the register, whatever the advertisement calls the building.
  release();
  await panel.locator('[data-buy-act=taxOpen]').click(); await expect(tax).toBeVisible();
  await expect(value('tax')).toHaveText('2,500만원'); await expect(field('share')).toHaveValue('60'); await expect(tax.getByRole('button', {name: '상가주택'})).toHaveAttribute('aria-pressed', 'true'); await expect(tax.locator('[data-tax-help]')).toContainText('주택과 상가가 함께'); await expect(tax.locator('[data-tax-help]')).toContainText('대전 기준'); await expect(tax.locator('[data-tax-row=zone]')).toBeHidden();
  await choose('kind', '상가·건물').click();
  await expect(value('tax')).toHaveText('4,600만원'); await expect(tax.locator('[data-tax-row=homes]')).toBeHidden(); await page.screenshot({path: info.outputPath('tax-shop.png')});
  await choose('kind', '주택').click(); await expect(value('tax')).toHaveText('3,300만원');
  await choose('homes', '3채').click(); await expect(value('tax')).toHaveText('8,400만원'); await expect(value('need')).toHaveText('5억 3,400만원');
  await tax.locator('[data-tax-check=cheap]').check(); await expect(value('tax')).toHaveText('3,300만원'); await tax.locator('[data-tax-check=cheap]').uncheck();
  await choose('company', '법인').click(); await expect(value('tax')).toHaveText('1억 2,400만원'); await expect(tax.locator('[data-tax-row=homes]')).toBeHidden();
  await choose('company', '개인').click(); await choose('homes', '1채').click(); await tax.locator('[data-tax-check=first]').check(); await expect(value('tax')).toHaveText('3,100만원');
  await tax.locator('[data-tax-check=first]').uncheck();
  await choose('kind', '상가주택').click(); await expect(field('share')).toHaveValue('60'); await expect(value('tax')).toHaveText('2,500만원'); await expect(panel.locator('[data-buy-basis]')).toHaveText('주택 1채, 주택 1.1% 상가 4.6%');
  await panel.locator('[data-buy-act=taxOpen]').evaluate(node => node.scrollIntoView()); await page.screenshot({path: info.outputPath('tax-mixed.png')});
  await field('share').fill('50'); await expect(value('tax')).toHaveText('2,850만원');
  // A rate typed in wins until it is emptied again.
  await field('taxRate').fill('1'); await expect(value('tax')).toHaveText('1,000만원'); await field('taxRate').fill(''); await field('taxRate').blur(); await expect(value('tax')).toHaveText('2,850만원');
  await choose('kind', '상가·건물').click(); await expect(value('tax')).toHaveText('4,600만원'); await panel.locator('[data-buy-act=taxOpen]').click(); await expect(tax).toBeHidden();
  await expect(panel.locator('[data-buy-lines]')).toBeVisible(); await expect(panel.locator('[data-buy=extra], [data-buy=expense]')).toHaveCount(0); await expect(panel.locator('[data-buy-lines]')).toContainText('4,600만원');
  await page.setViewportSize({width: 1612, height: 1400}); await page.screenshot({path: info.outputPath('purchase-all.png')}); await page.setViewportSize({width: 1612, height: 1000});
  await field('vacancy').fill('10'); await expect(value('net')).toHaveText('250만원');
  await field('vacancy').fill('');
  await field('funds').fill('3억');
  await expect(panel.locator('[data-buy-answer]')).toHaveText('1억 9,600만원 부족해요');
  await panel.locator('[data-buy-act=borrow]').click();
  await expect(field('loan')).toHaveValue('59,600');
  await expect(panel.locator('[data-buy-answer]')).toHaveText('자금이 딱 맞아요');
  await panel.locator('[data-buy-act=save]').click();
  await expect(panel.locator('footer')).toContainText('내 계정에 저장됨');

  // The customer and the rate stay while buildings are compared; the amounts belong to one building.
  await cards.nth(1).click({position: {x: 250, y: 30}});
  await expect(field('price')).not.toHaveValue('100,000');
  await expect(field('funds')).toHaveValue('30,000'); await expect(field('rate')).toHaveValue('6');
  await page.reload();
  await page.locator('.market-tabs-v249 button', {hasText: '건물매매'}).click(); await expect(page.locator('#mapListingCountV825')).toHaveAttribute('data-pending', 'false'); await page.waitForTimeout(500);
  await cards.first().click({position: {x: 250, y: 30}});
  await expect(field('deposit')).toHaveValue('15,000'); await expect(field('rent')).toHaveValue('500');
  await expect(field('loan')).toHaveValue('59,600');

  await panel.locator('[data-buy-act=close]').click();
  await expect(panel).toBeHidden();
  await cards.nth(2).click({position: {x: 250, y: 30}});
  // Closing it once does not keep it away from the next building.
  await expect(panel).toBeVisible(); await panel.locator('[data-buy-act=close]').click(); await expect(panel).toBeHidden();
  await page.locator('#nvPurchaseTab').click(); await expect(panel).toBeVisible();
  // An ordinary laptop still has room for it.
  await page.locator('#unifiedDetailDrawerV8 > header button').last().click(); await page.setViewportSize({width: 1366, height: 768});
  await cards.nth(1).click({position: {x: 250, y: 30}}); await expect(panel).toBeVisible();
  expect(await page.evaluate(() => document.getElementById('nvPurchase').getBoundingClientRect().left - document.getElementById('sidebar').getBoundingClientRect().right)).toBeGreaterThanOrEqual(11);
  await page.locator('#unifiedDetailDrawerV8 > header button').last().click();
  await expect(panel).toBeHidden(); await expect(page.locator('#nvPurchaseTab')).toBeHidden();
});

// The width of a Galaxy Fold: the outer screen, then the inner one held upright.
test.describe('phones', () => {
  test.beforeEach(({page}, info) => { test.skip(!page || !isPhone(info), 'computers have their own screen'); });
  const root = (page, name) => page.evaluate(one => document.documentElement.hasAttribute(one), name);
  const box = (page, selector) => page.locator(selector).boundingBox();
  const press = async (page, lowest) => {
    let place; await expect.poll(async () => { place = await page.evaluate(low => {
      const all = [...document.querySelectorAll('#map .admin-region-cluster-v655')].map(node => { const area = node.getBoundingClientRect(); return {x: area.x + area.width / 2, y: area.y + area.height / 2, name: node.querySelector('strong').textContent, node}; })
        .filter(one => document.elementFromPoint(one.x, one.y)?.closest('button') === one.node).sort((a, b) => a.y - b.y).map(({node, ...one}) => one);
      return low ? all.at(-1) : all[0];
    }, lowest); return !!place; }).toBe(true);
    await page.touchscreen.tap(place.x, place.y);
    await expect.poll(() => cards(page).evaluateAll((nodes, dong) => nodes.length > 0 && nodes.every(node => node.textContent.includes(dong)), place.name)).toBe(true);
    return place.name;
  };

  test('a place pressed on the map brings its listings over the lower half, and the map stays usable', async ({page}, info) => {
    await page.setViewportSize({width: 360, height: 700});
    const errors = await open(page, info);
    await showMap(page, info);
    await expect.poll(() => clickable(page, '.admin-region-cluster-v655')).toBeGreaterThanOrEqual(0);
    const first = await press(page, true);
    expect(await root(page, 'data-nv-half')).toBe(true);
    const sheet = page.locator('#nvSheet');
    await expect(sheet).toContainText(/매물 \d+개/);
    await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
    // The pressed place was behind the listings and moved above them.
    await expect.poll(async () => (await page.locator('.admin-region-cluster-v655').filter({has: page.locator('strong').getByText(first, {exact: true})}).boundingBox()).y).toBeLessThan((await box(page, '#sidebar')).y - 40);
    expect(await press(page, false)).not.toBe(first);
    await info.attach('half', {body: await page.screenshot({path: info.outputPath('half.png')}), contentType: 'image/png'});
    // Up is the whole list, the menu too, and down is the map.
    await sheet.click();
    await expect(sheet).toBeHidden(); await expect(page.locator('#listSearchV313')).toBeVisible();
    await showMap(page, info); await press(page, false); await expect(sheet).toBeVisible();
    let grip = null;
    await expect.poll(async () => { const last = grip; grip = await sheet.boundingBox(); return !!last && last.y === grip.y; }).toBe(true);
    await page.mouse.move(grip.x + 150, grip.y + 20); await page.mouse.down(); await page.mouse.move(grip.x + 150, grip.y + 140, {steps: 4}); await page.mouse.up();
    await expect(page.locator('html')).toHaveAttribute('data-jsm-mobile-view', 'map');
    await showList(page, info); await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('an unfolded phone shows the map beside the list, and a detail covers the map alone', async ({page}, info) => {
    await page.setViewportSize({width: 690, height: 743});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/new');
    // Nothing is pressed: both are there from the start.
    await expect(cards(page).first()).toBeVisible();
    await decoded(page.locator('#list .item .unified-thumb-v8 img').first());
    await expect(badge(page)).toHaveAttribute('data-pending', 'false');
    const map = await box(page, '#map'), list = await box(page, '#sidebar');
    expect(map.width).toBeGreaterThan(300); expect(Math.abs(map.x + map.width - list.x)).toBeLessThanOrEqual(1); expect(list.x + list.width).toBeCloseTo(690, 0);
    await press(page, false);
    expect(await root(page, 'data-nv-half')).toBe(false);
    await cards(page).first().locator('.unified-thumb-v8').click();
    const drawer = page.locator('#unifiedDetailDrawerV8');
    await expect(drawer).toBeVisible(); await expect(drawer.locator('.wide-detail-prices-v26')).toBeInViewport();
    // It slides in; where it comes to rest is what counts.
    await expect.poll(async () => (await drawer.boundingBox()).x).toBe(0);
    const detail = await drawer.boundingBox();
    expect(detail.x).toBe(0); expect(detail.width).toBeLessThanOrEqual(list.x + 1);
    await expect(page.locator('.jsm-bottom-nav-v1')).toBeVisible();
    const title = await page.locator('#unifiedDetailTitleV8').textContent();
    await page.evaluate(shown => { const other = [...document.querySelectorAll('#list .item')].find(node => !node.textContent.includes(shown)); other.scrollIntoView(); other.querySelector('.unified-thumb-v8').click(); }, title);
    await expect(page.locator('#unifiedDetailTitleV8')).not.toHaveText(title);
    await info.attach('unfolded', {body: await page.screenshot({path: info.outputPath('unfolded.png')}), contentType: 'image/png'});
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await drawer.locator(':scope > header button').last().click();
    // The map can have the whole width, and folding gives one column again.
    await showMap(page, info);
    await expect.poll(async () => (await box(page, '#map')).width).toBe(690);
    await showList(page, info);
    await page.setViewportSize({width: 360, height: 700});
    await expect.poll(() => root(page, 'data-nv-split')).toBe(false);
    await showList(page, info);
    await expect.poll(async () => (await box(page, '#sidebar')).width).toBe(360);
    expect(errors).toEqual([]);
  });

  test('the map tools wait behind one button, with their names', async ({page}, info) => {
    const errors = await open(page, info);
    await showMap(page, info);
    const shown = () => page.locator('#mapQuickTools .map-quick-tool-btn').evaluateAll(all => all.filter(one => one.offsetWidth).map(one => one.querySelector('span').textContent));
    expect(await shown()).toHaveLength(3);
    await page.locator('.nv-tools-btn').click();
    expect(await shown()).toEqual(expect.arrayContaining(['보기', '로드뷰', '측정', '지도 종류', '주차장', '학군', '현위치', '사무실', '더보기']));
    await page.locator('#mapQuickViewBtn').click();
    await expect(page.locator('#mapQuickHideDoneBtn')).toBeVisible();
    await info.attach('tools', {body: await page.screenshot({path: info.outputPath('tools.png')}), contentType: 'image/png'});
    // A chosen tool leaves the map free and stays in sight while it is on.
    await page.locator('#mapParkingBtnV1').click();
    await expect(page.locator('#mapQuickTools')).not.toHaveAttribute('data-nv-open', '');
    await expect(page.locator('#mapParkingBtnV1')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('two places can be chosen with a finger and joined as one building', async ({page}, info) => {
    const errors = await open(page, info);
    await showMap(page, info);
    await page.evaluate(() => map.setLevel(3)); await page.waitForTimeout(1000);
    await page.evaluate(() => toggleMultiClusterMode());
    for (const chosen of [1, 2]) {
      const place = await page.evaluate(() => { const free = [...document.querySelectorAll('#map .circle-marker:not(.selected)')].map(node => { const area = node.getBoundingClientRect(); return {x: area.x + area.width / 2, y: area.y + area.height / 2, node}; }).filter(one => document.elementFromPoint(one.x, one.y)?.closest('.circle-marker') === one.node).sort((a, b) => a.y - b.y)[0]; return free && {x: free.x, y: free.y}; });
      expect(place, 'a place that is not chosen yet stays above the listings').toBeTruthy();
      await page.touchscreen.tap(place.x, place.y);
      await expect.poll(() => page.evaluate(() => selectedGroupKeys.length)).toBe(chosen);
      await page.waitForTimeout(600);
    }
    await info.attach('joining', {body: await page.screenshot({path: info.outputPath('joining.png')}), contentType: 'image/png'});
    const listed = await page.evaluate(() => visibleListItems.length);
    expect(listed).toBeGreaterThan(1);
    await page.locator('[data-building-create]').first().click();
    await expect(page.locator('dialog[open]')).toContainText('적용할 매물 ' + listed + '개');
    expect(errors).toEqual([]);
  });

  test('conditions can be changed while looking at the list', async ({page}, info) => {
    await open(page, info);
    const before = await count(page);
    await page.locator('[data-lease-open=Rent]').click();
    await page.locator('#leaseMapFilterPanelV308 .lease-filter-presets-v308 button').first().click();
    await expect.poll(() => count(page)).toBeLessThan(before);
    await page.locator('#leaseMapFilterPanelV308 [data-close]').click();
    await expect(cards(page).first()).toBeVisible();
    await expect(page.locator('#listSearchV313')).toHaveAttribute('placeholder', /매물 [\d,]+개에서 찾기/);
  });
});

test('a neighbourhood of 5,000 homes is not marked as a unit of the building', async ({page}, info) => {
  const home = server.listings.find(item => item.saleCategory === 'building' && item.state !== '계약완료');
  home.memo = home.advertisedMemo = '반경 500m 5,000세대 배후\n2층 원룸 3개';
  await open(page, info);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), home.propertyId);
  const memo = page.locator('#unifiedDetailDrawerV8 .unified-detail-memo-v8');
  await expect(memo).toContainText('5,000세대');
  expect(await memo.locator('mark').allTextContents()).not.toContainEqual(expect.stringMatching(/^000/));
  await expect(memo.locator('mark').first()).toContainText('2층');
});

test('ticked sales are for the actions above the list, nothing offers to compare them', async ({page}, info) => {
  await open(page, info);
  for (const market of ['building_sale', 'land_sale']) {
    if (isPhone(info)) await page.locator('.jsm-search-v1 select').selectOption(market); else await page.locator('[data-market-v249=' + market + ']').click();
    await showList(page, info);
    await expect.poll(() => page.locator('#list .item').first().evaluate(node => node.classList.contains('listing-land-card-v4') ? 'land_sale' : node.classList.contains('listing-building-card-v5') ? 'building_sale' : 'lease')).toBe(market);
    for (const index of [0, 1]) await page.locator('#list .item .action-select-check').nth(index).check();
    await expect(page.locator('#sidebar').getByText('2건 선택').first()).toBeVisible();
    await expect(page.locator('#saleComparisonTrayV5')).toBeHidden();
    await info.attach('ticked-' + market, {body: await page.screenshot({path: info.outputPath('ticked-' + market + '.png')}), contentType: 'image/png'});
    await cards(page).first().locator('.unified-thumb-v8').click({position: {x: 60, y: 20}});
    const drawer = page.locator('#unifiedDetailDrawerV8');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', {name: '선택 매물 비교'})).toHaveCount(0);
    await page.keyboard.press('Escape'); await expect(drawer).toHaveAttribute('aria-hidden', 'true');
    for (const index of [0, 1]) await page.locator('#list .item .action-select-check').nth(index).uncheck();
  }
});

test('a detail opens with its price, says nothing twice and calls no fee by its name', async ({page}, info) => {
  const lease = server.listings.find(item => item.tradeType === 'lease' && item.state !== '계약완료'), sale = server.listings.find(item => item.saleCategory === 'building' && item.state !== '계약완료');
  lease.fee = 0; lease.premium = 0;
  await open(page, info);
  const drawer = page.locator('#unifiedDetailDrawerV8'), said = (label, node = 'dt') => drawer.locator('.wide-detail-primary-v26 dl > div').filter({has: page.locator('dt').getByText(label, {exact: true})}).locator(node);
  const word = target => target.evaluate(node => [getComputedStyle(node).fontSize, getComputedStyle(node, '::after').content]);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), lease.propertyId);
  await expect(drawer).toBeVisible();
  for (const label of ['관리비', '권리금']) await expect.poll(() => word(said(label, 'dd'))).toEqual(['0px', '"없음"']);
  await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), sale.propertyId);
  await expect(drawer.locator('.sale-overview-price-v2')).toBeVisible();
  const top = selector => drawer.locator(selector).first().evaluate(node => node.getBoundingClientRect().y);
  await expect(drawer.locator('.unified-detail-source-address-v827 > strong')).toBeHidden();
  expect(await top('.sale-overview-price-v2')).toBeLessThan(await top('.unified-detail-source-address-v827'));
  await expect.poll(() => word(said('단순 연 수익률'))).toEqual(['0px', '"수익률"']);
  // Three amounts stand on one line.
  expect(new Set(await drawer.locator('.building-money-grid-v183 > div').evaluateAll(all => all.filter(one => one.offsetWidth).slice(0, 3).map(one => Math.round(one.getBoundingClientRect().y)))).size).toBe(1);
  await info.attach('sale', {body: await page.screenshot({path: info.outputPath('sale.png')}), contentType: 'image/png'});
});

test('the sign of a lift is as large as its place in the line', async ({page}, info) => {
  await open(page, info);
  await showList(page, info);
  await expect(page.locator('#list .item-elevator-v650:not([hidden]) svg').first()).toBeVisible();
  const read = () => page.locator('#list .item-elevator-v650:not([hidden])').evaluateAll(all => all.filter(one => one.offsetWidth).map(one => { const place = one.getBoundingClientRect(), sign = one.querySelector('svg').getBoundingClientRect(); return [sign.width <= place.width + .5, sign.height <= place.height + .5]; }));
  // The rows may be drawn anew at this moment, so read until signs stand there; every one must fit.
  let sizes = []; await expect.poll(async () => (sizes = await read()).length).toBeGreaterThan(0);
  expect(sizes.flat()).not.toContain(false);
});

test('a lift and the height of the building come from what is already known of the lot, at once on a second visit', async ({page}, info) => {
  const asked = []; page.on('request', one => { const action = new URL(one.url()).searchParams.get('action'); if (/^building/.test(action || '')) asked.push(action); });
  await open(page, info);
  await showList(page, info);
  const seen = () => page.evaluate(() => [...document.querySelectorAll('#list .item')].map(card => [card.dataset.propertyId, !!card.querySelector('.item-elevator-v650')?.offsetWidth, card.dataset.nvFloor || '']));
  const expected = rows => rows.map(([id]) => { const item = server.listings.find(one => one.propertyId === id); return [id, item.buildingElevators > 0, (item.floor < 0 ? '지하' + -item.floor : item.floor) + '층']; });
  await expect(page.locator('#list .item .item-elevator-v650:not([hidden])').first()).toBeVisible();
  const first = await seen(); expect(first.length).toBeGreaterThan(3); expect(first).toEqual(expected(first));
  // The list itself says nothing of a lift, as on the real service.
  expect(asked).toEqual(['buildingLots']);
  // Known on the device: shown with the row, though the service stays silent.
  await page.route(url => url.searchParams.get('action') === 'buildingLots', route => route.abort());
  await page.reload(); await expect(page.locator('#mapListingCountV825')).toHaveAttribute('data-pending', 'false'); await showList(page, info);
  await expect(page.locator('#list .item').first()).toBeVisible();
  const again = await seen(); expect(again.length).toBeGreaterThan(3); expect(again).toEqual(expected(again));
});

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

test('one press of the heart keeps a listing, and the window beside it changes the folder', async ({page}, info) => {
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
  // The next heart works with one press while the window of the first is still open, and opens no detail.
  await heart(1).click();
  await expect(heart(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('p')).toHaveText('‘카페 손님’ 폴더에 찜했습니다');
  await expect(page.locator('#unifiedDetailDrawerV8.open')).toHaveCount(0);
  expect((await kept())[0][1].slice().sort()).toEqual(ids.slice().sort());
  // Just kept: another folder takes it over. The same name twice is refused.
  if (isPhone(info)) { await expect(panel.locator('[data-folder]').first()).toBeHidden(); await panel.locator('[data-fav=pick]').click(); }
  await panel.locator('[data-fav=new]').click(); await panel.locator('input').fill('카페 손님'); await page.keyboard.press('Enter');
  await expect(panel.locator('p')).toHaveText('같은 이름의 폴더가 있습니다');
  await panel.locator('input').fill('공장 자리'); await page.keyboard.press('Enter');
  await expect(panel.locator('[aria-pressed=true]')).toHaveText('공장 자리');
  expect(await kept()).toEqual([['카페 손님', [ids[0]]], ['공장 자리', [ids[1]]]]);
  await page.keyboard.press('Escape'); await expect(panel).toBeHidden(); await expect(heart(1)).toBeFocused();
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
  await heart.click();
  await expect(panel.locator('p')).toContainText('저장하지 못했습니다');
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
});

test('a heart pressed before the folders are there is kept as soon as they are', async ({page}, info) => {
  await open(page, info);
  const heart = page.locator('#list .item > .nv-heart').first(), panel = page.locator('#nvFavorite'), folder = {id: 'fav_a', name: '손님', itemKeys: [], createdAt: '2026-01-01', updatedAt: '2026-01-01'};
  await page.waitForFunction(() => window.JSV6ListStore);
  await page.evaluate(one => { JSV6ListStore.save('favorite', [one]); window.__store = JSV6ListStore; window.JSV6ListStore = undefined; }, folder);
  await heart.click(); await expect(panel.locator('p')).toHaveText('찜 폴더를 불러오는 중입니다'); await expect(heart).toHaveAttribute('aria-pressed', 'false');
  // The rows still settle at this moment: that does not lose the press.
  await page.evaluate(() => { document.getElementById('list').dispatchEvent(new Event('scroll')); window.dispatchEvent(new Event('resize')); });
  await page.evaluate(() => { window.JSV6ListStore = window.__store; });
  await expect(panel.locator('p')).toHaveText('‘손님’ 폴더에 찜했습니다'); await expect(heart).toHaveAttribute('aria-pressed', 'true');
  // A new device: the window asks for a first folder, then the folders of the account arrive.
  await page.keyboard.press('Escape'); await page.evaluate(() => JSV6ListStore.save('favorite', []));
  await heart.click(); await expect(panel.locator('input')).toBeVisible();
  await page.evaluate(one => { JSV6ListStore.save('favorite', [one]); }, folder);
  await expect(panel.locator('input')).toBeHidden(); await expect(panel.locator('p')).toHaveText('담을 폴더를 골라 주세요');
  await panel.locator('[data-folder]').click(); await expect(heart).toHaveAttribute('aria-pressed', 'true');
});

test('the heart sits in the lower right corner of the photo in every market and covers no text', async ({page}, info) => {
  for (const width of isPhone(info) ? [360, 390, 673] : [1400, 1000]) {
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
  await expect(foot).toHaveText(isPhone(info) ? ['내용 읽기', '등록하기'] : ['등록하기', '입력값 복사', '입력초기화']);
  await modal.locator('#qaRaw').fill('대전 서구 용문동 272-14 1층 상가 보증금 2000 월세 110 관리비 5 권리금 1000 30평 010-0000-0000');
  await modal.getByRole('button', {name: '내용 읽기'}).click();
  await expect(modal.locator('#qaDeposit')).toHaveValue('2000'); await expect(modal.locator('#quickAddPreview b').first()).toHaveAttribute('data-word', '읽은 내용');
  // Every field stands under its heading and says its unit; a sale's own fields come after the text that fills them.
  expect(await modal.locator('.nv-group').evaluateAll(all => all.map(one => one.dataset.word))).toEqual(['기본', '금액', '면적 · 상태', '연락처 · 메모']);
  expect(await modal.locator('label[data-unit]').evaluateAll(all => all.map(one => one.textContent.trim() + one.dataset.unit))).toEqual(['보증금만원', '월세만원', '관리비만원', '권리금만원', '평수평']);
  expect(await modal.locator('#qaState option').first().evaluate(one => [one.label, one.value])).toEqual(['계약가능', '']);
  await modal.locator('#qaTradeMode').selectOption('building_sale'); const [text, price] = await Promise.all(['#qaRaw', '#qaSalePrice'].map(one => modal.locator(one).boundingBox())); expect(price.y).toBeGreaterThan(text.y + text.height); await modal.locator('#qaTradeMode').selectOption('lease');
  if (!isPhone(info)) { await expect(modal.locator('.nv-add-rest')).toBeHidden(); await modal.getByRole('button', {name: '매물 등록 닫기'}).click(); await expect(modal).toBeHidden(); return; }
  for (const button of await foot.all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  // The white sheet goes down to the last line.
  const rest = modal.locator('.nv-add-rest'); await rest.scrollIntoViewIfNeeded();
  expect(await modal.evaluate(node => node.querySelector('.quick-add-tip').getBoundingClientRect().bottom <= node.querySelector('.quick-add-box').getBoundingClientRect().bottom + 1)).toBe(true);
  await rest.getByRole('button', {name: '입력초기화'}).click(); await expect(modal.locator('#qaDeposit')).toHaveValue('');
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
  const items = page.locator('.jsm-more-grid-v1 > button:visible'); await expect(items).toHaveCount(6);
  await expect(page.locator('.jsm-more-grid-v1 [data-mobile-action=favorites]')).toBeHidden(); await expect(page.locator('.jsm-bottom-nav-v1 [data-mobile-view=favorites]')).toBeVisible();
  expect(new Set(await items.locator('svg').evaluateAll(all => all.map(one => one.innerHTML))).size).toBe(6);
  await page.locator('.jsm-more-grid-v1 [data-mobile-action=filter]').click(); await expect(page.locator('.v6-detail-sheet')).toBeVisible();
});

test('the operations center begins with what waits for a person, with the same numbers', async ({page}, info) => {
  await open(page, info); await page.waitForFunction(() => window.openOperationsCenter); await page.evaluate(() => openOperationsCenter('dashboard'));
  const cards = page.locator('.operations-stat-card'); await expect(cards).toHaveCount(6);
  const read = await cards.evaluateAll(all => all.map(card => ({top: card.getBoundingClientRect().top, left: card.getBoundingClientRect().left, was: card.querySelector('span').textContent, now: getComputedStyle(card.querySelector('span'), '::after').content, size: getComputedStyle(card.querySelector('em') || card.querySelector('span')).fontSize, value: card.querySelector('strong').offsetWidth})).sort((a, b) => a.top - b.top || a.left - b.left));
  expect(read.map(one => one.was)).toEqual(['검증 대기', '거래확인 후보', '활성 통합매물', '수집 원본', '변경 이력', '최근 자동정리']);
  expect(read.map(one => one.now)).toEqual(['"같은 매물인지 볼 것"', '"거래된 것 같은 매물"', '"전체 매물"', '"모아온 광고"', '"고친 기록"', isPhone(info) ? '"정리한 중복"' : '"자동으로 정리한 중복"']);
  for (const one of read) { expect(one.size).toBe('0px'); expect(one.value).toBeGreaterThan(0); }
  // The live numbers have six digits: the name beside them stays on one line.
  await cards.locator('strong').evaluateAll(all => all.forEach(one => { one.textContent = '350,832'; }));
  expect((await cards.locator('span').evaluateAll(all => all.map(one => one.offsetHeight))).filter(one => one > 34)).toEqual([]);
  await cards.filter({hasText: '검증 대기'}).click(); await expect(page.locator('#operationsReviewsPanel')).toBeVisible();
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
  expect(await dialog.locator('.nv-group').evaluateAll(all => all.map(one => one.dataset.word))).toEqual(['기본', '면적', '임대', '대출 · 수익', '용도 · 연락처 · 상태']);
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
  await expect(card.nth(0).locator('.operations-history-meta-v1 span')).toHaveAttribute('data-word', '고친 사람: 실장');
  expect(await told(line(0, 0).locator('b, span, em'))).toEqual(['상태', '계약가능', undefined]); expect(await told(line(0, 1).locator('b, span, em'))).toEqual(['보증금', '8,000만원', '1억 2,500만원']);
  expect(await told(card.nth(1).locator('.operations-history-meta-v1 span'))).toEqual(['고친 사람: someone.new']); await expect(line(1, 0)).toHaveAttribute('data-nv-change', 'added'); expect(await told(line(1, 0).locator('em'))).toEqual(['12월 퇴거 예정']); await expect(line(1, 0).locator('span')).toBeHidden();
  expect(await told(card.nth(2).locator('.operations-history-meta-v1 span'))).toEqual(['고친 사람: 자동 처리']); expect(await told(line(2, 0).locator('span, em'))).toEqual(['무권리 점포', '권리금 500']);
  expect(await told(line(2, 1).locator('b, span, em'))).toEqual(['매매가', '6억 5,000만원', '12억 4,000만원']); expect(await told(line(2, 2).locator('b, span, em'))).toEqual(['대지·토지면적', '201.12㎡', undefined]);
  expect(await told(card.nth(0).locator('time'))).toEqual([expect.stringMatching(/^\d+월 \d+일 (오전|오후) [1-9]\d?:\d\d$/)]);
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
  await row.nth(2).locator('input').click(); await expect(row.nth(2).locator('button')).toBeVisible(); await expect(save.locator('visible=true')).toHaveCount(1); expect(await told(row.nth(2).locator('.operations-user-active-v1 span'))).toEqual(['막아둠']);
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
  await expect(form.locator('.nv-hold-now + p')).toHaveAttribute('data-word', /확인을 마칠 수 없습니다/); await expect(form.locator('.nv-hold-open')).toBeDisabled();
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
  await hold.click(); await expect(dialog.locator('h2')).toHaveText('보류 사유 선택'); await expect(dialog.locator('h2')).not.toHaveAttribute('data-word');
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
