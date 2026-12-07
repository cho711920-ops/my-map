(function (global) {
  "use strict";
  const fields = [
    {key:"Deposit", label:"보증금", unit:"만원", limit:20000, step:500, shortcuts:[500,1000,1500,2000,3000]},
    {key:"Rent", label:"월세", unit:"만원", limit:400, step:5, shortcuts:[50,60,70,80,100]},
    {key:"Area", label:"면적", unit:"평", limit:100, step:1, shortcuts:[10,15,20,30,100]},
    {key:"Floor", label:"층수", unit:"층", limit:6, step:1, shortcuts:["지하층만","1층만","2층 이상"]}
  ];
  const panelId = "leaseMapFilterPanelV308";
  const basement = "-0.5";
  const format = value => Number(value).toLocaleString("ko-KR", {maximumFractionDigits:2});
  const currentMode = () => global.JSListingTradeV1?.getMode?.() || "lease";
  const inputFor = (field, side) => document.getElementById(side + field.key);
  const rangeOf = field => ["min","max"].map(side => inputFor(field,side)?.value.replace(/,/g,"").trim() || "");
  const byKey = key => fields.find(field => field.key === key);
  function amount(field, value, compact = false) {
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
      if(low==="2"&&!high)return "2층 이상";
    }
    if(low&&high)return Number(low)===Number(high)?amount(field,low,compact):amount(field,low,compact)+"~"+amount(field,high,compact);
    if(compact)return low?amount(field,low,true)+"~":"~"+amount(field,high,true);
    return low?amount(field,low)+" 이상":amount(field,high)+" 이하";
  }
  function bounds(field,index) {
    if(field.key==="Floor")return [["",basement],["1","1"],["2",""]][index];
    const value=String(field.shortcuts[index]);
    return field.key==="Area"?[value,""]:["",value];
  }

  function init() {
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
    tools.setAttribute("aria-label","상가임대 지도 필터");
    tools.innerHTML=[{key:"all",label:"전체"},...fields].map(field=>`<button type="button" data-lease-open="${field.key}" aria-expanded="false" aria-controls="${panelId}"><span>${field.label}</span><small hidden></small></button>`).join("")
      + '<button type="button" data-lease-reset aria-label="전체 초기화" title="전체 초기화">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.8 9A8 8 0 1 1 5 15.5M4.8 4.8V9H9"></path></svg></button>';
    root.append(tools,panel);
    new ResizeObserver(([entry])=>{
      if(entry.contentRect.height)root.parentElement.style.setProperty("--lease-filter-toolbar-height",entry.contentRect.height+"px");
    }).observe(tools);
    let opened=null, direct=null, queued=false, pending=new Map(), applyWhenReady=false;

    function valuesFor(field) {
      return rangeOf(field).map((value,index)=>pending.get((index?"max":"min")+field.key) ?? value);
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
      const thumb = side || (field.key === "Area" || field.key === "Floor" ? "min" : "max");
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
        const range=rangeOf(field), applied=range.some(Boolean);
        button.classList.toggle("is-applied",applied);
        const badge=button.querySelector("small");
        badge.hidden=!applied;
        badge.textContent=applied?summary(field,range,true):"";
        button.setAttribute("aria-label",applied?field.label+" "+summary(field,range):field.label);
      }
    }
    function fieldMarkup(field, shortcuts) {
      const keys=field.key==="Floor"?["지하","1층","2층","3층","4층","5층","6층+"]:[0,1,2,3,4].map(index=>{
        const value=field.limit*index/4;
        return amount(field,value,true)+(index===4?"+":"");
      });
      return `<section class="lease-filter-range-v308" data-lease-field="${field.key}" aria-label="${field.label}">
        <header><strong>${field.label}</strong><output data-range-value></output>
        ${shortcuts?`<button type="button" data-direct="${field.key}">직접입력</button>`:""}</header>
        ${shortcuts?`<div class="lease-filter-presets-v308" data-floor="${field.key==="Floor"}" role="group" aria-label="자주 쓰는 범위">
          ${field.shortcuts.map((value,index)=>`<button type="button" data-preset="${index}" aria-pressed="false">${typeof value==="number"?format(value)+(field.key==="Area"?"평":"만"):value}</button>`).join("")}</div>`:""}
        <div class="lease-filter-slider-v308"><span aria-hidden="true"></span>
          ${["min","max"].map(side=>`<input type="range" data-side="${side}" min="0" max="${field.limit}" step="${field.step}" aria-label="${field.label} ${side==="min"?"최소":"최대"} 조절">`).join("")}
        </div><div class="lease-filter-ticks-v308" aria-hidden="true">${keys.map(label=>`<span>${label}</span>`).join("")}</div>
      </section>`;
    }
    function renderPanel() {
      const field=byKey(opened);
      const label=direct?direct.label+" 직접입력":field?.label||"전체 필터";
      panel.setAttribute("aria-label",label);
      panel.dataset.view=direct?"direct":opened;
      panel.innerHTML=`<header class="lease-filter-heading-v308">
        ${direct?'<button type="button" data-back aria-label="범위 조절로 돌아가기">‹</button>':""}<strong>${label}</strong>
        <button type="button" data-close aria-label="필터 닫기">×</button></header>
        ${direct?`<div class="lease-filter-direct-v308">${["min","max"].map(side=>`<label>${side==="min"?"최소":"최대"} <input data-direct-side="${side}" inputmode="${direct.key==="Floor"?"text":"decimal"}" autocomplete="off" placeholder="${direct.unit}"></label>`).join("")}
        <p role="alert" data-direct-error hidden></p></div>`:
        `<div class="lease-filter-ranges-v308">${(field?[field]:fields).map(selected=>fieldMarkup(selected,!!field)).join("")}</div>`}
        <p class="lease-filter-draft-v308" data-draft role="status" hidden>조절을 마치면 적용됩니다.</p>
        <footer><button type="button" data-clear>${opened==="all"?"전체 초기화":"초기화"}</button>
        <button type="button" data-finish>${direct?"적용":"완료"}</button></footer>`;
      if(direct){
        const [min,max]=valuesFor(direct);
        panel.querySelector('[data-direct-side="min"]').value=min;
        panel.querySelector('[data-direct-side="max"]').value=max;
      }
      syncRanges();
    }
    function syncRanges() {
      for(const section of panel.querySelectorAll("[data-lease-field]")){
        const field=byKey(section.dataset.leaseField);
        const range=valuesFor(field);
        const [low,high]=section.querySelectorAll("input");
        low.value=Number(range[0]||0);
        high.value=range[1]?Math.max(0,Number(range[1])):field.limit;
        low.setAttribute("aria-valuetext",range[0]?amount(field,range[0]):field.key==="Floor"?"지하부터":"최소 제한 없음");
        high.setAttribute("aria-valuetext",range[1]===basement&&field.key==="Floor"?"지하까지":range[1]?amount(field,range[1]):"최대 제한 없음");
        const slider=low.parentElement;
        slider.dataset.overlap=String(low.value===high.value);
        slider.style.setProperty("--range-left",Number(low.value)/field.limit*100+"%");
        slider.style.setProperty("--range-right",Number(high.value)/field.limit*100+"%");
        section.querySelector("output").textContent=summary(field,range);
        for(const button of section.querySelectorAll("[data-preset]")){
          const wanted=bounds(field,Number(button.dataset.preset));
          button.setAttribute("aria-pressed",String(range[0]===wanted[0]&&range[1]===wanted[1]));
        }
      }
    }
    function queue(field,next,force=false) {
      pending.set("min"+field.key,next[0]);
      pending.set("max"+field.key,next[1]);
      syncRanges();
      schedule(force);
    }
    function clearRanges(selected) {
      for(const field of selected){
        pending.set("min"+field.key,"");
        pending.set("max"+field.key,"");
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
      if(!pending.size||currentMode()!=="lease")return;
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
      const n=Number(input.value);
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
      input.valueAsNumber=value;
      handleSlider(input);
      schedule(true);
    }
    function applyDirect() {
      const range=Array.from(panel.querySelectorAll("[data-direct-side]"),input=>input.value.replace(/,/g,"").trim());
      const invalid=range.some(value=>value&&(!/^-?\d+(?:\.\d+)?$/.test(value)||!Number.isFinite(Number(value))||
        direct.key!=="Floor"&&Number(value)<0)) || range[0]&&range[1]&&Number(range[0])>Number(range[1]);
      if(invalid){
        const error=panel.querySelector("[data-direct-error]");
        error.textContent="최소·최대 값을 확인해 주세요.";
        error.hidden=false;
        return;
      }
      queue(direct,range,true);
      direct=null;
      renderPanel();
      panel.querySelector("[data-direct]")?.focus({preventScroll:true});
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
    });
    panel.addEventListener("change",event=>{
      if(event.target.matches("[data-side]"))schedule(true);
    });
    panel.addEventListener("click",event=>{
      const button=event.target.closest("button");
      if(!button){
        const slider=event.target.closest(".lease-filter-slider-v308");
        if(slider&&!event.target.matches("[data-side]"))chooseTrackValue(event,slider);
        return;
      }
      if(button.matches("[data-close]")){close(true);return;}
      if(button.matches("[data-back]")){direct=null;renderPanel();panel.querySelector("[data-direct]")?.focus();return;}
      if(button.matches("[data-finish]")){if(direct)applyDirect();else close(true);return;}
      if(button.matches("[data-direct]")){direct=byKey(button.dataset.direct);renderPanel();panel.querySelector("input")?.focus();return;}
      if(button.matches("[data-preset]")){
        const field=byKey(opened);
        const range=bounds(field,Number(button.dataset.preset));
        queue(field,range,true);
        focusRange(field,range[1] ? "max" : "min");
        return;
      }
      if(button.matches("[data-clear]")){
        const selected=opened==="all"?fields:[byKey(opened)];
        clearRanges(selected);
        if(direct)renderPanel();
      }
    });
    document.addEventListener("pointerdown",event=>{
      if(opened&&!root.contains(event.target))close();
    },true);
    root.addEventListener("keydown",event=>{
      if(event.key==="Escape"&&opened){event.preventDefault();close(true);}
      if(event.key==="Enter"&&direct&&event.target.matches("[data-direct-side]")){event.preventDefault();applyDirect();}
    });
    function syncMarket() {
      if(currentMode()!=="lease"){
        pending.clear();
        if(opened)close();
        root.hidden=true;
      }else root.hidden=false;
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
