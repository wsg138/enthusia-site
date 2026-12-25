import { StaffDiscordSignInRequired } from "./auth.js";
import { DiscordRoleRefreshUnavailable } from "./competitions/discord-role-refresh.js";
import { NetworkAccountLookupError } from "./competitions/network-accounts.js";
import { json, unauthorized } from "./responses.js";

export function reviewerAuthFailure(error) {
  if (error instanceof StaffDiscordSignInRequired) return json({ error: "staff_sign_in_required" }, 401);
  if (error instanceof DiscordRoleRefreshUnavailable
      || error instanceof NetworkAccountLookupError) {
    return json({ error: "staff_access_temporarily_unavailable" }, 503);
  }
  return unauthorized();
}
