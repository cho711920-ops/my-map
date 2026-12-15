import {readQueryOriginalsV151,queryOriginalReducerV151} from './query-stream-v151.js';

const PART=5*1024*1024;
function content(object){return object.httpMetadata?.contentEncoding==='gzip'?object.body.pipeThrough(new DecompressionStream('gzip')):object.body;}
const changed=message=>Object.assign(new Error(message),{statusCode:409});
function matchesIndex(index,indexEtag,sourceEtag,subsetHash){
  return index?.body&&indexEtag&&index.etag===indexEtag&&index.customMetadata?.sourceEtag===sourceEtag&&
    String(index.customMetadata?.subsetHash||'')===subsetHash;
}

// Builders for different markets can finish against the same index key.
// Never pair the losing manifest with another writer's rows.
async function preparedIndex(bucket,key,sourceEtag,subsetHash){
  const saved=await bucket.get(key+'.meta'),meta=saved?.customMetadata;
  if(!sourceEtag||!meta?.indexEtag||meta.sourceEtag!==sourceEtag||String(meta.subsetHash||'')!==subsetHash){
    await saved?.body?.cancel();return null;
  }
  const metadata=await new Response(saved.body).json(),index=await bucket.get(key);
  if(matchesIndex(index,meta.indexEtag,sourceEtag,subsetHash))return {metadata,stream:index.body};
  await index?.body?.cancel();return null;
}

// Derive a bounded photo-free index from the published snapshot, without
// another D1/source scan. Both ETags bind its identity manifest to its rows.
export async function querySourceV152(bucket,scope,sourceKey,source,firstThumbnail,includeIds=null){
  if(!includeIds&&scope!=='all'&&source.customMetadata?.queryMetadataV152==='1'){
    const manifestKey=sourceKey+'.manifest',saved=await bucket.get(manifestKey);
    if(saved?.customMetadata?.sourceEtag===source.etag)return {metadata:await new Response(saved.body).json(),stream:content(source)};
    await saved?.body?.cancel();
    const metadata=await readQueryOriginalsV151(content(source),{onGroup:()=>null});
    const current=await bucket.get(sourceKey);
    if(current?.etag!==source.etag){await current?.body?.cancel();throw changed('검색 자료가 갱신되었습니다.');}
    try{
      await bucket.put(manifestKey,JSON.stringify(metadata),{customMetadata:{sourceEtag:source.etag},httpMetadata:{contentType:'application/json; charset=utf-8'}});
    }catch(error){
      // A competing build may have published the same manifest already.
      const published=await bucket.head(manifestKey).catch(()=>null);
      if(published?.customMetadata?.sourceEtag!==source.etag){await current.body.cancel();throw error;}
    }
    return {metadata,stream:content(current)};
  }
  const key=includeIds?'api-cache/query-numeric-v176-building_sale.json':'api-cache/query-original-index-v175-'+scope+'.json',metaKey=key+'.meta';
  const subsetHash=includeIds?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode([...includeIds].sort().join('\n')))),byte=>byte.toString(16).padStart(2,'0')).join(''):'';
  const prepared=await preparedIndex(bucket,key,source.etag,subsetHash);
  if(prepared){await source.body.cancel();return prepared;}
  let parentMetadata=null;
  if(includeIds){const full=await querySourceV152(bucket,scope,sourceKey,source,firstThumbnail);parentMetadata=full.metadata;source={body:full.stream,etag:source.etag};}
  const upload=await bucket.createMultipartUpload(key,{httpMetadata:{contentType:'application/json; charset=utf-8'},customMetadata:{sourceEtag:source.etag,subsetHash}});
  const encoder=new TextEncoder(),reduce=queryOriginalReducerV151(firstThumbnail),parts=[];
  let chunks=[],size=0,first=true,header=false,fields=null,publishing=false,committed=false;
  function emit(value){const bytes=encoder.encode(value);chunks.push(bytes);size+=bytes.length;}
  async function flush(final=false){
    if(size<PART&&!final)return;
    let bytes=new Uint8Array(size),offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    chunks=[];size=0;
    while(bytes.length>=PART||final&&bytes.length){
      const count=bytes.length>=PART?PART:bytes.length;
      parts.push(await upload.uploadPart(parts.length+1,bytes.slice(0,count)));bytes=bytes.slice(count);
    }
    if(bytes.length){chunks=[bytes];size=bytes.length;}
  }
  try{
    const metadata=await readQueryOriginalsV151(content(source),{onGroup(rows,id,root){
      if(!header){
        if(/^compact-v\d+$/.test(root.format||''))fields=[...new Set(root.fields.filter(name=>!['propertyId','photoPathsV119','images'].includes(name)).concat('thumbnail'))];
        emit('{"ok":true,"format":'+JSON.stringify(fields?'compact-v3':'expanded-v2')+(fields?',"fields":'+JSON.stringify(fields):'')+',"groups":{');header=true;
      }
      if(includeIds&&!includeIds.has(parentMetadata.sourceSnapshotPropertyIds[id]))return null;
      const reduced=reduce(rows,id,root),encoded=fields?reduced.map(row=>fields.map(field=>row[field]??null)):reduced;
      emit((first?'':',')+JSON.stringify(id)+':'+JSON.stringify(encoded));first=false;return null;
    },onProgress:()=>flush()});
    if(includeIds){
      const kept=new Set(Object.keys(metadata.groups).filter(id=>includeIds.has(metadata.sourceSnapshotPropertyIds[id])));
      for(const name of ['groups','sourceSearchIds','sourceSnapshotKeys','sourceSnapshotPropertyIds'])
        metadata[name]=Object.fromEntries(Object.entries(metadata[name]||{}).filter(([id])=>kept.has(id)));
    }
    if(!header)emit('{"ok":true,"format":"expanded-v2","groups":{');
    emit('}');
    for(const name of ['sourceSearchIds','sourceSnapshotKeys','sourceSnapshotPropertyIds'])emit(','+JSON.stringify(name)+':'+JSON.stringify(metadata[name]||{}));
    emit('}');await flush(true);
    const current=await bucket.head(sourceKey);
    if(current?.etag!==source.etag)throw changed('검색 자료 준비 중 원본 파일이 갱신되었습니다.');
    publishing=true;
    const completed=await upload.complete(parts);
    committed=true;
    const index=await bucket.get(key);
    if(!matchesIndex(index,completed.etag,source.etag,subsetHash)){await index?.body?.cancel();throw changed('검색 자료가 동시에 교체되었습니다.');}
    try{
      await bucket.put(metaKey,JSON.stringify(metadata),{httpMetadata:{contentType:'application/json; charset=utf-8'},
        customMetadata:{sourceEtag:source.etag,indexEtag:completed.etag,subsetHash}});
    }catch(error){await index.body.cancel();throw error;}
    return {metadata,stream:index.body};
  }catch(error){
    if(!committed)await upload.abort().catch(()=>{});
    if(publishing){
      const winner=await preparedIndex(bucket,key,source.etag,subsetHash);
      if(winner)return winner;
    }
    throw error;
  }
}
