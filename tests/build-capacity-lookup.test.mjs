import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../js/build-capacity-core.js";
import "../js/build-capacity-lookup.js";

const { zones } = globalThis.JSBuildCapacityCore;
const { fromParcelFacts, fromRegister, fromVworld, zonesInside } = globalThis.JSBuildCapacityLookup;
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

test("브이월드는 땅 안쪽이 드는 용도지역만 센다", () => {
  const box = (left, bottom, right, top) => [[[left, bottom], [right, bottom], [right, top], [left, top], [left, bottom]]];
  const zone = (uname, ...shapes) => ({ properties: { uname }, geometry: { type: "MultiPolygon", coordinates: shapes } });
  const parcel = [box(0, 0, 10, 10)];
  // 옆 땅의 지정이 선 오차만큼만 겹치면 세지 않는다.
  assert.deepEqual(zonesInside(parcel, [zone("제2종 일반주거지역", box(-50, -50, 9.8, 50)), zone("일반상업지역", box(9.8, -50, 50, 50))]), ["제2종일반주거지역"]);
  assert.deepEqual(zonesInside(parcel, [zone("준주거지역", box(-50, -50, 3, 50)), zone("일반상업지역", box(3, -50, 50, 50))]), ["일반상업지역", "준주거지역"]);
  // 구멍으로 빠진 자리는 안쪽이 아니다.
  assert.deepEqual(zonesInside(parcel, [zone("준주거지역", [...box(-50, -50, 50, 50), ...box(-1, -1, 11, 11)])]), []);
});
test("브이월드의 용도지역이 하나일 때만 고르고, 모르는 이름이면 쓰지 않는다", () => {
  const one = fromVworld(["제2종일반주거지역"], zones, { landAreaM2: 210 });
  assert.deepEqual([one.zoning, one.secondaryZoning, one.landAreaM2], ["제2종일반주거지역", "", 210]);
  assert.match(one.message, /브이월드\(국토교통부\)/);
  const two = fromVworld(["일반상업지역", "준주거지역"], zones);
  assert.deepEqual([two.zoning, two.secondaryZoning, two.landAreaM2], ["", "일반상업지역, 준주거지역", null]);
  assert.equal(fromVworld([], zones), null);
  assert.equal(fromVworld(["제2종일반주거지역", "미분류"], zones), null);
});
