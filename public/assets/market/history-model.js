const DAY=86400000;
export function marketStallId(value,knownIds) {
  return typeof value==='string'&&knownIds.has(value)?value:'';
}
export function marketStallLabel(value) {
  const match=typeof value==='string'&&/^stall(\d+)$/i.exec(value);
  return match?'Stall '+match[1]:value;
}
export function saleItemName(key){return key.replace(/^minecraft:/,'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());}
function weeklyStats(cards,week,winner){
  const card=cards?.find(value=>value.week===week && value.stall===winner.name);
  if(!card || card.quantity!==winner.quantity || card.gold!==winner.gold)return {};
  return {buyers:card.buyers,best:card.best.map(key=>[saleItemName(key)])};
}
export function marketHistoryModel(current,previous) {
  const row=value=>({...value,stall:value.name,sales:value.quantity,best:[]});
  return {weeks:current.weeks,currentWeek:current.week,coverageComplete:current.coverageComplete===true,
    winners:previous.hallOfFame.map(record=>({...row(record.winner),...weeklyStats(previous.cards,record.week,record.winner),week:record.week})),
    live:current.leaders.map(row),items:current.prices.map(value=>({key:value.item,
      name:saleItemName(value.item),price:value.price,sales:value.quantity,days:[],recordedDays:value.recordedDays,
      price24h:value.price24h,d1:value.change24h??null,d7:value.change,lo:value.price,hi:value.price,mean:value.price})),
    boards:{'-1':previous.leaders.map(row)},
    stallTotals:Object.fromEntries(current.stallTotals.filter(value=>value.stall).map(value=>[value.stall,value.gold]))};
}
export function applyMarketHistory(item,rows) {
  item.days=rows.map(value=>({day:value.day,avg:value.price,lo:value.price,hi:value.price}));
  item.loaded=true;
  if(rows.length){item.lo=Math.min(...rows.map(value=>value.price));item.hi=Math.max(...rows.map(value=>value.price));}
}
export function marketMoverField(items) {
  const monthly=items.some(item=>Number.isFinite(item.d7));
  return !monthly && items.some(item=>Number.isFinite(item.d1)) ? 'd1' : 'd7';
}
export function marketMovers(items,direction,field='d7') {
  const sign=direction==='up'?1:-1;
  return items.filter(item=>Number.isFinite(item[field]) && sign*item[field]>.05)
    .sort((a,b)=>sign*(b[field]-a[field]));
}
export function historyPosition(days,index,end) {
  const stamp=Date.parse(days[index]?.day);
  if(!Number.isFinite(stamp)||!Number.isFinite(end))return index/Math.max(1,days.length-1);
  return Math.max(0,Math.min(1,(stamp-(end-30*DAY))/(30*DAY)));
}
export function nearestHistoryIndex(days,position,end) {
  let best=0,distance=Infinity;
  for(let index=0;index<days.length;index++){
    const delta=Math.abs(historyPosition(days,index,end)-position);
    if(delta<distance){best=index;distance=delta;}
  }
  return best;
}
function previousWeek(model) {
  return new Date(Date.parse(model.currentWeek)-7*DAY).toISOString().slice(0,10);
}
export function previousMarketWinner(model) {
  if(model.preview)return model.winners[0];
  return model.winners.find(winner=>winner.week===previousWeek(model));
}
export function marketWeeklyFeature(model, award) {
  const verified=award?.coverageComplete===true && award.week===previousWeek(model);
  if(verified && award.winner)return {kind:'winner',stall:award.winner};
  const leader=model.live.find(stall=>stall.name);
  if(leader)return {kind:'leading',stall:leader};
  const recorded=verified ? null : previousMarketWinner(model);
  return recorded ? {kind:'recorded',stall:recorded} : {kind:'empty'};
}

export function marketHall(model, reviewed) {
  const lastWeek=previousWeek(model);
  const awards=reviewed.filter(row=>row.week<=lastWeek);
  const award=model.weeklyAward;
  if(award?.coverageComplete && award.week===lastWeek && !awards.some(row=>row.week===lastWeek && row.category==='player')){
    awards.push({...award.winner,week:lastWeek,category:'player'});
  }
  const confirmed=awards.filter(row=>row.name).map(row=>({...row,confirmed:true}));
  const awardedWeeks=new Set(awards.filter(row=>row.category==='player').map(row=>row.week));
  const recorded=model.winners.filter(row=>row.week<=lastWeek && !awardedWeeks.has(row.week))
    .map(row=>({...row,category:'player',confirmed:false}));
  return [...confirmed,...recorded].sort((a,b)=>b.week.localeCompare(a.week) || b.category.localeCompare(a.category));
}

export function marketPage(total,size,index){
  const last=Math.max(0,total-1);
  const start=Math.floor(Math.max(0,Math.min(index,last))/size)*size;
  return {start,end:Math.min(total,start+size)};
}

export function marketRankingLoader(current,api,marketWeekKey){
  let initial=current;
  return async function loadRanking(period,date,mode){
    const snapshot=initial;
    initial=null;
    const options={cache:'no-store',signal:AbortSignal.timeout(15000)};
    if(period==='week' && mode==='stall' && date===marketWeekKey()){
      const data=snapshot?.week?.slice(0,10)===date ? snapshot : await api('insights',options);
      if(data.week.slice(0,10)===date)return {...data,period,mode,coverageComplete:false};
    }
    const params=new URLSearchParams({view:'leaderboard',period,mode});
    if(date)params.set('date',date);
    return api('insights?'+params,options);
  };
}
