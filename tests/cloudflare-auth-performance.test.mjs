import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {versionHtmlAssets} from "../tools/build-cloudflare-assets.mjs";

const html = fs.readFileSync("index.html", "utf8");
const auth = fs.readFileSync("js/auth-gate-v1.js", "utf8");
const authCss = fs.readFileSync("css/auth-gate-v1.css", "utf8");
const mobileCss = fs.readFileSync("css/mobile-app-v1.css", "utf8");
const headers = fs.readFileSync("_headers", "utf8");
const build = fs.readFileSync("tools/build-cloudflare-assets.mjs", "utf8");

test("only authentication assets execute before the session is approved", () => {
  assert.match(html, /<template id="jsAuthenticatedHeadAssets">[\s\S]*?js\/data-access-v6\.js[\s\S]*?dapi\.kakao\.com[\s\S]*?<\/template>/);
  assert.match(html, /<template id="jsAuthenticatedApplication">[\s\S]*?id="wrap" inert aria-hidden="true"[\s\S]*?<\/template>/);
  assert.match(html, /<template id="jsAuthenticatedBodyAssets">[\s\S]*?data-auth-critical src="js\/unified-listings-v8\.js[\s\S]*?data-auth-critical src="js\/map\.js[\s\S]*?<\/template>/);
  assert.match(auth, /if \(response\.ok\) \{[\s\S]*?await unlock\(result\.email\)/);
  assert.match(auth, /appendAuthenticatedApplication\(\);[\s\S]*?await appendAuthenticatedHeadAssets\(\(\)=>window\.JSQueryListingsV152\?\.paintCachedPreview\?\.\(\(\)=>preparing&&generation===authFailureGenerationV149\)\);[\s\S]*?await appendAuthenticatedBodyAssets\(earlyPreloads\)/);
  assert.match(auth, /const scripts = \[\][\s\S]*?document\.head\.appendChild\(node\.cloneNode\(true\)\)[\s\S]*?for \(const script of scripts\)/);
  assert.match(auth, /const criticalScripts = scripts\.filter[\s\S]*?for \(const script of criticalScripts\)/);
  assert.match(auth, /deferredAuthenticatedAssetsPromise = scheduleDeferredLoad/);
  assert.match(auth, /requestIdleCallback/);
  assert.match(html, /<script data-auth-critical src="js\/map-quick-tools-v657\.js\?/);
  assert.match(html, /<script data-auth-critical src="js\/current-location-v96\.js\?/);
  assert.match(html, /openUnifiedFavoritesV7\(\); closeMapQuickPopoversV657\(\)/);
  assert.match(html, /<script src="js\/list-manager-v6\.js[^<]+<\/script>\s*<script src="js\/unified-favorites-v7\.js/);
  assert.match(auth, /const preloadLinks = earlyPreloadLinks\.length \? earlyPreloadLinks : criticalScripts\.map/);
  assert.match(auth, /JSDataAccessV6\.warmInitialData\(\)/);
  assert.match(auth, /authenticatedAssetsPromise = null;[\s\S]*?throw error/);
  assert.match(auth, /data-js-auth-deferred-control/);
  assert.match(auth, /throw new AggregateError/);
});

test("the authentication gate isolates the application and fits mobile viewports", () => {
  assert.match(auth, /application\.inert = !!locked/);
  assert.match(auth, /application\.setAttribute\("aria-hidden", "true"\)/);
  assert.match(auth, /gate\.setAttribute\("aria-modal", "true"\)/);
  assert.match(authCss, /width: min\(420px, calc\(100vw - 40px\)\)/);
  assert.match(authCss, /\.js-auth-google iframe[\s\S]*?max-width: 100% !important/);
  assert.match(mobileCss, /#listToolbar > \.list-toolbar-control[\s\S]*?min-height: 44px !important/);
});

test("versioned assets receive immutable caching and security headers", () => {
  const assets = [...html.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)]
    .map(match => new URL(match[1].replaceAll("&amp;", "&"), "https://fixture.test/"));
  assert.ok(assets.length > 0);
  const digests = new Map(assets.map(url => [url.pathname.slice(1), "1234567890abcdef1234567890abcdef"]));
  const built = versionHtmlAssets(html, digests).content;
  const builtAssets = [...built.matchAll(/(?:src|href)="(\/(?:js|css)\/[^"]+)"/g)];
  assert.equal(builtAssets.length, assets.length);
  for (const match of builtAssets) {
    assert.equal(new URL(match[1].replaceAll("&amp;", "&"), "https://fixture.test/").searchParams.get("build"), "1234567890abcdef");
  }
  assert.match(headers, /\/js\/\*[\s\S]*?max-age=31536000, immutable/);
  assert.match(headers, /\/css\/\*[\s\S]*?max-age=31536000, immutable/);
  assert.match(headers, /Content-Security-Policy:/);
  assert.match(headers, /Strict-Transport-Security:/);
  assert.match(build, /"_headers"/);
});
