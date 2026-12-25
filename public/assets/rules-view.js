/* Rules: search, one section open at a time, and a mod checker. The page works without this script; nothing here changes a rule's words. */
import { el } from './community-dom.js';
import { act, icon } from './page-kit.js';
const element = id => document.getElementById(id), sections = [...document.querySelectorAll('.rl-sec')], rules = [...document.querySelectorAll('.rl-rule')], find = element('rl-find'), mod = element('rl-mod');
for (const spot of document.querySelectorAll('[data-icon]')) spot.replaceWith(icon(spot.dataset.icon));
const plain = text => text.toLowerCase().replace(/[\u2018\u2019]/g, "'");

/* ---- search ---- */
const clean = rule => { for (const mark of rule.querySelectorAll('mark')) { const parent = mark.parentNode; mark.replaceWith(mark.textContent); parent.normalize(); } };
function paint(rule, word) {
  const walk = document.createTreeWalker(rule, NodeFilter.SHOW_TEXT), nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (let node of nodes) for (let at = plain(node.data).indexOf(word); at >= 0; at = plain(node.data).indexOf(word)) { const hit = node.splitText(at), rest = hit.splitText(word.length), mark = el('mark'); hit.replaceWith(mark); mark.append(hit); node = rest; }
}
function search() {
  const words = plain(find.value).split(/\s+/).filter(word => word.length > 1); let total = 0;
  for (const rule of rules) { clean(rule); const text = plain(rule.textContent), hit = words.every(word => text.includes(word)); rule.hidden = !hit; if (hit) { total++; for (const word of words) paint(rule, word); } }
  function updateSections() {
    for (const [i, section] of sections.entries()) { if (words.length) section.removeAttribute('name'); const any = section.querySelector('.rl-rule:not([hidden])'); section.hidden = !any; section.open = words.length ? Boolean(any) : i === 0; }
    if (!words.length) for (const section of sections) section.setAttribute('name', 'rules');
  }
  updateSections();
  const searchSummary = () => (!words.length ? 'Or open a section below.' : total ? total + (total === 1 ? ' rule' : ' rules') + ' found.' : 'No rule uses those words. If you are unsure, open a ticket.');
  element('rl-count').textContent = searchSummary();
}
find.addEventListener('input', search);

/* ---- links: #rule-6-6 and #conduct open the right place, and a rule's number copies its link ---- */
function follow() {
  const spot = document.getElementById(decodeURIComponent(location.hash.slice(1))), section = spot?.closest('.rl-sec'); if (!section) return;
  if (find.value) { find.value = ''; search(); } section.open = true; for (const rule of rules) rule.classList.toggle('now', rule === spot);
  requestAnimationFrame(() => (spot === section ? section : spot).scrollIntoView({ block: spot === section ? 'start' : 'center' }));
}
window.addEventListener('hashchange', follow);
document.addEventListener('click', async event => {
  const link = event.target.closest?.('a[href^="#rule-"]'); if (!link) return; if (link.getAttribute('href') === location.hash) follow();
  if (!link.classList.contains('rl-no')) return; const number = link.dataset.no ??= link.textContent;
  try { await navigator.clipboard.writeText(new URL(link.getAttribute('href'), location.href).href); link.textContent = 'Copied!'; setTimeout(() => { link.textContent = number; }, 1400); } catch { /* the link still opens */ }
});
/* A section opened further down should start at its title, not halfway. */
for (const section of sections) section.querySelector('summary').addEventListener('click', () => setTimeout(() => { if (section.open && section.getBoundingClientRect().top < 0) section.scrollIntoView({ block: 'start' }); }, 0));

/* ---- mod checker ----
[name, answer, rule, words to find in that rule, other names people type]. An entry only shows while its rule still names it,
so an edited rule can never disagree with this list; the reason shown is the rule's own sentence. */
const YES = ['Allowed', 'tag-good'], LIMIT = ['Allowed with limits', 'tag-gold'], NO = ['Not allowed', 'tag-red'];
const LIST = [...'Sodium,OptiFine,Lithium,FerriteCore,ImmediatelyFast,Entity Culling,Replay Mod,Freelook,Mouse Tweaks,AppleSkin,Simple Voice Chat,ShulkerBoxTooltip,Mod Menu,BetterF3'.split(',').map(name => [name, YES, '7-1', name, '']), ['Iris', YES, '7-1', 'Iris', 'shaders'], ['Shaders', YES, '7-1', 'shaders', 'iris'],
  ['Minimap', LIMIT, '7-1', 'minimap', 'xaero journeymap voxelmap map mod'], ['World map', LIMIT, '7-1', 'world map', 'xaero journeymap map mod'], ['Litematica', LIMIT, '7-2', 'Litematica is allowed', 'schematic hologram'], ['Tweakeroo', LIMIT, '7-2', 'Tweakeroo is allowed', ''],
  ['Autoclicker', LIMIT, '7-3', 'approved', 'auto clicker clicker afk'], ['Auto-reconnect', LIMIT, '4-3', 'auto-reconnect', 'autoreconnect'], ['Headless client', LIMIT, '4-3', 'headless client', 'afk client'], ['Chunk loader', LIMIT, '6-5', '', 'chunkloader'], ['Macros', LIMIT, '8-3', 'macros must', 'macro'], ['VPN', LIMIT, '4-4', 'VPN use', 'proxy'],
  ['X-Ray', NO, '8-1', 'X-Ray', 'xray'], ['ESP', NO, '8-1', 'ESP', 'wallhack'], ['Tracers', NO, '8-1', 'tracers', ''], ['Cave or ore finder', NO, '8-1', 'ore finders', ''], ['Player finder', NO, '8-1', 'player finders', ''], ['Entity radar', NO, '8-1', 'entity radar', ''], ['Freecam', NO, '8-1', 'Freecam', 'free cam'], ['Hacked client', NO, '8-1', 'hacked clients', 'hacks cheats cheat client'],
['Baritone', NO, '8-2', 'Baritone', 'pathfinding auto walk'], ['Inventory sorter', NO, '8-2', 'sorting', 'sort'], ['Easy Place', NO, '8-3', 'Easy Place', ''], ['Printer Mode', NO, '8-3', 'Printer Mode', 'litematica printer schematic printer']];
const sentences = rule => [...rule.querySelectorAll('p')].flatMap(p => p.textContent.match(/[^.]+\./g) ?? []).map(text => text.trim());
const known = LIST.map(([name, answer, rule, words, also]) => { const at = element('rule-' + rule); return { name, answer, rule, also, why: at ? sentences(at).filter(text => plain(text).includes(plain(words))) : [] }; }).filter(entry => entry.why.length);
const squash = text => plain(text).replace(/[^a-z0-9]/g, '');
function check() {
  const typed = squash(mod.value); for (const chip of element('rl-try').children) chip.setAttribute('aria-pressed', String(squash(chip.textContent) === typed));
  if (typed.length < 2) { element('rl-answer').replaceChildren(); return; }
  const rank = entry => { const name = squash(entry.name); return name === typed ? 0 : name.startsWith(typed) ? 1 : name.includes(typed) || typed.includes(name) ? 2 : squash(entry.also).includes(typed) ? 3 : 9; };
  const hits = known.map(entry => [rank(entry), entry]).filter(([n]) => n < 9).sort((a, b) => a[0] - b[0]), exact = hits.filter(([n]) => n === 0), shown = (exact.length ? exact : hits).slice(0, 4).map(([, entry]) => entry);
  const card = (name, [text, tone], why, rule) => el('div', { class: 'rl-hit' }, [el('p', { class: 'rl-hithead' }, [el('b', { text: name }), el('span', { class: 'tag ' + tone, text })]), el('p', { text: why }), el('a', { href: '#rule-' + rule, text: 'Read rule ' + rule.replace('-', '.') })]);
  element('rl-answer').replaceChildren(...(shown.length ? shown.map(entry => card(entry.name, entry.answer, entry.answer === YES ? 'Named as an allowed example.' : (entry.rule === '6-5' ? sentences(element('rule-6-5')) : entry.why).slice(0, 2).join(' '), entry.rule)) : [card(mod.value.trim(), ['Not listed', 'tag-plain'], 'Ask staff before using it if it gives information or automation that normal players do not have.', '8-5')]));
}
mod.addEventListener('input', check);
element('rl-try').append(...['Minimap', 'Litematica', 'Autoclicker', 'Freecam', 'Macros'].filter(name => known.some(entry => entry.name === name)).map(name => act('chip', name, () => { mod.value = squash(mod.value) === squash(name) ? '' : name; check(); })));
follow();
