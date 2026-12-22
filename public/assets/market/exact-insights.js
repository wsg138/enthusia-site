import { connectOwnerLinks } from './deep-link.js?v=profile-links';
import { priceVerdict,describeMapPrices } from './exact-prices.js?v=map-prices';
import { findMarketItem } from './exact-items.js';
import { api,el } from '../community-dom.js?v=compact-market';
import { marketPage,marketHistoryModel,applyMarketHistory,marketMovers,marketMoverField,marketHall,historyPosition,nearestHistoryIndex,previousMarketWinner,marketWeeklyFeature,marketStallId,marketStallLabel } from './history-model.js?v=compact-market';
import { drawMarketShareCard,weeklyCard } from './share-card.js?v=card-logo';
import { drawHistoryChart } from './history-chart.js';
import { marketDayKey,marketWeekKey,marketWeekStart } from './eastern-week.js?v=market-periods';
const preview=document.documentElement.hasAttribute('data-preview-root');
if (!preview && window.EnthusiaMarketMap) connectOwnerLinks(window.EnthusiaMarketMap, window);
window.EnthusiaMarketDesignApi=api;
window.EnthusiaMarketPriceVerdict=priceVerdict;
window.EnthusiaMarketDescribePrices=describeMapPrices;
window.EnthusiaMarketFindItem=findMarketItem;
window.EnthusiaMarketHistory={marketPage,marketMovers,marketMoverField,marketHall,historyPosition,nearestHistoryIndex,previousMarketWinner,marketWeeklyFeature,marketStallId,marketStallLabel,marketDayKey,marketWeekKey,marketWeekStart};
window.EnthusiaMarketWeeklyCard=weeklyCard;
window.EnthusiaMarketDrawShareCard=drawMarketShareCard;
window.EnthusiaMarketDrawHistoryChart=drawHistoryChart;
function optionalMarketFeed(id,view){
  if(!document.getElementById(id))return null;
  return api('insights?view='+view,{signal:AbortSignal.timeout(5000)}).catch(()=>null);
}
async function loadHistory(item){
  if(item.loading||item.loaded)return;item.loading=true;
  try{
    const data=await api('insights?view=history&item='+encodeURIComponent(item.key));
    applyMarketHistory(item,data.history);window.EnthusiaMarketDesignRefresh(item);
  }catch(error){window.EnthusiaMarketDesignHistoryError?.(item,error.message);}
  finally{item.loading=false;}
}
function installLiveLoaders(current){
  window.EnthusiaMarketDesignLoadLeaderboard=(period,date,mode)=>{
    return loadRanking(period,date,mode);
  };
  window.EnthusiaMarketDesignLoadHistory=loadHistory;

  let initial=current;
  async function loadRanking(period,date,mode){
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
  }
}
async function loadGuildBanners() {
  const { items } = await api('guilds', { signal: AbortSignal.timeout(5000) });
  const banners = new Map();
  for (const guild of items) {
    if (guild?.banner && typeof guild.name === 'string') banners.set(guild.name.toLowerCase(), guild.banner);
  }
  return banners;
}

function guildBannerLookup() {
  let directory;
  return async name => {
    directory ??= loadGuildBanners().catch(() => {
      directory = undefined;
      return new Map();
    });
    return (await directory).get(name.toLowerCase());
  };
}

async function start(){
  try{
    let model;
    if(preview){
      model=await api('market-design');model.preview=true;
      // Explicit sample-only mode exercises the production stall-ID presentation.
      if(new URL(location.href).searchParams.get('market-integrity-demo')==='1'){
        const now=marketWeekKey(new Date()),last=marketWeekKey(now,-1);
        model.currentWeek=marketWeekStart(now).toISOString();model.weeks=[now,last];
        model.winners=[{...model.winners[0],name:'stall1',stall:'stall1',week:last,best:[]}];
        model.live=[{...model.live[0],name:'stall2',stall:'stall2'}];
        model.boards={'-1':model.winners};model.stallTotals={stall1:18420,stall2:9860};
        model.coverageComplete=new URL(location.href).searchParams.get('coverage')!=='partial'; // Sample-only state toggle.
        model.weeklyAward=model.coverageComplete ? {week:last,coverageComplete:true,winner:model.winners[0]} : null;
        model.preview=false;
      }
    }
    else {
      const [current,weeklyAward,weeklyHall]=await Promise.all([
        api('insights'),
        optionalMarketFeed('mi-winner','stall-week'),optionalMarketFeed('mi-hall','stall-hall')
      ]);
      model=marketHistoryModel(current,{
        cards:weeklyHall?.cards,
        leaders:current.previousLeaders??[],
        hallOfFame:current.hallOfFame.filter(row=>row.week<current.week.slice(0,10)),
      });
      if(current.stale)document.getElementById('mi-title')?.after(el('p',{role:'status',text:'Showing sales and prices saved on '+new Date(current.asOf).toLocaleString()+'.'}));
      model.weeklyAward=weeklyAward;
      model.weeklyHall=weeklyHall;
      installLiveLoaders(current);
      for(const label of document.querySelectorAll('.mi-head .h7'))label.textContent='30d change';
      for(const label of document.querySelectorAll('.mi-head .hs'))label.textContent='Recorded days';
      const notes=document.querySelectorAll('#price-tracker .mi-note');
      for(const note of notes)note.textContent='Material averages from completed SELL transactions. Item variants and historical stall or guild ownership may be unavailable.';
    }
    window.EnthusiaMarketDesignModel=model;
    model.guildBanner = guildBannerLookup();
    const script=document.createElement('script');const view=new URL('./exact-view.js',import.meta.url);view.searchParams.set('v','refresh-sales');script.src=view.href;document.body.append(script);
  }catch(error){for(const id of ['mi-strip','mi-winner','mi-week','mi-rows','mi-detail'])document.getElementById(id)?.replaceChildren(el('p',{class:'mi-empty',role:'status',text:error.message}));}
}
start();
