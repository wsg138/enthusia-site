/* Store: try a rank on your own player. Buying still runs through exact-store.js, which this page only fills a name into. */
import { el } from './community-dom.js';
import { icon, body } from './page-kit.js';
import { rankTag } from './rank-tag.js';
const one = name => document.querySelector('[data-st-' + name + ']'), all = name => document.querySelectorAll('[data-st-' + name + ']');
const RANK = { avid: 'Avid', devotee: 'Devotee' }, KEY = 'enthusia-name';
const GEAR = { sign: 'item/netherite_sword', track: 'item/iron_sword', item: 'item/netherite_sword' };
let rank = 'avid', perk = 'colours', shown = '', wait, late;
const field = one('name'), checkout = document.querySelector('[data-on-change="setName"]');
const clean = () => field.value.trim(), name = () => clean() || 'Steve', valid = () => /^[^\s\p{C}]{1,32}$/u.test(clean());
try { field.value = localStorage.getItem(KEY) ?? ''; } catch { /* private window */ }
const bit = (text, colour) => { const node = el('span', { text }); if (colour) node.style.color = colour; return node; };
const says = { colours: () => [bit('GG everyone', '#ffdb2e')], item: () => [bit('look at '), bit('[Netherite Sword]', '#55ffff')], inv: () => [bit('[' + name() + '’s Inventory]', '#55ffff')], ender: () => [bit('[' + name() + '’s Ender Chest]', '#ff7bff')] };
function chat() {
  const host = one('chat'), who = [rankTag(RANK[rank]), ' ' + name() + ': '];
  if (perk === 'sign') host.replaceChildren(bit('Netherite Sword', '#55ffff'), el('br'), bit('Signed by ' + name(), '#ffdb2e'));
  else if (perk === 'track') host.replaceChildren(bit('Iron Sword', '#55ffff'), el('br'), bit('Player kills: 12', '#ff8f8f'));
  else if (perk === 'seen') host.replaceChildren(bit('Alex was last online 2 hours ago', '#ffdb2e'));
  else { const speak = Object.hasOwn(says, perk) ? says[perk] : null; host.replaceChildren(...who, ...(speak?.() ?? [bit('hello!')])); }
}
function player() {
  const gear = perk === 'shield' ? { shield: new URL('./screenshots/slide-22-thumb.webp', import.meta.url).href } : GEAR[perk] ? { hand: GEAR[perk] } : {};
  const key = name() + JSON.stringify(gear); clearInterval(late);
  if (key !== shown) { shown = key; const pic = body(name(), 'store-player'); pic.dataset.gear = JSON.stringify(gear); one('player').replaceChildren(pic); }
  // the 3D player may still be loading; hand it the pose once it is there
  const POSE = { sit: 'sit', lay: 'lay', twist: 'twist', shield: 'shield', sign: 'show', track: 'show', item: 'show' }[perk]; let tries = 0;
  const tell = () => { const model = one('player').querySelector('.player-model')?.model; if (model) { clearInterval(late); if (POSE) setTimeout(() => { if (model === one('player').querySelector('.player-model')?.model) model.do(({ sit: 'sit', lay: 'lay', twist: 'twist', shield: 'shield', sign: 'show', track: 'show', item: 'show' })[perk] ?? 'card'); }, key === shown && !tries ? 0 : 2400); else model.do(tries ? 'greet' : 'talk'); } else if (++tries > 80) clearInterval(late); };
  late = setInterval(tell, 120); tell();
}
function draw() {
  all('rank').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.stRank === rank))); all('list').forEach(l => { l.hidden = l.dataset.stList !== rank; });
  const list = document.querySelector('[data-st-list="' + rank + '"]'); let pick = list.querySelector('[data-st-perk="' + perk + '"]'); if (!pick) { perk = 'colours'; pick = list.firstElementChild; }
  all('perk').forEach(b => b.setAttribute('aria-pressed', String(b === pick)));
  one('say').replaceChildren(el('b', { text: pick.getAttribute('aria-label') }), ' ' + pick.dataset.text);
  one('tag').replaceChildren(rankTag(RANK[rank]), ' ' + name()); chat(); player();
}
document.querySelectorAll('[data-st-rk]').forEach(node => node.replaceChildren(rankTag(node.dataset.stRk)));
all('perk').forEach(b => { b.append(icon(b.dataset.icon).firstChild); b.addEventListener('click', () => { perk = b.dataset.stPerk; draw(); }); });
all('rank').forEach(b => b.addEventListener('click', () => { rank = b.dataset.stRank; draw(); }));
field.addEventListener('input', () => {
  if (checkout) { checkout.value = clean(); checkout.dispatchEvent(new Event('input', { bubbles: true })); checkout.dispatchEvent(new Event('change', { bubbles: true })); }
  try { valid() ? localStorage.setItem(KEY, clean()) : localStorage.removeItem(KEY); } catch { /* private window */ }
  clearTimeout(wait); wait = setTimeout(() => { if (valid() || !clean()) draw(); }, 500);
});
if (valid()) window.addEventListener('load', () => field.dispatchEvent(new Event('input')));
draw();
