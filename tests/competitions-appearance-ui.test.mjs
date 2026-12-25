import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const publicScriptUrl = new URL("../public/assets/competitions-appearance.js", import.meta.url);
const adminScriptUrl = new URL("../public/assets/competitions-admin-media.js", import.meta.url);
const catalogHtml = await readFile(new URL("../public/competitions/index.html", import.meta.url), "utf8");
const detailHtml = await readFile(new URL("../public/competitions/detail.html", import.meta.url), "utf8");
const publicSource = await readFile(publicScriptUrl, "utf8");
const adminSource = await readFile(adminScriptUrl, "utf8");

function syntaxCheck(url) {
  const result = spawnSync(process.execPath, ["--check", fileURLToPath(url)], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test("competition appearance browser modules remain valid JavaScript", () => {
  syntaxCheck(publicScriptUrl);
  syntaxCheck(adminScriptUrl);
});

test("catalog loads live competitions and links to the calendar and player account", () => {
  assert.doesNotMatch(catalogHtml, /calendar-redirect\.js|http-equiv="refresh"/);
  assert.match(catalogHtml, /data-competition-page="catalog"/);
  assert.match(catalogHtml, /id="featuredCompetition"/);
  assert.match(catalogHtml, /src="\.\.\/assets\/competitions\.js"/);
  assert.match(catalogHtml, /href="\.\.\/events\.html"/);
  assert.match(catalogHtml, /href="\.\.\/account\.html"/);
  for (const html of [detailHtml]) {
    assert.match(html, /competitions-appearance\.css/);
    assert.match(html, /competitions-appearance\.js/);
  }
});

test("public appearance enhancer only reads media through competition API routes", () => {
  assert.match(publicSource, /\/api\/competitions/);
  assert.match(publicSource, /\/media\//);
  assert.doesNotMatch(publicSource, /r2\.|storageKey|COMPETITIONS_MEDIA/);
});

test("admin appearance uploader sends explicit typed media purpose", () => {
  assert.match(adminSource, /x-competition-media-purpose/);
  assert.match(adminSource, /purpose: "icon"/);
  assert.match(adminSource, /purpose: "category"/);
  assert.match(adminSource, /configField: "iconImageId"/);
  assert.match(adminSource, /configField: "categoryImageId"/);
});

test("staff can focus and change each named file selection before a separate upload", async () => {
  const html = await readFile(new URL("../public/competitions/admin/index.html", import.meta.url), "utf8");
  assert.equal(/control\.input\.hidden\s*=\s*true/.test(adminSource), false);
  assert.match(html, /<label for="bannerMediaInput">Banner \/ cover image<\/label>/);
  assert.match(adminSource, /heading\.htmlFor = input\.id/);
  assert.match(adminSource, /input\.id = .+purpose/);
  assert.doesNotMatch(adminSource, /control\.input\.click\(/);
});
