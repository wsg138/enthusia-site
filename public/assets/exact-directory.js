import { playerSkinUrl } from './player-skin-url.js';
import { api,el,link } from './community-dom.js';
import { notice,formattedDate } from './exact-markup.js';
import { playerProfile,playerHead } from './exact-player-profile.js?v=lifetime-profile';
import { mergeMarketGuildBanners } from './guild-market-banners.js';
const kind=document.body.dataset.exactDirectory,preview=document.documentElement.hasAttribute('data-preview-root');
const status=document.querySelector('[data-directory-status]');
const templates=new Map();for(const node of document.querySelectorAll('template[data-design-template]'))templates.set(node.dataset.designTemplate+':'+node.dataset.variant,node);
const one=(selector,root=document)=>root.querySelector(selector);
let items=[],selected=null,q='',filter=kind==='bounties'?'open':'all',sort=kind==='guilds'?'level':'gold';
let limited=false,loaded=false;
function guildBanner(item,large=false){const renderer=window.EnthusiaGuildBannerRenderer;const host=el('span',{class:large?'bn lg':'bn'});if(renderer){const image=item.banner?renderer.create(item.banner,item.name+' banner'):renderer.createPlaceholder(item.name);image.style.width='100%';image.style.height='100%';image.style.border='0';host.append(image);}return host;}
function guildRoster(item){
  const memberList=names=>el('ul',{class:'plain'},names.map(name=>el('li',{class:'who',text:name})));
  const groups=item.rankGroups??[];
  const roster=groups.map(group=>el('section',{class:'guild-rank-group'},[
    el('h4',{text:group.name}),
    group.members.length?memberList(group.members):null,
  ]));
  if(!groups.length&&item.membersList?.length)roster.push(memberList(item.membersList));
  if(!item.membersList?.length)roster.push(el('p',{text:item.members===0?'No members.':'Member names are currently unavailable.'}));
  else if(item.rosterCapturedAt&&item.membersList.length<item.members)roster.push(el('p',{text:'Showing '+item.membersList.length+' of '+item.members+' public member names.'}));
  return el('details',{class:'guild-roster',open:''},[
    el('summary',{text:'Ranks and members'+(item.members==null?'':' ('+item.members.toLocaleString('en-US')+')')}),
    el('div',{class:'guild-roster-content'},roster),
  ]);
}
function guildProfile(node,item){
  node.setAttribute('aria-label',item.name+' guild profile');
  const value=v=>v===null||v===undefined?'Not available':typeof v==='number'?v.toLocaleString('en-US'):v;
  const heading=el('div',{style:'display:flex;gap:24px;flex-wrap:wrap;align-items:center'},[guildBanner(item,true),el('div',{},[el('p',{text:'GUILD PROFILE'}),el('h3',{text:item.name,style:'font-size:48px;line-height:56px;color:var(--head);overflow-wrap:anywhere'}),item.tag&&item.tag!==item.name?el('p',{text:item.tag}):null,item.description?el('p',{text:item.description}):null])]);
  const metrics=[['Level',item.level],['Prestige',item.prestige],['Seasonal ELO',item.elo??(item.eloKnown?'Unrated':null)],['Members',item.members],['Founded',item.foundedAt?formattedDate(item.foundedAt):null],['Guild bank balance',item.bankBalance],['Total guild XP',item.totalExperience],['Weekly activity score',item.activityScore]];
  const stats=el('div',{class:'stats',style:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:16px'},metrics.map(([label,number])=>el('div',{class:'stat',style:'display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-width:0;padding:16px'},[el('b',{text:value(number),style:'font-size:28px;line-height:36px'}),el('span',{text:label})])));
  const details=el('div',{},[el('p',{text:'Recruitment: '+(item.recruiting===null||item.recruiting===undefined?'Not available':item.recruiting?'Open':'Closed')}),el('p',{text:'Guild stance: '+(item.peaceful===null||item.peaceful===undefined?'Not available':item.peaceful?'Peaceful':'Hostile')})]);
  node.replaceChildren(heading,stats,details,guildRoster(item));
  if(item.rosterCapturedAt)node.append(el('p',{text:'Roster updated '+formattedDate(item.rosterCapturedAt)+'.'}));
  if(item.capturedAt)node.append(el('p',{text:'Some profile details are from the '+formattedDate(item.capturedAt)+' SMP export.'}));
  if(!item.banner)node.append(el('p',{text:'This guild’s banner design is not available yet.'}));
  for(const entry of item.links??[])node.append(link(entry.url,entry.label,'btn btn-dark'));
}
function clearTemplateBindings(node){
for(const element of [node,...node.querySelectorAll('*')])for(const attr of [...element.attributes]){
    if(attr.name==='class')element.className=attr.value.replace(/\{\{[^}]+\}\}/g,'').trim();
    if(attr.name.startsWith('data-b-')||attr.name.startsWith('data-on-'))element.removeAttribute(attr.name);
  }}
function clone(type,item){
  const template=templates.get(type+':'+(preview?item.designIndex??0:0))??templates.get(type+':0');if(!template)return null;
  const node=template.content.firstElementChild.cloneNode(true);clearTemplateBindings(node);return node;
}
function target(type){return templates.get(type+':0')?.parentElement;}
function replace(type,nodes){const parent=target(type);if(!parent)return;for(const node of [...parent.children])if(node.hasAttribute('data-rendered-record'))node.remove();for(const node of nodes){if(!node)continue;node.setAttribute('data-rendered-record','');parent.insertBefore(node,templates.get(type+':0'));}}
function hydrateProfile(node,item){
  // Preview variants are immutable, user-supplied sample presentations. API records never select
  // a variant on production pages, and no live record is merged into literal sample data.
  if(preview)return;
  if(kind==='guilds'){guildProfile(node,item);return;}
  if(kind==='players')playerProfile(node,item);
}
function choose(item){document.querySelector('[data-guild-lookup-missing]')?.remove();selected=item;const panel=clone('profile',item);if(panel){hydrateProfile(panel,item);replace('profile',[panel]);}for(const row of document.querySelectorAll('[data-record-id]'))row.setAttribute('aria-pressed',String(row.dataset.recordId===item.id));history.replaceState(null,'','#'+encodeURIComponent(item.id));}
function selectProfileLink(id){
  if(!id)return;
  const guild=items.find(item=>item.id===id)??items.find(item=>item.name.toLowerCase()===id.toLowerCase());if(guild){choose(guild);return;}
  replace('profile',[]);selected=null;
  for(const row of document.querySelectorAll('[data-record-id]'))row.setAttribute('aria-pressed','false');
  document.querySelector('[data-guild-lookup-missing]')?.remove();
  target('profile')?.before(el('p',{class:'exact-status',role:'status','data-guild-lookup-missing':'',text:'This '+(kind==='players'?'player':'guild')+' is not included in the available directory export.'}));
  history.replaceState(null,'','#'+encodeURIComponent(id));
}
function pressed(node){for(const sibling of node.parentElement.querySelectorAll('button'))sibling.setAttribute('aria-pressed',String(sibling===node));}
function directoryCount(count){
  if(kind==='guilds')return count+' of '+items.length+' guilds shown.';
  if(kind==='players')return count+' '+(count===1?'profile':'profiles')+' shown.';
  return count+' '+(count===1?'bounty':'bounties')+' shown.';
}
function draw(){
  // An unavailable or still-loading feed is not an empty directory.
  if(!loaded)return;
  let rows=items.filter(item=>item.name.toLowerCase().includes(q.toLowerCase())&&(filter==='all'||item.state===filter||(filter==='recruiting'&&item.recruiting)||(filter==='peaceful'&&item.peaceful===true)||(filter==='hostile'&&item.peaceful===false)));
  rows=rows.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):(b[sort]??-1)-(a[sort]??-1));
  if(kind==='players'&&q) {
    const name=q.toLowerCase();
    rows.sort((a,b)=>Number(b.name.toLowerCase()===name)-Number(a.name.toLowerCase()===name));
  }
  const type=kind==='players'?'picker':'row';
  if(kind==='players'&&!preview)target(type)?.classList.add('player-picker-grid');
  const visible=kind==='players'&&!preview?rows.slice(0,12):rows;
  replace(type,visible.map((item,index)=>{
    const node=clone(type,item);if(!node)return null;node.dataset.recordId=item.id;
    if(kind==='guilds'){
      const rank=one('.rk span',node);if(rank)rank.textContent=index+1;
      if(!preview){one('.nm>span',node).textContent=item.name;const rating=item.elo!=null?item.elo+' ELO':item.eloKnown?'Unrated':'ELO unavailable';one('.nm small',node).textContent='Level '+(item.level??'Not available')+' · '+(item.members??'Not available')+' members · '+rating;for(const tag of node.querySelectorAll('.tag'))tag.remove();if(item.recruiting)node.append(el('span',{class:'tag tag-good',text:'Recruiting'}));for(const banner of node.querySelectorAll('.bn'))banner.replaceWith(guildBanner(item));}
    }else if(kind==='bounties'){
      node.classList.toggle('done',item.state==='claimed');if(!preview){one('h3',node).textContent=item.name;const fields=[...node.children].filter(child=>child.tagName==='SPAN');if(fields[1])fields[1].textContent=item.gold??'Unavailable';if(fields[3])fields[3].textContent=item.description??'';if(fields[4])fields[4].textContent=item.expiresAt?formattedDate(item.expiresAt):'';const img=one('img',node);if(img)img.src=playerSkinUrl(item.name,96);}
    }else if(!preview){node.classList.add('player-picker-card');node.replaceChildren(playerHead(item,32),el('span',{text:item.name}));}
    if(kind!=='bounties'){node.setAttribute('aria-pressed',String(selected?.id===item.id));node.addEventListener('click',()=>choose(item));}return node;
  }));
  const count=one('[data-b-text="countLine"]');if(count)count.textContent=directoryCount(rows.length);
  for(const empty of document.querySelectorAll('[data-b-class*="emptyShow"],[data-b-class*="missShow"]'))empty.hidden=rows.length>0;
  if(kind==='guilds'&&rows.length&&!rows.some(item=>item.id===selected?.id))choose(rows[0]);
}
function showRosterStatus(data){
  status.hidden=false;
  status.textContent=data.guildRosterStale?'Guild rosters are showing the last successful SMP sync.':'Guild ranks and rosters sync automatically from SMP.';
}
function trackGuildRosters(initial){
  let stamp=initial.guildRosterSyncAt,inFlight=false;
  showRosterStatus(initial);
  async function refresh(){
    if(document.hidden||inFlight)return;
    inFlight=true;
    try{
      const data=await api('guilds');
      if(!data.guildRosterSyncAt||!Array.isArray(data.items))return;
      showRosterStatus(data);
      if(data.guildRosterSyncAt===stamp)return;
      stamp=data.guildRosterSyncAt;
      const disclosure=one('.guild-roster');
      const open=disclosure?.open;
      const focused=one('summary',disclosure??document)===document.activeElement;
      const current=items.find(item=>item.id===selected?.id);
      items=data.items;
      draw();
      if(current?.id===selected?.id){
        const update=items.find(item=>item.id===current.id);
        if(update)choose(update);
      }
      const updated=one('.guild-roster');
      if(updated&&open!==undefined)updated.open=open;
      if(updated&&focused)one('summary',updated)?.focus({preventScroll:true});
    }catch{ /* Keep the last successful roster visible during a connection interruption. */ }
    finally{inFlight=false;}
  }
  window.setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
}
async function start(){
  for(const empty of document.querySelectorAll('[data-b-class*="missShow"],[data-b-class*="emptyShow"]')){empty.hidden=true;if(!preview)empty.textContent="No public records match this search.";}
  if(kind==='bounties')for(const value of document.querySelectorAll('main .stats .stat>b'))value.textContent='...';
  const input=one('[data-on-change="setQ"]');input?.addEventListener('input',()=>{q=input.value.trim();draw();});
  const filters=new Map([['pickFAll','all'],['pickFRec','recruiting'],['pickFHos','hostile'],['pickFPea','peaceful'],['pickOpen','open'],['pickClaimed','claimed'],['pickAll','all']]);
  const sorts=new Map([['pickSLvl','level'],['pickSElo','elo'],['pickSMem','members'],['pickSName','name'],['pickHigh','gold'],['pickNew','date']]);
  for(const node of document.querySelectorAll('[data-on-click]')){const action=node.dataset.onClick;if(filters.has(action))node.addEventListener('click',()=>{filter=filters.get(action);pressed(node);draw();});if(sorts.has(action))node.addEventListener('click',()=>{sort=sorts.get(action);pressed(node);draw();});}
  one(kind==='guilds'?'[data-on-click="pickFAll"]':'[data-on-click="pickOpen"]')?.setAttribute('aria-pressed','true');one(kind==='guilds'?'[data-on-click="pickSLvl"]':'[data-on-click="pickHigh"]')?.setAttribute('aria-pressed','true');
  const find=one('[data-on-click="find"]');
  find?.addEventListener('click',()=>{
    if(!loaded||!q)return;
    const name=q.toLowerCase();
    const item=items.find(player=>player.name.toLowerCase()===name)??items.find(player=>player.name.toLowerCase().includes(name));
    const miss=one('[data-b-class*="missShow"]');
    if(item)choose(item);
    else miss.textContent='No public profile by that name.';
    miss.hidden=Boolean(item);
  });
  if(find)input?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();find.click();}});
  try{const data=await api(kind);if(!Array.isArray(data.items))throw new Error('Data is unavailable. Try again later.');items=data.items;limited=data.limited===true;loaded=true;
    if(kind==='guilds'&&!preview){for(const [action,key] of [['pickFRec','recruiting'],['pickFHos','peaceful'],['pickFPea','peaceful'],['pickSElo','elo']]){const control=one('[data-on-click="'+action+'"]');if(control&&!items.some(item=>item[key]!==null&&item[key]!==undefined)){control.disabled=true;control.title='Server data for this filter is not available yet.';}}for(const live of document.querySelectorAll('main .live'))if(data.guildCapturedAt)live.parentElement.textContent='SMP guild directory';else if(limited)live.parentElement.textContent='Limited server export';}
    if(kind==='players'&&!preview){const picker=target('picker');picker?.setAttribute('aria-label','Public profiles');picker?.before(el('p',{text:'Search '+items.filter(item=>!item.previewExample).length.toLocaleString('en-US')+' public profiles. Up to 12 matching names are shown.'}));}
    const requestedId=decodeURIComponent(location.hash.slice(1));
    draw();if(kind==='players'&&items.length&&!requestedId)choose(items[0]);
    if(kind==='bounties'){const open=items.filter(v=>v.state==='open'),amountsKnown=open.every(item=>item.gold!==null&&item.gold!==undefined);const values=[open.length,amountsKnown?open.reduce((sum,item)=>sum+item.gold,0).toLocaleString('en-US'):'Unavailable',amountsKnown?Math.max(0,...open.map(item=>item.gold)).toLocaleString('en-US'):'Unavailable',preview?items.filter(v=>v.state==='claimed').length:'Unavailable'];document.querySelectorAll('main .stats .stat>b').forEach((node,i)=>node.textContent=values[i]??'Unavailable');}
    if(kind==='bounties'&&!preview){const live=one('main .live');if(live)live.parentElement.textContent=data.capturedSnapshot?'Captured server snapshot':data.stale?'Outdated server export':data.limited?'Partial server export':'Server export';}
    if(kind==='guilds'&&data.guildCapturedAt&&(data.limited||data.stale)){status.hidden=false;status.textContent='Guild profile details from the '+formattedDate(data.guildCapturedAt)+' SMP export.'+(data.limited&&!data.stale?' Available leaderboard stats update live.':'');}
    else if(data.limited||data.stale){status.hidden=false;status.textContent=data.limited?(kind==='players'?(data.rosterCapturedAt?'Profiles include the SMP player roster. Leaderboard stats are available for some players.':'Public profiles from a partial leaderboard export.'):kind==='bounties'?'Public bounty export; coverage may be partial.':'Public guild export. Membership and recruitment details may be incomplete.')+(data.stale?(kind==='players'?' Leaderboard stats are stale.':' The export is stale.'):''):'The last server export is stale.';}
    if(kind==='guilds'||kind==='players'){selectProfileLink(requestedId);window.addEventListener('hashchange',()=>selectProfileLink(decodeURIComponent(location.hash.slice(1))));}
    if(kind==='guilds'&&!preview&&data.guildRosterSyncAt)trackGuildRosters(data);
    if(kind==='guilds'&&!preview&&items.some(item=>!item.banner)){
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);
      fetch('https://market-api.enthusia.info/v1/market',{headers:{Accept:'application/json'},credentials:'omit',signal:controller.signal})
        .then(response=>{if(!response.ok)throw new Error('market_unavailable');return response.json();})
        .then(snapshot=>{items=mergeMarketGuildBanners(items,snapshot);draw();if(selected){const current=items.find(item=>item.id===selected.id);if(current)choose(current);}})
        .catch(()=>{}).finally(()=>clearTimeout(timeout));
    }


  }catch(error){loaded=false;status.hidden=false;status.textContent=kind==='bounties'?'Bounty data is unavailable. Try again later.':error.message;for(const live of document.querySelectorAll('main .live'))live.parentElement.hidden=true;if(kind==='bounties')for(const node of document.querySelectorAll('main .stats .stat>b'))node.textContent='Unavailable';}
}
start().catch(error=>notice(error.message));
