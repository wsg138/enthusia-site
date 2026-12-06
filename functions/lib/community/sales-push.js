import { json } from '../responses.js';
import { verifyProducer } from './contracts.js';
import { buildFencedSalesPage, hasMarketAwardStorage } from './sales-generation-fence.js';
import { parseSalesV2Page } from './upstream.js';

const source = 'market-push-v2';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const cursor = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value)
  && BigInt(value) <= 9223372036854775807n;
const reply = (payload, status = 200) => json(payload, status, { 'cache-control': 'no-store' });
const conflict = () => reply({ error: 'sales_checkpoint_or_generation_changed' }, 409);

export async function receiveMarketSales(env, request, raw) {
  if (env.COMMUNITY_SALES_PUSH_ENABLED !== 'true') return reply({ error: 'sales_push_disabled' }, 503);
  if (!await verifyProducer(request, { COMMUNITY_INGEST_SECRET: env.COMMUNITY_SALES_PUSH_SECRET }, raw)) {
    return reply({ error: 'invalid_producer_signature' }, 401);
  }
  const input = JSON.parse(raw);
  if (input?.protocol !== 2 || typeof input.generation !== 'string' || !uuid.test(input.generation)) {
    return reply({ error: 'invalid_sales_generation' }, 400);
  }
  const db = env.COMMUNITY_DB;
  const state = await db.prepare('SELECT generation,revision,mode FROM market_generation_state WHERE id=1').first();
  if (state?.mode !== 'active' || state.generation !== input.generation || !Number.isSafeInteger(state.revision)) return conflict();

  const saved = await db.prepare("SELECT payload FROM community_snapshots WHERE kind='sales_cursor'").first();
  const checkpoint = saved ? JSON.parse(saved.payload) : null;
  if (saved && (checkpoint?.source !== source || checkpoint.generation !== state.generation || !cursor(checkpoint.cursor))) {
    return conflict();
  }
  const after = checkpoint?.cursor ?? null;
  if (Object.keys(input).length === 2) return reply({ protocol: 2, generation: state.generation, cursor: after });
  if (input.after !== after) return conflict();

  const page = parseSalesV2Page(input, state.generation, after ?? '0');
  if (!page || !cursor(page.checkpointCursor) ||
      (page.items.length ? BigInt(page.checkpointCursor) <= BigInt(after ?? '0') : page.checkpointCursor !== (after ?? '0')) ||
      new Set(page.items.map(sale => sale.id)).size !== page.items.length) {
    return reply({ error: 'invalid_sales_page' }, 400);
  }

  const recordAwards = await hasMarketAwardStorage(db);
  const statements = buildFencedSalesPage(db, { source, generation: state.generation,
    revision: state.revision, priorCursor: after, page, recordAwards });
  try {
    const now = new Date().toISOString();
    const nonce = 'market-push:' + request.headers.get('x-enthusia-nonce');
    const consume = db.prepare('INSERT INTO community_nonces(nonce,occurred_at) VALUES (?,?)').bind(nonce, now);
    const prune = db.prepare('DELETE FROM community_nonces WHERE occurred_at<?')
      .bind(new Date(Date.now() - 86400000).toISOString());
    await db.batch([consume, ...statements, prune]);
  } catch (error) {
    if (/constraint/i.test(String(error))) return conflict();
    throw error;
  }
  return reply({ protocol: 2, generation: state.generation, cursor: page.checkpointCursor });
}
