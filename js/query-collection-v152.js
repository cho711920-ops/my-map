/* Query rows are read-only projections. Only verified exact-ID point reads
 * enter the application's writable master registry. No complete-catalog cache. */
(function(global){
  'use strict';
  function fail(message,code){var error=new Error(message);error.code=code||'QUERY_RESPONSE';return error;}
  function id(value){
    if(typeof value!=='string'||!value||value.length>100||value.trim()!==value)return false;
    for(var index=0;index<value.length;index++)if(value[index]===','||value.charCodeAt(index)<32)return false;
    return true;
  }
  function proof(value){return typeof value==='string'&&/^sha256-v1:[a-f0-9]{64}$/.test(value);}
  function validateHeader(packet){
    if(!packet||packet.ok!==true||packet.version!==152||packet.grouping!=='client-v152'||packet.completeQuery!==true||
      typeof packet.revision!=='string'||!packet.revision||packet.revision==='0'||!Array.isArray(packet.fields)||
      new Set(packet.fields).size!==packet.fields.length||!Array.isArray(packet.rows)||packet.total!==packet.rows.length||packet.total>100000||
      !packet.fields.includes('propertyId')||!packet.fields.includes('sourceSnapshotKey')||
      packet.fields.some(function(name){return typeof name!=='string'||!/^[A-Za-z][A-Za-z0-9]*$/.test(name)||
        /^(?:memo|landlordPhone|tenantPhone|contactListRaw|__proto__|constructor|prototype|latlng|queryRowV152)$/.test(name);}))throw fail('목록 응답을 확인하지 못했습니다.');
    if(packet.cardProjectionV157===true&&!['thumbnailV8','querySelectedOriginalIdV152','querySelectedPhotoCountV157'].every(function(name){return packet.fields.includes(name);}))throw fail('목록 사진 연결을 확인하지 못했습니다.');
  }
  function validateRow(row,byId){
    if(!id(row.propertyId)||byId.has(row.propertyId)||!proof(row.sourceSnapshotKey))throw fail('목록 원장 연결을 확인하지 못했습니다.');
    if(row.queryGroupKeyV152!=null&&(typeof row.queryGroupKeyV152!=='string'||row.queryGroupKeyV152.length>200))throw fail('건물 묶음을 확인하지 못했습니다.');
    if(row.thumbnailV8!=null&&(typeof row.thumbnailV8!=='string'||row.thumbnailV8.length>8000)||
      row.querySelectedOriginalIdV152!=null&&(typeof row.querySelectedOriginalIdV152!=='string'||row.querySelectedOriginalIdV152.length>200)||
      row.querySelectedPhotoCountV157!=null&&(!Number.isInteger(row.querySelectedPhotoCountV157)||row.querySelectedPhotoCountV157<0))throw fail('목록 사진 항목을 확인하지 못했습니다.');
  }
  function validateShape(values,packet){
    if(!Array.isArray(values)||values.length!==packet.fields.length)throw fail('목록 응답이 완전하지 않습니다.');
  }
  // Cache and delta checks only need these columns. Do not allocate a second
  // full map of display rows until we actually need to paint the packet.
  function validate(packet){
    validateHeader(packet);
    var keys=['propertyId','sourceSnapshotKey','queryGroupKeyV152','thumbnailV8','querySelectedOriginalIdV152','querySelectedPhotoCountV157'];
    var indexes=keys.map(function(key){return packet.fields.indexOf(key);});
    var seen=new Set(),row={};
    for(var values of packet.rows){
      validateShape(values,packet);
      for(var i=0;i<keys.length;i++)row[keys[i]]=indexes[i]<0?undefined:values[indexes[i]];
      validateRow(row,seen);
      seen.add(row.propertyId);
    }
  }
  // Parse only the compact wire format and return *image descriptors*, never
  // a packet or projection. Unknown ordering or a cut inside nested data
  // simply skips this hint. decode() remains mandatory for publishing rows.
  function photoHintsV347(bytes,revision){
    if(!revision||revision==='0'||bytes?.byteLength!==32768)return [];
    var text=new TextDecoder().decode(bytes),end=text.lastIndexOf('],[');
    if(end<0)return [];
    var hint;
    try{hint=JSON.parse(text.slice(0,end+1)+']}');}catch{return [];}
    if(hint?.ok!==true||hint.version!==152||hint.revision!==revision||hint.grouping!=='client-v152'||
      hint.cardProjectionV157!==true||hint.completeQuery!==true||!Number.isSafeInteger(hint.total)||
      hint.total>100000||!Array.isArray(hint.rows)||hint.rows.length<6||hint.rows.length>=hint.total||
      !Array.isArray(hint.fields)||new Set(hint.fields).size!==hint.fields.length)return [];
    var names=['propertyId','sourceSnapshotKey','querySelectedOriginalIdV152','thumbnailV8'];
    var indexes=names.map(function(name){return hint.fields.indexOf(name);});
    if(indexes.includes(-1))return [];
    var seen=new Set();
    return hint.rows.slice(0,6).map(function(values){
      validateShape(values,hint);
      var row=Object.fromEntries(names.map(function(name,i){return [name,values[indexes[i]]];}));
      validateRow(row,seen);seen.add(row.propertyId);return row;
    });
  }
  function decode(packet){
    validateHeader(packet);
    var byId=new Map();
    var rows=Array.from(packet.rows,function(values){
      validateShape(values,packet);
      // A shared literal shape avoids one large dictionary object per pin on
      // mobile. Validated column names cannot overwrite prototype properties.
      var row={propertyId:'',key:'',name:'',address:'',room:'',type:'',state:'',source:'',latitude:null,longitude:null,
        tradeType:'',saleCategory:'',sourceAllUnavailableV1:false,unifiedOriginalCountV8:0,unifiedCandidateOriginalCountV2:0,
        unifiedActiveOriginalCountV2:0,sourceTypesV8:null,sourceSnapshotKey:'',deposit:0,rent:0,fee:0,premium:0,area:0,
        displayValuePresence:null,floor:null,advertisedRoomV1:'',sourceFloorVerifiedV1:false,salePrice:0,saleDetails:null,
        sheetRow:0,registrationAt:'',unifiedAbsenceConfirmedTimeV1:0,queryGroupKeyV152:'',queryPendingVisitV152:false,
        queryConfirmedVisitV152:false,queryMatchedOriginalCountV152:0,thumbnailV8:'',querySelectedOriginalIdV152:'',querySelectedPhotoCountV157:null,queryRowV152:true,latlng:null};
      packet.fields.forEach(function(field,index){row[field]=values[index];});
      validateRow(row,byId);
      row.regDate=row.registrationAt||'';
      byId.set(row.propertyId,row);row.queryRowV152=true;return row;
    });
    return {packet:packet,revision:packet.revision,rows:rows,byId:byId};
  }
  function combine(parts,expected,settings){
    settings=settings||{};
    var result={ok:true,items:[],missingIds:[],snapshotConsistency:'per-property-v1',unified:{ok:true,
      snapshotConsistency:'per-property-v1',groups:Object.create(null),sourceSearchIds:Object.create(null),
      sourceSnapshotKeys:Object.create(null),sourceSnapshotPropertyIds:Object.create(null)}};
    var seen=new Set(),schema='';
    parts.forEach(function(part){
      if(!part||part.ok!==true||!Array.isArray(part.items)||!Array.isArray(part.requestedIds)||!Array.isArray(part.missingIds)||
        (!settings.allowMissing&&part.missingIds.length)||!part.unified||part.unified.ok===false)throw fail('선택 매물의 상세 연결을 확인하지 못했습니다.','QUERY_CHANGED');
      var currentSchema=JSON.stringify([part.unified.format||'',part.unified.fields||null]);
      var compact=/^compact-v\d+$/.test(part.unified.format||'');
      if(compact&&(!Array.isArray(part.unified.fields)||new Set(part.unified.fields).size!==part.unified.fields.length||part.unified.fields.includes('propertyId')))
        throw fail('원본 항목 연결을 확인하지 못했습니다.');
      if(['groups','sourceSearchIds','sourceSnapshotKeys','sourceSnapshotPropertyIds'].some(function(name){
        return Object.keys(part.unified[name]||{}).some(function(property){return!part.requestedIds.includes(property);});
      }))throw fail('상세 응답이 선택 범위를 벗어났습니다.');
      if(schema&&schema!==currentSchema)throw fail('상세 항목 형식이 변경되었습니다.');schema=currentSchema;
      result.unified.format=part.unified.format;result.unified.fields=part.unified.fields;
      if(part.requestedIds.length!==part.items.length+part.missingIds.length||new Set(part.requestedIds).size!==part.requestedIds.length||
        part.requestedIds.some(function(value){return!expected.has(value);}))throw fail('다른 매물 응답이 수신되었습니다.');
      part.items.forEach(function(item){
        var property=String(item.property_id||item.id||'');
        if(!expected.has(property)||!part.requestedIds.includes(property)||seen.has(property)||!proof(item.source_snapshot_key)||
          (expected.get(property)&&expected.get(property)!==item.source_snapshot_key)||
          part.unified.sourceSnapshotKeys?.[property]!==item.source_snapshot_key||
          part.unified.sourceSnapshotPropertyIds?.[property]!==property||!Array.isArray(part.unified.groups?.[property]))
          throw fail('매물 자료가 변경되었습니다. 최신 목록을 다시 확인합니다.','QUERY_CHANGED');
        if(part.unified.groups[property].some(function(original){return compact?!Array.isArray(original):
          !original||Array.isArray(original)||original.propertyId!==property;}))throw fail('다른 원장의 광고가 수신되었습니다.');
        seen.add(property);
      });
      part.missingIds.forEach(function(property){if(!expected.has(property)||!part.requestedIds.includes(property)||seen.has(property))throw fail('제외 범위를 확인하지 못했습니다.');seen.add(property);});
      result.items.push.apply(result.items,part.items);
      result.missingIds.push.apply(result.missingIds,part.missingIds);
      ['groups','sourceSearchIds','sourceSnapshotKeys','sourceSnapshotPropertyIds'].forEach(function(name){Object.assign(result.unified[name],part.unified[name]||{});});
    });
    if(seen.size!==expected.size)throw fail('매물 상세 응답이 누락되었습니다.');
    return result;
  }
  function create(options){
    var snapshot=null,epoch=0,pending=null,known=new Map(),points=new Map(),pointPending=new Map(),dead=false,fence='',knownOwner='';
    function account(){return String(options.account()||'').trim().toLowerCase();}
    function current(token,owner){return!dead&&epoch===token&&knownOwner===owner&&account()===owner&&(!options.fence||fence===options.fence());}
    function ready(property,view){
      var row=(view||snapshot)?.byId.get(property),master=options.master(property);
      return !!(!dead&&knownOwner===account()&&(!options.fence||fence===options.fence())&&row&&master&&!master.queryRowV152&&known.get(property)===row.sourceSnapshotKey&&master.sourceSnapshotKey===row.sourceSnapshotKey);
    }
    async function hydrate(properties,settings){
      settings=settings||{};
      var view=settings.snapshot||snapshot,token=epoch,owner=account();
      if(!view||!owner||dead)throw fail('로그인 상태와 목록을 확인해 주세요.','QUERY_ACCOUNT');
      var unique=Array.from(new Set(properties.map(String))),expected=new Map();
      unique.forEach(function(property){
        if(!id(property)||(!settings.unscoped&&!view.byId.has(property)))throw fail('선택 범위 밖의 매물입니다.');
        if(!settings.force&&ready(property,view))return;
        expected.set(property,settings.unscoped?null:view.byId.get(property).sourceSnapshotKey);
      });
      if(!expected.size)return true;
      var signature=owner+'|'+token+'|'+view.revision+'|'+JSON.stringify(Array.from(expected))+(settings.fresh?'|fresh':'')+(settings.requirePresent?'|present':'')+(settings.editorV345?'|editor':'');
      if(pointPending.has(signature))return pointPending.get(signature).promise;
      if(!settings.force&&!settings.unscoped&&!settings.editorV345){
        var overlapping=Array.from(pointPending.values()).filter(function(work){return work.view===view&&work.token===token&&work.owner===owner&&
          Array.from(expected).some(function(entry){return work.expected.get(entry[0])===entry[1];});});
        if(overlapping.length){
          var completed=await Promise.allSettled(overlapping.map(function(work){return work.promise;}));
          if(!current(token,owner))throw fail('이전 상세 조회가 취소되었습니다.','QUERY_SUPERSEDED');
          if(unique.every(function(property){return ready(property,view);}))return true;
          var rejected=completed.find(function(value){return value.status==='rejected'&&value.reason?.code!=='QUERY_SUPERSEDED';});
          if(rejected)throw rejected.reason;
          return hydrate(properties,settings);
        }
      }
      var task=(async function(){
        var context=options.capture(),parts=[],ids=Array.from(expected.keys());
        if(settings.pointResultV211)parts.push(settings.pointResultV211);
        else for(var start=0;start<ids.length;start+=50){
          var response=await options.readPoints(ids.slice(start,start+50),settings.fresh?{fresh:true}:settings.editorV345?{editorV345:true}:undefined);
          if(!current(token,owner))throw fail('이전 상세 조회가 취소되었습니다.','QUERY_SUPERSEDED');parts.push(response);
        }
        var combined,changed=settings.reconcile===true;
        try{combined=combine(parts,expected,{allowMissing:changed});}catch(error){
          if(error.code!=='QUERY_CHANGED'||!options.reconcile)throw error;
          // A live, uncached primary point read may legitimately be newer than
          // the published query index while a collection is still running.
          // Its own parent/source proof must still agree exactly. Reproject
          // only those IDs; never certify a new global revision from them.
          combined=combine(parts,new Map(Array.from(expected.keys(),function(property){return[property,null];})),{allowMissing:true});
          if(options.canReconcile&&options.canReconcile(view)!==true)throw fail('다른 조회가 선택되었습니다.','QUERY_SUPERSEDED');
          changed=true;
        }
        if(changed&&options.canReconcile&&options.canReconcile(view)!==true)throw fail('다른 조회가 선택되었습니다.','QUERY_SUPERSEDED');
        if(!current(token,owner)||options.applyPoints(combined,context)!==true)throw fail('편집 중인 자료가 있어 이전 조회를 반영하지 않았습니다.','QUERY_SUPERSEDED');
        if(changed&&options.reconcile(view,combined)!==true)throw fail('변경 원장 투영을 완료하지 못했습니다.','QUERY_CHANGED');
        combined.missingIds.forEach(function(property){known.delete(property);points.delete(property);});
        combined.items.forEach(function(row){var property=String(row.property_id||row.id);
          var master=options.master(property);
          if(!master||master.queryRowV152||master.sourceSnapshotKey!==row.source_snapshot_key)throw fail('원장 검증을 완료하지 못했습니다.');
          known.set(property,row.source_snapshot_key);
          points.set(property,{row:row,unified:{ok:true,format:combined.unified.format,fields:combined.unified.fields,
            groups:{[property]:combined.unified.groups[property]},sourceSearchIds:{[property]:combined.unified.sourceSearchIds[property]||[]},
            sourceSnapshotKeys:{[property]:row.source_snapshot_key},sourceSnapshotPropertyIds:{[property]:property}}});
        });
        if(settings.requirePresent&&combined.missingIds.length)throw fail('선택한 매물이 이미 병합되었거나 삭제됐습니다. 현재 목록에서 다시 선택해 주세요.','SELECTED_MERGE_MISSING');
        return true;
      })().finally(function(){pointPending.delete(signature);});
      pointPending.set(signature,{promise:task,view:view,token:token,owner:owner,expected:expected});return task;
    }
    async function store(view,token,owner){
      if(!options.cache||!current(token,owner))return;
      var ids=points.size?options.initialIds(view).slice(0,144):[],saved=[];
      ids.forEach(function(property){if(ready(property,view)&&points.has(property))saved.push(points.get(property));});
      var value={kind:'query-scope-v152',completeCatalog:false,account:owner,signature:view.signature,
        packet:Object.assign({},view.packet,{numericLocalV177:undefined}),points:saved,savedAt:Date.now()};
      return options.cache.write(owner,value,function(){return current(token,owner);});
    }
    async function restore(spec,signature,token,owner){
      if(!options.cache)return null;
      var value=await options.cache.read(owner,signature);
      if(!current(token,owner)||!value||value.kind!=='query-scope-v152'||value.completeCatalog!==false||value.account!==owner||
        value.signature!==signature||!Array.isArray(value.points)||value.points.length>144)return null;
      var view=decode(value.packet);view.signature=signature;view.spec=spec;view.fresh=false;view.overridden=value.packet.perPropertyOverridesV152===true;
      options.index(view);
      var savedPoints=value.points.filter(function(saved){var property=String(saved.row?.property_id||saved.row?.id||''),master=options.master(property);
        return!master||master.sourceSnapshotKey===saved.row.source_snapshot_key;});
      if(savedPoints.length){
        var expected=new Map(),parts=savedPoints.map(function(saved){var property=String(saved.row?.property_id||saved.row?.id||'');
          if(!view.byId.has(property))throw fail('다른 범위의 캐시입니다.');expected.set(property,view.byId.get(property).sourceSnapshotKey);
          return {ok:true,items:[saved.row],requestedIds:[property],missingIds:[],unified:saved.unified};});
        var context=options.capture(),combined=combine(parts,expected);
        if(!current(token,owner)||options.applyPoints(combined,context)!==true)return null;
        savedPoints.forEach(function(saved){var property=String(saved.row.property_id||saved.row.id);known.set(property,saved.row.source_snapshot_key);points.set(property,saved);});
      }
      // A rotated/resized screen or a newly completed first card can expose
      // another window. Repair only its missing points instead of discarding
      // the complete read-only index and waiting for the full query transfer.
      if(options.projectBeforeHydrate?.(view)===true){
        snapshot=view;options.commit(view,{cached:true});return view;
      }
      var deferred=options.deferProjectedHydration?.(view)===true&&options.projectBeforeHydrate?.(view)===true;
      for(var fill=0;!deferred&&fill<3&&!options.initialIds(view).every(function(property){return ready(property,view);});fill++)
        await hydrate(options.initialIds(view),{snapshot:view});
      if(!current(token,owner)||!deferred&&!options.initialIds(view).every(function(property){return ready(property,view);}))return null;
      snapshot=view;options.commit(view,{cached:true});return view;
    }
    async function load(spec,settings){
      settings=settings||{};
      var signature=JSON.stringify(spec),owner=account();
      if(!owner||dead)throw fail('로그인 상태를 확인해 주세요.','QUERY_ACCOUNT');
      if(pending&&pending.signature===signature&&!settings.force)return pending.promise;
      var nextFence=options.fence?options.fence():'';
      // Source-ad proofs do not prove that private/manual master fields are
      // current across another account or an unknown receipt boundary.
      if(knownOwner!==owner||fence!==nextFence){known.clear();points.clear();pointPending.clear();}
      knownOwner=owner;var token=++epoch,networkCommitted=false;fence=nextFence;
      var restored=settings.cache===false?Promise.resolve(null):restore(spec,signature,token,owner).catch(function(){return null;});
      var task=(async function(){
        var packet=await options.readQuery(spec,settings);
        if(!current(token,owner))return false;
        var view=decode(packet);view.signature=signature;view.spec=spec;view.recent=packet.recentQueryBaseV154===true;
        view.overridden=packet.perPropertyOverridesV152===true;view.fresh=!view.recent&&!view.overridden;
        await restored;
        if(!current(token,owner))return false;
        options.index(view);
        var projected=options.projectBeforeHydrate?.(view)===true;
        var completion=null,initialStore=null;
        if(projected){snapshot=view;networkCommitted=true;options.commit(view,{cached:false});
          // The complete read-only packet is already verified. Persist it even
          // if a later exact-ID editable point read stalls or fails. Never let
          // that optional detail gate the next refresh's navigation cache.
          initialStore=store(view,token,owner);
          initialStore.catch(function(){});
          if(options.completeProjection){completion=Promise.resolve(options.completeProjection(view,function(){return current(token,owner)&&snapshot===view;})).then(async function(prepared){
            // Optional writable-point hydration must not delay storing a fully
            // verified read-only filter catalog for the next refresh either.
            if(prepared===true&&current(token,owner)&&snapshot===view)await store(view,token,owner);
          });completion.catch(function(){});}
        }
        var deferred=projected&&options.deferProjectedHydration?.(view)===true;
        for(var fill=0;!deferred&&fill<8;fill++){
          var visible=options.initialIds(view);
          if(visible.every(function(property){return ready(property,view);}))break;
          await hydrate(visible,{snapshot:view});
        }
        if(!deferred&&!options.initialIds(view).every(function(property){return ready(property,view);}))throw fail('목록 변경이 계속되어 표시 범위를 다시 확인해야 합니다.','QUERY_CHANGED');
        if(!current(token,owner))return false;
        snapshot=view;networkCommitted=true;if(!projected)options.commit(view,{cached:false});
        if(completion&&options.backgroundProjectionV228!==true)await completion;
        if(!current(token,owner))return false;
        // With deferred point reads there are no new masters to persist here.
        // The optional catalog and later writable points still persist separately.
        if(deferred){
          var persisted=await initialStore.catch(function(){return false;});
          if(!current(token,owner)||snapshot!==view)return false;
          if(persisted===false)await store(view,token,owner);
        }else await store(view,token,owner);
        return true;
      })().catch(async function(error){
        await restored;
        if(current(token,owner)&&!networkCommitted)options.error(error,!!snapshot&&snapshot.signature===signature);
        return false;
      }).finally(function(){if(pending?.token===token)pending=null;});
      pending={promise:task,signature:signature,token:token};return task;
    }
    return {load:load,hydrate:hydrate,ready:ready,snapshot:function(){return snapshot;},
      persistPrepared:function(){return snapshot?store(snapshot,epoch,account()):Promise.resolve();},
      invalidate:function(properties){epoch++;fence=options.fence?options.fence():'';pending=null;if(!properties?.length){known.clear();points.clear();pointPending.clear();}(properties||[]).forEach(function(property){known.delete(String(property));points.delete(String(property));});},
      clear:async function(){var owner=account();epoch++;dead=true;pending=null;snapshot=null;known.clear();points.clear();
        if(options.cache)await options.cache.clear(owner);},
      cachedPoints:function(){return points.size;}};
  }
  function checkV400(text){
    var hash=0x811c9dc5;
    for(var index=0;index<text.length;index++)hash=Math.imul(hash^text.charCodeAt(index),0x01000193);
    return hash>>>0;
  }
  function contentCheckV400(rows){
    var hash=0;rows.forEach(function(row){hash=Math.imul(hash,31)+checkV400(JSON.stringify(row))|0;});return hash>>>0;
  }
  // The short order names a master by the last six characters of its ID (see
  // query-delta-v400.js). Rebuild the ordinary pairs; every later check applies.
  function orderV400(base,delta){
    var short=delta.orderV400,idIndex=base.fields.indexOf('propertyId'),tails=new Map(),full=new Set(),changed=new Set(delta.changedIds),sheet=0;
    if(typeof short.ids!=='string'||!Array.isArray(short.rows)||!Array.isArray(delta.rows))throw fail('목록 순서를 확인하지 못했습니다.');
    base.rows.map(function(row){return row[idIndex];}).filter(function(value){return!changed.has(value);})
      .concat(delta.rows.map(function(row){return row?.[idIndex];})).forEach(function(value){
        var tail=String(value).slice(-6);full.add(value);tails.set(tail,tails.has(tail)?null:value);
      });
    var names=short.ids?short.ids.split('\n'):[];
    if(names.length!==short.rows.length)throw fail('목록 순서를 확인하지 못했습니다.');
    var order=names.map(function(name,index){
      var value=name.length===6?tails.get(name):full.has(name)?name:null;
      if(!value)throw fail('목록 순서 연결이 다릅니다.');
      sheet+=short.rows[index];return[value,sheet];
    });
    if(checkV400(order.map(function(pair){return pair[0];}).join('\n'))!==short.check)throw fail('목록 순서 연결이 다릅니다.');
    return order;
  }
  function applyDeltaV160(base,delta){
    validate(base);
    var short=delta?.orderV400,limit=short?4096:1024;
    if(short&&delta.unchanged===false&&Array.isArray(delta.changedIds)&&delta.changedIds.length<=limit)delta=Object.assign({},delta,{order:orderV400(base,delta)});
    if(delta?.ok!==true||delta.version!==160||delta.queryDeltaV160!==true||delta.baseRevision!==base.revision||typeof delta.revision!=='string'||!delta.revision)throw fail('목록 변경 기준이 다릅니다.');
    if(delta.unchanged===true){if(delta.revision!==base.revision)throw fail('동일 목록 기준이 다릅니다.');return base;}
    if(delta.unchanged!==false||JSON.stringify(delta.fields)!==JSON.stringify(base.fields)||!Array.isArray(delta.changedIds)||delta.changedIds.length>limit||
      !Array.isArray(delta.rows)||!Array.isArray(delta.missingIds)||!Array.isArray(delta.order)||!Number.isSafeInteger(delta.total)||delta.total<0||delta.total>100000||delta.order.length!==delta.total)throw fail('목록 변경 응답이 완전하지 않습니다.');
    var changes=new Set(delta.changedIds),seen=new Set(),byId=new Map(),idIndex=base.fields.indexOf('propertyId'),rowIndex=base.fields.indexOf('sheetRow');
    if(changes.size!==delta.changedIds.length||Array.from(changes).some(function(value){return !id(value);})||rowIndex<0)throw fail('목록 변경 ID가 다릅니다.');
    base.rows.forEach(function(row){byId.set(row[idIndex],row);});
    delta.rows.forEach(function(row){var value=row?.[idIndex];if(!changes.has(value)||seen.has(value))throw fail('다른 원장의 목록 변경입니다.');seen.add(value);byId.set(value,row);});
    delta.missingIds.forEach(function(value){if(!changes.has(value)||seen.has(value))throw fail('다른 원장의 목록 삭제입니다.');seen.add(value);byId.delete(value);});
    if(seen.size!==changes.size||byId.size!==delta.total)throw fail('목록 변경 ID가 누락됐습니다.');
    var ordered=new Set(),rows=delta.order.map(function(pair){
      if(!Array.isArray(pair)||pair.length!==2||!byId.has(pair[0])||ordered.has(pair[0])||!Number.isSafeInteger(pair[1])||pair[1]<0)throw fail('목록 순서 연결이 다릅니다.');
      ordered.add(pair[0]);var row=byId.get(pair[0]).slice();row[rowIndex]=pair[1];return row;
    });
    var packet=Object.assign({},base,{revision:delta.revision,rows:rows,total:rows.length,cardProjectionV157:delta.cardProjectionV157,grouping:delta.grouping});
    delete packet.perPropertyOverridesV152;delete packet.numericCatalogV177;delete packet.numericLocalV177;validate(packet);
    if(short&&short.content!==undefined&&contentCheckV400(rows)!==short.content)throw fail('저장된 목록이 최신 목록과 다릅니다.');
    var catalog=base.numericCatalogV177,patch=delta.numericCatalogDeltaV215;
    if(catalog&&patch){
      if(catalog.revision!==base.revision||catalog.version!==177||catalog.complete!==true||catalog.format!=='row-deltas-v177'||
        patch.revision!==delta.revision||patch.version!==177||patch.complete!==true||patch.format!==catalog.format||
        (patch.marketV215||'building_sale')!==(catalog.marketV215||'building_sale')||!Array.isArray(patch.groups))throw fail('필터 변경 기준이 다릅니다.');
      var catalogIds=new Set();patch.groups.forEach(function(pair){
        if(!Array.isArray(pair)||pair.length!==2||!changes.has(pair[0])||!byId.has(pair[0])||catalogIds.has(pair[0]))throw fail('다른 매물의 필터 변경입니다.');catalogIds.add(pair[0]);
      });
      packet.numericCatalogV177=Object.assign({},patch,{groups:catalog.groups.filter(function(pair){return !changes.has(pair[0]);}).concat(patch.groups)});
      if(!global.JSQueryNumericV177?.prepare(packet))throw fail('필터 변경 자료가 완전하지 않습니다.');
    }
    return packet;
  }
  async function availabilityDigestV259(packet){
    return Array.from(new Uint8Array(await global.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([packet.fields,packet.rows])))),function(b){return b.toString(16).padStart(2,'0');}).join('');
  }
  async function availabilityPacketsV259(base,bundle){
    validate(base);
    if(base.perPropertyOverridesV152||base.recentQueryBaseV154||bundle?.ok!==true||bundle.version!==259||bundle.revision!==base.revision||
      !Array.isArray(bundle.variants)||bundle.variants.length>2||await availabilityDigestV259(base)!==bundle.baseDigest)throw fail('계약완료 표시의 기준 목록이 다릅니다.');
    var idIndex=base.fields.indexOf('propertyId'),source=new Map(base.rows.map(function(row){return[row[idIndex],row];})),baseIds=new Set(source.keys()),views=new Set(),result=[];
    for(var variant of bundle.variants){
      if(!['active','all','completed'].includes(variant.view)||views.has(variant.view)||JSON.stringify(variant.fields)!==JSON.stringify(base.fields)||
        !Array.isArray(variant.order)||variant.order.length>100000||variant.total!==variant.order.length||new Set(variant.order).size!==variant.order.length||
        !Array.isArray(variant.added)||!Array.isArray(variant.borrowed)||!Array.isArray(variant.changes))throw fail('계약완료 표시 범위가 다릅니다.');
      views.add(variant.view);var rows=new Map(source),changed=new Set(),wanted=new Set(variant.order),added=new Set(),borrowed=new Set();
      variant.borrowed.forEach(function(key){if(!id(key)||baseIds.has(key)||!source.has(key)||!wanted.has(key)||borrowed.has(key))throw fail('준비 매물의 연결이 다릅니다.');borrowed.add(key);});
      variant.added.forEach(function(row){var key=row?.[idIndex];if(!Array.isArray(row)||row.length!==base.fields.length||!id(key)||source.has(key)||!wanted.has(key))throw fail('추가 매물의 연결이 다릅니다.');rows.set(key,row);source.set(key,row);added.add(key);});
      if(variant.order.some(function(key){return !baseIds.has(key)&&!added.has(key)&&!borrowed.has(key);}))throw fail('준비 매물의 범위가 다릅니다.');
      variant.changes.forEach(function(pair){
        if(!Array.isArray(pair)||pair.length!==2||!source.has(pair[0])||added.has(pair[0])||!wanted.has(pair[0])||changed.has(pair[0])||!Array.isArray(pair[1]))throw fail('변경 매물의 연결이 다릅니다.');
        changed.add(pair[0]);var row=source.get(pair[0]).slice(),cells=new Set();pair[1].forEach(function(cell){
          if(!Array.isArray(cell)||cell.length!==2||!Number.isInteger(cell[0])||cell[0]<0||cell[0]>=base.fields.length||cell[0]===idIndex||cells.has(cell[0]))throw fail('변경 항목의 연결이 다릅니다.');
          cells.add(cell[0]);row[cell[0]]=cell[1];
        });rows.set(pair[0],row);
      });
      var packet=Object.assign({},base,{rows:variant.order.map(function(key){if(!id(key)||!rows.has(key))throw fail('계약완료 표시가 완전하지 않습니다.');return rows.get(key);}),total:variant.total,cardProjectionV157:variant.cardProjectionV157===true});
      delete packet.numericCatalogV177;delete packet.numericStoredV216;delete packet.numericLocalV177;
      delete packet.parcelLocalV193;delete packet.perPropertyOverridesV152;delete packet.recentQueryBaseV154;
      var decoded=decode(packet);if(await availabilityDigestV259(packet)!==variant.digest)throw fail('계약완료 표시의 내용이 다릅니다.');
      result.push({view:variant.view,packet:packet,rows:decoded.rows});
    }
    return result;
  }
  global.JSQueryCollectionV152={create:create,decode:decode,validate:validate,photoHintsV347:photoHintsV347,combine:combine,applyDeltaV160:applyDeltaV160,
    availabilityDigestV259:availabilityDigestV259,availabilityPacketsV259:availabilityPacketsV259};
})(typeof window==='object'?window:globalThis);
