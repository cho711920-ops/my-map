/* Drawings and motion of /new. The windows stay as they are: each hands over the
 * numbers it has just worked out and a drawing is put beside them. The real text
 * is always exact at once; a number that counts up is only laid over it. A
 * handle here asks "what if" and never changes what was typed or saved, except
 * the deposit handle, which writes into the empty field made for that.
 * Nothing here touches the list, the map or photos. */
(function(global) {
  'use strict';
  if (!global.document || document.documentElement.dataset.ui !== 'new' || global.JSGraphV1) return;
  var root = document.documentElement, still = global.matchMedia('(prefers-reduced-motion: reduce)'), SVG = 'http://www.w3.org/2000/svg';
  function moves() { return !still.matches && document.visibilityState === 'visible'; }
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(one) { return '&#' + one.charCodeAt(0) + ';'; }); }
  function node(tag, name, text) { var made = document.createElement(tag); if (name) made.className = name; if (text) made.textContent = text; return made; }
  function won(value) { return global.JSPurchaseReviewV1.won(Math.round(value)); }
  function about(value) { return won(value >= 10000 ? Math.round(value / 10) * 10 : value); }
  function percent(value) { return value.toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '%'; }
  function plain(value) { return Math.round(value).toLocaleString('ko-KR'); }
  function set(box, name, text) { var one = box.querySelector(name); if (one.textContent !== text) one.textContent = text; }

  // A number counts from what it showed to what it is now, over the real one.
  function tick(out, to, show, from) {
    var start = out.nvNow == null ? from : out.nvNow; global.cancelAnimationFrame(out.nvFrame); out.removeAttribute('data-count'); out.nvNow = to;
    if (to == null || start == null || start === to || !moves() || !out.offsetWidth) return;
    var began = 0;
    (function step(now) {
      began = began || now; var part = Math.min(1, (now - began) / 500);
      if (now && part >= 1) { out.nvNow = to; out.removeAttribute('data-count'); return; }
      out.nvNow = start + (to - start) * (1 - Math.pow(1 - part, 3)); out.dataset.count = show(out.nvNow); out.nvFrame = global.requestAnimationFrame(step);
    })(0);
  }
  function flash(target, name, time) { if (!target) return; target.removeAttribute(name); void target.offsetWidth; target.setAttribute(name, ''); global.clearTimeout(target.nvTimer); target.nvTimer = global.setTimeout(function() { target.removeAttribute(name); }, time); }

  // ---- Parts ----
  function slot(near, name, title, make, before) {
    var place = near.parentNode, box = place.querySelector(':scope > [data-graph="' + name + '"]'); if (box) return box;
    box = node('div', 'nv-graph'); box.dataset.graph = name; if (title) box.append(node('h4', '', title));
    if (before) near.before(box); else near.after(box); if (make) make(box); return box;
  }
  function chart(box, label) {
    var svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); box.append(svg); box.svg = svg;
    new ResizeObserver(function() { if (box.paint && svg.clientWidth && svg.clientWidth !== box.wide) box.paint(); }).observe(svg);
  }
  function slide(box, label, moved) {
    var input = node('input', 'nv-slide'); input.type = 'range'; input.setAttribute('aria-label', label); box.append(input); box.slide = input;
    input.addEventListener('input', function(event) { event.stopPropagation(); moved(Number(input.value)); }); input.addEventListener('change', function(event) { event.stopPropagation(); });
  }
  function range(box, low, high, step, value) { var input = box.slide; input.min = low; input.max = high; input.step = step; input.value = value; input.style.setProperty('--at', (high > low ? Math.max(0, Math.min(1, (value - low) / (high - low))) : 0) * 100 + '%'); }
  // One line that rises or falls, with a dot where it stands now.
  function curve(box, see) {
    box.paint = function() {
      var wide = box.wide = box.svg.clientWidth; if (!wide) return;
      var many = 60, values = [], spot = see.value(see.at), low = 0, high = 0, index;
      for (index = 0; index <= many; index++) values.push(see.value(see.from + (see.to - see.from) * index / many));
      values.concat(spot, see.level ? see.level[0] : 0).forEach(function(value) { low = Math.min(low, value); high = Math.max(high, value); });
      if (high === low) high = low + 1;
      function x(value) { return 11 + (value - see.from) / (see.to - see.from) * (wide - 22); }
      function y(value) { return 120 - (value - low) / (high - low) * 88; }
      var line = values.map(function(value, at) { return (at ? 'L' : 'M') + (11 + at / many * (wide - 22)).toFixed(1) + ' ' + y(value).toFixed(1); }).join(''), area = line + 'L' + (wide - 11) + ' ' + y(0) + 'L11 ' + y(0) + 'Z', at = x(see.at), up = y(spot);
      var clip = 'nvUpTo' + box.dataset.graph, side = at < 120 ? 'start' : at > wide - 120 ? 'end' : values[many] > values[0] ? 'end' : 'start', words = up < 34 ? up + 28 : up - 14;
      box.svg.setAttribute('viewBox', '0 0 ' + wide + ' 150');
      box.svg.innerHTML = '<defs><clipPath id="' + clip + '"><rect width="' + at + '" height="150"/></clipPath></defs><path d="' + area + '" fill="#dfe7e1"/><path clip-path="url(#' + clip + ')" d="' + area + '" fill="#ffe58f"/>' +
        (see.level ? '<path d="M11 ' + y(see.level[0]) + 'H' + (wide - 11) + '" stroke="#ab2f17" stroke-width="2" stroke-dasharray="6 5"/><text x="' + (at > wide / 2 ? 11 : wide - 11) + '" y="' + (y(see.level[0]) - 7) + '" text-anchor="' + (at > wide / 2 ? 'start' : 'end') + '" style="fill:#ab2f17">' + see.level[1] + '</text>' : '') +
        '<path d="' + line + '" fill="none" stroke="#0c6752" stroke-width="3"/><path d="M' + at + ' ' + y(0) + 'V' + up + '" stroke="#143d34" stroke-width="1.5" stroke-dasharray="3 3"/><circle cx="' + at + '" cy="' + up + '" r="7" fill="#ffcd2e" stroke="#143d34" stroke-width="3"/><text class="nv-spot" x="' + at + '" y="' + words + '" text-anchor="' + side + '">' + esc(see.say(spot)) + '</text>' +
        see.ticks.map(function(one, place) { return '<text x="' + x(one[0]) + '" y="144" text-anchor="' + (place ? place === see.ticks.length - 1 ? 'end' : 'middle' : 'start') + '">' + esc(one[1]) + '</text>'; }).join('');
    };
    box.paint();
  }
  // Bars under each other, the same bar moving on when its number changes.
  function ways(box, rows, show, best) {
    var list = box.querySelector('.nv-ways'), most = Math.max.apply(null, rows.map(function(row) { return row[1]; }).concat(1)); if (!list) { list = node('div', 'nv-ways'); box.append(list); }
    while (list.children.length > rows.length) list.lastChild.remove();
    while (list.children.length < rows.length) { var made = node('p'); made.innerHTML = '<span></span><b></b><u><i></i></u>'; made.style.setProperty('--n', list.children.length); list.append(made); }
    rows.forEach(function(row, index) { var one = list.children[index]; set(one, 'span', row[0]); set(one, 'b', show(row[1])); one.toggleAttribute('data-best', row[1] === best); one.style.setProperty('--w', (row[3] || row[1]) / (row[4] || most) * 100 + '%'); one.style.setProperty('--from', (row[2] || 0) * 100 + '%'); if (row[5]) one.style.setProperty('--c', row[5]); });
  }

  // ---- Inheritance: what another price does, the years of paying, the ways side by side ----
  function estate(dialog, see) {
    var engine = global.JSEstateCalculatorV1, now = see.now, all = see.all, who = see.who;
    function out(name) { return dialog.querySelector('[data-estate-out="' + name + '"]'); }
    tick(out('tax'), now ? now.tax : null, function(value) { return value ? about(value) : '없음'; });
    var price = slot(out('cash'), 'price', '시세가 달라지면', function(box) {
      chart(box, '부동산 시세에 따라 달라지는 상속세'); slide(box, '시세를 바꿔 보기', function(value) { box.at = value; box.draw(); }); box.append(node('p'));
    });
    price.hidden = !now || !(all.real > 0);
    if (!price.hidden) {
      if (price.real !== all.real) { price.real = all.real; price.at = 100; }
      var taxOf = function(value) { return engine.inherit(Object.assign({}, who, {real: value, loan: all.loan, deposit: all.deposit})).tax; };
      price.draw = function() {
        var real = Math.round(all.real * price.at / 100), tax = taxOf(real), gap = tax - now.tax; range(price, 50, 150, 1, price.at); price.slide.setAttribute('aria-valuetext', '시세 ' + won(real) + ', 상속세 ' + (tax ? about(tax) : '없음'));
        set(price, 'p', price.at === 100 ? '손잡이를 밀면 시세가 오르내릴 때 낼 상속세가 나옵니다. 위에 적은 값은 바뀌지 않습니다.' : '시세가 ' + won(real) + '이면 상속세 ' + (tax ? about(tax) : '없음') + (Math.abs(gap) < 1 ? ', 지금과 같습니다' : ' (지금보다 ' + about(Math.abs(gap)) + (gap > 0 ? ' 더)' : ' 덜)')));
        curve(price, {from: all.real * .5, to: all.real * 1.5, at: real, value: taxOf, say: function(value) { return value ? about(value) : '세금 없음'; }, ticks: [[all.real * .5, won(all.real * .5)], [all.real, '지금 시세'], [all.real * 1.5, won(all.real * 1.5)]]});
      };
      price.draw();
    }
    var plan = now && engine.instalments(now.tax), pay = slot(out('years'), 'pay', '나눠 낼 때 해마다 내는 돈'); pay.hidden = !plan;
    if (plan) {
      var rate = now.tax > plan.part ? plan.first / (now.tax - plan.part) : 0, parts = Array.from({length: plan.years + 1}, function(_, index) { return index ? Math.max(0, now.tax - plan.part * index) * rate : 0; });
      var top = plan.part + Math.max.apply(null, parts), key = [plan.years, Math.round(plan.part), Math.round(plan.first)].join();
      if (pay.key !== key) {
        pay.key = key; pay.querySelectorAll('.nv-bars, .nv-ends, p').forEach(function(one) { one.remove(); });
        var bars = node('div', 'nv-bars'); bars.setAttribute('role', 'img'); bars.setAttribute('aria-label', '신고할 때 ' + about(plan.part) + ', 그 뒤 ' + plan.years + '년 동안 해마다 ' + about(plan.part) + '과 이자');
        bars.innerHTML = parts.map(function(more, index) { return '<i style="--n:' + index + ';--base:' + plan.part / top * 100 + '%;--more:' + more / top * 100 + '%"></i>'; }).join('');
        var ends = node('div', 'nv-ends'); ends.innerHTML = '<span>신고할 때</span><span>' + plan.years + '년 뒤</span>'; pay.append(bars, ends, node('p', '', '초록은 세금, 주황은 이자입니다. 이자는 해마다 줄어듭니다.'));
      }
    }
    [['gift', '세금 합계 비교'], ['sell', '세금 합계 비교']].forEach(function(one) {
      var name = one[0], box = slot(out(name), name + 'Ways', one[1]), rows = null; box.hidden = !out(name).textContent; if (box.hidden) return;
      if (name === 'gift') { var gift = engine.gifted(who, all, see.typed.give); rows = [['그대로 상속', see.need], ['증여하고 10년 뒤 상속', gift.now + gift.late], ['증여하고 10년 안 상속', gift.now + gift.soon]]; }
      else { var sale = engine.sold(who, all, see.one, see.typed.cost, see.typed.held); rows = [['그대로 상속', see.need], ['팔고 상속', sale.sale.tax + sale.after.tax + sale.entry]]; }
      ways(box, rows, about, Math.min.apply(null, rows.map(function(row) { return row[1]; })));
    });
    if (global.JSDrawV1) global.JSDrawV1.estate(dialog, see);
  }

  // ---- Lease: the seesaw, the 5% mark, the ten years ----
  function lease(dialog, see) {
    function out(name) { return dialog.querySelector('[data-lease-out="' + name + '"]'); }
    var full = see.ready && see.rate > 0 ? see.deposit + see.rent * 1200 / see.rate : 0;
    var swap = slot(out('swapWarn'), 'swap', '', function(box) {
      box.innerHTML = '<svg viewBox="0 0 320 132" aria-hidden="true"><path d="M160 74 184 122H136Z" fill="#143d34"/><g class="nv-beam"><rect x="24" y="68" width="272" height="8" rx="4" fill="#0c6752"/><rect class="nv-load" data-load="deposit" x="36" y="10" width="64" height="58" rx="6" fill="#ffcd2e"/><rect class="nv-load" data-load="rent" x="220" y="10" width="64" height="58" rx="6" fill="#7fb5a3"/></g></svg><div class="nv-ends nv-loads"><span>보증금<b></b></span><span>월세<b></b></span></div>';
      slide(box, '보증금을 밀어서 바꾸기', function(value) { var field = dialog.querySelector('[data-lease="nextDeposit"]'); field.value = String(value); field.dispatchEvent(new Event('input', {bubbles: true})); });
    });
    swap.hidden = !(full > 0);
    if (!swap.hidden) {
      var held = see.nextDeposit == null ? see.deposit : see.nextDeposit, month = see.nextDeposit == null ? see.rent : see.nextRent, share = Math.max(0, Math.min(1, held / full)), step = full > 30000 ? 500 : 100, words = swap.querySelectorAll('.nv-loads b');
      swap.style.setProperty('--tilt', (.5 - share) * 18 + 'deg'); swap.style.setProperty('--a', .16 + share * .84); swap.style.setProperty('--b', 1 - share * .84);
      words[0].textContent = held ? won(held) : '없음'; words[1].textContent = month ? month.toLocaleString('ko-KR', {maximumFractionDigits: 1}) + '만원' : '없음';
      range(swap, 0, Math.max(step, Math.floor(full / step) * step), step, held); swap.slide.setAttribute('aria-valuetext', '보증금 ' + words[0].textContent + ', 월세 ' + words[1].textContent);
    }
    var raise = slot(out('raiseTold'), 'raise', '', function(box) { box.innerHTML = '<div class="nv-gauge" aria-hidden="true"><i></i><b></b></div><div class="nv-ends"><span>0%</span><span>5%까지</span><span>10%</span></div>'; }, true);
    raise.hidden = see.free || see.wrongShare; raise.toggleAttribute('data-over', see.by > 5); raise.style.setProperty('--w', Math.max(0, Math.min(10, see.by)) * 10 + '%');
    var years = slot(out('safeTold'), 'years', '10년 보호는 얼마나 남았나요?', function(box) {
      var track = node('div', 'nv-years'); track.setAttribute('aria-hidden', 'true'); track.innerHTML = Array.from({length: 10}, function(_, index) { return '<i style="--n:' + index + '"></i>'; }).join(''); box.append(track); box.at = 0;
      slide(box, '첫 계약부터 지난 햇수', function(value) { box.at = value; box.draw(); }); var ends = node('div', 'nv-ends'); ends.innerHTML = '<span>첫 계약</span><span>5년</span><span>10년</span>'; box.append(ends, node('p'));
      box.draw = function() {
        range(box, 0, 10, 1, box.at); Array.from(track.children).forEach(function(one, index) { one.toggleAttribute('data-gone', index < box.at); }); box.slide.setAttribute('aria-valuetext', box.at + '년 지남');
        set(box, 'p', !box.at ? '손잡이를 첫 계약부터 지난 햇수에 맞춰 보세요.' : box.at < 10 ? '첫 계약부터 ' + box.at + '년이 지났다면 ' + (10 - box.at) + '년 더 계약을 이어 갈 수 있습니다.' : '10년이 지나 계약을 더 이어 달라고 요구할 수는 없습니다. 권리금 보호는 그대로입니다.');
      }; box.draw();
    }, true);
    years.hidden = see.kind !== 'shop';
    if (global.JSDrawV1) global.JSDrawV1.lease(dialog, see);
    follow(dialog, see);
  }
  // On a phone the answer can lie below the fields: its line stays in sight until it is reached.
  function follow(dialog, see) {
    var jump = dialog.querySelector('.nv-lease-jump'), body = dialog.querySelector('.nv-lease-body');
    if (!jump) {
      jump = node('button', 'nv-lease-jump'); jump.type = 'button'; jump.innerHTML = '<span></span><b></b><em>결과 보기</em>'; dialog.append(jump);
      dialog.nvPlace = function() {
        var answer = dialog.querySelector('[data-lease-view="' + dialog.nvView + '"] .nv-lease-answer'), at = answer && answer.getBoundingClientRect(), frame = body.getBoundingClientRect();
        dialog.toggleAttribute('data-nv-away', !!at && at.height > 0 && dialog.querySelector('.nv-lease-jump b').textContent !== '-' && (at.top + 40 > frame.bottom || at.bottom - 20 < frame.top));
      };
      jump.addEventListener('click', function() { dialog.querySelector('[data-lease-view="' + dialog.nvView + '"] .nv-lease-answer').scrollIntoView({block: 'center', behavior: moves() ? 'smooth' : 'auto'}); });
      body.addEventListener('scroll', dialog.nvPlace, {passive: true}); new ResizeObserver(dialog.nvPlace).observe(body);
    }
    dialog.nvView = see.view; set(jump, 'span', see.view === 'raise' ? '올린 조건' : '바꾼 조건'); set(jump, 'b', see.view === 'safe' ? '-' : dialog.querySelector('[data-lease-out="' + see.view + '"]').textContent); dialog.nvPlace();
  }

  // ---- Purchase review ----
  var ASK = [[/매매가/, 'price'], [/월세/, 'rent'], [/금리/, 'rate']];
  function askFor(panel, name) {
    var input = panel.querySelector('[data-buy="' + name + '"]'); if (!input) return; input.focus({preventScroll: true}); input.scrollIntoView({block: 'center', behavior: moves() ? 'smooth' : 'auto'}); flash(input.parentNode, 'data-nv-lit', 2400);
  }
  function buy(panel, see) {
    var engine = global.JSPurchaseReviewV1, now = see.now, result = see.result, main = panel.querySelector('[data-buy-out="yield"]'), known = !see.wanted;
    if (!panel.nvGraph) {
      panel.nvGraph = true;
      panel.addEventListener('click', function(event) { var one = event.target.closest('[data-nv-ask]'); if (one) askFor(panel, one.dataset.nvAsk); });
      panel.addEventListener('keydown', function(event) { var one = event.target.closest('[data-nv-ask]'); if (one && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); askFor(panel, one.dataset.nvAsk); } });
    }
    tick(main, known ? result.yield : null, percent);
    var ask = known ? null : ASK.find(function(one) { return one[0].test(see.wanted); });
    if (ask) { main.dataset.nvAsk = ask[1]; main.setAttribute('role', 'button'); main.tabIndex = 0; } else { delete main.dataset.nvAsk; main.removeAttribute('role'); main.removeAttribute('tabindex'); }
    // Saved is said only after the account has answered.
    if (panel.nvSaving === see.state && !see.state.saving && !see.state.failed && !see.state.changed) flash(panel.querySelector('[data-buy-act="save"]'), 'data-nv-done', 1800);
    panel.nvSaving = see.state.saving ? see.state : null;
    panel.querySelectorAll('[data-buy]').forEach(function(input) {
      var wrong = input.hasAttribute('aria-invalid'), note = panel.querySelector('[data-buy-note="' + input.dataset.buy + '"]'); input.parentNode.toggleAttribute('data-wrong', wrong); if (wrong && note) note.textContent = '다시 적어 주세요. 예: ' + (/rate|vacancy|share|taxRate/i.test(input.dataset.buy) ? '4.5' : '2억5천');
    });

    var funds = slot(panel.querySelector('[data-buy="funds"]').closest('.nv-buy-grid'), 'funds', '', function(box) { box.innerHTML = '<div class="nv-funds" aria-hidden="true"><i></i><b></b></div><div class="nv-ends"><span></span><span></span></div>'; });
    funds.hidden = result.left == null || !(result.need > 0) || !(now.funds > 0);
    if (!funds.hidden) {
      var most = Math.max(now.funds, result.need), ends = funds.querySelectorAll('.nv-ends span'); funds.toggleAttribute('data-short', result.left < 0);
      funds.style.setProperty('--w', now.funds / most * 100 + '%'); funds.style.setProperty('--need', result.need / most * 100 + '%'); ends[0].textContent = '손님 자금 ' + won(now.funds); ends[1].textContent = '필요한 돈 ' + won(result.need);
    }

    var rate = slot(panel.querySelector('[data-share]').parentNode, 'rate', '금리가 달라지면', function(box) {
      chart(box, '대출 금리에 따라 달라지는 수익률'); slide(box, '금리를 바꿔 보기', function(value) { box.at = value; box.draw(); }); box.append(node('p'));
    });
    rate.hidden = !known || !(now.loan > 0) || result.yield == null || result.plain == null;
    if (!rate.hidden) {
      if (rate.typed !== now.rate) { rate.typed = now.rate; rate.at = now.rate; }
      var low = Math.min(2, Math.floor(now.rate)), high = Math.max(8, Math.ceil(now.rate)), yieldAt = function(value) { return engine.review(Object.assign({}, now, {rate: value})).yield; };
      rate.draw = function() {
        var there = engine.review(Object.assign({}, now, {rate: rate.at})); range(rate, low, high, .1, rate.at); rate.slide.setAttribute('aria-valuetext', '금리 ' + percent(rate.at) + ', 수익률 ' + percent(there.yield));
        set(rate, 'p', rate.at === now.rate ? (result.yield > result.plain ? '대출 없이 살 때보다 수익률이 높습니다. ' : result.yield < result.plain ? '대출 없이 살 때보다 수익률이 낮습니다. ' : '') + '손잡이를 밀어도 위에 적은 금리는 바뀌지 않습니다.' : '금리가 ' + percent(rate.at) + '면 수익률 ' + percent(there.yield) + ', 한 달 이자 ' + won(there.interest));
        curve(rate, {from: low, to: high, at: rate.at, value: yieldAt, say: percent, level: [result.plain, '대출 없이'], ticks: [low, low + (high - low) / 3, low + (high - low) * 2 / 3, high].map(function(value) { return [value, percent(Math.round(value * 10) / 10)]; })});
      };
      rate.draw();
    }

    var flow = slot(panel.querySelector('[data-buy-lines]').closest('details'), 'flow', '내 돈은 얼마나 드나요?', null, true), all = (now.price || 0) + result.tax;
    flow.hidden = !(now.price > 0) || !(result.need > 0);
    if (!flow.hidden) ways(flow, [['매매가와 취득세', all, 0, all, all, '#143d34'], ['보증금으로 덜고', now.deposit || 0, (all - (now.deposit || 0)) / all, now.deposit || 0, all, '#7fb5a3'], ['대출로 덜고', now.loan || 0, result.need / all, now.loan || 0, all, '#f08e54'], ['내 돈', result.need, 0, result.need, all, '#ffcd2e']].filter(function(row) { return row[1] > 0; }), won);
    if (global.JSDrawV1) global.JSDrawV1.buy(panel, see);
  }

  // ---- The size of a new building: floors that pile up, and how much of the advertised land was counted ----
  var piled = {land: 0, floors: []}, advertised = null;
  function ad(item) { advertised = {address: String(item.address || '').trim(), areaM2: Number(global.JSListingTradeV1.saleSummary(item).landAreaM2) || 0, price: Number(item.salePrice == null ? item.sale_price : item.salePrice) || 0}; }
  function tower(floors, land, open) {
    var count = floors.length, tall = Math.max(4, Math.min(34, 220 / count)), size = 150, middle = 200, ground = 25 + tall * count + 14 + size / 2, wide = Math.max.apply(null, floors), text = '', fresh = 0, same = piled.land === land, keys = [];
    function path(fill, d, more) { return '<path fill="' + fill + '" d="' + d + '"' + (more || '') + '/>'; }
    text += path('#b7ccb4', 'M' + middle + ' ' + (ground - size / 2 - 8) + 'L' + (middle + size + 16) + ' ' + ground + 'L' + middle + ' ' + (ground + size / 2 + 8) + 'L' + (middle - size - 16) + ' ' + ground + 'Z') + path('#cddcc9', 'M' + middle + ' ' + (ground - size / 2) + 'L' + (middle + size) + ' ' + ground + 'L' + middle + ' ' + (ground + size / 2) + 'L' + (middle - size) + ' ' + ground + 'Z', ' stroke="#7d9a80" stroke-width="1.5" stroke-dasharray="6 5"');
    floors.forEach(function(area, index) {
      var stilts = open && !index && count > 1, half = size * Math.sqrt(Math.min(1, (stilts ? wide : area) / land)), y = ground - index * tall, gap = tall > 12 ? 3 : 1, deep = half / 2, part = '', key = index + ':' + Math.round(area), isNew = !same || piled.floors.indexOf(key) < 0; keys.push(key);
      if (stilts) [[-1, 0], [0, -1], [1, 0], [0, 1]].forEach(function(at) { part += '<path stroke="#6d8179" stroke-width="7" d="M' + (middle + at[0] * half * .86) + ' ' + (y + at[1] * half * .43) + 'v' + -tall + '"/>'; });
      else {
        part = path('#1d5748', 'M' + (middle - half) + ' ' + (y - tall + gap) + 'L' + middle + ' ' + (y - tall + gap + deep) + 'V' + (y + deep) + 'L' + (middle - half) + ' ' + y + 'Z') + path('#143d34', 'M' + (middle + half) + ' ' + (y - tall + gap) + 'L' + middle + ' ' + (y - tall + gap + deep) + 'V' + (y + deep) + 'L' + (middle + half) + ' ' + y + 'Z') +
          path(index === count - 1 ? '#e9efe9' : '#2c6b5a', 'M' + middle + ' ' + (y - tall + gap - deep) + 'L' + (middle + half) + ' ' + (y - tall + gap) + 'L' + middle + ' ' + (y - tall + gap + deep) + 'L' + (middle - half) + ' ' + (y - tall + gap) + 'Z');
        if (tall > 14) [-1, 1].forEach(function(side) {
          var panes = Math.max(1, Math.round(half / 26)), pane, a, b;
          for (pane = 0; pane < panes; pane++) { a = (pane + .2) / panes; b = (pane + .8) / panes; part += path(side < 0 ? '#ffcd2e' : '#eab81f', 'M' + (middle + side * half * (1 - a)) + ' ' + (y + deep * a - tall * .72) + 'L' + (middle + side * half * (1 - b)) + ' ' + (y + deep * b - tall * .72) + 'V' + (y + deep * b - tall * .3) + 'L' + (middle + side * half * (1 - a)) + ' ' + (y + deep * a - tall * .3) + 'Z'); }
        });
      }
      if (tall > 14 || !index || index === count - 1) part += '<text x="' + (middle + half + 10) + '" y="' + (y - tall / 2 + 5) + '">' + (index + 1) + '층' + (stilts ? ' 주차' : '') + '</text>';
      text += '<g class="nv-floor"' + (isNew ? ' data-new' : '') + ' style="--n:' + (isNew ? fresh++ : 0) + ';--late:' + Math.min(70, 600 / count) + 'ms">' + part + '</g>';
    });
    piled = {land: land, floors: keys};
    var top = Math.floor(Math.min(ground - size / 2 - 12, ground - tall * count - size * Math.sqrt(Math.min(1, floors[count - 1] / land)) / 2 - 10));
    return '<svg viewBox="0 ' + top + ' 400 ' + Math.ceil(ground + size / 2 + 10 - top) + '" aria-hidden="true">' + text + '</svg>';
  }
  function capacity(out) {
    if (out.querySelector('[data-graph]')) return;
    var core = global.JSBuildCapacityCore, form = out.closest('.bc-dialog') && out.closest('.bc-dialog').querySelector('form'), areas = out.querySelector('.bc-areas'); if (!core || !form || !areas) return;
    var asked = Object.fromEntries(new FormData(form)); if (!core.isResidential(asked.zone)) { delete asked.dep; delete asked.nroad; }
    var told = core.calculate(asked), main = told.ok && told.ordinance; if (!main || !main.floorCount) return;
    var box = node('div', 'nv-graph'); box.dataset.graph = 'tower'; box.innerHTML = tower(main.floors, told.landArea, /필로티/.test(asked.park)); box.append(node('p', '', '땅과 층의 넓이를 비율대로 그렸습니다. 실제 모양은 설계에 따라 다릅니다.')); areas.after(box);
    // On a phone the window is opened with the address only: the detail left the advertised size here.
    var note = Array.from(out.querySelectorAll('.bc-note')).find(function(one) { return /^광고 면적은 [\d,.]+평/.test(one.textContent); }), used = Number(asked.land) / (asked.unit === '평' ? 1 : core.m2PerPyeong), ad = note ? Number(/^광고 면적은 ([\d,.]+)평/.exec(note.textContent)[1].replace(/,/g, '')) : advertised && advertised.address === String(asked.address || '').trim() ? advertised.areaM2 / core.m2PerPyeong : 0;
    // The advertised price is of the whole land only when the whole of it was counted.
    if (global.JSDrawV1) global.JSDrawV1.capacity(out, asked, told, advertised && advertised.address === String(asked.address || '').trim() && ad > 0 && Math.abs(ad - used) < .5 ? advertised.price : 0);
    if (!(ad > 0) || !(used > 0) || Math.abs(ad - used) < .5) return;
    var part = node('div', 'nv-graph'); part.dataset.graph = 'parcel'; part.append(node('h4', '', used < ad ? '광고 땅 중 이 지번만 계산했습니다' : '이 지번이 광고보다 넓습니다'));
    ways(part, [['계산한 땅', used], ['광고에 적힌 땅', ad]], function(value) { return value.toLocaleString('ko-KR', {maximumFractionDigits: 1}) + '평'; }, used); out.prepend(part);
  }
  // The card beside a detail is there before the calculator moves into it.
  function capacityWindow(dialog) { var out = dialog.querySelector('[data-result]'); if (!out) { new MutationObserver(function(seen, watch) { if (dialog.querySelector('[data-result]')) { watch.disconnect(); capacityWindow(dialog); } }).observe(dialog, {childList: true, subtree: true}); return; } if (out.nvGraph) return; out.nvGraph = true; new MutationObserver(function() { capacity(out); }).observe(out, {childList: true}); capacity(out); }

  // ---- The detail of a sale: the land with the building on it, and what was asked over time ----
  function area(value) { return global.JSSaleDossierV9 ? global.JSSaleDossierV9.areaHtml(value, true) : esc((value / 3.305785).toLocaleString('ko-KR', {maximumFractionDigits: 1})) + '평'; }
  function detail(body, item) {
    var trade = global.JSListingTradeV1; if (!body || !item || !trade || !trade.isSale(item) || body.querySelector('[data-graph="plot"]')) return;
    var facts = trade.saleSummary(item) || {}, land = Number(facts.landAreaM2), house = Number(facts.buildingAreaM2), gross = Number(facts.grossAreaM2), list = body.querySelector('.building-areas-v183 > dl') || body.querySelector('.nv-land-facts > dl');
    if (!list || !(land > 0) || !(house > 0 && house <= land || gross > 0)) return;
    var box = node('div', 'nv-graph'), sits = house > 0 && house <= land, size = sits ? 100 * Math.sqrt(house / land) : 0; box.dataset.graph = 'plot';
    if (sits) box.innerHTML = '<svg viewBox="0 0 116 116" aria-hidden="true"><rect x="2" y="2" width="112" height="112" rx="3" fill="#cddcc9" stroke="#7d9a80" stroke-width="1.5" stroke-dasharray="6 5"/><rect class="nv-house" x="' + (108 - size) + '" y="' + (108 - size) + '" width="' + size + '" height="' + size + '" fill="#0c6752"/></svg><div><p><i style="--c:#cddcc9"></i>땅 <b>' + area(land) + '</b></p><p><i style="--c:#0c6752"></i>건물이 앉은 자리 <b>' + area(house) + '</b></p><strong>땅의 ' + Math.round(house / land * 100) + '%에 건물이 있습니다</strong></div>';
    else {
      box.dataset.graph = 'plot'; box.setAttribute('data-bars', ''); var most = Math.max(land, gross);
      box.innerHTML = '<div class="nv-ways">' + [['땅', land, '#7fb5a3'], ['모든 층을 더한 면적', gross, '#0c6752']].map(function(one, index) { return '<p style="--n:' + index + ';--c:' + one[2] + ';--w:' + one[1] / most * 100 + '%"><span>' + one[0] + '</span><b>' + area(one[1]) + '</b><u><i></i></u></p>'; }).join('') + '</div>';
    }
    list.after(box);
  }
  function past(box, list) {
    var points = Array.from(list.children).map(function(one) {
      var said = one.querySelector('strong').textContent.split('→').map(function(text) { return global.JSPurchaseReviewV1.amount(text); }), when = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(one.querySelector('span').textContent);
      return {when: when ? when[1] + when[2].padStart(2, '0') + when[3].padStart(2, '0') : '', year: when && when[1], day: when ? Number(when[2]) + '/' + Number(when[3]) : '', price: said[said.length - 1], before: said.length > 1 ? said[0] : null};
    }).filter(function(one) { return one.when && one.price > 0; }).sort(function(a, b) { return a.when < b.when ? -1 : a.when > b.when ? 1 : 0; });
    if (points.length && points[0].before > 0) points.unshift({year: points[0].year, day: '그전', price: points[0].before});
    // Days on which nothing changed do not make a step of their own, apart from the last.
    points = points.filter(function(one, index) { return !index || index === points.length - 1 || one.price !== points[index - 1].price; }).slice(-5);
    var graph = list.parentNode.querySelector('[data-graph="past"]'), different = points.some(function(one) { return one.price !== points[0].price; });
    if (points.length < 2 || !different) { if (graph) graph.remove(); return; }
    graph = graph || slot(list, 'past', '', function(made) { chart(made, '매매가가 바뀐 기록'); }, true);
    graph.paint = function() {
      var wide = graph.wide = graph.svg.clientWidth; if (!wide) return;
      var prices = points.map(function(one) { return one.price; }), high = Math.max.apply(null, prices), low = Math.min.apply(null, prices), last = points.length - 1, line = '';
      function x(index) { return 42 + index * (wide - 84) / last; } function y(price) { return 20 + (high - price) / (high - low) * 66; }
      points.forEach(function(one, index) { line += index ? 'H' + x(index) + 'V' + y(one.price) : 'M' + x(0) + ' ' + y(one.price); });
      graph.svg.setAttribute('viewBox', '0 0 ' + wide + ' 150');
      graph.svg.innerHTML = '<path d="' + line + 'V124H' + x(0) + 'Z" fill="#dfe7e1"/><path class="nv-line" pathLength="100" d="' + line + '" fill="none" stroke="#0c6752" stroke-width="4"/>' + points.map(function(one, index) {
        return '<circle cx="' + x(index) + '" cy="' + y(one.price) + '" r="6" fill="#ffcd2e" stroke="#143d34" stroke-width="3"/><text class="nv-spot" text-anchor="middle" x="' + x(index) + '" y="' + (y(one.price) + 26) + '">' + (one.price / 10000).toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '억</text><text text-anchor="middle" x="' + x(index) + '" y="144">' + one.day + '</text>'; }).join('');
    };
    graph.paint();
  }

  // ---- The building register: what each floor is used for, how much of the limits is used, the steps of looking ----
  var KINDS = [[/주택|아파트|다가구|다세대|기숙/, '#7fb5a3'], [/음식|소매|근린|점포|판매|상점|휴게|미용/, '#f08e54'], [/사무|업무/, '#0c6752'], [/학원|교습|교육|독서실/, '#d9b13b'], [/의원|병원|의료|약국/, '#5b8fb0']];
  function kind(use) { var found = KINDS.find(function(one) { return one[0].test(use); }); return found ? found[1] : '#94a59b'; }
  function floorsOf(one) {
    var levels = new Map();
    (one.floors || []).forEach(function(row) {
      var size = Number(row.area); if (!(size > 0)) return; var low = /지하/.test(row.floorType || ''), roof = /옥탑/.test(String(row.floorType) + row.floorName), no = Math.abs(Number(row.floorNo) || 0), at = roof ? 1000 + no : low ? -no : no, use = String(row.otherUse || row.mainUse || '').trim() || '용도 없음';
      if (!levels.has(at)) levels.set(at, {at: at, name: roof ? '옥탑' : low ? '지하 ' + no + '층' : no + '층', sum: 0, uses: new Map()}); var level = levels.get(at); level.sum += size; level.uses.set(use, (level.uses.get(use) || 0) + size);
    });
    var rows = Array.from(levels.values()).sort(function(a, b) { return b.at - a.at; }), joined = [];
    // Floors alike and next to each other are one line in a tall building.
    rows.forEach(function(row) { var over = joined[joined.length - 1], key = Array.from(row.uses.keys()).join() + Math.round(row.sum); if (rows.length > 8 && over && over.key === key && over.low.at - row.at === 1 && row.at > 0 && over.at < 1000) over.low = row; else joined.push({key: key, at: row.at, top: row, low: row}); });
    return joined;
  }
  function register(body, ctx, show) {
    if (show !== 'title') return; var sheet = body.querySelector('.reg-sheet'), one = ctx.building; if (!sheet || !one) return;
    if (ctx.loading) sheet.before(steps(2));
    var rows = floorsOf(one), core = global.JSBuildCapacityCore, zone = (one.zones || []).map(function(row) { return String(row.name || row.detail || '').replace(/\s/g, ''); }).find(function(name) { return core && core.zones.indexOf(name) >= 0; }), place = String(one.lotAddress || ctx.item && ctx.item.address || '');
    var told = zone && !/^(?!대전)(서울|부산|대구|인천|광주|울산|세종|경기|강원|충|전|경|제주)/.test(place) ? core.calculate({land: 300, unit: '㎡', zone: zone, use: core.uses[0], park: core.parking[0]}) : null, limits = told && told.ok ? told.limits : null, cover = Number(one.buildingCoverageRatio), ratio = Number(one.floorAreaRatio), bars = [];
    if (cover > 0 && cover <= 100) bars.push(['건폐율', cover, limits ? limits.bcr * 100 : 0]); if (ratio > 0 && limits) bars.push(['용적률', ratio, limits.far * 100]);
    if (rows.length < 2 && !bars.length) return;
    var box = node('div', 'nv-graph'); box.dataset.graph = 'floors';
    if (rows.length > 1 && rows.length <= 14) {
      var most = Math.max.apply(null, rows.map(function(row) { return row.top.sum; })), under = false;
      box.innerHTML = '<h4>층별 쓰임</h4><div class="nv-stack">' + rows.map(function(row, index) {
        var line = !under && row.at < 0 ? (under = true, '<hr>') : '', uses = Array.from(row.top.uses), name = row.low === row.top ? row.top.name : row.low.at + '~' + row.top.name;
        return line + '<p style="--n:' + (rows.length - index) + '"><span>' + name + '</span><u style="--w:' + row.top.sum / most * 100 + '%">' + uses.map(function(use) { return '<i style="--c:' + kind(use[0]) + ';flex-grow:' + use[1] + '"></i>'; }).join('') + '</u><em>' + esc(uses.map(function(use) { return use[0]; }).slice(0, 2).join(', ') + (uses.length > 2 ? ' 등' : '')) + '</em></p>';
      }).join('') + '</div>';
    }
    if (bars.length) {
      var made = node('div', 'nv-limits'); made.innerHTML = bars.map(function(bar) { var end = bar[2] ? Math.max(bar[2], bar[1]) : 100; return '<p' + (bar[2] ? bar[1] > bar[2] + .05 ? ' data-over' : '' : ' data-open') + ' style="--w:' + bar[1] / end * 100 + '%;--need:' + (bar[2] ? bar[2] / end * 100 : 100) + '%"><span>' + bar[0] + '</span><b>' + percent(bar[1]) + '</b><u><i></i></u><small>' + (bar[2] ? bar[1] > bar[2] + .05 ? '지금 기준 ' + percent(bar[2]) + '보다 큽니다' : '지금 기준 ' + percent(bar[2]) + '까지' : '땅에서 건물이 앉은 자리') + '</small></p>'; }).join('');
      box.append(node('h4', '', '땅을 얼마나 썼나요?'), made); if (limits) box.append(node('p', '', '기준은 대전 ' + zone + '의 일반 한도입니다. 지구단위계획이 있으면 다릅니다.'));
    }
    sheet.before(box);
  }
  var STEPS = ['주소 확인', '건축물대장 찾기', '층별 정보 받기'];
  // Only a step that really ended is ticked.
  function steps(done) { var list = node('ol', 'nv-steps'); list.innerHTML = STEPS.map(function(name, index) { return '<li' + (index < done ? ' data-done' : index === done ? ' data-on' : '') + '>' + name + '</li>'; }).join(''); return list; }
  function finding(modal) {
    var body = modal.querySelector('.building-register-body'); if (!body) return;
    function look() { var wait = body.querySelector('.building-register-loading'); if (wait && !wait.querySelector('.nv-steps')) wait.append(steps(/지번/.test(wait.querySelector('b').textContent) ? 0 : 1)); }
    new MutationObserver(look).observe(body, {childList: true}); look();
  }

  // ---- Editing: which fields were changed, and what stood there before ----
  function changes(modal, fields, buttonName) {
    if (modal.nvGraph) return; modal.nvGraph = true; var was = new WeakMap();
    function tidy(value) { return String(value).replace(/,/g, '').trim(); }
    function button() { return modal.querySelector(buttonName); }
    function tell() {
      var many = 0, save = button();
      modal.querySelectorAll(fields).forEach(function(field) {
        var label = field.closest('label'), old = was.get(field), changed = !!old && old.touched && tidy(old.value) !== tidy(field.value); if (!label) return; if (changed) many += 1;
        if (!changed) { if (label.hasAttribute('data-nv-was')) label.removeAttribute('data-nv-was'); return; }
        label.dataset.nvWas = field.tagName === 'TEXTAREA' ? '고침' : !old.value.trim() ? '전에는 빈칸' : '전 ' + old.value.trim();
      });
      if (!save) return; if (many && save.textContent.trim() === '저장') save.dataset.nvWord = '고친 ' + many + '곳 저장'; else save.removeAttribute('data-nv-word');
    }
    modal.addEventListener('focusin', function(event) { if (event.target.matches(fields) && !was.has(event.target)) was.set(event.target, {value: event.target.value, touched: false}); });
    ['input', 'change'].forEach(function(name) { modal.addEventListener(name, function(event) { var old = was.get(event.target); if (old) { old.touched = true; tell(); } }); });
    function open() { return modal.matches('[open], .open'); }
    var shown = open(); new MutationObserver(function() { var is = open(); if (is !== shown) { shown = is; was = new WeakMap(); tell(); } }).observe(modal, {attributes: true, attributeFilter: ['open', 'class']});
    // Saving and failing change the word of the button.
    new MutationObserver(function(seen) { if (seen.some(function(one) { var save = button(); return save && (save === one.target || save.contains(one.target)); })) tell(); }).observe(modal, {childList: true, characterData: true, subtree: true});
  }
  // The other cards gather in the chosen one while the window closes.
  function merge(dialog) {
    var held = null;
    dialog.addEventListener('click', function(event) {
      var submit = event.target.closest('[data-submit]'), rows = Array.from(dialog.querySelectorAll('.merge-choices-v99 label')), to = rows.find(function(row) { return row.querySelector('input:checked'); }); if (!submit || submit.disabled || !to || !moves()) return;
      var frame = dialog.getBoundingClientRect(), end = to.getBoundingClientRect(); held = rows.map(function(row) { var at = row.getBoundingClientRect(); return {at: at, down: end.top - at.top, kept: row === to, node: row, seen: at.bottom > frame.top && at.top < frame.bottom}; }).filter(function(one) { return one.seen; }).slice(0, 8); global.setTimeout(function() { held = null; }, 1500);
    }, true);
    dialog.addEventListener('close', function() {
      if (!held) return; var layer = node('div', 'nv-gather'); layer.setAttribute('aria-hidden', 'true');
      held.forEach(function(one) { var card = node('div', '', one.node.querySelector('[data-word]') ? one.node.querySelector('[data-word]').dataset.word : ''); card.style.cssText = 'left:' + one.at.left + 'px;top:' + one.at.top + 'px;width:' + one.at.width + 'px;height:' + one.at.height + 'px;--down:' + one.down + 'px'; if (one.kept) card.setAttribute('data-kept', ''); layer.append(card); });
      held = null; document.body.append(layer); global.setTimeout(function() { layer.remove(); }, 620);
    });
  }

  // ---- The operations center: numbers that count up, a bar, and the shape of what is coming ----
  function operations() {
    var panel = document.getElementById('operationsDashboardPanel'), said = document.getElementById('operationsCenterMessage'); if (!panel || !said) return false;
    var before = {};
    function numbers() {
      var cards = {}; panel.querySelectorAll('.operations-stat-card').forEach(function(card) { var name = card.querySelector('span').textContent, value = card.querySelector('strong'); cards[name] = {node: card, value: Number(value.textContent.replace(/,/g, '')), hint: card.querySelector('small').textContent}; if (before[name] !== cards[name].value) tick(value, cards[name].value, plain, before[name] || 0); before[name] = cards[name].value; });
      var all = cards['활성 통합매물'], gone = cards['거래확인 후보'];
      // The two are of the same listings only while no map or condition narrows the second.
      if (!all || !gone || !/^전체/.test(gone.hint) || !(all.value > 0) || gone.value > all.value || all.node.querySelector('.nv-share')) return;
      var share = node('div', 'nv-share'); share.style.setProperty('--w', (all.value - gone.value) / all.value * 100 + '%'); share.innerHTML = '<u aria-hidden="true"><i></i></u><p><b>지금 나온 매물 ' + plain(all.value - gone.value) + '</b><b>거래된 듯한 매물 ' + plain(gone.value) + '</b></p>'; all.node.append(share);
    }
    function bones() {
      var wait = said.classList.contains('loading'), now = Array.from(document.querySelectorAll('#operationsCenter .operations-panel')).find(function(one) { return !one.hidden; });
      document.querySelectorAll('#operationsCenter .nv-bones').forEach(function(one) { if (!wait || one.parentNode !== now) one.remove(); });
      if (!wait || !now || now.childElementCount) return; var box = node('div', 'nv-bones'); box.setAttribute('aria-hidden', 'true'); box.innerHTML = Array.from({length: 4}, function() { return '<div><i></i><i></i><i></i></div>'; }).join(''); now.append(box);
    }
    // Going back to the first page left the sign of another page lit beside it.
    var home = document.getElementById('operationsTabDashboard'), other = document.getElementById('operationsTabReviews');
    function one() { if (home && other && home.classList.contains('active') && other.classList.contains('active')) other.classList.remove('active'); }
    if (other) new MutationObserver(one).observe(other, {attributes: true, attributeFilter: ['class']}); one();
    new MutationObserver(numbers).observe(panel, {childList: true}); new MutationObserver(bones).observe(said, {attributes: true, attributeFilter: ['class'], childList: true}); numbers(); bones(); return true;
  }

  // ---- The sheet of a phone, pulled down to close ----
  function sheet() {
    var box = document.querySelector('.jsm-more-sheet-v1'); if (!box) return false; var from = null, down = 0;
    [box.querySelector('.jsm-sheet-handle-v1'), box.querySelector('header')].forEach(function(grip) {
      grip.addEventListener('pointerdown', function(event) { if (event.target.closest('button') || event.button) return; from = event.clientY; down = 0; grip.setPointerCapture(event.pointerId); box.style.transition = 'none'; });
      grip.addEventListener('pointermove', function(event) { if (from == null) return; down = Math.max(0, event.clientY - from); box.style.transform = 'translateY(' + down + 'px)'; });
      ['pointerup', 'pointercancel'].forEach(function(name) { grip.addEventListener(name, function() { if (from == null) return; from = null; box.style.transition = ''; void box.offsetWidth; box.style.transform = ''; if (name === 'pointerup' && down > 80) box.querySelector('[data-mobile-action="close-more"]').click(); }); });
    });
    return true;
  }

  // ---- Favourites ----
  function heart(button, on) {
    if (!moves()) return;
    button.removeAttribute('data-nv-pop'); flash(button, on ? 'data-nv-loved' : 'data-nv-pop', on ? 650 : 420);
    if (on) document.querySelectorAll('#nvRail [data-nv="favorite"], [data-mobile-view="favorites"]').forEach(function(place) { flash(place, 'data-nv-loved', 650); });
  }
  // The window of folders is drawn anew at every change, so each motion is asked for by what the person did.
  function counts() { var store = global.JSV6ListStore, seen = {}; (store && store.load('favorite') || []).forEach(function(one) { seen[one.id] = (one.itemKeys || []).length; }); return seen; }
  function liked(modal) {
    var body = modal.querySelector('#unifiedFavoriteBodyV7'), open = false, before = counts();
    function changed() { var now = modal.classList.contains('open'); if (now && !open && moves()) flash(body, 'data-nv-in', 700); open = now; }
    new MutationObserver(changed).observe(modal, {attributes: true, attributeFilter: ['class']}); changed();
    body.addEventListener('click', function(event) {
      var name = event.target.closest('.unified-favorite-folder-name-v7'); if (!name || !moves()) return;
      var at = Array.from(body.querySelectorAll('.unified-favorite-folder-v7')).indexOf(name.closest('.unified-favorite-folder-v7'));
      global.setTimeout(function() { var now = body.querySelectorAll('.unified-favorite-folder-v7')[at]; if (now && now.classList.contains('open')) flash(now, 'data-nv-unfold', 420); }, 0);
    }, true);
    global.addEventListener('js-v6-list-store-change', function(event) {
      if (!event.detail || event.detail.type !== 'favorite') return; var now = counts(), old = before; before = now; if (!open || !moves()) return;
      global.setTimeout(function() {
        var rows = body.querySelectorAll('.unified-favorite-folder-v7, .phone-favorite-folder-card-v2');
        Object.keys(now).forEach(function(id, at) { if (rows[at] && old[id] !== undefined && old[id] !== now[id]) flash(rows[at].querySelector('b, small'), 'data-nv-counted', 420); });
      }, 0);
    });
  }

  // ---- Small answers to a press ----
  document.addEventListener('click', function(event) {
    var pressed = event.target.closest && event.target.closest('.nv-heart'); if (pressed && moves()) flash(pressed, 'data-nv-pop', 420);
    var unit = event.target.closest && event.target.closest('#unifiedDetailDrawerV8 [data-sale-unit]'); if (unit && moves()) flash(unit.closest('#unifiedDetailDrawerV8'), 'data-nv-turn', 320);
  });
  // Turning the street with a mouse is welcome, but the wheel keeps scrolling the detail.
  global.addEventListener('wheel', function(event) { if (event.target.closest && event.target.closest('.nv-street-view')) event.stopPropagation(); }, {capture: true, passive: true});
  function look(one) { if (one.nodeType !== 1) return; if (one.matches('.bc-dialog')) global.setTimeout(function() { capacityWindow(one); }, 0); if (one.id === 'buildingRegisterModalV640') finding(one); if (one.id === 'unifiedFavoriteModalV7') liked(one); }
  new MutationObserver(function(seen) { seen.forEach(function(one) { one.addedNodes.forEach(look); }); }).observe(document.body, {childList: true}); Array.from(document.body.children).forEach(look);
  [operations, sheet].forEach(function(one) { (function start(tried) { if (!one() && tried < 150) global.setTimeout(function() { start(tried + 1); }, 100); })(0); });

  global.JSGraphV1 = {parts: {moves: moves, esc: esc, node: node, won: won, about: about, percent: percent, plain: plain, set: set, tick: tick, flash: flash, slot: slot, chart: chart, slide: slide, range: range, ways: ways}, estate: estate, lease: lease, buy: buy, detail: detail, past: past, register: register, ad: ad, changes: changes, merge: merge, capacity: capacityWindow, heart: heart};
})(window);
