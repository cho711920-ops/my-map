/* A detail without photos says so first, then shows the street in front of the
   address. Values the advertisement left out are named in one line. */
(function(global) {
  'use strict';
  var NONE = '등록된 사진 없음', last = null;
  function part(tag, name, text) { var node = document.createElement(tag); node.className = name; if (text) node.textContent = text; return node; }

  function street(item, media) {
    var row = (global.allItems || []).find(function(one) { return one.propertyId === item.propertyId; }) || item, address = String(row.address || '');
    var links = global.JSParcelExternalLinksV1, maps = global.kakao && global.kakao.maps;
    // Without an exact lot the street would be that of some other building.
    if (!links || !links.parseAddress(address) || !maps || !maps.Roadview || !maps.RoadviewClient || !global.resolveRoadviewCoordinatesV52) return null;
    var key = item.propertyId + '|' + address;
    // The detail is drawn again when newer data arrives: keep the same picture.
    if (last && last.key === key && last.state !== 'none') { global.setTimeout(function() { if (last && last.roadview) last.roadview.relayout(); }, 60); return last; }
    if (last) last.node.replaceChildren();
    var view = last = {key: key, state: 'waiting', node: part('div', 'nv-street')}, canvas = part('div', 'nv-street-view'), label = part('strong', 'nv-street-label', '로드뷰 (매물 사진 아님)'), note = part('p', 'nv-street-note', '주변 로드뷰를 찾고 있습니다…');
    note.setAttribute('role', 'status'); view.node.append(canvas, label, note);
    function fail() { if (view.state === 'ready') return; view.state = 'none'; canvas.replaceChildren(); var box = view.node.parentNode; view.node.remove(); if (box) box.removeAttribute('data-nv-street'); }
    // Asked for once the detail has stayed open, not for every listing passed by.
    global.setTimeout(function() {
      if (!view.node.isConnected || last !== view) { view.state = 'none'; return; }
      var limit = global.setTimeout(fail, 12000);
      global.resolveRoadviewCoordinatesV52(row).then(function(at) {
        var target = new maps.LatLng(at.lat, at.lng);
        new maps.RoadviewClient().getNearestPanoId(target, 50, function(pano) {
          if (!pano || view.state !== 'waiting' || !view.node.isConnected) { global.clearTimeout(limit); fail(); return; }
          var roadview = view.roadview = new maps.Roadview(canvas);
          maps.event.addListener(roadview, 'init', function() {
            if (view.state !== 'waiting') return;
            global.clearTimeout(limit);
            var from = roadview.getPosition(), pan = global.roadviewBearingV197({lat: from.getLat(), lng: from.getLng()}, at);
            if (pan !== null) roadview.setViewpoint({pan: pan, tilt: 0, zoom: 0});
            view.state = 'ready'; note.remove();
            // The picture is one button: turning it here would catch the scroll of the detail.
            var open = part('button', 'nv-street-open'); open.type = 'button'; open.append(part('span', '', '로드뷰 크게 보기'));
            open.addEventListener('click', function() { var action = document.querySelector('#unifiedDetailDrawerV8 [data-wide-action-v26="roadview"]'); if (action) action.click(); });
            view.node.append(open); view.node.setAttribute('data-ready', '');
          });
          roadview.setPanoId(pano, target);
        });
      }).catch(function() { global.clearTimeout(limit); fail(); });
    }, 500);
    return view;
  }

  function photo(body, item) {
    var media = body && body.querySelector('.wide-detail-media-v26'), empty = media && media.querySelector('.unified-gallery-empty-v8');
    if (!empty || !item || empty.textContent.trim() !== NONE) return;
    media.setAttribute('data-nv-nophoto', '');
    var view = street(item, media);
    if (!view) return;
    media.setAttribute('data-nv-street', ''); media.append(view.node);
  }

  function facts(body) {
    if (!body) return;
    body.querySelectorAll('.building-money-grid-v183, .wide-detail-facts-v26').forEach(function(list) {
      // Said in plain words. An amount that nobody gave is "미제공", never 0.
      var said = Array.prototype.map.call(list.children, function(row) { return row.textContent.replace(/\s/g, ''); }).join('\n'), noIncome = /보증금합계0만원/.test(said) && /월임대수입0만원/.test(said);
      list.querySelectorAll(':scope > div').forEach(function(row) {
        var name = row.querySelector('dt'), value = row.querySelector('dd'), label = name.textContent.trim();
        if (label === '단순 연 수익률') { name.setAttribute('data-nv-word', '수익률'); if (noIncome && /^0(?:\.0+)?%$/.test(value.textContent.trim())) value.setAttribute('data-nv-word', '미산정'); }
        if (/^(?:관리비|권리금)$/.test(label) && value.textContent.trim() === '0만원') value.setAttribute('data-nv-word', '없음');
      });
      var missing = [], left = 0;
      Array.prototype.forEach.call(list.children, function(row) {
        if (!/^(?:미제공|산정 불가)$/.test(row.querySelector('dd').textContent.trim())) { left += 1; return; }
        missing.push(row.querySelector('dt').textContent.trim()); row.style.setProperty('display', 'none', 'important');
      });
      if (!missing.length) return;
      // The return is worked out from the others, so naming those is enough.
      var named = missing.filter(function(name) { return name !== '단순 연 수익률'; });
      list.after(part('p', 'nv-missing', named.length ? '광고에 없음: ' + named.join(', ') : '수익률은 계산할 수 없습니다.'));
      if (!left) list.style.setProperty('display', 'none', 'important');
    });
    body.querySelectorAll('.wide-detail-prices-v26 strong').forEach(function(value) { value.classList.toggle('nv-unknown', value.textContent.trim() === '미제공'); });
  }

  global.JSNoPhotoV1 = {photo: photo, facts: facts};
})(window);
