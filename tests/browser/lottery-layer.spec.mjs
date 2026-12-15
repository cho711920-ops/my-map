import { test, expect } from '@playwright/test';

async function setup(page) {
  const lazyRequests = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/js/map-lottery-v1.js' || url.pathname === '/data/daejeon-parking-v1.json') lazyRequests.push(url.pathname);
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  await page.goto('/?mapFirst=1');
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready', 'true');
  await page.locator('#fixtureControls').evaluate(element => { element.hidden = true; });
  await page.evaluate(() => {
    const host = document.getElementById('map');
    const sentinel = document.createElement('span');
    sentinel.id = 'existingListingMarker';
    sentinel.textContent = '기존 매물';
    host.append(sentinel);
    const state = window.lotteryFixture = { queries: [], idle: new Set(), circles: new Set(), center: 36.35, delayed: false };
    class LatLng {
      constructor(lat, lng) { this.lat = lat; this.lng = lng; }
      getLat() { return this.lat; }
      getLng() { return this.lng; }
    }
    const getBounds = () => ({
      getSouthWest: () => new LatLng(state.center - .02, 127.35),
      getNorthEast: () => new LatLng(state.center + .02, 127.41),
      contain: position => Math.abs(position.getLat() - state.center) < .02 && position.getLng() > 127.35 && position.getLng() < 127.41
    });
    window.map = { getBounds };
    window.kakao = { maps: {
      LatLng,
      event: {
        addListener: (map, event, callback) => { if (event === 'idle') state.idle.add(callback); },
        removeListener: (map, event, callback) => { if (event === 'idle') state.idle.delete(callback); }
      },
      CustomOverlay: class {
        constructor({ content, position }) {
          this.button = content;
          const first = position.getLng() === 127.38;
          content.style.cssText = `position:absolute;left:${first ? 125 : 190}px;top:${first ? 170 : 250}px;z-index:1000`;
          host.append(content);
        }
        setMap() { this.button.remove(); }
      },
      Circle: class {
        constructor({ center, radius, map }) {
          this.radius = radius;
          this.setPosition(center);
          this.setMap(map);
        }
        setPosition(position) { this.center = [position.getLat(), position.getLng()]; }
        setMap(map) { if (map) state.circles.add(this); else state.circles.delete(this); }
      },
      services: {
        Status: { OK: 'OK', ZERO_RESULT: 'ZERO_RESULT' },
        Places: class {
          keywordSearch(keyword, callback, options) {
            const center = state.center;
            state.queries.push({ keyword, page: options.page, south: options.bounds.getSouthWest().getLat() });
            const store = { id: '101', place_name: '테스트 복권방', category_name: '가정,생활 > 취미 > 복권', y: String(center), x: '127.38', road_address_name: '대전 서구 검사로 1' };
            const second = { ...store, id: '104', place_name: '다른 복권방', x: '127.39' };
            const excluded = { ...store, id: '102', place_name: '로또 당구장', category_name: '스포츠 > 당구장' };
            const offscreen = { ...store, id: '103', y: '35' };
            const deliver = () => callback([store, second, excluded, offscreen], 'OK', { hasNextPage: true, totalCount: 70 });
            if (state.delayed) state.deliver = deliver;
            else deliver();
          }
        }
      }
    } };
    document.querySelector('#maxRent').value = '130';
  });
  await page.addScriptTag({url: '/js/map-quick-tools-v657.js'});
  await page.addScriptTag({url: '/js/map-parking-v1.js'});
  return lazyRequests;
}

function control(page) {
  return page.locator('#mapLotteryBtnV1');
}

async function clickToggle(page, isMobile) {
  await control(page,isMobile).click();
}

test('lottery follows parking and only queries after toggle, with bounded pins and safe details', async ({ page, isMobile }) => {
  const lazyRequests = await setup(page);
  const button = control(page,isMobile);
  if (isMobile) {
    await expect(page.locator('#mapLotteryPhoneBtnV1')).toBeHidden();
    const parking = await page.locator('#mapParkingBtnV1').boundingBox();
    const lottery = await button.boundingBox();
    const location = await page.locator('#mapCurrentLocationBtnV96').boundingBox();
    expect(parking.y + parking.height).toBeLessThan(lottery.y);
    expect(lottery.y + lottery.height).toBeLessThan(location.y);
  } else {
    await expect(page.locator('#mapParkingBtnV1 + #mapLotteryBtnV1')).toBeVisible();
    expect(lazyRequests).toEqual([]);
    await button.hover();
  }
  if (isMobile) expect(lazyRequests).toEqual([]);
  else await expect.poll(() => lazyRequests).toEqual(['/js/map-lottery-v1.js']);
  const idleBefore = await page.evaluate(() => lotteryFixture.idle.size);
  expect(await page.evaluate(() => lotteryFixture.queries)).toEqual([]);
  await expect(button).toHaveAttribute('aria-pressed','false');
  await clickToggle(page,isMobile);
  await expect(button).toHaveAttribute('aria-pressed','true');
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => lotteryFixture.idle.size)).toBe(idleBefore + 1);
  const pin = page.getByRole('button',{name:'테스트 복권방 복권 판매점'});
  await expect(pin).toBeVisible();
  await expect(page.locator('.lottery-pin-v1')).toHaveCount(2);
  await expect(page.getByRole('status').filter({hasText:'지도 범위를 좁히면'})).toBeVisible();
  const queries = await page.evaluate(() => lotteryFixture.queries);
  expect(queries.map(query => query.page)).toEqual([1,2,3]);
  expect(queries.every(query => query.keyword==='로또' && Math.abs(query.south - 36.33)<.00001)).toBe(true);
  expect(lazyRequests).toEqual(['/js/map-lottery-v1.js']);
  await pin.click();
  const info = page.locator('.lottery-panel-v1');
  await expect(info.getByRole('heading')).toHaveText('테스트 복권방');
  await expect(info).toContainText('대전 서구 검사로 1');
  await expect(info.getByRole('link',{name:'길찾기'})).toHaveAttribute('href',/^https:\/\/map\.kakao\.com\/link\/to\//);
  await expect(info.getByRole('link',{name:'카카오맵 상세'})).toHaveAttribute('href','https://place.map.kakao.com/101');
  await info.getByRole('button',{name:'복권 판매점 상세 닫기'}).click();
  await expect(pin).toBeFocused();
  await clickToggle(page,isMobile);
  await expect(button).toHaveAttribute('aria-pressed','false');
  await expect(pin).toHaveCount(0);
  await expect(info).toBeHidden();
  await expect(page.locator('#existingListingMarker')).toHaveText('기존 매물');
  await expect(page.locator('#maxRent')).toHaveValue('130');
  expect(await page.evaluate(() => lotteryFixture.idle.size)).toBe(idleBefore);
});

test('only the chosen lottery pin shows a 100m reference circle and it survives a new map view', async ({ page, isMobile }) => {
  await setup(page);
  await clickToggle(page, isMobile);
  const first = page.getByRole('button', { name: '테스트 복권방 복권 판매점' });
  const second = page.getByRole('button', { name: '다른 복권방 복권 판매점' });
  const info = page.locator('.lottery-panel-v1');
  const circles = () => page.evaluate(() => [...lotteryFixture.circles].map(({ radius, center }) => ({ radius, center })));
  await expect(first).toBeVisible();
  await expect.poll(() => page.evaluate(() => lotteryFixture.queries.length)).toBe(3);
  expect(await circles()).toEqual([]);

  await first.click();
  expect(await circles()).toEqual([{ radius: 100, center: [36.35, 127.38] }]);
  await expect(info).toContainText('직선 반경 100m 참고용');
  await expect(info).toContainText('실제 심사는 보행거리와 상권·도로 기준 적용');
  await expect(info.getByRole('status')).toBeHidden();
  await expect(info.getByRole('link', { name: '거리 기준' })).toHaveAttribute('href', 'https://www.dhlottery-seller.com/pdf-images/25_edu.pdf#page=20');
  await second.click();
  expect(await circles()).toEqual([{ radius: 100, center: [36.35, 127.39] }]);
  expect(await page.evaluate(() => lotteryFixture.queries.length)).toBe(3);

  await page.evaluate(() => {
    lotteryFixture.center += .005;
    lotteryFixture.idle.forEach(callback => callback());
  });
  await expect.poll(() => page.evaluate(() => lotteryFixture.queries.length)).toBe(6);
  await expect(info.getByRole('heading')).toHaveText('다른 복권방');
  expect(await circles()).toEqual([{ radius: 100, center: [36.35, 127.39] }]);
  await info.getByRole('button', { name: '복권 판매점 상세 닫기' }).press('Escape');
  expect(await circles()).toEqual([]);
  await expect(second).toBeFocused();
  await second.click();
  await clickToggle(page, isMobile);
  expect(await circles()).toEqual([]);
  await expect(info).toBeHidden();
});

test('only current settled bounds render and callbacks after hiding have no effect', async ({ page, isMobile }) => {
  await setup(page);
  const idleBefore = await page.evaluate(() => lotteryFixture.idle.size);
  await page.evaluate(() => { lotteryFixture.delayed = true; });
  await clickToggle(page,isMobile);
  await expect.poll(() => page.evaluate(() => lotteryFixture.queries.length)).toBe(1);
  await page.evaluate(() => {
    const state = lotteryFixture;
    state.center = 36.36;
    state.idle.forEach(callback => callback());
    state.center = 36.40;
    state.idle.forEach(callback => callback());
    state.deliver();
  });
  await expect.poll(() => page.evaluate(() => lotteryFixture.queries.length)).toBe(2);
  expect(await page.evaluate(() => lotteryFixture.queries[1].south)).toBeCloseTo(36.38, 5);
  await expect(page.locator('.lottery-pin-v1')).toHaveCount(0);
  await clickToggle(page,isMobile);
  await page.evaluate(() => lotteryFixture.deliver());
  await expect(page.locator('.lottery-pin-v1')).toHaveCount(0);
  await expect(page.locator('.lottery-panel-v1')).toBeHidden();
  expect(await page.evaluate(() => lotteryFixture.idle.size)).toBe(idleBefore);
  expect(await page.evaluate(() => lotteryFixture.queries.length)).toBe(2);
});
