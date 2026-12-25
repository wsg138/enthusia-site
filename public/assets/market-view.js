import { marketRoute } from './market/navigation.js';
/* Market: every item on sale, the map, prices and the top stalls.
Shops come from the market export, names and search rules from market-adapter.js, sales and prices from /api/community/insights.
Links: #item=Diamond, #stall=stall7, #owner=Name, #map, #price-tracker, #stall-week. ?layer=rent opens the map on that layer. */
import { api, el } from './community-dom.js';
import { act, art, body, day, head, icon, number, potion, slot, stat } from './page-kit.js';
import { applyMarketHistory, historyPosition, marketHistoryModel, marketMoverField, marketMovers, marketRankingLoader, marketStallLabel, nearestHistoryIndex } from './market/history-model.js';
import { describeMapPrices, priceVerdict } from './market/exact-prices.js';
import { stallRankings, stopRankings } from './market/stall-rankings.js';
import { selectedMarketStall } from './market/deep-link.js';
import { marketWeekKey } from './market/eastern-week.js';
const view = document.querySelector('[data-mk-view]'), status = document.querySelector('[data-mk-status]'), tabs = document.querySelector('[data-mk-tabs]');
const kit = window.EnthusiaMarketAdapter, SAMPLE = document.documentElement.hasAttribute('data-preview-root'), PAGE = 24;
const link = (kind, value) => '#' + kind + '=' + encodeURIComponent(value);
const count = (n, one, many) => number(n) + ' ' + (n === 1 ? one : many);
const words = key => key.toLowerCase().split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ').replace(/ (Of|The|And) /g, part => part.toLowerCase());
const gold = n => n >= 100 ? Math.round(n).toLocaleString('en-US') : n >= 0.01 ? String(Number(n.toFixed(2))) : 'under 0.01';
const coin = text => el('span', { class: 'mk-gold' }, [art('item/raw_gold'), text]);
const none = text => el('p', { class: 'pp-none', text });
const label = stall => marketStallLabel(stall.id);
/* How a shop compares with what players really paid, from completed sales. */
const verdictOf = shop => { const average = sales?.items.find(entry => same(entry.name, words(shop.sellItem.material)))?.price; return average ? priceVerdict(shop, average) : null; };
let feed = null, sales = null, map = null, wire = { state: 'connecting' }, onFeed = null;

/* ---- reading a shop ---- */
const clean = text => kit.stripMinecraftFormatting(text ?? '');
const same = (a, b) => a.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.toLowerCase().replace(/[^a-z0-9]+/g, '');
function inside(item) {
  const sum = new Map(); for (const { item: thing } of item.metadata?.container?.contents ?? []) { const name = naming(thing).title; sum.set(name, (sum.get(name) ?? 0) + thing.amount); }
  return [...sum].sort((a, b) => b[1] - a[1]);
}
function itemSpells(data) {
  return [...(data.storedEnchantments ?? []), ...(data.enchantments ?? [])].map(kit.enchantmentDisplay);
}
function packedTitle(data, packed) {
  const type = data.container.type === 'SHULKER' ? 'Box of ' : 'Bundle of ';
  return type + packed[0][0] + (packed.length > 1 ? ' + ' + (packed.length - 1) + ' more' : '');
}
function displayName(data,item) { return clean(data.customName) || clean(item.displayName); }
function customLabel(given,plain) {return given && !same(given,plain);}
function naming(item) {
  const plain = words(item.material), data = item.metadata ?? {}, given = displayName(data,item), spells = itemSpells(data);
  const title = specialTitle(item, data, spells);
  if (title) return { title, kind: plain, spells };

  const packed = data.container ? inside(item) : [], custom = customLabel(given, plain);
  if (packed.length && !custom) return { title: packedTitle(data, packed), kind: plain, spells };
  return custom && !same(given, plain.replace(/(.+) Block$/, 'Block of $1')) ? { title: given, kind: plain, spells } : { title: plain, kind: '', spells };
}
function specialTitle(item, data, spells) {
  if (item.material === 'ENCHANTED_BOOK' && spells.length) return spells.slice(0, 2).join(' + ') + (spells.length > 2 ? ' + ' + (spells.length - 2) + ' more' : '');
  if (data.potion?.basePotion && !clean(data.customName)) return words(data.potion.basePotion.replace(/^minecraft:/, '').replace(/ /g, '_')).replace(/^Strong (.+)/, '$1 II').replace(/^Long (.+)/, '$1 (long)');
  if (data.writtenBook?.title) return clean(data.writtenBook.title);
  return '';
}
function picture(item) {
  const colour = item.metadata?.potion?.color, kind = { POTION: 'potion', SPLASH_POTION: 'splash', LINGERING_POTION: 'lingering' }[item.material];
  if (colour && kind) { const node = el('span', { class: 'slot tl-slot', 'aria-hidden': 'true' }); node.append(potion(colour, kind)); return node; }
  return icon(item.material.toLowerCase());
}
const KINDS = [['All', null, 'item/gold_ingot'], ['Gear', /_(SWORD|PICKAXE|AXE|SHOVEL|HOE|SPEAR|HELMET|CHESTPLATE|LEGGINGS|BOOTS|HORSE_ARMOR)$|^(BOW|CROSSBOW|TRIDENT|MACE|SHIELD|ELYTRA|FISHING_ROD|SHEARS|BRUSH|SADDLE|ARROW|TIPPED_ARROW|SPECTRAL_ARROW)$/, 'item/diamond_chestplate'], ['Books', /BOOK/, 'item/enchanted_book'], ['Potions', /POTION|OMINOUS_BOTTLE|EXPERIENCE_BOTTLE/, 'item/experience_bottle'],
['Shulkers', /SHULKER_BOX|BUNDLE/, 'item/shulker_shell'], ['Food', /^(COOKED|GOLDEN_APPLE|ENCHANTED_GOLDEN|GOLDEN_CARROT|BREAD|APPLE|CAKE|COOKIE|PUMPKIN_PIE|MELON_SLICE|HONEY_BOTTLE|DRIED_KELP|CARROT|POTATO|BAKED|SWEET_BERRIES|GLOW_BERRIES|MUSHROOM_STEW|BEETROOT|RABBIT_STEW)/, 'item/golden_carrot'], ['Maps', /MAP/, 'item/filled_map']];
function readOffer(stall, shop) {
  const item = shop.sellItem, name = naming(item); if (shop.direction !== 'TRADE') shop.costItem = { material: 'RAW_GOLD', displayName: 'Raw Gold', amount: 1, metadata: {} };
  return { shop, stall, item, ...name, key: name.title.toLowerCase(), left: shop.stockCount ?? null, open: shop.stockCount == null || shop.stockCount > 0, each: shop.direction !== 'TRADE' && shop.sellAmount > 0 ? shop.costAmount / shop.sellAmount : null };
}
function groupOffers(offers) {
  const groups = new Map(); for (const offer of offers) { const id = offer.item.material + '|' + offer.key; if (!groups.has(id)) groups.set(id, { id, title: offer.title, kind: offer.kind, item: offer.item, offers: [] }); groups.get(id).offers.push(offer); }
  for (const group of groups.values()) { group.offers.sort((a, b) => b.open - a.open || (a.shop.direction === 'BUY') - (b.shop.direction === 'BUY') || (a.each ?? 1000000000) - (b.each ?? 1000000000)); group.live = group.offers.filter(offer => offer.open); group.best = group.live.find(offer => offer.shop.direction === 'SELL') ?? null; }
  return [...groups.values()];
}
function read(data) {
  if (!Array.isArray(data?.stalls)) throw new Error('The market did not answer. Try again in a moment.');
  const when = Date.parse(data.generatedAt ?? data.updatedAt), offers = [];
  for (const stall of data.stalls) for (const shop of stall.shops ?? []) {
    offers.push(readOffer(stall, shop));
  }
  return { stalls: data.stalls, byId: new Map(data.stalls.map(stall => [stall.id, stall])), offers, groups: groupOffers(offers), when, late: !when || Date.now() - when > 900000 };
}
/* A saved copy is read as of the day it was saved, so rent is not shown as months overdue. */
const clock = () => Date.now() - feed.when > (24 * 60 * 60 * 1000) ? feed.when : Date.now();
function rent(stall) {
  if (stall.unknown) return null;
  const ownershipStatus = () => (stall.stallState ?? (stall.owner.type === 'NONE' ? 'UNOWNED' : 'OWNED'));
  const state = ownershipStatus(), left = time => { const h = (Date.parse(time) - clock()) / 3600000; return !Number.isFinite(h) ? null : h <= 0 ? 'now' : h < 48 ? 'in ' + Math.ceil(h) + 'h' : 'in ' + Math.floor(h / 24) + ' days'; };
  if (state === 'UNOWNED') return ['For rent', 'tag-gold']; if (/AUCTION/.test(state)) return ['Up for auction', 'tag-gold'];
  if (state === 'GRACE') return [left(stall.graceEndsAt) ? 'Overdue, grace ends ' + left(stall.graceEndsAt) : 'Rent overdue', 'tag-red'];
  const due = left(stall.nextRentAt); return due ? ['Rent due ' + due, 'tag-plain'] : null;
}
const owned = stall => stall.owner.type !== 'NONE';
function face(stall, large) {
  const { owner } = stall, draw = window.EnthusiaGuildBannerRenderer;
  if (owner.type === 'NONE') return slot('item/oak_sign');
  if (owner.type === 'GUILD') { const node = owner.avatar?.banner ? draw.create(owner.avatar.banner, owner.name + ' banner') : draw.createPlaceholder(owner.name); node.classList.add('bn'); return node; }
  return large ? body(owner.name, 'player-profile-skin') : head(owner.name);
}
const place = at => [at.x, at.y, at.z].every(Number.isFinite) ? [at.x, at.y, at.z].map(Math.round).join(' ') : '';
function copier(cls, text, value) { const b = act(cls, text, async () => { let ok = true; try { await navigator.clipboard.writeText(value); } catch { const area = el('textarea', { text: value }); document.body.append(area); area.select(); ok = document.execCommand('copy'); area.remove(); } b.textContent = ok ? 'Copied!' : 'Could not copy'; setTimeout(() => { b.textContent = text; }, 1600); }); return b; }

/* ---- pieces ---- */
/* One shop: closed it is a line, open it shows what you get and where to go. */
function offerRow(offer, own) {
  const { shop, stall, item } = offer, buying = shop.direction === 'BUY', trade = shop.direction === 'TRADE', verdict = verdictOf(shop);
  const price = trade ? el('b', { text: shop.costAmount + ' ' + naming(shop.costItem).title }) : el('b', {}, [coin(number(shop.costAmount))]);
  const amount = shop.sellAmount > 1 ? kit.formatTransactionQuantity(shop.sellAmount, shop.direction, 'sellItem') : '1';
  const offerNotes = () => ([own ? offer.kind : label(stall), offer.open ? (offer.left === null ? '' : number(offer.left) + (buying ? ' wanted' : ' left')) : 'Sold out'].filter(Boolean).join(' \u2022 '));
  const line = offerNotes();
  const row = el('details', { class: 'mk-offer' + (offer.open ? '' : ' out') }, [el('summary', {}, [own ? picture(item) : face(stall), el('span', {}, [own ? offer.title : stall.owner.name, el('small', { text: line })]), el('span', { class: 'mk-price' }, [price, el('small', { text: (buying ? 'pays for ' : 'for ') + amount })])])]);
  row.addEventListener('toggle', () => {
    if (!row.open || row.children.length > 1) return;
    const shopOwner = () => (shop.owner?.name && shop.owner.name !== stall.owner.name ? 'Run by ' + shop.owner.name : '');
    const unitPrice = () => (shop.sellAmount > 1 && offer.each !== null ? gold(offer.each) + ' Raw Gold each' : '');
    const comparison = () => (verdict ? verdict.label + ': ' + (verdict.p > 0 ? '+' : '') + Math.round(verdict.p) + '% against the average' + (SAMPLE ? ' (sample average)' : '') : '');
    const things = item.metadata?.container?.contents ?? [], facts = [buying ? 'This shop buys from you.' : '', unitPrice(), comparison(), shop.availableTrades > 0 ? count(shop.availableTrades, 'trade', 'trades') + ' possible' : '', shopOwner()].filter(Boolean);
    const offerDetails = () => (el('div', { class: 'mk-more' }, [facts.length ? el('p', { text: facts.join(' \u2022 ') }) : null, offer.spells.length ? el('p', { class: 'mk-spells' }, offer.spells.map(text => el('span', { text }))) : null,
    trade ? el('p', { class: 'mk-swap' }, [picture(item), el('span', { text: 'You get ' + amount + ' ' + offer.title }), picture(shop.costItem), el('span', { text: 'You give ' + shop.costAmount + ' ' + naming(shop.costItem).title })]) : null].filter(Boolean)));
    const box = offerDetails();
    if (things.length) {
      const cells = Array.from({ length: Math.max(27, ...things.map(thing => (thing.slot ?? 0) + 1)) }, () => el('i')), note = el('p', { class: 'mk-note', 'aria-live': 'polite', text: inside(item).slice(0, 3).map(([name, n]) => number(n) + ' ' + name).join(', ') });
      things.forEach((thing, i) => { const cell = el('button', { type: 'button', 'aria-label': thing.item.amount + ' ' + naming(thing.item).title }), pic = picture(thing.item).firstChild; const tell = () => { const name = naming(thing.item); note.textContent = thing.item.amount + ' ' + [name.title, name.kind, ...(name.kind === 'Enchanted Book' ? [] : name.spells), ...(thing.item.metadata?.container ? ['holds ' + inside(thing.item).map(([held, n]) => n + ' ' + held).join(', ')] : [])].filter(Boolean).join(' \u2022 '); }; cell.append(pic); if (thing.item.amount > 1) cell.append(el('u', { text: String(thing.item.amount) })); cell.addEventListener('click', tell); cell.addEventListener('pointerenter', tell); cells[thing.slot ?? i] = cell; });
      box.append(el('div', { class: 'mx-slots mk-box' }, cells), note);
    }
    const spot = shop.interaction ? place(shop.interaction) : '';
    const addLinks = () => (box.append(el('div', { class: 'gd-tags' }, [own ? el('a', { class: 'chip', href: link('item', offer.title), text: 'Compare shops' }) : el('a', { class: 'chip', href: link('stall', stall.id), text: 'See the stall' }), own ? null : el('a', { class: 'chip', href: link('map', stall.id), text: 'Show on the map' }), spot ? copier('chip', 'Copy ' + spot, spot) : null].filter(Boolean))));
    addLinks();
    row.append(box);
  });
  return row;
}
function tile(group, note) {
  const best = group.best, wanted = !best && group.live[0];
  const tilePrice = () => (el('small', {}, note ? [note] : best ? [best.shop.direction === 'SELL' && best.shop.sellAmount > 1 ? best.shop.sellAmount + ' for ' : '', coin(number(best.shop.costAmount))] : [wanted ? 'Wanted' : 'Sold out']));
  return el('a', { class: 'mk-tile' + (group.live.length ? '' : ' out'), href: link('item', group.title) }, [picture(group.item), el('b', { text: group.title }), group.kind && !group.title.startsWith('Box of') && group.kind !== 'Enchanted Book' ? el('em', { text: group.kind }) : null, tilePrice(), group.offers.length > 1 ? el('i', { text: '\u00d7' + group.offers.length }) : null].filter(Boolean));
}
function stallCard(stall) {
  const state = rent(stall), all = stall.shops?.length ?? 0, live = (stall.shops ?? []).filter(shop => shop.stockCount == null || shop.stockCount > 0).length;
  return el('a', { class: 'pp-tile mk-stall', href: link('stall', stall.id) }, [face(stall), el('b', { text: owned(stall) ? stall.owner.name : label(stall) }), el('small', { text: owned(stall) ? label(stall) + ' \u2022 ' + (all ? live + ' of ' + count(all, 'shop', 'shops') + ' in stock' : 'No shops') : stall.unknown ? 'Tap for its location' : state?.[0] ?? 'Free' })]);
}
/* A grid that shows a page at a time. */
function paged(rows, make, cls, one, many, size = PAGE) {
  const grid = el('div', { class: cls }), foot = el('div', { class: 'tl-foot' }); let limit = size;
  const draw = () => { grid.replaceChildren(...rows.slice(0, limit).map(make)); foot.replaceChildren(el('span', { 'aria-live': 'polite', text: count(rows.length, one, many) }), ...(rows.length > limit ? [act('chip', 'Show more', () => { limit += size * 2; draw(); })] : [])); };
  draw(); return [grid, foot];
}
function strip(cls, name, options, picked, run) {
  const host = el('div', { class: cls, role: 'group', 'aria-label': name });
  host.append(...options.map(([text, pic]) => { const b = act('chip', '', () => { for (const other of host.children) other.setAttribute('aria-pressed', String(other === b)); run(text); }); if (pic) b.append(art(pic)); b.append(text); b.setAttribute('aria-pressed', String(text === picked)); return b; })); return host;
}
const backdrop = name => { const pic = el('i'); pic.style.backgroundImage = 'url("' + new URL('screenshots/' + name + '.webp', import.meta.url).href + '")'; return el('div', { class: 'mh-shot', 'aria-hidden': 'true' }, [pic]); };

/* ---- shops ---- */
let kind = 'All', sort = 'Most shops', query = '';
function hunt(text) {
  const spec = kit.querySpec(text), want = spec.normalized, out = [];
  const fits = item => spec.exactMaterial ? item.material === spec.exactMaterial : spec.category ? spec.category.matches(item.material) : kit.itemTerms(item).some(term => term.includes(want));
  const matchesItem = (group, name) => (fits(group.item) || name.includes(want) || group.kind.toLowerCase().includes(want));
  const addMatch = (group, name, held, taken) => (out.push({ group, held, taken, rank: (group.live.length ? 0 : 4) + (held || taken ? 3 : name === want ? 0 : name.startsWith(want) ? 1 : 2) }));
  for (const group of feed.groups) {
    const name = group.title.toLowerCase(), direct = matchesItem(group, name), held = !direct && group.offers.some(offer => (offer.item.metadata?.container?.contents ?? []).some(thing => fits(thing.item) || (thing.item.metadata?.container?.contents ?? []).some(deep => fits(deep.item)))), taken = !direct && !held && group.offers.some(offer => offer.shop.direction === 'TRADE' && fits(offer.shop.costItem));
    if (direct || held || taken) addMatch(group, name, held, taken);
  }
  return out.sort((a, b) => a.rank - b.rank || b.group.live.length - a.group.live.length);
}
function shops() {
  const field = el('input', { class: 'field', type: 'search', placeholder: 'Try diamond, mending or rocket', autocomplete: 'off', value: query }), out = el('div', { class: 'mx' }), picks = el('div', { class: 'mx' });
  const live = feed.offers.filter(offer => offer.open), popular = [...feed.groups].filter(group => group.best && !group.kind).sort((a, b) => b.live.length - a.live.length);
  const draw = () => {
    query = field.value.trim(); picks.hidden = Boolean(query);
    if (query) { const found = hunt(query); out.replaceChildren(...(found.length ? paged(found, ({ group, held, taken }) => tile(group, held ? 'Inside' : taken ? 'Takes this' : ''), 'mk-grid', 'item found', 'items found') : [none('Nobody sells that right now.')])); return; }
    const match = KINDS.find(entry => entry[0] === kind)[1], rows = feed.groups.filter(group => group.live.length && (!match || match.test(group.item.material)));
    rows.sort(sort === 'A to Z' ? (a, b) => a.title.localeCompare(b.title) : sort === 'Cheapest' ? (a, b) => (a.best?.each ?? 1000000000) - (b.best?.each ?? 1000000000) : (a, b) => b.live.length - a.live.length || a.title.localeCompare(b.title));
    out.replaceChildren(...paged(rows, group => tile(group), 'mk-grid', 'item on sale', 'items on sale'));
  };
  picks.append(strip('mx-pick mk-kinds', 'Kind of item', KINDS.filter(([, match]) => !match || feed.groups.some(group => group.live.length && match.test(group.item.material))).map(([name, , pic]) => [name, pic]), kind, name => { kind = name; draw(); }), strip('mx-found', 'Order', [['Most shops'], ['Cheapest'], ['A to Z']], sort, name => { sort = name; draw(); }));
  picks.querySelectorAll('.mk-kinds .chip').forEach(b => b.classList.remove('chip'));
  field.addEventListener('input', draw); draw();
  return [el('article', { class: 'gd-pic mh-feature mk-front' }, [backdrop('slide-13'), el('h2', { class: 'gd-name', text: 'What are you looking for?' }), el('label', { class: 'mk-search' }, [el('span', { class: 'mk-hide', text: 'Search items' }), field]), el('div', { class: 'mk-quick' }, popular.slice(0, 6).map(group => el('a', { href: link('item', group.title), 'aria-label': group.title, title: group.title }, [picture(group.item)]))),
  el('p', { text: count(live.length, 'shop', 'shops') + ' open at ' + count(new Set(live.map(offer => offer.stall.id)).size, 'stall', 'stalls') })]), picks, out];
}
function itemPage(want) {
  const text = want.toLowerCase(), groups = feed.groups.filter(group => group.title.toLowerCase() === text || group.item.material.toLowerCase() === text.replace(/ /g, '_')), group = groups.find(entry => entry.title.toLowerCase() === text) ?? groups[0];
  if (!group) return null;
  const offers = groups.filter(entry => entry.title === group.title).flatMap(entry => entry.offers), live = offers.filter(offer => offer.open), holders = hunt(group.title).filter(entry => entry.held && entry.group.live.length).map(entry => entry.group), tracked = sales?.items.find(entry => same(entry.name, group.title));
  const lots = [...live].filter(offer => offer.each !== null && offer.shop.direction === 'SELL').sort((a, b) => a.each - b.each)[0];
  const itemHeader = () => (el('div', { class: 'gd-stats' }, [lots ? stat('item/raw_gold', gold(lots.each), group.item.metadata?.container || lots.shop.sellAmount === 1 ? 'Cheapest, in Raw Gold' : 'Cheapest each, in Raw Gold') : null, stat('item/oak_sign', number(live.length), live.length === 1 ? 'Shop open' : 'Shops open'), tracked && !SAMPLE ? stat('item/clock_00', gold(tracked.price), 'Average price, 30 days') : null].filter(Boolean)));
  return [el('div', { class: 'mx-top' }, [el('a', { class: 'chip', href: '#shops', text: '\u2039 All items' }), copier('chip', 'Copy link', location.href)]),
    el('article', { class: 'panel mk-head' }, [picture(group.item), el('div', {}, [el('h2', { tabindex: '-1', text: group.title }), group.kind ? el('p', { text: group.kind }) : null].filter(Boolean))]),
    itemHeader(),
    tracked ? pricePanel(tracked) : null,
  ...paged([...live, ...offers.filter(offer => !offer.open)], offer => offerRow(offer, false), 'mk-offers', 'shop', 'shops', 10), ...(holders.length ? [el('h3', { class: 'mx-h', text: 'Also inside' }), ...paged(holders, entry => tile(entry), 'mk-grid', 'box or bundle', 'boxes and bundles', 12)] : [])].filter(Boolean);
}

/* ---- stalls and the map ---- */
const floorOf = stall => { const building = map.byStall.get(stall.id), floor = building?.floors.length > 1 && building.floors.find(entry => entry.stallIds.includes(stall.id)); return floor ? floor.name : ''; };
function stallPage(stall) {
  const state = rent(stall), own = feed.offers.filter(offer => offer.stall === stall), spot = place(stall.location ?? {}), { owner } = stall, earned = sales?.stallTotals?.[stall.id];
  const who = owner.type === 'PLAYER' ? 'players.html#' : owner.type === 'GUILD' ? 'guilds.html#' : '';
  const stallStatus = () => (stall.unknown ? [none('Live shops are unavailable right now. These coordinates lead to its sign.')] : own.length ? paged([...own].sort((a, b) => b.open - a.open || a.title.localeCompare(b.title)), offer => offerRow(offer, true), 'mk-offers', 'shop', 'shops', 12) : [none(owned(stall) ? 'Nothing on sale here right now.' : 'This stall is free. Visit it in game to rent it.')]);
  const stallActions = () => (el('div', { class: 'gd-stats' }, [stall.unknown ? null : stat('item/oak_sign', number(own.filter(offer => offer.open).length) + (own.some(offer => !offer.open) ? ' of ' + own.length : ''), 'Shops in stock'), earned ? stat('item/raw_gold', number(Math.round(earned)), 'Raw Gold this week') : null, stall.ownerSince && owned(stall) ? stat('item/clock_00', day(stall.ownerSince), 'Owner since') : null].filter(Boolean)));
  const stallHeader = () => (el('article', { class: 'gd-pic mh-feature pp-hero mk-owner', 'aria-label': label(stall) }, [backdrop('slide-13'), face(stall, true), el('div', {}, [el('h2', { class: 'gd-name', tabindex: '-1', text: owned(stall) ? owner.name : label(stall) }), el('div', { class: 'gd-tags' }, [owned(stall) ? el('span', { class: 'tag tag-gold', text: label(stall) }) : null, state ? el('span', { class: 'tag ' + state[1], text: state[0] }) : null, floorOf(stall) ? el('span', { class: 'tag tag-plain', text: floorOf(stall) }) : null].filter(Boolean)),
  el('div', { class: 'gd-tags' }, [map.byStall.has(stall.id) ? el('a', { class: 'btn btn-gold', href: link('map', stall.id), text: 'Show on the map' }) : null, who ? el('a', { class: 'btn btn-dark', href: who + encodeURIComponent(owner.name), text: owner.type === 'GUILD' ? 'Guild' : 'Profile' }) : null].filter(Boolean))].filter(Boolean))]));
  return [el('div', { class: 'mx-top' }, [el('a', { class: 'chip', href: '#map', text: '\u2039 All stalls' }), copier('chip', 'Copy link', location.href)]),
    stallHeader(),
    stallActions(), spot ? el('div', {}, [copier('chip', 'Copy coordinates ' + spot, spot)]) : null,
    stall.members?.length ? el('section', { class: 'panel gd-box' }, [el('h3', { text: 'Members (' + stall.members.length + ')' }), el('ul', { class: 'gd-heads' }, stall.members.map(name => el('li', {}, [head(name), el('span', { text: name })])))]) : null,
  ...(stallStatus())].filter(Boolean);
}
/* What the map's side panel says about one stall. */
const lasting = from => { const days = Math.max(0, Math.floor((clock() - new Date(from)) / (24 * 60 * 60 * 1000))); return days < 31 ? count(days, 'day', 'days') : count(Math.floor(days / 30), 'month', 'months'); };
function stallDetails(stall) {
  const { owner } = stall, state = rent(stall), own = feed.offers.filter(offer => offer.stall === stall).sort((a, b) => b.open - a.open || a.title.localeCompare(b.title)), who = { PLAYER: 'players.html#', GUILD: 'guilds.html#' }[owner.type];
  const shopTypes = () => ([...new Set((stall.unknown ? map.stalls.find(entry => entry.id === stall.id)?.purchaseSigns ?? [stall.location ?? {}] : [stall.location ?? {}]).map(place).filter(Boolean))]);
  const spots = shopTypes(), fact = (name, value) => el('div', {}, [el('dt', { text: name }), el('dd', { text: String(value) })]);
  const stockStatus = () => (stall.unknown ? null : el('dl', { class: 'mk-facts' }, [fact('Rent', state ? state[0].replace(/^Rent /, '').replace(/^./, first => first.toUpperCase()) : 'No date yet'), fact('Members', stall.members?.length ?? 0), fact('Shops', own.length)]));
  const stallSummary = () => (stall.unknown ? none('Live shops are unavailable right now. These coordinates lead to its sign.') : el('div', { class: 'mk-who' }, [face(stall), el('div', {}, [el('small', { text: owned(stall) ? 'Current owner' : 'Available' }), el('h3', { text: owned(stall) ? owner.name : 'Nobody yet' }), el('p', { text: !owned(stall) ? 'Visit it in game to rent it.' : stall.ownerSince ? 'Owned for ' + lasting(stall.ownerSince) + ', since ' + day(stall.ownerSince) : owner.type === 'GUILD' ? 'Guild stall' : 'Player stall' })])]));
  return [stallSummary(),
    el('div', { class: 'gd-tags' }, [...spots.map(spot => copier('chip', 'Copy ' + spot, spot)), who ? el('a', { class: 'chip', href: who + encodeURIComponent(owner.name), text: owner.type === 'GUILD' ? 'Guild page' : 'Player profile' }) : null].filter(Boolean)),
    stockStatus(),
    stall.members?.length ? el('section', {}, [el('h4', { text: 'Members' }), el('ul', { class: 'gd-heads' }, stall.members.map(name => el('li', {}, [head(name), el('span', { text: name })])))]) : null,
  stall.unknown ? null : el('section', {}, [el('h4', { text: 'Shops' }), own.length ? el('div', { class: 'mk-offers' }, own.map(offer => offerRow(offer, true))) : none(owned(stall) ? 'Nothing on sale here right now.' : 'This stall is ready for its first shop.')])].filter(Boolean);
}
/* The panel itself: beside the map on a computer, a sheet you can pull up or down on a phone. */
function sidePanel(closed) {
  const kicker = el('small'), title = el('h2', { tabindex: '-1' }), sub = el('p'), back = act('chip', '\u2039', () => goBack?.()), shut = act('chip', '\u00d7', () => closed()), body = el('div', { class: 'mk-side-body' }), grip = act('mk-grip', '', () => { if (!dragged) pull(node.dataset.pull === 'low' ? 'mid' : 'low'); }), node = el('aside', { class: 'mk-side', 'aria-label': 'Stall details' }, [grip, el('header', {}, [back, el('div', {}, [kicker, title, sub]), shut]), body]);
  let goBack = null, from = null, dragged = false; const pull = level => { node.dataset.pull = level; grip.setAttribute('aria-expanded', String(level !== 'low')); grip.setAttribute('aria-label', level === 'low' ? 'Open the stall details' : 'Fold the stall details away'); };
  back.setAttribute('aria-label', 'Back to the building'); shut.setAttribute('aria-label', 'Close'); node.hidden = true;
  grip.addEventListener('pointerdown', event => { from = event.clientY; dragged = false; grip.setPointerCapture(event.pointerId); });
  grip.addEventListener('pointermove', event => { if (from === null) return; const by = event.clientY - from; if (Math.abs(by) > 6) dragged = true; node.style.transform = dragged ? `translateY(${Math.max(0, by)}px)` : ''; });
  for (const name of ['pointerup', 'pointercancel']) grip.addEventListener(name, event => { if (from === null) return; const by = event.clientY - from, steps = ['low', 'mid', 'high'], at = steps.indexOf(node.dataset.pull); from = null; node.style.transform = ''; if (name === 'pointerup' && Math.abs(by) > 45) { if (by > 0 && !at) closed(); else pull(steps[Math.max(0, Math.min(2, at + (by > 0 ? -1 : 1)))]); } });
  node.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); closed(); } });
  return { node, body, fill(small, name, note, parts, up) { const was = node.hidden; kicker.textContent = small; title.textContent = grip.textContent = name; sub.textContent = note; goBack = up; back.hidden = !up; body.replaceChildren(...parts); node.style.setProperty('--top', Math.max(0, document.querySelector('.site-header, body > header')?.getBoundingClientRect().bottom ?? 0) + 'px'); node.hidden = false; if (was || node.dataset.pull === 'low') pull('mid'); }, settle() { body.scrollTop = 0; title.focus({ preventScroll: true }); } };
}
const HEATS = { default: [['open', 'Has shops'], ['none', 'No shops']] };
const FILTERS = { floor: ['Floor', [['', 'All floors']]], owner: ['Owner', [['', 'All owners'], ['PLAYER', 'Players'], ['GUILD', 'Guilds'], ['NONE', 'Nobody']]], shop: ['Shop type', [['', 'All shops'], ['SELL', 'Selling'], ['BUY', 'Buying'], ['TRADE', 'Trading']]], stock: ['Stock', [['', 'Any stock'], ['IN', 'In stock'], ['OUT', 'Sold out']]], rent: ['Rent', [['', 'Any'], ['FREE', 'Free to rent'], ['3', 'Due in 3 days'], ['1', 'Due in 1 day']]] };
const filter = { floor: '', owner: '', shop: '', stock: '', rent: '' }, inStock = shop => shop.stockCount == null || shop.stockCount > 0;
function passes(stall) {
  const due = (Date.parse(stall.nextRentAt) - clock()) / (24 * 60 * 60 * 1000), floor = map.byStall.get(stall.id)?.floors.find(entry => entry.stallIds.includes(stall.id))?.index ?? stall.floor;
  const wrongFloorOrOwner = () => (filter.floor && String(floor) !== filter.floor || filter.owner && stall.owner.type !== filter.owner);
  if (wrongFloorOrOwner()) return false;
  const wrongRent = () => (filter.rent && !(filter.rent === 'FREE' ? stall.owner.type === 'NONE' && !stall.unknown : (stall.stallState ?? 'OWNED') === 'OWNED' && due > 0 && due <= Number(filter.rent)));
  if (wrongRent()) return false;
  return !filter.shop && !filter.stock || (stall.shops ?? []).some(shop => (!filter.shop || shop.direction === filter.shop) && (!filter.stock || inStock(shop) === (filter.stock === 'IN')));
}
/* Weekly gold needs every sale to be attributed; the sample names sellers instead of stalls. */
const earnedBy = id => SAMPLE ? sales.live.find(row => feed.byId.get(id)?.owner.name === row.name)?.gold ?? 0 : sales?.stallTotals?.[id] ?? 0;
const layers = () => [...window.EnthusiaMarketLayers.LAYERS, ...(sales ? [{ id: 'prices', label: 'Prices', legend: [['cheap', 'Cheap: 5% or more under average'], ['fair', 'Fair'], ['pricey', 'Pricey: 5% or more over'], ['listed', 'No average yet']] }] : []), ...(sales && (SAMPLE || sales.coverageComplete && Object.keys(sales.stallTotals ?? {}).length) ? [{ id: 'gold', label: 'Weekly gold', legend: [['hot', 'Top 3 buildings'], ['warm', 'Next 4'], ['cool', 'Quieter']] }] : [])];
function describe(layer, building) {
  const stalls = building.stallIds.map(id => feed.byId.get(id)).filter(Boolean), kit = window.EnthusiaMarketLayers;
  if (layer === 'prices') return describeMapPrices(stalls.flatMap(stall => (stall.shops ?? []).map(shop => ({ ...shop, sellItem: { ...shop.sellItem, displayName: naming(shop.sellItem).title } }))), verdictOf);
  const salesIntensity = (total, all) => ({ bucket: !total ? 'none' : total >= all[2] ? 'hot' : total >= all[6] ? 'warm' : 'cool', label: total ? total >= 1000 ? (total / 1000).toFixed(1) + 'k' : String(Math.round(total)) : '', line: total ? number(Math.round(total)) + ' Raw Gold this week' : 'No recorded sales this week' });
  if (layer === 'gold') {
    const sum = entry => entry.stallIds.reduce((total, id) => total + earnedBy(id), 0), total = sum(building), all = map.buildings.map(sum).sort((a, b) => b - a);
    return salesIntensity(total, all);
  }
  const info = kit.describe(layer, kit.summarize(building, feed.byId, clock()));
  return layer === 'default' ? { ...info, bucket: stalls.some(stall => (stall.shops ?? []).some(inStock)) ? 'open' : 'none' } : info;
}
const firstLayer = new URLSearchParams(location.search).get('layer');
let layer = firstLayer || 'default', zoom = 0;
function mapPage(at) {
  const NS = 'http://www.w3.org/2000/svg', svg = (tag, set) => { const node = document.createElementNS(NS, tag); for (const key in set) node.setAttribute(key, set[key]); return node; }, { originX, originZ, pixelsPerBlock: scale, imageWidth: W, imageHeight: H } = map.renderTransform, xy = p => [(p.x - originX) * scale, (p.z - originZ) * scale], phone = matchMedia('(max-width:560px)').matches;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Market buildings' }), scene = el('div', { class: 'mk-scene' }, [el('img', { src: new URL('./market/overview.png', import.meta.url).href, alt: 'Map of the market from above, north at the top', width: W, height: H, draggable: 'false' })]), frame = el('div', { class: 'mk-map', tabindex: '0', 'aria-label': 'Market map. Scroll or pinch to zoom, drag to move.' }, [scene]);
  const tip = el('div', { class: 'mx-tip' }), spot = el('span', { text: 'Tap the map for coordinates' }), clear = act('', '\u00d7', () => { pin = null; mark.setAttribute('visibility', 'hidden'); say(); }), copy = act('', 'Copy', async () => { try { await navigator.clipboard.writeText(pin.join(' ')); copy.textContent = 'Copied!'; } catch { copy.textContent = 'Could not copy'; } setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }), hud = el('div', { class: 'mk-hud' }, [spot, copy, clear]), wrap = el('div', { class: 'mk-wrap' }, [frame, hud, tip]);
  const under = el('div', { class: 'mx', 'aria-live': 'polite' }), key = el('div', { class: 'mk-key' }), chips = el('div', { class: 'gd-tags' }), total = el('span', { 'aria-live': 'polite' }), shapes = svg('g', {}), outlines = svg('g', { 'pointer-events': 'none' }), words = svg('g', { 'pointer-events': 'none' }), mark = svg('path', { class: 'mk-pin', d: 'M0 0l-7-9v-9h14v9z', visibility: 'hidden' }), nodes = new Map(), lines = new Map();
  scene.append(root); root.append(shapes, outlines, words, mark); clear.setAttribute('aria-label', 'Clear the pin'); tip.hidden = true;
  let chosen = at ? map.byStall.get(at) : null, stallAt = at || null, opener = null, pin = null, moved = false;
  const stallsOf = building => building.stallIds.map(id => feed.byId.get(id)).filter(Boolean);
  const say = point => { spot.textContent = pin ? `X ${pin[0]}  Z ${pin[1]}` : point ? `X ${point[0]}  Z ${point[1]}` : 'Tap the map for coordinates'; copy.hidden = clear.hidden = !pin; }; say();
  const world = event => { const box = scene.getBoundingClientRect(); return [Math.round((event.clientX - box.left) / box.width * W / scale + originX), Math.round((event.clientY - box.top) / box.height * H / scale + originZ)]; };
  const hint = (building, x, y) => { const box = wrap.getBoundingClientRect(); tip.replaceChildren(el('span', { text: building.label }), el('b', { text: lines.get(building.id) ?? '' })); tip.hidden = false; tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, x - box.left + 14)) + 'px'; tip.style.top = Math.max(4, Math.min(box.height - tip.offsetHeight - 4, y - box.top + 14)) + 'px'; };
  function addBuilding(building) {
    const node = svg('polygon', { points: building.footprint.map(p => xy(p).join(',')).join(' '), role: 'button', tabindex: 0 }), go = () => { opener = node; pick(building, building.stallIds.length === 1 ? building.stallIds[0] : null); };
    node.addEventListener('click', go); node.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); go(); } });
    node.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') hint(building, event.clientX, event.clientY); }); node.addEventListener('pointerleave', () => { tip.hidden = true; });
    node.addEventListener('focus', () => { if (node.matches(':focus-visible')) { const box = node.getBoundingClientRect(); hint(building, box.left + box.width / 2, box.top + box.height / 2); } }); node.addEventListener('blur', () => { tip.hidden = true; });
    const [x, y] = xy(building.labelPoint), text = svg('text', { x, y: y + 5, 'text-anchor': 'middle' }); shapes.append(node); words.append(text); nodes.set(building.id, [node, text]);
  }
  map.buildings.forEach(addBuilding);
  const outline = new Map(map.stalls.map(stall => { const node = svg('polygon', { points: stall.polygon.map(p => xy(p).join(',')).join(' ') }); outlines.append(node); return [stall.id, node]; }));
  const legend = () => HEATS[layer] ?? layers().find(entry => entry.id === layer)?.legend ?? [];
  const paint = () => {
    for (const building of map.buildings) {
      const [node, text] = nodes.get(building.id), info = describe(layer, building), numbers = building.stallIds.map(id => id.replace(/\D/g, '')), out = !stallsOf(building).some(passes); lines.set(building.id, info.line);
      node.dataset.b = info.bucket; node.classList.toggle('dim', out); node.classList.toggle('now', building === chosen); text.dataset.b = info.bucket; text.classList.toggle('dim', out);
      text.textContent = layer !== 'default' ? info.label : numbers.length > 2 ? numbers[0] + '+' : numbers.join(' '); node.setAttribute('aria-label', building.label + ': ' + info.line);
    }
    for (const [id, node] of outline) { node.classList.toggle('now', id === stallAt); node.classList.toggle('in', Boolean(chosen?.stallIds.includes(id))); }
    key.replaceChildren(...legend().map(([bucket, text]) => { const box = el('i'); box.dataset.b = bucket; return el('span', {}, [box, text]); }), ...(SAMPLE && /prices|gold/.test(layer) ? [el('span', { text: 'Uses sample sales in this preview.' })] : []));
    const on = Object.keys(filter).filter(name => filter[name]), here = feed.stalls.filter(stall => map.byStall.has(stall.id)); total.textContent = here.filter(passes).length + ' of ' + count(here.length, 'stall', 'stalls');
    chips.replaceChildren(...on.map(name => { const b = act('chip', FILTERS[name][0] + ': ' + FILTERS[name][1].find(([value]) => value === filter[name])[1] + ' \u00d7', () => set(name, '')); b.setAttribute('aria-label', 'Remove filter ' + FILTERS[name][0]); return b; }), ...(on.length > 1 ? [act('chip', 'Clear all', () => { for (const name of on) set(name, ''); })] : []), total);
  };
  const below = () => { under.replaceChildren(el('h3', { class: 'mx-h', text: 'All stalls' }), ...paged(feed.stalls.filter(passes).sort((a, b) => owned(b) - owned(a) || a.id.localeCompare(b.id, 'en', { numeric: true })), stallCard, 'pp-grid', 'stall', 'stalls', 12)); };
  /* ---- the side panel ---- */
  const side = sidePanel(() => pick(null)), natural = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
  const fill = () => {
    const stall = stallAt && feed.byId.get(stallAt);
    const showStalls = (shared, floor, n) => (side.fill([shared ? chosen.label : 'Market stall', floor?.name].filter(Boolean).join(' \u2022 '), label(stall), stall.unknown ? 'Purchase sign' : owned(stall) ? (stall.owner.type === 'GUILD' ? 'Guild' : 'Player') + ' owned \u2022 ' + count(n, 'shop', 'shops') : 'Free market stall', stallDetails(stall), shared ? () => pick(chosen, null) : null));
    if (stall) { const floor = chosen?.floors.find(entry => entry.stallIds.includes(stallAt)), shared = chosen?.stallIds.length > 1, n = stall.shops?.length ?? 0; showStalls(shared, floor, n); return; }
    const all = stallsOf(chosen), n = all.reduce((sum, entry) => sum + (entry.shops?.length ?? 0), 0), card = entry => { const node = stallCard(entry); if (!passes(entry)) node.classList.add('dim'); return node; };
    side.fill('Market building', chosen.label, count(all.length, 'stall', 'stalls') + (all.some(entry => entry.unknown) ? '' : ' \u2022 ' + count(n, 'shop', 'shops')), [...(all.some(passes) ? [] : [none('No stall here matches your filters.')]), ...[...chosen.floors].sort((a, b) => a.index - b.index).map(floor => el('section', {}, [chosen.floors.length > 1 ? el('h4', { text: floor.name }) : null, el('div', { class: 'mk-side-list' }, all.filter(entry => floor.stallIds.includes(entry.id)).sort((a, b) => passes(b) - passes(a) || natural(a, b)).map(card))].filter(Boolean)))], null);
  };
  /* On a computer the map makes room for the panel; either way the picked building stays in sight. */
  const ensureVisible = (wide) => {
    const shape = nodes.get(chosen.id)[0], view = frame.getBoundingClientRect(), box = shape.getBoundingClientRect(); const outside = () => box.left < view.left || box.right > view.right || box.top < view.top || box.bottom > view.bottom; if (outside()) center(chosen.labelPoint, zoom);
    const now = shape.getBoundingClientRect(), floor = wide ? innerHeight : innerHeight - side.node.offsetHeight, top = parseFloat(side.node.style.getPropertyValue('--top')) || 0; if (now.bottom > floor - 8 || now.top < top + 8) scrollBy({ top: (now.top + now.bottom) / 2 - (top + floor) / 2, behavior: 'instant' });
  };
  const room = () => {
    const open = !side.node.hidden, wide = innerWidth > 900; wrap.style.marginRight = ''; if (open && wide) wrap.style.marginRight = Math.max(4, wrap.getBoundingClientRect().right - (document.documentElement.clientWidth - side.node.offsetWidth) + 12) + 'px';
    if (zoom < fitted()) size(0); if (!open || !chosen) return;
    ensureVisible(wide);

  };
  function pick(building, id = null, calm) {
    chosen = building; const selectedBuilding = () => (building || id ? id : null);
    stallAt = selectedBuilding(); paint(); tip.hidden = true;
    if (!chosen && !stallAt) { side.node.hidden = true; opener?.focus?.({ preventScroll: true }); opener = null; } else fill();
    try { history.replaceState(null, '', link('map', stallAt ?? '').replace(/=$/, '')); } catch { /* the panel still works */ }
    room(); if (!side.node.hidden && !calm) side.settle();
  }
  for (const host of [under, side.body]) host.addEventListener('click', event => { const card = event.target.closest('a.mk-stall'); if (!card || event.ctrlKey || event.metaKey || event.shiftKey) return; event.preventDefault(); const id = decodeURIComponent(card.hash.split('=')[1]); if (host === under) opener = card; pick(map.byStall.get(id) ?? null, id); });
  addEventListener('resize', function fresh() { if (!wrap.isConnected) removeEventListener('resize', fresh); else room(); });
  const selects = {}, set = (name, value) => { filter[name] = value; selects[name].value = value; paint(); below(); if (chosen && !stallAt) fill(); };
  FILTERS.floor[1] = [['', 'All floors'], ...[...new Map(map.buildings.flatMap(building => building.floors.map(floor => [floor.index, floor.name])))].sort((a, b) => a[0] - b[0]).map(([value, text]) => [String(value), text])];
  const panel = el('details', { class: 'panel mk-past mk-filters' }, [el('summary', { text: 'Filters' }), el('div', {}, Object.entries(FILTERS).map(([name, [text, options]]) => { const select = selects[name] = el('select', { class: 'field' }, options.map(([value, choice]) => el('option', { value, text: choice }))); select.value = filter[name]; select.addEventListener('change', () => set(name, select.value)); return el('label', { class: 'f' }, [el('span', { text }), select]); }))]); panel.open = Object.values(filter).some(Boolean);
  /* zoom 1 is as wide as the frame; "Fit" shows the whole map. */
  const fitted = () => Math.min(1, (parseFloat(getComputedStyle(frame).maxHeight) || 640) / (frame.clientWidth * H / W));
  const size = (next, x = frame.getBoundingClientRect().left + frame.clientWidth / 2, y = frame.getBoundingClientRect().top + frame.clientHeight / 2) => {
  const old = scene.getBoundingClientRect(), fx = (x - old.left) / old.width, fy = (y - old.top) / old.height; zoom = Math.max(fitted(), Math.min(8, next)); scene.style.width = zoom * 100 + '%'; const now = scene.getBoundingClientRect(); frame.scrollLeft += now.left + fx * now.width - x; frame.scrollTop += now.top + fy * now.height - y; less.disabled = zoom <= fitted() + 0.001; more.disabled = zoom >= 8; };
  const center = (point, next) => { size(next); const [x, y] = xy(point); frame.scrollLeft = x / W * scene.offsetWidth - frame.clientWidth / 2; frame.scrollTop = y / H * scene.offsetHeight - frame.clientHeight / 2; };
  const less = act('chip', '\u2212', () => size(zoom / 1.5)), fit = act('chip', 'Fit', () => size(0)), more = act('chip', '+', () => size(zoom * 1.5)); less.setAttribute('aria-label', 'Zoom out'); more.setAttribute('aria-label', 'Zoom in');
  frame.addEventListener('wheel', event => { event.preventDefault(); size(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY); }, { passive: false });
  let drag = null, pinch = null;                                              // a mouse drags; one finger scrolls the frame by itself; two fingers pinch
  frame.addEventListener('pointerdown', event => { moved = false; if (event.pointerType === 'mouse' && event.button === 0) drag = [event.clientX, event.clientY, frame.scrollLeft, frame.scrollTop]; });
  frame.addEventListener('pointermove', event => { if (event.pointerType === 'mouse' && !pin) say(world(event)); if (!drag) return; const dx = event.clientX - drag[0], dy = event.clientY - drag[1]; if (Math.abs(dx) + Math.abs(dy) > 5) moved = true; if (moved) { tip.hidden = true; frame.scrollLeft = drag[2] - dx; frame.scrollTop = drag[3] - dy; } });
  for (const name of ['pointerup', 'pointerleave', 'pointercancel']) frame.addEventListener(name, () => { drag = null; if (name === 'pointerleave') say(); });
  const two = event => { const [a, b] = event.touches; return { far: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
  frame.addEventListener('touchstart', event => { if (event.touches.length === 2) { event.preventDefault(); pinch = { ...two(event), zoom }; moved = true; } }, { passive: false });
  frame.addEventListener('touchmove', event => { if (!pinch || event.touches.length !== 2) return; event.preventDefault(); const now = two(event); frame.scrollLeft -= now.x - pinch.x; frame.scrollTop -= now.y - pinch.y; pinch.x = now.x; pinch.y = now.y; size(pinch.zoom * now.far / pinch.far, now.x, now.y); }, { passive: false });
  frame.addEventListener('touchend', event => { if (event.touches.length < 2) pinch = null; });
  frame.addEventListener('click', event => { if (moved) { event.stopPropagation(); event.preventDefault(); return; } if (!event.detail) return; pin = world(event); const [x, y] = xy({ x: pin[0], z: pin[1] }); mark.setAttribute('transform', `translate(${x} ${y})`); mark.setAttribute('visibility', 'visible'); say(); }, true);
  frame.addEventListener('keydown', event => { if (event.key === '+' || event.key === '=') size(zoom * 1.5); else if (event.key === '-') size(zoom / 1.5); else if (event.key === '0') size(0); });
  if (!layers().some(entry => entry.id === layer)) layer = 'default';
  const names = layers(), pickLayer = strip('mx-found', 'Colour the map by', names.map(entry => [entry.id === 'default' ? 'Shops open' : entry.id === 'shops' ? 'Shop count' : entry.label]), (entry => entry.id === 'default' ? 'Shops open' : entry.id === 'shops' ? 'Shop count' : entry.label)(names.find(entry => entry.id === layer)), text => { layer = names[[...pickLayer.children].findIndex(node => node.textContent === text)].id; const url = new URL(location.href); if (layer === 'default') url.searchParams.delete('layer'); else url.searchParams.set('layer', layer); try { history.replaceState(null, '', url); } catch { /* the layer still works */ } paint(); });
  wrap.addEventListener('keydown', event => { if (event.key === 'Escape' && !side.node.hidden) pick(null); });
  paint(); below(); onFeed = () => { paint(); if (!side.node.hidden && !side.body.querySelector('details[open]')) { const at = side.body.scrollTop; fill(); side.body.scrollTop = at; } };
  requestAnimationFrame(() => { if (chosen) center(chosen.labelPoint, phone ? 3 : 2); else size(zoom || (phone ? 1.6 : 0)); if (at && feed.byId.get(at)) pick(chosen ?? null, at); });
  const mapLayout = () => ([el('div', { class: 'mk-bar' }, [pickLayer, el('div', { class: 'gd-tags' }, [less, fit, more])]), wrap, key, ...(at && !map.byStall.has(at) ? [none(marketStallLabel(at) + ' is not on the current map.')] : []), panel, chips, under, side.node]);
  return mapLayout();
}
function ownerPage(name) {
  const own = feed.stalls.filter(stall => owned(stall) && stall.owner.name.toLowerCase() === name.toLowerCase());
  if (own.length === 1) return stallPage(own[0]);
  return own.length ? [el('div', { class: 'mx-top' }, [el('a', { class: 'chip', href: '#map', text: '\u2039 All stalls' })]), el('h2', { class: 'mx-h', tabindex: '-1', text: own[0].owner.name + '\u2019s stalls' }), el('div', { class: 'pp-grid' }, own.map(stallCard))] : null;
}

/* ---- prices ---- */
let trend = 'Most traded', wanted = '';
const dir = value => value > 0.05 ? 'up' : value < -0.05 ? 'down' : '', percent = value => Math.abs(value) < 0.05 ? '0%' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
const change = (value, text = '') => el('span', { class: 'mk-change ' + dir(value), text: text + (Number.isFinite(value) ? percent(value) : '\u2014') });
const pen = (tag, set, text) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const key in set) node.setAttribute(key, set[key]); if (text) node.textContent = text; return node; };
const LONG = SAMPLE ? '7d' : '30d';
/* The daily average, with a band from the lowest to the highest sale when both are known. Days sit at their real dates, so gaps show. */
function chart(item) {
  const days = item.days, last = days.length - 1, now = Date.now(), dated = Boolean(days[0].day), banded = days.some(entry => entry.hi > entry.lo), low = Math.min(...days.map(entry => entry.lo)), high = Math.max(...days.map(entry => entry.hi)), pad = (high - low) * 0.08 || high * 0.1 || 1, lo = Math.max(0, low - pad), hi = high + pad, tall = 190, L = 54;
  const name = i => dated ? day(days[i].day, false) : i === last ? 'Today' : last - i === 1 ? 'Yesterday' : last - i + ' days ago', at = i => dated ? historyPosition(days, i, now) : i / Math.max(1, last);
  const plot = el('div', { class: 'mx-plot', tabindex: '0', role: 'img', 'aria-label': item.name + ' price over the last 30 days, now ' + gold(item.price) + ' Raw Gold. Arrow keys read each day, Home and End jump.' }), tip = el('div', { class: 'mx-tip' }); let wide = 0, cursor = last, hair; tip.hidden = true;
  const x = i => L + at(i) * (wide - L - 12), y = v => 10 + (hi - v) / (hi - lo) * tall;
  const draw = () => { wide = plot.clientWidth; if (!wide) return; const root = pen('svg', { height: tall + 38, 'aria-hidden': 'true' });
    for (let i = 0; i < 4; i++) { const v = hi - i * (hi - lo) / 3; root.append(pen('line', { x1: L, x2: wide - 12, y1: y(v), y2: y(v), stroke: '#ecc873' }), pen('text', { x: L - 8, y: y(v) + 5, 'text-anchor': 'end' }, gold(v))); }
    [[wide < 420 ? '30 days' : '30 days ago', L, 'start'], ['15 days', (L + wide - 12) / 2, 'middle'], ['Today', wide - 12, 'end']].forEach(([text, tx, anchor]) => root.append(pen('text', { x: tx, y: tall + 34, 'text-anchor': anchor }, text)));
    const path = (list, value) => list.map(i => x(i).toFixed(1) + ',' + y(value(days[i])).toFixed(1)), order = days.map((_, i) => i);
    if (banded) root.append(pen('polygon', { points: [...path(order, entry => entry.hi), ...path([...order].reverse(), entry => entry.lo)].join(' '), fill: '#b3211b', opacity: 0.18 }));
    root.append(pen('polyline', { points: path(order, entry => entry.avg).join(' '), fill: 'none', stroke: '#b3211b', 'stroke-width': 2, 'stroke-linejoin': 'round' })); if (!last) root.append(pen('circle', { cx: x(0), cy: y(days[0].avg), r: 4, fill: '#b3211b' }));
  hair = pen('g', { visibility: 'hidden' }); hair.append(pen('line', { y1: 10, y2: 10 + tall, stroke: '#3a0d0a' }), pen('circle', { r: 5, fill: '#b3211b', stroke: '#fff8e6', 'stroke-width': 2 })); root.append(hair); plot.replaceChildren(root, tip); };
  const show = i => { cursor = Math.max(0, Math.min(last, i)); const cx = x(cursor), entry = days[cursor]; hair.setAttribute('visibility', 'visible'); hair.firstChild.setAttribute('x1', cx); hair.firstChild.setAttribute('x2', cx); hair.lastChild.setAttribute('cx', cx); hair.lastChild.setAttribute('cy', y(entry.avg)); tip.replaceChildren(el('span', { text: name(cursor) }), el('b', { text: gold(entry.avg) + ' Raw Gold' }), ...(entry.hi > entry.lo ? [el('span', { text: gold(entry.lo) + ' to ' + gold(entry.hi) })] : [])); tip.hidden = false; tip.style.left = Math.max(0, Math.min(wide - tip.offsetWidth, cx > wide / 2 ? cx - tip.offsetWidth - 12 : cx + 12)) + 'px'; tip.style.top = '10px'; };
  const hide = () => { tip.hidden = true; hair?.setAttribute('visibility', 'hidden'); }, follow = event => { const place = (event.clientX - plot.getBoundingClientRect().left - L) / (wide - L - 12); show(dated ? nearestHistoryIndex(days, place, now) : Math.round(place * last)); };
  plot.addEventListener('pointermove', follow); plot.addEventListener('pointerdown', follow); plot.addEventListener('pointerleave', hide); plot.addEventListener('blur', hide); plot.addEventListener('keydown', event => { const next = { ArrowLeft: cursor - 1, ArrowRight: cursor + 1, Home: 0, End: last }[event.key]; if (next !== undefined) { event.preventDefault(); show(next); } });
  new ResizeObserver(() => { if (plot.clientWidth !== wide) draw(); }).observe(plot); return plot;
}
/* "Tell me when it drops": the Enthusia bot sends a Discord message. */
function alerts(item) {
  const price = el('input', { class: 'field', type: 'number', min: '0', max: '1000000000000', step: 'any', inputmode: 'decimal', 'aria-label': 'Price in Raw Gold', value: String(Number((item.price * 0.9).toPrecision(4))) }), note = el('p', { role: 'status' }), list = el('div', { class: 'mx' }), post = data => api('alerts', { method: 'POST', body: JSON.stringify(data) });
  const draw = async () => { try { const data = await api('alerts'); list.replaceChildren(...data.items.map(alert => el('div', { class: 'mk-alert' }, [el('span', { text: alert.item + ' at ' + gold(alert.threshold) + ' or less' }), act('chip', 'Remove', async () => { try { await post({ item: alert.item, remove: true }); await draw(); } catch (error) { note.textContent = error.message; } })]))); } catch (error) { if (!SAMPLE) note.textContent = error.message; } };
  const add = act('btn btn-gold', 'Alert me', async () => { price.setCustomValidity(Number(price.value) > 0 ? '' : 'Enter a price above zero.'); if (!price.reportValidity()) return; if (SAMPLE) { note.textContent = 'This is a preview, so nothing was saved.'; return; } add.disabled = true; try { await post({ item: item.key ?? item.name, threshold: Number(price.value) }); note.textContent = 'Saved.'; await draw(); } catch (error) { note.textContent = error.message; } finally { add.disabled = false; } });
  const box = el('details', { class: 'mk-bell' }, [el('summary', { text: 'Price alert' }), el('div', { class: 'mx' }, [el('p', { text: 'Get a Discord message when ' + item.name + ' drops to this price. Needs a linked Discord account.' }), el('div', { class: 'mk-alert' }, [price, add]), note, list])]);
  box.addEventListener('toggle', () => { if (box.open) draw(); }); return box;
}
const loadDays = async item => { if (!item.days.length && !item.loaded && !SAMPLE) applyMarketHistory(item, (await api('insights?view=history&item=' + encodeURIComponent(item.key))).history); };
function priceDetail(item) {
  const box = el('div', { class: 'mk-more' }), tags = el('div', { class: 'gd-tags' }, [['24h ', item.d1], [LONG + ' ', item.d7]].map(([text, value]) => el('span', { class: 'tag ' + ({ up: 'tag-good', down: 'tag-red' }[dir(value)] ?? 'tag-plain'), text: text + (Number.isFinite(value) ? percent(value) : 'not enough sales') })));
  const fill = () => box.replaceChildren(tags, ...(item.days.length ? [chart(item), el('dl', { class: 'mk-facts' }, [['Average', item.mean], ['Lowest' + (SAMPLE ? '' : ' day'), item.lo], ['Highest' + (SAMPLE ? '' : ' day'), item.hi], ['Sales', null]].map(([name, value]) => el('div', {}, [el('dt', { text: name }), el('dd', { text: value === null ? number(item.sales) : gold(value) })]))), el('p', { class: 'mk-note', text: SAMPLE ? 'Sample prices. The line is the daily average, the band runs from the lowest to the highest sale.' : 'The line is the daily average. Only plain items from finished player sales count.' })] : [none('No recorded sales in the last 30 days.')]), alerts(item));
  if (item.days.length || item.loaded || SAMPLE) fill(); else { box.replaceChildren(none('Loading\u2026')); loadDays(item).then(fill).catch(() => box.replaceChildren(tags, none('The price history did not load.'), act('chip', 'Try again', () => box.replaceWith(priceDetail(item))))); }
  return box;
}
function pricePanel(item) { const box = el('details', { class: 'mk-offer mk-chart' }, [el('summary', {}, [slot('item/clock_00'), el('span', {}, ['Price history', el('small', { text: SAMPLE ? 'Sample prices' : 'Last 30 days' })]), el('span', { class: 'mk-price' }, [el('b', {}, [coin(gold(item.price))]), change(item.d7)])])]); box.addEventListener('toggle', () => { if (box.open && box.children.length < 2) box.append(priceDetail(item)); }); box.open = true; return box; }
/* The last two weeks at a glance; without daily prices, how many days sold. */
function spark(item, colour = '#b3211b') {
  if (item.days.length < 2) return el('span', { class: 'mk-spark' }, [el('small', { text: item.recordedDays ? count(item.recordedDays, 'day', 'days') + ' of sales' : '' })]);
  const values = item.days.slice(-14).map(entry => entry.avg), lo = Math.min(...values), hi = Math.max(...values), root = pen('svg', { viewBox: '0 0 112 32', 'aria-hidden': 'true' });
  root.append(pen('polyline', { points: values.map((v, i) => (2 + i / (values.length - 1) * 108).toFixed(1) + ',' + (28 - (v - lo) / (hi - lo || 1) * 24).toFixed(1)).join(' '), fill: 'none', stroke: colour, 'stroke-width': 2 })); const host = el('span', { class: 'mk-spark' }); host.append(root); return host;
}
const picOf = item => icon((item.key ?? item.name).replace(/^minecraft:/, '').toLowerCase().replace(/ /g, '_'));
/* Biggest risers and fallers, each with its line, and one large chart that follows the item you tap. */
function movers(open, moving, span) {
  const top = way => marketMovers(sales.items, way, moving).slice(0, 3), rising = top('up'), falling = top('down'), stage = el('section', { class: 'panel gd-box mk-stage', 'aria-label': 'Price chart', 'aria-live': 'polite' }), rows = new Map();
  const show = item => { stage.replaceChildren(el('div', { class: 'mk-stagehead' }, [picOf(item), el('h3', { text: item.name }), el('b', {}, [coin(gold(item.price))])]), priceDetail(item)); for (const [other, node] of rows) node.setAttribute('aria-pressed', String(other === item)); };
  const list = (title, way, items) => el('section', { class: 'panel gd-box mk-movers' }, [el('h3', {}, [el('i', { class: 'mk-arrow ' + way, 'aria-hidden': 'true' }), title]), ...(items.length ? items.map(item => {
      const colour = way === 'up' ? '#2d6b1c' : '#b3201a', line = el('span', {}, [spark(item, colour)]), node = act('mk-mover', '', () => { show(item); stage.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); });
      if (!item.days.length) loadDays(item).then(() => line.replaceChildren(spark(item, colour))).catch(() => { /* the row still has its price */ });
      node.append(picOf(item), el('span', { class: 'mk-movername' }, [item.name, el('small', {}, [coin(gold(moving === 'd1' ? item.price24h ?? item.price : item.price))])]), line, change(item[moving])); rows.set(item, node); return node;
  }) : [none('Nothing is ' + (way === 'up' ? 'rising' : 'falling') + ' right now.')])]);
  const moverRows = () => (open && sales.items.find(item => same(open, item.name)) || rising[0] || falling[0] || [...sales.items].sort((a, b) => b.sales - a.sales)[0]);
  const first = moverRows(), both = el('div', { class: 'mk-both' }, [list('Biggest risers', 'up', rising), list('Biggest fallers', 'down', falling)]);
  if (first) show(first); if (open && first && same(open, first.name)) requestAnimationFrame(() => stage.scrollIntoView({ block: 'center' }));
  return [el('p', { text: (SAMPLE ? 'Sample prices, to show the layout.' : 'What players really paid.') + ' Changes are over the last ' + span + '. Tap an item to see its chart.' }), both, first ? stage : null].filter(Boolean);
}
function prices(open) {
  if (!sales) return [none('Price history is unavailable right now. The Shops tab still has every price.')];
  const field = el('input', { class: 'field', type: 'search', placeholder: 'Item name', autocomplete: 'off', 'aria-label': 'Search prices', value: wanted }), out = el('div', { class: 'mx' }), moving = marketMoverField(sales.items), span = moving === 'd1' ? '24 hours' : SAMPLE ? '7 days' : '30 days';
  const row = item => {
    const node = el('details', { class: 'mk-offer mk-row' }, [el('summary', {}, [picOf(item), el('span', {}, [item.name, el('small', { text: number(item.sales) + ' sold' })]), spark(item), el('span', { class: 'mk-day' }, [change(item.d1), el('small', { text: '24h' })]), el('span', { class: 'mk-price' }, [el('b', {}, [coin(gold(moving === 'd1' && trend !== 'Most traded' ? item.price24h ?? item.price : item.price))]), change(item[moving])])])]);
    node.addEventListener('toggle', () => { if (!node.open || node.children.length > 1) return; const detail = priceDetail(item), shop = feed.groups.find(group => same(group.title, item.name) && group.best); node.append(detail); if (shop) node.append(el('div', { class: 'mk-more mk-buy' }, [el('a', { class: 'chip', href: link('item', shop.title), text: SAMPLE ? 'See shops selling this' : 'Buy it from ' + gold(shop.best.each) + ' each' })])); });
    return node;
  };
  const draw = () => { wanted = field.value.trim(); const text = wanted.toLowerCase(), up = trend === 'Rising'; let rows = sales.items.filter(item => item.name.toLowerCase().includes(text)); rows = trend === 'Most traded' ? rows.sort((a, b) => b.sales - a.sales) : rows.filter(item => up ? item[moving] > 0.05 : item[moving] < -0.05).sort((a, b) => up ? b[moving] - a[moving] : a[moving] - b[moving]); out.replaceChildren(...(rows.length ? paged(rows, row, 'mk-offers', 'item', 'items', 10) : [none(trend === 'Most traded' ? 'No recorded sales for that item.' : 'Nothing is ' + trend.toLowerCase() + ' right now.')])); };
  field.addEventListener('input', draw); draw();
  return [...movers(open, moving, span), el('h3', { class: 'mx-h', text: 'All prices' }), field, strip('mx-found', 'Show', [['Most traded'], ['Rising'], ['Falling']], trend, name => { trend = name; draw(); }), out];
}

/* ---- the page ---- */
const TABS = [['Shops', 'item/gold_ingot', '#shops'], ['Map', 'item/filled_map', '#map'], ['Prices', 'item/raw_gold', '#price-tracker'], ['Top stalls', 'item/golden_helmet', '#stall-week']];
const sold = document.getElementById('market-sales-history');
function routeContent(key, value) {
  switch (key) {
    case 'item': return itemPage(value);
    case 'stall': {
      const stall = selectedMarketStall(feed.stalls, new URLSearchParams({ stall: value }));
      return stall ? stallPage(stall) : null;
    }
    case 'owner': return ownerPage(value);
    case 'map': return mapPage(value);
    case 'price': return prices(value);
    case 'stall-week': return stallRankings({ feed, sales, map, SAMPLE, backdrop, coin, copier, count, face, gold, label, link, none, owned, strip });
    default: return prices();
  }
}
function missingRoute(key, value) {
  if (key === 'item') {
    query = value;
    return 'Nobody sells ' + value + ' right now. ';
  }
  return key === 'owner' ? value + ' has no stall right now. ' : 'That stall was not found. ';
}
function show(first) {
  stopRankings();
  onFeed = null;
  const route = marketRoute(location.hash), { key, value } = route;
  const make = key !== 'shops';
  const content = make ? routeContent(key, value) : null;
  const lost = make && !content ? missingRoute(key, value) : '';
  const tab = content ? route.tab : 0, nodes = content ?? shops();
  [...tabs.children].forEach((node, i) => { if (i === tab) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); });
  tell(tab < 2, lost);
  const display = () => {
    view.replaceChildren(...nodes); if (sold) sold.parentElement.hidden = tab !== 2 || SAMPLE;
    if (!first || make) (nodes[0].matches?.('.mx-top') ? view : tabs).scrollIntoView(); if (!first) view.querySelector('h2[tabindex]')?.focus({ preventScroll: true });
  };
  display();
}
const ago = time => { const minutes = Math.floor((Date.now() - Date.parse(time)) / 60000); return !Number.isFinite(minutes) ? '' : minutes < 1 ? 'updated just now' : minutes < 60 ? 'updated ' + minutes + 'm ago' : 'updated ' + Math.floor(minutes / 60) + 'h ago'; };
let told = [true, ''];
function tell(shops, lost) {
  told = [shops, lost]; const now = SAMPLE ? 'Shops as of ' + day(feed.when) + '.' : { live: 'Live, ' + ago(wire.updatedAt) + '.', reconnecting: 'Reconnecting. Showing the last shops we have.', offline: 'You are offline. Showing the last shops we have.', unavailable: 'Live shops are unavailable right now. The map still shows every stall.' }[wire.state] ?? '';
  status.textContent = lost + (shops ? now : ''); status.hidden = !status.textContent; status.toggleAttribute('data-live', !SAMPLE && shops && wire.state === 'live');
}
/* With the shop feed down, the map and the signs still help people find a stall. */
const signsOnly = () => read({ stalls: map.stalls.map(stall => ({ id: stall.id, floor: stall.floor, unknown: true, owner: { type: 'NONE', name: '' }, members: [], shops: [], location: stall.purchaseSigns[0] })) });
/* The live feed: a full copy first, then each stall as it changes. */
async function connect() {
  let client; const take = data => { feed = read(data); if (!view.firstChild || !tabs.firstChild) return; if (onFeed) onFeed(); else if (!location.hash && !query && !view.contains(document.activeElement) && scrollY < 200) show(true); tell(...told); };
  client = new window.EnthusiaMarketApi.MarketApiClient({ expectedStallIds: map.stalls.map(stall => stall.id), onSnapshot: take, onStallUpdate: (id, stall, snapshot) => take(snapshot), onStatus: state => { wire = state; if (feed && tabs.firstChild) tell(...told); } });
  const first = await client.loadInitialSnapshot(); feed = first ? read(first) : signsOnly(); client.startLive(); setInterval(() => tell(...told), 60000);
}
const getMarket = () => fetch('https://market-api.enthusia.info/v1/market', { redirect: 'error', signal: AbortSignal.timeout(9000) }).then(response => { if (!response.ok) throw new Error(); return response.json(); }).then(read);
async function getSales() {
  if (SAMPLE) return api('market-design');
  const extra = name => api('insights?view=' + name, { signal: AbortSignal.timeout(5000) }).catch(() => null), [now, award, hall] = await Promise.all([api('insights'), extra('stall-week'), extra('stall-hall')]);
  return { ...marketHistoryModel(now, { cards: hall?.cards, leaders: now.previousLeaders ?? [], hallOfFame: now.hallOfFame.filter(row => row.week < now.week.slice(0, 10)) }), weeklyAward: award, awards: hall?.awards ?? [], load: marketRankingLoader(now, api, marketWeekKey) };
}
async function start() {
  try {
    [map, sales] = await Promise.all([fetch(new URL('./market/market-layout.json', import.meta.url)).then(response => response.json()), getSales().catch(() => null)]);
    map.byStall = new Map(map.buildings.flatMap(building => building.stallIds.map(id => [id, building])));
    if (SAMPLE) feed = await getMarket(); else await connect();
  } catch { status.hidden = false; status.textContent = 'The market did not answer.'; view.replaceChildren(act('btn btn-gold', 'Try again', () => { view.replaceChildren(); status.textContent = 'Loading the market...'; start(); })); return; }
  tabs.replaceChildren(...TABS.map(([name, pic, href]) => el('a', { href }, [art(pic), name])));
  window.addEventListener('hashchange', () => show(false)); show(true);
}
start();
