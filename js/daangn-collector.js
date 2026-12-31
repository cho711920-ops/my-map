(function () {
  "use strict";

  var VERSION = "1.5.13";
  var PANEL_ID = "js-daangn-collector-panel";
  var STYLE_ID = "js-daangn-collector-style";
  var COLLECTOR_API_URL = "https://js-map.com/api/collector";
  var COLLECTOR_KEY_STORAGE = "js_daangn_collector_access_key_v1";
  var CLIENT_ID_STORAGE = "js_daangn_collector_client_id_v1";
  // Eight serial retries can need 8 * (3 * 10s + 2.25s) upstream time.
  var COLLECTOR_POST_TIMEOUT_MS = 360000;
  var MUTATION_STATUS_TIMEOUT_MS = COLLECTOR_POST_TIMEOUT_MS;

  if (!/(^|\.)realty\.daangn\.com$/i.test(location.hostname)) {
    alert("당근부동산 지도에서 실행해 주세요.");
    return;
  }
  if (window.__JS_DAANGN_COLLECTOR__) {
    var previous = window.__JS_DAANGN_COLLECTOR__.getState?.();
    if (previous && (previous.busy || previous.automaticRunning)) {
      var runningPanel = document.getElementById(PANEL_ID);
      if (runningPanel) runningPanel.style.display = "block";
      return;
    }
    if (window.__JS_DAANGN_COLLECTOR__.version === VERSION) {
      window.__JS_DAANGN_COLLECTOR__.reopen();
      return;
    }
    var stalePanel = document.getElementById(PANEL_ID);
    if (stalePanel) stalePanel.remove();
    window.__JS_DAANGN_COLLECTOR__ = null;
  }

  var nativeFetch = window.fetch.bind(window);
  var nativeXhrOpen = XMLHttpRequest.prototype.open;
  var nativeXhrSend = XMLHttpRequest.prototype.send;
  var state = {
    busy: false,
    stopRequested: false,
    selectedUrl: selectedClusterUrl(location.href, districtFromUrl(location.href)),
    selectedDistrict: districtFromUrl(location.href),
    pendingDistrict: "",
    pendingSelectionType: "",
    pendingSelectionAt: 0,
    pendingOriginalClusterId: "",
    pendingSelectionCount: 0,
    lastLocationClusterId: clusterIdFromUrl(location.href),
    selectedCount: 0,
    tradeType: detectTradeType(location.href),
    selectionChanged: false,
    job: null,
    jobRequestGeneration: 0,
    automaticRunning: false,
    fatalError: "",
    manualRecoveryAttempts: 0,
    manualRecoveryTimer: null
  };

  var panel = createPanel();
  var startButton = panel.querySelector("[data-action=start]");
  var autoRegisterButton = panel.querySelector("[data-action=auto-register]") || {addEventListener: function () {}};
  var stopButton = panel.querySelector("[data-action=stop]");
  var closeButton = panel.querySelector("[data-action=close]");
  var statusElement = panel.querySelector("[data-role=status]");
  var detailElement = panel.querySelector("[data-role=detail]");
  var progressBar = panel.querySelector("[data-role=progress-bar]");
  var percentElement = panel.querySelector("[data-role=percent]");

  patchNetwork();
  bindEvents();
  renderSelection();
  refreshJobStatus();

  window.__JS_DAANGN_COLLECTOR__ = {
    version: VERSION,
    // Reporting is best-effort and must never prompt for a key or pause collection.
    submitAutomationReport: async function(report) {
      var key = "";
      try { key = String(localStorage.getItem(COLLECTOR_KEY_STORAGE) || "").trim(); } catch (_) {}
      if (!key || !report || JSON.stringify(report).length > 48000) return {ok: false};
      var controller = new AbortController();
      var timer = window.setTimeout(function() { controller.abort(); }, 4500);
      try {
        var response = await nativeFetch(COLLECTOR_API_URL, {
          method: "POST", headers: {"content-type": "text/plain;charset=utf-8"},
          signal: controller.signal,
          body: JSON.stringify({action: "saveAutomationRunReport", collectorKey: key, report: report})
        });
        return response.ok ? await response.json() : {ok: false};
      } catch (_) { return {ok: false}; }
      finally { window.clearTimeout(timer); }
    },
    reopen: function () {
      panel.style.display = "block";
      expandCollectorDock(panel);
      if (state.busy || state.automaticRunning) return;
      var locationDistrict = districtFromUrl(location.href);
      var locationSelection = selectedClusterUrl(location.href, locationDistrict);
      if (locationSelection) {
        var currentClusterId = clusterIdFromUrl(locationSelection);
        var previousClusterId = clusterIdFromUrl(state.selectedUrl);
        if (currentClusterId === previousClusterId && state.selectedDistrict) {
          locationDistrict = state.selectedDistrict;
          locationSelection = buildClusterUrl(currentClusterId, locationDistrict);
        }
        state.selectedUrl = locationSelection;
        state.selectedDistrict = locationDistrict;
      }
      renderSelection();
      refreshJobStatus();
    },
    getState: function () { return state; },
    runAutomatic: runAutomatic
  };

  function getCollectorKey() {
    var saved = "";
    try { saved = String(localStorage.getItem(COLLECTOR_KEY_STORAGE) || "").trim(); } catch (_) {}
    if (saved) return saved;
    var entered = String(window.prompt(
      "당근 수집기 보안키를 입력하세요.\n(이 PC에서는 최초 1회만 입력합니다.)",
      ""
    ) || "").trim();
    if (!entered) throw new Error("당근 수집기 보안키가 필요합니다.");
    try { localStorage.setItem(COLLECTOR_KEY_STORAGE, entered); } catch (_) {}
    return entered;
  }

  function getClientId() {
    var saved = "";
    try { saved = String(localStorage.getItem(CLIENT_ID_STORAGE) || "").trim(); } catch (_) {}
    if (/^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
    var created = "browser-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem(CLIENT_ID_STORAGE, created); } catch (_) {}
    return created;
  }

  function getScopedClientId(url) {
    var clusterId = clusterIdFromUrl(url || state.selectedUrl || location.href)
      .replace(/[^A-Za-z0-9_-]/g, "")
      .slice(0, 28);
    var market = state.tradeType === "sale" ? "sale" : "lease";
    return (getClientId() + "-" + market + (clusterId ? "-" + clusterId : "")).slice(0, 64);
  }

  function detectTradeType(url) {
    try {
      var parsed = new URL(url || location.href, location.href);
      var filter = JSON.parse(parsed.searchParams.get("af") || "{}");
      if (!filter || typeof filter !== "object" || Array.isArray(filter)) return "";
      // Only values of tradeTypes define the transaction. salesTypes is a
      // property-category key, not evidence of a sale.
      if (Object.prototype.hasOwnProperty.call(filter, "tradeTypes")) {
        if (!Array.isArray(filter.tradeTypes) || filter.tradeTypes.length !== 1) return "";
        var value = String(filter.tradeTypes[0]).trim().toUpperCase();
        return value === "BUY" ? "sale" : value === "MONTH" ? "lease" : "";
      }
    } catch (_) { return ""; }
    var selectedText = Array.prototype.slice.call(document.querySelectorAll(
      "button[aria-pressed=true],[role=tab][aria-selected=true],[role=option][aria-selected=true]"
    )).map(function(node) { return String(node.textContent || "").trim(); });
    var sale = selectedText.some(function(value) { return /^(BUY|매매|sale)$/i.test(value); });
    var lease = selectedText.some(function(value) { return /^(MONTH|월세|lease)$/i.test(value); });
    return sale !== lease ? (sale ? "sale" : "lease") : "";
  }

  function automaticTradeType(target, url) {
    var filter = JSON.parse(new URL(url).searchParams.get("af") || "{}");
    var requested = target && target.tradeType;
    var explicit = requested === "sale" || requested === "lease" ? requested : "";
    if (Object.prototype.hasOwnProperty.call(filter, "tradeTypes")) {
      var detected = detectTradeType(url);
      if (!detected || (explicit && explicit !== detected)) {
        throw new Error("당근 거래유형 설정 불일치: 월세 또는 매매 하나로 자동수집 대상을 다시 등록해 주세요.");
      }
      return detected;
    }
    // Legacy targets predate the sale feature and were monthly-rent only.
    return explicit || "lease";
  }

  function createPanel() {
    var old = document.getElementById(PANEL_ID);
    if (old) old.remove();
    var oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle) oldStyle.remove();
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
#js-daangn-collector-panel{--dock-accent:#943f0c;--dock-tint:#fcf0e5;position:fixed;left:max(12px,calc(50vw - 215px));top:max(12px,calc(50vh - 160px));z-index:2147483647;width:min(430px,calc(100vw - 24px));max-height:calc(50vh + 140px);overflow:auto;box-sizing:border-box;background:#fff;border:1px solid #cfdbeb;border-radius:12px;box-shadow:0 7px 24px #203c5a30;color:#18283a;color-scheme:light;font:17px/1.5 -apple-system,BlinkMacSystemFont,'Malgun Gothic','Segoe UI',sans-serif;text-align:left}
#js-daangn-collector-panel *{box-sizing:border-box}
#js-daangn-collector-panel [hidden]{display:none!important}
#js-daangn-collector-panel .jsd-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 16px;cursor:move;touch-action:none;user-select:none}
#js-daangn-collector-panel[data-collapsed]{width:fit-content;max-width:min(430px,calc(100vw - 24px))}
#js-daangn-collector-panel[data-collapsed] .jsd-head{gap:9px;padding:8px 10px;cursor:pointer}
#js-daangn-collector-panel[data-collapsed] .jsd-head:hover{background:#f7fbff}
#js-daangn-collector-panel .jsd-brand{display:flex;align-items:center;min-width:0;gap:8px}
#js-daangn-collector-panel .jsd-logo{display:grid;place-items:center;flex:0 0 38px;height:38px;border-radius:8px;background:#095bbb;color:#fff;font-size:17px;font-weight:700}
#js-daangn-collector-panel .jsd-title{font-size:19px;line-height:1.35;font-weight:700}
#js-daangn-collector-panel .jsd-head-actions{display:flex;gap:4px;align-items:center;flex:none}
#js-daangn-collector-panel button,#js-daangn-collector-panel summary{cursor:pointer}
#js-daangn-collector-panel button:focus-visible,#js-daangn-collector-panel summary:focus-visible,#js-daangn-collector-panel select:focus-visible{outline:2px solid #156ed2;outline-offset:2px}
#js-daangn-collector-panel button:active{transform:translateY(1px)}
#js-daangn-collector-panel .jsd-close,#js-daangn-collector-panel .jsd-toggle{min-height:42px;padding:6px 12px;border:1px solid #dbe4ee;border-radius:7px;background:#fff;color:#27374b;font:inherit;font-size:16px;font-weight:600;line-height:1.25;white-space:nowrap}
#js-daangn-collector-panel .jsd-close:hover,#js-daangn-collector-panel .jsd-toggle:hover{background:#edf4fc}
#js-daangn-collector-panel .jsd-toggle{font-size:16px}
#js-daangn-collector-panel .jsd-compact{display:none;color:var(--dock-accent);font-size:16px;font-weight:600;overflow-wrap:anywhere}
#js-daangn-collector-panel .jsd-compact:not([hidden]){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#js-daangn-collector-panel .jsd-body{padding:0 16px 16px}
#js-daangn-collector-panel .jsd-status-card{padding:12px 14px;border-radius:8px;background:var(--dock-tint)}
#js-daangn-collector-panel .jsd-status-line{display:flex;justify-content:space-between;align-items:baseline;gap:8px;color:var(--dock-accent)}
#js-daangn-collector-panel [data-role=dock-title]{font-size:17px;font-weight:700;overflow-wrap:anywhere}
#js-daangn-collector-panel [data-role=dock-count]{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
#js-daangn-collector-panel .jsd-detail{margin-top:3px;color:#526174;font-size:16px;line-height:1.45;white-space:pre-line;overflow-wrap:anywhere}
#js-daangn-collector-panel .jsd-progress{height:8px;margin-top:7px;border-radius:5px;background:#fff;overflow:hidden}
#js-daangn-collector-panel .jsd-progress>i{display:block;width:0;height:100%;border-radius:5px;background:var(--dock-accent)}
#js-daangn-collector-panel .jsd-grid:not([hidden]){display:grid;gap:4px;margin:9px 1px}
#js-daangn-collector-panel .jsd-metric{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:16px}
#js-daangn-collector-panel .jsd-metric b{font-size:17px;font-variant-numeric:tabular-nums}
#js-daangn-collector-panel .jsd-actions{display:grid;gap:6px;margin-top:8px}
#js-daangn-collector-panel .jsd-actions:has(>button:disabled:only-child){margin-top:0}
#js-daangn-collector-panel .jsd-actions button,#js-daangn-collector-panel [data-role=auto-settings] button,#js-daangn-collector-panel [data-role=auto-settings] select{min-height:48px;width:100%;padding:5px 8px;border:1px solid #cbd9e9;border-radius:8px;background:#fff;color:#18283a;font:inherit;font-weight:650}
#js-daangn-collector-panel .jsd-actions button:disabled{display:none}
#js-daangn-collector-panel .jsd-actions :is([data-action=save],[data-action=start]):not(:disabled){border-color:#095bbb;background:#095bbb;color:#fff}
#js-daangn-collector-panel .jsd-actions [data-action=stop]:not(:disabled){border-color:#ead3d5;color:#9f3439}
#js-daangn-collector-panel details{border-top:1px solid #dbe4ee;margin-top:8px;padding-top:5px;font-size:16px}
#js-daangn-collector-panel details summary{color:#095bbb;font-weight:650}
#js-daangn-collector-panel [data-role=auto-settings] :is(button,select){margin-top:7px}
#js-daangn-collector-panel [data-role=diagnostics] :is(pre,[data-role=diagnostic-items]){max-height:140px;overflow:auto;color:#526174}
@media(max-width:560px){#js-daangn-collector-panel{left:10px;right:auto;top:auto;bottom:calc(10px + env(safe-area-inset-bottom,0px));width:calc(100vw - 20px);max-height:calc(100vh - 24px)}}
@media(pointer:coarse){#js-daangn-collector-panel .jsd-toggle,#js-daangn-collector-panel .jsd-close,#js-daangn-collector-panel .jsd-actions button{min-height:44px}}
`;
    document.head.appendChild(style);
    var element = document.createElement("section");
    element.id = PANEL_ID;
    element.innerHTML =
      '<div class="jsd-head"><div class="jsd-brand"><span class="jsd-logo" aria-hidden="true">JS</span><div>' +
        '<div class="jsd-title">당근 수집기</div><div class="jsd-compact" data-role="dock-summary" hidden></div>' +
      '</div></div><div class="jsd-head-actions">' +
        '<button type="button" class="jsd-toggle" data-action="toggle-panel" aria-expanded="true" aria-controls="' + PANEL_ID + '-body">접기</button>' +
        '<button type="button" class="jsd-close" data-action="close" aria-label="닫기">×</button>' +
      '</div></div>' +
      '<div class="jsd-body" id="' + PANEL_ID + '-body" data-role="dock-body">' +
        '<div class="jsd-status-card">' +
          '<div data-role="status" hidden></div><div data-role="percent" hidden>0%</div><div data-role="detail" hidden></div>' +
          '<div class="jsd-status-line"><div data-role="dock-title" role="status"></div><span data-role="dock-count" hidden></span></div>' +
          '<div class="jsd-progress" data-role="progress" hidden><i data-role="progress-bar"></i></div>' +
          '<div class="jsd-detail" data-role="dock-note" hidden></div>' +
        '</div>' +
        '<div class="jsd-grid" data-role="dock-metrics" hidden>' +
      metric("found","선택·찾은 매물") + metric("processed","상세 처리") + metric("remaining","남은 매물") +
      metric("newSourceAds","신규광고") + metric("created","통합신규") + metric("merged","자동 통합") + metric("updated","조건 변경") +
      metric("review","검증대기") + metric("detailedDuplicates","상세 중복") + metric("skippedUnchanged","기존 동일 생략") +
      metric("addressMissing","주소 보류") + metric("failed","조회·저장 실패") + metric("page","목록 페이지") +
        '</div>' +
        '<details data-role="diagnostics" hidden><summary>보류·실패 내역</summary><div class="jsd-detail" data-role="diagnostic-items"></div></details>' +
        '<div data-role="rule" hidden></div>' +
        '<div class="jsd-actions">' +
          '<button type="button" data-action="start">수집 시작</button>' +
          '<button type="button" data-action="stop" disabled>안전중단</button>' +
        '</div>' +
        '<details data-role="auto-settings"><summary>자동수집 설정</summary>' +
          '<button type="button" data-action="auto-register">자동수집 등록</button>' +
        '</details>' +
      '</div>';
    document.body.appendChild(element);
    bindCollectorDock(element);
    return element;
  }

  function expandCollectorDock(element) {
    var toggle = element.querySelector("[data-action=toggle-panel]");
    if (typeof toggle.getAttribute === "function" && toggle.getAttribute("aria-expanded") === "false") toggle.click();
  }

  function bindCollectorDock(element) {
    if (typeof MutationObserver !== "function") return;
    var role = function (name) { return element.querySelector("[data-role=" + name + "]"); };
    var action = function (name) { return element.querySelector("[data-action=" + name + "]"); };
    var status = role("status");
    var detail = role("detail");
    var grid = role("dock-metrics");
    var dockTitle = role("dock-title");
    var dockNote = role("dock-note");
    var dockCount = role("dock-count");
    var dockSummary = role("dock-summary");
    var body = role("dock-body");
    var close = action("close");
    var toggle = action("toggle-panel");
    var stop = action("stop");
    var diagnostics = role("diagnostics");
    var settings = role("auto-settings");
    var visibleIssues = ["addressMissing", "failed", "review"];
    var number = function (value) { return value.toLocaleString("ko-KR"); };
    var metric = function (name) {
      var node = grid.querySelector("[data-metric=" + name + "]");
      return node ? Number(node.textContent.replace(/,/g, "")) || 0 : 0;
    };

    function render() {
      var stage = status.textContent.trim();
      var running = !stop.disabled;
      var awaitingSave = /반영 결과 확인 중|저장 결과 확인 대기/.test(stage + " " + detail.textContent);
      var done = /수집.*완료|목록 확인 완료|부분완료|전체대조 완료|비교기준 저장/.test(stage) &&
        !/자동수집 등록|중단|실패로 중단/.test(stage) && !awaitingSave;
      var found = metric("found");
      var processed = metric("processed");
      var progress = found && processed <= found ? number(processed) + " / " + number(found) + "건" : "";
      var title = awaitingSave ? "저장 결과 확인 중" : stage;
      var stored = metric("created") + metric("merged") + metric("updated");
      var count = done && stored ? number(stored) + "건 저장" : running ? progress : "";
      var rows = Array.from(grid.querySelectorAll("[data-metric]"));
      rows.forEach(function (node) {
        var key = node.getAttribute("data-metric");
        var show = (visibleIssues.includes(key)) && metric(key) > 0;
        node.parentElement.hidden = !show;
      });
      grid.hidden = !rows.some(function (node) { return !node.parentElement.hidden; });
      dockTitle.textContent = title;
      dockCount.textContent = count;
      dockCount.hidden = !count;
      dockSummary.textContent = [title, count].filter(Boolean).join(" · ");
      role("progress").hidden = !running || !found;
      settings.hidden = running;
      var lines = detail.textContent.trim().split("\n").map(function (line) { return line.trim(); });
      var hint = lines.find(function (line) {
        return line && !/자동 통합|기존 동일|신규광고|통합신규|수집기 v|자동 묶음/.test(line) &&
          (!done || /실패|보류|재시도|확인 필요/.test(line));
      }) || "";
      dockNote.textContent = hint;
      dockNote.hidden = !hint;
      if (diagnostics) {
        var displayIssues = visibleIssues.some(function (key) { return metric(key) > 0; });
        diagnostics.style.display = displayIssues || /판정보류|확인 필요/.test(stage) ? "" : "none";
      }
    }

    function setExpanded(expanded) {
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.textContent = expanded ? "접기" : "펼치기";
      element.toggleAttribute("data-collapsed", !expanded);
      dockSummary.hidden = expanded;
      body.hidden = !expanded;
      close.hidden = !expanded;
    }

    toggle.addEventListener("click", function () { setExpanded(body.hidden); });
    // The window goes where its head is dragged to, and is found there again next time.
    var headBar = element.querySelector(".jsd-head"), placeKey = PANEL_ID + "-place", held = null, moved = false;
    function putAt(left, top) {
      var box = element.getBoundingClientRect();
      element.style.left = Math.round(Math.max(8, Math.min(left, window.innerWidth - box.width - 8))) + "px";
      element.style.top = Math.round(Math.max(8, Math.min(top, window.innerHeight - Math.min(box.height, window.innerHeight - 16) - 8))) + "px";
      element.style.right = element.style.bottom = "auto";
      element.style.maxHeight = "calc(100vh - 16px)";
    }
    function putBack() {
      if (window.innerWidth <= 560) { ["left", "top", "right", "bottom", "maxHeight"].forEach(function (side) { element.style[side] = ""; }); return; }
      var place = null;
      try { place = JSON.parse(localStorage.getItem(placeKey) || "null"); } catch (_) {}
      if (place && Number.isFinite(place.left) && Number.isFinite(place.top)) putAt(place.left, place.top);
    }
    headBar.title = "끌어서 옮길 수 있습니다";
    headBar.addEventListener("pointerdown", function (event) {
      moved = false;
      if (event.button || event.target.closest("button") || window.innerWidth <= 560) return;
      var box = element.getBoundingClientRect();
      held = {x: event.clientX - box.left, y: event.clientY - box.top, startX: event.clientX, startY: event.clientY};
      headBar.setPointerCapture(event.pointerId);
    });
    headBar.addEventListener("pointermove", function (event) {
      if (!held || !moved && Math.hypot(event.clientX - held.startX, event.clientY - held.startY) < 5) return;
      moved = true;
      putAt(event.clientX - held.x, event.clientY - held.y);
    });
    ["pointerup", "pointercancel"].forEach(function (kind) { headBar.addEventListener(kind, function () {
      if (held && moved) try { localStorage.setItem(placeKey, JSON.stringify({left: parseFloat(element.style.left), top: parseFloat(element.style.top)})); } catch (_) {}
      held = null;
    }); });
    if (window.ResizeObserver) new ResizeObserver(function () { if (!held) putBack(); }).observe(element);
    window.addEventListener("resize", function () { if (element.isConnected) putBack(); });
    putBack();
    element.querySelector(".jsd-head").addEventListener("click", function (event) {
      if (moved) { moved = false; return; }
      if (body.hidden && event.target !== toggle) setExpanded(true);
    });
    element.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !body.hidden) {
        event.stopPropagation();
        setExpanded(false);
        toggle.focus();
      }
    });
    var observer = new MutationObserver(render);
    var textSources = [status, detail, grid];
    textSources.forEach(function (node) { observer.observe(node, {childList: true, characterData: true, subtree: true}); });
    observer.observe(stop, {attributeFilter: ["disabled"]});
    render();
  }


  function metric(key, label) {
    return '<div class="jsd-metric"><span>' + label + '</span><b data-metric="' + key + '">' + (key === "newSourceAds" ? "미기록" : "0") + '</b></div>';
  }

  function bindEvents() {
    startButton.addEventListener("click", function () {
      state.manualRecoveryAttempts = 0;
      startOrResume();
    });
    autoRegisterButton.addEventListener("click", registerAutomaticTarget);
    stopButton.addEventListener("click", requestSafeStop);
    closeButton.addEventListener("click", function () { panel.style.display = "none"; });
    document.addEventListener("click", handleMapMarkerClick, true);
    window.addEventListener("popstate", function () { scheduleSelectionChecks(); });
    window.addEventListener("hashchange", function () { scheduleSelectionChecks(); });
    window.setInterval(function () { syncSelectionFromLocation(false); }, 300);
  }

  function registerAutomaticTarget() {
    if (!state.selectedUrl) {
      setStatus("자동수집 등록 준비", "먼저 지도에서 자동수집할 구 또는 숫자 클러스터를 선택해주세요.");
      return;
    }
    try { getCollectorKey(); } catch (error) {
      setStatus("자동수집 등록 취소", String(error && error.message ? error.message : error));
      return;
    }
    var district = state.selectedDistrict || districtFromUrl(state.selectedUrl);
    var tradeType = detectTradeType(state.selectedUrl);
    if (!tradeType) {
      setStatus("거래유형 확인 필요", "월세 또는 매매 하나만 선택한 뒤 다시 등록해 주세요.");
      return;
    }
    state.tradeType = tradeType;
    var requestId = "daangn-register-" + Date.now();
    var onResult = function (event) {
      if (!event.data || event.data.type !== "JS_COLLECTOR_REGISTER_RESULT" || event.data.requestId !== requestId) return;
      window.removeEventListener("message", onResult);
      setStatus(event.data.ok ? "자동수집 등록 완료" : "자동수집 등록 실패", event.data.message || "Edge 자동수집 확장 프로그램을 확인해주세요.");
    };
    window.addEventListener("message", onResult);
    window.postMessage({
      type: "JS_COLLECTOR_REGISTER_TARGET",
      requestId: requestId,
      target: {
        source: "daangn",
        key: "daangn-" + tradeType + "-" + (district || clusterIdFromUrl(state.selectedUrl)),
        label: (tradeType === "sale" ? "당근 매매 " : "당근 상가임대 ") +
          (district || "선택클러스터"),
        url: state.selectedUrl,
        district: district,
        selectedCount: Number(state.selectedCount || 0),
        tradeType: tradeType,
        marketMode: tradeType === "sale" ? "sale" : "lease"
      }
    }, "*");
  }

  async function runAutomatic(target) {
    state.automaticRunning = true;
    state.automationRunId = String(target && target.automationRunId || "");
    state.automationTargetIndex = target && target.automationTargetIndex;
    try {
      return await runAutomaticTarget(target);
    } finally {
      state.automaticRunning = false;
      state.automationRunId = "";
      state.automationTargetIndex = undefined;
    }
  }

  async function runAutomaticTarget(target) {
    panel.style.display = "block";
    var url = selectedClusterUrl(target && target.url, target && target.district);
    if (!url) throw new Error("자동수집할 당근 클러스터 정보가 없습니다.");
    state.selectedUrl = url;
    state.selectedDistrict = String(target.district || districtFromUrl(url) || "");
    state.selectedCount = Number(target.selectedCount || 0);
    state.tradeType = automaticTradeType(target, url);
    state.fatalError = "";
    state.jobRequestGeneration += 1;
    state.selectionChanged = false;
    state.job = null;
    renderSelection();
    await refreshJobStatus();
    await startOrResume();
    var startedAt = Date.now();
    var recoveryAttempts = 0;
    var lastProcessed = -1;
    while (Date.now() - startedAt < 5 * 60 * 60 * 1000) {
      if (state.fatalError) throw new Error(state.fatalError);
      if (state.job && state.job.status === "complete") {
        if (state.job.completionProof && state.job.completionProof.version === 1 &&
            !verifiedDaangnCompletionProof(state.job.completionProof)) {
          throw new Error("당근 전체목록 증거가 불완전하여 정상 완료로 처리하지 않았습니다. 같은 범위를 다시 확인해 주세요.");
        }
        var hardFailed = Math.max(0, Number(state.job.failed || 0) - Number(state.job.addressMissing || 0));
        var partial = hardFailed > 0 || Number(state.job.addressMissing || 0) > 0 ||
          Boolean(state.selectedDistrict && state.job.completeCollection === false);
        var issues = Array.isArray(state.job.completionIssues) ? state.job.completionIssues.filter(Boolean) : [];
        return {source: "daangn", district: state.selectedDistrict, version: VERSION,
          partial: partial, completionIssues: issues, totals: Object.assign({}, state.job, newSourceAdCounts(state.job))};
      }
      var processed = Number(state.job && state.job.processed || 0);
      if (processed > lastProcessed) {
        lastProcessed = processed;
        recoveryAttempts = 0;
      }
      if (!state.busy && (!state.job || state.job.status === "paused")) {
        if (recoveryAttempts >= 5) {
          throw new Error(state.job && state.job.message || "당근 자동수집 통신을 5회 복구하지 못했습니다.");
        }
        recoveryAttempts += 1;
        setStatus(
          "당근 자동수집 연결 복구 중",
          "저장 지점부터 자동으로 다시 연결합니다. " + recoveryAttempts + "/5"
        );
        await delay(Math.min(12000, 1500 * recoveryAttempts));
        await startOrResume();
        continue;
      }
      await new Promise(function (resolve) { window.setTimeout(resolve, 1000); });
    }
    throw new Error("당근 자동수집 제한시간을 초과했습니다.");
  }

  function handleMapMarkerClick(event) {
    if (state.automaticRunning) return;
    if (!event || !event.target || panel.contains(event.target)) return;
    var marker = event.target.closest
      ? event.target.closest('.maplibregl-marker,[aria-label="Map marker"]')
      : null;
    if (!marker) return;
    var clickable = event.target.closest
      ? event.target.closest('button,[role="button"]')
      : null;
    if (!clickable || !marker.contains(clickable)) {
      clickable = marker.querySelector
        ? marker.querySelector('button,[role="button"]')
        : null;
    }
    var text = markerSelectionText(marker, clickable);
    var district = districtFromMarkerText(text);
    var individualCluster = isClusterMarkerText(text);
    if (!district && !individualCluster) return;

    var selectedCount = markerCountFromText(text);
    state.pendingDistrict = district;
    state.pendingSelectionType = district ? "district" : "cluster";
    state.pendingSelectionAt = Date.now();
    state.pendingOriginalClusterId = clusterIdFromUrl(location.href);
    state.pendingSelectionCount = selectedCount;
    if (selectedCount) {
      clearMetrics();
      setProgress(0);
      setMetric("found", selectedCount);
      setMetric("remaining", selectedCount);
    }
    if (state.busy && state.job && state.job.status === "running") {
      state.stopRequested = true;
    }
    setStatus(
      district ? "대전 " + district + " 구클러스터 확인 중" : "개별 클러스터 확인 중",
      state.busy
        ? "현재 저장 묶음까지만 마친 뒤 새 선택으로 전환합니다."
        : "당근 지도가 선택 정보를 주소에 반영하는 중입니다. 잠시만 기다려 주세요."
    );
    scheduleSelectionChecks();
  }

  function markerSelectionText(marker, clickable) {
    var seen = {};
    return [
      clickable && clickable.textContent,
      clickable && clickable.getAttribute && clickable.getAttribute("aria-label"),
      marker && marker.textContent,
      marker && marker.getAttribute && marker.getAttribute("aria-label")
    ].map(function (value) {
      return String(value || "").replace(/\s+/g, " ").trim();
    }).filter(function (value) {
      if (!value || /^Map marker$/i.test(value) || seen[value]) return false;
      seen[value] = true;
      return true;
    }).join(" ");
  }

  function scheduleSelectionChecks() {
    [0, 80, 220, 500, 900, 1500, 2500].forEach(function (delay) {
      window.setTimeout(function () { syncSelectionFromLocation(true); }, delay);
    });
  }

  function syncSelectionFromLocation(force) {
    if (state.automaticRunning) return;
    var clusterId = clusterIdFromUrl(location.href);
    if (!clusterId) return;
    var hintAge = Date.now() - Number(state.pendingSelectionAt || 0);
    var freshHint = hintAge < 4000;
    var changed = clusterId !== state.lastLocationClusterId;
    if (!changed && !force && !freshHint) return;
    if (
      freshHint &&
      !changed &&
      clusterId === state.pendingOriginalClusterId &&
      hintAge < 1200
    ) return;

    var district = districtFromUrl(location.href);
    if (freshHint) {
      district = state.pendingSelectionType === "district" ? state.pendingDistrict : "";
    } else if (clusterId === clusterIdFromUrl(state.selectedUrl) && state.selectedDistrict) {
      district = state.selectedDistrict;
    }
    captureSelectedCluster(buildClusterUrl(clusterId, district), district);
    state.lastLocationClusterId = clusterId;
    if (freshHint) {
      state.pendingDistrict = "";
      state.pendingSelectionType = "";
      state.pendingSelectionAt = 0;
      state.pendingOriginalClusterId = "";
      state.pendingSelectionCount = 0;
    }
  }

  function patchNetwork() {
    if (window.fetch.__jsDaangnCollectorVersion !== VERSION) {
      var wrappedFetch = async function (input, init) {
        inspectGraphqlBody(init && init.body);
        return nativeFetch(input, init);
      };
      wrappedFetch.__jsDaangnCollectorPatched = true;
      wrappedFetch.__jsDaangnCollectorVersion = VERSION;
      window.fetch = wrappedFetch;
    }
    if (!XMLHttpRequest.prototype.open.__jsDaangnCollectorPatched) {
      XMLHttpRequest.prototype.open = function () {
        return nativeXhrOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.open.__jsDaangnCollectorPatched = true;
    }
    if (XMLHttpRequest.prototype.send.__jsDaangnCollectorVersion !== VERSION) {
      XMLHttpRequest.prototype.send = function (body) {
        inspectGraphqlBody(body);
        return nativeXhrSend.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send.__jsDaangnCollectorVersion = VERSION;
    }
  }

  function inspectGraphqlBody(body) {
    if (typeof body !== "string" || body.indexOf("clusterId") < 0) return;
    try {
      var json = JSON.parse(body);
      var clusterId = findClusterIdDeep(json, 0);
      if (!clusterId) return;
      var freshHint = Date.now() - Number(state.pendingSelectionAt || 0) < 4000;
      var district = freshHint && state.pendingSelectionType === "district"
        ? state.pendingDistrict
        : "";
      captureSelectedCluster(buildClusterUrl(clusterId, district), district);
    } catch (_) {}
  }

  function findClusterIdDeep(value, depth) {
    if (!value || depth > 7) return "";
    if (Array.isArray(value)) {
      for (var index = 0; index < value.length; index += 1) {
        var arrayResult = findClusterIdDeep(value[index], depth + 1);
        if (arrayResult) return arrayResult;
      }
      return "";
    }
    if (typeof value !== "object") return "";
    if (value.clusterId != null && String(value.clusterId).trim()) {
      return String(value.clusterId).trim();
    }
    var keys = Object.keys(value);
    for (var keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
      var objectResult = findClusterIdDeep(value[keys[keyIndex]], depth + 1);
      if (objectResult) return objectResult;
    }
    return "";
  }

  function captureSelectedCluster(url, district) {
    if (state.automaticRunning) return;
    if (!url) return;
    var pendingCount = Number(state.pendingSelectionCount) || 0;
    var changed = clusterIdFromUrl(url) !== clusterIdFromUrl(state.selectedUrl) ||
      (district || "") !== (state.selectedDistrict || "") ||
      new URL(url).searchParams.get("af") !== new URL(state.selectedUrl || url).searchParams.get("af");
    if (!changed) {
      if (pendingCount && pendingCount !== state.selectedCount) {
        state.selectedCount = pendingCount;
        renderSelection();
      }
      return;
    }
    state.selectedUrl = url;
    state.selectedDistrict = district || districtFromUrl(url);
    state.tradeType = detectTradeType(url);
    state.selectedCount = pendingCount;
    state.selectionChanged = changed && Boolean(
      state.job && state.job.url && state.job.url !== state.selectedUrl
    );
    if (state.selectionChanged && state.busy && state.job && state.job.status === "running") {
      state.stopRequested = true;
    }
    renderSelection();
  }

  function selectedClusterUrl(url, district) {
    var match = String(url || "").match(/[?&]cluster_id=([^&#]+)/i);
    if (!match) return "";
    return buildClusterUrl(
      decodeURIComponent(match[1]).replace(/^['"]|['"]$/g, ""),
      district || districtFromUrl(url), url
    );
  }

  function clusterIdFromUrl(url) {
    var match = String(url || "").match(/[?&]cluster_id=([^&#]+)/i);
    if (!match) return "";
    try {
      return decodeURIComponent(match[1] || "").replace(/^['"]|['"]$/g, "").trim();
    } catch (_) {
      return String(match[1] || "").replace(/^['"]|['"]$/g, "").trim();
    }
  }

  function buildClusterUrl(clusterId, district, baseUrl) {
    var url = new URL(baseUrl || location.href);
    url.searchParams.set("cluster_id", String(clusterId || ""));
    if (district) url.searchParams.set("js_district", district);
    else url.searchParams.delete("js_district");
    return url.toString();
  }

  function districtFromMarkerText(text) {
    var match = String(text || "").replace(/\s+/g, " ").trim()
      .match(/(?:^|\s)(유성구|대덕구|동구|중구|서구)\s*매물\s*[\d,]+/);
    return match ? match[1] : "";
  }

  function isClusterMarkerText(text) {
    text = String(text || "").replace(/\s+/g, " ").trim();
    return /^\d[\d,]*(?:개)?$/.test(text) ||
      /매물\s*[\d,]+(?:개)?(?:\s|$)/.test(text);
  }

  function markerCountFromText(text) {
    text = String(text || "").replace(/\s+/g, " ").trim();
    var match = text.match(/매물\s*([\d,]+)(?:개)?(?:\s|$)/) ||
      text.match(/^([\d,]+)(?:개)?$/);
    return match ? Number(match[1].replace(/,/g, "")) || 0 : 0;
  }

  function districtFromUrl(url) {
    var text = "";
    try { text = decodeURIComponent(String(url || "")); } catch (_) { text = String(url || ""); }
    var districts = ["유성구","대덕구","동구","중구","서구"];
    for (var index = 0; index < districts.length; index += 1) {
      if (text.indexOf(districts[index]) >= 0) return districts[index];
    }
    return "";
  }

  function renderSelection() {
    var district = state.selectedDistrict || districtFromUrl(state.selectedUrl || location.href);
    var clusterId = clusterIdFromUrl(state.selectedUrl);
    var clusterLabel = clusterId.length > 30
      ? clusterId.slice(0, 27) + "..."
      : clusterId;
    var selectedCount = Number(state.selectedCount) || 0;
    var rule = panel.querySelector("[data-role=rule]");
    clearMetrics();
    setProgress(0);
    if (selectedCount) {
      setMetric("found", selectedCount);
      setMetric("remaining", selectedCount);
    }
    if (!state.selectedUrl) {
      setStatus(
        "지도에서 구 또는 숫자 클러스터를 클릭하세요.",
        "클릭한 클러스터 번호를 자동으로 인식합니다. URL을 복사하거나 붙여넣을 필요가 없습니다."
      );
      startButton.disabled = true;
      rule.textContent = "대전 5개 구 가운데 원하는 구 지도로 들어간 뒤 숫자 클러스터를 한 번 클릭하세요.";
      return;
    }
    startButton.disabled = state.busy;
    setStatus(
      district ? "대전 " + district + " 클러스터 선택 완료" : "개별 클러스터 선택 완료",
      district
        ? (selectedCount ? "선택 매물 " + selectedCount.toLocaleString("ko-KR") + "개 · " : "") +
          "선택번호 " + clusterLabel + " · 수량을 확인한 뒤 수집 시작을 눌러주세요."
        : (selectedCount ? "선택 매물 " + selectedCount.toLocaleString("ko-KR") + "개 · " : "") +
          "선택번호 " + clusterLabel + " · 수량을 확인한 뒤 수집 시작을 눌러주세요."
    );
    startButton.textContent = selectedCount
      ? selectedCount.toLocaleString("ko-KR") + "개 수집 시작"
      : "수집 시작";
    rule.textContent =
      "저장: 제공처+원본광고번호별 유지 · 101호와 102호는 별도 · 당근 링크 유지 · " +
      "동일 선택 클러스터·필터의 전체목록 확인 후 원본광고 미노출 판정";
  }

  async function startOrResume() {
    if (state.busy) return;
    try {
      if (!state.automaticRunning) {
        state.tradeType = detectTradeType(state.selectedUrl);
        if (!state.tradeType) throw new Error("당근 거래유형 설정 오류: 월세 또는 매매 하나만 선택해 주세요.");
      }
      state.fatalError = "";
      state.busy = true;
      state.stopRequested = false;
      startButton.disabled = true;
      stopButton.disabled = false;
      stopButton.textContent = "안전중단";
      if (
        state.job &&
        state.job.status !== "complete" &&
        state.job.url &&
        state.selectedUrl &&
        state.job.url !== state.selectedUrl
      ) {
        setStatus(
          "이전 수집을 안전중단하는 중입니다.",
          "저장된 자료는 유지하고 새 클러스터로 전환합니다."
        );
        var pausedResult = await callServer("danggeunPauseJob", {jobUrl: state.job.url});
        state.job = pausedResult.job || state.job;
      }
      if (
        state.job &&
        state.job.status === "running" &&
        (!state.automaticRunning || !state.automationRunId || state.job.automationRunId === state.automationRunId) &&
        (!state.selectedUrl || state.job.url === state.selectedUrl)
      ) {
        state.jobRequestGeneration += 1;
        state.selectionChanged = false;
        renderJob();
        state.busy = false;
        scheduleNextChunk();
        return;
      }
      var action = state.job && (state.job.status === "paused" ||
        state.automaticRunning && state.automationRunId && state.job.status === "running" &&
        state.job.automationRunId !== state.automationRunId) &&
        (!state.selectedUrl || state.job.url === state.selectedUrl)
        ? "danggeunResumeJob"
        : "danggeunStartJob";
      state.jobRequestGeneration += 1;
      var result = await callServer(action, {url: state.selectedUrl, tradeType: state.tradeType});
      state.job = result.job || null;
      state.selectionChanged = false;
      renderJob();
      state.busy = false;
      scheduleNextChunk();
    } catch (error) {
      showError(error);
    }
  }

  function scheduleNextChunk() {
    if (!state.job || state.job.status !== "running" || state.job.phase === "complete") {
      state.busy = false;
      return;
    }
    window.setTimeout(runChunk, 180);
  }

  async function runChunk() {
    if (state.busy || !state.job || state.job.status !== "running") return;
    state.busy = true;
    var previousProcessed = Number(state.job.processed || 0);
    var waitStartedAt = Date.now();
    var waitTimer = null;
    if (state.job.phase === "details") {
      showActiveChunkWait(waitStartedAt);
      waitTimer = window.setInterval(function () {
        showActiveChunkWait(waitStartedAt);
      }, 1000);
    }
    try {
      var locationRequest = {};
      if (state.job.phase === "details" && Array.isArray(state.job.nextDetailIdsV304)) {
        locationRequest = {locationVersionV304: 304,
          browserLocationsV304: await currentBrowserLocationsV304(state.job.nextDetailIdsV304)};
      }
      var result = await callServer("danggeunRunJobChunk", locationRequest);
      if (waitTimer) window.clearInterval(waitTimer);
      state.job = result.job || state.job;
      if (Number(state.job.processed || 0) > previousProcessed || state.job.status === "complete") {
        state.manualRecoveryAttempts = 0;
      }
      state.busy = false;
      if (
        state.stopRequested ||
        (state.selectedUrl && state.job.url && state.selectedUrl !== state.job.url)
      ) {
        await pauseNow();
      } else {
        renderJob();
        scheduleNextChunk();
      }
    } catch (error) {
      if (waitTimer) window.clearInterval(waitTimer);
      state.busy = false;
      showError(error);
    }
  }

  async function currentBrowserLocationsV304(ids) {
    if (!window.__JS_DAANGN_PROVIDER_V304__) {
      await new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "https://js-map.com/js/daangn-provider-session-v304.js?v=20261226";
        script.onload = resolve;
        script.onerror = function () {reject(new Error("당근 로그인 조회 모듈을 불러오지 못했습니다."));};
        document.head.appendChild(script);
      });
    }
    var provider = window.__JS_DAANGN_PROVIDER_V304__;
    if (!provider || !provider.ready()) {
      throw new Error("당근 로그인 조회가 준비되지 않았습니다. 로그인된 당근 지도를 새로 연 뒤 수집을 이어가 주세요.");
    }
    var result = new Array(ids.length);
    var cursor = 0;
    await Promise.all([0, 1].map(async function () {
      while (cursor < ids.length) {
        var index = cursor++;
        result[index] = await provider.metadata(ids[index]);
      }
    }));
    return result;
  }

  function showActiveChunkWait(startedAt) {
    if (
      !state.busy ||
      !state.job ||
      state.job.phase !== "details" ||
      state.stopRequested
    ) {
      return;
    }
    var processed = Number(state.job.processed) || 0;
    var total = Number(state.job.total) || Number(state.job.found) || 0;
    var chunkSize = Math.max(1, Number(state.job.chunkSize) || 100);
    var chunkEnd = Math.min(total, processed + chunkSize);
    var seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    setStatus(
      "상세조회·중복검사·저장 중",
      (processed + 1).toLocaleString("ko-KR") + "~" +
      chunkEnd.toLocaleString("ko-KR") + " / " +
      total.toLocaleString("ko-KR") + "개 · " +
      seconds.toLocaleString("ko-KR") + "초 경과\n" +
      "매물 저장을 마친 뒤 수집 결과를 확인합니다."
    );
  }

  async function requestSafeStop() {
    state.stopRequested = true;
    if (state.manualRecoveryTimer) window.clearTimeout(state.manualRecoveryTimer);
    state.manualRecoveryTimer = null;
    stopButton.disabled = true;
    stopButton.textContent = "중단 요청됨";
    setStatus(
      "안전중단 요청을 받았습니다.",
      "현재 서버 묶음까지만 저장한 뒤 멈춥니다. 저장자료와 이어가기 지점은 유지됩니다."
    );
    if (!state.busy) await pauseNow();
  }

  async function pauseNow() {
    try {
      var result = await callServer("danggeunPauseJob", {});
      state.job = result.job || state.job;
      state.stopRequested = false;
      if (state.selectedUrl && state.job && state.job.url !== state.selectedUrl) {
        state.selectionChanged = true;
        renderSelection();
        setStatus(
          "새 클러스터 선택 완료",
          "이전 작업은 안전하게 중단했습니다. 수집 시작을 누르면 새 선택을 수집합니다."
        );
      } else {
        renderJob();
        setStatus(
          "당근 안전중단 완료",
          "현재 저장 지점까지 보존했습니다. 같은 버튼을 다시 누르면 이어서 수집합니다."
        );
      }
    } catch (error) {
      showError(error);
    }
  }

  async function refreshJobStatus() {
    var generation = state.jobRequestGeneration;
    try {
      var result = await callServer("danggeunJobStatus", {});
      if (generation !== state.jobRequestGeneration) return;
      state.job = result.job || null;
      if (
        state.job &&
        state.selectedUrl &&
        state.job.url &&
        state.job.url !== state.selectedUrl
      ) {
        state.selectionChanged = true;
        renderSelection();
      } else if (state.job) {
        renderJob();
      }
    } catch (_) {}
  }

  function verifiedDaangnCompletionProof(proof) {
    if (!proof || proof.version !== 1 || proof.terminalReached !== true || proof.listComplete !== true ||
        proof.scopeVerified !== true || !Number.isFinite(Date.parse(proof.capturedAt)) ||
        !Number.isInteger(proof.observedUniqueCount) || proof.observedUniqueCount < 0 ||
        !Array.isArray(proof.issueCodes) || proof.issueCodes.length) return false;
    if (proof.expectedCountKnown && (!Number.isInteger(proof.providerExpectedCount) ||
        proof.providerExpectedCount !== proof.observedUniqueCount)) return false;
    return proof.observedUniqueCount !== 0 || proof.emptyConfirmed === true;
  }

  function jobDisplay(job) {
    var deferred = Math.min(Number(job.failed || 0), Number(job.addressMissing || 0));
    var failed = Math.max(0, Number(job.failed || 0) - deferred);
    return { deferred: deferred, failed: failed,
      checked: Number(job.skippedUnchanged || 0) + Number(job.processed || 0),
      title: failed ? "당근 부분완료 · 실패 확인 필요" :
        job.district && job.completeCollection !== true ? "당근 부분완료 · 목록 확인 필요" :
        deferred ? "목록 확인 완료 · 주소 보류" : "당근 수집 완료" };
  }

  function newSourceAdCounts(result) {
    var value = result && result.newSourceAds;
    var known = !!(result && result.newSourceAdsReported === true && value != null && value !== "" &&
      typeof value !== "boolean" && Number.isSafeInteger(Number(value)) && Number(value) >= 0);
    return {newSourceAds: known ? Number(value) : null, newSourceAdsReported: known};
  }

  function renderJob() {
    var job = state.job;
    if (!job) return renderSelection();
    var display = jobDisplay(job);
    var adCounts = newSourceAdCounts(job);
    var adNode = panel.querySelector('[data-metric="newSourceAds"]');
    if (adNode) adNode.textContent = adCounts.newSourceAdsReported ? adCounts.newSourceAds.toLocaleString("ko-KR") : "미기록";
    ["found","processed","remaining","created","merged","updated","review","detailedDuplicates",
      "skippedUnchanged","addressMissing","failed","page"]
      .forEach(function (key) {
        var node = panel.querySelector('[data-metric="' + key + '"]');
        if (node) node.textContent = Number(key === "failed" ? display.failed : job[key] || 0).toLocaleString("ko-KR");
      });
    var diagnostics = panel.querySelector('[data-role="diagnostics"]');
    var diagnosticItems = panel.querySelector('[data-role="diagnostic-items"]');
    var errors = Array.isArray(job.detailErrors) ? job.detailErrors.slice(-60) : [];
    if (diagnostics && diagnosticItems) {
      diagnostics.hidden = !errors.length;
      diagnosticItems.textContent = "최근 " + errors.length + "건 (재시도 오류 기록 포함) · 번지가 없는 원본은 보존하고 지도 등록을 보류합니다.\n" +
        errors.map(function (error) { return "당근 " + String(error.sourceId || "번호 미확인") + " · " + String(error.message || "확인 필요"); }).join("\n");
    }
    var listing = job.phase === "list";
    var complete = job.status === "complete";
    var paused = job.status === "paused";
    var percent = listing ? 0 : (job.total ? Math.min(100, Math.round(job.processed / job.total * 100)) : 0);
    setProgress(percent);
    var timing = Number(job.lastChunkMs || 0) > 0
      ? "\n최근 " + Number(job.lastChunkSize || 0).toLocaleString("ko-KR") +
        "건 · 상세 " + (Number(job.lastFetchMs || 0) / 1000).toFixed(1) +
        "초 · 저장 " + (Number(job.lastWriteMs || 0) / 1000).toFixed(1) +
        "초 · 합계 " + (Number(job.lastChunkMs || 0) / 1000).toFixed(1) + "초"
      : "";
    setStatus(
      complete ? display.title : (listing ? "클러스터 목록 수집 중" : (paused ? "안전중단됨" : "상세조회·저장 중")),
      (job.message || "") + (job.district
        ? "\n대전 " + job.district + " · 목록 확인 " + display.checked.toLocaleString("ko-KR") + " / " + Number(job.found || 0).toLocaleString("ko-KR") + "건 (기존 동일 포함)"
        : "\n선택 클러스터 · 동일 범위 목록 검증") +
        (display.deferred ? "\n지번·도로명주소 미확인 " + display.deferred + "건 · 지도 등록 보류 / 다음 수집에서 재확인" : "") +
        "\n수집기 v" + VERSION + " · 자동 묶음 " + Number(job.chunkSize || 20) + "개" + timing
    );
    startButton.disabled = job.status === "running";
    startButton.textContent = complete ? "새 클러스터 수집" : (paused ? "이어서 수집" : "수집 중");
    stopButton.disabled = complete || paused || job.status !== "running";
  }

  function clearMetrics() {
    var diagnostics = panel.querySelector('[data-role="diagnostics"]');
    if (diagnostics) diagnostics.hidden = true;
    var adNode = panel.querySelector('[data-metric="newSourceAds"]');
    if (adNode) adNode.textContent = "미기록";
    ["found","processed","remaining","created","merged","updated","review","detailedDuplicates",
      "skippedUnchanged","addressMissing","failed","page"]
      .forEach(function (key) {
        var node = panel.querySelector('[data-metric="' + key + '"]');
        if (node) node.textContent = "0";
      });
  }

  function setMetric(key, value) {
    var node = panel.querySelector('[data-metric="' + key + '"]');
    if (node) node.textContent = Number(value || 0).toLocaleString("ko-KR");
  }

  function setStatus(title, detail) {
    statusElement.textContent = title || "";
    detailElement.textContent = detail || "";
  }

  function setProgress(percent) {
    percent = Math.max(0, Math.min(100, Number(percent) || 0));
    percentElement.textContent = percent + "%";
    progressBar.style.width = percent + "%";
  }

  function showError(error) {
    state.busy = false;
    var message = String(error && error.message ? error.message : error);
    if (/당근 거래유형 설정/.test(message) || isProviderStopError(message)) {
      state.fatalError = message;
      if (state.job) state.job.status = "paused";
      startButton.disabled = false;
      stopButton.disabled = true;
      setStatus(/당근 거래유형 설정/.test(message) ? "거래유형 확인 필요" : "당근 응답 확인 필요", message);
      return;
    }
    if (/SQLITE_TOOBIG|string or blob too big/i.test(message)) {
      state.job = null;
    }
    if (state.job && state.job.status === "running") {
      state.job.status = "paused";
      state.job.message = message + " · 저장 지점은 서버에 보존됩니다.";
    }
    if (state.selectionChanged) {
      renderSelection();
      setStatus(
        "새 클러스터 선택 완료",
        "이전 연결 오류와 관계없이 새 선택을 시작할 수 있습니다."
      );
      return;
    }
    startButton.disabled = false;
    stopButton.disabled = true;
    startButton.textContent = state.job ? "이어서 수집" : "수집 시작";
    setStatus(
      "연결이 일시중단되었습니다.",
      message +
      "\n저장 지점은 유지됩니다. 이어서 수집을 누르면 계속합니다."
    );
    scheduleManualRecovery(message);
  }

  function scheduleManualRecovery(message) {
    if (state.automaticRunning || state.stopRequested || state.selectionChanged) return false;
    if (/SQLITE_TOOBIG|string or blob too big|인증|보안키|권한|한도|용량/i.test(message)) return false;
    if (state.manualRecoveryAttempts >= 5) {
      setStatus("자동 재연결을 멈췄습니다.", message + "\n저장 지점은 보존되어 있습니다. 수집 버튼을 누르면 이어집니다.");
      return false;
    }
    state.manualRecoveryAttempts += 1;
    if (state.manualRecoveryTimer) window.clearTimeout(state.manualRecoveryTimer);
    var seconds = Math.min(12, Math.max(2, state.manualRecoveryAttempts * 2));
    setStatus("연결 복구 대기 중", "저장 지점부터 " + seconds + "초 뒤 자동 재연결합니다. " +
      state.manualRecoveryAttempts + "/5\n" + message);
    state.manualRecoveryTimer = window.setTimeout(function () {
      state.manualRecoveryTimer = null;
      startOrResume();
    }, seconds * 1000);
    return true;
  }

  function isUnauthorizedError(error) {
    return String(error && error.message ? error.message : error)
      .indexOf("승인되지 않은 요청") !== -1;
  }

  function isProviderStopError(message) {
    return /당근 API HTTP 오류:\s*(?:401|403)\b|UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN|PersistedQueryNotFound|PERSISTED_QUERY_NOT_FOUND|GRAPHQL_VALIDATION_FAILED|Cannot query field|Unknown (?:argument|field|type|operation)|Expected type|Variable [^\n]* got invalid value|Field [^\n]*(?:is not defined|does not exist)/i.test(message);
  }

  function clearCollectorKey() {
    try { localStorage.removeItem(COLLECTOR_KEY_STORAGE); } catch (_) {}
  }

  async function callServer(action, values, authRetried) {
    var collectorKey = getCollectorKey();
    var requestId = "daangn-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
    var requestValues = Object.assign({}, values || {});
    var jobUrl = requestValues.jobUrl || state.selectedUrl || location.href;
    delete requestValues.jobUrl;
    var body = Object.assign({}, requestValues, {
      action: action,
      requestId: requestId,
      collectorKey: collectorKey,
      collectorVersion: VERSION,
      tradeType: state.tradeType === "sale" ? "sale" : "lease",
      automationRunId: state.automaticRunning ? state.automationRunId || "" : "",
      automationTargetIndex: state.automaticRunning ? state.automationTargetIndex : undefined,
      clientId: getScopedClientId(jobUrl)
    });
    try {
      var earlyResult = await postServerWithRetry(body, collectorKey);
      if (earlyResult) return earlyResult;
      return await pollMutationStatus(requestId, collectorKey, action);
    } catch (error) {
      if (!authRetried && isUnauthorizedError(error)) {
        clearCollectorKey();
        setStatus(
          "당근 수집기 인증을 다시 확인합니다.",
          "저장된 인증값이 만료되어 한 번만 다시 입력한 뒤 자동으로 이어갑니다."
        );
        return callServer(action, values, true);
      }
      throw error;
    }
  }

  async function postServerWithRetry(body, collectorKey) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timeoutId = window.setTimeout(function () {
      if (controller) controller.abort();
    }, COLLECTOR_POST_TIMEOUT_MS);
    var response = null;
    var payload = null;
    var transportFailed = false;
    try {
      response = await nativeFetch(COLLECTOR_API_URL, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        headers: {"content-type": "text/plain;charset=utf-8"},
        body: JSON.stringify(body),
        signal: controller ? controller.signal : undefined
      });
      if (response.type !== "opaque") payload = await response.json().catch(function () { return null; });
    } catch (_) {
      transportFailed = true;
    } finally {
      window.clearTimeout(timeoutId);
    }
    // The endpoint returns the completed job with CORS. Avoid a redundant
    // request and a background-tab timer when that response is readable.
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      if (payload.ok === false && typeof payload.message === "string") throw new Error(payload.message);
      if (response.ok && payload.ok === true && payload.sourceBackend === "D1" &&
          Object.prototype.hasOwnProperty.call(payload, "job")) return payload;
    }
    if (transportFailed) {
      setStatus("서버 처리 결과를 확인하고 있습니다.", "같은 요청번호로 저장 결과를 확인합니다. 처리 중인 요청은 다시 보내지 않습니다.");
      // A lost response does not prove the mutation failed. Never resend it
      // while its original execution may still be updating the checkpoint.
      return pollMutationStatus(
        body.requestId,
        collectorKey,
        body.action,
        {maxAttempts: 410, initialDelay: 300, timeoutMs: MUTATION_STATUS_TIMEOUT_MS}
      );
    }
    // Older/opaque or malformed responses retain the stored-result protocol.
    return null;
  }

  async function fetchMutationStatus(requestId, collectorKey, targetAction) {
    if (!targetAction || targetAction === "mutationStatus") {
      throw new Error("잘못된 상태 조회 범위입니다.");
    }
    // Do not fall back to JSONP/GET: putting the collector key in a URL leaks it
    // to browser history, network logs, and potentially referrers.
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timeoutId = window.setTimeout(function () {
      if (controller) controller.abort();
    }, 3500);
    try {
      var response = await nativeFetch(COLLECTOR_API_URL, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        headers: {"content-type": "text/plain;charset=utf-8"},
        body: JSON.stringify({
          action: "mutationStatus",
          targetAction: targetAction,
          requestId: requestId,
          collectorKey: collectorKey,
          collectorVersion: VERSION
        }),
        signal: controller ? controller.signal : undefined
      });
      var payload = await response.json().catch(function () { return null; });
      if (!response.ok) {
        throw new Error(
          payload && payload.message
            ? payload.message
            : "당근 수집 결과 확인 HTTP 오류: " + response.status
        );
      }
      if (!payload || typeof payload !== "object") {
        throw new Error("당근 수집 결과 확인 응답이 올바르지 않습니다.");
      }
      return payload;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  function pollMutationStatus(requestId, collectorKey, targetAction, options) {
    options = options || {};
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      var maxAttempts = Number(options.maxAttempts) || 410;
      var deadline = Date.now() + (Number(options.timeoutMs) || MUTATION_STATUS_TIMEOUT_MS);

      function retryOrReject(error) {
        var message = String(error && error.message ? error.message : error);
        if (isUnauthorizedError(error) || /잘못된 상태 조회 범위/.test(message)) {
          reject(error);
        } else if (attempts < maxAttempts && Date.now() < deadline) {
          setTimeout(check, 900);
        } else {
          reject(new Error(
            options.quiet
              ? (/Failed to fetch|fetch|abort|network|차단/i.test(message) ? "status-blocked" : "not-ready")
              : "당근 수집 결과 확인이 일시적으로 차단되었습니다."
          ));
        }
      }

      function check() {
        if (Date.now() >= deadline) {
          reject(new Error(options.quiet ? "not-ready" : "당근 수집 결과 확인 시간 초과"));
          return;
        }
        attempts += 1;
        fetchMutationStatus(requestId, collectorKey, targetAction).then(function (payload) {
          if (payload && payload.ready) {
            var result = payload.result || payload;
            if (result && result.ok === false) reject(new Error(result.message || "당근 수집 서버 오류"));
            else resolve(result);
          } else if (attempts < maxAttempts && Date.now() < deadline) {
            setTimeout(check, 900);
          } else {
            reject(new Error(options.quiet ? "not-ready" : "당근 수집 결과 확인 시간 초과"));
          }
        }).catch(retryOrReject);
      }
      setTimeout(check, Number(options.initialDelay) || 900);
    });
  }

  function delay(milliseconds) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, milliseconds);
    });
  }
})();
