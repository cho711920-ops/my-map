import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newVersionCss, newVersionHtml, splitSubjects} from '../tools/new-version-html.mjs';
import {newVersionPalette} from '../tools/new-version-palette.mjs';
import '../js/new-version-search-v1.js';
import {sessionNavigationV149, assetsWithSessionV149} from '../cloudflare/src/navigation-session-v149.js';
import {SESSION_COOKIE} from '../cloudflare/src/security.js';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('the new page is the same document plus its own assets', () => {
  const html = newVersionHtml(index);
  const scripts = text => [...text.matchAll(/<script[^>]*src="([^"]+)"/g)].map(match => match[1]);
  const added = scripts(html).filter(src => !scripts(index).includes(src));
  assert.deepEqual(added, ['js/new-version-v1.js?v=54', 'js/new-version-memo-v1.js?v=2', 'js/new-version-search-v1.js?v=3', 'js/new-version-standard-v1.js?v=3', 'js/new-version-purchase-v1.js?v=54', 'js/new-version-capacity-v1.js?v=54', 'js/new-version-graph-v1.js?v=54', 'js/new-version-draw-v1.js?v=54', 'js/new-version-lease-v1.js?v=54', 'js/new-version-estate-v1.js?v=54', 'js/new-version-register-v1.js?v=54', 'js/new-version-building-v1.js?v=54', 'js/new-version-nophoto-v1.js?v=54', 'js/new-version-lot-contacts-v1.js?v=54', 'js/new-version-favorite-v1.js?v=54', 'js/new-version-tidy-v1.js?v=54', 'js/new-version-ease-v1.js?v=54', 'js/new-version-manage-v1.js?v=54', 'js/new-version-office-v1.js?v=54', 'js/new-version-touch-v1.js?v=54', 'js/new-version-phone-v1.js?v=54']);
  const sheets = text => [...text.matchAll(/<link rel="stylesheet" href="css\/([^"?]+)/g)].map(match => match[1]);
  const themed = sheets(html).filter(name => name.startsWith('new-theme-')).map(name => name.slice(10));
  assert.ok(themed.length > 20);
  assert.deepEqual(themed.filter(name => !sheets(index).includes(name)), []);
  assert.deepEqual(scripts(html).filter(src => !added.includes(src)), scripts(index));
  assert.match(html, /<html class="auth-pending" data-ui="new">/);
  // Asked for early, in the head and once each; "/" stays as it was.
  const early = [...html.slice(0, html.indexOf('<title>')).matchAll(/<link rel="preload" as="script" href="([^"]+)">/g)].map(match => match[1]);
  assert.ok(early.length > 30 && early.every(src => scripts(html).includes(src)) && new Set(early).size === early.length);
  assert.ok(html.indexOf('JSEarlyListingV361') > html.indexOf('JSEarlySessionV228') && html.indexOf('JSEarlyListingV361') < html.indexOf('<title>'));
  assert.equal(index.includes('JSEarlyListingV361'), false);
  assert.equal(index.includes('new-version-v1'), false);
  assert.throws(() => newVersionHtml(index.replace('<html class="auth-pending">', '<html>')), /application document changed/);
});

test('the stylesheet transform marks declarations and leaves variables, keyframes and strings alone', () => {
  const css = newVersionCss('/* note */ .a { color: red; --x: 1; background: url("a;b{c}"); .b & { margin: 0 !important; top: 1px } } @keyframes k { from { left: 0; } }');
  assert.match(css, /^@layer js-new-version\{/);
  assert.match(css, /color: red!important;/);
  assert.match(css, /--x: 1;/);
  assert.match(css, /url\("a;b\{c\}"\)!important;/);
  assert.match(css, /margin: 0 !important;/);
  assert.match(css, /top: 1px!important/);
  assert.match(css, /left: 0;/);
  assert.equal(css.split('{').length, css.split('}').length);
});

test('the shipped stylesheets stay balanced after the transform', async () => {
  for (const name of ['new-version-v1.css', 'new-version-windows-v1.css', 'new-version-phone-v1.css', 'new-version-graph-v1.css', 'new-version-draw-v1.css', 'new-version-login-v1.css', 'new-version-look-v1.css']) {
    const css = newVersionCss(await readFile(new URL('../css/' + name, import.meta.url), 'utf8'));
    assert.equal(css.split('{').length, css.split('}').length, name);
    assert.doesNotMatch(css, /!important\s*!important/);
  }
});

test('a signed-in visit to /new is checked like the first page, and other paths are not', () => {
  const request = path => new Request('https://fixture.invalid' + path);
  const signedIn = path => ({method: 'GET', url: 'https://fixture.invalid' + path, headers: new Headers({cookie: SESSION_COOKIE + '=fixture'})});
  assert.equal(sessionNavigationV149(signedIn('/')), true);
  assert.equal(sessionNavigationV149(signedIn('/new')), true);
  assert.equal(sessionNavigationV149(signedIn('/new/other')), false);
  assert.equal(sessionNavigationV149(request('/new')), false);
});

test('without a session the new page is only the static login document', async () => {
  let fetched = 0;
  const response = await assetsWithSessionV149(new Request('https://fixture.invalid/new'), {ASSETS: {fetch: async () => { fetched++; return new Response('login'); }}});
  assert.equal(await response.text(), 'login');
  assert.equal(fetched, 1);
});

test('the repainted copies change colours only', async () => {
  const source = await readFile(new URL('../css/operations-center-v7.css', import.meta.url), 'utf8'), copy = newVersionPalette(source);
  const bare = css => css.replace(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi, 'C');
  assert.notEqual(copy, source);
  assert.equal(bare(copy), bare(source));
  assert.doesNotMatch(copy, /#0568e8/i);
  assert.equal(newVersionPalette('#fade .a{background:url("x#0568e8.svg");color:#c73b33}'), '#fade .a{background:url("x#0568e8.svg");color:#c73b33}');
});

test('one line of search becomes the existing conditions and a keyword', () => {
  const {parse} = globalThis.JSNewVersionSearchV1;
  const check = (text, keyword, values, mode) => assert.deepEqual(parse(text, mode), {found: Object.keys(values).length > 0, keyword, values}, text);
  check('둔산동 1층 월세 200 이하', '둔산동', {minRent: '', maxRent: '200', minFloor: '1', maxFloor: '1'});
  check('괴정동,탄방동 보증금 1억 5천 이하 30평 이상', '괴정동,탄방동', {minDeposit: '', maxDeposit: '15000', minArea: '30', maxArea: ''});
  check('월세 100~200 2층 이상', '', {minRent: '100', maxRent: '200', minFloor: '2', maxFloor: ''});
  check('보 2,000 월 150 지하', '', {minDeposit: '', maxDeposit: '2000', minRent: '', maxRent: '150', minFloor: '', maxFloor: '-0.5'});
  check('은행동 지하 1층 20~40평', '은행동', {minArea: '20', maxArea: '40', minFloor: '-1', maxFloor: '-1'});
  check('봉명동 매매 10억 이하 수익률 5% 이상', '봉명동', {minDeposit: '', maxDeposit: '100000', saleYieldMin: '5', saleYieldMax: ''}, 'building_sale');
  check('매매가 3억 5,000만원 대지 100평', '', {minDeposit: '', maxDeposit: '35000', saleLandMin: '100', saleLandMax: ''}, 'building_sale');
  check('궁동 평당 500 이하 토지 100평 이상', '궁동', {saleUnitPriceMin: '', saleUnitPriceMax: '500', saleLandMin: '100', saleLandMax: ''}, 'land_sale');
  for (const text of ['월평동', '괴정,탄방,월평', '용문동 272-14', '보문산 근처', '예시빌딩 201호', '', '1층집']) check(text, text, {});
});

test('a deposit and a rent said together become both conditions', () => {
  const {parse, drafting} = globalThis.JSNewVersionSearchV1;
  const check = (text, keyword, values, mode) => assert.deepEqual(parse(text, mode), {found: Object.keys(values).length > 0, keyword, values}, text);
  const under = (deposit, rent) => ({minDeposit: '', maxDeposit: String(deposit), minRent: '', maxRent: String(rent)}), over = (deposit, rent) => ({minDeposit: String(deposit), maxDeposit: '', minRent: String(rent), maxRent: ''});
  for (const text of ['보증금1000 월세70', '보증금 1000 월세 70 이하', '1000/70', '1000/70이하', '1000에70이하', '1000에 70 이하', '천에 70', '1천/70', '1,000/70만원 이하', '1000만원에 70만원 이하', '보1000/월70', '1000이하/70이하', '월세70 보증금1000 이하', '1000/70까지', '1000에 70 정도']) check(text, '', under(1000, 70));
  for (const text of ['1000/70이상', '1000/70 이상', '1000에70이상', '보증금1000 월세70 이상', '보증금1000이상 월세70이상', '월세70 보증금1000 이상']) check(text, '', over(1000, 70));
  check('둔산동1000에70이하', '둔산동', under(1000, 70)); check('괴정동,탄방동 1억/300 이하', '괴정동,탄방동', under(10000, 300)); check('천오백에 60', '', under(1500, 60));
  check('보증금1000이상 월세70이하', '', {minDeposit: '1000', maxDeposit: '', minRent: '', maxRent: '70'});
  check('1000~2000/50~100', '', {minDeposit: '1000', maxDeposit: '2000', minRent: '50', maxRent: '100'});
  check('둔산동 1층 1000/70 이하 30평 이상', '둔산동', {...under(1000, 70), minArea: '30', maxArea: '', minFloor: '1', maxFloor: '1'});
  for (const text of ['3/14', '백운초', '천동', '이천동', '역전에 상가', '용문동 272-14']) check(text, text, {});
  check('1000/70이하', '1000/70이하', {}, 'building_sale');
  for (const text of ['1000/', '1000에', '1000/7', '1000에 70이', '둔산동 1000/70이']) assert.equal(drafting(text), true, text);
  for (const text of ['시내에', '용문동 272-14']) assert.equal(drafting(text), false, text);
});

test('a phone waits while a condition is still being typed', () => {
  const {drafting} = globalThis.JSNewVersionSearchV1;
  for (const text of ['둔산동 월세', '둔산동 월세 2', '둔산동 1층', '보증금 1억 ']) assert.equal(drafting(text), true, text);
  for (const text of ['둔산동', '월평', '용문동 272-14', '예시빌딩']) assert.equal(drafting(text), false, text);
});

test('rules are filed under the element they paint, without changing their weight', () => {
  assert.equal(splitSubjects(':where(.a, #b > section):hover'), ':where(.a):hover, :where(#b > section):hover');
  assert.equal(splitSubjects('.x > :is(a, b):not(:disabled)'), '.x > :is(a):not(:disabled), .x > :is(b):not(:disabled)');
  for (const same of [':is(.a, #b)', '.a:is(.b, .c)', ':is(.a, .b) button', '@media (min-width: 1px)', '[title="a, b"]']) assert.equal(splitSubjects(same), same);
});

test('the new design does not make every change of the list look inside other elements', async () => {
  for (const name of ['new-version-v1', 'new-version-windows-v1', 'new-version-phone-v1']) {
    const css = await readFile(new URL('../css/' + name + '.css', import.meta.url), 'utf8');
    assert.deepEqual((css.match(/[^\s{}]*[^{}\n]*:has\([^{]*/g) || []).filter(rule => !rule.includes('.merge-choices-v99')), [], name);
  }
});
