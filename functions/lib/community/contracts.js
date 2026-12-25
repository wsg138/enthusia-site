import {projectMarketCards} from './market-cards.js';
export const CONTENT_KINDS = new Set(['news','changelog','roadmap','timeline','halloffame','creators','museum','achievements','polls']);
import { projectGuildQuests } from '../../../public/assets/guild-quests-model.js';
import { projectPrestige } from '../live-prestige.js';
export const SNAPSHOT_KINDS = new Set(['guilds','guild-rosters','players','bounties','achievements','warzone','guildquests','prestige']);
export function text(value, max=200, required=false) {
  if (value === undefined || value === null) { if(required) throw new Error('missing_text'); return ''; }
  if(typeof value !== 'string' || value.length>max || (required&&!value.trim())) throw new Error('invalid_text');
  return value.trim();
}
export function identifier(value) {
  const id=text(value,80,true);
  if(!/^[A-Za-z0-9_.:-]+$/.test(id))throw new Error('invalid_identifier');
  return id;
}
export function publicUrl(value) {
  if(!value)return '';
  const input=text(value,500,true);
  if(input.startsWith('/assets/')&&!input.includes('..'))return input;
  if(/^\/api\/community\/news-media\/[a-f0-9]{32}$/.test(input))return input;
  const url=new URL(input);
  if(url.protocol!=='https:'||url.username||url.password)throw new Error('invalid_url');
  return url.href;
}
function number(value, max=1e12) {
  if(value===undefined||value===null)return null;
  if(!Number.isFinite(value)||value<0||value>max)throw new Error('invalid_number');
  return value;
}
function timestamp(value) {
  if(!value)return null;
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))throw new Error('invalid_date');
  return new Date(value).toISOString();
}
function recordPublication(input){
  const status=input.status??"draft",verification=input.verification??"unverified";
  if(!["draft","published","archived"].includes(status))throw new Error("invalid_status");
  if(!["verified","unverified"].includes(verification))throw new Error("invalid_verification");
  return {status,verification};
}
function recordPoll(input){
  const options=Array.isArray(input.options)?input.options.map(v=>text(v,160,true)):[];
  const closesAt=timestamp(input.closesAt);
  if(input.kind==="polls"&&(options.length<2||options.length>8||new Set(options).size!==options.length||!closesAt))throw new Error("invalid_poll");
  return {options,closesAt};
}
export function validateRecord(input) {
  if(!input||!CONTENT_KINDS.has(input.kind))throw new Error('invalid_kind');
  const {options,closesAt}=recordPoll(input),{status,verification}=recordPublication(input);
  return {kind:input.kind,slug:identifier(input.slug),title:text(input.title,160,true),body:text(input.body,20000),category:text(input.category,80),date:timestamp(input.date),image:publicUrl(input.image),target:publicUrl(input.target),tags:Array.isArray(input.tags)?input.tags.slice(0,12).map(v=>text(v,40,true)):[],status,verification,options,closesAt,pinned:input.pinned===true};
}
export function decodeRow(row) {
  return row?{...JSON.parse(row.payload),revision:row.revision,updatedAt:row.updated_at}:null;
}
export function publicRecord(row) {
  if(!row||row.status!=='published')return null;
  const safe={};
  for(const key of ['kind','slug','title','body','category','date','image','target','tags','verification','options','closesAt','revision','updatedAt','pinned','authorName','authorRank'])if(row[key]!==undefined)safe[key]=row[key];
  // Correct the legacy Roadmap copy until the published record is edited in the CMS.
  if (safe.kind === 'roadmap' && safe.slug === 'minecraft-26-2' && safe.title === 'Minecraft 26.2' &&
      safe.body === 'Minecraft 26.2 is live. The roadmap also listed an expanded Overworld border.') {
    safe.title = 'Minecraft 26.4';
    safe.body = 'The proxy, Hub and SMP now support Minecraft Java 26.4. The Java resource pack has also been updated. You can find the new biome and structures in newly generated terrain beyond 100,000 blocks on either the X or Z axis in the Overworld.';
  }
  return safe;
}
function links(input) {return Array.isArray(input)?input.slice(0,8).map(v=>({label:text(v.label,80,true),url:publicUrl(v.url)})):[];}
function memberNames(input){return Array.isArray(input)?input.slice(0,200).map(v=>text(v,40,true)):[];}
function achievementNames(input){return Array.isArray(input)?input.slice(0,200).map(v=>text(v,80,true)):[];}
function achievementIdentifier(value){
  const id=text(value,160,true);
  if(/^[A-Za-z0-9_.:-]+$/.test(id))return id;
  if(!/^[a-z0-9_.-]+:[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/.test(id)||id.split(/[:/]/).some(part=>part==='.'||part==='..'))throw new Error('invalid_identifier');
  return id;
}
function banner(input){
  if(!input)return null;
  const dyes=new Set(['WHITE','ORANGE','MAGENTA','LIGHT_BLUE','YELLOW','LIME','PINK','GRAY','LIGHT_GRAY','CYAN','PURPLE','BLUE','BROWN','GREEN','RED','BLACK']);
  if(!dyes.has(input.baseColor)||!Array.isArray(input.patterns)||input.patterns.length>20)throw new Error('invalid_banner');
  return {baseColor:input.baseColor,patterns:input.patterns.map(p=>{if(!dyes.has(p.color)||typeof p.type!=='string'||!/^[A-Z_]{1,40}$/.test(p.type))throw new Error('invalid_banner');return {type:p.type,color:p.color};})};
}
function playerGuilds(value) {
  if(!Array.isArray(value)||value.length>20)throw new Error('invalid_player_guilds');
  const seen=new Set();
  return value.map(row=>{
    const id=identifier(row.id);if(seen.has(id))throw new Error('duplicate_player_guild');seen.add(id);
    return {id,name:text(row.name,80,true),level:number(row.level),banner:banner(row.banner)};
  });
}
function leaderboardPosition(value){
  const position=number(value,1e9);
  if(position!==null&&(!Number.isInteger(position)||position<1))throw new Error('invalid_leaderboard_position');
  return position;
}
function weeklyDuelWins(value){
  if(value===undefined)return undefined;
  const weekStartsAt=timestamp(value.weekStartsAt),capturedAt=timestamp(value.capturedAt),wins=number(value.wins,1e9);
  const start=new Date(weekStartsAt);
  if(!weekStartsAt||!capturedAt||start.getUTCDay()!==1||start.getUTCHours()!==0||start.getUTCMinutes()!==0||start.getUTCSeconds()!==0||start.getUTCMilliseconds()!==0
    ||Date.parse(capturedAt)<Date.parse(weekStartsAt)||Date.parse(capturedAt)>Date.now()+60000||wins===null||!Number.isInteger(wins))throw new Error('invalid_player_duels');
  return {weekStartsAt,capturedAt,wins};
}
function guildProjection(base,row){return {...base,level:number(row.level),members:number(row.members,20000),elo:number(row.elo),prestige:number(row.prestige,1e6),foundedAt:timestamp(row.foundedAt),bankBalance:number(row.bankBalance),totalExperience:number(row.totalExperience),activityScore:number(row.activityScore),tag:text(row.tag,80),recruiting:typeof row.recruiting==='boolean'?row.recruiting:null,peaceful:typeof row.peaceful==='boolean'?row.peaceful:null,membersList:memberNames(row.membersList),banner:banner(row.banner),links:links(row.links)};}
function guildRosterProjection(base,row){
  const {members,rankGroups}=row;
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(base.id) ||
    !Number.isInteger(members)||members<0||members>200||!Array.isArray(rankGroups)||rankGroups.length>50)
    throw new Error('invalid_guild_roster');
  const groups=rankGroups.map(group=>{
    if(!group||!Number.isInteger(group.priority)||group.priority<0||group.priority>1000||
      !Array.isArray(group.members)||group.members.length>members)throw new Error('invalid_guild_rank');
    return {name:text(group.name,48,true),priority:group.priority,members:memberNames(group.members)};
  });
  const names=groups.flatMap(group=>group.members.map(name=>name.toLowerCase()));
  if(names.length>members||new Set(names).size!==names.length)throw new Error('invalid_guild_members');
  return {id:base.id,name:base.name,members,rankGroups:groups.sort((left,right)=>left.priority-right.priority)};
}
function bountyProjection(base,row){return {...base,gold:number(row.gold),state:['open','claimed','expired'].includes(row.state)?row.state:'open',hunter:text(row.hunter,80),expiresAt:timestamp(row.expiresAt)};}
function achievementProjection(base,row){return {...base,category:text(row.category,80),reward:text(row.reward,200),completed:number(row.completed,1e8)};}
function warzoneProjection(base,row){if(!['kit','leader','activity'].includes(row.type))throw new Error('invalid_warzone_type');const wins=number(row.wins,1e9);if(wins!==null&&!Number.isInteger(wins))throw new Error('invalid_wins');return {...base,type:row.type,kills:number(row.kills,1e9),wins,endsAt:timestamp(row.endsAt),target:publicUrl(row.target),rules:Array.isArray(row.rules)?row.rules.slice(0,12).map(v=>text(v,200,true)):[],manualOverride:row.manualOverride===true};}
function playerOptionalProjection(row){return {
      ...(row.balanceRank!==undefined?{balanceRank:leaderboardPosition(row.balanceRank)}:{}),...(row.playtimeRank!==undefined?{playtimeRank:leaderboardPosition(row.playtimeRank)}:{}),
      ...(row.achievementsKnown===true?{achievementsKnown:true}:{}),...(row.weeklyDuelWins!==undefined?{weeklyDuelWins:weeklyDuelWins(row.weeklyDuelWins)}:{}),
      ...(row.guildsKnown===true?{guildsKnown:true,guildMemberships:playerGuilds(row.guildMemberships),...(row.guildsPartial===true?{guildsPartial:true}:{})}:{})};}
function playerProjection(base,row){return {...base,guild:text(row.guild,80),rank:text(row.rank,80),playtime:number(row.playtime),balance:number(row.balance),reputation:number(row.reputation),achievements:achievementNames(row.achievements),links:links(row.links),...playerOptionalProjection(row)};}
const recordProjections=new Map([["guilds",guildProjection],["guild-rosters",guildRosterProjection],["players",playerProjection],["warzone",warzoneProjection],["bounties",bountyProjection],["achievements",achievementProjection]]);
function snapshotRecord(kind,row,ids){
  const id=kind==="achievements"?achievementIdentifier(row.id):identifier(row.id);
  if(ids.has(id))throw new Error("duplicate_id");ids.add(id);
  const base={id,name:text(row.name,80,true),description:text(row.description,2000)};
  return recordProjections.get(kind)(base,row);
}
function warzoneMetadata(input,generatedAt){
  if(input.weekStartsAt===undefined)return {};
  const weekStartsAt=timestamp(input.weekStartsAt),duelUpdatedAt=timestamp(input.duelUpdatedAt);
  const generated=Date.parse(generatedAt);
  if(!validDuelWeek(weekStartsAt,generated))throw new Error('invalid_duel_week');
  if(typeof input.duelResultsComplete!=='boolean'||!duelUpdatedAt||Date.parse(duelUpdatedAt)<Date.parse(weekStartsAt)||Date.parse(duelUpdatedAt)>generated)throw new Error('invalid_duel_results');
  return {weekStartsAt,duelUpdatedAt,duelResultsComplete:input.duelResultsComplete};
}
function validDuelWeek(start,generated){
  const week=Date.parse(start);
  return Boolean(start)&&Number.isFinite(generated)&&new Date(week).getUTCDay()===1&&week%86400000===0&&generated>=week&&generated<week+7*86400000;
}
function projectVoteStandings(rows) {
  if (!Array.isArray(rows) || rows.length>10) throw new Error('invalid_vote_standings');
  const items=rows.map(row=>{
    if (typeof row?.name!=='string' || !/^[\p{L}\p{N}_. *-]{1,40}$/u.test(row.name) || !row.name.trim() ||
      !Number.isSafeInteger(row.votes) || row.votes<1) throw new Error('invalid_vote_standing');
    return {name:row.name,votes:row.votes};
  });
  if (items.some((row,index)=>index && row.votes>items[index-1].votes)) throw new Error('invalid_vote_order');
  return items;
}
function projectVoteHistory(history,currentMonth) {
  if (!Array.isArray(history) || history.length>120) throw new Error('invalid_vote_history');
  let latest=currentMonth;
  return history.map(record=>{
    const month=record?.month;
    if (typeof month!=='string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month>=latest) {
      throw new Error('invalid_vote_history_month');
    }
    latest=month;
    return {month,items:projectVoteStandings(record.items)};
  });
}
function projectMonthlyVotes(input) {
  const generatedAt=timestamp(input.generatedAt);
  if (!generatedAt || Date.parse(generatedAt)>Date.now()+60000 || input.month!==generatedAt.slice(0,7)) {
    throw new Error('invalid_vote_capture_date');
  }
  return {schemaVersion:1,generatedAt,month:input.month,items:projectVoteStandings(input.items),
    history:projectVoteHistory(input.history??[],input.month)};
}
function kothRecord(row, ids, generatedAt) {
  const id=identifier(row.id), at=timestamp(row.at);
  if (!at || at>generatedAt || ids.has(id)) throw new Error('invalid_match');
  ids.add(id);
  const status=row.status;
  if (!['won','cancelled','no-winner','unranked'].includes(status)) throw new Error('invalid_outcome');
  const result={id,at,status};
  if(status==='won' && row.winner) result.winner=text(row.winner,80,true);
  return result;
}
function kothSnapshot(input) {
  const generatedAt=timestamp(input.generatedAt);
  if (!generatedAt || Date.parse(generatedAt)>Date.now()+60000) throw new Error('invalid_date');
  if (!Array.isArray(input.items) || input.items.length>100) throw new Error('invalid_snapshot');
  const ids=new Set();
  const items=input.items.map(row=>kothRecord(row,ids,generatedAt));
  return {schemaVersion:1,generatedAt,items};
}
export function projectSnapshot(kind,input) {
  if(kind==='market-cards')return projectMarketCards(input);
  if(kind==='koth')return kothSnapshot(input);
  if(kind==='monthly-votes')return projectMonthlyVotes(input);
  if (kind==='prestige') {
    const snapshot={...input};
    delete snapshot.kind;
    return projectPrestige(snapshot);
  }
  if(kind==='guildquests')return projectGuildQuests(input);
  if(!SNAPSHOT_KINDS.has(kind)||!Array.isArray(input?.items)||input.items.length>1000)throw new Error('invalid_snapshot');
  const ids=new Set();
  const items=input.items.map(row=>snapshotRecord(kind,row,ids));
  const generatedAt=timestamp(input.generatedAt);
  if(kind==='guild-rosters'&&(!generatedAt||!items.length))throw new Error('invalid_guild_roster_capture');
  if(generatedAt&&Date.parse(generatedAt)>Date.now()+60000)throw new Error('invalid_date');
  const sourceUpdatedAt=kind==='players'?timestamp(input.sourceUpdatedAt):null;
  if(sourceUpdatedAt&&generatedAt&&Date.parse(sourceUpdatedAt)>Date.parse(generatedAt))throw new Error('invalid_source_date');
  return {schemaVersion:1,items,...(generatedAt?{generatedAt}:{}),...(sourceUpdatedAt?{sourceUpdatedAt}:{}),...(kind==='warzone'?warzoneMetadata(input,generatedAt):{}),...(input.limited===true?{limited:true}:{}),
    ...(['public_leaderboards','configured_upstream','server_export'].includes(input.source)?{source:input.source}:{})};
}
export function pollOpen(record,now=Date.now()) {return record?.status==='published'&&Number.isFinite(Date.parse(record.closesAt))&&Date.parse(record.closesAt)>now;}
export function validateSale(input,now=Date.now()) {
  const occurredAt=timestamp(input.occurredAt);
  const quantity=number(input.quantity,1e9),gold=number(input.gold,1e12);
  if(!occurredAt||Date.parse(occurredAt)>now+60000||!quantity||!gold)throw new Error('invalid_sale');
  // Legacy ledgers lack historical stall/guild attribution. Empty attribution is
  // excluded from rankings, while the completed transaction still informs prices.
  return {id:identifier(input.id),stall:text(input.stall,80),guild:text(input.guild,80),item:identifier(input.item),quantity,gold,occurredAt};
}
export async function verifyProducer(request,env,body,now=Date.now()) {
  const time=request.headers.get('x-enthusia-timestamp'),nonce=request.headers.get('x-enthusia-nonce'),signature=request.headers.get('x-enthusia-signature');
  if(!/^\d{13}$/.test(time??'')||Math.abs(now-Number(time))>300000||!/^[A-Za-z0-9_-]{16,80}$/.test(nonce??'')||!/^[a-f0-9]{64}$/.test(signature??''))return false;
  const encoder=new TextEncoder();
  const bytes=Uint8Array.from(signature.match(/../g),v=>parseInt(v,16));
  const message=encoder.encode(`${time}\n${nonce}\n${new URL(request.url).pathname}\n${body}`);
  let kind;
  try { kind=JSON.parse(body)?.kind; } catch { /* The caller reports malformed JSON after authentication. */ }
  if(kind==='monthly-votes'||kind==='koth'||kind==='market-cards')return false;
  if(kind==='guild-rosters')return validHmac(env.GUILD_ROSTER_INGEST_SECRET,bytes,message);
  if(await validHmac(env.COMMUNITY_INGEST_SECRET,bytes,message))return true;
  return kind==='warzone'&&await validHmac(env.WARZONE_INGEST_SECRET,bytes,message);
}

async function validHmac(secret,signature,message) {
  if(typeof secret!=='string'||secret.length<32)return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,signature,message);
}
