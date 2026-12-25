(function() {
  "use strict";

  var originalSwitch = window.switchOperationsTab;
  var REVIEW_CACHE_KEY = "js_operations_review_cache_v2";
  var REVIEW_CACHE_MAX_AGE = 10 * 60 * 1000;
  var extraState = {
    tab: "",
    collection: null,
    collectionDate: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
    collectionSource: "",
    collectionTrade: "",
    collectionLoadedAt: 0,
    quality: null,
    retention: null,
    qualityState: 'open',
    qualityOffset: 0,
    edgeAutomation: null,
    reviews: null,
    reviewBase: null,
    selectedGroupKey: "",
    selectedReviewId: "",
    selectedReviewIds: [],
    selectedMasterId: "",
    selectedDuplicateMasterIds: [],
    risk: "all",
    reviewQuery: "",
    loading: false,
    refreshing: false,
    reviewPromise: null,
    reviewSearchLoading: false,
    collectionLoading: false,
    repairing: false
  };
  var reviewSearchTimer = 0;
  var reviewSearchRequestId = 0;
  var collectionRequest = 0;
  var addressHolds = null;
  var addressHoldRequest = 0;

  function text(value) { return String(value == null ? "" : value).trim(); }
  function number(value) {
    var parsed = Number(String(value == null ? "" : value).replace(/,/g, ""));
    return isFinite(parsed) ? parsed : 0;
  }
  function escape(value) {
    if (typeof window.escapeHtml === "function") return window.escapeHtml(text(value));
    return text(value).replace(/[&<>"']/g, function(c) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function apiGet(action, params) {
    if (!window.JSDataAccessV6 || typeof window.JSDataAccessV6.read !== "function") {
      return Promise.reject(new Error("공통 데이터 연결이 준비되지 않았습니다."));
    }
    return window.JSDataAccessV6.read(action, params, {
      errorMessage: "자료를 불러오지 못했습니다."
    });
  }
  function apiPost(action, payload) {
    if (!window.JSDataAccessV6 || typeof window.JSDataAccessV6.mutate !== "function") {
      return Promise.reject(new Error("공통 데이터 연결이 준비되지 않았습니다."));
    }
    return window.JSDataAccessV6.mutate(action, payload, {
      errorMessage: "처리하지 못했습니다."
    });
  }

  window.addEventListener("js-async-mutation-finished", function(event) {
    var detail = event && event.detail || {};
    if (detail.action !== "applyReviewBatch") return;
    extraState.reviews = null;
    sessionStorage.removeItem(REVIEW_CACHE_KEY);
    if (!detail.ok) {
      message(detail.error || "매물검증 백그라운드 저장에 실패했습니다.", "error");
    }
    loadReviews(true, true);
  });
  function message(value, tone) {
    var node = document.getElementById("operationsCenterMessage");
    if (!node) return;
    node.textContent = value || "";
    node.className = "operations-center-message" + (tone ? " " + tone : "");
  }
  function saveReviewCache() {
    var data = extraState.reviewBase ||
      (!normalizedReviewQuery(extraState.reviewQuery) ? extraState.reviews : null);
    if (!data) return;
    try {
      sessionStorage.setItem(REVIEW_CACHE_KEY, JSON.stringify({
        at: Date.now(),
        data: data
      }));
    } catch (_) {}
  }
  function clearReviewCache() {
    extraState.reviews = null;
    extraState.reviewBase = null;
    try { sessionStorage.removeItem(REVIEW_CACHE_KEY); } catch (_) {}
  }
  function loadFreshReviews(silent) {
    clearReviewCache();
    var dashboardApi = window.JSOperationsDiagnosticsV7151;
    var dashboard = dashboardApi && typeof dashboardApi.getDashboard === "function"
      ? dashboardApi.getDashboard() : null;
    var dashboardReviewCount = dashboard && dashboard.pendingReview != null
      ? number(dashboard.pendingReview) : number(dashboard && dashboard.review);
    var dashboardMasterCount = dashboard && dashboard.activeMaster != null
      ? number(dashboard.activeMaster) : number(dashboard && dashboard.master);
    if (dashboard && !dashboardReviewCount && !dashboardMasterCount && !number(dashboard.raw)) {
      extraState.reviews = {ok: true, total: 0, groupCount: 0, loadedGroupCount: 0, groups: []};
      extraState.reviewBase = extraState.reviews;
      renderReviews();
      if (!silent) message("검증대상 0건 · 현재 D1 데이터가 비어 있습니다.", "success");
      return Promise.resolve();
    }
    var panel = document.getElementById("operationsReviewsPanel");
    if (panel) {
      panel.innerHTML =
        '<div class="operations-empty"><b>최신 검증자료를 확인하는 중입니다.</b>' +
        '<span>초기화·수집 결과를 현재 D1 기준으로 다시 불러옵니다.</span></div>';
    }
    return loadReviews(true, !!silent);
  }
  function restoreReviewCache() {
    try {
      var cached = JSON.parse(sessionStorage.getItem(REVIEW_CACHE_KEY) || "null");
      if (!cached || Date.now() - Number(cached.at || 0) > REVIEW_CACHE_MAX_AGE) return;
      extraState.reviews = cached.data || null;
      extraState.reviewBase = extraState.reviews;
    } catch (_) {}
  }
  function formatAt(value) {
    var raw = text(value);
    if (!raw) return "-";
    var date = new Date(typeof value === "number" || /^\d{13}$/.test(raw) ? Number(value) : raw);
    if (isNaN(date.getTime())) return raw;
    var parts = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(date).reduce(function(result, part) {
      result[part.type] = part.value; return result;
    }, {});
    return [parts.year, parts.month, parts.day].join(".") + " " + parts.hour + ":" + parts.minute;
  }

  function newSourceAdsText(result) {
    var value = result && result.newSourceAds;
    return result && result.newSourceAdsReported === true && value != null && value !== "" &&
      typeof value !== "boolean" && Number.isSafeInteger(Number(value)) && Number(value) >= 0
      ? Number(value).toLocaleString("ko-KR") : "미기록";
  }

  function resultCells(result) {
    result = result || {};
    return '<div class="collection-result-grid">' +
      '<div><b>' + (result.found == null ? '미기록' : number(result.found).toLocaleString("ko-KR")) + '</b><small>목록 확인</small></div>' +
      '<div class="new"><b>' + newSourceAdsText(result) + '</b><small>신규광고</small></div>' +
      '<div><b>' + number(result.created).toLocaleString("ko-KR") + '</b><small>신규통합매물</small></div>' +
      '<div><b>' + (number(result.merged) + number(result.updated)).toLocaleString("ko-KR") + '</b><small>통합·갱신</small></div>' +
      (result.contactCountsComplete === true ?
        '<div><b>' + number(result.contactConfirmed).toLocaleString("ko-KR") + '</b><small>공실박스 연락처 확인</small></div>' +
        '<div class="review"><b>' + number(result.contactDeferred).toLocaleString("ko-KR") + '</b><small>공실박스 연락처 보류</small></div>' :
        result.contactCountsComplete === false ? '<div><b>미기록</b><small>공실박스 연락처 집계</small></div>' : '') +
      '<div class="review"><b>' + number(result.review).toLocaleString("ko-KR") + '</b><small>검증</small></div>' +
      '<div><b>' + (result.presenceReported ? number(result.deactivated).toLocaleString("ko-KR") : '미기록') + '</b><small>원본광고 미노출</small></div>' +
      '<div><b>' + (result.presenceReported ? number(result.adsReappeared).toLocaleString("ko-KR") : '미기록') + '</b><small>광고 재등장</small></div>' +
      '<div><b>' + number(result.duplicate).toLocaleString("ko-KR") + '</b><small>중복</small></div>' +
      '<div><b>' + number(result.unchanged).toLocaleString("ko-KR") + '</b><small>기존 동일</small></div>' +
      '<div class="review"><b>' + number(result.addressDeferred).toLocaleString("ko-KR") + '</b><small>주소 보류</small></div>' +
      '<div class="fail"><b>' + number(result.failed).toLocaleString("ko-KR") + '</b><small>조회·저장 실패</small></div>' +
      (number(result.legacyUnclassifiedFailures) ? '<div class="fail"><b>' + number(result.legacyUnclassifiedFailures).toLocaleString("ko-KR") + '</b><small>이전 사유 미분류</small></div>' : '') +
      '<div class="fail"><b>' + number(result.requiredFieldExcluded).toLocaleString("ko-KR") + '</b><small>필수정보 제외</small></div>' +
    '</div>';
  }

  function collectionDiagnosticsHtml(result) {
    result = result || {};
    var count = number(result.failed) + number(result.addressDeferred) + number(result.requiredFieldExcluded) + number(result.legacyUnclassifiedFailures);
    var rows = Array.isArray(result.diagnostics) ? result.diagnostics.slice(0, 200) : [];
    if (!count && !rows.length) return "";
    return '<details class="collection-diagnostics"><summary>보류·제외·실패 사유 보기</summary>' +
      '<p>주소 보류는 목록 확인 실패가 아닙니다. 정확한 지번이 확인될 때까지 지도 등록만 보류합니다. 같은 항목에 여러 사유가 있을 수 있습니다.</p>' +
      '<div style="max-height:220px;overflow:auto;overflow-wrap:anywhere">' +
      (rows.length ? rows.map(function (row) {
        return '<p>' + escape(row.stage) + ' · 매물번호 ' + escape(row.sourceId || '확인 불가') + ' · ' + escape(row.message) + '</p>';
      }).join('') : '<p>이전 수집기는 개별 사유를 저장하지 않았습니다. 재수집 시 기록됩니다.</p>') +
      (count > rows.length && rows.length ? '<p>개별 내역 최대 200건 표시. 이전 수집기의 미기록 사유가 있을 수 있습니다.</p>' : '') + '</div></details>';
  }

  function requestEdgeAutomationState() {
    return new Promise(function(resolve) {
      var requestId = "edge-state-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      var timer = window.setTimeout(function() {
        window.removeEventListener("message", onMessage);
        resolve(null);
      }, 1400);
      function onMessage(event) {
        if (event.source !== window || !event.data || event.data.type !== "JS_AUTO_COLLECTOR_STATE_RESULT" || event.data.requestId !== requestId) return;
        window.clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(event.data.ok ? event.data.state : null);
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ type: "JS_AUTO_COLLECTOR_STATE_REQUEST", requestId: requestId }, "*");
    });
  }

  function edgeAutomationHtml() {
    var edge = extraState.edgeAutomation;
    if (!edge) return '<article class="edge-automation-card disconnected"><header><h3>Windows·Edge 자동수집</h3><span>현재 브라우저와 확장 연결 없음</span></header><p>이 표시는 수집 실패를 뜻하지 않습니다. 아래 서버 보고서의 마지막 수신 시각을 확인해 주세요.</p></article>';
    var report = edge.runReport || {};
    var run = edge.runState || {};
    var summary = report.summary || {};
    var status = run.active ? "수집 진행 중" : report.finishedAt ? "최근 실행 종료" : "실행 기록 없음";
    var normal = Math.max(0, number(summary.completed) - number(summary.deferred) - number(summary.partial));
    var problems = Array.isArray(edge.recentProblems) ? edge.recentProblems : [];
    return '<article class="edge-automation-card"><header><h3>Windows·Edge 자동수집 <small>v' + escape(edge.version) + '</small></h3><span class="' + (run.active ? 'running' : number(summary.failed) ? 'error' : 'complete') + '">' + status + '</span></header>' +
      '<p>확장 예약 ' + escape(edge.schedule || '-') + ' · 사용 대상 ' + number(edge.targetCount) + '개 · ' + (edge.enabled ? '매일 실행 사용' : '예약 꺼짐') +
      '<br>' + escape(readinessText(edge.readiness)) +
      (report.startedAt ? '<br>최근 시작 ' + escape(formatAt(report.startedAt)) + ' · 정상 ' + normal + ' · 주소보류 ' + number(summary.deferred) + ' · 부분 ' + number(summary.partial) + ' · 실패 ' + number(summary.failed) : '') + '</p>' +
      (run.active && run.progressMessage ? '<div class="edge-automation-progress"><b>' + escape(run.progressMessage) + '</b><span>' + escape(run.progressStage && run.progressStage.label || '') + ' ' + number(run.progressStage && run.progressStage.percent) + '%</span></div>' : '') +
      (problems.length ? '<details><summary>최근 확인사항 ' + problems.length + '건</summary>' + problems.map(function(row) { return '<p>' + escape(formatAt(row.at)) + ' · ' + escape(row.message) + '</p>'; }).join('') + '</details>' : '') + '</article>';
  }

  function readinessText(value) {
    var state = value || {};
    var next = state.nextAlarmAt ? '확장 다음 실행 ' + formatAt(state.nextAlarmAt) : '확장 다음 실행 미확인';
    var windows = !state.windowsCheckedAt ? 'Windows 실제 예약 미확인' :
      'Windows ' + (state.windowsSchedule || '시각 미확인') + ' · ' + (state.windowsTaskState || 'Unknown') +
      ' (' + formatAt(state.windowsCheckedAt) + ' 확인)';
    var mismatch = state.schedule && state.windowsSchedule && state.schedule !== state.windowsSchedule;
    return next + ' · ' + windows + (mismatch ? ' · ⚠ 두 예약이 다릅니다. Windows 설치 도구에서 같은 시각으로 갱신해 주세요.' : '') +
      (state.windowsCheckedAt && Date.now() - state.windowsCheckedAt > 24 * 60 * 60 * 1000 ? ' · Windows 확인이 하루 이상 지났습니다.' : '');
  }
  function serverAutomationHtml(data) {
    var automation = data.automation || {};
    var runs = automation.runs || [];
    var report = runs.find(function(run) {
      var day = new Date(Number(run.startedAt) + 9 * 3600000);
      return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === extraState.collectionDate;
    });
    if (!report && runs.length) return '<article class="edge-automation-card"><header><h3>서버에 저장된 전체 실행</h3></header><p>' +
      '최근 ' + runs.length + '회 실행 기록에 ' + escape(extraState.collectionDate) + '에 시작한 수집이 없습니다.</p></article>';
    if (!report) return '<article class="edge-automation-card"><header><h3>서버에 저장된 전체 실행</h3></header><p>' +
      escape(automation.message || '아직 보고서가 없습니다. 업데이트한 전용 수집기가 실행되면 진행·종료 기록을 서버로 전송합니다.') + '</p></article>';
    var counts = {completed: 0, deferred: 0, partial: 0, failed: 0, created: 0, newSourceAds: 0, newSourceAdsReported: !!(report.items && report.items.length)};
    (report.items || []).forEach(function(item) {
      counts[item.status] = number(counts[item.status]) + 1; counts.created += number(item.counts && item.counts.created);
      if (newSourceAdsText(item.counts) === '미기록') counts.newSourceAdsReported = false;
      else counts.newSourceAds += Number(item.counts.newSourceAds);
    });
    var status = report.active ? report.stale ? '마지막 응답 이후 10분 경과 · 실행 여부 확인 필요' : '실행 중'
      : report.reconciled ? '실행 종료 · 서버 기록 확인' : '실행 종료';
    var itemLabels = {completed: '완료', deferred: '주소 보류', partial: '부분 완료', failed: '실패',
      waiting: '대기', pending: '대기', running: '진행 중', retrying: '재시도 중', retry_wait: '재시도 대기', skipped: '제외'};
    var sourceLabels = {naver: '네이버', daangn: '당근', gongsil: '공실박스'};
    var reasonLabels = {login: '로그인 필요', blocked: '사이트가 접속을 막음', site_changed: '사이트 방식 변경', not_ready: '사이트 화면이 늦게 열림',
      count_changed: '수집 중 매물 수 변경', server_busy: '서버 혼잡', save_failed: '일부 저장 실패', presence_unverified: '내려간 광고 확인 보류',
      tab_closed: '수집 창 닫힘', timeout: '시간 초과', network: '인터넷 연결 끊김', stopped: '직접 중지', unknown: '이유 확인 필요'};
    return '<article class="edge-automation-card"><header><h3>서버에 저장된 전체 실행</h3><span>' + escape(status) + '</span></header><p>' +
      '시작 ' + escape(formatAt(report.startedAt)) + ' · 마지막 수신 ' + escape(formatAt(report.reportedAt)) +
      (report.reconciled && report.finishedAt ? ' · 서버 완료 ' + escape(formatAt(report.finishedAt)) : '') +
      '<br>정상 ' + counts.completed + ' · 주소보류 ' + counts.deferred + ' · 부분 ' + counts.partial + ' · 실패 ' + counts.failed +
      ' · 이번 실행 신규광고 ' + newSourceAdsText(counts) + ' · 신규통합매물 ' + counts.created + '<br>' + escape(readinessText(report.readiness)) + '</p>' +
      '<details><summary>출처·구별 실행 결과</summary><ul class="collection-run-items">' +
      (report.items || []).map(function(item) {
        return '<li>' + escape([sourceLabels[item.source], item.district, item.tradeType === 'sale' ? '매매' : '임대'].filter(Boolean).join(' ')) +
          ' · ' + escape(itemLabels[item.status] || '확인 필요') + (reasonLabels[item.reason] ? ' · ' + escape(reasonLabels[item.reason]) : '') + (item.serverConfirmed ? ' (서버 확인)' : '') + '</li>';
      }).join('') + '</ul></details></article>';
  }

  function addressHoldsHtml() {
    var copy = '<header><h3>당근 주소 보류</h3></header><p>최근 30일 동안 주소 미확인으로 기록된 광고입니다.</p>';
    if (!addressHolds) return copy + '<button type="button" onclick="loadCollectorAddressHolds(\'unlinked\',0)">보류 내역 보기</button>';
    var view = addressHolds;
    var counts = view.counts || {};
    var buttons = [["unlinked", "미등록"], ["linked", "기존 매물 연결"]].map(function(entry) {
      return '<button type="button" aria-pressed="' + (view.group === entry[0]) + '" onclick="loadCollectorAddressHolds(\'' + entry[0] + '\',0)">' +
        entry[1] + (counts[entry[0]] == null ? '' : ' ' + number(counts[entry[0]]).toLocaleString("ko-KR") + '건') + '</button>';
    }).join('');
    var controls = '<div class="collection-hold-actions">' + buttons + '</div>';
    if (view.loading) return copy + controls + '<p role="status">주소 보류를 불러오는 중입니다.</p>';
    if (view.error) return copy + controls + '<p role="status">' + escape(view.error) + '</p>';
    var rows = (view.rows || []).map(function(row) {
      return '<tr><td>' + escape(row.sourceId) + '</td><td>' + (row.tradeType === 'sale' ? '매매' : '임대') +
        '</td><td>' + escape(formatAt(row.firstAt)) + '</td><td>' + escape(formatAt(row.lastAt)) +
        '</td><td>' + number(row.occurrences).toLocaleString('ko-KR') + '</td></tr>';
    }).join('');
    var page = '<div class="collection-hold-actions">' +
      (view.offset > 0 ? '<button type="button" onclick="loadCollectorAddressHolds(\'' + view.group + '\',' + Math.max(0, view.offset - view.limit) + ')">이전</button>' : '') +
      (view.offset + view.limit < number(counts[view.group]) ? '<button type="button" onclick="loadCollectorAddressHolds(\'' + view.group + '\',' +
        (view.offset + view.limit) + ')">다음</button>' : '') +
      '<button type="button" onclick="loadCollectorAddressHolds(\'' + view.group + '\',' + number(view.offset) + ')">새로고침</button></div>';
    return copy + controls + (rows ? '<div class="collection-table-wrap"><table class="collection-table"><thead><tr>' +
      '<th>원본 매물번호</th><th>거래</th><th>첫 보류 기록</th><th>최근 확인</th><th>기록 횟수</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' : '<p>이 분류에 해당하는 보류 매물이 없습니다.</p>') + page;
  }

  window.loadCollectorAddressHolds = function(group, offset) {
    var request = ++addressHoldRequest;
    var tradeType = extraState.collectionTrade;
    function paint() {
      var panel = document.getElementById("operationsAddressHolds");
      if (panel) panel.innerHTML = addressHoldsHtml();
    }
    addressHolds = {group: group, offset: offset, tradeType: tradeType, loading: true,
      counts: addressHolds && addressHolds.tradeType === tradeType ? addressHolds.counts : null};
    paint();
    return apiGet("collectorAddressHolds", {group: group, offset: offset, tradeType: tradeType}).then(function(result) {
      if (request !== addressHoldRequest) return;
      addressHolds = result;
      paint();
    }).catch(function(error) {
      if (request !== addressHoldRequest) return;
      addressHolds = {group: group, offset: offset, tradeType: tradeType, error: error.message};
      paint();
    });
  };
  function collectionDayHtml(data) {
    var summary = data.daySummary || {};
    var options = ['', '네이버', '당근', '공실박스'].map(function(source) { return '<option value="' + escape(source) + '"' + (extraState.collectionSource === source ? ' selected' : '') + '>' + escape(source || '모든 출처') + '</option>'; }).join('');
    var header = '<section class="collection-day-summary"><div class="collection-toolbar"><div><strong>날짜·구별 수집 요약</strong><span>' + escape(summary.policy || '') + '</span></div>' +
      '<div class="collection-filter-controls"><label>날짜 <input type="date" value="' + escape(extraState.collectionDate) + '" onchange="setCollectionReportFilter(\'date\',this.value)"></label>' +
      '<label>출처 <select onchange="setCollectionReportFilter(\'source\',this.value)">' + options + '</select></label>' +
      '<label>거래 <select onchange="setCollectionReportFilter(\'trade\',this.value)">' + [['','전체'],['lease','임대'],['sale','매매']].map(function(entry) { return '<option value="' + entry[0] + '"' + (extraState.collectionTrade === entry[0] ? ' selected' : '') + '>' + entry[1] + '</option>'; }).join('') + '</select></label></div></div>';
    if (data.daySummary === null) return header + '<p role="status">' +
      (extraState.collectionLoading ? '선택한 조건으로 조회 중입니다.' : '선택한 조건의 수집 요약을 불러오지 못했습니다.') + '</p></section>';
    return header + resultCells(summary.totals || {}) +
      (summary.totals && summary.totals.unknownNewSourceAdsScopes ? '<p>신규광고 미기록 ' + number(summary.totals.unknownNewSourceAdsScopes) + '개 범위 · 기록된 범위의 신규광고 ' + number(summary.totals.newSourceAdsKnownTotal).toLocaleString('ko-KR') + '건은 부분합이며 전체 합계가 아닙니다.</p>' : '') +
      (summary.totals && summary.totals.unknownFound ? '<p>목록 수 미기록 ' + number(summary.totals.unknownFound) + '개 범위는 합계에서 제외했습니다.</p>' : '') +
      (data.historyTruncated ? '<p>조회 상한에 도달해 일부 이전 기록은 제외됐을 수 있습니다.</p>' : '') +
      '<div class="collection-coverage">' + (summary.districtCoverage || []).map(function(row) { return '<p><b>' + escape(row.source) + '</b> ' + row.districts.map(function(item) { return escape(item.district) + ' ' + (item.state === 'complete' ? '완료' : item.state === 'scope-only' ? '선택 범위 확인' : item.state === 'missing' ? '기록 없음' : '진행·확인 필요'); }).join(' · ') + '</p>'; }).join('') + '</div>' +
      '<div class="collection-table-wrap"><table class="collection-table"><thead><tr><th>출처·범위</th><th>목록 확인</th><th>신규광고</th><th>신규통합매물</th><th>변경·통합</th><th>기존 동일</th><th>주소 보류</th><th>실패</th><th>원본광고 미노출</th><th>판정 상태</th></tr></thead><tbody>' +
      (summary.items || []).map(function(row) { return '<tr><td>' + escape(row.source + ' · ' + row.scope) + '</td><td>' + (row.found == null ? '미기록' : number(row.found).toLocaleString('ko-KR')) + '</td><td>' + newSourceAdsText(row) + '</td><td>' + number(row.created) + '</td><td>' + (number(row.updated) + number(row.merged)) + '</td><td>' + number(row.unchanged) + '</td><td>' + number(row.addressDeferred) + '</td><td>' + number(row.failed) + '</td><td>' + (row.presenceReported ? number(row.deactivated) : '미기록') + '</td><td>' + escape(row.presenceReported ? (row.presenceScopeEstablished ? '비교 기준 저장' : row.presenceTracking ? '동일 범위 비교 완료' : '종료 판정 보류') : (row.complete ? '목록 확인 완료' : row.status)) + '</td></tr>' +
        (row.anomaly ? '<tr><td colspan="10">⚠ ' + escape(row.anomaly) + '</td></tr>' : ''); }).join('') + '</tbody></table></div></section>';
  }

  function loadOperationsQuality() {
    return Promise.all([
      apiGet('operationsQualityHolds', {state: extraState.qualityState, offset: extraState.qualityOffset, limit: 50}).catch(function(error) { return {error: error.message}; }),
      apiGet('operationsRetentionStatus').catch(function(error) { return {error: error.message}; })
    ]).then(function(results) {
      extraState.quality = results[0]; extraState.retention = results[1];
      renderOperationsQuality(); renderOperationsRetention();
    });
  }
  function renderOperationsQuality() {
    var host = document.getElementById('operationsQualitySummary');
    if (!host) return;
    var data = extraState.quality;
    if (!data) { host.innerHTML = '<p>공개 보류 검수 자료를 확인하는 중입니다.</p>'; return; }
    if (data.error) { host.innerHTML = '<p>공개 보류 검수: ' + escape(data.error) + '</p>'; return; }
    var summary = data.summary || {};
    host.innerHTML = '<section class="operations-quality-box"><div class="collection-toolbar"><div><strong>공개 보류 검수함</strong><span>' + escape(data.description) + '</span></div>' +
      '<select aria-label="공개 보류 검수 상태" onchange="changeOperationsQualityState(this.value)">' + [['open','검수 대기'],['resolved','해제 완료'],['dismissed','판정 제외'],['all','전체 이력']].map(function(entry) { return '<option value="' + entry[0] + '"' + (extraState.qualityState === entry[0] ? ' selected' : '') + '>' + entry[1] + '</option>'; }).join('') + '</select></div>' +
      '<p>공개 차단 ' + number(summary.openBlocking) + '건 · 비차단 참고 ' + number(summary.openNonBlocking) + '건 · 검수 완료 ' + (number(summary.resolved) + number(summary.dismissed)) + '건</p>' +
      (data.rows || []).map(function(row, index) {
        return '<article class="operations-quality-item"><b>' + escape(row.title || row.propertyId) + '</b><p>' + escape([row.address, row.room].filter(Boolean).join(' ')) + '</p><p>' +
          escape(row.reason) + ' · ' + (row.blocksPublication && row.state === 'open' ? '공개 보류' : '공개 차단 없음') +
          (row.tradeType === 'sale' ? ' · 매매' : ' · 보증금 ' + escape(row.deposit == null ? '미확인' : row.deposit) + ' / 월세 ' + escape(row.monthlyRent == null ? '미확인' : row.monthlyRent) + '만원') + '</p><details><summary>원본·검수 근거 보기</summary>' +
          (row.sources || []).map(function(source) { return '<p>' + escape(source.source) + ' · ' + escape(source.active ? '활성' : '비활성') + ' · ' +
            (source.tradeType === 'sale' ? '매매' : escape(source.deposit == null ? '미확인' : source.deposit) + ' / ' + escape(source.monthlyRent == null ? '미확인' : source.monthlyRent) + '만원') + ' · ' +
            (source.sourceUrl ? '<a target="_blank" rel="noopener noreferrer" href="' + escape(source.sourceUrl) + '">원본 확인 ↗</a>' : '원본 링크 없음') + '</p>'; }).join('') +
          '<pre class="operations-quality-evidence">' + escape(JSON.stringify(row.evidence || {}, null, 2)) + '</pre>' +
          (row.resolvedAt ? '<p>검수 ' + escape(formatAt(row.resolvedAt)) + ' · ' + escape(row.resolvedBy) + ' · ' + escape(row.resolution && row.resolution.note) + '</p>' : '') + '</details>' +
          (row.releaseSupported ? '<button type="button" onclick="openOperationsQualityReview(' + index + ')">원본 확인 후 개별 검수</button>' : '<p>' + escape(row.issueCode === 'address_lookup_unresolved' && row.releaseNotice
            ? row.releaseNotice : '거래유형·원본 근거 확인이 필요합니다. 이 화면에서 일괄 해제하거나 가격을 추정하지 않습니다.') + '</p>') + '</article>';
      }).join('') + (!(data.rows || []).length ? '<p>해당 상태의 검수 자료가 없습니다.</p>' : '') +
      '<p>' + number(data.offset) + '번 이후 ' + (data.rows || []).length + ' / ' + number(data.total) + '건 ' +
      (data.offset ? '<button onclick="pageOperationsQuality(-1)">이전</button>' : '') +
      (data.offset + (data.rows || []).length < data.total ? '<button onclick="pageOperationsQuality(1)">다음</button>' : '') + '</p></section>';
  }
  window.changeOperationsQualityState = function(value) { extraState.qualityState = value; extraState.qualityOffset = 0; return loadOperationsQuality(); };
  window.pageOperationsQuality = function(direction) { extraState.qualityOffset = Math.max(0, extraState.qualityOffset + direction * 50); return loadOperationsQuality(); };
  function renderOperationsRetention() {
    var host = document.getElementById('operationsRetentionSummary');
    if (!host) return;
    var data = extraState.retention;
    if (!data) return;
    if (data.error) { host.innerHTML = '<p>수집기록 정리 상태: ' + escape(data.error) + '</p>'; return; }
    var policy = data.policy || {}, report = data.lastReport;
    host.innerHTML = '<section class="operations-retention-box"><strong>수집 기록 백업·자동정리</strong><p>원문 ' + number(policy.rawDays) + '일 · 실행 기록 ' + number(policy.sessionDays) +
      '일 · 1회 검사 상한 종류별 ' + number(policy.batchLimit) + '행 · ' + escape(policy.mode === 'archive' ? '백업 검증 후 정리' : '삭제 없는 점검') + '</p><p>다음 실행 ' + escape(formatAt(data.nextRunAt)) +
      ' · 마지막 기록 ' + escape(formatAt(data.lastUpdatedAt)) + ' · ' + (data.running ? '점검 실행 중' : '대기') + '</p>' +
      (report ? '<p>최근 검사: 원문 ' + number(report.scanned.raw) + ' / 실행기록 ' + number(report.scanned.sessions) + ' · 조건 제외: 원문 ' + number(report.excludedInLastScan.raw) + ' / 실행기록 ' + number(report.excludedInLastScan.sessions) +
        '</p><p>정리 완료: 원문 ' + number(report.deleted.raw) + ' / 실행기록 ' + number(report.deleted.sessions) + ' · 백업 ' + (report.archiveVerified ? '내용 검증 완료' : report.archiveKey ? '검증 확인 필요' : '이번 점검 저장 대상 없음') +
        '</p>' + (report.error ? '<p>' + escape(report.error) + '</p>' : '') + (report.archiveKey ? '<details><summary>복구용 백업 경로</summary><code>' + escape(report.archiveKey) + '</code><p>자료 복구는 원본·현재 값을 대조하는 관리자 작업이 필요합니다.</p></details>' : '') : '<p>아직 자동정리 결과가 없습니다.</p>') +
      '<p>' + escape(data.notice) + ' 전체 잔여 건수와 예상 완료시간은 아직 집계하지 않습니다.</p></section>';
  }
  window.openOperationsQualityReview = function(index) {
    var row = extraState.quality && extraState.quality.rows && extraState.quality.rows[index];
    if (!row || !row.releaseSupported) return;
    var dialog = document.getElementById('operationsQualityDialog');
    if (dialog) dialog.remove();
    dialog = document.createElement('dialog'); dialog.id = 'operationsQualityDialog'; dialog.className = 'operations-quality-box';
    dialog.setAttribute('aria-labelledby', 'operationsQualityDialogTitle');
    dialog.innerHTML = '<form id="operationsQualityReviewForm"><h3 id="operationsQualityDialogTitle">원본 확인 후 공개 보류 검수</h3><p>' + escape(row.releaseNotice) + '</p>' +
      '<p><label>확인한 활성 원본 <select name="sourceUrl" required><option value="">직접 확인한 원본 선택</option>' + (row.sources || []).filter(function(source) { return source.active && source.sourceUrl; }).map(function(source) { return '<option value="' + escape(source.sourceUrl) + '">' + escape(source.source + ' ' + source.sourceListingId) + '</option>'; }).join('') + '</select></label></p>' +
      '<p><label>확인한 보증금(만원) <input name="deposit" type="number" min="0" step="1" required></label></p><p><label>확인한 월세(만원) <input name="monthlyRent" type="number" min="0" step="1" required></label></p>' +
      '<p><label>검수 근거 <textarea name="note" minlength="12" maxlength="2000" required placeholder="원본에서 확인한 거래유형·주소·조건과 확인 내용을 기록해 주세요."></textarea></label></p>' +
      '<p><label><input type="checkbox" name="confirmed" required>원본에서 임대 거래임을 확인했고 주소·호실·금액이 현재 매물과 일치합니다.</label></p>' +
      '<p role="status" id="operationsQualityReviewStatus"></p><button type="submit">근거를 기록하고 이 보류만 해제</button> <button type="button" onclick="document.getElementById(\'operationsQualityDialog\').close()">취소</button></form>';
    document.body.appendChild(dialog); dialog.showModal();
    dialog.querySelector('form').addEventListener('submit', function(event) {
      event.preventDefault(); var form = event.currentTarget; if (!form.reportValidity()) return;
      var button = form.querySelector('button[type=submit]'); button.disabled = true;
      apiPost('resolveOperationsQualityHold', {listingId: row.listingId, issueCode: row.issueCode, expectedVersion: row.version,
        expectedHoldUpdatedAt: row.updatedAt, resolutionState: 'resolved', evidence: {note: form.elements.note.value,
          sourceUrl: form.elements.sourceUrl.value, tradeType: 'lease', deposit: Number(form.elements.deposit.value), monthlyRent: Number(form.elements.monthlyRent.value)}
      }).then(function(result) {
        dialog.close(); message(result.message || '검수 근거를 기록했습니다. 다른 공개 보류가 있으면 계속 차단됩니다.', 'success');
        if (typeof window.loadSheet === 'function') window.loadSheet(true);
        return loadOperationsQuality();
      }).catch(function(error) { document.getElementById('operationsQualityReviewStatus').textContent = error.message; })
        .finally(function() { button.disabled = false; });
    });
  };

  function renderCollections() {
    var panel = document.getElementById("operationsCollectionsPanel");
    if (!panel) return;
    var data = extraState.collection || {};
    var sources = data.sources || [];
    var raw = data.raw || {};
    panel.innerHTML = '<div class="collection-overview">' +
      '<div class="collection-toolbar"><div><strong>매일 수집현황</strong><span>수집기는 응답속도에 따라 묶음 크기를 자동조절하며, 중단되면 마지막 성공 지점부터 이어집니다.</span></div>' +
      '<div><button type="button" onclick="window.open(\'/collector-install.html\',\'_blank\',\'noopener\')">통합 수집 버튼 설치</button> ' +
      '<button type="button" onclick="refreshCollectionStatus()">새로고침</button></div></div>' +
      edgeAutomationHtml() + serverAutomationHtml(data) + collectionDayHtml(data) +
      (data.addressHoldsAvailable ? '<article id="operationsAddressHolds" class="edge-automation-card collection-address-holds">' + addressHoldsHtml() + '</article>' : '') +
      '<div class="collection-source-grid">' + sources.map(function(source) {
        var statusClass = source.complete ? "complete" : (number(source.lastResult && source.lastResult.failed) ? "error" : "");
        return '<article class="collection-source-card"><header><h3>' + escape(source.source) + '</h3>' +
          '<span class="' + statusClass + '">' + escape(source.lastStatus || "수집 전") + '</span></header>' +
          '<p>최근 범위 1회 결과 · ' + escape(formatAt(source.lastAt)) + ' · ' + escape(source.lastScope || "수집 기록 없음") +
          '<br>완전수집 ' + (source.complete ? "Y" : "N") +
          (source.collectorVersion ? ' · v' + escape(source.collectorVersion) : '') +
          (source.completionIssues && source.completionIssues.length ? '<br>확인: ' + escape(source.completionIssues.join(', ')) : '') +
          (source.guidance ? '<br>' + escape(source.guidance) : '') +
          '</p>' + resultCells(source.lastResult) + collectionDiagnosticsHtml(source.lastResult) + '</article>';
      }).join("") + '</div>' +
      '<div class="collection-toolbar"><div><strong>수집원본 최신상태</strong><span>전체 ' + number(raw.total).toLocaleString("ko-KR") +
      '건 · 처리대기 ' + number(raw.pending).toLocaleString("ko-KR") + '건 · 오류 ' + number(raw.error).toLocaleString("ko-KR") +
      '건 · 검증대기 ' + number(data.pendingReview).toLocaleString("ko-KR") + '건</span></div></div>' +
      '<div class="collection-table-wrap"><table class="collection-table"><thead><tr><th>완료시각</th><th>출처</th><th>범위</th><th>완전</th><th>발견</th><th>신규광고</th><th>신규통합매물</th><th>통합·갱신</th><th>검증</th><th>중복</th><th>실패</th><th>상태</th></tr></thead><tbody>' +
      (data.recent || []).map(function(row) {
        var diagnostics = collectionDiagnosticsHtml(row);
        return '<tr><td>' + escape(formatAt(row.endedAt)) + '</td><td>' + escape(row.source) + '</td><td>' + escape(row.scope) +
          '</td><td class="' + (row.complete ? "ok" : "warn") + '">' + (row.complete ? "Y" : "N") +
          '</td><td>' + (row.found == null ? '미기록' : number(row.found)) + '</td><td>' + newSourceAdsText(row) + '</td><td>' + number(row.created) + '</td><td>' +
          (number(row.merged) + number(row.updated)) + '</td><td>' + number(row.review) + '</td><td>' +
          number(row.duplicate) + '</td><td>' + number(row.failed) + '</td><td>' + escape(row.status) + '</td></tr>' +
          (diagnostics ? '<tr><td colspan="12">' + diagnostics + '</td></tr>' : '');
      }).join("") + '</tbody></table></div><div id="operationsQualitySummary"></div><div id="operationsRetentionSummary"></div></div>';
    renderOperationsQuality();
    renderOperationsRetention();
  }

  function riskFilteredGroups() {
    var groups = extraState.reviews && extraState.reviews.groups || [];
    return groups.filter(function(group) {
      return extraState.risk === "all" || group.risk === extraState.risk;
    });
  }
  function normalizedReviewQuery(value) {
    return text(value).toLowerCase().replace(/\s+/g, "").replace(/[()]/g, "");
  }
  function reviewGroupSearchText(group) {
    var values = [group && group.address, group && group.room];
    (group && group.candidates || []).forEach(function(candidate) {
      values.push(candidate.address, candidate.room, candidate.buildingName);
    });
    (group && group.items || []).forEach(function(item) {
      values.push(item.address, item.room, item.buildingName, item.sourceId);
    });
    return normalizedReviewQuery(values.map(text).filter(Boolean).join(" "));
  }
  function filteredGroups() {
    var query = normalizedReviewQuery(extraState.reviewQuery);
    return riskFilteredGroups().filter(function(group) {
      return !query || reviewGroupSearchText(group).indexOf(query) >= 0;
    });
  }
  function focusReviewAddressSearch() {
    window.requestAnimationFrame(function() {
      var input = document.getElementById("reviewAddressSearch");
      if (!input) return;
      input.focus();
      var length = input.value.length;
      if (typeof input.setSelectionRange === "function") input.setSelectionRange(length, length);
    });
  }
  function searchAllReviews(query) {
    query = text(query);
    var normalized = normalizedReviewQuery(query);
    reviewSearchRequestId += 1;
    var requestId = reviewSearchRequestId;
    if (reviewSearchTimer) window.clearTimeout(reviewSearchTimer);
    reviewSearchTimer = 0;
    if (!normalized) {
      extraState.reviewSearchLoading = false;
      if (extraState.reviewBase) {
        extraState.reviews = extraState.reviewBase;
        extraState.selectedGroupKey = "";
        clearReviewSelection();
        renderReviews();
        focusReviewAddressSearch();
      } else {
        loadReviews(true, true).then(focusReviewAddressSearch);
      }
      return;
    }
    if (normalized.length < 2) return;
    message("전체 검증매물에서 ‘" + query + "’ 주소를 검색하는 중입니다…", "loading");
    reviewSearchTimer = window.setTimeout(function() {
      extraState.reviewSearchLoading = true;
      apiGet("reviewWorkspace", {query: query}).then(function(data) {
        if (requestId !== reviewSearchRequestId ||
            normalizedReviewQuery(extraState.reviewQuery) !== normalized) return;
        extraState.reviews = data;
        extraState.selectedGroupKey = "";
        clearReviewSelection();
        renderReviews();
        focusReviewAddressSearch();
        message(
          "전체 검증 " + number(data.allPendingTotal || data.total).toLocaleString("ko-KR") +
          "건에서 ‘" + query + "’ 검색 · " +
          number(data.groupCount).toLocaleString("ko-KR") + "개 주소 · " +
          number(data.total).toLocaleString("ko-KR") + "건",
          "success"
        );
      }).catch(function(error) {
        if (requestId === reviewSearchRequestId) message(error.message, "error");
      }).finally(function() {
        if (requestId === reviewSearchRequestId) extraState.reviewSearchLoading = false;
      });
    }, 350);
  }
  function selectedGroup() {
    var groups = filteredGroups();
    return groups.filter(function(group) { return group.groupKey === extraState.selectedGroupKey; })[0] || groups[0] || null;
  }
  function selectedReviewItem(group) {
    if (!group || !group.items || !group.items.length) return null;
    return group.items.filter(function(item) {
      return item.reviewId === extraState.selectedReviewId;
    })[0] || group.items[0];
  }
  function selectedReviewItems(group) {
    if (!group || !group.items || !group.items.length) return [];
    var selected = {};
    (extraState.selectedReviewIds || []).forEach(function(reviewId) {
      selected[text(reviewId)] = true;
    });
    return group.items.filter(function(item) { return !!selected[text(item.reviewId)]; });
  }
  function clearReviewSelection() {
    extraState.selectedReviewId = "";
    extraState.selectedReviewIds = [];
    extraState.selectedMasterId = "";
    extraState.selectedDuplicateMasterIds = [];
  }
  function values(item) {
    return '<div class="review-values">' +
      '<div><small>보증금</small><b>' + escape(item.deposit) + '</b></div>' +
      '<div><small>월세</small><b>' + escape(item.rent) + '</b></div>' +
      '<div><small>평수</small><b>' + escape(item.area) + '</b></div>' +
      '<div><small>층·호실</small><b>' + escape(item.room || "-") + '</b></div>' +
      '<div><small>구분</small><b>' + escape(item.category || "-") + '</b></div>' +
      '<div><small>출처</small><b>' + escape(item.source || "-") + '</b></div>' +
    '</div>';
  }
  function compactValues(item) {
    return '<span class="review-rental-values">' +
      '<span><b>보</b> ' + escape(item.deposit || "-") + '</span>' +
      '<span><b>월</b> ' + escape(item.rent || "-") + '</span>' +
      '<span><b>평</b> ' + escape(item.area || "-") + '</span></span>' +
      '<span><b>층·호</b> ' + escape(item.room || "-") + '</span>' +
      '<span><b>구분</b> ' + escape(item.category || "-") + '</span>' +
      '<span><b>출처</b> ' + escape(item.source || "-") + '</span>';
  }
  function candidateGroupIndex(candidates, propertyId) {
    return Math.max(0, candidates.map(function(candidate) {
      return text(candidate.propertyId);
    }).indexOf(text(propertyId)));
  }
  function itemMatchInfo(item, candidates) {
    var safeIds = (item.safeCandidateIds || []).map(text).filter(Boolean);
    if (item.autoDecision === "create") {
      return {className: "review-match-different", label: "다른매물 · " + text(item.matchReason || "층·호실이 다름")};
    }
    if (item.autoDecision === "review") {
      return {className: "review-match-ambiguous", label: "직접확인 · " + text(item.matchReason || "식별정보 부족")};
    }
    if (!safeIds.length) return {className: "review-match-ambiguous", label: "직접확인 · 식별정보 부족"};
    if (safeIds.length > 1) {
      return {className: "review-match-ambiguous", label: "복수 후보 · 대표를 직접 선택"};
    }
    var matchedId = safeIds[0];
    var index = candidateGroupIndex(candidates, matchedId);
    var candidate = candidates[index] || {};
    var areaDiff = Math.abs(number(candidate.area) - number(item.area));
    var exact = areaDiff < 0.0001;
    return {
      className: "review-match-group-" + (index % 4),
      label: "같은매물 · 기존 " + (index + 1) + "번 · " +
        text(item.matchReason || (exact ? "임대조건 일치" : "평수차 " + areaDiff.toFixed(1)))
    };
  }
  function selectedItemsMatchMaster(group) {
    var masterId = text(extraState.selectedMasterId);
    if (!masterId) return false;
    var items = selectedReviewItems(group);
    return !!items.length && items.every(function(item) {
      return (item.safeCandidateIds || []).map(text).indexOf(masterId) >= 0;
    });
  }
  function renderReviews() {
    var panel = document.getElementById("operationsReviewsPanel");
    if (!panel) return;
    var data = extraState.reviews || {};
    var groups = filteredGroups();
    var queueGroups = riskFilteredGroups();
    var group = selectedGroup();
    if (group) extraState.selectedGroupKey = group.groupKey;
    var filters = ["all", "높음", "중간", "낮음"];
    panel.innerHTML = '<div class="review-toolbar"><div><strong>매물검증 연속처리</strong><span>왼쪽 기존 통합매물과 오른쪽 신규 원본매물을 비교해 동일매물·다른매물·보류만 선택하세요.</span></div>' +
      '<div class="review-toolbar-actions"><button type="button" title="같은 주소에 기존 대표매물이 정확히 1개인 검증 원본만 그 대표매물의 동일매물로 연결합니다. 대표정보는 바꾸지 않습니다." onclick="mergeSingleCandidateReviews()">기존매물 1건 자동합치기</button>' +
      '<button type="button" title="명확한 동일매물과 다른매물을 자동 확정하고 실제 판단이 필요한 매물만 남깁니다." onclick="repairRoomlessExactReviews()">자동분류 정리</button>' +
      '<button type="button" onclick="refreshReviewWorkspace()">새로고침</button></div></div>' +
      '<div class="review-workspace"><aside class="review-queue"><div class="review-queue-tools">' +
      '<label class="review-address-search"><span>주소검색</span><input id="reviewAddressSearch" type="search" ' +
        'value="' + escape(extraState.reviewQuery) + '" placeholder="동·지번·도로명·건물명" autocomplete="off" ' +
        'oninput="setReviewAddressSearch(this.value)"><button id="reviewAddressSearchClear" type="button" ' +
        'onclick="clearReviewAddressSearch()" aria-label="주소검색 지우기"' +
        (text(extraState.reviewQuery) ? '' : ' hidden') + '>지우기</button></label>' +
      '<small id="reviewAddressSearchCount">' + groups.length + '개 주소' +
        (text(extraState.reviewQuery) ? ' 검색됨' : '') + '</small>' +
      '<div class="review-filter-buttons">' +
      filters.map(function(filter) {
        return '<button type="button" class="' + (extraState.risk === filter ? "active" : "") +
          '" onclick="setReviewRiskFilter(\'' + filter + '\')">' + (filter === "all" ? "전체" : filter) + '</button>';
      }).join("") + '</div></div>' +
      queueGroups.map(function(entry) {
        var visible = groups.indexOf(entry) >= 0;
        return '<button type="button" class="review-group-button ' +
          (entry.groupKey === extraState.selectedGroupKey ? "active" : "") +
          '" data-review-group-key="' + escape(entry.groupKey) + '"' + (visible ? '' : ' hidden') +
          '" onclick="selectReviewGroup(\'' + escape(entry.groupKey) + '\')"><b>' + number(entry.score) + '점</b><strong>' +
          escape(entry.address || "주소 확인 필요") + '</strong><span>' + escape(entry.room || "호실 없음") +
          ' · ' + escape(entry.risk) + ' 위험</span><small>' + number(entry.count) + '건 묶음 · ' +
          escape(entry.recommendation) + '</small></button>';
      }).join("") +
      '<div id="reviewAddressSearchEmpty" class="operations-empty"' + (groups.length ? ' hidden' : '') + '><b>' +
        (text(extraState.reviewQuery) ? '검색되는 주소가 없습니다.' : '검증할 매물이 없습니다.') + '</b><span>' +
        (text(extraState.reviewQuery) ? '동·지번·도로명 또는 건물명을 다시 입력해 주세요.' :
          '확실한 신규와 중복은 자동처리되었습니다.') + '</span></div>' +
      '</aside><main class="review-detail">' + renderReviewDetail(group) + '</main></div>';
  }
  function renderReviewDetail(group) {
    if (!group) return '<div class="operations-empty"><b>처리할 항목이 없습니다.</b></div>';
    if (!group.items || !group.items.length) return '<div class="operations-empty"><b>처리할 항목이 없습니다.</b></div>';
    var validIds = {};
    group.items.forEach(function(entry) { validIds[text(entry.reviewId)] = true; });
    extraState.selectedReviewIds = (extraState.selectedReviewIds || []).filter(function(reviewId) {
      return !!validIds[text(reviewId)];
    });
    var selectedIds = {};
    extraState.selectedReviewIds.forEach(function(reviewId) { selectedIds[text(reviewId)] = true; });
    var selectedCount = extraState.selectedReviewIds.length;
    var candidates = group.candidates || [];
    var candidateIds = candidates.map(function(candidate) { return text(candidate.propertyId); });
    if (candidateIds.length === 1 && candidateIds.indexOf(text(extraState.selectedMasterId)) < 0) {
      extraState.selectedMasterId = candidateIds[0];
    }
    if (candidateIds.indexOf(text(extraState.selectedMasterId)) < 0) {
      extraState.selectedMasterId = "";
    }
    extraState.selectedDuplicateMasterIds = (extraState.selectedDuplicateMasterIds || [])
      .map(text)
      .filter(function(propertyId) {
        return candidateIds.indexOf(propertyId) >= 0 && propertyId !== text(extraState.selectedMasterId);
      });
    var duplicateSelection = {};
    extraState.selectedDuplicateMasterIds.forEach(function(propertyId) {
      duplicateSelection[propertyId] = true;
    });
    var selectedMasterId = text(extraState.selectedMasterId);
    var safeMerge = selectedItemsMatchMaster(group);
    var manualMergeReady = !!selectedCount && !!selectedMasterId && !safeMerge;
    return '<div class="review-summary"><div><h3>' + escape(group.address || "주소 확인 필요") + '</h3><p>' +
      escape(group.room || "호실 없음") + ' · 중복후보 ' + candidates.length + '개 · 수집원본 ' +
      group.items.length + '개</p></div><span class="review-risk">' + escape(group.risk) + ' 위험 · ' +
      number(group.score) + '점</span></div>' +
      '<section class="review-existing-panel"><header class="review-section-heading">' +
        '<div><span class="review-existing-badge">기존매물</span><strong>통합 대상 ' +
          candidates.length + '건</strong></div>' +
        '<small>동일한 실제 공간 1건을 선택해야 연결됩니다. 다른 기존매물은 별도로 정리합니다.</small>' +
      '</header><div class="review-existing-list">' +
      (candidates.length ? candidates.map(function(candidate, candidateIndex) {
        var propertyId = text(candidate.propertyId);
        var isMaster = propertyId === selectedMasterId;
        var encodedPropertyId = encodeURIComponent(text(candidate.propertyId));
        return '<article class="review-candidate review-candidate-compact review-match-group-' +
          (candidateIndex % 4) +
          (isMaster ? ' selected-master' : '') + '">' +
          '<div class="review-master-controls">' +
            '<label><input type="radio" name="reviewMasterTarget" value="' + escape(propertyId) + '"' +
              (isMaster ? ' checked' : '') + ' onchange="selectReviewMaster(\'' +
              escape(propertyId) + '\')"><span>동일 공간</span></label>' +
          '</div>' +
          '<div class="review-compact-main"><header><h4><span class="review-match-number">기존 ' +
            (candidateIndex + 1) + '</span> ' +
            escape(candidate.buildingName || "기존 대표매물") +
          '</h4><span>' + escape(candidate.source) + '</span></header>' +
          '<p>' + escape(candidate.address) + ' ' + escape(candidate.room) +
          (candidate.memo ? ' · ' + escape(candidate.memo) : '') + '</p></div>' +
          '<div class="review-compact-values">' + compactValues(candidate) + '</div>' +
          '<div class="review-candidate-actions">' +
            '<button type="button" class="roadview" title="기존매물 카카오 로드뷰" ' +
              'onclick="openReviewCandidateRoadview(\'' + encodedPropertyId + '\')">로드뷰</button>' +
            '<button type="button" onclick="openPropertyTimeline(\'' +
              escape(candidate.propertyId) + '\')">변경이력</button>' +
          '</div></article>';
      }).join("") : '<article class="review-candidate review-candidate-empty"><h4>연결된 기존 매물 없음</h4>' +
        '<p>비교할 기존 매물이 없으므로 별도 신규등록이 권장됩니다.</p></article>') +
      '</div>' +
      '</section>' +
      '<section class="review-new-panel"><header class="review-section-heading">' +
        '<div><span class="review-new-badge">신규수집</span><strong>' + group.items.length +
          '건</strong></div><label class="review-select-all"><input type="checkbox" onchange="toggleReviewGroupSelection(this.checked)"' +
          (selectedCount === group.items.length ? ' checked' : '') + '><span>전체선택</span></label>' +
          '<small>체크한 매물을 한 번에 처리합니다.</small>' +
      '</header><div id="reviewNewItemList" class="review-new-list">' +
      group.items.map(function(entry, index) {
        var selected = !!selectedIds[text(entry.reviewId)];
        var matchInfo = itemMatchInfo(entry, candidates);
        return '<label class="review-item review-item-select review-item-compact ' +
          matchInfo.className +
          (selected ? ' selected' : '') + '" data-review-id="' + escape(entry.reviewId) + '">' +
          '<input class="review-item-checkbox" type="checkbox"' + (selected ? ' checked' : '') +
          ' onchange="toggleReviewItemSelection(\'' + escape(entry.reviewId) + '\', this.checked)">' +
          '<span class="review-item-number">' + (index + 1) + '</span>' +
          '<span class="review-compact-main"><span class="review-compact-title"><strong>' +
            escape(matchInfo.label) +
          '</strong><em>' + escape(entry.type) + '</em></span><span class="review-compact-address">' +
            escape(entry.address) + ' ' + escape(entry.room) + '</span><span class="review-compact-note">' +
            escape(entry.memo || "원본 메모 없음") + '</span></span>' +
          '<span class="review-compact-values">' + compactValues(entry) + '</span></label>';
      }).join("") +
      '</div></section><div class="review-action-buttons">' +
      '<strong>선택 <b>' + selectedCount + '</b>건</strong>' +
      '<button class="merge' + (manualMergeReady ? ' manual-ready' : '') +
        '" type="button" onclick="decideCurrentReview(\'merge\')" title="' +
        (manualMergeReady
          ? '자동 중복조건은 다르지만 주소와 층·호실을 확인한 뒤 기존 임대조건을 유지하며 통합합니다.'
          : '기존 임대조건을 유지하고 신규 출처·링크를 통합합니다.') + '"' +
        (!selectedCount || !selectedMasterId ? ' disabled' : '') + '>' +
        '동일매물</button>' +
      '<button class="create" type="button" onclick="decideCurrentReview(\'create\')"' +
        (!selectedCount ? ' disabled' : '') + '>다른매물</button>' +
      '<button class="hold" type="button" onclick="decideCurrentReview(\'hold\')"' +
        (!selectedCount ? ' disabled' : '') + '>보류</button>' +
      '</div>';
  }

  function loadCollection(force, silent, changedFilter) {
    if (!force && (extraState.collectionLoading || extraState.collection)) return Promise.resolve(renderCollections());
    var request = ++collectionRequest;
    extraState.collectionLoading = true;
    var holds;
    if (addressHolds && (!changedFilter || changedFilter === 'trade') && !(silent && addressHolds.loading)) {
      holds = window.loadCollectorAddressHolds(addressHolds.group, changedFilter === 'trade' ? 0 : addressHolds.offset);
    }
    if (changedFilter && extraState.collection) {
      extraState.collection = Object.assign({}, extraState.collection, {daySummary: null});
      if (changedFilter === 'date') extraState.collection.recent = [];
      renderCollections();
    }
    if (!silent) message("수집현황을 불러오는 중입니다…", "loading");
    var status = Promise.all([apiGet("collectionStatus", {date: extraState.collectionDate, source: extraState.collectionSource, tradeType: extraState.collectionTrade}), requestEdgeAutomationState()]).then(function(results) {
      if (request !== collectionRequest) return;
      if (!results[0].addressHoldsAvailable) {
        ++addressHoldRequest;
        addressHolds = null;
      }
      extraState.collectionLoadedAt = Date.now();
      extraState.collection = results[0]; extraState.edgeAutomation = results[1]; renderCollections();
      if (!silent) message("수집 요약을 최신 상태로 불러왔습니다.", "success");
      if (!silent) loadOperationsQuality();
    }).catch(function(error) {
      if (request === collectionRequest) message(error.message, "error");
    }).finally(function() {
      if (request !== collectionRequest) return;
      extraState.collectionLoading = false;
      if (extraState.collection && extraState.collection.daySummary === null) renderCollections();
    });
    return Promise.all([status, holds]);
  }
  function loadReviews(force, silent) {
    if (extraState.refreshing) return extraState.reviewPromise || Promise.resolve();
    if (!force && extraState.reviews) {
      renderReviews();
      if (!silent) {
        message("전체 검증대기 " +
          number(extraState.reviews.allPendingTotal || extraState.reviews.total).toLocaleString("ko-KR") +
          "건 중 현재 작업 " + number(extraState.reviews.total).toLocaleString("ko-KR") +
          "건 · " + number(extraState.reviews.groupCount).toLocaleString("ko-KR") +
          "개 묶음 표시", "success");
      }
      return Promise.resolve();
    }
    extraState.refreshing = true;
    var activeQuery = text(extraState.reviewQuery);
    if (!silent) message("매물검증 묶음을 만드는 중입니다…", "loading");
    extraState.reviewPromise = apiGet("reviewWorkspace", activeQuery ? {query: activeQuery} : {}).then(function(data) {
      extraState.reviews = data;
      if (!activeQuery) extraState.reviewBase = data;
      if (!selectedGroup()) extraState.selectedGroupKey = "";
      renderReviews();
      if (!activeQuery) saveReviewCache();
      if (!silent) {
        message("전체 검증대기 " +
          number(data.allPendingTotal || data.total).toLocaleString("ko-KR") +
          "건 중 현재 작업 " + number(data.total).toLocaleString("ko-KR") +
          "건을 " + number(data.groupCount).toLocaleString("ko-KR") +
          "개 묶음으로 표시합니다.", "success");
      }
    }).catch(function(error) {
      if (!silent) message(error.message, "error");
    }).finally(function() {
      extraState.refreshing = false;
      extraState.reviewPromise = null;
    });
    return extraState.reviewPromise;
  }

  window.switchOperationsTab = function(tab) {
    var extra = tab === "collections" || tab === "reviews";
    ["operationsCollectionsPanel", "operationsReviewsPanel"].forEach(function(id) {
      var node = document.getElementById(id);
      if (node) node.hidden = id !== (tab === "collections" ? "operationsCollectionsPanel" : "operationsReviewsPanel");
    });
    ["operationsTabCollections", "operationsTabReviews"].forEach(function(id) {
      var button = document.getElementById(id);
      if (button) button.classList.toggle("active", id === (tab === "collections" ? "operationsTabCollections" : "operationsTabReviews"));
    });
    if (!extra) {
      extraState.tab = "";
      document.getElementById("operationsCollectionsPanel").hidden = true;
      document.getElementById("operationsReviewsPanel").hidden = true;
      if (originalSwitch) originalSwitch(tab);
      return;
    }
    extraState.tab = tab;
    var dashboard = document.getElementById("operationsDashboardPanel");
    if (dashboard) dashboard.hidden = true;
    var dashboardButton = document.getElementById("operationsTabDashboard");
    if (dashboardButton) dashboardButton.classList.remove("active");
    if (tab === "collections") loadCollection(false);
    else loadFreshReviews(false);
  };

  window.refreshCollectionStatus = function() { return loadCollection(true); };
  window.setCollectionReportFilter = function(key, value) {
    if (key === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) extraState.collectionDate = value;
    if (key === 'source') extraState.collectionSource = ['', '네이버', '당근', '공실박스'].indexOf(value) >= 0 ? value : '';
    if (key === 'trade') extraState.collectionTrade = ['', 'lease', 'sale'].indexOf(value) >= 0 ? value : '';
    return loadCollection(true, false, key);
  };
  window.refreshReviewWorkspace = function() { return loadFreshReviews(false); };
  window.mergeSingleCandidateReviews = function() {
    if (extraState.repairing) {
      message("기존매물 1건 자동합치기가 이미 진행 중입니다.", "loading");
      return;
    }
    extraState.repairing = true;
    var totals = {scanned: 0, merged: 0, aliasesMerged: 0, failed: 0, passes: 0};
    message("기존매물이 1건인 검증 원본을 대표정보 변경 없이 합치는 중입니다…", "loading");
    showReviewDecisionModal("기존매물 1건 자동합치기 진행 중",
      "서버에서 20건씩 동일매물 하위 원본으로 연결하고 있습니다.", "", true);
    var shardCount = 8;
    var shardRemaining = Array(shardCount).fill(0);
    function runNextBatch(shard) {
      return apiPost("mergeSingleCandidateReviews", {
        limit: 20, shard: shard, shardCount: shardCount
      }).then(function(result) {
        totals.passes += 1;
        ["scanned", "merged", "aliasesMerged", "failed"].forEach(function(key) {
          totals[key] += number(result[key]);
        });
        shardRemaining[shard] = number(result.remainingSingleCandidate);
        var remaining = shardRemaining.reduce(function(sum, value) { return sum + value; }, 0);
        message("자동합치기 " + totals.merged.toLocaleString("ko-KR") + "건 · 반복원본 " +
          totals.aliasesMerged.toLocaleString("ko-KR") + "건 · 남은 대상 " +
          remaining.toLocaleString("ko-KR") + "건", "loading");
        document.getElementById("reviewDecisionTitle").textContent = "기존매물 1건 자동합치기 진행 중";
        document.getElementById("reviewDecisionText").textContent =
          "검증원본 " + totals.merged.toLocaleString("ko-KR") + "건 · 반복원본 " +
          totals.aliasesMerged.toLocaleString("ko-KR") + "건 합침\n남은 대상 " +
          remaining.toLocaleString("ko-KR") + "건";
        if (result.hasMore && totals.passes < 4800) return runNextBatch(shard);
        return result;
      });
    }
    Promise.all(Array.from({length: shardCount}, function(_, shard) { return runNextBatch(shard); })).then(function() {
      clearReviewCache();
      showReviewDecisionModal("기존매물 1건 자동합치기 완료",
        "검증원본 " + totals.merged.toLocaleString("ko-KR") + "건 · 함께 묶인 반복원본 " +
        totals.aliasesMerged.toLocaleString("ko-KR") + "건을 합쳤습니다.\n대표매물의 주소·가격·면적·대표사진은 변경하지 않았습니다." +
        (totals.failed ? "\n오류 " + totals.failed.toLocaleString("ko-KR") + "건" : ""), "", true);
      return loadReviews(true, true);
    }).then(function() {
      message("기존매물 1건 자동합치기를 완료했습니다.", "success");
    }).catch(function(error) {
      message(error.message, "error");
      showReviewDecisionModal("기존매물 1건 자동합치기 실패", error.message || "다시 시도해 주세요.", "", true);
    }).finally(function() {
      extraState.repairing = false;
    });
  };
  window.repairRoomlessExactReviews = function() {
    if (extraState.repairing) {
      message("자동분류 정리가 이미 진행 중입니다.", "loading");
      return;
    }
    extraState.repairing = true;
    var totals = {scanned: 0, merged: 0, created: 0, ambiguous: 0, failed: 0, passes: 0};
    message("전체 검증대상을 같은매물·다른매물·직접확인으로 자동분류하는 중입니다…", "loading");
    showReviewDecisionModal("자동분류 정리 진행 중",
      "서버에서 20건씩 안전하게 검사하고 있습니다. 잠시만 기다려 주세요.", "", true);
    function runNextBatch() {
      return apiPost("repairRoomlessExactReviews", {}).then(function(result) {
        totals.passes += 1;
        ["scanned", "merged", "created", "ambiguous", "failed"].forEach(function(key) {
          totals[key] += number(result[key]);
        });
        message("자동분류 " + totals.scanned.toLocaleString("ko-KR") + "건 검사 · 동일 " +
          totals.merged.toLocaleString("ko-KR") + " · 별도 " + totals.created.toLocaleString("ko-KR") +
          " · 직접확인 " + totals.ambiguous.toLocaleString("ko-KR") +
          (result.remainingToScan ? " · 남은 검사 " + number(result.remainingToScan).toLocaleString("ko-KR") : ""), "loading");
        document.getElementById("reviewDecisionTitle").textContent = "자동분류 정리 진행 중";
        document.getElementById("reviewDecisionText").textContent =
          "검사 " + totals.scanned.toLocaleString("ko-KR") + "건 · 같은매물 " +
          totals.merged.toLocaleString("ko-KR") + "건 · 다른매물 " +
          totals.created.toLocaleString("ko-KR") + "건 · 직접확인 " +
          totals.ambiguous.toLocaleString("ko-KR") + "건\n남은 자동검사 " +
          number(result.remainingToScan).toLocaleString("ko-KR") + "건";
        if (result.hasMore && totals.passes < 600) return runNextBatch();
        return result;
      });
    }
    runNextBatch().then(function() {
      extraState.reviews = null;
      sessionStorage.removeItem(REVIEW_CACHE_KEY);
      showReviewDecisionModal("자동분류 정리 완료",
        "전체 " + totals.scanned.toLocaleString("ko-KR") + "건 검사\n" +
        "같은매물 통합 " + totals.merged.toLocaleString("ko-KR") + "건 · 다른매물 신규등록 " +
        totals.created.toLocaleString("ko-KR") + "건\n직접 확인만 남김 " +
        totals.ambiguous.toLocaleString("ko-KR") + "건" +
        (totals.failed ? " · 오류 " + totals.failed.toLocaleString("ko-KR") + "건" : ""), "", true);
      return loadReviews(true, true);
    }).then(function() {
      message("자동분류를 완료했습니다.", "success");
    }).catch(function(error) {
      message(error.message, "error");
      showReviewDecisionModal("자동분류 정리 실패", error.message || "다시 시도해 주세요.", "", true);
    }).finally(function() {
      extraState.repairing = false;
    });
  };
  window.setReviewRiskFilter = function(filter) {
    extraState.risk = filter || "all"; extraState.selectedGroupKey = ""; clearReviewSelection(); renderReviews();
  };
  window.setReviewAddressSearch = function(value) {
    extraState.reviewQuery = text(value);
    var groups = filteredGroups();
    var selectedStillVisible = groups.some(function(group) {
      return group.groupKey === extraState.selectedGroupKey;
    });
    if (!selectedStillVisible) {
      extraState.selectedGroupKey = groups[0] ? groups[0].groupKey : "";
      clearReviewSelection();
    }
    var visibleGroupKeys = {};
    groups.forEach(function(group) { visibleGroupKeys[group.groupKey] = true; });
    document.querySelectorAll("#operationsReviewsPanel .review-group-button").forEach(function(button) {
      var key = button.getAttribute("data-review-group-key") || "";
      button.hidden = !visibleGroupKeys[key];
      button.classList.toggle("active", key === extraState.selectedGroupKey);
    });
    var count = document.getElementById("reviewAddressSearchCount");
    if (count) count.textContent = groups.length + "개 주소" +
      (extraState.reviewQuery ? " 검색됨" : "");
    var clear = document.getElementById("reviewAddressSearchClear");
    if (clear) clear.hidden = !extraState.reviewQuery;
    var empty = document.getElementById("reviewAddressSearchEmpty");
    if (empty) {
      empty.hidden = !!groups.length;
      empty.innerHTML = extraState.reviewQuery
        ? "<b>검색되는 주소가 없습니다.</b><span>동·지번·도로명 또는 건물명을 다시 입력해 주세요.</span>"
        : "<b>검증할 매물이 없습니다.</b><span>확실한 신규와 중복은 자동처리되었습니다.</span>";
    }
    renderReviewDetailOnly();
    searchAllReviews(extraState.reviewQuery);
  };
  window.clearReviewAddressSearch = function() {
    var input = document.getElementById("reviewAddressSearch");
    if (input) input.value = "";
    window.setReviewAddressSearch("");
    if (input) input.focus();
  };
  window.selectReviewGroup = function(key) {
    extraState.selectedGroupKey = text(key);
    clearReviewSelection();
    renderReviews();
  };
  window.selectReviewMaster = function(propertyId) {
    extraState.selectedMasterId = text(propertyId);
    extraState.selectedDuplicateMasterIds = (extraState.selectedDuplicateMasterIds || []).filter(function(id) {
      return text(id) !== extraState.selectedMasterId;
    });
    renderReviewDetailOnly();
  };
  window.toggleReviewDuplicateMaster = function(propertyId, checked) {
    propertyId = text(propertyId);
    var selected = (extraState.selectedDuplicateMasterIds || []).filter(function(id) {
      return text(id) !== propertyId;
    });
    if (checked && propertyId && propertyId !== text(extraState.selectedMasterId)) selected.push(propertyId);
    extraState.selectedDuplicateMasterIds = selected;
    renderReviewDetailOnly();
  };
  function renderReviewDetailOnly(scrollTop) {
    var detail = document.querySelector("#operationsReviewsPanel .review-detail");
    if (!detail) return renderReviews();
    detail.innerHTML = renderReviewDetail(selectedGroup());
    window.requestAnimationFrame(function() {
      var list = document.getElementById("reviewNewItemList");
      if (list && isFinite(scrollTop)) list.scrollTop = scrollTop;
    });
  }
  window.toggleReviewItemSelection = function(reviewId, checked) {
    reviewId = text(reviewId);
    var selected = (extraState.selectedReviewIds || []).filter(function(id) {
      return text(id) !== reviewId;
    });
    if (checked) selected.push(reviewId);
    extraState.selectedReviewIds = selected;
    extraState.selectedReviewId = selected[0] || "";
    if (checked) {
      var group = selectedGroup();
      var item = group && group.items.filter(function(entry) {
        return text(entry.reviewId) === reviewId;
      })[0];
      if (item && (item.safeCandidateIds || []).length === 1) {
        extraState.selectedMasterId = text(item.safeCandidateIds[0]);
      }
    }
    var list = document.getElementById("reviewNewItemList");
    renderReviewDetailOnly(list ? list.scrollTop : 0);
  };
  window.toggleReviewGroupSelection = function(checked) {
    var group = selectedGroup();
    extraState.selectedReviewIds = checked && group
      ? group.items.map(function(item) { return text(item.reviewId); })
      : [];
    extraState.selectedReviewId = extraState.selectedReviewIds[0] || "";
    var list = document.getElementById("reviewNewItemList");
    renderReviewDetailOnly(list ? list.scrollTop : 0);
  };
  window.selectReviewItem = function(reviewId) {
    var id = text(reviewId);
    window.toggleReviewItemSelection(id, (extraState.selectedReviewIds || []).indexOf(id) < 0);
  };
  function reviewDecisionModal() {
    var modal = document.getElementById("reviewDecisionModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "reviewDecisionModal";
    modal.className = "review-decision-modal";
    modal.hidden = true;
    modal.innerHTML = '<div class="review-decision-backdrop" onclick="closeReviewDecisionModal()"></div>' +
      '<section class="review-decision-dialog" role="dialog" aria-modal="true" aria-labelledby="reviewDecisionTitle" aria-describedby="reviewDecisionText">' +
        '<header><h3 id="reviewDecisionTitle"></h3><p id="reviewDecisionText"></p></header>' +
        '<div class="review-decision-actions">' +
          '<button id="reviewDecisionCancel" type="button" onclick="closeReviewDecisionModal()">취소</button>' +
          '<button id="reviewDecisionConfirm" class="primary" type="button">확인</button>' +
        '</div>' +
      '</section>';
    document.body.appendChild(modal);
    return modal;
  }
  function showReviewDecisionModal(title, description, action, resultOnly, confirmLabel) {
    var modal = reviewDecisionModal();
    document.getElementById("reviewDecisionTitle").textContent = title;
    document.getElementById("reviewDecisionText").textContent = description;
    var cancel = document.getElementById("reviewDecisionCancel");
    var confirm = document.getElementById("reviewDecisionConfirm");
    cancel.hidden = !!resultOnly;
    confirm.textContent = resultOnly ? "닫기" : (confirmLabel || "처리하기");
    confirm.onclick = resultOnly
      ? window.closeReviewDecisionModal
      : function() {
          window.closeReviewDecisionModal();
          executeReviewDecision(action);
        };
    modal.hidden = false;
  }
  window.closeReviewDecisionModal = function() {
    var modal = document.getElementById("reviewDecisionModal");
    if (modal) modal.hidden = true;
  };
  window.decideCurrentReview = function(action) {
    var group = selectedGroup();
    var selectedCount = selectedReviewItems(group).length;
    if (!selectedCount) {
      message("먼저 처리할 신규매물을 체크해 주세요.", "error");
      return;
    }
    var manualMerge = action === "merge" && !selectedItemsMatchMaster(group);
    var labels = {
      merge: {
        title: selectedCount + "건을 같은 실제 공간으로 연결할까요?",
        description: "선택한 신규 원본매물을 왼쪽 통합매물에 연결합니다.\n각 원본의 보증금·월세·평수·사진·링크는 서로 섞지 않고 그대로 보존합니다."
      },
      condition: {
        title: "신규매물의 임대조건으로 갱신할까요?",
        description: "선택한 신규매물 1건의 보증금·월세·관리비·권리금·평수만 대표 기존매물에 반영합니다.\n주소·층·호실·건물명은 바꾸지 않으며, 이전 조건은 변경이력에 남습니다."
      },
      create: {
        title: selectedCount + "건을 서로 다른 실제 공간으로 등록할까요?",
        description: "선택한 원본매물마다 별도의 통합매물ID를 만들어 지도에 각각 표시합니다."
      },
      hold: {
        title: selectedCount + "건을 보류할까요?",
        description: "선택한 매물을 검증목록에서 제거하고 D1 검증보류 상태로 보관합니다.\n같은 출처 매물과 주소·임대조건이 같은 매물은 다음 수집에서도 자동 제외됩니다."
      }
    };
    var info = labels[action];
    if (!info) return;
    if ((action === "merge" || action === "condition") && !text(extraState.selectedMasterId)) {
      message("동일매물로 연결할 기존 통합매물을 먼저 선택해 주세요.", "error");
      return;
    }
    if (action === "condition" && selectedCount !== 1) {
      message("신규 조건 갱신은 기준이 될 신규매물 1건만 선택해 주세요.", "error");
      return;
    }
    showReviewDecisionModal(
      info.title,
      info.description,
      action,
      false,
      manualMerge ? "확인 후 강제통합" : ""
    );
  };
  function executeReviewDecision(action) {
    var group = selectedGroup();
    if (action === "consolidateExisting") {
      var primaryMasterId = text(extraState.selectedMasterId);
      var duplicateMasterIds = (extraState.selectedDuplicateMasterIds || []).map(text).filter(Boolean);
      if (!primaryMasterId || !duplicateMasterIds.length || extraState.loading) return;
      extraState.loading = true;
      message("선택한 기존 중복매물을 ID 기준으로 정리하는 중입니다…", "loading");
      apiPost("consolidateExistingMasters", {
        primaryMasterId: primaryMasterId,
        duplicateMasterIds: duplicateMasterIds
      }).then(function(result) {
        extraState.reviews = null;
        sessionStorage.removeItem(REVIEW_CACHE_KEY);
        clearReviewSelection();
        var consolidated = number(result.consolidated).toLocaleString("ko-KR");
        message(consolidated + "건의 기존 중복매물을 정리했습니다. 검증목록을 최신화합니다.", "success");
        showReviewDecisionModal(
          "기존 중복 정리 완료",
          "대표매물의 임대조건은 유지하고 중복 " + consolidated +
            "건의 출처·링크·연락처를 이전했습니다.",
          "",
          true
        );
        setTimeout(function() { loadReviews(true, true); }, 0);
      }).catch(function(error) {
        message(error.message, "error");
        showReviewDecisionModal("기존 중복 정리 실패", error.message || "다시 시도해 주세요.", "", true);
      }).finally(function() {
        extraState.loading = false;
      });
      return;
    }
    if (!group || !group.items.length || extraState.loading) return;
    var items = selectedReviewItems(group);
    if (!items.length) return;
    var reviewIds = items.map(function(item) { return item.reviewId; });
    var masterId = text(extraState.selectedMasterId);
    if ((action === "merge" || action === "condition") && !masterId) {
      message("통합할 기존 대표매물이 없어 별도 신규등록을 선택해 주세요.", "error");
      return;
    }
    extraState.loading = true;
    message("선택한 " + reviewIds.length + "건을 한 번에 처리하는 중입니다…", "loading");
    var manualMerge = action === "merge" && !selectedItemsMatchMaster(group);
    apiPost("applyReviewBatch", {
      reviewIds: reviewIds,
      reviewAction: action,
      masterId: masterId,
      manualMergeConfirmed: manualMerge,
      manualMergeReason: manualMerge ? "사용자가 같은 실제 공간으로 확인" : ""
    }).then(function(result) {
      var processedIds = result.processedReviewIds && result.processedReviewIds.length
        ? result.processedReviewIds.map(text)
        : reviewIds.slice(0, number(result.processed || reviewIds.length));
      var processedMap = {};
      processedIds.forEach(function(reviewId) { processedMap[reviewId] = true; });
      if (extraState.reviews) {
        var removedGroups = 0;
        (extraState.reviews.groups || []).forEach(function(entry) {
          entry.items = (entry.items || []).filter(function(item) {
            return !processedMap[text(item.reviewId)];
          });
          entry.count = entry.items.length;
          if (!entry.count) removedGroups += 1;
        });
        extraState.reviews.groups = (extraState.reviews.groups || []).filter(function(entry) {
          return entry.count > 0;
        });
        extraState.reviews.total = result.remaining !== undefined
          ? number(result.remaining)
          : Math.max(0, number(extraState.reviews.total) - processedIds.length);
        extraState.reviews.groupCount = Math.max(
          0, number(extraState.reviews.groupCount) - removedGroups
        );
        extraState.reviews.loadedGroupCount = extraState.reviews.groups.length;
      }
      if (normalizedReviewQuery(extraState.reviewQuery)) {
        extraState.reviewBase = null;
        sessionStorage.removeItem(REVIEW_CACHE_KEY);
      }
      clearReviewSelection();
      if (!selectedGroup()) extraState.selectedGroupKey = "";
      saveReviewCache();
      renderReviews();
      extraState.loading = false;
      var remaining = number(result.remaining !== undefined ? result.remaining : extraState.reviews && extraState.reviews.total)
        .toLocaleString("ko-KR");
      var failed = number(result.failed);
      var verified = number(result.actionWritesVerified);
      var removedVerified = number(result.reviewRowsRemovedVerified);
      var elapsedSeconds = number(result.elapsedMs) > 0
        ? (number(result.elapsedMs) / 1000).toFixed(1)
        : "";
      var resultMessage = processedIds.length.toLocaleString("ko-KR") + "건 처리 완료" +
        (failed ? " · 실패 " + failed.toLocaleString("ko-KR") + "건" : "") +
        (elapsedSeconds ? " · " + elapsedSeconds + "초" : "") +
        "\n실제 D1 저장·재확인 " + verified.toLocaleString("ko-KR") + "건" +
        " · 검증목록 반영 " + removedVerified.toLocaleString("ko-KR") + "건" +
        "\n남은 검증 " + remaining + "건";
      message(resultMessage.replace("\n", " · "), failed ? "error" : "success");
      showReviewDecisionModal(failed ? "일부 처리가 완료되었습니다" : "일괄 처리가 완료되었습니다",
        resultMessage, "", true);
    }).catch(function(error) {
      message(error.message, "error");
      showReviewDecisionModal("처리하지 못했습니다", error.message || "다시 시도해 주세요.", "", true);
    })
      .finally(function() { extraState.loading = false; });
  }

  window.consolidateSelectedExistingMasters = function() {
    var primaryMasterId = text(extraState.selectedMasterId);
    var duplicateMasterIds = (extraState.selectedDuplicateMasterIds || []).map(text).filter(Boolean);
    if (!primaryMasterId || !duplicateMasterIds.length || extraState.loading) {
      message("대표매물과 중복 정리할 기존매물을 선택해 주세요.", "error");
      return;
    }
    showReviewDecisionModal(
      "기존 중복매물 " + duplicateMasterIds.length + "건을 정리할까요?",
      "선택한 대표매물의 임대조건은 유지합니다.\n중복 매물의 출처·링크·연락처·이력을 대표매물 ID로 옮긴 뒤 중복 매물만 비활성화합니다.",
      "consolidateExisting",
      false
    );
  };

  function timelineModal() {
    var modal = document.getElementById("propertyTimelineModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "propertyTimelineModal";
    modal.className = "property-timeline-modal";
    modal.hidden = true;
    modal.innerHTML = '<div class="property-timeline-backdrop" onclick="closePropertyTimeline()"></div>' +
      '<section class="property-timeline-dialog"><header><div><small>매물 변경이력</small><h3 id="propertyTimelineTitle">변경 타임라인</h3></div>' +
      '<button type="button" onclick="closePropertyTimeline()">×</button></header><div id="propertyTimelineList" class="property-timeline-list"></div></section>';
    document.body.appendChild(modal);
    return modal;
  }
  function timelineActionLabel(action) {
    return ({create: '신규 등록', createListing: '신규 등록', update: '원본 갱신', merge: '원본 통합',
      updateProperty: '매물정보 수정', updatePropertyMemo: '메모 수정', toggleDone: '계약상태 변경',
      deleteProperty: '매물 삭제', restoreListingHistory: '이전 값 복구', manualMerge: '검수 후 통합',
      resolveOperationsQualityHold: '공개 보류 검수'})[action] || action;
  }
  function timelineChangesHtml(changes) {
    var labels = {deposit:'보증금',monthly_rent:'월세',rent:'월세',maintenance_fee:'관리비',fee:'관리비',premium:'권리금',
      area_m2:'면적(㎡)',area:'면적',room:'호실',trade_type:'거래유형',sale_price:'매매가격',status:'상태'};
    return (changes || []).map(function(change) { return '<div><b>' + escape(labels[change.field] || change.field) + '</b> ' +
      escape(change.before == null ? '미확인' : change.before) + ' → ' + escape(change.after == null ? '미확인' : change.after) + '</div>'; }).join('');
  }
  window.openPropertyTimeline = function(propertyId) {
    var modal = timelineModal();
    modal.hidden = false;
    document.getElementById("propertyTimelineTitle").textContent = propertyId + " 변경 타임라인";
    document.getElementById("propertyTimelineList").innerHTML = '<div class="operations-empty"><b>이력을 불러오는 중입니다…</b></div>';
    apiGet("propertyTimeline", {propertyId: propertyId}).then(function(data) {
      document.getElementById("propertyTimelineList").innerHTML = data.items && data.items.length
        ? data.items.map(function(item) {
          return '<article class="property-timeline-item"><b>' + escape(timelineActionLabel(item.action)) + '</b><span>' +
            escape(item.reason || "자동 기록") + '</span>' + timelineChangesHtml(item.changes) + '<small>' + escape(formatAt(item.at)) + ' · ' +
            escape(item.source) + '</small></article>';
        }).join("")
        : '<div class="operations-empty"><b>저장된 변경이력이 없습니다.</b></div>';
    }).catch(function(error) {
      document.getElementById("propertyTimelineList").innerHTML = '<div class="operations-empty"><b>' +
        escape(error.message) + '</b></div>';
    });
  };
  window.closePropertyTimeline = function() {
    var modal = document.getElementById("propertyTimelineModal");
    if (modal) modal.hidden = true;
  };
  window.openReviewCandidateRoadview = function(encodedPropertyId) {
    var propertyId = decodeURIComponent(text(encodedPropertyId));
    var items = typeof allItems !== "undefined" && Array.isArray(allItems) ? allItems : [];
    var matches = items.filter(function(item) {
      return text(item && item.propertyId) === propertyId;
    });
    if (matches.length !== 1) {
      alert(matches.length
        ? "같은 매물ID가 여러 개여서 로드뷰 대상을 특정하지 못했습니다."
        : "기존매물의 지도 좌표를 찾지 못했습니다. 메인 지도를 새로고침한 뒤 다시 시도해 주세요.");
      return;
    }
    if (typeof window.openKakaoRoadview !== "function") {
      alert("로드뷰 기능을 불러오지 못했습니다.");
      return;
    }
    window.openKakaoRoadview(encodeURIComponent(matches[0].key));
  };
  document.addEventListener("keydown", function(event) {
    if (extraState.tab !== "reviews" || !document.getElementById("operationsCenter").classList.contains("open")) return;
    if (/input|textarea|select/i.test(document.activeElement && document.activeElement.tagName || "")) return;
    if (event.key === "1") window.decideCurrentReview("merge");
    if (event.key === "2") window.decideCurrentReview("create");
    if (event.key === "3") window.decideCurrentReview("hold");
    if (event.key === "Escape") window.closePropertyTimeline();
  });
  document.addEventListener("visibilitychange", function() {
    var center = document.getElementById("operationsCenter");
    if (
      document.visibilityState === "visible" &&
      extraState.tab === "reviews" &&
      center &&
      center.classList.contains("open") &&
      !extraState.refreshing &&
      !extraState.loading
    ) {
      loadFreshReviews(true);
    }
  });
  window.setInterval(function() {
    var center = document.getElementById('operationsCenter');
    var active = document.activeElement;
    if (document.visibilityState !== 'visible' || extraState.tab !== 'collections' || !center || !center.classList.contains('open') ||
      extraState.collectionLoading || Date.now() - extraState.collectionLoadedAt < 30000 ||
      active && /INPUT|SELECT|TEXTAREA/.test(active.tagName)) return;
    loadCollection(true, true);
  }, 30000);
  restoreReviewCache();
  setTimeout(function() {
    if (!extraState.refreshing) loadReviews(true, true);
  }, 5000);
})();
