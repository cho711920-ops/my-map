/* One-line search of /new: "둔산동 1층 월세 200 이하" or "1000에 70 이하" fills the existing condition
 * inputs and leaves "둔산동" as the keyword. Searching itself is unchanged. */
(function(global) {
  'use strict';
  var NUMBER = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
  var AMOUNT = '(?:(?:' + NUMBER + ')\\s*(?:억\\s*(?:(?:' + NUMBER + ')\\s*(?:천만?|만)?)?|천만?|만)?\\s*원?)';
  var OVER = '이상|부터|초과|넘는', UNDER = '이하|까지|미만|이내|아래|안쪽|밑';
  // Deposit and rent said together: 1000/70, 1000에 70, 천에 70, 보증금 1000 월세 70.
  var SPOKEN = '[이삼사오육칠팔구]?천(?:\\s*[이삼사오육칠팔구]?백)?|[이삼사오육칠팔구]?백', ONE = '(?:' + AMOUNT + '|(?:' + SPOKEN + '))';
  var SIDE = '(?:(' + OVER + '|' + UNDER + ')(?:으로|로|인|만)?)?', START = '(^|[\\s,]|[동구읍면리로역](?=\\d))', END = '\\s*(?:정도|쯤|내외|짜리)?\\s*' + SIDE + '(?=[\\s,]|$)';
  var DEPOSIT = '(?:보증금|보증|보)\\s*', RENT = '(?:월세|월)\\s*', SPAN = '(' + ONE + ')(?:\\s*~\\s*(' + ONE + '))?';
  var PAIRS = [
    new RegExp(START + '(?:' + DEPOSIT + ')?' + SPAN + '\\s*' + SIDE + '\\s*(?:/|에)\\s*(?:' + RENT + ')?' + SPAN + END),
    new RegExp(START + DEPOSIT + SPAN + '\\s*' + SIDE + '\\s*,?\\s*' + RENT + SPAN + END),
    new RegExp(START + RENT + SPAN + '\\s*' + SIDE + '\\s*,?\\s*' + DEPOSIT + SPAN + END)
  ];
  function spoken(value) {
    var parts = /^([이삼사오육칠팔구]?)(천)?(?:([이삼사오육칠팔구]?)백)?$/.exec(String(value).replace(/\s/g, ''));
    if (!parts) return money(value);
    function digit(word) { return word ? '이삼사오육칠팔구'.indexOf(word) + 2 : 1; }
    return parts[2] ? digit(parts[1]) * 1000 + (parts[3] === undefined ? 0 : digit(parts[3]) * 100) : digit(parts[1]) * 100;
  }
  var lease = {
    Deposit: {label: '보증금|보증|보(?=\\s*\\d)', money: true, plain: 'max'},
    Rent: {label: '월세|월(?=\\s*\\d)', money: true, plain: 'max'},
    Area: {label: '면적|전용', unit: '평', plain: 'min', bare: true}
  };
  var building = {
    price: {label: '매매가|매매|가격', money: true, unitless: 10000, plain: 'max', ids: ['minDeposit', 'maxDeposit']},
    saleLand: {label: '대지면적|대지', unit: '평', plain: 'min'},
    saleGross: {label: '연면적', unit: '평', plain: 'min'},
    saleYield: {label: '수익률', unit: '%', plain: 'min'}
  };
  var land = {
    price: building.price,
    saleUnitPrice: {label: '평당가|평당', money: true, plain: 'max'},
    saleLand: {label: '토지면적|토지|면적', unit: '평', plain: 'min', bare: true}
  };

  function plain(value) { return Number(String(value).replace(/,/g, '')); }
  // Everything is stored in 만원, the unit of the existing inputs.
  function money(text, unitless) {
    var value = String(text).replace(/\s|원/g, ''), parts = value.match(/^([\d.,]+)억(?:([\d.,]+)(천)?만?)?$/);
    if (parts) return Math.round(plain(parts[1]) * 10000 + (parts[2] ? plain(parts[2]) * (parts[3] ? 1000 : 1) : 0));
    parts = value.match(/^([\d.,]+)(천만?|만)?$/);
    if (!parts) return NaN;
    return Math.round(plain(parts[1]) * (parts[2] ? parts[2] === '만' ? 1 : 1000 : unitless && plain(parts[1]) < 1000 ? unitless : 1) * 100) / 100;
  }

  function parse(text, mode) {
    var rest = ' ' + String(text || '') + ' ', values = {}, fields = mode === 'building_sale' ? building : mode === 'land_sale' ? land : lease;
    function set(ids, low, high) { values[ids[0]] = low == null ? '' : String(low); values[ids[1]] = high == null ? '' : String(high); }
    if (fields === lease) PAIRS.some(function(pattern, order) {
      var before = rest;
      rest = rest.replace(pattern, function(all, gap, first, firstEnd, firstSide, second, secondEnd, secondSide) {
        var one = [first, firstEnd].map(function(value) { return value ? spoken(value) : null; }), two = [second, secondEnd].map(function(value) { return value ? spoken(value) : null; });
        var deposit = order === 2 ? two[0] : one[0], rent = order === 2 ? one[0] : two[0];
        // "3/14" is a floor, not a deposit of 30,000 won.
        if (![deposit, rent].every(Number.isFinite) || !order && (deposit && deposit < 50 || rent >= 10000) || one[1] != null && one[1] < one[0] || two[1] != null && two[1] < two[0]) return all;
        // One word at the end speaks for both amounts.
        function put(ids, span, side) { var low = side && new RegExp(OVER).test(side); if (span[1] != null) set(ids, span[0], span[1]); else set(ids, low ? span[0] : null, low ? null : span[0]); }
        put(order === 2 ? ['minRent', 'maxRent'] : ['minDeposit', 'maxDeposit'], one, firstSide || secondSide);
        put(order === 2 ? ['minDeposit', 'maxDeposit'] : ['minRent', 'maxRent'], two, secondSide);
        return gap + ' ';
      });
      return rest !== before;
    });
    Object.keys(fields).forEach(function(key) {
      var field = fields[key], ids = field.ids || (key.indexOf('sale') === 0 ? [key + 'Min', key + 'Max'] : ['min' + key, 'max' + key]);
      if (ids[0] in values) return;
      var amount = field.money ? AMOUNT : '(?:' + NUMBER + ')\\s*' + (field.unit === '%' ? '(?:%|퍼센트)?' : field.unit + '?');
      var last = field.bare ? '(?:' + NUMBER + ')\\s*' + field.unit : null;
      function read(value) { return field.money ? money(value, field.unitless) : plain(String(value).match(new RegExp(NUMBER))[0]); }
      function take(head, first) {
        var found = false;
        rest = rest.replace(new RegExp('(^|[\\s,])' + head + '(' + (head ? first : amount) + ')\\s*(?:~|-|에서)\\s*(' + (last && !head ? last : amount) + ')(?=[\\s,]|$)', 'i'), function(all, gap, low, high) {
          var a = read(low), b = read(high); if (!(a <= b)) return all;
          found = true; set(ids, a, b); return ' ';
        });
        if (!found) rest = rest.replace(new RegExp('(^|[\\s,])' + head + '(' + first + ')\\s*(' + OVER + '|' + UNDER + ')?(?=[\\s,]|$)', 'i'), function(all, gap, value, side) {
          var number = read(value); if (!Number.isFinite(number)) return all;
          found = true;
          var low = side ? new RegExp(OVER).test(side) : field.plain === 'min';
          set(ids, low ? number : null, low ? null : number); return ' ';
        });
        return found;
      }
      if (!take('(?:' + field.label + ')\\s*', amount) && last) take('', last);
    });
    if (mode !== 'building_sale' && mode !== 'land_sale') {
      rest = rest.replace(/(^|[\s,])지하\s*(?:(\d)\s*층?|층)?(?=[\s,]|$)/, function(all, gap, depth) {
        set(['minFloor', 'maxFloor'], depth ? -depth : null, depth ? -depth : -0.5); return ' ';
      });
      if (!('minFloor' in values)) rest = rest.replace(/(^|[\s,])(\d{1,2})\s*(?:층\s*)?(?:~|-|에서)\s*(\d{1,2})\s*층(?=[\s,]|$)/, function(all, gap, low, high) {
        if (Number(low) > Number(high)) return all;
        set(['minFloor', 'maxFloor'], low, high); return ' ';
      });
      if (!('minFloor' in values)) rest = rest.replace(new RegExp('(^|[\\s,])(\\d{1,2})\\s*층\\s*(' + OVER + '|' + UNDER + ')?(?=[\\s,]|$)'), function(all, gap, floor, side) {
        var low = side && new RegExp(OVER).test(side);
        set(['minFloor', 'maxFloor'], side && !low ? null : floor, low ? null : floor); return ' ';
      });
    }
    var found = Object.keys(values).length > 0;
    return {found: found, values: values, keyword: found ? rest.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').replace(/^[\s,]+|[\s,]+$/g, '') : String(text || '')};
  }
  // True while a condition is still being typed, so that a phone does not
  // look for a place called "월세".
  function drafting(text, mode) {
    if (mode !== 'building_sale' && mode !== 'land_sale' && /[\d천백억만원하상]\s*(?:\/|에)\s*(?:월세?\s*)?[\d,]*\s*(?:만원?)?\s*이?\s*$/.test(String(text || '')) && /\d|[천백]에/.test(text)) return true;
    return parse(text, mode).found || /(?:^|\s)(?:보증금?|월세|매매가?|가격|대지|연면적|수익률|평당가?|토지면적|면적|전용|지하)(?:\s|$)|\d\s*(?:평|층|억|만|천)?\s*(?:이|이상|이하)?\s*$/.test(String(text || '')) && /보증|월세|매매|가격|대지|면적|수익률|평당|전용|지하|\d\s*(?:평|층)/.test(String(text || ''));
  }
  global.JSNewVersionSearchV1 = {parse: parse, drafting: drafting};
  if (!global.document || global.document.documentElement.dataset.ui !== 'new') return;

  var document = global.document;
  function mode() { return global.JSListingTradeV1 && global.JSListingTradeV1.getMode ? global.JSListingTradeV1.getMode() : 'lease'; }
  function box(node) { return node && (node.id === 'keyword' || node.id === 'jsMobileKeywordV1') ? node : null; }
  function convert(input) {
    var result = parse(input.value, mode());
    if (!result.found) return false;
    var inputs = Object.keys(result.values).map(function(id) { return [document.getElementById(id), result.values[id]]; });
    if (inputs.some(function(pair) { return !pair[0]; })) return false;
    inputs.forEach(function(pair) { pair[0].value = pair[1]; });
    input.value = result.keyword;
    return true;
  }
  // Neither what was typed before nor saved addresses drop down under the box.
  document.getElementById('keyword').autocomplete = 'off';
  // One line fills both the conditions and the keyword, so one reset clears both.
  // The keyword goes first: the reset then reads the list once, without it.
  document.addEventListener('click', function(event) {
    if (!event.target.closest || !event.target.closest('#leaseMapFiltersV308 [data-lease-reset], #leaseMapFilterPanelV308[data-view="all"] [data-clear]')) return;
    var keyword = document.getElementById('keyword'), typed = document.getElementById('jsMobileKeywordV1'), had = keyword.value.trim();
    keyword.value = ''; if (typed) typed.value = '';
    global.jsMobileGlobalKeywordV1 = false;
    // Without a condition to clear, the reset itself reads nothing.
    if (had && !document.querySelector('#leaseMapFiltersV308 [data-lease-open].is-applied')) global.setTimeout(function() { global.applyFilter(); }, 0);
  }, true);
  document.addEventListener('keydown', function(event) {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229 && box(event.target)) convert(event.target);
  }, true);
  document.addEventListener('click', function(event) {
    if (event.target.closest && event.target.closest('.search-btn')) convert(document.getElementById('keyword'));
  }, true);
  document.addEventListener('input', function(event) {
    if (event.isTrusted && box(event.target) && event.target.id === 'jsMobileKeywordV1' && drafting(event.target.value, mode())) event.stopPropagation();
  }, true);
  // Several kinds of building at once. The existing select keeps one value, so
  // several are one more option of it, "house,multifamily". Every place that
  // compares the value is told what that means; a single kind goes as before.
  var KIND = 'saleCategoryFilter';
  function several(value) { return String(value || '').indexOf(',') > 0; }
  function kindSelect() { return document.getElementById(KIND); }
  function kindOptions() { var select = kindSelect(); return select ? Array.prototype.filter.call(select.options, function(option) { return option.value && !several(option.value); }) : []; }
  function kindLabel(value) {
    var names = kindOptions().filter(function(option) { return value.split(',').indexOf(option.value) >= 0; }).map(function(option) { return option.textContent; });
    return names.length > 1 ? names[0] + ' 외 ' + (names.length - 1) : names[0] || value;
  }
  function withKind(filters, value) { var copy = Object.assign({}, filters); copy[KIND] = value; return copy; }
  function understandKinds() {
    var work = global.JSSaleWorkbenchV1, matches = work.matches, chips = work.chips;
    work.matches = function(item, values) {
      var wanted = values || work.filterValues(), trade = global.JSListingTradeV1;
      if (!several(wanted[KIND])) return matches(item, values);
      if (trade.isSale(item) && trade.normalizedSaleCategory(item) !== 'land' && wanted[KIND].split(',').indexOf(trade.normalizedSaleCategory(item)) < 0) return false;
      return matches(item, withKind(wanted, ''));
    };
    work.chips = function() { return chips().map(function(chip) { return chip.key === KIND && several(chip.label) ? {key: chip.key, label: kindLabel(chip.label)} : chip; }); };
    global.JSDataAccessV6 = Object.freeze(Object.assign({}, global.JSDataAccessV6, {read: readKinds(global.JSDataAccessV6.read)}));
  }
  // The server compares one kind. Several are asked one by one and joined.
  function readKinds(read) {
    return function(action, params, options) {
      var spec = null;
      if (action === 'listingQuery' && params && String(params.spec).indexOf(',') > 0) try { spec = JSON.parse(params.spec); } catch (_) {}
      if (!spec || !spec.filters || !several(spec.filters[KIND])) return read.apply(this, arguments);
      function ask(kind) { var one = Object.assign({}, params, {spec: JSON.stringify(Object.assign({}, spec, {filters: withKind(spec.filters, kind)}))}); delete one.since; delete one.fields; return read(action, one, options); }
      // These answer with identities for the whole market, whatever its kinds.
      if ((params.industry || params.keyword) && !params.repairs) return ask('');
      return Promise.all(spec.filters[KIND].split(',').map(ask)).then(function(packets) { return joinKinds(packets, spec); });
    };
  }
  function joinKinds(packets, spec) {
    var first = packets[0], names = JSON.stringify(first.fields), rows = new Map();
    if (packets.some(function(packet) { return !packet || !Array.isArray(packet.rows) || packet.revision !== first.revision || JSON.stringify(packet.fields) !== names; })) throw new Error('목록이 갱신되어 다시 확인합니다.');
    function at(name) { return first.fields.indexOf(name); }
    var id = at('propertyId'), counts = [at('queryMatchedOriginalCountV152'), at('unifiedOriginalCountV8')], sources = at('sourceTypesV8');
    packets.forEach(function(packet) {
      packet.rows.forEach(function(row) {
        var same = rows.get(row[id]);
        if (!same) { rows.set(row[id], row.slice()); return; }
        // One listing whose advertisements are of two chosen kinds.
        counts.forEach(function(index) { if (index >= 0) same[index] = (Number(same[index]) || 0) + (Number(row[index]) || 0); });
        if (sources >= 0) same[sources] = Array.from(new Set((same[sources] || []).concat(row[sources] || [])));
      });
    });
    // The order in which the server hands out every other result.
    var absent = at('unifiedAbsenceConfirmedTimeV1'), since = at('registrationAt'), sheet = at('sheetRow');
    function time(value) { return typeof value === 'number' ? value : Number(value) || Date.parse(value) || 0; }
    var joined = Array.from(rows.values()).sort(function(a, b) {
      return (spec.doneOnly && absent >= 0 ? time(b[absent]) - time(a[absent]) : 0) || time(b[since]) - time(a[since]) || (Number(b[sheet]) || 0) - (Number(a[sheet]) || 0);
    });
    return Object.assign({}, first, {rows: joined, total: joined.length, numericCatalogV177: undefined});
  }
  function pickKind(section, value) {
    var source = kindSelect(), shown = section.querySelector('select[data-choice-input]'), chosen = source.value ? source.value.split(',') : [];
    if (!value) chosen = [];
    else if (chosen.indexOf(value) >= 0) chosen = chosen.filter(function(one) { return one !== value; });
    else chosen.push(value);
    var next = kindOptions().map(function(option) { return option.value; }).filter(function(one) { return chosen.indexOf(one) >= 0; }).join(',');
    if (several(next)) [source, shown].forEach(function(select) {
      if (!Array.prototype.some.call(select.options, function(option) { return option.value === next; })) select.add(new Option(kindLabel(next), next));
    });
    shown.value = next;
    shown.dispatchEvent(new Event('change', {bubbles: true}));
    Array.prototype.slice.call(source.options).forEach(function(option) { if (several(option.value) && !option.selected) option.remove(); });
    paintKinds();
  }
  function paintKinds() {
    var source = kindSelect(), chosen = source && source.value ? source.value.split(',') : [];
    document.querySelectorAll('.nv-kinds button').forEach(function(button) {
      var on = String(button.value ? chosen.indexOf(button.value) >= 0 : !chosen.length);
      if (button.getAttribute('aria-pressed') !== on) button.setAttribute('aria-pressed', on);
    });
  }
  function showKinds() {
    var section = document.querySelector('#leaseMapFilterPanelV308 [data-lease-field="' + KIND + '"]');
    if (section && !section.querySelector('.nv-kinds')) {
      var group = document.createElement('div');
      group.className = 'nv-kinds'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', '건물 구분 여러 개 선택');
      [new Option('전체', '')].concat(kindOptions()).forEach(function(option) {
        var button = document.createElement('button');
        button.type = 'button'; button.value = option.value; button.textContent = option.textContent;
        button.addEventListener('click', function() { pickKind(section, button.value); });
        group.append(button);
      });
      section.classList.add('nv-kind-field'); section.append(group);
    }
    paintKinds();
  }
  (function whenLoaded() {
    var panel = document.getElementById('leaseMapFilterPanelV308'), tools = document.getElementById('leaseMapFiltersV308');
    if (!panel || !tools || !global.JSSaleWorkbenchV1 || !global.JSDataAccessV6 || !kindSelect()) { global.setTimeout(whenLoaded, 100); return; }
    understandKinds();
    new MutationObserver(showKinds).observe(panel, {childList: true});
    new MutationObserver(paintKinds).observe(tools, {subtree: true, attributes: true, attributeFilter: ['class']});
  })();
  document.addEventListener('change', function(event) {
    if (box(event.target) && event.target.id === 'jsMobileKeywordV1' && convert(event.target)) event.target.dispatchEvent(new Event('input', {bubbles: true}));
  }, true);
})(typeof window === 'undefined' ? globalThis : window);
