/* Five places of /new that say plainly what to do: an empty search in the list,
 * several places chosen on the map, the view menu, the edit window of a sale
 * and the window that looks a lot up. What the app does stays the same;
 * its own words stay in the page and the css shows the plain ones. */
(function(global) {
  'use strict';
  if (document.documentElement.dataset.ui !== 'new' || global.JSEaseV1) return;
  function byId(id) { return document.getElementById(id); }
  function phone() { return !!(global.JSNewVersionV1 && global.JSNewVersionV1.isPhone()); }
  function word(node, text) { if (node && node.dataset.word !== text) node.dataset.word = text; }
  function head(text) { var one = document.createElement('div'); one.className = 'nv-group'; one.dataset.word = text; one.setAttribute('role', 'heading'); one.setAttribute('aria-level', '3'); one.setAttribute('aria-label', text); return one; }

  // ---- Nothing in the list has the words that were typed ----
  function emptyList() {
    var list = byId('list'), search = byId('listSearchV313'); if (!list || !search) return false;
    function button(text, press) { var one = document.createElement('button'); one.type = 'button'; one.textContent = text; one.addEventListener('click', press); return one; }
    var tell = function() {
      var box = list.querySelector(':scope > .jsm-list-empty-v1[role="status"]:not([data-nv-told])'), typed = search.value.trim(); if (!box || !typed) return;
      var said = box.textContent, title = document.createElement('b'), hint = document.createElement('span'), buttons = document.createElement('div');
      box.dataset.nvTold = '';
      // The memos are still being read: nothing is known to be missing yet.
      if (/메모 검색 중/.test(said)) { title.textContent = '‘' + typed + '’ 찾는 중입니다'; hint.textContent = '건물명에는 없습니다. 메모를 찾고 있습니다'; box.replaceChildren(title, hint); return; }
      var chosen = global.selectedGroupKey || (global.selectedGroupKeys || []).length, partly = / · (.+)$/.exec(said);
      title.textContent = '‘' + typed + '’ 매물이 없습니다';
      hint.textContent = partly ? partly[1] : chosen ? '지도에서 고른 곳에서만 찾았습니다' : '지금 지도에 보이는 곳에서만 찾았습니다';
      buttons.className = 'nv-empty-ways';
      buttons.append(button('검색어 지우기', function() { search.value = ''; search.dispatchEvent(new Event('input', {bubbles: true})); }));
      var reset = document.querySelector('#leaseMapFiltersV308 [data-lease-reset]');
      if (reset && (document.querySelector('#leaseMapFiltersV308 [data-lease-open].is-applied') || byId('keyword').value.trim())) buttons.append(button('조건 모두 풀기', function() { reset.click(); }));
      box.replaceChildren(title, hint, buttons);
    };
    new MutationObserver(tell).observe(list, {childList: true}); tell(); return true;
  }

  // ---- Several places on the map, on a computer ----
  function several() {
    var switched = byId('multiClusterBtn'), status = byId('multiClusterStatus'), count = byId('mapListingCountV825'), map = byId('map');
    if (!switched || !status || !count || !map || !global.map || !global.map.getLevel) return false;
    var bar = document.createElement('div'), text = document.createElement('p'), end = document.createElement('button');
    bar.id = 'nvSeveral'; bar.hidden = true; text.setAttribute('role', 'status'); end.type = 'button'; end.textContent = '끝내기';
    end.addEventListener('click', function() { if (global.multiClusterMode) global.toggleMultiClusterMode(); switched.focus({preventScroll: true}); });
    bar.append(text, end); map.after(bar);
    var tell = function() {
      var on = !!global.multiClusterMode && !phone(); bar.hidden = !on; if (!on) return;
      var regions = (global.overlays || []).some(function(one) { return one.__cluster && one.__cluster.regionMode; }), chosen = (global.selectedGroupKeys || []).length;
      var said = regions ? ['지도를 확대하면 여러 묶음을 고를 수 있습니다', ''] : chosen ? ['묶음 ' + chosen + '개', '매물 ' + global.selectedClusterItemsV166().length.toLocaleString('ko-KR') + '개'] : ['지도에서 묶음을 눌러 고르세요', ''];
      if (text.dataset.said === said.join()) return;
      text.dataset.said = said.join(); text.textContent = said[0]; if (said[1]) { var sum = document.createElement('b'); sum.textContent = said[1]; text.append(' ', sum); }
    };
    var later = function() { global.requestAnimationFrame(tell); };
    new MutationObserver(later).observe(switched, {attributes: true, attributeFilter: ['class']}); new MutationObserver(later).observe(status, {childList: true});
    new MutationObserver(later).observe(count, {attributes: true, attributeFilter: ['data-pending', 'data-listing-count']});
    // The places are drawn anew a moment after the map has come to rest.
    global.kakao.maps.event.addListener(global.map, 'idle', function() { if (global.multiClusterMode) { later(); global.setTimeout(tell, 400); } });
    tell(); return true;
  }

  // ---- The view menu ----
  function viewMenu() {
    var menu = byId('mapQuickPopoverView'), measure = menu && menu.querySelector('[data-nv="measure"]'); if (!measure) return false;
    var words = {mapQuickAllBtnV261: '모든 매물', mapQuickHideDoneBtn: '거래중인 매물만', mapQuickDoneOnlyBtn: '계약완료만', mapQuickTodayBtn: '오늘 새로 들어온 매물'};
    Object.keys(words).forEach(function(id) { var one = byId(id); if (one) word(one.querySelector('span'), words[id]); });
    word(measure.querySelector('span'), '거리 재기');
    return true;
  }

  // ---- The edit window of a sale ----
  // What is changed often stands first. The fields stay where the app wrote them;
  // only their order on the page is another.
  var GROUPS = [['값', ['salePrice', 'totalDeposit', 'monthlyIncome']], ['연락처와 메모', ['landlordPhone', 'tenantPhone', 'memo']], ['건물', ['name', 'room', 'landAreaM2', 'grossAreaM2', 'exclusiveAreaM2', 'buildingAreaM2', 'buildingUse', 'state']], ['대출 · 수익', ['loanAmount', 'investmentAmount', 'monthlyNetIncome', 'statedMonthlyIncome', 'advertisedYield']]];
  var LAND = [['값', ['salePrice']], ['연락처와 메모', ['landlordPhone', 'state', 'memo']], ['토지', ['name', 'landAreaM2', 'landUse', 'zoning', 'roadAccess', 'parcelShape']]];
  var NAMES = {name: '건물 이름', room: '파는 층 · 호실', buildingUse: '건물 용도', totalDeposit: '보증금 합계', monthlyIncome: '한 달 월세 합계', landlordPhone: '소유자 전화', tenantPhone: '임차인 전화', memo: '메모', state: '상태', landAreaM2: '대지면적 (㎡)', grossAreaM2: '연면적 (㎡)', exclusiveAreaM2: '전용면적 (㎡)', buildingAreaM2: '건축면적 (㎡)',
    loanAmount: '융자금', investmentAmount: '실투자금', monthlyNetIncome: '한 달 수익 · 이자 뺀 것', statedMonthlyIncome: '한 달 수익 · 기준 모름', advertisedYield: '광고에 적힌 연 수익률 (%)', salePrice: '매매가'};
  function saleEdit(dialog) {
    var grid = dialog.querySelector('.sale-edit-grid-v1'), form = grid && grid.closest('form'); if (!grid || !form || grid.querySelector('.nv-group')) return;
    var land = !dialog.classList.contains('sale-edit-building-v186'), place = 0, title = dialog.querySelector('header h2');
    word(title, '매물 고치기'); dialog.setAttribute('aria-label', '매물 고치기');
    (land ? LAND : GROUPS).forEach(function(group) {
      var name = head(group[0]), first = true;
      group[1].forEach(function(key) {
        var field = grid.querySelector('[data-sale-edit="' + key + '"]'), label = field && field.closest('label'); if (!label) return;
        if (first) { name.style.order = ++place; label.before(name); if (place === 1) name.setAttribute('data-nv-first', ''); first = false; }
        if (key === 'memo') { var found = grid.querySelector('[data-memo-contacts-v224]'); if (found) found.style.order = ++place; }
        label.style.order = ++place; word(label.querySelector('span'), land && key === 'name' ? '매물 이름' : land && key === 'landAreaM2' ? '토지면적 (㎡)' : NAMES[key]);
        if (/^(name|salePrice)$/.test(key)) label.classList.add('nv-full'); if (/Phone$/.test(key) && !land) label.classList.add('nv-half');
      });
    });
    // From one 억 on the amount is told beside the number, below that its unit.
    var units = function() { grid.querySelectorAll('[data-sale-money-preview]').forEach(function(told) {
      var input = grid.querySelector('[data-sale-edit="' + told.dataset.saleMoneyPreview + '"]'), amount = Number(input.value.replace(/,/g, '')), box = told.parentElement; if (amount >= 0 && amount < 10000 && !input.validity.badInput) box.dataset.unit = '만원'; else delete box.dataset.unit;
    }); };
    form.addEventListener('input', units); units();
    // A size such as 603.966919 is shown short. The field keeps every digit, so
    // that looking at it changes nothing; pressing it shows all of them.
    grid.querySelectorAll('[data-sale-edit$="AreaM2"]').forEach(function(input) {
      var place = document.createElement('span'); place.className = 'nv-short'; input.before(place); place.append(input);
      var draw = function() { if (/^\d+\.\d{3,}$/.test(input.value)) place.dataset.word = String(Math.round(Number(input.value) * 100) / 100); else delete place.dataset.word; };
      input.addEventListener('input', draw); draw();
    });
  }

  // ---- The window that looks a lot up ----
  function parcel(dialog) {
    var check = dialog.querySelector('[data-check-parcel]'), status = dialog.querySelector('[data-lookup-status]'), input = dialog.querySelector('input'); if (!check || !status || !input) return;
    var service = global.JSParcelExternalLinksV1, wait = 0;
    dialog.setAttribute('data-nv-parcel', ''); word(dialog.querySelector('h2'), '토지 · 시세 조회'); dialog.setAttribute('aria-label', '토지 · 시세 조회');
    check.parentElement.classList.add('nv-copy'); dialog.querySelector('[data-parcel-link]').parentElement.classList.add('nv-ways');
    var tell = function() {
      var said = status.textContent, found = /^확인된 지번: (.+)$/.exec(said);
      var state = found ? 'ok' : /확인 중…|확인하고 있습니다/.test(said) ? 'wait' : /^(주소를 변경했습니다|지번 주소를 입력한)/.test(said) ? 'typing' : 'failed';
      dialog.dataset.nvParcel = state; dialog.querySelector('details').open = state === 'failed'; word(status, found ? found[1] + ' 확인됨' : state === 'wait' ? '지번을 확인하는 중입니다' : state === 'typing' ? '동과 번지를 넣으면 바로 확인합니다' : said);
    };
    new MutationObserver(tell).observe(status, {childList: true, characterData: true, subtree: true}); tell();
    // A whole lot number is checked once the typing rests.
    input.addEventListener('input', function() {
      global.clearTimeout(wait);
      wait = global.setTimeout(function() { if (dialog.open && service && /\d\s*$/.test(input.value) && service.parseAddress(input.value)) check.click(); }, 700);
    });
    input.addEventListener('keydown', function(event) { if (event.key === 'Enter') global.clearTimeout(wait); });
  }

  // ---- "12억 4,000만원": a space after 억, like everywhere else ----
  function spaced(text) { return text.replace(/억(?=\d)/g, '억 '); }
  function spacedPrice(work) { var price = work && work.price; if (price && !price.nvSpaced) { work.price = function(value) { return spaced(price(value)); }; work.price.nvSpaced = true; } return work; }
  // Taken as soon as it exists, so that the first list already has it.
  if (global.JSSaleWorkbenchV1) spacedPrice(global.JSSaleWorkbenchV1);
  else Object.defineProperty(global, 'JSSaleWorkbenchV1', {configurable: true, enumerable: true, get: function() { return undefined; }, set: function(work) { Object.defineProperty(global, 'JSSaleWorkbenchV1', {configurable: true, enumerable: true, writable: true, value: spacedPrice(work)}); }});
  // The windows for comparing and calculating write their amounts themselves.
  function spacedWindow(dialog) {
    var tell = function() { var walk = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT), node; while ((node = walk.nextNode())) if (/억\d/.test(node.data)) node.data = spaced(node.data); };
    new MutationObserver(tell).observe(dialog, {childList: true, characterData: true, subtree: true}); tell();
  }

  new MutationObserver(function(records) {
    records.forEach(function(record) { record.addedNodes.forEach(function(node) {
      if (node.id !== 'saleWorkbenchDialogV1') return;
      parcel(node); spacedWindow(node);
      if (node.classList.contains('sale-property-edit-v1')) { new MutationObserver(function() { saleEdit(node); }).observe(node.querySelector('.sale-workbench-body'), {childList: true}); saleEdit(node); if (global.JSGraphV1) global.JSGraphV1.changes(node, '[data-sale-edit]:not([type="checkbox"], [type="radio"])', '[data-sale-edit-save]'); }
    }); });
  }).observe(document.body, {childList: true});
  [emptyList, several, viewMenu].forEach(function(one) { (function start(tried) { if (!one() && tried < 150) global.setTimeout(function() { start(tried + 1); }, 100); })(0); });

  global.JSEaseV1 = {spaced: spaced};
})(window);
