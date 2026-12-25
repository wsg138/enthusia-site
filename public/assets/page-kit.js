/* Small pieces shared by the Guilds and Matches pages. */
import { el } from './community-dom.js';
import { playerSkinUrl } from './player-skin-url.js';
import SHEETS from './item-icons.js';
const ART = new URL('./market/minecraft/vanilla/textures/', import.meta.url);
export const art = name => el('img', { class: 'px', src: new URL(name + '.png', ART).href, alt: '', width: 16, height: 16 });
export const slot = name => el('span', { class: 'slot tl-slot', 'aria-hidden': 'true' }, [art(name)]);
export const head = name => el('img', { class: 'px', src: playerSkinUrl(name, 64), alt: '', width: 32, height: 32, loading: 'lazy' });
export const body = (name, cls) => el('img', { class: 'px ' + cls, src: playerSkinUrl(name, 96, 'body'), alt: name, width: 96, height: 192 });
export const stat = (icon, value, label) => el('div', { class: 'gd-stat' }, [slot(icon), el('div', {}, [el('b', { text: value }), el('small', { text: label })])]);
export function act(cls, text, run) { const node = el('button', { class: cls, type: 'button', text }); node.addEventListener('click', run); return node; }
export const number = value => value.toLocaleString('en-US');
export const day = (value, year = true) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const WIDE = 48, KIND = ['', ' it-block', ' it-block it-more'], spot = new Map(SHEETS.flatMap((names, sheet) => names.map((name, i) => [name, [sheet, i % WIDE, Math.floor(i / WIDE), Math.ceil(names.length / WIDE)]])));
/* Flat items stay at whole multiples of 16px so their pixels stay square; blocks are 64px art scaled smoothly to fill the slot. */
/* One item, block or mob ('mob:zombie') from the sprite sheet, in a slot. */
export function icon(name) {
  const at = spot.get(name), node = el('span', { class: 'slot tl-slot', 'aria-hidden': 'true' });
  if (!at) node.append(art('item/filled_map')); else { const [sheet, x, y, rows] = at, pic = el('i', { class: 'it-icon' + KIND[sheet] }); pic.style.backgroundSize = `${WIDE * 100}% ${rows * 100}%`; pic.style.backgroundPosition = `${x / (WIDE - 1) * 100}% ${rows > 1 ? y / (rows - 1) * 100 : 0}%`; node.append(pic); }
  return node;
}
/* The game colours a grey overlay for a potion's liquid; so does this. */
const BOTTLES = { potion: 'item/potion', splash: 'item/splash_potion', lingering: 'item/lingering_potion' }, loaded = new Map();
const load = name => { if (!loaded.has(name)) { const pic = art(name); loaded.set(name, pic.decode().then(() => pic)); } return loaded.get(name); };
export function potion(colour, kind = 'splash') {
  const canvas = el('canvas', { class: 'mx-pot', width: 16, height: 16, 'aria-hidden': 'true' });
  Promise.all([load('item/potion_overlay'), load(BOTTLES[kind])]).then(([liquid, bottle]) => { const pen = canvas.getContext('2d'), draw = pic => pen.drawImage(pic, 0, 0, 16, 16, 0, 0, 16, 16); draw(liquid); pen.globalCompositeOperation = 'multiply'; pen.fillStyle = colour; pen.fillRect(0, 0, 16, 16); pen.globalCompositeOperation = 'destination-in'; draw(liquid); pen.globalCompositeOperation = 'source-over'; draw(bottle); }).catch(() => {});
  return canvas;
}
/* Prestige: a guild starts again at level 0, but each prestige is worth the 100 levels it gave up. */
export const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
export const tier = guild => Number.isInteger(guild?.prestige) && guild.prestige > 0 ? Math.min(guild.prestige, 6) : 0;
export const fullLevel = guild => tier(guild) && guild.level <= 100 ? guild.prestige * 100 + guild.level : guild.level ?? 0;
export const badge = (n, name = true) => n ? el('span', { class: 'pr', title: 'Prestige ' + ROMAN[n] }, [el('img', { class: 'px', src: new URL('./prestige/badge-' + n + '.png', import.meta.url).href, alt: name ? '' : 'Prestige ' + ROMAN[n], width: 32, height: 32 }), name ? el('span', { text: 'Prestige ' + ROMAN[n] }) : null].filter(Boolean)) : null;

export function randomEntry(entries) {
  const [sample] = crypto.getRandomValues(new Uint32Array(1));
  return entries[Math.floor(sample / (2 ** 32) * entries.length)];
}
