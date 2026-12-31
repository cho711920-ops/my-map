/* New building size beside an open land detail (/new, computers). The existing
 * calculator is shown in a card on the map instead of a window that covers the
 * page, so the detail stays usable. Nothing here is saved to the listing. */
(function(global) {
  'use strict';
  if (!global.document || document.documentElement.dataset.ui !== 'new') return;
  var root = document.documentElement, drawer = null, card = null, tab = null, item = null, key = '', loaded = '', dismissed = false;
  function phone() { return !global.JSNewVersionV1 || global.JSNewVersionV1.isPhone() || root.classList.contains('js-mobile-app-v1'); }
  function visible() { return !!item && !!drawer && drawer.getAttribute('aria-hidden') !== 'true' && drawer.hasAttribute('data-nv-land') && !phone(); }

  function build() {
    card = document.createElement('aside'); card.id = 'nvCapacity'; card.className = 'bc-dialog'; card.hidden = true; card.setAttribute('aria-label', '신축 규모 계산');
    tab = document.createElement('button'); tab.id = 'nvCapacityTab'; tab.type = 'button'; tab.hidden = true; tab.textContent = '신축규모';
    document.body.append(card, tab);
    card.addEventListener('bc-close', function() { dismissed = true; draw(); tab.focus({preventScroll: true}); });
    tab.addEventListener('click', reveal);
    global.addEventListener('resize', place);
    document.addEventListener('close', function(event) { if (event.target.matches('.bc-dialog')) draw(); }, true);
    new MutationObserver(function() { if (drawer.getAttribute('aria-hidden') === 'true') { item = null; dismissed = false; } draw(); }).observe(drawer, {attributes: true, attributeFilter: ['aria-hidden']});
  }
  function place() { return visible() && card ? global.JSPurchaseReviewV1.beside(drawer, card, tab) : false; }
  function draw() {
    if (!card) return;
    var shown = !card.hidden, on = visible();
    card.hidden = !on || dismissed; tab.hidden = !on || !dismissed;
    if (on) place(); else if (shown) root.removeAttribute('data-nv-map-covered');
    if (!card.hidden) load();
  }
  function load() {
    // The window opened from the menu takes the form with it: ask for it back.
    if (loaded === key && card.firstElementChild) return;
    var wanted = key, facts = global.JSListingTradeV1.saleSummary(item);
    loaded = key; if (global.JSGraphV1) global.JSGraphV1.ad(item);
    global.openBuildCapacity(String(item.address || ''), {host: card, advertised: {landAreaM2: Number(facts.landAreaM2) || null, zoning: facts.zoning},
      wanted: function() { var still = key === wanted && !card.hidden; if (!still) loaded = ''; return still; }});
  }
  function show(owner, next) {
    if (phone()) return;
    drawer = owner;
    if (!next) { item = null; draw(); return; }
    if (!card) build();
    var facts = global.JSListingTradeV1.saleSummary(next), name = [next.originalId || next.propertyId, next.address, facts.landAreaM2, facts.zoning].join('|');
    var other = name !== key; item = next; key = name;
    if (other) dismissed = false;
    global.requestAnimationFrame(function() {
      if (key !== name) return;
      // Without room beside the detail only the handle is offered.
      if (other && visible() && !place()) dismissed = true;
      draw();
    });
  }
  function reveal() {
    if (!visible() || !card) return false;
    dismissed = false; draw(); card.tabIndex = -1; card.focus({preventScroll: true});
    return true;
  }
  global.JSCapacityBesideV1 = {show: show, place: place, reveal: reveal};
})(window);
