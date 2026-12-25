import {marketWeekKey} from '../../../public/assets/market/eastern-week.js';

function positive(value){
  return Number.isSafeInteger(value) && value>0;
}
function itemKey(key){
  return typeof key==='string' && /^[a-z0-9_]{1,80}$/.test(key);
}
function validatePeriod(week,stall,current){
  if(typeof week!=='string'||week!==marketWeekKey(week)||week>=current)throw new Error('invalid_card_week');
  if(typeof stall!=='string'||!/^stall[0-9]{1,6}$/.test(stall))throw new Error('invalid_card_stall');
}
function validateTotals(quantity,gold,buyers){
  if(!positive(quantity)||!positive(gold))throw new Error('invalid_card_totals');
  if(buyers!==null && (!positive(buyers)||buyers>quantity))throw new Error('invalid_card_buyers');
}
function projectCard({week,stall,quantity,gold,buyers,best},current){
  validatePeriod(week,stall,current);
  validateTotals(quantity,gold,buyers);
  if(!Array.isArray(best)||!best.length||best.length>3||!best.every(itemKey))throw new Error('invalid_card_items');
  return {week,stall,quantity,gold,buyers,best};
}
export function projectMarketCards({generatedAt,items}){
  const time=Date.parse(generatedAt);
  if(!Number.isFinite(time)||time>Date.now()+60000)throw new Error('invalid_card_date');
  if(!Array.isArray(items)||!items.length||items.length>12)throw new Error('invalid_cards');
  const current=marketWeekKey(new Date(time));
  const cards=items.map(row=>projectCard(row,current));
  if(new Set(cards.map(row=>row.week)).size!==cards.length)throw new Error('duplicate_card');
  return {schemaVersion:1,generatedAt:new Date(time).toISOString(),items:cards};
}
