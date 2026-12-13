const SNOWFLAKE=/^\d{16,22}$/;

export class DiscordRoleRefreshUnavailable extends Error {}

function sameMembership(snapshot, membership) {
  if (!snapshot || snapshot.member !== membership.member || !Array.isArray(snapshot.roleIds)
      || !snapshot.roleIds.every(role => typeof role === 'string' && SNOWFLAKE.test(role))) return false;
  const seen = new Set(snapshot.roleIds);
  return seen.size === membership.roleIds.length && membership.roleIds.every(role => seen.has(role));
}

async function committedConcurrentRefresh(db, user, previous, checkedAt, membership) {
  const current = await db.prepare(`SELECT guild_role_ids_json AS roles, updated_at AS checkedAt
    FROM competition_discord_accounts WHERE discord_user_id=?`).bind(user).first();
  const at = Date.parse(current?.checkedAt ?? '');
  // Accept only a newer database winner from this refresh window, and only
  // when it agrees with the authoritative Discord response we just checked.
  if (!(at > Date.parse(previous) && at >= Date.parse(checkedAt) - 5000
      && at <= Date.now() + 5000)) return null;
  try { return sameMembership(JSON.parse(current.roles), membership) ? current.checkedAt : null; }
  catch { return null; }
}


/** Refresh only the authenticated user's roles; never accept roles from a client. */
export async function refreshDiscordRoleSnapshot(session,env,fetchImpl=fetch,now=Date.now()) {
  const user=String(session?.discord?.id??''),guild=String(env?.DISCORD_GUILD_ID??'');
  const token=String(env?.ENTHUSIA_SITE_DISCORD_BOT_TOKEN??env?.COMPETITIONS_DISCORD_BOT_TOKEN??'').trim();
  if(!SNOWFLAKE.test(user)||!SNOWFLAKE.test(guild)||token.length<50||token.length>256||!/^[A-Za-z0-9._-]+$/.test(token))
    throw new DiscordRoleRefreshUnavailable('Discord staff role refresh is unavailable');
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);
  let membership;
  try {
    const response=await fetchImpl(`https://discord.com/api/v10/guilds/${guild}/members/${user}`,{
      headers:{authorization:`Bot ${token}`,'user-agent':'DiscordBot (https://enthusia.info, 1.0)'},redirect:'manual',signal:controller.signal});
    if(response.status===404)membership={member:false,roleIds:[]};
    else {
      if(!response.ok)throw new Error('Discord membership unavailable');
      const body=await response.json();
      if(body?.user?.id!==user||!Array.isArray(body.roles)||body.roles.length>1000
          ||!body.roles.every(value=>typeof value==='string'&&SNOWFLAKE.test(value)))
        throw new Error('Invalid Discord membership response');
      membership={member:true,roleIds:[...new Set(body.roles)]};
    }
  } catch {
    throw new DiscordRoleRefreshUnavailable('Discord staff roles could not be verified');
  } finally { clearTimeout(timeout); }
  const checkedAt=new Date(now).toISOString();
  let verifiedAt = checkedAt;
  try {
    const saved=await env.COMPETITIONS_DB.prepare(`UPDATE competition_discord_accounts
      SET guild_role_ids_json=?, updated_at=? WHERE discord_user_id=? AND updated_at=?`)
      .bind(JSON.stringify(membership),checkedAt,user,session.discordRolesCheckedAt).run();
    if(Number(saved?.meta?.changes)!==1) {
      verifiedAt = await committedConcurrentRefresh(
        env.COMPETITIONS_DB, user, session.discordRolesCheckedAt, checkedAt, membership);
    }
  } catch {
    throw new DiscordRoleRefreshUnavailable('Discord membership could not be saved');
  }
  if (!verifiedAt) throw new DiscordRoleRefreshUnavailable('Discord membership changed; retry the request');
  return Object.freeze({...session,discordGuildMember:membership.member,
    guildRoleIds:Object.freeze(membership.roleIds),discordRolesCheckedAt:verifiedAt});
}
