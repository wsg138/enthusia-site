import { json } from './responses.js';
import { projectGuildDirectory } from './guild-directory-source.js';
import { restoreBackupGuildBanners } from './guild-banner-source.js';
import { projectSnapshot } from './community/contracts.js';
import capturedGuilds, { guildCapturedAt } from './public-guild-details-capture.js';
import profiles from './public-player-profile-capture.js';
import roster from './player-roster-capture.js';

const normalizeId = id => id.toLowerCase().replace(/-/g, '');
const compareNames = (left, right) => left.localeCompare(right, 'en-US', { sensitivity: 'base' });
let directory;

function capturedMemberships() {
  const members = new Map();
  for (const [playerId, name] of roster.players) {
    for (const guild of profiles[playerId]?.guilds ?? []) {
      const id = normalizeId(guild.id);
      if (!members.has(id)) members.set(id, new Map());
      members.get(id).set(name, guild.role);
    }
  }
  return members;
}

function rankedRoster(rosterNames, ranks, memberships) {
  const groups = new Map(ranks.map(([name, priority]) => [name, { name, priority, members: [] }]));
  const unranked = [];
  for (const name of [...rosterNames].sort(compareNames)) {
    const group = groups.get(memberships.get(name.toLowerCase()));
    if (group) group.members.push(name);
    else unranked.push(name);
  }
  const rankGroups = [...groups.values()];
  if (unranked.length) rankGroups.push({ name: 'Rank unavailable', priority: null, members: unranked });
  return { rankGroups, membersList: rankGroups.flatMap(group => group.members) };
}

function capturedDirectory() {
  if (directory) return directory;
  const members = capturedMemberships();
  const projected = projectGuildDirectory(restoreBackupGuildBanners({ entries: capturedGuilds }));
  directory = new Map(projected.items.map((guild, index) => {
    const id = normalizeId(guild.id);
    const names = members.get(id) ?? new Map();
    return [id, {
      guild: { ...guild, eloKnown: true, capturedAt: guildCapturedAt },
      ranks: capturedGuilds[index].ranks,
      names: [...names.keys()],
      memberships: new Map([...names].map(([name, rank]) => [name.toLowerCase(), rank])),
    }];
  }));
  return directory;
}

function fillGuildDetails(live, capture) {
  const detail = { ...capture.guild };
  for (const [key, value] of Object.entries(live ?? {})) {
    if (value !== null && value !== undefined && value !== '') detail[key] = value;
  }
  const listed = live?.membersList ?? [];
  const useCaptured = listed.length === 0 && detail.members === capture.guild.members;
  const names = useCaptured ? capture.names : listed;
  return { ...detail, ...rankedRoster(names, capture.ranks, capture.memberships) };
}

export async function publicGuildDetails(response) {
  const data = response?.ok ? await response.json() : null;
  const captured = new Map(capturedDirectory());
  const items = (data?.items ?? []).map(guild => {
    const id = normalizeId(guild.id);
    const capture = captured.get(id);
    captured.delete(id);
    return capture ? fillGuildDetails(guild, capture) : guild;
  });
  if (!data || data.limited === true) items.push(...[...captured.values()].map(capture => fillGuildDetails(null, capture)));
  return json({ schemaVersion: 1, stale: true, ...data, items, guildCapturedAt });
}

export async function addPublishedGuildRosters(response, db) {
  if(!db)return response;
  let snapshot;
  try {
    const row=await db.prepare("SELECT payload FROM community_snapshots WHERE kind='guild-rosters'").first();
    if(!row)return response;
    snapshot=projectSnapshot('guild-rosters',JSON.parse(row.payload));
  } catch { return response; }
  if(Date.parse(snapshot.generatedAt)<=Date.parse(guildCapturedAt))return response;
  const data=await response.json();
  const directory=new Map(data.items.map(guild=>[normalizeId(guild.id),guild]));
  // The publisher reads the whole guild table in the same SQLite transaction as the rosters.
  const items=snapshot.items.map(profile=>{
    const baseline=directory.get(normalizeId(profile.id))??{};
    const rankGroups=profile.rankGroups.map(group=>({...group,members:group.members.sort(compareNames)}));
    return {...baseline,...profile,rankGroups,membersList:rankGroups.flatMap(group=>group.members),
      rosterCapturedAt:snapshot.generatedAt};
  });
  return json({...data,items,guildRosterSyncAt:snapshot.generatedAt,
    guildRosterStale:Date.now()-Date.parse(snapshot.generatedAt)>15*60000});
}
