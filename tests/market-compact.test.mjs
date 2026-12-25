import test from 'node:test';
import assert from 'node:assert/strict';
import {communityApiPath} from '../public/assets/community-route.js';
import * as model from '../public/assets/market/history-model.js';

test('price chart accepts exactly the item history query',()=>{
  const url='insights?view=history&item=blue_wool';
  assert.equal(communityApiPath(url),'/api/community/'+url);
  for(const suffix of ['&item=x','&view=history','&mode=stall']){
    assert.throws(()=>communityApiPath(url+suffix));
  }
  assert.throws(()=>communityApiPath('insights?view=history'));
});

test('compact Market pages preserve absolute ranks, last pages and selected item offsets',()=>{
  assert.deepEqual(model.marketPage(18,5,17),{start:15,end:18});
  assert.deepEqual(model.marketPage(190,8,189),{start:184,end:190});
  assert.deepEqual(model.marketPage(2,8,184),{start:0,end:2});
  assert.deepEqual(model.marketPage(0,8,-1),{start:0,end:0});
});
