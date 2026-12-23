import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../js/build-capacity-core.js";

// 기준값은 Excel이 계산한 결과다. JS 결과로 다시 만들지 말 것.
const { calculate } = globalThis.JSBuildCapacityCore;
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
