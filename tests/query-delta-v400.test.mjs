import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window ??= globalThis;
await import('../js/query-collection-v152.js');
import {queryDeltaV160} from '../cloudflare/src/query-delta-v160.js';
import {compactDeltaV400, joinHistoryV400, keepHistoryV400, longHistoryV400} from '../cloudflare/src/query-delta-v400.js';
import {queryBridgeV152} from '../cloudflare/src/query-bridge-v152.js';
import {EARLY_LISTING} from '../tools/new-version-html.mjs';

const apply = window.JSQueryCollectionV152.applyDeltaV160, fields = ['propertyId', 'sourceSnapshotKey', 'sheetRow', 'rent'];
const hex = n => (n * 2654435761 % 4294967296).toString(16).padStart(8, '0'), id = n => 'M-' + hex(n + 9000) + '-4e2b-41c7-9d05-' + hex(n + 20000) + hex(n).slice(-4), row = (n, sheet, rent = n) => [id(n), 'sha256-v1:' + String(n).padStart(64, '0'), sheet, rent];
const packet = (revision, rows) => ({ok: true, version: 152, grouping: 'client-v152', completeQuery: true, revision, total: rows.length, fields, rows});
const before = packet('r1', Array.from({length: 3000}, (_, n) => row(n, 9000 - n)));
// 5 is edited, 7 is gone, 4001 is new and first; every later sheet row moves.
const after = packet('r2', [row(4001, 9001), ...before.rows.filter(r => r[0] !== id(7)).map(r => r[0] === id(5) ? row(5, r[2] - 1, 777) : [...r.slice(0, 2), r[2] - 1, r[3]])]);
const wire = value => JSON.parse(JSON.stringify(value));
const read = (options = {}) => queryDeltaV160({state: {revision: 'r2'}, since: 'r1', changes: () => [id(5), id(7), id(4001)], loadPacket: async () => after, ...options});

test('the short change set rebuilds exactly the same list as the ordinary one', async () => {
  const plain = await read(), short = wire(compactDeltaV400(plain));
  assert.equal(short.order, undefined);
  assert.ok(JSON.stringify(short).length * 3 < JSON.stringify(plain).length);
  assert.deepEqual(apply(before, short).rows, after.rows);
  assert.deepEqual(apply(before, short), apply(before, wire(plain)));
});

test('IDs with the same ending are named in full', async () => {
  const twin = (name, sheet) => ['M-' + name + '-abcdef', 'sha256-v1:' + 'a'.repeat(64), sheet, 1], old = packet('r1', [twin('one', 3), twin('two', 2), row(1, 1)]), next = packet('r2', [twin('two', 3), row(1, 2), twin('one', 1)]);
  const short = wire(compactDeltaV400(await read({changes: () => [id(1)], loadPacket: async () => next})));
  assert.deepEqual(short.orderV400.ids.split('\n'), ['M-two-abcdef', id(1).slice(-6), 'M-one-abcdef']);
  assert.deepEqual(apply(old, short).rows, next.rows);
});

test('a damaged or foreign order is refused', async () => {
  const short = wire(compactDeltaV400(await read()));
  for (const orderV400 of [{...short.orderV400, check: 1}, {...short.orderV400, rows: short.orderV400.rows.slice(1)}, {...short.orderV400, ids: short.orderV400.ids.replace(id(9).slice(-6), 'zzzzzz')}, {...short.orderV400, ids: null}])
    assert.throws(() => apply(before, {...short, orderV400}));
  assert.throws(() => apply({...before, rows: before.rows.slice(1), total: 2999}, short));
});

test('after many changes the device must prove its complete list, or it is refused', async () => {
  const edited = packet('r2', before.rows.map((r, n) => n < 1500 ? [...r.slice(0, 3), 5] : r)), changes = () => before.rows.slice(0, 1500).map(r => r[0]);
  const plain = await read({changes, loadPacket: async () => edited, withRows: true}), short = wire(compactDeltaV400(plain, true));
  assert.equal(short.contentRows, undefined);
  assert.deepEqual(apply(before, short).rows, edited.rows);
  assert.throws(() => apply(before, wire(plain)), 'the ordinary limit of 1024 stays');
  const stale = {...before, rows: before.rows.map((r, n) => n === 2500 ? [...r.slice(0, 3), 1] : r)};
  assert.throws(() => apply(stale, short), /최신 목록과 다릅니다/);
});

test('the longer history joins only without a gap and stays bounded', async () => {
  const entry = (n, ids = 1) => ({revision: 'r' + n, changeIds: Array.from({length: ids}, (_, i) => n + '-' + i), changeAction: 'x'}), list = (a, b) => Array.from({length: b - a}, (_, i) => entry(a + i));
  const names = value => value.map(e => e.revision);
  assert.deepEqual(names(joinHistoryV400(list(0, 5), list(3, 8))), names(list(0, 8)));
  assert.deepEqual(names(joinHistoryV400(list(0, 3), list(5, 8))), names(list(5, 8)));
  assert.equal(joinHistoryV400(list(0, 600), list(560, 640)).length, 480);
  assert.deepEqual(names(joinHistoryV400([entry(1, 15000)], [entry(1, 15000), entry(2, 9000), entry(3, 9000)])), ['r2', 'r3']);
  let stored = null, puts = 0;
  const bucket = {get: async () => stored && {etag: 'e' + puts, body: new Response(stored).body}, put: async (_, text, options) => { if (puts) assert.equal(options.onlyIf.etagMatches, 'e' + puts); stored = text; puts++; }};
  assert.equal(await keepHistoryV400(bucket, {revision: 'r4', history: list(0, 5)}), true);
  assert.equal(await keepHistoryV400(bucket, {revision: 'r4', history: list(0, 5)}), false);
  await keepHistoryV400(bucket, {revision: 'r7', history: list(4, 8)});
  assert.deepEqual(names(await longHistoryV400(bucket, {history: list(6, 10)})), names(list(0, 10)));
});

test('only the new version asks for the short change set', async () => {
  assert.match(EARLY_LISTING, /params\.delta = '400'/);
  const seen = [], env = {JS_QUERY_ENABLED: '1', LISTING_QUERY: {fetch: async request => { const input = await request.json(); seen.push(input); return Response.json({ok: true}, {headers: {'x-js-query-revision-v152': 'r1', 'x-js-query-schema': schema(input)}}); }}};
  const schema = input => input.since ? 'readonly-delta-v160' : 'readonly-v152', ask = query => queryBridgeV152(env, {spec: '{}', ...query}, async () => ({revision: 'r1'}), new Request('https://fixture.invalid/'));
  await ask({since: 'r0', fields: '[]'}); await ask({since: 'r0', fields: '[]', delta: '400'}); await ask({delta: '400'});
  assert.deepEqual(seen.map(input => input.compactDeltaV400), [undefined, true, undefined]);
});
