/* The new version on phones and tablets held upright: the map beside the list
 * once there is room, and one button for the map tools. The views, lists and
 * tools themselves belong to the scripts shared with "/". */
(function(global) {
  'use strict';
  var root = document.documentElement, wide = global.matchMedia('(min-width: 600px)');
  function byId(id) { return document.getElementById(id); }
  function phone() { return !!(global.JSPhoneDeviceV1 && global.JSPhoneDeviceV1.isMobileLayout && global.JSPhoneDeviceV1.isMobileLayout()); }

  // One column: a place pressed on the map brings its listings up over the lower
  // half. The bottom menu and a search still open the whole list.
  var tap = null, seen = '', sheet = null;
  function half(open) { root.toggleAttribute('data-nv-half', open); }
  function rise() {
    var view = root.getAttribute('data-jsm-mobile-view') || '', before = seen;
    seen = view;
    if (view !== 'list') { half(false); return; }
    if (before === 'list' || root.hasAttribute('data-nv-split')) return;
    half(!!tap && Date.now() - tap.at < 1500);
    if (!root.hasAttribute('data-nv-half')) return;
    // The pressed place stays above the listings.
    var top = byId('map').getBoundingClientRect().top, edge = global.innerHeight * .44, map = global.map, pin = global.keepPinnedClusterSelectionAcrossTransientUiV6525;
    if (tap.y < edge - 44 || !map || typeof map.panBy !== 'function') return;
    if (typeof pin === 'function') pin(1500);
    map.panBy(0, Math.round(tap.y - (top + edge) / 2));
  }
  function buildSheet() {
    var sidebar = byId('sidebar'), count = byId('jsPhoneListCountV2');
    if (sheet || !sidebar || !count) return;
    sheet = document.createElement('button');
    sheet.type = 'button'; sheet.id = 'nvSheet';
    sheet.innerHTML = '<b></b><span>전체 목록</span>';
    sidebar.prepend(sheet);
    var name = function() { if (sheet.firstChild.textContent !== count.textContent) sheet.firstChild.textContent = count.textContent; };
    new MutationObserver(name).observe(count, {childList: true, characterData: true, subtree: true}); name();
    var from = null, moved = 0;
    sheet.addEventListener('pointerdown', function(event) { from = event.clientY; moved = 0; root.setAttribute('data-nv-pulling', ''); sheet.setPointerCapture(event.pointerId); });
    sheet.addEventListener('pointermove', function(event) { if (from !== null) { moved = event.clientY - from; sidebar.style.setProperty('--nv-pull', Math.max(-120, moved) + 'px'); } });
    var end = function(event) {
      if (from === null) return;
      from = null; root.removeAttribute('data-nv-pulling'); sidebar.style.removeProperty('--nv-pull');
      if (event.type === 'pointercancel') return;
      if (moved > 60) global.JSMobileAppV1.setView('map'); else if (moved < -30) half(false);
    };
    sheet.addEventListener('pointerup', end); sheet.addEventListener('pointercancel', end);
    sheet.addEventListener('click', function() { if (Math.abs(moved) < 8) half(false); });
  }
  document.addEventListener('pointerdown', function(event) { tap = event.target.closest && event.target.closest('#map') ? {at: Date.now(), y: event.clientY} : null; }, true);
  document.addEventListener('click', function(event) { if (event.target.closest && event.target.closest('[data-mobile-view="list"]')) half(false); }, true);

  // An unfolded phone opens with both; folding it again returns to the map.
  var paired = false;
  function sync() {
    var split = phone() && wide.matches, app = global.JSMobileAppV1;
    root.toggleAttribute('data-nv-split', split);
    if (split) half(false);
    if (!phone()) show(false);
    rise();
    if (!app || !root.hasAttribute('data-jsm-mobile-view')) return;
    if (split && !paired) {
      paired = true;
      if (app.getView() !== 'list') app.setView('list', {fromHistory: true});
    } else if (!split && paired) {
      paired = false;
      if (phone() && app.getView() === 'list' && !(global.history.state && global.history.state.jsmMobileView === 'list')) app.setView('map', {fromHistory: true});
    }
  }

  // The map learns its new width and keeps the same place in the middle.
  var width = 0;
  function fit() {
    var node = byId('map'), next = node ? node.clientWidth : 0, map = global.map;
    if (!phone() || !next || next === width) return;
    var first = !width; width = next;
    if (first || !map || typeof map.relayout !== 'function') return;
    var pin = global.keepPinnedClusterSelectionAcrossTransientUiV6525;
    if (typeof pin === 'function') pin(1000);
    var center = map.getCenter();
    map.relayout(); map.setCenter(center);
    if (typeof pin === 'function') pin(1000);
  }

  var tools = null, button = null;
  function show(open) {
    if (!tools || tools.hasAttribute('data-nv-open') === open) return;
    tools.toggleAttribute('data-nv-open', open); root.toggleAttribute('data-nv-tools', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? '지도 도구 닫기' : '지도 도구 열기');
    button.innerHTML = open ? '<span>지도 도구</span><svg class="map-quick-icon-v638" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
      : '<svg class="map-quick-icon-v638" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg><span>도구</span>';
    if (!open && typeof global.closeMapQuickPopoversV657 === 'function') global.closeMapQuickPopoversV657();
  }
  function build() {
    tools = byId('mapQuickTools');
    var inner = tools && tools.querySelector('.map-quick-tools-inner');
    if (!inner || button) return;
    button = document.createElement('button');
    button.type = 'button'; button.className = 'map-quick-tool-btn nv-tools-btn';
    button.setAttribute('aria-controls', 'mapQuickTools');
    inner.prepend(button);
    // The open tools stand under two headings; their places are in the css.
    ['지도', '주변 정보'].forEach(function(name) { var head = document.createElement('i'); head.className = 'nv-tools-head'; head.dataset.word = name; head.setAttribute('aria-hidden', 'true'); inner.append(head); });
    tools.setAttribute('data-nv-open', ''); show(false);
    button.addEventListener('click', function(event) { event.stopPropagation(); show(!tools.hasAttribute('data-nv-open')); });
    document.addEventListener('click', function(event) {
      if (!tools.hasAttribute('data-nv-open') || button.contains(event.target)) return;
      var pressed = event.target.closest('#mapQuickTools button');
      if (!pressed) { if (!tools.contains(event.target)) show(false); return; }
      // Switches of a small menu stay in sight; a tool for the map makes room for it.
      if (pressed.getAttribute('role') === 'switch' || pressed.id === 'mapRadiusBtn' || pressed.hasAttribute('aria-controls') && pressed.id !== 'saleMapViewsBtnV45') return;
      global.setTimeout(function() { show(false); }, 0);
    }, true);
    if (global.ResizeObserver) new global.ResizeObserver(fit).observe(byId('map'));

  }

  // The search inside the list also tells how many listings it looks through.
  var counted = false, waiting = new MutationObserver(nameSearch);
  function nameSearch() {
    var count = byId('jsPhoneListCountV2'), search = byId('listSearchV313'), plain = search && search.placeholder;
    buildSheet();
    if (count && search && !counted) {
      counted = true; waiting.disconnect();
      var name = function() { search.placeholder = phone() && count.textContent ? count.textContent + (/개$/.test(count.textContent) ? '에서 찾기' : '') : plain; };
      new MutationObserver(name).observe(count, {childList: true, characterData: true, subtree: true}); name();
    }
  }

  function boot() { build(); sync(); if (!(counted && sheet) && byId('listToolbar')) { waiting.observe(byId('listToolbar'), {childList: true}); nameSearch(); } }
  sync();
  new MutationObserver(sync).observe(root, {attributes: true, attributeFilter: ['data-jsm-mobile-view']});
  wide.addEventListener('change', sync);
  global.addEventListener('js-phone-device-change', sync);
  if (document.readyState === 'complete') boot(); else global.addEventListener('load', boot, {once: true});
  if (document.readyState !== 'loading') boot(); else document.addEventListener('DOMContentLoaded', boot, {once: true});
})(window);
