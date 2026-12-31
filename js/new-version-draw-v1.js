/* More drawings for the calculators of /new, called by js/new-version-graph-v1.js
 * with the numbers a window has just worked out. What was typed or saved is
 * never changed here: fields and handles of this file only answer "what if". */
(function(global) {
  'use strict';
  if (!global.document || document.documentElement.dataset.ui !== 'new' || global.JSDrawV1 || !global.JSGraphV1) return;
  var P = global.JSGraphV1.parts, node = P.node, set = P.set, slot = P.slot, slide = P.slide, range = P.range, won = P.won, about = P.about, percent = P.percent, plain = P.plain, esc = P.esc;
  function pos(value) { return Math.max(0, Number(value) || 0); }
  function short(value) { return value >= 10000 ? (Math.round(value / 1000) / 10).toLocaleString('ko-KR') + '억' : plain(value) + '만'; }
  // Fields of a drawing must not reach the window they stand in: it would calculate, or be sent, anew.
  function field(label, unit, hint, changed) {
    var made = node('label', 'nv-ask'); made.innerHTML = '<span>' + label + '</span><span><input type="text" inputmode="decimal" autocomplete="off" placeholder="' + (hint || '') + '"><em>' + unit + '</em></span>'; made.input = made.querySelector('input');
    ['input', 'change', 'keydown', 'keyup', 'keypress'].forEach(function(name) { made.input.addEventListener(name, function(event) { if (event.key === 'Escape' || event.key === 'Tab') return; event.stopPropagation(); if (event.key === 'Enter') event.preventDefault(); if (name === 'input') changed(); }); });
    return made;
  }
  // Blank is null, what cannot be read is marked and gives NaN.
  function read(made) { var text = made.input.value.trim(), value = text ? global.JSPurchaseReviewV1.amount(text) : null, wrong = !!text && value == null; made.toggleAttribute('data-wrong', wrong); made.input.toggleAttribute('aria-invalid', wrong); return wrong ? NaN : value; }
  function choices(label, list, picked) {
    var box = node('div', 'nv-pick'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
    box.innerHTML = list.map(function(one) { return '<button type="button" data-pick="' + one[0] + '">' + one[1] + '</button>'; }).join('');
    box.addEventListener('click', function(event) { var one = event.target.closest('[data-pick]'); if (one) picked(one.dataset.pick); });
    box.show = function(value) { box.querySelectorAll('button').forEach(function(one) { one.setAttribute('aria-pressed', String(one.dataset.pick === value)); }); }; return box;
  }

  // ---- Inheritance: the share of each, how long ago a gift was, the stairs of the rates ----
  var PERSON = '<svg viewBox="0 0 40 46" aria-hidden="true"><circle cx="20" cy="12" r="10"/><path d="M2 46C2 30 10 25 20 25S38 30 38 46Z"/></svg>', STEPS = [[10000, 10, '1억까지'], [50000, 20, '5억까지'], [100000, 30, '10억까지'], [300000, 40, '30억까지'], [Infinity, 50, '30억 넘는 돈']];
  function family(dialog, who) {
    var box = slot(dialog.querySelector('.nv-estate-family'), 'family', '재산을 나누는 기본 몫', function(made) { var row = node('div', 'nv-people'); made.append(row, node('p')); });
    var kids = Math.max(0, Math.floor(who.children || 0)), spouse = !!who.spouse, whole = (spouse ? 3 : 0) + kids * 2, row = box.querySelector('.nv-people'), key = kids + ':' + spouse; box.hidden = !whole; if (!whole || box.key === key) return; box.key = key;
    function figure(name, part, wide) { var share = part / whole * 100, over = part === whole ? '전부' : kids && !spouse ? '1/' + kids : part + '/' + whole; return '<div style="--grow:' + part + '"' + (wide ? ' data-spouse' : '') + '>' + PERSON + '<b>' + name + '</b><strong>' + over + '</strong><small>' + percent(Math.round(share * 10) / 10) + '</small></div>'; }
    var list = spouse ? [figure('배우자', 3, true)] : [], index; if (kids > 6) list.push(figure('자녀 ' + kids + '명 각각', 2)); else for (index = 0; index < kids; index++) list.push(figure(kids > 1 ? '자녀 ' + (index + 1) : '자녀', 2));
    row.innerHTML = list.join(''); set(box, 'p', (spouse && kids ? '배우자가 자녀 한 명보다 반을 더 받습니다. ' : '') + '법에 정한 기본 몫입니다. 유언이나 가족의 합의로 다르게 나눌 수 있습니다.');
  }
  function stairs(dialog, now) {
    var box = slot(dialog.querySelector('[data-estate-out="years"]'), 'stairs', '세금은 계단처럼 붙습니다', function(made) { made.append(node('div', 'nv-stairs'), node('p')); }, true);
    box.hidden = !now || !(now.full > 0); if (box.hidden) return;
    var row = box.querySelector('.nv-stairs'), from = 0;
    if (!row.childElementCount) row.innerHTML = STEPS.map(function(one, index) { return '<div style="--h:' + (index + 1) * 20 + '%;--n:' + index + '"><b></b><i><u></u></i><span>' + one[1] + '%</span><small>' + one[2] + '</small></div>'; }).join('');
    STEPS.forEach(function(one, index) {
      var part = pos(Math.min(now.base, one[0]) - from), room = one[0] === Infinity ? Math.max(part, 1) : one[0] - from, cell = row.children[index]; from = one[0];
      set(cell, 'b', part ? short(part * one[1] / 100) : ''); cell.toggleAttribute('data-off', !part); cell.style.setProperty('--w', part / room * 100 + '%');
    });
    set(box, 'p', '공제를 빼고 남은 ' + won(now.base) + '을 아래 칸부터 채우고, 칸마다 다른 세율을 매깁니다. 다 더하면 ' + about(now.full) + (now.full - now.tax >= 1 ? '이고, 신고 공제' + (now.paid ? '와 증여 때 낸 세금' : '') + '를 빼면 ' + about(now.tax) : '') + '입니다.');
  }
  function gift(dialog, see) {
    var box = slot(dialog.querySelector('[data-estate-out="giftTold"]'), 'gift', '증여하고 몇 년 뒤면 빠지나요?', function(made) {
      var line = node('div', 'nv-tenyears'); line.setAttribute('aria-hidden', 'true'); line.innerHTML = Array.from({length: 15}, function() { return '<i></i>'; }).join('') + '<b>10년</b>'; made.at = 0; made.append(line);
      slide(made, '증여하고 지난 햇수', function(value) { made.at = value; made.draw(); }); made.append(node('strong'), node('p'));
    });
    var give = see.typed.give; box.hidden = !see.now || !see.who.children || !(give > 0) || give > see.all.real; if (box.hidden) return;
    var got = global.JSEstateCalculatorV1.gifted(see.who, see.all, give);
    box.draw = function() {
      var at = box.at, free = at > 10; range(box, 0, 15, 1, at); box.slide.setAttribute('aria-valuetext', '증여하고 ' + at + '년');
      box.querySelectorAll('.nv-tenyears i').forEach(function(one, index) { one.toggleAttribute('data-on', index < at); }); box.toggleAttribute('data-free', free);
      set(box, 'strong', !at ? '준 해에 상속이 시작되면 ' + won(give) + '을 다시 더합니다' : free ? '증여하고 ' + at + '년, 준 재산은 상속세에서 빠집니다' : '증여하고 ' + at + '년, 아직 상속재산에 더합니다' + (at < 10 ? ' (' + (10 - at) + '년 남음)' : ' (10년이 넘어야 빠집니다)'));
      set(box, 'p', '이때 세금 합계는 ' + about(got.now + (free ? got.late : got.soon)) + '입니다. 자녀에게 준 재산은 10년, 손주나 사위·며느리에게 준 재산은 5년을 봅니다.');
    };
    box.draw();
  }
  function estate(dialog, see) { family(dialog, see.who); stairs(dialog, see.now); gift(dialog, see); }

  // ---- Lease: when a renewal may be asked for, and whether the deposit fits in the price of the house ----
  function before(end, months) { var made = new Date(end.getFullYear(), end.getMonth() - months, 1); made.setDate(Math.min(end.getDate(), new Date(made.getFullYear(), made.getMonth() + 1, 0).getDate())); return made; }
  function days(from, to) { return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 864e5); }
  function said(date) { return date.getFullYear() + '년 ' + (date.getMonth() + 1) + '월 ' + date.getDate() + '일'; }
  function renewal(dialog, see) {
    var gauge = dialog.querySelector('[data-graph="raise"]') || dialog.querySelector('[data-lease-out="raiseTold"]'), box = slot(gauge, 'renew', '재계약하자고 말할 수 있는 기간', function(made) {
      var label = node('label', 'nv-ask'); label.innerHTML = '<span>계약이 끝나는 날</span><span><input type="date" min="2000-01-01" max="2099-12-31"></span>'; made.input = label.querySelector('input');
      ['input', 'change'].forEach(function(name) { made.input.addEventListener(name, function(event) { event.stopPropagation(); made.draw(); }); });
      var line = node('div', 'nv-when'); line.setAttribute('aria-hidden', 'true'); line.innerHTML = '<i></i><b><em>오늘</em></b>'; var ends = node('div', 'nv-ends'); ends.innerHTML = '<span></span><span></span>'; made.append(label, line, ends, node('strong'), node('p'));
    }, !dialog.querySelector('[data-graph="raise"]'));
    var last = see.kind === 'home' ? 2 : 1;
    box.draw = function() {
      var parts = /^(\d{4})-(\d\d)-(\d\d)$/.exec(box.input.value), end = parts && new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])), line = box.querySelector('.nv-when'), ends = box.querySelector('.nv-ends'); line.hidden = ends.hidden = !end; box.removeAttribute('data-tone');
      set(box, 'p', see.kind === 'home' ? '주택 세입자는 계약이 끝나기 6개월 전부터 2개월 전까지 한 번 더 살겠다고 말할 수 있습니다. 그 말이 이 기간 안에 집주인에게 닿아야 합니다.' : '상가 세입자는 계약이 끝나기 6개월 전부터 1개월 전까지 계약을 이어 달라고 말할 수 있습니다. 그 말이 이 기간 안에 건물주에게 닿아야 합니다.');
      if (!end) { set(box, 'strong', ''); return; }
      var open = before(end, 6), close = before(end, last), start = before(end, 8), whole = days(start, end), now = new Date(), today = days(start, now);
      line.style.setProperty('--from', days(start, open) / whole * 100 + '%'); line.style.setProperty('--w', days(open, close) / whole * 100 + '%'); line.style.setProperty('--now', Math.max(0, Math.min(1, today / whole)) * 100 + '%'); line.toggleAttribute('data-now', today >= 0 && today <= whole);
      ends.children[0].textContent = said(open) + '부터'; ends.children[1].textContent = said(close) + '까지';
      var state = days(now, open) > 0 ? 'wait' : days(now, close) >= 0 ? 'now' : 'late'; box.dataset.tone = state;
      set(box, 'strong', state === 'wait' ? plain(days(now, open)) + '일 뒤부터 말할 수 있습니다' : state === 'now' ? '지금 말할 수 있습니다. ' + (days(now, close) ? plain(days(now, close)) + '일 남았습니다' : '오늘까지입니다') : '말할 수 있는 기간이 지났습니다');
    };
    box.draw();
  }
  function house(dialog, see) {
    var box = slot(dialog.querySelector('[data-lease-out="safeTold"]'), 'house', '보증금이 집값 안에 있나요?', function(made) {
      var pair = node('div', 'nv-asks'); made.price = field('집값', '만원', '예: 3억', function() { made.at = 100; made.draw(); }); made.loan = field('먼저 잡힌 대출', '만원', '없으면 비움', function() { made.draw(); }); pair.append(made.price, made.loan);
      made.at = 100; var pile = node('div', 'nv-house-pile'); pile.setAttribute('aria-hidden', 'true'); pile.innerHTML = '<i data-part="loan"></i><i data-part="deposit"></i><b></b>'; made.pile = pile;
      var ends = node('div', 'nv-ends nv-keys'); ends.innerHTML = '<span data-part="loan"></span><span data-part="deposit"></span><span data-part="price"></span>'; made.append(pair, pile, ends);
      slide(made, '집이 팔리는 값', function(value) { made.at = value; made.draw(); }); made.append(node('strong'), node('p'));
    });
    box.hidden = see.kind !== 'home'; if (box.hidden) return;
    var from = dialog.querySelector('[data-lease-from]'), source = from.hidden ? '' : from.textContent; if (source && box.source !== source) { box.price.input.value = box.loan.input.value = ''; box.at = 100; } box.source = source;
    box.draw = function() {
      var price = read(box.price), loan = read(box.loan), ready = price > 0 && !Number.isNaN(loan) && see.ready && see.deposit > 0, ends = box.querySelectorAll('.nv-keys span'); box.pile.hidden = ends[0].parentNode.hidden = box.slide.hidden = !ready; box.removeAttribute('data-tone');
      if (!ready) { set(box, 'strong', ''); set(box, 'p', Number.isNaN(price) || Number.isNaN(loan) ? '빨간 숫자를 다시 적어 주세요. 예: 2억5천' : !see.ready || !(see.deposit > 0) ? '위에 지금 보증금부터 넣어 주세요.' : '집값을 넣으면 대출과 보증금을 쌓아 견줘 봅니다. 대출은 등기부의 채권최고액을 적으면 됩니다.'); return; }
      loan = pos(loan); var sells = price * box.at / 100, sum = loan + see.deposit, most = Math.max(price, sum), short = Math.min(see.deposit, pos(sum - sells)); range(box, 50, 100, 1, box.at); box.slide.setAttribute('aria-valuetext', '집이 ' + won(sells) + '에 팔리면');
      box.pile.style.setProperty('--loan', loan / most * 100 + '%'); box.pile.style.setProperty('--deposit', see.deposit / most * 100 + '%'); box.pile.style.setProperty('--price', sells / most * 100 + '%'); box.dataset.tone = short ? 'short' : 'enough';
      ends[0].hidden = !loan; ends[0].textContent = '먼저 잡힌 대출 ' + won(loan); ends[1].textContent = '보증금 ' + won(see.deposit); ends[2].textContent = (box.at === 100 ? '집값 ' : '팔리는 값 ') + won(sells);
      set(box, 'strong', short ? '보증금 ' + won(short) + '이 집값 밖에 있습니다' : '보증금이 집값 안에 있습니다');
      set(box, 'p', (box.at === 100 ? '대출과 보증금을 더하면 집값의 ' + percent(Math.round(sum / price * 1000) / 10) + '입니다. 손잡이를 왼쪽으로 밀면 집이 더 싸게 팔릴 때를 볼 수 있습니다.' : '집이 지금 값의 ' + box.at + '%인 ' + won(sells) + '에 팔릴 때입니다.' + (short ? ' 이만큼은 돌려받지 못할 수 있습니다.' : '')) + ' 밀린 세금이나 경매 비용은 넣지 않았습니다.');
    };
    box.draw();
  }
  function lease(dialog, see) { renewal(dialog, see); house(dialog, see); }

  // ---- Purchase: where the VAT falls, and two ways of paying back a loan ----
  function vat(panel, now) {
    var sum = panel.querySelector('[data-vat-sum]'), box = slot(sum, 'vat', '', function(made) { made.innerHTML = '<div class="nv-vat"><div data-part="land"><b></b><small></small><em>부가세 없음</em></div><div data-part="building"><b></b><small></small><em></em></div></div>'; }, true);
    box.hidden = !(now.price > 0) || !(now.vatBuilding > 0) || now.vatBuilding >= now.price; if (box.hidden) return;
    var mixed = now.who.kind === 'mixed', take = now.vatWay === 'take', share = now.vatBuilding / now.price, land = box.querySelector('[data-part="land"]'), house = box.querySelector('[data-part="building"]'); box.toggleAttribute('data-take', take); box.style.setProperty('--land', Math.max(.28, Math.min(.72, 1 - share))); box.style.setProperty('--house', Math.max(.28, Math.min(.72, share)));
    set(land, 'b', mixed ? '땅과 주택' : '땅'); set(land, 'small', won(now.price - now.vatBuilding)); set(house, 'b', mixed ? '상가 건물' : '건물'); set(house, 'small', won(now.vatBuilding)); set(house, 'em', take ? '부가세 없음' : '여기에만 10%');
  }
  function monthly(loan, rate, months) { var part = rate / 1200; return part ? loan * part / (1 - Math.pow(1 + part, -months)) : loan / months; }
  function owed(loan, rate, months, gone) { var part = rate / 1200; return gone >= months ? 0 : part ? loan * (Math.pow(1 + part, months) - Math.pow(1 + part, gone)) / (Math.pow(1 + part, months) - 1) : loan * (1 - gone / months); }
  function repay(panel, now) {
    var near = panel.querySelector('[data-graph="rate"]') || panel.querySelector('[data-share]').parentNode, box = slot(near, 'repay', '대출은 어떻게 갚을까요?', function(made) {
      made.way = 'only'; made.pick = choices('갚는 방법', [['only', '이자만'], ['both', '원금도 같이']], function(value) { made.way = value; made.draw(); });
      var bars = node('div', 'nv-owed'); bars.innerHTML = [0, 5, 10, 15, 20].map(function(year, index) { return '<div style="--n:' + index + '"><b></b><i><u></u></i><small>' + (year ? year + '년' : '지금') + '</small></div>'; }).join(''); made.append(made.pick, node('strong'), bars, node('p'));
    });
    box.hidden = !(now.loan > 0) || now.rate == null || !(now.rate >= 0); if (box.hidden) return;
    box.draw = function() {
      var both = box.way === 'both', month = both ? monthly(now.loan, now.rate, 240) : now.loan * now.rate / 1200, all = month * 240 - (both ? now.loan : 0); box.pick.show(box.way); set(box, 'strong', '한 달에 ' + won(month));
      Array.from(box.querySelector('.nv-owed').children).forEach(function(one, index) { var left = both ? owed(now.loan, now.rate, 240, index * 60) : now.loan; set(one, 'b', left < 1 ? '없음' : short(left)); one.style.setProperty('--h', left / now.loan * 100 + '%'); });
      set(box, 'p', '막대는 남은 대출입니다. ' + (both ? '20년 동안 매달 같은 돈을 내면 원금까지 다 갚습니다. ' : '이자만 내면 대출은 그대로 남습니다. ') + '20년 이자는 모두 ' + about(all) + '입니다. 위의 수익률은 이자만 낼 때입니다.');
    };
    box.draw();
  }
  var bought = null;
  function buy(panel, see) { vat(panel, see.now); repay(panel, see.now); bought = see.item ? {address: String(see.item.address || '').trim(), now: see.now, result: see.result, known: !see.wanted} : null; }

  // ---- The printed review: the money as a drawing, only when asked for ----
  function report(dialog) {
    var page = dialog.querySelector('.sale-single-report-v8'), note = dialog.querySelector('[data-report-include-note]'), head = page && page.querySelector(':scope > header'); if (!head || !note || dialog.querySelector('[data-nv-report-graph]')) return;
    var place = head.querySelector('p').textContent.trim(), money = bought && bought.address === place && bought.result.need > 0 && bought.now.price > 0 ? bought : null, label = node('label', '', ' '); label.innerHTML = '<input type="checkbox" data-nv-report-graph> 그래프도 넣기'; note.parentElement.after(label);
    var check = label.firstElementChild; if (!money) { check.disabled = true; label.append(node('small', '', '매입검토에 매매가를 넣으면 쓸 수 있습니다')); return; }
    check.addEventListener('change', function() {
      var old = page.querySelector('.nv-paper-graph'); if (old) old.remove(); if (!check.checked) return;
      var now = money.now, result = money.result, all = now.price + pos(result.tax), box = node('section', 'nv-paper-graph'), parts = [['대출', now.loan, '#f08e54'], ['내 돈', result.need, '#ffcd2e'], ['보증금', now.deposit, '#7fb5a3']].filter(function(one) { return one[1] > 0; });
      function bar(list) { var sum = list.reduce(function(total, one) { return total + one[1]; }, 0); return '<div class="nv-paper-bar">' + list.map(function(one) { return '<i style="--g:' + one[1] / sum + ';--c:' + one[2] + '"></i>'; }).join('') + '</div><p>' + list.map(function(one) { return '<span><i style="background:' + one[2] + '"></i>' + one[0] + ' <b>' + won(one[1]) + '</b></span>'; }).join('') + '</p>'; }
      box.innerHTML = '<h4>사는 데 드는 돈 ' + won(all) + '</h4>' + bar(parts);
      if (money.known && now.rent > 0 && result.net != null) box.innerHTML += '<h4>한 달에 남는 돈 ' + won(result.net) + '</h4>' + (result.net >= 0 ? bar([['남는 돈', result.net, '#0c6752'], ['대출 이자', pos(result.interest), '#f08e54'], ['비용과 공실', pos(now.rent - result.net - pos(result.interest)), '#94a59b']].filter(function(one) { return one[1] >= .5; })) : '<p>월세 ' + won(now.rent) + '으로 이자 ' + won(result.interest) + '과 비용을 다 내지 못합니다.</p>');
      box.innerHTML += '<small>매입검토에 넣은 숫자로 그렸습니다. 취득세를 넣은 금액입니다.</small>'; head.after(box);
    });
  }

  // ---- New building: one floor at a time, and the price of the land with the cost of building ----
  // 한국부동산원 건물신축단가표 2025년판, 용도별 평균 (원/㎡).
  var COST = {'근린생활시설(상가)': 1920997, '다가구주택': 2079879, '다세대주택': 2055379}, typed = {};
  function floor(out, floors, open, m2) {
    var box = out.querySelector('[data-graph="tower"]'), svg = box.querySelector('svg'), list = Array.from(svg.querySelectorAll('.nv-floor')), told = box.querySelector('p'), usual = told.textContent, most = Math.max.apply(null, floors); svg.removeAttribute('aria-hidden'); svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', '층을 누르면 넓이가 나옵니다'); told.setAttribute('aria-live', 'polite'); told.textContent = '층을 누르면 몇 평인지 나옵니다. ' + usual;
    function size(value) { return (value / m2).toLocaleString('ko-KR', {maximumFractionDigits: 1}) + '평'; }
    function show(index) {
      var on = !list[index].hasAttribute('data-out'); list.forEach(function(one, at) { one.toggleAttribute('data-out', on && at === index); one.setAttribute('aria-pressed', String(on && at === index)); });
      told.textContent = !on ? '층을 누르면 몇 평인지 나옵니다. ' + usual : open && !index && floors.length > 1 ? '1층은 기둥만 세우고 주차장으로 씁니다. 계단과 입구로 ' + size(floors[0]) + '을 씁니다.' : (index + 1) + '층은 ' + size(floors[index]) + '입니다.' + (floors[index] < most - 1 ? ' 가장 넓은 층은 ' + size(most) + '입니다.' : '');
    }
    list.forEach(function(one, index) { one.setAttribute('role', 'button'); one.setAttribute('tabindex', '0'); one.setAttribute('aria-pressed', 'false'); one.setAttribute('aria-label', (index + 1) + '층'); one.addEventListener('click', function() { show(index); }); one.addEventListener('keydown', function(event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); show(index); } }); });
  }
  function build(out, asked, main, open, land, m2) {
    var tower = out.querySelector('[data-graph="tower"]'), address = String(asked.address || '').trim(), unit = COST[asked.use] ? Math.round(COST[asked.use] * m2 / 10000) : 0, key = address + '|' + asked.use, size = Math.round((main.totalArea + (open ? Math.max.apply(null, main.floors) - main.floors[0] : 0)) / m2 * 10) / 10;
    var box = slot(tower, 'cost', '땅값에 공사비를 더하면', function(made) {
      var pair = node('div', 'nv-asks'); made.land = field('땅값', '만원', '예: 8억', function() { typed.land = [address, made.land.input.value]; made.draw(); }); made.area = field('짓는 넓이', '평', '', function() { made.draw(); }); made.per = field('1평 공사비', '만원', '받은 견적', function() { typed.per = [key, made.per.input.value]; made.draw(); }); pair.append(made.land, made.area, made.per);
      made.append(pair); slide(made, '1평 공사비를 바꿔 보기', function(value) { made.per.input.value = String(value); typed.per = [key, String(value)]; made.draw(); });
      var bar = node('div', 'nv-cost'); bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i data-part="land"></i><i data-part="build"></i>'; var keys = node('div', 'nv-ends nv-keys'); keys.innerHTML = '<span data-part="land"></span><span data-part="build"></span>'; made.append(node('strong'), bar, keys, node('p'), node('small'));
      made.land.input.value = typed.land && typed.land[0] === address ? typed.land[1] : land ? String(land) : ''; made.area.input.value = String(size); made.per.input.value = typed.per && typed.per[0] === key ? typed.per[1] : unit ? String(unit) : '';
    });
    box.draw = function() {
      var price = read(box.land), area = read(box.area), per = read(box.per), ready = area > 0 && per > 0 && !Number.isNaN(price), cost = ready ? area * per : 0, whole = cost + pos(price), keys = box.querySelectorAll('.nv-keys span'); range(box, 300, 1500, 5, Math.max(300, Math.min(1500, per || 300))); box.slide.setAttribute('aria-valuetext', '1평에 ' + plain(per || 0) + '만원');
      box.querySelector('.nv-cost').hidden = keys[0].parentNode.hidden = !ready; set(box, 'strong', !ready ? '' : price > 0 ? '모두 ' + about(whole) : '공사비만 ' + about(cost));
      if (ready) { box.style.setProperty('--land', pos(price) / whole * 100 + '%'); keys[0].hidden = !(price > 0); keys[0].textContent = '땅값 ' + won(pos(price)); keys[1].textContent = '공사비 ' + about(cost); }
      set(box, 'p', !ready ? (Number.isNaN(price) || Number.isNaN(area) || Number.isNaN(per) ? '빨간 숫자를 다시 적어 주세요.' : !(per > 0) ? '이 용도는 확인한 평균 공사비가 없습니다. 받은 견적을 1평 기준으로 넣어 주세요.' : '짓는 넓이를 넣어 주세요.') : area.toLocaleString('ko-KR') + '평 × ' + plain(per) + '만원입니다. ' + (unit && per === unit ? '1평 공사비는 한국부동산원 2025년 ' + (/상가/.test(asked.use) ? '근린생활시설' : asked.use) + ' 평균입니다. ' : '') + '견적을 받았으면 그 금액으로 바꿔 주세요.');
    };
    set(box, 'small', '짓는 넓이는 ' + (open ? '1층 필로티까지 더한 값이고, ' : '모든 층을 더한 값이고, ') + '발코니를 만들면 더 늘어납니다. 설계비, 감리비, 철거, 흙 공사, 수도·전기 연결, 세금, 이자는 빠져 있습니다.' + (/상가/.test(asked.use) ? ' 시스템에어컨도 빠져 있습니다.' : '') + (/지하/.test(asked.park) ? ' 지하·기계식 주차 공사비도 따로 듭니다.' : '') + ' 평균 공사비에 부가세가 들어 있는지는 확인하지 못했습니다.');
    box.draw();
  }
  function capacity(out, asked, told, price) { var core = global.JSBuildCapacityCore, main = told.ordinance, open = /필로티/.test(asked.park) && main.floorCount > 1; floor(out, main.floors, /필로티/.test(asked.park), core.m2PerPyeong); build(out, asked, main, open, price, core.m2PerPyeong); }

  global.JSDrawV1 = {estate: estate, lease: lease, buy: buy, report: report, capacity: capacity, before: before, monthly: monthly, owed: owed, field: field, read: read, choices: choices, costs: COST};
})(window);
