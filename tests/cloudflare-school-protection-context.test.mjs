import assert from 'node:assert/strict';
import {test} from 'node:test';
import {gzipSync} from 'node:zlib';
import {handleMapContext} from '../cloudflare/src/map-context-layers.js';

const school = 'B000008988';
const officialId = 'DJAB123456789';
const sourceDate = '2026-12-03';
const request = new Request('https://js-map.test/api/map-context?layer=school-zones&school=' + school);
const storedRing = [[127.40, 36.33], [127.41, 36.33], [127.41, 36.34], [127.40, 36.33]];
const currentRing = [[127.41, 36.33], [127.42, 36.33], [127.42, 36.34], [127.41, 36.33]];
const snapshot = {officialId, officialType: '03', sourceDate,
  polygons: ['absolute', 'relative'].map(kind => ({kind, rings: [storedRing.map(([lng, lat]) => ({lng, lat}))]}))};

function fixture(t) {
  const cache = new Map();
  const waiting = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', {configurable: true, value: {default: {
    async match(key) {return cache.get(key)?.clone();},
    async put(key, response) {cache.set(key, response);}
  }}});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'caches', previous);
    else delete globalThis.caches;
  });
  let assetReads = 0;
  return {
    env: {ASSETS: {async fetch(asset) {
      assetReads++;
      assert.equal(new URL(asset.url).pathname, '/data/school-protection-v1/' + school + '.json.gz');
      return new Response(gzipSync(JSON.stringify(snapshot)));
    }}},
    context: {waitUntil(task) {waiting.push(task);}},
    waiting,
    assetReads: () => assetReads
  };
}

test('school protection returns dated verified polygons while the official refresh is still blocked', {timeout: 3000}, async t => {
  const {env, context, waiting, assetReads} = fixture(t);
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  t.after(release);
  const queries = [];
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    assert.equal(url.hostname, 'smart.schoolkeepa.or.kr');
    assert.equal(url.searchParams.get('CQL_FILTER'), "schl_id='" + officialId + "'");
    queries.push(url.searchParams.get('typename'));
    await gate;
    return Response.json({type: 'FeatureCollection', features: [{
      properties: {schl_id: officialId}, geometry: {type: 'Polygon', coordinates: [currentRing]}
    }]});
  });

  const initial = await Promise.all([handleMapContext(request, env, context), handleMapContext(request, env, context)]);
  for (const response of initial) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, max-age=60');
    const data = await response.json();
    assert.equal(data.sourceDate, sourceDate);
    assert.deepEqual(data.polygons, snapshot.polygons);
    assert.equal(data.officialId, undefined);
  }
  assert.equal(assetReads(), 1);
  assert.deepEqual(queries.sort(), ['keepa:vt_faceo_prtca_mg_03_vw', 'keepa:vt_never_prtca_mg_03_vw']);
  release();
  await Promise.all(waiting);
  const refreshed = await (await handleMapContext(request, env, context)).json();
  assert.equal(refreshed.sourceDate, undefined);
  assert.deepEqual(refreshed.polygons.map(polygon => polygon.rings[0][0].lng), [127.41, 127.41]);
  assert.equal(queries.length, 2);
});

test('failed official verification keeps the snapshot and its actual source date', async t => {
  const {env, context, waiting, assetReads} = fixture(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response(null, {status: 503});
  });
  const fallback = await handleMapContext(request, env, context);
  await Promise.all(waiting);
  const stale = await (await handleMapContext(request, env, context)).json();
  assert.equal(fallback.status, 200);
  assert.equal(stale.sourceDate, sourceDate);
  assert.deepEqual(stale.polygons, snapshot.polygons);
  assert.equal(calls, 2);
  assert.equal(assetReads(), 1);
});
