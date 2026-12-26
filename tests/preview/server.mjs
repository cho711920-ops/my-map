// Loopback preview with invented listings. It runs the production HTML, auth
// gate, browser code and listing query engine, and never contacts an upstream.
//   node tests/preview/server.mjs        http://127.0.0.1:4190/new
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {buildQueryRuntimeV151} from '../../tools/build-query-runtime-v151.mjs';
import {newVersionCss, newVersionHtml} from '../../tools/new-version-html.mjs';
import {newVersionPalette} from '../../tools/new-version-palette.mjs';
import {attachmentStore, contacts, nearby, operations, register, sale} from './windows-data.mjs';

const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
await buildQueryRuntimeV151();
const {createListingQueryRuntimeV151: make} = await import('../../cloudflare/generated/query-runtime-v151.js');
const {lotKey} = await import('../../cloudflare/src/building-lots.js');
const {queryWireV151} = await import('../../cloudflare/src/query-worker-v151.js');
const hash = number => 'sha256-v1:' + String(number).padStart(64, '0');

const areas = [['서구', '괴정동', 36.3377, 127.3825], ['서구', '탄방동', 36.3463, 127.3905], ['서구', '둔산동', 36.3523, 127.3790],
  ['서구', '월평동', 36.3590, 127.3650], ['서구', '갈마동', 36.3490, 127.3680], ['서구', '용문동', 36.3375, 127.3935], ['서구', '도마동', 36.3170, 127.3780],
  ['유성구', '봉명동', 36.3570, 127.3465], ['유성구', '궁동', 36.3630, 127.3490], ['유성구', '장대동', 36.3625, 127.3330], ['유성구', '원신흥동', 36.3410, 127.3380],
  ['중구', '은행동', 36.3290, 127.4270], ['중구', '대흥동', 36.3235, 127.4260], ['중구', '유천동', 36.3180, 127.3950],
  ['동구', '용전동', 36.3570, 127.4350], ['대덕구', '법동', 36.3690, 127.4300]];
const uses = ['음식점 자리, 주방 시설 있음', '사무실, 칸막이 있음', '카페 자리, 테라스', '학원 자리, 냉난방기 있음', '미용실 자리', '병원 자리, 주차 편함', '용도 확인 필요'];

export function previewListings(count) {
  let seed = 20261223;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = values => values[Math.floor(random() * values.length)];
  const today = Date.now();
  return Array.from({length: count}, (_, index) => {
    const [gu, dong, lat, lng] = pick(areas), kind = index % 8 === 6 ? 'building' : index % 8 === 7 ? 'land' : 'lease';
    const lot = 1 + Math.floor(random() * 480) + '-' + (1 + Math.floor(random() * 40)), floor = pick([1, 1, 1, 2, 2, 3, 4, 5, 6, -1]);
    const total = Math.max(floor, pick([2, 3, 4, 5, 6, 8, 10])), area = 8 + Math.floor(random() * 90), land = 40 + Math.floor(random() * 160);
    const state = kind === 'lease' ? pick(['', '', '확인', '확인', '미확인', '보류', '계약완료']) : pick(['', '확인', '계약완료']);
    const photos = index % 9 === 4 ? 0 : 1 + Math.floor(random() * 6);
    const base = {propertyId: 'PREVIEW-' + String(index + 1).padStart(5, '0'), name: kind === 'land' ? '' : index % 5 === 2 ? '' : '예시빌딩 ' + (index + 1),
      address: `대전 ${gu} ${dong} ${lot}`, latitude: lat + (random() - .5) * .012, longitude: lng + (random() - .5) * .014,
      source: pick(['네이버', '당근', '공실박스']), state, memo: pick(uses), photos, totalFloors: total, buildingInfoStatus: '확인완료', buildingYear: String(1985 + index % 38), buildingElevators: total > 3 ? 1 : 0,
      regDate: new Date(today + 324e5 - Math.floor(random() * random() * 60) * 86400000).toISOString().slice(0, 10),
      holdReason: state === '보류' ? pick(['phone', 'residential']) : '', landlordPhone: index % 3 ? '010-0000-' + String(index % 10000).padStart(4, '0') : ''};
    if (kind === 'lease') return {...base, room: floor < 0 ? '지하 1층' : floor + '층' + (index % 4 === 1 ? ' ' + floor + '0' + (1 + index % 7) + '호' : ''), floor, type: pick(['상가', '상가', '사무실']),
      deposit: pick([500, 1000, 1500, 2000, 3000, 5000]), rent: pick([40, 55, 70, 90, 120, 160, 220, 380]), fee: pick([0, 5, 10, 25]), premium: pick([0, 0, 0, 1500, 3000]), area, tradeType: 'lease'};
    if (kind === 'building') return {...base, room: '건물전체', type: '건물', tradeType: 'sale', saleCategory: 'building', salePrice: pick([65000, 98000, 124000, 180000, 270000]), area: land,
      saleDetails: {landAreaM2: land * 3.305785, grossAreaM2: land * 3.305785 * 2.1, totalDeposit: pick([5000, 9000, 15000]), monthlyIncome: pick([210, 480, 750]), zoning: '제3종일반주거지역', floorsAboveGround: total, aboveGroundFloors: index % 16 === 6 ? 14 : total,
        ...(index % 16 === 6 ? {saleExtent: 'unit', saleTargetFloor: '3층', saleTargetRoom: '301호'} : {saleExtent: 'whole_building'})}};
    return {...base, room: '', type: '토지', tradeType: 'sale', saleCategory: 'land', salePrice: pick([24000, 45000, 88000]), area: land,
      saleDetails: {landAreaM2: land * 3.305785, landUse: pick(['대', '전', '잡종지']), zoning: '일반주거지역'}};
  });
}

function photo(name) {
  const [, id, number] = name.match(/photo-PREVIEW-(\d+)-(\d+)/) || [null, '1', '1'], n = Number(id) * 7 + Number(number) * 3;
  const wall = ['#e6dfd2', '#d8dcdf', '#d9c3ab', '#cfd8cd', '#e9e4da'][n % 5], trim = ['#25605f', '#8c3b31', '#3a4d74', '#6d6a2e'][n % 4], sky = ['#c9d9e6', '#dbe3e6', '#cfdcd6'][n % 3];
  const floors = 2 + n % 3, height = 640 / (floors + 1.7);
  let windows = '';
  for (let f = 0; f < floors; f++) for (let c = 0; c < 4; c++) windows += `<rect x="${225 + c * 135}" y="${70 + f * height * .82}" width="98" height="${height * .52}" fill="#b9cad6" stroke="#fff" stroke-width="8"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640" viewBox="0 0 960 640"><path fill="${sky}" d="M0 0h960v640H0z"/><path fill="#aeb8bb" d="M0 230h170v330H0zM800 170h160v390H800z"/><path fill="${wall}" d="M180 30h600v530H180z"/>${windows}<path fill="${trim}" d="M170 ${400 + n % 20}h620v44H170z"/><path fill="#e9f1f5" stroke="${trim}" stroke-width="10" d="M200 450h210v105H200zM540 450h210v105H540z"/><path fill="${trim}" d="M435 455h85v105h-85z"/><path fill="#7a8084" d="M0 560h960v80H0z"/><path fill="#e8e8e2" d="M60 596h180v9H60zM400 596h180v9H400zM740 596h180v9H740z"/></svg>`;
}

const mime = {html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', json: 'application/json', webmanifest: 'application/manifest+json', woff2: 'font/woff2'};

export function createPreviewServer({count = 1200, role = 'owner'} = {}) {
  const masters = previewListings(count).map((item, index) => ({...item, sheetRow: index + 2, sourceSnapshotKey: hash(1), advertisedMemo: item.memo}));
  const byId = new Map(masters.map(item => [item.propertyId, item])), saved = new Map(), packets = new Map(), attachments = attachmentStore();
  const writes = [], receipts = new Map();
  // A purchase review is kept per listing; the other scopes hold one record here.
  const stateKey = (scope, record) => scope === 'purchaseReviewV1' ? scope + ':' + record : scope;
  const covers = new Map();
  let notice = false, revision = 1, delay = 0, failWrites = false, signedIn = true;
  let lot = {};
  const options = {role};
  // Every tenth listing has two advertisements, so splitting and moving can be tried.
  const originals = (item, origin) => { const [ad] = one(item, origin); return item.twoAds || item.propertyId.endsWith('3') ? [ad, {...ad, originalId: ad.originalId + '-2', source: '당근', providerSourceId: '37' + item.propertyId.slice(-5) + '002'}] : [ad]; };
  // An advertisement keeps its own text; a memo written here belongs to the listing.
  const one = (item, origin) => [{...item, memo: item.advertisedMemo, originalId: item.propertyId + '-ORIGINAL', active: 1, availabilityKind: 'active', providerSourceId: '26' + item.propertyId.slice(-5) + '001',
    buildingName: item.name, monthlyRent: item.rent || 0, photoCount: item.photos, revision: 1, link: origin + '/__preview/original', manualDisplayFields: item.manual || '',
    thumbnail: item.photos ? `${origin}/__preview/photo-${item.propertyId}-1.svg` : '', images: Array.from({length: item.photos}, (_, n) => `${origin}/__preview/photo-${item.propertyId}-${n + 1}.svg`)}];
  const unified = (items, origin) => ({ok: true, format: 'expanded-v2', groups: Object.fromEntries(items.map(item => [item.propertyId, originals(item, origin)])),
    sourceSnapshotKeys: Object.fromEntries(items.map(item => [item.propertyId, item.sourceSnapshotKey])), sourceSnapshotPropertyIds: Object.fromEntries(items.map(item => [item.propertyId, item.propertyId]))});
  const raw = item => ({id: 'internal-' + item.propertyId, property_id: item.propertyId, title: item.name, address: item.address, room: item.room, listing_type: item.type, status: item.state, main_source: item.source,
    deposit: item.deposit, monthly_rent: item.rent, maintenance_fee: item.fee, premium: item.premium, area_m2: item.area, operating_memo: item.memo, hold_reason: item.holdReason || '', hold_note_present: item.holdNote ? 1 : 0,
    trade_type: item.tradeType, sale_category: item.saleCategory || '', sale_price: item.salePrice ?? null, sale_details_json: JSON.stringify(item.saleDetails || null), latitude: item.latitude, longitude: item.longitude,
    building_info_status: item.buildingInfoStatus, building_year: item.buildingYear, building_elevators: item.buildingElevators, landlord_phone: item.landlordPhone || '', tenant_phone: '', contacts_json: JSON.stringify(item.contacts || []), source_snapshot_key: item.sourceSnapshotKey, source_availability_v129: 'active', registration_at: item.regDate});
  function rowsFor(spec, items, origin) {
    const runtime = make(structuredClone(items), unified(items, origin));
    return {runtime, rows: runtime.query({...spec, deferFinalize: true, ignoreMapBounds: true, includeUnlocated: true}).map(item => ({...item, queryGroupKeyV152: runtime.groupKey(item.propertyId),
      ...runtime.visitFlags(item), queryMatchedOriginalCountV152: item.unifiedDisplayOriginalsV2.length}))};
  }
  async function read(url, origin) {
    const q = url.searchParams, action = q.get('action'), rev = 'preview-' + revision, ids = String(q.get('ids') || '').split(',').filter(Boolean);
    const selected = ids.map(id => byId.get(id)).filter(Boolean), missing = ids.filter(id => !byId.has(id));
    if (action === 'userProfile') return {ok: true, action, email: 'preview@example.invalid', displayName: '미리보기', role: options.role, canManageUsers: options.role === 'owner', canEdit: true};
    if (action === 'announcement') return {ok: true, action, items: [], ...(notice ? {announcement: {id: 'N1', title: '시험 공지', content: '1. 저장 방법: 저장 버튼을 누릅니다.', updatedAt: '2026-12-01', active: true}} : {})};
    if (action === 'dataRevision') return {ok: true, revision: rev};
    if (action === 'listingChanges') return {ok: true, items: selected.map(raw)};
    if (action === 'listingHoldNotes') return {ok: true, items: selected.map(item => ({propertyId: item.propertyId, holdNote: item.holdNote || ''}))};
    if (action === 'listingOriginals') return {ok: true, requestedIds: ids, missingIds: missing, items: selected.map(raw), unified: unified(selected, origin)};
    if (action === 'listingQueryMedia') return {ok: true, version: 159, revision: rev, fields: ['propertyId', 'sourceSnapshotKey', 'thumbnailV8', 'querySelectedOriginalIdV152', 'querySelectedPhotoCountV157'],
      rows: selected.map(item => { const [ad] = originals(item, origin); return [item.propertyId, item.sourceSnapshotKey, ad.thumbnail || null, ad.originalId, ad.photoCount]; }), requestedIds: ids, missingIds: missing};
    if (action === 'listingQuery') {
      const spec = JSON.parse(q.get('spec'));
      if (q.get('availability') === '259') return {ok: true, version: 259, revision: rev, baseDigest: q.get('digest'), variants: []};
      if (q.get('keyword') === '289') {
        const hits = masters.filter(item => (spec.mode === 'lease' ? item.tradeType === 'lease' : item.tradeType === 'sale' && (item.saleCategory === 'land') === (spec.mode === 'land_sale')) && String(item.memo || '').includes(spec.filters.keyword)).map(item => [item.propertyId, item.sourceSnapshotKey, 1]);
        return {ok: true, keywordIdsV289: true, revision: rev, mode: spec.mode, rows: hits, total: hits.length};
      }
      if (q.get('industry') === '238' || q.get('prepared') === '238') return [425, {ok: false, message: 'not prepared'}];
      const key = rev + q.get('spec');
      if (!packets.has(key)) { const {runtime, rows} = rowsFor(spec, masters, origin); packets.set(key, queryWireV151(runtime.finalize(rows, {...spec, individualQueryV152: true}), rev)); }
      return packets.get(key);
    }
    if (action === 'buildingLots') { const known = masters.filter(item => item.saleCategory !== 'land'); return {ok: true, action, lifts: known.filter(item => item.buildingElevators).map(item => lotKey(item.address)), floors: Object.fromEntries(known.map(item => [lotKey(item.address), item.totalFloors]))}; }
    if (action === 'parcelContacts') return lot.fail ? [503, {ok: false, message: '미리보기 조회 실패'}] : {ok: true, action, propertyId: q.get('propertyId'), address: byId.get(q.get('propertyId'))?.address || '', contacts: lot.contacts || []};
    if (action === 'unifiedListingDetail') { const item = byId.get(q.get('propertyId')); return {ok: true, propertyId: q.get('propertyId'), originals: item ? originals(item, origin) : []}; }
    if (action === 'unifiedListingPhotos') { const item = byId.get(q.get('propertyId')); return {ok: true, images: item ? originals(item, origin)[0].images : []}; }
    if (action === 'unifiedListingContacts') {
      const item = byId.get(q.get('propertyId')); if (!item) return [404, {ok: false}];
      return {ok: true, propertyId: item.propertyId, contacts: [], contactCount: 0, cardV171: {propertyId: item.propertyId, name: item.name, address: item.address, room: item.room, source: item.source, memo: item.memo,
        landlordPhone: item.landlordPhone || '', tenantPhone: '', contactListRaw: '[]', sourceSnapshotKey: item.sourceSnapshotKey, manualFinancialFieldsV106: []}};
    }
    if (action === 'newListingPeriod') {
      const days = Number(q.get('days')) || 1, day = new Date(Date.now() + 324e5).toISOString().slice(0, 10), end = new Date(Date.parse(day + 'T00:00:00+09:00') + 864e5);
      const rangeStart = new Date(end - days * 864e5).toISOString(), market = q.get('market') || 'lease';
      const found = masters.filter(item => (market === 'lease' ? item.tradeType === 'lease' : item.tradeType === 'sale' && (item.saleCategory === 'land') === (market === 'land_sale')) && Date.parse(item.regDate) >= end - days * 864e5);
      return {ok: true, days, market, day, serverNow: new Date().toISOString(), rangeStart, rangeEnd: end.toISOString(), items: found.map(item => ({...raw(item), first_collected_at: new Date(Math.min(Date.now(), Date.parse(item.regDate + 'T09:00:00+09:00'))).toISOString()})),
        todayPolicy: 'first-observed-property-v1', todayOriginalIds: Object.fromEntries(found.map(item => [item.propertyId, [item.propertyId + '-ORIGINAL']])), todayAdCount: found.length, hasMore: false, nextCursor: '', snapshotRevision: rev, unified: {...unified(found, origin), snapshotRevision: rev, sourceSearchIds: {}}};
    }
    if (action === 'loadCloudState') { const value = saved.get(stateKey(q.get('scope'), q.get('recordKey'))); return {ok: true, canManageBuildingGroupsV172: options.role === 'owner', scope: q.get('scope'), recordKey: 'default', found: !!value, version: value?.version || 0, data: value?.data || (q.get('scope') === 'buildingRegistryV164' ? null : []), deletedIds: {}}; }
    if (action === 'mutationStatus') { const result = receipts.get(q.get('requestId')); return {ok: true, ready: !!result, status: result ? 'done' : 'missing', result: result || null}; }
    if (action === 'workQueueStatus') return {ok: true, completed: 0, pending: 0, processing: 0, failed: 0, jobs: []};
    if (action === 'heldListingSearchV299') return {ok: true, action, number: q.get('number'), mode: q.get('mode'), items: q.get('number') !== '2699999999' ? [] : [{key: 'held:naver:2699999999:lease', provider: 'naver', source: '네이버', sourceNumber: '2699999999', status: 'address-unverified', tradeType: 'lease', saleCategory: '', name: '예시 상가', publicArea: '대전 서구 둔산동', room: '1층', reason: '주소 확인 필요', deposit: 2000, rent: 110, salePrice: null, fee: 5, premium: null, area: 30, images: [], photoCount: 0, thumbnail: '', link: '', location: null}]};
    if (action === 'tellContacts') return contacts(q, masters);
    if (action === 'buildingRegister') return register(q, byId.get(q.get('propertyId')) || masters.find(item => item.address.endsWith(String(q.get('address') || '-').split(' ').slice(-2).join(' '))));
    if (action === 'elevatorCapacity') return {ok: true, action, available: false};
    if (/^sale(?:ParcelFacts|LandPriceHistory|Transactions|AskingHistory)$/.test(action)) {
      const pnu = q.get('pnu') || '', area = areas[Number(pnu.slice(5, 8)) - 101] || areas[0], lot = Number(pnu.slice(11, 15)) + (Number(pnu.slice(15)) ? '-' + Number(pnu.slice(15)) : '');
      return sale(action, q, `대전광역시 ${area[0]} ${area[1]} ${lot}`);
    }
    if (action === 'checkDuplicate') return {ok: true, duplicateType: 'none'};
    if (action === 'listingHistory' && q.get('memoOnly') === '1') return {ok: true, action, propertyId: q.get('propertyId'), edits: byId.get(q.get('propertyId'))?.memoEdits || []};
    const found = operations(action, q, masters); if (found) return found;
    return [400, {ok: false, message: '미리보기에 연결하지 않은 기능입니다.'}];
  }
  function write(body) {
    writes.push(structuredClone(body));
    const result = change(body.action === 'enqueueMutation' ? {...body.payload, action: body.taskAction, requestId: body.requestId} : body);
    if (body.requestId && !Array.isArray(result)) receipts.set(body.requestId, result);
    return result;
  }
  let conflict = null; // {propertyId, values}: someone else saves first, once.
  function change(body) {
    if (failWrites) return [503, {ok: false, message: '미리보기 저장 실패', retryable: true}];
    const id = body.key?.propertyId || body.propertyId, item = byId.get(id);
    if (/^(?:saveAllowedUser|saveLocalAccount|resolveOperationsQualityHold|restoreListingHistory|applyReviewBatch|mergeSingleCandidateReviews|repairRoomlessExactReviews)$/.test(body.action)) return {ok: true, persisted: true, action: body.action, queued: false, propertyId: id, processed: 1, message: '미리보기에서 처리했습니다.'};
    if (body.action === 'saveCloudState') { const key = stateKey(body.scope, body.recordKey), version = (saved.get(key)?.version || 0) + 1; saved.set(key, {version, data: body.data}); return {ok: true, persisted: true, version, data: body.data, deletedIds: {}}; }
    const drop = gone => { for (const one of gone) { byId.delete(one); masters.splice(masters.findIndex(row => row.propertyId === one), 1); } revision++; packets.clear(); };
    if (body.action === 'quickAdd') {
      const v = body.values, added = {...masters[0], propertyId: 'PREVIEW-9' + String(masters.length).padStart(4, '0'), name: String(v[0] || ''), address: '대전 서구 괴정동 1-1', room: '1층', floor: 1, state: '', photos: 0, regDate: new Date(Date.now() + 324e5).toISOString().slice(0, 10)};
      masters.push(added); byId.set(added.propertyId, added); revision++; packets.clear();
      return {ok: true, persisted: true, propertyId: added.propertyId, duplicateType: 'none'};
    }
    if (body.action === 'consolidateExistingMasters') {
      const gone = (body.duplicateMasterIds || []).filter(one => byId.has(one)), main = byId.get(body.primaryMasterId); if (!main || !gone.length) return [400, {ok: false, message: '병합할 매물이 없습니다.'}];
      drop(gone); main.sourceSnapshotKey = hash(revision);
      return {ok: true, persisted: true, consolidated: gone.length, primaryPropertyId: main.propertyId, primaryMasterId: main.propertyId, primaryOperatingMemo: main.memo, primaryState: main.state, affectedPropertyIds: [main.propertyId, ...gone], keyMap: {}};
    }
    if (body.action === 'moveOriginalListing') return {ok: true, persisted: true, separated: body.targetMasterId === 'NEW', affectedPropertyIds: [String(body.originalId).replace(/-ORIGINAL.*/, ''), body.targetMasterId].filter(one => byId.has(one))};
    if (!item) return [400, {ok: false, message: '미리보기에 연결하지 않은 저장입니다.'}];
    if (body.action === 'deleteProperty') { drop([id]); return {ok: true, persisted: true, propertyId: id, affectedPropertyIds: [id]}; }
    const stamp = () => { revision++; packets.clear(); item.sourceSnapshotKey = hash(revision); };
    if (body.action === 'toggleDone') { item.state = body.state; item.memo = body.memo; stamp(); return {ok: true, persisted: true, queued: false, propertyId: id, state: item.state, memo: item.memo}; }
    if (body.action === 'updatePropertyMemo') { const known = String(item.memo || '').split('\n'); (item.memoEdits ||= []).push({at: new Date().toISOString(), added: body.memo.startsWith(item.memo || ''), ...(/^\(확인매물\)/.test(item.memo) && !body.memo.startsWith(item.memo) ? {before: item.memo, after: body.memo} : {}), lines: body.memo.split('\n').filter(line => line.trim() && !known.includes(line))}); item.memo = body.memo; item.contacts = body.contacts || []; stamp(); return {ok: true, persisted: true, queued: false, propertyId: id, memo: item.memo, contacts: item.contacts}; }
    if (body.action === 'updateProperty' && conflict) { Object.assign(item, conflict); conflict = null; stamp(); return [409, {ok: false, code: 'PROPERTY_EDIT_CONFLICT', message: 'PROPERTY_EDIT_CONFLICT', retryable: false}]; }
    if (body.action === 'updateProperty') {
      Object.assign(item, body.updated); const updated = {...body.updated};
      if (body.saleEdit) {
        const {salePrice, ...details} = body.saleEdit.patch;
        if (salePrice !== undefined) updated.salePrice = item.salePrice = salePrice;
        updated.saleDetails = item.saleDetails = {...item.saleDetails, ...details, manualSaleFieldsV1: [...new Set([...(item.saleDetails.manualSaleFieldsV1 || []), ...Object.keys(details)])]};
      }
      if (body.holdReason || (item.holdReason && body.updated.state && body.updated.state !== '보류')) updated.holdReason = item.holdReason = body.holdReason || '';
      if (body.holdNote !== undefined) { updated.holdNote = item.holdNote = body.holdNote || ''; updated.holdNotePresent = !!item.holdNote; }
      const names = {rent: 'monthly_rent', room: 'room', fee: 'maintenance_fee', premium: 'premium', area: 'area_m2', deposit: 'deposit', landlordPhone: 'landlord_phone'};
      const changed = (body.editedFields || []).map(field => names[field]).filter(Boolean);
      if (body.saleEdit) changed.push(...(updated.saleDetails ? ['sale_details_json'] : []), ...(updated.salePrice === undefined ? [] : ['sale_price']));
      item.manual = changed.join(','); stamp();
      return {ok: true, persisted: true, queued: false, propertyId: id, updated, changedFields: changed};
    }
    return [400, {ok: false, message: '미리보기에 연결하지 않은 저장입니다.'}];
  }
  // PREVIEW_BUILT=1 shows the files that a deployment would upload (pnpm run build:cloudflare).
  const built = process.env.PREVIEW_BUILT === '1', files = built ? resolve(root, '.cloudflare-assets') : root;
  async function page(path) {
    let html = await readFile(resolve(files, built && path === '/new' ? 'new.html' : 'index.html'), 'utf8');
    if (path === '/new' && !built) html = newVersionHtml(html);
    return html.replaceAll(/https:\/\/dapi\.kakao\.com\/v2\/maps\/sdk\.js[^"]*/g, '/__preview/kakao.js').replaceAll(/<link rel="(?:preconnect|dns-prefetch)"[^>]*>/g, '');
  }
  const server = createServer(async (request, response) => {
    if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host || '')) { response.writeHead(403); response.end(); return; }
    const origin = 'http://' + request.headers.host, url = new URL(request.url, origin), path = url.pathname;
    const send = (status, type, body, cache = 'no-store') => {
      const packed = body.length > 2000 && /gzip/.test(request.headers['accept-encoding'] || '') && !/image\/png|font/.test(type) ? gzipSync(body, {level: 1}) : null;
      response.writeHead(status, {'content-type': type + (/text|json|javascript/.test(type) ? '; charset=utf-8' : ''), 'cache-control': cache, ...(packed ? {'content-encoding': 'gzip'} : {})}); response.end(packed || body);
    };
    const json = (value, status = 200) => send(status, 'application/json', JSON.stringify(value));
    try {
      if (path === '/api/session') {
        if (request.method === 'DELETE') { signedIn = false; return json({ok: true}); }
        if (request.method === 'POST') { signedIn = true; return json({ok: true, email: 'preview@example.invalid', role: options.role, queryListingsV152: true}); }
        return signedIn ? json({ok: true, email: 'preview@example.invalid', role: options.role, queryListingsV152: true}) : json({ok: false, code: 'session_required', message: '로그인이 필요합니다.'}, 401);
      }
      if (path === '/api/auth-config') return json({ok: true, localLoginEnabled: true, googleClientId: ''});
      if (path === '/api/data') {
        if (delay) await new Promise(done => setTimeout(done, delay));
        let result;
        if (request.method === 'POST') { let body = ''; for await (const chunk of request) body += chunk; result = write(JSON.parse(body || '{}')); } else result = await read(url, origin);
        const callback = url.searchParams.get('callback'); // Older reads load a script instead of JSON.
        if (/^[\w$]+$/.test(callback || '')) return send(200, mime.js, callback + '(' + JSON.stringify(Array.isArray(result) ? result[1] : result) + ');');
        return Array.isArray(result) ? json(result[1], result[0]) : json(result);
      }
      if (path === '/api/personal-cover') {
        const id = url.searchParams.get('propertyId'), empty = one => ({propertyId: one, version: 0, imageId: '', url: '', thumbnailUrl: '', savedAt: ''});
        if (request.method === 'GET') return json(id ? {ok: true, cover: covers.get(id) || empty(id)} : {ok: true, covers: [...covers.values()], nextCursor: ''});
        let text = ''; for await (const chunk of request) text += chunk;
        if (failWrites) return json({ok: false, message: '미리보기 저장 실패'}, 503);
        const sent = JSON.parse(text), key = sent.propertyId || id, version = (covers.get(key)?.version || 0) + 1, kept = !!sent.image;
        writes.push({action: 'personalCover', propertyId: key, image: kept});
        const cover = kept ? {propertyId: key, version, imageId: 'cover-' + version, url: origin + '/__preview/photo-cover-1.svg', thumbnailUrl: origin + '/__preview/photo-cover-1.svg', savedAt: new Date().toISOString()} : {...empty(key), version};
        covers.set(key, cover); return json({ok: true, persisted: true, cover});
      }
      if (path === '/api/map-context') return json(nearby(url.searchParams));
      if (path === '/api/listing-attachments') {
        if (request.method === 'GET') { const found = attachments.get(url.searchParams); return found.file ? send(200, found.file.mediaType, found.file.bytes) : json(found.json, found.status); }
        const parts = []; for await (const chunk of request) parts.push(chunk);
        if (failWrites) return json({ok: false, message: '미리보기 저장 실패'}, 503);
        const bytes = Buffer.concat(parts); writes.push({action: 'attachment', size: bytes.length}); const result = request.headers['content-type'] === 'application/octet-stream' ? attachments.upload(url.searchParams, request.headers, bytes) : attachments.change(url.searchParams, JSON.parse(bytes));
        return json(result || {ok: false}, result ? 200 : 404);
      }
      if (path.startsWith('/api/')) return json({ok: false, message: '미리보기에 연결하지 않은 기능입니다.'}, 404);
      if (path === '/__preview/control') { // Test switches for loading, failure and role states.
        if (url.searchParams.has('delay')) delay = Math.min(10000, Number(url.searchParams.get('delay')) || 0);
        if (url.searchParams.has('conflict')) conflict = JSON.parse(url.searchParams.get('conflict'));
        if (url.searchParams.has('lot')) lot = JSON.parse(url.searchParams.get('lot'));
        if (url.searchParams.has('fail')) failWrites = url.searchParams.get('fail') === '1';
        if (url.searchParams.has('memo')) masters.forEach(item => { item.memo = url.searchParams.get('memo'); });
        if (url.searchParams.has('notice')) notice = url.searchParams.get('notice') === '1';
        if (url.searchParams.has('role')) options.role = url.searchParams.get('role');
        if (url.searchParams.has('session')) signedIn = url.searchParams.get('session') === '1';
        return json({ok: true, delay, failWrites, role: options.role, signedIn});
      }
      if (path === '/__preview/listing') return json(byId.get(url.searchParams.get('id')) || null);
      if (path === '/__preview/kakao.js') return send(200, mime.js, await readFile(new URL('./kakao-stub.js', import.meta.url)));
      if (path === '/__preview/original') return send(200, mime.html, '<!doctype html><title>예시 원본</title><p>미리보기용 원본 페이지입니다.</p>');
      if (/^\/__preview\/photo-/.test(path)) return send(200, mime.svg, photo(path), 'public, max-age=3600');
      if (path === '/' || path === '/index.html' || path === '/new') return send(200, mime.html, await page(path));
      if (!built && /^\/css\/new-theme-[\w.-]+\.css$/.test(path)) return send(200, mime.css, newVersionPalette(await readFile(resolve(root, path.slice(1).replace('new-theme-', '')), 'utf8')));
      if (!built && /^\/css\/new-version-[\w.-]+\.css$/.test(path)) return send(200, mime.css, newVersionCss(await readFile(resolve(root, path.slice(1)), 'utf8')));
      if (/^\/(?:js|css|icons|assets|data)\/[\w./-]+$/.test(path) && !path.includes('..') || /^\/(?:favicon\.svg|manifest\.webmanifest)$/.test(path)) {
        return send(200, mime[path.split('.').pop()] || 'application/octet-stream', await readFile(resolve(files, path.slice(1))));
      }
      send(404, 'text/plain', 'Not found');
    } catch (error) { if (!response.headersSent) send(error.code === 'ENOENT' ? 404 : 500, 'text/plain', String(error.message)); }
  });
  return Object.assign(server, {listings: masters, writes});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4190);
  createPreviewServer({count: Number(process.env.PREVIEW_COUNT) || 1200}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/new`));
}
