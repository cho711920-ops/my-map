import { expect, test } from "@playwright/test";
import { openDetailedFilters } from "./open-detailed-filters.mjs";

test.beforeEach(async ({ page, context }) => {
  await context.route("**/*", route => {
    return new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-fixture-ready", "true");
});

test("search stays next to select all and narrows only the existing listing scope", async ({ page, isMobile }) => {
  if (isMobile) await page.locator('[data-mobile-view="list"]').click();
  const toolbar = page.locator("#listToolbar");
  const search = page.locator("#listSearchV313");
  const cards = page.locator("#list .item");
  await expect(toolbar.locator("#detailBtn")).toHaveCount(0);
  await expect(toolbar.locator(".list-master-select + .list-search-v313")).toBeVisible();
  const source = await page.evaluate(() => listSearchBaseItemsV313.map(item => item.propertyId));
  await expect(cards).toHaveCount(2);
  await search.fill("탄방 상가");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("탄방동");
  await search.fill("브라우저 검사 전용");
  await expect(cards).toHaveCount(2);
  await search.fill("없는 매물");
  await expect(cards).toHaveCount(0);
  await expect(page.locator("#list")).toContainText("현재 목록에 일치하는 매물이 없습니다.");
  await search.clear();
  await expect(cards).toHaveCount(2);
  expect(await page.evaluate(() => listSearchBaseItemsV313.map(item => item.propertyId))).toEqual(source);
  await openDetailedFilters(page);
  await expect(page.locator(isMobile ? "#v6DetailSheetPortal.open" : "#detailFilter.open")).toBeVisible();
});

test("Enter and the search button find verified memo hits without adding rows from outside the current list", async ({ page, isMobile }) => {
  if (isMobile) await page.locator('[data-mobile-view="list"]').click();
  await page.evaluate(() => {
    window.__listMemoRequests = [];
    window.JSQueryListingsV152 = {
      active: () => false,
      bindSummaryCard: () => {},
      listingMemoScopeV315: () => "fixture-lease-revision",
      searchListingMemosV315: term => {
        window.__listMemoRequests.push(term);
        return Promise.resolve(new Map([
          ["FIXTURE-LEASE-2", "verified-source"],
          ["FIXTURE-LEASE-1", "different-source"],
          ["NOT-IN-THIS-LIST", "verified-source"]
        ]));
      }
    };
    showList(listSearchBaseItemsV313.map(item => ({
      ...item, memo: "", queryRowV152: true, sourceSnapshotKey: "verified-source"
    })));
  });
  const search = page.getByRole("searchbox", {name:"목록 내 건물명·메모 검색"});
  const submit = page.getByRole("button", {name:"목록 검색 실행"});
  const cards = page.locator("#list .item");
  for (const [keyword, submitSearch] of [
    ["뷰티", () => search.press("Enter")],
    ["미용", () => submit.click()]
  ]) {
    await search.fill(keyword);
    await submitSearch();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("탄방동");
    await expect(page.locator("#listSearchStatusV315")).toHaveText("현재 목록에서 1개 찾음");
  }
  expect(await page.evaluate(() => window.__listMemoRequests)).toEqual(["뷰티", "미용"]);
  await expect(page.locator("#mapListingCountValueV825")).toHaveText("2개");
  await search.clear();
  await expect(cards).toHaveCount(2);
});

async function installMapBoundary(page) {
  await page.evaluate(() => {
    document.querySelector("#fixtureControls").hidden = true;
    const lot = {
      address_name:"대전광역시 서구 괴정동 46-1",
      region_3depth_name:"괴정동",
      main_address_no:"46",
      sub_address_no:"1",
      mountain_yn:"N",
      b_code:"3017010800"
    };
    class LatLng {
      constructor(lat, lng) { this.lat = lat; this.lng = lng; }
      getLat() { return this.lat; }
      getLng() { return this.lng; }
    }
    class CustomOverlay {
      constructor(options) {
        this.node = options.content;
        Object.assign(this.node.style, { position:"absolute", left:this.node.hasAttribute("data-note") ? "45%" : "62%", top:"62%", zIndex:"41" });
        this.setMap(options.map);
      }
      setMap(value) {
        if (value) document.querySelector("#map").append(this.node);
        else this.node.remove();
      }
    }
    let level = 7;
    const listeners = new Map();
    window.getAdministrativeClusterModeV655 = value => value >= 8 ? "district" : value >= 7 ? "neighborhood" : "";
    window.kakao = { maps: {
      LatLng, CustomOverlay,
      Point:class { constructor(x, y) { this.x = x; this.y = y; } },
      event:{ addListener(_target, name, listener) { listeners.set(name, listener); }, preventMap() {} },
      services:{ Status:{ OK:"OK" } }
    } };
    window.geocoder = {
      addressSearch(address, callback) {
        if (address === lot.address_name) {
          callback([
            { x:"127.39", y:"36.36", address:{ ...lot, address_name:"대전광역시 서구 괴정동 46-10",sub_address_no:"10" } },
            { x:"127.38", y:"36.35", address:lot }
          ], "OK");
        } else callback([], "ZERO_RESULT");
      },
      coord2Address(lng, lat, callback) {
        callback([{ address:lot }], "OK");
      }
    };
    Object.assign(window.map, {
      getProjection:() => ({ coordsFromContainerPoint: () => new LatLng(36.3501, 127.3801) }),
      getLevel:() => level,
      setLevel:value => {
        level = value;
        window.__officeLevelV313 = value;
        listeners.get("zoom_changed")?.();
      },
      setCenter:point => { window.__officeCenterV313 = [point.getLat(), point.getLng()]; }
    });
  });
  await page.addScriptTag({ url:"/js/building-register-v6.js" });
  await page.addScriptTag({ url:"/js/map-site-tools-v313.js" });
}

async function openSiteMenu(page, isMobile) {
  const map = page.locator("#map");
  const rect = await map.boundingBox();
  const x = Math.round(rect.width * 0.34);
  const y = Math.round(rect.height * 0.52);
  if (isMobile) {
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", { type:"touchStart",touchPoints:[{x:rect.x + x, y:rect.y + y}] });
    await expect(page.locator(".map-site-panel-v313")).toBeVisible();
    await client.send("Input.dispatchTouchEvent", { type:"touchEnd",touchPoints:[] });
    await client.detach();
  } else await map.click({ button:"right", position:{x,y} });
}

test("map gestures show the exact parcel and save a personal memo without changing listing data", async ({ page, isMobile }) => {
  await installMapBoundary(page);
  if (isMobile) await page.locator('[data-mobile-view="map"]').click();
  const menu = page.locator(".map-site-panel-v313");
  await openSiteMenu(page, isMobile);
  await expect(menu.locator("[data-address]")).toHaveText("대전광역시 서구 괴정동 46-1");
  await menu.getByRole("button", {name:"현장 메모", exact:true}).click();
  await menu.getByRole("textbox").fill("가상 위치 현장 메모");
  await menu.getByRole("button", {name:"저장", exact:true}).click();
  await expect(menu).toBeHidden();
  const note = page.locator(".map-site-pin-v313[data-note]");
  // Saving while zoomed out must not bypass the administrative visibility rule.
  await expect(note).toHaveCount(0);
  for (const mode of ["lease", "building_sale", "land_sale", "lease"]) {
    await page.evaluate(mode => JSListingTradeV1.setMode(mode), mode);
    for (const level of [6, 5, 7, 8, 7, 6]) {
      await page.evaluate(value => window.map.setLevel(value), level);
      await expect(note).toHaveCount(level >= 7 ? 0 : 1);
    }
  }
  await page.evaluate(() => {
    window.map.setLevel(7);
    document.getElementById("mapSiteNotesV313").click();
    window.map.setLevel(6);
  });
  await expect(note).toHaveCount(0);
  await page.evaluate(() => document.getElementById("mapSiteNotesV313").click());
  await expect(note).toHaveCount(1);
  await note.click();
  await expect(menu.getByRole("textbox")).toHaveValue("가상 위치 현장 메모");
  await menu.getByRole("button", {name:"지도 위치 메뉴 닫기"}).click();
  const office = page.locator(isMobile ? "#mapOfficePhoneV313" : "#mapOfficeV313");
  await office.click();
  await expect(page.getByRole("button", {name:"JS부동산 사무실, 괴정동 46-1"})).toBeVisible();
  expect(await page.evaluate(() => [window.__officeLevelV313, window.__officeCenterV313])).toEqual([1,[36.35,127.38]]);
  await expect(page.locator("#mapListingCountValueV825")).toHaveText("2개");
  expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem(
    "js-map-site-memos-v313:browser-fixture@example.invalid"
  )))[0].text)).toBe("가상 위치 현장 메모");
});

test("the map position menu opens roadview at the selected coordinates before address lookup returns", async ({ page, isMobile }) => {
  await installMapBoundary(page);
  if (isMobile) await page.locator('[data-mobile-view="map"]').click();
  await page.evaluate(() => {
    window.geocoder.coord2Address = (_lng, _lat, callback) => {
      window.__completeSiteLookup = () => callback([], "ZERO_RESULT");
    };
    window.openKakaoRoadviewAtPosition = (lat, lng) => { window.__siteRoadviewTarget = [lat, lng]; };
  });
  await openSiteMenu(page, isMobile);
  const menu = page.getByRole("region", { name: "지도 위치 메뉴" });
  await expect(menu.locator("[data-address]")).toHaveText("지번 확인 중");
  await expect(menu.getByRole("button", { name: "건축물대장", exact: true })).toBeDisabled();
  await menu.getByRole("button", { name: "로드뷰", exact: true }).click();
  await expect(menu).toBeHidden();
  expect(await page.evaluate(() => window.__siteRoadviewTarget)).toEqual([36.3501, 127.3801]);
  await page.evaluate(() => window.__completeSiteLookup());
  await expect(menu).toBeHidden();
  await expect(page.locator("#mapListingCountValueV825")).toHaveText("2개");
});

test("the small office pin appears at street zoom and stays hidden at neighborhood and district zoom", async ({ page, isMobile }) => {
  await installMapBoundary(page);
  if (isMobile) await page.locator('[data-mobile-view="map"]').click();
  const office = page.locator(isMobile ? "#mapOfficePhoneV313" : "#mapOfficeV313");
  const pin = page.getByRole("button", {name:"JS부동산 사무실, 괴정동 46-1"});
  await expect(office).toBeVisible();
  await office.click();
  await expect(pin).toBeVisible();
  await expect(pin.locator("span")).toHaveCSS("width", "28px");
  if (isMobile) expect((await pin.boundingBox()).width).toBeGreaterThanOrEqual(44);
  await (isMobile ? pin.tap() : pin.click());
  const menu = page.getByRole("region", {name:"지도 위치 메뉴"});
  await expect(menu.locator("[data-address]")).toHaveText("대전광역시 서구 괴정동 46-1");
  await menu.getByRole("button", {name:"지도 위치 메뉴 닫기"}).click();
  for (const level of [7, 8, 10]) {
    await page.evaluate(value => window.map.setLevel(value), level);
    await expect(pin).toBeHidden();
    await expect(office).toBeVisible();
  }
  await page.evaluate(() => window.map.setLevel(6));
  await expect(pin).toBeVisible();
});

test("the map register paints a saved official summary before the detailed response arrives", async ({ page, isMobile }) => {
  await installMapBoundary(page);
  if (isMobile) await page.locator('[data-mobile-view="map"]').click();
  await page.evaluate(() => {
    const parcel = {
      sigunguCd:"30170", bjdongCd:"10800", platGbCd:"0", bun:"0046", ji:"0001", lotAddress:"대전광역시 서구 괴정동 46-1"
    };
    localStorage.setItem("js-building-parcel-v1:address:" + parcel.lotAddress, JSON.stringify({ savedAt:Date.now(), parcel }));
    localStorage.setItem("js-building-badge-v4:30170-10800-0-0046-0001", JSON.stringify({
      savedAt: Date.now(),
      data: {
        version:10, action:"buildingRegister", ok:true, partial:true, parcel, fetchedAt:new Date().toISOString(),
        buildings:[{ buildingName:"검수용 대장 건물", mainUse:"근린생활시설", approvalDate:"20200101", elevatorCount:1 }],
        recaps:[], units:[]
      }
    }));
  });
  let release;
  const detail = new Promise(resolve => { release = resolve; });
  await page.route(/\/api\/data\?.*action=buildingRegister/, async route => {
    expect(new URL(route.request().url()).searchParams.get("propertyId")).toBe("");
    await detail;
    return route.abort();
  });
  await openSiteMenu(page, isMobile);
  try {
    const modal = page.locator("#buildingRegisterModalV640");
    await page.locator(".map-site-panel-v313").getByRole("button", {name:"건축물대장"}).click();
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("검수용 대장 건물");
    await expect(modal.getByText("검수용 대장 건물").first()).toBeVisible();
    await expect(modal.locator("#buildingRegisterRefreshV640")).toBeDisabled();
  } finally {
    release();
  }
});
