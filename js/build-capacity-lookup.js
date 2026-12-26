/* 토지이음 조회(saleParcelFacts) 응답을 계산기 입력으로 바꾼다. 토지이음이 멈추면 최신버전에서만 브이월드, 건축물대장 차례로 찾는다. */
(function (global) {
  "use strict";

  function fromParcelFacts(data, zones) {
    const items = (data.regulations || []).flatMap(group => group.items || []).map(item => String(item.label || "").replace(/\s+/g, ""));
    // "(접합)"은 이웃 땅의 지정이라 이 필지의 용도지역으로 세지 않는다.
    const own = items.filter(label => !/\((?:접합|접함)\)/.test(label));
    const found = [...new Set(own.map(label => zones.find(zone => label === zone || label.startsWith(zone + "("))).filter(Boolean))];
    const roads = items.filter(label => /^(?:광로|대로|중로|소로)/.test(label));
    const clean = label => label.replace(/<.*$/, "").replace(/\(접합\)|\(접함\)/g, "");
    const notices = [];
    const touching = roads.filter(label => /\((?:접합|접함)\)/.test(label)).map(clean);
    const crossing = roads.filter(label => /저촉/.test(label)).map(clean);
    // 북쪽 도로 폭은 일조권이 걸리는 전용·일반주거지역에서만 쓴다.
    if (touching.length && found.some(zone => /전용주거|일반주거/.test(zone))) {
      notices.push(`접한 계획도로: ${touching.join(", ")}. 북쪽에 있는 도로라면 북쪽 도로 폭에 넣어 주세요.`);
    }
    if (crossing.length) notices.push(`계획도로에 걸리는 땅입니다: ${crossing.join(", ")}. 걸리는 면적을 세부 조건의 빠지는 면적에 넣어 주세요.`);
    if (own.some(label => label.includes("가로구역별최고높이"))) notices.push("가로구역별 높이 제한이 있습니다. 제한 높이를 확인해 세부 조건에 넣어 주세요.");
    if (!data.regulationsComplete) notices.push("일부 규제 항목을 읽지 못했습니다. 토지이음 원문을 함께 확인해 주세요.");
    return {
      address: data.address, landAreaM2: data.areaM2,
      // 두 용도지역에 걸치면 임의로 하나를 고르지 않고 비워 둔다.
      zoning: found.length === 1 ? found[0] : "",
      secondaryZoning: found.length > 1 ? found.join(", ") : "",
      districtPlan: own.some(label => label.includes("지구단위계획구역")),
      notices, eumUrl: data.sourcePage
    };
  }

  /* 브이월드(국토교통부). 우리 서버에서는 접속이 막혀 브라우저가 직접 묻는다.
     받은 스크립트가 이 화면의 로그인·매물에 닿지 못하도록 격리한 빈 틀 안에서만 실행한다. */
  const coded = code => Object.assign(new Error("vworld"), { code });
  let vworldConfig = null;
  function readVworldConfig() {
    vworldConfig ||= global.fetch("/api/vworld-config", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(8000) })
      .then(async response => {
        const data = response.ok ? await response.json() : null;
        if (!data?.key) throw coded("KEY_" + response.status);
        return data;
      }).catch(error => { vworldConfig = null; throw error; });
    return vworldConfig;
  }
  async function askVworld(params) {
    const config = await readVworldConfig(), url = new URL("https://api.vworld.kr/req/data");
    Object.entries({ service: "data", version: "2.0", request: "GetFeature", format: "json", crs: "EPSG:4326", ...params, key: config.key, domain: config.domain, callback: "answer" })
      .forEach(([name, value]) => url.searchParams.set(name, value));
    const frame = document.createElement("iframe"), origin = JSON.stringify(global.location.origin);
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-scripts");
    const data = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(reject, coded("TIMEOUT")), 12000);
      function finish(done, value) { clearTimeout(timer); global.removeEventListener("message", receive); frame.remove(); done(value); }
      function receive(event) {
        if (event.source !== frame.contentWindow) return;
        if (event.data?.response) finish(resolve, event.data.response); else finish(reject, coded("NETWORK"));
      }
      global.addEventListener("message", receive);
      frame.srcdoc = "<script>function answer(d){parent.postMessage(d," + origin + ")}<\/script><script src=\"" + url.href.replace(/&/g, "&amp;") + "\" onerror=\"answer({})\"><\/script>";
      document.body.append(frame);
    });
    if (data.status === "NOT_FOUND") return { features: [], total: 0 };
    if (data.status !== "OK") throw coded(String(data.error?.code || "ERROR").replace(/[^A-Z0-9_]/gi, "").slice(0, 40));
    return { features: data.result?.featureCollection?.features || [], total: Number(data.record?.total) || 0 };
  }
  const polygons = geometry => geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
  const inRing = (x, y, ring) => ring.reduce((inside, [ax, ay], index) => {
    const [bx, by] = ring[(index || ring.length) - 1];
    return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !inside : inside;
  }, false);
  const contains = (shapes, x, y) => shapes.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some(hole => inRing(x, y, hole)));
  function boundsOf(shapes) {
    const points = shapes.flatMap(shape => shape[0]), xs = points.map(point => point[0]), ys = points.map(point => point[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const zoneName = feature => String(feature.properties?.uname || "").replace(/\s+/g, "");
  // 땅 안쪽에 고르게 찍은 점이 어느 용도지역에 드는지 센다. 두 지도의 선이 조금 어긋난 만큼(5%)은 걸친 것으로 보지 않는다.
  function zonesInside(parcel, features) {
    const [left, bottom, right, top] = boundsOf(parcel), areas = features.map(one => [zoneName(one), polygons(one.geometry)]);
    let points = [];
    for (const steps of [20, 60]) {
      points = [];
      for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
        const x = left + (right - left) * (i + .5) / steps, y = bottom + (top - bottom) * (j + .5) / steps;
        if (contains(parcel, x, y)) points.push([x, y]);
      }
      if (points.length >= 40) break;
    }
    const counts = new Map();
    points.forEach(([x, y]) => new Set(areas.filter(area => contains(area[1], x, y)).map(area => area[0])).forEach(name => counts.set(name, (counts.get(name) || 0) + 1)));
    return [...counts].filter(([, count]) => count >= points.length * .05).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }
  function fromVworld(names, zones, known) {
    // 계산표에 없는 이름이 섞이면 고르지 않는다.
    if (!names.length || names.some(name => !zones.includes(name))) return null;
    return {
      landAreaM2: Number(known?.landAreaM2) || null, zoning: names.length === 1 ? names[0] : "", secondaryZoning: names.length > 1 ? names.join(", ") : "",
      message: names.length === 1 ? "토지이음이 응답하지 않아 용도지역은 브이월드(국토교통부)에서 가져왔습니다." : "브이월드(국토교통부)에서 용도지역이 둘 이상 나왔습니다. 용도지역을 직접 골라 주세요.",
      notices: ["지구단위계획구역과 계획도로는 이번 조회에 들어 있지 않습니다. 계약 전에 토지이음에서 확인해 주세요."]
    };
  }
  async function readVworld(address) {
    const { pnu } = await global.JSParcelExternalLinksV1.resolve(address);
    const found = (await askVworld({ data: "LP_PA_CBND_BUBUN", attrFilter: "pnu:=:" + pnu, size: 10 })).features.filter(one => String(one.properties?.pnu) === pnu);
    const parcel = found.flatMap(one => polygons(one.geometry));
    if (!parcel.length) throw coded("NO_PARCEL");
    const area = { data: "LT_C_UQ111", geomFilter: "BOX(" + boundsOf(parcel).join(",") + ")", size: 100 };
    const near = await askVworld({ ...area, geometry: "false" }), names = [...new Set(near.features.map(zoneName))];
    if (near.total > 100) throw coded("TOO_MANY");
    // 둘레에 한 가지뿐이면 그대로 쓰고, 여럿일 때만 경계 모양까지 받아 가려낸다.
    return names.length < 2 ? names : zonesInside(parcel, (await askVworld(area)).features);
  }

  // 토지이음이 멈췄을 때 쓰는 같은 지번의 건축물대장. 계산표에 있는 이름이 하나일 때만 채운다.
  function fromRegister(data, zones, known) {
    const buildings = data.buildings || [];
    const names = buildings.flatMap(one => one.zones || []).map(zone => String(zone.name || zone.detail || "").replace(/\s+/g, ""));
    const found = [...new Set(names.filter(name => zones.includes(name)))];
    if (found.length !== 1) return null;
    const area = Number(known?.landAreaM2) || (buildings.length === 1 ? Number(buildings[0].siteArea) : 0) || null;
    return {
      landAreaM2: area, zoning: found[0], districtPlan: names.some(name => name.includes("지구단위계획구역")),
      message: "토지이음이 응답하지 않아 용도지역은 건축물대장에서 가져왔습니다.",
      notices: ["건축물대장의 용도지역은 지금과 다를 수 있습니다. 계약 전에 토지이음에서 다시 확인해 주세요."]
    };
  }
  async function readRegister(address) {
    const { pnu, address: lot } = await global.JSParcelExternalLinksV1.resolve(address);
    const url = new URL("/api/data", global.location.origin);
    const query = { action: "buildingRegister", mode: "full", sigunguCd: pnu.slice(0, 5), bjdongCd: pnu.slice(5, 10), platGbCd: pnu[10] === "2" ? "1" : "0", bun: pnu.slice(11, 15), ji: pnu.slice(15), address: lot };
    Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value));
    const response = await global.fetch(url, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(30000) });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("register");
    return data;
  }

  async function lookup({ address, known }) {
    const service = global.JSSalePublicReviewV6, zones = global.JSBuildCapacityCore.zones;
    if (!service || !service.landForComparison) throw new Error("토지이음 조회를 준비하지 못했습니다. 새로고침 후 다시 눌러 주세요.");
    try {
      return fromParcelFacts(await service.landForComparison({ address }), zones);
    } catch (error) {
      // 지번이 틀렸거나 광고에 용도지역이 있으면 다른 자료로 바꾸지 않는다.
      const down = error?.code === "source_unavailable" || error?.name === "TimeoutError";
      if (!down || global.document?.documentElement.dataset.ui !== "new" || zones.includes(String(known?.zoning || "").replace(/\s/g, ""))) throw error;
      let reason = "";
      const official = await readVworld(address).then(names => fromVworld(names, zones, known), problem => { reason = problem?.code || "ERROR"; return null; });
      if (official) return official;
      const facts = await readRegister(address).then(data => fromRegister(data, zones, known), () => null);
      if (facts) return facts;
      throw new Error("토지이음이 응답하지 않고 브이월드와 건축물대장에서도 용도지역을 찾지 못했습니다. 용도지역을 직접 선택하거나 잠시 후 땅 정보 조회를 다시 눌러 주세요." + (reason ? ` (브이월드: ${reason})` : ""));
    }
  }

  global.JSBuildCapacityLookup = Object.freeze({ fromParcelFacts, fromRegister, fromVworld, zonesInside, lookup });
})(typeof window === "undefined" ? globalThis : window);
