import { salesStatements } from '../functions/lib/community/persistence.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { d1 } from './support/d1-sqlite.mjs';
import { handleCommunity } from '../functions/lib/community/service.js';

const path = '/api/community/sales-ingest';
const generation = '4a200000-0000-4000-8000-000000000001';
const otherGeneration = '4a200000-0000-4000-8000-000000000002';
const secret = randomBytes(32).toString('hex');
const sale = {
  id: 'market-4a200000-0000-4000-8000-000000000100', stall: 'stall12', guild: '',
  item: 'diamond', quantity: 2, gold: 30, occurredAt: new Date().toISOString(),
  direction: 'SELL', currency: 'RAW_GOLD'
};
const page = { protocol: 2, generation, after: null, items: [sale], checkpointCursor: '1',
  nextCursor: null, complete: false, awardCoverage: null };

function setup(options) {
  const sql = new DatabaseSync(':memory:');
  for (const file of ['0001_community','0002_market_generation_fence','0003_weekly_stall_awards','0004_market_automatic_awards','0006_market_modified_sales']) {
    sql.exec(readFileSync(new URL('../migrations/community/' + file + '.sql', import.meta.url), 'utf8'));
  }
  sql.prepare("INSERT INTO market_generation_state VALUES (1,?,0,'active')").run(generation);
  const env = { COMMUNITY_DB: d1(sql, options), COMMUNITY_SALES_PUSH_ENABLED: 'true',
    COMMUNITY_SALES_PUSH_SECRET: secret, COMMUNITY_INGEST_SECRET: 'legacy-secret-that-cannot-send-push-sales' };
  function send(payload, { key = secret, mutate = text => text } = {}) {
    const raw = JSON.stringify(payload), time = String(Date.now()), nonce = randomUUID();
    const signature = createHmac('sha256', key).update([time,nonce,path,raw].join('\n')).digest('hex');
    return handleCommunity({
      request: new Request('https://market.example' + path, { method: 'POST', body: mutate(raw),
        headers: { 'x-enthusia-timestamp': time, 'x-enthusia-nonce': nonce, 'x-enthusia-signature': signature } }),
      params: { path: ['sales-ingest'] }, env
    });
  }
  return { sql, env, send };
}

test('lost acknowledgment, replay and duplicate sale ID leave only one recorded sale', async () => {
  const { sql, send, env } = setup();
  assert.deepEqual(await (await send({ protocol: 2, generation })).json(), { protocol: 2, generation, cursor: null });
  assert.equal((await send(page)).status, 200);
  assert.equal((await send(page)).status, 409);
  assert.deepEqual(await (await send({ protocol: 2, generation })).json(), { protocol: 2, generation, cursor: '1' });
  assert.equal((await send({ ...page, after: '1', checkpointCursor: '2' })).status, 200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM market_sales').get().n, 1);
  const tracker = await handleCommunity({request: new Request('https://market.example/api/community/insights'),
    env, params: {path:['insights']}});
  const result = await tracker.json();
  assert.equal(result.sales, 1);
  assert.equal(result.prices[0].item, 'diamond');
});

test('only the dedicated signature and the active producer generation can write', async () => {
  const { sql, env, send } = setup();
  assert.equal((await send(page, { key: env.COMMUNITY_INGEST_SECRET })).status, 401);
  assert.equal((await send(page, { mutate: text => text.replace('"gold":30','"gold":31') })).status, 401);
  assert.equal((await send({ ...page, generation: otherGeneration })).status, 409);
  sql.exec("UPDATE market_generation_state SET mode='reconcile'");
  assert.equal((await send(page)).status, 409);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM market_sales').get().n, 0);
});

test('a generation rotation during the transaction and malformed cursors cannot commit', async () => {
  let shouldRotate = false;
  const { sql, send } = setup({ beforeBatch: database => {
    if (shouldRotate) database.prepare('UPDATE market_generation_state SET generation=?,revision=revision+1').run(otherGeneration);
  } });
  assert.equal((await send({ ...page, checkpointCursor: '0' })).status, 400);
  assert.equal((await send({ ...page, items: [], checkpointCursor: '4' })).status, 400);
  shouldRotate = true;
  assert.equal((await send(page)).status, 409);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM market_sales').get().n, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM community_snapshots WHERE kind='sales_cursor'").get().n, 0);
});

test('variant sales keep verified ownership and reject replay as a priced material', async () => {
  const {sql,send}=setup();
  const variant={...sale,item:'variant_diamond',awardOwner:{id:generation,name:'Player',representative:generation}};
  assert.equal((await send({...page,items:[variant]})).status,200);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM market_sales').get().n,0);
  assert.equal(sql.prepare('SELECT owner_name FROM market_stall_owners').get().owner_name,'Player');
  assert.equal(sql.prepare('SELECT gold FROM market_stall_sales').get().gold,30);
  assert.throws(()=>sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)').run(sale.id,sale.stall,'','diamond',2,30,sale.occurredAt));
  sql.close();
});

test('modified sales raise stall totals without moving prices or material history',async()=>{
  const {env,sql}=setup();
  const db=env.COMMUNITY_DB;
  const insights=async(query='')=>{
    const request=new Request('https://market.example/api/community/insights'+query);
    const response=await handleCommunity({request,env,params:{path:['insights']}});
    assert.equal(response.status,200);
    return response.json();
  };
  const occurredAt=new Date(Date.now()-1000).toISOString();
  const sale={id:'one',stall:'stall1',guild:'',item:'diamond',quantity:1,gold:2,occurredAt};
  const modified={...sale,id:'two',item:'variant_diamond',gold:100};
  await db.batch(salesStatements(db,{items:[sale,modified,modified]}));
  assert.equal(sql.prepare('SELECT SUM(gold) AS gold FROM market_sales').get().gold,2);
  const summary=await insights();
  assert.equal(summary.prices.length,1);
  assert.equal(summary.prices[0].price,2);
  const rank=await insights('?view=leaderboard&period=all&mode=stall');
  assert.equal(rank.leaders[0].gold,102);
  assert.equal(rank.recordedSales,2);
  await assert.rejects(db.batch(salesStatements(db,{items:[{...modified,gold:200}]})));
  sql.close();
});

test('D1 modified sales migration can run again and protects existing material IDs', t => {
  const {sql} = setup();
  t.after(() => sql.close());
  sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)')
    .run(sale.id, sale.stall, '', sale.item, sale.quantity, sale.gold, sale.occurredAt);
  sql.exec(readFileSync(new URL('../migrations/community/0006_market_modified_sales.sql', import.meta.url), 'utf8'));
  assert.throws(() => sql.prepare('INSERT INTO market_modified_sales VALUES (?,?,?,?,?,?,?)')
    .run(sale.id, sale.stall, '', 'variant_diamond', 1, 99, sale.occurredAt), /sale already priced/);
  assert.equal(sql.prepare('SELECT sum(gold) AS total FROM market_stall_sales').get().total, sale.gold);
  assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});
