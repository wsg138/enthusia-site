import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../functions/lib/koth.js';
import { kothEntries } from '../public/assets/koth-calendar.js';

const channel = '1433616076507185222';
const id = '1581732439150034947';
const now = Date.parse('2026-12-13T18:16:00Z');
function message(title, extra={}) {
  return {channel_id:channel, id, webhook_id:'123456789012345678', timestamp:'2026-12-13T18:00:00Z',
    edited_timestamp:'2026-12-13T18:15:00Z', embeds:[{title,fields:[
      {name:'KOTH',value:'WinterFell'}, {name:'Captured By',value:'Kirky'}, {name:'Reason',value:'private'}
    ]}], ...extra};
}
function fixture() {
  let stored;
  const env={ ENTHUSIA_SITE_DISCORD_BOT_TOKEN:'x'.repeat(60), EVENTS_DATA:{
    async get(){return stored && {etag:stored.etag,json:async()=>JSON.parse(stored.body)};},
    async put(key,body,{onlyIf}) {
      if(stored ? onlyIf.etagMatches!==stored.etag : onlyIf.etagDoesNotMatch!=='*') return null;
      stored={body,etag:String(Number(stored?.etag||0)+1)};
      return stored;
    }
  }};
  return (rows,time=now)=>snapshot(env,async(url,options)=>{
    assert.equal(options.redirect,'manual');
    assert.ok(url.startsWith('https://discord.com/api/v10/channels/'+channel+'/messages'));
    if(!rows)return new Response('unavailable',{status:403});
    return Response.json(url.endsWith('/'+id)?message('🔥 KOTH Started!'):rows);
  },time);
}
test('accept only the anchored webhook and replace live embeds by message ID',async()=>{
  const read=fixture();
  const first=await read([message('🔥 KOTH Started!'),message('🎉 KOTH Captured!',{id:'1581732439150034948',webhook_id:'222222222222222222'})]);
  assert.deepEqual(first.matches.map(m=>m.status),['active']);
  const result=await read([message('🎉 KOTH Captured!')],now+65000);
  assert.deepEqual(result.matches.map(m=>m.winner),['Kirky']);
  assert.equal(kothEntries(result.matches,new Date(now))[0].period,'past');
  assert.doesNotMatch(JSON.stringify(result),/private|123456789012345678/);
  const stale=await read(null,now+130000);
  assert.equal(stale.stale,true);
  assert.deepEqual(stale.matches,result.matches);
});
test('distinct cancellations and no-winner outcomes survive refresh without inventing a win',async()=>{
  const read=fixture();
  const data=await read([message('🛑 KOTH Cancelled'),message('⌛ KOTH Ended — No Winner',{id:'1581732439150034948'})]);
  assert.deepEqual(data.matches.map(m=>m.status).sort(),['cancelled','no-winner']);
  assert.doesNotMatch(JSON.stringify(data),/Kirky|private/);
  assert.deepEqual((await read(null,now+5000)),data);
  assert.equal((await read([message('',{embeds:[]})],now+65000)).stale,true);
});
test('old live notices expire without a fabricated result',()=>{
  assert.deepEqual(kothEntries([{id,status:'active',at:'2026-12-13T15:00:00Z'}],new Date(now)),[]);
});
test('backfill the linked match outside the latest page and distinguish missing embeds from schema drift',async()=>{
  const read=fixture();
  assert.equal((await read([])).matches[0]?.id,id);
  assert.equal((await read([message('',{embeds:[]})],now+65000)).issue,'empty-embeds');
  assert.equal((await read([message('Changed template')],now+130000)).issue,'format');
});
