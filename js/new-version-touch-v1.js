/* What answers the hand (/new): fields that fill from a text, files dropped on
 * the window, the stamp of a finished contract, the way of a visit, pictures of
 * the kinds of map, minutes on foot, a copied number, a held button before a
 * deletion, and what was changed but not saved. All saving, asking and reading
 * stay with the app; nothing here touches the list, the markers or a photo.
 */
(function(global) {
  'use strict';
  var document = global.document, WALK = 67, HOLD = 1000;
  function byId(id) { return document.getElementById(id); }
  function node(tag, name, text) { var one = document.createElement(tag); if (name) one.className = name; if (text != null) one.textContent = text; return one; }
  function button(name, text, run) { var one = node('button', name, text); one.type = 'button'; one.addEventListener('click', run); return one; }
  function watch(target, run, how) { if (!target) return; new MutationObserver(run).observe(target, how || {childList: true}); run(); }

  // ---- A new listing from a text ----
  var ASKED = {qaAddress: 1, qaRoom: 1, qaArea: 1, qaDeposit: 1, qaRent: 1, qaFee: 1, qaPremium: 1, qaSalePrice: 1, qaLandlordPhone: 1};
  function clear(grid) { grid.querySelectorAll('[data-nv-filled], [data-nv-miss]').forEach(function(one) { one.removeAttribute('data-nv-filled'); one.removeAttribute('data-nv-miss'); }); var say = grid.querySelector('.nv-fill-say'); if (say) say.textContent = ''; }
  function fill(grid, read, run) {
    var say = grid.querySelector('.nv-fill-say'), raw = byId('qaRaw');
    if (!say) {
      say = node('p', 'nv-fill-say'); say.setAttribute('role', 'status'); read.after(say);
      grid.addEventListener('input', function(event) { var box = event.target.parentElement; if (box && box.hasAttribute('data-nv-miss') && event.target.value.trim()) box.removeAttribute('data-nv-miss'); });
      var modal = byId('quickAddModal'), again = modal.querySelector('.reset-quick-btn'); if (again) again.addEventListener('click', function() { clear(grid); });
      new MutationObserver(function() { if (!modal.offsetWidth) clear(grid); }).observe(modal, {attributes: true, attributeFilter: ['class', 'style']});
    }
    clear(grid); run(); if (!raw.value.trim()) return;
    var full = 0, fields = Array.from(grid.querySelectorAll('input')).filter(function(one) { return ASKED[one.id] && one.offsetWidth; });
    fields.forEach(function(one) { var box = one.parentElement; if (one.value.trim()) { box.style.setProperty('--n', full); full += 1; box.setAttribute('data-nv-filled', ''); } else box.setAttribute('data-nv-miss', ''); });
    say.textContent = fields.length + '칸 중 ' + full + '칸이 찼습니다' + (full < fields.length ? '. 노란 칸은 글에 없던 것입니다' : '');
  }

  // ---- Files dropped on the attachments ----
  function dropping(dialog) {
    if (dialog.nvDrop) return; dialog.nvDrop = true; var add = dialog.querySelector('[data-add]'), said = dialog.querySelector('[role=status]'), files = dialog.querySelector('[data-files]'); if (!add || !said || !files) return;
    var place = node('p', 'nv-drop', '파일을 여기로 끌어다 놓아도 됩니다'); files.before(place);
    function carries(event) { return event.dataTransfer && Array.from(event.dataTransfer.types).indexOf('Files') >= 0; }
    // A file that misses the place must not replace the page.
    dialog.addEventListener('dragover', function(event) { if (!carries(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = add.disabled ? 'none' : 'copy'; if (!add.disabled) { dialog.setAttribute('data-nv-over', ''); place.textContent = '여기에 놓으세요'; } });
    function off() { dialog.removeAttribute('data-nv-over'); place.textContent = '파일을 여기로 끌어다 놓아도 됩니다'; }
    dialog.addEventListener('dragleave', function(event) { if (!dialog.contains(event.relatedTarget)) off(); });
    dialog.addEventListener('drop', function(event) {
      if (!carries(event)) return; event.preventDefault(); off(); var given = event.dataTransfer.files; if (add.disabled || !given.length) return;
      // The app asks for files with a chooser of its own; it gets these instead,
      // and tests, sends and lists them as it does with chosen ones.
      var ask = global.HTMLInputElement.prototype.click;
      global.HTMLInputElement.prototype.click = function() { if (this.type !== 'file' || !dialog.contains(this)) return ask.call(this); this.files = given; this.dispatchEvent(new Event('change')); };
      try { add.click(); } finally { global.HTMLInputElement.prototype.click = ask; }
    });
    // How far a file is, is not known: the bar only says that it is on its way.
    watch(said, function() { var text = said.textContent, now = /첨부 중/.test(text) ? 'busy' : /^첨부했습니다/.test(text) ? 'done' : ''; if (now) dialog.dataset.nvSending = now; else delete dialog.dataset.nvSending; }, {childList: true, characterData: true, subtree: true});
  }

  // ---- The stamp of a finished contract ----
  var stamp = null, leaving = 0;
  function away() { global.clearTimeout(leaving); if (stamp) stamp.remove(); stamp = null; }
  function stay(time) { global.clearTimeout(leaving); leaving = global.setTimeout(away, time); }
  function finished(rows) {
    away(); var one = rows.length === 1 && rows[0], box = stamp = node('aside', 'nv-stamp'), text = node('div'), title = node('b', '', one ? [one.address, one.room].filter(Boolean).join(' ') || one.name || '고른 매물' : rows.length + '개 매물'), more = node('p', '', one ? '계약완료로 저장했습니다' : '계약완료로 저장했습니다. 되돌리기는 운영현황의 변경이력에 있습니다');
    box.setAttribute('role', 'status'); var mark = node('i', '', '계약완료'); mark.setAttribute('aria-hidden', 'true'); text.append(title, more); box.append(mark, text);
    if (one) box.append(button('nv-stamp-undo', '되돌리기', function(event) { undo(one, box, more, event.currentTarget); }));
    var close = button('nv-stamp-close', '×', away); close.setAttribute('aria-label', '닫기'); box.append(close); document.body.append(box); stay(12000);
  }
  function undo(row, box, more, press) {
    var own = (global.allItems || []).find(function(one) { return String(one.propertyId) === String(row.propertyId); }), key = own && own.key || row.key, end = Date.now() + 30000; global.clearTimeout(leaving); press.disabled = true; more.textContent = '되돌리는 중입니다'; global.toggleDoneStatus(encodeURIComponent(key), false);
    (function look() {
      if (stamp !== box) return; var item = global.getItemByKeyForStatus(key), waits = global.doneTogglePendingKeys && global.doneTogglePendingKeys[key];
      if (item && item.state !== '계약완료' && !waits) { box.setAttribute('data-off', ''); more.textContent = '계약완료를 풀었습니다' + (row.state && row.state !== '미확인' ? '. ' + row.state + ' 표시는 다시 골라 주세요' : ''); press.remove(); stay(6000); return; }
      if (Date.now() > end) { more.textContent = '되돌렸는지 확인하지 못했습니다. 매물 상태를 확인해 주세요'; press.disabled = false; stay(12000); return; }
      global.setTimeout(look, 200);
    })();
  }
  function contracts() {
    var query = global.JSQueryListingsV152, save = query && query.setSelectedStateV225; if (typeof save !== 'function' || Object.isFrozen(query)) return;
    query.setSelectedStateV225 = function(next, ids) {
      if (next !== '계약완료') return save.apply(this, arguments);
      var rows = (ids ? ids.map(function(id) { return query.lookup('property:' + id); }) : query.selectedRows()).filter(function(row) { return row && row.state !== '계약완료'; }).map(function(row) { return Object.assign({}, row); });
      return Promise.resolve(save.apply(this, arguments)).then(function(done) { if (done === true && rows.length) finished(rows); return done; });
    };
  }

  // ---- The way of a visit ----
  function visiting(list) {
    var before = [];
    watch(list, function() {
      var all = Array.from(list.querySelectorAll('.aiv-route-item')), now = all.map(function(one) { return one.classList.contains('done') ? 'done' : one.classList.contains('hold') ? 'hold' : ''; });
      if (before.length === now.length) all.forEach(function(one, at) { if (now[at] && now[at] !== before[at]) one.setAttribute('data-nv-just', ''); });
      before = now;
    });
    var title = byId('aivCompleteTitle'); if (!title) return;
    watch(title, function() {
      var old = title.parentElement.querySelector('.nv-visit-sum'); if (old) old.remove(); if (!before.length || !byId('aiVisitWorkspace').classList.contains('open')) return;
      var done = before.filter(function(one) { return one === 'done'; }).length, hold = before.filter(function(one) { return one === 'hold'; }).length, left = before.length - done - hold, box = node('div', 'nv-visit-sum'), bar = node('div'), text = node('p');
      bar.setAttribute('aria-hidden', 'true'); [['done', done, '본 곳'], ['hold', hold, '미룬 곳'], ['left', left, '안 본 곳']].forEach(function(one) { if (!one[1]) return; var part = node('i'); part.dataset.k = one[0]; part.style.setProperty('--g', one[1]); bar.append(part); var name = node('span', '', one[2] + ' ' + one[1]); name.dataset.k = one[0]; text.append(name); });
      box.append(bar, text); title.after(box);
    });
  }

  // ---- Pictures of the kinds of map ----
  var LOOKS = {
    normal: '<rect width="64" height="44" fill="#eef1ea"/><path d="M0 9c20 8 40-8 64 3" stroke="#a9d0e8" stroke-width="7" fill="none"/><path d="M0 30h64M25 0v44M50 14v30" stroke="#fff" stroke-width="5"/><path d="M0 30h64" stroke="#ffd980" stroke-width="3"/>',
    satellite: '<rect width="64" height="44" fill="#4f6b45"/><path d="M0 0h27v19H0z" fill="#6f8357"/><path d="M36 22h28v22H36z" fill="#3a5636"/><path d="M0 30h64M31 0v44" stroke="#8d8d85" stroke-width="4"/><path d="M5 4h8v7H5zM17 5h7v9h-7zM40 5h9v9h-9zM53 7h7v12h-7zM6 35h10v6H6z" fill="#d6d2c6"/>',
    district: '<rect width="64" height="44" fill="#fff"/><path d="M0 0h29v20H0z" fill="#ffe6a3"/><path d="M29 0h35v20H29z" fill="#f7bcc4"/><path d="M0 20h42v24H0z" fill="#ffe6a3"/><path d="M42 20h22v24H42z" fill="#bfe0b8"/><path d="M0 20h64M29 0v20M42 20v24M14 0v20M46 0v20M20 20v24M0 32h20" stroke="#8c5a5a" fill="none"/>',
    terrain: '<rect width="64" height="44" fill="#e3ecd2"/><path d="M8 44c0-26 14-37 25-37s24 13 25 37M17 44c0-18 8-28 16-28s16 11 17 28M26 44c0-9 3-17 7-17s8 8 8 17" fill="none" stroke="#8a9f62" stroke-width="2"/>'
  };
  function kinds() { document.querySelectorAll('#saleMapViewsV3 [data-sale-map-view]').forEach(function(one) { var look = LOOKS[one.dataset.saleMapView]; if (!look || one.querySelector('svg')) return; one.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 64 44" aria-hidden="true">' + look + '</svg>'); }); }

  // ---- Minutes on foot beside a measured distance ----
  function walking() {
    var value = byId('mapMeasureStatusValueV657'), title = byId('mapMeasureStatusTitleV657'); if (!value || !title) return; var foot = node('span', 'nv-walk'); foot.hidden = true; value.after(foot);
    watch(value, function() { var found = title.textContent === '거리측정' && /([\d,.]+)\s*(km|m)$/.exec(value.textContent), far = found ? Number(found[1].replace(/,/g, '')) * (found[2] === 'km' ? 1000 : 1) : 0; foot.hidden = !far; foot.textContent = far ? '걸어서 약 ' + Math.max(1, Math.ceil(far / WALK)) + '분' : ''; foot.title = '1분에 67m를 걷는 것으로 셌습니다. 신호등과 언덕은 빠져 있습니다'; });
  }

  // ---- Copying a number ----
  function copy(text) {
    function old() { var box = node('textarea'); box.value = text; box.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('dialog[open]') || document.body).append(box); box.select(); var done = document.execCommand('copy'); box.remove(); if (!done) throw new Error('copy'); }
    return global.navigator.clipboard && global.navigator.clipboard.writeText ? global.navigator.clipboard.writeText(text).catch(old) : Promise.resolve().then(old);
  }
  function numbers(body) {
    watch(body, function() {
      body.querySelectorAll('a.list-contact-row-v654').forEach(function(row) {
        var number = row.querySelector('.list-contact-number-v8 strong'); if (!number || row.nextElementSibling && row.nextElementSibling.classList.contains('nv-copy')) return; var text = number.textContent.trim(), back = 0;
        var press = button('nv-copy', '복사', function(event) { event.stopPropagation(); global.clearTimeout(back); copy(text).then(function() { press.dataset.now = 'done'; press.textContent = '복사됨'; }, function() { press.textContent = '복사 안 됨'; }).then(function() { back = global.setTimeout(function() { delete press.dataset.now; press.textContent = '복사'; }, 1400); }); });
        press.setAttribute('aria-live', 'polite'); row.after(press);
      });
      body.toggleAttribute('data-nv-copies', !!body.querySelector('.nv-copy'));
    });
  }

  // ---- Deleting: the button is held for a second, then the app asks as before ----
  var DELETES = '#propertyEditDeleteBtnV648, [data-sale-edit-delete]', held = null, passed = false;
  function telling(press) { var one = press.nvSay; if (!one || !one.isConnected) { one = press.nvSay = node('p', 'nv-hold-say'); one.setAttribute('role', 'status'); press.parentElement.before(one); } return one; }
  function hold(press) {
    if (held || press.disabled) return; telling(press).textContent = '계속 누르고 있으면 삭제를 물어봅니다'; press.setAttribute('data-nv-holding', '');
    held = {press: press, timer: global.setTimeout(function() { held = null; press.removeAttribute('data-nv-holding'); telling(press).textContent = ''; passed = true; try { press.click(); } finally { passed = false; } }, HOLD)};
  }
  function release() { if (!held) return; global.clearTimeout(held.timer); held.press.removeAttribute('data-nv-holding'); telling(held.press).textContent = '손을 떼서 멈췄습니다. 지우지 않았습니다'; held = null; }
  function own(event) { return event.target.closest && event.target.closest(DELETES); }
  document.addEventListener('pointerdown', function(event) { var press = own(event); if (press && event.button === 0) hold(press); }, true);
  ['pointerup', 'pointercancel'].forEach(function(name) { document.addEventListener(name, release, true); });
  document.addEventListener('pointerout', function(event) { if (held && own(event) === held.press && !held.press.contains(event.relatedTarget)) release(); }, true);
  document.addEventListener('contextmenu', function(event) { if (own(event)) event.preventDefault(); }, true);
  document.addEventListener('keydown', function(event) { var press = own(event); if (!press || event.key !== ' ' && event.key !== 'Enter') return; event.preventDefault(); if (!event.repeat) hold(press); }, true);
  document.addEventListener('keyup', function(event) { if (event.key === ' ' || event.key === 'Enter') { if (own(event)) event.preventDefault(); release(); } }, true);
  global.addEventListener('blur', release);
  // A click of a finger or mouse is not enough. One without either (a reader for
  // the blind) cannot be held and still meets the question of the app.
  document.addEventListener('click', function(event) { if (!own(event) || passed || event.detail === 0) return; event.preventDefault(); event.stopImmediatePropagation(); }, true);

  // ---- Closing with changes that are not saved ----
  var asking = null, let_go = false;
  function shut() { if (asking) asking.close(); }
  function changed(form) {
    return Array.from(form.querySelectorAll('label[data-nv-was]')).map(function(label) {
      var field = label.querySelector('input:not([type="checkbox"], [type="radio"]), select, textarea'), name = label.cloneNode(true); if (!field) return null;
      name.querySelectorAll('input, select, textarea, small, button, [hidden]').forEach(function(one) { one.remove(); });
      var value = field.tagName === 'SELECT' ? field.selectedOptions[0] && field.selectedOptions[0].textContent : field.value.trim();
      return {name: (label.dataset.word || name.textContent).replace(/\s+/g, ' ').replace(/\s*\(.*$/, '').trim() || '고친 칸', was: label.dataset.nvWas === '고침' ? null : label.dataset.nvWas === '전에는 빈칸' ? '빈칸' : label.dataset.nvWas.replace(/^전 /, ''), now: value || '빈칸'};
    }).filter(Boolean);
  }
  // True when the window stays and the question stands in front of it.
  function ask(form, save, close) {
    if (let_go || asking || !save || save.disabled) return false; var rows = changed(form); if (!rows.length) return false;
    var dialog = asking = node('dialog', 'nv-unsaved'), title = node('h2', '', '저장하지 않은 것이 ' + rows.length + '곳 있습니다'), list = node('ul'), ways = node('div'); title.id = 'nvUnsavedTitle'; dialog.setAttribute('aria-labelledby', title.id);
    rows.forEach(function(row) { var one = node('li'); one.append(node('span', '', row.name)); if (row.was !== null) one.append(node('s', '', row.was), node('b', '', row.now)); else one.append(node('b', '', '글을 고쳤습니다')); list.append(one); });
    var keep = button('nv-unsaved-save', '저장하고 닫기', function() { shut(); save.click(); });
    ways.append(keep, button('', '계속 고치기', shut), button('nv-unsaved-drop', '저장 안 하고 닫기', function() { shut(); let_go = true; try { close(); } finally { let_go = false; } }));
    dialog.append(title, list, ways); dialog.addEventListener('close', function() { dialog.remove(); asking = null; }); document.body.append(dialog); dialog.showModal(); keep.focus(); return true;
  }
  function lease() { var modal = byId('propertyEditModalV630'); return modal && modal.classList.contains('open') ? modal : null; }
  function leaving_lease(event, close) { var modal = lease(); if (modal && ask(modal, byId('propertyEditSaveBtnV630'), close)) { event.preventDefault(); event.stopImmediatePropagation(); } }
  document.addEventListener('click', function(event) {
    if (!event.target.closest) return; var out = event.target.closest('.property-edit-backdrop-v630, .property-edit-close-v630, .property-edit-cancel-v630'); if (out) { leaving_lease(event, function() { out.click(); }); return; }
    var cancel = event.target.closest('[data-sale-edit-cancel], .sale-property-edit-v1 [aria-label="닫기"]'), dialog = cancel && cancel.closest('dialog');
    if (dialog && ask(dialog, dialog.querySelector('[data-sale-edit-save]'), function() { cancel.click(); })) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('cancel', function(event) { var dialog = event.target; if (dialog.matches && dialog.matches('.sale-property-edit-v1') && ask(dialog, dialog.querySelector('[data-sale-edit-save]'), function() { dialog.close(); })) event.preventDefault(); }, true);
  global.addEventListener('keydown', function(event) {
    if (event.key !== 'Escape' || !lease()) return; if (asking) { event.stopPropagation(); return; }
    if (!document.querySelector('dialog[open]')) leaving_lease(event, function() { global.closePropertyEditModalV630(); });
  }, true);
  global.addEventListener('popstate', shut);

  var FOUND = {listingAttachmentsDialogV181: dropping, listContactModalV654: function(modal) { numbers(modal.querySelector('#listContactBodyV654')); }, aiVisitWorkspace: function() { visiting(byId('aivRouteList')); }};
  function look() { Object.keys(FOUND).forEach(function(id) { var one = byId(id); if (!one) return; var run = FOUND[id]; delete FOUND[id]; run(one); }); }
  function start() { kinds(); walking(); contracts(); watch(document.body, function(seen, self) { look(); if (self && !Object.keys(FOUND).length) self.disconnect(); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
  global.JSTouchV1 = {fill: fill};
})(window);
