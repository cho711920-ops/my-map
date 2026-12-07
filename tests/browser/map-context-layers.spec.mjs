import {test, expect} from '@playwright/test';

test('context layers are opt-in and own their pins and selected-school geometry', async ({page, isMobile}) => {
  const requests = [];
  let refuseTobacco = false, releaseModule;
  const moduleGate = new Promise(resolve => { releaseModule = resolve; });
  const first = {id: 'B000008988', kind: 'school', name: '첫 학교', lat: 36.337, lng: 127.424};
  const second = {id: 'B000009002', kind: 'school', name: '다음 학교', lat: 36.349, lng: 127.415,
    address: '대전광역시 서구 검수로 1', category: '초등학교'};
  const point = {lat: 36.339, lng: 127.422};
  const apartment = {...point, id: 'apt:demo', kind: 'apartment', name: '검수 아파트', households: 598};
  const tram = {...point, id: 'tram:218', kind: 'tram', name: '정부청사', category: '대전 도시철도 2호선 · 예정 정거장'};
  const ring = [point, {lat: 36.342, lng: 127.42}, {lat: 36.341, lng: 127.426}, point];
  const datasets = {
    school: {items: [first, second, apartment], notice: '아파트 세대수 · 2026년 9월 기준'},
    business: {items: [
      {...point, id: 'opened', kind: 'opened', name: '신고한 점포', date: '2026-11-17'},
      {...point, id: 'closed', kind: 'closed', name: '폐업한 점포', date: '2026-11-25'}
    ]},
    transit: {items: [tram], routes: [{kind: 'subway', points: ring}, {kind: 'tram', points: ring}], openStreetMap: true},
    tobacco: {notice: '행정안전부 담배소매업 등록자료', items: [
      {...point, id: 'tobacco:3660000:test', kind: 'tobacco', name: '시험 판매점',
        address: '대전광역시 서구 검수로 82, 상가동 203호', category: '담배소매업'},
      {lat: 36.35, lng: 127.43, id: 'tobacco:3640000:near', kind: 'tobacco', name: '가까운 판매점'}
    ]}
  };
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/js/map-context-layers-v1.js') {
      requests.push('module');
      await moduleGate;
    }
    if (url.pathname !== '/api/map-context') return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    const layer = url.searchParams.get('layer');
    const school = url.searchParams.get('school');
    requests.push(school || layer);
    if (school === first.id) await new Promise(resolve => setTimeout(resolve, 1800));
    if (layer === 'tobacco' && refuseTobacco) {
      await route.fulfill({status: 503, json: {error: 'map_data_unavailable', sourceStatus: 403}});
      return;
    }
    await route.fulfill({json: school ? {sourceDate: '2026-12-03', polygons: ['absolute', 'relative'].map(kind => ({kind, rings: [ring]}))}
      : datasets[layer]}).catch(() => {});
  });
  await page.goto('/?mapFirst=1');
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready', 'true');
  await page.locator('#fixtureControls').evaluate(node => { node.hidden = true; });
  await page.evaluate(() => {
    const host = document.getElementById('map');
    const existing = document.createElement('span');
    existing.id = 'existingContextListingMarker';
    host.append(existing);
    const pins = new Set(), shapes = new Set(), idle = new Set();
    window.contextFixture = {pins, shapes, idle};
    window.map = {getBounds: () => ({
      getSouthWest: () => ({getLat: () => 36.2, getLng: () => 127.3}),
      getNorthEast: () => ({getLat: () => 36.5, getLng: () => 127.5})
    }), getLevel: () => 5, panTo() {}};
    class Shape {
      constructor(options) {this.options = options; shapes.add(this);}
      setMap(target) {if (!target) shapes.delete(this);}
    }
    window.kakao = {maps: {
      LatLng: class { constructor(lat, lng) {this.lat = lat; this.lng = lng;} },
      Polygon: Shape, Polyline: Shape, Circle: Shape,
      CustomOverlay: class {
        constructor({content}) {
          this.node = content;
          const index = pins.size;
          content.style.cssText = 'position:absolute;z-index:1000;top:195px;left:' + (35 + index * 85) + 'px';
          pins.add(content); host.append(content);
        }
        setMap(target) {if (!target) {pins.delete(this.node); this.node.remove();}}
      },
      event: {
        addListener: (_map, event, callback) => { if (event === 'idle') idle.add(callback); },
        removeListener: (_map, event, callback) => { if (event === 'idle') idle.delete(callback); }
      }
    }};
  });
  await page.addScriptTag({url: '/js/map-quick-tools-v657.js'});
  await page.addScriptTag({url: '/js/map-parking-v1.js'});
  const menu = page.locator(isMobile ? '.map-context-phone' : '.map-quick-layer-tools');
  const open = page.locator('.map-context-phone summary');
  async function toggle(layer) {
    const control = menu.locator('[data-context-layer="' + layer + '"]');
    if (isMobile && !await control.isVisible()) await open.click();
    await control.click();
  }
  expect(requests).toEqual([]);
  if (isMobile) {
    const lottery = await page.locator('#mapLotteryPhoneBtnV1').boundingBox();
    const location = await page.locator('#mapCurrentLocationPhoneBtnV96').boundingBox();
    const context = await open.boundingBox();
    expect(lottery.y + lottery.height).toBeLessThan(location.y);
    expect(location.y + location.height).toBeLessThan(context.y);
    await open.click();
    await expect(menu.locator('#mapLotteryMenuPhoneBtnV1 + [data-context-layer="school"]')).toBeVisible();
  } else {
    await expect(menu.locator('#mapLotteryBtnV1 + [data-context-layer="school"]')).toBeVisible();
    await menu.locator('#mapLotteryBtnV1').hover();
  }

  const lotteryIcon = await menu.getByRole('button', {name: '복권 판매점', exact: true}).locator('svg').boundingBox();
  for (const title of ['학군', '최근 영업신고', '트램/지하철', '담배 판매점']) {
    const row = menu.getByRole('button', {name: title, exact: true});
    const icon = row.locator('svg[aria-hidden="true"]');
    await expect(icon).toBeVisible();
    const iconBox = await icon.boundingBox();
    const titleBox = await row.locator('span').boundingBox();
    expect(iconBox.x).toBeCloseTo(lotteryIcon.x, 0);
    expect(iconBox.width).toBeCloseTo(lotteryIcon.width, 0);
    expect(titleBox.x).toBeGreaterThan(iconBox.x + iconBox.width);
  }

  await expect.poll(() => requests).toEqual(['module']);
  await toggle('school');
  await expect(menu.locator('[data-context-layer="school"]')).toHaveAttribute('aria-busy', 'true');
  expect(requests).toEqual(['module']);
  releaseModule();
  const firstPin = page.getByRole('button', {name: '첫 학교 · 학교'});
  const secondPin = page.getByRole('button', {name: '다음 학교 · 학교'});
  await expect(firstPin).toBeVisible();
  expect(requests).toEqual(['module', 'school']);
  const apartmentPin = page.getByRole('button', {name: '검수 아파트 · 아파트'});
  await expect(apartmentPin).toHaveText('598세대');
  await apartmentPin.click();
  await expect(page.locator('.map-context-detail')).toHaveText('세대수 598세대');
  const mapBox = await page.locator('#map').boundingBox();
  const panelBox = await page.locator('.map-context-panel').boundingBox();
  const panelCenter = panelBox.x + panelBox.width / 2;
  const availableCenter = mapBox.x + mapBox.width / 2 - (isMobile ? 40 : 0);
  expect(Math.abs(panelCenter - availableCenter)).toBeLessThan(1);
  expect(panelBox.y - mapBox.y).toBeCloseTo(isMobile ? 52 : 12, 0);
  expect(panelBox.width).toBeLessThanOrEqual(440);
  expect(panelBox.width).toBeGreaterThan(panelBox.height);
  expect(await page.evaluate(() => contextFixture.shapes.size)).toBe(0);
  await firstPin.click();
  await expect.poll(() => requests.includes(first.id)).toBe(true);
  await secondPin.click();
  await expect(page.locator('.map-context-panel header strong')).toHaveText(second.name);
  const schoolPanel = page.locator('.map-context-panel[data-layer="school"]');
  await expect(schoolPanel.locator('.map-context-compact-status')).toHaveText('빨강 절대보호구역 · 주황 상대보호구역 · 2026-12-03 기준');
  await expect(schoolPanel.locator('p').filter({hasText: '아파트 세대수'})).toBeHidden();
  await expect(schoolPanel.locator('.map-context-info-fields')).toBeHidden();
  expect(await page.evaluate(() => contextFixture.shapes.size)).toBe(2);
  const compact = await schoolPanel.boundingBox();
  expect(compact.width).toBeLessThanOrEqual(440);
  expect(compact.height).toBeLessThanOrEqual(isMobile ? 106 : 76);
  await schoolPanel.getByRole('button', {name: '학교 정보', exact: true}).click();
  await expect(schoolPanel.locator('.map-context-info-fields')).toContainText(second.address);
  await toggle('school');
  await expect(secondPin).toHaveCount(0);
  expect(await page.evaluate(() => contextFixture.shapes.size)).toBe(0);

  await toggle('business');
  await expect(page.getByRole('button', {name: '신고한 점포 · 신고'})).toBeVisible();
  await page.locator('.map-context-switch').getByRole('button', {name: '최근 폐업'}).click();
  const closed = page.getByRole('button', {name: '폐업한 점포 · 폐업'});
  await expect(closed).toBeVisible();
  await expect(page.getByRole('button', {name: '신고한 점포 · 신고'})).toHaveCount(0);
  await closed.click();
  await expect(page.locator('.map-context-detail')).toHaveText('폐업일 2026-11-25');
  await toggle('business');

  await toggle('transit');
  await page.getByRole('button', {name: '정부청사 · 트램'}).click();
  await expect(page.locator('.map-context-detail')).toHaveText('구분 대전 도시철도 2호선 · 예정 정거장');
  await expect.poll(() => page.evaluate(() =>
    [...contextFixture.shapes].map(shape => shape.options.strokeColor))).toEqual(['#065dbb', '#7839ad']);
  await expect(page.getByRole('link', {name: '© OpenStreetMap contributors'}))
    .toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await toggle('transit');
  expect(await page.evaluate(() => contextFixture.shapes.size)).toBe(0);
  await expect(page.getByRole('link', {name: '© OpenStreetMap contributors'})).toBeHidden();

  await toggle('tobacco');
  const tobaccoPin = page.getByRole('button', {name: '시험 판매점 · 담배'});
  const tobaccoPanel = page.locator('.map-context-panel[data-layer="tobacco"]');
  const tobaccoInfo = tobaccoPanel.getByRole('button', {name: '담배 판매점 정보'});
  const fields = tobaccoPanel.locator('.map-context-info-fields');
  const nearest = tobaccoPanel.getByRole('button', {name: '선택 매물에서 가까운 판매점'});
  const mappedCircles = () => page.evaluate(() =>
    [...contextFixture.shapes].map(({options: {radius, center}}) => ({radius, center})));
  await expect(tobaccoPin).toBeVisible();
  expect(await mappedCircles()).toEqual([]);
  const requestsBeforePin = requests.length;
  await tobaccoPin.click();
  expect(await mappedCircles()).toEqual([{radius: 50, center: point}]);
  expect(requests).toHaveLength(requestsBeforePin);
  await expect(tobaccoPanel.locator('header strong')).toHaveText('시험 판매점');
  await expect(tobaccoPanel.locator('.map-context-compact-status')).toHaveText('서구 기준 50m 이상 · 직선 반경 참고용');
  await expect(tobaccoInfo).toHaveAttribute('aria-expanded', 'false');
  await expect(fields).toBeHidden();
  await expect(nearest).toBeHidden();
  const tobaccoBox = await tobaccoPanel.boundingBox();
  expect(tobaccoBox?.width).toBeLessThanOrEqual(440);
  expect(tobaccoBox?.height).toBeLessThanOrEqual(isMobile ? 106 : 76);
  await tobaccoInfo.click();
  await expect(tobaccoInfo).toHaveAttribute('aria-expanded', 'true');
  await expect(fields).toContainText('대전광역시 서구 검수로 82, 상가동 203호');
  await expect(fields).toContainText('행정안전부 담배소매업 등록자료');
  await expect(fields).toContainText('일반소매인 기준 서구 · 영업소 간 50m 이상');
  await expect(fields.locator('.map-context-tobacco-note')).toContainText('직선 50m 참고 범위');
  await expect(page.getByRole('link', {name: '서구 지정 규칙 ↗'}))
    .toHaveAttribute('href', 'https://www.law.go.kr/ordinInfoP.do?ordinSeq=1630091');
  await nearest.click();
  await expect(fields.getByText('지도 위치가 있는 매물을 먼저 선택해 주세요.')).toBeVisible();
  await tobaccoInfo.click();
  await expect(fields).toBeHidden();
  expect(await mappedCircles()).toEqual([{radius: 50, center: point}]);
  await page.locator('.map-context-panel').getByRole('button', {name: '닫기'}).click();
  expect(await mappedCircles()).toEqual([]);
  await page.getByRole('button', {name: '선택 매물에서 가까운 판매점'}).click();
  await expect(page.locator('.map-context-panel')).toContainText('지도 위치가 있는 매물을 먼저 선택해 주세요.');
  await page.evaluate(() => {
    window.visibleListItems = [{key: 123, master: 1, lat: 36.339, lng: 127.422},
      {key: 123, master: 2, latlng: {getLat: () => 36.35, getLng: () => 127.43}}];
    window.getLinkedSelectionCardIdV845 = row => row.master;
    window.selectedItemKey = 123;
    window.selectedListCardIdV845 = 2;
  });
  await page.getByRole('button', {name: '선택 매물에서 가까운 판매점'}).click();
  await expect(page.locator('.map-context-panel header strong')).toHaveText('가까운 판매점');
  await expect(fields).toBeHidden();
  await expect(tobaccoPanel.locator('.map-context-compact-status')).toHaveText('동구 기준 50m 이상 · 직선 반경 참고용');
  expect(await mappedCircles()).toEqual([{radius: 50, center: {lat: 36.35, lng: 127.43}}]);
  await tobaccoInfo.click();
  await expect(fields).toContainText('선택 매물에서 직선거리 0m');
  await expect(fields).toContainText('일반소매인 기준 동구 · 영업소 간 50m 이상');
  await expect(page.getByRole('link', {name: '담배사업법 시행규칙 ↗'})).toBeVisible();
  expect(await mappedCircles()).toEqual([{radius: 50, center: {lat: 36.35, lng: 127.43}}]);
  await toggle('tobacco');
  expect(await page.evaluate(() => contextFixture.idle.size)).toBe(0);
  expect(await mappedCircles()).toEqual([]);
  await expect(page.locator('.map-context-panel')).toBeHidden();
  await expect(page.locator('#existingContextListingMarker')).toHaveCount(1);

  refuseTobacco = true;
  await toggle('tobacco');
  await expect(page.locator('.map-context-panel')).toContainText('공공데이터 서버에서 요청을 거부했습니다');
  await expect(page.getByRole('button', {name: '선택 매물에서 가까운 판매점'})).toBeDisabled();
  await expect(page.getByRole('button', {name: '시험 판매점 · 담배'})).toHaveCount(0);
  await expect(page.locator('#existingContextListingMarker')).toHaveCount(1);
  await toggle('tobacco');
  await expect(page.locator('.map-context-panel')).toBeHidden();
});
