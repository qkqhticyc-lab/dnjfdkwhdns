import test from'node:test';import assert from'node:assert/strict';import{parsePremarket,collectPremarket}from'../premarket-core.mjs';
import{aggregateExtendedCandles,extendedTimeline}from'../chart-extended-candles.js';
const at=s=>Date.parse(s)/1000,raw=(times,prices,meta={})=>({chart:{result:[{meta:{symbol:'AAPL',currency:'USD',exchangeTimezoneName:'America/New_York',chartPreviousClose:1,...meta},timestamp:times.map(at),indicators:{quote:[{close:prices}]}}]}});
test('only 04:00-09:30 NY is premarket; use the preceding regular close, never chart range close',()=>{const d=parsePremarket(raw(['2026-11-12T20:55Z','2026-11-13T08:55Z','2026-11-13T09:00Z','2026-11-13T14:25Z','2026-11-13T14:30Z'],[100,90,101,105,110]),'AAPL',new Date('2026-11-13T15:00Z'));assert.equal(d.points.length,2);assert.equal(d.price,105);assert.equal(d.referencePrice,100);assert.ok(Math.abs(d.changePercent-5)<1e-8);assert.equal(d.state,'closed');});
test('DST, old sessions, missing reference, source mismatches and non-US requests',async()=>{let d=parsePremarket(raw(['2026-07-01T08:00Z','2026-07-01T13:25Z','2026-07-01T13:30Z'],[100,102,110]),'AAPL',new Date('2026-07-01T14:00Z'));assert.equal(d.points.length,2);assert.equal(d.referencePrice,null);assert.equal(d.changePercent,null);d=parsePremarket(raw(['2026-11-13T09:00Z'],[100]),'AAPL',new Date('2026-11-14T10:00Z'));assert.equal(d.state,'previous');assert.throws(()=>parsePremarket(raw(['2026-11-13T09:00Z'],[100],{symbol:'MSFT'}),'AAPL'),/identity/);assert.equal((await collectPremarket({market:'KR',symbol:'005930'},()=>{throw Error('must not fetch');})).status,'not_applicable');assert.equal((await collectPremarket({market:'US',symbol:'AAPL'},async()=>({ok:false,status:503}))).status,'unavailable');});
test('native 5-minute OHLC stays within the premarket session and quote-only rows never become candles',()=>{
 const input=raw(['2026-12-04T20:55Z','2026-12-07T09:00Z','2026-12-07T09:05Z','2026-12-07T09:10Z',
  '2026-12-07T13:00Z','2026-12-07T13:03:06Z','2026-12-07T14:30Z'],[100,102,104,108,105,106,110],{dataGranularity:'5m'});
 const quotes=input.chart.result[0].indicators.quote[0];
 Object.assign(quotes,{open:[99,101,102,null,104,106,110],high:[101,103,105,109,106,106,111],
  low:[98,100,101,106,103,106,109]});
 const session=parsePremarket(input,'AAPL',new Date('2026-12-07T13:04Z'));
 assert.equal(session.price,106);
 assert.equal(session.points.length,5);
 const ohlc=({open,high,low,close})=>[open,high,low,close];
 assert.deepEqual(session.candles.map(ohlc),[[101,103,100,102],[102,105,101,104],[104,106,103,105]]);
 const bars=aggregateExtendedCandles(session,'15m');
 assert.deepEqual(bars.map(({bucket,samples})=>[bucket,samples]),[[0,2],[16,1]]);
 assert.deepEqual(bars.map(ohlc),[[101,105,100,104],[104,106,103,105]]);
 assert.deepEqual(aggregateExtendedCandles(session,'4h').map(x=>x.bucket),[0,1]);
 assert.deepEqual(aggregateExtendedCandles(session,'30m').map(ohlc),[[101,105,100,104],[104,106,103,105]]);
 assert.deepEqual(aggregateExtendedCandles({...session,candles:undefined},'5m'),[]);
});
test('the same quote response carries pre and post candles across dates, even while a current session has no quote',async()=>{
 const times=['2026-11-27T14:00Z','2026-11-27T17:55Z','2026-11-27T18:00Z','2026-11-27T21:55Z','2026-11-27T22:00Z',
  '2026-11-30T14:25Z','2026-11-30T14:30Z','2026-11-30T20:55Z','2026-11-30T21:00Z'];
 const prices=[100,101,102,103,104,105,106,107,108];
 const input=raw(times,prices,{dataGranularity:'5m'});
 Object.assign(input.chart.result[0].indicators.quote[0],{open:prices,high:prices,low:prices});
 const fetcher=async()=>({ok:true,json:async()=>input});
 const live=await collectPremarket({market:'US',symbol:'AAPL'},fetcher,new Date('2026-11-30T22:15Z'));
 assert.deepEqual(live.history.map(x=>[x.sessionDate,x.session,x.candles.map(c=>c.close)]),[
  ['2026-11-27','pre',[100]],['2026-11-27','post',[102,103]],['2026-11-30','pre',[105]],['2026-11-30','post',[108]]
 ]);
 assert.equal(live.history[1].sessionStart,'13:00');
 assert.equal(live.history[1].sessionEnd,'17:00');
 const missing=await collectPremarket({market:'US',symbol:'AAPL'},fetcher,new Date('2026-12-01T10:00Z'));
 assert.equal(missing.status,'unavailable');
 assert.deepEqual(missing.history,live.history);
});
test('extended bars interleave around visible regular and historical bars without merging their indices',()=>{
 const candle=(at,close=100)=>({at,open:close,high:close,low:close,close});
 const session=(session,sessionDate,times)=>({session,sessionDate,candles:times.map(at=>candle(sessionDate+'T'+at+'Z'))});
 const history=[session('pre','2026-11-30',['14:10','14:20']),
  session('post','2026-11-30',['21:00','21:05']),session('pre','2026-12-01',['14:25'])];
 const identity={market:'US',currency:'USD',symbol:'SOXX'};
 const data={...identity,extendedSession:{...identity,history,intervalMinutes:5}};
 const regular=(date,start,end)=>({sessionDate:date,asOf:date+'T'+end+'Z',start:date+'T'+start+'Z'});
 const friday=regular('2026-11-27','17:55','18:00'),start=regular('2026-11-30','14:30','14:35'),
  end=regular('2026-11-30','20:55','21:00'),next=regular('2026-12-01','14:30','14:35');
 const t=extendedTimeline([friday,start,end,next],data,'5m',{latest:true});
 assert.deepEqual(t.regularSlots,[0,4,5,9]);
 assert.deepEqual(t.candles.map(x=>[x.kind,x.slot]),[['pre',1],['pre',3],['post',6],['post',7],['pre',8]]);
 assert.equal(t.atSlot.has(2),false);
 assert.deepEqual(extendedTimeline([start,end],data,'5m',{before:friday,after:next,latest:false}).candles.map(x=>x.date),
  ['2026-11-30','2026-11-30','2026-11-30','2026-11-30']);
 assert.deepEqual(extendedTimeline([end],data,'5m',{before:start,after:next,latest:false}).candles.map(x=>x.kind),['post','post']);
 assert.equal(extendedTimeline([start],{...data,market:'INDEX'},'5m',{latest:true}),null);
 for(const frame of ['1d','1w'])assert.equal(extendedTimeline([start,end],data,frame,{latest:true}),null);
 const equity={...data,symbol:'NVDA',extendedSession:{...data.extendedSession,symbol:'NVDA'}};
 for(const frame of ['5m','15m','30m','60m','4h','1d','1w'])
  assert.equal(extendedTimeline([start,end],equity,frame,{latest:true}),null);
});
