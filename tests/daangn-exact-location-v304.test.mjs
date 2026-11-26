import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import vm from "node:vm";
import test from "node:test";
import {verifiedBrowserRegistryIdV304, exactUnitCoordinateV304, exactParcelFromKakaoV304,
  resolveDaangnLocationV304, DAANGN_LOCATION_PROOFS_V304} from "../cloudflare/src/daangn-exact-location-v304.js";
import {normalizedRecord} from "../cloudflare/src/collector-api.js";

const article = () => ({id: "provider-global-304", originalId: "304001", corRealtyId: null,
  publicAddress: "대전광역시 유성구 장대동", publicJibunAddress: "대전광역시 유성구 장대동",
  isHideAddress: true, complex: null, region: {id: "region-304", name1: "대전광역시", name2: "유성구", name3: "장대동"},
  buildingApprovalDate: "2003-03-31", topFloor: "6", floor: "1", area: "100.33", salesTypeV3: {type: "STORE"},
  trades: [{type: "MONTH", deposit: 5000, monthlyPay: 210}],
  images: [{url: "https://img.kr.gcp-karroter.net/realty/article/304001/photo-a.png?size=1440",
    watermark: "https://img.kr.gcp-karroter.net/realty/article/304001/photo-a.png?size=900"}],
  publicCoordinate: {lat: "36.3560009", lon: "127.3400615"}});
const evidence = () => ({articleId: "304001", providerId: "provider-global-304", corRealtyId: "16012003004160",
  publicAddress: "대전광역시 유성구 장대동", regionId: "region-304", approvalDate: "2003-03-31",
  topFloor: "6", floor: "1", area: "100.33", photoPaths: ["/realty/article/304001/photo-a.png"]});
const unit = () => ({matchType: "exact_cor", unit: {originalId: "unit-304", corRealtyId: "16012003004160",
  location: {lat: "36.358697171873494", lon: "127.33972916116379"}, building: null}});
const document = () => ({address: {region_1depth_name: "대전", region_2depth_name: "유성구", region_3depth_name: "장대동",
  main_address_no: "375", sub_address_no: "1", mountain_yn: "N"}});

test("current authenticated registry identity resolves a hidden third-party article without owner or legacy data", async () => {
  const calls = [];
  const proof = await resolveDaangnLocationV304({KAKAO_JAVASCRIPT_KEY: "public-map-fixture"}, article(), evidence(), async (url, init) => {
    calls.push({url, init});
    if (calls.length === 1) return Response.json({data: {unitByAddress: unit()}});
    return Response.json({documents: [document()]});
  });
  assert.equal(proof.address, "유성구 장대동 375-1");
  assert.equal(proof.matchType, "exact_cor");
  assert.equal(proof.latitude, Number(unit().unit.location.lat));
  assert.notEqual(proof.latitude, Number(article().publicCoordinate.lat));
  assert.equal(JSON.parse(calls[0].init.body).variables.input.corAddress.corRealtyId, evidence().corRealtyId);
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.equal(new URL(calls[1].url).searchParams.get("y"), unit().unit.location.lat);
  assert.equal(normalizedRecord("당근", article()).address, "", "direct normalization still cannot trust hidden public coordinates");
});

for (const [field, value] of [["articleId", "304002"], ["providerId", "other-global"], ["regionId", "other-region"],
  ["publicAddress", "대전광역시 서구 괴정동"], ["approvalDate", "2003-04-01"], ["topFloor", 5],
  ["floor", 2], ["area", 101], ["photoPaths", ["/unrelated/photo.png"]], ["corRealtyId", "not-a-registry-id"]]) {
  test(`a mismatching authenticated article cannot attach another building: ${field}`, async () => {
    const changed = {...evidence(), [field]: value};
    assert.equal(verifiedBrowserRegistryIdV304(article(), changed), "");
    let calls = 0;
    assert.equal(await resolveDaangnLocationV304({}, article(), changed, async () => {calls++;}), null);
    assert.equal(calls, 0);
  });
}

for (const alter of [u => u.matchType = "coordinate_nearby", u => u.unit.corRealtyId = "16012003004161",
  u => u.unit.originalId = "", u => u.unit.location = null, u => u.unit.location.lat = "",
  u => u.unit.location.lon = "200", u => u.unit.building = {buildingApprovalDate: "1990-01-01"},
  u => u.unit.building = {topFloor: 7}]) {
  test(`only the exact registry unit can supply coordinates: ${alter}`, () => {
    const changed = unit(); alter(changed);
    assert.equal(exactUnitCoordinateV304(article(), evidence().corRealtyId, changed), null);
  });
}

for (const [field, value] of [["region_1depth_name", "서울"], ["region_2depth_name", "서구"],
  ["region_3depth_name", "봉명동"], ["main_address_no", ""], ["main_address_no", "1층"], ["sub_address_no", "12평"]]) {
  test(`reverse geocoding cannot cross the original legal region or invent a parcel: ${field}`, () => {
    const doc = document(); doc.address[field] = value;
    assert.equal(exactParcelFromKakaoV304(article(), doc), "");
  });
}

test("a public-only or approximate unit never reaches the parcel service", async () => {
  let calls = 0;
  const result = await resolveDaangnLocationV304({}, article(), evidence(), async () => {
    calls++; return Response.json({data: {unitByAddress: {...unit(), matchType: "nearby"}}});
  });
  assert.equal(result, null); assert.equal(calls, 1);
});

test("the current exact_detail_optional result resolves the same registry parcel and preserves its provider match type", async () => {
  const calls = [];
  const observed = {...unit(), matchType: "exact_detail_optional"};
  observed.unit.building = {buildingApprovalDate: article().buildingApprovalDate, topFloor: 6};
  const proof = await resolveDaangnLocationV304({KAKAO_JAVASCRIPT_KEY: "fixture"}, article(), evidence(), async (url, init) => {
    calls.push({url, init});
    return calls.length === 1 ? Response.json({data: {unitByAddress: observed}}) : Response.json({documents: [document()]});
  });
  assert.equal(proof?.address, "유성구 장대동 375-1");
  assert.equal(proof.matchType, "exact_detail_optional");
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[1].url).searchParams.get("y"), observed.unit.location.lat);
  for (const alter of [u => u.unit.corRealtyId = "16012003004161", u => u.unit.originalId = "",
    u => u.unit.location = null, u => u.unit.building.topFloor = 7,
    u => u.unit.building.buildingApprovalDate = "1990-01-01"]) {
    const invalid = structuredClone(observed); alter(invalid);
    assert.equal(exactUnitCoordinateV304(article(), evidence().corRealtyId, invalid), null);
  }
  for (const matchType of ["exact_detail_required", "coordinate_nearby", "nearby", "similar", "", null]) {
    assert.equal(exactUnitCoordinateV304(article(), evidence().corRealtyId, {...unit(), matchType}), null);
  }
});

const registryBuilding = () => ({__typename: "PropBuilding", id: "building-305",
  jibunAddress: "대전광역시 유성구 장대동 375-1", coordinate: {...unit().unit.location}});
for (const scenario of ["public dong differs", "advertised building facts differ", "part_dong with same registry identity"]) {
  test(`an independently matching building address and coordinate verifies the parcel: ${scenario}`, async () => {
    const a = article(), e = evidence(), u = unit();
    u.unit.building = {id: "building-305", buildingApprovalDate: a.buildingApprovalDate, topFloor: 6};
    if (scenario === "public dong differs") {a.region.name3 = "봉명동"; a.publicAddress = e.publicAddress = "대전광역시 유성구 봉명동";}
    if (scenario === "advertised building facts differ") u.unit.building.topFloor = 7;
    if (scenario.startsWith("part_dong")) u.matchType = "part_dong";
    let calls = 0;
    const proof = await resolveDaangnLocationV304({KAKAO_JAVASCRIPT_KEY: "fixture"}, a, e, async () => {
      calls++;
      return calls === 1 ? Response.json({data: {unitByAddress: u}}) : calls === 2
        ? Response.json({documents: [document()]}) : Response.json({data: {node: registryBuilding()}});
    });
    assert.equal(proof?.address, "유성구 장대동 375-1");
    assert.equal(proof.registryBuildingIdV305, "building-305");
    assert.equal(proof.registryParcelAddressV305, proof.address);
    assert.equal(proof.registryCoordinateValidatedV305, true);
    assert.equal(proof.matchType, u.matchType);
    assert.equal(calls, 3);
  });
}
for (const alter of [b => b.id = "another-building", b => b.__typename = "OtherNode",
  b => b.coordinate.lon = "127.34", b => b.jibunAddress = "대전광역시 유성구 장대동 376-1",
  b => b.jibunAddress = "대전광역시 서구 장대동 375-1", b => b.jibunAddress = "서울특별시 유성구 장대동 375-1"]) {
  test(`registered address reconciliation keeps identity, coordinate and jurisdiction guards: ${alter}`, async () => {
    const a = article(), e = evidence(), u = unit(), b = registryBuilding();
    a.region.name3 = "봉명동";a.publicAddress = e.publicAddress = "대전광역시 유성구 봉명동";
    u.unit.building = {id: "building-305"};alter(b);
    let calls = 0;
    const proof = await resolveDaangnLocationV304({KAKAO_JAVASCRIPT_KEY: "fixture"}, a, e, async () => {
      calls++;return calls === 1 ? Response.json({data: {unitByAddress: u}}) : calls === 2
        ? Response.json({documents: [document()]}) : Response.json({data: {node: b}});
    });
    assert.equal(proof, null);
  });
}

test("a current exact registry match also supports an advertisement without photos or optional building facts", () => {
  const a = {...article(), images: [], buildingApprovalDate: null, topFloor: null, area: null};
  const e = {...evidence(), photoPaths: [], approvalDate: "", topFloor: null, area: null};
  assert.equal(verifiedBrowserRegistryIdV304(a, e), evidence().corRealtyId);
  assert.equal(verifiedBrowserRegistryIdV304(a, {...e, topFloor: 6}), "", "one-sided changed facts still fail");
  const u = unit();u.unit.building = {buildingApprovalDate: "2003-03-31", topFloor: 6};
  assert.ok(exactUnitCoordinateV304(a, e.corRealtyId, u));
  u.matchType = "nearby";
  assert.equal(exactUnitCoordinateV304(a, e.corRealtyId, u), null);
});

test("an upstream rate limit stops and is not relabeled as an address", async () => {
  await assert.rejects(resolveDaangnLocationV304({}, article(), evidence(), async () => new Response("", {status: 429})), /HTTP 429/);
});

test("the worker reads the canonical asset root because index.html is a redirect in production", async () => {
  const env = {ASSETS: {fetch: async request => new URL(request.url).pathname === "/"
    ? new Response('<script src="https://dapi.kakao.com/v2/maps/sdk.js?appkey=publicfixture304"></script>')
    : new Response(null, {status: 307, headers: {location: "/"}})}};
  let calls = 0;
  const result = await resolveDaangnLocationV304(env, article(), evidence(), async () => ++calls === 1
    ? Response.json({data: {unitByAddress: unit()}}) : Response.json({documents: [document()]}));
  assert.equal(result.address, "유성구 장대동 375-1");
  assert.equal(calls, 2);
});

const observerCode = readFileSync(new URL("../js/daangn-provider-session-v304.js", import.meta.url), "utf8");
function browserFixture() {
  const calls = [];
  const xhr = function () {};
  xhr.prototype.open = function () {};
  xhr.prototype.setRequestHeader = function () {};
  const context = {location: {protocol: "https:", hostname: "realty.daangn.com", href: "https://realty.daangn.com/"},
    URL, Headers, AbortSignal, XMLHttpRequest: xhr, window: {fetch: async (url, init) => {
      calls.push({url, init});
      return Response.json({data: {articleByOriginalArticleId: {...article(), corRealtyId: evidence().corRealtyId,
        viewer: {secret: "never-transmit"}, owner: {phone: "never-transmit"}, privateMemo: "never-transmit"}}});
    }}};
  vm.runInNewContext(observerCode, context);
  return {context, calls, api: context.window.__JS_DAANGN_PROVIDER_V304__};
}

test("provider session stays in page memory and exposes only allowlisted article metadata", async () => {
  const {context, calls, api} = browserFixture();
  const token = "Bearer fixture-provider-session-304";
  await context.window.fetch("https://realty.kr.karrotmarket.com/graphql", {headers: {Authorization: token}});
  assert.equal(api.ready(), true);
  const result = await api.metadata("304001");
  assert.equal(result.corRealtyId, evidence().corRealtyId);
  assert.equal(result.articleId, "304001");
  assert.equal(Object.keys(api).join(","), "version,ready,metadata");
  assert.ok(calls.every(call => call.url === "https://realty.kr.karrotmarket.com/graphql"));
  assert.equal(calls[1].init.headers.Authorization, token);
  assert.doesNotMatch(JSON.stringify(result), /never-transmit|Bearer|Authorization|viewer|privateMemo|owner/);
  assert.equal(context.localStorage, undefined);
});

test("unrelated origins and URLs cannot supply a provider session", async () => {
  const {context, api} = browserFixture();
  for (const url of ["https://js-map.com/api/collector", "https://realty.kr.karrotmarket.com.evil.example/graphql",
    "https://realty.kr.karrotmarket.com/graphql/other"]) {
    await context.window.fetch(url, {headers: {Authorization: "Bearer fixture-wrong-origin-304"}});
  }
  assert.equal(api.ready(), false);
  await assert.rejects(api.metadata("304001"), /로그인 조회/);
});

test("automatic extension observes normal provider authentication before the web app starts", () => {
  const manifest = JSON.parse(readFileSync(new URL("../edge-automation/extension/manifest.json", import.meta.url), "utf8"));
  const entry = manifest.content_scripts.find(item => item.js.includes("collectors/daangn-provider-session-v304.js"));
  assert.equal(entry.run_at, "document_start"); assert.equal(entry.world, "MAIN");
  assert.deepEqual(entry.matches, ["https://realty.daangn.com/*"]);
});

for (const matchType of ["exact_cor", "exact_detail_optional", "part_dong"]) {
test(`verified current coordinates survive ingestion only for their exact advertisement and preserve unrelated edits: ${matchType}`, async () => {
  const url = new URL("../cloudflare/src/collector-api.js", import.meta.url);
  const source = readFileSync(url, "utf8").replace(/\bfrom\s+(["'])(\.\/[^"']+)\1/g,
    (_, quote, path) => `from ${quote}${new URL(path, url).href}${quote}`) + "\nexport {ingestRecords};";
  const {ingestRecords} = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  const db = new DatabaseSync(":memory:");
  try {
    const migrations = new URL("../cloudflare/migrations/", import.meta.url);
    for (const file of readdirSync(migrations).filter(name => name.endsWith(".sql")).sort()) {
      db.exec(readFileSync(new URL(file, migrations), "utf8"));
    }
    db.exec("INSERT INTO listings(id,address,room,operating_memo,deposit,monthly_rent,area_m2) VALUES('unrelated-master','서구 둔산동 999-1','2/5','직접 저장한 메모',3000,120,20)");
    const before = db.prepare("SELECT * FROM listings WHERE id='unrelated-master'").get();
    function prepare(sql) {
      let values = [];
      return {bind(...args) {values = args; return this;}, async first() {return db.prepare(sql).get(...values) || null;},
        async all() {return {results: db.prepare(sql).all(...values)};},
        async run() {const result = db.prepare(sql).run(...values); return {meta: {changes: Number(result.changes)}};}};
    }
    const env = {DB: {prepare, async batch(statements) {
      db.exec("BEGIN");
      try {const results = []; for (const stmt of statements) results.push(await stmt.run()); db.exec("COMMIT"); return results;}
      catch (error) {db.exec("ROLLBACK"); throw error;}
    }}};
    let step = 0;
    const observed = {...unit(), matchType};
    if (matchType === "part_dong") observed.unit.building = {id: "building-305"};
    const proof = await resolveDaangnLocationV304({KAKAO_JAVASCRIPT_KEY: "fixture"}, article(), evidence(), async () => {
      step++;return step === 1 ? Response.json({data: {unitByAddress: observed}}) : step === 2
        ? Response.json({documents: [document()]}) : Response.json({data: {node: registryBuilding()}});
    });
    // A JSON/raw payload cannot grant itself the server-only proof capability.
    const forged = {...article(), jsLocationProofV304: proof};
    const rejected = await ingestRecords(env, "당근", [forged], {sessionId: "unverified-304"});
    assert.equal(rejected.addressMissing, 1);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM listing_sources").get().n, 0);
    if (matchType === "part_dong") {
      const incomplete = {...proof, registryCoordinateValidatedV305: false};
      const incompleteResult = await ingestRecords(env, "당근", [article()], {sessionId: "incomplete-proof-305",
        [DAANGN_LOCATION_PROOFS_V304]: new Map([["304001", incomplete]])});
      assert.equal(incompleteResult.addressMissing, 1);
      assert.equal(db.prepare("SELECT COUNT(*) n FROM listing_sources").get().n, 0);
    }
    const saved = await ingestRecords(env, "당근", [article()], {sessionId: "verified-304",
      [DAANGN_LOCATION_PROOFS_V304]: new Map([["304001", proof]])});
    assert.equal(saved.addressMissing, 0);
    assert.equal(saved.created, 1);
    const row = db.prepare("SELECT l.*,s.source_listing_id,s.raw_json FROM listings l JOIN listing_sources s ON s.listing_id=l.id").get();
    assert.equal(row.address, "유성구 장대동 375-1");
    assert.match(row.source_listing_id, /^304001(?:::lease)?$/);
    assert.equal(row.deposit, 5000); assert.equal(row.monthly_rent, 210);
    assert.equal(row.latitude, proof.latitude); assert.equal(row.longitude, proof.longitude);
    const raw = JSON.parse(row.raw_json);
    assert.equal(raw.complex, null, "original provider address fields stay unchanged");
    assert.equal(raw.jsLocationProofV304.matchType, matchType);
    assert.deepEqual(db.prepare("SELECT * FROM listings WHERE id='unrelated-master'").get(), before);
  } finally {db.close();}
});
}

for (const stale of [false, true]) {
  test(`automatic server chunk binds the current browser lookup to its own pending advertisement: stale=${stale}`, async () => {
    const source = readFileSync(new URL("../cloudflare/src/collector-api.js", import.meta.url), "utf8");
    const job = {status: "running", phase: "details", tradeType: "lease", propertyFilter: {},
      pendingDetailIds: ["304001"], detailIds: ["304001"], entries: [], sessionId: "chunk-304",
      processed: 0, total: 1, created: 0, merged: 0, updated: 0, review: 0, failed: 0, addressMissing: 0,
      detailedDuplicates: 0, newSourceAds: 0, newSourceAdsReported: true};
    let providerReads = 0, writes = 0;
    const context = vm.createContext({DAANGN_LOCATION_PROOFS_V304, DAANGN_DETAIL_ERROR_LIMIT: 60, Date, Map, Set,
      clean: value => String(value ?? "").trim(), nowIso: () => new Date().toISOString(),
      loadDaangnJob: async () => job, daangnJobId: () => "fixture-job",
      validateDaangnJobTrade: () => ({tradeType: "lease", propertyFilter: {tradeTypes: ["MONTH"]}}),
      mapWithConcurrency: async (rows, _concurrency, fn) => Promise.all(rows.map(fn)),
      fetchDaangnDetail: async () => {providerReads++; return {article: article()};},
      mergeDaangnDetailWithList: value => normalizedRecord("당근", value),
      resolveDaangnLocationV304: async (_env, raw, browser) => {
        assert.equal(raw.originalId, browser.articleId);
        return {articleId: raw.originalId, providerId: raw.id, address: "유성구 장대동 375-1", matchType: "exact_cor"};
      },
      daangnPresenceProof: () => ({}),
      ingestRecords: async (_env, sourceName, rows, metadata) => {
        writes++; assert.equal(sourceName, "당근"); assert.equal(rows[0].raw.originalId, "304001");
        assert.equal(metadata[DAANGN_LOCATION_PROOFS_V304].get("304001").address, "유성구 장대동 375-1");
        return {created: 1, newSourceAds: 1, newSourceAdsReported: true};
      },
      normalizeNewSourceAdCounts: row => ({newSourceAds: Number(row.newSourceAds || 0), newSourceAdsReported: true}),
      finalizeDaangnJob: async () => {job.phase = "complete"; job.status = "complete";},
      saveDaangnJob: async () => {}, publicDaangnJob: value => value
    });
    const match = source.match(/^async function runDaangnChunk\([^]*?^}/m);
    assert.ok(match); vm.runInContext(match[0], context);
    const body = {locationVersionV304: 304, browserLocationsV304: [{...evidence(), articleId: stale ? "other-ad" : "304001"}]};
    if (stale) {
      await assert.rejects(context.runDaangnChunk({}, body), /처리 광고번호/);
      assert.equal(providerReads, 0); assert.equal(writes, 0);
      assert.deepEqual(job.pendingDetailIds, ["304001"]);
    } else {
      await context.runDaangnChunk({}, body);
      assert.equal(providerReads, 1); assert.equal(writes, 1);
      assert.equal(job.exactLocationsV304, 1); assert.equal(job.processed, 1);
    }
  });
}
