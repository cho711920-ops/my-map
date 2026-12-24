/* Loopback preview only. Never shipped: the build copies js/, not tests/.
 * A small flat map that implements the SDK surface used by this app, so the
 * real cluster, list and tool code can be operated without an external map. */
(function(global) {
  'use strict';
  var RADIUS = 6378137, listeners = new WeakMap();
  function mercator(lat, lng) {
    return {x: RADIUS * lng * Math.PI / 180, y: RADIUS * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))};
  }
  function LatLng(lat, lng) { this.lat = Number(lat); this.lng = Number(lng); }
  LatLng.prototype.getLat = function() { return this.lat; };
  LatLng.prototype.getLng = function() { return this.lng; };
  LatLng.prototype.equals = function(other) { return other && this.lat === other.lat && this.lng === other.lng; };
  function fromMercator(x, y) {
    return new LatLng((2 * Math.atan(Math.exp(y / RADIUS)) - Math.PI / 2) * 180 / Math.PI, x / RADIUS * 180 / Math.PI);
  }
  function Point(x, y) { this.x = x; this.y = y; }
  function Size(width, height) { this.width = width; this.height = height; }
  function LatLngBounds(sw, ne) { this.sw = sw || null; this.ne = ne || null; }
  LatLngBounds.prototype.extend = function(p) {
    this.sw = this.sw ? new LatLng(Math.min(this.sw.lat, p.lat), Math.min(this.sw.lng, p.lng)) : p;
    this.ne = this.ne ? new LatLng(Math.max(this.ne.lat, p.lat), Math.max(this.ne.lng, p.lng)) : p;
  };
  LatLngBounds.prototype.getSouthWest = function() { return this.sw; };
  LatLngBounds.prototype.getNorthEast = function() { return this.ne; };
  LatLngBounds.prototype.isEmpty = function() { return !this.sw; };
  LatLngBounds.prototype.contain = function(p) {
    return p.lat >= this.sw.lat && p.lat <= this.ne.lat && p.lng >= this.sw.lng && p.lng <= this.ne.lng;
  };
  var event = {
    addListener: function(target, type, handler) {
      var entry = listeners.get(target) || {}; listeners.set(target, entry);
      (entry[type] = entry[type] || []).push(handler);
    },
    removeListener: function(target, type, handler) {
      var entry = listeners.get(target) || {}; entry[type] = (entry[type] || []).filter(function(f) { return f !== handler; });
    },
    trigger: function(target, type, value) {
      ((listeners.get(target) || {})[type] || []).slice().forEach(function(handler) { handler(value); });
    }
  };

  function Map(container, options) {
    var self = this;
    this.node = container; this.center = options.center; this.level = options.level || 3; this.type = 1;
    this.overlays = new Set(); this.shapes = new Set();
    container.style.overflow = 'hidden'; container.style.touchAction = 'none';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    this.pane = document.createElement('div');
    this.pane.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    container.append(this.canvas, this.pane);
    var drag = null, pointers = {};
    container.addEventListener('pointerdown', function(e) {
      pointers[e.pointerId] = e;
      if (e.button || e.target.closest('button,a,input')) return;
      drag = {x: e.clientX, y: e.clientY, center: mercator(self.center.lat, self.center.lng), moved: false};
    });
    global.addEventListener('pointermove', function(e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!drag.moved) { drag.moved = true; event.trigger(self, 'dragstart'); }
      var scale = self.scale();
      self.center = fromMercator(drag.center.x - dx * scale, drag.center.y + dy * scale); self.draw();
      event.trigger(self, 'drag');
    });
    global.addEventListener('pointerup', function(e) {
      delete pointers[e.pointerId];
      if (!drag) return;
      var moved = drag.moved; drag = null;
      if (moved) { event.trigger(self, 'dragend'); event.trigger(self, 'center_changed'); self.idle(); }
    });
    container.addEventListener('click', function(e) {
      if (e.target !== self.canvas && e.target !== container) return;
      event.trigger(self, 'click', {latLng: self.at(e)});
    });
    container.addEventListener('contextmenu', function(e) {
      e.preventDefault(); event.trigger(self, 'rightclick', {latLng: self.at(e), point: new Point(e.offsetX, e.offsetY)});
    });
    container.addEventListener('mousemove', function(e) { event.trigger(self, 'mousemove', {latLng: self.at(e)}); });
    container.addEventListener('wheel', function(e) {
      e.preventDefault(); self.setLevel(self.level + (e.deltaY > 0 ? 1 : -1), {anchor: self.at(e)});
    }, {passive: false});
    new ResizeObserver(function() { self.draw(); }).observe(container);
    this.draw(); setTimeout(function() { event.trigger(self, 'tilesloaded'); self.idle(); }, 0);
  }
  Map.prototype = {
    scale: function() { return Math.pow(2, this.level - 3) / Math.cos(this.center.lat * Math.PI / 180); },
    at: function(e) {
      var box = this.node.getBoundingClientRect();
      return this.toCoords(new Point(e.clientX - box.left, e.clientY - box.top));
    },
    toPoint: function(position) {
      var c = mercator(this.center.lat, this.center.lng), p = mercator(position.getLat(), position.getLng()), s = this.scale();
      return new Point(this.node.clientWidth / 2 + (p.x - c.x) / s, this.node.clientHeight / 2 - (p.y - c.y) / s);
    },
    toCoords: function(point) {
      var c = mercator(this.center.lat, this.center.lng), s = this.scale();
      return fromMercator(c.x + (point.x - this.node.clientWidth / 2) * s, c.y - (point.y - this.node.clientHeight / 2) * s);
    },
    idle: function() { var self = this; clearTimeout(this.timer); this.timer = setTimeout(function() { event.trigger(self, 'idle'); }, 30); },
    getCenter: function() { return this.center; },
    setCenter: function(p) { this.center = p; this.draw(); event.trigger(this, 'center_changed'); this.idle(); },
    panTo: function(p) { this.setCenter(p instanceof LatLngBounds ? new LatLng((p.sw.lat + p.ne.lat) / 2, (p.sw.lng + p.ne.lng) / 2) : p); },
    panBy: function(x, y) { this.setCenter(this.toCoords(new Point(this.node.clientWidth / 2 + x, this.node.clientHeight / 2 + y))); },
    jump: function(p, level) { this.level = level; this.setCenter(p); event.trigger(this, 'zoom_changed'); },
    getLevel: function() { return this.level; },
    setLevel: function(level, options) {
      level = Math.max(1, Math.min(14, Math.round(level))); if (level === this.level) return;
      var anchor = options && options.anchor, before = anchor && this.toPoint(anchor);
      event.trigger(this, 'zoom_start'); this.level = level;
      if (anchor) {
        var after = this.toPoint(anchor);
        this.center = this.toCoords(new Point(this.node.clientWidth / 2 + after.x - before.x, this.node.clientHeight / 2 + after.y - before.y));
      }
      this.draw(); event.trigger(this, 'zoom_changed'); this.idle();
    },
    getBounds: function() {
      return new LatLngBounds(this.toCoords(new Point(0, this.node.clientHeight)), this.toCoords(new Point(this.node.clientWidth, 0)));
    },
    setBounds: function(bounds) {
      this.center = new LatLng((bounds.sw.lat + bounds.ne.lat) / 2, (bounds.sw.lng + bounds.ne.lng) / 2);
      for (this.level = 1; this.level < 14; this.level++) {
        var view = this.getBounds(); if (view.contain(bounds.sw) && view.contain(bounds.ne)) break;
      }
      this.draw(); event.trigger(this, 'zoom_changed'); this.idle();
    },
    relayout: function() { this.draw(); },
    getProjection: function() {
      var self = this;
      return {containerPointFromCoords: function(p) { return self.toPoint(p); }, pointFromCoords: function(p) { return self.toPoint(p); },
        coordsFromContainerPoint: function(p) { return self.toCoords(p); }, coordsFromPoint: function(p) { return self.toCoords(p); }};
    },
    getNode: function() { return this.node; },
    getMapTypeId: function() { return this.type; },
    setMapTypeId: function(type) { this.type = type; this.draw(); event.trigger(this, 'maptypeid_changed'); },
    addOverlayMapTypeId: function() {}, removeOverlayMapTypeId: function() {}, addControl: function() {}, removeControl: function() {},
    setDraggable: function() {}, setZoomable: function() {}, setCursor: function(value) { this.node.style.cursor = value || ''; },
    setMinLevel: function() {}, setMaxLevel: function() {}, setCopyrightPosition: function() {},
    draw: function() {
      var width = this.node.clientWidth, height = this.node.clientHeight; if (!width || !height) return;
      var ratio = global.devicePixelRatio || 1, canvas = this.canvas;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      }
      var g = canvas.getContext('2d'), self = this, satellite = this.type === 2 || this.type === 3;
      g.setTransform(ratio, 0, 0, ratio, 0, 0); g.fillStyle = satellite ? '#4d5b4b' : '#f3f3ee'; g.fillRect(0, 0, width, height);
      function line(points, size, color) {
        g.beginPath(); points.forEach(function(p, i) { var q = self.toPoint(new LatLng(p[0], p[1])); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
        g.lineWidth = size; g.strokeStyle = color; g.lineJoin = g.lineCap = 'round'; g.stroke();
      }
      var zoom = Math.max(1, 9 - this.level), step = this.level > 7 ? 0.02 : this.level > 5 ? 0.008 : this.level > 3 ? 0.002 : 0.0006;
      var view = this.getBounds(), road = satellite ? '#7d867a' : '#ffffff';
      for (var a = Math.floor(view.sw.lat / step) * step; a < view.ne.lat; a += step) line([[a, view.sw.lng], [a + step / 3, view.ne.lng]], 1.5, road);
      for (var o = Math.floor(view.sw.lng / step) * step; o < view.ne.lng; o += step) line([[view.sw.lat, o], [view.ne.lat, o + step / 3]], 1.5, road);
      line([[36.40, 127.40], [36.372, 127.392], [36.352, 127.401], [36.33, 127.405], [36.28, 127.44]], 5 * zoom, satellite ? '#40566b' : '#bcd7e8');
      line([[36.40, 127.33], [36.365, 127.352], [36.358, 127.385], [36.352, 127.401]], 3 * zoom, satellite ? '#40566b' : '#bcd7e8');
      line([[36.345, 127.28], [36.350, 127.385], [36.335, 127.45]], 2 * zoom, satellite ? '#a0a598' : '#ffe39a');
      line([[36.40, 127.375], [36.33, 127.385], [36.28, 127.39]], 2 * zoom, satellite ? '#a0a598' : '#ffe39a');
      this.shapes.forEach(function(shape) { shape.paint(g); });
      this.overlays.forEach(function(overlay) { overlay.place(); });
    }
  };

  function CustomOverlay(options) {
    this.options = options; this.node = document.createElement('div');
    this.node.style.cssText = 'position:absolute;pointer-events:auto;white-space:nowrap';
    this.position = options.position; this.setContent(options.content); this.setZIndex(options.zIndex || 0);
    if (options.map) this.setMap(options.map);
  }
  CustomOverlay.prototype = {
    place: function() {
      var p = this.map.toPoint(this.position), o = this.options;
      this.node.style.left = p.x + 'px'; this.node.style.top = p.y + 'px';
      this.node.style.transform = 'translate(' + -100 * (o.xAnchor == null ? .5 : o.xAnchor) + '%,' + -100 * (o.yAnchor == null ? .5 : o.yAnchor) + '%)';
    },
    setMap: function(map) {
      if (this.map) { this.map.overlays.delete(this); this.node.remove(); }
      this.map = map; if (map) { map.overlays.add(this); map.pane.append(this.node); this.place(); }
    },
    getMap: function() { return this.map; }, getPosition: function() { return this.position; },
    setPosition: function(p) { this.position = p; if (this.map) this.place(); },
    getContent: function() { return this.content; },
    setContent: function(content) { this.content = content; if (typeof content === 'string') this.node.innerHTML = content; else this.node.replaceChildren(content); },
    setZIndex: function(z) { this.node.style.zIndex = z; }, getZIndex: function() { return Number(this.node.style.zIndex); }, setVisible: function(v) { this.node.hidden = !v; }
  };
  function Marker(options) {
    var pin = document.createElement('i'); pin.style.cssText = 'display:block;width:16px;height:16px;border-radius:50%;background:#0d6b50;border:3px solid #fff;box-shadow:0 1px 4px #0006';
    CustomOverlay.call(this, Object.assign({}, options, {content: pin}));
  }
  Marker.prototype = Object.create(CustomOverlay.prototype);
  function MarkerImage() {}
  function shape(kind) {
    function Shape(options) { this.o = Object.assign({}, options); this.path = options.path || []; if (options.map) this.setMap(options.map); }
    Shape.prototype = {
      setMap: function(map) { if (this.map) { this.map.shapes.delete(this); this.map.draw(); } this.map = map; if (map) { map.shapes.add(this); map.draw(); } },
      getMap: function() { return this.map; },
      setPath: function(path) { this.path = path; if (this.map) this.map.draw(); }, getPath: function() { return this.path; },
      setOptions: function(o) { Object.assign(this.o, o); if (o.path) this.path = o.path; if (this.map) this.map.draw(); },
      setPosition: function(p) { this.o.center = p; if (this.map) this.map.draw(); }, getPosition: function() { return this.o.center; },
      setRadius: function(r) { this.o.radius = r; if (this.map) this.map.draw(); }, getRadius: function() { return this.o.radius; },
      getLength: function() {
        var sum = 0; for (var i = 1; i < this.path.length; i++) {
          var a = this.path[i - 1], b = this.path[i], k = Math.cos(a.lat * Math.PI / 180);
          sum += Math.hypot((b.lat - a.lat) * 111320, (b.lng - a.lng) * 111320 * k);
        } return sum;
      },
      getArea: function() { return 0; },
      paint: function(g) {
        var map = this.map, o = this.o; g.beginPath();
        if (kind === 'circle') { var c = map.toPoint(o.center); g.arc(c.x, c.y, o.radius / Math.pow(2, map.level - 3), 0, 7); }
        else {
          var path = Array.isArray(this.path[0]) ? this.path : [this.path];
          path.forEach(function(ring) { ring.forEach(function(p, i) { var q = map.toPoint(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (kind === 'polygon') g.closePath(); });
        }
        if (kind !== 'line' && o.fillColor) { g.globalAlpha = o.fillOpacity == null ? .2 : o.fillOpacity; g.fillStyle = o.fillColor; g.fill(); }
        g.globalAlpha = o.strokeOpacity == null ? 1 : o.strokeOpacity; g.lineWidth = o.strokeWeight || 2; g.strokeStyle = o.strokeColor || '#0d6b50'; g.stroke(); g.globalAlpha = 1;
      }
    };
    return Shape;
  }
  var STATUS = {OK: 'OK', ZERO_RESULT: 'ZERO_RESULT', ERROR: 'ERROR'};
  function empty() { var callback = arguments[arguments.length - 1]; var fn = Array.prototype.find.call(arguments, function(a) { return typeof a === 'function'; }) || callback; if (typeof fn === 'function') setTimeout(function() { fn([], STATUS.ZERO_RESULT, {}); }, 0); }
  // Every invented lot resolves to one invented parcel number near the city hall.
  var DONGS = ['괴정동', '탄방동', '둔산동', '월평동', '갈마동', '용문동', '도마동', '봉명동', '궁동', '장대동', '원신흥동', '은행동', '대흥동', '유천동', '용전동', '법동']; // Same order as server.mjs.
  function parcel(text) {
    var m = String(text).match(/([가-힣]+구)?\s*([가-힣0-9]+동)\s*(산\s*)?(\d+)(?:-(\d+))?/); if (!m) return null;
    var seed = Math.max(0, DONGS.indexOf(m[2]));
    var name = '대전 ' + (m[1] || '서구') + ' ' + m[2] + ' ' + (m[3] ? '산 ' : '') + m[4] + (m[5] ? '-' + m[5] : '');
    var address = {address_name: name, region_1depth_name: '대전', region_2depth_name: m[1] || '서구', region_3depth_name: m[2], b_code: '30170' + (101 + seed) + '00', h_code: '3017055500', mountain_yn: m[3] ? 'Y' : 'N', main_address_no: m[4], sub_address_no: m[5] || ''};
    return {address_name: name, address_type: 'REGION_ADDR', x: String(127.36 + (seed % 40) / 1000), y: String(36.335 + (Number(m[4]) % 30) / 1000), address: address, road_address: null};
  }
  function answer(row, done) { setTimeout(function() { done(row ? [row] : [], row ? STATUS.OK : STATUS.ZERO_RESULT, {}); }, 0); }
  function Geocoder() {} Geocoder.prototype = {
    addressSearch: function(text, done) { answer(parcel(text), done); },
    coord2Address: function(lng, lat, done) { answer(parcel('서구 괴정동 ' + (1 + Math.round(Math.abs(lat * 1e4)) % 400) + '-' + (1 + Math.round(Math.abs(lng * 1e4)) % 20)), done); },
    coord2RegionCode: empty, transCoord: empty};
  function Places() {} Places.prototype = {keywordSearch: empty, categorySearch: empty, setMap: function() {}};
  function Roadview(container) { this.node = container; container.textContent = '미리보기에는 실제 로드뷰가 없습니다.'; }
  Roadview.prototype = {setPanoId: function() {}, getPosition: function() { return new LatLng(36.35, 127.38); }, setViewpoint: function() {}, getViewpoint: function() { return {pan: 0, tilt: 0, zoom: 0}; }, relayout: function() {}, getProjection: function() { return {viewpointFromCoords: function() { return {pan: 0, tilt: 0, zoom: 0}; }}; }};
  function RoadviewClient() {} RoadviewClient.prototype = {getNearestPanoId: function(p, r, done) { setTimeout(function() { done(null); }, 0); }};
  global.kakao = {maps: {
    load: function(run) { setTimeout(run, 0); }, Map: Map, LatLng: LatLng, LatLngBounds: LatLngBounds, Point: Point, Size: Size, event: event,
    CustomOverlay: CustomOverlay, Marker: Marker, MarkerImage: MarkerImage, Polyline: shape('line'), Polygon: shape('polygon'), Circle: shape('circle'),
    MapTypeId: {ROADMAP: 1, SKYVIEW: 2, HYBRID: 3, ROADVIEW: 5, OVERLAY: 6, TRAFFIC: 7, TERRAIN: 8, USE_DISTRICT: 10},
    Roadview: Roadview, RoadviewClient: RoadviewClient, services: {Status: STATUS, Geocoder: Geocoder, Places: Places}
  }};
})(window);
