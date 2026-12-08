import {createListingQueryRuntimeV151} from '../generated/query-runtime-v151.js';
import {readQueryOriginalsV151,queryOriginalReducerV151,queryOriginalGateRowsV175} from './query-stream-v151.js';
import {QUERY_SALE_FIELDS_V175} from './query-sheet-v175.js';

const FIELDS=['propertyId','key','name','address','room','advertisedRoomV1','type','state','source','regDate','registrationAt',
  'sheetRow','tradeType','saleCategory','salePrice','saleDetails','deposit','rent','fee','premium','area','displayValuePresence',
  'latitude','longitude','floor','sourceFloorVerifiedV1','sourceAvailabilityV129','sourceSnapshotKey','thumbnailV8',
  'unifiedOriginalCountV8','unifiedCandidateOriginalCountV2','unifiedActiveOriginalCountV2','unifiedAllOriginalCountV1',
  'unifiedAbsenceConfirmedTimeV1','sourceAllUnavailableV1','sourceTypesV8','wholeBuildingMembersV55','queryOriginalIdsV151',
  'buildingYear','buildingInfoStatus','queryGroupKeyV152','queryPendingVisitV152','queryConfirmedVisitV152','queryMatchedOriginalCountV152','querySelectedOriginalIdV152','querySelectedPhotoCountV157'];
function summary(item,forFinalize=false,narrowSale=false) {
  const result=Object.fromEntries(FIELDS.filter(name=>item[name]!==undefined).map(name=>[name,item[name]]));
  if(item.latlng){result.latitude=item.latlng.getLat();result.longitude=item.latlng.getLng();}
  result.queryOriginalIdsV151=item.unifiedDisplayOriginalsV2||item.unifiedOriginalsV8?
    (item.unifiedDisplayOriginalsV2||item.unifiedOriginalsV8).map(original=>({propertyId:String(original.propertyId),originalId:String(original.originalId)})):
    item.queryOriginalIdsV151||[];
  result.queryMatchedOriginalCountV152=result.queryOriginalIdsV151.length;
  result.querySelectedOriginalIdV152=result.queryOriginalIdsV151[0]?.originalId||'';
  const selected=(item.unifiedDisplayOriginalsV2||item.unifiedOriginalsV8||[])[0];
  if(selected)result.querySelectedPhotoCountV157=selected.photoCount!=null&&Number.isSafeInteger(Number(selected.photoCount))&&Number(selected.photoCount)>=0?Number(selected.photoCount):null;
  if(narrowSale&&result.saleDetails)result.saleDetails=Object.fromEntries(QUERY_SALE_FIELDS_V175.filter(key=>Object.hasOwn(result.saleDetails,key)).map(key=>[key,result.saleDetails[key]]));
  if(forFinalize&&item.tradeType==='sale') {
    result.unifiedAllOriginalsV1=item.unifiedAllOriginalsV1;
    result.unifiedDisplayOriginalsV2=item.unifiedDisplayOriginalsV2;
    result.unifiedOriginalsV8=item.unifiedOriginalsV8;
  }
  return result;
}
function contactHintV224(item,runtime){
  return {...item,displayValuePresence:{...item.displayValuePresence,contactsV224:runtime.contactsAvailableV224(item),
    ...(item.state==='보류'&&item.holdReason?{holdReason:item.holdReason,...(item.holdNotePresent?{holdNotePresent:true}:{})}:{})}};
}
export function querySnapshotInventoryV151(items,metadata) {
  const byId=new Map(),internalToPublic=new Map(),byPublic=new Map();
  for(const item of items) {
    const id=String(item.propertyId||'');
    if(!id||byId.has(id))throw new Error('Duplicate or missing master ID');
    byId.set(id,item);
  }
  for(const [internal,id] of Object.entries(metadata.sourceSnapshotPropertyIds||{})) {
    if(typeof id!=='string'||!id||byPublic.has(id))throw new Error('Ambiguous snapshot identity');
    byPublic.set(id,internal);internalToPublic.set(internal,id);
  }
  const pending=[];
  for(const [id,item] of byId) {
    const internal=byPublic.get(id),proof=item.sourceSnapshotKey;
    if(!internal||!Object.hasOwn(metadata.groups,internal)||typeof proof!=='string'||!/^sha256-v1:[a-f0-9]{64}$/.test(proof)||
      metadata.sourceSnapshotKeys[internal]!==proof)pending.push(id);
  }
  return {byId,internalToPublic,pending};
}

// Read every matching original, but materialize only a bounded group of masters
// at once. A complete 60,000-ad object graph exceeds a Worker's 128MB limit.
// The final result contains read-only display rows, never writeable masters.
export async function runSnapshotQueryV151({items,metadata,stream,repairs=new Map(),sourcePacketV176=null,captureSourceV176=null,captureNumericV177=null},spec={},batchSize=512) {
  if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>1000)throw new Error('Invalid query batch bound');
  const inventory=querySnapshotInventoryV151(items,metadata);
  if(inventory.pending.some(id=>!repairs.has(id)))throw new Error('Query inventory has unverified pairs');
  const helper=createListingQueryRuntimeV151([],null),reduce=queryOriginalReducerV151(helper.firstThumbnail);
  const processed=new Set(),projected=[];
  let masters=[],groups=Object.create(null),keys=Object.create(null),ids=Object.create(null),search=Object.create(null);
  function flush() {
    if(!masters.length)return;
    const runtime=createListingQueryRuntimeV151(masters,{ok:true,groups,sourceSnapshotKeys:keys,sourceSnapshotPropertyIds:ids,sourceSearchIds:search});
    const rows=runtime.query({...spec,ignoreMapBounds:true,includeUnlocated:true,deferFinalize:true},captureNumericV177?item=>{
      const manual=item.state==='계약완료',publicOriginals=(item.unifiedAllOriginalsV1||[]).filter(o=>Number(o.active)!==0||o.candidateEligible&&['legacy_candidate','census_missing'].includes(o.availabilityKind));
      const selected=manual?publicOriginals:[item.unifiedOriginalsV8?.[0]].filter(Boolean);
      if((item.unifiedAllOriginalsV1||[]).length>1)for(const original of selected){
        const candidate=Number(original.active)===0&&original.candidateEligible&&['legacy_candidate','census_missing'].includes(original.availabilityKind);
        const absence=candidate&&original.availabilityKind==='census_missing'?Date.parse(original.absenceConfirmedAt||'')||0:0;
        captureNumericV177({...summary({...contactHintV224(item,runtime),unifiedDisplayOriginalsV2:[original],thumbnailV8:manual?item.thumbnailV8:runtime.firstThumbnail(original)},false,true),unifiedOriginalCountV8:1,unifiedCandidateOriginalCountV2:manual?item.unifiedCandidateOriginalCountV2:candidate?1:0,unifiedAbsenceConfirmedTimeV1:manual?0:absence});
      }
    }:null);
    projected.push(...rows.map(item=>({...summary(contactHintV224(item,runtime),!spec.individualQueryV152,spec.individualQueryV152===true),queryGroupKeyV152:runtime.groupKey(item.propertyId),...runtime.visitFlags(item)})));
    masters=[];groups=Object.create(null);keys=Object.create(null);ids=Object.create(null);search=Object.create(null);
  }
  function append(item,originals,proof,sourceIds) {
    const id=String(item.propertyId);
    if(processed.has(id))throw new Error('Duplicate query group');
    processed.add(id);
    if(!helper.mayMatchV175(item,originals,spec)){if(item.queryCsvFieldsV175)item.queryCsvFieldsV175=null;return;}
    masters.push(helper.unpackMasterV175(item));
    // These packed rows are private, single-use snapshot input, never browser
    // masters. Release consumed wide text before retaining projected results.
    if(item.queryCsvFieldsV175)item.queryCsvFieldsV175=null;
    groups[id]=originals.map(original=>({...original,propertyId:id}));
    keys[id]=proof;ids[id]=id;search[id]=sourceIds||[];
    if(masters.length>=batchSize)flush();
  }
  const receiveGroup=(rows,internal,root)=>{
    const id=inventory.internalToPublic.get(internal),item=inventory.byId.get(id);
    if(item&&!repairs.has(id)){
      if(!helper.mayMatchV175(item,queryOriginalGateRowsV175(rows,internal,root),spec)){
        processed.add(id);if(item.queryCsvFieldsV175)item.queryCsvFieldsV175=null;
      }else append(item,reduce(rows,internal,root),metadata.sourceSnapshotKeys[internal],metadata.sourceSearchIds?.[internal]);
    }
    return captureSourceV176?rows:null;
  };
  let received;
  if(sourcePacketV176){
    for(const [internal,rows]of Object.entries(sourcePacketV176.groups))receiveGroup(rows,internal,sourcePacketV176);
    received=sourcePacketV176;
  }else received=await readQueryOriginalsV151(stream,{onGroup:receiveGroup});
  if(Object.keys(received.sourceSnapshotPropertyIds).length!==inventory.internalToPublic.size||
    [...inventory.internalToPublic].some(([internal,id])=>received.sourceSnapshotPropertyIds[internal]!==id||
      received.sourceSnapshotKeys[internal]!==metadata.sourceSnapshotKeys[internal]))throw new Error('Snapshot changed during query');
  for(const [id,repair] of repairs) {
    if(!inventory.byId.has(id))throw new Error('Repair crossed the requested inventory');
    if(repair===null){processed.add(id);continue;}
    append(repair.item,repair.originals,repair.proof,repair.sourceIds);
  }
  flush();
  if(processed.size!==items.length)throw new Error('Incomplete query inventory');
  if(captureSourceV176)captureSourceV176(received);
  const finalized=helper.finalize(projected,spec);
  const proofs=new Map(projected.map(item=>[item.propertyId,item.sourceSnapshotKey]));
  return finalized.map(item=>({...summary(item),queryMemberProofsV151:Object.fromEntries((item.wholeBuildingMembersV55||[]).map(id=>[id,proofs.get(id)]))}));
}
