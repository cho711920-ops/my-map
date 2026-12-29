import test from 'node:test';
import assert from 'node:assert/strict';
import {buildQueryRuntimeV151} from '../tools/build-query-runtime-v151.mjs';
await buildQueryRuntimeV151();
const {querySpecV151,queryChangesV151,queryWireV151,defaultQueryV151,privateListingQueryV151,patchPreparedQueryV152}=await import('../cloudflare/src/query-worker-v151.js');
test('query input is bounded to existing filters and never accepts Today as an approximate date filter',()=>{
  assert.equal(defaultQueryV151(querySpecV151({})),true);
  assert.equal(defaultQueryV151(querySpecV151({filters:{keyword:'용문동'}})),false);
  for(const spec of [{mode:'other'},{filters:{admin:'yes'}},{filters:{keyword:'x'.repeat(301)}},{newListingDays:1},
    {favoriteKeys:[{}]},{favoriteKeys:Array(20001).fill('property:A')}])assert.throws(()=>querySpecV151(spec));
  assert.equal(querySpecV151({doneOnly:true}).doneOnly,true);
});

test('a stalled invocation never owns the I/O awaited by a later unrelated filter',async()=>{
  let release,entered;
  const reached=new Promise(resolve=>{entered=resolve;});
  const stalled=new Promise(resolve=>{release=resolve;});
  const makeEnv=head=>({DB:{prepare(){throw new Error('fixture stopped');}},MEDIA:{head,async get(key){
    return key.endsWith('listings.json')?{body:new Blob([JSON.stringify({revision:'independent-v175',collectorRevisionV142:'same'})]).stream()}:null;
  }}});
  const request=keyword=>new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'independent-v175',spec:{mode:'building_sale',filters:{keyword}}})});
  const first=privateListingQueryV151(request('first'),makeEnv(()=>{entered();return stalled;}),{}).catch(()=>{});
  await reached;
  let timer;
  try{
    await assert.rejects(Promise.race([
      privateListingQueryV151(request('second'),makeEnv(()=>{throw new Error('second owns its read');}),{}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('blocked by first invocation')),500);})
    ]),/second owns its read/);
  }finally{clearTimeout(timer);release(null);await first;}
});
test('query delta cannot infer removals when complete history is absent or over bound',()=>{
  const state={revision:'b',history:[{revision:'a',changeIds:[]},{revision:'b',changeIds:['one','two']}]};
  assert.deepEqual(queryChangesV151(state,'a'),['one','two']);assert.deepEqual(queryChangesV151(state,'b'),[]);
  assert.throws(()=>queryChangesV151(state,'unknown'));
  assert.throws(()=>queryChangesV151({...state,history:[state.history[0],{...state.history[1],fullReload:true}]},'a'));
  assert.throws(()=>queryChangesV151({...state,history:[state.history[0],{revision:'b',changeIds:Array.from({length:1025},(_,i)=>String(i))}]},'a'));
});
test('wire map projections carry exact identities and display prices without memo, phone or writable raw models',()=>{
  const wire=queryWireV151([{propertyId:'A',key:'legacy-A',memo:'private',landlordPhone:'private',rent:70,thumbnailV8:'photo',queryOriginalIdsV151:[{propertyId:'A',originalId:'ad-A'}]}],'rev');
  assert.equal(wire.completeQuery,true);assert.equal(wire.total,1);
  for(const name of ['memo','landlordPhone','operating_memo','monthly_rent','images','photoPathsV119'])assert.ok(!wire.fields.includes(name));
  assert.equal(wire.cardProjectionV157,true);assert.equal(wire.rows[0][wire.fields.indexOf('thumbnailV8')],'photo');
  assert.equal(wire.grouping,'client-v152');assert.ok(wire.fields.includes('rent'),'Display sorting uses the exact projected price');
  assert.equal(wire.rows[0][wire.fields.indexOf('propertyId')],'A');
  assert.ok(wire.fields.includes('sourceSnapshotKey'),'Only the exact master/source proof can hydrate an editable card');
});
test('an authoritative current prepared view needs no SQL/full snapshot download; stale views never pass',async()=>{
  const reads=[],wire=queryWireV151([{propertyId:'A'}],'r');
  const object=data=>({body:new Blob([JSON.stringify(data)]).stream(),httpMetadata:{},customMetadata:{revision:'r'}});
  const env={DB:{prepare(){throw new Error('SQL must not run');}},MEDIA:{async get(key){reads.push(key);
    return key.endsWith('listings.json')?object({revision:'r'}):object(wire);}}};
  const request=()=>new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'r',spec:{}})});
  const response=await privateListingQueryV151(request(),env,{});assert.equal(response.status,200);assert.deepEqual(await response.json(),wire);
  assert.equal(reads.length,2);assert.ok(reads.every(key=>!key.endsWith('.csv')&&!key.includes('unified-listings')));
  await assert.rejects(privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'old',spec:{}})}),env,{}),/변경/);
});
test('cold default navigation overlaps source metadata with revision lookup and still checks the final revision',async()=>{
  for(const mode of ['lease','building_sale','land_sale']){
    let unblock,heads=0,revisions=0;
    const gate=new Promise(resolve=>{unblock=resolve;});
    const env={DB:{},MEDIA:{
      async head(name){heads++;assert.equal(name,'api-cache/query-view-v346-'+mode+'.json');return {etag:'a',customMetadata:{revision:'r'}};},
      async get(name){
        if(name.endsWith('/listings.json')){
          revisions++;
          if(revisions===1)await gate;
          return {body:new Response(JSON.stringify({revision:revisions===1?'r':'changed'})).body};
        }
        return {body:new Response('unused').body,customMetadata:{revision:'r',sourceEtag:'a'}};
      }
    }};
    const read=privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({
      spec:{mode},resolveCurrentV160:true,navigationOnlyV217:true,compressedNavigationV228:true})}),env,{});
    await new Promise(resolve=>setImmediate(resolve));
    const overlap=heads===1&&revisions===1;
    unblock();
    await assert.rejects(read,{statusCode:409});
    assert.ok(overlap);
    assert.equal(heads,1);assert.equal(revisions,2);
  }
});
test('v217 all markets serve a complete lightweight initial query through the real private handler without SQL or large filter data',async()=>{
  for(const mode of ['lease','building_sale','land_sale']){
    const key='api-cache/query-view-v346-'+mode+'.json',puts=[];
    const wire={...queryWireV151(['A','B'].map(id=>({propertyId:id,sourceSnapshotKey:'sha256-v1:'+'a'.repeat(64),thumbnailV8:'https://image.invalid/'+id+'.jpg'})),'r'),numericCatalogV177:{padding:'x'.repeat(100000)}};
    const data=new Map([[key,{body:JSON.stringify(wire),etag:'source',customMetadata:{revision:'r'}}]]);
    const env={DB:{prepare(){throw Error('No SQL');}},MEDIA:{async head(name){return data.get(name)||null;},async get(name){
      if(name.endsWith('/listings.json'))return {body:new Response('{"revision":"r"}').body};
      const value=data.get(name);return value?{...value,body:new Response(value.body).body}:null;
    },async put(name,body,options){puts.push(name);data.set(name,{body,etag:'derived',customMetadata:options.customMetadata});}}};
    const request=()=>new Request('https://internal.invalid/',{method:'POST',headers:{'x-js-snapshot-mode':'manifest-v128'},body:JSON.stringify({revision:'r',spec:{mode},navigationOnlyV217:true})});
    const response=await privateListingQueryV151(request(),env,{}),nav=await response.json();
    assert.equal(response.status,200);assert.deepEqual(nav.rows,wire.rows);assert.equal(nav.total,2);assert.equal(nav.completeQuery,true);
    assert.equal(nav.numericCatalogV177,undefined);assert.equal(nav.numericCatalogDeferredV217,true);
    assert.deepEqual(puts,[key+'.navigation-v217.json']);
    assert.deepEqual((await(await privateListingQueryV151(request(),env,{})).json()).rows,wire.rows);assert.equal(puts.length,1);
  }
});

test('v228 an unknown saved revision falls back to complete navigation in every market, never the heavy optional catalog',async()=>{
  for(const mode of ['lease','building_sale','land_sale']){
    const key='api-cache/query-view-v346-'+mode+'.json';
    const wire={...queryWireV151([{propertyId:'A',sourceSnapshotKey:'sha256-v1:'+'a'.repeat(64),thumbnailV8:'https://fixture.invalid/1.jpg'}],'r-new'),numericCatalogV177:{padding:'x'.repeat(100000)}};
    const data=new Map([[key,{body:JSON.stringify(wire),etag:'source',customMetadata:{revision:'r-new'}}]]);
    const env={DB:{prepare(){throw Error('No SQL or original catalog');}},MEDIA:{async head(name){return data.get(name)||null;},async get(name){
      if(name.endsWith('/listings.json'))return{body:new Response('{"revision":"r-new","history":[]}').body};
      const value=data.get(name);return value?{...value,body:new Response(value.body).body}:null;
    },async put(name,body,options){data.set(name,{body,etag:'derived',customMetadata:options.customMetadata});}}};
    const response=await privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({resolveCurrentV160:true,
      spec:{mode},since:'r-expired',fields:wire.fields,navigationOnlyV217:true,compressedNavigationV228:true})}),env,{});
    const nav=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
    assert.equal(nav.completeQuery,true);assert.deepEqual(nav.rows,wire.rows);assert.equal(nav.total,1);assert.equal(nav.numericCatalogV177,undefined);
    assert.equal(nav.numericCatalogDeferredV217,true);assert.equal(response.headers.get('content-encoding'),'gzip');
  }
});
test('confirmed condition changes patch only their existing ID without full snapshot reads or a sibling overwrite',async()=>{
  const hash='sha256-v1:'+'a'.repeat(64),changed='sha256-v1:'+'b'.repeat(64),spec=querySpecV151({});
  const packet=queryWireV151(['A','B'].map((id,index)=>({propertyId:id,key:id,address:'서구 용문동 1',sourceSnapshotKey:hash,
    tradeType:'lease',state:'active',rent:100,deposit:1000,premium:0,area:20,sheetRow:index+2,registrationAt:'2026-11-09'})),'before');
  const state={revision:'after',history:[{revision:'before'},{revision:'after',changeIds:['A']}]};
  const env={MEDIA:{get(){throw new Error('Full R2 data must not be read');}},DB:{prepare(){throw new Error('Use exact point read');}}};
  const patched=await patchPreparedQueryV152(env,state,spec,packet,async ids=>({ok:true,requestedIds:ids,missingIds:[],
    items:[{id:'internal-A',property_id:'A',title:'A',address:'서구 용문동 1',room:'지하1층',listing_type:'상가점포',status:'active',
      trade_type:'lease',deposit:1000,monthly_rent:80,premium:0,area_m2:20,source_snapshot_key:changed,registration_at:'2026-11-09'}],
    unified:{ok:true,groups:{A:[{propertyId:'A',originalId:'ad-A',source:'네이버',active:1,deposit:1000,rent:100,premium:0,area:20,
      manualDisplayFields:'monthly_rent,room',room:'지하1층',floor:-1,hasManualRoomOverride:true}]},sourceSnapshotKeys:{A:changed},sourceSnapshotPropertyIds:{A:'A'}}}));
  const rows=patched.rows.map(values=>Object.fromEntries(patched.fields.map((field,index)=>[field,values[index]])));
  assert.equal(patched.revision,'after');assert.equal(rows.find(row=>row.propertyId==='A').rent,80);
  assert.equal(rows.find(row=>row.propertyId==='A').floor,-1);assert.equal(rows.find(row=>row.propertyId==='B').rent,100);
  assert.equal(await patchPreparedQueryV152(env,{revision:'x',history:[{revision:'before'},{revision:'x',changeIds:['NEW']}]},spec,packet,async ids=>({
    ok:true,requestedIds:ids,missingIds:[],items:[{property_id:'NEW',title:'새 매물',address:'서구 용문동 2',room:'1층',listing_type:'상가점포',status:'active',trade_type:'lease',deposit:1000,monthly_rent:80,source_snapshot_key:changed}],
    unified:{ok:true,groups:{NEW:[{propertyId:'NEW',originalId:'new-ad',source:'네이버',active:1,tradeType:'lease',deposit:1000,rent:80}]},sourceSnapshotKeys:{NEW:changed},sourceSnapshotPropertyIds:{NEW:'NEW'}}})),null);
});

test('private media endpoint reuses the canonical prepared selection without querying SQL or loading writable masters',async()=>{
  const hash='sha256-v1:'+'c'.repeat(64),wire=queryWireV151([{propertyId:'A',sourceSnapshotKey:hash,thumbnailV8:'https://photos.invalid/A.jpg',
    querySelectedOriginalIdV152:'original-A',querySelectedPhotoCountV157:4},{propertyId:'B',sourceSnapshotKey:hash}],'r');
  const objects=new Map(),reads=[];
  const object=(value,metadata)=>({body:new Blob([JSON.stringify(value)]).stream(),customMetadata:metadata});
  const env={DB:{prepare(){throw new Error('No SQL or full master read');}},MEDIA:{async get(key){reads.push(key);
    if(objects.has(key)){const saved=objects.get(key);return object(JSON.parse(saved.body),saved.metadata);}
    if(key.endsWith('listings.json'))return object({revision:'r'},{});
    if(key.includes('query-view-v346'))return object(wire,{revision:'r'});return null;
  },async put(key,body,options){objects.set(key,{body,metadata:options.customMetadata});}}};
  const request=()=>new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'r',spec:{},mediaIds:['A']})});
  const first=await privateListingQueryV151(request(),env,{});assert.equal(first.headers.get('x-js-query-schema'),'readonly-media-v159');
  const packet=await first.json();assert.equal(packet.rows.length,1);assert.equal(packet.rows[0][0],'A');assert.equal(packet.rows[0][3],'original-A');
  reads.length=0;assert.equal((await privateListingQueryV151(request(),env,{})).status,200);
  assert.ok(!reads.some(key=>key.includes('query-view-v346')),'Subsequent thumbnail requests use only the small sidecar and revision');
});
test('private conditional refresh sends no catalog for the same revision and exact changed rows with authoritative order otherwise',async()=>{
  const reads=[],hash='sha256-v1:'+'d'.repeat(64),wire=queryWireV151(['A','B'].map((id,index)=>({propertyId:id,sourceSnapshotKey:hash,sheetRow:index+2,rent:id==='A'?80:55})),'new');
  const state={revision:'new',history:[{revision:'old'},{revision:'new',changeIds:['A']}]};
  const env={DB:{prepare(){throw Error('No SQL');}},MEDIA:{async get(key){reads.push(key);const value=key.endsWith('listings.json')?state:wire;
    return {body:new Blob([JSON.stringify(value)]).stream(),customMetadata:{revision:'new'}};}}};
  const request=(since,fields=wire.fields)=>new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'new',spec:{},since,fields})});
  const same=await privateListingQueryV151(request('new'),env,{});assert.equal(same.headers.get('x-js-query-schema'),'readonly-delta-v160');
  assert.equal((await same.json()).unchanged,true);assert.ok(reads.every(key=>key.endsWith('listings.json')));
  assert.equal(reads.length,1,'The bridge verifies this same authoritative revision after the private no-change response');
  const changed=await (await privateListingQueryV151(request('old'),env,{})).json();assert.equal(changed.rows.length,1);assert.equal(changed.rows[0][wire.fields.indexOf('propertyId')],'A');
  assert.deepEqual(changed.order,[['A',2],['B',3]]);
  assert.equal((await privateListingQueryV151(request('new',['propertyId']),env,{})).headers.get('x-js-query-schema'),'readonly-v152');
});


test('the short change set reaches past the shared history through the kept record, and only when asked for',async()=>{
  const hash='sha256-v1:'+'d'.repeat(64),wire=queryWireV151(['M-aaaaaa1','M-bbbbbb2'].map((id,index)=>({propertyId:id,sourceSnapshotKey:hash,sheetRow:index+2,rent:55})),'r9');
  const state={revision:'r9',history:[{revision:'r8',changeIds:[]},{revision:'r9',changeIds:['M-aaaaaa1']}]},kept={version:400,entries:[{revision:'r1',changeIds:[]},{revision:'r8',changeIds:['M-bbbbbb2']}]};
  const env={DB:{prepare(){throw Error('No SQL');}},MEDIA:{async get(key){const value=key.endsWith('listings.json')?state:key.includes('query-journal-v400')?kept:wire;
    return {etag:'e',body:new Blob([JSON.stringify(value)]).stream(),customMetadata:{revision:'r9'}};}}};
  const ask=async(since,more={})=>(await privateListingQueryV151(new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision:'r9',spec:{},since,fields:wire.fields,...more})}),env,{})).json();
  const near=await ask('r8',{compactDeltaV400:true});assert.equal(near.orderV400.ids,'aaaaa1\nbbbbb2');assert.deepEqual(near.orderV400.rows,[2,1]);assert.equal(near.orderV400.content,undefined);
  const far=await ask('r1',{compactDeltaV400:true});assert.deepEqual(far.changedIds,['M-bbbbbb2','M-aaaaaa1']);assert.equal(typeof far.orderV400.content,'number');assert.equal(far.contentRows,undefined);
  assert.equal((await ask('r1')).completeQuery,true);assert.equal((await ask('r0',{compactDeltaV400:true})).completeQuery,true);
  assert.deepEqual((await ask('r8')).order,[['M-aaaaaa1',2],['M-bbbbbb2',3]]);
});

test('v244 pre-fix broad parcel responses never replay from older custom caches in any market',async()=>{
 for(const mode of ['building_sale','lease','land_sale']){
  const spec=querySpecV151({mode,filters:{keyword:'56-29'}}),revision='parcel-cache-v244-'+mode;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(spec))));
  const hash=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join(''),oldKey='api-cache/query-custom-v184-'+mode+'-'+(digest[0]%4)+'.json',reads=[];
  const object=(value,meta={})=>({body:new Blob([JSON.stringify(value)]).stream(),customMetadata:meta});
  const env={DB:{prepare(){throw Error('fresh parcel query required');}},MEDIA:{async head(key){if(key==='api-cache/query-view-v346-'+mode+'.json')return null;throw Error('fresh parcel query required');},async get(key){
   reads.push(key);if(key.endsWith('listings.json'))return object({revision});
   if(key===oldKey)return object({ok:true,marker:'old-broad-parcel-cache'},{revision,queryHash:hash});return null;
  }}};
  const request=new Request('https://internal.invalid/',{method:'POST',body:JSON.stringify({revision,spec})});
  await assert.rejects(privateListingQueryV151(request,env,{}),/fresh parcel query required/);
  assert.ok(reads.some(key=>key.startsWith('api-cache/query-custom-v346-parcel-')));assert.ok(!reads.includes(oldKey));
 }
});
