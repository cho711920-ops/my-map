import {test, expect} from "@playwright/test";
import {readFile} from "node:fs/promises";

const provider = "https://realty.kr.karrotmarket.com/graphql";
const session = "Bearer browser-fixture-provider-session-304";
const fixtureArticle = {id: "global-304", originalId: "304001", corRealtyId: "16012003004160",
  publicAddress: "대전광역시 유성구 장대동", region: {id: "region-304"}, buildingApprovalDate: "2003-03-31",
  topFloor: "6", floor: "1", area: "100.33", images: [{url: "https://img.kr.gcp-karroter.net/realty/article/304001/photo.png?q=90"}],
  viewer: {secret: "not-for-upload"}, privateMemo: "not-for-upload"};

async function setup(page, context, mode = "fetch", expired = false) {
  const requests = [];
  await context.route("https://realty.daangn.com/__collector_fixture__", route => route.fulfill({
    contentType: "text/html; charset=utf-8", body: "<!doctype html><html><head><meta charset='utf-8'></head><body><button id='collect'>조회 검수</button><pre id='result'></pre></body></html>"
  }));
  await context.route(provider, async route => {
    const request = route.request();
    const headers = {"access-control-allow-origin": "https://realty.daangn.com", "access-control-allow-credentials": "true",
      "access-control-allow-methods": "POST,OPTIONS", "access-control-allow-headers": "authorization,content-type,x-realty-platform"};
    if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers});
    const data = request.postDataJSON();
    requests.push({data, authorization: request.headers().authorization});
    return route.fulfill({status: data.variables?.articleId && expired ? 401 : 200, headers,
      json: {data: data.variables?.articleId ? {articleByOriginalArticleId: fixtureArticle} : {viewer: {id: "fixture-viewer"}}}});
  });
  await page.addInitScript({content: await readFile(new URL("../../js/daangn-provider-session-v304.js", import.meta.url), "utf8")});
  await page.goto("https://realty.daangn.com/__collector_fixture__");
  const client = await readFile(new URL("../../js/daangn-collector.js", import.meta.url), "utf8");
  const fn = client.match(/ {2}async function currentBrowserLocationsV304\([^]*?\n {2}}/);
  expect(fn).toBeTruthy();
  await page.addScriptTag({content: `${fn[0]}
    document.getElementById('collect').onclick=async()=>{
      try {const rows=await currentBrowserLocationsV304(['304001']);document.getElementById('result').textContent=JSON.stringify(rows);}
      catch(error){document.getElementById('result').textContent='ERROR:'+error.message;}
    };`});
  await page.evaluate(async ({provider, session, mode}) => {
    const init = {method: "POST", headers: {"content-type": "application/json", authorization: session}, body: JSON.stringify({variables: {}})};
    if (mode === "xhr") {
      await new Promise((resolve, reject) => {const xhr = new XMLHttpRequest();xhr.open("POST", provider);
        xhr.setRequestHeader("content-type", "application/json");xhr.setRequestHeader("authorization", session);
        xhr.onload=resolve;xhr.onerror=reject;xhr.send(init.body);});
    } else if (mode === "request") await fetch(new Request(provider, init));
    else await fetch(provider, init);
  }, {provider, session, mode});
  return requests;
}

for (const mode of ["fetch", "request", "xhr"]) {
  test(`automatic collector obtains only registry metadata from the current browser session: ${mode}`, async ({page, context}) => {
    const requests = await setup(page, context, mode);
    await page.getByRole("button", {name: "조회 검수"}).click();
    await expect(page.locator("#result")).toContainText('"corRealtyId":"16012003004160"');
    const rows = JSON.parse(await page.locator("#result").textContent());
    expect(rows).toHaveLength(1); expect(rows[0].articleId).toBe("304001");
    expect(JSON.stringify(rows)).not.toMatch(/Bearer|not-for-upload|viewer|Authorization|privateMemo/);
    expect(requests).toHaveLength(2); expect(requests[1].authorization).toBe(session);
    expect(requests[1].data.variables).toEqual({articleId: "304001"});
    expect(await page.evaluate(() => ({local: localStorage.length, session: sessionStorage.length}))).toEqual({local: 0, session: 0});
  });
}

test("expired provider login stops the chunk and never returns a successful empty address", async ({page, context}) => {
  await setup(page, context, "fetch", true);
  await page.getByRole("button", {name: "조회 검수"}).click();
  await expect(page.locator("#result")).toContainText("ERROR:당근 로그인 조회가 만료됐습니다");
  expect(await page.evaluate(() => window.__JS_DAANGN_PROVIDER_V304__.ready())).toBe(false);
});
