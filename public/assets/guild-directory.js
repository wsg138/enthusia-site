/* Guilds: top three, banner tiles, one profile at a time, and a side-by-side comparison. */
import { api, el } from './community-dom.js';
import { mergeMarketGuildBanners } from './guild-market-banners.js';
import { timelineDisplayBody } from './timeline-content.js?v=release-details';
import { prestige, statue } from './prestige/statues.js';
import { act, badge, body, day, fullLevel, head, number, slot, stat, tier } from './page-kit.js';
const $ = name => document.querySelector('[data-g-' + name + ']');
const PAGE = 12;
let items = [], limit = PAGE, open = null, moments = null, stamp = null;

const leader = guild => guild.rankGroups?.find(group => group.members.length)?.members[0] ?? null;
/* Its banner, or its leader's face while the banner is not known. */
function banner(guild, large) {
  if (!guild.banner && leader(guild)) { const face = head(leader(guild)); face.classList.add('gd-face'); return el('span', { class: 'bn gd-nobanner' }, [face]); }
  const host = el('span', { class: large ? 'bn lg' : 'bn' }), renderer = window.EnthusiaGuildBannerRenderer;
  if (!renderer) return host;
  const image = guild.banner ? renderer.create(guild.banner, guild.name + ' banner') : renderer.createPlaceholder(guild.name);
  image.style.width = image.style.height = '100%'; image.style.border = '0';
  host.append(image); return host;
}
const people = guild => guild.members === null || guild.members === undefined ? '' : number(guild.members) + (guild.members === 1 ? ' member' : ' members');
function sorted() {
  const key = $('sort').value;
  const experience = guild => guild.totalExperience ?? 0;
  return [...items].sort((a, b) => key === 'name' ? a.name.localeCompare(b.name) : (key === 'level' ? fullLevel(b) - fullLevel(a) || a.name.localeCompare(b.name) : (b[key] ?? -1) - (a[key] ?? -1)) || experience(b) - experience(a));
}
function show(guild, push = true) {
  open = guild?.id ?? null;
  if (push) history.pushState(null, '', guild ? '#' + encodeURIComponent(guild.id) : location.pathname + location.search);
  $('list').hidden = Boolean(guild); $('profile').hidden = !guild;
  if (guild) profile(guild);
}
function visit(guild) { show(guild); $('profile').scrollIntoView(); $('profile').querySelector('h2').focus({ preventScroll: true }); }

function draw() {
  const words = $('search').value.trim().toLowerCase(), ranked = sorted().map((guild, i) => ({ guild, rank: i + 1 }));
  const found = words ? ranked.filter(({ guild }) => [guild.name, guild.tag ?? '', ...(guild.membersList ?? [])].some(text => text.toLowerCase().includes(words))) : ranked;
  const crowned = !words && $('sort').value !== 'name';
  $('top').hidden = !crowned;
  $('top').replaceChildren(...(crowned ? found.slice(0, 3) : []).map(({ guild, rank }) => {
    const card = act('gd-pic', '', () => visit(guild)), detail = $('sort').value === 'bankBalance' ? number(guild.bankBalance ?? 0) + ' Raw Gold' : 'Level ' + fullLevel(guild);
    card.append(...[el('span', { class: 'tag tag-gold gd-rank', text: '#' + rank }), banner(guild), el('span', { class: 'gd-name', text: guild.name }), badge(tier(guild)), el('span', { text: [detail, people(guild)].filter(Boolean).join(' \u2022 ') })].filter(Boolean));
    return card;
  }));
  const rest = crowned ? found.slice(3) : found, shown = rest.slice(0, limit);
  $('tiles').replaceChildren(...shown.map(({ guild, rank }) => {
    const tile = act('gd-tile', '', () => visit(guild)), sort = $('sort').value;
    const note = sort === 'members' ? people(guild) : sort === 'bankBalance' ? number(guild.bankBalance ?? 0) + ' gold' : sort === 'elo' ? (guild.elo ?? 'Unrated') : 'Level ' + fullLevel(guild);
    tile.append(el('i', { text: sort === 'name' ? '' : rank }), banner(guild), el('b', { text: guild.name }), el('small', { text: note })); if (tier(guild)) tile.append(badge(tier(guild), false));
    return tile;
  }));
  $('empty').hidden = found.length > 0;
  $('count').textContent = words ? found.length + (found.length === 1 ? ' guild found' : ' guilds found') : items.length + ' guilds';
  $('more').hidden = shown.length >= rest.length;
}

/* Timeline entries that name this guild. Guilds can be called "Enthusia" or "1", which would match everything. */
const wordCharacter = char => /[\p{L}\p{N}_]/u.test(char ?? '');
function mentionsGuild(text, name) {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const before = text.slice(Math.max(0, at - 2), at);
    const end = at + name.length;
    if (!wordCharacter([...before].pop()) && !wordCharacter([...text.slice(end, end + 2)][0])) return true;
  }
  return false;
}
function searchableGuild(name) {
  return name.length >= 3 && /\p{L}\p{L}/u.test(name) && !/^(enthusia|guild|the|end|spawn|market|server)$/i.test(name);
}
async function story(guild, host) {
  if (!searchableGuild(guild.name)) return;
  try { moments ??= (await api('timeline')).items; } catch { return; }

  const own = moments.filter(item => mentionsGuild(item.title + ' ' + timelineDisplayBody(item.body), guild.name));
  if (!own.length || !host.isConnected) return;
  const ICONS = { guild: 'item/iron_sword', event: 'item/firework_rocket', milestone: 'item/nether_star', update: 'item/writable_book' };
  const box = el('section', { class: 'panel gd-box' }, [el('h3', { text: 'In the history books' }), ...own.slice(0, 5).map(item => el('a', { class: 'gd-moment', href: 'timeline.html#find=' + encodeURIComponent(item.title) }, [
  slot(ICONS[item.category?.toLowerCase()] ?? 'item/cake'), el('span', {}, [el('b', { text: item.title }), el('small', { text: day(item.date) })])]))]);
  if (own.length > 5) box.append(el('a', { href: 'timeline.html#find=' + encodeURIComponent(guild.name), text: 'See all ' + own.length + ' in the Timeline' }));
  host.append(box);
}
function roster(guild) {
  const rosterPanel = () => (el('section', { class: 'panel gd-box' }, [el('h3', { text: 'Members' + (guild.members === null || guild.members === undefined ? '' : ' (' + number(guild.members) + ')') })]));
  const box = rosterPanel();
  const groups = (guild.rankGroups ?? []).filter(group => group.members.length);
  if (!groups.length && guild.membersList?.length) groups.push({ name: 'Members', members: guild.membersList });
  if (!groups.length) box.append(el('p', { text: guild.members === 0 ? 'No members right now.' : 'Member names are not available.' }));
  let left = 16; const late = [];
  for (const group of groups) {
    const rows = group.members.map(name => el('li', {}, [head(name), el('span', { text: name })])), title = el('h4', { text: group.name });
    box.append(title, el('ul', { class: 'gd-heads' }, rows));
    rows.forEach((row, i) => { if (left-- <= 0) { row.hidden = true; late.push(row); if (!i) { title.hidden = true; late.push(title); } } });
  }
  if (late.length) { const more = act('chip', 'Show everyone', () => { late.forEach(node => { node.hidden = false; }); more.remove(); }); box.append(more); }
  return box;
}
function compare(guild) {
  const box = el('section', { class: 'panel gd-box' }), pick = el('select', { class: 'field', 'aria-label': 'Compare ' + guild.name + ' with' }), out = el('div');
  pick.append(el('option', { value: '', text: 'Pick a guild' }), ...[...items].filter(other => other.id !== guild.id).sort((a, b) => fullLevel(b) - fullLevel(a) || a.name.localeCompare(b.name)).map(other => { const option = el('option', { value: other.id, text: other.name }); option.picture = () => banner(other); option.note = 'Level ' + fullLevel(other); return option; }));
  pick.addEventListener('change', () => {
    const other = items.find(item => item.id === pick.value); out.replaceChildren(); if (!other) return;
    const rows = [['Level', 'level'], ['Members', 'members'], ['Guild XP', 'totalExperience'], ['Bank', 'bankBalance'], ['ELO', 'elo'], ['Prestige', 'prestige']].filter(([, key]) => guild[key] || other[key]);
    out.className = 'gd-duel';
    out.append(el('span', {}, [banner(guild), guild.name]), el('span', { text: 'VS' }), el('span', {}, [banner(other), other.name]));
    for (const [label, key] of rows) {
      const read = one => key === 'level' ? fullLevel(one) : one[key] ?? 0, a = read(guild), b = read(other);
      out.append(el('span', { class: a > b ? 'v win' : 'v', text: number(a) }), el('span', { class: 'k', text: label }), el('span', { class: b > a ? 'v win' : 'v', text: number(b) }));
    }
    const older = Date.parse(guild.foundedAt) - Date.parse(other.foundedAt);
    const apart = day(guild.foundedAt) !== day(other.foundedAt);
    const addPlayerStats = () => (out.append(el('span', { class: apart && older < 0 ? 'v win' : 'v', text: day(guild.foundedAt) }), el('span', { class: 'k', text: 'Founded' }), el('span', { class: apart && older > 0 ? 'v win' : 'v', text: day(other.foundedAt) })));
    if (Number.isFinite(older)) addPlayerStats();
  });
  box.append(el('h3', { text: 'Compare' }), pick, out); return box;
}
function profile(guild) {
  const boss = leader(guild), rank = [...items].sort((a, b) => fullLevel(b) - fullLevel(a) || a.name.localeCompare(b.name)).indexOf(guild) + 1;
  const title = el('h2', { class: 'gd-name', tabindex: '-1', text: guild.name }), tags = el('div', { class: 'gd-tags' }, [el('span', { class: 'tag tag-gold', text: '#' + rank + ' by level' })]); if (tier(guild)) tags.append(badge(tier(guild)));
  if (guild.recruiting === true) tags.append(el('span', { class: 'tag tag-good', text: 'Recruiting' }));
  if (guild.peaceful === true) tags.append(el('span', { class: 'tag tag-plain', text: 'Peaceful' }));
  const guildCard = () => (el('article', { class: 'gd-pic gd-hero', 'aria-label': guild.name + ' guild profile' }, [guild.banner || !boss ? banner(guild, true) : null, boss ? body(boss, 'guild-leader') : null,
  el('div', {}, [tags, title, boss ? el('p', { text: 'Led by ' + boss }) : null, guild.description ? el('p', { text: guild.description }) : null])].filter(Boolean)));
  const hero = guildCard();
  /* A prestige guild is shown as its statue in the Hall: same skin, same armour, standing guard. */
  if (tier(guild)) prestige().then(all => { const own = all.find(other => other.id === guild.id), now = hero.querySelector('.player-model') ?? hero.querySelector('img.guild-leader'); if (own?.statue && now && open === guild.id) now.replaceWith(statue(own, 'hall-statue', false)); });
  /* Empty and zero numbers say nothing, so they are left out. */
  const stats = [['item/experience_bottle', fullLevel(guild), 'Level'], ['item/name_tag', guild.members, 'Members'], ['item/raw_gold', guild.bankBalance, 'Raw Gold in the bank'], ['item/enchanted_book', guild.totalExperience, 'Guild XP'], ['item/iron_sword', guild.elo, 'Seasonal ELO'], ['item/firework_rocket', guild.activityScore, 'Activity this week']]
  .filter(([, value]) => value).map(([icon, value, label]) => stat(icon, number(value), label));
  if (guild.foundedAt) stats.push(stat('item/clock_00', day(guild.foundedAt), 'Founded'));
  const side = el('div', { class: 'gd-profile' }, [compare(guild)]);
  $('profile').replaceChildren(act('chip gd-back', '\u2039 All guilds', () => { show(null); $('list').scrollIntoView(); $('search').focus({ preventScroll: true }); }), hero, el('div', { class: 'gd-stats' }, stats), el('div', { class: 'gd-two' }, [roster(guild), side]));
  story(guild, side);
}
function follow() {
  const key = decodeURIComponent(location.hash.slice(1)), guild = items.find(item => item.id === key) ?? items.find(item => item.name.toLowerCase() === key.toLowerCase());
  $('status').hidden = !key || Boolean(guild); if (key && !guild) $('status').textContent = 'That guild is not in the current list.';
  show(guild ?? null, false);
}
function refresh(next) { items = next; draw(); const guild = items.find(item => item.id === open); if (guild && !$('profile').contains(document.activeElement)) profile(guild); }
async function start() {
  try {
    const data = await api('guilds');
    if (!Array.isArray(data.items)) throw new Error('Guild data is unavailable. Try again later.');
    items = data.items; stamp = data.guildRosterSyncAt ?? null;
  } catch (error) { $('list').hidden = true; $('status').hidden = false; $('status').textContent = error.message; return; }
  const available = option => option.value === 'name' || items.some(item => item[option.value]);
  for (const option of [...$('sort').options]) if (!available(option)) option.remove();
  $('search').addEventListener('input', () => { limit = PAGE; draw(); });
  $('sort').addEventListener('change', () => { limit = PAGE; draw(); });
  $('more').addEventListener('click', () => { limit += 24; draw(); });
  draw(); follow();
  window.addEventListener('hashchange', follow); window.addEventListener('popstate', follow);
  if (stamp) window.setInterval(async () => {
    if (document.hidden) return;
    try { const data = await api('guilds'); if (Array.isArray(data.items) && data.guildRosterSyncAt !== stamp) { stamp = data.guildRosterSyncAt; refresh(data.items); } } catch { /* keep the last list */ }
  }, 60000);
  if (items.some(item => !item.banner)) fetch('https://market-api.enthusia.info/v1/market', { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(5000) })
  .then(response => response.ok ? response.json() : null).then(snapshot => { if (snapshot) refresh(mergeMarketGuildBanners(items, snapshot)); }).catch(() => {});
}
start();
