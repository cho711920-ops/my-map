import test from 'node:test';
import assert from 'node:assert/strict';
import {privateListingQueryV151,queryWireV151,filterPreparedQueryV220,querySpecV151} from '../cloudflare/src/query-worker-v151.js';
import {leasePresetKeyV309,storeLeasePresetV309} from '../cloudflare/src/query-lease-presets-v309.js';
for(const mode of ['lease','building_sale','land_sale'])test('v238 a prepared-only first filter never falls back to a source scan '+mode,async()=>{
 const env={DB:{prepare(){throw Error('Prepared-only filter must not scan source');}},MEDIA:{async get(key){if(key.endsWith('/listings.json'))return{body:new Response(JSON.stringify({revision:'r238'})).body};return null;}}};
 await assert.rejects(privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'r238',spec:{mode,filters:{minDeposit:'1'}},preparedFilterOnlyV238:true})}),env,{}),error=>error.statusCode===425);
});
const proof='sha256-v1:'+'c'.repeat(64);
function catalog(mode){
 const rows=[1000,2000].map((deposit,index)=>({propertyId:'P-'+index,sourceSnapshotKey:proof,tradeType:mode==='lease'?'lease':'sale',saleCategory:mode==='land_sale'?'land':'building',
  name:'검사 매물',address:'서구 괴정동 '+(index+1),room:'1층',state:'active',deposit,rent:100,area:30,salePrice:deposit*10,
  displayValuePresence:{deposit:true,salePrice:true},registrationAt:'2026-11-13',sheetRow:index+2,source:'네이버',sourceTypesV8:['네이버'],
  queryMatchedOriginalCountV152:1,querySelectedOriginalIdV152:'O-'+index,querySelectedPhotoCountV157:1,thumbnailV8:'https://photos.invalid/'+index+'.jpg'}));
 return {...queryWireV151(rows,'v220'),numericCatalogV177:{version:177,format:'row-deltas-v177',complete:true,marketV215:mode,revision:'v220',groups:[]}};
}
test('v309 the first 1,000만원 preset caches the exact prepared originals and photos for subsequent devices',async()=>{
 const packet=catalog('lease'),saved=new Map(),reads=[],tasks=[];
 const worker={DB:{prepare(){throw Error('Preset must use the prepared view');}},MEDIA:{
   async get(key){
     reads.push(key);
     const stored=saved.get(key);
     if(stored)return {...stored,body:new Response(stored.bytes).body};
     if(key.endsWith('/listings.json'))return {body:new Response('{"revision":"v220"}').body};
     if(key.endsWith('query-view-v310-lease.json'))return {body:new Response(JSON.stringify(packet)).body};
     return null;
   },
   async put(key,bytes,metadata){saved.set(key,{bytes,...metadata});}
 }};
 const request=()=>new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'v220',
  spec:{mode:'lease',filters:{maxDeposit:'1000',sortFilter:'latest'}},preparedFilterOnlyV238:true})});
 const uncached=await privateListingQueryV151(request(),worker,{waitUntil:promise=>tasks.push(promise)});
 const original=await uncached.json();
 assert.equal(original.total,1);
 await Promise.all(tasks);
 reads.length=0;
 const cached=await privateListingQueryV151(request(),worker,{});
 assert.equal(cached.headers.get('x-js-query-lease-preset-v309'),'hit');
 assert.equal(cached.headers.get('content-encoding'),'gzip');
 assert.deepEqual(await new Response(cached.body.pipeThrough(new DecompressionStream('gzip'))).json(),original);
 assert.equal(reads.filter(path=>path.endsWith('/listings.json')).length,2);
 assert.ok(!reads.some(path=>path.includes('query-view-v310')||path.includes('query-custom')));
});
test('v309 preset reads and writes refuse obsolete revisions and distinct input scopes',async()=>{
 const spec=querySpecV151({mode:'lease',filters:{maxDeposit:'1000'}});
 const preset=leasePresetKeyV309(spec);
 assert.ok(preset);
 for(const different of [
   {...spec,hideDone:false},{...spec,doneOnly:true},{...spec,favoriteOnly:true},
   {...spec,filters:{maxDeposit:'1000',maxRent:'60'}},{...spec,filters:{maxFloor:'1&minFloor=1'}}
 ])assert.equal(leasePresetKeyV309(different),null);
 let reads=0;
 const bucket={
   async get(key){
     if(key===preset)return {body:new Response('old').body,customMetadata:{revision:'prior'},httpMetadata:{contentEncoding:'gzip'}};
     if(key.endsWith('/listings.json')){
       reads++;
       return {body:new Response(JSON.stringify({revision:'v220'})).body};
     }
     return null;
   },
   async put(){throw Error('A stale preset was written');}
 };
 const request=new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'v220',spec,preparedFilterOnlyV238:true})});
 await assert.rejects(privateListingQueryV151(request,{DB:{},MEDIA:bucket},{}),error=>error.statusCode===425);
 assert.equal(reads,1);
 assert.equal(await storeLeasePresetV309(bucket,preset,'prior','{}',async()=>false),false);
});
test('v309 existing scheduled catalog warming prepares one popular preset for a device with no prior session',async()=>{
 const packet=catalog('lease'),tasks=[],saved=[];
 const meta={revision:'v220'};
 const source='api-cache/query-view-v310-lease.json';
 const worker={DB:{prepare(){throw Error('A prepared cache must not read the writable source');}},MEDIA:{
   async head(key){return key===source?{etag:'catalog-1',customMetadata:meta}:null;},
   async get(key){
     if(key.endsWith('/listings.json'))return {body:new Response(JSON.stringify(meta)).body};
     if(key===source)return {body:new Response(JSON.stringify(packet)).body,customMetadata:meta};
     if(key===source+'.catalog-v232.gz')return {body:new Response('ready').body,customMetadata:{...meta,sourceEtag:'catalog-1'}};
     return null;
   },
   async put(key,bytes,metadata){saved.push({key,bytes,metadata});}
 }};
 const req=new Request('https://internal.invalid/',{method:'POST',headers:{'x-js-query-warm-v152':'1'},
  body:JSON.stringify({revision:'v220',spec:{mode:'lease'},catalogOnlyV232:true})});
 const warm=await privateListingQueryV151(req,worker,{waitUntil:promise=>tasks.push(promise)});
 assert.equal(warm.status,204);
 await Promise.all(tasks);
 assert.equal(saved.length,1);
 assert.equal(saved[0].key,leasePresetKeyV309(querySpecV151({mode:'lease',filters:{maxDeposit:'1000'}})));
 const data=await new Response(new Response(saved[0].bytes).body.pipeThrough(new DecompressionStream('gzip'))).json();
 assert.equal(data.numericCatalogDeferredV220,true);
 assert.equal(data.rows[0][data.fields.indexOf('thumbnailV8')],'https://photos.invalid/0.jpg');
});
for(const mode of ['lease','building_sale','land_sale'])test('v220 '+mode+' first filter reads only a complete prepared catalog, not writable originals',async()=>{
 const packet=catalog(mode),reads=[];
 const env={DB:{prepare(){throw Error('Writable source scan forbidden');}},MEDIA:{async get(key){reads.push(key);
  if(key.endsWith('/listings.json'))return{body:new Response(JSON.stringify({revision:'v220'})).body};
  if(key==='api-cache/query-view-v310-'+mode+'.json')return{body:new Response(JSON.stringify(packet)).body,customMetadata:{revision:'v220'}};
  if(key.includes('query-custom-'))return null;throw Error('Unexpected source read: '+key);
 }}};
 const spec={mode,filters:{minDeposit:mode==='lease'?'1500':'15000'}};
 const response=await privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'v220',spec})}),env,{});
 assert.equal(response.status,200);assert.equal(response.headers.get('x-js-query-prepared-v220'),'1');
 const value=await response.json();assert.equal(value.total,1);assert.equal(value.rows[0][value.fields.indexOf('propertyId')],'P-1');
 assert.equal(value.rows[0][value.fields.indexOf('querySelectedOriginalIdV152')],'O-1');assert.ok(reads.filter(key=>key.endsWith('/listings.json')).length>=2);
});

for(const mode of ['lease','building_sale','land_sale'])for(const industry of [false,true])test('v220 '+mode+' an older compatible custom-cache hit still enables complete basis preparation industry='+industry,async()=>{
 const spec=querySpecV151({mode,filters:{minDeposit:mode==='lease'?'1500':'15000',...(industry?{industryFilter:'식당'}:{})}});
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(spec))));
 const hash=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
 const packet=filterPreparedQueryV220(catalog(mode),{...spec,filters:{...spec.filters,industryFilter:''}});
 assert.equal(packet.numericCatalogDeferredV220,undefined);
 const env={DB:{prepare(){throw Error('No source scan');}},MEDIA:{async get(key){
  if(key.endsWith('/listings.json'))return{body:new Response(JSON.stringify({revision:'v220'})).body};
  if(key.includes('query-custom-'))return{body:new Response(JSON.stringify(packet)).body,customMetadata:{revision:'v220',queryHash:hash}};
  throw Error('A compatible custom response must not reread its full source');
 }}};
 const response=await privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'v220',spec})}),env,{});
 assert.deepEqual(await response.json(),{...packet,numericCatalogDeferredV220:true});
});
test('v220 prepared filter rejects another market, incomplete advertisements, private scopes and unsupported text',()=>{
 const packet=catalog('lease'),spec=querySpecV151({mode:'lease',filters:{minDeposit:'1500'}});
 for(const patch of [{favoriteOnly:true},{doneOnly:true},{hideDone:false},{gongsilOnly:true},{newListingDays:3},{mode:'land_sale'},{filters:{keyword:'식당'}},{filters:{industryFilter:'식당'}}])assert.equal(filterPreparedQueryV220(packet,{...spec,...patch}),null);
 const incomplete=structuredClone(packet);incomplete.rows[0][packet.fields.indexOf('queryMatchedOriginalCountV152')]=2;
 assert.equal(filterPreparedQueryV220(incomplete,spec),null);
 assert.equal(filterPreparedQueryV220({...packet,numericCatalogV177:{...packet.numericCatalogV177,revision:'old'}},spec),null);
});
test('v220 a revision change during prepared filtering cannot return an old result as current',async()=>{
 const packet=catalog('lease');let revisions=0;
 const env={DB:{prepare(){throw Error('No original scan');}},MEDIA:{async get(key){
  if(key.endsWith('/listings.json'))return{body:new Response(JSON.stringify({revision:++revisions===1?'v220':'changed-v220'})).body};
  if(key==='api-cache/query-view-v310-lease.json')return{body:new Response(JSON.stringify(packet)).body,customMetadata:{revision:'v220'}};
  if(key.includes('query-custom-'))return null;throw Error('Unexpected source read');
 }}};
 await assert.rejects(privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'v220',spec:{mode:'lease',filters:{minDeposit:'1700'}}})}),env,{}),/목록 기준이 변경/);
});
