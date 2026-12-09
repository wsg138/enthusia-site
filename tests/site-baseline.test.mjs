import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("retired Northstar route has no live configuration references", async () => {
  const files = [
    "public/robots.txt",
    "public/_headers",
    "scripts/build.mjs"
  ];

  for (const file of files) {
    const content = await read(file);
    assert.equal(
      content.includes("northstar-a7k3m9"),
      false,
      `${file} must not retain the retired Northstar route`
    );
  }
});

test("local Cloudflare and API secret files are ignored", async () => {
  const gitignore = await read(".gitignore");
  const ignored = new Set(
    gitignore
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  );

  for (const pattern of [
    ".dev.vars",
    ".dev.vars.*",
    ".env",
    ".env.*",
    "cloudflare/competition-jobs/wrangler.dev.jsonc",
    "cloudflare/competition-preview/wrangler.dev.jsonc"
  ]) {
    assert.ok(ignored.has(pattern), `.gitignore must contain ${pattern}`);
  }
});

test("home carousel matches the maintained staff roster", async () => {
  const [configSource, staffPage] = await Promise.all([
    read("public/assets/site-config.js"),
    read("public/staff.html")
  ]);
  const context = { window: {} };
  vm.runInNewContext(configSource, context);

  const pageRoster = Array.from(
    staffPage.matchAll(
      /<article[^>]*data-value="([^"]+)"[\s\S]*?<p>Minecraft <span>([^<]+)<\/span>/g
    ),
    ([, role, username]) => ({ username, role })
  );
  const carouselRoster = Array.from(
    context.window.ENTHUSIA.home.staff,
    ({ username, role }) => ({ username, role })
  );

  assert.deepEqual(carouselRoster, pageRoster);
});
test("Vote page links the configured listings and keeps progress markers in sync", async () => {
  const page = await read("public/vote.html");
  const rows = [...page.matchAll(/<article[^>]+ data-vote[\s\S]*?<\/article>/g)].map(match => match[0]);
  const urls = rows.map(row => /href="([^"]+)"/.exec(row)?.[1]);
  assert.equal(urls.length, new Set(urls).size);
  assert.equal(urls.length, 11);
  assert.equal((page.match(/ data-vote-seg>/g) ?? []).length, rows.length);
  assert.match(page, /data-vote-count>0 \/ 11</);
  assert.ok(urls.includes("https://minecraft-serverlist.com/server/5770/vote"));
  assert.ok(urls.includes("https://craftvote.com/server/enthusia-smp/vote"));
  assert.ok(urls.includes("https://minelist.net/vote/5462"));
  assert.match(page, /MineList\.net votes don’t count toward the all-sites bonus/);
});
