import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {lotKey} from '../cloudflare/src/building-lots.js';
import {handleD1GetAction} from '../cloudflare/src/d1-api.js';

function env() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE listings (id TEXT PRIMARY KEY, address TEXT, status TEXT, building_elevators INTEGER, building_info_status TEXT);
    CREATE TABLE building_cache (cache_key TEXT PRIMARY KEY, summary_json TEXT, details_json TEXT, checked_at TEXT);`);
  const DB = {prepare: sql => { assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/); return {all: async () => ({results: db.prepare(sql).all()})}; }};
  return {db, env: {DB}};
}

test('the lots with a lift and the height of a single building are read from saved values only', async () => {
  const {db, env: bindings} = env();
  const listing = db.prepare('INSERT INTO listings VALUES (?,?,?,?,?)');
  listing.run('a', '서구 괴정동 46-1', '', 2, '확인완료');
  listing.run('b', '대전 서구 괴정동 46-1', '', 1, 'connected');
  listing.run('none', '서구 탄방동 1', '', 0, '확인완료');
  listing.run('unchecked', '서구 탄방동 2', '', 1, '');
  listing.run('gone', '서구 탄방동 3', 'deleted', 1, '확인완료');
  const cache = db.prepare('INSERT INTO building_cache VALUES (?,?,?,?)'), one = (lotAddress, groundFloors, passengerElevators = 0) => ({lotAddress, groundFloors, passengerElevators});
  cache.run('building-register-v10-1', JSON.stringify({buildings: [one('대전광역시 서구 괴정동 46-1번지', 5)]}), '', '2026-12-02');
  cache.run('building-register-v10-old', JSON.stringify({buildings: [one('대전광역시 서구 괴정동 46-1번지', 4)]}), '', '2026-12-01');
  cache.run('building-register-v10-2', JSON.stringify({buildings: [one('대전광역시 서구 탄방동 1번지', 3), one('대전광역시 서구 탄방동 1번지', 9)]}), '', '2026-12-01');
  cache.run('building-register-v10-3', JSON.stringify({buildings: [one('대전광역시 서구 탄방동 2번지', null)]}), '', '2026-12-01');
  cache.run('building-register-v10-4', '', '', '2026-12-01');
  cache.run('sale-transactions-1', JSON.stringify({buildings: [one('대전광역시 서구 탄방동 9번지', 7)]}), '', '2026-12-01');
  // Opened by hand on /new: kept in the register store, not in the listing.
  cache.run('building-register-v10-5', '', JSON.stringify({buildings: [one('대전광역시 서구 갈마동 5번지', 8, 2)]}), '2026-12-01');
  for (const role of ['owner', 'admin']) assert.deepEqual(await handleD1GetAction(bindings, {email: 'x@example.invalid', role}, {action: 'buildingLots'}),
    {ok: true, action: 'buildingLots', lifts: ['서구괴정동46-1', '서구갈마동5'], floors: {'서구괴정동46-1': 5, '서구갈마동5': 8}});
});

test('an address is one lot, however it is written', () => {
  for (const text of ['대전광역시 서구 괴정동 46-1번지', '대전 서구 괴정동 46-1', '서구 괴정동 46-1 (예시빌딩)', '대전시 서구 괴정동 46-1']) assert.equal(lotKey(text), '서구괴정동46-1');
  assert.equal(lotKey('대전 동구 용전동 1'), '동구용전동1');
  assert.equal(lotKey(null), '');
});
