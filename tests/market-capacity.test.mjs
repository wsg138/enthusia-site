import test from 'node:test';
import assert from 'node:assert/strict';
import {marketSummary} from '../functions/lib/community/market-cache.js';
import {marketDayKey,marketWeekKey} from '../public/assets/market/eastern-week.js';

function fixture(){
  let reads=0, version=0;
  const entries=new Map();
  const bucket={
    get:async key=>entries.get(key),
    async put(key,body,{onlyIf}){
      const old=entries.get(key);
      if(old ? old.etag!==onlyIf.etagMatches : !onlyIf.etagDoesNotMatch)return null;
      const entry={etag:String(++version),value:JSON.parse(body),async json(){return structuredClone(this.value);}};
      entries.set(key,entry);
      return entry;
    },
  };
  async function get(query,load=()=>Response.json({count:++reads,week:marketWeekKey()})){
    const req=new Request('https://enthusia.info/api/community/insights?'+query);
    return (await marketSummary(bucket,req,load)).json();
  }
  return {entries,get};
}

test('current period queries share bounded keys by date and mode',async()=>{
  const {get,entries}=fixture();
  const query='view=leaderboard&period=day&mode=stall';
  const first=await get(query);
  assert.deepEqual(await get(query+'&date='+marketDayKey()),first);
  assert.notDeepEqual(await get(query.replace('stall','guild')),first);
  const lifetime='view=lifetime-sales&source=recorded&page=1';
  assert.deepEqual(await get(lifetime),await get('view=lifetime-sales'));
  assert.equal(entries.size,3);
  for(const q of ['view=stall-week','view=stall-hall','view=history&item=stone',query+'&date=2025-01-01',
    query+'&mode=guild','view=lifetime-sales&page=999','view=lifetime-sales&source=recovered']){
    assert.notDeepEqual(await get(q),await get(q));
  }
  assert.equal(entries.size,3);
});

test('concurrent early refreshes reuse a valid result and only one refreshes D1',async()=>{
  const {get,entries}=fixture();
  const query='view=leaderboard&period=all';
  const first=await get(query);
  const saved=[...entries.values()][0].value;
  saved.saved-=9.75*60000;
  const results=await Promise.all(Array.from({length:8},()=>get(query)));
  assert.equal(results.filter(row=>row.count===first.count).length,7);
  assert.equal((await get(query)).count,2);
});

test('expired or wrong-day rankings fail closed and R2 outages leave D1 available',async()=>{
  const {get,entries}=fixture();
  const query='view=leaderboard&period=day';
  await get(query);
  const saved=[...entries.values()][0].value;
  saved.periodKey='2000-01-01';
  const offline=()=>{throw new Error('offline');};
  await assert.rejects(get(query,offline),/offline/);
  await get(query);
  [...entries.values()][0].value.saved-=11*60000;
  await assert.rejects(get(query,offline),/offline/);
  const bucket={get:offline};
  const result=await marketSummary(bucket,new Request('https://site.example/?'+query),()=>Response.json({ok:true}));
  assert.equal((await result.json()).ok,true);
});
