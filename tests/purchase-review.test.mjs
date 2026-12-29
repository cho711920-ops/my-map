import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/new-version-purchase-v1.js';

const {amount, won, totals, acquisitionTax, regionOf, homeShare, registerKind, adKind, review} = globalThis.JSPurchaseReviewV1;

test('amounts are read the way they are spoken and typed', () => {
  for (const [text, value] of [['3억', 30000], ['3억5천', 35000], ['1억 2,000', 12000], ['500', 500], ['500만원', 500], ['5000000원', 500], ['2천5백', 2500], ['', null], ['글자', null], ['-5', null]]) assert.equal(amount(text), value, text);
  assert.deepEqual([65000, -1200, 0].map(won), ['6억 5,000만원', '-1,200만원', '0원']);
});

test('the rooms of an older review become one total, empty ones only when asked', () => {
  const rooms = [{deposit: 500, rent: 35}, {deposit: 1000, rent: 40, vacant: true}, {deposit: null, rent: null}];
  assert.deepEqual({...totals(rooms, false)}, {deposit: 500, rent: 35});
  assert.deepEqual({...totals(rooms, true)}, {deposit: 1500, rent: 75});
});

test('the acquisition tax follows the building and the customer', () => {
  const tax = (price, who) => Math.round(acquisitionTax(price, who).total * 10) / 10;
  assert.equal(tax(100000, {kind: 'shop', company: true}), 4600);
  assert.deepEqual([50000, 75000, 90000, 100000].map(price => tax(price, {kind: 'home', homes: 2})), [550, 1650, 2970, 3300]);
  assert.equal(tax(50000, {kind: 'home', big: true}), 650);
  assert.deepEqual([3, 4].map(homes => tax(100000, {kind: 'home', homes})), [8400, 12400]);
  assert.deepEqual([tax(100000, {kind: 'home', homes: 3, big: true}), tax(100000, {kind: 'home', company: true, big: true})], [9000, 13400]);
  // A home with a low official price is taxed as usual, whoever buys it.
  assert.equal(tax(20000, {kind: 'home', homes: 4, cheap: true}), 220);
  // The first home saves up to 200만원 and the education tax on it, up to a price of 12억.
  assert.deepEqual([tax(50000, {kind: 'home', first: true}), tax(130000, {kind: 'home', first: true}), tax(50000, {kind: 'home', first: true, homes: 2})], [330, 4290, 550]);
  // Homes above a shop: each part has its own rate.
  assert.equal(tax(100000, {kind: 'mixed', share: 60}), 2500);
  assert.equal(tax(100000, {kind: 'mixed', share: 60, homes: 3}), 6880);
  assert.equal(acquisitionTax(null, {kind: 'shop'}), null);
});

test('the address decides which rules apply', () => {
  const rules = address => { const {name, metro, zone} = regionOf(address); return [name, metro, zone]; };
  for (const [address, name, metro, zone] of [['유성구 봉명동 224-29', '대전', false, false], ['대전 서구 괴정동 1', '대전', false, false], ['부산광역시 해운대구 우동 1', '부산', false, false], ['세종특별자치시 나성동 1', '세종', false, false],
    ['서울 강남구 역삼동 1', '서울', true, true], ['인천 서구 가정동 1', '인천', true, false], ['경기도 구리시 인창동 1', '경기', true, true], ['경기 용인시 기흥구 보정동 1', '경기', true, true], ['경기 용인시 처인구 김량장동 1', '경기', true, false], ['경기 광주시 경안동 1', '경기', true, false]]) assert.deepEqual(rules(address), [name, metro, zone], address);
  const tax = who => Math.round(acquisitionTax(100000, who).total);
  assert.deepEqual([1, 2, 3].map(homes => tax({kind: 'home', homes, zone: true})), [3300, 8400, 12400]);
  assert.equal(tax({kind: 'home', homes: 2, zone: true, moving: true}), 3300);
  assert.equal(tax({kind: 'shop', company: true, young: true}), 9400);
});

test('the part of homes in a building comes from the floors of its register', () => {
  assert.equal(homeShare([{mainUse: '제2종근린생활시설', area: 100}, {mainUse: '다가구주택(3가구)', area: 150}, {mainUse: '단독주택', area: 150}, {mainUse: '주차장', area: 80}]), 75);
  assert.equal(homeShare([{mainUse: '소매점', area: 100}]), null);
  // A shop inside a building classed as a house is still a shop.
  assert.equal(homeShare([{mainUse: '단독주택', otherUse: '소매점', area: 50}, {mainUse: '단독주택', otherUse: '주택', area: 150}]), 75);
});

test('the register decides whether a building is homes, shops or both', () => {
  const house = {registerType: '일반 · 일반건축물', familyCount: 1, householdCount: 0, floors: [{mainUse: '', otherUse: '지하실', area: 49.08}, {mainUse: '단독주택', otherUse: '주택', area: 85.02}, {mainUse: '단독주택', otherUse: '주택', area: 49.62}]};
  const kind = buildings => { const {told, share, big, units} = registerKind(buildings); return [told, share, big, units]; };
  assert.deepEqual(kind([house]), ['home', null, true, false]);
  assert.deepEqual(kind([{...house, familyCount: 3}]), ['home', null, false, false]);
  assert.deepEqual(kind([{floors: [{mainUse: '제2종근린생활시설', otherUse: '지하실(점포)', area: 50}]}]), ['shop', null, false, false]);
  assert.deepEqual(kind([{registerType: '집합 · 표제부', floors: [{mainUse: '소매점', area: 100}, {mainUse: '아파트', area: 300}]}]), ['found', 75, false, true]);
  assert.deepEqual(kind([]), ['empty', null, false, false]);
});

test('before the register the advertised use decides', () => {
  for (const [category, use, kind] of [['building', '단독주택', 'home'], ['building', '제2종근린생활시설', 'shop'], ['building', '', 'shop'], ['building', '다가구주택, 근린생활시설', 'mixed'], ['house', '', 'home'], ['mixed_house', '단독주택', 'mixed'], ['commercial', '공동주택', 'shop'], ['', '다가구주택', 'home']]) assert.equal(adKind(category, use), kind, category + ' ' + use);
});

test('the real yield is what is left after interest and empty rooms, on the cash put in', () => {
  const result = review({price: 180000, deposit: 55000, loan: 60000, rate: 5, rent: 600, vacancy: 10, taxRate: 4.6, funds: 80000});
  assert.equal(Math.round(result.tax), 8280); assert.equal(result.need, 73280); assert.equal(result.left, 6720);
  assert.equal(result.interest, 250); assert.equal(result.empty, 60); assert.equal(result.net, 290);
  assert.equal(Number(result.yield.toFixed(2)), 4.75); assert.equal(Number(result.plain.toFixed(2)), 4.86);
  assert.equal(Number(result.cover.toFixed(2)), 2.16); assert.equal(Math.round(result.share), 33);
  assert.equal(review({price: null, funds: 100}).need, null);
  assert.equal(review({price: 100, deposit: 120, rent: 1}).yield, null);
});

test('a first home also saves the education tax on the reduced part, and a half said amount is asked again', () => {
  const first = (price, who) => { const one = acquisitionTax(price, {kind: 'home', homes: 1, first: true, ...who}); return [one.main, one.education, one.relief, one.total].map(value => Math.round(value * 100) / 100); };
  assert.deepEqual(first(30000), [300, 10, 200, 110]);
  assert.deepEqual(first(15000), [150, 0, 150, 0]);
  assert.deepEqual(first(100000), [3000, 280, 200, 3080]);
  assert.deepEqual(first(130000), [3900, 390, 0, 4290]);
  assert.deepEqual(first(50000, {kind: 'mixed', share: 60}), [1100, 90, 200, 1030]);
  for (const text of ['2억5', '3천5', '1억2천5']) assert.equal(amount(text), null, text);
  for (const [text, want] of [['2억5천', 25000], ['1억 2,000', 12000], ['2억 5만원', 20005], ['3천50', 3050], ['1억 500', 10500], ['7', 7]]) assert.equal(amount(text), want, text);
});

test('the VAT of a sale is on the building without its homes, never on the land', () => {
  const {buildingPart, floorKind, splitFloor} = globalThis.JSPurchaseReviewV1;
  // One floor of two uses counts as two only when the areas written beside them make up the floor.
  assert.deepEqual(splitFloor({area: 90.45, mainUse: '단독주택', otherUse: '주택(60.59),소매점(29.86)'}).map(one => [floorKind(one), one.area]), [['home', 60.59], ['shop', 29.86]]);
  for (const otherUse of ['주택(2),점포(1)', '다가구주택(4가구)', '점포 및 주택']) assert.equal(splitFloor({area: 90, mainUse: '단독주택', otherUse}).length, 1);
  assert.equal(buildingPart(100000, 60000, 20000), 25000);
  assert.deepEqual([buildingPart(100000, 0, 20000), buildingPart(null, 1, 1), buildingPart(100000, 60000, null)], [null, null, null]);
  // 가장동 45-25: shops 1억 4,247만 on 104.03㎡ of the land, homes published at 6억 6,300만 with their land.
  assert.equal(buildingPart(180000, 9830, 14247, 66300), 28375); assert.equal(buildingPart(180000, 0, 14247, 66300), 31838);
  assert.deepEqual([floorKind({mainUse: '다가구주택', otherUse: '제2종근린생활시설(사무소)'}), floorKind({mainUse: '다가구주택', otherUse: '다가구주택(5가구)'}), floorKind({mainUse: '제1종근린생활시설', otherUse: '계단실'})], ['shop', 'home', '']);
});
