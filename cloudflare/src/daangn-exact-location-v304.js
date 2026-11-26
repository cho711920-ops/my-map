// Current authenticated article -> registry identity -> exact unit coordinate.
// The browser's provider credential is never sent to this worker or persisted.
export const DAANGN_LOCATION_PROOFS_V304 = Symbol("verified-daangn-locations-v304");
export const isExactDaangnRegistryMatchV305 = value => value === "exact_cor" || value === "exact_detail_optional";
const GRAPHQL = "https://realty.kr.karrotmarket.com/graphql";
const UNIT_HASH = "6665d65383cc4477a02d3011388bd65d38a60e664cb53a1a879b828cb3f1007d";
const BUILDING_HASH_V305 = "499d1477d083eab8a582e66c8c2ba787c19221b36f6d26d746a04e4956019de0";
const text = value => String(value ?? "").trim();
export const isDaangnLocationProofV305 = proof => isExactDaangnRegistryMatchV305(proof?.matchType) ||
  proof?.matchType === "part_dong" && proof.registryCoordinateValidatedV305 === true &&
  text(proof.registryBuildingIdV305) !== "" && proof.registryParcelAddressV305 === proof.address;
const sameNumber = (left, right) => text(left) === "" || text(right) === ""
  ? text(left) === text(right) : Number.isFinite(Number(left)) && Number(left) === Number(right);
const photoPaths = images => new Set((images || []).flatMap(image =>
  [typeof image === "string" ? image : image?.url, image?.watermark, image?.thumbnail]
    .filter(Boolean).map(value => {try {return new URL(value).pathname;} catch {return "";}}).filter(Boolean)));

export function verifiedBrowserRegistryIdV304(article, evidence) {
  if (!article || !evidence || !/^\d{14}$/.test(text(evidence.corRealtyId))) return "";
  if (!text(article.id) || text(article.id) !== text(evidence.providerId) ||
      !text(article.originalId) || text(article.originalId) !== text(evidence.articleId) ||
      !text(article.region?.id) || text(article.region.id) !== text(evidence.regionId) ||
      text(article.publicAddress) !== text(evidence.publicAddress)) return "";
  if (text(article.buildingApprovalDate) !== text(evidence.approvalDate) ||
      !sameNumber(article.topFloor, evidence.topFloor) || text(article.floor) !== text(evidence.floor) ||
      !sameNumber(article.area, evidence.area)) return "";
  const photos = photoPaths(article.images);
  if (!Array.isArray(evidence.photoPaths) || (photos.size
    ? !evidence.photoPaths.some(path => photos.has(path)) : evidence.photoPaths.length !== 0)) return "";
  return text(evidence.corRealtyId);
}

function validCoordinate(point) {
  const latitude = Number(point?.lat), longitude = Number(point?.lon);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && latitude > 32 && latitude < 40 &&
    longitude > 123 && longitude < 133 ? {latitude, longitude} : null;
}

export function exactUnitCoordinateV304(article, corRealtyId, result) {
  const unit = result?.unit;
  // An optional unit detail still identifies the same registered building.
  // Parcel resolution never infers a missing room or accepts nearby matches.
  if (!isExactDaangnRegistryMatchV305(result?.matchType) || text(unit?.corRealtyId) !== corRealtyId ||
      !text(unit?.originalId)) return null;
  // Some registry units have no building attached. Conflicting supplied facts
  // are rejected; missing facts never become an approximate-coordinate fallback.
  const building = unit?.building;
  if (text(article.buildingApprovalDate) && text(building?.buildingApprovalDate) &&
      text(building.buildingApprovalDate) !== text(article.buildingApprovalDate)) return null;
  if (Number(article.topFloor) > 0 && Number(building?.topFloor) > 0 &&
      Number(building.topFloor) !== Number(article.topFloor)) return null;
  return validCoordinate(unit.location);
}

export function exactParcelFromKakaoV304(article, document) {
  const address = document?.address;
  const region = article?.region;
  if (!address || text(address.region_1depth_name).replace(/광역시|특별시|특별자치시|도$/g, "") !==
      text(region?.name1).replace(/광역시|특별시|특별자치시|도$/g, "") ||
      text(address.region_2depth_name) !== text(region?.name2) ||
      text(address.region_3depth_name) !== text(region?.name3) ||
      !/^\d+$/.test(text(address.main_address_no)) ||
      text(address.sub_address_no) && !/^\d+$/.test(text(address.sub_address_no))) return "";
  return `${text(address.region_2depth_name)} ${text(address.region_3depth_name)} ${
    address.mountain_yn === "Y" ? "산 " : ""}${text(address.main_address_no)}${
    Number(address.sub_address_no) > 0 ? `-${text(address.sub_address_no)}` : ""}`;
}

function registeredUnitPointV305(corRealtyId, result) {
  const unit = result?.unit;
  if (!(isExactDaangnRegistryMatchV305(result?.matchType) || result?.matchType === "part_dong") ||
      text(unit?.corRealtyId) !== corRealtyId || !text(unit?.originalId) || !text(unit?.building?.id)) return null;
  return validCoordinate(unit.location);
}

function registeredParcelV305(article, corRealtyId, result, building, document) {
  const point = registeredUnitPointV305(corRealtyId, result), buildingPoint = validCoordinate(building?.coordinate);
  if (!point || building?.__typename !== "PropBuilding" ||
      text(building.id) !== text(result.unit.building.id) || !buildingPoint ||
      point.latitude !== buildingPoint.latitude || point.longitude !== buildingPoint.longitude) return "";
  // The linked registry building supplies the legal dong. Province and district
  // still have to agree with the source; its full parcel must equal Kakao's.
  const parcel = exactParcelFromKakaoV304({...article, region: {...article.region,
    name3: text(document?.address?.region_3depth_name)}}, document);
  const parts = text(building.jibunAddress).split(/\s+/);
  const province = value => text(value).replace(/광역시|특별시|특별자치시|도$/g, "");
  if (!parcel || province(parts.shift()) !== province(article.region?.name1) || parts.join(" ") !== parcel) return "";
  return parcel;
}

async function mapKey(env) {
  if (text(env.KAKAO_JAVASCRIPT_KEY)) return text(env.KAKAO_JAVASCRIPT_KEY);
  if (!env.ASSETS?.fetch) throw new Error("정확 좌표의 지번 조회 설정을 확인해 주세요.");
  const response = await env.ASSETS.fetch(new Request("https://js-map.com/"));
  const html = response.ok ? await response.text() : "";
  const key = html.match(/dapi\.kakao\.com\/v2\/maps\/sdk\.js\?appkey=([A-Za-z0-9]+)/)?.[1];
  if (!key) throw new Error("정확 좌표의 지번 조회 설정을 확인해 주세요.");
  return key;
}

export async function resolveDaangnLocationV304(env, article, evidence, fetcher = fetch) {
  const corRealtyId = verifiedBrowserRegistryIdV304(article, evidence);
  if (!corRealtyId) return null;
  const response = await fetcher(GRAPHQL, {
    method: "POST", headers: {"content-type": "application/json", origin: "https://realty.daangn.com",
      referer: "https://realty.daangn.com/", "x-realty-platform": "realty-web"},
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({variables: {input: {corAddress: {corRealtyId,
      address: text(article.publicAddress), kind: article.salesTypeV3?.type === "LAND" ? "LAND" : "BUILDING"}}},
    extensions: {persistedQuery: {version: 1, sha256Hash: UNIT_HASH}}})
  });
  if (!response.ok) throw new Error(`당근 건물 위치 조회 HTTP ${response.status}`);
  const payload = await response.json();
  if (payload.errors?.length) throw new Error("당근 건물 위치 조회 응답을 확인해 주세요.");
  const result = payload.data?.unitByAddress;
  const strictPoint = exactUnitCoordinateV304(article, corRealtyId, result);
  const point = strictPoint || registeredUnitPointV305(corRealtyId, result);
  if (!point) return null;
  const url = new URL("https://dapi.kakao.com/v2/local/geo/coord2address.json");
  url.searchParams.set("x", String(point.longitude));
  url.searchParams.set("y", String(point.latitude));
  const parcelResponse = await fetcher(url.href, {
    headers: {Authorization: `KakaoAK ${await mapKey(env)}`,
      KA: "sdk/4.4.19 os/javascript lang/ko-KR device/Win32 origin/https%3A%2F%2Fjs-map.com", Accept: "application/json"},
    signal: AbortSignal.timeout(10000)
  });
  if (!parcelResponse.ok) throw new Error(`정확 건물 지번 조회 HTTP ${parcelResponse.status}`);
  const parcel = await parcelResponse.json();
  let addresses = strictPoint ? [...new Set((parcel.documents || []).map(document => exactParcelFromKakaoV304(article, document)).filter(Boolean))] : [];
  let registeredProof = {};
  if (addresses.length !== 1 && registeredUnitPointV305(corRealtyId, result)) {
    const buildingResponse = await fetcher(GRAPHQL, {
      method: "POST", headers: {"content-type": "application/json", origin: "https://realty.daangn.com",
        referer: "https://realty.daangn.com/", "x-realty-platform": "realty-web"},
      signal: AbortSignal.timeout(10000), body: JSON.stringify({variables: {id: result.unit.building.id},
        extensions: {persistedQuery: {version: 1, sha256Hash: BUILDING_HASH_V305}}})
    });
    if (!buildingResponse.ok) throw new Error(`당근 등기건물 주소 조회 HTTP ${buildingResponse.status}`);
    const buildingPayload = await buildingResponse.json();
    if (buildingPayload.errors?.length) throw new Error("당근 등기건물 주소 조회 응답을 확인해 주세요.");
    addresses = [...new Set((parcel.documents || []).map(document =>
      registeredParcelV305(article, corRealtyId, result, buildingPayload.data?.node, document)).filter(Boolean))];
    if (addresses.length === 1) registeredProof = {registryBuildingIdV305: text(result.unit.building.id),
      registryParcelAddressV305: addresses[0], registryCoordinateValidatedV305: true};
  }
  if (addresses.length !== 1) return null;
  return {version: 304, articleId: text(article.originalId), providerId: text(article.id), corRealtyId,
    unitId: text(result.unit.originalId), matchType: result.matchType, address: addresses[0], ...point,
    ...registeredProof, resolvedAt: new Date().toISOString()};
}
