import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

test('current stall rankings use current owner visuals by stall ID and past rankings retain their fallback', async () => {
  const source = await readFile(new URL('../public/assets/market/exact-view.js', import.meta.url), 'utf8');
  const start = source.indexOf('  function head(');
  const end = source.indexOf('  /* ---------- stand-in data', start);
  const calls = [];
  const context = {
    model: {preview: false},
    URL,
    itemAssetBase: new URL('https://example.test/assets/market/'),
    h: (tag, attrs, children = []) => ({tag, attrs, children}),
    window: {
      EnthusiaMarketHistory: {marketStallLabel: id => 'Stall ' + id.slice(5)},
      EnthusiaMarketMap: {renderStallOwnerVisual: (_, id) => calls.push(id)},
    },
  };
  runInNewContext(source.slice(start, end) + '\nthis.stallVisual = stallVisual;', context);
  assert.equal(context.stallVisual('stall48', 0).attrs['data-leader-stall'], 'stall48');
  assert.equal(context.stallVisual('stall48', -1).tag, 'img');
  assert.deepEqual(calls, ['stall48']);
});
