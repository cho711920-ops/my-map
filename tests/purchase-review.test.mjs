import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/new-version-purchase-v1.js';

const {amount, won, parseRooms, totals, review} = globalThis.JSPurchaseReviewV1;
const read = text => parseRooms(text).rooms.map(room => [room.name, room.deposit, room.rent, room.vacant]);

test('amounts are read the way they are spoken and typed', () => {
  for (const [text, value] of [['3억', 30000], ['3억5천', 35000], ['1억 2,000', 12000], ['500', 500], ['500만원', 500], ['5000000원', 500], ['2천5백', 2500], ['', null], ['글자', null], ['-5', null]]) assert.equal(amount(text), value, text);
  assert.deepEqual([65000, -1200, 0].map(won), ['6억 5,000만원', '-1,200만원', '0원']);
});

test('rooms are read from a message of the landlord', () => {
  assert.deepEqual(read('101호 500/35\n102호 전세 6000\n201호 공실 500/40\n202호 1억2000/50 관리비 5\n1층 상가 3000/150 만기 26.5.1'), [
    ['101호', 500, 35, false], ['102호', 6000, null, false], ['201호', 500, 40, true], ['202호', 12000, 50, false], ['1층 상가', 3000, 150, false]]);
  assert.deepEqual(read('301호 보증금 300 월세 40 관리비5만원 010-0000-0000\n302호: 보300 월30\n지하 1층 2000/100\n주인세대 전세 1억5천\n3층 302호 10평 500/45 2026.05.01'), [
    ['301호', 300, 40, false], ['302호', 300, 30, false], ['지하 1층', 2000, 100, false], ['주인세대', 15000, null, false], ['3층 302호', 500, 45, false]]);
  assert.deepEqual(read('101호 500/35, 102호 1000/40, 103호 공실'), [['101호', 500, 35, false], ['102호', 1000, 40, false], ['103호', null, null, true]]);
});

test('rooms copied from a spreadsheet may be in whole won, and totals are not a room', () => {
  assert.deepEqual(read('호실\t보증금\t월세\n101\t5,000,000\t350,000\n102\t3000\t20\n합계\t800\t70'), [['101호', 500, 35, false], ['102호', 3000, 20, false]]);
});

test('lines that are not rooms are handed back instead of guessed', () => {
  const result = parseRooms('101호 500/35\n문의주세요 3번');
  assert.equal(result.rooms.length, 1);
  assert.deepEqual([...result.skipped], ['문의주세요 3번']);
});

test('empty rooms count only when asked', () => {
  const {rooms} = parseRooms('101호 500/35\n102호 공실 1000/40');
  assert.deepEqual({...totals(rooms, false)}, {deposit: 500, rent: 35, count: 2, vacant: 1});
  assert.deepEqual({...totals(rooms, true)}, {deposit: 1500, rent: 75, count: 2, vacant: 1});
});

test('the cash needed is compared with the customer', () => {
  const result = review({price: 180000, deposit: 55000, loan: 60000, rate: 5, rent: 551, costRate: 5, expense: 20, funds: 80000});
  assert.equal(result.cost, 9000); assert.equal(result.need, 74000); assert.equal(result.left, 6000);
  assert.equal(result.interest, 250); assert.equal(result.net, 281);
  assert.equal(Number(result.yield.toFixed(2)), 4.56);
  assert.equal(review({price: null, funds: 100}).need, null);
  assert.equal(review({price: 100, deposit: 120, rent: 1}).yield, null);
});
