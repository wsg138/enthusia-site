import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {handleCommunity} from '../functions/lib/community/service.js';
import {projectPrestige,readPrestige} from '../functions/lib/live-prestige.js';
import {communityApiPath} from '../public/assets/community-route.js';

const sample = JSON.parse(readFileSync(new URL('./fixtures/prestige-snapshot.json', import.meta.url)));
const env = {GUILDS_PRESTIGE_API_URL:'https://guilds.example/api/community/prestige',GUILDS_API_BEARER:'test-token'};
const clock = Date.parse(sample.generatedAt);
test('public Hall routes to the Prestige feed and uses the production default producer URL', async () => {
  assert.equal(communityApiPath('prestige'), '/api/community/prestige');
  const configured={GUILDS_PRESTIGE_DEFAULT_URL:env.GUILDS_PRESTIGE_API_URL,GUILDS_API_BEARER:env.GUILDS_API_BEARER};
  const result=await readPrestige(configured,null,async(url,options)=>{
    assert.equal(String(url),configured.GUILDS_PRESTIGE_DEFAULT_URL);
    assert.equal(options.headers.Authorization,'Bearer test-token');
    return Response.json(sample);
  },clock);
  assert.equal(result.revision,sample.revision);
});
test('public endpoint keeps an empty server snapshot separate from an unavailable feed', async () => {
  const empty={...sample,guilds:[],recent:[],tiers:sample.tiers.map(t=>({...t,first:null,guildCount:0})),
    totals:{prestiges:0,guildsPrestiged:0,tiersClaimed:0,goldSpent:0}};
  const context={request:new Request('https://example.org/api/community/prestige'),env:{},params:{path:'prestige'}};
  assert.equal((await handleCommunity(context)).status,503);
  context.env.COMMUNITY_DB={prepare:sql=>({first:async()=>sql.includes("'prestige'")?{payload:JSON.stringify(empty)}:null})};
  const response=await handleCommunity(context);
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).guilds,[]);
});
test('prestige accepts the supplied contract and rejects incomplete, private or inconsistent records', () => {
  assert.equal(projectPrestige(sample).revision, sample.revision);
  for (const change of [
    s => {delete s.guilds[0].banner;},
    s => {s.guilds[0].privateNote='hidden';},
    s => {s.guilds[0].hallRank=2;},
    s => {s.guilds[0].history.reverse();},
    s => {s.guilds[0].history[0].creditedTotal=-1;}
  ]) {
    const invalid=structuredClone(sample);
    change(invalid);
    assert.throws(()=>projectPrestige(invalid), /invalid_prestige/);
  }
});
test('the public Hall restores a missing guild banner from the verified backup by UUID', async () => {
  const snapshot=structuredClone(sample);
  for (const guild of snapshot.guilds) for (const milestone of guild.history) milestone.credited=[];
  snapshot.guilds[0].id='de063b44-fec7-4aeb-b9da-f14ff10ebbff';
  snapshot.guilds[0].banner=null;
  const context={request:new Request('https://example.org/api/community/prestige'),params:{path:'prestige'},
    env:{COMMUNITY_DB:{prepare:sql=>({first:async()=>sql.includes("'prestige'")?{payload:JSON.stringify(snapshot)}:null})}}};
  const {guilds}=await (await handleCommunity(context)).json();
  assert.equal(guilds[0].banner?.baseColor,'GRAY');
  assert.ok(guilds[0].banner.patterns.length>0);
  assert.deepEqual(guilds[1].banner,snapshot.guilds[1].banner);
});
test('reader authenticates, rejects redirects, and distinguishes fresh, stale and unavailable', async () => {
  const upstream=async (url,options)=>{
    assert.equal(String(url),env.GUILDS_PRESTIGE_API_URL);
    assert.equal(options.headers.Authorization,'Bearer test-token');
    assert.equal(options.redirect,'manual');
    return Response.json(sample);
  };
  assert.equal((await readPrestige(env,null,upstream,clock)).stale,false);
  const cached={...sample,generatedAt:new Date(clock+1000).toISOString()};
  assert.equal((await readPrestige(env,cached,upstream,clock+1000000)).generatedAt,cached.generatedAt);
  assert.equal((await readPrestige({},sample,upstream,clock+1000000)).stale,true);
  assert.equal(await readPrestige(env,null,()=>new Response(null,{status:401}),clock),null);
  assert.equal(await readPrestige(env,null,()=>Response.redirect('https://example.org/login'),clock),null);
});

test('a guild may send what its statue wears, and nothing outside that contract', () => {
  const piece={m:'netherite',t:'silence',c:'diamond',dye:null,asset:null};
  const statue={skinId:'de063b44-fec7-4aeb-b9da-f14ff10ebbff',skin:'ToxikFlame11',title:'tidal',color:null,plinth:'gilded',
    armor:{head:{...piece,t:null,c:null,asset:'crown_of_sorrow'},chest:piece,legs:{m:'leather',t:null,c:null,dye:0x3d7bff,asset:null},feet:piece}};
  const dressed=structuredClone(sample);
  dressed.guilds[0].statue=statue;
  assert.deepEqual(projectPrestige(dressed).guilds[0].statue,statue);
  for (const change of [s=>{s.armor.head.m='bedrock';}, s=>{s.plinth='obsidian';}, s=>{s.armor.chest.t='<b>';}, s=>{delete s.armor.feet;}, s=>{s.owner='hidden';}]) {
    const invalid=structuredClone(dressed);
    change(invalid.guilds[0].statue);
    assert.throws(()=>projectPrestige(invalid), /invalid_prestige/);
  }
});
