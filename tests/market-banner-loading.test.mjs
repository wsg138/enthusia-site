import test from 'node:test';
import assert from 'node:assert/strict';

test('Market starts without the guild directory and shares a lookup only on demand', async t => {
  const scripts = [];
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    delete globalThis.document;
    delete globalThis.window;
  });
  globalThis.window = {};
  globalThis.document = {
    documentElement: { hasAttribute: () => false },
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: () => ({}), body: { append: script => scripts.push(script) }
  };
  let requests = 0;
  globalThis.fetch = async path => {
    if (path.endsWith('/guilds')) {
      requests++;
      if (requests === 1) throw new Error('temporary outage');
      return Response.json({items: [null, {name:'Vibe', banner:{base:'black'}}]});
    }
    return Response.json({leaders:[], hallOfFame:[], prices:[], stallTotals:[]});
  };
  await import('../public/assets/market/exact-insights.js');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 0);
  assert.equal(scripts.length, 1);
  const lookup = globalThis.window.EnthusiaMarketDesignModel.guildBanner;
  assert.equal(await lookup('Vibe'), undefined);
  const results = await Promise.all([lookup('vibe'), lookup('Missing')]);
  assert.deepEqual(results, [{base:'black'}, undefined]);
  assert.deepEqual(await lookup('VIBE'), {base:'black'});
  assert.equal(requests, 2);
});
