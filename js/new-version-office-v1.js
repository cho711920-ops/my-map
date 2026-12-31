/* Drawings of the operations center of /new, called by js/new-version-manage-v1.js
 * once it has put a page into plain words. They show numbers that the page or
 * its answer already holds; a number that is not known is left out, not guessed. */
(function(global) {
  'use strict';
  if (!global.document || document.documentElement.dataset.ui !== 'new' || global.JSOfficeV1 || !global.JSGraphV1) return;
  var P = global.JSGraphV1.parts, node = P.node, set = P.set, slot = P.slot, chart = P.chart, plain = P.plain, esc = P.esc, won = P.won, status = null, asked = {};
  function number(text) { var value = String(text == null ? '' : text).replace(/[,\s]|만원|㎡|평$/g, ''); return value !== '' && Number.isFinite(Number(value)) ? Number(value) : null; }
  function press(box, selector, attribute, picked) { box.addEventListener('click', function(event) { var one = event.target.closest(selector); if (one) picked(one.getAttribute(attribute)); }); }
  function keep(data, params) { status = data; asked = params || {}; }

  // ---- What changed of one listing, as steps in time ----
  var LINES = [['매매가격', '매매가'], ['월세', '월세'], ['보증금', '보증금'], ['권리금', '권리금'], ['관리비', '관리비']];
  function timeline(modal) {
    var cards = Array.from(modal.querySelectorAll('.property-timeline-item')), old = modal.querySelector('[data-graph="timeline"]'), found = {};
    // The window is watched, and this drawing is part of it: once for each set of records.
    if (modal.nvDrawn === cards[0]) return; modal.nvDrawn = cards[0]; if (old) old.remove(); if (!cards.length) return;
    cards.forEach(function(card, index) {
      var at = /^(\d+)\.(\d+)\.(\d+) (\d+):(\d+)/.exec(card.querySelector(':scope > small').textContent); if (!at) return;
      card.querySelectorAll(':scope > div').forEach(function(line) {
        var name = line.querySelector('b') && line.querySelector('b').textContent, field = name && LINES.find(function(one) { return name.indexOf(one[0]) === 0; }), sides = name ? line.textContent.slice(name.length + 1).split(' → ') : []; if (!field || sides.length !== 2) return;
        var before = number(sides[0]), after = number(sides[1]); if (after == null) return;
        (found[field[1]] = found[field[1]] || []).push({card: card, index: index, when: at.slice(1).map(function(part) { return part.padStart(2, '0'); }).join(''), day: Number(at[2]) + '/' + Number(at[3]), before: before, price: after});
      });
    });
    var names = LINES.map(function(one) { return one[1]; }).filter(function(name) { return found[name]; }); if (!names.length) return;
    names.forEach(function(name) {
      var list = found[name].sort(function(a, b) { return a.when < b.when ? -1 : a.when > b.when ? 1 : b.index - a.index; }), first = list[0]; list = list.slice(-6);
      if (list[0].before != null) list.unshift({day: list[0] === first ? '처음' : '그전', price: list[0].before}); found[name] = list;
    });
    names = names.filter(function(name) { return found[name].length > 1; }); if (!names.length) return;
    var chosen = names.slice().sort(function(a, b) { return found[b].length - found[a].length; })[0], picked = null;
    var box = slot(cards[0], 'timeline', '금액이 어떻게 바뀌었나요?', function(made) {
      if (names.length > 1) { made.pick = global.JSDrawV1.choices('무엇을 볼지', names.map(function(name) { return [name, name]; }), function(name) { chosen = name; picked = null; mark(); made.paint(); }); made.append(made.pick); }
      chart(made, ''); made.svg.setAttribute('role', 'group'); made.append(node('p'));
    }, true);
    function mark() { cards.forEach(function(card) { card.toggleAttribute('data-nv-picked', !!picked && picked.card === card); }); }
    function choose(point, scroll) { picked = point; mark(); box.paint(); if (scroll && point && point.card) point.card.scrollIntoView({block: 'nearest', behavior: P.moves() ? 'smooth' : 'auto'}); }
    box.paint = function() {
      var wide = box.wide = box.svg.clientWidth, points = found[chosen]; if (!wide) return; if (box.pick) box.pick.show(chosen); box.svg.setAttribute('aria-label', chosen + '가 바뀐 기록');
      var prices = points.map(function(one) { return one.price; }), high = Math.max.apply(null, prices), low = Math.min.apply(null, prices), last = points.length - 1, line = '';
      function x(index) { return 40 + index * (wide - 80) / last; } function y(price) { return high === low ? 60 : 30 + (high - price) / (high - low) * 66; }
      points.forEach(function(one, index) { line += index ? 'H' + x(index) + 'V' + y(one.price) : 'M' + x(0) + ' ' + y(one.price); });
      box.svg.setAttribute('viewBox', '0 0 ' + wide + ' 150'); box.svg.style.setProperty('height', '150px');
      box.svg.innerHTML = '<path d="' + line + 'V124H' + x(0) + 'Z" fill="#dfe7e1"/><path d="' + line + '" fill="none" stroke="#0c6752" stroke-width="4"/>' + points.map(function(one, index) {
        var on = picked === one; return '<g' + (one.card ? ' role="button" tabindex="0" data-at="' + index + '" aria-pressed="' + on + '" aria-label="' + one.day + ' ' + esc(won(one.price)) + '"' : '') + '><circle cx="' + x(index) + '" cy="' + y(one.price) + '" r="22" fill="transparent"/><circle cx="' + x(index) + '" cy="' + y(one.price) + '" r="' + (on ? 10 : 6) + '" fill="' + (on ? '#ffcd2e' : '#fff') + '" stroke="#143d34" stroke-width="3"/></g><text class="nv-spot" text-anchor="middle" x="' + x(index) + '" y="' + (y(one.price) - 14) + '">' + esc(won(one.price).replace(/원$/, '')) + '</text><text text-anchor="middle" x="' + x(index) + '" y="144">' + one.day + '</text>'; }).join('');
      set(box, 'p', picked ? picked.day + '에 ' + chosen + (picked.before == null ? '' : ' ' + won(picked.before) + '에서') + ' ' + won(picked.price) + '으로 바뀌었습니다.' : '점을 누르면 아래에서 그 기록을 찾아 줍니다.');
    };
    box.svg.addEventListener('click', function(event) { var one = event.target.closest('[data-at]'); if (one) choose(found[chosen][one.dataset.at], true); });
    box.svg.addEventListener('keydown', function(event) { var one = event.target.closest('[data-at]'); if (one && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); choose(found[chosen][one.dataset.at], true); } });
    cards.forEach(function(card) { card.onclick = function() { var name = found[chosen].some(function(one) { return one.card === card; }) ? chosen : names.find(function(other) { return found[other].some(function(one) { return one.card === card; }); }); if (!name) return; chosen = name; choose(found[name].find(function(one) { return one.card === card; })); }; });
    box.paint();
  }

  // ---- The same listing or not: equal values are green, different ones orange ----
  function compare(panel) {
    var fresh = Array.from(panel.querySelectorAll('.review-item-compact')), ticked = fresh.filter(function(one) { var box = one.querySelector('input'); return box && box.checked; }), kept = Array.from(panel.querySelectorAll('.review-candidate-compact')), any = false;
    function cells(card) { return Array.from(card.querySelectorAll('.review-rental-values > span')); }
    function values(cards) { return cards.map(function(card) { return cells(card).map(function(one) { return number(one.textContent.replace(one.querySelector('b').textContent, '')); }); }); }
    var here = values(ticked.length ? ticked : fresh), there = values(kept);
    function mark(cards, other) { cards.forEach(function(card) { cells(card).forEach(function(cell, at) {
      var mine = values([card])[0][at], seen = other.map(function(one) { return one[at]; }).filter(function(one) { return one != null; }), state = mine == null || !seen.length ? '' : seen.every(function(one) { return one === mine; }) ? 'same' : seen.indexOf(mine) < 0 ? 'other' : '';
      if (state) { any = true; cell.dataset.nvMatch = state; } else cell.removeAttribute('data-nv-match');
    }); }); }
    mark(kept, here); mark(fresh, there); var actions = panel.querySelector('.review-action-buttons'), key = panel.querySelector('.nv-match-key'); if (!actions || !any) { if (key) key.remove(); return; }
    if (!key) { key = node('p', 'nv-match-key'); key.innerHTML = '<span data-nv-match="same">같은 값</span><span data-nv-match="other">다른 값</span>'; actions.before(key); }
    var groups = panel.querySelectorAll('.review-group-button:not([hidden])').length, left = panel.querySelector('.nv-left'); if (!left) { left = node('b', 'nv-left'); key.append(left); }
    if (left.textContent !== '남은 주소 ' + plain(groups) + '곳') left.textContent = '남은 주소 ' + plain(groups) + '곳'; if (panel.nvLeft > groups) P.flash(left, 'data-nv-counted', 420); panel.nvLeft = groups;
  }
  // The two sides come together or part while the answer is on its way.
  var deciding = '';
  document.addEventListener('click', function(event) {
    var one = event.target.closest && event.target.closest('#operationsReviewsPanel .review-action-buttons button, #reviewDecisionConfirm'); if (!one) return;
    if (one.id !== 'reviewDecisionConfirm') { deciding = one.classList.contains('merge') ? 'merge' : one.classList.contains('create') ? 'create' : ''; return; }
    var panel = document.getElementById('operationsReviewsPanel'); if (!deciding || !panel || !P.moves()) return; panel.setAttribute('data-nv-deciding', deciding); deciding = ''; global.setTimeout(function() { panel.removeAttribute('data-nv-deciding'); }, 900);
  }, true);

  // ---- What became of the advertisements a collector brought ----
  var ENDS = {'신규통합매물': ['새 매물', '#0c6752', '처음 보는 매물이라 새로 올렸습니다.'], '통합·갱신': ['합치거나 바뀐 것', '#7fb5a3', '이미 있는 매물에 광고를 더하거나 바뀐 금액을 고쳤습니다.'], '변경·통합': ['합치거나 바뀐 것', '#7fb5a3', '이미 있는 매물에 광고를 더하거나 바뀐 금액을 고쳤습니다.'], '기존 동일': ['그대로인 광고', '#cddcc9', '전에 모은 것과 같아서 손대지 않았습니다.'], '중복': ['겹친 광고', '#94a59b', '같은 광고가 두 번 들어와 하나만 남겼습니다.'], '검증': ['골라야 할 것', '#ffcd2e', '같은 매물인지 사람이 골라야 합니다. 매물검증에서 볼 수 있습니다.'], '주소 보류': ['주소를 못 찾은 광고', '#f08e54', '정확한 주소가 없어 지도에 올리지 않았습니다.'], '필수정보 제외': ['정보가 모자란 것', '#d9b13b', '꼭 있어야 할 내용이 빠져 있어 넣지 않았습니다.'], '조회·저장 실패': ['실패한 것', '#ab2f17', '읽거나 저장하지 못했습니다. 다음 수집에서 다시 봅니다.']};
  function outcome(card) {
    var grid = card.querySelector('.collection-result-grid'), rows = []; if (!grid || card.querySelector('.nv-outcome')) return;
    grid.querySelectorAll(':scope > div').forEach(function(cell) { var small = cell.querySelector('small'), end = small && ENDS[small.textContent], value = end && number(cell.querySelector('b').textContent); if (value > 0) rows.push(end.concat(value)); }); if (rows.length < 2) return;
    var all = rows.reduce(function(sum, one) { return sum + one[3]; }, 0), box = node('div', 'nv-outcome'); box.append(node('h4', '', '모은 광고가 어떻게 됐나요?'));
    var bar = node('div', 'nv-outcome-bar'); bar.innerHTML = rows.map(function(one, index) { return '<i data-at="' + index + '" style="--c:' + one[1] + ';--g:' + one[3] / all + '"></i>'; }).join(''); bar.setAttribute('aria-hidden', 'true');
    var keys = node('div', 'nv-outcome-keys'); keys.innerHTML = rows.map(function(one, index) { return '<button type="button" data-at="' + index + '" aria-pressed="false" style="--c:' + one[1] + '">' + one[0] + ' <b>' + plain(one[3]) + '</b></button>'; }).join('');
    var told = node('p', '', '색을 누르면 무슨 뜻인지 나옵니다.'); told.setAttribute('aria-live', 'polite'); box.append(bar, keys, told);
    press(box, '[data-at]', 'data-at', function(at) { var on = keys.children[at].getAttribute('aria-pressed') !== 'true'; box.toggleAttribute('data-picked', on); [bar, keys].forEach(function(part) { Array.from(part.children).forEach(function(one) { var mine = on && one.dataset.at === at; one.toggleAttribute('data-on', mine); if (part === keys) one.setAttribute('aria-pressed', String(mine)); }); }); told.textContent = on ? rows[at][0] + ' ' + plain(rows[at][3]) + '건. ' + rows[at][2] : '색을 누르면 무슨 뜻인지 나옵니다.'; });
    grid.after(box);
  }

  // ---- One day on the map of Daejeon ----
  var PLACES = {'유성구': ['M20 90 110 20 190 40 185 110 150 150 150 210 90 250 40 200Z', 100, 138], '서구': ['M150 150 185 110 215 165 195 210 205 290 160 345 110 310 90 250 150 210Z', 153, 268], '중구': ['M215 165 262 200 285 270 250 330 205 290 195 210Z', 239, 252], '동구': ['M270 140 300 70 375 100 385 230 330 330 285 270 262 200 215 165Z', 324, 194], '대덕구': ['M190 40 270 10 300 70 270 140 215 165 185 110Z', 240, 92]};
  var SEEN = {done: '다 봄', part: '덜 본 곳 있음', one: '한 곳만 봄', none: '기록 없음'}, picked = '';
  function day(box, rows, words) {
    var table = box.querySelector('.nv-day-seen'); if (!table || box.querySelector('.nv-town') || !rows[0][1].every(function(one) { return PLACES[one[0]]; })) return;
    var town = node('div', 'nv-town'), side = node('div', 'nv-town-side'), states = {}; side.setAttribute('aria-live', 'polite');
    rows[0][1].forEach(function(one, at) { var all = rows.map(function(row) { return words[row[1][at][1]]; }), done = all.filter(function(word) { return word[1] === 'done'; }).length; states[one[0]] = {all: all, state: all.some(function(word) { return word[1] === 'part'; }) ? 'part' : done === all.length ? 'done' : done ? 'one' : 'none'}; });
    town.innerHTML = '<svg viewBox="12 2 382 350" role="group" aria-label="구를 누르면 그날 기록이 나옵니다">' + Object.keys(PLACES).filter(function(name) { return states[name]; }).map(function(name) { var at = PLACES[name]; return '<g role="button" tabindex="0" data-town="' + name + '" data-state="' + states[name].state + '" aria-label="' + name + ', ' + SEEN[states[name].state] + '"><path d="' + at[0] + '"/><text x="' + at[1] + '" y="' + at[2] + '" text-anchor="middle">' + name + '</text></g>'; }).join('') + '<path class="nv-town-ring"/></svg>'; town.append(side);
    var items = status && status.daySummary && Array.isArray(status.daySummary.items) ? status.daySummary.items : [];
    function show(name) {
      picked = name; town.querySelectorAll('[data-town]').forEach(function(one) { one.setAttribute('aria-pressed', String(one.dataset.town === name)); }); town.querySelector('.nv-town-ring').setAttribute('d', name ? PLACES[name][0] : ''); if (!name) { side.innerHTML = '<p>구를 누르면 그날 무엇을 봤는지 나옵니다.</p><ul>' + ['done', 'one', 'part', 'none'].map(function(state) { return '<li data-state="' + state + '">' + SEEN[state] + '</li>'; }).join('') + '</ul>'; return; }
      side.innerHTML = '<h4>' + name + '</h4>' + rows.map(function(row, at) {
        var runs = items.filter(function(one) { return one.source === row[0] && String(one.scope || '').indexOf(name) >= 0; }), made = runs.reduce(function(sum, one) { return sum + (Number(one.created) || 0); }, 0), found = runs.filter(function(one) { return one.foundKnown !== false && Number.isFinite(Number(one.found)); }).reduce(function(sum, one) { return sum + Number(one.found); }, 0);
        return '<p><b>' + esc(row[0]) + '</b> ' + states[name].all[at][0] + (runs.length ? '<br>' + (found ? '살펴본 광고 ' + plain(found) + '건, ' : '') + '새 매물 ' + plain(made) + '건' : '') + '</p>'; }).join('');
    }
    press(town, '[data-town]', 'data-town', function(name) { show(name === picked ? '' : name); }); town.addEventListener('keydown', function(event) { var one = event.target.closest('[data-town]'); if (one && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); show(one.dataset.town === picked ? '' : one.dataset.town); } });
    table.before(town); show(states[picked] ? picked : ''); week(box, town);
  }

  // ---- New listings of the last seven days, by the rule of the page: the latest run of each place ----
  function seoul(value) { var time = new Date(value).getTime(); return Number.isFinite(time) ? new Date(time + 324e5).toISOString().slice(0, 10) : ''; }
  function source(name) { return /^naver$/i.test(name) ? '네이버' : /^(daangn|karrot)$/i.test(name) ? '당근' : /^gongsil/i.test(name) ? '공실박스' : String(name || ''); }
  function made(rows, only, trade) {
    var last = {}, days = {};
    rows.forEach(function(row) {
      var name = source(row.source), sale = row.tradeType === 'sale' ? 'sale' : 'lease', at = seoul(row.startedAt || row.finishedAt); if (!at || only && name !== only || trade && sale !== trade) return;
      var scope = String(row.note || row.scope || ''), district = Object.keys(PLACES).find(function(one) { return scope.indexOf(one) >= 0; }), key = [at, name, sale, row.presenceScopeKey || (district && /전체|완전수집/.test(scope) ? district : scope)].join('|'), stamp = [row.startedAt, row.finishedAt || row.updatedAt, row.sessionId].join('|');
      if (!last[key] || stamp > last[key].stamp) last[key] = {stamp: stamp, day: at, many: Number(row.created) || 0};
    });
    Object.keys(last).forEach(function(key) { var one = last[key]; days[one.day] = (days[one.day] || 0) + one.many; }); return days;
  }
  function week(box, near) {
    var sum = status && status.daySummary, rows = status && status.sessions; if (!sum || !sum.date || !Array.isArray(rows) || !rows.length || !sum.totals) return;
    var days = made(rows, asked.source, asked.tradeType), names = ['일', '월', '화', '수', '목', '금', '토'], end = Date.parse(sum.date + 'T00:00:00Z'), list, oldest = rows.reduce(function(low, one) { var at = seoul(one.startedAt); return at && (!low || at < low) ? at : low; }, '');
    // The number of the chosen day must be the one the page itself says.
    if ((days[sum.date] || 0) !== Number(sum.totals.created)) return;
    list = Array.from({length: 7}, function(_, index) { var at = new Date(end - (6 - index) * 864e5), key = at.toISOString().slice(0, 10); return {key: key, name: names[at.getUTCDay()], said: at.getUTCMonth() + 1 + '월 ' + at.getUTCDate() + '일', many: days[key], known: !(status.historyTruncated && key <= oldest)}; });
    if (list.some(function(one) { return !one.known; })) return;
    var most = Math.max.apply(null, list.map(function(one) { return one.many || 0; }).concat(1)), graph = slot(near, 'week', '일주일 동안 새 매물', function(made) {
      var bars = node('div', 'nv-week'); bars.setAttribute('role', 'group'); bars.setAttribute('aria-label', '날짜별 새 매물'); made.append(bars, node('p')); made.querySelector('p').setAttribute('aria-live', 'polite');
      press(bars, 'button', 'data-at', function(at) { made.show(Number(at)); });
    }), bars = graph.querySelector('.nv-week');
    bars.innerHTML = list.map(function(one, index) { return '<button type="button" data-at="' + index + '"' + (one.many ? '' : ' data-none') + ' style="--h:' + (one.many || 0) / most * 100 + '%;--n:' + index + '" aria-label="' + one.said + ' ' + (one.many == null ? '기록 없음' : plain(one.many) + '건') + '"><b>' + (one.many == null ? '없음' : plain(one.many)) + '</b><i><u></u></i><span>' + one.name + '</span></button>'; }).join('');
    graph.show = function(at) {
      var one = list[at], before = list[at - 1], gap = before && one.many != null && before.many != null ? one.many - before.many : null; Array.from(bars.children).forEach(function(bar, index) { bar.setAttribute('aria-pressed', String(index === at)); });
      set(graph, 'p', one.said + (one.many == null ? '에는 수집한 기록이 없습니다.' : ' 새 매물 ' + plain(one.many) + '건' + (!one.many ? '입니다. 수집이 제대로 됐는지 아래 기록을 봐 주세요.' : gap == null ? '입니다.' : gap ? ', 전날보다 ' + plain(Math.abs(gap)) + '건 ' + (gap > 0 ? '많습니다.' : '적습니다.') : ', 전날과 같습니다.')));
    };
    graph.show(6);
  }

  // ---- Where the advertisements are ----
  var TINT = {'네이버': '#0c6752', '당근': '#f08e54', '공실박스': '#ffcd2e'};
  function shares(box, list) {
    var rows = list.map(function(one) { return [one.source, Number(one.active) || 0]; }).filter(function(one) { return one[1] > 0; }), all = rows.reduce(function(sum, one) { return sum + one[1]; }, 0); if (!all) return false;
    box.innerHTML = '<div class="nv-outcome-bar" aria-hidden="true">' + rows.map(function(one) { return '<i style="--c:' + (TINT[one[0]] || '#94a59b') + ';--g:' + one[1] / all + '"></i>'; }).join('') + '</div><p>' + rows.map(function(one) { return '<span style="--c:' + (TINT[one[0]] || '#94a59b') + '">' + esc(one[0]) + ' <b>' + plain(one[1]) + '</b> (' + Math.round(one[1] / all * 100) + '%)</span>'; }).join('') + '</p>'; return true;
  }
  function sources(panel) {
    var bar = Array.from(panel.querySelectorAll('.collection-toolbar')).find(function(one) { return one.querySelector('strong').textContent === '수집원본 최신상태'; }); if (!bar || !status || !Array.isArray(status.sources) || panel.querySelector('.nv-where')) return;
    var box = node('div', 'nv-where'); if (shares(box, status.sources)) { box.prepend(node('h4', '', '지금 올라와 있는 광고')); bar.after(box); }
  }

  // ---- The first page: a ring for what is left today, and where the advertisements are ----
  function account() { return String(global.JSAuthenticatedAccountEmail || '').trim().toLowerCase(); }
  // What stood there at the first look of the day; what is added later raises it.
  function started(name, now) {
    var key = 'nv-today:' + account(), today = seoul(Date.now()), kept = null; try { kept = JSON.parse(global.localStorage.getItem(key) || 'null'); } catch (_) { /* Counted from now. */ }
    if (!kept || kept.day !== today) kept = {day: today, first: {}, last: {}};
    var first = kept.first[name], last = kept.last[name]; first = first == null ? now : now > last ? first + now - last : first; kept.first[name] = Math.max(first, now); kept.last[name] = now; try { global.localStorage.setItem(key, JSON.stringify(kept)); } catch (_) { /* It stays for this look only. */ } return kept.first[name];
  }
  function today(panel) {
    var cards = {}; panel.querySelectorAll('.operations-stat-card').forEach(function(card) { cards[card.querySelector('span').textContent] = card; }); if (!cards['검증 대기'] || panel.querySelector('.nv-today')) return;
    var gone = cards['거래확인 후보'], jobs = [['검증 대기', '같은 매물인지 볼 것'], ['거래확인 후보', '거래된 것 같은 매물']].filter(function(job) { return cards[job[0]] && (job[0] !== '거래확인 후보' || /^전체/.test(gone.querySelector('small').textContent)); }).map(function(job) { var left = number(cards[job[0]].querySelector('strong').textContent) || 0; return {name: job[1], card: cards[job[0]], left: left, first: started(job[0], left)}; });
    var box = node('div', 'nv-graph nv-today'); box.dataset.graph = 'today'; box.innerHTML = '<h4>오늘 확인할 일</h4><div>' + jobs.map(function(job, index) {
      var done = job.first - job.left, part = job.left ? job.first ? done / job.first : 0 : 1;
      return '<button type="button" data-job="' + index + '"' + (job.left ? '' : ' data-done') + '><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26"/><circle class="nv-ring-on" cx="32" cy="32" r="26" pathLength="100" style="--at:' + part * 100 + '"/>' + (job.left ? '' : '<path d="m21 33 8 8 15-17"/>') + '</svg><span><b>' + job.name + '</b><strong>' + (job.left ? plain(job.left) + '건 남음' : '다 봤습니다') + '</strong><small>' + (done > 0 ? '오늘 ' + plain(done) + '건 줄었습니다' : job.left ? '줄어드는 만큼 동그라미가 찹니다' : '새로 생기면 알려 드립니다') + '</small></span></button>'; }).join('') + '</div>';
    press(box, '[data-job]', 'data-job', function(at) { jobs[at].card.click(); }); panel.prepend(box);
    jobs.forEach(function(job) { job.card.setAttribute('data-nv-asked', ''); }); var grid = panel.querySelector('.operations-stat-grid'), todo = panel.querySelectorAll('[data-nv-todo]'); if (grid && Array.from(todo).every(function(card) { return card.hasAttribute('data-nv-asked'); })) grid.setAttribute('data-nv-asked', '');
    var ads = cards['수집 원본']; if (!ads || ads.querySelector('.nv-where')) return; var where = node('div', 'nv-where'), ask = node('button', '', '어디 광고인지 보기'); ask.type = 'button'; ads.append(where);
    if (status && Array.isArray(status.sources) && shares(where, status.sources)) return; where.append(ask);
    ask.addEventListener('click', function() {
      ask.disabled = true; ask.textContent = '불러오는 중';
      global.JSDataAccessV6.read('collectionStatus', {}, {errorMessage: '광고 수를 불러오지 못했습니다.'}).then(function(data) { status = status || data; if (!shares(where, data.sources || [])) where.textContent = '올라와 있는 광고가 없습니다.'; }, function() { ask.disabled = false; ask.textContent = '불러오지 못했습니다. 다시 보기'; });
    });
  }

  // ---- What each role may do, as the server decides it (canEdit, canManageUsers, the restoring of records) ----
  var CAN = ['매물 보기', '매물 고치기', '되돌리기', '사람 추가'], MAY = {owner: 4, admin: 4, member: 2, viewer: 1};
  function rights(place, role) {
    var list = place.querySelector(':scope > .nv-can'); if (!list) { list = node('ul', 'nv-can'); list.setAttribute('aria-label', '할 수 있는 일'); place.append(list); } if (list.dataset.role === role) return; list.dataset.role = role; list.hidden = !MAY[role];
    list.innerHTML = CAN.map(function(name, index) { var on = index < MAY[role]; return '<li' + (on ? ' data-on' : '') + '>' + name + '<span>' + (on ? ' 됨' : ' 안 됨') + '</span></li>'; }).join('');
  }

  // ---- Who changed it ----
  var PEOPLE = ['#0c6752', '#c4561f', '#3f6fa3', '#8a5aa8', '#a07b00', '#b23a62'], only = '';
  function people(panel) {
    var cards = Array.from(panel.querySelectorAll('.operations-history-card-v1')), names = [], bar = panel.querySelector('.nv-people-bar'); cards.forEach(function(card) { var who = card.querySelector('.operations-history-meta-v1 span'), name = who.dataset.word || who.textContent; card.dataset.nvWho = name; if (names.indexOf(name) < 0) names.push(name); }); names.sort();
    var persons = names.filter(function(name) { return name !== '자동 처리'; }), tint = {}; persons.forEach(function(name, index) { tint[name] = PEOPLE[index % PEOPLE.length]; }); if (names.length < 2) { if (bar) bar.remove(); only = ''; }
    if (names.indexOf(only) < 0) only = '';
    function show() { cards.forEach(function(card) { card.toggleAttribute('data-nv-dim', !!only && card.dataset.nvWho !== only); }); if (bar) bar.querySelectorAll('button').forEach(function(one) { one.setAttribute('aria-pressed', String(one.dataset.who === only)); }); }
    cards.forEach(function(card) { card.style.setProperty('--who', tint[card.dataset.nvWho] || '#94a59b'); });
    if (names.length > 1) {
      if (!bar) { bar = node('div', 'nv-people-bar'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '고친 사람'); cards[0].parentNode.insertBefore(bar, cards[0].previousElementSibling && cards[0].previousElementSibling.classList.contains('nv-day') ? cards[0].previousElementSibling : cards[0]); }
      // The page is watched: it is written only when it says something else.
      if (bar.nvNames !== names.join('|')) bar.innerHTML = names.map(function(name) { return '<button type="button" data-who="' + esc(name) + '" style="--who:' + (tint[name] || '#94a59b') + '">' + esc(name) + '</button>'; }).join(''); bar.nvNames = names.join('|'); bar.onclick = function(event) { var one = event.target.closest('[data-who]'); if (one) { only = only === one.dataset.who ? '' : one.dataset.who; show(); } };
    }
    show();
  }

  // ---- Looking at an advertisement: which step comes now ----
  function steps(form) {
    if (form.querySelector('.nv-hold-steps')) return; var list = node('ol', 'nv-steps nv-hold-steps'), opened = false, names = ['광고 열기', '금액 적기', '확인한 내용', '마지막 확인']; list.innerHTML = names.map(function(name) { return '<li>' + name + '</li>'; }).join(''); form.querySelector('.nv-hold-now').after(list);
    function given(field) { return field.value.trim() !== ''; }
    function tell() {
      var done = [opened, given(form.elements.deposit) && given(form.elements.monthlyRent), form.elements.note.value.trim().length >= 12, form.elements.confirmed.checked], now = done.indexOf(false);
      Array.from(list.children).forEach(function(one, index) { one.toggleAttribute('data-done', done[index]); one.toggleAttribute('data-now', index === now); if (index === now) one.setAttribute('aria-current', 'step'); else one.removeAttribute('aria-current'); }); form.toggleAttribute('data-nv-ready', now < 0);
    }
    form.addEventListener('click', function(event) { if (event.target.closest('.nv-hold-open') && form.elements.sourceUrl.value) { opened = true; tell(); } }); ['input', 'change'].forEach(function(name) { form.addEventListener(name, tell); }); tell();
  }

  (function start(tried) { var panel = document.getElementById('operationsDashboardPanel'); if (!panel) { if (tried < 150) global.setTimeout(function() { start(tried + 1); }, 100); return; } new MutationObserver(function() { today(panel); }).observe(panel, {childList: true}); today(panel); })(0);
  global.JSOfficeV1 = {keep: keep, timeline: timeline, compare: compare, outcome: outcome, day: day, sources: sources, rights: rights, people: people, steps: steps, made: made};
})(window);
