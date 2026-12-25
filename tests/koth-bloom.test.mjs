import test from 'node:test';
import assert from 'node:assert/strict';
import {storeKoth} from '../functions/lib/koth-storage.js';
import {projectSnapshot} from '../functions/lib/community/contracts.js';
import {communityMirrorAudience} from '../functions/lib/community/guild-mirror-identity.js';
import {onRequestGet} from '../functions/api/events/koth.js';

const generatedAt = new Date().toISOString();
const match = {id:'bloom-123',at:generatedAt,status:'won',winner:'Winter'};
const input = {generatedAt,items:[{...match,detail:'private'}]};
test('Bloom KOTH exports have a dedicated audience and only public fields',()=>{
  assert.equal(communityMirrorAudience('koth'),'https://enthusia.info/api/community/ingest/koth');
  assert.deepEqual(projectSnapshot('koth',input).items,[match]);
  for(const items of [[match,match],[{...match,status:'private'}],[{...match,at:'bad'}]]){
    assert.throws(()=>projectSnapshot('koth',{generatedAt,items}));
  }
});
test('calendar uses direct server results even without Discord credentials or D1',async()=>{
  let stored;
  const bucket={
    get:async()=>stored,
    put:async(key,body,{onlyIf})=>{
      assert.equal(onlyIf.etagDoesNotMatch,'*');
      stored={etag:'etag',json:async()=>JSON.parse(body)};
      return stored;
    }
  };
  assert.equal(await storeKoth(bucket,input,'first'),true);
  assert.equal(await storeKoth(bucket,input,'second'),false);
  assert.equal(await storeKoth(bucket,{...input,generatedAt:new Date(Date.now()+5000).toISOString()},'first'),false);
  const response=await onRequestGet({env:{EVENTS_DATA:bucket}});
  const data=await response.json();
  assert.equal(data.stale,false);
  assert.deepEqual(data.matches,[match]);
});
