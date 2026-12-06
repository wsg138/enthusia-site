import { json } from '../responses.js';
import { verifyProducer } from './contracts.js';
import { buildFencedSalesPage, hasMarketAwardStorage } from './sales-generation-fence.js';
import { parseSalesV2Page } from './upstream.js';

const source = 'market-push-v2';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const reply = (payload, status = 200) => json(payload, status, { 'cache-control': 'no-store' });
const conflict = () => reply({ error: 'sales_checkpoint_or_generation_changed' }, 409);

function validCursor(value) {
  if (typeof value !== 'string' || value.length > 19) return false;
  try {
    const number = BigInt(value);
    return number >= 0n && number <= 9223372036854775807n && number.toString() === value;
  } catch { return false; }
}

function validProducer(input) {
  return input?.protocol === 2 && typeof input.generation === 'string' &&
    input.generation.length === 36 && uuid.test(input.generation);
}

async function activePushCheckpoint(db, generation) {
  const state = await db.prepare('SELECT generation,revision,mode FROM market_generation_state WHERE id=1').first();
  if (state?.mode !== 'active' || state.generation !== generation || !Number.isSafeInteger(state.revision)) return null;
  const saved = await db.prepare("SELECT payload FROM community_snapshots WHERE kind='sales_cursor'").first();
  if (!saved) return { state, after: null };
  const checkpoint = JSON.parse(saved.payload);
  if (checkpoint?.source !== source || checkpoint.generation !== generation || !validCursor(checkpoint.cursor)) return null;
  return { state, after: checkpoint.cursor };
}

function responseCheckpoint(generation, cursor) {
  return reply({ protocol: 2, generation, cursor });
}

export async function receiveMarketSales(env, request, raw) {
  if (env.COMMUNITY_SALES_PUSH_ENABLED !== 'true') return reply({ error: 'sales_push_disabled' }, 503);
  if (!await verifyProducer(request, { COMMUNITY_INGEST_SECRET: env.COMMUNITY_SALES_PUSH_SECRET }, raw)) {
    return reply({ error: 'invalid_producer_signature' }, 401);
  }
  const input = JSON.parse(raw);
  if (!validProducer(input)) return reply({ error: 'invalid_sales_generation' }, 400);
  const db = env.COMMUNITY_DB;
  const checkpoint = await activePushCheckpoint(db, input.generation);
  if (!checkpoint) return conflict();
  if (Object.keys(input).length === 2) return responseCheckpoint(input.generation, checkpoint.after);
  return receivePage(db, request, input, checkpoint);
}

function validPushedPage(page, after) {
  if (!page || !validCursor(page.checkpointCursor)) return false;
  if (!page.items.length) return page.checkpointCursor === after;
  return BigInt(page.checkpointCursor) > BigInt(after) &&
    new Set(page.items.map(sale => sale.id)).size === page.items.length;
}

async function receivePage(db, request, input, {state, after}) {
  if (input.after !== after) return conflict();
  const page = parseSalesV2Page(input, state.generation, after ?? '0');
  if (!validPushedPage(page, after ?? '0')) return reply({ error: 'invalid_sales_page' }, 400);
  try {
    await commitPage(db, request, state, after, page);
  } catch (error) {
    if (/constraint/i.test(String(error))) return conflict();
    throw error;
  }
  return responseCheckpoint(state.generation, page.checkpointCursor);
}

async function commitPage(db, request, state, after, page) {
  const recordAwards = await hasMarketAwardStorage(db);
  const statements = buildFencedSalesPage(db, { source, generation: state.generation,
    revision: state.revision, priorCursor: after, page, recordAwards });
  const now = new Date();
  const previousDay = new Date(now);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  const nonce = 'market-push:' + request.headers.get('x-enthusia-nonce');
  const consume = db.prepare('INSERT INTO community_nonces(nonce,occurred_at) VALUES (?,?)').bind(nonce, now.toISOString());
  const prune = db.prepare('DELETE FROM community_nonces WHERE occurred_at<?').bind(previousDay.toISOString());
  await db.batch([consume, ...statements, prune]);
}
