/* Easier reading in several places of /new: the facts inside a description, the
 * folders of saved listings, the window for a new listing, the choice of a
 * state, attachments, the start of a visit, the prices an advertisement had,
 * the detail of a sale, its sheet, the official price of a lot,
 * the edit window of a lease and the joining of listings.
 * The words of the app stay in the page as they are, except on the
 * buttons for a new listing; the rest is shown differently by the css. */
(function(global) {
  'use strict';
  if (document.documentElement.dataset.ui !== 'new' || global.JSTidyV1) return;
  function byId(id) { return document.getElementById(id); }

  // ---- Facts of a description ----
  var KNOWN = ['입주 가능일', '입주가능일', '방향기준', '방향', '방수/욕실수', '방수', '욕실수', '건축물 용도', '건축물용도', '주용도', '위반건축물 여부', '위반건축물여부', '사용승인일', '사용검사일', '준공일', '준공년도',
    '대지면적', '토지면적', '건축면적', '연면적', '전용면적', '공급면적', '계약면적', '임대면적', '해당층/총층', '해당층', '총층수', '층수', '총주차대수', '주차대수', '주차', '엘리베이터', '승강기', '보증금', '월세', '관리비', '권리금', '매매가', '융자금',
    '난방방식', '난방', '지목', '용도지역', '도로접면', '구조', '소재지', '화장실', '층고', '세대수', '가구수', '현업종', '추천업종'];
  var LABEL = '(?:' + KNOWN.slice().sort(function(one, two) { return two.length - one.length; }).join('|') + ')';
  function day(text) {
    var found = /^((?:19|20)\d\d)(\d\d)(\d\d)$/.exec(text);
    return found && +found[2] >= 1 && +found[2] <= 12 && +found[3] >= 1 && +found[3] <= 31 ? found[1] + '.' + found[2] + '.' + found[3] : '';
  }
  // [{from, to, kind: head|key|value, word}] and the stretch they take, or null.
  // A line that cannot be divided with certainty stays as it was written.
  function pairs(line) {
    return listed(line) || run(line);
  }
  // "매물 정보 · 대지면적 : 276㎡ · 연면적 : 117㎡"
  function listed(line) {
    var cells = [], at = 0, count = 0, start = /^\s*(?:[-•*■□●○◆◇▪]\s*)?/.exec(line)[0].length;
    at = start;
    var parts = line.slice(start).split(/(\s+[·ㆍ|]\s+)/);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i], from = at; at += part.length;
      if (i % 2 || !part.trim()) continue;
      var pair = /^(\s*)([가-힣A-Za-z][가-힣A-Za-z\d /()]{0,13}?)(\s*[:：]\s*)(\S.*?)\s*$/.exec(part);
      if (!pair) {
        if (i || part.trim().length > 14 || parts.length < 3 || /[.!?]$/.test(part.trim())) return null;
        cells.push({from: from, to: from + part.trimEnd().length, kind: 'head'}); continue;
      }
      if (/[:：]/.test(pair[4].replace(/\d[:：]\d/g, '')) || pair[4].length > 60 || /^\/\//.test(pair[4])) return null;
      if (/\d$/.test(pair[2]) && /^[:：]$/.test(pair[3]) && /^\d/.test(pair[4])) return null; // 10:30
      var key = from + pair[1].length, value = key + pair[2].length + pair[3].length;
      cells.push({from: key, to: key + pair[2].length, kind: 'key'}, {from: value, to: value + pair[4].length, kind: 'value', word: day(pair[4])});
      count += 1;
    }
    if (count < 2 && !(count === 1 && !cells.some(function(one) { return one.kind === 'head'; }) && new RegExp('^' + LABEL + '$').test(line.slice(cells[0].from, cells[0].to)))) return null;
    return {from: 0, to: line.length, cells: cells};
  }
  // "… 입주가능일 :즉시입주 방향기준 :거실 방수 : 2개 …" inside a sentence.
  function run(line) {
    var find = new RegExp('(^|\\s)(' + LABEL + ')\\s*[:：]\\s*', 'g'), found = [], one;
    while ((one = find.exec(line))) { found.push({key: one.index + one[1].length, end: one.index + one[1].length + one[2].length, value: find.lastIndex}); find.lastIndex = Math.max(find.lastIndex - 1, one.index + 1); }
    if (found.length < 3) return null;
    var cells = [], last = 0;
    for (var i = 0; i < found.length; i++) {
      var text = line.slice(found[i].value, i + 1 < found.length ? found[i + 1].key : line.length), said = text.trimEnd();
      if (i + 1 === found.length && said.length > 15) { var date = /^(?:\d{8}|해당없음|즉시입주|협의|협의가능)(?=\s)/.exec(said); if (!date) return null; said = date[0]; }
      if (!said || said.length > 30 || /[:：]/.test(said.replace(/\d[:：]\d/g, ''))) return null;
      last = found[i].value + said.length;
      cells.push({from: found[i].key, to: found[i].end, kind: 'key'}, {from: found[i].value, to: last, kind: 'value', word: day(said)});
    }
    return {from: found[0].key, to: last, cells: cells};
  }

  function textsOf(content) {
    var walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, function(node) { return node.parentElement.closest('details') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }), nodes = [], text = '';
    while (walker.nextNode()) { nodes.push({node: walker.currentNode, start: text.length}); text += walker.currentNode.data; }
    return {nodes: nodes, text: text};
  }
  // The same characters again, each with the marks it stood in.
  function copy(all, from, to, content) {
    var box = document.createDocumentFragment();
    all.nodes.forEach(function(one) {
      var start = Math.max(from, one.start), end = Math.min(to, one.start + one.node.data.length); if (start >= end) return;
      var piece = document.createTextNode(one.node.data.slice(start - one.start, end - one.start));
      for (var up = one.node.parentElement; up && up !== content; up = up.parentElement) if (up.tagName === 'MARK') { var mark = up.cloneNode(false); mark.append(piece); piece = mark; }
      box.append(piece);
    });
    return box;
  }
  function table(content) {
    if (!content || content.querySelector('.nv-table')) return;
    var all = textsOf(content), at = 0, lines = [], headed = false;
    all.text.split('\n').forEach(function(line) {
      var found = pairs(line);
      if (found && !all.nodes.some(function(one) { return one.start < at + found.to && one.start + one.node.data.length > at + found.from && one.node.parentElement.closest('.nv-my-memo, a, button'); })) {
        var head = found.cells[0].kind === 'head';
        // The newline goes along, or an empty line would follow the table.
        lines.push({at: at, found: found, more: headed && !head, end: Math.min(all.text.length, at + found.to + (found.to === line.trimEnd().length || found.to === line.length ? line.length - found.to + 1 : 0))}); headed = head;
      } else headed = false;
      at += line.length + 1;
    });
    lines.reverse().forEach(function(line) {
      var box = document.createElement('span'), from = line.at + line.found.from, last = from;
      box.className = 'nv-table'; if (line.more) box.dataset.more = '';
      function add(name, end, word) { if (end <= last) return; var cell = document.createElement('span'); cell.className = name; if (word) cell.dataset.word = word; cell.append(copy(all, last, end, content)); box.append(cell); last = end; }
      line.found.cells.forEach(function(cell) { add('nv-cut', line.at + cell.from); add('nv-' + cell.kind, line.at + cell.to, cell.word); });
      add('nv-cut', line.end);
      var range = document.createRange(), start = all.nodes.filter(function(one) { return one.start <= from; }).pop(), stop = all.nodes.filter(function(one) { return one.start < line.end; }).pop();
      range.setStart(start.node, from - start.start); range.setEnd(stop.node, line.end - stop.start);
      range.deleteContents(); range.insertNode(box);
      // Out of the mark it was written in: each cell has a mark of its own.
      for (var mark = box.parentElement; mark !== content && mark.tagName === 'MARK'; mark = box.parentElement) { var rest = mark.cloneNode(false); while (box.nextSibling) rest.append(box.nextSibling); mark.after(box, rest); }
      content.querySelectorAll('mark').forEach(function(one) { if (!one.textContent) one.remove(); });
    });
  }
  // Back to plain lines, for the code that looks for the lines someone wrote.
  function plain(content) {
    var boxes = content.querySelectorAll('.nv-table'); if (!boxes.length) return false;
    boxes.forEach(function(box) { Array.from(box.children).forEach(function(cell) { cell.replaceWith.apply(cell, Array.from(cell.childNodes)); }); box.replaceWith.apply(box, Array.from(box.childNodes)); });
    content.normalize(); return true;
  }

  // ---- Folders of saved listings, on a computer ----
  function photoOf(ref) {
    var query = global.JSQueryListingsV152, id = String(ref).replace(/^property:/, '');
    var row = query && query.active() ? query.lookup(ref) : (global.allItems || []).find(function(one) { return String(one.propertyId) === id || String(one.key || '') === String(ref); });
    if (!row) return null;
    var cover = global.JSListingCoverV85, found = [cover && cover.urlFor(row, true), row.thumbnailV8, row.thumbnail];
    (row.unifiedOriginalsV8 || []).forEach(function(one) { if (one) found.push(one.thumbnail, (one.images || [])[0]); });
    return found.find(function(one) { return /^https?:\/\//i.test(String(one || '')); }) || '';
  }
  function photos(box, refs, tried) {
    if (!box.isConnected) return;
    var said = refs.map(photoOf), urls = said.filter(Boolean).slice(0, 2);
    if (urls.join('\n') !== box.dataset.urls) {
      box.dataset.urls = urls.join('\n');
      box.replaceChildren.apply(box, urls.map(function(url) { var image = document.createElement('img'); image.alt = ''; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.addEventListener('error', function() { image.remove(); }); image.src = url; return image; }));
    }
    // A listing of another market arrives a moment after it was asked for.
    if (urls.length < 2 && said.indexOf(null) >= 0 && tried < 8) global.setTimeout(function() { photos(box, refs, tried + 1); }, 300 + tried * 300);
  }
  // The folders are drawn anew when the account answers: the menu someone has
  // just opened, and the place of the keyboard, stay with their folder.
  var held = null;
  document.addEventListener('focusin', function(event) {
    var section = event.target.closest('.nv-fav-more, .nv-fav-menu') && event.target.closest('[data-nv-set]');
    held = section ? section.dataset.nvSet : null;
  });
  function folders(body) {
    if (global.JSNewVersionV1 && global.JSNewVersionV1.isPhone()) return;
    var store = global.JSV6ListStore, lists = store && store.load('favorite') || [];
    body.querySelectorAll('.unified-favorite-folder-v7:not([data-nv-set])').forEach(function(section, index) {
      var list = lists[index], actions = section.querySelector('.unified-favorite-folder-actions-v7'), name = section.querySelector('.unified-favorite-folder-name-v7'); if (!list || !actions || !name) return;
      var refs = (list.itemKeys || []).map(String);
      section.dataset.nvSet = String(list.id); section.toggleAttribute('data-nv-none', !refs.length); section.toggleAttribute('data-nv-add', !!actions.querySelector('.add'));
      name.setAttribute('aria-expanded', String(section.classList.contains('open')));
      var box = document.createElement('span'); box.className = 'nv-fav-photos'; box.setAttribute('aria-hidden', 'true'); name.before(box); photos(box, refs, 0);
      var menu = document.createElement('div'), more = document.createElement('button'), adding = section.hasAttribute('data-nv-add');
      menu.className = 'nv-fav-menu'; menu.append.apply(menu, Array.from(actions.children).filter(function(one) { return !one.classList.contains('add') && (adding || /rename|delete/.test(one.getAttribute('onclick'))); }));
      more.type = 'button'; more.className = 'nv-fav-more'; more.setAttribute('aria-label', list.name + ' 폴더 관리'); more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', function() { var open = !section.hasAttribute('data-nv-menu'); shut(); if (open) { show(); menu.scrollIntoView({block: 'nearest'}); menu.firstElementChild.focus({preventScroll: true}); } });
      var show = function() { section.setAttribute('data-nv-menu', ''); more.setAttribute('aria-expanded', 'true'); shown = String(list.id); };
      actions.append(more, menu);
      var again = held === String(list.id) && (!document.activeElement || document.activeElement === document.body);
      if (shown === String(list.id)) { show(); if (again) menu.firstElementChild.focus({preventScroll: true}); } else if (again) more.focus({preventScroll: true});
    });
  }
  var shown = '';
  function shut() {
    shown = ''; var open = document.querySelector('.unified-favorite-folder-v7[data-nv-menu]'); if (!open) return null;
    open.removeAttribute('data-nv-menu'); var more = open.querySelector('.nv-fav-more'); more.setAttribute('aria-expanded', 'false'); return more;
  }
  document.addEventListener('click', function(event) { if (!(event.target.closest && event.target.closest('.nv-fav-more'))) shut(); });
  document.addEventListener('keydown', function(event) { if (event.key !== 'Escape' || event.isComposing) return; var more = shut(); if (more) { event.preventDefault(); event.stopImmediatePropagation(); more.focus(); } }, true);

  // ---- A new listing ----
  function quickAdd() {
    var modal = byId('quickAddModal'), preview = byId('quickAddPreview'); if (!modal || !preview) return false;
    var actions = modal.querySelector('.quick-add-actions'), tip = modal.querySelector('.quick-add-tip');
    modal.querySelector('.quick-add-desc').textContent = '광고 글을 붙여넣고 "글로 채우기"를 누르면 아래 칸이 채워집니다. 확인하고 등록하세요.';
    actions.querySelector('.parse-btn').textContent = '글로 채우기'; actions.querySelector('.reset-quick-btn').textContent = '모두 지우기'; actions.querySelector('.auto-save-btn').textContent = '등록하기';
    tip.innerHTML = '"등록하기"를 누르면 JS부동산 매물로 바로 저장됩니다.<br>"입력값 복사"는 다른 곳에 붙여넣어 보관할 때 씁니다. 순서는 건물이름, 주소, 호실, 구분, 보증금, 월세, 관리비, 권리금, 평수, 임대인전화, 세입자전화, 메모, 상태, 등록일, 출처입니다.';
    var close = document.createElement('button'); close.type = 'button'; close.className = 'nv-add-close'; close.setAttribute('aria-label', '매물 등록 닫기'); close.addEventListener('click', function() { global.closeQuickAddModal(); });
    modal.querySelector('.quick-add-title').append(close);
    var rest = document.createElement('div'); rest.className = 'nv-add-rest';
    ['.copy-row-btn'].forEach(function(name) { var from = actions.querySelector(name), button = document.createElement('button'); button.type = 'button'; button.textContent = from.textContent; button.addEventListener('click', function() { from.click(); }); rest.append(button); });
    tip.before(rest);
    var words = function() {
      var title = preview.querySelector('b'); preview.toggleAttribute('data-nv-wait', /^AI 분석 전입니다|\(0\/\d+ 핵심항목\)/.test(preview.textContent.trim()));
      if (title && title.textContent === 'AI 분석 미리보기') title.dataset.word = '읽은 내용';
    };
    new MutationObserver(words).observe(preview, {childList: true}); words(); return true;
  }

  // ---- State of a listing ----
  var state = '';
  document.addEventListener('click', function(event) { var button = event.target.closest && event.target.closest('#list .lease-state-button-v283'); state = button ? button.dataset.stateV283 : ''; }, true);
  function stateChoice(dialog) {
    var now = state && dialog.getAttribute('aria-label') === '매물 상태 변경' && dialog.querySelector('[data-state-v283="' + state + '"]'); state = '';
    if (now) now.setAttribute('aria-current', 'true');
    if (dialog.getAttribute('aria-label') === '선택 매물 일괄 처리') several(dialog);
    if (dialog.querySelector('.lease-state-choices-v283')) holding(dialog);
  }
  // Why it is put on hold: the reasons, and the line somebody writes.
  function holding(dialog) {
    var title = dialog.querySelector('h2'), choices = dialog.querySelector('.lease-state-choices-v283');
    var tell = function() {
      var on = title.textContent === '보류 사유 선택'; dialog.toggleAttribute('data-nv-hold', on); if (!on) return; word(title, '왜 미뤄 두나요?');
      var other = choices.querySelector('[data-hold-reason="other"]'), form = choices.querySelector('.hold-note-editor-v333'); if (other) { word(other, '직접 적기'); other.setAttribute('aria-label', '직접 적기'); }
      if (!form || form.hasAttribute('data-nv-plain')) return; form.setAttribute('data-nv-plain', '');
      form.querySelector('textarea').placeholder = '예: 다음 주에 집주인과 통화하기로 함'; form.querySelector('.hold-note-message-v333').dataset.none = '안 적고 저장해도 됩니다';
      [['button[type="button"]', '뒤로'], ['button[type="submit"]', '보류로 저장']].forEach(function(one) { var button = form.querySelector(one[0]); word(button, one[1]); button.setAttribute('aria-label', one[1]); });
    };
    new MutationObserver(tell).observe(choices, {childList: true}); tell();
  }
  function word(node, text) { if (!node) return; if (text == null) delete node.dataset.word; else if (node.dataset.word !== text) node.dataset.word = text; }
  // The state of several listings at once.
  function several(dialog) {
    var title = dialog.querySelector('h2'), under = dialog.querySelector(':scope > p, header p'), count = /처리 대상 ([\d,]+)개/.exec(under ? under.textContent : ''); if (!title || !count) return;
    dialog.setAttribute('data-nv-several', ''); word(under, '고른 매물이 한 번에 바뀝니다');
    var tell = function() { word(title, title.textContent === '선택 매물 일괄 처리' ? count[1] + '개 상태 바꾸기' : title.textContent === '보류 사유 선택' ? '왜 미뤄 두나요?' : null); }; new MutationObserver(tell).observe(title, {childList: true, characterData: true, subtree: true}); tell();
    [['확인', '직접 보고 온 매물'], ['보류', '잠시 미뤄 두는 매물']].forEach(function(one) { var button = dialog.querySelector('[data-state-v283="' + one[0] + '"]'); if (button) button.dataset.more = one[1]; });
  }

  // ---- Attachments ----
  function attachments(dialog) {
    var files = dialog.querySelector('[data-files]'), add = dialog.querySelector('[data-add]'), said = dialog.querySelector('[role=status]');
    word(add, '파일 올리기'); add.setAttribute('aria-label', '파일 올리기'); word(dialog.querySelector('.attachment-help-v181'), '사진 · PDF · 엑셀, 하나에 20MB까지 · 올린 계정에서만 보입니다');
    var tell = function() {
      var none = files.querySelector('.attachment-empty-v181'); dialog.toggleAttribute('data-nv-none', !!none);
      if (none) { none.dataset.word = '아직 올린 자료가 없습니다'; none.dataset.more = '임대차 표, 도면, 사진을 여기에 올려 두세요'; }
      // The line above says so already.
      word(said, said.textContent === '올린 계정에서만 보이는 자료입니다.' ? '' : null);
    };
    var watch = new MutationObserver(tell); watch.observe(files, {childList: true}); watch.observe(said, {childList: true, characterData: true, subtree: true}); tell();
  }

  // ---- The start of a visit, before anything was saved for one ----
  function visiting(modal) {
    var body = modal.querySelector('#aivLauncherBody'), title = modal.querySelector('.aiv-modal-title'), under = modal.querySelector('.aiv-modal-subtitle'); if (!body) return;
    word(title, '임장 시작하기');
    var tell = function() {
      var none = body.querySelector('.aiv-empty'); word(under, none ? '보러 갈 매물을 묶어 두면 순서대로 안내합니다' : '어느 폴더로 갈까요?'); if (!none || none.querySelector('button')) return;
      word(none.querySelector('strong'), '아직 만든 임장목록이 없습니다'); word(none.querySelector('span'), '보러 갈 매물의 하트를 눌러\n찜 폴더에 담으면 여기에 나옵니다');
      var go = document.createElement('button'); go.type = 'button'; go.className = 'nv-visit-go'; go.dataset.word = '매물 고르러 가기'; go.setAttribute('aria-label', '매물 고르러 가기');
      go.addEventListener('click', function() { global.JSAiVisitV6.closeLauncher(); if (global.JSNewVersionV1.isPhone() && global.JSMobileAppV1) global.JSMobileAppV1.setView('list'); });
      none.append(go);
    };
    new MutationObserver(tell).observe(body, {childList: true}); tell();
  }

  // ---- The prices an advertisement had, in the detail of a sale ----
  var CHANGES = {'면적·주소·매매범위 등 조건도 변경됨': '면적이나 주소도 함께 바뀌었습니다', '수집 호가 변경 확인': '매매가가 바뀌었습니다', '수집 기록에서 확인한 호가': '이날 적혀 있던 매매가'};
  function prices(body) {
    var box = body && body.querySelector('.sale-asking-history-v9'); if (!box || box.hasAttribute('data-nv-plain')) return; box.setAttribute('data-nv-plain', '');
    var more = box.closest('.building-more-v183'), sheet = more && more.querySelector('[data-sale-action="report"]'), ask = box.querySelector('[data-history-load]'), said = box.querySelector('[data-history-status]'), list = box.querySelector('[data-history-entries]');
    if (more) word(more.querySelector(':scope > summary'), '검토서 · 값이 바뀐 기록'); if (sheet) { word(sheet, '검토서 만들어 인쇄하기'); sheet.setAttribute('aria-label', '검토서 만들어 인쇄하기'); }
    word(box.querySelector('summary'), '매매가가 바뀐 적이 있나요?'); word(box.querySelector(':scope > p:not([role])'), '이 광고를 모아 온 날마다 적힌 매매가를 찾아봅니다');
    var tell = function() {
      word(ask, ask.textContent === '이력 조회' ? '매매가 기록 보기' : null); if (ask.dataset.word) ask.setAttribute('aria-label', ask.dataset.word); else ask.removeAttribute('aria-label');
      var text = said.textContent, count = /확인된 이력 ([\d,]+)건/.exec(text); word(said, /확인된 호가 이력이 없습니다/.test(text) ? '모아 둔 기록에는 매매가가 없습니다' : count ? '모아 둔 기록 ' + count[1] + '건' : /읽고 있습니다/.test(text) ? '찾고 있습니다' : null);
      list.querySelectorAll('small').forEach(function(one) { word(one, CHANGES[one.textContent] || null); });
      if (global.JSGraphV1) global.JSGraphV1.past(box, list);
    };
    var watch = new MutationObserver(tell); watch.observe(ask, {childList: true}); watch.observe(said, {childList: true, characterData: true, subtree: true}); watch.observe(list, {childList: true}); tell();
  }

  // ---- The detail of a sale: facts in lines, all tools together ----
  function fact(name, value) { var row = document.createElement('p'); row.className = 'nv-fact'; row.dataset.name = name; row.dataset.value = value; row.setAttribute('role', 'img'); row.setAttribute('aria-label', name + ' ' + value); return row; }
  function brief(body, item) {
    var drawer = body && body.closest('#unifiedDetailDrawerV8'); if (!drawer) return;
    var areas = body.querySelector('.building-areas-v183'), more = body.querySelector('.building-more-v183'), summary = body.querySelector('.unified-detail-summary-v8'), on = !!(areas && more && summary), phone = !!global.JSNewVersionV1 && global.JSNewVersionV1.isPhone(), land = phone && !!summary && drawer.hasAttribute('data-nv-land');
    drawer.toggleAttribute('data-nv-brief', on || land); if (land) { landBrief(body, item, summary); return; } if (!on) return;
    word(areas.querySelector('h3'), '건물');
    var floor = areas.querySelector('.building-floor-v183'), said = floor ? (floor.dataset.nvWord || floor.textContent).trim() : '', rest = areas;
    if (said) { rest = fact('층수', said === '매매 대상 층·호실 미확인' ? '미확인' : said.replace(/ · 지하 미확인$/, '').replace(/^(?:원본 층 표기: |층수 )/, '')); floor.after(rest); }
    // The zone stands with the size; what else the advertisement tells stays below.
    var zones = [], left = 0;
    more.querySelectorAll('.sale-fact-group-v2').forEach(function(group) {
      var kept = 0;
      group.querySelectorAll('dl > div').forEach(function(row) { if (/^(추가 )?용도지역$/.test(row.querySelector('dt').textContent)) { zones.push(row.querySelector('dd').textContent.trim()); row.style.setProperty('display', 'none', 'important'); } else if (row.style.display !== 'none') kept += 1; });
      if (kept) left += kept; else group.style.setProperty('display', 'none', 'important');
    });
    if (zones.length) { var zone = fact('용도지역', zones.join(', ')); if (rest === areas) areas.append(zone); else rest.after(zone); }

    var box = know(summary, item), buy = body.querySelector('.building-calculator-entry-v199'), report = more.querySelector('[data-sale-action="report"]'), prices = more.querySelector('.sale-asking-history-v9'), links = body.querySelector('.building-parcel-links-v183');
    if (buy) box.append(buy);
    if (report) { word(report, '검토서 인쇄'); report.setAttribute('aria-label', '검토서 인쇄'); report.parentElement.classList.add('nv-know-sheet'); box.append(report.parentElement); }
    if (prices) {
      var ask = document.createElement('button'); ask.type = 'button'; ask.className = 'nv-know-prices'; ask.dataset.word = '매매가 기록'; ask.setAttribute('aria-label', '매매가 기록'); ask.setAttribute('aria-expanded', 'false'); prices.open = false;
      prices.addEventListener('toggle', function() { ask.setAttribute('aria-expanded', String(prices.open)); });
      ask.addEventListener('click', function() {
        prices.open = !prices.open; if (!prices.open) return;
        var load = prices.querySelector('[data-history-load]'); if (!prices.querySelector('[data-history-status]').textContent && !load.disabled) load.click(); prices.scrollIntoView({block: 'nearest'});
      });
      box.append(ask);
    }
    if (links) box.append(links); if (prices) box.append(prices);
    if (left) { word(more.querySelector(':scope > summary'), '광고에 적힌 그 밖의 정보'); box.append(more); } else more.hidden = true;
    closing(body, summary, box, summary.querySelector('.wide-detail-description-v35'));
  }
  function know(summary, item) {
    var description = summary.querySelector('.wide-detail-description-v35'), box = document.createElement('section'), head = document.createElement('div');
    // What somebody of the office entered is no advertisement.
    if (description && /^(네이버|당근|공실박스)/.test(String(item && item.source || ''))) word(description.querySelector('h3'), '광고에 적힌 설명');
    box.className = 'nv-know'; box.setAttribute('aria-label', '더 알아보기'); head.className = 'nv-know-head'; head.dataset.word = '더 알아보기'; box.append(head); return box;
  }
  // Where it comes from, and whether anybody's number is known for the lot.
  function closing(body, summary, box, after) {
    var from = body.querySelector('.unified-detail-source-address-v827'), lot = summary.querySelector('.nv-lot-contacts');
    if (from) { var count = from.querySelector('.wide-detail-original-count-v35'), ads = count && /(\d+)개/.exec(count.textContent); if (ads) word(count, '광고 ' + ads[1] + '개를 모은 매물'); box.append(from); }
    if (lot) {
      var none = document.createElement('p'), tell = function() { word(none, {wait: '같은 지번 연락처를 확인하고 있습니다', none: '이 지번에서 모은 연락처는 아직 없습니다'}[lot.dataset.state] || ''); }; none.className = 'nv-know-lot'; none.setAttribute('role', 'status'); box.append(none);
      new MutationObserver(tell).observe(lot, {attributes: true, attributeFilter: ['data-state']}); tell(); if (after === lot.previousElementSibling) after = lot;
    }
    if (after) after.after(box); else summary.prepend(box);
  }
  function landBrief(body, item, summary) {
    var box = know(summary, item), tools = summary.querySelector('.nv-land-tools'), records = summary.querySelector('.sale-public-review-v6'), more = summary.querySelector('.nv-land-more'); if (!tools) return;
    var after = summary.querySelector('.nv-land-price') || summary.querySelector('.nv-lot-contacts') || summary.querySelector('.wide-detail-description-v35');
    box.append(tools);
    if (records) { var ask = records.querySelector('[data-sale-section="publicland"] [data-public-load]'); if (ask) { word(ask, '땅 정보 조회'); ask.setAttribute('aria-label', '땅 정보 조회'); } box.append(records); }
    if (more) { word(more.querySelector('summary'), '광고에 적힌 그 밖의 정보'); more.hidden = more.children.length < 2; box.append(more); }
    closing(body, summary, box, after);
  }

  // ---- The sheet of one sale, to read and to print ----
  function sheet(dialog) {
    var page = dialog.querySelector('.sale-single-report-v8'), head = page && page.querySelector(':scope > header'); if (!head) return;
    word(dialog.querySelector('header h2'), '검토서');
    var print = dialog.querySelector('[data-report-print]'), note = dialog.querySelector('[data-report-include-note]').parentElement, said = dialog.querySelector('[data-report-status]'), name = head.querySelector('h3'), place = head.querySelector('p');
    word(print, '인쇄하기'); print.setAttribute('aria-label', '인쇄하기'); note.dataset.word = '내가 적어 둔 메모도 넣기'; name.toggleAttribute('data-nv-same', !place.textContent.trim() || name.textContent.trim() === place.textContent.trim());
    page.querySelectorAll('h4').forEach(function(one) { word(one, {'원본 광고 조건': '광고에 적힌 내용', '조회한 공적자료': '대장에서 찾은 내용', '표기 확인사항': '광고와 대장이 다른 것', '내 검토 메모': '내 메모'}[one.textContent] || null); });
    page.querySelectorAll('dt').forEach(function(one) { var text = one.textContent.replace(/^광고 /, '').replace(/ \(광고\)$/, ''); if (text !== one.textContent) word(one, text); });
    page.querySelectorAll(':scope > p').forEach(function(one) { if (one.textContent === '이 상세창에서 조회한 공적자료가 없습니다.') { word(one, '아직 조회한 대장이 없습니다. 상세 화면에서 대장을 조회한 뒤 다시 열면 여기에 들어갑니다.'); one.setAttribute('data-nv-none', ''); one.previousElementSibling.setAttribute('data-nv-none', ''); } });
    // What the window is made of needs no line; what happens to the memo does.
    var tell = function() { word(said, said.textContent === '현재 선택한 원본과 이 상세창에서 조회한 자료만 사용합니다.' ? '' : null); }; new MutationObserver(tell).observe(said, {childList: true, characterData: true, subtree: true}); tell();
    if (global.JSDrawV1) global.JSDrawV1.report(dialog);
  }

  // ---- The official price of a lot: how much it is, and how much it rose ----
  function month(text) { var found = /^(\d{4})\.(\d{2})$/.exec(text); return found ? found[1] + '년 ' + Number(found[2]) + '월' : text; }
  function moved(text) { var found = /^([+-]?)([\d.,]+)%$/.exec(text); if (!found) return null; var none = !Number(found[2].replace(/,/g, '')); return {text: none ? '그대로' : found[2] + '%', way: none ? '' : found[1] === '-' ? 'down' : 'up'}; }
  function per(text) { var found = /^([\d.,]+)원\/(평|㎡)$/.exec(text), won = found && Number(found[1].replace(/,/g, '')); return !found ? text : (found[2] === '평' ? '평당 ' : '1㎡에 ') + (won >= 100000 ? '약 ' + Math.round(won / 10000).toLocaleString('ko-KR') + '만원' : Math.round(won).toLocaleString('ko-KR') + '원'); }
  function lotPrice(section) {
    var tell = function() {
      var box = section.querySelector('.land-price-history-v39'), sum = box && box.querySelector('.land-history-summary-v39'); if (!sum) return; word(box.querySelector('h4'), '공시지가');
      if (!box.querySelector('.nv-lot-says')) {
        var parts = Array.from(sum.children).map(function(one) { return [one.querySelector('span').textContent, one.querySelector('strong').textContent]; }), says = document.createElement('div'), line = document.createElement('p'); says.className = 'nv-lot-says';
        [['nv-lot-when', month(parts[0][0].replace(/^최근 공시지가 · /, '')) + ' 기준'], ['nv-lot-now', per(parts[0][1])]].forEach(function(one) { var part = document.createElement('p'); part.className = one[0]; part.dataset.word = one[1]; says.append(part); });
        var steps = parts.slice(1).map(function(one) { return [one[0] === '전년 동일 기준 대비' ? '1년 전보다' : one[0], moved(one[1])]; }).filter(function(one) { return one[1]; });
        steps.forEach(function(one, index) {
          var last = index === steps.length - 1, first = document.createElement('span'), rest = document.createElement('b'); first.dataset.word = one[0] + ' ';
          rest.dataset.word = one[1].text + (one[1].way ? one[1].way === 'up' ? last ? ' 올랐습니다' : ' 올랐고' : last ? ' 내렸습니다' : ' 내렸고' : last ? '입니다' : '이고') + (last ? '' : ', '); if (one[1].way) rest.dataset.way = one[1].way; line.append(first, rest);
        });
        if (steps.length) says.append(line); sum.before(says); says.setAttribute('role', 'img'); says.setAttribute('aria-label', Array.from(says.querySelectorAll('[data-word]')).map(function(one) { return one.dataset.word; }).join(' '));
        // On a phone the sentence is enough until somebody wants the graph.
        if (section.closest('[data-nv-brief]')) {
          var open = document.createElement('button'), told2 = function() { var on = section.hasAttribute('data-nv-open'); word(open, on ? '그래프 접기' : '해마다 바뀐 그래프 보기'); open.setAttribute('aria-label', open.dataset.word); open.setAttribute('aria-expanded', String(on)); };
          open.type = 'button'; open.className = 'nv-lot-more'; open.addEventListener('click', function() { section.toggleAttribute('data-nv-open'); told2(); }); told2(); says.after(open);
        }
        word(box.querySelector('.land-history-table-v39 summary'), '해마다 얼마였는지 보기'); var from = box.querySelector('.land-history-source-v39'); word(from, (/^토지이음/.test(from.textContent) ? '토지이음' : from.textContent.split(' · ')[0]) + ' 자료 · 실제 거래된 값과는 다릅니다');
      }
      var chosen = box.querySelector('[data-history-selection]'), told = /^(\d{4}\.\d{2}) · (\S+)(?: · 전년 동월 대비 (\S+))?/.exec(chosen.textContent), step = told && told[3] && moved(told[3]);
      word(chosen, told ? month(told[1]) + ' · ' + told[2].replace(/^(.+원)\/평$/, '평당 $1').replace(/^(.+원)\/㎡$/, '1㎡에 $1') + (step ? ' · 1년 전' + (step.way ? '보다 ' + step.text + (step.way === 'up' ? ' 오름' : ' 내림') : '과 같음') : '') : '그래프를 누르면 그해 금액이 나옵니다');
    };
    new MutationObserver(tell).observe(section, {childList: true, subtree: true}); tell();
  }

  // ---- What the conditions leave, on the button that closes their window ----
  function finishing() {
    var panel = byId('leaseMapFilterPanelV308'), count = byId('mapListingCountV825'); if (!panel || !count) return false;
    var word = function() {
      var button = panel.querySelector('[data-finish]'); if (!button || panel.dataset.view === 'direct') return;
      var left = Number(count.dataset.listingCount), text = count.dataset.pending === 'true' || !Number.isFinite(left) ? '매물 보기' : left ? '매물 ' + left.toLocaleString('ko-KR') + '개 보기' : '맞는 매물이 없습니다';
      if (button.dataset.word !== text) { button.dataset.word = text; button.setAttribute('aria-label', text); }
    };
    new MutationObserver(word).observe(panel, {childList: true}); new MutationObserver(word).observe(count, {attributes: true, attributeFilter: ['data-listing-count', 'data-pending']}); word(); return true;
  }

  // ---- The conditions on a phone: what each field asks for, and what they leave ----
  var ASKS = {Deposit: ['얼마부터', '얼마까지'], Rent: ['얼마부터', '얼마까지'], Premium: ['얼마부터', '얼마까지'], Area: ['몇 평부터', '몇 평까지'], Floor: ['몇 층부터', '몇 층까지']};
  var SALE_ASKS = {saleLand: ['몇 평부터', '몇 평까지'], saleGross: ['몇 평부터', '몇 평까지'], saleYield: ['몇 %부터', '몇 %까지'], saleUnitPrice: ['얼마부터', '얼마까지']};
  function conditions() {
    var root = byId('v6DetailSheetPortal'), badge = byId('mapListingCountV825'); if (!badge) return false;
    if (!root) { global.addEventListener('js-detail-filter-ready-v214', conditions, {once: true}); return true; }
    var opened = '', timer = 0;
    function on() { return root.classList.contains('open') && document.documentElement.classList.contains('js-phone-app-v2') && !!root.querySelector('.js-phone-filter-apply'); }
    function values() { var all = {}; root.querySelectorAll('[id^="v6DetailSheet_"]').forEach(function(field) { all[field.id.slice(14)] = String(field.value || '').trim().replace(/,/g, ''); }); return all; }
    function drafted() { var sale = byId('saleFiltersV1'); return JSON.stringify([values(), sale && root.contains(sale) ? Array.from(sale.querySelectorAll('input, select'), function(one) { return one.value; }) : []]); }
    function tell(left) {
      var button = root.querySelector('.js-phone-filter-apply'), text = left == null ? '조건에 맞는 매물 보기' : left ? '매물 ' + left.toLocaleString('ko-KR') + '개 보기' : '맞는 매물이 없습니다';
      if (button.dataset.word !== text) { button.dataset.word = text; button.setAttribute('aria-label', text); }
    }
    function count() {
      timer = 0; if (!on()) return;
      if (drafted() === opened) { var now = Number(badge.dataset.listingCount); return tell(badge.dataset.pending === 'true' || badge.dataset.listingCount == null || !Number.isFinite(now) ? null : now); }
      // A number that cannot be read, or a range the wrong way round, is not counted.
      var all = values(), sound = Object.keys(ASKS).every(function(name) { var low = all['min' + name] || '', high = all['max' + name] || '', plain = /^-?\d*\.?\d+$/; return (!low || plain.test(low)) && (!high || plain.test(high)) && !(low && high && Number(low) > Number(high)); });
      var query = global.JSQueryListingsV152, left = null; try { left = sound && query && query.draftCountV380 ? query.draftCountV380(all) : null; } catch (_) { /* told without a number */ }
      tell(left);
    }
    function soon() { if (!on()) return; if (drafted() !== opened) tell(null); global.clearTimeout(timer); timer = global.setTimeout(count, 250); }
    function open() {
      if (!on()) return;
      Object.keys(ASKS).forEach(function(name) { ['min', 'max'].forEach(function(side, at) { var field = byId('v6DetailSheet_' + side + name); if (field) field.placeholder = ASKS[name][at]; }); });
      Object.keys(SALE_ASKS).forEach(function(name) { ['Min', 'Max'].forEach(function(side, at) { var field = byId(name + side); if (field) field.placeholder = SALE_ASKS[name][at]; }); });
      word(root.querySelector('[for="v6DetailSheet_minFloor"] small'), '지하는 -1'); word(root.querySelector('[for="v6DetailSheet_industryFilter"]'), '업종');
      var clear = root.querySelector('.js-phone-filter-reset'); word(clear, '모두 지우기'); clear.setAttribute('aria-label', '모두 지우기');
      opened = drafted(); count();
    }
    var was = false; new MutationObserver(function() { var is = root.classList.contains('open'); if (is && !was) open(); was = is; }).observe(root, {attributes: true, attributeFilter: ['class']});
    root.addEventListener('input', soon); root.addEventListener('change', soon); root.addEventListener('click', function(event) { if (event.target.closest('.js-phone-filter-reset')) soon(); });
    global.addEventListener('js-listing-trade-mode-change', function() { global.setTimeout(open, 0); });
    was = root.classList.contains('open'); open(); return true;
  }

  // ---- The line above the list while listings are ticked ----
  function chosen() {
    var bar = byId('selectionActionBar'), count = byId('selectionActionCount'); if (!bar || !count) return false;
    var clear = document.createElement('button'); clear.type = 'button'; clear.className = 'nv-chosen-clear'; clear.setAttribute('aria-label', '선택 해제');
    clear.addEventListener('click', function() { global.clearSelectedPrintItems(); }); bar.append(clear);
    var word = function() { count.dataset.word = (parseInt(count.textContent.replace(/,/g, ''), 10) || 0).toLocaleString('ko-KR') + '개 선택함'; };
    new MutationObserver(word).observe(count, {childList: true}); word(); return true;
  }

  // ---- The menu of a phone ----
  function moreMenu() {
    var grid = document.querySelector('.jsm-more-grid-v1'); if (!grid) return false;
    var draw = {filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', 'site-notes': '<path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/>', reset: '<path d="M5 12a7 7 0 1 0 2.3-5.2"/><path d="M5 4v4h4"/>'};
    Object.keys(draw).forEach(function(name) { var icon = grid.querySelector('[data-mobile-action="' + name + '"] svg'); if (icon) icon.innerHTML = draw[name]; });
    // The conditions that the buttons above the list do not have.
    var more = grid.querySelector('[data-mobile-action="filter"] small'); if (more) more.dataset.word = '권리금 · 업종 · 중개보수';
    return true;
  }

  // The list of orders for sales is drawn without its present choice.
  document.addEventListener('click', function(event) {
    if (!(event.target.closest && event.target.closest('#sortDropdownBtn'))) return;
    var menu = byId('sortDropdownMenu'), now = byId('sortFilter'); if (!menu || !now || menu.querySelector('.selected')) return;
    menu.querySelectorAll('[data-sort-value]').forEach(function(one) { if (one.dataset.sortValue === now.value) { one.classList.add('selected'); one.setAttribute('aria-selected', 'true'); } });
  }, true);

  // ---- The first page of the operations center ----
  var WORDS = {'활성 통합매물': ['전체 매물', '거래된 것 같은 매물도 들어 있습니다'], '검증 대기': ['같은 매물인지 볼 것', '사람이 직접 골라야 합니다', '확인하러 가기'], '수집 원본': ['모아온 광고', '네이버 · 당근 · 공실박스'],
    '거래확인 후보': ['거래된 것 같은 매물', '광고가 내려가 확인이 필요합니다', '목록 보기'], '변경 이력': ['고친 기록', '수정 · 합치기 · 상태 변경'], '최근 자동정리': ['자동으로 정리한 중복', '']};
  var SHORT = {'활성 통합매물': ['전체 매물', '거래된 듯한 것 포함'], '수집 원본': ['모아온 광고', '세 곳 합계'], '변경 이력': ['고친 기록', '수정 · 합치기'], '최근 자동정리': ['정리한 중복', '']};
  function dashboard() {
    var panel = byId('operationsDashboardPanel'); if (!panel) return false;
    var word = function() {
      panel.querySelectorAll('.operations-stat-card').forEach(function(card) {
        var name = card.querySelector('span'), hint = card.querySelector('small'), go = card.querySelector('em'), said = name && WORDS[name.textContent]; if (!said) return;
        var done = /직접 계약완료 ([\d,]+)건/.exec(hint.textContent);
        name.dataset.word = said[0]; if (said[1]) hint.dataset.word = said[1] + (done ? ' · 직접 계약완료한 ' + done[1] + '건은 따로 셉니다' : ''); if (go && said[2]) go.dataset.word = said[2];
        // Two beside each other on a phone leave room for fewer words.
        var short = SHORT[name.textContent], swept = /^(\d{4}-\d{2}-\d{2}) (\d{1,2}:\d{2})/.exec(hint.textContent), at = swept && swept[1].split('-').map(Number);
        if (swept) hint.dataset.word = (swept[1] === new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) ? '오늘 ' : at[1] + '월 ' + at[2] + '일 ') + swept[2] + '에 정리'; else if (/^매일 새벽 4시/.test(hint.textContent)) hint.dataset.word = '매일 새벽 4시에 정리';
        if (short) { name.dataset.short = short[0]; hint.dataset.short = short[1] || hint.dataset.word || hint.textContent; }
        card.toggleAttribute('data-nv-todo', !!said[2]);
      });
    };
    new MutationObserver(word).observe(panel, {childList: true}); word(); return true;
  }

  // ---- The window that edits a lease ----
  function editing(modal) {
    var unit = {peDepositV630: '만원', peRentV630: '만원', peFeeV630: '만원', pePremiumV630: '만원', peAreaV630: '평'};
    Object.keys(unit).forEach(function(id) { var input = modal.querySelector('#' + id); if (input && input.parentElement.tagName === 'LABEL') input.parentElement.dataset.unit = unit[id]; });
    ['peNameV630', 'peAddressV630'].forEach(function(id) {
      var input = modal.querySelector('#' + id), text = input && input.closest('label').firstChild, at = text && text.nodeType === 3 ? text.data.search(/\s*\(변경/) : -1; if (at < 0) return;
      var rest = text.splitText(at), hidden = document.createElement('span'); hidden.hidden = true; rest.replaceWith(hidden); hidden.append(rest);
    });
    var title = modal.querySelector('#propertyEditTitleV630'), place = 0; word(title, '매물 고치기'); if (title) title.setAttribute('aria-label', '매물 고치기');
    [['값', ['peDepositV630', 'peRentV630', 'peFeeV630', 'pePremiumV630']], ['연락처와 메모', ['peLandlordPhoneV630', 'peTenantPhoneV630', 'propertyEditMemoContactsV224', 'peMemoV630']], ['자리', ['peRoomV630', 'peAreaV630', 'peStateV630', 'peNameV630']]].forEach(function(group) {
      var head = document.createElement('div'); head.className = 'nv-group'; head.dataset.word = group[0]; head.setAttribute('role', 'heading'); head.setAttribute('aria-level', '3'); head.setAttribute('aria-label', group[0]); head.style.order = ++place; if (place === 1) head.setAttribute('data-nv-first', '');
      group[1].forEach(function(id, at) { var field = modal.querySelector('#' + id), box = field && (field.closest('label') || field); if (!box) return; if (!at) box.before(head); box.style.order = ++place; });
    });
    // The address cannot be changed here and stands under the title.
    var fixed = modal.querySelector('#peAddressV630'), room = modal.querySelector('#peRoomV630'), under = modal.querySelector('#propertyEditIdentityV630'); if (!fixed || !under) return;
    fixed.closest('label').classList.add('nv-fixed');
    var where = function() { word(under, fixed.value ? (fixed.value + ' ' + (room ? room.value : '')).trim() : ''); if (!under.dataset.word) delete under.dataset.word; };
    new MutationObserver(where).observe(under, {childList: true}); where();
    if (global.JSGraphV1) global.JSGraphV1.changes(modal, '.property-edit-grid-v630 label :is(input:not([type="checkbox"], [type="radio"], [type="file"]), select, textarea)', '#propertyEditSaveBtnV630');
  }

  // ---- Several listings become one ----
  function amount(text) { var n = Number(String(text).replace(/[^\d.]/g, '')), high = Math.floor(n / 10000), low = n % 10000; return !(n > 0) ? text : high ? high.toLocaleString('ko-KR') + '억' + (low ? ' ' + low.toLocaleString('ko-KR') : '') + (low ? '만원' : '원') : n.toLocaleString('ko-KR') + '만원'; }
  function merging(dialog) {
    var title = dialog.querySelector('h2'), choices = dialog.querySelector('.merge-choices-v99'), submit = dialog.querySelector('[data-submit]');
    word(dialog.querySelector('p'), '어느 매물로 남길지 골라 주세요. 나머지 광고와 메모는 고른 매물 안으로 들어가고, 나중에 다시 나눌 수 있습니다.');
    function named() { word(submit, /저장 중/.test(submit.textContent) ? '합치는 중…' : '이 매물로 합치기'); submit.setAttribute('aria-label', submit.dataset.word); }
    function draw() {
      var rows = choices.querySelectorAll('label'); word(title, '같은 매물 ' + rows.length + '개를 하나로 합치기'); title.setAttribute('aria-label', title.dataset.word);
      rows.forEach(function(row) {
        var said = row.querySelector('.merge-condition-v102'), name = row.querySelector('.merge-title-v102'), from = row.querySelector('.merge-source-v102'), spot = row.querySelector('.merge-position-v102').textContent;
        var facts = said.textContent.split(' · '), price = facts.pop(), names = name.textContent.split(' · '), address = names.pop(), lease = /^보 (.+) \/ 월 (.+)$/.exec(price);
        word(said, lease ? lease[1] + ' / ' + lease[2] + (/\d$/.test(lease[2]) ? '만원' : '') : '매매 ' + amount(price.replace(/^매매 /, '')));
        word(name, [(address.replace(/^대전(?:광역시)? /, '') + ' ' + (facts.shift() || '')).trim()].concat(facts).join(' · ')); word(from, names.concat(from.textContent || [], /^목록 \d/.test(spot) ? [] : spot).join(' · '));
      });
      var picked = choices.querySelector('input:checked'); if (dialog.open && picked) picked.focus({preventScroll: true});
    }
    new MutationObserver(named).observe(submit, {childList: true}); new MutationObserver(draw).observe(choices, {childList: true}); named(); draw();
    if (global.JSGraphV1) global.JSGraphV1.merge(dialog);
  }

  var watched = null;
  function look(nodes) {
    nodes.forEach(function(node) { if (node.nodeType === 1 && node.matches('dialog.lease-popup-v283')) stateChoice(node); if (node.id === 'propertyEditModalV630') editing(node); if (node.id === 'selectedMergeDialogV99') merging(node); if (node.id === 'listingAttachmentsDialogV181') attachments(node); if (node.id === 'aiVisitLauncherModal') visiting(node); if (node.id === 'saleWorkbenchDialogV1') sheet(node); });
    var body = byId('unifiedFavoriteBodyV7');
    if (body && body !== watched) { watched = body; new MutationObserver(function() { folders(body); }).observe(body, {childList: true}); folders(body); }
  }
  new MutationObserver(function(records) { records.forEach(function(one) { look(Array.from(one.addedNodes)); }); }).observe(document.body, {childList: true});
  [quickAdd, finishing, conditions, chosen, moreMenu, dashboard].forEach(function(one) { (function start(tried) { if (!one() && tried < 150) global.setTimeout(function() { start(tried + 1); }, 100); })(0); });

  if (byId('aiVisitLauncherModal')) visiting(byId('aiVisitLauncherModal')); if (byId('listingAttachmentsDialogV181')) attachments(byId('listingAttachmentsDialogV181'));
  global.JSTidyV1 = {brief: brief, lotPrice: lotPrice, prices: prices, table: table, plain: plain, pairs: pairs};
})(window);
