// The SMP plugin edits its live webhook post in place. Re-read recent posts
// rather than fetching only IDs newer than the previous poll.
const channel = '1433616076507185222';
const anchor = '1581732439150034947';
const key = 'events/koth-sync-v1.json';
const statuses = new Map([
  ['🔥 KOTH Started!', 'active'], ['🏆 KOTH — WinterFell', 'active'],
  ['🎉 KOTH Captured!', 'won'], ['🛑 KOTH Cancelled', 'cancelled'],
  ['⌛ KOTH Ended — No Winner', 'no-winner']
]);
function validId(value) {
  return typeof value === 'string' && value.length >= 17 && value.length <= 20 &&
    [...value].every(char => char >= '0' && char <= '9');
}
function official(message, webhook) {
  return message.channel_id === channel && message.webhook_id === webhook && validId(message.id);
}
function project(message, webhook) {
  if (!official(message,webhook)) return null;
  const embed = message.embeds?.[0];
  const field = name => embed?.fields?.find(item => item.name === name)?.value;
  const status = statuses.get(embed?.title);
  if (!status || field('KOTH') !== 'WinterFell') return null;
  const time = Date.parse(message.edited_timestamp || message.timestamp);
  if (!Number.isFinite(time)) return null;
  const match = {id:message.id, status, at:new Date(time).toISOString()};
  return status === 'won' ? capture(match,field('Captured By')) : match;
}
function capture(match,winner) {
  if (typeof winner !== 'string' || !/^[\p{L}\p{N} ._'()[\],-]{1,80}$/u.test(winner)) return null;
  return {...match,winner};
}

function outcomes(posts,webhook,anchorPost) {
  const trusted = posts.filter(item=>official(item,webhook));
  if (anchorPost && !trusted.some(item=>item.id===anchor)) trusted.push(anchorPost);
  if (!trusted.length) throw new Error('history');
  if (!trusted.some(item=>item.embeds?.length)) throw new Error('empty-embeds');
  const rows = trusted.map(item=>project(item,webhook)).filter(Boolean);
  if (!rows.length) throw new Error('format');
  return rows;
}

async function readPosts(token, fetchImpl, previous) {
  if (!token) throw new Error('configuration');
  async function get(suffix) {
    const response = await fetchImpl('https://discord.com/api/v10/channels/'+channel+'/messages'+suffix, {
      headers:{authorization:'Bot '+token, 'user-agent':'DiscordBot (https://enthusia.info, 1.0)'},
      redirect:'manual', signal:AbortSignal.timeout(4500)
    });
    if (!response.ok) throw new Error('discord-'+response.status);
    return response.json();
  }
  let webhook = previous.webhook;
  let post;
  if (!webhook) {
    post = await get('/'+anchor);
    if (post.id !== anchor || post.channel_id !== channel || !validId(post.webhook_id)) throw new Error('source');
    webhook = post.webhook_id;
  }
  const posts = await get('?limit=100');
  const updates = outcomes(posts,webhook,post);
  const matches = new Map(previous.matches.map(match=>[match.id,match]));
  for (const match of updates) matches.set(match.id,match);
  return {webhook, matches:[...matches.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,100)};
}

function view(state) {
  return {matches:state.matches, updatedAt:state.updatedAt, issue:state.failure || null, stale:!!state.failure || !state.updatedAt};
}
export async function snapshot(env, fetchImpl=fetch, now=Date.now()) {
  const bucket = env.EVENTS_DATA;
  const stored = await bucket.get(key);
  const state = stored ? await stored.json() : {matches:[], updatedAt:null};
  if (state.next > now) return view(state);
  // One reader globally refreshes Discord per minute, including on failure.
  state.next = now + 60000;
  const lease = await bucket.put(key, JSON.stringify(state), {
    onlyIf:stored ? {etagMatches:stored.etag} : {etagDoesNotMatch:'*'}
  });
  if (!lease) return view(state);
  await refresh(state,env,fetchImpl,now);
  await bucket.put(key,JSON.stringify(state),{onlyIf:{etagMatches:lease.etag}});
  return view(state);
}

async function refresh(state,env,fetchImpl,now) {
  try {
    const token = env.ENTHUSIA_SITE_DISCORD_BOT_TOKEN || env.COMPETITIONS_DISCORD_BOT_TOKEN;
    Object.assign(state, await readPosts(token,fetchImpl,state), {updatedAt:new Date(now).toISOString(),failure:false});
  } catch (error) {
    const reason = /^(configuration|source|empty-embeds|history|format|discord-\d{3})$/.test(error.message) ? error.message : 'connection';
    state.failure = reason;
  }
}
