(function mobileAppV1(global) {
  "use strict";

  var MOBILE_QUERY = "(max-width: 768px)";
  var root = document.documentElement;
  var chrome = null;
  var active = false;
  var view = "map";
  var sidebarObserver = null;
  var layerObserver = null;
  var historyLayers = [];
  var historySerial = 0;
  var historySyncQueued = false;
  var closingFromBackToken = "";
  var ignoreNextPop = false;
  var pendingViewAfterPop = null;
  var mobileSearchTimer = null;
  var layoutTransition = false;

  function isMobileLayout() {
    var device = global.JSPhoneDeviceV1;
    return !!(device && (typeof device.isMobileLayout === "function" ? device.isMobileLayout() : device.isPhone()));
  }

  function isHandheld() {
    var device = global.JSPhoneDeviceV1;
    return !!(device && (typeof device.isHandheld === "function" ? device.isHandheld() : device.isPhone()));
  }

  var MOBILE_LAYER_SELECTORS = [
    "#jsMobileMoreLayerV1.open",
    "#unifiedGalleryV8.open",
    "#unifiedFavoriteModalV7.open",
    "#phoneFavoriteFolderScreenV2:not([hidden])",
    "#tellModalV8.open",
    "#listContactModalV654.open",
    "#propertyEditModalV630.open",
    "#buildingRegisterModalV640.open",
    "#reviewDecisionModal.open",
    "#aiVisitCompleteModal.open",
    "#aiVisitConfirmModal.open",
    "#aiVisitLauncherModal.open",
    "#v6DetailSheetPortal.open",
    "#roadviewModal.open",
    "#quickAddModal",
    "#itemListPickerModal.open",
    "#listManagerModal.open",
    "#operationsCenter.open",
    "#detailFilter.open",
    "#unifiedDetailDrawerV8.open",
    "dialog[open]"
  ];

  function backNavigationEnabledV134() {
    return active || isHandheld();
  }

  function layerFormValuesV134(element) {
    return JSON.stringify(Array.prototype.map.call(element.querySelectorAll("input,textarea,select"), function(field) {
      return [field.id, field.name, field.type, field.value, field.checked];
    }));
  }

  function makeHistoryLayerV134(element, token, previous) {
    return {element: element, token: token, edited: !!(previous && previous.edited),
      initialValues: previous ? previous.initialValues : layerFormValuesV134(element)};
  }

  function markLayerEditedV134(event) {
    historyLayers.forEach(function(entry) {
      if (entry.element.contains(event.target)) entry.edited = true;
    });
  }

  function restoreLayerHistoryV134(entry) {
    closingFromBackToken = "";
    global.history.pushState(Object.assign({}, global.history.state || {}, {
      jsmMobileLayerToken: entry.token
    }), "", global.location.href);
  }

  function icon(name) {
    var paths = {
      search: '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path>',
      plus: '<path d="M12 5v14M5 12h14"></path>',
      map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z"></path><path d="M9 3v15M15 6v15"></path>',
      list: '<path d="M8 6h13M8 12h13M8 18h13"></path><path d="M3 6h.01M3 12h.01M3 18h.01"></path>',
      route: '<circle cx="6" cy="19" r="2"></circle><circle cx="18" cy="5" r="2"></circle><path d="M8 19h3a3 3 0 0 0 3-3v-2a3 3 0 0 1 3-3h1"></path>',
      users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"></path>',
      more: '<circle cx="5" cy="12" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle>',
      filter: '<path d="M4 6h16M7 12h10M10 18h4"></path>',
      heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"></path>',
      calculator: '<rect x="4" y="2" width="16" height="20" rx="2"></rect><path d="M8 6h8v3H8zM8 13h.5m3.5 0h.5m3.5 0v4M8 17h.5m3.5 0h.5"></path>',
      chart: '<path d="M3 3v18h18"></path><path d="m7 16 4-5 4 3 5-7"></path>',
      close: '<path d="M18 6 6 18M6 6l12 12"></path>'
    };
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || "") + '</svg>';
  }

  function buildChrome() {
    if (chrome) return chrome;
    chrome = document.createElement("div");
    chrome.id = "jsMobileAppV1";
    chrome.className = "jsm-app-v1";
    chrome.hidden = true;
    chrome.innerHTML =
      '<header class="jsm-app-header-v1">' +
        '<div class="jsm-title-row-v1">' +
          '<button type="button" class="jsm-brand-v1" onclick="window.location.reload()" aria-label="JS부동산 새로고침"><b>JS</b><span><strong>JS부동산</strong><small>대전 상가 매물지도</small></span></button>' +
          '<button type="button" class="jsm-quick-add-v1" data-mobile-action="quick-add">' + icon("plus") + '<span>빠른등록</span></button>' +
        '</div>' +
        '<form class="jsm-search-v1" id="jsMobileSearchFormV1">' +
          '<select id="jsMobileTradeModeV1" aria-label="매물 시장"><option value="lease">상가임대</option><option value="building_sale">건물매매</option><option value="land_sale">토지매매</option></select>' +
          '<input id="jsMobileKeywordV1" type="search" aria-label="지역, 건물 또는 호실 검색" autocomplete="off" placeholder="지역 · 건물 · 호실 검색">' +
          '<a class="customer-shortcut-v287" href="https://js-customer-call-notes.cubiccake256.chatgpt.site/" target="_blank" rel="noopener noreferrer" aria-label="고객관리 (새 탭)" title="고객관리 (새 탭)">고객관리</a>' +
        '</form>' +
      '</header>' +
      '<nav class="jsm-bottom-nav-v1" aria-label="모바일 주 메뉴">' +
        navButton("map", "지도", "map") +
        navButton("list", "매물", "list") +
        navButton("favorites", "찜", "heart") +
        navButton("visit", "임장", "route") +
        navButton("more", "더보기", "more") +
      '</nav>' +
      '<button type="button" id="jsMobileSaveStatusV1" class="jsm-save-status-v1" data-mobile-action="save-status" aria-live="polite" hidden></button>' +
      '<div class="jsm-sheet-layer-v1" id="jsMobileMoreLayerV1" hidden>' +
        '<button type="button" class="jsm-sheet-dim-v1" data-mobile-action="close-more" aria-label="더보기 닫기"></button>' +
        '<section class="jsm-more-sheet-v1" role="dialog" aria-modal="true" aria-label="더보기 메뉴">' +
          '<div class="jsm-sheet-handle-v1"></div>' +
          '<header><div><strong>더보기</strong><small>자주 쓰는 관리 기능</small></div><button type="button" data-mobile-action="close-more" aria-label="닫기">' + icon("close") + '</button></header>' +
          '<div class="jsm-more-grid-v1">' +
            moreButton("favorites", "찜목록", "저장한 매물", "heart") +
            moreButton("dashboard", "운영현황", "수집·검증 현황", "chart") +
            moreButton("filter", "상세 조건", "금액·평수·층", "filter") +
            moreButton("site-notes", "현장 메모 핀", "지도에 표시·숨기기", "map") +
            moreButton("build-capacity", "신축 규모 계산", "건축면적·연면적·층수", "calculator") +
            moreButton("reset", "검색 초기화", "전체 매물 보기", "map") +
          '</div>' +
        '</section>' +
      '</div>';
    document.body.appendChild(chrome);
    bindChrome();
    return chrome;
  }

  function navButton(target, label, iconName) {
    return '<button type="button" data-mobile-view="' + target + '" aria-label="' + label + '">' +
      icon(iconName) + '<span>' + label + '</span></button>';
  }

  function moreButton(action, title, description, iconName) {
    return '<button type="button" data-mobile-action="' + action + '">' + icon(iconName) +
      '<span><strong>' + title + '</strong><small>' + description + '</small></span></button>';
  }

  function bindChrome() {
    chrome.addEventListener("click", function(event) {
      var viewButton = event.target.closest("[data-mobile-view]");
      if (viewButton) {
        event.preventDefault();
        setView(viewButton.getAttribute("data-mobile-view"));
        return;
      }
      var actionButton = event.target.closest("[data-mobile-action]");
      if (!actionButton) return;
      event.preventDefault();
      runAction(actionButton.getAttribute("data-mobile-action"));
    });

    var form = chrome.querySelector("#jsMobileSearchFormV1");
    chrome.querySelector("#jsMobileTradeModeV1").addEventListener("change", function(event) {
      if (global.JSListingTradeV1) global.JSListingTradeV1.onSelectorChange(event.target);
      syncTradeMode();
    });
    chrome.querySelector("#jsMobileMoreLayerV1").addEventListener("keydown", function(event) {
      if (global.JSDialogFocusV1) global.JSDialogFocusV1.handleKeydown(event.currentTarget, event, closeMore);
    });
    form.addEventListener("submit", function(event) {
      event.preventDefault();
      global.clearTimeout(mobileSearchTimer);
      applyMobileKeywordSearch({openList: true});
    });

    var mobileInput = chrome.querySelector("#jsMobileKeywordV1");
    mobileInput.addEventListener("input", queueMobileKeywordSearch);
    mobileInput.addEventListener("search", function() {
      global.clearTimeout(mobileSearchTimer);
      applyMobileKeywordSearch();
    });
  }

  function applyMobileKeywordSearch(options) {
    options = options || {};
    global.clearTimeout(mobileSearchTimer);
    mobileSearchTimer = null;
    if (!active || !chrome) return;
    var source = document.getElementById("keyword");
    var input = chrome.querySelector("#jsMobileKeywordV1");
    if (!source || !input) return;
    source.value = input.value || "";
    global.jsMobileGlobalKeywordV1 = !!source.value.trim();
    source.dispatchEvent(new Event("input", {bubbles: true}));
    if (typeof global.applyFilter === "function") global.applyFilter();
    if (options.openList) setView("list");
  }

  function queueMobileKeywordSearch() {
    global.clearTimeout(mobileSearchTimer);
    mobileSearchTimer = global.setTimeout(function() {
      applyMobileKeywordSearch();
    }, 180);
  }

  function syncSearchValue(force) {
    if (!chrome) return;
    var source = document.getElementById("keyword");
    var input = chrome.querySelector("#jsMobileKeywordV1");
    if (source && input && (force || input !== document.activeElement)) input.value = source.value || "";
  }

  function syncTradeMode() {
    if (!chrome) return;
    global.clearTimeout(mobileSearchTimer);
    mobileSearchTimer = null;
    syncSearchValue(true);
    global.jsMobileGlobalKeywordV1 = !!String((document.getElementById("keyword") || {}).value || "").trim();
    var select = chrome.querySelector("#jsMobileTradeModeV1");
    var source = document.getElementById("listingTradeModeSelectV1");
    var mode = global.JSListingTradeV1 && global.JSListingTradeV1.getMode();
    if (select) select.value = mode || (source && source.value) || "lease";
  }

  function syncSaveStatus(event) {
    if (!chrome) return;
    var badge = chrome.querySelector("#jsMobileSaveStatusV1");
    var status = event && event.detail || (global.JSAsyncMutations && typeof global.JSAsyncMutations.getStatus === "function" && global.JSAsyncMutations.getStatus());
    if (!badge || !status) return;
    badge.hidden = !status.visible;
    badge.dataset.state = status.failed ? "failed" : status.saving ? "working" : "completed";
    badge.textContent = status.failed ? "저장 실패 " + status.failed + "건 · 확인" :
      status.saving ? "저장 중 " + status.saving + "건" : "서버 저장 완료";
    badge.title = status.unsent ? "서버 전송 대기 포함 · 눌러 다시 전송" :
      status.failed ? "상태를 확인하고 실패한 작업에서 다시 시도해 주세요." : "서버 저장 상태 확인";
  }

  function setView(nextView, options) {
    if (!active) return;
    options = options || {};
    // A quick tap can beat the input debounce. Commit the phone query before
    // changing tabs, otherwise syncSearchValue would restore the older query.
    if (!options.fromLayout && isMobileLayout() && chrome) {
      var pendingInput = chrome.querySelector("#jsMobileKeywordV1");
      var appliedInput = document.getElementById("keyword");
      if (pendingInput && appliedInput && pendingInput.value !== appliedInput.value) {
        global.clearTimeout(mobileSearchTimer);
        applyMobileKeywordSearch();
      }
    }
    if (nextView === "favorites") {
      runAction("favorites");
      return;
    }
    if (!options.fromLayout && isMobileLayout() &&
        (nextView === "map" || nextView === "list") &&
        global.JSPhoneFavoritesV2 && global.JSPhoneFavoritesV2.isOpen()) {
      global.closeUnifiedFavoritesV7();
    }
    if (nextView === "visit") {
      if (typeof global.startAiVisitPreview === "function") global.startAiVisitPreview();
      return;
    }
    if (nextView === "more") {
      openMore();
      return;
    }
    if (!options.fromHistory) {
      syncLayerHistory();
      if (ignoreNextPop) {
        pendingViewAfterPop = {view: nextView, options: options};
        return;
      }
    }
    if (nextView === "list" && chrome) {
      var mobileInput = chrome.querySelector("#jsMobileKeywordV1");
      var sourceInput = document.getElementById("keyword");
      if (mobileInput && sourceInput && mobileInput.value !== sourceInput.value) {
        global.clearTimeout(mobileSearchTimer);
        applyMobileKeywordSearch();
      }
    }
    var previousView = view;
    view = nextView === "list" ? "list" : "map";
    if (!options.fromHistory && previousView !== view) {
      if (view === "list") {
        global.history.pushState(Object.assign({}, global.history.state || {}, {
          jsmMobileView: "list"
        }), "", global.location.href);
      } else if (global.history.state && global.history.state.jsmMobileView === "list") {
        ignoreNextPop = true;
        global.history.back();
      }
    }
    root.setAttribute("data-jsm-mobile-view", view);
    var sidebar = document.getElementById("sidebar");
    if (sidebar) sidebar.classList.toggle("open", view === "list");
    chrome.querySelectorAll(".jsm-bottom-nav-v1 [data-mobile-view]").forEach(function(button) {
      var selected = button.getAttribute("data-mobile-view") === view;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-current", selected ? "page" : "false");
    });
    if (!options.fromLayout) closeMore();
    syncSearchValue();
    if (global.JSPhoneAppV2) global.JSPhoneAppV2.sync();
    global.setTimeout(resizeMap, 80);
  }

  function resizeMap() {
    try {
      if (global.map && global.kakao && global.kakao.maps && global.kakao.maps.event) {
        global.kakao.maps.event.trigger(global.map, "resize");
      }
    } catch (ignore) {}
  }

  function runAction(action) {
    if (action === "save-status" && global.JSAsyncMutations) {
      global.JSAsyncMutations.retry();
      global.JSAsyncMutations.refreshStatus();
    }
    if (action === "quick-add" && typeof global.openQuickAddModal === "function") global.openQuickAddModal();
    if (action === "filter") {
      closeMoreForNavigation();
      chrome.querySelector('[data-mobile-view="more"]')?.focus({preventScroll: true});
      var detailButton = document.getElementById("detailBtn");
      if (detailButton) detailButton.click();
    }
    if (action === "build-capacity") {
      closeMoreForNavigation();
      document.getElementById("buildCapacityBtn")?.click();
    }
    if (action === "site-notes") {
      closeMoreForNavigation();
      setView("map");
      document.getElementById("mapSiteNotesV313")?.click();
    }
    if (action === "favorites" && typeof global.openListManager === "function") {
      closeMoreForNavigation();
      global.openListManager("favorite");
    }
    if (action === "dashboard" && typeof global.openOperationsCenter === "function") {
      closeMoreForNavigation();
      global.openOperationsCenter("dashboard");
    }
    if (action === "reset") {
      closeMore();
      global.jsMobileGlobalKeywordV1 = false;
      if (typeof global.resetFilter === "function") global.resetFilter();
      var mobileInput = chrome.querySelector("#jsMobileKeywordV1");
      if (mobileInput) mobileInput.value = "";
      setView("map");
    }
    if (action === "close-more") closeMore();
  }

  function openMore() {
    var layer = chrome && chrome.querySelector("#jsMobileMoreLayerV1");
    if (!layer) return;
    layer.hidden = false;
    document.body.classList.add("jsm-more-open-v1");
    global.requestAnimationFrame(function() { layer.classList.add("open"); });
    if (global.JSDialogFocusV1) global.JSDialogFocusV1.activate(layer, layer.querySelector("header button"));
  }

  function closeMoreForNavigation() {
    var layer = chrome && chrome.querySelector("#jsMobileMoreLayerV1");
    if (!layer || layer.hidden) return;
    var returnFocus = layer.__jsReturnFocusV1 || chrome.querySelector('[data-mobile-view="more"]');
    closeMore({restore: false});
    // The destination dialog records the visible navigation trigger, not the
    // menu item that is about to disappear with the closing More sheet.
    if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus({preventScroll: true});
  }

  function closeMore(options) {
    var layer = chrome && chrome.querySelector("#jsMobileMoreLayerV1");
    if (!layer || layer.hidden) return;
    layer.classList.remove("open");
    document.body.classList.remove("jsm-more-open-v1");
    if (global.JSDialogFocusV1) global.JSDialogFocusV1.deactivate(layer, options);
    global.setTimeout(function() { if (!layer.classList.contains("open")) layer.hidden = true; }, 220);
  }

  function layerIsVisible(element) {
    if (!element || element.hidden || element.getAttribute("aria-hidden") === "true") return false;
    var style = global.getComputedStyle(element);
    // An opening layer already owns Back even before its first fade-in frame.
    return style.display !== "none" && style.visibility !== "hidden";
  }

  function openMobileLayers() {
    var seen = [];
    MOBILE_LAYER_SELECTORS.forEach(function(selector) {
      document.querySelectorAll(selector).forEach(function(element) {
        if (seen.indexOf(element) < 0 && layerIsVisible(element)) seen.push(element);
      });
    });
    return seen.sort(function(a, b) {
      // Native modal dialogs live above every CSS z-index.
      var aDialog = a.matches("dialog[open]"), bDialog = b.matches("dialog[open]");
      if (aDialog !== bDialog) return aDialog ? 1 : -1;
      if (a.contains(b)) return -1;
      if (b.contains(a)) return 1;
      var aZ = parseInt(global.getComputedStyle(a).zIndex, 10) || 0;
      var bZ = parseInt(global.getComputedStyle(b).zIndex, 10) || 0;
      if (aZ !== bZ) return aZ - bZ;
      var position = a.compareDocumentPosition(b);
      return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  function closeMobileLayer(element) {
    if (!element) return;
    if (element.matches("dialog[open]")) {
      // Existing cancel handlers protect an in-flight save/merge.
      if (element.dispatchEvent(new Event("cancel", {cancelable: true}))) element.close();
      return;
    }
    var id = element.id || "";
    if (id === "jsMobileMoreLayerV1") return closeMore();
    if (id === "detailFilter" && typeof global.toggleDetailFilter === "function") return global.toggleDetailFilter();
    if (id === "phoneFavoriteFolderScreenV2" && global.JSPhoneFavoritesV2) return global.JSPhoneFavoritesV2.showIndex();
    if (id === "unifiedFavoriteModalV7" && typeof global.closeUnifiedFavoritesV7 === "function") return global.closeUnifiedFavoritesV7();
    if (id === "unifiedDetailDrawerV8" && global.JSUnifiedListingsV8) return global.JSUnifiedListingsV8.close();
    if (id === "listContactModalV654" && typeof global.closeListContactPopupV654 === "function") return global.closeListContactPopupV654();
    if (id === "propertyEditModalV630" && typeof global.closePropertyEditModalV630 === "function") return global.closePropertyEditModalV630();
    if (id === "buildingRegisterModalV640" && typeof global.closeBuildingRegisterV640 === "function") return global.closeBuildingRegisterV640();
    if (id === "reviewDecisionModal" && typeof global.closeReviewDecisionModal === "function") return global.closeReviewDecisionModal();
    if (id === "aiVisitCompleteModal" && global.JSAiVisitV6) return global.JSAiVisitV6.closeCompleteConfirm();
    if (id === "aiVisitConfirmModal" && global.JSAiVisitV6) return global.JSAiVisitV6.closeConfirm();
    if (id === "aiVisitLauncherModal" && global.JSAiVisitV6) return global.JSAiVisitV6.closeLauncher();
    if (id === "roadviewModal" && typeof global.closeRoadviewModal === "function") return global.closeRoadviewModal();
    if (id === "quickAddModal" && typeof global.closeQuickAddModal === "function") return global.closeQuickAddModal();
    if (id === "itemListPickerModal" && typeof global.closeItemListPicker === "function") return global.closeItemListPicker();
    if (id === "listManagerModal" && typeof global.closeListManager === "function") return global.closeListManager();
    if (id === "operationsCenter" && typeof global.closeOperationsCenter === "function") return global.closeOperationsCenter();
    if (id === "v6DetailSheetPortal" && global.JSV6MobileDetailFix) return global.JSV6MobileDetailFix.close();
    var closeButton = element.querySelector("[aria-label*='닫기'], [data-v6-detail-close], .close");
    if (closeButton) closeButton.click();
  }

  function syncLayerHistory() {
    historySyncQueued = false;
    if (!backNavigationEnabledV134() || layoutTransition || ignoreNextPop) return;
    var openLayers = openMobileLayers();
    var manuallyClosedCount = 0;

    while (historyLayers.length && openLayers.indexOf(historyLayers[historyLayers.length - 1].element) < 0) {
      var closed = historyLayers.pop();
      if (closingFromBackToken === closed.token) {
        closingFromBackToken = "";
        continue;
      }
      manuallyClosedCount += 1;
    }

    if (manuallyClosedCount) {
      ignoreNextPop = true;
      global.history.go(-manuallyClosedCount);
      // History traversal is asynchronous. Recording a replacement layer now
      // would race the pending back navigation (More -> favorites in particular).
      // Reconcile the still-open destination after its popstate has completed.
      return;
    }

    openLayers.forEach(function(element) {
      var alreadyTracked = historyLayers.some(function(entry) { return entry.element === element; });
      if (alreadyTracked) return;
      var token = "jsm-layer-" + (++historySerial);
      historyLayers.push(makeHistoryLayerV134(element, token));
      global.history.pushState(Object.assign({}, global.history.state || {}, {
        jsmMobileLayerToken: token
      }), "", global.location.href);
    });
  }

  function queueLayerHistorySync() {
    if (!backNavigationEnabledV134() || layoutTransition || historySyncQueued) return;
    historySyncQueued = true;
    // Navigation must not wait for a paint: background/low-power browsers can
    // postpone animation frames after the overlay has already opened.
    Promise.resolve().then(syncLayerHistory);
  }

  function watchMobileLayers() {
    if (layerObserver) return;
    var layerRoots = MOBILE_LAYER_SELECTORS.map(function(selector) { return selector.split(/[.:[\]]/)[0]; }).join(",");
    layerObserver = new MutationObserver(function(records) {
      // Card/photo/list updates must not scan every dialog on each frame.
      var changed = records.some(function(record) {
        if (record.target.nodeType === 1 && record.target.matches(layerRoots)) return true;
        return record.type === "childList" && Array.prototype.some.call(
          Array.prototype.slice.call(record.addedNodes).concat(Array.prototype.slice.call(record.removedNodes)),
          function(node) {return node.nodeType === 1 && (node.matches(layerRoots) || node.querySelector(layerRoots));});
      });
      if (changed) queueLayerHistorySync();
    });
    layerObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "hidden", "aria-hidden", "style", "open"]
    });
  }

  function handleMobileBack(event) {
    if (ignoreNextPop) {
      ignoreNextPop = false;
      var pendingView = pendingViewAfterPop;
      pendingViewAfterPop = null;
      if (pendingView) setView(pendingView.view, pendingView.options);
      queueLayerHistorySync();
      return;
    }
    if (!backNavigationEnabledV134() || layoutTransition) return;
    var top = historyLayers[historyLayers.length - 1];
    if (top && layerIsVisible(top.element)) {
      if (top.edited && top.initialValues !== layerFormValuesV134(top.element) &&
          !global.confirm("저장하지 않은 입력 내용이 있습니다. 닫으면 입력 내용이 사라집니다. 닫을까요?")) {
        restoreLayerHistoryV134(top);
        return;
      }
      closingFromBackToken = top.token;
      closeMobileLayer(top.element);
      if (openMobileLayers().indexOf(top.element) >= 0) {
        restoreLayerHistoryV134(top);
        return;
      }
      queueLayerHistorySync();
      return;
    }
    if (active && view === "list") setView("map", {fromHistory: true});
  }

  function handleMobileEscape(event) {
    if (!backNavigationEnabledV134() || event.key !== "Escape" || event.defaultPrevented || event.isComposing || document.querySelector("dialog[open]")) return;
    var layers = openMobileLayers();
    var top = layers[layers.length - 1];
    if (!top) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeMobileLayer(top);
  }

  function watchSidebar() {
    var sidebar = document.getElementById("sidebar");
    if (!sidebar || sidebarObserver) return;
    sidebarObserver = new MutationObserver(function() {
      if (!active || layoutTransition || !sidebar.classList.contains("open") || view === "list") return;
      if (global.JSPhoneFavoritesV2 && global.JSPhoneFavoritesV2.isOpen()) return;
      setView("list");
    });
    sidebarObserver.observe(sidebar, {attributes: true, attributeFilter: ["class"]});
  }

  function activate() {
    if (active) return;
    active = true;
    buildChrome().hidden = false;
    root.classList.add("js-mobile-app-v1");
    syncTradeMode();
    // The desktop filter is authoritative when entering the mobile layout,
    // even if the browser restored focus into the previously hidden input.
    syncSearchValue(true);
    syncSaveStatus();
    watchSidebar();
    watchMobileLayers();
    setView(view, {fromHistory: true, fromLayout: true});
    var more = chrome.querySelector("#jsMobileMoreLayerV1");
    if (more && more.classList.contains("open")) document.body.classList.add("jsm-more-open-v1");
  }

  function deactivate() {
    if (!active) return;
    // Finish an entered query before hiding its editor; rotation is not a reset.
    if (mobileSearchTimer !== null) applyMobileKeywordSearch();
    active = false;
    global.clearTimeout(mobileSearchTimer);
    mobileSearchTimer = null;
    root.classList.remove("js-mobile-app-v1");
    root.removeAttribute("data-jsm-mobile-view");
    document.body.classList.remove("jsm-more-open-v1");
    if (chrome) chrome.hidden = true;
    var sidebar = document.getElementById("sidebar");
    if (sidebar) sidebar.classList.remove("open");
    resizeMap();
  }

  function syncMode() {
    var nextActive = isHandheld() ? isMobileLayout() : global.matchMedia(MOBILE_QUERY).matches;
    if (nextActive === active) return;
    layoutTransition = true;
    if (nextActive) activate();
    else deactivate();
    // Device listeners can replace presentation nodes. Rotation must not be
    // mistaken for manually closing a layer and traverse browser history.
    global.requestAnimationFrame(function() {
      if (backNavigationEnabledV134()) {
        historyLayers = openMobileLayers().map(function(element) {
          var previous = historyLayers.find(function(entry) { return entry.element === element || (element.id && entry.element.id === element.id); });
          var token = previous ? previous.token : "jsm-layer-" + (++historySerial);
          if (!previous) global.history.pushState(Object.assign({}, global.history.state || {}, {jsmMobileLayerToken: token}), "", global.location.href);
          return makeHistoryLayerV134(element, token, previous);
        });
      }
      layoutTransition = false;
    });
  }

  function boot() {
    buildChrome();
    syncMode();
    var media = global.matchMedia(MOBILE_QUERY);
    if (typeof media.addEventListener === "function") media.addEventListener("change", syncMode);
    else if (typeof media.addListener === "function") media.addListener(syncMode);
    document.addEventListener("input", function(event) {
      markLayerEditedV134(event);
      if (active && event.target && event.target.id === "keyword") syncSearchValue();
    });
    document.addEventListener("change", markLayerEditedV134);
    watchMobileLayers();
    global.addEventListener("popstate", handleMobileBack);
    global.addEventListener("keydown", handleMobileEscape, true);
    global.addEventListener("js-listing-trade-mode-change", syncTradeMode);
    global.addEventListener("js-mutation-status", syncSaveStatus);
    global.addEventListener("js-phone-device-change", syncMode);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, {once: true});
  else boot();

  global.JSMobileAppV1 = {setView: setView, syncMode: syncMode, getView: function() { return view; }};
})(window);
