import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { handleCollectorApi, gongsilOfferRecords } from "../cloudflare/src/collector-api.js";
import { gongsilAdvertisedOffers, gongsilOfferSourceId, resolveGongsilOfferIds } from "../cloudflare/src/gongsil-offers.js";

const fixture = (id = "841436", fields = {}) => {
  const list = { Bfidx: id, TypeView: "상가", Ho: "107", Me: 37000, Bo: 2000, Mm: 150,
    Area: 11, TotBomoney: 0, TotMmmoney: 0, Photos: ["2026/08/real.png"], ...fields };
  return { externalId: id, tradeType: "sale", salePrice: list.Me,
    listSnapshot: JSON.stringify(list), raw: { list }, latitude: 36.34, longitude: 127.38,
    values: ["테스트상가", "서구 탄방동 678", "107호", "일반상가", 0, 0, 0, 0, 11, "", "", "(임장가자) 확인"],
    contactList: [{ role: "임대인", phone: "010-0000-0000" }] };
};

function database(t) {
  const db = new DatabaseSync(":memory:");
  for (const name of fs.readdirSync("cloudflare/migrations").filter((n) => n.endsWith(".sql")).sort()) {
    db.exec(fs.readFileSync(`cloudflare/migrations/${name}`, "utf8"));
  }
  t.after(() => db.close());
  const prepare = (sql, args = []) => {
    const numbers = [];
    const compiled = sql.replace(/\?(\d+)/g, (_, n) => { numbers.push(Number(n) - 1); return "?"; });
    const params = () => (numbers.length ? numbers.map((n) => args[n]) : args);
    return { bind: (...values) => prepare(sql, values),
      async all() { return { results: db.prepare(compiled).all(...params()) }; },
      async first() { return db.prepare(compiled).get(...params()) || null; },
      async run() { const result = db.prepare(compiled).run(...params()); return { meta: { changes: Number(result.changes) } }; }
    };
  };
  const env = { COLLECTOR_ACCESS_KEY: "test-only", DB: { prepare,
    async batch(statements) { return Promise.all(statements.map((stmt) => stmt.run())); } } };
  const call = async (body) => {
    const response = await handleCollectorApi(new Request("https://js-map.com/api/collector", {
      method: "POST", headers: { Origin: "https://www.gongsilbox.com", "Content-Type": "application/json" },
      body: JSON.stringify({ collectorKey: "test-only", source: "공실박스", collectorVersion: "2.2.4", ...body })
    }), env);
    const result = await response.json();
    assert.equal(result.ok, true, JSON.stringify(result));
    return result;
  };
  const save = (record, sessionId = "test-session") => call({ action: "gongsilImportBatch", sessionId, records: [record] });
  const manifest = (record) => call({ action: "classifySourceManifest", sessionId: "manifest-session",
    entries: [{ sourceId: record.externalId, listSnapshot: record.listSnapshot, tradeType: record.tradeType,
      saleCategory: "commercial", salePrice: record.salePrice, room: "107호", area: 11, deposit: 0, rent: 0 }] });
  return { db, env, save, manifest, call };
}

test("opaque, partial and empty Gongsil contacts never replace existing contacts or manual edits", async t => {
  const { db, save } = database(t);
  const original = fixture("preserved");
  const first = await save(original, "confirmed");
  assert.equal(first.contactConfirmed, 2);
  assert.equal(first.contactDeferred, 0);
  db.exec("UPDATE listings SET landlord_phone='manual', contacts_json='[{\"removedTenantV255\":true}]'");
  const rows = () => db.prepare("SELECT * FROM listing_contacts ORDER BY id").all();
  const before = rows();
  assert.equal(before.length, 2);
  for (const [i, bad] of [
    { contactList: [] },
    { contactList: [{ role: "임", phone: "1".repeat(52) }] },
    { raw: { ...original.raw, detail: { floorinfo: { Tels: [{Tel:"x".repeat(71) + "01000000000"}] } } } },
    { contactList: [...original.contactList, { role: "관", phone: "010-****-0000" }] },
    { preserveContacts: true, contactList: [{role: "남", phone: "01000000001"}] }
  ].entries()) {
    const result = await save({ ...original, ...bad }, "deferred-" + i);
    assert.equal(result.failed, 0);
    assert.equal(result.contactDeferred, 2);
    assert.equal(result.contactConfirmed, 0);
    assert.deepEqual(rows(), before);
    for (const row of db.prepare("SELECT * FROM listings").all()) {
      assert.equal(row.landlord_phone, "manual");
      assert.equal(JSON.parse(row.contacts_json)[0].removedTenantV255, true);
    }
    for (const row of db.prepare("SELECT list_snapshot_json FROM listing_sources").all()) {
      assert.equal(JSON.parse(row.list_snapshot_json).contactCount, 1);
    }
  }
});

test("a new ad can be published without exposing a bogus phone and can later receive valid data", async t => {
  const { db, save } = database(t);
  const record = fixture("new-contact");
  const result = await save({ ...record, contactList: [{role:"남", phone:"ref-01000000000"}] }, "new");
  assert.equal(result.created, 2);
  assert.equal(result.contactDeferred, 2);
  assert.equal(result.contactConfirmed, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM listing_contacts").get().n, 0);
  const totals = JSON.parse(db.prepare("SELECT totals_json FROM collector_sessions WHERE id='new'").get().totals_json);
  assert.equal(totals.contactCountsComplete, true);
  assert.equal(totals.contactDeferred, 2);
  for (const row of db.prepare("SELECT list_snapshot_json FROM listing_sources").all()) {
    const snapshot = JSON.parse(row.list_snapshot_json);
    assert.equal(snapshot.contactCount, 0);
    assert.equal(snapshot.contactCaptureStatus, "unavailable");
  }
  const updated = await save(record, "subsequent");
  assert.equal(updated.contactConfirmed, 2);
  assert.equal(updated.contactDeferred, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM listing_contacts").get().n, 2);
});

test("explicit sale and rent become two independent offers with common media/contact/address", () => {
  const offers = gongsilOfferRecords(fixture());
  assert.equal(offers.length, 2);
  assert.deepEqual(offers.map((r) => [r.tradeType, r.salePrice, r.deposit, r.rent]),
    [["sale", 37000, 0, 0], ["lease", null, 2000, 150]]);
  assert.equal(offers[1].room, "107호");
  assert.deepEqual(offers[0].images, offers[1].images);
  assert.equal(offers[1].images.length, 1);
  assert.deepEqual(offers[0].contacts, offers[1].contacts);
  assert.equal(offers[0].address, offers[1].address);
  assert.equal(offers[1].saleDetails, undefined);
});

test("explicit automation scope limits published offers without changing provider evidence", () => {
  const dual = fixture();
  for (const tradeType of ["lease", "sale"]) {
    const records = gongsilOfferRecords(dual, tradeType);
    assert.equal(records.length, 1);
    assert.equal(records[0].tradeType, tradeType);
    assert.deepEqual(records[0].raw, dual.raw);
  }
  assert.equal(gongsilOfferRecords(dual).length, 2, "standalone manual collection still keeps both offers");
  assert.deepEqual(gongsilOfferRecords(fixture("lease-only", { Subtype: "3", Me: 0 }), "sale"), []);
  assert.deepEqual(gongsilOfferRecords({ externalId: "legacy", tradeType: "sale", salePrice: 5000, values: [] }, "sale"), [],
    "scoped collection cannot invent advertised evidence from fallback values");
  assert.throws(() => gongsilOfferRecords(dual, "both"), /거래유형/);
  const currentLease = { ...dual, raw: { ...dual.raw, detail: { floorinfo: { Moneys: [{ Ty: "월세", Bo: 3000, Mm: 160 }] } } } };
  assert.deepEqual(gongsilOfferRecords(currentLease, "sale"), [], "current typed detail beats stale list sale price");
});

for (const tradeType of ["lease", "sale"]) test(`scoped ${tradeType} API saves and compares only that market`, async t => {
  const { db, call } = database(t);
  const record = fixture("scoped-dual");
  const runManifest = (market) => call({ action: "classifySourceManifest", sessionId: `manifest-${market}`,
    collectionTradeType: market, entries: [{ sourceId: record.externalId, listSnapshot: record.listSnapshot,
      tradeType: record.tradeType, saleCategory: "commercial", salePrice: record.salePrice, room: "107호", area: 11 }] });
  assert.deepEqual((await runManifest(tradeType)).needsDetail, ["scoped-dual"]);
  const result = await call({ action: "gongsilImportBatch", sessionId: `save-${tradeType}`,
    collectionTradeType: tradeType, records: [record] });
  assert.equal(result.failed, 0);
  assert.equal(result.offerReceived, 1);
  assert.equal(result.created, 1);
  assert.deepEqual(db.prepare("SELECT trade_type FROM listings").all().map(row => row.trade_type), [tradeType]);
  const saved = db.prepare("SELECT source_listing_id, raw_json FROM listing_sources").get();
  assert.equal(saved.source_listing_id, `scoped-dual::${tradeType}`);
  assert.deepEqual(JSON.parse(saved.raw_json), record.raw);
  const ownManifest = await runManifest(tradeType);
  assert.equal(ownManifest.unchanged, 1, "scoped rerun must retain unchanged fast path");
  assert.deepEqual(ownManifest.needsDetail, []);
  const opposite = tradeType === "lease" ? "sale" : "lease";
  assert.deepEqual((await runManifest(opposite)).needsDetail, ["scoped-dual"], "own-market hash cannot hide missing opposite offer");
});

test("legacy dual-offer hashes remain usable but scoped refresh never touches the opposite market", async t => {
  const { db, save, call } = database(t);
  const initial = fixture("old-dual");
  await save(initial);
  const beforeSale = db.prepare("SELECT * FROM listing_sources WHERE trade_type='sale'").get();
  const manifest = await call({ action: "classifySourceManifest", collectionTradeType: "lease",
    entries: [{ sourceId: initial.externalId, listSnapshot: initial.listSnapshot, tradeType: "sale", room: "107호", area: 11 }] });
  assert.equal(manifest.unchanged, 1);
  const result = await call({ action: "gongsilImportBatch", sessionId: "lease-refresh", collectionTradeType: "lease",
    records: [fixture("old-dual", { Me: 99000, Mm: 175 })] });
  assert.equal(result.offerReceived, 1);
  assert.equal(JSON.parse(db.prepare("SELECT list_snapshot_json FROM listing_sources WHERE trade_type='lease'").get().list_snapshot_json).rent, 175);
  assert.deepEqual(db.prepare("SELECT * FROM listing_sources WHERE trade_type='sale'").get(), beforeSale);
});

test("invalid explicit collection market fails before database mutations", async t => {
  const { db, env } = database(t);
  for (const action of ["classifySourceManifest", "gongsilImportBatch"]) {
    const response = await handleCollectorApi(new Request("https://js-map.com/api/collector", {
      method: "POST", headers: { Origin: "https://www.gongsilbox.com", "Content-Type": "application/json" },
      body: JSON.stringify({ action, collectorKey: "test-only", source: "공실박스", collectionTradeType: "both",
        records: [fixture()], entries: [{ sourceId: "invalid", listSnapshot: fixture().listSnapshot }] })
    }), env);
    const result = await response.json();
    assert.equal(result.ok, false);
    assert.match(result.message, /거래유형/);
  }
  assert.equal(db.prepare("SELECT count(*) n FROM listings").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM collector_sessions").get().n, 0);
});

test("sale investment income/memo never invents a lease; pure jeonse is not monthly rent", () => {
  assert.deepEqual(gongsilAdvertisedOffers({ Me: 85000, TotBomoney: 17880, TotMmmoney: 202,
    Memo: "보증금 1억7880만 월수익 202만", Jun: 30000, Jmm: 0 }).map((o) => o.tradeType), ["sale"]);
  assert.equal(gongsilAdvertisedOffers({ Me: 85000, Bo: 1000, Mm: -1 }).length, 1);
  assert.equal(gongsilAdvertisedOffers({ Me: 0, Bo: 0, Mm: 50 })[0].deposit, 0);
  assert.deepEqual(gongsilAdvertisedOffers({ Me: 50000, Jun: 60000, Jmm: 315 }).map((o) => o.tradeType), ["sale"]);
  assert.equal(gongsilAdvertisedOffers({ Moneys: [{ Ty: "매매", Price: 40000 }, { Ty: "월세", Bo: 2000, Mm: 150 }] }).length, 2);
});

const providerCases = [
  [{ Subtype: '1', Me: 75000, Bo: 0, Mm: 0, Jmm: 3 }, {}, [['sale', 75000, 0, 0]]],
  [{ Subtype: '1', Me: 60000, Bo: 3000, Mm: 90, Jun: 2900 }, {}, [['sale', 60000, 0, 0]]],
  [{ Subtype: '3', Me: 60000, Bo: 3000, Mm: 90 }, {}, [['lease', null, 3000, 90]]],
  [{ Subtype: '13', Me: 37000, Bo: 2000, Mm: 150 }, {}, [['sale', 37000, 0, 0], ['lease', null, 2000, 150]]],
  [{ Subtype: '31', Me: 97000, Bo: 8000, Mm: 380 }, {}, [['sale', 97000, 0, 0], ['lease', null, 8000, 380]]],
  [{ Subtype: '2', Me: 10000, Bo: 2000, Mm: 70, Jun: 4000, Jmm: 3 }, {}, []],
  [{ Subtype: '9', Me: 50000, Bo: 1000, Mm: 10, Bjbo: 6000, Bjmm: 35 }, {}, [['lease', null, 6000, 35]]],
  [{ Subtype: '1', Me: 75000, Bo: 0, Mm: 0, Jmm: 3 }, { floorinfo: { LndSubtype: '1', Moneys: [{ Bo: 75000, Mm: 0, Ty: '매매' }] } }, [['sale', 75000, 0, 0]]],
  [{ Subtype: '13', Me: 37000, Bo: 2000, Mm: 150 }, { floorinfo: { Moneys: [{ Bo: 38000, Mm: 0, Ty: '매매' }] } }, [['sale', 38000, 0, 0]]],
  [{ Subtype: '1', Me: 37000, Bo: 2000, Mm: 150 }, { floorinfo: { Moneys: [{ Bo: 2100, Mm: 160, Ty: '월세' }, { Bo: 38000, Mm: 0, Ty: '매매' }] } }, [['sale', 38000, 0, 0], ['lease', null, 2100, 160]]],
];
for (const [index, [list, detail, expected]] of providerCases.entries()) {
  test(`actual advertised type takes precedence over stale amounts: provider case ${index + 1}`, () => {
    assert.deepEqual(gongsilAdvertisedOffers(list, detail).map(o => [o.tradeType, o.salePrice, o.deposit, o.rent]), expected);
    const code = fs.readFileSync('js/gongsil-collector.js', 'utf8');
    const start = code.indexOf('function gongsilAdvertisedOffers(');
    const end = code.indexOf('\n  function ', start + 10);
    const client = vm.runInNewContext(`(${code.slice(start, end).trim()})`);
    assert.deepEqual(JSON.parse(JSON.stringify(client(list, detail))), gongsilAdvertisedOffers(list, detail));
  });
}

test('real API rejects stale opposite-market offers even from an old collector', async t => {
  const { db, save, manifest } = database(t);
  const saleOnly = fixture('371359', { Subtype: '1', Me: 75000, Bo: 0, Mm: 0, Jmm: 3 });
  const result = await save(saleOnly);
  assert.equal(result.created, 1);
  assert.equal(result.offerReceived, 1);
  assert.deepEqual(db.prepare('SELECT trade_type,sale_price,monthly_rent FROM listings').all().map(r => Object.values(r)), [['sale', 75000, 0]]);
  assert.equal((await manifest(saleOnly)).unchanged, 1);
  const jeonse = fixture('jeonse', { Subtype: '2', Me: 9000, Bo: 1000, Mm: 50 });
  assert.equal((await save(jeonse)).tradeTypeExcluded, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM listings').get().n, 1);
});

test('current typed detail prices override stale list prices in both stored markets', async t => {
  const { db, save } = database(t);
  const record = fixture('typed', { Subtype: '13' });
  record.raw.detail = { floorinfo: { Moneys: [{ Ty: '매매', Bo: 39000, Mm: 0 }, { Ty: '월세', Bo: 3000, Mm: 160 }] } };
  await save(record);
  assert.deepEqual(db.prepare('SELECT trade_type,sale_price,deposit,monthly_rent FROM listings ORDER BY trade_type').all().map(r => Object.values(r)),
    [['lease', null, 3000, 160], ['sale', 39000, 0, 0]]);
});

test("legacy identity remains in its own market", () => {
  for (const type of ["sale", "lease"]) {
    const map = new Map([["123", type]]);
    assert.equal(gongsilOfferSourceId("123", type, map), "123");
    assert.equal(gongsilOfferSourceId("123", type === "sale" ? "lease" : "sale", map), `123::${type === "sale" ? "lease" : "sale"}`);
  }
});

test("real SQLite API: dual save, unchanged rescan, price update and single-offer rescan do not duplicate or cross markets", async (t) => {
  const { db, save, manifest } = database(t);
  const record = fixture();
  const result = await save(record);
  assert.equal(result.failed, 0, JSON.stringify(result));
  assert.equal(result.received, 1);
  assert.equal(result.offerReceived, 2);
  assert.equal(result.created, 2);
  assert.equal(db.prepare("SELECT count(*) n FROM listing_contacts").get().n, 2);
  assert.equal(db.prepare("SELECT count(*) n FROM listing_media").get().n, 2);
  const first = db.prepare("SELECT id,trade_type FROM listings ORDER BY trade_type").all();
  const classified = await manifest(record);
  assert.equal(classified.received, 1);
  assert.equal(classified.unchanged, 1, JSON.stringify(classified));
  assert.deepEqual(classified.needsDetail, []);
  await save(record, "second");
  const changed = fixture("841436", { Mm: 160 });
  assert.deepEqual((await manifest(changed)).needsDetail, ["841436"]);
  await save(changed, "third");
  const leaseOnly = fixture("841436", { Me: 0, Mm: 170 });
  leaseOnly.tradeType = "lease";
  await save(leaseOnly, "fourth");
  assert.deepEqual(db.prepare("SELECT id,trade_type FROM listings ORDER BY trade_type").all(), first);
  const snapshots = db.prepare("SELECT trade_type,list_snapshot_json FROM listing_sources").all();
  assert.equal(JSON.parse(snapshots.find((r) => r.trade_type === "sale").list_snapshot_json).salePrice, 37000);
  assert.equal(JSON.parse(snapshots.find((r) => r.trade_type === "lease").list_snapshot_json).rent, 170);
});

for (const legacyType of ["sale", "lease"]) test(`legacy ${legacyType} survives new opposite offer with its state and source ID`, async (t) => {
  const { db, save, manifest } = database(t);
  const existing = fixture("legacy", legacyType === "sale" ? { Bo: 0, Mm: 0 } : { Me: 0 });
  existing.tradeType = legacyType;
  await save(existing);
  db.exec(`UPDATE listing_sources SET source_listing_id='legacy'; UPDATE listings SET status='계약완료', operating_memo='(확인) 사용자 메모';`);
  const before = db.prepare("SELECT id, listing_id FROM listing_sources").get();
  const dual = fixture("legacy");
  assert.deepEqual((await manifest(dual)).needsDetail, ["legacy"]);
  const result = await save(dual, "dual");
  assert.equal(result.failed, 0, JSON.stringify(result));
  assert.equal(result.created, 1);
  assert.deepEqual(db.prepare("SELECT id, listing_id FROM listing_sources WHERE source_listing_id='legacy'").get(), before);
  const listing = db.prepare("SELECT status,operating_memo FROM listings WHERE id=?").get(before.listing_id);
  assert.equal(listing.status, "계약완료");
  assert.match(listing.operating_memo, /사용자 메모/);
});

test("partial lease observation cannot revive sale; mixed/old finalization cannot count missing ads", async (t) => {
  const { db, save, call } = database(t);
  await save(fixture());
  db.exec("UPDATE listing_sources SET active=0, missing_count=3");
  const legacy = await call({ action: "finalizeCollectionSession", sessionId: "partial-legacy", tradeType: "lease", complete: false,
    observedSourceIds: ["841436"], observedOffers: [{ sourceId: "841436", tradeType: "lease" }] });
  assert.equal(legacy.adsReappeared, 0);
  assert.deepEqual(db.prepare("SELECT trade_type,active,missing_count FROM listing_sources ORDER BY trade_type").all().map(r => Object.values(r)),
    [["lease", 0, 3], ["sale", 0, 3]], "an unproved legacy observation cannot revive either market");
  const current = await call({ action: "finalizeCollectionSession", sessionId: "partial-verified", tradeType: "lease", complete: false,
    validationVersion: 3, presenceVersion: 1, collectionTradeType: "lease",
    presenceScope: { version: 1, selectionKind: "full-map-result", bounds: [36.2, 127.2, 36.5, 127.5],
      level: 13, btype: "Xone", filtersHash: "a".repeat(64) },
    completionProof: { version: 1, terminalReached: true, listComplete: true, scopeVerified: true,
      issueCodes: [], expectedCountKnown: true, providerExpectedCount: 1, observedUniqueCount: 1,
      capturedAt: new Date().toISOString() },
    observedSourceIds: ["841436"], observedOffers: [{ sourceId: "841436", tradeType: "lease" }] });
  assert.equal(current.complete, false); assert.equal(current.adsReappeared, 1); assert.equal(current.missingMarked, 0);
  assert.deepEqual(db.prepare("SELECT trade_type,active,missing_count FROM listing_sources ORDER BY trade_type").all().map((r) => [...Object.values(r)]),
    [["lease", 1, 0], ["sale", 0, 3]]);
  const ids = Array.from({ length: 100 }, (_, i) => String(i));
  for (const [index, offers] of [undefined, ids.flatMap((sourceId) => [{ sourceId, tradeType: "sale" }, { sourceId, tradeType: "lease" }])].entries()) {
    const result = await call({ action: "finalizeCollectionSession", sessionId: `mixed-${index}`, tradeType: "sale",
      complete: true, validationVersion: 2, scope: "공실박스 전체", expectedCount: 100,
      manifestCount: 100, processedCount: 100, observedSourceIds: ids, observedOffers: offers });
    assert.equal(result.complete, false);
    assert.equal(result.missingMarked, 0);
  }
});

test("one batch retains both market candidates instead merging identical ads within each own market", async (t) => {
  const { db, call } = database(t);
  const result = await call({ action: "gongsilImportBatch", sessionId: "same-batch",
    records: [fixture("100"), fixture("200")] });
  assert.equal(result.failed, 0, JSON.stringify(result));
  assert.equal(result.received, 2);
  assert.equal(result.offerReceived, 4);
  assert.equal(result.created, 2);
  assert.equal(result.merged, 2);
  const rows = db.prepare("SELECT trade_type,count(*) n,count(DISTINCT listing_id) masters FROM listing_sources GROUP BY trade_type").all();
  assert.deepEqual(rows.map((r) => [r.trade_type, r.n, r.masters]), [["lease", 2, 1], ["sale", 2, 1]]);
});

test("old complete single-market manifests without map scope proof never age unrelated provider ads", async (t) => {
  const { db, save, call } = database(t);
  await save(fixture("seen"));
  await save(fixture("missing"));
  const ids = ["seen", ...Array.from({ length: 99 }, (_, i) => `other-${i}`)];
  const result = await call({ action: "finalizeCollectionSession", sessionId: "full-lease", tradeType: "lease",
    complete: true, validationVersion: 2, scope: "공실박스 서구 전체", expectedCount: 100,
    manifestCount: 100, processedCount: 100, observedSourceIds: ids,
    observedOffers: ids.map((sourceId) => ({ sourceId, tradeType: "lease" })) });
  assert.equal(result.complete, true, JSON.stringify(result));
  assert.equal(result.missingMarked, 0);
  assert.equal(result.presenceTracking, false);
  assert.match(result.presenceTrackingIssue, /동일 범위·필터 확인 불가/);
  const rows = db.prepare("SELECT source_listing_id,missing_count FROM listing_sources ORDER BY source_listing_id").all();
  assert.deepEqual(rows.map((r) => [r.source_listing_id, r.missing_count]),
    [["missing::lease", 0], ["missing::sale", 0], ["seen::lease", 0], ["seen::sale", 0]]);
});

test("legacy pending review IDs are resolved separately from new opposite offers without modifying review data", async (t) => {
  const { db, env, call } = database(t);
  await call({ action: "classifySourceManifest", sessionId: "pending", entries: [] });
  db.prepare(`INSERT INTO collector_raw (id,session_id,source,source_listing_id,trade_type,processing_state,payload_json)
    VALUES ('review-sale','pending','공실박스','pending-id','sale','review','{}')`).run();
  const before = db.prepare("SELECT * FROM collector_raw").all();
  const resolved = await resolveGongsilOfferIds(env, [
    { sourceId: "pending-id", tradeType: "sale" }, { sourceId: "pending-id", tradeType: "lease" }
  ]);
  assert.deepEqual(resolved.map((r) => r.sourceId), ["pending-id", "pending-id::lease"]);
  assert.deepEqual(db.prepare("SELECT * FROM collector_raw").all(), before);
});
