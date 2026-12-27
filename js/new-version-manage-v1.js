/* The windows of /new that manage the listings: what was changed, which
 * advertisement is which listing, and who may come in. The app writes its own
 * words and decides as before; this file only notes plain ones (data-word),
 * which the css shows in their place. */
(function(global) {
  'use strict';
  if (document.documentElement.dataset.ui !== 'new' || global.JSManageV1) return;
  function byId(id) { return document.getElementById(id); }
  function word(node, text) { if (!node) return; if (text == null) delete node.dataset.word; else if (node.dataset.word !== text) node.dataset.word = text; }
  function plain(value) { return Number(value).toLocaleString('ko-KR', {maximumFractionDigits: 2}); }
  function given(value) { return value != null && String(value).trim() !== '' && Number.isFinite(Number(String(value).replace(/,/g, ''))); }

  // ---- What was changed ----
  var records = new Map(), names = null;
  function money(value) {
    var amount = Number(String(value).replace(/,/g, ''));
    return amount >= 10000 && global.JSSaleWorkbenchV1 ? global.JSSaleWorkbenchV1.price(amount) : plain(amount) + '만원';
  }
  function said(label, value) {
    if (value === 'active') return '계약가능';
    if (!given(value)) return null;
    value = String(value).replace(/,/g, '');
    if (/^(보증금|월세|관리비|권리금)$|\(만원\)$/.test(label)) return money(value);
    if (/^면적$/.test(label)) return plain(value) + '㎡';
    var unit = /\((㎡|%)\)$/.exec(label); return unit ? plain(value) + unit[1] : null;
  }
  // Two long memos often start alike: only the part that differs is told.
  function differing(before, after) {
    var from = 0, end = 0, least = Math.min(before.length, after.length);
    while (from < least && before[from] === after[from]) from++;
    while (end < least - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
    // Whole words only.
    function letter(text, at) { return /\S/.test(text.charAt(at)); }
    while (from > 0 && letter(before, from - 1) && (letter(before, from) || letter(after, from))) from--;
    while (end > 0 && letter(before, before.length - end) && (letter(before, before.length - end - 1) || letter(after, after.length - end - 1))) end--;
    if (from + end > least) end = Math.max(0, least - from);
    function part(text) { var cut = text.slice(from, text.length - end).replace(/\s+/g, ' ').replace(/^[\s·/,]+|[\s·/,]+$/g, ''); return cut.length > 90 ? cut.slice(0, 88) + '…' : cut; }
    return [part(before), part(after)];
  }
  function history() {
    var panel = byId('operationsHistoryPanel'); if (!panel) return;
    panel.querySelectorAll('.operations-history-card-v1').forEach(function(card) {
      var time = card.querySelector('time'), at = /^(\d+)\. (\d+)\. (.+)$/.exec(time.textContent), kind = card.querySelector('.operations-history-meta-v1 b'), who = card.querySelector('.operations-history-meta-v1 span');
      if (at) word(time, Number(at[1]) + '월 ' + Number(at[2]) + '일 ' + at[3].replace(/ 0(?=\d:)/, ' '));
      // The lines below already say what an ordinary edit was.
      kind.toggleAttribute('data-nv-plain', /수정$/.test(kind.textContent));
      var mail = who.textContent.trim(); word(who, '고친 사람: ' + (/@/.test(mail) ? names && names.get(mail.toLowerCase()) || mail.split('@')[0] : '자동 처리'));
      var button = card.querySelector('footer button'), id = button && /restoreListingHistoryV1\((\d+)/.exec(button.getAttribute('onclick') || ''), record = id && records.get(Number(id[1]));
      card.querySelectorAll('li').forEach(function(line, at) {
        var label = line.querySelector('b'), before = line.querySelector('span'), after = line.querySelector('em'), name = label.textContent, change = record && record.changes && record.changes[at];
        word(label, name.replace(/\((만원|㎡|%)\)$/, ''));
        var old = said(name, before.textContent), now = said(name, after.textContent);
        line.removeAttribute('data-nv-change');
        if (name === '메모' && change && typeof change.before === 'string' && typeof change.after === 'string' && change.before && change.after) {
          var parts = differing(change.before, change.after); old = parts[0]; now = parts[1];
          if (!old !== !now) line.dataset.nvChange = old ? 'gone' : 'added';
          else if (!old) { old = '줄이나 띄어쓰기'; now = '정리함'; }
        }
        word(before, old); word(after, now); line.toggleAttribute('data-nv-first', before.textContent === '없음');
      });
    });
  }
  function learn() {
    if (names) return; names = new Map();
    global.JSDataAccessV6.read('userManagement', undefined, {errorMessage: '사용자 이름을 불러오지 못했습니다.'}).then(function(data) {
      (data.users || []).forEach(function(one) { if (one.email && one.displayName) names.set(String(one.email).toLowerCase(), one.displayName); }); history();
    }).catch(function() { names = null; });
  }
  // The window shows the first 67 letters of a value; the whole one is in the answer.
  function keepRecords() {
    var access = global.JSDataAccessV6; if (!access) return false;
    global.JSDataAccessV6 = Object.freeze(Object.assign({}, access, {read: function(action, params) {
      var asked = access.read.apply(access, arguments);
      return action !== 'listingHistory' || params && params.memoOnly ? asked : asked.then(function(data) { (data && data.items || []).forEach(function(one) { records.set(Number(one.id), one); }); return data; });
    }}));
    return true;
  }

  // ---- Which advertisement is which listing ----
  function guess(text) { return /자동통합/.test(text) ? '같은 매물로 보임' : /신규등록/.test(text) ? '다른 매물로 보임' : '직접 비교'; }
  function values(box) {
    box.querySelectorAll('.review-rental-values > span').forEach(function(one, at) {
      var name = one.querySelector('b'), value = one.textContent.replace(name.textContent, '').trim();
      word(name, ['보증금', '월세', '면적'][at]); if (given(value)) one.dataset.unit = ['만', '만', '평'][at]; else delete one.dataset.unit;
    });
  }
  function reviews() {
    var panel = byId('operationsReviewsPanel'), bar = panel && panel.querySelector('.review-toolbar'); if (!bar) return;
    function each(selector, tell) { panel.querySelectorAll(selector).forEach(tell); }
    word(bar.querySelector('strong'), '같은 매물인지 골라 주세요');
    each('.review-toolbar-actions button', function(one, at) { word(one, ['비교할 매물이 하나인 것 합치기', '확실한 것 자동 정리', '새로고침'][at]); });
    var search = byId('reviewAddressSearch'); if (search) { search.placeholder = '주소로 찾기'; search.setAttribute('aria-label', '주소로 찾기'); }
    // The server never answers with the middle one.
    each('.review-filter-buttons button', function(one) { var name = one.textContent; word(one, {'높음': '직접 비교', '낮음': '거의 확실'}[name]); one.toggleAttribute('data-nv-none', name === '중간'); });
    var chosen = '';
    each('.review-group-button', function(one) {
      var small = one.querySelector('small').textContent, sort = guess(small), count = parseInt(small, 10), place = one.querySelector('span');
      word(place, place.textContent.split(' · ')[0] + ' · ' + sort + (count > 1 ? ' · 광고 ' + count + '건' : '')); if (one.classList.contains('active')) chosen = sort;
    });
    var chip = panel.querySelector('.review-risk'); word(chip, chosen || null); if (chip) chip.toggleAttribute('data-nv-same', chosen === '같은 매물로 보임');
    var listed = panel.querySelectorAll('.review-candidate-compact');
    word(panel.querySelector('.review-existing-panel .review-section-heading strong'), '지금 있는 매물 ' + listed.length + '건');
    var fresh = panel.querySelector('.review-new-panel .review-section-heading strong'); word(fresh, fresh && '새로 모은 광고 ' + fresh.textContent);
    listed.forEach(function(card, at) {
      var title = card.querySelector('h4'), note = card.querySelector('p'), cut = note.textContent.indexOf(' · '), place = (cut < 0 ? note.textContent : note.textContent.slice(0, cut)).trim(), named = title.textContent.replace(/^기존 \d+\s*/, '').trim();
      word(title, (listed.length > 1 ? (at + 1) + '번 ' : '') + (named === '기존 대표매물' ? place : named));
      if (named === '기존 대표매물') word(note, cut < 0 ? '' : note.textContent.slice(cut + 3)); else word(note, null);
      word(card.querySelector('.review-master-controls span'), '이 매물과 같음'); values(card);
    });
    each('.review-item-compact', function(one) {
      var label = one.querySelector('.review-compact-title strong'), text = label.textContent;
      word(label, text.replace(/^같은매물 · 기존 (\d+)번 · /, function(_, number) { return (listed.length > 1 ? number + '번과 ' : '') + '같아 보임 · '; }).replace(/^다른매물 · /, '달라 보임 · ').replace(/^직접확인 · /, '직접 비교 · ').replace(/^복수 후보 .*/, '비슷한 매물이 여러 개 · 지금 있는 매물에서 하나를 고르세요')); values(one);
    });
    [['merge', '같은 매물입니다'], ['create', '다른 매물입니다'], ['hold', '나중에 볼게요']].forEach(function(one) { word(panel.querySelector('.review-action-buttons .' + one[0]), one[1]); });
  }

  // ---- Who may come in ----
  function users() {
    var panel = byId('operationsUsersPanel'), top = panel && panel.querySelector('.operations-admin-toolbar'); if (!top) return;
    word(top.querySelector('strong'), '함께 쓰는 사람'); word(top.querySelector('span'), '여기 있는 사람만 JS부동산에 들어올 수 있습니다');
    panel.querySelectorAll('.operations-user-section-title-v1').forEach(function(one) {
      var own = one.classList.contains('operations-local-title-v1');
      word(one.querySelector('strong'), own ? '로그인 아이디' : '새로 추가하기');
      word(one.querySelector('span'), own ? 'Google 대신 아이디와 비밀번호로 들어올 때 씁니다. 찜과 임장 기록은 그대로입니다' : 'Google 이메일을 넣으면 그 계정으로 로그인합니다');
    });
    panel.querySelectorAll('article').forEach(function(row) {
      var on = row.querySelector('.operations-user-active-v1 input'), save = row.querySelector('button'), before = '';
      function now() { return JSON.stringify([].map.call(row.querySelectorAll('input, select'), function(one) { return one.type === 'checkbox' ? one.checked : one.value; })); }
      function tell() { word(row.querySelector('.operations-user-active-v1 span'), on.checked ? '사용 중' : '막아둠'); row.toggleAttribute('data-nv-changed', now() !== before); }
      word(row.querySelector('small'), '고정된 계정'); word(save, '저장하기'); before = now(); tell();
      row.addEventListener('input', tell); row.addEventListener('change', tell);
    });
  }

  function start() {
    var body = document.querySelector('.operations-center-dialog'); if (!body || !byId('operationsReviewsPanel')) return false;
    // Each panel is written anew as a whole; attributes set here are not watched.
    new MutationObserver(function(seen) {
      var touched = new Set(seen.map(function(one) { var panel = one.target.closest && one.target.closest('.operations-panel'); return panel && panel.id; }));
      if (touched.has('operationsHistoryPanel')) { if (byId('operationsHistoryPanel').querySelector('article')) learn(); history(); }
      if (touched.has('operationsReviewsPanel')) reviews();
      if (seen.some(function(one) { return one.target.id === 'operationsUsersPanel'; })) users();
    }).observe(body, {childList: true, subtree: true});
    history(); reviews(); users(); return true;
  }
  [keepRecords, start].forEach(function(one) { (function again(tried) { if (!one() && tried < 150) global.setTimeout(function() { again(tried + 1); }, 100); })(0); });

  global.JSManageV1 = {differing: differing};
})(window);
