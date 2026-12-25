import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSnapshot} from '../functions/lib/community/contracts.js';
import {marketHistoryModel} from '../public/assets/market/history-model.js';
const week='2025-12-01';
const stats={week,stall:'stall15',quantity:100,gold:51,buyers:3,best:['diamond','netherite_ingot']};
const project=row=>projectSnapshot('market-cards',{generatedAt:new Date().toISOString(),items:[row]});
test('only weekly totals and public item keys survive the mirror boundary',()=>{
  assert.deepEqual(project({...stats,buyerIds:['private']}).items,[stats]);
  for(const changes of [{buyers:101},{best:['bad item']},{week:'2025-12-02'},{buyers:-1}]){
    assert.throws(()=>project({...stats,...changes}));
  }
});
test('cards use only matching weekly sales and never infer missing buyers',()=>{
  const winner={name:'stall15',gold:51,quantity:100};
  const get=extra=>marketHistoryModel({leaders:[],prices:[],stallTotals:[]},
    {leaders:[],hallOfFame:[{week,winner}],cards:[{...stats,...extra}]}).winners[0];
  assert.equal(get({}).buyers,3);
  assert.deepEqual(get({}).best.map(b=>b[0]),['Diamond','Netherite Ingot']);
  for(const extra of [{gold:52},{quantity:99},{stall:'stall1'},{week:'2025-12-08'}]){
    assert.equal(get(extra).buyers,undefined);
    assert.deepEqual(get(extra).best,[]);
  }
  assert.equal(get({buyers:null}).buyers,null);
});

test('the Hall feed returns validated statistics without mirror receipts or buyer IDs',async()=>{
  const {handleCommunity}=await import('../functions/lib/community/service.js');
  const {storeMirror}=await import('../functions/lib/koth-storage.js');
  const data=new Map();
  const bucket={get:async key=>data.get(key),put:async(key,text)=>{
    data.set(key,{json:async()=>JSON.parse(text)});
    return true;
  }};
  const input={generatedAt:new Date().toISOString(),items:[{...stats,buyerIds:['private']}]};
  assert.equal(await storeMirror(bucket,'market-cards',input,'secret-receipt'),true);
  const env={EVENTS_DATA:bucket,COMMUNITY_DB:{prepare:()=>({first:async()=>null})}};
  const request=new Request('https://enthusia.info/api/community/insights?view=stall-hall');
  const response=await handleCommunity({request,params:{path:'insights'},env});
  assert.deepEqual(await response.json(),{awards:[],cards:[stats]});
});
