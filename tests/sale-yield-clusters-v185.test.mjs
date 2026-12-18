import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const window={},document={getElementById:()=>null,querySelector:()=>null,documentElement:{setAttribute(){}}};
vm.runInNewContext(fs.readFileSync('js/listing-trade-ui-v1.js','utf8'),{window,document});
const ui=window.JSListingTradeV1,ast=ts.createSourceFile('map.js',fs.readFileSync('js/map.js','utf8'),ts.ScriptTarget.Latest,true);
const names=new Set(['getFieldVisitClusterClassV684','getPremiumClusterSizeClassV635','clusterHoldPresentationV333','buildClusterOverlayContentV655']);
const code=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.has(n.name?.text)).map(n=>n.getText(ast)).join('\n');
let mode='building_sale';
const ctx={window:{JSListingTradeV1:{...ui,getMode:()=>mode}},isDone:i=>i.state==='계약완료',isAdministrativeClusterSelectedV1:()=>false,listingHoldReasonV327:()=>'',listingHoldNotePresentV333:()=>false};
vm.createContext(ctx);vm.runInContext(code,ctx);
const row=rate=>({tradeType:'sale',saleCategory:'building',salePrice:12000,saleDetails:{scope:'whole_building',totalDeposit:0,monthlyIncome:rate*10}});
ctx.isFieldVisitItem=i=>i.state==='미확인';
ctx.isConfirmedVisitItem=i=>i.state==='확인';
const appearance=items=>ctx.getFieldVisitClusterClassV684({items},items.every(ctx.isDone));
for(const rate of [0,2.99,2.9999,3,4.99,5,6.99,7,9.99,9.9999,10,12])test('building rate stays on the card, state drives marker '+rate,()=>{
 const item={...row(rate),state:'확인'},saved=structuredClone(item);
 assert.match(ui.saleHeadlineHtml(item),/단순 연 수익률/);
 assert.ok(ui.saleHeadlineHtml(item).includes(rate.toFixed(2)+'%'));
 assert.equal(appearance([item]),' visit-confirmed-v89');
 assert.deepEqual(item,saved);
});
test('unknown return, advertisement and explicit zero stay distinct',()=>{
 const missing=row(0);missing.saleDetails={advertisedYield:15,monthlyNetIncome:300};
 assert.match(ui.saleHeadlineHtml(missing),/광고 연 수익률.*15\.00%/);
 assert.match(ui.saleHeadlineHtml(row(0)),/단순 연 수익률.*0\.00%/);
 const invalid=row(10);invalid.saleDetails.totalDeposit=12000;assert.match(ui.saleHeadlineHtml(invalid),/미산정/);
});
test('pending visits take priority and completed listings do not change active colours',()=>{
 const done={...row(50),state:'계약완료'},held={...row(4),state:'보류'},verified={...row(8),state:'확인'},pending={...row(0),state:'미확인'};
 assert.equal(appearance([pending,held,verified,done]),' source-gongsil');
 assert.equal(appearance([verified,held,done]),' visit-confirmed-v89');
 assert.equal(appearance([held,done]),' verification-held-v160');
 assert.equal(appearance([done]),'');
});
test('grid and address counts retain selection in all markets when financial data changes',()=>{
 for(const selected of ['lease','land_sale','building_sale'])for(const worldGrid of [false,true]){
  mode=selected;const item=row(2),cluster={key:'x',items:[item],worldGrid};
  const paint=()=>ctx.buildClusterOverlayContentV655(cluster,' selected');
  const before=paint();item.saleDetails.monthlyIncome=700;assert.equal(paint(),before);
  assert.doesNotMatch(before,/sale-yield/);assert.match(before,/selected/);assert.match(before,/>1<\/div>/);
 }
});
test('district and dong keep their counts and selection',()=>{
 for(const regionMode of ['district','dong']){
  const html=ctx.buildClusterOverlayContentV655({key:'x',items:[row(2)],regionMode,regionLabel:'검수지역'},' selected');
  assert.doesNotMatch(html,/sale-yield/);assert.match(html,/매물 <b>1<\/b>/);assert.match(html,/selected/);
 }
});
