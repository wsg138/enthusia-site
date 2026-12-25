import assert from "node:assert/strict";
import test from "node:test";

const session = "/api/reviewer/session";
const accessReads = [session, "/api/community/admin/session", "/api/gallery/session"];
const queueReads = ["/api/reviewer/appeals?status=OPEN", "/api/reviewer/appeals?status=INFORMATION_REQUESTED"];
const competition = "/api/competitions/admin/status";
const settle = () => new Promise(resolve => setImmediate(resolve));

test("dashboard waits for fresh access on Refresh and restored Back", async t => {
  const controls = new Map();
  function field(key) {
    if (!controls.has(key)) controls.set(key, {
      addEventListener(event, callback) { this[event] = callback; },
      classList: { toggle() {}, remove() {} }
    });
    return controls.get(key);
  }
  globalThis.document = { querySelector: field };
  globalThis.window = field("window");
  t.after(() => { delete globalThis.window; delete globalThis.document; });

  const row = { status: "OPEN", detailsState: "COMPLETE", comments: [] };
  const grant = { appeals: true, competitions: true };
  const replies = new Map([
    [session, grant], [accessReads[1], {}], [accessReads[2], {}],
    [queueReads[0], { appeals: [row] }], [queueReads[1], { appeals: [] }],
    [competition, { ok: true }]
  ]);
  const calls = [];
  t.mock.method(globalThis, "fetch", async path => {
    calls.push(path);
    const value = await replies.get(path);
    return value instanceof Response ? value : Response.json(value);
  });
  const reads = (...expected) => assert.deepEqual(calls.splice(0), [...accessReads, ...expected]);
  const refresh = field("#staff-dashboard-refresh");
  const dashboard = field("#staff-dashboard");
  const prompt = field("#staff-dashboard-access");
  const signIn = field("#staff-dashboard-sign-in");
  const counts = () => ["open", "replied", "waiting"].map(name => field("#staff-appeals-" + name).textContent);
  const restore = () => globalThis.window.pageshow({ persisted: true });
  const empty = ["—", "—", "—"];

  await import("../public/assets/reviewer-dashboard.js");
  await settle();
  globalThis.window.pageshow({ persisted: false });
  reads(...queueReads, competition);
  assert.deepEqual(counts(), ["1", "0", "0"]);

  await t.test("hide old counts immediately and ignore a grant arriving after sign-out", async () => {
    const previous = Promise.withResolvers();
    replies.set(session, previous.promise);
    const pending = refresh.click({ type: "click" });
    const checking = [dashboard.hidden, field("#staff-dashboard-auth").hidden, prompt.textContent, counts()];
    reads();
    replies.set(session, new Response(null, { status: 401 }));
    restore();
    await settle();
    previous.resolve(grant);
    await pending;
    const restored = [dashboard.hidden, signIn.hidden, counts(), calls.splice(0)];
    assert.deepEqual([checking, restored], [
      [true, false, "Checking staff access…", empty], [true, false, empty, accessReads]
    ]);
    assert.match(prompt.textContent, /Sign in with Discord/);
    assert.match(signIn.href, /returnTo=%2Freviewer%2F/);
  });

  for (const late of [false, true]) {
    await t.test(`superseded queue resolves ${late ? "after" : "before"} newer denial`, async () => {
      const queue = Promise.withResolvers();
      replies.set(session, grant);
      replies.set(queueReads[0], queue.promise);
      restore();
      await settle();
      reads(...queueReads, competition);
      const next = Promise.withResolvers();
      replies.set(session, next.promise);
      restore();
      if (!late) queue.resolve({ appeals: [row] });
      await settle();
      const pending = [dashboard.hidden, refresh.disabled, counts()];
      next.resolve(new Response(null, { status: 403 }));
      await settle();
      if (late) queue.resolve({ appeals: [row] });
      await settle();
      reads();
      assert.deepEqual([pending, counts()], [[true, true, empty], empty]);
      assert.equal(dashboard.hidden, true);
      assert.equal(signIn.hidden, true);
      assert.match(prompt.textContent, /does not have access/);
    });
  }

  for (const failure of [false, true]) {
    await t.test(`competitions-only access ignores stale ${failure ? "failure" : "success"}`, async () => {
      const queue = Promise.withResolvers();
      const previous = Promise.withResolvers();
      replies.set(session, grant);
      replies.set(queueReads[0], queue.promise);
      replies.set(competition, previous.promise);
      restore();
      await settle();
      reads(...queueReads, competition);
      replies.set(session, { competitions: true });
      replies.set(competition, { ok: false });
      restore();
      await settle();
      reads(competition);
      queue.resolve({ appeals: [row] });
      if (failure) previous.reject(new Error("offline"));
      else previous.resolve({ ok: true });
      await settle();
      assert.equal(dashboard.hidden, false);
      assert.equal(field("#staff-appeal-work").hidden, true);
      assert.equal(field("#staff-competition-work").hidden, false);
      assert.match(field("#staff-competition-state").textContent, /needs attention/);
      assert.deepEqual(counts(), empty);
      assert.equal(refresh.disabled, false);
    });
  }

  await t.test("temporary authorization failure is distinct from an expired staff sign-in", async () => {
    replies.set(accessReads[2], { authenticated: true, staff: { review: false } });
    replies.set(session, Response.json({ error: "staff_access_temporarily_unavailable" }, { status: 503 }));
    await refresh.click({ type: "click" });
    reads();
    assert.deepEqual(counts(), empty);
    assert.match(prompt.textContent, /could not be checked.*Refresh/i);
    assert.equal(signIn.hidden, true);
    replies.set(session, Response.json({ error: "staff_sign_in_required" }, { status: 401 }));
    await refresh.click({ type: "click" });
    reads();
    assert.deepEqual(counts(), empty);
    assert.match(prompt.textContent, /staff session expired.*Sign in again with Discord/i);
    assert.equal(signIn.hidden, false);
  });

  await t.test("publishing access does not hide expired or temporarily unavailable Appeals", async () => {
    replies.set(accessReads[1], { editor: true });
    for (const [status, message] of [
      [401, "staff_sign_in_required"], [503, "staff_access_temporarily_unavailable"]
    ]) {
      replies.set(session, Response.json({ error: message }, { status }));
      await refresh.click({ type: "click" });
      reads();
      assert.equal(dashboard.hidden, false);
      assert.equal(field("#staff-news-work").hidden, false);
      assert.equal(field("#staff-appeal-work").hidden, true);
      assert.equal(field("#staff-dashboard-auth").hidden, false);
      assert.equal(signIn.hidden, status !== 401);
      assert.match(prompt.textContent, status === 401 ? /Sign in again/ : /Use Refresh/);
      assert.deepEqual(counts(), empty);
    }
    replies.set(accessReads[1], {});
  });

  replies.set(session, grant);
  replies.set(queueReads[0], { appeals: [row, row] });
  replies.set(competition, { ok: true });
  await refresh.click({ type: "click" });
  reads(...queueReads, competition);
  assert.deepEqual(counts(), ["2", "0", "0"]);
  assert.equal(field("#staff-appeal-work").hidden, false);
  assert.equal(signIn.hidden, true);
});
