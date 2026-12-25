/* Matches: every duel by day, a page for each player and a page for each match.
Reads /api/community/matches: { items: [{ id, startedAt, durationMs, players: [a, b], winner, map, rules, banned, end, watching, detail? }] }
kit = [a, b]: what each player walked in with, { head, chest, legs, feet: { m, t, c }, hand, off } (see player-model.js).
detail = { step, health: [a, b], ping: [a, b], used: [[second, player, item]], gear: [a, b] }. Matches without it simply show less. */
import { api, el } from './community-dom.js';
import { act, art, body, day, head, potion, slot, stat } from './page-kit.js';
const END = { KILL: 'Killed', DISCONNECT_TIMEOUT: 'Left the fight', DRAW: 'Draw' };
const ITEMS = { mace: ['item/mace', 'Maces'], elytra: ['item/elytra', 'Elytras'], spear: ['item/diamond_spear', 'Spears'], pearl: ['item/ender_pearl', 'Ender pearls'], wind: ['item/wind_charge', 'Wind charges'], chorus: ['item/chorus_fruit', 'Chorus fruit'] };
const MAPS = { 'Flat Arena': 'block/smooth_stone', Forest: 'block/oak_sapling', Desert: 'block/cactus_side' };
/* The wide shot behind a face-off, one for each arena, with an optional winter version for fights from December to February.
Add an arena's own picture here, e.g. Forest: 'screenshots/arena-forest.webp'. */
const SHOTS = { 'Flat Arena (winter)': 'screenshots/duel-arena.webp' }, ANY_SHOT = 'screenshots/duel-arena.webp';
const shotFor = match => ([11, 0, 1].includes(new Date(match.startedAt).getUTCMonth()) && SHOTS[match.map + ' (winter)']) || SHOTS[match.map] || ANY_SHOT;
const shot = match => { const node = el('div', { class: 'mh-shot', 'aria-hidden': 'true' }), pic = el('i'); pic.style.backgroundImage = 'url("' + new URL(shotFor(match), import.meta.url).href + '")'; node.append(pic); return node; };
const POTIONS = { heal: ['#f82423', 'Healing'], strong: ['#ffc700', 'Strength'], swift: ['#33ebff', 'Speed'], fire: ['#ff9900', 'Fire Resistance'] };
const LINE = ['#b3211b', '#1f6fc4'];                         // first and second player, whoever wins
const WORD = { w: 'Win', l: 'Loss', d: 'Draw' }, PAGE = 12;
const time = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's'; };
const clock = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const date = ms => new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const result = (match, name) => match.winner === null ? 'd' : match.winner === name ? 'w' : 'l';
const rival = (match, name) => match.players[match.players[0] === name ? 1 : 0];
const HERE = document.querySelector('[data-m-view]') ? '#' : 'matches.html#';
const to = (kind, value) => HERE + kind + '=' + encodeURIComponent(value);
const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);

function numbers(name, matches) {
  const own = matches.filter(match => match.players.includes(name)), line = own.map(match => result(match, name));   // newest first
  const wins = line.filter(x => x === 'w').length, losses = line.filter(x => x === 'l').length;
  let best = 0, run = 0; line.forEach(x => { run = x === 'w' ? run + 1 : 0; best = Math.max(best, run); });
  const stop = line.findIndex(x => x !== 'w'), fast = own.filter(match => match.winner === name && match.end === 'KILL').map(match => match.durationMs);
  const rivals = new Map(); own.forEach(match => { const r = rivals.get(rival(match, name)) ?? { w: 0, l: 0, d: 0 }; r[result(match, name)]++; rivals.set(rival(match, name), r); });
  return { own, wins, losses, draws: own.length - wins - losses, rate: wins + losses ? Math.round(100 * wins / (wins + losses)) : null, best, now: stop < 0 ? line.length : stop, fast: fast.length ? Math.min(...fast) : null, rivals: [...rivals].sort((a, b) => b[1].w + b[1].l + b[1].d - a[1].w - a[1].l - a[1].d) };
}
/* A match seen by nobody in particular: both players, the winner in gold. */
function bothCard(match) {
  const side = name => el('span', { class: { w: 'won', l: 'lost', d: 'drew' }[result(match, name)] }, [head(name), el('span', { text: name })]);
  return el('a', { class: 'mh-row', href: to('match', match.id), 'aria-label': match.players.join(' vs ') + ', ' + (match.winner ? match.winner + ' won' : 'draw') }, [side(match.players[0]), el('span', { class: 'mid' }, [art(match.winner ? 'item/iron_sword' : 'item/lead')]), side(match.players[1]),
  el('small', { text: [clock(match.startedAt), match.map, time(match.durationMs)].join(' \u2022 ') })]);
}
/* The same match from one player's side. */
function ownCard(match, name, dated) {
  const kind = result(match, name);
  return el('a', { class: 'mx-game ' + kind, href: to('match', match.id) }, [el('b', { text: WORD[kind] }), head(rival(match, name)), el('span', {}, ['vs ' + rival(match, name), el('small', { text: match.map + ' \u2022 ' + (dated ? day(match.startedAt, false) : clock(match.startedAt)) })]), el('span', { class: 'len', text: time(match.durationMs) })]);
}
const form = (name, own, n) => el('div', { class: 'mh-form' }, own.slice(0, n).map(match => { const kind = result(match, name); return el('a', { class: kind, href: to('match', match.id), 'aria-label': WORD[kind] + ' against ' + rival(match, name), text: WORD[kind][0] }); }));
function record(info) {
  const cell = (value, label) => el('div', {}, [el('b', { text: String(value) }), el('small', { text: label })]);
  const fill = el('i'); fill.style.width = (info.rate ?? 0) + '%';
  return el('div', { class: 'panel mx-rec' }, [el('div', { class: 'mx-three' }, [cell(info.wins, 'Wins'), cell(info.losses, 'Losses'), cell(info.rate === null ? '-' : info.rate + '%', 'Win rate')]), el('div', { class: 'mx-bar', 'aria-hidden': 'true' }, [fill])]);
}
function byDay(matches, card, listed) {
  const days = new Map(); matches.forEach(match => { const key = date(match.startedAt); days.set(key, [...(days.get(key) ?? []), match]); });
  return [...days].map(([title, list]) => el('section', { class: 'mx-day' }, [el('h3', { text: title }), el('div', { class: listed }, list.map(card))]));
}
/* A filter strip and the days under it. */
function browser(matches, card, note) {
  let map = 'all', limit = PAGE; const pick = el('div', { class: 'mx-pick', role: 'group', 'aria-label': 'Map' }), days = el('div', { class: 'mx' }), foot = el('div', { class: 'tl-foot' });
  const draw = () => {
    const found = map === 'all' ? matches : matches.filter(match => match.map === map);
    pick.replaceChildren(...['all', ...new Set(matches.map(match => match.map).sort())].map(name => { const b = act('', '', () => { map = name; limit = PAGE; draw(); pick.querySelector('[aria-pressed=true]').focus(); }); b.setAttribute('aria-pressed', String(name === map)); b.append(art(name === 'all' ? 'item/filled_map' : MAPS[name] ?? 'item/filled_map'), name === 'all' ? 'All maps' : name); return b; }));
    days.replaceChildren(...byDay(found.slice(0, limit), card, 'mh-list'));
    foot.replaceChildren(el('span', { 'aria-live': 'polite', text: count(found.length, 'match', 'matches') + (note ?? '') }), ...(found.length > limit ? [act('chip', 'Show more', () => { limit += PAGE * 2; draw(); })] : []));
  };
  draw(); return [pick, days, foot];
}

/* What a player walked in with; older matches only know the gear at the end. */
function kitOf(match, i) {
  if (match.kit?.[i]) return match.kit[i];
  const gear = match.detail?.gear?.[i], name = item => Array.isArray(item) ? item[0] : item; if (!gear) return null;
  const kit = { hand: name(gear.hot[0]), off: name(gear.worn[4]) };
  ['head', 'chest', 'legs', 'feet'].forEach((part, n) => { const key = name(gear.worn[n]) ?? ''; const split = key.lastIndexOf('_'); if (key.startsWith('item/') && split > 5 && ['helmet', 'chestplate', 'leggings', 'boots'].includes(key.slice(split + 1))) kit[part] = { m: key.slice(5, split) }; });
  return kit;
}
/* Losers take it differently from fight to fight, and the same way every time you open that fight. */
const SORE = ['fist', 'slump', 'hurt', 'kneel', 'hands'], sore = match => SORE[[...match.id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % SORE.length];
const duelist = (match, name, cls) => { const img = body(name, 'duelist ' + cls), kit = kitOf(match, match.players.indexOf(name)); if (kit) img.dataset.gear = JSON.stringify(kit); if (cls === 'loser') img.dataset.pose = sore(match); return img; };

/* ---- the three views ---- */
function face(match, link) {
  const side = name => { const won = match.winner === name; return el('div', { class: won ? 'mh-side win' : 'mh-side' }, [el('span', { class: 'tag tag-gold', text: 'Winner' }), duelist(match, name, match.winner === null ? 'even' : won ? 'winner' : 'loser'), el('a', { class: 'gd-name', href: to('player', name), text: name })]); };
  return el('article', { class: 'gd-pic mh-feature', 'aria-label': match.players.join(' vs ') + ', ' + match.map }, [shot(match), el('span', { class: 'tag tag-gold mh-date', text: link ? 'Latest match: ' + match.map : day(match.startedAt) + ', ' + clock(match.startedAt) }),
  el('div', { class: 'mh-face' }, [side(match.players[0]), el('span', { class: 'mh-vs', text: 'VS' }), side(match.players[1])]), link ? el('a', { class: 'btn btn-gold linkto', href: to('match', match.id), text: 'See the match' }) : null].filter(Boolean));
}
function home(all) {
  const search = el('input', { class: 'field', type: 'search', placeholder: 'Player name', autocomplete: 'off' }), found = el('div', { class: 'mx-found', 'aria-live': 'polite' });
  const names = [...new Set(all.flatMap(match => match.players))].sort((a, b) => a.localeCompare(b));
  const hits = () => { const words = search.value.trim().toLowerCase(); return words ? names.filter(name => name.toLowerCase().includes(words)).slice(0, 8) : []; };
  search.addEventListener('input', () => { const list = hits(); found.replaceChildren(...(list.length ? list.map(name => el('a', { href: to('player', name) }, [head(name), name])) : search.value.trim() ? [el('p', { text: 'No matches for that name.' })] : [])); });
  search.addEventListener('keydown', event => { if (event.key === 'Enter' && hits().length) location.hash = 'player=' + encodeURIComponent(hits()[0]); });
  return [face(all[0], true), el('label', { class: 'f tl-find', style: 'display:grid;grid-template-columns:minmax(0,1fr);gap:6px' }, [el('span', { text: 'Find a player' }), search]), found, ...browser(all, bothCard),
  el('div', { class: 'tl-next' }, [el('p', {}, [el('b', { text: 'Want your name here?' }), ' Challenge someone to a Death Duel.']), el('div', {}, [el('a', { class: 'btn btn-gold', href: 'join.html#systems', text: 'How duels work' })])])];
}
function player(name, all) {
  const info = numbers(name, all), panes = el('div', { class: 'mx' });
  const stats = () => [record(info), el('div', { class: 'gd-stats' }, [stat('item/iron_sword', String(info.now), 'Current win streak'), stat('item/nether_star', String(info.best), 'Best win streak'), stat('item/clock_00', time(info.own.reduce((sum, match) => sum + match.durationMs, 0) / info.own.length), 'Average fight'), info.fast ? stat('item/firework_rocket', time(info.fast), 'Fastest win') : null].filter(Boolean)),
  el('section', { class: 'panel gd-box' }, [el('h3', { text: 'Rivals' }), ...info.rivals.slice(0, 5).map(([other, r]) => el('a', { class: 'mx-rival', href: to('player', other) }, [head(other), el('span', {}, [other, el('small', { text: r.w > r.l ? name + ' leads' : r.w < r.l ? other + ' leads' : 'Even' })]), el('span', { text: r.w + ' - ' + r.l })]))])];
  const tabs = el('div', { class: 'mx-found', role: 'group', 'aria-label': 'Show' }), open = which => { tabs.replaceChildren(...['Matches', 'Stats'].map(label => { const b = act('chip', label, () => { open(label); tabs.querySelector('[aria-pressed=true]').focus(); }); b.setAttribute('aria-pressed', String(label === which)); return b; })); panes.replaceChildren(...(which === 'Stats' ? stats() : browser(info.own, match => ownCard(match, name), info.draws ? ', ' + count(info.draws, 'draw', 'draws') : ''))); };
  open('Matches');
  return [el('div', { class: 'mx-top' }, [el('a', { class: 'chip', href: '#all', text: '\u2039 All matches' }), el('a', { class: 'chip', href: 'players.html#' + encodeURIComponent(name), text: 'Player profile' })]),
  el('article', { class: 'gd-pic mx-hero' }, [body(name, 'mx-player'), el('div', {}, [el('h2', { class: 'gd-name', tabindex: '-1', text: name }), el('p', { text: count(info.wins, 'win', 'wins') + ', ' + count(info.losses, 'loss', 'losses') + (info.rate === null ? '' : ' (' + info.rate + '%)') }), form(name, info.own, 6)])]), tabs, panes];
}
function gear(match, i) {
  const kit = match.detail.gear[i], cell = item => {
    if (!item) return el('i');
    const [name, amount = 1, wear] = Array.isArray(item) ? item : [item], box = el('i');
    if (name.startsWith('pot:')) { const [colour, label] = POTIONS[name.slice(4)]; box.title = 'Splash Potion of ' + label; box.append(potion(colour)); }
    else { box.title = name.split('/')[1].replace(/_/g, ' '); box.append(art(name)); }
    if (amount > 1) box.append(el('u', { text: String(amount) }));
    if (wear) { const bar = el('s'); bar.style.setProperty('--w', wear + '%'); box.append(bar); }
    return box;
  };
  const row = list => el('div', { class: 'mx-slots' }, list.map(cell));
  return el('section', { class: 'panel gd-box mx-gear' }, [el('h3', { text: match.players[i] }), el('h4', { text: 'Wearing' }), row(kit.worn), el('h4', { text: 'Inventory' }), row(kit.inv), el('h4', { text: 'Hotbar' }), row(kit.hot)]);
}
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, set, text) => { const node = document.createElementNS(NS, tag); for (const key in set) node.setAttribute(key, set[key]); if (text !== undefined) node.textContent = text; return node; };
const mark = colour => { const i = el('i'); i.style.background = colour; return i; };
function chart(match, title, unit, series, stepSize, used) {
  const { step } = match.detail, last = series[0].length - 1, top = Math.ceil(Math.max(...series.flat()) / stepSize) * stepSize, tall = 190, up = used ? 34 : 10;
  const plot = el('div', { class: 'mx-plot', tabindex: '0', role: 'img', 'aria-label': title + ' during the fight, ' + match.players.join(' and ') + '. Arrow keys read each moment; the table has the numbers.' }), tip = el('div', { class: 'mx-tip' }); tip.hidden = true;
  let wide = 0, at = last, x, hair;
  const stamp = i => { const s = Math.round(i * step); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const draw = () => {
    wide = plot.clientWidth; if (!wide) return; const L = 30, y = v => up + tall - v / top * tall; x = i => L + i / last * (wide - L - 8);
    const root = svg('svg', { height: tall + up + 26, 'aria-hidden': 'true' });
    for (let v = 0; v <= top; v += stepSize) root.append(svg('line', { x1: L, x2: wide - 8, y1: y(v), y2: y(v), stroke: '#ecc873', 'stroke-width': v ? 1 : 2 }), svg('text', { x: L - 8, y: y(v) + 5, 'text-anchor': 'end' }, v));
    const ticks = wide < 420 ? 3 : 5; const addMarker = (n) => (root.append(svg('text', { x: x(last * n / ticks), y: tall + up + 22, 'text-anchor': n === 0 ? 'start' : n === ticks ? 'end' : 'middle' }, stamp(last * n / ticks))));
    for (let n = 0; n <= ticks; n++) addMarker(n);
    series.forEach((line, i) => root.append(svg('path', { d: line.map((v, n) => (n ? 'L' : 'M') + x(n).toFixed(1) + ' ' + y(v).toFixed(1)).join(''), fill: 'none', stroke: LINE[i], 'stroke-width': 2, 'stroke-linejoin': 'round' })));
    let edge = -99; (used ?? []).forEach(([second, who, item]) => { const cx = x(second / step); if (cx - edge < 24) return; edge = cx; const pic = svg('image', { href: art(item).src, x: cx - 9, y: 0, width: 18, height: 18, style: 'image-rendering:pixelated' }); pic.append(svg('title', {}, match.players[who] + ' used one')); root.append(pic, svg('rect', { x: cx - 9, y: 21, width: 18, height: 3, fill: LINE[who] })); });
    hair = svg('g', { visibility: 'hidden' }); hair.append(svg('line', { y1: up, y2: up + tall, stroke: '#3a0d0a', 'stroke-width': 1 }), ...series.map((_, i) => svg('circle', { r: 5, fill: LINE[i], stroke: '#fff8e6', 'stroke-width': 2 }))); root.append(hair);
    hair.y = y; plot.replaceChildren(root, tip); tip.hidden = true;
  };
  const read = i => {
    at = Math.max(0, Math.min(last, i)); const cx = x(at); hair.setAttribute('visibility', 'visible'); hair.children[0].setAttribute('x1', cx); hair.children[0].setAttribute('x2', cx);
    series.forEach((line, n) => { hair.children[n + 1].setAttribute('cx', cx); hair.children[n + 1].setAttribute('cy', hair.y(line[at])); });
    tip.replaceChildren(el('span', { text: stamp(at) }), ...series.map((line, n) => el('span', {}, [mark(LINE[n]), el('b', { text: String(line[at]) }), match.players[n]])));
    tip.hidden = false; tip.style.left = Math.max(0, Math.min(wide - tip.offsetWidth, cx > wide / 2 ? cx - tip.offsetWidth - 12 : cx + 12)) + 'px'; tip.style.top = up + 'px';
  };
  const hide = () => { tip.hidden = true; hair?.setAttribute('visibility', 'hidden'); };
  const follow = event => read(Math.round((event.clientX - plot.getBoundingClientRect().left - 30) / (wide - 38) * last));
  plot.addEventListener('pointermove', follow); plot.addEventListener('pointerdown', follow); plot.addEventListener('pointerleave', hide); plot.addEventListener('blur', hide);
  plot.addEventListener('keydown', event => { const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (move) { event.preventDefault(); read(at + move); } });
  new ResizeObserver(() => { if (plot.clientWidth !== wide) draw(); }).observe(plot);
  const cells = (tag, list) => el('tr', {}, list.map(text => el(tag, { text: String(text) })));
  return el('section', { class: 'panel mx-chart' }, [el('h3', { text: title + ' (' + unit + ')' }), el('div', { class: 'mx-key' }, match.players.map((name, i) => el('span', {}, [mark(LINE[i]), name]))), plot,
  el('details', {}, [el('summary', { text: 'Show as a table' }), el('table', {}, [el('thead', {}, [cells('th', ['Time', ...match.players])]), el('tbody', {}, series[0].map((_, i) => i).filter(i => i % 4 === 0).map(i => cells('td', [stamp(i), series[0][i], series[1][i]])))])])]);
}
function single(match) {
  const copy = act('chip', 'Copy link', async () => { let ok = true; try { await navigator.clipboard.writeText(location.href); } catch { const box = el('textarea', { text: location.href }); document.body.append(box); box.select(); ok = document.execCommand('copy'); box.remove(); } copy.textContent = ok ? 'Copied!' : 'Could not copy'; setTimeout(() => { copy.textContent = 'Copy link'; }, 1600); });
  const { detail } = match;
  const fightSummary = () => (el('div', { class: 'gd-stats' }, [stat(MAPS[match.map] ?? 'item/filled_map', match.map, 'Map'), stat('item/clock_00', time(match.durationMs), 'Length'), stat(match.end === 'KILL' ? 'item/iron_sword' : match.end === 'DRAW' ? 'item/lead' : 'item/barrier', END[match.end] ?? 'Ended', 'How it ended'), stat('item/writable_book', match.rules, 'Building'), match.watching ? stat('item/spyglass', String(match.watching), 'Watching') : null].filter(Boolean)));
  return [el('div', { class: 'mx-top' }, [el('a', { class: 'chip', href: '#all', text: '\u2039 All matches' }), copy]), face(match),
    fightSummary(),
    match.banned?.length ? el('div', { class: 'panel mh-ban' }, [el('b', { text: 'Not allowed' }), ...match.banned.filter(key => ITEMS[key]).map(key => el('span', {}, [slot(ITEMS[key][0]), ITEMS[key][1]]))]) : null,
    detail?.gear ? el('h2', { class: 'mx-h', text: 'Gear at the end' }) : null, detail?.gear ? el('div', { class: 'gd-two' }, [gear(match, 0), gear(match, 1)]) : null,
  detail?.health ? chart(match, 'Health', 'hearts', detail.health, 4, detail.used) : null, detail?.ping ? chart(match, 'Ping', 'ms', detail.ping, Math.max(...detail.ping.flat()) > 100 ? 50 : 25) : null].filter(Boolean);
}
const feed = () => api('matches').catch(() => ({})).then(data => { if (!Array.isArray(data.items)) throw new Error('No duels to show yet. Matches appear here once the server starts sending them.'); data.items.sort((a, b) => b.startedAt - a.startedAt); return data; });

function page() {
  const view = document.querySelector('[data-m-view]'), status = document.querySelector('[data-m-status]');
  const say = text => { status.hidden = !text; status.textContent = text; };
  feed().then(data => {
    const all = data.items; if (!all.length) { say('No matches yet.'); return; }
    const show = first => {
      const [key, raw = ''] = location.hash.slice(1).split('='); let value = raw; try { value = decodeURIComponent(raw); } catch { /* keep it as typed */ }
      const match = key === 'match' && all.find(item => item.id === value), name = key === 'player' && all.flatMap(item => item.players).find(item => item.toLowerCase() === value.toLowerCase());
      const selectedMatch = () => (key === 'match' && !match ? 'That match was not found. ' : key === 'player' && !name ? 'No matches for ' + value + '. ' : '');
      const lost = selectedMatch();
      say(lost + (data.sample ? 'Sample matches, to show the layout. These fights did not happen.' : ''));
      const renderMatch = () => (view.replaceChildren(...(match ? single(match) : name ? player(name, all) : home(all))));
      renderMatch();
      const shouldScroll = () => (!first || match || name);
      if (shouldScroll()) status.closest('section').scrollIntoView();
    };
    window.addEventListener('hashchange', () => show(false)); show(true);
  }).catch(error => say(error.message));
}
/* For a player's profile: their record and latest fights. */
export async function matchesOf(name) {
  const data = await feed(), own = data.items.find(match => match.players.some(player => player.toLowerCase() === name.toLowerCase()))?.players.find(player => player.toLowerCase() === name.toLowerCase());
  if (!own) return { nodes: [] };
  const info = numbers(own, data.items);
  return { sample: data.sample, nodes: [record(info), el('div', { class: 'mh-list' }, info.own.slice(0, 6).map(match => ownCard(match, own, true)))] };
}
if (document.querySelector('[data-m-view]')) page();
