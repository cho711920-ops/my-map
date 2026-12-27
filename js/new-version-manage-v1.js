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
      asked.then(function() { if (action === 'collectionStatus') { over = true; quiet(); } }, function(error) {
        var told = String(error && error.message || '');
        // Another page that failed with the same words is told as well.
        if (action === 'collectionStatus') { failed = told; over = false; } else if (told === failed) failed = '';
        quiet();
      });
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
      word(one, lines.map(function(line) { return line.replace(/^최근 범위 1회 결과 · /, '').replace(/^완전수집 ([YN]).*$/, function(_, all) { return all === 'Y' ? '끝까지 살펴봤습니다' : '끝까지 보지 못했습니다'; }); }).join('\n'));
    });
  }

  // ---- Listings kept off the map until somebody looked, and old records cleared away ----
  var STATES = {open: '확인할 것', resolved: '다시 보이게 한 것', dismissed: '확인에서 뺀 것', all: '전체'};
  var REASONS = {'원본 연결 없는 월세 0원 매물': '광고와 연결이 끊긴 월세 0원 매물입니다', '매매 원본이 임대로 분류됨': '매매 광고인데 임대로 들어왔습니다', '당근 원본과 임대조건 불일치': '당근 광고와 보증금·월세가 다릅니다',
    '당근 월세 0원 거래근거 부족': '당근 광고에서 월세가 0원으로 들어왔습니다', '당근 정확한 지번 미제공 · 주소 확인 보류': '당근 광고에 정확한 지번이 없습니다', '주소 검색 불가 · 원본 주소 확인 보류': '광고에 적힌 주소를 찾지 못했습니다', '공실박스 원본과 임대조건 불일치': '공실박스 광고와 보증금·월세가 다릅니다',
    '공실박스 매매 원본이 임대로 분류됨': '공실박스 매매 광고인데 임대로 들어왔습니다', '원본에서 확인된 정상 전세': '광고에서 전세로 확인된 매물입니다', '공실박스 월세 0원 거래근거 부족': '공실박스 광고에서 월세가 0원으로 들어왔습니다', '월세 0원 거래유형 확인 필요': '월세가 0원입니다. 전세인지 확인해야 합니다', '추가 검수 필요': '한 번 더 확인해야 합니다'};
  var NOTES = {'정확한 원본 주소 확인과 좌표 보정을 먼저 완료해야 합니다. 주소 확인 전에는 공개 보류를 해제하지 않습니다.': '정확한 주소를 먼저 찾아야 합니다. 그 전에는 지도에 다시 보이지 않습니다.', '거래유형·원본 근거 확인이 필요합니다. 이 화면에서 일괄 해제하거나 가격을 추정하지 않습니다.': '매매인지 임대인지 광고를 먼저 확인해야 합니다. 여기서는 바로 풀 수 없습니다.'};
  function kept(panel) {
    var box = panel.querySelector('.operations-quality-box');
    if (box) {
      word(box.querySelector('strong'), '확인할 때까지 지도에서 뺀 매물'); word(box.querySelector('.collection-toolbar span'), '값이 이상해서 확인할 때까지 안 보이게 해 둔 매물입니다');
      box.querySelectorAll('select option').forEach(function(one) { if (STATES[one.value] && one.label !== STATES[one.value]) one.label = STATES[one.value]; });
      box.querySelectorAll(':scope > p').forEach(function(line) {
        var sum = /^공개 차단 ([\d,]+)건 · 비차단 참고 ([\d,]+)건 · 검수 완료 ([\d,]+)건$/.exec(line.textContent);
        if (sum) word(line, '확인할 것 ' + sum[1] + '건 · 확인을 마친 것 ' + sum[3] + '건' + (sum[2] === '0' ? '' : ' · 참고만 할 것 ' + sum[2] + '건'));
        else if (line.textContent === '해당 상태의 검수 자료가 없습니다.') word(line, '지금은 없습니다');
        // The buttons to the next page stay.
        else if (/^\d+번 이후/.test(line.textContent) && !line.querySelector('button')) word(line, '');
      });
      box.querySelectorAll('.operations-quality-item').forEach(function(card) {
        var name = card.querySelector('b'), lines = card.querySelectorAll(':scope > p'), place = lines[0], why = lines[1], button = card.querySelector(':scope > button');
        var said = why && /^(.*) · (공개 보류|공개 차단 없음) · (매매|보증금 (\S+) \/ 월세 (\S+)만원)$/.exec(why.textContent); if (!said) return;
        var price = said[3] === '매매' ? '매매' : ['보증금 ', '월세 '].map(function(kind, at) { var value = said[at + 4]; return kind + (given(value) ? money(value) : '모름'); }).join(' / ');
        if (place.textContent) { word(name, place.textContent); word(place, name.textContent + ' · ' + price); } else word(place, price);
        word(why, (REASONS[said[1]] || said[1]) + (said[2] === '공개 보류' ? '' : ' (지금은 지도에서 빼 두지 않았습니다)')); why.setAttribute('data-nv-why', '');
        if (button) word(button, '광고 보고 확인하기'); else if (lines[2]) word(lines[2], NOTES[lines[2].textContent] || null);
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
  new MutationObserver(function(seen) { seen.forEach(function(one) { one.addedNodes.forEach(function(node) { if (node.id === 'listingHistoryRestoreDialogV1') restoring(node); else if (node.nodeType === 1 && node.matches('dialog.bc-dialog')) promising(node); }); }); }).observe(document.body, {childList: true});

  // ---- A new listing: fields under headings, with their units ----
  function adding() {
    var grid = document.querySelector('#quickAddModal .quick-add-grid'), raw = byId('qaRaw'), first = document.querySelector('#quickAddModal .parse-btn'); if (!grid || !raw || !first) return false;
    function box(id) { return byId(id).closest('#quickAddModal .quick-add-box > .quick-add-grid > div'); }
    function head(before, text) { var one = document.createElement('div'); one.className = 'nv-group'; one.dataset.word = text; before.before(one); }
    box('qaArea').before(box('qaType')); box('qaRaw').after(byId('qaSaleFieldsV1'));
    head(box('qaSource'), '기본'); head(box('qaDeposit'), '금액'); head(box('qaType'), '면적 · 상태'); head(box('qaLandlordPhone'), '연락처 · 메모');
    [['qaDeposit', '만원'], ['qaRent', '만원'], ['qaFee', '만원'], ['qaPremium', '만원'], ['qaArea', '평']].forEach(function(one) { byId(one[0]).parentElement.querySelector('label').dataset.unit = one[1]; });
    word(box('qaRaw').querySelector('label'), '광고 글을 붙여넣고 내용 읽기를 누르면 아래 칸이 채워집니다'); word(box('qaTradeMode').querySelector('label'), '거래');
    byId('qaState').options[0].label = '계약가능';
    var read = document.createElement('button'); read.type = 'button'; read.className = 'nv-add-read'; read.setAttribute('aria-label', '내용 읽기'); read.addEventListener('click', function() { first.click(); }); raw.after(read);
    return true;
  }

  // ---- What the calculation of a new building will tell ----
  function promising(dialog) {
    var result = dialog.querySelector('.bc-result'); if (!result) return;
    function tell() { result.querySelectorAll('.bc-empty').forEach(function(one) { one.toggleAttribute('data-nv-first', /^토지면적을 입력해 주세요/.test(one.textContent)); }); }
    new MutationObserver(tell).observe(result, {childList: true}); tell();
  }

  function start() {    var body = document.querySelector('.operations-center-dialog'); if (!body || !byId('operationsReviewsPanel')) return false;
    // Each panel is written anew as a whole; attributes set here are not watched.
    new MutationObserver(function(seen) {
      var touched = new Set(seen.map(function(one) { var panel = one.target.closest && one.target.closest('.operations-panel'); return panel && panel.id; }));
      if (touched.has('operationsHistoryPanel')) { if (byId('operationsHistoryPanel').querySelector('article')) learn(); history(); }
      if (touched.has('operationsReviewsPanel')) reviews();
      if (touched.has('operationsCollectionsPanel')) collections();
      if (seen.some(function(one) { return one.target.id === 'operationsUsersPanel'; })) users();
    }).observe(body, {childList: true, subtree: true});
    history(); reviews(); users(); collections(); return true;
  }
  [keepRecords, start, frame, adding].forEach(function(one) { (function again(tried) { if (!one() && tried < 150) global.setTimeout(function() { again(tried + 1); }, 100); })(0); });

  global.JSManageV1 = {differing: differing};
})(window);
