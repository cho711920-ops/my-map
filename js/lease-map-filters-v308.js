(function (global) {
  "use strict";
  const leaseFields = [
    {key:"Deposit", label:"보증금", unit:"만원", limit:20000, step:500, shortcuts:[500,1000,1500,2000,3000]},
    {key:"Rent", label:"월세", unit:"만원", limit:400, step:5, shortcuts:[50,60,70,80,100]},
    {key:"Area", label:"면적", unit:"평", limit:100, step:1, minimum:true, shortcuts:[10,15,20,30,100]},
    {key:"Floor", label:"층수", unit:"층", limit:6, step:1, shortcuts:["지하층만","1층만","2층 이상"]}
  ];
  // The map controls write the existing detailed-filter inputs, in the units
  // understood by both the local catalog and the server (만원, 평, %).
  const salePrice = {
    key:"salePrice", label:"매매가", unit:"억", limit:1000000, step:1,
    stops:[0,0.5,1,1.5,2,2.5,3,3.5,4,4.5,5,6,7,8,9,10,12,15,18,20,25,30,35,40,45,50,60,70,80,90,100].map(n=>n*10000),
    ticks:[0,30000,100000,300000,1000000], shortcuts:[30000,50000,100000,200000,300000]
  };
  const buildingFields = [
    salePrice,
    {key:"saleCategoryFilter", label:"건물 구분", choices:["building","mixed_house","commercial","multifamily"]},
    {key:"saleLand", label:"대지면적", unit:"평", limit:400, step:5, minimum:true, shortcuts:[30,50,100,150,200]},
    {key:"saleGross", label:"연면적", unit:"평", limit:1000, step:10, minimum:true, shortcuts:[50,100,200,300,500]},
    {key:"saleYield", label:"수익률", unit:"%", limit:12, step:0.1, minimum:true, shortcuts:[3,4,5,6,7]}
  ];
  const landFields = [
    {...salePrice, shortcuts:[10000,30000,50000,100000,200000]},
    {key:"saleLand", label:"토지면적", unit:"평", limit:2000, step:10, minimum:true, shortcuts:[50,100,200,300,500], full:[50,100,150,200,300,500,1000,1500]},
    {key:"saleUnitPrice", label:"평당가", unit:"만원", limit:2000, step:10, shortcuts:[100,200,300,500,1000]},
    {key:"saleLandUseFilter", label:"지목", choices:["대","전","답","임야"]},
    {key:"saleZoningFilter", label:"용도지역", choices:["일반주거","준주거","일반상업","자연녹지"], text:true}
  ];
  const panelId = "leaseMapFilterPanelV308";
  const basement = "-0.5";
  const fullShortcuts = {
    Deposit: [500,1000,1500,2000,3000,5000,7000,10000],
    Rent: [30,50,60,70,80,100,150,200],
    Area: [5,10,15,20,30,40,50,100],
    Floor: ["지하만","1층만","1층 이상"],
    salePrice: [10000,30000,50000,100000,150000,200000,300000,500000],
    saleLand: [30,50,80,100,150,200,300,400],
    saleGross: [50,100,150,200,300,400,500,700],
    saleYield: [2,3,4,5,6,7,8,10],
    saleUnitPrice: [50,100,200,300,500,700,1000,1500]
  };
  const floorShortcuts = {
    "지하만": ["",basement],
    "지하층만": ["",basement],
    "1층만": ["1","1"],
    "1층 이상": ["1",""],
    "2층 이상": ["2",""]
  };
  const depositStops = [0,500,1000,1500,2000,2500,3000,3500,4000,4500,5000,7500,10000,12500,15000,17500,20000];
  const sides = ["min","max"];
  const sideLabel = side => side==="min"?"최소":"최대";
  const format = value => Number(value).toLocaleString("ko-KR", {maximumFractionDigits:2});
  const currentMode = () => global.JSListingTradeV1?.getMode?.() || "lease";
  function inputId(field, side) {
    if(field.choices)return field.key;
    if(field.key==="salePrice")return side+"Deposit";
    if(field.key.startsWith("sale"))return field.key+(side==="min"?"Min":"Max");
    return side+field.key;
  }
  const inputFor = (field, side) => document.getElementById(inputId(field,side));
  const rangeOf = field => ["min","max"].map(side => inputFor(field,side)?.value.replace(/,/g,"").trim() || "");
  // Direct entry defaults to 억. Keep the fractional part exact down to 1만원.
  function parseSalePrice(text) {
    if (typeof text !== 'string') return null;
    const s = text.trim();
    if (s === '') return '';
    if (s.length > 48) return null;
    const n = '(\\d{1,3}(?:,\\d{3})+|\\d+)';
    const num = (v) => BigInt(v.replace(/,/g, ''));
    let m;
    let total;
    if ((m = s.match(new RegExp(`^${n}(?:\\.(\\d+))?\\s*(억원?)?$`)))) {
      const ip = num(m[1]);
      const fr = (m[2] || '').replace(/0+$/, '');
      if (fr.length > 4) return null;
      if (!m[3] && ip >= 10000n) return null; // 단위 없는 큰 값은 만원 명시 필요
      total = ip * 10000n + BigInt(fr.padEnd(4, '0'));
    } else if ((m = s.match(new RegExp(`^${n}\\s*만원?$`)))) {
      total = num(m[1]);
    } else if ((m = s.match(new RegExp(`^${n}\\s*억원?\\s*${n}\\s*만원?$`)))) {
      const man = num(m[2]);
      if (man >= 10000n) return null;
      total = num(m[1]) * 10000n + man;
    } else {
      return null;
    }
    return total > BigInt(Number.MAX_SAFE_INTEGER) ? null : total.toString();
  }
  function readEntry(field,raw) {
    return field.key==="salePrice"?parseSalePrice(raw):raw.replace(/,/g,"").trim();
  }
  function editValue(field,value) {
    if(field.key!=="salePrice"||!value)return value;
    const price=Number(value);
    return price>=100000000?value+"만":String(price/10000);
  }
  function amount(field, value, compact = false) {
    if(field.key==="salePrice")return Number(value)/10000+"억";
    if(field.key==="Floor" && Number(value)<0) return "지하 " + format(Math.abs(Number(value))) + "층";
    if(compact && field.unit==="만원") {
      const number=Number(value);
      if(number>=10000 && number%1000===0) return format(number/10000)+"억";
      if(number>=1000 && number<10000 && number%1000===0) return format(number/1000)+"천만";
      return format(number)+"만";
    }
    return format(value)+field.unit;
  }
  function summary(field, range, compact = false) {
    const [low, high] = range;
    if(!low && !high) return "전체";
    if(field.key==="Floor") {
      if(!low&&high===basement)return "지하층만";
      if(low==="1"&&high==="1")return "1층만";
      if(low==="1"&&!high)return "1층 이상";
      if(low==="2"&&!high)return "2층 이상";
    }
    if(low&&high)return Number(low)===Number(high)?amount(field,low,compact):amount(field,low,compact)+"~"+amount(field,high,compact);
    if(compact)return low?amount(field,low,true)+"~":"~"+amount(field,high,true);
    return low?amount(field,low)+" 이상":amount(field,high)+" 이하";
  }
  function bounds(field,option) {
    if(field.key==="Floor")return floorShortcuts[option];
    const value=String(option);
    return field.minimum?[value,""]:["",value];
  }
  function validRange(field,range) {
    return range.every(value=>value===""||/^-?\d+(?:\.\d+)?$/.test(value)&&Number.isFinite(Number(value))&&
      (field.key==="Floor"||Number(value)>=0)) && !(range[0]&&range[1]&&Number(range[0])>Number(range[1]));
  }
  function stopPosition(stops,value) {
    return stops.reduce((best,stop,index)=>
      Math.abs(stop-value)<Math.abs(stops[best]-value)?index:best,0);
  }
  function shortcutLabel(field,value,whole) {
    if(typeof value!=="number")return value;
    if(field.key.startsWith("sale"))return field.key==="saleUnitPrice"?format(value)+"만":amount(field,value);
    if(whole&&value===10000)return "1억";
    return format(value)+(field.key==="Area"?"평":"만");
  }

  function init() {
    let fields=leaseFields, mode;
    const byKey = key => fields.find(field => field.key === key);
    const root=document.getElementById("leaseMapFiltersV308");
    if(!root||root.dataset.bound||!inputFor(fields[0],"min"))return;
    root.dataset.bound="true";
    const panel=document.createElement("section");
    panel.id=panelId;
    panel.className="lease-filter-panel-v308";
    panel.role="dialog";
    panel.hidden=true;
    const tools=document.createElement("div");
    tools.className="lease-filter-tools-v308";
    function renderTools() {
      tools.setAttribute("role","group");
      tools.setAttribute("aria-label",(global.JSListingTradeV1?.modeLabel?.()||"상가임대")+" 지도 필터");
      tools.innerHTML=[{key:"all",label:"전체"},...fields].map(field=>`<button type="button" data-lease-open="${field.key}" aria-expanded="false" aria-controls="${panelId}"><span>${field.label}</span><small hidden></small></button>`).join("")
        + '<button type="button" data-lease-reset aria-label="전체 초기화" title="전체 초기화">'
        + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.8 9A8 8 0 1 1 5 15.5M4.8 4.8V9H9"></path></svg></button>';
    }
    root.append(tools,panel);
    new ResizeObserver(([entry])=>{
      if(entry.contentRect.height)root.parentElement.style.setProperty("--lease-filter-toolbar-height",entry.contentRect.height+"px");
    }).observe(tools);
    let opened=null, direct=null, queued=false, pending=new Map(), applyWhenReady=false;

    function valuesFor(field) {
      return rangeOf(field).map((value,index)=>pending.get(inputId(field,sides[index])) ?? value);
    }
    function open(key) {
      opened=key;
      direct=null;
      panel.hidden=false;
      renderPanel();
      syncButtons();
      focusRange(byKey(key) || fields[0]);
    }
    function focusRange(field, side) {
      if(field.choices){
        panel.querySelector(field.text?"[data-choice]":"[data-choice-input]")?.focus({preventScroll:true});
        return;
      }
      const thumb = side || (field.minimum || field.key === "Floor" ? "min" : "max");
      panel.querySelector(`[data-lease-field="${field.key}"] [data-side="${thumb}"]`)?.focus({preventScroll:true});
    }
    function close(restoreFocus=false) {
      const origin=tools.querySelector('[data-lease-open="'+opened+'"]');
      if(pending.size)commit(true);
      panel.hidden=true;
      opened=null;
      direct=null;
      syncButtons();
      if(restoreFocus)origin?.focus({preventScroll:true});
    }
    function syncButtons() {
      for(const button of tools.querySelectorAll("[data-lease-open]")){
        const key=button.dataset.leaseOpen, field=byKey(key);
        button.setAttribute("aria-expanded",String(opened===key));
        if(!field)continue;
        const source=field.choices&&inputFor(field);
        const range=field.choices?[]:rangeOf(field);
        const choice=field.choices&&source?.value?(source.selectedOptions?.[0]?.textContent||source.value):"";
        const applied=!!choice||range.some(Boolean);
        button.classList.toggle("is-applied",applied);
        const badge=button.querySelector("small");
        badge.hidden=!applied;
        badge.textContent=applied?choice||summary(field,range,true):"";
        button.setAttribute("aria-label",applied?field.label+" "+(choice||summary(field,range)):field.label);
      }
    }
    function choiceMarkup(field) {
      const control=field.text
        ? '<input type="text" placeholder="예: 계획관리" autocomplete="off" enterkeyhint="done" aria-label="용도지역 직접입력" data-choice-input><button type="button" data-zone-apply>적용</button>'
        : `<select data-choice-input aria-label="${field.label} 선택"></select>`;
      return `<section class="lease-filter-range-v308 sale-filter-choice-v349" data-lease-field="${field.key}" aria-label="${field.label}">
        <header><strong>${field.label}</strong>${control}</header>
        <div class="lease-filter-presets-v308" role="group" aria-label="${field.label} 자주 쓰는 조건">
          ${field.choices.map(value=>`<button type="button" data-choice="${value}" aria-pressed="false"></button>`).join("")}
        </div></section>`;
    }
    function mountChoices() {
      for(const section of panel.querySelectorAll(".sale-filter-choice-v349")){
        const field=byKey(section.dataset.leaseField);
        const source=inputFor(field),select=section.querySelector("select");
        if(select)select.replaceChildren(...Array.from(source.options,option=>option.cloneNode(true)));
        for(const button of section.querySelectorAll("[data-choice]")){
          const value=button.dataset.choice;
          button.textContent=select?Array.from(select.options).find(o=>o.value===value)?.textContent:value;
        }
      }
    }
    function inputError(field) {
      return field.key==="salePrice"?"금액과 범위를 확인해 주세요. 예) 3.5 또는 3억 5,000만원":"최소·최대 값을 확인해 주세요.";
    }
    function fieldMarkup(field, whole) {
      if(field.choices)return choiceMarkup(field);
      const stops=field.stops||(whole&&field.key==="Deposit"?depositStops:null);
      const tiered=!!stops;
      const keys=tiered?(field.ticks||[0,1000,3000,5000,10000,20000]).map(value=>({label:amount(field,value,true)+(value===field.limit?"+":""),position:stopPosition(stops,value)/(stops.length-1)*100})):
        (field.key==="Floor"?["지하","1층","2층","3층","4층","5층","6층+"]:[0,1,2,3,4].map(index=>{
        const value=field.limit*index/4;
        return amount(field,value,true)+(index===4?"+":"");
      })).map(label=>({label}));
      const values=whole?sides.map(side=>`<div class="lease-filter-edge-v308">
        <span>${sideLabel(side)}</span><button type="button" data-edit-side="${side}"></button>
        <input data-inline-side="${side}" aria-label="${field.label} ${sideLabel(side)} 값 입력" inputmode="${field.key==="Floor"?"text":"decimal"}"
          autocomplete="off" enterkeyhint="done" placeholder="${field.unit}" title="Enter로 적용, Esc로 취소" hidden></div>`).join(""):"";
      const presets=`<div class="lease-filter-presets-v308" data-floor="${field.key==="Floor"}" role="group" aria-label="${field.label} 자주 쓰는 범위">
          ${whole&&field.key!=="Floor"?`<span class="lease-filter-preset-rule-v308">${field.minimum?"이상":"이하"}</span>`:""}
          ${(whole?field.full||fullShortcuts[field.key]:field.shortcuts).map((value,index)=>`<button type="button" data-preset="${index}" aria-pressed="false">${shortcutLabel(field,value,whole)}</button>`).join("")}</div>`;
      return `<section class="lease-filter-range-v308" data-lease-field="${field.key}" aria-label="${field.label}">
        <header><strong>${field.label}${field.key==="salePrice"?" (억)":field.key==="saleYield"?" (연)":""}</strong>${whole?values:`<output data-range-value></output>
        <button type="button" data-direct="${field.key}">직접입력</button>`}</header>
        ${whole?"":presets}
        <div class="lease-filter-slider-v308" data-tiered="${tiered}"><span aria-hidden="true"></span>
          ${sides.map(side=>`<input type="range" data-side="${side}" min="0" max="${tiered?stops.length-1:field.limit}" step="${tiered?1:field.step}" aria-label="${field.label} ${sideLabel(side)} 조절">`).join("")}
        </div><div class="lease-filter-ticks-v308" data-tiered="${tiered}" aria-hidden="true">${keys.map(({label,position})=>
          `<span${tiered?` style="--tick: ${position}%"`:""}>${label}</span>`).join("")}</div>
        ${whole?`${presets}<p role="alert" data-inline-error hidden>${inputError(field)}</p>`:""}
      </section>`;
    }
    function renderPanel() {
      const field=byKey(opened);
      const label=direct?direct.label+" 직접입력"+(direct.key==="salePrice"?" (억원)":""):field?.label||"전체 필터";
      panel.setAttribute("aria-label",label);
      panel.dataset.view=direct?"direct":opened;
      panel.innerHTML=`<header class="lease-filter-heading-v308">
        ${direct?'<button type="button" data-back aria-label="범위 조절로 돌아가기">‹</button>':""}<strong>${label}</strong>
        <button type="button" data-close aria-label="필터 닫기">×</button></header>
        ${direct?`<div class="lease-filter-direct-v308">${["min","max"].map(side=>`<label>${side==="min"?"최소":"최대"} <input data-direct-side="${side}" inputmode="${direct.key==="Floor"?"text":"decimal"}" autocomplete="off" placeholder="${direct.unit}"></label>`).join("")}
        <p role="alert" data-direct-error hidden></p></div>`:
        `<div class="lease-filter-ranges-v308">${(field?[field]:fields).map(selected=>fieldMarkup(selected,!field)).join("")}</div>`}
        <p class="lease-filter-draft-v308" data-draft role="status" hidden>조절을 마치면 적용됩니다.</p>
        <footer><button type="button" data-clear>${opened==="all"?"전체 초기화":"초기화"}</button>
        <button type="button" data-finish>${direct?"적용":"완료"}</button></footer>`;
      if(direct){
        const [min,max]=valuesFor(direct);
        panel.querySelector('[data-direct-side="min"]').value=editValue(direct,min);
        panel.querySelector('[data-direct-side="max"]').value=editValue(direct,max);
      }
      mountChoices();
      panel.scrollTop=0;
      syncRanges();
    }
    function syncRanges() {
      for(const section of panel.querySelectorAll("[data-lease-field]")){
        const field=byKey(section.dataset.leaseField);
        if(field.choices){
          const value=inputFor(field).value;
          const control=section.querySelector("[data-choice-input]");
          if(!control.dataset.editing)control.value=value;
          for(const option of section.querySelectorAll("[data-choice]")){
            option.setAttribute("aria-pressed",String(option.dataset.choice===value));
          }
          continue;
        }
        const range=valuesFor(field);
        const [low,high]=section.querySelectorAll("[data-side]");
        const slider=low.parentElement;
        const tiered=slider.dataset.tiered==="true";
        const edges=[Math.max(0,Number(range[0]||0)),range[1]?Math.max(0,Number(range[1])):field.limit];
        low.valueAsNumber=tiered?stopPosition(field.stops||depositStops,edges[0]):edges[0];
        high.valueAsNumber=tiered?stopPosition(field.stops||depositStops,edges[1]):edges[1];
        low.setAttribute("aria-valuetext",range[0]?amount(field,range[0]):field.key==="Floor"?"지하부터":"최소 제한 없음");
        high.setAttribute("aria-valuetext",range[1]===basement&&field.key==="Floor"?"지하까지":range[1]?amount(field,range[1]):"최대 제한 없음");
        slider.dataset.overlap=String(low.value===high.value);
        slider.style.setProperty("--range-left",low.valueAsNumber/Number(low.max)*100+"%");
        slider.style.setProperty("--range-right",high.valueAsNumber/Number(high.max)*100+"%");
        const output=section.querySelector("output");
        if(output)output.textContent=summary(field,range);
        for(const button of section.querySelectorAll("[data-edit-side]")){
          const side=button.dataset.editSide, value=range[sides.indexOf(side)];
          button.textContent=value?field.key==="Floor"&&value===basement?"지하":amount(field,value):"제한 없음";
          button.setAttribute("aria-label",field.label+" "+sideLabel(side)+" 직접 입력 "+button.textContent);
        }
        for(const button of section.querySelectorAll("[data-preset]")){
          const wanted=presetBounds(field,button);
          button.setAttribute("aria-pressed",String(range[0]===wanted[0]&&range[1]===wanted[1]));
        }
      }
    }
    function presetBounds(field,button) {
      const options=panel.dataset.view==="all"?field.full||fullShortcuts[field.key]:field.shortcuts;
      return bounds(field,options[Number(button.dataset.preset)]);
    }
    function queue(field,next,force=false) {
      pending.set(inputId(field,"min"),next[0]);
      pending.set(inputId(field,"max"),next[1]);
      syncRanges();
      schedule(force);
    }
    function clearRanges(selected) {
      for(const field of selected){
        if(field.text)resetZoningDraft();
        if(field.choices)pending.set(field.key,"");
        else for(const side of sides)pending.set(inputId(field,side),"");
      }
      commit(true);
    }
    function schedule(force) {
      applyWhenReady=applyWhenReady||force;
      if(queued)return;
      queued=true;
      queueMicrotask(()=>{
        queued=false;
        const apply=applyWhenReady;
        applyWhenReady=false;
        commit(apply);
      });
    }
    function commit(force) {
      if(!pending.size||currentMode()!==mode)return;
      const draft=Object.fromEntries(pending);
      const hint=panel.querySelector("[data-draft]");
      if(!force&&!global.JSQueryListingsV152?.canApplyLeaseRangesV308?.(draft)){
        if(hint)hint.hidden=false;
        return;
      }
      if(hint)hint.hidden=true;
      let changed=false;
      for(const [key,value] of pending) {
        const input=document.getElementById(key);
        if(input&&input.value!==value){input.value=value;changed=true;}
      }
      pending.clear();
      if(changed)global.applyFilter?.();
      syncButtons();
      syncRanges();
    }
    function handleSlider(input) {
      const section=input.closest("[data-lease-field]"), field=byKey(section.dataset.leaseField);
      const [a,b]=valuesFor(field);
      const n=input.parentElement.dataset.tiered==="true"?(field.stops||depositStops)[input.valueAsNumber]:input.valueAsNumber;
      if(input.dataset.side==="min"){
        const ceiling=b?Number(b):field.limit;
        const value=Math.min(n,field.key==="Floor"?Math.floor(ceiling):ceiling);
        queue(field,[value<=0?"":String(value),b]);
      }else{
        const floor=Number(a||0);
        const value=Math.max(n,field.key==="Floor"?Math.ceil(floor):floor);
        queue(field,[a,value>=field.limit?"":value===0&&field.key==="Floor"?basement:String(value)]);
      }
    }
    function chooseTrackValue(event, slider) {
      const [low,high]=slider.querySelectorAll("input");
      const rect=slider.firstElementChild.getBoundingClientRect();
      if(!rect.width)return;
      const step=Number(low.step),limit=Number(low.max);
      const fraction=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
      const value=Math.round(fraction*limit/step)*step;
      const input=Math.abs(value-low.valueAsNumber)<Math.abs(value-high.valueAsNumber) ||
        low.valueAsNumber===high.valueAsNumber&&value<low.valueAsNumber ? low : high;
      input.focus({preventScroll:true});
      if(input.valueAsNumber===value)return;
      input.valueAsNumber=value;
      handleSlider(input);
      schedule(true);
    }
    function applyDirect() {
      const range=Array.from(panel.querySelectorAll("[data-direct-side]"),input=>readEntry(direct,input.value));
      if(!validRange(direct,range)){
        const error=panel.querySelector("[data-direct-error]");
        error.textContent=inputError(direct);
        error.hidden=false;
        return;
      }
      queue(direct,range,true);
      direct=null;
      renderPanel();
      panel.querySelector("[data-direct]")?.focus({preventScroll:true});
    }
    function openInline(button) {
      const input=button.nextElementSibling;
      const field=byKey(button.closest("[data-lease-field]").dataset.leaseField);
      input.value=editValue(field,valuesFor(field)[sides.indexOf(input.dataset.inlineSide)]);
      button.hidden=true;
      input.hidden=false;
      input.focus({preventScroll:true});
      input.select();
    }
    function closeInline(input,restoreFocus=false) {
      const button=input.previousElementSibling;
      button.hidden=false;
      input.hidden=true;
      input.removeAttribute("aria-invalid");
      input.closest("[data-lease-field]").querySelector("[data-inline-error]").hidden=true;
      if(restoreFocus)button.focus({preventScroll:true});
    }
    function applyInline(input,restoreFocus=true) {
      const section=input.closest("[data-lease-field]"), field=byKey(section.dataset.leaseField);
      const range=valuesFor(field);
      range[sides.indexOf(input.dataset.inlineSide)]=readEntry(field,input.value);
      if(!validRange(field,range)){
        if(!restoreFocus){closeInline(input);return;}
        input.setAttribute("aria-invalid","true");
        section.querySelector("[data-inline-error]").hidden=false;
        return;
      }
      queue(field,range,true);
      closeInline(input,restoreFocus);
    }
    function applyFocusedInline() {
      const editor=panel.querySelector("[data-inline-side]:focus");
      if(editor)applyInline(editor,false);
    }
    function applyChoice(element,value) {
      const key=element.closest("[data-lease-field]").dataset.leaseField;
      if(byKey(key).text)resetZoningDraft();
      pending.set(key,value.trim());
      commit(true);
    }
    function resetZoningDraft() {
      const control=panel.querySelector("input[data-choice-input]");
      if(control)delete control.dataset.editing;
    }
    function applyZoning() {
      const input=panel.querySelector("input[data-choice-input][data-editing]");
      if(input)applyChoice(input,input.value);
    }
    tools.addEventListener("click",event=>{
      if(event.target.closest("[data-lease-reset]")){
        clearRanges(fields);
        if(opened)close();
        return;
      }
      const key=event.target.closest("[data-lease-open]")?.dataset.leaseOpen;
      if(!key)return;
      if(opened===key)close(true);
      else {
        if(pending.size)commit(true);
        open(key);
      }
    });
    panel.addEventListener("input",event=>{
      if(event.target.matches("[data-side]"))handleSlider(event.target);
      if(event.target.matches("input[data-choice-input]"))event.target.dataset.editing="true";
    });
    panel.addEventListener("change",event=>{
      if(event.target.matches("[data-side]"))schedule(true);
      if(event.target.matches("select[data-choice-input]"))applyChoice(event.target,event.target.value);
    });
    panel.addEventListener("focusout",event=>{
      if(!event.target.matches("[data-inline-side]:not([hidden])"))return;
      if(event.relatedTarget?.closest?.("[data-clear],[data-lease-reset],[data-preset]"))closeInline(event.target);
      else applyInline(event.target,false);
    });
    panel.addEventListener("click",event=>{
      const button=event.target.closest("button");
      if(!button){
        const slider=event.target.closest(".lease-filter-slider-v308");
        if(slider&&!event.target.matches("[data-side]"))chooseTrackValue(event,slider);
        return;
      }
      if(button.matches("[data-back]")){direct=null;renderPanel();panel.querySelector("[data-direct]")?.focus();return;}
      if(button.matches("[data-close],[data-finish]")){
        if(direct&&button.matches("[data-finish]"))applyDirect();
        else {if(button.matches("[data-finish]"))applyZoning();applyFocusedInline();close(true);}
        return;
      }
      if(button.matches("[data-zone-apply]")){applyZoning();return;}
      if(button.matches("[data-choice]")){
        applyChoice(button,button.getAttribute("aria-pressed")==="true"?"":button.dataset.choice);
        return;
      }
      if(button.matches("[data-direct]")){direct=byKey(button.dataset.direct);renderPanel();panel.querySelector("input")?.focus();return;}
      if(button.matches("[data-edit-side]")){openInline(button);return;}
      if(button.matches("[data-preset]")){
        const field=byKey(button.closest("[data-lease-field]").dataset.leaseField);
        const range=presetBounds(field,button);
        queue(field,range,true);
        if(opened!=="all")focusRange(field,range[1]?"max":"min");
        return;
      }
      if(button.matches("[data-clear]")){
        const selected=opened==="all"?fields:[byKey(opened)];
        clearRanges(selected);
        if(direct)renderPanel();
      }
    });
    document.addEventListener("pointerdown",event=>{
      if(!opened||root.contains(event.target))return;
      applyFocusedInline();
      close();
    },true);
    root.addEventListener("keydown",event=>{
      if(event.isComposing)return;
      if(event.key==="Enter"&&event.target.matches("input[data-choice-input]")){
        event.preventDefault();
        applyZoning();
        return;
      }
      if(event.target.matches("[data-inline-side]")&&(event.key==="Enter"||event.key==="Escape")){
        event.preventDefault();
        if(event.key==="Enter")applyInline(event.target);
        else closeInline(event.target,true);
        return;
      }
      if(event.key==="Escape"&&opened){event.preventDefault();close(true);}
      if(event.key==="Enter"&&direct&&event.target.matches("[data-direct-side]")){event.preventDefault();applyDirect();}
    });
    function syncMarket() {
      if(mode!==currentMode()){
        pending.clear();
        applyWhenReady=false;
        if(opened)close();
        panel.replaceChildren();
        mode=currentMode();
        fields=mode==="land_sale"?landFields:mode==="building_sale"?buildingFields:leaseFields;
        root.dataset.market=mode;
        renderTools();
        root.hidden=false;
      }
      syncButtons();
    }
    global.addEventListener("js-listing-trade-mode-change",syncMarket);
    global.addEventListener("js-auth-required",()=>{pending.clear();if(opened)close();});
    const chips=document.getElementById("activeFilterChipsV844");
    if(chips)new MutationObserver(()=>{syncButtons();if(!pending.size)syncRanges();}).observe(chips,{childList:true,subtree:true});
    new MutationObserver(()=>{
      const showingList=document.documentElement.getAttribute("data-jsm-mobile-view")==="list";
      if(showingList&&opened)close();
    }).observe(document.documentElement,{attributes:true,attributeFilter:["data-jsm-mobile-view"]});
    syncMarket();
  }
  if(document.getElementById("leaseMapFiltersV308"))init();
  else document.addEventListener("DOMContentLoaded",init,{once:true});
})(window);
