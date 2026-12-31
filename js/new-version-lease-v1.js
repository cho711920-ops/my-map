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

  var dialog = null, state = {kind: 'shop', view: 'swap', lead: 'nextDeposit', region: 'daejeon'}, shown = '';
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
      choice('view', '무엇을 볼지', [['swap', '전세·월세 바꾸기'], ['raise', '재계약'], ['safe', '세입자 보호']]) +
      '<section data-lease-view="swap"><h3>이렇게 바꾸면</h3><p class="nv-lease-note">한 칸만 적으면 나머지는 저절로 나옵니다.</p><div class="nv-lease-pair">' + field('nextDeposit', '보증금', '만원', '예: 5000') + field('nextRent', '월세', '만원', '예: 80') + '</div>' +
      '<div class="nv-lease-steps" role="group" aria-label="보증금 바꾸기">' + [[-1000, '−1,000'], [-500, '−500'], [500, '+500'], [1000, '+1,000']].map(function(one) { return '<button type="button" data-lease-step="' + one[0] + '" aria-label="보증금 ' + Math.abs(one[0]).toLocaleString('ko-KR') + '만원 ' + (one[0] < 0 ? '내리기' : '올리기') + '">' + one[1] + '</button>'; }).join('') + '<button type="button" data-lease-step="whole">전세로</button></div>' +
      '<div class="nv-lease-answer" aria-live="polite"><strong data-lease-out="swap"></strong><p data-lease-out="swapTold"></p></div><p class="nv-lease-warn" data-lease-out="swapWarn"></p>' +
      '<details class="nv-lease-rate"><summary><span data-lease-out="rate"></span><b>기준 바꾸기</b></summary>' + field('per', '보증금 1,000만원에 월세', '만원') + field('base', '한국은행 기준금리', '%', String(BASE)) + '</details></section>' +
      '<section data-lease-view="raise"><h3>몇 % 올릴까요?</h3><div class="nv-lease-by">' + choice('percent', '올리는 비율', [['3', '3%'], ['4', '4%'], ['5', '5%']]) + field('percent', '직접 적기', '%', '5') + '</div><div class="nv-lease-answer" aria-live="polite"><strong data-lease-out="raise"></strong><p data-lease-out="raiseBy"></p></div><p class="nv-lease-note" data-lease-out="raiseTold"></p></section>' +
      '<section data-lease-view="safe"><h3>어느 지역인가요?</h3>' + choice('region', '지역', [['daejeon', '대전'], ['sejong', '세종'], ['other', '충남·충북']]) + '<p class="nv-lease-verdict" data-lease-out="verdict"></p><dl></dl><p class="nv-lease-note" data-lease-out="safeTold"></p></section></div>';
    document.body.append(dialog);
    dialog.addEventListener('click', function(event) {
      var button = event.target.closest('button');
      if (event.target === dialog || button && button.hasAttribute('data-lease-close')) { dialog.close(); return; }
      if (button && button.hasAttribute('data-lease-clear')) { ['deposit', 'rent', 'nextDeposit', 'nextRent'].forEach(function(name) { input(name).value = ''; }); from(''); draw(); input('deposit').focus({preventScroll: true}); return; }
      if (button && button.dataset.leaseStep) { step(button.dataset.leaseStep); draw(); return; }
      if (!button || !button.dataset.leaseSet) return;
      if (button.dataset.leaseSet === 'percent') input('percent').value = button.dataset.value; else state[button.dataset.leaseSet] = button.dataset.value;
      if (button.dataset.leaseSet === 'kind') input('per').value = kept('per-' + state.kind);
      draw();
    });
    dialog.addEventListener('input', function(event) {
      event.stopPropagation(); var name = event.target.dataset.lease;
      if (name === 'per') kept('per-' + state.kind, event.target.value.trim()); if (name === 'base') kept('base', event.target.value.trim());
      if (name === 'deposit' || name === 'rent') from('');
      if (name === 'nextDeposit' || name === 'nextRent') state.lead = name;
      draw();
    });
    // Nothing here is saved, so the back button must not ask about unsaved entries.
    dialog.addEventListener('change', function(event) { event.stopPropagation(); });
    input('per').value = kept('per-shop'); input('base').value = kept('base');
  }
  // The buttons move the deposit from where it stands, or take the whole rent into it.
  function step(by) {
    if (by === 'whole') { state.lead = 'nextRent'; input('nextRent').value = '0'; return; }
    var next = read('nextDeposit').value, stands = next == null ? read('deposit').value || 0 : next;
    state.lead = 'nextDeposit'; input('nextDeposit').value = String(Math.max(0, stands + Number(by)));
  }
  function from(text) { var line = dialog.querySelector('[data-lease-from]'); line.hidden = !text; line.firstElementChild.textContent = text; }
  // Blank is null; what cannot be read, or a share over 100%, is marked and left out.
  function read(name, most) {
    var node = input(name), text = node.value.trim(), value = text ? amount(text) : null, wrong = !!text && (value == null || most != null && value > most);
    node.toggleAttribute('aria-invalid', wrong); node.parentNode.toggleAttribute('data-wrong', wrong); return {value: wrong ? null : value, wrong: wrong};
  }
  function say(name, text) { out(name).textContent = text; }
  function percent(value) { return value.toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '%'; }
  function terms(deposit, rent) { return !rent ? '전세 ' + won(deposit) : !deposit ? '보증금 없이 월세 ' + won(rent) : '보증금 ' + won(deposit) + ' / 월세 ' + won(rent); }
  function draw() {
    var shop = state.kind === 'shop', lead = state.lead, other = lead === 'nextDeposit' ? 'nextRent' : 'nextDeposit';
    dialog.querySelectorAll('[data-lease-view]').forEach(function(part) { part.hidden = part.dataset.leaseView !== state.view; });
    dialog.querySelector('[data-lease-row="base"]').hidden = shop;
    var baseTyped = read('base', 20), base = baseTyped.value == null ? BASE : baseTyped.value, most = cap(state.kind, base), usual = shop ? 12 : most;
    input('per').placeholder = String(Number((usual / 1.2).toFixed(2)));
    // "보증금 1,000만원에 월세 10만원" is 12% a year.
    var per = read('per', 80), rate = per.value == null ? usual : tidy(per.value * 1.2), now = read('deposit'), rentNow = read('rent'), next = read(lead);
    var deposit = now.value, rent = rentNow.value || 0, ready = deposit != null && !rentNow.wrong && !per.wrong && !baseTyped.wrong, safe = ready ? protection(state.kind, state.region, deposit, rent) : null;
    var result = null, told = '', warn = '';
    if (ready && next.value != null) {
      if (lead === 'nextDeposit') {
        result = rentFor(deposit, rent, next.value, rate);
        if (result < 0) { result = null; told = '월세를 다 없애도 전세 ' + won(depositFor(deposit, rent, 0, rate)) + '입니다. 보증금을 낮춰 주세요.'; }
        else told = Math.abs(result - rent) < .005 ? '지금과 같습니다.' : '월세가 매달 ' + won(Math.abs(result - rent)) + (result < rent ? ' 내려갑니다.' : ' 올라갑니다.');
      } else if (rate > 0) {
        result = depositFor(deposit, rent, next.value, rate);
        if (result < 0) { result = null; told = '보증금을 다 없애도 월세는 ' + won(rentFor(deposit, rent, 0, rate)) + '입니다. 월세를 낮춰 주세요.'; }
        else told = Math.abs(result - deposit) < .005 ? '지금과 같습니다.' : '보증금을 ' + won(Math.abs(result - deposit)) + (result > deposit ? ' 더 받습니다.' : ' 돌려줍니다.');
      } else told = '기준 바꾸기에서 월세를 0보다 크게 적어 주세요.';
      if (result != null && (lead === 'nextDeposit' ? next.value : result) < deposit && rate > most + .01 && !safe.over) warn = '계약 중에 보증금을 월세로 돌릴 때는 보증금 1,000만원에 월세 ' + won(most / 1.2) + '이 법 상한입니다.';
    }
    input(other).value = result == null ? '' : String(Number(result.toFixed(2)));
    ['nextDeposit', 'nextRent'].forEach(function(name) { input(name).parentNode.toggleAttribute('data-made', name === other && result != null); });
    ['deposit', 'rent', 'nextDeposit', 'nextRent'].forEach(function(name) { var value = read(name); say(name + 'Told', value.wrong ? '다시 적어 주세요. 예: 2억5천' : value.value >= 10000 ? won(value.value) : ''); });
    dialog.querySelectorAll('[data-lease-step]').forEach(function(button) { button.disabled = !ready; });
    say('perTold', per.wrong ? '0~80 사이로 적어 주세요' : ''); say('baseTold', baseTyped.wrong ? '0~20 사이로 적어 주세요' : baseTyped.value == null ? BASE_DAY + '부터 ' + BASE + '%' : '');
    say('rate', per.wrong || baseTyped.wrong ? '기준을 다시 적어 주세요' : '보증금 1,000만원 = 월세 ' + won(rate / 1.2) + ' (1년 ' + percent(rate) + ')');
    say('swap', result == null ? '-' : lead === 'nextDeposit' ? terms(next.value, result) : terms(result, next.value)); say('swapWarn', warn);
    say('swapTold', told || (now.wrong || rentNow.wrong || next.wrong || per.wrong || baseTyped.wrong ? '빨간 숫자를 다시 적어 주세요.' : deposit == null ? '위에 지금 보증금부터 넣어 주세요.' : '바꿀 보증금이나 월세를 적거나, 버튼을 눌러 보세요.'));

    var up = read('percent', 100), by = up.value == null ? 5 : up.value, free = shop && safe && safe.over, bad = up.wrong || !ready;
    say('percentTold', up.wrong ? '0~100 사이로 적어 주세요' : '');
    say('raise', bad ? '-' : terms(raised(deposit, by), raised(rent, by)));
    say('raiseBy', up.wrong ? '비율을 다시 적어 주세요.' : !ready ? '위에 지금 보증금부터 넣어 주세요.' : [['보증금', deposit], ['월세', rent]].filter(function(one) { return one[1]; }).map(function(one) { return one[0] + ' ' + won(raised(one[1], by) - one[1]); }).join(', ') + ' 올라갑니다.');
    out('raiseTold').dataset.tone = !free && by > 5 ? 'warn' : '';
    say('raiseTold', free ? '이 상가는 5% 상한이 없습니다. 주변 시세를 보고 협의합니다.' : by > 5 ? '계약을 이어 갈 때 법으로 올릴 수 있는 폭은 5%까지입니다.' : shop ? '세입자가 처음 계약부터 10년 안에 계약을 이어 갈 때 5%까지 올릴 수 있습니다. 올린 지 1년 안에는 다시 못 올립니다.' : '세입자가 계약갱신요구권을 쓰면 5%까지 올릴 수 있습니다. 올린 지 1년 안에는 다시 못 올립니다.');

    var rule = protection(state.kind, state.region, 0, 0), rows = [];
    if (shop) rows.push(['월세 인상 5% 상한', !safe ? '-' : free ? '없음' : '있음'], ['10년까지 계약 연장 요구', safe ? '있음' : '-'], ['권리금 보호', safe ? '있음' : '-']);
    rows.push(['확정일자로 순서 보호', !safe ? '-' : free ? '없음' : '있음'], ['경매 때 먼저 받는 돈', !safe ? '-' : safe.first ? '최대 ' + won(safe.first) : '해당 없음']);
    var list = dialog.querySelector('[data-lease-view="safe"] dl'); list.textContent = '';
    rows.forEach(function(row) { ['dt', 'dd'].forEach(function(tag, index) { var node = document.createElement(tag); node.textContent = row[index]; if (index) node.dataset.tone = row[1] === '없음' ? 'over' : row[1] === '-' || row[1] === '해당 없음' ? '' : 'inside'; list.append(node); }); });
    out('verdict').dataset.tone = free ? 'over' : safe ? 'inside' : '';
    say('verdict', !ready ? '위에 지금 보증금부터 넣어 주세요.' : !shop ? '전입신고와 확정일자를 갖추면 보호받습니다' : free ? '법 기준을 넘어 일부만 보호받습니다' : '법 기준 안에 있습니다');
    say('safeTold', (shop ? (safe ? '보증금에 월세 100배를 더하면 ' + won(safe.sum) + '입니다(환산보증금). ' : '') + '이 금액이 ' + won(rule.limit) + ' 이하면 기준 안입니다. 세입자가 사업자등록과 확정일자를 갖춰야 합니다. ' : '') + '먼저 받는 돈은 ' + (shop ? '환산보증금이 ' : '보증금이 ') + won(rule.small) + ' 이하일 때 해당합니다. 근저당이 예전에 잡힌 건물은 그때 기준이 적용됩니다.');
    dialog.querySelectorAll('[data-lease-set]').forEach(function(button) { var name = button.dataset.leaseSet; button.setAttribute('aria-pressed', String(name === 'percent' ? !up.wrong && String(by) === button.dataset.value : state[name] === button.dataset.value)); });
    if (global.JSGraphV1) global.JSGraphV1.lease(dialog, {view: state.view, kind: state.kind, ready: ready, deposit: deposit, rent: rent, rate: rate, nextDeposit: result == null ? null : lead === 'nextDeposit' ? next.value : result, nextRent: result == null ? null : lead === 'nextDeposit' ? result : next.value, by: by, wrongShare: up.wrong, free: !!free});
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
      state.kind = 'shop'; state.lead = 'nextDeposit'; input('per').value = kept('per-shop'); input('deposit').value = String(Number(item.deposit) || 0); input('rent').value = String(Number(item.rent) || 0); input('nextDeposit').value = input('nextRent').value = '';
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
