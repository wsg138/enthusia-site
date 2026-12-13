import { projectSnapshot } from './community/contracts.js';

const key='events/winterfell-bloom.json';

export async function readKoth(bucket) {
  const object=await bucket.get(key);
  if (!object) return null;
  return projectSnapshot('koth',await object.json());
}

// Keep replay state and the snapshot in one conditional write. The identity
// verifier rejects workflow tokens issued more than ten minutes ago.
export async function storeKoth(bucket,input,nonce) {
  const next=projectSnapshot('koth',input);
  const object=await bucket.get(key);
  const previous=object ? await object.json() : {generatedAt:'',receipts:[]};
  if (next.generatedAt<=previous.generatedAt) return false;
  const receipts=previous.receipts.filter(row=>row.until>Date.now());
  if (receipts.some(row=>row.nonce===nonce)) return false;
  receipts.push({nonce,until:Date.now()+12*60000});
  const onlyIf=object ? {etagMatches:object.etag} : {etagDoesNotMatch:'*'};
  return Boolean(await bucket.put(key,JSON.stringify({...next,receipts}),{onlyIf}));
}
