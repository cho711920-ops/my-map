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

test('the four ranges share the existing lease results and leave the sale tabs alone', async ({page, isMobile}, info) => {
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
    await expect(page.locator(toolbar)).toBeHidden();
    await expect(results).toHaveCount(1);
  }
  await modes.selectOption('lease');
  await expect(page.locator(toolbar)).toBeVisible();
  await expect(results).toHaveCount(2);
});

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
