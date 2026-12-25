/* Hall of Fame: one trophy on stage with the winners in 3D, and the whole wall below.
The published list repeats a win as a champion, a trophy and a first; those are joined here by date and name. */
import { api, el } from './community-dom.js';
import { act, body, day, head, icon, stat } from './page-kit.js';
import { hallDescription, hallItems, hallTitle, trophyDate } from './halloffame-model.js';
const element = name => document.querySelector('[data-h-' + name + ']'), ERAS = [['all', 'All'], ['ch2', 'Chapter 2'], ['ch1', 'Chapter 1'], ['beta', 'Open betas']];
const OLD_GUILDS = ['Dogeclan', 'Kingsmould', 'OverHeaven'], ALSO = { toxik: 'ToxikFlame11' }, PODIUM = { 'first-pvp-tournament-oinkermc': ['OinkerMC', 'Currut', 'Nicusormeow'] };
const flat = text => text.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, ''), era = date => !date || date >= '2026-09-20' ? 'ch2' : date >= '2026-04-12' ? 'ch1' : 'beta';
const LOOKS = [[/bug hunter/i, 'spider_eye', 'slide-06'], [/end of the world/i, 'end_crystal', 'slide-03'], [/end event/i, 'ender_eye', 'slide-03'], [/end fight|dragon/i, 'dragon_egg', 'slide-03'], [/koth/i, 'golden_helmet', 'slide-05'], [/pvp|tournament|duel/i, 'diamond_sword', 'duel-arena'], [/level/i, 'experience_bottle', 'slide-20'], [/media|video/i, 'spyglass', 'slide-01'], [/mapart/i, 'filled_map', 'slide-21'], [/build/i, 'bricks', 'slide-12'], [/truce/i, 'white_banner', 'slide-18'], [/advert/i, 'emerald', 'slide-24']];
let guilds = new Map(), players = new Set(), trophies = [], open = null, only = 'all', holder = '';
/* "p2wn, Borlyn and Doge198_ capture Haunted Hill." -> the names it starts with. */
const people = text => text.split(/, who |, within | wins? | captures? |\.(?:\s|$)/)[0].split(/, | and /).map(name => name.trim()).filter(name => name && !/champion$/i.test(name) && name.length < 25);
const guildOf = name => guilds.get(flat(name)) ?? (OLD_GUILDS.some(old => flat(old) === flat(name)) ? { name } : null);
function read(items) {
  const wall = hallItems(items, 'Trophy wall').map(item => { const { event, winner } = hallTitle(item), date = trophyDate(item)?.slice(0, 10) ?? null, waiting = !winner || /to be decided/i.test(winner); return { id: item.slug, event, winners: waiting ? [] : people(winner), waiting, date, text: hallDescription(item).replace(/\s*Winner: To be decided\..*/s, '').trim(), podium: PODIUM[item.slug] ?? null }; });
  const joins = (one, date, names) => one.date === date && names.some(name => one.winners.some(other => flat(other) === flat(name)) || flat(one.text).includes(flat(name)));
  for (const item of hallItems(items, 'Reigning champions')) { const { event, winner } = hallTitle(item), date = item.date?.slice(0, 10), names = people(winner), one = wall.find(entry => joins(entry, date, names)); if (one) { one.champion = event; if (!one.winners.some(name => flat(name) === flat(names[0]))) one.star = names[0]; } else wall.push({ id: item.slug, event, winners: names, date, text: hallDescription(item), champion: event }); }
  for (const item of hallItems(items, 'Firsts')) { const text = hallDescription(item), date = item.date?.slice(0, 10), names = people(text), one = wall.find(entry => joins(entry, date, names)); if (one) one.first = true; else wall.push({ id: item.slug, event: item.title, winners: names, date, text, first: true }); }
  for (const one of wall) { one.era = era(one.date); [, one.icon, one.shot] = LOOKS.find(([match]) => match.test(one.event)) ?? [0, 'nether_star', 'slide-01']; }
  return wall.sort((a, b) => (b.date ?? '9999').localeCompare(a.date ?? '9999'));
}
function banner(guild) { const kit = window.EnthusiaGuildBannerRenderer, host = el('span', { class: 'bn podium-visual' }), pic = guild.banner && kit.create(guild.banner, guild.name + ' banner'); if (!pic) { host.classList.add('hf-plain'); host.append(el('b', { text: guild.name[0] })); return host; } pic.style.cssText = 'width:100%;height:100%;border:0'; host.append(pic); return host; }
const face = name => { const guild = guildOf(name); if (!guild) return head(ALSO[flat(name)] ?? name); const node = banner(guild); node.classList.remove('podium-visual'); return node; };
/* Only names with a page become links. */
function named(name) { const guild = guildOf(name), real = ALSO[flat(name)] ?? name, href = guild ? guild.id && 'guilds.html#' + encodeURIComponent(guild.id) : players.has(flat(real)) && 'players.html#' + encodeURIComponent(real); return el(href ? 'a' : 'span', { class: 'gd-name', ...(href ? { href } : {}), text: name }); }
function figure(name, rank, block, star) { const guild = guildOf(name); return el('li', { class: 'lx-place podium-' + (block ? rank : star ? 1 : 2) + (block ? '' : ' hf-one') }, [guild ? banner(guild) : body(ALSO[flat(name)] ?? name, 'podium-visual'), named(name), block ? el('span', { class: rank === 1 ? 'lx-block blk-gold' : 'lx-block', text: String(rank) }) : null].filter(Boolean)); }
const listed = () => trophies.filter(one => (only === 'all' || one.era === only) && (!holder || [...one.winners, one.star ?? ''].some(name => flat(name) === flat(holder))));
function stage() {
  const pic = el('i'), one = open; pic.style.backgroundImage = 'url("' + new URL('screenshots/' + one.shot + '.webp', import.meta.url).href + '")';
  const cast = one.podium ?? (one.star ? [one.star, ...one.winners] : one.winners), set = listed(), i = set.indexOf(one), go = step => { show(set[(i + step + set.length) % set.length]); };
  const turn = (text, step, label) => { const b = act('btn btn-gold hf-turn', text, () => { go(step); element('stage').querySelector('[aria-label="' + label + '"]')?.focus(); }); b.setAttribute('aria-label', label); return b; };
  const podiumModels = () => (cast.length ? el('ol', { class: 'lx-podium hf-cast' + (one.podium ? '' : ' hf-line'), 'aria-label': one.podium ? 'Podium' : 'Winners' }, cast.map((name, n) => figure(name, n + 1, Boolean(one.podium), one.star ? n === 0 : true))) : el('div', { class: 'hf-open' }, [icon(one.icon)]));
  const podiumHeader = () => (el('div', { class: 'gd-tags hf-tags' }, [one.champion ? el('span', { class: 'tag tag-gold', text: 'Reigning champion' }) : null, one.first ? el('span', { class: 'tag tag-red', text: 'First ever' }) : null, one.waiting ? el('span', { class: 'tag tag-plain', text: 'To be decided' }) : null].filter(Boolean)));
  element('stage').replaceChildren(...[el('div', { class: 'mh-shot', 'aria-hidden': 'true' }, [pic]), podiumHeader(),
    podiumModels(),
  el('div', { class: 'hf-text', 'aria-live': 'polite' }, [el('h2', { text: one.event }), one.text ? el('p', { text: one.text }) : null, one.date ? el('p', { class: 'hf-day', text: day(one.date) }) : null].filter(Boolean)), set.length > 1 ? turn('\u2039', -1, 'Previous trophy') : null, set.length > 1 ? turn('\u203a', 1, 'Next trophy') : null].filter(Boolean));
}
function wall() {
  const set = listed(); element('eras').replaceChildren(...ERAS.filter(([key]) => key === 'all' || trophies.some(one => one.era === key)).map(([key, text]) => { const b = act('chip', text, () => { only = key; holder = ''; pick(); element('eras').querySelector('[aria-pressed=true]').focus(); }); b.setAttribute('aria-pressed', String(!holder && key === only)); return b; }), ...(holder ? [(() => { const b = act('chip', holder + ' \u00d7', () => { holder = ''; pick(); }); b.setAttribute('aria-pressed', 'true'); b.setAttribute('aria-label', 'Stop showing only ' + holder); return b; })()] : []));
  element('wall').replaceChildren(...set.map(one => { const names = one.star ? [one.star, ...one.winners] : one.winners, b = act('hf-tile' + (one.waiting ? ' waiting' : ''), '', () => { show(one); element('stage').scrollIntoView({ block: 'center' }); }); b.setAttribute('aria-pressed', String(one === open));
  b.append(icon(one.icon), el('span', { class: 'hf-what' }, [one.champion ? el('span', { class: 'hf-champ', title: 'Reigning champion' }, [el('i'), 'Champion']) : null, el('b', { text: one.event }), el('small', { text: one.waiting ? 'To be decided' : names.join(', ') })].filter(Boolean)), el('span', { class: 'hf-faces', 'aria-hidden': 'true' }, names.slice(0, 3).map(face))); return b; }));
}
function show(one) { open = one; stage(); wall(); history.replaceState(null, '', '#' + encodeURIComponent(one.id)); }
function pick() { const set = listed(); open = set.includes(open) ? open : set.find(one => !one.waiting) ?? set[0]; stage(); wall(); }
function most() {
  const sums = new Map(); for (const one of trophies) for (const name of new Set([...one.winners, ...(one.star ? [one.star] : [])])) { const guild = guildOf(name), key = flat(name), now = sums.get(key) ?? { name: guild?.name ?? name, n: 0 }; now.n++; sums.set(key, now); }
  const rows = [...sums.values()].filter(row => row.n > 1).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)); element('most').parentElement.hidden = !rows.length;
  element('most').replaceChildren(...rows.map(row => { const b = act('hf-who', '', () => { holder = row.name; only = 'all'; pick(); element('stage').scrollIntoView({ block: 'center' }); }); b.append(face(row.name), el('span', { text: row.name }), el('b', { text: row.n + ' trophies' })); return b; }));
}
const COUNTS = [[/record ([\d,]+) players online/i, 'beacon', 'Most players online at once'], [/([\d,]+) verified bug reports/i, 'spider_eye', 'Bugs reported by one player']];
function records(items) {
  const text = items.map(hallDescription).join('\n'), tiles = COUNTS.map(([find, pic, label]) => { const hit = find.exec(text); if (!hit) return null; const node = stat('item/clock_00', hit[1], label); node.querySelector('.tl-slot').replaceWith(icon(pic)); return node; }).filter(Boolean);
  const out = [], rows = hallItems(items, 'Server records');
  for (const item of rows) {
    const halves = hallDescription(item).split(/\.\s+/).map(part => { const at = part.indexOf(':'); return at < 0 ? null : { name: part.slice(0, at), facts: [...part.slice(at + 1).matchAll(/(\d[\d,]*) ([^,.]+)/g)].map(([, n, label]) => [label.trim(), n]) }; }).filter(half => half?.facts.length);
    if (halves.length !== 2) { out.push(el('section', { class: 'panel gd-box' }, [el('h3', { text: item.title }), el('p', { text: hallDescription(item) })])); continue; }
    const [a, b] = halves; out.push(el('section', { class: 'panel gd-box' }, [el('h3', { text: item.title }), el('div', { class: 'gd-duel' }, [el('span', { text: a.name }), el('span'), el('span', { text: b.name }), ...a.facts.flatMap(([label, n]) => { const other = b.facts.find(([name]) => name === label)?.[1] ?? '\u2014', x = Number(n.replace(/,/g, '')), y = Number(other.replace(/,/g, '')); return [el('span', { class: x > y ? 'v win' : 'v', text: n }), el('span', { class: 'k', text: label[0].toUpperCase() + label.slice(1) }), el('span', { class: y > x ? 'v win' : 'v', text: other })]; })])]));
  }
  element('numbers').replaceChildren(...(tiles.length ? [el('div', { class: 'gd-stats' }, tiles)] : []), ...out);
  const honours = hallItems(items, 'Retired honours'); if (honours.length) element('numbers').append(el('section', { class: 'panel gd-box' }, [el('h3', { text: 'You had to be there' }), ...honours.map(item => el('details', { class: 'mk-bell' }, [el('summary', { text: item.title }), el('p', { text: hallDescription(item) })]))]));
}
async function start() {
  try {
    const quiet = kind => api(kind).then(data => data.items ?? []).catch(() => []), [hall, all, roster] = await Promise.all([api('halloffame'), quiet('guilds'), quiet('players')]);
    guilds = new Map(all.map(guild => [flat(guild.name), guild])); players = new Set(roster.map(player => flat(player.name ?? player.title ?? ''))); trophies = read(hall.items); records(hall.items);
    if (!trophies.length) { element('status').textContent = 'No trophies yet.'; return; }
    const follow = () => { const key = decodeURIComponent(location.hash.slice(1)); return trophies.find(one => one.id === key); };
    open = follow() ?? trophies.find(one => one.champion && one.podium) ?? trophies.find(one => one.champion) ?? trophies[0]; element('status').hidden = true; element('hall').hidden = false; stage(); wall(); most(); window.addEventListener('hashchange', () => { const one = follow(); if (one) show(one); });
  } catch { element('status').textContent = 'The Hall of Fame did not load.'; element('status').after(act('btn btn-gold', 'Try again', () => location.reload())); }
}
start();
