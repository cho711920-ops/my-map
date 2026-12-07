const labels = {
  school: '학군', business: '최근 영업신고', transit: '트램/지하철', tobacco: '담배 판매점'
};
const pinLabels = {
  school: '학교', apartment: '아파트', opened: '신고', closed: '폐업',
  subway: '지하철', tram: '트램', tobacco: '담배'
};
const colors = { subway: '#065dbb', tram: '#7839ad', absolute: '#b91c46', relative: '#a95700' };

// License IDs include the issuing district. The Dong-gu rule specifies
// how to measure; the national rule supplies its general 50 m minimum.
const tobaccoDistanceRules = {
  '3640000': {district: '동구', radius: 50, ordinance: 1978501, nationalMinimum: true},
  '3650000': {district: '중구', radius: 50, ordinance: 1873723},
  '3660000': {district: '서구', radius: 50, ordinance: 1630091},
  '3670000': {district: '유성구', radius: 50, ordinance: 1314618},
  '3680000': {district: '대덕구', radius: 50, ordinance: 1571903}
};

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function action(label, callback) {
  const button = element('button', label);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

async function loadLayer(layer, signal, schoolId) {
  const query = new URLSearchParams({ layer });
  if (schoolId) query.set('school', schoolId);
  if (['school', 'school-zones', 'transit', 'tobacco'].includes(layer)) query.set('v', '2');
  const response = await fetch('/api/map-context?' + query, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    credentials: 'same-origin'
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new Error('Map layer unavailable');
    error.sourceDenied = [401, 403].includes(body?.sourceStatus) || body?.reason === 'missing_license_key';
    throw error;
  }
  return response.json();
}

function coordinate(position) {
  return Number.isFinite(position?.lat) && Number.isFinite(position?.lng)
    && position.lat >= 36.13 && position.lat <= 36.55
    && position.lng >= 127.15 && position.lng <= 127.57;
}

function metersBetween(a, b) {
  const rad = Math.PI / 180;
  const deltaLat = (a.lat - b.lat) * rad / 2;
  const deltaLng = (a.lng - b.lng) * rad / 2;
  const curve = Math.sin(deltaLat) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(deltaLng) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(curve)));
}

function selectedListingPosition() {
  if (window.selectedItemKey == null || window.selectedListCardIdV845 == null) return null;
  const matches = item => item?.key === window.selectedItemKey
    && window.getLinkedSelectionCardIdV845?.(item) === window.selectedListCardIdV845;
  const card = document.querySelector('#list .item.selected')?.__listItemV132;
  const row = matches(card) ? card : (window.visibleListItems || []).find(matches);
  const position = window.getItemCoordinates?.(row);
  return coordinate(position) ? position : null;
}

export function createMapContextLayers(buttons) {
  const host = document.getElementById('map');
  const active = new Map();
  let map, maps, frame = 0, currentDetail, selectedSchool, zoneRequest;
  let businessMode = 'opened';
  let focusedLayer = null;
  const detailOverlays = [];

  const panel = element('section', '', 'map-context-panel');
  panel.setAttribute('aria-label', '지도 표시 정보');
  panel.hidden = true;
  const notice = element('p');
  notice.role = 'status';
  const alignmentCredit = element('a', '© OpenStreetMap contributors');
  alignmentCredit.href = 'https://www.openstreetmap.org/copyright';
  alignmentCredit.target = '_blank';
  alignmentCredit.rel = 'noopener noreferrer';
  const detail = element('article');
  detail.hidden = true;
  const header = element('header');
  const title = element('strong');
  const body = element('div', '', 'map-context-detail');
  const compactStatus = element('p', '', 'map-context-compact-status');
  compactStatus.role = 'status';
  const compactStatusText = document.createTextNode('');
  const schoolDate = element('span');
  compactStatus.append(compactStatusText, schoolDate);
  const infoFields = element('div', '', 'map-context-info-fields');
  infoFields.id = 'mapContextInfoFieldsV1';
  infoFields.hidden = true;
  const info = action('정보', () => {
    infoFields.hidden = !infoFields.hidden;
    info.setAttribute('aria-expanded', String(!infoFields.hidden));
  });
  info.setAttribute('aria-controls', infoFields.id);
  info.setAttribute('aria-expanded', 'false');
  const close = action('닫기', () => clearDetail(true));
  const detailActions = element('div', '', 'map-context-detail-actions');
  detailActions.append(info, close);
  header.append(title, detailActions);
  detail.append(header, compactStatus, infoFields, body);
  const modes = element('div', '', 'map-context-switch');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '영업신고 표시 선택');
  const modeButtons = [
    ['opened', action('최근 영업신고', () => chooseBusiness('opened'))],
    ['closed', action('최근 폐업', () => chooseBusiness('closed'))]
  ];
  modes.append(...modeButtons.map(([, button]) => button));
  const nearestRow = element('div', '', 'map-context-switch');
  const nearest = action('선택 매물에서 가까운 판매점', () => showNearest());
  const nearestHint = element('p');
  nearestHint.role = 'status';
  nearestHint.hidden = true;
  nearestRow.append(nearest, nearestHint);
  panel.append(modes, nearestRow, notice, detail, alignmentCredit);
  host.append(panel);

  for (const type of ['click', 'dblclick', 'pointerdown', 'mousedown', 'touchstart', 'wheel']) {
    panel.addEventListener(type, event => event.stopPropagation(), { passive: true });
  }
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !currentDetail) return;
    event.stopPropagation();
    clearDetail(true);
  });

  function chooseBusiness(mode) {
    if (mode === businessMode) return;
    businessMode = mode;
    if (currentDetail?.layer === 'business') clearDetail();
    queuePins();
    updatePanel();
  }

  function updatePanel() {
    modes.hidden = !active.has('business');
    nearestRow.hidden = !active.has('tobacco');
    nearest.disabled = !active.get('tobacco')?.data?.items.length;
    for (const [mode, button] of modeButtons) button.setAttribute('aria-pressed', String(mode === businessMode));
    const layer = active.get(focusedLayer);
    const schoolSelected = currentDetail?.kind === 'school';
    const tobaccoSelected = currentDetail?.kind === 'tobacco';
    const compactSelected = schoolSelected || tobaccoSelected;
    if (tobaccoSelected && nearestRow.parentElement !== infoFields) infoFields.append(nearestRow);
    if (!tobaccoSelected && nearestRow.parentElement !== panel) panel.insertBefore(nearestRow, notice);
    panel.dataset.layer = compactSelected ? currentDetail.layer : focusedLayer || '';
    alignmentCredit.hidden = !active.get('transit')?.data?.openStreetMap;
    compactStatus.hidden = !compactSelected;
    const statusText = compactSelected ? currentDetail.message || '' : '';
    const dateText = schoolSelected && currentDetail.sourceDate ? ' · ' + currentDetail.sourceDate + ' 기준' : '';
    if (compactStatusText.data !== statusText) compactStatusText.data = statusText;
    if (schoolDate.textContent !== dateText) schoolDate.textContent = dateText;
    const messages = compactSelected ? [] : [layer?.message, currentDetail?.message].filter(Boolean);
    notice.textContent = messages.join(' · ');
    notice.hidden = !messages.length;
    panel.hidden = modes.hidden && nearestRow.hidden && notice.hidden && detail.hidden && alignmentCredit.hidden;
  }

  function clearDetailOverlays() {
    zoneRequest?.abort();
    zoneRequest = null;
    selectedSchool = null;
    for (const overlay of detailOverlays.splice(0)) overlay.setMap(null);
  }

  function clearDetail(restore = false) {
    if (restore && currentDetail?.pin?.isConnected) currentDetail.pin.focus({ preventScroll: true });
    currentDetail?.pin?.removeAttribute('aria-current');
    currentDetail = null;
    detail.hidden = true;
    infoFields.hidden = true;
    info.setAttribute('aria-expanded', 'false');
    nearestHint.hidden = true;
    clearDetailOverlays();
    updatePanel();
  }

  function addLine(parent, type, value) {
    if (!value) return;
    const line = element('p');
    line.append(element('span', type + ' '), document.createTextNode(value));
    parent.append(line);
  }

  async function showSchoolZones(item, selection) {
    selectedSchool = item.id;
    const controller = new AbortController();
    zoneRequest = controller;
    selection.message = '보호구역 확인 중…';
    updatePanel();
    try {
      const result = await loadLayer('school-zones', controller.signal, item.id);
      if (selectedSchool !== item.id || zoneRequest !== controller) return;
      const types = new Set();
      for (const polygon of result.polygons || []) {
        if (!['absolute', 'relative'].includes(polygon.kind) || !Array.isArray(polygon.rings) || !polygon.rings.length) continue;
        const path = polygon.rings.map(ring => ring.map(point => new maps.LatLng(point.lat, point.lng)));
        const color = colors[polygon.kind];
        detailOverlays.push(new maps.Polygon({map, path, strokeWeight: 2, strokeColor: color,
          strokeOpacity: .92, strokeStyle: polygon.kind === 'relative' ? 'dash' : 'solid',
          fillColor: color, fillOpacity: .15, zIndex: 1}));
        types.add(polygon.kind);
      }
      selection.message = [
        types.has('absolute') && '빨강 절대보호구역',
        types.has('relative') && '주황 상대보호구역'
      ].filter(Boolean).join(' · ') || '공식 보호구역 도형 미확인';
      if (types.size && /^\d{4}-\d{2}-\d{2}$/.test(result.sourceDate || '')) {
        selection.sourceDate = result.sourceDate;
      }
    } catch {
      if (zoneRequest !== controller) return;
      selection.message = '교육환경보호구역을 불러오지 못했습니다.';
    }
    updatePanel();
  }

  function showTobaccoRange(item, selection) {
    const authority = /^tobacco:(\d{7}):/.exec(item.id)?.[1];
    const rule = tobaccoDistanceRules[authority];
    if (!rule) {
      selection.message = '관할 구의 지정 거리 기준 미확인';
      return;
    }

    const circle = new maps.Circle({
      center: new maps.LatLng(item.lat, item.lng),
      radius: rule.radius,
      strokeWeight: 3,
      strokeColor: '#a34412',
      strokeOpacity: .95,
      strokeStyle: 'shortdash',
      fillColor: '#ec9b45',
      fillOpacity: .16,
      zIndex: 2
    });
    circle.setMap(map);
    detailOverlays.push(circle);
    selection.message = rule.district + ' 기준 ' + rule.radius + 'm 이상 · 직선 반경 참고용';
    addLine(infoFields, '일반소매인 기준', rule.district + ' · 영업소 간 ' + rule.radius + 'm 이상');

    const note = element('p', '지도 원은 판매점 등록 위치 기준 직선 ' + rule.radius
      + 'm 참고 범위입니다. 실제 지정은 기준점 간 최단 보행거리와 예외 규정을 적용합니다. ',
    'map-context-tobacco-note');
    const addRuleLink = (label, href) => {
      const link = element('a', label);
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      note.append(' ', link);
    };
    addRuleLink(rule.district + ' 지정 규칙 ↗', 'https://www.law.go.kr/ordinInfoP.do?ordinSeq=' + rule.ordinance);
    if (rule.nationalMinimum) {
      addRuleLink('담배사업법 시행규칙 ↗', 'https://law.go.kr/LSW/lumLsLinkPop.do?chrClsCd=010202&lspttninfSeq=57811');
    }
    infoFields.append(note);
  }

  function showDetail(layer, item, pin, distance) {
    if (item.kind === 'school' && selectedSchool === item.id) return clearDetail(true);
    clearDetail();
    focusedLayer = layer;
    const selection = { layer, pin, kind: item.kind };
    currentDetail = selection;
    pin?.setAttribute('aria-current', 'true');
    title.textContent = item.name;
    const isSchool = item.kind === 'school';
    const isTobacco = item.kind === 'tobacco';
    const compact = isSchool || isTobacco;
    body.hidden = compact;
    const fields = compact ? infoFields : body;
    fields.replaceChildren();
    addLine(fields, '주소', item.address);
    addLine(fields, '구분', item.category);
    addLine(fields, '위치', item.positionNote);
    if (item.households > 0) addLine(fields, '세대수', item.households.toLocaleString('ko-KR') + '세대');
    if (item.date) addLine(fields, item.kind === 'closed' ? '폐업일' : '신고·인허가일', item.date);
    if (distance !== undefined) addLine(fields, '선택 매물에서 직선거리', distance.toLocaleString('ko-KR') + 'm');
    if (isTobacco) {
      addLine(fields, '자료', active.get('tobacco')?.data?.notice);
      showTobaccoRange(item, selection);
    }
    info.hidden = !(isTobacco || (isSchool && fields.childElementCount));
    if (!info.hidden) info.setAttribute('aria-label', isTobacco ? '담배 판매점 정보' : '학교 정보');
    detail.hidden = false;
    if (pin || isTobacco) close.focus({ preventScroll: true });
    if (isSchool) void showSchoolZones(item, selection);
    updatePanel();
  }

  function showNearest() {
    const state = active.get('tobacco');
    if (!state?.data) return;
    const position = selectedListingPosition();
    if (!position) {
      nearestHint.textContent = '지도 위치가 있는 매물을 먼저 선택해 주세요.';
      nearestHint.hidden = false;
      return;
    }
    let match;
    let distance = Infinity;
    for (const item of state.data.items) {
      if (!coordinate(item)) continue;
      const meters = metersBetween(position, item);
      if (meters < distance) { match = item; distance = meters; }
    }
    if (!match) return;
    showDetail('tobacco', match, null, distance);
    map.panTo(new maps.LatLng(match.lat, match.lng));
  }

  function queuePins() {
    if (!frame) frame = requestAnimationFrame(renderPins);
  }

  function renderPins() {
    frame = 0;
    if (!active.size || !host.clientWidth) return;
    const bounds = map.getBounds();
    const southWest = bounds.getSouthWest(), northEast = bounds.getNorthEast();
    const south = southWest.getLat(), west = southWest.getLng();
    const north = northEast.getLat(), east = northEast.getLng();
    const level = map.getLevel();
    for (const [layer, state] of active) {
      if (!state.data) continue;
      const minZoom = layer === 'transit' ? 12 : layer === 'school' ? 8 : 6;
      const inView = [];
      if (level <= minZoom) {
        for (const item of state.data.items) {
          if (!coordinate(item) || !pinLabels[item.kind] || (layer === 'business' && item.kind !== businessMode)) continue;
          if (item.kind === 'apartment' && level > 6) continue;
          if (item.lat >= south && item.lat <= north && item.lng >= west && item.lng <= east) inView.push(item);
        }
      }
      const hasApartments = inView.some(item => item.kind === 'apartment');
      const visible = hasApartments && inView.length > 150
        ? [...inView.filter(item => item.kind === 'school').slice(0, 75),
          ...inView.filter(item => item.kind === 'apartment').slice(0, 75)]
        : inView.slice(0, 150);
      const shown = new Set(visible.map(item => item.id));
      for (const [id, overlay] of state.pins) {
        if (shown.has(id)) continue;
        overlay.setMap(null);
        state.pins.delete(id);
      }
      for (const item of visible) {
        if (state.pins.has(item.id)) continue;
        const label = ['subway', 'tram'].includes(item.kind) ? item.name : item.households > 0
          ? item.households.toLocaleString('ko-KR') + '세대' : pinLabels[item.kind];
        const pin = action(label, () => {
          const listing = item.kind === 'tobacco' ? selectedListingPosition() : null;
          showDetail(layer, item, pin, listing ? metersBetween(listing, item) : undefined);
        });
        pin.className = 'map-context-pin';
        pin.dataset.kind = item.kind;
        pin.setAttribute('aria-label', item.name + ' · ' + pinLabels[item.kind]);
        const overlay = new maps.CustomOverlay({map, position: new maps.LatLng(item.lat, item.lng), content: pin,
          xAnchor: .5, yAnchor: item.kind === 'tram' ? .95 : .5, zIndex: 830, clickable: true});
        state.pins.set(item.id, overlay);
      }
      const zoomMessage = level > minZoom || inView.length > shown.size
        ? '지도를 확대해 주변 위치를 확인하세요.'
        : layer === 'school' && level > 6 && state.data.items.some(item => item.kind === 'apartment')
          ? '아파트 세대수는 지도를 더 확대하면 표시됩니다.' : '';
      const empty = !inView.length && !zoomMessage ? '화면 안에 표시할 위치가 없습니다.' : '';
      state.message = [state.data.notice, zoomMessage || empty].filter(Boolean).join(' · ');
    }
    updatePanel();
  }

  function showRoutes(state) {
    for (const route of state.data.routes || []) {
      if (!['subway', 'tram'].includes(route.kind) || !Array.isArray(route.points)
        || route.points.length < 2 || !route.points.every(coordinate)) continue;
      const path = route.points.map(p => new maps.LatLng(p.lat, p.lng));
      state.lines.push(new maps.Polyline({map, path, zIndex: 2, strokeWeight: 6,
        strokeColor: colors[route.kind], strokeOpacity: .9,
        strokeStyle: route.kind === 'tram' ? 'shortdash' : 'solid'}));
    }
  }

  function setButtonState(layer) {
    for (const button of buttons) {
      if (button.dataset.contextLayer !== layer) continue;
      button.setAttribute('aria-pressed', String(active.has(layer)));
      button.classList.toggle('on', active.has(layer));
    }
  }

  async function toggle(button) {
    const layer = button.dataset.contextLayer;
    const menu = button.closest('details');
    if (menu) {
      menu.open = false;
      menu.querySelector('summary')?.focus({ preventScroll: true });
    }
    const state = active.get(layer);
    if (state) {
      active.delete(layer);
      state.controller.abort();
      for (const overlay of [...state.pins.values(), ...state.lines]) overlay.setMap(null);
      if (currentDetail?.layer === layer) clearDetail();
      if (!active.size) maps.event.removeListener(map, 'idle', queuePins);
      if (focusedLayer === layer) focusedLayer = [...active.keys()].at(-1) || null;
      setButtonState(layer);
      updatePanel();
      return;
    }
    map = window.map;
    maps = window.kakao?.maps;
    if (!map?.getBounds || !maps?.CustomOverlay) {
      window.showToast?.('지도가 열리면 다시 눌러 주세요.', 'warning');
      return;
    }
    if (!active.size) maps.event.addListener(map, 'idle', queuePins);
    const entry = { controller: new AbortController(), pins: new Map(), lines: [], message: labels[layer] + ' 확인 중' };
    active.set(layer, entry);
    if (layer === 'business') businessMode = 'opened';
    focusedLayer = layer;
    setButtonState(layer);
    updatePanel();
    try {
      const data = await loadLayer(layer, entry.controller.signal);
      if (active.get(layer) !== entry) return;
      if (!Array.isArray(data.items)) throw new Error('Invalid map data');
      entry.data = data;
      if (layer === 'transit') showRoutes(entry);
      queuePins();
    } catch (error) {
      if (active.get(layer) !== entry) return;
      entry.message = error.sourceDenied
        ? labels[layer] + ' 공공데이터 서버에서 요청을 거부했습니다. 데이터 연동 확인 중입니다.'
        : labels[layer] + ' 데이터를 불러오지 못했습니다. 다시 켜서 조회해 주세요.';
      updatePanel();
    }
  }

  return { toggle };
}
