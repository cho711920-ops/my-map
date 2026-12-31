/* Purchase review of an open building for sale (/new): beside it on a computer, over the whole screen on a phone. It works
 * out what is really left of the rent after interest, empty rooms and costs, on
 * the cash a purchase needs. Amounts are in 만원. A review is kept in the account's
 * own cloud state, one per listing. The listing changes only through
 * "매물에 반영", which fills in and saves the existing edit form. */
(function(global) {
  'use strict';
  var SCOPE = 'purchaseReviewV1', WIDTH = 392, NARROW = 330, GAP = 12;

  function clean(value) { return String(value == null ? '' : value).trim(); }
  function esc(value) { return clean(value).replace(/[&<>"']/g, function(char) { return '&#' + char.charCodeAt(0) + ';'; }); }

  // "3억5천", "1억 2,000", "500만원", "5000000원" and "500" in 만원.
  function amount(value) {
    var text = clean(value).replace(/[,\s]/g, ''), match;
    if (!text) return null;
    if ((match = /^(\d+(?:\.\d+)?)(만원|만|원)?$/.exec(text))) return match[2] === '원' ? Number(match[1]) / 10000 : Number(match[1]);
    match = /^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)천)?(?:(\d+(?:\.\d+)?)백)?(\d+(?:\.\d+)?)?(?:만원|만|원)?$/.exec(text);
    if (!match || !(match[1] || match[2] || match[3])) return null;
    // "2억5" and "3천5" are said for 2억5천 and 3천5백: ask again instead of adding 5만.
    if (match[4] && !/만원?$/.test(text) && Number(match[4]) < (match[2] || match[3] ? 10 : 100)) return null;
    return Number((Number(match[1] || 0) * 10000 + Number(match[2] || 0) * 1000 + Number(match[3] || 0) * 100 + Number(match[4] || 0)).toFixed(4));
  }
  function won(value) {
    if (value == null || !Number.isFinite(value)) return '-';
    var sign = value < 0 ? '-' : '', rest = Math.round(Math.abs(value) * 10) / 10, uk = Math.floor(rest / 10000), man = Math.round((rest - uk * 10000) * 10) / 10;
    if (!uk && !man) return '0원';
    return sign + (uk ? uk.toLocaleString('ko-KR') + '억' : '') + (uk && man ? ' ' : '') + (man ? man.toLocaleString('ko-KR') + '만' : '') + '원';
  }

  // Reviews saved before 2026-12-26 hold rooms; their sum becomes the total.
  function totals(rooms, full) {
    var used = rooms.filter(function(room) { return full || !room.vacant; });
    function sum(field) { return used.reduce(function(total, room) { return total + (Number(room[field]) || 0); }, 0); }
    return {deposit: sum('deposit'), rent: sum('rent')};
  }
  // Which rules an address falls under. The 조정대상지역 are those of
  // 국토교통부공고 제2025-1223호 and 제2026-882호 (2026-07-01); none lies outside
  // 서울 and 경기. An address without a province is one of 대전.
  function regionOf(address) {
    var text = clean(address).replace(/\s+/g, ' '), name = (/^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|충청북|충청남|전북|전남|전라북|전라남|경북|경남|경상북|경상남|제주)/.exec(text) || ['', '대전'])[1];
    return {name: name, metro: /^(서울|인천|경기)$/.test(name),
      zone: name === '서울' || name === '경기' && /(과천시|광명시|의왕시|하남시|구리시|성남시|수원시 ?(장안|팔달|영통)구|안양시 ?동안구|용인시 ?(수지|기흥)구|화성시 ?동탄구)/.test(text)};
  }
  // Acquisition tax of a sale, as the law stood on 2026-12-26 (amounts in 만원).
  // 지방세법 제11조: a building 4%, a home 1~3% by price. 제13조의2: a company 12%,
  // a 3rd home 8% and a 4th 12%, one home sooner in a 조정대상지역 (제28조의2 leaves
  // out homes with a low official price). 제13조: a young company in the crowded
  // part of the capital area pays 8% for a building. 제151조 adds the education
  // tax, 농어촌특별세법 제5조 the rural tax.
  function acquisitionTax(price, who) {
    if (!(price > 0)) return null;
    var house = who.kind === 'home' ? price : who.kind === 'mixed' ? price * Math.min(100, who.share || 0) / 100 : 0, shop = price - house, homes = who.homes || 1, count = homes + (who.zone && homes > 1 && !(homes === 2 && who.moving) ? 1 : 0), young = who.company && who.young;
    var level = who.cheap ? 0 : who.company || count >= 4 ? 2 : count === 3 ? 1 : 0;
    var plain = house <= 60000 ? 1 : house <= 90000 ? Math.round((house * 2 / 30000 - 3) * 100) / 100 : 3, rate = [plain, 8, 12][level];
    var main = house * rate / 100, relief = who.first && !who.company && homes === 1 && house > 0 && house <= 120000 ? Math.min(200, main) : 0;
    var education = (house * (level ? 0.4 : plain / 10) + shop * (young ? 1.2 : 0.4)) / 100, rural = (house * (who.big ? [0.2, 0.6, 1][level] : 0) + shop * 0.2) / 100;
    // 제151조 제1항 제1호: the education tax falls by the same part as the reduced tax.
    if (relief) education -= house * plain / 1000 * relief / main;
    main += shop * (young ? 0.08 : 0.04);
    return {main: main, education: education, rural: rural, relief: relief, total: main + education + rural - relief, heavy: level > 0,
      houseRate: Math.round((rate + (level ? 0.4 : plain / 10) + (who.big ? [0.2, 0.6, 1][level] : 0)) * 100) / 100, shopRate: young ? 9.4 : 4.6};
  }
  // VAT of a sale (부가가치세법 제26조, 제29조 제9항, 시행령 제64조): the land bears
  // none and the building 10%, except for its homes. The price is shared out by
  // the official prices: 기준시가 of the building, 공시지가 of the land and, with
  // homes, 개별주택가격, which holds the land of the homes too (서울행정법원 2017구단2083).
  function buildingPart(price, land, base, home) { var rest = (land || 0) + (home || 0); return price > 0 && rest > 0 && base > 0 ? Math.round(price * base / (rest + base)) : null; }
  // The part of a building that is homes, from the floors of its register.
  var HOME = /주택|다가구|다세대|아파트|연립|기숙사/;
  var SHOP = /근린|점포|상가|소매|판매|사무|업무|음식|의원|학원|숙박|공장|창고시설/;
  function floorKind(floor) {
    var main = clean(floor.mainUse), exact = clean(floor.otherUse), use = main + ' ' + exact;
    // The exact use of a floor says more than its class: a shop in a "단독주택" is a shop.
    if (HOME.test(use) && (HOME.test(exact) || !SHOP.test(exact))) return 'home';
    return !/주차|계단|기계|전기|승강기|물탱크|옥탑/.test(use + ' ' + clean(floor.floorName)) && (SHOP.test(use) || !/지하실|보일러|대피|다락/.test(use)) ? 'shop' : '';
  }
  // "주택(60.59), 소매점(29.86)" is one floor of two uses: with the area of each it counts as two.
  function splitFloor(floor) {
    var parts = [], size = Number(floor.area) || 0, sum = 0;
    clean(floor.otherUse).replace(/([^,()\d]+)\(\s*(\d+(?:\.\d+)?)\s*(?:㎡|m2|m²)?\s*\)/g, function(_, name, area) { parts.push(Object.assign({}, floor, {mainUse: '', otherUse: clean(name), area: Number(area)})); sum += Number(area); });
    return parts.length > 1 && size > 0 && Math.abs(sum - size) <= size * .03 ? parts : [floor];
  }
  function floorParts(floors) {
    var parts = {home: 0, shop: 0};
    floors.forEach(function(floor) { var kind = floorKind(floor); if (kind) parts[kind] += Number(floor.area) || 0; });
    return {home: parts.home, other: parts.shop};
  }
  function homeShare(floors) {
    var part = floorParts(floors);
    return part.home > 0 && part.other > 0 ? Math.round(part.home / (part.home + part.other) * 1000) / 10 : null;
  }
  // What a register says the building is: homes, shops or both, and whether its
  // only household has more than 85㎡.
  function registerKind(buildings) {
    var own = buildings.filter(function(one) { return !/총괄/.test(clean(one.registerType)); });
    var floors = buildings.reduce(function(all, one) { return all.concat(one.floors || []); }, []), part = floorParts(floors);
    var households = own.reduce(function(sum, one) { return sum + Math.max(Number(one.familyCount) || 0, Number(one.householdCount) || 0); }, 0);
    return {floors: floors.length, told: part.home > 0 ? part.other > 0 ? 'found' : 'home' : part.other > 0 ? 'shop' : 'empty', share: homeShare(floors),
      big: households === 1 && part.home > 85, units: own.some(function(one) { return /집합/.test(clean(one.registerType)); })};
  }
  // Until the register is read: the kind of the advertisement and the use it names.
  var UNITS = ['commercial', 'office', 'officetel', 'knowledge_center', 'apartment', 'villa'];
  function adKind(category, use) {
    if (category === 'mixed_house') return 'mixed';
    if (['house', 'multifamily', 'villa', 'apartment', 'one_room'].indexOf(category) >= 0) return 'home';
    if (UNITS.indexOf(category) >= 0 || !HOME.test(clean(use))) return 'shop';
    return SHOP.test(clean(use)) ? 'mixed' : 'home';
  }
  function review(input) {
    var price = input.price, loan = input.loan || 0, tax = (price || 0) * (input.taxRate || 0) / 100;
    var interest = loan * (input.rate || 0) / 1200, own = price == null ? null : price + tax - (input.deposit || 0), need = own == null ? null : own - loan;
    var empty = (input.rent || 0) * Math.min(100, input.vacancy || 0) / 100, before = (input.rent || 0) - empty, net = before - interest;
    return {tax: tax, interest: interest, empty: empty, need: need, net: net, yield: need > 0 ? net * 12 / need * 100 : null, plain: own > 0 ? before * 12 / own * 100 : null,
      cover: interest > 0 ? ((input.rent || 0) - empty) / interest : null, share: price > 0 ? loan / price * 100 : null, left: need == null || input.funds == null ? null : input.funds - need};
  }
  global.JSPurchaseReviewV1 = {amount: amount, won: won, totals: totals, regionOf: regionOf, acquisitionTax: acquisitionTax, buildingPart: buildingPart, floorKind: floorKind, splitFloor: splitFloor, homeShare: homeShare, registerKind: registerKind, adKind: adKind, review: review};
  if (!global.document || document.documentElement.dataset.ui !== 'new') return;

  var root = document.documentElement, panel = null, tab = null, item = null, key = '', drafts = new Map(), watched = null, queued = false, placed = '', shown = '', full = null, small = false;
  function remembered(store, name, value) {
    try { if (value === undefined) return global[store].getItem(name); if (value === null) global[store].removeItem(name); else global[store].setItem(name, value); } catch (_) { return null; }
  }
  function account() { return clean(global.JSAuthenticatedAccountEmail).toLowerCase(); }
  function phone() { return !global.JSNewVersionV1 || global.JSNewVersionV1.isPhone() || root.classList.contains('js-mobile-app-v1'); }
  function draft() {
    if (!drafts.has(key)) drafts.set(key, {rooms: [], own: {}, full: false, version: null, savedAt: '', changed: false, failed: ''});
    return drafts.get(key);
  }
  function listed() {
    var detail = global.JSListingTradeV1.saleSummary(item) || {};
    function given(value) { var number = value == null || value === '' ? null : Number(value); return Number.isFinite(number) && number >= 0 ? number : null; }
    return {price: given(global.JSListingTradeV1.displayPrice(item)) || null, deposit: given(detail.totalDeposit), rent: given(detail.monthlyIncome), loan: given(detail.loanAmount)};
  }
  function kindOf() {
    // The register knows better than the advertisement: a 다가구 often has shops
    // below, and a "건물" can be a plain house.
    var state = draft();
    if (state.share) return 'mixed';
    if (state.told === 'home' || state.told === 'shop') return state.told;
    return adKind(global.JSListingTradeV1.normalizedSaleCategory(item), (item.saleDetails || {}).buildingUse);
  }
  // The building, then the customer of this visit, then what was chosen here.
  function taxCase() {
    var buyer = null; try { buyer = JSON.parse(remembered('sessionStorage', 'nv-purchase-buyer')); } catch (_) { buyer = null; }
    var who = Object.assign({kind: kindOf(), homes: 1, zone: regionOf(item.address).zone, big: !!draft().big}, buyer, draft().own.taxCase);
    who.share = who.share || draft().share; return who;
  }
  // The official prices the VAT is shared out by. With homes only the part of the shops bears it;
  // a part of homes written by hand, or no price of the homes, leaves an estimate by the same table.
  function official(who) {
    var found = draft().vatFound || {}, mixed = found.mixed;
    if (who.kind !== 'mixed' || !found.base) return found;
    if (mixed && who.share === draft().share) return mixed;
    if (!who.share) return {};
    var shop = 1 - Math.min(100, who.share) / 100;
    return {base: Math.round(found.base * shop), land: Math.round(found.land * shop), home: Math.round((found.base + found.land) * (1 - shop)), rough: 'share'};
  }
  function values() {
    var state = draft(), ad = listed(), own = state.own, who = taxCase();
    function pick(name, fallback) { return Object.hasOwn(own, name) ? own[name] : fallback; }
    var price = pick('price', ad.price), tax = acquisitionTax(price, who), found = official(who), land = pick('vatLand', found.land == null ? null : found.land), base = pick('vatBase', found.base || null), home = who.kind === 'mixed' ? pick('vatHome', found.home || null) : null, split = who.kind === 'mixed' && !home ? null : buildingPart(price, land, base, home);
    return {ad: ad, who: who, tax: tax, share: who.share, price: price, loan: pick('loan', ad.loan), rate: pick('rate', amount(remembered('localStorage', 'nv-purchase-rate'))), deposit: pick('deposit', ad.deposit), rent: pick('rent', ad.rent),
      vatWay: pick('vatWay', 'pay'), vatBuilding: pick('vatBuilding', split), vatLand: land, vatBase: base, vatHome: home, vatSplit: split, vacancy: pick('vacancy', null), taxRate: pick('taxRate', tax && tax.total / price * 100), funds: amount(remembered('sessionStorage', 'nv-purchase-funds'))};
  }
  function choice(name, text, options) {
    return '<div class="nv-buy-choice" data-tax-row="' + name + '" role="group" aria-label="' + text + '"><span>' + text + '</span><div>' + options.map(function(one) { return '<button type="button" data-buy-act="tax" data-tax="' + name + '" data-value="' + one[0] + '">' + one[1] + '</button>'; }).join('') + '</div></div>';
  }
  function check(name, text) { return '<label data-tax-row="' + name + '"><input type="checkbox" data-tax-check="' + name + '"><span>' + text + '</span></label>'; }
  function taxHtml() {
    return '<div class="nv-buy-tax"><button type="button" data-buy-act="taxOpen" aria-expanded="false" aria-controls="nvPurchaseTax"><span>취득세</span><b data-buy-out="tax"></b><small data-buy-basis></small></button><div id="nvPurchaseTax" hidden>' +
      choice('kind', '건물', [['shop', '상가·건물'], ['mixed', '상가주택'], ['home', '주택']]) + choice('company', '사는 사람', [['', '개인'], ['1', '법인']]) + choice('homes', '이 건물까지 주택 수', [['1', '1채'], ['2', '2채'], ['3', '3채'], ['4', '4채 이상']]) +
      '<div data-tax-row="share">' + field('share', '건물에서 주택 부분', '%', '예: 60') + '<button type="button" data-buy-act="findShare">대장에서 다시 찾기</button></div><div class="nv-buy-checks">' + check('zone', '조정대상지역') + check('moving', '이사하면서 2년 안에 전 집을 팝니다') + check('young', '과밀억제권역, 설립 5년 안 된 법인') + check('cheap', '주택 공시가격이 <span data-tax-low></span>원 이하') + check('big', '한 가구 전용면적이 85㎡ 초과') + check('first', '생애 처음 사는 집') + '</div>' +
      '<table><tbody data-tax-lines></tbody></table>' + field('taxRate', '세율 직접 입력', '%') + '<p class="nv-buy-help" data-tax-help></p></div></div>';
  }
  function vatHtml() {
    return '<div class="nv-buy-tax"><button type="button" data-buy-act="vatOpen" aria-expanded="false" aria-controls="nvPurchaseVat"><span>건물 부가세</span><b data-buy-out="vat"></b><small data-vat-basis></small></button><div id="nvPurchaseVat" hidden><div data-vat-part>' +
      '<div class="nv-buy-choice" role="group" aria-label="넘기는 방식"><span>넘기는 방식</span><div><button type="button" data-buy-act="vatWay" data-value="pay">일반 매매</button><button type="button" data-buy-act="vatWay" data-value="take">임대사업 통째로</button></div></div>' +
      '<div data-vat-sum><table><tbody data-vat-lines></tbody></table>' + field('vatBuilding', '매매가 중 건물값', '만원', '예: 3억') + '<div class="nv-buy-row" role="group" aria-label="매매가에서 건물값 비율">' + [20, 30, 40, 50].map(function(share) { return '<button type="button" data-buy-act="vatShare" data-vat-share="' + share + '">' + share + '%</button>'; }).join('') + '</div>' +
      '<button type="button" data-buy-act="vatFind">다시 찾기</button><details><summary>기준시가 직접 고치기</summary><div class="nv-buy-grid">' + field('vatLand', '땅 공시지가 합계', '만원') + field('vatBase', '건물 기준시가', '만원') + field('vatHome', '주택 공시가격 (땅 포함)', '만원') + '</div></details></div></div><p class="nv-buy-help" data-vat-help></p></div></div>';
  }

  function field(name, text, unit, hint) {
    return '<label><span>' + text + '</span><span class="nv-buy-input"><input data-buy="' + name + '" inputmode="decimal" autocomplete="off"' + (hint ? ' placeholder="' + hint + '"' : '') + '><em>' + unit + '</em></span><small data-buy-note="' + name + '"></small></label>';
  }
  function build() {
    panel = document.createElement('aside'); panel.id = 'nvPurchase'; panel.hidden = true; panel.setAttribute('aria-label', '매입검토 계산기');
    panel.innerHTML = '<header><div><h2>매입검토</h2><p data-buy-address></p></div><button type="button" data-buy-act="save">저장</button><button type="button" data-buy-act="close" aria-label="계산기 접기">×</button></header>' +
      '<section class="nv-buy-answer" aria-live="polite"><p class="nv-buy-title">실제 순수익률</p><p class="nv-buy-yield"><strong data-buy-out="yield"></strong><span data-buy-out="plain"></span></p>' +
      '<dl><div><dt>월 순수입</dt><dd data-buy-out="net"></dd></div><div><dt>실투자금</dt><dd data-buy-out="need"></dd></div><div><dt>월 이자</dt><dd data-buy-out="interest"></dd></div></dl><small data-buy-warning></small></section>' +
      '<div class="nv-buy-body"><h3>손님 자금과 비교</h3><div class="nv-buy-grid">' + field('funds', '손님 자금', '만원', '예: 3억') + '<div class="nv-buy-compare"><p data-buy-answer aria-live="polite"></p><button type="button" data-buy-act="borrow" hidden>부족한 만큼 대출 늘리기</button></div></div><h3>매매가 · 임대</h3><div class="nv-buy-grid">' + field('price', '매매가', '만원') + field('vacancy', '공실률', '%', '0') + field('deposit', '보증금 합계', '만원') + field('rent', '월세 합계', '만원') + '</div>' +
      '<h3>대출</h3><div class="nv-buy-grid">' + field('loan', '대출금', '만원') + field('rate', '금리', '연 %', '예: 4.5') + '</div><div class="nv-buy-row" role="group" aria-label="매매가에서 대출 비율">' + [40, 50, 60, 70].map(function(share) { return '<button type="button" data-buy-act="share" data-share="' + share + '">' + share + '%</button>'; }).join('') + '</div>' +
      '<h3>드는 비용</h3>' + taxHtml() + vatHtml() +
      '<details open><summary>계산 내역</summary><table><tbody data-buy-lines></tbody></table></details>' +
      '</div>' +
      '<footer><span data-buy-status role="status"></span><button type="button" data-buy-act="apply">매물에 반영</button></footer><dialog id="nvPurchaseApply" aria-labelledby="nvPurchaseApplyTitle"></dialog>';
    tab = document.createElement('button'); tab.id = 'nvPurchaseTab'; tab.type = 'button'; tab.hidden = true; tab.dataset.buyAct = 'open'; tab.textContent = '매입검토';
    document.body.append(panel, tab);
    // On a phone it is a dialog, which the back button already closes. What was
    // typed stays with the building, so closing it does not ask first.
    full = document.createElement('dialog'); full.id = 'nvPurchaseFull'; full.setAttribute('aria-label', '매입검토 계산기'); document.body.append(full);
    ['input', 'change'].forEach(function(name) { full.addEventListener(name, function(event) { event.stopPropagation(); }); });
    full.addEventListener('close', function(event) { if (event.target === full) { panel.hidden = true; document.body.append(panel); } });
    panel.addEventListener('input', edited);
    // "1억" becomes 10,000 once the field is left; what cannot be read stays to be corrected.
    panel.addEventListener('change', function(event) { if (event.target.dataset.buy && !event.target.hasAttribute('aria-invalid')) drawFields(); });
    document.addEventListener('click', function(event) { var button = event.target.closest('[data-buy-act]'); if (button && item) acts[button.dataset.buyAct](button); });
    global.addEventListener('resize', place);
  }
  function out(selector) { return panel.querySelector(selector); }

  function drawFields(except) {
    var now = values();
    panel.querySelectorAll('[data-buy]').forEach(function(input) {
      if (input === except) return;
      var value = now[input.dataset.buy]; input.value = value == null ? '' : Number(value.toFixed(2)).toLocaleString('ko-KR'); input.removeAttribute('aria-invalid');
    });
  }
  function percent(value) { return value.toLocaleString('ko-KR', {maximumFractionDigits: 2}) + '%'; }
  function drawLines(now, result) {
    var known = now.rent != null && !(now.loan > 0 && now.rate == null);
    function line(name, value, sign) { return value ? '<tr><th>' + name + '</th><td>' + sign + won(value) + '</td></tr>' : ''; }
    function sum(name, value) { return '<tr class="nv-buy-sum"><th>' + name + '</th><td>' + value + '</td></tr>'; }
    out('[data-buy-lines]').innerHTML = line('월세 합계', now.rent, '') + line('공실', result.empty, '- ') + line('대출 이자', result.interest, '- ') + sum('월 순수입', known ? won(result.net) : '-') +
      line('매매가', now.price, '') + line('취득세', result.tax, '+ ') + line('보증금 합계', now.deposit, '- ') + line('대출금', now.loan, '- ') + sum('실투자금', won(result.need)) +
      (known && result.yield != null ? sum('월 순수입 × 12 ÷ 실투자금', percent(result.yield)) : '');
  }
  function drawTax(now, result) {
    var who = now.who, tax = now.tax, region = regionOf(item.address), shop = who.kind === 'shop', typed = Object.hasOwn(draft().own, 'taxRate'), noShare = who.kind === 'mixed' && !who.share, notes = [];
    out('[data-buy-out=tax]').textContent = result.tax ? won(result.tax) : '-';
    out('[data-buy-basis]').textContent = typed ? '직접 넣은 ' + percent(now.taxRate || 0) : noShare ? (draft().sharing ? '건축물대장에서 주택 비율을 찾는 중' : '주택 비율이 필요합니다') : (shop ? '상가·건물' : who.company ? '법인' : '주택 ' + who.homes + '채' + (who.homes > 3 ? ' 이상' : '')) + (tax ? ', ' + (who.kind === 'mixed' ? '주택 ' + percent(tax.houseRate) + ' 상가 ' + percent(tax.shopRate) : percent(shop ? tax.shopRate : tax.houseRate)) : '') + (draft().sharing ? ', 건축물대장 확인 중' : '');
    var strict = !!who.zone && who.homes === 2, rows = {company: !shop || region.metro, zone: !shop && region.metro, moving: !shop && !who.company && strict, young: region.metro && !!who.company && who.kind !== 'home', homes: !shop && !who.company, share: who.kind === 'mixed', cheap: !shop && (who.company || who.homes > 2 || strict), big: !shop, first: !shop && !who.company && who.homes < 2};
    panel.querySelectorAll('[data-tax-row]').forEach(function(row) { var name = row.dataset.taxRow; if (name !== 'kind') row.hidden = !rows[name]; });
    panel.querySelectorAll('[data-tax]').forEach(function(button) { button.setAttribute('aria-pressed', String(String(who[button.dataset.tax] || '') === button.dataset.value)); });
    panel.querySelectorAll('[data-tax-check]').forEach(function(input) { input.checked = !!who[input.dataset.taxCheck]; });
    out('[data-tax-low]').textContent = region.metro ? '1억' : '2억';
    function line(name, value, sign) { return value ? '<tr><th>' + name + '</th><td>' + sign + won(value) + '</td></tr>' : ''; }
    out('[data-tax-lines]').innerHTML = !tax || typed ? '' : line('취득세', tax.main, '') + line('지방교육세', tax.education, '+ ') + line('농어촌특별세', tax.rural, '+ ') + line('생애최초 감면', tax.relief, '- ') + '<tr class="nv-buy-sum"><th>합계</th><td>' + won(tax.total) + '</td></tr>';
    if (typed) notes.push('직접 넣은 세율로 계산합니다. 칸을 비우면 자동 계산으로 돌아갑니다.');
    if (shop) notes.push((region.metro ? '' : '개인과 법인의 세율이 같습니다. ') + '유흥주점이 있으면 그 부분은 더 높습니다.');
    out('[data-buy-act=findShare]').hidden = draft().told !== 'failed' || !!who.share;
    if (draft().sharing && who.kind !== 'mixed') notes.push('건축물대장에서 주택인지 상가인지 확인하는 중입니다.');
    else if (who.kind === draft().told) notes.push(shop ? '건축물대장에 상가만 있어 상가로 계산했습니다.' : '건축물대장에 주택만 있어 주택으로 계산했습니다.');
    else if (draft().told === 'failed' && who.kind !== 'mixed' && !(draft().own.taxCase || {}).kind) notes.push('건축물대장을 받지 못해 광고에 적힌 용도로 골랐습니다. 다르면 위에서 바꿔 주세요.');
    else if (who.kind === 'mixed') notes.push(draft().share && who.share === draft().share ? '건축물대장에 주택과 상가가 함께 있어 층별 면적으로 나눴습니다. 실제 신고는 시가표준액 비율로 나눕니다.' : '주택 부분은 시가표준액 비율이며, 모르면 면적 비율로 어림해 주세요.');
    if (!shop && who.homes > 1 && !who.company) notes.push('같은 세대의 분양권과 주거용 오피스텔도 주택 수에 들어갑니다.');
    // 지방세법 시행령 제28조의5, since 2026-10-01.
    if (rows.moving) notes.push('전 집이 조정대상지역 밖에 있으면 3년 안에 팔면 됩니다.');
    if (rows.cheap) notes.push('재개발·재건축 구역 안의 집은 공시가격이 낮아도 중과됩니다.');
    if (rows.first && who.first) notes.push('12억원 이하 집에 직접 살아야 하고, 3년 안에 세를 놓거나 팔면 감면받은 세금을 다시 냅니다.');
    notes.push('주소에 맞춰 ' + region.name + ' 기준으로 계산했습니다' + (region.zone && !shop ? ' (조정대상지역)' : '') + '. 2026년 12월 법령이며, 계약 전에 구청에서 확인해 주세요.');
    out('[data-tax-help]').textContent = notes.join(' ');
  }
  // The buyer gets this money back, so it stays out of the cash a purchase needs.
  var UNFOUND = {failed: '건축물대장이나 공시지가를 받지 못했습니다', unit: '구분상가는 건물값을 직접 넣어 주세요', register: '건축물대장이 없습니다', area: '건축물대장에 면적이 없습니다', year: '건축물대장에 준공일이 없습니다', structure: '건축물대장의 구조를 알 수 없습니다', land: '땅 면적이나 공시지가가 없습니다'};
  function drawVat(now) {
    var state = draft(), found = state.vatFound || {}, kind = now.who.kind, home = kind === 'home', take = now.vatWay === 'take', mixed = kind === 'mixed', used = official(now.who), own = Object.hasOwn(state.own, 'vatBuilding'), missing = mixed && !own && !now.share, name = mixed ? '상가 건물값' : '건물값', over = now.price > 0 && now.vatBuilding > now.price;
    var vat = home || take ? 0 : now.vatBuilding > 0 && !over ? now.vatBuilding / 10 : null, looking = state.vatLooking && now.vatBuilding == null;
    out('[data-buy-out=vat]').textContent = vat == null ? '-' : vat ? won(vat) : '없음';
    out('[data-vat-basis]').textContent = home ? '주택' : take ? '임대사업을 통째로 넘김 (포괄양수도)' : missing && !looking && now.price && found.base ? (state.sharing ? '주택 비율을 찾는 중' : '취득세에서 주택 비율을 먼저 넣어 주세요') : now.vatBuilding == null ? (looking ? '건축물대장과 공시지가로 계산하는 중' : !now.price ? '매매가를 넣어 주세요' : UNFOUND[found.missing] || name + '을 넣으면 계산합니다') : over ? name + '이 매매가보다 큽니다' : (own ? '직접 넣은 ' : '') + name + ' ' + won(now.vatBuilding) + '의 10%';
    [['vatBuilding', '매매가 중 ' + name], ['vatLand', mixed ? '상가 땅 공시지가' : '땅 공시지가 합계'], ['vatBase', mixed ? '상가 건물 기준시가' : '건물 기준시가']].forEach(function(one) { out('[data-buy=' + one[0] + ']').closest('label').firstElementChild.textContent = one[1]; });
    out('[data-buy=vatHome]').closest('label').hidden = !mixed;
    out('[data-vat-part]').hidden = home; out('[data-vat-sum]').hidden = take; out('[data-vat-sum] .nv-buy-row').hidden = now.vatSplit != null || looking; out('[data-buy-act=vatFind]').hidden = found.missing !== 'failed' || !!state.vatLooking;
    panel.querySelectorAll('[data-buy-act=vatWay]').forEach(function(button) { button.setAttribute('aria-pressed', String(button.dataset.value === now.vatWay)); });
    panel.querySelectorAll('[data-vat-share]').forEach(function(button) { button.disabled = !now.price; button.setAttribute('aria-pressed', String(!!now.price && now.vatBuilding === Math.round(now.price * button.dataset.vatShare / 100))); });
    function line(name, value) { return '<tr><th>' + name + '</th><td>' + value + '</td></tr>'; }
    out('[data-vat-lines]').innerHTML = now.vatSplit == null ? '' : line(mixed ? '상가 건물 기준시가' : '건물 기준시가', won(now.vatBase)) + line(mixed ? '상가 땅 공시지가' : '땅 공시지가 합계', now.vatLand ? won(now.vatLand) : '없음') + (mixed ? line('주택 공시가격 (땅 포함)', won(now.vatHome)) : '') + line(mixed ? '상가 건물이 차지하는 비율' : '건물이 차지하는 비율', percent(now.vatBase / ((now.vatLand || 0) + (now.vatHome || 0) + now.vatBase) * 100));
    var apart = own && now.vatSplit && now.vatBuilding && Math.abs(now.vatBuilding - now.vatSplit) >= now.vatSplit * .3;
    out('[data-vat-help]').textContent = home ? '세를 놓던 주택은 팔 때 부가세가 없습니다. 새로 지어 파는 85㎡ 넘는 주택은 다를 수 있습니다.' :
      take ? '세입자와 보증금까지 임대사업을 그대로 넘겨받으면 부가세가 없습니다. 계약서에 포괄양수도라고 적고, 요건이 맞는지 세무사에게 먼저 확인해 주세요.' :
      (apart ? '넣은 ' + name + '이 기준시가로 나눈 값과 30% 이상 차이 납니다. 세무서는 기준시가로 나눈 ' + won(now.vatSplit) + '으로 계산할 수 있습니다. ' : '') +
      (now.vatSplit != null && found.base && !own ? '건축물대장과 공시지가에 국세청 ' + global.JSBuildingStandardV1.YEAR + '년 계산표를 적용한 값입니다. ' + (new Date().getFullYear() > global.JSBuildingStandardV1.YEAR ? '새해 계산표로 바꾸기 전이라 실제와 조금 다를 수 있습니다. ' : '') + (mixed ? used.rough === 'share' ? '주택 부분은 면적 비율로 어림했습니다. ' : used.rough ? '주택 공시가격을 받지 못해 주택 부분은 어림한 값입니다. ' : '주택 부분은 공시된 개별주택가격으로 뺐습니다. ' : '') + (mixed && used.vague ? '한 층에 주택과 상가가 함께 적힌 대장이라 상가 면적을 확인해 주세요. ' : '') : '') + '땅' + (mixed ? '과 주택' : '') + '에는 부가세가 없고 ' + name + '에만 붙습니다. 계약서에 부가세 별도라고 적지 않으면 매매가에 포함된 것으로 볼 수 있습니다. 매매가와 별도로 준비해야 하지만, 일반과세자로 등록하면 돌려받을 수 있어 실투자금에는 넣지 않았습니다. 계약 전에 세무사에게 확인해 주세요.';
  }
  // The register of a building is asked for once; the tax and the VAT both read it.
  function registerOf(state, address) {
    if (!state.register) {
      state.register = twice(function() { return Promise.resolve(global.JSParcelExternalLinksV1.resolve(address)).then(function(parcel) {
        var pnu = parcel.pnu, query = new URLSearchParams({action: 'buildingRegister', mode: 'full', sigunguCd: pnu.slice(0, 5), bjdongCd: pnu.slice(5, 10), platGbCd: pnu[10] === '2' ? '1' : '0', bun: pnu.slice(11, 15), ji: pnu.slice(15), address: parcel.address});
        return global.fetch('/api/data?' + query, {credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(120000)}).then(function(response) { return response.json(); }).then(function(data) {
          if (!data.ok || !registerKind(data.buildings || []).floors && (data.endpointErrors || []).length) throw Error('register');
          return {pnu: pnu, buildings: (data.buildings || []).map(function(one) { return Object.assign({}, one, {floors: (one.floors || []).reduce(function(all, floor) { return all.concat(splitFloor(floor)); }, [])}); })};
        });
      }); });
      state.register.catch(function() { state.register = null; });
    }
    return state.register;
  }
  function twice(job) { return job().catch(function() { return new Promise(function(done) { global.setTimeout(done, 1500); }).then(job); }); }
  function isUnit() { return UNITS.indexOf(global.JSListingTradeV1.normalizedSaleCategory(item)) >= 0; }
  // A building with homes: the shops by the table of the tax office and the land the price of the homes leaves.
  function mixedParts(told, price, size, last) {
    var part = price && price.plot != null ? 1 - price.plot : told.shop.share, land = Math.round(size * part * last.wonPerM2 / 10000), all = Math.round(size * last.wonPerM2 / 10000);
    return {base: told.shop.base, land: land, home: price ? Math.round(price.won / 10000) : told.base - told.shop.base + all - land, rough: price ? '' : 'price',
      vague: told.vague, landTold: '㎡당 ' + last.wonPerM2.toLocaleString('ko-KR') + '원 × ' + (Math.round(size * part * 100) / 100).toLocaleString('ko-KR') + '㎡ (' + last.baseYear + '년)', baseTold: '상가 면적 ' + percent(Math.round(told.shop.share * 1000) / 10) + ', ' + told.built[0] + '년 준공', homeTold: price ? price.year + '년 개별주택가격' : '공시가격이 없어 어림한 값'};
  }
  // The newest 공시지가 of a lot, for a ㎡.
  function landPrice(pnu) {
    return global.fetch('/api/data?' + new URLSearchParams({action: 'saleLandPriceHistory', pnu: pnu}), {credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(45000)}).then(function(response) { return response.json(); }).then(function(data) { return global.JSLandPriceHistoryV39.validate(data, pnu).records.slice(-1)[0]; });
  }
  function lotSize(asked) { return global.JSSalePublicReviewV6.landForComparison(asked).then(function(land) { return Number(land.areaM2) || 0; }, function() { return 0; }); }
  function pricesOf(got, asked, site) {
    return landPrice(got.pnu).then(function(last) {
      var told = global.JSBuildingStandardV1.standard(got.buildings, last.wonPerM2, new Date().getFullYear(), floorKind), homes = (told.vague = got.buildings.some(function(one) { return (one.floors || []).some(function(floor) { var exact = clean(floor.otherUse); return HOME.test(exact.replace(/다중주택\(|단독주택\(/g, '')) && /근린|점포|소매|사무|음식/.test(exact); }); }), told.shop) ? global.JSBuildingStandardV1.readHomePrice(got.pnu, new Date().getFullYear()).catch(function() { return null; }) : null;
      if (told.missing) return told;
      // A register without its site leaves the land of the advertisement, then that of the parcel.
      return Promise.resolve(told.site || site || lotSize(asked)).then(function(size) { return Promise.resolve(homes).then(function(price) { return !size ? {missing: 'land'} : {mixed: told.shop && mixedParts(told, price, size, last), base: told.base, land: Math.round(size * last.wonPerM2 / 10000), landTold: '㎡당 ' + last.wonPerM2.toLocaleString('ko-KR') + '원 × ' + size.toLocaleString('ko-KR') + '㎡ (' + last.baseYear + '년)', baseTold: '연면적 ' + Math.round(told.area).toLocaleString('ko-KR') + '㎡, ' + told.built[0] + '년 준공'}; }); });
    });
  }
  // What the state says a whole lot is worth, in 만원: homes by their published price, the rest by the
  // land and the table of the tax office. An empty lot counts for its land.
  function officialPrice(address) {
    var asked = {address: address}, year = new Date().getFullYear();
    return registerOf({}, address).then(function(got) {
      var kind = registerKind(got.buildings), homes = kind.told === 'home' && !kind.units ? global.JSBuildingStandardV1.readHomePrice(got.pnu, year).catch(function() { return null; }) : null;
      return Promise.resolve(homes).then(function(price) {
        if (price) return {home: true, total: Math.round(price.won / 10000), told: price.year + '년 개별주택가격을 넣었습니다 (땅 포함).'};
        return twice(function() { return pricesOf(got, asked, 0); }).then(function(found) {
          if (found.missing === 'register') return Promise.all([landPrice(got.pnu), lotSize(asked)]).then(function(all) { var land = Math.round(all[1] * all[0].wonPerM2 / 10000); return land ? {total: land, told: '건축물대장이 없어 땅값만 넣었습니다 (' + all[0].baseYear + '년 공시지가).'} : {missing: 'land'}; });
          if (found.missing) return found;
          var part = found.mixed, sum = part ? part.base + part.land + part.home : found.base + found.land;
          return {total: sum, told: '공시가격은 ' + (part ? '상가 ' + won(part.base + part.land) + ', 주택 ' + won(part.home) + (part.rough ? ' (어림)' : '') : '땅 ' + won(found.land) + ', 건물 ' + won(found.base)) + '입니다.'};
        });
      });
    });
  }
  global.JSPurchaseReviewV1.officialPrice = officialPrice;
  // The official prices of the land and the building, for each building that stays open.
  function findVat() {
    var state = draft(), name = key, asked = item, address = item.address, site = Number((global.JSListingTradeV1.saleSummary(item) || {}).landAreaM2) || 0;
    if (state.vatLooking || state.vatFound && state.vatFound.missing !== 'failed' || !global.JSParcelExternalLinksV1 || taxCase().kind === 'home' && state.told !== '') return;
    if (isUnit()) { state.vatFound = {missing: 'unit'}; return; }
    state.vatLooking = true;
    registerOf(state, address).then(function(got) {
      return twice(function() { return pricesOf(got, asked, site); });
    }).catch(function() { return {missing: 'failed'}; }).then(function(got) { state.vatFound = got; state.vatLooking = false; if (name === key) { drawFields(document.activeElement); drawResult(); } });
  }
  // Reads the floors of the register for each building that stays open, since the
  // tax depends on whether it holds homes, shops or both. A register asked for the first time can take as long as its own window
  // allows; a failure is tried once more by itself and can be asked for again.
  function findShare() {
    var state = draft(), name = key, address = item.address, links = global.JSParcelExternalLinksV1, chosen = state.own.taxCase && state.own.taxCase.kind, unit = isUnit();
    if (state.sharing || state.told && state.told !== 'failed' || chosen && chosen !== 'mixed' || taxCase().share || !links) return;
    state.sharing = true; state.told = '';
    registerOf(state, address).then(function(got) { return registerKind(got.buildings); }).then(function(kind) {
      // One shop or flat of a divided building is not taxed as the whole building.
      if (kind.units && unit && chosen !== 'mixed') { state.told = 'unit'; return; }
      state.share = kind.share; state.told = kind.told; state.big = kind.big;
    }).catch(function() { state.told = 'failed'; }).then(function() { state.sharing = false; if (name === key) { drawFields(document.activeElement); drawResult(); } });
  }
  function drawResult() {
    var state = draft(), now = values(), result = review(now), answer = out('[data-buy-answer]'), warnings = [], noRate = now.loan > 0 && now.rate == null;
    // Without the rent or the interest there is no real yield to show.
    var wanted = result.need == null ? '매매가를 넣어 주세요' : now.rent == null ? '월세 합계를 넣어 주세요' : noRate ? '대출 금리를 넣어 주세요' : result.yield == null ? '숫자를 확인해 주세요' : '';
    var main = out('[data-buy-out=yield]'); main.textContent = wanted || percent(result.yield); main.dataset.tone = wanted ? 'wait' : result.yield < 0 ? 'short' : '';
    out('[data-buy-out=plain]').textContent = !wanted && now.loan > 0 && result.plain != null ? '대출 없이 사면 ' + percent(result.plain) : '';
    out('[data-buy-out=net]').textContent = now.rent == null || noRate ? '-' : won(result.net); out('[data-buy-out=net]').dataset.tone = now.rent != null && !noRate && result.net < 0 ? 'short' : '';
    out('[data-buy-out=need]').textContent = won(result.need); out('[data-buy-out=interest]').textContent = noRate ? '금리 필요' : won(result.interest);
    if (now.deposit == null) warnings.push('보증금 합계가 없어 뺀 계산입니다.');
    if (result.need != null && result.need <= 0) warnings.push('보증금과 대출이 매매가보다 많습니다.');
    if (!wanted && result.net < 0) warnings.push('월세로 이자를 다 내지 못합니다.');
    out('[data-buy-warning]').textContent = warnings.join(' ');
    answer.dataset.tone = result.left == null ? '' : result.left >= 0 ? 'enough' : 'short';
    answer.textContent = result.left == null ? '넣으면 바로 비교합니다' : result.left >= 0 ? (result.left ? won(result.left) + ' 남아요' : '자금이 딱 맞아요') : won(-result.left) + ' 부족해요';
    out('[data-buy-act=borrow]').hidden = !(result.left < 0);
    drawTax(now, result); drawVat(now);
    var seen = official(now.who), big = {vatHome: now.vatHome, price: now.price, deposit: now.deposit, funds: now.funds, vatBuilding: now.vatBuilding, vatLand: now.vatLand, vatBase: now.vatBase}, told = {share: now.share && now.share === state.share ? '건축물대장 층별 면적으로 계산' : now.share ? '직접 넣은 비율' : state.sharing ? '건축물대장에서 찾는 중입니다. 처음 보는 건물은 1분쯤 걸립니다.' : {home: '건축물대장에는 주택만 있습니다', shop: '건축물대장에는 상가만 있습니다', empty: '건축물대장에 층별 면적이 없습니다', failed: '건축물대장을 받지 못했습니다'}[state.told] || '', taxRate: '', vatLand: Object.hasOwn(state.own, 'vatLand') ? null : seen.landTold, vatBase: Object.hasOwn(state.own, 'vatBase') ? null : seen.baseTold, vatHome: Object.hasOwn(state.own, 'vatHome') ? null : seen.homeTold, vacancy: result.empty ? '월 ' + won(result.empty) + ' 뺌' : '',
      loan: now.loan ? (now.loan >= 10000 ? won(now.loan) + ', ' : '') + '매매가의 ' + (result.share == null ? '-' : Math.round(result.share) + '%') : '', rate: result.cover != null && now.rent != null ? '월세가 이자의 ' + result.cover.toLocaleString('ko-KR', {maximumFractionDigits: 1}) + '배' : ''};
    panel.querySelectorAll('[data-buy-note]').forEach(function(note) { var name = note.dataset.buyNote; note.textContent = told[name] != null ? told[name] : big[name] >= 10000 ? won(big[name]) : ''; });
    panel.querySelectorAll('[data-share]').forEach(function(button) { button.disabled = !now.price; button.setAttribute('aria-pressed', String(!!now.price && now.loan === Math.round(now.price * button.dataset.share / 100))); });
    drawLines(now, result);
    out('[data-buy-act=apply]').disabled = !changes().length;
    out('[data-buy-act=save]').disabled = state.version == null || !state.changed || !!state.saving;
    out('[data-buy-status]').textContent = state.failed || (state.saving ? '저장하는 중' : state.version == null ? '저장한 검토를 불러오는 중' : state.changed ? '아직 저장하지 않았습니다' : state.savedAt ? '내 계정에 저장됨 · ' + state.savedAt : '반영을 눌러야 매물 정보가 바뀝니다');
    if (global.JSGraphV1) global.JSGraphV1.buy(panel, {now: now, result: result, wanted: wanted, state: state, item: item});
  }
  // What the calculator holds that differs from the listing.
  function changes() {
    var now = values(), state = draft();
    return [['price', 'salePrice', '매매가'], ['deposit', 'totalDeposit', '보증금 합계'], ['rent', 'monthlyIncome', '월세 합계'], ['loan', 'loanAmount', '융자금']].filter(function(one) {
      return now[one[0]] != null && now[one[0]] !== now.ad[one[0]] && !(one[0] === 'price' && !now.price);
    }).map(function(one) { return {field: one[1], label: one[2], before: now.ad[one[0]], after: now[one[0]], borrowed: one[0] === 'loan' && !!state.borrowed}; });
  }
  // The existing form checks for newer values, works out the investment and
  // recovers a failed save. It opens by itself only when it has something to say.
  function saveToListing(chosen) {
    var name = key, target = item.propertyId, tries = 0;
    root.dataset.nvApplying = '';
    function done() { root.removeAttribute('data-nv-applying'); }
    global.openPropertyEditModalV630(encodeURIComponent('id:' + target));
    (function fill() {
      var dialog = document.querySelector('dialog.sale-property-edit-v1[open]'), form = dialog && dialog.querySelector('form[data-sale-edit-form]');
      if (name !== key || ++tries > 200) { done(); return; }
      if (!form) { global.setTimeout(fill, 50); return; }
      chosen.forEach(function(one) {
        var input = form.querySelector('[data-sale-edit="' + one.field + '"]');
        input.value = String(one.after); input.dispatchEvent(new Event('input', {bubbles: true}));
      });
      form.requestSubmit(); done();
      if (draft().changed) acts.save();
    })();
  }
  function changed(state) { state.changed = true; state.edits = (state.edits || 0) + 1; state.failed = ''; }
  function edited(event) {
    var input = event.target, state = draft();
    if (input.dataset.taxCheck) { var one = {}; one[input.dataset.taxCheck] = input.checked; chooseTax(one); return; }
    if (!input.dataset.buy) return;
    var value = amount(input.value); input.toggleAttribute('aria-invalid', !!clean(input.value) && value == null);
    if (input.dataset.buy === 'share') { chooseTax({share: value}); return; }
    // The customer and the going rate stay the same while buildings are compared.
    if (input.dataset.buy === 'funds') remembered('sessionStorage', 'nv-purchase-funds', value == null ? null : String(value));
    else {
      if (input.dataset.buy === 'rate') remembered('localStorage', 'nv-purchase-rate', value == null ? null : String(value));
      if (input.dataset.buy === 'loan') state.borrowed = false;
      state.own[input.dataset.buy] = value; changed(state);
      // An emptied tax goes back to the worked out one once it is left.
      if (value == null && !clean(input.value) && input.dataset.buy === 'taxRate') delete state.own.taxRate;
      // Emptied, the VAT is worked out by itself again; its official prices share the price anew.
      if (/^vat/.test(input.dataset.buy)) { if (value == null && !clean(input.value)) delete state.own[input.dataset.buy]; if (input.dataset.buy !== 'vatBuilding') { delete state.own.vatBuilding; drawFields(input); } }
      if (input.dataset.buy === 'price') drawFields(input);
    }
    drawResult();
  }
  function redraw() { drawFields(); drawResult(); }
  function chooseTax(one) {
    var state = draft(), who = Object.assign(taxCase(), one);
    // The kind and the part of homes are kept only when chosen by hand.
    state.own.taxCase = Object.assign({}, state.own.taxCase, {company: who.company, homes: who.homes, first: who.first}, one);
    // With homes the official prices are those of the shops alone, so what was written for the other kind goes.
    if (one.kind) ['vatBuilding', 'vatLand', 'vatBase', 'vatHome'].forEach(function(name) { delete state.own[name]; });
    delete state.own.taxRate; remembered('sessionStorage', 'nv-purchase-buyer', JSON.stringify({company: who.company, homes: who.homes, first: who.first}));
    changed(state); findShare(); findVat(); drawFields(document.activeElement); drawResult();
  }
  function lend(loan) { var state = draft(); state.own.loan = loan; state.borrowed = true; changed(state); redraw(); }
  var acts = {
    findShare: function() { findShare(); drawResult(); },
    open: function() { show(true); load(); findShare(); findVat(); drawResult(); },
    // Closed for this building only: the next one opens with it again.
    close: function() { show(false); if (!small) tab.focus({preventScroll: true}); },
    taxOpen: function(button) { var box = out('#nvPurchaseTax'); box.hidden = !box.hidden; button.setAttribute('aria-expanded', String(!box.hidden)); if (!box.hidden) { findShare(); drawResult(); } },
    vatOpen: function(button) { var box = out('#nvPurchaseVat'); box.hidden = !box.hidden; button.setAttribute('aria-expanded', String(!box.hidden)); if (!box.hidden) { findShare(); findVat(); drawResult(); } },
    vatFind: function() { findVat(); drawResult(); },
    vatWay: function(button) { var state = draft(); state.own.vatWay = button.dataset.value; changed(state); drawResult(); },
    vatShare: function(button) { var state = draft(); state.own.vatBuilding = Math.round(values().price * button.dataset.vatShare / 100); changed(state); redraw(); },
    tax: function(button) { var value = button.dataset.value, name = button.dataset.tax, one = {}; one[name] = name === 'homes' ? Number(value) : name === 'company' ? !!value : value; chooseTax(one); },
    share: function(button) { lend(Math.round(values().price * button.dataset.share / 100)); },
    borrow: function() { var now = values(); lend(Math.ceil((now.loan || 0) - review(now).left)); },
    apply: function() {
      var list = changes(), dialog = out('#nvPurchaseApply'); if (!list.length) return;
      dialog.innerHTML = '<form method="dialog"><h3 id="nvPurchaseApplyTitle">매물 정보를 바꿀까요?</h3><p>' + esc(item.address) + '</p>' + list.map(function(one, index) {
        return '<label><input type="checkbox" value="' + index + '"' + (one.borrowed ? '' : ' checked') + '><span>' + one.label + '</span><b><s>' + (one.before == null ? '미제공' : won(one.before)) + '</s> ' + won(one.after) + '</b></label>' +
          (one.field === 'loanAmount' ? '<small>주인이 지금 갖고 있는 융자금입니다. 손님이 새로 받을 대출이면 체크를 빼 주세요.</small>' : '');
      }).join('') + '<div><button value="cancel">취소</button><button value="ok">체크한 항목 바꾸기</button></div></form>';
      dialog.onclose = function() {
        var chosen = list.filter(function(_, index) { return dialog.querySelector('input[value="' + index + '"]').checked; });
        if (dialog.returnValue === 'ok' && chosen.length) saveToListing(chosen);
      };
      dialog.returnValue = ''; dialog.showModal();
    },
    save: function() {
      var state = draft(), name = key, edits = state.edits, owner = account();
      if (state.version == null || state.saving) return;
      state.saving = true; state.failed = ''; drawResult();
      global.JSDataAccessV6.mutate('saveCloudState', {scope: SCOPE, recordKey: name, expectedAccountEmail: owner, expectedVersion: state.version,
        data: {form: 2, rooms: state.rooms, own: state.own, full: state.full, share: state.share || null, big: !!state.big, borrowed: !!state.borrowed, address: clean(item.address), savedAt: new Date().toISOString()}}).then(function(result) {
        state.version = result.version; state.savedAt = when(new Date()); if (state.edits === edits) state.changed = false;
      }).catch(function(error) { state.failed = '저장하지 못했습니다. ' + clean(error && error.message); }).then(function() { state.saving = false; if (name === key) drawResult(); });
    }
  };
  function when(date) { return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0'); }
  // Older reviews: the rooms become totals and the one cost rate becomes the tax.
  function restored(data) {
    var own = Object.assign({}, data.own), rooms = Array.isArray(data.rooms) ? data.rooms : [];
    if (data.form === 2) return own;
    if (rooms.length) { var sum = totals(rooms, !!data.full); own.deposit = sum.deposit; own.rent = sum.rent; }
    if (own.costRate != null) own.taxRate = own.costRate;
    delete own.costRate; return own;
  }
  function load() {
    var state = draft(), name = key;
    if (state.version != null || state.loading) return;
    state.loading = true;
    global.JSDataAccessV6.read('loadCloudState', {scope: SCOPE, recordKey: name, expectedAccountEmail: account()}).then(function(result) {
      var data = result.found && result.data || {};
      state.version = result.version || 0;
      if (result.found) state.savedAt = when(new Date(data.savedAt || result.updatedAt));
      // What was typed while this was loading is newer than the saved review.
      if (!state.changed) { state.rooms = Array.isArray(data.rooms) ? data.rooms : []; state.own = restored(data); state.full = !!data.full; state.share = state.share || data.share; state.big = state.big || !!data.big; state.borrowed = !!data.borrowed; if (name === key) drawFields(); }
    }).catch(function() { state.failed = '저장한 검토를 불러오지 못했습니다. 계산은 되지만 저장은 잠겨 있습니다.'; }).then(function() { state.loading = false; if (name === key) drawResult(); });
  }

  function place() {
    if (!item || !watched) return;
    if (small !== phone()) { small = !small; show(false); return; }
    if (small) { root.removeAttribute('data-nv-map-covered'); return false; }
    return beside(watched, panel, tab);
  }
  // A card of its own on the map, beside the detail and as tall as its content.
  function beside(drawer, card, handle) {
    var detail = drawer.getBoundingClientRect(), list = document.getElementById('sidebar').getBoundingClientRect(), room = detail.left - Math.max(0, list.right);
    var width = Math.min(WIDTH, room - 2 * GAP >= NARROW ? room - 2 * GAP : WIDTH), top = parseFloat(drawer.style.top) || 0, side = Math.round(root.clientWidth - detail.left);
    card.style.top = top + GAP + 'px'; card.style.right = side + GAP + 'px'; handle.style.right = side + 'px'; card.style.setProperty('--nv-beside-width', width + 'px'); card.style.setProperty('--nv-beside-height', global.innerHeight - top - 2 * GAP + 'px');
    // The map's own buttons wait until there is room.
    var free = room - width - GAP;
    if (!card.hidden && free < 180) root.dataset.nvMapCovered = free < 100 ? 'all' : 'part'; else root.removeAttribute('data-nv-map-covered');
    return room >= NARROW + 2 * GAP;
  }
  global.JSPurchaseReviewV1.beside = beside;
  function show(open) {
    if (!small && !full.open) { panel.hidden = !open; tab.hidden = open; place(); return; }
    tab.hidden = small || open;
    if (!open) { if (full.open) full.close(); else panel.hidden = true; return; }
    panel.removeAttribute('style'); panel.hidden = false; full.append(panel); if (!full.open) full.showModal(); out('.nv-buy-body').scrollTop = 0; out('[data-buy-act=close]').focus({preventScroll: true});
  }
  function sync() {
    queued = false;
    // The listing as the detail hands it to its own calculator button.
    var entry = watched.querySelector('.building-calculator-entry-v199'), visible = watched.getAttribute('aria-hidden') !== 'true', data = visible && entry ? entry.dataset.saleItem : '';
    var next = null; try { next = data ? JSON.parse(data) : null; } catch (_) { next = null; }
    var nextKey = next ? clean(next.originalId || next.propertyId) : '';
    if (!nextKey) {
      if (item) { item = null; key = placed = shown = ''; if (full.open) full.close(); panel.hidden = tab.hidden = true; root.removeAttribute('data-nv-map-covered'); }
      return;
    }
    if (!panel) build();
    small = phone();
    if (small && !entry.querySelector('.nv-buy-open')) { var opener = document.createElement('button'); opener.type = 'button'; opener.className = 'nv-buy-open'; opener.dataset.buyAct = 'open'; opener.setAttribute('aria-label', '매입검토'); entry.append(opener); }
    var other = nextKey !== key || data !== shown; item = next; key = nextKey; shown = data;
    if (other) { out('[data-buy-address]').textContent = clean(item.address); redraw(); if (!small) { load(); lookSoon(); } }
    if (placed !== key) { placed = key; show(!!place()); } else place();
  }
  // Buildings that are only passed by are not looked up.
  function lookSoon() { var name = key; global.setTimeout(function() { if (name === key && !panel.hidden) { findShare(); findVat(); drawResult(); } }, 1200); }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(sync); } }
  global.JSPurchaseReviewV1.watch = function(drawer) {
    if (watched === drawer) return queue();
    watched = drawer;
    new MutationObserver(queue).observe(drawer, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden']});
    queue();
  };
})(typeof window === 'undefined' ? globalThis : window);
