/* Mapart Museum: a wall to walk along, and one piece up close beside a player, one map to a block. */
import { api, el } from './community-dom.js';
import { body, icon } from './page-kit.js';
import { one, every, PREVIEW, none, chips, press, failed, show } from './more-kit.js';
let wing = '', now = 0, items = [];
const map = item => { const node = el('span', { class: 'map ' + (item.cls ?? '') }); node.style.setProperty('--cols', item.w); node.style.setProperty('--rows', item.h); if (item.image) { node.style.background = 'url("' + item.image + '") center/contain no-repeat'; } return node; };
function pick(index, go) {
  now = index; const item = items[index], hang = el('div', { class: 'mv-hang' }, [el('span', { class: 'mv-frame' }, [map(item)]), body('Steve', 'mv-player')]);
  hang.style.setProperty('--w', item.w); hang.style.setProperty('--h', item.h);
  const facts = [['Size', item.w + ' x ' + item.h + (item.w * item.h === 1 ? ' map' : ' maps')], ['Wing', item.wing], item.where ? ['Find it', item.where] : null].filter(Boolean);
  one('piece').replaceChildren(hang, el('div', { class: 'mv-label' }, [el('h2', { class: 'gd-name', text: item.title }), el('p', { text: item.text }), el('dl', {}, facts.flatMap(([name, value]) => [el('dt', { text: name }), el('dd', { text: value })])), el('div', { class: 'mv-go' }, [['-1', 'Previous'], ['1', 'Next']].map(([by, text]) => { const button = el('button', { class: 'btn btn-dark', type: 'button', text }); button.addEventListener('click', () => { const list = shown(), at = list.indexOf(items[now]); pick(items.indexOf(list[(at + +by + list.length) % list.length])); }); return button; }))]));
  press([...one('wall').children], [...one('wall').children].find(node => node.item === item)); if (go) show(one('piece'));
}
const shown = () => items.filter(item => !wing || item.wing === wing);
function draw() {
  one('wall').replaceChildren(...shown().map(item => { const node = el('button', { class: 'mv-frame', type: 'button', 'aria-label': item.title + ', ' + item.wing }, [map(item)]); node.style.setProperty('--w', item.w); node.style.setProperty('--h', item.h); node.item = item; node.addEventListener('click', () => pick(items.indexOf(item), true)); return node; }));
  if (items.length) pick(Math.max(0, items.indexOf(shown().includes(items[now]) ? items[now] : shown()[0])));
}
every('pic').forEach(node => node.replaceWith(icon(node.dataset.mvPic)));
try {
  if (PREVIEW) items = JSON.parse(one('items').textContent);
  else { one('stand-in').hidden = true; items = (await api('museum')).items.map(item => ({ title: item.title, text: item.body ?? '', wing: item.category ?? 'Community', image: item.image, w: item.width ?? 1, h: item.height ?? 1 })); }
  if (!items.length) one('gallery').replaceChildren(none('The first pieces have not been hung yet.'));
  else { chips(one('wings'), [['', 'All', items.length], ...[...new Set(items.map(item => item.wing))].map(name => [name, name, items.filter(item => item.wing === name).length])], '', key => { wing = key; draw(); }); draw(); }
} catch (error) { failed(one('gallery'), error); }
