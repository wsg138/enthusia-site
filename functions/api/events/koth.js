import { projectSnapshot } from '../../lib/community/contracts.js';
import { snapshot } from '../../lib/koth.js';

async function calendar(env) {
  const row=await env.COMMUNITY_DB?.prepare("SELECT payload FROM community_snapshots WHERE kind='koth'").first();
  if (!row) return snapshot(env);
  const {generatedAt,items}=projectSnapshot('koth',JSON.parse(row.payload));
  return {source:'server',matches:items,updatedAt:generatedAt,stale:Date.now()-Date.parse(generatedAt)>30*60000};
}

export async function onRequestGet({env}) {
  const headers = {'Cache-Control':'public, max-age=10', 'X-Content-Type-Options':'nosniff'};
  try {
    return Response.json(await calendar(env),{headers});
  } catch {
    return Response.json({stale:true,matches:[]},{status:503,headers});
  }
}
