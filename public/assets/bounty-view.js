/* Bounties, drawn the way NotBounties draws them in-game: its own poster art, pixel fonts and text positions,
hung edge to edge on the wall, plus its /bounty list menu. Tap a poster to hold it, with the player beside it.
Uses the public export: name, gold, state (open, claimed, expired), description, hunter, expiresAt, and date when it is there. */
import { api, el } from './community-dom.js';
import { act, body, day, head, number, stat } from './page-kit.js';
const $ = name => document.querySelector('[data-bt-' + name + ']'), PAGE = 12, still = matchMedia('(prefers-reduced-motion:reduce)');
let items = [], open = null, filter = 'open', sort = 'gold', find = '', view = 'board', page = 0, size = PAGE, stamp = '', roster = null;
const NOW = { open: 'Open', claimed: 'Claimed', expired: 'Expired' }, prize = item => Number.isFinite(item.gold) ? number(item.gold) : '?';
const SORTS = { gold: ['Highest reward', (a, b) => (b.gold ?? -1) - (a.gold ?? -1)], date: ['Newest', (a, b) => (b.date ?? '').localeCompare(a.date ?? '')], expiresAt: ['Ending soonest', (a, b) => (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9')], name: ['Name', (a, b) => a.name.localeCompare(b.name)] };
const lines = item => [item.state === 'claimed' && item.hunter ? 'Claimed by ' + item.hunter : item.description, item.date ? 'Posted ' + day(item.date) : '', item.expiresAt ? (Date.parse(item.expiresAt) > Date.now() ? 'Ends ' : 'Ended ') + day(item.expiresAt) : ''].filter(Boolean);
const rows = () => items.filter(item => (filter === 'all' || item.state === filter) && item.name.toLowerCase().includes(find)).sort(SORTS[sort][1]);
const file = name => new URL('./bounty/' + name, import.meta.url).href;

/* ---- the poster: a 128 x 128 map. Name sits on line 112 and the reward on line 126, as in BountyPosterProvider ---- */
const fonts = fetch(file('fonts.json')).then(answer => answer.json()).catch(() => null);
/* Colours are Minecraft's own &e and &6, so the plugin can print the same ones. */
const PALE = '#ffff55', DEEP = '#ffaa00';
function write(pen, font, text, y, colour, from = 0) {
  const glyphs = [...text].map(letter => letter === ' ' && !font[' '] ? font['?'].map(() => 0) : font[letter] ?? font['?']), wide = glyphs.reduce((sum, glyph) => sum + glyph.length + 1, 0);
  pen.save(); if (wide > 124) { pen.translate(64, 0); pen.scale(124 / wide, 1); pen.translate(-64, 0); }
  let x = 64 - Math.floor(wide / 2); glyphs.forEach((glyph, at) => { pen.fillStyle = at < from ? DEEP : colour; glyph.forEach((bits, dx) => { for (let dy = 0; bits >> dy; dy++) if (bits >> dy & 1) pen.fillRect(x + dx, y - dy, 1, 1); }); x += glyph.length + 1; });
  pen.restore();
}
function poster(item) {
  const text = el('canvas', { width: 128, height: 128, 'aria-hidden': 'true' }), face = head(item.name); face.className = 'bt-face'; face.removeAttribute('loading');
  fonts.then(font => { if (!font) return; const pen = text.getContext('2d'); write(pen, font.name, item.name, 112, PALE); write(pen, font.reward, 'REWARD: ' + prize(item), 126, PALE, 8); });
  return el('span', { class: 'bt-map' }, [face, text, item.state === 'open' ? null : el('img', { class: 'bt-dead', src: file('dead.png'), alt: '' })].filter(Boolean));
}

/* ---- the big poster ---- */
const facts = new Map();
async function known(item) {
  const key = item.name.toLowerCase(); if (facts.has(key)) return facts.get(key);
  try {
    roster ??= api('players').then(data => new Map(data.items.map(one => [one.name.toLowerCase(), one]))); const player = (await roster).get(key); if (!player) { facts.set(key, null); return null; }
    const answer = await fetch('/api/player-profile?' + new URLSearchParams({ id: player.id }), { signal: AbortSignal.timeout(8000) }), more = answer.ok ? await answer.json() : null;
    facts.set(key, { player, kills: more?.stats?.playerKills, deaths: more?.stats?.deaths, guild: more?.guilds?.[0]?.name }); return facts.get(key);
  } catch { roster = null; return null; }
}
function stage() {
  const item = open, pic = el('i'); pic.style.backgroundImage = 'url("' + new URL('screenshots/slide-06.webp', import.meta.url).href + '")';
  const more = el('div', { class: 'bt-known' }), held = el('div', { class: 'bt-held' }, [poster(item), el('div', { class: 'bt-big' }, [body(item.name, 'bt-player')])]);
  const top = [...items].filter(one => one.state === 'open').sort(SORTS.gold[1])[0] === item;
  $('stage').replaceChildren(el('div', { class: 'mh-shot', 'aria-hidden': 'true' }, [pic]), held, el('div', { class: 'bt-info', 'aria-live': 'polite' }, [
  el('span', { class: 'tag tag-gold', text: top ? 'Most wanted' : item.state === 'open' ? 'Open bounty' : NOW[item.state] }), el('h2', { text: item.name }), el('p', { class: 'bt-gold' }, [el('b', { text: prize(item) }), ' Raw Gold']), ...lines(item).map(text => el('p', { text })), more]));
  known(item).then(info => {
    if (!info || open !== item) return; const bits = [Number.isFinite(info.kills) ? ['item/netherite_sword', number(info.kills), 'Player kills'] : null, Number.isFinite(info.deaths) ? ['item/totem_of_undying', number(info.deaths), 'Deaths'] : null].filter(Boolean);
    more.replaceChildren(...[bits.length ? el('div', { class: 'gd-stats' }, bits.map(one => stat(...one))) : null, info.guild ? el('p', { text: 'Rides with ' + info.guild + '.' }) : null, el('a', { class: 'btn btn-gold', href: 'players.html#' + encodeURIComponent(item.name), text: 'See their profile' })].filter(Boolean));
  });
}
function show(item, jump) {
  open = item; stage(); for (const node of document.querySelectorAll('[data-bt-wall] button,.bt-inv [data-id]')) node.setAttribute('aria-pressed', String(node.dataset.id === item.id));
  if (jump) { history.replaceState(null, '', '#' + encodeURIComponent(item.id)); $('stage').scrollIntoView({ block: 'center', behavior: still.matches ? 'auto' : 'smooth' }); }
}

/* ---- the wall ---- */
function card(item) {
  const node = act('bt-hang', '', () => show(item, true)); node.dataset.id = item.id; node.setAttribute('aria-pressed', String(item === open));
  node.setAttribute('aria-label', 'Wanted: ' + item.name + ', ' + prize(item) + ' Raw Gold' + (item.state === 'open' ? '' : ', ' + NOW[item.state].toLowerCase()));
  node.append(poster(item), el('span', { class: 'bt-tag', 'aria-hidden': 'true' }, [el('b', { text: 'WANTED: ' }), item.name])); return el('li', {}, [node]);
}

/* ---- the /bounty list menu: 45 heads a page, then the button row ---- */
function menu() {
  const set = rows(), last = Math.max(0, Math.ceil(set.length / 45) - 1); page = Math.min(page, last);
  const tip = el('div', { class: 'bt-tip', role: 'status', hidden: '' }), grid = el('div', { class: 'bt-inv' });
  const tell = (node, parts) => { tip.replaceChildren(...parts.map(([cls, text, gold]) => el('span', { class: cls }, [text, gold ? el('span', { class: 'o', text: gold }) : ''].filter(Boolean)))); tip.hidden = false; const box = $('menu').getBoundingClientRect(), at = node.getBoundingClientRect(); tip.style.left = Math.max(0, Math.min(at.left - box.left + 20, box.width - tip.offsetWidth)) + 'px'; tip.style.top = at.bottom - box.top + 6 + 'px'; };
  const cell = (inside, name, parts, run) => { const node = parts ? act('bt-cell', '', () => { tell(node, parts); run?.(); }) : el('span', { class: 'bt-cell' }); if (inside) node.append(inside); if (parts) { node.setAttribute('aria-label', name); node.addEventListener('pointerenter', () => tell(node, parts)); node.addEventListener('focus', () => tell(node, parts)); node.addEventListener('pointerleave', () => { if (matchMedia('(hover:hover)').matches) tip.hidden = true; }); node.addEventListener('blur', () => { tip.hidden = true; }); } return node; };
  const pic = name => el('img', { class: 'px', src: file(name + '.png'), alt: '' }), bar = ['g s', '<                        >'];
  const slots = set.slice(page * 45, page * 45 + 45).map(item => { const node = cell(head(item.name), item.name + ', ' + prize(item) + ' Raw Gold', [['r', '\u2620 ' + item.name + ' \u2620'], bar, ['d', 'Bounty: ', prize(item) + ' Raw Gold'], ...(item.state === 'open' ? [['d i', 'Kill this player to'], ['d i', 'receive this reward']] : [['g', NOW[item.state]]]), bar], () => show(item)); node.dataset.id = item.id; node.setAttribute('aria-pressed', String(item === open)); return node; });
  while (slots.length < 45) slots.push(cell());
  const turn = step => () => { page = Math.max(0, Math.min(last, page + step)); menu(); }, ingame = ['g', 'Use /bounty in-game.'], row = Array.from({ length: 9 }, () => cell(pic('pane')));
  row[0] = cell(pic('arrow'), 'Previous page', [['g', '\u2190 Previous Page']], turn(-1)); row[8] = cell(pic('arrow'), 'Next page', [['g', '\u2192 Next Page']], turn(1)); row[0].classList.add('back');
  row[2] = cell(pic('compass'), 'Settings, in-game only', [['b', 'Settings'], ingame]); row[4] = cell(pic('exit'), 'Exit to the board', [['r', 'Exit']], () => { view = 'board'; views(); }); row[6] = cell(pic('skull'), 'Set bounty, in-game only', [['r', 'Set Bounty'], ingame]);
  grid.append(...slots, ...row); $('menu').replaceChildren(el('p', { class: 'bt-title' }, [el('b', { text: 'Bounties ' }), 'Page ' + (page + 1)]), grid, tip);
}
function views() {
  $('view').replaceChildren(...[['board', 'Bounty board'], ['menu', '/bounty list']].map(([key, text]) => { const node = act('chip', text, () => { view = key; views(); $('view').querySelector('[aria-pressed=true]').focus(); }); node.setAttribute('aria-pressed', String(view === key)); return node; }));
  $('board').hidden = view !== 'board'; $('more').hidden = view !== 'board'; $('menu').hidden = view !== 'menu';
}
function wall() {
  const set = rows(), left = set.length - size;
  $('wall').replaceChildren(...set.slice(0, size).map(card)); $('board').style.setProperty('--n', set.length < 4 ? 3 : Math.min(set.length, size) % 3 && set.length > 6 ? 4 : 3); menu(); $('more').replaceChildren(...(left > 0 ? [act('btn btn-gold', 'Show ' + Math.min(left, PAGE) + ' more', () => { size += PAGE; wall(); })] : []));
  const boardRows = () => (set.length ? set.length + (set.length === 1 ? ' bounty' : ' bounties') + '. Tap one to take a closer look.' : find ? 'No poster for that name here.' : filter === 'open' ? 'Nobody is wanted right now. Use /bounty in-game to change that.' : 'Nothing here yet.');
  $('count').textContent = boardRows();
}
function chips() {
  const keys = ['open', 'claimed', 'expired'].filter(key => key !== 'expired' || items.some(item => item.state === key));
  $('filter').replaceChildren(...[...keys, 'all'].map(key => { const n = key === 'all' ? items.length : items.filter(item => item.state === key).length, node = act('chip', (NOW[key] ?? 'All') + ' ' + n, () => { filter = key; size = PAGE; page = 0; chips(); wall(); $('filter').querySelector('[aria-pressed=true]').focus(); }); node.setAttribute('aria-pressed', String(filter === key)); return node; }));
}
/* Posters are 128 pixels wide, so only show them at sizes where every pixel covers the same number of screen pixels. */
function fit() {
  const phone = innerWidth <= 620, ratio = devicePixelRatio || 1, snap = room => Math.max(1, Math.floor(room * ratio / 128 + .01)) * 128 / ratio;
  const page = $('page').clientWidth; if (!page) return;
  $('page').style.setProperty('--p', snap(phone ? (page - 24) / 2 : innerWidth <= 860 ? 192 : 256) + 'px'); $('page').style.setProperty('--h', snap(phone ? Math.min(210, page - 140) : innerWidth <= 860 ? 192 : 256) + 'px');
}
window.addEventListener('resize', fit);
function draw() {
  const live = items.filter(item => item.state === 'open'), gold = live.map(item => item.gold).filter(Number.isFinite), all = gold.length === live.length, keys = Object.keys(SORTS).filter(key => key === 'gold' || key === 'name' || items.some(item => item[key]));
  $('stats').replaceChildren(stat('item/name_tag', number(live.length), 'Open bounties'), stat('item/raw_gold', all ? number(gold.reduce((sum, n) => sum + n, 0)) : 'Unavailable', 'Raw Gold on offer'), stat('item/gold_ingot', gold.length ? number(Math.max(...gold)) : all ? '0' : 'Unavailable', 'Highest bounty'), stat('item/iron_sword', number(items.filter(item => item.state === 'claimed').length), 'Claimed'));
  if (!keys.includes(sort)) sort = 'gold'; $('sort').replaceChildren(...keys.map(key => el('option', { value: key, text: SORTS[key][0] }))); $('sort').value = sort; chips();
  const featuredBounty = () => (items.find(item => item.id === open?.id) ?? follow() ?? [...live].sort(SORTS.gold[1])[0] ?? items[0] ?? null);
  open = featuredBounty(); $('stage').hidden = !open; if (open) stage(); views(); wall();
}
const follow = () => { const key = decodeURIComponent(location.hash.slice(1)).toLowerCase(); return key ? items.find(item => item.id.toLowerCase() === key) ?? items.find(item => item.name.toLowerCase() === key && item.state === 'open') : undefined; };
function take(data) {
  const next = JSON.stringify(data.items); if (next !== stamp) { stamp = next; items = data.items; draw(); }
  const words = [data.limited ? 'This list may be missing some bounties.' : '', data.stale ? 'The server has not sent an update for a while, so this may be out of date.' : '', data.capturedSnapshot ? 'This is a saved copy, not live.' : ''].filter(Boolean).join(' ');
  $('status').hidden = !words; $('status').textContent = words; $('page').hidden = false; fit();
}
async function start() {
  try { const data = await api('bounties'); if (!Array.isArray(data.items)) throw new Error(); take(data); }
  catch { $('status').replaceChildren('The bounty board did not load. In-game, use /bounty list. ', act('btn btn-dark', 'Try again', () => { $('status').textContent = 'Loading the bounty board...'; start(); })); return; }
  setInterval(() => { if (!document.hidden) api('bounties').then(data => { if (Array.isArray(data.items)) take(data); }).catch(() => { /* keep the last board */ }); }, 60000);
}
$('sort').addEventListener('change', () => { sort = $('sort').value; size = PAGE; page = 0; wall(); });
$('find').addEventListener('input', () => { find = $('find').value.trim().toLowerCase(); size = PAGE; page = 0; wall(); });
window.addEventListener('hashchange', () => { const item = follow(); if (item) show(item, false); });
for (const node of document.querySelectorAll('[data-bt-copy]')) { node.title = 'Copy'; node.addEventListener('click', async () => { try { await navigator.clipboard.writeText(node.dataset.btCopy); node.textContent = 'Copied!'; } catch { return; } setTimeout(() => { node.textContent = node.dataset.btCopy; }, 1400); }); }
start();
