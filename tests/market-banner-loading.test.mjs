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
  const {marketWeekKey} = await import('../public/assets/market/eastern-week.js');
  const week = marketWeekKey();
  let requests = 0, sales = 1936;
  globalThis.fetch = async path => {
    if (path.endsWith('/guilds')) {
      requests++;
      if (requests === 1) throw new Error('temporary outage');
      return Response.json({items: [null, {name:'Vibe', banner:{base:'black'}}]});
    }
    assert.ok(path.endsWith('/insights'));
    return Response.json({week:week+"T05:00:00Z",recordedSales:sales,attributedSales:sales,leaders:[], hallOfFame:[], prices:[], stallTotals:[]});
  };
  await import('../public/assets/market/exact-insights.js');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 0);
  assert.equal(scripts.length, 1);
  const board = () => globalThis.window.EnthusiaMarketDesignLoadLeaderboard('week',week,'stall');
  assert.equal((await board()).recordedSales, 1936);
  sales = 3039;
  assert.equal((await board()).recordedSales, 3039);
  const lookup = globalThis.window.EnthusiaMarketDesignModel.guildBanner;
  assert.equal(await lookup('Vibe'), undefined);
  const results = await Promise.all([lookup('vibe'), lookup('Missing')]);
  assert.deepEqual(results, [{base:'black'}, undefined]);
  assert.deepEqual(await lookup('VIBE'), {base:'black'});
  assert.equal(requests, 2);
});
