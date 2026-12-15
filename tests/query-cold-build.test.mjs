import test from 'node:test';
import assert from 'node:assert/strict';
import {buildQueryRuntimeV151} from '../tools/build-query-runtime-v151.mjs';
import {queryBridgeV152} from '../cloudflare/src/query-bridge-v152.js';
import {querySourceV152} from '../cloudflare/src/query-source-v152.js';
import {preparedQuerySheetV175} from '../cloudflare/src/query-sheet-v175.js';

await buildQueryRuntimeV151();
const {default:worker,queryWireV151}=await import('../cloudflare/src/query-worker-v151.js');
const proof='sha256-v1:'+'b'.repeat(64);
const original={ok:true,format:'expanded-v2',groups:{A:[{propertyId:'A',originalId:'AD-A',images:['photo.jpg']}]},
  sourceSnapshotKeys:{A:proof},sourceSnapshotPropertyIds:{A:'A'}};
const sourceKey='api-cache/query-metadata-v346-lease.json';
const object=(data,etag,customMetadata={})=>({etag,customMetadata,body:new Response(JSON.stringify(data)).body});

for(const published of [true,false]){
  test('a cold metadata replacement is retried once and '+(published?'returns only the new verified view':'reports persistent contention'),async()=>{
    let attempts=0,reads=0;
    const state=()=>({revision:'r'+attempts,collectorRevisionV142:'epoch'});
    const MEDIA={
      async head(key){
        assert.equal(key,sourceKey);
        return {customMetadata:state()};
      },
      async get(key){
        if(key.endsWith('/listings.json'))return object(state());
        if(key===sourceKey)return object(original,'version-'+(++reads),{...state(),queryMetadataV152:'1'});
        if(key==='api-cache/query-view-v346-lease.json'&&published&&attempts===2){
          return object(queryWireV151([{propertyId:'NEW',sourceSnapshotKey:proof}],'r2'),'ready',state());
        }
        return null;
      }
    };
    const proxy={JS_QUERY_ENABLED:'1',LISTING_QUERY:{fetch(request){
      attempts++;
      return worker.fetch(request,{DB:{},MEDIA},{});
    }}};
    const response=await queryBridgeV152(proxy,{action:'listingQuery'},async()=>({revision:'r2'}));
    assert.equal(attempts,2);
    assert.equal(response.status,published?200:409);
    const data=await response.json();
    if(!published){assert.equal(data.ok,false);assert.equal(data.rows,undefined);return;}
    assert.equal(data.revision,'r2');
    assert.equal(data.rows[0][data.fields.indexOf('propertyId')],'NEW');
    assert.equal(response.headers.get('cache-control'),'private, no-store');
  });
}

function raceBucket() {
  const stats={aborted:0,completed:0,metadataWrites:0};
  const bucket={
    async get(){return null;},
    async put(){stats.metadataWrites++;},
    async head(){return {etag:'source'};},
    async createMultipartUpload(){return {
      async uploadPart(){return {partNumber:1,etag:'part'};},
      async complete(){stats.completed++;return {etag:'mine'};},
      async abort(){stats.aborted++;}
    };}
  };
  return {bucket,stats};
}

test('a rejected manifest write requires a verified winner for the very same source',async()=>{
  for(const winnerEtag of ['source','older',null]){
    const {bucket}=raceBucket();
    const load=()=>object(original,'source',{queryMetadataV152:'1'});
    bucket.get=async key=>key===sourceKey?load():null;
    bucket.put=async()=>{throw new Error('manifest failed');};
    bucket.head=async()=>winnerEtag?{customMetadata:{sourceEtag:winnerEtag}}:null;
    const pending=querySourceV152(bucket,'lease',sourceKey,load());
    if(winnerEtag==='source'){
      const result=await pending;
      assert.deepEqual(await new Response(result.stream).json(),original);
      assert.equal(result.metadata.sourceSnapshotKeys.A,proof);
    }else await assert.rejects(pending,/manifest failed/);
  }
});

test('concurrent index creation uses a winning pair only for the exact original and matching ETags',async()=>{
  for(const race of ['same','changed','subset','unpaired','identical-bytes']){
    const {bucket,stats}=raceBucket();
    const winner={...original,groups:{A:[{propertyId:'A',originalId:'AD-A',thumbnail:'photo.jpg'}]}};
    const sourceEtag=race==='changed'?'older':'source',subsetHash=race==='subset'?'wrong':'';
    bucket.get=async key=>{
      if(!stats.completed)return null;
      if(key.endsWith('.meta'))return object({...original,groups:{A:null}},'meta',
        {sourceEtag,subsetHash,indexEtag:race==='unpaired'?'older-index':'other'});
      if(race==='identical-bytes')return object(winner,'mine',{sourceEtag:'older',subsetHash});
      return object(winner,'other',{sourceEtag,subsetHash});
    };
    const pending=querySourceV152(bucket,'all','source-key',object(original,'source'),row=>row.images[0]);
    if(race==='same'){
      const result=await pending;
      assert.deepEqual(await new Response(result.stream).json(),winner);
      assert.equal(result.metadata.sourceSnapshotKeys.A,proof);
    }else await assert.rejects(pending,{statusCode:409});
    assert.equal(stats.metadataWrites,0,'do not overwrite a new manifest with a superseded index');
    assert.equal(stats.completed,1);
  }
});

test('changing a master CSV during preparation fails as a revision race and aborts the pending upload',async()=>{
  const {bucket,stats}=raceBucket();
  bucket.head=async()=>({etag:'new'});
  const source={body:new Response('header\nentry\n').body,etag:'source'};
  const helper={csvRecordV175:value=>({queryCsvFieldsV175:[value]})};
  await assert.rejects(preparedQuerySheetV175(bucket,'sheet',source,helper),{statusCode:409});
  assert.equal(stats.aborted,1);
  assert.equal(stats.completed,0);
});

test('failed multipart upload releases a backpressured compact sheet writer and leaves the cache uncommitted',{timeout:3000},async t=>{
  // Identity transform gives deterministic backpressure before the producer
  // finishes, without allocating a multi-megabyte incompressible CSV.
  const native=globalThis.CompressionStream;
  globalThis.CompressionStream=class extends TransformStream {constructor(){super();}};
  t.after(()=>{globalThis.CompressionStream=native;});
  const {bucket,stats}=raceBucket();
  const multipart=bucket.createMultipartUpload;
  bucket.createMultipartUpload=async()=>{
    const upload=await multipart();
    upload.uploadPart=async()=>{throw new Error('part rejected');};
    return upload;
  };
  const source={body:new Response('header\n'+'row\n'.repeat(115)).body,etag:'source'};
  const value='x'.repeat(64*1024);
  const helper={csvRecordV175:()=>({queryCsvFieldsV175:[value]})};
  await assert.rejects(preparedQuerySheetV175(bucket,'sheet',source,helper),/part rejected/);
  assert.equal(stats.aborted,1);
  assert.equal(stats.completed,0);
});
