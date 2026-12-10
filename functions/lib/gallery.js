import { getCompetitionIdentitySession } from "./competitions/identity.js";
import { discordRoleSnapshotIsFresh, discordStaffRoles } from "./auth.js";
import { refreshDiscordRoleSnapshot } from "./competitions/discord-role-refresh.js";

export const GALLERY_CATEGORIES = Object.freeze([
  "COMMUNITY_BUILDS", "PVP", "BETA_1", "BETA_2", "BETA_3", "MAPART"
]);
export const SUBMITTABLE_CATEGORIES = new Set(["COMMUNITY_BUILDS", "MAPART"]);

export function galleryStaffAccess(session, env) {
  if (!discordRoleSnapshotIsFresh(session)) {
    return { review: false, manage: false, reauthenticationRequired: true };
  }
  const roles = new Set(session?.discordGuildMember === true ? discordStaffRoles(session, env) : []);
  const manage = roles.has("developer") || roles.has("admin") || roles.has("founder");
  return {
    review: manage || roles.has("helper") || roles.has("moderator"),
    manage,
    reauthenticationRequired: false
  };
}

export async function gallerySession(context) {
  if (!context.env?.COMPETITIONS_DB) return null;
  return getCompetitionIdentitySession(context.request, context.env.COMPETITIONS_DB, undefined, context.env,
    { accountDisplayOnly: true });
}

export async function galleryReviewSession(context, { staffRoute = false } = {}) {
  const session = await gallerySession(context);
  if (!session || discordRoleSnapshotIsFresh(session)) return session;
  if (!staffRoute && !discordStaffRoles(session, context.env).length) return session;
  return refreshDiscordRoleSnapshot(session, context.env).catch(() => session);
}

export function cleanGalleryText(value, max) {
  const text = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
}

export function galleryEventStatement(db, submissionId, eventType, actorId, detail, now) {
  return db.prepare(`INSERT INTO gallery_submission_events
    (id, submission_id, event_type, actor_discord_id, detail_json, created_at)
    SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0`)
    .bind(crypto.randomUUID(), submissionId, eventType, actorId, JSON.stringify(detail), now);
}
