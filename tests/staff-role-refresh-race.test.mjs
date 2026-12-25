import assert from "node:assert/strict";
import test from "node:test";
import { onRequestGet as reviewerSession } from "../functions/api/reviewer/session.js";
import { onRequestGet as reviewerQueue } from "../functions/api/reviewer/appeals.js";
import { onRequestGet as gallerySession } from "../functions/api/gallery/session.js";
import { createIdentitySession } from "../functions/lib/competitions/identity.js";
import { d1, migratedDatabase } from "./support/d1-sqlite.mjs";

const user = "100000000000000001";
const guild = "100000000000000002";
const role = "100000000000000003";
const other = "100000000000000004";

async function context(t, ageMinutes = 61) {
  const database = await migratedDatabase();
  t.after(() => database.close());
  const db = d1(database);
  const old = new Date(Date.now() - ageMinutes * 60 * 1000);
  const identity = await createIdentitySession(db, {
    id: user, username: "FictionalStaff", guildMember: true, roleIds: [role, other]
  }, old);
  database.prepare(`INSERT INTO competition_minecraft_links
    (minecraft_uuid, discord_user_id, minecraft_name, linked_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .run("10000000-0000-4000-8000-000000000001", user, "FictionalStaff", old.toISOString(), old.toISOString());
  const env = {
    COMPETITIONS_DB: db,
    DISCORD_GUILD_ID: guild,
    DISCORD_FOUNDER_ROLE_IDS: role,
    ENTHUSIA_SITE_DISCORD_BOT_TOKEN: "t".repeat(60),
    APPEAL_REVIEWER_ROLES: "founder"
  };
  return {
    database,
    make: path => ({
      request: new Request("https://test.invalid" + path, {
        headers: { cookie: `__Host-enthusia_competition_session=${identity.token}` }
      }),
      env
    })
  };
}

async function startRequests(t, base) {
  const responses = [];
  let ready;
  const bothReady = new Promise(resolve => { ready = resolve; });
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => {
    responses.push(resolve);
    if (responses.length === 2) ready();
  }));
  const requests = {
    reviewer: reviewerSession(base.make("/api/reviewer/session")),
    gallery: gallerySession(base.make("/api/gallery/session"))
  };
  await bothReady;
  return { ...requests, responses };
}

function member(roles) {
  return Response.json({ user: { id: user }, roles });
}

test("both dashboard requests retain verified staff access across the hourly refresh", { timeout: 3000 }, async t => {
  const base = await context(t);
  const race = await startRequests(t, base);
  // Both requests have read the old snapshot. Both Discord responses verify the same roles.
  race.responses[0](member([other, role]));
  race.responses[1](member([role, other]));
  const [reviewer, gallery] = await Promise.all([race.reviewer, race.gallery]);
  assert.equal(reviewer.status, 200);
  assert.equal((await reviewer.json()).appeals, true);
  assert.equal((await gallery.json()).staff.review, true);
  const persisted = base.database.prepare("SELECT guild_role_ids_json AS roles FROM competition_discord_accounts").get();
  assert.deepEqual(new Set(JSON.parse(persisted.roles).roleIds), new Set([role, other]));
  assert.equal((await reviewerSession(base.make("/api/reviewer/session"))).status, 200);
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});

test("simultaneous conflicting role results cannot restore removed staff access", { timeout: 3000 }, async t => {
  const base = await context(t);
  const race = await startRequests(t, base);
  race.responses[0](member([]));
  // Wait for the first database write to commit before returning the competing result.
  for (let i = 0; i < 50; i += 1) {
    const row = base.database.prepare("SELECT guild_role_ids_json AS roles FROM competition_discord_accounts").get();
    if (JSON.parse(row.roles).roleIds.length === 0) break;
    await new Promise(resolve => setImmediate(resolve));
  }
  race.responses[1](member([role, other]));
  const [reviewer, gallery] = await Promise.all([race.reviewer, race.gallery]);
  assert.notEqual((await reviewer.json()).appeals, true);
  assert.equal((await gallery.json()).staff.review, false);
  assert.deepEqual(JSON.parse(base.database.prepare("SELECT guild_role_ids_json AS roles FROM competition_discord_accounts").get().roles).roleIds, []);
});

test("temporary role check failure is retryable without dropping the sign-in or granting stale permissions", async t => {
  const base = await context(t);
  const statuses = [429, 200];
  t.mock.method(globalThis, "fetch", async () => {
    const status = statuses.shift();
    return status === 200 ? member([role, other]) : new Response(null, { status });
  });
  const check = () => reviewerSession(base.make("/api/reviewer/session"));
  const denied = await check();
  assert.equal(denied.status, 503);
  assert.deepEqual(await denied.json(), { error: "staff_access_temporarily_unavailable" });
  assert.equal(denied.headers.get("cache-control"), "no-store");
  assert.equal(denied.headers.has("set-cookie"), false);
  assert.equal((await (await check()).json()).appeals, true);
});

test("an actually expired staff sign-in remains denied and asks only for a fresh sign-in", async t => {
  const base = await context(t, 481);
  t.mock.method(globalThis, "fetch", () => assert.fail("Expired staff sign-in should not refresh roles"));
  const denied = await reviewerSession(base.make("/api/reviewer/session"));
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { error: "staff_sign_in_required" });
  assert.equal(denied.headers.has("set-cookie"), false);
});

test("reviewer session and queue distinguish store outages, expiry and actual denial", async t => {
  const recent = await context(t, 5);
  const expired = await context(t, 481);
  const queues = [
    [reviewerSession, "/api/reviewer/session"],
    [reviewerQueue, "/api/reviewer/appeals"]
  ];
  for (const [handler, path] of queues) {
    const unavailable = recent.make(path);
    unavailable.env = { ...unavailable.env, COMPETITIONS_DB: {
      prepare() { throw new Error("private storage error"); }
    } };
    const outage = await handler(unavailable);
    assert.equal(outage.status, 503);
    assert.deepEqual(await outage.json(), { error: "staff_access_temporarily_unavailable" });
    assert.equal(outage.headers.get("cache-control"), "no-store");
    assert.equal(outage.headers.has("set-cookie"), false);
    const timeout = await handler(expired.make(path));
    assert.equal(timeout.status, 401);
    assert.deepEqual(await timeout.json(), { error: "staff_sign_in_required" });
    assert.equal(timeout.headers.has("set-cookie"), false);
    const anonymous = recent.make(path);
    anonymous.request = new Request(anonymous.request.url);
    const denied = await handler(anonymous);
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: "authentication_required" });
  }
  assert.equal((await (await reviewerSession(recent.make("/api/reviewer/session"))).json()).appeals, true);
});
