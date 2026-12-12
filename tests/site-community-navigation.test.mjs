import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

test("navigation keeps Appeals top-level and Punishments in Community", async () => {
  const source = await readFile(new URL("../public/assets/site-navigation.js", import.meta.url), "utf8");
  assert.match(source, /internalLink\(nav, "\/appeal\.html", "Appeals"\)/);
  assert.match(source, /internalLink\(nav, "\/punishments\.html", "Punishments"\)/);
  assert.match(source, /nav\.insertBefore\(appeal, dropdown\)/);
  assert.match(source, /menu\.insertBefore\(punishments, wiki \?\? null\)/);
  assert.match(source, /menu\.insertBefore\(market, wiki \?\? null\)/);
  assert.match(source, /menu\.insertBefore\(competition, wiki \?\? null\)/);
});

test("navigation applies one consistent active state to the current page and its section", async () => {
  const source = await readFile(new URL("../public/assets/site-navigation.js", import.meta.url), "utf8");
  assert.match(source, /function trimTrailingSlashes/);
  assert.doesNotMatch(source, /replace\(\/\\\/\+\$\//);
  assert.match(source, /activeLink\.classList\.add\("active"\)/);
  assert.match(source, /trigger\.classList\.toggle\("active", hasActiveCommunityLink\)/);
  assert.match(source, /menu\.querySelector\("a\.active"\)/);
});

test("every shared World & Community menu links to the Hall of Prestige", async () => {
  const publicRoot = fileURLToPath(new URL("../public", import.meta.url));
  const files = await readdir(publicRoot, { recursive: true, withFileTypes: true });
  let checked = 0;
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith(".html")) continue;
    const directory = relative(publicRoot, file.parentPath);
    if (directory.split(sep)[0] === "preview") continue;
    const source = await readFile(join(file.parentPath, file.name), "utf8");
    const menu = source.match(/<div role="group" aria-label="Community">([\s\S]*?)<\/div>/)?.[1];
    if (!menu) continue;
    const links = [...menu.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>Hall of Prestige<\/a>/g)];
    assert.equal(links.length, 1, `${directory}/${file.name}`);
    const page = new URL([directory.split(sep).join("/"),file.name].filter(Boolean).join("/"),"https://enthusia.info/");
    assert.equal(new URL(links[0][1], page).pathname, "/prestige.html");
    checked++;
  }
  assert.ok(checked > 30);
});

test("Rule 2.5 directs punishment appeals to the player page and keeps tickets for other decisions", async () => {
  const html = await readFile(new URL("../public/rules.html", import.meta.url), "utf8");
  const rule = html.split('id="rule-2-5"')[1]?.split("</li>")[0];
  assert.match(rule, /<a href="\/appeal\.html"[^>]*>Appeal a punishment<\/a>/);
  assert.match(rule, /For other staff decisions, open a ticket\./);
});
