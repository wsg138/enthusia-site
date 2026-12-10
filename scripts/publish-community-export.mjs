import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { projectSnapshot,validateSale } from '../functions/lib/community/contracts.js';
import { guildMirrorAudience,voteMirrorAudience,communityMirrorAudience } from '../functions/lib/community/guild-mirror-identity.js';

// Explicit operator invocation only. Never called by tests/builds or scheduled locally.
const [file,site,mode]=process.argv.slice(2);
if(!file||!site)throw new Error('Usage: node scripts/publish-community-export.mjs export.json https://your-reviewed-site');
const url=new URL('/api/community/ingest',site);
if(url.protocol!=='https:'||url.username||url.password)throw new Error('An HTTPS site origin is required.');
const chunks=[];
if(file==='-')for await(const chunk of process.stdin)chunks.push(chunk);
let input=JSON.parse(file==='-'?Buffer.concat(chunks).toString('utf8'):await readFile(file,'utf8'));
const secretName=input.kind==='guild-rosters'?'GUILD_ROSTER_INGEST_SECRET':'COMMUNITY_INGEST_SECRET';
const secret=process.env[secretName];
if(mode!=='--github-oidc'&&(!secret||secret.length<32))throw new Error('Set '+secretName+' for this publish invocation.');
if(input.kind==='sales'){
  if(!Array.isArray(input.items)||input.items.length>250)throw new Error('Sales batches must contain at most 250 events.');
  input.items=input.items.map(item=>validateSale(item));
}else input={kind:input.kind,...projectSnapshot(input.kind,input)};
const body=JSON.stringify(input);if(new TextEncoder().encode(body).length>150000)throw new Error('Export exceeds the request size limit.');
async function authHeaders(){
  if(mode==='--github-oidc'){
    const audience=new Map([['guild-rosters',guildMirrorAudience],['monthly-votes',voteMirrorAudience]]).get(input.kind)
      ?? communityMirrorAudience(input.kind);
    if(!audience||url.origin!=='https://enthusia.info')throw new Error('GitHub identity is scoped to production mirror exports.');
    const endpoint=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
    endpoint.searchParams.set('audience',audience);
    const result=await fetch(endpoint,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error'});
    if(!result.ok)throw new Error('GitHub rejected the identity request (HTTP '+result.status+').');
    return {authorization:'Bearer '+(await result.json()).value};
  }
  const timestamp=String(Date.now()),nonce=randomBytes(16).toString('hex'),encoder=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=[...new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(`${timestamp}\n${nonce}\n${url.pathname}\n${body}`)))].map(value=>value.toString(16).padStart(2,'0')).join('');
  return {'x-enthusia-timestamp':timestamp,'x-enthusia-nonce':nonce,'x-enthusia-signature':signature};
}
const response=await fetch(url,{method:'POST',redirect:'error',headers:{'content-type':'application/json',...await authHeaders()},body});
if(!response.ok){
  const message=await response.json().catch(()=>null);
  const reason=[message?.error,message?.identityError].filter(value=>typeof value==='string'&&/^[a-z0-9_-]{1,60}$/i.test(value)).join(', ');
  throw new Error('Export was rejected (HTTP '+response.status+(reason?', '+reason:'')+').');
}
console.log('Export accepted: '+input.kind+', '+(input.kind==='prestige'?input.guilds.length:input.items.length)+' public records.');
