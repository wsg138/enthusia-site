import test from 'node:test';
import assert from 'node:assert/strict';
import {communityApiPath} from '../public/assets/community-route.js';
import {marketHistoryModel,applyMarketHistory,marketMovers,historyPosition,previousMarketWinner,marketWeeklyFeature,marketStallId,marketStallLabel} from '../public/assets/market/history-model.js';
test('stall links use recorded stall IDs and never infer them from a current owner',()=>{
  const ids=new Set(['stall1','stall2']);
  assert.equal(marketStallId('stall1',ids),'stall1');
  assert.equal(marketStallId('FormerOwner',ids),'');
  assert.equal(marketStallId('stall9',ids),'');
  assert.equal(marketStallLabel('stall1'),'Stall 1');
});
test('ledger model keeps unavailable comparisons and unattributed sales separate from rankings',()=>{
  const data={week:'2026-10-12T00:00:00.000Z',weeks:[],prices:[{item:'diamond',price:14,quantity:3,change:null}],leaders:[],stallTotals:[{stall:'',gold:42}],hallOfFame:[]};
  const model=marketHistoryModel(data,data);
  assert.equal(model.items[0].d7,null);assert.equal(model.items[0].d1,null);
  assert.equal(model.coverageComplete,false);
  assert.deepEqual(model.stallTotals,{});assert.deepEqual(model.live,[]);
});
test('unknown and wrong-direction comparisons cannot become biggest risers or fallers',()=>{
  const items=[{name:'unknown',d7:null},{name:'up',d7:5},{name:'down',d7:-2},{name:'flat',d7:0}];
  assert.deepEqual(marketMovers(items,'up').map(row=>row.name),['up']);
  assert.deepEqual(marketMovers(items,'down').map(row=>row.name),['down']);
});
test('sparse daily history retains calendar spacing and known-empty state',()=>{
  const item={};applyMarketHistory(item,[{day:'2026-10-01',price:10},{day:'2026-10-11',price:20}]);
  const end=Date.parse('2026-10-13');
  assert.ok(Math.abs(historyPosition(item.days,1,end)-historyPosition(item.days,0,end)-10/30)<1e-12);
  assert.equal(item.lo,10);assert.equal(item.hi,20);
  applyMarketHistory(item,[]);assert.equal(item.loaded,true);assert.deepEqual(item.days,[]);
});
test('an older hall entry is not presented as last weeks winner',()=>{
  const model={currentWeek:'2026-10-12T00:00:00.000Z',winners:[{week:'2026-09-28',name:'Older'}]};
  assert.equal(previousMarketWinner(model),undefined);
  model.winners.push({week:'2026-10-05',name:'Last week'});
  assert.equal(previousMarketWinner(model).name,'Last week');
});
test('weekly feature shows a recorded leader while the first captured week is in progress',()=>{
  const leader={name:'stall5',gold:2804};
  const model={currentWeek:'2026-12-07T05:00:00Z',winners:[],live:[{name:'',gold:5000},leader]};
  assert.deepEqual(marketWeeklyFeature(model,{week:'2026-11-30',coverageComplete:false,winner:null}),
    {kind:'leading',stall:leader});
  assert.deepEqual(marketWeeklyFeature({...model,live:[]},null),{kind:'empty'});
});
test('weekly feature distinguishes a confirmed award from recorded standings',()=>{
  const leader={name:'stall5',gold:2804};
  const recorded={week:'2026-11-30',name:'stall8',gold:500};
  const winner={name:'stall4',ownerName:'PastOwner',representativeUuid:'f719ece7-7da2-4ec6-88fb-cb6bc130cc48'};
  const model={currentWeek:'2026-12-07T05:00:00Z',winners:[recorded],live:[leader]};
  const award={week:'2026-11-30',coverageComplete:true,winner};
  assert.deepEqual(marketWeeklyFeature(model,award),{kind:'winner',stall:winner});
  assert.deepEqual(marketWeeklyFeature(model,{...award,week:'2026-11-23'}),{kind:'leading',stall:leader});
  assert.deepEqual(marketWeeklyFeature({...model,live:[]},{...award,winner:null}),{kind:'empty'});
  assert.deepEqual(marketWeeklyFeature({...model,live:[]},null),{kind:'recorded',stall:recorded});
});

test('the browser can request the weekly award without ranking parameters',()=>{
  assert.equal(communityApiPath('insights?view=stall-week'),'/api/community/insights?view=stall-week');
  assert.throws(()=>communityApiPath('insights?view=stall-week&week=2026-11-30'),/Unsupported/);
  assert.throws(()=>communityApiPath('insights?view=stall-week&view=stall-week'),/Unsupported/);
});
