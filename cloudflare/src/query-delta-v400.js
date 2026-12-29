// The same verified change set as query-delta-v160.js in fewer bytes, only for
// callers that ask for it. Every changed row is still sent whole.
//  - The order of the list names an unchanged master by the end of its ID.
//    An ending that is not unique is sent as the complete ID.
//  - Up to 4096 changed masters, and a history longer than the 64 revisions of
//    the shared record. For those the device must also prove that its complete
//    result equals this one, or it reads the complete list again.
const TAIL=6,JOURNAL='api-cache/query-journal-v400.json',MAX_ENTRIES=480,MAX_IDS=20000;
export const MAX_CHANGES_V400=4096;

export function checkV400(text){
  let hash=0x811c9dc5;
  for(let index=0;index<text.length;index++)hash=Math.imul(hash^text.charCodeAt(index),0x01000193);
  return hash>>>0;
}
export function contentCheckV400(rows){
  let hash=0;for(const row of rows)hash=Math.imul(hash,31)+checkV400(JSON.stringify(row))|0;
  return hash>>>0;
}
export function compactDeltaV400(delta,proveContent=false){
  if(delta?.queryDeltaV160!==true||delta.unchanged!==false)return delta;
  const {order,contentRows,...rest}=delta,ids=order.map(pair=>pair[0]),counts=new Map();
  if(ids.some(id=>/[\r\n]/.test(id)))return delta;
  for(const id of ids){const tail=id.slice(-TAIL);counts.set(tail,(counts.get(tail)||0)+1);}
  // The device downloads its filter catalog again after a long gap.
  if(proveContent)delete rest.numericCatalogDeltaV215;
  return {...rest,orderV400:{ids:ids.map(id=>counts.get(id.slice(-TAIL))>1?id:id.slice(-TAIL)).join('\n'),
    rows:order.map((pair,index)=>index?pair[1]-order[index-1][1]:pair[1]),check:checkV400(ids.join('\n')),
    ...(proveContent?{content:contentCheckV400(contentRows)}:{})}};
}

export function joinHistoryV400(older,history){
  const recent=(Array.isArray(history)?history:[]).map(({revision,changeIds,fullReload})=>({revision,changeIds:changeIds||[],...(fullReload?{fullReload:true}:{})}));
  const last=Array.isArray(older)&&older.length?older[older.length-1].revision:'';
  const at=last?recent.findIndex(entry=>entry.revision===last):-1;
  // A gap between both records means unknown changes: keep the recent one only.
  const joined=at<0?recent:older.concat(recent.slice(at+1));
  let ids=0,start=joined.length;
  while(start>0&&joined.length-start<MAX_ENTRIES&&(ids+=joined[start-1].changeIds.length)<=MAX_IDS)start--;
  return joined.slice(start);
}
async function readJournal(bucket){
  const object=await bucket.get(JOURNAL);
  if(!object?.body)return {etag:'',entries:[]};
  const value=await new Response(object.body).json();
  return {etag:object.etag,entries:value?.version===400&&Array.isArray(value.entries)?value.entries:[]};
}
export async function longHistoryV400(bucket,state){
  return joinHistoryV400((await readJournal(bucket)).entries,state.history);
}
// Called by the scheduled preparation only. Losing a race is harmless: the
// next pass joins the same revisions again.
export async function keepHistoryV400(bucket,state){
  const saved=await readJournal(bucket);
  if(!state.history?.length||saved.entries.at(-1)?.revision===state.revision)return false;
  const entries=joinHistoryV400(saved.entries,state.history);
  await bucket.put(JOURNAL,JSON.stringify({version:400,entries}),{httpMetadata:{contentType:'application/json; charset=utf-8'},
    ...(saved.etag?{onlyIf:{etagMatches:saved.etag}}:{})});
  return true;
}
