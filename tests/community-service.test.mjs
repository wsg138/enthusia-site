import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleCommunity } from '../functions/lib/community/service.js';
import { publicGuildDetails } from '../functions/lib/public-guild-details.js';
import { dispatchAlerts } from '../cloudflare/market-alerts/worker.js';
import { guildQuestPreview } from '../scripts/guild-quests-preview-data.mjs';

function database(){
  const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../migrations/community/0001_community.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/community/0002_market_generation_fence.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/community/0006_market_modified_sales.sql',import.meta.url),'utf8'));
  const db={prepare(query){let values=[];return {bind(...v){values=v;return this;},async first(){return sql.prepare(query).get(...values)??null;},async all(){return {results:sql.prepare(query).all(...values)};},async run(){const r=sql.prepare(query).run(...values);return {meta:{changes:Number(r.changes)}};}};},async batch(statements){sql.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
  return {db,sql};
}
const dependencies={editor:async()=>({id:'editor'}),identity:async()=>({id:'discord-user'})};
function request(db,path,method='GET',payload,extra={}){
  return handleCommunity({request:new Request('https://site.example/api/community/'+path,{method,headers:{origin:'https://site.example',...extra.headers},...(payload===undefined?{}:{body:JSON.stringify(payload)})}),params:{path},env:{COMMUNITY_DB:db,...extra.env}},extra.dependencies??dependencies);
}
const news={kind:'news',slug:'hello',title:'Hello',body:'**Hi**',status:'draft'};
test('Market leaderboards group attributed sales by Eastern day, month, and lifetime',async()=>{
  const {db,sql}=database();
  const add=sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)');
  const get=(period,date='',mode='stall')=>handleCommunity({
    request:new Request('https://site.example/api/community/insights?view=leaderboard&period='+period+'&mode='+mode+(date?'&date='+date:'')),
    params:{path:'insights'},env:{COMMUNITY_DB:db},
  },dependencies);
  try {
    add.run('previous','stall2','Old Guild','oak_log',1,80,'2026-09-01T03:59:59.000Z');
    add.run('midnight','stall1','Guild','oak_log',1,50,'2026-09-01T04:00:00.000Z');
    add.run('next','stall1','Guild','oak_log',1,75,'2026-09-02T04:00:00.000Z');
    add.run('unknown','','','oak_log',1,1000,'2026-09-01T08:00:00.000Z');
    const day=await (await get('day','2026-09-01')).json();
    assert.deepEqual(day.leaders.map(row=>[row.name,row.gold]),[['stall1',50]]);
    assert.equal(day.attributedSales,1);
    assert.equal(day.recordedSales,2);
    const month=await (await get('month','2026-09','guild')).json();
    assert.deepEqual(month.leaders.map(row=>[row.name,row.gold]),[['Guild',125]]);
    const lifetime=await (await get('all')).json();
    assert.deepEqual(lifetime.leaders.map(row=>[row.name,row.gold]),[['stall1',125],['stall2',80]]);
    assert.equal(lifetime.firstAttributedAt,'2026-09-01T03:59:59.000Z');
    assert.equal(lifetime.coverageComplete,false);
    assert.equal((await get('day','2026-09-31')).status,400);
  } finally { sql.close(); }
});
test('Only a closed Market period with fenced, attributed coverage is verified',async()=>{
  const {db,sql}=database();
  const get=async(mode='stall')=>(await handleCommunity({
    request:new Request('https://site.example/api/community/insights?view=leaderboard&period=day&date=2026-11-01&mode='+mode),
    params:{path:'insights'},env:{COMMUNITY_DB:db},
  },dependencies)).json();
  try {
    sql.exec(readFileSync(new URL('../migrations/community/0004_market_automatic_awards.sql',import.meta.url),'utf8'));
    sql.exec(`INSERT INTO market_generation_state VALUES (1,'generation',0,'active');
      INSERT INTO market_award_coverage VALUES (1,'generation','2026-11-01T04:00:00.000Z','2026-11-02T05:00:00.000Z','2026-11-02T05:10:00.000Z');
      INSERT INTO community_snapshots VALUES ('sales_coverage','{"generation":"generation","awardReady":true}','2026-11-02T05:10:00.000Z');
      INSERT INTO market_sales VALUES ('sale','stall1','','oak_log',1,5,'2026-11-01T04:05:00.000Z');
      INSERT INTO market_sale_award_owners VALUES ('sale','player','player','Player','player');`);
    assert.equal((await get()).coverageComplete,true);
    assert.equal((await get('guild')).coverageComplete,true);
    sql.exec("UPDATE market_sale_award_owners SET category='guild'");
    assert.equal((await get('guild')).coverageComplete,false);
    sql.exec("UPDATE market_generation_state SET mode='reconcile'");
    assert.equal((await get()).coverageComplete,false);
  } finally { sql.close(); }
});
test('Achievements publishes registered custom definitions and recorded vanilla completions',async()=>{
  const {db,sql}=database();
  try {
    for(const binding of [db,null]){
      const response=await request(binding,'achievements');
      assert.equal(response.status,200);
      const catalogue=await response.json();
      assert.equal(catalogue.customSource,'registered_capture');
      assert.equal(catalogue.items.filter(row=>!row.id.startsWith('minecraft:')).length,76);
      assert.equal(catalogue.items.find(row=>row.id==='lumaguilds_mastery:guilds_root').category,'Guild Mastery');
      assert.ok(catalogue.items.filter(row=>row.category==='Holidays').every(row=>row.completed===null));
      assert.equal(catalogue.profileCount,2352);
      const stone=catalogue.items.find(row=>row.id==='minecraft:story/mine_stone');
      assert.equal(stone.name,'Stone Age');
      assert.ok(stone.completed>0&&stone.completed<=catalogue.profileCount);
      assert.ok(!catalogue.items.some(row=>row.id==='minecraft:nether/all_effects'));
    }
    sql.prepare('INSERT INTO community_snapshots (kind,payload,updated_at) VALUES (?,?,?)')
      .run('achievements',JSON.stringify({items:[{id:'enthusia:example',name:'Custom example'}]}),new Date().toISOString());
    const custom=await (await request(db,'achievements')).json();
    assert.equal(custom.items[0].id,'enthusia:example');
  } finally {sql.close();}
});
test('The recovered guild directory includes the Vibe roster and recruitment with no invented ELO',async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async()=>new Response(null,{status:503});
  try {
    const response=await request(null,'guilds');
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.items.length,170);
    const vibe=data.items.find(guild=>guild.name==='Vibe');
    assert.equal(vibe.members,24);
    assert.equal(vibe.membersList.length,24);
    assert.deepEqual(vibe.rankGroups.map(({name,priority,members})=>[name,priority,members.length]),
      [['V',0,1],['I',1,3],['B',2,9],['E',4,11]]);
    assert.deepEqual(vibe.membersList,vibe.rankGroups.flatMap(group=>group.members));
    assert.equal(vibe.bankBalance,6386);
    assert.equal(vibe.recruiting,false);
    assert.equal(vibe.elo,null);
    assert.equal(vibe.eloKnown,true);
    assert.ok(vibe.banner);
  } finally {globalThis.fetch=originalFetch;}
});
test('The Achievements page uses a fresh authenticated feed and keeps vanilla completion totals',async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{
    assert.equal(String(url),'https://feed.example.com/api/community/achievements');
    assert.equal(options.headers.authorization,'Bearer local-test-token');
    return Response.json({generatedAt:new Date().toISOString(),items:[{id:'enthusia:live',name:'Live definition'}]});
  };
  try {
    const response=await request(null,'achievements','GET',undefined,{env:{
      COMMUNITY_ACHIEVEMENTS_API_URL:'https://feed.example.com/api/community/achievements',
      COMMUNITY_ACHIEVEMENTS_API_TOKEN:'local-test-token',
    }});
    const data=await response.json();
    assert.equal(data.customSource,'live');
    assert.equal(data.items[0].id,'enthusia:live');
    assert.ok(data.items.find(row=>row.id==='minecraft:story/mine_stone').completed>0);
  } finally {globalThis.fetch=originalFetch;}
});
test('A newer guild member list keeps current names and uses only matching captured ranks',async()=>{
  const original=await (await publicGuildDetails()).json();
  const vibe=original.items.find(guild=>guild.name==='Vibe');
  const leader=vibe.rankGroups[0].members[0];
  const current=await (await publicGuildDetails(Response.json({
    items:[{id:vibe.id,name:vibe.name,members:2,membersList:['NewArrival',leader]}],
  }))).json();
  const [updated]=current.items;
  assert.deepEqual(updated.membersList,[leader,'NewArrival']);
  assert.deepEqual(updated.rankGroups[0],{name:'V',priority:0,members:[leader]});
  assert.deepEqual(updated.rankGroups.at(-1),{name:'Rank unavailable',priority:null,members:['NewArrival']});
});
test('A dedicated roster publisher updates memberships independently of leaderboard data',async()=>{
  const {db,sql}=database();
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async()=>new Response(null,{status:503});
  const id='23d9b7de-38cb-4ae1-9d3f-1bf124b0a34f';
  const payload={kind:'guild-rosters',generatedAt:new Date().toISOString(),items:[{
    id,name:'Vibe',members:1,rankGroups:[{name:'Promoted',priority:0,members:['NewLeader']}],
  }]};
  try {
    assert.equal((await signed(db,payload,'roster-general-secret')).status,401);
    assert.equal((await signed(db,payload,'roster-dedicated-secret','GUILD_ROSTER_INGEST_SECRET')).status,200);
    const data=await (await request(db,'guilds')).json();
    const vibe=data.items.find(row=>row.id===id);
    assert.deepEqual(vibe.membersList,['NewLeader']);
    assert.equal(vibe.rankGroups[0].name,'Promoted');
    assert.equal(vibe.members,1);
    assert.equal(vibe.rosterCapturedAt,payload.generatedAt);
    const older={...payload,generatedAt:new Date(Date.now()-60000).toISOString()};
    assert.equal((await signed(db,older,'roster-older-snapshot','GUILD_ROSTER_INGEST_SECRET')).status,409);
  } finally {sql.close();globalThis.fetch=originalFetch;}
});
test('lifetime Market sales expose recorded and recovered aggregates separately with stable pagination', async()=>{
  const {db,sql}=database();
  const get=(query='')=>handleCommunity({
    request:new Request('https://site.example/api/community/insights?view=lifetime-sales'+query),
    params:{path:'insights'},env:{COMMUNITY_DB:db},
  },dependencies);
  try {
    const add=sql.prepare("INSERT INTO market_sales VALUES (?, 'stall48', 'private-guild-marker', ?, ?, ?, ?)");
    for(let i=0;i<26;i++)add.run('internal-sale-'+i,'test_item_'+String(i).padStart(2,'0'),2,5,'2026-07-09T04:01:00.000Z');
    add.run('internal-sale-repeat','test_item_00',3,7,'2026-07-09T04:02:00.000Z');
    add.run('pre-launch-sale','excluded_item',1,1,'2026-07-09T03:59:00.000Z');
    const first=await (await get()).json();
    assert.equal(first.source,'recorded');
    assert.equal(first.coverageComplete,false);
    assert.equal(first.transactions,27);
    assert.equal(first.rows.length,25);
    assert.equal(first.hasMore,true);
    assert.deepEqual(first.rows[0],{day:'2026-07-09',item:'test_item_00',transactions:2,quantity:5,total:12});
    assert.doesNotMatch(JSON.stringify(first),/private-guild-marker|internal-sale-/);
    const second=await (await get('&page=2')).json();
    assert.equal(second.rows[0].item,'test_item_25');
    assert.equal(second.hasMore,false);
    const recovered=await (await get('&source=recovered')).json();
    assert.equal(recovered.source,'recovered');
    assert.equal(recovered.transactions,323);
    assert.equal(recovered.firstDay,'2026-11-02');
    assert.equal(recovered.lastDay,'2026-11-22');
    const standard=await (await request(db,'insights')).json();
    assert.equal(standard.sales,28);
    assert.equal((await get('&page=-1')).status,400);
  } finally {sql.close();}
});
test('configured Discord publisher can publish during a Minecraft lookup outage',async()=>{
  const {db,sql}=database();
  const publisherId='123456789012345678', founderRoleId='234567890123456789';
  const now=new Date().toISOString();
  const session={discordUserId:publisherId,avatarHash:'a'.repeat(32),username:'Publisher',globalName:null,
    expiresAt:now,authenticatedAt:now,discordRolesCheckedAt:now,
    guildRoleIdsJson:JSON.stringify({member:true,roleIds:[founderRoleId]})};
  const env={
    COMMUNITY_DB:db, NETWORK_ACCOUNT_LINKS:'true',
    COMMUNITY_PUBLISHER_DISCORD_ID:publisherId, DISCORD_FOUNDER_ROLE_IDS:founderRoleId,
    COMPETITIONS_DB:{prepare(query){return {bind(){return {
      first:async()=>query.includes('FROM competition_identity_sessions')?session:null,
      run:async()=>({meta:{changes:1}})
    };}};}}
  };
  const call=(path,payload)=>{
    const request=new Request('https://site.example/api/community/'+path,{
      method:payload?'POST':'GET',
      headers:{origin:'https://site.example',cookie:'__Host-enthusia_competition_session=test-session-token'},
      ...(payload?{body:JSON.stringify(payload)}:{})
    });
    return handleCommunity({request,params:{path},env});
  };
  try {
    const editor=await call('admin/session');
    assert.equal(editor.status,200);
    assert.deepEqual(await editor.json(),{editor:true,name:'Publisher',rank:'Founder',avatarUrl:'https://cdn.discordapp.com/avatars/'+publisherId+'/'+'a'.repeat(32)+'.png?size=64'});
    for(const kind of ['news','changelog']){
      const response=await call('admin/'+kind,{...news,kind,status:'published'});
      assert.equal(response.status,200);
    }
    assert.equal(sql.prepare('SELECT actor FROM community_audit LIMIT 1').get().actor,'discord:'+publisherId);
    assert.equal((await call('admin/roadmap')).status,401);

    session.discordUserId='345678901234567890';
    assert.equal((await call('admin/session')).status,401);
    session.discordUserId=publisherId;
    session.authenticatedAt=new Date(Date.now()-9*3600000).toISOString();
    assert.equal((await call('admin/session')).status,200);
    assert.equal((await call('admin/roadmap')).status,401);
    session.authenticatedAt=new Date(Date.now()-31*86400000).toISOString();
    assert.equal((await call('admin/session')).status,401);
    session.authenticatedAt=now;
    session.guildRoleIdsJson=JSON.stringify({member:true,roleIds:[]});
    assert.equal((await call('admin/session')).status,401);
  } finally {sql.close();}
});
test('fresh guild association does not conceal stale balance and playtime in a stored profile',async()=>{
  const {db}=database();const sourceUpdatedAt=new Date(Date.now()-3600000).toISOString();
  await signed(db,{kind:'players',generatedAt:new Date().toISOString(),sourceUpdatedAt,items:[{id:'player',name:'Player',balance:42,guildsKnown:true,guildMemberships:[{id:'guild',name:'Guild'}]}]},'profile-fresh-guild-12345');
  const profile=await(await request(db,'players')).json();assert.equal(profile.stale,true);assert.equal(profile.sourceUpdatedAt,sourceUpdatedAt);
  assert.equal(profile.items[0].guildMemberships[0].name,'Guild');
});

test('dated public snapshots cannot be replaced by an older or undated signed export',async()=>{
  const {db}=database();const generatedAt=new Date(Date.now()-60000).toISOString();
  const payload={kind:'bounties',generatedAt,items:[{id:'player',name:'Player',gold:12}]};
  assert.equal((await signed(db,payload,'fresh-bounty-12345')).status,200);
  assert.equal((await signed(db,{...payload,generatedAt:new Date(Date.now()-120000).toISOString()},'older-bounty-12345')).status,409);
  const undated={...payload};delete undated.generatedAt;
  assert.equal((await signed(db,{...undated,items:[{id:'player',name:'Player',gold:99}]},'undated-bounty-12345')).status,409);
  const result=await (await request(db,'bounties')).json();
  assert.equal(result.generatedAt,generatedAt);assert.equal(result.items[0].gold,12);
});

test('unattributed ledger sales contribute to prices without creating stall or guild leaders',async()=>{
  const {db}=database();const sale={id:'ledger-8',item:'diamond',quantity:3,gold:42,occurredAt:new Date().toISOString()};
  assert.equal((await signed(db,{kind:'sales',items:[sale]},'ledger-sale-12345')).status,200);
  for(const mode of ['stall','guild']){
    const response=await handleCommunity({request:new Request('https://site.example/api/community/insights?mode='+mode+'&item=diamond'),params:{path:'insights'},env:{COMMUNITY_DB:db}},dependencies);
    const data=await response.json();assert.equal(data.prices[0].price,14);assert.equal(data.history[0].quantity,3);assert.deepEqual(data.leaders,[]);
  }
});
test('price tracker compares weighted unit prices only when both 24-hour windows have sales',async()=>{
  const {db,sql}=database();
  try {
    const now=Date.now();
    const sale=(id,item,age,quantity,gold)=>({id,item,quantity,gold,occurredAt:new Date(now-age*3600000).toISOString()});
    const items=[sale('oak-prev','oak_log',30,10,10),sale('oak-new-1','oak_log',5,1,4),
      sale('oak-new-2','oak_log',2,9,16),sale('birch-new','birch_log',3,4,4),
      sale('spruce-old','spruce_log',60,1,3)];
    assert.equal((await signed(db,{kind:'sales',items},'daily-price-windows')).status,200);
    const {prices}=await (await request(db,'insights')).json();
    assert.equal(prices.find(row=>row.item==='oak_log').price24h,2);
    assert.equal(prices.find(row=>row.item==='oak_log').change24h,100);
    assert.equal(prices.find(row=>row.item==='birch_log').change24h,null);
    assert.equal(prices.find(row=>row.item==='spruce_log').change24h,null);
  } finally {sql.close();}
});
test('price summaries include distinct recorded days for every item without requesting its chart',async()=>{
  const {db,sql}=database();
  try {
    const day=age=>new Date(Date.now()-age*86400000).toISOString().slice(0,10);
    const sale=(id,item,age,hour)=>({id,item,quantity:1,gold:1,occurredAt:day(age)+'T'+hour+':00:00.000Z'});
    const items=[sale('oak-a','oak_log',2,'01'),sale('oak-b','oak_log',2,'12'),
      sale('oak-c','oak_log',1,'01'),sale('oak-old','oak_log',31,'01'),
      sale('diamond-a','diamond',1,'02')];
    assert.equal((await signed(db,{kind:'sales',items},'recorded-day-counts')).status,200);
    const {prices,history}=await (await request(db,'insights')).json();
    assert.deepEqual(history,[]);
    assert.deepEqual(Object.fromEntries(prices.map(row=>[row.item,row.recordedDays])),{oak_log:2,diamond:1});
  } finally {sql.close();}
});
test('guild route uses a configured authenticated full directory without exposing credentials',async()=>{
  const {db,sql}=database();const savedFetch=globalThis.fetch;
  const guildId='87654321-4321-4321-4321-cba987654321';
  try {
    globalThis.fetch=async(url,options)=>{
      if(String(url).includes('market-api')) {assert.equal(options.headers.Authorization,undefined);return Response.json({stalls:[{owner:{type:'GUILD',id:guildId,avatar:{kind:'GUILD_BANNER',banner:{baseColor:'BLACK',patterns:[]}}}}]});}
      if(String(url).includes('playtime-active-all')) {assert.equal(options.headers.Authorization,undefined);return Response.json({generatedAt:new Date().toISOString(),players:[]});}
      assert.equal(options.headers.Authorization,'Bearer test-secret');
      return Response.json({generatedAt:new Date().toISOString(),directoryRevision:'a'.repeat(64),total:1,offset:0,nextOffset:null,
        entries:[{id:guildId,name:'Live guild',level:80,prestige:2,seasonalElo:1100,privateField:'never-publish'}]});
    };
    const response=await request(db,'guilds','GET',undefined,{env:{GUILDS_DIRECTORY_API_URL:'https://guilds.example/api/community/guild-directory',GUILDS_API_BEARER:'test-secret'}});
    const data=await response.json();assert.equal(response.status,200);assert.equal(data.limited,false);
    assert.equal(data.items[0].prestige,2);assert.equal(data.items[0].elo,1100);
    assert.equal(data.items[0].banner.baseColor,'BLACK');
    assert.equal(JSON.stringify(data).includes('secret'),false);assert.equal(JSON.stringify(data).includes('never-publish'),false);
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('guild route publishes complete roster names from fresh public players and never leaks member UUIDs',async()=>{
  const {db,sql}=database();const savedFetch=globalThis.fetch;
  const id='12345678-1234-1234-1234-123456789abc';
  const fresh=new Date().toISOString();
  try {
    sql.prepare('INSERT INTO community_snapshots (kind,payload,updated_at) VALUES (?,?,?)').run('players',JSON.stringify({items:[{id,name:'Player'}]}),fresh);
    globalThis.fetch=async url=>String(url).includes('market-api') ? Response.json({stalls:[]}) : Response.json({generatedAt:fresh,directoryRevision:'a'.repeat(64),total:1,offset:0,nextOffset:null,
      entries:[{id:'guild-1',name:'Guild',memberCount:1,memberUuids:[id]}]});
    const extra={env:{GUILDS_DIRECTORY_API_URL:'https://guilds.example/api/community/guild-directory',GUILDS_API_BEARER:'test-secret'}};
    let data=await (await request(db,'guilds','GET',undefined,extra)).json();
    assert.deepEqual(data.items[0].membersList,['Player']);assert.equal(JSON.stringify(data).includes(id),false);
    sql.prepare('UPDATE community_snapshots SET updated_at=? WHERE kind=?').run(new Date(Date.now()-3600000).toISOString(),'players');
    data=await (await request(db,'guilds','GET',undefined,extra)).json();assert.deepEqual(data.items[0].membersList,[]);
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('guild route can resolve a complete roster from the public leaderboard when player snapshots are absent',async()=>{
  const {db,sql}=database();const savedFetch=globalThis.fetch;
  const id='12345678-1234-1234-1234-123456789abc', now=new Date().toISOString();
  try {
    globalThis.fetch=async(url,options)=>{
      if(String(url).includes('market-api'))return Response.json({stalls:[]});
      if(String(url).includes('playtime-active-all')) {
        assert.equal(options.headers.Authorization,undefined);
        return Response.json({generatedAt:now,players:[{uuid:id,username:'RealPlayer'}]});
      }
      return Response.json({generatedAt:now,directoryRevision:'a'.repeat(64),total:1,offset:0,nextOffset:null,
        entries:[{id:'guild-1',name:'Guild',memberCount:1,memberUuids:[id]}]});
    };
    const extra={env:{GUILDS_DIRECTORY_API_URL:'https://guilds.example/api/community/guild-directory',GUILDS_API_BEARER:'test-secret'}};
    const data=await (await request(db,'guilds','GET',undefined,extra)).json();
    assert.deepEqual(data.items[0].membersList,['RealPlayer']);assert.equal(JSON.stringify(data).includes(id),false);
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('guild route supplements incomplete fresh player snapshots without publishing partial rosters',async()=>{
  const {db,sql}=database();const savedFetch=globalThis.fetch;
  const first='12345678-1234-1234-1234-123456789abc',second='87654321-4321-4321-4321-cba987654321',now=new Date().toISOString();
  try {
    sql.prepare('INSERT INTO community_snapshots (kind,payload,updated_at) VALUES (?,?,?)').run('players',JSON.stringify({items:[{id:first,name:'First'}]}),now);
    globalThis.fetch=async(url,options)=>{
      if(String(url).includes('market-api'))return Response.json({stalls:[]});
      if(String(url).includes('playtime-active-all')) {assert.equal(options.headers.Authorization,undefined);return Response.json({generatedAt:now,players:[{uuid:second,username:'Second'}]});}
      return Response.json({generatedAt:now,directoryRevision:'a'.repeat(64),total:1,offset:0,nextOffset:null,
        entries:[{id:'guild-1',name:'Guild',memberCount:2,memberUuids:[first,second]}]});
    };
    const extra={env:{GUILDS_DIRECTORY_API_URL:'https://guilds.example/api/community/guild-directory',GUILDS_API_BEARER:'test-secret'}};
    const data=await (await request(db,'guilds','GET',undefined,extra)).json();
    assert.deepEqual(data.items[0].membersList,['First','Second']);
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('malformed optional directory falls back to the limited leaderboard',async()=>{
  const {db,sql}=database();const savedFetch=globalThis.fetch;
  try {
    globalThis.fetch=async url=>{
      if(String(url).includes('market-api'))return Response.json({stalls:[]});
      if(String(url).includes('guilds.example'))return Response.json({generatedAt:new Date().toISOString(),directoryRevision:'a'.repeat(64),total:1,offset:0,nextOffset:null,entries:[{id:'bad id',name:'Invalid'}]});
      return Response.json({generatedAt:new Date().toISOString(),entries:[{id:'valid',name:'Fallback'}]});
    };
    const response=await request(db,'guilds','GET',undefined,{env:{GUILDS_DIRECTORY_API_URL:'https://guilds.example/api/community/guild-directory',GUILDS_API_BEARER:'test-secret'}});
    const data=await response.json();assert.equal(response.status,200);assert.equal(data.limited,true);assert.equal(data.items[0].name,'Fallback');
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('limited guild directory recovers saved banners by guild ID and prefers live designs',async()=>{
  const {db,sql}=database();const savedFetch=globalThis.fetch;
  const pengu='fafcc14f-4f80-41cb-b338-acbbd5c08444';
  const bed='73fa09f9-1327-4f40-85c7-be53113d062f';
  try {
    globalThis.fetch=async url=>{
      if(String(url).includes('market-api'))return Response.json({stalls:[{owner:{type:'GUILD',id:bed,avatar:{kind:'GUILD_BANNER',banner:{baseColor:'GREEN',patterns:[]}}}}]});
      return Response.json({generatedAt:new Date().toISOString(),entries:[{id:pengu,name:'Renamed guild'},{id:bed,name:'Bed'},{id:'unrelated',name:'PenguFamily'}]});
    };
    const response=await request(db,'guilds');
    const data=await response.json();
    assert.equal(data.limited,true);
    assert.equal(data.items[0].banner.baseColor,'BLACK');
    assert.equal(data.items[0].banner.patterns.length,5);
    assert.deepEqual(data.items[1].banner,{baseColor:'GREEN',patterns:[]});
    assert.equal(data.items[2].banner,null);
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('stale guild snapshots yield only to a newer live leaderboard and survive upstream failures',async()=>{
  const {db,sql}=database();
  const snapshot={items:[{id:'guild-1',name:'Old guild',level:1}]};
  const old=new Date(Date.now()-3600000).toISOString();
  const recent=new Date(Date.now()-1000).toISOString();
  sql.prepare('INSERT INTO community_snapshots (kind,payload,updated_at) VALUES (?,?,?)').run('guilds',JSON.stringify(snapshot),old);
  const savedFetch=globalThis.fetch;
  try {
    let calls=0;
    globalThis.fetch=async url=>{
      calls++;
      if(String(url).includes('market-api')) return Response.json({stalls:[]});
      return Response.json({generatedAt:recent,entries:[{id:'guild-1',name:'Live guild',level:2}]});
    };
    let data=await (await request(db,'guilds')).json();
    assert.equal(data.items[0].name,'Live guild');assert.equal(data.limited,true);assert.equal(data.stale,false);
    globalThis.fetch=async()=>{throw new Error('unavailable');};
    data=await (await request(db,'guilds')).json();
    assert.equal(data.items[0].name,'Old guild');assert.equal(data.stale,true);
    globalThis.fetch=async()=>Response.json({generatedAt:old,entries:[{id:'guild-1',name:'Not newer'}]});
    data=await (await request(db,'guilds')).json();assert.equal(data.items[0].name,'Old guild');
    sql.prepare('UPDATE community_snapshots SET updated_at=? WHERE kind=?').run(recent,'guilds');
    globalThis.fetch=async()=>{throw new Error('fresh snapshots should not fetch');};
    data=await (await request(db,'guilds')).json();assert.equal(data.items[0].name,'Old guild');assert.equal(data.stale,false);
    const future=new Date(Date.now()+86400000).toISOString();
    sql.prepare('UPDATE community_snapshots SET updated_at=? WHERE kind=?').run(future,'guilds');
    globalThis.fetch=async url=>String(url).includes('market-api')?Response.json({stalls:[]}):Response.json({generatedAt:recent,entries:[{id:'guild-1',name:'Live guild'}]});
    data=await (await request(db,'guilds')).json();assert.equal(data.items[0].name,'Live guild');
    globalThis.fetch=async()=>{throw new Error('unavailable');};
    data=await (await request(db,'guilds')).json();assert.equal(data.stale,true);
    assert.ok(calls>0);
  } finally {globalThis.fetch=savedFetch;sql.close();}
});
test('quest feed fails closed until signed data exists, projects privacy, and uses source freshness',async()=>{
  const {db}=database();assert.equal((await request(db,'guildquests')).status,503);
  const input=guildQuestPreview();input.generatedAt=new Date(Date.now()-3600000).toISOString();input.items[0].quests[0].standings[0].claimActorId='private';
  assert.equal((await request(db,'ingest','POST',input)).status,401);
  assert.equal((await signed(db,input)).status,200);
  const response=await request(db,'guildquests');assert.equal(response.status,200);const data=await response.json();assert.equal(data.stale,true);assert.equal(JSON.stringify(data).includes('private'),false);
  assert.equal((await signed(db,input)).status,409);assert.equal((await request(db,'guildquests','POST',{})).status,404);
  const newer={...input,generatedAt:new Date().toISOString()};assert.equal((await signed(db,newer,'quest-newer-12345')).status,200);
  assert.equal((await signed(db,input,'quest-older-12345')).status,409);
  assert.equal((await (await request(db,'guildquests')).json()).generatedAt,newer.generatedAt);
});
test('draft isolation, publishing, revision conflict and audit are persisted',async()=>{
  const {db,sql}=database();
  assert.equal((await request(db,'admin/news','POST',news)).status,200);
  assert.deepEqual((await (await request(db,'news')).json()).items,[]);
  assert.equal((await request(db,'admin/news','POST',{...news,status:'published',revision:1})).status,200);
  assert.equal((await (await request(db,'news')).json()).items.length,1);
  assert.equal((await request(db,'admin/news','POST',{...news,revision:1})).status,409);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM community_audit').get().n,2);
});
test('unauthorized/cross-origin writes fail before persistence',async()=>{
  const {db}=database();
  assert.equal((await request(db,'admin/news','POST',news,{headers:{origin:'https://evil.example'}})).status,403);
  assert.equal((await request(db,'admin/news','POST',news,{dependencies:{...dependencies,editor:async()=>null}})).status,403);
  assert.equal((await request(db,'admin/timeline','POST',news)).status,400);
});
test('polls enforce one ballot, hidden results, closed writes and stable options',async()=>{
  const {db,sql}=database();const poll={kind:'polls',slug:'p1',title:'Choose',options:['One','Two'],closesAt:new Date(Date.now()+60000).toISOString(),status:'published'};
  await request(db,'admin/polls','POST',poll);
  assert.equal((await request(db,'polls/p1','POST',{choice:0})).status,200);
  assert.equal((await request(db,'polls/p1','POST',{choice:1})).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM community_votes').get().n,1);
  assert.equal((await (await request(db,'polls/p1')).json()).totals,null);
  assert.equal((await request(db,'admin/polls','POST',{...poll,options:['Other','Two'],revision:1})).status,409);
  assert.equal((await request(db,'admin/polls','POST',{...poll,closesAt:new Date(Date.now()-1000).toISOString(),revision:1})).status,200);
  assert.equal((await request(db,'polls/p1','POST',{choice:0})).status,409);
  assert.deepEqual((await (await request(db,'polls/p1')).json()).totals,[{choice:1,votes:1}]);
});
async function signed(db,payload,nonce='0123456789abcdef',keyName='COMMUNITY_INGEST_SECRET'){
  const raw=JSON.stringify(payload),time=String(Date.now()),secret='k'.repeat(32),enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=[...new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(`${time}\n${nonce}\n/api/community/ingest\n${raw}`)))].map(v=>v.toString(16).padStart(2,'0')).join('');
  return request(db,'ingest','POST',payload,{env:{[keyName]:secret},headers:{'x-enthusia-timestamp':time,'x-enthusia-nonce':nonce,'x-enthusia-signature':sig}});
}
test('market insights group sales at Eastern week boundaries across daylight saving changes',async()=>{
  const {db,sql}=database();
  const add=(id,when)=>sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)').run(id,'stall1','guild','stone',1,1,when);
  add('before-spring','2026-03-09T03:59:59.000Z');
  add('after-spring','2026-03-09T04:00:00.000Z');
  add('before-fall','2026-11-02T04:59:59.000Z');
  add('after-fall','2026-11-02T05:00:00.000Z');
  const read=week=>handleCommunity({request:new Request('https://site.example/api/community/insights?week='+week),params:{path:'insights'},env:{COMMUNITY_DB:db}},dependencies);
  const old=(await (await read('2026-10-26')).json());
  const next=(await (await read('2026-11-02')).json());
  assert.equal(old.week,'2026-10-26T04:00:00.000Z');
  assert.equal(old.leaders[0].gold,1);
  assert.equal(next.week,'2026-11-02T05:00:00.000Z');
  assert.equal(next.leaders[0].gold,1);
  assert.ok(old.weeks.includes('2026-03-02'));
  assert.ok(old.weeks.includes('2026-03-09'));
  assert.ok(old.weeks.includes('2026-10-26'));
  assert.ok(old.weeks.includes('2026-11-02'));
});
test('a fresh completeness flag alone cannot establish historical market coverage',async()=>{
  const {db,sql}=database();
  const read=()=>handleCommunity({request:new Request('https://site.example/api/community/insights'),params:{path:'insights'},env:{COMMUNITY_DB:db}},dependencies);
  assert.equal((await (await read()).json()).coverageComplete,false);
  sql.prepare('INSERT INTO community_snapshots(kind,payload,updated_at) VALUES (?,?,?)').run('sales_coverage',JSON.stringify({complete:true}),new Date().toISOString());
  assert.equal((await (await read()).json()).coverageComplete,false);
  sql.prepare('UPDATE community_snapshots SET updated_at=? WHERE kind=?').run(new Date(Date.now()-3600000).toISOString(),'sales_coverage');
  assert.equal((await (await read()).json()).coverageComplete,false);
});
test('signed sales ingest is replay resistant, idempotent and aggregates unit prices',async()=>{
  const {db,sql}=database();const payload={kind:'sales',items:[{id:'sale-1',stall:'stall-1',guild:'Guild',item:'stone',quantity:4,gold:2,occurredAt:new Date().toISOString()}]};
  assert.equal((await signed(db,payload)).status,200);
  assert.equal((await signed(db,payload)).status,409);
  assert.equal((await signed(db,payload,'fedcba9876543210')).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM market_sales').get().n,1);
  const insight=await (await request(db,'insights?item=stone')).json();
  // Route parameters exclude the URL query, as Cloudflare does.
  const response=await handleCommunity({request:new Request('https://site.example/api/community/insights?item=stone'),params:{path:'insights'},env:{COMMUNITY_DB:db}},dependencies);
  assert.equal(response.status,200);const data=await response.json();assert.equal(data.prices[0].price,.5);assert.equal(data.leaders[0].gold,2);assert.equal(data.history[0].quantity,4);assert.equal(insight.error,'not_found');
});
test('player snapshots omit private fields and the full public roster works without bindings',async()=>{
  const {db}=database();await signed(db,{kind:'players',items:[{id:'player',name:'Player',ip:'secret',email:'secret'}]});
  const data=await (await request(db,'players')).json();assert.equal(JSON.stringify(data).includes('secret'),false);
  const roster=await (await request(null,'players')).json();
  assert.ok(roster.items.length>1000);
  assert.equal(new Set(roster.items.map(player=>player.id)).size,roster.items.length);
  assert.ok(roster.items.some(player=>player.id==='00000000-0000-0000-0009-01f949e003e4'));
  assert.ok(roster.items.every(player=>Object.keys(player).sort().join(',')==='id,name'));
  assert.equal(roster.items.length,roster.rosterCount);
});
test('alert subscriptions enforce a per-account limit, updates and opt-out',async()=>{
  const {db}=database();for(let i=0;i<20;i++)assert.equal((await request(db,'alerts','POST',{item:'item-'+i,threshold:1})).status,200);
  assert.equal((await request(db,'alerts','POST',{item:'overflow',threshold:1})).status,409);
  assert.equal((await request(db,'alerts','POST',{item:'item-0',threshold:.5})).status,200);
  assert.equal((await request(db,'alerts','POST',{item:'item-0',remove:true})).status,200);
  assert.equal((await (await request(db,'alerts')).json()).items.length,19);
});
test('alert worker is disabled by default and sends only opt-in threshold matches with cooldown',async()=>{
  const {db,sql}=database();let calls=0;const send=async (_url,options)=>{calls++;const data=JSON.parse(options.body);if(calls%2)assert.equal(data.recipient_id,'123456789012345678');else assert.deepEqual(data.allowed_mentions,{parse:[]});return Response.json({id:'234567890123456789'});};
  assert.deepEqual(await dispatchAlerts({COMMUNITY_DB:db},send),{sent:0,enabled:false});assert.equal(calls,0);
  sql.prepare('INSERT INTO market_alerts(subscriber,item,threshold,updated_at) VALUES (?,?,?,?)').run('123456789012345678','stone',1,new Date().toISOString());
  sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)').run('sale','stall','guild','stone',4,2,new Date().toISOString());
  const env={COMMUNITY_DB:db,MARKET_ALERTS_ENABLED:'true',DISCORD_BOT_TOKEN:'test-only'};
  assert.equal((await dispatchAlerts(env,send)).sent,1);assert.equal(calls,2);
  assert.equal((await dispatchAlerts(env,send)).sent,0);assert.equal(calls,2);
});

test('news pins order published records and author identity is set by the authenticated editor',async()=>{
 const {db}=database();const trusted={...dependencies,editor:async()=>({id:'editor',name:'RealEditor',rank:'Admin'})};
 await request(db,'admin/news','POST',{...news,slug:'pinned',status:'published',pinned:true,authorName:'Forged',authorRank:'Founder'},{dependencies:trusted});
 await request(db,'admin/news','POST',{...news,slug:'newer',status:'published'},{dependencies:trusted});
 const publicItems=(await (await request(db,'news')).json()).items;
 assert.equal(publicItems[0].slug,'pinned');assert.equal(publicItems[0].pinned,true);assert.equal(publicItems[0].authorName,'RealEditor');assert.equal(publicItems[0].authorRank,'Admin');
});

test('market alerts use the dedicated website notification token before legacy credentials',async()=>{
 const {db,sql}=database();
 sql.prepare('INSERT INTO market_alerts(subscriber,item,threshold,updated_at) VALUES (?,?,?,?)').run('123456789012345678','minecraft:stone',1,new Date().toISOString());
 sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)').run('token-sale','stall','guild','minecraft:stone',4,2,new Date().toISOString());
 let messages=0;
 const send=async(url,options)=>{
  assert.equal(options.headers.authorization,'Bot dedicated-test-token');
  if(url.endsWith('/channels'))return Response.json({id:'234567890123456789'});
  const payload=JSON.parse(options.body);assert.match(payload.content,/#item=minecraft%3Astone/);assert.deepEqual(payload.allowed_mentions,{parse:[]});messages++;return Response.json({id:'345678901234567890'});
 };
 assert.equal((await dispatchAlerts({COMMUNITY_DB:db,MARKET_ALERTS_ENABLED:'true',ENTHUSIA_SITE_DISCORD_BOT_TOKEN:'dedicated-test-token',DISCORD_BOT_TOKEN:'legacy-test-token'},send)).sent,1);
 assert.equal(messages,1);
});
test('public player boards remain available without the optional community database',async()=>{
  const id='10000000-0000-4000-8000-000000000001';
  const data={generatedAt:new Date().toISOString(),players:[{uuid:id,username:'Player',value:9}]};
  const env={BALANCE_LEADERBOARDS:{get:async()=>({json:async()=>data})}};
  const response=await request(null,'players','GET',undefined,{env});
  assert.equal(response.status,200);const result=await response.json();assert.equal(result.items[0].name,'Player');assert.equal(result.limited,true);
  assert.equal((await request(null,'news')).status,503);
});

test('Discord announcement requires an opted-in publication and confirmed deliveries cannot be resent',async()=>{
  const {db,sql}=database();
  const originalFetch=globalThis.fetch;
  const sends=[];
  const avatarUrl='https://cdn.discordapp.com/avatars/123456789012345678/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png?size=64';
  globalThis.fetch=async(url,options)=>{
    assert.equal(new URL(url).origin,'https://discord.com');
    assert.equal(options.redirect,'manual');
    sends.push({url:String(url),payload:JSON.parse(options.body)});
    return Response.json({id:'123456789012345678'});
  };
  const env={COMMUNITY_DB:db,COMMUNITY_DISCORD_CHANGELOG_WEBHOOK:'https://discord.com/api/webhooks/123456789012345678/test-token'};
  const call=(path,payload,origin='https://enthusia.info')=>handleCommunity({
    request:new Request(origin+'/api/community/'+path,{method:payload?'POST':'GET',headers:{origin},...(payload?{body:JSON.stringify(payload)}:{})}),
    params:{path},env
  },{...dependencies,editor:async()=>({id:'editor',name:'Fain',avatarUrl})});
  try {
    const article={...news,category:'Changelog',body:'## 🏠 Homes\n- Use `/home`',discordSummary:'Short summary',image:'/api/community/news-media/'+'a'.repeat(32)};
    await call('admin/news',{...article,announce:true});
    await call('admin/news',{...article,status:'published',revision:1});
    assert.equal(sends.length,0);
    const result=await call('admin/news',{...article,status:'published',announce:true,revision:2});
    assert.equal((await result.json()).discordDelivery,'sent');
    const [message]=sends;
    assert.equal(new URL(message.url).searchParams.get('wait'),'true');
    assert.equal(message.payload.content,undefined);
    assert.deepEqual(message.payload.allowed_mentions,{parse:[]});
    assert.equal(message.payload.embeds.length,1);
    const [embed]=message.payload.embeds;
    assert.equal(embed.url,'https://enthusia.info/news/hello');
    assert.match(embed.description,/Short summary/);
    assert.ok(embed.description.includes('**🏠 Homes**\n> • Use `/home`'));
    assert.deepEqual(embed.footer,{text:'by Fain',icon_url:avatarUrl});
    assert.equal(embed.image.url,'https://enthusia.info'+article.image);
    const statusPath='admin/discord-delivery/news/hello';
    assert.equal((await (await call(statusPath)).json()).status,'sent');
    const changed=await call('admin/news',{...article,title:'Next day',status:'published',announce:true,revision:3});
    assert.equal((await changed.json()).discordDelivery,'earlier_revision');
    assert.equal((await (await call(statusPath)).json()).status,'earlier_revision');
    sql.exec("UPDATE community_records SET payload=json_remove(payload,'$.articleRevision') WHERE kind='discord_news_delivery'");
    assert.equal((await (await call(statusPath)).json()).status,'legacy_receipt');
    await call('admin/discord-delivery/news/hello',{});
    assert.equal(sends.length,1);
    const preview=await call('admin/news',{...article,slug:'preview-only',status:'published',announce:true},'https://preview.pages.dev');
    assert.equal(preview.ok,false);
    assert.equal(sends.length,1);
    assert.equal(sql.prepare("SELECT json_extract(payload,'$.messageId') AS id FROM community_records WHERE kind='discord_news_delivery' AND slug='hello'").get().id,'123456789012345678');
    env.COMMUNITY_DISCORD_NEWS_WEBHOOK=env.COMMUNITY_DISCORD_CHANGELOG_WEBHOOK;
    for(const [slug,category,pingEveryone,expected] of [
      ['all','Announcement',true,'@everyone'],['silent','Announcement',false,undefined],
      ['event','Event',true,undefined],['role','Changelog',true,'<@&1410343158402781195>']
    ]){
      const saved=await call('admin/news',{...article,slug,category,pingEveryone,pingChangelogRole:true,status:'published',announce:true});
      assert.equal((await saved.json()).discordDelivery,'sent');
      const {payload}=sends.at(-1);
      assert.equal(payload.content,expected);
      if(category!=='Changelog')assert.deepEqual(payload.allowed_mentions,{parse:expected?['everyone']:[]});
    }
  } finally {globalThis.fetch=originalFetch;sql.close();}
});

test('Discord retries only definitely unsent announcements and keeps the article published',async()=>{
  const {db,sql}=database();
  const originalFetch=globalThis.fetch;
  const env={COMMUNITY_DB:db};
  let sends=0,reply=()=>new Response(null,{status:429});
  globalThis.fetch=async()=>{sends++;return reply();};
  const call=(path,payload)=>handleCommunity({
    request:new Request('https://enthusia.info/api/community/'+path,{method:payload?'POST':'GET',
      headers:{origin:'https://enthusia.info'},...(payload?{body:JSON.stringify(payload)}:{})}),params:{path},env
  },dependencies);
  try {
    const input={...news,status:'published',announce:true,discordSummary:'Summary'};
    assert.equal((await (await call('admin/news',input)).json()).discordDelivery,'unconfigured');
    assert.equal((await (await call('news')).json()).items.length,1);
    const retry='admin/discord-delivery/news/hello';
    env.COMMUNITY_DISCORD_NEWS_WEBHOOK='https://discord.com/api/webhooks/123456789012345678/test-token';
    assert.equal((await (await call(retry,{})).json()).status,'rejected');
    reply=()=>{throw new Error('transport interrupted');};
    assert.equal((await (await call(retry,{})).json()).status,'uncertain');
    assert.equal((await (await call(retry,{})).json()).status,'uncertain');
    assert.equal(sends,2);
    env.COMMUNITY_DISCORD_NEWS_WEBHOOK='https://example.com/api/webhooks/123456789012345678/test-token';
    assert.equal((await (await call('admin/news',{...input,slug:'bad-config'})).json()).discordDelivery,'unconfigured');
    assert.equal(sends,2);
    assert.equal((await call('admin/news',{...input,slug:'collision',revision:1})).status,409);
    assert.equal((await (await call('admin/discord-delivery/news/collision')).json()).status,null);
    assert.equal((await call('discord_news_delivery')).status,404);
    await call('admin/news',{...input,slug:'bad-config',status:'draft',revision:1});
    assert.equal((await (await call('admin/discord-delivery/news/bad-config',{})).json()).status,'outdated');
    assert.equal(sends,2);
  } finally {globalThis.fetch=originalFetch;sql.close();}
});
test('Market Hall of Fame exposes reviewed results for completed weeks without requiring current coverage',async()=>{
  const {db,sql}=database();
  const {marketWeekKey}=await import('../public/assets/market/eastern-week.js');
  const get=()=>handleCommunity({request:new Request('https://site.example/api/community/insights?view=stall-hall'),
    params:{path:'insights'},env:{COMMUNITY_DB:db}},dependencies);
  const previous=marketWeekKey(new Date(),-1);
  try {
    assert.deepEqual(await (await get()).json(),{awards:[]});
    sql.exec(readFileSync(new URL('../migrations/community/0003_weekly_stall_awards.sql',import.meta.url),'utf8'));
    const add=sql.prepare('INSERT INTO market_weekly_stall_awards VALUES (?,?,?,?,?)');
    add.run(previous,'player','stall1','Past Owner','f719ece7-7da2-4ec6-88fb-cb6bc130cc48');
    add.run(previous,'guild',null,null,null);
    add.run(marketWeekKey(),'player','stall2','Current Owner','f719ece7-7da2-4ec6-88fb-cb6bc130cc48');
    const {awards}=await (await get()).json();
    assert.deepEqual(awards.map(x=>[x.week,x.category,x.name]),[[previous,'player','stall1'],[previous,'guild',null]]);
  } finally {sql.close();}
});
test('monthly vote board returns current and previous UTC standings without private fields',async()=>{
  const {db,sql}=database();
  try {
    assert.equal((await request(db,'monthly-votes')).status,503);
    const now=new Date();
    const prior=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,15)).toISOString();
    const capture={generatedAt:now.toISOString(),month:now.toISOString().slice(0,7),
      items:[{name:'*Bedrock Player',votes:17,addressKey:'private',playerUuid:'private'}],
      history:[{month:prior.slice(0,7),items:[{name:'EarlierVoter',votes:22,playerUuid:'private'}]}]};
    const put=sql.prepare("INSERT INTO community_snapshots VALUES ('monthly-votes',?,?)");
    put.run(JSON.stringify(capture),capture.generatedAt);
    const response=await request(db,'monthly-votes');
    assert.equal(response.status,200);
    const board=await response.json();
    assert.deepEqual(board.items,[{name:'*Bedrock Player',votes:17}]);
    assert.deepEqual(board.history,[{month:prior.slice(0,7),items:[{name:'EarlierVoter',votes:22}]}]);
    sql.prepare("UPDATE community_snapshots SET payload=? WHERE kind='monthly-votes'")
      .run(JSON.stringify({...capture,generatedAt:prior,month:prior.slice(0,7),history:[]}));
    const rollover=await (await request(db,'monthly-votes')).json();
    assert.equal(rollover.month,capture.month);
    assert.equal(rollover.stale,true);
    assert.deepEqual(rollover.items,[]);
    assert.deepEqual(rollover.history,[{month:prior.slice(0,7),items:[{name:'*Bedrock Player',votes:17}]}]);
  } finally {sql.close();}
});

test('Market charts read only one item and default summaries reuse recorded previous standings during outages',async()=>{
  const {db,sql}=database();
  let reads=0, stored;
  const bucket={
    async get(){return stored && {json:async()=>stored,etag:'v1'};},
    async put(key,value){stored=JSON.parse(value);},
  };
  const get=async(query='')=>handleCommunity({
    request:new Request('https://site.example/api/community/insights'+query),
    params:{path:'insights'},env:{COMMUNITY_DB:db,EVENTS_DATA:bucket},
  },dependencies);
  try {
    const date=new Date(Date.now()-7*86400000).toISOString();
    sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)').run('trade','stall2','Guild','stone',2,80,date);
    const prepare=db.prepare;
    db.prepare=q=>{reads++;return prepare(q);};
    const chart=await (await get('?view=history&item=stone')).json();
    assert.equal(chart.history[0].price,40);
    assert.equal(reads,1);
    assert.equal(stored,undefined);
    const add=sql.prepare('INSERT INTO market_sales VALUES (?,?,?,?,?,?,?)');
    add.run('ranked','stall1','Guild','stone',1,5,new Date(Date.now()-1).toISOString());
    add.run('unknown','','Guild','stone',1,5,new Date(Date.now()-1).toISOString());
    const summary=await (await get()).json();
    assert.equal(reads,6); // One chart lookup and five summary queries.
    assert.equal(summary.sales,3);
    assert.equal(summary.leaders[0].quantity,1);
    assert.equal(summary.recordedSales,2);
    assert.equal(summary.attributedSales,1);
    assert.equal(summary.previousLeaders[0].name,'stall2');
    db.prepare=()=>{throw new Error('D1 daily limit');};
    assert.deepEqual(await (await get()).json(),summary);
    assert.equal((await get('?view=history&item=dirt')).status,503);
    stored.saved-=3600000;
    assert.equal((await (await get()).json()).stale,true);
    stored.saved-=86400000;
    assert.equal((await get()).status,503);
  } finally {sql.close();}
});

test('the Phase 2 roadmap updates October cards and respects newer staff edits', async () => {
  const {db,sql}=database();
  const add=sql.prepare('INSERT INTO community_records VALUES (?,?,?,?,?,?,?)');
  for (const slug of ['king-of-the-hill','christmas-spawn-and-warzone','halloween-spawn-and-warzone','mapart-competition']) {
    const row={kind:'roadmap',slug,title:slug,body:'October',tags:['later'],status:'published'};
    add.run(row.kind,slug,row.status,JSON.stringify(row),4,'staff','2026-10-28T18:24:03.699Z');
  }
  const list=async path=>(await (await request(db,path)).json()).items;
  const cards=await list('roadmap');
  assert.equal(cards.find(item=>item.slug==='king-of-the-hill').tags.at(0),'live');
  assert.equal(cards.find(item=>item.slug==='christmas-spawn-and-warzone').tags.at(0),'live');
  assert.equal(cards.some(item=>item.slug==='halloween-spawn-and-warzone'),false);
  assert.equal(cards.find(item=>item.slug==='weekend-blitz').tags.at(0),'live');
  assert.equal(cards.find(item=>item.slug==='mapart-competition').tags.at(0),'later');
  assert.equal(new Set(cards.map(item=>item.slug)).size,cards.length);
  assert.equal((await list('admin/roadmap')).length,4);
  add.run('roadmap','winter-market','archived','{}',5,'staff','2026-12-25T00:00:00Z');
  assert.equal((await list('roadmap')).some(item=>item.slug==='winter-market'),false);
  sql.exec("UPDATE community_records SET revision=5 WHERE slug='king-of-the-hill'");
  assert.equal((await list('roadmap')).find(item=>item.slug==='king-of-the-hill').body,'October');
  sql.exec("UPDATE community_records SET status='archived' WHERE revision=4");
  assert.deepEqual((await list('roadmap')).map(item=>item.slug),['king-of-the-hill']);
  sql.exec("UPDATE community_records SET status='archived'");
  assert.deepEqual(await list('roadmap'),[]);
});
