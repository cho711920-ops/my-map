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

  async function lookup({ address }) {
    const service = global.JSSalePublicReviewV6;
    if (!service || !service.landForComparison) throw new Error("토지이음 조회를 준비하지 못했습니다. 새로고침 후 다시 눌러 주세요.");
    return fromParcelFacts(await service.landForComparison({ address }), global.JSBuildCapacityCore.zones);
  }

  global.JSBuildCapacityLookup = Object.freeze({ fromParcelFacts, lookup });
})(typeof window === "undefined" ? globalThis : window);
