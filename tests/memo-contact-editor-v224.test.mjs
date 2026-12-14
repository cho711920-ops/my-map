import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {extractManualMemoContacts} from '../cloudflare/src/d1-api.js';
const source=readFileSync(new URL('../js/script.js',import.meta.url),'utf8');
function context(){
  const state={epoch:'E1',revision:'R1'},window={JSAuthenticatedAccountEmail:'one@example.invalid',JSQueryListingsV152:{
    contactEpochV171:()=>state.epoch,contactRevisionV224:()=>state.revision,metadata:()=>{throw Error('Contact rendering must not enumerate masters');}}};
  const c=vm.createContext({window,document:{querySelectorAll:()=>[]},escapeHtml:v=>String(v),buildCardActionIconV662:()=>''});
  vm.runInContext(source.slice(source.indexOf('var LIST_CONTACT_ROLE_META_V650'),source.indexOf('function buildCardActionIconV662')),c);
  vm.runInContext(source.slice(source.indexOf('var listContactPresenceV224'),source.indexOf('function prefetchListContactPopupV654')),c);
  return {c,state,window};
}

test('v255 removed tenant phones stay excluded from memo, stored and linked contacts without hiding an owner or another master',()=>{
  const {c}=context(),removed={role:'세',phone:'010-3333-4444',removedTenantV255:true};
  const item={propertyId:'A',source:'공실박스',memo:'임대인01011112222 / 세입자01033334444 / 세입자01055556666',contactListRaw:JSON.stringify([removed]),tenantPhone:'',gongsilContactsLoadedV8:true,gongsilContactsV8:[{role:'세입자',phone:'01033334444'},{role:'세입자',phone:'01055556666'}]};
  const values=c.memoContactEditorValuesV224(item);assert.equal(values.landlordPhone,'010-1111-2222');assert.equal(values.tenantPhone,'010-5555-6666');assert.ok(values.contacts.every(x=>x.phone.key!=='01033334444'));
  assert.ok(c.extractListContactsV650(item).every(x=>x.phone.key!=='01033334444'));
  assert.ok(c.extractListContactsV650({...item,propertyId:'B',contactListRaw:'[]'}).some(x=>x.phone.key==='01033334444'));
  const shared=c.memoContactEditorValuesV224({...item,memo:'임대인(세입자)01033334444'});
  assert.equal(shared.landlordPhone,'010-3333-4444');assert.equal(shared.tenantPhone,'010-5555-6666');
  assert.equal(c.removedTenantContactsV255({contactListRaw:'broken'}).length,0);
});
test('memo role labels match persisted extraction, including dated short labels and honorifics',()=>{
  const {c}=context();const memo='[26.11.13]임01011112222\n사장님 01022223333 / 사모 01033334444\n관리실 전화 0421234567\n현재 세입자 번호 01044445555\n문의 01099998888';
  const contacts=JSON.parse(JSON.stringify(c.extractMemoRoleContactsV224(memo))).map(x=>({role:x.role,phone:x.phone.display}));
  assert.deepEqual(contacts,extractManualMemoContacts(memo));
  assert.deepEqual(contacts.map(x=>x.role),['임','남','여','관','세']);
  const values=c.memoContactEditorValuesV224({},memo);
  assert.equal(values.landlordPhone,'010-1111-2222');assert.equal(values.tenantPhone,'010-4444-5555');
  const onlyRoles=c.memoContactEditorValuesV224({},'사장 01022223333 / 사모 01033334444 / 관리 0421234567');
  assert.equal(onlyRoles.landlordPhone,'');assert.equal(onlyRoles.tenantPhone,'');
  assert.equal(onlyRoles.contacts.length,3,'Preserve roles instead of guessing ownership');
  assert.equal(c.memoContactEditorValuesV224({},'임01011112222 / 사모01011112222').landlordPhone,'010-1111-2222','A richer display role must not erase an explicit landlord label');
});
test('contact presence survives unrelated global refresh but never crosses an account, master or parent/source proof',()=>{
  const {c,state,window}=context(),proof='sha256-v1:'+'a'.repeat(64);
  const row={propertyId:'P1',sourceSnapshotKey:proof,source:'네이버',address:'동일 지번',queryRowV152:true};
  const full={...row,queryRowV152:false,memo:'임01011112222',landlordPhone:'',tenantPhone:''};
  assert.equal(c.listContactAvailableV224(full),true);
  assert.equal(c.listContactAvailableV224(row),false,'Rendering an unverified row must not prime the cache');
  c.refreshListContactPresenceV224(full);
  for(let i=0;i<8;i++)assert.equal(c.listContactAvailableV224({...row}),true);
  assert.equal(c.listContactAvailableV224({...row,propertyId:'P2'}),false);
  assert.equal(c.listContactAvailableV224({...row,sourceSnapshotKey:'sha256-v1:'+'b'.repeat(64)}),false);
  state.revision='R2';assert.equal(c.listContactAvailableV224(row),true);
  state.revision='R1';state.epoch='E2';assert.equal(c.listContactAvailableV224(row),true);
  state.epoch='E1';window.JSAuthenticatedAccountEmail='two@example.invalid';assert.equal(c.listContactAvailableV224(row),false);
  window.JSAuthenticatedAccountEmail='one@example.invalid';
  c.refreshListContactPresenceV224({...full,memo:''});
  assert.equal(c.listContactAvailableV224({...full,memo:''}),false,'A confirmed removal replaces positive presence');
  assert.equal(c.listContactAvailableV224(row),false);
  window.JSBuildingRegistryV164={contactFor:()=>({display:'010-7777-8888'})};
  c.refreshListContactPresenceV224({...full,memo:''});
  assert.equal(c.listContactAvailableV224({...full,memo:''}),true);
  window.JSBuildingRegistryV164={contactFor:()=>null};
  assert.equal(c.listContactAvailableV224(row),false,'Removing a common setting cannot leave its old green cached');
  const fresh={...row,sourceSnapshotKey:'sha256-v1:'+'b'.repeat(64),displayValuePresence:{contactsV224:true}};
  assert.equal(c.listContactAvailableV224(fresh),true);
  c.applyLinkedContactResultV8({...fresh,queryRowV152:false},{contacts:[]});
  assert.equal(c.listContactAvailableV224(fresh),false,'Current verified absence replaces a positive hint');
  assert.equal(c.listContactAvailableV224({...fresh,displayValuePresence:{contactsV224:false}}),false);
});

test('a pre-fix cache can restore the same cards and photos without replaying unverified green buttons',()=>{
  const {c}=context(),startup=readFileSync(new URL('../js/query-startup-v152.js',import.meta.url),'utf8');
  vm.runInContext(startup.slice(startup.indexOf('function migrateContactHintsV346'),startup.indexOf('async function cachedCatalogV216')),c);
  const old={packet:{revision:'R1',fields:['propertyId','displayValuePresence','thumbnailV8','sourceSnapshotKey'],numericStoredV216:true,
    rows:[['P1',{rent:true,contactsV224:true},'photo1','proof1'],['P2',{contactsV224:false},'photo2','proof2']]},
    points:[{row:{property_id:'P1',source_snapshot_key:'proof1',contacts_json:'[{"role":"세","removedTenantV255":true}]'},
      unified:{format:'compact-v2',fields:['contactCount'],groups:{P1:[[1]]}}},
      {row:{property_id:'P2',source_snapshot_key:'proof2',contacts_json:'[]'}}]};
  const fresh=structuredClone(old);fresh.contactHintsV346=true;
  const before=structuredClone(fresh);
  assert.deepEqual(c.migrateContactHintsV346(fresh),before);
  assert.equal(c.migrateContactHintsV346(old),old);
  assert.equal(old.packet.legacyContactHintsV346,true);
  assert.equal(old.packet.numericStoredV216,false);
  assert.deepEqual(old.packet.rows,[['P1',{rent:true},'photo1','proof1'],before.packet.rows[1]]);
  assert.deepEqual([...old.points],[before.points[1]],'Only the affected pre-fix writable point must be rehydrated');
  const master={propertyId:'P1',sourceSnapshotKey:'proof1',source:'공실박스',legacyContactHintsV346:true,gongsilContactCountV8:1};
  assert.equal(c.listContactAvailableV224(master),false);
  assert.equal(c.listContactAvailableV224({...master,contactListRaw:'[{"role":"임","phone":"01012345678"}]'}),true);
});

test('private detail cache rechecks old tenant removals even for an unchanged account and proof',async()=>{
  const {c,window}=context(),startup=readFileSync(new URL('../js/query-startup-v152.js',import.meta.url),'utf8');
  vm.runInContext(readFileSync(new URL('../js/query-collection-v152.js',import.meta.url),'utf8'),c);
  const proof='sha256-v1:'+'a'.repeat(64),entry={account:'test@example.invalid',fence:'E1',proof};
  const result={ok:true,requestedIds:['P'],missingIds:[],items:[{property_id:'P',source_snapshot_key:proof,contacts_json:'[]'}],
    unified:{groups:{P:[{propertyId:'P',contactCount:1}]},sourceSnapshotKeys:{P:proof},sourceSnapshotPropertyIds:{P:'P'}}};
  let saved={...entry,id:'P',result};
  const store={get(){const read={result:saved};queueMicrotask(()=>read.onsuccess());return read;},
    getAllKeys:()=>({}),put(value){saved=value;}};
  Object.assign(c,{global:window,controller:{snapshot:()=>({fresh:true})},detailCurrentV232:()=>true,
    db:async()=>({transaction:()=>({objectStore:()=>store})}),setTimeout(){}});
  vm.runInContext(startup.slice(startup.indexOf('function migrateContactHintsV346'),startup.indexOf('async function cachedCatalogV216'))+
    startup.slice(startup.indexOf('function detailKeyV232'),startup.indexOf('function recordLiveDetailV341')),c);
  assert.equal(await c.savedDetailV232(entry,'P'),result);
  result.items[0].contacts_json='[{"role":"세","removedTenantV255":true}]';
  await assert.rejects(c.savedDetailV232(entry,'P'),/상세 저장 기준/);
  const updated=structuredClone(result);updated.unified.groups.P[0].contactCount=0;
  c.storeDetailV232(entry,'P',updated);
  await Promise.resolve();
  assert.equal(await c.savedDetailV232(entry,'P'),updated);
  await assert.rejects(c.savedDetailV232({...entry,account:'other@example.invalid'},'P'),/상세 저장 기준/);
  await assert.rejects(c.savedDetailV232({...entry,proof:'new'},'P'),/상세 저장 기준/);
});

test('a removed tenant linked before an owner with the same number cannot hide that owner',()=>{
  const {c}=context(),phone='01012345678';
  const item={source:'공실박스',propertyId:'P',sourceSnapshotKey:'proof',contactListRaw:
    JSON.stringify([{phone,role:'세',removedTenantV255:true}])};
  const row={...item,queryRowV152:true,displayValuePresence:{contactsV224:true}};
  c.applyLinkedContactResultV8(item,{contacts:[{phone,role:'세입자'}]});
  assert.equal(c.listContactAvailableV224(row),false);
  c.applyLinkedContactResultV8(item,{contacts:[{phone,role:'세입자'},{phone,role:'임대인'}]});
  assert.equal(c.listContactAvailableV224(row),true);
  const body={};c.document.getElementById=()=>body;
  c.renderListContactPopupV8(item,[],{linkedContacts:item.gongsilContactsV8});
  assert.match(body.innerHTML,/href="tel:01012345678"/);
  assert.match(body.innerHTML,/임대인측/);
});

test('v226 same-line phone-then-role labels match server extraction without borrowing a following line',()=>{
  const {c}=context(),memo='01011112222 (임대인) / 01033334444 세입자\n01055556666\n임대인 01077778888\n01099990000 상담문의';
  const client=JSON.parse(JSON.stringify(c.extractMemoRoleContactsV224(memo))).map(x=>({role:x.role,phone:x.phone.display}));
  assert.deepEqual(client,extractManualMemoContacts(memo));
  assert.equal(c.memoContactEditorValuesV224({},memo).tenantPhone,'010-3333-4444');
  assert.equal(client.some(c=>c.phone==='010-5555-6666'),false);
  assert.equal(client.some(c=>c.phone==='010-9999-0000'),false);
});

test('v227 explicit compound ownership labels retain both roles without borrowing another line or number',()=>{
 const {c}=context(),memo='임대인(사모) 01011112222\n세입자(사장) 01033334444\n임대인\n관리 01055556666\n임대인 01077778888 / 사모 01099990000';
 const values=c.memoContactEditorValuesV224({},memo);
 assert.equal(values.landlordPhone,'010-1111-2222');assert.equal(values.tenantPhone,'010-3333-4444');
 const contacts=JSON.parse(JSON.stringify(values.contacts));assert.deepEqual(contacts.map(x=>({role:x.role,phone:x.phone.display})),extractManualMemoContacts(memo));
 assert.deepEqual(contacts.find(x=>x.phone.display==='010-5555-6666').roles,['관']);
 assert.deepEqual(contacts.find(x=>x.phone.display==='010-9999-0000').roles,['여']);
});

test('v227 only trusted structured Gongsilbox owner-side contacts fill blank editor fields',()=>{
 const {c}=context(),contacts=[{role:'부동산',phone:'01099990000'},{role:'사모',phone:'01022223333'},{role:'주인',phone:'01011112222'},{role:'세입자',phone:'01033334444'}];
 assert.equal(c.memoContactEditorValuesV224({gongsilContactsV8:contacts},'').landlordPhone,'');
 const values=c.memoContactEditorValuesV224({gongsilContactsLoadedV8:true,gongsilContactsV8:contacts},'');
 assert.equal(values.landlordPhone,'010-1111-2222');assert.equal(values.tenantPhone,'010-3333-4444');
 assert.equal(c.memoContactEditorValuesV224({gongsilContactsLoadedV8:true,gongsilContactsV8:[contacts[0]]},'').landlordPhone,'');
 assert.equal(c.memoContactEditorValuesV224({gongsilContactsLoadedV8:true,gongsilContactsV8:[contacts[1]]},'').landlordPhone,'010-2222-3333');
 assert.equal(c.memoContactEditorValuesV224({},'사모 01022223333').landlordPhone,'');
 assert.equal(c.memoContactEditorValuesV224({gongsilContactsLoadedV8:true,gongsilContactsV8:contacts},'임대인 01055556666').landlordPhone,'010-5555-6666');
});

test('v230 editor merges stored and linked Gongsilbox phones without losing either tenant',()=>{
 const {c}=context(),stored=[{role:'여',phone:'01011112222'},{role:'세',phone:'01033334444'},{role:'세',phone:'01055556666'}];
 const values=c.memoContactEditorValuesV224({source:'공실박스',contactListRaw:JSON.stringify(stored),gongsilContactsLoadedV8:true,gongsilContactsV8:[stored[0]]},'세01055556666');
 assert.equal(values.landlordPhone,'010-1111-2222');assert.equal(values.tenantPhone,'010-5555-6666');
 assert.deepEqual(new Set(Array.from(values.contacts,c=>c.phone.tel)),new Set(stored.map(c=>c.phone)));
 for(const source of ['네이버','당근']){const external=c.memoContactEditorValuesV224({source,contactListRaw:JSON.stringify(stored)},'임01077778888');assert.equal(external.contacts.length,1);assert.equal(external.landlordPhone,'010-7777-8888');assert.equal(external.tenantPhone,'');}
});
