import { snapshot } from '../../lib/koth.js';

export async function onRequestGet({env}) {
  const headers = {'Cache-Control':'public, max-age=10', 'X-Content-Type-Options':'nosniff'};
  try {
    return Response.json(await snapshot(env),{headers});
  } catch {
    return Response.json({stale:true,matches:[]},{status:503,headers});
  }
}
