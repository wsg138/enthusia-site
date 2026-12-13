import { SNAPSHOT_KINDS, projectSnapshot,validateSale } from './contracts.js';
import { guildDirectoryRequest } from '../live-guild-directory.js';
const MAX_BYTES=150000;
function configuration(kind,env) {
  if(!SNAPSHOT_KINDS.has(kind)&&kind!=='sales'&&kind!=='player_guilds')return null;
  const prefix='COMMUNITY_'+kind.toUpperCase()+'_API';
  try {
    const url=new URL(env[prefix+'_URL']);
    if(url.protocol!=='https:'||url.username||url.password||url.hash)return null;
    if(!url.hostname.includes('.')||url.hostname.includes(':')||/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
      ||/\.(local|localhost|internal|test)$/.test(url.hostname))return null;
    const token=String(env[prefix+'_TOKEN']??'');
    if(/[\r\n]/.test(token)||token.length>8192)return null;
    return {url,headers:{accept:'application/json',...(token?{authorization:'Bearer '+token}:{})}};
  } catch { return null; }
}
async function boundedJson(response) {
  if(!response.ok||Number(response.headers.get('content-length'))>MAX_BYTES)return null;
  if(!response.headers.get('content-type')?.includes('application/json'))return null;
  const reader=response.body?.getReader();if(!reader)return null;
  const chunks=[];let size=0;
  for(;;) {
    const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();return null;}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
export async function readCommunityUpstream(kind,env,fetchImpl=fetch,now=Date.now()) {
  if(kind==='sales')return null;
  let config=configuration(kind,env);
  if(kind==='guildquests' && !env.COMMUNITY_GUILDQUESTS_API_URL) {
    const guilds=guildDirectoryRequest(env);
    if(guilds) config={url:new URL('/api/community/guildquests',guilds.url),headers:guilds.headers};
  }
  if(!config)return null;
  try {
    const response=await fetchImpl(config.url,{method:'GET',headers:config.headers,
      redirect:'manual',signal:globalThis.AbortSignal.timeout(5000)});
    const input=await boundedJson(response);if(!input)return null;
    const generated=Date.parse(input.generatedAt);
    if(!Number.isFinite(generated)||generated>now+60000)return null;
    const data=projectSnapshot(kind,input),updatedAt=new Date(generated).toISOString();
    return {...data,updatedAt,stale:now-Date.parse(data.sourceUpdatedAt??updatedAt)>900000,source:'configured_upstream',limited:input.complete!==true};
  } catch { return null; }
}

export async function readPlayerGuildMemberships(ids,env,fetchImpl=fetch,now=Date.now()) {
  const config=configuration('player_guilds',env);if(!config)return null;
  try {
    if(ids.length<1||ids.length>50)return null;
    config.url.searchParams.set('players',ids.join(','));
    const response=await fetchImpl(config.url,{headers:config.headers,redirect:'manual',signal:globalThis.AbortSignal.timeout(5000)});
    const input=await boundedJson(response),time=Date.parse(input?.generatedAt);
    if(!Number.isFinite(time)||time>now+60000||!Array.isArray(input.items)||input.items.length>50)return null;
    if(input.items.some(row=>!ids.includes(row.id)))return null;
    const projected=projectSnapshot('players',{items:input.items.map(row=>({id:row.id,name:'Guild lookup',guildsKnown:true,guildMemberships:row.guildMemberships}))});
    return {items:projected.items,generatedAt:new Date(time).toISOString()};
  } catch { return null; }
}
export async function readCommunitySales(env,fetchImpl=fetch,now=Date.now(),cursor=null) {
  const config=configuration('sales',env);if(!config)return null;
  try {
    if(cursor!==null) {
      if(typeof cursor!=='string'||!/^[A-Za-z0-9_.:-]{1,80}$/.test(cursor))return null;
      config.url.searchParams.set('after',cursor);
    }
    const response=await fetchImpl(config.url,{method:'GET',headers:config.headers,
      redirect:'manual',signal:globalThis.AbortSignal.timeout(5000)});
    const input=await boundedJson(response);
    if(!Array.isArray(input?.items)||input.items.length>250)return null;
    if(input.nextCursor!==null&&(typeof input.nextCursor!=='string'||!/^[A-Za-z0-9_.:-]{1,80}$/.test(input.nextCursor)))return null;
    if(input.nextCursor!==null&&input.nextCursor===cursor)return null;
    const checkpointCursor=salesCheckpoint(input,cursor);
    if(input.items.some(row=>!['SELL','BUY'].includes(row.direction)||row.currency!=='RAW_GOLD'))return null;
    return {kind:'sales',items:input.items.filter(row=>row.direction==='SELL').map(row=>validateSale(row,now)),nextCursor:input.nextCursor,checkpointCursor,complete:input.complete===true};
  } catch { return null; }
}
// Optional Cloudflare Access credentials protect the sales route independently
// of the Market bearer token. Partial configuration fails closed.
function salesAccessHeaders(env) {
  const id = env.COMMUNITY_SALES_ACCESS_CLIENT_ID;
  const secret = env.COMMUNITY_SALES_ACCESS_CLIENT_SECRET;
  if (id === undefined && secret === undefined) return {};
  const valid = value => typeof value === 'string' && /^[\x21-\x7e]{1,512}$/.test(value);
  if (!valid(id) || !valid(secret)) return null;
  return {'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret};
}

const salesGenerationPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const salesRecordingPattern=/^market-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function readSalesV2(env,fetchImpl=fetch,now=Date.now(),expectedGeneration=null,cursor=null) {
  const config=configuration('sales',env);
  const accessHeaders=salesAccessHeaders(env);
  if(!config||config.url.search||!config.headers.authorization||!accessHeaders)return null;
  const discovery=expectedGeneration===null&&cursor===null;
  if(!discovery&&(!salesGenerationPattern.test(expectedGeneration??'')||typeof cursor!=='string'||
    !/^\d{1,19}$/.test(cursor)||BigInt(cursor)>9223372036854775807n))return null;
  config.url.search=discovery?'?protocol=2':`?protocol=2&after=${cursor}&generation=${expectedGeneration}`;
  try {
    const response=await fetchImpl(config.url,{method:'GET',headers:{...config.headers,...accessHeaders},redirect:'manual',signal:globalThis.AbortSignal.timeout(5000)});
    const input=await boundedJson(response);
    if(input?.protocol!==2||typeof input.generation!=='string'||!salesGenerationPattern.test(input.generation))return null;
    if(discovery)return Object.keys(input).every(key=>['protocol','generation'].includes(key))?{generation:input.generation}:null;
    return parseSalesV2Page(input,expectedGeneration,cursor,now);
  } catch { return null; }
}
export function parseSalesV2Page(input, expectedGeneration, cursor, now = Date.now()) {
  if (!validSalesPageEnvelope(input, expectedGeneration)) return null;
  if (!validV2NextCursor(input.nextCursor, cursor)) return null;
  const checkpointCursor = salesCheckpoint(input, cursor);
  if (input.checkpointCursor === undefined || checkpointCursor === null) return null;
  if (!input.items.every(validPublicSaleRow)) return null;
  const awardCoverage = pageAwardCoverage(input, now);
  const items = input.items.map(row => ({...validateSale(row, now), awardOwner: readAwardOwner(row.awardOwner)}));
  return {kind:'sales', generation:input.generation, items, nextCursor:input.nextCursor,
    checkpointCursor, complete:false, awardCoverage};
}

function validSalesPageEnvelope(input, generation) {
  return input?.protocol === 2 && input.generation === generation && input.complete === false &&
    Array.isArray(input.items) && input.items.length <= 250;
}

function validV2NextCursor(next, after) {
  if (next === null) return true;
  const digits = typeof next === 'string' && next.length > 0 && next.length <= 19 &&
    Array.from(next).every(character => character >= '0' && character <= '9');
  return digits && BigInt(next) > BigInt(after);
}

function pageAwardCoverage(input, now) {
  if (!Object.hasOwn(input, 'awardCoverage')) return undefined;
  const coverage = readAwardCoverage(input.awardCoverage, now);
  if (coverage && input.nextCursor !== null) throw new Error('invalid_award_coverage');
  return coverage;
}

function validPublicSaleRow(row) {
  return row?.direction === 'SELL' && row.currency === 'RAW_GOLD' &&
    typeof row.id === 'string' && row.id.length === 43 && salesRecordingPattern.test(row.id);
}

function salesCheckpoint(input,cursor) {
  if(input.checkpointCursor===undefined)return input.nextCursor;
  const checkpoint=input.checkpointCursor;
  if(typeof checkpoint!=='string'||!/^\d{1,19}$/.test(checkpoint))throw new Error('invalid_sales_checkpoint');
  if(BigInt(checkpoint)>9223372036854775807n)throw new Error('invalid_sales_checkpoint');
  validateCheckpointOrder(checkpoint,cursor);
  if(input.nextCursor!==null&&input.nextCursor!==checkpoint)throw new Error('inconsistent_sales_checkpoint');
  return checkpoint;
}
function validateCheckpointOrder(checkpoint,cursor){
  if(cursor===null)return;
  if(!/^\d{1,19}$/.test(cursor)||BigInt(checkpoint)<BigInt(cursor))throw new Error('backwards_sales_checkpoint');
}

function readAwardOwner(owner) {
  if (owner == null) return null;
  if (typeof owner.id !== 'string' || !salesGenerationPattern.test(owner.id) ||
      typeof owner.representative !== 'string' || !salesGenerationPattern.test(owner.representative) ||
      typeof owner.name !== 'string' || !owner.name.trim() || owner.name.length > 48 ||
      Array.from(owner.name).some(isControlCharacter)) throw new Error('invalid_award_owner');
  return {id:owner.id, name:owner.name, representative:owner.representative};
}

function readAwardCoverage(window, now) {
  if (window == null) return null;
  const from = Date.parse(window.from), through = Date.parse(window.through);
  if (!Number.isFinite(from) || !Number.isFinite(through) || from >= through || through > now + 60000)
    throw new Error('invalid_award_coverage');
  return {from:new Date(from).toISOString(), through:new Date(through).toISOString()};
}

function isControlCharacter(character) {
  const code = character.charCodeAt(0);
  return code < 32 || (code >= 127 && code <= 159);
}
