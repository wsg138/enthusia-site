import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../public/assets/market/market.js", import.meta.url), "utf8");
await import(new URL("../public/assets/market/market-owner-url.js", import.meta.url));
const start = source.indexOf("  const bannerDesigns");
const end = source.indexOf("  const ownerType", start);
assert.ok(start >= 0 && end > start, "Market owner visual helpers were not found");

const state = { imageResult: "load", requested: [] };
class TestImage {
  constructor() { this.dataset = {}; }
  set src(value) {
    this._src = value;
    state.requested.push(value);
    queueMicrotask(() => state.imageResult === "load" ? this.onload?.() : this.onerror?.());
  }
  get src() { return this._src; }
}
const context = vm.createContext({
  assetBase: "assets/market/",
  ownerHeadUrl: globalThis.EnthusiaMarketOwnerUrl.ownerHeadUrl,
  playerSkinUrl: globalThis.EnthusiaMarketOwnerUrl.playerSkinUrl,
  document: {createElement(tag) {
    return {tag, dataset: {}, children: [], append(...children) { this.children.push(...children); },
      setAttribute(name, value) { this[name] = value; }};
  }},
  window: {}, Image: TestImage, Promise, JSON, queueMicrotask,
});
vm.runInContext(`${source.slice(source.indexOf("  function part("), source.indexOf("  function numberedLabel"))}
${source.slice(start, end)}; globalThis.ownerVisual = ownerVisual; globalThis.hydrateOwnerVisuals = hydrateOwnerVisuals; globalThis.hydrateGuildBanner = hydrateGuildBanner;`, context, {filename: "market.js"});

const player = (avatarUrl, source = "JAVA") => ({type: "PLAYER", name: "Test Player", avatarUrl, avatar: {kind: "MINECRAFT_HEAD", source, includesOuterLayer: true}});
const capturedUrl = "https://market-api.enthusia.info/v1/player-heads/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.png";
const minotarUrl = "https://minotar.net/helm/TestPlayer/96.png";
const guild = {type: "GUILD", id: "guild-11", name: "PenguFamily", avatarUrl: minotarUrl, avatar: {kind: "MINECRAFT_HEAD"}};
const makeNode = url => ({
  dataset: {ownerHeadUrl: url, ownerHeadName: "Test Player", skinSource: "JAVA", outerLayer: "true"},
  classList: {remove() {}, add() {}},
  replaceChildren(value) { this.replacement = value; },
  setAttribute(name, value) { this.attributes ??= {}; this.attributes[name] = value; },
  removeAttribute(name) { delete this.dataset[name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())]; },
});
const rootFor = node => ({querySelectorAll(selector) { return selector.startsWith("[data-owner-head-url]") ? [node] : []; }});

let passed = 0;
async function test(name, callback) { await callback(); passed += 1; console.log(`PASS: ${name}`); }

await test("null avatarUrl loads a player head through the shared skin route", () => {
  state.requested = [];
  const markup = context.ownerVisual(player(null));
  assert.match(markup.className, /player-head fallback/);
  assert.match(markup.children[0].src, /player-head-base\.svg/);
  assert.match(markup.children[1].src, /player-head-overlay\.svg/);
  assert.match(markup.dataset.ownerHeadUrl, /\/api\/player-skin\?player=Test\+Player/);
});

await test("captured Bedrock URL renders generic content before loading", () => {
  const markup = context.ownerVisual(player(capturedUrl, "BEDROCK_CAPTURED"));
  assert.match(markup.className, /player-head fallback/);
  assert.equal(markup.dataset.ownerHeadUrl, capturedUrl);
});

await test("successful captured-head loading replaces the generic content", async () => {
  state.imageResult = "load"; state.requested = [];
  const node = makeNode(capturedUrl); context.hydrateOwnerVisuals(rootFor(node));
  await Promise.resolve();
  assert.equal(state.requested[0], capturedUrl); assert.equal(node.replacement?.src, capturedUrl);
});

await test("a captured-head failure falls back to the shared player skin route", async () => {
  state.imageResult = "error";
  state.requested = [];
  const node = makeNode(capturedUrl);
  node.dataset.ownerHeadFallback = "/api/player-skin?player=Test+Player&size=82";
  const fallback = node.dataset.ownerHeadFallback;
  context.hydrateOwnerVisuals(rootFor(node));
  await Promise.resolve();
  state.imageResult = "load";
  await Promise.resolve();
  assert.deepEqual(state.requested, [capturedUrl, fallback]);
  assert.equal(node.replacement?.src, fallback);
});

await test("invalid URLs are ignored in favor of the shared player skin route", () => {
  state.requested = [];
  const markup = context.ownerVisual(player("player-head-java.svg"));
  assert.match(markup.className, /player-head fallback/); assert.match(markup.dataset.ownerHeadUrl, /\/api\/player-skin\?player=Test\+Player/);
  assert.equal(context.ownerHeadUrl(player("https://example.test/head.png")), null);
});

await test("guild stalls always use banner markup and preserve embedded designs", () => {
  const missing = context.ownerVisual(guild);
  assert.match(missing.children[0]["aria-label"], /banner unavailable/);
  assert.equal(missing.children[0].dataset.guildOwnerId, guild.id);
  assert.equal(missing.dataset.ownerHeadUrl, undefined);
  assert.equal(context.ownerHeadUrl(guild), null);

  const banner = {baseColor: "BLUE", patterns: [{type: "CROSS", color: "WHITE"}]};
  const embedded = context.ownerVisual({...guild, avatar: {kind: "GUILD_BANNER", banner}}, true);
  assert.match(embedded.className, /guild-banner large/);
  assert.match(embedded.children[0]["aria-label"], /Guild banner for PenguFamily/);
  context.canvas = embedded.children[0];
  assert.equal(vm.runInContext("bannerDesigns.get(canvas)", context), banner);
  assert.equal(embedded.children[0].dataset.guildOwnerId, undefined);
});

await test("missing stall banners use the exact guild ID to look up directory designs", async () => {
  const banner = {baseColor: "RED", patterns: []};
  const lookalike = {baseColor: "BLUE", patterns: []};
  const requests = [];
  context.AbortSignal = AbortSignal;
  context.loadGuildBannerBackup = async () => {
    requests.push("backup designs");
    return {default: {designs: {"savedid": {baseColor: "BLACK", patterns: []}}}};
  };
  context.fetch = async (url) => {
    requests.push(url);
    return {ok: true, json: async () => ({items: [
      {id: "someone-else", name: "PenguFamily", banner: lookalike},
      {id: "GUILD-11", name: "Renamed Guild", banner}
    ]})};
  };
  const drawn = [];
  context.window.EnthusiaGuildBannerRenderer = {draw: async (_canvas, design) => drawn.push(design.baseColor)};
  const canvas = {
    dataset: {guildBanner: "null", guildOwnerId: guild.id, guildOwnerName: guild.name},
    isConnected: true,
    setAttribute(name, value) { this[name] = value; },
  };
  await context.hydrateGuildBanner(canvas);
  assert.deepEqual(drawn, ["GRAY", "RED"]);
  assert.equal(canvas["aria-label"], "Guild banner for PenguFamily");

  await context.hydrateGuildBanner({...canvas, dataset: {...canvas.dataset, guildOwnerId: "unknown-id"}});
  assert.deepEqual(drawn, ["GRAY", "RED", "GRAY"]);
  await context.hydrateGuildBanner({...canvas, dataset: {...canvas.dataset, guildOwnerId: "Saved-ID"}});
  assert.deepEqual(drawn, ["GRAY", "RED", "GRAY", "GRAY", "BLACK"]);
  assert.deepEqual(requests, ["/api/community/guilds", "backup designs"]);
});

console.log(`Market owner visual tests passed: ${passed}`);
