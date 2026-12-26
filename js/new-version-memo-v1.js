// The new version shows what a collected description says about the property.
// Greetings, promises, office details and other stock are left to "수집 원문 보기".
// Display only: the saved memo and the text in the editor are not touched.
(function(global) {
  'use strict';
  var ORIGIN = /^\s*\((?:임장가자|공실박스|확인매물)\)\s*/;
  var DATED = /(?:\r?\n|\s)\s*\[\d{2,4}[./-]\d{1,2}[./-]\d{1,2}\]/;
  var SPLIT = /[〓=]{3,}|[↑『』]+|[◈☜☞♡♥∞◉◎▶▷►⪧➤《》【】]+|\s[·ㆍ>]\s|\sㅁ(?=\S)|(?:\s-){3,}\s?|\s-\s(?=[가-힣A-Za-z\d])|(?<=[.!?]|~~)\s+(?=[^\s\d])|(?<=[다요]\.)\s+(?=\d)|(?<=(?:습니다|입니다|합니다|됩니다|드립니다|세요|십시오|있음|가능))\s+(?=[가-힣A-Za-z])/;
  // Words someone writes after speaking to a person of this property.
  var PERSON = /임대인|건물주|소유주|소유자|집주인|주인|임차인|세입자|관리실|관리인|관리소장|사장|사모|통화|명도|메모/;
  // Measures and terms of this property. 100% 실매물, 30년 경력 and 600개 매물 are none.
  var MEASURE = /(?<!100)(?<!\d)\d[\d,.]*\s*(?:억|만\s*원?|천|평|㎡|m2|m²|미터|m\b|층|호실|호(?![점선])|kw|세대|가구|룸|대(?=$|[\s,./)])|%)/i;
  var TERMS = /보증금|월세|월차임|매매가|매가|권리금|관리비|융자|대출|수익률|임대료|렌트프리|면적|평수|전용|연면적|대지|건평|지목|용도지역|건폐|용적|도로|준공|사용승인|주차|엘리베이터|엘베|승강기|화장실|층고|방향|남향|동향|서향|북향|입주|공실|업종|시설|인테리어|리모델링|냉난방|에어컨|전기|(?<!접)수도|가스|배기|테라스|마당|역세권|상권|코너|대로변|접해|인접|거리|학교|아파트\s*단지|유동인구|원상복구|무권리|통임대|현\s*임대|용도변경|건축물용도|방수|욕실|월\s*수익|실\s*투자/;
  var OFFICE = /공인\s*중개|중개\s*(?:사무소|법인|업소|전문|합니다|하겠|드립|하고\s*있)|(?:책임|성실|진심|안심|정직|전문|전속|공동)\s*중개|부동산\s*(?:TV|티비|입니다|은\b|는\b|에게|을\s*(?:클릭|믿|찾)|매물\s*접수|전자계약|정보|사무실)|(?:전문|통합)\s*부동산|대표\s*(?:자|전화|번호|이사|공인|소장)|(?:소장|실장|팀장|부장|이사)(?:님)?\s*(?:[:：]|직통|$)|홈페이지|블로그|유튜브|유투브|인스타|카카오톡|카톡|밴드|검색창|https?:|www\.|\.com\b|naver\.com/i;
  var STOCK = /허위|실\s*매물|실\s*사진\s*(?:만|과|및|등록|[,·＆&])|진성\s*매물|매물\s*(?:접수|문의|의뢰|보유|확보)|(?:매물|물건)(?:을|를|들을|들도|들|도|이|은)?\s*(?:도\s*)?(?:다량|다수|대량|최다|많이|많은|역대|직접)?\s*(?:보유|확보|찾아|구해|준비하고|소개|안내|접수)|(?:다량|다수|최다|최상)\s*(?:의\s*)?(?:보유|확보|매물|물건)|비공개|공개되지|광고(?:하지|에|를|중인|\s*외)|다른\s*(?:매물|물건)|다양한\s*(?:매물|물건|조건)|이외에도|개의\s*매물|전\s*지역/;
  var PROMISE = /안녕하세요|감사(?:합니다|드|해요)|환영|고객(?!\s*(?:층|전용|주차|유입|접근|유치))|손님(?:의|께)|저희\s*(?:부동산|사무실|는|가\s)|당사|저는|제가\s|약속|신뢰|믿음|믿고|맡겨|정성|성심(?!당)|최선을|친절|꼼꼼|노력하|보답|함께\s*(?:하겠|합니다|고민|하는)|도와\s*(?:드|주)|도움을?\s*(?:드|되)|(?:안내|설명|상담|제공|소개|제시|해결|답변|연락|찾아|맞춰|조율|보여)\s*(?:을|를)?\s*(?:해\s*)?드(?:립|리|려)|드리겠|하겠습니다|상담\s*(?:시간|문의|환영|가능|부탁|주세요|부터|해)|(?:전화|문의|연락|문자|방문|미팅|클릭)\s*(?:를|을)?\s*(?:주시|주세요|주십|바랍|부탁|환영|하세요|주셔)|언제든|부담\s*없이|궁금|원스톱|노하우|경력|경험과|전문가|파트너|솔루션|컨설팅|최적의(?!\s*(?:위치|입지|장소))|맞춤|재산\s*증식|투자\s*(?:의\s*메카|설계|자\s*성향)|원칙|근거\s*법령|개인정보|형사|양해|임대\s*관리(?:도|부분|업체)/;
  // Boilerplate that says the same under every property, whatever words it uses.
  var ALWAYS = /^\s*WINNER\s*$|통화\s*1\s*분|고맙습니다|장난치지|간판\s*내리|편하게\s*언제|기다려주지\s*않|(?:책임|보증)\s*(?:보험|공제)|공제\s*가입|취급합니다|공적\s*장부|(?:권리\s*분석|안전\s*확인).{0,30}(?:진행|안내|방지|서비스|매물)|의뢰하시면|자신\s*있(?!는\s*자리)|신의와|미노출|정보는\s*철저히|참고\s*내용이며|빠른\s*선점|투자해\s*보세요|직접\s*찾지\s*마|살다\s*보니|실물을\s*보시는|(?:계약|거래)\s*진행하겠|의뢰\s*후\s*매도자|개인정보\s*보호법|주택\s*관리\s*업체|전문\s*임대팀|건물\s*임대\s*관리가?\s*편리|매물\s*접수|실\s*매물\s*(?:만|이며|실가격|원칙)|직접\s*(?:현장\s*)?(?:방문|확인).{0,20}매물만?|확인된\s*매물|최대한\s*조율|조율\s*해\s*드|저희\s*(?:부동산|사무실|중개|는|가\s|의)|당사|허위|블로그|유튜브|유투브|https?:|www\.|naver\.com|최다|보유\s*중|(?:다양한|많은)\s*(?:조건의\s*)?매물(?:을|들|도|이)|무고죄|함께\s*고민|부동산을\s*더|힐\s*링|원스톱/;
  // Sales talk that names rent or location without saying anything about them.
  var TALK = /장사\s*(?:되는\s*자리는|는\s*결국)|겪어\s*봐야\s*알|매물\s*외에도|첨부\s*사진은|늦은\s*밤도|서류까지\s*현장|적극\s*추천\s*드|남들보다|알짜\s*기회|소문\s*없이|자리를?\s*찾고\s*계신|찾는\s*것보다|유선으로\s*알려|사진만으로는|현장을\s*확인해\s*보세요|만\s*보고\s*결정|꼼꼼하게\s*확인해야|CHECK\s*POINT|조건에\s*맞게(?:끔)?\s*(?:최대한\s*)?(?:협의|맞춰)|소개\s*못한|(?:내부는|사무실)\s*(?:방문|내방)|작성\s*시점|(?:광고|거래)\s*(?:당시|시점)|만족스러운\s*매물|상황에\s*맞춰\s*최대한/i;
  // Of a sentence with these, more has to be about the property to keep it.
  var HARD = /저희\s*(?:부동산|사무실|중개|는)|당사|허위|실\s*매물|주택\s*관리\s*업체|매물(?:을|들|도|이)|최다|보험|공제/;
  // Labels left over once a number or name was taken out of them.
  var REST = /^[\s\[\](){}<>【】《》"'“”‘’·ㆍ/|,.:：;~!！?*+_^&@#-]*(?:(?:매매|매물|임대|상담|즉시|사무실|대표자?|휴대폰?|핸드폰|유선)?\s*(?:문의|상담|전화|연락처?|번호|안내|TEL|HP|H\.?P|T|M|F|FAX|팩스)(?:\s*(?:안내|번호|사항|주세요|처|시간))?|부동산(?:\s*현황)?|감사합니다|찾아주세요|주세요|입니다|대표|소장|실장|담당자?|매물\s*설명)?[\s\[\](){}<>【】《》"'“”‘’·ㆍ/|,.:：;~!！?*+_^&@#-]*$/i;
  var PHONE = /(?:\+?82|0)[\s)./–—-]*(?:1[016789]|2|[3-6][1-5]|70|50\d)[\s)./–—-]*\d{3,4}[\s./–—-]*\d{4}(?!\d)|1[568]\d{2}[\s-]\d{4}(?!\d)/g;

  function phoneless(line) {
    return line.replace(PHONE, function(number, at) {
      // "임010…", "주인 010…", "세입자(010…": the property's own people.
      return /(?:임|세|주|관|사|남|여)\s*[:：()]*\s*$/.test(line.slice(0, at)) || PERSON.test(line.slice(Math.max(0, at - 16), at)) ? number : '';
    });
  }
  // The heading the law asks for and the office's registration number.
  function legal(line) {
    return line.replace(/<?\s*중개\s*대상물의?\s*표시\s*[·ㆍ.]?\s*광고\s*명시\s*사항(?:\s*관련\s*정보)?\s*>?/g, ' ').replace(/(?:개설\s*)?등록\s*번호\s*[:：]\s*(?:제\s*)?[가-힣]{0,6}[\d-]{4,20}\s*호?/g, ' ');
  }
  function count(line, words) { return (line.match(new RegExp(words.source, 'gi')) || []).length; }
  function advert(line) {
    // A sentence that also describes the property stays: rather one promise
    // too many than a missing fact.
    var measured = count(line, MEASURE), facts = count(line, TERMS) + measured;
    if (!measured && facts < 4 && TALK.test(line) && !PERSON.test(line.replace(/주인을\s*찾/g, ''))) return true;
    if (facts >= (HARD.test(line) ? 4 : 2)) return /업종\s*\/\s*용도\s*\/|전문\s*주택\s*관리\s*업체/.test(line);
    // The tenant's own deposit insurance, not the office's cover.
    if (/보증금.{0,14}보증\s*보험/.test(line)) return false;
    if (ALWAYS.test(line)) return true;
    if (PERSON.test(line) && !/고객|드립니다|드리|광고|책임|중개|주인공/.test(line)) return false;
    var office = OFFICE.test(line), stock = STOCK.test(line), promise = PROMISE.test(line);
    if (!office && !stock && !promise) return false;
    // The address of the office itself.
    if (/공인\s*중개사\s*(?:사무소)?[\s\])]*$/.test(line)) return true;
    return !facts || (office ? 1 : 0) + (stock ? 1 : 0) + (promise ? 1 : 0) > 1;
  }
  function officeName(line) {
    return line.length < 34 && /부동산(?:\s*중개(?:법인)?)?[\s\]):：.]*$/.test(line) && !TERMS.test(line) && !/\d\s*(?:억|만|평|㎡|층)/.test(line);
  }
  function clean(value, ownPhones) {
    var raw = String(value == null ? '' : value), dated = raw.search(DATED);
    var suffix = dated < 0 ? '' : raw.slice(dated), body = dated < 0 ? raw : raw.slice(0, dated);
    // Only what a collector brought: a note without its mark was typed by hand.
    var origin = (body.match(ORIGIN) || [''])[0], keepPhones = ownPhones || /공실박스/.test(origin), changed = false;
    var bare = keepPhones ? function(part) { return part; } : phoneless;
    var kept = body.slice(origin.length).split(/\r?\n/).map(function(whole) {
      var line = legal(whole), parts = line.split(SPLIT).filter(function(part) { return part && part.trim(); });
      var stays = parts.filter(function(part) {
        var rest = bare(part);
        return !(REST.test(rest) || officeName(rest.trim()) || advert(rest));
      });
      var next = stays.length === parts.length ? bare(line) : stays.map(function(part) { return bare(part).trim(); }).join('\n');
      if (next !== whole) changed = true;
      return next;
    }).filter(function(line, at, all) { return line.trim() || (at && all[at - 1].trim()); });
    return changed ? {text: origin + kept.join('\n').trim() + suffix, changed: true} : {text: raw, changed: false};
  }
  // A listing that was put together holds several memos with an empty line
  // between them: notes typed by hand and descriptions of other advertisements.
  // A collector writes a description as one long line, a hand rarely does.
  // "first" is the older filter that both versions share.
  var COLLECTED = /^\s*\((?:임장가자|공실박스)\)/, CONFIRMED = /^\s*\(확인매물\)\s*(?:\/\s*)?/, LONG = 60;
  function joined(value) {
    var raw = String(value == null ? '' : value);
    return CONFIRMED.test(raw) || COLLECTED.test(raw) && /\n[ \t]*\r?\n/.test(raw);
  }
  function tidy(value, first) {
    var raw = String(value == null ? '' : value);
    // A number inside a memo of a confirmed listing may be one that was asked for.
    function whole(text, own) {
      return clean(first ? first(text).text : text, own).text.split('\n').map(function(line) { return line.replace(/^\s*\*{2,}\s*|\s*\*{2,}\s*$|\s+[·.]\s*$/g, '').trimEnd(); })
        .filter(function(line) { return /[가-힣A-Za-z\d]/.test(line); }).join('\n');
    }
    function line(text) { return text.trim().length < LONG || DATED.test('\n' + text) ? text : whole(text, true); }
    var text = raw.split(/(\r?\n[ \t]*\r?\n\s*)/).map(function(block, at) {
      if (at % 2 || !block.trim()) return block;
      var mark = (block.match(CONFIRMED) || [''])[0], dated = block.search(DATED), end = dated < 0 ? block.length : dated;
      if (COLLECTED.test(block)) return whole(block.slice(0, end)) + block.slice(end);
      if (!mark) return /\n/.test(block.trim()) ? block : line(block);
      end = Math.max(mark.length, end);
      return mark + block.slice(mark.length, end).split('\n').map(function(part) { return part.trim() ? whole(part, true) : part; }).join('\n') + block.slice(end);
    }).join('').replace(/(?:\r?\n[ \t]*){3,}/g, '\n\n');
    return text.trim() === raw.trim() ? {text: raw, changed: false} : {text: text.trim(), changed: true};
  }
  global.JSMemoCleanV1 = {clean: clean, tidy: tidy, joined: joined};
})(typeof window === 'undefined' ? globalThis : window);
