import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../public/assets/appeals.js", import.meta.url), "utf8");
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const player = "11111111-1111-4111-8111-111111111111";
const other = "11111111-1111-4111-8111-111111111112";
const first = { id: "22222222-2222-4222-8222-222222222221", minecraftUuid: player };
const target = { id: "22222222-2222-4222-8222-222222222222", minecraftUuid: player };
const page = (items, nextCursor = null) => ({ ok: true, json: async () => ({ punishments: items, nextCursor }) });

function form(pages, { account = player, id = target.id, linked = true, expired = false } = {}) {
  const calls = [];
  const state = { session: { linkedPunishmentAppeals: linked } };
  const ui = {
    state, URLSearchParams, location: { search: new URLSearchParams({ minecraftUuid: account, punishmentId: id }).toString() },
    accountSelect: { value: player }, punishmentSelect: { value: "", replaceChildren(...options) { this.options = options; this.value = ""; } },
    includeExpired: { checked: expired }, punishmentStatus: {}, olderPunishments: {},
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
    showPunishment: item => { state.selected = item; },
    eligibilityMessage: () => "Unavailable",
    fetch: async (url, options) => {
      calls.push({ url, credentials: options.credentials });
      return pages.shift();
    }
  };
  // Run the browser's actual loader with a controlled fetch queue, without network or DOM packages.
  vm.runInNewContext(section("let punishmentRequest =", "const punishmentRoot =")
    + section("const canonicalUuid =", "const statusCopy =")
    + section("function formatDate(", "function clearCooldownNotice(")
    + section("async function loadPunishments(", "function humanBytes("), ui);
  return { ...ui, calls, start: () => ui.loadPunishments(false, 3) };
}

for (const expired of [false, true]) {
  test(`selects an owned page-two case, keeping ${expired ? "expired" : "active"} scope`, async () => {
    const ui = form([page([first], "page2"), page([first, target])], { expired });
    await ui.start();
    const path = "/api/appeals/eligible?minecraftUuid=" + player + (expired ? "&includeExpired=1" : "");
    assert.deepEqual(ui.calls, [path, path + "&cursor=page2"].map(url => ({ url, credentials: "same-origin" })));
    assert.equal(ui.punishmentSelect.value, target.id);
    assert.equal(ui.state.selected, target);
    assert.equal(ui.state.punishments.length, 2);
  });
}

test("caps automatic lookup at three pages, then resumes manually without overriding a user's choice", async () => {
  for (const manual of [false, true]) {
    const ui = form([page([first], "a"), page([], "b"), page([], "c"), page([target])]);
    await ui.start();
    assert.equal(ui.calls.length, 3);
    assert.equal(ui.state.selected, null);
    assert.equal(ui.olderPunishments.hidden, false);
    if (manual) ui.punishmentSelect.value = first.id;
    await ui.loadPunishments(true);
    assert.equal(ui.calls.length, 4);
    assert.equal(ui.state.selected, manual ? first : target);
  }
});

test("empty, failed, foreign and cyclic pages cannot select a punishment", async () => {
  for (const next of [page([]), { ok: false, status: 503, json: async () => ({}) },
    page([{ ...target, minecraftUuid: other }]), page([], "same")]) {
    const ui = form([page([first], "same"), next]);
    await ui.start();
    assert.equal(ui.calls.length, 2);
    assert.equal(ui.state.selected, null);
    assert.equal(ui.olderPunishments.hidden, true);
  }
});

test("no speculative paging for malformed, wrong-account, legacy or already matched links", async () => {
  for (const options of [{ id: "bad" }, { account: other }, { linked: false }, { id: first.id }]) {
    const ui = form([page([first], "next")], options);
    await ui.start();
    assert.equal(ui.calls.length, 1);
    assert.equal(ui.state.selected, options.id === first.id ? first : null);
  }
});

test("a late result cannot override an account switch", async () => {
  let finish;
  const late = new Promise(resolve => { finish = resolve; });
  const ui = form([page([first], "next"), late, page([])]);
  const initial = ui.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.calls.length, 2);
  ui.accountSelect.value = other;
  await ui.loadPunishments();
  finish(page([target]));
  await initial;
  assert.equal(ui.state.selected, null);
  assert.equal(ui.state.punishments.length, 0);
});

test("picker leads with the punishment and public reason, keeping exact values across pages", async () => {
  const row = { ...first, type: "NETWORK_BAN", reason: "Griefing", caseId: "0000000000000001",
    active: true, createdAt: "2026-12-10T12:00:00Z", internalExplanation: "Not player-visible" };
  const older = { ...row, ...target, caseId: "0000000000000002", reason: "Chat spam", active: false };
  const ui = form([page([row], "page2"), page([row, older])], { expired: true });
  await ui.start();
  const date = new Date(row.createdAt).toLocaleDateString([], { dateStyle: "medium" });
  assert.deepEqual(ui.punishmentSelect.options.map(option => [option.text, option.value]), [
    ["Choose a punishment", ""],
    ["Network ban: Griefing · " + date, row.id],
    ["Network ban: Chat spam · Expired · " + date, older.id]
  ]);
  assert.equal(ui.punishmentSelect.value, older.id);
  assert.equal(ui.state.selected, older);
  assert.equal(ui.calls.length, 2);
});

test("picker keeps legacy reasons single-line, bounded and explicit when unavailable", async () => {
  for (const [type, reason, expected] of [
    ["WARNING", " Chat\n  spam\t\u0000\u202E<example>  ", "Warning: Chat spam <example>"],
    ["WARN", "Imported legacy punishment", "Warning: No public reason provided"],
    ["IP_BAN", null, "IP ban: No public reason provided"],
    ["MUTE", "\t \u0007 ", "Mute: No public reason provided"],
    ["PUBLIC_MUTE", "x".repeat(46) + "😀", "Public mute: " + "x".repeat(46) + "😀"],
    ["NETWORK_IDENTITY_BAN", "x".repeat(46) + "😀" + "y".repeat(450), "Network identity ban: " + "x".repeat(46) + "😀…"]
  ]) {
    const row = { ...target, type, reason, createdAt: null, caseId: "0000000000000003", staffName: "Private" };
    const ui = form([page([row])], { linked: false });
    await ui.start();
    assert.equal(ui.punishmentSelect.options[1].text, expected);
    assert.equal(ui.punishmentSelect.value, row.id);
    assert.equal(ui.state.selected.reason, reason);
    assert.equal(ui.calls.length, 1);
  }
});
