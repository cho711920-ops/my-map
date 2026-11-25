(function () {
  "use strict";
  if (location.protocol !== "https:" || location.hostname !== "realty.daangn.com" ||
      window.__JS_DAANGN_PROVIDER_V304__) return;
  var ENDPOINT = "https://realty.kr.karrotmarket.com/graphql";
  var DETAIL_HASH = "cef319722498093f66c535b460de95b05520ec4548bccb1ae7f47fd42135e2f0";
  var originalFetch = window.fetch.bind(window);
  var authorization = "";
  function remember(url, headers) {
    try {
      if (new URL(typeof url === "string" ? url : url.url, location.href).href !== ENDPOINT) return;
      var value = new Headers(headers || (typeof url === "object" && url.headers) || {}).get("authorization");
      if (value && /^Bearer\s+\S{10,20000}$/i.test(value)) authorization = value;
    } catch (_) { /* Unrelated requests retain their native behavior. */ }
  }
  window.fetch = function (input, init) {
    remember(input, init && init.headers);
    return originalFetch.apply(null, arguments);
  };
  var targets = new WeakMap();
  var open = XMLHttpRequest.prototype.open;
  var setHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, url) {
    targets.set(this, url);
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (String(name).toLowerCase() === "authorization") remember(targets.get(this), [[name, value]]);
    return setHeader.apply(this, arguments);
  };
  function paths(images) {
    var output = [];
    (images || []).forEach(function (image) {
      [typeof image === "string" ? image : image && image.url, image && image.watermark, image && image.thumbnail]
        .filter(Boolean).forEach(function (url) {try {output.push(new URL(url).pathname);} catch (_) {}});
    });
    return Array.from(new Set(output));
  }
  window.__JS_DAANGN_PROVIDER_V304__ = Object.freeze({
    version: 304,
    ready: function () { return Boolean(authorization); },
    metadata: async function (articleId) {
      if (!/^\d{1,14}$/.test(String(articleId))) throw new Error("당근 원본 광고번호가 올바르지 않습니다.");
      if (!authorization) throw new Error("당근 로그인 조회를 확인하지 못했습니다. 로그인된 당근 지도를 새로 연 뒤 수집해 주세요.");
      var response = await originalFetch(ENDPOINT, {method: "POST", credentials: "include",
        headers: {"content-type": "application/json", "x-realty-platform": "realty-web", Authorization: authorization},
        signal: AbortSignal.timeout(10000), body: JSON.stringify({variables: {articleId: String(articleId)},
          extensions: {persistedQuery: {version: 1, sha256Hash: DETAIL_HASH}}})});
      if (response.status === 401 || response.status === 403) {
        authorization = "";
        throw new Error("당근 로그인 조회가 만료됐습니다. 다시 로그인한 뒤 수집을 이어가 주세요.");
      }
      if (!response.ok) throw new Error("당근 로그인 상세 조회 HTTP " + response.status);
      var payload = await response.json();
      var article = payload.data && payload.data.articleByOriginalArticleId;
      if (payload.errors && payload.errors.length || !article || String(article.originalId) !== String(articleId)) {
        throw new Error("당근 로그인 상세의 원본 광고번호·응답을 확인해 주세요.");
      }
      // Allowlist only. Provider authorization, viewer, owner and private memo
      // fields never leave this page or enter collector state/storage/logs.
      return {articleId: String(article.originalId), providerId: String(article.id || ""),
        corRealtyId: article.corRealtyId || "", regionId: article.region && article.region.id || "",
        publicAddress: article.publicAddress || "", approvalDate: article.buildingApprovalDate || "",
        topFloor: article.topFloor, floor: article.floor, area: article.area, photoPaths: paths(article.images)};
    }
  });
}());
