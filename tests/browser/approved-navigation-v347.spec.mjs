import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {inlineStartupProjectionV228,minifyPublicAsset} from '../../tools/build-cloudflare-assets.mjs';

const index=await readFile('index.html','utf8');
const files=['auth-gate-v1','query-collection-v152','query-preview-v154','data-access-v6','query-startup-v152','query-thumbnails-v159'];
const sources=new Map(await Promise.all(files.map(async name=>{
  const path='js/'+name+'.js';
  return [path,await minifyPublicAsset(await readFile(path,'utf8'),path)];
})));
const photo='https://landthumb-phinf.pstatic.net/fixture-v347.jpg';
const packet={version:152,ok:true,grouping:'client-v152',completeQuery:true,cardProjectionV157:true,revision:'one',total:1,
  fields:['propertyId','sourceSnapshotKey','querySelectedOriginalIdV152','querySelectedPhotoCountV157','thumbnailV8'],
  rows:[['current','sha256-v1:'+'a'.repeat(64),'original',1,photo]]};

for(const [mode,change] of [['lease',''],['building_sale',''],['land_sale',''],['lease','epoch'],['lease','owner'],['lease','filter']]){
  test('authenticated navigation overlaps a blocked SDK without reusing a stale photo '+mode+' '+change,async({page,context})=>{
    const queries=[],errors=[],scripts=[];
    let photos=0;
    page.on('pageerror',error=>errors.push(error.message));
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.href===photo){
        photos++;
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'});
      }
      if(url.hostname!=='127.0.0.1')return route.abort();
      if(url.pathname.startsWith('/js/'))scripts.push(url.pathname);
      return route.continue();
    });
    const auth=Promise.withResolvers(),data=Promise.withResolvers(),sdk=Promise.withResolvers();
    await page.route('**/api/session',async route=>{await auth.promise;await route.fulfill({json:{ok:true,email:'fixture@example.invalid',queryListingsV152:true}});});
    await page.route('**/api/data**',async route=>{
      const params=new URL(route.request().url()).searchParams;
      queries.push([params.get('action'),JSON.parse(params.get('spec')).mode,params.get('navigation')]);
      await data.promise;await route.fulfill({json:packet});
    });
    await page.route('**/blocked-sdk.js',async route=>{await sdk.promise;await route.fulfill({contentType:'text/javascript',body:'window.sdkDone=true;'});});
    const scriptsHtml=index.match(/<template id="jsAuthenticatedHeadAssets">([\s\S]*?)<\/template>/)[1]
      .split('\n').filter(line=>files.some(file=>line.includes('/'+file+'.js'))).join('\n');
    const html=inlineStartupProjectionV228('<!doctype html><html class="auth-pending" data-listing-trade-mode="'+mode+'"><head>'+
      '<script type="module" src="/js/auth-gate-v1.js"></script></head><body><template id="jsAuthenticatedHeadAssets">'+scriptsHtml+
      '<script src="/blocked-sdk.js"></script></template><template id="jsAuthenticatedApplication"><main id="wrap" inert><input id="keyword"></main></template>'+
      '<template id="jsAuthenticatedBodyAssets"></template></body></html>',sources);
    await page.route('**/',route=>route.fulfill({contentType:'text/html',body:html}));
    try{
      await page.goto('/',{waitUntil:'domcontentloaded'});
      expect(queries).toEqual([]);expect(photos).toBe(0);
      expect(await page.evaluate(()=>!!window.JSDataAccessV6)).toBe(false);
      auth.resolve();
      await expect.poll(()=>queries).toEqual([['listingQuery',mode,'228']]);
      await page.evaluate(kind=>{
        if(kind==='owner')window.JSAuthenticatedAccountEmail='next@example.invalid';
        if(kind==='epoch')localStorage.setItem('js-query-epoch-v152:fixture@example.invalid','new');
        if(kind==='filter')document.getElementById('keyword').value='changed';
      },change);
      data.resolve();
      await expect(page.locator('html')).toHaveAttribute('data-query-network-state-v154','received');
      if(!change)await expect.poll(()=>photos).toBe(1);
      expect(await page.evaluate(()=>!!window.sdkDone)).toBe(false);
      sdk.resolve();
      await expect(page.locator('html')).not.toHaveClass(/auth-pending/);
      expect(queries).toHaveLength(1);expect(photos).toBe(change?0:1);
      expect(scripts).toEqual([]);expect(errors).toEqual([]);
    }finally{auth.resolve();data.resolve();sdk.resolve();}
  });
}
