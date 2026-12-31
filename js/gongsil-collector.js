(function () {
  "use strict";

  var VERSION = "2.3.11";
  var MAX_ITEMS = 5000;
  /*
   * 공실박스 목록 API는 선택 ID가 많아도 한 응답을 약 400개에서
   * 잘라 반환합니다. 서버 상한보다 여유 있게 나눠 조회해야
   * 2천~5천 개짜리 클러스터도 누락 없이 합칠 수 있습니다.
   */
  var LIST_REQUEST_CHUNK_SIZE = 300;
  var LIST_RETRY_DELAYS = [0, 800, 2000];
  // A single import request performs several D1 operations per listing. Keep the
  // batch below the Worker/D1 per-request query ceiling so a HTTP 200 response
  // cannot hide a mostly-failed import.
  var SAVE_BATCH_SIZE = 8;
  var MIN_SAVE_BATCH_SIZE = 1;
  var MAX_SAVE_BATCH_SIZE = 8;
  var SAVE_PROGRESS_KEY = "js_gongsil_save_progress_v1";
  var SAVE_PENDING_KEY_V63 = "js_gongsil_pending_request_v63";
  var BUSY_RETRY_DELAYS = [3000, 6000, 10000, 15000, 20000, 30000];
  var PANEL_ID = "js-gongsil-collector-panel";
  var STYLE_ID = "js-gongsil-collector-style";
  var COLLECTOR_API_URL = "https://js-map.com/api/collector";
  // Invalidate keys saved during the initial security rollout. Some browsers
  // saved the instruction line instead of the actual collector key.
  var COLLECTOR_KEY_STORAGE = "js_gongsil_collector_access_key_v3";
  var DETAIL_AUTH_STORAGE = "js_gongsil_detail_auth_v1";

  if (!/gongsilbox\.com$/i.test(location.hostname)) {
    alert("공실박스 지도에서 실행해 주세요.");
    return;
  }

  var migratedCapture = null;
  var migratedTransformItem = null;
  if (window.__JS_GONGSIL_COLLECTOR__) {
    var previousCollector = window.__JS_GONGSIL_COLLECTOR__;
    var previousPanel = document.getElementById(PANEL_ID);
    var previousStop = previousPanel && previousPanel.querySelector('[data-action="stop"]');
    var previousPending = typeof previousCollector.getPendingSave === "function" && previousCollector.getPendingSave();
    if (typeof previousCollector.isBusy === "function" && previousCollector.isBusy() ||
        previousStop && previousStop.disabled === false || previousPending) {
      // Loading an updated bookmark must never replace a running collector or
      // discard its in-memory records and uncertain save checkpoint.
      if (previousPanel) previousPanel.style.display = "block";
      if (previousPending && !(typeof previousCollector.isBusy === "function" && previousCollector.isBusy()) &&
          !(previousStop && previousStop.disabled === false)) {
        loadGongsilSaveRecoveryV178().then(function(api){api.attach(previousCollector);}).catch(function(){
          var status=previousPanel && previousPanel.querySelector('[data-role="status"]');
          if(status)status.textContent="저장 복구 기능 연결 지연 · 새로고침하지 말고 수집 버튼을 다시 눌러주세요.";
        });
      }
      return;
    }
    if (window.__JS_GONGSIL_COLLECTOR__.version === VERSION) {
      window.__JS_GONGSIL_COLLECTOR__.reopen();
      return;
    }

    try {
      migratedCapture = window.__JS_GONGSIL_COLLECTOR__.getCapture();
    } catch (_) {}
    if (window.fetch && window.fetch.__jsGongsilOriginal) {
      window.fetch = window.fetch.__jsGongsilOriginal;
    }
    try {
      delete window.__JS_GONGSIL_COLLECTOR__;
    } catch (_) {
      window.__JS_GONGSIL_COLLECTOR__ = null;
    }
  }

  var originalFetch = window.fetch.bind(window);
  var state = {
    active: true,
    busy: false,
    stopRequested: false,
    capture: migratedCapture,
    capturedAt: 0,
    detailAuth: loadDetailAuth(),
    detailAuthVerifiedAt: 0,
    detailCache: {},
    listFailures: [],
    migratedTransformItem: migratedTransformItem,
    pendingSave: null,
    collectionTradeType: "",
    dashboard: createEmptyDashboard()
  };

  var panel = createPanel();
  var statusElement = panel.querySelector("[data-role=status]");
  var detailElement = panel.querySelector("[data-role=detail]");
  var progressBarElement = panel.querySelector("[data-role=progress-bar]");
  var progressPercentElement = panel.querySelector("[data-role=percent]");
  var saveButton = panel.querySelector("[data-action=save]");
  var autoRegisterButton = panel.querySelector("[data-action=auto-register]") || {addEventListener: function () {}};
  var stopButton = panel.querySelector("[data-action=stop]");
  var closeButton = panel.querySelector("[data-action=close]");

  patchFetch();
  if (state.capture) {
    showCapture(state.capture);
    setStatus(
      "이전 오류 화면을 새 수집기로 복구했습니다.",
      "선택했던 클러스터를 이어받았습니다. 최신 변환 규칙으로 다시 확인합니다.\n" +
      "수량을 확인한 뒤 아래 버튼을 누르면 계속합니다."
    );
  } else {
    setStatus(
      "수집할 숫자 클러스터를 클릭하세요.",
      "공실박스 지도에서 원하는 숫자 원을 한 번 누르면 저장 버튼이 활성화됩니다."
    );
  }

  saveButton.addEventListener("click", collectAndSave);
  autoRegisterButton.addEventListener("click", registerAutomaticTarget);
  stopButton.addEventListener("click", requestSafeStop);
  closeButton.addEventListener("click", closePanel);

  window.__JS_GONGSIL_COLLECTOR__ = {
    version: VERSION,
    isBusy: function() { return state.busy; },
    // Reporting is best-effort and must never prompt for a key or pause collection.
    submitAutomationReport: async function(report) {
      var key = "";
      try { key = String(localStorage.getItem(COLLECTOR_KEY_STORAGE) || "").trim(); } catch (_) {}
      if (!key || !report || JSON.stringify(report).length > 48000) return {ok: false};
      var controller = new AbortController();
      var timer = window.setTimeout(function() { controller.abort(); }, 4500);
      try {
        var response = await originalFetch(COLLECTOR_API_URL, {
          method: "POST", headers: {"content-type": "text/plain;charset=utf-8"},
          signal: controller.signal,
          body: JSON.stringify({action: "saveAutomationRunReport", collectorKey: key, report: report})
        });
        return response.ok ? await response.json() : {ok: false};
      } catch (_) { return {ok: false}; }
      finally { window.clearTimeout(timer); }
    },
    maxItems: MAX_ITEMS,
    reopen: function () {
      state.active = true;
      panel.style.display = "block";
      expandCollectorDock(panel);
      if (state.busy || state.pendingSave) return;
      patchFetch();
      if (state.capture) {
        showCapture(state.capture);
      } else {
        setStatus(
          "수집할 숫자 클러스터를 클릭하세요.",
          "원하는 숫자 원을 한 번 누르면 저장 버튼이 활성화됩니다."
        );
      }
    },
    getCapture: function () {
      return state.capture;
    },
    setDetailAuth: function (auth) {
      state.detailAuth = auth || null;
      state.detailAuthVerifiedAt = 0;
      saveDetailAuth(state.detailAuth);
    },
    transformItem: transformItem,
    decryptText: decryptText,
    loadAllCapturedItems: loadAllCapturedItems,
    addImportResult: addImportResult,
    collectionSignature: collectionSignature,
    observedSourceIds: observedSourceIds,
    getPendingSave: function () {
      return state.pendingSave;
    },
    runAutomatic: runAutomatic
  };

  function getCollectorKey() {
    var saved = "";
    try {
      saved = String(localStorage.getItem(COLLECTOR_KEY_STORAGE) || "").trim();
    } catch (_) {}
    if (saved) return saved;

    var entered = String(window.prompt(
      "공실박스 수집기 보안키를 입력하세요.\n(이 PC에서는 최초 1회만 입력합니다.)",
      ""
    ) || "").trim();
    if (!entered) throw new Error("공실박스 수집기 보안키가 필요합니다.");
    try {
      localStorage.setItem(COLLECTOR_KEY_STORAGE, entered);
    } catch (_) {}
    return entered;
  }

  function loadDetailAuth() {
    try {
      var value = JSON.parse(
        sessionStorage.getItem(DETAIL_AUTH_STORAGE) ||
        localStorage.getItem(DETAIL_AUTH_STORAGE) ||
        "null"
      );
      return value && value.mid && value.guest !== true ? value : null;
    } catch (_) {
      return null;
    }
  }

  function saveDetailAuth(value) {
    try {
      if (value && value.mid) {
        sessionStorage.setItem(DETAIL_AUTH_STORAGE, JSON.stringify(value));
        localStorage.setItem(DETAIL_AUTH_STORAGE, JSON.stringify(value));
      } else {
        sessionStorage.removeItem(DETAIL_AUTH_STORAGE);
        localStorage.removeItem(DETAIL_AUTH_STORAGE);
      }
    } catch (_) {}
  }

  function createPanel() {
    var old = document.getElementById(PANEL_ID);
    if (old) old.remove();

    var oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle) oldStyle.remove();
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
#js-gongsil-collector-panel{--dock-accent:#1d5296;--dock-tint:#eaf2ff;position:fixed;left:max(12px,calc(50vw - 215px));top:max(12px,calc(50vh - 160px));z-index:2147483647;width:min(430px,calc(100vw - 24px));max-height:calc(50vh + 140px);overflow:auto;box-sizing:border-box;background:#fff;border:1px solid #cfdbeb;border-radius:12px;box-shadow:0 7px 24px #203c5a30;color:#18283a;color-scheme:light;font:17px/1.5 -apple-system,BlinkMacSystemFont,'Malgun Gothic','Segoe UI',sans-serif;text-align:left}
#js-gongsil-collector-panel *{box-sizing:border-box}
#js-gongsil-collector-panel [hidden]{display:none!important}
#js-gongsil-collector-panel .jsg-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 16px;cursor:move;touch-action:none;user-select:none}
#js-gongsil-collector-panel[data-collapsed]{width:fit-content;max-width:min(430px,calc(100vw - 24px))}
#js-gongsil-collector-panel[data-collapsed] .jsg-head{gap:9px;padding:8px 10px;cursor:pointer}
#js-gongsil-collector-panel[data-collapsed] .jsg-head:hover{background:#f7fbff}
#js-gongsil-collector-panel .jsg-brand{display:flex;align-items:center;min-width:0;gap:8px}
#js-gongsil-collector-panel .jsg-logo{display:grid;place-items:center;flex:0 0 38px;height:38px;border-radius:8px;background:#095bbb;color:#fff;font-size:17px;font-weight:700}
#js-gongsil-collector-panel .jsg-title{font-size:19px;line-height:1.35;font-weight:700}
#js-gongsil-collector-panel .jsg-head-actions{display:flex;gap:4px;align-items:center;flex:none}
#js-gongsil-collector-panel button,#js-gongsil-collector-panel summary{cursor:pointer}
#js-gongsil-collector-panel button:focus-visible,#js-gongsil-collector-panel summary:focus-visible,#js-gongsil-collector-panel select:focus-visible{outline:2px solid #156ed2;outline-offset:2px}
#js-gongsil-collector-panel button:active{transform:translateY(1px)}
#js-gongsil-collector-panel .jsg-close,#js-gongsil-collector-panel .jsg-toggle{min-height:42px;padding:6px 12px;border:1px solid #dbe4ee;border-radius:7px;background:#fff;color:#27374b;font:inherit;font-size:16px;font-weight:600;line-height:1.25;white-space:nowrap}
#js-gongsil-collector-panel .jsg-close:hover,#js-gongsil-collector-panel .jsg-toggle:hover{background:#edf4fc}
#js-gongsil-collector-panel .jsg-toggle{font-size:16px}
#js-gongsil-collector-panel .jsg-compact{display:none;color:var(--dock-accent);font-size:16px;font-weight:600;overflow-wrap:anywhere}
#js-gongsil-collector-panel .jsg-compact:not([hidden]){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#js-gongsil-collector-panel .jsg-body{padding:0 16px 16px}
#js-gongsil-collector-panel .jsg-status-card{padding:12px 14px;border-radius:8px;background:var(--dock-tint)}
#js-gongsil-collector-panel .jsg-status-line{display:flex;justify-content:space-between;align-items:baseline;gap:8px;color:var(--dock-accent)}
#js-gongsil-collector-panel [data-role=dock-title]{font-size:17px;font-weight:700;overflow-wrap:anywhere}
#js-gongsil-collector-panel [data-role=dock-count]{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
#js-gongsil-collector-panel .jsg-detail{margin-top:3px;color:#526174;font-size:16px;line-height:1.45;white-space:pre-line;overflow-wrap:anywhere}
#js-gongsil-collector-panel .jsg-progress{height:8px;margin-top:7px;border-radius:5px;background:#fff;overflow:hidden}
#js-gongsil-collector-panel .jsg-progress>i{display:block;width:0;height:100%;border-radius:5px;background:var(--dock-accent)}
#js-gongsil-collector-panel .jsg-grid:not([hidden]){display:grid;gap:4px;margin:9px 1px}
#js-gongsil-collector-panel .jsg-metric{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:16px}
#js-gongsil-collector-panel .jsg-metric b{font-size:17px;font-variant-numeric:tabular-nums}
#js-gongsil-collector-panel .jsg-actions{display:grid;gap:6px;margin-top:8px}
#js-gongsil-collector-panel .jsg-actions:has(>button:disabled:only-child){margin-top:0}
#js-gongsil-collector-panel .jsg-actions button,#js-gongsil-collector-panel [data-role=auto-settings] button,#js-gongsil-collector-panel [data-role=auto-settings] select{min-height:48px;width:100%;padding:5px 8px;border:1px solid #cbd9e9;border-radius:8px;background:#fff;color:#18283a;font:inherit;font-weight:650}
#js-gongsil-collector-panel .jsg-actions button:disabled{display:none}
#js-gongsil-collector-panel .jsg-actions :is([data-action=save],[data-action=start]):not(:disabled){border-color:#095bbb;background:#095bbb;color:#fff}
#js-gongsil-collector-panel .jsg-actions [data-action=stop]:not(:disabled){border-color:#ead3d5;color:#9f3439}
#js-gongsil-collector-panel .jsg-warning{margin-top:8px;padding:10px 12px;border:2px solid #c62828;border-radius:8px;background:#fff4f4;color:#8f1d1d;font-size:19px;font-weight:650;line-height:1.5;white-space:pre-line}
#js-gongsil-collector-panel .jsg-warning[hidden]{display:none}
#js-gongsil-collector-panel details{border-top:1px solid #dbe4ee;margin-top:8px;padding-top:5px;font-size:16px}
#js-gongsil-collector-panel details summary{color:#095bbb;font-weight:650}
#js-gongsil-collector-panel [data-role=auto-settings] :is(button,select){margin-top:7px}
#js-gongsil-collector-panel [data-role=diagnostics] :is(pre,[data-role=diagnostic-items]){max-height:140px;overflow:auto;color:#526174}
@media(max-width:560px){#js-gongsil-collector-panel{left:10px;right:auto;top:auto;bottom:calc(10px + env(safe-area-inset-bottom,0px));width:calc(100vw - 20px);max-height:calc(100vh - 24px)}}
@media(pointer:coarse){#js-gongsil-collector-panel .jsg-toggle,#js-gongsil-collector-panel .jsg-close,#js-gongsil-collector-panel .jsg-actions button{min-height:44px}}
`;
    document.head.appendChild(style);

    var element = document.createElement("section");
    element.id = PANEL_ID;
    element.innerHTML =
      '<div class="jsg-head"><div class="jsg-brand"><span class="jsg-logo" aria-hidden="true">JS</span><div>' +
        '<div class="jsg-title">공실박스 수집기</div><div class="jsg-compact" data-role="dock-summary" hidden></div>' +
      '</div></div><div class="jsg-head-actions">' +
        '<button type="button" class="jsg-toggle" data-action="toggle-panel" aria-expanded="true" aria-controls="' + PANEL_ID + '-body">접기</button>' +
        '<button type="button" class="jsg-close" data-action="close" aria-label="닫기">×</button>' +
      '</div></div>' +
      '<div class="jsg-body" id="' + PANEL_ID + '-body" data-role="dock-body">' +
        '<div class="jsg-status-card">' +
          '<div data-role="status" hidden></div><div data-role="percent" hidden>0%</div><div data-role="detail" hidden></div>' +
          '<div class="jsg-status-line"><div data-role="dock-title" role="status"></div><span data-role="dock-count" hidden></span></div>' +
          '<div class="jsg-progress" data-role="progress" hidden><i data-role="progress-bar"></i></div>' +
          '<div class="jsg-detail" data-role="dock-note" hidden></div>' +
        '</div>' +
        '<div class="jsg-warning" data-role="scope-warning" role="alert" hidden></div>' +
        '<div class="jsg-detail" data-role="census" hidden>전체 범위를 비교하려면 수집창을 먼저 열고 지도에서 전체 선택하세요.</div>' +
        '<div class="jsg-grid" data-role="dock-metrics" hidden>' +
          '<div class="jsg-metric"><span>선택·찾은 매물</span><b data-metric="found">0</b></div>' +
          '<div class="jsg-metric"><span>처리 완료</span><b data-metric="processed">0</b></div>' +
          '<div class="jsg-metric"><span>남은 매물</span><b data-metric="remaining">0</b></div>' +
          '<div class="jsg-metric"><span>신규광고</span><b data-metric="newSourceAds">미기록</b></div>' +
          '<div class="jsg-metric"><span>통합신규</span><b data-metric="created">0</b></div>' +
          '<div class="jsg-metric"><span>자동 통합</span><b data-metric="merged">0</b></div>' +
          '<div class="jsg-metric"><span>임대조건 변경</span><b data-metric="conditionUpdated">0</b></div>' +
          '<div class="jsg-metric"><span>정보 최신화</span><b data-metric="refreshed">0</b></div>' +
          '<div class="jsg-metric"><span>검증대기</span><b data-metric="review">0</b></div>' +
          '<div class="jsg-metric"><span>상세 중복</span><b data-metric="detailedDuplicates">0</b></div>' +
          '<div class="jsg-metric"><span>기존 동일 생략</span><b data-metric="skippedUnchanged">0</b></div>' +
          '<div class="jsg-metric"><span>연락처 확인</span><b data-metric="contactConfirmed">0</b></div>' +
          '<div class="jsg-metric"><span>연락처 보류</span><b data-metric="contactDeferred">0</b></div>' +
          '<div class="jsg-metric"><span>주소 보류</span><b data-metric="addressMissing">0</b></div>' +
          '<div class="jsg-metric"><span>필수정보 제외</span><b data-metric="requiredFieldExcluded">0</b></div>' +
          '<div class="jsg-metric"><span>조회·저장 실패</span><b data-metric="failed">0</b></div>' +
        '</div>' +
        '<details data-role="diagnostics" hidden><summary>제외·실패 내역</summary>' +
        '<pre style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></details>' +
        '<div class="jsg-actions">' +
          '<button type="button" data-action="save" disabled>선택 클러스터 전체 저장</button>' +
          '<button type="button" data-action="stop" disabled>안전중단</button>' +
        '</div>' +
        '<details data-role="auto-settings"><summary>자동수집 설정</summary>' +
          '<button type="button" data-action="auto-register">현재 화면 최대클러스터 자동수집 등록</button>' +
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
    var census = role("census");
    var diagnostics = role("diagnostics");
    var settings = role("auto-settings");
    var visibleIssues = ["addressMissing", "requiredFieldExcluded", "contactDeferred", "failed", "review"];
    var number = function (value) { return value.toLocaleString("ko-KR"); };
    var metric = function (name) {
      var node = grid.querySelector("[data-metric=" + name + "]");
      return node ? Number(node.textContent.replace(/,/g, "")) || 0 : 0;
    };

    function render() {
      var stage = status.textContent.trim();
      var running = !stop.disabled;
      var awaitingSave = /반영 결과 확인 중|저장 결과 확인 대기/.test(stage + " " + detail.textContent);
      var done = /수집.*완료|목록 확인 완료|부분\s*완료|전체대조 완료|비교기준 저장/.test(stage) &&
        !/자동수집 등록|중단|실패로 중단/.test(stage) && !awaitingSave;
      var found = metric("found");
      var processed = metric("processed");
      var progress = found && processed <= found ? number(processed) + " / " + number(found) + "건" : "";
      var title = awaitingSave ? "저장 결과 확인 중" : stage.replace(/ · 수집·저장 완료$/, "");
      // Receipt totals already count condition changes and refreshes in updated.
      var stored = state.dashboard.created + state.dashboard.merged + state.dashboard.updated;
      var count = done && stored ? number(stored) + "건 저장" : running ? progress : "";
      var rows = Array.from(grid.querySelectorAll("[data-metric]"));
      rows.forEach(function (node) {
        var key = node.getAttribute("data-metric");
        var show = key === "contactConfirmed"
          ? metric(key) > 0 || (done && metric("contactDeferred") > 0)
          : visibleIssues.includes(key) && metric(key) > 0;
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
      if (done && !metric("failed") && metric("contactDeferred") && /연락처 보류[^\n]+매물은 정상 저장됨/.test(detail.textContent)) {
        hint = "연락처가 보류된 매물은 저장했습니다.";
      }
      dockNote.textContent = hint;
      dockNote.hidden = !hint;
      census.hidden = !/비교 보류|저장 확인 필요/.test(census.textContent);
      if (diagnostics) {
        var displayIssues = visibleIssues.some(function (key) { return metric(key) > 0; });
        var scopeIssue = /종료판정보류|비교 보류/.test(detail.textContent + " " + census.textContent);
        diagnostics.style.display = displayIssues || scopeIssue || /판정보류|확인 필요/.test(stage) ? "" : "none";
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
    var headBar = element.querySelector(".jsg-head"), placeKey = PANEL_ID + "-place", held = null, moved = false;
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
    element.querySelector(".jsg-head").addEventListener("click", function (event) {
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
    var textSources = [status, detail, grid, census];
    textSources.forEach(function (node) { observer.observe(node, {childList: true, characterData: true, subtree: true}); });
    observer.observe(stop, {attributeFilter: ["disabled"]});
    render();
  }


  function registerAutomaticTarget() {
    if (!state.capture) {
      setStatus("자동수집 등록 준비", "먼저 현재 지도 화면의 전체 숫자 클러스터를 한 번 클릭해주세요.");
      return;
    }
    try { getCollectorKey(); } catch (error) {
      setStatus("자동수집 등록 취소", String(error && error.message ? error.message : error));
      return;
    }
    var selectedCount = getSelectedItemCount(state.capture);
    var tradeType = detectTradeType();
    var requestId = "gongsil-register-" + Date.now();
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
        source: "gongsil",
        key: "gongsil-" + tradeType + "-screen-" + location.pathname + location.search,
        label: "공실박스 " + (tradeType === "sale" ? "매매" : "상가임대") + " 현재화면 최대클러스터",
        url: location.href,
        selectedCount: selectedCount,
        mode: "screen-largest-cluster",
        tradeType: tradeType
      }
    }, "*");
  }

  function visibleClusterCandidate(element) {
    if (!element || panel.contains(element)) return null;
    var textValue = String(element.textContent || "").replace(/\s+/g, " ").trim();
    var match = textValue.match(/^([\d,]+)(?:\s*개)?$/);
    if (!match) return null;
    var count = Number(match[1].replace(/,/g, "")) || 0;
    if (count < 100) return null;
    var rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8 || rect.width > 260 || rect.height > 160) return null;
    if (rect.bottom < 0 || rect.right < 0 || rect.top > innerHeight || rect.left > innerWidth) return null;
    var style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return null;
    return {element: element, count: count, area: rect.width * rect.height};
  }

  function clickScreenLargestCluster() {
    var candidates = Array.prototype.slice.call(document.querySelectorAll("button,[role=button],.maplibregl-marker,[class*=cluster],[class*=marker]"))
      .map(visibleClusterCandidate)
      .filter(Boolean)
      .sort(function (a, b) { return b.count - a.count || a.area - b.area; });
    if (!candidates.length) return 0;
    var element = candidates[0].element;
    var clickable = element.closest && element.closest("button,[role=button]") || element;
    clickable.dispatchEvent(new MouseEvent("mousedown", {bubbles: true, cancelable: true, view: window}));
    clickable.dispatchEvent(new MouseEvent("mouseup", {bubbles: true, cancelable: true, view: window}));
    clickable.click();
    return candidates[0].count;
  }

  async function runAutomatic(target) {
    var tradeType = String(target && target.tradeType || "lease");
    if (tradeType !== "lease" && tradeType !== "sale") {
      throw new Error("공실박스 수집 거래유형은 상가임대 또는 매매 하나만 선택해 주세요.");
    }
    if (state.busy || state.collectionTradeType) throw new Error("공실박스에서 이미 수집이 진행 중입니다.");
    if (state.pendingSave && String(state.pendingSave.metadata && state.pendingSave.metadata.collectionTradeType || "") !== tradeType) {
      throw new Error("다른 거래유형의 저장 대기가 있습니다. 해당 저장을 마친 뒤 실행해 주세요.");
    }
    state.collectionTradeType = tradeType;
    try {
      return await runAutomaticTarget(target);
    } finally {
      // Bookmarklet/manual collection keeps its existing dual-offer behavior.
      state.collectionTradeType = "";
    }
  }

  async function runAutomaticTarget(target) {
    panel.style.display = "block";
    state.capture = null;
    state.stopRequested = false;
    state.lastResult = null;
    setStatus("화면 최대클러스터 자동 선택 중", "현재 지도 화면에서 가장 큰 숫자 클러스터를 찾고 있습니다. 전체 지도범위 일치 여부는 별도로 검증합니다.");
    var startedAt = Date.now();
    var clickedCount = 0;
    while (!state.capture && Date.now() - startedAt < 90000) {
      var emptyMap = emptyGongsilMapCapture();
      if (emptyMap && await capturedGongsilPresenceScope(emptyMap, [])) {
        state.capture = emptyMap;
        break;
      }
      if (!clickedCount || Date.now() - startedAt > 10000) clickedCount = clickScreenLargestCluster() || clickedCount;
      await new Promise(function (resolve) { window.setTimeout(resolve, 1000); });
    }
    if (!state.capture) throw new Error("공실박스 화면 최대클러스터를 자동으로 선택하지 못했습니다. 지도 화면과 로그인을 확인해주세요.");
    var selectedCount = getSelectedItemCount(state.capture) || clickedCount;
    await collectAndSave(target);
    if (state.lastResult && state.lastResult.code === "GONGSIL_DETAIL_AUTH") {
      throw detailAuthError();
    }
    if (state.stopRequested) {
      throw new Error("공실박스 자동수집이 부분수집 또는 오류로 종료됐습니다.");
    }
    var expectedCount = state.collectionTradeType ? Number(state.dashboard.found || 0) : selectedCount;
    if (Number(state.dashboard.processed || 0) < expectedCount) {
      throw new Error("공실박스 선택 클러스터 건수와 실제 처리 건수가 일치하지 않습니다.");
    }
    var finalResult = state.lastResult || {};
    if (finalResult.ok !== true || finalResult.stopped) {
      throw new Error("공실박스 자동수집의 최종 저장 응답을 확인하지 못했습니다.");
    }
    var finalization = finalResult.finalization || {};
    var completionIssues = Array.isArray(finalization.completionIssues) ? finalization.completionIssues.slice() : [];
    if (finalResult.presenceTrackingIssue && completionIssues.indexOf(finalResult.presenceTrackingIssue) === -1) {
      completionIssues.push(finalResult.presenceTrackingIssue);
    }
    return {source: "gongsil", tradeType: state.collectionTradeType || target && target.tradeType || detectTradeType(),
      selectedCount: expectedCount, version: VERSION,
      partial: finalization.complete !== true || finalization.completionValidated === false ||
        Number(finalResult.failed || 0) > 0 || Boolean(finalResult.presenceTrackingIssue),
      completionIssues: completionIssues,
      session: finalResult.finalization || null,
      totals: Object.assign({}, state.dashboard, newSourceAdCounts(finalResult), {presenceReported: finalResult.presenceReported === true,
        addressDeferred: Number(finalResult.addressMissing || 0),
        missingMarked: Number(finalResult.missingMarked || 0), deactivated: Number(finalResult.deactivated || 0),
        adsReappeared: Number(finalResult.adsReappeared || 0), presenceTracking: finalResult.presenceTracking === true,
        presenceScopeEstablished: finalResult.presenceScopeEstablished === true,
        presenceTrackingIssue: finalResult.presenceTrackingIssue || ""})};
  }

  function detectTradeType() {
    var urlText = String(location.href || "").toLowerCase();
    var selectedText = Array.prototype.slice.call(document.querySelectorAll(
      "button[aria-pressed=true],[role=tab][aria-selected=true],[role=option][aria-selected=true]"
    )).map(function(node) { return text(node.textContent); }).join(" ");
    return /매매|sale|trade(?:type)?=(?:a1|sale|buy)/i.test(urlText + " " + selectedText)
      ? "sale"
      : "lease";
  }

  function requestSafeStop() {
    if (!state.busy) return;
    state.stopRequested = true;
    stopButton.disabled = true;
    stopButton.textContent = "중단 요청됨";
    setStatus(
      "안전중단 요청을 받았습니다.",
      "현재 조회 또는 저장 중인 한 건/한 묶음까지만 마친 뒤 멈춥니다. 이미 저장한 매물은 유지됩니다."
    );
  }

  function beginCollectorRun() {
    state.stopRequested = false;
    stopButton.disabled = false;
    stopButton.textContent = "안전중단";
  }

  function finishCollectorRun() {
    stopButton.disabled = true;
    stopButton.textContent = "안전중단";
  }

  function patchFetch() {
    if (window.fetch && window.fetch.__jsGongsilPatched) return;

    var wrappedFetch = async function (input, init) {
      var response = await originalFetch(input, init);
      if (state.active && isListRequest(input)) {
        captureListRequest(input, init, response.clone()).catch(function (error) {
          console.warn("[JS 공실박스] 목록 포착 실패", error);
        });
      }
      if (state.active && isDetailRequest(input)) {
        captureDetailRequest(input, init, response.clone()).catch(function (error) {
          console.warn("[JS 공실박스] 상세정보 포착 실패", error);
        });
      }
      return response;
    };
    wrappedFetch.__jsGongsilPatched = true;
    wrappedFetch.__jsGongsilOriginal = originalFetch;
    window.fetch = wrappedFetch;
  }

  function isListRequest(input) {
    var url = typeof input === "string"
      ? input
      : input && input.url
        ? input.url
        : "";
    return /\/api\/maps\/lists(?:\?|$)/i.test(url);
  }

  function isDetailRequest(input) {
    try {
      var url = new URL(requestUrl(input), location.href);
      return url.origin === location.origin && /^(?:\/api)?\/maps\/mmview\/?$/i.test(url.pathname);
    } catch (_) { return false; }
  }

  async function captureDetailRequest(input, init, response) {
    var source = "";
    if (init && typeof init.body === "string") {
      source = init.body;
    } else if (input && typeof input.clone === "function") {
      try {
        source = await input.clone().text();
      } catch (_) {}
    }
    if (!source) return;

    var body;
    var result;
    try {
      body = JSON.parse(source);
      result = await response.json();
    } catch (_) {
      return;
    }

    // Verify the same exact detail and successful signed-in response. A cached
    // member ID or a guest/error response cannot unlock contact collection.
    if (body && body.mid && body.guest === false && response.ok && result &&
        result.res === "success" && result.data && detailKey(result.data) === detailKey(body) &&
        text(body.bidx) && text(body.bfidx) && text(body.adidx) &&
        (result.data.floorinfo || result.data.bilinfo)) {
      state.detailAuth = {
        mid: body.mid,
        guest: false,
        endpoint: requestUrl(input) || "/maps/mmview",
        template: Object.assign({}, body, {guest: false})
      };
      state.detailAuthVerifiedAt = Date.now();
      saveDetailAuth(state.detailAuth);
      state.detailCache[detailKey(body)] = result.data;
    }
  }

  async function captureListRequest(input, init, response) {
    var text = "";

    if (init && typeof init.body === "string") {
      text = init.body;
    } else if (input && typeof input.clone === "function") {
      try {
        text = await input.clone().text();
      } catch (_) {}
    }

    if (!text) return;

    var body;
    var data;
    try {
      body = JSON.parse(text);
      data = await response.json();
    } catch (_) {
      return;
    }

    if (
      !body ||
      (!Array.isArray(body.bfidxs) && !Array.isArray(body.bidxs)) ||
      !data ||
      data.res !== "success"
    ) {
      return;
    }

    state.capture = {
      body: body,
      response: data
    };
    state.capturedAt = Date.now();
    showCapture(state.capture);
  }

  // Same conditions as gongsil-census-v95.js: with any of these on, the map is
  // not the full list and ended ads cannot be judged.
  function activePersonalFilters() {
    var capture = window.__JS_GONGSIL_SCOPE_CAPTURE_V1__ && window.__JS_GONGSIL_SCOPE_CAPTURE_V1__.capture;
    var body = capture && capture.body;
    var search = body && body.search;
    if (!search) return [];
    var names = [];
    if (body.isZzim || Array.isArray(search.sch_zzim) && search.sch_zzim.length) names.push("찜");
    if (search.MyActive) names.push("내광고");
    if (search.listmemoB || search.listmemoF) names.push("메모");
    return names;
  }

  function showScopeWarning(message) {
    var element = panel.querySelector('[data-role="scope-warning"]');
    if (!element) return;
    element.textContent = message || "";
    element.hidden = !message;
  }

  function personalFilterMessage(names) {
    return "공실박스에서 " + names.join("·") + " 필터를 꺼 주세요.\n" +
      "켜져 있으면 이미 내려간 광고를 찾을 수 없습니다. 필터를 끄고 지도에서 다시 전체 선택하세요.";
  }

  function showCapture(capture) {
    var personalFilters = activePersonalFilters();
    showScopeWarning(personalFilters.length ? personalFilterMessage(personalFilters) : "");
    var items = getListItems(capture.response);
    var selectedCount = getSelectedItemCount(capture);
    var foundCount = selectedCount || items.length;
    var countText = selectedCount
      ? "선택된 매물번호 " + selectedCount + "개"
      : "목록 " + items.length + "개";
    var limitText = selectedCount > MAX_ITEMS
      ? " · 1회 최대 " + MAX_ITEMS.toLocaleString("ko-KR") + "개"
      : "";
    var remainingCount = Math.max(0, selectedCount - items.length);
    var accumulationText = remainingCount
      ? "\n화면 밖 " + remainingCount.toLocaleString("ko-KR") +
        "개도 300개씩 나눠 누적 수집합니다."
      : "";

    setStatus(
      "선택 클러스터 합계 " + foundCount.toLocaleString("ko-KR") + "개",
      countText + " · 현재 화면 " + items.length + "개" + limitText +
      accumulationText +
      "\n수량을 확인한 뒤 아래 수집 버튼을 눌러주세요."
    );
    updateDashboard({
      found: foundCount,
      processed: 0,
      remaining: foundCount
    });
    setProgress(0, foundCount);
    saveButton.disabled = false;
    saveButton.textContent = selectedCount
      ? "전체 " + selectedCount.toLocaleString("ko-KR") + "개 분할 수집·저장"
      : "선택 클러스터 전체 저장";
  }

  async function collectAndSave(target) {
    if (state.busy) return;
    if (
      state.pendingSave &&
      Array.isArray(state.pendingSave.records) &&
      (state.pendingSave.records.length || state.pendingSave.metadata && state.pendingSave.metadata.manifestRegistered)
    ) {
      await resumePendingSave();
      return;
    }
    if (!state.capture) state.capture = emptyGongsilMapCapture();
    if (!state.capture) {
      alert("먼저 공실박스 지도에서 수집할 숫자 클러스터를 클릭해 주세요.");
      return;
    }

    // Manual runs only: hold the first click so the filter can be turned off.
    // A second click on the same selection still saves it.
    var personalFilters = activePersonalFilters();
    if (personalFilters.length && !state.collectionTradeType && state.filterWarnedCapture !== state.capture) {
      state.filterWarnedCapture = state.capture;
      showScopeWarning(personalFilterMessage(personalFilters));
      saveButton.textContent = "필터 켠 채로 저장";
      return;
    }

    state.busy = true;
    panel.querySelector('[data-role="diagnostics"]').hidden = true;
    beginCollectorRun();
    saveButton.disabled = true;
    state.dashboard = createEmptyDashboard();
    updateDashboard(state.dashboard);

    try {
      var selectedCount = getSelectedItemCount(state.capture);
      if (selectedCount > MAX_ITEMS) {
        throw new Error(
          "선택한 클러스터가 " + selectedCount.toLocaleString("ko-KR") +
          "개입니다. 공실박스 수집은 한 번에 최대 " +
          MAX_ITEMS.toLocaleString("ko-KR") +
          "개까지 가능합니다. 지도를 한 단계 확대해 나누어 수집해 주세요."
        );
      }

      setStatus("클러스터 전체 목록을 읽는 중입니다.", "잠시만 기다려 주세요.");
      var censusApiV95 = await loadCensusModuleV95();
      var censusStateV95 = censusApiV95
        ? await censusApiV95.prepare(state.capture, {fetch:originalFetch,market:state.collectionTradeType,stopped:function() {return state.stopRequested;}})
        : {census:null,issue:"전체 지도범위 확인 모듈 없음"};
      var censusLabelV95 = panel.querySelector('[data-role="census"]');
      if (censusLabelV95) censusLabelV95.textContent = censusStateV95.census
        ? "광고번호 전체대조 준비 · 기준범위 " + censusStateV95.census.ids.length.toLocaleString("ko-KR") + "건 · 주소/상세 저장 결과와 별도 확인"
        : "광고번호 비교 보류: " + censusStateV95.issue;
      showScopeWarning(censusStateV95.census ? "" : personalFilters.length ? personalFilterMessage(personalFilters)
        : "이번 수집은 내려간 광고를 확인하지 못합니다.\n" + censusStateV95.issue);
      var items = await loadAllCapturedItems(state.capture);

      if (state.stopRequested) {
        setStatus(
          "공실박스 안전중단 완료",
          "목록 확인 단계에서 중단했습니다. 기존 저장자료에는 영향이 없습니다."
        );
        return;
      }
      if (!items.length && !state.capture.emptyMapConfirmed) {
        throw new Error("선택한 클러스터에서 매물을 찾지 못했습니다.");
      }
      var listFailures = Array.isArray(state.listFailures)
        ? state.listFailures.slice()
        : [];
      var collectionTradeType = state.collectionTradeType;
      var providerItemCount = items.length;
      var providerSelectedCount = selectedCount;
      var providerObservedSourceIds = observedSourceIds(items);
      var providerObservedOffersV95 = observedOffers(items);
      var presenceScope = await capturedGongsilPresenceScope(state.capture, items);
      var completionProof = gongsilCompletionProof(state.capture, items, presenceScope, listFailures);
      if (collectionTradeType) {
        items = items.filter(function(item) { return getTradeOffers(item, null, collectionTradeType).length > 0; });
      }
      // Removing the opposite market does not invalidate the provider's complete
      // list. Presence is checked only for this run's explicit market and scope.
      var marketFiltered = providerItemCount !== items.length;
      if (marketFiltered) selectedCount = items.length + listFailures.length;
      var totalItemCount = Math.max(selectedCount, items.length);
      updateDashboard({
        found: totalItemCount,
        processed: listFailures.length,
        remaining: Math.max(0, totalItemCount - listFailures.length),
        failed: listFailures.length
      });
      setProgress(listFailures.length, totalItemCount);

      var collectorKey = getCollectorKey();
      var manifestTradeTypes = observedTradeTypes(items, collectionTradeType);
      var mixedTradeTypes = manifestTradeTypes.length > 1;
      var saveMetadata = {
        sessionId: createCollectionSessionId(),
        automationRunId: target && state.collectionTradeType ? target.automationRunId : undefined,
        automationTargetIndex: target && state.collectionTradeType ? target.automationTargetIndex : undefined,
        collectionTradeType: collectionTradeType,
        tradeType: collectionTradeType || (manifestTradeTypes.length === 1
          ? manifestTradeTypes[0]
          : detectTradeType()),
        scope: presenceScope
          ? "공실박스 동일 지도범위 전체목록"
          : "공실박스 선택클러스터",
        complete: isCompleteGongsilCapture(providerSelectedCount, providerItemCount, presenceScope) &&
          listFailures.length === 0,
        selectedCount: selectedCount,
        found: totalItemCount,
        manifestCount: items.length,
        rejectedCount: 0,
        listFailedCount: listFailures.length,
        listFailureReasons: listFailures.slice(0, 200),
        mixedTradeTypes: mixedTradeTypes,
        presenceScope: presenceScope,
        completionProof: completionProof,
        providerExpectedCount: providerSelectedCount,
        providerObservedSourceIds: providerObservedSourceIds,
        providerObservedOffersV95: providerObservedOffersV95,
        censusV95: censusStateV95.census,
        censusIssueV95: censusStateV95.issue,
        observedSourceIds: observedSourceIds(items),
        observedOffers: observedOffers(items, collectionTradeType),
        manifestRegistered: true
      };
      var classification = await classifyGongsilManifest(
        items,
        saveMetadata,
        collectorKey
      );
      /* 목록은 매번 전수 확인하되 상세·연락처는 신규/변경 또는 마지막 상세확인 후
       * 7일이 지난 원본만 갱신합니다. 같은 날 재수집의 중복 요청과 D1 쓰기를 줄입니다. */
      var detailItems = items.filter(function(item) {
        var id = recordSourceId(item);
        return classification.needs[id] || classification.refresh[id];
      });
      var unchangedItemCount = Math.max(0, items.length - detailItems.length);
      var detailBaseProcessed = listFailures.length + unchangedItemCount;
      updateDashboard({
        found: totalItemCount,
        processed: detailBaseProcessed,
        remaining: detailItems.length,
        duplicate: unchangedItemCount,
        detailedDuplicates: 0,
        skippedUnchanged: unchangedItemCount,
        failed: listFailures.length
      });
      setProgress(detailBaseProcessed, totalItemCount);

      if (detailItems.length && !state.migratedTransformItem) {
        await ensureDetailAuth();
      }

      setStatus(
        detailItems.length ? "매물별 상세정보·역할 연락처 확인 중" : "기존 매물 빠른 확인 완료",
        saveMetadata.complete
          ? "완전수집 목록 " + items.length + "개 · 신규·변경 또는 7일이 지난 연락처 " + detailItems.length + "개를 확인합니다."
          : "전체 " + items.length + "개 · 신규·변경 " + Object.keys(classification.needs).length +
            "개 · 기존 상세 재확인 " + Object.keys(classification.refresh).length + "개" +
            " (기한 도래 " + classification.refreshReasons.expired + " · 연락처 보류 " + classification.refreshReasons.contactDeferred + ")"
      );

      var transformed = [];
      var rejected = [];
      var contactDeferred = [];
      var addressMissingCount = 0;
      var completed = 0;
      var detailWaitStartedAt = Date.now();
      var detailWaitTimer = window.setInterval(function () {
        showGongsilDetailWait(completed, detailItems.length, detailWaitStartedAt);
      }, 1000);
      var transformWorker = state.migratedTransformItem || transformItem;
      // 공실박스 상세조회는 화면에서 한 건씩 여는 흐름을 기준으로 동작합니다.
      // 동시에 여러 건을 요청하면 정상 세션에서도 일부 상세 응답이 누락될 수 있습니다.
      var queueResult;
      try {
        queueResult = await mapWithConcurrency(detailItems, 1, async function (item) {
          if (state.stopRequested) return {stopped: true};
          var result;
          try {
            result = await transformWorker(item, state.capture.body);
          } catch (error) {
            if (error && error.code === "GONGSIL_DETAIL_AUTH") throw error;
            result = {
              ok: false,
              reason: error && error.message ? error.message : String(error)
            };
          }

          completed += 1;
          updateDashboard({
            found: totalItemCount,
            processed: detailBaseProcessed + completed,
            remaining: Math.max(0, detailItems.length - completed)
          });
          setProgress(detailBaseProcessed + completed, totalItemCount);
          if (completed === detailItems.length || completed % 5 === 0) {
            setStatus(
              "매물별 상세정보·역할 연락처 확인 중",
              completed + " / " + detailItems.length + "개 상세확인" +
              (saveMetadata.complete
                ? " · 최신 연락처 차등 갱신"
                : " · 기존 동일 " + classification.unchanged + "개는 생략")
            );
          }
          return result;
        });
      } finally {
        window.clearInterval(detailWaitTimer);
      }

      saveMetadata.rejectedDetails = [];
      queueResult.forEach(function (result, index) {
        if (result && result.ok) {
          transformed.push(result.record);
          if (Array.isArray(result.warnings) && result.warnings.length) {
            contactDeferred.push(result.warnings.join(" / "));
          }
        }
        else if (result && result.stopped) return;
        else {
          rejected.push(result && result.reason ? result.reason : "변환 실패");
          saveMetadata.rejectedDetails.push({
            sourceId: recordSourceId(detailItems[index]), stage: "필수정보",
            addressHold: result && result.rejectType === "address",
            message: result && result.reason ? result.reason : "변환 실패"
          });
          if (result && result.rejectType === "address") addressMissingCount += 1;
        }
      });
      if (!state.stopRequested && completed >= detailItems.length) {
        state.migratedTransformItem = null;
      }
      updateDashboard({
        contactDeferred: contactDeferred.length,
        addressMissing: addressMissingCount,
        requiredFieldExcluded: rejected.length - addressMissingCount
      });

      if (state.stopRequested) {
        setStatus(
          "공실박스 안전중단 완료",
          completed + "/" + detailItems.length +
          "개 상세확인 뒤 멈췄습니다. 상세조회 캐시는 유지되어 같은 화면에서 다시 실행하면 더 빠르게 이어집니다."
        );
        return;
      }
      // Even an all-excluded run must persist its terminal result and reasons.

      setStatus(
        "JS부동산 매물현황으로 전송 중입니다.",
        transformed.length + "개 저장 예정 · 연락처 보류 " + contactDeferred.length +
        "개 · 필수정보 제외 " + rejected.length + "개"
      );

      saveMetadata.rejectedCount = rejected.length;
      saveMetadata.addressMissingCount = addressMissingCount;
      saveMetadata.contactDeferredCount = contactDeferred.length;
      saveMetadata.warningCounts = reasonCounts(contactDeferred);
      saveMetadata.unchanged = unchangedItemCount;
      state.pendingSave = {
        records: transformed,
        metadata: saveMetadata,
        itemsLength: totalItemCount,
        rejectedReasons: rejected.slice(),
        selectedCount: selectedCount
      };

      updateDashboard({
        found: totalItemCount,
        processed: detailBaseProcessed + rejected.length,
        remaining: transformed.length,
        failed: listFailures.length
      });
      setProgress(
        detailBaseProcessed + rejected.length,
        totalItemCount
      );
      var result = await sendToAppsScript(transformed, saveMetadata, collectorKey);
      state.lastResult = result;
      if (!result || result.ok !== true) {
        if (
          result &&
          String(result.message || "").indexOf("승인되지 않은 요청") !== -1
        ) {
          try {
            localStorage.removeItem(COLLECTOR_KEY_STORAGE);
          } catch (_) {}
        }
        throw new Error(
          result && result.message
            ? result.message
            : "JS부동산 D1에서 저장 성공 응답을 받지 못했습니다."
        );
      }
      var message = result && result.message
        ? result.message
        : "공실박스 매물 전송을 완료했습니다.";
      message += saveMetadata.complete
        ? "\n목록 " + items.length + "개를 확인하고 매물 상세 " + detailItems.length + "개를 차등 갱신했습니다."
        : "\n전체 " + totalItemCount + "개 중 기존 동일 " +
          classification.unchanged + "개는 상세조회를 생략했습니다." +
          (listFailures.length
            ? " 목록조회 제외 " + listFailures.length + "개는 다음 수집 때 다시 확인합니다."
            : "");
      updateDashboard({
        found: totalItemCount,
        processed: totalItemCount,
        remaining: 0,
        created: result.created,
        newSourceAds: result.newSourceAds,
        newSourceAdsReported: result.newSourceAdsReported === true,
        merged: result.merged,
        updated: result.updated,
        conditionUpdated: result.conditionUpdated !== undefined ? result.conditionUpdated : result.updated,
        refreshed: result.refreshed,
        review: result.review,
        duplicate: Number(result.duplicate || 0) + unchangedItemCount,
        detailedDuplicates: result.detailedDuplicates !== undefined
          ? result.detailedDuplicates
          : result.duplicate,
        skippedUnchanged: unchangedItemCount,
        contactConfirmed: result.contactConfirmed,
        contactDeferred: result.contactDeferred,
        addressMissing: result.addressMissing,
        requiredFieldExcluded: result.requiredFieldExcluded,
        failed: result.failed
      });
      setProgress(totalItemCount, totalItemCount);

      setStatus(
        gongsilCompletionTitle(result, rejected.length),
        message + (result.stopped
          ? "\n이미 저장된 묶음은 유지되며 완전수집 판정은 실행하지 않았습니다."
          : "") + (rejected.length
            ? "\n필수정보 제외 " + rejected.length + "개\n" + rejectedSummary(rejected)
          : "") + (result.contactDeferred && result.contactCountsComplete && !result.failed
            ? "\n연락처 보류 " + result.contactDeferred + "개 · 매물은 정상 저장됨\n" +
              rejectedSummary(contactDeferred)
            : "")
      );
      showGongsilDiagnostics(saveMetadata, result);
      if (result.stopped) {
        saveButton.textContent = "저장 중단 지점부터 이어가기";
      } else {
        state.pendingSave = null;
        saveButton.textContent = "수집 완료 · 다시 수집 가능";
      }
    } catch (error) {
      console.error("[JS 공실박스] 수집 오류", error);
      if (state.stopRequested) {
        setStatus(
          "공실박스 안전중단 완료",
          "현재 처리 단위까지 마치고 중단했습니다. 기존 저장자료에는 영향이 없습니다."
        );
        saveButton.textContent = "다시 이어서 수집";
      } else if (error.code === "GONGSIL_DETAIL_AUTH") {
        state.lastResult = {ok: false, code: error.code};
        setStatus("공실박스 상세 연락처 연결 필요", error.message);
        saveButton.textContent = "상세 연결 후 다시 수집";
      } else if (error.isGongsilResultPending) {
        setStatus("저장 결과 확인 대기", "현재 요청번호와 저장 지점을 보존했습니다. 결과 확인 전에는 새 묶음을 전송하지 않습니다.");
        saveButton.textContent = "기존 저장 결과 다시 확인";
      } else {
        updateDashboard({failed: Number(state.dashboard.failed || 0) + 1});
        setStatus(
          "수집 중 오류가 발생했습니다.",
          error && error.message ? error.message : String(error)
        );
        saveButton.textContent = "다시 시도";
      }
    } finally {
      state.busy = false;
      saveButton.disabled = false;
      finishCollectorRun();
    }
  }

  async function loadCensusModuleV95() {
    if (window.JSGongsilCensusV95) return window.JSGongsilCensusV95;
    // Older in-memory extension manifests can still load the new collector.
    // Only fetch this tiny dependency on an actual collection, never on the
    // main map startup or by replacing a running collector.
    return new Promise(function(resolve) {
      var script = document.createElement("script"), done = false;
      script.charset = "utf-8";
      var timer = window.setTimeout(function() {finish();},8000);
      function finish() {
        if (done) return;done=true;window.clearTimeout(timer);
        resolve(window.JSGongsilCensusV95 || null);
      }
      script.src = "https://js-map.com/js/gongsil-census-v95.js?v=95";
      script.onload = finish;script.onerror = finish;
      (document.head || document.documentElement).appendChild(script);
    });
  }

  async function resumePendingSave() {
    var pending = state.pendingSave;
    if (
      state.busy ||
      !pending ||
      !Array.isArray(pending.records) ||
      (!pending.records.length && !(pending.metadata && pending.metadata.manifestRegistered))
    ) {
      return;
    }

    state.busy = true;
    beginCollectorRun();
    saveButton.disabled = true;

    var savedProgress = pending.records.length ? getSavedProgressForRecords(pending.records) : null;
    var savedOffset = savedProgress
      ? Math.max(
        0,
        Math.min(Number(savedProgress.offset) || 0, pending.records.length)
      )
      : 0;
    var rejected = Array.isArray(pending.rejectedReasons)
      ? pending.rejectedReasons
      : [];
    var itemsLength = Number(pending.itemsLength) ||
      pending.records.length + rejected.length;

    state.dashboard = createEmptyDashboard();
    updateDashboard({
      found: itemsLength,
      processed: savedOffset,
      remaining: Math.max(0, pending.records.length - savedOffset),
      created: savedProgress && savedProgress.totals
        ? savedProgress.totals.created
        : 0,
      merged: savedProgress && savedProgress.totals
        ? savedProgress.totals.merged
        : 0,
      updated: savedProgress && savedProgress.totals
        ? savedProgress.totals.updated
        : 0,
      conditionUpdated: savedProgress && savedProgress.totals
        ? (savedProgress.totals.conditionUpdated !== undefined
          ? savedProgress.totals.conditionUpdated
          : savedProgress.totals.updated)
        : 0,
      refreshed: savedProgress && savedProgress.totals
        ? savedProgress.totals.refreshed
        : 0,
      review: savedProgress && savedProgress.totals
        ? savedProgress.totals.review
        : 0,
      duplicate: savedProgress && savedProgress.totals
        ? Number(savedProgress.totals.duplicate || 0) +
          Number(pending.metadata && pending.metadata.unchanged || 0)
        : Number(pending.metadata && pending.metadata.unchanged || 0),
      detailedDuplicates: savedProgress && savedProgress.totals
        ? savedProgress.totals.duplicate
        : 0,
      skippedUnchanged: Number(
        pending.metadata && pending.metadata.unchanged || 0
      ),
      contactConfirmed: Number(savedProgress && savedProgress.totals && savedProgress.totals.contactConfirmed || 0),
      contactDeferred: Number(savedProgress && savedProgress.totals && savedProgress.totals.contactDeferred || 0),
      addressMissing: Number(pending.metadata && pending.metadata.addressMissingCount || 0) +
        Number(savedProgress && savedProgress.totals && savedProgress.totals.addressMissing || 0),
      requiredFieldExcluded: Math.max(0, rejected.length - Number(pending.metadata && pending.metadata.addressMissingCount || 0)),
      failed: savedProgress && savedProgress.totals
        ? Math.max(0, Number(savedProgress.totals.failed || 0) - Number(savedProgress.totals.addressMissing || 0))
        : 0
    });
    setProgress(savedOffset, pending.records.length);
    setStatus(
      "저장 중단 지점부터 이어갑니다.",
      savedOffset.toLocaleString("ko-KR") + "개 저장 완료 · 남은 " +
      Math.max(0, pending.records.length - savedOffset).toLocaleString("ko-KR") +
      "개만 계속 저장합니다.\n목록과 상세정보는 다시 조회하지 않습니다."
    );

    try {
      var result = await sendToAppsScript(
        pending.records,
        pending.metadata || {}
      );
      state.lastResult = result;
      if (!result || result.ok !== true) {
        throw new Error(
          result && result.message
            ? result.message
            : "JS부동산 D1에서 저장 성공 응답을 받지 못했습니다."
        );
      }

      var message = result.message || "공실박스 매물 전송을 완료했습니다.";
      updateDashboard({
        found: itemsLength,
        processed: itemsLength,
        remaining: 0,
        created: result.created,
        newSourceAds: result.newSourceAds,
        newSourceAdsReported: result.newSourceAdsReported === true,
        merged: result.merged,
        updated: result.updated,
        conditionUpdated: result.conditionUpdated !== undefined ? result.conditionUpdated : result.updated,
        refreshed: result.refreshed,
        review: result.review,
        duplicate: Number(result.duplicate || 0) +
          Number(pending.metadata && pending.metadata.unchanged || 0),
        detailedDuplicates: result.detailedDuplicates !== undefined
          ? result.detailedDuplicates
          : result.duplicate,
        skippedUnchanged: result.skippedUnchanged !== undefined
          ? result.skippedUnchanged
          : Number(pending.metadata && pending.metadata.unchanged || 0),
        contactConfirmed: result.contactConfirmed,
        contactDeferred: result.contactDeferred,
        addressMissing: result.addressMissing,
        requiredFieldExcluded: result.requiredFieldExcluded,
        failed: result.failed
      });
      setProgress(itemsLength, itemsLength);
      setStatus(
        gongsilCompletionTitle(result, rejected.length),
        message + (result.stopped
          ? "\n이미 저장된 묶음은 유지되며 완전수집 판정은 실행하지 않았습니다."
          : "") + (rejected.length
            ? "\n필수정보 제외 " + rejected.length + "개\n" +
              rejectedSummary(rejected)
            : "")
      );

      showGongsilDiagnostics(pending.metadata, result);
      if (result.stopped) {
        saveButton.textContent = "저장 중단 지점부터 이어가기";
      } else {
        state.pendingSave = null;
        saveButton.textContent = "수집 완료 · 다시 수집 가능";
      }
    } catch (error) {
      console.error("[JS 공실박스] 저장 이어가기 오류", error);
      if (!error.isGongsilResultPending) updateDashboard({failed: Number(state.dashboard.failed || 0) + 1});
      setStatus(
        error.isGongsilResultPending ? "저장 결과 확인 대기" : "저장 연결이 아직 복구되지 않았습니다.",
        (error && error.message ? error.message : String(error)) +
        "\n다시 누르면 현재 저장 지점부터 계속합니다."
      );
      saveButton.textContent = "저장 중단 지점부터 다시 시도";
    } finally {
      state.busy = false;
      saveButton.disabled = false;
      finishCollectorRun();
    }
  }

  async function loadAllCapturedItems(capture) {
    state.listFailures = [];
    var byId = {};
    addItems(byId, getListItems(capture.response));
    var selectedCount = getSelectedItemCount(capture);

    if (selectedCount > MAX_ITEMS) {
      throw new Error(
        "선택한 매물이 1회 최대 수집 한도 " +
        MAX_ITEMS.toLocaleString("ko-KR") + "개를 초과했습니다."
      );
    }

    if (Object.keys(byId).length > MAX_ITEMS) {
      throw new Error(
        "공실박스 목록 응답이 1회 최대 수집 한도 " +
        MAX_ITEMS.toLocaleString("ko-KR") + "개를 초과했습니다."
      );
    }

    /*
     * 큰 클러스터는 mxline을 키워도 공실박스가 약 400개까지만
     * 반환합니다. 선택된 bfidx/bidx 자체를 300개씩 분할해서
     * 각각 조회한 다음 매물번호 기준으로 합칩니다.
     */
    if (selectedCount && Object.keys(byId).length < selectedCount) {
      await loadSelectedItemsInChunks(capture, byId, selectedCount);
      if (state.stopRequested) {
        return Object.keys(byId).map(function(key) { return byId[key]; });
      }
      return validateCapturedItems(byId, selectedCount);
    }

    if (!capture.response.more) {
      return validateCapturedItems(byId, selectedCount);
    }

    var targetLimit = selectedCount > 0
      ? Math.min(selectedCount, MAX_ITEMS)
      : MAX_ITEMS;
    var sizes = unique([500, 1000, 2000, targetLimit, MAX_ITEMS])
      .map(Number)
      .filter(function (size) {
        return size > Object.keys(byId).length && size <= targetLimit;
      })
      .sort(function (a, b) { return a - b; });

    var hasMore = Boolean(capture.response.more);
    for (var index = 0; index < sizes.length; index += 1) {
      if (state.stopRequested) break;
      var body = Object.assign({}, capture.body, {
        mxline: sizes[index],
        key: Number(capture.body.key || 0) + index + 101
      });
      var response = await originalFetch("/api/maps/lists", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      var data = await response.json();
      if (state.stopRequested) break;

      if (!data || data.res !== "success") {
        throw new Error(data && data.message ? data.message : "공실박스 목록 조회에 실패했습니다.");
      }

      hasMore = Boolean(data.more);
      addItems(byId, getListItems(data));
      if (Object.keys(byId).length > MAX_ITEMS) {
        throw new Error(
          "공실박스 목록이 1회 최대 수집 한도 " +
          MAX_ITEMS.toLocaleString("ko-KR") + "개를 초과했습니다."
        );
      }
      setStatus(
        "클러스터 전체 목록을 읽는 중입니다.",
        Object.keys(byId).length.toLocaleString("ko-KR") +
        " / " + (selectedCount || targetLimit).toLocaleString("ko-KR") + "개 확인"
      );

      if (!data.more || (selectedCount && Object.keys(byId).length >= selectedCount)) break;
    }

    if (!selectedCount && hasMore) {
      throw new Error(
        "선택한 클러스터가 1회 최대 수집 한도 " +
        MAX_ITEMS.toLocaleString("ko-KR") +
        "개를 초과했습니다. 지도를 확대해 나누어 수집해 주세요."
      );
    }
    if (state.stopRequested) {
      return Object.keys(byId).map(function(key) { return byId[key]; });
    }
    return validateCapturedItems(byId, selectedCount);
  }

  async function loadSelectedItemsInChunks(capture, byId, selectedCount) {
    var sourceBody = (capture && capture.body) || {};
    var bfidxs = Array.isArray(sourceBody.bfidxs) ? sourceBody.bfidxs : [];
    var bidxs = Array.isArray(sourceBody.bidxs) ? sourceBody.bidxs : [];
    var primaryName = bfidxs.length ? "bfidxs" : "bidxs";
    var primaryValues = primaryName === "bfidxs" ? bfidxs : bidxs;
    var secondaryName = primaryName === "bfidxs" ? "bidxs" : "bfidxs";
    var secondaryValues = secondaryName === "bfidxs" ? bfidxs : bidxs;
    var entries = [];
    var secondaryRequestValues = [];
    var seen = Object.create(null);
    var secondarySeen = Object.create(null);

    primaryValues.forEach(function (value, index) {
      var id = String(value == null ? "" : value).trim();
      if (!id || seen[id]) return;
      seen[id] = true;
      if (byId[id]) return;
      entries.push({
        value: value
      });
    });

    /*
     * Gongsilbox does not treat bfidxs and bidxs as parallel arrays. A floor
     * cluster can contain a different number of building IDs, and the list
     * endpoint needs the complete building-ID context even while bfidxs are
     * requested in chunks. Clearing or slicing bidxs made large clusters stop
     * at the 20 rows already rendered on screen.
     */
    secondaryValues.forEach(function (value) {
      var id = String(value == null ? "" : value).trim();
      if (!id || secondarySeen[id]) return;
      secondarySeen[id] = true;
      secondaryRequestValues.push(value);
    });

    if (!entries.length) return;

    for (var offset = 0; offset < entries.length; offset += LIST_REQUEST_CHUNK_SIZE) {
      if (state.stopRequested) break;
      var chunk = entries.slice(offset, offset + LIST_REQUEST_CHUNK_SIZE);
      var filteredItems = await loadSelectedChunkWithFallback({
        sourceBody: sourceBody,
        primaryName: primaryName,
        secondaryName: secondaryName,
        secondaryRequestValues: secondaryRequestValues,
        entries: chunk,
        keySeed: Number(sourceBody.key || 0) +
          Math.floor(offset / LIST_REQUEST_CHUNK_SIZE) + 1001,
        selectedCount: selectedCount
      });
      if (state.stopRequested) break;
      addItems(byId, filteredItems);

      if (Object.keys(byId).length > MAX_ITEMS) {
        throw new Error(
          "공실박스 목록이 1회 최대 수집 한도 " +
          MAX_ITEMS.toLocaleString("ko-KR") + "개를 초과했습니다."
        );
      }

      setStatus(
        "클러스터 전체 목록을 나눠 읽는 중입니다.",
        Math.min(offset + chunk.length, entries.length).toLocaleString("ko-KR") +
        " / " + selectedCount.toLocaleString("ko-KR") + "개 요청 · " +
        Object.keys(byId).length.toLocaleString("ko-KR") + "개 확인"
      );
    }
  }

  async function loadSelectedChunkWithFallback(options) {
    var entries = Array.isArray(options.entries) ? options.entries : [];
    if (!entries.length || state.stopRequested) return [];

    var requestBody = Object.assign({}, options.sourceBody, {
      // The endpoint caps one response at 400. Leave headroom because the
      // complete secondary context can add a few related rows.
      mxline: 400,
      key: Number(options.keySeed || 0)
    });
    requestBody[options.primaryName] = entries.map(function (entry) {
      return entry.value;
    });
    requestBody[options.secondaryName] = options.secondaryRequestValues.slice();

    try {
      var data = await fetchGongsilListWithRetry(
        requestBody,
        entries.length.toLocaleString("ko-KR") + "개 목록 조회"
      );
      var chunkIds = Object.create(null);
      entries.forEach(function (entry) {
        chunkIds[String(entry.value)] = true;
      });
      var filteredItems = getListItems(data).filter(function (item) {
        return itemMatchesPrimaryId(item, options.primaryName, chunkIds);
      });
      var returnedIds = Object.create(null);
      filteredItems.forEach(function (item) {
        var aliases = options.primaryName === "bfidxs"
          ? ["Bfidx", "bfidx", "BfIdx"]
          : ["Bidx", "bidx", "BIdx"];
        var id = text(pick(item, aliases));
        if (id) returnedIds[id] = true;
      });
      var missingEntries = entries.filter(function (entry) {
        return !returnedIds[String(entry.value)];
      });
      if (!missingEntries.length) return filteredItems;
      if (entries.length === 1) {
        var missingId = String(entries[0].value == null ? "" : entries[0].value);
        state.listFailures.push({
          sourceId: missingId,
          message: "공실박스 목록 응답에 선택 매물이 없음"
        });
        setStatus(
          "목록에서 사라진 매물 1건을 분리했습니다.",
          "매물번호 " + (missingId || "확인 불가") +
          "은 다음 수집 때 다시 확인하고, 나머지 목록은 계속 읽습니다.\n" +
          "기존 매물은 숨기지 않습니다."
        );
        return filteredItems;
      }
      if (missingEntries.length === entries.length) {
        var missingMiddle = Math.ceil(entries.length / 2);
        var missingLeft = await loadSelectedChunkWithFallback(Object.assign({}, options, {
          entries: entries.slice(0, missingMiddle),
          keySeed: Number(options.keySeed || 0) * 2 + 3
        }));
        var missingRight = await loadSelectedChunkWithFallback(Object.assign({}, options, {
          entries: entries.slice(missingMiddle),
          keySeed: Number(options.keySeed || 0) * 2 + 4
        }));
        return missingLeft.concat(missingRight);
      }
      var recoveredMissing = await loadSelectedChunkWithFallback(Object.assign({}, options, {
        entries: missingEntries,
        keySeed: Number(options.keySeed || 0) * 2 + 3
      }));
      return filteredItems.concat(recoveredMissing);
    } catch (error) {
      if (state.stopRequested) throw error;
      if (entries.length === 1) {
        var failedId = String(entries[0].value == null ? "" : entries[0].value);
        state.listFailures.push({
          sourceId: failedId,
          message: error && error.message ? error.message : String(error)
        });
        setStatus(
          "응답하지 않는 매물 1건을 분리했습니다.",
          "매물번호 " + (failedId || "확인 불가") +
          "은 다음 수집 때 다시 확인하고, 나머지 목록은 계속 읽습니다.\n" +
          "기존 매물은 숨기지 않습니다."
        );
        return [];
      }

      var middle = Math.ceil(entries.length / 2);
      setStatus(
        "공실박스 목록을 더 작은 묶음으로 복구 중입니다.",
        entries.length.toLocaleString("ko-KR") +
        "개 요청이 반복 실패해 " + middle.toLocaleString("ko-KR") +
        "개 이하로 나눠 자동 재시도합니다.\n창을 닫지 않아도 계속 진행됩니다."
      );
      var leftOptions = Object.assign({}, options, {
        entries: entries.slice(0, middle),
        keySeed: Number(options.keySeed || 0) * 2 + 1
      });
      var rightOptions = Object.assign({}, options, {
        entries: entries.slice(middle),
        keySeed: Number(options.keySeed || 0) * 2 + 2
      });
      var left = await loadSelectedChunkWithFallback(leftOptions);
      var right = await loadSelectedChunkWithFallback(rightOptions);
      return left.concat(right);
    }
  }

  async function fetchGongsilListWithRetry(requestBody, label) {
    var lastError = null;
    for (var attempt = 0; attempt < LIST_RETRY_DELAYS.length; attempt += 1) {
      if (state.stopRequested) throw new Error("사용자 안전중단");
      if (LIST_RETRY_DELAYS[attempt]) await delay(LIST_RETRY_DELAYS[attempt]);
      try {
        var response = await originalFetch("/api/maps/lists", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(requestBody)
        });
        if (!response || (response.ok === false && response.status)) {
          throw new Error("공실박스 목록 HTTP " + Number(response && response.status || 0));
        }
        var data = await response.json();
        if (!data || data.res !== "success") {
          throw new Error(
            data && data.message
              ? data.message
              : "공실박스 분할 목록 조회에 실패했습니다."
          );
        }
        return data;
      } catch (error) {
        lastError = error;
        if (attempt + 1 < LIST_RETRY_DELAYS.length) {
          setStatus(
            "공실박스 목록 연결을 자동 복구 중입니다.",
            (label || "목록 조회") + " · 재시도 " +
            (attempt + 1) + "/" + (LIST_RETRY_DELAYS.length - 1) +
            "\n창을 닫지 않아도 자동으로 다시 연결합니다."
          );
        }
      }
    }
    throw lastError || new Error("공실박스 분할 목록 조회에 실패했습니다.");
  }

  function itemMatchesPrimaryId(item, primaryName, idSet) {
    var aliases = primaryName === "bfidxs"
      ? ["Bfidx", "bfidx", "BfIdx"]
      : ["Bidx", "bidx", "BIdx"];
    var id = text(pick(item, aliases));
    return Boolean(id && idSet[id]);
  }

  function getSelectedItemCount(capture) {
    var body = ((capture || {}).body || {});
    var selectedIds = Array.isArray(body.bfidxs) && body.bfidxs.length
      ? body.bfidxs
      : (Array.isArray(body.bidxs) ? body.bidxs : []);

    return unique(selectedIds.map(String)).length;
  }

  function isCompleteGongsilCapture(selectedCount, capturedCount, presenceScope) {
    selectedCount = Number(selectedCount) || 0;
    capturedCount = Number(capturedCount) || 0;
    // A count threshold never proves coverage. Only the verified map-ID union
    // can establish a baseline or prove absence, including a genuine empty map.
    return Boolean(presenceScope) && selectedCount >= 0 && capturedCount === selectedCount;
  }

  function validateCapturedItems(byId, selectedCount) {
    var keys = Object.keys(byId);
    if (keys.length > MAX_ITEMS) {
      throw new Error(
        "공실박스 목록이 1회 최대 수집 한도 " +
        MAX_ITEMS.toLocaleString("ko-KR") + "개를 초과했습니다."
      );
    }
    var missingCount = selectedCount ? Math.max(0, selectedCount - keys.length) : 0;
    var isolatedFailures = Array.isArray(state.listFailures)
      ? state.listFailures.length
      : 0;
    if (missingCount > isolatedFailures) {
      throw new Error(
        "선택 매물 " + selectedCount.toLocaleString("ko-KR") +
        "개 중 " + keys.length.toLocaleString("ko-KR") +
        "개만 확인되어 저장을 중단했습니다. 클러스터를 다시 누른 뒤 재시도해 주세요."
      );
    }
    return keys.map(function (key) { return byId[key]; });
  }

  function detailAuthError() {
    var error = new Error("공실박스 상세 연락처 연결을 확인하지 못해 매물 저장을 시작하지 않았습니다. 이 수집 탭에서 로그인한 뒤 매물의 층·호실 상세를 열고 다시 수집해 주세요.");
    error.code = "GONGSIL_DETAIL_AUTH";
    return error;
  }

  function visibleDetailControl(selector) {
    return Array.from(document.querySelectorAll(selector)).find(function (element) {
      if (panel.contains(element) || element.disabled || !element.getClientRects().length) return false;
      var style = getComputedStyle(element);
      return style.visibility === "visible" && style.display !== "none";
    });
  }

  async function ensureDetailAuth() {
    if (state.detailAuth && state.detailAuth.mid && state.detailAuth.guest !== true &&
        state.detailAuthVerifiedAt > 0 && Date.now() - state.detailAuthVerifiedAt < 60000) {
      return state.detailAuth;
    }
    state.detailAuth = null;
    state.detailAuthVerifiedAt = 0;
    state.detailCache = {};
    saveDetailAuth(null);

    setStatus(
      "공실박스 상세 연락처 연결 확인 중",
      "선택한 목록의 매물 상세를 열어 연락처 연결을 확인합니다. 로그인 안내가 보이면 이 수집 탭에서 로그인한 뒤 다시 수집해 주세요."
    );
    saveButton.textContent = "상세창 연결 대기 중";

    var opened = false;
    var closeSelector = 'button[aria-label="닫기"]';
    for (var attempt = 0; attempt < 60; attempt += 1) {
      if (state.stopRequested) {
        throw new Error("사용자 안전중단");
      }
      if (state.detailAuthVerifiedAt && state.detailAuth) {
        if (opened) visibleDetailControl(closeSelector)?.click();
        return state.detailAuth;
      }
      // This is the provider's ordinary detail button, not its paid TEL search.
      if (!opened && !visibleDetailControl(closeSelector)) {
        var button = visibleDetailControl('button:has(img[alt="매물상세 - 카카오톡 공유"])');
        if (button) { opened = true; button.click(); }
      }
      await delay(250);
    }
    throw detailAuthError();
  }

  function delay(milliseconds) {
    return new Promise(function (resolve) {
      setTimeout(resolve, milliseconds);
    });
  }

  function addItems(target, items) {
    items.forEach(function (item, index) {
      var id = text(pick(item, ["Bfidx", "bfidx", "BfIdx", "id"]));
      if (!id) id = "row-" + index + "-" + JSON.stringify(item).slice(0, 100);
      target[id] = item;
    });
  }

  function getListItems(data) {
    if (!data) return [];
    if (Array.isArray(data.datas)) return data.datas;
    if (data.datas && Array.isArray(data.datas.res)) return data.datas.res;
    if (Array.isArray(data.data)) return data.data;
    return [];
  }

  async function transformItem(item, requestBody) {
    var requestId = text(requestBody.reqsID);
    var addressData = await decryptAddressData(item, requestId);
    var address = buildLotAddress(item, addressData);

    if (!address || !/\d/.test(address)) {
      return { ok: false, reason: "지번주소 없음", rejectType: "address" };
    }

    var terms = getTradeTerms(item, null, state.collectionTradeType);
    if (!terms) {
      return { ok: false, reason: "거래조건 없음", rejectType: "trade" };
    }

    var detail = {};
    var warnings = [];
    try {
      detail = await fetchDetailData(item);
    } catch (detailError) {
      if (detailError && detailError.code === "GONGSIL_DETAIL_AUTH") throw detailError;
      warnings.push(detailError && detailError.message
        ? detailError.message
        : String(detailError || "상세정보 조회 실패"));
    }
    // Current typed detail money wins over old numeric columns in the list.
    terms = getTradeTerms(item, detail, state.collectionTradeType);
    if (!terms) return { ok: false, reason: "실제 광고된 매매·월세 조건 없음", rejectType: "trade" };
    /*
     * 공실박스 원본매물의 연락처는 역할까지 확인된 경우에만 저장합니다.
     * 상세조회·역할 확인이 실패해도 주소와 임대조건이 확인된 매물은 저장하되,
     * preserveContacts를 전달해 기존 번호가 빈 목록으로 덮이지 않게 합니다.
     */
    var phones = {
      landlordPrimary: "",
      tenantPrimary: "",
      extraMemo: [],
      contacts: []
    };
    if (!warnings.length) {
      try {
        phones = await collectPhones(item, requestBody, addressData, detail);
      } catch (contactError) {
        warnings.push(contactError && contactError.message
          ? contactError.message
          : String(contactError || "연락처 확인 실패"));
      }
    }
    var imageUrls = collectMediaUrls(item, detail);
    var memo = buildMemo(item);
    var pyeong = getPyeong(item);
    var values = [
      getBuildingName(item),
      address,
      terms.tradeType === "sale" && /건물통|통건물|건물전체/.test(text(item.TypeView || item.ViewType)) ? "전체"
        : terms.saleCategory === "land" ? "" : getRoom(item),
      getPropertyType(item),
      terms.deposit,
      terms.rent,
      getManagementFee(item),
      getPremium(item),
      pyeong,
      phones.landlordPrimary,
      phones.tenantPrimary,
      memo,
      "",
      "",
      "공실박스"
    ];

    var detailBuilding = detail && detail.bilinfo || {};
    var latitude = numberValue(pick(detailBuilding, ["mapy", "Mapy", "latitude", "lat"])) ||
      numberValue(pick(item, ["SMapy", "sMapy", "Mapy", "mapy", "Latitude", "latitude", "lat"]));
    var longitude = numberValue(pick(detailBuilding, ["mapx", "Mapx", "longitude", "lng"])) ||
      numberValue(pick(item, ["SMapx", "sMapx", "Mapx", "mapx", "Longitude", "longitude", "lng"]));
    var record = {
      externalId: text(pick(item, ["Bfidx", "bfidx", "BfIdx"])),
      sourceFloor: getGongsilSourceFloor(item),
      sourceRoom: text(pick(item, ["Ho", "BfHo", "Room", "Honame"])),
      listSnapshot: gongsilListSnapshot(item),
      primaryImage: imageUrls[0] || "",
      imageUrls: imageUrls,
      raw: { list: item, detail: detail },
      roadAddress: text(addressData && addressData.road),
      latitude: latitude || null,
      longitude: longitude || null,
      values: values
    };
    record.tradeType = terms.tradeType;
    if (state.collectionTradeType) record.collectionTradeType = state.collectionTradeType;
    record.saleCategory = terms.saleCategory || "";
    record.salePrice = terms.salePrice == null ? null : terms.salePrice;
    if (warnings.length) {
      record.preserveContacts = true;
      record.contactCaptureStatus = "deferred";
      if (warnings.includes("연락처 형식 확인 필요")) record.contactUnavailable = true;
      record.collectionWarnings = warnings.slice(0, 5);
    } else {
      record.contactList = phones.contacts;
    }

    return {
      ok: true,
      record: record,
      warnings: warnings
    };
  }

  function collectMediaUrls() {
    var urls = [];
    var seen = Object.create(null);
    var imageKey = /(?:image|images|photo|photos|thumbnail|thumb|picture|pictures|media)/i;
    var gongsilPhotoRoot = "https://file1.gongsilbox.com/file/land_photo/";
    function normalizedPhotoUrl(value, key) {
      var url = text(value);
      if (!url) return "";
      if (/^https:\/\//i.test(url)) return url;
      if (!imageKey.test(key || "")) return "";
      url = url.replace(/^\/+/, "");
      url = url.replace(/^(?:https?:\/\/)?(?:file1\.)?gongsilbox\.com\/file\/land_photo\//i, "");
      if (!url || /(?:^|\/)\.\.(?:\/|$)/.test(url) || /\\/.test(url)) return "";
      if (!/\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(url)) return "";
      return gongsilPhotoRoot + url;
    }
    function add(value, key) {
      var url = normalizedPhotoUrl(value, key);
      if (!url || seen[url]) return;
      if (!/\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(url) &&
          !/(?:image|photo|thumb|cdn|gongsil)/i.test(url)) return;
      seen[url] = true;
      urls.push(url);
    }
    function walk(value, key, depth) {
      if (value == null || depth > 5) return;
      if (typeof value === "string") {
        if (imageKey.test(key || "") || /^https?:\/\//i.test(value)) add(value, key);
        return;
      }
      if (Array.isArray(value)) {
        value.slice(0, 40).forEach(function(entry) { walk(entry, key, depth + 1); });
        return;
      }
      if (typeof value !== "object") return;
      Object.keys(value).slice(0, 100).forEach(function(childKey) {
        if (imageKey.test(childKey) || depth < 3) walk(value[childKey], childKey, depth + 1);
      });
    }
    Array.prototype.slice.call(arguments).forEach(function(value) { walk(value, "", 0); });
    return urls.slice(0, 30);
  }

  async function decryptAddressData(item, requestId) {
    return {
      addr: await decryptText(pick(item, ["Addr", "addr"]), requestId),
      road: await decryptText(pick(item, ["AddrRoad", "addrRoad"]), requestId),
      bun1: await decryptText(pick(item, ["AddrBun1", "addrBun1"]), requestId),
      bun2: await decryptText(pick(item, ["AddrBun2", "addrBun2"]), requestId)
    };
  }

  async function decryptText(value, requestId) {
    var source = text(value);
    if (!source || !requestId) return source;
    if (/[\u3131-\uD79D]/.test(source) && !/^[0-9a-f]+$/i.test(source)) return source;

    try {
      var payload = decodeCipher(source);
      if (payload.length < 29) return source;

      var keyBytes = new Uint8Array(32);
      var encodedKey = new TextEncoder().encode(requestId);
      keyBytes.set(encodedKey.slice(0, 32));
      var cryptoKey = await crypto.subtle.importKey(
        "raw",
        keyBytes,
        { name: "AES-GCM" },
        false,
        ["decrypt"]
      );
      var plain = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: payload.slice(0, 12)
        },
        cryptoKey,
        payload.slice(12)
      );
      return new TextDecoder().decode(plain);
    } catch (_) {
      return source;
    }
  }

  function decodeCipher(source) {
    if (/^[0-9a-f]+$/i.test(source) && source.length % 2 === 0) {
      var hex = new Uint8Array(source.length / 2);
      for (var index = 0; index < hex.length; index += 1) {
        hex[index] = parseInt(source.slice(index * 2, index * 2 + 2), 16);
      }
      return hex;
    }

    var binary = atob(source.replace(/-/g, "+").replace(/_/g, "/"));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function buildLotAddress(item, decrypted) {
    var full = cleanAddress(decrypted.addr);
    var province = text(pick(item, ["AddrDo", "Do", "addrdo"]));
    var city = text(pick(item, ["AddrSi", "AddrCity", "City", "addrcity"]));
    var dong = text(pick(item, ["AddrDong", "Dong", "addrdong"]));
    var lee = text(pick(item, ["AddrLee", "Lee", "addrlee"]));
    var district = getDistrict(item, city);

    if (full && /\d/.test(full) && !/로|길\s*\d/.test(full)) {
      if (district && !/(?:^|\s)[가-힣]+구(?:\s|$)/.test(full)) {
        full = district + " " + full;
      }
      return cleanAddress(full);
    }

    var mountain = truthy(pick(item, ["AddrSan", "San", "addrsan"])) ? "산 " : "";
    var bun1 = text(decrypted.bun1).replace(/[^0-9]/g, "");
    var bun2 = text(decrypted.bun2).replace(/[^0-9]/g, "");
    var number = bun1 ? mountain + bun1 + (bun2 && bun2 !== "0" ? "-" + bun2 : "") : "";
    var composed = [province, city, dong, lee, number].filter(Boolean).join(" ");
    composed = cleanAddress(composed);

    if (composed && /\d/.test(composed)) return composed;
    if (full && /\d/.test(full)) return full;
    return "";
  }

  function getDistrict(item, city) {
    var candidates = [
      city,
      pick(item, ["AddrCity", "City", "addrcity"]),
      pick(item, ["AddrSi", "Si", "addrsi"]),
      pick(item, ["Sigungu", "Gu", "District"])
    ].map(text);

    for (var index = 0; index < candidates.length; index += 1) {
      var match = candidates[index].match(/(?:^|\s)([가-힣]+구)(?:\s|$)/);
      if (match) return match[1];
    }
    return "";
  }

  function cleanAddress(value) {
    return text(value)
      .replace(/대전광역시|대전시/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function gongsilAdvertisedOffers(list = {}, detail = {}) {
    // Kept identical in server and bookmarklet; covered by parity tests.
    const clean = value => String(value ?? "").trim();
    const amount = value => {
      if (value == null || clean(value) === "" || typeof value === "boolean") return null;
      const n = Number(clean(value).replace(/,/g, ""));
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const first = (item, keys) => keys.map(key => amount(item?.[key])).find(n => n != null);
    const floor = detail?.floorinfo || {};
    const moneys = [floor.Moneys, floor.moneys, list.Moneys, list.moneys]
      .find(rows => Array.isArray(rows) && rows.length > 0);
    const label = clean(list.TradeType || list.tradeType || list.DealType).toLowerCase();
    const subtype = clean(floor.LndSubtype ?? list.Subtype ?? list.subtype)
      || ({ '매매': '1', sale: '1', buy: '1', '전세': '2', '월세': '3', lease: '3', '반전세': '9' })[label] || '';
    let salePrice, rental;
    if (moneys) {
      // Actual advertised rows win over stale numeric fields.
      const sale = moneys.find(m => /^(매매|sale|buy)$/i.test(clean(m?.Ty || m?.Type || m?.TradeType)));
      salePrice = first(sale, ["Price", "Ma", "Mae", "DealPrice", "Amount", "Bo"]);
      rental = moneys.filter(m => /^(월세|반전세)$/i.test(clean(m?.Ty || m?.Type || m?.TradeType)))
        .map(m => [amount(m.Bo), amount(m.Mm)])
        .find(([deposit, rent]) => deposit != null && rent > 0);
    } else {
      // Subtype: 1=sale, 2=jeonse, 3=monthly, 9=semi-jeonse (13,31,39...).
      if (subtype && !/^[1239]+$/.test(subtype)) return [];
      if (!subtype || subtype.includes("1")) {
        salePrice = ["Me", "SalePrice", "DealPrice", "SellPrice", "TradingPrice", "Ma", "Mae"]
          .map(key => amount(list[key])).find(n => n > 0);
      }
      const pairs = [];
      if (!subtype || subtype.includes("3")) pairs.push([
        first(list, ["Bo", "Deposit", "MmDeposit"]), first(list, ["Mm", "Monthly", "MmMonthly", "Rent"])
      ]);
      if (subtype.includes("9")) pairs.push([amount(list.Bjbo), amount(list.Bjmm)]);
      // Jun/Jmm alone is NOT evidence of a monthly advertisement.
      rental = pairs.find(([deposit, rent]) => deposit != null && rent > 0);
    }
    const offers = [];
    if (salePrice > 0) offers.push({ tradeType: "sale", salePrice, deposit: 0, rent: 0 });
    if (rental) offers.push({ tradeType: "lease", salePrice: null, deposit: rental[0], rent: rental[1] });
    return offers;
  }

  function getRentalTerms(item) {
    return gongsilAdvertisedOffers(item).find(offer => offer.tradeType === "lease") || null;
  }

  function getBuildingName(item) {
    return text(pick(item, ["Bilname", "BilName", "Bname", "BuildingName"])) ||
      text(pick(item, ["TypeView", "ViewType"])) ||
      "상가";
  }

  function getGongsilSourceFloor(item) {
    var raw = text(pick(item, ["Ff", "BfFloor", "Floor", "floor"]));
    var basement = raw.match(/^(?:지하|B)\s*(\d+)(?:층|F)?$/i);
    var numeric = raw.match(/^(-?\d+)(?:층|F)?$/i);
    var floor = basement ? -Number(basement[1]) : numeric ? Number(numeric[1]) : null;
    return floor !== null && Number.isInteger(floor) && floor !== 0 ? floor : null;
  }

  function getRoom(item) {
    var room = text(pick(item, ["Ho", "BfHo", "Room", "Honame"]));
    var floor = getGongsilSourceFloor(item);
    var floorLabel = floor === null ? "" : floor < 0 ? "지하" + Math.abs(floor) + "층" : floor + "층";
    if (room && room !== "전체" && room !== "0") {
      var literalRoom = /(?:층|호)$/.test(room) ? room : room + "호";
      return floorLabel && !/층$/.test(room) ? floorLabel + " " + literalRoom : literalRoom;
    }
    return floorLabel;
  }

  function getPropertyType(item) {
    var type = text(pick(item, ["TypeView", "ViewType", "LndType", "Type"]));
    if (/사무/.test(type)) return "사무실";
    if (/공장|창고/.test(type)) return "공장/창고";
    if (/상가|점포|근린/.test(type)) {
      return truthy(pick(item, ["Ckhus", "Collective", "IsCollective"]))
        ? "집합상가"
        : "일반상가";
    }
    return type || "상가";
  }

  function getPyeong(item) {
    var pyeong = numberValue(pick(item, ["Area", "Pyeong", "Py", "AreaPy"]));
    if (pyeong) return trimNumber(pyeong);

    var squareMeters = numberValue(pick(item, ["BfArea", "AreaM2", "Areatxt"]));
    return squareMeters ? trimNumber(squareMeters * 0.3025) : "";
  }

  function getPremium(item) {
    var direct = numberValue(
      pick(item, ["Premium", "Gwon", "Gwonri", "BfPremium", "RightMoney"])
    );
    if (direct) return direct;

    var gongsilPremium = text(pick(item, ["Gul", "gul"]));
    if (/^\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|만원|원)?$/.test(gongsilPremium)) {
      return numberValue(gongsilPremium);
    }

    var note = [
      pick(item, ["Memo", "BfMemo"]),
      pick(item, ["Note", "BfAdnote2"]),
      pick(item, ["Hoetc", "Gul"])
    ].map(text).join(" ");
    var pMatch = note.match(/(?:^|[\s,·|/])p\s*[:：]?\s*(\d[\d,]*(?:\.\d+)?)(?=$|[\s,·|/])/i);
    if (pMatch) return numberValue(pMatch[1]);

    var match = note.match(/(?:권리금?|권)\s*[:：]?\s*(?:(\d+(?:\.\d+)?)\s*억)?\s*(\d[\d,]*(?:\.\d+)?)?\s*(?:만\s*원|만원|원)?/);
    if (!match) return "";

    var eok = Number(match[1] || 0) * 10000;
    var man = Number(String(match[2] || "0").replace(/,/g, ""));
    var total = eok + man;
    return total || "";
  }

  function getManagementFee(item) {
    var direct = numberValue(
      pick(item, ["Gal", "BfGalMoney", "ManagementFee", "ManageFee"])
    );
    if (direct) return direct;

    var note = [
      pick(item, ["Memo", "BfMemo"]),
      pick(item, ["Note", "BfAdnote2"]),
      pick(item, ["Hoetc", "Gul"])
    ].map(text).join(" ");
    var match = note.match(/(?:관리비|관)\s*[:：]?\s*(\d[\d,]*(?:\.\d+)?)/);
    return match ? numberValue(match[1]) : "";
  }

  function buildMemo(item) {
    var parts = [];
    var moveDate = text(pick(item, ["MoveDate", "BfMoveDate", "MoveInDate"]));
    if (moveDate) parts.push("입주 " + moveDate);

    var currentBusiness = text(
      pick(item, ["CurrentBusiness", "CurrentIndustry", "NowBusiness", "Uptype", "BusinessType"])
    );
    if (currentBusiness) parts.push("현재업종 " + currentBusiness);

    [
      pick(item, ["Memo", "BfMemo"]),
      pick(item, ["Note", "BfAdnote2"]),
      pick(item, ["Hoetc"]),
      gongsilMemoValue(pick(item, ["Gul", "gul"]))
    ].forEach(function (value) {
      addMemoPart(parts, value);
    });

    var detail = unique(
      parts.map(function (part) {
        return text(part).replace(/\s+/g, " ");
      }).filter(Boolean)
    ).join(" · ").slice(0, 880);
    return "(임장가자)" + (detail ? " " + detail : "");
  }

  function addMemoPart(parts, value) {
    if (Array.isArray(value)) {
      value.forEach(function (entry) { addMemoPart(parts, entry); });
      return;
    }
    if (value && typeof value === "object") {
      Object.keys(value).forEach(function (key) {
        addMemoPart(parts, value[key]);
      });
      return;
    }
    var part = cleanMemoFinancialTokens(text(value));
    if (!part || part === "0" || part === "false") return;
    if (/^(공실박스|출처\s*공실박스)$/i.test(part)) return;
    parts.push(part);
  }

  function gongsilMemoValue(value) {
    var source = text(value);
    if (/^\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|만원|원)?$/.test(source)) {
      return "";
    }
    return source;
  }

  function cleanMemoFinancialTokens(value) {
    return text(value)
      .replace(
        /(?:권리금?|권)\s*[:：]?\s*(?:(?:\d+(?:\.\d+)?)\s*억(?:\s*\d[\d,]*(?:\.\d+)?)?|\d[\d,]*(?:\.\d+)?)\s*(?:만\s*원|만원|원)?/g,
        " "
      )
      .replace(
        /(?:관리비|관)\s*[:：]?\s*\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|만원|원)?/g,
        " "
      )
      .replace(
        /(?:^|[\s,·|/])p\s*[:：]?\s*\d[\d,]*(?:\.\d+)?(?=$|[\s,·|/])/gi,
        " "
      )
      .replace(/\s*([,·|/])\s*(?=$|[,·|/])/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  var CONTACT_PHONE_KEYS = [
    "Tel", "tel", "TelNo", "telNo", "Phone", "phone",
    "PhoneNumber", "phoneNumber", "Number", "number",
    "Mobile", "mobile", "MobileNo", "mobileNo", "Hp", "hp", "HpNo", "hpNo"
  ];

  var CONTACT_ROLE_KEYS = [
    "Type2", "type2", "Role", "role", "Label", "label",
    "Type1", "type1", "Ty2", "ty2", "Ty1", "ty1",
    "TelType", "telType", "Ty", "Type", "type", "Name", "name"
  ];

  function appendContactValue(target, value, inheritedRole) {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(function (entry) {
        appendContactValue(target, entry, inheritedRole);
      });
      return;
    }
    if (typeof value === "object") {
      var role = text(pick(value, CONTACT_ROLE_KEYS)) || inheritedRole;
      var directPhone = pick(value, CONTACT_PHONE_KEYS);
      if (directPhone) {
        if (role && !pick(value, CONTACT_ROLE_KEYS)) {
          target.push(Object.assign({}, value, {Role: role}));
        } else {
          target.push(value);
        }
        return;
      }
      Object.keys(value).forEach(function (key) {
        appendContactValue(target, value[key], role);
      });
      return;
    }
    if (normalizePhone(value) || text(value).replace(/\D/g, "").length >= 9) {
      target.push({Tel: value, Role: inheritedRole || ""});
    }
  }

  function appendNestedContactFields(target, source, inheritedRole, depth) {
    if (!source || depth > 10) return;
    if (Array.isArray(source)) {
      source.forEach(function(entry) {
        appendNestedContactFields(target, entry, inheritedRole, depth + 1);
      });
      return;
    }
    if (typeof source !== "object") return;

    var role = text(pick(source, CONTACT_ROLE_KEYS)) || inheritedRole;
    var directPhone = pick(source, CONTACT_PHONE_KEYS);
    if (directPhone) appendContactValue(target, source, role);

    Object.keys(source).forEach(function(key) {
      var child = source[key];
      if (child && typeof child === "object") {
        appendNestedContactFields(target, child, role, depth + 1);
      } else if (/(?:tel|phone|mobile|hp|contact|number)/i.test(key)) {
        appendContactValue(target, child, role);
      }
    });
  }

  function appendContactFields(target, source, keys) {
    if (!source || typeof source !== "object") return;
    keys.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        appendContactValue(target, source[key]);
      }
    });
  }

  async function collectPhones(item, requestBody, addressData, providedDetail) {
    var contacts = [];
    var listingCandidates = [];
    var buildingCandidates = [];

    var detail = providedDetail || await fetchDetailData(item);
    appendNestedContactFields(listingCandidates, detail && detail.floorinfo, "", 0);
    appendContactFields(listingCandidates, detail && detail.floorinfo, [
      "Tels", "tels", "FTels", "ftels", "Ftel", "ftel",
      "TelList", "telList", "Phones", "phones", "Contacts", "contacts"
    ]);
    appendNestedContactFields(buildingCandidates, detail && detail.bilinfo, "", 0);
    appendContactFields(buildingCandidates, detail && detail.bilinfo, [
      "Tels", "tels", "BTels", "btels", "Btel", "btel",
      "TelList", "telList", "Phones", "phones", "Contacts", "contacts"
    ]);
    appendContactFields(listingCandidates, item, [
      "Ftel", "ftel", "FTels", "ftels", "Tels", "tels",
      "TelList", "telList", "Phones", "phones", "Contacts", "contacts"
    ]);
    appendContactFields(buildingCandidates, item, [
      "Btel", "btel", "BTels", "btels"
    ]);

    /*
     * floorinfo/Ftel은 해당 층·호실 매물 연락처입니다.
     * bilinfo/Btel은 일반·다가구 건물의 건물 연락처로 사용하되,
     * 호실별 소유자가 다른 집합건물에는 섞지 않습니다.
     */
    var collectiveItem = isCollectiveItem(item, detail);
    var candidates = listingCandidates.map(function(candidate) {
      return {value: candidate, buildingLevel: false};
    }).concat(buildingCandidates.map(function(candidate) {
      return {value: candidate, buildingLevel: true};
    }));

    if (!candidates.length) {
      var direct = pick(item, ["Tel", "Phone", "OwnerTel"]);
      if (direct) candidates.push({value: { Tel: direct, Ty: "J" }, buildingLevel: false});
    }

    var seenTidx = {};
    for (var index = 0; index < candidates.length; index += 1) {
      var candidateInfo = candidates[index] || {};
      var candidate = candidateInfo.value || {};
      var tidx = text(pick(candidate, ["Tidx", "tidx", "Tid", "id"]));
      var rawPhone = pick(candidate, CONTACT_PHONE_KEYS);
      var phone = normalizePhone(rawPhone);
      if (text(rawPhone) && !phone) throw new Error("연락처 형식 확인 필요");
      if (tidx && seenTidx[tidx]) continue;
      if (tidx) seenTidx[tidx] = true;
      var label = text(pick(candidate, CONTACT_ROLE_KEYS));
      var tenantHint = isTenantLabel(label);
      var resolvedLabel = contactLabel(tenantHint ? "S" : label);

      if (!phone) continue;
      if (!resolvedLabel) {
        throw new Error("공실박스 연락처 역할 확인 실패");
      }
      contacts.push({
        phone: phone,
        label: resolvedLabel,
        tenant: tenantHint || isTenantLabel(label),
        buildingLevel: Boolean(candidateInfo.buildingLevel),
        sourceRole: candidateInfo.buildingLevel && collectiveItem
          ? (/^[125GBJS]$/i.test(label) ? resolvedLabel : (label || resolvedLabel))
          : ""
      });
    }

    var byPhone = {};
    contacts.forEach(function (contact) {
      var existing = byPhone[contact.phone];
      if (!existing || (!existing.tenant && contact.tenant)) {
        byPhone[contact.phone] = contact;
      } else if (existing && existing.label !== contact.label) {
        throw new Error("공실박스 동일 전화번호 역할 충돌");
      }
    });

    var uniqueContacts = Object.keys(byPhone).map(function (phone) {
      return byPhone[phone];
    });
    if (!uniqueContacts.length) {
      throw new Error(
        "공실박스 상세 연락처 없음: 매물번호 " +
        text(pick(item, ["Bfidx", "bfidx", "BfIdx", "id"]))
      );
    }
    var primaryContacts = collectiveItem ? uniqueContacts.filter(function(contact) {
      return !contact.buildingLevel;
    }) : uniqueContacts;
    var tenantContacts = primaryContacts.filter(function (contact) {
      return contact.tenant;
    });
    var landlordContacts = primaryContacts.filter(function (contact) {
      return !contact.tenant;
    });
    landlordContacts.sort(function (left, right) {
      return landlordPriority(right.label) - landlordPriority(left.label);
    });

    var primary = landlordContacts.length ? landlordContacts[0] : null;

    /*
     * D1의 임대인/세입자 필드에는 대표번호만 들어가므로 역할 정보가 사라질 수
     * 있습니다. 매물카드가 주·남·여·관·부·세·가를 정확히 구분할 수 있도록
     * 공실박스가 제공한 모든 번호의 역할을 메모에도 함께 보존합니다.
     */
    var extras = landlordContacts.map(function (contact) {
      return contact.label + ": " + contact.phone;
    });
    tenantContacts.forEach(function (contact) {
      extras.push("세입자: " + contact.phone);
    });

    return {
      landlordPrimary: primary ? primary.phone : "",
      tenantPrimary: tenantContacts.length ? tenantContacts[0].phone : "",
      extraMemo: extras,
      contacts: uniqueContacts.map(function(contact) {
        return {
          role: contact.sourceRole || contactRoleCode(contact.label),
          phone: contact.phone
        };
      })
    };
  }

  function isCollectiveItem(item, detail) {
    var building = detail && detail.bilinfo ? detail.bilinfo : {};
    return truthy(pick(item || {}, ["Ckhus", "Collective", "IsCollective"])) ||
      truthy(pick(building, ["Ckhus", "Collective", "IsCollective"])) ||
      /집합/.test([
        text(pick(item || {}, ["TypeView", "ViewType", "LndType", "Type"])),
        text(pick(building, ["TypeView", "ViewType", "LndType", "Type", "Btype"]))
      ].join(" "));
  }

  function detailKey(source) {
    return [
      text(pick(source, ["Bidx", "bidx"])),
      text(pick(source, ["Bfidx", "bfidx"])),
      text(pick(source, ["Admidx", "adidx", "admidx"]))
    ].join(":");
  }

  function requestUrl(input) {
    if (typeof input === "string") return input;
    return input && input.url ? input.url : "";
  }

  // Cover both response headers and body. Some provider requests never settle;
  // abort alone is insufficient for a hung/stubbed transport. Late results
  // cannot populate the detail cache after the deadline.
  async function fetchDetailResponseV177(endpoint, payload) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer;
    var deadline = new Promise(function (_, reject) {
      timer = window.setTimeout(function () {
        var error = new Error("공실박스 상세조회 응답 지연 · 기존 연락처 보존 후 다음 매물을 확인합니다.");
        error.code = "GONGSIL_DETAIL_TIMEOUT";
        reject(error);
        if (controller) controller.abort();
      }, 12000);
    });
    try {
      return await Promise.race([deadline, (async function () {
        var response = await originalFetch(endpoint, {
          method: "POST", mode: "cors", credentials: "include", redirect: "follow",
          headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
          signal: controller ? controller.signal : undefined
        });
        if (response.status === 401 || response.status === 403) throw detailAuthError();
        if (!response.ok) throw new Error("상세정보 조회 실패 (HTTP " + response.status + ")");
        try { return await response.json(); }
        catch (_) { throw new Error("상세정보 응답 형식을 확인하지 못했습니다."); }
      })()]);
    } finally { window.clearTimeout(timer); }
  }

  async function fetchDetailData(item) {
    var key = detailKey(item);
    if (state.detailCache[key]) return state.detailCache[key];
    if (!state.detailAuth || !state.detailAuth.mid || state.detailAuth.guest === true) {
      throw detailAuthError();
    }

    var payload = Object.assign({}, state.detailAuth.template || {}, {
      mid: state.detailAuth.mid,
      guest: false,
      bidx: pick(item, ["Bidx", "bidx"]),
      bfidx: pick(item, ["Bfidx", "bfidx"]),
      adidx: pick(item, ["Admidx", "adidx", "admidx"]),
      pidx: ""
    });

    if (
      isMissingIdentifier(payload.bidx) ||
      isMissingIdentifier(payload.bfidx) ||
      isMissingIdentifier(payload.adidx)
    ) {
      throw new Error(
        "상세조회 식별값 누락 (bidx=" + text(payload.bidx) +
        ", bfidx=" + text(payload.bfidx) +
        ", adidx=" + text(payload.adidx) + ")"
      );
    }

    var endpoint = state.detailAuth.endpoint || "/maps/mmview";
    var retryDelays = [0, 600, 1600];
    var lastError;
    for (var attempt = 0; attempt < retryDelays.length; attempt += 1) {
      if (retryDelays[attempt]) await delay(retryDelays[attempt]);
      try {
        var result = await fetchDetailResponseV177(endpoint, payload);
        if (result && (result.guest === true || result.data?.guest === true ||
            /로그인.{0,16}(?:필요|만료)|(?:login|sign.in) required/i.test(text(result.message || result.msg)))) {
          throw detailAuthError();
        }
        if (!result || result.res !== "success" || !result.data) {
          throw new Error(
            result && (result.message || result.msg)
              ? result.message || result.msg
              : "상세정보 조회 거절 (res=" + text(result && result.res) + ")"
          );
        }
        state.detailCache[key] = result.data;
        return result.data;
      } catch (error) {
        lastError = error;
        // A stalled detail must not hold every subsequent listing indefinitely.
        // transformItem records contactDeferred and preserveContacts on fallback.
        if (error && error.code === "GONGSIL_DETAIL_AUTH") {
          state.detailAuth = null;
          state.detailAuthVerifiedAt = 0;
          state.detailCache = {};
          saveDetailAuth(null);
          break;
        }
        if (error && error.code === "GONGSIL_DETAIL_TIMEOUT") break;
      }
    }
    throw lastError || new Error("공실박스 상세정보 조회 실패");
  }

  function isTenantLabel(value) {
    var label = text(value).toUpperCase();
    return label === "S" || /세입자|임차(?:인)?/.test(label);
  }

  function contactLabel(value) {
    var raw = text(value);
    var code = raw.toUpperCase();
    var labels = {
      "1": "남성",
      "2": "여성",
      "5": "가족",
      "G": "관리업체",
      "B": "부동산",
      "J": "주인",
      "S": "세입자"
    };
    if (labels[code]) return labels[code];
    if (/세입자|임차(?:인)?/.test(raw)) return "세입자";
    if (/임대인|건물주|소유자|주인/.test(raw)) return "주인";
    if (/관리/.test(raw)) return "관리업체";
    if (/부동산|중개/.test(raw)) return "부동산";
    /*
     * 공실박스 보안 연락처는 화면/응답 버전에 따라
     * "남성·여성"뿐 아니라 한 글자 "남·여"로도 내려옵니다.
     * 한 글자 값을 그대로 메모에 넘기지 않고 역할을 확정해 두어
     * 후속 연락처 JSON 저장에서도 기타로 떨어지지 않게 합니다.
     */
    if (/^(?:남|남성|남자|사장)$/.test(raw)) return "남성";
    if (/^(?:여|여성|여자|사모)$/.test(raw)) return "여성";
    if (/가족/.test(raw)) return "가족";
    return "";
  }

  function contactRoleCode(label) {
    var roles = {
      "주인": "임",
      "남성": "남",
      "여성": "여",
      "관리업체": "관",
      "부동산": "부",
      "세입자": "세",
      "가족": "가"
    };
    return roles[label] || "";
  }

  function landlordPriority(label) {
    if (label === "주인") return 100;
    if (label === "가족") return 60;
    if (label === "남성" || label === "여성") return 50;
    if (label === "관리업체") return 30;
    if (label === "부동산") return 20;
    return 10;
  }

  function appendPhoneMemo(memo, extraMemo) {
    var parts = Array.isArray(extraMemo) ? extraMemo.filter(Boolean) : [];
    if (!parts.length) return memo;
    return text(memo) + " · " + parts.join(" · ");
  }

  function importItemTotal(records, metadata) {
    records = Array.isArray(records) ? records : [];
    metadata = metadata || {};
    return Math.max(
      records.length,
      Number(metadata.found || 0),
      Number(metadata.unchanged || 0) +
        Number(metadata.rejectedCount || 0) +
        records.length
    );
  }

  async function sendToAppsScript(records, metadata, suppliedCollectorKey) {
    metadata = metadata || {};
    var itemsLength = importItemTotal(records, metadata);
    var listFailedCount = Number(metadata.listFailedCount || 0);
    var saveFailureReasons = Array.isArray(metadata.saveFailureReasons)
      ? metadata.saveFailureReasons
      : [];
    metadata.saveFailureReasons = saveFailureReasons;
    var collectorKey = suppliedCollectorKey || getCollectorKey();
    var emptyTotals = {
      received: 0,
      created: 0,
      merged: 0,
      updated: 0,
      conditionUpdated: 0,
      refreshed: 0,
      review: 0,
      duplicate: 0,
      contactConfirmed: 0,
      contactDeferred: 0,
      addressMissing: 0,
      failed: 0
    };
    var signature = collectionSignature(records);
    // Empty filtered runs all share one signature; never borrow an old session.
    var savedProgress = records.length ? getSavedProgressForRecords(records) : null;
    if (savedProgress && savedProgress.sessionId) {
      metadata.sessionId = savedProgress.sessionId;
      metadata.scope = savedProgress.scope || metadata.scope;
      metadata.automationRunId = savedProgress.automationRunId;
      metadata.automationTargetIndex = savedProgress.automationTargetIndex;
      // A resumed upload belongs to its original frozen census. Never attach a
      // newer map proof to an old session just because prices stayed the same.
      metadata.censusV95 = savedProgress.censusV95 || null;
      metadata.censusIssueV95 = savedProgress.censusIssueV95 || "이전 저장 회차의 광고 전체대조는 보류합니다";
      metadata.providerObservedOffersV95 = savedProgress.providerObservedOffersV95 || [];
      if (Array.isArray(savedProgress.saveFailureReasons)) {
        saveFailureReasons = savedProgress.saveFailureReasons.slice(-200);
        metadata.saveFailureReasons = saveFailureReasons;
      }
      if (!metadata.rejectedDetails && Array.isArray(savedProgress.rejectedDetails)) {
        metadata.rejectedDetails = savedProgress.rejectedDetails;
      }
      if (!metadata.listFailureReasons && Array.isArray(savedProgress.listFailureReasons)) {
        metadata.listFailureReasons = savedProgress.listFailureReasons;
      }
    }
    if (!metadata.sessionId) metadata.sessionId = createCollectionSessionId();
    var totals = savedProgress
      ? Object.assign(emptyTotals, savedProgress.totals || {})
      : emptyTotals;
    var offset = savedProgress
      ? Math.max(0, Math.min(Number(savedProgress.offset) || 0, records.length))
      : 0;
    var batchIndex = savedProgress
      ? Number(savedProgress.batchIndex) || 0
      : 0;

    while (offset < records.length) {
      if (state.stopRequested) break;
      batchIndex += 1;
      var pendingBatch = JSON.parse(localStorage.getItem(SAVE_PENDING_KEY_V63) || "null");
      var expectedRequest = "gongsil-" + text(metadata.sessionId || "session") + "-batch-" + batchIndex;
      var batchSize = pendingBatch && pendingBatch.requestId === expectedRequest &&
        Number.isInteger(pendingBatch.size) && pendingBatch.size >= 1 && pendingBatch.size <= MAX_SAVE_BATCH_SIZE
        ? pendingBatch.size : SAVE_BATCH_SIZE;
      var batch = records.slice(offset, offset + batchSize).map(function(record) {
        // An older saved batch can predate input validation. Never rewrite
        // local history or reuse a pending receipt under a different digest.
        var values = Array.isArray(record.values) ? record.values.slice() : [];
        var phones = (record.contactList || []).map(function(c) { return c.phone; }).concat(values.slice(9, 11));
        if (!phones.some(function(p) { return p && !normalizePhone(p); })) return record;
        values[9] = values[10] = "";
        return Object.assign({}, record, { values: values, contactList: [], preserveContacts: true,
          contactCaptureStatus: "deferred", contactUnavailable: true, collectionWarnings: ["연락처 형식 확인 필요"] });
      });
      var batchStartedAt = Date.now();
      var saveWaitTimer = window.setInterval(function () {
        showGongsilSaveWait(offset, batch.length, records.length, batchStartedAt);
      }, 1000);
      showGongsilSaveWait(offset, batch.length, records.length, batchStartedAt);
      setStatus(
        "JS부동산 매물현황으로 전송 중입니다.",
        Math.min(offset + batch.length, records.length).toLocaleString("ko-KR") +
        " / " + records.length.toLocaleString("ko-KR") + "개 · 자동 묶음 " +
        batch.length.toLocaleString("ko-KR") + "개"
      );

      var result;
      try {
        result = await sendAppsScriptBatch(
          batch,
          collectorKey,
          batchIndex,
          metadata
        );
      } catch (error) {
        window.clearInterval(saveWaitTimer);
        if (isBusyMutationError(error)) {
          setStatus(
            "이전 저장 작업이 끝나기를 기다리는 중",
            "현재 매물 묶음은 그대로 보존됩니다.\n" +
            "창을 닫지 않아도 저장 순서가 오면 자동으로 계속됩니다."
          );
          await delay(5000);
          continue;
        }
        // A transport failure is not proof that the server rejected the write.
        // The persisted request is reconciled before any later batch can start.
        throw error;
      }
      window.clearInterval(saveWaitTimer);
      if (!result || result.ok !== true) return result;

      var failedInBatch = Number(result.failed || 0);
      if (failedInBatch > 0) {
        // A completed batch is authoritative even when individual ads failed.
        // Keep those failures visible; do not replay its successful siblings.
        (Array.isArray(result.errors) ? result.errors : []).forEach(function(error) {
          var message = String(error.message || error.error || "D1 저장 실패");
          saveFailureReasons.push({sourceId: String(error.sourceId || ""), message: message,
            addressHold: message === "정확한 지번주소 없음"});
        });
        if (!Array.isArray(result.errors) || !result.errors.length) saveFailureReasons.push({sourceId: "", message: "저장 실패 " + failedInBatch + "건 · 서버 결과 확인 필요"});
        saveFailureReasons = saveFailureReasons.slice(-200);
        metadata.saveFailureReasons = saveFailureReasons;
      }

      addImportResult(totals, result);
      offset += batch.length;
      try {
        localStorage.setItem(SAVE_PROGRESS_KEY, JSON.stringify({
          signature: signature,
          sessionId: metadata.sessionId,
          scope: metadata.scope,
          automationRunId: metadata.automationRunId,
          automationTargetIndex: metadata.automationTargetIndex,
          censusV95: metadata.censusV95 || null,
          censusIssueV95: metadata.censusIssueV95 || "",
          providerObservedOffersV95: metadata.providerObservedOffersV95 || [],
          offset: offset,
          batchIndex: batchIndex,
          totals: totals,
          saveFailureReasons: saveFailureReasons,
          rejectedDetails: (metadata.rejectedDetails || []).slice(0, 200),
          listFailureReasons: (metadata.listFailureReasons || []).slice(0, 200),
          updatedAt: new Date().toISOString()
        }));
        } catch (_) { throw new Error("저장 지점을 기록하지 못했습니다. 브라우저 저장공간을 확인해 주세요. 추가 전송은 중단했습니다."); }
      updateDashboard({
        found: itemsLength,
        processed: Math.min(
          itemsLength,
          Number(metadata.unchanged || 0) +
          Number(metadata.rejectedCount || 0) +
          listFailedCount +
          offset
        ),
        remaining: Math.max(0, records.length - offset),
        created: totals.created,
        merged: totals.merged,
        updated: totals.updated,
        conditionUpdated: totals.conditionUpdated,
        refreshed: totals.refreshed,
        review: totals.review,
        duplicate: totals.duplicate,
        detailedDuplicates: totals.duplicate,
        skippedUnchanged: Number(metadata.unchanged || 0),
        contactConfirmed: totals.contactConfirmed,
        contactDeferred: Number(totals.contactDeferred || 0),
        addressMissing: Number(metadata.addressMissingCount || 0) + totals.addressMissing,
        failed: listFailedCount + Math.max(0, totals.failed - totals.addressMissing)
      });
      setProgress(
        Math.min(
          itemsLength,
            Number(metadata.unchanged || 0) +
            Number(metadata.rejectedCount || 0) +
            listFailedCount +
            offset
        ),
        itemsLength
      );
      var elapsed = Date.now() - batchStartedAt;
      if (elapsed > 14000) {
        SAVE_BATCH_SIZE = Math.max(MIN_SAVE_BATCH_SIZE, Math.floor(SAVE_BATCH_SIZE * 0.7));
      } else if (elapsed / Math.max(1, batch.length) < 2500) {
        SAVE_BATCH_SIZE = Math.min(MAX_SAVE_BATCH_SIZE, SAVE_BATCH_SIZE + 1);
      }
      if (state.stopRequested) break;
    }
    var stopped = state.stopRequested || offset < records.length;
    metadata.processedCount = Math.min(itemsLength,
      Number(metadata.unchanged || 0) + Number(metadata.rejectedCount || 0) +
        listFailedCount + offset);
    metadata.failed = listFailedCount + Number(totals.failed || 0);
    if (offset > 0 || metadata.manifestRegistered) {
      var finalization = await finalizeGongsilSession(
        metadata,
        collectorKey,
        Boolean(metadata.complete) &&
          !stopped &&
          listFailedCount === 0 &&
          Number(totals.failed || 0) === 0 &&
          Number(metadata.rejectedCount || 0) === 0,
        stopped
      );
      if (metadata.censusV95 && window.JSGongsilCensusV95) {
        var pinnedV95 = window.JSGongsilCensusV95.commit(metadata.censusV95, finalization);
        var labelV95 = panel && panel.querySelector('[data-role="census"]');
        if (labelV95) labelV95.textContent = finalization && finalization.censusValidatedV95 && finalization.presenceTracking
          ? (finalization.presenceScopeEstablished ? "광고 비교기준 저장" : "광고 전체대조 완료") +
            " · 미노출 " + Number(finalization.deactivated || 0) + "건 · 재등장 " + Number(finalization.adsReappeared || 0) + "건" +
            (pinnedV95 ? " · 기준범위 기억됨" : " · 기기 기준범위 저장 확인 필요")
          : "광고번호 비교 보류: " + text(finalization && finalization.presenceTrackingIssue || metadata.censusIssueV95 || "검증 미완료");
      }
    }
    if (!stopped) {
      try { localStorage.removeItem(SAVE_PROGRESS_KEY); } catch (_) {}
    }

    var presenceNotice = finalization && (finalization.presenceTrackingIssue ? "종료판정보류" : finalization.presenceScopeEstablished
      ? "비교기준저장" : finalization.presenceTracking ? "원본광고 미노출 " + Number(finalization.deactivated || 0) + "건" : "");
    if (finalization && Number(finalization.adsReappeared || 0)) presenceNotice = (presenceNotice ? presenceNotice + " · " : "") +
      "원본광고 재등장 " + Number(finalization.adsReappeared) + "건";
    // Resumed sessions can include earlier batches: only the authoritative
    // finalized server total may label the whole run's newly seen ads.
    var contactTotals = finalization && finalization.contactCountsComplete ? finalization :
      finalization && finalization.totals && finalization.totals.contactCountsComplete ? finalization.totals : totals;
    var confirmedCount = contactTotals.contactCountsComplete ? Number(contactTotals.contactConfirmed || 0) : null;
    var deferredCount = Number(contactTotals.contactCountsComplete
      ? contactTotals.contactDeferred || 0 : metadata.contactDeferredCount || totals.contactDeferred || 0);
    var adCounts = newSourceAdCounts(Object.assign({}, finalization && finalization.totals || {}, finalization || {}));
    var clientAddressMissing = Number(metadata.addressMissingCount || 0);
    var serverAddressMissing = Math.max(totals.addressMissing, Number(finalization && finalization.serverAddressMissing || 0));
    var failed = listFailedCount + Math.max(0, totals.failed - serverAddressMissing);
    return {
      ok: true,
      stopped: stopped,
      action: "gongsilImportBatch",
      received: totals.received,
      offerReceived: Number(totals.offerReceived || totals.received),
      created: totals.created,
      newSourceAds: adCounts.newSourceAds,
      newSourceAdsReported: adCounts.newSourceAdsReported,
      merged: totals.merged,
      updated: totals.updated,
      conditionUpdated: totals.conditionUpdated,
      refreshed: totals.refreshed,
      review: totals.review,
      duplicate: totals.duplicate,
      detailedDuplicates: totals.duplicate,
      skippedUnchanged: Number(metadata.unchanged || 0),
      contactConfirmed: confirmedCount,
      contactCountsComplete: contactTotals.contactCountsComplete === true,
      contactDeferred: deferredCount,
      addressMissing: clientAddressMissing + serverAddressMissing,
      requiredFieldExcluded: Math.max(0, Number(metadata.rejectedCount || 0) - clientAddressMissing),
      failed: failed,
      presenceTracking: Boolean(finalization && finalization.presenceTracking),
      presenceScopeEstablished: Boolean(finalization && finalization.presenceScopeEstablished),
      missingMarked: Number(finalization && finalization.missingMarked || 0),
      deactivated: Number(finalization && finalization.deactivated || 0),
      adsReappeared: Number(finalization && finalization.adsReappeared || 0),
      presenceReported: Boolean(finalization && Object.prototype.hasOwnProperty.call(finalization, "presenceTracking")),
      finalization: finalization || null,
      presenceTrackingIssue: text(finalization && finalization.presenceTrackingIssue),
      message:
        "공실박스 상세저장 판정: 상세확인 " + totals.received +
        "개" + (Number(totals.offerReceived || 0) > totals.received
          ? " · 임대·매매 거래조건 " + totals.offerReceived + "건(동시광고 분리 저장)" : "") +
        " · 신규광고 " + (adCounts.newSourceAdsReported ? adCounts.newSourceAds : "미기록") +
        " · 통합신규 " + totals.created +
        "개, 자동 통합 " + totals.merged +
        "개, 임대조건 변경 " + totals.conditionUpdated +
        "개, 정보 최신화 " + totals.refreshed +
        "개, 검증대기 " + totals.review +
        "개, 상세중복 " + totals.duplicate +
        "개, 기존 동일 생략 " + Number(metadata.unchanged || 0) +
        "개, 연락처 확인 " + (confirmedCount == null ? "미집계" : confirmedCount + "개") + ", 연락처 보류 " + deferredCount +
        "개, 주소 보류 " + (clientAddressMissing + serverAddressMissing) + "개, 조회·저장 실패 " + failed + "개" +
        (failed
          ? " · 실패 원본은 다음 수집에서 자동 재확인"
          : "") + (presenceNotice ? "\n" + presenceNotice : "")
    };
  }

  function showGongsilDetailWait(completed, total, startedAt) {
    if (!state.busy || state.stopRequested) return;
    var seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    setStatus(
      "상세조회·연락처 확인 중",
      completed.toLocaleString("ko-KR") + " / " +
      total.toLocaleString("ko-KR") + "개 · " +
      seconds.toLocaleString("ko-KR") + "초 경과\n" +
      "공실박스 상세정보는 누락 방지를 위해 한 건씩 안전하게 확인합니다."
    );
  }

  function showGongsilSaveWait(offset, batchLength, total, startedAt) {
    if (!state.busy || state.stopRequested) return;
    var seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    setStatus(
      "중복검사·저장 중",
      (offset + 1).toLocaleString("ko-KR") + "~" +
      Math.min(offset + batchLength, total).toLocaleString("ko-KR") +
      " / " + total.toLocaleString("ko-KR") + "개 · " +
      seconds.toLocaleString("ko-KR") + "초 경과\n" +
      "매물 저장을 마친 뒤 수집 결과를 확인합니다."
    );
  }

  function recordSignatureId(record) {
    record = record || {};
    var values = Array.isArray(record.values) ? record.values : [];
    return text(
      record.externalId ||
      record.sourceId ||
      record.propertyId ||
      record.id ||
      record.address ||
      values[1] ||
      ""
    );
  }

  function recordSourceId(item) {
    return text(pick(item || {}, ["Bfidx", "bfidx", "BfIdx", "id"]));
  }

  function gongsilListSnapshot(item) {
    item = item || {};
    var projection = {};
    [
      "Bo", "Deposit", "MmDeposit", "Mm", "Monthly", "MmMonthly", "Rent",
      "Jun", "JeonseDeposit", "Jmm", "JeonseMonthly", "Moneys", "moneys",
      "Subtype", "subtype", "Bjbo", "Bjmm",
      "TradeType", "DealType", "SaleType", "TransactionType", "SalePrice", "DealPrice",
      "Me", "SellPrice", "TradingPrice", "Ma", "Mae", "Price", "UseType", "Usage", "Category",
      "LandArea", "YunArea", "TotBomoney", "TotMmmoney", "LandAreaM2", "YunAreaM2",
      "JiMok", "Jimok", "LandUse", "YongdoAddr", "UseArea", "Zoning",
      "Bilname", "BilName", "Bname", "BuildingName",
      "TypeView", "ViewType", "LndType", "Type", "Ckhus", "Collective", "IsCollective",
      "Ho", "BfHo", "Room", "Honame", "Ff", "BfFloor", "Floor", "floor",
      "Area", "Pyeong", "Py", "AreaPy", "BfArea", "AreaM2", "Areatxt",
      "Premium", "Gwon", "Gwonri", "BfPremium", "RightMoney", "Gul", "gul",
      "Gal", "BfGalMoney", "ManagementFee", "ManageFee",
      "MoveDate", "BfMoveDate", "MoveInDate", "CurrentBusiness",
      "CurrentIndustry", "NowBusiness", "Uptype", "BusinessType",
      "Memo", "BfMemo", "Note", "BfAdnote2", "Hoetc", "Status", "State"
    ].forEach(function(key) {
      var value = item[key];
      if (value == null || typeof value === "function") return;
      projection[key] = value;
    });
    return stableSnapshotJson(projection);
  }

  function stableSnapshotJson(value) {
    if (Array.isArray(value)) {
      return "[" + value.map(stableSnapshotJson).join(",") + "]";
    }
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function(key) {
        return JSON.stringify(key) + ":" + stableSnapshotJson(value[key]);
      }).join(",") + "}";
    }
    return JSON.stringify(value == null ? null : value);
  }

  async function classifyGongsilManifest(items, metadata, collectorKey) {
    var needs = Object.create(null);
    var refresh = Object.create(null);
    var unchanged = 0;
    var changed = 0;
    var unknown = 0;
    var refreshReasons = {expired: 0, contactDeferred: 0};
    var totalItemCount = Math.max(items.length, Number(metadata && metadata.found || 0));
    var listFailedCount = Number(metadata && metadata.listFailedCount || 0);
    var chunkSize = 2500;
    for (var offset = 0; offset < items.length; offset += chunkSize) {
      if (state.stopRequested) throw new Error("사용자 안전중단");
      var chunk = items.slice(offset, offset + chunkSize);
      setStatus(
        "기존 매물 빠른 비교 중",
        Math.min(offset + chunk.length, items.length).toLocaleString("ko-KR") +
        " / " + items.length.toLocaleString("ko-KR") +
        "개 · 신규·변경·연락처 누락만 상세조회합니다."
      );
      var requestId =
        "gongsil-manifest-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
      try { await postAppsScriptWithRetry({
        action: "classifySourceManifest",
        requestId: requestId,
        collectorKey: collectorKey,
        collectorVersion: VERSION,
        source: "공실박스",
        sessionId: metadata.sessionId,
        automationRunId: metadata.automationRunId,
        automationTargetIndex: metadata.automationTargetIndex,
        tradeType: metadata.tradeType,
        scope: metadata.scope,
        validationVersion: 3,
        presenceScope: metadata.presenceScope || null,
        completionProof: metadata.completionProof || null,
        collectionTradeType: metadata.collectionTradeType || "",
        entries: chunk.map(function(item) {
          var terms = getTradeTerms(item, null, metadata.collectionTradeType) || {};
          return {
            sourceId: recordSourceId(item),
            listSnapshot: gongsilListSnapshot(item),
            tradeType: terms.tradeType,
            saleCategory: terms.saleCategory,
            salePrice: terms.salePrice,
            deposit: terms.deposit,
            rent: terms.rent,
            area: getPyeong(item),
            room: getRoom(item)
          };
        })
      }, {label: "기존 매물 빠른 비교"}); }
      catch (_) { setStatus("목록 비교 응답 확인 중", "같은 요청의 결과를 확인합니다."); }
      var result = await pollMutationStatus(
        requestId,
        collectorKey,
        "classifySourceManifest"
      );
      if (isBusyMutationResult(result)) {
        setStatus(
          "이전 저장 작업이 끝나기를 기다리는 중",
          "기존 매물 비교를 자동으로 다시 시도합니다.\n" +
          "선택한 2,490개 매물은 그대로 보존됩니다."
        );
        await delay(5000);
        offset -= chunkSize;
        continue;
      }
      if (!result || result.ok !== true) {
        throw new Error(result && result.message ? result.message : "기존 매물 비교에 실패했습니다.");
      }
      (Array.isArray(result.needsDetail) ? result.needsDetail : []).forEach(function(id) {
        needs[text(id)] = true;
      });
      (Array.isArray(result.refreshDetail) ? result.refreshDetail : []).forEach(function(id) {
        refresh[text(id)] = true;
      });
      unchanged += Number(result.unchanged || 0);
      changed += Number(result.changed || 0);
      unknown += Number(result.unknown || 0);
      refreshReasons.expired += Number(result.refreshReasons && result.refreshReasons.expired || 0);
      refreshReasons.contactDeferred += Number(result.refreshReasons && result.refreshReasons.contactDeferred || 0);
      updateDashboard({
        found: totalItemCount,
        processed: Math.min(
          totalItemCount,
          listFailedCount + offset + chunk.length
        ),
        remaining: Math.max(0, items.length - offset - chunk.length),
        duplicate: unchanged,
        detailedDuplicates: 0,
        skippedUnchanged: unchanged,
        failed: listFailedCount
      });
      setProgress(
        Math.min(totalItemCount, listFailedCount + offset + chunk.length),
        totalItemCount
      );
    }
    return {needs: needs, refresh: refresh, unchanged: unchanged, changed: changed, unknown: unknown, refreshReasons: refreshReasons};
  }

  function observedSourceIds(items) {
    var seen = Object.create(null);
    (Array.isArray(items) ? items : []).forEach(function (item) {
      var id = text(pick(item || {}, ["Bfidx", "bfidx", "BfIdx", "id"]));
      if (id) seen[id] = true;
    });
    return Object.keys(seen);
  }

  function stableGongsilScopeJson(value) {
    if (Array.isArray(value)) return "[" + value.map(stableGongsilScopeJson).join(",") + "]";
    if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(function(key) {
      return JSON.stringify(key) + ":" + stableGongsilScopeJson(value[key]);
    }).join(",") + "}";
    return JSON.stringify(value == null ? null : value);
  }

  function emptyGongsilMapCapture() {
    var map = window.__JS_GONGSIL_SCOPE_CAPTURE_V1__ && window.__JS_GONGSIL_SCOPE_CAPTURE_V1__.capture;
    if (!map || map.complete !== true || !Array.isArray(map.groups) || map.groups.length || !map.body) return null;
    return { body: { bfidxs: [], level: map.body.level, btype: map.body.btype },
      response: { res: "success", datas: { res: [] }, more: false }, emptyMapConfirmed: true };
  }

  function gongsilCompletionProof(capture, items, presenceScope, failures) {
    var observed = observedSourceIds(items).length;
    var expected = getSelectedItemCount(capture);
    var at = capture && Number(capture.presenceCapturedAt);
    var capturedAt = Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null;
    var complete = Boolean(presenceScope) && Boolean(capturedAt) && observed === expected && !(failures || []).length;
    return { version: 1, expectedCountKnown: Boolean(presenceScope),
      providerExpectedCount: presenceScope ? expected : null, observedUniqueCount: observed,
      terminalReached: complete, listComplete: complete, scopeVerified: Boolean(presenceScope),
      emptyConfirmed: complete && expected === 0 && capture.emptyMapConfirmed === true,
      pagesFetched: 1, capturedAt: capturedAt,
      issueCodes: complete ? [] : [presenceScope ? "incomplete-list" : "unverified-map-scope"] };
  }

  async function capturedGongsilPresenceScope(capture, items) {
    var mapCapture = window.__JS_GONGSIL_SCOPE_CAPTURE_V1__ && window.__JS_GONGSIL_SCOPE_CAPTURE_V1__.capture;
    var body = mapCapture && mapCapture.body;
    var listBody = capture && capture.body;
    if (!body || !listBody || !Array.isArray(listBody.bfidxs) ||
        !body.search || body.isZzim || body.search.MyActive || body.search.listmemoB || body.search.listmemoF ||
        Array.isArray(body.search.sch_zzim) && body.search.sch_zzim.length ||
        Number(body.level) !== Number(listBody.level) || String(body.btype || "") !== String(listBody.btype || "")) return null;
    // Incremental circle responses contain only newly exposed map fragments.
    if (body.removecoord && Object.keys(body.removecoord).some(function(key) { return Number(body.removecoord[key]) !== 0; })) return null;
    var bounds = body.areacoord && [body.areacoord.minlat, body.areacoord.minlng, body.areacoord.maxlat, body.areacoord.maxlng];
    if (!bounds || bounds.some(function(n) { return typeof n !== "number" || !Number.isFinite(n); }) ||
        !(bounds[0] < bounds[2] && bounds[1] < bounds[3])) return null;
    var allIds = Object.create(null);
    (mapCapture.groups || []).forEach(function(group) {
      (group.fidxs || []).forEach(function(id) { if (text(id)) allIds[text(id)] = true; });
    });
    var selectedIds = Object.create(null);
    listBody.bfidxs.forEach(function(id) { if (text(id)) selectedIds[text(id)] = true; });
    var ids = Object.keys(allIds);
    var observed = observedSourceIds(items);
    // Largest does not mean whole: only the entire verified map result can age
    // this viewport. Neither arbitrary clusters nor unseen providers are aged.
    if ((!ids.length && !(mapCapture.complete === true && capture.emptyMapConfirmed === true)) ||
        ids.length !== Object.keys(selectedIds).length || observed.length !== ids.length ||
        ids.some(function(id) { return !selectedIds[id]; }) ||
        observed.some(function(id) { return !allIds[id]; })) return null;
    var filters = Object.assign({}, body.search);
    delete filters.ordersch1;
    var fingerprint = stableGongsilScopeJson({ search: filters, aptCircle: Boolean(body.aptCircle) });
    try {
      var digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint));
      if (!window.__JS_GONGSIL_SCOPE_CAPTURE_V1__ || window.__JS_GONGSIL_SCOPE_CAPTURE_V1__.capture !== mapCapture) return null;
      capture.presenceCapturedAt = mapCapture.capturedAt;
      return { version: 1, selectionKind: "full-map-result", bounds: bounds, level: Number(body.level),
        btype: String(body.btype || ""), filtersHash: Array.prototype.map.call(new Uint8Array(digest), function(n) {
          return n.toString(16).padStart(2, "0");
        }).join("") };
    } catch (_) { return null; }
  }

  function collectionSignature(records) {
    records = Array.isArray(records) ? records : [];
    // Include the full ordered display payload. First/last IDs alone can skip
    // a changed middle listing when resuming an unrelated collection.
    var input = JSON.stringify(records, function(key,value) { return key === "raw" || key === "collectorKey" ? undefined : value; });
    var first = 2166136261, second = 2246822507;
    for (var i=0;i<input.length;i+=1) {
      first = Math.imul(first ^ input.charCodeAt(i),16777619);
      second = Math.imul(second ^ input.charCodeAt(i),3266489909);
    }
    return "v63|" + records.length + "|" + (first>>>0).toString(16) + "|" + (second>>>0).toString(16);
  }

  function getSavedProgressForRecords(records) {
    var savedProgress = null;
    try {
      savedProgress = JSON.parse(
        localStorage.getItem(SAVE_PROGRESS_KEY) || "null"
      );
    } catch (_) {}
    if (!savedProgress) return null;

    var strongSignature = collectionSignature(records);
    return savedProgress.signature === strongSignature
      ? savedProgress
      : null;
  }

  function addImportResult(totals, result) {
    result = result || {};
    totals.received += Number(result.received || 0);
    totals.offerReceived = Number(totals.offerReceived || 0) + Number(result.offerReceived || result.received || 0);
    totals.created += Number(
      result.created !== undefined ? result.created : result.inserted || 0
    );
    totals.merged += Number(result.merged || 0);
    totals.updated += Number(result.updated || 0);
    totals.conditionUpdated += Number(
      result.conditionUpdated !== undefined ? result.conditionUpdated : result.updated || 0
    );
    totals.refreshed += Number(result.refreshed || 0);
    totals.review += Number(result.review || 0);
    totals.duplicate += Number(
      result.duplicate !== undefined
        ? Number(result.duplicate || 0) + Number(result.duplicateSnapshots || 0)
        : Number(result.duplicates || 0) + Number(result.unchanged || 0)
    );
    totals.contactConfirmed = Number(totals.contactConfirmed || 0) + Number(result.contactConfirmed || 0);
    totals.contactDeferred += Number(result.contactDeferred || 0);
    totals.contactCountsComplete = totals.contactCountsComplete !== false && result.contactConfirmed != null;
    totals.addressMissing = Number(totals.addressMissing || 0) + Number(result.addressMissing || 0);
    totals.failed += Number(
      result.failed !== undefined ? result.failed : result.rejected || 0
    );
    return totals;
  }

  async function loadGongsilSaveRecoveryV178() {
    if (window.JSGongsilSaveRecoveryV178) return window.JSGongsilSaveRecoveryV178;
    return new Promise(function(resolve,reject) {
      var script=document.createElement("script"),timer=window.setTimeout(function(){reject(new Error("저장 복구 기능 연결 지연 · 현재 매물은 보존합니다."));},8000);
      script.charset="utf-8";script.src="https://js-map.com/js/gongsil-save-recovery-v178.js?v=178";
      script.onload=function(){window.clearTimeout(timer);if(window.JSGongsilSaveRecoveryV178)resolve(window.JSGongsilSaveRecoveryV178);else reject(new Error("저장 복구 기능 확인 실패"));};
      script.onerror=function(){window.clearTimeout(timer);reject(new Error("저장 복구 기능을 불러오지 못했습니다."));};
      (document.head||document.documentElement).appendChild(script);
    });
  }

  async function sendAppsScriptBatch(records, collectorKey, batchIndex, metadata) {
    var requestId = "gongsil-" + text(metadata && metadata.sessionId || "session") + "-batch-" + batchIndex;
    var payload = {
      action: "gongsilImportBatch", requestId: requestId, requestPolicyVersion: 63,
      collectorKey: collectorKey, collectorVersion: VERSION,
      sessionId: metadata && metadata.sessionId || "",
      scope: metadata && metadata.scope || "공실박스 선택클러스터",
      validationVersion: 3, presenceScope: metadata && metadata.presenceScope || null,
      completionProof: metadata && metadata.completionProof || null,
      collectionTradeType: metadata && metadata.collectionTradeType || "",
      complete: false, manifestRegistered: Boolean(metadata && metadata.manifestRegistered), records: records
    };
    var digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload, function(key, value) {
      return key === "collectorKey" ? undefined : value;
    })));
    var hash = Array.from(new Uint8Array(digest), function(n) { return n.toString(16).padStart(2,"0"); }).join("");
    var pending = JSON.parse(localStorage.getItem(SAVE_PENDING_KEY_V63) || "null");
    if (pending && pending.sessionId !== payload.sessionId) {
      var recovery = await loadGongsilSaveRecoveryV178(), currentSave = state.pendingSave;
      await recovery.reconcile({storage:localStorage,sessionId:payload.sessionId,
        readStatus:function(id){return fetchMutationStatus(id,collectorKey,"gongsilImportBatch");},
        recoverMissing:function(old,session){return recovery.recoverMissing(old,session,collectorKey);},
        isCurrent:function(){return state.pendingSave===currentSave&&!state.stopRequested;}});
      pending = JSON.parse(localStorage.getItem(SAVE_PENDING_KEY_V63) || "null");
    }
    if (pending && (pending.requestId !== requestId || pending.hash !== hash)) {
      throw new Error("이전 저장 요청이 남아 있습니다. 원래 저장 지점의 결과를 먼저 확인해야 합니다. 다른 매물을 대신 처리하지 않습니다.");
    }
    payload.requestHashV63 = hash;
    var descriptor = {requestId: requestId, hash: hash, sessionId: payload.sessionId, batchIndex: batchIndex, size: records.length};
    // Persist before sending. If storage is unavailable, no write is submitted.
    localStorage.setItem(SAVE_PENDING_KEY_V63, JSON.stringify(descriptor));
    if (!pending) {
      try { await postAppsScriptWithRetry(payload, {label: "매물 " + records.length + "개 저장"}); }
      catch (_) { setStatus("저장 응답 확인 중", "같은 요청의 결과만 확인합니다. 매물을 다시 전송하지 않습니다."); }
    } else {
      var previous = await fetchMutationStatus(requestId, collectorKey, "gongsilImportBatch");
      // The new server's atomic claim makes this exact-ID reconnect safe even
      // if the original upload arrives after the missing-status observation.
      if (previous.requestState === "missing") {
        try { await postAppsScriptWithRetry(payload, {label: "기존 요청 연결"}); } catch (_) {}
      }
    }
    var result;
    try { result = await pollMutationStatus(requestId, collectorKey, "gongsilImportBatch"); }
    catch (error) {
      error.isGongsilResultPending = true;
      throw error;
    }
    var stored = JSON.parse(localStorage.getItem(SAVE_PENDING_KEY_V63) || "null");
    if (stored && stored.requestId === requestId && stored.hash === hash) localStorage.removeItem(SAVE_PENDING_KEY_V63);
    if (result && result.requiresFreshManifest && result.code === "gongsil_closed_session_rescan") {
      localStorage.removeItem(SAVE_PROGRESS_KEY);
      state.pendingSave = null;
      throw new Error(result.message);
    }
    if (isBusyMutationResult(result)) {
      var busyError = new Error(result.message || "다른 수집 저장이 진행 중입니다.");
      busyError.isCollectorBusy = true;
      throw busyError;
    }
    // Only an authoritative receipt releases this descriptor. The caller's
    // stable batch index still recovers a crash before its offset checkpoint.
    return result;
  }

  async function finalizeGongsilSession(metadata, collectorKey, complete, stopped) {
    var requestId = "gongsil-finalize-" + text(metadata.sessionId || Date.now());
    try { await postAppsScriptWithRetry({
      action: "finalizeCollectionSession",
      requestId: requestId,
      collectorKey: collectorKey,
      collectorVersion: VERSION,
      validationVersion: 3,
      sessionId: metadata.sessionId,
      automationRunId: metadata.automationRunId,
      automationTargetIndex: metadata.automationTargetIndex,
      scope: metadata.scope || "공실박스 선택클러스터",
      source: "공실박스",
      tradeType: metadata.tradeType || detectTradeType(),
      collectionTradeType: metadata.collectionTradeType || "",
      presenceVersion: 1,
      presenceScope: metadata.presenceScope || null,
      completionProof: metadata.completionProof || null,
      censusV95: metadata.censusV95 || null,
      censusIssueV95: metadata.censusIssueV95 || "",
      providerObservedOffersV95: metadata.providerObservedOffersV95 || [],
      providerExpectedCount: Number(metadata.providerExpectedCount || 0),
      providerObservedSourceIds: Array.isArray(metadata.providerObservedSourceIds) ? metadata.providerObservedSourceIds : [],
      complete: Boolean(complete),
      stopped: Boolean(stopped),
      observedSourceIds: Array.isArray(metadata.observedSourceIds)
        ? metadata.observedSourceIds
        : [],
      observedOffers: Array.isArray(metadata.observedOffers) ? metadata.observedOffers : [],
      expectedCount: Number(metadata.selectedCount || 0),
      manifestCount: Number(metadata.manifestCount || metadata.found || 0),
      processedCount: Number(metadata.processedCount || 0),
      failed: Number(metadata.failed || 0),
      addressMissing: Number(metadata.addressMissingCount || 0),
      requiredFieldRejected: Number(metadata.rejectedCount || 0),
      contactDeferred: Number(metadata.contactDeferredCount || 0),
      warningCounts: metadata.warningCounts && typeof metadata.warningCounts === "object"
        ? metadata.warningCounts
        : {},
      detailAuthWarning: text(metadata.detailAuthWarning),
      diagnostics: gongsilDiagnostics(metadata),
      truncated: Boolean(metadata.truncated),
      note: stopped
        ? "사용자 안전중단 · 저장된 묶음 보존"
        : (complete
          ? "동일 지도범위 전체목록 확인 완료" +
            (Number(metadata.rejectedCount || 0)
              ? " · 필수정보 제외 " + Number(metadata.rejectedCount) + "개 노출ID 보호"
              : "") +
            (Number(metadata.contactDeferredCount || 0)
              ? " · 연락처 보류 대상 " + Number(metadata.contactDeferredCount) + "개"
              : "")
          : "선택클러스터 수집 완료")
    }, {
      label: "수집 완료 상태 저장"
    }); } catch (_) { setStatus("완료 응답 확인 중", "같은 요청의 결과를 확인합니다."); }
    var finalizeResult = await pollMutationStatus(
      requestId,
      collectorKey,
      "finalizeCollectionSession"
    );
    if (isBusyMutationResult(finalizeResult)) {
      setStatus(
        "마지막 저장 작업 순서를 기다리는 중",
        "수집 결과는 보존되어 있으며 완료 처리를 자동으로 다시 시도합니다."
      );
      await delay(5000);
      return finalizeGongsilSession(metadata, collectorKey, complete, stopped);
    }
    if (!finalizeResult || finalizeResult.ok !== true) {
      throw new Error(
        finalizeResult && finalizeResult.message
          ? finalizeResult.message
          : "수집 완료 상태 저장에 실패했습니다."
      );
    }
    return finalizeResult;
  }

  function isBusyMutationResult(result) {
    var message = text(result && result.message);
    return Boolean(
      result &&
      result.ok !== true &&
      /다른\s*(?:수집\s*)?(?:저장|작업)|진행\s*중|잠시\s*후|busy|lock/i.test(message)
    );
  }

  function isBusyMutationError(error) {
    return Boolean(
      error &&
      (error.isCollectorBusy ||
        /다른\s*(?:수집\s*)?(?:저장|작업)|진행\s*중|잠시\s*후|busy|lock/i.test(
          text(error.message)
        ))
    );
  }

  async function postAppsScriptWithRetry(payload, options) {
    if (state.stopRequested && payload.action !== "finalizeCollectionSession") throw new Error("사용자 안전중단");
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer, timedOut = false;
    var deadline = new Promise(function(_resolve, reject) {
      timer = window.setTimeout(function() {
        timedOut = true;
        if (controller) controller.abort();
        reject(new Error("전송 응답 확인 시간 초과 · 같은 요청의 저장 결과를 확인합니다."));
      }, 30000);
    });
    try {
      await Promise.race([originalFetch(COLLECTOR_API_URL, {
        method: "POST", mode: "no-cors", headers: {"content-type": "text/plain;charset=utf-8"},
        body: JSON.stringify(payload), signal: controller ? controller.signal : undefined
      }), deadline]);
      return true;
    } catch (error) {
      if (timedOut) throw new Error("전송 응답 확인 시간 초과 · 같은 요청의 저장 결과를 확인합니다.");
      throw error;
    } finally { window.clearTimeout(timer); }
  }

  function createCollectionSessionId() {
    return "GONGSIL-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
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
      var response = await originalFetch(COLLECTOR_API_URL, {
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
            : "공실박스 저장 결과 확인 HTTP 오류: " + response.status
        );
      }
      if (!payload || typeof payload !== "object") {
        throw new Error("공실박스 저장 결과 확인 응답이 올바르지 않습니다.");
      }
      return payload;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  function pollMutationStatus(requestId, collectorKey, targetAction) {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      /*
       * 공실박스 연락처 원상복구는 기존 매물 100~250건을 한 번에 대조하므로
       * 대량 D1 처리 시간이 1분을 넘을 수 있습니다. POST 요청은 이미
       * 서버에서 계속 실행 중이므로 짧은 확인 제한으로 새 요청을 만들지 않고,
       * 동일 requestId의 결과를 최대 약 7분 동안 기다립니다.
       */
      var pollStartedAt = Date.now();
      var maxWaitMs = 7 * 60 * 1000;

      function canRetry() {
        return Date.now() - pollStartedAt < maxWaitMs;
      }

      function check() {
        attempts += 1;
        fetchMutationStatus(requestId, collectorKey, targetAction).then(function (payload) {
          if (payload && payload.ready) {
            resolve(payload.result || payload);
          } else if (canRetry()) {
            setTimeout(check, 650);
          } else {
            reject(new Error("저장 결과 확인 시간 초과"));
          }
        }).catch(function (error) {
          var message = String(error && error.message ? error.message : error);
          if (/승인되지 않은 요청|잘못된 상태 조회 범위/.test(message)) {
            reject(error);
          } else if (canRetry()) {
            setTimeout(check, 650);
          } else {
            reject(new Error("저장 결과 확인 차단"));
          }
        });
      }

      setTimeout(check, 500);
    });
  }

  function closePanel() {
    state.active = false;
    panel.style.display = "none";
  }

  function setStatus(title, detail) {
    statusElement.textContent = title || "";
    detailElement.textContent = detail || "";
  }

  function createEmptyDashboard() {
    return {
      found: 0,
      processed: 0,
      remaining: 0,
      created: 0,
      newSourceAds: null,
      newSourceAdsReported: false,
      merged: 0,
      updated: 0,
      conditionUpdated: 0,
      refreshed: 0,
      review: 0,
      duplicate: 0,
      detailedDuplicates: 0,
      skippedUnchanged: 0,
      contactConfirmed: 0,
      contactDeferred: 0,
      addressMissing: 0,
      requiredFieldExcluded: 0,
      failed: 0
    };
  }

  function formatNumber(value) {
    var number = Number(value || 0);
    return Number.isFinite(number) ? number.toLocaleString("ko-KR") : "0";
  }

  function newSourceAdCounts(result) {
    var value = result && result.newSourceAds;
    var known = !!(result && result.newSourceAdsReported === true && value != null && value !== "" &&
      typeof value !== "boolean" && Number.isSafeInteger(Number(value)) && Number(value) >= 0);
    return {newSourceAds: known ? Number(value) : null, newSourceAdsReported: known};
  }

  function updateDashboard(values) {
    values = values || {};
    if (Object.prototype.hasOwnProperty.call(values, "newSourceAdsReported")) {
      Object.assign(state.dashboard, newSourceAdCounts(values));
    }
    Object.keys(state.dashboard).forEach(function (key) {
      if (key === "newSourceAdsReported") return;
      if (key === "newSourceAds") {
        var adNode = panel.querySelector('[data-metric="newSourceAds"]');
        if (adNode) adNode.textContent = state.dashboard.newSourceAdsReported ? formatNumber(state.dashboard.newSourceAds) : "미기록";
        return;
      }
      if (values[key] !== undefined) state.dashboard[key] = key === "contactConfirmed" && values[key] === null
        ? null : Number(values[key]) || 0;
      var node = panel.querySelector('[data-metric="' + key + '"]');
      if (node) node.textContent = state.dashboard[key] === null ? "미집계" : formatNumber(state.dashboard[key]);
    });
  }

  function setProgress(done, total) {
    var percent = total
      ? Math.min(100, Math.max(0, Math.round(Number(done || 0) / Number(total) * 100)))
      : 0;
    if (progressPercentElement) progressPercentElement.textContent = percent + "%";
    if (progressBarElement) progressBarElement.style.width = percent + "%";
  }

  function rejectedSummary(reasons) {
    var counts = reasonCounts(reasons);
    var entries = Object.keys(counts)
      .sort(function (left, right) { return counts[right] - counts[left]; })
      .slice(0, 3)
      .map(function (reason) { return "- " + reason + " " + counts[reason] + "개"; });
    return entries.length ? entries.join("\n") : "- 원인을 확인하지 못했습니다.";
  }

  function gongsilCompletionTitle(result, rejectedCount) {
    if (result.stopped) return "공실박스 안전중단 완료";
    var partial = result.finalization && result.finalization.state === "partial";
    var issues = [
      result.addressMissing ? "주소 보류 " + result.addressMissing + "건" : "",
      Number(result.requiredFieldExcluded ?? rejectedCount) ? "필수정보 제외 " + Number(result.requiredFieldExcluded ?? rejectedCount) + "건" : "",
      result.failed ? "실패 " + result.failed + "건" : ""
    ].filter(Boolean);
    if (result.finalization && result.finalization.censusValidatedV95 && result.presenceTracking) {
      var prefix = result.presenceScopeEstablished ? "첫 광고 비교기준 저장" : "광고 전체대조 완료";
      return prefix + " · " + (issues.join(" · ") || "수집·저장 완료");
    }
    var title = partial ? "부분 완료" : "수집·저장 완료";
    return issues.length ? (partial ? title : "수집 완료") + " · " + issues.join(" · ") : title;
  }

  function gongsilDiagnostics(metadata) {
    metadata = metadata || {};
    var rows = [];
    [["listFailureReasons", "목록조회"], ["rejectedDetails", "필수정보"], ["saveFailureReasons", "저장"]].forEach(function (entry) {
      (Array.isArray(metadata[entry[0]]) ? metadata[entry[0]] : []).slice(0, 200).forEach(function (item) {
        rows.push({ stage: item.addressHold === true ? "주소 보류" : entry[1], sourceId: String(item.sourceId || ""), message: String(item.message || "사유 미기록")
          .replace(/https?:\/\/[^\s]+/gi, "[요청주소]")
          .replace(/(?:bearer\s+\S+|(?:token|password|collectorKey|authorization)\s*[:=]\s*\S+)/gi, "[인증정보]")
          .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[이메일]")
          .replace(/\b0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}\b/g, "[연락처]")
          .replace(/[\r\n\t]+/g, " ").slice(0, 240) });
      });
    });
    return rows.slice(0, 200);
  }

  function showGongsilDiagnostics(metadata, result) {
    var details = panel.querySelector('[data-role="diagnostics"]');
    var rows = gongsilDiagnostics(metadata);
    var missing = Number(result.addressMissing || 0) + Number(result.requiredFieldExcluded ?? metadata.rejectedCount ?? 0) + Number(result.failed || 0);
    details.hidden = false;
    details.open = false;
    details.querySelector("summary").textContent = missing ? "보류·제외·실패 " + missing + "건 · 번호와 사유 보기" : "수집 완료 내역 보기";
    details.querySelector("pre").textContent = "100%는 처리가 끝났다는 뜻입니다.\n검증대기 " + Number(result.review || 0) +
      "건은 매물검증에서 확인합니다.\n제외/실패 매물은 저장 완료 건수에 포함되지 않습니다.\n" +
      (rows.length ? rows.map(function (row) { return row.stage + " · 매물번호 " + (row.sourceId || "확인 불가") + " · " + row.message; }).join("\n") :
        missing ? "이전 수집기는 개별 사유를 저장하지 않았습니다. 재수집 시 기록됩니다." : "제외·실패 없음") +
      (missing > rows.length && rows.length ? "\n개별 사유는 최대 200건까지 표시하며, 일부 사유는 이전 수집기에 기록되지 않았을 수 있습니다." : "") +
      (result.presenceTrackingIssue ? "\n종료판정보류: " + result.presenceTrackingIssue :
        result.presenceScopeEstablished ? "\n비교기준저장 · 동일 지도범위·필터의 첫 광고번호 목록입니다." :
        result.presenceTracking ? "\n원본광고 미노출 " + Number(result.deactivated || 0) + "건" : "") +
      (Number(result.adsReappeared || 0) ? "\n원본광고 재등장 " + Number(result.adsReappeared) + "건" : "") +
      "\n운영현황 → 수집현황에서도 결과를 확인할 수 있습니다.";
  }

  function getTradeTerms(item, detail, collectionTradeType) {
    return getTradeOffers(item, detail, collectionTradeType)[0] || null;
  }

  function observedTradeTypes(items, collectionTradeType) {
    var found = Object.create(null);
    (Array.isArray(items) ? items : []).forEach(function(item) {
      getTradeOffers(item, null, collectionTradeType).forEach(function(terms) { found[terms.tradeType] = true; });
    });
    return Object.keys(found).sort();
  }

  function getTradeOffers(item, detail, collectionTradeType) {
    return gongsilAdvertisedOffers(item, detail).filter(function(offer) {
      return !collectionTradeType || offer.tradeType === collectionTradeType;
    }).map(function(offer) {
      return Object.assign({}, offer, { saleCategory: offer.tradeType === "sale" ? getSaleCategory(item) : "" });
    });
  }

  function observedOffers(items, collectionTradeType) {
    var offers = [];
    (Array.isArray(items) ? items : []).forEach(function(item) {
      getTradeOffers(item, null, collectionTradeType).forEach(function(terms) {
        offers.push({ sourceId: recordSourceId(item), tradeType: terms.tradeType });
      });
    });
    return offers;
  }

  function getSaleCategory(item) {
    // Listing type wins over building use: 토지 + 창고시설 must stay 토지.
    var type = text(pick(item, ["TypeView", "ViewType", "LndType", "BuildingType", "Type"]));
    if (/토지|대지|임야|전답/.test(type)) return "land";
    if (/아파트/.test(type)) return "apartment";
    if (/오피스텔/.test(type)) return "officetel";
    if (/빌라|다세대/.test(type)) return "villa";
    if (/상가주택/.test(type)) return "mixed_house";
    if (/원룸/.test(type)) return "one_room";
    if (/지식산업/.test(type)) return "knowledge_center";
    if (/공장|창고/.test(type)) return "factory_warehouse";
    if (/다가구/.test(type)) return "multifamily";
    if (/단독|주택/.test(type)) return "house";
    if (/건물통|통건물|건물전체|빌딩/.test(type)) return "building";
    if (/사무/.test(type)) return "office";
    if (/상가|점포|근린/.test(type)) return "commercial";
    return "other";
  }

  function reasonCounts(reasons) {
    var counts = {};
    (reasons || []).forEach(function (reason) {
      var label = text(reason) || "원인 미확인";
      counts[label] = (counts[label] || 0) + 1;
    });
    return counts;
  }

  function isMissingIdentifier(value) {
    return value === undefined || value === null || value === "";
  }

  async function mapWithConcurrency(items, concurrency, worker) {
    var results = new Array(items.length);
    var cursor = 0;

    async function run() {
      while (cursor < items.length) {
        var index = cursor;
        cursor += 1;
        results[index] = await worker(items[index], index);
      }
    }

    var runners = [];
    for (var index = 0; index < Math.min(concurrency, items.length); index += 1) {
      runners.push(run());
    }
    await Promise.all(runners);
    return results;
  }

  function pick(source, keys) {
    if (!source) return "";
    for (var index = 0; index < keys.length; index += 1) {
      var value = source[keys[index]];
      if (value !== undefined && value !== null && value !== "") return value;
    }
    return "";
  }

  function text(value) {
    if (value === undefined || value === null) return "";
    if (typeof value === "object") return "";
    return String(value).trim();
  }

  function numberValue(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    var source = text(value).replace(/,/g, "");
    var match = source.match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : 0;
  }

  function normalizeMoney(value) {
    var number = numberValue(value);
    return number || "";
  }

  function normalizePhone(value) {
    var raw = text(value);
    if (!/^[0-9 ().-]+$/.test(raw)) return "";
    var digits = raw.replace(/[ ().-]/g, "");
    if (!/^(?:010\d{8}|02\d{7}|0\d{9})$/.test(digits)) return "";
    if (/^02\d{7,8}$/.test(digits)) {
      return digits.replace(/^(02)(\d{3,4})(\d{4})$/, "$1-$2-$3");
    }
    return digits.replace(/^(0\d{2})(\d{3,4})(\d{4})$/, "$1-$2-$3");
  }

  function trimNumber(value) {
    var number = Number(value);
    if (!Number.isFinite(number)) return "";
    return Math.round(number * 10) / 10;
  }

  function unique(values) {
    var seen = {};
    return values.filter(function (value) {
      var key = String(value);
      if (!key || seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  function truthy(value) {
    if (value === true || value === 1) return true;
    var normalized = text(value).toLowerCase();
    return normalized === "1" || normalized === "y" || normalized === "yes" ||
      normalized === "true" || normalized === "산";
  }
})();
