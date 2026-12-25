/* Events: the next start on stage with a countdown, a month to tap through, and past events linked to their trophies.
Same feeds as before: competitions, event schedule, event results, KOTH matches, and the KOTH rotation in koth-calendar.js. */
import { nextKothSlots, kothEntries } from './koth-calendar.js';
import { api, el } from './community-dom.js';
import { act, head, icon } from './page-kit.js';
const element = name => document.querySelector('[data-ec-' + name + ']'), still = matchMedia('(prefers-reduced-motion:reduce)');
const PERIODS = { upcoming: 'Upcoming', active: 'Active', past: 'Past' };
const STAGES = { UPCOMING: ['upcoming', 'Entries open', 'submissionsOpenAt'], SUBMISSIONS_OPEN: ['active', 'Entries close', 'submissionsCloseAt'], REVIEW: ['active', 'Review closes', 'reviewCloseAt'], VOTING: ['active', 'Voting closes', 'votingCloseAt'], JUDGING: ['active', 'Judging closes', 'judgingCloseAt'], RESULTS_READY: ['active', 'Results pending', 'resultsPublishedAt'], COMPLETED: ['past', 'Completed', 'resultsPublishedAt'], ARCHIVED: ['past', 'Archived', 'resultsPublishedAt'] };
const LOOKS = [[/koth|king of the hill|blitz/i, 'golden_helmet', 'slide-23'], [/end of the world/i, 'end_crystal', 'slide-09'], [/end/i, 'dragon_egg', 'slide-03'], [/pvp|tournament|duel/i, 'diamond_sword', 'duel-arena'], [/media|video/i, 'spyglass', 'slide-01'], [/mapart/i, 'filled_map', 'slide-21'], [/build/i, 'bricks', 'slide-12']];
const look = title => LOOKS.find(([match]) => match.test(title)) ?? [0, 'clock', 'slide-01'], shot = name => 'url("' + new URL('screenshots/' + name + '.webp', import.meta.url).href + '")';
const HOUR = 3600000, plain = text => text.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, ''), date = value => { const d = value ? new Date(value) : null; return d && Number.isFinite(d.valueOf()) ? d : null; };
const clock = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), long = d => d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }), short = d => d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }), same = (a, b) => a.toDateString() === b.toDateString();
const midnight = (d, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
let entries = [], koth = [], delayed = false, month = midnight(new Date()), picked = null, next = null, guilds = new Map(), trophies = new Map();
const silent = new Set(), missing = [];
let period = new URL(location.href).searchParams.get('status'); if (!Object.hasOwn(PERIODS, period)) period = 'upcoming';
month.setDate(1);

/* Every KOTH start between two times, walked with the site's own rotation. */
function slots(from, to) {
  const rows = []; let at = from;
  for (let n = 0; n < 40; n++) { const row = nextKothSlots(new Date(at)).sort((a, b) => a.date - b.date)[0]; if (!row || row.date >= to) break; rows.push(row); at = row.date.valueOf(); }
  return rows;
}
const live = () => koth.find(row => row.period === 'active' && Date.now() - row.date <= 300000);

/* ---- the stage ---- */
function stage() {
  const now = live(), soon = now ?? [...nextKothSlots(new Date()), ...entries.filter(row => row.period === 'upcoming' && row.date > new Date())].sort((a, b) => a.date - b.date)[0];
  next = soon; element('stage').hidden = !soon; if (!soon) return;
  const [, pic, bg] = look(soon.title), back = el('i'), [name, place] = soon.title.split(' · '), after = slots(soon.date.valueOf(), new Date(soon.date.valueOf() + 80 * HOUR)).slice(0, 3); back.style.backgroundImage = shot(bg);
  const last = koth.find(row => row.period === 'past');
  const eventHeader = () => (el('div', { class: 'ec-next' }, [
    el('span', { class: 'tag ' + (now ? 'tag-red' : 'tag-gold'), text: now ? 'Live now' : 'Next event' }), el('h2', {}, [icon(pic), name]), el('p', { text: [place, now ? 'Started ' + clock(soon.date) : soon.timed ? long(soon.date) + ' at ' + clock(soon.date) : long(soon.date)].filter(Boolean).join(' · ') }),
    now ? el('p', { class: 'ec-go', text: 'The hill is open. Get in there!' }) : el('div', { class: 'ec-count', role: 'timer', 'aria-label': 'Time until it starts' }, ['Days', 'Hours', 'Minutes', 'Seconds'].map(unit => el('span', {}, [el('b', { 'data-ec-unit': unit, text: '0' }), unit]))),
  el('div', { class: 'ec-acts' }, [now ? null : act('btn btn-gold', 'Add to calendar', save), act('btn btn-dark', 'How it works', () => guide(/koth|king|blitz/i.test(soon.title) ? 'king-of-the-hill' : null, true))].filter(Boolean))]));
  element('stage').replaceChildren(...[el('div', { class: 'mh-shot', 'aria-hidden': 'true' }, [back]), eventHeader(),
  !now && after.length ? el('div', { class: 'ec-after' }, [el('b', { text: 'After that' }), el('ul', { role: 'list' }, after.map(row => el('li', {}, [el('span', { text: row.title.split(' · ')[0] }), el('span', { text: (same(row.date, new Date()) ? 'Today' : same(row.date, midnight(new Date(), 1)) ? 'Tomorrow' : row.date.toLocaleDateString(undefined, { weekday: 'long' })) + ', ' + clock(row.date) })]))), el('p', { text: 'Shown in your own time. Check /koth schedule in-game for changes.' }), last ? el('p', { text: ['Latest match', last.label, last.summary].filter(Boolean).join(' · ') }) : null].filter(Boolean)) : null].filter(Boolean));
  tick();
}
function tick() {
  if (!next || live()) return; const left = Math.max(0, next.date - Date.now()), s = Math.floor(left / 1000), parts = { Days: Math.floor(s / 86400), Hours: Math.floor(s / 3600) % 24, Minutes: Math.floor(s / 60) % 60, Seconds: s % 60 };
  for (const node of element('stage').querySelectorAll('[data-ec-unit]')) { const n = String(parts[node.dataset.ecUnit]).padStart(node.dataset.ecUnit === 'Days' ? 1 : 2, '0'); if (node.textContent !== n) node.textContent = n; if (node.dataset.ecUnit === 'Days') node.parentElement.hidden = !parts.Days; }
  if (!left) { stage(); draw(); }
}
/* A calendar file with a 10 minute reminder; works with phone and desktop calendars. */
function save() {
  const at = d => d.toISOString().replace(/[-:]|\.\d+/g, ''), text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Enthusia SMP//Events//EN', 'BEGIN:VEVENT', 'UID:' + next.date.valueOf() + '@enthusia.info', 'DTSTAMP:' + at(new Date()), 'DTSTART:' + at(next.date), 'DTEND:' + at(new Date(next.date.valueOf() + HOUR)), 'SUMMARY:Enthusia SMP: ' + next.title.replace(' · ', ' at '), 'DESCRIPTION:Check /koth schedule in-game for changes.', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Starts in 10 minutes', 'TRIGGER:-PT10M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar' })), link = el('a', { href: url, download: 'enthusia-event.ics' }); link.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---- the month ---- */
function days() {
  const grid = element('days'), now = new Date(), rows = [...entries, ...koth]; element('month').textContent = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  grid.replaceChildren(...['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(text => el('span', { text })), ...Array.from({ length: month.getDay() }, () => el('span')));
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  for (let n = 1; n <= count; n++) {
    const d = new Date(month.getFullYear(), month.getMonth(), n), here = rows.filter(row => row.date && same(row.date, d)), open = here.length || d >= midnight(now);
    const node = open ? act('ec-day', String(n), () => { picked = picked && same(picked, d) ? null : d; draw(); grid.querySelector('[data-n="' + n + '"]')?.focus({ preventScroll: true }); if (innerWidth <= 960) element('title').scrollIntoView({ block: 'center', behavior: still.matches ? 'auto' : 'smooth' }); }) : el('span', { class: 'ec-day', text: String(n) });
    const markDay = () => {
      node.dataset.n = n; if (same(d, now)) node.setAttribute('aria-current', 'date'); if (here.length) node.classList.add(here.some(row => row.period !== 'past') ? 'on' : 'won');
      if (open) { node.setAttribute('aria-pressed', String(Boolean(picked && same(picked, d)))); node.setAttribute('aria-label', short(d) + (here.length ? ' · ' + here.map(row => row.title).join(', ') : '')); } grid.append(node);
    };
    markDay();
  }
}

/* ---- the list ---- */
const OLD_GUILDS = ['Dogeclan', 'Kingsmould', 'OverHeaven'];   // disbanded, so no longer in the guild feed
const face = name => { const guild = guilds.get(plain(name)) ?? (OLD_GUILDS.includes(name) ? { name } : null), kit = window.EnthusiaGuildBannerRenderer, pic = guild?.banner && kit?.create(guild.banner, guild.name + ' banner'); if (!guild) return head(name); const host = el('span', { class: 'bn' }); if (pic) { pic.style.cssText = 'width:100%;height:100%;border:0'; host.append(pic); } else host.append(el('b', { text: guild.name[0] })); return host; };
function entry(row) {
  const [, pic, bg] = look(row.title), won = trophies.get(plain(row.title)), thumb = el('span', { class: 'ec-thumb', 'aria-hidden': 'true' }); thumb.style.backgroundImage = shot(bg);
  return el('li', { class: 'panel ec-row', id: row.id, tabindex: '-1' }, [thumb, el('div', {}, [
      el('h3', {}, [icon(pic), row.title]), el('p', { class: 'ec-when', text: [row.label, row.date && (row.timed ? long(row.date) + ', ' + clock(row.date) : short(row.date))].filter(Boolean).join(' · ') }), row.summary && !row.id?.startsWith('winterfell') ? el('p', { text: row.summary }) : null,
      won?.names.length ? el('span', { class: 'ec-faces', 'aria-hidden': 'true' }, won.names.slice(0, 4).map(face)) : null,
  won ? el('a', { class: 'btn btn-gold', href: 'halloffame.html#' + encodeURIComponent(won.id), text: 'See the trophy' }) : row.href ? el('a', { class: 'btn btn-gold', href: row.href, text: 'View competition' }) : null].filter(Boolean))]);
}
function notes(list) {
  const out = []; if (delayed) out.push('KOTH updates are delayed. Check /koth in-game.');
  const scheduleMissing = () => (!picked && period === 'upcoming' && silent.has('Event schedule'));
  if (scheduleMissing()) out.push('Other server event times haven\u2019t been posted yet.'); const resultsMissing = () => (!picked && period === 'past' && silent.has('Event results'));
  if (resultsMissing()) out.push('Recent server results haven\u2019t been posted yet.');
  if (missing.length) out.push('Temporarily unavailable: ' + missing.join(', ') + '.'); if (!list) out.unshift(picked ? 'Nothing listed for this day.' : 'No ' + period + ' events right now.'); return out.join(' ');
}
const all = () => entries.concat(koth.filter(row => row.period !== 'active' || row === live()));
const of = key => { const rows = all().filter(row => row.period === key); if (key === 'upcoming') rows.push(...nextKothSlots(new Date())); return rows.sort((a, b) => !a.date || !b.date ? Number(!!b.date) - Number(!!a.date) : key === 'past' ? b.date - a.date : a.date - b.date); };
function draw() {
  const rows = picked ? [...all().filter(row => row.date && same(row.date, picked)), ...slots(Math.max(Date.now(), picked.valueOf() - 1), midnight(picked, 1))].sort((a, b) => a.date - b.date) : of(period);
  element('tabs').replaceChildren(...Object.entries(PERIODS).map(([key, text]) => { const node = act('chip', text + ' ' + of(key).length, () => { period = key; picked = null; const url = new URL(location.href); url.searchParams.set('status', key); url.hash = ''; history.replaceState(null, '', url); const first = of(key).find(row => row.date)?.date ?? new Date(); month = new Date(first.getFullYear(), first.getMonth(), 1); draw(); element('tabs').querySelector('[aria-pressed=true]').focus(); }); node.setAttribute('aria-pressed', String(!picked && key === period)); return node; }));
  element('title').textContent = picked ? long(picked) : PERIODS[period]; element('list').replaceChildren(...rows.map((row, i) => entry(picked && row.id?.startsWith('winterfell') ? { ...row, id: row.id + '-' + i } : row))); const text = notes(rows.length); element('note').hidden = !text; element('note').textContent = text; days();
}
for (const [name, step] of [['prev', -1], ['next', 1]]) element(name).addEventListener('click', () => { month.setMonth(month.getMonth() + step); days(); });

/* ---- the guides: written in the page, opened one at a time ---- */
const cards = [...document.querySelectorAll('.ec-guide')];
function guide(id, jump) {
  for (const card of cards) { const on = card.id === id; card.classList.toggle('open', on); card.querySelector('button')?.setAttribute('aria-expanded', String(on)); }
  if (jump) (document.getElementById(id) ?? element('guides')).scrollIntoView({ block: 'center', behavior: still.matches ? 'auto' : 'smooth' });
}
for (const card of cards) { const title = card.querySelector('h3'), button = act('', title.textContent, () => guide(card.classList.contains('open') ? null : card.id)); button.prepend(icon(card.dataset.icon)); title.replaceChildren(button); }
element('guides').classList.add('ready'); const follow = () => { const id = location.hash.slice(1); if (cards.some(card => card.id === id)) guide(id, true); else document.getElementById(id)?.focus(); }; window.addEventListener('hashchange', follow); guide(null);

/* ---- feeds ---- */
async function json(path) { const answer = await fetch(path); if (!answer.ok) throw new Error('Feed unavailable'); return answer.json(); }
async function load() {
  const contest = item => { const step = STAGES[item.lifecycleState]; return step && item.slug ? { period: step[0], label: step[1], date: date(item.config?.schedule?.[step[2]]), title: item.title, summary: item.config?.public?.summary, href: 'competitions/detail.html?competition=' + encodeURIComponent(item.slug) } : null; };
  const feeds = [['Competition schedule', '/api/competitions', data => data.competitions.map(contest).filter(Boolean)],
    ['Event schedule', '/api/events/schedule', data => [['Server event', data.physicalEvents?.nextEventAt], ['Event voting', data.physicalEvents?.nextVoteAt], ['Chat event', data.chatEvents?.nextChatEventAt]].map(([title, value]) => ({ title, date: date(value), period: 'upcoming', label: 'Scheduled', timed: true })).filter(row => row.date >= new Date())],
    ['Event results', '/api/events/stats', data => data.recentEvents.map(item => ({ title: item.eventType, date: date(item.date), period: 'past', summary: item.winner ? 'Winner · ' + item.winner : '', label: 'Result' }))],
  ['Historical results', new URL('event-results.json', import.meta.url), data => data.map(item => ({ ...item, date: date(item.date + 'T12:00:00'), period: 'past', label: 'Result' }))]];
  silent.clear(); missing.length = 0; const answers = await Promise.allSettled(feeds.map(async ([name, url, read]) => { const data = await json(url); if (data.status === 'unpublished') { silent.add(name); return []; } if (data.ok === false) throw new Error('Feed unavailable'); return read(data); }));
  entries = answers.flatMap((answer, i) => { if (answer.status === 'fulfilled') return answer.value; missing.push(feeds[i][0]); return []; }); entries.forEach((row, i) => { row.id = 'calendar-entry-' + i; }); stage(); draw();
}
async function match() {
  if (document.hidden) return; const was = JSON.stringify([koth, delayed]);
  try { const data = await json('/api/events/koth'), rows = kothEntries(data.matches, new Date()); if (!data.stale || rows.length) koth = rows; delayed = Boolean(data.stale); } catch { delayed = true; }
  if (JSON.stringify([koth, delayed]) !== was || next?.period === 'active' && !live()) { stage(); draw(); }
}
/* Trophies and guild banners are extras: the page works without them. */
async function extras() {
  const quiet = kind => api(kind).then(data => data.items ?? []).catch(() => []), [hall, set] = await Promise.all([quiet('halloffame'), quiet('guilds')]); guilds = new Map(set.map(guild => [plain(guild.name), guild]));
  for (const item of hall) { const at = item.title.indexOf(': '); if (item.category === 'Trophy wall' && at > 0) trophies.set(plain(item.title.slice(0, at)), { id: item.slug, names: item.title.slice(at + 2).split(/, | and /).filter(name => !/champion$/i.test(name)) }); } draw();
}
stage(); draw(); load().then(follow); match(); extras(); setInterval(tick, 1000); setInterval(match, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) { stage(); match(); } });
