import { test, expect } from "@playwright/test";

const target = "https://www.eais.go.kr/moct/bci/aaa02/BCIAAA02L01";
const drawer = "#unifiedDetailDrawerV8";
const markets = [
  ["lease", "상가임대", "대전광역시 서구 괴정동 1-1"],
  ["building_sale", "건물매매", "대전광역시 서구 괴정동 3-3"],
  ["land_sale", "토지매매", "대전광역시 유성구 장대동 4-4"]
];
for (const [market, name, address] of markets) test(name + " 대장 opens the official service and keeps the detail", async ({page,context,isMobile}, info) => {
  const requests = [], errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await context.route("**/*", route => {
    const r = route.request(), url = new URL(r.url());
    if (url.hostname === "127.0.0.1") {
      if (r.method() === "POST" || url.searchParams.get("action") === "buildingRegister") requests.push(url.pathname);
      return route.continue();
    }
    if (r.isNavigationRequest()) requests.push(r.url());
    return r.url() === target ? route.fulfill({contentType:"text/html; charset=utf-8",body:"<h2>발급서비스</h2>"}) : route.abort();
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-fixture-ready","true");
  await page.addScriptTag({ url: "/js/building-register-v6.js" });
  await page.evaluate(() => {
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async text => {
      window.__copied = text;
      throw Error("clipboard denied");
    }}});
  });
  if (isMobile) {
    await page.locator("#jsMobileTradeModeV1").selectOption(market);
    await page.locator('[data-mobile-view="list"]').click();
  } else await page.getByRole("button", { name, exact:true }).click();
  await page.locator("#list .item .item-building-name").first().click();
  const detail = page.locator(drawer);
  const button = detail.getByRole("button", { name:"대장", exact:true });
  await expect(button).toBeVisible();
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport();
  await page.screenshot({path:info.outputPath("detail.png")});
  requests.length = 0;
  const [popup] = await Promise.all([page.waitForEvent("popup"), button.click()]);
  await expect(popup).toHaveURL(target);
  await expect(popup.getByRole("heading")).toHaveText("발급서비스");
  expect(await popup.evaluate(() => [window.opener === null,document.referrer])).toEqual([true,""]);
  await popup.close();
  expect(await page.evaluate(() => window.__copied)).toBe(address);
  await expect(page.getByRole("textbox",{name:"매물 주소"})).toHaveValue(address);
  await page.getByRole("dialog",{name:"주소 직접 복사"}).getByRole("button",{name:"닫기"}).click();
  await expect(detail).toBeVisible();
  await expect(page.locator("#buildingRegisterModalV640")).toHaveCount(0);
  expect(requests).toEqual([target]);
  expect(errors).toEqual([]);
});

const testListingId = "abcdefghijklmnopabcdefghijklmnop";
async function mockPublished(page, mobile) {
  await page.evaluate(({id,mobile})=>{
    const meta=document.createElement("meta");
    meta.name="js-eais-edge-id";
    meta.content=id;
    document.head.append(meta);
    if(!mobile) Object.defineProperty(navigator,"userAgent",{value:"Windows NT 10.0 Edg/140.0"});
    window.requests=[];
    window.open=url=>window.requests.push(url);
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>window.requests.push(text)}});
  },{id:testListingId,mobile});
}

test("first Edge click offers only the approved listing, phones copy immediately and no address is persisted",async({page,isMobile},info)=>{
  const openDetail=async()=>{
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-fixture-ready","true");
    await page.addScriptTag({url:"/js/building-register-v6.js"});
    await mockPublished(page,isMobile);
    if(isMobile)await page.locator('[data-mobile-view="list"]').click();
    await page.locator("#list .item .item-building-name").first().click();
    await page.locator(drawer).getByRole("button",{name:"대장",exact:true}).click();
  };
  const expected=["대전광역시 서구 괴정동 1-1",target];
  await openDetail();
  const prompt=page.getByRole("dialog",{name:"세움터 주소 자동 입력"});
  if(!isMobile) {
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole("link",{name:"확장 설치"})).toHaveAttribute("href","https://microsoftedge.microsoft.com/addons/detail/"+testListingId);
    expect(await page.evaluate(()=>window.requests)).toEqual([]);
    await page.screenshot({path:info.outputPath("install.png")});
    await prompt.getByRole("button",{name:"주소 복사 후 세움터 열기"}).click();
  }
  await expect(prompt).toHaveCount(0);
  expect(await page.evaluate(()=>window.requests)).toEqual(expected);
  expect(await page.evaluate(key=>localStorage.getItem(key),"js-eais-intro-v1:"+testListingId)).toBe(isMobile?null:"1");
  await openDetail();
  await expect(prompt).toHaveCount(0);
  expect(await page.evaluate(()=>window.requests)).toEqual(expected);
});

test("an active desktop extension claims the parcel without an install prompt",async({page,isMobile})=>{
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-fixture-ready","true");
  await page.addScriptTag({url:"/js/building-register-v6.js"});
  await mockPublished(page,isMobile);
  await page.evaluate(()=>{
    window.addEventListener("js-realty-eais-address",event=>{
      event.preventDefault();
      window.requests.push({lot:event.detail});
    });
  });
  if(isMobile)await page.locator('[data-mobile-view="list"]').click();
  await page.locator("#list .item .item-building-name").nth(1).click();
  await page.locator(drawer).getByRole("button",{name:"대장",exact:true}).click();
  const lot="대전광역시 서구 탄방동 2-2";
  expect(await page.evaluate(()=>window.requests)).toEqual(isMobile?[lot,target]:[{lot}]);
  await expect(page.locator("dialog.js-eais-guide")).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),"js-eais-intro-v1:"+testListingId)).toBeNull();
});

test("the same lot continues after the first install, never after cancellation or expiry",async({page,isMobile})=>{
  const listing="https://microsoftedge.microsoft.com/addons/detail/"+testListingId;
  await page.context().route(listing,r=>r.fulfill({body:"Test listing"}));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-fixture-ready","true");
  await page.addScriptTag({url:"/js/building-register-v6.js"});
  await mockPublished(page,isMobile);
  if(isMobile)await page.locator('[data-mobile-view="list"]').click();
  await page.locator("#list .item .item-building-name").nth(1).click();
  const button=page.locator(drawer).getByRole("button",{name:"대장",exact:true});
  const guide=page.getByRole("dialog",{name:"세움터 주소 자동 입력"});
  const connect=id=>page.evaluate(id=>{
    window.dispatchEvent(new CustomEvent("js-realty-eais-connected",{detail:id}));
  },id);
  await page.evaluate(()=>{
    window.addEventListener("js-realty-eais-address",e=>{
      if(document.querySelector("dialog.js-eais-guide[open]")){
        e.preventDefault();
        window.requests.push(e.detail);
      }
    });
  });
  const install=async()=>{
    const [store]=await Promise.all([page.waitForEvent("popup"),guide.getByRole("link",{name:"확장 설치"}).click()]);
    await expect(store).toHaveURL(listing);
    await store.close();
    await expect(guide).toBeVisible();
  };
  await button.click();
  await connect(testListingId);
  if(isMobile){
    await expect(guide).toHaveCount(0);
    expect(await page.evaluate(()=>window.requests)).toEqual(["대전광역시 서구 탄방동 2-2",target]);
    return;
  }
  await install();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await connect(testListingId);
  await button.click();
  await install();
  await page.clock.install();
  await page.clock.fastForward(601000);
  await connect(testListingId);
  expect(await page.evaluate(()=>window.requests)).toEqual([]);
  await install();
  await connect("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  expect(await page.evaluate(()=>window.requests)).toEqual([]);
  await connect(testListingId);
  await connect(testListingId);
  await expect(guide).toHaveCount(0);
  expect(await page.evaluate(()=>window.requests)).toEqual(["대전광역시 서구 탄방동 2-2"]);
  await expect(button).toBeVisible();
});
