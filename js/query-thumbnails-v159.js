/* Bounded, account/proof/photo-bound image nodes. No writable listing cache. */
(function(global){
  'use strict';
  var pool=new Map(),queue=[],active=0,account='',generation=0,adopted=new WeakMap();
  function owner(){return String(global.JSAuthenticatedAccountEmail||'').trim().toLowerCase();}
  function small(){return global.innerWidth<=768;}
  function discard(entry){if(!entry.taken){entry.image.removeAttribute('src');entry.cancel?.();}}
  function clear(){generation++;var entries=Array.from(pool.values());pool.clear();queue=[];adopted=new WeakMap();entries.forEach(discard);account=owner();}
  function descriptor(item){return global.JSUnifiedListingsV8?.thumbnailDescriptorV159?.(item);}
  function key(item,photo){return JSON.stringify([owner(),item.propertyId,item.sourceSnapshotKey||'',photo.originalId||'',photo.url,photo.source,photo.cover||'']);}
  function saveData(){return global.navigator?.connection?.saveData||/^(?:slow-)?2g$/.test(global.navigator?.connection?.effectiveType||'');}
  // The authenticated query can finish before the card script. Only warm
  // known public photo hosts. The real card descriptor must still match at take().
  function earlyPhoto(item){
    var source=item?.thumbnailV8,originalId=item?.querySelectedOriginalIdV152;
    if(!item?.propertyId||!/^sha256-v1:[a-f0-9]{64}$/.test(item.sourceSnapshotKey)||
        typeof source!=='string'||!source||source.length>8000||!originalId)return null;
    var parsed;
    try{parsed=new URL(source);}catch{return null;}
    if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.port||
        !/^(?:img\.kr\.gcp-karroter\.net|dnvefa72aowie\.cloudfront\.net|landthumb-phinf\.pstatic\.net|file1\.gongsilbox\.com)$/.test(parsed.hostname))return null;
    // Match thumbnailDisplayImageUrlV69 exactly, retaining the saved URL for recovery.
    var url=source,size=parsed.searchParams.get('s')||'';
    if(/^(?:img\.kr\.gcp-karroter\.net|dnvefa72aowie\.cloudfront\.net)$/.test(parsed.hostname)&&
        /^\d+x\d+$/.test(size)&&Math.max(...size.split('x').map(Number))>320){
      parsed.searchParams.set('s','320x320');parsed.searchParams.set('q','80');url=parsed.toString();
    }
    return {url,source,originalId};
  }
  function early(items){
    if(!owner()||saveData()||!Array.isArray(items))return;
    var photos=new Map(),limit=small()?2:3;
    for(var item of items.slice(0,small()?4:6)){
      var photo=earlyPhoto(item);
      if(photo)photos.set(item,photo);
      if(photos.size>=limit)break;
    }
    if(photos.size)prefetch(Array.from(photos.keys()),{limit},photos);
  }
  function trim(){
    var max=small()?12:24,pixels=0;pool.forEach(function(entry){pixels+=entry.pixels||0;});
    for(var entry of pool.values()){
      if(pool.size<=max&&pixels<=(small()?6000000:12000000))break;
      pool.delete(entry.key);pixels-=entry.pixels||0;discard(entry);
    }
  }
  function pump(){while(active<3&&queue.length){var entry=queue.shift();if(pool.get(entry.key)===entry&&entry.state==='queued')start(entry);}}
  function start(entry){
    if(entry.state!=='queued')return;entry.state='loading';active++;
    var settled=false;
    function finish(ok){if(settled)return;settled=true;active--;entry.state=ok?'loaded':'error';
      if(ok){entry.pixels=(entry.image.naturalWidth||0)*(entry.image.naturalHeight||0);
        var decoded=typeof entry.image.decode==='function'?entry.image.decode():Promise.resolve();
        decoded.then(function(){if(entry.generation!==generation||entry.image.getAttribute('src')!==entry.photo.url)return;entry.state='decoded';entry.image.dataset.thumbnailDecodedV159='true';measure();trim();},function(){});
      }else if(!entry.taken)pool.delete(entry.key);
      trim();pump();
    }
    entry.cancel=function(){finish(false);};
    entry.image.addEventListener('load',function(){finish(true);},{once:true});entry.image.addEventListener('error',function(){finish(false);},{once:true});
    entry.image.src=entry.photo.url;
  }
  function prefetch(items,settings,earlyPhotos){
    settings=settings||{};if(!owner()||typeof global.Image!=='function')return;
    if(account!==owner())clear();
    if(settings.background&&saveData())return;
    var limit=settings.limit||(small()?8:12);
    if(settings.replaceBackground){
      var wanted=new Set((items||[]).slice(0,limit).map(function(item){var photo=descriptor(item);return photo?.url?key(item,photo):'';}));
      var obsolete=Array.from(pool.values()).filter(function(entry){return entry.background&&entry.state!=='decoded'&&!wanted.has(entry.key);});
      obsolete.forEach(function(entry){pool.delete(entry.key);});obsolete.forEach(discard);
    }
    // Media reconciliation can run after take() has transferred ownership to
    // the list. Do not allocate and decode a second copy of the same image.
    var foreground=[],displayed=new Set();
    document.getElementById?.('list')?.querySelectorAll('.unified-thumb-v8 img').forEach(function(image){
      var binding=adopted.get(image);
      if(binding&&image.isConnected&&!image._jsThumbnailFailedV8144&&image.getAttribute('src')===binding.url)displayed.add(binding.id);
    });
    (items||[]).slice(0,limit).forEach(function(item){
      var photo=earlyPhotos?earlyPhotos.get(item):descriptor(item);if(!photo?.url||!item.sourceSnapshotKey)return;
      var id=key(item,photo),existing=pool.get(id);
      if(displayed.has(id))return;
      if(existing){
        if(!settings.background){
          existing.background=false;existing.image.fetchPriority='high';
          if(existing.state==='queued')foreground.push(existing);
        }
        return;
      }
      var image=new global.Image();image.decoding='async';image.referrerPolicy='no-referrer';image.fetchPriority=settings.background?'low':'high';
      image.setAttribute('data-thumbnail-source-v8144',photo.source);
      if(photo.cover){image.setAttribute('data-cover-image-v85',photo.cover);image.setAttribute('data-cover-fallback-v85',photo.originalUrl);}
      var entry={key:id,photo,image,state:'queued',generation,pixels:0,taken:false,background:!!settings.background};
      pool.set(id,entry);
      if(settings.background)queue.push(entry);else foreground.push(entry);
    });
    if(foreground.length){
      var promoted=new Set(foreground);
      queue=foreground.concat(queue.filter(function(entry){return !promoted.has(entry);}));
      if(active>=3){
        var download=Array.from(pool.values()).find(function(entry){return entry.background&&entry.state==='loading'&&!entry.taken;});
        if(download){pool.delete(download.key);discard(download);}
      }
    }
    trim();pump();
  }
  function take(item){
    if(account!==owner()){clear();return null;}
    var photo=descriptor(item);if(!photo?.url)return null;
    var id=key(item,photo),entry=pool.get(id);if(!entry||entry.state==='error')return null;
    pool.delete(id);entry.taken=true;entry.image.fetchPriority='high';if(entry.state==='queued')start(entry);
    adopted.set(entry.image,{id,url:photo.url});return entry.image;
  }
  function measure(){
    var timing=global.jsClusterThumbTimingV159;if(!timing||timing.intent!==global.jsClusterPaintIntentV158)return;
    var cards=Array.from(document.querySelectorAll('#list .item[data-property-id]')),photos=0,images=[];
    for(var id of timing.ids){
      var card=cards.find(function(node){return node.dataset.propertyId===id;});if(!card)return;
      if(card.dataset.thumbnailStateV159==='empty')continue;
      var image=card.querySelector('.unified-thumb-v8 img');
      if(!image||!image.complete||!image.naturalWidth||image.dataset.thumbnailDecodedV159!=='true')return;photos++;images.push([image,image.getAttribute('src')]);
    }
    if(timing.scheduled)return;timing.scheduled=true;
    global.requestAnimationFrame(function(){global.requestAnimationFrame(function(){
      if(global.jsClusterThumbTimingV159!==timing||timing.intent!==global.jsClusterPaintIntentV158)return;
      if(images.some(function(pair){return !pair[0].isConnected||pair[0].getAttribute('src')!==pair[1];})){timing.scheduled=false;measure();return;}
      document.documentElement.dataset.clusterPhotosPendingV159='false';document.documentElement.dataset.clusterPhotoCountV159=String(photos);
      document.documentElement.dataset.clusterPhotosReadyMsV159=photos?String(Math.round(global.performance.now()-timing.startedAt)):'';
    });});
  }
  global.JSQueryThumbsV159={early:early,prefetch:prefetch,take:take,clear:clear,measure:measure};
  global.addEventListener('js-auth-required',clear);
  global.addEventListener('storage',function(event){if(event.key&&event.key.indexOf('js-query-epoch-v152:')===0)clear();});
  global.addEventListener('js-master-persisted-v154',clear);
})(window);
