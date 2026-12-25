import { randomEntry } from './page-kit.js';
/* Achievements: every goal in one searchable wall, a player's own progress, and the tags they unlock.
Definitions come from achievements.json, exported from the server's own plugins; new ones in the live feed join them. */
import { api, el } from './community-dom.js';
import { icon, body, number } from './page-kit.js';
import { rankTag } from './rank-tag.js';
import { one, every, none, press, chips, show } from './more-kit.js';
const GROUPS = [['Playtime', 'clock'], ['Mining', 'diamond_pickaxe'], ['Combat', 'netherite_sword'], ['Duels', 'iron_sword'], ['Deaths', 'skeleton_skull'], ['Economy', 'raw_gold'], ['Exploring', 'compass'], ['Guild', 'white_banner'], ['Prestige', 'nether_star'], ['Voting', 'emerald'], ['Holidays', 'jack_o_lantern'], ['Cosmetics', 'blaze_rod'], ['Misc', 'name_tag'], ['Minecraft', 'grass_block']];
const KEY = 'enthusia-name', UNIT = new Map([['minutes', v => number(Math.floor(v / 60)) + 'h'], ['kills', number], ['deaths', number], ['balance', number]]);
const [data, feed] = await Promise.all([fetch(new URL('./achievements.json', import.meta.url)).then(r => r.json()), api('achievements').catch(() => ({ items: [] }))]);
const items = data.items, tags = new Map(data.tags.map(tag => [tag.id, tag]));
for (const item of feed.items ?? []) {
  const name = item.name ?? item.title, vanilla = String(item.id ?? '').startsWith('minecraft:'), known = items.find(x => vanilla ? 'minecraft:' + x.k === item.id : x.n === name);
  if (known) { if (vanilla && Number.isInteger(item.completed)) known.c = item.completed; }
  else if (item.id && item.name && item.description && !item.name.startsWith('[')) items.push({ g: 'Misc', n: name, d: item.description, i: 'nether_star', p: item.reward ? [item.reward] : undefined });
}
const players = feed.profileCount ?? data.count, step = () => innerWidth < 621 ? 8 : 18;
let group = '', words = '', most = step(), mine = null, tagNow = data.tags.find(tag => tag.id === 'crowned') ?? data.tags[0];
/* A tag, letter for letter in the colours the game gives it. */
const drawTag = tag => el('span', { class: 'mv-tag' }, ['[', ...tag.m.map(([text, colour, bold]) => { const run = el('span', { text }); run.style.color = '#' + colour; if (bold) run.classList.add('b'); return run; }), ']']);
function state(item) {
  if (!mine) return null;
  if (item.k) return mine.keys ? { done: mine.keys.has(item.k) } : null;
  if (!item.q || mine[item.q[0]] == null) return null;
  const [what, goal] = item.q, have = mine[what], format = UNIT.get(what); if (!format) return null; return { done: have >= goal, part: Math.min(1, have / goal), text: format(have) + ' / ' + format(goal) };
}
function tile(item) {
  const completionRate = () => (item.k && players ? 100 * item.c / players : null);
  const now = state(item), share = completionRate();
  const rows = [el('b', { text: item.n }), el('small', { text: item.d })];
  const addProgress = () => (rows.push(el('span', { class: 'mv-pay' }, [...(item.t ?? []).map(id => { const pick = el('button', { type: 'button', class: 'mv-try', title: 'Try this tag on', 'aria-label': 'Try on the tag ' + tags.get(id).m.map(run => run[0]).join('') }, [drawTag(tags.get(id))]); pick.addEventListener('click', () => { wear(tags.get(id)); show(one('stage')); }); return pick; }), ...(item.p ?? []).map(text => el('i', { text }))])));
  if (item.t || item.p) addProgress();
  if (share !== null) rows.push(el('small', { class: 'mv-share', text: (share < 1 ? 'Under 1' : Math.round(share)) + '% of players have it' }));
  if (now?.done) rows.push(el('em', { text: 'Reached' })); else if (now?.text) { const bar = el('i', { class: 'mv-bar', 'aria-hidden': 'true' }); bar.style.setProperty('--w', 100 * now.part + '%'); rows.push(bar, el('small', { text: now.text })); }
  return el('li', { class: now?.done ? 'mv-goal done' : 'mv-goal' }, [icon(item.i), el('div', {}, rows)]);
}
function draw() {
  const found = items.filter(item => (!group || item.g === group) && (!words || (item.n + ' ' + item.d + ' ' + item.g).toLowerCase().includes(words)));
  one('goals').replaceChildren(...(found.length ? found.slice(0, most).map(tile) : [none('Nothing matches that. Try another word or set.')]));
  const got = mine ? found.filter(item => state(item)?.done).length : 0;
  one('count').textContent = Math.min(most, found.length) + ' of ' + found.length + ' shown' + (mine ? ', ' + got + ' reached by ' + mine.name : ''); one('more').hidden = found.length <= most;
}
one('sets').replaceChildren(...[['', 'nether_star', 'All'], ...GROUPS.map(([name, pic]) => [name, pic, name])].map(([key, pic, text]) => {
  const button = el('button', { type: 'button', 'aria-pressed': String(key === group) }, [icon(pic), el('span', { text }), el('small', { text: items.filter(item => !key || item.g === key).length })]);
  button.addEventListener('click', () => { group = key; most = step(); press([...one('sets').children], button); draw(); }); return button;
}));
one('search').addEventListener('input', event => { words = event.target.value.trim().toLowerCase(); most = step(); draw(); });
one('more').addEventListener('click', () => { most += step() * 2; draw(); });
one('total').textContent = items.length; one('tags').textContent = tags.size;
/* Someone's progress: their public profile, the same one the Players page shows. */
const field = one('name'); let roster, wait;
async function look() {
  const name = field.value.trim(), say = text => { one('say').textContent = text; }; if (!name) { mine = null; say('Type a Minecraft name to see how far along they are.'); draw(); wear(tagNow); return; }
  say('Looking...'); let player;
  const lookup = async () => { roster ??= (await api('players')).items; player = roster.find(row => row.name?.toLowerCase() === name.toLowerCase()); }; try { await lookup(); } catch { roster = undefined; say('Player records are unavailable right now.'); return; }
  if (field.value.trim() !== name) return;
  if (!player) { mine = null; say('No public record for ' + name + ' yet.'); draw(); wear(tagNow); return; }
  const profile = await fetch('/api/player-profile?' + new URLSearchParams({ id: player.id })).then(r => r.ok ? r.json() : null).catch(() => null); if (field.value.trim() !== name) return;
  const playerSummary = () => ({ name: player.name, minutes: profile?.playtime?.activeMinutes, kills: profile?.stats?.playerKills, deaths: profile?.stats?.deaths, balance: player.balance ?? undefined, keys: Array.isArray(profile?.advancements) ? new Set(profile.advancements.map(row => row.key)) : null });
  mine = playerSummary();
  const can = items.filter(item => state(item)), got = can.filter(item => state(item).done);
  try { localStorage.setItem(KEY, player.name); } catch { /* private window */ }
  const next = can.filter(item => item.q && !state(item).done).sort((a, b) => state(b).part - state(a).part)[0];
  say(player.name + ' has reached ' + got.length + ' of the ' + can.length + ' we can check' + (next ? '. Closest: ' + next.n + ', ' + state(next).text + '.' : '.')); draw(); wear(tagNow);
}
field.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(look, 450); });
/* Tags: try one on. */
let worn = '';
function wear(tag) {
  tagNow = tag; const name = field.value.trim() || 'Steve';
  if (worn !== name) { worn = name; one('player').replaceChildren(body(name, 'mv-player')); }
  one('plate').replaceChildren(el('span', { text: name }), drawTag(tag)); one('how').replaceChildren(el('b', { text: tag.n }), ' ' + tag.how);
  press([...one('wall').children], [...one('wall').children].find(node => node.dataset.id === tag.id));
}
one('wall').replaceChildren(...data.tags.map(tag => { const pick = el('button', { type: 'button', 'data-id': tag.id }, [drawTag(tag)]); pick.addEventListener('click', () => { wear(tag); show(one('stage')); }); return pick; }));
one('dice').addEventListener('click', () => { const rest = data.tags.filter(tag => tag !== tagNow); wear(randomEntry(rest)); });
one('all-tags').addEventListener('click', event => { const open = one('wall').classList.toggle('open'); event.currentTarget.textContent = open ? 'Show fewer tags' : 'Show all ' + tags.size + ' tags'; event.currentTarget.setAttribute('aria-expanded', String(open)); });
one('all-tags').textContent = 'Show all ' + tags.size + ' tags';
/* Ranks and roles that staff or the store hand out. */
every('rk').forEach(node => node.replaceChildren(...node.dataset.mvRk.split(',').flatMap(rank => [rankTag(rank), ' '])));
const special = every('kind'); chips(one('kinds'), [['', 'All', special.length], ['earn', 'Can be earned', special.filter(n => n.dataset.mvKind === 'earn').length], ['retired', 'Retired', special.filter(n => n.dataset.mvKind === 'retired').length]], '', key => special.forEach(node => { node.hidden = key && node.dataset.mvKind !== key; }));
every('pic').forEach(node => node.replaceWith(icon(node.dataset.mvPic)));
try { field.value = localStorage.getItem(KEY) ?? ''; } catch { /* private window */ }
draw(); wear(tagNow); look();
