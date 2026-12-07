(function(global) {
  'use strict';
  var dialog, choices, message, submit, cancel, snapshot = [], memberSnapshot = [], scopeSnapshot = '', requestId = '', busy = false, account = '', primary = '', retryReceipt = null;
  function selected() { return global.JSQueryListingsV152?.active?.()?global.JSQueryListingsV152.selectedRows():typeof global.getSelectedPrintItems === 'function' ? global.getSelectedPrintItems() : []; }
  function email() { return String(global.JSAuthenticatedAccountEmail || global.JSListAccountEmail || '').trim().toLowerCase(); }
  function market(item) {
    var trade=String(item.tradeType||item.trade_type||'').trim().toLowerCase().replace(/[\s_-]+/g,'');
    if(!trade||['lease','rent','monthly','monthlyrent','month','월세','임대','상가임대'].includes(trade))return 'lease';
    if(!['sale','buy','purchase','매매'].includes(trade))return '';
    var ui=global.JSListingTradeV1,row=Object.assign({},item,{tradeType:'sale'});
    if(ui&&ui.matchesItem(row,'land_sale'))return 'land_sale';
    return ui&&ui.matchesItem(row,'building_sale')?'building_sale':'';
  }
  function signature(item) { return global.JSQueryListingsV152?.active?.()?JSON.stringify([item.propertyId,item.sourceSnapshotKey]):JSON.stringify([item.propertyId,item.key,item.memo,item.tradeType,item.saleCategory,item.deposit,item.rent,item.area,item.salePrice,item.sourceSnapshotKey]); }
  function selectionKey(item) { return typeof global.actionSelectionKeyV660 === 'function' ? global.actionSelectionKeyV660(item) : item.propertyId; }
  function orderedChoices(items) {
    var remaining = new Map(items.map(function(item) { return [selectionKey(item),item]; })), rows = [];
    // visibleListItems includes the entire sorted list, including virtual rows
    // outside the DOM. Keep display terms separate from the saved master IDs.
    (Array.isArray(global.visibleListItems) ? global.visibleListItems : []).forEach(function(item,index) {
      var key = selectionKey(item), master = remaining.get(key);
      if (!master) return;
      rows.push({master:master,item:item,position:index + 1}); remaining.delete(key);
    });
    remaining.forEach(function(item) { rows.push({master:item,item:item,position:0}); });
    return rows;
  }
  // The selected card may represent several verified whole-building masters.
  // Expand only its explicit membership, never other rows at the same address.
  function mergeScope(rows) {
    var ids = [];
    rows.forEach(function(row) {
      var members = row.item.wholeBuildingMembersV55;
      if (!Array.isArray(members) || !members.length) members = [row.master.propertyId];
      if (!members.includes(row.master.propertyId)) throw new Error('선택 카드의 원장 연결이 변경됐습니다. 다시 선택해 주세요.');
      members.forEach(function(id) { if (ids.indexOf(id) < 0) ids.push(id); });
    });
    if (ids.length > 51) throw new Error('선택 카드에 포함된 원장이 51개를 넘습니다. 선택 범위를 줄여 주세요.');
    var all = global.allItems || [];
    return ids.map(function(id) {
      var item = global.JSQueryListingsV152?.active?.()?global.JSQueryListingsV152.mutationRowV225(id):all.find(function(value) { return value.propertyId === id && !value.queryRowV152; });
      if (!item) throw new Error('선택 카드의 원본 자료를 아직 확인하지 못했습니다. 잠시 후 다시 선택해 주세요.');
      return item;
    });
  }
  function number(item,key) {
    var value = item[key];
    if (item.displayValuePresence && item.displayValuePresence[key] === false || value == null || value === '') return '미확인';
    return Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value).toLocaleString('ko-KR',{maximumFractionDigits:2}) : '미확인';
  }
  function plain(markup) { var template = document.createElement('template'); template.innerHTML = markup || ''; return template.content.textContent.trim(); }
  function photoUrl(value) {
    try { var url = new URL(value,global.location.href); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : ''; } catch (_) { return ''; }
  }
  function choice(row,index) {
    var item = row.item, label = document.createElement('label'), radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'mergePrimaryV99'; radio.value = row.master.propertyId; radio.checked = index === 0;
    var photo = document.createElement('span'); photo.className = 'merge-photo-v102'; photo.textContent = '사진 없음';
    var parts = global.JSUnifiedListingsV8 && global.JSUnifiedListingsV8.cardParts ? global.JSUnifiedListingsV8.cardParts(item) : {};
    var template = document.createElement('template'); template.innerHTML = parts.thumbnail || '';
    var existing = template.content.querySelector('img'), url = existing && photoUrl(existing.getAttribute('src') || existing.getAttribute('data-thumbnail-pending-v69'));
    if (url) {
      var img = document.createElement('img'); img.alt = '매물 사진'; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.onerror = function() { photo.textContent = '사진 없음'; }; img.src = url; photo.replaceChildren(img);
    }
    var info = document.createElement('span'); info.className = 'merge-info-v102';
    function line(className,text) { var node = document.createElement('span'); node.className = className; node.textContent = text; info.appendChild(node); }
    line('merge-position-v102',row.position ? '목록 ' + row.position + '번' : '현재 목록 밖 선택');
    line('merge-title-v102',[item.name || item.type,item.address].filter(Boolean).join(' · '));
    var room = item.sourceFloorVerifiedV1 ? item.advertisedRoomV1 : item.room;
    if (typeof global.formatListingRoomForCardV653 === 'function') room = global.formatListingRoomForCardV653(room,item.floor);
    var price = item.tradeType === 'sale' ? '매매 ' + number(item,'salePrice') + '만원' : '보 ' + number(item,'deposit') + ' / 월 ' + number(item,'rent');
    var area = item.tradeType === 'sale' && global.JSListingTradeV1 && global.JSListingTradeV1.saleAreaHtml
      ? plain(global.JSListingTradeV1.saleAreaHtml(item)) : number(item,'area') === '미확인' ? '면적 미확인' : number(item,'area') + '평';
    line('merge-condition-v102',[room,area,price].filter(Boolean).join(' · '));
    var verification = typeof global.isFieldVisitItem === 'function' && global.isFieldVisitItem(item) ? '미확인'
      : typeof global.isConfirmedVisitItem === 'function' && global.isConfirmedVisitItem(item) || typeof global.isGongsilBoxItem === 'function' && global.isGongsilBoxItem(item) ? '확인' : '';
    var source = plain(parts.sourceButton);
    line('merge-source-v102',[verification,/^(동일매물|원본 광고|미노출|원본 확인|사진|다시)/.test(source) ? source : ''].filter(Boolean).join(' · '));
    label.append(radio,photo,info); return label;
  }
  function sync() {
    var button = document.getElementById('mergeSelectedListingsBtnV99');
    if (button) button.disabled = busy || (global.JSQueryListingsV152?.active?.()?global.JSQueryListingsV152.selectedRows():selected()).length < 2;
  }
  function setBusy(value) {
    busy = value; submit.disabled = value; cancel.disabled = value;
    choices.querySelectorAll('input').forEach(function(input) { input.disabled = value; });
    submit.textContent = value ? '병합 저장 중…' : snapshot.length + '개 매물 병합'; sync();
  }
  function canReview() {
    return !document.querySelector('#unifiedDetailDrawerV8.open,#propertyEditModalV630.open,dialog[open]');
  }
  function ensure() {
    if (dialog) return;
    dialog = document.createElement('dialog'); dialog.id = 'selectedMergeDialogV99';
    dialog.setAttribute('aria-labelledby','selectedMergeTitleV99');
    dialog.innerHTML = '<h2 id="selectedMergeTitleV99">남길 대표매물 선택</h2><p>현재 매물목록의 위에서 아래 순서입니다. 남길 카드를 선택해 주세요. 원본 광고와 메모는 보존하며, 이후 광고관리에서 원본을 다시 분리할 수 있습니다.</p><div class="merge-choices-v99"></div><p class="merge-message-v99" role="status" aria-live="polite"></p><footer><button type="button" data-cancel>취소</button><button type="button" data-submit></button></footer>';
    choices = dialog.querySelector('.merge-choices-v99'); message = dialog.querySelector('.merge-message-v99');
    submit = dialog.querySelector('[data-submit]'); cancel = dialog.querySelector('[data-cancel]');
    cancel.addEventListener('click',function() { if (!busy) dialog.close(); });
    dialog.addEventListener('cancel',function(event) { if (busy) event.preventDefault(); });
    choices.addEventListener('change',function(event) { primary = event.target.value; requestId = ''; message.textContent = ''; });
    submit.addEventListener('click',save); document.body.appendChild(dialog);
  }
  function open() {
    if(!global.JSQueryListingsV152?.mutationRowV225&&global.JSQueryListingsV152?.guardSelected?.(open))return;
    ensure(); if (busy) return;
    var items = selected();
    if (items.length < 2 || items.length > 51) { global.alert('매물을 2~51개 선택해 주세요.'); return; }
    if (items.some(function(item) { return !item.propertyId; }) || new Set(items.map(function(item) { return item.propertyId; })).size !== items.length) {
      global.alert('저장된 서로 다른 대표매물을 선택해 주세요.'); return;
    }
    if (items.some(function(item) {
      var drafts = global.memoDraftValuesV655 || {}, pending = global.memoSavePendingKeysV655 || {};
      var memoKey = typeof global.memoItemKeyV104 === 'function' ? global.memoItemKeyV104(item) : item.key;
      return [memoKey,item.key].some(function(key) { return pending[key] || Object.prototype.hasOwnProperty.call(drafts,key) && drafts[key] !== String(item.memo || ''); });
    })) { global.alert('작성 중인 메모를 먼저 저장한 뒤 병합해 주세요.'); return; }
    var selectedMarket=market(items[0]);
    if (!selectedMarket||items.some(function(item) { return market(item) !== selectedMarket; })) { global.alert('상가임대·건물매매·토지매매는 같은 거래유형끼리 선택해 주세요.'); return; }
    var rows = orderedChoices(items);
    var members;
    try { members = mergeScope(rows); } catch (error) { global.alert(error.message); return; }
    if (members.some(function(item) {
      var drafts = global.memoDraftValuesV655 || {}, pending = global.memoSavePendingKeysV655 || {};
      var key = typeof global.memoItemKeyV104 === 'function' ? global.memoItemKeyV104(item) : item.key;
      return [key,item.key].some(function(value) { return pending[value] || Object.prototype.hasOwnProperty.call(drafts,value) && drafts[value] !== String(item.memo || ''); });
    })) { global.alert('작성 중인 메모를 먼저 저장한 뒤 병합해 주세요.'); return; }
    if (members.some(function(item) { return market(item) !== selectedMarket; })) { global.alert('선택 카드의 거래유형이 변경됐습니다. 다시 선택해 주세요.'); return; }
    snapshot = rows.map(function(row) {
      var item = row.item, original = item.unifiedFilterOriginalV2;
      var id = selectedMarket === 'lease' && !item.sourceAllUnavailableV1 && !item.unifiedCandidateOriginalCountV2 &&
        (item.querySelectedOriginalIdV152 || original?.originalId);
      return {id:row.master.propertyId,key:selectionKey(row.master),signature:signature(row.master),
        originalId:id && !String(id).startsWith('master:') ? String(id) : ''};
    });
    memberSnapshot = members.map(function(item) { return {id:item.propertyId,signature:signature(item)}; });
    scopeSnapshot = JSON.stringify(memberSnapshot.map(function(row) { return row.id; }).sort());
    account = email(); primary = snapshot[0].id; requestId = ''; choices.replaceChildren();
    rows.forEach(function(row,index) { choices.appendChild(choice(row,index)); });
    message.textContent = memberSnapshot.length > snapshot.length ? '선택한 ' + snapshot.length + '개 카드에 포함된 원장 ' + memberSnapshot.length + '개와 원본 광고를 함께 병합합니다.' : ''; setBusy(false); dialog.showModal();
  }
  async function save() {
    if (busy) return;
    var current = selected();
    if (!account || email() !== account || current.length !== snapshot.length || snapshot.some(function(row) {
      return !current.some(function(item) { return item.propertyId === row.id && signature(item) === row.signature; });
    })) { message.textContent = '선택 매물이나 계정이 변경됐습니다. 창을 닫고 다시 선택해 주세요.'; return; }
    var members;
    try { members = mergeScope(orderedChoices(current)); } catch (error) { message.textContent = error.message; return; }
    if (JSON.stringify(members.map(function(item) { return item.propertyId; }).sort()) !== scopeSnapshot || memberSnapshot.some(function(row) {
      return !members.some(function(item) { return item.propertyId === row.id && signature(item) === row.signature; });
    })) { message.textContent = '선택 카드의 원본 매물이 변경됐습니다. 창을 닫고 다시 선택해 주세요.'; return; }
    var primaryOriginalId = snapshot.find(function(row){return row.id===primary;})?.originalId;
    var retryKey=JSON.stringify([account,primary,primaryOriginalId,memberSnapshot.map(function(row){return row.signature;}).sort()]);
    requestId = requestId || (retryReceipt?.key===retryKey ? retryReceipt.id : 'selected-merge-' + global.crypto.randomUUID());
    setBusy(true); message.textContent = '원본 광고를 보존하며 한 번에 저장하고 있습니다.';
    var saved,previewV225,checkedV276=(global.selectedPrintKeys||[]).slice(),previewChecksV276,previewIntentV276;
    var generationV276=global.jsActionSelectionGenerationV162||0;
    function restoreChecksV276(){
      // The optimistic preview hides duplicate cards; their checks must return
      // on rollback. Never restore over a later user selection or navigation.
      var restore=email()===account&&generationV276===(global.jsActionSelectionGenerationV162||0)&&
        previewIntentV276===global.jsQueryListIntentV152&&JSON.stringify(global.selectedPrintKeys||[])===JSON.stringify(previewChecksV276);
      previewV225?.finish();
      if(restore){global.selectedPrintKeys=checkedV276.slice();global.syncPrintSelectionV162?.();}
      return restore;
    }
    try {
      previewV225=global.JSQueryListingsV152?.beginSourceMutationV225?.({sourceIds:memberSnapshot.map(function(row){return row.id;}).filter(function(id){return id!==primary;}),targetId:primary,whole:true});
      previewChecksV276=(global.selectedPrintKeys||[]).slice();previewIntentV276=global.jsQueryListIntentV152;
    } catch(error) { setBusy(false);message.textContent=error.message;return; }
    dialog.close();
    global.JSUnifiedListingsV8?.sourceSaveNoticeV323?.('선택매물 병합 저장 중…', 'working', true);
    try {
      saved = await global.JSDataAccessV6.mutate('consolidateExistingMasters', {
        selectedMerge:true,expectedAccountEmail:account,requestId:requestId,primaryMasterId:primary,
        ...(primaryOriginalId?{primaryOriginalIdV306:primaryOriginalId}:{}),
        duplicateMasterIds:memberSnapshot.map(function(row) { return row.id; }).filter(function(id) { return id !== primary; }),
        ...(global.JSQueryListingsV152?.active?.()?{expectedSourceKeysV225:Object.fromEntries(members.map(function(item){return[item.propertyId,item.sourceSnapshotKey];}))}:{})
      }, {errorMessage:'선택매물 병합 저장 실패'});
      if (!saved || saved.ok !== true || saved.persisted !== true) throw new Error(saved && saved.message || '병합 저장 결과를 확인하지 못했습니다.');
    } catch (error) {
      if(error.status===409&&error.payload?.code==='selected_merge_source_changed'&&global.JSQueryListingsV152?.refreshMergeSelectionV276){
        var chosen=primary,who=account,ids=memberSnapshot.map(function(row){return row.id;});
        retryReceipt=null;
        if(!restoreChecksV276()){setBusy(false);global.JSUnifiedListingsV8?.sourceSaveNoticeV323?.('원본 광고가 바뀌어 병합하지 못했습니다.', 'warning');return;}
        var recoveryIntent=global.jsQueryListIntentV152;
        requestId='';message.textContent='선택한 매물의 최신 조건을 확인하고 있습니다.';
        try{
          await global.JSQueryListingsV152.refreshMergeSelectionV276(ids);
          if(email()!==who||generationV276!==(global.jsActionSelectionGenerationV162||0)){setBusy(false);return;}
          setBusy(false);
          global.JSUnifiedListingsV8?.sourceSaveNoticeV323?.('원본 광고가 바뀌었습니다. 대표매물과 조건을 다시 확인해 주세요.', 'warning');
          if(!canReview())return;
          open();if(!dialog.open)return;
          var radio=Array.from(choices.querySelectorAll('input')).find(function(input){return input.value===chosen;});
          if(radio){radio.checked=true;primary=chosen;}
          message.textContent='원본 광고가 갱신되어 최신 조건을 가져왔습니다. 남길 대표매물과 조건을 다시 확인한 뒤 병합해 주세요.';
        }catch(refreshError){
          setBusy(false);message.textContent=refreshError.message||'최신 조건을 확인하지 못했습니다. 다시 선택해 주세요.';
          if(email()===who&&generationV276===(global.jsActionSelectionGenerationV162||0)){
            if(refreshError.code==='SELECTED_MERGE_MISSING')global.alert(message.textContent);
            else if(refreshError.code!=='QUERY_SUPERSEDED'&&recoveryIntent===global.jsQueryListIntentV152&&canReview())dialog.showModal();
          }
        }
        return;
      }
      // A disconnected response is ambiguous. Read this exact receipt; never
      // issue a second write automatically. Manual retry keeps the same ID.
      try {
        var receipt = await global.JSDataAccessV6.read('mutationStatus',{requestId:requestId},{cache:'no-store'});
        var result = receipt && receipt.result;
        saved = result && (result.result || result);
        if (!receipt.ready || !saved || saved.persisted !== true) throw error;
      } catch (_) {
        retryReceipt={key:retryKey,id:requestId};
        var restoreV276=restoreChecksV276();
        message.textContent = (error.message || '저장 응답이 지연됩니다.') + ' 다시 누르면 같은 요청의 결과를 확인합니다.';
        setBusy(false);
        if(email()===account){
          global.JSUnifiedListingsV8?.sourceSaveNoticeV323?.(message.textContent,'warning');
          if(restoreV276&&canReview())dialog.showModal();
        }
        return;
      }
    }
    // Clear before publishing any success; another tab/reload must reject the
    // pre-merge IndexedDB snapshot even if local deletion finishes later.
    retryReceipt=null;
    if (email() !== account) { previewV225?.finish(); setBusy(false); dialog.close(); return; }
    if (global.JSInitialListingsCacheV1) Promise.resolve(global.JSInitialListingsCacheV1.clear()).catch(function() {});
    if (global.JSRemapMergedListReferencesV99) global.JSRemapMergedListReferencesV99(saved.keyMap || {});
    var savedKeys=snapshot.map(function(row){return row.key;});global.selectedPrintKeys=(global.selectedPrintKeys||[]).filter(function(key){return !savedKeys.includes(key);});global.syncPrintSelectionV162?.();
    setBusy(false); dialog.close(); sync();
    previewV225?.saved();global.JSUnifiedListingsV8.finishSelectedMerge(saved);
    if (global.JSListingCoverV85 && global.JSListingCoverV85.reload) global.JSListingCoverV85.reload().catch(function() {});
  }
  global.JSSelectedListingMergeV99 = {open:open,sync:sync}; sync();
})(window);
