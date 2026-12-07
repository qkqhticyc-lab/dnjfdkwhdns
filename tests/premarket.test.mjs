import test from'node:test';import assert from'node:assert/strict';import{parsePremarket,collectPremarket}from'../premarket-core.mjs';
import{premarketCandles,premarketPane}from'../chart-premarket-candles.js';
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
 const bars=premarketCandles(session,'15m');
 assert.deepEqual(bars.map(({slot,samples})=>[slot,samples]),[[0,2],[16,1]]);
 assert.deepEqual(bars.map(ohlc),[[101,105,100,104],[104,106,103,105]]);
 assert.deepEqual(premarketCandles(session,'4h').map(x=>x.slot),[0,1]);
 assert.deepEqual(premarketCandles(session,'1d').map(ohlc),[[101,106,100,105]]);
 assert.equal(premarketPane(bars,320).candles.length,1);
 assert.deepEqual(premarketCandles({...session,candles:undefined},'5m'),[]);
});
