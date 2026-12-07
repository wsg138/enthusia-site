import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestGet} from '../functions/api/player-profile.js';
import roster from '../functions/lib/player-roster-capture.js';

const bedrockId='00000000-0000-0000-0009-01f949e003e4';
const request=id=>onRequestGet({request:new Request('https://site.example/api/player-profile?id='+id)});

test('every captured player has a public detail record with verified lifetime playtime',async()=>{
  for(const [id] of roster.players){
    const response=await request(id);
    assert.equal(response.status,200,id);
    const player=await response.json();
    assert.equal(player.id,id);
    assert.ok(Number.isInteger(player.playtime.activeMinutes),id);
    assert.ok(player.playtime.activeMinutes>=0,id);
    assert.ok(player.rank,id);
    assert.ok(Array.isArray(player.guilds),id);
    assert.ok(Number.isInteger(player.stats.playerKills),id);
    assert.ok(Number.isInteger(player.stats.deaths),id);
    assert.ok(Array.isArray(player.advancements),id);
  }
});

test('the reported profile shows its captured rank and exact combat totals',async()=>{
  const player=await (await request('02f2a966-6e38-4583-9d57-a04f8984af35')).json();
  assert.equal(player.rank,'Avid');
  assert.deepEqual(player.guilds,[]);
  assert.equal(player.stats.playerKills,13);
  assert.equal(player.stats.deaths,6);
  assert.ok(player.advancements.some(row=>row.title));
});

test('guild roles omit Minecraft formatting and keep the full title',async()=>{
  for(const [id,name,role] of [
    ['a368d767-e196-4a3b-9726-8edf7948b61f','Enthusiast','Founder'],
    ['7415b372-023c-4676-83bc-032a7ef492a0','EnthOpen','Founder'],
    [bedrockId,'Everlights','Trial Member'],
  ]){
    const player=await (await request(id)).json();
    assert.equal(player.guilds.find(guild=>guild.name===name)?.role,role);
  }
});

test('Bedrock profile details include combat and exclude private fields',async()=>{
  const player=await (await request(bedrockId)).json();
  assert.ok(Number.isInteger(player.stats.deaths));
  assert.ok(Number.isInteger(player.stats.playerKills));
  assert.ok(Number.isInteger(player.stats.mobKills));
  assert.doesNotMatch(JSON.stringify(player),/"(?:coordinates|address|ip|permissions|email|inventory|uuid|nodes|discordId)"/i);
  assert.equal((await request('not-a-uuid')).status,400);
  assert.equal((await request('00000000-0000-0000-0000-000000000000')).status,404);
});
