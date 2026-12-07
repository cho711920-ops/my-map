import { expect, test } from "@playwright/test";

test("history searches older pages and reopens only the selected completed listing", async ({page,context}) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  const requests = [], writes = [];
  let restored = false, release;
  const slow = new Promise(resolve => { release = resolve; });
  const listing = { id:21, propertyId:"TEST-21", title:"가상빌딩", address:"서구 탄방동 646", room:"4층",
    changeAction:"updateProperty", restorable:true, currentStatus:"계약완료",
    changes:[{field:"status",before:"확인",after:"계약완료"}] };
  await page.route("**/api/data?*", async route => {
    const p = new URL(route.request().url()).searchParams;
    const action = p.get("action");
    if (action === "userProfile") return route.fulfill({json:{ok:true,canManageUsers:true,role:"owner"}});
    if (action === "listingHistoryRestorePreview") {
      expect(p.get("historyId")).toBe("21");
      expect(p.get("reopenCompleted")).toBe("1");
      return route.fulfill({json:{ok:true,title:listing.title,address:listing.address,room:listing.room,propertyId:listing.propertyId,expectedVersion:7,
        fields:[{field:"status",current:"계약완료",target:"확인",changedSinceHistory:false}]}});
    }
    if (action !== "listingHistory") return route.fallback();
    const search=p.get("search"),completedOnly=p.get("completedOnly"),cursor=p.get("cursor");
    requests.push({search,completedOnly,cursor});
    if (search==="늦게 오는 결과") {
      await slow;
      return route.fulfill({json:{ok:true,items:[{...listing,title:"이전 검색"}]}});
    }
    if (search==="탄방동 646" && completedOnly==="1") {
      return route.fulfill({json:{ok:true,items:cursor==="21"?[{...listing,id:18,title:"더 오래된 기록",restorable:false}]:
        [{...listing,currentStatus:restored?"확인":"계약완료"}],nextCursor:cursor==="21"?0:21}});
    }
    return route.fulfill({json:{ok:true,items:[{...listing,title:"최근 이력"}]}});
  });
  await page.route("**/api/data", route => {
    if (route.request().method() !== "POST") return route.fallback();
    const body=route.request().postDataJSON();
    if (body.action!=="restoreListingHistory") return route.fallback();
    writes.push(body);restored=true;
    return route.fulfill({json:{ok:true,persisted:true,propertyId:listing.propertyId,fullReload:true}});
  });
  try {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-fixture-ready","true");
    await page.evaluate(() => {
      const center = document.getElementById("operationsCenter");
      center.classList.add("open");center.setAttribute("aria-hidden","false");
      window.loadSheet = (...args) => { window.historyReloadArgs = args; };
    });
    await page.addScriptTag({url:"/js/operations-admin-v1.js"});
    await page.locator("#operationsTabHistory").click();
    const panel=page.locator("#operationsHistoryPanel"),form=panel.getByRole("search",{name:"매물 변경이력 검색"});
    const search=form.getByRole("searchbox");
    await expect(panel).toContainText("최근 이력");
    await search.fill("늦게 오는 결과");
    await search.press("Enter");
    await expect.poll(()=>requests.some(row=>row.search==="늦게 오는 결과")).toBe(true);
    await search.fill("탄방동 646");
    await form.getByRole("checkbox",{name:"계약완료만"}).check();
    await expect(panel).toContainText("가상빌딩");
    const inputBox=await search.boundingBox(), formBox=await form.boundingBox();
    expect(inputBox.x+inputBox.width).toBeLessThanOrEqual(formBox.x+formBox.width+1);
    release();
    await panel.getByRole("button",{name:"이전 기록 더 보기"}).click();
    await expect(panel).toContainText("더 오래된 기록");
    await expect(panel).not.toContainText("이전 검색");
    expect(requests.at(-1)).toEqual({search:"탄방동 646",completedOnly:"1",cursor:"21"});
    await expect(search).toHaveValue("탄방동 646");
    const reopen=panel.getByRole("button",{name:"계약완료 해제",exact:true});
    await reopen.click();
    const dialog=page.getByRole("dialog",{name:/계약완료 해제.*가상빌딩/});
    await expect(dialog).toContainText("서구 탄방동 646 · 4층");
    await expect(dialog.getByRole("checkbox")).toHaveCount(1);
    await dialog.getByRole("button",{name:"취소"}).click();
    expect(writes).toHaveLength(0);
    await reopen.click();
    await dialog.getByRole("button",{name:"계약완료 해제",exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await expect(reopen).toHaveCount(0);
    expect(writes).toMatchObject([{historyId:21,reopenCompleted:true,fields:["status"],expectedVersion:7,expectedPropertyId:listing.propertyId,expectedValues:{status:"계약완료"}}]);
    expect(await page.evaluate(()=>window.historyReloadArgs)).toEqual([true,true]);
  } finally { release(); }
});
