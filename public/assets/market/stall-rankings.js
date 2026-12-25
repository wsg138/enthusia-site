import { api, el } from '../community-dom.js';
import { act, body, day, head, icon, number } from '../page-kit.js';
import { marketHall, marketWeeklyFeature, marketStallLabel } from './history-model.js';
import { marketDayKey, marketWeekKey, marketWeekStart } from './eastern-week.js';
import { drawMarketShareCard, weeklyCard } from './share-card.js';
import { watchRankings } from './navigation.js';

let mode = 'Stalls';
let banners = null;
let part = 'week', when = '';
let watcher;
export function stopRankings() {
  watcher?.stop();
  watcher = null;
}

export function stallRankings({ feed, sales, map, SAMPLE, backdrop, coin, copier, count, face, gold, label, link, none, owned, strip }) {
  /* ---- top stalls ---- */
  function seller(row, guild) {
    const sellerName = () => (stall && owned(stall) ? stall.owner.name : guild || SAMPLE ? row.name : marketStallLabel(row.name));
    const stall = guild ? null : feed.byId.get(row.name), name = sellerName();
    return { stall, name, note: stall ? label(stall) : '', pic: stall ? face(stall) : guild ? guildFace(row.name) : head(name), href: stall ? link('stall', stall.id) : guild ? 'guilds.html#' + encodeURIComponent(name) : link('owner', name) };
  }
  function guildFace(name) { const host = el('span', { class: 'mk-flag' }), draw = window.EnthusiaGuildBannerRenderer; host.append(draw.createPlaceholder(name)); (banners ??= api('guilds').then(data => new Map(data.items.map(guild => [guild.name.toLowerCase(), guild.banner]))).catch(() => new Map())).then(all => { const banner = all.get(name.toLowerCase()); if (banner) host.replaceChildren(draw.create(banner, name + ' banner')); }); return host; }
  const weekRange = key => { const from = marketWeekStart(key), to = new Date(from); to.setUTCDate(to.getUTCDate() + 6); return day(from, false) + ' to ' + day(to, false); };
  /* A picture to post on Discord. The portrait goes through the page so it loads like every other head. */
  function shareButton(card, name) {
    const panel = el('div', { class: 'mk-share' }); panel.hidden = true;
    const load = src => new Promise(done => { const pic = el('img', { src, alt: '' }); pic.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0'; const end = value => { clearTimeout(timer); pic.remove(); done(value); }, timer = setTimeout(() => end(null), 4000); pic.addEventListener('load', () => end(pic)); pic.addEventListener('error', () => setTimeout(() => { if (!pic.naturalWidth) end(null); }, 800)); document.body.append(pic); });
    const button = act('btn btn-dark', 'Share card', async () => {
      panel.hidden = !panel.hidden; button.setAttribute('aria-expanded', String(!panel.hidden)); if (panel.hidden || panel.firstChild) return; panel.append(none('Making the picture\u2026'));
      try { const canvas = await drawMarketShareCard(card, { gold, loadImage: load, sl: marketStallLabel, displayName: marketStallLabel }), url = canvas.toDataURL('image/png'); panel.replaceChildren(el('img', { src: url, alt: 'Stall of the Week card for ' + name, width: 1200, height: 630 }), el('div', { class: 'gd-tags' }, [el('a', { class: 'btn btn-gold', href: url, download: 'enthusia-stall-of-the-week.png', text: 'Save picture' }), copier('btn btn-dark', 'Copy link', location.origin + location.pathname + link(feed.byId.has(card.name) ? 'stall' : 'owner', card.name))])); } catch { panel.replaceChildren(none('The picture could not be made in this browser.')); }
    });
    button.setAttribute('aria-expanded', 'false'); return [button, panel];
  }
  function cardFor(row, key) { return SAMPLE ? { ...row, player: row.name, ownerName: row.name, period: weekRange(key) } : weeklyCard({ ...row, week: row.week ?? key, confirmed: row.confirmed ?? false }, feed.byId.get(row.name)); }
  const soldBy = row => [Math.round(row.gold) >= 0 && Number.isFinite(row.gold) ? number(Math.round(row.gold)) + ' Raw Gold' : '', row.sales ? count(row.sales, 'item', 'items') + ' sold' : '', row.buyers ? count(row.buyers, 'buyer', 'buyers') : ''].filter(Boolean).join(' \u2022 ');
  const bestOf = row => row.best?.length ? el('p', { class: 'mk-best' }, row.best.slice(0, 5).map(([name, n, paid]) => { const pic = icon(name.toLowerCase().replace(/ /g, '_')); pic.removeAttribute('aria-hidden'); pic.setAttribute('role', 'img'); pic.title = name + (n ? ', ' + number(n) + ' sold' : '') + (paid ? ' for ' + number(paid) + ' Raw Gold' : ''); pic.setAttribute('aria-label', pic.title); return pic; })) : null;
  function coverage(data) {
    if (data.coverageComplete) return '';
    if (!Number.isFinite(data.attributedSales) || !data.recordedSales) return 'From recorded sales only, so totals may be low.';
    return 'From ' + number(data.attributedSales) + ' of ' + number(data.recordedSales) + ' recorded sales, so totals may be low.';
  }
  function rankingDeadline() {
    if (part !== 'week' || ![marketWeekKey(), '0'].includes(when)) return '';
    const left = Math.ceil((marketWeekStart(marketWeekKey(marketDayKey(), 1)) - Date.now()) / (24 * 60 * 60 * 1000));
    return left > 1 ? left + ' days left. The week ends Sunday at 11:59 PM Eastern.' : 'Ends Sunday at 11:59 PM Eastern.';
  }
  async function rankingRows(guild) {
    const deadline = rankingDeadline();
    if (SAMPLE) return { rows: (guild ? sales.guildBoards : sales.boards)[when] ?? [], note: deadline };
    try {
      const data = await sales.load(part, when, guild ? 'guild' : 'stall');
      return { rows: data.leaders, note: [deadline, coverage(data)].filter(Boolean).join(' ') };
    } catch { return { rows: null }; }
  }
  function featuredStall(thisWeek, lastWeek) {
    const feature = marketWeeklyFeature(SAMPLE ? { ...sales, currentWeek: thisWeek } : sales, sales.weeklyAward), lead = SAMPLE ? sales.winners[0] : feature.stall, kind = SAMPLE ? 'winner' : feature.kind, key = kind === 'leading' ? thisWeek : lead?.week?.slice(0, 10) ?? lastWeek;
    return { lead, kind, key };
  }
  function week() {
    const today = marketDayKey(), thisWeek = marketWeekKey(), lastWeek = marketWeekKey(today, -1), out = el('div', { class: 'mx', 'aria-live': 'polite' }); let turn = 0;
    const pick = el('select', { class: 'field', 'aria-label': 'Time span' }, (SAMPLE ? [['week', 'Weekly']] : [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['all', 'All time']]).map(([value, text]) => el('option', { value, text }))), dates = el('span', { class: 'mk-date' }); pick.value = part; if (SAMPLE) pick.hidden = true;
    function dating() {
      if (part === 'all') { dates.replaceChildren(); when = ''; return; }
      const weeks = SAMPLE ? Object.keys(sales.boards).map(Number).sort((a, b) => b - a).map(n => [String(n), marketWeekKey(today, n)]) : [...new Set([thisWeek, lastWeek, ...sales.weeks.map(value => value.slice(0, 10))])].sort().reverse().map(value => [value, value]);
      const datePicker = () => (part === 'week' ? el('select', { class: 'field', 'aria-label': 'Week' }, weeks.map(([value, start]) => el('option', { value, text: start === thisWeek ? 'This week' : start === lastWeek ? 'Last week' : weekRange(start) }))) : el('input', { class: 'field', 'aria-label': part === 'month' ? 'Month' : 'Day', type: part === 'month' ? 'month' : 'date', min: part === 'month' ? '2026-07' : '2026-07-09', max: part === 'month' ? today.slice(0, 7) : today }));
      const control = datePicker();
      if (when) control.value = when; if (!control.value) control.value = part === 'week' ? weeks[0][0] : part === 'month' ? today.slice(0, 7) : today; when = control.value; control.addEventListener('change', () => { if (control.value && control.checkValidity()) { when = control.value; draw(); } }); dates.replaceChildren(control);
    }
    let limit = 10;
    async function draw(automatic = false) {
      const mine = ++turn, guild = mode === 'Guilds';
      if (!automatic) limit = 10;
      if (!out.firstChild) out.replaceChildren(none('Loading...'));
      refresh.disabled = true;
      const result = await rankingRows(guild);
      const obsolete = () => mine !== turn || !refresh.isConnected; if (obsolete()) return;
      refresh.disabled = false;
      watcher?.checked();
      const { rows, note } = result;
      const showStale = () => {
        if (!rows && automatic && out.querySelector('ol')) {
          out.querySelector('.tl-foot span').textContent = 'Refresh failed. Showing the last available rankings.';
          return true;
        }
        return false;
      };
      if (showStale()) return;
      updateFeature(rows, guild);
      function renderRows() {
        const line = (row, i) => { const who = seller(row, guild), bar = el('i', { class: 'lx-bar', 'aria-hidden': 'true' }); bar.style.setProperty('--w', Math.max(2, 100 * row.gold / top) + '%'); return el('li', {}, [el('a', { class: 'lx-row', href: who.href }, [el('span', { class: 'slot lx-rank', text: String(i + 1) }), who.pic, el('span', { class: 'lx-who' }, [who.name, el('small', { text: [who.note, guild && row.stalls ? count(row.stalls, 'stall', 'stalls') : '', row.streak > 1 ? row.streak + ' weeks in the top five' : ''].filter(Boolean).join(' \u2022 ') })]), el('span', { class: 'lx-value', text: number(Math.round(row.gold)) }), bar])]); };
        if (!rows?.length) { out.replaceChildren(none(rows ? 'No recorded sales for this time.' : 'The ranking did not load. Try again in a moment.')); return; }
        const top = rows[0].gold || 1;
        const list = el('ol', { class: 'lx-list' }), foot = el('div', { class: 'tl-foot' }), fill = () => { list.replaceChildren(...rows.slice(0, limit).map(line)); foot.replaceChildren(el('span', { text: note }), ...(rows.length > limit ? [act('chip', 'Show more', () => { limit += 20; fill(); })] : [])); }; fill(); out.replaceChildren(list, foot);
      }
      renderRows();
    }
    const refresh = act('chip', 'Refresh', () => draw()); refresh.hidden = SAMPLE;
    if (!SAMPLE) watcher = watchRankings(refresh, () => draw(true));
    pick.addEventListener('change', () => { part = pick.value; when = ''; dating(); draw(); }); dating(); draw();
    const past = SAMPLE ? sales.winners.slice(1).map((row, i) => ({ ...row, week: marketWeekKey(today, -(i + 2)) })) : marketHall(sales, sales.awards ?? []);
    function featureNodes() {
      const { lead, kind, key } = featuredStall(thisWeek, lastWeek);
      const title = { winner: 'Stall of the week', leading: 'Leading this week', recorded: 'Last week\u2019s top stall' }[kind];
      const cardData = () => {
        const who = lead ? seller(lead, false) : null, run = SAMPLE ? sales.boards['-1']?.find(row => row.name === lead?.name)?.streak : 0, share = lead ? shareButton(cardFor(lead, key), who.name) : [];
        return { who, run, share };
      };
      const { who, run, share } = cardData();
      return [who ? el('article', { class: 'gd-pic mh-feature pp-hero mk-owner', 'aria-label': title }, [backdrop('slide-13'), el('span', { class: 'tag tag-gold mh-date', text: title }), who.stall ? face(who.stall, true) : body(who.name, 'player-profile-skin'), el('div', {}, [el('a', { class: 'gd-name', href: who.href, text: who.name }), el('p', { text: weekRange(key) }), el('p', { text: soldBy(lead) }), run > 1 ? el('div', { class: 'gd-tags' }, [el('span', { class: 'tag tag-gold', text: 'Top five ' + run + ' weeks running' })]) : null, bestOf(lead), el('div', { class: 'gd-tags' }, [who.stall && map.byStall.has(who.stall.id) ? el('a', { class: 'btn btn-gold', href: link('map', who.stall.id), text: 'Show on the map' }) : null, share[0]].filter(Boolean))].filter(Boolean))]) : none('No stall has sold anything this week yet.'), share[1]].filter(Boolean);
    }
    let feature = featureNodes();
    function updateFeature(rows, guild) {
      if (guild || SAMPLE || part !== 'week' || when !== marketWeekKey() || !rows) return;
      sales.live = rows.map(row => ({ ...row, stall: row.name, sales: row.quantity, best: [] }));
      if (feature[1] && !feature[1].hidden) return;
      const next = featureNodes();
      feature[1]?.remove();
      feature[0].replaceWith(...next);
      feature = next;
    }
    const renderWeek = () => {
      return [SAMPLE ? el('p', { text: 'Sample rankings, to show the layout.' }) : null, ...feature,
        el('div', { class: 'mk-bar' }, [strip('mx-found', 'Rank', [['Stalls'], ['Guilds']], mode, name => { mode = name; draw(); }), el('div', { class: 'mk-when' }, [pick, dates, refresh])]), out,
        past.length ? el('details', { class: 'panel mk-past' }, [el('summary', { text: 'Past winners' }), el('div', { class: 'mk-offers' }, past.map(row => { const one = seller(row, row.category === 'guild' && !feed.byId.has(row.name)), box = el('details', { class: 'mk-offer' }, [el('summary', {}, [one.pic, el('span', {}, [one.name, el('small', { text: 'Week of ' + day(row.week, false) + (row.confirmed ? ' \u2022 Confirmed' : '') })]), el('span', { class: 'mk-price' }, [Number.isFinite(row.gold) ? el('b', {}, [coin(number(Math.round(row.gold)))]) : null].filter(Boolean))])]);
      box.addEventListener('toggle', function onCardToggle() { if (!box.open || box.children.length > 1) return; const [button, panel] = shareButton(cardFor(row, row.week), one.name); box.append(el('div', { class: 'mk-more' }, [el('p', { text: soldBy(row) }), bestOf(row), el('div', { class: 'gd-tags' }, [el('a', { class: 'btn btn-gold', href: one.href, text: 'See the stall' }), button]), panel].filter(Boolean))); }); return box; }))]) : null].filter(Boolean);
    };
    return renderWeek();
  }

  return sales ? week() : [none('Sales records are unavailable right now.')];
}
