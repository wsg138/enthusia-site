import {marketDayKey,marketWeekKey} from '../../../public/assets/market/eastern-week.js';
import {json} from '../responses.js';
import {failureType} from './news-cache.js';

const minute=60000;
const day=24*60*minute;
const ttl=10*minute;
const summary='community/market-summary-v1.json';

function ranking(params){
  const mode=params.get('mode')??'stall';
  const period=params.get('period')??'week';
  if(!['stall','guild'].includes(mode))return null;
  const today=marketDayKey();
  const dates=new Map([['week',marketWeekKey(today)],['day',today],['month',today.slice(0,7)],['all','']]);
  if(!dates.has(period))return null;
  const periodKey=dates.get(period);
  if((params.get('date')??periodKey)!==periodKey)return null;
  return {key:'community/market-board-'+mode+'-'+period+'.json',periodKey};
}

function ledger(params){
  const page=params.get('page')??'1';
  if((params.get('source')??'recorded')!=='recorded' || !/^[1-5]$/.test(page))return null;
  return {key:'community/market-ledger-'+page+'.json',periodKey:marketDayKey()};
}

// Never reuse an award decision, a closed period, or arbitrary user-supplied keys.
function target(url){
  const {searchParams:params}=url;
  if(!url.search)return {key:summary,periodKey:marketWeekKey()};
  if(new Set(params.keys()).size!==params.size)return null;
  switch(params.get('view')){
    case 'leaderboard':return ranking(params);
    case 'lifetime-sales':return ledger(params);
    default:return null;
  }
}

async function readSummary(bucket,{key,periodKey}){
  try {
    const object=await bucket.get(key);
    if(!object)return {};
    const row=await object.json();
    const savedPeriod=key===summary ? row.data.week.slice(0,10) : row.periodKey;
    if(savedPeriod!==periodKey)return {etag:object.etag};
    return {...row,age:Date.now()-row.saved,etag:object.etag};
  } catch {
    return {skip:true};
  }
}

const condition=etag=>etag ? {etagMatches:etag} : {etagDoesNotMatch:'*'};

// Claim the final 30 seconds of a valid snapshot for one early refresh.
// A separate object avoids two rapid writes to the same R2 key.
async function claim(bucket,key){
  const lock=key+'.refresh';
  try {
    const old=await bucket.get(lock);
    if(old && (await old.json()).until>Date.now())return false;
    return Boolean(await bucket.put(lock,JSON.stringify({until:Date.now()+30000}),{onlyIf:condition(old?.etag)}));
  } catch {
    return false;
  }
}

export async function marketSummary(bucket,request,load){
  const view=target(new URL(request.url));
  if(!bucket || !view)return load();
  const cache=await readSummary(bucket,view);
  if(cache.age<ttl-30000)return json(cache.data);
  if(cache.age<ttl && !await claim(bucket,view.key))return json(cache.data);
  return refresh(bucket,view,cache,load);
}

async function refresh(bucket,view,cache,load){
  let response;
  try {
    response=await load();
  } catch(error){
    if(cache.age<ttl)return json(cache.data);
    if(view.key!==summary || !(cache.age<=day))throw error;
    return json({...cache.data,stale:true,asOf:new Date(cache.saved).toISOString()},200,{'x-feed-status':failureType(error)});
  }
  if(cache.skip || !response.ok)return response;
  const data=await response.clone().json();
  const body=JSON.stringify({data,saved:Date.now(),periodKey:view.periodKey});
  await bucket.put(view.key,body,{onlyIf:condition(cache.etag)}).catch(()=>null);
  return response;
}
