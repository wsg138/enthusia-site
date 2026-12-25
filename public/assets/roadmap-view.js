/* Roadmap: one stage at a time, filtered by what you care about. */
import { api, el } from './community-dom.js';
import { icon } from './page-kit.js';
import { one, every, none, chips, failed } from './more-kit.js';
const AREAS = [['world', 'World', 'grass_block'], ['guilds', 'Guilds', 'white_banner'], ['pvp', 'PvP', 'iron_sword'], ['building', 'Building', 'bricks'], ['economy', 'Economy', 'raw_gold']], STAGE = { live: ['Live', 'tag-good'], next: ['Coming next', 'tag-gold'], later: ['Planned', 'tag-plain'] };
const EMPTY = { live: 'Nothing live for that yet.', next: 'Nothing coming up for that yet.', later: 'Nothing planned for that yet.' };
let stage = 'live', area = '', items = [];
const of = (s, a = area) => items.filter(item => item.stage === s && (!a || item.area === a));
function draw() {
  every('stage').forEach(button => { button.setAttribute('aria-pressed', String(button.dataset.mvStage === stage)); button.querySelector('small').textContent = of(button.dataset.mvStage).length; });
  const list = of(stage), elsewhere = Object.keys(STAGE).filter(s => s !== stage && of(s).length);
  one('list').replaceChildren(...(list.length ? list.map(item => { const where = AREAS.find(a => a[0] === item.area); return el('li', { class: 'panel mv-item' }, [icon(item.icon ?? where?.[2] ?? 'filled_map'), el('div', {}, [el('h3', { text: item.title }), item.body ? el('p', { text: item.body }) : null, el('div', { class: 'gd-tags' }, [el('span', { class: 'tag ' + STAGE[stage][1], text: item.when ?? STAGE[stage][0] }), where ? el('span', { class: 'tag tag-plain', text: where[1] }) : null, ...(item.links ?? []).map(([href, text]) => el('a', { href, text }))])])]); }) : [el('li', { class: 'panel mv-item' }, [none(EMPTY[stage] + (elsewhere.length ? ' Look under ' + elsewhere.map(s => ({ live: 'Live now', next: 'Coming next', later: 'Later' })[s]).join(' or ') + '.' : ''))])]));
}
every('pic').forEach(node => node.replaceWith(icon(node.dataset.mvPic)));
every('stage').forEach(button => button.addEventListener('click', () => { stage = button.dataset.mvStage; draw(); }));
try {
  items = (await api('roadmap')).items.map(item => item.stage ? item : { stage: item.tags?.find(tag => STAGE[tag]) ?? 'later', area: item.category?.toLowerCase() ?? 'building', title: item.title, body: item.body, links: item.target ? [[item.target, 'Read more']] : [] });
  chips(one('areas'), [['', 'All', items.length], ...AREAS.map(([key, text]) => [key, text, items.filter(item => item.area === key).length])], '', key => { area = key; if (!of(stage).length) stage = Object.keys(STAGE).find(s => of(s).length) ?? stage; draw(); });
  draw();
} catch (error) { failed(one('list'), error); }
