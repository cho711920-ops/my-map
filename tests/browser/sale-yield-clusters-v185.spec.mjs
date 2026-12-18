import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const ast=ts.createSourceFile('map.js',await readFile('js/map.js','utf8'),ts.ScriptTarget.Latest,true);
const names=new Set(['getPremiumClusterSizeClassV635','clusterHoldPresentationV333','buildClusterOverlayContentV655','getFieldVisitClusterClassV684','holdClusterIconV333']);
const runtime=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.has(n.name?.text)).map(n=>n.getText(ast)).join('\n');
test.beforeEach(async({page,context,isMobile})=>{
 await context.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
 if(isMobile)await page.setViewportSize({width:930,height:530});
 await page.addScriptTag({content:runtime});
 await page.evaluate(()=>{document.documentElement.classList.add('js-map-design-v1');window.isAdministrativeClusterSelectedV1=()=>false;window.isDone=i=>i.state==='계약완료';document.getElementById('fixtureControls').remove();window.v185Row=rate=>({propertyId:'Y-'+rate,tradeType:'sale',saleCategory:'building',salePrice:12000,saleDetails:{scope:'whole_building',totalDeposit:0,monthlyIncome:rate*10}});});
});
test('building markers share the lease palette at each zoom and no yield legend covers the map',async({page})=>{
 const palettes=await page.evaluate(()=>['lease','building_sale','land_sale'].map(mode=>{
  JSListingTradeV1.setMode(mode);
  const map=document.getElementById('map'),result=[];
  for(const zoom of ['address','grid','district','dong'])for(const selected of [false,true]){
   for(const state of ['미확인','확인','보류','계약완료'])for(const rate of [0,2,4,6,8,10,null]){
    const item={...v185Row(rate||0),state};if(rate===null)delete item.saleDetails.monthlyIncome;
    const cluster={key:'sale',items:[item],worldGrid:zoom==='grid',regionMode:['district','dong'].includes(zoom)?zoom:null,regionLabel:'검수동'};
    const host=document.createElement('div');
    const status=state==='계약완료'?' done':getFieldVisitClusterClassV684(cluster,false);
    host.innerHTML=buildClusterOverlayContentV655(cluster,status+(selected?' selected admin-region-selected-v1':''));map.append(host);
    const marker=host.firstElementChild,css=getComputedStyle(marker);
    result.push({state,rate,zoom,selected,band:marker.dataset.saleYieldBandV185,color:css.backgroundColor,count:marker.textContent});host.remove();
   }
  }
  return result;
 }));
 const [lease,building]=palettes;
 expect(building).toEqual(lease);
 for(const row of palettes.flat()){
  expect(row.band).toBeUndefined();expect(row.count).toContain('1');
  if(['district','dong'].includes(row.zoom)&&!row.selected)expect(row.color).toBe('rgb(255, 255, 255)');
 }
 const address=building.filter(r=>!r.selected&&r.zoom==='address'&&r.state!=='계약완료');
 expect(new Set(address.map(r=>r.color)).size).toBe(3);
 expect(address.find(r=>r.state==='보류').color).toContain('251, 146, 60');
 await expect(page.locator('#saleYieldLegendV185')).toHaveCount(0);
});
test('yield changes affect the card only and do not trigger extra reads',async({page})=>{
 const result=await page.evaluate(()=>{
  JSListingTradeV1.setMode('building_sale');const item=v185Row(2),unknown=v185Row(0);delete unknown.saleDetails.monthlyIncome;
  const cluster={key:'v185-current',items:[item,unknown]},before=JSON.stringify(cluster),fetchBefore=window.fetch;
  let reads=0;window.fetch=function(){reads++;throw new Error('Marker must not fetch');};
  try{
   const paint=()=>buildClusterOverlayContentV655(cluster,' selected');
   const first=paint(),intact=before===JSON.stringify(cluster),rate=JSListingTradeV1.saleHeadlineHtml(item);
   item.saleDetails.monthlyIncome=80;
   return {intact,first,rate,next:JSListingTradeV1.saleHeadlineHtml(item),html:paint(),reads};
  }finally{window.fetch=fetchBefore;}
 });
 expect(result.intact).toBe(true);expect(result.html).toBe(result.first);
 expect(result.rate).toContain('2.00%');expect(result.next).toContain('8.00%');
 expect(result.html).not.toMatch(/heldCount|held-count|<small|sale-yield/);expect(result.html).toContain('>2</div>');expect(result.reads).toBe(0);
});
