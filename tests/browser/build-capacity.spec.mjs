import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const lots = JSON.parse(readFileSync(new URL('../parcel-facts-sample.json', import.meta.url), 'utf8'));
const index = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

async function setup(page) {
  const files = [], reads = [], writes = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.pathname.includes('/build-capacity')) files.push(url.pathname);
    if (url.searchParams.get('action') === 'saleParcelFacts') reads.push(url.searchParams.get('pnu'));
    if (req.method() !== 'GET') writes.push(url.pathname);
  });
  await page.route('**/api/data?*', route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('action') !== 'saleParcelFacts') return route.continue();
    const lot = lots.find(l => l.pnu === url.searchParams.get('pnu'));
    return route.fulfill({json: lot || {ok:false, message:'없는 필지입니다.'}});
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
  await page.locator('#fixtureControls').evaluate(node => node.remove());
  await page.addScriptTag({url:'/js/map-quick-tools-v657.js'});
  // Only the external address search and public endpoint use test data.
  await page.evaluate(data => {
    window.kakao = {maps:{services:{Status:{OK:'OK'},Geocoder:class {
      addressSearch(query, done) {
        const matches = data.filter(lot => query.endsWith(lot.address.split(' ').slice(-2).join(' ')));
        done(matches.map(lot => ({address:{address_name:lot.address, b_code:lot.pnu.slice(0,10),
          main_address_no:lot.pnu.slice(11,15),sub_address_no:lot.pnu.slice(15),mountain_yn:'N'}})), 'OK');
      }
    }}}};
  }, lots);
  return {files,reads,writes,errors};
}

async function launch(page, mobile, double = false) {
  const menu = page.locator(mobile ? '#jsMobileMoreLayerV1' : '#mapQuickPopoverMoreV249');
  await page.locator(mobile ? '[data-mobile-view="more"]' : '#mapMoreBtnV249').click();
  const button = menu.getByRole('button',{name:/신축 규모 계산/});
  await expect(button).toBeInViewport({ratio:1});
  if (double) await button.evaluate(el => { el.click(); el.click(); });
  else await button.click();
  await expect(menu).toBeHidden();
  const dialog = page.locator('dialog.bc-dialog[open]');
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toBeInViewport({ratio:1});
  return dialog;
}

function snapshot(page) {
  return page.evaluate(() => ({
    filter:document.getElementById('keyword').value, selected:window.selectedItemKey,
    view:document.documentElement.dataset.jsmMobileView, zoom:window.map.getLevel(),
    cards:document.querySelector('#list').textContent, items:JSON.stringify(window.allItems)
  }));
}

test('More → capacity loads on demand, looks up official parcels and preserves the background',async({page,isMobile}, info) => {
  const {files,reads,writes,errors} = await setup(page);
  const assets = index.split('<template id="jsAuthenticatedBodyAssets">')[1].split('</template>')[0];
  expect(assets.match(/<script[^>]*build-capacity[^>]*>/g)).toEqual(['<script src="js/build-capacity-entry.js?v=4">']);
  expect(files).toEqual(['/js/build-capacity-entry.js']);
  expect(reads).toEqual([]);
  await page.evaluate(address => {
    const item = window.allItems[0];
    item.address = address;
  },lots[0].address);
  const keyword = page.locator(isMobile ? '#jsMobileKeywordV1' : '#keyword');
  await keyword.fill('괴정동');
  if (!isMobile) await keyword.press('Enter');
  await expect(page.locator('#keyword')).toHaveValue('괴정동');
  await expect(page.locator('#list .item')).toHaveCount(1);
  await page.evaluate(() => { window.selectedItemKey = window.allItems[0].key; });
  const before = await snapshot(page);
  const dialog = await launch(page, isMobile);
  const field = name => dialog.locator('[name="' + name + '"]');
  await expect(field('address')).toHaveValue(lots[0].address);
  await expect(field('land')).toHaveValue('120.3');
  await expect(field('zone')).toHaveValue('제2종일반주거지역');
  await expect(dialog.locator('.bc-foot')).toContainText('대전시 기준');
  expect(await dialog.locator('.bc-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({path:info.outputPath('residential.png'),scale:'css'});
  await field('address').fill('괴정동 423-4');
  await expect(field('land')).toHaveValue('');
  await expect(field('zone')).toHaveValue('');
  await dialog.locator('[data-lookup]').click();
  await expect(field('land')).toHaveValue('587.1');
  await expect(field('zone')).toHaveValue('일반상업지역');
  await expect(dialog.locator('.bc-top')).toBeVisible();
  await page.screenshot({path:info.outputPath('commercial.png'),scale:'css'});
  if(isMobile){
    await dialog.locator('.bc-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.screenshot({path:info.outputPath('commercial-result.png'),scale:'css'});
  }
  await field('address').fill('괴정동 9999-9999');
  await dialog.locator('[data-lookup]').click();
  await expect(dialog.locator('[data-status]')).toContainText('지번');
  await expect(field('land')).toHaveValue('');
  await expect(field('zone')).toHaveValue('');
  await expect(dialog.locator('.bc-top')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
  expect(reads).toEqual(lots.map(lot => lot.pnu));
  await launch(page, isMobile, true);
  await expect(field('land')).toHaveValue('120.3');
  await dialog.locator('[data-close]').click();
  await expect(dialog).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
  expect(files.sort()).toEqual(['/js/build-capacity-entry.js','/js/build-capacity-core.js','/js/build-capacity-lookup.js','/js/build-capacity-ui.js','/css/build-capacity.css'].sort());
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('Late lot response cannot overwrite the latest short address', async({page,isMobile}) => {
  const {errors,writes} = await setup(page);
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  await page.route('**/api/data?*', async route => {
    if (new URL(route.request().url()).searchParams.get('pnu') === lots[0].pnu) await waiting;
    await route.fallback();
  });
  const dialog = await launch(page, isMobile, true);
  const address = dialog.locator('[name="address"]');
  await expect(address).toHaveValue('');
  const pending = page.waitForRequest(req => req.url().includes(lots[0].pnu));
  await address.fill('괴정동 46-1');
  await dialog.locator('[data-lookup]').click();
  await pending;
  await address.fill('괴정동 423-4');
  await dialog.locator('[data-lookup]').click();
  await expect(dialog.locator('[name="land"]')).toHaveValue('587.1');
  const late = page.waitForResponse(res => res.url().includes(lots[0].pnu));
  release();
  await (await late).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(dialog.locator('[name="zone"]')).toHaveValue('일반상업지역');
  await expect(dialog.locator('[name="land"]')).toHaveValue('587.1');
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('A short lot must match the resolved PNU and district, with no advertisement fallback', async({page,isMobile}) => {
  const {errors,writes} = await setup(page);
  const [first,second] = lots;
  const responses = [
    {...first,address:first.address.replace('서구', '동구')},
    {...first,pnu:second.pnu},
    {...first,regulations:[{items:[{label:'일반상업지역'},{label:'제2종일반주거지역'}]}]}
  ];
  await page.route('**/api/data?*', route => {
    if(new URL(route.request().url()).searchParams.get('action') !== 'saleParcelFacts') return route.fallback();
    return route.fulfill({json:responses.shift()});
  });
  await page.evaluate(() => {
    const land = window.allItems.find(item => item.saleCategory === 'land');
    land.address = '괴정동 46-1';
    window.selectedItemKey = land.key;
  });
  const before = await snapshot(page);
  const dialog = await launch(page, isMobile);
  const status = dialog.locator('[data-status]');
  const zone = dialog.locator('[name="zone"]');
  const land = dialog.locator('[name="land"]');
  await expect(status).toContainText('공적자료 지번이 다릅니다');
  await expect(land).toHaveValue('');
  await expect(zone).toHaveValue('');
  await dialog.locator('[data-lookup]').click();
  await expect(status).toContainText('응답이 다릅니다');
  await expect(land).toHaveValue('');
  await expect(zone).toHaveValue('');
  await dialog.locator('[data-lookup]').click();
  await expect(land).toHaveValue('120.3');
  await expect(zone).toHaveValue('');
  await expect(dialog.locator('[data-result]')).toContainText('두 용도지역');
  await expect(dialog.locator('.bc-top')).toHaveCount(0);
  await dialog.locator('[data-close]').click();
  expect(await snapshot(page)).toEqual(before);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
