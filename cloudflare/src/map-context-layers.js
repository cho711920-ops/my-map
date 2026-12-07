import proj4 from 'proj4';

const portalDownload = 'https://www.data.go.kr/download/';
const localLicenses = 'https://apis.data.go.kr/1741000/';
const schoolMap = 'https://smart.schoolkeepa.or.kr';
const daejeonAddress = /^대전(?:광역시)?\s/;
const daejeonDistrict = /^대전(?:광역시)?\s+(동구|중구|서구|유성구|대덕구)\s/;
const daejeonLicensingAuthorities = new Set(['3640000', '3650000', '3660000', '3670000', '3680000']);
const purpose = '최근 90일 · 일반음식점';
const cacheSeconds = 21600;
const restaurantSnapshotKey = 'api-cache/map-context/daejeon-restaurants-v1.json';
const tobaccoSnapshotKey = 'api-cache/map-context/daejeon-tobacco-retailers-v1.json';
const licenseRefreshMs = 6 * 60 * 60 * 1000;
const licenseMaxAgeMs = 30 * 60 * 60 * 1000;
const refreshes = new Map();
const protectionRefreshes = new Map();
let schoolCatalog;
const coordinateSystem = '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +towgs84=-146.43,507.89,681.46,0,0,0,0 +units=m +no_defs';

function clean(value) {
  return String(value ?? '').trim();
}

function validPosition(lat, lng) {
  return lat >= 36.13 && lat <= 36.55 && lng >= 127.15 && lng <= 127.57;
}

function kstDate(instant) {
  return new Date(instant + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function rowDate(value) {
  const digits = clean(value).replaceAll('-', '').slice(0, 8);
  if (!/^\d{8}$/.test(digits)) return '';
  const date = digits.slice(0, 4) + '-' + digits.slice(4, 6) + '-' + digits.slice(6, 8);
  const parsed = Date.parse(date);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date ? date : '';
}

export function normalizeLicensedPlaces(rows, kind, minDate, today) {
  const items = new Map();
  for (const row of rows) {
    const name = clean(row.BPLC_NM);
    const address = [row.ROAD_NM_ADDR, row.LOTNO_ADDR].map(clean).find(value => daejeonAddress.test(value));
    const authority = clean(row.OPN_ATMY_GRP_CD);
    const active = clean(row.SALS_STTS_CD) === '01' && /영업|정상/.test(clean(row.SALS_STTS_NM));
    const date = rowDate(kind === 'closed' ? row.CLSBIZ_YMD : row.LCPMT_YMD);
    const x = Number(row.CRD_INFO_X);
    const y = Number(row.CRD_INFO_Y);
    if (!name || !address || !clean(row.MNG_NO) || !Number.isFinite(x) || !Number.isFinite(y)
      || !clean(row.CRD_INFO_X) || !clean(row.CRD_INFO_Y)) continue;
    if (kind === 'tobacco' && !daejeonLicensingAuthorities.has(authority)) continue;
    if (kind === 'closed' ? !/폐업/.test(clean(row.SALS_STTS_NM)) : !active) continue;
    if (kind !== 'tobacco' && (!date || date < minDate || date > today)) continue;
    const [lng, lat] = proj4(coordinateSystem, 'EPSG:4326', [x, y]);
    if (!validPosition(lat, lng)) continue;
    const id = kind + ':' + authority + ':' + clean(row.MNG_NO);
    items.set(id, {
      id, kind, name, address, lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)),
      category: kind === 'tobacco' ? '담배소매업'
        : ['일반음식점', clean(row.SNTTN_BZSTAT_NM)].filter(Boolean).join(' · '),
      ...(kind === 'tobacco' ? {} : {date})
    });
  }
  return [...items.values()];
}

class MapSourceError extends Error {
  constructor(reason, status) {
    super(reason);
    this.status = status;
  }
}

async function getJson(url, options) {
  const response = await fetch(url, {signal: AbortSignal.timeout(9500), headers: {accept: 'application/json'}, ...options});
  if (!response.ok) {
    if (response.status === 403 && url.startsWith(localLicenses)) {
      const body = await response.text().catch(() => '');
      if (/<returnReasonCode>\s*30\s*<\/returnReasonCode>|SERVICE_KEY_IS_NOT_REGISTERED_ERROR/.test(body)) {
        throw new MapSourceError('license_not_registered', 403);
      }
    }
    throw new MapSourceError('upstream_http', response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new MapSourceError('upstream_format', response.status);
  }
}

async function getLicensePage(url) {
  const read = () => getJson(url, {signal: AbortSignal.timeout(25000)});
  try {
    return await read();
  } catch (error) {
    const canRetry = ['TimeoutError', 'TypeError'].includes(error?.name)
      || (error instanceof MapSourceError && (error.status === 429 || error.status >= 500));
    if (!canRetry) throw error;
    return read();
  }
}

async function pages(first, readPage, batchSize = 4) {
  const rows = [...first.rows];
  for (let offset = 2; offset <= first.pageCount; offset += batchSize) {
    const pageNumbers = Array.from({length: Math.min(batchSize, first.pageCount - offset + 1)}, (_, i) => offset + i);
    const results = await Promise.all(pageNumbers.map(readPage));
    for (const value of results) rows.push(...value.rows);
  }
  if (rows.length !== first.count) throw new Error('Incomplete public map data');
  return rows;
}

async function readPortal(id) {
  const meta = await getJson(portalDownload + 'columList.json?' + new URLSearchParams({pk: id, ext: 'JSON'}));
  const count = Number(meta.totalCount);
  const size = 5000;
  if (!count || count > 20000 || !meta.tableVO?.svcTableNm || !meta.tableVO?.colNmList?.length) {
    throw new Error('Unexpected public map dataset');
  }
  const params = new URLSearchParams({publicDataPk: id, totalCount: String(count),
    svcTableNm: meta.tableVO.svcTableNm, perPage: String(size)});
  for (const column of meta.tableVO.colNmList) params.append('colNmList', column);
  const pageCount = Math.ceil(count / size);
  async function readPage(page) {
    params.set('page', String(page));
    const rows = await getJson(portalDownload + 'standard.json?' + params);
    if (!Array.isArray(rows) || rows.length !== Math.min(size, count - (page - 1) * size)) {
      throw new Error('Incomplete public map page');
    }
    return {pageCount, count, rows};
  }
  return pages(await readPage(1), readPage);
}

function normalizeSchools(rows) {
  return rows.flatMap(row => {
    const lat = Number(row.LATITUDE), lng = Number(row.LONGITUDE);
    const address = [row.RDNMADR, row.LNMADR].map(clean).find(value => daejeonAddress.test(value));
    if (!address || !validPosition(lat, lng) || clean(row.OPER_STTUS) !== '운영' || !clean(row.SCHOOL_ID)
      || !clean(row.SCHOOL_NM)) return [];
    return [{id: clean(row.SCHOOL_ID), kind: 'school', name: clean(row.SCHOOL_NM),
      category: clean(row.SCHOOL_SE), address, lat, lng}];
  });
}

function readSchools() {
  if (!schoolCatalog || schoolCatalog.expires <= Date.now()) {
    const entry = {expires: Date.now() + cacheSeconds * 1000, promise: null};
    entry.promise = readPortal('15021148').then(rows => {
      const schools = normalizeSchools(rows);
      if (schools.length < 250) throw new Error('Incomplete Daejeon school dataset');
      return schools;
    }).catch(error => {
      if (schoolCatalog === entry) schoolCatalog = undefined;
      throw error;
    });
    schoolCatalog = entry;
  }
  return schoolCatalog.promise;
}

function schoolMatches(school, row) {
  if (clean(row.schlNm) !== school.name || !/^DJ[A-Z0-9]{9,16}$/.test(clean(row.schlId))
    || !/^CM0004\d{4}$/.test(clean(row.scclSeCd))) return false;
  const addresses = [clean(row.jibun), clean(row.rn)];
  if (addresses.includes(school.address)) return true;
  const district = school.address.match(daejeonDistrict)?.[1];
  if (!district || !addresses.some(address => address.match(daejeonDistrict)?.[1] === district)
    || !Number.isFinite(row.addrXcrd) || !Number.isFinite(row.addrYcrd)) return false;
  const [lng, lat] = proj4('EPSG:3857', 'EPSG:4326', [row.addrXcrd, row.addrYcrd]);
  return validPosition(lat, lng) && Math.hypot((lat - school.lat) * 111200, (lng - school.lng) * 89600) <= 100;
}

function geoJsonPolygons(payload, officialSchool, kind) {
  if (payload.type !== 'FeatureCollection' || !Array.isArray(payload.features)) {
    throw new Error('Invalid official protection zones');
  }
  return payload.features.flatMap(feature => {
    if (feature.properties?.schl_id !== officialSchool.schlId) {
      throw new Error('Unexpected school protection zone');
    }
    const {type, coordinates} = feature.geometry || {};
    const polygons = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : [];
    return polygons.flatMap(polygon => {
      if (!Array.isArray(polygon) || !polygon.length) return [];
      const rings = polygon.map(ring => ring.map(([lng, lat]) => ({lng, lat})));
      if (rings.some(ring => ring.length < 4 || ring.some(point => !validPosition(point.lat, point.lng)))) {
        throw new Error('Invalid official protection geometry');
      }
      return [{kind, rings}];
    });
  });
}

async function readSchoolZones(schoolId) {
  const school = (await readSchools()).find(item => item.id === schoolId);
  if (!school) return [];
  const lookup = await getJson(schoolMap + '/eg/function/ms/is/relativeIntgSchlList.ajax', {
    method: 'POST', body: new URLSearchParams({keyword: school.name, pageIndex: '1', offset: '0', pageSize: '30'})
  });
  const matches = lookup.result?.filter(row => schoolMatches(school, row));
  if (!matches || matches.length !== 1) return [];
  return readOfficialZones(matches[0].schlId, matches[0].scclSeCd.slice(-2));
}

async function readOfficialZones(officialId, suffix) {
  if (!/^DJ[A-Z0-9]{9,16}$/.test(officialId) || !/^0[2-4]$/.test(suffix)) return [];
  const layers = [['absolute', 'never'], ['relative', 'faceo']];
  const results = await Promise.all(layers.map(async ([kind, layer]) => {
    const params = new URLSearchParams({service: 'WFS', version: '1.1.0', request: 'GetFeature',
      typename: 'keepa:vt_' + layer + '_prtca_mg_' + suffix + '_vw', outputFormat: 'application/json',
      srsName: 'EPSG:4326', CQL_FILTER: "schl_id='" + officialId + "'"});
    return geoJsonPolygons(await getJson(schoolMap + '/geoserver/keepa/wfs?' + params), {schlId: officialId}, kind);
  }));
  return results.flat();
}

function normalizeSubway(rows) {
  return rows.flatMap(row => {
    const lat = Number(row.LATITUDE), lng = Number(row.LONGITUDE);
    if (clean(row.ROUTE_NO) !== 'S3001' || !validPosition(lat, lng) || !clean(row.STATN_NM)) return [];
    return [{id: 'subway:' + clean(row.STATN_NO), kind: 'subway', name: clean(row.STATN_NM),
      category: '대전 도시철도 1호선', address: clean(row.RDNMADR), lat, lng}];
  });
}

async function readLicenses(env, kind) {
  const mapLicenseKey = clean(env.MAP_CONTEXT_RESTAURANT_SERVICE_KEY);
  const serviceKey = mapLicenseKey || clean(env.DATA_GO_KR_SERVICE_KEY);
  if (!serviceKey) throw new MapSourceError('missing_license_key');
  const key = serviceKey.includes('%') ? decodeURIComponent(serviceKey) : serviceKey;
  const end = Date.now();
  const today = kstDate(end);
  const start = kstDate(end - 89 * 24 * 60 * 60 * 1000);
  const dataset = kind === 'tobacco' ? 'tobacco_retailers' : 'general_restaurants';
  const filter = new URLSearchParams({serviceKey: key, numOfRows: '100', returnType: 'json',
    'cond[ROAD_NM_ADDR::LIKE]': '대전광역시'});
  if (kind === 'closed') {
    filter.set('cond[SALS_STTS_CD::EQ]', '03');
    filter.set('cond[DAT_UPDT_PNT::GTE]', start.replaceAll('-', '') + '000000');
  } else {
    filter.set('cond[SALS_STTS_CD::EQ]', '01');
    if (kind === 'opened') filter.set('cond[LCPMT_YMD::GTE]', start.replaceAll('-', ''));
  }
  async function readPage(page) {
    const query = new URLSearchParams(filter);
    query.set('pageNo', String(page));
    const url = localLicenses + dataset + '/info?' + query;
    const payload = await (mapLicenseKey ? getLicensePage(url) : getJson(url));
    const result = payload.response;
    const body = result?.body;
    const resultCode = clean(result?.header?.resultCode);
    if (!['00', '0'].includes(resultCode)) {
      throw new MapSourceError('license_result', /^\d{1,3}$/.test(resultCode) ? Number(resultCode) : undefined);
    }
    const count = Number(body?.totalCount);
    if (!Number.isInteger(count) || count < 0 || count > 10000) throw new MapSourceError('invalid_license_count');
    let rows = Array.isArray(body.items) ? body.items : body.items?.item || [];
    if (!Array.isArray(rows) && typeof rows === 'object') rows = [rows];
    if (!Array.isArray(rows) || rows.length !== Math.min(100, Math.max(0, count - (page - 1) * 100))) {
      throw new MapSourceError('incomplete_license_page');
    }
    return {count, pageCount: Math.ceil(count / 100), rows};
  }
  return normalizeLicensedPlaces(await pages(await readPage(1), readPage, mapLicenseKey ? 2 : 4), kind, start, today);
}

async function readRestaurantActivity(env) {
  const [opened, closed] = await Promise.all([readLicenses(env, 'opened'), readLicenses(env, 'closed')]);
  return {items: [...opened, ...closed], notice: purpose, retrievedAt: new Date().toISOString()};
}

async function readTobaccoRetailers(env) {
  const items = await readLicenses(env, 'tobacco');
  if (!items.length) throw new MapSourceError('empty_tobacco_snapshot');
  return {items,
    notice: '행정안전부 담배소매업 등록자료', retrievedAt: new Date().toISOString()};
}

async function refreshLicenseSnapshot(env, key, read) {
  if (!env.MEDIA || !clean(env.MAP_CONTEXT_RESTAURANT_SERVICE_KEY)) return;
  const previous = await env.MEDIA.head(key);
  if (previous && Date.now() - previous.uploaded.getTime() < licenseRefreshMs) return;
  const snapshot = await read(env);
  await env.MEDIA.put(key, JSON.stringify(snapshot), {
    httpMetadata: {contentType: 'application/json; charset=utf-8'},
    onlyIf: previous ? {etagMatches: previous.etag} : {etagDoesNotMatch: '*'}
  });
}

export function refreshRestaurantActivity(env) {
  return refreshLicenseSnapshot(env, restaurantSnapshotKey, readRestaurantActivity);
}

export function refreshTobaccoRetailers(env) {
  return refreshLicenseSnapshot(env, tobaccoSnapshotKey, readTobaccoRetailers);
}

async function readLicenseSnapshot(env, key, unavailableReason) {
  const object = await env.MEDIA.get(key);
  const snapshot = object && await object.json();
  const now = Date.now();
  const age = now - Date.parse(snapshot?.retrievedAt);
  if (!(age >= 0 && age < licenseMaxAgeMs) || !Array.isArray(snapshot.items)) {
    throw new MapSourceError(unavailableReason);
  }
  return snapshot;
}

async function readRestaurantSnapshot(env) {
  const snapshot = await readLicenseSnapshot(env, restaurantSnapshotKey, 'restaurant_snapshot_unavailable');
  const now = Date.now();
  const start = kstDate(now - 89 * 24 * 60 * 60 * 1000);
  const today = kstDate(now);
  return {...snapshot, items: snapshot.items.filter(row => row.date >= start && row.date <= today)};
}

async function asset(request, env, name) {
  if (!env.ASSETS) return null;
  const response = await env.ASSETS.fetch(new Request(new URL('/data/' + name, request.url)));
  if (response.status === 404) return null;
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
    throw new Error('Map geometry asset unavailable');
  }
  return response.json();
}

async function protectionSnapshot(request, env, schoolId) {
  if (!env.ASSETS) return null;
  const url = new URL('/data/school-protection-v1/' + schoolId + '.json.gz', request.url);
  const response = await env.ASSETS.fetch(new Request(url));
  if (response.status === 404) return null;
  if (!response.ok || !response.body) throw new MapSourceError('protection_snapshot_unavailable', response.status);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}

async function loadSchoolProtection(request, env, schoolId) {
  const snapshot = await protectionSnapshot(request, env, schoolId);
  if (!snapshot?.polygons?.length) return {value: {polygons: await readSchoolZones(schoolId)}};
  return {
    value: {polygons: snapshot.polygons, sourceDate: snapshot.sourceDate},
    refresh: () => readOfficialZones(snapshot.officialId, snapshot.officialType)
  };
}

function mapDataResponse(value, maxAge = cacheSeconds) {
  return Response.json({retrievedAt: new Date().toISOString(), ...value},
    {headers: {'cache-control': 'public, max-age=' + maxAge}});
}

function schoolProtectionClientResponse(response) {
  // A short browser TTL lets a subsequent visit pick up the refreshed edge data.
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'private, max-age=60');
  return new Response(response.body, {status: response.status, headers});
}

function storeSchoolProtection(cache, key, snapshotResponse, refresh) {
  if (protectionRefreshes.has(key)) return protectionRefreshes.get(key);
  const update = (async () => {
    // Finish the snapshot write before publishing newer official geometry.
    await cache.put(key, snapshotResponse).catch(() => {});
    const polygons = await refresh();
    if (polygons.length) await cache.put(key, mapDataResponse({polygons}));
  })().catch(() => {}).finally(() => protectionRefreshes.delete(key));
  protectionRefreshes.set(key, update);
  return update;
}

async function loadMapData(request, env, layer) {
  if (layer === 'school') {
    const [schools, apartments] = await Promise.all([
      readSchools(), asset(request, env, 'daejeon-apartment-households-v1.json')
    ]);
    return {items: [...schools, ...(apartments?.items || [])],
      notice: apartments?.items?.length ? '아파트 세대수 · ' + apartments.referencePeriod + ' 기준' : '아파트 세대수 자료를 불러오지 못했습니다.'};
  }
  if (layer === 'transit') {
    const geometry = await asset(request, env, 'daejeon-rail-alignment-v1.json');
    const subway = geometry?.subwayStations?.length >= 22
      ? geometry.subwayStations : normalizeSubway(await readPortal('15013205'));
    if (subway.length < 22) throw new Error('Incomplete Daejeon subway dataset');
    const stations = geometry?.tramStations || [];
    const routes = geometry?.routes || [];
    const legend = routes.length ? '파랑 지하철 · 보라 트램 예정 노선' : '지하철 역사 표시 · 노선 좌표 확인 중';
    return {items: [...subway, ...stations], routes,
      notice: stations.length ? legend : legend + ' · 트램 정거장 좌표 확인 중',
      openStreetMap: geometry?.attributionUrl === 'https://www.openstreetmap.org/copyright'};
  }
  if (layer === 'tobacco') {
    if (env.MEDIA && clean(env.MAP_CONTEXT_RESTAURANT_SERVICE_KEY)) {
      return readLicenseSnapshot(env, tobaccoSnapshotKey, 'tobacco_snapshot_unavailable');
    }
    return readTobaccoRetailers(env);
  }
  if (env.MEDIA && clean(env.MAP_CONTEXT_RESTAURANT_SERVICE_KEY)) return readRestaurantSnapshot(env);
  return readRestaurantActivity(env);
}

export async function handleMapContext(request, env, context) {
  if (request.method !== 'GET') return new Response(null, {status: 405, headers: {allow: 'GET'}});
  const url = new URL(request.url);
  const layer = url.searchParams.get('layer');
  const school = url.searchParams.get('school');
  if (!['school', 'school-zones', 'transit', 'tobacco', 'business'].includes(layer)
    || (layer === 'school-zones' ? !/^[A-Z]\d{9}$/.test(school || '') : school !== null)) {
    return Response.json({error: 'invalid_layer'}, {status: 400});
  }
  const schoolProtection = layer === 'school-zones';
  const cacheVersion = ['school', 'school-zones', 'transit', 'tobacco'].includes(layer) ? 'v2' : 'v1';
  const cacheKey = new URL('/map-context-cache/' + cacheVersion + '/' + layer + (school ? '/' + school : ''), url.origin).href;
  try {
    const cache = globalThis.caches?.default;
    const cached = await cache?.match(cacheKey).catch(() => undefined);
    if (cached) return schoolProtection ? schoolProtectionClientResponse(cached) : cached;
    let pending = refreshes.get(cacheKey);
    if (!pending) {
      pending = (schoolProtection ? loadSchoolProtection(request, env, school)
        : loadMapData(request, env, layer).then(value => ({value})))
        .finally(() => refreshes.delete(cacheKey));
      refreshes.set(cacheKey, pending);
    }
    const {value, refresh} = await pending;
    const maxAge = layer === 'business' || layer === 'tobacco'
      ? Math.max(0, Math.min(300, Math.floor((Date.parse(value.retrievedAt) + licenseMaxAgeMs - Date.now()) / 1000)))
      : cacheSeconds;
    const response = mapDataResponse(value, maxAge);
    if (cache && context) {
      const cachedResponse = response.clone();
      context.waitUntil(refresh ? storeSchoolProtection(cache, cacheKey, cachedResponse, refresh)
        : cache.put(cacheKey, cachedResponse).catch(() => {}));
    }
    return schoolProtection ? schoolProtectionClientResponse(response) : response;
  } catch (error) {
    const reason = error instanceof MapSourceError ? error.message : 'request_failed';
    const sourceStatus = error instanceof MapSourceError ? error.status : undefined;
    console.warn('Map context source unavailable', {layer, reason, sourceStatus});
    return Response.json({error: 'map_data_unavailable', reason, sourceStatus},
      {status: 503, headers: {'cache-control': 'no-store'}});
  }
}
