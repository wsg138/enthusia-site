import { json } from './responses.js';
import { projectGuildDirectory } from './guild-directory-source.js';
import { restoreBackupGuildBanners } from './guild-banner-source.js';
import capturedGuilds, { guildCapturedAt } from './public-guild-details-capture.js';
import profiles from './public-player-profile-capture.js';
import roster from './player-roster-capture.js';

const normalizeId = id => id.toLowerCase().replaceAll('-', '');
let directory;

function capturedDirectory() {
  if (directory) return directory;
  const members = new Map();
  for (const [playerId, name] of roster.players) {
    for (const guild of profiles[playerId]?.guilds ?? []) {
      const id = normalizeId(guild.id);
      if (!members.has(id)) members.set(id, new Set());
      members.get(id).add(name);
    }
  }
  const entries = capturedGuilds.map(guild => ({
    ...guild, membersList: [...(members.get(normalizeId(guild.id)) ?? [])]
      .sort((left, right) => left.localeCompare(right, 'en-US', { sensitivity: 'base' })),
  }));
  directory = new Map(projectGuildDirectory(restoreBackupGuildBanners({ entries })).items.map(guild =>
    [normalizeId(guild.id), { ...guild, eloKnown: true, capturedAt: guildCapturedAt }]));
  return directory;
}

function fillGuildDetails(live, capture) {
  if (!capture) return live;
  const detail = { ...capture };
  for (const [key, value] of Object.entries(live)) {
    if (value !== null && value !== undefined && value !== '') detail[key] = value;
  }
  if ((!live.membersList?.length || live.membersList.length < live.members) && detail.members === capture.members) {
    if (capture.membersList.length > (live.membersList?.length ?? 0)) detail.membersList = capture.membersList;
  }
  return detail;
}

export async function publicGuildDetails(response) {
  const data = response?.ok ? await response.json() : null;
  const captured = new Map(capturedDirectory());
  const items = (data?.items ?? []).map(guild => {
    const id = normalizeId(guild.id);
    const detail = fillGuildDetails(guild, captured.get(id));
    captured.delete(id);
    return detail;
  });
  if (!data || data.limited === true) items.push(...captured.values());
  return json({ schemaVersion: 1, stale: true, ...data, items, guildCapturedAt });
}
