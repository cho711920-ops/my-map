/* A heart on the photo of every card. A press asks for the folder in a small
 * window beside it, and nothing is saved before a folder is chosen. Folders are
 * read and saved by the existing store of favourites, per account. */
(function(global) {
  'use strict';
  if (document.documentElement.dataset.ui !== 'new' || global.JSFavoriteHeartV1) return;
  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3C8.2 17.4 3.500 13.700 3.500 9.300 3.500 6.600 5.500 4.700 8 4.700c1.700 0 3.200.9 4 2.300.8-1.400 2.300-2.300 4-2.300 2.500 0 4.500 1.900 4.500 4.600 0 4.400-4.700 8.100-8.500 11z"/></svg>';
  var panel = null, heart = null, row = null, fresh = false, empty = false, waiting = 0, loved = '', shown = false, leaving = 0;

  function phone() { return !!(global.JSNewVersionV1 && global.JSNewVersionV1.isPhone()); }
  function folders() { var store = global.JSV6ListStore, lists = store && store.load('favorite'); return Array.isArray(lists) ? lists : []; }
  // Older folders name a listing by its key, newer ones by its number.
  function namesOf(item) { return [item.propertyId ? 'property:' + item.propertyId : '', String(item.key || '')].filter(Boolean); }
  function holds(folder, item) { var names = namesOf(item); return (folder.itemKeys || []).some(function(key) { return names.indexOf(String(key)) >= 0; }); }

  // wanted(folder, holdsIt) says whether the folder holds the listing from now
  // on. Copies are saved, so a refused save leaves the folders as they were.
  function save(item, wanted, added) {
    var names = namesOf(item), at = new Date().toISOString();
    if (!names.length) return false;
    var next = folders().map(function(folder) {
      var has = holds(folder, item), want = wanted(folder, has); if (has === want) return folder;
      var keys = (folder.itemKeys || []).filter(function(key) { return names.indexOf(String(key)) < 0; });
      return Object.assign({}, folder, {itemKeys: want ? keys.concat(names[0]) : keys, updatedAt: at});
    });
    if (added) next.push({id: added.id, name: added.name, itemKeys: [names[0]], createdAt: at, updatedAt: at});
    var store = global.JSV6ListStore, saved = false, pressed = heart, was = pressed && pressed.getAttribute('aria-pressed') === 'true';
    try { saved = !!store && store.save('favorite', next) !== false; } catch (error) { console.error('찜 저장 실패', error); }
    // Only a list that shows one folder changes its rows.
    if (saved && global.favoriteOnly && typeof global.applyFilter === 'function') global.applyFilter();
    // The photo answered the press already, so it only turns red here; the folder is what moves now.
    if (saved && pressed && !paint(pressed, item) && was && global.JSGraphV1) global.JSGraphV1.heart(pressed, false);
    return saved;
  }

  function paint(button, item) {
    var on = typeof global.isFavorite === 'function' && !!global.isFavorite(item);
    if (button.getAttribute('aria-pressed') !== String(on)) button.setAttribute('aria-pressed', String(on));
    return on;
  }
  function mark(card, item) {
    var button = card.querySelector(':scope > .nv-heart');
    if (!button) {
      button = document.createElement('button'); button.type = 'button'; button.className = 'nv-heart';
      button.setAttribute('aria-label', '찜'); button.setAttribute('aria-haspopup', 'dialog'); button.innerHTML = HEART; card.append(button);
    }
    paint(button, item);
    // A folder shown on the map: its removal goes beside the memo, away from the address.
    var remove = card.querySelector('.item-compact-head-v650 > .favorite-map-remove-v1'), memo = card.querySelector('.item-action-row > .item-memo-toggle');
    if (remove && memo) { memo.before(remove); memo.parentNode.classList.add('nv-with-remove'); }
  }
  function sync() {
    document.querySelectorAll('#list .item > .nv-heart').forEach(function(button) {
      var card = button.parentNode, item = card.__listItemV132; if (!item) return;
      var on = paint(button, item); if (global.JSDesignReviewV261) global.JSDesignReviewV261.favoriteBadge(card, on);
    });
    if (!row || waiting) return;
    draw();
    // The folders of the account came after the window had asked for a first one.
    if (empty && folders().length) { empty = false; naming(false); say('어느 폴더에 담을까요?'); place(); }
  }

  function say(text) { panel.querySelector('p').textContent = text; }
  function build() {
    panel = document.createElement('section'); panel.id = 'nvFavorite'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '찜 폴더');
    panel.innerHTML = '<p role="status"></p><div></div><footer><button type="button" data-fav="new">+ 새 폴더</button><button type="button" data-fav="off">찜 취소</button></footer>' +
      '<form><input type="text" maxlength="30" placeholder="새 폴더 이름" aria-label="새 폴더 이름" autocomplete="off"><button type="submit">만들기</button></form>';
    document.body.append(panel);
    panel.addEventListener('click', function(event) {
      var button = event.target.closest('button'); if (!button || !row) return;
      if (button.dataset.folder) choose(button.dataset.folder);
      else if (button.dataset.fav === 'new') { stay(); naming(true); }
      else if (button.dataset.fav === 'off') { if (save(row, function() { return false; })) close(true); else say('저장하지 못했습니다. 다시 눌러 주세요.'); }
    });
    panel.querySelector('form').addEventListener('submit', function(event) { event.preventDefault(); create(); });
  }
  function naming(open) {
    panel.toggleAttribute('data-naming', open);
    if (open) { var input = panel.querySelector('input'); input.value = ''; place(); input.focus({preventScroll: true}); }
  }
  function draw() {
    var box = panel.querySelector('div'), lists = folders(), focused = document.activeElement && document.activeElement.dataset.folder;
    box.replaceChildren.apply(box, lists.map(function(folder) {
      var button = document.createElement('button'); button.type = 'button'; button.dataset.folder = String(folder.id);
      button.textContent = folder.name; button.setAttribute('aria-pressed', String(holds(folder, row)));
      if (loved === String(folder.id) && holds(folder, row)) { var sign = document.createElement('i'); sign.innerHTML = HEART; if (shown) sign.setAttribute('data-still', ''); shown = true; button.append(sign); button.setAttribute('data-nv-loved', ''); }
      return button;
    }));
    if (focused) { var again = Array.prototype.find.call(box.children, function(one) { return one.dataset.folder === focused; }); if (again) again.focus({preventScroll: true}); }
    panel.toggleAttribute('data-none', !lists.some(function(folder) { return holds(folder, row); }));
  }
  // Kept: the folder shows its heart, and two seconds later the window goes by itself.
  function kept(id, name) {
    loved = id; shown = false; naming(false); draw(); say('‘' + name + '’ 폴더에 담았습니다'); place(); fresh = false;
    var at = panel.querySelector('[data-nv-loved]'); if (at) at.scrollIntoView({block: 'nearest'});
    stay(); leaving = setTimeout(function() { close(panel.contains(document.activeElement)); }, 2000);
  }
  function stay() { clearTimeout(leaving); leaving = 0; }
  function choose(id) {
    var folder = folders().find(function(one) { return String(one.id) === id; }); if (!folder) return;
    var had = holds(folder, row), name = '‘' + folder.name + '’ 폴더';
    // In no folder yet: the press on a folder is all there is to do. A listing kept
    // before can be in several folders, so there each one is switched alone.
    stay(); loved = '';
    if (!save(row, function(one, has) { return one === folder ? !had : has; })) { say('저장하지 못했습니다. 다시 눌러 주세요.'); return; }
    if (had) { draw(); say(name + '에서 뺐습니다'); } else kept(id, folder.name);
  }
  function create() {
    var input = panel.querySelector('input'), name = input.value.trim(), id = 'fav_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    if (!name) { say('폴더 이름을 적어 주세요'); input.focus(); return; }
    if (folders().some(function(one) { return String(one.name || '').trim() === name; })) { say('같은 이름의 폴더가 있습니다'); input.focus(); return; }
    if (!save(row, function(one, has) { return has; }, {id: id, name: name})) { say('저장하지 못했습니다. 다시 눌러 주세요.'); return; }
    kept(id, name);
  }

  // Beside the list, over the map: the hearts of the next rows stay in reach. A
  // phone has it at the bottom, and at the top while a name is typed (see the css).
  function place() {
    panel.toggleAttribute('data-phone', phone());
    if (!heart || !heart.isConnected || phone()) return;
    var from = heart.getBoundingClientRect(), wide = panel.offsetWidth, high = panel.offsetHeight, list = document.getElementById('sidebar').getBoundingClientRect(), left = Math.max(from.right, list.right) + 2, top = from.top - 40;
    if (left + wide > global.innerWidth - 8) { left = Math.max(8, Math.min(from.left, global.innerWidth - wide - 8)); top = from.bottom + 4; if (top + high > global.innerHeight - 8) top = from.top - high - 4; }
    panel.style.left = Math.round(left) + 'px'; panel.style.top = Math.round(Math.max(8, Math.min(top, global.innerHeight - high - 8))) + 'px';
  }
  function open(button, item, keyboard) {
    if (!panel) build();
    if (heart) heart.removeAttribute('aria-expanded');
    heart = button; row = item; fresh = empty = false; clearTimeout(waiting); waiting = 0; stay(); loved = '';
    // The rows stand a moment before the store of folders: the press is carried out when it is there.
    if (!global.JSV6ListStore) {
      panel.hidden = false; naming(false); panel.querySelector('div').replaceChildren(); panel.setAttribute('data-wait', ''); say('찜 폴더를 불러오는 중입니다'); place();
      heart.setAttribute('aria-expanded', 'true');
      waiting = setTimeout(function again() { if (row !== item) return; if (global.JSV6ListStore) open(button, item, keyboard); else waiting = setTimeout(again, 100); }, 100);
      return;
    }
    panel.removeAttribute('data-wait');
    fresh = !folders().some(function(one) { return holds(one, item); }); empty = !folders().length;
    var words = !fresh ? '찜한 매물' : empty ? '담을 폴더를 먼저 만들어 주세요' : '어느 폴더에 담을까요?';
    panel.hidden = false; naming(false); draw(); say(words); heart.setAttribute('aria-expanded', 'true');
    if (empty) naming(true); else place();
    if (keyboard && !panel.hasAttribute('data-naming')) (panel.querySelector('[data-folder][aria-pressed="true"]') || panel.querySelector('[data-folder]')).focus({preventScroll: true});
  }
  function close(back) {
    if (!row) return;
    var last = heart; clearTimeout(waiting); waiting = 0; stay(); loved = ''; panel.hidden = true; row = heart = null; last.removeAttribute('aria-expanded');
    if (back && last.isConnected) last.focus({preventScroll: true});
  }

  // Before the card opens its detail.
  document.addEventListener('click', function(event) {
    var button = event.target.closest && event.target.closest('#list .item > .nv-heart'), item = button && button.parentNode.__listItemV132;
    if (!button) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (!item || button.parentNode.inert) return;
    if (button === heart) { close(); return; }
    open(button, item, event.detail === 0);
    if (global.JSGraphV1) global.JSGraphV1.heart(button, true);
  }, true);
  document.addEventListener('pointerdown', function(event) { if (row && !panel.contains(event.target) && !(event.target.closest && event.target.closest('.nv-heart'))) close(); }, true);
  document.addEventListener('keydown', function(event) {
    if (!row || event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault(); event.stopImmediatePropagation(); close(true);
  }, true);
  // The keyboard of a phone changes the window while a name is typed.
  function typing() { return phone() && panel && panel.hasAttribute('data-naming'); }
  // A press that still waits for the folders is not lost when the list moves.
  document.addEventListener('scroll', function(event) { if (row && !waiting && !typing() && !panel.contains(event.target) && event.target.contains && event.target.contains(heart)) close(); }, true);
  global.addEventListener('resize', function() { if (!waiting && !typing()) close(); });
  global.addEventListener('js-v6-list-store-change', function(event) { if (event.detail && event.detail.type === 'favorite') sync(); });

  // The window of all folders, before there is one: how to begin.
  function begin(modal) {
    var none = modal.querySelector('.unified-favorite-empty-v7'), chosen = /선택/.test(modal.querySelector('#unifiedFavoriteSelectedV7').textContent), name = modal.querySelector('#unifiedFavoriteNameV7');
    modal.querySelector('.unified-favorite-dialog-v7').toggleAttribute('data-nv-begin', !!none);
    name.setAttribute('aria-label', '새 폴더 이름'); name.placeholder = none && !phone() ? '새 폴더 이름 (예: 괴정동 1층 손님용)' : '새 폴더 이름';
    if (!none) return;
    none.querySelector('strong').dataset.word = chosen ? '담을 폴더를 만들어 주세요' : '아직 찜한 매물이 없습니다';
    none.querySelector('span').dataset.word = chosen ? '폴더를 만들면 고른 매물을 담을 수 있습니다' : '폴더를 먼저 만들고, 매물 사진의 하트를 누르면\n담을 폴더를 고를 수 있습니다';
  }
  new MutationObserver(function(seen, watch) {
    var modal = document.getElementById('unifiedFavoriteModalV7'); if (!modal) return;
    watch.disconnect(); new MutationObserver(function() { begin(modal); }).observe(modal, {childList: true, subtree: true}); begin(modal);
  }).observe(document.body, {childList: true});

  global.JSFavoriteHeartV1 = {mark: mark, close: close};
})(window);
