import {wrappedEnabled} from '../lib/wrapped/access.js';

// The page does not exist for visitors until WRAPPED_ENABLED is "true".
export async function onRequest({env, next}) {
  if (wrappedEnabled(env)) return next();
  return new Response('Not found', {status: 404, headers: {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex'}});
}
