import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {preparedNavigationV228} from '../cloudflare/src/query-navigation-v228.js';

const bytes=gzipSync(JSON.stringify({ok:true,completeQuery:true,rows:[['A','photo.jpg']]}));
function fixture(){
  const source={etag:'e1',customMetadata:{revision:'r1'}};
  const stats={reads:0,cancels:0};
  const stored=(body=new Response(bytes).body)=>({body,size:bytes.length,customMetadata:{revision:'r1',sourceEtag:source.etag}});
  const bucket={async head(){return {...source};},async get(name){
    assert.equal(name,'view.navigation-v228.gz');
    stats.reads++;
    return stored();
  }};
  function pending(){
    let writer;
    const body=new ReadableStream({start(controller){writer=controller;controller.enqueue(bytes.subarray(0,8));},
      cancel(){stats.cancels++;}});
    const normal=bucket.get;
    bucket.get=async function(){stats.reads++;bucket.get=normal;return stored(body);};
    return writer;
  }
  const invoke=(context={})=>preparedNavigationV228({env:{MEDIA:bucket},key:'view',revision:'r1',headers:{'x-js-query-revision-v152':'r1'},context,
    loadFull:()=>assert.fail('a verified object must not trigger an inventory rebuild')});
  return {bucket,invoke,pending,source,stats};
}
const verify=async response=>assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);

test('cold gzip overlaps HEAD and GET but releases no bytes until the source is verified, then streams before EOF',{timeout:3000},async()=>{
  const {bucket,invoke,pending,source,stats}=fixture(),writer=pending();
  let release,opened=false;
  bucket.head=()=>new Promise(resolve=>{release=()=>resolve(source);});
  const request=invoke().then(result=>{opened=true;return result;});
  await nextTurn();
  assert.equal(stats.reads,1);
  assert.equal(opened,false);
  release();
  await nextTurn();
  assert.equal(opened,true);
  const response=await request;
  assert.equal(response.headers.get('content-encoding'),'gzip');
  assert.equal(response.headers.get('x-js-query-revision-v152'),'r1');
  const reader=response.body.getReader();
  const first=await reader.read();
  assert.deepEqual(Buffer.from(first.value),bytes.subarray(0,8));
  writer.enqueue(bytes.subarray(8));writer.close();
  assert.deepEqual(Buffer.from((await reader.read()).value),bytes.subarray(8));
  assert.ok((await reader.read()).done);
  bucket.head=async()=>source;
  await verify(await invoke());
  assert.equal(stats.reads,1,'completed bytes are reusable after a fresh source check');
  source.etag='e2';
  await verify(await invoke());
  assert.equal(stats.reads,2,'replacing the source invalidates completed bytes');
});

test('a second request does not borrow stalled I/O, and canceling the first releases its reader',{timeout:3000},async()=>{
  const {invoke,stats,pending}=fixture();pending();
  const first=await invoke();
  await verify(await invoke());
  assert.equal(stats.reads,2);
  await first.body.cancel();
  assert.equal(stats.cancels,1);
  await verify(await invoke());
  assert.equal(stats.reads,2);
});

test('a late response must not evict a more recent source from the cache',{timeout:3000},async()=>{
  const {invoke,stats,pending,source}=fixture(),writer=pending();
  const first=await invoke();
  source.etag='e2';
  await verify(await invoke());
  writer.enqueue(bytes.subarray(8));writer.close();
  await verify(first);
  await verify(await invoke());
  assert.equal(stats.reads,2);
});

test('a truncated or failed prepared stream cannot be reused as a complete view',{timeout:3000},async()=>{
  for(const failure of ['truncated','disconnected']){
    const {invoke,pending,stats}=fixture(),writer=pending();
    const response=await invoke();
    if(failure==='truncated')writer.close();else writer.error(new Error('disconnected'));
    await assert.rejects(response.arrayBuffer());
    await verify(await invoke());
    assert.equal(stats.reads,2);
  }
});

test('failed source check discards the speculative body and preserves the original failure',async()=>{
  const {invoke,pending,bucket,stats}=fixture();pending();
  bucket.head=async()=>{throw new Error('HEAD failed');};
  await assert.rejects(invoke(),/HEAD failed/);
  assert.equal(stats.cancels,1);
});

test('a same-revision source with no ETag cannot authorize a derived object with no source ETag',async()=>{
  const {invoke,pending,source,stats}=fixture();
  delete source.etag;pending();
  await assert.rejects(invoke(),{statusCode:409});
  assert.equal(stats.cancels,1);
});

test('scheduled warming still retains complete bytes even though the worker cancels the response',async()=>{
  const {invoke,stats}=fixture();
  await (await invoke(null)).body.cancel();
  await verify(await invoke());
  assert.equal(stats.reads,1);
});
