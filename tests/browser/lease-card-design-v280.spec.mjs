import {test,expect} from '@playwright/test';

test('lease action row preserves contacts, exact selection, memo and original nodes',async({page,context,isMobile},info)=>{
  const writes=[],errors=[];
  page.on('request',request=>{if(request.method()!=='GET')writes.push(request.url());});
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
  if(isMobile){
    const session=await context.newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride',{width:930,height:530,screenWidth:1100,screenHeight:720,mobile:true,deviceScaleFactor:1,screenOrientation:{type:'landscapePrimary',angle:90}});
    await expect(page.locator('html')).toHaveClass(/js-landscape-desktop-fit-v1/);
  }
  await page.evaluate(()=>{
    document.getElementById('fixtureControls')?.remove();JSMapListPanelV1.open();
    allItems.find(item=>item.propertyId==='FIXTURE-LEASE-1').memo='임대인 01011112222';
    showList(allItems.filter(item=>item.tradeType==='lease'));
  });
  const before=await page.evaluate(()=>JSON.stringify(allItems));
  const first=page.locator('#list .item[data-property-id="FIXTURE-LEASE-1"]');
  const second=page.locator('#list .item[data-property-id="FIXTURE-LEASE-2"]');
  await expect(first).toHaveClass(/lease-card-v280/);
  await expect(first.locator('.item-contact-button-v654')).toHaveClass(/has-contacts/);
  await expect(second.locator('.item-contact-button-v654')).toHaveClass(/no-contacts/);
  expect(await first.locator('.item-contact-button-v654').evaluate(e=>getComputedStyle(e).backgroundColor)).toBe('rgb(16, 185, 129)');
  expect(await second.locator('.item-contact-button-v654').evaluate(e=>getComputedStyle(e).backgroundColor)).toBe('rgb(229, 231, 235)');
  const stable=await first.evaluate(card=>{
    const image=card.querySelector('.unified-thumb-v8'),fields=['.item-address-text','.item-room-badge','.price-main','.price-area','.price-fee','.price-premium'];
    const nodes=fields.map(s=>card.querySelector(s));
    const target=card.querySelector('.item-edit-btn-v630').getAttribute('onclick');
    JSDesignReviewV261.list(document.getElementById('list'));JSDesignReviewV261.list(document.getElementById('list'));
    return {same:image===card.querySelector('.unified-thumb-v8')&&fields.every((s,i)=>nodes[i]===card.querySelector(s)),target,sameTarget:target===card.querySelector('.item-edit-btn-v630').getAttribute('onclick'),facts:[...card.querySelector('.lease-facts-v280').querySelectorAll('.price-area,.price-fee,.price-premium')].map(e=>e.className)};
  });
  expect(stable.same).toBe(true);expect(stable.sameTarget).toBe(true);expect(stable.target).toContain('FIXTURE-LEASE-1');
  expect(stable.facts).toEqual(['price-area','price-fee','price-premium']);
  await expect(first.locator('.lease-address-line-v283 > .item-address-room-v650 .item-room-badge')).toHaveText('1층');
  await expect(first.locator('.item-building-year-head-v652')).toBeVisible();
  const geometry=await first.evaluate(card=>{
    const bounds=card.getBoundingClientRect(),main=card.querySelector('.price-main'),thumb=card.querySelector('.unified-thumb-v8').getBoundingClientRect();
    const actions=card.querySelector('.item-action-row');
    const buttons=[...actions.querySelectorAll('.item-action-left>button,.item-memo-toggle')].filter(e=>e.getBoundingClientRect().width>0).map(e=>{
      const r=e.getBoundingClientRect(),style=getComputedStyle(e);
      return {label:e.textContent,width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom,
        font:parseFloat(style.fontSize),inside:r.left>=bounds.left&&r.right<=bounds.right+1&&r.bottom<=bounds.bottom+1,
        clip:style.backgroundClip,insets:[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth],
        borderColor:style.borderTopColor,radius:style.borderTopLeftRadius,fill:style.backgroundColor,shadow:style.boxShadow,divider:getComputedStyle(e,'::before').content};
    });
    return {height:bounds.height,actions:actions.getBoundingClientRect().toJSON(),rowShadow:getComputedStyle(actions).boxShadow,
      photo:{left:thumb.left,width:thumb.width,height:thumb.height,bottom:thumb.bottom},
      price:parseFloat(getComputedStyle(main).fontSize),
      fees:[...card.querySelectorAll('.price-fee,.price-premium')].map(e=>parseFloat(getComputedStyle(e).fontSize)),buttons};
  });
  expect(geometry.height).toBeGreaterThanOrEqual(136);expect(geometry.photo.width).toBeGreaterThanOrEqual(104);expect(geometry.photo.height).toBeGreaterThanOrEqual(108);
  expect(geometry.price).toBeGreaterThanOrEqual(26);expect(geometry.fees.every(size=>size>=14)).toBe(true);
  expect(geometry.buttons.length).toBe(6);
  expect(geometry.height).toBeLessThanOrEqual(180);
  expect(geometry.actions.left).toBeCloseTo(geometry.photo.left,0);
  expect(geometry.actions.top).toBeGreaterThan(geometry.photo.bottom);
  const slot=(geometry.actions.width-10)/6,status=Math.min(slot,Math.max(isMobile?44:38,slot/2));
  const expectedWidths=[status,slot,slot,2*slot-status,slot,slot];
  for(const [i,button] of geometry.buttons.entries()){
    expect(button.width,button.label).toBeCloseTo(expectedWidths[i],1);
    expect(button.height,button.label).toBe(isMobile?44:38);
    expect(button.font,button.label).toBeGreaterThanOrEqual(12);
    expect(button.inside,button.label).toBe(true);
    expect(button.clip,button.label).toBe('padding-box');
    expect(button.insets,button.label).toEqual(['2px','2px','2px','2px']);
    expect(button.borderColor,button.label).toBe('rgba(0, 0, 0, 0)');
    expect(button.shadow,button.label).toBe('none');
    expect(button.radius,button.label).toBe('15px');
  }
  expect(geometry.buttons.map(b=>b.label.trim())).toEqual(['미확인','연락처','로드뷰','링크','수정','메모 ▼']);
  expect(geometry.rowShadow).toBe('none');
  expect(geometry.buttons.map(b=>b.divider)).toEqual(Array(6).fill('none'));
  expect(geometry.buttons.slice(2).map(b=>b.fill)).toEqual(Array(4).fill('rgb(234, 240, 246)'));
  for(const [i,button] of geometry.buttons.slice(1).entries()){
    expect(button.top).toBeCloseTo(geometry.buttons[0].top,0);
    expect(button.left-geometry.buttons[i].right).toBeCloseTo(2,1);
  }
  // Exercise the actual inline handlers at both edges of Roadview, where a
  // narrow neighboring Navigation target caused the reported wrong action.
  await expect(first.locator('.item-nav-btn,.item-list-add-btn,.item-building-register-btn,.lease-more-button-v283')).toHaveCount(0);
  await page.evaluate(()=>{
    const names={nav:'openKakaoNavigation',road:'openKakaoRoadview',register:'openBuildingRegisterV640'};
    const originals=Object.values(names).map(name=>[name,window[name]]);
    window.leaseActionCalls=[];
    for(const [action,name] of Object.entries(names))window[name]=key=>{
      const pressing=[...document.querySelectorAll('#list .lease-action-pressed-v283')].map(button=>({
        propertyId:button.closest('.item').dataset.propertyId,label:button.textContent.trim(),
        filter:getComputedStyle(button).filter,top:getComputedStyle(button).borderTopWidth
      }));
      leaseActionCalls.push({action,key,pressing});
    };
    window.restoreLeaseActions=()=>{for(const [name,handler] of originals)window[name]=handler;};
  });
  try{
    const road=await first.locator('.item-roadview-btn').boundingBox();
    for(const point of [{x:road.x+1,y:road.y+road.height/2},{x:road.x+road.width-1,y:road.y+road.height/2}]){
      if(isMobile)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);
    }
    expect(await page.evaluate(()=>leaseActionCalls.map(call=>call.pressing))).toEqual(
      Array.from({length:2},()=>[{propertyId:'FIXTURE-LEASE-1',label:'로드뷰',filter:'brightness(0.88)',top:'3px'}]));
    await expect(page.locator('#list .lease-action-pressed-v283')).toHaveCount(0);
    await page.evaluate(()=>JSUnifiedListingsV8.open('FIXTURE-LEASE-1'));
    const detail=page.locator('#unifiedDetailDrawerV8.open');
    const shortcuts=detail.locator('.unified-detail-utility-actions-v8');
    await expect(shortcuts.getByRole('button')).toHaveText(['내비','로드뷰','대장','수정']);
    for(const name of ['내비','로드뷰','대장'])await shortcuts.getByRole('button',{name,exact:true}).click();
    expect(await page.evaluate(()=>leaseActionCalls.map(({action,key})=>({action,key}))))
      .toEqual(['road','road','nav','road','register'].map(action=>({action,key:'fixture-lease-1'})));
    expect(await page.evaluate(()=>leaseActionCalls.slice(2).every(call=>!call.pressing.length))).toBe(true);
    await shortcuts.getByRole('button',{name:'수정',exact:true}).click();
    const editor=page.locator('#propertyEditModalV630.open');
    await expect(editor).toBeVisible();
    await editor.getByRole('button',{name:'취소',exact:true}).click();
    await page.evaluate(()=>JSUnifiedListingsV8.close());
  }finally{await page.evaluate(()=>window.restoreLeaseActions());}
  await first.locator('.action-select-check').check();await expect(second.locator('.action-select-check')).not.toBeChecked();
  await first.locator('.item-memo-toggle').click();await expect(first).toHaveClass(/memo-open/);await expect(page.locator('#unifiedDetailDrawerV8')).not.toBeVisible();
  await first.locator('.item-memo-toggle').click();await expect(first).not.toHaveClass(/memo-open/);
  await expect(first.locator('.action-select-check')).toBeChecked();
  if(isMobile){
    const session=await context.newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,screenWidth:390,screenHeight:844,mobile:true,deviceScaleFactor:1,screenOrientation:{type:'portraitPrimary',angle:0}});
    await expect(page.locator('html')).toHaveClass(/js-phone-app-v2/);
    await page.locator('[data-mobile-view="list"]').click();
    await expect(page.locator('#list .lease-card-v280')).toHaveCount(0);
    await expect(first.locator('.action-select-check')).toBeChecked();
    await expect(first.locator('.lease-address-line-v283 .item-address-text')).toHaveText('대전 서구 괴정동 1-1');
    const portrait=await first.locator('.item-action-left>button,.item-memo-toggle').evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect().toJSON()));
    expect(portrait).toHaveLength(6);
    expect(portrait.every(button=>button.width>=43.9&&button.height===44&&button.top===portrait[0].top)).toBe(true);
  }
  await page.screenshot({path:info.outputPath('approved-design-7-'+(isMobile?'phone-rotation':'desktop')+'.png')});
  expect(await page.evaluate(()=>JSON.stringify(allItems))).toBe(before);expect(writes).toEqual([]);expect(errors).toEqual([]);
});


test('portrait list tools never cover the first checkbox or hide selection actions',async({page,context,isMobile})=>{
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  // Width alone and a phone device activate different stylesheets.
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
  await page.addScriptTag({url:'/js/map-quick-tools-v657.js'});
  await page.addScriptTag({url:'/js/selected-listing-merge-v99.js'});
  await expect(page.locator('html')).toHaveClass(/js-mobile-app-v1/);
  if(isMobile)await expect(page.locator('html')).toHaveClass(/js-phone-app-v2/);
  else await expect(page.locator('html')).not.toHaveClass(/js-phone-app-v2/);
  await page.evaluate(()=>document.getElementById('fixtureControls')?.remove());
  await page.locator('[data-mobile-view="list"]').click();
  const bar=page.locator('#selectionActionBar');
  for(const mode of ['lease','building_sale','land_sale']){
    await page.locator('#jsMobileTradeModeV1').selectOption(mode);
    await expect(page.locator('html')).toHaveAttribute('data-listing-trade-mode',mode);
    const check=page.locator('#list .action-select-check').first();
    await expect(check).toBeInViewport();
    const controls=page.locator('#listToolbar > :visible');
    const toolbarBottom=()=>controls.evaluateAll(nodes=>Math.max(...nodes.map(el=>el.getBoundingClientRect().bottom)));
    await expect.poll(async()=> (await check.boundingBox()).y - await toolbarBottom()).toBeGreaterThanOrEqual(-1);
    await check.check();
    await expect(bar.locator(':scope > button:visible')).toHaveText(['찜하기','선택인쇄','선택병합','계약완료','일괄']);
    if(isMobile&&mode==='lease'){
      const favorite=page.locator('#list .item').first().locator('.phone-card-favorite-v2');
      await expect(favorite).toBeInViewport({ratio:1});
      expect(await favorite.evaluate(button=>{
        const card=button.closest('.item').getBoundingClientRect(),rect=button.getBoundingClientRect();
        return rect.left>=card.left&&rect.right<=card.right&&rect.top>=card.top&&rect.bottom<=card.bottom;
      })).toBe(true);
    }
    await expect(bar).toBeInViewport({ratio:1});
    const box=await bar.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual((await toolbarBottom())-1);
    expect((await check.boundingBox()).y).toBeGreaterThanOrEqual(box.y+box.height-1);
    await bar.getByRole('button',{name:'일괄',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'선택 매물 일괄 처리'})).toBeVisible();
    await page.keyboard.press('Escape');
    await check.uncheck();
    await expect(bar).toBeHidden();
  }
});

test('all three selection toolbars expose print before pale-red merge and share bulk states',async({page,context,isMobile})=>{
 await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
 await page.addScriptTag({url:'/js/map-quick-tools-v657.js'});await page.addScriptTag({url:'/js/selected-listing-merge-v99.js'});
 if(isMobile)await page.locator('[data-mobile-view="list"]').click();
 for(const mode of ['lease','building_sale','land_sale','lease']){
  await page.evaluate(mode=>{JSListingTradeV1.setMode(mode);JSMapListPanelV1.open();applyFilter();},mode);
  await page.locator('#list .action-select-check').first().check();
  const bar=page.locator('#selectionActionBar');
  await expect(bar.locator(':scope>button:visible')).toHaveText(['찜하기','선택인쇄','선택병합','계약완료','일괄']);
  await expect(page.locator('#selectionMoreV242')).toBeHidden();
  const mergeColor=await page.locator('#mergeSelectedListingsBtnV99').evaluate(el=>getComputedStyle(el).backgroundColor);
  await expect(page.locator('#mergeSelectedListingsBtnV99')).toBeDisabled();
   expect(mergeColor).toBe('rgb(255, 240, 240)');
   const contract=await bar.getByRole('button',{name:'계약완료',exact:true}).boundingBox();
   const bulk=await bar.getByRole('button',{name:'일괄',exact:true}).boundingBox();
   expect(Math.abs(bulk.y-contract.y)).toBeLessThan(1);
   expect(bulk.x-contract.x-contract.width).toBeGreaterThanOrEqual(8);
   await bar.locator('.selection-bulk-btn').click();
   const popup=page.getByRole('dialog',{name:'선택 매물 일괄 처리'});
   await expect(popup.locator('[data-state-v283]')).toHaveText(['보류','임장완료']);
   await page.keyboard.press('Escape');
  if(mode==='lease'){
   const card=page.locator('#list .item').first();
   await expect(card.locator('.item-edit-btn-v630')).toBeVisible();
   await expect(card.locator('.lease-more-button-v283')).toHaveCount(0);
   const check=await card.locator('.action-select-check').boundingBox(),address=await card.locator('.item-address-text').boundingBox();expect(check.x+check.width).toBeLessThanOrEqual(address.x);
   await card.getByRole('button',{name:'임대조건 수정',exact:true}).click();
   await expect(page.locator('#propertyEditModalV630.open')).toBeVisible();await page.locator('#propertyEditModalV630').getByRole('button',{name:'취소',exact:true}).click();
  }else{
   await expect(page.locator('#list .lease-actions-card-v283')).toHaveCount(0);
   await expect(page.locator('#saleComparisonTrayV5 [data-sale-compare]')).toBeVisible();
  }
 }
});


for(const reason of ['현장 재확인',''])test('v283 legacy state popup does not borrow the checked neighbor as its write target '+(reason?'with note':'without note'),async({page,context,isMobile})=>{
 await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 const writes=[];
 await page.route('**/api/data',async route=>{if(route.request().method()!=='POST')return route.fallback();const body=route.request().postDataJSON();if(body.action!=='updateProperty')return route.fallback();writes.push(body);return route.fulfill({json:{ok:true,persisted:true,queued:false,propertyId:body.key.propertyId,updated:{...body.updated,holdReason:body.holdReason,holdNote:body.holdNote,holdNotePresent:!!body.holdNote}}});});
 await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');if(isMobile)await page.locator('[data-mobile-view="list"]').click();
 const before=await page.evaluate(()=>JSON.stringify(allItems.find(i=>i.propertyId==='FIXTURE-LEASE-2')));
 const first=page.locator('#list .item[data-property-id="FIXTURE-LEASE-1"]'),second=page.locator('#list .item[data-property-id="FIXTURE-LEASE-2"]');
 await second.locator('.action-select-check').check();const selected=await page.evaluate(()=>selectedPrintKeys.slice());
 await first.locator('.lease-state-button-v283').click();await page.locator('.lease-popup-v283').getByRole('button',{name:'보류',exact:true}).click();
 await page.locator('.lease-popup-v283').getByRole('button',{name:'기타',exact:true}).click();
 if(reason)await page.locator('.lease-popup-v283').getByRole('textbox',{name:'기타 사유'}).fill(reason);
 await page.locator('.lease-popup-v283').getByRole('button',{name:'저장',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>allItems.find(i=>i.propertyId==='FIXTURE-LEASE-1').state)).toBe('보류');
 await expect(first.locator('.lease-state-button-v283')).toHaveText('보류');
 await expect(first.locator('.lease-state-button-v283')).toHaveCSS('background-color','rgb(255, 219, 170)');
 await expect(second.locator('.lease-state-button-v283')).toHaveCSS('background-color','rgb(255, 246, 228)');
 expect(writes).toHaveLength(1);expect(writes[0].key).toEqual({propertyId:'FIXTURE-LEASE-1'});expect(writes[0].updated).toEqual({state:'보류'});
 expect(writes[0]).toMatchObject({holdReason:'other',holdNote:reason,expectedHoldNote:''});
 expect(await page.evaluate(()=>allItems.find(i=>i.propertyId==='FIXTURE-LEASE-1').holdNotePresent)).toBe(Boolean(reason));
 expect(await page.evaluate(()=>JSON.stringify(allItems.find(i=>i.propertyId==='FIXTURE-LEASE-2')))).toBe(before);
 expect(await page.evaluate(()=>selectedPrintKeys)).toEqual(selected);await expect(second.locator('.action-select-check')).toBeChecked();
});

test('lease address copies on a double click or double tap, with no copy button', async ({page,context,isMobile}) => {
  const writes=[];
  page.on('request',request=>{if(request.method()!=='GET')writes.push(request.url());});
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.addInitScript(()=>{
    window.copyAudit={values:[],reject:false};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(value){
      if(copyAudit.reject)throw Error('Clipboard unavailable');
      copyAudit.values.push(value);
    }}});
    document.execCommand=action=>{
      if(action!=='copy'||document.activeElement?.tagName!=='TEXTAREA')return false;
      copyAudit.values.push(document.activeElement.value);
      return true;
    };
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
  if(isMobile)await page.locator('[data-mobile-view="list"]').click();
  await page.evaluate(()=>{
    document.getElementById('fixtureControls')?.remove();
    const leases=allItems.filter(item=>item.tradeType==='lease');
    leases[0].address='대전광역시 대덕구 비래동 125-21';
    leases[1].address='대전 서구 탄방동 산 7-2';
    showList(leases);
  });
  const first=page.locator('#list .item[data-property-id="FIXTURE-LEASE-1"]');
  const second=page.locator('#list .item[data-property-id="FIXTURE-LEASE-2"]');
  const address=first.locator('.item-address-text');
  const toast=page.locator('#leaseAddressCopyNoticeV283');
  const detail=page.locator('#unifiedDetailDrawerV8');
  async function point(locator){
    return locator.evaluate(element=>{
      const box=element.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
      if(!element.contains(document.elementFromPoint(x,y)))throw Error('Address is covered');
      return {x,y};
    });
  }
  async function twice(locator){
    const {x,y}=await point(locator);
    if(!isMobile){await page.mouse.dblclick(x,y);return;}
    await page.touchscreen.tap(x,y);
    await page.touchscreen.tap(x,y);
  }
  await second.locator('.action-select-check').check();
  await expect(first.getByRole('button',{name:'주소 복사',exact:true})).toHaveCount(0);
  await twice(address);
  await expect(toast).toHaveText('비래동 125-21 복사했습니다.');
  await expect(detail).not.toBeVisible();
  await expect(second.locator('.action-select-check')).toBeChecked();
  await expect(first.locator('.action-select-check')).not.toBeChecked();

  await page.evaluate(()=>{copyAudit.reject=true;});
  await twice(second.locator('.item-address-text'));
  await expect(toast).toHaveText('탄방동 산 7-2 복사했습니다.');
  await expect(detail).not.toBeVisible();
  expect(await page.evaluate(()=>copyAudit.values)).toEqual(['비래동 125-21','탄방동 산 7-2']);
  expect(writes).toEqual([]);

  const {x,y}=await point(address);
  if(isMobile)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
  await expect(detail).toBeVisible();
});
