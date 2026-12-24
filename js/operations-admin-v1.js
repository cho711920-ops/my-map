(function (global) {
  "use strict";

  var previousSwitch = global.switchOperationsTab;
  var state = { profile: null, history: [], nextCursor: 0, users: [], localAccounts: [], loading: false,
    historyRequest: 0, restoreRequest: 0, search: "", completedOnly: false };

  function text(value) { return String(value == null ? "" : value).trim(); }
  function escapeHtml(value) {
    return text(value).replace(/[&<>"']/g, function (character) {
      return {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[character];
    });
  }
  function apiGet(action, params) {
    if (!global.JSDataAccessV6 || typeof global.JSDataAccessV6.read !== "function") {
      return Promise.reject(new Error("공통 데이터 연결이 준비되지 않았습니다."));
    }
    return global.JSDataAccessV6.read(action, params, {
      errorMessage: "요청을 처리하지 못했습니다."
    });
  }
  function apiPost(action, payload) {
    if (!global.JSDataAccessV6 || typeof global.JSDataAccessV6.mutate !== "function") {
      return Promise.reject(new Error("공통 데이터 연결이 준비되지 않았습니다."));
    }
    return global.JSDataAccessV6.mutate(action, payload, {
      errorMessage: "요청을 처리하지 못했습니다."
    });
  }
  function formatAt(value) {
    var date = new Date(value);
    if (!value || isNaN(date.getTime())) return text(value) || "-";
    return date.toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  function actionLabel(value) {
    return ({
      updateProperty: "임대조건·매물정보 수정",
      updatePropertyMemo: "메모·연락처 수정",
      toggleDone: "계약상태 변경",
      deleteProperty: "매물 삭제",
      quickAdd: "빠른등록",
      moveOriginalListing: "원본매물 이동",
      consolidateExistingMasters: "중복매물 통합",
      restoreListingHistory: "이전 값 복구"
    })[text(value)] || text(value) || "변경";
  }
  function fieldLabel(value) {
    return ({
      title: "매물명", building_name: "건물명", room: "호실", deposit: "보증금",
      monthly_rent: "월세", maintenance_fee: "관리비", premium: "권리금", area_m2: "면적",
      landlord_phone: "임대인 연락처", tenant_phone: "임차인 연락처",
      operating_memo: "메모", contacts_json: "연락처 목록", status: "상태", sale_price: "매매가(만원)", sale_details_json: "매매 세부정보",
      "saleDetails.landAreaM2":"대지·토지면적(㎡)", "saleDetails.grossAreaM2":"연면적(㎡)", "saleDetails.exclusiveAreaM2":"전용면적(㎡)", "saleDetails.buildingAreaM2":"건축면적(㎡)",
      "saleDetails.totalDeposit":"임대보증금(만원)", "saleDetails.monthlyIncome":"월 임대수입(만원)", "saleDetails.monthlyNetIncome":"광고 월수익·이자차감(만원)", "saleDetails.statedMonthlyIncome":"광고 월수익·기준미확인(만원)",
      "saleDetails.loanAmount":"융자금(만원)", "saleDetails.investmentAmount":"실투자금(만원)", "saleDetails.advertisedYield":"광고 연 수익률(%)", "saleDetails.buildingUse":"건물 용도",
      "saleDetails.landUse":"지목", "saleDetails.zoning":"용도지역", "saleDetails.roadAccess":"도로접면", "saleDetails.parcelShape":"형상"
    })[text(value)] || text(value);
  }
  function shortValue(value) {
    if (Array.isArray(value)) {
      value = value.map(function (entry) {
        if (!entry || typeof entry !== "object") return text(entry);
        return [text(entry.role), text(entry.phone)].filter(Boolean).join(" ");
      }).filter(Boolean).join(" · ");
    } else if (value && typeof value === "object") {
      value = JSON.stringify(value);
    }
    var result = text(value);
    return result.length > 70 ? result.slice(0, 67) + "…" : result || "없음";
  }
  function setMessage(message, tone) {
    var node = document.getElementById("operationsCenterMessage");
    if (!node) return;
    node.textContent = message || "";
    node.className = "operations-center-message" + (tone ? " " + tone : "");
  }

  function ensureHistoryPanel() {
    var panel = document.getElementById("operationsHistoryPanel");
    if (!panel || panel.querySelector("[data-history-results]")) return panel;
    panel.innerHTML = '<section class="operations-admin-toolbar operations-history-toolbar-v1"><div><strong>매물 변경이력</strong>' +
      '<span>주소, 건물명, 매물번호로 지난 기록을 찾을 수 있습니다.</span></div>' +
      '<button type="button" onclick="refreshListingHistoryV1()">새로고침</button>' +
      '<form class="operations-history-search-v1" role="search" aria-label="매물 변경이력 검색">' +
      '<input name="search" type="search" maxlength="100" autocomplete="off" placeholder="주소·건물명·매물번호" aria-label="주소·건물명·매물번호">' +
      '<button type="submit">검색</button><label><input type="checkbox" name="completedOnly"> 계약완료만</label>' +
      '<button type="button" data-history-clear>초기화</button></form></section>' +
      '<div data-history-results></div>';
    var form = panel.querySelector("form");
    function searchHistory() {
      state.restoreRequest++;
      state.search = text(form.elements.search.value);
      state.completedOnly = form.elements.completedOnly.checked;
      return loadHistory(true);
    }
    form.addEventListener("submit", function (event) { event.preventDefault(); searchHistory(); });
    form.elements.completedOnly.addEventListener("change", searchHistory);
    form.querySelector("[data-history-clear]").addEventListener("click", function () {
      form.reset(); searchHistory(); form.elements.search.focus();
    });
    return panel;
  }

  function renderHistory() {
    var panel = ensureHistoryPanel();
    if (!panel) return;
    var canRestore = state.profile && state.profile.canManageUsers;
    panel.querySelector("[data-history-results]").innerHTML = '<div class="operations-history-list-v1">' +
      (state.history.length ? state.history.map(function (item) {
        var title = text(item.title) || text(item.propertyId) || "매물";
        var location = [item.address, item.room].map(text).filter(Boolean).join(" · ");
        var canReopen = item.currentStatus === "계약완료" && (item.changes || []).some(function(change) {
          return change.field === "status" && change.after === "계약완료" && change.before !== "계약완료";
        });
        var changes = (item.changes || []).slice(0, 8).map(function (change) {
          return '<li><b>' + escapeHtml(fieldLabel(change.field)) + '</b><span>' +
            escapeHtml(shortValue(change.before)) + '</span><i>→</i><em>' +
            escapeHtml(shortValue(change.after)) + '</em></li>';
        }).join("");
        return '<article class="operations-history-card-v1"><header><div><strong>' + escapeHtml(title) +
          '</strong><span>' + escapeHtml(location) + '</span></div><time>' + escapeHtml(formatAt(item.createdAt)) +
          '</time></header><div class="operations-history-meta-v1"><b>' + escapeHtml(actionLabel(item.changeAction)) +
          '</b><span>' + escapeHtml(item.actorEmail || "시스템") + '</span></div>' +
          (changes ? '<ul>' + changes + '</ul>' : '<p>세부 값이 없는 시스템 처리 기록입니다.</p>') +
          (canRestore && item.restorable ? '<footer>' +
            (canReopen ? '<button type="button" onclick="restoreListingHistoryV1(' + Number(item.id || 0) + ',true)">계약완료 해제</button>' :
              '<button type="button" onclick="restoreListingHistoryV1(' + Number(item.id || 0) + ')">이전으로 복구</button>') + '</footer>' : '') + '</article>';
      }).join("") : '<div class="operations-admin-empty-v1">' +
        (state.loading ? '변경이력을 불러오는 중입니다.' : state.search || state.completedOnly ? '검색 조건에 맞는 변경이력이 없습니다.' : '저장된 변경이력이 없습니다.') + '</div>') +
      '</div>' + (state.nextCursor ? '<button class="operations-admin-more-v1" type="button" onclick="loadMoreListingHistoryV1()">이전 기록 더 보기</button>' : '');
  }

  function loadHistory(reset) {
    if (!reset && (state.loading || !state.nextCursor)) return Promise.resolve();
    var request = ++state.historyRequest;
    var account = text(global.JSAuthenticatedAccountEmail);
    function current() { return request === state.historyRequest && account === text(global.JSAuthenticatedAccountEmail); }
    state.loading = true;
    if (reset) { state.history = []; state.nextCursor = 0; renderHistory(); }
    setMessage("변경이력을 불러오는 중입니다.", "loading");
    return apiGet("listingHistory", { cursor: state.nextCursor || 0, limit: 60,
      search: state.search, completedOnly: state.completedOnly ? "1" : "0" }).then(function (result) {
      if (!current()) return;
      state.loading = false;
      state.history = state.history.concat(result.items || []);
      state.nextCursor = Number(result.nextCursor || 0);
      renderHistory();
      setMessage(state.search || state.completedOnly ? "변경이력 " + state.history.length + "건을 찾았습니다." : "변경이력을 최신 상태로 불러왔습니다.", "success");
    }).catch(function (error) {
      if (!current()) return;
      state.loading = false;
      setMessage(error.message, "error");
      var results = document.querySelector("#operationsHistoryPanel [data-history-results]");
      if (reset && results) results.innerHTML = '<div class="operations-admin-empty-v1">변경이력을 불러오지 못했습니다. 검색을 다시 실행해 주세요.</div>';
    }).finally(function () { if (request === state.historyRequest) state.loading = false; });
  }

  function roleLabel(role) {
    return ({ owner: "소유자", admin: "관리자", member: "편집자", viewer: "조회자" })[role] || role;
  }
  function renderUsers() {
    var panel = document.getElementById("operationsUsersPanel");
    if (!panel) return;
    if (!state.profile || !state.profile.canManageUsers) {
      panel.innerHTML = '<div class="operations-admin-empty-v1">사용자 관리는 관리자만 이용할 수 있습니다.</div>';
      return;
    }
    var linkedByEmail = {};
    state.localAccounts.forEach(function (entry) {
      if (entry.linkedEmail) linkedByEmail[text(entry.linkedEmail).toLowerCase()] = entry.username;
    });
    var linkableUsers = state.users.filter(function (entry) {
      var email = text(entry.email).toLowerCase();
      return entry.active && (entry.role !== "owner" || email === text(state.profile.email).toLowerCase()) && !linkedByEmail[email];
    });
    var linkOptions = linkableUsers.map(function (entry) {
      return '<option value="' + escapeHtml(entry.email) + '">' +
        escapeHtml((entry.role === "owner" ? "내 계정 · " : "") + (entry.displayName || entry.email.split("@")[0]) + " · " + entry.email) + '</option>';
    }).join("");
    panel.innerHTML = '<section class="operations-admin-toolbar"><div><strong>사용자 권한 관리</strong>' +
      '<span>본인과 승인된 사용자는 같은 계정으로 Google 로그인과 아이디 로그인을 모두 이용합니다.</span></div></section>' +
      '<div class="operations-user-section-title-v1"><strong>Google 승인 계정</strong><span>승인된 Google 이메일만 로그인할 수 있습니다.</span></div>' +
      '<form class="operations-user-form-v1" onsubmit="saveAllowedUserV1(event)">' +
      '<input name="email" type="email" placeholder="Google 이메일" required>' +
      '<input name="displayName" type="text" placeholder="표시 이름 (선택)">' +
      '<select name="role"><option value="member">편집자</option><option value="viewer">조회자</option>' +
      (state.profile.role === "owner" ? '<option value="admin">관리자</option>' : '') + '</select>' +
      '<button type="submit">사용자 추가</button></form>' +
      '<div class="operations-user-list-v1">' + state.users.map(function (entry) {
        var immutable = entry.role === "owner" || entry.source === "ENV" ||
          (state.profile.role !== "owner" && entry.role === "admin");
        return '<article><div><strong>' + escapeHtml(entry.displayName || entry.email.split("@")[0]) +
          '</strong><span>' + escapeHtml(entry.email) + '</span></div><label><span>권한</span><select data-user-role="' +
          escapeHtml(entry.email) + '" ' + (immutable ? 'disabled' : '') + '>' +
          ["admin", "member", "viewer"].map(function (role) {
            if (role === "admin" && state.profile.role !== "owner" && entry.role !== "admin") return "";
            return '<option value="' + role + '" ' + (entry.role === role ? 'selected' : '') + '>' + roleLabel(role) + '</option>';
          }).join("") + '</select></label><label class="operations-user-active-v1"><input type="checkbox" data-user-active="' +
          escapeHtml(entry.email) + '" ' + (entry.active ? 'checked' : '') + ' ' + (immutable ? 'disabled' : '') +
          '><span>사용 허용</span></label>' + (immutable ? '<small>환경설정에서 고정된 계정</small>' :
          '<button type="button" data-save-allowed-user="' + escapeHtml(encodeURIComponent(entry.email)) + '">저장</button>') + '</article>';
      }).join("") + '</div>' +
      (state.profile.canManageLocalAccounts ? '<div class="operations-user-section-title-v1 operations-local-title-v1"><strong>발급 아이디</strong>' +
        '<span>기존 Google 계정에 아이디·비밀번호를 연결하므로 찜·임장 기록과 권한이 그대로 유지됩니다. 본인은 연결할 계정에서 ‘내 계정’을 선택하세요.</span></div>' +
        '<form class="operations-user-form-v1 operations-local-user-form-v1" onsubmit="saveLocalAccountV1(event)">' +
        '<input name="username" type="text" minlength="3" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" placeholder="로그인 아이디 (3~32자)" aria-label="로그인 아이디" autocomplete="off" autocapitalize="none" required>' +
        '<select name="linkedEmail" required ' + (linkOptions ? '' : 'disabled') + '><option value="">연결할 Google 계정</option>' + linkOptions + '</select>' +
        '<input name="displayName" type="text" placeholder="표시 이름 (선택)">' +
        '<input name="password" type="password" minlength="10" maxlength="128" placeholder="비밀번호 10자 이상" autocomplete="new-password" required>' +
        '<button type="submit" ' + (linkOptions ? '' : 'disabled') + '>아이디 발급</button></form>' +
        (!linkOptions && !state.localAccounts.length ? '<p class="operations-local-help-v1">먼저 친구의 Google 계정을 사용 허용 상태로 등록해 주세요.</p>' : '') +
        '<div class="operations-local-user-list-v1">' + state.localAccounts.map(function (entry) {
          return '<article><div><strong>' + escapeHtml(entry.displayName || entry.username) + '</strong><span>아이디 ' +
            escapeHtml(entry.username) + ' · Google ' + escapeHtml(entry.linkedEmail || '연결 없음') +
            (entry.lastLoginAt ? ' · 최근 로그인 ' + escapeHtml(formatAt(entry.lastLoginAt)) : '') +
            '</span></div><input type="text" data-local-name="' + escapeHtml(entry.username) + '" value="' +
            escapeHtml(entry.displayName || '') + '" placeholder="표시 이름"><span class="operations-local-role-v1">' +
            escapeHtml(roleLabel(entry.role)) + '</span><input type="password" data-local-password="' + escapeHtml(entry.username) +
            '" minlength="10" maxlength="128" placeholder="새 비밀번호 (변경할 때만)" autocomplete="new-password">' +
            '<label class="operations-user-active-v1"><input type="checkbox" data-local-active="' +
            escapeHtml(entry.username) + '" ' + (entry.active ? 'checked' : '') + '><span>사용 허용</span></label>' +
            '<button type="button" data-save-local-account="' + escapeHtml(encodeURIComponent(entry.username)) + '">저장</button></article>';
        }).join('') + '</div>' : '');
    panel.querySelectorAll("[data-save-allowed-user]").forEach(function (button) {
      button.addEventListener("click", function () {
        global.updateAllowedUserV1(button.getAttribute("data-save-allowed-user") || "");
      });
    });
    panel.querySelectorAll("[data-save-local-account]").forEach(function (button) {
      button.addEventListener("click", function () {
        global.updateLocalAccountV1(button.getAttribute("data-save-local-account") || "");
      });
    });
  }

  function loadUsers() {
    if (!state.profile || !state.profile.canManageUsers) { renderUsers(); return Promise.resolve(); }
    setMessage("사용자 목록을 불러오는 중입니다.", "loading");
    return apiGet("userManagement").then(function (result) {
      state.users = result.users || [];
      state.localAccounts = result.localAccounts || [];
      renderUsers();
      setMessage("사용자 권한을 확인했습니다.", "success");
    }).catch(function (error) { setMessage(error.message, "error"); });
  }

  function activateAdminTab(tab) {
    ["operationsDashboardPanel", "operationsCollectionsPanel", "operationsReviewsPanel",
      "operationsHistoryPanel", "operationsUsersPanel"].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.hidden = id !== (tab === "history" ? "operationsHistoryPanel" : "operationsUsersPanel");
    });
    ["operationsTabDashboard", "operationsTabCollections", "operationsTabReviews",
      "operationsTabHistory", "operationsTabUsers"].forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.classList.toggle("active", id === (tab === "history" ? "operationsTabHistory" : "operationsTabUsers"));
    });
    if (tab === "history") loadHistory(true); else loadUsers();
  }

  function deactivateAdminTabs() {
    state.restoreRequest++;
    ["operationsHistoryPanel", "operationsUsersPanel"].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.hidden = true;
    });
    ["operationsTabHistory", "operationsTabUsers"].forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.classList.remove("active");
    });
  }

  global.switchOperationsTab = function (tab) {
    if (tab !== "history" && tab !== "users") {
      deactivateAdminTabs();
      return previousSwitch(tab);
    }
    activateAdminTab(tab);
  };
  global.refreshListingHistoryV1 = function () { return loadHistory(true); };
  global.loadMoreListingHistoryV1 = function () { return loadHistory(false); };
  global.restoreListingHistoryV1 = function (historyId, reopenCompleted) {
    var old = document.getElementById("listingHistoryRestoreDialogV1");
    if (old) { old.close(); old.remove(); }
    var request = ++state.restoreRequest, account = text(global.JSAuthenticatedAccountEmail);
    function current() { return request === state.restoreRequest && account === text(global.JSAuthenticatedAccountEmail); }
    setMessage("복구 전 현재 값과 변경이력을 비교합니다.", "loading");
    return apiGet("listingHistoryRestorePreview", {historyId: historyId, reopenCompleted: reopenCompleted ? "1" : "0"}).then(function(preview) {
      if (!current()) return;
      var dialog = document.createElement("dialog");
      dialog.id = "listingHistoryRestoreDialogV1";
      dialog.className = "sale-workbench-dialog history-restore-dialog-v1";
      dialog.setAttribute("aria-labelledby", "historyRestoreTitleV1");
      var fields = preview.fields || [];
      dialog.innerHTML = '<header><h3 id="historyRestoreTitleV1">' + (reopenCompleted ? '계약완료 해제 · ' : '복구 항목 선택 · ') + escapeHtml(preview.title) +
        '</h3><button type="button" data-close aria-label="복구 닫기">×</button></header>' +
        (reopenCompleted
          ? '<p><strong>' + escapeHtml([preview.address, preview.room].map(text).filter(Boolean).join(" · ")) + '</strong><br>계약완료를 해제하고 이전 상태로 되돌립니다. 현재 임대조건과 메모는 유지됩니다.</p>'
          : '<p>선택한 항목만 이전 값으로 돌립니다. 현재 값도 이력에 남습니다.</p>') +
        '<div class="sale-compare-scroll"><table><thead><tr><th>복구</th><th>항목</th><th>현재 값</th><th>복구할 이전 값</th></tr></thead><tbody>' +
        fields.map(function(entry, index) {
          return '<tr><td><input type="checkbox" data-restore-index="' + index + '" aria-label="' + escapeHtml(fieldLabel(entry.field)) +
            ' 복구"' + (entry.alreadyRestored ? ' disabled' : entry.changedSinceHistory ? '' : ' checked') + '></td><th>' +
            escapeHtml(fieldLabel(entry.field)) + (entry.alreadyRestored ? '<small>이미 같은 값</small>' : entry.changedSinceHistory ? '<small>이후 다시 변경됨 · 직접 선택</small>' : '') +
            '</th><td><pre>' + escapeHtml(restoreDisplayValueV1(entry.current)) + '</pre></td><td><pre>' +
            escapeHtml(reopenCompleted && (!entry.target || entry.target === "active") ? "계약가능" : restoreDisplayValueV1(entry.target)) + '</pre></td></tr>';
        }).join('') + '</tbody></table></div><p data-result role="status" aria-live="polite">' +
        (fields.length ? (reopenCompleted ? '' : '이후 다시 변경된 항목은 자동 선택하지 않습니다.') : '이 이력에서 복구할 이전 값이 없습니다.') +
        '</p><footer><button type="button" data-close>취소</button><button type="button" data-apply' + (fields.length ? '' : ' disabled') +
        '>' + (reopenCompleted ? '계약완료 해제' : '선택한 항목 복구') + '</button></footer>';
      dialog.querySelectorAll("[data-close]").forEach(function(button) { button.onclick = function() { dialog.close(); }; });
      dialog.addEventListener("close", function() { dialog.remove(); });
      dialog.addEventListener("cancel", function(event) { if (dialog.dataset.saving === "1") event.preventDefault(); });
      document.body.appendChild(dialog); dialog.showModal();
      dialog.querySelector("[data-apply]").onclick = function() {
        if (!current()) { dialog.close(); return; }
        var selected = Array.from(dialog.querySelectorAll("[data-restore-index]:checked")).map(function(input) { return fields[Number(input.dataset.restoreIndex)]; });
        var status = dialog.querySelector("[data-result]");
        if (!selected.length) { status.textContent = "복구할 항목을 하나 이상 선택하세요."; return; }
        var expected = {};
        selected.forEach(function(entry) { expected[entry.field] = entry.current; });
        dialog.dataset.saving = "1";
        dialog.querySelectorAll("button, input").forEach(function(button) { button.disabled = true; });
        status.textContent = "현재 값이 바뀌지 않았는지 확인하며 복구합니다…";
        apiPost("restoreListingHistory", {historyId: historyId, fields: selected.map(function(entry) { return entry.field; }),
          expectedVersion: preview.expectedVersion, expectedValues: expected, reopenCompleted: reopenCompleted === true,
          expectedPropertyId: preview.propertyId, expectedAccountEmail: account}).then(function(result) {
          dialog.close();
          if (typeof global.loadSheet === "function") global.loadSheet(true, result.fullReload === true);
          return loadHistory(true);
        }).then(function() {
          if (current()) setMessage(reopenCompleted ? "이 매물의 계약완료 상태를 해제했습니다." : "선택한 항목만 이전 값으로 복구했습니다.", "success");
        })
          .catch(function(error) {
            status.textContent = error.message || "복구에 실패했습니다. 닫고 현재 값을 다시 확인해 주세요.";
            // On conflicts never silently update the precondition or retry stale selections.
            dialog.querySelectorAll("[data-close]").forEach(function(button) { button.disabled = false; });
          }).finally(function() { dialog.dataset.saving = "0"; });
      };
    }).catch(function(error) { if (current()) setMessage(error.message, "error"); });
  };

  function restoreDisplayValueV1(value) {
    if (value == null || value === "") return "없음";
    return typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
  }
  global.saveAllowedUserV1 = function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    apiPost("saveAllowedUser", {
      email: form.email.value,
      displayName: form.displayName.value,
      role: form.role.value,
      active: true
    }).then(function () { form.reset(); return loadUsers(); })
      .then(function () { setMessage("사용자를 저장했습니다. 새 권한은 다음 요청부터 적용됩니다.", "success"); })
      .catch(function (error) { setMessage(error.message, "error"); });
  };
  global.updateAllowedUserV1 = function (encodedEmail) {
    var email = decodeURIComponent(encodedEmail || "");
    var role = document.querySelector('[data-user-role="' + CSS.escape(email) + '"]');
    var active = document.querySelector('[data-user-active="' + CSS.escape(email) + '"]');
    apiPost("saveAllowedUser", { email: email, role: role && role.value, active: !active || active.checked })
      .then(loadUsers).then(function () { setMessage("사용자 권한을 저장했습니다.", "success"); })
      .catch(function (error) { setMessage(error.message, "error"); });
  };
  global.saveLocalAccountV1 = function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    if (form.dataset.saving === "true") return;
    if (!form.reportValidity()) return;
    var submit = form.querySelector('button[type="submit"]');
    form.dataset.saving = "true";
    if (submit) { submit.disabled = true; submit.textContent = "연결 중…"; }
    setMessage("아이디를 기존 계정에 연결하고 있습니다. 잠시 기다려 주세요.", "loading");
    apiPost("saveLocalAccount", {
      username: form.username.value,
      linkedEmail: form.linkedEmail.value,
      displayName: form.displayName.value,
      password: form.password.value,
      active: true
    }).then(function () { form.reset(); return loadUsers(); })
      .then(function () { setMessage("기존 계정에 로그인 아이디를 연결했습니다. 다음 접속부터 Google 또는 아이디로 로그인할 수 있습니다.", "success"); })
      .catch(function (error) { setMessage(error.message, "error"); })
      .finally(function () {
        delete form.dataset.saving;
        if (submit) { submit.disabled = false; submit.textContent = "아이디 발급"; }
      });
  };
  global.updateLocalAccountV1 = function (encodedUsername) {
    var username = decodeURIComponent(encodedUsername || "");
    var displayName = document.querySelector('[data-local-name="' + CSS.escape(username) + '"]');
    var password = document.querySelector('[data-local-password="' + CSS.escape(username) + '"]');
    var active = document.querySelector('[data-local-active="' + CSS.escape(username) + '"]');
    apiPost("saveLocalAccount", {
      username: username,
      displayName: displayName && displayName.value,
      password: password && password.value,
      active: !active || active.checked
    }).then(loadUsers).then(function () {
      setMessage("발급 계정을 저장했습니다. 기존 로그인은 해제되어 새로 로그인해야 합니다.", "success");
    }).catch(function (error) { setMessage(error.message, "error"); });
  };

  apiGet("userProfile").then(function (profile) {
    state.profile = profile;
    document.dispatchEvent(new CustomEvent("js-user-profile", {detail: {role: profile.role}}));
    if (state.history.length) renderHistory();
    var usersTab = document.getElementById("operationsTabUsers");
    if (usersTab) usersTab.hidden = !profile.canManageUsers;
  }).catch(function () {
    var usersTab = document.getElementById("operationsTabUsers");
    if (usersTab) usersTab.hidden = true;
  });
})(window);
