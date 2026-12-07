import assert from 'node:assert/strict';
import test from 'node:test';
import {analyzeAuction,auctionAt,auctionMetrics,auctionOutcomes} from '../chart-auction-core.mjs';
import {aggregateIntradaySeries,chartSeriesSymbols,parseIntradaySource,parseKrxFiveMinute,decodeSeries,NQ_CHART} from '../intraday-feed.mjs';
import {chartInstrument,findChartInstruments} from '../chart-instruments.mjs';
import {splitAuctionZones,structureStatus} from '../chart-auction.js';

test('auction shading partitions partial, contained and identical zones without altering detected ranges',()=>{
  const support={lower:26786.45,upper:26851.55,startAt:'2026-12-04T12:00:00Z'};
  const resistance={lower:26822.20,upper:26873.55,startAt:'2026-12-04T13:00:00Z'};
  const partial=splitAuctionZones(support,resistance);
  assert.deepEqual(partial,{support:[{...support,upper:26822.20}],resistance:[{...resistance,lower:26851.55}],
    mixed:{lower:26822.20,upper:26851.55,startAt:resistance.startAt}});
  const outer={lower:97,upper:106},inner={lower:99,upper:102};
  for(const [first,second,key] of [[outer,inner,'support'],[inner,outer,'resistance']]){
    const zones=splitAuctionZones(first,second);
    assert.deepEqual(zones[key],[{lower:97,upper:99},{lower:102,upper:106}]);
    assert.deepEqual(zones[key==='support'?'resistance':'support'],[]);
    assert.deepEqual([zones.mixed.lower,zones.mixed.upper],[99,102]);
  }
  const identical=splitAuctionZones(inner,inner);
  assert.deepEqual([identical.support,identical.resistance],[[],[]]);
  assert.deepEqual([identical.mixed.lower,identical.mixed.upper],[99,102]);
  assert.equal(support.upper,26851.55);
  assert.equal(resistance.lower,26822.20);
  for(const other of [{lower:102,upper:103},{lower:103,upper:104},null])
    assert.deepEqual(splitAuctionZones(inner,other),{support:[inner],resistance:other?[other]:[],mixed:null});
});

test('event readout keeps the structural trend and pending versus confirmed states separate',()=>{
  const state={trend:'flat',current:{type:'bearTrap',side:'up',state:'candidate'}};
  assert.deepEqual(structureStatus(state),{structure:'횡보',event:{name:'베어트랩',status:'후속 마감 대기',brief:'베어트랩 후보'}});
  assert.equal(structureStatus({...state,current:{...state.current,state:'confirmed'}}).event.status,'마감 확인');
  assert.equal(structureStatus({trend:'transition',provisional:{side:'down'}}).event.status,'진행 봉 후보');
  assert.deepEqual(structureStatus(null),{structure:'판단 보류',event:null});
});

const fixture=()=>[
  ...Array.from({length:42},(_,i)=>[98.4,99.2,100.1,99.4,98.8,97.9,98][i%7]),
  98.9,100.1,102.2,102.7,101.8,100.1,99.7,99.3,100.35,99.4,97,96
].map((close,i)=>({asOf:new Date(1760000000000+i*900000).toISOString(),open:close,close,
  high:i<42&&i%7===2?100.6:close+.25,low:close-.25,bucket:0,volume:1000,durationMinutes:15}));

test('bull and bear traps require re-entry, failed recovery/retest, then a separate structure close',()=>{
  for(const bullish of [false,true]){
    const raw=fixture(),bars=bullish?raw.map(p=>({...p,close:200-p.close,open:200-p.open,high:200-p.low,low:200-p.high})):raw;
    const type=bullish?'bearTrap':'bullTrap',full=analyzeAuction(bars,'15m');
    assert.deepEqual(full.events.filter(e=>e.type===type).map(e=>[e.index,e.state]),
      [[47,'candidate'],[50,'candidate'],[52,'confirmed'],[53,'target']]);
    for(let length=1;length<=bars.length;length++){
      const prefix=analyzeAuction(bars.slice(0,length),'15m');
      assert.deepEqual(prefix.events,full.events.filter(e=>e.index<length));
      const cutoff=Date.parse(bars[length-1].asOf);
      assert.deepEqual(auctionAt(full,cutoff),auctionAt(prefix,cutoff));
    }
    const stats=auctionMetrics(full);
    assert.equal(stats.detected,1);
    assert.equal(stats.targets,1);
  }
});

test('a provisional or missing bar cannot confirm the trap',()=>{
  const bars=fixture().slice(0,53),last=bars.at(-1);
  for(const marker of ['provisional','gapBefore']){
    const snapshot=analyzeAuction([...bars.slice(0,-1),{...last,[marker]:true}],'15m');
    assert.equal(snapshot.events.filter(e=>e.state==='confirmed').length,0);
  }
});

test('observed outcomes separate same-bar target/stop order and missing source history',()=>{
  const input=fixture(),model=analyzeAuction(input,'15m'),confirmation=model.events.find(e=>e.state==='confirmed'&&e.type==='bullTrap');
  assert.ok(confirmation?.target?.upper);
  const base=Date.parse(confirmation.at),next=input.at(-1);
  const prefix=analyzeAuction(input.slice(0,confirmation.index+1),'15m');
  assert.equal(auctionOutcomes(prefix,{from:base,hours:6}).pending,1);
  assert.equal(auctionOutcomes(model,{from:base,hours:6}).goals,1);
  const ambiguous=analyzeAuction([...input.slice(0,-1),{...next,high:confirmation.invalidation+1}],'15m');
  const result=auctionOutcomes(ambiguous,{from:base,hours:6});
  assert.equal(result.ambiguous,1);
  assert.equal(result.goalDenominator,0);
  const gap=analyzeAuction([...input.slice(0,-1),{...next,gapBefore:true}],'15m');
  assert.equal(auctionOutcomes(gap,{from:base,hours:6}).insufficient,1);
});

test('native candles aggregate to actual OHLCV, stop at session boundaries and omit source gaps',()=>{
  const row=n=>({open:n,high:n+2,low:n-1,close:n+1,volume:100});
  const bars=new Map([[0,row(100)],[900,row(102)],[1800,row(103)],[3600,row(104)]]);
  const data={bars,step:900,cutoff:4500,sessions:[{start:0,end:2700,date:'2026-12-03',part:0},{start:3600,end:4500,date:'2026-12-03',part:1}]};
  assert.deepEqual(aggregateIntradaySeries(data,30).rows.map(r=>r.slice(0,7)),[
    [0,1800,100,104,99,103,200],[1800,2700,103,105,102,104,100],[3600,4500,104,106,103,105,100]
  ]);
  bars.delete(900);
  const merged=aggregateIntradaySeries(data,30);
  assert.equal(merged.missing,1);
  assert.equal(decodeSeries(merged)[0].gapBefore,true);
  assert.throws(()=>aggregateIntradaySeries(data,5),/Cannot split/);
});

test('futures venue, instrument and native bar interval are verified',()=>{
  assert.throws(()=>parseIntradaySource({chart:{result:[{meta:{symbol:'^IXIC',instrumentType:'INDEX'}}]}},NQ_CHART,'NQ=F',5),/Incorrect series/);
  assert.throws(()=>chartSeriesSymbols({market:'FUT',symbol:'^VIX',currency:'USD'}),/Unsupported/);
  const request=chartInstrument('FUT','HG=F'),at=Date.parse('2026-12-04T21:55Z')/1000;
  const result=framePayload(request,'ALTSYMBOL','America/New_York',at);
  const bar=decodeSeries(aggregateIntradaySeries(parseIntradaySource(result,request,request.symbol,5,new Date('2026-12-04T22:15Z')),5)).at(-1);
  assert.equal(bar.provisional,false);
  result.chart.result[0].meta.exchangeName='CME';
  assert.throws(()=>parseIntradaySource(result,request,request.symbol,5),/Incorrect series/);
});

function framePayload(request,type,timezone,at){
  return {chart:{result:[{meta:{symbol:request.symbol,exchangeName:request.venue,currency:'USD',instrumentType:type,
    exchangeTimezoneName:timezone,dataGranularity:'5m',regularMarketTime:at+299},
  timestamp:[at],indicators:{quote:[{open:[100],close:[104],high:[105],low:[99],volume:[7]}]}}]}};
}

test('equity futures omit Thanksgiving scheduled gaps without overlooking missing trading bars',()=>{
  const at=Date.parse('2026-11-26T17:50Z')/1000;
  const friday=Date.parse('2026-11-27T18:10Z')/1000;
  const result=framePayload(NQ_CHART,'FUTURE','America/Chicago',at);
  const series=result.chart.result[0];
  series.timestamp=[at,at+300,at+600,friday];
  series.meta.regularMarketTime=friday+300;
  for(const key of ['open','close','high','low','volume'])
    series.indicators.quote[0][key]=series.timestamp.map(()=>series.indicators.quote[0][key][0]);
  const parsed=parseIntradaySource(result,NQ_CHART,'NQ=F',5,new Date('2026-11-27T19:15Z'));
  assert.deepEqual(parsed.sessions.map(row=>new Date(row.end*1000).toISOString()),
    ['2026-11-26T18:00:00.000Z','2026-11-27T18:15:00.000Z']);
  const aggregated=aggregateIntradaySeries(parsed,5);
  assert.equal(decodeSeries(aggregated).find(row=>row.start==='2026-11-26T18:00:00.000Z'),undefined);
  assert.equal(decodeSeries(aggregated).at(-1).gapBefore,true);
  assert.ok(aggregated.missing>0);
});

test('crypto includes weekends and buckets by UTC, while the VIX index omits trade volume',()=>{
  const crypto=chartInstrument('CRYPTO','BTC-USD'),at=Date.parse('2026-12-06T00:00Z')/1000;
  const result=framePayload(crypto,'CRYPTOCURRENCY','UTC',at);
  const asset=decodeSeries(aggregateIntradaySeries(parseIntradaySource(result,crypto,crypto.symbol,5,new Date('2026-12-06T00:06Z')),5))[0];
  assert.equal(asset.sessionDate,'2026-12-06');
  assert.equal(asset.volume,7);
  const index=chartInstrument('INDEX','^VIX'),vixAt=Date.parse('2026-12-04T08:15Z')/1000;
  const vix=framePayload(index,'INDEX','America/Chicago',vixAt);
  vix.chart.result[0].meta.tradingPeriods=[[{start:vixAt-900,end:vixAt+46800}]];
  const bar=decodeSeries(aggregateIntradaySeries(parseIntradaySource(vix,index,index.symbol,5,new Date('2026-12-04T08:21Z')),5))[0];
  assert.equal(bar.volume,null);
  assert.equal(bar.start,'2026-12-04T08:15:00.000Z');
});

test('KRX 15:30 closing auction aggregates with actual regular-session trades and excludes the after-hours print',()=>{
  const date='2026-12-04',start=Date.parse(date+'T09:00:00+09:00')/1000;
  const bar=(t,price,volume=50)=>({localDateTime:'20261204'+t,currentPrice:price,openPrice:price,highPrice:price,lowPrice:price,accumulatedTradingVolume:volume});
  const first=[bar('090000',100),bar('090500',100)];
  const reference={sessions:[{date,start}],bars:new Map([[start,{open:100,close:100}],[start+300,{open:100,close:100}]])};
  const response={isSuccess:true,result:{openTime:'20261204090000',stockExchangeType:'KRX',localDateTimeNow:'20261204160000',priceInfos:[
    ...first,bar('150000',105),bar('150500',106),bar('151000',102),bar('151500',104),bar('153000',101,500),bar('154000',110)
  ]}};
  const source=parseKrxFiveMinute(response,reference,new Date(date+'T16:00:00+09:00'));
  const last=decodeSeries(aggregateIntradaySeries(source,30)).at(-1);
  assert.equal(last.end,'2026-12-04T06:30:00.000Z');
  assert.deepEqual([last.open,last.high,last.low,last.close,last.volume,last.closingAuction],[105,106,101,101,700,true]);
});
test('market instruments match Korean names, common abbreviations and punctuation in their tickers',()=>{
  for(const [query,symbol] of [['나스닥','NQ=F'],['S&P500','ES=F'],['^VIX','^VIX'],['실버','SI=F'],['BTC-USD','BTC-USD'],['솔라나','SOL-USD']])
    assert.deepEqual(findChartInstruments(query).map(item=>item.symbol),[symbol]);
  for(const query of ['삼성전자','SPY','!',''])assert.deepEqual(findChartInstruments(query),[]);
});
