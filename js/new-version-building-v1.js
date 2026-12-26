/* The list is sent without the number of lifts or the height of the building.
   What the register already told about each lot is read once and kept on the
   device, so that a row shows both the moment it is drawn. No register is
   looked up here. */
(function(global) {
  'use strict';
  if (document.documentElement.dataset.ui !== 'new' || global.JSNewVersionLotsV1) return;
  var STORE = 'js-nv-lots-v1:', KEEP = 10 * 60 * 1000, RETRY = 60 * 1000, account = '', lots = null, asking = false, triedAt = 0;
  function owner() { return String(global.JSAuthenticatedAccountEmail || '').trim().toLowerCase(); }
  // The same words as lotKey() on the server.
  function key(value) { return String(value == null ? '' : value).replace(/\([^)]*\)/g, '').replace(/번지/g, '').replace(/\s+/g, '').replace(/^대전(?:광역시|시)?(?=.)/, ''); }
  function make(at, lifts, floors) { return {at: at, lifts: new Set(lifts), floors: new Map(Object.entries(floors || {}))}; }
  function save() {
    try { global.localStorage.setItem(STORE + account, JSON.stringify({at: lots.at, lifts: Array.from(lots.lifts), floors: Object.fromEntries(lots.floors)})); } catch (_) { /* Kept for this page only. */ }
  }
  function ready() {
    var now = owner();
    if (now !== account) {
      account = now; lots = null; triedAt = 0;
      if (now) try { var old = JSON.parse(global.localStorage.getItem(STORE + now) || 'null'); if (old && Array.isArray(old.lifts)) lots = make(Number(old.at) || 0, old.lifts, old.floors); } catch (_) { lots = null; }
    }
    if (account && !asking && Date.now() - triedAt > RETRY && (!lots || Date.now() - lots.at > KEEP)) ask();
    return lots;
  }
  function ask() {
    if (!global.JSDataAccessV6) return;
    var who = account; asking = true; triedAt = Date.now();
    // The first list goes first; a device that knows the lots is in no hurry.
    global.setTimeout(function() {
      global.JSDataAccessV6.read('buildingLots', {expectedAccountEmail: who}, {cache: 'no-store'}).then(function(result) {
        if (who !== owner() || !result || !Array.isArray(result.lifts)) return;
        lots = make(Date.now(), result.lifts, result.floors); save(); redraw();
      }).catch(function() { /* Asked again with a later row. */ }).finally(function() { asking = false; });
    }, lots ? 3000 : 0);
  }
  function redraw() {
    document.querySelectorAll('#list .item').forEach(function(card) { if (card.__listItemV132) global.JSNewVersionV1.markFloor(card, card.__listItemV132); });
  }
  function floors(row) { var known = ready(); return known && known.floors.get(key(row.address)) || 0; }
  function mark(card, row) {
    var known = ready(), sign = card.querySelector('.item-elevator-v650');
    if (!known || !known.lifts.has(key(row.address))) return;
    // The existing sign reads this field each time it is drawn again.
    if (!(Number(row.buildingElevators) > 0)) row.buildingElevators = 1;
    if (sign) sign.hidden = false;
  }
  // A register opened by hand tells about its lot at once.
  function learn(ctx) {
    var one = ctx && ctx.building, lot = key(one && one.lotAddress || ctx && ctx.parcel && ctx.parcel.lotAddress);
    if (!one || !lot || !ready() || !(Number(one.passengerElevators || 0) + Number(one.emergencyElevators || 0) > 0) || lots.lifts.has(lot)) return;
    lots.lifts.add(lot); save(); redraw();
  }
  var form = global.JSBuildingRegisterFormV1;
  if (form && form.draw) {
    var draw = form.draw;
    form.draw = function(ctx) { try { learn(ctx); } catch (_) { /* The document matters more. */ } return draw.apply(this, arguments); };
  }
  document.addEventListener('visibilitychange', function() { if (!document.hidden) ready(); });
  global.JSNewVersionLotsV1 = {mark: mark, floors: floors};
})(window);
