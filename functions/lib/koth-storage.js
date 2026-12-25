import { projectSnapshot } from './community/contracts.js';

const keys=new Map([
  ['market-cards','community/market-cards.json'],
  ['koth','events/winterfell-bloom.json'],
  ['monthly-votes','community/monthly-votes.json'],
  ['guildquests','community/guildquests.json'],
  ['bounties','community/bounties.json']
]);
export const hasMirror=kind=>keys.has(kind);
export async function mirrorRow(bucket,kind) {
  if (!bucket || !hasMirror(kind)) return null;
  try {
    const object=await bucket.get(keys.get(kind));
    if (!object) return null;
    const data=await object.json();
    return {payload:JSON.stringify(projectSnapshot(kind,data)),updated_at:data.generatedAt};
  } catch {
    return null;
  }
}

export async function readKoth(bucket) {
  const object=await bucket.get(keys.get('koth'));
  if (!object) return null;
  return projectSnapshot('koth',await object.json());
}

// Keep replay state and the snapshot in one conditional write. The identity
// verifier rejects workflow tokens issued more than ten minutes ago.
export async function storeKoth(bucket,input,nonce) {
  return storeMirror(bucket,'koth',input,nonce);
}
export async function storeMirror(bucket,kind,input,nonce) {
  const key=keys.get(kind);
  const next=projectSnapshot(kind,input);
  if (!key || !next.generatedAt) throw new Error('invalid_mirror');
  const object=await bucket.get(key);
  const previous=object ? await object.json() : {generatedAt:'',receipts:[]};
  if (next.generatedAt<=previous.generatedAt) return false;
  const receipts=previous.receipts.filter(row=>row.until>Date.now());
  if (receipts.some(row=>row.nonce===nonce)) return false;
  receipts.push({nonce,until:Date.now()+12*60000});
  const onlyIf=object ? {etagMatches:object.etag} : {etagDoesNotMatch:'*'};
  return Boolean(await bucket.put(key,JSON.stringify({...next,receipts}),{onlyIf}));
}
