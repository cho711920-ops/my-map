/* 기존 토지이음 조회(saleParcelFacts) 응답을 계산기 입력으로 바꾼다. 새 API나 인증키를 쓰지 않는다. */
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
      const facts = await readRegister(address).then(data => fromRegister(data, zones, known), () => null);
      if (facts) return facts;
      throw new Error("토지이음이 응답하지 않고 건축물대장에서도 용도지역을 찾지 못했습니다. 용도지역을 직접 선택하거나 잠시 후 땅 정보 조회를 다시 눌러 주세요.");
    }
  }

  global.JSBuildCapacityLookup = Object.freeze({ fromParcelFacts, fromRegister, lookup });
})(typeof window === "undefined" ? globalThis : window);
