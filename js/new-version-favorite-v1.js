/* A heart on the photo of every card. One press keeps the listing in the
 * folder used last; the small window beside it changes the folder. Folders are
 * read and saved by the existing store of favourites, per account. */
(function(global) {
  'use strict';
  if (document.documentElement.dataset.ui !== 'new' || global.JSFavoriteHeartV1) return;
  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3C8.2 17.4 3.500 13.700 3.500 9.300 3.500 6.600 5.500 4.700 8 4.700c1.700 0 3.200.9 4 2.300.8-1.400 2.300-2.300 4-2.300 2.500 0 4.500 1.900 4.500 4.600 0 4.400-4.700 8.100-8.500 11z"/></svg>';
  var panel = null, heart = null, row = null, fresh = false, empty = false, waiting = 0;

  function phone() { return !!(global.JSNewVersionV1 && global.JSNewVersionV1.isPhone()); }
  function folders() { var store = global.JSV6ListStore, lists = store && store.load('favorite'); return Array.isArray(lists) ? lists : []; }
  // Older folders name a listing by its key, newer ones by its number.
  function namesOf(item) { return [item.propertyId ? 'property:' + item.propertyId : '', String(item.key || '')].filter(Boolean); }
  function holds(folder, item) { var names = namesOf(item); return (folder.itemKeys || []).some(function(key) { return names.indexOf(String(key)) >= 0; }); }
  function lastKey() { return 'js-nv-favorite-folder-v1:' + String(global.JSAuthenticatedAccountEmail || '').trim().toLowerCase(); }
  function remember(id) { try { global.localStorage.setItem(lastKey(), String(id)); } catch (_) { /* The newest folder is used instead. */ } }
  function lastFolder() {
    var lists = folders(), saved = ''; try { saved = global.localStorage.getItem(lastKey()) || ''; } catch (_) { /* as above */ }
    return lists.find(function(one) { return String(one.id) === saved; }) ||
      lists.slice().sort(function(one, two) { return String(two.updatedAt || '').localeCompare(String(one.updatedAt || '')); })[0] || null;
  }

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
    var store = global.JSV6ListStore, saved = false;
    try { saved = !!store && store.save('favorite', next) !== false; } catch (error) { console.error('찜 저장 실패', error); }
    // Only a list that shows one folder changes its rows.
    if (saved && global.favoriteOnly && typeof global.applyFilter === 'function') global.applyFilter();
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
  }
  function sync() {
    document.querySelectorAll('#list .item > .nv-heart').forEach(function(button) {
      var card = button.parentNode, item = card.__listItemV132; if (!item) return;
      var on = paint(button, item); if (global.JSDesignReviewV261) global.JSDesignReviewV261.favoriteBadge(card, on);
    });
    if (!row || waiting) return;
    draw();
    // The folders of the account came after the window had asked for a first one.
    if (empty && folders().length) { empty = false; naming(false); say('담을 폴더를 골라 주세요'); place(); }
  }

  function say(text) { panel.querySelector('p').textContent = text; }
  function build() {
    panel = document.createElement('section'); panel.id = 'nvFavorite'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '찜 폴더');
    panel.innerHTML = '<p role="status"></p><div></div><footer><button type="button" data-fav="pick">폴더 바꾸기</button><button type="button" data-fav="new">+ 새 폴더</button><button type="button" data-fav="off">찜 취소</button></footer>' +
      '<form><input type="text" maxlength="30" placeholder="새 폴더 이름" aria-label="새 폴더 이름" autocomplete="off"><button type="submit">만들기</button></form>';
    document.body.append(panel);
    panel.addEventListener('click', function(event) {
      var button = event.target.closest('button'); if (!button || !row) return;
      if (button.dataset.folder) choose(button.dataset.folder);
      else if (button.dataset.fav === 'pick') { panel.removeAttribute('data-brief'); panel.querySelector('[data-folder]').focus({preventScroll: true}); }
      else if (button.dataset.fav === 'new') naming(true);
      else if (button.dataset.fav === 'off') { if (save(row, function() { return false; })) close(true); else say('저장하지 못했습니다. 다시 눌러 주세요.'); }
    });
    panel.querySelector('form').addEventListener('submit', function(event) { event.preventDefault(); create(); });
  }
  function naming(open) {
    panel.toggleAttribute('data-naming', open);
    if (open) { panel.removeAttribute('data-brief'); var input = panel.querySelector('input'); input.value = ''; place(); input.focus({preventScroll: true}); }
  }
  function draw() {
    var box = panel.querySelector('div'), lists = folders(), focused = document.activeElement && document.activeElement.dataset.folder;
    box.replaceChildren.apply(box, lists.map(function(folder) {
      var button = document.createElement('button'); button.type = 'button'; button.dataset.folder = String(folder.id);
      button.textContent = folder.name; button.setAttribute('aria-pressed', String(holds(folder, row))); return button;
    }));
    if (focused) { var again = Array.prototype.find.call(box.children, function(one) { return one.dataset.folder === focused; }); if (again) again.focus({preventScroll: true}); }
    panel.toggleAttribute('data-none', !lists.some(function(folder) { return holds(folder, row); }));
  }
  function choose(id) {
    var folder = folders().find(function(one) { return String(one.id) === id; }); if (!folder) return;
    var had = holds(folder, row), name = '‘' + folder.name + '’ 폴더';
    if (fresh && had) { close(true); return; }
    // Just kept by one press: another folder takes its place. A listing kept
    // before can be in several folders, so there each one is switched alone.
    var done = save(row, function(one, has) { return one === folder ? !had : fresh ? false : has; });
    if (!done) { say('저장하지 못했습니다. 다시 눌러 주세요.'); return; }
    if (!had) remember(id);
    say(had ? name + '에서 뺐습니다' : fresh ? name + '로 옮겼습니다' : name + '에 담았습니다');
  }
  function create() {
    var input = panel.querySelector('input'), name = input.value.trim(), id = 'fav_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    if (!name) { say('폴더 이름을 적어 주세요'); input.focus(); return; }
    if (folders().some(function(one) { return String(one.name || '').trim() === name; })) { say('같은 이름의 폴더가 있습니다'); input.focus(); return; }
    var only = fresh || !folders().some(function(one) { return holds(one, row); });
    if (!save(row, function(one, has) { return fresh ? false : has; }, {id: id, name: name})) { say('저장하지 못했습니다. 다시 눌러 주세요.'); return; }
    fresh = only; empty = false; remember(id); naming(false); say('‘' + name + '’ 폴더에 담았습니다'); place();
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
    heart = button; row = item; fresh = empty = false; clearTimeout(waiting); waiting = 0;
    // The rows stand a moment before the store of folders: the press is carried out when it is there.
    if (!global.JSV6ListStore) {
      panel.removeAttribute('data-brief'); panel.hidden = false; naming(false); panel.querySelector('div').replaceChildren(); panel.setAttribute('data-wait', ''); say('찜 폴더를 불러오는 중입니다'); place();
      heart.setAttribute('aria-expanded', 'true');
      waiting = setTimeout(function again() { if (row !== item) return; if (global.JSV6ListStore) open(button, item, keyboard); else waiting = setTimeout(again, 100); }, 100);
      return;
    }
    panel.removeAttribute('data-wait');
    var words = '찜한 매물';
    if (!folders().some(function(one) { return holds(one, item); })) {
      var folder = lastFolder(); words = '담을 폴더를 먼저 만들어 주세요';
      if (folder) {
        fresh = save(item, function(one, has) { return one === folder || has; });
        words = fresh ? '‘' + folder.name + '’ 폴더에 찜했습니다' : '저장하지 못했습니다. 폴더를 다시 눌러 주세요.';
      }
    }
    // A phone says it in one line first, so that the list under it stays in sight.
    panel.toggleAttribute('data-brief', phone() && fresh);
    panel.hidden = false; naming(false); draw(); say(words); heart.setAttribute('aria-expanded', 'true');
    empty = !folders().length; if (empty) naming(true); else place();
    if (keyboard && !panel.hasAttribute('data-naming')) (panel.querySelector('[data-folder][aria-pressed="true"]') || panel.querySelector('[data-folder]')).focus({preventScroll: true});
  }
  function close(back) {
    if (!row) return;
    var last = heart; clearTimeout(waiting); waiting = 0; panel.hidden = true; row = heart = null; last.removeAttribute('aria-expanded');
    if (back && last.isConnected) last.focus({preventScroll: true});
  }

  // Before the card opens its detail.
  document.addEventListener('click', function(event) {
    var button = event.target.closest && event.target.closest('#list .item > .nv-heart'), item = button && button.parentNode.__listItemV132;
    if (!button) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (!item || button.parentNode.inert) return;
    if (button === heart) close(); else open(button, item, event.detail === 0);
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
    none.querySelector('span').dataset.word = chosen ? '폴더를 만들면 고른 매물을 담을 수 있습니다' : '폴더를 먼저 만들고, 매물 사진의 하트를 누르면\n고른 폴더에 담깁니다';
  }
  new MutationObserver(function(seen, watch) {
    var modal = document.getElementById('unifiedFavoriteModalV7'); if (!modal) return;
    watch.disconnect(); new MutationObserver(function() { begin(modal); }).observe(modal, {childList: true, subtree: true}); begin(modal);
  }).observe(document.body, {childList: true});

  global.JSFavoriteHeartV1 = {mark: mark, close: close};
})(window);
