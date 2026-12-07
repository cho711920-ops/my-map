import assert from 'node:assert/strict';
import {test} from 'node:test';
import {handleMapContext, refreshRestaurantActivity, refreshTobaccoRetailers} from '../cloudflare/src/map-context-layers.js';

const snapshotKey = 'api-cache/map-context/daejeon-restaurants-v1.json';
const business = new Request('https://js-map.test/api/map-context?layer=business');
const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

test('the restaurant refresh saves both states and the map reads them without a provider call', async (t) => {
  const requestStates = [];
  let firstClosedRequest = true;
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    assert.equal(url.pathname, '/1741000/general_restaurants/info');
    assert.equal(url.searchParams.get('serviceKey'), 'restaurant-key');
    const state = url.searchParams.get('cond[SALS_STTS_CD::EQ]');
    assert.ok(state === '01' || state === '03');
    requestStates.push(state);
    if (state === '03' && firstClosedRequest) {
      firstClosedRequest = false;
      return new Response(null, {status: 503});
    }
    return Response.json({response: {header: {resultCode: '0'}, body: {totalCount: 1, items: {item: [{
      MNG_NO: state, BPLC_NM: '표시 업소', ROAD_NM_ADDR: '대전광역시 중구 중앙로 1',
      SALS_STTS_CD: state, SALS_STTS_NM: state === '01' ? '영업/정상' : '폐업',
      LCPMT_YMD: today, CLSBIZ_YMD: today, CRD_INFO_X: '235000', CRD_INFO_Y: '316000'
    }]}}}});
  });
  let snapshot;
  const env = {
    MAP_CONTEXT_RESTAURANT_SERVICE_KEY: 'restaurant-key',
    DATA_GO_KR_SERVICE_KEY: 'other-service-key',
    MEDIA: {
      async head(key) {
        assert.equal(key, snapshotKey);
        return snapshot ? {uploaded: new Date(snapshot.retrievedAt)} : null;
      },
      async put(key, body, options) {
        assert.equal(key, snapshotKey);
        assert.deepEqual(options.onlyIf, {etagDoesNotMatch: '*'});
        snapshot = JSON.parse(body);
      },
      async get(key) {
        assert.equal(key, snapshotKey);
        return {json: async () => snapshot};
      }
    }
  };
  await refreshRestaurantActivity(env);
  assert.deepEqual(requestStates.sort(), ['01', '03', '03']);
  await refreshRestaurantActivity(env);
  snapshot.items.push({kind: 'closed', date: '2000-01-01'});
  const result = await handleMapContext(business, env);
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.deepEqual(payload.items.map(row => row.kind), ['opened', 'closed']);
  assert.equal(payload.retrievedAt, snapshot.retrievedAt);
  assert.equal(requestStates.length, 3);
});

test('an expired restaurant snapshot is never returned as recent', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const result = await handleMapContext(business, {
    MAP_CONTEXT_RESTAURANT_SERVICE_KEY: 'restaurant-key',
    MEDIA: {get: async () => ({json: async () => ({items: [], retrievedAt: '2000-01-01'})})}
  });
  assert.equal(result.status, 503);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal((await result.json()).reason, 'restaurant_snapshot_unavailable');
});

test('tobacco uses the approved map credential and serves only active retailers from its own snapshot', async (t) => {
  const tobaccoKey = 'api-cache/map-context/daejeon-tobacco-retailers-v1.json';
  const url = new Request('https://js-map.test/api/map-context?layer=tobacco&v=2');
  const shop = {BPLC_NM: '테스트 판매점', ROAD_NM_ADDR: '대전광역시 중구 중앙로 1',
    OPN_ATMY_GRP_CD: '3650000', SALS_STTS_CD: '01', SALS_STTS_NM: '영업/정상', CRD_INFO_X: '235000', CRD_INFO_Y: '316000'};
  let sourceRequests = 0;
  t.mock.method(globalThis, 'fetch', async address => {
    sourceRequests++;
    const target = new URL(address);
    assert.equal(target.pathname, '/1741000/tobacco_retailers/info');
    assert.equal(target.searchParams.get('serviceKey'), 'approved-map-key');
    assert.equal(target.searchParams.get('cond[SALS_STTS_CD::EQ]'), '01');
    return Response.json({response: {header: {resultCode: '0'}, body: {totalCount: 3,
      items: {item: [{...shop, MNG_NO: 'active'}, {...shop, MNG_NO: 'closed', SALS_STTS_CD: '03'},
        {...shop, MNG_NO: 'different-area', OPN_ATMY_GRP_CD: '4181000'}]}}}});
  });
  let saved;
  const env = {MAP_CONTEXT_RESTAURANT_SERVICE_KEY: 'approved-map-key', DATA_GO_KR_SERVICE_KEY: 'old-key', MEDIA: {
    async head(key) {assert.equal(key, tobaccoKey); return null;},
    async put(key, body) {assert.equal(key, tobaccoKey); saved = JSON.parse(body);},
    async get(key) {assert.equal(key, tobaccoKey); return {json: async () => saved};}
  }};
  await refreshTobaccoRetailers(env);
  const result = await handleMapContext(url, env);
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.deepEqual(payload.items.map(row => [row.id, row.kind]), [['tobacco:3650000:active', 'tobacco']]);
  assert.equal(sourceRequests, 1);
});
