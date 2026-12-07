const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");

const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("css/style.css", "utf8");
const quickTools = fs.readFileSync("js/map-quick-tools-v657.js", "utf8");

test("all measurement tools share one centered status panel", () => {
  assert.match(html, /id="mapMeasureStatusV657"[\s\S]*?id="mapMeasureStatusTextV657"/);
  assert.match(html, /class="map-measure-status-content" role="status" aria-atomic="true"/);
  assert.match(quickTools, /function setStatus\([\s\S]*?mapMeasureStatusV657/);
  assert.match(quickTools, /showSpatialResult\("반경검색"/);
  assert.match(quickTools, /showSpatialResult\("그리기"/);
  assert.match(quickTools, /setStatus\(\{title: "거리측정"/);
  assert.match(css, /\.map-measure-status-v657\s*\{[\s\S]*?top:\s*74px;[\s\S]*?left:\s*calc\(\(100vw - var\(--map-sidebar-width-v659/s);
  assert.doesNotMatch(css, /\.map-measure-status-v657\s*\{[^}]*bottom:/s);
});

test("measurement status exposes labelled completion and dismissal actions", () => {
  assert.match(html, /id="mapMeasureStatusCompleteV657" type="button" onclick="completeMapMeasureV657\(\)"/);
  assert.match(html, /id="mapMeasureStatusDismissV657"[\s\S]*?onclick="dismissMapMeasureV657\(\)">해제<\/button>/);
  assert.match(css, /\.map-measure-status-actions button\s*\{[^}]*min-height:\s*38px/);
  assert.match(css, /\.map-measure-status-actions button:focus-visible/);
  assert.match(html, /css\/style\.css\?[^"]*measure-actions-v1=1/);
});
