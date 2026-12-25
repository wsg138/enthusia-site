import { authenticateRequest, canReview, StaffDiscordSignInRequired } from "../../lib/auth.js";
import { DiscordRoleRefreshUnavailable } from "../../lib/competitions/discord-role-refresh.js";
import { NetworkAccountLookupError } from "../../lib/competitions/network-accounts.js";
import {
  canManageCompetitions,
  competitionsEnabled
} from "../../lib/competitions/access.js";
import { json, methodNotAllowed, unauthorized } from "../../lib/responses.js";

export function staffCapabilities(session, env) {
  return Object.freeze({
    appeals: canReview(session, env),
    competitions: competitionsEnabled(env) && canManageCompetitions(session, env)
  });
}

export async function onRequestGet(context) {
  let session;
  try {
    session = await authenticateRequest(context.request, context.env);
  } catch (error) {
    if (error instanceof StaffDiscordSignInRequired) return json({ error: "staff_sign_in_required" }, 401);
    if (error instanceof DiscordRoleRefreshUnavailable || error instanceof NetworkAccountLookupError) {
      return json({ error: "staff_access_temporarily_unavailable" }, 503);
    }
    return unauthorized();
  }
  return json(staffCapabilities(session, context.env));
}

export function onRequest() {
  return methodNotAllowed(["GET"]);
}
