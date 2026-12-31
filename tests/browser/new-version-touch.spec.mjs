import {expect, test} from '@playwright/test';
import {cards, eachWithServer, idOf, open, showList, showMap} from './new-version-helpers.mjs';

eachWithServer();
const shot = async (box, info, name) => { await box.page().waitForTimeout(500); await box.screenshot({path: info.outputPath(name + '.png')}); };
const boxes = async (page, count) => { for (let n = 0; n < count; n++) await page.locator('#list .item .action-select-check').nth(n).evaluate(node => { node.checked = true; node.dispatchEvent(new Event('change', {bubbles: true})); }); await page.waitForTimeout(400); };
const market = async (page, kind) => { await page.evaluate(one => JSListingTradeV1.setMode(one), kind); await expect(page.locator('#list .item').first()).toBeVisible(); };

test('a text fills the fields one by one, and what it did not tell stays yellow', async ({page}, info) => {
  const errors = await open(page, info); await page.evaluate(() => openQuickAddModal()); const box = page.locator('#quickAddModal .quick-add-box'), say = box.locator('.nv-fill-say');
  await page.locator('#qaRaw').fill('대전 서구 용문동 272-14 1층 상가 보증금 2000 월세 110 관리비 5 30평'); await box.getByRole('button', {name: '글로 채우기'}).first().click();
  const seen = await box.locator('[data-nv-filled], [data-nv-miss]').evaluateAll(all => all.map(one => [!!one.querySelector('input').value.trim(), one.hasAttribute('data-nv-filled')])), full = seen.filter(one => one[0]).length;
  expect(seen.length).toBeGreaterThan(5); expect(full).toBeGreaterThan(3); expect(seen.every(one => one[0] === one[1])).toBe(true); await expect(say).toHaveText(new RegExp('^' + seen.length + '칸 중 ' + full + '칸이 찼습니다'));
  await expect(page.locator('#qaRent')).toHaveValue(/110/); await shot(box, info, 'fill'); const miss = box.locator('[data-nv-miss] input'); const left = await miss.count(); await miss.first().fill('010-0000-0000'); await expect(miss).toHaveCount(left - 1);
  await page.evaluate(() => closeQuickAddModal()); await page.evaluate(() => openQuickAddModal()); await expect(box.locator('[data-nv-miss], [data-nv-filled]')).toHaveCount(0); expect(errors).toEqual([]);
});

test('a dropped file goes the same way as a chosen one, and a wrong one is refused by the app', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); await market(page, 'building_sale'); await page.locator('#list .item').first().getByRole('button', {name: /첨부/}).click(); const box = page.locator('#listingAttachmentsDialogV181'), said = box.locator('[role=status]').first(); await expect(box.locator('[data-add]')).toBeEnabled();
  const drop = (name, type) => box.evaluate((node, [name, type]) => { const data = new DataTransfer(); data.items.add(new File(['%PDF-1.4 test'], name, {type})); const send = kind => node.querySelector('.nv-drop').dispatchEvent(new DragEvent(kind, {bubbles: true, cancelable: true, dataTransfer: data})); const over = !send('dragover') && node.hasAttribute('data-nv-over'); return [over, !send('drop'), node.hasAttribute('data-nv-over')]; }, [name, type]);
  expect(await drop('설명.txt', 'text/plain')).toEqual([true, true, false]); await expect(said).toContainText('첨부할 수 있습니다'); await expect(box.locator('[data-files]')).not.toContainText('설명.txt');
  await drop('평면도.pdf', 'application/pdf'); await expect(box.locator('[data-files]')).toContainText('평면도.pdf'); await expect(box).toHaveAttribute('data-nv-sending', 'done'); await expect(box.locator('input[type=file]')).toHaveCount(0); await shot(box, info, 'drop'); expect(errors).toEqual([]);
});

test('a finished contract is stamped only after it was saved, and is undone at once', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); const id = await idOf(cards(page).first()), stamp = page.locator('.nv-stamp'); page.on('dialog', one => one.accept());
  await page.evaluate(id => { window.stamped = JSQueryListingsV152.setSelectedStateV225('계약완료', [id]); }, id); await expect(stamp).toContainText('계약완료로 저장했습니다'); expect(await page.evaluate(() => window.stamped)).toBe(true); await shot(stamp, info, 'stamp'); await expect(page.locator(`#list .item[data-property-id="${id}"]`)).toHaveCount(0);
  await stamp.getByRole('button', {name: '되돌리기'}).click(); await expect(stamp).toContainText('계약완료를 풀었습니다'); await expect(page.locator(`#list .item[data-property-id="${id}"]`)).toHaveCount(1); await stamp.getByRole('button', {name: '닫기'}).click(); await expect(stamp).toHaveCount(0);
  await page.evaluate(id => JSQueryListingsV152.setSelectedStateV225('확인', [id]), id); await expect(stamp).toHaveCount(0); expect(errors).toEqual([]);
});

test('the way of a visit goes on to the next listing, and the end tells what was seen', async ({page}, info) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = done => setTimeout(() => done({coords: {latitude: 36.35, longitude: 127.38, accuracy: 20}, timestamp: Date.now()}), 0); });
  const errors = await open(page, info); await showList(page, info); await boxes(page, 3); await page.evaluate(() => openSelectedFavoritesManagerV7()); await page.locator('#unifiedFavoriteNameV7').fill('임장'); await page.locator('#unifiedFavoriteAddV7').click(); await page.waitForTimeout(1200);
  await page.evaluate(() => { closeUnifiedFavoritesV7(); startAiVisitPreview(); }); await page.locator('#aiVisitLauncherModal :is(button, [role=button]):not(.aiv-icon-close)').filter({hasText: '임장'}).first().click(); await page.locator('#aivConfirmStartBtn').click();
  const work = page.locator('#aiVisitWorkspace'), route = work.locator('.aiv-route-item'); await expect(work).toHaveClass(/open/, {timeout: 30000}); await expect(route).toHaveCount(3); await work.locator('button.hold:visible').first().click(); await expect(work.locator('.aiv-route-item.hold')).toHaveCount(1); await expect(work.locator('.aiv-route-item[data-nv-just]')).toHaveCount(1);
  await page.waitForTimeout(700); await page.screenshot({path: info.outputPath('visit.png')}); if (await route.first().isVisible()) await shot(work.locator('#aivRouteList'), info, 'route');
  await work.locator('button.complete:visible').first().click(); const sum = page.locator('.nv-visit-sum'); await expect(sum).toContainText('미룬 곳 1'); await expect(sum).toContainText('안 본 곳 2'); await shot(page.locator('.aiv-complete-confirm'), info, 'visit-sum'); expect(errors).toEqual([]);
});

test('the kinds of map are pictures, and a distance tells the minutes on foot', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); await market(page, 'land_sale'); await showMap(page, info); const box = page.locator('#saleMapViewsV3'); await page.evaluate(() => { document.getElementById('saleMapViewsV3').hidden = false; }); await expect(box.locator('[data-sale-map-view]:visible svg')).toHaveCount(await box.locator('[data-sale-map-view]:visible').count()); await shot(box, info, 'kinds');
  expect(await box.locator('button:visible').evaluateAll(all => all.every(one => one.scrollWidth <= one.clientWidth + 1 && one.offsetHeight >= 44))).toBe(true);
  await page.evaluate(() => { document.getElementById('saleMapViewsV3').hidden = true; }); const tell = (title, value) => page.evaluate(([title, value]) => { document.getElementById('mapMeasureStatusV657').hidden = false; document.getElementById('mapMeasureStatusTitleV657').textContent = title; const one = document.getElementById('mapMeasureStatusValueV657'); one.textContent = value; one.hidden = !value; }, [title, value]), walk = page.locator('.nv-walk');
  for (const [text, minutes] of [['누적 40m', 1], ['누적 412m', 7], ['누적 1.25km', 19]]) { await tell('거리측정', text); await expect(walk).toHaveText('걸어서 약 ' + minutes + '분'); } await shot(page.locator('#mapMeasureStatusV657'), info, 'walk'); await tell('반경검색', '반경 500m'); await expect(walk).toBeHidden(); expect(errors).toEqual([]);
});

test('a number is copied with one press and says so', async ({page}, info) => {
  const errors = await open(page, info); await showList(page, info); const id = await idOf(cards(page).first());
  await page.evaluate(id => { Object.defineProperty(navigator, 'clipboard', {value: {writeText: async text => { window.copied = text; }}}); window.extractListContactsV650 = () => [{role: '임', phone: normalizeListPhoneV650('010-0000-0000')}, {role: '세', phone: normalizeListPhoneV650('010-0000-0001')}]; openListContactPopupV654(encodeURIComponent('id:' + id)); }, id);
  const box = page.locator('#listContactModalV654'), press = box.locator('.nv-copy'); await expect(press).toHaveCount(2); await press.first().click(); await expect(press.first()).toHaveText('복사됨'); await shot(box.locator('.list-contact-dialog-v654'), info, 'copy'); expect(await page.evaluate(() => window.copied)).toBe('010-0000-0000'); await expect(press.first()).toHaveText('복사');
  const place = await press.evaluateAll(all => all.map(one => { const a = one.getBoundingClientRect(), b = one.previousElementSibling.getBoundingClientRect(); return [a.top >= b.top - 1 && a.bottom <= b.bottom + 1, a.left >= b.right]; })); expect(place).toEqual([[true, true], [true, true]]); expect(await box.locator('.list-contact-number-v8 strong').evaluateAll(all => all.map(one => one.getClientRects().length))).toEqual([1, 1]); expect(await box.locator('.list-contact-number-v8 strong').first().evaluate(one => one.offsetHeight)).toBeLessThan(36); expect(errors).toEqual([]);
});

test('a deletion needs a held button, and nothing is closed over changes without asking', async ({page}, info) => {
  const errors = await open(page, info), asked = [], sent = []; page.on('dialog', one => { asked.push(one.message()); return one.dismiss(); }); page.on('request', one => { if (one.method() === 'POST' && /updateProperty|deleteProperty/.test(one.postData() || '')) sent.push(1); });
  await showList(page, info); await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); const modal = page.locator('#propertyEditModalV630'), erase = page.locator('#propertyEditDeleteBtnV648'), say = modal.locator('.nv-hold-say'), ask = page.locator('.nv-unsaved');
  await erase.click(); await expect(say).toHaveText('손을 떼서 멈췄습니다. 지우지 않았습니다'); expect(asked).toEqual([]); await shot(modal.locator('.property-edit-dialog-v630'), info, 'hold-delete'); await erase.click({delay: 1300}); await expect.poll(() => asked.length).toBe(1); expect(asked[0]).toContain('삭제하시겠습니까');
  await erase.focus(); await page.keyboard.down('Enter'); await page.waitForTimeout(1200); await page.keyboard.up('Enter'); await expect.poll(() => asked.length).toBe(2); expect(sent).toEqual([]);
  // Without a change it closes; with one it asks first.
  await page.locator('.property-edit-cancel-v630').click(); await expect(modal).not.toHaveClass(/open/); await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); await page.locator('#peFeeV630').fill('17'); await page.locator('.property-edit-cancel-v630').click();
  await expect(ask).toBeVisible(); await expect(ask.locator('li')).toHaveCount(1); await expect(ask.locator('li span')).toHaveText('관리비'); await expect(ask.locator('li b')).toHaveText('17'); await shot(ask, info, 'unsaved'); await ask.getByRole('button', {name: '계속 고치기'}).click(); await expect(modal).toHaveClass(/open/); await expect(page.locator('#peFeeV630')).toHaveValue('17');
  await page.keyboard.press('Escape'); await expect(ask).toBeVisible(); await page.keyboard.press('Escape'); await expect(ask).toHaveCount(0); await expect(modal).toHaveClass(/open/); await page.locator('.property-edit-close-v630').click(); await ask.getByRole('button', {name: '저장 안 하고 닫기'}).click(); await expect(modal).not.toHaveClass(/open/); expect(sent).toEqual([]);
  await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); await page.locator('#peFeeV630').fill('18'); await page.locator('.property-edit-cancel-v630').click(); await ask.getByRole('button', {name: '저장하고 닫기'}).click(); await expect.poll(() => sent.length).toBe(1); await expect(modal).not.toHaveClass(/open/);
  await market(page, 'building_sale'); await page.locator('#list [onclick*="openPropertyEdit"]').first().click(); const sale = page.locator('dialog.sale-property-edit-v1'); await sale.locator('[data-sale-edit-delete]').click(); await expect(sale.locator('.nv-hold-say')).toHaveText(/멈췄습니다/); expect(asked).toHaveLength(2);
  await sale.locator('[data-sale-edit=salePrice]').fill('99000'); await sale.locator('[data-sale-edit-cancel]').click(); await expect(ask.locator('li')).toHaveCount(1); await shot(ask, info, 'unsaved-sale'); await ask.getByRole('button', {name: '저장 안 하고 닫기'}).click(); await expect(sale).toHaveCount(0); expect(sent).toHaveLength(1); expect(errors).toEqual([]);
});

test('a register received again shows only what became another', async ({page}, info) => {
  let again = 0; await page.route(/action=buildingRegister/, async route => { const got = await route.fetch(), text = await got.text(), cut = text.indexOf('('), data = JSON.parse(cut < 0 || text[0] === '{' ? text : text.slice(cut + 1, text.lastIndexOf(')'))); if (again && data.buildings) data.buildings.forEach(one => { one.approvalDate = '19990101'; if (again === 1 && one.floors && one.floors[0]) one.floors[0].otherUse = '새로 바뀐 용도'; }); const body = JSON.stringify({...data, cached: false}); await route.fulfill({response: got, body: text[0] === '{' ? body : text.slice(0, cut + 1) + body + ');'}); });
  const errors = await open(page, info); await showList(page, info); await page.evaluate(id => JSUnifiedListingsV8.toggleCardDetail(id), await idOf(cards(page).first())); await page.locator('#unifiedDetailDrawerV8').getByRole('button', {name: '대장', exact: true}).click();
  const body = page.locator('#buildingRegisterModalV640 .building-register-body'), renew = page.locator('#buildingRegisterRefreshV640'); await expect(body.locator('.reg-sheet')).toBeVisible(); await expect(renew).toHaveText('최신조회'); await expect(body.locator('.reg-diff')).toHaveCount(0);
  again = 1; await renew.click(); await expect(body.locator('.reg-diff')).toHaveText(/전에 받은 대장과 \d곳이 다릅니다/); const marks = body.locator('[data-nv-new]'); expect(await marks.count()).toBeGreaterThan(1); await expect(marks.filter({hasText: '1999'})).toHaveCount(1); await expect(marks.first().locator('s')).toHaveCount(1); await marks.first().scrollIntoViewIfNeeded(); await shot(page.locator('#buildingRegisterModalV640'), info, 'register');
  await expect(renew).toHaveText('최신조회'); await renew.click(); await expect(body.locator('.reg-diff')).toHaveText('전에 받은 대장과 같습니다'); await expect(marks).toHaveCount(0); expect(errors).toEqual([]);
});
