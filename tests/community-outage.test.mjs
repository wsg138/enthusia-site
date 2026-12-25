import test from 'node:test';
import assert from 'node:assert/strict';
import {handleCommunity} from '../functions/lib/community/service.js';
import {storeMirror} from '../functions/lib/koth-storage.js';
import {guildQuestPreview} from '../scripts/guild-quests-preview-data.mjs';

function bucket(){
  const map=new Map();
  return {
    get:async key=>map.get(key),

    put:async(key,body,{onlyIf}={})=>{
      const current=map.get(key);
      if(current && onlyIf && current.etag!==onlyIf.etagMatches)return null;
      map.set(key,{etag:String(Date.now()),json:async()=>JSON.parse(body)});
      return map.get(key);
    }
  };
}
function read(env,kind){
  return handleCommunity({env,params:{path:kind},request:new Request('https://enthusia.info/api/community/'+kind)});
}
const offline={prepare(){throw new Error('D1_ERROR: daily limit reached - private details');}};
test('outage retains only published news after a successful public read',async()=>{
  const env={EVENTS_DATA:bucket(),COMMUNITY_DB:{prepare:()=>({bind:()=>({all:async()=>({results:[
    {payload:JSON.stringify({kind:'news',status:'published',title:'Update',discordSummary:'hidden'})},
    {payload:JSON.stringify({kind:'news',status:'draft',title:'hidden'})}
  ]})})})}};
  assert.equal((await read(env,'news')).status,200);
  const object=await env.EVENTS_DATA.get('community/published-news.json');
  const saved=await object.json();
  await env.EVENTS_DATA.put('community/published-news.json',JSON.stringify({...saved,saved:Date.now()-120000}));
  env.COMMUNITY_DB=offline;
  const result=await read(env,'news');
  assert.equal(result.status,200);
  assert.equal(result.headers.get('x-feed-status'),'capacity');
  assert.deepEqual((await result.json()).items,[{kind:'news',title:'Update'}]);
});
test('Bloom snapshots are isolated by kind and served without D1 or replay metadata',async()=>{
  const env={EVENTS_DATA:bucket(),COMMUNITY_DB:offline};
  const generatedAt=new Date().toISOString();
  for (const input of [
    {kind:'monthly-votes',month:generatedAt.slice(0,7),items:[{name:'A',votes:3}]},
    {kind:'bounties',items:[]},
    {...guildQuestPreview(),kind:'guildquests'}
  ]){
    await storeMirror(env.EVENTS_DATA,input.kind,{...input,generatedAt},'hidden');
    const response=await read(env,input.kind);
    assert.equal(response.status,200);
    assert.doesNotMatch(await response.text(),/hidden/);
  }
});
test('a public cover survives a database outage while unknown and withdrawn images stay protected',async()=>{
  const id='a'.repeat(32),image='/api/community/news-media/'+id;
  const env={EVENTS_DATA:bucket(),COMMUNITY_DB:offline,COMPETITIONS_MEDIA:{get:async()=>({body:'image',httpMetadata:{contentType:'image/png'}})}};
  const key='community/published-news.json';
  await env.EVENTS_DATA.put(key,JSON.stringify({saved:Date.now(),items:[{kind:'news',image}]}));
  assert.equal((await read(env,'news-media/'+id)).status,200);
  assert.notEqual((await read(env,'news-media/'+'b'.repeat(32))).status,200);
  await env.EVENTS_DATA.put(key,JSON.stringify({invalidated:Date.now()}));
  assert.notEqual((await read(env,'news-media/'+id)).status,200);
});
