import test from'node:test';import assert from'node:assert/strict';
import{aggregateFourHours,mergeFourHourHistory,collectFifteenMinuteHistory}from'../reversal-core.mjs';import{analyzeStrategy}from'../strategy-core.mjs';
import{entrySnapshot}from'../entry-snapshot.mjs';
import{fourHourRow,validFourHourSnapshot,joinFourHourRows,fourHourUniverse}from'../screener-fourhour.mjs';
import{volumeSnapshot}from'../screen-feature-inputs.mjs';
const id={market:'US',symbol:'TEST',currency:'USD',timezone:'America/New_York'};
function raw(step=1800,day='2026-11-23T14:30Z',duration=6.5){const start=Date.parse(day)/1000,end=start+duration*3600,ts=Array.from({length:Math.ceil((end-start)/step)},(_,i)=>start+i*step);return{chart:{result:[{meta:{symbol:'TEST',currency:'USD',exchangeTimezoneName:'America/New_York',dataGranularity:step===1800?'30m':'1h',regularMarketTime:end,tradingPeriods:[[{start,end}]]},timestamp:ts,indicators:{quote:[{open:ts.map(()=>100),high:ts.map(()=>102),low:ts.map(()=>99),close:ts.map(()=>101),volume:ts.map(()=>step/1800*10)}]}}]}};}
test('15-minute source leaves regular-session gaps unfilled and labels its active bar',async()=>{
 const payload=raw(900),result=payload.chart.result[0];
 result.meta.dataGranularity='15m';
 result.indicators.quote[0].open[1]=null;
 const now=new Date('2026-11-23T15:05:00Z');
 const fetcher=async url=>{
  const params=new URL(url).searchParams;
  assert.equal(params.get('interval'),'15m');
  assert.equal(params.get('includePrePost'),'false');
  return Response.json(payload);
 };
 const chart=await collectFifteenMinuteHistory(id,fetcher,now);
 assert.equal(chart.incomplete,1);
 assert.deepEqual(chart.history.map(row=>[row.start,row.provisional,!!row.gapBefore,row.volume]),[
  ['2026-11-23T14:30:00.000Z',false,false,5],['2026-11-23T15:00:00.000Z',true,true,5],
 ]);
 result.meta.dataGranularity='30m';
 await assert.rejects(collectFifteenMinuteHistory(id,fetcher,now),/No fifteen-minute history/);
});
test('hourly US history respects session-anchored four-hour and shortened closing buckets',()=>{const g=aggregateFourHours(raw(3600),id,new Date('2026-11-24'),true);assert.equal(g.history.length,2);assert.equal(g.history[0].durationMinutes,240);assert.equal(g.history[1].durationMinutes,150);assert.equal(g.history[0].volume,80);assert.throws(()=>aggregateFourHours(raw(3600),{...id,market:'JP'},new Date()),/Invalid/);});
test('complete hourly source repairs a missing recent bucket without double counting volume',()=>{const h=aggregateFourHours(raw(3600),id,new Date('2026-11-24'),true),p=raw();p.chart.result[0].indicators.quote[0].open[0]=null;const recent=aggregateFourHours(p,id,new Date('2026-11-24'),true),m=mergeFourHourHistory(h,recent);assert.equal(m.history.length,2);assert.equal(m.history[0].sourceInterval,'1h');assert.equal(m.history[1].sourceInterval,'30m');assert.equal(m.repaired,1);assert.equal(m.history.filter(p=>p.gapBefore).length,0);assert.equal(m.history[0].volume,80);assert.equal(m.history[1].volume,50);});
test('a real hole in both sources remains missing and resets trade continuity',()=>{const a=raw(3600),b=raw();a.chart.result[0].indicators.quote[0].open[0]=null;b.chart.result[0].indicators.quote[0].open[0]=null;const m=mergeFourHourHistory(aggregateFourHours(a,id,new Date('2026-11-24'),true),aggregateFourHours(b,id,new Date('2026-11-24'),true));assert.equal(m.history.length,1);assert.equal(m.incomplete,1);assert.equal(m.history[0].start,new Date((b.chart.result[0].meta.tradingPeriods[0][0].start+14400)*1000).toISOString());});
test('announced Korean delayed opening does not manufacture a 09:00 missing slot',()=>{const p=raw(3600,'2026-11-19T00:00Z',6),r=p.chart.result[0];Object.assign(r.meta,{symbol:'005930.KS',currency:'KRW',exchangeTimezoneName:'Asia/Seoul'});r.indicators.quote[0].open[0]=null;const g=aggregateFourHours(p,{market:'KR',symbol:'005930.KS',currency:'KRW',timezone:'Asia/Seoul'},new Date('2026-11-20'),true);assert.equal(g.incomplete,0);assert.equal(g.history[0].start,'2026-11-19T01:00:00.000Z');assert.equal(g.history[0].asOf,'2026-11-19T05:00:00.000Z');});
test('observed long averages survive a gap, while trades reset and new entries wait twenty clean bars',()=>{const rows=Array.from({length:260},(_,i)=>({asOf:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),open:100+i*.2,close:100.1+i*.2,low:99.7+i*.2,high:100.3+i*.2,volume:100,...(i===220?{gapBefore:true}:{})}));const strict=analyzeStrategy(rows),g=analyzeStrategy(rows,{observedIndicators:true});assert.equal(strict.frames.at(-1).ema55,null);assert.ok(g.frames.at(-1).ema55>0);assert.ok(g.frames.at(-1).sma200>0);assert.equal(g.indicatorBasis,'observed-bars');assert.ok(!g.events.some(e=>e.asOf>=rows[220].asOf&&e.asOf<rows[240].asOf&&['entry','breakoutEntry','triangleEntry','boxRetestEntry','supportBounceEntry'].includes(e.key)));assert.equal(g.frames[220].trade,null);assert.deepEqual(g.frames.slice(0,220),analyzeStrategy(rows.slice(0,220),{observedIndicators:true}).frames);});
test('four-hour scanner uses the chart signal and counts completed bars only',()=>{
 const rows=Array.from({length:91},(_,i)=>{
  const close=i===89?103:100;
  return {asOf:new Date(Date.UTC(2026,5,1,17+i*24)).toISOString(),open:close-.2,close,low:close-.6,high:close+.5,volume:i===89?350:100,durationMinutes:240,bucket:0,...(i===90?{provisional:true}:{})};
 });
 const now=new Date(rows.at(-1).asOf),completed=rows.slice(0,-1),last=completed.at(-1);
 const chart=entrySnapshot(analyzeStrategy(completed,{observedIndicators:true}),last.asOf);
 const row=fourHourRow(id,rows,now);
 assert.ok(chart);
 assert.equal(row.asOf,last.asOf);
 assert.equal(row.signal.asOf,chart.asOf);
 assert.equal(row.signal.entryType,chart.entryType);
 assert.equal(row.signal.provisional,false);
 assert.equal(row.signal.age,0);
 assert.equal(row.volumeRatio,3.5);
 const snapshot={schemaVersion:1,timeframe:'4h',market:'US',collectedAt:now.toISOString(),requested:2,failed:0,items:[row,{...row,symbol:'OLD',asOf:completed.at(-2).asOf}]};
 assert.ok(validFourHourSnapshot(snapshot,'US'));
 const liquidity={average:8e7};
 assert.deepEqual(joinFourHourRows([{market:'US',symbol:'TEST',liquidity},{market:'US',symbol:'OLD'}],{US:snapshot}),[{...row,liquidity}]);
});
test('four-hour volume compares matching session slots and flags early closes',()=>{
 const rows=Array.from({length:42},(_,i)=>({asOf:'2026-11-25T21:00:00.000Z',bucket:i%2,durationMinutes:i%2?150:240,volume:i%2?200:1000}));
 rows.push({...rows[1],volume:300,asOf:'2026-11-30T21:00:00.000Z'});
 assert.equal(volumeSnapshot(rows,42,'US').regularRatio,1.5);
 rows[42]={...rows[42],asOf:'2026-11-27T18:00:00.000Z',durationMinutes:210,bucket:0};
 assert.equal(volumeSnapshot(rows,42,'US').shortSession,true);
 assert.equal(volumeSnapshot(rows,42,'US').regularRatio,null);
 rows[42]={...rows[0],gapBefore:true};
 assert.equal(volumeSnapshot(rows,42,'US').regularRatio,null);
});
test('four-hour universe includes every current liquid listing and preserves preset-specific eligibility',()=>{
 const stock={market:'JP',symbol:'1000',status:'ok',asOf:'2026-12-04',currency:'JPY',marketCap:{value:5e11,currency:'JPY'}};
 const rows=[
  {...stock,name:'Legacy',liquidity:{average:1.5e9,median:7e8,activeDays:20}},
  {...stock,symbol:'1001',name:'New',liquidity:{average:3e9,median:2e9,activeDays:14}},
  {...stock,symbol:'1002',name:'Thin',liquidity:{average:5e8,median:3e8,activeDays:20}},
  {...stock,symbol:'1003',name:'Old',asOf:'2026-12-03',liquidity:{average:3e9,median:2e9,activeDays:20}}
 ];
 assert.deepEqual(fourHourUniverse({items:rows},'JP').map(row=>row.symbol),['1000','1001']);
});
