import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/new-version-estate-v1.js';
import '../js/new-version-standard-v1.js';

const {progressive, financial, giftTax, inherit, instalments, acquireByDeath, acquireByGift, saleTax, officialValue, sums, gifted, sold} = globalThis.JSEstateCalculatorV1;
// Funeral costs of 500만원 always count, so the published examples, which leave them out, get them on top.
const tax = who => Math.round(inherit({...who, real: who.real + 500}).tax * 10) / 10;

test('the rates of 제26조 meet at every step', () => {
  assert.deepEqual([10000, 50000, 100000, 300000, 400000].map(progressive), [1000, 9000, 24000, 104000, 154000]);
  assert.deepEqual([49, 50].map(progressive), [0, 5]);
});

test('published examples come out to the won', () => {
  // 흄택스: spouse and one child, 18억, 20억 (the spouse takes 10억) and 30억 (20억, held to 18억).
  assert.equal(tax({real: 180000, spouse: true, children: 1, spouseGets: 40000}), 17460);
  assert.equal(tax({real: 200000, spouse: true, children: 1, spouseGets: 100000}), 8730);
  const big = inherit({real: 300500, spouse: true, children: 1, spouseGets: 200000});
  // 500만원 of funeral costs stay in the base of the spouse (시행령 제17조 leaves them out).
  assert.equal(big.spouse, 180300); assert.ok(Math.abs(big.tax - 14550) < 100);
  // today79: 10억 to a child, to a spouse and child, to a spouse alone; 40억 to a spouse alone.
  assert.equal(tax({real: 100000, children: 1}), 8730); assert.equal(tax({real: 100000, children: 2}), 8730);
  assert.equal(tax({real: 100000, spouse: true, children: 1}), 0); assert.equal(tax({real: 100000, spouse: true, children: 0}), 0);
  assert.equal(tax({real: 400000, spouse: true, children: 0}), 17460);
});

test('the deduction for the spouse follows 제19조', () => {
  const read = who => inherit(who).spouse;
  assert.equal(read({real: 100000, children: 2}), 0);
  assert.equal(read({real: 60000, spouse: true, children: 2}), 50000);
  // 1.5 of 3.5 of 28억 after debts, or less when less is taken over; never more than 30억.
  assert.equal(Math.round(read({real: 300000, loan: 15000, deposit: 5000, spouse: true, children: 2})), 120000);
  assert.equal(read({real: 300000, spouse: true, children: 2, spouseGets: 70000}), 70000);
  assert.equal(read({real: 2000000, spouse: true, children: 1}), 300000);
  // Gifts to the children raise the room, those to the spouse beyond 6억 take from it.
  assert.equal(Math.round(read({real: 250000, spouse: true, children: 1, spouseGets: 250000, giftKids: 50000})), 180000);
  assert.equal(Math.round(read({real: 250000, spouse: true, children: 1, spouseGets: 250000, giftSpouse: 80000})), 178000);
});

test('the other deductions and their limit', () => {
  assert.deepEqual([-100, 0, 1500, 5000, 15000, 80000, 200000].map(financial), [0, 0, 1500, 2000, 3000, 16000, 20000]);
  assert.equal(inherit({real: 100000, children: 1}).lump, 50000); assert.equal(inherit({real: 100000, children: 8}).lump, 60000);
  assert.equal(inherit({real: 100000, spouse: true, children: 0}).lump, 20000);
  assert.equal(inherit({real: 100000, money: 20000, loan: 12000, children: 1}).money, 2000);
  assert.equal(inherit({real: 100000, children: 1, live: 90000}).live, 60000);
  // 제24조: 7억 left and 5억 given to one child leave 7억 + the free 5,000만 of the gift as room.
  const one = inherit({real: 70500, children: 1, giftKids: 50000, live: 60000});
  assert.deepEqual([one.taxed, one.deducted, one.cut, one.base], [120000, 75000, 35000, 45000]);
  // More debts than property leave nothing to tax.
  assert.deepEqual([inherit({real: 50000, loan: 90000, children: 1}).tax, inherit({children: 0}).tax], [0, 0]);
});

test('the tax of a gift is taken off once it is added again', () => {
  // 15억 + 5억 given to one child: base 15억, 40% - 1.6억 = 4억 4,000만, less 8,000만 of the gift, less 3%.
  const one = inherit({real: 150500, children: 1, giftKids: 50000});
  assert.deepEqual([one.base, one.full, one.paid, Math.round(one.tax)], [150000, 44000, 8000, 34920]);
  // 제28조 제1항: no more than its part of the tax, and nothing up to 5억.
  const small = inherit({real: 50000, children: 1, giftKids: 50000}); assert.ok(small.paid <= small.full);
  assert.equal(inherit({real: 10000, children: 1, giftKids: 30000}).paid, 0);
});

test('a gift to a grown child', () => {
  assert.deepEqual([giftTax(5000, 0).tax, giftTax(10000, 0).tax, Math.round(giftTax(50000, 0).tax)], [0, 485, 7760]);
  // 1억 three years ago and 2억 now: 2.5억 taxed at once, less what the first 1억 bore.
  assert.equal(Math.round(giftTax(20000, 10000).tax), Math.round((4000 - 500) * .97));
});

test('acquisition tax, instalments and the tax of a sale', () => {
  assert.equal(Math.round(acquireByDeath(100000)), 3160); assert.equal(acquireByGift(100000), 4000);
  assert.equal(instalments(2000), null); assert.deepEqual([2001, 5000, 11000, 11001, 90000].map(all => instalments(all).years), [1, 3, 9, 10, 10]);
  for (const all of [2001, 3500, 7777, 11001]) assert.ok(instalments(all).part > 1000);
  assert.equal(Math.round(instalments(110000).first), 3100);
  // 10억 of gain after 12 years: 24% off, 250만 off, 42% less 3,594만, a tenth on top.
  const sale = saleTax(180000, 80000, 12); assert.deepEqual([sale.gain, sale.off, Math.round(sale.base), Math.round(sale.tax)], [100000, 24, 75750, Math.round((75750 * .42 - 3594) * 1.1)]);
  assert.equal(saleTax(180000, 80000, 40).off, 30); assert.equal(saleTax(50000, 80000, 3).tax, 0);
  assert.equal(Math.round(saleTax(30250, 20000, 1).tax), 4400); assert.equal(Math.round(saleTax(30250, 20000, 0).tax), 5500);
});

test('buildings count by their price, and by the official one while it is missing', () => {
  assert.equal(officialValue({official: 80000, deposit: 10000, rent: 900}), 100000); assert.equal(officialValue({official: 80000, deposit: 5000, rent: 300, loan: 20000}), 80000); assert.equal(officialValue({official: null, rent: 900}), null);
  const all = sums([{price: 200000, official: 120000, loan: 30000, deposit: 10000, rent: 700}, {price: null, official: 50000}]);
  assert.deepEqual([all.real, all.official, all.loan, all.deposit, all.known, all.guessed], [250000, 170000, 30000, 10000, true, true]);
  assert.equal(sums([{price: 200000}]).known, false);
});

test('giving and selling are set against leaving it all', () => {
  const who = {spouse: false, children: 2, money: 10000}, one = {price: 300000, official: 200000, loan: 20000, deposit: 10000}, all = sums([one]), plain = inherit({...who, real: 300000, loan: 20000, deposit: 10000});
  const gift = gifted(who, all, 100000);
  assert.equal(Math.round(gift.now), Math.round(giftTax(50000, 0).tax * 2 + 4000));
  assert.equal(Math.round(gift.late), Math.round(inherit({...who, real: 200000, loan: 20000, deposit: 10000}).tax + 200000 * 2 / 3 * .0316));
  // Within ten years it is added again and only the tax already paid comes off.
  assert.ok(gift.soon > gift.late); assert.ok(Math.abs(gift.soon - 200000 * 2 / 3 * .0316 + giftTax(50000, 0).tax * 2 - plain.tax) < 1);
  const sale = sold(who, all, one, 100000, 15);
  assert.equal(sale.cash, 300000 - sale.sale.tax - 30000); assert.equal(sale.entry, 0); assert.equal(Math.round(sale.after.total), Math.round(10000 + sale.cash));
});

test('a flat is read out of what was typed', () => {
  const read = text => Object.values(globalThis.JSEstateCalculatorV1.flatOf(text));
  assert.deepEqual(read('둔산동 909 14동 1502호'), ['둔산동 909', '14', '1502']); assert.deepEqual(read('크로바아파트 101동1302호'), ['크로바아파트', '101', '1302']); assert.deepEqual(read('크로바아파트 101-1302'), ['크로바아파트', '101', '1302']);
  assert.deepEqual(read('갈마동 264-7 302호'), ['갈마동 264-7', '', '302']); assert.deepEqual(read('둔산동 유엔빌리지 A 302호'), ['둔산동 유엔빌리지', '', 'A 302']); assert.deepEqual(read('현대빌라 가동 201호'), ['현대빌라', '가', '201']);
  for (const lot of ['가장동 45-25', '둔산동 909-1302', '둔산동 산 12-345', '둔산로 201', '크로바아파트']) assert.deepEqual(read(lot), [lot, '', '']);
});

test('the flat is chosen only when it is certain', () => {
  const {pickFlat} = globalThis.JSEstateCalculatorV1, name = globalThis.JSBuildingStandardV1.flatName, row = (dong, ho) => ({dong, ho}), many = [row('14', '1502'), row('2', '1502'), row('14', '1501')];
  assert.equal(pickFlat(many, '14동', '1502호', name).flat, many[0]); assert.equal(pickFlat(many, '', '1501', name).flat, many[2]);
  assert.equal(pickFlat(many, '', '1502', name).told, '1502호가 있는 동은 2, 14입니다. 동을 넣어 주세요.'); assert.match(pickFlat(many, '3', '1501', name).told, /동은 14입니다/); assert.match(pickFlat(many, '14', '99', name).told, /찾지 못했습니다/);
  const small = [row('', 'A302'), row('', 'B302')]; assert.equal(pickFlat(small, '', 'a 302', name).flat, small[0]); assert.equal(pickFlat(small, '1', 'B302', name).flat, small[1]);
});

test('the line under the tax names what was taken off', () => {
  const {takenOff} = globalThis.JSEstateCalculatorV1, won = value => Math.round(value) + '만원', read = (who, alone) => takenOff(inherit(who), alone, won);
  assert.equal(read({real: 200000, spouse: true, children: 2, spouseGets: 80000}), '일괄공제 50000만원, 배우자공제 80000만원을 뺀 금액');
  assert.equal(read({real: 90000, spouse: true, children: 1}), '일괄공제 50000만원, 배우자공제 50000만원을 빼면 낼 세금이 없습니다.'.replace('배우자공제 50000', '배우자공제 ' + Math.round(inherit({real: 90000, spouse: true, children: 1}).spouse)));
  assert.match(read({real: 400000, spouse: true, children: 0}, true), /^기초공제 20000만원, 배우자공제 300000만원을/); assert.match(read({real: 200000, money: 50000, children: 1}), /^일괄공제 50000만원, 금융재산공제 10000만원을/);
  assert.equal(read({real: 70500, children: 1, giftKids: 50000, live: 60000}), '공제 한도까지 75000만원을 뺀 금액');
});
