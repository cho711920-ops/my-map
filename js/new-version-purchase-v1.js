/* Purchase review beside an open building for sale (/new, computers). It adds
 * up the rooms a landlord sends and compares the cash a purchase needs with
 * what the customer has. Amounts are in 만원. A review is kept in the account's
 * own cloud state, one per listing. The listing changes only through
 * "매물에 반영", which fills in and saves the existing edit form. */
(function(global) {
  'use strict';
  var SCOPE = 'purchaseReviewV1', MAX_ROOMS = 100, WIDTH = 392, NARROW = 330, GAP = 12;

  function clean(value) { return String(value == null ? '' : value).trim(); }
  function esc(value) { return clean(value).replace(/[&<>"']/g, function(char) { return '&#' + char.charCodeAt(0) + ';'; }); }

  // "3억5천", "1억 2,000", "500만원", "5000000원" and "500" in 만원.
  function amount(value) {
    var text = clean(value).replace(/[,\s]/g, ''), match;
    if (!text) return null;
    if ((match = /^(\d+(?:\.\d+)?)(만원|만|원)?$/.exec(text))) return match[2] === '원' ? Number(match[1]) / 10000 : Number(match[1]);
    match = /^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)천)?(?:(\d+(?:\.\d+)?)백)?(\d+(?:\.\d+)?)?(?:만원|만|원)?$/.exec(text);
    if (!match || !(match[1] || match[2] || match[3])) return null;
    return Number((Number(match[1] || 0) * 10000 + Number(match[2] || 0) * 1000 + Number(match[3] || 0) * 100 + Number(match[4] || 0)).toFixed(4));
  }
  function won(value) {
    if (value == null || !Number.isFinite(value)) return '-';
    var sign = value < 0 ? '-' : '', rest = Math.round(Math.abs(value) * 10) / 10, uk = Math.floor(rest / 10000), man = Math.round((rest - uk * 10000) * 10) / 10;
    if (!uk && !man) return '0원';
    return sign + (uk ? uk.toLocaleString('ko-KR') + '억' : '') + (uk && man ? ' ' : '') + (man ? man.toLocaleString('ko-KR') + '만' : '') + '원';
  }

  var MONEY = '(?:\\d[\\d,.]*억\\s*(?:\\d[\\d,.]*천)?\\s*(?:\\d[\\d,.]*)?(?:만원|만)?|\\d[\\d,.]*천\\s*(?:\\d[\\d,.]*)?(?:만원|만)?|\\d[\\d,.]*(?:만원|만|원)?)';
  var NAME = /^((?:지하|지층|B|b)\s*\d{0,4}(?:-\d{1,2})?\s*(?:호|층)?(?:\s*\d{1,4}\s*호)?|\d{1,4}(?:-\d{1,2})?\s*(?:호|층)(?:\s*\d{1,4}\s*호)?|\d{1,4}(?:-\d{1,2})?(?=[\s:.)]|$)|옥탑방?|주인\s*세대|상가|점포)/;
  function label(text, word) { var match = new RegExp(word + '\\s*[:은는]?\\s*(' + MONEY + ')').exec(text); return match ? amount(match[1]) : null; }

  // One room per line, as landlords type it or as copied from a spreadsheet.
  function parseRooms(text) {
    var rooms = [], skipped = [];
    clean(text).split(/\r?\n|[,;]\s+(?=(?:지하|B)?\s*\d{1,4}\s*호)/).forEach(function(source) {
      var line = clean(source).replace(/^[-*•·]\s*/, '');
      if (!line || !/\d|공실/.test(line) && !NAME.test(line)) return;
      if (/^(?:총\s*)?(?:합계|총계|총액|총)(?:[\s:]|$)/.test(line)) return;
      var match = NAME.exec(line), name = match ? match[1].replace(/\s+/g, ' ').trim() : '';
      var rest = line.slice(match ? match[0].length : 0).replace(/^[\s:.)]+/, ''), kind = /^(상가|점포|사무실|창고|주인\s*세대|원룸|투룸|쓰리룸|주택)/.exec(rest);
      if (kind) { name = (name + ' ' + kind[1]).trim(); rest = rest.slice(kind[0].length); }
      if (/^\d+$/.test(name)) name += '호';
      rest = rest.replace(/01\d[-.\s]?\d{3,4}[-.\s]?\d{4}/g, ' ').replace(/(?:만기|계약|입주)\s*[:]?\s*\d[\d.\-/년월일\s]*/g, ' ')
        .replace(/\d{2,4}\s*년(?:\s*\d{1,2}\s*월)?(?:\s*\d{1,2}\s*일)?/g, ' ').replace(/(?:^|\s)(?:\d{4}|\d{2})[.\-]\d{1,2}[.\-]\d{1,2}\.?/g, ' ')
        .replace(/\d+(?:\.\d+)?\s*(?:평|㎡|m2)/g, ' ').replace(/관리비?\s*[:]?\s*\d[\d,.]*\s*(?:만원|만|원)?/g, ' ');
      var vacant = /공실|비어|빈\s*방/.test(rest), deposit = null, rent = null, pair = new RegExp('(' + MONEY + ')\\s*/\\s*(' + MONEY + ')').exec(rest);
      if (pair) { deposit = amount(pair[1]); rent = amount(pair[2]); }
      else {
        deposit = label(rest, '(?:보증금|보증|전세금|전세|보)'); rent = label(rest, '(?:월세|월차임|차임|임대료|월)');
        if (deposit == null || rent == null) {
          var plain = (rest.match(new RegExp(MONEY, 'g')) || []).map(amount).filter(function(value) { return value != null; });
          if (!match && deposit == null && rent == null && plain.length < 2) { skipped.push(clean(source)); return; }
          if (deposit == null && rent == null) { deposit = plain[0] == null ? null : plain[0]; rent = plain[1] == null ? null : plain[1]; }
          else if (deposit != null && rent == null && !/전세/.test(rest) && plain[1] != null) rent = plain[1];
        }
      }
      // Spreadsheets often hold whole won: no room rents for 1억 a month.
      if (rent != null && rent >= 10000) { rent /= 10000; if (deposit >= 10000) deposit /= 10000; }
      else if (deposit != null && deposit >= 1000000) deposit /= 10000;
      if (deposit == null && rent == null && !vacant) { skipped.push(clean(source)); return; }
      rooms.push({name: name || (rooms.length + 1) + '번', deposit: deposit, rent: rent, vacant: vacant});
    });
    return {rooms: rooms.slice(0, MAX_ROOMS), skipped: skipped.concat(rooms.slice(MAX_ROOMS).map(function(room) { return room.name; }))};
  }

  function totals(rooms, full) {
    var used = rooms.filter(function(room) { return full || !room.vacant; });
    function sum(field) { return used.reduce(function(total, room) { return total + (Number(room[field]) || 0); }, 0); }
    return {deposit: sum('deposit'), rent: sum('rent'), count: rooms.length, vacant: rooms.filter(function(room) { return room.vacant; }).length};
  }
  function review(input) {
    var price = input.price, loan = input.loan || 0, cost = price == null ? 0 : price * (input.costRate || 0) / 100;
    var interest = loan * (input.rate || 0) / 1200, need = price == null ? null : price + cost - (input.deposit || 0) - loan;
    var net = (input.rent || 0) - interest - (input.expense || 0);
    return {cost: cost, interest: interest, need: need, net: net, yield: need > 0 ? net * 12 / need * 100 : null, left: need == null || input.funds == null ? null : input.funds - need};
  }
  global.JSPurchaseReviewV1 = {amount: amount, won: won, parseRooms: parseRooms, totals: totals, review: review};
  if (!global.document || document.documentElement.dataset.ui !== 'new') return;

  var root = document.documentElement, panel = null, tab = null, item = null, key = '', drafts = new Map(), watched = null, queued = false, placed = '', shown = '';
  function remembered(store, name, value) {
    try { if (value === undefined) return global[store].getItem(name); if (value === null) global[store].removeItem(name); else global[store].setItem(name, value); } catch (_) { return null; }
  }
  function account() { return clean(global.JSAuthenticatedAccountEmail).toLowerCase(); }
  function phone() { return !global.JSNewVersionV1 || global.JSNewVersionV1.isPhone() || root.classList.contains('js-mobile-app-v1'); }
  function draft() {
    if (!drafts.has(key)) drafts.set(key, {rooms: [], own: {}, full: false, version: null, savedAt: '', changed: false, failed: ''});
    return drafts.get(key);
  }
  function listed() {
    var detail = global.JSListingTradeV1.saleSummary(item) || {};
    function given(value) { var number = value == null || value === '' ? null : Number(value); return Number.isFinite(number) && number >= 0 ? number : null; }
    return {price: given(global.JSListingTradeV1.displayPrice(item)) || null, deposit: given(detail.totalDeposit), rent: given(detail.monthlyIncome), loan: given(detail.loanAmount)};
  }
  function values() {
    var state = draft(), ad = listed(), own = state.own;
    function pick(name, fallback) { return Object.hasOwn(own, name) ? own[name] : fallback; }
    var rooms = totals(state.rooms, state.full), counted = state.rooms.length > 0;
    return {ad: ad, rooms: rooms, counted: counted, price: pick('price', ad.price), loan: pick('loan', ad.loan), rate: pick('rate', amount(remembered('sessionStorage', 'nv-purchase-rate'))),
      costRate: pick('costRate', null), expense: pick('expense', null), deposit: counted ? rooms.deposit : pick('deposit', ad.deposit), rent: counted ? rooms.rent : pick('rent', ad.rent),
      funds: amount(remembered('sessionStorage', 'nv-purchase-funds'))};
  }

  function field(name, text, unit) {
    return '<label><span>' + text + '</span><span class="nv-buy-input"><input data-buy="' + name + '" inputmode="decimal" autocomplete="off"><em>' + unit + '</em></span><small data-buy-note="' + name + '"></small></label>';
  }
  function build() {
    panel = document.createElement('aside'); panel.id = 'nvPurchase'; panel.hidden = true; panel.setAttribute('aria-label', '매입검토 계산기');
    panel.innerHTML = '<header><div><h2>매입검토</h2><p data-buy-address></p></div><button type="button" data-buy-act="save">저장</button><button type="button" data-buy-act="close" aria-label="계산기 접기">×</button></header>' +
      '<section class="nv-buy-answer"><label><span>손님 자금</span><span class="nv-buy-input"><input data-buy="funds" inputmode="decimal" autocomplete="off" placeholder="예: 3억"><em>만원</em></span></label>' +
      '<div aria-live="polite"><p data-buy-answer></p><button type="button" data-buy-act="borrow" hidden></button><dl><div><dt>필요한 자기자금</dt><dd data-buy-out="need"></dd></div><div><dt>월 순수입</dt><dd data-buy-out="net"></dd></div><div><dt>연 수익률</dt><dd data-buy-out="yield"></dd></div></dl><small data-buy-warning></small></div></section>' +
      '<div class="nv-buy-body"><div class="nv-buy-grid">' + field('price', '매매가', '만원') + field('loan', '대출금', '만원') + field('deposit', '보증금 합계', '만원') + field('rent', '월세 합계', '만원') + '</div>' +
      '<h3>호실별 보증금 · 월세</h3><textarea data-buy-paste rows="3" aria-label="호실 현황 붙여넣기" placeholder="주인에게 받은 내용을 붙여넣으세요&#10;101호 500/35&#10;102호 전세 6000"></textarea>' +
      '<div class="nv-buy-row"><button type="button" data-buy-act="paste">표로 정리</button><button type="button" data-buy-act="add">호실 추가</button><button type="button" data-buy-act="clear" hidden>모두 지우기</button></div><p data-buy-paste-note role="status"></p>' +
      '<table hidden><thead><tr><th>호실</th><th>보증금</th><th>월세</th><th>공실</th><th></th></tr></thead><tbody></tbody><tfoot><tr><th data-buy-count></th><td data-buy-total="deposit"></td><td data-buy-total="rent"></td><td colspan="2"></td></tr></tfoot></table>' +
      '<label class="nv-buy-full" hidden><input type="checkbox" data-buy-full> 공실도 찬 것으로 계산</label>' +
      '<details><summary>이자율 · 취득비용 · 운영비</summary><div class="nv-buy-grid">' + field('rate', '대출 이자율', '연 %') + field('costRate', '취득비용', '매매가의 %') + field('expense', '월 운영비', '만원') + '</div>' +
      '<p class="nv-buy-help">취득비용은 취득세, 중개보수, 등기비를 합친 비율입니다. 세율은 건물과 손님에 따라 달라 직접 넣습니다.</p></details></div>' +
      '<footer><span data-buy-status role="status"></span><button type="button" data-buy-act="apply">매물에 반영</button></footer><dialog id="nvPurchaseApply" aria-labelledby="nvPurchaseApplyTitle"></dialog>';
    tab = document.createElement('button'); tab.id = 'nvPurchaseTab'; tab.type = 'button'; tab.hidden = true; tab.dataset.buyAct = 'open'; tab.textContent = '매입검토';
    document.body.append(panel, tab);
    panel.addEventListener('input', edited);
    // "1억" becomes 10,000 once the field is left; what cannot be read stays to be corrected.
    panel.addEventListener('change', function(event) { if (event.target.dataset.buy && !event.target.hasAttribute('aria-invalid')) drawFields(); });
    document.addEventListener('click', function(event) { var button = event.target.closest('[data-buy-act]'); if (button && item) acts[button.dataset.buyAct](button); });
    global.addEventListener('resize', place);
  }
  function out(selector) { return panel.querySelector(selector); }

  function drawRooms() {
    var state = draft();
    out('tbody').innerHTML = state.rooms.map(function(room, index) {
      function cell(name, value, text) { return '<td><input data-room="' + index + '" data-room-field="' + name + '" value="' + esc(value) + '" aria-label="' + esc(room.name) + ' ' + text + '" autocomplete="off"' + (name === 'name' ? '' : ' inputmode="decimal"') + '></td>'; }
      return '<tr' + (room.vacant ? ' data-vacant' : '') + '>' + cell('name', room.name, '이름') + cell('deposit', room.deposit, '보증금') + cell('rent', room.rent, '월세') +
        '<td><input type="checkbox" data-room="' + index + '" data-room-field="vacant" aria-label="' + esc(room.name) + ' 공실"' + (room.vacant ? ' checked' : '') + '></td><td><button type="button" data-buy-act="remove" data-index="' + index + '" aria-label="' + esc(room.name) + ' 지우기">×</button></td></tr>';
    }).join('');
    out('table').hidden = out('[data-buy-act=clear]').hidden = !state.rooms.length;
  }
  function drawFields(except) {
    var now = values();
    panel.querySelectorAll('[data-buy]').forEach(function(input) {
      if (input === except) return;
      var value = now[input.dataset.buy]; input.value = value == null ? '' : Number(value.toFixed(2)).toLocaleString('ko-KR');
      input.readOnly = now.counted && (input.dataset.buy === 'deposit' || input.dataset.buy === 'rent');
    });
    out('[data-buy-full]').checked = draft().full;
  }
  function drawResult() {
    var state = draft(), now = values(), result = review(now), answer = out('[data-buy-answer]'), warnings = [];
    answer.dataset.tone = result.left == null ? '' : result.left >= 0 ? 'enough' : 'short';
    answer.textContent = result.need == null ? '매매가를 넣으면 계산합니다' : result.left == null ? '손님 자금을 넣으면 바로 비교합니다' : result.left >= 0 ? (result.left ? won(result.left) + ' 남아요' : '자금이 딱 맞아요') : won(-result.left) + ' 부족해요';
    var borrow = out('[data-buy-act=borrow]'); borrow.hidden = !(result.left < 0); borrow.textContent = '부족한 만큼 대출을 늘려 계산';
    out('[data-buy-out=need]').textContent = won(result.need);
    out('[data-buy-out=net]').textContent = now.rent == null ? '월세 필요' : won(result.net);
    out('[data-buy-out=yield]').textContent = now.rent == null || result.yield == null ? '-' : result.yield.toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '%';
    out('[data-buy-out=net]').dataset.tone = result.net < 0 ? 'short' : '';
    var missing = [now.costRate == null ? '취득비용' : '', now.loan > 0 && now.rate == null ? '대출 이자' : ''].filter(Boolean);
    if (missing.length) warnings.push(missing.join('과 ') + (missing.length > 1 || missing[0] === '대출 이자' ? '는' : '은') + ' 뺀 계산입니다.');
    if (now.deposit == null) warnings.push('보증금 합계가 없습니다.');
    if (result.need != null && result.need <= 0) warnings.push('보증금과 대출이 매매가보다 많습니다. 숫자를 확인해 주세요.');
    out('[data-buy-warning]').textContent = warnings.join(' ');
    out('[data-buy-count]').textContent = '합계 ' + now.rooms.count + '개' + (now.rooms.vacant ? ' · 공실 ' + now.rooms.vacant : '');
    out('[data-buy-total=deposit]').textContent = now.rooms.deposit.toLocaleString('ko-KR'); out('[data-buy-total=rent]').textContent = now.rooms.rent.toLocaleString('ko-KR');
    out('.nv-buy-full').hidden = !now.rooms.vacant;
    var notes = {price: now.price, loan: now.loan, deposit: now.deposit, funds: now.funds};
    panel.querySelectorAll('[data-buy-note]').forEach(function(note) {
      var name = note.dataset.buyNote;
      note.textContent = name === 'costRate' ? (now.costRate ? won(result.cost) : '') : name === 'rate' ? (now.loan && now.rate ? '월 이자 ' + won(result.interest) : '') :
        now.counted && (name === 'deposit' || name === 'rent') ? '호실 합계' : notes[name] >= 10000 ? won(notes[name]) : '';
    });
    out('[data-buy-act=apply]').disabled = !changes().length;
    out('[data-buy-act=save]').disabled = state.version == null || !state.changed || !!state.saving;
    out('[data-buy-status]').textContent = state.failed || (state.saving ? '저장하는 중' : state.version == null ? '저장한 검토를 불러오는 중' : state.changed ? '아직 저장하지 않았습니다' : state.savedAt ? '내 계정에 저장됨 · ' + state.savedAt : '반영을 눌러야 매물 정보가 바뀝니다');
  }
  // What the calculator holds that differs from the listing.
  function changes() {
    var now = values(), state = draft();
    return [['price', 'salePrice', '매매가'], ['deposit', 'totalDeposit', '보증금 합계'], ['rent', 'monthlyIncome', '월세 합계'], ['loan', 'loanAmount', '융자금']].filter(function(one) {
      return now[one[0]] != null && now[one[0]] !== now.ad[one[0]] && !(one[0] === 'price' && !now.price);
    }).map(function(one) { return {field: one[1], label: one[2], before: now.ad[one[0]], after: now[one[0]], borrowed: one[0] === 'loan' && !!state.borrowed}; });
  }
  // The existing form checks for newer values, works out the investment and
  // recovers a failed save. It opens by itself only when it has something to say.
  function saveToListing(chosen) {
    var name = key, target = item.propertyId, tries = 0;
    root.dataset.nvApplying = '';
    function done() { root.removeAttribute('data-nv-applying'); }
    global.openPropertyEditModalV630(encodeURIComponent('id:' + target));
    (function fill() {
      var dialog = document.querySelector('dialog.sale-property-edit-v1[open]'), form = dialog && dialog.querySelector('form[data-sale-edit-form]');
      if (name !== key || ++tries > 200) { done(); return; }
      if (!form) { global.setTimeout(fill, 50); return; }
      chosen.forEach(function(one) {
        var input = form.querySelector('[data-sale-edit="' + one.field + '"]');
        input.value = String(one.after); input.dispatchEvent(new Event('input', {bubbles: true}));
      });
      form.requestSubmit(); done();
      if (draft().changed) acts.save();
    })();
  }
  function changed(state) { state.changed = true; state.edits = (state.edits || 0) + 1; state.failed = ''; }
  function edited(event) {
    var input = event.target, state = draft();
    if (input.dataset.room != null) {
      var room = state.rooms[input.dataset.room], name = input.dataset.roomField;
      room[name] = name === 'vacant' ? input.checked : name === 'name' ? input.value : amount(input.value);
      if (name === 'vacant') input.closest('tr').toggleAttribute('data-vacant', input.checked);
      if (name !== 'name' && name !== 'vacant') input.toggleAttribute('aria-invalid', !!clean(input.value) && room[name] == null);
      changed(state); drawFields(); drawResult(); return;
    }
    if (input.matches('[data-buy-full]')) { state.full = input.checked; changed(state); drawFields(); drawResult(); return; }
    if (!input.dataset.buy) return;
    var value = amount(input.value); input.toggleAttribute('aria-invalid', !!clean(input.value) && value == null);
    // The customer and the going rate stay the same while buildings are compared.
    if (input.dataset.buy === 'funds') remembered('sessionStorage', 'nv-purchase-funds', value == null ? null : String(value));
    else {
      if (input.dataset.buy === 'rate') remembered('sessionStorage', 'nv-purchase-rate', value == null ? null : String(value));
      if (input.dataset.buy === 'loan') state.borrowed = false;
      state.own[input.dataset.buy] = value; changed(state);
    }
    drawResult();
  }
  function redraw() { drawRooms(); drawFields(); drawResult(); }
  var acts = {
    open: function() { show(true); },
    // Closed for this building only: the next one opens with it again.
    close: function() { show(false); tab.focus({preventScroll: true}); },
    add: function() {
      var state = draft(); if (state.rooms.length >= MAX_ROOMS) return;
      state.rooms.push({name: '', deposit: null, rent: null, vacant: false}); changed(state); redraw(); panel.querySelector('tbody tr:last-child input').focus();
    },
    remove: function(button) { var state = draft(); state.rooms.splice(Number(button.dataset.index), 1); changed(state); redraw(); },
    clear: function() { var state = draft(); if (!global.confirm('넣은 호실을 모두 지울까요?')) return; state.rooms = []; changed(state); redraw(); },
    paste: function() {
      var box = out('[data-buy-paste]'), note = out('[data-buy-paste-note]'), state = draft();
      if (!clean(box.value)) { note.textContent = '호실 내용을 먼저 붙여넣어 주세요.'; box.focus(); return; }
      var found = parseRooms(box.value);
      // A room sent again replaces the earlier one, so nothing is counted twice.
      var before = state.rooms.slice();
      found.rooms.forEach(function(room) {
        var same = before.findIndex(function(one) { return one && one.name === room.name; });
        if (same >= 0) { state.rooms[same] = room; before[same] = null; } else if (state.rooms.length < MAX_ROOMS) state.rooms.push(room); else found.skipped.push(room.name);
      });
      box.value = found.skipped.join('\n');
      note.textContent = found.rooms.length + '개 호실을 넣었습니다.' + (found.skipped.length ? ' 읽지 못한 ' + found.skipped.length + '줄은 남겨두었습니다.' : '');
      if (found.rooms.length) changed(state);
      redraw();
    },
    borrow: function() { var state = draft(), now = values(), result = review(now); state.own.loan = Math.ceil((now.loan || 0) - result.left); state.borrowed = true; changed(state); drawFields(); drawResult(); },
    apply: function() {
      var list = changes(), dialog = out('#nvPurchaseApply'); if (!list.length) return;
      dialog.innerHTML = '<form method="dialog"><h3 id="nvPurchaseApplyTitle">매물 정보를 바꿀까요?</h3><p>' + esc(item.address) + '</p>' + list.map(function(one, index) {
        return '<label><input type="checkbox" value="' + index + '"' + (one.borrowed ? '' : ' checked') + '><span>' + one.label + '</span><b><s>' + (one.before == null ? '미제공' : won(one.before)) + '</s> ' + won(one.after) + '</b></label>' +
          (one.field === 'loanAmount' ? '<small>주인이 지금 갖고 있는 융자금입니다. 손님이 새로 받을 대출이면 체크를 빼 주세요.</small>' : '');
      }).join('') + '<div><button value="cancel">취소</button><button value="ok">체크한 항목 바꾸기</button></div></form>';
      dialog.onclose = function() {
        var chosen = list.filter(function(_, index) { return dialog.querySelector('input[value="' + index + '"]').checked; });
        if (dialog.returnValue === 'ok' && chosen.length) saveToListing(chosen);
      };
      dialog.returnValue = ''; dialog.showModal();
    },
    save: function() {
      var state = draft(), name = key, edits = state.edits, owner = account();
      if (state.version == null || state.saving) return;
      state.saving = true; state.failed = ''; drawResult();
      global.JSDataAccessV6.mutate('saveCloudState', {scope: SCOPE, recordKey: name, expectedAccountEmail: owner, expectedVersion: state.version,
        data: {rooms: state.rooms, own: state.own, full: state.full, borrowed: !!state.borrowed, address: clean(item.address), savedAt: new Date().toISOString()}}).then(function(result) {
        state.version = result.version; state.savedAt = when(new Date()); if (state.edits === edits) state.changed = false;
      }).catch(function(error) { state.failed = '저장하지 못했습니다. ' + clean(error && error.message); }).then(function() { state.saving = false; if (name === key) drawResult(); });
    }
  };
  function when(date) { return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0'); }
  function load() {
    var state = draft(), name = key;
    if (state.version != null || state.loading) return;
    state.loading = true;
    global.JSDataAccessV6.read('loadCloudState', {scope: SCOPE, recordKey: name, expectedAccountEmail: account()}).then(function(result) {
      var data = result.found && result.data || {};
      state.version = result.version || 0;
      if (result.found) state.savedAt = when(new Date(data.savedAt || result.updatedAt));
      // What was typed while this was loading is newer than the saved review.
      if (!state.changed) { state.rooms = Array.isArray(data.rooms) ? data.rooms : []; state.own = data.own || {}; state.full = !!data.full; state.borrowed = !!data.borrowed; if (name === key) { drawRooms(); drawFields(); } }
    }).catch(function() { state.failed = '저장한 검토를 불러오지 못했습니다. 계산은 되지만 저장은 잠겨 있습니다.'; }).then(function() { state.loading = false; if (name === key) drawResult(); });
  }

  function place() {
    if (!item || !watched) return;
    return beside(watched, panel, tab);
  }
  // A card of its own on the map, beside the detail and as tall as its content.
  function beside(drawer, card, handle) {
    var detail = drawer.getBoundingClientRect(), list = document.getElementById('sidebar').getBoundingClientRect(), room = detail.left - Math.max(0, list.right);
    var width = Math.min(WIDTH, room - 2 * GAP >= NARROW ? room - 2 * GAP : WIDTH), top = parseFloat(drawer.style.top) || 0, side = Math.round(root.clientWidth - detail.left);
    card.style.top = top + GAP + 'px'; card.style.right = side + GAP + 'px'; handle.style.right = side + 'px'; card.style.setProperty('--nv-beside-width', width + 'px'); card.style.setProperty('--nv-beside-height', global.innerHeight - top - 2 * GAP + 'px');
    // The map's own buttons wait until there is room.
    var free = room - width - GAP;
    if (!card.hidden && free < 180) root.dataset.nvMapCovered = free < 100 ? 'all' : 'part'; else root.removeAttribute('data-nv-map-covered');
    return room >= NARROW + 2 * GAP;
  }
  global.JSPurchaseReviewV1.beside = beside;
  function show(open) { panel.hidden = !open; tab.hidden = open; place(); }
  function sync() {
    queued = false;
    // The listing as the detail hands it to its own calculator button.
    var entry = watched.querySelector('.building-calculator-entry-v199'), visible = watched.getAttribute('aria-hidden') !== 'true', data = visible && !phone() && entry ? entry.dataset.saleItem : '';
    var next = null; try { next = data ? JSON.parse(data) : null; } catch (_) { next = null; }
    var nextKey = next ? clean(next.originalId || next.propertyId) : '';
    if (!nextKey) {
      if (item) { item = null; key = placed = shown = ''; panel.hidden = tab.hidden = true; root.removeAttribute('data-nv-map-covered'); }
      return;
    }
    if (!panel) build();
    var other = nextKey !== key || data !== shown; item = next; key = nextKey; shown = data;
    if (other) { out('[data-buy-address]').textContent = clean(item.address); out('[data-buy-paste]').value = ''; out('[data-buy-paste-note]').textContent = ''; redraw(); load(); }
    if (placed !== key) { placed = key; show(place()); } else place();
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(sync); } }
  global.JSPurchaseReviewV1.watch = function(drawer) {
    if (watched === drawer) return queue();
    watched = drawer;
    new MutationObserver(queue).observe(drawer, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden']});
    queue();
  };
})(typeof window === 'undefined' ? globalThis : window);