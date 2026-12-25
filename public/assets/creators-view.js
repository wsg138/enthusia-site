import { randomEntry } from './page-kit.js';
/* Creators: one video on the big screen, the rest a tap away. */
import { api, el } from './community-dom.js';
import { icon, body, act } from './page-kit.js';
import { one, every, PREVIEW, none, chips, press, failed, show } from './more-kit.js';
let who = '', all = false, now = null, videos = [], people = [];
const by = video => people.includes(video.by) ? video.by : 'Others', seen = () => videos.filter(video => !who || by(video) === who);
const poster = (video, extra = {}) => el('img', { src: video.pic, alt: '', loading: 'lazy', width: 480, height: 270, ...extra });
function stage(video) {
  now = video; const pic = poster(video, { loading: 'eager', class: 'mv-back' });
  one('screen').replaceChildren(pic, el('div', {}, [el('div', { class: 'gd-tags' }, [el('span', { class: 'tag tag-gold', text: video.by }), video.time ? el('span', { class: 'tag tag-dark', text: video.time }) : null].filter(Boolean)), el('h2', { class: 'gd-name', text: video.title }), el('div', { class: 'mv-go' }, [el('a', { class: 'btn btn-gold', href: video.href, target: '_blank', rel: 'noopener', text: 'Watch on YouTube' }), act('btn btn-dark', 'Surprise me', () => { const rest = seen().filter(v => v !== now); if (rest.length) stage(randomEntry(rest)); })])]));
  press([...one('videos').children], [...one('videos').children].find(node => node.video === video));
}
function draw() {
  const list = seen(), some = who || all ? list : list.slice(0, innerWidth < 621 ? 6 : 8);
  one('videos').replaceChildren(...(some.length ? some.map(video => { const node = act('mv-video', '', () => { stage(video); show(one('screen')); }); node.video = video; node.append(el('span', {}, [poster(video), video.time ? el('i', { text: video.time }) : null].filter(Boolean)), el('b', { text: video.title }), el('small', { text: video.by })); node.setAttribute('aria-pressed', String(video === now)); return node; }) : [none('No videos yet.')]));
  one('count').textContent = some.length + ' of ' + list.length + ' videos'; one('more').hidden = some.length === list.length;
}
function holders(rows) { one('media').hidden = !rows.length; one('holders').replaceChildren(...rows.map(([name, text]) => el('a', { class: 'gd-pic mv-holder', href: 'players.html#' + encodeURIComponent(name) }, [body(name, 'mv-player'), el('span', { class: 'gd-name', text: name }), el('small', { text })]))); }
every('pic').forEach(node => node.replaceWith(icon(node.dataset.mvPic)));
one('more').addEventListener('click', () => { all = true; draw(); });
try {
  if (PREVIEW) { const baked = JSON.parse(one('items').textContent); videos = baked.videos; holders(baked.holders); }
  else {
    const items = (await api('creators')).items, first = item => (item.body ?? '').split('\n')[0];
    videos = items.filter(item => item.category !== 'Media rank holders').map(item => ({ title: item.title, by: first(item) || 'Community', href: item.target, pic: item.image }));
    holders(items.filter(item => item.category === 'Media rank holders').map(item => [item.title.replace(/^Media rank holder:\s*/, ''), first(item)]));
  }
  const tally = Map.groupBy ? Map.groupBy(videos, v => v.by) : videos.reduce((map, v) => map.set(v.by, [...(map.get(v.by) ?? []), v]), new Map());
  people = [...tally].filter(row => row[1].length > 1).sort((a, b) => b[1].length - a[1].length).map(row => row[0]);
  chips(one('who'), [['', 'Everyone', videos.length], ...people.map(name => [name, name, tally.get(name).length]), ['Others', 'Others', videos.filter(v => by(v) === 'Others').length]], '', key => { who = key; draw(); });
  draw(); if (videos[0]) stage(videos[0]);
} catch (error) { failed(one('videos'), error); }
