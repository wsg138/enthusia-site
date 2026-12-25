import {json} from '../responses.js';
import {decodeRow,publicRecord} from './contracts.js';
import {publicRoadmap} from './roadmap.js';

export async function recordList(db,kind,staff){
  const rows=await db.prepare(`SELECT payload,revision,updated_at FROM community_records WHERE kind=? ${staff?'':"AND status='published'"} ORDER BY updated_at DESC LIMIT 200`).bind(kind).all();
  const items=rows.results.map(decodeRow).map(v=>staff?v:publicRecord(v)).filter(Boolean);
  if(kind==='roadmap'&&!staff)return json({items:await publicRoadmap(items,db)});
  if(kind==='news')items.sort((a,b)=>Number(Boolean(b.pinned))-Number(Boolean(a.pinned)));
  return json({items});
}
