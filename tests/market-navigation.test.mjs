import test from 'node:test';
import assert from 'node:assert/strict';
import { marketRoute, rankingRefreshDue } from '../public/assets/market/navigation.js';

test('unknown Market fragments fall back to Shops without calling inherited methods', () => {
  for (const hash of ['#constructor', '#__proto__', '#toString', '#bad', '']) {
    assert.deepEqual(marketRoute(hash), { key: 'shops', value: '', tab: 0 });
  }
  assert.deepEqual(marketRoute('#item=Dark+Oak%26Log&extra=a'), { key: 'item', value: 'Dark Oak&Log', tab: 0 });
  assert.equal(marketRoute('#map=stall7').tab, 1);
  assert.equal(marketRoute('#price=%FF').value, '%FF');
  assert.equal(marketRoute('#stall-week').tab, 3);
});

test('only visible idle rankings refresh after five minutes', () => {
  const ready = { hidden: false, busy: false, elapsed: 300000 };
  assert.equal(rankingRefreshDue(ready), true);
  for (const change of [{ hidden: true }, { busy: true }, { elapsed: 299999 }]) {
    assert.equal(rankingRefreshDue({ ...ready, ...change }), false);
  }
});
