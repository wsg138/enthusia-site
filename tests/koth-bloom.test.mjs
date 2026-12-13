import test from 'node:test';
import assert from 'node:assert/strict';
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
test('calendar uses direct server results even without Discord credentials or R2',async()=>{
  const db={prepare:()=>({first:async()=>({payload:JSON.stringify(input)})})};
  const response=await onRequestGet({env:{COMMUNITY_DB:db}});
  const data=await response.json();
  assert.equal(data.stale,false);
  assert.deepEqual(data.matches,[match]);
});
