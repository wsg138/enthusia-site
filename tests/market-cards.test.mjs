import test from 'node:test';
import assert from 'node:assert/strict';
import * as cards from '../public/assets/market/share-card.js';
const row={name:'stall15',week:'2026-12-07',gold:16800,sales:4297};
const stall={id:'stall15',ownerSince:'2026-12-06T16:19:09Z',owner:{type:'PLAYER',name:'Player',uuid:'player-id'}};
test('a recorded stall shows the player who held it for the whole Eastern week',()=>{
  const card=cards.weeklyCard(row,stall);
  assert.equal(card.player,'player-id');
  assert.equal(card.ownerName,'Player');
  assert.equal(card.period,'Dec 7 - Dec 13, 2026');
  for(const ownerSince of [null,'invalid','2026-12-07T05:00:01Z']){
    assert.equal(cards.weeklyCard(row,{...stall,ownerSince}).player,undefined);
  }
  assert.equal(cards.weeklyCard(row,{...stall,id:'stall1'}).player,undefined);
});
test('reviewed owners take precedence over the current map',()=>{
  const award={...row,confirmed:true,ownerName:'Former',representativeUuid:'old-id'};
  assert.equal(cards.weeklyCard(award,stall).player,'old-id');
  assert.equal(cards.weeklyCard({...award,representativeUuid:null,category:'guild'},stall).player,undefined);
});

test('saved PNG canvas uses the historic week, head, and available totals',async t=>{
  const words=[],images=[];
  const ctx={fillRect(){},measureText:()=>({width:200}),fillText:text=>words.push(text),drawImage:src=>images.push(src)};
  const canvas={getContext:()=>ctx};
  const previous=globalThis.document;
  globalThis.document={createElement:()=>canvas};
  t.after(()=>{globalThis.document=previous;});
  const options={gold:String,loadImage:async url=>url,sl:()=> 'Stall 15',displayName:()=> 'Stall 15'};
  await cards.drawMarketShareCard(cards.weeklyCard(row,stall),options);
  assert.deepEqual([canvas.width,canvas.height],[1200,630]);
  assert.ok(images.some(src=>new URL(src,'https://enthusia.info').pathname.endsWith('/favicon.png')));
  assert.match(images.join(" "),/player=player-id/);
  assert.ok(words.includes('Dec 7 - Dec 13, 2026'));
  assert.ok(words.includes('16800 raw gold earned'));
  assert.ok(words.includes('4,297 items sold'));
  assert.doesNotMatch(words.join(' '),/undefined|Unavailable|NaN/);
  await cards.drawMarketShareCard({...cards.weeklyCard(row,stall),buyers:23,best:[['Diamond'],['Stone']]},options);
  assert.ok(words.includes('4,297 items sold to 23 unique buyers'));
  assert.ok(words.includes('Best sellers: Diamond, Stone'));
});
