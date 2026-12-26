import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, relative, sep } from "node:path";
import { transform } from "esbuild";
import { bundleStartupStylesV347 } from "./startup-styles-v347.mjs";
import { newVersionCss, newVersionHtml, THEME_PREFIX } from "./new-version-html.mjs";
import { newVersionPalette } from "./new-version-palette.mjs";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, ".cloudflare-assets");
const directories = ["assets", "css", "data", "icons", "js"];
const files = [
  "_headers",
  "index.html",
  "phone-check.html",
  "favicon.svg",
  "manifest.webmanifest",
  "offline.html",
  "collector-install.html",
  "daangn-collector-install.html",
  "gongsil-collector-install.html",
  "naver-collector-install.html"
];

export async function minifyPublicAsset(source, filename) {
  const loader = filename.endsWith(".css") ? "css" : "js";
  const result = await transform(source, {
    loader,
    sourcefile: filename,
    target: loader === "js" ? "es2020" : "chrome100",
    minifyWhitespace: true,
    minifySyntax: true,
    // Inline HTML actions and older modules call global function names.
    // Avoid renaming these public contracts or wrapping classic scripts.
    minifyIdentifiers: false,
    legalComments: "inline",
    charset: "utf8"
  });
  return result.code;
}

export function assetDigest(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

export function versionHtmlAssets(html, digests) {
  const publicUrls = new Set();
  const content = html.replace(/\b(src|href)="([^"]+)"/g, (original, attribute, value) => {
    const decoded = value.replaceAll("&amp;", "&");
    if (/^(?:[a-z]+:|\/\/|#)/i.test(decoded)) return original;
    const url = new URL(decoded, "https://js-map.invalid/");
    const path = url.pathname.slice(1);
    const digest = digests.get(path);
    if (!/^(?:js\/.*\.js|css\/.*\.css)$/.test(path) || !digest) return original;
    url.searchParams.set("build", digest.slice(0, 16));
    // Existing renderer/HTTP entries can survive an in-place public-cache
    // repair. Move boot references once; keep content hashes and user data.
    url.searchParams.set("startup-cache", "275");
    const versioned = url.pathname + url.search;
    publicUrls.add(versioned);
    return `${attribute}="${versioned.replaceAll("&", "&amp;")}"`;
  });
  return { content, publicUrls: [...publicUrls].sort() };
}

// Ship the authenticated read path in the inert head template. On a cold
// visit this avoids two sequential downloads after session verification.
const startupModules = new Set(['js/query-collection-v152.js','js/query-preview-v154.js',
  'js/data-access-v6.js','js/query-startup-v152.js','js/query-thumbnails-v159.js']);
export function inlineStartupProjectionV228(html, sources) {
  let projected=html.replace(/(<template id="jsAuthenticatedHeadAssets">)([\s\S]*?)(<\/template>)/, (_whole,open,body,close) =>
    open+body.replace(/<script src="([^\"]+)"\s*><\/script>/g,(original,src)=>{
      const path=new URL(src.replaceAll('&amp;','&'),'https://js-map.invalid/').pathname.slice(1);
      if(!startupModules.has(path)||!sources.has(path))return original;
      const metadata=path==='js/query-startup-v152.js'?'<link rel="js-feature" href="'+src+'">':'';
      return metadata+'<script data-auth-bootstrap-v228="'+path.split('/').pop()+'">'+sources.get(path).replace(/<\/script/gi,'<\\/script')+'</script>';
    })+close);
  // Embedded code has no corresponding network load. Do not download a second
  // copy through a stale preload while the tiny live identity request waits.
  projected=projected.replace(/<link\b[^>]*\brel="preload"[^>]*>/g,tag=>{
    const value=tag.match(/\bhref="([^"]+)"/)?.[1];if(!value)return tag;
    const path=new URL(value.replaceAll('&amp;','&'),'https://js-map.invalid/').pathname.slice(1);
    return startupModules.has(path)&&sources.has(path)?
      '<link rel="js-feature" href="'+value+'">':tag;
  });
  // This stylesheet otherwise blocks the deferred auth module even when its
  // live verification has already returned. Keep the exact public CSS inline.
  if(sources.has('css/auth-gate-v1.css'))projected=projected.replace(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^\"]*css\/auth-gate-v1\.css[^\"]*)"[^>]*>/,
    (_tag,url)=>'<link rel="js-feature" id="authenticationStyleV229" href="'+url+'"><style data-auth-gate-style-v229>'+sources.get('css/auth-gate-v1.css').replace(/<\/style/gi,'<\\/style')+'</style>');
  if(!sources.has('js/auth-gate-v1.js'))return projected;
  // Authentication still executes as the same deferred module, with the same
  // live session checks. Its public code rides with HTML instead of another
  // network round trip. Keep its fingerprint as non-fetching release metadata.
  return projected.replace(/<script type="module" src="([^\"]*js\/auth-gate-v1\.js[^\"]*)"><\/script>/,
    (_tag,url)=>'<link rel="js-feature" id="authenticationModuleV228" href="'+url+'"><script type="module" data-auth-gate-v228>'+sources.get('js/auth-gate-v1.js').replace(/<\/script/gi,'<\\/script')+'</script>');
}

async function listFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = prefix + entry.name;
    return entry.isDirectory() ? listFiles(resolve(directory, entry.name), path + "/") : [path];
  }));
  return nested.flat().sort();
}

export async function buildCloudflareAssets() {
  const relativeOutput = relative(root, output);
  if (relativeOutput !== ".cloudflare-assets" || output === root || relativeOutput.startsWith(".." + sep)) {
    throw new Error("The asset output must be the dedicated .cloudflare-assets directory.");
  }
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await Promise.all([
    ...directories.map((directory) => cp(resolve(root, directory), resolve(output, directory), { recursive: true })),
    ...files.map((file) => cp(resolve(root, file), resolve(output, file)))
  ]);

  const paths = await listFiles(output);
  let sourceBytes = 0;
  let minifiedBytes = 0;
  const digests = new Map();
  await Promise.all(paths.map(async (path) => {
    const file = resolve(output, path);
    let contents = await readFile(file);
    if (/^(?:js\/.*\.js|css\/.*\.css)$/.test(path)) {
      sourceBytes += contents.byteLength;
      const source = contents.toString("utf8");
      contents = Buffer.from(await minifyPublicAsset(/^css\/new-version-/.test(path) ? newVersionCss(source) : source, path));
      minifiedBytes += contents.byteLength;
      await writeFile(file, contents);
      const sheet = path.match(/^css\/(?!new-)([\w.-]+\.css)$/)?.[1];
      if (sheet) {
        const themed = newVersionPalette(contents.toString("utf8")), themedPath = "css/" + THEME_PREFIX + sheet;
        await writeFile(resolve(output, themedPath), themed);
        digests.set(themedPath, assetDigest(themed));
      }
    }
    digests.set(path, assetDigest(contents));
  }));

  const versionedUrls = new Set();
  const startupProjection=new Map(await Promise.all(['css/auth-gate-v1.css','js/auth-gate-v1.js',...startupModules].map(async path=>[path,await readFile(resolve(output,path),'utf8')])));
  const publishHtml = async (path, html, application) => {
    const versioned = versionHtmlAssets(html, digests);
    const content=application?inlineStartupProjectionV228(versioned.content,startupProjection):versioned.content;
    await writeFile(resolve(output, path), content);
    digests.set(path, assetDigest(content));
    // The service worker of every account prepares versionedUrls in advance.
    // "/new" is for one account, so its extra files load only when it opens.
    versioned.publicUrls.filter((url) => !/^\/(?:css|js)\/new-/.test(url)).forEach((url) => versionedUrls.add(url));
  };
  await Promise.all(paths.filter((path) => path.endsWith(".html")).map(async (path) => {
    const html = await readFile(resolve(output, path), "utf8");
    if (path !== 'index.html') return publishHtml(path, html, false);
    await publishHtml(path, await bundleStartupStylesV347(html,output,digests), true);
    await publishHtml('new.html', await bundleStartupStylesV347(newVersionHtml(html),output,digests,'css/new-startup-v347-'), true);
  }));
  const workerTemplate = await readFile(resolve(root, "sw.js"), "utf8");
  const version = assetDigest(workerTemplate + "\n" + [...digests.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([path, digest]) => `${path}:${digest}`).join("\n")).slice(0, 24);
  // Build-time public markup contains neither a navigation session nor data.
  // A service worker may reuse this exact shell, while auth-gate still requires
  // a new server session check before touching any account-bound cache/API.
  const shellUrl = "/startup-shell-v216-" + version;
  const shell = await readFile(resolve(output, "index.html"), "utf8");
  if (/id=["']jsNavigationSessionV149["']/.test(shell)) throw new Error("Private bootstrap in public startup shell");
  await writeFile(resolve(output, shellUrl.slice(1) + ".html"), shell);
  // The same public markup for "/new", kept under its own address.
  const newShellUrl = "/startup-shell-new-" + version;
  const newShell = await readFile(resolve(output, "new.html"), "utf8");
  if (/id=["']jsNavigationSessionV149["']/.test(newShell)) throw new Error("Private bootstrap in public startup shell");
  await writeFile(resolve(output, newShellUrl.slice(1) + ".html"), newShell);
  // Public, credential-free release discovery also works while an older
  // worker still owns another open tab. Never publish a session HTML response.
  await writeFile(resolve(output, "public-release-v240.json"), JSON.stringify({
    version: 240, build: version, shellUrl, shellSha256: assetDigest(shell),
    newShellUrl, newShellSha256: assetDigest(newShell),
    assets: versionHtmlAssets(shell, digests).publicUrls.map(url => ({url,
      sha256: digests.get(new URL(url, "https://js-map.invalid").pathname.slice(1))}))
  }));
  const publicUrls = [...new Set([
    ...versionedUrls,
    "/offline", "/icons/js-192.png", "/icons/js-512.png", "/manifest.webmanifest"
  ])].sort();
  const worker = workerTemplate
    .replace('"__JS_MAP_BUILD_VERSION__"', JSON.stringify(version))
    .replace('"__JS_MAP_STARTUP_SHELL__"', JSON.stringify(shellUrl))
    .replace("/* __JS_MAP_PUBLIC_ASSETS__ */ []", JSON.stringify(publicUrls));
  await writeFile(resolve(output, "sw.js"), await minifyPublicAsset(worker, "sw.js"));
  console.log(`Cloudflare assets prepared in ${output}; JS/CSS ${sourceBytes} -> ${minifiedBytes} bytes; public cache ${version}`);
  return { version, sourceBytes, minifiedBytes, publicUrls };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await buildCloudflareAssets();
