import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const origin = "https://www.gongsilbox.com";
const collector = await readFile(new URL("../../js/gongsil-collector.js", import.meta.url), "utf8");

test("a direct click previews only the exact advert's response and sends numbers only on save", async ({ page, context }) => {
  const requests = [];
  const writes = [];
  let releaseSlow;
  const slow = new Promise((resolve) => { releaseSlow = resolve; });
  await context.route("**/*", async (route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const json = (body) => route.fulfill({ json: body, headers: { "access-control-allow-origin": origin } });
    if (path === "/fixture") return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><meta charset="utf-8">
      <button id="building">건물선택</button><button id="first">매물 A</button><button id="second">매물 B</button>
      <script>
        localStorage.setItem('js_gongsil_collector_access_key_v3','fixture-key');
        function list(ids, buildings){fetch('/api/maps/lists',{method:'POST',body:JSON.stringify({bfidxs:ids,bidxs:buildings})});}
        building.onclick=()=>list([], [101]);first.onclick=()=>list([201], []);second.onclick=()=>list([202], []);
      </script>` });
    if (path === "/api/maps/lists") {
      const { bfidxs } = request.postDataJSON();
      requests.push(bfidxs);
      if (bfidxs[0] === 201) await slow;
      const row = bfidxs.length ? { Bidx: 101, Bfidx: bfidxs[0], Admidx: 302,
        Ftel: [{Tel: bfidxs[0] === 201 ? "010-0000-0021" : "010-0000-0022", Ty: "S"}],
        Btel: [{Tel: "010-0000-0099", Ty: "J"}]
      } : { Bidx: 101, Bfidx: 0, Admidx: 0, Ftel: [], Btel: [{Tel: "", Ty: "J"}] };
      return json({res: "success", datas: [row]});
    }
    if (path === "/api/collector") {
      const body = request.postDataJSON();
      writes.push(body);
      return body.contacts ? json({ok:true,added:1,propertyId:"JS-202"})
        : json({ok:true,matches:[{sourceId:"SRC-202",propertyId:"JS-202",tradeType:"lease",version:"v1",parentVersion:1,address:"테스트동 8"}]});
    }
    return route.abort();
  });
  await page.goto(origin + "/fixture");
  await page.addScriptTag({ content: collector });
  await page.getByRole("button", { name: "연락처 한 건 가져오기" }).click();
  const status = page.locator("[data-role=single-contact-status]");
  const preview = page.locator("[data-role=single-contact-preview]");
  const save = page.getByRole("button", { name: "JS부동산에 저장" });
  await page.locator("#building").click();
  await expect(status).toContainText("건물·목록 응답");
  await expect(save).toBeDisabled();
  expect(writes).toEqual([]);
  await page.locator("#first").click();
  await page.locator("#second").click();
  await expect(preview).toHaveText("세입자 010-0000-0022");
  await expect(save).toBeEnabled();
  releaseSlow();
  await expect.poll(() => requests.length).toBe(3);
  await expect(preview).not.toContainText("0099");
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toHaveProperty("contacts");
  await save.click();
  await expect(status).toHaveText("연락처 1개를 저장했습니다.");
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({ advert: {buildingId:"101",advertId:"202",advertiserId:"302"},
    selection: {sourceId:"SRC-202",propertyId:"JS-202",version:"v1",parentVersion:1},
    contacts: [{role:"세",phone:"010-0000-0022"}] });
  expect(requests).toEqual([[],[201],[202]]);
});
