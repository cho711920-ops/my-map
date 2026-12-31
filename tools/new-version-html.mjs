// /new is the same application document as "/" with its own stylesheets and
// its own extra scripts. Listing reads, saves, roles and login stay in one place.
// Browsers keep these files for a year: raise it whenever one of them changes.
const VERSION = 54;
const HEAD = ['new-version-v1', 'new-version-windows-v1', 'new-version-phone-v1', 'new-version-graph-v1', 'new-version-draw-v1', 'new-version-look-v1'].map(name => '<link rel="stylesheet" href="css/' + name + '.css?v=' + VERSION + '">').join('\n');
export const THEME_PREFIX = 'new-theme-';
// The first list is asked for while the document is still arriving, instead of
// after it. The server answers only the signed-in account named here, and
// data-access-v6.js uses the answer only once that same account is confirmed.
export const EARLY_LISTING = `<script>
(function () {
  try {
    var node = document.getElementById('jsNavigationSessionV149'), session = node && JSON.parse(node.textContent), saved = JSON.parse(localStorage.getItem('js-query-saved-v361') || 'null');
    var account = session ? session.queryListingsV152 === true && String(session.email || '') : saved && String(saved.account || ''), mode = document.documentElement.dataset.listingTradeMode || 'lease', filters = {};
    if (!account) return;
    ['keyword','typeFilter','sourceFilter','floorQuickFilter','brokerageFeeFilter','sortFilter','industryFilter','minDeposit','maxDeposit','minRent','maxRent','minPremium','maxPremium','minArea','maxArea','minFloor','maxFloor','saleLandMin','saleLandMax','saleGrossMin','saleGrossMax','saleYieldMin','saleYieldMax','saleUnitPriceMin','saleUnitPriceMax','saleCategoryFilter','saleLandUseFilter','saleZoningFilter'].forEach(function (name) { filters[name] = name === 'sortFilter' ? 'latest' : ''; });
    var spec = JSON.stringify({mode: mode, filters: filters, hideDone: true, doneOnly: false, gongsilOnly: false, newListingDays: 0}), epoch = localStorage.getItem('js-query-epoch-v152:' + account) || '';
    var known = saved && saved.account === account && saved.modes[mode], params = {spec: spec};
    if (known && known.spec === spec && known.epoch === epoch) { params.since = known.since; params.fields = JSON.stringify(known.fields); params.delta = '400'; }
    else if (mode !== 'lease') return;
    params.navigation = '228';
    var controller = new AbortController(), query = new URLSearchParams(Object.assign({}, params, {action: 'listingQuery', expectedAccountEmail: account, _: String(Date.now())}));
    var early = window.JSEarlyListingV361 = {account: account, epoch: epoch, params: params, startedAt: Date.now(), controller: controller,
      promise: fetch('/api/data?' + query, {credentials: 'same-origin', cache: 'no-store', priority: 'high', headers: {'X-JS-Query-Client': 'ranges-v189'}, signal: controller.signal}).catch(function () { return null; })};
    setTimeout(function () { if (window.JSEarlyListingV361 === early) { delete window.JSEarlyListingV361; controller.abort(); } }, 10000);
  } catch (_) { /* The ordinary request follows. */ }
})();
</script>`;
// The pictures of the map come from here; the first ones need not wait for a connection.
const EARLY = '<link rel="preconnect" href="https://mts.kakaocdn.net"><link rel="stylesheet" href="css/new-version-login-v1.css?v=1">';
const BODY = '<script data-auth-critical src="js/new-version-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-memo-v1.js?v=2"></script><script data-auth-critical src="js/new-version-search-v1.js?v=3"></script><script data-auth-critical src="js/new-version-standard-v1.js?v=3"></script><script data-auth-critical src="js/new-version-purchase-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-capacity-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-graph-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-draw-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-lease-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-estate-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-register-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-building-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-nophoto-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-lot-contacts-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-favorite-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-tidy-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-ease-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-manage-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-office-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-touch-v1.js?v=' + VERSION + '"></script><script data-auth-critical src="js/new-version-phone-v1.js?v=' + VERSION + '"></script>';

export function newVersionHtml(index) {
  const replace = (html, search, value) => {
    if (html.split(search).length !== 2) throw new Error('The application document changed: ' + search);
    return html.replace(search, () => value);
  };
  let html = replace(index, '<html class="auth-pending">', '<html class="auth-pending" data-ui="new">');
  html = replace(html, '<title>', EARLY_LISTING + '\n<title>');
  html = replace(html, '<template id="jsAuthenticatedHeadAssets">', EARLY + '\n<template id="jsAuthenticatedHeadAssets">');
  const end = html.indexOf('</template>', html.indexOf('<template id="jsAuthenticatedHeadAssets">'));
  // Copies of the existing sheets with the blue family repainted (see
  // new-version-palette.mjs). "/" keeps loading the originals.
  html = html.slice(0, end).replace(/(<link rel="stylesheet" href=")css\/(?!auth-gate|new-)([\w.-]+\.css)/g, '$1css/' + THEME_PREFIX + '$2') + HEAD + '\n' + html.slice(end);
  html = replace(html, 'name="theme-color" content="#0568e8"', 'name="theme-color" content="#ffffff"');
  // First in the body, so the frame exists before the map and list are drawn.
  html = replace(html, '<template id="jsAuthenticatedBodyAssets">', '<template id="jsAuthenticatedBodyAssets">\n' + BODY);
  // The code of the first screen is named at the end of a long document. Name
  // it at the top too, so that a first visit downloads both together. It is
  // public code and still runs only after the account is confirmed.
  const code = [...html.matchAll(/<script data-auth-critical src="(js\/[^"]+)"/g)].map(match => match[1]).filter(src => !html.includes('<link rel="preload" as="script" href="' + src + '"'));
  return html.replace('<title>', () => code.map(src => '<link rel="preload" as="script" href="' + src + '">').join('\n') + '\n<title>');
}

function splitOutside(text, separator) {
  const parts = ['']; let depth = 0;
  for (const char of text) {
    if (char === '(' || char === '[') depth++; else if (char === ')' || char === ']') depth--;
    if (!depth && separator.test(char)) parts.push(''); else parts[parts.length - 1] += char;
  }
  return parts;
}
const weight = selector => [/#[\w-]+/g, /\.[\w-]+|\[[^\]]*\]|:(?!is|where|not|:)[\w-]+/g, /(?:^|[\s>+~(])[a-z][\w-]*/g].map(kind => (selector.match(kind) || []).length).join();

// Browsers file a rule under the class, id or tag of the element it paints. A
// rule ending in :is(.a, .b) has none, so it is tried on every element of the
// page. ":is(.a), :is(.b)" means the same and is filed properly. Lists whose
// members weigh differently stay as written, since splitting would change them.
export function splitSubjects(selector) {
  if (/^@/.test(selector)) return selector;
  return splitOutside(selector, /,/).flatMap(one => {
    one = one.trim();
    const subject = splitOutside(one, /[\s>+~]/).pop(), list = /^:(is|where)\(/.exec(subject);
    if (!list) return one;
    let end = list[0].length;
    for (let depth = 1; depth; end++) if (subject[end] === '(') depth++; else if (subject[end] === ')') depth--;
    const members = splitOutside(subject.slice(list[0].length, end - 1), /,/).map(member => member.trim());
    if (list[1] === 'is' && new Set(members.map(weight)).size > 1) return one;
    const before = one.slice(0, one.length - subject.length), after = subject.slice(end);
    return members.map(member => before + ':' + list[1] + '(' + member + ')' + after);
  }).join(', ');
}

// The older sheets carry many !important rules. Rules marked important inside
// a cascade layer win over important rules outside one, so the new design does
// not need longer selectors, and "/" never loads this file.
export function newVersionCss(source) {
  let depth = 0, keyframes = -1, text = '', out = '';
  const flush = end => {
    const declaration = text.trim();
    if (declaration) out += keyframes < 0 && /^[-\w]+\s*:/.test(declaration) && !/!important$/.test(declaration) && !declaration.startsWith('--')
      ? declaration + '!important' + end : declaration + end;
    else if (end !== ';') out += end;
    text = '';
  };
  source = source.replace(/\/\*[\s\S]*?\*\//g, '');
  let quote = '', parens = 0;
  for (const char of source) {
    if (quote) { text += char; if (char === quote) quote = ''; continue; }
    if (char === '"' || char === "'") { quote = char; text += char; continue; }
    if (char === '(') parens++; else if (char === ')') parens--;
    if (parens) { text += char; continue; }
    if (char === '{') { if (/^@(?:-webkit-)?keyframes/.test(text.trim()) && keyframes < 0) keyframes = depth; out += (keyframes < 0 ? splitSubjects(text.trim()) : text.trim()) + '{'; text = ''; depth++; }
    else if (char === '}') { flush(''); out += '}\n'; depth--; if (depth === keyframes) keyframes = -1; }
    else if (char === ';') flush(';');
    else text += char;
  }
  return '@layer js-new-version{\n' + out + '}\n';
}
