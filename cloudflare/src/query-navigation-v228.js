// A derived *complete* navigation, compressed before a visitor needs it.
// No private response is put in a public HTTP/SW cache. Retain only completed
// bounded bytes, never a request's Promise/stream across Worker invocations.
import {preparedNavigationV217} from './query-navigation-v217.js';
const buckets=new WeakMap(),MAX_BYTES=8*1024*1024;
function memory(bucket){let cache=buckets.get(bucket);if(!cache){cache={entries:new Map(),bytes:0};buckets.set(bucket,cache);}return cache;}
function remember(bucket,key,revision,etag,bytes){
  if(bytes.byteLength>MAX_BYTES)return;
  const cache=memory(bucket),old=cache.entries.get(key);
  if(old)cache.bytes-=old.bytes.byteLength;
  cache.entries.delete(key);cache.entries.set(key,{revision,etag,bytes});cache.bytes+=bytes.byteLength;
  while(cache.bytes>MAX_BYTES||cache.entries.size>3){const first=cache.entries.keys().next().value;cache.bytes-=cache.entries.get(first).bytes.byteLength;cache.entries.delete(first);}
}
function response(bytes,headers){return new Response(bytes,{headers:{...headers,'content-encoding':'gzip','x-js-data-encoding':'stored-navigation-gzip-v228'},encodeBody:'manual'});}
// Forward each R2 chunk under the reader's backpressure. Only the finished copy
// enters the isolate cache. A tee could buffer a second, unbounded response.
function cacheOnComplete({body,size},save){
  if(!Number.isSafeInteger(size)||size<=0||size>MAX_BYTES)return body;
  const reader=body.getReader(),copy=new Uint8Array(size);
  let offset=0,canceled=false;
  return new ReadableStream({
    async pull(controller){
      try{
        const {done,value}=await reader.read();
        if(canceled)return;
        if(done){
          if(offset!==size)throw Error('Incomplete navigation object');
          reader.releaseLock();save(copy.buffer);controller.close();
          return;
        }
        copy.set(value,offset);offset+=value.byteLength;
        controller.enqueue(value);
      }catch(error){
        if(!canceled){controller.error(error);await reader.cancel().catch(()=>{});reader.releaseLock();}
      }
    },
    async cancel(reason){
      canceled=true;
      try{await reader.cancel(reason);}finally{reader.releaseLock();}
    }
  });
}
export async function preparedNavigationV228(options){
  const {env,key,revision,headers,context}=options,bucket=env.MEDIA,target=key+'.navigation-v228.gz';
  const cached=memory(bucket).entries.get(key);
  // Fetch speculatively only on a cold miss. Never bypass the source check on
  // a memory hit, nor leave a speculative body open if that check fails.
  const cold=cached?.revision!==revision;
  // If the hint raced a revision change or was unavailable, repeat the
  // authoritative HEAD. An ETag match and the caller's final check still apply.
  const sourceCheck=options.sourceHint
    ?options.sourceHint.then(value=>value?.customMetadata?.revision===revision&&value.etag?value:bucket.head(key))
    :bucket.head(key);
  const [head,read]=await Promise.allSettled([sourceCheck,cold?bucket.get(target):null]);
  if(head.status==='rejected'){
    await read.value?.body?.cancel().catch(()=>{});
    throw head.reason;
  }
  const source=head.value;
  let prepared=read.value;
  if(source?.customMetadata?.revision===revision){
    if(!source.etag){
      await prepared?.body?.cancel();
      throw Object.assign(new Error('초기 목록 전송 기준을 확인하지 못했습니다.'),{statusCode:409});
    }
    if(!cold&&cached.etag===source.etag)return response(cached.bytes,headers);
    if(read.status==='rejected')throw read.reason;
    if(!cold)prepared=await bucket.get(target);
    if(prepared?.body&&prepared.customMetadata?.revision===revision&&prepared.customMetadata.sourceEtag===source.etag){
      const save=bytes=>{
        // A faster request may have installed a newer revision during transfer.
        const current=memory(bucket).entries.get(key);
        if(!current||current===cached)remember(bucket,key,revision,source.etag,bytes);
      };
      // The scheduled warm pass cancels the response without consuming it.
      if(context===null&&(prepared.size??0)<=MAX_BYTES){
        const bytes=await new Response(prepared.body).arrayBuffer();
        if(prepared.size!=null&&prepared.size!==bytes.byteLength)throw Error('Incomplete navigation object');
        save(bytes);return response(bytes,headers);
      }
      return response(cacheOnComplete(prepared,save),headers);
    }
  }
  await prepared?.body?.cancel();
  // Keep the original, proven row/schema/proof validation. Neither rows nor
  // conditions/photos are dropped to make a small first page look complete.
  const plain=await preparedNavigationV217(options);if(!plain.ok)return plain;
  const before=await bucket.head(key);
  if(!before?.etag||before.customMetadata?.revision!==revision){await plain.body?.cancel();throw Object.assign(new Error('초기 목록 전송 기준이 변경되었습니다.'),{statusCode:409});}
  const bytes=await new Response(plain.body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const after=await bucket.head(key);
  if(after?.etag!==before.etag||after.customMetadata?.revision!==revision)throw Object.assign(new Error('초기 목록 압축 중 자료가 변경되었습니다.'),{statusCode:409});
  remember(bucket,key,revision,before.etag,bytes);
  const save=bucket.put(target,bytes,{httpMetadata:{contentType:'application/json; charset=utf-8',contentEncoding:'gzip'},customMetadata:{revision,sourceEtag:before.etag}});
  if(context?.waitUntil)context.waitUntil(save);else await save;
  return response(bytes,headers);
}
