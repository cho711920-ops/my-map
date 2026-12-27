import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { nextCollectorSourceVisibilityState } from "../cloudflare/src/collector-api.js";
import { handleD1PostAction } from "../cloudflare/src/d1-api.js";
import { privateCollector, speedAd, speedDatabase } from "./fixtures/collector-speed-v64.mjs";

const d1Source = fs.readFileSync("cloudflare/src/d1-api.js", "utf8");
const availabilitySource = fs.readFileSync("cloudflare/src/source-availability.js", "utf8");
const presenceSource = fs.readFileSync("cloudflare/src/advertisement-presence.js", "utf8");
const scriptSource = fs.readFileSync("js/script.js", "utf8");
const quickToolsSource = fs.readFileSync("js/map-quick-tools-v657.js", "utf8");
const htmlSource = fs.readFileSync("index.html", "utf8");

test("source visibility ends an ad on its first proved complete-collection miss only", () => {
  assert.deepEqual(
    nextCollectorSourceVisibilityState({ active: 1, missingCount: 0 }, false, true),
    { active: 0, missingCount: 1 }
  );
  assert.deepEqual(
    nextCollectorSourceVisibilityState({ active: 1, missingCount: 2 }, false, true),
    { active: 0, missingCount: 3 }
  );
  assert.deepEqual(
    nextCollectorSourceVisibilityState({ active: 1, missingCount: 1 }, false, false),
    { active: 1, missingCount: 1 }
  );
});

test("an observed source resets its misses", () => {
  assert.deepEqual(
    nextCollectorSourceVisibilityState({ active: 0, missingCount: 3 }, true, true),
    { active: 1, missingCount: 0 }
  );
  assert.match(presenceSource, /UPDATE listing_sources SET active=1,missing_count=0,last_collected_at=\?1/);
  assert.match(presenceSource, /active=0 OR missing_count<>0/);
});

const operator = { email: "operator@example.test", role: "owner" };
const completionMemo = "임대인 확인 / [거래완료 2026-08-10]";
function setStatus(env, propertyId, state, memo = completionMemo) {
  return handleD1PostAction(env, operator, { action: "toggleDone", propertyId, state, memo });
}

for (const [provider, market] of [["당근", "lease"], ["네이버", "lease"], ["공실박스", "lease"], ["네이버", "sale"]]) {
  test(`${provider} ${market} updates the returning ad and keeps the operator's contract completion`, async t => {
    const f = speedDatabase();
    t.after(() => f.db.close());
    const { ingestRecords } = await privateCollector();
    const first = speedAd(provider, market, "601001");
    assert.equal((await ingestRecords(f.env, provider, [first], { collectionTradeType: market })).created, 1);
    const master = f.db.prepare("SELECT id,property_id FROM listings").get();
    const ad = f.db.prepare("SELECT id FROM listing_sources").get();
    assert.equal((await setStatus(f.env, master.property_id, "계약완료")).ok, true);
    f.db.prepare("UPDATE listing_sources SET active=0,missing_count=3 WHERE id=?").run(ad.id);

    const result = await ingestRecords(f.env, provider, [speedAd(provider, market, "601001", 2)],
      { collectionTradeType: market, completionProof: { capturedAt: new Date().toISOString() } });
    assert.equal(result.failed, 0);
    assert.equal(result.adsReappeared, 1);
    assert.equal(result.reactivated, 0);
    assert.deepEqual({ ...f.db.prepare("SELECT active,missing_count,listing_id FROM listing_sources WHERE id=?").get(ad.id) },
      { active: 1, missing_count: 0, listing_id: master.id });
    assert.deepEqual({ ...f.db.prepare("SELECT status,operating_memo FROM listings WHERE id=?").get(master.id) },
      { status: "계약완료", operating_memo: completionMemo });
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listings").get().n, 1);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listing_history WHERE action='sourceReappeared'").get().n, 0);

    assert.equal((await setStatus(f.env, master.property_id, "", "임대인 재확인")).ok, true);
    assert.equal(f.db.prepare("SELECT status FROM listings WHERE id=?").get(master.id).status, "active");
  });
}

test("a new matching ad remains under the completed master and a separate unit still goes live", async t => {
  const f = speedDatabase();
  t.after(() => f.db.close());
  const { ingestRecords } = await privateCollector();
  const save = (ads) => ingestRecords(f.env, "네이버", ads);
  const ad = speedAd("네이버", "lease", "601001");
  await save([ad]);
  const master = f.db.prepare("SELECT id,property_id FROM listings").get();
  await setStatus(f.env, master.property_id, "계약완료");
  const sameUnit = speedAd("네이버", "lease", "601002");
  const anotherUnit = { ...speedAd("네이버", "lease", "601003"), roomInfo: "2층" };
  const result = await save([sameUnit, anotherUnit]);
  assert.equal(result.failed, 0);
  assert.equal(result.merged, 1);
  assert.equal(result.created, 1);
  const records = f.db.prepare(`SELECT s.source_listing_id,l.id,l.status,l.operating_memo
    FROM listing_sources s JOIN listings l ON l.id=s.listing_id ORDER BY s.source_listing_id`).all();
  assert.deepEqual(records.map(row => row.status), ["계약완료", "계약완료", "active"]);
  assert.equal(records[1].id, master.id);
  assert.equal(records[1].operating_memo, completionMemo);
  assert.notEqual(records[2].id, master.id);
});

test("collecting a changed address leaves a completed original and its photos on the exact master", async t => {
  const f = speedDatabase();
  t.after(() => f.db.close());
  const { ingestRecords } = await privateCollector();
  const save = (record) => ingestRecords(f.env, "네이버", [record]);
  await save(speedAd("네이버", "lease", "601001"));
  const master = f.db.prepare("SELECT id,property_id FROM listings").get();
  const original = f.db.prepare("SELECT id FROM listing_sources").get();
  const photos = f.db.prepare("SELECT id,listing_id FROM listing_media WHERE source_id=? ORDER BY id").all(original.id);
  await setStatus(f.env, master.property_id, "계약완료");
  const changedAddress = { ...speedAd("네이버", "lease", "601001", 2), jibunAddress: "서구 갈마동 362-14" };
  const result = await save(changedAddress);
  assert.equal(result.failed, 0);
  assert.equal(result.created, 0);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listings").get().n, 1);
  assert.equal(f.db.prepare("SELECT listing_id FROM listing_sources WHERE id=?").get(original.id).listing_id, master.id);
  assert.deepEqual(f.db.prepare("SELECT id,listing_id FROM listing_media WHERE source_id=? ORDER BY id").all(original.id), photos);
});

test("automatic duplicate consolidation preserves a completed master and other exact IDs", async t => {
  const f = speedDatabase();
  t.after(() => f.db.close());
  const { ingestRecords } = await privateCollector();
  const save = (record) => ingestRecords(f.env, "네이버", [record]);
  await save(speedAd("네이버", "lease", "601001"));
  const master = f.db.prepare("SELECT id,property_id FROM listings").get();
  f.db.prepare(`INSERT INTO listings(id,property_id,status,main_source,address,room,deposit,monthly_rent,area_m2,created_at)
    SELECT 'other','other','active',main_source,address,room,deposit,monthly_rent,area_m2,'2020-01-01T00:00:00Z'
    FROM listings WHERE id=?`).run(master.id);
  await setStatus(f.env, master.property_id, "계약완료");
  const result = await save(speedAd("네이버", "lease", "601002"));
  assert.equal(result.failed, 0);
  assert.equal(result.created, 0);
  assert.equal(f.db.prepare("SELECT status FROM listings WHERE id=?").get(master.id).status, "계약완료");
  assert.equal(f.db.prepare("SELECT status FROM listings WHERE id='other'").get().status, "active");
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listing_history WHERE action='consolidateExistingMasters'").get().n, 0);
});

test("a contract completion committed during original reclassification wins over the collector", async t => {
  const f = speedDatabase();
  t.after(() => f.db.close());
  const { ingestRecords } = await privateCollector();
  const save = record => ingestRecords(f.env, "네이버", [record]);
  await save(speedAd("네이버", "lease", "601001"));
  const master = f.db.prepare("SELECT id,property_id FROM listings").get();
  const original = f.db.prepare("SELECT id FROM listing_sources").get();
  const changedAddress = { ...speedAd("네이버", "lease", "601001", 2), jibunAddress: "서구 갈마동 362-14" };
  let raced = false;
  f.failWhen(sql => {
    if (!raced && sql.startsWith("UPDATE listing_sources SET listing_id=NULL")) {
      raced = true;
      f.db.prepare("UPDATE listings SET status='계약완료',operating_memo=? WHERE id=?").run(completionMemo, master.id);
    }
    return false;
  });
  assert.equal((await save(changedAddress)).created, 0);
  assert.equal(raced, true);
  assert.equal(f.db.prepare("SELECT listing_id FROM listing_sources WHERE id=?").get(original.id).listing_id, master.id);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listing_history WHERE action='sourceAddressReclassification'").get().n, 0);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listing_media WHERE source_id=? AND listing_id IS NULL").get(original.id).n, 0);

  await setStatus(f.env, master.property_id, "", "임대인 재확인");
  assert.equal((await save(changedAddress)).created, 1);
  assert.notEqual(f.db.prepare("SELECT listing_id FROM listing_sources WHERE id=?").get(original.id).listing_id, master.id);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM listing_history WHERE action='sourceAddressReclassification'").get().n, 1);
});

test("candidate advertisements are evidence-classified even beside live siblings, and master counts are unique", () => {
  assert.match(availabilitySource, /function candidateMasterWhereSql/);
  assert.match(availabilitySource, /status<>'계약완료'/);
  assert.match(availabilitySource, /kind IN \('legacy_candidate','census_missing'\)/);
  assert.doesNotMatch(availabilitySource, /NOT EXISTS[^;]*live\.active=1/s);
  const candidates = d1Source.match(/async function transactionCandidates\(env\) \{([^]*?)\nconst BUSINESS_HISTORY_FIELDS/)[1];
  assert.match(candidates, /candidatePickSql\(\)/); assert.match(availabilitySource.split("function candidatePickSql")[1], /publicMasterWhereSql\(\)\} AND l\.status<>'계약완료'/);
  assert.match(candidates, /GROUP BY l\.id/);
  assert.match(candidates, /candidateKind: "master-source-candidates"/);
  assert.doesNotMatch(candidates, /originalId: original\.originalId/);
});

test("done-only view is mutually exclusive with hiding completed listings", () => {
  assert.match(htmlSource, /id="doneOnlyBtn"[\s\S]*?계약완료만 보기/);
  assert.match(htmlSource, /id="mapQuickDoneOnlyBtn"[\s\S]*?계약완료만 보기/);
  assert.match(scriptSource, /var doneOnly = false/);
  assert.match(scriptSource, /unifiedCandidateOriginalCountV2/);
  assert.match(scriptSource, /filterItemForView\(master, matchesListingConditionsV2, availabilityView, .*matchesBeforeProjectionV150\)/);
  assert.match(scriptSource, /function toggleHideDone\(\)[\s\S]*?if \(hideDone\) doneOnly = false/);
  assert.match(scriptSource, /function toggleDoneOnly\(\)[\s\S]*?if \(doneOnly\) hideDone = false/);
  assert.match(scriptSource, /localStorage\.setItem\(doneViewStorageKeyV656, mode\)/);
  assert.match(quickToolsSource, /\["mapQuickDoneOnlyBtn", !!window\.doneOnly\]/);
  assert.match(htmlSource, /script\.js\?v=/);
  assert.match(htmlSource, /map-quick-tools-v657\.js\?v=/);
});
