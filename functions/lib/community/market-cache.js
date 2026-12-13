import {marketWeekKey} from '../../../public/assets/market/eastern-week.js';
import {json} from '../responses.js';
import {failureType} from './news-cache.js';

const minute=60000;
const day=24*60*minute;
const key='community/market-summary-v1.json';

async function readSummary(bucket){
  try {
    const object=await bucket.get(key);
    if(!object)return {};
    const {data,saved}=await object.json();
    if(data.week.slice(0,10)!==marketWeekKey())return {etag:object.etag};
    return {data,saved,age:Date.now()-saved,etag:object.etag};
  } catch {
    return {skip:true};
  }
}

// Only the public default view is shared. Verified award reads always use the live fence.
export async function marketSummary(bucket,request,load){
  if(!bucket || new URL(request.url).search)return load();
  const cache=await readSummary(bucket);
  if(cache.age<10*minute)return json(cache.data);
  let response;
  try {
    response=await load();
  } catch(error){
    if(!(cache.age<=day))throw error;
    return json({...cache.data,stale:true,asOf:new Date(cache.saved).toISOString()},200,{'x-feed-status':failureType(error)});
  }
  return saveSummary(bucket,cache,response);
}

async function saveSummary(bucket,cache,response){
  if(cache.skip || !response.ok)return response;
  const data=await response.clone().json();
  const onlyIf=cache.etag ? {etagMatches:cache.etag} : {etagDoesNotMatch:'*'};
  await bucket.put(key,JSON.stringify({data,saved:Date.now()}),{onlyIf}).catch(()=>null);
  return response;
}
