import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../js/build-capacity-core.js";
import "../js/build-capacity-lookup.js";

const { zones } = globalThis.JSBuildCapacityCore;
const { fromParcelFacts, fromRegister } = globalThis.JSBuildCapacityLookup;
const samples = JSON.parse(readFileSync(new URL("./parcel-facts-sample.json", import.meta.url), "utf8"));
const facts = (...labels) => ({ areaM2: 100, regulationsComplete: true, regulations: [{ items: labels.map(label => ({ label })) }] });

test("토지이음 실제 응답에서 면적과 용도지역을 읽는다", () => {
  const [house, shop] = samples.map(item => fromParcelFacts(item, zones));
  assert.deepEqual([house.landAreaM2, house.zoning, house.districtPlan], [120.3, "제2종일반주거지역", false]);
  assert.deepEqual([shop.landAreaM2, shop.zoning], [587.1, "일반상업지역"]);
  assert.match(house.notices[0], /소로2류\(폭8m~10m\), 중로2류/);
});
test("두 용도지역에 걸치면 고르지 않고, 접한 지정은 세지 않는다", () => {
  const mixed = fromParcelFacts(facts("제2종일반주거지역", "일반상업지역(2020-01-01)", "지구단위계획구역(둔산)"), zones);
  assert.deepEqual([mixed.zoning, mixed.secondaryZoning, mixed.districtPlan], ["", "제2종일반주거지역, 일반상업지역", true]);
  const touching = fromParcelFacts(facts("준주거지역", "일반상업지역(접합)", "지구단위계획구역(접합)"), zones);
  assert.deepEqual([touching.zoning, touching.secondaryZoning, touching.districtPlan], ["준주거지역", "", false]);
});
test("도로 저촉과 불완전한 응답을 알린다", () => {
  assert.match(fromParcelFacts(facts("소로2류(폭 8m~10m)(저촉)"), zones).notices[0], /걸리는 땅/);
  assert.match(fromParcelFacts({ ...facts(), regulationsComplete: false }, zones).notices[0], /원문/);
});

test("건축물대장은 계산표에 있는 용도지역이 하나일 때만 쓴다", () => {
  const register = (...names) => ({ buildings: [{ siteArea: 279, zones: names.map(name => ({ type: "용도지역", name })) }] });
  const read = (data, known) => fromRegister(data, zones, known);
  assert.deepEqual([read(register("도시지역", "제2종 일반주거지역")).zoning, read(register("준주거지역")).landAreaM2, read(register("준주거지역"), { landAreaM2: 1218 }).landAreaM2], ["제2종일반주거지역", 279, 1218]);
  assert.equal(read(register("일반주거지역")), null);
  assert.equal(read(register("준주거지역", "일반상업지역")), null);
  assert.equal(read({ buildings: [] }), null);
});