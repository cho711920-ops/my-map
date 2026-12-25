/* 신축 규모 계산식. 화면·네트워크와 무관한 순수 계산만 담는다.
 * 기준: 대전광역시. 근거와 시행일은 구현지시서 5번 참고(확인일 2026-12-23).
 * 검산한 엑셀(건폐율_용적률_계산기.xlsx)과 같은 식이다. 식을 바꾸면 tests의 기준값과 대조할 것. */
(function (global) {
  "use strict";

  const RESIDENTIAL_NORTH = "전용·일반주거지역";
  const PARKING = { open: "1층 상가 + 남은 땅 주차", piloti: "1층 필로티 주차", underground: "지하·기계식 주차" };
  const M2_PER_PYEONG = 400 / 121;
  const NONE = 99;

  // 건폐율, 용적률, 구분, 정북 일조 적용, 층수 제한
  const ZONES = {
    "제1종전용주거지역": [0.5, 1, "주거", 1, NONE], "제2종전용주거지역": [0.4, 1.2, "주거", 1, NONE],
    "제1종일반주거지역": [0.6, 1.5, "주거", 1, 4], "제2종일반주거지역": [0.6, 2, "주거", 1, NONE],
    "제3종일반주거지역": [0.5, 2.5, "주거", 1, NONE], "준주거지역": [0.6, 4, "준주거", 0, NONE],
    "중심상업지역": [0.8, 13, "상업", 0, NONE], "일반상업지역": [0.7, 11, "상업", 0, NONE],
    "근린상업지역": [0.6, 7, "상업", 0, NONE], "유통상업지역": [0.7, 9, "상업", 0, NONE],
    "전용공업지역": [0.7, 3, "공업", 0, NONE], "일반공업지역": [0.7, 3.5, "공업", 0, NONE],
    "준공업지역": [0.7, 4, "공업", 0, NONE], "보전녹지지역": [0.2, 0.6, "녹지", 0, 4],
    "생산녹지지역": [0.2, 0.7, "녹지", 0, 4], "자연녹지지역": [0.2, 0.8, "녹지", 0, 4],
    "보전관리지역": [0.2, 0.6, "관리", 0, 4], "생산관리지역": [0.2, 0.7, "관리", 0, 4],
    "계획관리지역": [0.4, 0.8, "관리", 0, 4], "농림지역": [0.2, 0.7, "관리", 0, NONE],
    "자연환경보전지역": [0.2, 0.6, "관리", 0, NONE]
  };

  // per: 주차 1대당 ㎡, unit: 세대당 1대, road/side: 띄우기 m, from: 띄우기 적용 연면적 ㎡
  const base = { per: 134, unit: false, road: 0, side: 0, from: 0, apartment: false, floors: NONE,
    maxArea: Infinity, house: false, noSideInCommercial: false, checkInResidential: true };
  const USES = {
    "근린생활시설(상가)": { ...base, checkInResidential: false },
    "업무시설(사무실)": { ...base, per: 100 },
    "판매시설": { ...base, per: 100, road: 3, side: 1.5, from: 1000, noSideInCommercial: true },
    "일반숙박시설": { ...base },
    "의료시설(병원)": { ...base, per: 100 },
    "위락시설": { ...base, per: 67 },
    "다가구주택": { ...base, unit: true, side: 1, floors: 3, maxArea: 660, house: true, noSideInCommercial: true, checkInResidential: false },
    "다세대주택": { ...base, unit: true, road: 1, side: 2, apartment: true, floors: 4, maxArea: 660, house: true, checkInResidential: false },
    "오피스텔": { ...base, unit: true },
    "그 밖의 건축물": { ...base, per: 200 }
  };

  const DEFAULTS = { unit: "평", use: "근린생활시설(상가)", park: PARKING.open, dep: 0, wid: 0, road: "남쪽",
    nroad: 0, nzone: RESIDENTIAL_NORTH, cut: 0, h1: 4, h2: 3.3, want: 0, unitA: 60, stall: 30, core: 30,
    minA: 40, obcr: 0, ofar: 0, oh: 0, ofl: 0 };
  // 비우거나 0이면 결과가 부풀 수 있어 기본값으로 되돌리는 항목
  const POSITIVE = ["h1", "h2", "unitA", "stall", "core", "minA"];
  const NUMERIC = ["land", "dep", "wid", "nroad", "cut", "want", "obcr", "ofar", "oh", "ofl", ...POSITIVE];
  const round6 = value => Math.round(value * 1e6) / 1e6;

  function normalize(raw) {
    const input = { ...DEFAULTS };
    for (const [key, value] of Object.entries(raw || {})) {
      if (value !== undefined && value !== null && value !== "") input[key] = value;
    }
    for (const key of NUMERIC) {
      const value = Number(input[key]);
      input[key] = Number.isFinite(value) && value > 0 ? value : 0;
    }
    for (const key of POSITIVE) if (!input[key]) input[key] = DEFAULTS[key];
    return input;
  }

  function calculate(raw) {
    const input = normalize(raw);
    const zone = Object.hasOwn(ZONES, input.zone) ? ZONES[input.zone] : null;
    const use = Object.hasOwn(USES, input.use) ? USES[input.use] : null;
    if (!input.land) return { ok: false, field: "land", message: "토지면적을 입력해 주세요." };
    if (!zone) return { ok: false, field: "zone", message: "용도지역을 선택해 주세요." };
    if (!use) return { ok: false, field: "use", message: "건물 용도를 선택해 주세요." };
    if (!["평", "㎡"].includes(input.unit)) return { ok: false, field: "unit", message: "면적 단위를 선택해 주세요." };
    if (!Object.values(PARKING).includes(input.park)) return { ok: false, field: "park", message: "주차 방식을 선택해 주세요." };

    const [zoneBcr, zoneFar, group, sunZone, zoneFloors] = zone;
    const land = Math.max(0, input.land * (input.unit === "평" ? M2_PER_PYEONG : 1) - input.cut);
    if (!land) return { ok: false, field: "cut", message: "빠지는 면적이 토지면적보다 큽니다." };
    const bcr = input.obcr ? input.obcr / 100 : zoneBcr;
    const far = input.ofar ? input.ofar / 100 : zoneFar;
    const depth = input.dep || (input.wid ? land / input.wid : Math.sqrt(land));
    const width = input.wid || land / depth;
    const farArea = land * far;
    const piloti = input.park === PARKING.piloti;
    const underground = input.park === PARKING.underground;

    const spaced = farArea >= use.from;
    const roadGap = spaced ? use.road : 0;
    const useSide = group === "상업" && use.noSideInCommercial ? 0 : spaced ? use.side : 0;
    const sideGap = Math.max(0.5, input.zone.includes("전용주거") ? 1 : 0, useSide);
    const northGap = input.nroad > 0 || input.road === "북쪽" ? roadGap : sideGap;
    const southGap = input.road === "남쪽" ? roadGap : sideGap;
    const eastWestGap = input.road === "동쪽 또는 서쪽" ? roadGap + sideGap : 2 * sideGap;
    const usableWidth = Math.max(0, width - eastWestGap);

    const footprint = Math.min(land * bcr, input.want || Infinity);
    const minimum = Math.min(input.minA, footprint * 0.5);
    const sun = Boolean(sunZone) && input.nzone === RESIDENTIAL_NORTH;
    const roadRelief = input.nroad * (use.apartment ? 0.5 : 1);
    const floorLimit = Math.min(zoneFloors, use.floors + (piloti && use.house ? 1 : 0), input.ofl || NONE);
    const heightLimit = input.oh || Infinity;
    const areaCap = Math.min(farArea, use.maxArea);
    const areaPerCar = use.unit ? input.unitA : use.per;
    const landscaped = !(land < 200 || group === "녹지" || group === "관리" || (group === "상업" && land <= 500));

    const top = floor => input.h1 + (floor - 1) * input.h2;
    function possible(floor, revised) {
      const height = round6(top(floor));
      const sunGap = height <= 10 ? 1.5 : revised && height <= 17 ? 5 : top(floor) / 2;
      const north = Math.max(northGap, sun ? sunGap - roadRelief : 0);
      return Math.min(footprint, usableWidth * Math.max(0, depth - southGap - north));
    }
    function stack(cap, revised) {
      const floors = [];
      let used = 0;
      for (let floor = 1; floor <= 80; floor += 1) {
        const area = possible(floor, revised);
        if (!(area > 0) || area < minimum || round6(top(floor)) > heightLimit || floor > floorLimit || cap - used < 1) break;
        const own = floor === 1 && piloti ? Math.min(input.core, area) : area;
        const built = Math.min(own, cap - used);
        floors.push(built);
        used += built;
      }
      return { floors, total: floors.reduce((sum, value) => sum + value, 0) };
    }

    function scenario(revised) {
      const before = stack(areaCap, revised);
      const rate = land < 300 ? 0.05 : before.total >= 2000 ? 0.15 : before.total >= 1000 ? 0.1 : 0.05;
      const landscape = landscaped ? land * rate : 0;
      let stalls = null;
      let parkingCap = Infinity;
      if (!underground) {
        const open = Math.max(0, land - landscape - (piloti ? input.core : before.floors[0] || 0));
        stalls = Math.floor(open / input.stall);
        parkingCap = use.unit ? stalls * areaPerCar : stalls === 0 ? 0.99 * areaPerCar : (stalls + 0.49) * areaPerCar;
      }
      const cap = Math.min(areaCap, parkingCap);
      const { floors, total } = stack(cap, revised);
      const count = floors.length;
      const required = use.unit ? Math.ceil(round6(total / areaPerCar)) : total < areaPerCar ? 0 : Math.round(total / areaPerCar);
      let reason;
      if (!count) reason = "지을 수 없음: 입력 확인";
      else if (count >= floorLimit) reason = "층수 제한";
      else if (count === 80) reason = "계산 범위 80층 도달";
      else if (round6(top(count + 1)) > heightLimit) reason = "높이 제한";
      else if (cap - total < 1) reason = parkingCap < areaCap ? "주차대수 부족" : areaCap < farArea ? "주택 660㎡ 제한" : "용적률 한도";
      else reason = sun ? "일조권 사선" : "땅 폭·띄우기 거리";
      const buildingArea = Math.max(0, ...floors);
      return { buildingArea, totalArea: total, floorCount: count, height: count ? top(count) : 0,
        coverage: buildingArea / land, ratio: total / land, requiredParking: required, availableParking: stalls,
        landscape, reason, floors };
    }

    const ordinance = scenario(false);
    const revised = scenario(true);
    const warnings = [];
    if (ordinance.floorCount !== revised.floorCount || Math.abs(ordinance.totalArea - revised.totalArea) >= 1) {
      warnings.push("일조 기준에 따라 결과가 다릅니다. 어느 기준으로 허가되는지 구청 건축과에 확인하세요.");
    }
    if (input.dep && input.wid && Math.abs(input.dep * input.wid - land) > land * 0.1) {
      warnings.push("가로×세로가 토지면적과 10% 넘게 차이 납니다. 길이를 확인하세요.");
    } else if (!input.dep && !input.wid && sun) {
      warnings.push("땅을 정사각형으로 가정했습니다. 남북 길이를 넣으면 일조권 계산이 정확해집니다.");
    }
    if (input.road === "북쪽" && !input.nroad) warnings.push("전면도로가 북쪽이면 북쪽 도로 폭도 넣어 주세요.");
    if (group === "주거" && use.checkInResidential) {
      warnings.push("주거지역에서는 이 용도가 금지되거나 규모가 제한될 수 있습니다. 토지이음에서 허용 여부를 확인하세요.");
    } else if (group === "상업" && (use.house || use.unit)) {
      warnings.push("상업지역의 주거 복합 건물은 용적률이 더 낮을 수 있습니다.");
    } else if (["녹지", "관리", "공업"].includes(group)) {
      warnings.push("이 용도지역은 지을 수 있는 건물 종류가 제한됩니다. 토지이음에서 확인하세요.");
    }
    if (ordinance.floorCount >= 6 && ordinance.totalArea >= 2000) warnings.push("6층 이상이고 연면적 2,000㎡ 이상이면 승강기를 설치해야 합니다.");
    if (input.use === "다가구주택" && ordinance.requiredParking > 19) warnings.push("다가구주택은 19세대까지만 가능합니다.");
    if (ordinance.totalArea >= 5000 && ["판매시설", "업무시설(사무실)", "일반숙박시설", "의료시설(병원)"].includes(input.use)) {
      warnings.push("연면적 5,000㎡ 이상은 공개공지가 필요할 수 있습니다.");
    }
    return { ok: true, landArea: land, limits: { bcr, far, buildingArea: land * bcr, totalArea: farArea }, sunApplied: sun, ordinance, revised, warnings };
  }

  // 땅에 맞는 용도와 주차 방식을 비교한다. 주거지역은 다가구주택도 함께 본다.
  // 지하·기계식 주차는 공사비가 커서 비교에만 넣고 저절로 고르지는 않는다.
  function compare(raw, fixed = {}) {
    const zone = Object.hasOwn(ZONES, raw.zone) ? ZONES[raw.zone] : null;
    const uses = [DEFAULTS.use, ...(zone && ["주거", "준주거"].includes(zone[2]) ? ["다가구주택"] : [])];
    if (fixed.use && !uses.includes(fixed.use)) uses.splice(0, uses.length, fixed.use);
    const options = uses.flatMap(use => Object.values(PARKING).map(park => {
      const result = calculate({ ...raw, use, park });
      return { use, park, costly: park === PARKING.underground, floorCount: result.ok ? result.ordinance.floorCount : 0, totalArea: result.ok ? result.ordinance.totalArea : 0 };
    }));
    const open = options.filter(one => (!fixed.use || one.use === fixed.use) && (fixed.park ? one.park === fixed.park : !one.costly));
    // 차이가 1㎡도 안 되면 앞에 있는 단순한 방식을 둔다.
    const best = open.reduce((top, one) => one.totalArea >= top.totalArea + 1 ? one : top);
    return { options, best };
  }

  global.JSBuildCapacityCore = Object.freeze({ calculate, compare, zones: Object.keys(ZONES), uses: Object.keys(USES),
    parking: Object.values(PARKING), defaults: Object.freeze({ ...DEFAULTS }), m2PerPyeong: M2_PER_PYEONG,
    isResidential: zone => Object.hasOwn(ZONES, zone) && ZONES[zone][3] === 1 });
})(typeof window === "undefined" ? globalThis : window);
