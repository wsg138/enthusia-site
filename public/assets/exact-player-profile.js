import {renderPlayerStatistics,playerAdvancements,playerActivityBreakdown} from './player-profile-stats.js';
import { playerSkinUrl } from './player-skin-url.js';
import {el,link,api} from './community-dom.js';
import {refreshPublicFeed} from './live-feed-refresh.js';
import {ownedPlayerStalls} from './player-market-model.js';
import {profileGuildQuests,profileBounties,profileDuelWins} from './player-activity-model.js';
let marketSnapshot,activeDuelRefresh,activeProfileRequest;
const profileFeeds=new Map();
function feed(kind){if(!profileFeeds.has(kind))profileFeeds.set(kind,api(kind,{signal:AbortSignal.timeout(5000)}).catch(()=>{profileFeeds.delete(kind);return null;}));return profileFeeds.get(kind);}
function renderDuelActivity(host,item,snapshot){
  const result=profileDuelWins(item,snapshot);
  host.replaceChildren(el('p',{role:'status',text:!result?'Weekly duel results are unavailable.':result.listed===false?'Not listed in the published weekly leaders. Full player totals are unavailable.':result.wins+' '+(result.wins===1?'match win':'match wins')}));
  if(result?.weekStartsAt)host.append(el('small',{text:'Week of '+new Date(result.weekStartsAt).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})+' � UTC'}));
  if(result?.capturedAt)host.append(el('small',{text:'Captured '+new Date(result.capturedAt).toLocaleString('en-US')}));
  if(result?.stale)host.append(el('small',{text:'Duel results may be stale.'}));
}
function bindDuelActivity(host,item,node){
  const view=el('div',{},[el('p',{text:'Loading�',role:'status'})]);host.append(view);
  queueMicrotask(()=>{
    if(!node.isConnected)return;
    activeDuelRefresh?.stop();let last;
    activeDuelRefresh=refreshPublicFeed(signal=>api('warzone',{signal}),data=>{
      if(node.isConnected){last=data;renderDuelActivity(view,item,data);}
    },()=>{if(node.isConnected)renderDuelActivity(view,item,last?{...last,stale:true}:null);});
  });
}
async function appendActivity(host,item,node,kind){
  if(kind==='warzone'){bindDuelActivity(host,item,node);return;}
  const message=el('p',{text:'Loading…',role:'status'});host.append(message);
  const snapshot=await feed(kind);if(!node.isConnected)return;
  if(kind==='guildquests'){
    const result=profileGuildQuests(item,snapshot);
    message.textContent=!result?'Guild quest progress is unavailable.':result.inactive?'No active quest week in this export.':result.quests.length?'Progress for your guilds':'No progress records for your guilds in this export.';
    for(const quest of result?.quests.slice(0,6)??[])host.append(el('div',{class:'player-activity-row'},[
      el('b',{text:quest.name}),el('p',{text:quest.guildName+' · '+quest.count+' / '+quest.target+(quest.rank?' · #'+quest.rank:'')+(quest.claimed?' · Claimed':'')}),
      el('progress',{value:quest.percent,max:100,'aria-label':quest.name+' guild progress'})]));
    if(result?.partial)host.append(el('small',{text:'Partial guild progress export.'}));
  }else if(kind==='bounties'){
    const rows=profileBounties(item,snapshot);
    message.textContent=rows===null?'Bounty data is unavailable.':rows.length?rows.length+' open '+(rows.length===1?'bounty':'bounties')+' on this player':'No open bounty listed in this export.';
    for(const row of rows??[])host.append(el('div',{class:'player-activity-row'},[el('b',{text:row.gold===null||row.gold===undefined?'Payout details unavailable':row.gold.toLocaleString('en-US')+' raw gold'}),row.expiresAt?el('p',{text:'Expires '+new Date(row.expiresAt).toLocaleDateString('en-US')}):null]));
  }
  const stamp=Date.parse(snapshot?.generatedAt??snapshot?.updatedAt);
  if(snapshot&&(snapshot.stale||!Number.isFinite(stamp)||Date.now()-stamp>900000))host.append(el('small',{text:'This feed may be stale.'}));
  if(kind==='bounties'&&snapshot?.limited)host.append(el('small',{text:'Partial public bounty export.'}));
}
function section(title){return el('section',{class:'panel player-profile-section'},[el('h4',{text:title})]);}
function guildName(guild,className){
  return el('span',{class:className,text:guild.name,'data-profile-guild':guild.id});
}
async function linkPublishedGuilds(node){
  if(!node.querySelector('[data-profile-guild]'))return;
  const directory=await feed('guilds');
  if(!directory||!node.isConnected)return;
  const published=new Set(directory.items?.map(guild=>guild.id.toLowerCase()));
  for(const label of node.querySelectorAll('[data-profile-guild]')){
    const id=label.dataset.profileGuild;
    if(published.has(id.toLowerCase()))label.replaceWith(link('guilds.html#'+encodeURIComponent(id),label.textContent,label.className));
  }
}
function guildSection(item){
  const host=section('Guilds');
  const guilds=item.guildMemberships??[];
  for(const guild of guilds){
    const row=el('div',{class:'player-guild-row'}),renderer=window.EnthusiaGuildBannerRenderer;
    if(renderer)row.append(guild.banner?renderer.create(guild.banner,guild.name+' banner'):renderer.createPlaceholder(guild.name));
    row.append(el('div',{},[guildName(guild,'player-guild-name'),
      guild.role||guild.level!=null?el('p',{text:[guild.role,guild.level!=null?'Level '+guild.level:null].filter(Boolean).join(' · ')}):null]));host.append(row);
  }
  if(item.guildsPartial)host.append(el('small',{text:'Confirmed by the public guild leaderboard. Other memberships may not be included.'}));
  if(guilds.some(guild=>!guild.banner))host.append(el('small',{text:'Some guild banner designs are not published in the available feeds.'}));
  if(!guilds.length)host.append(el('p',{text:item.guild?item.guild:item.guildsKnown?'No guild memberships in the latest export.':'Guild membership is not available in this export.'}));
  host.append(link('guilds.html','Browse guilds','btn btn-dark'));
  return host;
}
async function appendMarket(host,item,node){
  const message=el('p',{text:'Loading owned stalls…',role:'status'});host.append(message);
  try{
    marketSnapshot??=fetch('https://market-api.enthusia.info/v1/market',{redirect:'error'}).then(async response=>{
      if(!response.ok)throw new Error('market_unavailable');return response.json();
    });
    const snapshot=await marketSnapshot,stalls=ownedPlayerStalls(snapshot,item);
    if(!node.isConnected)return;
    message.textContent=stalls.length?stalls.length+' owned '+(stalls.length===1?'stall':'stalls')+' · '+stalls.reduce((n,s)=>n+s.shops,0)+' shops':'No owned stalls in the public market export.';
    for(const stall of stalls.slice(0,5))host.append(link('market.html#stall='+encodeURIComponent(stall.id),
      stall.id+' · '+stall.shops+' shops'+(stall.types.length?' · '+stall.types.join(' / '):''),'player-stall-link'));
    const captured=Date.parse(snapshot.generatedAt??snapshot.updatedAt);
    if(!Number.isFinite(captured)||Date.now()-captured>900000)host.append(el('small',{text:'Market export may be stale.'}));
  }catch{marketSnapshot=null;if(node.isConnected)message.textContent='Public market data is unavailable.';}
}
function playerVisualIdentity(item){return /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.id)?item.id:item.name;}
export function playerHead(item,size=64) {
  const identity=playerVisualIdentity(item);
  const head=el('img',{src:item.previewExample?new URL('./market/player-head-base.svg',import.meta.url).href:playerSkinUrl(identity,size),
    alt:item.name+' Minecraft head',width:size,height:size,loading:'lazy',
    style:'image-rendering:pixelated;flex:none;max-width:100%'});
  head.addEventListener('error',()=>{head.src=new URL('./market/player-head-base.svg',import.meta.url).href;},{once:true});
  return head;
}
function playerSkin(item){
  if(item.previewExample)return playerHead(item);
  const skin=el('img',{class:'px player-profile-skin',src:playerSkinUrl(playerVisualIdentity(item),96,'body'),
    alt:item.name+' Minecraft skin',width:96,height:192,loading:'lazy'});
  skin.addEventListener('error',()=>skin.replaceWith(playerHead(item)),{once:true});
  return skin;
}
function playerHero(item){
  const name=el('div',{class:'player-profile-title'},[el('p',{text:'PLAYER PROFILE'}),el('h2',{class:'t-h2',text:item.name})]);
  const badges=[item.rank,...(item.supporterRanks??[]).filter(rank=>rank!==item.rank)].filter(Boolean);
  if(badges.length)name.append(el('div',{class:'player-profile-links'},badges.map(rank=>el('span',{class:'tag tag-gold',text:rank}))));
  const guildLinks=(item.guildMemberships??[]).map(guild=>guildName(guild,'tag tag-guild'));
  if(guildLinks.length)name.append(el('div',{class:'player-profile-links'},guildLinks));
  return el('article',{class:'tip fret-lg player-profile-hero','aria-label':item.name+' profile'},[
    playerSkin(item),name,el('div',{class:'player-profile-links'},[link('guilds.html','Guilds','btn btn-gold'),
      link('market.html#owner='+encodeURIComponent(item.name),'Market stalls','btn btn-dark')])]);
}
function renderProfile(node,item,detail) {
  const capturedGuilds=detail?.guilds??[];
  const currentGuilds=item.guildsKnown&&!item.guildsPartial?item.guildMemberships:null;
  const guildMemberships=Array.isArray(currentGuilds)?currentGuilds.map(guild=>{
    const captured=capturedGuilds.find(entry=>entry.id===guild.id);
    return {...captured,...guild,banner:guild.banner??captured?.banner};
  }):detail?capturedGuilds:item.guildMemberships;
  if(detail)item={...item,rank:item.rank??detail.rank,supporterRanks:detail.supporterRanks,
    guildMemberships,guildsKnown:true,guildsPartial:false};
  node.replaceChildren(playerHero(item));
  if(item.previewExample)node.append(el('p',{text:'Simulated profile layout. Guilds, quests, achievements, bounties and duel wins here are examples.'}));
  node.append(...renderPlayerStatistics(item,detail));
  const market=section('At the market'),sections=el('div',{class:'player-profile-sections'},[guildSection(item),market]);
  node.append(sections);appendMarket(market,item,node);linkPublishedGuilds(node);
  const breakdown=playerActivityBreakdown(detail);if(breakdown)sections.append(breakdown);
  for(const [title,kind,url]of [['Guild quests','guildquests','guildquests.html'],['Bounties','bounties','bounties.html'],['Weekly duel wins','warzone','guide.html#warzone']]){
    const host=section(title);sections.append(host);appendActivity(host,item,node,kind).catch(()=>{if(node.isConnected)host.querySelector('[role="status"]').textContent='This data is unavailable.';});host.append(link(url,'View '+title.toLowerCase(),'btn btn-dark'));
  }
  const achievements=section('Achievements');sections.append(achievements);
  if(Array.isArray(detail?.advancements))achievements.append(...playerAdvancements(detail.advancements));
  if(item.achievements?.length||!Array.isArray(detail?.advancements))achievements.append(item.achievements?.length?el('ul',{class:'plain'},item.achievements.map(name=>el('li',{text:name}))):el('p',{text:item.achievementsKnown?'No completed achievements in this export.':'Personal achievement progress is unavailable.'}));
  achievements.append(link('achievements.html','Browse achievements','btn btn-dark'));
  market.append(link('market.html#owner='+encodeURIComponent(item.name),'Open market','btn btn-gold'));
  node.append(el('div',{class:'player-profile-links'},[link('leaderboards.html','Leaderboards','btn btn-dark'),link('guildquests.html','Guild quests','btn btn-dark')]));
  for(const entry of item.links??[])node.append(link(entry.url,entry.label,'btn btn-dark'));
}

export function playerProfile(node,item) {
  activeDuelRefresh?.stop();
  activeProfileRequest?.abort();
  if(item.previewExample||playerVisualIdentity(item)===item.name){
    renderProfile(node,item,null);
    return;
  }
  const controller=new AbortController();
  activeProfileRequest=controller;
  node.setAttribute('aria-busy','true');
  node.replaceChildren(playerHero(item),el('p',{role:'status',class:'exact-status',text:'Loading lifetime statistics...'}));
  fetch('/api/player-profile?'+new URLSearchParams({id:item.id}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])})
    .then(response=>response.ok?response.json():null)
    .catch(()=>null)
    .then(detail=>{
      if(controller.signal.aborted||!node.isConnected)return;
      node.removeAttribute('aria-busy');
      renderProfile(node,item,detail?.id===item.id.toLowerCase()?detail:null);
    });
}
