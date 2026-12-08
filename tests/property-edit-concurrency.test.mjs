import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { canonicalListingRoom } from "../cloudflare/src/floor.js";
import { listingTradeTypesCanMerge } from "../cloudflare/src/listing-trade.js";
import { reconcileMemoContacts } from "../cloudflare/src/d1-api.js";
import { salePropertyEditPatch, mergeManualSaleDetails } from "../cloudflare/src/sale-property-edit.js";
import { sourceSnapshotProofSql, hashSourceSnapshotProof, hashSourceSnapshotRows } from '../cloudflare/src/source-snapshot-proof.js';
import { loadManualRoomOverrides, loadManualRepresentativeFields } from "../cloudflare/src/source-original-display.js";

const source = readFileSync(new URL("../cloudflare/src/d1-api.js", import.meta.url), "utf8");
function functionSource(name) {
  const start = source.search(new RegExp("(?:async )?function " + name + "\\("));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}", start) + 2);
}
const user = { email: "synthetic@example.invalid" };
const editor = vm.createContext({});
vm.runInContext(readFileSync(new URL('../js/property-edit-v648.js', import.meta.url), 'utf8'), editor);
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE listings(id TEXT PRIMARY KEY, property_id TEXT, title TEXT, building_name TEXT,
    room TEXT, deposit REAL, monthly_rent REAL, maintenance_fee REAL, premium REAL, area_m2 REAL,
    landlord_phone TEXT, tenant_phone TEXT, operating_memo TEXT, status TEXT, contacts_json TEXT,
    version INTEGER, updated_at TEXT, main_source TEXT, trade_type TEXT);
    CREATE TABLE listing_history(id INTEGER PRIMARY KEY, listing_id TEXT, action TEXT, actor_email TEXT,
    before_json TEXT, after_json TEXT);
    CREATE TABLE listing_sources(id TEXT PRIMARY KEY, listing_id TEXT, source TEXT, source_listing_id TEXT,
    active INTEGER, trade_type TEXT, list_snapshot_json TEXT, raw_json TEXT, updated_at TEXT);
    CREATE TABLE listing_media(id TEXT PRIMARY KEY, source_id TEXT, listing_id TEXT, updated_at TEXT);
    CREATE TABLE listing_contacts(id TEXT PRIMARY KEY, source_id TEXT, listing_id TEXT, updated_at TEXT);
    CREATE TABLE listing_data_quality_holds(id TEXT PRIMARY KEY);
    INSERT INTO listings VALUES('P1','P1','상가','상가','101호',1000,50,NULL,0,33,'','','메모','active','[]',1,'old','네이버','lease');
    INSERT INTO listing_sources VALUES('S1','P1','네이버','1',1,'lease','{}','원본 검수 자료','old');
    INSERT INTO listing_media VALUES('IMG','S1','P1','old');
    INSERT INTO listing_contacts VALUES('TEL','S1','P1','old');
    INSERT INTO listing_data_quality_holds VALUES('H1');`);
  db.exec(readFileSync(new URL("../cloudflare/migrations/0032_listing_hold_reason.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../cloudflare/migrations/0034_listing_hold_note.sql", import.meta.url), "utf8"));
  let race;
  const env = { DB: {
    prepare(sql) {
      return { bind(...args) {
        const bindings = Object.fromEntries(args.map((value, index) => [String(index + 1), value]));
        return { sql, bindings,
          async first() { return db.prepare(sql).get(bindings) || null; },
          async all() { return { results: db.prepare(sql).all(bindings) }; }
        };
      } };
    },
    async batch(statements) {
      if (race) { race(db); race = null; }
      db.exec("BEGIN");
      try {
        const result = statements.map(({ sql, bindings }) => ({ meta: db.prepare(sql).run(bindings) }));
        db.exec("COMMIT"); return result;
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    }
  } };
  const context = vm.createContext({ crypto, canonicalListingRoom, listingTradeTypesCanMerge, reconcileMemoContacts, salePropertyEditPatch,sourceSnapshotProofSql,hashSourceSnapshotRows });
  for (const name of ["clean", "number", "parseJson", "propertyIdFrom", "propertyEditFieldsV1",
    "propertyEditConflictV1", "propertyEditPatchV1", "propertyEditRecoveryStatementsV1",
    "linkedSourceHistorySnapshot", "latestCompletedSourceSnapshot", "completionSourceRecoveryPlan", "updateProperty", "updateMemo"]) {
    vm.runInContext(functionSource(name), context);
  }
  const originalValues = ["상가", "합성주소", "101호", "상가", 1000, 50, 0, 0, 33, "", "", "메모", "", "", "네이버"];
  const updated = { name: "상가", room: "101호", deposit: 1000, rent: 50, fee: 0, premium: 0,
    area: 33, landlordPhone: "", tenantPhone: "", memo: "메모", state: "", contacts: [] };
  return { db, env, race(fn) { race = fn; },
    body: { key: { propertyId: "P1" }, originalValues, updated },
    save(body) { return context.updateProperty(env, user, body); },
    saveMemo(body) { return context.updateMemo(env, user, body); },
    row() { return db.prepare("SELECT * FROM listings").get(); },
    history() { return db.prepare("SELECT * FROM listing_history ORDER BY id").all(); }
  };
}

test('v255 tenant removal persists on the exact master and survives later memo edits with source records untouched',async()=>{
  const h=fixture();h.db.prepare('UPDATE listings SET main_source=?,landlord_phone=?,tenant_phone=?,contacts_json=?').run('공실박스','010-1111-2222','010-3333-4444',JSON.stringify([{role:'세',phone:'01033334444'},{role:'세',phone:'01055556666'}]));
  h.db.exec("INSERT INTO listings(id,property_id,status,contacts_json,tenant_phone,version) VALUES('P2','P2','active','[]','010-3333-4444',1)");
  const neighbor=h.db.prepare("SELECT * FROM listings WHERE id='P2'").get(),sources=h.db.prepare('SELECT * FROM listing_sources').all();
  h.body.originalValues[9]='010-1111-2222';h.body.originalValues[10]='010-3333-4444';h.body.updated.landlordPhone='010-1111-2222';h.body.updated.tenantPhone='';h.body.removeTenantPhonesV255=['010-3333-4444'];h.body.editedFields=['tenantPhone'];
  const result=await h.save(h.body);assert.equal(result.persisted,true);assert.equal(h.row().tenant_phone,'');assert.equal(h.row().landlord_phone,'010-1111-2222');
  let records=JSON.parse(h.row().contacts_json);assert.ok(records.some(c=>c.phone==='010-3333-4444'&&c.removedTenantV255===true));assert.ok(records.some(c=>c.phone==='010-5555-6666'&&!c.removedTenantV255));
  await h.saveMemo({key:{propertyId:'P1'},memo:'메모\n세입자01033334444 / 세입자01055556666',expectedMemoV144:'메모',contacts:[]});
  records=JSON.parse(h.row().contacts_json);assert.equal(records.filter(c=>c.phone==='010-3333-4444').length,1);assert.equal(records.find(c=>c.phone==='010-3333-4444').removedTenantV255,true);
  assert.deepEqual(h.db.prepare("SELECT * FROM listings WHERE id='P2'").get(),neighbor);assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),sources);assert.equal(JSON.parse(h.history()[0].after_json).tenant_phone,'');h.db.close();
});

test('v255 tenant removal CAS protects concurrent contact updates and rejects malformed batches',async()=>{
  const h=fixture();h.body.removeTenantPhonesV255=['01033334444'];h.race(db=>db.prepare('UPDATE listings SET contacts_json=?').run('[{"role":"임","phone":"01011112222"}]'));
  await assert.rejects(h.save(h.body),{code:'PROPERTY_EDIT_CONFLICT'});assert.equal(h.history().length,0);assert.equal(JSON.parse(h.row().contacts_json).length,1);
  h.body.removeTenantPhonesV255=['not-a-phone'];await assert.rejects(h.save(h.body),{statusCode:400});h.db.close();
});

test('memo-derived role phones persist on the chosen master with manual history and preserve a same-address neighbor',async()=>{
  const h=fixture();h.db.exec("INSERT INTO listings(id,property_id,title,room,landlord_phone,tenant_phone,operating_memo,status,version,contacts_json,main_source,trade_type) VALUES('P2','P2','상가','101호','010-9999-8888','','이웃 메모','active',1,'[]','네이버','lease')");
  const neighbor=h.db.prepare("SELECT * FROM listings WHERE id='P2'").get();
  h.body.updated.memo='임대인01011112222\n사모님01033334444\n세입자01044445555\n관리실0421234567';
  const contacts=reconcileMemoContacts('네이버',[],h.body.updated.memo);
  h.body.updated.landlordPhone=contacts.find(c=>c.role==='임').phone;h.body.updated.tenantPhone=contacts.find(c=>c.role==='세').phone;
  h.body.editedFields=['landlordPhone','tenantPhone'];
  const result=await h.save(h.body);assert.equal(result.persisted,true);
  const row=h.db.prepare("SELECT * FROM listings WHERE id='P1'").get();
  assert.equal(row.landlord_phone,'010-1111-2222');assert.equal(row.tenant_phone,'010-4444-5555');
  assert.deepEqual(JSON.parse(row.contacts_json).map(c=>c.role),['임','여','세','관']);
  const manual=await loadManualRepresentativeFields(h.env,['P1']);assert.ok(manual.get('P1').has('landlord_phone'));assert.ok(manual.get('P1').has('tenant_phone'));
  assert.deepEqual(h.db.prepare("SELECT * FROM listings WHERE id='P2'").get(),neighbor);h.db.close();
});

for (const premium of [800,0]) test('premium edit '+premium+' returns only accepted changed fields and leaves raw advertisements intact',async()=>{
  const h=fixture();h.db.exec('UPDATE listings SET premium=2000');h.body.originalValues[7]=2000;h.body.updated.premium=premium;
  const before=h.db.prepare('SELECT * FROM listing_sources').all();
  const result=await h.save(h.body);assert.equal(h.row().premium,premium);assert.deepEqual(Array.from(result.changedFields),['premium']);
  assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),before);
  assert.equal(JSON.parse(h.history()[0].before_json).premium,2000);assert.equal(JSON.parse(h.history()[0].after_json).premium,premium);h.db.close();
});

test('missing premium displayed as zero caused a false conflict; a presence-aware form saves 300 with other blanks untouched', async () => {
  const h = fixture(); h.db.exec('UPDATE listings SET premium=NULL');
  h.body.updated.premium = 300;
  await assert.rejects(h.save(h.body), {statusCode: 409, code: 'PROPERTY_EDIT_CONFLICT'});
  assert.equal(h.history().length, 0);
  h.body.originalValues = Array.from(editor.buildOriginalPropertyValuesV630({
    name: '상가', room: '101호', deposit: 1000, rent: 50, fee: 0, premium: 0, area: 33,
    memo: '메모', state: '', displayValuePresence: {fee: false, premium: false}
  }));
  h.body.updated.fee = null; h.body.editedFields = ['premium'];
  const result = await h.save(h.body);
  assert.equal(h.row().premium, 300); assert.equal(h.row().maintenance_fee, null);
  assert.deepEqual(Array.from(result.changedFields), ['premium']);
  assert.equal(h.history().length, 1); assert.equal(h.row().version, 2); h.db.close();
});

test('a genuinely changed missing premium still conflicts and never overwrites the other writer', async () => {
  const h = fixture(); h.body.originalValues[7] = null; h.body.updated.premium = 300;
  h.db.exec('UPDATE listings SET premium=600,version=2');
  await assert.rejects(h.save(h.body), {statusCode: 409, code: 'PROPERTY_EDIT_CONFLICT'});
  assert.equal(h.row().premium, 600); assert.equal(h.history().length, 0); h.db.close();
});

test("stale memo-only edit preserves another user's room and completed status", async () => {
  const h = fixture();
  h.db.exec("UPDATE listings SET room='102호',status='계약완료',version=3");
  h.body.updated.memo = "메모 수정";
  const result = await h.save(h.body);
  assert.equal(h.row().room, "102호");
  assert.equal(h.row().status, "계약완료");
  assert.equal(h.row().operating_memo, "메모 수정");
  assert.equal(h.row().maintenance_fee, null, "unchanged blank numeric field stays NULL");
  assert.equal(result.updated.room, "102호");
  assert.equal(result.updated.state, "계약완료");
  assert.equal(JSON.parse(h.history()[0].after_json).maintenance_fee, null);
  assert.equal(h.db.prepare("SELECT raw_json FROM listing_sources").get().raw_json, "원본 검수 자료");
  assert.equal(h.db.prepare("SELECT count(*) AS n FROM listing_data_quality_holds").get().n, 1);
  h.db.close();
});

test("conflicting edits to the same room fail without mutation or history", async () => {
  const h = fixture();
  h.db.exec("UPDATE listings SET room='102호',version=2");
  h.body.updated.room = "103호";
  await assert.rejects(h.save(h.body), { statusCode: 409, code: "PROPERTY_EDIT_CONFLICT" });
  assert.equal(h.row().room, "102호"); assert.equal(h.history().length, 0); h.db.close();
});

test("missing original values and a deleted target fail closed", async () => {
  const h = fixture();
  await assert.rejects(h.save({ ...h.body, originalValues: undefined }), { statusCode: 409 });
  h.db.exec("UPDATE listings SET status='deleted'");
  h.body.updated.memo = "cannot undelete";
  await assert.rejects(h.save(h.body), { statusCode: 409 });
  assert.equal(h.row().status, "deleted"); assert.equal(h.history().length, 0); h.db.close();
});

test("unchanged stale form returns latest values without writes", async () => {
  const h = fixture();
  h.db.exec("UPDATE listings SET room='102호',status='계약완료',version=3");
  const result = await h.save(h.body);
  assert.equal(result.noChange, true); assert.equal(result.updated.room, "102호");
  assert.equal(h.row().version, 3); assert.equal(h.history().length, 0); h.db.close();
});

for (const room of ['지하1층','-1']) test('explicit re-entry '+room+' records a manual floor even when the canonical value is unchanged',async()=>{
  const h=fixture();h.db.exec("UPDATE listings SET room='지하1층'");
  h.body.originalValues[2]='지하1층';h.body.updated.room=room;h.body.editedFields=['room'];
  const originals=h.db.prepare('SELECT * FROM listing_sources').all();
  const result=await h.save(h.body);
  assert.equal(result.persisted,true);assert.equal(result.noChange,undefined);
  assert.deepEqual(Array.from(result.changedFields),['room']);assert.equal(h.row().room,'지하1층');
  const history=h.history();assert.equal(history.length,1);
  assert.equal(JSON.parse(history[0].before_json).room,'지하1층');
  assert.equal(JSON.parse(history[0].after_json).room,'지하1층');
  assert.equal(JSON.parse(history[0].after_json).manualRoomOverrideV130,true);
  assert.equal((await loadManualRoomOverrides(h.env,['P1'])).get('P1'),'지하1층');
  assert.ok((await loadManualRepresentativeFields(h.env,['P1'])).get('P1').has('room'));
  assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),originals);
  h.db.close();
});

test('explicit re-entry of the old floor must conflict if another writer changed the same master',async()=>{
  const h=fixture();h.body.editedFields=['room'];h.db.exec("UPDATE listings SET room='102호',version=2");
  await assert.rejects(h.save(h.body),{statusCode:409,code:'PROPERTY_EDIT_CONFLICT'});
  assert.equal(h.row().room,'102호');assert.equal(h.history().length,0);h.db.close();
});

for (const [key,column,index,value] of [['rent','monthly_rent',5,80],['deposit','deposit',4,2000],
  ['fee','maintenance_fee',6,0],['premium','premium',7,0],['area','area_m2',8,13],['name','title',0,'일반상가'],['landlordPhone','landlord_phone',9,'010-1111-2222'],['tenantPhone','tenant_phone',10,'010-3333-4444']]) {
  test('explicit same-value '+key+' persists presentation intent and protects only that field',async()=>{
    const h=fixture();h.db.prepare('UPDATE listings SET '+column+'=?').run(value);
    h.body.originalValues[index]=value;h.body.updated[key]=value;h.body.editedFields=[key,'status','untrusted'];
    const originals=h.db.prepare('SELECT * FROM listing_sources').all();
    const result=await h.save(h.body);
    assert.equal(result.noChange,undefined);assert.deepEqual(Array.from(result.changedFields),[column]);
    assert.equal(h.row()[column],value);assert.equal(h.row().version,2);
    const history=h.history();assert.equal(history.length,1);
    assert.deepEqual(JSON.parse(history[0].after_json).manualDisplayFieldsV131,[column]);
    const fields=(await loadManualRepresentativeFields(h.env,['P1'])).get('P1');
    assert.ok(fields.has(column));assert.ok(!fields.has('status'));assert.ok(!fields.has('room'));
    assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),originals);h.db.close();
  });
  test('same-value '+key+' confirmation detects a concurrent conflicting edit',async()=>{
    const h=fixture();h.body.editedFields=[key];
    const newer=typeof value==='number'?777:'다른 이름';
    h.db.prepare('UPDATE listings SET '+column+'=?,version=2').run(newer);
    await assert.rejects(h.save(h.body),{statusCode:409,code:'PROPERTY_EDIT_CONFLICT'});
    assert.equal(h.row()[column],newer);assert.equal(h.history().length,0);h.db.close();
  });
}

test('untrusted editedFields cannot confirm untouched status or raw contact columns',async()=>{
  const h=fixture();h.body.editedFields=['state','landlord_phone','status','monthly_rent'];
  const result=await h.save(h.body);assert.equal(result.noChange,true);assert.equal(h.history().length,0);h.db.close();
});

for (const incrementVersion of [true, false]) {
  test("between-read/write race is rejected, version increment=" + incrementVersion, async () => {
    const h = fixture(); h.body.updated.memo = "내 수정";
    h.race(db => db.exec("UPDATE listings SET room='동시 변경'" + (incrementVersion ? ",version=2" : "")));
    await assert.rejects(h.save(h.body), { statusCode: 409 });
    assert.equal(h.row().room, "동시 변경"); assert.equal(h.row().operating_memo, "메모");
    assert.equal(h.history().length, 0); h.db.close();
  });
}

function saleFixture() {
  const h=fixture();h.db.exec("ALTER TABLE listings ADD COLUMN sale_price REAL;ALTER TABLE listings ADD COLUMN sale_category TEXT;ALTER TABLE listings ADD COLUMN sale_details_json TEXT;");
  h.db.prepare("UPDATE listings SET trade_type='sale',sale_price=99500,sale_category='building',sale_details_json=?").run(JSON.stringify({scope:'whole_building',landAreaM2:160,totalDeposit:30000,monthlyIncome:350,descriptionText:'원본 설명'}));
  h.body.updated={};h.body.saleEdit={saleCategory:'building',original:{salePrice:99500,saleDetails:{landAreaM2:160,totalDeposit:30000,monthlyIncome:350}},patch:{salePrice:98000,monthlyIncome:370,loanAmount:25000}};
  h.body.saleEdit.original.saleDetails.loanAmount=null;return h;
}

test('v235 investment calculation uses all three known amounts, explicit zero and won precision',()=>{
  const window={};vm.runInNewContext(readFileSync(new URL('../js/sale-property-edit-v1.js',import.meta.url),'utf8'),{window});
  const calculate=window.JSSalePropertyEditV1.calculatedInvestmentV235;
  assert.equal(calculate(270000,155800,55000),59200);assert.equal(calculate(180000,73800,50000),56200);
  assert.equal(calculate(270000,155800,0),114200);assert.equal(calculate(1,.7,.2),.1);assert.equal(calculate(1,1,0),0);
  for(const invalid of ['',null,undefined,'no',-1,Infinity])assert.equal(calculate(270000,155800,invalid),null);
  assert.equal(calculate(0,0,0),null);assert.equal(calculate(1,2,0),null);assert.equal(calculate(Number.MAX_SAFE_INTEGER,0,0),null);
});
async function investmentFixtureV235(){
  const h=saleFixture(),details={totalDeposit:155800,loanAmount:55000,investmentAmount:null,descriptionText:'원본 보존'};
  h.db.exec("ALTER TABLE listing_sources ADD COLUMN missing_count INTEGER DEFAULT 0;ALTER TABLE listing_sources ADD COLUMN snapshot_hash TEXT;ALTER TABLE listing_sources ADD COLUMN last_collected_at TEXT;CREATE TABLE listing_source_availability(source_id TEXT PRIMARY KEY,kind TEXT,updated_at TEXT)");
  h.db.prepare('UPDATE listings SET sale_price=270000,sale_details_json=?').run(JSON.stringify(details));
  const proof=await hashSourceSnapshotProof(h.db.prepare(`SELECT ${sourceSnapshotProofSql()} AS proof FROM listings WHERE id='P1'`).get().proof);
  h.body.saleEdit={saleCategory:'building',original:{salePrice:270000,saleDetails:details},patch:{salePrice:270000,totalDeposit:155800,loanAmount:55000,investmentAmount:59200},investmentCalculationV235:{salePrice:270000,totalDeposit:155800,loanAmount:55000,sourceSnapshotKey:proof}};
  return h;
}
test('v235 automatic investment saves its exact master with the same acknowledged price deposit and loan basis',async()=>{
  const h=await investmentFixtureV235(),sources=h.db.prepare('SELECT * FROM listing_sources').all();
  h.db.exec("INSERT INTO listings(id,property_id,status,trade_type,sale_price,sale_details_json) VALUES('P2','P2','active','sale',300000,'{}')");
  const result=await h.save(h.body),row=h.db.prepare("SELECT * FROM listings WHERE id='P1'").get(),details=JSON.parse(row.sale_details_json);
  assert.equal(result.updated.saleDetails.investmentAmount,59200);assert.deepEqual(details.manualSaleFieldsV1,['totalDeposit','loanAmount','investmentAmount']);assert.equal(details.investmentAutoV235,true);
  assert.equal(details.totalDeposit,155800);assert.equal(details.loanAmount,55000);assert.equal(details.descriptionText,'원본 보존');
  assert.equal(h.db.prepare("SELECT sale_details_json FROM listings WHERE id='P2'").get().sale_details_json,'{}');assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),sources);h.db.close();
});
for(const field of ['salePrice','totalDeposit','loanAmount','sourceSnapshotKey'])test('v235 stale automatic investment rejects a concurrent '+field+' change',async()=>{
  const h=await investmentFixtureV235();if(field==='salePrice')h.db.exec('UPDATE listings SET sale_price=280000');
  else if(field==='sourceSnapshotKey')h.db.exec("UPDATE listing_sources SET snapshot_hash='new-proof'");
  else {const detail=JSON.parse(h.row().sale_details_json);detail[field]+=1000;h.db.prepare('UPDATE listings SET sale_details_json=?').run(JSON.stringify(detail));}
  await assert.rejects(h.save(h.body),{statusCode:409});assert.equal(h.history().length,0);assert.equal(JSON.parse(h.row().sale_details_json).investmentAmount,null);h.db.close();
});
test('v235 investment source proof participates in the atomic SQL write without relying on version increments',async()=>{
  const h=await investmentFixtureV235();h.race(db=>db.exec("UPDATE listing_sources SET snapshot_hash='raced-proof'"));
  await assert.rejects(h.save(h.body),{statusCode:409});assert.equal(h.history().length,0);assert.equal(JSON.parse(h.row().sale_details_json).investmentAmount,null);h.db.close();
});
test('v235 forged automatic totals are rejected while a separately chosen manual investment stays supported',async()=>{
  const h=await investmentFixtureV235();h.body.saleEdit.patch.investmentAmount=99999;await assert.rejects(h.save(h.body),{statusCode:400});assert.equal(h.history().length,0);
  delete h.body.saleEdit.investmentCalculationV235;const result=await h.save(h.body);assert.equal(result.updated.saleDetails.investmentAmount,99999);h.db.close();
});

test('sale edits persist separate sale columns with history, without touching lease fields, ads, media or contacts',async()=>{
  const h=saleFixture(),before=h.row(),sources=h.db.prepare('SELECT * FROM listing_sources').all(),media=h.db.prepare('SELECT * FROM listing_media').all();
  const result=await h.save(h.body),after=h.row(),details=JSON.parse(after.sale_details_json);
  assert.equal(after.sale_price,98000);assert.equal(details.monthlyIncome,370);assert.equal(details.loanAmount,25000);assert.equal(details.totalDeposit,30000);assert.equal(details.descriptionText,'원본 설명');assert.deepEqual(details.manualSaleFieldsV1,['monthlyIncome','loanAmount']);
  for(const key of ['id','property_id','deposit','monthly_rent','maintenance_fee','premium','area_m2','room','contacts_json','trade_type','sale_category'])assert.equal(after[key],before[key],key);
  assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),sources);assert.deepEqual(h.db.prepare('SELECT * FROM listing_media').all(),media);
  assert.equal(result.updated.salePrice,98000);assert.equal(h.history().length,1);assert.equal(JSON.parse(h.history()[0].after_json).sale_price,98000);h.db.close();
});
test('sale field conflicts preserve the draft, while unrelated simultaneous updates merge',async()=>{
  const h=saleFixture();h.db.prepare("UPDATE listings SET sale_details_json=json_set(sale_details_json,'$.grossAreaM2',500)").run();await h.save(h.body);assert.equal(JSON.parse(h.row().sale_details_json).grossAreaM2,500);h.db.close();
  const c=saleFixture();c.db.prepare("UPDATE listings SET sale_price=100000").run();await assert.rejects(c.save(c.body),{statusCode:409});assert.equal(c.row().sale_price,100000);assert.equal(c.history().length,0);c.db.close();
});
test('a concurrent sale change between read and write rejects the complete mutation',async()=>{
  const h=saleFixture();h.race(db=>db.exec('UPDATE listings SET sale_price=100000'));await assert.rejects(h.save(h.body),{statusCode:409});assert.equal(JSON.parse(h.row().sale_details_json).monthlyIncome,350);assert.equal(h.history().length,0);h.db.close();
});
test('sale mutations reject lease fields, land-only violations and invalid amounts',async()=>{
  for(const patch of [{salePrice:0},{salePrice:-5},{salePrice:true},{landAreaM2:0},{grossAreaM2:'bad'},{descriptionText:'replace original'}]){
    const h=saleFixture();h.body.saleEdit.patch=patch;await assert.rejects(h.save(h.body),{statusCode:400});assert.equal(h.history().length,0);h.db.close();
  }
  const h=saleFixture();h.body.updated={rent:999};await assert.rejects(h.save(h.body),{statusCode:400});h.db.close();
  const land=saleFixture();land.db.exec("UPDATE listings SET sale_category='land'");land.body.saleEdit.saleCategory='land';land.body.saleEdit.patch={monthlyIncome:100};await assert.rejects(land.save(land.body),{statusCode:400});land.db.close();
});
test('explicit clearing stays null rather than zero and is protected as one manual sale field',async()=>{
  const h=saleFixture();h.body.saleEdit.patch={loanAmount:null,monthlyIncome:0};await h.save(h.body);const d=JSON.parse(h.row().sale_details_json);assert.equal(d.loanAmount,null);assert.equal(d.monthlyIncome,0);assert.deepEqual(d.manualSaleFieldsV1,['loanAmount','monthlyIncome']);h.db.close();
});

function completedWithDetachedSource(h) {
  h.db.exec("UPDATE listings SET status='계약완료'; UPDATE listing_sources SET listing_id=NULL; UPDATE listing_media SET listing_id=NULL; UPDATE listing_contacts SET listing_id=NULL;");
  h.db.prepare("INSERT INTO listing_history(listing_id,action,actor_email,before_json,after_json) VALUES('P1','toggleDone','actor',?,?)")
    .run(JSON.stringify({ linkedSources: [{ id: "S1", active: 1 }] }), JSON.stringify({ status: "계약완료" }));
  h.body.originalValues[12] = "계약완료";
  h.body.updated.state = "";
}

test("failed restore CAS cannot create history or reconnect source/media/contact", async () => {
  const h = fixture(); completedWithDetachedSource(h);
  h.race(db => db.exec("UPDATE listings SET version=2"));
  await assert.rejects(h.save(h.body), { statusCode: 409 });
  assert.equal(h.row().status, "계약완료"); assert.equal(h.history().length, 1);
  for (const table of ["listing_sources", "listing_media", "listing_contacts"]) {
    assert.equal(h.db.prepare(`SELECT listing_id FROM ${table}`).get().listing_id, null);
  }
  h.db.close();
});

test("successful explicit restoration reconnects original source/media/contact atomically", async () => {
  const h = fixture(); completedWithDetachedSource(h);
  const result = await h.save(h.body);
  assert.equal(result.fullReload, true); assert.equal(result.restoredSourceCount, 1);
  assert.equal(h.row().status, "active"); assert.equal(h.history().length, 2);
  for (const table of ["listing_sources", "listing_media", "listing_contacts"]) {
    assert.equal(h.db.prepare(`SELECT listing_id FROM ${table}`).get().listing_id, "P1");
  }
  assert.equal(h.db.prepare("SELECT raw_json FROM listing_sources").get().raw_json, "원본 검수 자료");
  h.db.close();
});

test("failed recovery statement rolls back accepted edit and its history", async () => {
  const h = fixture(); completedWithDetachedSource(h);
  h.db.exec("CREATE TRIGGER fail_recovery BEFORE UPDATE ON listing_media BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");
  await assert.rejects(h.save(h.body), /synthetic failure/);
  assert.equal(h.row().status, "계약완료"); assert.equal(h.history().length, 1);
  assert.equal(h.db.prepare("SELECT listing_id FROM listing_sources").get().listing_id, null); h.db.close();
});

test("unchanged contacts are never replaced by stale form contacts", async () => {
  const h = fixture();
  const contacts = JSON.stringify([{ role: "임대인", phone: "010-1234-5678" }]);
  h.db.prepare("UPDATE listings SET contacts_json=?").run(contacts);
  h.body.updated.room = "102호";
  await h.save(h.body);
  assert.equal(h.row().contacts_json, contacts); h.db.close();
});

for(const [key,column] of [['landlordPhone','landlord_phone'],['tenantPhone','tenant_phone']])test('first manual '+key+' save is persisted with history proof while untouched contacts are untrusted',async()=>{
 const h=fixture();h.body.updated[key]='010-1234-5678';
 const originals=h.db.prepare('SELECT * FROM listing_sources').all();
 const result=await h.save(h.body);
 assert.equal(h.row()[column],'010-1234-5678');assert.equal(result.updated[key],'010-1234-5678');
 const fields=(await loadManualRepresentativeFields(h.env,['P1'])).get('P1');
 assert.ok(fields.has(column));assert.ok(!fields.has(column==='landlord_phone'?'tenant_phone':'landlord_phone'));
 assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),originals);h.db.close();
});

test('projected memo save is atomic and archives the exact previous raw memo',async()=>{
 const h=fixture(),sources=h.db.prepare('SELECT * FROM listing_sources').all();
 const result=await h.saveMemo({key:{propertyId:'P1'},memo:'정리한 메모',expectedMemoV144:'메모',contacts:[]});
 assert.equal(result.persisted,true);assert.equal(h.row().operating_memo,'정리한 메모');assert.equal(h.history().length,1);
 assert.equal(JSON.parse(h.history()[0].before_json).operating_memo,'메모');assert.deepEqual(h.db.prepare('SELECT * FROM listing_sources').all(),sources);h.db.close();
});
test('an already newer private memo cannot be replaced by a projected stale draft',async()=>{
 const h=fixture();h.db.exec("UPDATE listings SET operating_memo='새 현장메모'");
 await assert.rejects(h.saveMemo({key:{propertyId:'P1'},memo:'이전 초안',expectedMemoV144:'메모',contacts:[]}),{statusCode:409});
 assert.equal(h.row().operating_memo,'새 현장메모');assert.equal(h.history().length,0);h.db.close();
});
for(const increment of [false,true])test('projected memo CAS rejects a race without fake history, version bump='+increment,async()=>{
 const h=fixture();h.race(db=>db.exec("UPDATE listings SET operating_memo='동시메모'"+(increment?",version=2":"")));
 await assert.rejects(h.saveMemo({key:{propertyId:'P1'},memo:'초안',expectedMemoV144:'메모',contacts:[]}),{statusCode:409});
 assert.equal(h.row().operating_memo,'동시메모');assert.equal(h.history().length,0);h.db.close();
});


test('quoted memo CAS matches the exact raw value and leaves sources intact',async()=>{
 const h=fixture(),raw='건물 "인용" 원문';h.db.prepare('UPDATE listings SET operating_memo=?').run(raw);
 const result=await h.saveMemo({key:{propertyId:'P1'},memo:'직접 "수정" 기록',expectedMemoV144:raw,contacts:[]});
 assert.equal(result.memo,'직접 "수정" 기록');assert.equal(JSON.parse(h.history()[0].before_json).operating_memo,raw);h.db.close();
});
test('append intent keeps a newer memo and a same-address sibling instead of replacing a stale baseline',async()=>{
 const h=fixture(),latest='기존 "원문"\n[다른기기] 최신 기록',line='[26.11.12] 내 추가 기록';
 h.db.prepare('UPDATE listings SET operating_memo=?,version=3').run(latest);
 h.db.exec("INSERT INTO listings(id,property_id,operating_memo,status,version,contacts_json) VALUES('P2','P2','이웃 메모','active',1,'[]')");
 const result=await h.saveMemo({key:{propertyId:'P1'},memo:'오래된 메모\n'+line,expectedMemoV144:'오래된 메모',memoAppendV209:line,contacts:[]});
 assert.equal(result.memo,latest+'\n'+line);assert.equal(result.appendedLineV209,line);assert.equal(h.row().operating_memo,latest+'\n'+line);
 assert.equal(h.db.prepare("SELECT operating_memo FROM listings WHERE id='P2'").get().operating_memo,'이웃 메모');
 assert.equal(h.history().length,1);assert.equal(JSON.parse(h.history()[0].before_json).operating_memo,latest);h.db.close();
});
for(const invalid of [{memo:'바꿔치기',expectedMemoV144:'메모',memoAppendV209:'추가'},{memo:'메모\n추가',memoAppendV209:'추가'}])test('malformed append cannot bypass replacement protection '+JSON.stringify(invalid),async()=>{
 const h=fixture();await assert.rejects(h.saveMemo({key:{propertyId:'P1'},contacts:[],...invalid}),{statusCode:400});assert.equal(h.row().operating_memo,'메모');assert.equal(h.history().length,0);h.db.close();
});
test('append rejects a deletion or a write race atomically without fake history',async()=>{
 for(const deleted of [false,true]){const h=fixture(),line='[26.11.12] 추가';if(deleted)h.db.exec("UPDATE listings SET status='deleted'");else h.race(db=>db.exec("UPDATE listings SET operating_memo='동시 변경',version=2"));
  await assert.rejects(h.saveMemo({key:{propertyId:'P1'},memo:'메모\n'+line,expectedMemoV144:'메모',memoAppendV209:line,contacts:[]}),{statusCode:409});
  assert.equal(h.history().length,0);assert.equal(h.row().operating_memo,deleted?'메모':'동시 변경');h.db.close();}
});


test('v235 collection merge retains trusted automatic investment mode without accepting advertiser mode',()=>{
  const saved={totalDeposit:155800,loanAmount:55000,investmentAmount:59200,investmentAutoV235:true,manualSaleFieldsV1:['totalDeposit','loanAmount','investmentAmount']};
  const merged=mergeManualSaleDetails({totalDeposit:1,loanAmount:2,investmentAmount:3,descriptionText:'새 원본'},saved);
  assert.equal(merged.investmentAutoV235,true);assert.equal(merged.investmentAmount,59200);assert.equal(merged.descriptionText,'새 원본');
  assert.equal(mergeManualSaleDetails({investmentAutoV235:true},{investmentAmount:42000,manualSaleFieldsV1:['investmentAmount']}).investmentAutoV235,undefined);
  assert.equal(mergeManualSaleDetails({investmentAutoV235:true},{investmentAutoV235:true,manualSaleFieldsV1:['totalDeposit']}).investmentAutoV235,undefined);
});
test('v235 previously automatic master recalculates legacy basis-only edits and an explicit equal manual value removes automatic mode',()=>{
  const details={totalDeposit:155800,loanAmount:55000,investmentAmount:59200,investmentAutoV235:true,manualSaleFieldsV1:['totalDeposit','loanAmount','investmentAmount']};
  const before={trade_type:'sale',sale_category:'building',sale_price:270000,sale_details_json:JSON.stringify(details)};
  const edit={saleCategory:'building',original:{salePrice:270000,saleDetails:details},patch:{salePrice:280000}};
  assert.equal(salePropertyEditPatch(before,edit).value.saleDetails.investmentAmount,69200);
  edit.patch={salePrice:280000,investmentAmount:59200};const manual=salePropertyEditPatch(before,edit).value.saleDetails;
  assert.equal(manual.investmentAmount,59200);assert.equal(manual.investmentAutoV235,undefined);
  edit.patch={loanAmount:null};assert.equal(salePropertyEditPatch(before,edit).value.saleDetails.investmentAmount,null);
});
