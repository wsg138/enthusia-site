/* Rank tags as the server prints them: bold, with one colour per letter (EnthusiaDonor's rank formats). */
import { el } from './community-dom.js';
const mix = (a, b, n) => Array.from({ length: n }, (_, i) => [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * i / (n - 1))));
const LOOK = {
  Avid: ['00C4FF', '17CCFF', '2ED3FF', '44DBFF', '5BE2FF', '72EAFF'],
  Devotee: ['0007FF', '070CFF', '0E12FF', '1417FF', '1B1DFF', '2222FF', '2927FF', '2F2DFF', '3632FF']
};
const COLOURS = { Glorious: mix([255, 17, 10], [199, 0, 0], 10) };
for (const [rank, list] of Object.entries(LOOK)) COLOURS[rank] = list.map(hex => [0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16)));
export const hasTag = rank => Object.hasOwn(COLOURS, rank);
export function rankTag(rank) {
  const tag = el('span', { class: 'rk' }); tag.setAttribute('role', 'img'); tag.setAttribute('aria-label', '[' + rank + ']');
  tag.append(...[...'[' + rank + ']'].map((letter, i) => {
    const node = el('span', { text: letter }), colour = COLOURS[rank][i];
    node.style.color = 'rgb(' + colour + ')'; node.style.setProperty('--sh', 'rgb(' + colour.map(c => c >> 2) + ')'); return node;
  }));
  return tag;
}
