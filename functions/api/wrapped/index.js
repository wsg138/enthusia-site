import {tokenHash, validToken, wrappedEnabled} from '../../lib/wrapped/access.js';
import {SAMPLES} from '../../lib/wrapped/samples.js';

const reply = (body, status) => new Response(body, {status, headers: {
  'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', vary: 'Authorization'}});
const missing = () => reply('{"error":"not_found"}', 404);

// The token arrives in a header, so it stays out of URLs and access logs. The database holds only its hash.
export async function onRequestGet({request, env}) {
  if (!wrappedEnabled(env)) return missing();
  const token = request.headers.get('authorization')?.match(/^Bearer (\S{1,80})$/)?.[1] ?? '';
  if (env.WRAPPED_SAMPLES === 'true' && Object.hasOwn(SAMPLES, token)) return reply(JSON.stringify(SAMPLES[token]), 200);
  if (!validToken(token)) return missing();
  if (!env.WRAPPED_DB) return reply('{"error":"unavailable"}', 503);
  let row;
  try {
    row = await env.WRAPPED_DB.prepare('SELECT record FROM wrapped_players WHERE token_hash = ?1').bind(await tokenHash(token)).first();
  } catch { return reply('{"error":"unavailable"}', 503); }
  return row ? reply(row.record, 200) : missing();
}
