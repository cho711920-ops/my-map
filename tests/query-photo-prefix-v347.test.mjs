import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setImmediate as tick} from 'node:timers/promises';

const source=['query-collection-v152','data-access-v6'].map(name=>readFileSync('js/'+name+'.js','utf8')).join('\n');
const packet={ok:true,version:152,grouping:'client-v152',revision:'r1',completeQuery:true,cardProjectionV157:true,total:200,
  fields:['propertyId','sourceSnapshotKey','querySelectedOriginalIdV152','thumbnailV8','querySelectedPhotoCountV157','name'],
  rows:Array.from({length:200},(_,i)=>['p'+i,'sha256-v1:'+'a'.repeat(64),'ad'+i,'https://landthumb-phinf.pstatic.net/p'+i+'.jpg',1,'대전 매물'+'a'.repeat(210)])};
const bytes=new TextEncoder().encode(JSON.stringify(packet));
function receiver(headers){
  let stream;
  const window={Response,TransformStream,AbortController,fetch:async()=>new Response(new ReadableStream({start(controller){stream=controller;}}),
    {headers:{'x-js-query-revision-v152':'r1','x-js-query-schema':'readonly-v152',...headers}})};
  runInNewContext(source,{window,URL,URLSearchParams,AbortController,TextDecoder,Uint8Array,console});
  return {read:window.JSDataAccessV6.read,parse:window.JSQueryCollectionV152.photoHintsV347,
    write(chunk){stream.enqueue(chunk);},close(){stream.close();}};
}

test('a split navigation warms only the first six photo hints while the full JSON is still unavailable',async()=>{
  const target=receiver();let hints=[],finished=false;
  const read=target.read('listingQuery',{navigation:'228',spec:'{"mode":"lease"}'},{photoHintV347(chunk,revision){
    hints.push(...target.parse(chunk,revision));
  }}).then(value=>{finished=true;return value;});
  await tick();target.write(bytes.slice(0,113));target.write(bytes.slice(113,40000));await tick();
  assert.equal(finished,false);
  assert.deepEqual(hints.map(row=>row.propertyId),['p0','p1','p2','p3','p4','p5']);
  assert.deepEqual(Object.keys(hints[0]),['propertyId','sourceSnapshotKey','querySelectedOriginalIdV152','thumbnailV8']);
  target.write(bytes.slice(40000));target.close();assert.deepEqual(await read,packet);
  assert.equal(hints.length,6);
});

test('mismatched revision, an incomplete prefix or an invalid proof is not an image hint',()=>{
  const {parse}=receiver();
  assert.equal(parse(bytes.slice(0,32768),'r2').length,0);
  assert.equal(parse(bytes.slice(0,5000),'r1').length,0);
  const broken=new TextEncoder().encode(JSON.stringify(packet).replace('sha256-v1:','xxxxxxxxx:'));
  assert.throws(()=>parse(broken.slice(0,32768),'r1'),{code:'QUERY_RESPONSE'});
});

test('bad hints cannot reject a complete response or turn a truncated transport into a successful listing',async()=>{
  for(const truncate of [false,true]){
    const target=receiver();let attempts=0;
    const read=target.read('listingQuery',{navigation:'228'},{photoHintV347(){attempts++;throw Error('bad hint');}});
    await tick();target.write(truncate?bytes.slice(0,37000):bytes);target.close();
    if(truncate)await assert.rejects(read,{name:'DataResponseError',retryable:true});else assert.deepEqual(await read,packet);
    assert.equal(attempts,1);
  }
});

test('deltas, unrecognized schema and other queries never send speculative image requests',async()=>{
  for(const [params,headers] of [[{since:'r0',navigation:'228'},{}],[{navigation:'228'},{'x-js-query-schema':'readonly-delta-v160'}],[{},{}]]){
    const target=receiver(headers);let calls=0;
    const read=target.read('listingQuery',params,{photoHintV347(){calls++;}});
    await tick();target.write(bytes);target.close();assert.deepEqual(await read,packet);assert.equal(calls,0);
  }
});
