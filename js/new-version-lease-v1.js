/* Lease calculator (/new): changes a deposit into rent and back, works out a
 * renewal and says which protection the law gives. Amounts are in 만원 and
 * nothing is saved to a listing. The rules were read in the law on 2026-12-29:
 * 상가건물 임대차보호법 제2조·제11조·제12조·제14조 and 시행령 제2조·제4조~제7조,
 * 주택임대차보호법 제7조·제7조의2·제8조 and 시행령 제8조~제11조. */
(function(global) {
  'use strict';
  // 한국은행 기준금리 since 2026-11-26. It can be changed in the window.
  var BASE = 3.25, BASE_DAY = '2026년 11월 26일';
  // Up to `limit` (deposit + rent × 100) the whole law covers a shop. A deposit of
  // at most `small` (a shop: with the rent × 100) is paid up to `first` before others.
  var RULES = {
    shop: {daejeon: {limit: 54000, small: 3800, first: 1300}, sejong: {limit: 54000, small: 3000, first: 1000}, other: {limit: 37000, small: 3000, first: 1000}},
    home: {daejeon: {small: 8500, first: 2800}, sejong: {small: 14500, first: 4800}, other: {small: 7500, first: 2500}}
  };
  function tidy(value) { return Number(value.toFixed(4)); }
  // The most a year that a deposit may be turned into rent for while a lease runs.
  function cap(kind, base) { return tidy(kind === 'home' ? Math.min(10, base + 2) : Math.min(12, base * 4.5)); }
  function rentFor(deposit, rent, next, rate) { return tidy(rent - (next - deposit) * rate / 1200); }
  function depositFor(deposit, rent, next, rate) { return rate > 0 ? tidy(deposit + (rent - next) * 1200 / rate) : null; }
  function raised(value, percent) { return tidy(value * (1 + percent / 100)); }
  function protection(kind, region, deposit, rent) {
    var rule = RULES[kind][region], sum = kind === 'shop' ? deposit + rent * 100 : deposit;
    return {sum: sum, limit: rule.limit || null, over: !!rule.limit && sum > rule.limit, small: rule.small, first: deposit > 0 && sum <= rule.small ? Math.min(deposit, rule.first) : 0};
  }
  global.JSLeaseCalculatorV1 = {cap: cap, rentFor: rentFor, depositFor: depositFor, raised: raised, protection: protection, open: open};
  if (!global.document || document.documentElement.dataset.ui !== 'new') return;

  var dialog = null, state = {kind: 'shop', way: 'deposit', region: 'daejeon'}, shown = '';
  function amount(text) { return global.JSPurchaseReviewV1.amount(text); }
  // A monthly rent is said to the hundred won; larger sums as in the purchase review.
  function won(value) { return Math.abs(value) < 1000 ? value.toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '만원' : global.JSPurchaseReviewV1.won(value); }
  function kept(name, value) {
    try { if (value === undefined) return global.localStorage.getItem('nv-lease-' + name) || ''; global.localStorage.setItem('nv-lease-' + name, value); } catch (_) { /* It is asked for again. */ }
    return '';
  }
  function out(name) { return dialog.querySelector('[data-lease-out="' + name + '"]'); }
  function input(name) { return dialog.querySelector('[data-lease="' + name + '"]'); }
  function field(name, label, unit, hint) {
    return '<label data-lease-row="' + name + '"><span>' + label + '</span><span class="nv-lease-input"><input type="text" inputmode="' + (unit === '%' ? 'decimal' : 'text') + '" autocomplete="off" data-lease="' + name + '" placeholder="' + (hint || '') + '"><em>' + unit + '</em></span><small data-lease-out="' + name + 'Told"></small></label>';
  }
  function choice(name, label, options) {
    return '<div class="nv-lease-choice" role="group" aria-label="' + label + '">' + options.map(function(one) { return '<button type="button" data-lease-set="' + name + '" data-value="' + one[0] + '">' + one[1] + '</button>'; }).join('') + '</div>';
  }
  function build() {
    dialog = document.createElement('dialog'); dialog.id = 'nvLease'; dialog.setAttribute('aria-labelledby', 'nvLeaseTitle');
    dialog.innerHTML = '<header><h2 id="nvLeaseTitle">임대차 계산</h2>' + choice('kind', '건물 종류', [['shop', '상가'], ['home', '주택']]) + '<button type="button" data-lease-close aria-label="임대차 계산 닫기">×</button></header>' +
      '<div class="nv-lease-body"><section class="nv-lease-now"><h3>지금 조건</h3><p data-lease-from hidden><span></span><button type="button" data-lease-clear>비우기</button></p><div class="nv-lease-pair">' + field('deposit', '보증금', '만원', '예: 3000') + field('rent', '월세', '만원', '전세는 비움') + '</div></section>' +
      '<section class="nv-lease-swap"><h3>전세·월세 바꾸기</h3>' + choice('way', '무엇을 정할지', [['deposit', '보증금 정하기'], ['rent', '월세 정하기'], ['whole', '전세로']]) +
      '<div class="nv-lease-pair">' + field('nextDeposit', '바꿀 보증금', '만원', '예: 5000') + field('nextRent', '바꿀 월세', '만원', '예: 80') + field('rate', '전월세 전환율 (1년)', '%') + '</div>' + field('base', '한국은행 기준금리', '%', String(BASE)) +
      '<div class="nv-lease-answer" aria-live="polite"><span data-lease-out="swapName"></span><strong data-lease-out="swap"></strong><p data-lease-out="swapTold"></p></div><p class="nv-lease-warn" data-lease-out="swapWarn"></p></section>' +
      '<section class="nv-lease-raise"><h3>재계약할 때 올리기</h3>' + field('percent', '올리는 비율', '%', '5') + '<dl><dt>보증금</dt><dd data-lease-out="raiseDeposit"></dd><dt>월세</dt><dd data-lease-out="raiseRent"></dd></dl><p class="nv-lease-note" data-lease-out="raiseTold"></p></section>' +
      '<section class="nv-lease-safe"><h3>법으로 보호되는 기준</h3>' + choice('region', '지역', [['daejeon', '대전'], ['sejong', '세종'], ['other', '충남·충북']]) + '<dl><dt data-lease-out="sumName"></dt><dd data-lease-out="sum"></dd><dt>경매 때 먼저 받는 돈</dt><dd data-lease-out="first"></dd></dl><p class="nv-lease-verdict" data-lease-out="verdict"></p><p class="nv-lease-note" data-lease-out="safeTold"></p></section></div>';
    document.body.append(dialog);
    dialog.addEventListener('click', function(event) {
      var button = event.target.closest('button');
      if (event.target === dialog || button && button.hasAttribute('data-lease-close')) { dialog.close(); return; }
      if (button && button.hasAttribute('data-lease-clear')) { ['deposit', 'rent', 'nextDeposit', 'nextRent'].forEach(function(name) { input(name).value = ''; }); from(''); draw(); input('deposit').focus({preventScroll: true}); return; }
      if (!button || !button.dataset.leaseSet) return;
      state[button.dataset.leaseSet] = button.dataset.value;
      if (button.dataset.leaseSet === 'kind') input('rate').value = kept('rate-' + state.kind);
      draw();
    });
    dialog.addEventListener('input', function(event) {
      event.stopPropagation(); var name = event.target.dataset.lease;
      if (name === 'rate') kept('rate-' + state.kind, event.target.value.trim()); if (name === 'base') kept('base', event.target.value.trim());
      if (name === 'deposit' || name === 'rent') from('');
      draw();
    });
    // Nothing here is saved, so the back button must not ask about unsaved entries.
    dialog.addEventListener('change', function(event) { event.stopPropagation(); });
    input('rate').value = kept('rate-shop'); input('base').value = kept('base');
  }
  function from(text) { var line = dialog.querySelector('[data-lease-from]'); line.hidden = !text; line.firstElementChild.textContent = text; }
  // Blank is null; what cannot be read, or a share over 100%, is marked and left out.
  function read(name, most) {
    var node = input(name), text = node.value.trim(), value = text ? amount(text) : null, wrong = !!text && (value == null || most != null && value > most);
    node.toggleAttribute('aria-invalid', wrong); node.parentNode.toggleAttribute('data-wrong', wrong); return {value: wrong ? null : value, wrong: wrong};
  }
  function say(name, text) { out(name).textContent = text; }
  function percent(value) { return value.toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '%'; }
  function draw() {
    var shop = state.kind === 'shop', way = state.way;
    dialog.querySelectorAll('[data-lease-set]').forEach(function(button) { button.setAttribute('aria-pressed', String(state[button.dataset.leaseSet] === button.dataset.value)); });
    [['nextDeposit', way !== 'deposit'], ['nextRent', way !== 'rent'], ['base', shop]].forEach(function(one) { dialog.querySelector('[data-lease-row="' + one[0] + '"]').hidden = one[1]; });
    var baseTyped = read('base', 20), base = baseTyped.value == null ? BASE : baseTyped.value, most = cap(state.kind, base), usual = shop ? 12 : most;
    input('rate').placeholder = String(usual);
    var rateTyped = read('rate', 100), rate = rateTyped.value == null ? usual : rateTyped.value, now = read('deposit'), rentNow = read('rent'), next = read(way === 'rent' ? 'nextRent' : 'nextDeposit');
    var deposit = now.value, rent = rentNow.value || 0, ready = deposit != null && !rentNow.wrong && !rateTyped.wrong && !baseTyped.wrong;
    ['deposit', 'rent', 'nextDeposit', 'nextRent'].forEach(function(name) { var value = read(name); say(name + 'Told', value.wrong ? '다시 적어 주세요. 예: 2억5천' : value.value >= 10000 ? won(value.value) : ''); });
    say('rateTold', rateTyped.wrong ? '0~100 사이로 적어 주세요' : '보증금 1,000만원에 월세 ' + won(1000 * rate / 1200));
    say('baseTold', baseTyped.wrong ? '0~20 사이로 적어 주세요' : baseTyped.value == null ? BASE_DAY + '부터 ' + BASE + '%' : '');

    var name = way === 'deposit' ? '바뀌는 월세' : way === 'rent' ? '바뀌는 보증금' : '전세금', result = null, told = '', warn = '', safe = ready ? protection(state.kind, state.region, deposit, rent) : null;
    if (ready && (way === 'whole' || next.value != null)) {
      if (way === 'deposit') {
        result = rentFor(deposit, rent, next.value, rate);
        if (result < 0) { result = null; told = '전세금 ' + won(depositFor(deposit, rent, 0, rate)) + '보다 많은 보증금입니다.'; }
        else told = result === rent ? '지금과 같습니다.' : '지금보다 매달 ' + won(Math.abs(result - rent)) + (result < rent ? ' 내려갑니다.' : ' 올라갑니다.');
        if (result > rent && rate > most && !safe.over) warn = '계약 중에 보증금을 월세로 돌릴 때는 1년 ' + percent(most) + '가 법 상한입니다. 그 기준이면 월세 ' + won(rentFor(deposit, rent, next.value, most)) + '까지입니다.';
      } else if (rate > 0) {
        result = depositFor(deposit, rent, way === 'whole' ? 0 : next.value, rate);
        if (result < 0) { result = null; told = '보증금을 모두 돌려도 월세는 ' + won(rentFor(deposit, rent, 0, rate)) + '입니다.'; }
        else told = result === deposit ? '지금과 같습니다.' : '지금보다 ' + won(Math.abs(result - deposit)) + (result > deposit ? ' 더 받습니다.' : ' 돌려줍니다.');
        if (result != null && result < deposit && rate > most && !safe.over) warn = '계약 중에 보증금을 월세로 돌릴 때는 1년 ' + percent(most) + '가 법 상한입니다.';
      } else told = '전환율을 0보다 크게 적어 주세요.';
    }
    say('swapName', name); say('swap', result == null ? '-' : won(result)); say('swapWarn', warn);
    say('swapTold', told || (now.wrong || rentNow.wrong || next.wrong || rateTyped.wrong || baseTyped.wrong ? '빨간 숫자를 다시 적어 주세요.' : deposit == null ? '지금 보증금을 넣어 주세요.' : way === 'rent' ? '바꿀 월세를 넣어 주세요.' : '바꿀 보증금을 넣어 주세요.'));

    var up = read('percent', 100), by = up.value == null ? 5 : up.value;
    say('percentTold', up.wrong ? '0~100 사이로 적어 주세요' : '');
    [['raiseDeposit', deposit], ['raiseRent', rentNow.wrong || !ready ? null : rent]].forEach(function(one) { say(one[0], one[1] == null || up.wrong ? '-' : one[1] ? won(raised(one[1], by)) + ' (+' + won(raised(one[1], by) - one[1]) + ')' : '없음'); });
    var free = shop && safe && safe.over;
    out('raiseTold').dataset.tone = !free && by > 5 ? 'warn' : '';
    say('raiseTold', free ? '환산보증금이 기준을 넘어 5% 상한이 없습니다. 주변 시세를 보고 협의합니다.' : by > 5 ? '계약을 이어 갈 때 법으로 올릴 수 있는 폭은 5%까지입니다.' : shop ? '세입자가 처음 계약부터 10년 안에 계약을 이어 갈 때 5%까지 올릴 수 있습니다. 올린 지 1년 안에는 다시 못 올립니다.' : '세입자가 계약갱신요구권을 쓰면 5%까지 올릴 수 있습니다. 올린 지 1년 안에는 다시 못 올립니다.');

    var rule = protection(state.kind, state.region, 0, 0);
    say('sumName', shop ? '환산보증금' : '보증금'); say('sum', safe ? won(safe.sum) : '-');
    say('first', !safe ? '-' : safe.first ? '최대 ' + won(safe.first) : '해당 없음');
    out('verdict').dataset.tone = free ? 'over' : safe && shop ? 'inside' : '';
    say('verdict', !shop ? '' : !safe ? '기준은 ' + won(rule.limit) + '입니다.' : free ? won(rule.limit) + ' 기준을 ' + won(safe.sum - rule.limit) + ' 넘습니다' : won(rule.limit) + ' 기준 안에 있습니다');
    say('safeTold', (shop ? '환산보증금은 보증금에 월세의 100배를 더한 금액입니다. ' + (free ? '10년 갱신 요구, 권리금 보호, 새 주인에게도 계약을 주장할 권리는 그대로 있습니다. 확정일자로 먼저 받을 권리는 없습니다. ' : '') : '전입신고와 확정일자를 갖추면 보증금 전체를 순서대로 보호받습니다. ') +
      '먼저 받는 돈은 ' + (shop ? '환산보증금이 ' : '보증금이 ') + won(rule.small) + ' 이하일 때 해당합니다. 근저당이 예전에 잡힌 건물은 그때 기준이 적용됩니다.');
  }
  // The lease listing whose detail was opened last fills in the first two amounts.
  function chosen() {
    var key = String(global.selectedItemKey || ''), item = key && (global.allItems || []).find(function(one) { return String(one && one.key || '') === key; });
    return item && !(global.JSListingTradeV1 && global.JSListingTradeV1.isSale(item)) && Number(item.deposit) + Number(item.rent) > 0 ? item : null;
  }
  function open() {
    if (!dialog) build();
    if (dialog.open) return;
    var item = chosen(), key = item ? String(item.key) : '';
    if (item && key !== shown) {
      state.kind = 'shop'; input('rate').value = kept('rate-shop'); input('deposit').value = String(Number(item.deposit) || 0); input('rent').value = String(Number(item.rent) || 0); input('nextDeposit').value = input('nextRent').value = '';
      from(String(item.address || '고른 매물') + ' 조건을 넣었습니다');
    }
    shown = key; draw(); dialog.showModal();
    if (!global.JSNewVersionV1.isPhone()) input(input('deposit').value ? 'nextDeposit' : 'deposit').focus({preventScroll: true});
  }
  // The menu of a phone: under the size of a new building.
  function menu() {
    var after = document.querySelector('.jsm-more-grid-v1 [data-mobile-action="build-capacity"]'); if (!after || document.getElementById('nvLeaseMore')) return !!after;
    var button = after.cloneNode(true); button.id = 'nvLeaseMore'; button.removeAttribute('data-mobile-action');
    button.querySelector('svg').innerHTML = '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M16 7.5l3 3"/>';
    button.querySelector('strong').textContent = '임대차 계산'; button.querySelector('small').textContent = '상가·주택, 전월세 전환';
    button.addEventListener('click', function() { document.querySelector('.jsm-more-sheet-v1 [data-mobile-action="close-more"]').click(); open(); });
    after.after(button); return true;
  }
  if (!menu()) new MutationObserver(function(_, watch) { if (menu()) watch.disconnect(); }).observe(document.body || document.documentElement, {childList: true});
})(typeof window === 'undefined' ? globalThis : window);
