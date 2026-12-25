(function (global) {
  "use strict";

  const officeAddress = "대전광역시 서구 괴정동 46-1";
  const officeRoad = "대전 서구 계룡로584번길 49";
  const pointLimit = 10;
  const pressDelay = 520;
  let attached = false;

  function coordinates(latLng) {
    return { lat: latLng.getLat(), lng: latLng.getLng() };
  }

  function pointKey(point) {
    return point.lat.toFixed(5) + ":" + point.lng.toFixed(5);
  }

  function isRealPoint(point) {
    return Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
      Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180;
  }

  function accountKey() {
    const account = String(global.JSAuthenticatedAccountEmail || "").trim().toLowerCase();
    return account ? "js-map-site-memos-v313:" + account : "";
  }

  function loadMemos(key) {
    if (!key) return {};
    try {
      const data = JSON.parse(localStorage.getItem(key) || "{}");
      return Object.fromEntries(Object.entries(data || {}).filter(([id, memo]) =>
        memo && isRealPoint(memo) && id === pointKey(memo) && typeof memo.text === "string" && memo.text
      ));
    } catch (_) { return {}; }
  }

  function mount() {
    const map = global.map;
    const maps = global.kakao?.maps;
    const viewport = document.getElementById("map");
    const officeButton = document.getElementById("mapOfficeV313");
    const notesButton = document.getElementById("mapSiteNotesV313");
    if (attached || !map || !maps || !viewport || !officeButton || !notesButton) return;
    attached = true;

    const panel = document.createElement("section");
    panel.className = "map-site-panel-v313";
    panel.setAttribute("aria-label", "지도 위치 메뉴");
    panel.hidden = true;
    panel.innerHTML =
      '<header><strong data-title>지도 위치</strong><button type="button" data-action="close" aria-label="지도 위치 메뉴 닫기">×</button></header>' +
      '<p data-address role="status"></p>' +
      '<div data-view="menu"><button type="button" data-action="memo">현장 메모</button>' +
      '<button type="button" data-action="address">지번 보기</button><button type="button" data-action="registry">건축물대장</button>' +
      '<button type="button" data-action="roadview">로드뷰</button>' +
      (document.documentElement.dataset.ui === "new" ? '<button type="button" data-action="places">네이버 플레이스 보기</button>' : "") + '</div>' +
      '<section data-view="address" hidden><p data-parcel></p><footer><button type="button" data-action="menu">메뉴로</button></footer></section>' +
      '<section data-view="memo" hidden><label for="mapSiteMemoV313">이 위치의 현장 메모</label>' +
      '<textarea id="mapSiteMemoV313" maxlength="1000" rows="3"></textarea><footer>' +
      '<button type="button" data-action="menu">메뉴로</button><button type="button" data-action="remove" hidden>삭제</button>' +
      '<button type="button" data-action="save">저장</button></footer><p data-message role="status"></p></section>';
    document.body.append(panel);
    const status = document.createElement("div");
    status.id = "mapSiteStatusV313";
    status.setAttribute("role", "status");
    status.hidden = true;
    document.body.append(status);

    const phoneOfficeButton = document.createElement("button");
    phoneOfficeButton.type = "button";
    phoneOfficeButton.id = "mapOfficePhoneV313";
    phoneOfficeButton.setAttribute("aria-label", "JS부동산 사무실로 이동");
    phoneOfficeButton.innerHTML = '<span class="map-office-icon-v313" aria-hidden="true">JS</span>사무실';
    document.body.append(phoneOfficeButton);

    const text = panel.querySelector("textarea");
    const addressLine = panel.querySelector("[data-address]");
    const parcelLine = panel.querySelector("[data-parcel]");
    const registry = panel.querySelector("[data-action=registry]");
    const places = panel.querySelector("[data-action=places]");
    const addressButton = panel.querySelector("[data-action=address]");
    const lookupCache = new Map();
    const noteOverlays = new Map();
    let noteOwner = "";
    let notes = {};
    let showNotes = false;
    let notePinsVisible = false;
    let active = null;
    let pendingPress = null;
    let suppressTouchClick = false;
    let statusTimer;
    let officeTask = null;
    let officeOverlay = null;
    let officeVisible = false;

    function syncAccount() {
      const key = accountKey();
      if (key !== noteOwner) {
        close();
        noteOwner = key;
        notes = loadMemos(key);
        showNotes = false;
        syncNotePins();
      }
    }

    function announce(message) {
      clearTimeout(statusTimer);
      status.textContent = message;
      status.hidden = false;
      statusTimer = setTimeout(() => { status.hidden = true; }, 2200);
    }

    function position() {
      if (!active || panel.hidden) return;
      const view = viewport.getBoundingClientRect();
      const width = panel.offsetWidth;
      const availableHeight = Math.max(110, Math.min(view.bottom, innerHeight) - Math.max(0, view.top) - 16);
      panel.style.maxHeight = availableHeight + "px";
      const height = panel.offsetHeight;
      const left = Math.max(8, view.left + 8);
      const right = Math.max(left, Math.min(innerWidth, view.right) - width - 8);
      const top = Math.max(8, view.top + 8);
      const bottom = Math.max(top, Math.min(innerHeight, view.bottom) - height - 8);
      const preferredRight = active.anchor.x + 12;
      const x = preferredRight > right ? active.anchor.x - width - 12 : preferredRight;
      panel.style.left = Math.max(left, Math.min(right, x)) + "px";
      panel.style.top = Math.max(top, Math.min(bottom, active.anchor.y + 8)) + "px";
    }

    function showView(name) {
      for (const view of panel.querySelectorAll("[data-view]")) view.hidden = view.dataset.view !== name;
      if (name === "memo") {
        text.value = notes[active.key]?.text || "";
        panel.querySelector("[data-action=remove]").hidden = !notes[active.key];
        panel.querySelector("[data-message]").textContent = "";
      }
      position();
    }

    function close() {
      active = null;
      panel.hidden = true;
    }

    function lookup(point) {
      const key = pointKey(point);
      if (lookupCache.has(key)) return Promise.resolve(lookupCache.get(key));
      const service = global.geocoder;
      if (!service || typeof service.coord2Address !== "function") return Promise.resolve("");
      return new Promise(resolve => {
        const timer = setTimeout(() => resolve(""), 5000);
        service.coord2Address(point.lng, point.lat, (result, code) => {
          clearTimeout(timer);
          const address = code === maps.services.Status.OK ? String(result?.[0]?.address?.address_name || "").trim() : "";
          if (address) {
            if (lookupCache.size >= 64) lookupCache.delete(lookupCache.keys().next().value);
            lookupCache.set(key, address);
          }
          resolve(address);
        });
      });
    }

    function renderAddress(selected, address) {
      selected.address = address;
      addressLine.textContent = address || "이 위치의 지번을 확인하지 못했습니다.";
      parcelLine.textContent = addressLine.textContent;
      registry.disabled = !address;
      if (places) places.disabled = !address;
      addressButton.disabled = !address;
      position();
    }

    function open(point, anchor, options = {}) {
      if (!isRealPoint(point)) return;
      syncAccount();
      const selected = { ...point, anchor, key: pointKey(point), address: "" };
      active = selected;
      panel.querySelector("[data-title]").textContent = options.office ? "JS부동산 사무실" : "지도 위치";
      panel.hidden = false;
      registry.disabled = true;
      if (places) places.disabled = true;
      addressButton.disabled = true;
      addressLine.textContent = "지번 확인 중";
      showView(options.memo ? "memo" : "menu");
      const knownAddress = options.office ? officeAddress : notes[selected.key]?.address;
      if (knownAddress) renderAddress(selected, knownAddress);
      else lookup(point).then(address => { if (active === selected) renderAddress(selected, address); }).catch(() => {
        if (active === selected) renderAddress(selected, "");
      });
    }

    function updateNote(remove) {
      if (!active || !noteOwner || accountKey() !== noteOwner) {
        panel.querySelector("[data-message]").textContent = "로그인 상태를 확인한 뒤 저장해 주세요.";
        return;
      }
      const value = text.value.trim();
      if (!remove && !value) {
        panel.querySelector("[data-message]").textContent = "메모를 입력해 주세요.";
        return;
      }
      const updated = loadMemos(noteOwner);
      if (remove) delete updated[active.key];
      else updated[active.key] = { lat: active.lat, lng: active.lng, address: active.address, text: value };
      try {
        localStorage.setItem(noteOwner, JSON.stringify(updated));
      } catch (_) {
        panel.querySelector("[data-message]").textContent = "저장 공간을 확인해 주세요. 아직 저장되지 않았습니다.";
        return;
      }
      notes = updated;
      if (!remove) showNotes = true;
      syncNotePins();
      close();
      announce(remove ? "현장 메모를 삭제했습니다." : "현장 메모를 저장했습니다.");
    }

    function makePin(point, options) {
      const content = document.createElement("button");
      content.type = "button";
      content.className = "map-site-pin-v313";
      content.dataset.mapSitePin = "";
      if (options.office) {
        content.classList.add("map-site-office-pin-v313");
        const badge = document.createElement("span");
        badge.textContent = "JS";
        badge.setAttribute("aria-hidden", "true");
        content.append(badge);
        content.setAttribute("aria-label", "JS부동산 사무실, 괴정동 46-1");
      } else {
        content.textContent = "메모";
        content.dataset.note = "";
        content.setAttribute("aria-label", (point.address || "이 위치의") + " 현장 메모");
      }
      content.addEventListener("click", event => {
        event.stopPropagation();
        maps.event.preventMap?.();
        const rect = content.getBoundingClientRect();
        open(point, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, options);
      });
      return new maps.CustomOverlay({
        map: options.office ? null : map,
        position: new maps.LatLng(point.lat, point.lng),
        content,
        clickable: true,
        yAnchor: options.office ? 1.16 : 0.5,
        zIndex: options.office ? 21 : 20
      });
    }

    function pinZoomVisible() {
      return !global.getAdministrativeClusterModeV655?.(map.getLevel());
    }

    function syncNotePins() {
      // Keep the user's preference separate from the current zoom level.
      notePinsVisible = showNotes && pinZoomVisible();
      notesButton.setAttribute("aria-pressed", String(showNotes));
      notesButton.textContent = showNotes ? "현장 메모 핀 숨기기" : "현장 메모 핀";
      for (const [key, value] of noteOverlays) {
        if (!notePinsVisible || notes[key] !== value.memo) {
          value.overlay.setMap(null);
          noteOverlays.delete(key);
        }
      }
      if (!notePinsVisible) return;
      for (const [key, memo] of Object.entries(notes)) {
        if (!noteOverlays.has(key)) noteOverlays.set(key, { memo, overlay: makePin(memo, { memo: true }) });
      }
    }

    function syncOfficeVisibility() {
      if (!officeOverlay) return;
      const visible = pinZoomVisible();
      if (visible === officeVisible) return;
      officeVisible = visible;
      officeOverlay.setMap(visible ? map : null);
    }

    function findOffice() {
      if (officeTask) return officeTask;
      const service = global.geocoder;
      if (!service || typeof service.addressSearch !== "function") return Promise.resolve(null);
      officeTask = new Promise(resolve => {
        const timer = setTimeout(() => resolve(null), 8000);
        service.addressSearch(officeAddress, (result, code) => {
          clearTimeout(timer);
          const match = code === maps.services.Status.OK && result?.find(row => {
            const address = row.address;
            return address?.region_3depth_name === "괴정동" &&
              /(?:대전광역시|대전) 서구 괴정동 46-1$/.test(String(address.address_name || "")) &&
              String(address.main_address_no) === "46" && String(address.sub_address_no) === "1" &&
              String(address.mountain_yn || "N") === "N";
          });
          const point = { lat: Number(match?.y), lng: Number(match?.x), address: officeAddress };
          resolve(isRealPoint(point) ? point : null);
        });
      }).then(point => {
        if (!point) officeTask = null;
        else if (!officeOverlay) {
          officeOverlay = makePin(point, { office: true });
          syncOfficeVisibility();
        }
        return point;
      }, () => { officeTask = null; return null; });
      return officeTask;
    }

    async function goToOffice() {
      const previous = map;
      const office = await findOffice();
      if (global.map !== previous) return;
      if (!office) {
        announce("사무실 지번을 확인하지 못했습니다. " + officeRoad);
        return;
      }
      close();
      global.clearMapListSelectionForNavigationV6571?.();
      map.setLevel(1);
      map.setCenter(new maps.LatLng(office.lat, office.lng));
      announce("JS부동산 사무실 · 서구 괴정동 46-1");
    }

    function mapPointerAllowed(event) {
      return !global.mapRoadviewSelectionActive && !global.isMapMeasurementActiveV313?.() &&
        !event.target.closest?.("input,textarea,a,[data-map-site-ignore]");
    }

    function pointOnMap(x, y) {
      const bounds = viewport.getBoundingClientRect();
      if (x < bounds.left || y < bounds.top || x > bounds.right || y > bounds.bottom) return null;
      const projection = map.getProjection?.();
      if (!projection || !maps.Point) return null;
      const latLng = projection.coordsFromContainerPoint?.(new maps.Point(x - bounds.left, y - bounds.top));
      return latLng ? coordinates(latLng) : null;
    }

    function openAt(x, y) {
      const point = pointOnMap(x, y);
      if (point) open(point, { x, y });
    }

    function cancelPress() {
      if (pendingPress) clearTimeout(pendingPress.timer);
      pendingPress = null;
    }

    officeButton.addEventListener("click", goToOffice);
    phoneOfficeButton.addEventListener("click", goToOffice);
    notesButton.addEventListener("click", () => {
      syncAccount();
      notes = loadMemos(noteOwner);
      showNotes = !showNotes;
      syncNotePins();
      if (showNotes && !Object.keys(notes).length) announce("지도에서 우클릭하거나 길게 눌러 현장 메모를 추가하세요.");
      else if (showNotes && !notePinsVisible) announce("지도를 확대하면 현장 메모가 표시됩니다.");
    });
    panel.addEventListener("click", event => {
      const action = event.target.closest("[data-action]")?.dataset.action;
      if (!active || !action) return;
      if (action === "close") close();
      else if (action === "memo" || action === "menu" || action === "address") showView(action);
      else if (action === "save" || action === "remove") updateNote(action === "remove");
      else if (action === "roadview") {
        if (typeof global.openKakaoRoadviewAtPosition !== "function") {
          announce("로드뷰를 준비 중입니다. 잠시 후 다시 눌러 주세요.");
          return;
        }
        const { lat, lng } = active;
        close();
        global.openKakaoRoadviewAtPosition(lat, lng);
      }
      else if (action === "places" && active.address) {
        // Naver lists the businesses of a lot when its address is searched.
        const { address } = active;
        close();
        global.open("https://map.naver.com/p/search/" + encodeURIComponent(address), "_blank", "noopener,noreferrer");
      }
      else if (action === "registry" && active.address) {
        const selected = active;
        const registryApi = global.JSBuildingRegisterReadOnlyV6;
        if (!registryApi?.openAtAddress) {
          announce("대장 기능을 준비 중입니다. 잠시 후 다시 눌러 주세요.");
          return;
        }
        close();
        registryApi.openAtAddress(selected.address);
      }
    });
    window.addEventListener("js-auth-restored", syncAccount);
    window.addEventListener("resize", position, { passive: true });
    window.addEventListener("storage", event => {
      if (event.key !== noteOwner || !showNotes) return;
      notes = loadMemos(noteOwner);
      syncNotePins();
    });
    document.addEventListener("pointerdown", event => {
      if (event.pointerType === "touch") suppressTouchClick = false;
      if (active && !panel.contains(event.target)) close();
    }, true);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && active) close();
    });
    for (const name of ["dragstart", "zoom_start"]) maps.event.addListener(map, name, () => {
      close();
      cancelPress();
    });
    maps.event.addListener(map, "zoom_changed", () => {
      syncOfficeVisibility();
      if (showNotes && notePinsVisible !== pinZoomVisible()) syncNotePins();
    });

    viewport.addEventListener("contextmenu", event => {
      if (!mapPointerAllowed(event)) return;
      event.preventDefault();
      if (!suppressTouchClick) openAt(event.clientX, event.clientY);
    }, true);
    viewport.addEventListener("pointerdown", event => {
      if (event.pointerType !== "touch") return;
      if (pendingPress) cancelPress();
      if (!event.isPrimary || !mapPointerAllowed(event) || event.target.closest?.("[data-map-site-pin]")) return;
      const x = event.clientX;
      const y = event.clientY;
      pendingPress = { x, y, timer: setTimeout(() => {
        pendingPress = null;
        if (!mapPointerAllowed(event)) return;
        suppressTouchClick = true;
        openAt(x, y);
      }, pressDelay) };
    }, { capture: true, passive: true });
    viewport.addEventListener("pointermove", event => {
      if (pendingPress && Math.hypot(event.clientX - pendingPress.x, event.clientY - pendingPress.y) > pointLimit) cancelPress();
    }, { passive: true });
    for (const name of ["pointerup", "pointercancel", "pointerleave"]) {
      viewport.addEventListener(name, cancelPress, { passive: true });
    }
    document.addEventListener("click", event => {
      if (!suppressTouchClick || (event.pointerType !== "touch" && !event.sourceCapabilities?.firesTouchEvents)) return;
      suppressTouchClick = false;
      maps.event.preventMap?.();
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    syncAccount();
    // Resolve independently after the first list paint, or when the shortcut is used.
    const prepareOffice = () => {
      if (document.hidden) return;
      if (typeof requestIdleCallback === "function") requestIdleCallback(findOffice, { timeout: 3000 });
      else void findOffice();
    };
    if (document.documentElement.hasAttribute("data-first-list-render-ms")) setTimeout(prepareOffice, 250);
    else {
      const observer = new MutationObserver(() => {
        if (!document.documentElement.hasAttribute("data-first-list-render-ms")) return;
        observer.disconnect();
        setTimeout(prepareOffice, 250);
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-first-list-render-ms"] });
      setTimeout(() => { observer.disconnect(); if (!officeOverlay) prepareOffice(); }, 4500);
    }
  }

  // The authenticated scripts can load before or after the Kakao callback.
  global.addEventListener("js-auth-restored", mount);
  global.JSMapSiteToolsV313 = { mount };
  mount();
})(window);
