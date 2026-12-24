/* Shared individual and bulk actions for the three listing markets. */
(function(global){
  'use strict';
  var currentDialog=null;
  var holdReasons=new Map([['phone','전화번호 확인필요'],['residential','주거용'],['other','기타']]);
  function account(){return String(global.JSAuthenticatedAccountEmail||'').trim().toLowerCase();}
  function market(){return document.documentElement.getAttribute('data-listing-trade-mode');}
  function cardMode(){return ['lease','building_sale','land_sale'].includes(market());}
  function close(){if(currentDialog?.open)currentDialog.close();}
  function popup(anchor,title,subtitle,keepOpen){
    close();
    var dialog=document.createElement('dialog');dialog.className='lease-popup-v283';
    var heading=document.createElement('h2');heading.textContent=title;
    var dismiss=document.createElement('button');dismiss.type='button';dismiss.className='lease-popup-close-v283';dismiss.textContent='×';dismiss.setAttribute('aria-label','닫기');
    var header=document.createElement('header');header.append(heading,dismiss);dialog.append(header);
    var description=document.createElement('p');description.textContent=subtitle;dialog.append(description);
    dialog.setAttribute('aria-label',title);document.body.append(dialog);
    dismiss.addEventListener('click',function(){dialog.close();});
    dialog.addEventListener('click',function(event){if(event.target===dialog){var r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
    var openedMarket=market();
    var observer=new MutationObserver(function(){if(market()!==openedMarket||(!keepOpen&&!dialog.hasAttribute('aria-busy')&&!anchor.isConnected))dialog.close();});
    observer.observe(document.getElementById('list'),{childList:true,subtree:true});
    dialog.addEventListener('close',function(){observer.disconnect();if(currentDialog===dialog)currentDialog=null;dialog.remove();if(anchor.isConnected)anchor.focus({preventScroll:true});},{once:true});
    currentDialog=dialog;return dialog;
  }
  async function readHoldNotes(ids,who){
    var notes=new Map();
    for(var offset=0;offset<ids.length;offset+=50){
      var batch=ids.slice(offset,offset+50);
      var result=await global.JSDataAccessV6.read('listingHoldNotes',
        {ids:batch.join(','),expectedAccountEmail:who},{cache:'no-store'});
      if(!result?.ok||!Array.isArray(result.items)||account()!==who||!cardMode()){
        throw new Error('사유를 불러올 수 없습니다.');
      }
      result.items.forEach(function(row){
        if(batch.includes(row.propertyId)&&typeof row.holdNote==='string')notes.set(row.propertyId,row.holdNote);
      });
    }
    return notes;
  }
  function noteEditor(dialog,container,initialText,saveNote,onCancel,onSaved,bulkNotes){
    var form=document.createElement('form');
    form.className='hold-note-editor-v333';
    var label=document.createElement('label');label.textContent='기타 사유';
    var input=document.createElement('textarea');input.rows=3;input.maxLength=160;
    input.placeholder='사유 입력(선택 · 비워도 저장)';input.value=initialText;label.append(input);
    var notice=document.createElement('p');notice.className='hold-note-message-v333';notice.setAttribute('role','status');
    var actions=document.createElement('div');actions.className='hold-note-actions-v333';
    var cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';
    var submit=document.createElement('button');submit.type='submit';submit.textContent='저장';
    actions.append(cancel,submit);form.append(label,notice,actions);container.replaceChildren(form);
    input.addEventListener('input',function(){
      notice.textContent=initialText&&!input.value.trim()?'저장하면 사유가 지워지고 보류 상태는 유지됩니다.':'';
    });
    cancel.addEventListener('click',onCancel);
    form.addEventListener('submit',async function(event){
      event.preventDefault();
      var note=input.value.trim();
      if(!note&&bulkNotes&&!global.confirm('기존 보류 사유 '+bulkNotes+'건을 지우고 사유 없이 보류할까요?'))return;
      input.readOnly=true;submit.disabled=cancel.disabled=true;
      dialog.setAttribute('aria-busy','true');notice.textContent='저장 중';
      try{
        if(await saveNote(note)!==true)throw new Error('저장 결과를 확인하지 못했습니다.');
        if(dialog.open)onSaved(note);
      }catch(error){
        if(dialog.open)notice.textContent='저장을 확인하지 못했습니다. 입력한 사유를 복사해 두거나 다시 시도해 주세요.';
      }finally{
        dialog.removeAttribute('aria-busy');input.readOnly=false;submit.disabled=cancel.disabled=false;
      }
    });
    input.focus({preventScroll:true});
  }
  function showHoldNotesLoading(container,load){
    container.textContent='보류 사유를 불러오는 중입니다.';
    Promise.resolve().then(load).catch(function(){
      if(!container.isConnected)return;
      container.textContent='보류 사유를 불러오지 못했습니다. ';
      var retry=document.createElement('button');retry.type='button';retry.textContent='다시 불러오기';
      retry.addEventListener('click',function(){showHoldNotesLoading(container,load);});container.append(retry);
    });
  }
  function chooseState(anchor,title,subtitle,options,saveState,subjects,currentReason){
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
        button.addEventListener('click',function(){
          if(reason!=='other'){save('보류',reason);return;}
          var who=account();
          function openEditor(originals){
            if(!dialog.open||!choices.isConnected||account()!==who)return;
            var initial=subjects.length===1?originals.get(String(subjects[0].propertyId))||'':'';
            var bulkNotes=subjects.length>1?Array.from(originals.values()).filter(function(text){return text.trim();}).length:0;
            noteEditor(dialog,choices,initial,function(note){
              if(account()!==who||!cardMode())return false;
              return saveState('보류','other',{text:note,originals:originals});
            },showHoldReasons,function(){dialog.close();},bulkNotes);
          }
          var prior=subjects.filter(function(item){return global.listingHoldReasonV327(item)==='other';})
            .map(function(item){return String(item.propertyId);});
          if(prior.length)showHoldNotesLoading(choices,async function(){openEditor(await readHoldNotes(prior,who));});
          else openEditor(new Map());
        });choices.append(button);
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
    var selectedMarket=market();
    if(!id||!cardMode()||global.isDone?.(item)||global.JSListingTradeV1?.matchesItem?.(item,selectedMarket)===false)return;
    var subtitle=card.querySelector('.item-address-text')?.textContent||'선택 매물';
    chooseState(anchor,'매물 상태 변경',subtitle,[['확인','임장완료'],['보류','보류'],['미확인','미확인으로 변경']],function(state,holdReason,noteEdit){
      if(!card.isConnected||card.inert||String(card.__listItemV132?.propertyId)!==id||account()!==who||market()!==selectedMarket)return;
      return global.markSelectedVerificationV160(state,[id],holdReason,noteEdit);
    },[item],global.listingHoldReasonV327(item));
  }
  function bulkRows(){
    var query=global.JSQueryListingsV152;
    var rows=query?.active()?query.selectedRows():global.getSelectedPrintItems();
    // Reject a stale mixed selection as a whole instead of updating a subset.
    if(rows.some(function(row){return global.JSListingTradeV1?.matchesItem?.(row,market())===false;}))return [];
    return rows.filter(function(row){return !global.isDone(row);});
  }
  function bulkIds(rows){
    return Array.from(new Set((rows||bulkRows())
      .map(function(row){return String(row.propertyId||'').trim();}).filter(Boolean))).sort();
  }
  function openBulk(anchor){
    var selectedMarket=market();
    if(!cardMode()||anchor.closest('[hidden]'))return;
    var rows=bulkRows(),ids=bulkIds(rows),who=account(),generation=global.jsActionSelectionGenerationV162;
    if(!ids.length){global.alert('처리할 매물을 선택해 주세요.');return;}
    chooseState(anchor,'선택 매물 일괄 처리','처리 대상 '+ids.length+'개 매물',[['보류','보류'],['확인','임장완료']],function(state,holdReason,noteEdit){
      if(market()!==selectedMarket||account()!==who||!anchor.isConnected||anchor.closest('[hidden]')||
        global.jsActionSelectionGenerationV162!==generation||JSON.stringify(bulkIds())!==JSON.stringify(ids)){
        global.alert('매물 선택이 바뀌었습니다. 다시 선택해 주세요.');return;
      }
      return global.markSelectedVerificationV160(state,ids,holdReason,noteEdit);
    },rows);
  }
  function openHoldNotes(anchor,items){
    if(!cardMode()||!account())return;
    var who=account(),rows=new Map(),origin=market();
    items.forEach(function(item){
      if(global.listingHoldNotePresentV333(item)&&item.propertyId)rows.set(String(item.propertyId),item);
    });
    if(!rows.size)return;
    var dialog=popup(anchor,'보류 사유 메모','',true);
    dialog.classList.add('hold-notes-popup-v333');
    var subtitle=dialog.querySelector('p');
    var content=document.createElement('div');content.className='hold-note-rows-v333';dialog.append(content);
    function render(notes){
      content.replaceChildren();
      subtitle.textContent='사유가 있는 매물 '+notes.size+'개';
      if(!notes.size){content.textContent='이 클러스터에 표시할 보류 사유가 없습니다.';return;}
      notes.forEach(function(note,id){
        var item=rows.get(id),row=document.createElement('section'),label=document.createElement('strong');
        label.textContent=[item.address,item.room].filter(Boolean).join(' · ')||id;
        var text=document.createElement('p');text.textContent=note;
        var edit=document.createElement('button');edit.type='button';edit.textContent='수정';
        edit.setAttribute('aria-label',label.textContent+' 사유 수정');
        row.append(label,edit,text);content.append(row);
        edit.addEventListener('click',function(){
          content.replaceChildren(label);
          var editor=document.createElement('div');content.append(editor);
          noteEditor(dialog,editor,note,function(next){
            if(account()!==who||market()!==origin||!dialog.open)return false;
            return global.markSelectedVerificationV160('보류',[id],'other',{text:next,originals:new Map([[id,note]])});
          },function(){render(notes);},function(next){
            if(next)notes.set(id,next);else notes.delete(id);
            if(notes.size)render(notes);else dialog.close();
          });
        });
      });
    }
    dialog.showModal();
    showHoldNotesLoading(content,async function(){
      var notes=await readHoldNotes(Array.from(rows.keys()),who);
      if(!dialog.open)return;
      var visible=new Map();
      rows.forEach(function(item,id){if(notes.get(id))visible.set(id,notes.get(id));});
      render(visible);
    });
  }
  var addressClick=null,copyVersion=0,copyNoticeTimer=0;
  var pressedAction=null,pressTimer=0;
  function showActionPress(event){
    if(!event.isTrusted||!cardMode())return;
    var button=event.target.closest?.('#list :is(.lease-actions-card-v283,.sale-photo-card-v356) :is(.item-action-left > button, .item-action-row > .item-memo-toggle):enabled');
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
    var metric=event.target.closest?.('#list .sale-photo-card-v356 .sale-headline-v356');
    if(metric&&!metric.closest('.item').inert&&!global.JSUnifiedListingsV8?.hasPendingMoveV225?.()){
      event.preventDefault();event.stopImmediatePropagation();
      var cardInfo=metric.closest('.item');
      var info=popup(metric,metric.firstElementChild.textContent+' '+metric.lastElementChild.textContent,metric.title);
      if(cardInfo.classList.contains('listing-building-card-v5')){
        cardInfo.querySelectorAll('[data-sale-metric-v16] small').forEach(function(unit){
          var line=document.createElement('p');
          line.textContent=unit.closest('[data-sale-metric-v16]').dataset.saleMetricV16+' 기준 '+unit.textContent;
          info.append(line);
        });
      }
      info.showModal();
      return;
    }
    var text=event.detail>0&&cardMode()&&!global.JSUnifiedListingsV8?.hasPendingMoveV225?.()
      ? event.target.closest?.('#list :is(.lease-actions-card-v283,.sale-photo-card-v356) .item-address-text') : null;
    if(!text){clearAddressClick();showActionPress(event);return;}
    var card=text.closest('.item[data-property-id]'),value=shortParcel(card?.__listItemV132);
    if(!value||card.inert){clearAddressClick();return;}

    // Capture before the query card opens detail on the first click.
    event.preventDefault();event.stopImmediatePropagation();
    var previous=addressClick,isTouch=event.pointerType==='touch'||event.sourceCapabilities?.firesTouchEvents;
    clearAddressClick();
    var who=account(),id=card.dataset.propertyId,intent=global.jsQueryListIntentV152;
    function stillCurrent(){return text.isConnected&&card.contains(text)&&!card.inert&&cardMode()&&account()===who&&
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
    if(cardMode()&&event.target.closest?.('#list :is(.lease-actions-card-v283,.sale-photo-card-v356) .item-address-text'))event.preventDefault();
  },true);
  function makeButton(className,label){var button=document.createElement('button');button.type='button';button.className=className;button.textContent=label;return button;}
  function decorate(card,item){
    if(!item)return;
    global.JSNewVersionV1?.markFloor(card,item);
    if(card.classList.contains('sale-photo-card-v356')){
      var controls=card.querySelector('.item-action-left');
      if(controls)decorateState(card,item,controls);
      return;
    }
    if(card.classList.contains('listing-sale-card-v1')||global.JSListingTradeV1?.isSale(item))return;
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
    decorateState(card,item,left);
  }
  function decorateState(card,item,left){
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
  global.JSLeaseCardActionsV283={decorate:decorate,close:close,openBulk:openBulk,openHoldNotes:openHoldNotes};
})(window);
