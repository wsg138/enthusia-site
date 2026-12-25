/* Polls: vote while one is open, then see what every past vote turned into. Same feed and same rules as exact-polls.js. */
import { api, el } from './community-dom.js';
import { formattedDate } from './exact-markup.js';
import { icon } from './page-kit.js';
import { one, every, PREVIEW, failed } from './more-kit.js';
const path = record => 'polls/' + encodeURIComponent(record.slug), left = end => { const hours = Math.max(1, Math.round((Date.parse(end) - Date.now()) / 3600000)); return hours > 47 ? Math.round(hours / 24) + ' days left' : hours + (hours === 1 ? ' hour left' : ' hours left'); };
const bar = part => { const node = el('i', { class: 'mv-bar', 'aria-hidden': 'true' }); node.style.setProperty('--w', part + '%'); return node; };
async function open(record) {
  const data = await api(path(record)), line = el('p', { role: 'status', text: 'Pick an option. You can change it until the poll closes.' }), choices = [];
  const mark = picked => choices.forEach((button, index) => { button.setAttribute('aria-pressed', String(index === picked)); button.lastChild.textContent = index === picked ? 'Your vote' : ''; });
  record.options.forEach((label, index) => {
    const button = el('button', { class: 'mv-opt', type: 'button' }, [el('span', { text: label }), el('small', {})]); choices.push(button);
    button.addEventListener('click', async () => { choices.forEach(node => { node.disabled = true; }); try { await api(path(record), { method: 'POST', body: JSON.stringify({ choice: index }) }); mark(index); line.textContent = 'Vote saved. Results are shown when the poll closes.'; } catch (error) { line.textContent = error.message; } finally { choices.forEach(node => { node.disabled = false; }); } });
  });
  mark(data.choice);
  return el('article', { class: 'gd-pic mv-vote' }, [el('div', { class: 'gd-tags' }, [el('span', { class: 'tag tag-gold', text: 'Open' }), el('span', { class: 'tag tag-dark', text: left(record.closesAt) }), el('span', { class: 'tag tag-dark', text: 'Closes ' + formattedDate(record.closesAt) })]), el('h2', { class: 'gd-name', text: record.title }), record.body ? el('p', { text: record.body }) : null, el('div', { class: 'mv-opts' }, choices), line, el('p', { class: 'mv-small', text: 'Sign in with Discord to vote. One vote per linked account.' })]);
}
async function past(record) {
  const totals = (await api(path(record))).totals ?? [], count = i => totals.find(row => row.choice === i)?.votes ?? 0, all = record.options.reduce((sum, _, i) => sum + count(i), 0), top = Math.max(...record.options.map((_, i) => count(i)));
  return el('li', { class: 'panel mv-poll' }, [icon('writable_book'), el('div', {}, [el('small', { text: formattedDate(record.closesAt) + ', ' + all.toLocaleString('en-US') + ' votes' }), el('h3', { text: record.title }), ...record.options.map((label, i) => el('div', { class: count(i) === top && all ? 'mv-row top' : 'mv-row' }, [el('span', { text: label }), el('b', { text: (all ? Math.round(100 * count(i) / all) : 0) + '%' }), bar(all ? 100 * count(i) / all : 0)]))])]);
}
every('pic').forEach(node => node.replaceWith(icon(node.dataset.mvPic)));
try {
  const items = (await api('polls')).items, live = items.filter(item => Date.parse(item.closesAt) > Date.now());
  one('open').replaceChildren(...await Promise.all(live.map(open))); one('closed').hidden = live.length > 0;
  const old = await Promise.all(items.filter(item => Date.parse(item.closesAt) <= Date.now()).sort((a, b) => Date.parse(b.closesAt) - Date.parse(a.closesAt)).map(past));
  if (PREVIEW) one('past').prepend(...old); else one('past').replaceChildren(...old); one('results').hidden = !one('past').children.length;
} catch (error) { failed(one('open'), error); }
