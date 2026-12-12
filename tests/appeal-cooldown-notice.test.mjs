import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../public/assets/appeals.js", import.meta.url), "utf8")
  .replace(/^import .*;$/m, "").replace(/\nloadSession\(\);\s*$/, "");
const player = "11111111-1111-4111-8111-111111111111";
const older = { id: "22222222-2222-4222-8222-000000000101", minecraftUuid: player, caseId: "0000000000000101" };
const first = { ...older, caseId: "0000000000000001", id: "22222222-2222-4222-8222-000000000001" };
const next = "2026-12-26T00:00:00Z";
const send = { preventDefault() {} };

function node() {
  const events = new Map();
  return {
    value: "", checked: false, children: [], append(...items) { this.children.push(...items); }, setAttribute() {},
    replaceChildren() { this.children = []; this.value = ""; },
    after(child) { this.next = child; },
    scrollIntoView() { this.scrolled = true; },
    addEventListener(name, fn) { events.set(name, [...(events.get(name) ?? []), fn]); },
    change() { for (const fn of events.get("change") ?? []) fn(); }
  };
}

function form({ separate = false, linked = true, status = 409, code = "APPEAL_COOLDOWN", nextAppealAt = next } = {}) {
  const calls = [];
  const search = "?" + new URLSearchParams({ minecraftUuid: player, punishmentId: older.id }) + (separate ? "&separate=1" : "");
  const ui = vm.runInNewContext(source + "\n({ state, accountSelect, punishmentSelect, punishmentStatus, result, questionsRoot, submitAppeal, showPunishment, punishmentRoot, submitButton, includeExpired, isolatedDraftTab, window, sessionStorage })", {
    document: { querySelector: node, querySelectorAll: () => [], createElement: node },
    location: { search }, URL, URLSearchParams, Option: class {}, sessionStorage: { getItem: () => null },
    window: { location: { hash: "#new", href: "https://appeals.invalid/appeal.html" + search }, opener: null,
      history: { replaceState() {} }, addEventListener() {} },
    fetch: async (url, options) => {
      calls.push({ url, body: options.body });
      if (options.method === "POST") return { ok: false, status, json: async () => ({ error: { code, nextAppealAt } }) };
      return { ok: true, json: async () => ({ punishments: [first], nextCursor: "page2" }) };
    }
  });
  ui.accountSelect.value = player;
  Object.assign(ui.state, { session: { linkedPunishmentAppeals: linked }, selected: older,
    draftId: "fixture-draft", attachments: [{ id: "fixture-file" }] });
  return { ...ui, calls, notice: ui.punishmentStatus.next };
}

test("an older case's linked cooldown survives a page-one refresh, then clears when the owner picks another case", async () => {
  const ui = form();
  await ui.submitAppeal(send);
  assert.deepEqual(ui.calls.map(call => call.url), ["/api/appeals", "/api/appeals/eligible?minecraftUuid=" + player]);
  assert.deepEqual(JSON.parse(ui.calls[0].body), {
    draftId: "fixture-draft", minecraftUuid: player, punishmentId: older.id, attachmentIds: ["fixture-file"]
  });
  assert.equal(ui.state.draftId, "fixture-draft");
  assert.equal(ui.state.attachments[0].id, "fixture-file");
  assert.equal(ui.questionsRoot.hidden, true);
  assert.match(ui.punishmentStatus.textContent, /Load older/);
  assert.equal(ui.notice.hidden, false);
  assert.equal(ui.notice.scrolled, true);
  assert.match(ui.notice.textContent, /Case 0000000000000101/);
  assert.ok(ui.notice.textContent.includes(new Date(next).toLocaleString([], { dateStyle: "medium", timeStyle: "long" })));
  ui.punishmentSelect.value = first.id;
  ui.punishmentSelect.change();
  assert.equal(ui.state.selected, first);
  assert.equal(ui.punishmentStatus.textContent, "");
  assert.equal(ui.notice.hidden, true);
  assert.equal(ui.notice.textContent, "");
  assert.equal(ui.result.textContent, "");
  assert.equal(ui.calls.length, 2);
});

test("a late cooldown reply cannot put a previous case's notice on the new selection", async () => {
  const ui = form();
  const pending = ui.submitAppeal(send);
  ui.showPunishment(first);
  await pending;
  assert.equal(ui.notice.hidden, true);
  assert.equal(ui.result.textContent, "");
  assert.equal(ui.notice.scrolled, undefined);
});

test("only a structured linked cooldown with a valid Staff timestamp gets a dated notice", async () => {
  for (const options of [{ linked: false }, { code: "OTHER" }, { status: 503 }, { nextAppealAt: "unknown" }, { nextAppealAt: null }, { nextAppealAt: "2026-02-30T12:00:00Z" }]) {
    const ui = form(options);
    await ui.submitAppeal(send);
    assert.equal(ui.notice.hidden, true);
    assert.equal(ui.notice.scrolled, undefined);
  }
});

const draft = "44444444-4444-4444-8444-444444444444";
const file = "55555555-5555-4555-8555-555555555555";
const ownedB = { ...first, active: true, appealable: true };
function setup(options) {
  const ui = form(options);
  const current = { ...older, active: true, appealable: true };
  Object.assign(ui.state.session, { discord: { id: "111111111111111111" }, linkedMinecraftAccounts: [{ uuid: player }] });
  Object.assign(ui.state, { selected: current, punishments: [current], draftId: draft, attachments: [{ id: file }] });
  return ui;
}

function select(ui, row, rows = [row]) {
  ui.state.punishments = rows;
  ui.showPunishment(row);
  return ui.punishmentRoot.children.find(child => child.target === "_blank");
}

test("a different eligible owned punishment offers a separate tab, never reuses or resets this draft", async () => {
  const ui = setup();
  await ui.submitAppeal(send);
  const link = select(ui, ownedB);
  assert.equal(link.rel, "noopener noreferrer");
  const url = new URL(link.href, "https://appeals.invalid");
  assert.equal(url.pathname, "/appeal.html");
  assert.deepEqual(Object.fromEntries(url.searchParams), { minecraftUuid: player, punishmentId: first.id, separate: "1" });
  assert.equal(url.hash, "#new");
  assert.ok(ui.questionsRoot.hidden && ui.submitButton.disabled);
  await ui.submitAppeal(send);
  assert.equal(ui.calls.filter(call => call.body).length, 1);
  assert.equal(ui.state.draftId, draft);
  assert.equal(ui.state.attachments[0].id, file);
  ui.includeExpired.checked = true;
  const expired = select(ui, { ...ownedB, active: false });
  assert.match(expired.href, /includeExpired=1/);
});

test("no separate offer for the same punishment, ineligible, absent, duplicate or unowned rows", async () => {
  const ui = setup();
  await ui.submitAppeal(send);
  for (const row of [{ ...ownedB, id: older.id }, { ...ownedB, appealable: false },
    { ...ownedB, appealable: undefined }, { ...ownedB, active: false }, { ...ownedB, id: "bad" },
    { ...ownedB, minecraftUuid: "11111111-1111-4111-8111-111111111112" }]) {
    assert.equal(select(ui, row), undefined);
  }
  assert.equal(select(ui, ownedB, []), undefined);
  assert.equal(select(ui, ownedB, [ownedB, { ...ownedB }]), undefined);
  ui.state.session.linkedMinecraftAccounts = [];
  assert.equal(select(ui, ownedB), undefined);
});

test("a late reply, disabled feature, conflict, bad cooldown or 503 cannot offer a new draft", async () => {
  for (const options of [{ linked: false }, { code: "appeal_draft_conflict" }, { status: 503 },
    { nextAppealAt: "2026-02-30T12:00:00Z" }, { late: true }]) {
    const ui = setup(options);
    const pending = ui.submitAppeal(send);
    if (options.late) ui.showPunishment(ownedB);
    await pending;
    assert.equal(select(ui, ownedB), undefined);
    assert.equal(ui.state.draftId, draft);
    assert.equal(ui.state.attachments[0].id, file);
  }
});

test("a requested blank tab fails closed with an opener, existing key, inaccessible storage or changed ownership", () => {
  for (const reason of ["fresh", "opener", "key", "storage", "owner"]) {
    const ui = setup({ separate: true });
    if (reason === "opener") ui.window.opener = {};
    if (reason === "key") ui.sessionStorage.getItem = () => draft;
    if (reason === "storage") ui.sessionStorage.getItem = () => { throw new Error("unavailable"); };
    if (reason === "owner") ui.state.session.linkedMinecraftAccounts = [];
    assert.equal(ui.isolatedDraftTab(), reason === "fresh");
    assert.equal(ui.state.draftId, draft);
  }
});
