import test from 'node:test';
import assert from 'node:assert/strict';
import {saleDescriptionFields as parse} from '../cloudflare/src/sale-description.js';
import {withSaleFinancialDisplay as display} from '../cloudflare/src/sale-financial-display.js';

const terms = text => { const read = parse(text); return [read.totalDeposit, read.monthlyIncome]; };
const EXPECTED = '투자라시면 수리하셔서 월세 2천/100 정도 가능합니다.', CURRENT = '현재 월세 2000만원/80만원 임대중이며';
const stored = (deposit, text, quote, extra) => ({tradeType: 'sale', source: '네이버', salePrice: 23000, saleCategory: 'officetel', saleDetails: {scope: 'unit', totalDeposit: deposit, monthlyIncome: 2000,
  descriptionVersion: 8, descriptionText: text, descriptionFinancials: {monthlyIncome: 2000}, descriptionEvidence: {'월 임대수입': quote}, ...extra}});

test('v348 the larger figure before the slash is the deposit, not the rent', () => {
  assert.deepEqual(terms(CURRENT), [2000, 80]);
  assert.deepEqual(terms('월세 2천/100'), [2000, 100]);
  assert.deepEqual(terms('기존 월세 3000/150 임대중'), [3000, 150]);
});

test('v348 other ways of writing a rent are read as before', () => {
  assert.deepEqual(terms('월세 200만원'), [null, 200]);
  assert.deepEqual(terms('보증금 2000/월세 100'), [2000, 100]);
  assert.deepEqual(terms('보증금 / 월세:4000만원 / 290만원'), [4000, 290]);
  assert.deepEqual(terms('월세 120만원/관리비 5만원'), [null, 120]);
  assert.deepEqual(terms('월세 100/2000'), [null, null]);
  // Two rents side by side are no deposit and rent.
  assert.equal(parse('월세 250만원/230만원').totalDeposit, null);
  assert.equal(parse('월세 250만원/230만원').monthlyIncome, 250);
});

test('v348 a rent that is possible after repairs is an expectation, never the present rent', () => {
  const read = parse(EXPECTED);
  assert.deepEqual([read.totalDeposit, read.monthlyIncome], [null, null]);
  assert.equal(read.rentalScenarios.length, 1);
  assert.deepEqual([read.rentalScenarios[0].kind, read.rentalScenarios[0].totalDeposit, read.rentalScenarios[0].monthlyIncome], ['expected', 2000, 100]);
  assert.deepEqual(terms('수리 완료. 현재 월세 1000/60 가능'), [1000, 60]);
});

test('v348 a stored misreading leaves the answer, the source and a typed value stay', () => {
  const one = display(stored(16000, EXPECTED, '월세 2천'), {source: '네이버', naverPriceInfo: {warrantyPrice: 160000000}}).saleDetails;
  assert.equal(one.totalDeposit, 16000); assert.equal(one.monthlyIncome, undefined); assert.equal(one.rentalScenarios[0].monthlyIncome, 100);
  const two = display(stored(2000, CURRENT, '현재 월세 2000만원', {monthlyIncomeConflict: {structured: 80, description: 2000, basis: 'description'}}), {source: '네이버', naverPriceInfo: {warrantyPrice: 20000000, rentPrice: 800000}}).saleDetails;
  assert.deepEqual([two.totalDeposit, two.monthlyIncome, two.monthlyIncomeConflict], [2000, 80, undefined]);
  // A stored rent that is not the deposit of such a pair stays, whatever the text says now.
  const other = stored(16000, EXPECTED, '월세 90'); other.saleDetails.monthlyIncome = 90; other.saleDetails.descriptionFinancials.monthlyIncome = 90;
  assert.equal(display(other, {source: '네이버', naverPriceInfo: {warrantyPrice: 160000000}}).saleDetails.monthlyIncome, 90);
  const typed = display(stored(16000, EXPECTED, '월세 2천', {manualSaleFieldsV1: ['monthlyIncome']}), {source: '네이버', naverPriceInfo: {warrantyPrice: 160000000}}).saleDetails;
  assert.equal(typed.monthlyIncome, 2000);
});
