import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/new-version-standard-v1.js';

const {structure, useOf, place, left, unit, standard} = globalThis.JSBuildingStandardV1;

test('the tables are those of the notice of the tax office', () => {
  // 제9조: the first and the last band, and both sides of a border.
  assert.deepEqual([19999, 20000, 999999, 1000000, 1999999, 2000000, 12000000, 79999999, 80000000].map(place), [78, 83, 102, 104, 108, 114, 140, 179, 182]);
  // 제10조: what the notice prints for 2009, 1986, 1976 and older ones.
  const near = (value, told) => assert.ok(Math.abs(value - told) < 1e-9, value + ' ' + told);
  near(left(50, 17), .694); near(left(40, 21), .5275); near(left(30, 23), .31); near(left(20, 9), .595); near(left(50, 60), .1); near(left(40, 40), .1); near(left(40, 0), 1);
});

test('the structures and uses of a register find their index', () => {
  const read = (...all) => { const one = structure(...all); return one && [one.index, one.years]; };
  assert.deepEqual([read('철근콘크리트구조'), read('철골철근콘크리트구조'), read('일반철골구조', '일반철골구조, 샌드위치판넬'), read('경량철골구조'), read('벽돌구조', '시멘트벽돌조'), read('벽돌구조', '연와세벽조'), read('벽돌구조'), read('벽돌구조', '세벽조/스라브'), read('블록구조', '시멘트블럭조'), read('일반목구조'), read('강파이프구조'), read('', '철근콘크리트조'), read('기타구조', '')],
    [[100, 50], [110, 50], [95, 40], [79, 30], [90, 40], [95, 40], [95, 40], [90, 40], [90, 30], [100, 40], [59, 20], [100, 50], null]);
  assert.deepEqual([['제2종근린생활시설', '사무소'], ['제2종근린생활시설', '노래연습장'], ['제1종근린생활시설', '목욕장'], ['업무시설', '사무소'], ['업무시설', '오피스텔'], ['숙박시설', '여관'], ['숙박시설', '관광호텔'], ['단독주택', '다가구주택'], ['공동주택', '아파트'], ['판매시설', ''], ['사무소', '제2종근린생활시설(사무소)'], ['소매점', '점포'], ['단독주택', '창고'], ['다가구주택', '다가구주택(3가구)'], ['일반음식점', '제2종근린생활시설(일반음식점)'], ['교육연구시설', '학원'], ['창고시설', '창고'], ['', '']].map(one => useOf(...one)),
    [95, 105, 110, 115, 135, 112, 130, 100, 110, 95, 95, 95, 100, 100, 95, 107, 75, 95]);
});

test('a price for each square metre is cut to a thousand won', () => {
  // Inns and schools of 시멘트벽돌조 from 1998 on land of 3,500,000원.
  assert.equal(unit({index: 90, years: 40}, 112, 3500000, 28), 384000);
  assert.equal(unit({index: 90, years: 40}, 102, 3500000, 28), 350000);
  assert.equal(unit({index: 100, years: 50}, 95, 1000000, 0), 849000);
});

test('the floors of every building of a lot are added up, and what is missing is said', () => {
  const floor = (area, mainUse, otherUse) => ({area, mainUse, otherUse, structure: '철근콘크리트구조'}), house = {registerType: '일반 · 일반건축물', siteArea: 200, approvalDate: '20030510', structure: '철근콘크리트구조', floors: [floor(100, '제1종근린생활시설', '소매점'), floor(80, '업무시설', '사무소'), floor(20, '제1종근린생활시설', '계단실')]};
  // 1,500,000원 a ㎡: 106. 23 years: .586. Shops 507,000원, offices 614,000원; the stairs follow the shops.
  assert.deepEqual(standard([house], 1500000, 2026), {base: Math.round((120 * 507000 + 80 * 614000) / 10000), area: 200, site: 200, built: [2003]});
  // Two buildings that each carry the floors of both are not counted twice.
  assert.deepEqual([{...house, totalArea: 150}, {...house, totalArea: 50, siteArea: 0}].map(one => standard([one], 1500000, 2026).area), [150, 50]); assert.equal(standard([{...house, totalArea: 150}, {...house, totalArea: 50}], 1500000, 2026).base, standard([house], 1500000, 2026).base);
  assert.deepEqual([useOf('사무소', '사무실', '제2종근린생활시설'), useOf('사무소', '사무실', '업무시설'), useOf('단독주택', '주택 및 사무실', '단독주택'), useOf('단란주점', '위락시설', '위락시설')], [95, 115, 100, 115]);
  const whole = {registerType: '일반 · 총괄표제부', siteArea: 500, floors: []};
  assert.deepEqual([standard([whole, house, house], 1500000, 2026).site, standard([whole, house, house], 1500000, 2026).area], [500, 400]);
  assert.equal(standard([{...house, approvalDate: ''}], 1, 2026).missing, 'year'); assert.equal(standard([{...house, registerType: '집합 · 표제부'}], 1, 2026).missing, 'unit'); assert.equal(standard([], 1, 2026).missing, 'register');
  assert.equal(standard([{...house, structure: '', floors: [{area: 10}]}], 1, 2026).missing, 'structure'); assert.equal(standard([{...house, floors: []}], 1, 2026).missing, 'area');
  assert.equal(standard([{...house, floors: [], totalArea: 200, mainUse: '제2종근린생활시설'}], 1500000, 2026).base, 10140);
});
