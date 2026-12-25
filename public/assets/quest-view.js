/* Weekly guild quests: one quest on the stage with its standings, the rest as tiles. */
import { api, el } from './community-dom.js';
import { projectGuildQuests, progressPercent, questTiers } from './guild-quests-model.js';
import { act, icon, slot } from './page-kit.js';
const one = name => document.querySelector('[data-q-' + name + ']'), num = value => BigInt(value).toLocaleString('en-US'), title = v => v[0] + v.slice(1).toLowerCase();
const date = v => new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const RULE = { NATURAL_ONLY: 'Only naturally generated blocks count', PLAYER_PLACED: 'Only player-placed blocks count' }, STALE = 900000, KEY = 'enthusia-guild';
let data, week, chosen, timer, all = false;
const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private window */ } } };
const say = text => { one('status').textContent = text; one('status').hidden = !text; };
const guildOf = id => week.guilds.find(g => g.id === id), mine = () => one('guild').value;
const banner = guild => { const R = window.EnthusiaGuildBannerRenderer; return el('span', { class: 'bn' }, [guild.banner ? R.create(guild.banner, guild.name + ' banner') : R.createPlaceholder(guild.name)]); };
const bar = (row, quest) => { const pc = progressPercent(row?.count ?? '0', quest.targetCount), node = el('span', { class: 'qv-bar' + (pc >= 100 ? ' full' : ''), 'aria-hidden': 'true' }, [el('i')]); node.firstChild.style.width = pc + '%'; return node; };
const state = (row, quest) => row.rewardDelivered ? 'Reward delivered' : row.claimed ? 'Reward on its way' : BigInt(row.count) >= BigInt(quest.targetCount) ? 'Goal reached' : progressPercent(row.count, quest.targetCount) + '% there';
const profile = guild => el('a', { href: 'guilds.html#' + encodeURIComponent(guild.name), text: guild.name });
const met = (quest, id) => { const row = quest.standings.find(s => s.guildId === id); return !!row && BigInt(row.count) >= BigInt(quest.targetCount); };
const left = () => { const now = Date.now(), end = Date.parse(week.endsAt), start = Date.parse(week.startsAt), m = Math.floor((end - now) / 60000); return now < start ? 'Starts ' + date(week.startsAt) : now >= end ? (week.id === data.currentWeekId ? 'Week over, next one soon' : 'Past week') : 'Resets in ' + Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h ' + m % 60 + 'm'; };

function summary() {
  const id = mine(), host = one('sum'), bonus = num(week.fullSetBonusExperience) + ' guild XP';
  if (!id) { host.replaceChildren(slot('item/clock_00'), el('div', {}, [el('h2', { text: left() }), el('p', { text: 'Finish all ' + week.quests.length + ' quests for a bonus ' + bonus + '. Pick your guild to see how it is doing.' })])); return; }
  const guild = guildOf(id), done = week.quests.filter(q => met(q, id)).length;
  host.replaceChildren(banner(guild), el('div', {}, [el('h2', { text: done + ' of ' + week.quests.length + ' done' }), el('span', { class: 'qv-pips', 'aria-hidden': 'true' }, week.quests.map(q => el('i', { class: met(q, id) ? 'on' : '' }))), el('p', { text: (done === week.quests.length ? 'Full set finished: ' + bonus + ' bonus. ' : 'Finish them all for a bonus ' + bonus + '. ') + left() + '.' })]));
}
function place(row, quest) {
  const guild = guildOf(row.guildId), pay = quest.payouts.find(p => p.rank === row.rank);
  return el('li', { class: 'qv-top n' + row.rank + (row.guildId === mine() ? ' mine' : '') }, [el('span', { class: 'tag tag-gold', text: '#' + row.rank }), banner(guild), profile(guild), el('b', { text: num(row.count) }), bar(row, quest), el('small', { text: pay ? 'Prize ' + num(pay.experience) + ' XP' : state(row, quest) })]);
}
function stage() {
  const quest = week.quests.find(q => q.id === chosen), host = one('stage');
  host.hidden = !quest;
  if (quest) renderQuest(quest, host);
}
function renderQuest(quest, host) {
  const id = mine(), own = quest.standings.find(s => s.guildId === id), rest = quest.standings.slice(3), facts = [...quest.conditions, RULE[quest.provenance]].filter(Boolean);
  const shown = all ? rest : rest.filter(r => r.rank <= 5 || r.guildId === id);
  const personalNote = () => (id && !own ? el('p', { class: 'qv-note', text: guildOf(id).name + ' has no published score for this quest. That does not mean zero.' }) : own ? el('p', { class: 'qv-note', text: guildOf(id).name + ': ' + num(own.count) + ' of ' + num(quest.targetCount) + '. ' + state(own, quest) + '.' }) : null);
  const standingsToggle = () => (rest.length > shown.length || all && rest.length > 2 ? act('chip', all ? 'Show fewer' : 'Show all ' + quest.standings.length + ' guilds', () => { all = !all; stage(); }) : null);
  host.replaceChildren(...[el('div', { class: 'qv-head' }, [icon(quest.icon), el('div', {}, [el('p', { class: 'gd-tags' }, [el('span', { class: 'tag tag-gold', text: title(quest.tier) }), quest.leaderboard ? el('span', { class: 'tag', text: 'Featured' }) : null].filter(Boolean)), el('h2', { class: 'gd-name', text: quest.name }), el('p', { text: quest.description })])]),
    facts.length ? el('ul', { class: 'qv-facts' }, facts.map(text => el('li', { text }))) : null,
    el('p', { class: 'qv-pay' }, [el('span', { text: num(quest.experienceReward) + ' guild XP' }), ...quest.itemRewards.map(r => el('span', {}, [icon(String(r.item).replace(/^minecraft:/, '').toLowerCase()), num(r.amount) + ' × ' + r.name]))]),
    quest.standings.length ? el('ol', { class: 'qv-tops', role: 'list', 'aria-label': quest.name + ' standings' }, quest.standings.slice(0, 3).map(r => place(r, quest))) : el('p', { text: 'No guild scores yet for this quest.' }),
    shown.length ? el('ol', { class: 'qv-rest', role: 'list' }, shown.map(row => { const guild = guildOf(row.guildId); return el('li', { class: row.guildId === id ? 'mine' : '' }, [el('b', { text: '#' + row.rank }), banner(guild), profile(guild), bar(row, quest), el('span', { text: num(row.count) })]); })) : null,
    standingsToggle(),
    personalNote(),
  quest.leaderboard ? el('p', { class: 'qv-note', text: 'Scores keep counting past the goal, so keep going to climb.' }) : null].filter(Boolean));
}
function tiles() {
  const find = one('search').value.trim().toLowerCase(), tier = one('tier').value, id = mine();
  const list = week.quests.filter(q => (!tier || q.tier === tier) && (!find || (q.name + ' ' + q.description + ' ' + q.conditions.join(' ')).toLowerCase().includes(find)));
  one('tiles').replaceChildren(...list.map(q => {
    const row = q.standings.find(s => s.guildId === id), done = id && met(q, id);
    const node = el('button', { class: 'qv-tile' + (done ? ' done' : ''), type: 'button', 'aria-pressed': String(q.id === chosen) }, [icon(q.icon), el('span', {}, [el('b', { text: q.name }), el('small', { text: title(q.tier) + (q.leaderboard ? ' · Featured' : '') + ' · ' + num(q.experienceReward) + ' XP' }), id ? bar(row, q) : null, id ? el('small', { text: done ? 'Done' : row ? num(row.count) + ' / ' + num(q.targetCount) : 'No score published' }) : null].filter(Boolean))]);
    node.addEventListener('click', () => { chosen = q.id; all = false; draw(); const top = one('stage'); if (top.getBoundingClientRect().top < 0 || innerWidth < 900) top.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); top.focus({ preventScroll: true }); }); return node;
  }));
  one('none').hidden = !!list.length; one('none').textContent = week.quests.length ? 'No quest matches that.' : 'No quests have been published for this week.';
  one('count').textContent = list.length + ' of ' + week.quests.length + ' quests';
}
const draw = () => { summary(); stage(); tiles(); };
function open() {
  week = data.items.find(w => w.id === one('week').value) ?? data.items[0];
  chosen = (week.quests.find(q => q.leaderboard) ?? week.quests[0])?.id; all = false;
  const saved = one('guild').value || store.get();
  one('guild').replaceChildren(el('option', { value: '', text: 'Pick a guild' }), ...[...week.guilds].sort((a, b) => a.name.localeCompare(b.name)).map(g => el('option', { value: g.id, text: g.name })));
  if (week.guilds.some(g => g.id === saved)) one('guild').value = saved;
  draw();
}
async function load() {
  const again = one('again'), stop = new AbortController(), late = setTimeout(() => stop.abort(), 10000); again.disabled = true; clearInterval(timer); say('Loading this week’s quests…');
  const showStatus = (raw) => (say([raw.sample ? 'Sample quests and scores, to show how the page works.' : '', raw.stale || Date.now() - Date.parse(data.generatedAt) > STALE ? 'These scores are over 15 minutes old, so they may have changed.' : '', data.currentWeekId === null && data.items.length ? 'No quests are running right now.' : '', data.limited ? 'Only part of the guild list is shown.' : ''].filter(Boolean).join(' ')));
  try {
    const raw = await api('guildquests', { signal: stop.signal }); data = projectGuildQuests(raw);
    one('updated').textContent = 'Updated ' + new Date(data.generatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    showStatus(raw);
    one('view').hidden = !data.items.length;
    if (!data.items.length) { say('No quest weeks have been published yet.'); return; }
    one('week').replaceChildren(...[...data.items].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)).map(w => el('option', { value: w.id, text: (w.id === data.currentWeekId ? 'This week' : date(w.startsAt) + ' to ' + date(w.endsAt)) })));
    if (data.currentWeekId) one('week').value = data.currentWeekId;
    open(); timer = setInterval(summary, 30000);
  } catch { data = week = null; one('view').hidden = true; one('updated').textContent = ''; say('Quests can’t be loaded right now. Use /g quests in-game to see this week’s.'); }
  finally { clearTimeout(late); again.disabled = false; }
}
one('tier').append(...questTiers.map(t => el('option', { value: t, text: title(t) })));
one('week').addEventListener('change', open); one('search').addEventListener('input', tiles); one('tier').addEventListener('change', tiles);
one('guild').addEventListener('change', () => { store.set(mine()); draw(); }); one('again').addEventListener('click', load); load();
