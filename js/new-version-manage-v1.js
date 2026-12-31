/* The windows of /new that manage the listings: what was changed, which
 * advertisement is which listing, who may come in, what the collectors brought
 * and the window for a new listing. The app writes its own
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
  var records = new Map(), listed = [], names = null;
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
  // Today and yesterday are told only of a record whose whole date is known.
  function dayOf(at, time) {
    var record = listed[at], date = record && new Date(record.createdAt), shown = /^(\d+)\. (\d+)\./.exec(time);
    if (!date || isNaN(date) || date.toLocaleString('ko-KR', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}) !== time) return shown ? Number(shown[1]) + '월 ' + Number(shown[2]) + '일' : '날짜 모름';
    var now = new Date(), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 864e5);
    return days === 0 ? '오늘' : days === 1 ? '어제' : (date.getFullYear() === now.getFullYear() ? '' : date.getFullYear() + '년 ') + (date.getMonth() + 1) + '월 ' + date.getDate() + '일';
  }
  function searching(panel) {
    var form = panel.querySelector('.operations-history-search-v1'); if (!form || form.hasAttribute('data-nv-plain')) return; form.setAttribute('data-nv-plain', '');
    var input = form.elements.search, only = form.elements.completedOnly, find = form.querySelector('[type=submit]'), asked = '';
    input.placeholder = '주소나 건물 이름으로 찾기'; input.setAttribute('enterkeyhint', 'search'); find.setAttribute('aria-label', '찾기');
    function mark() { only.closest('label').toggleAttribute('data-nv-on', only.checked); }
    only.addEventListener('change', mark); form.addEventListener('reset', function() { global.setTimeout(mark, 0); }); form.addEventListener('submit', function() { asked = input.value.trim(); });
    // Emptied by its own cross: everything again.
    input.addEventListener('input', function() { if (!input.value && asked) form.requestSubmit(); }); mark();
  }
  function history() {
    var panel = byId('operationsHistoryPanel'), last = ''; if (!panel) return; searching(panel);
    panel.querySelectorAll('.operations-history-card-v1').forEach(function(card, index) {
      var day = dayOf(index, card.querySelector('time').textContent), above = card.previousElementSibling, title = above && above.classList.contains('nv-day') ? above : null;
      if (day === last) { if (title) title.remove(); } else { if (!title) { title = document.createElement('div'); title.className = 'nv-day'; title.setAttribute('role', 'heading'); title.setAttribute('aria-level', '3'); card.before(title); } word(title, day); title.setAttribute('aria-label', day); last = day; }
      var place = card.querySelector('header span'); word(place, place.textContent.replace(/^대전(?:광역시)? /, '')); card.toggleAttribute('data-nv-noplace', !place.textContent.trim());
      var time = card.querySelector('time'), at = /^(\d+)\. (\d+)\. (.+)$/.exec(time.textContent), kind = card.querySelector('.operations-history-meta-v1 b'), who = card.querySelector('.operations-history-meta-v1 span');
      if (at) word(time, at[3].replace(/ 0(?=\d:)/, ' '));
      // The lines below already say what an ordinary edit was.
      card.toggleAttribute('data-nv-plain', /수정$/.test(kind.textContent));
      var mail = who.textContent.trim(); word(who, /@/.test(mail) ? names && names.get(mail.toLowerCase()) || mail.split('@')[0] : '자동 처리');
      var button = card.querySelector('footer button'), id = button && /restoreListingHistoryV1\((\d+)/.exec(button.getAttribute('onclick') || ''), record = id && records.get(Number(id[1]));
      if (button) { word(button, /해제/.test(button.textContent) ? '완료 풀기' : '되돌리기'); button.setAttribute('aria-label', button.dataset.word); }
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
    if (global.JSOfficeV1) global.JSOfficeV1.people(panel);
  }
  function learn() {
    if (names) return; names = new Map();
    global.JSDataAccessV6.read('userManagement', undefined, {errorMessage: '사용자 이름을 불러오지 못했습니다.'}).then(function(data) {
      (data.users || []).forEach(function(one) { if (one.email && one.displayName) names.set(String(one.email).toLowerCase(), one.displayName); }); history(); if (byId('propertyTimelineModal')) timeline(byId('propertyTimelineModal'));
    }).catch(function() { names = null; });
  }
  // "It is up to date" goes without saying, and so does an error of the
  // collectors once their numbers did come. What went wrong last or what was
  // saved is still told.
  var failed = '', over = false;
  function quiet() {
    var said = byId('operationsCenterMessage'), text = said && said.textContent.trim(); if (!said) return;
    said.toggleAttribute('data-nv-quiet', /최신 상태로 (불러왔|연결되었)습니다\.?$|^사용자 권한을 확인했습니다\.?$/.test(text) || over && !!failed && text === failed.trim());
  }
  // The window shows the first 67 letters of a value; the whole one is in the answer.
  function keepRecords() {
    var access = global.JSDataAccessV6; if (!access) return false;
    global.JSDataAccessV6 = Object.freeze(Object.assign({}, access, {read: function(action, params) {
      var asked = access.read.apply(access, arguments);
      asked.then(function(data) { if (action === 'operationsQualityHolds') holds = data; if (action === 'collectionStatus') { over = true; if (global.JSOfficeV1) global.JSOfficeV1.keep(data, params); quiet(); } }, function(error) {
        var told = String(error && error.message || '');
        // Another page that failed with the same words is told as well.
        if (action === 'collectionStatus') { failed = told; over = false; } else if (told === failed) failed = '';
        quiet();
      });
      return action !== 'listingHistory' || params && params.memoOnly ? asked : asked.then(function(data) { var items = data && data.items || []; items.forEach(function(one) { records.set(Number(one.id), one); }); if (!(params && params.propertyId)) listed = (params && Number(params.cursor) ? listed : []).concat(items); return data; });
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
    if (global.JSOfficeV1) global.JSOfficeV1.compare(panel);
  }

  // ---- Who may come in ----
  function users() {
    var panel = byId('operationsUsersPanel'), top = panel && panel.querySelector('.operations-admin-toolbar'); if (!top) return;
    panel.querySelectorAll('.operations-user-section-title-v1').forEach(function(one) {
      var own = one.classList.contains('operations-local-title-v1');
      word(one.querySelector('strong'), own ? '로그인 아이디' : '새 사람 추가하기');
      word(one.querySelector('span'), own ? 'Google 대신 아이디와 비밀번호로 들어올 때 씁니다. 찜과 임장 기록은 그대로입니다' : '구글 이메일을 넣으면 그 계정으로 로그인합니다');
      if (own || one.querySelector('button')) return;
      // The fields come when somebody is to be added.
      var open = document.createElement('button'), form = one.nextElementSibling, role = form.elements.role; open.type = 'button'; open.className = 'nv-user-add';
      var show = function(on) { form.hidden = !on; one.toggleAttribute('data-nv-open', on); word(open, on ? '접기' : '추가하기'); open.setAttribute('aria-label', on ? '새 사람 추가 접기' : '새 사람 추가하기'); open.setAttribute('aria-expanded', String(on)); }, tell = function() { if (global.JSOfficeV1) global.JSOfficeV1.rights(form, role.value); };
      open.addEventListener('click', function() { show(form.hidden); if (!form.hidden) form.elements.email.focus(); }); role.addEventListener('change', tell); form.addEventListener('reset', function() { global.setTimeout(tell, 0); }); one.append(open); tell(); show(false);
    });
    panel.querySelectorAll('article').forEach(function(row) {
      var on = row.querySelector('.operations-user-active-v1 input'), save = row.querySelector('button'), role = row.querySelector('[data-user-role]'), fixed = row.querySelector('small'), before = '';
      function now() { return JSON.stringify([].map.call(row.querySelectorAll('input, select'), function(one) { return one.type === 'checkbox' ? one.checked : one.value; })); }
      function tell() { word(row.querySelector('.operations-user-active-v1 span'), on.checked ? '들어올 수 있음' : '막아 둠'); if (role) { word(role.parentElement.querySelector('span'), ''); if (global.JSOfficeV1) global.JSOfficeV1.rights(row, role.value); } row.toggleAttribute('data-nv-changed', now() !== before); }
      var mine = !!role && role.dataset.userRole.trim().toLowerCase() === String(global.JSAuthenticatedAccountEmail || '').trim().toLowerCase();
      word(fixed, mine ? '내 계정' : '고정된 계정'); row.toggleAttribute('data-nv-mine', mine && !!fixed && on.checked); word(save, '저장하기'); before = now(); tell();
      row.addEventListener('input', tell); row.addEventListener('change', tell);
    });
  }

  // ---- What the collectors brought ----
  var CELLS = {'목록 확인': '살펴본 광고', '신규광고': '새 광고', '신규통합매물': '새 매물', '통합·갱신': '합치거나 바뀐 것', '변경·통합': '합치거나 바뀐 것', '검증': '골라야 할 것', '원본광고 미노출': '내려간 광고', '광고 재등장': '다시 올라온 광고', '중복': '겹친 광고', '기존 동일': '그대로인 광고',
    '주소 보류': '주소를 못 찾은 광고', '조회·저장 실패': '실패한 것', '필수정보 제외': '정보가 모자란 것', '출처·범위': '어디서', '판정 상태': '결과', '완료시각': '끝난 시각', '범위': '구역', '완전': '다 봤는지', '발견': '살펴본 광고'};
  var HEADS = {'통합·갱신': '바뀐 매물', '변경·통합': '바뀐 매물', '기존 동일': '그대로', '주소 보류': '주소 못 찾음'};
  var RESULTS = {'미기록': '기록 없음', 'Y': '예', 'N': '아니오', '종료 판정 보류': '내려간 광고 확인 전', '동일 범위 비교 완료': '내려간 광고까지 확인', '비교 기준 저장': '비교 기준을 새로 잡음', '목록 확인 완료': '다 살펴봄', '완전수집 완료': '다 살펴봄', '수집 종료 · 부분결과 확인': '일부만 살펴봄'};
  function clock(text) {
    var found = /(\d{4})\.(\d+)\.(\d+)\.? (\d+):(\d+)/.exec(text); if (!found) return null;
    var hour = Number(found[4]), minute = Number(found[5]), today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) === [found[1], found[2], found[3]].join('-');
    return {at: Date.parse(found[1] + '-' + found[2].padStart(2, '0') + '-' + found[3].padStart(2, '0') + 'T' + found[4].padStart(2, '0') + ':' + found[5] + ':00+09:00'), time: found[4] + ':' + found[5], said: (today ? '오늘 ' : Number(found[2]) + '월 ' + Number(found[3]) + '일 ') + (hour < 6 ? '새벽' : hour < 12 ? '오전' : hour < 18 ? '오후' : '저녁') + ' ' + (hour % 12 || 12) + '시' + (minute ? ' ' + minute + '분' : '')};
  }
  // The line of the last run, told as a few numbers. Nothing is told that the line does not say.
  function run(card, bar) {
    var told = card && card.querySelector('p'), status = card && card.querySelector('header span'), line = told ? told.textContent : '', from = clock((/시작 ([\d.: ]+)/.exec(line) || [])[1] || '');
    var head = bar.querySelector('strong'), under = bar.querySelector('span'); word(under, '');
    if (!status || !from) { word(head, /에 시작한 수집이 없습니다/.test(line) ? '이 날 시작한 수집이 없습니다' : '매일 하는 수집'); return; }
    function count(name) { var found = new RegExp(name + ' ([\\d,]+|미기록)').exec(line); return found ? found[1] : ''; }
    var end = clock((/서버 완료 ([\d.: ]+)/.exec(line) || [])[1] || ''), last = clock((/마지막 수신 ([\d.: ]+)/.exec(line) || [])[1] || ''), going = status.textContent.trim();
    word(head, from.said + (/10분 경과/.test(going) ? ' 수집이 멈춘 것 같습니다' : going === '실행 중' ? ' 수집을 하고 있습니다' : ' 수집이 끝났습니다'));
    word(under, from.time + ' 시작' + (end ? ', ' + end.time + ' 끝' : last ? ', 마지막 소식 ' + last.time : ''));
    card.setAttribute('data-nv-run', ''); word(card.querySelector('summary'), '구역마다 보기');
    if (card.querySelector('.nv-run')) return;
    var box = document.createElement('div'); box.className = 'nv-run';
    [['이번 실행 신규광고', '새 광고', '건', true], ['신규통합매물', '새 매물', '건', true], ['정상', '잘 끝난 구역', '곳', true], ['주소보류', '주소를 못 찾은 구역', '곳'], ['부분', '일부만 된 구역', '곳'], ['실패', '실패한 구역', '곳']].forEach(function(one) {
      var value = count(one[0]); if (!value || value === '0' && !one[3]) return;
      var part = document.createElement('span'); part.dataset.name = one[1]; part.dataset.value = value === '미기록' ? '기록 없음' : value + one[2]; box.append(part);
    });
    // The next start is told when it is known, a warning always.
    var next = clock((/확장 다음 실행 ([\d.: ]+)/.exec(line) || [])[1] || ''), warned = (/⚠[^.]*\.[^.]*\./.exec(line) || [''])[0], old = /하루 이상 지났습니다/.test(line) ? '컴퓨터의 수집 예약을 확인한 지 하루가 넘었습니다' : '';
    next = [next && next.at > Date.now() ? '다음 수집: ' + next.said : '', warned, old].filter(Boolean).join('\n'); if (next) box.dataset.next = next;
    told.after(box);
  }
  // Of twelve numbers three are read every day; what somebody has to look at is
  // told as one more, and the rest stands behind a button.
  var opened = new Set();
  function brief(card, called) {
    var grid = card.querySelector('.collection-result-grid'), name = called || card.querySelector('h3').textContent; if (!grid || card.querySelector('.nv-source-more')) return;
    var sum = 0, known = false;
    grid.querySelectorAll(':scope > div').forEach(function(cell) {
      var value = cell.querySelector('b').textContent.replace(/,/g, ''); cell.toggleAttribute('data-nv-rest', ['신규광고', '신규통합매물', '원본광고 미노출'].indexOf(cell.querySelector('small').textContent) < 0);
      if (cell.matches('.review, .fail') && given(value)) { known = true; sum += Number(value); }
    });
    var check = document.createElement('div'), more = document.createElement('button'); check.className = 'nv-source-check'; check.dataset.value = known ? plain(sum) : '기록 없음'; check.toggleAttribute('data-nv-some', sum > 0);
    more.type = 'button'; more.className = 'nv-source-more';
    function show(on) { card.toggleAttribute('data-nv-open', on); more.dataset.word = on ? '접기' : '나머지 숫자 보기'; more.setAttribute('aria-expanded', String(on)); more.setAttribute('aria-label', name + (on ? ' 숫자 접기' : ' 나머지 숫자 보기')); }
    more.addEventListener('click', function() { var on = !card.hasAttribute('data-nv-open'); if (on) opened.add(name); else opened.delete(name); show(on); });
    grid.append(check); grid.after(more); if (global.JSOfficeV1) global.JSOfficeV1.outcome(card); show(opened.has(name));
  }
  // The reasons a collector gives, in words of the office.
  function reason(text) {
    var found;
    if ((found = /^(?:주소 미확인|정확한 주소 미제공 · 지도 등록 보류) (\d+)건$/.exec(text))) return '주소를 알 수 없어 지도에 못 올린 광고 ' + found[1] + '건';
    if ((found = /^조회·저장 실패 (\d+)건$/.exec(text))) return '읽거나 저장하지 못한 광고 ' + found[1] + '건';
    if ((found = /^이전 기록 사유 미분류 (\d+)건$/.exec(text))) return '까닭이 적혀 있지 않은 것 ' + found[1] + '건';
    return /D1_ERROR|overloaded/i.test(text) ? '그때 서버가 붐볐습니다' : text;
  }
  function guidance(line) {
    if (/^확인: /.test(line)) return line.slice(4).split(', ').map(reason).filter(function(one, at, all) { return all.indexOf(one) === at; }).join('\n');
    if (/^정확한 주소가 확인될 때까지/.test(line)) return '주소를 알게 되면 지도에 올립니다';
    if (/^일시적인 연결 문제/.test(line)) return '잠깐 연결이 끊긴 것 같습니다';
    if (/^아래 상세 사유와/.test(line)) return '자세한 까닭은 아래에서 볼 수 있습니다';
    return line;
  }
  // One day: four numbers, how far each district was looked at, and the single
  // runs behind a button. A run with a warning is never put away.
  var COVERED = {'완료': ['다 봄', 'done'], '기록 없음': ['기록 없음', 'none'], '선택 범위 확인': ['일부만 봄', 'part'], '진행·확인 필요': ['덜 봄', 'part']};
  function daily(box) {
    var over = box.querySelector('.collection-coverage'), runs = box.querySelector('.collection-table-wrap'); if (!over || box.querySelector('.nv-day-more')) return;
    brief(box, '날짜별');
    box.querySelectorAll(':scope > p').forEach(function(one) {
      var ads = /^신규광고 미기록 (\d+)개 범위/.exec(one.textContent), seen = /^목록 수 미기록 (\d+)개 범위/.exec(one.textContent);
      if (ads) word(one, '새 광고 수가 적히지 않은 수집이 ' + ads[1] + '번 있어 합계를 내지 않았습니다'); if (seen) word(one, '살펴본 광고 수가 적히지 않은 수집 ' + seen[1] + '번은 뺀 숫자입니다');
      if (/^조회 상한에 도달해/.test(one.textContent)) word(one, '기록이 많아 오래된 것은 빠졌을 수 있습니다');
    });
    var rows = Array.from(over.querySelectorAll(':scope > p')).map(function(one) {
      var source = one.querySelector('b').textContent; return [source, one.textContent.slice(source.length).trim().split(' · ').map(function(part) { var at = part.indexOf(' '); return [part.slice(0, at), part.slice(at + 1)]; })];
    });
    // Words this file does not know stay as the app wrote them.
    if (rows.length && rows.every(function(row) { return row[1].length === rows[0][1].length && row[1].every(function(one, at) { return COVERED[one[1]] && one[0] === rows[0][1][at][0]; }); })) {
      var table = document.createElement('div'); table.className = 'nv-day-seen'; table.setAttribute('role', 'table'); table.setAttribute('aria-label', '어느 구까지 살펴봤나요?');
      var line = function(cells) { var row = document.createElement('div'); row.setAttribute('role', 'row'); cells.forEach(function(one) { var cell = document.createElement('span'); cell.setAttribute('role', 'cell'); if (one[0]) { cell.dataset.word = one[0]; cell.setAttribute('aria-label', one[0]); } if (one[1]) cell.dataset.state = one[1]; row.append(cell); }); table.append(row); };
      line([['']].concat(rows[0][1].map(function(one) { return [one[0]]; }))); rows.forEach(function(row) { line([[row[0]]].concat(row[1].map(function(one) { return COVERED[one[1]]; }))); });
      over.setAttribute('data-nv-told', ''); over.before(table); if (global.JSOfficeV1) global.JSOfficeV1.day(box, rows, COVERED);
    }
    var more = document.createElement('button'), warned = Array.from(runs.querySelectorAll('td[colspan]')).some(function(one) { return /⚠/.test(one.textContent); }); more.type = 'button'; more.className = 'nv-day-more';
    function show(on) { box.toggleAttribute('data-nv-runs', on); more.dataset.word = on ? '수집 기록 접기' : '수집 기록 하나씩 보기'; more.setAttribute('aria-expanded', String(on)); more.setAttribute('aria-label', more.dataset.word); }
    more.addEventListener('click', function() { var on = !box.hasAttribute('data-nv-runs'); if (on) opened.add('runs'); else opened.delete('runs'); show(on); }); runs.before(more); more.hidden = !runs.querySelector('tbody tr'); show(warned || opened.has('runs'));
  }
  function collections() {
    var panel = byId('operationsCollectionsPanel'); if (panel) kept(panel);
    var bar = panel && panel.querySelector('.collection-overview > .collection-toolbar'); if (!bar) return;
    word(bar.querySelector('button'), '수집기 설치');
    var cards = panel.querySelectorAll('.collection-overview > .edge-automation-card:not(.collection-address-holds)'); run(cards[cards.length - 1], bar);
    panel.querySelectorAll('.collection-toolbar').forEach(function(one) {
      var name = one.querySelector('strong'), more = one.querySelector('span'), numbers = /^전체 ([\d,]+)건 · 처리대기 ([\d,]+)건 · 오류 ([\d,]+)건 · 검증대기 ([\d,]+)건$/.exec(more.textContent);
      if (name.textContent === '날짜·구별 수집 요약') { word(name, '날짜별로 보기'); word(more, ''); }
      if (name.textContent === '수집원본 최신상태') { word(name, '지금까지 모은 광고'); if (numbers) word(more, '모두 ' + numbers[1] + '건 · 처리 기다리는 것 ' + numbers[2] + '건 · 오류 ' + numbers[3] + '건 · 골라야 할 것 ' + numbers[4] + '건'); }
    });
    panel.querySelectorAll('.collection-result-grid small, .collection-table th').forEach(function(one) { var name = one.tagName === 'TH' && HEADS[one.textContent] || CELLS[one.textContent]; if (name) word(one, name); });
    var holds = panel.querySelector('.collection-address-holds'), more = holds && holds.querySelector(':scope > button'); if (holds) word(holds.querySelector('h3'), '주소를 못 찾은 당근 광고'); if (more) word(more, '목록 보기');
    panel.querySelectorAll('.collection-result-grid b, .collection-table td, .collection-source-card header span').forEach(function(one) { if (RESULTS[one.textContent]) word(one, RESULTS[one.textContent]); });
    panel.querySelectorAll('.collection-source-card > p').forEach(function(one) {
      var lines = [].reduce.call(one.childNodes, function(all, node) { if (node.nodeName === 'BR') all.push(''); else all[all.length - 1] += node.textContent; return all; }, ['']);
      // That everything was looked at stands beside the name already; that it was not is told first of all.
      var part = lines.some(function(line) { return /^완전수집 N/.test(line); }); if (part) one.dataset.late = '끝까지 보지 못했습니다'; else delete one.dataset.late;
      word(one, lines.filter(function(line) { return !/^완전수집 [YN]/.test(line); }).map(function(line) { line = line.replace(/^최근 범위 1회 결과 · /, ''); var at = clock(line); return at ? line.replace(/^\d{4}\.\d+\.\d+\.? \d+:\d+/, at.said) : guidance(line); }).join('\n'));
    });
    panel.querySelectorAll('.collection-source-card').forEach(function(one) { brief(one); });
    var day = panel.querySelector('.collection-day-summary'); if (day) daily(day); if (global.JSOfficeV1) global.JSOfficeV1.sources(panel);
  }

  // ---- Listings kept off the map until somebody looked, and old records cleared away ----
  var STATES = {open: '확인할 것', resolved: '다시 보이게 한 것', dismissed: '확인에서 뺀 것', all: '전체'};
  var REASONS = {'원본 연결 없는 월세 0원 매물': '광고와 연결이 끊긴 월세 0원 매물입니다', '매매 원본이 임대로 분류됨': '매매 광고인데 임대로 들어왔습니다', '당근 원본과 임대조건 불일치': '당근 광고와 보증금·월세가 다릅니다',
    '당근 월세 0원 거래근거 부족': '당근 광고에서 월세가 0원으로 들어왔습니다', '당근 정확한 지번 미제공 · 주소 확인 보류': '당근 광고에 정확한 지번이 없습니다', '주소 검색 불가 · 원본 주소 확인 보류': '광고에 적힌 주소를 찾지 못했습니다', '공실박스 원본과 임대조건 불일치': '공실박스 광고와 보증금·월세가 다릅니다',
    '공실박스 매매 원본이 임대로 분류됨': '공실박스 매매 광고인데 임대로 들어왔습니다', '원본에서 확인된 정상 전세': '광고에서 전세로 확인된 매물입니다', '공실박스 월세 0원 거래근거 부족': '공실박스 광고에서 월세가 0원으로 들어왔습니다', '월세 0원 거래유형 확인 필요': '월세가 0원입니다. 전세인지 확인해야 합니다', '추가 검수 필요': '한 번 더 확인해야 합니다'};
  var NOTES = {'정확한 원본 주소 확인과 좌표 보정을 먼저 완료해야 합니다. 주소 확인 전에는 공개 보류를 해제하지 않습니다.': '정확한 주소를 먼저 찾아야 합니다. 그 전에는 지도에 다시 보이지 않습니다.', '거래유형·원본 근거 확인이 필요합니다. 이 화면에서 일괄 해제하거나 가격을 추정하지 않습니다.': '매매인지 임대인지 광고를 먼저 확인해야 합니다. 여기서는 바로 풀 수 없습니다.'};
  // The three lists: kept off the map, still on it, and looked at. What stands
  // on the page is told by the answer itself, not by the button pressed last.
  var holds = null, picked = '', refocus = false;
  function sorted(box) {
    var cards = box.querySelectorAll('.operations-quality-item'), rows = holds && holds.rows || [], sum = holds && holds.summary; if (!sum || rows.length !== cards.length) return '';
    var off = Number(sum.openBlocking) || 0, shown = Number(sum.openNonBlocking) || 0, again = Number(sum.resolved) || 0, dropped = Number(sum.dismissed) || 0;
    var now = holds.state !== 'open' ? 'done' : picked === 'off' || picked === 'shown' ? picked : off || !shown ? 'off' : 'shown', bar = box.querySelector('.nv-holds');
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'nv-holds'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '확인할 매물 나누어 보기');
      [['off', '지도에서 뺀 매물', off], ['shown', '지도에 보이는 매물', shown], ['done', '확인을 마친 것', again + dropped]].forEach(function(one) {
        var button = document.createElement('button'); button.type = 'button'; button.dataset.list = one[0]; button.dataset.word = one[1] + ' ' + plain(one[2]); button.setAttribute('aria-label', one[1] + ' ' + plain(one[2]) + '건');
        button.addEventListener('click', function() {
          var state = one[0] !== 'done' ? 'open' : again && dropped ? 'all' : dropped ? 'dismissed' : 'resolved'; picked = one[0];
          if (holds.state === state) { collections(); return; }
          refocus = true; button.setAttribute('aria-busy', 'true'); global.changeOperationsQualityState(state);
        });
        bar.append(button);
      });
      var none = document.createElement('p'); none.className = 'nv-holds-none'; box.querySelector('.collection-toolbar').after(bar, none);
    }
    var left = 0;
    cards.forEach(function(card, at) { var row = rows[at], out = now === 'done' ? row.state === 'open' : row.blocksPublication !== (now === 'off'); card.toggleAttribute('data-nv-out', out); if (!out) left++; });
    bar.querySelectorAll('button').forEach(function(one) { var on = one.dataset.list === now; one.setAttribute('aria-pressed', String(on)); if (on && refocus) { refocus = false; one.focus({preventScroll: true}); } });
    word(box.querySelector('.nv-holds-none'), rows.length && !left ? Number(holds.total) > rows.length ? '이 쪽에는 없습니다. 아래 버튼으로 다음 쪽을 봐 주세요' : '지금은 없습니다' : '');
    box.setAttribute('data-nv-sorted', ''); return now;
  }
  function kept(panel) {
    var box = panel.querySelector('.operations-quality-box');
    if (box) {
      var list = sorted(box);
      word(box.querySelector('strong'), list ? '한 번 확인할 매물' : '확인할 때까지 지도에서 뺀 매물'); word(box.querySelector('.collection-toolbar span'), list ? '값이 이상해서 광고를 다시 봐야 하는 매물입니다' : '값이 이상해서 확인할 때까지 안 보이게 해 둔 매물입니다');
      box.querySelectorAll('select option').forEach(function(one) { if (STATES[one.value] && one.label !== STATES[one.value]) one.label = STATES[one.value]; });
      box.querySelectorAll(':scope > p:not(.nv-holds-none)').forEach(function(line) {
        var sum = /^공개 차단 ([\d,]+)건 · 비차단 참고 ([\d,]+)건 · 검수 완료 ([\d,]+)건$/.exec(line.textContent);
        if (sum && list) word(line, '');
        else if (sum) word(line, '확인할 것 ' + sum[1] + '건 · 확인을 마친 것 ' + sum[3] + '건' + (sum[2] === '0' ? '' : ' · 참고만 할 것 ' + sum[2] + '건'));
        else if (line.textContent === '해당 상태의 검수 자료가 없습니다.') word(line, '지금은 없습니다');
        // The buttons to the next page stay.
        else if (/^\d+번 이후/.test(line.textContent)) { if (line.querySelector('button')) line.setAttribute('data-nv-pages', ''); else word(line, ''); }
      });
      box.querySelectorAll('.operations-quality-item').forEach(function(card, at) {
        var name = card.querySelector('b'), lines = card.querySelectorAll(':scope > p'), place = lines[0], why = lines[1], button = card.querySelector(':scope > button');
        var said = why && /^(.*) · (공개 보류|공개 차단 없음) · (매매|보증금 (\S+) \/ 월세 (\S+)만원)$/.exec(why.textContent); if (!said) return;
        var price = said[3] === '매매' ? '매매' : ['보증금 ', '월세 '].map(function(kind, at) { var value = said[at + 4]; return kind + (given(value) ? money(value) : '모름'); }).join(' / ');
        if (place.textContent) { word(name, place.textContent); word(place, name.textContent + ' · ' + price); } else word(place, price);
        var done = list && holds.rows[at].state !== 'open';
        word(why, (REASONS[said[1]] || said[1]) + (done ? holds.rows[at].state === 'dismissed' ? ' · 확인에서 뺐습니다' : ' · 확인을 마쳤습니다' : list || said[2] === '공개 보류' ? '' : ' (지금은 지도에서 빼 두지 않았습니다)')); why.toggleAttribute('data-nv-why', !done);
        // What is still to be checked is not told of one that was.
        if (button) word(button, '광고 보고 확인하기'); else if (lines[2]) word(lines[2], done ? '' : NOTES[lines[2].textContent] || null);
      });
    }
    box = panel.querySelector('.operations-retention-box'); if (!box || box.querySelector('.nv-kept')) return;
    var all = [].map.call(box.querySelectorAll(':scope > p'), function(one) { return one.textContent; }), title = box.querySelector('strong');
    var next = clock((/다음 실행 ([\d.: ]+)/.exec(all[1]) || [])[1] || ''), last = clock((/마지막 기록 ([\d.: ]+)/.exec(all[1]) || [])[1] || ''), done = all.find(function(one) { return /^정리 완료: /.test(one); });
    // Only what the lines below prove is called well.
    var well = / · 백업 검증 후 정리$/.test(all[0]) && done && !/검증 확인 필요/.test(done) && all.indexOf(done) === all.length - 2 && last && Date.now() - last.at < 3 * 86400000;
    var line = document.createElement('p'), more = document.createElement('button'); line.className = 'nv-kept'; more.className = 'nv-kept-more'; more.type = 'button';
    function fold(on) { box.toggleAttribute('data-nv-folded', on); word(more, on ? '자세히' : '접기'); more.setAttribute('aria-label', '수집 기록 정리 ' + (on ? '자세히 보기' : '접기')); more.setAttribute('aria-expanded', String(!on)); }
    word(title, '오래된 수집 기록 정리');
    word(line, / · 점검 실행 중$/.test(all[1]) ? '지금 정리하고 있습니다' : well ? '잘 돌고 있습니다' + (next && next.at > Date.now() ? ' · 다음 정리 ' + next.said.replace(/ (새벽|오전|오후|저녁).*$/, '') : '') : '확인이 필요합니다. 아래 내용을 봐 주세요');
    title.after(line, more); fold(!!well); more.addEventListener('click', function() { fold(!box.hasAttribute('data-nv-folded')); });
  }

  // ---- Looking at the advertisement of one of them, step by step ----
  var asked = null;
  function review() {
    var open = global.openOperationsQualityReview; if (typeof open !== 'function') return false;
    global.openOperationsQualityReview = function(index) { asked = holds && holds.rows && holds.rows[index]; return open.apply(this, arguments); };
    return true;
  }
  function asking(dialog) {
    var form = dialog.querySelector('form'), row = asked, choice = form.elements.sourceUrl, box = document.createElement('div'), step = document.createElement('div'), see = document.createElement('button'); if (!row) return;
    function price(value) { return given(value) ? money(value) : '미확인'; }
    word(form.querySelector('h3'), '광고 보고 확인하기'); box.className = 'nv-hold-now'; box.dataset.place = [row.address, row.room].filter(Boolean).join(' '); box.dataset.price = '지금 적힌 값: 보증금 ' + price(row.deposit) + ' / 월세 ' + price(row.monthlyRent); form.querySelector('h3').after(box);
    var ads = [].slice.call(choice.options, 1), seen = {}; ads.forEach(function(one) { var name = one.textContent.split(' ')[0]; seen[name] = (seen[name] || 0) + 1; one.label = name + ' 광고' + (seen[name] > 1 ? ' ' + seen[name] : ''); });
    choice.options[0].label = ads.length ? '어느 광고를 볼까요?' : '열 수 있는 광고가 없습니다'; if (ads.length === 1) choice.selectedIndex = 1;
    word(box.nextElementSibling, ads.length ? '여기서는 금액이 바뀌지 않습니다. 광고와 다르면 매물을 먼저 고쳐 주세요.' : '연결된 광고가 모두 내려가서 여기서는 확인을 마칠 수 없습니다.');
    function name(field, text) { word(field.closest('label'), text); field.closest('p').setAttribute('data-nv-field', field.name); }
    name(choice, '1. 광고를 열어 보세요'); name(form.elements.deposit, '보증금'); name(form.elements.monthlyRent, '월세'); name(form.elements.note, '3. 확인한 내용 (12자 이상)'); name(form.elements.confirmed, '임대 광고이고 주소·호실·금액이 지금 매물과 같습니다');
    step.className = 'nv-hold-step'; step.dataset.word = '2. 광고에 적힌 금액'; form.elements.deposit.closest('p').before(step);
    form.elements.note.placeholder = '예) 광고를 열어 보니 월세 ' + (given(row.monthlyRent) ? price(row.monthlyRent) : '○○만원') + '이 맞습니다';
    see.type = 'button'; see.className = 'nv-hold-open'; see.dataset.word = '광고 열기'; see.setAttribute('aria-label', '고른 광고 새 창으로 열기'); see.disabled = !ads.length; choice.closest('p').append(see);
    see.addEventListener('click', function() { if (choice.reportValidity()) global.open(choice.value, '_blank', 'noopener,noreferrer'); });
    word(form.querySelector('button[type=submit]'), row.blocksPublication ? '지도에 다시 보이기' : '확인 마치기');
    if (global.JSOfficeV1) global.JSOfficeV1.steps(form);
  }

  // ---- Listings whose advertisement went away ----
  function gone() {
    var box = byId('operationsTransactionCandidatesV1'); if (!box) return;
    var head = box.querySelector('header strong'), under = box.querySelector('header span'), told = under.textContent, all = /총 ([\d,]+)개 통합매물/.exec(told), part = / 중 최근 ([\d,]+)개 통합매물 불러옴/.exec(told);
    word(head, '거래된 것 같은 매물' + (all ? ' ' + all[1] : ''));
    word(under, all ? '광고가 내려간 매물입니다. 전화로 확인한 뒤 계약완료로 바꿔 주세요' + (/^현재 지도/.test(told) ? '\n지금 지도와 검색 조건에 맞는 것만 셌습니다' : '') + (part ? '\n최근 ' + part[1] + '개를 보여 드립니다' : '') : null);
    box.querySelectorAll(':scope > p').forEach(function(line) { if (!line.matches('.operations-transaction-empty-v1')) word(line, ''); else if (/거래확인 후보가 없습니다/.test(line.textContent)) word(line, '지금은 없습니다'); });
    function price(text) {
      var lease = /^보 (\S+) \/ 월 (\S+)$/.exec(text), sale = /^매매 (\S+?)(?:만원)?$/.exec(text); function one(value) { return given(value) ? money(value) : value; }
      return lease ? '보증금 ' + one(lease[1]) + ' / 월세 ' + one(lease[2]) : sale ? '매매 ' + one(sale[1]) : text;
    }
    box.querySelectorAll('article').forEach(function(card) {
      var line = card.querySelector('.operations-transaction-summary-text-v2 small'), said = /^(.+?) · 평 (\S+) · (.*) · 후보 광고 ([\d,]+)개 · 활성 광고 ([\d,]+)개$/.exec(line.textContent), button = card.querySelector('.operations-transaction-summary-v2 > button');
      if (said) {
        line.dataset.price = price(said[1]);
        word(line, (given(said[2]) ? said[2] + '평' : '면적 미확인') + ' · ' + (said[4] === '1' && said[5] === '0' && !/ · /.test(said[3]) ? said[3] + ' 광고 내려감' : said[3] + ' · 내려간 광고 ' + said[4] + '개' + (said[5] === '0' ? '' : ', 아직 있는 광고 ' + said[5] + '개')));
      }
      word(button, button.textContent === '매물 확인' ? '매물 보기' : null);
      word(card.querySelector('.operations-transaction-photo-v2 em'), '광고에 있던 사진');
      card.querySelectorAll('.operations-transaction-info-v2 > p').forEach(function(one) { if (/^후보 광고가 있는 통합매물입니다/.test(one.textContent)) word(one, '같은 매물의 다른 광고는 아직 있을 수 있습니다. 전화로 확인해 주세요'); });
      // One price is enough where the advertisements below tell theirs.
      card.querySelectorAll('.operations-transaction-info-v2 > .operations-transaction-terms-v2').forEach(function(terms) { terms.toggleAttribute('data-nv-twice', !!card.querySelector('.operations-transaction-original-v3')); });
      card.querySelectorAll('.operations-transaction-terms-v2').forEach(function(terms) {
        word(terms.querySelector('b'), price(terms.querySelector('b').textContent));
        terms.querySelectorAll('span').forEach(function(one) { var part = /^(관리비|권리금|평) (\S+)$/.exec(one.textContent); if (part) word(one, part[1] === '평' ? given(part[2]) ? part[2] + '평' : '면적 미확인' : part[1] + ' ' + (given(part[2]) ? money(part[2]) : part[2])); });
      });
      word(card.querySelector('.operations-transaction-originals-v3 h4'), (/후보 광고 ([\d,]+)개/.exec((card.querySelector('.operations-transaction-originals-v3 h4') || {}).textContent) || []).slice(1).map(function(count) { return '내려간 광고 ' + count + '개'; })[0]);
      card.querySelectorAll('.operations-transaction-original-v3').forEach(function(one) {
        var lines = one.querySelectorAll('p'), last = lines[lines.length - 1];
        word(last, /^기존 화면 유지 기록/.test(last.textContent) ? '전부터 내려간 것으로 적혀 있던 광고입니다. 계약됐는지는 확인해야 합니다' : /^동일 범위 전체수집/.test(last.textContent) ? '다시 살펴봤을 때 없었던 광고입니다. 계약됐는지는 확인해야 합니다' : null);
        word(one.querySelector('button'), '광고 열기');
      });
    });
  }

  // ---- What happened to one listing ----
  var DEEDS = {updateProperty: '매물을 고쳤습니다', updatePropertyMemo: '메모를 고쳤습니다', toggleDone: '계약 상태를 바꿨습니다', deleteProperty: '매물을 지웠습니다', restoreListingHistory: '이전 값으로 되돌렸습니다', quickAdd: '직접 등록했습니다', collectorCreated: '처음 들어온 날', sourceMerged: '광고가 하나 더 붙었습니다', sourceUpdated: '광고 내용이 바뀌었습니다',
    sourceAddressReclassification: '주소가 다른 광고를 떼어냈습니다', consolidateExistingMasters: '같은 매물을 하나로 합쳤습니다', consolidateSelectedMasters: '같은 매물을 하나로 합쳤습니다', separateOriginalListing: '광고를 다른 매물로 나눴습니다', preserveConfirmedVisitOnMove: '출입 메모를 옮겨 적었습니다', emptyMasterRemovedAfterMove: '남은 광고가 없어 정리했습니다', resolveOperationsQualityHold: '광고를 보고 확인을 마쳤습니다'};
  var LABELS = {'신규 등록': '처음 들어온 날', '원본 갱신': DEEDS.sourceUpdated, '원본 통합': DEEDS.sourceMerged, '매물정보 수정': DEEDS.updateProperty, '메모 수정': DEEDS.updatePropertyMemo, '계약상태 변경': DEEDS.toggleDone, '매물 삭제': DEEDS.deleteProperty, '이전 값 복구': DEEDS.restoreListingHistory, '검수 후 통합': DEEDS.consolidateExistingMasters, '공개 보류 검수': DEEDS.resolveOperationsQualityHold};
  var PLACES = {naver: '네이버 광고', daangn: '당근 광고', gongsil: '공실박스 광고', '네이버': '네이버 광고', '당근': '당근 광고', '공실박스': '공실박스 광고', collector: '자동수집'}, KINDS = {lease: '임대', sale: '매매', active: '계약가능', deleted: '삭제됨', completed: '계약완료', '미확인': '없음'};
  function timeline(modal) {
    var title = modal.querySelector('h3'), small = modal.querySelector('header small'), id = title.textContent.replace(/ 변경 타임라인$/, ''), list = typeof allItems !== 'undefined' && Array.isArray(allItems) ? allItems : [], item = list.find(function(one) { return one && one.propertyId === id; }), place = item && item.address, more = '';
    // The live page keeps only the listings it shows.
    if (!item && global.JSQueryListingsV152 && global.JSQueryListingsV152.active()) { item = global.JSQueryListingsV152.lookup('property:' + id); place = item && item.address; }
    if (item) more = [item.name, global.formatListingRoomForCardV653 ? global.formatListingRoomForCardV653(item.room, item.floor) : item.room].filter(Boolean).join(' · ');
    // Not among the listings here: the card it was opened from knows its address.
    else document.querySelectorAll('#operationsReviewsPanel .review-candidate').forEach(function(card) { var button = card.querySelector('.review-candidate-actions button:last-child'), line = card.querySelector('p'); if (button && line && (button.getAttribute('onclick') || '').indexOf("'" + id + "'") > 0) place = line.textContent.split(' · ')[0].trim(); });
    word(title, place ? place + ' 바뀐 기록' : '바뀐 기록'); word(small, more);
    var mails = false;
    modal.querySelectorAll('.property-timeline-item').forEach(function(card) {
      var deed = card.querySelector('b'), reason = card.querySelector(':scope > span'), foot = card.querySelector(':scope > small'), cut = foot.textContent.indexOf(' · '), at = /^\d+\.(\d+)\.(\d+) (.+)$/.exec(foot.textContent.slice(0, cut)), who = foot.textContent.slice(cut + 3), name = DEEDS[deed.textContent] || LABELS[deed.textContent];
      if (/@/.test(who)) { mails = true; who = names && names.get(who.toLowerCase()) || who.split('@')[0]; } else who = PLACES[who] || (who === 'D1' ? '' : who);
      word(deed, name || (/^[\w-]+$/.test(deed.textContent) ? '바뀐 기록' : null)); if (reason.textContent === '자동 기록') word(reason, '');
      if (at) word(foot, Number(at[1]) + '월 ' + Number(at[2]) + '일 ' + at[3].replace(/^24:/, '00:') + (who ? ' · ' + who : ''));
      card.querySelectorAll(':scope > div').forEach(function(line) {
        var label = line.querySelector('b'), kind = label.textContent, sides = line.textContent.slice(kind.length + 1).split(' → '); if (sides.length !== 2) return;
        function side(text) { return KINDS[text] || (kind === '매매가격' && given(text) ? money(text) : said(kind, text)) || text; }
        word(label, kind.replace(/\(.*\)$/, '')); line.dataset.before = side(sides[0]); line.dataset.after = side(sides[1]);
      });
    });
    if (mails) learn(); if (global.JSOfficeV1) global.JSOfficeV1.timeline(modal);
  }

  // ---- The frame of the center: its title is the page that is open ----
  var SHORT = {Dashboard: '현황', Collections: '수집', Reviews: '검증', History: '이력', Users: '사용자'};
  function frame() {
    var title = byId('operationsCenterTitle'), menu = document.querySelector('.operations-center-tabs'), said = byId('operationsCenterMessage'); if (!title || !menu || !said) return false;
    var buttons = menu.querySelectorAll('button'); buttons.forEach(function(one) { var name = SHORT[one.id.replace('operationsTab', '')]; if (name) one.dataset.word = name; });
    function named() { var on = menu.querySelector('button.active'); word(title, on ? on.textContent.trim() : null); }
    new MutationObserver(named).observe(menu, {subtree: true, attributes: true, attributeFilter: ['class']}); new MutationObserver(quiet).observe(said, {childList: true, characterData: true, subtree: true}); named(); quiet(); return true;
  }

  // ---- Going back to what it was ----
  function restoring(dialog) {
    var title = dialog.querySelector('h3'), again = /^계약완료 해제 · /.test(title.textContent), lead = dialog.querySelector('p'), note = dialog.querySelector('[data-result]'), changed = false;
    word(title, again ? '계약완료를 해제할까요?' : '이전으로 되돌릴까요?'); if (!again) word(dialog.querySelector('[data-apply]'), '되돌리기');
    if (!again) word(lead, title.textContent.replace(/^복구 항목 선택 · /, '') + ' · 지금 값도 기록에 남습니다');
    dialog.querySelectorAll('tbody tr').forEach(function(row) {
      var head = row.querySelector('th'), name = head.firstChild ? head.firstChild.textContent : '', small = head.querySelector('small'), long = false;
      head.dataset.name = name.replace(/\((만원|㎡|%)\)$/, ''); if (small && /^이후/.test(small.textContent)) { changed = true; word(small, '그 뒤에 또 바뀜'); }
      row.querySelectorAll('pre').forEach(function(one) {
        var value = said(name, one.textContent), people = null;
        if (/^\[/.test(one.textContent)) try { people = JSON.parse(one.textContent); } catch (_) { /* told as it is */ }
        if (Array.isArray(people)) value = people.map(function(each) { return [each && each.role, each && each.phone].filter(Boolean).join(' '); }).filter(Boolean).join('\n') || '없음';
        word(one, value); if ((value || one.textContent).length > 40) long = true; one.toggleAttribute('data-nv-none', one.textContent === '없음');
      });
      row.toggleAttribute('data-nv-long', long);
    });
    function tell() { word(note, note.textContent === '이후 다시 변경된 항목은 자동 선택하지 않습니다.' ? changed ? '그 뒤에 또 바뀐 칸은 직접 골라야 되돌립니다' : '' : null); }
    new MutationObserver(tell).observe(note, {childList: true, characterData: true, subtree: true}); tell();
  }
  new MutationObserver(function(seen) { seen.forEach(function(one) { one.addedNodes.forEach(function(node) { if (node.id === 'listingHistoryRestoreDialogV1') restoring(node); else if (node.id === 'operationsQualityDialog') asking(node); else if (node.id === 'propertyTimelineModal') { new MutationObserver(function() { timeline(node); }).observe(node, {childList: true, subtree: true}); timeline(node); } else if (node.nodeType === 1 && node.matches('dialog.bc-dialog')) promising(node); }); }); }).observe(document.body, {childList: true});

  // ---- A new listing: fields under headings, with their units ----
  function adding() {
    var grid = document.querySelector('#quickAddModal .quick-add-grid'), raw = byId('qaRaw'), first = document.querySelector('#quickAddModal .parse-btn'); if (!grid || !raw || !first) return false;
    function box(id) { return byId(id).closest('#quickAddModal .quick-add-box > .quick-add-grid > div'); }
    function head(before, text) { var one = document.createElement('div'); one.className = 'nv-group'; one.dataset.word = text; before.before(one); }
    // Where it is, what it costs, whom to call; the rest waits under one line.
    var owner = byId('qaLandlordPhone').parentElement, others = box('qaTenantPhone'), memo = box('qaMemo'), more = document.createElement('button');
    box('qaRaw').after(box('qaAddress'), box('qaRoom'), box('qaArea'), byId('qaSaleFieldsV1'), box('qaDeposit'), box('qaRent'), box('qaFee'), box('qaPremium'), owner, memo, more, box('qaName'), box('qaType'), box('qaSource'), box('qaState'), others);
    head(box('qaAddress'), '자리'); head(byId('qaSaleFieldsV1'), '값'); head(owner, '연락처와 메모');
    [box('qaAddress'), owner, memo].forEach(function(one) { one.classList.add('nv-wide'); });
    [box('qaName'), box('qaType'), box('qaSource'), box('qaState'), others].forEach(function(one) { one.classList.add('nv-later'); });
    more.type = 'button'; more.className = 'nv-add-more'; more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-label', '건물이름, 구분, 출처, 상태도 넣기'); more.dataset.word = '건물이름, 구분, 출처, 상태도 넣기';
    more.addEventListener('click', function() { var open = grid.toggleAttribute('data-nv-more'); more.setAttribute('aria-expanded', String(open)); if (open) more.scrollIntoView({block: 'nearest'}); });
    // The kind of deal is pressed; the app keeps reading its own field.
    var kind = byId('qaTradeMode'), kinds = document.createElement('div'); kinds.className = 'nv-add-kinds'; kinds.setAttribute('role', 'group'); kinds.setAttribute('aria-label', '거래 종류'); kind.tabIndex = -1;
    Array.from(kind.options).forEach(function(option) { var one = document.createElement('button'); one.type = 'button'; one.dataset.word = option.textContent; one.dataset.kind = option.value; one.setAttribute('aria-label', option.textContent);
      one.addEventListener('click', function() { kind.value = option.value; kind.dispatchEvent(new Event('change', {bubbles: true})); }); kinds.append(one); });
    kind.after(kinds);
    function pressed() { kinds.childNodes.forEach(function(one) { one.setAttribute('aria-pressed', String(one.dataset.kind === kind.value)); }); }
    new MutationObserver(pressed).observe(grid, {subtree: true, attributes: true, attributeFilter: ['style', 'hidden']}); kind.addEventListener('change', pressed); pressed();
    [['qaDeposit', '만원'], ['qaRent', '만원'], ['qaFee', '만원'], ['qaPremium', '만원'], ['qaArea', '평']].forEach(function(one) { var field = byId(one[0]).parentElement; field.dataset.unit = one[1]; field.querySelector('label').dataset.unit = one[1]; });
    selling();
    box('qaRaw').classList.add('nv-raw'); raw.placeholder = '광고 글을 붙여넣고 글로 채우기를 누르면 아래 칸이 채워집니다'; word(box('qaRoom').querySelector('label'), '층 · 호실'); word(box('qaArea').querySelector('label'), '면적'); word(owner.querySelector('label'), '임대인 전화'); word(byId('qaTenantPhone').parentElement.querySelector('label'), '세입자 전화'); byId('qaMemo').placeholder = '예: 열쇠는 옆 가게';
    byId('qaState').options[0].label = '계약가능';
    var read = document.createElement('button'); read.type = 'button'; read.className = 'nv-add-read'; read.setAttribute('aria-label', '글로 채우기'); read.addEventListener('click', function() { if (global.JSTouchV1) global.JSTouchV1.fill(grid, read, function() { first.click(); }); else first.click(); }); raw.after(read);
    return true;
  }

  // The fields of a sale: short names, the unit at the end of the field itself.
  function selling() {
    var box = byId('qaSaleFieldsV1'), land = byId('qaTotalDeposit').parentElement, note = box.querySelector(':scope > p');
    [['qaSalePrice', '매매가 · 꼭 적기', '만원', '예: 100000'], ['qaLandAreaM2', '대지면적', '㎡', ''], ['qaGrossAreaM2', '연면적', '㎡', ''], ['qaTotalDeposit', '보증금 합계', '만원', ''], ['qaMonthlyIncome', '한 달 월세 합계', '만원', '']].forEach(function(one) {
      var input = byId(one[0]), field = input.parentElement; field.dataset.unit = one[2]; word(field.querySelector('label'), one[1]); input.placeholder = one[3];
    });
    word(byId('qaSaleCategory').parentElement.querySelector('label'), '건물 종류');
    function tell() { var plot = land.style.display === 'none'; word(byId('qaLandAreaM2').parentElement.querySelector('label'), plot ? '토지면적' : '대지면적'); word(note, plot ? '모르는 칸은 비워 두세요.' : '모르는 칸은 비워 두세요. 세를 놓지 않은 건물이면 보증금과 월세에 0을 적습니다.'); }
    new MutationObserver(tell).observe(land, {attributes: true, attributeFilter: ['style']}); tell();
  }

  // ---- What the calculation of a new building will tell ----
  function promising(dialog) {
    var result = dialog.querySelector('.bc-result'); if (!result) return;
    function tell() { result.querySelectorAll('.bc-empty').forEach(function(one) { one.toggleAttribute('data-nv-first', /^토지면적을 입력해 주세요/.test(one.textContent)); }); }
    new MutationObserver(tell).observe(result, {childList: true}); tell();
  }

  function start() {
    var body = document.querySelector('.operations-center-dialog'); if (!body || !byId('operationsReviewsPanel')) return false;
    // Each panel is written anew as a whole; attributes set here are not watched.
    new MutationObserver(function(seen) {
      var touched = new Set(seen.map(function(one) { var panel = one.target.closest && one.target.closest('.operations-panel'); return panel && panel.id; }));
      if (touched.has('operationsHistoryPanel')) { if (byId('operationsHistoryPanel').querySelector('article')) learn(); history(); }
      if (touched.has('operationsReviewsPanel')) reviews();
      if (touched.has('operationsCollectionsPanel')) collections();
      if (touched.has('operationsDashboardPanel')) gone();
      if (seen.some(function(one) { return one.target.id === 'operationsUsersPanel'; })) users();
    }).observe(body, {childList: true, subtree: true});
    history(); reviews(); users(); collections(); return true;
  }
  [keepRecords, review, start, frame, adding].forEach(function(one) { (function again(tried) { if (!one() && tried < 150) global.setTimeout(function() { again(tried + 1); }, 100); })(0); });

  global.JSManageV1 = {differing: differing};
})(window);
