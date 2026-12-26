import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {onRequestGet} from '../functions/api/wrapped/index.js';
import {tokenHash} from '../functions/lib/wrapped/access.js';
import {SAMPLES} from '../functions/lib/wrapped/samples.js';
import {onRequest} from '../functions/wrapped/_middleware.js';
import {BLOCKS, INVENTORY, ITEMS} from '../public/assets/wrapped/wrapped-icons.js';
import {bedOptions, lines, milestones, normalise, playerType, scenesFor, together} from '../public/assets/wrapped/wrapped-model.js';

const ask = (env, token) => onRequestGet({env, request: new Request('https://enthusia.info/api/wrapped', {headers: token ? {authorization: `Bearer ${token}`} : {}})});
const veteran = normalise(SAMPLES['sample-veteran']);
const newbie = normalise(SAMPLES['sample-new']);
const bedrock = normalise(SAMPLES['sample-bedrock']);

test('Wrapped is off unless it is switched on, and production ships it off', async () => {
  for (const env of [{}, {WRAPPED_ENABLED: 'false', WRAPPED_SAMPLES: 'true'}]) {
    assert.equal((await ask(env, 'sample-veteran')).status, 404);
    assert.equal((await onRequest({env, next: () => assert.fail('page served while off')})).status, 404);
  }
  assert.equal(await onRequest({env: {WRAPPED_ENABLED: 'true'}, next: () => 'page'}), 'page');
  const config = readFileSync('wrangler.toml', 'utf8');
  assert.match(config, /^WRAPPED_ENABLED = "false"$/m);
  assert.doesNotMatch(config, /WRAPPED_SAMPLES/);
});

test('made-up players are served only where samples are allowed', async () => {
  assert.equal((await ask({WRAPPED_ENABLED: 'true'}, 'sample-veteran')).status, 404);
  const response = await ask({WRAPPED_ENABLED: 'true', WRAPPED_SAMPLES: 'true'}, 'sample-veteran');
  assert.equal((await response.json()).name, 'SampleVeteran');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal((await ask({WRAPPED_ENABLED: 'true', WRAPPED_SAMPLES: 'true'}, 'constructor')).status, 404);
});

test('a private link opens only its own record and the database never holds the link', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations/wrapped/0001_wrapped.sql', 'utf8'));
  const token = 'a'.repeat(43), other = 'b'.repeat(43);
  db.prepare('INSERT INTO wrapped_players (player_uuid, token_hash, record) VALUES (?, ?, ?)').run('u1', await tokenHash(token), '{"v":1,"name":"One"}');
  const env = {WRAPPED_ENABLED: 'true', WRAPPED_DB: {prepare: sql => ({bind: (...values) => ({first: async () => db.prepare(sql).get(...values) ?? null})})}};
  assert.equal((await (await ask(env, token)).json()).name, 'One');
  assert.equal((await ask(env, other)).status, 404);
  assert.equal((await ask(env)).status, 404);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM wrapped_players').all()).includes(token), false);
  assert.equal((await ask({WRAPPED_ENABLED: 'true'}, token)).status, 503);
});

test('players see only the scenes they earned', () => {
  assert.equal(scenesFor(veteran).length, 17);
  assert.deepEqual(scenesFor(newbie), [0, 1, 2, 5, 7, 8, 14, 15, 16]);
  assert.equal(scenesFor(bedrock).includes(3), false);
  assert.equal(scenesFor(bedrock).includes(11), false);
  assert.deepEqual(scenesFor(normalise({v: 1, name: 'Nobody'})), [0, 1, 2, 8, 14, 15, 16]);
});

test('records are cleaned before they reach the page', () => {
  assert.equal(bedrock.guild.name, 'Sample b Co');
  const odd = normalise({v: 1, name: '<img src=x>Bob', skin: 'https://evil.example/x.png', hours: 'NaN', kills: -4, mined: [['../x', 5], ['stone', 0]], doors: [1, 1, 26, 'x'], type: 'constructor'});
  assert.equal(odd.name, 'imgsrcxBob');
  assert.equal(odd.skin, '/assets/wrapped/skins/steve.png');
  assert.deepEqual([odd.hours, odd.kills, odd.doors, odd.type], [0, 0, 1, 'newcomer']);
  assert.deepEqual(odd.mined, [['filled_map', 5]]);
  assert.throws(() => normalise({v: 2, name: 'Bob'}));
  assert.throws(() => normalise({v: 1}));
});

test('sentences read properly for big, small and single numbers', () => {
  assert.equal(lines.hours(newbie, 3), 'You know yourself well. Every one of them a first impression. About 2 of those hours were active.');
  assert.match(lines.hours(veteran, 400), /^1,474 hours more than you guessed\. That is 78 full days and 2 hours\./);
  assert.equal(lines.loot(veteran), 'Cobblestone alone would fill 93 chests.');
  assert.match(lines.loot(newbie), /^111 items between them/);
  assert.match(lines.fights(bedrock), /^Against 58 deaths, 22 of them to players\.$/);
  assert.match(lines.fights(normalise({v: 1, name: 'A', kills: 1})), /never died/);
  assert.equal(lines.flight(veteran), 'Past Denver and past Los Angeles. You also sprinted 1,630 km, walked 412 km and swam 38 km.');
  assert.match(lines.flight(normalise({v: 1, name: 'A', flown: 30})), /^10% of the way to Boston\.$/);
  assert.deepEqual(milestones(7290).map(([city]) => city), ['London', 'Rome']);
  assert.deepEqual(together(bedrock).map(([, text, n]) => [text, n]), [['Letters sent', 1], ['Sample b Co level', 14]]);
});

test('the bed question always has four different answers with the right one among them', () => {
  for (let beds = 0; beds < 400; beds++) {
    const options = bedOptions({beds});
    assert.equal(new Set(options).size, 4, `beds=${beds}`);
    assert.ok(options.includes(beds));
  }
});

test('player types follow what someone actually did', () => {
  const base = {v: 1, name: 'A', hours: 100};
  assert.equal(newbie.type, 'newcomer');
  assert.equal(playerType(normalise({...base, flown: 7290, minedTotal: 4})), 'overseer');
  assert.equal(playerType(normalise({...base, kills: 200})), 'warlord');
  assert.equal(playerType(normalise({...base, letters: 90})), 'postmaster');
  assert.equal(playerType(normalise({...base, sold: 300})), 'merchant');
});

test('every listed icon and every picture the page uses is really on the site', () => {
  const root = 'public/assets/market/minecraft/vanilla/textures/';
  for (const [names, folder] of [[INVENTORY, 'generated/inventory'], [ITEMS, 'item'], [BLOCKS, 'block']]) {
    for (const name of names) assert.ok(existsSync(`${root}${folder}/${name}.png`), `${folder}/${name}`);
  }
  for (const file of ['wrapped-story.js', 'wrapped-art.js', 'wrapped.css', 'wrapped.js']) {
    for (const [path] of readFileSync(`public/assets/wrapped/${file}`, 'utf8').matchAll(/\/assets\/[\w./-]+\.(?:webp|png|otf|js)/g)) assert.ok(existsSync(`public${path}`), `${file}: ${path}`);
  }
});

test('the public preview build leaves Wrapped out, so it cannot sidestep the off switch', () => {
  assert.match(readFileSync('scripts/build-integration-preview.mjs', 'utf8'), /\[[^\]]*'wrapped'[^\]]*\]\.includes/);
  assert.equal(existsSync('public/preview/wrapped'), false);
});
