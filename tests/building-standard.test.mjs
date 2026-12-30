import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/new-version-standard-v1.js';

const {structure, useOf, place, left, unit, standard, homePrice} = globalThis.JSBuildingStandardV1;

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

test('every use and structure the notice prints apart is found apart', () => {
  const uses = [['운수시설', '여객자동차터미널', 120], ['창고시설', '물류터미널', 75], ['관광휴게시설', '휴게소', 110], ['제2종근린생활시설', '휴게음식점', 95], ['숙박시설', '게스트하우스', 120], ['숙박시설', '다중생활시설', 105], ['제2종근린생활시설', '고시원', 95],
    ['위락시설', '무도학원', 90], ['판매시설', '대형마트', 125], ['운동시설', '볼링장', 125], ['문화및집회시설', '관람장', 105], ['노유자시설', '고아원', 85], ['자동차관련시설', '정비공장', 67], ['자동차관련시설', '운전학원', 75], ['공장', '공장', 78], ['발전시설', '발전소', 90], ['묘지관련시설', '화장시설', 130], ['동물및식물관련시설', '관리사', 70]];
  for (const [main, other, index] of uses) assert.equal(useOf(main, other, main), index, main + ' ' + other);
  const small = [['소매점', '소매점(69.60), 일반음식점(52.38), 사무소(40.0)', 95], ['체육도장', '체육도장', 95], ['기타종교집회장', '종교집회장', 95], ['다중생활시설', '고시원(7호)', 95], ['노래연습장', '노래연습장', 105], ['청소년게임제공업소', '청소년전자유기장', 105], ['사무소', '업무시설(사무실)', 115], ['골프연습장', '운동시설(골프연습장)', 105], ['여관', '여관', 112], ['일반음식점', '근,생(일반음식점)', 95], ['학원', '무도학원', 90]];
  for (const [main, other, index] of small) assert.equal(useOf(main, other, '제2종근린생활시설'), index, main + ' ' + other);
  const kinds = [['일반목구조', '경량목구조', 115, 50], ['일반목구조', '목조', 100, 40], ['기타', '와이어패널조', 90, 40], ['벽돌구조', '흙벽돌조', 60, 30], ['트러스구조', '', 95, 40], ['기타콘크리트구조', '', 100, 50], ['보강콘크리트조', '', 95, 40]];
  for (const [name, words, index, years] of kinds) assert.deepEqual(structure(name, words), {index, years}, name + ' ' + words);
});

test('a register that misses a floor counts the area of its building', () => {
  const house = {registerType: '일반 · 일반건축물', siteArea: 200, totalArea: 400, approvalDate: '20030510', structure: '철근콘크리트구조', floors: [{area: 100, mainUse: '소매점', otherUse: '소매점'}]};
  assert.deepEqual([standard([house], 1500000, 2026).area, standard([house], 1500000, 2026).base], [400, 20280]);
});

test('the shops of a building with homes carry their part of the stairs', () => {
  const floor = (area, use) => ({area, mainUse: use, otherUse: use, structure: '철근콘크리트구조'}), kindOf = one => ({소매점: 'shop', 다가구주택: 'home'})[one.mainUse] || '';
  const house = {registerType: '일반 · 일반건축물', siteArea: 200, approvalDate: '20030510', floors: [floor(100, '소매점'), floor(300, '다가구주택'), floor(40, '계단실')]};
  // 507,000원 for shops, 534,000원 for homes; the 40㎡ of stairs follow the homes and a quarter of them goes to the shops.
  const told = standard([house], 1500000, 2026, kindOf); assert.deepEqual(told.shop, {base: Math.round((100 * 507000 + 40 * 534000 / 4) / 10000), share: .25});
  assert.equal(standard([{...house, floors: [floor(100, '소매점')]}], 1500000, 2026, kindOf).shop, undefined); assert.equal(standard([house], 1500000, 2026).shop, undefined);
});

test('the published price of the homes counts each house once, by its last word', () => {
  const one = (more) => ({stdrYear: '2026', bildRegstrEsntlNo: '1', dongCode: '1', housePc: '300000000', calcPlotAr: '95.02', ladRegstrAr: '120.3', lastUpdtDt: '2026-05-21', ...more}), told = (...field) => homePrice({indvdHousingPrices: {field}});
  assert.deepEqual(told(one({lastUpdtDt: '2026-11-05', housePc: '310000000'}), one()), {won: 310000000, plot: 95.02 / 120.3, year: 2026});
  assert.deepEqual(told(one({calcPlotAr: '60'}), one({dongCode: '2', calcPlotAr: '60.3'})), {won: 600000000, plot: 1, year: 2026});
  assert.equal(told(one({ladRegstrAr: '0'})).plot, null); assert.equal(told(one({housePc: '0'})), null); assert.equal(homePrice({response: {totalCount: '0'}}), null);
});

test('the prices of flats: each once, by its last publication', () => {
  const {flats, flatName} = globalThis.JSBuildingStandardV1, one = more => ({stdrYear: '2026', aphusNm: '수정타운', dongNm: '14', hoNm: '1502', prvuseAr: '71.7', pblntfPc: '189000000', lastUpdtDt: '2026-05-14', ...more});
  assert.deepEqual(['305동', '305', ' 제305동', 'A 302', 'a302호', '비-101', '0101', '', null].map(flatName), ['305', '305', '305', 'A302', 'A302', '비101', '101', '', '']);
  const got = flats({apartHousingPrices: {totalCount: '4', field: [one(), one({lastUpdtDt: '2026-11-20', pblntfPc: '190000000'}), one(), one({hoNm: '1501', pblntfPc: '0'})]}});
  assert.deepEqual(got, {total: 4, rows: [{name: '수정타운', dong: '14', ho: '1502', area: 71.7, won: 190000000, year: 2026, at: '2026-11-20'}]});
  assert.deepEqual(flats({response: {totalCount: '0'}}), {total: 0, rows: []});
});
