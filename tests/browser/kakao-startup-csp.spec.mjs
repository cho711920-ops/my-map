import {test, expect} from "@playwright/test";
import {readFile} from "node:fs/promises";

// Run complete production HTML + authentication loader + real Kakao SDK, not
// the normal UI fixture's synthetic map. The registered origin document and
// every app asset/API response are fulfilled locally; no production account,
// listing data, cookies or writes are used. Only public SDK/tile GETs pass.
const sdkHosts=new Set(["dapi.kakao.com","t1.kakaocdn.net","mts.kakaocdn.net","t1.daumcdn.net","t2.daumcdn.net","t3.daumcdn.net","t4.daumcdn.net","mts.daumcdn.net","map.daumcdn.net","map0.daumcdn.net","map1.daumcdn.net","map2.daumcdn.net","map3.daumcdn.net","map4.daumcdn.net"]);
const url="https://js-map.com/__startup-csp-fixture";

test.beforeEach(({isMobile},testInfo)=>{
  test.skip(process.env.JS_MAP_REAL_SDK!=="1","Set JS_MAP_REAL_SDK=1 to verify the current public Kakao SDK against production CSP.");
  test.skip(isMobile || testInfo.project.name!=="desktop","The live SDK contract runs once from desktop.");
});

async function startFullApplication(page,{oldCsp=false,blockLegacy=false}={}) {
  const [index,headerSource]=await Promise.all([
    readFile(new URL("../../index.html",import.meta.url),"utf8"),
    readFile(new URL("../../_headers",import.meta.url),"utf8")
  ]);
  let csp=headerSource.match(/Content-Security-Policy: ([^\r\n]+)/)?.[1];
  expect(csp).toBeTruthy();
  expect(csp).toContain("https://*.kakaocdn.net");
  if(oldCsp)csp=csp.replace(/ https:\/\/\*\.kakaocdn\.net/g,"");
  const csv=[Array.from({length:32},(_,i)=>"field"+i),
    ["검수 가상상가","대전 서구 탄방동 1","1층","상가",2000,90,0,0,25,"","","가상 자료","active","2026-10-06","네이버","FIXTURE-BOOT-1","","",2000,0,"20200101","2026-10-06","ok","2026-10-06","2026-10-06",36.3504,127.3845,0,"lease","","",""]
  ].map(row=>row.join(",")).join("\n");
  const errors=[],forbidden=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.__startupCspViolations=[];
    document.addEventListener("securitypolicyviolation",event=>window.__startupCspViolations.push({directive:event.effectiveDirective,uri:event.blockedURI,source:event.sourceFile,line:event.lineNumber,column:event.columnNumber}));
  });
  await page.route("**/*",async route=>{
    const request=route.request(),target=new URL(request.url());
    const json=body=>route.fulfill({status:200,headers:{"x-js-listings-revision":"fixture-boot-1"},contentType:"application/json",body:JSON.stringify(body)});
    if(blockLegacy&&/(?:^|\.)daumcdn\.net$/.test(target.hostname))return route.abort();
    if(request.method()==="GET" && (sdkHosts.has(target.hostname)||/\.(?:daumcdn|kakaocdn)\.net$/.test(target.hostname)))return route.continue();
    // Do not make an unrelated external font dependency part of map startup.
    if(target.hostname==="cdn.jsdelivr.net")return route.fulfill({status:200,contentType:"text/css",body:""});
    if(target.hostname!=="js-map.com"){forbidden.push(target.hostname+target.pathname);return route.abort();}
    if(target.href===url)return route.fulfill({status:200,headers:{"Content-Security-Policy":csp},contentType:"text/html; charset=utf-8",body:index});
    if(target.pathname==="/api/session")return json({ok:true,email:"startup-fixture@example.invalid",role:"owner"});
    if(target.pathname==="/api/sheet")return route.fulfill({status:200,headers:{"x-js-listings-revision":"fixture-boot-1"},contentType:"text/csv",body:csv});
    if(target.pathname.startsWith("/api/")){
      const action=target.searchParams.get("action") || request.postDataJSON()?.action;
      if(action==="unifiedListings")return json({ok:true,groups:{},sourceSearchIds:{}});
      if(action==="loadCloudState")return json({ok:true,found:true,version:1,data:[],deletedIds:{}});
      if(action==="dataRevision")return json({ok:true,revision:"fixture-boot-1",changeIds:[],fullReload:false});
      if(action==="geocodeCache")return json({ok:true,entries:{}});
      return json({ok:true,rows:[],items:[],jobs:[],pending:0,processing:0,failed:0,completed:0});
    }
    const path=target.pathname.slice(1);
    if(request.method()!=="GET" || path.includes("..") || !/^(?:favicon\.svg|manifest\.webmanifest|(?:js|css|icons|data|assets)\/[\w./-]+\.(?:js|css|svg|png|json|webp|woff2))$/.test(path)){
      forbidden.push(target.pathname);return route.abort();
    }
    const ext=path.match(/\.[^.]+$/)?.[0];
    const types={".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".json":"application/json",".webmanifest":"application/manifest+json"};
    const body=await readFile(new URL("../../"+path,import.meta.url));
    return route.fulfill({status:200,contentType:types[ext]||"application/octet-stream",body});
  });
  await page.goto(url);
  await expect(page.locator("html")).not.toHaveClass(/auth-pending/);
  await expect(page.locator("#jsAuthGate")).toHaveCount(0);
  return {errors,forbidden};
}

for (const preciseFallback of [false,true]) test('a simulated location fix '+(preciseFallback?'after quick failure ':'')+'uses the real Kakao map at 20m without following later GPS updates',async({page},testInfo)=>{
  // The location boundary is synthetic; SDK, application and scale are real.
  // Host Windows GPS availability is not a prerequisite for this contract.
  await page.addInitScript(preciseFallback=>Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    getCurrentPosition(success,failure,options){
      if(preciseFallback&&!options.enableHighAccuracy){failure({code:2});return;}
      success({coords:{latitude:36.3504,longitude:127.3845,accuracy:12},timestamp:Date.now()});
    },
    watchPosition(success){window.__locationWatchV96=success;return 96;},clearWatch(){}
  }}),preciseFallback);
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>!isRendering&&!isLoadingSheet&&jsListingsLoadStateV65.phase==='ready')).toBe(true);
  await page.evaluate(()=>{
    window.__locationTilesReadyV96=false;
    function ready(){if(map.getLevel()===1){window.__locationTilesReadyV96=true;kakao.maps.event.removeListener(map,'tilesloaded',ready);}}
    kakao.maps.event.addListener(map,'tilesloaded',ready);
  });
  await page.locator('#mapCurrentLocationBtnV96').click();
  await expect(page.locator('#mapCurrentLocationStatusV96')).toHaveText('현위치로 이동했습니다.');
  await expect.poll(()=>page.evaluate(()=>map.getLevel())).toBe(1);
  const center=await page.evaluate(()=>({lat:map.getCenter().getLat(),lng:map.getCenter().getLng()}));
  expect(center.lat).toBeCloseTo(36.3504,5);expect(center.lng).toBeCloseTo(127.3845,5);
  await expect(page.locator('#map')).toContainText('20m');
  await expect.poll(()=>page.evaluate(()=>window.__locationTilesReadyV96),{timeout:15000}).toBe(true);
  await expect.poll(()=>page.evaluate(()=>jsLastIdleViewportKeyV638===getMapViewportKeyV638())).toBe(true);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await page.screenshot({path:testInfo.outputPath('real-sdk-current-location-20m.png')});
  await page.evaluate(()=>window.__locationWatchV96({coords:{latitude:36.36,longitude:127.39,accuracy:12},timestamp:Date.now()}));
  await expect.poll(()=>page.evaluate(()=>jsLastCurrentLocationPositionV1?.coords?.latitude)).toBeCloseTo(36.36,5);
  expect(await page.evaluate(()=>map.getCenter().getLat())).toBeCloseTo(center.lat,5);
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test('flat pastel circles select with a thin outline on the real map without changing their count or size',async({page},testInfo)=>{
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await page.evaluate(()=>map.setLevel(5));
  const marker=page.locator('#map .circle-marker.world-grid-cluster-v690').first();
  await expect(marker).toHaveText('1');
  await expect(marker).toHaveCSS('background-color','rgba(255, 224, 112, 0.62)');
  await expect(marker).toHaveCSS('background-image','none');
  const size=await marker.evaluate(el=>el.getBoundingClientRect().width);
  await marker.click();
  await expect(marker).toHaveClass(/selected/);
  await expect(marker).toHaveCSS('background-color','rgba(255, 255, 255, 0.9)');
  await expect(marker).toHaveCSS('border-top-color','rgb(212, 181, 65)');
  await expect(marker).toHaveCSS('box-shadow','none');
  expect(await marker.evaluate(el=>el.getBoundingClientRect().width)).toBe(size);
  await expect(marker).toHaveText('1');
  await page.screenshot({path:testInfo.outputPath('native-pastel-cluster.png')});
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test('parking overlays and detail coexist with real Kakao clusters without moving or selecting listings',async({page},testInfo)=>{
  test.setTimeout(45000);
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.evaluate(()=>{
    // Only place-search responses are synthetic; map, projection and overlay input are the real SDK.
    kakao.maps.services.Places=function(){this.categorySearch=function(category,callback){callback([],kakao.maps.services.Status.ZERO_RESULT,{hasNextPage:false});};};
    window.parkingNativeBefore={center:map.getCenter().toString(),level:map.getLevel(),key:selectedGroupKey,
      count:overlays.reduce((sum,overlay)=>sum+overlay.__cluster.items.length,0),data:JSON.stringify(allItems)};
  });
  await page.locator('#mapParkingBtnV1').click();
  await expect.poll(()=>page.locator('.parking-pin-v1').count()).toBeGreaterThan(0);
  const id=await page.locator('.parking-pin-v1').evaluateAll(nodes=>{
    const host=document.getElementById('map').getBoundingClientRect();
    return nodes.find(el=>{const r=el.getBoundingClientRect();return r.left>host.left+340&&r.right<host.right-70&&r.top>host.top+30&&r.bottom<host.bottom-30;})?.dataset.parkingId;
  });
  expect(id).toBeTruthy();const pin=page.locator('[data-parking-id="'+id+'"]');
  await pin.click();
  await expect(page.locator('.parking-detail-v1')).toBeVisible();
  const placement=await pin.evaluate(el=>{
    const rect=el.getBoundingClientRect(),host=document.getElementById('map').getBoundingClientRect();
    const overlay=el.closest('div');return {inMap:rect.left>=host.left-30&&rect.right<=host.right+30,clickable:!!overlay};
  });
  expect(placement).toEqual({inMap:true,clickable:true});
  await page.screenshot({path:testInfo.outputPath('native-parking-layer.png')});
  expect(await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),key:selectedGroupKey,
    count:overlays.reduce((sum,overlay)=>sum+overlay.__cluster.items.length,0),data:JSON.stringify(allItems)}))).toEqual(await page.evaluate(()=>parkingNativeBefore));
  await page.locator('#mapParkingBtnV1').click();await expect(page.locator('.parking-pin-v1')).toHaveCount(0);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test('shared map types use the real SDK and stay selected when returning to lease',async({page},testInfo)=>{
  test.setTimeout(60000);
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  const saleDetail={scope:'land',landAreaM2:330.5785,landUse:'대',zoning:'제2종일반주거지역',roadAccess:'중로한면',parcelShape:'장방형',descriptionText:'검수용 가상 광고입니다. 실제 운영 매물이 아닙니다.'};
  await page.route('**/api/data?*',route=>new URL(route.request().url()).searchParams.get('action')==='unifiedListingDetail'?route.fulfill({json:{ok:true,originals:[{propertyId:'FIXTURE-NATIVE-LAND',originalId:'FIXTURE-NATIVE-LAND-ORIGINAL',source:'직접등록',buildingName:'검수용 가상 토지',address:'대전 서구 탄방동 1',tradeType:'sale',saleCategory:'land',salePrice:30000,saleDetails:saleDetail,images:[],photoCount:0}]}}):route.fallback());
  await page.evaluate(detail=>{
    const sale={...allItems[0],propertyId:'FIXTURE-NATIVE-LAND',key:'native-land',name:'검수용 가상 토지',room:'',type:'토지',source:'직접등록',tradeType:'sale',saleCategory:'land',salePrice:30000,saleDetails:detail};
    allItems.push(sale);JSUnifiedListingsV8.attach(allItems,{ok:true,groups:{'FIXTURE-NATIVE-LAND':[{...sale,originalId:'FIXTURE-NATIVE-LAND-ORIGINAL',buildingName:sale.name}]}});applyFilter();
    window.saleBusinessSnapshotV3=()=>JSON.stringify(allItems.map(i=>[i.propertyId,i.key,i.address,i.tradeType,i.saleCategory,i.salePrice,i.deposit,i.rent]));
  },saleDetail);
  const before=await page.evaluate(()=>({type:map.getMapTypeId(),center:map.getCenter().toString(),level:map.getLevel(),data:saleBusinessSnapshotV3()}));
  await page.locator('#listingTradeModeSelectV1').selectOption('land_sale');
  await expect(page.locator('#saleMapViewsV3')).toBeHidden();
  await page.locator('#saleMapViewsBtnV45').click();
  await expect(page.locator('#saleMapViewsV3')).toBeVisible();
  const listingBefore=await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),ids:overlays.map(o=>o.__cluster.key),data:saleBusinessSnapshotV3()}));
  await page.locator('[data-sale-map-view="satellite"]').click();
  expect(await page.evaluate(()=>map.getMapTypeId()===kakao.maps.MapTypeId.HYBRID)).toBe(true);
  await page.locator('[data-sale-map-view="district"]').click();
  await expect(page.locator('[data-sale-map-note]')).toBeVisible();
  await page.evaluate(()=>{
    window.terrainNativeCallsV11=[];const add=map.addOverlayMapTypeId,remove=map.removeOverlayMapTypeId;
    map.addOverlayMapTypeId=function(type){if(type===kakao.maps.MapTypeId.TERRAIN)terrainNativeCallsV11.push('add');return add.call(this,type);};
    map.removeOverlayMapTypeId=function(type){if(type===kakao.maps.MapTypeId.TERRAIN)terrainNativeCallsV11.push('remove');return remove.call(this,type);};
  });
  await page.locator('[data-sale-map-view="terrain"]').click();
  await expect(page.locator('[data-sale-map-view="terrain"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-sale-terrain-note]')).toBeVisible();
  expect(await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),ids:overlays.map(o=>o.__cluster.key),data:saleBusinessSnapshotV3()}))).toEqual(listingBefore);
  await page.screenshot({path:testInfo.outputPath('sale-satellite-cadastral-native.png')});
  await page.evaluate(()=>JSMapListPanelV1.open());
  const viewRect=await page.locator('#saleMapViewsV3').boundingBox(),mapRect=await page.locator('#map').boundingBox();
  expect(viewRect.x+viewRect.width).toBeLessThanOrEqual(mapRect.x+mapRect.width+1);
  await page.locator('#list .item-building-name').click();
  await expect(page.locator('.sale-dossier-nav-v3')).toBeVisible();
  await expect(page.locator('#unifiedDetailBodyV8')).not.toContainText('원본 최신 조회에 실패');
  await page.screenshot({path:testInfo.outputPath('sale-dossier-native-preview.png'),animations:'disabled'});
  await page.getByRole('button',{name:'상세매물보기 닫기',exact:true}).click();
  await page.locator('#listingTradeModeSelectV1').selectOption('lease');
  await expect(page.locator('#saleMapViewsV3')).toBeHidden();
  await page.locator('#saleMapViewsBtnV45').click();
  await expect(page.locator('[data-sale-map-view="terrain"]')).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>terrainNativeCallsV11)).toEqual(['add']);
  expect(await page.evaluate(()=>map.getMapTypeId()===kakao.maps.MapTypeId.HYBRID)).toBe(true);
  await page.locator('[data-sale-map-view="terrain"]').click();
  await page.locator('[data-sale-map-view="district"]').click();
  await page.locator('[data-sale-map-view="normal"]').click();
  expect(await page.evaluate(()=>terrainNativeCallsV11)).toEqual(['add','remove']);
  expect(await page.evaluate(()=>({type:map.getMapTypeId(),center:map.getCenter().toString(),level:map.getLevel(),data:saleBusinessSnapshotV3()}))).toEqual(before);
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test('default open list preserves deep reading during metadata refresh with the real map runtime',async({page})=>{
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await expect(page.locator('html')).not.toHaveClass(/js-map-list-closed-v1/);
  await expect(page.locator('#list .item').first()).toBeVisible();
  await page.evaluate(()=>{
    const base=allItems[0];
    allItems=Array.from({length:180},(_,n)=>({...base,propertyId:'REAL-SCROLL-'+n,key:'real-scroll-'+n,name:'검수 가상매물 '+n,source:'직접등록'}));
    JSUnifiedListingsV8.attach(allItems,{ok:true,groups:Object.fromEntries(allItems.map(item=>[item.propertyId,[]]))});
    applyFilter();
  });
  await page.waitForTimeout(500);
  await page.locator('#list .item .action-select-check').nth(10).check();
  await page.locator('#sidebar').evaluate(el=>{el.scrollTop=el.scrollHeight*.6;});
  await page.waitForTimeout(100);
  const state=await page.evaluate(()=>{
    const before=captureListReadingAnchorV29();
    allItems=allItems.slice(5);
    refreshOriginalMetadataPresentationV1();
    return {before,after:captureListReadingAnchorV29(),count:visibleListItems.length,rendered:document.querySelectorAll('#list .item').length};
  });
  expect(state.after.id).toBe(state.before.id);
  expect(Math.abs(state.after.offset-state.before.offset)).toBeLessThanOrEqual(2);
  expect(state.count).toBe(175);expect(state.rendered).toBeLessThanOrEqual(36);
  const filters=await page.locator('#listToolbar').boundingBox(),actions=await page.locator('#selectionActionBar').boundingBox();
  expect(actions.y).toBeGreaterThanOrEqual(filters.y+filters.height-1);
  await expect(page.locator('#selectionActionBar .selection-bulk-btn')).toBeInViewport({ratio:1});
  await expect(page.locator('#selectionActionBar .selection-clear-btn')).toHaveCount(0);
  await expect(page.locator('#selectionActionBar').getByRole('button',{name:'선택인쇄',exact:true})).toBeInViewport({ratio:1});
  await expect(page.getByRole('checkbox',{name:'전체 선택해제',exact:true})).toBeInViewport({ratio:1});
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test('stationary map keeps the current reader through cache replacement and 24 accelerated refresh polls',async({page},testInfo)=>{
  test.setTimeout(120000);
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>isLoadingSheet)).toBe(false);
  await page.evaluate(()=>{
    const base=allItems[0];
    allItems=Array.from({length:10646},(_,n)=>({...base,propertyId:'LIVE-'+n,key:'live-'+n,sheetRow:n+2,
      name:'새로고침 검사 '+n,source:'직접등록'}));
    JSUnifiedListingsV8.attach(allItems,{ok:true,groups:{}});applyFilter();
    togglePrintSelection(encodeURIComponent(actionSelectionKeyV660(allItems[20])));
    window.refreshFixtureV48={rows:allItems.slice(),revision:'LIVE-0',fullReload:true,ids:[],delta:[],csvReads:0,deltaReads:0};
    const f=refreshFixtureV48;
    f.csv=()=>{
      const rows=f.rows.map(i=>[i.name,i.address,i.room,i.type,i.deposit,i.rent,i.fee,i.premium,i.area,'','','',i.state,i.regDate,'직접등록',i.propertyId,'','',i.buildingYear,'','','','','','',i.latitude,i.longitude,'','lease','','','']);
      return {revision:f.revision,body:[Array(32).fill('field'),...rows].map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')};
    };
    const read=JSDataAccessV6.read;
    const fixtureRead=function(action,...args){
      if(action==='dataRevision')return Promise.resolve({ok:true,revision:f.revision,fullReload:f.fullReload,changeIds:f.ids});
      if(action==='listingChanges'){f.deltaReads++;return Promise.resolve({ok:true,items:f.delta});}
      return read.call(this,action,...args);
    };
    window.JSDataAccessV6={...JSDataAccessV6,read:fixtureRead,listingsSnapshot:()=>{f.csvReads++;return f.hold?new Promise(resolve=>{f.release=()=>resolve(f.csv());}):Promise.resolve(f.csv());}};
    window.JSUnifiedListingsV8={...JSUnifiedListingsV8,load:()=>Promise.resolve({ok:true,groups:{},snapshotRevision:f.revision})};
    window.JSInitialListingsCacheV1={...JSInitialListingsCacheV1,read:()=>Promise.resolve(null)};
    jsListingsRevisionV682='LIVE-0';
    f.map={center:map.getCenter().toString(),level:map.getLevel()};
    f.anchor=()=>{
      const a=captureListReadingAnchorV29();
      return {propertyId:a?.propertyId,offset:a?.offset,top:document.getElementById('sidebar').scrollTop};
    };
    // This is the actual warm-cache -> latest CSV branch. Read while it waits.
    jsInitialFullListingsCacheHitV1=true;f.hold=true;
    f.rows=[...Array.from({length:1098},(_,n)=>({...base,propertyId:'CACHE-ADDED-'+n,name:'새 자료 '+n,source:'직접등록'})),...allItems];
    f.revision='LIVE-1';f.pending=loadSheet(false,true);
  });
  await page.locator('#sidebar').evaluate(el=>{el.scrollTop=el.scrollHeight*.65;});
  await page.waitForTimeout(150);
  await page.evaluate(()=>{refreshFixtureV48.before=refreshFixtureV48.anchor();refreshFixtureV48.hold=false;refreshFixtureV48.release();});
  await expect.poll(()=>page.evaluate(()=>isLoadingSheet)).toBe(false);
  await page.waitForTimeout(100);
  const cache=await page.evaluate(()=>({before:refreshFixtureV48.before,after:refreshFixtureV48.anchor(),count:visibleListItems.length}));
  expect(cache.after.propertyId).toBe(cache.before.propertyId);expect(Math.abs(cache.after.offset-cache.before.offset)).toBeLessThanOrEqual(2);expect(cache.count).toBe(11744);
  expect(await page.evaluate(()=>getSelectedPrintItems().map(i=>i.propertyId))).toEqual(['LIVE-20']);
  const cycles=[];
  // Exercise the same poll callback as the one-minute interval; do not wait
  // twenty-four wall-clock minutes or touch a production collection session.
  for(let cycle=0;cycle<24;cycle++){
    const result=await page.evaluate(async cycle=>{
      const f=refreshFixtureV48,before=f.anchor();
      let mutations=0;const observer=new MutationObserver(records=>{mutations+=records.length;});
      observer.observe(document.getElementById('list'),{childList:true});
      if(cycle%3===1){
        f.rows=[{...f.rows[0],propertyId:'POLL-'+cycle,name:'갱신 '+cycle},...f.rows.slice(1),f.rows[0]];
        f.revision='POLL-'+cycle;f.fullReload=true;
      }else if(cycle%3===2){
        const item=f.rows[0];item.rent+=1;f.revision='DELTA-'+cycle;f.fullReload=false;f.ids=[item.propertyId];
        f.delta=[{property_id:item.propertyId,title:item.name,address:item.address,room:item.room,listing_type:item.type,
          deposit:item.deposit,monthly_rent:item.rent,area_m2:item.area,status:'active',main_source:'직접등록',
          first_collected_at:item.regDate,latitude:item.latitude,longitude:item.longitude,trade_type:'lease'}];
      }
      await refreshListingsWhenChangedV682();
      await new Promise(resolve=>setTimeout(resolve,30));
      observer.disconnect();
      return {before,after:f.anchor(),count:visibleListItems.length,mapCount:overlays.reduce((n,o)=>n+o.__cluster.items.length,0),
        rendered:document.querySelectorAll('#list .item').length,checked:getSelectedPrintItems().map(i=>i.propertyId),mutations,map:{center:map.getCenter().toString(),level:map.getLevel()},originalMap:f.map};
    },cycle);
    cycles.push(result);
    expect(result.after.propertyId).toBe(result.before.propertyId);
    expect(Math.abs(result.after.offset-result.before.offset)).toBeLessThanOrEqual(2);
    expect(result.after.top).toBeGreaterThan(1000);
    const expectedCount=11744+Math.floor((cycle+2)/3);
    expect(result.count).toBe(expectedCount);expect(result.mapCount).toBe(expectedCount);expect(result.rendered).toBeLessThanOrEqual(36);
    expect(result.map).toEqual(result.originalMap);
    expect(result.checked).toEqual(['LIVE-20']);
    if(cycle%3===0)expect(result.mutations).toBe(0);
  }
  expect(await page.evaluate(()=>refreshFixtureV48.deltaReads)).toBe(8);
  await testInfo.attach('accelerated-refresh-cycles',{body:JSON.stringify(cycles),contentType:'application/json'});
  await page.screenshot({path:testInfo.outputPath('stationary-map-after-24-polls.png')});
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test('building sale cards, sorting and comparison work with the production shell and real SDK',async({page},testInfo)=>{
  const boundary=await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await page.evaluate(()=>{
    const items=[100,200,0].map((income,n)=>({...allItems[0],propertyId:'FIXTURE-NATIVE-BUILDING-'+n,key:'native-building-'+n,name:'검수용 가상 건물 '+(n+1),room:'전체',type:'건물',source:'직접등록',tradeType:'sale',saleCategory:'building',salePrice:50000+n*1000,
      saleDetails:{landAreaM2:330.5785,grossAreaM2:661.157,totalDeposit:5000,monthlyIncome:income,buildingUse:'제2종근린생활시설'}}));
    allItems.push(...items);JSUnifiedListingsV8.attach(allItems,{ok:true,groups:Object.fromEntries(items.map(item=>[item.propertyId,[{...item,originalId:item.propertyId+'-ORIGINAL',buildingName:item.name,photoCount:0,images:[]}]]))});
    window.buildingDataBeforeV5=JSON.stringify(allItems);
    window.buildingBusinessSnapshotV5=()=>JSON.stringify(allItems.map(i=>[i.propertyId,i.key,i.address,i.latitude,i.longitude,i.tradeType,i.saleCategory,i.salePrice,i.deposit,i.rent,i.area,i.room,i.memo,i.source,i.saleDetails]));
    window.buildingBusinessBeforeV5=buildingBusinessSnapshotV5();applyFilter();
  });
  await page.locator('#listingTradeModeSelectV1').selectOption('building_sale');
  await page.evaluate(()=>JSMapListPanelV1.open());
  await page.locator('#sortDropdownBtn').click();
  await page.getByText('단순 수익률 높은순',{exact:true}).click();
  await expect(page.locator('#list .listing-building-card-v5')).toHaveCount(3);
  await expect(page.locator('#list .item').first()).toHaveAttribute('data-property-id','FIXTURE-NATIVE-BUILDING-1');
  await page.screenshot({path:testInfo.outputPath('building-sale-native-v5.png'),animations:'disabled'});
  await page.locator('#list [data-property-id="FIXTURE-NATIVE-BUILDING-1"] .action-select-check').check();
  await page.locator('#list [data-property-id="FIXTURE-NATIVE-BUILDING-0"] .action-select-check').check();
  await page.locator('#saleComparisonTrayV5 [data-sale-compare]').click();
  await expect(page.locator('.sale-comparison-dialog-v2 .sale-compare-different-v5')).not.toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('building-comparison-native-v5.png'),animations:'disabled'});
  const changedFields=await page.evaluate(()=>{
    const before=JSON.parse(window.buildingDataBeforeV5);
    return allItems.flatMap((item,n)=>Object.keys(item).filter(key=>JSON.stringify(item[key])!==JSON.stringify(before[n][key])));
  });
  await testInfo.attach('display-cache-fields',{body:JSON.stringify([...new Set(changedFields)]),contentType:'application/json'});
  expect(await page.evaluate(()=>buildingBusinessSnapshotV5()===window.buildingBusinessBeforeV5)).toBe(true);
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
});

test("old CSP reproduces the post-login blank map and zero listings when the current Kakao SDK changes CDN",async({page},testInfo)=>{
  test.setTimeout(45000);
  const boundary=await startFullApplication(page,{oldCsp:true});
  await expect.poll(()=>page.evaluate(()=>window.__startupCspViolations.some(entry=>entry.directive==="script-src-elem" && entry.uri.startsWith("https://t1.kakaocdn.net/")))).toBe(true);
  await expect(page.locator("#mapQuickTools")).toBeVisible();
  await expect(page.locator("#list .item")).toHaveCount(0);
  await expect(page.locator("#status")).toContainText("전체 매물 한 번에 준비 중");
  expect(await page.evaluate(()=>typeof window.map)).toBe("undefined");
  await expect(page.locator('#map img[src*="/tile/"]')).toHaveCount(0);
  expect(boundary.errors).toEqual([]);
  expect(boundary.forbidden).toEqual([]);
  await page.screenshot({path:testInfo.outputPath("old-csp-blank-map.png")});
});

test("current production CSP permits full authenticated startup, live Kakao map and fixture listings",async({page},testInfo)=>{
  test.setTimeout(45000);
  const boundary=await startFullApplication(page);
  await expect(page.locator("#list .item")).toHaveCount(1,{timeout:20000});
  await expect(page.locator("#status")).toHaveText(/^(?:매물 1개 불러옴|검색 결과 1개|현재 지도 매물 1개)$/);
  await expect(page.locator("#map .circle-marker")).toHaveCount(1);
  await expect.poll(()=>page.locator('#map img[src*="/tile/"]').evaluateAll(images=>images.filter(img=>img.complete && img.naturalWidth>0).length),{timeout:20000}).toBeGreaterThan(0);
  expect(await page.evaluate(()=>document.getElementById("mapFieldModeToggleV1"))).toBeNull();
  expect(await page.evaluate(()=>typeof window.map.getCenter)).toBe("function");
  await page.locator('#map .circle-marker').click();
  // The real map's existing 120ms idle refresh rebuilds the selected list once.
  // Wait for that normal startup/selection refresh before measuring hover.
  await page.waitForTimeout(500);
  const hoverBefore=await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),
    key:selectedGroupKey,item:selectedItemKey,scroll:document.getElementById('sidebar').scrollTop}));
  await page.locator('#list .item .item-building-name').first().hover();
  await expect(page.locator('#map .js-listing-hover-pin-v1')).toHaveCount(1);
  const hoverLocation=await page.locator('#map .js-listing-hover-pin-v1').evaluate(el=>{
    const box=el.getBoundingClientRect(),host=document.getElementById('map').getBoundingClientRect();
    const expected=map.getProjection().containerPointFromCoords(visibleListItems[0].latlng);
    return {dx:box.x+box.width/2-host.x-expected.x,dy:box.bottom-host.y-expected.y,
      events:getComputedStyle(el.parentElement).pointerEvents};
  });
  expect(Math.abs(hoverLocation.dx)).toBeLessThan(2);expect(Math.abs(hoverLocation.dy)).toBeLessThan(2);
  expect(hoverLocation.events).toBe('none');
  expect(await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),
    key:selectedGroupKey,item:selectedItemKey,scroll:document.getElementById('sidebar').scrollTop}))).toEqual(hoverBefore);
  await page.screenshot({path:testInfo.outputPath('native-map-list-hover.png')});
  await expect(page.locator('#map .js-listing-hover-pin-v1')).toHaveCount(1);
  await page.mouse.move(10,65);await expect(page.locator('#map .js-listing-hover-pin-v1')).toHaveCount(0);
  const clusterReuse=await page.evaluate(()=>{
    window.nativeOverlayBeforeV1=overlays[0];window.nativeElementBeforeV1=document.querySelector('#map .circle-marker');
    const identity=JSON.stringify(jsLastRenderedItemsV639);
    for(let i=0;i<5;i++)drawMapClustersOnlyV639(jsLastRenderedItemsV639);
    return {overlay:overlays[0]===nativeOverlayBeforeV1,element:document.querySelector('#map .circle-marker')===nativeElementBeforeV1,
      unchanged:JSON.stringify(jsLastRenderedItemsV639)===identity};
  });
  expect(clusterReuse).toEqual({overlay:true,element:true,unchanged:true});
  await page.evaluate(()=>{
    const center=map.getCenter();map.setCenter(new kakao.maps.LatLng(center.getLat()+.0001,center.getLng()));
  });
  await page.waitForTimeout(350);
  expect(await page.evaluate(()=>overlays[0]===nativeOverlayBeforeV1&&document.querySelector('#map .circle-marker')===nativeElementBeforeV1)).toBe(true);
  await page.evaluate(()=>map.setLevel(6));
  await expect.poll(()=>page.evaluate(()=>overlays.map(o=>o.__cluster.key))).toEqual([expect.stringMatching(/^world-grid:/)]);
  expect(await page.evaluate(()=>overlays.reduce((sum,o)=>sum+o.__cluster.items.length,0))).toBe(1);
  const gridKey=await page.evaluate(()=>overlays[0].__cluster.key);
  const gridPlacement=await page.locator('#map .circle-marker').evaluate(el=>{
    const bounds=el.getBoundingClientRect(),host=document.getElementById('map').getBoundingClientRect();
    const cluster=overlays[0].__cluster;
    const point=map.getProjection().containerPointFromCoords(cluster.displayLatlng||cluster.latlng);
    return {sameOverlay:overlays[0]===nativeOverlayBeforeV1,dx:bounds.x+bounds.width/2-host.x-point.x,
      dy:bounds.y+bounds.height/2-host.y-point.y};
  });
  expect(gridPlacement.sameOverlay).toBe(true);
  expect(Math.abs(gridPlacement.dx)).toBeLessThan(2);
  expect(Math.abs(gridPlacement.dy)).toBeLessThan(2);
  await page.locator('#map .circle-marker').click();
  expect(await page.evaluate(()=>selectedGroupKey)).toBe(gridKey);
  expect(await page.evaluate(()=>overlays[0].__clusterMarkerV321.parentNode===drawMapClustersOnlyV639.layerV322.selected.host)).toBe(true);
  await page.evaluate(()=>map.setLevel(7));
  await expect.poll(()=>page.evaluate(()=>overlays.map(o=>o.__cluster.regionMode))).toEqual(['neighborhood']);
  await expect(page.locator('#map .circle-marker')).toContainText('탄방동');
  expect(await page.evaluate(()=>overlays.reduce((sum,o)=>sum+o.__cluster.items.length,0))).toBe(1);
  await page.setViewportSize({width:1160,height:740});
  await page.evaluate(()=>{
    const center=map.getCenter();
    map.setCenter(new kakao.maps.LatLng(center.getLat(),center.getLng()+0.003));
  });
  await expect.poll(()=>page.locator('#map .circle-marker').evaluate(el=>{
    const bounds=el.getBoundingClientRect(),host=document.getElementById('map').getBoundingClientRect();
    const cluster=overlays[0].__cluster;
    const point=map.getProjection().containerPointFromCoords(cluster.displayLatlng||cluster.latlng);
    return Math.max(Math.abs(bounds.x+bounds.width/2-host.x-point.x),Math.abs(bounds.y+bounds.height/2-host.y-point.y));
  })).toBeLessThan(2);
  // The SDK still catches eval("document.namespaces") as an old IE feature
  // probe. Keep unsafe-eval blocked; only that SDK's handled eval probe is
  // tolerated. No application script, SDK resource or tile may be blocked.
  const violations=await page.evaluate(()=>window.__startupCspViolations);
  expect(violations.filter(entry=>!(entry.uri==="eval" && /^https:\/\/t1\.(?:kakaocdn\.net|daumcdn\.net)\/mapjsapi\/js\/main\/[^/]+\/kakao\.js$/.test(entry.source)))).toEqual([]);
  expect(boundary.errors).toEqual([]);
  expect(boundary.forbidden).toEqual([]);
  await page.screenshot({path:testInfo.outputPath("fixed-csp-full-startup.png")});
});


test('v195 native completed tiles remain visible while an SDK-owned response waits for network recovery',async({page},testInfo)=>{
 test.setTimeout(45000);
 const boundary=await startFullApplication(page);
 await expect.poll(()=>page.locator('#map img[src*="/tile/"]').evaluateAll(a=>a.filter(e=>e.complete&&e.naturalWidth>0).length),{timeout:20000}).toBeGreaterThan(5);
 await page.waitForTimeout(600);
 let held=null,heldUrl='',newRequests=0;
 await page.route('https://mts.kakaocdn.net/api/v1/tile/**',async route=>{
   newRequests++;
   if(!heldUrl){heldUrl=route.request().url();held=route;return;}
   return route.continue();
 });
 try{
  await page.evaluate(()=>{window.tileLoadsV192=0;kakao.maps.event.addListener(map,'tilesloaded',()=>tileLoadsV192++);map.panBy(1600,0);});
  await expect.poll(()=>newRequests).toBeGreaterThan(5);
  await expect.poll(()=>page.locator('#map img[src*="/tile/"]').evaluateAll(a=>a.filter(e=>e.complete&&e.naturalWidth>0).length),{timeout:15000}).toBeGreaterThan(10);
  await page.waitForTimeout(500);
  const state=await page.evaluate(()=>{
   const root=document.getElementById('map'),box=root.getBoundingClientRect();
   const loaded=[...root.querySelectorAll('img[src*="/tile/"]')].filter(e=>e.complete&&e.naturalWidth>0).map(e=>{
    let alpha=1,node=e;while(node&&node!==root){const s=getComputedStyle(node);alpha*=Number(s.opacity);if(s.visibility==='hidden'||s.display==='none')alpha=0;node=node.parentElement;}
    const r=e.getBoundingClientRect();return {alpha,left:r.left,right:r.right,top:r.top,bottom:r.bottom};
   });
   let covered=0;for(let y=0;y<10;y++)for(let x=0;x<10;x++){
    const px=box.left+box.width*(x+.5)/10,py=box.top+box.height*(y+.5)/10;
    if(loaded.some(r=>r.alpha>.9&&r.left<=px&&r.right>=px&&r.top<=py&&r.bottom>=py))covered++;
   }
   return {coverage:covered/100,loaded:loaded.length,transparent:loaded.filter(e=>e.alpha===0).length};
  });
  console.log('TILE_LAYER_V192',JSON.stringify({state,newRequests}));
  await page.screenshot({path:testInfo.outputPath('tile-layer-one-delayed-v192.png')});
  expect(state.coverage,'Completed native tiles must display while one unrelated tile is delayed').toBeGreaterThan(.65);
  // The original SDK-owned response resumes when the network recovers.
  await held.continue();held=null;
  await expect.poll(()=>page.locator('#map img[src*="/tile/"]').evaluateAll(a=>a.every(e=>e.complete&&e.naturalWidth>0)),{timeout:15000}).toBe(true);
  expect(await page.evaluate(()=>tileLoadsV192)).toBeGreaterThan(0);
  console.log('TILE_RECOVERED_V192',JSON.stringify(await page.evaluate(()=>JSMapTileRecoveryV105.stats())));
  await page.screenshot({path:testInfo.outputPath('tile-layer-fully-recovered-v192.png')});
  expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);
 }finally{if(held)await held.abort().catch(()=>{});}
});


test('v195 official SDK renders and restores layout with all legacy map CDN requests blocked',async({page},testInfo)=>{
 test.setTimeout(45000);
 const boundary=await startFullApplication(page,{blockLegacy:true});
 await expect(page.locator('#map .circle-marker')).toHaveCount(1);await expect(page.locator('#list .item')).toHaveCount(1);
 await expect.poll(()=>page.locator('#map img').evaluateAll(a=>a.filter(i=>i.complete&&i.naturalWidth>0).length),{timeout:20000}).toBeGreaterThan(5);
 await page.waitForTimeout(600);
 const before=await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),type:map.getMapTypeId(),ids:allItems.map(i=>i.propertyId),memo:allItems.map(i=>i.memo)}));
 await page.evaluate(()=>{const c=map.getCenter();window.savedMapCenterV195=c;map.panBy(160,0);});
 await page.waitForTimeout(250);await page.evaluate(()=>{map.setCenter(savedMapCenterV195);dispatchEvent(new Event('online'));dispatchEvent(new Event('pageshow'));});
 await expect.poll(()=>page.evaluate(()=>JSMapTileRecoveryV105.stats().relayouts)).toBeGreaterThan(0);
 await expect.poll(()=>page.locator('#map img').evaluateAll(a=>a.filter(i=>i.complete&&i.naturalWidth>0).length),{timeout:15000}).toBeGreaterThan(5);
 expect(await page.evaluate(()=>({center:map.getCenter().toString(),level:map.getLevel(),type:map.getMapTypeId(),ids:allItems.map(i=>i.propertyId),memo:allItems.map(i=>i.memo)}))).toEqual(before);
 expect(await page.evaluate(()=>JSMapTileRecoveryV105.stats().mode)).toBe('sdk-managed-v195');
 expect(boundary.errors).toEqual([]);expect(boundary.forbidden).toEqual([]);await page.screenshot({path:testInfo.outputPath('v195-sdk-managed-map.png')});
});

test('lottery uses live bounded Kakao results without loading before the toggle or changing listings', async ({page}, testInfo) => {
  test.setTimeout(45000);
  const requests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/js/map-lottery-v1.js' || request.url().includes(encodeURIComponent('로또'))) requests.push(url.pathname);
  });
  const boundary = await startFullApplication(page);
  await expect(page.locator('#map .circle-marker')).toHaveCount(1);
  await page.evaluate(() => {
    map.setCenter(new kakao.maps.LatLng(36.354, 127.387));
    map.setLevel(5);
  });
  await expect.poll(() => page.evaluate(() => jsLastIdleViewportKeyV638 === getMapViewportKeyV638())).toBe(true);
  const listingState = () => page.evaluate(() => ({
    center: map.getCenter().toString(), level: map.getLevel(), selected: selectedGroupKey, listings: JSON.stringify(allItems)
  }));
  const before = await listingState();
  expect(requests).toEqual([]);
  const button = page.locator('#mapParkingBtnV1 + #mapLotteryBtnV1');
  await expect(button).toBeVisible();
  await button.click();
  const pins = page.locator('#map .lottery-pin-v1');
  await expect.poll(() => pins.count(), { timeout: 15000 }).toBeGreaterThan(0);
  const pin = await pins.evaluateAll(nodes => {
    const host = document.getElementById('map').getBoundingClientRect();
    return nodes.find(node => {
      const area = node.getBoundingClientRect();
      return area.left > host.left + 32 && area.right < host.right - 140 && area.top > host.top + 35 && area.bottom < host.bottom - 110;
    })?.getAttribute('aria-label');
  });
  expect(pin).toBeTruthy();
  await page.getByRole('button', { name: pin, exact: true }).first().click();
  const panel = page.locator('.lottery-panel-v1 article');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('대전');
  await expect(panel.getByRole('link', {name:'카카오맵 상세'})).toHaveAttribute('href', /^https:\/\/place\.map\.kakao\.com\/\d+$/);
  await page.screenshot({path:testInfo.outputPath('native-lottery-layer.png')});
  expect(await listingState()).toEqual(before);
  await button.click();
  await expect(pins).toHaveCount(0);
  await expect(panel).toBeHidden();
  expect(await listingState()).toEqual(before);
  expect(requests.filter(path => path === '/js/map-lottery-v1.js')).toHaveLength(1);
  expect(boundary.errors).toEqual([]);
  expect(boundary.forbidden).toEqual([]);
});
