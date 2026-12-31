// Runs the same steps on "/" and "/new" and compares what opens and what is
// saved. The two pages differ in design only. The steps are divided over four
// spec files by subject, so that no single CI shard has to run all of them.
import {expect, test} from '@playwright/test';
import {createPreviewServer} from '../preview/server.mjs';
// Only the new page has drawings: their captions are left out, every number of the page itself is compared.
const undrawn = t => t.page.locator('.nv-graph, .nv-share').evaluateAll(nodes => nodes.forEach(node => node.replaceChildren()));

const isPhone = info => info.project.name === 'mobile';
const plain = text => text.replace(/\d{4}[-.]\s?\d{1,2}[-.]\s?\d{1,2}[ T]*|(?:오전|오후)?\s*\d{1,2}:\d{2}(?::\d{2}(?:\.\d+Z)?)?/g, '').replace(/127\.0\.0\.1:\d+/g, 'host').replace(/(?:평균|최근|최대|최소)\s*[\d,.]+\s*ms|\d+회/g, '').replace(/\s+/g, ' ')
  // /new writes "12억 4,000만원", "/" writes "12억4,000만원": the amounts themselves are compared.
  .replace(/억 (?=\d)/g, '억').trim();
// A chart draws as many axis labels as its width allows, so pictures are left out.
// What only the new page draws beside the same words: it is left out by name, so that everything else is still compared.
  const added = '.nv-graph, .nv-today, .nv-where, .nv-town, .nv-outcome, .nv-can, .nv-people-bar, .nv-match-key, .nv-hold-steps, .nv-hold-say, .nv-drop, .nv-walk, .nv-visit-sum, button.nv-copy, .nv-fill-say, .nv-paper-graph, .reg-diff, label:has([data-nv-report-graph])';
  const read = locator => locator.evaluate((node, added) => { const copy = node.cloneNode(true); copy.querySelectorAll('svg,script,style,' + added).forEach(one => one.remove()); return copy.textContent; }, added).then(plain);
// Writes without the values that differ in every run.
const body = write => JSON.stringify(write, (key, value) => /^(?:requestId|expectedRevision|savedAt|updatedAt|createdAt|at|clientTime|id)$/.test(key) ? undefined : typeof value === 'string' ? value.replace(/127\.0\.0\.1:\d+/g, 'host').replace(/\d{4}-\d{2}-\d{2}[ T][\d:.]+Z?/g, 'time') : value).replace(/fav_[a-z0-9]+_[a-z0-9]+/g, 'folder').replace(/"folder":\d{13}/g, '"folder":"time"');

async function open(page, info, path) {
  const server = createPreviewServer({count: 320});
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port, errors = [], dialogs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => { dialogs.push(dialog.message()); return dialog.type() === 'prompt' ? dialog.accept('이름 뒤') : dialog.accept(); });
  await page.goto(origin + path);
  await expect(page.locator('#mapListingCountV825')).toHaveAttribute('data-pending', 'false');
  await page.waitForFunction(() => window.openOperationsCenter && window.openUnifiedFavoritesV7 && window.openBuildCapacity && window.startAiVisitPreview && window.JSUnifiedListingsV8 && document.querySelector('#list .item'));
  if (isPhone(info)) await page.locator('[data-mobile-view=list]').click();
  return {server, origin, errors, dialogs};
}
const tools = page => ({
  page,
  card: id => page.locator(`#list .item[data-property-id="${id}"]`),
  // Dispatches the click on the element itself: this file compares functions, new-version.spec.mjs checks reachability.
  press: async (selector, text) => { const found = page.locator(selector, text ? {hasText: text} : {}).first(); await found.waitFor({state: 'attached'}); await found.evaluate(node => node.click()); },
  call: (name, ...args) => page.evaluate(([method, values]) => { window[method](...values); }, [name, args]),
  text: async selector => { await expect(page.locator(selector).first()).toBeVisible(); await page.waitForTimeout(700); await expect(page.locator(selector).first()).not.toContainText('불러오는 중', {timeout: 8000}).catch(() => {}); return read(page.locator(selector).first()); },
  // Deciding removes the row at once and reloads the list a moment later: compare what stays.
  settled: async selector => { let last = '', since = Date.now(); for (const start = since; Date.now() - since < 2500 && Date.now() - start < 15000;) { const now = await page.locator(selector).first().textContent(); if (now !== last) { last = now; since = Date.now(); } await page.waitForTimeout(200); } },
  detail: async (id, action) => {
    await page.evaluate(value => JSUnifiedListingsV8.toggleCardDetail(value), id);
    await expect(page.locator('#unifiedDetailDrawerV8')).toBeVisible(); await page.waitForTimeout(500);
    if (action) await page.evaluate(([name, value]) => JSUnifiedListingsV8.runDetailAction(name, value), [action, id]);
  },
  market: async value => { await page.evaluate(mode => JSListingTradeV1.setMode ? JSListingTradeV1.setMode(mode) : document.querySelector(`[data-market-v249=${mode}]`).click(), value); await page.waitForTimeout(900); },
  ids: () => page.locator('#list .item[data-property-id]').evaluateAll(nodes => nodes.map(node => node.dataset.propertyId))
});
const spots = [[36.3523, 127.3790], [36.3463, 127.3905], [36.3377, 127.3825]];
const mapClick = (page, [lat, lng]) => page.evaluate(([a, b]) => kakao.maps.event.trigger(map, 'click', {latLng: new kakao.maps.LatLng(a, b)}), [lat, lng]).then(() => page.waitForTimeout(250));
const boxes = async (page, count) => { for (let n = 0; n < count; n++) await page.locator('#list .item .action-select-check').nth(n).evaluate(node => { node.checked = true; node.dispatchEvent(new Event('change', {bubbles: true})); }); await page.waitForTimeout(400); };

// name: [steps, result]. Results of both pages must be equal.
const steps = {
  'card and detail': async (t, first) => { await t.detail(first); return [await t.card(first).evaluate(node => node.textContent), await t.text('#unifiedDetailDrawerV8')]; },
  'state choice and hold reason': async (t, first) => {
    await t.press(`#list .item[data-property-id="${first}"] .lease-state-button-v283`); const one = await t.text('dialog.lease-popup-v283[open]');
    await t.press('dialog.lease-popup-v283[open] button', '보류'); const two = await t.text('dialog.lease-popup-v283[open]');
    await t.press('dialog.lease-popup-v283[open] button', '주거용'); await t.page.waitForTimeout(1200); return [one, two];
  },
  'contacts': async (t, first) => { await t.press(`#list .item[data-property-id="${first}"] .item-contact-button-v654`); return t.text('.list-contact-dialog-v654'); },
  'lease edit': async (t, first) => {
    await t.press(`#list .item[data-property-id="${first}"] [onclick*="openPropertyEdit"]`); const text = await t.text('.property-edit-dialog-v630');
    await t.page.locator('#peFeeV630').fill('17'); await t.press('#propertyEditSaveBtnV630'); await t.page.waitForTimeout(1200); return text;
  },
  'lease delete': async (t, first) => { await t.press(`#list .item[data-property-id="${first}"] [onclick*="openPropertyEdit"]`); await t.text('.property-edit-dialog-v630'); await t.press('#propertyEditDeleteBtnV648'); await t.page.waitForTimeout(2500); return (await t.ids()).includes(first); },
  'sale edit': async t => {
    await t.market('building_sale'); await t.press('#list .item [onclick*="openPropertyEdit"]'); const text = await t.text('dialog.sale-property-edit-v1');
    await t.page.locator('dialog.sale-property-edit-v1 textarea').first().fill('시험 메모'); await t.press('dialog.sale-property-edit-v1 footer button', '저장'); await t.page.waitForTimeout(1200); return text;
  },
  'register a listing': async t => {
    await t.call('openQuickAddModal'); await t.page.locator('#qaRaw').fill('대전 서구 용문동 272-14 1층 상가 보증금 2000 월세 110 관리비 5 권리금 1000 30평 010-0000-0000');
    await t.call('parseQuickAddText'); await t.page.waitForTimeout(500);
    const values = await t.page.locator('.quick-add-grid :is(input:not(#qaRegDate), select, textarea)').evaluateAll(nodes => nodes.map(node => node.id + '=' + node.value).sort()), preview = await t.text('#quickAddPreview');
    await t.call('saveQuickAddToSheet'); await t.page.waitForTimeout(1500);
    const asked = t.page.locator('dialog[open], [class*="confirm"]:visible').last(), question = await asked.count() ? plain(await asked.evaluate(node => node.textContent)) : '';
    if (question) await asked.locator('button').last().evaluate(node => node.click());
    await t.page.waitForTimeout(1200); return [values, preview, question];
  },
  'selection and merge': async t => {
    const before = (await t.ids()).slice(0, 2); await boxes(t.page, 2); const bar = await t.text('#selectionActionBar');
    await t.press('#mergeSelectedListingsBtnV99'); const text = await t.text('#selectedMergeDialogV99');
    await t.press('#selectedMergeDialogV99 footer button', '병합'); await t.page.waitForTimeout(2500); return [bar, text, (await t.ids()).filter(id => before.includes(id)).length];
  },
  'favorite folder': async t => {
    await boxes(t.page, 2); await t.call('openSelectedFavoritesManagerV7'); await t.page.locator('#unifiedFavoriteNameV7').fill('시험 폴더'); await t.press('#unifiedFavoriteAddV7'); await t.page.waitForTimeout(1200);
    return t.text('#unifiedFavoriteBodyV7');
  },
  'phone search by address': async t => {
    // Phones have no button for this window in either version.
    if (await t.page.locator('html.js-phone-app-v2').count()) return t.page.locator('.search-tell-v8').isVisible();
    await t.press('.search-tell-v8, [onclick*="openTell"]'); await t.page.locator('#tellModalV8 form input').fill('괴정동'); await t.page.locator('#tellModalV8 form input').press('Enter'); return t.text('#tellModalV8 .tell-results-v8 > a'); },
  'new building size': async t => { await t.call('openBuildCapacity', '서구 괴정동 46-1'); await expect(t.page.locator('.bc-status')).toContainText('불러왔습니다'); await t.page.locator('.bc-dialog [name=use]').selectOption('근린생활시설(상가)'); await t.page.locator('.bc-dialog [name=park]').selectOption('지하·기계식 주차'); await t.page.locator('.bc-compare').evaluateAll(nodes => nodes.forEach(node => node.remove())); await undrawn(t); return t.text('.bc-dialog'); },
  'road view frame': async (t, first) => { await t.detail(first, 'roadview'); return t.text('#roadviewModal .roadview-modal-header'); },
  'purchase review': async t => {
    await t.market('building_sale'); const [id] = await t.ids(); await t.detail(id); await t.press('#unifiedDetailDrawerV8 button', '매입검토 계산'); await t.text('#saleWorkbenchDialogV1');
    await t.page.locator('#saleWorkbenchDialogV1 .sale-calculator-grid input').nth(3).fill('50000'); await t.page.locator('#saleWorkbenchDialogV1 .sale-calculator-grid input').nth(4).fill('4.5');
    const text = await t.text('#saleWorkbenchDialogV1'); await t.press('#saleWorkbenchDialogV1 button', '검토 저장'); await t.page.waitForTimeout(1200); return text;
  },
  'comparison of sales': async t => { await t.market('building_sale'); const ids = (await t.ids()).slice(0, 3); await boxes(t.page, 3); await t.detail(ids[0]); await t.press('#unifiedDetailDrawerV8 button', '선택 매물 비교'); await t.page.waitForTimeout(1500); return t.text('.sale-comparison-dialog-v2'); },
  'single review sheet': async t => { await t.market('building_sale'); const [id] = await t.ids(); await t.detail(id); await t.press('#unifiedDetailDrawerV8 button', '개별 검토서'); await t.page.waitForTimeout(1500); return t.text('dialog[open]'); },
  'land records': async t => { await t.market('land_sale'); const [id] = await t.ids(); await t.detail(id); await t.press('#unifiedDetailDrawerV8 [data-public-load]'); await expect(t.page.locator('#unifiedDetailDrawerV8')).toContainText('1,986,600'); await t.page.waitForTimeout(1500);
    // /new puts the parts of the detail in another order and adds its own: every original part has to say the same.
    // Its price graph has already read this lot, so there the price history says that it comes from the saved answer.
    const mark = '· 저장된 조회자료', isNew = new URL(t.page.url()).pathname === '/new', history = t.page.locator('#unifiedDetailDrawerV8 .sale-public-review-v6 .land-history-source-v39');
    await expect(history).toHaveCount(1); if (isNew) await expect(history).toContainText(mark); else await expect(history).not.toContainText(mark);
    const saved = async text => isNew ? (await text).replace(mark, '') : text;
    const button = t.page.locator('#unifiedDetailDrawerV8 .attachment-entry-v181'); await expect(button).toHaveCount(1); await expect(button).toBeVisible();
    return Promise.all(['.unified-detail-source-address-v827', '.unified-detail-gallery-v8', '.sale-overview-price-v2 strong', '.sale-land-basics-v93', '.wide-detail-description-v35', '.sale-public-review-v6', '.listing-sale-details-v1', '.sale-asking-history-v9', '.sale-source-details-v1', '[data-sale-calculations-v38]', '.sale-tools-v1', '.wide-detail-management-v26'].map(async part => {
      const found = t.page.locator('#unifiedDetailDrawerV8 ' + part); const many = await found.count(); if (part !== '.wide-detail-management-v26') expect(many, part).toBeGreaterThan(0); return [part, many, many ? await saved(read(found.first())) : ''];
    })); },
  'asking price history': async t => { await t.market('building_sale'); const [id] = await t.ids(); await t.detail(id); await t.page.locator('#unifiedDetailDrawerV8 .sale-asking-history-v9').evaluate(node => { for (let one = node; one; one = one.parentElement) if (one.tagName === 'DETAILS') one.open = true; }); await t.press('#unifiedDetailDrawerV8 .sale-asking-history-v9 button'); await t.page.waitForTimeout(900); return t.text('#unifiedDetailDrawerV8 .sale-asking-history-v9'); },
  'lookup of a lot': async t => { await t.page.evaluate(() => JSSaleWorkbenchV1.openTopLookup()); return t.text('dialog[open]'); },
  'visit launcher': async t => { await t.call('startAiVisitPreview'); return t.text('#aiVisitLauncherModal, .aiv-modal'); },
  'operations: dashboard and candidates': async t => { await t.call('openOperationsCenter', 'dashboard'); await t.page.waitForTimeout(900); await t.call('openTransactionCandidates'); await t.page.waitForTimeout(900); await undrawn(t); return t.text('.operations-center-dialog .operations-stat-grid'); },
  'operations: collection': async t => { await t.call('openOperationsCenter', 'collections'); await t.page.waitForTimeout(1200); return t.text('#operationsCollectionsPanel'); },
  'operations: review': async t => { await t.call('openOperationsCenter', 'reviews'); await t.page.waitForTimeout(1200); return t.text('#operationsReviewsPanel'); },
  'operations: decide on one advertisement': async t => {
    await t.call('openOperationsCenter', 'reviews'); await t.page.locator('.review-item-checkbox').first().waitFor({state: 'attached'}); await t.page.waitForTimeout(800); const seen = [];
    for (const kind of ['create', 'merge', 'hold']) {
      const box = t.page.locator('.review-item-checkbox').first(); if (!await box.isChecked()) await box.evaluate(node => node.click()); await t.page.waitForTimeout(300);
      await t.press('.review-action-buttons button.' + kind); seen.push(await t.text('#reviewDecisionModal')); await t.press(kind === 'merge' ? '#reviewDecisionCancel' : '#reviewDecisionConfirm'); await t.page.waitForTimeout(1500); await t.settled('#operationsReviewsPanel'); seen.push(await t.text('#operationsReviewsPanel'));
      if (await t.page.locator('#reviewDecisionModal').isVisible()) { await t.call('closeReviewDecisionModal'); await t.page.waitForTimeout(300); }
    }
    return seen;
  },
  'operations: history': async t => { await t.call('openOperationsCenter', 'history'); await t.page.waitForTimeout(1200); return t.text('.operations-panel:not([hidden]):nth-of-type(n+2)'); },
  'operations: users': async t => { await t.call('openOperationsCenter', 'users'); await t.page.waitForTimeout(1200); return read(t.page.locator('.operations-center-dialog')); },
  'map kinds': async t => { const seen = []; for (const name of ['위성', '지적편집도', '지형 보기', '일반']) { await t.press('button', new RegExp('^\\s*' + name)); await t.page.waitForTimeout(150); seen.push(await t.page.evaluate(() => map.getMapTypeId())); } return seen; },
  'distance': async t => { await t.call('toggleDistanceMeasureV657'); for (const spot of spots) await mapClick(t.page, spot); await t.call('completeMapMeasureV657'); return read(t.page.locator('#mapMeasureStatusV657, [id^="mapMeasureStatus"]').first()); },
  'radius search': async t => { await t.call('startRadiusMeasureV657', 500); await mapClick(t.page, spots[0]); await t.page.waitForTimeout(900); return [(await t.ids()).slice(0, 4), await t.page.locator('#mapListingCountV825').getAttribute('data-listing-count')]; },
  'drawn border': async t => { await t.call('togglePolygonSearchV661'); for (const spot of spots) await mapClick(t.page, spot); await t.call('completeMapMeasureV657'); await t.page.waitForTimeout(900); return [(await t.ids()).slice(0, 4), await t.page.locator('#mapListingCountV825').getAttribute('data-listing-count')]; },
  'facilities nearby': async t => {
    await t.page.evaluate(() => map.setLevel(4)); await t.page.waitForTimeout(600); const seen = [];
    for (const name of ['주차장', '복권 판매점', '학군', '최근 영업신고', '트램/지하철', '담배 판매점']) {
      const button = t.page.locator('button', {hasText: name}).first(); await button.evaluate(node => node.click()); await t.page.waitForTimeout(1200);
      seen.push([name, await button.getAttribute('aria-pressed')]); await button.evaluate(node => node.click()); await t.page.waitForTimeout(200); seen.push(await button.getAttribute('aria-pressed'));
    }
    return seen;
  },
  'menu on a map point': async t => {
    if (await t.page.locator('[data-mobile-view=map]').isVisible()) await t.page.locator('[data-mobile-view=map]').click();
    await t.page.locator('#map canvas').first().evaluate(node => { const box = node.getBoundingClientRect(); node.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2})); });
    await t.page.waitForTimeout(900); return (await t.text('.map-site-panel-v313')).replace(/\s*네이버 플레이스 보기/, '').replace(/\d+/g, '0');
  },
  'visit list and order': async t => { await boxes(t.page, 3); await t.call('openSelectedFavoritesManagerV7'); await t.page.locator('#unifiedFavoriteNameV7').fill('임장'); await t.press('#unifiedFavoriteAddV7'); await t.page.waitForTimeout(1200); await t.call('closeUnifiedFavoritesV7'); await t.call('startAiVisitPreview'); return t.text('#aiVisitLauncherModal, .aiv-modal'); },
  'attachments': async t => { await t.market('building_sale'); await t.press('#list .item button', '첨부'); await t.page.waitForTimeout(1200); return t.text('#listingAttachmentsDialogV181'); },
  'contract done for the selection': async t => { await boxes(t.page, 2); await t.press('.selection-contract-btn'); await t.page.waitForTimeout(2500); return (await t.ids()).slice(0, 4); },
  'visited for the selection': async t => { await boxes(t.page, 2); await t.press('#fieldVisitBtn'); await t.page.waitForTimeout(2500); return (await t.ids()).slice(0, 4); },
  'not checked for the selection': async t => { await boxes(t.page, 2); await t.press('.selection-review-btn-v160'); await t.page.waitForTimeout(2500); return (await t.ids()).slice(0, 4); },
  'bulk window': async t => { await boxes(t.page, 2); await t.press('.selection-bulk-btn'); return t.text('dialog[open]'); },
  'sorting': async t => {
    const seen = [];
    for (const mode of ['lease', 'building_sale', 'land_sale']) {
      if (mode !== 'lease') await t.market(mode);
      const values = await t.page.evaluate(() => [...document.querySelectorAll('[onclick*="selectSortOption"]')].filter(node => !node.hidden && node.style.display !== 'none').map(node => node.getAttribute('onclick').match(/selectSortOption\(['"]([^'"]+)/)?.[1]).filter(Boolean));
      for (const value of [...new Set(values)]) { await t.call('selectSortOption', value); await t.page.waitForTimeout(350); seen.push([mode, value, (await t.ids()).slice(0, 3)]); }
    }
    return seen;
  },
  'new listings, visited only, finished only': async t => {
    const seen = [], count = () => t.page.locator('#mapListingCountV825').getAttribute('data-listing-count');
    for (const days of [1, 3, 7, 15]) { await t.call('toggleNewListingDays', days); await t.page.waitForTimeout(1200); seen.push([days, await count()]); }
    await t.call('toggleNewListingDays', 15); await t.page.waitForTimeout(700);
    for (const view of ['only', 'hide', 'all']) { await t.call('toggleMapQuickContractViewV657', view); await t.page.waitForTimeout(700); seen.push([view, await count()]); }
    return seen;
  },
  'several places in one search': async t => {
    const phone = await t.page.locator('html.js-phone-app-v2').count(), field = t.page.locator(phone ? '.jsm-search-v1 input' : '#keyword').first();
    await field.fill('괴정,탄방,월평'); await field.press('Enter'); await t.page.waitForTimeout(1200);
    return [await t.page.locator('#mapListingCountV825').getAttribute('data-listing-count'), (await t.ids()).slice(0, 4)];
  },
  'split off an original': async t => { await t.detail((await t.ids()).find(id => id.endsWith('3'))); if (await t.page.evaluate(() => document.documentElement.classList.contains('js-phone-app-v2'))) { await t.page.waitForTimeout(1500); return 'buttons on phone: ' + await t.page.locator('#unifiedDetailDrawerV8 button').filter({hasText: '별도 매물 분리'}).count(); } await t.press('#unifiedDetailDrawerV8 button', '별도 매물 분리'); await t.page.waitForTimeout(1800); return t.page.locator('#unifiedDetailDrawerV8').evaluate(node => node.classList.contains('open')); },
  'history of one listing': async (t, first) => { await t.call('openOperationsCenter', 'reviews'); await t.page.waitForTimeout(900); await t.call('openPropertyTimeline', first); return t.text('#propertyTimelineModal'); },
  'photos in the detail and enlarged': async (t, first) => {
    await t.detail(first); const count = () => t.page.locator('.unified-detail-photo-count-v8').first().textContent().then(plain), seen = [await count()];
    await t.press('.unified-detail-photo-nav-v8.next'); await t.page.waitForTimeout(500); seen.push(await count());
    await t.press('.unified-detail-hero-v8'); await t.page.waitForTimeout(700); seen.push(await t.page.locator('#unifiedGalleryV8').evaluate(node => node.classList.contains('open')));
    return seen;
  },
  'visit in progress': async t => {
    await boxes(t.page, 3); await t.call('openSelectedFavoritesManagerV7'); await t.page.locator('#unifiedFavoriteNameV7').fill('임장'); await t.press('#unifiedFavoriteAddV7'); await t.page.waitForTimeout(1200);
    await t.call('closeUnifiedFavoritesV7'); await t.call('startAiVisitPreview'); await t.page.waitForTimeout(800);
    await t.press('#aiVisitLauncherModal :is(button, [role=button]):not(.aiv-icon-close)', '임장'); await t.page.waitForTimeout(800);
    await t.press('#aivConfirmStartBtn'); await expect(t.page.locator('#aiVisitWorkspace')).toHaveClass(/open/, {timeout: 30000}); const seen = [await t.text('#aiVisitWorkspace')];
    await t.press('#aiVisitWorkspace button.complete'); await t.press('#aivCompleteConfirmBtn'); await t.page.waitForTimeout(400); seen.push(await t.text('#aiVisitCompleteModal'));
    await t.press('#aiVisitCompleteModal .aiv-complete-actions button.primary'); await t.page.waitForTimeout(2500); seen.push(await t.text('#aiVisitWorkspace'));
    await t.press('#aiVisitWorkspace button.hold'); await t.page.waitForTimeout(800); seen.push(await t.text('#aiVisitWorkspace')); return seen;
  },
  'announcement': async t => { await t.page.evaluate(() => fetch('/__preview/control?notice=1')); await t.page.reload(); await t.page.locator('#jsAnnouncementModal').waitFor({timeout: 20000}); const text = await t.text('#jsAnnouncementModal'); await t.press('.js-announcement-confirm'); return [text, await t.page.locator('#jsAnnouncementModal').isVisible()]; },
  'every filter preset': async t => {
    const seen = [], count = () => t.page.locator('#mapListingCountV825').getAttribute('data-listing-count');
    for (const mode of ['lease', 'building_sale', 'land_sale']) {
      if (mode !== 'lease') await t.market(mode);
      const keys = await t.page.locator('[data-lease-open]:not([data-lease-open=all])').evaluateAll(nodes => nodes.map(node => node.dataset.leaseOpen));
      for (const key of keys) {
        await t.press(`[data-lease-open="${key}"]`); const choice = t.page.locator('.lease-filter-panel-v308, [id*="ilterPanel"]').locator('[data-preset], [data-choice]').nth(1); const label = await choice.textContent();
        await choice.evaluate(node => node.click()); await t.press(`[data-lease-open="${key}"]`); await t.page.waitForTimeout(700); seen.push([mode, key, label, await count()]);
        await t.press('[data-lease-reset]'); await t.page.waitForTimeout(500); seen.push(await count());
      }
    }
    return seen;
  },
  'held advertisement by number': async t => {
    const phone = await t.page.locator('html.js-phone-app-v2').count(), field = t.page.locator(phone ? '.jsm-search-v1 input' : '#keyword').first();
    await field.fill('2699999999'); await field.press('Enter'); await t.page.waitForTimeout(1500); return plain(await t.page.locator('#heldListingSearchV299').evaluate(node => node.textContent));
  },
  'note on the map': async t => {
    if (await t.page.locator('[data-mobile-view=map]').isVisible()) await t.page.locator('[data-mobile-view=map]').click();
    await t.page.locator('#map canvas').first().evaluate(node => { const box = node.getBoundingClientRect(); node.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2})); });
    await t.page.waitForTimeout(700); await t.press('.map-site-panel-v313 [data-action=memo]'); await t.page.locator('#mapSiteMemoV313').fill('주차 두 대'); await t.press('.map-site-panel-v313 [data-action=save]'); await t.page.waitForTimeout(700);
    return t.page.evaluate(() => Object.keys(localStorage).filter(key => localStorage[key].includes('주차 두 대')).length);
  },
  'add an attachment': async t => {
    await t.market('building_sale'); await t.press('#list .item button', '첨부'); await t.page.waitForTimeout(1200);
    const chooser = t.page.waitForEvent('filechooser'); await t.press('#listingAttachmentsDialogV181 [data-add]'); await (await chooser).setFiles({name: '평면도.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test')}); await t.page.waitForTimeout(1800);
    return t.text('#listingAttachmentsDialogV181');
  },
  'my own cover photo': async (t, first) => {
    await t.detail(first, 'roadview'); await t.page.waitForTimeout(1500); await t.page.evaluate(() => { const button = document.getElementById('roadviewCoverButtonV85'); button.disabled = false; button.click(); });
    await t.text('.cover-editor-v85'); await t.page.locator('.cover-editor-v85 input[type=file]').setInputFiles({name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(await t.page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; }), 'base64')});
    await t.page.waitForTimeout(1000); await t.press('.cover-editor-v85 [data-cover-save-v85]'); await t.page.waitForTimeout(1200); return t.page.locator('.cover-editor-v85 [role=status]').first().textContent();
  },
  'restore an earlier value': async t => { await t.call('openOperationsCenter', 'history'); await t.page.waitForTimeout(1200); await t.press('[onclick^="restoreListingHistoryV1"]'); const text = await t.text('dialog[open]'); await t.press('dialog[open] button[type=submit], dialog[open] footer button:last-child, dialog[open] button.primary'); await t.page.waitForTimeout(1200); return text; },
  'move an original to another listing': async t => { await t.detail((await t.ids()).find(id => id.endsWith('3'))); if (await t.page.evaluate(() => document.documentElement.classList.contains('js-phone-app-v2'))) { await t.page.waitForTimeout(1500); return 'buttons on phone: ' + await t.page.locator('#unifiedDetailDrawerV8 button').filter({hasText: '원본 1개 합치기'}).count(); } await t.press('#unifiedDetailDrawerV8 button', '원본 1개 합치기'); await t.page.waitForTimeout(900); return t.text('#unifiedMoveBannerV8'); },
  'building group from two places': async t => {
    if (await t.page.locator('[data-mobile-view=map]').isVisible()) await t.page.locator('[data-mobile-view=map]').click();
    await t.page.evaluate(() => map.setLevel(3)); await t.page.waitForTimeout(1000); await t.call('toggleMultiClusterMode');
    // A chosen place moves to the end of the markers, and the maps differ in height: take the place nearest the middle that is not chosen yet.
    for (const chosen of [1, 2]) {
      await t.page.evaluate(() => { const area = document.querySelector('#map').getBoundingClientRect(), far = node => { const box = node.getBoundingClientRect(); return Math.hypot(box.x + box.width / 2 - area.x - area.width / 2, box.y + box.height / 2 - area.y - area.height / 2); }; [...document.querySelectorAll('#map .circle-marker:not(.selected)')].sort((a, b) => far(a) - far(b))[0].click(); });
      await expect.poll(() => t.page.evaluate(() => selectedGroupKeys.length)).toBe(chosen); await t.page.waitForTimeout(500);
    }
    await t.press('[data-building-create]'); const text = await t.text('dialog[open]'); await t.press('dialog[open] [data-save]'); await t.page.waitForTimeout(1500); return text;
  },
  'value changed elsewhere first': async (t, first) => {
    await t.press(`#list .item[data-property-id="${first}"] [onclick*="openPropertyEdit"]`); await t.text('.property-edit-dialog-v630');
    await t.page.evaluate(() => fetch('/__preview/control?conflict=' + encodeURIComponent('{"rent":99}')));
    await t.page.locator('#peFeeV630').fill('17'); await t.press('#propertyEditSaveBtnV630'); await t.page.locator('#propertyEditConflictV1').waitFor({timeout: 20000}); const text = await t.text('#propertyEditConflictV1');
    await t.press('#propertyEditConflictV1 button'); const kept = [await t.page.locator('#peRentV630').inputValue(), await t.page.locator('#peFeeV630').inputValue()];
    await t.press('#propertyEditSaveBtnV630'); await t.page.waitForTimeout(1800); return [text, kept];
  },
  'visit note to share': async t => { await t.page.route(/kakaocdn/, route => route.abort()); await t.page.evaluate(() => JSVisitKakaoShareV101.open(JSVisitKakaoShareV101.capture(visibleListItems.slice(0, 2)))); const text = await t.text('#visitKakaoShareDialogV101'); return [text, await t.page.locator('#visitKakaoShareDialogV101 textarea').inputValue()]; },
  'operations: release one hold with a reason': async t => {
    await t.call('openOperationsCenter', 'collections'); await t.press('.operations-quality-item button', '개별 검수'); const text = await t.text('#operationsQualityDialog'), form = t.page.locator('#operationsQualityReviewForm');
    await form.locator('select').selectOption({index: 1}); await form.locator('[name=deposit]').fill('3000'); await form.locator('[name=monthlyRent]').fill('90'); await form.locator('textarea').fill('원본에서 월세 90만원을 직접 확인함'); await form.locator('[name=confirmed]').check();
    await t.press('#operationsQualityReviewForm button[type=submit]'); await t.page.waitForTimeout(1500); return [text, await t.page.locator('#operationsQualityDialog').isVisible()];
  },
  'mouse over a row marks it on the map': async t => {
    if (await t.page.evaluate(() => document.documentElement.classList.contains('js-phone-app-v2'))) return 'computer only';
    const box = await t.page.locator('#list .item').first().boundingBox(); await t.page.mouse.move(box.x + 150, box.y + 40); await t.page.mouse.move(box.x + 160, box.y + 44); await t.page.waitForTimeout(300); const on = await t.page.locator('.js-listing-hover-pin-v1').count();
    await t.page.mouse.move(box.x + 900, box.y + 300); await t.page.waitForTimeout(300); return [on, await t.page.locator('.js-listing-hover-pin-v1').count()];
  },
  'favorite folder renamed, removed and restored': async t => {
    await t.page.locator('#list .item').first().waitFor(); await boxes(t.page, 2); await t.call('openSelectedFavoritesManagerV7'); await t.page.locator('#unifiedFavoriteNameV7').fill('이름 전'); await t.press('#unifiedFavoriteAddV7'); await t.page.waitForTimeout(1200); await t.call('openUnifiedFavoritesV7'); await t.page.waitForTimeout(600);
    const shown = async () => { await t.page.waitForTimeout(1200); return t.text('.unified-favorite-dialog-v7'); }, seen = [];
    if (await t.page.evaluate(() => document.documentElement.classList.contains('js-phone-app-v2'))) { await t.press('.unified-favorite-dialog-v7 button:not([onclick*="rename"])', '이름 전'); await t.page.waitForTimeout(600); }
    await t.press('.unified-favorite-dialog-v7 button[onclick*="renameUnified"]'); seen.push(await shown());
    const field = t.page.locator('.unified-favorite-dialog-v7 input:not(#unifiedFavoriteNameV7), dialog[open] input').first(); if (await field.isVisible().catch(() => false)) { await field.fill('이름 뒤'); await field.press('Enter'); seen.push(await shown()); }
    await t.press('.unified-favorite-dialog-v7 button[onclick*="deleteUnifiedFavoriteFolder"]'); seen.push(await shown());
    const back = t.page.locator('button:visible', {hasText: /되돌리기|복원|실행 취소/}).first(); if (await back.count()) { await back.evaluate(node => node.click()); seen.push(await shown()); }
    return seen;
  },
  'all photos as one file': async (t, first) => { await t.detail(first); const [file] = await Promise.all([t.page.waitForEvent('download', {timeout: 20000}), t.press('#unifiedDetailDrawerV8 button', '전체 저장')]); return file.suggestedFilename(); },
  'device check': async t => { await t.page.goto(t.page.url() + '?phoneCheck=1'); const text = await t.text('#jsPhoneDeviceCheckV1'); await t.press('[data-device-check-close]'); return [text, await t.page.locator('#jsPhoneDeviceCheckV1').count()]; },
  'choices above the list': async t => {
    const seen = [];
    for (const mode of ['lease', 'building_sale', 'land_sale']) {
      if (mode !== 'lease') await t.market(mode);
      for (const id of await t.page.locator('#sidebar .list-toolbar-control select, #sidebar select.list-toolbar-control').evaluateAll(nodes => [...new Set(nodes)].filter(node => !node.hidden && node.offsetParent && node.id !== 'brokerageFeeFilter').map(node => node.id))) {
        const values = await t.page.locator('#' + id + ' option').evaluateAll(nodes => nodes.map(node => node.value));
        for (const value of [...values.slice(1, 5), values[0]]) { await t.page.locator('#' + id).selectOption(value); await t.page.waitForTimeout(600); seen.push([mode, id, value, await t.page.locator('#mapListingCountV825').getAttribute('data-listing-count')]); }
      }
    }
    return seen;
  },
  'words in the list': async t => { const seen = []; for (const word of ['예시빌딩 30', '학원', '없는 말']) { await t.page.locator('#listSearchV313').fill(word); await t.press('.list-search-v313 button[type=submit]'); await t.page.waitForTimeout(900); seen.push([word, (await t.ids()).slice(0, 5), await t.page.locator('#listSearchStatusV315').textContent()]); } return seen; },
  'select all': async t => { await t.press('.list-master-select input'); await t.page.waitForTimeout(700); const boxesShown = t.page.locator('#list .item .action-select-check'), on = await boxesShown.count() > 0 && await boxesShown.evaluateAll(nodes => nodes.every(node => node.checked)), bar = await t.page.locator('.selection-contract-btn').first().isVisible(); await t.press('.list-master-select input'); await t.page.waitForTimeout(500); return [on, bar, await t.page.locator('#list .item .action-select-check:checked').count()]; },
  'links to the original and the way there': async (t, first) => {
    // Nothing leaves this computer: the address asked for is noted and the request dropped.
    const asked = []; await t.page.route('https://map.kakao.com/**', route => { asked.push(route.request().url()); return route.abort(); });
    await t.page.exposeFunction('__opened', url => { asked.push(url); }); await t.page.evaluate(() => { window.open = url => { window.__opened(String(url)); return null; }; });
    await t.detail(first); await t.page.waitForTimeout(1500);
    const links = await t.page.locator('#unifiedDetailDrawerV8 a[href]').evaluateAll(nodes => nodes.map(node => [node.textContent.trim(), node.href.replace(location.host, 'host')]));
    const source = await t.card(first).locator('.item-source-link-btn').first().evaluate(node => [node.textContent.trim(), node.disabled, (node.getAttribute('href') || node.getAttribute('onclick') || '').replace(encodeURIComponent(location.host), 'host').replace(location.host, 'host')]);
    await t.press('#unifiedDetailDrawerV8 button[onclick*="navigation"]'); for (let n = 0; n < 40 && !asked.length; n++) await t.page.waitForTimeout(500);
    return [links, source, asked];
  },
  'where I am and the office': async t => {
    const center = () => t.page.evaluate(() => [map.getCenter().getLat().toFixed(4), map.getCenter().getLng().toFixed(4), map.getLevel()]), seen = [await center()];
    await t.press('#mapOfficeV313'); await t.page.waitForTimeout(700); seen.push(await center());
    // A device keeps telling where it is; this browser tells it once, and the page rightly refuses a place older than eight seconds.
    await t.page.context().setGeolocation({latitude: 36.35, longitude: 127.38, accuracy: 20}); await t.page.waitForTimeout(200);
    await t.press('[data-current-location-v96]'); await t.page.waitForTimeout(4000); seen.push(await center(), await t.page.locator('#mapCurrentLocationStatusV96').textContent()); return seen;
  },
  'public building record': async (t, first) => { await t.detail(first); await t.press('#unifiedDetailDrawerV8 button', '대장'); await t.page.waitForTimeout(2500);
    // Different on purpose: / copies the address for the government site, /new shows the register itself (its content is checked in new-version.spec.mjs).
    const shown = await t.page.locator('.building-register-dialog, .js-eais-guide, dialog[open]').evaluateAll(nodes => nodes.filter(node => node.offsetParent || node.open).map(node => node.textContent.replace(/\s+/g, ' ').trim())), register = shown.filter(text => text.includes('일반건축물대장(갑)')).length;
    expect([shown.length, register]).toEqual([1, new URL(t.page.url()).pathname === '/new' ? 1 : 0]); if (!register) expect(shown[0]).toContain('주소를 직접 복사해 주세요');
    return 'each page opened its own window'; },
  'a memo that cannot be saved': async (t, first) => {
    await t.page.evaluate(() => fetch('/__preview/control?fail=1')); await t.press(`#list .item[data-property-id="${first}"] .item-memo-toggle`); await t.page.waitForTimeout(500);
    const card = `#list .item[data-property-id="${first}"]`; await t.press(card + ' .item-memo-panel button', '수정'); await t.page.locator(card + ' .item-memo-panel textarea').first().fill('저장 못 한 메모'); await t.press(card + ' .item-memo-panel button', '저장'); await t.page.waitForTimeout(15000);
    const status = t.page.locator('#asyncMutationStatusV1'); return [await status.isVisible(), await status.textContent().then(plain), await t.page.locator(card + ' .item-memo-panel').textContent().then(plain)];
  },
  'counter of saves': async t => {
    const sample = async () => { const seen = new Set(); for (let n = 0; n < 60; n++) { const one = await t.page.locator('#asyncMutationStatusV1').evaluate(node => node.hidden ? '' : node.className.replace(/.*v1 /, '') + ' ' + node.textContent.replace(/\s+/g, '')); if (one) seen.add(one); await t.page.waitForTimeout(100); } return [...seen]; };
    await t.page.evaluate(() => fetch('/__preview/control?delay=700')); await boxes(t.page, 2); await t.press('.selection-review-btn-v160'); const fine = await sample();
    await t.page.evaluate(() => fetch('/__preview/control?delay=0&fail=1')); await boxes(t.page, 2);
    // The page tries again several times before it says so: the comparison waits for that message instead of stopping somewhere between the tries.
    const told = t.page.waitForEvent('dialog', {timeout: 30000}); await t.press('.selection-review-btn-v160'); const failed = await sample(); await told; return [fine, failed];
  },
  'back closes the detail first': async (t, first) => { await t.detail(first); await t.page.goBack({timeout: 3000}).catch(() => {}); await t.page.waitForTimeout(700); return [new URL(t.page.url()).pathname.replace('/new', '/'), await t.page.evaluate(() => document.querySelector('#unifiedDetailDrawerV8')?.classList.contains('open') ?? 'no page')]; },
  'selection print': async t => { await boxes(t.page, 2); const [popup] = await Promise.all([t.page.waitForEvent('popup'), t.call('printSelectedList')]); await popup.waitForTimeout(900); return [plain(await popup.locator('body').evaluate(node => { node.querySelectorAll('script,style').forEach(one => one.remove()); return node.textContent; })), await popup.locator('table').first().evaluate(node => [node.offsetWidth, node.rows.length])]; }
};

// Steps that no list names stay in new-version-parity.spec.mjs, so none can be left out.
const groups = {
  card: ['card and detail', 'state choice and hold reason', 'contacts', 'lease edit', 'lease delete', 'register a listing', 'a memo that cannot be saved', 'value changed elsewhere first', 'photos in the detail and enlarged', 'all photos as one file', 'my own cover photo', 'links to the original and the way there', 'public building record', 'back closes the detail first', 'split off an original', 'move an original to another listing', 'history of one listing', 'phone search by address'],
  listing: ['selection and merge', 'favorite folder', 'favorite folder renamed, removed and restored', 'visit launcher', 'visit list and order', 'visit in progress', 'visit note to share', 'contract done for the selection', 'visited for the selection', 'not checked for the selection', 'bulk window', 'selection print', 'select all', 'counter of saves', 'words in the list', 'several places in one search', 'held advertisement by number', 'new listings, visited only, finished only'],
  sale: ['sale edit', 'purchase review', 'comparison of sales', 'single review sheet', 'land records', 'asking price history', 'lookup of a lot', 'attachments', 'add an attachment', 'sorting', 'every filter preset', 'choices above the list']
};
const named = Object.values(groups).flat();
if (new Set(named).size !== named.length || named.some(name => !steps[name])) throw new Error('A step is named twice or does not exist');
groups.other = Object.keys(steps).filter(name => !named.includes(name));

export const compareBothPages = group => groups[group].forEach(name => test('same result on both pages: ' + name, async ({browser}, info) => {
  const run = steps[name];
  test.setTimeout(150000);
  const results = [];
  for (const path of ['/', '/new']) {
    const context = await browser.newContext({...info.project.use, baseURL: undefined, serviceWorkers: 'block', permissions: ['geolocation'], geolocation: {latitude: 36.35, longitude: 127.38, accuracy: 20}}), page = await context.newPage();
    const {server, errors, dialogs} = await open(page, info, path), t = tools(page);
    try {
      const [first] = await t.ids(), value = await run(t, first);
      let writes = server.writes.map(body);
      // Two listings are saved side by side here, so which comes first is chance: every save is compared, in its order within its listing.
      if (name === 'counter of saves') { const listing = write => JSON.parse(write).key?.propertyId || ''; writes = [...writes].sort((one, two) => listing(one).localeCompare(listing(two))); }
      results.push({value, writes, errors, dialogs});
    } finally { await context.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); }
  }
  if (process.env.PARITY_LOG) console.log('VALUE ' + name + ' ' + JSON.stringify({value: results[1].value, writes: results[1].writes.map(one => one.slice(0, 160)), dialogs: results[1].dialogs}).slice(0, 700));
  expect(results[1]).toEqual(results[0]);
  expect(results[0].errors).toEqual([]);
  if (!String(results[1].value).startsWith('buttons on phone') && /edit|delete|register|merge|folder|hold|purchase|for the selection|split off|attachment(?!s)|cover photo|restore|building group|decide on one/.test(name)) expect(results[1].writes.length, 'a save reached the server').toBeGreaterThan(0);
}));
