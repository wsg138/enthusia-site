import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkinRoute } from '../functions/api/player-skin.js';
import roster from '../functions/lib/player-roster-capture.js';
import textures from '../functions/lib/player-skin-capture.js';

const bedrockId='00000000-0000-0000-0009-01f949e003e4';
const bedrockTexture='a8eef6ef996e4db4e029ee0b000f815225c2b79cc230ca859449a556fabee64d';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNEkAAAAASUVORK5CYII=','base64');
const pngResponse=()=>new Response(png,{headers:{'content-type':'image/png'}});
function request(player,view='head'){
  const url=new URL('https://site.example/api/player-skin');
  url.search=new URLSearchParams({player,view,size:'48'});
  return {request:new Request(url),env:{ASSETS:{fetch:async()=>new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}})}}};
}

test('each player in the captured SMP roster has a valid saved texture ID',()=>{
  assert.ok(roster.players.length>1000);
  for(const [id] of roster.players)assert.match(textures[id]??'',/^[a-f0-9]{32,64}$/,id);
});

test('the two published Bedrock identifiers resolve to the same captured skin for both views',async()=>{
  for(const [player,view,endpoint] of [[bedrockId,'head','avatar'],['*SharkSlayr3251','body','body'],['SharkSlayr3251','head','avatar']]){
    const route=createSkinRoute(async url=>{
      assert.equal(String(url),'https://mc-heads.net/'+endpoint+'/'+bedrockTexture+'/48');
      return pngResponse();
    });
    const result=await route(request(player,view));
    assert.equal(result.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await result.arrayBuffer()),png);
  }
});

test('player skins reject arbitrary URLs and fall back when an upstream sends HTML with HTTP 200',async()=>{
  let calls=0;
  const route=createSkinRoute(async ()=>{calls++;return new Response('<html>unavailable</html>');});
  const invalid=await route(request('https://example.org/skin'));
  assert.equal(invalid.headers.get('content-type'),'image/svg+xml');
  assert.equal(calls,0);
  const missing=await route(request('AbsentName09','body'));
  assert.equal(missing.headers.get('content-type'),'image/svg+xml');
  assert.ok(calls>0);
});

test('a new Floodgate UUID can use the current Geyser skin without a saved texture',async()=>{
  const urls=[];
  const route=createSkinRoute(async url=>{
    urls.push(url);
    return urls.length===1?Response.json({texture_id:bedrockTexture}):pngResponse();
  });
  const result=await route(request('00000000-0000-0000-0009-000000000001'));
  assert.equal(result.headers.get('content-type'),'image/png');
  assert.deepEqual(urls,[
    'https://api.geysermc.org/v2/skin/2533274790395905',
    'https://mc-heads.net/avatar/'+bedrockTexture+'/48'
  ]);
});

test('the 3D models get the whole skin texture, and a clear miss when there is none',async()=>{
  const urls=[];
  const route=createSkinRoute(async url=>{urls.push(String(url));return pngResponse();});
  const result=await route(request(bedrockId,'skin'));
  assert.equal(result.headers.get('content-type'),'image/png');
  assert.deepEqual(urls,['https://mc-heads.net/skin/'+bedrockTexture]);
  const missing=await createSkinRoute(async()=>new Response('no',{status:404}))(request('AbsentName09','skin'));
  assert.equal(missing.status,404);
  assert.equal((await createSkinRoute()(request('https://example.org/skin','skin'))).status,404);
});
