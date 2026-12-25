import {json} from '../responses.js';

const types=new Set(['news','changelog','roadmap']);
export const cachedCollection=kind=>types.has(kind);
const storageKey=kind=>'community/published-'+kind+'.json';
const minute=60000;

export function failureType(error) {
  const name=String(error?.message);
  if (/limit|quota/i.test(name)) return 'capacity';
  if (/D1_|SQLITE/i.test(name)) return 'storage';
  return 'unavailable';
}

export async function invalidateNews(bucket,kind) {
  // A tombstone changes the ETag so an older concurrent read cannot refill the cache.
  if (bucket && cachedCollection(kind)) await bucket.put(storageKey(kind),JSON.stringify({invalidated:Date.now()}));
}

async function previous(bucket,key) {
  try {
    const object=await bucket.get(key);
    if (!object) return {};
    const data=await object.json();
    return {skip:Date.now()-data.invalidated<minute,etag:object.etag,items:data.items,age:Date.now()-data.saved};
  } catch {
    return {skip:true};
  }
}

export async function newsFeed(bucket,kind,load) {
  if (!bucket) return load();
  const key=storageKey(kind);
  const cache=await previous(bucket,key);
  if (cache.items && cache.age<minute) return json({items:cache.items});
  return refreshNews(bucket,load,cache,key);
}
async function refreshNews(bucket,load,cache,key){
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

export async function publishedImage(bucket,url) {
  if (!bucket) return false;
  const cache=await previous(bucket,storageKey('news'));
  if (!Array.isArray(cache.items) || !(cache.age<=24*60*minute)) return false;
  return cache.items.some(post=>post.kind==='news' && (post.image===url || post.body?.includes(url)));
}
