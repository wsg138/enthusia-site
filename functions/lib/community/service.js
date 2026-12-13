import {storeKoth} from '../koth-storage.js';
import { authenticateRequest } from '../auth.js';
import { getCompetitionIdentitySession } from '../competitions/identity.js';
import { requireSameOrigin } from '../security.js';
import { json } from '../responses.js';
import { vanillaAchievementCatalogue } from '../vanilla-achievement-catalogue.js';
import customAchievementCapture from '../custom-achievement-capture.js';
import { addPublishedGuildRosters, publicGuildDetails } from '../public-guild-details.js';
import { verifyGuildMirror, verifyVoteMirror, verifyCommunityMirror } from './guild-mirror-identity.js';
import { readGuildDirectory } from '../../api/leaderboards/[[path]].js';
import { readLiveGuildDirectory, readPublicLeaderboardPlayers, resolvePublicGuildMembers } from '../live-guild-directory.js';
import { publicMarketBanners, restoreBackupGuildBanners } from '../guild-banner-source.js';
import { readPrestige } from '../live-prestige.js';
import { projectGuildDirectory } from '../guild-directory-source.js';
import { readPublicPlayerDirectory, enrichStoredPlayerGuilds, mergePublicPlayerRoster } from '../player-directory-source.js';
import { readCommunityUpstream } from './upstream.js';
import { receiveMarketSales } from './sales-push.js';
import { salesStatements,snapshotStatement } from './persistence.js';
import { writeLegacySalesBatch, hasMarketAwardStorage } from './sales-generation-fence.js';
import { topFiveByWeek,consecutiveTopWeeks,easternSaleDaySql } from './market-history.js';
import { readLifetimeSales } from './market-lifetime-sales.js';
import { readMarketLeaderboard } from './market-leaderboard.js';
import { marketWeekKey, marketWeekRange } from '../../../public/assets/market/eastern-week.js';
import { CONTENT_KINDS, SNAPSHOT_KINDS, identifier, text, validateRecord, decodeRow, publicRecord, projectSnapshot, verifyProducer } from './contracts.js';
import { uploadNewsMedia, readNewsMedia } from './news-media.js';

import { queueAnnouncement, deliveryStatus, deliverAnnouncement } from './discord-delivery.js';

const unavailable=()=>json({error:'community_service_unavailable'},503);
async function identity(request,env){
  if(!env.COMPETITIONS_DB)return null;
  const s=await getCompetitionIdentitySession(request,env.COMPETITIONS_DB,undefined,env);
  if(!s?.discordGuildMember||!s.linkedMinecraftAccounts?.length)return null;
  return {id:s.discord.id};
}
function discordAvatar(discord) {
  if (!/^\d{16,22}$/.test(discord?.id) || !/^(?:a_)?[a-f0-9]{32}$/.test(discord?.avatarHash)) return undefined;
  return 'https://cdn.discordapp.com/avatars/' + discord.id + '/' + discord.avatarHash + '.png?size=64';
}
async function editor(request,env,allowDiscordPublisher=false){
  const publishingDiscordId = allowDiscordPublisher ? env.COMMUNITY_PUBLISHER_DISCORD_ID : null;
  const s=await authenticateRequest(request,env,undefined,{publishingDiscordId});
  const roles=new Set(String(env.COMMUNITY_EDITOR_ROLES??'founder,admin').split(',').map(v=>v.trim()));
  if(!s.roles.some(role=>roles.has(role)))return null;
  return {id:s.player?.uuid??s.subject,avatarUrl:discordAvatar(s.discord),name:s.player?.name??s.discord?.globalName??s.discord?.username??'Staff',
    rank:s.roles.includes('founder')?'Founder':s.roles.includes('admin')?'Admin':'Staff'};
}
async function body(request){
  if(Number(request.headers.get('content-length')??0)>150000)throw new Error('body_too_large');
  const reader=request.body?.getReader();if(!reader)throw new Error('missing_body');
  const chunks=[];let size=0;
  let finished=false;
  while(!finished){const {done,value}=await reader.read();finished=done;if(done)break;size+=value.byteLength;if(size>150000){await reader.cancel();throw new Error('body_too_large');}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  return new TextDecoder().decode(bytes);
}
async function recordList(db,kind,staff){
  const rows=await db.prepare(`SELECT payload,revision,updated_at FROM community_records WHERE kind=? ${staff?'':"AND status='published'"} ORDER BY updated_at DESC LIMIT 200`).bind(kind).all();
  const items=rows.results.map(decodeRow).map(v=>staff?v:publicRecord(v)).filter(Boolean);
  if(kind==='news')items.sort((a,b)=>Number(Boolean(b.pinned))-Number(Boolean(a.pinned)));
  return json({items});
}
function staffRecord(input,actor){
  return {...validateRecord(input),authorName:actor.name??'Staff',authorRank:actor.rank??'Staff'};
}
async function pollOptionsLocked(db,record){
  const existing=decodeRow(await db.prepare('SELECT payload,revision,updated_at FROM community_records WHERE kind=? AND slug=?').bind(record.kind,record.slug).first());
  if(!existing||record.kind!=='polls'||JSON.stringify(existing.options)===JSON.stringify(record.options))return false;
  return Boolean(await db.prepare('SELECT 1 AS voted FROM community_votes WHERE poll=? LIMIT 1').bind(record.slug).first());
}
function recordStatements(db,record,actor,revision,now){
  // The revision predicate is evaluated within the transaction, including concurrent creators.
  const write=db.prepare(`INSERT INTO community_records(kind,slug,status,payload,revision,editor,updated_at)
    SELECT ?,?,?,?,?,?,? WHERE ?=0
    ON CONFLICT(kind,slug) DO UPDATE SET status=excluded.status,payload=excluded.payload,revision=community_records.revision+1,editor=excluded.editor,updated_at=excluded.updated_at WHERE community_records.revision=?`)
    .bind(record.kind,record.slug,record.status,JSON.stringify(record),1,actor.id,now,revision,revision);
  // For updates INSERT SELECT must emit a row; the separate UPDATE handles nonzero revision.
  const update=db.prepare(`UPDATE community_records SET status=?,payload=?,revision=revision+1,editor=?,updated_at=? WHERE kind=? AND slug=? AND revision=?
    AND (?<>'polls' OR json_extract(payload,'$.options')=? OR NOT EXISTS(SELECT 1 FROM community_votes WHERE poll=?))`)
    .bind(record.status,JSON.stringify(record),actor.id,now,record.kind,record.slug,revision,record.kind,JSON.stringify(record.options),record.slug);
  const audit=db.prepare(`INSERT INTO community_audit(actor,action,kind,slug,revision,occurred_at) SELECT ?,?,?,?,?,? WHERE changes()>0`)
    .bind(actor.id,record.status,record.kind,record.slug,revision+1,now);
  return [revision===0?write:update,audit];
}
function prepareAnnouncement(input,record) {
  if(record.kind!=='news') return false;
  const announce=record.status==='published' && input.announce===true;
  if(input.pingEveryone===true && record.category==='Announcement') record.pingEveryone=true;
  if(input.pingChangelogRole===true && record.category==='Changelog') record.pingChangelogRole=true;
  if(input.discordSummary!=null || announce) record.discordSummary=text(input.discordSummary,1000,announce && record.category!=='Changelog');
  return announce;
}

async function submitAnnouncement(env,slug) {
  try { return await deliverAnnouncement(env,slug); }
  catch { return 'status_unavailable'; }
}

async function saveRecord(context,input,actor){
  const db=context.env.COMMUNITY_DB;
  const record=staffRecord(input,actor),revision=input.revision??0;
  if(!Number.isInteger(revision)||revision<0)throw new Error('invalid_revision');
  if(await pollOptionsLocked(db,record))return json({error:'poll_options_locked'},409);
  const announce=prepareAnnouncement(input,record);
  if(announce && new URL(context.request.url).origin!=='https://enthusia.info') return json({error:'production_only'},403);
  return writeRecord(context.env,record,actor,revision,announce);
}
async function writeRecord(env,record,actor,revision,announce){
  const db=env.COMMUNITY_DB, now=new Date().toISOString();
  const statements=recordStatements(db,record,actor,revision,now);
  if(announce) statements.push(queueAnnouncement(db,record,actor,now));
  const result=await db.batch(statements);
  if(!result[0].meta.changes)return json({error:'revision_conflict'},409);
  const discordDelivery=announce ? await submitAnnouncement(env,record.slug) : undefined;
  return json({...record,revision:revision+1,updatedAt:now,discordDelivery});
}
async function poll(db,slug,request,actor){
  const row=decodeRow(await db.prepare("SELECT payload,revision,updated_at FROM community_records WHERE kind='polls' AND slug=? AND status='published'").bind(slug).first());
  if(!row)return json({error:'not_found'},404);
  const now=new Date().toISOString();
  if(request.method==='POST'){
    const response=await castVote(db,slug,request,actor,row,now);
    if(response)return response;
  }
  const vote=actor?await db.prepare('SELECT choice FROM community_votes WHERE poll=? AND voter=?').bind(slug,actor.id).first():null;
  const totals=Date.parse(row.closesAt)<=Date.now()?(await db.prepare('SELECT choice,COUNT(*) AS votes FROM community_votes WHERE poll=? GROUP BY choice').bind(slug).all()).results:null;
  return json({poll:publicRecord(row),choice:vote?.choice??null,totals});
}
async function castVote(db,slug,request,actor,row,now){
  const input=JSON.parse(await body(request));const choice=input.choice;
  if(!Number.isInteger(choice)||choice<0||choice>=row.options.length)return json({error:'invalid_choice'},400);
  const result=await db.prepare(`INSERT INTO community_votes(poll,voter,choice,updated_at)
      SELECT slug,?,?,? FROM community_records WHERE kind='polls' AND slug=? AND status='published' AND json_extract(payload,'$.closesAt')>?
      AND ?<json_array_length(json_extract(payload,'$.options')) AND revision=?
      ON CONFLICT(poll,voter) DO UPDATE SET choice=excluded.choice,updated_at=excluded.updated_at`)
      .bind(actor.id,choice,now,slug,now,choice,row.revision).run();
  return result.meta.changes?null:json({error:'poll_closed_or_changed'},409);
}
async function ingest(db,request,env){
  const raw=await body(request);
  const input=JSON.parse(raw);
  if(input.kind==='koth'){
    const receipt=await verifyCommunityMirror('koth',request);
    if(!receipt)return json({error:'invalid_producer_signature'},401);
    const saved=await storeKoth(env.EVENTS_DATA,input,receipt);
    return saved ? json({ok:true,received:input.items.length}) : json({error:'stale_snapshot'},409);
  }
  if(!db)return unavailable();
  return ingestCommunity(db,request,env,raw,input);
}
async function ingestCommunity(db,request,env,raw,input){
  let mirrorError;
  const mirrorVerifiers = {
    'monthly-votes': verifyVoteMirror,
    'guild-rosters': verifyGuildMirror,
    guildquests: verifyCommunityMirror.bind(null, 'guildquests'),
    bounties: verifyCommunityMirror.bind(null, 'bounties'),
  };
  const verifier = Object.hasOwn(mirrorVerifiers, input.kind) ? mirrorVerifiers[input.kind] : null;
  const mirrorNonce=request.headers.has('authorization')
    ? await verifier?.(request,undefined,undefined,error=>{mirrorError=error;}) : null;
  if(!mirrorNonce&&!await verifyProducer(request,env,raw))
    return json({error:'invalid_producer_signature',...(mirrorError?{identityError:mirrorError}:{})},401);
  const now=new Date().toISOString(),nonce=mirrorNonce??request.headers.get('x-enthusia-nonce');
  // Do not let the legacy signed writer bypass the v2 generation hold.
  if(input.kind==='sales'&&env.COMMUNITY_SALES_PROTOCOL==='2')return json({error:'sales_generation_unavailable'},503,{'cache-control':'no-store'});
  const first=db.prepare('INSERT INTO community_nonces(nonce,occurred_at) VALUES (?,?)').bind(nonce,now);
  const cleanup=db.prepare('DELETE FROM community_nonces WHERE occurred_at<?').bind(new Date(Date.now()-86400000).toISOString());
  let statements;
  if(input.kind==='sales'){
    statements=salesStatements(db,input);
  }else{
    const snapshot=projectSnapshot(input.kind,input);
    statements=[snapshotStatement(db,input.kind,snapshot,now)];
  }
  try{const batch=[first,...statements,cleanup];const result=input.kind==='sales'
    ?await writeLegacySalesBatch(db,batch):await db.batch(batch);if(input.kind!=='sales'&&!result[1].meta.changes)return json({error:input.kind==='guildquests'?'stale_quest_snapshot':'stale_snapshot'},409);}catch(error){if(String(error).includes('UNIQUE'))return json({error:'producer_replay'},409);throw error;}
  return json({ok:true,received:input.kind==='prestige'?input.guilds.length:input.items.length});
}
const easternWeekSql=`date(${easternSaleDaySql},'weekday 0','-6 days')`;
// A producer flag alone cannot establish historical coverage or continuity after a restore.
const salesCoverageComplete = false;

function hasReviewedAwards(db) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='market_weekly_stall_awards'").first();
}

async function reviewedMarketAwards(db) {
  if (!await hasReviewedAwards(db)) return {awards:[]};
  const {results}=await db.prepare(`SELECT week, category, stall_id AS name,
    owner_name AS ownerName, representative_uuid AS representativeUuid
    FROM market_weekly_stall_awards WHERE week<?
    ORDER BY week DESC, category DESC LIMIT 104`).bind(marketWeekKey()).all();
  return {awards:results};
}

async function stallOfTheWeek(db, category) {
  const week = marketWeekKey(new Date(), -1);
  const result = await hasReviewedAwards(db) ? await db.prepare(`SELECT stall_id AS name, owner_name AS ownerName,
    representative_uuid AS representativeUuid FROM market_weekly_stall_awards
    WHERE week=? AND category=?`).bind(week, category).first() : null;
  if (result != null) return json({week, coverageComplete:true, winner:result.name == null ? null : result},
    200, {'cache-control':'no-store'});
  if (!await hasMarketAwardStorage(db)) return json({week, coverageComplete:false, winner:null}, 200, {'cache-control':'no-store'});
  const [start, end] = marketWeekRange(week);
  const cutoff = new Date(Date.now()-15*60000).toISOString();
  const automatic = await db.prepare(`WITH qualified AS (
    SELECT s.id, s.stall, s.gold, s.occurred_at, a.owner_id, a.owner_name, a.representative_uuid
    FROM market_sales s JOIN market_sale_award_owners a ON a.sale_id=s.id
    WHERE a.category=? AND s.occurred_at>=? AND s.occurred_at<?
  ), ranked AS (
    SELECT stall, owner_id FROM qualified GROUP BY stall, owner_id
    ORDER BY SUM(gold) DESC, stall, owner_id LIMIT 1
  )
  SELECT q.stall AS name, q.owner_name AS ownerName, q.representative_uuid AS representativeUuid
  FROM market_award_coverage c JOIN market_generation_state g
    ON g.id=1 AND g.mode='active' AND g.generation=c.generation
  LEFT JOIN ranked r ON 1=1
  LEFT JOIN qualified q ON q.stall=r.stall AND q.owner_id=r.owner_id
  JOIN community_snapshots coverage ON coverage.kind='sales_coverage'
    AND json_extract(coverage.payload,'$.awardReady')=1
  WHERE c.id=1 AND c.capture_from<=? AND c.captured_through>=? AND c.observed_at>=?
    AND NOT EXISTS (
      SELECT 1 FROM market_sales s LEFT JOIN market_sale_award_owners a ON a.sale_id=s.id
      WHERE a.sale_id IS NULL AND s.occurred_at>=? AND s.occurred_at<?
    )
  ORDER BY q.occurred_at DESC, q.id DESC LIMIT 1`).bind(category,start,end,start,end,cutoff,start,end).first();
  return json({week, coverageComplete:automatic != null, winner:automatic?.name == null ? null : automatic},
    200, {'cache-control':'no-store'});
}

async function insights(db,url){
  const view = url.searchParams.get('view');
  if (view === 'stall-hall') return json(await reviewedMarketAwards(db));
  if (view === 'stall-week') return stallOfTheWeek(db, 'player');
  if (view === 'guild-stall-week') return stallOfTheWeek(db, 'guild');
  if (view === 'lifetime-sales') return json(await readLifetimeSales(db,url.searchParams));
  if (view === 'leaderboard') return json(await readMarketLeaderboard(db,url.searchParams));
  const [start,end]=marketWeekRange(url.searchParams.get('week'));
  const mode=url.searchParams.get('mode')==='guild'?'guild':'stall';
  const now=Date.now(), before=days=>new Date(now-days*86400000).toISOString();
  const priceStart=before(30), priceEnd=new Date(now).toISOString();
  const leaders=await db.prepare(`SELECT ${mode} AS name,SUM(gold) AS gold,SUM(quantity) AS quantity,COUNT(DISTINCT stall) AS stalls FROM market_sales WHERE occurred_at>=? AND occurred_at<? AND ${mode}<>'' GROUP BY ${mode} ORDER BY gold DESC,${mode} ASC LIMIT 50`).bind(start,end).all();
  const prices=await db.prepare(`SELECT item,SUM(gold)/SUM(quantity) AS price,SUM(quantity) AS quantity,COUNT(*) AS trades,MAX(occurred_at) AS lastSale,
    COUNT(DISTINCT substr(occurred_at,1,10)) AS recordedDays,
    (SUM(gold) FILTER (WHERE occurred_at>=?3)) / (SUM(quantity) FILTER (WHERE occurred_at>=?3)) AS latestDay,
    (SUM(gold) FILTER (WHERE occurred_at>=?4 AND occurred_at<?3)) /
      (SUM(quantity) FILTER (WHERE occurred_at>=?4 AND occurred_at<?3)) AS previousDay
    FROM market_sales WHERE occurred_at>=?1 AND occurred_at<=?2 GROUP BY item ORDER BY trades DESC LIMIT 500`).bind(priceStart,priceEnd,before(1),before(2)).all();
  const previous=await db.prepare(`SELECT item,SUM(gold)/SUM(quantity) AS price FROM market_sales WHERE occurred_at>=? AND occurred_at<? GROUP BY item`).bind(before(60),priceStart).all();
  const older=new Map(previous.results.map(v=>[v.item,v.price]));
  const history=await db.prepare(`SELECT substr(occurred_at,1,10) AS day,item,SUM(gold)/SUM(quantity) AS price,SUM(quantity) AS quantity FROM market_sales WHERE occurred_at>=? AND occurred_at<=? AND item=? GROUP BY day,item ORDER BY day`).bind(priceStart,priceEnd,url.searchParams.get('item')??'').all();
  const weeks=await db.prepare(`SELECT DISTINCT ${easternWeekSql} AS week FROM market_sales ORDER BY week DESC LIMIT 52`).all();
  const recent=await db.prepare('SELECT MAX(occurred_at) AS updatedAt,COUNT(*) AS sales FROM market_sales').first();
  const coverageComplete=salesCoverageComplete;
  const hall=await db.prepare(`SELECT ${easternWeekSql} AS week,${mode} AS name,SUM(gold) AS gold FROM market_sales WHERE ${mode}<>'' GROUP BY week,${mode} ORDER BY week DESC,gold DESC,${mode} ASC LIMIT 1000`).all();
  const topWeeks=topFiveByWeek(hall.results);
  const selected=start.slice(0,10),streaks=consecutiveTopWeeks(leaders.results,topWeeks,start);
  const stallTotals=await db.prepare('SELECT stall,SUM(gold) AS gold FROM market_sales WHERE occurred_at>=? AND occurred_at<? GROUP BY stall').bind(start,end).all();
  const priceChanges=prices.results.map(({latestDay,previousDay,...record})=>({...record,
    price24h:latestDay,
    change:older.has(record.item)?(record.price/older.get(record.item)-1)*100:null,
    change24h:latestDay!=null&&previousDay>0?(latestDay/previousDay-1)*100:null}));
  return json({week:start,mode,coverageComplete,leaders:leaders.results.map(v=>({...v,streak:streaks.get(v.name)??0})),hallOfFame:[...topWeeks.entries()].filter(([week])=>week<=selected).map(([week,rows])=>({week,winner:rows[0]})),stallTotals:stallTotals.results,prices:priceChanges,history:history.results,weeks:weeks.results.map(v=>v.week),updatedAt:recent.updatedAt,sales:recent.sales});
}
async function guildFallback(context, db) {
  let snapshot = null;
  try { snapshot = db ? await db.prepare("SELECT payload,updated_at FROM community_snapshots WHERE kind='guilds'").first() : null; }
  catch { /* Guild rankings can operate without the community database. */ }
  let snapshotTime = null;
  if (snapshot) {
    try { snapshotTime = Date.parse(JSON.parse(snapshot.payload).generatedAt ?? snapshot.updated_at); }
    catch { snapshotTime = NaN; }
    if (snapshotTime > Date.now() + 300000) snapshotTime = NaN;
  }
  try {
    const full = await readLiveGuildDirectory(context.env);
    if (full && (!snapshot || !Number.isFinite(snapshotTime) || Date.parse(full.generatedAt)>snapshotTime)) {
      let players=[];
      try {
        const playerSnapshot=db ? await db.prepare("SELECT payload,updated_at FROM community_snapshots WHERE kind='players'").first() : null;
        if (playerSnapshot) {
          const payload=JSON.parse(playerSnapshot.payload), sourceTime=Date.parse(payload.generatedAt??playerSnapshot.updated_at);
          if (Number.isFinite(sourceTime) && sourceTime<=Date.now()+300000 && Date.now()-sourceTime<=900000) players=projectSnapshot('players',payload).items;
        }
      } catch { /* Missing player names must not prevent the guild directory from loading. */ }
      const knownIds=new Set(players.map(player=>player.id.toLowerCase()));
      const needsMoreNames=full.entries.some(entry=>Array.isArray(entry.memberUuids) &&
        entry.memberUuids.some(id=>typeof id==='string' && !knownIds.has(id.toLowerCase())));
      if (needsMoreNames) players=players.concat(await readPublicLeaderboardPlayers());
      try {
        const decorated=await publicMarketBanners(resolvePublicGuildMembers(full,players));
        return json({...projectGuildDirectory(decorated),updatedAt:full.generatedAt,limited:false,
          stale:Date.now()-Date.parse(full.generatedAt)>900000});
      } catch { /* A malformed optional directory must not suppress the existing leaderboard. */ }
    }
    if (snapshot && Number.isFinite(snapshotTime) && snapshotTime <= Date.now() + 300000 && Date.now() - snapshotTime <= 900000) return null;
    const upstream=await readCommunityUpstream('guilds',context.env);
    const upstreamTime=Date.parse(upstream?.generatedAt??upstream?.updatedAt);
    if(upstream && (!snapshot || (Number.isFinite(upstreamTime) && (!Number.isFinite(snapshotTime) || upstreamTime>snapshotTime)))) return json(upstream);
    const response = await readGuildDirectory(context.env);
    if (!response.ok) return snapshot ? null : unavailable();
    const data = await response.json();
    if (!Array.isArray(data.entries)) return snapshot ? null : unavailable();
    const liveTime = Date.parse(data.generatedAt);
    // A limited leaderboard cannot replace a full snapshot unless it is demonstrably newer.
    if (snapshot && (!Number.isFinite(liveTime) || (Number.isFinite(snapshotTime) && liveTime <= snapshotTime))) return null;
    const decorated=restoreBackupGuildBanners(await publicMarketBanners(data));
    return json({...projectGuildDirectory(decorated),updatedAt:data.generatedAt??null,limited:true,
      stale:data.generatedAt ? Date.now()-Date.parse(data.generatedAt)>900000 : true});
  } catch { return snapshot ? null : unavailable(); }
}

const notFound = () => json({error:'not_found'},404);

async function adminRoute(context, parts, dependencies) {
  const {request,env} = context, db = env.COMMUNITY_DB;
  let actor;
  const delivery = parts.length===4 && parts[1]==='discord-delivery' && parts[2]==='news';
  const publishing = delivery || parts.length===2 && ['session','news','changelog','news-media'].includes(parts[1]);
  try { actor = await dependencies.editor(request,env,publishing); }
  catch { return json({error:'authentication_required'},401); }
  if (!actor) return json({error:'editor_role_required'},403);
  if(delivery) {
    const slug=identifier(parts[3]);
    if(request.method==='GET') return json({status:await deliveryStatus(db,slug)});
    if(new URL(request.url).origin!=='https://enthusia.info') return json({error:'production_only'},403);
    return json({status:await deliverAnnouncement(env,slug,true)});
  }
  if (parts[1]==='session' && request.method==='GET') {
    return json({editor:true,avatarUrl:actor.avatarUrl,name:actor.name??'Staff',rank:actor.rank??'Staff'});
  }
  if(parts.length===2 && parts[1]==='news-media' && request.method==='POST') return uploadNewsMedia(request,env,actor);
  if (parts.length!==2 || !CONTENT_KINDS.has(parts[1])) return notFound();
  if (request.method==='GET') return recordList(db,parts[1],true);
  const input = JSON.parse(await body(request));
  if (input.kind!==parts[1]) return json({error:'invalid_kind'},400);
  return saveRecord(context,input,actor);
}

async function linkedActor(context, dependencies) {
  try { return await dependencies.identity(context.request,context.env); }
  catch { return null; }
}

async function pollRoute(context, parts, dependencies) {
  if (parts.length===1 && context.request.method==='GET') return recordList(context.env.COMMUNITY_DB,'polls',false);
  if (parts.length!==2) return notFound();
  const slug = identifier(parts[1]);
  const actor = await linkedActor(context,dependencies);
  if (context.request.method==='POST' && !actor) return json({error:'linked_account_required'},401);
  return poll(context.env.COMMUNITY_DB,slug,context.request,actor);
}

async function saveAlert(db, request, actor) {
  const input = JSON.parse(await body(request)), item = identifier(input.item);
  if (input.remove===true) {
    await db.prepare('DELETE FROM market_alerts WHERE subscriber=? AND item=?').bind(actor.id,item).run();
    return json({ok:true});
  }
  if (!Number.isFinite(input.threshold) || input.threshold<=0 || input.threshold>1e12) {
    return json({error:'invalid_threshold'},400);
  }
  const saved = await db.prepare(`INSERT INTO market_alerts(subscriber,item,threshold,updated_at) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM market_alerts WHERE subscriber=?)<20 OR EXISTS(SELECT 1 FROM market_alerts WHERE subscriber=? AND item=?)
    ON CONFLICT(subscriber,item) DO UPDATE SET threshold=excluded.threshold,updated_at=excluded.updated_at`)
    .bind(actor.id,item,input.threshold,new Date().toISOString(),actor.id,actor.id,item).run();
  return saved.meta.changes ? json({ok:true}) : json({error:'alert_limit_reached'},409);
}

async function alertsRoute(context, parts, dependencies) {
  if (parts.length!==1) return notFound();
  const actor = await linkedActor(context,dependencies);
  if (!actor) return json({error:'linked_account_required'},401);
  const db = context.env.COMMUNITY_DB;
  if (context.request.method==='GET') {
    const rows = await db.prepare('SELECT item,threshold,last_sent_at AS lastSentAt FROM market_alerts WHERE subscriber=?').bind(actor.id).all();
    return json({items:rows.results});
  }
  return saveAlert(db,context.request,actor);
}

async function storedSnapshot(row,kind,env){
  let snapshot=projectSnapshot(kind,JSON.parse(row.payload));
  if(kind==='players') snapshot=await enrichStoredPlayerGuilds(mergePublicPlayerRoster({...snapshot,updatedAt:row.updated_at}),env);
  const sourceTime=Date.parse(snapshot.sourceUpdatedAt??snapshot.generatedAt??row.updated_at);
  return json({...snapshot,updatedAt:row.updated_at,
    stale:!Number.isFinite(sourceTime)||sourceTime>Date.now()+300000||Date.now()-sourceTime>900000});
}
async function playerDirectoryResponse(env) {
  const upstream=await readCommunityUpstream('players',env);
  const directory=upstream??await readPublicPlayerDirectory(env);
  return json(mergePublicPlayerRoster(directory));
}
async function achievementResponse(db, env) {
  let stored = null;
  try {
    const row = await db?.prepare("SELECT payload,updated_at FROM community_snapshots WHERE kind='achievements'").first();
    if (row) {
      const candidate = await (await storedSnapshot(row, 'achievements', env)).json();
      if (candidate.items.length) stored = candidate;
    }
  } catch { /* The catalogue is available independently of storage. */ }
  const upstream = await readCommunityUpstream('achievements', env);
  const snapshot = [stored, upstream].filter(data => data?.items.length && !data.stale)
    .sort((left, right) => Date.parse(right.generatedAt ?? right.updatedAt) - Date.parse(left.generatedAt ?? left.updatedAt))[0];
  if (!snapshot && db) {
    try {
      const curated = await (await recordList(db, 'achievements', false)).json();
      if (curated.items?.length) return json({ ...curated, curated: true });
    } catch { /* The catalogue is available independently of curated records. */ }
  }
  const custom = snapshot ?? customAchievementCapture;
  const vanilla = vanillaAchievementCatalogue();
  const categories = { lumaguilds_mastery: 'Guild Mastery', holidays: 'Holidays', ekoth: 'KOTH' };
  const definitions = custom.items.filter(item => !item.id.startsWith('minecraft:')).map(item => ({
    ...item, category: categories[item.category] ?? item.category,
  }));
  return json({ ...vanilla, source: 'combined_achievement_catalogue',
    customSource: snapshot ? (snapshot === upstream ? 'live' : 'signed_snapshot') : 'registered_capture',
    customUpdatedAt: custom.generatedAt ?? custom.updatedAt, items: [...definitions, ...vanilla.items] });
}
async function snapshotRoute(db, kind, env) {
  const row = await db.prepare('SELECT payload,updated_at FROM community_snapshots WHERE kind=?').bind(kind).first();
  if (row) return storedSnapshot(row,kind,env);
  if (kind==='players') return playerDirectoryResponse(env);
  const upstream=await readCommunityUpstream(kind,env);
  return upstream ? json(upstream) : unavailable();
}

async function prestigeResponse(env,db) {
  let stored=null;
  try {
    const row=await db?.prepare("SELECT payload FROM community_snapshots WHERE kind='prestige'").first();
    if (row) stored=JSON.parse(row.payload);
  } catch { /* The live source can serve the Hall independently. */ }
  const snapshot=await readPrestige(env,stored);
  if (!snapshot) return unavailable();
  snapshot.guilds=restoreBackupGuildBanners({entries:snapshot.guilds}).entries;
  await resolvePrestigeCredits(snapshot,db);
  return json(snapshot);
}

async function resolvePrestigeCredits(snapshot,db) {
  let players=[];
  try {
    const row=await db?.prepare("SELECT payload FROM community_snapshots WHERE kind='players'").first();
    if (row) players=projectSnapshot('players',JSON.parse(row.payload)).items;
  } catch { /* Public leaderboard names can still be resolved. */ }
  const names=new Map(players.map(p=>[p.id.toLowerCase(),p.name]));
  const history=snapshot.guilds.flatMap(g=>g.history);
  if (history.some(h=>h.credited.some(id=>!names.has(id)))) {
    for (const p of await readPublicLeaderboardPlayers()) {
      if (!names.has(p.id.toLowerCase())) names.set(p.id.toLowerCase(),p.name);
    }
  }
  for (const h of history) h.credited=h.credited.map(uuid=>({uuid,name:names.get(uuid)??null}));
}

async function monthlyVotes(db) {
  const row=await db.prepare("SELECT payload FROM community_snapshots WHERE kind='monthly-votes'").first();
  if (!row) return unavailable();
  const snapshot=projectSnapshot('monthly-votes',JSON.parse(row.payload));
  const now=new Date();
  const currentMonth=now.toISOString().slice(0,7);
  if (snapshot.month>currentMonth) return unavailable();
  if (snapshot.month<currentMonth) {
    const history=snapshot.items.length ? [{month:snapshot.month,items:snapshot.items},...snapshot.history] : snapshot.history;
    return json({...snapshot,month:currentMonth,items:[],history,stale:true});
  }
  return json({...snapshot,stale:now.getTime()-Date.parse(snapshot.generatedAt)>3600000});
}

async function publicRoute(context, parts) {
  if (context.request.method!=='GET' || parts.length!==1) return notFound();
  const db = context.env.COMMUNITY_DB, kind = parts[0];
  if(kind==='guild-rosters')return notFound();
  if(kind==='monthly-votes')return monthlyVotes(db);
  if (SNAPSHOT_KINDS.has(kind)) return snapshotRoute(db,kind,context.env);
  return CONTENT_KINDS.has(kind) ? recordList(db,kind,false) : notFound();
}

async function routeCommunity(context, parts, dependencies) {
  switch (parts[0]) {
    case 'news-media': return parts.length===2 && context.request.method==='GET'
      ? readNewsMedia(context.request,context.env,parts[1],(request,env)=>dependencies.editor(request,env,true)) : notFound();
    case 'sales-ingest':
      return parts.length===1 && context.request.method==='POST'
        ? receiveMarketSales(context.env,context.request,await body(context.request)) : notFound();
    case 'ingest':
      return parts.length===1 && context.request.method==='POST'
        ? ingest(context.env.COMMUNITY_DB,context.request,context.env) : notFound();
    case 'admin': return adminRoute(context,parts,dependencies);
    case 'polls': return pollRoute(context,parts,dependencies);
    case 'alerts': return alertsRoute(context,parts,dependencies);
    case 'insights':
      return context.request.method==='GET' ? insights(context.env.COMMUNITY_DB,new URL(context.request.url)) : notFound();
    default: return publicRoute(context,parts);
  }
}

function requestError(error) {
  if (error instanceof SyntaxError) return json({error:'invalid_json'},400);
  if (/^(invalid_|missing_|body_too_large|duplicate_)/.test(error.message)) return json({error:error.message},400);
  return unavailable();
}

function requestBoundary(request, parts) {
  if (!['GET','POST'].includes(request.method)) return json({error:'method_not_allowed'},405,{allow:'GET, POST'});
  if (request.method==='POST' && !(['ingest','sales-ingest'].includes(parts[0]) && parts.length===1) && !requireSameOrigin(request)) return json({error:'origin_required'},403);
  return null;
}

function contextParts(params){
  const path = Array.isArray(params.path) ? params.path.join('/') : String(params.path??'');
  return path.split('/').filter(Boolean);
}
function isGuildRead(request,parts){return parts[0]==='guilds'&&parts.length===1&&request.method==='GET';}
export async function handleCommunity(context,dependencies={editor,identity}) {
  const {request,env,params} = context, db = env.COMMUNITY_DB;
  const parts=contextParts(params);
  const rejected = requestBoundary(request,parts);
  if (rejected) return rejected;
  if (parts.length===1 && parts[0]==='prestige' && request.method==='GET') {
    return prestigeResponse(env,db);
  }
  if (isGuildRead(request,parts)) {
    const fallback = await guildFallback(context,db);
    let directory;
    try {
      directory=await publicGuildDetails(fallback ?? await snapshotRoute(db,'guilds',env));
    } catch (error) {
      if(fallback)return requestError(error);
      directory=await publicGuildDetails();
    }
    return addPublishedGuildRosters(directory,db);
  }
  if (!db && request.method==='GET' && parts.length===1 && parts[0]==='players') {
    return playerDirectoryResponse(env);
  }
  if (request.method==='GET' && parts.length===1 && parts[0]==='achievements') {
    return achievementResponse(db,env);
  }
  if (!db && parts[0]!=='ingest') return unavailable();
  try { return await routeCommunity(context,parts,dependencies); }
  catch (error) { return requestError(error); }
}
