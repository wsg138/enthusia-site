/* Gallery: small tiles, one full-screen viewer. Approved player screenshots join in front, as before. */
import { readGallery } from './gallery-slides.js';
const host = document.querySelector('[data-gv-tiles]'), show = document.querySelector('[data-gv-show]'), tabs = document.querySelector('.gv-tabs');
const pic = show.querySelector('img'), at = name => show.querySelector('[data-gv-' + name + ']');
let kind = '*', now = null;
const every = () => [...host.children], seen = () => every().filter(t => !t.hidden);
function filter(value) {
  kind = value; tabs.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.gv === kind)));
  every().forEach(t => { t.hidden = kind !== '*' && !t.dataset.kind.split(' ').includes(kind); });
  // a few large pictures keep the wall lively; as many as it takes to fill the last row
  const list = seen(), wide = getComputedStyle(host).gridTemplateColumns.split(' ').length, fits = [...Array(Math.ceil(list.length / 3) + 1).keys()].slice(1).filter(b => (list.length + 3 * b) % wide === 0).sort((a, b) => Math.abs(a - list.length / 8) - Math.abs(b - list.length / 8))[0] ?? 1, gap = Math.ceil(list.length / fits);
  list.forEach((t, i) => t.classList.toggle('big', i % gap === 0));
  every().filter(t => t.classList.contains('big') && !t.hidden).forEach(t => { t.firstElementChild.src = t.dataset.full; });
}
function put(tile) {
  now = tile; const list = seen(), i = list.indexOf(tile);
  pic.src = tile.dataset.full; pic.alt = tile.dataset.alt; at('at').textContent = i + 1 + ' / ' + list.length; at('title').textContent = tile.dataset.title;
  at('text').textContent = tile.dataset.text ?? ''; at('text').hidden = !tile.dataset.text;
  const next = list[(i + 1) % list.length]; new Image().src = next.dataset.full;
}
const step = by => { const list = seen(); put(list[(list.indexOf(now) + by + list.length) % list.length]); };
host.addEventListener('click', event => { const tile = event.target.closest('.gv-tile'); if (!tile) return; put(tile); show.showModal(); document.documentElement.style.overflow = 'hidden'; });
tabs.addEventListener('click', event => { const chip = event.target.closest('.chip'); if (chip) filter(chip.dataset.gv); });
show.querySelectorAll('[data-gv-step]').forEach(b => b.addEventListener('click', () => step(+b.dataset.gvStep)));
at('close').addEventListener('click', () => show.close());
show.addEventListener('click', event => { if (event.target === show) show.close(); });
show.addEventListener('close', () => { document.documentElement.style.overflow = ''; now?.focus(); });
show.addEventListener('keydown', event => { if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1); });
let from = null;
pic.addEventListener('pointerdown', e => { from = e.clientX; }); pic.addEventListener('dragstart', e => e.preventDefault());
pic.addEventListener('pointerup', e => { if (from === null) return; const by = e.clientX - from; from = null; if (Math.abs(by) > 40) step(by < 0 ? 1 : -1); else step(e.clientX > innerWidth / 2 ? 1 : -1); });
pic.addEventListener('pointercancel', () => { from = null; });
filter('*'); matchMedia('(max-width:620px)').addEventListener('change', () => filter(kind)); matchMedia('(max-width:900px)').addEventListener('change', () => filter(kind));
readGallery().then(entries => {
  if (!entries.length) return;
  host.prepend(...entries.map(entry => { const tile = every()[0].cloneNode(true); Object.assign(tile.dataset, { kind: entry.filter, full: entry.url, alt: entry.title, title: entry.title, text: entry.caption }); tile.querySelector('img').src = entry.url; tile.querySelector('span').textContent = entry.title; return tile; }));
  const count = v => every().filter(t => v === '*' || t.dataset.kind.split(' ').includes(v)).length;
  for (const [value, text] of [['Community', 'From players'], ['Mapart', 'Mapart']]) if (count(value)) { const chip = tabs.firstElementChild.cloneNode(true); chip.dataset.gv = value; chip.firstChild.textContent = text + ' '; tabs.append(chip); }
  tabs.querySelectorAll('.chip').forEach(c => { c.querySelector('small').textContent = count(c.dataset.gv); }); filter(kind);
}).catch(() => { /* the server's own pictures are already here */ });
