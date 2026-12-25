/* Vote: remembers the sites opened today, opens the next one, and copies the player's name for them. Every link works without this. */
const $ = name => document.querySelector('[data-v-' + name + ']'), sites = [...document.querySelectorAll('.vt-site')], KEY = 'enthusia-votes', NAME = 'enthusia-vote-name';
const store = { get(key) { try { return localStorage.getItem(key); } catch { return null; } }, set(key, value) { try { localStorage.setItem(key, value); } catch { /* it lasts for this visit only */ } } };
const today = () => { const now = new Date(); return now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate(); };
let date = today(), done = new Set();
function recall() { date = today(); try { const saved = JSON.parse(store.get(KEY)); done = new Set(saved?.date === date && Array.isArray(saved.sites) ? saved.sites.filter(link => sites.some(site => site.href === link)) : []); } catch { done = new Set(); } }
const next = () => sites.find(site => !done.has(site.href));
function draw() {
  for (const site of sites) { const ticked = done.has(site.href); site.classList.toggle('done', ticked); site.querySelector('.vt-go').textContent = ticked ? 'Opened' : 'Vote'; }
  $('count').textContent = done.size + ' / ' + sites.length; $('bar').replaceChildren(...sites.map((_, i) => { const part = document.createElement('i'); if (i < done.size) part.className = 'on'; return part; }));
  $('line').textContent = !done.size ? sites.length + ' sites. Vote on as many as you like.' : done.size < sites.length ? sites.length - done.size + ' left to open today.' : 'All ' + sites.length + ' opened today. Thank you!';
  $('next').disabled = !next(); $('next').textContent = next() ? 'Open next site' : 'All done today'; $('reset').hidden = !done.size;
}
const myName = () => { const name = $('name').value.trim(); return /^[.*]?\w{2,16}$/.test(name) ? name : ''; };
function opened(site) { if (date !== today()) recall(); done.add(site.href); store.set(KEY, JSON.stringify({ date, sites: [...done] })); if (myName()) navigator.clipboard?.writeText(myName()).catch(() => { /* they can still type it */ }); draw(); }
for (const site of sites) { site.addEventListener('click', () => opened(site)); site.addEventListener('auxclick', event => { if (event.button === 1) opened(site); }); }
$('next').addEventListener('click', () => { if (date !== today()) recall(); next()?.click(); });
$('reset').addEventListener('click', () => { done.clear(); store.set(KEY, ''); draw(); $('next').focus(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { recall(); draw(); } });
window.addEventListener('storage', event => { if (event.key === KEY) { recall(); draw(); } });

/* ---- standings: days left this month, and the player's own row ---- */
const board = document.querySelector('[data-monthly-vote-rows]');
function mine() { const name = myName().toLowerCase(); for (const row of board.children) row.classList.toggle('mine', Boolean(name) && row.querySelector('a')?.textContent.toLowerCase() === name); }
const now = new Date(), days = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - now) / (24 * 60 * 60 * 1000));
$('left').textContent = 'Resets in ' + days + (days === 1 ? ' day' : ' days') + ', on the 1st at midnight UTC.';
new MutationObserver(mine).observe(board, { childList: true });
$('name').value = store.get(NAME) ?? ''; $('name').addEventListener('input', () => { store.set(NAME, $('name').value.trim()); mine(); });
for (const name of ['count', 'bar', 'tools', 'note']) $(name).hidden = false;
recall(); draw(); mine();
