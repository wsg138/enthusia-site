import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/assets/market/market.js', import.meta.url), 'utf8');

test('Market data is never parsed or serialized as HTML', () => {
  assert.deepEqual(source.match(/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/g) || [], []);
});

test('Market raster keys ignore metadata ordering and distinguish visible changes', () => {
  const start = source.indexOf('  function canonicalRasterKey');
  const end = source.indexOf('  async function canonicalItemRaster', start);
  const key = vm.runInNewContext(source.slice(start, end) + '\ncanonicalRasterKey', { hasGlint: () => true });
  const potion = (color, id) => ({material:'POTION', metadata:{potion:{color, id}}});
  const item = potion('#aabbcc', 'speed');
  assert.equal(key(item), key({material:'POTION', metadata:{potion:{id:'speed', color:'#aabbcc'}}}));
  assert.notEqual(key(item), key(potion('#ccbb00', 'speed')));
  assert.notEqual(key(item), key(potion('#aabbcc', 'healing')));
  assert.notEqual(key(item), key(item, true));
});
