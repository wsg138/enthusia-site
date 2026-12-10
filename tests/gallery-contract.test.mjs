import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { galleryMediaKey, prepareCompetitionImage, prepareGalleryImage } from "../functions/lib/competitions/media-storage.js";
import { galleryStaffAccess, SUBMITTABLE_CATEGORIES } from "../functions/lib/gallery.js";
import { createIdentitySession } from "../functions/lib/competitions/identity.js";
import { onRequestGet as gallerySession } from "../functions/api/gallery/session.js";
import { onRequestGet as listGallery, onRequestPost as submitGallery } from "../functions/api/gallery/submissions.js";
import { onRequestGet as publicMedia } from "../functions/api/gallery/media/[id].js";
import { onRequestGet as staffMedia } from "../functions/api/gallery/staff/media/[id].js";
import { onRequestPatch as reviewGallery } from "../functions/api/gallery/staff/submissions/[id].js";
import { d1, migratedDatabase } from "./support/d1-sqlite.mjs";

const fresh = new Date().toISOString();
const idPrefix = "1".repeat(17);
const ids = {
  helper: `${idPrefix}1`,
  mod: `${idPrefix}2`,
  dev: `${idPrefix}3`,
  admin: `${idPrefix}4`,
  founder: `${idPrefix}5`
};
const env = { DISCORD_HELPER_ROLE_IDS: ids.helper, DISCORD_MODERATOR_ROLE_IDS: ids.mod, DISCORD_DEVELOPER_ROLE_IDS: ids.dev, DISCORD_ADMIN_ROLE_IDS: ids.admin, DISCORD_FOUNDER_ROLE_IDS: ids.founder };
const origin = "https://enthusia.example";
const user = "100000000000000001";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXQAAAAASUVORK5CYII=", "base64");

function request(path, token, options = {}) {
  return new Request(origin + path, { ...options, headers: {
    origin, ...(token && { cookie: "__Host-enthusia_competition_session=" + token }), ...options.headers
  } });
}

test("a gallery screenshot remains private until a separate staff account approves it", async () => {
  const database = await migratedDatabase();
  const db = d1(database);
  const objects = new Map();
  const localEnv = { ...env, COMPETITIONS_DB: db, GALLERY_STAFF_MODERATION: "true", COMPETITIONS_MEDIA: {
    async put(key, data) { objects.set(key, data); },
    async get(key) { return { body: objects.get(key) }; }
  } };
  try {
    const entrant = await createIdentitySession(db, { id: user, username: "Player", guildMember: true, roleIds: [] });
    const reviewer = await createIdentitySession(db, { id: ids.helper, username: "Reviewer", guildMember: true, roleIds: [ids.helper] });
    const form = new FormData();
    form.set("category", "COMMUNITY_BUILDS");
    form.set("title", "My build");
    form.set("description", "Built on Enthusia.");
    form.set("image", new File([png], "build.png", { type: "image/png" }));
    const upload = await submitGallery({ env: localEnv, request: request("/api/gallery/submissions", entrant.token, { method: "POST", body: form }) });
    assert.equal(upload.status, 201);
    const { submission } = await upload.json();
    assert.equal(submission.status, "PENDING");
    const params = { id: submission.id };
    assert.deepEqual((await (await listGallery({ env: localEnv, request: request("/api/gallery/submissions") })).json()).submissions, []);
    assert.equal((await publicMedia({ env: localEnv, params })).status, 404);
    assert.equal((await staffMedia({ env: localEnv, params, request: request("/api/gallery/staff/media/test", entrant.token) })).status, 403);
    assert.equal((await staffMedia({ env: localEnv, params, request: request("/api/gallery/staff/media/test", reviewer.token) })).status, 200);
    const review = (token) => reviewGallery({ env: localEnv, params, request: request("/api/gallery/staff/submissions/test", token, {
      method: "PATCH", body: JSON.stringify({ action: "APPROVE" })
    }) });
    assert.equal((await review(entrant.token)).status, 403);
    const results = await Promise.all([review(reviewer.token), review(reviewer.token)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(database.prepare("SELECT count(*) AS total FROM gallery_submission_events WHERE event_type = 'APPROVED'").get().total, 1);
    assert.equal((await publicMedia({ env: localEnv, params })).status, 200);
    const competitionImage = await prepareCompetitionImage({ data: png, competitionId: submission.id, mediaId: submission.id, env: localEnv });
    assert.equal(competitionImage.status, "ERROR");
  } finally {
    database.close();
  }
});

test("configured automated gallery screening still blocks flagged images and provider errors", async () => {
  const argumentsForImage = { data: png, mediaId: crypto.randomUUID(),
    env: { GALLERY_STAFF_MODERATION: "true", OPENAI_API_KEY: "synthetic" } };
  const flagged = await prepareGalleryImage({ ...argumentsForImage,
    fetchImpl: async () => Response.json({ results: [{ flagged: true }] }) });
  assert.equal(flagged.status, "BLOCKED");
  const outage = await prepareGalleryImage({ ...argumentsForImage, fetchImpl: async () => new Response(null, { status: 503 }) });
  assert.equal(outage.status, "ERROR");
});

test("the gallery restores staff access using a current Discord role check", async () => {
  const database = await migratedDatabase();
  const db = d1(database);
  const originalFetch = globalThis.fetch;
  const localEnv = { ...env, COMPETITIONS_DB: db, DISCORD_GUILD_ID: ids.dev, ENTHUSIA_SITE_DISCORD_BOT_TOKEN: "a".repeat(60) };
  try {
    const { token } = await createIdentitySession(db, { id: user, username: "Staff", guildMember: true, roleIds: [ids.helper] },
      new Date(Date.now() - 2 * 3600000));
    let roles = [ids.helper];
    globalThis.fetch = async () => Response.json({ user: { id: user }, roles });
    const loadSession = async () => (await gallerySession({ env: localEnv, request: request("/api/gallery/session", token) })).json();
    assert.equal((await loadSession()).staff.review, true);
    database.prepare("UPDATE competition_discord_accounts SET updated_at=? WHERE discord_user_id=?")
      .run(new Date(Date.now() - 2 * 3600000).toISOString(), user);
    roles = [];
    assert.equal((await loadSession()).staff.review, false);
  } finally {
    globalThis.fetch = originalFetch;
    database.close();
  }
});

test("only Community Builds and Mapart accept player submissions", () => {
  assert.deepEqual([...SUBMITTABLE_CATEGORIES], ["COMMUNITY_BUILDS", "MAPART"]);
});

test("gallery staff hierarchy gives review to Helper and management to Developer", () => {
  assert.deepEqual(galleryStaffAccess({ discordGuildMember: true, guildRoleIds: [ids.helper], discordRolesCheckedAt: fresh }, env), { review: true, manage: false, reauthenticationRequired: false });
  assert.deepEqual(galleryStaffAccess({ discordGuildMember: true, guildRoleIds: [ids.dev], discordRolesCheckedAt: fresh }, env), { review: true, manage: true, reauthenticationRequired: false });
  assert.equal(galleryStaffAccess({ guildRoleIds: [], discordRolesCheckedAt: fresh }, env).review, false);
});

test("stale Discord role snapshots fail closed", () => {
  const stale = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  assert.deepEqual(galleryStaffAccess({ guildRoleIds: [ids.founder], discordRolesCheckedAt: stale }, env), { review: false, manage: false, reauthenticationRequired: true });
});

test("gallery media uses a separate private key namespace", () => {
  assert.equal(galleryMediaKey({ mediaId: "11111111-1111-4111-8111-111111111111", extension: "png" }), "gallery/submissions/11111111-1111-4111-8111-111111111111.png");
});

test("public media route is approved-only and Gallery documents all six categories", async () => {
  const media = await readFile(new URL("../functions/api/gallery/media/[id].js", import.meta.url), "utf8");
  const page = await readFile(new URL("../public/gallery/submit.html", import.meta.url), "utf8");
  const browser = await readFile(new URL("../public/assets/gallery.js", import.meta.url), "utf8");
  assert.match(media, /status = 'APPROVED'/);
  for (const category of ["COMMUNITY_BUILDS", "PVP", "BETA_1", "BETA_2", "BETA_3", "MAPART"]) {
    assert.ok(page.includes(category), `Missing Gallery category: ${category}`);
  }
  assert.match(page, /Every image is reviewed before it appears here/);
  assert.doesNotMatch(browser, /\.innerHTML\s*=/);
  assert.match(browser, /replaceChildren/);
});
