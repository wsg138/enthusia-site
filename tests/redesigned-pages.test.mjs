import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const site = new URL('../public/', import.meta.url);
const read = path => readFile(new URL(path, site), 'utf8');
const PAGES = ['index', 'join', 'timeline', 'guilds', 'matches', 'leaderboards', 'players', 'market', 'halloffame', 'rules', 'vote', 'bounties',
  'events', 'prestige', 'staff', 'guildquests', 'gallery', 'store', 'about', 'achievements', 'roadmap', 'polls', 'news', 'creators', 'museum', 'punishments'];

test('page scripts put player and server text on the page as text, never as HTML', async () => {
  const views = (await readdir(new URL('assets/', site))).filter(name => /-view\.js$/.test(name));
  assert.ok(views.length > 15);
  const files = [...views, 'guild-directory.js', 'match-history.js', 'page-kit.js', 'more-kit.js', 'player-model.js', 'rank-tag.js', 'pick-menu.js', 'foot-fold.js', 'prestige/statues.js'];
  for (const file of files) assert.doesNotMatch(await read('assets/' + file), /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/, file);
});

test('no published page carries preview data, or runs a script the security policy would block', async () => {
  for (const page of PAGES) {
    const html = await read(page + '.html');
    assert.doesNotMatch(html, /data-preview-root|fixtures\.js|leader-skins|player-skins\.js/, page);
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!attributes.includes('type="application/json"')) assert.equal(body.trim(), '', page + ' has an inline script');
    }
    assert.match(html, /href="matches\.html"/, page);
  }
});

test('every 3D player keeps a flat picture and a default skin to fall back on', async () => {
  const model = await read('assets/player-model.js');
  assert.match(model, /default-skin\.png/);
  assert.match(model, /canvas\.remove\(\)/);
  assert.ok((await readFile(new URL('assets/default-skin.png', site))).length > 100);
});
