/* =========================================================
   JS부동산 지도/D1 로딩 스크립트 v4.4.1
   자동업데이트 화면 상태 유지 수정본
   - 매물리스트 초기화 방지
   - 리스트 스크롤 위치 유지
   - 선택 매물 및 선택 클러스터 유지
   - AI 사이드패널 열림 상태 및 내부 스크롤 유지
   - 기존 클러스터 색상과 크기는 그대로 유지
   ========================================================= */

/* =========================================================
   JS부동산 지도/마커/클러스터 스크립트 수정본
   - 클러스터는 출처와 무관하게 기본 파란색
   - 클러스터 내부 매물이 모두 거래완료일 때만 회색
   - 거래가능 매물이 1개라도 있으면 파란색
   - 클러스터 원 크기와 기존 동작은 그대로 유지
   ========================================================= */

/* JS부동산 지도/마커/클러스터/D1 로딩 전용 스크립트 */
var jsCurrentLocationOverlayV630 = null;
var jsCurrentLocationWatchIdV630 = null;
var jsLastCurrentLocationPositionV1 = null;
var jsMapIdleTimerV638 = null;
var jsMapIdleUsesFrameV308 = false;
var jsLastIdleViewportKeyV638 = "";
var jsLastRenderedItemsV639 = [];
var jsClusterSelectionMemoryV638 = {
  singleItemIds: [],
  multiItemIdGroups: []
};
var jsPinnedClusterSelectionV6515 = null;
var jsPinnedClusterSpatialChangeIgnoreUntilV6517 = 0;
var jsMapUserNavigationIntentUntilV6525 = 0;
var jsDefaultMapCenterV6524 = {
  lat: 36.3504,
  lng: 127.3845
};
var jsDefaultMapLevelV6524 = 7;
var jsLegacyDefaultMapLevelV690 = 7;
var jsAdministrativeListSelectionV6570 = null;
var jsAutomaticDataRefreshIntervalV681 = 60 * 1000;
var jsListingsRevisionV682 = "";
var jsListingsRevisionPendingV682 = false;
var jsListingsRevisionInfoV683 = null;
var jsMapClusterEngineDefaultV690 = "world-grid";
var jsMapClusterEngineStorageKeyV690 = "js_map_cluster_engine_v690";
var jsMapResizeObserverV690 = null;
var jsMapResizeRelayoutTimerV690 = null;
var jsInitialFullListingsCacheHitV1 = false;
var jsInitialFullListingsCacheItemsV1 = null;
var jsInitialFullListingsCacheSignatureV1 = "";
var jsInitialFullListingsCacheUnifiedSignatureV1 = "";
var jsListingsLoadGenerationV1 = 0;
var jsListingsCompleteBaseV1 = false;
var jsListingsFullBaseTimerV1 = null;
var jsListingsLoadStateV65 = {phase: "idle", autoRetries: 0, retryTimer: null};

function setListingsLoadStatusV65(phase, error) {
  jsListingsLoadStateV65.phase = phase;
  jsListingsLoadStateV65.errorCode = phase === "error"
    ? error && error.name === "TimeoutError" ? "LIST_TIMEOUT"
      : Number(error && error.status) > 0 ? "LIST_HTTP_" + Number(error.status)
        : error && error.name === "TypeError" ? "LIST_NETWORK" : "LIST_RESPONSE"
    : "";
  if (jsListingsLoadStateV65.retryTimer !== null) clearTimeout(jsListingsLoadStateV65.retryTimer);
  jsListingsLoadStateV65.retryTimer = null;
  var panel = document.getElementById("jsListingsLoadStatusV65");
  var hasData = typeof window !== "undefined" && window.JSQueryListingsV152?.enabled?.()
    ? window.JSQueryListingsV152.hasCurrentData() : !!(allItems || []).length;
  // A passive refresh failure stays in diagnostic state, without covering a
  // usable list. First-load failures and expired sessions still need action.
  if (phase === "ready" || phase === "error" && hasData ||
      phase === "loading" && jsListingsCompleteBaseV1 && hasData) {
    if (panel) panel.remove();
    updateMapListingCountV825();
    return;
  }
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "jsListingsLoadStatusV65";
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "polite");
    var message = document.createElement("p");
    message.setAttribute("data-listings-load-message", "");
    var button = document.createElement("button");
    button.type = "button";
    button.addEventListener("click", function() {
      if (jsListingsLoadStateV65.phase === "auth") {
        window.dispatchEvent(new Event("js-auth-required"));
      } else retryListingsLoadV65(true);
    });
    panel.appendChild(message);
    panel.appendChild(button);
    (document.getElementById("wrap") || document.body).appendChild(panel);
  }
  panel.dataset.phase = phase;
  panel.dataset.errorCode = jsListingsLoadStateV65.errorCode;
  panel.querySelector("[data-listings-load-message]").textContent = phase === "loading"
    ? (hasData ? "최근 확인한 매물을 표시하고 최신 정보를 확인하고 있습니다." : "매물을 불러오고 있습니다. 잠시만 기다려 주세요.")
    : phase === "auth" ? "로그인이 만료되어 매물을 불러오지 못했습니다. 다시 로그인해 주세요."
      : hasData ? "최신 매물을 확인하지 못했습니다. 최근 확인한 목록을 표시하고 있습니다."
        : "매물을 불러오지 못했습니다. " +
          (jsListingsLoadStateV65.errorCode === "LIST_TIMEOUT" ? "목록 응답이 지연되었습니다. " :
            jsListingsLoadStateV65.errorCode.indexOf("LIST_HTTP_") === 0 ? "서버 응답을 확인해야 합니다. " :
              jsListingsLoadStateV65.errorCode === "LIST_NETWORK" ? "서버와 연결하지 못했습니다. " : "목록 응답을 확인해야 합니다. ") +
          "다시 시도해 주세요. (" + jsListingsLoadStateV65.errorCode + ")";
  var retry = panel.querySelector("button");
  retry.hidden = phase === "loading";
  retry.textContent = phase === "auth" ? "다시 로그인" : "다시 불러오기";
  updateMapListingCountV825();
}

function retryListingsLoadV65(manual) {
  if (isLoadingSheet || jsListingsLoadStateV65.phase !== "error") return false;
  if (!manual && (jsListingsCompleteBaseV1 || jsListingsLoadStateV65.autoRetries >= 1 ||
      document.visibilityState === "hidden" || navigator.onLine === false)) return false;
  if (manual) jsListingsLoadStateV65.autoRetries = 0;
  else jsListingsLoadStateV65.autoRetries += 1;
  // Retry a read only. Default ETag revalidation avoids rebuilding the server
  // snapshot; existing cards, filters, drafts and checked selections survive.
  return loadSheet(jsListingsCompleteBaseV1, false);
}

window.addEventListener("js-listing-trade-mode-change", function(event) {
  ensureSaleYieldLegendV185();
  if (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.enabled()) {
    if (window.JSQueryListingsV152.needsQuery()) window.JSQueryListingsV152.load(true, false);
    return;
  }
  var nextScope = event.detail.mode === "lease" ? "lease" : "all";
  if (!(isLoadingSheet && window.jsListingsRequestedScopeV123 !== nextScope) &&
      !(window.jsListingsDatasetScopeV123 === "lease" && nextScope === "all")) return;
  // A complete lease catalog is not evidence that the sale catalog is empty.
  jsListingsLoadGenerationV1 += 1; isLoadingSheet = false;
  jsListingsCompleteBaseV1 = false; allItems = []; currentItems = [];
  window.jsInitialFullListingsLoadingV1 = true;
  if (window.JSDataAccessV6) window.JSDataAccessV6.invalidateRead("listingsCsv");
  if (window.JSUnifiedListingsV8) window.JSUnifiedListingsV8.invalidatePendingLoad();
  showList([]); loadSheet(false, false);
});

window.addEventListener("online", function() { retryListingsLoadV65(false); });
window.addEventListener("js-auth-restored", function() {
  if (jsListingsLoadStateV65.phase !== "auth") return;
  jsListingsLoadStateV65.phase = "error";
  retryListingsLoadV65(true);
});
document.addEventListener("visibilitychange", function() {
  if (document.visibilityState === "visible") retryListingsLoadV65(false);
});


/*
 * v6.9.0 당근형 고정 공간 클러스터 전환 장치
 * - 기본값은 지도 전체에 고정된 world-grid입니다.
 * - 문제가 생기면 URL `?clusterEngine=legacy` 또는 아래 공개 API로
 *   기존 화면 픽셀 격자를 즉시 다시 사용할 수 있습니다.
 * - 매물/DB는 건드리지 않고 표시 계산만 전환합니다.
 */
function normalizeMapClusterEngineV690(value) {
  return String(value || "").trim().toLowerCase() === "legacy"
    ? "legacy"
    : "world-grid";
}


function getMapClusterEngineV690() {
  var queryMode = "";
  try {
    queryMode = new URLSearchParams(window.location.search || "").get("clusterEngine") || "";
  } catch (_) {}
  if (queryMode) return normalizeMapClusterEngineV690(queryMode);

  var runtimeMode = String(window.JS_MAP_CLUSTER_ENGINE_V690 || "").trim();
  if (runtimeMode) return normalizeMapClusterEngineV690(runtimeMode);

  try {
    var storedMode = window.localStorage.getItem(jsMapClusterEngineStorageKeyV690);
    if (storedMode) return normalizeMapClusterEngineV690(storedMode);
  } catch (_) {}

  return jsMapClusterEngineDefaultV690;
}


function shouldUseWorldGridClustersV690() {
  return getMapClusterEngineV690() === "world-grid";
}


function syncMapClusterEngineClassV690() {
  if (typeof document === "undefined" || !document.documentElement) return;
  var stable = shouldUseWorldGridClustersV690();
  document.documentElement.classList.toggle("js-world-grid-clusters-v690", stable);
  document.documentElement.classList.toggle("js-legacy-grid-clusters-v690", !stable);
}


function setMapClusterEngineV690(mode, persist) {
  var normalized = normalizeMapClusterEngineV690(mode);
  window.JS_MAP_CLUSTER_ENGINE_V690 = normalized;

  if (persist !== false) {
    try {
      window.localStorage.setItem(jsMapClusterEngineStorageKeyV690, normalized);
    } catch (_) {}
  }

  syncMapClusterEngineClassV690();
  if (typeof applyFilter === "function") applyFilter();
  return normalized;
}


window.JSMapClusterEngineV690 = {
  get: getMapClusterEngineV690,
  set: setMapClusterEngineV690,
  useStable: function() { return setMapClusterEngineV690("world-grid"); },
  useLegacy: function() { return setMapClusterEngineV690("legacy"); }
};

syncMapClusterEngineClassV690();


function relayoutMapPreservingCenterV690(forcedCenter) {
  if (!map || typeof map.relayout !== "function") return;
  var center = forcedCenter || (typeof map.getCenter === "function" ? map.getCenter() : null);
  map.relayout();
  if (center && typeof map.setCenter === "function") map.setCenter(center);
}


function setupMapViewportRelayoutV690(mapElement) {
  if (!mapElement) return;

  var scheduleRelayout = function() {
    if (jsMapResizeRelayoutTimerV690) clearTimeout(jsMapResizeRelayoutTimerV690);
    jsMapResizeRelayoutTimerV690 = setTimeout(function() {
      jsMapResizeRelayoutTimerV690 = null;
      relayoutMapPreservingCenterV690();
    }, 40);
  };

  if (typeof ResizeObserver === "function") {
    jsMapResizeObserverV690 = new ResizeObserver(scheduleRelayout);
    jsMapResizeObserverV690.observe(mapElement);
  }
  window.addEventListener("resize", scheduleRelayout);

  /*
   * 인증 해제 직후 비동기 CSS가 적용되면 지도 폭이 약 1,280px에서
   * 실제 지도 영역으로 줄어듭니다. 초기 중심을 세 번 짧게 보정해
   * 5개 구가 오른쪽 목록 뒤로 밀리지 않게 합니다.
   */
  var overviewCenter = new kakao.maps.LatLng(
    jsDefaultMapCenterV6524.lat,
    jsDefaultMapCenterV6524.lng
  );
  [0, 140, 480].forEach(function(delay) {
    setTimeout(function() {
      if (Date.now() <= jsMapUserNavigationIntentUntilV6525) return;
      relayoutMapPreservingCenterV690(overviewCenter);
    }, delay);
  });
}


function fetchDataRevisionV682(scope) {
  if (window.JSDataAccessV6) {
    return window.JSDataAccessV6.read("dataRevision", {
      scope: scope || "listings",
      since: (scope || "listings") === "listings" ? jsListingsRevisionV682 : undefined
    }, { errorMessage: "Data revision check failed" }).then(function(result) {
      if ((scope || "listings") === "listings") jsListingsRevisionInfoV683 = result || null;
      return String(result && result.revision || "");
    });
  }
  var api = window.saveApiURL || "/api/data";
  var query = new URLSearchParams({
    action: "dataRevision",
    scope: scope || "listings",
    _: String(Date.now())
  });
  if ((scope || "listings") === "listings") { query.set("since", jsListingsRevisionV682); query.set("deltaVersion", "142"); }
  return fetch(api + "?" + query.toString(), {
    credentials: "same-origin",
    cache: "no-store"
  }).then(function(response) {
    if (!response.ok) throw new Error("Data revision check failed (HTTP " + response.status + ")");
    return response.json();
  }).then(function(result) {
    if ((scope || "listings") === "listings") jsListingsRevisionInfoV683 = result || null;
    return String(result && result.revision || "");
  });
}

function listingChangeRowToItemV683(row, index) {
  var item = {
    name: clean(row.title), address: clean(row.address), room: clean(row.room), type: clean(row.listing_type),
    deposit: Number(row.deposit) || 0, rent: Number(row.monthly_rent) || 0,
    fee: Number(row.maintenance_fee) || 0, premium: Number(row.premium) || 0, area: Number(row.area_m2) || 0,
    displayValuePresence: {
      deposit: row.deposit !== null && row.deposit !== "", rent: row.monthly_rent !== null && row.monthly_rent !== "",
      fee: row.maintenance_fee !== null && row.maintenance_fee !== "", premium: row.premium !== null && row.premium !== "",
      area: row.area_m2 !== null && row.area_m2 !== ""
    },
    landlordPhone: clean(row.landlord_phone), tenantPhone: clean(row.tenant_phone),
    memo: String(row.operating_memo == null ? "" : row.operating_memo).trim(), state: clean(row.status), regDate: clean(row.first_collected_at),
    source: clean(row.main_source), propertyId: clean(row.property_id), sourceLink: clean(row.source_url),
    contactListRaw: String(row.contacts_json == null ? "" : row.contacts_json).trim(),
    buildingYear: clean(row.building_year), buildingElevators: Number(row.building_elevators) || 0,
    buildingElevatorCapacity: Number(row.building_elevator_capacity) || 0,
    buildingApprovalDate: clean(row.building_approval_date), buildingInfoCheckedAt: clean(row.building_info_checked_at),
    buildingInfoStatus: clean(row.building_info_status), registrationAt: clean(row.registration_at),
    lastCollectedAt: clean(row.last_collected_at),
    sourceSnapshotKey: clean(row.source_snapshot_key),
    sourceAvailabilityV129: clean(row.source_availability_v129),
    holdReason: clean(row.hold_reason),
    holdNotePresent: Number(row.hold_note_present) === 1,
    tradeType: clean(row.trade_type) || "lease",
    saleCategory: clean(row.sale_category),
    salePrice: row.sale_price === null || row.sale_price === "" ? null : Number(row.sale_price),
    saleDetails: parseDirectSaleDetailsV1(row.sale_details_json),
    latitude: row.latitude === null || row.latitude === "" ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === "" ? null : Number(row.longitude),
    sheetRow: Number(index || 0) + 1, latlng: null
  };
  if (Number.isFinite(item.latitude) && Number.isFinite(item.longitude) && window.kakao && kakao.maps) {
    item.latlng = new kakao.maps.LatLng(item.latitude, item.longitude);
  }
  item.key = itemKey(item);
  return item;
}

function notifyListingsSnapshotV1(kind, revision) {
  if (typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
  window.dispatchEvent(new CustomEvent("js-listings-full-snapshot", {
    detail: {kind: kind, revision: String(revision || "")}
  }));
}

function applyListingChangesV683(info) {
  var ids = info && Array.isArray(info.changeIds) ? info.changeIds.map(clean).filter(Boolean) : [];
  if (!ids.length || ids.length > 1024 || info.fullReload) return Promise.resolve(false);
  if (typeof jsListingsCompleteBaseV1 !== "undefined" && jsListingsCompleteBaseV1 && window.JSListingRefreshV1 && typeof window.JSListingRefreshV1.refreshMoved === "function") {
    return window.JSListingRefreshV1.refreshMoved({affectedPropertyIds:ids,deferCacheV125:true,collectorDeltaV142:true}).then(async function(applied) {
      if (!applied) return false;
      jsListingsRevisionV682 = String(info.revision || jsListingsRevisionV682);
      setListingsLoadStatusV65("ready");
      await persistCompleteDeltaCacheV125(jsListingsRevisionV682,true);
      return true;
    });
  }
  var generationV1 = jsListingsLoadGenerationV1;
  var request = window.JSDataAccessV6
    ? window.JSDataAccessV6.read("listingChanges", { ids: ids.join(",") }, { errorMessage: "Listing delta failed" })
    : fetch((window.saveApiURL || "/api/data") + "?" + new URLSearchParams({ action: "listingChanges", ids: ids.join(","), _: String(Date.now()) }).toString(), {
    credentials: "same-origin", cache: "no-store"
  }).then(function(response) {
    if (!response.ok) throw new Error("Listing delta failed (HTTP " + response.status + ")");
    return response.json();
  });
  return request.then(function(result) {
    if (generationV1 !== jsListingsLoadGenerationV1) return false;
    var changed = {};
    ids.forEach(function(id) { changed[id] = true; });
    var retained = (allItems || []).filter(function(item) { return !changed[clean(item && item.propertyId)]; });
    var replacements = (result.items || []).map(listingChangeRowToItemV683).filter(function(item) {
      return item.address && item.state !== "deleted";
    });
    // Capture at commit time, after any scrolling/selection during the read.
    var view = captureAutoUpdateViewState();
    view.preserveVisibleListV1 = false;
    var previousPreserve = preserveActionSelectionDuringRender;
    preserveActionSelectionDuringRender = true;
    try {
      allItems = retained.concat(replacements);
      // A bounded master delta must not wait behind a full originals download.
      if (window.JSUnifiedListingsV8 && typeof window.JSUnifiedListingsV8.attach === "function") {
        window.JSUnifiedListingsV8.attach(allItems);
      }
      notifyListingsSnapshotV1("delta", info && info.revision);
      updateTypeOptions(allItems);
      applyFilter();
      restoreAutoUpdateViewState(view);
    } finally {
      preserveActionSelectionDuringRender = previousPreserve;
    }
    updateErrorStatus();
    var status = document.getElementById("status");
    if (status) status.textContent = "변경된 매물 " + ids.length + "건만 동기화했습니다.";
    return true;
  });
}


function rememberListingsRevisionV682() {
  // The baseline belongs to the downloaded CSV, never to an unrelated latest-revision response.
  return refreshListingsWhenChangedV682();
}


function refreshListingsWhenChangedV682() {
  if (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.enabled()) return window.JSQueryListingsV152.poll();
  if (jsListingsRevisionPendingV682 || isLoadingSheet) return;
  if (!jsListingsCompleteBaseV1 && (jsListingsLoadStateV65.phase === "error" || jsListingsLoadStateV65.phase === "auth")) return;
  jsListingsRevisionPendingV682 = true;
  var generationV1 = typeof jsListingsLoadGenerationV1 === "number" ? jsListingsLoadGenerationV1 : 0;
  return fetchDataRevisionV682("listings").then(function(revision) {
    if (generationV1 !== (typeof jsListingsLoadGenerationV1 === "number" ? jsListingsLoadGenerationV1 : 0)) return;
    if (!revision) return;
    if (!jsListingsRevisionV682) {
      return loadSheet(true, true, false, revision);
    }
    if (revision === jsListingsRevisionV682) {
      // A failed refresh can leave a complete, unchanged snapshot on screen.
      // Once the server verifies that exact revision, the old warning is no
      // longer true. Do not require another full download just to clear it.
      if (revision !== "0" && jsListingsCompleteBaseV1 && jsListingsLoadStateV65.phase === "error") setListingsLoadStatusV65("ready");
      return recoverOriginalMetadataV1(generationV1);
    }
    return applyListingChangesV683(jsListingsRevisionInfoV683).then(function(applied) {
      if (generationV1 !== (typeof jsListingsLoadGenerationV1 === "number" ? jsListingsLoadGenerationV1 : 0)) return;
      if (applied) {
        jsListingsRevisionV682 = revision;
        if (revision !== "0" && jsListingsCompleteBaseV1 && jsListingsLoadStateV65.phase === "error") setListingsLoadStatusV65("ready");
        return;
      }
      return loadSheet(true, true, false, revision);
    });
  }).catch(function(error) {
    console.warn("Listing revision check failed", error);
  }).then(function() {
    jsListingsRevisionPendingV682 = false;
  });
}


function resetToDaejeonOverviewV6524() {
  if (!map || !window.kakao || !kakao.maps) return;
  map.setLevel(shouldUseWorldGridClustersV690()
    ? jsDefaultMapLevelV6524
    : jsLegacyDefaultMapLevelV690);
  map.setCenter(new kakao.maps.LatLng(
    jsDefaultMapCenterV6524.lat,
    jsDefaultMapCenterV6524.lng
  ));
}


window.resetToDaejeonOverviewV6524 = resetToDaejeonOverviewV6524;


function getMapSpatialKeyV6515() {
  if (!map) return "";
  var center = map.getCenter();
  return [
    map.getLevel(),
    center ? center.getLat().toFixed(6) : "",
    center ? center.getLng().toFixed(6) : ""
  ].join("|");
}


function getPinnedClusterItemsV6515() {
  var pin = jsPinnedClusterSelectionV6515;
  if (!pin || !pin.itemIdentities || !pin.itemIdentities.length) return [];
  var byIdentity = Object.create(null);
  (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.active()
    ? window.JSQueryListingsV152.navigationItems() : allItems || []).forEach(function(item) {
    var identity = getStableItemIdentityV638(item);
    if (identity) byIdentity[identity] = item;
  });
  var pinnedItems = pin.itemIdentities.map(function(identity) {
    return byIdentity[identity] || null;
  }).filter(Boolean);
  // Resolve only the pinned masters through the current advertisement filters.
  // Canonical prices can differ from the original that matched the rent bound.
  if (typeof getFilteredItems === "function") {
    return getFilteredItems({items: pinnedItems, includeUnlocated: true, ignoreMapBounds: true});
  }
  if (Number(window.newListingDays || 0) === 1 && window.JSTodayListingsV1) {
    pinnedItems = pinnedItems.filter(function(item) { return window.JSTodayListingsV1.matches(item); });
  }
  return pinnedItems;
}


function restrictFavoriteMapPinnedSelectionV1(items) {
  if (!window.favoriteOnly || !String(window.activeFavoriteFolderId || "").trim()) return;
  var pin = jsPinnedClusterSelectionV6515;
  if (!pin || !Array.isArray(pin.itemIdentities)) return;

  // A folder's map selection must not retain a listing removed from that folder.
  // Prune the stored snapshot too, so closing detail or returning from a link
  // cannot bring the removed row back from allItems.
  var allowed = Object.create(null);
  (items || []).forEach(function(item) {
    var identity = getStableItemIdentityV638(item);
    if (identity) allowed[identity] = true;
  });
  function retain(identities) {
    return (identities || []).filter(function(identity) { return !!allowed[identity]; });
  }
  pin.itemIdentities = retain(pin.itemIdentities);
  if (!pin.itemIdentities.length) {
    clearPinnedClusterSelectionV6515(true);
    return;
  }

  var snapshot = pin.snapshot;
  if (!snapshot) return;
  snapshot.singleItemIds = retain(snapshot.singleItemIds);
  snapshot.multiItemIdGroups = (snapshot.multiItemIdGroups || []).map(retain).filter(function(group) {
    return group.length > 0;
  });
  if (snapshot.selectedItemIdentity && !allowed[snapshot.selectedItemIdentity]) {
    snapshot.selectedItemIdentity = "";
    if (typeof clearLinkedListingSelectionV845 === "function") {
      clearLinkedListingSelectionV845();
    } else {
      selectedItemKey = null;
      selectedListCardIdV845 = null;
    }
  }
  jsClusterSelectionMemoryV638.singleItemIds = snapshot.singleItemIds.slice();
  jsClusterSelectionMemoryV638.multiItemIdGroups = snapshot.multiItemIdGroups.map(function(group) {
    return group.slice();
  });
}


function pinCurrentClusterSelectionV6515() {
  var snapshot = captureClusterSelectionSnapshotV638();
  var itemIdentities = [];
  var seen = Object.create(null);
  var groups = snapshot.multiClusterMode
    ? (snapshot.multiItemIdGroups || [])
    : [snapshot.singleItemIds || []];

  groups.forEach(function(group) {
    (group || []).forEach(function(identity) {
      if (!identity || seen[identity]) return;
      seen[identity] = true;
      itemIdentities.push(identity);
    });
  });

  if (!itemIdentities.length) {
    jsPinnedClusterSelectionV6515 = null;
    return;
  }

  jsPinnedClusterSelectionV6515 = {
    spatialKey: getMapSpatialKeyV6515(),
    snapshot: snapshot,
    itemIdentities: itemIdentities
  };
}


function includeSeparatedMasterInPinnedSelectionV225(sourceId, targetId, temporaryIds) {
  var pin = jsPinnedClusterSelectionV6515, source = 'property:' + String(sourceId), target = 'property:' + String(targetId);
  var temporary = new Set((temporaryIds || []).map(function(id) { return 'property:' + id; }));
  if (!pin || !pin.itemIdentities.some(function(id) { return id === source || temporary.has(id); })) return;
  function extend(ids) { ids = ids || []; return Array.from(new Set(ids.map(function(id) { return temporary.has(id) ? target : id; }).concat(ids.includes(source) ? [target] : []))); }
  pin.itemIdentities = extend(pin.itemIdentities);
  if (pin.snapshot) {
    pin.snapshot.singleItemIds = extend(pin.snapshot.singleItemIds);
    pin.snapshot.multiItemIdGroups = (pin.snapshot.multiItemIdGroups || []).map(extend);
    if (temporary.has(pin.snapshot.selectedItemIdentity)) pin.snapshot.selectedItemIdentity = target;
    jsClusterSelectionMemoryV638.singleItemIds = pin.snapshot.singleItemIds.slice();
    jsClusterSelectionMemoryV638.multiItemIdGroups = pin.snapshot.multiItemIdGroups.map(function(ids) { return ids.slice(); });
  }
}

function clearPinnedClusterSelectionV6515(clearSelection) {
  jsPinnedClusterSelectionV6515 = null;
  jsPinnedClusterSpatialChangeIgnoreUntilV6517 = 0;
  if (!clearSelection) return;
  selectedGroupKey = null;
  selectedGroupKeys = [];
  if (typeof clearLinkedListingSelectionV845 === "function") {
    clearLinkedListingSelectionV845();
  } else {
    selectedItemKey = null;
    selectedListCardIdV845 = null;
  }
  jsClusterSelectionMemoryV638.singleItemIds = [];
  jsClusterSelectionMemoryV638.multiItemIdGroups = [];
}


function preservePinnedClusterSelectionDuringRelayoutV6517(durationMs) {
  if (!jsPinnedClusterSelectionV6515) return;
  var keepMs = Math.max(600, Number(durationMs) || 1200);
  jsPinnedClusterSpatialChangeIgnoreUntilV6517 = Math.max(
    jsPinnedClusterSpatialChangeIgnoreUntilV6517,
    Date.now() + keepMs
  );
}


function keepPinnedClusterSelectionAcrossTransientUiV6525(durationMs) {
  if (!jsPinnedClusterSelectionV6515) return;

  jsPinnedClusterSelectionV6515.snapshot = captureClusterSelectionSnapshotV638();
  jsPinnedClusterSelectionV6515.spatialKey = getMapSpatialKeyV6515();
  preservePinnedClusterSelectionDuringRelayoutV6517(durationMs || 2400);
}


function restorePinnedClusterSelectionAfterTransientUiV6525() {
  if (!jsPinnedClusterSelectionV6515) return;

  jsPinnedClusterSelectionV6515.spatialKey = getMapSpatialKeyV6515();
  restoreClusterSelectionSnapshotV638(jsPinnedClusterSelectionV6515.snapshot);

  var pinnedItems = getPinnedClusterItemsV6515();
  if (pinnedItems.length && typeof showList === "function") {
    showList(pinnedItems);
  }

  var statusElement = document.getElementById("status");
  if (statusElement && pinnedItems.length) {
    statusElement.textContent = "선택 매물 " + pinnedItems.length + "개";
  }

  if (typeof redrawSelectedMarkers === "function") {
    redrawSelectedMarkers();
  }
}


function markMapUserNavigationIntentV6525(event) {
  var target = event && event.target;
  if (target && target.closest && target.closest(".circle-marker")) return;
  jsMapUserNavigationIntentUntilV6525 = Date.now() + 1800;
}


function shouldClearPinnedClusterForMapNavigationV6525() {
  if (!jsPinnedClusterSelectionV6515) return true;
  if (document.visibilityState === "hidden") return false;
  if (document.body.classList.contains("roadview-modal-open")) return false;
  if (Date.now() <= jsPinnedClusterSpatialChangeIgnoreUntilV6517) return false;
  return Date.now() <= jsMapUserNavigationIntentUntilV6525;
}


function closeOpenListingDetailsForMapSelectionV6525() {
  if (
    window.JSUnifiedListingsV8 &&
    typeof window.JSUnifiedListingsV8.close === "function"
  ) {
    window.JSUnifiedListingsV8.close();
  }

}


window.keepPinnedClusterSelectionAcrossTransientUiV6525 =
  keepPinnedClusterSelectionAcrossTransientUiV6525;
window.restorePinnedClusterSelectionAfterTransientUiV6525 =
  restorePinnedClusterSelectionAfterTransientUiV6525;


function getStableItemIdentityV638(item) {
  if (!item) return "";

  var propertyId = String(item.propertyId || "").trim();
  if (propertyId) return "property:" + propertyId;

  var itemKeyValue = String(item.key || "").trim();
  if (itemKeyValue) return "key:" + itemKeyValue;

  return "location:" + [
    item.address || "",
    item.room || "",
    item.type || ""
  ].map(function(value) {
    return String(value).trim();
  }).join("|");
}


function getItemsDataSignatureV638(items) {
  var hash = 2166136261;
  var count = 0;

  (items || []).forEach(function(item) {
    count += 1;
    [
      item.propertyId,
      item.key,
      item.name,
      item.address,
      item.room,
      item.type,
      item.deposit,
      item.rent,
      item.fee,
      item.premium,
      item.area,
      item.landlordPhone,
      item.tenantPhone,
      item.memo,
      item.state,
      item.regDate,
      item.source,
      item.sourceLink,
      item.contactListRaw,
      item.buildingYear,
      item.buildingElevators,
      item.buildingApprovalDate,
      item.buildingInfoCheckedAt,
      item.buildingInfoStatus,
      item.registrationAt,
      item.lastCollectedAt,
      item.latitude,
      item.longitude,
      item.buildingElevatorCapacity,
      item.tradeType,
      item.saleCategory,
      item.salePrice,
      item.sourceSnapshotKey,
      JSON.stringify(item.manualFinancialFieldsV106 || []),
      item.sheetRow
    ].forEach(function(value) {
      var textValue = String(value == null ? "" : value) + "\u001f";
      for (var i = 0; i < textValue.length; i++) {
        hash ^= textValue.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
    });
  });

  return count + ":" + (hash >>> 0).toString(16);
}


function getClusterItemIdentitiesV638(cluster) {
  var seen = Object.create(null);

  return ((cluster && cluster.items) || []).map(function(item) {
    return getStableItemIdentityV638(item);
  }).filter(function(identity) {
    if (!identity || seen[identity]) return false;
    seen[identity] = true;
    return true;
  });
}


function findClusterOverlayByKeyV638(groupKey) {
  if (!groupKey) return null;

  return (overlays || []).find(function(overlay) {
    return overlay && overlay.__cluster && overlay.__cluster.key === groupKey;
  }) || null;
}


function findItemByStableIdentityV638(identity) {
  if (!identity) return null;

  var currentItem = (allItems || []).find(function(item) {
    return getStableItemIdentityV638(item) === identity;
  }) || null;

  if (currentItem) return currentItem;

  for (var i = 0; i < (overlays || []).length; i++) {
    var cluster = overlays[i] && overlays[i].__cluster;
    var items = cluster && cluster.items ? cluster.items : [];
    var matched = items.find(function(item) {
      return getStableItemIdentityV638(item) === identity;
    });

    if (matched) return matched;
  }

  return null;
}


function findBestClusterOverlayV638(itemIdentities, preferredIdentity, usedKeys) {
  var identitySet = Object.create(null);
  (itemIdentities || []).forEach(function(identity) {
    if (identity) identitySet[identity] = true;
  });

  var bestOverlay = null;
  var bestScore = 0;

  (overlays || []).forEach(function(overlay) {
    if (!overlay || !overlay.__cluster) return;
    if (usedKeys && usedKeys[overlay.__cluster.key]) return;

    var overlapCount = 0;
    var hasPreferredItem = false;

    (overlay.__cluster.items || []).forEach(function(item) {
      var identity = getStableItemIdentityV638(item);
      if (identitySet[identity]) overlapCount += 1;
      if (preferredIdentity && identity === preferredIdentity) {
        hasPreferredItem = true;
      }
    });

    var score = overlapCount + (hasPreferredItem ? 100000 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestOverlay = overlay;
    }
  });

  return bestScore > 0 ? bestOverlay : null;
}


function captureClusterSelectionSnapshotV638() {
  var selectedItem = selectedListCardIdV845 && typeof getLinkedSelectionCardIdV845 === "function"
    ? (allItems || []).find(function(item) {
        return getLinkedSelectionCardIdV845(item) === selectedListCardIdV845;
      }) || null
    : null;
  if (!selectedItem && selectedItemKey) {
    selectedItem = (allItems || []).find(function(item) {
      return item && item.key === selectedItemKey;
    }) || null;
  }

  if (!selectedItem && selectedItemKey) {
    (overlays || []).some(function(overlay) {
      selectedItem = ((overlay && overlay.__cluster && overlay.__cluster.items) || []).find(function(item) {
        if (!item) return false;
        return selectedListCardIdV845 && typeof getLinkedSelectionCardIdV845 === "function"
          ? getLinkedSelectionCardIdV845(item) === selectedListCardIdV845
          : item.key === selectedItemKey;
      }) || null;
      return !!selectedItem;
    });
  }

  var selectedItemIdentity = getStableItemIdentityV638(selectedItem);
  var singleItemIds = [];
  var singleOverlay = findClusterOverlayByKeyV638(selectedGroupKey);

  if (singleOverlay) {
    singleItemIds = getClusterItemIdentitiesV638(singleOverlay.__cluster);
    jsClusterSelectionMemoryV638.singleItemIds = singleItemIds.slice();
  } else if (selectedItemIdentity) {
    singleItemIds = jsClusterSelectionMemoryV638.singleItemIds.length
      ? jsClusterSelectionMemoryV638.singleItemIds.slice()
      : [selectedItemIdentity];
  } else if (selectedGroupKey) {
    singleItemIds = jsClusterSelectionMemoryV638.singleItemIds.slice();
  } else {
    jsClusterSelectionMemoryV638.singleItemIds = [];
  }

  var multiItemIdGroups = [];
  if (multiClusterMode && (selectedGroupKeys || []).length) {
    selectedGroupKeys.forEach(function(groupKey) {
      var selectedOverlay = findClusterOverlayByKeyV638(groupKey);
      if (selectedOverlay) {
        multiItemIdGroups.push(getClusterItemIdentitiesV638(selectedOverlay.__cluster));
      }
    });

    if (multiItemIdGroups.length) {
      jsClusterSelectionMemoryV638.multiItemIdGroups = multiItemIdGroups.map(function(group) {
        return group.slice();
      });
    } else {
      multiItemIdGroups = jsClusterSelectionMemoryV638.multiItemIdGroups.map(function(group) {
        return group.slice();
      });
    }
  } else {
    jsClusterSelectionMemoryV638.multiItemIdGroups = [];
  }

  return {
    selectedItemIdentity: selectedItemIdentity,
    singleItemIds: singleItemIds,
    multiItemIdGroups: multiItemIdGroups,
    multiClusterMode: !!multiClusterMode
  };
}


function restoreClusterSelectionSnapshotV638(snapshot) {
  if (!snapshot) return;

  var preferredIdentity = snapshot.selectedItemIdentity || "";
  var restoredItem = findItemByStableIdentityV638(preferredIdentity);
  if (restoredItem) {
    selectedItemKey = restoredItem.key;
    selectedListCardIdV845 = typeof getLinkedSelectionCardIdV845 === "function"
      ? getLinkedSelectionCardIdV845(restoredItem)
      : "";
  }

  if (snapshot.multiClusterMode) {
    var usedKeys = Object.create(null);
    var restoredGroupKeys = [];

    (snapshot.multiItemIdGroups || []).forEach(function(itemIdentities) {
      var matchedOverlay = findBestClusterOverlayV638(itemIdentities, "", usedKeys);
      if (!matchedOverlay || !matchedOverlay.__cluster) return;

      var matchedKey = matchedOverlay.__cluster.key;
      usedKeys[matchedKey] = true;
      restoredGroupKeys.push(matchedKey);
    });

    selectedGroupKey = null;
    selectedGroupKeys = restoredGroupKeys;
    jsClusterSelectionMemoryV638.multiItemIdGroups = (snapshot.multiItemIdGroups || []).map(function(group) {
      return group.slice();
    });
    return;
  }

  selectedGroupKeys = [];

  var singleIds = (snapshot.singleItemIds || []).slice();
  if (!singleIds.length && preferredIdentity) singleIds.push(preferredIdentity);

  var matchedSingleOverlay = findBestClusterOverlayV638(
    singleIds,
    preferredIdentity,
    null
  );

  selectedGroupKey = matchedSingleOverlay && matchedSingleOverlay.__cluster
    ? matchedSingleOverlay.__cluster.key
    : null;

  jsClusterSelectionMemoryV638.singleItemIds = singleIds;
}


function updateCurrentLocationOverlayV630(position, displayOnly) {
  if (
    displayOnly !== true &&
    window.JSKakaoNavigation &&
    typeof window.JSKakaoNavigation.rememberPosition === "function"
  ) {
    window.JSKakaoNavigation.rememberPosition(position);
  }

  if (!position || !position.coords || !map || !window.kakao) return;
  if (displayOnly !== true) jsLastCurrentLocationPositionV1 = position;

  var lat = Number(position.coords.latitude);
  var lng = Number(position.coords.longitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  var coords = new kakao.maps.LatLng(lat, lng);

  if (!jsCurrentLocationOverlayV630) {
    var content = document.createElement("div");
    content.className = "js-current-location-dot-v630";
    content.setAttribute("title", "현재 위치");

    jsCurrentLocationOverlayV630 = new kakao.maps.CustomOverlay({
      position: coords,
      content: content,
      xAnchor: 0.5,
      yAnchor: 0.5,
      zIndex: 20000
    });

    jsCurrentLocationOverlayV630.setMap(map);
  } else {
    jsCurrentLocationOverlayV630.setPosition(coords);
    jsCurrentLocationOverlayV630.setMap(map);
  }
  // A waiting explicit navigation can consume the ordinary watcher's fresh fix.
  // Dot updates by themselves still never move or zoom the map.
  if (displayOnly !== true && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent("js-current-location-fix-v100", {detail:{position:position}}));
  }
}


function startCurrentLocationTrackingV630() {
  if (!navigator.geolocation || jsCurrentLocationWatchIdV630 !== null) return;

  try {
    jsCurrentLocationWatchIdV630 = navigator.geolocation.watchPosition(
      updateCurrentLocationOverlayV630,
      function(error) {
        console.warn("현재 위치 표시 실패", error);
        if (error && error.code === 1 && jsCurrentLocationWatchIdV630 !== null) {
          jsLastCurrentLocationPositionV1 = null;
          navigator.geolocation.clearWatch(jsCurrentLocationWatchIdV630);
          jsCurrentLocationWatchIdV630 = null;
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 8000,
        timeout: 15000
      }
    );
  } catch (error) {
    console.warn("현재 위치 추적 시작 실패", error);
  }
}


function groupByAddress(items) {
  var grouped = {};

  items.forEach(function(item) {
    var key = item.address;

    if (!grouped[key]) {
      grouped[key] = {
        key: key,
        address: item.address,
        latlng: item.latlng,
        items: []
      };
    }

    grouped[key].items.push(item);
  });

  return Object.values(grouped);
}


function getClusterDistance() {
  var level = map.getLevel();

  /*
   * 화면을 일정한 격자로 나눌 때 사용하는 한 칸의 크기입니다.
   * 확대 단계에서도 클러스터 원보다 충분히 넓게 유지해 겹침을 막고,
   * 축소할수록 한 칸을 넓혀 더 많은 매물을 한 묶음으로 표시합니다.
   */
  if (level <= 3) return 64;
  if (level <= 5) return 72;
  if (level <= 7) return 80;
  if (level <= 9) return 88;
  return 96;
}


function getWorldGridCellSizeMetersV690(level) {
  var value = Number(level) || 0;
  if (typeof window !== "undefined" && window.JSListingTradeV1?.getMode?.() === "lease") {
    return 960 / Math.pow(2, 6 - Math.max(2, Math.min(6, value || 6)));
  }

  /*
   * 카카오 레벨이 한 단계 확대될 때 고정 공간 칸도 절반으로 줄입니다.
   * 같은 레벨에서 지도를 드래그하면 이 경계는 움직이지 않습니다.
   * 동 단위 다음 첫 공간 단계는 1.28km로 넉넉히 묶어 큰 클러스터를
   * 먼저 보여주고, 그 다음 단계부터 절반씩 자연스럽게 분해합니다.
   */
  if (value >= 6) return 1280;
  if (value === 5) return 640;
  if (value === 4) return 320;
  if (value === 3) return 160;
  return 80;
}


function toWorldMercatorMetersV690(lat, lng) {
  var earthRadius = 6378137;
  var limitedLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
  var longitude = Number(lng) || 0;
  var latRadians = limitedLat * Math.PI / 180;

  return {
    x: earthRadius * longitude * Math.PI / 180,
    y: earthRadius * Math.log(Math.tan(Math.PI / 4 + latRadians / 2))
  };
}


function createWorldGridClustersV690(addressGroups, level) {
  var cellSize = getWorldGridCellSizeMetersV690(level);
  var cells = Object.create(null);

  (addressGroups || []).forEach(function(group) {
    if (!group || !group.latlng) return;
    var lat = Number(group.latlng.getLat());
    var lng = Number(group.latlng.getLng());
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    var point = toWorldMercatorMetersV690(lat, lng);
    var cellX = Math.floor(point.x / cellSize);
    var cellY = Math.floor(point.y / cellSize);
    var cellKey = cellX + ":" + cellY;

    if (!cells[cellKey]) {
      cells[cellKey] = {
        cellX: cellX,
        cellY: cellY,
        cellSizeMeters: cellSize,
        groups: [],
        items: [],
        latitudeTotal: 0,
        longitudeTotal: 0,
        addressPointCount: 0,
        worldGrid: true
      };
    }

    cells[cellKey].groups.push(group);
    for (var item of group.items || []) cells[cellKey].items.push(item);
    cells[cellKey].latitudeTotal += lat;
    cells[cellKey].longitudeTotal += lng;
    cells[cellKey].addressPointCount += 1;
  });

  return Object.keys(cells).sort(function(firstKey, secondKey) {
    var first = cells[firstKey];
    var second = cells[secondKey];
    return first.cellY - second.cellY || first.cellX - second.cellX;
  }).map(function(cellKey) {
    var cluster = cells[cellKey];
    var pointCount = cluster.addressPointCount || 1;
    cluster.latlng = new kakao.maps.LatLng(
      cluster.latitudeTotal / pointCount,
      cluster.longitudeTotal / pointCount
    );
    cluster.key = "world-grid:" + cellSize + ":" + cluster.cellX + ":" + cluster.cellY;
    return cluster;
  });
}


function getMapDisplayProjectionV1() {
  return map.getProjection();
}

function filterClustersToMapViewportV690(clusters, margin) {
  if (!map || typeof map.getProjection !== "function" || typeof document === "undefined") {
    return clusters || [];
  }

  var projection = getMapDisplayProjectionV1();
  var mapElement = document.getElementById("map");
  var width = mapElement ? Number(mapElement.clientWidth) || 0 : 0;
  var height = mapElement ? Number(mapElement.clientHeight) || 0 : 0;
  var buffer = Number(margin) || 0;
  if (!projection || !width || !height) return clusters || [];

  return (clusters || []).filter(function(cluster) {
    if (!cluster || !cluster.latlng) return false;
    var point = projection.containerPointFromCoords(cluster.latlng);
    return point &&
      point.x >= -buffer && point.x <= width + buffer &&
      point.y >= -buffer && point.y <= height + buffer;
  });
}


function getStableClusterSourceItemsV690(fallbackItems) {
  if (!shouldUseWorldGridClustersV690() || typeof getFilteredItems !== "function") {
    return (fallbackItems || []).slice();
  }

  /*
   * 반경검색은 원 자체가 지도 상태이므로 기존 결과를 그대로 사용합니다.
   * 일반 검색·필터는 화면 밖 120px까지 같은 고정 셀을 완성할 수 있도록
   * 지도 경계만 제외한 전체 필터 결과를 사용합니다.
   */
  if (window.mapRadiusFilterV658 || window.mapPolygonFilterV661) return (fallbackItems || []).slice();

  /*
   * 구·동 행정 클러스터는 현재 화면 밖까지 포함한 전체 지역 합계를 표시해야 합니다.
   * 반면 공간 클러스터는 현재 지도 목록과 같은 매물 집합을 고정 세계 격자에 넣어야
   * 화면 가장자리의 큰 격자 중심점 때문에 화면 안 매물이 누락되지 않습니다.
   */
  var level = map && typeof map.getLevel === "function"
    ? Number(map.getLevel()) || 0
    : 0;
  if (!getAdministrativeClusterModeV655(level)) {
    return (fallbackItems || []).slice();
  }

  return getFilteredItems({
    includeUnlocated: false,
    ignoreMapBounds: true
  });
}


function getMapViewportKeyV638() {
  if (!map) return "";

  var center = map.getCenter();
  var mapElement = document.getElementById("map");

  return [
    map.getLevel(),
    center ? center.getLat().toFixed(6) : "",
    center ? center.getLng().toFixed(6) : "",
    mapElement ? mapElement.clientWidth : 0,
    mapElement ? mapElement.clientHeight : 0
  ].join("|");
}


function createExactAddressClustersV6519(addressGroups) {
  return (addressGroups || []).map(function(group) {
    return {
      groups: [group],
      items: (group.items || []).slice(),
      latlng: group.latlng,
      key: group.key + "|exact-address",
      exactAddress: true
    };
  });
}


/*
 * v6.5.27 행정구역 단계형 클러스터
 * - level 8 이상: 구 단위
 * - level 7: 동 단위
 * - level 6 이하: 공간 숫자 클러스터
 */
function getAddressAdminRegionV655(address) {
  // Plain parcels already identify the district and dong. Resolve road and mixed addresses below.
  var parcelParts = /^(?:(?:대전광역시|대전시|대전)\s+)?(동구|중구|서구|유성구|대덕구)\s+([가-힣]+\d*(?:동|가))\s+(?:산\s*)?\d+(?:-\d+)?$/.exec(address);
  if (parcelParts) return {district: parcelParts[1], neighborhood: parcelParts[2]};
  var parcel = window.JSMapAddressRegionV1 && window.JSMapAddressRegionV1.read(address);
  var tokens = String(parcel || address || "")
    .replace(/[(),]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  var districts = ["동구", "중구", "서구", "유성구", "대덕구"];
  var district = "";
  var neighborhood = "";

  tokens.forEach(function(token) {
    if (!district && districts.indexOf(token) >= 0) district = token;
    if (!neighborhood && /^[가-힣]+\d*(?:동|가)$/.test(token)) neighborhood = token;
  });

  return {
    district: district,
    neighborhood: neighborhood
  };
}


function setAdministrativeListSelectionV6570(cluster) {
  if (!cluster || !cluster.regionMode || !cluster.regionLabel) {
    jsAdministrativeListSelectionV6570 = null;
    return;
  }

  jsAdministrativeListSelectionV6570 = {
    mode: cluster.regionMode,
    regionLabel: String(cluster.regionLabel || "").trim(),
    districtLabel: String(cluster.districtLabel || "").trim()
  };
}


function clearAdministrativeListSelectionV6570() {
  var hadSelection = !!jsAdministrativeListSelectionV6570;
  jsAdministrativeListSelectionV6570 = null;
  if (hadSelection && typeof overlays !== "undefined" && overlays.length && typeof redrawSelectedMarkers === "function") {
    redrawSelectedMarkers();
  }
}


function isAdministrativeClusterSelectedV1(cluster) {
  var selection = jsAdministrativeListSelectionV6570;
  return !!(selection && cluster && cluster.regionMode === selection.mode &&
    String(cluster.regionLabel || "").trim() === selection.regionLabel &&
    (selection.mode === "district" || String(cluster.districtLabel || "").trim() === selection.districtLabel));
}


function clearMapListSelectionForNavigationV6571() {
  clearPinnedClusterSelectionV6515(true);
  clearAdministrativeListSelectionV6570();
}


var administrativeRowsV316 = null;
function getAdministrativeListItemsV6570(items) {
  var selection = jsAdministrativeListSelectionV6570;
  var sourceItems = (items || []).slice();
  if (!selection || !selection.regionLabel) return sourceItems;

  /*
   * 동 이름표를 누르면 확대된 현재 화면 안의 일부만 남기지 않고,
   * 현재 검색·출처·가격 조건을 만족하는 해당 동 전체를 목록에 유지합니다.
   */
  if (typeof getFilteredItems === "function") {
    var query = window.JSQueryListingsV152;
    var epoch = query?.hasCurrentData?.() ? query.dataEpochV299?.() : "";
    if (epoch && administrativeRowsV316?.epoch === epoch && administrativeRowsV316.mapRows === jsLastRenderedItemsV639) {
      sourceItems = administrativeRowsV316.items;
    } else {
      sourceItems = getFilteredItems({includeUnlocated: true, ignoreMapBounds: true});
      administrativeRowsV316 = epoch ? {epoch:epoch, mapRows:jsLastRenderedItemsV639, items:sourceItems} : null;
    }
  }

  return sourceItems.filter(function(item) {
    if (item?.state === "보류") return false;
    var region = getAddressAdminRegionV655(item && (item.address || item.rawAddress || ""));
    if (selection.mode === "district") {
      return region.district === selection.regionLabel;
    }
    return region.neighborhood === selection.regionLabel &&
      (!selection.districtLabel || region.district === selection.districtLabel);
  });
}


function getAdministrativeListStatusV6570(items) {
  var selection = jsAdministrativeListSelectionV6570;
  if (!selection) return "";
  return selection.regionLabel + " 매물 " + ((items || []).length) + "개";
}


window.clearAdministrativeListSelectionV6570 = clearAdministrativeListSelectionV6570;


function getAdministrativeClusterModeV655(level) {
  var value = Number(level) || 0;
  if (value >= 8) return "district";
  if (value >= 7) return "neighborhood";
  return "";
}


function createAdministrativeClustersV655(addressGroups, mode, unresolved) {
  var cells = Object.create(null);

  (addressGroups || []).forEach(function(group) {
    if (!group || !group.latlng) return;
    var region = getAddressAdminRegionV655(group.address || group.key);
    if (mode === "neighborhood" && !region.neighborhood) {
      if (unresolved) unresolved.push(group);
      return;
    }
    var label = mode === "district" ? region.district : region.neighborhood;
    if (!label) label = "기타";
    var regionKey = mode === "district"
      ? label
      : (region.district || "기타") + ":" + label;

    if (!cells[regionKey]) {
      cells[regionKey] = {
        groups: [],
        items: [],
        weightedLat: 0,
        weightedLng: 0,
        addressPointCount: 0,
        regionMode: mode,
        regionLabel: label,
        districtLabel: region.district || ""
      };
    }

    /*
     * 행정동 이름표의 위치는 매물 수가 아니라 서로 다른 지번주소의 중심으로 잡습니다.
     * 한 주소에 원본매물이 많이 붙어도 이름표가 그 주소 쪽으로 쏠리지 않게 합니다.
     */
    cells[regionKey].groups.push(group);
    var members = group.items || [];
    for (var i = 0; i < members.length; i++) cells[regionKey].items.push(members[i]);
    cells[regionKey].weightedLat += Number(group.latlng.getLat());
    cells[regionKey].weightedLng += Number(group.latlng.getLng());
    cells[regionKey].addressPointCount += 1;
  });

  return Object.keys(cells).sort().map(function(regionKey) {
    var cluster = cells[regionKey];
    var weight = cluster.addressPointCount || 1;
    cluster.latlng = new kakao.maps.LatLng(
      cluster.weightedLat / weight,
      cluster.weightedLng / weight
    );
    cluster.key = "admin:" + mode + ":" + regionKey;
    return cluster;
  });
}


function estimateAdministrativeClusterBoxV656(cluster) {
  var label = String(cluster && cluster.regionLabel || "");
  var count = String(((cluster && cluster.items) || []).length || 0);
  var contentWidth = Math.max(label.length * 13, (count.length + 3) * 6.8);

  return {
    width: Math.max(68, Math.min(88, Math.ceil(contentWidth + 18))),
    height: 46
  };
}


function administrativeBoxesOverlapV656(first, second, gap) {
  var spacing = Number(gap) || 0;
  return first.left < second.right + spacing &&
    first.right + spacing > second.left &&
    first.top < second.bottom + spacing &&
    first.bottom + spacing > second.top;
}


/*
 * 동 이름표가 많은 화면에서도 서로 가리지 않도록 가까운 빈자리를 찾습니다.
 * 당근 지도처럼 원래 행정구역 중심에서 멀리 밀어내지 않고, 가까운 자리가
 * 모두 찼으면 수량이 적은 이름표를 이번 화면에서만 생략합니다.
 */
function resolveAdministrativeClusterPositionsV656(clusters) {
  if (!map || typeof map.getProjection !== "function" || typeof document === "undefined") {
    return clusters || [];
  }

  var projection = getMapDisplayProjectionV1();
  var mapElement = document.getElementById("map");
  var width = mapElement ? Number(mapElement.clientWidth) || 0 : 0;
  var height = mapElement ? Number(mapElement.clientHeight) || 0 : 0;
  if (!projection || !width || !height) return clusters || [];

  var candidates = [];
  var step = 8;
  var maxRing = 8;

  for (var offsetX = -maxRing; offsetX <= maxRing; offsetX += 1) {
    for (var offsetY = -maxRing; offsetY <= maxRing; offsetY += 1) {
      candidates.push({
        x: offsetX * step,
        y: offsetY * step,
        distance: offsetX * offsetX + offsetY * offsetY
      });
    }
  }

  candidates.sort(function(first, second) {
    return first.distance - second.distance ||
      Math.abs(first.y) - Math.abs(second.y) ||
      Math.abs(first.x) - Math.abs(second.x) ||
      first.y - second.y ||
      first.x - second.x;
  });

  var rows = (clusters || []).map(function(cluster) {
    return {
      cluster: cluster,
      point: projection.containerPointFromCoords(cluster.latlng)
    };
  }).filter(function(row) {
    return !!row.point;
  }).sort(function(first, second) {
    return ((second.cluster.items || []).length - (first.cluster.items || []).length) ||
      first.point.y - second.point.y ||
      first.point.x - second.point.x ||
      String(first.cluster.regionLabel || "").localeCompare(String(second.cluster.regionLabel || ""), "ko");
  });

  var placedBoxes = [];
  var placedClusters = [];
  rows.forEach(function(row) {
    var boxSize = estimateAdministrativeClusterBoxV656(row.cluster);
    var halfWidth = boxSize.width / 2;
    var halfHeight = boxSize.height / 2;
    var chosen = null;

    for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex += 1) {
      var candidate = candidates[candidateIndex];
      var centerX = Math.max(halfWidth + 4, Math.min(width - halfWidth - 4, row.point.x + candidate.x));
      var centerY = Math.max(halfHeight + 4, Math.min(height - halfHeight - 4, row.point.y + candidate.y));
      var box = {
        left: centerX - halfWidth,
        right: centerX + halfWidth,
        top: centerY - halfHeight,
        bottom: centerY + halfHeight
      };
      var overlaps = placedBoxes.some(function(placed) {
        return administrativeBoxesOverlapV656(box, placed, 4);
      });

      if (!overlaps) {
        chosen = { point: new kakao.maps.Point(centerX, centerY), box: box };
        break;
      }
    }

    if (!chosen) {
      row.cluster.hiddenByCollisionV690 = true;
      return;
    }
    placedBoxes.push(chosen.box);
    row.cluster.displayLatlng = projection.coordsFromContainerPoint(chosen.point);
    placedClusters.push(row.cluster);
  });

  return placedClusters;
}


function createClustersForCurrentZoomV655(addressGroups) {
  var level = map && map.getLevel ? Number(map.getLevel()) || 0 : 0;
  var mode = getAdministrativeClusterModeV655(level);
  var useWorldGrid = shouldUseWorldGridClustersV690();

  // Keep held listings on exact-address markers at maximum zoom only.
  if (level > 1) {
    var visibleGroups = [];
    for (var group of addressGroups) {
      var items = group.items || [];
      if (!items.some(function(item) { return item.state === "보류"; })) {
        visibleGroups.push(group);
        continue;
      }
      var included = items.filter(function(item) { return item.state !== "보류"; });
      if (included.length) {
        visibleGroups.push(Object.assign({}, group, {items: included, latlng: included[0].latlng || group.latlng}));
      }
    }
    addressGroups = visibleGroups;
  }

  if (mode) {
    // Resolve once per draw. The geocoder callback draws again with fresh results.
    var unresolved = [];
    var administrativeClusters = createAdministrativeClustersV655(addressGroups, mode, unresolved);
    if (unresolved.length && window.JSMapAddressRegionV1 && typeof geocoder !== "undefined") {
      window.JSMapAddressRegionV1.request(unresolved, geocoder, function() {
        if (!map || map.getLevel() !== 7 || isRendering) return;
        drawMapClustersOnlyV639(jsLastRenderedItemsV639);
        if (jsAdministrativeListSelectionV6570) {
          window.jsReuseListCardsOnNextRenderV6521 = true;
          showList(getAdministrativeListItemsV6570(jsLastRenderedItemsV639));
        }
      });
    }
    if (useWorldGrid) {
      administrativeClusters = filterClustersToMapViewportV690(administrativeClusters, 80);
    }

    var unresolvedClusters = !unresolved.length ? [] : useWorldGrid
      ? filterClustersToMapViewportV690(createWorldGridClustersV690(unresolved, level), 80)
      : createDynamicClusters(unresolved);
    return resolveAdministrativeClusterPositionsV656(administrativeClusters).concat(unresolvedClusters);
  }

  addressGroups=window.JSBuildingRegistryV164?.groupAddressGroups(addressGroups)||addressGroups;
  var buildingClustersV164=level<=3?addressGroups.filter(function(group){return !!group.buildingIdV164;}).map(function(group){return{key:group.key,groups:[group],items:group.items,latlng:group.latlng,buildingIdV164:group.buildingIdV164};}):[];
  if(buildingClustersV164.length)addressGroups=addressGroups.filter(function(group){return!group.buildingIdV164;});
  if (!useWorldGrid) return createDynamicClusters(addressGroups).concat(buildingClustersV164);

  var spatialClusters = level <= 1
    ? createExactAddressClustersV6519(addressGroups)
    : createWorldGridClustersV690(addressGroups, level);

  spatialClusters=spatialClusters.concat(buildingClustersV164);
  return filterClustersToMapViewportV690(spatialClusters, 120);
}


function createDynamicClusters(addressGroups) {
  /*
   * 카카오맵 최대 확대(level 1)에서는 화면 격자로 서로 다른 지번을 합치지 않습니다.
   * 같은 지번의 매물만 하나의 클러스터로 유지하여 인접 건물 매물이 섞이는 것을 막습니다.
   */
  if (map && Number(map.getLevel()) <= 1) {
    return createExactAddressClustersV6519(addressGroups);
  }

  var projection = getMapDisplayProjectionV1();
  var gridSize = getClusterDistance();
  var cells = Object.create(null);
  var mapElement = document.getElementById("map");
  var mapWidth = mapElement ? mapElement.clientWidth : 0;
  var mapHeight = mapElement ? mapElement.clientHeight : 0;

  addressGroups.forEach(function(group) {
    var point = projection.containerPointFromCoords(group.latlng);
    if (!point) return;
    var cellX = Math.floor(point.x / gridSize);
    var cellY = Math.floor(point.y / gridSize);
    var cellKey = cellX + ":" + cellY;

    if (!cells[cellKey]) {
      cells[cellKey] = {
        cellX: cellX,
        cellY: cellY,
        groups: [],
        items: []
      };
    }

    cells[cellKey].groups.push(group);
    cells[cellKey].items = cells[cellKey].items.concat(group.items);
  });

  return Object.keys(cells).sort(function(a, b) {
    var first = cells[a];
    var second = cells[b];
    return first.cellY - second.cellY || first.cellX - second.cellX;
  }).map(function(cell) {
    var cluster = cells[cell];
    var halfMarker = 24;
    var centerX = (cluster.cellX + 0.5) * gridSize;
    var centerY = (cluster.cellY + 0.5) * gridSize;

    if (mapWidth) centerX = Math.max(halfMarker, Math.min(mapWidth - halfMarker, centerX));
    if (mapHeight) centerY = Math.max(halfMarker, Math.min(mapHeight - halfMarker, centerY));

    cluster.point = new kakao.maps.Point(centerX, centerY);
    cluster.latlng = projection.coordsFromContainerPoint(cluster.point);
    cluster.key = cluster.groups.map(function(group) {
      return group.key;
    }).join("||") + "|grid:" + cluster.cellX + ":" + cluster.cellY;
    return cluster;
  });
}


function scheduleMapIdleRefreshV638() {
  if (jsMapIdleTimerV638 !== null) {
    if (jsMapIdleUsesFrameV308) window.cancelAnimationFrame(jsMapIdleTimerV638);
    else clearTimeout(jsMapIdleTimerV638);
  }

  var refresh = function() {
    jsMapIdleTimerV638 = null;

    if (isRendering) return;
    // A map idle event before the first data response must not turn an
    // unconfirmed load into an apparently successful empty result.
    // Scoped query indexes already contain every navigation row. They never
    // set the legacy full-master flag, and card hydration must not gate zoom.
    // Require the current scope so an in-flight market/filter switch cannot
    // redraw the previous scope as if it matched the new selection.
    var hasQueryNavigationV155 = typeof window !== "undefined" &&
      window.JSQueryListingsV152?.enabled?.() && window.JSQueryListingsV152.hasCurrentData();
    if (!jsListingsCompleteBaseV1 && !hasQueryNavigationV155 && jsListingsLoadStateV65.phase !== "idle") return;

    var viewportKey = getMapViewportKeyV638();
    if (viewportKey && viewportKey === jsLastIdleViewportKeyV638) return;

    jsLastIdleViewportKeyV638 = viewportKey;

    if (
      jsPinnedClusterSelectionV6515 &&
      jsPinnedClusterSelectionV6515.spatialKey !== getMapSpatialKeyV6515()
    ) {
      if (Date.now() <= jsPinnedClusterSpatialChangeIgnoreUntilV6517) {
        jsPinnedClusterSelectionV6515.spatialKey = getMapSpatialKeyV6515();
      } else if (shouldClearPinnedClusterForMapNavigationV6525()) {
        clearPinnedClusterSelectionV6515(true);
      } else {
        jsPinnedClusterSelectionV6515.spatialKey = getMapSpatialKeyV6515();
      }
    }

    /*
     * 이전 화면에서 필터링된 일부 매물만 재사용하면 크게 축소했다가
     * 확대할 때 빠진 매물이 생깁니다. 지도 범위가 바뀔 때마다 전체
     * allItems 기준 필터 결과를 다시 계산합니다.
     *
     * 일반 탐색 중에는 매물리스트도 현재 지도 화면에 맞춰 갱신합니다.
     * 사용자가 클러스터를 열어 비교·수정 중인 경우에는 그 목록을
     * 유지해 지도 이동이나 패널 재배치로 선택이 풀리지 않게 합니다.
     */
    var latestMapItems = typeof getFilteredItems === "function"
      ? getFilteredItems()
      : jsLastRenderedItemsV639;

    currentItems = latestMapItems;
    jsLastRenderedItemsV639 = latestMapItems.slice();
    drawMapClustersOnlyV639(jsLastRenderedItemsV639);

    var hasPinnedClusterList = !!jsPinnedClusterSelectionV6515 || !!selectedGroupKey || (
      !!multiClusterMode && (selectedGroupKeys || []).length > 0
    );

    if (!hasPinnedClusterList && typeof showList === "function") {
      /*
       * 지도 이동 때 화면에 이미 있던 카드 DOM을 재사용합니다.
       * 준공년도 배지가 조회된 카드는 다시 "-"로 돌아가지 않습니다.
       */
      window.jsReuseListCardsOnNextRenderV6521 = true;
      var administrativeItems = getAdministrativeListItemsV6570(jsLastRenderedItemsV639);
      showList(administrativeItems);

      var statusElement = document.getElementById("status");
      if (statusElement) {
        statusElement.innerHTML = getAdministrativeListStatusV6570(administrativeItems) ||
          ("현재 지도 매물 " + jsLastRenderedItemsV639.length + "개");
      }
    }
  };
  jsMapIdleUsesFrameV308 = typeof window !== "undefined" && typeof window.requestAnimationFrame === "function" &&
    window.JSListingTradeV1?.getMode?.() === "lease";
  jsMapIdleTimerV638 = jsMapIdleUsesFrameV308 ? window.requestAnimationFrame(refresh) : setTimeout(refresh, 120);
}


kakao.maps.load(function() {
  if (typeof window !== "undefined" && window.performance && typeof window.performance.now === "function" && document.documentElement) {
    document.documentElement.setAttribute("data-startup-map-ready-ms",String(Math.round(window.performance.now())));
  }
  var viewport = document.getElementById("map");
  map = new kakao.maps.Map(viewport, {
    tileAnimation: false,
    center: new kakao.maps.LatLng(
      jsDefaultMapCenterV6524.lat,
      jsDefaultMapCenterV6524.lng
    ),
    level: shouldUseWorldGridClustersV690()
      ? jsDefaultMapLevelV6524
      : jsLegacyDefaultMapLevelV690
  });

  // Restore layout through public SDK APIs; the SDK owns all tile requests.
  try {
    if (typeof window !== "undefined" && window.JSMapTileRecoveryV105) window.JSMapTileRecoveryV105.attach(viewport,map);
  } catch (_) { console.warn("지도 화면 복귀 연결을 확인하지 못했습니다."); }

  // Saved coordinates can render even when the optional address-search
  // library is delayed or blocked on a mobile browser.
  try {
    geocoder = kakao.maps.services && typeof kakao.maps.services.Geocoder === "function"
      ? new kakao.maps.services.Geocoder() : null;
  } catch (_) { geocoder = null; }

  var mapElementV6525 = document.getElementById("map");
  if (mapElementV6525) {
    mapElementV6525.addEventListener("pointerdown", markMapUserNavigationIntentV6525, true);
    mapElementV6525.addEventListener("touchstart", markMapUserNavigationIntentV6525, {
      capture: true,
      passive: true
    });
    mapElementV6525.addEventListener("wheel", markMapUserNavigationIntentV6525, {
      capture: true,
      passive: true
    });
  }

  setupMapViewportRelayoutV690(mapElementV6525);
  if (typeof window !== "undefined") window.JSMapSiteToolsV313?.mount();

  /*
   * v6.3 현장모드: 지도 이동을 방해하지 않고 현재 위치만 보라색 점으로 표시합니다.
   */
  startCurrentLocationTrackingV630();

  kakao.maps.event.addListener(map, "idle", function() {
    if (isRendering) return;
    scheduleMapIdleRefreshV638();
  });

  kakao.maps.event.addListener(map, "dragstart", function() {
    if (shouldClearPinnedClusterForMapNavigationV6525()) {
      clearMapListSelectionForNavigationV6571();
    } else {
      keepPinnedClusterSelectionAcrossTransientUiV6525(2400);
    }
  });

  kakao.maps.event.addListener(map, "zoom_start", function() {
    if (shouldClearPinnedClusterForMapNavigationV6525()) {
      clearMapListSelectionForNavigationV6571();
    } else {
      keepPinnedClusterSelectionAcrossTransientUiV6525(2400);
    }
  });

  kakao.maps.event.addListener(map, "click", function(mouseEvent) {
    if (!window.mapRoadviewSelectionActive || !mouseEvent || !mouseEvent.latLng) return;
    setMapRoadviewSelection(false);
    if (typeof openKakaoRoadviewAtPosition === "function") {
      openKakaoRoadviewAtPosition(mouseEvent.latLng.getLat(), mouseEvent.latLng.getLng());
    }
  });

  setupEnterSearch();
  setupMobilePanelDrag();
  setupQuickAddShortcuts();
  Promise.resolve(loadSheet()).then(function(loaded) {
    if (loaded !== false) rememberListingsRevisionV682();
  });

  setInterval(function() {
    if (document.visibilityState === "hidden") {
      return;
    }

    if (isLoadingSheet) {
      pendingAutoUpdate = true;
      console.log("주소 변환중이라 자동 업데이트를 건너뜁니다.");
      return;
    }

    refreshListingsWhenChangedV682();
  }, jsAutomaticDataRefreshIntervalV681);

  document.addEventListener("visibilitychange", function() {
    if (!jsPinnedClusterSelectionV6515) return;

    keepPinnedClusterSelectionAcrossTransientUiV6525(3000);
    if (document.visibilityState !== "visible") return;

    window.setTimeout(function() {
      keepPinnedClusterSelectionAcrossTransientUiV6525(2200);
      restorePinnedClusterSelectionAfterTransientUiV6525();
    }, 120);
  });
});


/* =========================================================
   v4.4.1 자동업데이트 화면 상태 유지
   - 현재 매물리스트 유지
   - 리스트 스크롤 위치 유지
   - 선택 매물/클러스터 유지
   ========================================================= */
function captureAutoUpdateViewState() {
  var sidebar = typeof getListingScrollContainerV2 === "function" ? getListingScrollContainerV2() : document.getElementById("sidebar");
  var clusterSelection = captureClusterSelectionSnapshotV638();

  return {
    selectedItemKey: selectedItemKey || "",
    selectedListCardIdV845: selectedListCardIdV845 || "",
    selectedGroupKey: selectedGroupKey || "",
    selectedGroupKeys: (selectedGroupKeys || []).slice(),
    multiClusterMode: !!multiClusterMode,
    clusterSelection: clusterSelection,
    visibleKeys: (visibleListItems || []).map(function(item) {
      return item.key;
    }),
    visibleListCardIdsV845: (visibleListItems || []).map(function(item) {
      return typeof getLinkedSelectionCardIdV845 === "function"
        ? getLinkedSelectionCardIdV845(item)
        : "";
    }),
    sidebarScrollTop: sidebar ? sidebar.scrollTop : 0,
    listReadingAnchorV29: typeof captureListReadingAnchorV29 === "function" ? captureListReadingAnchorV29() : null
  };
}


function findItemsBySavedKeys(keys, linkedCardIdsV845) {
  var useLinkedCardIdsV845 = Array.isArray(linkedCardIdsV845) &&
    linkedCardIdsV845.length === (keys || []).length &&
    linkedCardIdsV845.some(Boolean) &&
    typeof getLinkedSelectionCardIdV845 === "function";
  var savedIdsV845 = useLinkedCardIdsV845 ? linkedCardIdsV845 : keys;
  if (!Array.isArray(savedIdsV845) || !savedIdsV845.length) return [];

  var keySet = {};
  savedIdsV845.forEach(function(key) {
    keySet[key] = true;
  });

  var foundMap = {};
  (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.active()
    ? window.JSQueryListingsV152.navigationItems() : allItems || []).forEach(function(item) {
    var itemIdV845 = useLinkedCardIdsV845 ? getLinkedSelectionCardIdV845(item) : item.key;
    if (keySet[itemIdV845]) {
      foundMap[itemIdV845] = item;
    }
  });

  // 기존 리스트 순서를 그대로 유지
  var restored = savedIdsV845.map(function(key) {
    return foundMap[key] || null;
  }).filter(Boolean);
  return typeof getFilteredItems === "function"
    ? getFilteredItems({items: restored, includeUnlocated: true, ignoreMapBounds: true})
    : restored;
}


function restoreAutoUpdateViewState(state) {
  if (!state) return;

  var sidebar = typeof getListingScrollContainerV2 === "function" ? getListingScrollContainerV2() : document.getElementById("sidebar");

  var restoredList = state.preserveVisibleListV1 === false ? []
    : findItemsBySavedKeys(state.visibleKeys, state.visibleListCardIdsV845);
  var clusterSelection = state.clusterSelection || null;
  var selectedItem = state.selectedListCardIdV845 && typeof getLinkedSelectionCardIdV845 === "function"
    ? (allItems || []).find(function(item) {
        return getLinkedSelectionCardIdV845(item) === state.selectedListCardIdV845;
      }) || null
    : null;

  if (!selectedItem && clusterSelection && clusterSelection.selectedItemIdentity) {
    selectedItem = findItemByStableIdentityV638(clusterSelection.selectedItemIdentity);
  }

  if (!selectedItem && state.selectedItemKey) {
    selectedItem = (allItems || []).find(function(item) {
      return item.key === state.selectedItemKey;
    }) || null;
  }


  /*
   * 자동업데이트 전에 보고 있던 리스트가 남아 있으면
   * 전체 검색결과 대신 그 리스트를 다시 보여줍니다.
   */
  if (restoredList.length) {
    visibleListItems = restoredList.slice();
    showList(restoredList);
  }

  selectedItemKey = selectedItem ? selectedItem.key : null;
  selectedListCardIdV845 = selectedItem && typeof getLinkedSelectionCardIdV845 === "function"
    ? getLinkedSelectionCardIdV845(selectedItem)
    : null;

  /*
   * 클러스터 키가 새 렌더링 후에도 존재하면 선택 상태를 유지합니다.
   * 없으면 리스트는 유지하되 클러스터 선택 테두리만 해제합니다.
   */
  multiClusterMode = !!state.multiClusterMode;

  if (clusterSelection) {
    clusterSelection.multiClusterMode = !!state.multiClusterMode;
    if (selectedItem && !clusterSelection.selectedItemIdentity) {
      clusterSelection.selectedItemIdentity = getStableItemIdentityV638(selectedItem);
    }
    restoreClusterSelectionSnapshotV638(clusterSelection);
  } else {
    var sameClusterExists = state.selectedGroupKey && overlays.some(function(overlay) {
      return overlay.__cluster && overlay.__cluster.key === state.selectedGroupKey;
    });

    selectedGroupKey = sameClusterExists ? state.selectedGroupKey : null;
    selectedGroupKeys = state.multiClusterMode
      ? (state.selectedGroupKeys || []).filter(function(groupKey) {
          return !!findClusterOverlayByKeyV638(groupKey);
        })
      : [];
  }

  if (typeof updateMultiClusterButton === "function") {
    updateMultiClusterButton();
  }

  if (typeof updateMultiClusterStatus === "function") {
    updateMultiClusterStatus();
  }

  redrawSelectedMarkers();

  // Restore synchronously: a queued frame must never override a new wheel/touch
  // gesture. showList already restores surviving cards after a passive reorder.
  if (state.listReadingAnchorV29 && typeof restoreListReadingAnchorV29 === "function") {
    restoreListReadingAnchorV29(state.listReadingAnchorV29);
  } else if (sidebar) {
    sidebar.scrollTop = state.sidebarScrollTop || 0;
  }

}


function hydrateInitialFullListingsCacheItemsV1(snapshot) {
  var rows = snapshot && Array.isArray(snapshot.items) ? snapshot.items : [];
  return rows.map(function(cached, index) {
    var item = Object.assign({}, cached || {});
    item.displayValuePresence = Object.assign({}, cached && cached.displayValuePresence || {});
    item.sheetRow = Number(item.sheetRow) || index + 2;
    item.latlng = null;
    var latitude = item.latitude == null || item.latitude === "" ? NaN : Number(item.latitude);
    var longitude = item.longitude == null || item.longitude === "" ? NaN : Number(item.longitude);
    if (
      Number.isFinite(latitude) && Number.isFinite(longitude) &&
      latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180 &&
      window.kakao && kakao.maps
    ) {
      item.latitude = latitude;
      item.longitude = longitude;
      item.latlng = new kakao.maps.LatLng(latitude, longitude);
    }
    item.key = itemKey(item);
    return item;
  }).filter(function(item) { return !!item.address; });
}


function showInitialFullListingsCacheV1(snapshot) {
  if (!snapshot || Number(snapshot.itemCount) !== Number(snapshot.totalItemCount) ||
      (window.JSInitialListingsCacheV1 && typeof window.JSInitialListingsCacheV1.usable === "function" &&
        !window.JSInitialListingsCacheV1.usable(snapshot)) ||
      !window.JSUnifiedListingsV8 ||
      typeof window.JSUnifiedListingsV8.attach !== "function") return false;
  var cacheHydrateStartedV148 = Date.now();
  var cachedItems = hydrateInitialFullListingsCacheItemsV1(snapshot);
  if (!cachedItems.length || cachedItems.length !== Number(snapshot.totalItemCount)) return false;

  window.JSUnifiedListingsV8.attach(cachedItems, snapshot.unified || { groups: {} });
  allItems = cachedItems;
  window.jsListingsDatasetScopeV123 = snapshot.datasetScope || "all";
  jsListingsCompleteBaseV1 = true;
  updateTypeOptions(allItems);
  jsInitialFullListingsCacheHitV1 = true;
  jsInitialFullListingsCacheItemsV1 = cachedItems;
  // The tiny revision check normally avoids a full network replacement.
  // Hash the full current view only when such a replacement actually arrives.
  jsInitialFullListingsCacheSignatureV1 = "";
  jsInitialFullListingsCacheUnifiedSignatureV1 = String(snapshot.unifiedSignature || "");
  window.jsInitialFullListingsLoadingV1 = false;
  document.documentElement.setAttribute("data-initial-full-list-cache-hit", "true");
  document.documentElement.setAttribute("data-initial-cache-hydrate-ms",String(Date.now()-cacheHydrateStartedV148));
  var cacheFilterStartedV148 = Date.now();
  applyFilter();
  document.documentElement.setAttribute("data-initial-cache-filter-ms",String(Date.now()-cacheFilterStartedV148));
  if (jsListingsLoadStateV65.phase === "loading") setListingsLoadStatusV65("loading");
  var statusElement = document.getElementById("status");
  if (statusElement) {
    statusElement.textContent = "전체 매물 " + allItems.length.toLocaleString("ko-KR") +
      "개 즉시 표시 · 최신정보 확인 중...";
  }
  return true;
}


function hasReadyCoordinateWithoutSharedCacheV8213(item) {
  if (!item) return true;
  if (item.latlng) return true;

  var sourceLat = item.latitude == null || item.latitude === "" ? NaN : Number(item.latitude);
  var sourceLng = item.longitude == null || item.longitude === "" ? NaN : Number(item.longitude);
  if (
    Number.isFinite(sourceLat) && Number.isFinite(sourceLng) &&
    sourceLat >= -90 && sourceLat <= 90 &&
    sourceLng >= -180 && sourceLng <= 180
  ) {
    return true;
  }

  var addressKey = typeof normalizeAddressForCache === "function"
    ? normalizeAddressForCache(item.address)
    : "";
  var cached = addressKey && typeof geocodeCache !== "undefined"
    ? geocodeCache[addressKey]
    : null;
  return !!(
    cached &&
    Number.isFinite(Number(cached.lat)) &&
    Number.isFinite(Number(cached.lng))
  );
}


function matchingListingSnapshotRevisionV1(snapshot, originals) {
  return snapshot && originals && originals.ok !== false &&
    !originals.sourceSnapshotKeys &&
    snapshot.revision && snapshot.revision === originals.snapshotRevision ? snapshot.revision : "";
}

function scopedReadLocalValuesV1(item) {
  var originals = item.unifiedAllOriginalsV1 || [];
  return [item.name,item.address,item.room,item.type,item.memo,item.state,
    item.deposit,item.rent,item.fee,item.premium,item.area,item.salePrice,
    item.contactListRaw,item.landlordPhone,item.tenantPhone,item.sourceSnapshotKey,
    item.regDate,item.registrationAt,item.lastCollectedAt,item.source,item.sourceLink,
    item.buildingYear,item.buildingElevators,item.buildingApprovalDate,
    item.buildingInfoCheckedAt,item.buildingInfoStatus,item.buildingElevatorCapacity,
    item.tradeType,item.saleCategory,JSON.stringify(item.manualFinancialFieldsV106 || []),originals.length].concat(originals);
}

function captureScopedReadV1() {
  var signatures = Object.create(null);
  (allItems || []).forEach(function(item) {
    if (item.propertyId) signatures[item.propertyId] = {values: scopedReadLocalValuesV1(item), blocked: originalMetadataMutationPendingV1(item)};
  });
  return signatures;
}

function applyScopedListingsV1(result, readContext) {
  if (!result || result.ok === false || !Array.isArray(result.items) ||
      !result.unified || result.unified.ok === false ||
      !window.JSUnifiedListingsV8 || typeof window.JSUnifiedListingsV8.mergeScoped !== "function") return false;
  var perProperty = result.snapshotConsistency === "per-property-v1" && result.unified.snapshotConsistency === "per-property-v1";
  if (perProperty ? !result.unified.sourceSnapshotKeys :
      !result.snapshotRevision || result.unified.snapshotRevision !== result.snapshotRevision) return false;
  var replacements = result.items.map(listingChangeRowToItemV683);
  if (replacements.some(function(item) { return !item.propertyId || !item.address; })) return false;
  var currentById = Object.create(null);
  (allItems || []).forEach(function(item) { currentById[item.propertyId] = item; });
  if (replacements.some(function(item) {
    var current = currentById[item.propertyId];
    return current && (originalMetadataMutationPendingV1(current) || readContext &&
      (!Object.prototype.hasOwnProperty.call(readContext,item.propertyId) ||
      readContext[item.propertyId].blocked || scopedReadLocalValuesV1(current).some(function(value, index) {
        return value !== readContext[item.propertyId].values[index];
      })));
  })) return false;
  // A fresh period response uses the same exact per-property proof protocol.
  // Preflight every replacement before committing any group or invalidating a
  // live full read; unrelated pending properties do not invalidate this subset.
  if (result.unified.sourceSnapshotKeys) {
    var api = window.JSUnifiedListingsV8;
    if (typeof api.attachCompatible !== "function") return false;
    var options = {scoped: true, scopedFresh: true, preserveGlobalStatus: true, validateOnly: true};
    var validated = api.attachCompatible(replacements, result.unified, options);
    if (!validated || !validated.proofSupported || validated.matchedCount !== replacements.length) return false;
    options.validateOnly = false;
    options.supersedePending = true;
    api.attachCompatible(replacements, result.unified, options);
  } else if (!window.JSUnifiedListingsV8.mergeScoped(result.unified)) return false;
  jsListingsLoadGenerationV1 += 1;
  if (window.JSDataAccessV6 && typeof window.JSDataAccessV6.invalidateRead === "function") {
    window.JSDataAccessV6.invalidateRead("listingsCsv");
  }
  var byId = Object.create(null);
  replacements.forEach(function(item) { byId[item.propertyId] = item; });
  var nextItems = (allItems || []).map(function(previous) {
    var replacement = byId[previous.propertyId];
    if (!replacement) return previous;
    delete byId[previous.propertyId];
    replacement.sheetRow = previous.sheetRow || replacement.sheetRow;
    if (!replacement.latlng && previous.latlng && replacement.address === previous.address) {
      replacement.latlng = previous.latlng;
      replacement.latitude = previous.latitude;
      replacement.longitude = previous.longitude;
    }
    return replacement;
  });
  Object.keys(byId).forEach(function(id) { nextItems.push(byId[id]); });
  allItems = nextItems;
  window.JSUnifiedListingsV8.attach(allItems);
  window.jsInitialFullListingsLoadingV1 = false;
  isLoadingSheet = false;
  pendingAutoUpdate = false;
  updateTypeOptions(typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.enabled()
    ? window.JSQueryListingsV152.typeItems() : allItems);
  // A first-ever Today request may beat the initial complete CSV. Keep its
  // instant result, but do not leave the normal view permanently scoped-only.
  if (result.hasMore !== true) ensureCompleteBaseV1();
  // Root's period controller supplies authoritative visible IDs. Other rows,
  // favorites, selection, and the complete-dataset revision remain untouched.
  return true;
}

function ensureCompleteBaseV1() {
  if (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.enabled()) return;
  if (jsListingsCompleteBaseV1 || isLoadingSheet || typeof window.setTimeout !== "function") return;
  if (jsListingsFullBaseTimerV1 !== null && typeof window.clearTimeout === "function") {
    window.clearTimeout(jsListingsFullBaseTimerV1);
  }
  var scopedGeneration = jsListingsLoadGenerationV1;
  jsListingsFullBaseTimerV1 = window.setTimeout(function() {
    jsListingsFullBaseTimerV1 = null;
    if (scopedGeneration === jsListingsLoadGenerationV1 && !jsListingsCompleteBaseV1 && !isLoadingSheet) {
      loadSheet(true, true);
    }
  }, 0);
}

window.JSListingRefreshV1 = { applyScoped: applyScopedListingsV1, captureScopedRead: captureScopedReadV1,
  ensureCompleteBase: ensureCompleteBaseV1 };

function applyOriginalsSnapshotV1(result, revision, generation) {
  if (generation !== jsListingsLoadGenerationV1 || !result || result.ok === false ||
      !window.JSUnifiedListingsV8 || typeof window.JSUnifiedListingsV8.attach !== "function") return false;
  if (result.sourceSnapshotKeys) {
    var compatible = compatibleOriginalsResultV1(allItems, result);
    if (!compatible) return false;
    refreshOriginalMetadataPresentationV1();
    if (!compatible.complete) Promise.resolve().then(function() {
      return recoverOriginalMetadataV1(generation);
    }).catch(function(error) { console.warn("변경 매물 원본 연결 재확인 실패", error); });
    return true;
  }
  if (!revision || result.snapshotRevision !== revision || jsListingsRevisionV682 !== revision) return false;
  var view = captureAutoUpdateViewState();
  // Preserve selection and scroll, not the pre-metadata membership/order.
  // Otherwise a valid 54-row candidate result is overwritten with the old 52.
  view.preserveVisibleListV1 = false;
  window.JSUnifiedListingsV8.attach(allItems, result);
  preserveActionSelectionDuringRender = true;
  try {
    applyFilter();
    restoreAutoUpdateViewState(view);
  } finally {
    preserveActionSelectionDuringRender = false;
  }
  return true;
}

window.JSListingRefreshV1.applyOriginals = applyOriginalsSnapshotV1;
window.JSListingRefreshV1.generation = function() { return jsListingsLoadGenerationV1; };
window.JSListingRefreshV1.hasCompleteBase = function() { return jsListingsCompleteBaseV1; };
window.JSListingRefreshV1.recoverOriginals = function() { return recoverOriginalMetadataV1(jsListingsLoadGenerationV1, true); };
window.JSListingRefreshV1.requestVisibleOriginals = requestVisibleOriginalMetadataV1;
function reloadListingsAfterMutationV94() {
  // A pre-save full read must not publish or write its old group memberships.
  jsListingsLoadGenerationV1 += 1;
  if (window.JSUnifiedListingsV8 && typeof window.JSUnifiedListingsV8.invalidatePendingLoad === "function") window.JSUnifiedListingsV8.invalidatePendingLoad();
  if (window.JSDataAccessV6 && typeof window.JSDataAccessV6.invalidateRead === "function") window.JSDataAccessV6.invalidateRead("listingsCsv");
  isLoadingSheet = false;
  pendingAutoUpdate = false;
  return loadSheet(true, true);
}
window.JSListingRefreshV1.reloadAfterMutation = reloadListingsAfterMutationV94;

function persistCompleteDeltaCacheV125(revision, verifiedWholeV125) {
  var api=window.JSUnifiedListingsV8, cache=window.JSInitialListingsCacheV1;
  if (!jsListingsCompleteBaseV1 || !api || !cache || typeof cache.write !== "function" || !allItems.length ||
      typeof api.getOriginalMetadataStatus !== "function" || typeof api.allOriginals !== "function") return Promise.resolve(false);
  var status=api.getOriginalMetadataStatus();
  if (status.status !== "ready" || status.pendingCount || allItems.some(originalMetadataMutationPendingV1)) return Promise.resolve(false);
  var groups=Object.create(null), search=Object.create(null);
  allItems.forEach(function(item) {groups[item.propertyId]=api.allOriginals(item.propertyId);search[item.propertyId]=(item.sourceListingSearchV6579 || []).slice();});
  return cache.write(allItems,{ok:true,format:"expanded-v2",groups:groups,sourceSearchIds:search},
    {revision:String(revision || ""),preserveSavedAt:!verifiedWholeV125});
}

// Refresh only the masters and originals touched by a committed merge/split.
// A generation fence rejects any older full response without advancing the
// complete-dataset revision (concurrent collector changes still get polled).
async function refreshMovedListingsV99(result) {
  if (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.active()) return window.JSQueryListingsV152.afterMutation(result);
  var ids = Array.from(new Set((result && result.affectedPropertyIds || []).map(clean).filter(Boolean)));
  if (!ids.length || ids.length > (result.collectorDeltaV142 === true ? 1024 : 51) || !window.JSDataAccessV6) return false;
  jsListingsLoadGenerationV1 += 1;
  var generation = jsListingsLoadGenerationV1;
  window.JSUnifiedListingsV8.invalidatePendingLoad();
  window.JSDataAccessV6.invalidateRead("listingsCsv");
  isLoadingSheet = false;
  pendingAutoUpdate = false;
  var context = captureScopedReadV1(), parts = [];
  for (var start = 0; start < ids.length; start += 50) {
    var batch = ids.slice(start, start + 50);
    var part = await window.JSDataAccessV6.read("listingOriginals", {ids: batch.join(",")}, {cache: "no-store"});
    if (generation !== jsListingsLoadGenerationV1) return false;
    if (!part || part.ok !== true || !Array.isArray(part.items) || !Array.isArray(part.missingIds) || !part.unified ||
        !part.unified.sourceSnapshotKeys || !part.unified.sourceSnapshotPropertyIds || !Array.isArray(part.requestedIds) ||
        part.requestedIds.length !== batch.length || batch.some(function(id) { return part.requestedIds.indexOf(id) < 0; })) return false;
    var returned = part.items.map(function(row) { return clean(row.property_id) || clean(row.id); });
    if (returned.concat(part.missingIds).length !== batch.length || new Set(returned.concat(part.missingIds)).size !== batch.length ||
        returned.concat(part.missingIds).some(function(id) { return batch.indexOf(id) < 0; })) return false;
    parts.push(part);
  }
  var combined = {ok:true, items:[], missingIds:[], snapshotConsistency:"per-property-v1",
    unified:{ok:true,snapshotConsistency:"per-property-v1",groups:{},sourceSearchIds:{},sourceSnapshotKeys:{},sourceSnapshotPropertyIds:{}}};
  combined.unified.format = parts[0].unified.format;
  combined.unified.fields = parts[0].unified.fields;
  parts.forEach(function(part) {
    combined.items = combined.items.concat(part.items);
    combined.missingIds = combined.missingIds.concat(part.missingIds);
    ["groups","sourceSearchIds","sourceSnapshotKeys","sourceSnapshotPropertyIds"].forEach(function(key) {
      Object.assign(combined.unified[key], part.unified[key]);
    });
  });
  var currentById = Object.create(null);
  (allItems || []).forEach(function(item) { currentById[item.propertyId] = item; });
  if (combined.missingIds.some(function(id) {
    var current = currentById[id], before = context[id];
    return current && (!before || before.blocked || originalMetadataMutationPendingV1(current) ||
      scopedReadLocalValuesV1(current).some(function(value,index) { return value !== before.values[index]; }));
  })) return false;
  var view = captureAutoUpdateViewState();
  if (!applyScopedListingsV1(combined, context)) return false;
  var missing = new Set(combined.missingIds);
  allItems = allItems.filter(function(item) { return !missing.has(item.propertyId); });
  window.JSUnifiedListingsV8.attach(allItems);
  view.preserveVisibleListV1 = false;
  preserveActionSelectionDuringRender = true;
  try { applyFilter(); restoreAutoUpdateViewState(view); }
  finally { preserveActionSelectionDuringRender = false; }
  notifyListingsSnapshotV1("mutation-scoped", jsListingsRevisionV682);
  if (!result.deferCacheV125) await persistCompleteDeltaCacheV125(jsListingsRevisionV682);
  return true;
}
window.JSListingRefreshV1.refreshMoved = refreshMovedListingsV99;


function compatibleOriginalsResultV1(items, result, scoped) {
  if (!result || result.ok === false || !result.sourceSnapshotKeys || !result.sourceSnapshotPropertyIds ||
      !window.JSUnifiedListingsV8 || typeof window.JSUnifiedListingsV8.attachCompatible !== "function") return null;
  var applied = window.JSUnifiedListingsV8.attachCompatible(items, result, {scoped: !!scoped, scopedFresh: !!scoped});
  return applied && applied.proofSupported ? applied : null;
}

function compatibleOriginalsCacheV1(items) {
  var api = window.JSUnifiedListingsV8;
  if (!api || typeof api.pendingCompatibleIds !== "function" || api.pendingCompatibleIds().length ||
      typeof api.canCacheCompatible !== "function" || !api.canCacheCompatible(items)) return null;
  var groups = Object.create(null), searchIds = Object.create(null), keys = Object.create(null), ids = Object.create(null);
  (items || []).forEach(function(item) {
    groups[item.propertyId] = api.allOriginals(item.propertyId);
    searchIds[item.propertyId] = (item.sourceListingSearchV6579 || []).slice();
    keys[item.propertyId] = item.sourceSnapshotKey;
    ids[item.propertyId] = item.propertyId;
  });
  return {ok: true, format: "expanded-v2", groups: groups, sourceSearchIds: searchIds,
    sourceSnapshotKeys: keys, sourceSnapshotPropertyIds: ids};
}

function originalMetadataMutationPendingV1(item) {
  var key = item && (item.key || itemKey(item));
  var memoKey = typeof window.memoItemKeyV104 === "function" ? window.memoItemKeyV104(item) : key;
  var selectionKey = typeof window.actionSelectionKeyV660 === "function" ? window.actionSelectionKeyV660(item) : "";
  return !!(window.memoSavePendingKeysV655 && (window.memoSavePendingKeysV655[key] || window.memoSavePendingKeysV655[memoKey]) ||
    window.doneTogglePendingKeys && (window.doneTogglePendingKeys[key] || window.doneTogglePendingKeys[selectionKey]));
}

function refreshScopedOriginalsV1(ids, generation) {
  var previous = refreshScopedOriginalsV1.pending;
  if (previous && previous.generation === generation) return previous.promise;
  var unique = Array.from(new Set((ids || []).map(clean).filter(Boolean)));
  var allowed = new Set(unique), prioritized = [], prioritizedSet = new Set();
  // The CSV/whole-original caches can age independently during a collection.
  // Recover the rendered cards first, not an arbitrary prefix of the full map.
  var shown = typeof visibleListItems !== "undefined" && Array.isArray(visibleListItems)
    ? visibleListItems : Array.isArray(window.currentItems) ? window.currentItems : [];
  var start = typeof listRenderStart === "number" ? Math.max(0, listRenderStart) : 0;
  var end = typeof listRenderLimit === "number" ? Math.max(start, listRenderLimit) : start + 50;
  shown.slice(start, Math.min(end, start + 50)).forEach(function(item) {
    var id = clean(item && item.propertyId);
    if (allowed.has(id) && !prioritizedSet.has(id)) { prioritized.push(id); prioritizedSet.add(id); }
  });
  unique = prioritized.concat(unique.filter(function(id) { return !prioritizedSet.has(id); })).slice(0, 200);
  var cursor = 0;
  var task = {generation: generation, promise: null};
  function next() {
    if (generation !== jsListingsLoadGenerationV1 || cursor >= unique.length) return Promise.resolve();
    // A new viewport must not wait behind the remaining background batches.
    // The coalesced visible follow-up starts as soon as this one batch settles.
    if (cursor && task.visibleFollowUp) return Promise.resolve();
    var batch = unique.slice(cursor, cursor += 50);
    var requested = Object.create(null), before = Object.create(null);
    batch.forEach(function(id) { requested[id] = true; });
    (allItems || []).forEach(function(item) {
      if (requested[item.propertyId] && !originalMetadataMutationPendingV1(item)) before[item.propertyId] = getItemsDataSignatureV638([item]);
    });
    return window.JSDataAccessV6.read("listingOriginals", {ids: batch.join(",")}, {cache: "no-store"}).then(function(result) {
      if (generation !== jsListingsLoadGenerationV1) return;
      if (!result || result.ok === false || !Array.isArray(result.items) || !result.unified) throw new Error("변경 매물 원본 응답을 확인하지 못했습니다.");
      var seen = Object.create(null), current = Object.create(null);
      (allItems || []).forEach(function(item) { if (requested[item.propertyId]) current[item.propertyId] = item; });
      var replacements = result.items.map(function(row, index) {
        var item = listingChangeRowToItemV683(row, index), id = item.propertyId;
        if (!id || !requested[id] || seen[id]) throw new Error("변경 매물 원본번호 연결을 확인하지 못했습니다.");
        seen[id] = true;
        // Do not overwrite an edit made after this property's read began.
        if (!current[id] || originalMetadataMutationPendingV1(current[id]) || before[id] !== getItemsDataSignatureV638([current[id]])) return null;
        item.sheetRow = current[id].sheetRow || item.sheetRow;
        if (current[id].address === item.address && current[id].latlng) item.latlng = current[id].latlng;
        return item;
      }).filter(Boolean);
      var applied = compatibleOriginalsResultV1(replacements, result.unified, true);
      if (!applied) throw new Error("변경 매물 원본의 정합성을 확인하지 못했습니다.");
      var accepted = new Set(applied.matchedIds || []), byId = Object.create(null);
      replacements.forEach(function(item) { if (accepted.has(item.propertyId)) byId[item.propertyId] = item; });
      allItems = (allItems || []).map(function(item) { return byId[item.propertyId] || item; });
      window.JSUnifiedListingsV8.attach(allItems);
      refreshOriginalMetadataPresentationV1();
      return next();
    });
  }
  task.promise = Promise.resolve().then(next).then(function() {
    if (generation !== jsListingsLoadGenerationV1) return false;
    var remaining = window.JSUnifiedListingsV8.pendingCompatibleIds();
    if (remaining.length) window.JSUnifiedListingsV8.markSnapshotStale();
    else delete loadSheet.originalsRecoveryV1;
    // Successful progress may continue on the next one-minute poll. The retry
    // cap is for stalled/error recovery, not a permanent 600-property ceiling.
    var recovery = loadSheet.originalsRecoveryV1;
    if (remaining.length < (ids || []).length && recovery && recovery.revision === String(jsListingsRevisionV682 || "")) recovery.attempts = 0;
    return !remaining.length;
  }).catch(function(error) {
    if (generation === jsListingsLoadGenerationV1) {
      window.JSUnifiedListingsV8.markSnapshotStale();
      refreshOriginalMetadataPresentationV1();
    }
    console.warn("변경 매물 원본 재확인 실패", error);
    return false;
  }).finally(function() { if (refreshScopedOriginalsV1.pending === task) refreshScopedOriginalsV1.pending = null; });
  refreshScopedOriginalsV1.pending = task;
  return task.promise;
}

function requestVisibleOriginalMetadataV1() {
  if (typeof window.setTimeout !== "function") return;
  var generation = jsListingsLoadGenerationV1;
  if (requestVisibleOriginalMetadataV1.timer) {
    if (requestVisibleOriginalMetadataV1.timerGeneration === generation) return;
    window.clearTimeout(requestVisibleOriginalMetadataV1.timer);
  }
  requestVisibleOriginalMetadataV1.timerGeneration = generation;
  requestVisibleOriginalMetadataV1.timer = window.setTimeout(function() {
    requestVisibleOriginalMetadataV1.timer = null;
    var api = window.JSUnifiedListingsV8;
    if (generation !== jsListingsLoadGenerationV1 || !(allItems || []).length || !api ||
        typeof api.getOriginalMetadataStatus !== "function" || typeof api.pendingCompatibleIds !== "function") return;
    var shown = typeof visibleListItems !== "undefined" && Array.isArray(visibleListItems)
      ? visibleListItems : Array.isArray(window.currentItems) ? window.currentItems : [];
    var start = typeof listRenderStart === "number" ? Math.max(0, listRenderStart) : 0;
    var end = typeof listRenderLimit === "number" ? Math.max(start, listRenderLimit) : start + 50;
    var pendingIds = new Set(api.pendingCompatibleIds());
    // Pending source groups are withheld from the active view. Include those
    // in the current viewport so hiding an unverified ad cannot prevent its
    // bounded recovery forever; keep rendered cards first and the same cap.
    var boundsV129 = typeof map !== "undefined" && map && typeof map.getBounds === "function" ? map.getBounds() : null;
    var pendingViewportV129 = boundsV129 ? (allItems || []).filter(function(item) {
      return pendingIds.has(clean(item.propertyId)) && item.latlng && boundsV129.contain(item.latlng);
    }) : [];
    var ids = Array.from(new Set(shown.slice(start, Math.min(end, start + 50)).concat(pendingViewportV129).filter(function(item) {
      // Optimistic display rows are not persisted masters. Their exact save
      // receipt supplies the replacement IDs; legacy recovery must not query
      // a temporary split ID or race a pending edit with an old source read.
      return !item.previewOperationV225;
    }).map(function(item) {
      return clean(item && item.propertyId);
    }).filter(function(id) { return id && (pendingIds.has(id) || !api.getOriginalMetadataStatus(id).ready); }))).slice(0, 50);
    if (!ids.length) return;
    var pending = refreshScopedOriginalsV1.pending;
    if (pending && pending.generation === generation) {
      // A filter/scroll may expose new cards during an existing bounded pass.
      // Coalesce into one follow-up, never create parallel per-card requests.
      if (!pending.visibleFollowUp) {
        pending.visibleFollowUp = true;
        pending.promise.then(function() {
          if (generation === jsListingsLoadGenerationV1) requestVisibleOriginalMetadataV1();
        });
      }
      return;
    }
    if (requestVisibleOriginalMetadataV1.generation !== generation) {
      requestVisibleOriginalMetadataV1.generation = generation;
      requestVisibleOriginalMetadataV1.retryAt = Object.create(null);
    }
    var retryAt = requestVisibleOriginalMetadataV1.retryAt, now = Date.now();
    ids = ids.filter(function(id) { return now >= (retryAt[id] || 0); });
    if (!ids.length) return;
    // Re-rendering a failed/partial result must not create a request loop.
    if (Object.keys(retryAt).length > 500) {
      Object.keys(retryAt).forEach(function(id) { if (retryAt[id] <= now) delete retryAt[id]; });
      if (Object.keys(retryAt).length > 500) return;
    }
    ids.forEach(function(id) { retryAt[id] = now + 30 * 1000; });
    refreshScopedOriginalsV1(ids, generation);
  }, 120);
}

function refreshOriginalMetadataPresentationV1() {
  if (!(allItems || []).length) return;
  function paintMetadata() {
    var view = captureAutoUpdateViewState();
    view.preserveVisibleListV1 = false;
    applyPassiveListingFilterV345();
    restoreAutoUpdateViewState(view);
  }
  var query = window.JSQueryListingsV152;
  if (query?.active()) query.afterEditorPaintV345(paintMetadata);
  else paintMetadata();
}

function recoverOriginalMetadataV1(generation, force) {
  if (generation !== jsListingsLoadGenerationV1 || isLoadingSheet ||
      !window.JSUnifiedListingsV8 || typeof window.JSUnifiedListingsV8.getOriginalMetadataStatus !== "function") return false;
  var metadata = window.JSUnifiedListingsV8.getOriginalMetadataStatus();
  var pendingIds = typeof window.JSUnifiedListingsV8.pendingCompatibleIds === "function"
    ? window.JSUnifiedListingsV8.pendingCompatibleIds() : [];
  if (!metadata.retryable && !pendingIds.length) return false;
  var revision = String(jsListingsRevisionV682 || "");
  var recovery = loadSheet.originalsRecoveryV1;
  if (!recovery || recovery.revision !== revision) {
    recovery = loadSheet.originalsRecoveryV1 = {revision: revision, attempts: 0, nextAt: 0};
  }
  // One immediate recovery and at most two later revision-poll recoveries.
  // No per-card requests, render-loop retries or endless full downloads.
  if (!force && (recovery.attempts >= 3 || Date.now() < recovery.nextAt)) return false;
  recovery.attempts += 1;
  recovery.nextAt = Date.now() + 60 * 1000;
  return pendingIds.length ? refreshScopedOriginalsV1(pendingIds, generation) : loadSheet(true, true, true);
}

function loadSheet(isAuto, forceRefresh, originalsRecoveryAttempt, expectedRevision) {
  if (typeof window !== "undefined" && window.JSQueryListingsV152 && window.JSQueryListingsV152.enabled()) return window.JSQueryListingsV152.load(isAuto, forceRefresh);
  if (isLoadingSheet) {
    pendingAutoUpdate = true;
    document.getElementById("status").innerHTML = "주소 변환중... 자동 업데이트 대기";
    return;
  }

  /*
   * 자동업데이트의 화면 상태는 응답/좌표 준비 후 실제 렌더 직전에 저장합니다.
   * 요청을 기다리는 동안의 스크롤·선택 변경을 과거 상태로 되돌리지 않습니다.
   */
  var autoUpdateViewState = null;
  var autoUpdateDataSignatureV638 = isAuto
    ? getItemsDataSignatureV638(allItems || [])
    : "";

  isLoadingSheet = true;
  window.jsListingsRequestedScopeV123 = window.JSDataAccessV6 && typeof window.JSDataAccessV6.listingsScope === "function"
    ? window.JSDataAccessV6.listingsScope() : "all";
  setListingsLoadStatusV65("loading");
  var loadGenerationV1 = ++jsListingsLoadGenerationV1;
  var initialCacheVersionV94 = window.JSInitialListingsCacheV1 &&
    typeof window.JSInitialListingsCacheV1.version === "function" ? window.JSInitialListingsCacheV1.version() : "";
  errorItems = [];
  addressErrorSnapshotV41 = null;
  if (!isAuto && !(allItems || []).length) window.jsInitialFullListingsLoadingV1 = true;
  document.getElementById("status").innerHTML = isAuto
    ? "자동 업데이트 준비중..."
    : "전체 매물 한 번에 준비 중...";
  var liveInitialDataAppliedV1 = false;
  var initialLoadErrorV122 = null;
  var liveInitialItemsForCacheV1 = null;
  var initialCacheWriteStartedV1 = false;

  /*
   * 저장 직후와 데이터 리비전 변경 뒤에는 운영 D1 데이터를 강제로 다시 읽습니다.
   * 최초 요청은 캐시를 사용하되 응답에 묶인 리비전으로 변경 여부를 확인합니다.
   */
  var shouldForceRefresh = arguments.length >= 2
    ? !!forceRefresh
    : !!isAuto;
  var sheetRequest = window.JSDataAccessV6
    ? (typeof window.JSDataAccessV6.listingsSnapshot === "function"
      ? window.JSDataAccessV6.listingsSnapshot(shouldForceRefresh)
      : window.JSDataAccessV6.listingsCsv(shouldForceRefresh).then(function(body) { return { body: body, revision: "" }; }))
    : fetch(sheetURL, shouldForceRefresh ? {
      cache: "reload",
      headers: { "X-JS-Force-Refresh": "1" }
    } : {
      cache: "default"
    }).then(function(res) {
      if (res.ok) return res.text().then(function(body) {
        return { body: body, revision: String(res.headers.get("x-js-listings-revision") || "") };
      });
      return res.text().then(function(body) {
        var message = "D1 매물 데이터를 불러오지 못했습니다. (HTTP " + res.status + ")";
        try {
          var parsed = JSON.parse(body);
          if (parsed && parsed.message) message += " " + parsed.message;
        } catch (_) {}
        throw new Error(message);
      });
    });

  var unifiedResult = null;
  var sheetSnapshotV1 = null;
  var sheetPublishedV1 = false;
  var unifiedAppliedV1 = false;
  var compatibleCacheResultV1 = null;
  var compatiblePendingIdsV1 = null;
  var originalPairRecoveryStartedV1 = false;
  var validatedInitialCacheV125 = false;
  function applyLateUnifiedV1() {
    if (validatedInitialCacheV125) return;
    if (!sheetPublishedV1 || isLoadingSheet ||
        loadGenerationV1 !== jsListingsLoadGenerationV1 || !unifiedResult) return;
    if (compatiblePendingIdsV1 && compatiblePendingIdsV1.length && !originalPairRecoveryStartedV1) {
      originalPairRecoveryStartedV1 = true;
      Promise.resolve(recoverOriginalMetadataV1(loadGenerationV1)).then(function(recovered) {
        if (!recovered || loadGenerationV1 !== jsListingsLoadGenerationV1) return;
        compatibleCacheResultV1 = compatibleOriginalsCacheV1(allItems);
        liveInitialItemsForCacheV1 = allItems;
        persistInitialListingsCacheV1();
      }).catch(function(error) { console.warn("변경 매물 원본 연결 재확인 실패", error); });
    }
    if (unifiedAppliedV1) return;
    var compatible = compatibleOriginalsResultV1(allItems, unifiedResult);
    if (compatible) {
      unifiedAppliedV1 = true;
      compatiblePendingIdsV1 = compatible.pendingIds;
      compatibleCacheResultV1 = compatible.complete ? compatibleOriginalsCacheV1(allItems) : null;
      refreshOriginalMetadataPresentationV1();
      if (compatible.complete) { delete loadSheet.originalsRecoveryV1; persistInitialListingsCacheV1(); }
      else applyLateUnifiedV1();
      return;
    }
    if (!matchingListingSnapshotRevisionV1(sheetSnapshotV1, unifiedResult)) {
      if (unifiedResult.ok !== false && window.JSUnifiedListingsV8 &&
          typeof window.JSUnifiedListingsV8.markSnapshotStale === "function") window.JSUnifiedListingsV8.markSnapshotStale();
      // Failed reads need recovery too: a complete CSV alone cannot classify
      // candidate ads or supply their photos. Never accept mixed revisions.
      refreshOriginalMetadataPresentationV1();
      if (!originalsRecoveryAttempt && !originalPairRecoveryStartedV1) {
        originalPairRecoveryStartedV1 = true;
        Promise.resolve().then(function() {
          return recoverOriginalMetadataV1(loadGenerationV1);
        }).catch(function(error) { console.warn("매물 원본 연결 재확인 실패", error); });
      }
      return;
    }
    if (!applyOriginalsSnapshotV1(unifiedResult, sheetSnapshotV1.revision, loadGenerationV1)) return;
    unifiedAppliedV1 = true;
    delete loadSheet.originalsRecoveryV1;
    persistInitialListingsCacheV1();
  }
  function persistInitialListingsCacheV1() {
    if (
      (isAuto && !originalsRecoveryAttempt && !(window.JSInitialListingsCacheV1 &&
        typeof window.JSInitialListingsCacheV1.needsRefresh === "function" && window.JSInitialListingsCacheV1.needsRefresh(sheetSnapshotV1 && sheetSnapshotV1.revision))) ||
      initialCacheWriteStartedV1 || !liveInitialItemsForCacheV1 ||
      !unifiedResult || unifiedResult.ok === false ||
      loadGenerationV1 !== jsListingsLoadGenerationV1 ||
      (!compatibleCacheResultV1 && !matchingListingSnapshotRevisionV1(sheetSnapshotV1, unifiedResult)) ||
      !window.JSInitialListingsCacheV1 ||
      typeof window.JSInitialListingsCacheV1.write !== "function"
    ) return;
    if (typeof window.JSInitialListingsCacheV1.version === "function" &&
        initialCacheVersionV94 !== window.JSInitialListingsCacheV1.version()) return;
    initialCacheWriteStartedV1 = true;
    window.JSInitialListingsCacheV1.write(liveInitialItemsForCacheV1, compatibleCacheResultV1 || unifiedResult,
      {revision:sheetSnapshotV1.revision}).then(function(saved) {
      if (saved && loadGenerationV1 === jsListingsLoadGenerationV1) document.documentElement.setAttribute("data-initial-list-cache-live", "true");
    });
  }
  var unifiedRequest = window.JSUnifiedListingsV8 && typeof window.JSUnifiedListingsV8.load === "function"
    ? window.JSUnifiedListingsV8.load(Boolean(isAuto), {deferCommit: true})
    : Promise.resolve({ ok: false, groups: {} });
  unifiedRequest.then(function(result) {
    if (loadGenerationV1 !== jsListingsLoadGenerationV1) return;
    unifiedResult = result || {ok: false, groups: {}};
    applyLateUnifiedV1();
  }).catch(function(error) {
    console.warn("Unified listing initial load failed", error);
  });

  if (!isAuto && window.JSInitialListingsCacheV1 &&
      typeof window.JSInitialListingsCacheV1.read === "function") {
    window.JSInitialListingsCacheV1.read().then(function(snapshot) {
      if (liveInitialDataAppliedV1 || loadGenerationV1 !== jsListingsLoadGenerationV1 ||
          jsListingsLoadStateV65.phase === "auth" ||
          !isLoadingSheet && jsListingsLoadStateV65.phase !== "error") return;
      if (typeof window.JSInitialListingsCacheV1.version === "function" &&
          initialCacheVersionV94 !== window.JSInitialListingsCacheV1.version()) return;
      // A failed network read must not discard a slower, still-valid local
      // snapshot. Keep failure diagnostics without leaving the usable list blank.
      if (showInitialFullListingsCacheV1(snapshot) && !isLoadingSheet && initialLoadErrorV122) {
        setListingsLoadStatusV65("error", initialLoadErrorV122);
        document.getElementById("status").textContent = "최근 확인한 전체 매물 " +
          allItems.length.toLocaleString("ko-KR") + "개 표시";
      }
    });
  }

  /*
   * 공용 좌표 캐시는 D1 CSV에 좌표가 빠진 행이 있을 때만 지연 요청합니다.
   * 현재처럼 모든 행에 좌표가 있으면 초기 네트워크와 JSON 파싱에서 제외합니다.
   */
  var sharedGeocodeRequest = null;
  function getSharedGeocodeRequestV691() {
    if (!sharedGeocodeRequest) {
      sharedGeocodeRequest = typeof loadSharedGeocodeCache === "function"
        ? loadSharedGeocodeCache()
        : Promise.resolve({ ok: false, entries: {} });
    }
    return sharedGeocodeRequest;
  }

  /*
   * CSV 대표매물과 통합 원본(사진·출처·매매/임대 조건)을 동시에 요청합니다.
   * 직전 정상 전체 스냅샷이 있으면 모든 매물을 즉시 한 번에 표시하고,
   * 전체 CSV가 준비되면 즉시 최신 대표매물을 표시합니다. 큰 통합 원본 응답을
   * 기다리지 않으며 같은 리비전의 원본만 이후 사진·출처 정보로 붙입니다.
   */
  return sheetRequest
    .then(async function(snapshot) {
      if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
      if (snapshot.validatedCacheV125) {
        var cacheV125 = window.JSInitialListingsCacheV1;
        if (cacheV125 && cacheV125.version() === snapshot.cacheVersionV125 &&
            cacheV125.usable(snapshot.validatedCacheV125) &&
            (jsInitialFullListingsCacheHitV1 || showInitialFullListingsCacheV1(snapshot.validatedCacheV125))) {
          validatedInitialCacheV125 = true;
          liveInitialDataAppliedV1 = true;
          if (snapshot.deltaV125) {
            jsListingsRevisionV682 = String(snapshot.revision || "");
            isLoadingSheet = false;
            var deltaOwnerV125 = jsListingsLoadGenerationV1 + 1;
            try {
              var deltaAppliedV125 = await window.JSListingRefreshV1.refreshMoved({affectedPropertyIds:snapshot.deltaV125.changeIds,deferCacheV125:true,collectorDeltaV142:true});
              if (!deltaAppliedV125) throw new Error("변경 매물 확인을 완료하지 못했습니다.");
            } catch (deltaErrorV125) {
              if (jsListingsLoadGenerationV1 === deltaOwnerV125) {
                isLoadingSheet = false;
                setListingsLoadStatusV65(Number(deltaErrorV125.status) === 401 || Number(deltaErrorV125.status) === 403 ? "auth" : "error",deltaErrorV125);
              }
              throw deltaErrorV125;
            }
            snapshot.revision = snapshot.deltaV125.revision;
            var deltaGenerationV125 = jsListingsLoadGenerationV1;
            await persistCompleteDeltaCacheV125(snapshot.revision,true);
            if (deltaGenerationV125 !== jsListingsLoadGenerationV1) return false;
          }
          jsListingsRevisionV682 = snapshot.revision;
          jsListingsCompleteBaseV1 = true;
          window.jsInitialFullListingsLoadingV1 = false;
          isLoadingSheet = false;
          pendingAutoUpdate = false;
          setListingsLoadStatusV65("ready");
          document.documentElement.setAttribute("data-initial-cache-validated-v125","true");
          document.getElementById("status").textContent = "전체 매물 " + allItems.length.toLocaleString("ko-KR") + "개 · 최신 변경 확인 완료";
          notifyListingsSnapshotV1("full",snapshot.revision);
          return true;
        }
        // An edit/account/scope invalidated the cache during the tiny check.
        // Read current data; never resurrect the validated but superseded copy.
        snapshot = await window.JSDataAccessV6.listingsSnapshot(true);
        if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
      }
      // A shared server build may have started before the revision that caused
      // this refresh. Keep the complete visible snapshot until the requested
      // version (or a server-verified newer version) is actually available.
      if (isAuto && jsListingsCompleteBaseV1 && expectedRevision && expectedRevision !== "0" &&
          String(snapshot.revision || "") !== expectedRevision) {
        var latestRevisionV112 = await fetchDataRevisionV682("listings");
        if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
        if (!snapshot.revision || snapshot.revision === "0" || snapshot.revision !== latestRevisionV112) {
          throw new Error("최신 목록이 아직 준비되지 않았습니다. 기존 목록을 유지합니다.");
        }
      }
      // When a complete view is already visible, a fast new CSV must not
      // replace its cards/photos with an originals-less intermediate view.
      // Publish the new pair atomically; an unsuccessful check keeps the last
      // confirmed view and watermark, without calling it newly verified.
      if ((allItems || []).length && (jsInitialFullListingsCacheHitV1 || isAuto && jsListingsCompleteBaseV1)) {
        var stagedBaseSignatureV126 = getItemsDataSignatureV638(allItems);
        if (jsInitialFullListingsCacheHitV1) jsInitialFullListingsCacheSignatureV1 = stagedBaseSignatureV126;
        document.documentElement.setAttribute("data-listings-pair-staged-v126", "pending");
        // A changed CSV is only a hint. Today can check its independently
        // verified subset while the full pair still awaits original metadata.
        if (isAuto && !unifiedResult && window.JSTodayListingsV1 &&
            typeof window.JSTodayListingsV1.onPendingSnapshot === "function") {
          window.JSTodayListingsV1.onPendingSnapshot(snapshot.revision);
        }
        var stagedOriginalsV126 = await unifiedRequest;
        if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
        if (stagedBaseSignatureV126 !== getItemsDataSignatureV638(allItems) ||
            window.JSInitialListingsCacheV1 && typeof window.JSInitialListingsCacheV1.version === "function" &&
            window.JSInitialListingsCacheV1.version() !== initialCacheVersionV94) {
          document.documentElement.setAttribute("data-listings-pair-staged-v126", "edited");
          throw new Error("화면에 확정된 수정이 있어 이전 전체 응답을 적용하지 않았습니다.");
        }
        if (!stagedOriginalsV126 || stagedOriginalsV126.ok === false ||
            !(stagedOriginalsV126.sourceSnapshotKeys && stagedOriginalsV126.sourceSnapshotPropertyIds) &&
            !matchingListingSnapshotRevisionV1(snapshot, stagedOriginalsV126)) {
          document.documentElement.setAttribute("data-listings-pair-staged-v126", "unverified");
          throw new Error("목록과 원본의 최신 버전을 함께 확인하지 못했습니다. 최근 확인 자료를 유지합니다.");
        }
        unifiedResult = stagedOriginalsV126;
        // Per-master proofs are checked against the parsed CSV below. A
        // whole-file watermark alone must never bypass those existing checks.
        document.documentElement.setAttribute("data-listings-pair-staged-v126", "received");
      }
      liveInitialDataAppliedV1 = true;
      window.jsListingsDatasetScopeV123 = snapshot.scope || "all";
      sheetSnapshotV1 = {revision: snapshot.revision};
      var data = snapshot.body;
      // This complete CSV is the master-list baseline, never a scoped result.
      // Original metadata and reusable pairs still require equal revisions.
      var snapshotRevision = String(snapshot.revision || "");
      var rows = snapshot.rows || parseCSVRecordsV655(data);
      if (!rows.length || rows[0].length < 15 || /^\s*</.test(String(rows[0][0] || ""))) {
        throw new Error("매물 목록 응답을 확인하지 못했습니다.");
      }
      var rawItems = [];
      var itemSliceStartedV68 = Date.now();

      for (var i = 1; i < rows.length; i++) {
        var c = rows[i];
        if (rows[0].length >= 33 && c.length !== rows[0].length) throw new Error("매물 목록이 끝까지 수신되지 않았습니다.");

        var rawDeposit = clean(c[4]);
        var rawRent = clean(c[5]);
        var rawFee = clean(c[6]);
        var rawPremium = clean(c[7]);
        var rawArea = clean(c[8]);
        var item = {
          name: clean(c[0]),
          address: clean(c[1]),
          room: clean(c[2]),
          type: clean(c[3]),
          deposit: Number(rawDeposit) || 0,
          rent: Number(rawRent) || 0,
          fee: Number(rawFee) || 0,
          premium: Number(rawPremium) || 0,
          area: Number(rawArea) || 0,
          displayValuePresence: {
            deposit: rawDeposit !== "",
            rent: rawRent !== "",
            fee: rawFee !== "",
            premium: rawPremium !== "",
            area: rawArea !== ""
          },
          landlordPhone: clean(c[9]),
          tenantPhone: clean(c[10]),
          memo: String(c[11] == null ? "" : c[11]).trim(),
          state: clean(c[12]),
          regDate: clean(c[13]),
          source: clean(c[14]),
          propertyId: clean(c[15]),
          sourceLink: clean(c[16]),
          contactListRaw: String(c[17] == null ? "" : c[17]).trim(),
          buildingYear: clean(c[18]),
          buildingElevators: Number(clean(c[19])) || 0,
          buildingApprovalDate: clean(c[20]),
          buildingInfoCheckedAt: clean(c[21]),
          buildingInfoStatus: clean(c[22]),
          registrationAt: clean(c[23]),
          lastCollectedAt: clean(c[24]),
          latitude: clean(c[25]) === "" ? null : Number(c[25]),
          longitude: clean(c[26]) === "" ? null : Number(c[26]),
          buildingElevatorCapacity: Number(clean(c[27])) || 0,
          tradeType: clean(c[28]) || "lease",
          saleCategory: clean(c[29]),
          salePrice: clean(c[30]) === "" ? null : Number(c[30]),
          saleDetails: parseDirectSaleDetailsV1(c[31]),
          sourceSnapshotKey: clean(c[32]),
          sourceAvailabilityV129: clean(c[33]),
          holdReason: clean(c[34]),
          holdNotePresent: clean(c[35]) === '1',
          sheetRow: i + 1,
          latlng: null
        };

        item.key = itemKey(item);

        if (Number.isFinite(item.latitude) && Number.isFinite(item.longitude) &&
            item.latitude >= -90 && item.latitude <= 90 &&
            item.longitude >= -180 && item.longitude <= 180 &&
            window.kakao && kakao.maps) {
          item.latlng = new kakao.maps.LatLng(item.latitude, item.longitude);
        }

        if (item.address) rawItems.push(item);
        rows[i] = null;
        if (i % 128 === 0 && Date.now() - itemSliceStartedV68 >= 12) {
          await new Promise(function(resolve) { setTimeout(resolve, 0); });
          if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
          itemSliceStartedV68 = Date.now();
        }
      }
      // The network result is consumed once. Release the CSV-only strings and
      // row arrays before attaching originals/filtering the complete baseline.
      rows.length = 0;
      snapshot.rows = null;
      snapshot.body = null;
      data = null;

      if (stagedBaseSignatureV126 !== undefined) {
        if (stagedBaseSignatureV126 !== getItemsDataSignatureV638(allItems)) {
          throw new Error("확정된 수정과 충돌하는 이전 전체 응답을 적용하지 않았습니다.");
        }
        if (unifiedResult && unifiedResult.sourceSnapshotKeys) {
          var stagedProofV126 = window.JSUnifiedListingsV8.attachCompatible(rawItems, unifiedResult, {validateOnly:true});
          if (!stagedProofV126 || !stagedProofV126.proofSupported || rawItems.length && !stagedProofV126.matchedCount) {
            document.documentElement.setAttribute("data-listings-pair-staged-v126", "unverified");
            throw new Error("변경 목록의 원본 연결을 확인하지 못했습니다. 최근 확인 자료를 유지합니다.");
          }
        }
      }
      var compatible = compatibleOriginalsResultV1(rawItems, unifiedResult);
      if (compatible) {
        unifiedAppliedV1 = true;
        compatiblePendingIdsV1 = compatible.pendingIds;
        compatibleCacheResultV1 = compatible.complete ? compatibleOriginalsCacheV1(rawItems) : null;
        if (compatible.complete) delete loadSheet.originalsRecoveryV1;
      } else if (matchingListingSnapshotRevisionV1(snapshot, unifiedResult) &&
          window.JSUnifiedListingsV8 && typeof window.JSUnifiedListingsV8.attach === "function") {
        window.JSUnifiedListingsV8.attach(rawItems, unifiedResult);
        unifiedAppliedV1 = true;
        delete loadSheet.originalsRecoveryV1;
      } else if (window.JSUnifiedListingsV8 && typeof window.JSUnifiedListingsV8.attach === "function") {
        // Reuse last-known photo/source metadata without committing a mismatched
        // network response; all representative prices/dates still come from CSV.
        window.JSUnifiedListingsV8.attach(rawItems);
      }

      var liveInitialSignatureV1 = jsInitialFullListingsCacheHitV1 ? getItemsDataSignatureV638(rawItems) : "";
      var liveInitialUnifiedSignatureV1 = jsInitialFullListingsCacheHitV1 && window.JSInitialListingsCacheV1 &&
        typeof window.JSInitialListingsCacheV1.unifiedSignatureForItems === "function"
          ? window.JSInitialListingsCacheV1.unifiedSignatureForItems(rawItems, unifiedResult)
          : "";
      var canKeepFullInitialCacheV1 = !isAuto && jsInitialFullListingsCacheHitV1 &&
        !!matchingListingSnapshotRevisionV1(snapshot, unifiedResult) &&
        jsInitialFullListingsCacheSignatureV1 === liveInitialSignatureV1 &&
        jsInitialFullListingsCacheUnifiedSignatureV1 === liveInitialUnifiedSignatureV1;

      liveInitialItemsForCacheV1 = rawItems;
      // Keep failed geocodes tied to this published snapshot even after the
      // map's allItems is narrowed to successfully located rows.
      addressErrorSnapshotV41 = rawItems;
      persistInitialListingsCacheV1();

      if (canKeepFullInitialCacheV1 && jsInitialFullListingsCacheItemsV1) {
        /*
         * 직전 전체 스냅샷과 최신 D1/통합정보가 같으면 이미 표시된 전체 목록과
         * 클러스터 DOM을 그대로 유지합니다. 최신 검색 인덱스만 캐시 객체에 붙여
         * 새로고침 뒤 두 번째 목록 그리기와 스크롤 초기화를 만들지 않습니다.
         */
        if (window.JSUnifiedListingsV8 && typeof window.JSUnifiedListingsV8.attach === "function") {
          window.JSUnifiedListingsV8.attach(jsInitialFullListingsCacheItemsV1, unifiedResult);
        }
        allItems = jsInitialFullListingsCacheItemsV1;
        addressErrorSnapshotV41 = allItems;
        errorItems = allItems.filter(function(item) { return !item.latlng; });
        jsListingsCompleteBaseV1 = true;
        jsListingsRevisionV682 = snapshotRevision;
        sheetPublishedV1 = true;
        notifyListingsSnapshotV1("full", snapshotRevision);
        currentItems = getFilteredItems({ includeUnlocated: true });
        window.jsInitialFullListingsLoadingV1 = false;
        updateErrorStatus();
        pendingAutoUpdate = false;
        isLoadingSheet = false;
        setListingsLoadStatusV65("ready");
        applyLateUnifiedV1();
        document.getElementById("status").innerHTML =
          "매물 " + allItems.length.toLocaleString("ko-KR") + "개 불러옴";
        return true;
      }

      /* 최신 전체 CSV를 먼저 반영하고 필요한 좌표만 별도로 준비합니다. */
      if (isAuto || jsInitialFullListingsCacheHitV1) {
        autoUpdateViewState = captureAutoUpdateViewState();
        autoUpdateViewState.preserveVisibleListV1 = false;
      }
      allItems = rawItems;
      jsListingsCompleteBaseV1 = true;
      jsListingsRevisionV682 = snapshotRevision;
      sheetPublishedV1 = true;
      notifyListingsSnapshotV1("full", snapshotRevision);
      updateTypeOptions(allItems);
      var allRowsAlreadyLocatedV691 = rawItems.length > 0 && rawItems.every(function(item) {
        return !!item.latlng;
      });
      var allRowsReadyWithoutSharedCacheV8213 = rawItems.length > 0 && rawItems.every(function(item) {
        return hasReadyCoordinateWithoutSharedCacheV8213(item);
      });
      /*
       * Missing building data is resolved only for cards that enter the visible
       * list. Bulk-prefetching every address kept server functions alive long
       * after the map was left idle and generated unnecessary hosting cost.
       */
      document.getElementById("status").innerHTML = allRowsAlreadyLocatedV691
        ? "전체 매물 " + allItems.length + "개 표시 중..."
        : "전체 매물 " + allItems.length + "개 확인 · 지도 좌표 준비 중...";

      if (!isAuto && !autoUpdateViewState && rawItems.length > 1000) {
        await new Promise(function(resolve) { setTimeout(resolve, 0); });
        if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
      }

      /*
       * 현재 D1 CSV에 좌표가 모두 있으면 0.7MB 공용 좌표 캐시 요청과
       * 목록/클러스터의 두 번째 렌더를 생략하고 즉시 한 번만 그립니다.
       */
      if (allRowsAlreadyLocatedV691 && !isAuto) {
        window.jsInitialFullListingsLoadingV1 = false;
        preserveActionSelectionDuringRender = !!autoUpdateViewState;
        try {
          applyFilter();
          if (autoUpdateViewState) restoreAutoUpdateViewState(autoUpdateViewState);
        } finally {
          preserveActionSelectionDuringRender = false;
        }
        updateErrorStatus();
        pendingAutoUpdate = false;
        isLoadingSheet = false;
        setListingsLoadStatusV65("ready");
        applyLateUnifiedV1();
        document.getElementById("status").innerHTML = "매물 " + allItems.length + "개 불러옴";
        return true;
      }

      // Even when a few addresses need coordinates, all complete CSV records
      // are available to local filters immediately; existing located rows render.
      window.jsInitialFullListingsLoadingV1 = false;
      if (!allRowsAlreadyLocatedV691 && !allRowsReadyWithoutSharedCacheV8213) {
        preserveActionSelectionDuringRender = !!autoUpdateViewState;
        applyFilter();
        if (autoUpdateViewState) restoreAutoUpdateViewState(autoUpdateViewState);
        preserveActionSelectionDuringRender = false;
      }
      (allRowsAlreadyLocatedV691 || allRowsReadyWithoutSharedCacheV8213
        ? Promise.resolve({ ok: true, entries: {} })
        : getSharedGeocodeRequestV691()).then(function() {
        if (loadGenerationV1 !== jsListingsLoadGenerationV1) return;
        geocodeItems(rawItems, function(doneItems) {
        if (loadGenerationV1 !== jsListingsLoadGenerationV1) return;
        var hasPendingPropertyEditV638 =
          typeof pendingPropertyEditStateV634 !== "undefined" &&
          !!pendingPropertyEditStateV634;
        var canKeepCurrentRenderV638 =
          !!isAuto &&
          !hasPendingPropertyEditV638 &&
          !unifiedAppliedV1 &&
          autoUpdateDataSignatureV638 === getItemsDataSignatureV638(doneItems);

        // The user can scroll or select another cluster while network/geocoding
        // is pending. Capture the live view immediately before replacing it.
        if (isAuto || jsInitialFullListingsCacheHitV1) {
          autoUpdateViewState = captureAutoUpdateViewState();
          autoUpdateViewState.preserveVisibleListV1 = false;
        }
        allItems = doneItems;
        if (!isAuto) window.jsInitialFullListingsLoadingV1 = false;

        /*
         * D1 내용이 바뀌지 않은 자동 확인은 기존 DOM과 클러스터를 그대로 둡니다.
         * 데이터 변경이 있을 때만 아래의 필터/지도/목록 렌더링을 한 번 수행합니다.
         */
        if (canKeepCurrentRenderV638) {
          updateErrorStatus();
          pendingAutoUpdate = false;
          isLoadingSheet = false;
          setListingsLoadStatusV65("ready");
          applyLateUnifiedV1();
          document.getElementById("status").innerHTML =
            "자동 업데이트 확인 완료 " + allItems.length + "개";
          return;
        }

        updateTypeOptions(allItems);

        /*
         * 자동업데이트가 같은 화면을 복원하는 동안에는
         * 작업 체크박스 선택을 유지합니다.
         */
        preserveActionSelectionDuringRender = !!autoUpdateViewState;

        /*
         * 지도/마커와 현재 필터 결과는 최신 데이터로 다시 계산합니다.
         */
        applyFilter();

        /*
         * 수정 직후에는 저장 직전 화면 상태를 우선 복원합니다.
         */
        if (
          typeof pendingPropertyEditStateV634 !== "undefined" &&
          pendingPropertyEditStateV634
        ) {
          var editPendingV634 = pendingPropertyEditStateV634;
          var aliasesV634 = editPendingV634.aliases || [];
          var preferredKeyV634 = editPendingV634.newKey || "";
          var availableKeyV634 = "";

          if (
            preferredKeyV634 &&
            (allItems || []).some(function(item) {
              return item && item.key === preferredKeyV634;
            })
          ) {
            availableKeyV634 = preferredKeyV634;
          } else {
            aliasesV634.some(function(aliasKey) {
              var exists = (allItems || []).some(function(item) {
                return item && item.key === aliasKey;
              });

              if (exists) {
                availableKeyV634 = aliasKey;
                return true;
              }

              return false;
            });
          }

          var editRestoreStateV634 = remapEditViewStateV634(
            editPendingV634.viewState,
            aliasesV634,
            availableKeyV634 || preferredKeyV634
          );

          editRestoreStateV634 =
            keepOnlyFilteredEditKeysV634(editRestoreStateV634);

          if (editRestoreStateV634) {
            restoreAutoUpdateViewState(editRestoreStateV634);
          }

          /*
           * 최신 key가 확인될 때만 임시 상태를 종료합니다.
           */
          if (availableKeyV634 === preferredKeyV634) {
            pendingPropertyEditStateV634 = null;
            pendingPropertyEditNewKeyV633 = null;
          }
        } else if (autoUpdateViewState) {
          restoreAutoUpdateViewState(autoUpdateViewState);
        }

        preserveActionSelectionDuringRender = false;

        updateErrorStatus();
        var waitText = pendingAutoUpdate ? " / 중복 업데이트 1회 건너뜀" : "";
        document.getElementById("status").innerHTML = isAuto ? "자동 업데이트 완료 " + allItems.length + "개" + waitText : "매물 " + allItems.length + "개 불러옴" + waitText;
        pendingAutoUpdate = false;
        isLoadingSheet = false;
        setListingsLoadStatusV65("ready");
        applyLateUnifiedV1();
        }, function(progressItems, remainingCount) {
        /*
         * 좌표 변환 도중 일부 매물만 목록에 다시 그리면 새로고침 직후 카드 수가
         * 여러 번 바뀝니다. 진행률만 알리고, 전체 좌표 작업이 끝난 뒤 applyFilter()
         * 에서 지도와 전체 목록을 한 번에 표시합니다.
         */
        if (loadGenerationV1 !== jsListingsLoadGenerationV1 || !progressItems || !progressItems.length || isAuto) return;
        document.getElementById("status").innerHTML =
          "전체 매물 준비 중 · 지도 좌표 " + progressItems.length + "개 확인 / 나머지 " +
          Math.max(0, Number(remainingCount) || 0) + "개 처리 중...";
        });
      });
      return true;
    })
    .catch(function(err) {
      if (loadGenerationV1 !== jsListingsLoadGenerationV1) return false;
      initialLoadErrorV122 = err;
      isLoadingSheet = false;
      if (!isAuto) window.jsInitialFullListingsLoadingV1 = false;
      document.getElementById("status").innerHTML = "D1 불러오기 오류";
      var authFailureV65 = Number(err && err.status) === 401 || Number(err && err.status) === 403;
      setListingsLoadStatusV65(authFailureV65 ? "auth" : "error", err);
      if (!authFailureV65 && !jsListingsCompleteBaseV1 && jsListingsLoadStateV65.autoRetries < 1 &&
          document.visibilityState !== "hidden" && navigator.onLine !== false &&
          (!err || err.retryable !== false) && (Number(err && err.status || 0) === 0 || Number(err && err.status) >= 500)) {
        jsListingsLoadStateV65.retryTimer = setTimeout(function() { retryListingsLoadV65(false); }, 2000);
      }
      console.error(err);
      return false;
    });
}


function uniqueGeocodeValuesV6417(values) {
  var seen = {};

  return (values || []).filter(function(value) {
    var normalized = String(value || "").replace(/\s+/g, " ").trim();
    if (!normalized || seen[normalized]) return false;
    seen[normalized] = true;
    return true;
  });
}


function buildAddressCandidatesV6417(address) {
  var normalized = normalizeAddressForCache(address);
  if (!normalized) return [];

  var candidates = [normalized];
  if (!/^(?:대전|대전광역시)\s/.test(normalized)) {
    candidates.push("대전 " + normalized);
    candidates.push("대전광역시 " + normalized);
  }

  return uniqueGeocodeValuesV6417(candidates);
}


function compactGeocodeTextV6417(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^0-9a-z가-힣]/g, "");
}


function simplifyBuildingNameV6417(name) {
  var simplified = String(name || "").replace(/\s+/g, " ").trim();
  var previous = "";

  while (simplified && simplified !== previous) {
    previous = simplified;
    simplified = simplified
      .replace(/\s*(?:단지내)?(?:오피스텔|아파트|주상복합|OT)?\s*(?:상가|점포|판매시설)$/i, "")
      .replace(/\s*(?:아파트|오피스텔|주상복합)$/i, "")
      .trim();
  }

  return simplified || String(name || "").trim();
}


function isSpecificBuildingNameV6417(name) {
  var compact = compactGeocodeTextV6417(name);
  var genericNames = {
    "": true,
    "상가": true,
    "점포": true,
    "상가점포": true,
    "일반상가": true,
    "집합상가": true,
    "상가주택": true,
    "상가건물": true,
    "근린생활시설": true,
    "사무실": true,
    "공장": true,
    "창고": true,
    "주택": true,
    "건물": true,
    "토지": true,
    "기타": true
  };

  return compact.length >= 4 && !genericNames[compact];
}


function getAddressRegionTokensV6417(address) {
  return uniqueGeocodeValuesV6417(
    String(address || "")
      .replace(/[(),]/g, " ")
      .split(/\s+/)
      .filter(function(token) {
        return /^[가-힣0-9]+(?:구|동|읍|면|리)$/.test(token);
      })
  );
}


function buildPlaceKeywordsV6417(item) {
  var originalName = String((item && item.name) || "").replace(/\s+/g, " ").trim();
  var simpleName = simplifyBuildingNameV6417(originalName);
  if (!isSpecificBuildingNameV6417(simpleName)) return [];

  var regionText = getAddressRegionTokensV6417(item && item.address).join(" ");
  return uniqueGeocodeValuesV6417([
    ["대전", regionText, originalName].filter(Boolean).join(" "),
    ["대전", regionText, simpleName].filter(Boolean).join(" "),
    ["대전", simpleName].filter(Boolean).join(" "),
    simpleName
  ]);
}


function pickPlaceResultV6417(results, item) {
  var buildingKey = compactGeocodeTextV6417(simplifyBuildingNameV6417(item && item.name));
  var regionTokens = getAddressRegionTokensV6417(item && item.address);
  var best = null;
  var bestScore = -1;

  (results || []).forEach(function(result) {
    var candidateNameKey = compactGeocodeTextV6417(simplifyBuildingNameV6417(result && result.place_name));
    var addressText = [result && result.address_name, result && result.road_address_name]
      .filter(Boolean)
      .join(" ");
    var addressKey = compactGeocodeTextV6417(addressText);
    var nameMatched =
      buildingKey &&
      candidateNameKey &&
      (candidateNameKey.indexOf(buildingKey) >= 0 || buildingKey.indexOf(candidateNameKey) >= 0);

    if (!nameMatched) return;

    var regionMatches = regionTokens.filter(function(token) {
      return addressKey.indexOf(compactGeocodeTextV6417(token)) >= 0;
    }).length;

    /* 같은 건물명이 다른 지역에도 있을 수 있으므로, 주소에 구/동 중 하나는 일치해야 합니다. */
    if (regionTokens.length && regionMatches === 0) return;

    var score = candidateNameKey === buildingKey ? 30 : 20;
    score += regionMatches * 5;
    if (result && result.category_group_code) score += 1;

    if (score > bestScore) {
      best = result;
      bestScore = score;
    }
  });

  return best;
}


function geocodeItems(items, callback, progressCallback) {
  var done = [];
  var total = items.length;
  var pendingItems = [];
  var pendingTotal = 0;
  var index = 0;
  var convertedCount = 0;
  var cachedCount = 0;

  // 성능 핵심:
  // 1) 이미 변환했던 주소는 localStorage 캐시에서 즉시 사용
  // 2) 캐시에 없는 새 주소만 카카오 주소검색으로 순차 변환
  // 3) 주소 DB에 없는 옛 지번은 건물명으로 한 번 더 찾아 현재 좌표를 사용
  // 4) 카카오 일시 오류는 최대 3회 재시도한 뒤에만 오류 처리
  var requestDelay = 170;
  var retryDelay = 450;
  var maxRetry = 3;
  var places = null;
  var lastProgressCount = 0;

  if (total === 0) {
    callback([]);
    return;
  }

  /*
   * 기존 방식은 캐시 확인도 한 행씩 처리해서 마지막 행이 끝날 때까지
   * 클러스터가 전혀 보이지 않았습니다. 먼저 전체 캐시를 한 번에 읽어
   * 좌표가 준비된 매물을 즉시 표시합니다.
   */
  items.forEach(function(item) {
    if (!item || !item.address) return;

    var addressKey = normalizeAddressForCache(item.address);
    var sourceLat = item.latitude == null || item.latitude === "" ? NaN : Number(item.latitude);
    var sourceLng = item.longitude == null || item.longitude === "" ? NaN : Number(item.longitude);
    var cached = geocodeCache[addressKey];

    if (Number.isFinite(sourceLat) && Number.isFinite(sourceLng) &&
        sourceLat >= -90 && sourceLat <= 90 && sourceLng >= -180 && sourceLng <= 180) {
      item.latlng = new kakao.maps.LatLng(sourceLat, sourceLng);
      done.push(item);
      cachedCount++;
    } else if (cached && cached.lat && cached.lng) {
      item.latlng = new kakao.maps.LatLng(cached.lat, cached.lng);
      done.push(item);
      cachedCount++;
    } else {
      pendingItems.push(item);
    }
  });

  pendingTotal = pendingItems.length;

  if (pendingTotal === 0) {
    callback(done);
    return;
  }

  try {
    if (!kakao.maps.services || typeof kakao.maps.services.Geocoder !== "function" ||
        typeof kakao.maps.services.Places !== "function") throw new Error("주소검색 모듈 미준비");
    if (!geocoder) geocoder = new kakao.maps.services.Geocoder();
    places = new kakao.maps.services.Places();
  } catch (_) {
    pendingItems.forEach(function(item) {
      item.geocodeErrorReason = "지도 주소검색을 불러오지 못했습니다. 저장된 좌표가 있는 매물부터 표시합니다.";
      errorItems.push(item);
    });
    callback(done);
    return;
  }

  if (cachedCount > 0 && cachedCount < total && typeof progressCallback === "function") {
    lastProgressCount = done.length;
    progressCallback(done.slice(), pendingTotal);
  }

  function updateProgress(mode) {
    var text = "새 주소 처리중 " + Math.min(index + 1, pendingTotal) + " / " + pendingTotal;

    if (mode === "cache") {
      text += " · 저장좌표 " + cachedCount + "개 사용";
    }

    if (mode === "search") {
      text += " · 새 주소 변환중";
    }

    if (mode === "retry") {
      text = "주소 재시도중 " + (index + 1) + " / " + pendingTotal;
    }

    document.getElementById("status").innerHTML = text;
  }

  function finishOne(delay) {
    convertedCount++;
    index++;

    if (index >= pendingTotal) {
      saveGeocodeCache();
      callback(done);
      return;
    }

    /* 새 좌표마다 전체 DOM을 다시 만들지 않고 8개 단위로 추가 표시합니다. */
    if (
      typeof progressCallback === "function" &&
      done.length > lastProgressCount &&
      done.length - lastProgressCount >= 8
    ) {
      lastProgressCount = done.length;
      progressCallback(done.slice(), pendingTotal - index);
    }

    setTimeout(processNext, delay || 0);
  }

  function saveGeocodeSuccess(item, addressKey, lat, lng, metadata) {
    geocodeCache[addressKey] = {
      lat: lat,
      lng: lng,
      savedAt: new Date().toISOString(),
      source: (metadata && metadata.source) || "address",
      matchedAddress: (metadata && metadata.matchedAddress) || ""
    };
    geocodeCacheDirty = true;
    if (typeof queueSharedGeocodeEntry === "function") {
      queueSharedGeocodeEntry(addressKey, geocodeCache[addressKey]);
    }

    item.latlng = new kakao.maps.LatLng(lat, lng);
    item.geocodeFallback = (metadata && metadata.source) || "address";
    done.push(item);
    finishOne(requestDelay);
  }

  function finishGeocodeError(item, hadTransientError) {
    item.geocodeErrorReason = hadTransientError
      ? "카카오 지도 일시 오류 또는 검색 결과 없음"
      : "주소·건물명 검색 결과 없음";
    errorItems.push(item);
    finishOne(requestDelay);
  }

  function searchPlaceFallback(item, keywords, keywordIndex, retryCount, hadTransientError) {
    if (!keywords || keywordIndex >= keywords.length) {
      finishGeocodeError(item, hadTransientError);
      return;
    }

    var keyword = keywords[keywordIndex];
    places.keywordSearch(keyword, function(result, status) {
      if (status === kakao.maps.services.Status.OK && result && result.length > 0) {
        var matched = pickPlaceResultV6417(result, item);
        if (matched && matched.y && matched.x) {
          saveGeocodeSuccess(
            item,
            normalizeAddressForCache(item.address),
            matched.y,
            matched.x,
            {
              source: "building",
              matchedAddress: matched.road_address_name || matched.address_name || keyword
            }
          );
          return;
        }
      }

      if (status === kakao.maps.services.Status.ERROR && retryCount < 2) {
        updateProgress("retry");
        setTimeout(function() {
          searchPlaceFallback(item, keywords, keywordIndex, retryCount + 1, true);
        }, retryDelay * Math.pow(2, retryCount));
        return;
      }

      setTimeout(function() {
        searchPlaceFallback(
          item,
          keywords,
          keywordIndex + 1,
          0,
          hadTransientError || status === kakao.maps.services.Status.ERROR
        );
      }, 120);
    }, { size: 15 });
  }

  function searchAddress(item, candidates, candidateIndex, retryCount, hadTransientError) {
    var addressKey = normalizeAddressForCache(item.address);
    if (!candidates || candidateIndex >= candidates.length) {
      searchPlaceFallback(item, buildPlaceKeywordsV6417(item), 0, 0, hadTransientError);
      return;
    }

    geocoder.addressSearch(candidates[candidateIndex], function(result, status) {
      if (status === kakao.maps.services.Status.OK && result && result.length > 0) {
        saveGeocodeSuccess(item, addressKey, result[0].y, result[0].x, {
          source: "address",
          matchedAddress: result[0].address_name || candidates[candidateIndex]
        });
        return;
      }

      if (status === kakao.maps.services.Status.ERROR && retryCount < maxRetry) {
        updateProgress("retry");

        setTimeout(function() {
          searchAddress(item, candidates, candidateIndex, retryCount + 1, true);
        }, retryDelay * Math.pow(2, retryCount));

        return;
      }

      setTimeout(function() {
        searchAddress(
          item,
          candidates,
          candidateIndex + 1,
          0,
          hadTransientError || status === kakao.maps.services.Status.ERROR
        );
      }, 120);
    });
  }

  function processNext() {
    var item = pendingItems[index];

    if (!item || !item.address) {
      finishOne(0);
      return;
    }

    var addressKey = normalizeAddressForCache(item.address);
    var cached = geocodeCache[addressKey];

    if (cached && cached.lat && cached.lng) {
      /* 시작 시 캐시에서 이미 넣은 행은 중복 추가하지 않습니다. */
      if (!item.latlng) {
        item.latlng = new kakao.maps.LatLng(cached.lat, cached.lng);
        done.push(item);
        cachedCount++;
      }
      updateProgress("cache");

      // 캐시된 주소는 기다리지 않고 빠르게 넘김.
      // 50개마다 아주 짧게 쉬어서 모바일 화면 멈춤을 방지.
      finishOne(cachedCount % 50 === 0 ? 15 : 0);
      return;
    }

    updateProgress("search");
    searchAddress(item, buildAddressCandidatesV6417(item.address), 0, 0, false);
  }

  processNext();
}


function parseDirectSaleDetailsV1(value) {
  try { var result = JSON.parse(value || "{}"); return result && typeof result === "object" && !Array.isArray(result) && Object.keys(result).length ? result : null; }
  catch (_) { return null; }
}

/* 목록에 적용한 것과 같은 검색/지도 범위 기준을 사용합니다. */
function updateMapListingCountV825(filteredItems) {
  // Only the overlay fallback needs a layout read after updating the markers.
  var hasFilteredCount = Array.isArray(filteredItems) || (typeof getFilteredItems === "function" && typeof map !== "undefined" && map);
  var mapElement = hasFilteredCount ? null : document.getElementById("map");
  var projection = mapElement && typeof map !== "undefined" && map && map.getProjection
    ? getMapDisplayProjectionV1()
    : null;
  var canCheckViewport = !!(
    mapElement && projection &&
    mapElement.clientWidth > 0 && mapElement.clientHeight > 0
  );
  var count = Array.isArray(filteredItems) ? filteredItems.length : typeof getFilteredItems === "function" && typeof map !== "undefined" && map
    ? getFilteredItems().length : (overlays || []).reduce(function(total, overlay) {
    if (!overlay || !overlay.__cluster) return total;

    var cluster = overlay.__cluster;
    if (canCheckViewport) {
      var position = cluster.displayLatlng || cluster.latlng;
      var point = position ? projection.containerPointFromCoords(position) : null;
      if (
        !point ||
        point.x < 0 || point.x > mapElement.clientWidth ||
        point.y < 0 || point.y > mapElement.clientHeight
      ) {
        return total;
      }
    }

    return total + ((cluster.items || []).length || 0);
  }, 0);
  var badge = document.getElementById("mapListingCountV825");
  var value = document.getElementById("mapListingCountValueV825");

  if (!badge || !value) return count;

  if (!jsListingsCompleteBaseV1 && jsListingsLoadStateV65.phase !== "idle" && jsListingsLoadStateV65.phase !== "ready") {
    var loadingLabelV65 = jsListingsLoadStateV65.phase === "loading" ? "불러오는 중" : "확인 필요";
    value.textContent = loadingLabelV65;
    badge.dataset.pending = "true";
    badge.removeAttribute("data-listing-count");
    badge.setAttribute("aria-label", "매물 " + loadingLabelV65 + " · 아직 0건으로 확정하지 않았습니다.");
    badge.title = "매물 조회가 끝나지 않았습니다.";
    return count;
  }

  var formattedCount = count.toLocaleString("ko-KR");
  var todayState = Number(window.newListingDays || 0) === 1 && window.JSTodayListingsV1 &&
    typeof window.JSTodayListingsV1.state === "function" ? window.JSTodayListingsV1.state() : null;
  var unconfirmed = !!(todayState && (todayState.phase === "loading" || todayState.phase === "error"));
  badge.dataset.pending = unconfirmed ? "true" : "false";
  if (!count && unconfirmed) {
    var pendingLabel = todayState.phase === "loading" ? "확인 중" : "미확인";
    value.textContent = pendingLabel;
    badge.dataset.listingCount = "0";
    badge.setAttribute("aria-label", "오늘 신규 매물 " + pendingLabel + " · 아직 0건으로 확정하지 않았습니다.");
    badge.title = "오늘 신규광고 확인이 끝나지 않았습니다. 확인된 목록부터 표시합니다.";
    return count;
  }
  value.textContent = formattedCount + "개";
  badge.dataset.listingCount = String(count);
  badge.setAttribute("aria-label", "현재 검색·지도 범위 매물 " + formattedCount + "개");
  badge.title = "현재 검색·지도 범위 기준입니다. 동·구 클러스터 숫자는 해당 지역 전체를 나타냅니다.";
  return count;
}

window.updateMapListingCountV825 = updateMapListingCountV825;


function clearMap() {
  overlays.forEach(function(o) { o.setMap(null); });
  overlays = [];
  updateMapListingCountV825([]);
  document.getElementById("list").innerHTML = "";
}


function clearMapOverlaysOnlyV639() {
  overlays.forEach(function(o) { o.setMap(null); });
  overlays = [];
}


function getVisibleAddressGroupsV639(items) {
  var groups = groupByAddress(items || []);
  if (!map || !map.getProjection) return groups;

  var projection = getMapDisplayProjectionV1();
  var mapElement = document.getElementById("map");
  if (!projection || !mapElement) return groups;

  var margin = 120;
  var width = mapElement.clientWidth;
  var height = mapElement.clientHeight;

  return groups.filter(function(group) {
    if (!group || !group.latlng) return false;
    var point = projection.containerPointFromCoords(group.latlng);
    return point &&
      point.x >= -margin && point.x <= width + margin &&
      point.y >= -margin && point.y <= height + margin;
  });
}


/* =========================================================
   v6.5.7 클러스터 UI — 수량별 3단계 크기 클래스
   ========================================================= */
function getPremiumClusterSizeClassV635(count) {
  var value = Number(count) || 0;
  if (value >= 500) return " cluster-size-xxl";
  if (value >= 120) return " cluster-size-xl";
  if (value >= 30) return " cluster-size-lg";
  if (value >= 8) return " cluster-size-md";
  return " cluster-size-sm";
}

function clusterHoldPresentationV333(items) {
  if (items.some(listingHoldNotePresentV333)) return "other";
  var reason = listingHoldReasonV327(items[0]);
  return reason && reason !== "other" && items.every(function(item) {
    return listingHoldReasonV327(item) === reason;
  }) ? reason : "";
}

function holdClusterIconV333(reason) {
  var paths = {
    phone: '<path d="M7.1 3H5a2 2 0 0 0-2 2v.5C3 14.06 9.94 21 18.5 21h.5a2 2 0 0 0 2-2v-2.1a1.5 1.5 0 0 0-.99-1.41l-3.2-1.15a1.5 1.5 0 0 0-1.57.35L14 15.93A13.37 13.37 0 0 1 8.07 10l1.24-1.24a1.5 1.5 0 0 0 .35-1.57L8.51 3.99A1.5 1.5 0 0 0 7.1 3Z"/>',
    residential: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-7h6v7"/>',
    other: '<path d="M6 3h13a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M3 7h4m-4 5h4m-4 5h4m3-9h7m-7 4h7m-7 4h5"/>'
  };
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + paths[reason] + '</svg>';
}

function openClusterHoldNotesV333(event, encodedKey) {
  if (multiClusterMode) return openCluster(encodedKey);
  event.stopPropagation();
  var overlay = openCluster(encodedKey);
  if (!overlay) return;
  // Selection redraws the marker button. Return focus to its updated element.
  var anchor = overlay.__clusterMarkerV321?.firstElementChild || event.currentTarget;
  window.JSLeaseCardActionsV283?.openHoldNotes(anchor, overlay.__cluster.items);
}

function buildClusterOverlayContentV655(cluster, classNames) {
  var count = ((cluster && cluster.items) || []).length;
  var classes = "circle-marker" + getPremiumClusterSizeClassV635(count) + (classNames || "");
  var yieldViewV185 = typeof getSaleYieldClusterAppearanceV185 === "function" ? getSaleYieldClusterAppearanceV185(cluster) : null;
  if (yieldViewV185) classes += yieldViewV185.className;
  var yieldAttributesV185 = yieldViewV185 ? ' data-sale-yield-band-v185="' + yieldViewV185.band + '" title="' + yieldViewV185.title + '"' : "";

  if (cluster && cluster.regionMode) {
    var adminSelected = isAdministrativeClusterSelectedV1(cluster);
    classes += " admin-region-cluster-v655 admin-region-" + cluster.regionMode + "-v690";
    if (adminSelected) classes += " admin-region-selected-v1";
    return '<button type="button" class="' + classes + '"' + yieldAttributesV185 +
      ' onclick="openAdministrativeClusterV655(\'' + encodeURIComponent(cluster.key) + '\')"' +
      ' aria-pressed="' + (adminSelected ? "true" : "false") + '"' +
      ' aria-label="' + cluster.regionLabel + ' 매물 ' + count + '개 목록 보기' + (yieldViewV185 ? ' · ' + yieldViewV185.title : '') + '">' +
      '<strong>' + cluster.regionLabel + '</strong><span>매물 <b>' + count.toLocaleString("ko-KR") + '</b></span></button>';
  }

  if (cluster && cluster.worldGrid) classes += " world-grid-cluster-v690";
  var densityStyle = typeof window !== "undefined" && window.JSMapClusterVisualV1 ? window.JSMapClusterVisualV1.style(cluster) : "";
  var holdReason = clusterHoldPresentationV333(cluster.items);
  var key = encodeURIComponent(cluster.key).replace(/'/g, "%27");
  if (holdReason) {
    var label = {phone:"전화번호 확인필요",residential:"주거용 보류",other:"보류 사유 메모"}[holdReason];
    var isMemo = holdReason === "other";
    var handler = isMemo ? "openClusterHoldNotesV333(event," : "openCluster(";
    var ariaLabel = isMemo ? label : label + ' · 매물 ' + count + '개';
    return '<button type="button" class="' + classes + ' cluster-hold-v333" data-hold-icon="' + holdReason + '"' +
      densityStyle + ' aria-label="' + ariaLabel + '" title="' + label + '"' +
      ' onclick="' + handler + '\'' + key + '\')">' + holdClusterIconV333(holdReason) +
      (!isMemo && count > 1 ? '<span class="cluster-hold-count-v333" aria-hidden="true">' + count + '</span>' : '') + '</button>';
  }
  return '<div class="' + classes + '"' + densityStyle + yieldAttributesV185 +
    ' onclick="openCluster(\'' + key + '\')">' + count + '</div>';
}

// Display-only, using the exact same advertised gross-rent calculation as cards.
// Unknowns never become zero; multiple visible listings use the median, not the
// best advertised return or an invalid sum of independently advertised prices.
function getSaleYieldClusterAppearanceV185(cluster) {
  if (cluster && cluster.regionMode) return null;
  var ui = window.JSListingTradeV1;
  if (!ui || ui.getMode() !== "building_sale") return null;
  var values = [], eligible = 0;
  ((cluster && cluster.items) || []).forEach(function(item) {
    if (!item || !ui.isBuildingSale(item) || (typeof isDone === "function" && isDone(item))) return;
    eligible += 1;
    var rate = ui.saleYield(item);
    if (typeof rate === "number" && Number.isFinite(rate) && rate >= 0) values.push(rate);
  });
  if (!eligible) return null;
  var median = null;
  if (values.length) {
    values.sort(function(a,b) { return a-b; });
    var middle = Math.floor(values.length / 2);
    median = values.length % 2 ? values[middle] : (values[middle-1] + values[middle]) / 2;
    median = Math.round((median + Number.EPSILON) * 100) / 100;
  }
  var band = median == null ? "unknown" : median >= 10 ? "gold" : median >= 7 ? "high" : median >= 5 ? "upper" : median >= 3 ? "middle" : "low";
  var title = "단순 연 수익률 " + (median == null ? "미산정" : (eligible > 1 ? "중앙값 " : "") + median.toLocaleString("ko-KR", {maximumFractionDigits:2}) + "%");
  title += " · 산정 " + values.length + "/" + eligible + "개 · 보증금 차감 기준, 대출이자·세금·공실·운영비 미반영";
  return {band:band, median:median, known:values.length, total:eligible, title:title,
    className:" sale-yield-cluster-v185 sale-yield-" + band + "-v185"};
}

function ensureSaleYieldLegendV185() {
  if (!window.JSListingTradeV1 || window.JSListingTradeV1.getMode() !== "building_sale") return;
  var host = document.getElementById("map");
  if (!host || document.getElementById("saleYieldLegendV185")) return;
  var legend = document.createElement("aside");
  legend.id = "saleYieldLegendV185";
  legend.setAttribute("aria-label", "건물매매 단순 연 수익률 색상 안내");
  legend.innerHTML = '<strong>연 수익률</strong><ol>' +
    '<li class="sale-yield-gold-v185"><i></i><span>10% 이상</span></li>' +
    '<li class="sale-yield-high-v185"><i></i><span aria-label="7% 이상 10% 미만">7~10%</span></li>' +
    '<li class="sale-yield-upper-v185"><i></i><span aria-label="5% 이상 7% 미만">5~7%</span></li>' +
    '<li class="sale-yield-middle-v185"><i></i><span aria-label="3% 이상 5% 미만">3~5%</span></li>' +
    '<li class="sale-yield-low-v185"><i></i><span>3% 미만</span></li>' +
    '<li class="sale-yield-unknown-v185"><i></i><span>미산정</span></li></ol>' +
    '<small>단순 수익률<br>여러 건은 중앙값</small>';
  host.appendChild(legend);
}

function getFieldVisitClusterClassV684(cluster, allDone) {
  if (allDone) return "";
  var items = (cluster && cluster.items) || [], activeCount = 0, allConfirmed = true;
  var hasHeld = false;
  // Match the existing list badge: pending markers take priority, followed
  // by explicit confirmation or its legacy Gongsil confirmation condition.
  for (var index = 0; index < items.length; index++) {
    var item = items[index];
    if (typeof isDone === "function" && isDone(item)) continue;
    // Held listings remain in the total but do not require another field visit.
    if (item.state === "보류") {
      hasHeld = true;
      continue;
    }
    activeCount += 1;
    if (typeof isFieldVisitItem === "function" && isFieldVisitItem(item)) return " source-gongsil";
    if (!((typeof isConfirmedVisitItem === "function" && isConfirmedVisitItem(item)) ||
      (typeof isGongsilBoxItem === "function" && isGongsilBoxItem(item)))) allConfirmed = false;
  }
  if (!activeCount && hasHeld) return " verification-held-v160";
  return activeCount > 0 && allConfirmed ? " visit-confirmed-v89" : "";
}

function createClusterOverlayPlaneV322(map, center, zIndex) {
  var host = document.createElement("div");
  host.style.cssText = "position:relative;width:0;height:0;pointer-events:none";
  var anchor = new kakao.maps.CustomOverlay({position: center, content: host, xAnchor: 0.5, yAnchor: 0.5, zIndex: zIndex});
  anchor.setMap(map);
  return {host: host, anchor: anchor};
}

function prepareClusterOverlayLayerV322(hasClusters) {
  var layer = drawMapClustersOnlyV639.layerV322;
  if (layer && layer.map !== map) {
    layer.normal.anchor.setMap(null);
    if (layer.memo) layer.memo.anchor.setMap(null);
    if (layer.selected) layer.selected.anchor.setMap(null);
    drawMapClustersOnlyV639.layerV322 = layer = null;
  }
  if (!hasClusters) return null;

  var center = map.getCenter();
  var centerKey = center.getLat() + ":" + center.getLng();
  if (!layer) {
    layer = {map: map, centerKey: centerKey, normal: createClusterOverlayPlaneV322(map, center, 0)};
    drawMapClustersOnlyV639.layerV322 = layer;
  } else if (layer.centerKey !== centerKey) {
    layer.normal.anchor.setPosition(center);
    if (layer.memo) layer.memo.anchor.setPosition(center);
    if (layer.selected) layer.selected.anchor.setPosition(center);
    layer.centerKey = centerKey;
  }
  layer.center = center;
  layer.projection = map.getProjection();
  layer.origin = layer.projection.containerPointFromCoords(center);
  return layer;
}

function createClusterOverlayV322(layer, markup) {
  // The SDK moves the shared anchor with the map. Position its markers using
  // the same projection without remeasuring the SDK for each DOM element.
  var marker = document.createElement("div");
  marker.style.cssText = "position:absolute;left:0;top:0;width:max-content;pointer-events:auto";
  marker.innerHTML = markup;
  return {
    __clusterMarkerV321: marker,
    getMap: function() { return marker.parentNode ? layer.map : null; },
    setMap: function(nextMap) {
      if (nextMap === layer.map) layer.normal.host.appendChild(marker);
      else marker.remove();
    },
    setPosition: function(position) {
      var point = layer.projection.containerPointFromCoords(position);
      var transform = "translate(" + (point.x - layer.origin.x) + "px," + (point.y - layer.origin.y) + "px) translate(-50%,-50%)";
      if (marker.style.transform !== transform) marker.style.transform = transform;
    },
    setZIndex: function(zIndex) {
      var plane = zIndex === 22 ? "memo" : zIndex > 0 ? "selected" : "normal";
      if (!layer[plane]) layer[plane] = createClusterOverlayPlaneV322(layer.map, layer.center, zIndex);
      var target = layer[plane].host;
      if (marker.parentNode === target) return;
      var focused = marker.contains(document.activeElement) ? document.activeElement : null;
      target.appendChild(marker);
      focused?.focus({preventScroll: true});
    }
  };
}

function updateClusterOverlayContentV308(overlay, markup) {
  if (overlay.__clusterContentV1 === markup) return;
  if (overlay.__clusterMarkerV321) overlay.__clusterMarkerV321.innerHTML = markup;
  else overlay.setContent(markup);
  overlay.__clusterContentV1 = markup;
}

function setClusterOverlayZIndexV321(overlay, zIndex, markup = overlay.__clusterContentV1) {
  // Hold notes stay clickable above office/field pins (21/20), below selected clusters (1000).
  if (!zIndex && markup?.includes(' data-hold-icon="other"')) zIndex = 22;
  if (overlay.__clusterZIndexV321 === zIndex || typeof overlay.setZIndex !== "function") return;
  overlay.setZIndex(zIndex);
  overlay.__clusterZIndexV321 = zIndex;
}

function drawMapClustersOnlyV639(items) {
  if (typeof ensureSaleYieldLegendV185 === "function") ensureSaleYieldLegendV185();
  var selectionSnapshotV638 = jsPinnedClusterSelectionV6515
    ? jsPinnedClusterSelectionV6515.snapshot
    : captureClusterSelectionSnapshotV638();
  isRendering = true;

  var clusterSourceItems = getStableClusterSourceItemsV690(items);
  var addressGroups = shouldUseWorldGridClustersV690()
    ? groupByAddress(clusterSourceItems)
    : getVisibleAddressGroupsV639(items);
  var clusters = createClustersForCurrentZoomV655(addressGroups);
  var clusterLayer = prepareClusterOverlayLayerV322(clusters.length > 0);

  // Reserve matching keys first, then let new clusters use spare DOM markers
  // from the same map. Native SDK overlays are shared by each marker layer.
  var previousOverlays = overlays;
  var hadSelectedMarkerV308 = previousOverlays.some(function(overlay) { return overlay.__clusterSelectedV308; });
  var nextKeys = new Set(clusters.map(function(cluster) { return cluster.key; }));
  var reusable = new Map();
  var recyclable = [];
  previousOverlays.forEach(function(overlay) {
    if (!overlay.__cluster || overlay.__renderMapV1 !== map) return;
    if (typeof overlay.getMap === "function" && overlay.getMap() !== map) return;
    if (nextKeys.has(overlay.__cluster.key)) reusable.set(overlay.__cluster.key, overlay);
    else if (overlay.__clusterMarkerV321) recyclable.push(overlay);
  });
  var retained = new Set();
  overlays = [];

  clusters.forEach(function(cluster) {
    var count = cluster.items.length;
    var allDone = cluster.items.length > 0 && cluster.items.every(function(item) {
      return isDone(item);
    });

    var selectedClass = (typeof isClusterSelected === "function" && isClusterSelected(cluster.key)) ? " selected" : "";
    var doneClass = allDone ? " done" : "";
    var gongsilClass = getFieldVisitClusterClassV684(cluster, allDone);

    /*
     * 출처와 무관하게 미확인은 노랑, 활성 매물 모두 확인된 묶음은 연파랑.
     * 모든 매물이 거래완료일 때는 done 클래스의 회색을 유지합니다.
     */
    var overlayContent = buildClusterOverlayContentV655(
      cluster,
      gongsilClass + doneClass + selectedClass
    );

    var position = cluster.displayLatlng || cluster.latlng;
    var overlay = reusable.get(cluster.key) || recyclable.pop();
    if (overlay) {
      retained.add(overlay);
      reusable.delete(cluster.key);
      updateClusterOverlayContentV308(overlay, overlayContent);
    } else {
      overlay = createClusterOverlayV322(clusterLayer, overlayContent);
      overlay.setMap(map);
    }
    overlay.setPosition(position);

    overlay.__cluster = cluster;
    overlay.__renderMapV1 = map;
    overlay.__clusterContentV1 = overlayContent;
    overlay.__clusterSelectedV308 = !!selectedClass;
    overlay.__adminRegionContentV1 = cluster.regionMode ? overlayContent : null;
    var elevated = cluster.regionMode ? isAdministrativeClusterSelectedV1(cluster) : !!selectedClass;
    setClusterOverlayZIndexV321(overlay, elevated ? 1000 : 0);
    overlays.push(overlay);
  });

  previousOverlays.forEach(function(overlay) {
    if (!retained.has(overlay)) overlay.setMap(null);
  });

  updateMapListingCountV825(items);

  restoreClusterSelectionSnapshotV638(selectionSnapshotV638);
  isRendering = false;

  if (typeof redrawSelectedMarkers === "function" && (window.JSListingTradeV1?.getMode?.() !== "lease" ||
      hadSelectedMarkerV308 || window.selectedGroupKey || window.selectedGroupKeys?.length || jsAdministrativeListSelectionV6570)) {
    redrawSelectedMarkers();
  }
  if (window.JSQueryThumbsV159 && window.JSQueryListingsV152?.warmClustersV159) {
    var mediaViewportV159=getMapViewportKeyV638(),mediaCenterV159=map.getCenter();
    var mediaClustersV159=overlays.map(function(overlay){return overlay.__cluster;}).filter(function(cluster){return cluster?.latlng;}).sort(function(first,second){
      function distance(cluster){return Math.pow(cluster.latlng.getLat()-mediaCenterV159.getLat(),2)+Math.pow(cluster.latlng.getLng()-mediaCenterV159.getLng(),2);}
      return distance(first)-distance(second);
    }).slice(0,6);
    if (drawMapClustersOnlyV639.mediaTimerV159) clearTimeout(drawMapClustersOnlyV639.mediaTimerV159);
    drawMapClustersOnlyV639.mediaTimerV159=setTimeout(function(){if(getMapViewportKeyV638()===mediaViewportV159)window.JSQueryListingsV152.warmClustersV159(mediaClustersV159);},0);
  }
  window.JSBuildingRegistryV164?.syncMapControls();
}

window.mapRoadviewSelectionActive = false;

function setMapRoadviewSelection(active) {
  window.mapRoadviewSelectionActive = !!active;
  var button = document.getElementById("mapRoadviewSelectBtn");
  var mapElement = document.getElementById("map");
  if (button) {
    button.classList.toggle("active", window.mapRoadviewSelectionActive);
    button.setAttribute("aria-pressed", window.mapRoadviewSelectionActive ? "true" : "false");
    button.title = window.mapRoadviewSelectionActive
      ? "지도에서 위치를 누르세요 (다시 누르면 취소)"
      : "지도에서 로드뷰 선택";
  }
  if (mapElement) mapElement.classList.toggle("roadview-pick-mode", window.mapRoadviewSelectionActive);

  if (map && kakao && kakao.maps && kakao.maps.MapTypeId) {
    if (window.mapRoadviewSelectionActive) {
      map.addOverlayMapTypeId(kakao.maps.MapTypeId.ROADVIEW);
    } else {
      map.removeOverlayMapTypeId(kakao.maps.MapTypeId.ROADVIEW);
    }
  }
}

function toggleMapRoadviewSelection() {
  setMapRoadviewSelection(!window.mapRoadviewSelectionActive);
}


function drawItems(items) {
  window.JSHeldListingSearchV299?.refresh();
  jsLastRenderedItemsV639 = (items || []).slice();
  restrictFavoriteMapPinnedSelectionV1(jsLastRenderedItemsV639);
  drawMapClustersOnlyV639(jsLastRenderedItemsV639);
  var pinnedItems = getPinnedClusterItemsV6515();
  showList(pinnedItems.length
    ? pinnedItems
    : getAdministrativeListItemsV6570(jsLastRenderedItemsV639));
  if (jsLastRenderedItemsV639.length && window.JSLocalMetricsV1) window.JSLocalMetricsV1.markFirstData();
}


function openCluster(encodedKey) {
  var clusterClickStartedV158 = window.performance?.now?.() || 0;
  var key = decodeURIComponent(encodedKey);

  var overlay = overlays.find(function(o) {
    return o.__cluster && o.__cluster.key === key;
  });

  if (!overlay) return;

  jsMapUserNavigationIntentUntilV6525 = 0;
  closeOpenListingDetailsForMapSelectionV6525();

  if (typeof clearLinkedListingSelectionV845 === "function") {
    clearLinkedListingSelectionV845();
  } else {
    selectedItemKey = null;
    selectedListCardIdV845 = null;
  }

  /*
   * 다중선택 OFF: 기존처럼 한 클러스터만 표시
   */
  if (!multiClusterMode) {
    selectedGroupKey = key;
    selectedGroupKeys = [];

    var singleItems = overlay.__cluster.items;
    showList(singleItems, {startAtTop:true,startedAt:clusterClickStartedV158});
    document.getElementById("status").innerHTML =
      "선택 매물 " + singleItems.length + "개";
  } else {
    /*
     * 다중선택 ON: 같은 클러스터를 다시 누르면 해제,
     * 다른 클러스터를 누르면 누적합니다.
     */
    selectedGroupKey = null;

    if (selectedGroupKeys.includes(key)) {
      selectedGroupKeys = selectedGroupKeys.filter(function(groupKey) {
        return groupKey !== key;
      });
    } else {
      selectedGroupKeys.push(key);
    }

    var combinedItems = selectedClusterItemsV166();

    if (combinedItems.length) {
      showList(combinedItems);
    } else {
      clearPinnedClusterSelectionV6515(false);
      applyFilter();
    }

    document.getElementById("status").innerHTML =
      "선택 클러스터 " + selectedGroupKeys.length +
      "개 · 매물 " + combinedItems.length + "개";

    if (typeof updateMultiClusterStatus === "function") {
      updateMultiClusterStatus();
    }
  }

  if (window.innerWidth <= 768) {
    document.getElementById("sidebar").classList.add("open");
  }

  pinCurrentClusterSelectionV6515();
  redrawSelectedMarkers();
  if (window.JSMapListPanelV1) window.JSMapListPanelV1.open(overlay.__cluster);
  window.JSBuildingRegistryV164?.syncMapControls();
  return overlay;
}


function openAdministrativeClusterV655(encodedKey) {
  var administrativeClickStartedV157 = window.performance?.now?.() || 0;
  var key = decodeURIComponent(encodedKey);
  var overlay = overlays.find(function(currentOverlay) {
    return currentOverlay.__cluster && currentOverlay.__cluster.key === key;
  });
  if (!overlay || !overlay.__cluster || !map) return;

  var cluster = overlay.__cluster;
  var previous = jsAdministrativeListSelectionV6570
    ? overlays.find(function(entry) { return isAdministrativeClusterSelectedV1(entry.__cluster); }) : null;
  jsMapUserNavigationIntentUntilV6525 = 0;
  closeOpenListingDetailsForMapSelectionV6525();
  clearPinnedClusterSelectionV6515(true);
  setAdministrativeListSelectionV6570(cluster);
  redrawSelectedMarkers(previous && previous !== overlay ? [previous, overlay] : previous ? [overlay] : overlays);
  var selectedAdministrativeItemsV157 = getAdministrativeListItemsV6570(cluster.items || []);
  showList(selectedAdministrativeItemsV157, {startAtTop:true,startedAt:administrativeClickStartedV157});
  if (window.JSMapListPanelV1) window.JSMapListPanelV1.open(cluster);
  var statusElement = document.getElementById("status");
  if (statusElement) {
    statusElement.innerHTML = getAdministrativeListStatusV6570(selectedAdministrativeItemsV157);
  }
}


function redrawSelectedMarkers(targets) {
  (Array.isArray(targets) ? targets : overlays).forEach(function(o) {
    if (!o.__cluster) return;

    var cluster = o.__cluster;
    var count = cluster.items.length;
    var allDone = cluster.items.length > 0 && cluster.items.every(function(item) {
      return isDone(item);
    });

    var selectedClass = (typeof isClusterSelected === "function" && isClusterSelected(cluster.key)) ? " selected" : "";
    o.__clusterSelectedV308 = !!selectedClass;
    var doneClass = allDone ? " done" : "";
    var gongsilClass = getFieldVisitClusterClassV684(cluster, allDone);

    /*
     * 선택 상태가 바뀌어 다시 그릴 때도
     * 확인 상태별 노랑/연파랑과 전부 거래완료인 묶음의 회색을 유지합니다.
     */
    var content = buildClusterOverlayContentV655(
      cluster,
      gongsilClass + doneClass + selectedClass
    );

    if (cluster.regionMode) {
      if (o.__adminRegionContentV1 === content) return;
      o.__adminRegionContentV1 = content;
      setClusterOverlayZIndexV321(o, isAdministrativeClusterSelectedV1(cluster) ? 1000 : 0);
    } else {
      setClusterOverlayZIndexV321(o, selectedClass ? 1000 : 0, content);
      if (o.__clusterContentV1 === content) return;
    }
    updateClusterOverlayContentV308(o, content);
  });
}


function selectListingOnMapV844(item) {
  if (!item || !item.key) return;
  var linkedCardIdV845 = typeof getLinkedSelectionCardIdV845 === "function"
    ? getLinkedSelectionCardIdV845(item)
    : "";
  selectedItemKey = item.key;
  selectedListCardIdV845 = linkedCardIdV845;

  if (!multiClusterMode) {
    var matchedOverlay = overlays.find(function(overlay) {
      return (
        overlay &&
        overlay.__cluster &&
        overlay.__cluster.items.some(function(clusterItem) {
          if (!clusterItem) return false;
          return linkedCardIdV845 && typeof getLinkedSelectionCardIdV845 === "function"
            ? getLinkedSelectionCardIdV845(clusterItem) === linkedCardIdV845
            : clusterItem.key === item.key;
        })
      );
    });

    selectedGroupKey =
      matchedOverlay && matchedOverlay.__cluster
        ? matchedOverlay.__cluster.key
        : null;

    if (typeof redrawSelectedMarkers === "function") {
      redrawSelectedMarkers();
    }
  }

  document.querySelectorAll("#list .item").forEach(function(card) {
    card.classList.toggle(
      "selected",
      card.getAttribute("data-list-card-id-v681") === linkedCardIdV845
    );
  });
}


window.selectListingOnMapV844 = selectListingOnMapV844;
