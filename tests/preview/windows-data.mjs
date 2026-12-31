// Invented answers for the windows of the loopback preview: official records,
// nearby facilities, operations and attachments. No value here is a real one.
import {randomUUID} from 'node:crypto';

const day = 86400000;
const iso = ago => new Date(Date.now() - ago).toISOString();
const digits = value => Number(String(value).replace(/\D/g, '')) || 0;

export function register(q, item) {
  const floors = Math.max(1, Math.min(12, item?.totalFloors || 4)), area = 118 + digits(item?.propertyId) % 90, key = 'preview-' + (item?.propertyId || 'parcel');
  const building = {managementKey: key, registerType: '일반건축물', buildingName: item?.name || '', dongName: '', lotAddress: item?.address || q.get('address') || '', roadAddress: '대전광역시 서구 예시로 10',
    mainUse: '제2종근린생활시설', otherUse: '사무소, 일반음식점', structure: '철근콘크리트구조', roof: '평지붕', groundFloors: floors, undergroundFloors: 1, height: floors * 3.6,
    householdCount: 0, familyCount: 0, siteArea: Math.round(area * 1.7), buildingArea: area, totalArea: area * (floors + 1), floorArea: area * floors, buildingCoverageRatio: 58.82, floorAreaRatio: Math.round(floors * 58.82 * 100) / 100,
    passengerElevators: floors > 3 ? 1 : 0, emergencyElevators: 0, indoorMechanicalParking: 0, outdoorMechanicalParking: 0, indoorSelfParking: 2, outdoorSelfParking: 4,
    permitDate: '20010412', startDate: '20010520', approvalDate: '20020304', createdDate: '20261201', seismicDesign: '0', seismicAbility: '', zones: [], floors: []};
  const base = {ok: true, action: 'buildingRegister', version: 11, propertyId: q.get('propertyId') || '', parcel: {}, source: '국토교통부 건축HUB 건축물대장정보 서비스 (예시 자료)', sourceType: 'official-open-api', sourcePage: 'https://www.data.go.kr/data/15134735/openapi.do',
    updateCycle: '월간', queriedAt: '2026. 12. 23. 오전 10:00', cached: false, fetchedAt: iso(0), endpointErrors: [], recaps: [], units: [], truncated: false};
  if (q.get('mode') === 'summary') return {...base, partial: true, incomplete: false, detailsPending: true, buildings: [building], recordCounts: {buildings: 1, recapTitles: 0, floors: 0, exclusiveUnits: 0, exclusiveAreas: 0, zones: 0}};
  const row = (floorNo, floorName, floorType, mainUse, size) => ({managementKey: key, buildingName: building.buildingName, dongName: '', floorType, floorNo, floorName, structure: '철근콘크리트구조', mainUse, otherUse: mainUse, area: size});
  building.floors = [row(1, '지1', '지하', '소매점', area - 12), ...Array.from({length: floors}, (_, n) => row(n + 1, n + 1 + '층', '지상', n ? n % 3 ? '사무소' : '학원' : '일반음식점', area))];
  if (q.get('mode') === 'floors') return {...base, partial: true, incomplete: false, detailsPending: true, buildings: [building], recordCounts: {buildings: 1, recapTitles: 0, floors: floors + 1, exclusiveUnits: 0, exclusiveAreas: 0, zones: 0}};
  building.zones = [{managementKey: key, type: '용도지역', name: '제2종일반주거지역', representative: '1'}];
  return {...base, partial: false, incomplete: false, detailsPending: false, buildings: [building], recordCounts: {buildings: 1, recapTitles: 0, floors: floors + 1, exclusiveUnits: 0, exclusiveAreas: 0, zones: 1}};
}

export function sale(action, q, address) {
  const pnu = q.get('pnu'), fetchedAt = iso(0);
  if (action === 'saleParcelFacts') return {ok: true, action, pnu, address, landUse: '대', areaM2: 330.6, price: {available: true, wonPerM2: 1986600, baseYear: 2026, baseMonth: 1},
    regulations: [{key: 'planning', label: '국토계획법에 따른 지역·지구', available: true, complete: true, items: [{label: '제2종일반주거지역'}, {label: '중로2류(폭 15m~20m)(접합)'}]},
      {key: 'other', label: '다른 법령에 따른 지역·지구', available: true, complete: true, items: [{label: '교육환경보호구역(예시 지정)'}]}, {key: 'additional', label: '그 밖의 확인사항', available: true, complete: true, items: []}],
    regulationsComplete: true, complete: true, source: '토지이음 공개 열람 (예시 자료)', sourcePage: 'https://www.eum.go.kr', fetchedAt};
  if (action === 'saleLandPriceHistory') return {ok: true, action, pnu, address, records: Array.from({length: 10}, (_, n) => ({baseYear: 2017 + n, baseMonth: 1, wonPerM2: Math.round(1180000 * 1.058 ** n)})),
    source: '토지이음 공개 열람 (예시 자료)', fetchedAt, regionalAverages: {available: false}};
  if (action === 'saleTransactions') {
    const kind = q.get('kind') || '', month = q.get('month');
    return {ok: true, action, kind, month, complete: true, source: '국토교통부 실거래가 (예시 자료)', fetchedAt, records: ['괴정동', '탄방동', '둔산동', '월평동', '갈마동', '용문동', '봉명동', '은행동', '대흥동'].flatMap((town, t) => [0, 1, 2].map(n => ({date: month + '-' + String(4 + n * 8).padStart(2, '0'), district: '서구', town, lot: 1 + n + '**',
      amount: 62000 + t * 8000 + n * 21000, landAreaM2: 260 + n * 45, buildingAreaM2: 540 + n * 90, buildingType: '일반', buildingUse: '제2종근린생활', houseType: kind === 'house' ? '다가구' : '', landUse: '대', zoning: '제2종일반주거', buildYear: '2002', method: '중개거래'})))};
  }
  return {ok: true, action, originalId: q.get('originalId'), source: '네이버', sourceListingId: '2600000001', hasMore: false, nextCursor: '', entries: [
    {id: 30, at: iso(9 * day), kind: 'price_changed', beforePrice: 130000, price: 124000}, {id: 10, at: iso(41 * day), kind: 'conditions_changed', beforePrice: 130000, price: 130000}]};
}

export function nearby(q) {
  const at = (n, kind, name, more) => ({id: kind + ':' + n, kind, name, lat: 36.352 + (n % 5 - 2) * .0042, lng: 127.379 + (Math.floor(n / 5) - 1) * .006, address: '대전광역시 서구 예시로 ' + (n + 10), ...more});
  const layer = q.get('layer'), ring = [[.004, -.005], [.004, .005], [-.004, .005], [-.004, -.005], [.004, -.005]].map(([a, b]) => ({lat: 36.352 + a, lng: 127.379 + b}));
  if (q.get('school')) return {sourceDate: '2026-12-03', polygons: ['absolute', 'relative'].map((kind, n) => ({kind, rings: [ring.map(p => ({lat: 36.352 + (p.lat - 36.352) * (n + 1) * .6, lng: 127.379 + (p.lng - 127.379) * (n + 1) * .6}))]}))};
  if (layer === 'school') return {items: [at(2, 'school', '예시초등학교', {category: '초등학교'}), at(8, 'school', '예시중학교', {category: '중학교'}), at(13, 'apartment', '예시아파트', {households: 598})], notice: '아파트 세대수 · 2026년 9월 기준 (예시)'};
  if (layer === 'business') return {items: Array.from({length: 12}, (_, n) => at(n, n % 3 ? 'opened' : 'closed', (n % 3 ? '새로 연 ' : '문 닫은 ') + '예시점포 ' + n, {date: iso(n * 3 * day).slice(0, 10), category: '일반음식점'}))};
  if (layer === 'transit') return {items: [at(1, 'tram', '예시 정거장', {category: '대전 도시철도 2호선 · 예정 정거장'})], routes: [{kind: 'subway', points: ring}, {kind: 'tram', points: ring.map(p => ({lat: p.lat + .002, lng: p.lng}))}], openStreetMap: true};
  return {notice: '행정안전부 담배소매업 등록자료 (예시)', items: Array.from({length: 9}, (_, n) => at(n, 'tobacco', '예시 판매점 ' + n, {category: '담배소매업'}))};
}

const counts = {found: 412, newSourceAds: 23, newSourceAdsReported: true, created: 14, merged: 6, updated: 31, review: 4, presenceReported: true, deactivated: 9, adsReappeared: 2, duplicate: 5, unchanged: 352, addressDeferred: 3, failed: 1, requiredFieldExcluded: 2,
  diagnostics: [{stage: '주소 보류', sourceId: '2600004050', message: '정확한 지번 주소가 없습니다.'}]};

export function operations(action, q, masters) {
  const seoul = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), started = Date.parse(seoul + 'T05:00:00+09:00');
  if (action === 'operationsDashboard') return {ok: true, action, pendingReview: 3, activeMaster: masters.length, raw: masters.length + 214, transactionCheckCandidates: 2, candidateAdCount: 2, advertisementPolicyVersion: 3, manualCompleted: 5, completedOnlyTotal: 7, history: 148,
    lastCompaction: {at: seoul + ' 04:00', rawRemoved: 12, reviewRemoved: 2, rawRemaining: masters.length + 200}};
  if (action === 'transactionCandidates') return {ok: true, action, advertisementPolicyVersion: 3, count: 2, candidateAdCount: 2, candidates: masters.filter(item => item.tradeType === 'lease').slice(3, 5).map(item => ({propertyId: item.propertyId, title: item.name || '상가', address: item.address, room: item.room,
    floor: item.floor, type: item.type, tradeType: 'lease', sources: [item.source], sourceCount: 2, activeSourceCount: 1, candidateOriginalCount: 1, memo: item.memo, candidateOriginals: [{originalId: item.propertyId + '-OLD', source: item.source, providerSourceId: '2600000777',
      address: item.address, room: item.room, floor: item.floor, deposit: item.deposit, rent: item.rent, fee: item.fee, premium: item.premium, area: item.area, availabilityKind: 'census_missing', candidateEligible: true, link: 'http://127.0.0.1/__preview/original'}]}))};
  if (action === 'collectionStatus') return {ok: true, action, addressHoldsAvailable: true, sources: ['네이버', '당근', '공실박스'].map((source, n) => ({source, total: 900 - n * 200, active: 610 - n * 120, inactive: 290 - n * 80, lastStatus: n === 1 ? '수집 종료 · 부분결과 확인' : '완전수집 완료', lastAt: iso(5 * 3600000), lastScope: '서구 상가임대',
      failure: n === 1 ? '일부 광고의 주소를 확인하지 못했습니다.' : '', guidance: n === 1 ? '다음 예약 실행에서 다시 확인합니다.' : '', complete: n !== 1, completionIssues: [], lastResult: counts})),
    recent: ['네이버', '당근', '공실박스'].map((source, n) => ({sessionId: 's' + n, source, state: 'completed', status: n === 1 ? '수집 종료 · 부분결과 확인' : '완전수집 완료', scope: '서구 상가임대', complete: n !== 1, startedAt: iso(6 * 3600000), endedAt: iso(5 * 3600000), ...counts})),
    sessions: Array.from({length: 9}, (_, n) => n === 4 ? [] : ['네이버', '당근', '공실박스'].map((source, at) => ({sessionId: 'w' + n + at, source, tradeType: 'lease', scope: '서구 상가임대', startedAt: iso(n * day), finishedAt: iso(n * day), created: n ? (n * 7 + at * 3) % 23 : at ? 0 : counts.created}))).flat(), historyTruncated: false,
    daySummary: {date: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), policy: '선택한 날짜에 시작한 실행만 더합니다.', totals: counts, districtCoverage: [{source: '네이버', districts: ['서구', '유성구', '중구', '동구', '대덕구'].map((district, n) => ({district, state: n < 3 ? 'complete' : 'missing'}))}],
      items: ['네이버', '당근', '공실박스'].map(source => ({source, scope: '서구 상가임대', status: '완전수집 완료', ...counts}))},
    automation: {runs: [{startedAt: started, reportedAt: new Date(started + 3000000).toISOString(), finishedAt: started + 3100000, active: false, stale: false, reconciled: true, items: ['naver', 'daangn', 'gongsil'].map((source, n) => ({source, district: '서구', tradeType: 'lease', status: n === 1 ? 'deferred' : 'completed', serverConfirmed: true, counts}))}]},
    raw: {total: 1414, pending: 0, error: 1}, pendingReview: 3};
  if (action === 'collectorAddressHolds') return {ok: true, action, group: q.get('group'), tradeType: q.get('tradeType'), offset: 0, limit: 20, counts: {unlinked: 3, linked: 1}, rows: Array.from({length: q.get('group') === 'linked' ? 1 : 3}, (_, n) => ({sourceId: '40' + n + '7', tradeType: 'lease', firstAt: iso((9 + n) * day), lastAt: iso(day), occurrences: 2 + n}))};
  if (action === 'operationsQualityHolds') return {ok: true, action, description: '공개 보류 검수입니다. 주소 보류와는 별도입니다.', state: q.get('state') || 'open', limit: 50, offset: 0, total: {open: 2, resolved: 4, dismissed: 1, all: 7}[q.get('state') || 'open'], summary: {openBlocking: 1, openNonBlocking: 1, resolved: 4, dismissed: 1, total: 7},
    rows: masters.slice(8, 15).map((item, n) => ({listingId: item.propertyId, propertyId: item.propertyId, issueCode: 'gongsil_zero_rent_needs_review', reason: '공실박스 월세 0원 거래근거 부족', state: n < 2 ? 'open' : n < 6 ? 'resolved' : 'dismissed', blocksPublication: n === 0, title: item.name || '예시 매물', address: item.address, room: item.room, tradeType: 'lease', deposit: 3000, monthlyRent: 90, version: 2, updatedAt: iso(day),
      evidence: {monthlyRent: 0}, sources: [{source: '공실박스', active: true, tradeType: 'lease', deposit: 3000, monthlyRent: 90, sourceUrl: 'http://127.0.0.1/__preview/original'}], releaseSupported: n < 2, releaseNotice: '검수로 공개 보류만 해제합니다. 가격과 주소는 수정하지 않습니다.'})).filter(row => (q.get('state') || 'open') === 'all' || row.state === (q.get('state') || 'open'))};
  if (action === 'operationsRetentionStatus') return {ok: true, action, configured: true, running: false, policy: {rawDays: 90, sessionDays: 180, batchLimit: 500, mode: 'archive'}, nextRunAt: iso(-day / 2), lastUpdatedAt: iso(day / 2),
    lastReport: {ok: true, mode: 'archive', at: iso(day / 2), scanned: {raw: 500, sessions: 60}, eligible: {raw: 12, sessions: 0}, deleted: {raw: 12, sessions: 0}, excludedInLastScan: {raw: 488, sessions: 60}, archiveKey: 'collector-retention/2026-12-22/preview.json', archiveVerified: true, error: ''}, notice: '최근 검사 기준입니다.'};
  if (action === 'reviewWorkspace') {
    const groups = masters.filter(item => item.tradeType === 'lease').slice(10, 13).map((item, n) => ({groupKey: 'lease||' + item.address + '|' + item.room, address: item.address, room: item.room, tradeType: 'lease', saleCategory: '', risk: n ? '높음' : '낮음', score: n ? 55 : 95, recommendation: n ? '직접 비교' : '자동통합 가능', count: 1,
      items: [{reviewId: 'review-' + n, source: '당근', sourceId: '50' + n + '11', buildingName: item.name, address: item.address, room: item.room, type: '신규·변경', category: '상가', deposit: item.deposit, rent: item.rent + (n ? 20 : 0), fee: item.fee, premium: item.premium, area: item.area, memo: '예시 광고 설명', tradeType: 'lease', saleCategory: '',
        safeCandidateIds: n ? [] : [item.propertyId], autoDecision: n ? 'review' : 'merge', matchReason: n ? '월세가 달라 직접 확인이 필요합니다.' : '주소, 층, 면적, 금액이 같습니다.'}],
      candidates: [{id: item.propertyId, propertyId: item.propertyId, buildingName: item.name, title: item.name, address: item.address, room: item.room, type: item.type, deposit: item.deposit, rent: item.rent, fee: item.fee, premium: item.premium, area: item.area, memo: item.memo, source: item.source, mainSource: item.source, tradeType: 'lease', saleCategory: ''}]}));
    return {ok: true, action, total: 3, allPendingTotal: 3, groupCount: 3, loadedGroupCount: 3, groups, source: 'D1'};
  }
  if (action === 'propertyTimeline') return {ok: true, action, propertyId: q.get('propertyId'), items: [{action: 'updateProperty', at: iso(2 * day), source: 'preview@example.invalid', changes: [{field: 'monthly_rent', before: 90, after: 80}]}, {action: 'collectorCreated', at: iso(30 * day), source: '네이버', changes: []}]};
  if (action === 'listingHistory') return {ok: true, action, nextCursor: 0, items: masters.slice(0, 6).map((item, n) => ({id: 90 - n, propertyId: item.propertyId, title: item.name || '상가', address: item.address, room: item.room, currentStatus: n ? '확인' : '계약완료', changeAction: n % 2 ? 'updatePropertyMemo' : 'updateProperty', actorEmail: 'preview@example.invalid', createdAt: iso(n * day),
    restorable: true, changes: n % 2 ? [{field: 'operating_memo', before: '이전 메모', after: '새 메모'}] : [{field: n ? 'monthly_rent' : 'status', before: n ? 90 : '확인', after: n ? 80 : '계약완료'}]}))};
  if (action === 'listingHistoryRestorePreview') return {ok: true, action, historyId: Number(q.get('historyId')), title: '예시빌딩', address: masters[0].address, room: masters[0].room, propertyId: masters[0].propertyId, expectedVersion: 7, fields: [{field: 'status', current: '계약완료', target: '확인', changedSinceHistory: false}]};
  if (action === 'userManagement') return {ok: true, action, users: [['owner', '대표'], ['admin', '실장'], ['member', '직원'], ['viewer', '보기 전용']].map(([role, displayName], n) => ({email: role + '@example.invalid', displayName, role, active: n < 3, source: n ? 'D1' : 'ENV', createdAt: iso(90 * day), updatedAt: iso(n * day)})),
    localAccounts: [{username: 'example-staff', linkedEmail: 'member@example.invalid', displayName: '직원', role: 'member', active: true, failedAttempts: 0, lockedUntil: '', lastLoginAt: iso(day)}]};
  return null;
}

export function contacts(q, masters) {
  const word = String(q.get('query') || '').replace(/\s/g, '');
  return {ok: true, action: 'tellContacts', query: q.get('query'), contacts: masters.filter(item => item.landlordPhone && (item.address + item.name).replace(/\s/g, '').includes(word)).slice(0, 12).map((item, n) => ({id: 'c' + n, propertyId: item.propertyId, role: n % 3 ? '임대인' : '관리인', name: n % 2 ? '예시' : '', phone: item.landlordPhone,
    buildingName: item.name, address: item.address, room: item.room, contactSource: n % 2 ? '직접 메모' : '공실박스'}))};
}

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV+kAAAAASUVORK5CYII=', 'base64');
// Attachments stay in memory for this run only.
export function attachmentStore() {
  const files = [];
  const link = (item, more = '') => '/api/listing-attachments?' + new URLSearchParams({propertyId: item.propertyId, file: item.id, owner: '1'.repeat(64)}) + more;
  function add(propertyId, filename, mediaType, bytes, id = randomUUID()) {
    const item = {id, propertyId, filename, mediaType, byteSize: bytes.length, uploadedAt: iso(0), deletedAt: '', version: 1, bytes};
    item.url = link(item); item.downloadUrl = link(item, '&download=1'); files.push(item); return item;
  }
  const show = ({bytes: _bytes, ...item}) => item;
  add('PREVIEW-00002', '임대차 확인서.png', 'image/png', pixel); add('PREVIEW-00002', '현장 사진.png', 'image/png', pixel);
  return {
    get(q) {
      if (q.has('ids')) return {json: {ok: true, counts: Object.fromEntries(q.get('ids').split(',').map(id => [id, files.filter(file => file.propertyId === id && !file.deletedAt).length]))}};
      if (q.has('file')) { const file = files.find(entry => entry.id === q.get('file')); return file ? {file} : {status: 404, json: {ok: false}}; }
      return {json: {ok: true, propertyId: q.get('propertyId'), items: files.filter(file => file.propertyId === q.get('propertyId')).map(show), maxFileBytes: 20971520}};
    },
    upload(q, headers, bytes) {
      const known = files.find(file => file.id === headers['x-attachment-request']);
      const item = known || add(q.get('propertyId'), decodeURIComponent(headers['x-attachment-filename'] || '파일'), headers['x-attachment-type'] || 'image/png', bytes, headers['x-attachment-request']);
      return {ok: true, persisted: true, item: show(item)};
    },
    change(q, body) {
      const item = files.find(file => file.id === (body.id || body.fileId || q.get('file')));
      if (!item) return null;
      item.deletedAt = body.action === 'restore' || body.restore ? '' : iso(0); item.version++;
      return {ok: true, persisted: true, item: show(item)};
    }
  };
}
