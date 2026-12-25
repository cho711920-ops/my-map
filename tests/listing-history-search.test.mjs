import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { buildD1SheetCsv, handleD1GetAction, handleD1PostAction } from "../cloudflare/src/d1-api.js";

const user = { email: "owner@example.invalid", role: "owner" };

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const dir = new URL("../cloudflare/migrations/", import.meta.url);
  for (const file of readdirSync(dir).filter(file => file.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  function prepare(sql, args = []) {
    const indexes = [];
    const query = sql.replace(/\?(\d+)/g, (_, index) => { indexes.push(Number(index) - 1); return "?"; });
    const params = () => indexes.length ? indexes.map(index => args[index]) : args;
    return {
      bind: (...values) => prepare(sql, values),
      async first() { return db.prepare(query).get(...params()) || null; },
      async all() { return { results: db.prepare(query).all(...params()) }; },
      async run() { return { meta: { changes: Number(db.prepare(query).run(...params()).changes) } }; }
    };
  }
  const env = { DB: { prepare, async batch(statements) {
    db.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } } };
  const insertListing = db.prepare("INSERT INTO listings(id,property_id,title,building_name,address,room,status,operating_memo,monthly_rent) VALUES (?,?,?,?,?,?,?,?,?)");
  insertListing.run("a","test-123","가상 상가","가상빌딩","대전 서구 탄방동 646","4층","계약완료","최신 메모",150);
  insertListing.run("b","test-124","다른 상가","다른 건물","대전 서구 괴정동 35","1층","확인","다른 메모",90);
  const insertHistory = db.prepare("INSERT INTO listing_history(listing_id,action,before_json,after_json) VALUES (?,?,?,?)");
  const add = (id, action, before, after) => Number(insertHistory.run(id, action, JSON.stringify(before), JSON.stringify(after)).lastInsertRowid);
  return { db, add, get: params => handleD1GetAction(env, user, params), post: (body, actor=user) => handleD1PostAction(env, actor, body),
    sheet: () => buildD1SheetCsv(env) };
}

test("history search finds older literal matches before pagination and filters by transitions into completed", async t => {
  const f = fixture(t);
  const old = f.add("a","toggleDone",{status:"active"},{status:"계약완료"});
  f.add("a","updateProperty",{status:"계약완료",monthly_rent:130},{status:"계약완료",monthly_rent:150});
  f.add("a","updateProperty",{status:"계약완료"},{status:"확인"});
  for (let i = 0; i < 23; i++) f.add("a","updateProperty",{state:"보류"},{state:"계약완료"});
  for (let i = 0; i < 75; i++) f.add("b","updatePropertyMemo",{memo:"전"},{memo:"후"});
  const query = { action:"listingHistory", search:"탄방동646", completedOnly:"1", limit:20 };
  const first = await f.get(query);
  assert.equal(first.items.length,20);
  assert.ok(first.items.every(item => item.propertyId==="test-123" && item.currentStatus==="계약완료"));
  const second = await f.get({ ...query, cursor:first.nextCursor });
  assert.equal(second.items.length,4);
  assert.equal(second.items.at(-1).id,old);
  assert.equal(second.nextCursor,0);
  for (const search of ["가상 빌딩","TEST-123"]) {
    assert.equal((await f.get({ ...query, search })).items[0].propertyId,"test-123");
  }
  assert.equal((await f.get({ ...query, search:"%" })).items.length,0);
});

test("a hold note is private to exact point reads, rejects stale edits and clears with hold", async t => {
  const f=fixture(t),original=Array(13).fill(null);
  original[12]="확인";
  const request={action:"updateProperty",key:{propertyId:"test-124"},originalValues:original,
    editedFields:["state"],updated:{state:"보류"},holdReason:"other",expectedHoldReason:""};
  for (const holdNote of [null, false, 0, {}, "가".repeat(161)]) {
    await assert.rejects(f.post({...request,holdNote,expectedHoldNote:""}),/160/);
  }
  const note='현장 재확인, "수요일"\n<p>출입문</p>';
  const saved=await f.post({...request,holdNote:note,expectedHoldNote:""});
  assert.equal(saved.updated.holdNote,note);
  assert.equal(saved.updated.holdNotePresent,true);
  assert.equal(saved.operationAdjustments.availabilityUnchanged,false,"a status change recounts");
  const point={action:"listingHoldNotes",ids:"test-123,test-124"};
  assert.deepEqual((await f.get(point)).items.map(row=>({...row})),[{propertyId:"test-124",holdNote:note}]);
  const changes=await f.get({action:"listingChanges",ids:"test-124"});
  assert.equal(changes.items[0].hold_note_present,1);
  assert.equal(changes.items[0].hold_note,undefined);
  const sheet=await f.sheet();
  assert.ok(!sheet.includes("출입문"));
  assert.ok(sheet.split("\r\n").some(row=>row.includes("test-124")&&row.endsWith(",other,1")));
  original[12]="보류";
  const edit={...request,expectedHoldReason:"other",holdNote:"다음 주 확인"};
  await assert.rejects(f.post({...edit,expectedHoldNote:""}),/다른 작업에서/);
  assert.equal((await f.post({...edit,expectedHoldNote:note})).updated.holdNote,"다음 주 확인");
  assert.equal(f.db.prepare("SELECT operating_memo FROM listings WHERE id='b'").get().operating_memo,"다른 메모");
  const switched=await f.post({...request,holdReason:"residential",expectedHoldReason:"other"});
  assert.deepEqual(switched.changedFields,["hold_reason","hold_note"]);
  assert.equal(switched.operationAdjustments.availabilityUnchanged,true,"other edits skip the recount");
  assert.deepEqual((await f.get(point)).items,[]);
  assert.equal(f.db.prepare("SELECT hold_note FROM listings WHERE id='b'").get().hold_note,"");
});

test("other holds accept blank notes and clearing one requires its current text", async t => {
  const f=fixture(t),original=Array(13).fill(null);
  original[12]="확인";
  const request={action:"updateProperty",key:{propertyId:"test-124"},originalValues:original,
    editedFields:["state"],updated:{state:"보류"},holdReason:"other",expectedHoldReason:""};
  const first=await f.post({...request,holdNote:"  \n\t　",expectedHoldNote:""});
  assert.deepEqual(first.changedFields,["status","hold_reason"]);
  assert.equal(first.updated.holdNote,"");
  assert.equal(first.updated.holdNotePresent,false);
  original[12]="보류";
  request.expectedHoldReason="other";
  const note="현장 재확인";
  await f.post({...request,holdNote:note,expectedHoldNote:""});
  await assert.rejects(f.post({...request,holdNote:"",expectedHoldNote:""}),/다른 작업에서/);
  await assert.rejects(f.post({...request,holdNote:""}),/160/);
  const clear=await f.post({...request,holdNote:"",expectedHoldNote:note});
  assert.deepEqual(clear.changedFields,["hold_note"]);
  assert.equal(clear.updated.holdNotePresent,false);
  assert.deepEqual({...f.db.prepare("SELECT status,hold_reason,hold_note,operating_memo FROM listings WHERE id='b'").get()},
    {status:"보류",hold_reason:"other",hold_note:"",operating_memo:"다른 메모"});
  assert.equal((await f.get({action:"listingChanges",ids:"test-124"})).items[0].hold_note_present,0);
  assert.ok((await f.sheet()).split("\r\n").some(row=>row.includes("test-124")&&row.endsWith(",other,")));
});

test("a hold reason persists for one exact listing and is cleared when the listing leaves hold", async t => {
  const f = fixture(t);
  const original = Array(13).fill(null);
  original[12] = "확인";
  const request = { action:"updateProperty", key:{propertyId:"test-124"}, originalValues:original,
    editedFields:["state"], updated:{state:"보류"}, holdReason:"phone", expectedHoldReason:"" };
  const saved = await f.post(request);
  assert.equal(saved.updated.holdReason,"phone");
  assert.deepEqual(saved.changedFields,["status","hold_reason"]);
  await assert.rejects(f.post(request),/다른 작업에서/);
  assert.deepEqual((await f.get({action:"listingChanges",ids:"test-124"})).items.map(row=>row.hold_reason),["phone"]);
  const sheet = await f.sheet();
  assert.match(sheet.split("\r\n")[0],/보류사유,보류메모유무$/);
  assert.ok(sheet.split("\r\n").some(row=>row.includes("test-124")&&row.endsWith(",phone,")));
  original[12] = "보류";
  await assert.rejects(f.post({...request,holdReason:"other"}),/다른 작업에서/);
  const changed = await f.post({...request,holdReason:"other",expectedHoldReason:"phone"});
  assert.deepEqual(changed.changedFields,["hold_reason"]);
  const residential = await f.post({...request,holdReason:"residential",expectedHoldReason:"other"});
  assert.equal(residential.updated.holdReason,"residential");
  assert.deepEqual((await f.get({action:"listingChanges",ids:"test-124"})).items.map(row=>row.hold_reason),["residential"]);
  assert.ok((await f.sheet()).split("\r\n").some(row=>row.includes("test-124")&&row.endsWith(",residential,")));
  await assert.rejects(f.post({...request,holdReason:"phone",expectedHoldReason:"other"}),/다른 작업에서/);
  await assert.rejects(f.post({...request,holdReason:"unsupported",expectedHoldReason:"residential"}),/보류 사유/);
  assert.equal((await f.post({...request,holdReason:"residential",expectedHoldReason:"residential"})).updated.holdReason,"residential");
  await assert.rejects(f.post({...request,updated:{state:"미확인"}}),/보류 사유/);
  const cleared = await f.post({action:"updateProperty",key:request.key,originalValues:original,
    editedFields:["state"],updated:{state:"미확인"}});
  assert.equal(cleared.updated.holdReason,"");
  await assert.rejects(f.post({...request,holdReason:"phone",expectedHoldReason:"other"}),/다른 작업에서/);
  const otherListing = f.db.prepare("SELECT status,hold_reason,operating_memo FROM listings WHERE id='a'").get();
  assert.deepEqual({...otherListing},{status:"계약완료",hold_reason:"",operating_memo:"최신 메모"});
  f.db.exec("UPDATE listings SET status='보류',hold_reason='phone' WHERE id='b'");
  f.db.exec("UPDATE listings SET status='계약완료' WHERE id='b'");
  assert.equal(f.db.prepare("SELECT hold_reason FROM listings WHERE id='b'").get().hold_reason,"");
});

test("residential hold migration preserves previous reasons and status clearing", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE listings (id TEXT PRIMARY KEY, status TEXT, updated_at TEXT DEFAULT 'unchanged')");
  const migrations = new URL("../cloudflare/migrations/", import.meta.url);
  db.exec(readFileSync(new URL("0032_listing_hold_reason.sql",migrations),"utf8"));
  db.exec("INSERT INTO listings (id,status,hold_reason) VALUES ('a','보류','phone'),('b','보류','other'),('c','확인','')");
  const rows = () => db.prepare("SELECT * FROM listings ORDER BY id").all();
  const before = rows();
  db.exec(readFileSync(new URL("0033_listing_hold_reason_residential.sql",migrations),"utf8"));
  assert.deepEqual(rows(),before);
  db.exec("UPDATE listings SET hold_reason='residential' WHERE id='a'");
  assert.throws(() => db.exec("UPDATE listings SET hold_reason='invalid' WHERE id='a'"),/CHECK constraint/);
  db.exec("UPDATE listings SET status='확인' WHERE id='a'");
  assert.deepEqual(rows().map(row=>row.hold_reason),["","other",""]);
});

test("reopening the latest contract completion preserves prices and notes and reconnects only eligible original sources", async t => {
  const f = fixture(t);
  const old = f.add("a","toggleDone",{status:"active"},{status:"계약완료"});
  const snapshot = [{id:"unassigned"},{id:"other"}];
  const latest = f.add("a","updateProperty",{status:"확인",operating_memo:"과거",linkedSources:snapshot},{status:"계약완료",operating_memo:"과거 완료"});
  for (let i = 0; i < 24; i++) f.add("a","updateProperty",{status:"계약완료",monthly_rent:i},{status:"계약완료",monthly_rent:i+1});
  f.db.exec("INSERT INTO listing_sources(id,listing_id,source,source_listing_id) VALUES ('unassigned',NULL,'네이버','1'),('other','b','네이버','2')");
  const request = { action:"listingHistoryRestorePreview", reopenCompleted:"1", historyId:latest };
  await assert.rejects(f.get({ ...request, historyId:old }), /최신 계약완료 기록/);
  const preview = await f.get(request);
  assert.equal(preview.address,"대전 서구 탄방동 646");
  assert.deepEqual(preview.fields.map(field => [field.field,field.current,field.target]),[["status","계약완료","확인"]]);
  const body = { action:"restoreListingHistory", reopenCompleted:true, historyId:latest, expectedVersion:preview.expectedVersion,
    expectedPropertyId:"test-123", fields:["status"], expectedValues:{status:"계약완료"} };
  await assert.rejects(f.post(body,{email:"member@example.invalid",role:"member"}), /관리자만/);
  await assert.rejects(f.post({ ...body, expectedVersion:preview.expectedVersion-1 }), /다른 작업에서/);
  await assert.rejects(f.post({ ...body, expectedPropertyId:"test-124" }), /다른 작업에서/);
  const saved = await f.post(body);
  assert.equal(saved.fullReload,true);
  assert.equal(saved.restoredSourceCount,1);
  assert.equal(saved.sourceConflicts,1);
  const row=f.db.prepare("SELECT status,monthly_rent,operating_memo FROM listings WHERE id='a'").get();
  assert.deepEqual({ ...row },{status:"확인",monthly_rent:150,operating_memo:"최신 메모"});
  assert.equal(f.db.prepare("SELECT listing_id FROM listing_sources WHERE id='unassigned'").get().listing_id,"a");
  assert.equal(f.db.prepare("SELECT listing_id FROM listing_sources WHERE id='other'").get().listing_id,"b");
  await assert.rejects(f.post(body), /현재 계약완료인 매물/);
});

test("memo edits list only the lines this account typed into this listing", async t => {
  const f = fixture(t);
  const add = (id, action, actor, before, after) => f.db.prepare("INSERT INTO listing_history(listing_id,action,actor_email,before_json,after_json,created_at) VALUES (?,?,?,?,?,?)")
    .run(id, action, actor, JSON.stringify(before), JSON.stringify(after), "2026-12-24 01:02:03");
  const mine = "Owner@example.invalid", get = () => f.get({ action: "listingHistory", memoOnly: "1", propertyId: "test-123" });
  assert.deepEqual((await get()).edits, []);
  add("a", "updatePropertyMemo", mine, { operating_memo: "광고 글" }, { operating_memo: "광고 글\n[26.12.24] 통화함" });
  add("a", "updateProperty", mine, { operating_memo: "광고 글\n[26.12.24] 통화함", deposit: 1 }, { operating_memo: "고친 글\n[26.12.24] 통화함", deposit: 2 });
  add("a", "updateProperty", mine, { operating_memo: "고친 글", deposit: 2 }, { operating_memo: "고친 글", deposit: 3 });
  add("a", "updatePropertyMemo", "staff@example.invalid", { operating_memo: "" }, { operating_memo: "직원 글" });
  add("a", "collected", mine, { operating_memo: "" }, { operating_memo: "수집 글" });
  add("b", "updatePropertyMemo", mine, { operating_memo: "" }, { operating_memo: "다른 매물" });
  assert.deepEqual((await get()).edits, [
    { at: "2026-12-24T01:02:03Z", added: true, lines: ["[26.12.24] 통화함"] },
    { at: "2026-12-24T01:02:03Z", added: false, lines: ["고친 글"] }
  ]);
  // A collected description comes with both texts: the editor opens it tidied.
  const before = "(확인매물) / 주차가능. 화장실 있음", after = "(확인매물) / 주차가능.\n화장실 있음\n통화함";
  add("a", "updatePropertyMemo", mine, { operating_memo: before }, { operating_memo: after });
  add("a", "updatePropertyMemo", mine, { operating_memo: after }, { operating_memo: after + "\n또 통화함" });
  assert.deepEqual((await get()).edits.slice(2), [
    { at: "2026-12-24T01:02:03Z", added: false, lines: after.split("\n"), before, after },
    { at: "2026-12-24T01:02:03Z", added: true, lines: ["또 통화함"] }
  ]);
});
