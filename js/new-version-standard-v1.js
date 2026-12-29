/* Standard price of a building (/new) by 국세청 고시 제2025-39호, in force since
 * 2026-01-01: 860,000원 × structure × use × place × what age leaves, for each ㎡
 * and cut to 1,000원. The register gives the floors, the official land price the
 * place. The adjustments of 제11조 are for inheritance and gifts only. The notice
 * changes every January: read the new one and change YEAR, NEW and the tables. */
(function(global) {
  'use strict';
  var YEAR = 2026, NEW = 860000;
  // 제7조 with the groups of 제10조 제3항: [words of the register, index, years it lasts].
  var STRUCTURES = [
    [/통나무/, 135, 50], [/철골철근|철골콘크리트|철골\(철골철근\)/, 110, 50], [/철근콘크리트|라멘|프리캐스트|프리케스트|석구조|석조/, 100, 50],
    [/경량철골/, 79, 30], [/조립식|판넬|패널/, 80, 30], [/철파이프|강파이프|컨테이너/, 59, 20], [/스틸하우스|ALC|에이엘씨/i, 100, 40], [/보강블록|보강콘크리트/, 95, 40],
    [/시멘트벽돌|세멘벽돌/, 90, 40], [/블록|블럭|부럭|브럭|부록|부로크|브로크/, 90, 30], [/연와|벽돌|조적/, 95, 40], [/세벽/, 90, 40], [/황토/, 90, 30], [/철골/, 95, 40], [/흙|토담|돌담|석회/, 60, 30], [/목구조|목조/, 100, 40]
  ];
  // 제8조. The words beside the class say more than the class itself.
  var USES = [
    [/지식산업|아파트형/, 115], [/아파트/, 110], [/오피스텔/, 135], [/호텔|콘도|펜션|생활숙박|생활형숙박/, 130], [/여인숙/, 100], [/여관|모텔|숙박/, 112],
    [/백화점/, 135], [/시장|공판장/, 85], [/무도장/, 140], [/유흥|카지노|위락/, 130], [/종합병원/, 125], [/병원|의료/, 110], [/장례/, 115], [/예식|공연|영화|극장|집회/, 115], [/전시|박물관|미술관/, 110],
    [/교회|성당|사찰|종교/, 100], [/수영장|골프장|스케이트/, 125], [/체육|운동/, 105], [/목욕|사우나|찜질/, 110], [/학원|교습/, 107], [/학교|교육|연수|연구|도서관/, 102], [/경로당|양로/, 85], [/노유자|어린이집|복지|아동/, 109], [/수련|유스호스텔/, 110],
    [/방송|통신/, 110], [/냉동공장/, 100], [/공장/, 78], [/냉동|냉장/, 105], [/창고|하역/, 75], [/주유|위험물|석유|가스/, 90], [/고물|폐기물|자원순환/, 80], [/자동차매매|운전학원/, 75], [/주차/, 60], [/세차|정비|차고|폐차|자동차/, 67], [/축사|가축/, 55], [/온실/, 50],
    [/주택|다가구|다세대|연립|기숙사/, 100], [/업무|사무|금융|은행/, 115], [/판매|상점|소매|점포/, 95]
  ];
  // 제9조: up to (not including) this 공시지가 of a ㎡, the index.
  var PLACES = [[2, 78], [3, 83], [5, 85], [7, 86], [10, 87], [13, 88], [15, 89], [18, 90], [20, 91], [30, 92], [35, 93], [50, 94], [65, 97], [80, 100], [100, 102], [120, 104], [160, 106], [200, 108], [250, 114], [300, 116], [350, 118], [400, 120], [450, 122],
    [500, 124], [550, 126], [600, 128], [700, 130], [800, 132], [900, 134], [1000, 137], [1500, 140], [2000, 143], [2500, 146], [3000, 149], [3500, 152], [4000, 155], [4500, 158], [5000, 161], [5500, 164], [6000, 167], [6500, 170], [7000, 173], [7500, 176], [8000, 179]];
  // These follow the main use of their building.
  var SHARED = /주차|계단|기계실|전기실|승강기|물탱크|보일러|대피|옥탑|화장실|복도|부속/;

  function text(value) { return String(value == null ? '' : value).replace(/\s+/g, ''); }
  function structure(code, other) {
    // The code says "벽돌구조"; the words beside it say which bricks.
    var name = text(code), words = text(other), bricks = /벽돌|블록|블럭/.test(name);
    function find(value) { return value && STRUCTURES.find(function(one) { return one[0].test(value); }); }
    var found = bricks && find(words.match(/시멘트벽돌|세멘벽돌|세벽|보강블록|시멘트블록|시멘트블럭|연와/) ? words : '') || find(name) || find(words);
    return found ? {index: found[1], years: found[2]} : null;
  }
  function useOf(main, other, building) {
    var own = text(main), words = text(other);
    // 근린생활시설 has 95 whatever is in it, but for a bath house and 풍속영업.
    if (/근린생활/.test(own + words)) return /목욕|사우나|찜질/.test(words) ? 110 : /단란주점|노래연습|안마시술|비디오물감상|청소년게임|일반게임/.test(words) ? 105 : 95;
    // An office or a class of a small shop building counts as one of its shops.
    if (/사무|학원|교습/.test(own) && /근린생활|주택/.test(text(building))) return 95;
    if (/단란주점/.test(own + words)) return 115;
    function find(value) { return value && USES.find(function(one) { return one[0].test(value); }); }
    // A store room beside a home or a shop goes with it.
    if (own && /창고/.test(words) && !/창고/.test(own)) words = '';
    return (find(words) || find(own) || [0, 95])[1];
  }
  function place(won) { return (PLACES.find(function(one) { return won < one[0] * 10000; }) || [0, 182])[1]; }
  function left(years, age) { return Math.max(.1, 1 - .9 * Math.max(0, age) / years); }
  function unit(build, use, won, age) { return Math.floor(Number((NEW * build.index * use * place(won) * left(build.years, age) / 1000000).toFixed(4)) / 1000) * 1000; }

  // The whole lot from its registers, in 만원; `missing` says what kept it from being worked out.
  function standard(buildings, won, year) {
    var own = buildings.filter(function(one) { return !/총괄/.test(one.registerType || ''); }), all = buildings.filter(function(one) { return /총괄/.test(one.registerType || ''); });
    var site = Math.max.apply(null, (all.length ? all : own).map(function(one) { return Number(one.siteArea) || 0; }).concat(0)), sum = 0, area = 0, built = [], missing = '';
    if (!own.length) missing = 'register';
    if (own.some(function(one) { return /집합/.test(one.registerType || ''); })) missing = 'unit';
    if (!missing) own.forEach(function(one) {
      var when = Number((/^(1[89]|20)\d{2}/.exec(text(one.approvalDate)) || [0])[0]), floors = (one.floors || []).filter(function(floor) { return Number(floor.area) > 0; });
      if (!floors.length && Number(one.totalArea) > 0) floors = [{area: one.totalArea, mainUse: one.mainUse, otherUse: one.otherUse}];
      if (!floors.length) { missing = missing || 'area'; return; }
      if (!when) { missing = missing || 'year'; return; }
      // Two buildings of a lot without names each carry the floors of both: only its own area counts.
      var whole = floors.reduce(function(all, floor) { return all + Number(floor.area); }, 0), part = Number(one.totalArea) > 0 && whole > one.totalArea * 1.02 ? one.totalArea / whole : 1, sizes = {}, main = 95, most = 0;
      floors.forEach(function(floor) { if (SHARED.test(text(floor.otherUse) || text(floor.mainUse))) return; var use = useOf(floor.mainUse, floor.otherUse, one.mainUse); sizes[use] = (sizes[use] || 0) + Number(floor.area); if (sizes[use] > most) { most = sizes[use]; main = use; } });
      if (!most) main = useOf(one.mainUse, one.otherUse);
      floors.forEach(function(floor) {
        var build = structure(floor.structure, floor.otherStructure) || structure(one.structure, one.otherStructure);
        if (!build) { missing = missing || 'structure'; return; }
        var size = Number(floor.area) * part, use = SHARED.test(text(floor.otherUse) || text(floor.mainUse)) ? main : useOf(floor.mainUse, floor.otherUse, one.mainUse);
        sum += unit(build, use, won, year - when) * size; area += size;
      });
      built.push(when);
    });
    return missing ? {missing: missing, site: site} : {base: Math.round(sum / 10000), area: area, site: site, built: built.sort()};
  }
  global.JSBuildingStandardV1 = {YEAR: YEAR, structure: structure, useOf: useOf, place: place, left: left, unit: unit, standard: standard};
})(typeof window === 'undefined' ? globalThis : window);
