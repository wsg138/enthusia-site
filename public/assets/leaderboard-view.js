/* Leaderboards: one board at a time, its top three standing in a place on the server, and a search across every board.
Boards and their feeds come from site-config.js; reading a feed is left to page-leaderboards.js. */
import { el } from './community-dom.js';
import { act, art, badge, body, head } from './page-kit.js';
const LOOK = {
  'playtime-active-all': { key: 'playtime', icon: 'item/clock_00', shot: 'slide-01', gap: (a, b) => time(a - b) },
  'balance-active-all': { key: 'balance', icon: 'item/raw_gold', shot: 'slide-13', gap: (a, b) => (a - b).toLocaleString('en-US') },
  guilds: { key: 'guilds', icon: 'item/iron_sword', shot: 'slide-20', gap: (a, b) => a - b + (a - b === 1 ? ' level' : ' levels') },
  'donators-all-time': { key: 'donors', icon: 'item/emerald', shot: 'slide-24', thanks: true }       // a thank-you, not a race
};
const PAGE = 10, $ = name => document.querySelector('[data-l-' + name + ']');
const time = minutes => minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
const amount = value => { const spent = /^([\d,]+)h(?: (\d+)m)?$/.exec(value.replace(/\s+/g, ' ')); return spent ? Number(spent[1].replace(/,/g, '')) * 60 + Number(spent[2] ?? 0) : Number.parseFloat(value.replace(/[^\d.]/g, '')); };
const profile = entry => (entry.isGuild ? 'guilds.html#' : 'players.html#') + encodeURIComponent(entry.profileKey);
const boards = (window.ENTHUSIA?.leaderboards?.active ?? []).map(board => ({ ...board, look: LOOK[board.id] ?? { key: board.id, icon: 'item/nether_star', shot: 'slide-01' }, entries: null, failed: false }));
let open = boards[0], limit = PAGE, marked = null;

function banner(entry, cls) {
  const kit = window.EnthusiaGuildBannerRenderer, host = el('span', { class: 'bn ' + cls }), image = (entry.banner && kit.create(entry.banner, entry.name + ' banner')) || kit.createPlaceholder(entry.name);
  image.style.width = image.style.height = '100%'; image.style.border = '0'; host.append(image); return host;
}
const placeholder = () => el('span', { class: 'lx-none' });
function place(entry, rank) {
  const visual = entry.isGuild ? banner(entry, 'podium-visual') : entry.headId ? body(entry.headId, 'podium-visual') : placeholder();
  return el('li', { class: 'lx-place podium-' + rank }, [visual, el('a', { class: 'gd-name', href: profile(entry), text: entry.name }), badge(entry.prestige), el('span', { class: 'lx-value', text: entry.value }), el('span', { class: rank === 1 ? 'lx-block blk-gold' : 'lx-block', 'aria-hidden': 'true', text: String(rank) })].filter(Boolean));
}
function row(entry, rank, board) {
  const mine = amount(entry.value), next = amount(board.entries[rank - 2]?.value ?? ''), top = amount(board.entries[0].value), { gap, thanks } = board.look;
  const entryNotes = () => ([entry.detail, gap && Number.isFinite(next) && Number.isFinite(mine) ? (next > mine ? gap(next, mine) + ' behind #' + (rank - 1) : 'Level with #' + (rank - 1)) : ''].filter(Boolean).join(' \u2022 '));
  const note = entryNotes();
  const playerLink = () => (el('a', { class: 'lx-row', href: profile(entry) }, [el('span', { class: 'slot lx-rank', text: String(rank) }), entry.isGuild ? banner(entry, '') : entry.headId ? head(entry.headId) : placeholder(), el('span', { class: 'lx-who' }, [entry.name, badge(entry.prestige), note ? el('small', { text: note }) : null].filter(Boolean)), el('span', { class: 'lx-value', text: entry.value })]));
  const item = playerLink();
  if (!thanks && top > 0 && Number.isFinite(mine)) { const bar = el('i', { class: 'lx-bar', 'aria-hidden': 'true' }); bar.style.setProperty('--w', Math.max(2, 100 * mine / top) + '%'); item.append(bar); }
  if (entry.name === marked) item.classList.add('found');
  return el('li', {}, [item]);
}
function draw() {
  $('pick').replaceChildren(...boards.map(board => { const b = act('', '', () => { choose(board); $('pick').querySelector('[aria-pressed=true]').focus(); }); b.setAttribute('aria-pressed', String(board === open)); b.append(art(board.look.icon), board.label); return b; }));
  const { entries, failed, look } = open, stage = $('stage'), list = $('list');
  const pic = el('i'); pic.style.backgroundImage = 'url("' + new URL('screenshots/' + look.shot + '.webp', import.meta.url).href + '")';
  const emptyMessage = () => (failed ? 'This leaderboard is unavailable right now.' : !entries ? 'Loading the leaderboard...' : !entries.length ? 'No one is on this leaderboard yet.' : '');
  const podium = entries?.length >= 3, text = emptyMessage();
  stage.replaceChildren(...[el('div', { class: 'mh-shot', 'aria-hidden': 'true' }, [pic]), el('span', { class: 'tag tag-gold mh-date', text: open.summary.replace(/\.$/, '') }),
  podium ? el('ol', { class: 'lx-podium', 'aria-label': 'Top three' }, entries.slice(0, 3).map((entry, i) => place(entry, i + 1))) : null, text ? el('p', { class: 'lx-note', text }) : null, failed ? act('btn btn-gold', 'Try again', () => load(open)) : null].filter(Boolean));
  const rest = (entries ?? []).slice(podium ? 3 : 0), first = podium ? 4 : 1, room = limit - first + 1;
  list.replaceChildren(...rest.slice(0, room).map((entry, i) => row(entry, i + first, open))); list.start = first; list.hidden = !rest.length;
  $('more').hidden = rest.length <= room;
}
function choose(board, push = true) { open = board; limit = PAGE; if (push) { marked = null; history.replaceState(null, '', '#' + board.look.key); } draw(); }
function find() {
  const words = $('search').value.trim().toLowerCase(), names = new Map();
  if (words) for (const board of boards) (board.entries ?? []).forEach((entry, i) => { if (entry.name.toLowerCase().includes(words)) { const key = entry.name.toLowerCase(); names.set(key, [...(names.get(key) ?? []), { board, entry, rank: i + 1 }]); } });
  $('found').replaceChildren(...(!words ? [] : !names.size ? [el('p', { text: 'Not on a leaderboard yet.' })] : [...names.values()].slice(0, 5).map(spots => el('div', { class: 'panel lx-hit' }, [spots[0].entry.isGuild ? banner(spots[0].entry, '') : spots[0].entry.headId ? head(spots[0].entry.headId) : placeholder(), el('span', { text: spots[0].entry.name }),
  ...spots.map(({ board, entry, rank }) => act('chip', '#' + rank + ' ' + board.label, () => { choose(board, false); history.replaceState(null, '', '#' + board.look.key); marked = entry.name; limit = Math.max(PAGE, rank); draw(); (document.querySelector('.lx-row.found') ?? $('stage')).scrollIntoView({ block: 'center' }); }))]))));
}
async function load(board) {
  board.failed = false; if (board === open) draw();
  try {
    const kit = window.EnthusiaBoards, response = await fetch(kit.endpoint(board), { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('unavailable');
    board.entries = kit.entries(await response.json(), board);
    if (board.mode === 'guild') board.entries.sort((a, b) => amount(b.value) - amount(a.value));      // prestige lifts a guild past level 100
  } catch { board.failed = true; board.entries = null; }
  if (board === open) draw(); if ($('search').value) find();
}
function follow() { const board = boards.find(item => item.look.key === location.hash.slice(1)); if (board && board !== open) choose(board, false); }
if (boards.length) {
  follow(); draw(); boards.forEach(load);
  $('search').addEventListener('input', find); $('more').addEventListener('click', () => { limit += PAGE; draw(); }); window.addEventListener('hashchange', follow);
}
