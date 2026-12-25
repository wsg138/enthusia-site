/* About: one topic at a time, and a try-it for PieCloak's distance rules. */
import { el } from './community-dom.js';
import { icon } from './page-kit.js';
const one = name => document.querySelector('[data-ab-' + name + ']'), all = name => [...document.querySelectorAll('[data-ab-' + name + ']')];
document.querySelectorAll('.ab [data-icon]').forEach(spot => spot.replaceWith(icon(spot.dataset.icon)));
const has = key => all('tab').some(b => b.dataset.abTab === key);
function open(key, note) {
  all('tab').forEach(b => { const on = b.dataset.abTab === key; b.setAttribute('aria-pressed', String(on)); if (on && note) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  all('pane').forEach(p => { p.hidden = p.dataset.abPane !== key; }); if (note) history.replaceState(null, '', '#' + key);
}
all('tab').forEach(b => b.addEventListener('click', () => open(b.dataset.abTab, true)));
const follow = () => { const key = location.hash.slice(1); if (has(key)) { open(key); document.querySelector('.ab-tabs').scrollIntoView(); } };
addEventListener('hashchange', follow); follow();
all('copy').forEach(b => b.addEventListener('click', async () => { const note = b.querySelector('i'), before = note.dataset.text ??= note.textContent; try { await navigator.clipboard.writeText(b.dataset.abCopy); note.textContent = 'Copied!'; } catch { note.textContent = 'Hold the address to copy it'; } setTimeout(() => { note.textContent = before; }, 1800); }));
const THINGS = [['mob:villager', 'Villager', 1], ['shulker_box', 'Shulker box', 1], ['beacon', 'Beacon', 1], ['chest', 'Chest', 0]];
const range = one('range'), wall = one('wall');
one('see').replaceChildren(...THINGS.map(([pic, text]) => el('figure', {}, [icon(pic), el('figcaption', { text }), el('small')])));
function look() {
  const far = +range.value, hidden = far > 48 || far > 24 && wall.checked;
  one('far').textContent = far + (far === 1 ? ' block' : ' blocks');
  [...one('see').children].forEach((f, i) => { const gone = hidden && THINGS[i][2]; f.classList.toggle('gone', !!gone); f.querySelector('small').textContent = gone ? 'Hidden' : THINGS[i][2] ? 'Sent' : 'Never hidden'; });
  one('say').textContent = far <= 24 ? 'Up to 24 blocks away, everything is always sent. PieCloak does not hide what is close by.' : far <= 48 ? (wall.checked ? 'From 24 to 48 blocks, the server checks your view. Three solid blocks in the way are enough to hide it.' : 'From 24 to 48 blocks, the server checks your view. Nothing is in the way, so you can see it.') : 'Past 48 blocks, it stays hidden until you move closer.';
}
range.addEventListener('input', look); wall.addEventListener('change', look); look();
