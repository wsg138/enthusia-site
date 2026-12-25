import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { staffCapabilities } from "../functions/api/reviewer/session.js";

test("staff dashboard capabilities keep appeal review and competition management separate", () => {
  const env = {
    APPEAL_REVIEWER_ROLES: "founder,admin,moderator",
    COMPETITIONS_ENABLED: "true",
    COMPETITIONS_MANAGER_ROLES: "founder,admin"
  };
  assert.deepEqual(staffCapabilities({ roles: ["moderator"] }, env), {
    appeals: true,
    competitions: false
  });
  assert.deepEqual(staffCapabilities({ roles: ["founder"] }, env), {
    appeals: true,
    competitions: true
  });
  assert.deepEqual(staffCapabilities({ roles: ["helper"] }, env), {
    appeals: false,
    competitions: false
  });
  assert.equal(staffCapabilities({ roles: ["admin"] }, { ...env, COMPETITIONS_ENABLED: "false" }).competitions, false);
});

test("staff dashboard is private, capability-aware, and links to maintained workspaces", async () => {
  const [html, script] = await Promise.all([
    readFile(new URL("../public/reviewer/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/assets/reviewer-dashboard.js", import.meta.url), "utf8")
  ]);
  assert.match(html, /name="robots" content="noindex,nofollow,noarchive"/);
  assert.match(html, /href="appeals\.html"/);
  assert.match(html, /href="\.\.\/competitions\/admin\/index\.html"/);
  const capabilities = await readFile(new URL("../public/assets/staff-capabilities.js", import.meta.url), "utf8");
  assert.match(capabilities, /api\/reviewer\/session/);
  assert.match(capabilities, /api\/community\/admin\/session/);
  assert.match(capabilities, /api\/gallery\/session/);
  assert.match(script, /status=OPEN/);
  assert.match(script, /status=INFORMATION_REQUESTED/);
  assert.match(script, /Promise\.allSettled\(jobs\)/);
  assert.doesNotMatch(script, /innerHTML/);
});

test("the dashboard never treats missing conversations as players who have not replied", async t => {
  const controls = new Map();
  function field(key) {
    if (!controls.has(key)) controls.set(key, { addEventListener(event, fn) { this[event] = fn; } });
    return controls.get(key);
  }
  globalThis.document = { querySelector: field };
  globalThis.window = { addEventListener() {} };
  t.after(() => { delete globalThis.document; delete globalThis.window; });

  const open = { status: "OPEN", detailsState: "COMPLETE", comments: [] };
  const replied = { ...open, status: "INFORMATION_REQUESTED", comments: [{ authorType: "PLAYER" }] };
  const waiting = { ...replied, comments: [...replied.comments, { authorType: "STAFF" }] };
  const legacy = { ...replied, detailsState: "LEGACY", comments: [] };
  const unavailable = { ...replied, detailsState: "UNAVAILABLE", comments: [] };
  const initial = { appeals: [open, open] };
  const inbox = { appeals: [replied, waiting, legacy] };
  let responses = [initial, inbox];
  const calls = [];
  const routes = ["/api/reviewer/appeals?status=OPEN", "/api/reviewer/appeals?status=INFORMATION_REQUESTED"];
  t.mock.method(globalThis, "fetch", async path => {
    if (path === "/api/reviewer/session") return Response.json({ appeals: true });
    if (["/api/community/admin/session", "/api/gallery/session"].includes(path)) return Response.json({});
    calls.push(path);
    const value = responses[routes.indexOf(path)];
    if (value instanceof Error) throw value;
    return value instanceof Response ? value : Response.json(value);
  });
  function check(counts, message) {
    assert.deepEqual(calls.splice(0), routes);
    assert.deepEqual(["open", "replied", "waiting"].map(key => field("#staff-appeals-" + key).textContent), counts);
    const notice = field("#staff-appeal-status").textContent;
    assert.match(notice, message);
    if (counts.includes("—")) assert.doesNotMatch(notice, /up to date/i);
    assert.equal(field("#staff-dashboard-refresh").disabled, false);
  }
  async function refresh(first, second) {
    responses = [first, second];
    await field("#staff-dashboard-refresh").click({ type: "click" });
  }
  await import("../public/assets/reviewer-dashboard.js");
  await new Promise(resolve => setImmediate(resolve));
  check(["2", "1", "2"], /up to date/i);

  await t.test("partial pages hide the split and retain the first-page limit and valid open count", async () => {
    await refresh(initial, { appeals: [replied, unavailable], nextCursor: "next" });
    check(["2", "—", "—"], /Refresh.*first 50/i);
    await refresh({ appeals: [{ ...open, detailsState: "UNAVAILABLE" }] }, inbox);
    check(["1", "1", "2"], /Refresh/i);
    assert.doesNotMatch(field("#staff-appeal-status").textContent, /up to date/i);
  });
  await t.test("missing, malformed and failed reads are not zero counts", async () => {
    for (const bad of [{}, { appeals: [null] }, { appeals: [open] }, { appeals: [{ ...replied, comments: null }] },
      { appeals: [{ ...replied, comments: [{}] }] }, new Response(null, { status: 503 }), new Error("offline")]) {
      await refresh(initial, bad);
      check(["2", "—", "—"], /Refresh/i);
    }
    await refresh({}, inbox);
    check(["—", "1", "2"], /Refresh/i);
  });
  await t.test("denials clear both queues; a verified empty page and later recovery restore real counts", async () => {
    await refresh(initial, new Response(null, { status: 403 }));
    check(["—", "—", "—"], /Refresh/i);
    await refresh(new Response(null, { status: 401 }), inbox);
    check(["—", "—", "—"], /Refresh/i);
    await refresh({ appeals: [] }, { appeals: [] });
    check(["0", "0", "0"], /up to date/i);
    await refresh(initial, inbox);
    check(["2", "1", "2"], /up to date/i);
  });
});
