function markStartupPhaseV148(name) {
  if (window.performance && typeof window.performance.now === "function") {
    document.documentElement.setAttribute("data-startup-"+name+"-ms",String(Math.round(window.performance.now())));
    const navigation=window.performance.getEntriesByType?.("navigation")?.[0];
    if(navigation){document.documentElement.dataset.startupResponseStartMs=String(Math.round(navigation.responseStart));
      document.documentElement.dataset.startupResponseEndMs=String(Math.round(navigation.responseEnd));}
  }
}
markStartupPhaseV148("auth-code");
let authFailureGenerationV149 = 0;
function consumeNavigationSessionV149() {
  const node=document.getElementById("jsNavigationSessionV149");
  if (!node) return null;
  const raw=node.textContent; node.remove();
  try {
    const value=JSON.parse(raw || "null"), age=Date.now()-Number(value && value.checkedAt);
    if (!value || value.version!==149 || typeof value.email!=="string" || !value.email ||
        value.email.length>320 || !Number.isFinite(age) || age<0 || age>10000) return null;
    return value;
  } catch (_) { return null; }
}
let googleClientId = "";
let authenticatedAssetsPromise = null;
let deferredAuthenticatedAssetsPromise = null;
let sessionRetryTimer = 0;
let sessionCheckPending = null;
let lastSessionCheckAt = 0;
let authenticatedHeadStaticAssetsAppended = false;
let authenticatedBodyStaticAssetsAppended = false;
let deferredAuthenticatedScripts = [];
const authenticatedScriptLoads = new Map();
const publicStartupPreloadsV226 = new Set();
function preloadPublicStartupV226() {
  // Download only known, content-fingerprinted public files while the live
  // session is checked. No script execution, app DOM or private data access.
  const files=new Set(['query-collection-v152.js','query-preview-v154.js','data-access-v6.js','initial-listings-cache-v1.js',
    'query-thumbnails-v159.js','query-numeric-v177.js','phone-device-v1.js',
    'style.css','unified-listings-v8.css','mobile-app-v1.css','startup-v347-1.css','startup-v347-2.css']);
  for(const id of ['jsAuthenticatedHeadAssets','jsAuthenticatedBodyAssets']){
    const template=document.getElementById(id);if(!template?.content)continue;
    for(const node of template.content.querySelectorAll('script[src],link[rel="stylesheet"][href]')){
      const url=new URL(node.getAttribute('src')||node.getAttribute('href'),document.baseURI);
      if(url.origin!==location.origin||!/^\/(?:js|css)\/[^/]+$/.test(url.pathname)||!files.has(url.pathname.split('/').pop())||
        !/^[a-f0-9]{16}$/.test(url.searchParams.get('build')||'')||publicStartupPreloadsV226.has(url.href))continue;
      publicStartupPreloadsV226.add(url.href);const preload=document.createElement('link');preload.rel='preload';preload.as=node.tagName==='SCRIPT'?'script':'style';preload.href=url.href;preload.fetchPriority='low';document.head.appendChild(preload);
    }
  }
}
const AUTH_ACCOUNT_SESSION_KEY = "js_authenticated_account_v1";
const PRECISE_LOCATION_KEYS = [
  "js_kakao_navigation_location_v1",
  "js_ai_visit_location_v6"
];
const AI_VISIT_DEVICE_CACHE_KEYS = [
  "js_ai_visit_sessions_v6",
  "js_ai_visit_session_v6"
];

function setApplicationIsolation(locked) {
  window.JSQueryPreviewV154?.clear();
  const application = document.getElementById("wrap");
  if (!application) return;
  application.inert = !!locked;
  if (locked) application.setAttribute("aria-hidden", "true");
  else application.removeAttribute("aria-hidden");
}

function authGate(mode = "login") {
  setApplicationIsolation(true);
  let gate = document.getElementById("jsAuthGate");
  if (!gate) {
    gate = document.createElement("section");
    gate.id = "jsAuthGate";
    document.body.appendChild(gate);
  }
  if (mode === "checking") {
    // A pending session is not a login failure. Keep existing login inputs and
    // drafts intact if an already denied session is checked again.
    if (!gate.dataset.authModeV168) {
      gate.dataset.authModeV168 = "checking";
      gate.className = "js-auth-gate js-auth-checking-v168";
      gate.setAttribute("role", "status");
      gate.setAttribute("aria-live", "polite");
      gate.innerHTML = '<p id="jsAuthStatus" class="js-auth-status">접속 상태를 확인하고 있습니다…</p>';
    }
    return gate;
  }
  if (gate.dataset.authModeV168 === "login") return gate;
  gate.dataset.authModeV168 = "login";
  gate.className = "js-auth-gate";
  gate.removeAttribute("aria-live");
  gate.setAttribute("role", "dialog");
  gate.setAttribute("aria-modal", "true");
  gate.setAttribute("aria-labelledby", "jsAuthTitle");
  gate.setAttribute("aria-describedby", "jsAuthDescription");
  gate.innerHTML = `
    <div class="js-auth-card">
      <div class="js-auth-logo">J S</div>
      <h1 id="jsAuthTitle">JS부동산</h1>
      <p class="js-auth-subtitle">대전 상가 매물지도</p>
      <p id="jsAuthDescription">Google 계정 또는 연결한 아이디로 로그인하세요.</p>
      <div id="jsGoogleLogin" class="js-auth-google"></div>
      <div class="js-auth-divider"><span>또는 발급받은 계정</span></div>
      <form id="jsLocalLoginForm" class="js-auth-local" autocomplete="on">
        <label><span>아이디</span><input name="username" autocomplete="username" autocapitalize="none" required></label>
        <label><span>비밀번호</span><input name="password" type="password" autocomplete="current-password" required></label>
        <button type="submit">아이디로 로그인</button>
      </form>
      <p id="jsAuthStatus" class="js-auth-status" role="alert"></p>
    </div>`;
  gate.querySelector("#jsLocalLoginForm")?.addEventListener("submit", loginWithLocal);
  setApplicationIsolation(true);
  return gate;
}

function status(message) {
  const element = document.getElementById("jsAuthStatus");
  if (element) element.textContent = message || "";
}

async function appendAuthenticatedHeadAssets(onQueryReady) {
  const template = document.getElementById("jsAuthenticatedHeadAssets");
  if (!template) return;
  const nodes = Array.from(template.content.childNodes);
  const scripts = [];
  for (const node of nodes) {
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "SCRIPT") {
      scripts.push(node);
    } else if (!authenticatedHeadStaticAssetsAppended) {
      document.head.appendChild(node.cloneNode(true));
    }
  }
  authenticatedHeadStaticAssetsAppended = true;
  const preloads=preloadAuthenticatedScripts(scripts);
  try {
    for (const script of scripts) {
      await loadScriptInOrder(script, document.head);
      warmInitialDataAfterScript(script);
      if (/(?:^|\/)query-preview-v154\.js(?:\?|$)/.test(script.getAttribute("src") || script.getAttribute("data-auth-bootstrap-v228") || "")) {
        const generation=authFailureGenerationV149;
        if(window.JSQueryListingsEnabledV152===true)window.JSQueryPreviewV154?.restoreInitial?.(()=>generation===authFailureGenerationV149);
      }
      if (/(?:^|\/)query-startup-v152\.js(?:\?|$)/.test(script.getAttribute("src") || script.getAttribute("data-auth-bootstrap-v228") || "")) onQueryReady?.();
    }
  } finally {preloads.forEach(link=>link.remove());}
  template.remove();
}

function appendAuthenticatedApplication() {
  const template = document.getElementById("jsAuthenticatedApplication");
  if (!template) return;
  document.body.insertBefore(template.content.cloneNode(true), template);
  template.remove();
  setApplicationIsolation(true);
}

function loadScriptInOrder(sourceScript, target = document.body) {
  const source = sourceScript.getAttribute("src") || "";
  // Only the exact public startup modules inside the authenticated template
  // may run inline. A later SDK retry must not restart a pending listing read.
  const embedded=sourceScript.getAttribute("data-auth-bootstrap-v228");
  if (!source && ["query-collection-v152.js", "query-preview-v154.js", "data-access-v6.js",
      "query-startup-v152.js", "query-thumbnails-v159.js"].includes(embedded)) {
    if(authenticatedScriptLoads.has(embedded))return authenticatedScriptLoads.get(embedded);
    const script=document.createElement("script");script.dataset.jsAuthenticatedAsset="true";
    script.textContent=sourceScript.textContent;target.appendChild(script);
    script.dataset.jsAuthenticatedAssetLoaded="true";
    const loaded=Promise.resolve(true);authenticatedScriptLoads.set(embedded,loaded);return loaded;
  }
  const key = new URL(source, document.baseURI).href;
  if (authenticatedScriptLoads.has(key)) return authenticatedScriptLoads.get(key);

  const pending = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    for (const attribute of sourceScript.attributes) {
      script.setAttribute(attribute.name, attribute.value);
    }
    script.dataset.jsAuthenticatedAsset = "true";
    script.addEventListener("load", () => {
      script.dataset.jsAuthenticatedAssetLoaded = "true";
      resolve(true);
    }, { once: true });
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error(`앱 구성요소를 불러오지 못했습니다: ${source}`));
    }, { once: true });
    target.appendChild(script);
  }).catch((error) => {
    // Keep already loaded scripts, but allow only the failed URL to be retried.
    authenticatedScriptLoads.delete(key);
    throw error;
  });
  authenticatedScriptLoads.set(key, pending);
  return pending;
}

function warmInitialDataAfterScript(script) {
  if(window.JSQueryListingsEnabledV152===true)return;
  if (/(?:^|\/)initial-listings-cache-v1\.js(?:\?|$)/.test(script.getAttribute("src") || "") &&
      window.JSInitialListingsCacheV1 && typeof window.JSInitialListingsCacheV1.warm === "function") {
    window.JSInitialListingsCacheV1.warm();
  }
  if (
    /(?:^|\/)initial-listings-cache-v1\.js(?:\?|$)/.test(script.getAttribute("src") || "") &&
    window.JSDataAccessV6 &&
    typeof window.JSDataAccessV6.warmInitialData === "function"
  ) {
    window.JSDataAccessV6.warmInitialData();
  }
}

async function appendAuthenticatedBodyAssets(earlyPreloadLinks = []) {
  const template = document.getElementById("jsAuthenticatedBodyAssets");
  if (!template) return;
  const nodes = Array.from(template.content.childNodes);
  const scripts = nodes.filter((node) => (
    node.nodeType === Node.ELEMENT_NODE && node.tagName === "SCRIPT" && node.getAttribute("src")
  ));
  const criticalScripts = scripts.filter((script) => script.hasAttribute("data-auth-critical"));
  const deferredScripts = scripts.filter((script) => !script.hasAttribute("data-auth-critical"));
  // Do not compete with the map and the complete-list snapshot for bandwidth.
  // Only startup-critical files are preloaded; secondary panels begin once the
  // first screen has yielded to the browser.
  const preloadLinks = earlyPreloadLinks.length ? earlyPreloadLinks : criticalScripts.map((node) => {
    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "script";
    preload.href = node.getAttribute("src");
    document.head.appendChild(preload);
    return preload;
  });
  nodes.forEach((node) => {
    if (!authenticatedBodyStaticAssetsAppended && !(node.nodeType === Node.ELEMENT_NODE && node.tagName === "SCRIPT")) {
      document.body.appendChild(node.cloneNode(true));
    }
  });
  authenticatedBodyStaticAssetsAppended = true;

  try {
    for (const script of criticalScripts) {
      await loadScriptInOrder(script);
      warmInitialDataAfterScript(script);
    }
  } catch (error) {
    preloadLinks.forEach((preload) => preload.remove());
    throw error;
  }
  template.remove();
  deferredAuthenticatedScripts = deferredScripts.slice();
  setDeferredFeatureReadiness("loading");
  startDeferredAuthenticatedAssets(preloadLinks);
}

function globalFunctionExists(path) {
  const parts = String(path || "").replace(/^window\./, "").split(".").filter(Boolean);
  let value = window;
  for (const part of parts) {
    if (value == null || !(part in value)) return false;
    value = value[part];
  }
  return typeof value === "function";
}

function hasUnavailableInlineAction(control) {
  const handler = String(control.getAttribute("onclick") || "");
  const ignored = new Set(["if", "for", "while", "switch", "function", "return"]);
  const calls = handler.matchAll(/(?:^|[^\w$.])((?:window\.)?[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/g);
  for (const match of calls) {
    const path = match[1];
    if (!ignored.has(path) && !globalFunctionExists(path)) return true;
  }
  return false;
}

function refreshDeferredControls() {
  document.querySelectorAll("button[onclick]").forEach((button) => {
    const unavailable = hasUnavailableInlineAction(button);
    if (unavailable) {
      if (!button.hasAttribute("data-js-auth-deferred-control")) {
        button.dataset.jsAuthDeferredOriginalAriaDisabled = button.getAttribute("aria-disabled") || "";
        button.dataset.jsAuthDeferredOriginalTitle = button.getAttribute("title") || "";
      }
      button.dataset.jsAuthDeferredControl = "true";
      button.setAttribute("aria-disabled", "true");
      button.setAttribute("aria-busy", "true");
      button.title = "이 기능을 준비하고 있습니다.";
      return;
    }
    if (!button.hasAttribute("data-js-auth-deferred-control")) return;
    const originalAriaDisabled = button.dataset.jsAuthDeferredOriginalAriaDisabled || "";
    if (originalAriaDisabled) button.setAttribute("aria-disabled", originalAriaDisabled);
    else button.removeAttribute("aria-disabled");
    button.removeAttribute("aria-busy");
    const originalTitle = button.dataset.jsAuthDeferredOriginalTitle || "";
    if (originalTitle) button.title = originalTitle;
    else button.removeAttribute("title");
    delete button.dataset.jsAuthDeferredControl;
    delete button.dataset.jsAuthDeferredOriginalAriaDisabled;
    delete button.dataset.jsAuthDeferredOriginalTitle;
  });
}

document.addEventListener("click", (event) => {
  const blocked = event.target && typeof event.target.closest === "function"
    ? event.target.closest("[data-js-auth-deferred-control]")
    : null;
  if (!blocked) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

function authenticatedFeatureStatus() {
  let element = document.getElementById("jsAuthenticatedFeatureStatus");
  if (element) return element;
  element = document.createElement("aside");
  element.id = "jsAuthenticatedFeatureStatus";
  element.className = "js-auth-feature-status";
  element.setAttribute("role", "status");
  element.setAttribute("aria-live", "polite");
  element.innerHTML = '<span data-js-auth-feature-message></span><button type="button" hidden>다시 시도</button>';
  element.querySelector("button").addEventListener("click", () => {
    retryDeferredAuthenticatedAssets();
  });
  document.body.appendChild(element);
  return element;
}

function showAuthenticatedFeatureStatus(message, options = {}) {
  const element = authenticatedFeatureStatus();
  const messageElement = element.querySelector("[data-js-auth-feature-message]");
  const retryButton = element.querySelector("button");
  element.dataset.tone = options.tone || "info";
  element.setAttribute("role", options.tone === "error" ? "alert" : "status");
  if (messageElement) messageElement.textContent = message || "";
  if (retryButton) retryButton.hidden = options.retry !== true;
  element.hidden = !message;
}

function setDeferredFeatureReadiness(state, error) {
  refreshDeferredControls();
  const application = document.getElementById("wrap");
  if (application) {
    if (state === "loading") application.setAttribute("aria-busy", "true");
    else application.removeAttribute("aria-busy");
  }
  if (state === "loading") {
    showAuthenticatedFeatureStatus("부가 기능을 준비하고 있습니다…");
  } else if (state === "error") {
    showAuthenticatedFeatureStatus("일부 기능을 불러오지 못했습니다. 사용할 기능만 다시 불러올 수 있습니다.", { tone: "error", retry: true });
    console.error("지연 앱 구성요소 로딩 실패", error);
  } else {
    showAuthenticatedFeatureStatus("");
  }
}

function scheduleDeferredLoad(load) {
  return new Promise((resolve, reject) => {
    const run = () => Promise.resolve().then(load).then(resolve, reject);
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 600 });
    else setTimeout(run, 120);
  });
}

function startDeferredAuthenticatedAssets(preloadLinks = []) {
  if (deferredAuthenticatedAssetsPromise) return deferredAuthenticatedAssetsPromise;
  deferredAuthenticatedAssetsPromise = scheduleDeferredLoad(async () => {
    // Fetch secondary files together after the first screen has yielded, then
    // execute them in their original dependency order. Failed URLs can retry.
    const deferredPreloads = preloadAuthenticatedScripts(deferredAuthenticatedScripts);
    const failures = [];
    try {
      for (const script of deferredAuthenticatedScripts) {
        const editorPaint = window.JSQueryListingsV152?.pendingEditorPaintV345?.();
        if (editorPaint) await editorPaint;
        try {
          await loadScriptInOrder(script);
          warmInitialDataAfterScript(script);
        } catch (error) {
          failures.push(error);
        } finally {
          refreshDeferredControls();
        }
      }
    } finally {
      deferredPreloads.forEach((preload) => preload.remove());
    }
    if (failures.length) {
      throw new AggregateError(failures, `${failures.length}개 부가 기능을 불러오지 못했습니다.`);
    }
    return true;
  }).finally(() => {
    preloadLinks.forEach((preload) => preload.remove());
  });

  // Observe the rejection for UI feedback while retaining a rejected promise
  // for callers that need an explicit readiness result.
  deferredAuthenticatedAssetsPromise.then(
    () => setDeferredFeatureReadiness("ready"),
    (error) => {
      deferredAuthenticatedAssetsPromise = null;
      setDeferredFeatureReadiness("error", error);
    }
  );
  return deferredAuthenticatedAssetsPromise;
}

function preloadAuthenticatedScripts(scripts) {
  return scripts.filter((script) => {
    if (!script.getAttribute("src")) return false;
    const key = new URL(script.getAttribute("src"), document.baseURI).href;
    return !authenticatedScriptLoads.has(key);
  }).map((script) => {
    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "script";
    preload.href = script.getAttribute("src");
    // Only after approval, get the code for the first list and its photos
    // ahead of secondary controls. Keep public preloads low priority.
    if (/(?:^|\/)query-(?:collection-v152|preview-v154|startup-v152|thumbnails-v159)\.js(?:[?.-]|$)/.test(script.getAttribute("src"))) {
      preload.fetchPriority = "high";
    }
    document.head.appendChild(preload);
    return preload;
  });
}

function retryDeferredAuthenticatedAssets() {
  if (!deferredAuthenticatedScripts.length) return Promise.resolve(true);
  setDeferredFeatureReadiness("loading");
  return startDeferredAuthenticatedAssets();
}

function loadAuthenticatedAssets() {
  if (authenticatedAssetsPromise) return authenticatedAssetsPromise;
  const pending = (async () => {
    const generation=authFailureGenerationV149;let preparing=true;
    appendAuthenticatedApplication();
    const bodyTemplate = document.getElementById("jsAuthenticatedBodyAssets");
    const earlyPreloads = preloadAuthenticatedScripts(Array.from(bodyTemplate?.content.querySelectorAll("script[data-auth-critical][src]") || []));
    try {
      markStartupPhaseV148("head-start");
      await appendAuthenticatedHeadAssets(()=>window.JSQueryListingsV152?.paintCachedPreview?.(()=>preparing&&generation===authFailureGenerationV149));
      markStartupPhaseV148("head-ready");
      await appendAuthenticatedBodyAssets(earlyPreloads);
      preparing=false;
      markStartupPhaseV148("code-ready");
    } catch (error) {
      preparing=false;window.JSQueryPreviewV154?.clear();
      earlyPreloads.forEach(preload => preload.remove());
      throw error;
    }
  })();
  authenticatedAssetsPromise = pending.catch((error) => {
    // Templates and successfully loaded URLs are retained, so a later session
    // retry resumes at only the failed critical asset.
    authenticatedAssetsPromise = null;
    throw error;
  });
  return authenticatedAssetsPromise;
}

async function unlock(email) {
  const authenticationGeneration=authFailureGenerationV149;
  markStartupPhaseV148("session-ready");
  status("앱을 준비하고 있습니다…");
  syncLocationPrivacyForAccount(email);
  await loadAuthenticatedAssets();
  if (authenticationGeneration!==authFailureGenerationV149) throw new Error("로그인 상태를 다시 확인하고 있습니다.");
  setApplicationIsolation(false);
  document.documentElement.classList.remove("auth-pending");
  document.getElementById("jsAuthGate")?.remove();
  document.getElementById("jsAuthUser")?.remove();
  window.dispatchEvent(new Event("js-auth-restored"));
}

function removeStorageKeys(storage, keys) {
  if (!storage) return;
  for (const key of keys) {
    try { storage.removeItem(key); } catch (error) {}
  }
}

function clearPreciseLocationCaches(options = {}) {
  removeStorageKeys(window.sessionStorage, PRECISE_LOCATION_KEYS);
  removeStorageKeys(window.localStorage, PRECISE_LOCATION_KEYS);
  if (options.clearVisitDeviceCache) {
    removeStorageKeys(window.localStorage, AI_VISIT_DEVICE_CACHE_KEYS);
  }
  if (options.clearAccountMarker) {
    removeStorageKeys(window.sessionStorage, [AUTH_ACCOUNT_SESSION_KEY]);
  }
  if (window.JSKakaoNavigation && typeof window.JSKakaoNavigation.clearLocationCache === "function") {
    window.JSKakaoNavigation.clearLocationCache();
  }
  if (window.JSAiVisitRouteV6 && typeof window.JSAiVisitRouteV6.clearLocationCache === "function") {
    window.JSAiVisitRouteV6.clearLocationCache();
  }
  if (window.JSAiVisitV6 && typeof window.JSAiVisitV6.clearLocationCache === "function") {
    window.JSAiVisitV6.clearLocationCache();
  }
}

function syncLocationPrivacyForAccount(email) {
  const normalized = String(email || "").trim().toLowerCase();
  let previous = "";
  try { previous = String(window.sessionStorage.getItem(AUTH_ACCOUNT_SESSION_KEY) || "").trim().toLowerCase(); } catch (error) {}

  // Capture ownership before authenticated assets (including list-manager)
  // can migrate or update this legacy persistent marker.
  if (!Object.prototype.hasOwnProperty.call(window, "JSLegacyStorageOwnerEmailV1")) {
    let legacyStorageOwner = "";
    try { legacyStorageOwner = String(window.localStorage.getItem("js_list_account_email_v6") || "").trim().toLowerCase(); } catch (error) {}
    try {
      Object.defineProperty(window, "JSLegacyStorageOwnerEmailV1", {
        value: legacyStorageOwner,
        writable: false,
        configurable: false
      });
    } catch (error) {
      window.JSLegacyStorageOwnerEmailV1 = legacyStorageOwner;
    }
  }

  // Persistent caches from older releases are never reused. A new tab/account
  // also starts without inheriting another signed-in user's precise position.
  // Account-scoped AI/list dirty envelopes intentionally survive sign-out and
  // account switches; each feature reads only the current authenticated key.
  removeStorageKeys(window.localStorage, PRECISE_LOCATION_KEYS);
  if (!previous || previous !== normalized) {
    clearPreciseLocationCaches({ clearVisitDeviceCache: true });
  }
  try { window.sessionStorage.setItem(AUTH_ACCOUNT_SESSION_KEY, normalized); } catch (error) {}
  window.JSAuthenticatedAccountEmail = normalized;
}

async function sessionRequest(payload) {
  const response = await fetch("/api/session", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload || {})
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || "로그인 승인에 실패했습니다.");
  // A successful POST alone does not prove the tablet saved its session cookie.
  const check = await fetch("/api/session", { credentials: "same-origin", cache: "no-store" });
  const session = await check.json().catch(() => ({}));
  if (!check.ok || !session.email) throw new Error("로그인 연결을 확인하지 못했습니다. 브라우저의 사이트 쿠키 허용을 확인하고 다시 로그인해 주세요.");
  return session;
}

async function finishLogin(session) {
  authFailureGenerationV149 += 1;
  // Reauthentication into the same account keeps the current list and drafts.
  // A different identity must boot its own account-scoped application.
  if (window.JSAuthenticatedAccountEmail && window.JSAuthenticatedAccountEmail === session.email) {
    lastSessionCheckAt = Date.now();
    await unlock(session.email);
  } else location.reload();
}

function loadGoogleLibrary() {
  if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-js-google-identity]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client?hl=ko";
    script.async = true;
    script.defer = true;
    script.dataset.jsGoogleIdentity = "true";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("Google 로그인 모듈을 불러오지 못했습니다."));
    };
    document.head.appendChild(script);
  });
}

async function loadLoginOptions() {
  const configResponse = await fetch("/api/auth-config", { cache: "no-store" });
  if (!configResponse.ok) throw new Error("로그인 설정을 불러오지 못했습니다.");
  const config = await configResponse.json();
  const localForm = document.getElementById("jsLocalLoginForm");
  const divider = document.querySelector(".js-auth-divider");
  const localEnabled = config.localLoginEnabled === true;
  if (localForm) localForm.hidden = !localEnabled;
  if (divider) divider.hidden = !localEnabled;
  googleClientId = String(config.googleClientId || "");
  if (!googleClientId) {
    document.getElementById("jsGoogleLogin")?.setAttribute("hidden", "");
    if (!localEnabled) throw new Error("로그인 설정이 아직 완료되지 않았습니다.");
    return;
  }
  try {
    await loadGoogleLibrary();
  } catch (error) {
    if (!localEnabled) throw error;
    return "Google 로그인을 불러오지 못했습니다. 연결한 아이디로 로그인할 수 있습니다.";
  }
  window.google.accounts.id.initialize({
    client_id: googleClientId,
    callback: loginWithGoogle,
    auto_select: false,
    cancel_on_tap_outside: false
  });
  window.google.accounts.id.renderButton(
    document.getElementById("jsGoogleLogin"),
    { type: "standard", theme: "outline", size: "large", text: "signin_with", shape: "rectangular", width: Math.min(340, document.getElementById("jsGoogleLogin").clientWidth || 340) }
  );
}

async function loginWithGoogle(response) {
  status("승인된 계정인지 확인하고 있습니다…");
  try {
    await finishLogin(await sessionRequest({ loginType: "google", credential: response && response.credential }));
  } catch (error) {
    status(error.message || "로그인에 실패했습니다.");
  }
}

async function loginWithLocal(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  status("아이디와 비밀번호를 확인하고 있습니다…");
  if (submit) submit.disabled = true;
  try {
    const session = await sessionRequest({
      loginType: "local",
      username: form.username.value,
      password: form.password.value
    });
    form.password.value = "";
    await finishLogin(session);
  } catch (error) {
    form.password.value = "";
    form.password.focus();
    status(error.message || "로그인에 실패했습니다.");
  } finally {
    if (submit) submit.disabled = false;
  }
}

async function logout(trigger) {
  const button = trigger && trigger.nodeType === 1 ? trigger : null;
  if (button?.disabled) return;
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    const label = button.querySelector("span");
    if (label) label.textContent = "종료 중";
  }
  try {
    clearPreciseLocationCaches({ clearVisitDeviceCache: true, clearAccountMarker: true });
    if (window.JSUnifiedListingsV8 && window.JSUnifiedListingsV8.clearPhotoCache) window.JSUnifiedListingsV8.clearPhotoCache();
    if (window.JSInitialListingsCacheV1 && typeof window.JSInitialListingsCacheV1.clear === "function") {
      await window.JSInitialListingsCacheV1.clear();
    }
    const response = await fetch("/api/session", { method: "DELETE", credentials: "same-origin" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok === false) {
      throw new Error(result.message || "로그아웃 요청을 완료하지 못했습니다.");
    }
    authFailureGenerationV149 += 1;
    if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
    location.reload();
  } catch (error) {
    showAuthenticatedFeatureStatus(error.message || "로그아웃에 실패했습니다. 잠시 후 다시 시도해주세요.", { tone: "error" });
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      const label = button.querySelector("span");
      if (label) label.textContent = "로그아웃";
    }
  }
}

async function checkSession(options) {
  if (!options.background) authGate("checking");
  try {
    const navigationSession = !options.background && !options.expired ? consumeNavigationSessionV149() : null;
    if (navigationSession) {
      window.JSQueryListingsEnabledV152=navigationSession.queryListingsV152===true;
      lastSessionCheckAt=Date.now();
      document.documentElement.setAttribute("data-session-check-source-v149","navigation");
      await unlock(navigationSession.email);
      return;
    }
    document.documentElement.setAttribute("data-session-check-source-v149","api");
    // The parser may already have started this exact navigation's live check.
    // Consume it once; background checks and expired sessions always read anew.
    const early=window.JSEarlySessionV228;
    delete window.JSEarlySessionV228;
    const sessionRequestV226=!options.background&&!options.expired&&early&&
      Number.isFinite(early.startedAt)&&Date.now()-early.startedAt>=0&&Date.now()-early.startedAt<10000&&early.promise
      ? early.promise.then(value=>value.response||Promise.reject(value.error))
      : fetch("/api/session", { credentials: "same-origin", cache: "no-store", priority: "high" });
    if(!options.background)preloadPublicStartupV226();
    const response = await sessionRequestV226;
    if(!options.background&&!document.documentElement.dataset.startupSessionHeadersMs)markStartupPhaseV148("session-headers");
    lastSessionCheckAt = Date.now();
    if (response.ok) {
      if (sessionRetryTimer) clearTimeout(sessionRetryTimer);
      sessionRetryTimer = 0;
      const result = await response.json();
      if(!options.background)markStartupPhaseV148("session-body");
      if (options.background && !document.getElementById("jsAuthGate")) {
        if (window.JSAuthenticatedAccountEmail !== result.email) location.reload();
        return;
      }
      window.JSQueryListingsEnabledV152=result.queryListingsV152===true;
      await unlock(result.email);
      return;
    }
    if (!deniedSessionV332(response, await response.json().catch(() => null))) {
      throw new Error("인터넷 연결을 기다리는 중입니다.");
    }
    authGate();
    const loginNotice = await loadLoginOptions();
    status([options.expired || options.background ? "로그인 세션이 만료되었습니다. 다시 로그인해 주세요." : "", loginNotice].filter(Boolean).join(" "));
  } catch (error) {
    // A temporary network loss on resume must not lock a usable open screen.
    if (options.background && !document.getElementById("jsAuthGate")) return;
    status(error.message || "인터넷 연결을 기다리는 중입니다.");
    if (!sessionRetryTimer) {
      sessionRetryTimer = setTimeout(function () {
        sessionRetryTimer = 0;
        start();
      }, 3000);
    }
  }
}

function start(options = {}) {
  if (sessionCheckPending) return sessionCheckPending;
  sessionCheckPending = checkSession(options).finally(() => { sessionCheckPending = null; });
  return sessionCheckPending;
}

function deniedSessionV332(response, result) {
  return (response.status === 401 || response.status === 403) && result?.ok === false;
}

let readSessionCheckV332 = null;
function recheckReadSessionV332(account, generation) {
  const current = () => account === window.JSAuthenticatedAccountEmail && generation === authFailureGenerationV149;
  if (!current()) return Promise.resolve("obsolete");
  if (readSessionCheckV332?.account === account && readSessionCheckV332.generation === generation) return readSessionCheckV332.promise;
  const check = { account, generation };
  check.promise = (async () => {
    const response = await fetch("/api/session", {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(4000)
    });
    const result = await response.json();
    if (!current()) return "obsolete";
    if (deniedSessionV332(response, result)) {
      window.dispatchEvent(new Event("js-auth-required"));
      return "denied";
    }
    const email = String(result?.email || "").trim().toLowerCase();
    if (!response.ok || result?.ok !== true || !email) return "unavailable";
    if (email !== account) {
      authFailureGenerationV149 += 1;
      authGate("checking");
      location.reload();
      return "obsolete";
    }
    lastSessionCheckAt = Date.now();
    return "valid";
  })().catch(() => "unavailable").finally(() => {
    if (readSessionCheckV332 === check) readSessionCheckV332 = null;
  });
  readSessionCheckV332 = check;
  return check.promise;
}
recheckReadSessionV332.generation = () => authFailureGenerationV149;
window.JSRecheckReadSessionV332 = recheckReadSessionV332;

window.addEventListener("js-auth-required", () => {
  authFailureGenerationV149 += 1;
  authGate("checking");
  start({ expired: true });
});
window.addEventListener("pageshow", event => {
  if (event.persisted) start({ background: true });
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - lastSessionCheckAt >= 60000) {
    start({ background: true });
  }
});

window.jsSecureLogout = logout;
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
