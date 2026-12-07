import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=readFileSync('js/unified-listings-v8.js','utf8');
const ast=ts.createSourceFile('source.js',source,ts.ScriptTarget.Latest,true);
const names=new Set(['text','esc','rawDescriptionHtmlV140','saleOccupancyMemoHtmlV180','cleanSourceDescriptionV140','sourceDescriptionHtmlV140','operatingMemoHtmlV140','editableMemoTextV144','memoEditorRawHtmlV144']);
const functions=[];
function visit(node){if(ts.isFunctionDeclaration(node)&&names.has(node.name?.text))functions.push(node.getText(ast));else ts.forEachChild(node,visit);}
visit(ast);assert.equal(functions.length,names.size);
const ctx=vm.createContext({});vm.runInContext(functions.join('\n'),ctx);
const clean=value=>ctx.cleanSourceDescriptionV140(value);
const screenshot=readFileSync('tests/fixtures/source-description-v140.txt','utf8');

test('reported screenshot removes broker self-promotion while retaining every property fact',()=>{
 const result=clean(screenshot);assert.equal(result.changed,true);assert.doesNotMatch(result.text,/\uFE0F/);
 for(const value of ['주차가능','무권리','코너 상가','광고,활용성좋음','5000','315','159.89','48.4','광고효과 좋음','트램역세권','도안대로변','내부 규약 준수','방 없음','단독사용 남·여 각 1'])assert.ok(result.text.includes(value),value);
 for(const value of ['전화상담','13년','책임중개','책임 중개','책임보험','상담문의','채팅보다','공인중개사','고객님의','허위광고'])assert.ok(!result.text.includes(value),value);
});

for(const value of [
 '광고 효과 좋은 코너 상가 / 주차 3대 / 월세 100만원',
 '입주 즉시 가능. 권리금 협의, 배기시설 양도 가능.',
 '중개사무소로 사용 중인 1층 20평 사무실',
 '책임보험 미가입 확인 필요. 임대인 통화 후 재확인.',
 '계약 전 공인중개사에게 용도변경 가능 여부 확인',
 '관리실 010-1234-5678 책임보험 가입 여부 문의',
 '월세 220만원, 보증금 24,000만원, 실투자 58,000만원',
 '지하1층. 전기 15kw, 전면 8m. 대로변 노출 좋음.',
 '토지 200평. 지분 매매가 2억원. 도로접면 미확인.',
 '공인중개사무소 입점 불가 / 동종업종 제한',
 '전용면적 159.89m² / 공용화장실 / 주차 불가',
 '중개업소 홍보인지 판단하기 애매한 설명',
 '임차인은 2억원 책임보험 가입 필수',
 '영업배상 책임보험 2억원 가입 조건',
 '공인중개사무소 입점 가능',
 '공인중개사무소 사용 가능',
 '임대인 요청: 세입자 책임보험 가입 의무'
])test('preserves factual, qualified or ambiguous text: '+value,()=>{
 const result=clean(value);assert.equal(result.changed,false);assert.equal(result.text,value);
});

test('does not truncate facts following a promotional section or insurance claim',()=>{
 const raw='공인중개사무소 소개\n한국공인중개사협회 2억 원 책임보험 가입\n보증금 5000만원 월세 315만원\n주차 2대 / 즉시입주';
 const result=clean(raw);assert.ok(!result.text.includes('보험'));assert.match(result.text,/5000만원 월세 315만원/);assert.match(result.text,/주차 2대 \/ 즉시입주/);
});
test('removes only a known phrase when property terms share its clause',()=>{
 const result=clean('보증금 5000만원 월세 315만원 성실·책임 중개');assert.match(result.text,/5000만원 월세 315만원/);assert.ok(!result.text.includes('책임'));
});
test('dated manual additions survive even when they quote promotional terms',()=>{
 const suffix='\n[26.11.08] 책임중개 문구 확인. 내 메모는 그대로\n[26.11.09] 사진과 보험 가입 문구를 임대인에게 문의';
 const result=clean('성실·책임 중개 ✅ 보증금 2000만원'+suffix);assert.ok(result.text.endsWith(suffix));
});
test('only source-generated operating memos are projected, never unmarked user notes',()=>{
 const memo='\n  내가 쓴 문구: 성실·책임 중개\n공인중개사무소 소개  \n\n';
 assert.equal(ctx.operatingMemoHtmlV140({source:'네이버',memo}),memo);
 const raw='(임장가자) 월세 100만원 ✅ 성실·책임 중개';
 const item=Object.freeze({source:'네이버',memo:raw,propertyId:'A'}),before=JSON.stringify(item);
 assert.match(ctx.operatingMemoHtmlV140(item),/source-description-clean-v140/);assert.equal(JSON.stringify(item),before);
});
test('manual fallback, unknown sources and clean descriptions do not gain a raw toggle',()=>{
 for(const item of [{source:'직접등록'},{source:'네이버',masterFallback:true},{source:'네이버'}]){
  const raw=item.masterFallback||item.source==='직접등록'?'성실·책임 중개':'월세 100만원';
  assert.equal(ctx.sourceDescriptionHtmlV140(raw,item),raw);
 }
});
test('the original remains available and escaped, without executable ad HTML',()=>{
 const raw='월세 80만원 ✅ 성실·책임 중개 ✅ <img src=x onerror=alert(1)>';
 const html=ctx.sourceDescriptionHtmlV140(raw,{source:'당근'});
 assert.match(html,/<details[^>]*><summary>수집 원문 보기<\/summary>/);assert.ok(!html.includes('<img'));assert.match(html,/&lt;img/);assert.match(html,/성실·책임 중개/);
});
test('promotion-only description does not manufacture any property condition',()=>{
 const html=ctx.sourceDescriptionHtmlV140('성실·책임 중개 ✅ 공인중개사무소 소개',{source:'공실박스'});
 assert.match(html,/매물 설명은 원문에서 확인/);assert.ok(!html.includes('월세'));
});
test('all three collectors and trade types use the same display rule without rewriting input',()=>{
 for(const source of ['네이버','당근','공실박스'])for(const tradeType of ['lease','sale']){
  const original=Object.freeze({source,tradeType,memo:screenshot,salePrice:82000,rent:315});
  const before=JSON.stringify(original),html=ctx.sourceDescriptionHtmlV140(original.memo,original);
  assert.match(html,/source-description-clean-v140/);assert.equal(JSON.stringify(original),before);
 }
});
test('bounded fallback leaves unusually large raw input unchanged',()=>{
 const raw='성실·책임 중개'.repeat(10000);assert.equal(clean(raw).text,raw);assert.equal(clean(raw).changed,false);
});

const reportedV144=JSON.parse(readFileSync('tests/fixtures/source-description-v144.json','utf8')).raw;
test('Yongmun261-10 keeps property facts and dated private notes, omitting brokerage and availability boilerplate',()=>{
 const result=clean(reportedV144);assert.equal(result.changed,true);
 for(const term of ['내부규정에의함','휴게음식점으로 성업중 권리금 유선','후드 및 주방 시설','아파트단지 앞 카페, 배달 추천상가','권리금 : 350만 원','면적 : 약 12 평','주차장 : 불가','부가세 : 없음','주차 대수는 건물 전체 기준','[26.11.09] 사용자 작성 메모'])assert.ok(result.text.includes(term),term);
 for(const term of ['공인중개사','권리와 의무','조건 조율','협의 지원','상담 진행','공제·보험','단순한 매물 안내','본 매물은 광고 게시','광고 게시 이후','유태현'])assert.ok(!result.text.includes(term),term);
 const item={source:'네이버',memo:reportedV144};assert.equal(ctx.editableMemoTextV144(item),result.text);
 assert.match(ctx.memoEditorRawHtmlV144(item),/수집 원문 보기/);assert.match(ctx.memoEditorRawHtmlV144(item),/공제·보험/);
 assert.equal(item.memo,reportedV144);
});
test('editor projection keeps unmarked private text and drafts untouched',()=>{
 const item={source:'네이버',memo:'내 메모: 공인중개사 홍보 문구 확인 필요'};
 assert.equal(ctx.editableMemoTextV144(item),item.memo);assert.equal(ctx.memoEditorRawHtmlV144(item),'');
});

for(const value of ['임대인과 임차인 사이 월세 300만원 조건 조율','임차인 손해배상책임 보장 관련 공제·보험 가입 의무','매매가 2억원, 손해배상책임 보장 관련 공제·보험 가입'])test('known promotional words never erase concrete or tenant obligations: '+value,()=>{assert.equal(clean(value).text,value);});

const reportsV146=JSON.parse(readFileSync('tests/fixtures/source-description-v146.json','utf8'));
for(const sample of reportsV146)test('v146 removes broker-only boilerplate without erasing property facts: '+sample.key,()=>{
 const raw=sample.raw,result=clean(raw);assert.equal(result.changed,true);
 for(const value of sample.keep)assert.ok(result.text.includes(value),sample.key+' keep: '+value);
 for(const value of sample.remove)assert.ok(!result.text.includes(value),sample.key+' remove: '+value);
 assert.equal(clean(result.text).text,result.text,'the projection is stable');
 const item=Object.freeze({source:'네이버',memo:raw,propertyId:'FIXTURE-A'});
 assert.equal(ctx.editableMemoTextV144(item),result.text);assert.equal(item.memo,raw);
 const html=ctx.operatingMemoHtmlV140(item);assert.ok(html.includes(ctx.rawDescriptionHtmlV140(raw)), 'raw remains separately available');
});
for(const value of ['공인중개사무소 맞은편 2층 매물','공인중개사무소로 임대 가능','공인중개사무소 사용 가능','임차인은 손해배상보험 2억원 가입 의무','관리실 전화 문의가 필요합니다','현재 운영 중인 매장으로 조건 협의 가능','매물 등록번호 : 12345, 월세 80만원'])test('v146 retains location, actual use, insurance obligations and property identifiers: '+value,()=>{assert.equal(clean(value).text,value);});
test('v146 broker cleanup preserves the dated private suffix byte for byte and never filters an unmarked note',()=>{
 const note='\n[26.11.09] 임대인 통화. 보험 2억원 가입 문구와 대표 전화 확인 필요\n직접 적은 메모: 언제든지 연락주세요라는 원문 문구 확인';
 const raw=reportsV146[0].raw+note;assert.ok(clean(raw).text.endsWith(note));
 const item={source:'네이버',memo:note.trim()};assert.equal(ctx.editableMemoTextV144(item),item.memo);
});

for(const value of ['수익률18','수익률13','대지면적 77','연면적 200','방수 3','욕실수 2'])test('v146 unitless numeric property fields survive a mixed office paragraph: '+value,()=>{
 const raw='(임장가자) '+value+' 검수공인중개사사무소',result=clean(raw);assert.ok(result.text.includes(value));
});

test('v146 never discards a real price bundled with office insurance in one ambiguous clause',()=>{const raw='보증금 1000만원 검수공인중개사사무소 책임보험 가입';assert.ok(clean(raw).text.includes('보증금 1000만원'));});

test('v146 a marked explicit private note keeps even an office label at its end',()=>{const raw='(임장가자) 메모: 현장 방문 중 간판 확인 · 검수공인중개사 사무소';assert.equal(clean(raw).text,raw);});

test('broker contact labels handle local, main, and spaced mobile numbers without taking adjacent property facts',()=>{
 const raw='(임장가자) 소속 공인중개사 안내 ✺ 주차 2대, 상담전화 : 0 1 0 ‑ 0 0 0 0 ‑ 0 0 0 0 월세: 70만원 ✐ 대표전화: +82 (0)42-000-0000 ✷ TEL : 1588-0000 ✹ 카톡 아이디 : @office_check';
 const result=clean(raw);
 assert.match(result.text,/주차 2대/);
 assert.match(result.text,/월세: 70만원/);
 assert.doesNotMatch(result.text,/상담전화|대표전화|TEL|카톡|office_check|0 1 0/);
 assert.equal(clean(result.text).changed,false);
});

test('advertising cleanup leaves labeled property contacts, dated additions, and ordinary direct inquiry text',()=>{
 const notes='\n[26.12.02] 상담번호: 010-0000-0000과 카톡 ID를 확인할 예정';
 const raw='(임장가자) 검수부동산입니다. ✎ 관리실 상담번호: 042-000-0000 ✎ 임대인 연락처: 010-0000-0001 ✎ 관리비: 7만원 ✎ 문의: 010-0000-0002'+notes;
 const result=clean(raw);
 assert.match(result.text,/관리실 상담번호: 042-000-0000/);
 assert.match(result.text,/임대인 연락처: 010-0000-0001/);
 assert.match(result.text,/관리비: 7만원/);
 assert.doesNotMatch(result.text,/010-0000-0002/);
 assert.ok(result.text.endsWith(notes));
 const direct='직거래, 문의: 010-0000-0003, 월세 70만원';
 assert.equal(clean(direct).text,direct);
});

test('v180 building memo highlights occupancy spans without changing the text or editor',()=>{
 const raw='매매 8억원\n층별 임대현황\n지하1층 원룸1(공실)\n1층 상가 보증금 1,000만원 / 월80만원\n201호 임대중\n총14가구(원룸7, 투룸6, 주인세대)\n주차 4대';
 const item=Object.freeze({tradeType:'sale',saleCategory:'building',source:'직접등록',memo:raw});
 const html=ctx.operatingMemoHtmlV140(item);
 for(const content of ['층별 임대현황','지하1층 원룸1(공실)','201호 임대중']) assert.ok(html.includes('>'+content+'</mark>'),content);
 assert.match(html,/sale-occupancy-highlight-v180">1층 상가 /);assert.match(html,/sale-financial-highlight-v254">보증금 1,000만원<\/mark>/);assert.match(html,/sale-financial-highlight-v254">월80만원<\/mark>/);
 assert.equal(html.replace(/<[^>]*>/g,''),raw);
 assert.match(html,/sale-financial-highlight-v254">매매 8억원<\/mark>/);assert.ok(!html.includes('>주차 4대</mark>'));
 assert.equal(ctx.editableMemoTextV144(item),raw);assert.equal(item.memo,raw);
});
test('v180 occupancy marks do not spill into building-wide price or parcel fields',()=>{
 const item={tradeType:'sale',saleCategory:'building'};
 const html=ctx.saleOccupancyMemoHtmlV180('메모: 1층 상가 2~3층 원룸4 대지면적: 100평',item);
 assert.ok(html.includes('>1층 상가 2~3층 원룸4</mark> 대지면적: 100평'));
 const price=ctx.saleOccupancyMemoHtmlV180('총5층 건물, 매매8억, 대지100평',item);assert.equal(price.replace(/<[^>]*>/g,''),'총5층 건물, 매매8억, 대지100평');assert.doesNotMatch(price,/sale-occupancy-highlight/);assert.match(price,/sale-financial-highlight-v254">매매8억<\/mark>/);
 assert.equal(ctx.saleOccupancyMemoHtmlV180('역세권 주인세대 입주가능 문의) 관리가 잘 된 다가구',item),'역세권 <mark class="sale-occupancy-highlight-v180">주인세대 입주가능</mark> 문의) 관리가 잘 된 다가구');
 const compact=ctx.saleOccupancyMemoHtmlV180('건물 내역: 분리형 원룸1개 / 투룸4개 / 주인세대1개',item);
 for(const unit of ['분리형 원룸1개','투룸4개','주인세대1개'])assert.ok(compact.includes('>'+unit+'</mark>'),unit);
});
test('v180 lease, land and untyped notes retain their existing presentation',()=>{
 const raw='1층 상가\n201호 임대중\n층별현황';
 for(const item of [{tradeType:'lease'},{tradeType:'sale',saleCategory:'land'},{}]) assert.equal(ctx.saleOccupancyMemoHtmlV180(raw,item),raw);
});

test('v254 building financial notes are red and layout stays green without changing source or accepting markup',()=>{
 const raw='층별현황 1층 상가 보증금 2억/월180 융자 없음 실투자금 2억9천 / 연 수익률 8%\n대지 53평 준공2007년\n<img src=x onerror=alert(1)>',item=Object.freeze({tradeType:'sale',saleCategory:'building',memo:raw});
 const html=ctx.operatingMemoHtmlV140(item),financial=[...html.matchAll(/class="sale-financial-highlight-v254">([^<]*)<\/mark>/g)].map(m=>m[1]);
 for(const value of ['보증금 2억','월180','융자 없음','실투자금 2억9천','연 수익률 8%'])assert.ok(financial.includes(value),value);
 assert.match(html,/sale-occupancy-highlight-v180/);assert.doesNotMatch(html,/<img|<mark[^>]*>[^<]*<mark/);assert.ok(html.includes('&lt;img'));
 assert.equal(ctx.editableMemoTextV144(item),raw);assert.equal(item.memo,raw);
 for(const other of [{tradeType:'lease'},{tradeType:'sale',saleCategory:'land'}])assert.equal(ctx.saleOccupancyMemoHtmlV180(raw,other),ctx.rawDescriptionHtmlV140(raw));
});
test('v180 both occupancy text and collected original remain escaped and immutable',()=>{
 const raw='(임장가자) 1층 상가 <img src=x onerror=alert(1)>\n성실·책임 중개';
 const item=Object.freeze({tradeType:'sale',saleCategory:'building',source:'네이버',memo:raw}),html=ctx.operatingMemoHtmlV140(item);
 assert.match(html,/sale-occupancy-highlight-v180/);assert.doesNotMatch(html,/<img/);
 assert.ok(html.includes(ctx.rawDescriptionHtmlV140(raw)));assert.equal(item.memo,raw);
});

test('v184 sale investment slogans are removed clause by clause while actual ledger and private additions remain',()=>{
 const facts='매매가 – 7억 보증금 – 2천만원 / 월 656만원 대출금 – 없음 수익률 – 11.6%\n1층 원룸1호 2층 원룸3호';
 const slogans=['지금 바로 문의하세요.','좋은 매물은 타이밍이 생명입니다!','지금은 현금흐름을 만드는 자산에 투자할 때입니다.','매달 고정 수익이 발생하는 수익형 부동산, 불확실한 시대에 가장 확실한 투자처입니다.','은행 이자보다 높은 월세 수익, 직접 확인해보세요.','다가구 전문을 넘어 모든 물건을 항상 최저가로!!!','오늘이 지금이 가장 싸다!','꼭 팔아야 하는 물건 가장 빠르게 팔아 드리고 좋고 저렴한 물건 가장 빠르게 사드려요','현금흐름 + 시세차익까지 가능한 1석2조 투자 전략!'];
 const suffix='\n[26.11.11] 10억정도면 계약할수있음';
 const raw='(임장가자) '+facts+'\n'+slogans.join('\n')+suffix,result=clean(raw);
 for(const line of facts.split('\n'))assert.ok(result.text.includes(line),line);
 for(const line of slogans)assert.ok(!result.text.includes(line),line);
 assert.ok(result.text.endsWith(suffix));assert.equal(ctx.editableMemoTextV144({source:'당근',memo:raw}),result.text);
 assert.equal(ctx.editableMemoTextV144({source:'당근',memo:slogans.join('\n')}),slogans.join('\n'));
});

const confirmedV236=JSON.parse(readFileSync('tests/fixtures/source-description-v236.json','utf8'));
for(const provider of ['네이버','당근','공실박스'])test('v236 confirmed collection memo retains facts and dated private notes but removes office promotion: '+provider,()=>{
 const suffix='\n[26.11.15] 직접 확인: 성심부동산에 통화할 것. 권리금 협의 필요';
 const raw=confirmedV236.raw+suffix,item=Object.freeze({source:provider,memo:raw});
 const cleaned=ctx.editableMemoTextV144(item);assert.notEqual(cleaned,raw);
 for(const term of confirmedV236.keep)assert.ok(cleaned.includes(term),'missing '+term+'\n'+cleaned);
 for(const term of confirmedV236.remove)assert.ok(!cleaned.slice(0,-suffix.length).includes(term),'promotion '+term+'\n'+cleaned);
 assert.ok(cleaned.endsWith(suffix));assert.ok(cleaned.startsWith('(확인매물)'));assert.equal(clean(cleaned).changed,false);
 const html=ctx.operatingMemoHtmlV140(item);assert.match(html,/source-description-clean-v140/);assert.ok(html.includes(ctx.rawDescriptionHtmlV140(raw)));assert.equal(item.memo,raw);
 assert.equal(ctx.editableMemoTextV144({source:provider,memo:'직접 쓴 메모 '+confirmedV236.raw}),'직접 쓴 메모 '+confirmedV236.raw);
});

test('v236 visit confirmation flattened date suffix remains private and repeat projection is stable',()=>{
 const suffix=' [26.11.15] 직접 확인: 성심부동산에 통화할 것. 권리금 협의 필요';
 const raw=confirmedV236.raw+suffix,projected=ctx.editableMemoTextV144({source:'네이버',memo:raw});
 assert.ok(projected.endsWith(suffix));assert.equal(clean(projected).changed,false);
 const handwritten='(확인매물) / 임대인 요청: 부동산 책임보험 미가입 확인 필요. 주차 불가';
 assert.equal(ctx.editableMemoTextV144({source:'네이버',memo:handwritten}),handwritten);
});
