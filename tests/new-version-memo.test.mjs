import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/new-version-memo-v1.js';

const clean = globalThis.JSMemoCleanV1.clean;
const lines = memo => clean('(임장가자) ' + memo).text.replace('(임장가자) ', '').split('\n').filter(Boolean);

test('what an office says about itself is left out', () => {
  for (const line of ['안녕하세요. 새봄부동산입니다.', '대전 전 지역 최상 A+물건 다량 보유', '광고에 올리지 않은 매물 최다보유', '상담시간 : 오전 8:00 ~ 오후 11:00',
    '블로그 : https://blog.naver.com/example', '저희는 100% 실매물만을 중개하며, 소유주와 직접 상담 후 진행하고 있습니다.', '가오동556 102호 새봄 부동산', '문의 042)000-0000', '사무실전화 : 042-000-0000',
    '당사는 모든 매물에 대해 철저하게 확인 과정을 거치고 있으며 허위매물 신고는 형사고소 대상입니다.', '고객님의 이익을 최우선으로 하겠습니다.', '2억원 책임보증보험공제 가입되었습니다.', '매매, 전세, 월세 매물 접수도 받습니다',
    '전문주택관리업체에서 주2~3회 주기적으로 건물 복도, 계단, 주차장 등 각종 청소 및 유지, 수선관리를 해드린답니다']) assert.deepEqual(lines(line), [], line);
});

test('what is said about the property stays word for word', () => {
  for (const line of ['보증금 1000만원 월세 80만원 관리비 5만원', '권리금: 있음(유선문의)', '주차 2대 가능합니다.', '엘리베이터 있습니다.', '준공 - 2018년 1월', '가격조정가능합니다.', '임01000000000', '임대인 010-0000-0000 통화함',
    '세입자 있어 약속 잡고 오셔야 해요', '건폐율 60%이하, 용적률150%이하 건축 가능', '주변에 성심당,스타벅스가 도보권내에 있어서 편리합니다.', '근래 어려운 조건인 보증금 전액 보증보험 가입 가능', '고객 전용 주차장 완비',
    '음식점 불가', '실사진0k 창고와사무실 나눠어있으며 복층구조로도 되어있음', '1층 40평 식당 하던 자리, 닥트 있음']) assert.deepEqual(clean('(임장가자) ' + line), {text: '(임장가자) ' + line, changed: false}, line);
});

test('one line that holds both keeps its facts only', () => {
  assert.deepEqual(lines('매매가 30억 / 보증금 1억 월 510만원 ◈ 편안한 거래를 지향하는 새봄부동산입니다. 화장실 3개 리모델링'), ['매매가 30억 / 보증금 1억 월 510만원', '화장실 3개 리모델링']);
  assert.match(lines('<중개대상물의 표시 · 광고 명시사항 관련정보> 개설등록번호 :30140000000000 입주가능일 :즉시입주 방수 : 3개 사용승인일 :1973')[0].trim(), /^입주가능일 :즉시입주 방수 : 3개 사용승인일 :1973$/);
});

test('dated notes of the user and numbers from 공실박스 are never touched', () => {
  const note = '\n[26.12.01] 새봄부동산 042-000-0000 문의주세요 고객님 감사합니다';
  assert.ok(clean('(임장가자) 매물 최다보유' + note).text.endsWith(note));
  assert.equal(clean('(공실박스) 010-0000-0000').changed, false);
  assert.deepEqual(clean(''), {text: '', changed: false}); assert.equal(clean(null).text, '');
});
const {tidy} = globalThis.JSMemoCleanV1;
const ad = '주차가능 · 롯데백화점 뒷편 양도양수 물건. 현재 영업 중인 매장입니다. 보증금·월세 조건은 상황에 맞춰 최대한 조율해 드립니다. 이 매물 외에도 원하시는 업종에 맞는 상가를 함께 비교해 드립니다. 비공개 매물 다수 보유하고 있습니다.';

test('a memo put together from several listings keeps what was typed and tidies each advertisement', () => {
  const typed = '(확인매물) / 오래 성업중인 자리\n[26.11.09] 임01000000000', note = '세움부동산 옆 자리, 통화해 보니 언제든 연락주세요 하심\n비번 1234';
  const {text} = tidy([typed, ad, note, '1000/60'].join('\n\n'));
  assert.ok(text.startsWith(typed + '\n\n주차가능')); assert.ok(text.endsWith(note + '\n\n1000/60')); assert.match(text, /롯데백화점 뒷편 양도양수 물건\.[\s\S]*현재 영업 중인 매장/);
  assert.doesNotMatch(text, /조율|비교해|비공개/);
});

test('short and dated notes of a confirmed listing are left alone', () => {
  for (const memo of ['(확인매물) / 사장님 친절하심 문의 주세요', '(확인매물) / 공실\n[26.12.01] 새봄부동산 042-000-0000 문의주세요 고객님 감사합니다 언제든지 편하게 연락주시면 최선을 다하겠습니다', '사진있음\n\n비번 12345', '', null]) assert.equal(tidy(memo).changed, false, String(memo));
  // A number that was written down with the listing is not an office's.
  assert.match(tidy('(확인매물) / 현재업종 제매장 용문역3분거리, 주차장있음, 외부간판 활용가능 실내화장실 확장이전예정 lpg 010-0000-0000').text, /010-0000-0000/);
});

test('sales talk that only names rent and location goes, a sentence with figures stays', () => {
  assert.deepEqual(lines('장사는 결국 자리입니다. 유동인구, 접근성까지 꼼꼼하게 확인해야 합니다. 1층 33평 / 2층 33평 분리되어 있습니다. 작성 시점 기준 거래 가능한 매물입니다.'), ['1층 33평 / 2층 33평 분리되어 있습니다.']);
});
