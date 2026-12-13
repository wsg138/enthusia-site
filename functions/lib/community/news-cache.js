import {json} from '../responses.js';

const key='community/published-news.json';
const minute=60000;

export function failureType(error) {
  const name=String(error?.message);
  if (/limit|quota/i.test(name)) return 'capacity';
  if (/D1_|SQLITE/i.test(name)) return 'storage';
  return 'unavailable';
}

export async function invalidateNews(bucket) {
  // A tombstone changes the ETag so an older concurrent read cannot refill the cache.
  if (bucket) await bucket.put(key,JSON.stringify({invalidated:Date.now()}));
}

async function previous(bucket) {
  try {
    const object=await bucket.get(key);
    if (!object) return {};
    const data=await object.json();
    return {skip:Date.now()-data.invalidated<minute,etag:object.etag,items:data.items,age:Date.now()-data.saved};
  } catch {
    return {skip:true};
  }
}

export async function newsFeed(bucket,load) {
  if (!bucket) return load();
  const cache=await previous(bucket);
  if (cache.items && cache.age<minute) return json({items:cache.items});
  return refreshNews(bucket,load,cache);
}
async function refreshNews(bucket,load,cache){
  let response;
  try {
    response=await load();
  } catch (error) {
    if (!cache.items || cache.age>24*60*minute) throw error;
    return json({items:cache.items,stale:true},200,{'x-feed-status':failureType(error)});
  }
  if (cache.skip) return response;
  const {items}=await response.clone().json();
  const onlyIf=cache.etag ? {etagMatches:cache.etag} : {etagDoesNotMatch:'*'};
  await bucket.put(key,JSON.stringify({items,saved:Date.now()}),{onlyIf}).catch(()=>null);
  return response;
}
