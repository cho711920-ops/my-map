/* One-line search of /new: "둔산동 1층 월세 200 이하" fills the existing condition
 * inputs and leaves "둔산동" as the keyword. Searching itself is unchanged. */
(function(global) {
  'use strict';
  var NUMBER = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
  var AMOUNT = '(?:(?:' + NUMBER + ')\\s*(?:억\\s*(?:(?:' + NUMBER + ')\\s*(?:천만?|만)?)?|천만?|만)?\\s*원?)';
  var OVER = '이상|부터|초과', UNDER = '이하|까지|미만|이내|아래';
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
    Object.keys(fields).forEach(function(key) {
      var field = fields[key], ids = field.ids || (key.indexOf('sale') === 0 ? [key + 'Min', key + 'Max'] : ['min' + key, 'max' + key]);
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
  document.addEventListener('keydown', function(event) {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229 && box(event.target)) convert(event.target);
  }, true);
  document.addEventListener('click', function(event) {
    if (event.target.closest && event.target.closest('.search-btn')) convert(document.getElementById('keyword'));
  }, true);
  document.addEventListener('input', function(event) {
    if (event.isTrusted && box(event.target) && event.target.id === 'jsMobileKeywordV1' && drafting(event.target.value, mode())) event.stopPropagation();
  }, true);
  document.addEventListener('change', function(event) {
    if (box(event.target) && event.target.id === 'jsMobileKeywordV1' && convert(event.target)) event.target.dispatchEvent(new Event('input', {bubbles: true}));
  }, true);
})(typeof window === 'undefined' ? globalThis : window);
