/* Building register laid out like the government form (/new). The records come
 * from building-register-v6.js unchanged; this only draws them. Cells the
 * public record does not carry say so, so an empty cell is never read as "none".
 */
(function(global) {
  'use strict';
  if (!global.document || document.documentElement.dataset.ui !== 'new') return;
  var ABSENT = '<em>미제공</em>', view = '', opened = null;
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(one) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[one]; }); }
  function number(value) { return value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value); }
  function amount(value, unit) { value = number(value); return value == null ? '-' : value.toLocaleString('ko-KR', {maximumFractionDigits: 4}) + (unit ? ' ' + unit : ''); }
  // The public record writes 0 where the form is left blank.
  function size(value, unit) { return number(value) ? amount(value, unit) : '-'; }
  function day(value) { var one = String(value || '').replace(/\D/g, ''); return one.length < 8 ? '-' : one.slice(0, 4) + '.' + Number(one.slice(4, 6)) + '.' + Number(one.slice(6, 8)) + '.'; }
  function first() { for (var i = 0; i < arguments.length; i++) if (String(arguments[i] || '').trim()) return String(arguments[i]).trim(); return '-'; }
  function cell(label, value, width, mark) { return '<div class="reg-cell" style="--w:' + (width || 1) + '"><span>' + (mark ? '※' : '') + label + '</span><b>' + (value === ABSENT ? value : esc(value)) + '</b></div>'; }
  function line() { return '<div class="reg-line">' + Array.prototype.join.call(arguments, '') + '</div>'; }
  function table(name, heads, rows, empty) {
    return '<table><caption>' + name + '</caption><thead><tr>' + heads.map(function(head) { return '<th scope="col">' + head + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (rows.length ? rows.map(function(row) { return '<tr>' + row.map(function(value, at) { return '<td' + (typeof value === 'number' ? ' class="reg-number"' : '') + ' data-label="' + esc(heads[at]) + '"' + short(heads[at], value) + '>' + (typeof value === 'number' ? amount(value) : esc(value)) + '</td>'; }).join('') + '</tr>'; }).join('')
        : '<tr><td class="reg-empty" colspan="' + heads.length + '">' + empty + '</td></tr>') + '</tbody></table>';
  }
  // "철근콘크리트구조" fits one line of a phone without its last word.
  function short(head, value) { var brief = head === '구조' ? String(value).replace(/(?:구조|조)$/, '') : ''; return brief.length > 1 && brief !== value ? ' data-short="' + esc(brief) + '"' + (brief.length < 7 ? ' data-fit' : '') : ''; }
  function lot(address) {
    var found = /^(.*(?:동|리|가|읍|면))\s+(산\s*)?(\d+(?:-\d+)?)\s*(?:번지)?\s*$/.exec(String(address || '').trim());
    return found ? {place: found[1], lot: (found[2] ? '산 ' : '') + found[3]} : {place: address || '-', lot: '-'};
  }
  function uniqueNumber(parcel) {
    if (!parcel || !parcel.sigunguCd) return '-';
    return parcel.sigunguCd + parcel.bjdongCd + '-' + (parcel.platGbCd === '1' ? 2 : 1) + '-' + parcel.bun + parcel.ji;
  }
  function isUnitBuilding(one) { return /집합/.test(one && one.registerType || ''); }
  function isRecap(one) { return /총괄/.test(one && one.registerType || ''); }
  function nameOf(one, at) { return [one.buildingName, one.dongName].filter(Boolean).join(' ') || (at == null ? '-' : '건물 ' + (at + 1)); }
  function annex(value) { return /^부/.test(value || '') ? '부' : /^주/.test(value || '') ? '주' : '-'; }
  function floorOrder(row) { var no = Math.abs(number(row.floorNo) || 0); return /옥탑/.test(row.floorType + row.floorName) ? 1000 + no : /지하/.test(row.floorType) ? -no : no; }
  function floorName(row) { return first(row.floorName, row.floorNo == null ? '' : (/지하/.test(row.floorType) ? '지' : '') + Math.abs(row.floorNo) + '층'); }
  function zones(one, kind) {
    var names = (one.zones || []).filter(function(zone) { return new RegExp(kind + '$').test(String(zone.type || '').replace(/\s/g, '')); }).map(function(zone) { return first(zone.name, zone.detail); });
    return names.filter(function(name, at) { return names.indexOf(name) === at; }).join(', ') || '-';
  }

  function heading(title, number, one, ctx, extra) {
    var place = lot(one.lotAddress || ctx.parcel && ctx.parcel.lotAddress);
    return '<header class="reg-title"><h3>' + title + '</h3><p>공개 자료로 만든 열람용 화면 · 증명서 아님</p></header>' +
      line(cell('고유번호', number, 2), extra) + line(cell('대지위치', place.place, 3), cell('지번', place.lot, 1.2), cell('도로명주소', first(one.roadAddress), 3.6));
  }
  function size4(one, ctx) {
    var others = (ctx.buildings || []).filter(function(row) { return annex(row.mainAnnex) === '부'; });
    var attached = annex(one.mainAnnex) !== '주' || !ctx.buildings.length ? '-' : others.length + '동 ' + size(others.reduce(function(sum, row) { return sum + (number(row.totalArea) || 0); }, 0), '㎡').replace(/^-$/, '');
    return line(cell('대지면적', size(one.siteArea, '㎡'), 1, 1), cell('연면적', size(one.totalArea, '㎡')), cell('지역', zones(one, '지역'), 1, 1), cell('지구', zones(one, '지구'), 1, 1), cell('구역', zones(one, '구역'), 1, 1)) +
      line(cell('건축면적', size(one.buildingArea, '㎡')), cell('용적률 산정용 연면적', size(one.floorArea, '㎡')), cell('주구조', first(one.otherStructure, one.structure)), cell('주용도', first(one.mainUse, one.otherUse)), cell('층수', '지하 ' + (number(one.undergroundFloors) || 0) + '층 / 지상 ' + (number(one.groundFloors) || 0) + '층')) +
      line(cell('건폐율', size(one.buildingCoverageRatio, '%'), 1, 1), cell('용적률', size(one.floorAreaRatio, '%'), 1, 1), cell('높이', size(one.height, 'm')), cell('지붕', first(one.otherRoof, one.roof)), cell('부속건축물', attached.trim())) +
      line(cell('조경면적', ABSENT, 1, 1), cell('공개 공지·공간 면적', ABSENT, 1, 1), cell('건축선 후퇴면적', ABSENT, 1, 1), cell('건축선 후퇴거리', ABSENT, 1, 1));
  }
  function owners() { return table('소유자 현황', ['성명(명칭)', '주소', '소유권 지분', '변동일·변동원인'], [], '공개 자료에 없습니다. 등기부나 발급본에서 확인해 주세요.'); }
  function parking(one) {
    function row(label, inside, outside) { return [label, number(inside) == null ? '-' : inside, number(outside) == null ? '-' : outside]; }
    return table('주차장(대)', ['구분', '옥내', '옥외'], [row('자주식', one.indoorSelfParking, one.outdoorSelfParking), row('기계식', one.indoorMechanicalParking, one.outdoorMechanicalParking)], '');
  }
  function back(one) {
    var lift = function(value) { return number(value) == null ? '-' : value + '대'; };
    return '<div class="reg-pair">' + table('건축 관계자', ['구분', '성명 또는 명칭', '면허(등록)번호'], [], '건축주·설계자·감리자·시공자는 공개 자료에 없습니다.') + parking(one) + '</div>' +
      line(cell('승용 승강기', lift(one.passengerElevators)), cell('비상용 승강기', lift(one.emergencyElevators)), cell('허가일', day(one.permitDate)), cell('착공일', day(one.startDate)), cell('사용승인일', day(one.approvalDate))) +
      line(cell('내진설계 적용 여부', {'1': '적용', '0': '미적용', Y: '적용', N: '미적용'}[String(one.seismicDesign || '').toUpperCase()] || first(one.seismicDesign)), cell('내진능력', first(one.seismicAbility)), cell('오수정화시설', ABSENT), cell('위반건축물', ABSENT)) +
      table('변동사항', ['변동일', '변동내용 및 원인', '그 밖의 기재사항'], [], '증축·용도변경 같은 변동 기록은 공개 자료에 없습니다. 발급본에서 확인해 주세요.');
  }
  function waiting(ctx, key, none) {
    if (ctx.loading) return '불러오고 있습니다…';
    var errors = ctx.data.endpointErrors || [];
    if (errors.length ? errors.some(function(one) { return one.endpoint === key; }) : ctx.data.partial) return '불러오지 못했습니다. 아래 새로 받기를 눌러 주세요.';
    return none;
  }
  function titlePage(ctx) {
    var one = ctx.building, shared = isUnitBuilding(one), units = ctx.units.length;
    var rows = (one.floors || []).map(function(row, at) { return {row: row, at: at}; }).sort(function(a, b) { return floorOrder(a.row) - floorOrder(b.row) || a.at - b.at; })
      .map(function(entry) { var row = entry.row; return [annex(one.mainAnnex), floorName(row), first(row.otherStructure, row.structure), first(row.otherUse, row.mainUse), number(row.area) == null ? '-' : Number(row.area)]; });
    var floors = table('건축물 현황', ['구분', '층별', '구조', '용도', '면적(㎡)'], rows, waiting(ctx, 'floor', '등록된 층별 내역이 없습니다.'));
    return heading(shared ? '집합건축물대장(표제부, 갑)' : '일반건축물대장(갑)', uniqueNumber(ctx.parcel), one, ctx, cell('명칭', nameOf(one), 2) + cell('호수 / 가구수 / 세대수', (units ? units + '호' : '- ') + ' / ' + amount(one.familyCount, '가구') + ' / ' + amount(one.householdCount, '세대'), 2)) + size4(one, ctx) +
      (shared ? floors : '<div class="reg-pair reg-main">' + floors + owners() + '</div>') + back(one);
  }
  function recapPage(ctx) {
    var one = ctx.recap;
    var rows = ctx.buildings.filter(function(row) { return !isRecap(row); }).map(function(row, at) { return [annex(row.mainAnnex), nameOf(row, at), first(row.otherStructure, row.structure), '지하 ' + (number(row.undergroundFloors) || 0) + ' / 지상 ' + (number(row.groundFloors) || 0), first(row.mainUse, row.otherUse), number(row.totalArea) == null ? '-' : Number(row.totalArea)]; });
    return heading('건축물대장 총괄표제부(갑)', uniqueNumber(ctx.parcel), one, ctx, cell('명칭', nameOf(one), 2) + cell('가구수 / 세대수', amount(one.familyCount, '가구') + ' / ' + amount(one.householdCount, '세대'), 2)) + size4(one, ctx) +
      table('건축물 현황', ['구분', '건축물 명칭', '구조', '층수', '용도', '연면적(㎡)'], rows, '등록된 동별 내역이 없습니다.') + back(one);
  }
  function unitPage(ctx) {
    var one = ctx.unit, areas = (one.areas || []).slice(), own = areas.filter(function(row) { return /전유/.test(row.areaType); }), shared = areas.filter(function(row) { return /공용/.test(row.areaType); });
    function row(entry) { return [annex(entry.mainAnnex), floorName(entry), first(entry.otherStructure, entry.structure), first(entry.otherUse, entry.mainUse), number(entry.area) == null ? '-' : Number(entry.area)]; }
    function sum(list) { return list.reduce(function(total, entry) { return total + (number(entry.area) || 0); }, 0); }
    var heads = ['구분', '층별', '구조', '용도', '면적(㎡)'];
    return heading('집합건축물대장(전유부, 갑)', uniqueNumber(ctx.parcel), {lotAddress: one.lotAddress || ctx.building.lotAddress, roadAddress: one.roadAddress || ctx.building.roadAddress}, ctx, cell('명칭', nameOf(one).replace(/^-$/, nameOf(ctx.building)), 2) + cell('호명칭', first(one.roomName), 1)) +
      '<div class="reg-pair reg-main"><div>' + table('전유부분', heads, own.length ? own.map(row) : number(one.area) ? [row(one)] : [], waiting(ctx, 'exclusiveArea', '등록된 전유면적이 없습니다.')) +
      table('공용부분', heads, shared.map(row), waiting(ctx, 'exclusiveArea', '등록된 공용면적이 없습니다.')) + '</div>' + owners() + '</div>' +
      line(cell('전유면적 합계', size(own.length ? sum(own) : one.area, '㎡')), cell('공용면적 합계', size(sum(shared), '㎡')), cell('공시가격', ABSENT)) +
      table('변동사항', ['변동일', '변동내용 및 원인', '그 밖의 기재사항'], [], '변동 기록은 공개 자료에 없습니다. 발급본에서 확인해 주세요.');
  }
  // Rooms by floor, top floor first, to choose from.
  function rooms(ctx) {
    var floors = new Map();
    ctx.units.forEach(function(entry) { var key = floorOrder(entry.row); if (!floors.has(key)) floors.set(key, []); floors.get(key).push(entry); });
    return '<div class="reg-rooms">' + Array.from(floors.keys()).sort(function(a, b) { return b - a; }).map(function(key) {
      var list = floors.get(key).sort(function(a, b) { return String(a.row.roomName).localeCompare(String(b.row.roomName), 'ko', {numeric: true}); });
      return '<div><b>' + esc(floorName(list[0].row)) + '</b><span>' + list.map(function(entry) { return '<button type="button" data-reg-unit="' + entry.index + '" aria-pressed="' + (view === 'unit' && ctx.unit === entry.row) + '">' + esc(first(entry.row.roomName, '호실 미상')) + '</button>'; }).join('') + '</span></div>';
    }).join('') + '</div>';
  }
  // One unit of the whole lot that is certainly this listing's, or none.
  function listed(ctx) {
    var room = ctx.roomKey(ctx.item && ctx.item.room);
    return room ? (ctx.data.units || []).map(function(row, index) { return {row: row, index: index}; }).filter(function(entry) { return ctx.roomKey(/^\d+$/.test(entry.row.roomName) ? entry.row.roomName + '호' : entry.row.roomName) === room; }) : [];
  }

  // ---- The frame: whose register it is, ways into it, and when it was received ----
  var parts = [];
  function word(node, text) { if (node && node.dataset.word !== text) node.dataset.word = text; }
  function frame(modal) {
    var body = modal.querySelector('.building-register-body'), title = modal.querySelector('.building-register-header h2'), again = modal.querySelector('.building-register-refresh'); if (!body || !title || !again || modal.querySelector('.reg-jump')) return;
    var place = document.createElement('p'), jump = document.createElement('div'), told = document.createElement('p');
    place.className = 'reg-place'; title.after(place); told.className = 'reg-told'; again.before(told);
    jump.className = 'reg-jump'; jump.hidden = true; jump.setAttribute('role', 'group'); jump.setAttribute('aria-label', '대장에서 바로 가기'); body.before(jump);
    function named() { var text = again.textContent === '최신조회' ? '새로 받기' : '받는 중'; word(again, text); again.setAttribute('aria-label', text); }
    new MutationObserver(named).observe(again, {childList: true}); named(); again.addEventListener('click', function() { asked = held; });
    // While another building is being looked up nothing of the last one stays.
    new MutationObserver(function() { if (body.querySelector('.reg-source')) return; parts = []; jump.hidden = true; word(place, ''); word(told, ''); }).observe(body, {childList: true});
    body.addEventListener('scroll', function() { where(body); }, {passive: true});
  }
  function top(body, node) { return node.getBoundingClientRect().top - body.getBoundingClientRect().top; }
  function where(body) {
    if (!parts.length) return; var now = 0; parts.forEach(function(one, at) { if (one[1].isConnected && top(body, one[1]) <= 60) now = at; });
    if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2) now = parts.length - 1;
    body.parentElement.querySelectorAll('.reg-jump button').forEach(function(one, at) { if (at === now) one.setAttribute('aria-current', 'true'); else one.removeAttribute('aria-current'); });
  }
  function ways(body, ctx, show) {
    var modal = body.closest('.building-register-modal'), jump = modal && modal.querySelector('.reg-jump'); if (!jump) return;
    var sheet = body.querySelector('.reg-sheet'), first = sheet && sheet.querySelector('table'), last = sheet && (sheet.querySelector('.reg-pair:not(.reg-main)') || sheet.querySelector(':scope > table:last-of-type'));
    parts = first && last ? [['기본 정보', sheet], [{recap: '동별 현황', unit: '전유 · 공용'}[show] || '층별 현황', first], [show === 'unit' ? '변동사항' : '주차 · 변동', last]] : [];
    jump.hidden = !parts.length;
    while (jump.children.length < parts.length) { (function(at) {
      var button = document.createElement('button'); button.type = 'button'; button.addEventListener('click', function() { if (parts[at]) { body.scrollTop = at ? body.scrollTop + top(body, parts[at][1]) - 8 : 0; where(body); } }); jump.append(button);
    })(jump.children.length); }
    parts.forEach(function(one, at) { word(jump.children[at], one[0]); jump.children[at].setAttribute('aria-label', one[0]); });
    where(body);
    word(modal.querySelector('.reg-place'), String(ctx.building && ctx.building.lotAddress || ctx.parcel && ctx.parcel.lotAddress || ctx.item && ctx.item.address || ''));
    var day = /(\d{4})\. ?(\d+)\. ?(\d+)\./.exec(ctx.data.queriedAt || '');
    word(modal.querySelector('.reg-told'), day ? (Number(day[1]) === new Date().getFullYear() ? '' : day[1] + '년 ') + Number(day[2]) + '월 ' + Number(day[3]) + '일에 받은 자료' : '');
  }

  // ---- Received again: what became another since the last time ----
  var held = null, asked = null, before = null;
  function whole(ctx) { return !ctx.loading && !ctx.data.partial && !ctx.data.incomplete && !ctx.data.refreshDeferred; }
  function sheetOf(ctx, show) { return show === 'recap' ? recapPage(ctx) : show === 'unit' ? unitPage(ctx) : titlePage(ctx); }
  function compare(body, ctx, show) {
    if (asked && asked.token !== ctx.token) asked = null; if (before && before.token !== ctx.token) before = null;
    if (whole(ctx)) { if (asked && asked.data !== ctx.data) { before = asked; asked = null; } held = ctx; }
    var sheet = body.querySelector('.reg-sheet'); if (!before || !sheet || !whole(ctx)) return;
    // The same building and the same room, drawn from what was here before.
    var name = nameOf(ctx.building, ctx.buildings.indexOf(ctx.building)), old = Object.assign({}, before), at = before.buildings.findIndex(function(one, index) { return nameOf(one, index) === name; }); if (at < 0) return;
    old.building = before.buildings[at]; old.recap = (before.data.recaps || [])[0];
    if (show === 'unit') old.unit = (before.data.units || []).find(function(one) { return one.roomName === ctx.unit.roomName && one.dongName === ctx.unit.dongName && one.floorName === ctx.unit.floorName; });
    if (show === 'unit' && !old.unit || show === 'recap' && !old.recap) return;
    var was = document.createElement('div'), many = 0, seen = {}; was.innerHTML = sheetOf(old, show);
    function note(cell, text) { many += 1; cell.setAttribute('data-nv-new', ''); if (text == null) return; var one = document.createElement('s'); one.textContent = text.trim() || '빈칸'; cell.append(one); }
    function key(cell) { return cell.querySelector('span').textContent; }
    var cells = Array.from(was.querySelectorAll('.reg-cell'));
    sheet.querySelectorAll('.reg-cell').forEach(function(cell) { var label = key(cell), nth = seen[label] = (seen[label] || 0) + 1, one = cells.filter(function(other) { return key(other) === label; })[nth - 1], value = cell.querySelector('b'); if (one && one.querySelector('b').textContent !== value.textContent) note(value, one.querySelector('b').textContent); });
    var tables = was.querySelectorAll('table');
    sheet.querySelectorAll('table').forEach(function(table, index) {
      var rows = Array.from(table.tBodies[0].rows), gone = tables[index] ? Array.from(tables[index].tBodies[0].rows) : []; function words(row) { return row.textContent; }
      if (rows.length === gone.length) rows.forEach(function(row, line) { if (row.cells.length === gone[line].cells.length) Array.from(row.cells).forEach(function(cell, place) { var other = gone[line].cells[place].textContent; if (cell.textContent !== other) note(cell, other); }); else note(row); });
      else { var left = gone.map(words); rows.forEach(function(row) { var place = left.indexOf(words(row)); if (place < 0) note(row); else left.splice(place, 1); }); many += rows.length < gone.length && !table.querySelector('[data-nv-new]') ? 1 : 0; }
    });
    var say = document.createElement('p'); say.className = 'reg-diff'; say.setAttribute('role', 'status'); say.textContent = many ? '전에 받은 대장과 ' + many + '곳이 다릅니다. 노란 칸을 보세요' : '전에 받은 대장과 같습니다'; if (many) say.setAttribute('data-many', ''); sheet.before(say);
  }
  function draw(body, ctx) {
    var recap = (ctx.data.recaps || [])[0], units = ctx.data.units || [], found = listed(ctx);
    ctx.recap = recap;
    if (opened !== ctx.token) { opened = ctx.token; view = ''; }
    // Decided once per opening, and never against a choice already made.
    if (!view && units.length) {
      if (found.length === 1) { view = 'unit'; if (!ctx.unit || ctx.unit !== found[0].row) { ctx.choose(found[0].index); return; } }
      else view = 'title';
    }
    var show = view === 'recap' && recap ? 'recap' : view === 'unit' && ctx.unit ? 'unit' : view === 'rooms' && ctx.units.length ? 'rooms' : isRecap(ctx.building) && recap ? 'recap' : 'title';
    var tabs = [recap && ['recap', '총괄표제부', '단지 전체'], !isRecap(ctx.building) && ['title', units.length || isUnitBuilding(ctx.building) ? '표제부' : '건축물대장', units.length ? '건물 전체' : ''], ctx.units.length && ['rooms', '전유부', show === 'unit' ? first(ctx.unit.roomName) : '호실 고르기']].filter(Boolean);
    var choices = ctx.buildings.length > 1 && show !== 'recap' ? '<label>동·건물<select data-reg-building>' + ctx.buildings.map(function(one, at) { return '<option value="' + at + '"' + (one === ctx.building ? ' selected' : '') + '>' + esc(nameOf(one, at) + (one.mainUse ? ' (' + one.mainUse + ')' : '')) + '</option>'; }).join('') + '</select></label>' : '';
    var hints = [];
    if (found.length > 1) hints.push('매물과 같은 호수가 ' + found.length + '곳에 있습니다. 동을 먼저 고른 뒤 호실을 골라 주세요.');
    if (ctx.data.truncated) hints.push('호실이 많아 일부만 불러왔습니다. 찾는 호실이나 공용면적이 빠졌을 수 있습니다.');
    var page = show === 'recap' ? recapPage(ctx) : show === 'unit' ? unitPage(ctx) : show === 'rooms' ? '' : titlePage(ctx);
    body.innerHTML = ctx.notice + '<div class="reg-bar">' + (tabs.length > 1 ? '<div role="group" aria-label="대장 종류">' + tabs.map(function(tab) { return '<button type="button" data-reg-view="' + tab[0] + '" aria-pressed="' + (tab[0] === show || tab[0] === 'rooms' && show === 'unit') + '">' + tab[1] + (tab[2] ? '<small>' + esc(tab[2]) + '</small>' : '') + '</button>'; }).join('') + '</div>' : '') + choices + '</div>' +
      hints.map(function(text) { return '<p class="reg-hint">' + text + '</p>'; }).join('') +
      (show === 'rooms' ? rooms(ctx) : show === 'unit' ? '<details class="reg-other"><summary>다른 호실 보기</summary>' + rooms(ctx) + '</details>' : '') +
      (page ? '<article class="reg-sheet" data-reg-page="' + show + '">' + page + '</article>' : '') +
      '<p class="reg-source"><b>미제공</b>은 국토교통부 공개 자료에 없는 칸입니다. “없음”이라는 뜻이 아니니, 위반건축물 표시·소유자·변동사항은 계약 전에 발급본으로 확인해 주세요.<br>' + esc(ctx.data.source || '국토교통부 건축물대장정보') + ' · 조회 ' + esc(ctx.data.queriedAt || '-') + '</p>';
    if (global.JSGraphV1) global.JSGraphV1.register(body, ctx, show);
    compare(body, ctx, show);
    ways(body, ctx, show);
    body.querySelectorAll('[data-reg-view]').forEach(function(button) { button.addEventListener('click', function() { view = button.dataset.regView; ctx.redraw(); body.scrollTop = 0; body.querySelector('[data-reg-view][aria-pressed="true"]').focus({preventScroll: true}); }); });
    body.querySelectorAll('[data-reg-unit]').forEach(function(button) { button.addEventListener('click', function() { view = 'unit'; ctx.choose(Number(button.dataset.regUnit)); body.scrollTop = 0; }); });
    var pick = body.querySelector('[data-reg-building]');
    if (pick) pick.addEventListener('change', function() { if (view === 'unit') view = 'rooms'; ctx.chooseBuilding(Number(pick.value)); body.querySelector('[data-reg-building]').focus({preventScroll: true}); });
  }
  // Escape closes this window only, not the detail behind it.
  document.addEventListener('keydown', function(event) {
    var modal = document.getElementById('buildingRegisterModalV640');
    if (event.key !== 'Escape' || !modal || !modal.classList.contains('open')) return;
    event.preventDefault(); event.stopImmediatePropagation(); global.closeBuildingRegisterV640();
  }, true);
  new MutationObserver(function(seen) { seen.forEach(function(one) { one.addedNodes.forEach(function(node) { if (node.id === 'buildingRegisterModalV640') frame(node); }); }); }).observe(document.body, {childList: true});
  if (document.getElementById('buildingRegisterModalV640')) frame(document.getElementById('buildingRegisterModalV640'));
  global.JSBuildingRegisterFormV1 = {draw: draw};
})(window);
