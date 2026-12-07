import test from 'node:test';
import assert from 'node:assert/strict';
import { rawGoldUnitPrice,priceVerdict,describeMapPrices } from '../public/assets/market/exact-prices.js';
const shop={direction:'SELL',sellAmount:4,costAmount:2,costItem:{material:'RAW_GOLD'},sellItem:{material:'STONE',metadata:{}}};
test('design price badges compare raw gold unit costs with recorded prices',()=>{
  assert.equal(rawGoldUnitPrice(shop),.5);assert.equal(priceVerdict(shop,1).kind,'cheap');assert.equal(priceVerdict(shop,.25).kind,'pricey');assert.equal(priceVerdict(shop,.5).kind,'fair');
});
test('empty metadata in live item exports still allows price comparisons',()=>{
  const metadata={customName:null,enchantments:[],storedEnchantments:[],potion:null,armorTrim:null,
    smithingTemplate:null,writtenBook:null,shulkerColor:null,container:null};
  assert.equal(priceVerdict({...shop,sellItem:{...shop.sellItem,metadata}},.5)?.kind,'fair');
});
test('other currencies, buying shops, decorated items and invalid quantities remain incomparable',()=>{
  for(const value of [{...shop,costItem:{material:'GOLD_INGOT'}},{...shop,direction:'BUY'},{...shop,sellAmount:0},{...shop,sellItem:{metadata:{name:'Special'}}}])assert.equal(priceVerdict(value,1),null);
});
test('the price layer distinguishes empty, sold-out, listed and comparable offers',()=>{
  const compare=offer=>priceVerdict(offer,1);
  assert.equal(describeMapPrices([],compare).line,'No shops listed');
  assert.equal(describeMapPrices([{...shop,stockCount:0}],compare).line,'Raw-gold listings are sold out');
  assert.deepEqual(describeMapPrices([shop],()=>null),{bucket:'listed',label:'1',line:'4 × stone for 2 raw gold · No matching sales average'});
  assert.deepEqual(describeMapPrices([{...shop,costAmount:1,stockCount:0},shop],compare),
    {bucket:'cheap',label:'-50.0%',line:'4 × stone for 2 raw gold · -50.0% vs. the 30-day average'});
});
