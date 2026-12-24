/* Navigation frame of /new. Every button calls the function the existing
 * screen already uses; no listing is read, filtered or saved here. */
(function(global) {
  'use strict';
  var root = document.documentElement;
  if (root.dataset.ui !== 'new' || global.JSNewVersionV1) return;

  var icons = {
    list: '<path d="M4 11 12 4l8 7v9H4zM9.5 20v-6h5v6"/>',
    favorite: '<path d="M6 4h12v16l-6-4.5L6 20z"/>',
    visit: '<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="18.5" r="2.5"/><path d="M15 5.5H8.5a3.25 3.25 0 0 0 0 6.5h7a3.25 3.25 0 0 1 0 6.5H9"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    operations: '<path d="M4 20h16M7 20v-8M12 20V5M17 20v-5"/>',
    more: '<path d="M4 7h16M4 12h16M4 17h16"/>'
  };
  function byId(id) { return document.getElementById(id); }
  function call(name) {
    if (typeof global[name] === 'function') return global[name].apply(global, Array.prototype.slice.call(arguments, 1));
  }
  function phone() { return !!(global.JSPhoneDeviceV1 && global.JSPhoneDeviceV1.isMobileLayout && global.JSPhoneDeviceV1.isMobileLayout()); }
  function item(action, label) {
    return '<button type="button" data-nv="' + action + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + icons[action] + '</svg><span>' + label + '</span></button>';
  }

  var actions = {
    list: function() {
      call('closeUnifiedFavoritesV7');
      if (global.JSMapListPanelV1 && !global.JSMapListPanelV1.isOpen()) global.JSMapListPanelV1.open();
    },
    favorite: function() { call('openUnifiedFavoritesV7'); },
    visit: function() { call('startAiVisitPreview'); },
    add: function() { call('openQuickAddModal'); },
    operations: function() { call('openOperationsCenter', 'dashboard'); },
    more: function(event) { call('toggleMapQuickPopoverV657', 'more', event); },
    today: function() { call('toggleNewListingDays', 1); },
    check: function() { call('toggleGongsilOnly'); },
    zoomIn: function() { if (global.map) global.map.setLevel(global.map.getLevel() - 1, {animate: true}); },
    zoomOut: function() { if (global.map) global.map.setLevel(global.map.getLevel() + 1, {animate: true}); },
    around: function() {
      var open = !around.hasAttribute('data-open');
      call('closeMapQuickPopoversV657');
      setAround(open);
    }
  };
  document.addEventListener('click', function(event) {
    var button = event.target.closest('[data-nv]');
    if (button) actions[button.dataset.nv](event);
    if (!event.target.closest('.nv-around')) setAround(false);
  }, true); // Before the listeners that close menus on an outside click.
  document.addEventListener('keydown', function(event) {
    if (event.key !== 'Escape' || !around || !around.hasAttribute('data-open')) return;
    setAround(false); around.firstElementChild.focus({preventScroll: true}); event.stopPropagation();
  }, true);

  var around = null;
  function setAround(open) {
    if (!around) return;
    around.toggleAttribute('data-open', open);
    around.firstElementChild.setAttribute('aria-expanded', String(open));
  }

  function build() {
    var wrap = byId('wrap');
    if (!wrap || byId('nvRail')) return;
    var rail = document.createElement('nav');
    rail.id = 'nvRail'; rail.setAttribute('aria-label', '주 메뉴');
    rail.innerHTML = item('list', '매물') + item('favorite', '찜') + item('visit', '임장') + '<i></i>' +
      item('add', '등록') + item('operations', '운영센터') + item('more', '더보기');
    var work = document.createElement('div');
    work.id = 'nvWork'; work.setAttribute('role', 'group'); work.setAttribute('aria-label', '오늘 할 일');
    work.innerHTML = '<button type="button" data-nv="today" aria-pressed="false">오늘 신규</button>' +
      '<button type="button" data-nv="check" aria-pressed="false">확인할 매물</button>';
    var zoom = document.createElement('div');
    zoom.id = 'nvZoom'; zoom.setAttribute('role', 'group'); zoom.setAttribute('aria-label', '지도 확대와 축소');
    zoom.innerHTML = '<button type="button" data-nv="zoomIn" aria-label="지도 확대">+</button><button type="button" data-nv="zoomOut" aria-label="지도 축소">−</button>';
    wrap.prepend(rail, work); byId('map').after(zoom);

    // Favourites opens from the rail, so its map button steps aside.
    var hearts = byId('mapQuickListBtn'); if (hearts) hearts.parentNode.classList.add('nv-in-rail');

    // Say so when the settled result of this map and these conditions is empty.
    var list = byId('list'), count = byId('mapListingCountV825');
    if (list && count) {
      var markEmpty = function() {
        list.toggleAttribute('data-nv-empty', count.dataset.pending === 'false' && count.dataset.listingCount === '0' &&
          !byId('heldListingSearchV299') && !list.querySelector('.item, .jsm-list-empty-v1'));
      };
      var emptyWatch = new MutationObserver(markEmpty);
      emptyWatch.observe(count, {attributes: true, attributeFilter: ['data-pending', 'data-listing-count']});
      emptyWatch.observe(list, {childList: true}); emptyWatch.observe(list.parentNode, {childList: true}); markEmpty();
    }

    byId('keyword').placeholder = '둔산동 1층 월세 200 이하처럼 한 줄로 찾기';

    // Nearby facilities share one menu; their buttons and handlers are unchanged.
    var layers = document.querySelector('.map-quick-layer-tools');
    if (layers) {
      around = document.createElement('div'); around.className = 'map-quick-tool-wrap nv-around';
      around.innerHTML = '<button type="button" class="map-quick-tool-btn nv-around-btn" data-nv="around" aria-expanded="false"><span>주변정보</span></button>';
      layers.before(around);
      var views = byId('saleMapViewsBtnV45');
      if (views) around.before(views);
      around.append(layers);
    }
    // The existing buttons stay the only record of whether a filter is on.
    [['todayNewBtn', 'today', '오늘 신규'], ['gongsilOnlyBtn', 'check', '확인할 매물']].forEach(function(pair) {
      var source = byId(pair[0]), target = work.querySelector('[data-nv="' + pair[1] + '"]');
      if (!source) { target.hidden = true; return; }
      function sync() { target.setAttribute('aria-pressed', String(source.getAttribute('aria-checked') === 'true')); }
      new MutationObserver(sync).observe(source, {attributes: true, attributeFilter: ['aria-checked']}); sync();
    });
  }

  function floorOf(row) {
    if (row.sourceFloorVerifiedV1 && row.floor == null) return null;
    var value = typeof global.getItemFloorNumber === 'function' ? global.getItemFloorNumber(row) : Number(row.floor);
    return Number.isFinite(value) && value !== 0 ? value : null;
  }
  // Attributes only, painted by CSS: rows are measured for the virtual list
  // and copied into the instant preview, so no elements are added to them.
  function markFloor(card, row) {
    var details = row.saleDetails || {}, building = row.saleCategory && row.saleCategory !== 'land';
    var total = Number(details.aboveGroundFloors || details.totalFloors || row.totalFloors) || 0;
    if (row.tradeType === 'sale' && !building) return;
    var floor = building ? null : floorOf(row);
    if (floor == null && !total) return;
    card.dataset.nvFloor = floor == null ? total + 'F' : floor < 0 ? 'B' + Math.ceil(-floor) : Math.floor(floor) + 'F';
    if (total) {
      var bars = Math.min(7, total), lit = floor == null ? 0 : floor < 0 ? 1 : Math.min(bars, total > 7 && floor > 6 ? 7 : floor);
      card.style.setProperty('--nv-bars', bars); card.style.setProperty('--nv-lit', lit);
      card.dataset.nvTotal = floor == null ? 'building' : 'known';
    }
  }

  // One listing at a close zoom shows its price instead of the number 1.
  function banner(cluster) {
    var rows = cluster && cluster.items || [];
    if (rows.length !== 1 || !global.map || global.map.getLevel() > 4) return '';
    var row = rows[0], trade = global.JSListingTradeV1, price, note;
    function shown(field) { return typeof global.listDisplayValueV650 === 'function' ? global.listDisplayValueV650(row, field) : row[field]; }
    if (row.tradeType === 'sale') {
      if (!global.JSSaleWorkbenchV1 || !trade) return '';
      price = global.JSSaleWorkbenchV1.price(trade.displayPrice(row));
      note = row.saleDetails && Number(row.saleDetails.landAreaM2) ? '대지 ' + Math.round(row.saleDetails.landAreaM2 / 3.305785) + '평' : '';
    } else {
      var floor = floorOf(row);
      price = shown('deposit') + '/' + shown('rent');
      note = [floor == null ? '' : floor < 0 ? '지하' : Math.floor(floor) + '층', Number(row.area) ? shown('area') + '평' : ''].filter(Boolean).join(' ');
    }
    function safe(value) { return String(value).replace(/[&<>"]/g, function(char) { return '&#' + char.charCodeAt(0) + ';'; }); }
    return '<b>' + safe(price) + '</b>' + (note ? '<small>' + safe(note) + '</small>' : '');
  }

  function positionDetail(drawer) {
    var list = byId('sidebar').getBoundingClientRect(), top = byId('nvWork').getBoundingClientRect().bottom;
    var viewport = root.clientWidth || global.innerWidth, room = viewport - Math.max(0, list.right);
    // A window as narrow as a phone gives the whole width to the detail.
    var width = root.classList.contains('js-mobile-app-v1') ? viewport : Math.min(drawer.hasAttribute('data-sale-presentation-v2') ? 560 : 448, room > 360 ? room : viewport - 84);
    drawer.style.right = '0px'; drawer.style.top = Math.round(top) + 'px'; drawer.style.bottom = '0px';
    drawer.style.setProperty('--wide-detail-max-height-v26', Math.max(120, global.innerHeight - top) + 'px');
    drawer.style.setProperty('--wide-detail-width-v26', Math.floor(width) + 'px');
    drawer.dataset.wideLayoutV26 = 'stack';
    return true;
  }

  global.JSNewVersionV1 = {markFloor: markFloor, banner: banner, positionDetail: positionDetail, isPhone: phone};
  build();
  // The server already refuses other accounts. On phones the account profile
  // loads late, so confirm once here in case that check had timed out.
  global.fetch('/api/session', {credentials: 'same-origin', cache: 'no-store'})
    .then(function(response) { return response.ok ? response.json() : null; })
    .then(function(user) { if (user && user.role && user.role !== 'owner') global.location.replace('/'); })
    .catch(function() {});
})(window);
