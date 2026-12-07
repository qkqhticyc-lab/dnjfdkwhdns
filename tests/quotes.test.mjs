import test from 'node:test';import assert from 'node:assert/strict';
import{chartAxisPrice,chartAxisPrices,chartPriceSummary,normalizeChartQuote}from'../chart-price.mjs';
import {INDICATORS,normalizeHistory,indicatorFromHistory,chartSymbols,collectStockChart,collectIndicators} from '../quotes-core.mjs';
const history=(symbol,close=[4.7,4.9,5,4.94])=>({chart:{result:[{meta:{symbol,exchangeTimezoneName:'America/New_York'},timestamp:['20260730','20260930','20261029','20261030'].map(d=>Date.parse(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6)+'T15:00:00Z')/1000),indicators:{quote:[{open:[...close],high:[...close],low:[...close],close:[...close],volume:[null,0,100,200]}]}}]}});
test('chart header uses the official quote comparison instead of a different historical daily-price basis',()=>{
 const identity={market:'KR',symbol:'005930',providerSymbol:'005930',currency:'KRW'},raw={reutersCode:'005930',itemCode:'005930',stockExchangeType:{nationCode:'KOR'},closePrice:'230,000',fluctuationsRatio:'2.22',compareToPreviousPrice:{code:'2'},localTradedAt:'2026-11-02T20:20:20+09:00'};
 const quote=normalizeChartQuote(raw,identity,new Date('2026-11-03T00:00:00Z')),sample={...identity,quote,bars:[{date:'2026-10-30',close:220500},{date:'2026-11-02',close:230000}]};
 const up=chartPriceSummary(sample);assert.equal(up.direction,'up');assert.equal(up.percent,2.22);assert.equal(up.price,230000);assert.equal(up.priceDate,raw.localTradedAt);assert.equal(chartPriceSummary({...sample,quote:{...quote,changePercent:-5}}).direction,'down');assert.equal(chartPriceSummary({...sample,quote:{...quote,changePercent:0}}).direction,'flat');
 for(const q of[undefined,{...quote,status:'unavailable'},{...quote,currency:'USD'},{...quote,symbol:'000660'}])assert.equal(chartPriceSummary({...sample,quote:q}).percent,null);
 assert.equal(chartPriceSummary({bars:[]}),null);assert.equal(normalizeChartQuote({...raw,fluctuationsRatio:null},identity).changePercent,null);assert.equal(normalizeChartQuote({...raw,fluctuationsRatio:'1.23',compareToPreviousPrice:{code:'5'}},identity).changePercent,-1.23);assert.throws(()=>normalizeChartQuote({...raw,itemCode:'000660'},identity),/identity/);assert.throws(()=>normalizeChartQuote({...raw,closePrice:0},identity),/Invalid/);
});
test('axis quote distinguishes the official comparison, regular close and completed bar fallback',()=>{
 const identity={market:'KR',symbol:'005930',currency:'KRW'},asOf='2026-11-02T06:30:00Z';
 const quote={...identity,status:'ok',price:230000,changePercent:2.22,asOf};
 const lastClose={price:229000,at:'2026-11-02'};
 const bars=[{date:lastClose.at,close:lastClose.price},{date:'2026-11-03',close:231000,provisional:true}];
 const data={...identity,quote,bars};
 assert.equal(chartAxisPrice(data).price,230000);
 assert.equal(chartAxisPrice(data).direction,'up');
 assert.deepEqual(chartAxisPrice(data).lastClose,lastClose);
 const regularClose={...quote,price:229500,changePercent:-.1,sessionDate:lastClose.at};
 const closed=chartAxisPrice({...data,regularClose,extendedSession:{price:234000}});
 assert.deepEqual([closed.source,closed.price,closed.direction],['regular-close',229500,'down']);
 const fallback=chartAxisPrice({...data,quote:null,frameInfo:{status:'stale'}});
 assert.deepEqual([fallback.source,fallback.price,fallback.direction,fallback.stale],['bar-close',229000,'unknown',true]);
 assert.equal(chartAxisPrice({...data,quote:null,bars:bars.slice(1)}),null);
});
test('requested twelve indicators retain exact order, yield percent/bp and commodity units',()=>{
 assert.deepEqual(INDICATORS.map(i=>i.id),['us10y','kospi','kosdaq','nasdaq','dow','sp500','vix','wti','brent','gold','silver','copper']);const h=normalizeHistory(history('^TNX'),'^TNX'),i=indicatorFromHistory(INDICATORS[0],h);assert.equal(i.price,4.94);assert.ok(Math.abs(i.bp+6)<1e-10);assert.ok(Math.abs(i.changePercent+1.2)<1e-10);assert.equal(i.unit,'%');assert.equal(i.periods[1].label,'1개월');assert.equal(INDICATORS.at(-1).unit,'USD/파운드');
});
test('history identity, local date, absent OHLC/volume, and valid zero volume are distinct',()=>{
 const raw=history('AAPL',[100,102,103,101]);raw.chart.result[0].indicators.quote[0].high[2]=null;const h=normalizeHistory(raw,'AAPL');assert.equal(h.bars[0].date,'2026-07-30');assert.equal(h.bars[0].volume,null);assert.equal(h.bars[1].volume,0);assert.equal(h.bars[2].open,null);assert.equal(h.bars[2].close,103);assert.throws(()=>normalizeHistory(raw,'MSFT'),/identity/);
});
test('chart inputs preserve leading zeros and separate Korean exchanges and share classes',()=>{
 assert.deepEqual(chartSymbols('KR','005930','코스피'),['005930.KS']);assert.deepEqual(chartSymbols('KR','247540','코스닥'),['247540.KQ']);assert.deepEqual(chartSymbols('US','BRK.B'),['BRK-B']);assert.deepEqual(chartSymbols('HK','00700'),['0700.HK']);assert.deepEqual(chartSymbols('JP','164A'),['164A.T']);assert.throws(()=>chartSymbols('US','../../secret'));
});
test('Naver chart uses exact country/code identity, actual daily OHLCV and correct HK counter currency',async()=>{
 const fetcher=async url=>({ok:true,json:async()=>url.includes('autocomplete')?{result:{items:[{category:'stock',nationCode:'HKG',code:'80700',reutersCode:'80700.HK',name:'텐센트 (CNY)',typeName:'홍콩 거래소'}]}}:[{localDate:'20261029',openPrice:340,highPrice:360,lowPrice:330,closePrice:350,accumulatedTradingVolume:0},{localDate:'20261030',openPrice:350,highPrice:355,lowPrice:335,closePrice:340,accumulatedTradingVolume:1200}]});
 const d=await collectStockChart({market:'HK',symbol:'80700',currency:'CNY'},fetcher);assert.equal(d.currency,'CNY');assert.equal(d.providerSymbol,'80700.HK');assert.equal(d.bars[0].date,'2026-10-29');assert.equal(d.bars[0].volume,0);assert.equal(d.bars[1].volume,1200);assert.equal(d.bars[1].open,350);await assert.rejects(collectStockChart({market:'HK',symbol:'80700',currency:'HKD'},fetcher),/Currency/);await assert.rejects(collectStockChart({market:'US',symbol:'80700'},fetcher),/Invalid/);
});
test('an unavailable source yields missing cards, never zero quotes',async()=>{const d=await collectIndicators(async()=>({ok:false,status:503}));assert.equal(d.items.length,12);assert.ok(d.items.every(i=>i.status==='unavailable'&&i.price===undefined));});
test('US premarket appears separately only within the active New York session',()=>{
 const identity={market:'US',symbol:'QQQ',currency:'USD'},asOf='2026-11-30T13:00:00Z',now=new Date('2026-11-30T13:10:00Z');
 const regularClose={...identity,status:'ok',sessionDate:'2026-11-27',asOf:'2026-11-27T18:00:00Z',price:480};
 const extendedSession={...identity,status:'ok',session:'pre',state:'open',price:484,changePercent:.83,asOf,sessionDate:'2026-11-30'};
 const data={...identity,regularClose,extendedSession,bars:[{date:'2026-11-27',close:480}]};
 const prices=(d=data,t=now)=>chartAxisPrices(d,t).map(({source,price,direction,stale})=>[source,price,direction,stale]);
 assert.deepEqual(prices(),[['regular-close',480,'unknown',false],['premarket',484,'up',false]]);
 assert.deepEqual(prices({...data,regularClose:null,quote:{...extendedSession}},now),
  [['bar-close',480,'unknown',false],['premarket',484,'up',false]]);
 assert.deepEqual(prices({...data,extendedSession:{...extendedSession,status:'stale'}}).at(-1),['premarket',484,'up',true]);
 for(const clock of ['2026-11-30T08:59:00Z','2026-11-30T14:30:00Z','2026-12-01T13:10:00Z'])
  assert.equal(prices(data,new Date(clock)).length,1);
 for(const overrides of [{symbol:'SPY'},{market:'KR'},{session:'post'},{state:'previous'},{status:'unavailable'},
  {asOf:'2026-11-27T13:00:00Z'},{asOf:'2026-11-30T08:59:00Z'}])
  assert.equal(prices({...data,extendedSession:{...extendedSession,...overrides}}).length,1);
 const summer={...data,extendedSession:{...extendedSession,asOf:'2026-07-13T08:04:00Z',sessionDate:'2026-07-13'}};
 assert.equal(prices(summer,new Date('2026-07-13T08:05:00Z')).at(-1)[0],'premarket');
});
