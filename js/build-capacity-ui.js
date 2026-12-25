/* 신축 규모 계산 창. 메뉴를 누를 때 처음 만들어지고, 열기 전에는 DOM·네트워크를 건드리지 않는다.
 * JSBuildCapacity.open({ address, pnu, landAreaM2, zoning })  값은 모두 선택
 * JSBuildCapacity.open(preset, { host, advertised })  host 안에 배경을 막지 않는 창으로 연다.
 *   advertised: { landAreaM2, zoning } 공식 자료가 오기 전과 조회 실패 때 쓰는 광고 값
 * JSBuildCapacity.configure({ lookup })  lookup({address, pnu}, {signal}) => Promise<조회값>
 *   조회값: { address, landAreaM2, zoning, secondaryZoning, northSouthM, districtPlan, notices, eumUrl } */
(function () {
  "use strict";
  const core = window.JSBuildCapacityCore;
  let dialog = null;
  let box = null;
  let advertised = null;
  let touched = false;
  let form = null;
  let lookup = null;
  let request = null;
  let notes = [];
  let parcel = "";
  let filled = false;
  // 최신버전은 용도와 주차 방식을 땅에 맞춰 고른다. 직접 고른 값은 그대로 둔다.
  const automatic = document.documentElement.dataset.ui === "new";
  let fixed = {};

  const options = (list, first) => (first ? `<option value="">${first}</option>` : "") +
    list.map(value => `<option>${value}</option>`).join("");
  const number = (name, label, unit, placeholder = "") =>
    `<label class="bc-field"><span>${label}</span><span class="bc-unit"><input name="${name}" type="number" inputmode="decimal" min="0" step="any" placeholder="${placeholder}"><i>${unit}</i></span></label>`;
  const select = (name, label, list, first) =>
    `<label class="bc-field bc-pick"><span>${label}</span><select name="${name}">${options(list, first)}</select></label>`;
  // 상한을 넘겨 보이지 않도록 면적은 내림한다.
  const floor1 = value => (Math.floor(value * 10 + 1e-6) / 10).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
  const pyeong = value => floor1(value / core.m2PerPyeong) + "평";
  const percent = value => (value * 100).toFixed(1) + "%";

  function build() {
    const d = core.defaults;
    dialog = document.createElement("dialog");
    dialog.className = "bc-dialog";
    dialog.setAttribute("aria-labelledby", "bcTitle");
    dialog.innerHTML = `
      <header class="bc-head"><h2 id="bcTitle">신축 규모 계산</h2>
        <button type="button" class="bc-close" data-close aria-label="신축 규모 계산 닫기">×</button></header>
      <div class="bc-body">
        <form class="bc-form" novalidate>
          <div class="bc-address"><label class="bc-field"><span>주소</span><input name="address" type="text" autocomplete="off" placeholder="예: 괴정동 46-1"></label>
            <button type="button" class="bc-lookup" data-lookup hidden>땅 정보 조회</button>
            <a class="bc-eum" href="https://www.eum.go.kr" target="_blank" rel="noopener noreferrer">토지이음에서 확인</a></div>
          <p class="bc-status" data-status role="status" hidden></p>
          <div class="bc-grid">
            <div class="bc-land">${number("land", "토지면적", "")}
              <fieldset class="bc-seg"><legend>면적 단위</legend><label><input type="radio" name="unit" value="평" checked><span>평</span></label><label><input type="radio" name="unit" value="㎡"><span>㎡</span></label></fieldset></div>
            ${select("zone", "용도지역", core.zones, "선택하세요")}
            ${select("use", "건물 용도", core.uses)}
            ${select("park", "주차 방식", core.parking)}
          </div>
          <div class="bc-grid bc-sun" data-sun hidden>
            ${number("dep", "남북 길이", "m", "정사각형으로 가정")}
            ${number("nroad", "북쪽 도로 폭", "m", "없으면 비움")}
          </div>
          <details class="bc-more"><summary>세부 조건</summary><div class="bc-grid">
            ${number("wid", "동서 폭", "m", "자동")}
            ${select("road", "전면도로 위치", ["남쪽", "북쪽", "동쪽 또는 서쪽"])}
            ${select("nzone", "북쪽 땅의 용도지역", ["전용·일반주거지역", "그 외 지역"])}
            ${number("cut", "도로 후퇴 등 빠지는 면적", "㎡", "0")}
            ${number("h1", "1층 층고", "m", d.h1)}${number("h2", "2층부터 층고", "m", d.h2)}
            ${number("want", "희망 층당 면적", "㎡", "최대")}${number("unitA", "세대당 바닥면적", "㎡", d.unitA)}
            ${number("stall", "주차 1대당 면적", "㎡", d.stall)}${number("core", "계단·승강기 면적", "㎡", d.core)}
            ${number("minA", "한 층 최소 면적", "㎡", d.minA)}</div>
            <h3>지구단위계획 등 별도 제한</h3><div class="bc-grid">
            ${number("obcr", "건폐율", "%", "조례 기준")}${number("ofar", "용적률", "%", "조례 기준")}
            ${number("oh", "높이", "m", "없음")}${number("ofl", "층수", "층", "없음")}</div>
          </details>
        </form>
        <section class="bc-result" aria-live="polite" aria-label="계산 결과" data-result></section>
      </div>`;
    document.body.append(dialog);
    box = dialog;
    form = box.querySelector("form");
    form.addEventListener("input", event => {
      if (automatic && ["use", "park"].includes(event.target.name)) fixed[event.target.name] = event.target.value;
      else touched = true;
      if (event.target.name === "address") { cancel(); parcel = ""; advertised = null; if (filled) clearParcel(); }
      render();
    });
    form.addEventListener("submit", event => { event.preventDefault(); if (lookup) runLookup(); });
    box.querySelector("[data-close]").addEventListener("click", () => { if (box === dialog) dialog.close(); else box.dispatchEvent(new Event("bc-close")); });
    box.querySelector("[data-lookup]").addEventListener("click", runLookup);
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    // close 이벤트는 늦게 온다. 곧바로 다시 연 창의 조회까지 취소하지 않는다.
    dialog.addEventListener("close", () => { if (!dialog.open && box === dialog) cancel(); });
  }

  const values = () => Object.fromEntries(new FormData(form));
  function status(message) {
    const line = box.querySelector("[data-status]");
    line.textContent = message || "";
    line.hidden = !message;
  }
  function cancel() {
    if (request) request.abort();
    request = null;
    if (!box) return;
    box.querySelector("[data-lookup]").disabled = false;
    status("");
  }

  // 이전 땅의 값이 새 주소 결과처럼 남지 않게 비운다.
  function clearParcel() {
    filled = false;
    notes = [];
    for (const name of ["land", "zone", "dep", "wid", "nroad", "cut", "obcr", "ofar", "oh", "ofl"]) form.elements[name].value = "";
    box.querySelector(".bc-eum").href = "https://www.eum.go.kr";
  }

  function apply(data) {
    filled = true;
    const area = Number(data.landAreaM2);
    if (Number.isFinite(area) && area > 0) {
      form.elements.land.value = area;
      form.elements.unit.value = "㎡";
    }
    const zone = String(data.zoning || "").replace(/\s/g, "");
    if (zone) form.elements.zone.value = core.zones.includes(zone) ? zone : "";
    if (Number(data.northSouthM) > 0) form.elements.dep.value = data.northSouthM;
    if (/^https:\/\/www\.eum\.go\.kr\//.test(data.eumUrl || "")) box.querySelector(".bc-eum").href = data.eumUrl;
    if (zone && !core.zones.includes(zone)) notes.push(`조회된 용도지역 "${data.zoning}"은 계산표에 없습니다. 직접 선택해 주세요.`);
    if (data.secondaryZoning) notes.push(`땅이 두 용도지역에 걸쳐 있습니다(${data.secondaryZoning}). 이 결과를 그대로 쓰지 말고 구청에 확인하세요.`);
    notes.push(...(data.notices || []));
    if (data.districtPlan) notes.push("지구단위계획구역입니다. 고시문의 건폐율, 용적률, 높이, 층수를 세부 조건에 넣어야 합니다.");
  }

  async function runLookup() {
    const address = form.elements.address.value.trim();
    if (!address) { form.elements.address.focus(); return status("주소를 입력해 주세요."); }
    cancel();
    const current = request = new AbortController();
    const early = advertised;
    touched = false;
    if (!early) clearParcel();
    box.querySelector("[data-lookup]").disabled = true;
    status(early ? "광고에 적힌 값으로 먼저 계산했습니다. 토지이음 자료를 확인하고 있습니다." : "땅 정보를 조회하고 있습니다.");
    render();
    try {
      // 목록을 빠르게 넘기는 동안에는 지나친 매물까지 조회하지 않는다.
      if (early) await new Promise(done => setTimeout(done, 400));
      if (request !== current) return;
      const data = await lookup({ address, pnu: parcel, known: early }, { signal: current.signal });
      if (request !== current) return;
      if (early && touched) {
        status("직접 고친 값을 그대로 두었습니다. 토지이음 값으로 바꾸려면 땅 정보 조회를 눌러 주세요.");
        advertised = null;
        return finish();
      }
      if (early) clearParcel();
      apply(data || {});
      const told = Number(early?.landAreaM2), official = Number(data?.landAreaM2);
      if (told > 0 && official > 0 && Math.abs(told - official) > 1) notes.unshift(`광고 면적은 ${pyeong(told)}입니다. 이 지번의 공식 면적으로 계산했으니 여러 필지나 일부 지분인지 확인해 주세요.`);
      advertised = null;
      status(data?.message ? data.message : form.elements.land.value && form.elements.zone.value ? "면적과 용도지역을 불러왔습니다." : "일부 값을 찾지 못했습니다. 빈칸을 직접 입력해 주세요.");
    } catch (error) {
      if (request !== current) return;
      // 기존 조회 코드의 한국어 안내는 살리고 내부 오류 문구는 보이지 않게 한다.
      const reason = /^[가-힣]/.test(error?.message || "") ? error.message : "땅 정보를 조회하지 못했습니다.";
      status(reason + (early && form.elements.land.value ? " 광고에 적힌 값으로 계산한 결과입니다." : " 면적과 용도지역은 직접 입력할 수도 있습니다."));
    }
    finish();
  }
  function finish() {
    request = null;
    box.querySelector("[data-lookup]").disabled = false;
    render();
  }

  function render() {
    const input = values();
    box.querySelector("[data-sun]").hidden = !core.isResidential(input.zone);
    // 숨긴 칸의 값이 다른 용도지역 결과에 섞이지 않게 뺀다.
    if (!core.isResidential(input.zone)) { delete input.dep; delete input.nroad; }
    const choices = automatic && core.calculate(input).ok ? core.compare(input, fixed) : null;
    if (choices) for (const name of ["use", "park"]) form.elements[name].value = input[name] = choices.best[name];
    const out = box.querySelector("[data-result]");
    const result = core.calculate(input);
    out.replaceChildren();
    const add = (tag, className, text, parent = out) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      parent.append(node);
      return node;
    };
    if (!result.ok) {
      add("p", "bc-empty", result.message);
      notes.forEach(text => add("p", "bc-note", text));
      return;
    }
    const main = result.ordinance;
    const top = add("div", "bc-top");
    add("span", "", "최대 층수", top);
    add("strong", "", main.floorCount ? `${main.floorCount}층` : "불가", top);
    add("small", "", main.floorCount ? `${main.reason} 때문에 더 못 올립니다` : main.reason, top);
    const areas = add("dl", "bc-areas");
    [["건축면적", main.buildingArea], ["지상 연면적", main.totalArea]].forEach(([label, value]) => {
      const row = add("div", "", undefined, areas);
      add("dt", "", label, row);
      const cell = add("dd", "", undefined, row);
      add("b", "", pyeong(value), cell);
      add("span", "", floor1(value) + "㎡", cell);
    });
    const differs = result.revised.floorCount !== main.floorCount || Math.abs(result.revised.totalArea - main.totalArea) >= 1;
    if (differs) add("p", "bc-alt", `개정 건축법 일조 기준이면 ${result.revised.floorCount}층, 연면적 ${pyeong(result.revised.totalArea)}`);
    if (choices) drawChoices(choices, add);
    else if (main.reason === "주차대수 부족") {
      const other = core.calculate({ ...input, park: "지하·기계식 주차" }).ordinance;
      add("p", "bc-alt", `지하·기계식 주차로 바꾸면 ${other.floorCount}층, 연면적 ${pyeong(other.totalArea)}`);
    }
    const table = add("dl", "bc-table");
    const underground = main.availableParking === null;
    [["건폐율", `${percent(main.coverage)} / 한도 ${percent(result.limits.bcr)}`],
      ["용적률", `${percent(main.ratio)} / 한도 ${percent(result.limits.far)}`],
      ["건물 높이", `약 ${main.height.toFixed(1)}m`],
      ["필요 주차", `${main.requiredParking}대` + (underground ? " (지하·기계식)" : ` / 지상 가능 ${main.availableParking}대`)],
      ["조경면적", main.landscape ? floor1(main.landscape) + "㎡" : "대상 아님"],
      ["일조권", result.sunApplied ? "적용" : "해당 없음"]
    ].forEach(([label, value]) => {
      const row = add("div", "", undefined, table);
      add("dt", "", label, row);
      add("dd", "", value, row);
    });
    [...notes, ...result.warnings].forEach(text => add("p", "bc-note", text));
    add("p", "bc-foot", "대전시 기준 사전 검토용입니다. 반듯한 직사각형 땅으로 보고 계산하며, 최종 규모는 건축사와 구청 건축과에서 확정합니다.");
  }

  function drawChoices({ options, best }, add) {
    const list = add("div", "bc-compare"), chosen = fixed.use || fixed.park;
    const lead = add("p", "", chosen ? "직접 고른 방식입니다." : "지상 주차로 가장 넓게 지을 수 있는 방식을 골랐습니다.", list);
    const pick = next => { fixed = next; render(); box.querySelector('.bc-compare [aria-pressed="true"]')?.focus({ preventScroll: true }); };
    if (chosen) { const reset = add("button", "bc-auto", "자동으로 고르기", lead); reset.type = "button"; reset.addEventListener("click", () => pick({})); }
    for (const use of new Set(options.map(one => one.use))) {
      const group = add("div", "bc-ways", undefined, list);
      group.setAttribute("role", "group"); group.setAttribute("aria-label", use);
      add("b", "", use, group);
      for (const one of options.filter(item => item.use === use)) {
        const button = add("button", "", undefined, group);
        button.type = "button"; button.setAttribute("aria-pressed", String(one === best));
        add("span", "", { "1층 필로티 주차": "필로티 주차", "지하·기계식 주차": "지하·기계식" }[one.park] || "남은 땅 주차", button);
        add("strong", "", one.floorCount ? pyeong(one.totalArea) : "불가", button);
        add("small", "", (one.floorCount ? `${one.floorCount}층` : "") + (one.costly ? " 공사비 큼" : ""), button);
        button.addEventListener("click", () => pick({ use: one.use, park: one.park }));
      }
    }
  }

  function open(preset, { host, advertised: known } = {}) {
    if (!dialog) build();
    const next = host || dialog;
    if (next !== box) {
      if (dialog.open) dialog.close();
      next.append(...box.children);
      box = next;
    }
    const button = box.querySelector("[data-lookup]");
    button.hidden = !lookup;
    if (preset && Object.keys(preset).length) {
      cancel();
      form.reset();
      fixed = {};
      notes = [];
      parcel = String(preset.pnu || "");
      box.querySelector(".bc-eum").href = "https://www.eum.go.kr";
      form.elements.address.value = preset.address || "";
      apply(preset);
      advertised = known || null;
      if (advertised) {
        const zone = String(advertised.zoning || "").replace(/\s/g, "");
        apply({ landAreaM2: advertised.landAreaM2, zoning: core.zones.includes(zone) ? zone : "" });
      }
    }
    render();
    // 상세카드 옆 창은 저절로 열리므로 보고 있던 곳의 초점을 가져가지 않는다.
    if (!host) {
      if (!dialog.open) dialog.showModal();
      form.elements[form.elements.address.value ? "land" : "address"].focus();
    }
    // 매물 주소로 열면 바로 조회한다.
    if (lookup && preset?.address && (advertised || !form.elements.land.value)) runLookup();
  }

  window.JSBuildCapacity = Object.freeze({ open,
    configure(settings) { lookup = typeof settings?.lookup === "function" ? settings.lookup : null; } });
})();
