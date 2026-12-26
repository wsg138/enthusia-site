// Turns one stored player record into what the scenes need. Pure functions: no DOM and no network.
const clean = (value, max = 32) => String(value ?? '').replace(/[&<>"'`]/g, '').trim().slice(0, max);
const count = (value, max = 1e12) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(0, Number(value))) : 0;
const whole = (value, max) => Math.round(count(value, max));
const itemId = value => /^[a-z0-9_]{1,48}$/.test(value) ? value : 'filled_map';
const list = value => Array.isArray(value) ? value : [];

export const PUMPKINS = 31;
export const DOORS = 25;
export const PEPPERMINTS = 25;
export const label = id => itemId(id).replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
export const plural = (n, one, many = one + 's') => `${Math.round(n).toLocaleString('en-US')} ${Math.round(n) === 1 ? one : many}`;

// Great-circle distances from New York, in km.
export const CITIES = [['Boston', 306], ['Toronto', 550], ['Chicago', 1145], ['Miami', 1757], ['Denver', 2620],
  ['Los Angeles', 3940], ['London', 5570], ['Rome', 6890], ['Tokyo', 10850], ['Sydney', 15990]];
export const milestones = km => {
  const passed = CITIES.filter(([, distance]) => distance <= km * .97);
  const last = passed.at(-1);
  const before = passed.filter(([, distance]) => last && last[1] - distance > km * .12).at(-1);
  return [before, last].filter(Boolean);
};

// Each score compares a player with a typical active player, so big-number stats do not always win.
// These typical values are provisional. Recalculate them from the year-end copy before launch.
export const TYPICAL = {placed: 20000, kills: 40, letters: 15, mined: 30000, travelled: 900, sold: 60};
export const TYPES = {
  overseer: ['The Overseer', 'ender_eye', 'Thousands of kilometres flown, hardly a block mined. You do not grind the world. You watch over it.'],
  architect: ['The Architect', 'grass_block', 'You left the world with more blocks standing than you found. Someone is living in your screenshots.'],
  warlord: ['The Warlord', 'netherite_sword', 'Other players check who is online before they leave spawn. You are the reason.'],
  postmaster: ['The Postmaster', 'letter', 'You kept the mail moving, one letter at a time.'],
  miner: ['The Miner', 'netherite_pickaxe', 'You have seen more stone than sky, and you went back for more.'],
  nomad: ['The Nomad', 'elytra', 'Home is wherever you landed last. You never stayed long.'],
  merchant: ['The Merchant', 'gold', 'Everything has a price, and you usually knew it first.'],
  newcomer: ['The Newcomer', 'filled_map', 'Your map is mostly blank, which is the best part. See you out there.']
};
export function playerType(p) {
  if (p.hours < 10) return 'newcomer';
  const travelled = p.flown + p.sprinted + p.walked + p.swum;
  if (p.flown >= 1000 && p.minedTotal < 500) return 'overseer';
  const scores = {architect: p.placed / TYPICAL.placed, warlord: p.kills / TYPICAL.kills, postmaster: p.letters / TYPICAL.letters,
    miner: p.minedTotal / TYPICAL.mined, nomad: travelled / TYPICAL.travelled, merchant: p.sold / TYPICAL.sold};
  return Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
}

const pairs = value => list(value).map(entry => [itemId(entry?.[0]), whole(entry?.[1])]).filter(entry => entry[1] > 0);

export function normalise(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) throw new TypeError('Unsupported Wrapped record');
  const name = String(raw.name ?? '').replace(/[^A-Za-z0-9_.*]/g, '').slice(0, 20);
  if (!name) throw new TypeError('Wrapped record has no player name');
  const skin = String(raw.skin ?? '');
  const p = {name, slim: raw.slim === true, demo: raw.demo === true,
    skin: /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(skin) || /^\/assets\/wrapped\/skins\/[a-z]+\.png$/.test(skin) ? skin : '/assets/wrapped/skins/steve.png'};
  for (const key of ['hours', 'activeHours', 'flown', 'sprinted', 'walked', 'swum', 'hoursAlive']) p[key] = count(raw[key], 1e7);
  for (const key of ['activeRank', 'minedTotal', 'placed', 'kills', 'deaths', 'deathsByPlayers', 'beds', 'jumps', 'letters', 'sold',
    'sightings', 'hills']) p[key] = whole(raw[key]);
  p.reputation = Math.round(Number(raw.reputation)) || 0;
  p.pumpkins = whole(raw.pumpkins, PUMPKINS);
  p.peppermints = whole(raw.peppermints, PEPPERMINTS);
  const opened = new Set(list(raw.doors).filter(door => Number.isInteger(door) && door >= 1 && door <= DOORS));
  p.missedDoors = Array.from({length: DOORS}, (_, i) => i).filter(i => !opened.has(i + 1));
  p.doors = opened.size;
  p.santa = raw.santa === true;
  p.egg = raw.egg === true;
  p.firstDay = raw.firstDay === true;
  p.firstLight = raw.firstLight === true;
  p.mined = pairs(raw.mined).sort((a, b) => b[1] - a[1]).slice(0, 4);
  p.minedTotal = Math.max(p.minedTotal, p.mined.reduce((sum, [, n]) => sum + n, 0));
  p.pickedUp = pairs(raw.pickedUp).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const duels = raw.duels ?? {};
  p.duels = {fought: whole(duels.fought), won: whole(duels.won), lost: whole(duels.lost), drew: whole(duels.drew)};
  const guild = clean(raw.guild?.name, 24);
  p.guild = guild ? {name: guild, level: whole(raw.guild.level, 1e4)} : null;
  p.type = Object.hasOwn(TYPES, raw.type) ? raw.type : playerType(p);
  return p;
}

// Scene index -> whether this player earned it. Scenes left out here are for everyone.
export const SCENES = 17;
export function scenesFor(p) {
  const earned = {3: p.egg, 4: p.flown >= 25, 5: p.mined.length > 0, 6: p.kills > 0, 7: p.jumps >= 10, 9: p.pumpkins > 0,
    10: p.sightings > 0, 11: p.hills > 0, 12: p.doors + p.peppermints > 0 || p.santa, 13: together(p).length > 0};
  return Array.from({length: SCENES}, (_, i) => i).filter(i => earned[i] ?? true);
}
export const together = p => [p.letters > 0 && ['letter', 'Letters sent', p.letters], p.guild && ['war', `${p.guild.name} level`, p.guild.level],
  p.reputation > 0 && ['emerald', 'Reputation', p.reputation]].filter(Boolean);

const said = n => n.toLocaleString('en-US');
export const lines = {
  hours(p, guess) {
    const real = Math.round(p.hours), gap = Math.abs(guess - real), days = Math.floor(real / 24), rest = real % 24;
    const opener = gap <= Math.max(1, real * .08) ? 'You know yourself well.' : guess < real ? `${plural(gap, 'hour')} more than you guessed.` : `${plural(gap, 'hour')} fewer than you guessed.`;
    const span = days ? ` That is ${plural(days, 'full day')}${rest ? ` and ${plural(rest, 'hour')}` : ''}.` : ' Every one of them a first impression.';
    const active = p.activeHours >= 1 ? ` About ${said(Math.round(p.activeHours))} of those hours were active${p.activeRank && p.activeRank <= 100 ? `, number ${p.activeRank} on the server` : ''}.` : '';
    return opener + span + active;
  },
  flight(p) {
    const passed = milestones(p.flown).map(([city]) => city), next = CITIES.find(([, distance]) => distance > p.flown * .97);
    const reached = passed.length > 1 ? `Past ${passed[0]} and past ${passed[1]}.` : passed.length ? `Past ${passed[0]}.` : `${Math.max(1, Math.round(p.flown / next[1] * 100))}% of the way to ${next[0]}.`;
    const ways = [['sprinted', p.sprinted], ['walked', p.walked], ['swam', p.swum]].filter(([, km]) => km >= 1).map(([verb, km]) => `${verb} ${said(Math.round(km))} km`);
    return ways.length ? `${reached} You also ${ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways.at(-1)}` : ways[0]}.` : reached;
  },
  mined(p) {
    const n = p.minedTotal;
    if (n <= 100) return `And that is all of them. ${plural(n, 'block')}, in ${plural(p.hours, 'hour')}.`;
    return `${plural(n, 'block')} in total, about ${said(Math.max(1, Math.round(n / Math.max(1, p.hours))))} for every hour online.`;
  },
  loot(p) {
    const total = p.pickedUp.reduce((sum, [, n]) => sum + n, 0), stacks = Math.round(p.pickedUp[0][1] / 64);
    return stacks >= 2 ? `${label(p.pickedUp[0][0])} alone would fill ${plural(Math.ceil(stacks / 27), 'chest')}.` : `${plural(total, 'item')} between them. Every collection starts somewhere.`;
  },
  fights(p) {
    const deaths = p.deaths ? `Against ${plural(p.deaths, 'death')}${p.deathsByPlayers ? `, ${said(p.deathsByPlayers)} of them to players` : ''}.` : 'And you never died. Not once.';
    const alive = p.deaths && p.hoursAlive >= 24 ? ` You have now gone ${plural(p.hoursAlive, 'hour')} online without dying.` : '';
    const d = p.duels, duels = d.fought ? ` In Death Duels you fought ${said(d.fought)}, won ${said(d.won)}, lost ${said(d.lost)} and drew ${said(d.drew)}.` : '';
    return deaths + alive + duels;
  },
  jumps: p => p.hours >= 1 ? `About ${plural(p.jumps / p.hours, 'jump')} for every hour online.` : 'All in under an hour.'
};
export function bedOptions(p) {
  const n = p.beds, wrong = [n * 3 + 14, Math.round(n * .4) + (n < 5 ? 27 : 0), n * 7 + 51].map(v => v === n ? v + 6 : v);
  const all = [...new Set([...wrong, n])], shift = n % all.length;
  return [...all.slice(shift), ...all.slice(0, shift)];
}
