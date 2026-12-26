import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { buildD1SheetCsv, handleD1GetAction } from "../cloudflare/src/d1-api.js";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE listings (
      id TEXT PRIMARY KEY, property_id TEXT, status TEXT, main_source TEXT,
      title TEXT, building_name TEXT, address TEXT, room TEXT, listing_type TEXT,
      deposit REAL, monthly_rent REAL, maintenance_fee REAL, premium REAL, area_m2 REAL,
      landlord_phone TEXT, tenant_phone TEXT, operating_memo TEXT, first_collected_at TEXT,
      source_url TEXT, contacts_json TEXT, building_year TEXT, building_elevators INTEGER,
      building_approval_date TEXT, building_info_checked_at TEXT, building_info_status TEXT,
      registration_at TEXT, last_collected_at TEXT, latitude REAL, longitude REAL,
      building_elevator_capacity INTEGER, trade_type TEXT, sale_category TEXT, sale_price REAL,
      version INTEGER DEFAULT 1, updated_at TEXT DEFAULT '2026-09-10T00:00:00Z'
    );
    CREATE UNIQUE INDEX idx_listings_property_id ON listings(property_id) WHERE property_id<>'';
    CREATE TABLE listing_sources (
      id TEXT PRIMARY KEY, listing_id TEXT, source TEXT, source_listing_id TEXT,
      snapshot_hash TEXT DEFAULT '',
      active INTEGER, missing_count INTEGER DEFAULT 0, list_snapshot_json TEXT DEFAULT '{}',
      raw_json TEXT DEFAULT '{}', last_collected_at TEXT DEFAULT '', source_url TEXT DEFAULT '', updated_at TEXT DEFAULT ''
    );
    CREATE TABLE listing_media (
      id TEXT PRIMARY KEY, listing_id TEXT, source_id TEXT, external_url TEXT,
      r2_key TEXT DEFAULT '', thumbnail_r2_key TEXT DEFAULT '', sort_order INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active'
    );
    CREATE TABLE listing_contacts (
      id TEXT PRIMARY KEY, listing_id TEXT, source_id TEXT, role TEXT, name TEXT, phone TEXT,
      normalized_phone TEXT, status TEXT DEFAULT 'active', first_seen_at TEXT, last_seen_at TEXT
    );
    CREATE TABLE listing_history (
      id INTEGER PRIMARY KEY, listing_id TEXT, action TEXT, before_json TEXT, after_json TEXT
    );
    CREATE TABLE operations_snapshots (snapshot_key TEXT PRIMARY KEY, payload_json TEXT, calculated_at TEXT, updated_at TEXT);
  `);
  // The application queries this table directly, so migration 0020 must be
  // applied before publishing the Worker code that introduces the read guard.
  sqlite.exec(readFileSync(new URL("../cloudflare/migrations/0020_listing_data_quality_holds.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../cloudflare/migrations/0023_quick_add_sale_details.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../cloudflare/migrations/0032_listing_hold_reason.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../cloudflare/migrations/0034_listing_hold_note.sql", import.meta.url), "utf8"));
  const rows = [
    ["P-visible", "공개매물", "대전 서구 공개로 1"],
    ["P-held", "차단매물", "대전 서구 차단로 2"],
    ["P-resolved", "해제매물", "대전 서구 해제로 3"],
    ["P-nonblock", "검토표시매물", "대전 서구 검토로 4"],
    ["P-held-fallback", "차단대체매물", "대전 서구 대체로 5"]
  ];
  const listingInsert = sqlite.prepare(`INSERT INTO listings (
    id,property_id,status,main_source,title,building_name,address,room,listing_type,
    deposit,monthly_rent,maintenance_fee,premium,area_m2,contacts_json,registration_at,
    first_collected_at,last_collected_at,trade_type,version
  ) VALUES (?,?, 'active','네이버',?,?,?,'1층','일반상가',1000,80,5,0,33,'[]',
    '2026-09-10T00:00:00Z','2026-09-10T00:00:00Z','2026-09-10T00:00:00Z','lease',1)`);
  const sourceInsert = sqlite.prepare(`INSERT INTO listing_sources (
    id,listing_id,source,source_listing_id,active,missing_count,list_snapshot_json,raw_json,last_collected_at
  ) VALUES (?,?,?,?,?,?,?, '{}','2026-09-10T00:00:00Z')`);
  rows.forEach(([id, title, address], index) => {
    listingInsert.run(id, id, title, title, address);
    sqlite.prepare(`UPDATE listings SET operating_memo=? WHERE id=?`).run(
      `임)010-2000-${String(index).padStart(4, "0")}`, id
    );
    const active = id === "P-held-fallback" ? 0 : 1;
    const missing = active ? 0 : 3;
    sourceInsert.run(`S-${id}`, id, "네이버", String(1000 + index), active, missing, JSON.stringify({
      propertyId: id, originalId: `naver:${1000 + index}`, source: "네이버", buildingName: title,
      address, room: "1층", tradeType: "lease", deposit: 1000, rent: 80
    }));
    sourceInsert.run(`G-${id}`, id, "공실박스", String(2000 + index), 0, 3, JSON.stringify({
      propertyId: id, originalId: `gongsil:${2000 + index}`, source: "공실박스", buildingName: title,
      address, room: "1층", tradeType: "lease", deposit: 1000, rent: 80
    }));
    sqlite.prepare(`INSERT INTO listing_contacts (
      id,listing_id,source_id,role,name,phone,normalized_phone,status,first_seen_at,last_seen_at
    ) VALUES (?,?,?,?,?,?,?,'active','2026-09-10T00:00:00Z','2026-09-10T00:00:00Z')`).run(
      `C-${id}`, id, `G-${id}`, "임대인", `${title} 연락처`, `010-1000-${String(index).padStart(4, "0")}`,
      `0101000${String(index).padStart(4, "0")}`
    );
  });
  const holdInsert = sqlite.prepare(`INSERT INTO listing_data_quality_holds
    (listing_id,issue_code,state,blocks_publication) VALUES (?,?,?,?)`);
  holdInsert.run("P-held", "lease_sale_contamination", "open", 1);
  holdInsert.run("P-held-fallback", "lease_sale_contamination", "open", 1);
  holdInsert.run("P-resolved", "lease_sale_contamination", "resolved", 1);
  holdInsert.run("P-nonblock", "review_note", "open", 0);
  sqlite.exec(readFileSync(new URL("../cloudflare/migrations/0027_source_candidate_evidence.sql", import.meta.url), "utf8"));

  const prepare = (sql) => {
    const statement = sqlite.prepare(sql);
    return {
      args: [],
      bind(...args) { this.args = args; return this; },
      async first() { return statement.get(...this.args) || null; },
      async all() { return { results: statement.all(...this.args) }; },
      async run() {
        const result = statement.run(...this.args);
        return { success: true, meta: { changes: Number(result.changes) } };
      }
    };
  };
  return { sqlite, env: { DB: { prepare } } };
}

test('v230 exact contact proof reads use the existing partial ID index for both consistency checks',async()=>{
  const {sqlite,env}=database(),plans=[],prepare=env.DB.prepare;
  env.DB.prepare=sql=>{const statement=prepare(sql),bind=statement.bind;statement.bind=function(...args){
    if(sql.includes('FROM listings WHERE property_id=?1'))plans.push(sqlite.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail));
    return bind.apply(this,args);
  };return statement;};
  try{
    const data=await handleD1GetAction(env,{},{action:'listingChanges',ids:'P-visible'});
    await handleD1GetAction(env,{},{action:'unifiedListingContacts',card:'171',propertyId:'P-visible',proof:data.items[0].source_snapshot_key});
    assert.equal(plans.length,2);for(const plan of plans)assert.ok(plan.some(line=>line.includes('SEARCH listings USING INDEX idx_listings_property_id')));
  }finally{sqlite.close();}
});

test('v230 detail accepts either exact public or internal ID through indexed parent lookup',async()=>{
  const {sqlite,env}=database(),plans=[],prepare=env.DB.prepare;
  sqlite.prepare("UPDATE listings SET property_id='PUBLIC-visible' WHERE id='P-visible'").run();
  env.DB.prepare=sql=>{const statement=prepare(sql),bind=statement.bind;statement.bind=function(...args){
    if(sql.startsWith('SELECT id, property_id FROM listings WHERE (('))plans.push(sqlite.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail));
    return bind.apply(this,args);
  };return statement;};
  try{
    const external=await handleD1GetAction(env,{},{action:'unifiedListingDetail',propertyId:'PUBLIC-visible'});
    const internal=await handleD1GetAction(env,{},{action:'unifiedListingDetail',propertyId:'P-visible'});
    assert.ok(external.originals.length);assert.deepEqual(external.originals,internal.originals);
    assert.equal(plans.length,2);for(const plan of plans){assert.ok(plan.some(line=>line.includes('SEARCH listings USING INDEX idx_listings_property_id')));assert.ok(!plan.some(line=>line.startsWith('SCAN listings')));}
  }finally{sqlite.close();}
});

test("phone card is exact-ID, proof-checked, small, read-only and retains manual phone authority", async () => {
  const {sqlite,env}=database(),user={email:'reader@example.test',role:'member'};
  try{
    sqlite.exec(`UPDATE listings SET landlord_phone='010-1234-5678',tenant_phone='010-9876-5432',main_source='네이버' WHERE id='P-visible';
      INSERT INTO listing_history(listing_id,action,before_json,after_json) VALUES('P-visible','updateProperty','{"landlord_phone":""}','{"landlord_phone":"010-1234-5678"}');`);
    const changes=await handleD1GetAction(env,user,{action:'listingChanges',ids:'P-visible'}),proof=changes.items[0].source_snapshot_key;
    const before=sqlite.prepare('SELECT * FROM listings').all();
    const result=await handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'P-visible',proof});
    assert.equal(result.propertyId,'P-visible');assert.equal(result.contacts.length,1);
    assert.equal(result.cardV171.landlordPhone,'010-1234-5678');
    assert.deepEqual(result.cardV171.manualFinancialFieldsV106,['landlord_phone']);
    assert.equal(result.cardV171.sourceSnapshotKey,proof);
    assert.equal(result.items,undefined);assert.equal(result.unified,undefined);
    assert.equal(result.cardV171.rent,undefined);assert.equal(result.cardV171.images,undefined);
    assert.deepEqual(sqlite.prepare('SELECT * FROM listings').all(),before);
    await assert.rejects(handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'P-visible',proof,expectedAccountEmail:'other@example.test'}),{statusCode:409});
    await assert.rejects(handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'P-held',proof}),{statusCode:409});
    await assert.rejects(handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'P-nonblock',proof}),{statusCode:409});
    await assert.rejects(handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'P-visible',proof:'wrong'}),{statusCode:400});
    sqlite.exec(`UPDATE listings SET property_id='PUBLIC-visible' WHERE id='P-visible'`);
    const publicResult=await handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'PUBLIC-visible',proof});
    assert.equal(publicResult.propertyId,'PUBLIC-visible');assert.equal(publicResult.contacts[0].id,'C-P-visible');
    const originalPrepare=env.DB.prepare;
    env.DB.prepare=sql=>{const statement=originalPrepare(sql);if(sql.includes('FROM listing_history WHERE')){
      const all=statement.all.bind(statement);statement.all=async()=>{const result=await all();sqlite.exec(`UPDATE listings SET version=version+1 WHERE id='P-visible'`);return result;};
    }return statement;};
    await assert.rejects(handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'PUBLIC-visible',proof}),{statusCode:409});
    env.DB.prepare=originalPrepare;
    sqlite.exec(`UPDATE listings SET version=version+1 WHERE id='P-visible'`);
    await assert.rejects(handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',propertyId:'PUBLIC-visible',proof}),{statusCode:409});
  }finally{sqlite.close();}
});

test("linked contacts resolve unique public or internal IDs, never an ambiguous unverified ID", async () => {
  const {sqlite,env}=database(), plans=[], prepare=env.DB.prepare;
  const linked=(propertyId)=>handleD1GetAction(env,{},{action:'unifiedListingContacts',propertyId});
  try {
    sqlite.exec(`CREATE INDEX idx_listing_contacts_listing ON listing_contacts(listing_id,status);
      UPDATE listings SET property_id='PUBLIC-visible' WHERE id='P-visible';`);
    env.DB.prepare=sql=>{
      const statement=prepare(sql), bind=statement.bind;
      statement.bind=function(...args){
        if(sql.includes('FROM listing_contacts c'))plans.push(sqlite.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail));
        return bind.apply(this,args);
      };
      return statement;
    };
    for (const propertyId of ['PUBLIC-visible','P-visible']) {
      const result=await linked(propertyId);
      assert.equal(result.propertyId,propertyId);
      assert.deepEqual(result.contacts.map(c=>c.id),['C-P-visible']);
    }
    assert.equal(plans.length,2);
    for(const plan of plans){
      assert.ok(plan.some(line=>line.includes('SEARCH listings USING INDEX idx_listings_property_id')));
      assert.ok(plan.some(line=>line.includes('SEARCH c USING INDEX idx_listing_contacts_listing')));
      assert.ok(!plan.some(line=>line.startsWith('SCAN listings')));
    }
    sqlite.exec("UPDATE listings SET property_id='P-visible' WHERE id='P-resolved'");
    assert.deepEqual((await linked('P-visible')).contacts,[]);
    const changes=await handleD1GetAction(env,{},{action:'listingChanges',ids:'PUBLIC-visible'});
    const card=await handleD1GetAction(env,{},{action:'unifiedListingContacts',card:'171',
      propertyId:'PUBLIC-visible',proof:changes.items[0].source_snapshot_key});
    assert.deepEqual(card.contacts.map(c=>c.id),['C-P-visible'],'verified internal ID must not be reinterpreted');
    sqlite.exec("UPDATE listings SET status='deleted' WHERE id='P-visible'");
    assert.deepEqual((await linked('PUBLIC-visible')).contacts,[]);
    assert.deepEqual((await linked('P-visible')).contacts,[]);
    const longId='A'.repeat(100);
    sqlite.prepare("UPDATE listings SET property_id=? WHERE id='P-resolved'").run(longId);
    assert.deepEqual((await linked(longId+'X')).contacts,[],'never truncate to another master');
  } finally {sqlite.close();}
});

test("Tell suppresses a removed linked tenant without hiding an owner or manual memo", async () => {
  const {sqlite,env}=database();
  const tell=async query=>(await handleD1GetAction(env,{},{action:'tellContacts',query})).contacts;
  try {
    sqlite.exec(`UPDATE listings SET contacts_json='[{"role":"세","phone":"010-1234-5678","removedTenantV255":true}]'
        WHERE id='P-visible';
      UPDATE listing_contacts SET role='세입자',phone='010-1234-5678',normalized_phone='01012345678' WHERE id='C-P-visible';`);
    assert.deepEqual(await tell('01012345678'),[]);
    assert.deepEqual((await tell('공개매물')).map(c=>c.contactSource),['직접 메모']);
    sqlite.exec("UPDATE listing_contacts SET role='임대인' WHERE id='C-P-visible'");
    assert.deepEqual((await tell('01012345678')).map(c=>c.id),['C-P-visible']);
  } finally {sqlite.close();}
});

test("linked contacts use the same valid digits for counts, popup and removed-tenant matching", async () => {
  const {sqlite,env}=database();
  try {
    sqlite.exec(`UPDATE listing_sources SET active=1,missing_count=0 WHERE id='G-P-visible';
      UPDATE listings SET contacts_json='[{"role":"세","phone":"010-1234-5678","removedTenantV255":true}]' WHERE id='P-visible';
      UPDATE listing_contacts SET role='세입자',phone='010-1234-5678',normalized_phone='010-1234-5678' WHERE id='C-P-visible';
      INSERT INTO listing_contacts(id,listing_id,source_id,role,phone,normalized_phone,status) VALUES
        ('fallback-removed','P-visible','G-P-visible','세','010 1234 5678','invalid','active'),
        ('shared-owner','P-visible','G-P-visible','임대인','010-1234-5678','invalid','active'),
        ('fallback-valid','P-visible','G-P-visible','세','042-123-4567','','active'),
        ('formatted-valid','P-visible','G-P-visible','세','','(02) 123.4567','active'),
        ('token','P-visible','G-P-visible','세','token01012345678','token01012345678','active');`);
    const result=await handleD1GetAction(env,{},{action:'unifiedListingContacts',propertyId:'P-visible'});
    assert.deepEqual(result.contacts.map(c=>[c.id,c.phone]),[
      ['shared-owner','010-1234-5678'],['fallback-valid','042-123-4567'],['formatted-valid','02-123-4567']
    ]);
    const unified=await handleD1GetAction(env,{},{action:'unifiedListings'});
    const source=unified.groups['P-visible'].find(row=>row[unified.fields.indexOf('source')]==='공실박스');
    assert.equal(source[unified.fields.indexOf('contactCount')],result.contactCount);
  } finally {sqlite.close();}
});

test("linked contact counts and the popup reject stored tokens and another master's numbers", async () => {
  const {sqlite,env}=database(),user={email:'reader@example.test',role:'member'};
  try {
    sqlite.exec(`UPDATE listing_sources SET active=1,missing_count=0,
      list_snapshot_json=json_set(list_snapshot_json,'$.contactCount',4) WHERE id='G-P-visible';
      INSERT INTO listing_contacts(id,listing_id,source_id,role,phone,normalized_phone,status)
      VALUES ('bad','P-visible','G-P-visible','임','${'9'.repeat(46)}','${'9'.repeat(46)}','active'),
        ('mismatch','P-visible','G-P-resolved','세','010-7777-4444','01077774444','active'),
        ('removed','P-visible','G-P-visible','세','010-9999-5555','01099995555','deleted');`);
    const linked=await handleD1GetAction(env,user,{action:'unifiedListingContacts',propertyId:'P-visible'});
    const contactCount=async()=>{
      const unified=await handleD1GetAction(env,user,{action:'unifiedListings'});
      return unified.groups['P-visible'].find(row=>row[unified.fields.indexOf('source')]==='공실박스')[unified.fields.indexOf('contactCount')];
    };
    assert.deepEqual(linked.contacts.map(contact=>contact.id),['C-P-visible']);
    assert.equal(await contactCount(),1);
    sqlite.exec("UPDATE listing_contacts SET status='deleted' WHERE id='C-P-visible'");
    assert.equal((await handleD1GetAction(env,user,{action:'unifiedListingContacts',propertyId:'P-visible'})).contactCount,0);
    assert.equal(await contactCount(),0);
  } finally {sqlite.close();}
});

test("linked contact counts exclude only the master's removed tenant, before opening the popup", async () => {
  const {sqlite,env}=database(),user={email:'reader@example.test',role:'member'};
  try {
    sqlite.exec(`UPDATE listing_sources SET active=1,missing_count=0 WHERE source='공실박스';
      UPDATE listing_contacts SET role='세입자',phone='010-1234-5678',normalized_phone='01012345678';
      UPDATE listings SET main_source='공실박스',operating_memo='',contacts_json='[{"role":"세","phone":"010-1234-5678","removedTenantV255":true}]'
        WHERE id='P-visible';`);
    async function count(id) {
      const result=await handleD1GetAction(env,user,{action:'unifiedListings'});
      assert.ok(!JSON.stringify(result).includes('01012345678'));
      assert.ok(!JSON.stringify(result).includes('010-1234-5678'));
      return result.groups[id].find(row=>row[result.fields.indexOf('source')]==='공실박스')[result.fields.indexOf('contactCount')];
    }
    assert.equal(await count('P-visible'),0);
    assert.equal(await count('P-resolved'),1,'the same number is still valid on a different master');
    const changes=await handleD1GetAction(env,user,{action:'listingOriginals',ids:'P-visible'});
    assert.equal(changes.unified.groups['P-visible'].find(row=>row[changes.unified.fields.indexOf('source')]==='공실박스')[changes.unified.fields.indexOf('contactCount')],0);
    const popup=await handleD1GetAction(env,user,{action:'unifiedListingContacts',card:'171',
      propertyId:'P-visible',proof:changes.items[0].source_snapshot_key});
    assert.equal(popup.contacts.length,0);
    sqlite.exec(`INSERT INTO listing_contacts(id,listing_id,source_id,role,normalized_phone,status)
      VALUES('shared','P-visible','G-P-visible','임대인','01012345678','active'),
            ('other','P-visible','G-P-visible','세입자','01044445555','active')`);
    assert.equal(await count('P-visible'),2);
    const linked=await handleD1GetAction(env,user,{action:'unifiedListingContacts',propertyId:'P-visible'});
    assert.deepEqual(linked.contacts.map(c=>c.id),['shared','other']);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM listing_contacts WHERE listing_id='P-visible'").get().n,3);
    sqlite.exec("UPDATE listings SET contacts_json='broken' WHERE id='P-visible'");
    assert.equal(await count('P-visible'),3);
  } finally {sqlite.close();}
});

test("open publication holds are absent from every public listing read path", async () => {
  const { sqlite, env } = database();
  const user = { email: "reader@example.test", role: "member" };
  try {
    const csv = await buildD1SheetCsv(env);
    assert.match(csv, /공개매물/);
    assert.match(csv, /해제매물/);
    assert.match(csv, /검토표시매물/);
    assert.doesNotMatch(csv, /차단매물|차단대체매물/);

    const unified = await handleD1GetAction(env, user, { action: "unifiedListings" });
    assert.deepEqual(Object.keys(unified.groups).sort(), ["P-nonblock", "P-resolved", "P-visible"]);
    assert.deepEqual(Object.keys(unified.sourceSearchIds).sort(), ["P-nonblock", "P-resolved", "P-visible"]);

    const changes = await handleD1GetAction(env, user, {
      action: "listingChanges",
      ids: "P-visible,P-held,P-resolved,P-nonblock,P-held-fallback"
    });
    assert.deepEqual(changes.items.map((row) => row.property_id).sort(), [
      "P-nonblock", "P-resolved", "P-visible"
    ]);

    const blockedDetail = await handleD1GetAction(env, user, {
      action: "unifiedListingDetail", propertyId: "P-held"
    });
    assert.deepEqual(blockedDetail.originals, []);

    const blockedContacts = await handleD1GetAction(env, user, {
      action: "unifiedListingContacts", propertyId: "P-held"
    });
    assert.equal(blockedContacts.contactCount, 0);
    assert.deepEqual(blockedContacts.contacts, []);

    const nonblockingContacts = await handleD1GetAction(env, user, {
      action: "unifiedListingContacts", propertyId: "P-nonblock"
    });
    assert.equal(nonblockingContacts.contactCount, 1);
    assert.equal(nonblockingContacts.contacts[0].id, "C-P-nonblock");

    const blockedTellSearch = await handleD1GetAction(env, user, {
      action: "tellContacts", query: "차단매물"
    });
    assert.deepEqual(blockedTellSearch.contacts, []);

    const nonblockingTellSearch = await handleD1GetAction(env, user, {
      action: "tellContacts", query: "검토표시매물"
    });
    assert.deepEqual(
      [...new Set(nonblockingTellSearch.contacts.map((contact) => contact.propertyId))],
      ["P-nonblock"]
    );
    assert.deepEqual(
      nonblockingTellSearch.contacts.map((contact) => contact.contactSource).sort(),
      ["공실박스", "직접 메모"].sort()
    );

    sqlite.prepare(`UPDATE listing_data_quality_holds SET state='resolved'
      WHERE listing_id='P-held'`).run();
    const restoredDetail = await handleD1GetAction(env, user, {
      action: "unifiedListingDetail", propertyId: "P-held"
    });
    assert.equal(restoredDetail.originals.length, 1);
    assert.equal(restoredDetail.originals.filter(row => row.sourceUnavailable).length, 0);
    assert.equal(restoredDetail.originals[0].propertyId, "P-held");

    const restoredContacts = await handleD1GetAction(env, user, {
      action: "unifiedListingContacts", propertyId: "P-held"
    });
    assert.equal(restoredContacts.contactCount, 1);

    const restoredTellSearch = await handleD1GetAction(env, user, {
      action: "tellContacts", query: "차단매물"
    });
    assert.deepEqual(
      [...new Set(restoredTellSearch.contacts.map((contact) => contact.propertyId))],
      ["P-held"]
    );
    assert.deepEqual(
      restoredTellSearch.contacts.map((contact) => contact.contactSource).sort(),
      ["공실박스", "직접 메모"].sort()
    );
  } finally {
    sqlite.close();
  }
});

test("a sale is told the 공실박스 phones of other listings on the very same lot, and nothing else", async () => {
  const {sqlite,env}=database();
  const read=async id=>(await handleD1GetAction(env,{},{action:'parcelContacts',propertyId:id})).contacts;
  try {
    const lot="서구 괴정동 46-1";
    const listing=(id,address,trade,category,room)=>sqlite.prepare("INSERT INTO listings(id,property_id,status,title,address,room,trade_type,sale_category,contacts_json) VALUES (?,?,'active',?,?,?,?,?,'[]')").run(id,id,'이름 '+id,address,room||'',trade,category||'');
    const phone=(id,listingId,role,number,seen,source='공실박스')=>{
      sqlite.prepare("INSERT INTO listing_sources(id,listing_id,source,source_listing_id,active) VALUES (?,?,?,?,0)").run('S-'+id,listingId,source,id);
      sqlite.prepare("INSERT INTO listing_contacts(id,listing_id,source_id,role,phone,normalized_phone,last_seen_at) VALUES (?,?,?,?,?,?,?)").run(id,listingId,'S-'+id,role,number,number.replace(/\D/g,''),seen);
    };
    listing('SALE',lot,'sale','building'); listing('LAND',lot,'sale','land'); listing('FLAT',lot,'sale','apartment');
    listing('SHOP',lot,'lease','','1층'); listing('NEXT','서구 괴정동 46-10','lease'); listing('HELD',lot,'lease'); listing('AREA','서구 괴정동','sale','building'); listing('AREA2','서구 괴정동','lease');
    phone('a','SHOP','세입자','010-1000-0001','2026-05-01'); phone('b','SHOP','임대인','010-1000-0002','2026-01-01'); phone('b2','LAND','임','010-1000-0002','2025-01-01');
    phone('c','NEXT','임대인','010-1000-0003','2026-05-01'); phone('d','HELD','임대인','010-1000-0004','2026-05-01'); phone('e','AREA2','임대인','010-1000-0005','2026-05-01');
    phone('f','SHOP','임대인','010-1000-0006','2026-05-01','네이버'); phone('g','SHOP','임대인','010-1000-0007','2026-05-01');
    sqlite.exec("UPDATE listing_contacts SET status='deleted' WHERE id='g'");
    sqlite.prepare("INSERT INTO listing_data_quality_holds(listing_id,issue_code,state,blocks_publication) VALUES ('HELD','lease_sale_contamination','open',1)").run();
    assert.deepEqual((await read('SALE')).map(c=>[c.role,c.phone,c.room,c.tradeType,c.lastSeen]),[
      ['임대인','010-1000-0002','1층','lease','2026-01-01'],['세입자','010-1000-0001','1층','lease','2026-05-01']]);
    // A number the listing already has is not repeated.
    assert.deepEqual((await read('LAND')).map(c=>c.phone),['010-1000-0001']);
    for(const id of ['FLAT','SHOP','AREA','missing',''])assert.deepEqual(await read(id),[],id);
    sqlite.exec("CREATE INDEX idx_listings_address ON listings(address,building_name,room); CREATE INDEX idx_listing_contacts_listing ON listing_contacts(listing_id,status)");
    const plans=[],prepare=env.DB.prepare.bind(env.DB);
    env.DB.prepare=sql=>{plans.push(sqlite.prepare('EXPLAIN QUERY PLAN '+sql).all().map(row=>row.detail));return prepare(sql);};
    await read('SALE');
    assert.ok(plans.at(-1).some(line=>line.includes('SEARCH l USING INDEX idx_listings_address')),JSON.stringify(plans.at(-1)));
    assert.ok(!plans.at(-1).some(line=>/^SCAN (?:l|c|s)\b/.test(line)));
  } finally {sqlite.close();}
});
