/* Navigation frame of /new. Every button calls the function the existing
 * screen already uses; no listing is read, filtered or saved here. */
(function(global) {
  'use strict';
  var root = document.documentElement;
  if (root.dataset.ui !== 'new' || global.JSNewVersionV1) return;

  var icons = {
    favorite: '<path d="M6 4h12v16l-6-4.5L6 20z"/>',
    lease: '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M16 7.5l3 3"/>',
    estate: '<circle cx="8" cy="7.5" r="3"/><circle cx="17" cy="9.5" r="2.3"/><path d="M2.5 19.5c0-4 2.2-6.500 5.500-6.500s5.500 2.500 5.500 6.500M15.500 14.600c3.300-.8 6 1.200 6 4.900"/>',
    capacity: '<path d="M5 3h14v18H5zM8.5 7h7M8.5 12h.5M12 12h.5M15.5 12h.5M8.5 16.5h.5M12 16.5h.5M15.5 16.5h.5"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    operations: '<path d="M4 20h16M7 20v-8M12 20V5M17 20v-5"/>',
    parcel: '<path d="M4 6.5 20 4v13.5L4 20zM4 13.5 20 11M11.5 5.5v13.5"/>',
    basic: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
    logout: '<path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10M15 8l4 4-4 4M8 12h11"/>',
    measure: '<path d="m5 17 12-12 3 3L8 20l-3-3Z"/><path d="m10 12 2 2M13 9l2 2M7 15l2 2"/>',
    mapType: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16M15 5v16"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
    around: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><path d="M9.5 10h5M12 7.5v5"/>'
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
    favorite: function() { call('openUnifiedFavoritesV7'); },
    capacity: function() { byId('buildCapacityBtn').click(); },
    estate: function() { global.JSEstateCalculatorV1.open(); },
    lease: function() { global.JSLeaseCalculatorV1.open(); },
    add: function() { call('openQuickAddModal'); },
    operations: function() { call('openOperationsCenter', 'dashboard'); },
    parcel: function() { document.querySelector('.top-parcel-lookup-v1').click(); },
    basic: function() { byId('versionSwitchV1').click(); },
    logout: function() { byId('topLogoutBtnV1').click(); },
    zoomIn: function() { if (global.map) global.map.setLevel(global.map.getLevel() - 1, {animate: true}); },
    zoomOut: function() { if (global.map) global.map.setLevel(global.map.getLevel() + 1, {animate: true}); },
    // Rarely used, so they open from "보기"; the first click must not close them again.
    measure: function(event) { event.stopPropagation(); byId('mapMeasureBtnV243').click(); },
    mapType: function(event) { event.stopPropagation(); byId('saleMapViewsBtnV45').click(); },
    locate: function() { byId('mapCurrentLocationBtnV96').click(); },
    around: function() {
      var open = !around.hasAttribute('data-open');
      call('closeMapQuickPopoversV657');
      setAround(open);
    }
  };
  document.addEventListener('click', function(event) {
    // The buttons of the map tools keep their click to themselves, so the window
    // of the map types would stay open under the next one.
    var types = byId('saleMapViewsV3');
    if (types && !types.hidden && !phone() && !event.target.closest('#saleMapViewsV3, #saleMapViewsBtnV45')) byId('saleMapViewsBtnV45').click();
    var button = event.target.closest('[data-nv]');
    if (button) actions[button.dataset.nv](event);
    if (!event.target.closest('.nv-around')) setAround(false);
  }, true); // Before the listeners that close menus on an outside click.
  // Escape closes the contact window alone, not the detail behind it. On
  // phones the app already closes it with the back button.
  document.addEventListener('keydown', function(event) {
    if (event.key !== 'Escape' || event.isComposing || !document.querySelector('#listContactModalV654.open') || document.querySelector('dialog[open]')) return;
    event.preventDefault(); event.stopImmediatePropagation(); call('closeListContactPopupV654');
  }, true);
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
    rail.innerHTML = item('favorite', '찜') + item('estate', '상속세') + item('capacity', '신축규모') + item('lease', '임대계산') + item('parcel', '토지조회') + '<i></i>' +
      item('add', '등록') + item('operations', '운영센터') + item('basic', '기본버전') + item('logout', '로그아웃');
    var work = document.createElement('div');
    work.id = 'nvWork';
    var zoom = document.createElement('div');
    zoom.id = 'nvZoom'; zoom.setAttribute('role', 'group'); zoom.setAttribute('aria-label', '현위치, 지도 확대와 축소');
    zoom.innerHTML = '<button type="button" data-nv="locate" aria-label="현위치로 이동" title="현위치로 이동"><svg viewBox="0 0 24 24" aria-hidden="true">' + icons.locate + '</svg></button><button type="button" data-nv="zoomIn" aria-label="지도 확대">+</button><button type="button" data-nv="zoomOut" aria-label="지도 축소">−</button>';
    wrap.prepend(rail, work); byId('map').after(zoom);

    // Favourites opens from the rail, so its map button steps aside.
    var hearts = byId('mapQuickListBtn'); if (hearts) hearts.parentNode.classList.add('nv-in-rail');

    var view = byId('mapQuickPopoverView');
    if (view) view.insertAdjacentHTML('beforeend', item('measure', '측정') + item('mapType', '지도 종류'));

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

    // Site memos are written with a right click, so saved pins are always shown.
    // Pressing one listing marks its place but keeps the whole list: then the
    // title must not call all of them chosen.
    var title = byId('mapListTitleV1');
    if (title && count) {
      var nameList = function() {
        var said = /^선택한 매물 ([\d,]+개)$/.exec(title.textContent);
        if (said && count.dataset.pending === 'false' && Number(said[1].replace(/\D/g, '')) > 1 && Number(said[1].replace(/\D/g, '')) === Number(count.dataset.listingCount)) title.textContent = '현재 지도 매물 ' + said[1];
        tellHeld(count, title);
      };
      var titleWatch = new MutationObserver(nameList);
      titleWatch.observe(title, {childList: true}); titleWatch.observe(count, {attributes: true, attributeFilter: ['data-pending', 'data-listing-count']}); nameList();
    }
    new MutationObserver(function() { global.requestAnimationFrame(arrangeRegions); }).observe(root, {attributes: true, attributeFilter: ['data-jsm-mobile-view', 'data-nv-tools', 'data-nv-half']});

    var pins = byId('mapSiteNotesV313');
    if (pins) new MutationObserver(function() {
      var account = String(global.JSAuthenticatedAccountEmail || '').trim().toLowerCase(), saved = null;
      if (phone() || !account || pins.getAttribute('aria-pressed') === 'true') return;
      try { saved = JSON.parse(global.localStorage.getItem('js-map-site-memos-v313:' + account) || '{}'); } catch (_) { return; }
      if (!saved || !Object.keys(saved).length) return;
      pins.click();
      byId('mapSiteStatusV313').hidden = true;
    }).observe(pins, {childList: true});

    byId('keyword').placeholder = '둔산동 1층 월세 200 이하처럼 한 줄로 찾기';

    // Nearby facilities share one menu; their buttons and handlers are unchanged.
    var layers = document.querySelector('.map-quick-layer-tools');
    if (layers) {
      around = document.createElement('div'); around.className = 'map-quick-tool-wrap nv-around';
      around.innerHTML = '<button type="button" class="map-quick-tool-btn nv-around-btn" data-nv="around" aria-expanded="false"><svg class="map-quick-icon-v638" viewBox="0 0 24 24" aria-hidden="true">' + icons.around + '</svg><span>주변정보</span></button>';
      layers.before(around);
      var views = byId('saleMapViewsBtnV45');
      if (views) around.before(views);
      around.append(layers);
    }
    var filters = byId('leaseMapFiltersV308');
    if (filters) {
      new MutationObserver(placeFilter).observe(filters, {subtree: true, attributes: true, attributeFilter: ['aria-expanded']});
      global.addEventListener('resize', placeFilter);
    }
  }

  // Site memos belong to one spot, so they show at the 20m and 30m scales only
  // (levels 1 and 2 of the map).
  function watchScale() {
    // Until the map exists, this name is its empty element.
    if (!global.map || typeof global.map.getLevel !== 'function') { global.setTimeout(watchScale, 100); return; }
    var mark = function() { root.toggleAttribute('data-nv-near', global.map.getLevel() <= 2); };
    global.kakao.maps.event.addListener(global.map, 'zoom_changed', mark); mark();
  }

  // Markers let the map show through. One that lies on another marker does not,
  // so that two prices never mix.
  function coverUnder(markers) {
    var seen = markers.map(function(host) { return host.querySelector('.circle-marker:not(.admin-region-cluster-v655)'); }).filter(Boolean)
      .map(function(node) { return {node: node, box: node.getBoundingClientRect(), over: false}; }).filter(function(one) { return one.box.width; })
      .sort(function(one, two) { return one.box.left - two.box.left; });
    seen.forEach(function(one, at) {
      for (var next = at + 1; next < seen.length && seen[next].box.left < one.box.right; next++) {
        var two = seen[next]; if (one.box.top >= two.box.bottom || one.box.bottom <= two.box.top) continue;
        (one.node.compareDocumentPosition(two.node) & Node.DOCUMENT_POSITION_FOLLOWING ? two : one).over = true;
      }
    });
    seen.forEach(function(one) { one.node.toggleAttribute('data-nv-over', one.over); });
  }

  // After a move the clusters are drawn at once. The list follows as soon as the
  // new pictures of the map are on the screen, or a moment later if they are late.
  var waitingList = null;
  function afterTiles(job) {
    var events = global.kakao.maps.event, map = global.map, timer = 0, done = false;
    if (waitingList) waitingList();
    function stop() { done = true; global.clearTimeout(timer); events.removeListener(map, 'tilesloaded', loaded); waitingList = null; }
    function run() { if (!done) { stop(); job(); } }
    function loaded() { global.requestAnimationFrame(function() { global.setTimeout(run, 0); }); }
    waitingList = stop;
    events.addListener(map, 'tilesloaded', loaded); timer = global.setTimeout(run, 120);
  }

  // The lists with finished contracts are several megabytes. Opening "보기" asks for
  // them at once; otherwise they wait until the page has been left alone, so that
  // they do not take the line from the map and the photos of a page just opened.
  var touched = 0;
  ['pointerdown', 'pointerup', 'wheel', 'keydown'].forEach(function(name) { global.addEventListener(name, function() { touched = Date.now(); }, {capture: true, passive: true}); });
  function whenQuiet(job, after) {
    var from = Date.now();
    (function look() {
      var left = Math.max(from + (after || 15000), touched + 4000) - Date.now();
      if (document.visibilityState === 'hidden') left = Math.max(left, 2000);
      if (left > 0) global.setTimeout(look, left); else job();
    })();
  }

  // Held listings are counted in the list, but the map leaves them out until the
  // closest scale. Saying how many explains why its numbers add up to less.
  function tellHeld(badge, title) {
    function held(rows) { return rows.filter(function(row) { return row && row.state === '보류'; }).length; }
    function mark(node, count) { if (count) node.dataset.nvHeld = '보류 ' + count.toLocaleString('ko-KR') + '개 포함'; else node.removeAttribute('data-nv-held'); }
    var rows = global.jsLastRenderedItemsV639 || [], listed = global.visibleListItems || [];
    var total = badge.dataset.pending === 'false' && Number(badge.dataset.listingCount) === rows.length ? held(rows) : 0, small = byId('jsPhoneMapListV2');
    mark(badge, total); if (small) mark(small, total);
    mark(title, title.textContent === '현재 지도 매물 ' + listed.length.toLocaleString('ko-KR') + '개' ? held(listed) : 0);
  }

  // A region label must not lie under a button of the map or on another label.
  // Each moves aside by the shortest way; one with no free place stays.
  function arrangeRegions(drawn) {
    var all = Array.isArray(drawn) ? drawn : Array.isArray(global.overlays) ? global.overlays : [];
    var markers = all.map(function(one) { return one.__clusterMarkerV321; }).filter(Boolean); coverUnder(markers);
    markers.forEach(function(node) { if (node.style.translate) node.style.translate = ''; });
    markers = markers.filter(function(node) { return node.querySelector('.admin-region-cluster-v655'); });
    var frame = byId('map') && byId('map').getBoundingClientRect(); if (!markers.length || !frame || !frame.width) return;
    function area(node) { var box = node.getBoundingClientRect(); return {left: box.left, top: box.top, right: box.right, bottom: box.bottom}; }
    function hits(one, two) { return one.left < two.right + 2 && one.right > two.left - 2 && one.top < two.bottom + 2 && one.bottom > two.top - 2; }
    function moved(box, by) { return {left: box.left + by[0], right: box.right + by[0], top: box.top + by[1], bottom: box.bottom + by[1]}; }
    var taken = Array.prototype.filter.call(document.querySelectorAll('#mapQuickTools button, #jsPhoneMapListV2, #nvZoom, #mapListingCountV825, .lease-filter-tools-v308 > button'), function(node) {
      if (!node.offsetWidth) return false;
      var style = global.getComputedStyle(node); return style.visibility !== 'hidden' && style.opacity !== '0';
    }).map(area);
    markers.map(function(node) { return {node: node, box: area(node)}; }).filter(function(one) { return one.box.right > frame.left && one.box.left < frame.right && one.box.bottom > frame.top && one.box.top < frame.bottom; })
      .sort(function(one, two) { return one.box.top - two.box.top || one.box.left - two.box.left; }).forEach(function(one) {
        var box = one.box, met = taken.filter(function(other) { return hits(box, other); });
        if (met.length) {
          var ways = [];
          met.forEach(function(other) { ways.push([other.left - 4 - box.right, 0], [other.right + 4 - box.left, 0], [0, other.top - 4 - box.bottom], [0, other.bottom + 4 - box.top]); });
          var way = ways.filter(function(by) {
            var next = moved(box, by);
            return Math.abs(by[0] + by[1]) <= 140 && next.left >= frame.left && next.right <= frame.right && next.top >= frame.top && next.bottom <= frame.bottom && !taken.some(function(other) { return hits(next, other); });
          }).sort(function(a, b) { return Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]); })[0];
          if (way) { one.node.style.translate = Math.round(way[0]) + 'px ' + Math.round(way[1]) + 'px'; box = moved(box, way); }
        }
        taken.push(box);
      });
  }

  // The window of a condition opens under its own button, inside the screen.
  function placeFilter() {
    var filters = byId('leaseMapFiltersV308'), panel = byId('leaseMapFilterPanelV308');
    var button = filters.querySelector('[data-lease-open][aria-expanded="true"]');
    if (!button || !panel || panel.hidden || phone()) return;
    var start = filters.getBoundingClientRect().left, rail = byId('nvRail').getBoundingClientRect().right;
    var left = Math.min(button.getBoundingClientRect().left, root.clientWidth - panel.offsetWidth - 12);
    filters.style.setProperty('--nv-filter-left', Math.round(Math.max(rail + 12, left) - start) + 'px');
  }

  // Lines of a memo that this account wrote, from the history of saved edits.
  var memoReads = new Map();
  function memoLine(text) { return String(text).replace(/\s+/g, ' ').trim(); }
  function markMemo(card, row) {
    if (!card.querySelector('.memo-inline-status.saving')) readMemo(card.querySelector('.item-memo-panel:not(.editing) .item-memo-content'), row, true);
  }
  // A line that I wrote stays in sight, even one that reads like advertising.
  function keepMine(content, edits) {
    var shown = content.querySelector('.source-description-clean-v140'), whole = content.querySelector('.source-description-original-v140 > div');
    if (!shown || !whole) return;
    var seen = memoLine(shown.textContent), mine = new Set();
    edits.map(typedLines).forEach(function(edit) { edit.lines.forEach(function(line) { mine.add(memoLine(line)); }); });
    whole.textContent.split('\n').forEach(function(line) { var key = memoLine(line); if (key && mine.has(key) && !seen.includes(key)) shown.append('\n' + line.trim()); });
  }
  function detailMemo(body, item) {
    if (!item || !item.propertyId) return;
    readMemo(body.querySelector('.unified-detail-memo-v8'), item);
    if (global.JSTidyV1) global.JSTidyV1.table(body.querySelector('.unified-detail-memo-v8'));
    ownMemo(body, item);
    var register = document.querySelector('#unifiedDetailDrawerV8 [data-wide-action-v26="register"]');
    if (register) register.title = '건축물대장 보기';
  }
  // The detail shows the text of the chosen advertisement, but what I wrote is
  // kept with the listing: it is shown whichever advertisement is open.
  var ownShown = null;
  function ownMemo(body, item) {
    var drawer = byId('unifiedDetailDrawerV8'), opened = drawer && drawer.__detailPresentationV2, id = String(opened && opened.propertyId || item.propertyId), old = body.querySelector('.nv-own-memo');
    ownShown = {body: body, item: item};
    if (old) old.remove();
    if (typeof global.getMemoItemV655 !== 'function' || !global.JSDataAccessV6) return;
    var row = (global.currentItems || []).find(function(one) { return String(one.propertyId) === id; }), members = row && row.wholeBuildingMembersV55 || [];
    var summary = body.querySelector('.unified-detail-summary-v8'), description = body.querySelector('.wide-detail-description-v35'), content = body.querySelector('.unified-detail-memo-v8');
    if (!summary) return;
    var box = document.createElement('section'), seen = new Set(), text = content ? content.cloneNode(true) : null;
    // Lines that the text below has as well got their red box there.
    if (text) { text.querySelectorAll('details').forEach(function(one) { one.remove(); }); text.textContent.split('\n').forEach(function(line) { seen.add(memoLine(line)); }); }
    box.className = 'nv-own-memo'; box.hidden = true; 
    // It stands there without its title until there is a memo to show.
    if (description) description.before(box); else summary.append(box);
    Array.from(new Set([id, String(item.propertyId)].concat(members.map(String)))).forEach(function(owner) {
      var part = document.createElement('div'); box.append(part); fill(owner, part, 0);
    });
    function fill(owner, part, tried) {
      var master = global.getMemoItemV655('property:' + owner), memo = String(master && master.memo || '');
      // The memo of a listing arrives with its detail, sometimes after the first drawing.
      if ((!master || master.memo == null) && tried < 20) global.setTimeout(function() { if (box.isConnected) fill(owner, part, tried + 1); }, 250);
      if (!memo.trim()) return;
      memoEdits(owner, memo, function(edits) {
        if (!box.isConnected) return;
        var mine = new Set(); edits.map(typedLines).forEach(function(edit) { edit.lines.forEach(function(line) { mine.add(memoLine(line)); }); });
        var lines = memo.split(/\r?\n/).filter(function(line) { var key = memoLine(line); if (!key || !mine.has(key) || seen.has(key)) return false; seen.add(key); return true; });
        if (!lines.length) return;
        part.textContent = lines.join('\n'); drawMemo(part, edits);
        if (box.hidden) { box.insertAdjacentHTML('afterbegin', '<h3>내가 쓴 메모</h3>'); box.hidden = false; }
      }, function() {});
    }
  }
  function readMemo(content, row, inList) {
    if (!content || content.dataset.nvMemo || !row.propertyId || !global.JSDataAccessV6) return;
    content.dataset.nvMemo = 'read';
    memoEdits(row.propertyId, content.textContent, function(edits) { if (!content.isConnected) return; if (inList) keepMine(content, edits); drawMemo(content, edits); }, function() { delete content.dataset.nvMemo; });
  }
  function memoEdits(propertyId, text, done, failed) {
    var key = global.JSAuthenticatedAccountEmail + '\n' + propertyId + '\n' + text, known = memoReads.get(key);
    if (Array.isArray(known)) { done(known); return; }
    if (!known) {
      known = global.JSDataAccessV6.read('listingHistory', {propertyId: propertyId, memoOnly: 1}).then(function(result) {
        if (memoReads.size > 200) memoReads.clear();
        memoReads.set(key, result.edits || []); return result.edits || [];
      });
      memoReads.set(key, known);
      known.catch(function() { memoReads.delete(key); });
    }
    known.then(done).catch(failed);
  }
  // The app redraws an open memo through one function, defined after this file.
  function watchMemo() {
    var refresh = global.refreshMemoCardV655;
    if (typeof refresh !== 'function' || refresh.nvWatched) return;
    global.refreshMemoCardV655 = function(key, focus, preferred) {
      var result = refresh.apply(this, arguments), card = global.getMemoCardV655(key, preferred), row = card && global.getMemoItemV655(key);
      if (row) markMemo(card, row);
      // A memo saved in the list while its detail is open.
      if (row && ownShown && ownShown.body.isConnected && !card.querySelector('.memo-inline-status.saving') && byId('unifiedDetailDrawerV8').getAttribute('aria-hidden') === 'false') ownMemo(ownShown.body, ownShown.item);
      return result;
    };
    global.refreshMemoCardV655.nvWatched = true;
  }
  // "추가하기" saves "[26.11.23] " in front of the text and "수정" saves no date.
  // The label says it once, so the saved one is not painted a second time.
  function memoDay(box, edit) {
    var day = new Date(new Date(edit.at).getTime() + 324e5).toISOString().slice(0, 10).replace(/-/g, '.');
    var node = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, function(one) { return one.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP; }).nextNode();
    var stamp = node && /^\s*\[(\d\d\.\d\d\.\d\d)\][ \t]*/.exec(node.data), written = stamp && '20' + stamp[1];
    if (!stamp || edit.added && written !== day) return day + (edit.added ? ' 추가' : ' 수정');
    var saved = document.createElement('span'); saved.className = 'nv-memo-stamp';
    node.splitText(stamp[0].length); node.replaceWith(saved); saved.append(node);
    return written + ' 추가' + (written === day ? '' : ' · ' + day + ' 수정');
  }
  // What the editor showed when it opened was not typed by anyone.
  function typedLines(edit) {
    var api = global.JSUnifiedListingsV8;
    if (!edit.before || !api || !api.editableMemoText) return edit;
    var opened = String(api.editableMemoText({memo: edit.before, source: '네이버'})).trim(), known = new Set(opened.split('\n').map(memoLine));
    return {at: edit.at, added: String(edit.after).startsWith(opened), lines: edit.lines.filter(function(line) { return !known.has(memoLine(line)); })};
  }
  function drawMemo(content, edits) {
    var mine = new Map(); edits = edits.map(typedLines);
    edits.forEach(function(edit) { edit.lines.forEach(function(line) { mine.set(memoLine(line), edit); }); });
    if (!mine.size) return;
    var tidy = global.JSTidyV1, divided = !!tidy && tidy.plain(content);
    var walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, function(node) { return node.parentElement.closest('details') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; });
    var nodes = [], text = '';
    while (walker.nextNode()) { nodes.push({node: walker.currentNode, start: text.length}); text += walker.currentNode.data; }
    var blocks = [], at = 0;
    text.split('\n').forEach(function(line) {
      var edit = mine.get(memoLine(line)), last = blocks[blocks.length - 1], end = Math.min(text.length, at + line.length + 1);
      if (edit && memoLine(line)) { if (last && last.end === at && last.edit === edit) last.end = end; else blocks.push({start: at, end: end, edit: edit}); }
      at = end;
    });
    function place(offset, isEnd) {
      for (var i = nodes.length - 1; i >= 0; i--) if (nodes[i].start < offset || (!isEnd && nodes[i].start === offset)) return [nodes[i].node, offset - nodes[i].start];
      return [nodes[0].node, 0];
    }
    // From the end, so that earlier positions stay valid.
    blocks.reverse().forEach(function(block) {
      var range = document.createRange(), from = place(block.start), to = place(block.end, true);
      range.setStart(from[0], from[1]); range.setEnd(to[0], to[1]);
      var box = document.createElement('span');
      box.className = 'nv-my-memo'; box.append(range.extractContents());
      box.dataset.when = memoDay(box, block.edit); range.insertNode(box);
    });
    if (divided) tidy.table(content);
    // Nothing but my own lines: then it is not the text of an advertisement.
    var part = content.closest('.wide-detail-description-v35'), title = part && part.querySelector('h3[data-word]'), other = title && content.cloneNode(true);
    if (other) { other.querySelectorAll('.nv-my-memo, details').forEach(function(one) { one.remove(); }); if (!other.textContent.trim()) delete title.dataset.word; }
  }

  // The tenant's number is deleted, or brought back, from its own field. The
  // form's existing buttons still do the work and serve any further numbers.
  function tenantField() {
    var input = byId('peTenantPhoneV630'), list = byId('propertyEditMemoContactsV224');
    if (!input || !list) return;
    var button = byId('nvTenantRemove');
    if (!button) {
      var field = document.createElement('span'); field.className = 'nv-tenant-input'; input.before(field);
      button = document.createElement('button'); button.id = 'nvTenantRemove'; button.type = 'button'; field.append(input, button);
      input.addEventListener('input', tenantField);
      button.addEventListener('click', function(event) {
        event.preventDefault();
        if (button.nvPress && button.nvPress.isConnected) { button.nvPress.click(); return; }
        if (input.value) { input.value = ''; input.dispatchEvent(new Event('input', {bubbles: true})); input.focus(); }
      });
    }
    var typed = input.value.trim(), phone = typed && global.normalizeListPhoneV650(typed), back = Array.from(list.querySelectorAll('[data-undo-tenant-v255]')).pop();
    button.nvPress = typed ? Array.from(list.querySelectorAll('[data-remove-tenant-v255]')).find(function(one) { return phone && one.dataset.removeTenantV255 === phone.key; }) : back;
    button.hidden = input.readOnly || !typed && !back;
    button.dataset.word = typed ? '삭제' : '삭제 취소'; button.setAttribute('aria-label', '세입자 번호 ' + button.dataset.word);
    list.querySelectorAll('.tenant-contact-actions-v255').forEach(function(row) {
      Array.from(row.children).forEach(function(one) { one.classList.toggle('nv-in-field', one === button.nvPress); });
      row.classList.toggle('nv-in-field', row.children.length === 1 && row.firstChild === button.nvPress);
    });
  }
  function watchTenant() {
    var sync = global.syncPropertyMemoContactsV224;
    if (typeof sync !== 'function' || sync.nvWatched) return;
    global.syncPropertyMemoContactsV224 = function() { var result = sync.apply(this, arguments); tenantField(); return result; };
    global.syncPropertyMemoContactsV224.nvWatched = true;
  }

  function floorOf(row) {
    if (row.sourceFloorVerifiedV1 && row.floor == null) return null;
    var value = typeof global.getItemFloorNumber === 'function' ? global.getItemFloorNumber(row) : Number(row.floor);
    return Number.isFinite(value) && value !== 0 ? value : null;
  }
  // A building for sale shows the unit on offer. Its height is no floor of
  // the listing, so it stays among the facts as "지상 14층".
  function markUnit(card) {
    var target = card.querySelector('.building-sale-target-v203');
    var unit = target && /^(?!건물 전체)(.{1,14}?)(?: · 호실 매매| · 직접 입력| 매매)$/.exec(target.textContent);
    var height = target && /^건물 전체 매매 · (지상 \d+층)$/.exec(target.textContent);
    if (height) target.dataset.nvHeight = height[1];
    if (unit && !/비공개/.test(unit[1])) card.dataset.nvFloor = unit[1]; else delete card.dataset.nvFloor;
    // Beside one unit, the floors of its building read like the floor on offer.
    var kind = card.querySelector('.sale-card-category-v5'), single = !!card.dataset.nvFloor || !!kind && /빌라|연립|아파트|오피스텔|점포|호실|사무실/.test(kind.textContent);
    card.querySelectorAll('.sale-spec-v357').forEach(function(one) { one.toggleAttribute('data-nv-total', single && /^(?:지상|지하|총) \d+층$/.test(one.textContent)); });
    var income = Array.prototype.map.call(card.querySelectorAll('.sale-income-v357 b'), function(one) { return one.textContent.trim(); }), rate = card.querySelector('.sale-headline-v356 > b');
    card.toggleAttribute('data-nv-noincome', !!rate && rate.textContent === '0.00%' && income.length === 2 && income.every(function(one) { return one === '0만원'; }));
    // A line that only says 0 and 0 says nothing; large amounts are read in 억.
    card.toggleAttribute('data-nv-zero', income.length === 2 && income.every(function(one) { return one === '0만원'; }));
    card.querySelectorAll('.sale-card-facts-v2 b').forEach(function(one) {
      var amount = /^([\d,]+)만원$/.exec(one.textContent.trim());
      if (amount && Number(amount[1].replace(/,/g, '')) >= 10000) one.dataset.nvWord = eok(amount[1]); else delete one.dataset.nvWord;
    });
  }
  // The unit can arrive a moment later, with the advertisements of a listing.
  function watchUnits() {
    var trade = global.JSListingTradeV1, supplement = trade && trade.supplementSaleCard;
    if (!supplement || supplement.nvWatched) return;
    trade.supplementSaleCard = function(card) { var result = supplement.apply(this, arguments); markUnit(card); return result; };
    trade.supplementSaleCard.nvWatched = true;
  }
  // Attributes only, painted by CSS: rows are measured for the virtual list
  // and copied into the instant preview, so no elements are added to them.
  function digits(price) { return price ? price.textContent.replace(/[^\d,]/g, '').length : 0; }
  function markFloor(card, row) {
    var lots = global.JSNewVersionLotsV1; if (lots) lots.mark(card, row);
    if (global.JSFavoriteHeartV1) global.JSFavoriteHeartV1.mark(card, row);
    watchMemo(); watchTenant(); markMemo(card, row);
    card.toggleAttribute('data-nv-several', !!card.querySelector('.unified-expand-btn-v8'));
    delete card.dataset.nvFloor; card.removeAttribute('data-nv-same'); card.removeAttribute('data-nv-nofloor'); card.removeAttribute('data-nv-unit'); card.removeAttribute('data-nv-long');
    if (row.tradeType === 'sale') {
      watchUnits(); markUnit(card); markLand(card);
      var whole = card.querySelector('.building-sale-target-v203'), high = lots && whole && whole.textContent === '건물 전체 매매' ? lots.floors(row) : 0;
      if (high) whole.dataset.nvHeight = '지상 ' + high + '층';
      return;
    }
    // Only the floor on offer: the height of the building is in its detail.
    var floor = floorOf(row), room = card.querySelector('.item-room-badge');
    if (floor == null) {
      // The same place says that all of it is let, which room it is, or that nobody knows.
      var told = room ? room.textContent.replace(/\s/g, '').replace(/[/／]\d+층?$/, '') : null; if (told == null) return;
      var unknown = /^(?:|-|호실-|(?:해당)?층수?미확인|미확인)$/.test(told), entire = /^(?:건물)?(?:전체|통|전층)(?:층|건물|임대)?$/.test(told);
      if (!unknown && !entire && told.length > 7) return;
      card.dataset.nvFloor = unknown ? '층 미확인' : entire ? '전체' : told; card.toggleAttribute('data-nv-nofloor', unknown); card.toggleAttribute('data-nv-same', true);
      // The widest sign beside the longest rent: the rent is drawn smaller where the row is narrow.
      card.toggleAttribute('data-nv-long', unknown && digits(card.querySelector('.price-main')) >= 10);
      return;
    }
    var name = floor < 0 ? 'B' + Math.ceil(-floor) : String(Math.floor(floor));
    card.dataset.nvFloor = floor < 0 ? '지하' + name.slice(1) + '층' : name + '층';
    // A room that only repeats that floor is not written a second time; one with
    // its number stands on the sign with the floor, as it does for a sale.
    var said = room && /^(?:(지하)?(\d+)층)?([A-Z]?\d{1,4}(?:-\d{1,2})?호)?$/i.exec(room.textContent.replace(/\s/g, '')), agrees = !!said && (said[2] ? (said[1] ? 'B' : '') + said[2] === name : !!said[3]);
    var price = said && said[3] && card.querySelector('.price-main'), sign = agrees && said[3] ? card.dataset.nvFloor + ' ' + said[3] : '';
    // Beside a price of many digits there is no place for a long sign on a phone,
    // least of all on an unfolded one, where two cards stand side by side.
    var narrow = document.documentElement.classList.contains('js-phone-app-v2') && global.innerWidth > 480;
    var fits = !!sign && sign.length + digits(price) <= (narrow ? 16 : 19);
    if (fits) card.dataset.nvFloor = sign; card.toggleAttribute('data-nv-unit', fits);
    card.toggleAttribute('data-nv-same', agrees && (!said[3] || fits));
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

  // The card of a sale shows what was edited while its detail kept the figures
  // of the advertisement. The detail gets a copy with the edited ones on top;
  // the advertisement itself, listed below it, stays as it was collected.
  function managed(ad) {
    var trade = global.JSListingTradeV1;
    if (!ad || !ad.propertyId || !trade.isSale(ad)) return ad;
    var row = (global.allItems || []).find(function(one) { return one.propertyId === ad.propertyId; }), details = row && row.saleDetails || {}, fields = details.manualSaleFieldsV1 || [];
    var price = row && String(ad.manualDisplayFields || '').split(',').concat(row.manualFinancialFieldsV106 || []).indexOf('sale_price') >= 0 && Number(row.salePrice) > 0;
    if (!fields.length && !price) return ad;
    var copy = Object.assign({}, ad);
    if (price) copy.salePrice = row.salePrice;
    if (fields.length) ['saleDetails', 'saleSummary'].forEach(function(name) {
      if (!ad[name]) return;
      var values = copy[name] = Object.assign({}, ad[name], {manualSaleFieldsV1: fields.slice()});
      fields.forEach(function(field) { if (Object.hasOwn(details, field)) values[field] = details[field]; });
      if (fields.indexOf('monthlyIncome') >= 0) delete values.monthlyIncomeConflict;
    });
    return copy;
  }
  // The top of a building already shows these, so the list of the advertised
  // facts keeps only what is said nowhere else. Warnings always stay.
  var SHOWN_ABOVE = ['대지면적', '연면적', '건축면적', '전용면적', '기존 보증금 합계', '기존 월 임대수입', '실투자금', '단순 연 수익률'];
  function off(node) { if (node) node.style.setProperty('display', 'none', 'important'); }
  function briefFacts(body) {
    var more = body && body.querySelector('.building-more-v183');
    if (!more) return;
    more.querySelectorAll('.sale-tools-v1 button').forEach(function(button) { if (button.textContent === '선택 매물 비교') off(button); });
    var facts = more.querySelector('.listing-sale-details-v1');
    if (!facts) return;
    var left = 0, rows = Array.prototype.map.call(facts.querySelectorAll('.sale-fact-group-v2 > dd > dl > div'), function(row) { return [row, row.querySelector('dt').textContent.trim(), row.querySelector('dd').textContent.trim()]; });
    function said(label) { var found = rows.filter(function(row) { return row[1] === label; })[0]; return found ? found[2] : null; }
    rows.forEach(function(row) {
      var same = SHOWN_ABOVE.indexOf(row[1]) >= 0 || row[1] === '광고 융자금' && row[2] === '0만원' ||
        row[1] === '광고 기재 연 수익률' && said('단순 연 수익률') || row[1].indexOf('광고 월수익') === 0 && row[2] === said('기존 월 임대수입');
      if (same) off(row[0]); else left += 1;
    });
    facts.querySelectorAll('.sale-fact-group-v2').forEach(function(group) {
      if (!Array.prototype.some.call(group.querySelectorAll('dl > div'), function(row) { return row.style.display !== 'none'; })) off(group);
    });
    if (!left) off(facts);
  }
  // Attachments join the buttons that are always in reach.
  function attachmentsToActions(body) {
    var drawer = body && body.closest('#unifiedDetailDrawerV8'), place = body && body.querySelector('.detail-attachments-v181');
    var button = place && place.querySelector('.attachment-entry-v181'), actions = drawer && drawer.querySelector('.unified-detail-utility-actions-v8');
    if (!button || !actions) return;
    actions.append(button); place.remove();
  }
  // The description is read first; looking a building up elsewhere and the
  // purchase review come after it.
  function toolsBelowDescription(body) {
    var description = body && body.querySelector('.wide-detail-description-v35');
    if (!description) return;
    ['.building-calculator-entry-v199', '.building-parcel-links-v183'].forEach(function(name) {
      var tool = body.querySelector('.wide-detail-primary-v26 > ' + name);
      if (tool) description.after(tool);
    });
  }
  // Advertisements of land carry the land use as their name: said once is enough.
  function markLand(card) {
    var name = card.querySelector('.item-building-name'), use = card.querySelector('.land-use-badge-v1');
    if (name && use) name.hidden = use.textContent.replace('지목:', '').trim() === name.textContent.trim();
  }
  function part(tag, name, html) { var node = document.createElement(tag); node.className = name; node.innerHTML = html || ''; return node; }
  function plainText(value) { return String(value).replace(/[&<>"']/g, function(char) { return '&#' + char.charCodeAt(0) + ';'; }); }
  // "A, B와 C가": the names with the endings that their last letters ask for.
  function untold(names) {
    function closed(name) { return (name.charCodeAt(name.length - 1) - 44032) % 28 > 0; }
    var last = names[names.length - 1], first = names.slice(0, -1);
    return (first.length ? first.join(', ') + (closed(first[first.length - 1]) ? '과 ' : '와 ') : '') + last + (closed(last) ? '이' : '가');
  }
  function rounded(value) { return Number(value).toLocaleString('ko-KR', {maximumFractionDigits: 1}); }
  // The detail of land in the order of a building's: photo, price, facts,
  // description, tools, official records. The original parts keep working.
  function landDetail(body, item) {
    var drawer = body && body.closest('#unifiedDetailDrawerV8'), trade = global.JSListingTradeV1;
    if (!drawer) return;
    var land = !!item && trade.isSale(item) && trade.normalizedSaleCategory(item) === 'land';
    drawer.toggleAttribute('data-nv-land', land);
    if (global.JSCapacityBesideV1) global.JSCapacityBesideV1.show(drawer, land ? item : null);
    var primary = body.querySelector('.wide-detail-primary-v26'), summary = body.querySelector('.unified-detail-summary-v8');
    if (!land || !primary || !summary) return;
    var facts = trade.saleSummary(item), area = Number(facts.landAreaM2) || 0, price = Number(trade.displayPrice(item)) || 0, address = String(item.address || '');
    function known(name) { var value = String(facts[name] == null ? '' : facts[name]).trim(); return /^(?:-|—|미확인|확인\s*필요)$/.test(value) ? '' : value; }
    var title = byId('unifiedDetailTitleV8'), under = drawer.querySelector('.wide-detail-address-v35'), name = title.textContent.trim();
    if (address && (!name || name === known('landUse') || name === address)) { title.textContent = title.title = address; if (under) under.remove(); }
    else if (under) under.textContent = under.title = address;

    var amount = primary.querySelector('.sale-overview-price-v2');
    if (amount && area > 0 && price > 0) amount.append(part('span', 'nv-land-unit', '평당 <b>' + rounded(price / (area / 3.305785)) + '만원</b>'));
    var rows = [['토지면적', area > 0 ? global.JSSaleDossierV9.areaHtml(area) : ''], ['용도지역', plainText([known('zoning'), known('secondaryZoning')].filter(Boolean).join(', '))], ['지목', plainText(known('landUse'))],
      ['도로접면', plainText(known('roadAccess'))], ['토지 형상', plainText(known('parcelShape'))], ['현재 이용', plainText(known('currentUse'))], ['추천 용도', plainText(known('recommendedUse'))]];
    var missing = rows.slice(0, 5).filter(function(row) { return !row[1]; }).map(function(row) { return row[0]; });
    var section = part('section', 'nv-land-facts', '<header><h3>토지 정보</h3></header><dl>' + rows.filter(function(row) { return row[1]; }).map(function(row) { return '<div><dt>' + row[0] + '</dt><dd>' + row[1] + '</dd></div>'; }).join('') + '</dl>' +
      (missing.length ? '<p class="nv-land-missing">' + (missing.indexOf('도로접면') >= 0 ? '<b>도로에 닿은 땅인지 꼭 확인하세요.</b> ' : '') + '광고에 ' + untold(missing.map(function(name) { return {'도로접면': '도로', '토지 형상': '땅 모양'}[name] || name; })) + ' 적혀 있지 않습니다.</p>' : '') + '<p class="nv-land-official" role="status" hidden></p>');
    var units = primary.querySelector('.sale-unit-switch-v9');
    if (units) section.querySelector('header').append(units);
    primary.append(section);

    var description = summary.querySelector('.wide-detail-description-v35'), publicData = body.querySelector('.sale-public-review-v6');
    var tools = part('section', 'nv-land-tools', '<button type="button" data-nv-parcel="valuemap">밸류맵 ↗</button><button type="button" data-nv-parcel="eum">토지이음 ↗</button><button type="button" data-nv-capacity>신축 규모 계산</button><p role="status" aria-live="polite"></p>');
    tools.setAttribute('aria-label', '토지 검토 도구');
    tools.querySelectorAll('[data-nv-parcel]').forEach(function(button) { button.addEventListener('click', function() { openParcel(button, address, tools); }); });
    tools.querySelector('[data-nv-capacity]').addEventListener('click', function() { if (global.JSGraphV1) global.JSGraphV1.ad(item); if (!global.JSCapacityBesideV1 || !global.JSCapacityBesideV1.reveal()) global.openBuildCapacity(address); });
    var review = body.querySelector('.sale-tools-v1 [data-sale-action="worksheet"]');
    if (description) { summary.prepend(description); description.after(tools); } else summary.prepend(tools);
    landPrice(drawer, tools, item);
    if (publicData) {
      tools.after(publicData);
      // The lot is asked for only where the advertisement does not give it.
      var links = global.JSParcelExternalLinksV1, form = publicData.querySelector('.sale-public-query-v6');
      if (form) form.hidden = !!(links && links.parseAddress(address));
    }
    var more = part('details', 'nv-land-more', '<summary>추가 정보</summary>'), sheet = body.querySelector('.sale-evidence-calculation-v36 .sale-tools-v1');
    if (sheet) { sheet.querySelectorAll('button').forEach(function(button) { if (button === review || button.textContent === '선택 매물 비교') off(button); }); more.append(sheet); }
    var origin = summary.querySelector('.sale-secondary-tools-v10'), told = summary.querySelector('.listing-sale-details-v1');
    if (origin) { origin.querySelector('summary').textContent = '광고 출처·호가 이력'; origin.querySelectorAll(':scope > button').forEach(off); more.append(origin); }
    if (told) {
      var shown = rows.map(function(row) { return row[0].replace(/\s/g, ''); }).concat('매매범위', '대지면적', '추가용도지역', '추가지정·지역'), left = 0;
      told.querySelectorAll('.sale-fact-group-v2').forEach(function(group) {
        var kept = 0;
        group.querySelectorAll('dl > div').forEach(function(row) { if (shown.indexOf(row.querySelector('dt').textContent.replace(/\s/g, '')) >= 0) off(row); else kept += 1; });
        if (kept) left += kept; else off(group);
      });
      if (left) more.append(told); else off(told);
    }
    (publicData || tools).after(more);
    landOfficial(body);
  }
  // How the official price of this lot moved, right under the memo. It is asked
  // for once the detail has stayed open, not for every listing passed by.
  function landPrice(drawer, tools, item) {
    var links = global.JSParcelExternalLinksV1, review = global.JSSalePublicReviewV6;
    if (!links || !links.parseAddress(item.address) || !review || !review.mountLandPrice) return;
    var section = part('section', 'nv-land-price', '<p role="status">공시지가 변동 추이를 불러오고 있습니다…</p>'), note = section.firstChild;
    function active() { return section.isConnected && drawer.getAttribute('aria-hidden') !== 'true'; }
    function load() {
      note.textContent = '공시지가 변동 추이를 불러오고 있습니다…';
      review.mountLandPrice(section, item, active, {trend: true, unit: root.dataset.saleAreaUnitV9 === 'm2' ? 'm2' : 'py'}).then(function() { if (active()) note.remove(); }).catch(function(error) {
        note.textContent = '공시지가 변동 추이를 불러오지 못했습니다. ' + (/^[가-힣]/.test(error && error.message || '') ? error.message : '');
        var again = part('button', '', '다시 불러오기'); again.type = 'button'; again.addEventListener('click', load); note.append(again);
      });
    }
    tools.before(section); if (global.JSTidyV1) global.JSTidyV1.lotPrice(section);
    global.setTimeout(function() { if (section.isConnected) load(); }, 350);
  }
  // What the official record of this very lot adds, once it has been looked up.
  function landOfficial(body) {
    var line = body && body.querySelector('.nv-land-official'), item = body && body._saleCalculationItemV38, found = line && (body._saleCalculationReferencesV38 || {}).land;
    if (!line) return;
    var data = found && found.data, links = global.JSParcelExternalLinksV1, here = data && links && links.parseAddress(item.address), there = here && links.parseAddress(data.address), told = [];
    if (there && here.query === there.query && !(found.item && found.item.referenceAddressChangedV8)) {
      var trade = global.JSListingTradeV1, area = Number(trade.saleSummary(item).landAreaM2) || 0, price = Number(trade.displayPrice(item)) || 0, official = Number(data.areaM2) || 0, won = data.price && data.price.available ? Number(data.price.wonPerM2) || 0 : 0;
      if (won) told.push('공시지가 평당 <b>' + rounded(won * 3.305785 / 10000) + '만원</b>' + (area && price ? ', 매매가는 공시지가의 <b>' + rounded(price * 10000 / area / won) + '배</b>' : ''));
      if (official && area) told.push(Math.abs(official - area) > 1 ? '<b>공부면적 ' + rounded(official / 3.305785) + '평</b>으로 광고면적과 다릅니다' : '공부면적은 광고면적과 같습니다');
    }
    line.innerHTML = told.join('<br>'); line.hidden = !told.length;
  }
  // The same rules as the buttons of a building: only this exact lot is opened.
  function openParcel(button, address, tools) {
    var service = global.JSParcelExternalLinksV1, status = tools.querySelector('[role=status]'), kind = button.dataset.nvParcel, account = global.JSAuthenticatedAccountEmail, popup = null;
    function current() { return tools.isConnected && byId('unifiedDetailDrawerV8').classList.contains('open') && account === global.JSAuthenticatedAccountEmail; }
    if (!service || !service.parseAddress(address)) { status.textContent = '정확한 지번이 없어 바로 열 수 없습니다. 매물 주소를 확인해 주세요.'; return; }
    popup = global.open('about:blank', '_blank');
    if (!popup) { status.textContent = '새 탭 열기가 차단되었습니다. 팝업을 허용한 뒤 다시 눌러 주세요.'; return; }
    popup.opener = null; button.disabled = true; status.textContent = '해당 지번을 확인하고 있습니다…';
    service.resolve(address).then(function(parcel) {
      if (!current()) { popup.close(); return; }
      if (popup.closed) throw Error('새 탭이 닫혔습니다. 다시 눌러 주세요.');
      popup.location.replace(service.links(parcel.pnu)[kind]); status.textContent = '';
    }).catch(function(error) { if (!popup.closed) popup.close(); if (current()) status.textContent = error.message; }).finally(function() { button.disabled = false; });
  }
  // Without a building name the title is the address itself: said once is enough.
  // The floor and room stay among the facts below the price.
  function addressOnce(body) {
    var drawer = body && body.closest('#unifiedDetailDrawerV8'), under = drawer && drawer.querySelector('.wide-detail-address-v35'), title = byId('unifiedDetailTitleV8');
    if (under && title.textContent.trim() && (under.textContent.trim() + ' ').indexOf(title.textContent.trim() + ' ') === 0) under.remove();
  }
  function photoAndFacts(body, item) { if (global.JSNoPhotoV1) { global.JSNoPhotoV1.photo(body, item); global.JSNoPhotoV1.facts(body); } }
  // "80,000만원" is read as 8억원, and the floor on offer is all that is said of
  // floors beside one unit. The text itself stays, CSS shows the short form.
  function eok(value) { var amount = Number(String(value).replace(/,/g, '')); return amount >= 10000 ? global.JSSaleWorkbenchV1.price(amount) : amount.toLocaleString('ko-KR') + '만원'; }
  function shortWords(body) {
    body.querySelectorAll('.building-money-grid-v183 dd:not([data-nv-word])').forEach(function(value) {
      var amount = /^([\d,]+)만원$/.exec(value.textContent.trim()); if (amount && Number(amount[1].replace(/,/g, '')) >= 10000) value.dataset.nvWord = eok(amount[1]);
    });
    var floor = body.querySelector('.building-floor-v183'), said = floor && /^해당\s?(.+?)(?: \/ 총 \d+층)?$/.exec(floor.textContent.trim());
    if (said) floor.dataset.nvWord = said[1].replace(' · ', ' ').replace(/^층 /, '층수 ');
  }
  // The other advertisements of this place: price, size and rent of each. What
  // is the same for all of them, the address, is said at the top already.
  function originalsShort(body, item) {
    var drawer = body && body.closest('#unifiedDetailDrawerV8'), shown = drawer && drawer.__detailPresentationV2, trade = global.JSListingTradeV1;
    if (!shown || !item) return;
    function known(value) { return value != null && String(value).trim() !== '' && Number.isFinite(Number(value)); }
    function plain(value) { return Number(value).toLocaleString('ko-KR', {maximumFractionDigits: 1}); }
    body.querySelectorAll('.unified-detail-originals-v8 .unified-original-row-v8').forEach(function(line) {
      var ad = (shown.originals || []).find(function(one) { return String(one.originalId) === line.dataset.originalId; });
      var words = line.querySelector('.unified-original-body-v8 > span:not(.unified-original-head-v8)'), room = line.querySelector('.unified-original-head-v8 em'), smalls = line.querySelectorAll('.unified-original-body-v8 > small:not(.source-unavailable)'), place = smalls[smalls.length - 1];
      if (!ad || !words || !place) return;
      var price, facts = [], rent = [];
      if (trade.isSale(ad)) {
        var land = trade.normalizedSaleCategory(ad) === 'land', sale = trade.saleSummary(ad) || {};
        price = global.JSSaleWorkbenchV1.price(ad.salePrice);
        [[land ? '토지' : '대지', sale.landAreaM2], ['연면적', land ? 0 : sale.grossAreaM2], ['전용', land || Number(sale.grossAreaM2) > 0 ? 0 : sale.exclusiveAreaM2]].forEach(function(one) { if (Number(one[1]) > 0) facts.push(one[0] + ' ' + plain(one[1] / 3.305785) + '평'); });
        if (!land) { if (known(sale.totalDeposit)) rent.push('보증금 ' + eok(sale.totalDeposit)); if (known(sale.monthlyIncome)) rent.push('월수입 ' + eok(sale.monthlyIncome)); }
      } else {
        price = '보증금 ' + (known(ad.deposit) ? plain(ad.deposit) : '-') + ' / 월세 ' + (known(ad.rent) ? plain(ad.rent) : '-');
        if (room && !/-$/.test(room.textContent.trim())) facts.push(room.textContent.trim());
        if (Number(ad.area) > 0) facts.push(plain(ad.area) + '평');
        [['관리비', ad.fee], ['권리금', ad.premium]].forEach(function(one) { if (known(one[1])) rent.push(one[0] + (Number(one[1]) ? ' ' + eok(one[1]) : ' 없음')); });
      }
      line.dataset.nvShort = ''; words.dataset.nvPrice = price; words.dataset.nvFacts = facts.join(', '); words.dataset.nvRent = rent.join(', ');
      place.toggleAttribute('data-nv-same', [item.address, item.buildingName, byId('unifiedDetailTitleV8').textContent].some(function(one) { return String(one || '').trim() === place.textContent.trim(); }));
    });
  }
  function lotContacts(body, item) { if (global.JSLotContactsV1) global.JSLotContactsV1.show(body, item); }
  function watchSaleDetail() {
    var wide = global.JSWideDetailV26, refer = wide && wide.referenceArea;
    if (refer && !refer.nvLand) { wide.referenceArea = function(body) { var result = refer.apply(this, arguments); landOfficial(body); return result; }; wide.referenceArea.nvLand = true; }
    [['JSListingTradeV1', 'saleOverviewHtml', 0], ['JSListingTradeV1', 'saleDetailsHtml', 0], ['JSSaleWorkbenchV1', 'detailTools', 0], ['JSWideDetailV26', 'mount', 1]].forEach(function(one) {
      var owner = global[one[0]], original = owner && owner[one[1]];
      if (!original || original.nvManaged) return;
      owner[one[1]] = function() { var args = Array.prototype.slice.call(arguments); args[one[2]] = managed(args[one[2]]); var result = original.apply(this, args); if (one[1] === 'mount') [toolsBelowDescription, briefFacts, attachmentsToActions, landDetail, detailMemo, lotContacts, addressOnce, photoAndFacts, shortWords, originalsShort, function(body, item) { if (global.JSTidyV1) { global.JSTidyV1.prices(body); global.JSTidyV1.brief(body, item); } if (global.JSGraphV1) global.JSGraphV1.detail(body, item); }].forEach(function(step) { step(args[0], args[1]); }); if (one[1] === 'mount' && phone() && global.JSPurchaseReviewV1) global.JSPurchaseReviewV1.watch(byId('unifiedDetailDrawerV8')); return result; };
      owner[one[1]].nvManaged = true;
    });
  }
  function positionDetail(drawer) {
    watchSaleDetail();
    var list = byId('sidebar').getBoundingClientRect(), top = byId('nvWork').getBoundingClientRect().bottom;
    var viewport = root.clientWidth || global.innerWidth, room = viewport - Math.max(0, list.right);
    // A window as narrow as a phone gives the whole width to the detail.
    var width = root.classList.contains('js-mobile-app-v1') ? viewport : Math.min(drawer.hasAttribute('data-sale-presentation-v2') ? 560 : 448, room > 360 ? room : viewport - 84);
    // On a smaller screen a building gives up some width, so that the purchase review fits beside it.
    if (width === 560 && room - width < 354 && room - 448 >= 354) width = 448;
    drawer.style.right = '0px'; drawer.style.top = Math.round(top) + 'px'; drawer.style.bottom = '0px';
    drawer.style.setProperty('--wide-detail-max-height-v26', Math.max(120, global.innerHeight - top) + 'px');
    drawer.style.setProperty('--wide-detail-width-v26', Math.floor(width) + 'px');
    drawer.dataset.wideLayoutV26 = 'stack';
    if (global.JSPurchaseReviewV1) global.JSPurchaseReviewV1.watch(drawer);
    if (global.JSCapacityBesideV1) global.JSCapacityBesideV1.place();
    return true;
  }

  // Dressing the rows of the list asks for the width of the window several times
  // for every row, right after writing to it. On a phone each answer lays out the
  // whole page again. The width cannot change while the rows are dressed, so it is
  // read once and that same number is given until the work is done.
  function steadyWidth(work) {
    return function() {
      var real = Object.getOwnPropertyDescriptor(global, 'innerWidth');
      if (!real || !real.configurable || !real.get) return work.apply(this, arguments);
      Object.defineProperty(global, 'innerWidth', {configurable: true, enumerable: real.enumerable, writable: true, value: global.innerWidth});
      try { return work.apply(this, arguments); }
      finally { Object.defineProperty(global, 'innerWidth', real); }
    };
  }
  function steadyRows() {
    var review = global.JSDesignReviewV261;
    if (!review || review.nvSteady) return;
    review.list = steadyWidth(review.list); review.nvSteady = true;
  }

  global.JSNewVersionV1 = {markFloor: markFloor, banner: banner, arrangeRegions: arrangeRegions, afterTiles: afterTiles, whenQuiet: whenQuiet, positionDetail: positionDetail, isPhone: phone};
  build();
  watchScale();
  steadyRows();
  // Nothing else calls this on a phone. The detail's own scripts load after this one.
  (function whenLoaded() { watchSaleDetail(); steadyRows(); if (!global.JSWideDetailV26 || !global.JSSaleWorkbenchV1 || !global.JSListingTradeV1) global.setTimeout(whenLoaded, 100); })();
  // The server already refuses other accounts. On phones the account profile
  // loads late, so confirm once here in case that check had timed out.
  global.fetch('/api/session', {credentials: 'same-origin', cache: 'no-store'})
    .then(function(response) { return response.ok ? response.json() : null; })
    .then(function(user) { if (user && user.role && !/^(owner|admin)$/.test(user.role)) global.location.replace('/'); })
    .catch(function() {});
})(window);
