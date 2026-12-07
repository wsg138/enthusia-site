export function rawGoldUnitPrice(shop){
  if(!isRawGoldListing(shop))return null;
  if(Object.values(shop.sellItem?.metadata??{}).some(value=>Array.isArray(value)?value.length>0:value!=null&&value!==''))return null;
  return shop.costAmount/shop.sellAmount;
}

function isRawGoldListing(shop){
  return shop?.direction==='SELL'&&shop.costItem?.material==='RAW_GOLD'
    &&Number.isFinite(shop.sellAmount)&&shop.sellAmount>0&&Number.isFinite(shop.costAmount)&&shop.costAmount>0;
}
export function priceVerdict(shop,average){
  const unit=rawGoldUnitPrice(shop);if(unit===null||!Number.isFinite(average)||average<=0)return null;
  const p=(unit/average-1)*100,kind=p<=-5?'cheap':p>=5?'pricey':'fair';
  return {p,kind,label:kind==='cheap'?'Cheap':kind==='pricey'?'Pricey':'Fair price'};
}

export function describeMapPrices(shops,verdictFor){
  const listings=shops.filter(isRawGoldListing);
  if(!listings.length)return {bucket:'none',label:'',line:shops.length?'No raw-gold sale listings':'No shops listed'};
  const available=listings.filter(shop=>shop.stockCount==null||shop.stockCount>0);
  if(!available.length)return {bucket:'none',label:'',line:'Raw-gold listings are sold out'};
  let best;
  for(const shop of available){
    const verdict=verdictFor(shop);
    if(verdict&&(!best||verdict.p<best.verdict.p))best={shop,verdict};
  }
  const shop=best?.shop??available[0];
  const item=shop.sellItem?.displayName||shop.sellItem?.material?.toLowerCase().replace(/_/g,' ')||'item';
  const offer=`${shop.sellAmount} × ${item} for ${shop.costAmount} raw gold`;
  if(!best)return {bucket:'listed',label:String(available.length),line:offer+' · No matching sales average'};
  const change=Math.round(best.verdict.p*10)/10;
  const label=(change>0?'+':'')+change.toFixed(1)+'%';
  return {bucket:best.verdict.kind,label,line:offer+' · '+label+' vs. the 30-day average'};
}
