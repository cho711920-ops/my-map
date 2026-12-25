import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../js/build-capacity-core.js";

// 기준값은 Excel이 계산한 결과다. JS 결과로 다시 만들지 말 것.
const { calculate, compare } = globalThis.JSBuildCapacityCore;
const cases = JSON.parse(readFileSync(new URL("./build-capacity-cases.json", import.meta.url), "utf8").replace(/^\uFEFF/, ""));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} != ${expected}`);

test("기준 사례가 21개다", () => assert.equal(cases.length, 21));
cases.forEach((item, index) => test(`엑셀 대조 ${index + 1}: ${item.in.zone} ${item.in.use}`, () => {
  const result = calculate(item.in);
  assert.equal(result.ok, true);
  [result.ordinance, result.revised].forEach((side, offset) => {
    near(side.buildingArea, item.out[offset * 3]);
    near(side.totalArea, item.out[offset * 3 + 1]);
    assert.equal(side.floorCount, item.out[offset * 3 + 2]);
    assert.equal(side.reason, item.why[offset]);
  });
  assert.equal(`${result.ordinance.requiredParking}대`, item.why[2]);
}));

test("땅에 맞춰 지상 주차로 가장 넓은 방식을 고르고, 직접 고른 값은 지킨다", () => {
  const pick = (input, fixed) => { const { use, park } = compare(input, fixed).best; return [use, park]; };
  const shop = "근린생활시설(상가)", home = "다가구주택", open = "1층 상가 + 남은 땅 주차", piloti = "1층 필로티 주차", underground = "지하·기계식 주차";
  assert.deepEqual(pick({ land: 100, zone: "제2종일반주거지역" }), [shop, piloti]);
  assert.deepEqual(pick({ land: 40, zone: "제3종일반주거지역" }), [shop, open]);
  assert.deepEqual(pick({ land: 200, zone: "일반상업지역" }), [shop, piloti]);
  assert.deepEqual(pick({ land: 100, zone: "제2종일반주거지역" }, { use: home }), [home, piloti]);
  assert.deepEqual(pick({ land: 100, zone: "제2종일반주거지역" }, { park: underground }), [shop, underground]);
  assert.deepEqual(pick({ land: 100, zone: "일반상업지역" }, { use: "오피스텔", park: open }), ["오피스텔", open]);
  const uses = zone => [...new Set(compare({ land: 100, zone }).options.map(one => one.use))];
  assert.deepEqual([uses("준주거지역"), uses("일반상업지역"), uses("자연녹지지역")], [[shop, home], [shop], [shop]]);
  for (const one of compare({ land: 100, zone: "준주거지역" }).options) assert.equal(one.totalArea, calculate({ land: 100, zone: "준주거지역", ...one }).ordinance.totalArea);
});

test("필수값이 없으면 계산하지 않는다", () => {
  assert.equal(calculate({ zone: "일반상업지역" }).field, "land");
  assert.equal(calculate({ land: 100 }).field, "zone");
  assert.equal(calculate({ land: -5, zone: "일반상업지역" }).field, "land");
  assert.equal(calculate({ land: 100, zone: "constructor" }).field, "zone");
  assert.equal(calculate({ land: 10, unit: "㎡", cut: 10, zone: "일반상업지역" }).field, "cut");
});
test("빈 층고는 기본값과 같아 결과가 부풀지 않는다", () => {
  const input = { land: 200, unit: "㎡", dep: 10, zone: "제2종일반주거지역", park: "지하·기계식 주차" };
  assert.deepEqual(calculate({ ...input, h1: "", h2: 0, nzone: "" }), calculate(input));
});
