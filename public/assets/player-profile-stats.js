import {el} from './community-dom.js';

const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const distance=cm=>cm>=100000?number.format(cm/100000)+' km':number.format(cm/100)+' m';
const damage=tenths=>number.format(tenths/10)+' HP';
const labels={
  mined:'Blocks mined',crafted:'Items crafted',used:'Items used',broken:'Items broken',
  pickedUp:'Items picked up',dropped:'Items dropped',mobsDefeated:'Mobs defeated by type',killedBy:'Deaths by mob',
};
const groups={story:'Minecraft',adventure:'Adventure',nether:'Nether',end:'The End',husbandry:'Husbandry'};
const nameFor=key=>key.split('/').at(-1).replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toUpperCase());

function duration(minutes){
  if(!Number.isFinite(minutes))return null;
  return minutes>=60?number.format(minutes/60)+' hours':number.format(minutes)+' min';
}

function calendarDay(day){
  if(!day)return null;
  return new Date(day+'T00:00:00Z').toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'UTC'});
}

function grid(title,values){
  const cards=values.flatMap(([label,value])=>value==null?[]:[
    el('div',{class:'stat'},[el('b',{text:typeof value==='number'?number.format(value):value}),el('span',{text:label})]),
  ]);
  return cards.length?el('section',{class:'panel player-profile-stats'},[
    el('h3',{text:title}),el('div',{class:'stats player-stat-grid'},cards),
  ]):null;
}

function playtime(item,detail){
  const time=detail?.playtime;
  const active=time?.activeMinutes??(Number.isFinite(item.playtime)?item.playtime*60:null);
  return grid('Playtime and rankings',[
    ['Active playtime',duration(active)],['Total playtime',duration(time?.totalMinutes)],['AFK time',duration(time?.afkMinutes)],
    ['First joined',calendarDay(time?.firstJoined)],['Balance',item.balance],
    ['Balance leaderboard',item.balanceRank?'#'+item.balanceRank:null],
    ['Playtime leaderboard',item.playtimeRank?'#'+item.playtimeRank:null],
  ]);
}

function combat(stats){
  return stats&&grid('Combat',[
    ['Player kills',stats.playerKills],['Deaths',stats.deaths],['Mob kills',stats.mobKills],
    ['Damage dealt',damage(stats.damageDealtTenths)],['Damage taken',damage(stats.damageTakenTenths)],
  ]);
}

function activity(stats){
  return stats&&grid('Exploration and activity',[
    ['Blocks mined',stats.categories.mined.total],['Items crafted',stats.categories.crafted.total],
    ['Distance walked',distance(stats.walkedCm)],['Distance sprinted',distance(stats.sprintedCm)],
    ['Distance by elytra',distance(stats.flownCm)],['Distance swum',distance(stats.swumCm)],
    ['Villager trades',stats.villagerTrades],['Fish caught',stats.fishCaught],
    ['Animals bred',stats.animalsBred],['Raids won',stats.raidsWon],['Jumps',stats.jumps],
  ]);
}

function breakdown(stats){
  const entries=Object.entries(labels).map(([key,label])=>{
    const category=stats.categories[key];
    return el('details',{class:'player-stat-details'},[
      el('summary',{text:label+' · '+number.format(category.total)}),
      category.top.length?el('ul',{class:'player-stat-list'},category.top.map(([name,count])=>
        el('li',{},[el('span',{text:nameFor(name)}),el('strong',{text:number.format(count)})]))):el('p',{text:'No activity recorded.'}),
    ]);
  });
  return el('section',{class:'panel player-profile-section'},[el('h4',{text:'Activity breakdown'}),...entries]);
}

export function renderPlayerStatistics(item,detail){
  const stats=detail?.stats;
  const sections=[playtime(item,detail),combat(stats),activity(stats)].filter(Boolean);
  if(detail?.capturedAt)sections.unshift(el('p',{class:'player-stats-capture',text:
    'SMP statistics captured '+new Date(detail.capturedAt).toLocaleDateString('en-US',{dateStyle:'long',timeZone:'America/New_York'})+
    '. Leaderboard values can update between captures.'}));
  if(!sections.length)sections.push(el('p',{text:'Public statistics are unavailable for this player.'}));
  return sections;
}

export function playerActivityBreakdown(detail){
  return detail?.stats?breakdown(detail.stats):null;
}

export function playerAdvancements(rows){
  const content=Object.entries(groups).flatMap(([group,label])=>{
    const unlocked=rows.filter(row=>row.key.startsWith(group+'/'));
    if(!unlocked.length)return [];
    return [el('details',{class:'player-stat-details'},[
      el('summary',{text:label+' · '+number.format(unlocked.length)}),
      el('ul',{class:'player-stat-list'},unlocked.map(row=>el('li',{text:row.title??nameFor(row.key)}))),
    ])];
  });
  return [el('p',{text:number.format(rows.length)+' completed vanilla '+(rows.length===1?'advancement':'advancements')}),...content];
}
