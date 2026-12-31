/* Inheritance calculator (/new): what the heirs of a building owner would pay,
 * whether the cash is there, and what giving or selling a part now changes.
 * Amounts are in 만원 and nothing is saved or sent. The rules were read in the
 * law on 2026-12-30 (with the changes of 2026-12-22): 상속세 및 증여세법 제13조,
 * 제14조, 제18조~제24조, 제26조, 제28조, 제47조, 제53조, 제56조, 제58조, 제61조,
 * 제69조~제72조 and 시행령 제9조, 제17조, 제20조의4, 제50조, 지방세법 제10조의2,
 * 제11조, 제151조, 소득세법 제55조, 제95조, 제103조, 제104조. */
(function(global) {
  'use strict';
  // 국세기본법 시행규칙 제19조의3: the yearly interest on tax that is paid over years.
  var INTEREST = 3.1, MOST_YEARS = 10;
  function pos(value) { return Math.max(0, Number(value) || 0); }
  // 제26조: [up to, percent, less].
  var RATES = [[10000, 10, 0], [50000, 20, 1000], [100000, 30, 6000], [300000, 40, 16000], [Infinity, 50, 46000]];
  function step(base) { return RATES.find(function(one) { return base <= one[0]; }); }
  // 제25조 and 제55조: under 50만원 there is no tax.
  function progressive(base) { if (base < 50) return 0; var one = step(base); return base * one[1] / 100 - one[2]; }
  var INCOME = [[1400, 6, 0], [5000, 15, 126], [8800, 24, 576], [15000, 35, 1544], [30000, 38, 1994], [50000, 40, 2594], [100000, 42, 3594], [Infinity, 45, 6594]];

  // 제22조.
  function financial(net) { return net <= 0 ? 0 : net <= 2000 ? net : Math.min(20000, Math.max(2000, net * .2)); }
  // 제53조, for one child of age who gets `now` after `before` within ten years.
  function giftTax(now, before) {
    var base = pos(pos(now) + pos(before) - 5000), old = pos(pos(before) - 5000), tax = progressive(base), paid = base > 0 ? Math.min(progressive(old), tax * old / base) : 0;
    return {base: base, tax: pos(tax - paid) * .97};
  }

  // The tax on what a person leaves. `who`: spouse, children, spouseGets (null: the share of the law),
  // giftSpouse and giftKids of the last ten years, funeral, more (other personal deductions), live (제23조의2).
  function inherit(who) {
    var spouse = !!who.spouse, kids = Math.max(0, Math.floor(who.children || 0)), loan = pos(who.loan), deposit = pos(who.deposit), total = pos(who.real) + pos(who.money) + pos(who.other);
    var debts = Math.min(total, loan + deposit), funeral = Math.min(1500, Math.max(500, pos(who.funeral))), giftSpouse = spouse ? pos(who.giftSpouse) : 0, giftKids = kids ? pos(who.giftKids) : 0, gifts = giftSpouse + giftKids;
    var left = pos(total - loan - deposit - funeral), taxed = left + gifts;
    // 민법 제1009조. Without children the spouse counts here as the only heir.
    var share = spouse ? kids ? 1.5 / (1.5 + kids) : 1 : 0, net = total - debts, gets = spouse ? who.spouseGets == null ? net * share : Math.min(net, pos(who.spouseGets)) : 0;
    var spouseBase = pos(giftSpouse - 60000), kidBase = kids ? pos(giftKids / kids - 5000) * kids : 0;
    var most = Math.min(300000, pos((net + gifts) * share - spouseBase)), forSpouse = spouse ? Math.max(50000, Math.min(gets, most)) : 0;
    var alone = spouse && !kids, own = 20000 + kids * 5000 + pos(who.more), lump = alone ? own : Math.max(50000, own);
    var forMoney = financial(pos(who.money) - loan), live = Math.min(60000, pos(who.live)), wanted = lump + forSpouse + forMoney + live;
    // 제24조: gifts that were added are taken out of the room for deductions again.
    var room = pos(taxed - (taxed > 50000 ? spouseBase + kidBase : 0)), deducted = Math.min(wanted, room), base = pos(taxed - deducted), full = progressive(base);
    // 제28조: the tax of those gifts, up to their part of the base.
    var paid = taxed > 50000 && base > 0 ? Math.min(progressive(spouseBase) + (kids ? progressive(kidBase / kids) * kids : 0), full * Math.min(1, (spouseBase + kidBase) / base)) : 0;
    var filed = (full - paid) * .03;
    return {total: total, debts: debts, funeral: Math.min(funeral, pos(total - loan - deposit)), gifts: gifts, taxed: taxed, lump: lump, spouse: forSpouse, spouseGets: gets, money: forMoney, live: live, deducted: deducted, cut: wanted - deducted, base: base, rate: base < 50 ? 0 : step(base)[1], full: full, paid: paid, filed: filed, tax: pos(full - paid - filed), net: net};
  }
  // 제71조: over 2,000만원, up to ten years, each part more than 1,000만원; the first is due with the return.
  function instalments(tax) {
    if (!(tax > 2000)) return null;
    var years = Math.min(MOST_YEARS, Math.ceil(tax / 1000) - 2); if (years < 1) return null;
    var part = tax / (years + 1);
    return {years: years, part: part, first: part * years * INTEREST / 100};
  }
  // 지방세법 제11조, 제151조 and 농어촌특별세법 제5조: 2.8 + 0.16 + 0.2 and 3.5 + 0.3 + 0.2.
  function acquireByDeath(official) { return pos(official) * .0316; }
  function acquireByGift(value) { return pos(value) * .04; }
  // A building that is no home of the owner, with the local tax of a tenth.
  function saleTax(price, cost, years) {
    var gain = pos(price - cost), held = Math.floor(pos(years)), off = held >= 3 ? Math.min(30, held * 2) : 0, base = pos(gain * (1 - off / 100) - 250), one = INCOME.find(function(row) { return base <= row[0]; });
    var tax = pos(base * one[1] / 100 - one[2]); if (held < 2) tax = Math.max(tax, base * (held < 1 ? .5 : .4));
    return {gain: gain, off: off, base: base, tax: tax * 1.1};
  }
  // 제61조 제5항: a let building counts for its deposits and the rent of a year at 12% when that is more; 제66조: never less than its debts.
  function officialValue(one) { return one.official > 0 ? Math.max(one.official, one.rent > 0 || one.deposit > 0 ? pos(one.deposit) + pos(one.rent) * 100 : 0, pos(one.loan) + pos(one.deposit)) : null; }
  function sums(buildings) {
    var all = {real: 0, loan: 0, deposit: 0, rent: 0, official: 0, byOfficial: 0, known: buildings.length > 0, guessed: false};
    buildings.forEach(function(one) {
      var said = officialValue(one), value = one.price > 0 ? one.price : said || 0;
      if (!(one.price > 0) && said) all.guessed = true;
      if (!said) all.known = false;
      all.real += value; all.official += pos(one.official); all.byOfficial += said || value; all.loan += pos(one.loan); all.deposit += pos(one.deposit); all.rent += pos(one.rent);
    });
    return all;
  }
  function estate(who, all, change) { return inherit(Object.assign({}, who, {real: all.real, loan: all.loan, deposit: all.deposit}, change)); }
  // Leaving all of it, against giving `amount` of it to the children first.
  function gifted(who, all, amount) {
    var kids = Math.max(1, who.children || 0), give = Math.min(pos(amount), all.real), each = giftTax(give / kids, pos(who.giftKids) / kids), left = all.real > 0 ? 1 - give / all.real : 1;
    var now = each.tax * kids, entry = acquireByGift(give), rest = {real: all.real - give};
    var late = estate(who, all, Object.assign({giftKids: 0, giftSpouse: 0}, rest)), soon = estate(who, all, Object.assign({giftKids: pos(who.giftKids) + give}, rest)), later = acquireByDeath(all.official * left);
    return {give: give, tax: now, entry: entry, now: now + entry, late: late.tax + later, soon: soon.tax + later};
  }
  // Selling one building: its debts are paid back and the rest is cash.
  function sold(who, all, one, cost, years) {
    var price = one.price > 0 ? one.price : officialValue(one) || 0, tax = saleTax(price, cost, years), cash = price - tax.tax - pos(one.loan) - pos(one.deposit), short = pos(-cash), money = pos(who.money) + pos(cash);
    var after = estate(who, all, {real: all.real - price, loan: all.loan - pos(one.loan) + short, deposit: all.deposit - pos(one.deposit), money: money});
    return {price: price, sale: tax, cash: cash, money: money, after: after, entry: acquireByDeath(all.official - pos(one.official))};
  }
  // '크로바아파트 101동 1302호' or '둔산동 909 14동 1502호': the place, the 동 and the 호.
  function flatOf(text) {
    var got = text.match(/^(.*?\S)\s+(?:제?(\d{1,4}|[A-Za-z가-힣])\s*동\s*)?(?:제?\s*)([A-Za-z가-힣]?\s*-?\d{1,4})\s*호$/) || text.match(/^(.*[^\s동리가산])\s+(\d{1,4})-(\d{3,4})$/);
    return got ? {place: got[1], dong: got[2] || '', ho: got[3]} : {place: text, dong: '', ho: ''};
  }
  // The flat asked for among those with its number; without a 동 only when no other 동 has that number.
  function pickFlat(rows, dong, ho, name) {
    var found = rows.filter(function(one) { return one.ho === name(ho); }), dongs = found.map(function(one) { return one.dong; }), exact = found.filter(function(one) { return one.dong === name(dong); });
    if (exact.length === 1) return {flat: exact[0]};
    if (found.length === 1 && (!name(dong) || !found[0].dong)) return {flat: found[0]};
    dongs = dongs.filter(function(one, index) { return one && dongs.indexOf(one) === index; }).sort(function(a, b) { return a.localeCompare(b, 'ko', {numeric: true}); });
    if (!found.length || !dongs.length) return {told: '그 동·호수를 찾지 못했습니다. 다시 확인해 주세요.'};
    return {told: name(ho) + '호가 있는 동은 ' + dongs.slice(0, 12).join(', ') + (dongs.length > 12 ? ' 등' : '') + '입니다. 동을 넣어 주세요.'};
  }
  // What was taken off, in one line under the tax.
  function takenOff(now, alone, won) {
    if (now.cut > 0 && now.base > 0) return '공제 한도까지 ' + won(now.deducted) + '을 뺀 금액';
    var off = [[alone ? '기초공제' : now.lump > 50000 ? '기초·인적공제' : '일괄공제', now.lump], ['배우자공제', now.spouse], ['금융재산공제', now.money], ['같이 산 집 공제', now.live]].filter(function(one) { return one[1] > 0; });
    return off.map(function(one) { return one[0] + ' ' + won(one[1]); }).join(', ') + (now.tax ? '을 뺀 금액' : '을 빼면 낼 세금이 없습니다.');
  }
  global.JSEstateCalculatorV1 = {flatOf: flatOf, pickFlat: pickFlat, takenOff: takenOff, progressive: progressive, financial: financial, giftTax: giftTax, inherit: inherit, instalments: instalments, acquireByDeath: acquireByDeath, acquireByGift: acquireByGift, saleTax: saleTax, officialValue: officialValue, sums: sums, gifted: gifted, sold: sold, open: open};
  if (!global.document || document.documentElement.dataset.ui !== 'new') return;

  var dialog = null, buildings = [], state = {spouse: true, children: 2, view: 'now', sell: 0}, shown = '', made = 0;
  function amount(text) { return global.JSPurchaseReviewV1.amount(text); }
  function won(value) { return global.JSPurchaseReviewV1.won(Math.round(value)); }
  // A tax is an estimate: from 1억 on it is said to the 10만원.
  function about(value) { return global.JSPurchaseReviewV1.won(value >= 10000 ? Math.round(value / 10) * 10 : Math.round(value)); }
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(char) { return '&#' + char.charCodeAt(0) + ';'; }); }
  function out(name) { return dialog.querySelector('[data-estate-out="' + name + '"]'); }
  function say(name, text) { out(name).textContent = text; }
  function field(name, label, unit, hint, attr) {
    return '<label data-estate-row="' + name + '"><span>' + label + '</span><span class="nv-estate-input"><input type="text" inputmode="' + (unit === '년' ? 'numeric' : 'text') + '" autocomplete="off" ' + (attr || 'data-estate') + '="' + name + '" placeholder="' + (hint || '') + '"><em>' + unit + '</em></span><small></small></label>';
  }
  function choice(name, label, options) {
    return '<div class="nv-estate-choice" role="group" aria-label="' + label + '">' + options.map(function(one) { return '<button type="button" data-estate-set="' + name + '" data-value="' + one[0] + '">' + one[1] + '</button>'; }).join('') + '</div>';
  }
  function build() {
    dialog = document.createElement('dialog'); dialog.id = 'nvEstate'; dialog.setAttribute('aria-labelledby', 'nvEstateTitle');
    dialog.innerHTML = '<header><h2 id="nvEstateTitle">상속세 계산</h2><button type="button" data-estate-act="reset">새로 하기</button><button type="button" data-estate-act="close" aria-label="상속세 계산 닫기">×</button></header>' +
      '<div class="nv-estate-body"><div class="nv-estate-asks"><section><h3>가족</h3><div class="nv-estate-family"><div><span>배우자</span>' + choice('spouse', '배우자', [['1', '있음'], ['', '없음']]) + '</div>' +
      '<div><span>자녀</span><div class="nv-estate-count" role="group" aria-label="자녀 수"><button type="button" data-estate-act="fewer" aria-label="자녀 한 명 빼기">−</button><b data-estate-out="children" aria-live="polite"></b><button type="button" data-estate-act="more" aria-label="자녀 한 명 더하기">+</button></div></div></div></section>' +
      '<section><h3>부동산</h3><div data-estate-buildings></div><button type="button" class="nv-estate-add" data-estate-act="add">부동산 하나 더 넣기</button></section>' +
      '<section><h3>현금</h3>' + field('money', '예금·주식·보험', '만원', '예: 2억') + '</section>' +
      '<details class="nv-estate-more"><summary>더 정확하게</summary><div class="nv-estate-pair">' + field('other', '그 밖의 재산', '만원', '자동차, 회원권 등') + field('spouseGets', '배우자가 받을 재산', '만원', '법정 몫') + field('giftKids', '10년 안에 자녀에게 준 것', '만원', '합계') + field('giftSpouse', '10년 안에 배우자에게 준 것', '만원', '합계') + field('funeral', '장례비', '만원', '500') + field('live', '같이 산 집 공제', '만원', '최대 6억') + field('more', '미성년·장애인 등 공제', '만원', '합계') + '</div></details></div>' +
      '<div class="nv-estate-result">' + choice('view', '무엇을 볼지', [['now', '그대로 상속'], ['gift', '미리 증여'], ['sell', '일부 매각']]) +
      '<section data-estate-view="now"><div class="nv-estate-answer" aria-live="polite"><span>예상 상속세</span><strong data-estate-out="tax"></strong><p class="nv-estate-off" data-estate-out="off"></p><p data-estate-out="range"></p><div class="nv-estate-bar" aria-hidden="true"><i data-part="tax"></i><i data-part="entry"></i><i data-part="left"></i></div><dl data-estate-list="parts"></dl></div>' +
      '<p class="nv-estate-cash" data-estate-out="cash"></p><p class="nv-estate-note" data-estate-out="years"></p><details><summary>계산 내역</summary><table><tbody data-estate-lines></tbody></table></details></section>' +
      '<section data-estate-view="gift"><h3>자녀에게 얼마를 줄까요?</h3>' + field('give', '지금 증여할 금액', '만원', '예: 5억') + '<div class="nv-estate-steps" role="group" aria-label="증여할 금액 고르기">' + [['10000', '1억'], ['30000', '3억'], ['50000', '5억'], ['100000', '10억']].map(function(one) { return '<button type="button" data-estate-give="' + one[0] + '">' + one[1] + '</button>'; }).join('') + '</div><div data-estate-out="gift"></div><p class="nv-estate-note" data-estate-out="giftTold"></p></section>' +
      '<section data-estate-view="sell"><h3>어느 부동산을 팔까요?</h3><div class="nv-estate-choice" role="group" aria-label="팔 부동산" data-estate-sells></div><div class="nv-estate-pair">' + field('cost', '산 금액과 들어간 비용', '만원', '예: 8억') + field('held', '갖고 있던 기간', '년', '예: 12') + '</div><div data-estate-out="sell"></div><p class="nv-estate-note" data-estate-out="sellTold"></p></section>' +
      '<p class="nv-estate-note" data-estate-out="told"></p></div></div>' +
      '<button type="button" class="nv-estate-jump" data-estate-act="jump"><span>예상 상속세</span><b data-estate-out="jump"></b><em>결과 보기</em></button>';
    document.body.append(dialog);
    // On a phone the result lies below the questions, so its sum stays in sight until it is reached.
    new IntersectionObserver(function(seen) { dialog.toggleAttribute('data-at-result', seen[seen.length - 1].isIntersecting); }, {root: dialog.querySelector('.nv-estate-body'), rootMargin: '0px 0px -30% 0px'}).observe(dialog.querySelector('.nv-estate-result'));
    dialog.addEventListener('click', function(event) {
      var button = event.target.closest('button');
      if (event.target === dialog) { dialog.close(); return; }
      if (!button) return;
      if (button.dataset.estateSet) { state[button.dataset.estateSet] = button.dataset.estateSet === 'spouse' ? !!button.dataset.value : button.dataset.value; draw(); return; }
      if (button.dataset.estateGive) { input('give').value = Number(button.dataset.estateGive).toLocaleString('ko-KR'); draw(); return; }
      if (button.dataset.estateSell) { state.sell = Number(button.dataset.estateSell); draw(); return; }
      if (button.dataset.estatePick) { var here = buildingOf(button), picked = here.picks[Number(button.dataset.estatePick)]; here.address = picked.name; here.lot = {from: picked.name, at: picked.address}; put(here, 'address', picked.name); look(here); return; }
      if (button.dataset.estateAct) acts[button.dataset.estateAct](button);
    });
    dialog.addEventListener('input', function(event) {
      event.stopPropagation(); var one = buildingOf(event.target), name = event.target.dataset.building;
      // Another address or another flat: the price found for the one before goes.
      if (one && (name === 'address' || event.target.dataset.flat)) {
        one.asked = (one.asked || 0) + 1; one.looking = false; one.told = ''; if (one.found) { one.found = false; one.official = null; put(one, 'official', ''); }
        if (event.target.dataset.flat) one[event.target.dataset.flat] = event.target.value.trim(); else { one.address = event.target.value; one.flat = one.picks = null; one.home = false; flat(one, '', ''); }
      }
      else if (one) { var value = amount(event.target.value); one[name] = value; if (name === 'official') { one.found = false; one.told = ''; } }
      draw();
    });
    // Nothing here is saved, so the back button must not ask about unsaved entries.
    dialog.addEventListener('change', function(event) {
      event.stopPropagation(); var node = event.target, place = node.dataset.building === 'address' || !!node.dataset.flat, value = !place && amount(node.value);
      if (value && node.dataset.estate !== 'held') node.value = value.toLocaleString('ko-KR');
      if (place) look(buildingOf(node));
    });
    dialog.addEventListener('keydown', function(event) { if (event.key === 'Enter' && (event.target.dataset.building === 'address' || event.target.dataset.flat)) { event.preventDefault(); look(buildingOf(event.target)); } });
  }
  function input(name) { return dialog.querySelector('[data-estate="' + name + '"]'); }
  function boxOf(one) { return dialog.querySelector('[data-estate-building="' + one.id + '"]'); }
  function buildingOf(node) { var box = node.closest('[data-estate-building]'); return box && buildings.find(function(one) { return String(one.id) === box.dataset.estateBuilding; }); }
  function put(one, name, value) { boxOf(one).querySelector('[data-building="' + name + '"]').value = value; }
  function flat(one, dong, ho) { one.dong = dong; one.ho = ho; boxOf(one).querySelector('[data-flat=dong]').value = dong; boxOf(one).querySelector('[data-flat=ho]').value = ho; }
  function addBuilding(from) {
    var one = Object.assign({id: ++made, address: '', price: null, official: null, loan: null, deposit: null, rent: null, told: '', dong: '', ho: ''}, from), box = document.createElement('article');
    buildings.push(one); box.dataset.estateBuilding = one.id;
    box.innerHTML = '<div class="nv-estate-place"><input type="text" autocomplete="off" data-building="address" aria-label="부동산 주소" placeholder="주소나 아파트 이름"><button type="button" data-estate-act="find">공시가격 찾기</button><button type="button" data-estate-act="remove" aria-label="이 부동산 빼기">×</button></div><p class="nv-estate-note" data-building-told role="status"></p><div class="nv-estate-choice" role="group" aria-label="어느 곳인지 고르기" data-estate-picks hidden></div>' +
      '<div class="nv-estate-pair nv-estate-flat" hidden>' + [['dong', '동', '없으면 비움'], ['ho', '호수', '예: 1302']].map(function(name) { return '<label><span>' + name[1] + '</span><span class="nv-estate-input"><input type="text" autocomplete="off" data-flat="' + name[0] + '" placeholder="' + name[2] + '"><em>' + name[1][0] + '</em></span></label>'; }).join('') + '</div><div class="nv-estate-pair">' +
      field('price', '시세', '만원', '예: 15억', 'data-building') + field('official', '공시가격', '만원', '주소로 찾기', 'data-building') + field('loan', '대출', '만원', '없으면 비움', 'data-building') + field('deposit', '보증금 합계', '만원', '없으면 비움', 'data-building') + field('rent', '월세 합계', '만원', '없으면 비움', 'data-building') + '</div>';
    dialog.querySelector('[data-estate-buildings]').append(box);
    ['price', 'official', 'loan', 'deposit', 'rent'].forEach(function(name) { if (one[name]) put(one, name, Number(one[name]).toLocaleString('ko-KR')); });
    put(one, 'address', one.address); return one;
  }
  var WHY = {unit: '구분상가나 오피스텔 호실은 공시가격을 직접 넣어 주세요.', ho: '동과 호수를 넣으면 공시가격을 찾습니다.', pick: '어느 곳인지 골라 주세요.', place: '그 이름의 아파트나 빌라를 찾지 못했습니다. 지번 주소로 넣어 주세요 (예: 둔산동 909).', area: '건축물대장에 면적이 없습니다. 공시가격을 직접 넣어 주세요.', year: '건축물대장에 준공일이 없습니다. 공시가격을 직접 넣어 주세요.', structure: '건축물대장의 구조를 알 수 없습니다. 공시가격을 직접 넣어 주세요.', land: '땅 면적이나 공시지가가 없습니다. 공시가격을 직접 넣어 주세요.', failed: '공시가격을 받지 못했습니다. 주소를 확인하고 다시 눌러 주세요.'};
  // The lots a text can mean: a lot number is one, a road address or the name of a block of flats is asked of the map.
  function locate(text) {
    var parse = global.JSParcelExternalLinksV1.parseAddress; if (parse(text)) return Promise.resolve([{name: text, address: text}]);
    var services = global.kakao && global.kakao.maps && global.kakao.maps.services, road = /[로길]\s*\d/.test(text), name = text.replace(/^대전(?:광역시|시)?\s*/, '');
    var query = /^(서울|부산|대구|인천|광주|울산|세종|경기|강원|충북|충남|충청|전북|전남|전라|경북|경남|경상|제주)|^\S+[시군]\s/.test(name) ? name : '대전 ' + name;
    return new Promise(function(resolve, reject) {
      global.setTimeout(function() { reject(Error('map')); }, 8000);
      function done(rows, status) {
        if (status !== services.Status.OK && status !== services.Status.ZERO_RESULT) { reject(Error('map')); return; }
        var seen = {}, places = (status === services.Status.OK ? rows : []).map(function(row) { return road ? {name: text, address: String(row.address && row.address.address_name || '')} : {name: String(row.place_name || ''), address: /주거시설/.test(row.category_name) ? String(row.address_name || '') : ''}; })
          .filter(function(one) { var fresh = one.address && parse(one.address) && !seen[one.address]; seen[one.address] = true; return fresh; });
        function plain(value) { return value.replace(/\s|아파트$/g, ''); }
        var same = places.filter(function(one) { return plain(one.name) === plain(name); }); resolve(same.length === 1 ? same : places.slice(0, 4));
      }
      if (road) new services.Geocoder().addressSearch(query, done); else new services.Places().keywordSearch(query, done);
    });
  }
  // Each flat has a published price of its own, its land included.
  function flatPrice(one) {
    var standard = global.JSBuildingStandardV1, home = one.flat; if (!one.ho) return Promise.resolve({missing: 'ho'});
    return standard.readFlats(home.pnu, home.year, {hoNm: one.ho.replace(/\s*호$/, ''), numOfRows: 1000}).then(function(got) {
      // Some small ones write A 302 for the flat; their whole list is short.
      return got.total || home.total > 1000 ? got : standard.readFlats(home.pnu, home.year, {numOfRows: 1000});
    }).then(function(got) {
      var hit = pickFlat(got.rows, one.dong, one.ho, standard.flatName), it = hit.flat; if (!it) return hit;
      return {home: true, total: Math.round(it.won / 10000), told: it.year + '년 공동주택가격입니다. ' + it.name + (it.dong ? ' ' + it.dong + '동' : '') + ' ' + it.ho + '호, 전용 ' + it.area + '㎡.'};
    });
  }
  function officialOf(one, text, stale) {
    if (one.flat) return flatPrice(one);
    return (one.lot && one.lot.from === text ? Promise.resolve([{address: one.lot.at}]) : locate(text)).then(function(places) {
      if (stale()) return {};
      if (places.length !== 1) { one.picks = places; return {missing: places.length ? 'pick' : 'place'}; }
      var lot = places[0].address, year = new Date().getFullYear(); one.lot = {from: text, at: lot};
      return global.JSParcelExternalLinksV1.resolve(lot).then(function(parcel) {
        return global.JSBuildingStandardV1.readFlats(parcel.pnu, year).then(function(got) { return got.total ? {pnu: parcel.pnu, total: got.total, year: got.rows.length ? got.rows[0].year : year} : null; }, function() { return null; });
      }).then(function(home) {
        if (stale()) return {};
        if (!home) return global.JSPurchaseReviewV1.officialPrice(lot);
        one.flat = home; one.home = true; return flatPrice(one);
      });
    });
  }
  function look(one) {
    var address = one && one.address.trim(); if (!address || one.looking || one.official != null) return;
    var parts = flatOf(address); if (parts.ho && !one.ho) flat(one, parts.dong, parts.ho);
    // Another address typed meanwhile, or a price written by hand, makes this answer an old one.
    var asked = one.asked = (one.asked || 0) + 1; one.looking = true; one.picks = null; one.told = one.flat ? '공시가격을 찾는 중입니다.' : '공시가격을 찾는 중입니다. 처음 보는 건물은 1분쯤 걸립니다.'; draw();
    function stale() { return one.asked !== asked || buildings.indexOf(one) < 0; }
    officialOf(one, parts.place, stale).catch(function() { return {missing: 'failed'}; }).then(function(got) {
      if (stale()) return;
      one.looking = false; if (got.home) one.home = true;
      if (got.total > 0 && one.official == null) { one.official = got.total; one.found = true; put(one, 'official', got.total.toLocaleString('ko-KR')); one.told = got.told; }
      else one.told = one.official == null ? got.told || WHY[got.missing] || WHY.failed : '';
      var box = boxOf(one), next = got.missing === 'ho' && box.querySelector('.nv-estate-place').contains(document.activeElement); draw(); if (next) box.querySelector('[data-flat=dong]').focus();
    });
  }
  var acts = {
    close: function() { dialog.close(); },
    jump: function() { dialog.querySelector('.nv-estate-result').scrollIntoView(); },
    reset: function() { clear(); addBuilding(); draw(); dialog.querySelector('.nv-estate-body').scrollTop = 0; },
    more: function() { state.children = Math.min(9, state.children + 1); draw(); },
    fewer: function() { state.children = Math.max(0, state.children - 1); draw(); },
    add: function() { var one = addBuilding(); draw(); boxOf(one).querySelector('input').focus(); },
    find: function(button) { var one = buildingOf(button); if (!one.address.trim()) { one.told = '주소를 먼저 넣어 주세요.'; draw(); boxOf(one).querySelector('input').focus(); return; } if (one.found) { one.found = false; one.official = null; put(one, 'official', ''); } if (one.official != null) { one.told = '공시가격 칸을 비우면 주소로 찾습니다.'; draw(); return; } look(one); },
    remove: function(button) { var one = buildingOf(button), at = buildings.indexOf(one); buildings.splice(at, 1); button.closest('article').remove(); state.sell = 0; if (!buildings.length) addBuilding(); draw(); }
  };
  function clear() {
    buildings = []; dialog.querySelector('[data-estate-buildings]').textContent = ''; dialog.querySelectorAll('[data-estate]').forEach(function(node) { node.value = ''; });
    state.spouse = true; state.children = 2; state.view = 'now'; state.sell = 0;
  }
  // Blank is null; what cannot be read is marked and nothing is worked out from it.
  function check(node) {
    var text = node.value.trim(), value = text ? amount(text) : null, wrong = !!text && value == null; node.toggleAttribute('aria-invalid', wrong); node.parentNode.toggleAttribute('data-wrong', wrong);
    var note = node.closest('label').querySelector('small'); note.textContent = wrong ? '다시 적어 주세요. 예: 2억5천' : value >= 10000 ? won(value) : ''; return wrong ? NaN : value;
  }
  function line(name, value, kind) { return '<tr' + (kind ? ' class="nv-estate-sum"' : '') + '><th>' + name + '</th><td>' + value + '</td></tr>'; }
  function compare(rows) {
    return '<table class="nv-estate-compare"><thead><tr><td></td><th scope="col">' + rows[0].join('</th><th scope="col">') + '</th></tr></thead><tbody>' + rows.slice(1).map(function(row, index) {
      return '<tr' + (index === rows.length - 2 ? ' class="nv-estate-sum"' : '') + '><th scope="row">' + row[0] + '</th>' + row.slice(1).map(function(cell) { return '<td>' + cell + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
  }
  function verdict(gain, good, bad) { return '<p class="nv-estate-cash" data-tone="' + (gain > 0 ? 'enough' : 'short') + '">' + (Math.abs(gain) < 1 ? '세금 합계가 같습니다' : (gain > 0 ? good : bad).replace('#', about(Math.abs(gain)))) + '</p>'; }
  function draw() {
    var wrong = false, typed = {};
    dialog.querySelectorAll('[data-estate]').forEach(function(node) { var value = check(node); typed[node.dataset.estate] = value; if (Number.isNaN(value) && !/give|cost|held/.test(node.dataset.estate)) wrong = true; });
    buildings.forEach(function(one) {
      var box = boxOf(one); box.querySelectorAll('label [data-building]').forEach(function(node) { if (Number.isNaN(check(node))) wrong = true; });
      var note = box.querySelector('[data-building-told]'); note.textContent = one.told; note.hidden = !note.textContent; box.querySelector('.nv-estate-flat').hidden = !one.flat;
      var picks = box.querySelector('[data-estate-picks]'); picks.hidden = !(one.picks && one.picks.length); picks.innerHTML = (one.picks || []).map(function(place, index) { return '<button type="button" data-estate-pick="' + index + '">' + esc(place.name + ' (' + place.address.split(' ').slice(-2).join(' ') + ')') + '</button>'; }).join('');
      box.querySelector('[data-estate-act=find]').disabled = !!one.looking; box.querySelector('[data-estate-act=remove]').hidden = buildings.length < 2;
    });
    var who = Object.assign({}, typed, {spouse: state.spouse, children: state.children}), all = sums(buildings), ready = !wrong && all.real + pos(typed.money) + pos(typed.other) > 0;
    say('children', state.children + '명');
    dialog.querySelector('[data-estate-row="spouseGets"]').hidden = dialog.querySelector('[data-estate-row="giftSpouse"]').hidden = !state.spouse; dialog.querySelector('[data-estate-row="giftKids"]').hidden = !state.children;
    dialog.querySelectorAll('[data-estate-set]').forEach(function(button) { var name = button.dataset.estateSet; button.setAttribute('aria-pressed', String(name === 'spouse' ? state.spouse === !!button.dataset.value : state[name] === button.dataset.value)); });
    dialog.querySelectorAll('[data-estate-view]').forEach(function(part) { part.hidden = part.dataset.estateView !== state.view; });
    var now = ready ? estate(who, all) : null, entry = acquireByDeath(all.official), need = now ? now.tax + entry : 0;
    drawNow(now, who, all, entry, need, wrong); drawGift(now, who, all, need, typed); drawSell(now, who, all, need, typed);
    if (global.JSGraphV1) global.JSGraphV1.estate(dialog, {now: now, who: who, all: all, need: need, typed: typed, one: buildings[state.sell] || buildings[0]});
    say('told', '2026년 12월 법령으로 어림한 값이며 저장하지 않습니다. ' + (all.guessed && ready ? '시세가 빈 곳은 공시가격으로 계산해 실제보다 적을 수 있습니다. ' : '') + (!state.children ? state.spouse ? '배우자 혼자 상속받는 것으로 계산했습니다. 부모님이 살아 계시면 달라집니다. ' : '부모님이나 형제가 상속받는 것으로 계산했습니다. ' : '') + '신고 금액은 세무사에게 확인해 주세요.');
  }
  function drawNow(now, who, all, entry, need, wrong) {
    var bar = dialog.querySelector('.nv-estate-bar'), list = dialog.querySelector('[data-estate-list]'), rows = dialog.querySelector('[data-estate-lines]'), cash = out('cash');
    say('tax', !now ? '-' : now.tax ? about(now.tax) : '없음'); say('jump', out('tax').textContent); say('off', now ? takenOff(now, state.spouse && !state.children, won) : ''); bar.hidden = list.hidden = !now; rows.closest('details').hidden = !now; cash.hidden = !now;
    if (!now) { say('range', wrong ? '빨간 숫자를 다시 적어 주세요.' : '부동산 시세부터 넣어 주세요.'); say('years', ''); return; }
    var low = estate(who, Object.assign({}, all, {real: all.real * .9})), high = estate(who, Object.assign({}, all, {real: all.real * 1.1})), left = pos(now.net - need), money = pos(who.money), whole = need + left || 1, plan = instalments(now.tax);
    say('range', all.real && high.tax ? '시세가 10% 낮으면 ' + (low.tax ? about(low.tax) : '없음') + ', 높으면 ' + about(high.tax) : '');
    [['tax', now.tax], ['entry', entry], ['left', left]].forEach(function(one) { bar.querySelector('[data-part=' + one[0] + ']').style.width = one[1] / whole * 100 + '%'; });
    list.innerHTML = [['tax', '상속세', now.tax ? about(now.tax) : '없음'], ['entry', '상속 취득세', all.known ? about(entry) : entry ? about(entry) + ' 이상' : '공시가격 필요'], ['left', '가족에게 남는 재산', about(left)]].filter(function(one) { return one[0] !== 'entry' || all.real; }).map(function(one) { return '<div data-part="' + one[0] + '"><dt>' + one[1] + '</dt><dd>' + one[2] + '</dd></div>'; }).join('');
    cash.dataset.tone = money >= need ? 'enough' : 'short'; cash.textContent = !need ? '낼 세금이 없습니다' : money >= need ? '현금으로 낼 수 있습니다. 내고 ' + about(money - need) + ' 남습니다' : '세금 낼 현금이 ' + about(need - money) + ' 부족합니다';
    say('years', plan ? '상속세는 담보를 맡기면 ' + plan.years + '년까지 나눠 낼 수 있습니다. 신고할 때 ' + about(plan.part) + ', 그 뒤로 해마다 ' + about(plan.part) + '에 이자(연 ' + INTEREST + '%, 첫해 ' + about(plan.first) + ')를 더해 냅니다.' + (all.rent ? ' 지금 월세는 1년에 ' + about(all.rent * 12) + '입니다.' : '') : '');
    var byOfficial = all.known && all.byOfficial < all.real ? estate(who, Object.assign({}, all, {real: all.byOfficial})) : null;
    rows.innerHTML = line('재산 합계', won(now.total)) + (now.debts ? line('대출·보증금', '- ' + won(now.debts)) : '') + line('장례비', '- ' + won(now.funeral)) + (now.gifts ? line('10년 안에 증여한 재산', '+ ' + won(now.gifts)) : '') + line('세금을 매기는 재산', won(now.taxed), 1) +
      line(state.spouse && !state.children ? '기초공제' : now.lump > 50000 ? '기초·인적공제' : '일괄공제', '- ' + won(now.lump)) + (now.spouse ? line('배우자공제', '- ' + won(now.spouse)) : '') + (now.money ? line('금융재산공제', '- ' + won(now.money)) : '') + (now.live ? line('같이 산 집 공제', '- ' + won(now.live)) : '') + (now.cut > 0 && now.base > 0 ? line('공제 한도를 넘은 금액', '+ ' + won(now.cut)) : '') + line('과세표준', won(now.base), 1) +
      line('세율 ' + now.rate + '% 적용', won(now.full)) + (now.paid ? line('증여 때 낸 세금', '- ' + won(now.paid)) : '') + (now.filed ? line('기한 안에 신고 (3%)', '- ' + won(now.filed)) : '') + line('예상 상속세', now.tax ? won(now.tax) : '없음', 1) +
      (byOfficial ? line('공시가격으로만 신고하면', byOfficial.tax ? won(byOfficial.tax) : '없음') + '<tr><td colspan="2">시세가 원칙이라, 공시가격으로 신고하면 국세청이 감정평가를 해서 더 매길 수 있습니다.</td></tr>' : '');
  }
  function drawGift(now, who, all, need, typed) {
    var give = typed.give, box = out('gift'), kids = state.children, ask = !now ? '부동산과 가족을 먼저 넣어 주세요.' : !kids ? '자녀 수를 먼저 넣어 주세요.' : !all.real ? '부동산을 먼저 넣어 주세요.' : Number.isNaN(give) ? '금액을 다시 적어 주세요.' : !give ? '금액을 넣으면 그대로 상속할 때와 비교합니다.' : give > all.real ? '부동산 시세 합계 ' + won(all.real) + '보다 큽니다.' : '';
    dialog.querySelectorAll('[data-estate-give]').forEach(function(button) { button.disabled = !(all.real >= Number(button.dataset.estateGive)); button.setAttribute('aria-pressed', String(give === Number(button.dataset.estateGive))); });
    say('giftTold', ask || '성인 자녀 ' + kids + '명에게 똑같이 주고 세금은 자녀가 내는 것으로 계산했습니다. 부모가 세금까지 내주면 그 돈에도 증여세가 붙습니다. 대출과 보증금은 넘기지 않는 경우이고, 10년 뒤에도 재산이 지금과 같다고 봤습니다. 값이 오를 부동산일수록 미리 주는 쪽이 유리해집니다.');
    if (ask) { box.textContent = ''; return; }
    var got = gifted(who, all, give), late = got.now + got.late, soon = got.now + got.soon;
    box.innerHTML = verdict(need - late, '10년 넘게 지나 상속하면 세금을 # 아낍니다', '10년 넘게 지나 상속해도 세금을 # 더 냅니다') + compare([['그대로 상속', '10년 뒤 상속', '10년 안 상속'], ['지금 낼 세금', '없음', about(got.now), about(got.now)], ['상속 때 낼 세금', about(need), got.late ? about(got.late) : '없음', got.soon ? about(got.soon) : '없음'], ['세금 합계', about(need), about(late), about(soon)]]) +
      '<p class="nv-estate-note">지금 낼 세금은 증여세 ' + (got.tax ? about(got.tax) : '없음') + ', 취득세 ' + about(got.entry) + '입니다.</p>';
  }
  function drawSell(now, who, all, need, typed) {
    var one = buildings[state.sell] || buildings[0], picks = dialog.querySelector('[data-estate-sells]'), box = out('sell');
    picks.innerHTML = buildings.length < 2 ? '' : buildings.map(function(row, index) { return '<button type="button" data-estate-sell="' + index + '" aria-pressed="' + (row === one) + '">' + esc(row.address.trim() || '부동산 ' + (index + 1)) + '</button>'; }).join('');
    picks.hidden = buildings.length < 2; picks.previousElementSibling.textContent = buildings.length < 2 ? '이 부동산을 지금 팔면' : '어느 부동산을 팔까요?';
    var ask = !now ? '부동산과 가족을 먼저 넣어 주세요.' : one.home ? '주택은 1세대 1주택이면 양도세가 없거나 크게 줄어, 여기서는 비교하지 않습니다. 세무사에게 확인해 주세요.' : !(one.price > 0) ? '팔 부동산의 시세를 먼저 넣어 주세요.' : Number.isNaN(typed.cost) || Number.isNaN(typed.held) ? '숫자를 다시 적어 주세요.' : typed.cost == null || typed.held == null ? '산 금액과 갖고 있던 기간을 넣으면 비교합니다.' : '';
    say('sellTold', ask || '상가·건물·사업용 토지 기준입니다. 주택은 다르고, 농사를 직접 짓지 않은 농지나 빈 땅은 세율이 10%p 높습니다. 상속받은 뒤 6개월 안에 팔면 판 금액이 상속 평가액이 되어 양도세가 거의 없습니다. 급하지 않으면 두 방법을 세무사와 비교해 주세요.');
    if (ask) { box.textContent = ''; return; }
    var got = sold(who, all, one, typed.cost, typed.held), after = got.after.tax + got.entry, short = after - got.money, gain = need - got.sale.tax - after;
    box.innerHTML = verdict(gain, '지금 팔면 세금을 # 덜 냅니다', '지금 팔면 세금을 # 더 냅니다') + '<p>' + (short > 0 ? '팔아도 세금 낼 현금은 ' + about(short) + ' 부족합니다.' : gain < 0 ? '대신 상속세 낼 현금은 마련됩니다.' : '상속세 낼 현금도 마련됩니다.') + '</p>' + compare([['그대로 상속', '팔고 상속'], ['양도세', '없음', got.sale.tax ? about(got.sale.tax) : '없음'], ['상속 때 낼 세금', about(need), after ? about(after) : '없음'], ['세금 합계', about(need), about(got.sale.tax + after)]]) +
      '<p class="nv-estate-note">' + won(got.price) + '에 팔아 양도세와 대출·보증금을 빼면 ' + (got.cash >= 0 ? about(got.cash) + '이 남습니다.' : about(-got.cash) + '이 모자랍니다.') + (got.sale.off ? ' 오래 갖고 있던 공제 ' + got.sale.off + '%를 뺐습니다.' : '') + '</p>';
  }
  // The building for sale whose detail was opened last fills in the first one.
  function chosen() {
    var trade = global.JSListingTradeV1, key = String(global.selectedItemKey || ''), item = key && (global.allItems || []).find(function(one) { return String(one && one.key || '') === key; });
    return item && trade && trade.isSale(item) ? item : null;
  }
  function open() {
    if (!dialog) { build(); clear(); addBuilding(); }
    if (dialog.open) return;
    var item = chosen(), key = item ? String(item.key) : '';
    if (item && key !== shown) {
      var detail = global.JSListingTradeV1.saleSummary(item) || {}, blank = buildings.length === 1 && (buildings[0].listed || !buildings[0].address && !(buildings[0].price > 0));
      // What was typed for a family stays: a listing takes the place of an empty building or of the listing before.
      if (blank) { buildings = []; dialog.querySelector('[data-estate-buildings]').textContent = ''; addBuilding({listed: true, address: String(item.address || ''), price: Number(global.JSListingTradeV1.displayPrice(item)) || null, loan: Number(detail.loanAmount) || null, deposit: Number(detail.totalDeposit) || null, rent: Number(detail.monthlyIncome) || null}); shown = key; }
    }
    draw(); dialog.showModal(); if (blank) look(buildings[0]);
  }
  // The menu of a phone: over the size of a new building.
  function menu() {
    var after = document.querySelector('.jsm-more-grid-v1 [data-mobile-action="build-capacity"]'); if (!after || document.getElementById('nvEstateMore')) return !!after;
    var button = after.cloneNode(true); button.id = 'nvEstateMore'; button.removeAttribute('data-mobile-action');
    button.querySelector('svg').innerHTML = '<circle cx="8" cy="7.5" r="3"/><circle cx="17" cy="9.500" r="2.300"/><path d="M2.500 19.500c0-4 2.200-6.500 5.500-6.500s5.500 2.500 5.500 6.500M15.500 14.600c3.300-.8 6 1.200 6 4.900"/>';
    button.querySelector('strong').textContent = '상속세 계산'; button.querySelector('small').textContent = '상속·증여·매각 비교';
    button.addEventListener('click', function() { document.querySelector('.jsm-more-sheet-v1 [data-mobile-action="close-more"]').click(); open(); });
    after.before(button); return true;
  }
  if (!menu()) new MutationObserver(function(_, watch) { if (menu()) watch.disconnect(); }).observe(document.body || document.documentElement, {childList: true});
})(typeof window === 'undefined' ? globalThis : window);
