import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { assetDigest, minifyPublicAsset, versionHtmlAssets } from '../tools/build-cloudflare-assets.mjs';
import { bundleStartupStylesV347 } from '../tools/startup-styles-v347.mjs';
import { releaseUrlsV150 } from '../tools/verify-web-release.mjs';

async function fixture(t) {
  const output = await mkdtemp(resolve(tmpdir(), 'js-map-styles-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  await mkdir(resolve(output, 'css'));
  const digests = new Map();
  async function put(path, css) {
    await writeFile(resolve(output, path), css);
    digests.set(path, assetDigest(css));
  }
  return { output, digests, put };
}

const wrap = body => '<template id="jsAuthenticatedHeadAssets">' + body + '</template>';
const local = html => [...html.matchAll(/<link rel="stylesheet" href="\/?(css\/[\w.-]+\.css)/g)].map(m => m[1]);
const link = (name, extra = '') => '<link rel="stylesheet" href="css/' + name + '.css?v=5&amp;flag=1"' + extra + '>';

test('v347 built head keeps every original rule in cascade order, live print CSSOM and release URLs', async t => {
  const { output, digests, put } = await fixture(t);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const head = html.match(/<template id="jsAuthenticatedHeadAssets">([\s\S]*?)<\/template>/)[0];
  const files = local(head);
  const sources = await Promise.all(files.map(async file => {
    const minified = await minifyPublicAsset(await readFile(new URL('../' + file, import.meta.url), 'utf8'), file);
    await put(file, minified);
    return minified;
  }));
  const styleUrls = source => releaseUrlsV150(versionHtmlAssets(source.replace(/<script\b[^>]*>/g, ''), digests).content);
  const originalUrls = styleUrls(head);
  const bundled = await bundleStartupStylesV347(html, output, digests);
  const builtHead = bundled.match(/<template id="jsAuthenticatedHeadAssets">([\s\S]*?)<\/template>/)[0];
  assert.equal(bundled.replace(builtHead, ''), html.replace(head, ''));
  assert.deepEqual(local(builtHead), ['css/startup-v347-1.css', 'css/print-v2.css', 'css/startup-v347-2.css']);
  assert.equal((builtHead.match(/rel="js-feature" href="css\//g) || []).length, files.length - 1);
  assert.match(builtHead, /rel="stylesheet" as="style" crossorigin href="https:\/\/cdn\.jsdelivr\.net\//);
  const urls = styleUrls(builtHead);
  for (const [file, url] of originalUrls) {
    assert.equal(urls.get(file), url);
    assert.equal(assetDigest(await readFile(resolve(output, file))), digests.get(file));
  }
  const css = await Promise.all(local(builtHead).map(async file => {
    const text = await readFile(resolve(output, file), 'utf8');
    assert.equal(assetDigest(text), digests.get(file));
    assert.ok(urls.get(file).includes('build=' + digests.get(file).slice(0, 16)));
    assert.ok(Buffer.byteLength(text) <= 2097152);
    return text;
  }));
  assert.equal(assetDigest(css.join('\n')), assetDigest(sources.join('\n')));
  assert.equal(await bundleStartupStylesV347(bundled, output, digests), bundled);
});

test('v347 groups only adjacent plain links with matching media and safe stylesheet-relative paths', async t => {
  const { output, digests, put } = await fixture(t);
  const a = 'a{background:url(../icons/example.svg)}', b = '.한글{color:red}';
  await put('css/a.css', a);
  await put('css/b.css', b);
  const media = ' media="(max-width: 640px)"';
  const pair = link('a', media) + link('b', media);
  const barriers = link('a') + link('b', media) + '<style>body{color:blue}</style>' +
    '<!--' + pair + '--><script>const a=\'' + pair + '\';</script>' +
    link('a', ' disabled') + '<link rel="stylesheet" href="css/sub/test.css">';
  const result = await bundleStartupStylesV347(wrap(barriers + pair), output, digests);
  assert.equal(result, wrap(barriers + '<link rel="stylesheet" href="css/startup-v347-1.css"' + media + '>\n' +
    pair.replaceAll('rel="stylesheet"', 'rel="js-feature"')));
  assert.equal(await readFile(resolve(output, 'css/startup-v347-1.css'), 'utf8'), a + '\n' + b);
});

test('v347 keeps charset, namespace, import and current-sheet URLs independent and rejects missing assets', async t => {
  const { output, digests, put } = await fixture(t);
  const inputs = ['@charset "utf-8";a{}', '@namespace svg url("https://example.invalid");', '@import "x.css";',
    'div{mask:url("#mask")}', 'div{background:url(?id=1)}', '\uFEFFh1{}'];
  await put('css/a.css', 'a{}');
  await put('css/b.css', 'b{}');
  for (const css of inputs) {
    await put('css/special.css', css);
    const html = wrap(link('a') + link('special') + link('b'));
    assert.equal(await bundleStartupStylesV347(html, output, digests), html);
  }
  await assert.rejects(bundleStartupStylesV347(wrap(link('a') + link('missing')), output, digests), /missing\.css/);
});

test('v347 respects the worker byte ceiling and never overwrites or bundles unverified files', async t => {
  const { output, digests, put } = await fixture(t);
  const html = wrap(link('a') + link('b'));
  await put('css/a.css', 'a{}');
  await put('css/b.css', 'b{}' + ' '.repeat(2097152 - 6));
  assert.equal(await bundleStartupStylesV347(html, output, digests), html);
  await put('css/b.css', 'b{}');
  await writeFile(resolve(output, 'css/b.css'), 'b{color:red}');
  await assert.rejects(bundleStartupStylesV347(html, output, digests), /Unverified/);
  await put('css/b.css', 'b{}');
  await put('css/startup-v347-1.css', '.original{}');
  await assert.rejects(bundleStartupStylesV347(html, output, digests), /collision/);
  assert.equal(await readFile(resolve(output, 'css/startup-v347-1.css'), 'utf8'), '.original{}');
});
