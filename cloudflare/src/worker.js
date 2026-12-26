import {
  authenticateLocalAccount,
  clearSessionCookieHeader,
  createSessionToken,
  requireRole,
  requireSameOrigin,
  requireSession,
  sessionCookieHeader,
  verifyGoogleCredential
} from "./security.js";
import { getBuildingRegister, getElevatorCapacityForListing } from "./building-register-api.js";
import { getSaleTransactions } from "./sale-transactions.js";
import { getSaleParcelFacts } from "./sale-parcel-facts.js";
import { getLandPriceHistory } from "./land-price-history.js";
import { handleMapContext, refreshRestaurantActivity, refreshTobaccoRetailers } from "./map-context-layers.js";
import { runScheduledElevatorEnrichment } from "./elevator-enrichment.js";
import { runScheduledCollectorRetention } from "./collector-retention.js";
import { unifiedCacheStream } from "./unified-cache-stream.js";
import { sheetCacheStream } from "./sheet-cache-stream.js";
import { buildSheetSnapshot, buildUnifiedSnapshot } from "./bounded-snapshot-build.js";
import { snapshotTransfer } from "./snapshot-transfer.js";
import { snapshotFreshV148 } from "./snapshot-freshness-v148.js";
import { assetsWithSessionV149, sessionNavigationV149 } from "./navigation-session-v149.js";
import {queryBridgeV152,queryEnabledV152,queryUiEnabledV152,warmQueryViewsV152} from "./query-bridge-v152.js";
import { validCollectorRefreshV142 } from "./collector-refresh-v142.js";
import { listingReadEnv } from "./listing-read-retry.js";
import {publicReleaseObservationV241} from "./public-release-observation-v241.js";
import { handlePersonalListingCover } from "./personal-listing-cover.js";
import { handleListingAttachmentsV181 } from "./listing-attachments-v181.js";
import { handleOperationsQualityGet, handleOperationsQualityPost } from "./operations-quality-api.js";
import {
  handleCollectorAdminGet,
  handleCollectorAdminPost,
  handleCollectorApi,
  runCollectorMaintenance,
  runScheduledReviewRepair
} from "./collector-api.js";
import {
  adjustOperationsDashboard,
  buildD1SheetCsv,
  handleD1GetAction,
  handleD1PostAction,
  refreshOperationsDashboard
} from "./d1-api.js";

const QUEUE_CLIENT_VERSION = "1.0.8";
const UPSTREAM_TIMEOUT_MS = 20_000;
const MAX_SESSION_BODY_BYTES = 32 * 1024;
const MAX_DATA_BODY_BYTES = 2 * 1024 * 1024;
const MAX_EXPECTED_ACCOUNT_EMAIL_LENGTH = 320;
const MAX_IMAGE_BODY_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_REDIRECTS = 4;
const CANONICAL_HOST = "js-map.com";
const LEGACY_HOST = "www.js-map.com";
// New namespace fences a still-running pre-v133 writer using the old shared
// build lane. Its late completion must not replace this critical-lane result.
const D1_SHEET_CACHE_KEY = "api-cache/d1-sheet-v133-critical.csv";
const LEASE_SHEET_CACHE_KEY = "api-cache/d1-sheet-lease-v133-critical.csv";
const LEASE_UNIFIED_CACHE_KEY = "api-cache/unified-listings-lease-v123-contacts-v346.json";
const GEOCODE_CACHE_KEY = "api-cache/geocode-cache.json";
const UNIFIED_LISTINGS_CACHE_KEY = "api-cache/unified-listings-v28-photo-paths-v119-contacts-v346.json";
const OPERATIONS_DASHBOARD_CACHE_KEY = "api-cache/operations-dashboard-no-crm-v4-source-evidence.json";
const OPERATIONS_DASHBOARD_MAX_CACHE_MS = 60_000;
const LISTINGS_REVISION_KEY = "api-cache/revision/listings.json";
const OPERATIONS_REVISION_KEY = "api-cache/revision/operations.json";
const SHEET_CACHE_ACTIONS = new Set([
  "deleteProperty", "moveOriginalListing", "quickAdd", "restoreListingHistory", "resolveOperationsQualityHold", "toggleDone", "updateProperty", "updatePropertyMemo"
]);
const UNIFIED_CACHE_ACTIONS = new Set([
  "moveOriginalListing", "restoreListingHistory", "resolveOperationsQualityHold", "toggleDone", "updateProperty"
]);
const OPERATIONS_CACHE_ACTIONS = new Set([
  "deleteProperty", "moveOriginalListing", "quickAdd",
  "restoreListingHistory", "resolveOperationsQualityHold", "toggleDone", "updateProperty"
]);
const BROWSER_REVALIDATED_ACTIONS = new Set(["unifiedListings", "geocodeCache"]);
const UNIFIED_COMPACT_FIELDS = [
  "originalId", "source", "link", "room", "deposit", "rent", "fee", "premium", "area",
  "thumbnail", "photoCount", "contactCount", "revision", "sourceUnavailable", "missingCount", "active",
  "candidateEligible", "availabilityKind", "manualDisplayFields", "type", "absenceConfirmedAt", "addressDisclosure", "photoPathsV119", "selectedMergeRepresentativeV306"
];
const IMAGE_CACHE_HOSTS = new Set([
  "img.kr.gcp-karroter.net",
  "landthumb-phinf.pstatic.net",
  "dnvefa72aowie.cloudfront.net",
  "file1.gongsilbox.com"
]);
let sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };

function payloadTooLarge(message) {
  return Object.assign(new Error(message), { statusCode: 413 });
}

async function readStreamBytesWithLimit(stream, maxBytes, tooLargeMessage) {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value || 0);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw payloadTooLarge(tooLargeMessage);
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readJsonRequestWithLimit(request, maxBytes) {
  const declaredHeader = String(request.headers.get("content-length") || "").trim();
  if (declaredHeader && /^\d+$/.test(declaredHeader) && Number(declaredHeader) > maxBytes) {
    await request.body?.cancel().catch(() => {});
    throw payloadTooLarge("한 번에 보낼 수 있는 요청 크기를 초과했습니다.");
  }
  const bytes = await readStreamBytesWithLimit(
    request.body,
    maxBytes,
    "한 번에 보낼 수 있는 요청 크기를 초과했습니다."
  );
  if (!bytes.byteLength) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

function allowedImageUrl(value) {
  let url;
  try {
    url = value instanceof URL ? new URL(value.toString()) : new URL(String(value || ""));
  } catch {
    return null;
  }
  const standardTlsPort = !url.port || url.port === "443";
  return url.protocol === "https:" && standardTlsPort && !url.username && !url.password &&
    IMAGE_CACHE_HOSTS.has(url.hostname.toLowerCase()) ? url : null;
}

function isRedirectStatus(status) {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function fetchAllowlistedImage(source) {
  let current = source;
  for (let redirects = 0; redirects <= MAX_IMAGE_REDIRECTS; redirects += 1) {
    const upstream = await fetchWithTimeout(current, {
      redirect: "manual",
      cache: "no-store",
      headers: { Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8" }
    }, 25_000);
    let transferTimer = false;
    try {
      const response = upstream.response;
      if (response.redirected) {
        await response.body?.cancel().catch(() => {});
        throw Object.assign(new Error("The source image redirect chain could not be verified."), { statusCode: 502 });
      }
      // Keep this hop's AbortController alive until the final response body is
      // consumed. Clearing it after headers would let a permitted CDN hold the
      // Worker open indefinitely with a stalled body.
      if (!isRedirectStatus(response.status)) {
        transferTimer = true;
        return { ...upstream, finalUrl: current };
      }
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location || redirects >= MAX_IMAGE_REDIRECTS) {
        throw Object.assign(new Error("The source image redirected too many times."), { statusCode: 502 });
      }
      let candidate = null;
      try {
        candidate = new URL(location, current);
      } catch {}
      const next = allowedImageUrl(candidate);
      if (!next) {
        throw Object.assign(new Error("The redirected image host is not allowed."), { statusCode: 502 });
      }
      current = next;
    } finally {
      // A final non-redirect response transfers timer ownership to the caller.
      if (!transferTimer) upstream.finish();
    }
  }
  throw Object.assign(new Error("The source image redirected too many times."), { statusCode: 502 });
}

function canonicalNavigationRedirect(request) {
  const url = new URL(request.url);
  if (url.hostname.toLowerCase() !== LEGACY_HOST || !["GET", "HEAD"].includes(request.method)) return null;
  // Keep API requests on their incoming origin. Cross-origin redirects would
  // drop host-only session cookies and make POST Origin checks fail. Redirecting
  // the HTML navigation ensures normal app sessions start on the apex instead.
  if (url.pathname.startsWith("/api/")) return null;
  const acceptsHtml = String(request.headers.get("accept") || "").toLowerCase().includes("text/html");
  const navigation = String(request.headers.get("sec-fetch-mode") || "").toLowerCase() === "navigate";
  if (!acceptsHtml && !navigation) return null;
  url.hostname = CANONICAL_HOST;
  url.port = "";
  return new Response(null, {
    status: 308,
    headers: {
      location: url.toString(),
      "cache-control": "public, max-age=3600",
      vary: "Accept, Sec-Fetch-Mode"
    }
  });
}

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers }
  });
}

function errorResponse(error) {
  const status = Number(error?.statusCode) || 500;
  const payload = {
    ok: false,
    message: status >= 500
      ? String(error?.publicMessage || "서버 보안 설정을 확인해 주세요.")
      : String(error?.message || "요청에 실패했습니다.")
  };
  if (error?.code) payload.code = String(error.code);
  return json(payload, status, { "cache-control": "no-store" });
}

function requireExpectedAccount(user, value, required = false) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    if (!required) return;
    throw Object.assign(new Error("현재 로그인 계정을 확인할 수 없습니다. 페이지를 새로고침해 주세요."), {
      statusCode: 428,
      code: "expected_account_required"
    });
  }
  if (raw.length > MAX_EXPECTED_ACCOUNT_EMAIL_LENGTH) {
    throw Object.assign(new Error("요청 계정 정보가 올바르지 않습니다."), {
      statusCode: 400,
      code: "invalid_expected_account"
    });
  }
  const expected = raw.toLowerCase();
  const authenticated = String(user?.email || "").trim().toLowerCase();
  if (expected === authenticated) return;
  throw Object.assign(new Error("로그인 계정이 변경되었습니다. 페이지를 새로고침한 뒤 다시 로그인해 주세요."), {
    statusCode: 409,
    code: "account_changed"
  });
}

function withSecurityHeaders(response, request) {
  const headers = new Headers(response.headers);
  const requestUrl = new URL(request.url);
  const path = requestUrl.pathname;
  if (path === "/api/sheet" || path === "/api/data" && requestUrl.searchParams.get("action") === "unifiedListings") {
    headers.append("vary", "X-JS-Listings-Scope");
    headers.set("x-js-listings-scope", request.headers.get("x-js-listings-scope") === "lease" ? "lease" : "all");
  }
  // Static assets already receive the application CSP from `_headers`. Keep it
  // intact now that every asset request enters the Worker; the API/redirect CSP
  // can remain deny-by-default because neither response executes site scripts.
  if (path.startsWith("/api/") || (response.status >= 300 && response.status < 400 && response.status !== 304)) {
    headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if(path==='/api/listing-attachments'&&requestUrl.searchParams.has('file'))headers.append('content-security-policy','sandbox');
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(self)");
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  if (path === "/offline" || path === "/offline.html") {
    // A static connection notice only: no account, listing, or application data.
    headers.set("cache-control", "public, max-age=0, must-revalidate");
  } else if (path === "/" || path.endsWith(".html")) {
    headers.set("cache-control", "no-cache, no-store, must-revalidate");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers,
    encodeBody: headers.get("x-js-data-encoding") === "stored-gzip-v123" ? "manual" : "automatic" });
}

async function fetchWithTimeout(url, options = {}, timeout = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  let timedOut = false;
  let finished = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
  };
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return { response, finish, timedOut: () => timedOut };
  } catch (error) {
    finish();
    if (timedOut) {
      throw Object.assign(new Error("The source image request timed out."), { statusCode: 504 });
    }
    throw error;
  }
}

async function sha256Etag(body) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const bytes = new Uint8Array(digest);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `"${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")}"`;
}

async function sha256Key(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || "")));
  const bytes = new Uint8Array(digest);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function cacheAgeMs(object) {
  const savedAt = Number(object?.customMetadata?.savedAt || 0);
  return savedAt > 0 ? Date.now() - savedAt : Number.POSITIVE_INFINITY;
}

async function readR2TextCache(env, key, maxAgeMs, streamRequest = null, streamKind = "unified", expectedRevision = null, collectorRevisionV142 = null) {
  if (!env.MEDIA || typeof env.MEDIA.get !== "function") return null;
  if (streamRequest) {
    const transfer = await snapshotTransfer(env, key, maxAgeMs, streamRequest, expectedRevision, collectorRevisionV142);
    if (transfer !== undefined) return transfer;
  }
  const object = await env.MEDIA.get(key);
  if (!object) return null;
  if (!snapshotFreshV148(object,maxAgeMs,expectedRevision,collectorRevisionV142)) {
    await object.body?.cancel?.(); return null;
  }
  const streamed = streamRequest ? await (streamKind === "sheet"
    ? sheetCacheStream(streamRequest, object) : unifiedCacheStream(streamRequest, object)) : null;
  if (streamed?.response) return streamed;
  return {
    body: streamed?.body ?? (object.httpMetadata?.contentEncoding === "gzip"
      ? await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text() : await object.text()),
    revision: String(object.customMetadata?.revision || ""),
    contentType: object.httpMetadata?.contentType || "application/json; charset=utf-8"
  };
}

function writeR2TextCache(env, context, key, body, contentType, revision = "", etag = "", extraMetadata = {}) {
  if (!env.MEDIA || typeof env.MEDIA.put !== "function") return;
  const task = env.MEDIA.put(key, body, {
    httpMetadata: { contentType: contentType || "application/json; charset=utf-8" },
    customMetadata: { savedAt: String(Date.now()), ...extraMetadata, ...(revision ? { revision } : {}), ...(etag ? {etag} : {}) }
  });
  if (context && typeof context.waitUntil === "function") context.waitUntil(task);
}

function revisionKey(scope) {
  return String(scope || "").trim().toLowerCase() === "operations"
    ? OPERATIONS_REVISION_KEY
    : LISTINGS_REVISION_KEY;
}

async function readDataRevision(env, scope, since, deltaVersion = 0) {
  const deltaLimit = Number(deltaVersion) === 142 ? 1024 : 50;
  const normalizedScope = revisionKey(scope) === OPERATIONS_REVISION_KEY ? "operations" : "listings";
  const cached = await readR2TextCache(env, revisionKey(normalizedScope), 10 * 365 * 24 * 60 * 60_000);
  if (cached) {
    try {
      const payload = JSON.parse(cached.body);
      if (payload && payload.revision) {
        const result = {
        ok: true,
        scope: normalizedScope,
        revision: String(payload.revision),
        changeIds: Array.isArray(payload.changeIds) ? payload.changeIds.slice(0, deltaLimit) : [],
        collectorRevisionV142: String(payload.collectorRevisionV142 || ""),
        fullReload: payload.fullReload === true || (payload.changeIds || []).length > deltaLimit,
        changeAction: String(payload.changeAction || "")
        };
        if (normalizedScope === "listings" && since !== undefined) {
          const base = String(since || "");
          const history = Array.isArray(payload.history) ? payload.history : [];
          const index = history.findIndex((entry) => entry.revision === base);
          const changes = base === result.revision ? [] : index >= 0 ? history.slice(index + 1) : null;
          const ids = [...new Set((changes || []).flatMap((entry) => entry.changeIds || []))];
          result.fullReload = changes === null || changes.some((entry) => entry.fullReload) || ids.length > deltaLimit;
          result.changeIds = result.fullReload ? [] : ids;
        }
        return result;
      }
    } catch {}
  }
  return { ok: true, scope: normalizedScope, revision: "0" };
}

async function appendDataRevision(env, scope, token, changeInfo) {
  const key = revisionKey(scope);
  const ids = [...new Set((changeInfo.changeIds || []).map((id) => String(id || "").trim()).filter(Boolean))];
  const entry = {
    revision: token,
    changeIds: ids.slice(0, 1024),
    fullReload: changeInfo.fullReload === true || !ids.length || ids.length > 1024,
    changeAction: String(changeInfo.changeAction || "")
  };
  const metadata = { httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { savedAt: String(Date.now()) } };
  // R2 conditional writes preserve concurrent collectors/edits without another database poll.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let previous;
    try { previous = await env.MEDIA.get(key); } catch { break; }
    let payload = {};
    try { payload = previous ? JSON.parse(await previous.text()) : {}; } catch {}
    const history = Array.isArray(payload.history) ? payload.history :
      payload.revision ? [{ revision: String(payload.revision), fullReload: true, changeIds: [] }] : [];
    const next = { ok: true, scope, ...entry,
      collectorRevisionV142: changeInfo.collectorRefreshV142 ? token : String(payload.collectorRevisionV142 || ""),
      history: [...history, entry].slice(-64) };
    // Bound polling bytes as well as entry count. A pruned base explicitly
    // falls back to a complete refresh; a delta is never silently truncated.
    while (next.history.length > 1 && JSON.stringify(next.history).length > 262144) next.history.shift();
    let written;
    try {
      written = await env.MEDIA.put(key, JSON.stringify(next), {
        ...metadata, onlyIf: previous ? { etagMatches: previous.etag } : { etagDoesNotMatch: "*" }
      });
    } catch { break; }
    if (written) return written;
  }
  // Under sustained contention a conservative full refresh is safe; losing an update is not.
  return env.MEDIA.put(key, JSON.stringify({ ok: true, scope, ...entry,
    fullReload: true, changeIds: [], collectorRevisionV142: token, history: [{ ...entry, fullReload: true, changeIds: [] }] }), metadata);
}

function touchDataRevision(env, context, scopes, afterPromise = null, changeInfo = {}) {
  if (!env.MEDIA || typeof env.MEDIA.put !== "function") return null;
  const token = `${Date.now()}-${crypto.randomUUID()}`;
  const task = Promise.resolve(afterPromise).then(() => Promise.all(
    [...new Set(scopes || [])].map((scope) => {
      const normalizedScope = scope === "operations" ? "operations" : "listings";
      if (normalizedScope === "listings") return appendDataRevision(env, normalizedScope, token, changeInfo);
      return env.MEDIA.put(revisionKey(normalizedScope), JSON.stringify({
        ok: true,
        scope: normalizedScope,
        revision: token,
        ...(normalizedScope === "listings" ? {
          changeIds: Array.isArray(changeInfo.changeIds) ? changeInfo.changeIds.slice(0, 50) : [],
          fullReload: changeInfo.fullReload === true,
          changeAction: String(changeInfo.changeAction || "")
        } : {})
      }), {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
        customMetadata: { savedAt: String(Date.now()) }
      });
    })
  ));
  if (context && typeof context.waitUntil === "function") context.waitUntil(task);
  return task;
}

function deleteR2Cache(env, context, keys) {
  const expanded = keys.flatMap(key => key === D1_SHEET_CACHE_KEY ? [key, LEASE_SHEET_CACHE_KEY]
    : key === UNIFIED_LISTINGS_CACHE_KEY ? [key, LEASE_UNIFIED_CACHE_KEY] : [key]);
  const uniqueKeys = [...new Set(expanded.filter(Boolean))];
  if (!env.MEDIA || typeof env.MEDIA.delete !== "function" || !uniqueKeys.length) return null;
  const task = env.MEDIA.delete(uniqueKeys);
  if (context && typeof context.waitUntil === "function") context.waitUntil(task);
  return task;
}

function unifiedDetailCacheKey(propertyId) {
  const safe = String(propertyId || "").trim();
  return /^[A-Za-z0-9_-]{1,100}$/.test(safe) ? `api-cache/unified-detail-v24-income-conflict-v113/${safe}.json` : "";
}

function mutationAction(body) {
  const action = String(body?.action || "").trim();
  return action === "enqueueMutation" ? String(body?.taskAction || "").trim() : action;
}

function verificationStateOnlyV210(body, result = {}) {
  return mutationAction(body) === "updateProperty" && result.persisted === true && !result.queued &&
    !result.fullReload && !result.sourceLinksChanged && String(body?.key?.propertyId || "") === String(result.propertyId || "") &&
    Array.isArray(body.editedFields) && body.editedFields.length === 1 && body.editedFields[0] === "state" &&
    body.updated && Object.keys(body.updated).length === 1 && ["보류","확인","미확인"].includes(body.updated.state) &&
    result.updated?.state === body.updated.state && Array.isArray(result.changedFields) &&
    result.changedFields.every(field => field === "status" || field === "hold_reason" || field === "hold_note");
}

function mutationCacheKeys(body, result = {}) {
  const action = mutationAction(body);
  const keys = [];
  if (SHEET_CACHE_ACTIONS.has(action) && !verificationStateOnlyV210(body, result)) keys.push(D1_SHEET_CACHE_KEY);
  if (UNIFIED_CACHE_ACTIONS.has(action) && !verificationStateOnlyV210(body, result)) keys.push(UNIFIED_LISTINGS_CACHE_KEY);
  if (OPERATIONS_CACHE_ACTIONS.has(action)) keys.push(OPERATIONS_DASHBOARD_CACHE_KEY);
  if (action === "saveGeocodeCache") keys.push(GEOCODE_CACHE_KEY);
  if (["restoreListingHistory", "resolveOperationsQualityHold", "updateProperty", "updatePropertyMemo", "toggleDone", "deleteProperty"].includes(action)) {
    keys.push(unifiedDetailCacheKey(result?.propertyId));
  }
  if (action === "moveOriginalListing") {
    keys.push(
      unifiedDetailCacheKey(result?.sourceMasterId),
      unifiedDetailCacheKey(result?.targetMasterId)
    );
  }
  return keys.filter(Boolean);
}

function collectorFinalized(action, payload) {
  if (action === "finalizeNaverSession" || action === "finalizeCollectionSession") return true;
  return action === "danggeunRunJobChunk" &&
    (payload?.job?.phase === "complete" || payload?.job?.status === "complete");
}

function compactUnifiedListingsBody(body) {
  // This private, versioned R2 key is written by our D1 JSON serializer. Its
  // current envelope is already compact: avoid expanding tens of MB of rows
  // just to discover that no conversion is needed. Other envelopes still use
  // the legacy parser below; preserve the current fields and body byte-for-byte.
  if (typeof body === "string" &&
      body.startsWith('{"ok":true,"version":2,"format":"compact-v2","fields":[') &&
      body.endsWith(',"source":"D1"}')) return body;
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return body;
  }
  if (!payload || payload.format === "compact-v2" || !payload.groups || typeof payload.groups !== "object") {
    return body;
  }
  const sourceFields = payload.format === "compact-v1" && Array.isArray(payload.fields)
    ? payload.fields
    : null;
  const groups = {};
  for (const [propertyId, originals] of Object.entries(payload.groups)) {
    groups[propertyId] = (Array.isArray(originals) ? originals : []).map((original) => {
      const values = UNIFIED_COMPACT_FIELDS.map((field) => {
        if (sourceFields && Array.isArray(original)) {
          const index = sourceFields.indexOf(field);
          return index >= 0 ? original[index] ?? "" : "";
        }
        return original?.[field] ?? "";
      });
      while (values.length && values[values.length - 1] === "") values.pop();
      return values;
    });
  }
  return JSON.stringify({
    ok: payload.ok !== false,
    version: payload.version || 1,
    format: "compact-v2",
    fields: UNIFIED_COMPACT_FIELDS,
    groups,
    originalCount: Number(payload.originalCount || 0)
  });
}

async function handleListingImage(request, env, context) {
  await requireSession(request, env);
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const sourceValue = new URL(request.url).searchParams.get("url") || "";
  let source;
  try {
    source = new URL(sourceValue);
  } catch {
    throw Object.assign(new Error("Invalid image URL."), { statusCode: 400 });
  }
  source = allowedImageUrl(source);
  if (!source) {
    throw Object.assign(new Error("Image host is not allowed."), { statusCode: 403 });
  }

  const key = `images/external/${await sha256Key(source.toString())}`;
  if (env.MEDIA && typeof env.MEDIA.get === "function") {
    const cached = await env.MEDIA.get(key);
    if (cached) {
      const headers = new Headers();
      if (typeof cached.writeHttpMetadata === "function") cached.writeHttpMetadata(headers);
      if (!headers.get("content-type") && cached.httpMetadata?.contentType) {
        headers.set("content-type", cached.httpMetadata.contentType);
      }
      headers.set("cache-control", "private, max-age=604800, immutable");
      headers.set("x-js-image-cache", "HIT");
      if (cached.httpEtag) headers.set("etag", cached.httpEtag);
      return new Response(cached.body, { headers });
    }
  }

  const upstream = await fetchAllowlistedImage(source);
  const { response, finalUrl } = upstream;
  let body;
  try {
    const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const declaredSize = Number(response.headers.get("content-length") || 0);
    if (!response.ok || !contentType.startsWith("image/")) {
      await response.body?.cancel().catch(() => {});
      throw Object.assign(new Error("The source image could not be loaded."), { statusCode: 502 });
    }
    if (declaredSize > MAX_IMAGE_BODY_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw payloadTooLarge("The source image is too large.");
    }
    body = await readStreamBytesWithLimit(
      response.body,
      MAX_IMAGE_BODY_BYTES,
      "The source image is too large."
    );
  } catch (error) {
    if (upstream.timedOut()) {
      throw Object.assign(new Error("The source image response timed out."), { statusCode: 504 });
    }
    throw error;
  } finally {
    upstream.finish();
  }
  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  // R2 lifecycle expiration bounds storage. Keeping D1 out of this hot path avoids
  // one aggregate read and one counter write before every newly fetched image.
  const mayStore = env.MEDIA && typeof env.MEDIA.put === "function";
  if (mayStore) {
    const task = env.MEDIA.put(key, body, {
      httpMetadata: { contentType, cacheControl: "private, max-age=604800, immutable" },
      customMetadata: { savedAt: String(Date.now()), sourceHost: finalUrl.hostname.toLowerCase() }
    });
    if (context && typeof context.waitUntil === "function") context.waitUntil(task);
  }
  return new Response(body, {
    headers: {
      "content-type": contentType,
      "cache-control": "private, max-age=604800, immutable",
      "x-js-image-cache": mayStore ? "MISS" : "MISS-NOSTORE"
    }
  });
}

async function handleSession(request, env) {
  if (request.method === "GET") {
    let user;
    try {
      user = await requireSession(request, env);
    } catch (error) {
      if (![401, 403].includes(Number(error?.statusCode))) throw error;
      return json({ ok: false, message: error.message }, Number(error.statusCode), {
        "cache-control": "no-store",
        "set-cookie": clearSessionCookieHeader(env)
      });
    }
    const headers = { "cache-control": "no-store" };
    if (!user.authType) {
      const upgradedUser = { ...user, authType: "google" };
      headers["set-cookie"] = sessionCookieHeader(await createSessionToken(upgradedUser, env), env);
    }
    return json({ ok: true, email: user.email || "", displayName: user.displayName || "",
      role: user.role || "member", authType: user.authType || "google",
      username: user.username || "",...(queryUiEnabledV152(env)?{queryListingsV152:true}:{}) }, 200, headers);
  }
  requireSameOrigin(request);
  if (request.method === "DELETE") {
    return json({ ok: true }, 200, {
      "cache-control": "no-store",
      "set-cookie": clearSessionCookieHeader(env)
    });
  }
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST, DELETE" } });
  const body = await readJsonRequestWithLimit(request, MAX_SESSION_BODY_BYTES) || {};
  const loginType = String(body.loginType || "google").trim().toLowerCase();
  const user = loginType === "local"
    ? await authenticateLocalAccount(body.username, body.password, env)
    : await verifyGoogleCredential(String(body.credential || body.idToken || ""), env);
  const token = await createSessionToken(user, env);
  return json({ ok: true, email: user.email, authType: user.authType || "google",
    username: user.username || "" }, 200, {
    "cache-control": "no-store",
    "set-cookie": sessionCookieHeader(token, env)
  });
}

async function handleSheet(request, env, context) {
  await requireSession(request, env);
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const now = Date.now();
  const ttl = Math.max(5_000, Number(env.SHEET_MEMORY_CACHE_MS || 120_000));
  const r2Ttl = Math.max(ttl, Number(env.SHEET_R2_CACHE_MS || 5 * 60_000));
  const forceFresh = request.headers.get("x-js-force-refresh") === "1";
  if (!env.DB) throw Object.assign(new Error("D1 데이터베이스 연결을 확인해주세요."), { statusCode: 503 });
  const leaseOnly = request.headers.get("x-js-listings-scope") === "lease";
  const cacheKey = leaseOnly ? LEASE_SHEET_CACHE_KEY : D1_SHEET_CACHE_KEY;
  // Authenticated ranges already name one immutable ETag. Only the manifest
  // chooses the current revision; re-reading it for every range adds latency
  // and cannot make bytes within that pinned representation any newer.
  if (["chunk-v125", "chunk-v128"].includes(request.headers.get("x-js-snapshot-mode"))) {
    const pinned = await snapshotTransfer(env, cacheKey, r2Ttl, request);
    if (pinned?.response) return pinned.response;
  }
  const latestRevisionV142 = (await readDataRevision(env, "listings")).revision;
  const forcedRevision = latestRevisionV142 !== "0" ? latestRevisionV142 : forceFresh ? "0" : null;
  if (typeof env.MEDIA?.createMultipartUpload === "function") {
    const cached = await readR2TextCache(env, cacheKey, r2Ttl, request, "sheet", forcedRevision);
    if (cached?.response) return cached.response;
    // Capture before the query so a concurrent edit is visible to revision
    // polling. A shared build prevents concurrent cold reads multiplying heap.
    const revision = forcedRevision ?? (await readDataRevision(env, "listings")).revision;
    const build = buildSheetSnapshot(env, cacheKey, revision, leaseOnly, true);
    if (context?.waitUntil) context.waitUntil(build.catch(() => {}));
    await build;
    const currentV142 = (await readDataRevision(env, "listings")).revision;
    const built = await readR2TextCache(env, cacheKey, r2Ttl, request, "sheet", currentV142 === "0" ? null : currentV142);
    if (built?.response) return built.response;
    throw Object.assign(new Error("매물 목록을 준비하지 못했습니다. 다시 시도해 주세요."), {statusCode: 503});
  }
  if (forceFresh || !sheetCache.body || sheetCache.key !== cacheKey || now - sheetCache.fetchedAt >= ttl ||
      forcedRevision !== null && sheetCache.revision !== forcedRevision) {
    const cached = await readR2TextCache(env, cacheKey, r2Ttl, request, "sheet", forcedRevision);
    if (cached?.response) return cached.response;
    if (cached && cached.revision) {
      sheetCache = { body: cached.body, revision: cached.revision, etag: await sha256Etag(cached.body), fetchedAt: Date.now(), key: cacheKey };
    } else {
      // Capture BEFORE the query: concurrent writes must remain visible on the next revision check.
      const revision = forcedRevision ?? (await readDataRevision(env, "listings")).revision;
      const body = await buildD1SheetCsv(env, null, leaseOnly);
      sheetCache = { body, revision, etag: await sha256Etag(body), fetchedAt: Date.now(), key: cacheKey };
      writeR2TextCache(env, context, cacheKey, body, "text/csv; charset=utf-8", revision, sheetCache.etag);
    }
  }
  if (request.headers.get("if-none-match") === sheetCache.etag) {
    return new Response(null, { status: 304, headers: { etag: sheetCache.etag,
      "x-js-listings-revision": sheetCache.revision || "" } });
  }
  return new Response(sheetCache.body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "cache-control": "private, max-age=0, must-revalidate",
      vary: "Cookie, Accept-Encoding",
      etag: sheetCache.etag,
      "x-js-listings-revision": sheetCache.revision || "",
      "x-js-data-source": "D1"
    }
  });
}

function legacyQueueGuard() {
  return json({
    ok: true,
    action: "workQueueStatus",
    completed: 0,
    processing: 0,
    pending: 0,
    failed: 0,
    jobs: [],
    legacyGuard: true
  }, 200, { "x-js-legacy-poll-guard": "1", "cache-control": "private, no-store" });
}

function jsonp(callback, payload, headers = {}) {
  const safe = /^[A-Za-z_$][\w$]{0,127}$/.test(String(callback || "")) ? String(callback) : "";
  return new Response(safe ? `${safe}(${JSON.stringify(payload)});` : JSON.stringify(payload), {
    headers: {
      "content-type": safe ? "application/javascript; charset=utf-8" : "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      ...headers
    }
  });
}

function requestEtagMatches(request, etag) {
  const candidate = String(request.headers.get("if-none-match") || "");
  if (!candidate || !etag) return false;
  return candidate.split(",").some((value) => {
    const normalized = value.trim();
    return normalized === "*" || normalized === etag || normalized.replace(/^W\//, "") === etag;
  });
}

async function revalidatedPrivateResponse(request, body, contentType, headers = {}) {
  const etag = await sha256Etag(body);
  const responseHeaders = {
    "content-type": contentType || "application/json; charset=utf-8",
    "cache-control": "private, max-age=0, must-revalidate",
    vary: "Cookie, Accept-Encoding",
    etag,
    ...headers
  };
  if (requestEtagMatches(request, etag)) {
    return new Response(null, { status: 304, headers: responseHeaders });
  }
  return new Response(body, { headers: responseHeaders });
}

async function handleDataApi(request, env, context) {
  const queryTraceV175=new URL(request.url).searchParams.get('action')==='listingQuery'?Date.now():0;
  if(queryTraceV175)console.info('query-v175-public','start');
  const user = await requireSession(request, env);
  if(queryTraceV175)console.info('query-v175-public','authenticated',Date.now()-queryTraceV175);
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  }
  if (request.method === "POST") requireSameOrigin(request);

  if (request.method === "GET") {
    const incoming = new URL(request.url);
    const query = Object.fromEntries(incoming.searchParams.entries());
    delete query._;
    requireExpectedAccount(user, query.expectedAccountEmail, query.action === "loadCloudState" || query.action === "listingHoldNotes");
    delete query.expectedAccountEmail;
    query.owner = user.email || "";
    if (query.action === "listingHoldNotes") {
      return json(await handleD1GetAction(env, user, query), 200, { "cache-control": "private, no-store" });
    }
    if(query.action==="listingQuery"||query.action==="listingQueryMedia")return queryBridgeV152(env,query,()=>readDataRevision(env,"listings"),request);
    if (query.action === "dataRevision") {
      return jsonp(query.callback, await readDataRevision(env, query.scope, query.since, query.deltaVersion), {
        "cache-control": "private, no-store",
        "x-js-data-source": "R2-REVISION"
      });
    }
    if (query.action === "newListingPeriod") {
      // The global token is only a refresh hint. Each page verifies its actual
      // parent/source proofs; unrelated collection writes cannot discard it.
      const revision = (await readDataRevision(env, "listings")).revision;
      const payload = await handleD1GetAction(env, user, query);
      if (payload.ok === false && payload.snapshotChanged) {
        return json(payload, 409, { "cache-control": "private, no-store" });
      }
      payload.dataRevision = revision;
      payload.snapshotRevision = revision;
      payload.unified.snapshotRevision = revision;
      return json(payload, 200, { "cache-control": "private, no-store", "x-js-listings-revision": revision, "x-js-data-source": "D1-PERIOD" });
    }
    const collectorAdmin = await handleOperationsQualityGet(env, user, query)
      || await handleCollectorAdminGet(env, user, query);
    if (collectorAdmin) {
      return jsonp(query.callback, collectorAdmin, {
        "cache-control": "private, no-store",
        "x-js-data-source": "D1"
      });
    }
    if (query.action === "saleTransactions") {
      return jsonp(query.callback, await getSaleTransactions(env, query), {"cache-control": "private, no-store"});
    }
    if (query.action === "saleParcelFacts") {
      return jsonp(query.callback, await getSaleParcelFacts(env, query), {"cache-control": "private, no-store"});
    }
    if (query.action === "saleLandPriceHistory") {
      return jsonp(query.callback, await getLandPriceHistory(env, query), {"cache-control": "private, no-store"});
    }
    if (query.action === "buildingRegister") {
      return jsonp(query.callback, await getBuildingRegister(env, query), {
        "cache-control": "private, no-store",
        "x-js-data-source": "D1+PUBLIC-DATA"
      });
    }
    if (query.action === "elevatorCapacity") {
      const result = await getElevatorCapacityForListing(env, query);
      if (result?.persisted) {
        sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };
        const invalidation = deleteR2Cache(env, null, [D1_SHEET_CACHE_KEY]);
        const revisionUpdate = touchDataRevision(env, context, ["listings"], invalidation, {
          changeIds: [result.propertyId].filter(Boolean),
          changeAction: "elevatorCapacity"
        });
        if (context && typeof context.waitUntil === "function") context.waitUntil(invalidation);
        else await Promise.all([invalidation, revisionUpdate].filter(Boolean));
      }
      return jsonp(query.callback, result, {
        "cache-control": "private, no-store",
        "x-js-data-source": "D1+ELEVATOR-PUBLIC-DATA"
      });
    }
    if (query.action === "workQueueStatus" && query.client !== QUEUE_CLIENT_VERSION) return legacyQueueGuard();
    const detailCacheKey = query.action === "unifiedListingDetail"
      ? unifiedDetailCacheKey(query.propertyId)
      : "";
    if (query.action === "unifiedListings" && request.headers.get("x-js-listings-scope") === "lease") query.leaseOnly = true;
    const r2CacheKey = query.action === "unifiedListings"
      ? query.leaseOnly ? LEASE_UNIFIED_CACHE_KEY : UNIFIED_LISTINGS_CACHE_KEY
      : query.action === "geocodeCache"
        ? GEOCODE_CACHE_KEY
        : query.action === "operationsDashboard"
          ? OPERATIONS_DASHBOARD_CACHE_KEY
          : detailCacheKey;
    if (query.action === "unifiedListings" && !query.callback &&
        ["chunk-v125", "chunk-v128"].includes(request.headers.get("x-js-snapshot-mode"))) {
      const pinned = await snapshotTransfer(env, r2CacheKey, 0, request);
      if (pinned?.response) return pinned.response;
    }
    let unifiedSnapshotRevision = "";
    const unifiedStateV142 = query.action === "unifiedListings" ? await readDataRevision(env, "listings") : null;
    if (r2CacheKey) {
      const defaultTtl = query.action === "unifiedListings"
        ? 60 * 60_000
        : query.action === "geocodeCache"
          ? 60 * 60_000
          : query.action === "operationsDashboard"
            ? OPERATIONS_DASHBOARD_MAX_CACHE_MS
            : 5 * 60_000;
      const configuredTtl = query.action === "unifiedListings"
        ? Number(env.UNIFIED_LISTINGS_CACHE_MS || defaultTtl)
        : query.action === "geocodeCache"
          ? Number(env.GEOCODE_CACHE_MS || defaultTtl)
          : query.action === "operationsDashboard"
            ? Math.min(OPERATIONS_DASHBOARD_MAX_CACHE_MS,
              Number(env.OPERATIONS_DASHBOARD_CACHE_MS || defaultTtl))
            : Number(env.UNIFIED_DETAIL_CACHE_MS || defaultTtl);
      const validTtl = Number.isFinite(configuredTtl) && configuredTtl > 0 ? configuredTtl : defaultTtl;
      const boundedTtl = detailCacheKey ? Math.min(5 * 60_000, validTtl) : validTtl;
      const forceFresh = (query.action === "unifiedListings" || Boolean(detailCacheKey)) && request.headers.get("x-js-force-refresh") === "1";
      if (forceFresh && query.action === "unifiedListings") {
        unifiedSnapshotRevision = unifiedStateV142.revision;
      }
      const cached = forceFresh && detailCacheKey ? null : await readR2TextCache(env, r2CacheKey, Math.max(30_000, boundedTtl),
        query.action === "unifiedListings" && !query.callback ? request : null, "unified",
        forceFresh ? unifiedSnapshotRevision : null, unifiedStateV142 ? unifiedStateV142.collectorRevisionV142 || "" : null);
      if (cached?.response) return cached.response;
      if (cached && (query.action !== "unifiedListings" || cached.revision)) {
        const cachedBody = query.action === "unifiedListings"
          ? compactUnifiedListingsBody(cached.body)
          : cached.body;
        if (cachedBody !== cached.body) {
          writeR2TextCache(env, context, r2CacheKey, cachedBody, cached.contentType, cached.revision, "", {collectorRevisionV142:unifiedStateV142.collectorRevisionV142 || ""});
        }
        if (BROWSER_REVALIDATED_ACTIONS.has(query.action) && !query.callback) {
          return revalidatedPrivateResponse(request, cachedBody, cached.contentType, {
            ...(query.action === "unifiedListings" ? { "x-js-listings-revision": cached.revision } : {}),
            "x-js-data-cache": "HIT"
          });
        }
        return new Response(cachedBody, {
          headers: {
            "content-type": cached.contentType,
            "cache-control": "private, no-store",
            "x-js-data-cache": "HIT"
          }
        });
      }
    }
    if (query.action === "unifiedListings" && !unifiedSnapshotRevision) unifiedSnapshotRevision = unifiedStateV142.revision;
    if (query.action === "unifiedListings" && !query.callback && typeof env.MEDIA?.createMultipartUpload === "function") {
      const build = buildUnifiedSnapshot(env, r2CacheKey, unifiedSnapshotRevision, user, {...query,gzipSnapshot:true,collectorRevisionV142:unifiedStateV142.collectorRevisionV142 || ""});
      if (context?.waitUntil) context.waitUntil(build.catch(() => {}));
      await build;
      const currentV142 = await readDataRevision(env, "listings");
      const built = await readR2TextCache(env, r2CacheKey, 60 * 60_000, request, "unified", null, currentV142.collectorRevisionV142 || "");
      if (built?.response) {
        built.response.headers.set("x-js-data-cache", "MISS");
        return built.response;
      }
      throw Object.assign(new Error("원본 매물 목록을 준비하지 못했습니다. 다시 시도해 주세요."), {statusCode: 503});
    }
    let payload = await handleD1GetAction(env, user, query);
    if (!payload) {
      return jsonp(query.callback, { ok: false, action: query.action, message: "지원하지 않는 서버 작업입니다." }, {
        "x-js-data-source": "D1"
      });
    }
    const responseText = JSON.stringify(payload);
    if (r2CacheKey) writeR2TextCache(env, context, r2CacheKey, responseText, "application/json; charset=utf-8", unifiedSnapshotRevision, "",
      unifiedStateV142 ? {collectorRevisionV142:unifiedStateV142.collectorRevisionV142 || ""} : {});
    if (BROWSER_REVALIDATED_ACTIONS.has(query.action) && !query.callback) {
      // This branch uses only serialized JSON. Release the expanded groups
      // before allocating the ETag's full UTF-8 buffer on a cold cache build.
      payload = null;
      return revalidatedPrivateResponse(request, responseText, "application/json; charset=utf-8", {
        ...(unifiedSnapshotRevision ? { "x-js-listings-revision": unifiedSnapshotRevision } : {}),
        "x-js-data-source": "D1",
        ...(r2CacheKey ? { "x-js-data-cache": "MISS" } : {})
      });
    }
    return jsonp(query.callback, payload, {
      "x-js-data-source": "D1",
      ...(r2CacheKey ? { "x-js-data-cache": "MISS" } : {})
    });
  }

  const body = await readJsonRequestWithLimit(request, MAX_DATA_BODY_BYTES);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("잘못된 요청 형식입니다."), { statusCode: 400 });
  }
  requireExpectedAccount(user, body.expectedAccountEmail, mutationAction(body) === "saveCloudState" || body.selectedMerge === true);
  delete body.expectedAccountEmail;
  const collectorAdmin = await handleCollectorAdminPost(env, user, body);
  if (collectorAdmin) {
    sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };
    const wholeMergeDetailKeys = String(body.action || "") === "consolidateExistingMasters"
      ? [body.primaryMasterId, ...(Array.isArray(body.duplicateMasterIds) ? body.duplicateMasterIds : [])]
        .map(unifiedDetailCacheKey).filter(Boolean)
      : [];
    const collectorDetailKeys = (Array.isArray(collectorAdmin.affectedListingIds)
      ? collectorAdmin.affectedListingIds : []).map(unifiedDetailCacheKey).filter(Boolean);
    const snapshotUpdate = collectorAdmin.operationRefresh
      ? refreshOperationsDashboard(env)
      : adjustOperationsDashboard(env, collectorAdmin.operationAdjustments || {});
    const dashboardInvalidation = Promise.resolve(snapshotUpdate).catch(() => null)
      .then(() => deleteR2Cache(env, null, [OPERATIONS_DASHBOARD_CACHE_KEY]));
    if (context && typeof context.waitUntil === "function") context.waitUntil(dashboardInvalidation);
    const exactSelectedMergeV211 = body.selectedMerge === true && collectorAdmin.persisted === true && collectorAdmin.selectedMerge === true &&
      Array.isArray(collectorAdmin.affectedPropertyIds) && collectorAdmin.affectedPropertyIds.length > 1 && collectorAdmin.affectedPropertyIds.length <= 50;
    const invalidation = deleteR2Cache(env, null, [
      ...(exactSelectedMergeV211 ? [] : [D1_SHEET_CACHE_KEY, UNIFIED_LISTINGS_CACHE_KEY]), ...wholeMergeDetailKeys, ...collectorDetailKeys
    ]);
    if (String(body.action || "") === "consolidateExistingMasters") {
      await invalidation;
    } else if (context && typeof context.waitUntil === "function") {
      context.waitUntil(invalidation);
    }
    const mergeRevisionV211 = touchDataRevision(env, context, ["listings", "operations"], invalidation, {
      changeIds: exactSelectedMergeV211 ? collectorAdmin.affectedPropertyIds : [], fullReload: !exactSelectedMergeV211,
      changeAction: String(body.action || "collectorAdmin"), collectorRefreshV142:!exactSelectedMergeV211 });
    if (String(body.action || "") === "consolidateExistingMasters") await mergeRevisionV211;
    if (String(body.action || "") === "consolidateExistingMasters" && Number(collectorAdmin.consolidated) > 0 &&
        Array.isArray(collectorAdmin.affectedPropertyIds) && collectorAdmin.affectedPropertyIds.length <= 51) {
      collectorAdmin.persisted = true;
      collectorAdmin.sourceMutationV225 = true;
      // Return the committed, proof-checked inventory with the ACK. Do not make
      // the browser wait for another round trip before removing merged cards.
      try {
        const point = await handleD1GetAction(env, user, {action:"listingOriginals",ids:collectorAdmin.affectedPropertyIds.join(",")});
        if (point?.ok === true) collectorAdmin.pointResultV211 = point;
      } catch (error) { console.warn("Selected merge point preparation deferred", String(error?.message || error)); }
    }
    return json(collectorAdmin, 200, { "cache-control": "no-store", "x-js-write-path": "D1" });
  }
  const d1Result = await handleOperationsQualityPost(env, user, body)
    || await handleD1PostAction(env, user, body);
  if (!d1Result) return json({ ok: false, action: body.action, message: "지원하지 않는 저장 작업입니다." }, 400);
  if (SHEET_CACHE_ACTIONS.has(mutationAction(body))) {
    sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };
  }
  const invalidatedKeys = mutationCacheKeys(body, d1Result);
  const operationSnapshot = invalidatedKeys.includes(OPERATIONS_DASHBOARD_CACHE_KEY)
    ? (d1Result.operationAdjustments
      ? adjustOperationsDashboard(env, d1Result.operationAdjustments)
      : refreshOperationsDashboard(env))
    : null;
  const dashboardInvalidation = Promise.resolve(operationSnapshot).catch(() => null)
    .then(() => invalidatedKeys.includes(OPERATIONS_DASHBOARD_CACHE_KEY)
      ? deleteR2Cache(env, null, [OPERATIONS_DASHBOARD_CACHE_KEY]) : null);
  if (context && typeof context.waitUntil === "function") context.waitUntil(dashboardInvalidation);
  const invalidation = deleteR2Cache(env, null, invalidatedKeys.filter(key => key !== OPERATIONS_DASHBOARD_CACHE_KEY));
  if (["moveOriginalListing", "resolveOperationsQualityHold", "restoreListingHistory", "updateProperty"].includes(mutationAction(body))) {
    await invalidation;
  } else if (context && typeof context.waitUntil === "function") {
    context.waitUntil(invalidation);
  }
  const changedIds = [d1Result.propertyId, d1Result.sourceMasterId, d1Result.targetMasterId]
    .map((value) => String(value || "").trim()).filter(Boolean);
  const exactMasterChangeV125 = ["toggleDone","updateProperty","updatePropertyMemo"].includes(mutationAction(body)) &&
    changedIds.length > 0 && d1Result.fullReload !== true && d1Result.sourceLinksChanged !== true;
  const revisionUpdateV142 = touchDataRevision(env, context, [
    ...(verificationStateOnlyV210(body, d1Result) || invalidatedKeys.some((key) => key === D1_SHEET_CACHE_KEY || key === UNIFIED_LISTINGS_CACHE_KEY)
      ? ["listings"] : []),
    ...(invalidatedKeys.includes(OPERATIONS_DASHBOARD_CACHE_KEY) ? ["operations"] : [])
  ], invalidation, {
    changeIds: [...new Set(changedIds)],
    fullReload: !exactMasterChangeV125 && (!changedIds.length || invalidatedKeys.includes(UNIFIED_LISTINGS_CACHE_KEY) ||
      mutationAction(body) === "moveOriginalListing" || d1Result.fullReload === true),
    changeAction: mutationAction(body), collectorRefreshV142:invalidatedKeys.includes(UNIFIED_LISTINGS_CACHE_KEY)
  });
  await revisionUpdateV142;
  if (mutationAction(body) === "moveOriginalListing" && d1Result.persisted === true &&
      Array.isArray(d1Result.affectedPropertyIds) && d1Result.affectedPropertyIds.length <= 51) {
    d1Result.sourceMutationV225 = true;
    try {
      const point = await handleD1GetAction(env, user, {action:"listingOriginals",ids:d1Result.affectedPropertyIds.join(",")});
      if (point?.ok === true) d1Result.pointResultV211 = point;
    } catch (error) { console.warn("Saved source move point preparation deferred", String(error?.message || error)); }
  }
  return json(d1Result, 200, { "cache-control": "no-store", "x-js-write-path": "D1" });
}

async function handleApi(request, env, context) {
  const url = new URL(request.url);
  if (url.pathname === "/api/auth-config") {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    return json({ googleClientId: String(env.GOOGLE_CLIENT_ID || ""), localLoginEnabled: true }, 200,
      { "cache-control": "no-store" });
  }
  if (url.pathname === "/api/session") return handleSession(request, env);
  if (url.pathname === "/api/map-context") {
    await requireSession(request, env);
    return handleMapContext(request, env, context);
  }
  if (url.pathname === "/api/sheet") return handleSheet(request, env, context);
  if (url.pathname === "/api/collector") {
    const collection = handleCollectorApi(request, env);
    // A browser timeout/disconnect must not immediately cancel an already
    // accepted write before its exact request result is recorded. This adds
    // no replay: status reads still reconcile the original request ID.
    if (request.method === "POST" && context && typeof context.waitUntil === "function") {
      context.waitUntil(collection.then(() => null, () => null));
    }
    const response = await collection;
    const collectorAction = String(response.headers.get("x-js-collector-action") || "");
    const collectorPayload = response.ok
      ? await response.clone().json().catch(() => ({}))
      : {};
    if (response.ok && collectorFinalized(collectorAction, collectorPayload)) {
      sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };
      const candidateV142 = collectorPayload.refreshV142 || collectorPayload.job?.refreshV142;
      const exactV142 = validCollectorRefreshV142(candidateV142) && !candidateV142.fullReload;
      const changedV142 = exactV142 ? candidateV142.propertyIds : [];
      // Keep complete catalog objects during preparation. Freshness is checked
      // against the master revision / collector epoch before any new manifest.
      const keysV142 = [OPERATIONS_DASHBOARD_CACHE_KEY, GEOCODE_CACHE_KEY,
        ...changedV142.map(unifiedDetailCacheKey)];
      const invalidation = Promise.all(Array.from({length:Math.ceil(keysV142.length / 500)}, (_,i) =>
        deleteR2Cache(env, null, keysV142.slice(i * 500, i * 500 + 500))));
      const revisionUpdate = touchDataRevision(env, null,
        exactV142 && !changedV142.length ? ["operations"] : ["listings", "operations"], invalidation, {
        changeIds: changedV142, fullReload: !exactV142, collectorRefreshV142: true,
        changeAction: collectorAction || "collectorFinalized"
      });
      /*
       * 수집 완료 응답을 브라우저에 돌려주기 전에 목록 캐시와 리비전을 확정합니다.
       * 이전처럼 waitUntil에만 맡기면 수집기는 완료됐지만 웹 목록이 과거 R2 캐시를
       * 다시 읽는 짧은 경합 구간이 생길 수 있습니다.
       */
      await Promise.all([invalidation, revisionUpdate]);
      if (context && typeof context.waitUntil === "function") {
        context.waitUntil(Promise.resolve(refreshOperationsDashboard(env, { reuseWithinMs: 60 * 60_000 })).catch(() => null));
        context.waitUntil(runElevatorEnrichmentMaintenance(env, context, "collectorElevatorEnrichment"));
      }
    }
    return response;
  }
  if (url.pathname === "/api/data") {
    const operation = handleDataApi(request, env, context);
    // Keep an accepted mutation and its cache invalidation alive if the client
    // disconnects. Receipt reconciliation never replays a write automatically.
    if (request.method === "POST" && context && typeof context.waitUntil === "function") {
      context.waitUntil(operation.then(() => null, () => null));
    }
    return operation;
  }
  if (url.pathname === "/api/personal-cover") {
    const user=await requireSession(request,env);
    if(request.method==='GET'){
      if(!url.searchParams.has('imageId'))requireExpectedAccount(user,url.searchParams.get('expectedAccountEmail'),true);
      return handlePersonalListingCover(request,env,user,null,context);
    }
    if(request.method!=='POST')return new Response(null,{status:405,headers:{allow:'GET, POST'}});
    requireSameOrigin(request);
    const body=await readJsonRequestWithLimit(request,MAX_DATA_BODY_BYTES);
    requireExpectedAccount(user,body?.expectedAccountEmail,true);
    return handlePersonalListingCover(request,env,user,body,context);
  }
  if(url.pathname==='/api/listing-attachments'){
    const user=await requireSession(request,env);
    if(request.method==='GET'){
      if(!url.searchParams.has('file'))requireExpectedAccount(user,url.searchParams.get('expectedAccountEmail'),true);
      return handleListingAttachmentsV181(request,env,user);
    }
    if(request.method!=='POST')return new Response(null,{status:405,headers:{allow:'GET, POST'}});
    requireSameOrigin(request);
    if(request.headers.get('content-type')?.split(';')[0]==='application/octet-stream'){
      requireExpectedAccount(user,request.headers.get('x-expected-account'),true);
      const operation=handleListingAttachmentsV181(request,env,user);
      if(context?.waitUntil)context.waitUntil(operation.then(()=>null,()=>null));
      return operation;
    }
    const body=await readJsonRequestWithLimit(request,MAX_DATA_BODY_BYTES);
    requireExpectedAccount(user,body?.expectedAccountEmail,true);
    const operation=handleListingAttachmentsV181(request,env,user,body);
    if(context?.waitUntil)context.waitUntil(operation.then(()=>null,()=>null));
    return operation;
  }
  if (url.pathname === "/api/listing-image") return handleListingImage(request, env, context);
  // VWorld refuses connections from Workers, so the browsers of the owner and the administrator ask it.
  if (url.pathname === "/api/vworld-config") {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    requireRole(await requireSession(request, env), ["owner", "admin"]);
    const key = String(env.VWORLD_API_KEY || "").trim();
    return key
      ? json({ key, domain: "js-map.com" }, 200, { "cache-control": "private, no-store" })
      : json({ message: "VWORLD_NOT_CONFIGURED" }, 503, { "cache-control": "no-store" });
  }
  if (url.pathname === "/api/naver-maps-config") {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    const key = String(env.NAVER_MAPS_NCP_KEY_ID || "").trim();
    return key
      ? json({ enabled: true, ncpKeyId: key }, 200, { "cache-control": "no-store" })
      : json({ enabled: false, error: "NAVER_MAPS_NOT_CONFIGURED" }, 503, { "cache-control": "no-store" });
  }
  return json({ ok: false, message: "API 경로를 찾을 수 없습니다." }, 404, { "cache-control": "no-store" });
}

async function runScheduledMaintenance(env, context) {
  const collector = await runCollectorMaintenance(env);
  const review = await runScheduledReviewRepair(env);
  const elevator = await runScheduledElevatorEnrichment(env);
  const reviewChanged = Number(review?.merged || 0) + Number(review?.created || 0) + Number(review?.duplicate || 0);
  const elevatorChanged = Number(elevator?.changed || 0);
  if (!reviewChanged && !elevatorChanged) return { collector, review, elevator };
  const snapshotUpdate = reviewChanged
    ? adjustOperationsDashboard(env, review.operationAdjustments || {})
    : null;
  const invalidation = Promise.resolve(snapshotUpdate).catch(() => null).then(() => {
    return deleteR2Cache(env, null, [
      ...(reviewChanged ? [D1_SHEET_CACHE_KEY] : []),
      ...(reviewChanged ? [UNIFIED_LISTINGS_CACHE_KEY, OPERATIONS_DASHBOARD_CACHE_KEY,
        ...(Array.isArray(review?.affectedListingIds)
          ? review.affectedListingIds.map(unifiedDetailCacheKey).filter(Boolean) : [])] : [])
    ]);
  });
  await invalidation;
  sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };
  await touchDataRevision(env, null, reviewChanged ? ["listings", "operations"] : ["listings"], null, {
    changeIds: elevator?.changedIds || [],
    fullReload: reviewChanged,
    collectorRefreshV142:Boolean(reviewChanged),
    changeAction: reviewChanged ? "scheduledReviewRepair" : "scheduledElevatorEnrichment"
  });
  return { collector, review, elevator };
}

export async function warmMissingListingSnapshots(env) {
  if (!env.DB || typeof env.MEDIA?.head !== "function" || typeof env.MEDIA?.createMultipartUpload !== "function") return;
  const keys = [LEASE_SHEET_CACHE_KEY, LEASE_UNIFIED_CACHE_KEY, D1_SHEET_CACHE_KEY, UNIFIED_LISTINGS_CACHE_KEY];
  const revisionStateV142 = await readDataRevision(env, "listings");
  const objects = await Promise.all(keys.map(key => env.MEDIA.head(key)));
  const ttls = [Math.max(5_000, Number(env.SHEET_MEMORY_CACHE_MS || 120_000), Number(env.SHEET_R2_CACHE_MS || 3_600_000)),
    Math.max(30_000, Number(env.UNIFIED_LISTINGS_CACHE_MS || 3_600_000))];
  const needed = objects.map((object,index) => !snapshotFreshV148(object,
    Math.max(30_000,ttls[index % 2]-120_000),
    index % 2 === 0 && revisionStateV142.revision !== "0" ? revisionStateV142.revision : null,
    index % 2 === 1 ? String(revisionStateV142.collectorRevisionV142 || "") : null));
  if (!needed.some(Boolean)) return;
  const revision = revisionStateV142.revision;
  // Revision-bound complete files remain reusable without hourly rescans.
  // Missing/superseded files still build atomically and sequentially. Legacy
  // files without an authoritative token retain their bounded TTL fallback.
  for (let i = 0; i < keys.length; i++) {
    if (!needed[i]) continue;
    if (i % 2 === 0) await buildSheetSnapshot(env, keys[i], revision, i < 2, true);
    else await buildUnifiedSnapshot(env, keys[i], revision, {}, {action: "unifiedListings", leaseOnly: i < 2, gzipSnapshot:true, collectorRevisionV142:revisionStateV142.collectorRevisionV142 || ""});
  }
}

async function runElevatorEnrichmentMaintenance(env, context, changeAction) {
  const result = await runScheduledElevatorEnrichment(env);
  if (!Number(result?.changed || 0)) return result;
  sheetCache = { body: "", etag: "", fetchedAt: 0, key: "" };
  const invalidation = deleteR2Cache(env, null, [D1_SHEET_CACHE_KEY]);
  await invalidation;
  await touchDataRevision(env, context, ["listings"], null, {
    changeIds: result.changedIds || [],
    changeAction
  });
  return result;
}

export default {
  async fetch(request, env, context) {
    try {
      const url = new URL(request.url);
      const canonical = canonicalNavigationRedirect(request);
      const releaseObservation = publicReleaseObservationV241(request);
      if (releaseObservation) console.info("public_release_v241", releaseObservation);
      const readEnv = request.method === "GET" && (["/api/session","/api/sheet","/api/data","/api/personal-cover","/api/media","/api/listing-attachments"].includes(url.pathname) || sessionNavigationV149(request))
        ? listingReadEnv(env) : env;
      const response = canonical || (url.pathname.startsWith("/api/")
        ? await handleApi(request, readEnv, context)
        : await assetsWithSessionV149(request,readEnv));
      return withSecurityHeaders(response, request);
    } catch (error) {
      const url = new URL(request.url);
      const listingRead = url.pathname === "/api/sheet" ? "sheet"
        : url.pathname === "/api/data" && ["unifiedListings", "unifiedListingDetail", "unifiedListingPhotos"].includes(url.searchParams.get("action")) ? url.searchParams.get("action") : "";
      if (listingRead && (Number(error?.statusCode) || 500) >= 500) {
        // Safe categories only: no cookies, query strings, SQL, listing data or
        // exception messages. HTTP 503 otherwise appears as runtime "ok" in Tail.
        const message = String(error?.message || "");
        const code = ["listing_snapshot_pending", "listing_snapshot_owner_unavailable"].includes(error?.code) ? error.code : "";
        console.error("listing read failed", {action:listingRead,statusCode:Number(error?.statusCode) || 500,
          category:code || (/DB is overloaded|Requests queued for too long/i.test(message) ? "d1_overloaded"
            : /D1_ERROR:.*Network connection lost/i.test(message) ? "d1_connection_lost" : "listing_read_failed")});
      }
      if (url.pathname === "/api/collector") {
        const message = String(error?.message || "");
        // Report only a category: never collector keys, URLs, body, ad text or
        // contacts. Caught HTTP 500s otherwise appear as runtime 'ok' in Tail.
        console.error("collector request failed", {category: /DB is overloaded|Requests queued for too long/i.test(message)
          ? "d1_overloaded" : /D1_ERROR:.*Network connection lost/i.test(message) ? "d1_connection_lost" : "collector_error"});
      }
      if (url.pathname === "/api/data" && ["buildingRegister", "elevatorCapacity"].includes(url.searchParams.get("action"))) {
        console.error("official-public-data request failed", {
          action: url.searchParams.get("action"),
          message: String(error?.message || error),
          statusCode: Number(error?.statusCode) || 500
        });
      }
      const callback = url.pathname === "/api/data" ? url.searchParams.get("callback") : "";
      if (callback) {
        const status = Number(error?.statusCode) || 500;
        const publicMessage = status >= 500
          ? String(error?.publicMessage || error?.message || "서버 설정을 확인해 주세요.")
          : String(error?.message || "요청에 실패했습니다.");
        return withSecurityHeaders(jsonp(callback, {
          ok: false,
          message: publicMessage,
          errorType: status >= 500 ? "upstream" : "request",
          ...(error?.code ? { code: String(error.code) } : {})
        }), request);
      }
      return withSecurityHeaders(errorResponse(error), request);
    }
  },
  async scheduled(_event, env, context) {
    const minute = new Date(_event.scheduledTime).getUTCMinutes();
    if (minute % 15 === 0) {
      context.waitUntil(refreshRestaurantActivity(env).catch(error => {
        console.warn("Restaurant map refresh failed", {
          reason: String(error?.name || "Error"),
          sourceStatus: error?.status
        });
      }));
    }
    if (minute % 15 === 5) {
      context.waitUntil(refreshTobaccoRetailers(env).catch(error => {
        console.warn("Tobacco map refresh failed", {
          reason: String(error?.name || "Error"),
          sourceStatus: error?.status
        });
      }));
    }
    context.waitUntil(runScheduledMaintenance(env, context));
    context.waitUntil((queryEnabledV152(env)?warmQueryViewsV152(env,()=>readDataRevision(env,"listings")):warmMissingListingSnapshots(env)).catch(error => {
      console.error("listing snapshot warm failed", {name: String(error?.name || "Error"), code:String(error?.code || ""),
        message:String(error?.message || "").slice(0,240), cause:String(error?.cause?.message || "").slice(0,160)});
    }));
    context.waitUntil(runScheduledCollectorRetention(env).then((report) => {
      if (!report.ok) console.error("collector-retention failed closed", report.error || report.reason);
    }));
  }
};
