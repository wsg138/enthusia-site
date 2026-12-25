import {storeKoth,storeMirror,hasMirror} from '../koth-storage.js';
import {json} from '../responses.js';
import {verifyGuildMirror,verifyVoteMirror,verifyCommunityMirror} from './guild-mirror-identity.js';
import {projectSnapshot,verifyProducer} from './contracts.js';
import {salesStatements,snapshotStatement} from './persistence.js';
import {writeLegacySalesBatch} from './sales-generation-fence.js';

export async function ingest(db,request,env,raw){
  const input=JSON.parse(raw);
  if(input.kind==='market-cards'){
    const receipt=await verifyCommunityMirror('market-cards',request);
    if(!receipt)return json({error:'invalid_producer_signature'},401);
    if(!env.EVENTS_DATA)return json({error:'mirror_unavailable'},503);
    const saved=await storeMirror(env.EVENTS_DATA,input.kind,input,receipt);
    return saved ? json({ok:true,received:input.items.length}) : stale(input.kind);
  }
  if(input.kind==='koth'){
    const receipt=await verifyCommunityMirror('koth',request);
    if(!receipt)return json({error:'invalid_producer_signature'},401);
    const saved=await storeKoth(env.EVENTS_DATA,input,receipt);
    return saved ? json({ok:true,received:input.items.length}) : json({error:'stale_snapshot'},409);
  }
  return ingestCommunity(db,request,env,raw,input);
}
async function mirrorIdentity(request,input){
  let mirrorError;
  const mirrorVerifiers = {
    'monthly-votes': verifyVoteMirror,
    'guild-rosters': verifyGuildMirror,
    guildquests: verifyCommunityMirror.bind(null, 'guildquests'),
    bounties: verifyCommunityMirror.bind(null, 'bounties')
  };
  const verifier = Object.hasOwn(mirrorVerifiers, input.kind) ? mirrorVerifiers[input.kind] : null;
  const mirrorNonce=request.headers.has('authorization')
    ? await verifier?.(request,undefined,undefined,error=>{mirrorError=error;}) : null;
  return {mirrorNonce,mirrorError};
}
async function ingestCommunity(db,request,env,raw,input){
  const {mirrorNonce,mirrorError}=await mirrorIdentity(request,input);
  if(!mirrorNonce&&!await verifyProducer(request,env,raw))
    return json({error:'invalid_producer_signature',...(mirrorError?{identityError:mirrorError}:{})},401);
  return saveVerified(db,request,env,input,mirrorNonce);
}
async function saveVerified(db,request,env,input,mirrorNonce){
  if(mirrorNonce && env.EVENTS_DATA && hasMirror(input.kind)){
    const saved=await storeMirror(env.EVENTS_DATA,input.kind,input,mirrorNonce);
    return saved ? json({ok:true,received:input.items.length}) : stale(input.kind);
  }
  if(!db)return json({error:'community_service_unavailable'},503);
  return writeCommunity(db,request,env,input,mirrorNonce);
}
async function writeCommunity(db,request,env,input,mirrorNonce){
  const now=new Date().toISOString(),nonce=mirrorNonce??request.headers.get('x-enthusia-nonce');
  // Do not let the legacy signed writer bypass the v2 generation hold.
  if(input.kind==='sales'&&env.COMMUNITY_SALES_PROTOCOL==='2')return json({error:'sales_generation_unavailable'},503,{'cache-control':'no-store'});
  return persist(db,input,nonce,now);
}
async function persist(db,input,nonce,now){
  const first=db.prepare('INSERT INTO community_nonces(nonce,occurred_at) VALUES (?,?)').bind(nonce,now);
  const cleanup=db.prepare('DELETE FROM community_nonces WHERE occurred_at<?').bind(new Date(Date.now()-24*60*60*1000).toISOString());
  let statements;
  if(input.kind==='sales'){
    statements=salesStatements(db,input);
  }else{
    const snapshot=projectSnapshot(input.kind,input);
    statements=[snapshotStatement(db,input.kind,snapshot,now)];
  }
  const batch=[first,...statements,cleanup];
  try {
    const result=input.kind==='sales' ? await writeLegacySalesBatch(db,batch) : await db.batch(batch);
    if(input.kind!=='sales'&&!result[1].meta.changes)return stale(input.kind);
  } catch(error) {
    if(String(error).includes('UNIQUE'))return json({error:'producer_replay'},409);
    throw error;
  }
  return json({ok:true,received:input.kind==='prestige'?input.guilds.length:input.items.length});
}
function stale(kind) {
  return json({error:kind==='guildquests'?'stale_quest_snapshot':'stale_snapshot'},409);
}
