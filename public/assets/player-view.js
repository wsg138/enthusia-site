import { randomEntry } from './page-kit.js';
/* Players: a searchable directory and one page per player (players.html#Name).
Reads the same feeds as before: /api/community/players, /api/player-profile, the market export, guild quests, bounties and matches. */
import { rankTag, hasTag } from './rank-tag.js';
import { api, el, link } from './community-dom.js';
import { act, art, badge, body, day, fullLevel, head, icon, number, slot, stat, tier } from './page-kit.js';
import { matchesOf } from './match-history.js';
import { ownedPlayerStalls } from './player-market-model.js';
import { profileBounties, profileGuildQuests, profileDuelWins } from './player-activity-model.js';
const view = document.querySelector('[data-p-view]'), status = document.querySelector('[data-p-status]');
const SHOTS = [1, 13, 20, 17, 8, 11, 24], PAGE = 12;
const skin = item => /^\w{2,16}$/.test(item.name) ? item.name : item.id;      // Bedrock names need the id
const count = (n, one, many) => number(n) + ' ' + (n === 1 ? one : many);
const words = key => key.split('/').at(-1).split('_').join(' ').replace(/\b\w/g, letter => letter.toUpperCase());
const hours = minutes => minutes >= 60 ? number(Math.floor(minutes / 60)) + 'h' : Math.round(minutes) + 'm';
const FULL = 2 ** 31 - 1;                                                         // the game's counters stop here
const far = cm => (cm >= 100 * 100000 ? number(Math.round(cm / 100000)) + ' km' : cm >= 100000 ? (cm / 100000).toFixed(1) + ' km' : Math.round(cm / 100) + ' m') + (cm >= FULL ? '+' : '');
const hearts = tenths => number(Math.round(tenths / 20)) + (tenths >= FULL ? '+' : '');
const short = n => n >= 1000000 ? (n / 1000000).toFixed(1).replace('.0', '') + 'M' : n >= 100000 ? Math.round(n / 1000) + 'K' : number(n);
function shot(item) {
  let n = 7; for (const c of item.name) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const pic = el('i'); pic.style.backgroundImage = 'url("' + new URL('screenshots/slide-' + String(SHOTS[n % SHOTS.length]).padStart(2, '0') + '.webp', import.meta.url).href + '")';
  return el('div', { class: 'mh-shot', 'aria-hidden': 'true' }, [pic]);
}
/* A strip of buttons, one pressed at a time. */
function strip(cls, label, options, run) {
  const host = el('div', { class: cls, role: 'group', 'aria-label': label });
  host.append(...options.map(([name, pic]) => { const b = act(cls === 'mx-pick' ? '' : 'chip', '', () => { for (const other of host.children) other.setAttribute('aria-pressed', String(other === b)); run(name); }); if (pic) b.append(art(pic)); b.append(name); b.setAttribute('aria-pressed', 'false'); return b; }));
  host.firstElementChild?.setAttribute('aria-pressed', 'true'); return host;
}
/* Rows of [picture, name, value, words]; every bar is measured against the longest. */
function bars(rows) {
  const top = Math.max(...rows.map(row => row[2]), 1);
  return el('ul', { class: 'pp-bars' }, rows.map(([pic, name, value, text]) => { const bar = el('i', { class: 'pp-bar', 'aria-hidden': 'true' }); bar.style.setProperty('--w', Math.max(1, 100 * value / top) + '%'); return el('li', {}, [pic, el('span', { text: name }), el('b', { text: text ?? number(value) }), bar]); }));
}
const box = (title, children) => el('section', { class: 'panel gd-box' }, [el('h3', { text: title }), ...children]);
const none = text => el('p', { class: 'pp-none', text });

/* ---- the tabs ---- */
const SETS = [['mined', 'Mined'], ['crafted', 'Crafted'], ['used', 'Used'], ['mobsDefeated', 'Mobs killed', 'mob:'], ['killedBy', 'Killed by', 'mob:'], ['pickedUp', 'Picked up'], ['dropped', 'Dropped'], ['broken', 'Tools broken']];
function favourites(stats) {
  const sets = SETS.filter(([key]) => stats.categories?.[key]?.top.length); if (!sets.length) return null;
  const list = el('div', { 'aria-live': 'polite' }), show = label => {
    const [key, , kind = ''] = sets.find(set => set[1] === label), set = stats.categories[key];
    list.replaceChildren(bars(set.top.map(([name, n]) => [icon(kind + name), words(name), n])), el('p', { class: 'pp-none', text: 'Top ' + set.top.length + ' of ' + number(set.total) + ' in total' }));
  };
  show(sets[0][1]); return box('Most of all', [strip('mx-found pp-line', 'Show', sets.map(set => [set[1]]), show), list]);
}
function travel(stats) {
  const rows = [['elytra', 'By elytra', stats.flownCm], ['iron_boots', 'Sprinting', stats.sprintedCm], ['leather_boots', 'Walking', stats.walkedCm], ['turtle_helmet', 'Swimming', stats.swumCm]].filter(row => row[2] > 0).sort((a, b) => b[2] - a[2]);
  return rows.length ? box('Getting around', [bars(rows.map(([pic, name, cm]) => [icon(pic), name, cm, far(cm)]))]) : null;
}
/* Two players, side by side. */
const LINES = [['Playtime', d => d.playtime?.activeMinutes, hours], ['Player kills', d => d.stats?.playerKills], ['Deaths', d => d.stats?.deaths], ['Mob kills', d => d.stats?.mobKills], ['Blocks mined', d => d.stats?.categories.mined.total], ['Distance', d => travelled(d.stats), far], ['Advancements', d => d.advancements?.length]];
const travelled = stats => stats ? stats.walkedCm + stats.sprintedCm + stats.flownCm + stats.swumCm : null;
function compare(item, detail, all) {
  const field = el('input', { class: 'field', type: 'search', placeholder: 'Another player', autocomplete: 'off', 'aria-label': 'Compare with another player' }), hits = el('div', { class: 'mx-found' }), out = el('div', { 'aria-live': 'polite' }); let turn = 0;
  const pick = async other => {
    const mine = ++turn; field.value = other.name; hits.replaceChildren(); out.replaceChildren(none('Loading\u2026')); const theirs = await profile(other); if (mine !== turn) return false;
    if (!theirs) { out.replaceChildren(none('No stats for ' + other.name + ' yet.')); return false; }
    const cell = (a, b, text, name) => { const best = a > b && name !== 'Deaths'; return el('span', { class: best ? 'v win' : 'v', text: a === null || a === undefined ? '-' : text(a) }); };
    out.replaceChildren(el('div', { class: 'gd-duel' }, [el('span', {}, [head(skin(item)), item.name]), el('span', { text: 'vs' }), el('a', { href: '#' + encodeURIComponent(other.name) }, [head(skin(other)), other.name]),
    ...LINES.flatMap(([name, read, text = number]) => { const a = read(detail), b = read(theirs); return [cell(a, b, text, name), el('span', { class: 'k', text: name }), cell(b, a, text, name)]; })]));
    return true;
  };
  const look = () => { const found = find(all, field.value).filter(other => other.id !== item.id).slice(0, 5); return found; };
  field.addEventListener('input', () => { const found = look(); hits.replaceChildren(...(found.length ? found.map(other => { const b = act('pp-hit', '', () => pick(other)); b.append(head(skin(other)), other.name); return b; }) : field.value.trim() ? [none('No player by that name.')] : [])); });
  field.addEventListener('keydown', event => { if (event.key === 'Enter' && look()[0]) pick(look()[0]); });
  return box('Compare with', [field, hits, out]);
}
function statsTab(item, detail, all) {
  const stats = detail?.stats; if (!stats) return [none('No lifetime stats for this player yet.')];
  const small = [['item/diamond_sword', stats.mobKills, 'Mob kills'], ['item/iron_sword', stats.damageDealtTenths, 'Hearts of damage dealt', hearts], ['item/iron_chestplate', stats.damageTakenTenths, 'Hearts of damage taken', hearts], ['item/emerald', stats.villagerTrades, 'Villager trades'], ['item/cod', stats.fishCaught, 'Fish caught'], ['item/wheat', stats.animalsBred, 'Animals bred'], ['item/totem_of_undying', stats.raidsWon, 'Raids won'], ['item/rabbit_foot', stats.jumps, 'Jumps'], ['item/clock_00', detail.playtime?.afkMinutes, 'Time AFK', hours]].filter(row => row[1] > 0);
  return [el('div', { class: 'gd-two' }, [favourites(stats), el('div', { class: 'mx' }, [travel(stats), compare(item, detail, all)].filter(Boolean))].filter(Boolean)), small.length ? el('div', { class: 'gd-stats' }, small.map(([pic, n, label, text = short]) => stat(pic, text(n), label))) : null].filter(Boolean);
}
const GROUPS = [['story', 'Minecraft', 'grass_block', 16], ['nether', 'Nether', 'netherrack', 23], ['end', 'The End', 'end_stone', 9], ['adventure', 'Adventure', 'filled_map', 46], ['husbandry', 'Husbandry', 'wheat', 29]];
function goals(item, detail) {
  const rows = detail?.advancements, out = [];
  if (Array.isArray(rows)) out.push(el('div', { class: 'pp-goals' }, GROUPS.map(([key, name, pic, total]) => {
    const got = rows.filter(row => row.key.startsWith(key + '/')), all = Math.max(total, got.length), bar = el('i', { class: 'pp-bar', 'aria-hidden': 'true' }); bar.style.setProperty('--w', 100 * got.length / all + '%');
    return el('details', { class: 'panel pp-goal' }, [el('summary', {}, [icon(pic), el('span', { text: name }), el('b', { text: got.length + ' / ' + all }), bar]), got.length ? el('ul', {}, got.map(row => el('li', { text: row.title ?? words(row.key) }))) : none('None yet.')]);
  })));
  if (item.achievements?.length) out.push(box('Enthusia achievements', [el('ul', { class: 'pp-list' }, item.achievements.map(name => el('li', { text: name })))]));
  return [...(out.length ? out : [none('No advancements recorded for this player yet.')]), link('achievements.html', 'All achievements', 'btn btn-dark')];
}
const guildLink = guild => 'guilds.html#' + encodeURIComponent(guild.id);
function banner(draw, guild) { const node = draw.create(guild.banner, guild.name + ' banner'); node.classList.add('bn'); return node; }
function guildTab(item, guilds) {
  const draw = window.EnthusiaGuildBannerRenderer;
  const cards = guilds.map(guild => el('a', { class: 'gd-pic pp-guild', href: guildLink(guild) }, [guild.banner && draw ? banner(draw, guild) : slot('item/goat_horn'), el('span', {}, [el('b', { class: 'gd-name', text: guild.name }), el('span', { class: 'gd-tags' }, [guild.role ? el('span', { class: 'tag tag-gold', text: guild.role }) : null, guild.level != null ? el('span', { class: 'tag tag-plain', text: 'Level ' + fullLevel(guild) }) : null, badge(tier(guild))].filter(Boolean))])]));
  const quests = el('div', { class: 'mx' });
  if (guilds.length) api('guildquests').then(feed => {
    const found = profileGuildQuests({ ...item, guildsKnown: true, guildMemberships: guilds }, feed)?.quests ?? [];
    if (found.length) quests.append(box('Guild quests this week', [bars(found.slice(0, 6).map(quest => [slot('item/writable_book'), quest.name, quest.percent, quest.count + ' / ' + quest.target]))]));
  }).catch(() => {});
  return [...(cards.length ? cards : [none(item.name + ' is not in a guild.')]), quests, link('guilds.html', 'All guilds', 'btn btn-dark')];
}
let market;
const marketTime = feed => Date.parse(feed.generatedAt ?? feed.updatedAt);
async function marketTab(item) {
  market ??= fetch('https://market-api.enthusia.info/v1/market', { redirect: 'error' }).then(response => { if (!response.ok) throw new Error(); return response.json(); });
  let feed; try { feed = await market; } catch { market = null; return [none('The market did not answer. Try again in a moment.')]; }
  const stalls = ownedPlayerStalls(feed, item), when = marketTime(feed), shops = stalls.reduce((n, stall) => n + stall.shops, 0);
  return [...(stalls.length ? [el('div', { class: 'gd-stats' }, [stat('item/oak_sign', String(stalls.length), stalls.length === 1 ? 'Stall' : 'Stalls'), stat('item/gold_ingot', number(shops), shops === 1 ? 'Shop' : 'Shops')]),
    ...stalls.map(stall => el('a', { class: 'mx-rival pp-stall', href: 'market.html#stall=' + encodeURIComponent(stall.id) }, [slot('item/oak_sign'), el('span', {}, [words(stall.id).replace(/(\D)(\d)/, '$1 $2'), el('small', { text: stall.types.join(', ') || 'No open shops' })]), el('span', { text: count(stall.shops, 'shop', 'shops') })]))] : [none(item.name + ' does not own a stall.')]),
  when && Date.now() - when > 900000 ? none('Market as of ' + day(when) + '.') : null, link('market.html', 'Open the market', 'btn btn-gold')].filter(Boolean);
}
async function matchTab(item) {
  const [found, week] = await Promise.all([matchesOf(item.name).catch(() => null), api('warzone').then(feed => profileDuelWins(item, feed)).catch(() => null)]);
  const matchLink = () => (el('a', { class: 'btn btn-gold', href: found?.nodes.length ? 'matches.html#player=' + encodeURIComponent(item.name) : 'matches.html', text: found?.nodes.length ? 'All their matches' : 'All matches' }));
  return [found?.sample && found.nodes.length ? none('Sample matches, to show the layout. These fights did not happen.') : null, week?.wins ? el('div', { class: 'gd-stats' }, [stat('item/golden_sword', String(week.wins), week.wins === 1 ? 'Duel won this week' : 'Duels won this week')]) : null, ...(found?.nodes.length ? found.nodes : [none(found ? 'No recorded matches for ' + item.name + '.' : 'Match history is unavailable. Try again later.')]),
  matchLink()].filter(Boolean);
}

/* ---- the two views ---- */
const seen = new Map();
function profile(item) {
  if (!seen.has(item.id)) seen.set(item.id, fetch('/api/player-profile?' + new URLSearchParams({ id: item.id }), { signal: AbortSignal.timeout(8000) }).then(response => response.ok ? response.json() : null).catch(() => { seen.delete(item.id); return null; }));
  return seen.get(item.id);
}
function find(all, text) {
  const want = text.trim().toLowerCase(); if (!want) return [];
  const rank = item => { const name = item.name.toLowerCase(); return name === want ? 0 : name.startsWith(want) ? 1 : 2; };
  return all.filter(item => item.name.toLowerCase().includes(want)).sort((a, b) => rank(a) - rank(b));
}
const played = item => Number.isFinite(item.playtime) ? hours(item.playtime * 60) + ' played' : item.rank || 'Player';
let turn = 0;
async function person(item, all) {
  const mine = ++turn;
  const chips = [item.playtimeRank ? ['leaderboards.html#playtime', '#' + number(item.playtimeRank) + ' playtime'] : null, item.balanceRank ? ['leaderboards.html#balance', '#' + number(item.balanceRank) + ' balance'] : null].filter(Boolean);
  const tags = el('div', { class: 'gd-tags' }), since = el('p'), title = el('h2', { class: 'gd-name', tabindex: '-1', text: item.name });
  const copy = act('chip', 'Copy link', async () => { let ok = true; try { await navigator.clipboard.writeText(location.href); } catch { const area = el('textarea', { text: location.href }); document.body.append(area); area.select(); ok = document.execCommand('copy'); area.remove(); } copy.textContent = ok ? 'Copied!' : 'Could not copy'; setTimeout(() => { copy.textContent = 'Copy link'; }, 1600); });
  const rest = el('div', { class: 'mx', 'aria-busy': 'true' }, [none('Loading stats\u2026')]);
  view.replaceChildren(el('div', { class: 'mx-top' }, [el('a', { class: 'chip', href: '#all', text: '\u2039 All players' }), copy]),
  el('article', { class: 'gd-pic mh-feature pp-hero', 'aria-label': item.name + ' profile' }, [shot(item), body(skin(item), 'player-profile-skin'), el('div', {}, [title, tags, since, chips.length ? el('div', { class: 'gd-tags' }, chips.map(([href, text]) => el('a', { class: 'chip', href, text }))) : null].filter(Boolean))]), rest);
  const detail = await profile(item); if (mine !== turn) return;
  const memberships = () => (item.guildsKnown && !item.guildsPartial ? item.guildMemberships : detail?.guilds ?? item.guildMemberships ?? []).map(guild => ({ ...detail?.guilds?.find(other => other.id === guild.id), ...guild }));
  const guilds = memberships();
  const renderTags = () => {
    const ranks = [...new Set([item.rank || detail?.rank, ...(detail?.supporterRanks ?? [])])].filter(rank => rank && rank !== 'Member');
    tags.append(...ranks.map(rank => hasTag(rank) ? el('span', { class: 'rk-chip' }, [rankTag(rank)]) : el('span', { class: 'tag tag-gold', text: rank })), ...guilds.map(guild => el('a', { class: 'tag tag-guild', href: guildLink(guild), text: guild.name })));
    if (detail?.playtime?.firstJoined) since.textContent = 'Playing since ' + day(detail.playtime.firstJoined);
  };
  renderTags();
  const playtime = () => detail?.playtime?.activeMinutes ?? (Number.isFinite(item.playtime) ? item.playtime * 60 : null);
  const stats = detail?.stats, minutes = playtime();
  const statsList = () => [minutes ? ['item/clock_00', hours(minutes), 'Playtime'] : null, item.balance ? ['item/raw_gold', number(item.balance), 'Balance'] : null, stats ? ['item/netherite_sword', number(stats.playerKills), 'Player kills'] : null, stats ? ['item/bone', number(stats.deaths), 'Deaths'] : null, mined() ? ['item/diamond_pickaxe', short(stats.categories.mined.total), 'Blocks mined'] : null, hasDistance() ? ['item/elytra', far(travelled(stats)), 'Travelled'] : null, detail?.advancements ? ['item/enchanted_book', String(detail.advancements.length), 'Advancements'] : null].filter(Boolean);
  const hasDistance = () => stats && travelled(stats);
  const mined = () => stats?.categories?.mined?.total;
  const main = statsList();
  const renderDetails = () => {
    if (main.length % 2 && item.balance && main.length > 6) main.pop();
    const pane = el('div', { class: 'mx' }), panes = new Map([
      ['Stats', () => statsTab(item, detail, all)],
      ['Fights', () => matchTab(item)],
      ['Guild', () => guildTab(item, guilds)],
      ['Market', () => marketTab(item)],
      ['Goals', () => goals(item, detail)]
    ]);
    let tab = 0; const open = async name => { const now = ++tab, render = panes.get(name), made = render(); if (made instanceof Promise) pane.replaceChildren(none('Loading\u2026')); const nodes = await made; if (now === tab) pane.replaceChildren(...nodes); };
    const wanted = el('div', { class: 'mx' });
    rest.removeAttribute('aria-busy'); rest.replaceChildren(...(main.length ? [el('div', { class: 'gd-stats pp-main' }, main.map(row => stat(...row)))] : []), wanted, strip('mx-pick', 'Show', [['Stats', 'item/diamond_pickaxe'], ['Fights', 'item/iron_sword'], ['Guild', 'item/goat_horn'], ['Market', 'item/gold_ingot'], ['Goals', 'item/nether_star']], open), pane,
    ...(item.links?.length ? [el('div', { class: 'gd-tags' }, item.links.map(entry => link(entry.url, entry.label, 'btn btn-dark')))] : []), detail?.capturedAt ? none('Lifetime stats from ' + day(detail.capturedAt) + '.') : '');
    if (!wanted.childNodes.length) wanted.hidden = true;
    open('Stats');
    api('bounties').then(feed => { const open = profileBounties(item, feed) ?? []; if (!open.length) return; const gold = open.reduce((sum, row) => sum + (row.gold ?? 0), 0); wanted.hidden = false; wanted.append(el('a', { class: 'panel pp-wanted', href: 'bounties.html' }, [slot('item/bow'), el('span', { text: 'Wanted: ' + (gold ? number(gold) + ' raw gold on their head' : 'there is an open bounty on ' + item.name) })])); }).catch(() => {});
  };
  renderDetails();
}
function home(all) {
  turn++;
  const field = el('input', { class: 'field', type: 'search', placeholder: 'Minecraft name', autocomplete: 'off' }), top = all[0]; let limit = PAGE, order = 'Most played';
  const grid = el('div', { class: 'pp-grid' }), foot = el('div', { class: 'tl-foot' });
  const sorts = { 'Most played': all, 'Richest': all.filter(item => item.balance).sort((a, b) => b.balance - a.balance), 'Staff': all.filter(item => /^(Founder|Admin|Developer|Moderator|Helper|Builder)$/.test(item.rank)), 'A to Z': [...all].sort((a, b) => a.name.localeCompare(b.name)) };
  const draw = () => {
    const text = field.value.trim(), rows = text ? find(all, text) : sorts[order]; sort.hidden = Boolean(text);
    grid.replaceChildren(...rows.slice(0, limit).map(item => el('a', { class: 'pp-tile', href: '#' + encodeURIComponent(item.name) }, [head(skin(item)), el('b', { text: item.name }), el('small', { text: !text && order === 'Richest' ? number(item.balance) + ' gold' : !text && order === 'Staff' ? item.rank : played(item) })])));
    foot.replaceChildren(el('span', { 'aria-live': 'polite', text: rows.length ? count(rows.length, 'player', 'players') : 'No player by that name.' }), ...(rows.length > limit ? [act('chip', 'Show more', () => { limit += PAGE * 2; draw(); })] : []));
  };
  const sort = strip('mx-found', 'Order', Object.keys(sorts).filter(name => sorts[name].length).map(name => [name]), name => { order = name; limit = PAGE; draw(); });
  field.addEventListener('input', () => { limit = PAGE; draw(); }); field.addEventListener('keydown', event => { const hit = event.key === 'Enter' && find(all, field.value)[0]; if (hit) location.hash = encodeURIComponent(hit.name); });
  draw(); const known = all.filter(item => item.playtime >= 10);
  view.replaceChildren(el('article', { class: 'gd-pic mh-feature pp-hero', 'aria-label': 'Most time played: ' + top.name }, [shot(top), el('span', { class: 'tag tag-gold mh-date', text: 'Most time played' }), body(skin(top), 'player-profile-skin'), el('div', {}, [el('a', { class: 'gd-name', href: '#' + encodeURIComponent(top.name), text: top.name }), el('p', { text: played(top) }), el('div', { class: 'gd-tags' }, [el('a', { class: 'btn btn-gold', href: '#' + encodeURIComponent(top.name), text: 'See their profile' }), known.length > 1 ? act('btn btn-dark', 'Surprise me', () => { location.hash = encodeURIComponent(randomEntry(known).name); }) : null].filter(Boolean))])]),
  el('label', { class: 'f pp-find' }, [el('span', { text: 'Find a player' }), field]), sort, grid, foot,
  el('div', { class: 'tl-next' }, [el('p', {}, [el('b', { text: 'Is one of these you?' }), ' Sign in to manage your account.']), el('div', {}, [el('a', { class: 'btn btn-gold', href: 'account.html', text: 'Your account' })])]));
  return field;
}
api('players').then(data => {
  const all = data.items.filter(item => !item.previewExample).sort((a, b) => (b.playtime ?? -1) - (a.playtime ?? -1)); if (!all.length) throw new Error('No public players yet.');
  const say = text => { status.hidden = !text; status.textContent = text; };
  const show = first => {
    const selectedName = () => {
      let want = location.hash.slice(1); try { want = decodeURIComponent(want); } catch { /* keep it as typed */ } want = want.toLowerCase(); if (want === 'all') want = '';
      return want;
    };
    const want = selectedName();
    const lookup = () => want && all.find(entry => entry.name.toLowerCase() === want || entry.id === want);
    const item = lookup();
    say(want && !item ? 'No public profile for ' + want + '. Try a search below.' : '');
    if (item) person(item, all); else home(all);
    if (!first || item) status.closest('section').scrollIntoView();
    if (!first && item) view.querySelector('h2').focus({ preventScroll: true });
  };
  window.addEventListener('hashchange', () => show(false)); show(true);
}).catch(error => { status.hidden = false; status.textContent = error.message; });
