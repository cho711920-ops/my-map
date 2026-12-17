import {test, expect} from '@playwright/test';

const toolbar = '#leaseMapFiltersV308';
const panel = '#leaseMapFilterPanelV308';

test.beforeEach(async ({page, context}) => {
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready', 'true');
  await page.addScriptTag({url: '/js/lease-map-filters-v308.js'});
  await page.addStyleTag({content:'#fixtureControls { display: none !important; }'});
  await expect(page.locator(toolbar)).toBeVisible();
});

test('the four lease ranges switch to market-specific filters without carrying conditions across tabs', async ({page, isMobile}, info) => {
  const results = page.locator('#list .item');
  const open = key => page.locator(`${toolbar} [data-lease-open="${key}"]`);
  const filter = page.locator(panel);
  const filterBar = await page.locator(toolbar).boundingBox();
  const map = await page.locator('#map').boundingBox();
  const reset = page.getByRole('button', {name: '전체 초기화', exact: true});
  await expect(reset).toHaveText('');
  await expect(reset.locator('svg[aria-hidden="true"]')).toBeVisible();
  const resetButton = await reset.boundingBox();
  expect(resetButton.height).toBeGreaterThanOrEqual(44);
  expect(resetButton.width).toBe(resetButton.height);
  expect(Math.abs(filterBar.x + filterBar.width / 2 - map.x - map.width / 2)).toBeLessThan(28);
  await expect(results).toHaveCount(2);
  if (isMobile) {
    for (const id of ['#mapParkingPhoneBtnV1', '#saleMapViewsPhoneBtnV45']) {
      const button = await page.locator(id).boundingBox();
      expect(button.y).toBeGreaterThan(filterBar.y + filterBar.height);
    }
  }
  const count = await page.locator('#mapListingCountV825').boundingBox();
  expect(count.y).toBeGreaterThan(page.viewportSize().height * 0.65);
  await open('all').click();
  if (isMobile) await expect(page.locator('#jsPhoneMapListV2')).toBeHidden();
  await expect(filter.locator('input[type="range"]')).toHaveCount(8);
  await expect(filter.locator('[data-preset]')).toHaveCount(27);
  await expect(filter.locator('[data-lease-field="Floor"] [data-side="min"]')).toHaveAttribute('step', '1');
  const boxes = await filter.locator('[data-lease-field]').evaluateAll(nodes => nodes.map(node => {
    const {x, y, width} = node.getBoundingClientRect();
    return {x, y, width};
  }));
  expect(boxes.every((box, i) => box.x === boxes[0].x && box.width === boxes[0].width && (!i || box.y > boxes[i - 1].y))).toBe(true);
  const completion = await filter.getByRole('button', {name: '완료'}).boundingBox();
  const dialog = await filter.boundingBox();
  expect(completion.y + completion.height).toBeLessThanOrEqual(dialog.y + dialog.height);
  await page.screenshot({path: info.outputPath('map-all-filters.png')});
  if (!isMobile) {
    const originalViewport = page.viewportSize();
    await page.setViewportSize({width: 953, height: 844});
    await expect.poll(async () => {
      const filterBox = await filter.boundingBox();
      const listBox = await page.locator('#sidebar').boundingBox();
      return filterBox.x + filterBox.width <= listBox.x;
    }).toBe(true);
    await page.locator(`${toolbar} [data-lease-reset]`).click({trial: true});
    await filter.getByRole('button', {name: '필터 닫기'}).click({trial: true});
    await filter.getByRole('button', {name: '완료'}).click({trial: true});
    await page.setViewportSize(originalViewport);
  }
  await filter.getByRole('button', {name: '필터 닫기'}).click();
  if (isMobile) await expect(page.locator('#jsPhoneMapListV2')).toBeVisible();

  await open('Rent').click();
  await filter.getByRole('button', {name: '100만', exact: true}).click();
  await expect(page.locator('#maxRent')).toHaveValue('100');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText('괴정동');
  await expect(open('Rent')).toHaveAccessibleName('월세 100만원 이하');
  await open('Floor').click();
  await filter.getByRole('button', {name: '2층 이상'}).click();
  await expect(page.locator('#minFloor')).toHaveValue('2');
  await expect(results).toHaveCount(0);
  await filter.getByRole('button', {name: '직접입력'}).click();
  await filter.locator('[data-direct-side="min"]').fill('1.5');
  await filter.getByRole('button', {name: '적용', exact: true}).click();
  await expect(page.locator('#minFloor')).toHaveValue('1.5');
  await open('all').click();
  await filter.getByRole('button', {name: '전체 초기화'}).click();
  await expect(results).toHaveCount(2);
  await expect(page.locator('#maxRent')).toHaveValue('');
  await expect(page.locator('#minFloor')).toHaveValue('');
  await filter.getByRole('button', {name: '필터 닫기'}).click();

  const modes = page.locator(isMobile ? '#jsMobileTradeModeV1' : '#listingTradeModeSelectV1');
  for (const mode of ['building_sale', 'land_sale']) {
    await modes.selectOption(mode);
    await expect(page.locator(toolbar)).toBeVisible();
    await expect(open('Deposit')).toHaveCount(0);
    await expect(open('salePrice')).toBeVisible();
    await expect(results).toHaveCount(1);
  }
  await modes.selectOption('lease');
  await expect(page.locator(toolbar)).toBeVisible();
  await expect(open('Deposit')).toBeVisible();
  await expect(open('salePrice')).toHaveCount(0);
  await expect(results).toHaveCount(2);
});

test('map capsules distinguish applied conditions, open panels and reset in each market', async ({page, isMobile}) => {
  const bar = page.locator(toolbar);
  const modes = page.locator(isMobile ? '#jsMobileTradeModeV1' : '#listingTradeModeSelectV1');
  const reset = bar.locator('[data-lease-reset]');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize(isMobile ? {width:390, height:844} : {width:1182, height:900});
  for (const mode of ['lease', 'building_sale', 'land_sale']) {
    await modes.selectOption(mode);
    const key = mode === 'lease' ? 'Deposit' : 'salePrice';
    const trigger = bar.locator('[data-lease-open="' + key + '"]');
    const navy = 'rgb(72, 105, 142)';
    await expect(reset).toHaveCSS('background-color', navy);
    await expect(trigger).toHaveCSS('color', 'rgb(255, 255, 255)');
    await trigger.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(trigger).toHaveCSS('background-color', 'rgb(7, 72, 136)');
    await page.locator(panel).getByRole('button', {name: mode === 'lease' ? '1,000만' : '5억', exact:true}).click();
    await bar.locator('[data-finish]').click();
    await expect(trigger).toHaveCSS('background-color', 'rgb(9, 103, 220)');
    await expect(trigger.locator('small')).toBeVisible();
    await expect(trigger.locator('small')).toHaveCSS('color', 'rgb(255, 255, 255)');
    await reset.press('Space');
    await expect(trigger).toHaveCSS('background-color', navy);
    await expect(trigger.locator('small')).toBeHidden();
    expect(await bar.locator('.lease-filter-tools-v308 > button').evaluateAll(nodes => nodes
      .filter(node => node.offsetHeight < 44 || node.offsetWidth < 44 || node.scrollWidth > node.clientWidth + 1)
      .map(node => node.getAttribute('aria-label'))
    )).toEqual([]);
  }
});

test('map filters recover when the first desktop resize still sees the phone sidebar', async ({page, isMobile}) => {
  if (!await page.evaluate(() => typeof window.syncMapQuickToolGeometryV659 === 'function')) {
    await page.addScriptTag({url:'/js/map-quick-tools-v657.js'});
  }
  const bar = page.locator(toolbar);
  const modes = page.locator(isMobile ? '#jsMobileTradeModeV1' : '#listingTradeModeSelectV1');
  const original = page.viewportSize();
  for (const mode of ['lease', 'building_sale', 'land_sale']) {
    await modes.selectOption(mode);
    await page.setViewportSize({width:390, height:844});
    await expect(bar).toBeVisible();
    await page.setViewportSize({width:1440, height:820});
    // The mobile sidebar can still be off the layout tree during the resize event.
    const measured = await page.evaluate(() => {
      const sidebar = document.getElementById('sidebar');
      const current = sidebar.style.cssText;
      try {
        sidebar.style.setProperty('display', 'none', 'important');
        window.dispatchEvent(new Event('resize'));
        return document.documentElement.style.getPropertyValue('--map-sidebar-width-v659') === innerWidth + 'px';
      } finally {
        sidebar.style.cssText = current;
      }
    });
    expect(measured).toBe(false);
    await expect.poll(() => bar.evaluate(node => {
      const map = document.getElementById('map').getBoundingClientRect();
      const rect = node.getBoundingClientRect();
      const rail = parseFloat(getComputedStyle(node).getPropertyValue('--lease-filter-rail')) || 0;
      const expectedLeft = Math.min(map.left + (map.width - rect.width) / 2, map.right - rail - 12 - rect.width);
      const width = parseFloat(document.documentElement.style.getPropertyValue('--map-sidebar-width-v659'));
      return width === Math.round(innerWidth - map.right) && rect.width > 320 && Math.abs(rect.left - expectedLeft) < 2;
    })).toBe(true);
    await bar.locator('[data-lease-open="all"]').click();
    await expect(page.locator(panel)).toBeVisible();
    await bar.locator('[data-finish]').click();
    await page.setViewportSize(original);
  }
});

test('narrow sale map keeps the toolbar, both price limits and presets readable', async ({page, isMobile}) => {
  await page.setViewportSize(isMobile ? {width:360, height:800} : {width:953, height:940});
  const modes = page.locator(isMobile ? '#jsMobileTradeModeV1' : '#listingTradeModeSelectV1');
  const bar = page.locator(toolbar);
  for (const mode of ['building_sale', 'land_sale']) {
    await modes.selectOption(mode);
    const all = bar.locator('[data-lease-open="all"]');
    await all.click();
    await expect(page.locator(panel)).toBeVisible();
    await expect(bar.locator('[data-edit-side]:visible')).toHaveCount(mode === 'building_sale' ? 8 : 6);
    expect(await bar.locator('button:visible').evaluateAll(buttons => buttons
      .filter(button => button.scrollWidth > button.clientWidth + 1)
      .map(button => button.textContent.trim()))).toEqual([]);
    await all.click();
  }
});

for (const mode of ['building_sale', 'land_sale']) {
  const land = mode === 'land_sale';
  test(mode + ' map price, ranges, choices, chips and reset share the same results', async ({page, isMobile}, info) => {
    const modes = page.locator(isMobile ? '#jsMobileTradeModeV1' : '#listingTradeModeSelectV1');
    await modes.selectOption(mode);
    const bar = page.locator(toolbar), popup = page.locator(panel);
    const results = page.locator('#list .item');
    const open = key => bar.locator('[data-lease-open="' + key + '"]').click();
    const field = key => popup.locator('[data-lease-field="' + key + '"]');
    const preset = (key, name) => field(key).getByRole('button', {name, exact:true}).click();
    await expect(bar).toBeVisible();
    await expect(bar.locator('[data-lease-open] > span')).toHaveText(land
      ? ['전체','매매가','토지면적','평당가','지목','용도지역']
      : ['전체','매매가','건물 구분','대지면적','연면적','수익률']);
    await expect(results).toHaveCount(1);
    await open('all');
    await expect(popup.locator('[data-lease-field]')).toHaveCount(5);
    expect(await popup.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
    await page.screenshot({path: info.outputPath(mode+'-all.png')});
    await preset('salePrice',land?'1억':'3억');
    await expect(results).toHaveCount(0);
    await preset('salePrice','5억');
    await expect(page.locator('#maxDeposit')).toHaveValue('50000');
    await expect(results).toHaveCount(1);
    await field('salePrice').locator('[data-edit-side=max]').click();
    const entry=field('salePrice').locator('[data-inline-side=max]');
    await entry.fill('2억 5,000만원');
    await entry.press('Enter');
    await expect(page.locator('#maxDeposit')).toHaveValue('25000');
    await expect(results).toHaveCount(0);
    await popup.locator('[data-clear]').click();
    await expect(results).toHaveCount(1);
    await preset('saleLand','200평');
    await expect(page.locator('#saleLandMin')).toHaveValue('200');
    await expect(results).toHaveCount(0);
    await preset('saleLand','50평');
    await expect(results).toHaveCount(1);
    if (land) {
      await preset('saleUnitPrice','200만');
      await expect(results).toHaveCount(0);
      await preset('saleUnitPrice','500만');
      await expect(results).toHaveCount(1);
      await preset('saleLandUseFilter','임야');
      await expect(results).toHaveCount(0);
      await preset('saleLandUseFilter','대');
      await expect(results).toHaveCount(1);
      await preset('saleZoningFilter','자연녹지');
      await expect(results).toHaveCount(0);
      const zoning=field('saleZoningFilter').getByRole('textbox');
      await zoning.fill('일반 주거');
      await zoning.press('Enter');
      await expect(results).toHaveCount(1);
    } else {
      await preset('saleGross','300평');
      await expect(results).toHaveCount(0);
      await preset('saleGross','100평');
      await expect(results).toHaveCount(1);
      await preset('saleYield','6%');
      await expect(results).toHaveCount(0);
      await preset('saleYield','5%');
      await expect(results).toHaveCount(1);
      await preset('saleCategoryFilter','상가주택');
      await expect(results).toHaveCount(0);
      await preset('saleCategoryFilter','건물전체');
      await expect(results).toHaveCount(1);
    }
    await popup.locator('[data-finish]').click();
    await expect(bar.locator('.is-applied')).toHaveCount(4);
    await expect(page.locator('#activeFilterChipsV844')).toContainText(land?'일반 주거':'건물전체');
    await bar.locator('[data-lease-reset]').click();
    await expect(bar.locator('.is-applied')).toHaveCount(0);
    expect(await page.evaluate(()=>Object.values(window.JSSaleWorkbenchV1.filterValues()).some(Boolean))).toBe(false);
    await open('salePrice');
    await popup.locator('[data-direct]').click();
    await popup.locator('[data-direct-side=min]').fill('6');
    await popup.locator('[data-direct-side=max]').fill('3');
    await popup.locator('[data-finish]').click();
    await expect(popup.getByRole('alert')).toBeVisible();
    await popup.locator('[data-direct-side=min]').fill('0.5');
    await popup.locator('[data-direct-side=max]').fill('5');
    await popup.locator('[data-finish]').click();
    await expect(page.locator('#minDeposit')).toHaveValue('5000');
    await expect(results).toHaveCount(1);
    await field('salePrice').locator('[data-side=max]').press('ArrowLeft');
    await expect(page.locator('#maxDeposit')).not.toHaveValue('50000');
    await modes.selectOption('lease');
    await expect(popup).toBeHidden();
    await expect(page.locator('#maxDeposit')).toHaveValue('');
    await expect(results).toHaveCount(2);
  });
}

test('the full filter applies exact bounds, shortcuts and keyboard moves to the same listings', async ({page}) => {
  await page.locator(`${toolbar} [data-lease-open="all"]`).click();
  const filter = page.locator(panel);
  const field = name => filter.locator(`[data-lease-field="${name}"]`);
  const results = page.locator('#list .item');
  const rent = field('Rent');
  const rentMaximum = rent.locator('[data-edit-side="max"]');
  const edit = rent.locator('[data-inline-side="max"]');
  await rent.getByRole('button', {name: '150만', exact: true}).click();
  await expect(page.locator('#maxRent')).toHaveValue('150');
  await expect(results).toHaveCount(2);
  await rentMaximum.click();
  await edit.fill('73');
  await edit.press('Enter');
  await expect(rentMaximum).toBeFocused();
  await expect(rentMaximum).toHaveText('73만원');
  await expect(page.locator('#maxRent')).toHaveValue('73');
  await expect(results).toHaveCount(0);
  await rentMaximum.click();
  await edit.fill('93');
  await edit.press('Tab');
  await expect(page.locator('#maxRent')).toHaveValue('93');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText('괴정동');
  await rentMaximum.click();
  await edit.fill('-50');
  await edit.press('Enter');
  await expect(edit).toHaveAttribute('aria-invalid', 'true');
  await edit.press('Escape');
  await expect(filter).toBeVisible();
  await expect(rentMaximum).toHaveText('93만원');

  const deposit = field('Deposit');
  await deposit.getByRole('button', {name: '5,000만', exact: true}).click();
  await expect(page.locator('#maxDeposit')).toHaveValue('5000');
  const depositThumb = deposit.locator('[data-side="max"]');
  await depositThumb.press('ArrowRight');
  await expect(page.locator('#maxDeposit')).toHaveValue('7500');
  await depositThumb.press('ArrowLeft');
  await expect(page.locator('#maxDeposit')).toHaveValue('5000');

  const area = field('Area');
  await area.getByRole('button', {name: '40평', exact: true}).click();
  await expect(page.locator('#minArea')).toHaveValue('40');
  await expect(page.locator('#maxArea')).toHaveValue('');
  const floor = field('Floor');
  await floor.getByRole('button', {name: '지하만'}).click();
  await expect(page.locator('#maxFloor')).toHaveValue('-0.5');
  await floor.getByRole('button', {name: '1층만'}).click();
  await expect(page.locator('#minFloor')).toHaveValue('1');
  await expect(page.locator('#maxFloor')).toHaveValue('1');
  await floor.getByRole('button', {name: '1층 이상'}).click();
  await expect(page.locator('#minFloor')).toHaveValue('1');
  await expect(page.locator('#maxFloor')).toHaveValue('');
  await filter.getByRole('button', {name: '전체 초기화'}).click();
  await expect(results).toHaveCount(2);
  await rentMaximum.click();
  await edit.fill('93');
  await filter.getByRole('button', {name: '완료'}).click();
  await expect(filter).toBeHidden();
  await expect(page.locator('#maxRent')).toHaveValue('93');
  await expect(results).toHaveCount(1);
});

test('the toolbar resets all four ranges in one application and retains the current search', async ({page}) => {
  const controls = page.locator(toolbar);
  const reset = controls.getByRole('button', {name: '전체 초기화', exact: true});
  const rangeValues = {
    minDeposit: '500', maxDeposit: '2500', minRent: '60', maxRent: '100',
    minArea: '15', maxArea: '30', minFloor: '1', maxFloor: '1',
  };
  const fieldIds = Object.keys(rangeValues);
  await page.evaluate(values => {
    document.getElementById('keyword').value = '괴정동';
    for (const [id, value] of Object.entries(values)) {
      document.getElementById(id).value = value;
    }
    const apply = window.applyFilter;
    apply();
    window.__leaseResetApplications = 0;
    window.applyFilter = () => {
      window.__leaseResetApplications++;
      return apply();
    };
  }, rangeValues);
  await expect(controls.locator('.is-applied')).toHaveCount(4);
  await controls.locator('[data-lease-open="Rent"]').click();
  await reset.click();
  await expect(page.locator(panel)).toBeHidden();
  await expect(controls.locator('.is-applied')).toHaveCount(0);
  for (const id of fieldIds) await expect(page.locator('#' + id)).toHaveValue('');
  await expect(page.locator('#keyword')).toHaveValue('괴정동');
  await expect(page.locator('#list .item')).toHaveCount(1);
  expect(await page.evaluate(() => window.__leaseResetApplications)).toBe(1);
});

test('prepared drag applies the last input, and unavailable preparation applies once on release', async ({page}) => {
  await page.locator(`${toolbar} [data-lease-open="Rent"]`).click();
  await page.evaluate(() => {
    const apply = window.applyFilter;
    window.__leaseRangeTest = {prepared: true, applied: []};
    window.JSQueryListingsV152 = {
      enabled: () => false,
      active: () => false,
      canApplyLeaseRangesV308: () => window.__leaseRangeTest.prepared,
    };
    window.applyFilter = (...args) => {
      window.__leaseRangeTest.applied.push(document.getElementById('maxRent').value);
      return apply(...args);
    };
  });
  const max = page.locator(`${panel} [data-side="max"]`);
  await max.evaluate(slider => {
    for (const value of [175, 85, 100]) {
      slider.value = value;
      slider.dispatchEvent(new Event('input', {bubbles: true}));
    }
  });
  await expect(page.locator('#list .item')).toHaveCount(1);
  await expect(page.locator('#maxRent')).toHaveValue('100');
  expect(await page.evaluate(() => window.__leaseRangeTest.applied)).toEqual(['100']);
  await page.evaluate(() => { window.__leaseRangeTest.prepared = false; });
  await max.evaluate(slider => {
    slider.value = '160';
    slider.dispatchEvent(new Event('input', {bubbles: true}));
  });
  await expect(page.locator(`${panel} [data-draft]`)).toBeVisible();
  await expect(page.locator('#maxRent')).toHaveValue('100');
  await max.dispatchEvent('change');
  await expect(page.locator(`${panel} [data-draft]`)).toBeHidden();
  await expect(page.locator('#list .item')).toHaveCount(2);
  expect(await page.evaluate(() => window.__leaseRangeTest.applied)).toEqual(['100', '160']);
});

test('opening a filter or choosing a preset focuses the range and arrow keys adjust it immediately', async ({page}) => {
  const root = page.locator(toolbar);
  const filter = page.locator(panel);
  for (const [field, side, firstKey, value, secondKey, secondValue] of [
    ['Deposit', 'max', 'ArrowLeft', '19500', 'ArrowRight', ''],
    ['Rent', 'max', 'ArrowLeft', '395', 'ArrowRight', ''],
    ['Area', 'min', 'ArrowRight', '1', 'ArrowLeft', ''],
    ['Floor', 'min', 'ArrowRight', '1', 'ArrowLeft', ''],
  ]) {
    const trigger = root.locator(`[data-lease-open="${field}"]`);
    await trigger.click();
    const slider = filter.locator(`[data-side="${side}"]`);
    await expect(slider).toBeFocused();
    await page.keyboard.press(firstKey);
    await expect(page.locator('#' + side + field)).toHaveValue(value);
    await page.keyboard.press(secondKey);
    await expect(page.locator('#' + side + field)).toHaveValue(secondValue);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await root.locator('[data-lease-open="Rent"]').click();
  await filter.getByRole('button', {name:'100만', exact:true}).click();
  await expect(filter.locator('[data-side="max"]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#maxRent')).toHaveValue('95');
  await expect(page.locator('#list .item')).toHaveCount(1);
  const track = filter.locator('.lease-filter-slider-v308');
  const box = await track.boundingBox();
  await track.click({position:{x:Math.round(box.width * 0.49),y:Math.floor(box.height / 2)}});
  await expect(page.locator('#list .item')).toHaveCount(2);
});
