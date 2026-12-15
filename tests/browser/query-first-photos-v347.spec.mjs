import {expect,test} from '@playwright/test';

test('the first verified photo decodes before card scripts and becomes the same visible master thumbnail',async({page,context,isMobile})=>{
  const original='https://img.kr.gcp-karroter.net/fixture/list.jpg?s=1440x1440&q=95';
  const small='https://img.kr.gcp-karroter.net/fixture/list.jpg?s=320x320&q=80';
  const requests=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.href===small){
      requests.push(url.href);
      return route.fulfill({contentType:'image/svg+xml',headers:{'cache-control':'no-store'},
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="blue"/></svg>'});
    }
    if(url.hostname!=='127.0.0.1')return route.abort();
    if(url.pathname==='/js/unified-listings-v8.js')await gate;
    if(url.pathname!=='/')return route.continue();
    const response=await route.fetch(),headers={...response.headers()};
    headers['content-security-policy']=headers['content-security-policy'].replace("img-src 'self'", "img-src 'self' https://img.kr.gcp-karroter.net");
    const beforeCards='<script src="/js/query-thumbnails-v159.js"></script><script>'+
      'window.firstRow={propertyId:"FIXTURE-LEASE-1",sourceSnapshotKey:"sha256-v1:"+"a".repeat(64),'+
      'querySelectedOriginalIdV152:"fixture-first",thumbnailV8:'+JSON.stringify(original)+'};'+
      'const NativeImage=window.Image;window.Image=function(){return window.preparedPhoto=new NativeImage()};'+
      'JSQueryThumbsV159.early([firstRow]);window.Image=NativeImage;</script>';
    return route.fulfill({response,headers,body:(await response.text()).replace('<script src="/js/unified-listings-v8.js">',beforeCards+'$&')});
  });
  await page.goto('/',{waitUntil:'commit'});
  try{
    await page.waitForFunction(()=>window.preparedPhoto?.dataset.thumbnailDecodedV159==='true',undefined,{timeout:5000});
    expect(await page.evaluate(()=>!!window.JSUnifiedListingsV8)).toBe(false);
  }finally{release();}
  await expect(page.locator('html')).toHaveAttribute('data-fixture-ready','true');
  if(isMobile)await page.locator('[data-mobile-view="list"]').click();
  await page.evaluate(()=>{
    document.getElementById('fixtureControls').hidden=true;
    const item={...window.__fixtureItems[0],...window.firstRow,
      unifiedDisplayOriginalsV2:[{originalId:window.firstRow.querySelectedOriginalIdV152,thumbnail:window.firstRow.thumbnailV8}]};
    const list=document.getElementById('list');
    list.replaceChildren();
    window.JSQueryThumbsV159.prefetch([item]);
    window.addListItem(item,list);
    window.JSQueryThumbsV159.prefetch([item]);
  });
  const image=page.locator('#list .item[data-property-id="FIXTURE-LEASE-1"] .unified-thumb-v8 img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('data-thumbnail-source-v8144',original);
  expect(await image.evaluate(async img=>{
    await img.decode();
    const r=img.getBoundingClientRect();
    return img===window.preparedPhoto&&img.isConnected&&img.naturalWidth===320&&img.complete&&
      document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===img;
  })).toBe(true);
  expect(requests).toEqual([small]);
});
