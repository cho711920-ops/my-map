/* A sale has seldom a phone number of its own. What 공실박스 told about other
   listings of the very same lot is shown here as a reference, with where and
   when it was collected. It is never written into the listing. */
(function(global) {
  'use strict';
  // Kept in memory only: phone numbers are not stored on the device.
  var asked = new Map(), KEEP = 5 * 60 * 1000, SHOWN = 3;
  var UNITS = ['apartment', 'apartment_presale', 'officetel', 'officetel_presale', 'villa', 'one_room'];
  function part(tag, name, text) { var node = document.createElement(tag); if (name) node.className = name; if (text) node.textContent = text; return node; }
  function owner() { return String(global.JSAuthenticatedAccountEmail || '').trim().toLowerCase(); }
  function when(value) { var at = new Date(value); return value && !isNaN(at) ? at.toLocaleDateString('ko-KR', {timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric'}) + ' 수집' : '수집일 모름'; }
  function ask(id) {
    var account = owner(), key = account + '|' + id, old = asked.get(key);
    if (old && Date.now() - old.at < KEEP) return old.promise;
    var promise = global.JSDataAccessV6.read('parcelContacts', {propertyId: id, expectedAccountEmail: account}, {cache: 'no-store'});
    asked.set(key, {at: Date.now(), promise: promise});
    if (asked.size > 40) asked.delete(asked.keys().next().value);
    promise.catch(function() { asked.delete(key); });
    return promise;
  }
  function row(contact) {
    var line = part('li'), link = part('a', '', contact.phone), from = part('small');
    link.href = 'tel:' + String(contact.phone).replace(/\D/g, '');
    link.setAttribute('aria-label', contact.role + ' ' + contact.phone + ' 전화 걸기');
    from.textContent = [[contact.room, contact.title].filter(Boolean).join(' '), contact.tradeType === 'sale' ? '매매 매물' : '임대 매물', when(contact.lastSeen)].filter(Boolean).join(', ');
    line.append(part('b', '', contact.role), link, from);
    return line;
  }
  function show(body, item) {
    var old = body.querySelector('.nv-lot-contacts'), trade = global.JSListingTradeV1;
    if (old) old.remove();
    var summary = body.querySelector('.unified-detail-summary-v8'), description = body.querySelector('.wide-detail-description-v35');
    if (!item || !item.propertyId || !trade || !trade.isSale(item) || UNITS.indexOf(String(item.saleCategory || '')) >= 0 || !summary || !global.JSDataAccessV6 || !owner()) return;
    var drawer = document.getElementById('unifiedDetailDrawerV8'), opened = drawer && drawer.__detailPresentationV2, id = String(opened && opened.propertyId || item.propertyId), account = owner();
    var box = part('section', 'nv-lot-contacts'), note = part('p', '', '같은 지번 연락처를 확인하고 있습니다…');
    note.setAttribute('role', 'status'); box.append(part('h3', '', '같은 지번에서 수집한 연락처'), note);
    if (description) description.after(box); else summary.append(box);
    function current() { return box.isConnected && owner() === account; }
    function load() {
      note.textContent = '같은 지번 연락처를 확인하고 있습니다…';
      ask(id).then(function(result) {
        if (!current()) return;
        var contacts = result.contacts || [];
        if (!contacts.length) { note.textContent = '공실박스에서 수집한 번호가 없습니다.'; return; }
        note.textContent = '이 매물이 아니라 같은 지번 다른 매물의 번호입니다. 건물 주인이 맞는지 통화로 확인하세요.';
        var list = part('ul'); contacts.slice(0, SHOWN).forEach(function(one) { list.append(row(one)); }); box.append(list);
        if (contacts.length > SHOWN) {
          var more = part('button', '', contacts.length - SHOWN + '개 더 보기'); more.type = 'button';
          more.addEventListener('click', function() { var first = null; contacts.slice(SHOWN).forEach(function(one) { var line = row(one); first = first || line; list.append(line); }); more.remove(); first.querySelector('a').focus(); });
          box.append(more);
        }
      }).catch(function() {
        if (!current()) return;
        note.textContent = '같은 지번 연락처를 불러오지 못했습니다. ';
        var again = part('button', '', '다시 불러오기'); again.type = 'button'; again.addEventListener('click', load); note.append(again);
      });
    }
    // Asked for once the detail has stayed open, not for every listing passed by.
    if (asked.has(account + '|' + id)) load(); else global.setTimeout(function() { if (current()) load(); }, 350);
  }
  global.JSLotContactsV1 = {show: show};
})(window);
