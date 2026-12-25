import roster from '../lib/player-roster-capture.js';
import textures from '../lib/player-skin-capture.js';

const UUID=/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const JAVA_NAME=/^[a-z0-9_]{1,16}$/i;
const BEDROCK=/^00000000000000000009[a-f0-9]{12}$/;
const TEXTURE=/^[a-f0-9]{32,64}$/;
const IMAGE_LIMIT=256*1024;
const compact=id=>id.replaceAll('-','').toLowerCase();
const ids=new Map(roster.players.map(([id])=>[compact(id),id]));
const savedTextures=new Map(Object.entries(textures).map(([id,texture])=>[compact(id),texture]));
const names=new Map();
const aliases=new Map();
function addName(index,name,id) {
  index.set(name,index.has(name)&&index.get(name)!==id?null:id);
}
for(const [id,name] of roster.players) {
  addName(names,name.toLowerCase(),id);
}
for(const [id,name] of roster.players) {
  if(!BEDROCK.test(compact(id)))continue;
  const alias=name.replace(/^[*.]/,'').toLowerCase();
  addName(aliases,alias,id);
}

async function geyserJson(path,fetchImpl) {
  try {
    const response=await fetchImpl('https://api.geysermc.org/v2/'+path,{signal:AbortSignal.timeout(2000),redirect:'manual'});
    return response.ok?await response.json():null;
  } catch { return null; }
}

async function bedrockTexture(id,player,fetchImpl) {
  const gamertag=player.slice(1).replaceAll('_',' ');
  const xuid=id?BigInt('0x'+compact(id)).toString():(await geyserJson('xbox/xuid/'+encodeURIComponent(gamertag),fetchImpl))?.xuid;
  if(!/^\d{1,20}$/.test(xuid??''))return null;
  const skin=await geyserJson('skin/'+xuid,fetchImpl);
  return TEXTURE.test(skin?.texture_id??'')?skin.texture_id:null;
}

async function fetchImage(url,fetchImpl) {
  try {
    const image=await fetchImpl(url,{signal:AbortSignal.timeout(3000)});
    if(!image.ok||!/^image\/png(?:;|$)/i.test(image.headers.get('content-type')??'')||
      Number(image.headers.get('content-length'))>IMAGE_LIMIT)return null;
    const reader=image.body?.getReader();
    if(!reader)return null;
    const parts=[];
    let length=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.length;
      if(length>IMAGE_LIMIT){await reader.cancel();return null;}
      parts.push(value);
    }
    const bytes=new Uint8Array(length);
    let offset=0;
    for(const part of parts){bytes.set(part,offset);offset+=part.length;}
    return length>=33&&[137,80,78,71,13,10,26,10].every((byte,index)=>bytes[index]===byte)?bytes:null;
  } catch { return null; }
}

async function placeholder(env,url) {
  const asset=await env.ASSETS.fetch(new URL('/assets/market/player-head-base.svg',url));
  return new Response(asset.body,{headers:{'content-type':'image/svg+xml','cache-control':'public, max-age=120','x-content-type-options':'nosniff'}});
}

// The page draws the default skin itself, so there is no stand-in texture to send.
const noSkin=()=>new Response(null,{status:404,headers:{'cache-control':'public, max-age=120','x-content-type-options':'nosniff'}});

export function createSkinRoute(fetchImpl=fetch) {
  return async function ({request,env,waitUntil}) {
    const url=new URL(request.url);
    const player=(url.searchParams.get('player')??'').trim();
    const wanted=url.searchParams.get('view');
    // 'skin' is the whole texture, for the 3D player models; the others are finished pictures.
    const view=wanted==='skin'?'skin':wanted==='body'?'body':'avatar';
    const size=Number(url.searchParams.get('size'));
    const pixels=[32,40,48,64,72,82,96,128,180].includes(size)?size:64;
    const missing=()=>view==='skin'?noSkin():placeholder(env,url);
    if(!/^[a-z0-9_.* -]{1,40}$/i.test(player))return missing();
    const rawId=UUID.test(player)?compact(player):null;
    const nameKey=player.toLowerCase();
    const id=rawId?(ids.get(rawId)??player):(names.has(nameKey)?names.get(nameKey):aliases.get(nameKey.replace(/^[*.]/,'')));
    const bedrock=id?BEDROCK.test(compact(id)):/^[*.][a-z0-9_ ]{1,16}$/i.test(player);
    const capture=id&&savedTextures.get(compact(id));
    const name=JAVA_NAME.test(player)?player.toLowerCase():null;
    const cache=globalThis.caches?.default;
    const cacheUrl=new URL(url.pathname,url);
    cacheUrl.search=new URLSearchParams({player:id?compact(id):player.toLowerCase(),view,...(view==='skin'?{}:{size:String(pixels)})});
    const cached=await cache?.match(cacheUrl.href);
    if(cached)return cached;
    const avatarUrl=key=>'https://mc-heads.net/'+view+'/'+key+(view==='skin'?'':'/'+pixels);
    let image=capture?await fetchImage(avatarUrl(capture),fetchImpl):null;
    if(!image){
      const javaId=id&&compact(id)[12]==='4'?compact(id):name;
      const identifier=bedrock?await bedrockTexture(id,player,fetchImpl):javaId;
      if(identifier&&identifier!==capture)image=await fetchImage(avatarUrl(identifier),fetchImpl);
    }
    if(!image&&!bedrock&&name&&view==='avatar')image=await fetchImage('https://minotar.net/helm/'+name+'/'+pixels,fetchImpl);
    if(!image)return missing();
    const response=new Response(image,{headers:{'content-type':'image/png','cache-control':'public, max-age=3600','x-content-type-options':'nosniff'}});
    if(cache&&waitUntil)waitUntil(cache.put(cacheUrl.href,response.clone()).catch(()=>{}));
    return response;
  };
}

export const onRequestGet=createSkinRoute();
