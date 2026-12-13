import { connectOwnerLinks } from './deep-link.js?v=profile-links';
import { priceVerdict,describeMapPrices } from './exact-prices.js?v=map-prices';
import { findMarketItem } from './exact-items.js';
import { api,el } from '../community-dom.js?v=stall-hall';
import { marketHistoryModel,applyMarketHistory,marketMovers,marketMoverField,marketHall,historyPosition,nearestHistoryIndex,previousMarketWinner,marketWeeklyFeature,marketStallId,marketStallLabel } from './history-model.js?v=stall-hall';
import { drawMarketShareCard } from './share-card.js';
import { drawHistoryChart } from './history-chart.js';
import { marketDayKey,marketWeekKey,marketWeekStart } from './eastern-week.js?v=market-periods';
const preview=document.documentElement.hasAttribute('data-preview-root');
if (!preview && window.EnthusiaMarketMap) connectOwnerLinks(window.EnthusiaMarketMap, window);
window.EnthusiaMarketDesignApi=api;
window.EnthusiaMarketPriceVerdict=priceVerdict;
window.EnthusiaMarketDescribePrices=describeMapPrices;
window.EnthusiaMarketFindItem=findMarketItem;
window.EnthusiaMarketHistory={marketMovers,marketMoverField,marketHall,historyPosition,nearestHistoryIndex,previousMarketWinner,marketWeeklyFeature,marketStallId,marketStallLabel,marketDayKey,marketWeekKey,marketWeekStart};
window.EnthusiaMarketDrawShareCard=drawMarketShareCard;
window.EnthusiaMarketDrawHistoryChart=drawHistoryChart;
function week(offset=0){return marketWeekKey(new Date(),offset);}
function optionalMarketFeed(id,view){
  if(!document.getElementById(id))return null;
  return api('insights?view='+view,{signal:AbortSignal.timeout(5000)}).catch(()=>null);
}
async function loadHistory(item){
  if(item.loading||item.loaded)return;item.loading=true;
  try{
    const data=await api('insights?item='+encodeURIComponent(item.key));
    applyMarketHistory(item,data.history);window.EnthusiaMarketDesignRefresh();
  }catch(error){window.EnthusiaMarketDesignHistoryError?.(item,error.message);}
  finally{item.loading=false;}
}
function installLiveLoaders(){
  window.EnthusiaMarketDesignLoadLeaderboard=(period,date,mode)=>{
    const params=new URLSearchParams({view:'leaderboard',period,mode});
    if(date)params.set('date',date);
    return api('insights?'+params);
  };
  window.EnthusiaMarketDesignLoadHistory=loadHistory;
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
      const [current,previous,weeklyAward,weeklyHall]=await Promise.all([
        api('insights'),api('insights?week='+week(-1)),
        optionalMarketFeed('mi-winner','stall-week'),optionalMarketFeed('mi-hall','stall-hall')
      ]);
      model=marketHistoryModel(current,previous);
      model.weeklyAward=weeklyAward;
      model.weeklyHall=weeklyHall;
      installLiveLoaders();
      for(const label of document.querySelectorAll('.mi-head .h7'))label.textContent='30d change';
      for(const label of document.querySelectorAll('.mi-head .hs'))label.textContent='Recorded days';
      const notes=document.querySelectorAll('#price-tracker .mi-note');
      for(const note of notes)note.textContent='Material averages from completed SELL transactions. Item variants and historical stall or guild ownership may be unavailable.';
      const legacyNote=document.querySelector('#price-tracker>p:last-child');
      if(legacyNote?.textContent.includes('Stand-in numbers'))legacyNote.textContent='Recorded sales only. Missing history stays unavailable.';
    }
    window.EnthusiaMarketDesignModel=model;
    // Standings may omit banners; join only public guild profiles, without blocking sales data.
    const guilds=await api('guilds').catch(()=>({items:[]}));
    model.guildBanners=new Map(guilds.items.filter(guild=>guild.banner).map(guild=>[guild.name.toLowerCase(),guild.banner]));
    const script=document.createElement('script');const view=new URL('./exact-view.js',import.meta.url);view.searchParams.set('v','inventory-26');script.src=view.href;document.body.append(script);
  }catch(error){for(const id of ['mi-strip','mi-winner','mi-week','mi-rows','mi-detail'])document.getElementById(id)?.replaceChildren(el('p',{class:'mi-empty',role:'status',text:error.message}));}
}
start();
