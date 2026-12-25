/* Pieces shared by Achievements, Roadmap, Polls, Creators and the Museum. */
import { api, el } from './community-dom.js';
export const one = name => document.querySelector('[data-mv-' + name + ']'), every = name => [...document.querySelectorAll('[data-mv-' + name + ']')];
export const PREVIEW = document.documentElement.hasAttribute('data-preview-root');
/* The page carries a reference copy for the design preview. The live site only ever shows what its own feed publishes. */
export async function records(kind) { return PREVIEW ? JSON.parse(one('items').textContent) : (await api(kind)).items; }
export const none = text => el('p', { class: 'mv-none', text });
export function press(nodes, picked) { nodes.forEach(node => node.setAttribute('aria-pressed', String(node === picked))); }
/* Filter chips with a count each; an empty one is left out. */
export function chips(host, rows, now, pick) {
  host.replaceChildren(...rows.filter(row => row[2] > 0 || row[0] === now).map(([key, text, count]) => {
    const chip = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(key === now) }, [text + ' ', el('small', { text: count })]);
    chip.addEventListener('click', () => { press([...host.children], chip); pick(key); }); return chip;
  }));
}
export function failed(host, error) { host.replaceChildren(el('p', { class: 'panel exact-empty', role: 'status', text: error.message })); }
export function show(node) { const box = node.getBoundingClientRect(); if (box.top < 70 || box.top > innerHeight * 0.6) node.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
