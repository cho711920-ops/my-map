import {test,expect} from '@playwright/test';
test.beforeEach(async({page,context})=>{
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
});
async function mode(page,isMobile,value){
  await page.locator(isMobile?'#jsMobileTradeModeV1':'#listingTradeModeSelectV1').selectOption(value);
  if(isMobile)await page.locator('[data-mobile-view="list"]').click();
}

test('v219 sale markets keep separate decoded cards without layout or list-unit controls',async({page,isMobile},info)=>{
  const photo='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect fill="#b7d6e8" width="180" height="180"/></svg>');
  await page.evaluate(photo=>{
    const groups={};allItems.filter(item=>item.tradeType==='sale').forEach(item=>{
      item.images=[photo];item.photoCount=1;groups[item.propertyId]=JSUnifiedListingsV8.allOriginals(item.propertyId).map(original=>({...original,images:[photo],photoCount:1}));
    });JSUnifiedListingsV8.attach(allItems,{ok:true,groups});applyFilter();
  },photo);
  const before=await page.evaluate(()=>JSON.stringify(allItems));let writes=0;
  await page.evaluate(()=>{
    const legacy=document.createElement('div');legacy.id='saleListLayoutV8';legacy.innerHTML='<button data-sale-layout="table">표로 보기</button><button data-sale-unit="m2">㎡</button>';
    document.getElementById('list').before(legacy);JSSaleReviewEnhancementsV8.syncLayout();
  });
  await expect(page.locator('#saleListLayoutV8')).toHaveCount(0);
  page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/api/'))writes++;});
  await expect(page.locator('#listingTradeModeSelectV1')).toHaveValue('lease');
  for(const [market,label,id] of [['building_sale','건물매매','FIXTURE-BUILDING'],['land_sale','토지매매','FIXTURE-LAND']]){
    await mode(page,isMobile,market);
    await expect(page.locator('#listingTradeModeSelectV1')).toHaveValue(market);
    expect(await page.evaluate(()=>getActiveFilterChipsV844().find(chip=>chip.key==='tradeMode')?.label)).toBe(label);
    await expect(page.locator('#list .item')).toHaveCount(1);await expect(page.locator('#list .item')).toHaveAttribute('data-property-id',id);
    await expect(page.locator('[data-sale-layout],#saleTableHeadV10,#list .sale-table-row-v10')).toHaveCount(0);
    await page.evaluate(()=>JSSaleReviewV10.chooseLayout('table'));
    await expect(page.locator('html')).not.toHaveAttribute('data-sale-table-v10');
    const card=page.locator('#list .item');await card.locator('.action-select-check').check();
    await expect(page.locator('#sidebar #saleListLayoutV8,#sidebar [data-sale-unit]')).toHaveCount(0);
    await expect(card.locator('.action-select-check')).toBeChecked();
    await expect.poll(()=>card.locator('img').first().evaluate(img=>img.complete&&img.naturalWidth>0),{timeout:500}).toBe(true);
    await page.screenshot({path:info.outputPath(market+'-card-only-v219.png')});
  }
  await mode(page,isMobile,'lease');await expect(page.locator('#saleListLayoutV8')).toBeHidden();
  expect(await page.evaluate(()=>JSON.stringify(allItems))).toBe(before);expect(writes).toBe(0);
});
async function seed(page,market){
  await page.evaluate(market=>{
    const base=window.allItems.find(i=>i.propertyId===(market==='land_sale'?'FIXTURE-LAND':'FIXTURE-BUILDING'));
    const specs=[['A',50000,330.5785,661.157,200],['B',60000,661.157,330.5785,100],['C',40000,165.28925,1322.314,0],['D',null,null,null,null]];
    const items=specs.map(([key,price,area,gross,income])=>({...base,key:'sale-v5-'+key,propertyId:'SALE-V5-'+key,name:'검수 매물 '+key,source:'직접등록',salePrice:price,
      saleDetails:{landAreaM2:area,grossAreaM2:gross,totalDeposit:0,monthlyIncome:income,landUse:'대',zoning:'일반주거지역',roadAccess:'중로한면',parcelShape:'장방형',buildingUse:'근린생활시설'}}));
    window.allItems=window.allItems.filter(i=>i.tradeType!=='sale').concat(items);
    window.JSUnifiedListingsV8.attach(window.allItems,{ok:true,groups:Object.fromEntries(items.map(i=>[i.propertyId,[{...i,originalId:i.propertyId+'-ORIGINAL',saleSummary:i.saleDetails,photoCount:0,images:[]}]]))});
    document.getElementById('fixtureControls').hidden=true;
    window.saleBusinessBeforeV5=JSON.stringify(window.allItems);
  },market);
}
const ids=page=>page.locator('#list .item').evaluateAll(cards=>cards.map(card=>card.dataset.propertyId));
test('building sorting is market-specific, missing-last, and preserves lease sort options',async({page,isMobile},info)=>{
  const leaseMenu=await page.locator('#sortDropdownMenu').innerHTML();
  await seed(page,'building_sale');await mode(page,isMobile,'building_sale');
  await expect(page.locator('#sortDropdownMenu')).toContainText('단순 수익률 높은순');
  await expect(page.locator('#sortDropdownMenu')).not.toContainText('토지 평당가');
  for(const [key,expected] of [['salePriceLow',['C','A','B','D']],['salePriceHigh',['B','A','C','D']],['saleLandHigh',['B','A','C','D']],['saleGrossHigh',['C','A','B','D']],['saleYieldHigh',['A','B','C','D']],['saleIncomeHigh',['A','B','C','D']]]){
    await page.evaluate(key=>window.selectSortOption(key),key);
    expect(await ids(page)).toEqual(expected.map(k=>'SALE-V5-'+k));
  }
  const card=page.locator('#list [data-property-id="SALE-V5-A"]');
  await expect(card).toHaveClass(/listing-building-card-v5/);
  await expect(card.locator('[data-sale-metric-v16="대지면적"] small')).toHaveText('500만원/평');
  await expect(card.locator('[data-sale-metric-v16="연면적"] small')).toHaveText('250만원/평');
  await expect(card.locator('.item-memo-toggle')).toBeVisible();
  expect(await card.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({path:info.outputPath('building-cards-v5.png')});
  expect(await page.evaluate(()=>JSON.stringify(window.allItems)===window.saleBusinessBeforeV5)).toBe(true);
  await mode(page,isMobile,'lease');
  expect(await page.locator('#sortDropdownMenu').innerHTML()).toBe(leaseMenu);
  await expect(page.locator('#list .listing-building-card-v5')).toHaveCount(0);
});
test('land price-per-area sorting uses advertised area and no building-only choices',async({page,isMobile})=>{
  await seed(page,'land_sale');await mode(page,isMobile,'land_sale');
  await expect(page.locator('#sortDropdownMenu')).toContainText('토지 평당가 낮은순');
  await expect(page.locator('#sortDropdownMenu')).not.toContainText(/수익률|연면적|임대수입/);
  for(const [key,expected] of [['saleUnitLow',['B','A','C','D']],['saleUnitHigh',['C','A','B','D']],['saleLandLow',['C','A','B','D']]]){
    await page.evaluate(key=>window.selectSortOption(key),key);expect(await ids(page)).toEqual(expected.map(k=>'SALE-V5-'+k));
  }
});
for(const market of ['building_sale','land_sale'])test(market+' comparison tray opens a difference-focused comparison and clears on market switch',async({page,isMobile},info)=>{
  await seed(page,market);await mode(page,isMobile,market);
  const card=id=>page.locator('#list [data-property-id="SALE-V5-'+id+'"]');
  await card('A').locator('.action-select-check').check();
  const tray=page.locator('#saleComparisonTrayV5');await expect(tray).toBeVisible();
  await expect(tray.locator('[data-sale-compare]')).toBeDisabled();
  await card('B').locator('.action-select-check').check();
  await expect(tray).toContainText('검수 매물 A');await expect(tray).toContainText('6억원');
  await expect(tray.locator('[data-sale-compare]')).toBeEnabled();
  await page.screenshot({path:info.outputPath(market+'-tray-v5.png')});
  await tray.locator('[data-sale-compare]').click();
  const dialog=page.locator('.sale-comparison-dialog-v2');
  await expect(dialog.locator('.sale-compare-different-v5')).not.toHaveCount(0);
  const common=dialog.locator('[data-compare-same]').first();await expect(common).toBeVisible();
  await dialog.locator('[data-compare-differences]').check();await expect(common).toBeHidden();
  await expect(dialog.locator('.sale-compare-different-v5').first()).toBeVisible();
  await page.screenshot({path:info.outputPath(market+'-comparison-v5.png')});
  await dialog.locator('[data-compare-differences]').uncheck();await expect(common).toBeVisible();
  await dialog.locator('[data-sale-close]').click();
  await tray.locator('[data-sale-remove]').first().click();await expect(tray).toContainText('비교 후보 1개');
  await mode(page,isMobile,'lease');await expect(tray).toBeHidden();
  await expect(page.locator('html')).not.toHaveAttribute('data-sale-comparison-open-v5');
});
test('sort menu choices are reachable by the actual PC/phone controls',async({page,isMobile})=>{
  await seed(page,'land_sale');await mode(page,isMobile,'land_sale');
  await page.locator('#sortDropdownBtn').click();
  await page.getByText('토지 평당가 낮은순',{exact:true}).filter({visible:true}).click();
  await expect(page.locator('#sortFilter')).toHaveValue('saleUnitLow');
  expect((await ids(page))[0]).toBe('SALE-V5-B');
});
test('building income choice is reachable at the bottom of the sort menu',async({page,isMobile})=>{
  await seed(page,'building_sale');await mode(page,isMobile,'building_sale');
  await page.locator('#sortDropdownBtn').click();
  await page.getByText('월 임대수입 높은순',{exact:true}).filter({visible:true}).click();
  await expect(page.locator('#sortFilter')).toHaveValue('saleIncomeHigh');
  expect(await ids(page)).toEqual(['SALE-V5-A','SALE-V5-B','SALE-V5-C','SALE-V5-D']);
});
test('narrow phone sale cards and four-candidate tray stay within the viewport',async({page,isMobile})=>{
  test.skip(!isMobile,'phone width boundary');await page.setViewportSize({width:320,height:740});
  await seed(page,'building_sale');await mode(page,true,'building_sale');
  for(const id of ['A','B','C','D'])await page.locator('#list [data-property-id="SALE-V5-'+id+'"] .action-select-check').check();
  const tray=page.locator('#saleComparisonTrayV5'),rect=await tray.boundingBox();
  expect(rect.x).toBeGreaterThanOrEqual(0);expect(rect.x+rect.width).toBeLessThanOrEqual(321);
  await expect(tray.locator('[data-sale-compare]')).toBeEnabled();
  expect(await page.locator('#list .item').evaluateAll(items=>items.every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
  await tray.locator('[data-sale-clear]').click();await expect(tray).toBeHidden();
});
test('comparison uses the filtered original shown in the list instead of another master price',async({page,isMobile},info)=>{
  await seed(page,'building_sale');await mode(page,isMobile,'building_sale');
  for(const id of ['A','B'])await page.locator('#list [data-property-id="SALE-V5-'+id+'"] .action-select-check').check();
  await page.evaluate(()=>{
    const position=visibleListItems.findIndex(i=>i.propertyId==='SALE-V5-A');
    visibleListItems[position]={...visibleListItems[position],salePrice:43210,source:'선택된 원본',saleDetails:{landAreaM2:330.5785,totalDeposit:0,monthlyIncome:321}};
    JSSaleWorkbenchV1.syncComparisonTray();
  });
  const tray=page.locator('#saleComparisonTrayV5');await expect(tray).toContainText('4억3,210만원');
  await tray.locator('[data-sale-compare]').click();
  const dialog=page.locator('.sale-comparison-dialog-v2');
  await expect(dialog).toContainText('4억3,210만원');await expect(dialog).toContainText('321만원');
  expect(await dialog.locator('.sale-compare-differences-control-v5').evaluate(e=>getComputedStyle(e).display)).toBe('flex');
  await page.screenshot({path:info.outputPath('sale-original-comparison-v5.png')});
  expect(await page.evaluate(()=>JSON.stringify(allItems)===window.saleBusinessBeforeV5)).toBe(true);
});

test('land comparison fills exact official parcels on demand, caps concurrency and preserves ads on partial failure',async({page,isMobile},info)=>{
  await seed(page,'land_sale');await mode(page,isMobile,'land_sale');
  const records=await page.evaluate(()=>allItems.filter(i=>i.tradeType==='sale'));
  let reads=0,inFlight=0,peak=0,writes=0;
  page.on('request',r=>{if(r.method()==='POST')writes++;});
  await page.evaluate(()=>{
    const old=JSParcelExternalLinksV1.resolve;
    JSParcelExternalLinksV1.resolve=async address=>({address,pnu:'3020010100100040004',links:{eum:'https://example.invalid'}});
    window.__originalParcelResolverV46=old;
  });
  await page.route('**/api/data?*',async route=>{
    const u=new URL(route.request().url()),action=u.searchParams.get('action');
    if(action==='unifiedListingDetail'){
      const item=records.find(i=>i.propertyId===u.searchParams.get('propertyId'));
      return route.fulfill({json:{ok:true,originals:[{...item,originalId:item.propertyId+'-ORIGINAL',buildingName:item.name}]}});
    }
    if(action!=='saleParcelFacts')return route.fallback();
    reads++;inFlight++;peak=Math.max(peak,inFlight);await new Promise(resolve=>setTimeout(resolve,40));inFlight--;
    return route.fulfill({json:{ok:true,pnu:u.searchParams.get('pnu'),address:records[0].address,areaM2:400,landUse:'대',complete:true,fetchedAt:new Date().toISOString(),price:{available:true,wonPerM2:1230000,baseYear:2026,baseMonth:1},regulations:[{items:[{label:'제2종일반주거지역'},{label:'지구단위계획구역'}]}]}});
  });
  for(const id of ['A','B','C','D'])await page.locator('#list [data-property-id="SALE-V5-'+id+'"] .action-select-check').check();
  await page.locator('#saleComparisonTrayV5 [data-sale-compare]').click();
  const dialog=page.locator('.sale-land-comparison-v46');
  await expect(dialog).not.toContainText('출처');await expect(dialog.locator('[data-land-compare-label="도로접면 · 광고"]')).toBeVisible();
  expect(reads).toBe(0);await dialog.locator('[data-land-compare-load]').click();
  await expect(dialog.locator('[data-land-compare-status]')).toContainText('반영 완료');
  await expect(dialog.locator('[data-land-compare-label="공부면적"]')).toContainText('400㎡');
  await expect(dialog.locator('[data-land-compare-label="개별공시지가"]')).toContainText('1,230,000원/㎡');
  await expect(dialog.locator('[data-land-compare-label="공시지가 기준"]')).toContainText('2026.01');
  expect(peak).toBeLessThanOrEqual(2);expect(reads).toBeGreaterThan(0);
  expect(await page.evaluate(()=>JSON.stringify(allItems)===saleBusinessBeforeV5)).toBe(true);expect(writes).toBe(0);
  await page.screenshot({path:info.outputPath('land-comparison-filled-v46.png'),animations:'disabled'});
  if(process.env.JS_V46_PRINT_QA==='1'&&!isMobile)await page.pdf({path:'outputs/land-comparison-v46-print.pdf',preferCSSPageSize:true,printBackground:true});
  await page.evaluate(()=>{let calls=0;const load=JSSalePublicReviewV6.landForComparison;JSSalePublicReviewV6.landForComparison=async item=>{if(++calls===4)throw Error('검수용 지번 불일치');return load(item);};});
  await dialog.locator('[data-land-compare-load]').click();
  await expect(dialog.locator('[data-land-compare-status]')).toContainText('1개 조회 실패');
  await expect(dialog.locator('[data-land-compare-label="자료 확인"]')).toContainText('조회 실패');
  expect(await page.evaluate(()=>JSON.stringify(allItems)===saleBusinessBeforeV5)).toBe(true);expect(writes).toBe(0);
});

test('building comparison automatically reads the selected ads, keeps missing income distinct and prints four columns',async({page,isMobile},info)=>{
  await seed(page,'building_sale');await mode(page,isMobile,'building_sale');
  const records=await page.evaluate(()=>allItems.filter(i=>i.tradeType==='sale'));
  let active=0,peak=0,writes=0;
  page.on('request',request=>{if(request.method()==='POST')writes++;});
  await page.route('**/api/data?*',async route=>{
    const u=new URL(route.request().url());if(u.searchParams.get('action')!=='unifiedListingDetail')return route.fallback();
    const item=records.find(i=>i.propertyId===u.searchParams.get('propertyId'));if(!item)return route.fallback();
    active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,60));active--;
    if(item.propertyId==='SALE-V5-D')return route.fulfill({status:503,json:{ok:false,message:'검수용 상세 조회 실패'}});
    const details={...item.saleDetails,saleExtent:item.propertyId==='SALE-V5-B'?'unit':'whole_building',saleTargetFloor:'3층',aboveGroundFloors:4,belowGroundFloors:1,approvalDate:'2008-06-25',householdCount:12,roomCount:16,loanAmount:10000,investmentAmount:35000,
      totalDeposit:item.propertyId==='SALE-V5-A'?5000:0,monthlyIncome:item.propertyId==='SALE-V5-A'?320:item.propertyId==='SALE-V5-B'?0:null,monthlyNetIncome:item.propertyId==='SALE-V5-C'?999:null};
    return route.fulfill({json:{ok:true,originals:[{...item,originalId:'DIFFERENT-AD',salePrice:999999,saleDetails:{monthlyIncome:99999}},{...item,originalId:item.propertyId+'-ORIGINAL',buildingName:item.name,saleDetails:details}]}});
  });
  for(const id of ['A','B','C','D'])await page.locator('#list [data-property-id="SALE-V5-'+id+'"] .action-select-check').check();
  await page.locator('#saleComparisonTrayV5 [data-sale-compare]').click();
  const dialog=page.locator('.sale-building-comparison-v47'),row=label=>dialog.locator('[data-building-compare-label="'+label+'"]');
  await expect(dialog.locator('[data-land-compare-status]')).toContainText('1개 상세 확인 실패');
  await expect(row('월 임대수입').locator('td').nth(0)).toHaveText('320만원');
  await expect(row('월 임대수입').locator('td').nth(1)).toHaveText('0만원');
  await expect(row('월 임대수입').locator('td').nth(2)).toHaveText('미확인');
  await expect(row('단순 연 수익률').locator('td').nth(2)).toHaveText('산정 불가');
  await expect(row('대지 기준 단가').locator('td').nth(1)).toHaveText('대상 면적 확인 필요');
  await expect(row('광고 월수익 · 별도').locator('td').nth(2)).toContainText('999만원');
  await expect(row('조건 확인').locator('td').nth(3)).toContainText('목록 기준');
  await expect(dialog).not.toContainText('출처');await expect(dialog).not.toContainText('99999만원');
  expect(peak).toBeLessThanOrEqual(2);expect(writes).toBe(0);expect(await page.evaluate(()=>JSON.stringify(allItems)===saleBusinessBeforeV5)).toBe(true);
  await page.screenshot({path:info.outputPath('building-comparison-filled-v47.png'),animations:'disabled'});
  if(process.env.JS_V47_PRINT_QA==='1'&&!isMobile)await page.pdf({path:'outputs/building-comparison-v47-print.pdf',preferCSSPageSize:true,printBackground:true});
});


test('comparison tray follows map top-center without covering list and keeps compact controls usable',async({page,isMobile},info)=>{
  await seed(page,'building_sale');await mode(page,isMobile,'building_sale');
  for(const id of ['A','B','C','D'])await page.locator('#list [data-property-id="SALE-V5-'+id+'"] .action-select-check').check();
  const tray=page.locator('#saleComparisonTrayV5');
  for(const size of isMobile?[{width:390,height:844},{width:844,height:390}]:[{width:1794,height:866},{width:1280,height:800}]){
    await page.setViewportSize(size);
    await expect.poll(async()=>tray.evaluate(t=>{
      const r=t.getBoundingClientRect(),map=document.getElementById('map').getBoundingClientRect(),list=document.getElementById('list').getBoundingClientRect();
      const inline=t.classList.contains('sale-tray-inline-v187');
      const overlap=Math.max(0,Math.min(r.right,list.right)-Math.max(r.left,list.left))*Math.max(0,Math.min(r.bottom,list.bottom)-Math.max(r.top,list.top));
      return {inside:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight,
        compact:r.height<=(t.classList.contains('sale-tray-narrow-v187')?103:66),noListOverlap:overlap<=1,
        placed:inline?r.bottom<=list.top+1:Math.abs((r.left+r.right-map.left-map.right)/2)<2&&Math.abs(r.top-map.top-10)<2};
    })).toEqual({inside:true,compact:true,noListOverlap:true,placed:true});
    await expect(tray.locator('[data-sale-compare]')).toBeEnabled();
    await page.screenshot({path:info.outputPath('map-top-tray-'+size.width+'.png')});
  }
  if(isMobile){
    await page.setViewportSize({width:390,height:844});await page.locator('[data-mobile-view="map"]').click();
    await expect.poll(async()=>tray.evaluate(t=>{
      const r=t.getBoundingClientRect(),m=document.getElementById('map').getBoundingClientRect(),badge=document.getElementById('mapListingCountV825').getBoundingClientRect();
      return !t.classList.contains('sale-tray-inline-v187')&&Math.abs((r.left+r.right-m.left-m.right)/2)<2&&r.top>=badge.bottom+7&&r.right<=innerWidth&&r.height<=103;
    })).toBe(true);
    await page.screenshot({path:info.outputPath('map-top-tray-phone-map.png')});
    await page.locator('[data-mobile-view="list"]').click();await expect(tray).toHaveClass(/sale-tray-inline-v187/);
  }
  await tray.locator('[data-sale-remove]').first().click();await expect(tray).toContainText('비교 후보 3개');
  await tray.locator('[data-sale-compare]').click();await expect(page.locator('.sale-comparison-dialog-v2')).toBeVisible();
  await page.locator('.sale-comparison-dialog-v2 [data-sale-close]').click();
  await tray.locator('[data-sale-clear]').click();await expect(tray).toBeHidden();
  expect(await page.evaluate(()=>JSON.stringify(allItems)===saleBusinessBeforeV5)).toBe(true);
});

for(const [market,id] of [['building_sale','FIXTURE-BUILDING'],['land_sale','FIXTURE-LAND']]){
  test(market+' keeps seven live controls on a single row, preserves the selected id and explains the headline',async({page,isMobile},info)=>{
    const writes=[];
    await page.route('**/api/data',async route=>{
      if(route.request().method()!=='POST')return route.fallback();
      const body=route.request().postDataJSON();
      if(body.action!=='updateProperty')return route.fallback();
      writes.push(body);
      return route.fulfill({json:{ok:true,persisted:true,queued:false,propertyId:body.key.propertyId,
        updated:{...body.updated,holdReason:body.holdReason,holdNote:body.holdNote,holdNotePresent:!!body.holdNote}}});
    });
    await mode(page,isMobile,market);
    const card=page.locator('#list .item[data-property-id="'+id+'"]');
    const actions=card.locator('.item-action-row button');
    await expect(actions).toHaveCount(7);
    const controls=['lease-state-button-v283','item-contact-button-v654','item-roadview-btn','item-source-link-btn','item-edit-btn-v630','attachment-entry-v181','item-memo-toggle'];
    for(const [i,cls] of controls.entries()){
      await expect(actions.nth(i)).toHaveClass(new RegExp(cls));
      await expect(actions.nth(i)).toBeVisible();
    }
    for(const width of isMobile?[320,360,390]:[1280,1794]){
      await page.setViewportSize({width,height:844});
      expect(await actions.evaluateAll(buttons=>{
        const rects=buttons.map(b=>b.getBoundingClientRect()),card=buttons[0].closest('.item').getBoundingClientRect();
        return rects.every((r,i)=>r.left>=card.left&&r.right<=card.right+1&&r.width>=30&&r.height>=32&&Math.abs(r.y-rects[0].y)<1&&(!i||r.x>=rects[i-1].right));
      }),String(width)).toBe(true);
    }
    await expect(card.locator('.item-nav-btn,.item-building-register-btn,.phone-card-favorite-v2,.item-list-add-btn,.sale-card-source-v14')).toHaveCount(0);
    await expect(card.locator('.item-compact-head-v650 .item-address-text + .item-building-name')).toBeVisible();
    const faces=await actions.evaluateAll(buttons=>buttons.map(b=>[b.offsetWidth,getComputedStyle(b).borderRadius]));
    expect(faces.map(face=>face[1])).toEqual(Array(7).fill('15px'));
    if(!isMobile){
      expect(faces[0][0]).toBeLessThan(faces[1][0]);
      expect(faces[3][0]).toBeGreaterThan(faces[1][0]);
    }
    await card.screenshot({path:info.outputPath(market+'-photo-card.png')});
    await card.locator('.sale-headline-v356').click();
    const dialog=page.locator('.lease-popup-v283');
    await expect(dialog).toContainText(market==='building_sale'?/수익률/:/평당가/);
    await dialog.getByRole('button',{name:'닫기'}).click();
    await card.locator('.action-select-check').check();
    await expect(card.locator('.action-select-check')).toBeChecked();
    await actions.first().click();
    await dialog.getByRole('button',{name:'보류',exact:true}).click();
    await dialog.getByRole('button',{name:'기타',exact:true}).click();
    await dialog.getByRole('textbox').fill('현장 재확인');
    await dialog.getByRole('button',{name:'저장',exact:true}).click();
    await expect(actions.first()).toHaveText('보류');
    // As in lease mode, only a successfully saved target leaves the work selection.
    await expect(card.locator('.action-select-check')).not.toBeChecked();
    await expect.poll(()=>writes.length).toBe(1);
    expect(writes[0]).toMatchObject({key:{propertyId:id},updated:{state:'보류'},holdReason:'other',holdNote:'현장 재확인'});
    await expect(dialog).toHaveCount(0);
    await actions.last().click();
    await expect(card.locator('.item-memo-panel')).toBeVisible();
  });
}
