import { parseXmlRows } from "./public-data-xml.js";
import { getElevatorCapacity } from "./elevator-capacity-api.js";

const API_BASE = "https://apis.data.go.kr/1613000/BldRgstHubService";
const CACHE_REVALIDATE_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_RETRY_MS = 15 * 60 * 1000;
const registerRefreshStates = new WeakMap();
const ENDPOINT_RETRY_MS = [500, 1500];
// The public service now and then never answers a request, while the same one
// sent again is answered at once.
const PAGE_AGAIN_MS = [1500, 4000];
const PARTS_KEEP_MS = 2 * 60 * 1000;
const registerParts = new WeakMap();
const ENDPOINTS = {
  title: ["getBrTitleInfo", "건축물 표제부"],
  recap: ["getBrRecapTitleInfo", "건축물 총괄표제부"],
  floor: ["getBrFlrOulnInfo", "층별개요"],
  exclusive: ["getBrExposInfo", "건축물 전유부"],
  exclusiveArea: ["getBrExposPubuseAreaInfo", "전유공용면적"],
  zone: ["getBrJijiguInfo", "지역지구구역"]
};

function clean(value) {
  return String(value == null ? "" : value).trim();
}

export function normalizeBuildingRegisterServiceKey(value) {
  const key = clean(value);
  if (!/%[0-9a-f]{2}/i.test(key)) return key;
  try {
    // data.go.kr shows an encoded and a decoded key. URLSearchParams encodes
    // again, so the encoded display value must be decoded exactly once.
    return decodeURIComponent(key);
  } catch (_) {
    return key;
  }
}

function number(value) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parcelFrom(query) {
  const parcel = {
    sigunguCd: clean(query.sigunguCd), bjdongCd: clean(query.bjdongCd),
    platGbCd: clean(query.platGbCd) === "1" ? "1" : "0",
    bun: clean(query.bun || "0000").padStart(4, "0"),
    ji: clean(query.ji || "0000").padStart(4, "0")
  };
  if (!/^\d{5}$/.test(parcel.sigunguCd) || !/^\d{5}$/.test(parcel.bjdongCd) ||
      !/^\d{4}$/.test(parcel.bun) || !/^\d{4}$/.test(parcel.ji)) {
    throw Object.assign(new Error("건축물대장 조회에 필요한 지번 코드가 올바르지 않습니다."), { statusCode: 400 });
  }
  return parcel;
}

function cacheKey(parcel) {
  return [parcel.sigunguCd, parcel.bjdongCd, parcel.platGbCd, parcel.bun, parcel.ji].join("_");
}

function parseJson(value, fallback = {}) {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(String(value || "")) || fallback;
  } catch (_) {
    return fallback;
  }
}

export function parseBuildingRegisterLotAddress(value) {
  const address = clean(value).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ");
  const matched = address.match(/(동구|중구|서구|유성구|대덕구)\s+([가-힣0-9]+(?:동|가|읍|면|리))\s+(산\s*)?(\d+)(?:-(\d+))?(?:번지)?(?=\s|$|,)/);
  if (!matched) return null;
  return {
    district: matched[1],
    neighborhood: matched[2],
    platGbCd: matched[3] ? "1" : "0",
    bun: matched[4].padStart(4, "0"),
    ji: (matched[5] || "0").padStart(4, "0"),
    address: matched[0].replace(/\s+/g, " ").trim()
  };
}

function parseBuildingRegisterLocality(value) {
  const address = clean(value).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ");
  const matched = address.match(/(동구|중구|서구|유성구|대덕구)\s+([가-힣0-9]+(?:동|가|읍|면|리))(?=\s|$|,)/);
  return matched ? { district: matched[1], neighborhood: matched[2] } : null;
}

function coordinateDistanceMeters(firstLat, firstLng, secondLat, secondLng) {
  const values = [firstLat, firstLng, secondLat, secondLng].map(Number);
  if (!values.every(Number.isFinite) || !values[0] || !values[1] || !values[2] || !values[3]) return null;
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLat = radians(values[2] - values[0]);
  const dLng = radians(values[3] - values[1]);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(values[0])) * Math.cos(radians(values[2])) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sourceAddressObservations(row) {
  const snapshot = parseJson(row?.list_snapshot_json);
  const raw = parseJson(row?.raw_json);
  const rawList = parseJson(raw?.list);
  return [
    { address: row?.listing_address, latitude: row?.listing_latitude, longitude: row?.listing_longitude },
    { address: snapshot?.address, latitude: snapshot?.latitude, longitude: snapshot?.longitude },
    { address: raw?.jibunAddress, latitude: raw?.latitude, longitude: raw?.longitude },
    { address: raw?.address, latitude: raw?.latitude, longitude: raw?.longitude },
    { address: raw?.publicAddress, latitude: raw?.latitude, longitude: raw?.longitude },
    { address: rawList?.address, latitude: raw?.latitude, longitude: raw?.longitude }
  ];
}

async function alternateParcelsForListing(env, propertyId, requestedParcel, requestedAddress) {
  if (!env.DB || !clean(propertyId)) return [];
  let rows;
  try {
    const result = await env.DB.prepare(`SELECT l.address AS listing_address,
      l.latitude AS listing_latitude, l.longitude AS listing_longitude,
      s.list_snapshot_json, s.raw_json
      FROM listings l
      LEFT JOIN listing_sources s ON s.listing_id=l.id AND s.active=1
      WHERE l.id=?1 OR (l.property_id=?1 AND l.property_id<>'')
      LIMIT 80`).bind(clean(propertyId)).all();
    rows = Array.isArray(result?.results) ? result.results : [];
  } catch (_) {
    return [];
  }
  const requestedExactParcel = parseBuildingRegisterLotAddress(requestedAddress);
  const requestedLocation = requestedExactParcel || parseBuildingRegisterLocality(requestedAddress) ||
    rows.flatMap(sourceAddressObservations).map((entry) => parseBuildingRegisterLotAddress(entry.address)).find(Boolean);
  if (!requestedLocation) return [];
  const requestedKey = cacheKey(requestedParcel);
  const master = rows.find((row) => Number(row?.listing_latitude) && Number(row?.listing_longitude)) || {};
  const candidates = [];
  const seen = new Set([requestedKey]);
  for (const row of rows) {
    for (const observation of sourceAddressObservations(row)) {
      const parsed = parseBuildingRegisterLotAddress(observation.address);
      if (!parsed || parsed.district !== requestedLocation.district ||
          parsed.neighborhood !== requestedLocation.neighborhood) continue;
      const distance = coordinateDistanceMeters(master.listing_latitude, master.listing_longitude,
        observation.latitude, observation.longitude);
      // When the displayed address already has an exact lot number, a different
      // source lot is accepted only if both sides prove the same physical point.
      // Dong-only listings often carry intentionally approximate coordinates,
      // so their active source's exact lot is safer than reverse-geocoding that
      // approximate point and is restricted by the same district/neighborhood.
      if (requestedExactParcel && (distance == null || distance > 120)) continue;
      const parcel = {
        sigunguCd: requestedParcel.sigunguCd,
        bjdongCd: requestedParcel.bjdongCd,
        platGbCd: parsed.platGbCd,
        bun: parsed.bun,
        ji: parsed.ji
      };
      const key = cacheKey(parcel);
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ parcel, address: parsed.address, sourceAddress: clean(observation.address) });
      if (candidates.length >= 4) return candidates;
    }
  }
  return candidates;
}

function xmlValue(xml, tag) {
  const matched = String(xml || "").match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return clean(matched?.[1]).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

async function requestPage(env, endpoint, label, parcel, pageNo, controller) {
  // This credential is exclusively for the Ministry of Land Building-HUB
  // APIs. The Korea Elevator Safety Agency credential is never used here.
  const key = normalizeBuildingRegisterServiceKey(env.DATA_GO_KR_SERVICE_KEY);
  if (!key) throw new Error("서버 공공데이터 인증키가 연결되지 않았습니다.");
  const url = new URL(`${API_BASE}/${endpoint}`);
  url.searchParams.set("serviceKey", key);
  Object.entries(parcel).forEach(([name, value]) => url.searchParams.set(name, value));
  url.searchParams.set("pageNo", String(pageNo));
  url.searchParams.set("numOfRows", "100");
  url.searchParams.set("_type", "xml");
  const timer = setTimeout(() => controller.abort(), 20_000);
  let response, xml;
  try {
    response = await fetch(url, { signal: controller.signal, cache: "no-store", headers: { Accept: "application/xml,text/xml" } });
    xml = await response.text();
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(`${label} 조회에 실패했습니다. HTTP ${response.status}`);
  const resultCode = xmlValue(xml, "resultCode");
  if (resultCode && !["00", "0", "NORMAL_SERVICE"].includes(resultCode)) {
    throw new Error(`${label} API 오류: ${xmlValue(xml, "resultMsg") || resultCode}`);
  }
  return { items: parseXmlRows(xml), totalCount: Number(xmlValue(xml, "totalCount")) || 0 };
}

// Asks again when no answer has come after a moment, twice at most, and takes the first
// good one. A request that is refused is left to the retries of the caller.
function fetchPage(env, endpoint, label, parcel, pageNo) {
  return new Promise((resolve, reject) => {
    const controllers = [];
    let running = 0;
    const again = [], done = () => again.forEach(clearTimeout);
    const send = () => {
      const controller = new AbortController();
      controllers.push(controller);
      running += 1;
      requestPage(env, endpoint, label, parcel, pageNo, controller).then((page) => {
        done();
        resolve(page);
        controllers.filter((one) => one !== controller).forEach((one) => one.abort());
      }, (error) => {
        running -= 1;
        if (running) return;
        done();
        reject(error);
      });
    };
    PAGE_AGAIN_MS.forEach((wait) => again.push(setTimeout(send, wait)));
    send();
  });
}

async function fetchEndpoint(env, key, parcel) {
  const [endpoint, label] = ENDPOINTS[key];
  const first = await fetchPage(env, endpoint, label, parcel, 1);
  const pageCount = Math.min(10, Math.max(1, Math.ceil((first.totalCount || first.items.length) / 100)));
  const settled = pageCount > 1
    ? await Promise.allSettled(Array.from({ length: pageCount - 1 }, (_, index) => fetchPage(env, endpoint, label, parcel, index + 2)))
    : [];
  const rest = settled.filter((entry) => entry.status === "fulfilled").map((entry) => entry.value);
  const pageErrors = settled.flatMap((entry, index) => entry.status === "rejected"
    ? [{ page: index + 2, message: clean(entry.reason?.message) || `${label} 추가 페이지 조회에 실패했습니다.` }]
    : []);
  const items = first.items.concat(...rest.map((page) => page.items));
  return {
    items,
    totalCount: first.totalCount || items.length,
    truncated: (first.totalCount || items.length) > items.length || pageErrors.length > 0,
    pageErrors
  };
}

function registerType(row) {
  return [clean(row?.regstrGbCdNm), clean(row?.regstrKindCdNm)].filter(Boolean).join(" · ");
}

function title(row) {
  return {
    managementKey: clean(row?.mgmBldrgstPk), lotAddress: clean(row?.platPlc), roadAddress: clean(row?.newPlatPlc),
    registerType: registerType(row), buildingName: clean(row?.bldNm), dongName: clean(row?.dongNm),
    mainAnnex: clean(row?.mainAtchGbCdNm), mainUse: clean(row?.mainPurpsCdNm), otherUse: clean(row?.etcPurps),
    structure: clean(row?.strctCdNm), otherStructure: clean(row?.etcStrct), roof: clean(row?.roofCdNm),
    otherRoof: clean(row?.etcRoof), groundFloors: number(row?.grndFlrCnt), undergroundFloors: number(row?.ugrndFlrCnt),
    height: number(row?.heit), householdCount: number(row?.hhldCnt), familyCount: number(row?.fmlyCnt),
    siteArea: number(row?.platArea), buildingArea: number(row?.archArea), totalArea: number(row?.totArea),
    floorArea: number(row?.vlRatEstmTotArea), buildingCoverageRatio: number(row?.bcRat), floorAreaRatio: number(row?.vlRat),
    passengerElevators: number(row?.rideUseElvtCnt), emergencyElevators: number(row?.emgenUseElvtCnt),
    indoorMechanicalParking: number(row?.indrMechUtcnt), outdoorMechanicalParking: number(row?.oudrMechUtcnt),
    indoorSelfParking: number(row?.indrAutoUtcnt), outdoorSelfParking: number(row?.oudrAutoUtcnt),
    permitDate: clean(row?.pmsDay), startDate: clean(row?.stcnsDay), approvalDate: clean(row?.useAprDay),
    createdDate: clean(row?.crtnDay), seismicDesign: clean(row?.rserthqkDsgnApplyYn),
    seismicAbility: clean(row?.rserthqkAblty), floors: [], zones: []
  };
}

function floor(row) {
  return {
    managementKey: clean(row?.mgmBldrgstPk), buildingName: clean(row?.bldNm), dongName: clean(row?.dongNm),
    floorType: clean(row?.flrGbCdNm), floorNo: number(row?.flrNo), floorName: clean(row?.flrNoNm),
    structure: clean(row?.strctCdNm), otherStructure: clean(row?.etcStrct),
    mainUse: clean(row?.mainPurpsCdNm), otherUse: clean(row?.etcPurps), area: number(row?.area), createdDate: clean(row?.crtnDay)
  };
}

function exclusive(row) {
  return {
    managementKey: clean(row?.mgmBldrgstPk), lotAddress: clean(row?.platPlc), roadAddress: clean(row?.newPlatPlc),
    registerType: registerType(row), buildingName: clean(row?.bldNm), dongName: clean(row?.dongNm),
    floorType: clean(row?.flrGbCdNm), floorNo: number(row?.flrNo), floorName: clean(row?.flrNoNm), roomName: clean(row?.hoNm),
    mainUse: clean(row?.mainPurpsCdNm), otherUse: clean(row?.etcPurps), structure: clean(row?.strctCdNm),
    otherStructure: clean(row?.etcStrct), area: number(row?.area), createdDate: clean(row?.crtnDay), areas: []
  };
}

function exclusiveArea(row) {
  return {
    ...exclusive(row), areaType: clean(row?.exposPubuseGbCdNm), mainAnnex: clean(row?.mainAtchGbCdNm)
  };
}

function zone(row) {
  return { managementKey: clean(row?.mgmBldrgstPk), type: clean(row?.jijiguGbCdNm), name: clean(row?.jijiguCdNm),
    representative: clean(row?.reprYn), detail: clean(row?.etcJijigu), createdDate: clean(row?.crtnDay) };
}

function normalizedName(value) {
  return clean(value).toLowerCase().replace(/[\s()[\]{}·.,_-]+/g, "");
}

function sameBuilding(building, row, count) {
  const buildingKey = clean(building?.managementKey);
  const rowKey = clean(row?.managementKey);
  if (buildingKey && rowKey && buildingKey === rowKey) return true;
  if (count === 1) return true;
  const names = [normalizedName(building?.buildingName), normalizedName(row?.buildingName)];
  const dongs = [normalizedName(building?.dongName).replace(/동$/, ""), normalizedName(row?.dongName).replace(/동$/, "")];
  return (!names[0] || !names[1] || names[0] === names[1] || names[0].includes(names[1]) || names[1].includes(names[0])) &&
    (!dongs[0] || !dongs[1] || dongs[0] === dongs[1]);
}

function roomKey(value) {
  const text = clean(value).toUpperCase().replace(/\s+/g, "").replace(/^제/, "").replace(/호$/, "");
  const basement = text.match(/^B0*(\d+[A-Z]?)$/);
  if (basement) return `B${basement[1]}`;
  const match = text.match(/0*(\d+[A-Z]?)/);
  return match ? match[1] : text;
}

function sameUnit(unit, area) {
  const rooms = [roomKey(unit?.roomName), roomKey(area?.roomName)];
  if (rooms[0] && rooms[1]) {
    return rooms[0] === rooms[1] && sameBuilding(unit, area, 2) &&
      clean(unit?.floorNo) === clean(area?.floorNo) && clean(unit?.floorType) === clean(area?.floorType);
  }
  const keys = [clean(unit?.managementKey), clean(area?.managementKey)];
  return Boolean(keys[0] && keys[0] === keys[1]);
}

function responseBase(parcel, propertyId) {
  return {
    ok: true, action: "buildingRegister", version: 11, propertyId: clean(propertyId), parcel,
    source: "국토교통부 건축HUB 건축물대장정보 서비스", sourceType: "official-open-api",
    sourcePage: "https://www.data.go.kr/data/15134735/openapi.do", updateCycle: "월간",
    queriedAt: new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date()),
    cached: false, fetchedAt: new Date().toISOString()
  };
}

async function readCache(env, key, mode) {
  if (!env.DB) return null;
  const row = await env.DB.prepare(`SELECT summary_json, details_json, checked_at, expires_at FROM building_cache
    WHERE cache_key=?1 AND (expires_at='' OR datetime(expires_at)>datetime('now'))`).bind(key).first();
  const value = mode === "summary" ? row?.summary_json : row?.details_json;
  let parsed;
  try { parsed = value ? JSON.parse(value) : null; } catch (_) { return null; }
  return parsed?.ok ? { ...parsed, cached: true, cacheCheckedAt: parsed.fetchedAt || row.checked_at || "" } : null;
}

async function writeCache(env, key, parcel, mode, result) {
  if (!env.DB) return;
  const summaryJson = mode === "summary" ? JSON.stringify(result) : "";
  const detailsJson = mode === "summary" ? "" : JSON.stringify(result);
  await env.DB.prepare(`INSERT INTO building_cache (cache_key, parcel_json, summary_json, details_json, checked_at, expires_at)
    VALUES (?1, ?2, ?3, ?4, ?5, datetime('now','+30 days'))
    ON CONFLICT(cache_key) DO UPDATE SET parcel_json=excluded.parcel_json,
      summary_json=CASE WHEN excluded.summary_json<>'' THEN excluded.summary_json ELSE building_cache.summary_json END,
      details_json=CASE WHEN excluded.details_json<>'' THEN excluded.details_json ELSE building_cache.details_json END,
      checked_at=excluded.checked_at, expires_at=excluded.expires_at`)
    .bind(key, JSON.stringify(parcel), summaryJson, detailsJson, new Date().toISOString()).run();
}

export function hasBuildingRegisterRecords(result) {
  if ((result?.buildings || []).length || (result?.recaps || []).length || (result?.units || []).length) return true;
  return Object.values(result?.recordCounts || {}).some((value) => Number(value || 0) > 0);
}

async function persistBuildingBadge(env, propertyId, result) {
  if (!propertyId || !env.DB) return { ok: true, persisted: false };
  if (!hasBuildingRegisterRecords(result)) {
    return { ok: true, persisted: false, available: false, reason: "no-register-records" };
  }
  const rows = [...(result.buildings || []), ...(result.recaps || [])];
  const building = rows[0] || {};
  const approval = clean(building.approvalDate);
  const year = approval.match(/^\d{4}/)?.[0] || "";
  // Public title/recap APIs can return more than one row for one parcel. The
  // old first-row-only rule could persist 0 even when another official row
  // clearly reported an elevator. A parcel badge uses the highest verified
  // total so it cannot silently lose an existing elevator.
  const elevators = rows.reduce((highest, row) => Math.max(highest,
    Number(row?.passengerElevators || 0) + Number(row?.emergencyElevators || 0)), 0);
  const elevatorCapacity = Number(result?.elevatorInfo?.maxCapacity || building?.elevatorMaxCapacity || 0);
  const roadAddress = clean(building?.roadAddress) || clean(rows.find((row) => clean(row?.roadAddress))?.roadAddress);
  const values = [year, elevators, elevatorCapacity, approval, roadAddress, new Date().toISOString(), clean(propertyId)];
  let update = await env.DB.prepare(`UPDATE listings SET building_year=?1, building_register_elevators=?2,
    building_elevators=MAX(?2, COALESCE(elevator_registry_count,0)),
    building_elevator_capacity=CASE WHEN ?3>0 THEN ?3 ELSE building_elevator_capacity END,
    building_approval_date=?4,
    road_address=CASE WHEN trim(COALESCE(road_address,''))='' AND ?5<>'' THEN ?5 ELSE road_address END,
    building_info_checked_at=?6,
    building_info_status='확인완료', updated_at=?6 WHERE id=?7`).bind(...values).run();
  if (Number(update?.meta?.changes || 0) === 0) {
    update = await env.DB.prepare(`UPDATE listings SET building_year=?1, building_register_elevators=?2,
      building_elevators=MAX(?2, COALESCE(elevator_registry_count,0)),
      building_elevator_capacity=CASE WHEN ?3>0 THEN ?3 ELSE building_elevator_capacity END,
      building_approval_date=?4,
      road_address=CASE WHEN trim(COALESCE(road_address,''))='' AND ?5<>'' THEN ?5 ELSE road_address END,
      building_info_checked_at=?6,
      building_info_status='확인완료', updated_at=?6 WHERE property_id=?7 AND property_id <> ''`).bind(...values).run();
  }
  return { ok: true, persisted: Number(update?.meta?.changes || 0) > 0, year, elevators,
    elevatorCapacity, approvalDate: approval, roadAddress };
}

async function getBuildingRegisterForParcel(env, query, parcel, mode) {
  const key = `building-register-v10-${cacheKey(parcel)}`;
  if (!/^(1|true|yes)$/i.test(clean(query.force))) {
    const cached = await readCache(env, key, mode);
    if (cached) {
      const checkedAt = Date.parse(cached.cacheCheckedAt || "");
      const stale = !Number.isFinite(checkedAt) || checkedAt > Date.now() || Date.now() - checkedAt >= CACHE_REVALIDATE_MS;
      if (/^(1|true|yes)$/i.test(clean(query.revalidate)) && stale) {
        // Reuse one request for concurrent viewers of the same parcel. Failed
        // public-API calls keep the last complete result and use a cooldown.
        const owner = env.DB || env;
        let states = registerRefreshStates.get(owner);
        if (!states) { states = new Map(); registerRefreshStates.set(owner, states); }
        const refreshKey = `${key}:${mode}`;
        let state = states.get(refreshKey);
        if (!state || (!state.pending && Date.now() >= state.retryAfter)) {
          if (states.size >= 250) {
            for (const [oldKey, oldState] of states) {
              if (!oldState.pending) { states.delete(oldKey); break; }
            }
          }
          state = { retryAfter: Date.now() + CACHE_RETRY_MS, pending: null };
          states.set(refreshKey, state);
          state.pending = getBuildingRegisterForParcel(env, { ...query, force: "1", propertyId: "" }, parcel, mode)
            .catch(() => null).finally(() => { state.pending = null; });
        }
        const refreshed = state.pending ? await state.pending : null;
        if (refreshed && !refreshed.incomplete && !(mode === "full" && refreshed.partial)) {
          const result = { ...refreshed, propertyId: clean(query.propertyId) };
          result.buildingInfoCache = await persistBuildingBadge(env, query.propertyId, result);
          return result;
        }
        cached.refreshDeferred = true;
      }
      cached.propertyId = clean(query.propertyId);
      if (mode !== "floors") cached.buildingInfoCache = await persistBuildingBadge(env, query.propertyId, cached);
      return cached;
    }
  }
  // "floors" is asked for beside "full" and only tells the storeys sooner: it
  // saves nothing, and what it leaves out is on its way.
  const requested = mode === "summary" ? ["title", "recap"] : mode === "floors" ? ["title", "recap", "floor"] : Object.keys(ENDPOINTS);
  // One busy endpoint must not cost the other five. What did arrive is kept for
  // a moment, and only the missing endpoints are asked again. When nothing at
  // all answers, the service is down and is not asked again here.
  const partsOwner = env.DB || env;
  let partsByParcel = registerParts.get(partsOwner);
  if (!partsByParcel) { partsByParcel = new Map(); registerParts.set(partsOwner, partsByParcel); }
  const saved = partsByParcel.get(key);
  const parts = saved && Date.now() - saved.at < PARTS_KEEP_MS ? saved.parts : new Map();
  const whole = (entry) => entry?.status === "fulfilled" && !entry.value.pageErrors?.length;
  const answers = new Map(requested.filter((name) => parts.has(name)).map((name) => [name, { status: "fulfilled", value: parts.get(name) }]));
  const ask = async () => {
    const missing = requested.filter((name) => !whole(answers.get(name)));
    const settledParts = await Promise.allSettled(missing.map((name) => fetchEndpoint(env, name, parcel)));
    settledParts.forEach((entry, index) => {
      if (entry.status === "fulfilled" || answers.get(missing[index])?.status !== "fulfilled") answers.set(missing[index], entry);
    });
  };
  await ask();
  for (const wait of ENDPOINT_RETRY_MS) {
    const entries = requested.map((name) => answers.get(name));
    if (entries.every(whole) || !entries.some(whole)) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    await ask();
  }
  const settled = requested.map((name) => answers.get(name));
  if (settled.every(whole)) partsByParcel.delete(key);
  else if (settled.some(whole)) {
    if (partsByParcel.size >= 50) partsByParcel.delete(partsByParcel.keys().next().value);
    requested.forEach((name) => { if (whole(answers.get(name))) parts.set(name, answers.get(name).value); });
    partsByParcel.set(key, { at: saved && parts === saved.parts ? saved.at : Date.now(), parts });
  }
  const map = {};
  const endpointErrors = [];
  settled.forEach((entry, index) => {
    const name = requested[index];
    const label = ENDPOINTS[name]?.[1] || name;
    if (entry.status === "fulfilled") {
      map[name] = entry.value;
      for (const pageError of entry.value.pageErrors || []) {
        endpointErrors.push({ endpoint: name, label, page: pageError.page, message: pageError.message });
      }
      return;
    }
    endpointErrors.push({
      endpoint: name,
      label,
      message: clean(entry.reason?.message) || `${label} 조회에 실패했습니다.`
    });
  });
  if (!Object.keys(map).length) {
    const firstFailure = settled.find((entry) => entry.status === "rejected");
    throw firstFailure?.reason || new Error("건축물대장 조회에 실패했습니다.");
  }
  let buildings = (map.title?.items || []).map(title);
  const recaps = (map.recap?.items || []).map(title);
  if (!buildings.length && recaps.length) buildings = recaps.slice();
  const base = responseBase(parcel, query.propertyId);
  if (mode === "summary") {
    const result = { ...base, partial: true, incomplete: endpointErrors.length > 0, detailsPending: true,
      endpointErrors, buildings, recaps, units: [],
      recordCounts: { buildings: map.title?.totalCount || 0, recapTitles: map.recap?.totalCount || 0,
        floors: 0, exclusiveUnits: 0, exclusiveAreas: 0, zones: 0 },
      truncated: Boolean(map.title?.truncated || map.recap?.truncated) };
    result.buildingInfoCache = await persistBuildingBadge(env, query.propertyId, result);
    if (!endpointErrors.length) await writeCache(env, key, parcel, mode, result);
    return result;
  }
  const floors = (map.floor?.items || []).map(floor);
  const zones = (map.zone?.items || []).map(zone);
  const areas = (map.exclusiveArea?.items || []).map(exclusiveArea);
  let units = (map.exclusive?.items || []).map(exclusive);
  if (!units.length && areas.length) {
    const seen = new Set();
    units = areas.filter((entry) => {
      const value = `${entry.managementKey}|${entry.buildingName}|${entry.dongName}|${entry.floorNo}|${roomKey(entry.roomName)}`;
      if (seen.has(value)) return false;
      seen.add(value);
      return true;
    }).map((entry) => ({ ...entry, areas: [] }));
  }
  units.forEach((unit) => { unit.areas = areas.filter((entry) => sameUnit(unit, entry)); });
  if (!buildings.length && (floors.length || zones.length)) buildings = [title({})];
  buildings.forEach((building) => {
    building.floors = floors.filter((entry) => sameBuilding(building, entry, buildings.length));
    building.zones = zones.filter((entry) => sameBuilding(building, entry, buildings.length));
  });
  const pending = mode === "floors" || endpointErrors.length > 0;
  const result = { ...base, partial: pending, incomplete: endpointErrors.length > 0,
    detailsPending: pending, endpointErrors, buildings, recaps, units,
    recordCounts: { buildings: map.title?.totalCount || buildings.length, recapTitles: map.recap?.totalCount || recaps.length,
      floors: map.floor?.totalCount || floors.length, exclusiveUnits: map.exclusive?.totalCount || units.length,
      exclusiveAreas: map.exclusiveArea?.totalCount || areas.length, zones: map.zone?.totalCount || zones.length },
    truncated: Object.values(map).some((entry) => entry.truncated) };
  if (mode === "floors") return result;
  result.buildingInfoCache = await persistBuildingBadge(env, query.propertyId, result);
  if (!endpointErrors.length) await writeCache(env, key, parcel, mode, result);
  return result;
}

export async function getBuildingRegister(env, query) {
  query = query || {};
  const parcel = parcelFrom(query);
  const asked = clean(query.mode).toLowerCase();
  const mode = ["summary", "floors"].includes(asked) ? asked : "full";
  const primary = await getBuildingRegisterForParcel(env, query, parcel, mode);
  if (hasBuildingRegisterRecords(primary) || !clean(query.propertyId)) return primary;

  const candidates = await alternateParcelsForListing(env, query.propertyId, parcel, query.address);
  let checked = 0;
  for (const candidate of candidates) {
    checked += 1;
    const summary = await getBuildingRegisterForParcel(env, query, candidate.parcel, "summary");
    if (!hasBuildingRegisterRecords(summary)) continue;
    const resolved = mode === "summary"
      ? summary
      : await getBuildingRegisterForParcel(env, query, candidate.parcel, mode);
    return {
      ...resolved,
      alternateParcelsChecked: checked,
      parcelFallback: {
        used: true,
        requestedParcel: parcel,
        requestedAddress: clean(query.address),
        resolvedParcel: candidate.parcel,
        resolvedAddress: candidate.address,
        sourceAddress: candidate.sourceAddress
      }
    };
  }
  return { ...primary, alternateParcelsChecked: checked };
}

async function listingElevatorContext(env, propertyId) {
  if (!env.DB || !propertyId) return null;
  return env.DB.prepare(`SELECT address, road_address, building_name, building_elevators
    FROM listings WHERE id=?1 OR (property_id=?1 AND property_id<>'')
    ORDER BY CASE WHEN id=?1 THEN 0 ELSE 1 END LIMIT 1`).bind(propertyId).first();
}

async function cachedBuildingLocation(env, parcel, buildingName) {
  const cached = await readCache(env, `building-register-v10-${cacheKey(parcel)}`, "summary");
  const rows = [...(cached?.buildings || []), ...(cached?.recaps || [])].filter((row) => clean(row?.roadAddress));
  if (!rows.length) return null;
  const targetName = normalizedName(buildingName);
  return rows.find((row) => {
    const candidateName = normalizedName(row?.buildingName);
    return targetName && candidateName &&
      (targetName === candidateName || targetName.includes(candidateName) || candidateName.includes(targetName));
  }) || rows[0];
}

export async function getElevatorCapacityForListing(env, query) {
  const parcel = parcelFrom(query || {});
  const propertyId = clean(query?.propertyId);
  const listing = await listingElevatorContext(env, propertyId);
  const buildingName = clean(query?.buildingName || listing?.building_name);
  let roadAddress = clean(query?.roadAddress || listing?.road_address);
  if (!roadAddress) {
    const cachedBuilding = await cachedBuildingLocation(env, parcel, buildingName);
    roadAddress = clean(cachedBuilding?.roadAddress);
  }
  const locationCacheKey = roadAddress
    ? roadAddress.replace(/\([^)]*\)/g, " ").replace(/\s+/g, "_").slice(0, 160)
    : normalizedName(buildingName).slice(0, 120);
  const result = await getElevatorCapacity(env, {
    address: clean(query?.address || listing?.address),
    roadAddress,
    buildingName,
    cacheKey: [cacheKey(parcel), locationCacheKey].filter(Boolean).join("-"),
    expectedCount: Math.max(Number(query?.elevators || 0), Number(listing?.building_elevators || 0)),
    force: /^(1|true|yes)$/i.test(clean(query?.force))
  });
  const capacity = Number(result?.maxCapacity || 0);
  const registryCount = Array.isArray(result?.elevators) ? result.elevators.length : 0;
  const registryStatus = result?.available === false ? "unavailable" : result?.matched ? "matched" : "no_match";
  let persisted = false;
  if (result?.available !== false && propertyId && env.DB) {
    const now = new Date().toISOString();
    let update = await env.DB.prepare(`UPDATE listings SET elevator_registry_count=?1,
      elevator_registry_checked_at=?2, elevator_registry_status=?3,
      building_elevators=MAX(COALESCE(building_register_elevators,building_elevators,0),?1),
      building_elevator_capacity=CASE WHEN ?1>0 THEN ?4 ELSE 0 END,
      building_info_status=CASE WHEN ?1>0 THEN '확인완료' ELSE building_info_status END,
      updated_at=?2 WHERE id=?5`).bind(registryCount, now, registryStatus, capacity, propertyId).run();
    if (Number(update?.meta?.changes || 0) === 0) {
      update = await env.DB.prepare(`UPDATE listings SET elevator_registry_count=?1,
        elevator_registry_checked_at=?2, elevator_registry_status=?3,
        building_elevators=MAX(COALESCE(building_register_elevators,building_elevators,0),?1),
        building_elevator_capacity=CASE WHEN ?1>0 THEN ?4 ELSE 0 END,
        building_info_status=CASE WHEN ?1>0 THEN '확인완료' ELSE building_info_status END,
        updated_at=?2 WHERE property_id=?5 AND property_id<>''`)
        .bind(registryCount, now, registryStatus, capacity, propertyId).run();
    }
    persisted = Number(update?.meta?.changes || 0) > 0;
  }
  return { ...result, action: "elevatorCapacity", propertyId, persisted };
}
