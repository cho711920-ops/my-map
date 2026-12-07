const keyword = '로또';
const maxPages = 3;
const referenceRadius = 100;
const distanceGuideUrl = 'https://www.dhlottery-seller.com/pdf-images/25_edu.pdf#page=20';

function boundsKey(bounds) {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  return [sw.getLat(), sw.getLng(), ne.getLat(), ne.getLng()].map(value => value.toFixed(5)).join(',');
}

function lookupPage(places, bounds, page, deadline) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Place search timeout')), Math.max(0, deadline - performance.now()));
    try {
      places.keywordSearch(keyword, (items, status, pagination) => {
        clearTimeout(timeout);
        resolve({ items, status, pagination });
      }, { bounds, size: 15, page });
    } catch (error) {
      clearTimeout(timeout);
      reject(error);
    }
  });
}

function link(label, href) {
  const anchor = document.createElement('a');
  anchor.textContent = label;
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

export function createLotteryLayer(buttons) {
  const host = document.getElementById('map');
  const panel = document.createElement('section');
  panel.className = 'lottery-panel-v1';
  panel.setAttribute('aria-label', '복권 판매점 정보');
  panel.hidden = true;

  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const detail = document.createElement('article');
  detail.hidden = true;
  const header = document.createElement('header');
  const title = document.createElement('h2');
  const address = document.createElement('p');
  const rangeNote = document.createElement('p');
  const rangeLabel = document.createElement('strong');
  rangeLabel.textContent = '직선 반경 ' + referenceRadius + 'm 참고용';
  rangeNote.append(rangeLabel, ' · 실제 심사는 보행거리와 상권·도로 기준 적용');
  const links = document.createElement('footer');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '닫기';
  close.setAttribute('aria-label', '복권 판매점 상세 닫기');
  header.append(title, close);
  detail.append(header, address, rangeNote, links);
  panel.append(status, detail);
  host.append(panel);

  const overlays = [];
  let map, maps, places, wanted, timer, selection, range;
  let enabled = false;
  let searching = false;

  function syncPanel() {
    status.hidden = !detail.hidden || !status.textContent;
    panel.hidden = !enabled || (detail.hidden && status.hidden);
  }

  function showStatus(message) {
    status.textContent = message;
    syncPanel();
  }

  function closeDetail(restoreFocus = false) {
    detail.hidden = true;
    range?.setMap(null);
    range = null;
    if (restoreFocus && selection?.pin?.isConnected) selection.pin.focus({ preventScroll: true });
    selection = null;
    syncPanel();
  }

  close.addEventListener('click', () => closeDetail(true));
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || detail.hidden) return;
    event.stopPropagation();
    closeDetail(true);
  });
  for (const type of ['click', 'dblclick', 'pointerdown', 'mousedown', 'touchstart', 'wheel']) {
    panel.addEventListener(type, event => event.stopPropagation(), { passive: true });
  }

  function clearPins() {
    for (const overlay of overlays) overlay.setMap(null);
    overlays.length = 0;
    if (selection) selection.pin = null;
  }

  function addPin(item, position) {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'lottery-pin-v1';
    pin.textContent = '복권';
    pin.title = item.place_name;
    pin.setAttribute('aria-label', item.place_name + ' 복권 판매점');
    if (selection?.id === item.id) selection.pin = pin;
    pin.addEventListener('click', () => {
      selection = { id: item.id, pin };
      if (range) {
        range.setPosition(position);
      } else {
        range = new maps.Circle({
          map, center: position, radius: referenceRadius,
          strokeColor: '#653ca4', strokeWeight: 3, strokeOpacity: .95, strokeStyle: 'dash',
          fillColor: '#8251bd', fillOpacity: .16, zIndex: 2
        });
      }
      title.textContent = item.place_name;
      address.textContent = item.road_address_name || item.address_name;
      const destination = encodeURIComponent(item.place_name) + ',' + position.getLat() + ',' + position.getLng();
      links.replaceChildren(
        link('길찾기 ↗', 'https://map.kakao.com/link/to/' + destination),
        link('카카오맵 상세 ↗', 'https://place.map.kakao.com/' + encodeURIComponent(item.id)),
        link('거리 기준 ↗', distanceGuideUrl)
      );
      detail.hidden = false;
      syncPanel();
      close.focus({ preventScroll: true });
    });
    overlays.push(new maps.CustomOverlay({
      map, position, content: pin, xAnchor: .5, yAnchor: .5, zIndex: 840, clickable: true
    }));
  }

  function isCurrent(view) {
    return enabled && wanted === view && view.key === boundsKey(map.getBounds());
  }

  async function searchReadyView() {
    if (!enabled || searching || !wanted?.ready) return;
    const view = wanted;
    view.ready = false;
    searching = true;
    const seen = new Set();
    const deadline = performance.now() + 7000;
    try {
      let more = false;
      for (let page = 1; page <= maxPages; page++) {
        const result = await lookupPage(places, view.bounds, page, deadline);
        if (!isCurrent(view)) return;
        if (result.status === maps.services.Status.ZERO_RESULT) break;
        if (result.status !== maps.services.Status.OK || !Array.isArray(result.items)) throw new Error('Place search failed');
        for (const item of result.items) {
          if (!item.id || !item.place_name || seen.has(item.id) || !/(?:^|>)\s*복권(?:판매점)?\s*$/.test(item.category_name || '')) continue;
          const lat = Number(item.y);
          const lng = Number(item.x);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const position = new maps.LatLng(lat, lng);
          if (!view.bounds.contain(position)) continue;
          seen.add(item.id);
          addPin(item, position);
        }
        more = result.pagination?.hasNextPage || Number(result.pagination?.totalCount) > maxPages * 15;
        if (!result.pagination?.hasNextPage) break;
      }
      if (!isCurrent(view)) return;
      showStatus(more ? '지도 범위를 좁히면 판매점을 더 확인할 수 있습니다.' : seen.size ? '' : '이 지도 범위에 검색된 복권 판매점이 없습니다.');
    } catch {
      if (isCurrent(view)) showStatus(seen.size ? '일부 판매점만 표시했습니다. 지도를 옮기거나 다시 켜면 조회합니다.' : '복권 판매점을 불러오지 못했습니다. 다시 켜서 조회해 주세요.');
    } finally {
      searching = false;
      if (wanted !== view) void searchReadyView();
    }
  }

  function updateView(delay = 400) {
    if (!enabled || !host.clientWidth || !host.clientHeight) return;
    const bounds = map.getBounds();
    const key = boundsKey(bounds);
    if (wanted?.key === key) return;
    clearTimeout(timer);
    clearPins();
    showStatus('복권 판매점을 찾는 중…');
    const view = { bounds, key, ready: false };
    wanted = view;
    timer = setTimeout(() => {
      view.ready = true;
      void searchReadyView();
    }, delay);
  }

  const onIdle = () => updateView();

  function toggle() {
    window.closeMapQuickPopoversV657?.();
    if (enabled) {
      enabled = false;
      maps.event.removeListener(map, 'idle', onIdle);
      clearTimeout(timer);
      wanted = null;
      closeDetail();
      clearPins();
    } else {
      map = window.map;
      maps = window.kakao?.maps;
      if (!map?.getBounds || !maps?.services?.Places || !maps.CustomOverlay || !maps.Circle) {
        window.showToast?.('지도가 열리면 복권 판매점 버튼을 다시 눌러 주세요.', 'warning');
        return;
      }
      places = new maps.services.Places();
      enabled = true;
      maps.event.addListener(map, 'idle', onIdle);
      updateView(0);
    }
    for (const node of buttons) {
      node.classList.toggle('on', enabled);
      node.setAttribute('aria-pressed', String(enabled));
    }
  }

  return { toggle };
}
