/* Lease-only controls reuse the listing state and selection handlers. */
(function(global){
  'use strict';
  var currentDialog=null;
  var holdReasons=new Map([['phone','전화번호 확인필요'],['residential','주거용'],['other','기타']]);
  function account(){return String(global.JSAuthenticatedAccountEmail||'').trim().toLowerCase();}
  function leaseMode(){return document.documentElement.getAttribute('data-listing-trade-mode')==='lease';}
  function close(){if(currentDialog?.open)currentDialog.close();}
  function popup(anchor,title,subtitle){
    close();
    var dialog=document.createElement('dialog');dialog.className='lease-popup-v283';
    var heading=document.createElement('h2');heading.textContent=title;
    var dismiss=document.createElement('button');dismiss.type='button';dismiss.className='lease-popup-close-v283';dismiss.textContent='×';dismiss.setAttribute('aria-label','닫기');
    var header=document.createElement('header');header.append(heading,dismiss);dialog.append(header);
    var description=document.createElement('p');description.textContent=subtitle;dialog.append(description);
    dialog.setAttribute('aria-label',title);document.body.append(dialog);
    dismiss.addEventListener('click',function(){dialog.close();});
    dialog.addEventListener('click',function(event){if(event.target===dialog){var r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
    var observer=new MutationObserver(function(){if(!anchor.isConnected||!leaseMode())dialog.close();});
    observer.observe(document.getElementById('list'),{childList:true,subtree:true});
    dialog.addEventListener('close',function(){observer.disconnect();if(currentDialog===dialog)currentDialog=null;dialog.remove();if(anchor.isConnected)anchor.focus({preventScroll:true});},{once:true});
    currentDialog=dialog;return dialog;
  }
  function chooseState(anchor,title,subtitle,options,saveState,currentReason){
    var dialog=popup(anchor,title,subtitle);
    var choices=document.createElement('div');choices.className='lease-state-choices-v283';
    function save(state,holdReason){
      if(!dialog.open)return;
      dialog.close();
      Promise.resolve(saveState(state,holdReason)).catch(function(error){
        console.warn('매물 상태 변경 확인 필요',error.message);global.alert('상태 저장 결과를 확인해 주세요.');
      });
    }
    function showHoldReasons(){
      dialog.setAttribute('aria-label','보류 사유 선택');
      dialog.querySelector('h2').textContent='보류 사유 선택';
      choices.replaceChildren();
      holdReasons.forEach(function(label,reason){
        var button=document.createElement('button');button.type='button';button.textContent=label;
        button.dataset.holdReason=reason;
        if(currentReason===reason)button.setAttribute('aria-current','true');
        button.addEventListener('click',function(){save('보류',reason);});choices.append(button);
      });
      choices.firstElementChild.focus({preventScroll:true});
    }
    options.forEach(function(entry){
      var button=document.createElement('button');button.type='button';button.textContent=entry[1];button.dataset.stateV283=entry[0];
      button.addEventListener('click',entry[0]==='보류'?showHoldReasons:function(){save(entry[0]);});choices.append(button);
    });
    dialog.append(choices);dialog.showModal();
  }
  function openState(card,anchor){
    var item=card.__listItemV132,id=String(item?.propertyId||''),who=account();
    if(!id||!leaseMode()||global.isDone?.(item))return;
    var subtitle=card.querySelector('.item-address-text')?.textContent||'선택 매물';
    chooseState(anchor,'매물 상태 변경',subtitle,[['확인','임장완료'],['보류','보류'],['미확인','미확인으로 변경']],function(state,holdReason){
      if(!card.isConnected||card.inert||String(card.__listItemV132?.propertyId)!==id||account()!==who||!leaseMode())return;
      return global.markSelectedVerificationV160(state,[id],holdReason);
    },global.listingHoldReasonV327(item));
  }
  function bulkIds(){
    var query=global.JSQueryListingsV152;
    var rows=query?.active()?query.selectedRows():global.getSelectedPrintItems();
    return Array.from(new Set(rows.filter(function(row){return !global.isDone(row);})
      .map(function(row){return String(row.propertyId||'').trim();}).filter(Boolean))).sort();
  }
  function openBulk(anchor){
    if(!leaseMode()||anchor.closest('[hidden]'))return;
    var ids=bulkIds(),who=account(),generation=global.jsActionSelectionGenerationV162;
    if(!ids.length){global.alert('처리할 매물을 선택해 주세요.');return;}
    chooseState(anchor,'선택 매물 일괄 처리','처리 대상 '+ids.length+'개 매물',[['보류','보류'],['확인','임장완료']],function(state,holdReason){
      if(!leaseMode()||account()!==who||!anchor.isConnected||anchor.closest('[hidden]')||
        global.jsActionSelectionGenerationV162!==generation||JSON.stringify(bulkIds())!==JSON.stringify(ids)){
        global.alert('매물 선택이 바뀌었습니다. 다시 선택해 주세요.');return;
      }
      return global.markSelectedVerificationV160(state,ids,holdReason);
    });
  }
  var addressClick=null,copyVersion=0,copyNoticeTimer=0;
  var pressedAction=null,pressTimer=0;
  function showActionPress(event){
    if(!event.isTrusted||!leaseMode())return;
    var button=event.target.closest?.('#list .lease-actions-card-v283 :is(.item-action-left > button, .item-action-row > .item-memo-toggle):enabled');
    if(!button||button.closest('.item').inert)return;
    global.clearTimeout(pressTimer);
    pressedAction?.classList.remove('lease-action-pressed-v283');
    pressedAction=button;
    button.classList.add('lease-action-pressed-v283');
    pressTimer=global.setTimeout(function(){
      button.classList.remove('lease-action-pressed-v283');
      pressedAction=null;
    },200);
  }
  function shortParcel(item){
    var parcel=global.JSParcelExternalLinksV1?.parseAddress(item?.address);
    return parcel ? parcel.town+' '+(parcel.mountain?'산 ':'')+parcel.main+(parcel.sub?'-'+parcel.sub:'') : '';
  }
  function clearAddressClick(){
    if(addressClick)global.clearTimeout(addressClick.timer);
    addressClick=null;
  }
  function showCopyNotice(message,success){
    var notice=document.getElementById('leaseAddressCopyNoticeV283');
    if(!notice){
      notice=document.createElement('div');notice.id='leaseAddressCopyNoticeV283';notice.setAttribute('role','status');document.body.append(notice);
    }
    notice.className='unified-favorite-toast-v7 show'+(success?'':' warning');
    notice.textContent=message;
    global.clearTimeout(copyNoticeTimer);
    copyNoticeTimer=global.setTimeout(function(){notice.classList.remove('show');notice.textContent='';},2400);
  }
  async function copyParcel(value,stillCurrent){
    var version=++copyVersion,success=false;
    try{await navigator.clipboard.writeText(value);success=true;}
    catch{
      if(version!==copyVersion||!stillCurrent())return;
      var focus=document.activeElement,field=document.createElement('textarea');
      field.value=value;field.readOnly=true;field.style.cssText='position:fixed;left:-9999px;top:0';
      document.body.append(field);
      try{field.select();success=document.execCommand('copy');}catch{}
      finally{field.remove();focus?.focus?.({preventScroll:true});}
    }
    if(version===copyVersion&&stillCurrent())showCopyNotice(success?value+' 복사했습니다.':'주소 복사가 제한됐습니다. 브라우저의 클립보드 권한을 확인해 주세요.',success);
  }
  document.addEventListener('click',function(event){
    var text=event.detail>0&&leaseMode()&&!global.JSUnifiedListingsV8?.hasPendingMoveV225?.()
      ? event.target.closest?.('#list .lease-actions-card-v283 .item-address-text') : null;
    if(!text){clearAddressClick();showActionPress(event);return;}
    var card=text.closest('.item[data-property-id]'),value=shortParcel(card?.__listItemV132);
    if(!value||card.inert){clearAddressClick();return;}

    // Capture before the query card opens detail on the first click.
    event.preventDefault();event.stopImmediatePropagation();
    var previous=addressClick,isTouch=event.pointerType==='touch'||event.sourceCapabilities?.firesTouchEvents;
    clearAddressClick();
    var who=account(),id=card.dataset.propertyId,intent=global.jsQueryListIntentV152;
    function stillCurrent(){return text.isConnected&&card.contains(text)&&!card.inert&&leaseMode()&&account()===who&&
      card.dataset.propertyId===id&&intent===global.jsQueryListIntentV152&&shortParcel(card.__listItemV132)===value;}
    if(previous?.text===text&&previous.value===value&&previous.current()&&(event.detail>1||isTouch)){
      void copyParcel(value,stillCurrent);
      return;
    }
    // Replay a single address click through the established card handler.
    addressClick={text:text,value:value,current:stillCurrent,timer:global.setTimeout(function(){
      addressClick=null;
      if(stillCurrent()&&!global.JSUnifiedListingsV8?.hasPendingMoveV225?.())text.click();
    },500)};
  },true);
  document.addEventListener('dblclick',function(event){
    if(leaseMode()&&event.target.closest?.('#list .lease-actions-card-v283 .item-address-text'))event.preventDefault();
  },true);
  function makeButton(className,label){var button=document.createElement('button');button.type='button';button.className=className;button.textContent=label;return button;}
  function decorate(card,item){
    if(!item||card.classList.contains('listing-sale-card-v1')||global.JSListingTradeV1?.isSale(item))return;
    var actions=card.querySelector('.item-action-row'),left=actions?.querySelector('.item-action-left'),head=card.querySelector('.item-compact-head-v650');
    var text=card.querySelector('.item-address-text'),check=card.querySelector('.item-head-select-v650');
    if(!left||!head||!text||!check)return;
    card.classList.add('lease-actions-card-v283');
    var line=head.querySelector('.lease-address-line-v283');
    if(!line){line=document.createElement('span');line.className='lease-address-line-v283';head.prepend(line);}
    if(check.parentElement!==line)line.prepend(check);if(text.parentElement!==line)line.append(text);
    if(head.firstElementChild!==line)head.prepend(line);
    var room=card.querySelector('.item-address-room-v650'),building=head.querySelector('.item-building-name');
    if(room&&room.parentElement!==line)line.append(room);
    if(building&&building.parentElement!==line)line.insertBefore(building,room);
    var area=card.querySelector('.price-area'),values=card.querySelector('.item-price-values-v652');
    var money=values?.querySelector('.price-main'),facts=values?.querySelector('.lease-facts-v280');
    if(values&&!facts){facts=document.createElement('span');facts.className='lease-facts-v280';values.append(facts);}
    if(facts){
      var fee=values.querySelector('.price-fee'),premium=values.querySelector('.price-premium');
      if(premium&&premium.parentElement!==facts)facts.append(premium);
      if(fee&&(fee.parentElement!==facts||fee.nextElementSibling!==premium))facts.insertBefore(fee,premium);
      if(area&&(area.parentElement!==facts||area.nextElementSibling!==fee))facts.insertBefore(area,fee);
      if(fee)fee.title='관리비';if(premium)premium.title='권리금';
      var labels=[
        card.querySelector('.type-badge'),
        head.querySelector('.item-building-year-head-v652')
      ].filter(Boolean);
      var metadata=values.querySelector('.lease-card-meta-v283');
      if(!metadata){metadata=document.createElement('span');metadata.className='lease-card-meta-v283';}
      if(metadata.parentElement!==facts)facts.prepend(metadata);
      labels.forEach(function(label){if(label.parentElement!==metadata)metadata.append(label);});
    }
    if(money){
      var rentLine=values.querySelector('.lease-rent-line-v284');
      if(!rentLine){rentLine=document.createElement('span');rentLine.className='lease-rent-line-v284';}
      if(values.firstElementChild!==rentLine)values.prepend(rentLine);
      if(money.parentElement!==rentLine)rentLine.append(money);
    }
    var state=left.querySelector('.lease-state-button-v283');
    if(!state){state=makeButton('lease-state-button-v283','미확인');state.addEventListener('click',function(event){event.stopPropagation();openState(card,state);});}
    if(left.firstElementChild!==state)left.prepend(state);
    var source=left.querySelector('.item-source-link-btn'),edit=left.querySelector('.item-edit-btn-v630');
    if(source&&edit&&source.nextElementSibling!==edit)left.insertBefore(source,edit);
    var done=!!global.isDone?.(item),held=!!global.isHeldListingV160?.(item),confirmed=!!global.isConfirmedVisitItem?.(item)||(!global.isFieldVisitItem?.(item)&&!!global.isGongsilBoxItem?.(item));
    state.textContent=done?'계약완료':held?'보류':confirmed?'확인':'미확인';state.dataset.stateV283=state.textContent;state.disabled=done;
    var holdReason=held?holdReasons.get(global.listingHoldReasonV327(item)):'';
    var holdLabel=holdReason?' · '+holdReason:'';
    state.title=holdReason?state.textContent+holdLabel:'';
    state.setAttribute('aria-label',state.textContent+holdLabel+' · 매물 상태 변경');state.setAttribute('aria-haspopup','dialog');
  }
  global.addEventListener('js-listing-trade-mode-change',close);
  global.JSLeaseCardActionsV283={decorate:decorate,close:close,openBulk:openBulk};
})(window);
