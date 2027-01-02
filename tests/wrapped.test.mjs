import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {onRequestGet} from '../functions/api/wrapped/index.js';
import {tokenHash, validToken} from '../functions/lib/wrapped/access.js';
import {SAMPLES} from '../functions/lib/wrapped/samples.js';
import {onRequest} from '../functions/wrapped/_middleware.js';
import {readCode, showCode} from '../public/assets/wrapped/wrapped-code.js';
import {validateSource, validateStyle} from '../public/assets/wrapped/wrapped-dom.js';
import {BLOCKS, INVENTORY, ITEMS} from '../public/assets/wrapped/wrapped-icons.js';
import {bedOptions, lines, milestones, normalise, playerType, scenesFor, selectScene, together} from '../public/assets/wrapped/wrapped-model.js';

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
  assert.match(config, /\[\[env\.production\.d1_databases\]\]\nbinding = "WRAPPED_DB"\n/);
  assert.equal(config.match(/WRAPPED_DB/g).length, 1, 'real records are bound to production only');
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
  const token = 'ABCDEFGHJKLM', other = 'ABCDEFGHJKLN';
  db.prepare('INSERT INTO wrapped_players (player_uuid, token_hash, record) VALUES (?, ?, ?)').run('u1', await tokenHash(token), '{"v":1,"name":"One"}');
  const env = {WRAPPED_ENABLED: 'true', WRAPPED_DB: {prepare: sql => ({bind: (...values) => ({first: async () => db.prepare(sql).get(...values) ?? null})})}};
  assert.equal((await (await ask(env, token)).json()).name, 'One');
  assert.equal((await ask(env, other)).status, 404);
  assert.equal((await ask(env)).status, 404);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM wrapped_players').all()).includes(token), false);
  assert.equal((await ask({WRAPPED_ENABLED: 'true'}, token)).status, 503);
});

test('codes match the format the server plugin hands out', async () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let code = 0; code < 128; code++) {
    const character = String.fromCharCode(code);
    assert.equal(validToken('A'.repeat(11) + character), alphabet.includes(character), JSON.stringify(character));
  }
  for (const wrong of ['', 'ABCDEFGHJKL', 'ABCDEFGHJKLMN', 'abcdefghjklm', 'ABCD-EFGH-JKLM', 'ABCDEFGHJKLM\n', 'a'.repeat(43)]) assert.equal(validToken(wrong), false);
  assert.equal(await tokenHash('ABCDEFGHJKLM'), '3f63d25fcb898ecfd6c2e2322bfdb11f44fe17dd0dc359e70b7246224bb223e9');
});

test('typed codes are tidied up, and anything else is refused before a request', () => {
  for (const typed of ['ABCDEFGHJKLM', ' abcd-efgh-jklm ', 'abcd efgh jklm', 'ABCD\u2013EFGH\u2014JKLM', 'AbCd--eFgH jKlM']) assert.equal(readCode(typed), 'ABCDEFGHJKLM');
  for (const wrong of ['', null, undefined, 'ABCD-EFGH-JKL', 'ABCD-EFGH-JKLMN', 'ABCD-EFGH-JKL0', 'ABCD-EFGH-JKLO', 'ABCD-EFGH-JKL1', 'ABCD-EFGH-JKLI', '<b>EFGHJKLM']) assert.equal(readCode(wrong), null);
  assert.equal(readCode('sample-veteran'), 'sample-veteran');
  assert.equal(showCode('ABCDEFGHJKLM'), 'ABCD-EFGH-JKLM');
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
  for (const file of ["wrapped-story.js","wrapped-avatar.js","wrapped-effects.js","wrapped-forest.js","wrapped-paper.js","wrapped-scenes-intro.js","wrapped-scenes-travel.js","wrapped-scenes-progress.js","wrapped-scenes-october.js","wrapped-scenes-winter.js","wrapped-scenes-finale.js","wrapped-dom.js","wrapped-art.js","wrapped.css","wrapped.js"]) {
    for (const [path] of readFileSync(`public/assets/wrapped/${file}`, 'utf8').matchAll(/\/assets\/[\w./-]+\.(?:webp|png|otf|js)/g)) assert.ok(existsSync(`public${path}`), `${file}: ${path}`);
  }
});

test('the public preview build leaves Wrapped out, so it cannot sidestep the off switch', () => {
  assert.match(readFileSync('scripts/build-integration-preview.mjs', 'utf8'), /\[[^\]]*'wrapped'[^\]]*\]\.includes/);
  assert.equal(existsSync('public/preview/wrapped'), false);
});

test('Wrapped DOM accepts only bundled image sources and safe local image masks', () => {
  validateSource('/assets/wrapped/img/castle.webp');
  validateSource('data:image/png;base64,AAAA');
  validateStyle('-webkit-mask-image:url(/assets/wrapped/img/castle.webp);mask-image:url(data:image/png;base64,AAAA)');
  validateStyle('--n:14;animation-delay:22ms');
  for (const unsafe of ['https://other.example/asset.png', '/assets/../wrapped', 'javascript:alert(1)', 'data:text/html;base64,AAAA']) {
    assert.throws(() => validateSource(unsafe));
    assert.throws(() => validateStyle('background:url(' + unsafe + ')'));
  }
});

test('Wrapped story does not insert parsed player data through unsanitized HTML sinks', () => {
  for (const file of ["wrapped-story.js","wrapped-avatar.js","wrapped-effects.js","wrapped-forest.js","wrapped-paper.js","wrapped-scenes-intro.js","wrapped-scenes-travel.js","wrapped-scenes-progress.js","wrapped-scenes-october.js","wrapped-scenes-winter.js","wrapped-scenes-finale.js","wrapped-dom.js"]) {
    const source = readFileSync('public/assets/wrapped/' + file, 'utf8');
    assert.doesNotMatch(source, /\.innerHTML|\.outerHTML|\.insertAdjacentHTML|Math\.random/);
  }
  const renderer = readFileSync('public/assets/wrapped/wrapped-dom.js', 'utf8');
  assert.match(renderer, /document\.createTextNode/);
  assert.match(renderer, /validateSource\(value\)/);
});

test('a Wrapped database failure stays unavailable without disclosing the error or code', async () => {
  const env = {WRAPPED_ENABLED: 'true', WRAPPED_DB: {prepare() { throw Error('private database detail'); }}};
  const response = await ask(env, 'ABCDEFGHJKLM');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), {error: 'unavailable'});
});

test('scene dispatch resolves only valid integer positions and installed callbacks', () => {
  const scenes = Object.freeze([() => 'intro', () => 'next']);
  const chosen = selectScene([1, 0], scenes, 0);
  assert.equal(chosen.index, 1);
  assert.equal(chosen.run(), 'next');
  for (const position of [-1, 2, 0.5, '0', NaN, 'constructor']) assert.equal(selectScene([1, 0], scenes, position), null);
  for (const index of [-1, 2, 0.5, '0', 'constructor']) assert.equal(selectScene([index], scenes, 0), null);
  assert.equal(selectScene([0], [null], 0), null);
});
