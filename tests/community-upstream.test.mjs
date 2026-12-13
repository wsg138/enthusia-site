import test from 'node:test';
import assert from 'node:assert/strict';
import { readCommunityUpstream } from '../functions/lib/community/upstream.js';
const at=new Date(Date.now()-60000).toISOString();
test('weekly quests use the configured Guilds host and its existing service credentials', async () => {
  const env = {
    GUILDS_DIRECTORY_DEFAULT_URL: 'https://guilds.example/api/community/guild-directory?limit=50',
    GUILDS_API_BEARER: 'guild-bearer',
    CF_ACCESS_CLIENT_ID: 'service-id',
    CF_ACCESS_CLIENT_SECRET: 'service-secret',
  };
  const calls = [];
  const unavailable = async (url, options) => {
    calls.push({ url: String(url), headers: options.headers, redirect: options.redirect });
    return new Response(null, { status: 503 });
  };
  await readCommunityUpstream('guildquests', env, unavailable);
  assert.deepEqual(calls, [{
    url: 'https://guilds.example/api/community/guildquests',
    headers: {
      Accept: 'application/json', Authorization: 'Bearer guild-bearer',
      'CF-Access-Client-Id': 'service-id', 'CF-Access-Client-Secret': 'service-secret',
    },
    redirect: 'manual',
  }]);
  await readCommunityUpstream('guildquests', {
    ...env, COMMUNITY_GUILDQUESTS_API_URL: 'https://quests.example/public',
    COMMUNITY_GUILDQUESTS_API_TOKEN: 'separate-bearer',
  }, unavailable);
  assert.deepEqual(calls[1], {
    url: 'https://quests.example/public',
    headers: { accept: 'application/json', authorization: 'Bearer separate-bearer' },
    redirect: 'manual',
  });
});
test('configured real feeds are bounded and projected without private fields',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{calls.push({url:String(url),options});return Response.json({generatedAt:at,items:[{id:'player',name:'Player',balance:4,ip:'private'}]});};
  const env={COMMUNITY_PLAYERS_API_URL:'https://api.example/export',COMMUNITY_PLAYERS_API_TOKEN:'test-token'};
  const result=await readCommunityUpstream('players',env,fetchImpl);
  assert.equal(result.items[0].balance,4);assert.equal(result.source,'configured_upstream');
  assert.equal(JSON.stringify(result).includes('private'),false);assert.equal(calls[0].options.headers.authorization,'Bearer test-token');
  assert.equal(calls[0].options.redirect,'manual');assert.equal(calls[0].options.method,'GET');
});
test('missing configuration and unsafe destinations are rejected before fetch',async()=>{
  let calls=0;const fetchImpl=()=>{calls++;throw new Error('not expected');};
  for(const url of [undefined,'http://api.example/export','https://user:password@api.example/export','https://api.example/export#fragment','https://127.0.0.1/export','https://localhost/export']){
    assert.equal(await readCommunityUpstream('players',{COMMUNITY_PLAYERS_API_URL:url},fetchImpl),null);
  }
  assert.equal(await readCommunityUpstream('../secret',{COMMUNITY_PLAYERS_API_URL:'https://api.example'},fetchImpl),null);
  assert.equal(calls,0);
});
test('broken, oversized, invalid and future feeds stay unavailable',async()=>{
  const env={COMMUNITY_PLAYERS_API_URL:'https://api.example/export'};
  for(const response of [new Response('no',{status:503}),new Response('not json'),new Response('x'.repeat(150001)),Response.json({generatedAt:new Date(Date.now()+3600000).toISOString(),items:[]}),Response.json({generatedAt:at,items:[{id:'a',name:'a',balance:-1}]})]){
    assert.equal(await readCommunityUpstream('players',env,async()=>response),null);
  }
  assert.equal(await readCommunityUpstream('players',env,async()=>{throw new Error('network');}),null);
});
test('source timestamp labels stale exports instead of resetting freshness at request time',async()=>{
  const generatedAt=new Date(Date.now()-3600000).toISOString();
  const result=await readCommunityUpstream('bounties',{COMMUNITY_BOUNTIES_API_URL:'https://api.example/export'},async()=>Response.json({generatedAt,items:[]}));
  assert.equal(result.updatedAt,generatedAt);assert.equal(result.stale,true);assert.deepEqual(result.items,[]);
});
