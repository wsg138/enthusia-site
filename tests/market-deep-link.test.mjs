import test from 'node:test';
import assert from 'node:assert/strict';
import {selectedMarketStall} from '../public/assets/market/deep-link.js';
const stalls=[{id:'stall_35',owner:{type:'PLAYER',name:'.BedrockName'}},{id:'stall_36',owner:{type:'GUILD',name:'Guild'}}];
test('market links resolve stall aliases and public Bedrock player names',()=>{
  assert.equal(selectedMarketStall(stalls,new URLSearchParams('stall=Stall+35')).id,'stall_35');
  assert.equal(selectedMarketStall(stalls,new URLSearchParams('owner=.bedrockname')).id,'stall_35');
  assert.equal(selectedMarketStall(stalls,new URLSearchParams('owner=Guild')),null);
});
test('owner selection retains precedence while unknown owner preserves requested stall',()=>{
  assert.equal(selectedMarketStall(stalls,new URLSearchParams('stall=stall_36&owner=.BedrockName')).id,'stall_35');
  assert.equal(selectedMarketStall(stalls,new URLSearchParams('stall=stall_36&owner=missing')).id,'stall_36');
  assert.equal(selectedMarketStall(stalls,new URLSearchParams('stall=javascript:bad')),null);
});

test('owner links wait for a snapshot, preserve Bedrock names and handle changed links', async () => {
  const { connectOwnerLinks } = await import('../public/assets/market/deep-link.js');
  let snapshot, update, change;
  const calls = [];
  const map = {
    getSnapshot: () => snapshot,
    subscribe(fn) { update = fn; },
    showStall(id) { calls.push(id); },
    showOwnerStalls(name, rows) { calls.push([name, rows.map(row => row.id)]); }
  };
  const page = {location:{hash:'#owner=.BedrockName'}, addEventListener(event, fn) {
    assert.equal(event, 'hashchange');
    change = fn;
  }};
  connectOwnerLinks(map, page);
  assert.deepEqual(calls, []);
  snapshot = {stalls};
  update();
  update();
  assert.deepEqual(calls, ['stall_35']);
  page.location.hash = '#owner=Guild';
  change();
  assert.deepEqual(calls.at(-1), ['Guild', []]);
  snapshot = {stalls:[...stalls, {...stalls[0],id:'stall_42'}]};
  page.location.hash = '#owner=.bedrockname';
  change();
  assert.deepEqual(calls.at(-1), ['.bedrockname',['stall_35','stall_42']]);
  page.location.hash = '#item=Stone';
  change();
  assert.equal(calls.length, 3);
});
