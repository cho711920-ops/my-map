(function () {
  "use strict";

  var toolMode = "";
  var radiusMeters = 0;
  var distancePoints = [];
  var distanceLine = null;
  var distanceLabel = null;
  var distancePreview = null;
  var polygonPoints = [];
  var polygonDraftLine = null;
  var polygonPreview = null;
  var measurementOverlays = [];
  var revealedTool = null;

  function byId(id) {
    return document.getElementById(id);
  }

  function isDesktopToolLayout() {
    return window.innerWidth >= 769;
  }

  function isMapToolLayout() {
    return isDesktopToolLayout() || document.documentElement.matches(
      '.js-phone-app-v2[data-jsm-mobile-view="map"][data-js-phone-favorites="false"]'
    );
  }

  function revealMapTool(button) {
    if (button === revealedTool) return;
    revealedTool?.removeAttribute("data-tool-revealed-v319");
    revealedTool = button;
    revealedTool?.setAttribute("data-tool-revealed-v319", "");
  }

  function setPressed(id, active) {
    var button = byId(id);
    if (!button) return;
    button.classList.toggle("on", !!active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  }

  function setStatus({title, value = "", message, action = "", ready = true, dismiss = "해제"} = {}) {
    var box = byId("mapMeasureStatusV657");
    if (!box) return;
    box.hidden = !title;
    if (!title) return;
    byId("mapMeasureStatusTitleV657").textContent = title;
    var result = byId("mapMeasureStatusValueV657");
    result.textContent = value;
    result.hidden = !value;
    byId("mapMeasureStatusTextV657").textContent = message;
    var primary = byId("mapMeasureStatusCompleteV657");
    primary.textContent = action;
    primary.hidden = !action;
    primary.disabled = !ready;
    byId("mapMeasureStatusDismissV657").textContent = dismiss;
  }

  function formatDistance(meters) {
    var value = Number(meters) || 0;
    if (value >= 1000) {
      return (value / 1000).toLocaleString("ko-KR", {
        minimumFractionDigits: value < 10000 ? 2 : 1,
        maximumFractionDigits: 2
      }) + "km";
    }
    return Math.round(value).toLocaleString("ko-KR") + "m";
  }

  function clearPreview() {
    if (distancePreview) distancePreview.setMap(null);
    if (polygonPreview) polygonPreview.setMap(null);
    distancePreview = null;
    polygonPreview = null;
  }

  function removeMeasurementOverlays() {
    clearPreview();
    measurementOverlays.forEach(function (overlay) {
      if (overlay && typeof overlay.setMap === "function") overlay.setMap(null);
    });
    measurementOverlays = [];
    distancePoints = [];
    distanceLine = null;
    distanceLabel = null;
    polygonPoints = [];
    polygonDraftLine = null;
  }

  function finishToolMode(keepStatus) {
    var mapElement = byId("map");
    if (mapElement) mapElement.classList.remove("map-polygon-drawing-v661");
    toolMode = "";
    radiusMeters = 0;
    clearPreview();
    setPressed("mapDistanceBtn", false);
    setPressed("mapRadiusBtn", !!window.mapRadiusFilterV658);
    setPressed("mapPolygonBtn", !!window.mapPolygonFilterV661);
    if (!keepStatus) setStatus();
    window.syncMapQuickToolStateV657();
  }

  function hasMapMeasurement() {
    return !!(toolMode || distanceLine || window.mapRadiusFilterV658 || window.mapPolygonFilterV661);
  }

  function clearSpatialFiltersV661() {
    var hadSpatialFilter = !!window.mapRadiusFilterV658 || !!window.mapPolygonFilterV661;
    window.mapRadiusFilterV658 = null;
    window.mapPolygonFilterV661 = null;
    return hadSpatialFilter;
  }

  function closePopovers(exceptName) {
    [
      { name: "view", popover: "mapQuickPopoverView", button: "mapQuickViewBtn" },
      { name: "lists", popover: "mapQuickPopoverLists", button: "mapQuickListBtn" },
      { name: "radius", popover: "mapQuickPopoverRadius", button: "mapRadiusBtn" },
      { name: "measure", popover: "mapQuickPopoverMeasureV243", button: "mapMeasureBtnV243" },
      { name: "more", popover: "mapQuickPopoverMoreV249", button: "mapMoreBtnV249" }
    ].forEach(function (entry) {
      if (entry.name === exceptName) return;
      var popover = byId(entry.popover);
      var button = byId(entry.button);
      if (popover) popover.hidden = true;
      if (button) button.setAttribute("aria-expanded", "false");
    });
  }

  window.closeMapQuickPopoversV657 = function () {
    closePopovers("");
  };

  function positionOpenMapQuickPopover() {
    var rail = byId("mapQuickTools");
    var popover = rail?.querySelector(".map-quick-popover:not([hidden])");
    if (!popover) return;
    var railRect = rail.getBoundingClientRect();
    var top = Math.max(8, railRect.top + 8);
    var bottom = Math.min(window.innerHeight, railRect.bottom) - 8;
    popover.style.setProperty("--map-quick-popup-right", (window.innerWidth - railRect.left + 8) + "px");
    popover.style.setProperty("--map-quick-popup-width", Math.max(0, Math.floor(railRect.left - 16)) + "px");
    popover.style.setProperty("--map-quick-popup-height", Math.max(0, bottom - top) + "px");
    var trigger = popover.previousElementSibling.getBoundingClientRect();
    var height = popover.offsetHeight;
    var anchor = popover.id === "mapQuickPopoverMoreV249" ? trigger.bottom - height : trigger.top;
    popover.style.setProperty("--map-quick-popup-top", Math.max(top, Math.min(anchor, bottom - height)) + "px");
  }

  window.toggleMapQuickPopoverV657 = function (name, event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!isMapToolLayout() && name !== "more") return;

    if (name === "measure" && hasMapMeasurement()) {
      closePopovers("");
      window.clearMapMeasurementsV657();
      return;
    }

    if (name === "radius") {
      var radius = byId("mapQuickPopoverRadius");
      var radiusButton = byId("mapRadiusBtn");
      if (radius) {
        radius.hidden = !radius.hidden;
        if (radiusButton) radiusButton.setAttribute("aria-expanded", String(!radius.hidden));
        positionOpenMapQuickPopover();
      }
      return;
    }
    var ids = {
      view: ["mapQuickPopoverView", "mapQuickViewBtn"],
      lists: ["mapQuickPopoverLists", "mapQuickListBtn"],
      measure: ["mapQuickPopoverMeasureV243", "mapMeasureBtnV243"],
      more: ["mapQuickPopoverMoreV249", "mapMoreBtnV249"]
    };
    var target = ids[name];
    if (!target) return;
    var popover = byId(target[0]);
    var button = byId(target[1]);
    var willOpen = !!popover && popover.hidden;
    closePopovers(name);
    if (popover) popover.hidden = !willOpen;
    if (button) button.setAttribute("aria-expanded", willOpen ? "true" : "false");
    if (willOpen) positionOpenMapQuickPopover();
    if (name === "view" && willOpen) {
      requestAnimationFrame(function () {
        setTimeout(function () {
          if (popover.hidden) return;
          window.JSQueryListingsV152?.prepareAvailabilityV259?.();
        }, 0);
      });
    }
    window.syncMapQuickToolStateV657();
  };

  window.toggleMapQuickContractViewV657 = function (mode) {
    var current = window.doneOnly ? "only" : (window.hideDone ? "hide" : "all");
    var next = mode;
    if (mode === current) next = mode === "all" ? "hide" : "all";
    window.JSDesignReviewV261.view(next);
  };

  window.syncMapQuickToolStateV657 = function () {
    [
      ["mapQuickTodayBtn", Number(window.newListingDays || 0) === 1],
      ["mapQuickAllBtnV261", !window.hideDone && !window.doneOnly],
      ["mapQuickHideDoneBtn", !!window.hideDone],
      ["mapQuickDoneOnlyBtn", !!window.doneOnly]
    ].forEach(function (entry) {
      var button = byId(entry[0]);
      if (!button) return;
      button.classList.toggle("on", entry[1]);
      button.setAttribute("aria-checked", entry[1] ? "true" : "false");
    });

    var viewButton = byId("mapQuickViewBtn");
    if (viewButton) {
      var activeView = Number(window.newListingDays || 0) > 0 || !!window.hideDone || !!window.doneOnly;
      viewButton.classList.toggle("has-active-view-v243", activeView);
      viewButton.setAttribute("aria-label", activeView ? "보기, 매물 표시 설정 적용 중" : "보기");
    }
    var hasMeasurement = hasMapMeasurement();
    setPressed("mapMeasureBtnV243", hasMeasurement);
    var measureLabel = byId("mapMeasureBtnV243")?.querySelector("span");
    if (measureLabel) {
      var label = hasMeasurement ? "측정 해제" : "측정";
      if (measureLabel.textContent !== label) measureLabel.textContent = label;
    }
    setPressed("mapDistanceBtn", toolMode === "distance");
    setPressed("mapRadiusBtn", toolMode === "radius" || !!window.mapRadiusFilterV658);
    setPressed("mapPolygonBtn", toolMode === "polygon" || !!window.mapPolygonFilterV661);
    var polygonButton = byId("mapPolygonBtn");
    if (polygonButton) {
      var drawing = toolMode === "polygon";
      polygonButton.title = drawing
        ? "경계점 3개 이상 지정 후 영역 적용"
        : (window.mapPolygonFilterV661 ? "그린 영역 검색 해제" : "지도에 경계를 그려 내부 매물만 보기");
      polygonButton.setAttribute("aria-label", polygonButton.title);
    }
  };

  function syncSelectionActionGeometryV33() {
    var sidebar = byId("sidebar");
    if (!sidebar) return;
    var head = sidebar.querySelector(".map-list-panel-head-v1"), toolbar = byId("listToolbar");
    var headHeight = (head ? head.offsetHeight : 0) + "px";
    if (sidebar.style.getPropertyValue("--list-panel-head-height-v213") !== headHeight) sidebar.style.setProperty("--list-panel-head-height-v213", headHeight);
    var fixedHeight = (head ? head.offsetHeight : 0) + (toolbar ? toolbar.offsetHeight : 0);
    var fixedValue = fixedHeight + "px";
    if (sidebar.style.getPropertyValue("--list-fixed-controls-height-v33") !== fixedValue) sidebar.style.setProperty("--list-fixed-controls-height-v33", fixedValue);
    [["multiClusterPanelV207", "--multi-cluster-panel-height-v207"], ["selectionActionBar", "--selection-action-height-v33"], ["saleListLayoutV8", "--sale-layout-height-v33"]].forEach(function(entry) {
      var element = byId(entry[0]);
      var height = element && !element.hidden ? element.offsetHeight : 0;
      var value = height + "px";
      if (sidebar.style.getPropertyValue(entry[1]) !== value) sidebar.style.setProperty(entry[1], value);
    });
  }
  if (typeof ResizeObserver === "function") {
    var selectionGeometryObserverV33 = new ResizeObserver(syncSelectionActionGeometryV33);
    [document.querySelector(".map-list-panel-head-v1"), byId("listToolbar"), byId("multiClusterPanelV207"), byId("selectionActionBar"), byId("saleListLayoutV8")].forEach(function(element) {
      if (element) selectionGeometryObserverV33.observe(element);
    });
  }

  window.syncSelectionActionBarV657 = function (count) {
    var bar = byId("selectionActionBar");
    var counter = byId("selectionActionCount");
    var numericCount = Number(count) || 0;
    if (!bar || !counter) return;
    bar.hidden = numericCount < 1;
    if (bar.hidden && byId("selectionMoreV242")) byId("selectionMoreV242").open = false;
    counter.textContent = numericCount.toLocaleString("ko-KR") + "건 선택";
    syncSelectionActionGeometryV33();
  };

  function finishDistanceMeasurement() {
    if (!distanceLine) {
      window.clearMapMeasurementsV657();
      return;
    }
    finishToolMode(true);
    setStatus({title: "거리측정", value: "누적 " + formatDistance(distanceLine.getLength()), message: "측정 완료"});
  }

  window.completeMapMeasureV657 = function () {
    if (toolMode === "distance" && distanceLine) finishDistanceMeasurement();
    else if (toolMode === "polygon" && polygonPoints.length >= 3) finishPolygonSearchV661();
    else return;
    byId("mapMeasureStatusDismissV657")?.focus({preventScroll: true});
  };

  window.isMapMeasurementActiveV313 = function () { return !!toolMode; };

  window.dismissMapMeasureV657 = function () {
    window.clearMapMeasurementsV657();
    byId("mapMeasureBtnV243")?.focus({preventScroll: true});
  };

  window.toggleDistanceMeasureV657 = function () {
    if (!isMapToolLayout() || !window.map || !window.kakao) return;
    closePopovers("");
    if (typeof window.setMapRoadviewSelection === "function") {
      window.setMapRoadviewSelection(false);
    }
    if (toolMode === "distance") {
      finishDistanceMeasurement();
      return;
    }
    var hadSpatialFilter = clearSpatialFiltersV661();
    removeMeasurementOverlays();
    finishToolMode();
    if (hadSpatialFilter && typeof window.applyFilter === "function") window.applyFilter();
    toolMode = "distance";
    window.syncMapQuickToolStateV657();
    setStatus({title: "거리측정", message: "지도에서 이동 경로의 시작점을 누르세요.", dismiss: "취소"});
  };

  window.startRadiusMeasureV657 = function (meters) {
    if (!isMapToolLayout() || !window.map || !window.kakao) return;
    if (typeof window.setMapRoadviewSelection === "function") {
      window.setMapRoadviewSelection(false);
    }
    var hadSpatialFilter = clearSpatialFiltersV661();
    removeMeasurementOverlays();
    finishToolMode();
    if (hadSpatialFilter && typeof window.applyFilter === "function") window.applyFilter();
    toolMode = "radius";
    radiusMeters = Number(meters) || 0;
    closePopovers("");
    window.syncMapQuickToolStateV657();
    setStatus({title: "반경검색", value: "반경 " + formatDistance(radiusMeters),
      message: "지도에서 원의 중심을 누르세요.", dismiss: "취소"});
  };

  window.clearMapMeasurementsV657 = function (skipFilterRefresh) {
    var hadSpatialFilter = clearSpatialFiltersV661();
    removeMeasurementOverlays();
    finishToolMode(false);
    window.syncMapQuickToolStateV657();
    if (hadSpatialFilter && !skipFilterRefresh && typeof window.applyFilter === "function") {
      window.applyFilter();
    }
  };

  function addPolygonVertexV661(point, index) {
    var vertex = new kakao.maps.CustomOverlay({
      position: point,
      xAnchor: 0.5,
      yAnchor: 0.5,
      content: '<div class="map-polygon-vertex-v661' + (index === 0 ? " first" : "") + '"></div>'
    });
    vertex.setMap(map);
    measurementOverlays.push(vertex);
  }

  function updatePolygonDraftV661() {
    if (!polygonDraftLine) {
      polygonDraftLine = new kakao.maps.Polyline({
        path: polygonPoints,
        strokeWeight: 4,
        strokeColor: "#ff563f",
        strokeOpacity: 0.95,
        strokeStyle: "solid"
      });
      polygonDraftLine.setMap(map);
      measurementOverlays.push(polygonDraftLine);
    } else {
      polygonDraftLine.setPath(polygonPoints);
    }
  }

  function finishPolygonSearchV661() {
    if (polygonPoints.length < 3) {
      showPolygonDraftStatus();
      return;
    }
    clearPreview();
    if (polygonDraftLine) polygonDraftLine.setMap(null);
    var polygon = new kakao.maps.Polygon({
      path: polygonPoints,
      strokeWeight: 3,
      strokeColor: "#ff4f3a",
      strokeOpacity: 0.95,
      strokeStyle: "solid",
      fillColor: "#ff6b57",
      fillOpacity: 0.22
    });
    polygon.setMap(map);
    measurementOverlays.push(polygon);
    window.mapPolygonFilterV661 = {
      points: polygonPoints.map(function(point) {
        return { lat: point.getLat(), lng: point.getLng() };
      })
    };
    window.mapRadiusFilterV658 = null;
    finishToolMode(true);
    showSpatialResult("그리기", "영역 적용됨", "그린 영역");
  }

  function showPolygonDraftStatus() {
    var count = polygonPoints.length;
    var ready = count >= 3;
    setStatus({title: "그리기", value: "경계점 " + count + "개", action: "영역 적용", ready, dismiss: "취소",
      message: ready ? "경계점을 더 찍거나 영역을 적용하세요."
        : "지도에서 경계점을 " + (3 - count) + "개 더 찍으세요."});
  }

  function showSpatialResult(title, value, area) {
    var results = typeof window.applyFilter === "function" ? window.applyFilter() : null;
    var message = Array.isArray(results)
      ? area + " 안 매물 " + results.length.toLocaleString("ko-KR") + "개만 표시 중"
      : area + " 안의 매물로 범위를 제한합니다.";
    setStatus({title, value, message});
  }

  window.togglePolygonSearchV661 = function () {
    if (!isMapToolLayout() || !window.map || !window.kakao) return;
    closePopovers("");
    if (typeof window.setMapRoadviewSelection === "function") {
      window.setMapRoadviewSelection(false);
    }
    if (toolMode === "polygon") {
      finishPolygonSearchV661();
      return;
    }
    if (window.mapPolygonFilterV661) {
      window.clearMapMeasurementsV657();
      return;
    }
    var hadSpatialFilter = clearSpatialFiltersV661();
    removeMeasurementOverlays();
    finishToolMode();
    if (hadSpatialFilter && typeof window.applyFilter === "function") window.applyFilter();
    toolMode = "polygon";
    polygonPoints = [];
    var mapElement = byId("map");
    if (mapElement) mapElement.classList.add("map-polygon-drawing-v661");
    showPolygonDraftStatus();
    window.syncMapQuickToolStateV657();
  };

  function updateDistanceResult() {
    if (distancePoints.length < 2) return;
    if (!distanceLine) {
      distanceLine = new kakao.maps.Polyline({
        path: distancePoints,
        strokeWeight: 4,
        strokeColor: "#e53935",
        strokeOpacity: 0.9,
        strokeStyle: "solid"
      });
      distanceLine.setMap(map);
      measurementOverlays.push(distanceLine);
    } else {
      distanceLine.setPath(distancePoints);
    }

    var meters = distanceLine.getLength();
    var end = distancePoints[distancePoints.length - 1];
    var content = '<div class="map-measure-label-v657">' + formatDistance(meters) + "</div>";
    if (!distanceLabel) {
      distanceLabel = new kakao.maps.CustomOverlay({
        position: end,
        xAnchor: 0.5,
        yAnchor: 1.35,
        content: content
      });
      distanceLabel.setMap(map);
      measurementOverlays.push(distanceLabel);
    } else {
      distanceLabel.setPosition(end);
      distanceLabel.setContent(content);
    }
    setStatus({title: "거리측정", value: "누적 " + formatDistance(meters), action: "측정 끝내기",
      message: "경유점 " + distancePoints.length + "개 · 지점을 더 찍을 수 있습니다."});
  }

  function addRadiusResult(center) {
    var selectedRadius = radiusMeters;
    var circle = new kakao.maps.Circle({
      center: center,
      radius: selectedRadius,
      strokeWeight: 3,
      strokeColor: "#1769e8",
      strokeOpacity: 0.9,
      strokeStyle: "solid",
      fillColor: "#4c9aff",
      fillOpacity: 0.16
    });
    circle.setMap(map);
    measurementOverlays.push(circle);

    var label = new kakao.maps.CustomOverlay({
      position: center,
      xAnchor: 0.5,
      yAnchor: 0.5,
      content: '<div class="map-measure-label-v657 radius">' + formatDistance(selectedRadius) + "</div>"
    });
    label.setMap(map);
    measurementOverlays.push(label);
    window.mapRadiusFilterV658 = {
      lat: center.getLat(),
      lng: center.getLng(),
      meters: selectedRadius
    };
    finishToolMode(true);
    showSpatialResult("반경검색", "반경 " + formatDistance(selectedRadius), "원");
  }

  function handleMapClick(event) {
    if (!toolMode || !event || !event.latLng) return;
    if (toolMode === "radius") {
      addRadiusResult(event.latLng);
      return;
    }
    if (toolMode === "polygon") {
      polygonPoints.push(event.latLng);
      addPolygonVertexV661(event.latLng, polygonPoints.length - 1);
      updatePolygonDraftV661();
      showPolygonDraftStatus();
      return;
    }
    distancePoints.push(event.latLng);
    if (distancePoints.length === 1) {
      setStatus({title: "거리측정", value: "시작점 지정", message: "이동 경로의 다음 지점을 누르세요.", dismiss: "취소"});
      return;
    }
    updateDistanceResult();
  }

  function handleMapMouseMove(event) {
    if (toolMode === "polygon" && polygonPoints.length && event && event.latLng) {
      var polygonLastPoint = polygonPoints[polygonPoints.length - 1];
      if (!polygonPreview) {
        polygonPreview = new kakao.maps.Polyline({
          path: [polygonLastPoint, event.latLng],
          strokeWeight: 3,
          strokeColor: "#ff7a67",
          strokeOpacity: 0.75,
          strokeStyle: "shortdash"
        });
        polygonPreview.setMap(map);
      } else {
        polygonPreview.setPath([polygonLastPoint, event.latLng]);
      }
      return;
    }
    if (toolMode !== "distance" || !distancePoints.length || !event || !event.latLng) return;
    var lastPoint = distancePoints[distancePoints.length - 1];
    if (!distancePreview) {
      distancePreview = new kakao.maps.Polyline({
        path: [lastPoint, event.latLng],
        strokeWeight: 3,
        strokeColor: "#e53935",
        strokeOpacity: 0.65,
        strokeStyle: "shortdash"
      });
      distancePreview.setMap(map);
    } else {
      distancePreview.setPath([lastPoint, event.latLng]);
    }
  }

  function bindMapEvents() {
    if (!window.map || !window.kakao || !kakao.maps || !kakao.maps.event) {
      window.setTimeout(bindMapEvents, 100);
      return;
    }
    if (map.__quickToolsBoundV657) return;
    map.__quickToolsBoundV657 = true;
    kakao.maps.event.addListener(map, "click", handleMapClick);
    kakao.maps.event.addListener(map, "mousemove", handleMapMouseMove);
  }

  function syncMapQuickToolGeometryV659() {
    var root = document.documentElement;
    var sidebar = document.getElementById("sidebar");
    if (!root || !sidebar || !isDesktopToolLayout()) {
      if (root) root.style.removeProperty("--map-sidebar-width-v659");
      return;
    }
    if (root.classList.contains("js-map-list-closed-v1")) {
      root.style.setProperty("--map-sidebar-width-v659", "0px");
      positionOpenMapQuickPopover();
      return;
    }
    var sidebarLeft = sidebar.getBoundingClientRect().left;
    // On rotation the phone sidebar can still be hidden or full-width here.
    // Use the responsive CSS width until the desktop layout is measurable.
    if (sidebarLeft <= 0) {
      root.style.removeProperty("--map-sidebar-width-v659");
      return false;
    }
    var sidebarWidth = Math.max(0, window.innerWidth - sidebarLeft);
    root.style.setProperty("--map-sidebar-width-v659", Math.round(sidebarWidth) + "px");
    positionOpenMapQuickPopover();
  }
  window.syncMapQuickToolGeometryV659 = syncMapQuickToolGeometryV659;

  document.addEventListener("click", function (event) {
    if (event.target.closest("#mapQuickPopoverMoreV249 > button") || !event.target.closest("#mapQuickTools")) closePopovers("");
    if (!event.target.closest("#mapQuickTools")) revealMapTool(null);
    var more = byId("selectionMoreV242");
    if (more && !more.contains(event.target)) more.open = false;
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      revealMapTool(null);
      var openMenu = ["mapQuickPopoverRadius", "mapQuickPopoverMeasureV243", "mapQuickPopoverView", "mapQuickPopoverMoreV249"].find(function(id) { var menu = byId(id); return menu && !menu.hidden; });
      if (openMenu) {
        var focusId = openMenu === "mapQuickPopoverRadius" ? "mapRadiusBtn" : openMenu === "mapQuickPopoverView" ? "mapQuickViewBtn" : openMenu === "mapQuickPopoverMoreV249" ? "mapMoreBtnV249" : "mapMeasureBtnV243";
        if (openMenu === "mapQuickPopoverRadius") {
          byId(openMenu).hidden = true;
          byId(focusId).setAttribute("aria-expanded", "false");
          positionOpenMapQuickPopover();
        }
        else closePopovers("");
        byId(focusId).focus({preventScroll:true});
        event.preventDefault(); event.stopPropagation(); return;
      }
    }
    var more = byId("selectionMoreV242");
    if (event.key !== "Escape" || !more || !more.open) return;
    more.open = false;
    more.querySelector("summary").focus({preventScroll: true});
    event.preventDefault();
    event.stopPropagation();
  });

  window.addEventListener("resize", function () {
    if (syncMapQuickToolGeometryV659() === false) {
      window.requestAnimationFrame(syncMapQuickToolGeometryV659);
    }
    syncSelectionActionGeometryV33();
    if (!isMapToolLayout()) {
      closePopovers("");
      revealMapTool(null);
      window.clearMapMeasurementsV657();
    } else {
      positionOpenMapQuickPopover();
    }
  });
  var rail = byId("mapQuickTools");
  if (rail) {
    rail.setAttribute("data-foldable-tools-v319", "");
    rail.addEventListener("scroll", positionOpenMapQuickPopover, { passive: true });
    rail.addEventListener("click", function (event) {
      var button = event.target.closest(".map-quick-tool-btn");
      if (!button) return;
      if (button.hasAttribute("aria-expanded")) {
        revealMapTool(null);
      } else {
        closePopovers("");
        revealMapTool(button === revealedTool ? null : button);
      }
    }, true);
  }
  window.addEventListener("load", syncMapQuickToolGeometryV659);

  window.setTimeout(function () {
    bindMapEvents();
    syncMapQuickToolGeometryV659();
    window.syncMapQuickToolStateV657();
    window.syncSelectionActionBarV657((window.selectedPrintKeys || []).length);
  }, 0);
  window.setTimeout(syncMapQuickToolGeometryV659, 500);
})();
