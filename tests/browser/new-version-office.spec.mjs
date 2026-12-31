import {expect, test} from '@playwright/test';
import {eachWithServer, isPhone, open} from './new-version-helpers.mjs';

eachWithServer();

const manage = async (page, info, tab, change = () => {}) => {
  await page.route(/action=(?:listingHistory|reviewWorkspace|userProfile|collectionStatus|propertyTimeline|operationsDashboard)(?:&|$)/, async route => { const got = await route.fetch(), data = await got.json(); change(data); await route.fulfill({response: got, json: data}); });
  await page.addInitScript(() => document.addEventListener('js-user-profile', () => { window.profileKnown = true; }));
  const errors = await open(page, info); await page.waitForFunction(() => window.openOperationsCenter && window.profileKnown); await page.evaluate(one => openOperationsCenter(one), tab); return errors;
};
const shot = async (box, info, name) => { await box.scrollIntoViewIfNeeded(); await box.page().waitForTimeout(700); await box.screenshot({path: info.outputPath(name + '.png')}); };
const inside = page => expect.poll(() => page.locator('#operationsCenter').evaluate(node => [...node.querySelectorAll('.nv-graph, .nv-town, .nv-outcome, .nv-where, .nv-can, .nv-people-bar')].filter(one => one.offsetWidth && (one.scrollWidth > one.clientWidth + 1 || one.getBoundingClientRect().right > innerWidth + 1)).map(one => one.className))).toEqual([]);

test('the first page has a ring for each task of today, and asks where the advertisements are only when pressed', async ({page}, info) => {
  let left = 12, asked = 0; page.on('request', request => { if (/action=collectionStatus/.test(request.url())) asked += 1; });
  const errors = await manage(page, info, 'dashboard', data => { if (data.action === 'operationsDashboard') data.pendingReview = left; }), box = page.locator('.nv-today'), job = box.locator('[data-job]');
  await expect(job.first().locator('strong')).toHaveText('12건 남음'); await expect(job.first().locator('small')).toHaveText('줄어드는 만큼 동그라미가 찹니다');
  // It fills only by what really became less since the first look of the day.
  expect(await page.evaluate(() => Object.values(localStorage).length)).toBeGreaterThan(0); left = 9;
  await page.evaluate(() => { sessionStorage.clear(); localStorage.removeItem('js_operations_dashboard_cache_v2'); }); await page.reload(); await page.waitForFunction(() => window.openOperationsCenter && window.profileKnown); await page.evaluate(() => openOperationsCenter('dashboard'));
  await expect(job.first().locator('strong')).toHaveText('9건 남음'); await expect(job.first().locator('small')).toHaveText('오늘 3건 줄었습니다'); await expect(job.first().locator('.nv-ring-on')).toHaveAttribute('style', '--at:25'); await shot(box, info, 'today');
  expect(asked).toBe(0); const where = page.locator('.operations-stat-card .nv-where'); await where.getByRole('button', {name: '어디 광고인지 보기'}).click(); await expect(where.locator('p > span')).toHaveText([/^네이버 610 \(41%\)$/, /^당근 490 \(33%\)$/, /^공실박스 370 \(25%\)$/]); expect(asked).toBe(1); await shot(where, info, 'where');
  await inside(page); await job.first().click(); await expect(page.locator('#operationsReviewsPanel')).toBeVisible(); expect(errors).toEqual([]);
});

test('one day of the collectors: a map of the districts, seven days of new listings, and what became of the rest', async ({page}, info) => {
  let wrong = false; const errors = await manage(page, info, 'collections', data => { if (data.action === 'collectionStatus' && wrong) data.daySummary.totals = {...data.daySummary.totals, created: data.daySummary.totals.created + 1}; }), box = page.locator('.collection-day-summary'), town = box.locator('.nv-town'), week = box.locator('[data-graph=week]');
  await expect(town.locator('[data-town]')).toHaveCount(5); await expect(town.locator('[data-town="서구"]')).toHaveAttribute('data-state', 'done'); await expect(town.locator('[data-town="동구"]')).toHaveAttribute('data-state', 'none');
  await town.locator('[data-town="서구"]').press('Enter'); await expect(town.locator('.nv-town-side h4')).toHaveText('서구'); await expect(town.locator('.nv-town-side p').first()).toContainText('네이버 다 봄'); await shot(town, info, 'town');
  await expect(week.locator('button')).toHaveCount(7); await expect(week.locator('button[data-none]')).toHaveCount(1); await week.locator('button[data-none]').click(); await expect(week.locator('p')).toContainText('수집한 기록이 없습니다'); await week.locator('button').last().click(); await expect(week.locator('p')).toContainText(/새 매물 \d+건/); await shot(week, info, 'week');
  await expect(page.locator('.nv-where h4')).toHaveText('지금 올라와 있는 광고');
  const card = page.locator('.collection-source-card').nth(1), part = card.locator('.nv-outcome'); await expect(part).toBeHidden(); await card.locator('.nv-source-more').click(); await expect(part).toBeVisible();
  const key = part.locator('.nv-outcome-keys button').first(); await key.click(); await expect(key).toHaveAttribute('aria-pressed', 'true'); await expect(part.locator('> p')).toContainText('처음 보는 매물이라 새로 올렸습니다'); await shot(part, info, 'outcome'); await inside(page);
  // A sum that is not the one of the page is not drawn.
  wrong = true; await page.locator('#operationsCollectionsPanel .collection-toolbar').first().getByRole('button', {name: '새로고침'}).click(); await expect(week).toHaveCount(0); await expect(town).toHaveCount(1); expect(errors).toEqual([]);
});

test('the same or not: equal values are green, different ones orange', async ({page}, info) => {
  const errors = await manage(page, info, 'reviews'), panel = page.locator('#operationsReviewsPanel'); await expect(panel.locator('.review-group-button').first()).toBeVisible();
  const cells = await panel.locator('.review-candidate-compact, .review-item-compact').evaluateAll(all => all.map(card => [...card.querySelectorAll('.review-rental-values > span')].map(one => [one.textContent.replace(/[^\d.]/g, ''), one.dataset.nvMatch || '']))); expect(cells.length).toBe(2);
  cells[0].forEach((one, at) => { const other = cells[1][at]; expect(one[1]).toBe(!one[0] || !other[0] ? '' : Number(one[0]) === Number(other[0]) ? 'same' : 'other'); }); await expect(panel.locator('.nv-left')).toHaveText(/^남은 주소 \d+곳$/); await shot(panel.locator('.review-workspace'), info, 'compare');
  await page.evaluate(() => openPropertyTimeline(allItems[0].propertyId)); const modal = page.locator('#propertyTimelineModal'), graph = modal.locator('[data-graph=timeline]'); await expect(graph.locator('[data-at]')).toHaveCount(1);
  await graph.locator('[data-at]').press('Enter'); await expect(modal.locator('[data-nv-picked]')).toHaveCount(1); await expect(graph.locator('p')).toContainText('월세 90만원에서 80만원으로 바뀌었습니다'); await shot(modal.locator('[data-graph=timeline]'), info, 'timeline');
  await page.waitForTimeout(300); expect(errors).toEqual([]);
});

test('the history has a colour for each person, and one name leaves only that one bright', async ({page}, info) => {
  const errors = await manage(page, info, 'history', data => { if (data.action === 'listingHistory') data.items.forEach((one, at) => { one.actorEmail = ['first@example.com', 'second@example.com'][at % 2]; }); }), panel = page.locator('#operationsHistoryPanel'), bar = panel.locator('.nv-people-bar button');
  await expect(bar).toHaveCount(2); await bar.first().click(); const name = await bar.first().textContent(); expect(await panel.locator('.operations-history-card-v1').evaluateAll((all, who) => all.every(one => one.hasAttribute('data-nv-dim') === (one.dataset.nvWho !== who)), name)).toBe(true);
  await page.waitForTimeout(400); await page.screenshot({path: info.outputPath('people.png')}); await bar.first().click(); await expect(panel.locator('[data-nv-dim]')).toHaveCount(0); await inside(page); expect(errors).toEqual([]);
});

test('the rights of a role are a list, and the steps of looking at an advertisement light up in turn', async ({page}, info) => {
  const errors = await manage(page, info, 'users'), row = page.locator('.operations-user-list-v1 article'); await expect(row.nth(2).locator('.nv-can li')).toHaveCount(4); await shot(page.locator('.operations-user-list-v1'), info, 'rights'); await inside(page);
  await page.evaluate(() => openOperationsCenter('collections')); await page.locator('#operationsCollectionsPanel .operations-quality-item:visible > button').first().click();
  const form = page.locator('#operationsQualityDialog form'), now = form.locator('[data-now]'); await expect(now).toHaveText('광고 열기'); await page.evaluate(() => { window.open = () => {}; }); await form.locator('.nv-hold-open').click(); await expect(now).toHaveText('금액 적기');
  await form.locator('[name=deposit]').fill('3000'); await form.locator('[name=monthlyRent]').fill('90'); await expect(now).toHaveText('확인한 내용'); await shot(form, info, 'hold'); await form.locator('textarea').fill('광고를 열어 보니 월세 90만원이 맞습니다'); await expect(now).toHaveText('마지막 확인'); await expect(form).not.toHaveAttribute('data-nv-ready'); await form.locator('[name=confirmed]').check(); await expect(form).toHaveAttribute('data-nv-ready', ''); await expect(form.locator('.nv-hold-steps [data-done]')).toHaveCount(4); expect(errors).toEqual([]);
});
