import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateSession,sessionTimeline,fullSessionIndicators,sessionPriceLevels,sessionProduct,supportsSessions} from '../chart-session-core.mjs';
import {analyzeGuide} from '../chart-guide-core.mjs';
import {collectUsSession} from '../premarket-core.mjs';

const iso=(date,time)=>date+'T'+time+':00Z',t=Date.parse;
const dates=['2026-11-25','2026-11-27','2026-11-30'];
const candle=(date,time,p,volume=null)=>({at:iso(date,time),open:p,high:p+.5,low:p-.5,close:p+.1,volume});
const make=(date,session,start,end,...candles)=>({sessionDate:date,session,sessionStart:start,sessionEnd:end,candles});
const [wed,fri,mon]=dates;
const history=[
 make(wed,'pre','04:00','09:30',candle(wed,'14:25',80)),
 make(wed,'post','16:00','20:00',candle(wed,'21:00',90)),
 make(fri,'pre','04:00','09:30',candle(fri,'14:25',95)),
 make(fri,'post','13:00','17:00',candle(fri,'18:00',103,11),candle(fri,'18:05',120,21),candle(fri,'20:10',111)),
 make(mon,'pre','04:00','09:30',candle(mon,'09:00',109),candle(mon,'14:20',115),candle(mon,'14:25',135))
];
function data(collectedAt=iso(mon,'14:22')){
 const id={market:'US',symbol:'NVDA',currency:'USD',instrumentType:'EQUITY'};
 return {...id,collectedAt,dailyCloses:[{sessionDate:wed,close:99},{sessionDate:fri,close:101}],extendedSession:{...id,
  intervalMinutes:5,history,historyFrom:wed,historyCollectedAt:collectedAt}};
}
const regular=(date,start,end,price)=>({sessionDate:date,start:iso(date,start),end:iso(date,end),asOf:iso(date,end),
 open:price,high:price,low:price,close:price,volume:100});
const frames=[regular(wed,'20:55','21:00',99),regular(fri,'17:55','18:00',101)];
const view=(mode,d=data(),extra={})=>sessionTimeline(frames,d,'5m',{mode,latest:true,...extra});
test('recent displays only current premarket and prior post across a holiday, keeping indices and real time intact',()=>{
 const recent=view('recent'),all=view('all'),regularView=view('regular');
 assert.deepEqual(recent.candles.map(x=>[x.date,x.kind]),[[fri,'post'],[fri,'post'],[fri,'post'],[mon,'pre'],[mon,'pre']]);
 assert.ok(all.candles.some(x=>x.date===wed));assert.equal(regularView.candles.length,0);
 assert.deepEqual(recent.regularSlots,[0,1]);assert.equal(recent.count,recent.atSlot.size);
 assert.ok(recent.boundaries.find(x=>x.date===fri).closed===1);
 assert.ok(recent.boundaries.some(x=>x.gap>0));
 assert.ok(recent.candles.at(-1).provisional);
 assert.ok(view('recent',data(iso(mon,'15:00')),{allRows:[...frames,regular(mon,'14:30','14:35',122)]})
  .candles.every(x=>x.date===mon));
 assert.equal(supportsSessions(data(),'4h'),false);
 assert.equal(sessionProduct({...data(),instrumentType:'ETF'}),'etf');
 assert.equal(sessionProduct({market:'US',symbol:'SBIT'}),'etf');
 const failed={...data(),extendedSession:undefined};
 assert.equal(view('all',failed).available,false);
 assert.equal(view('all',{...data(),symbol:'OTHER'}).candles.length,0);
});
test('actual aggregated OHLC clips at the session boundary, deduplicates, and preserves missing volume',()=>{
 const early={...history[3],candles:[...history[3].candles,candle(fri,'18:00',104,11),candle(fri,'21:55',107,1),candle(fri,'22:00',300,30)]};
 const bars=aggregateSession(early,'60m',t(iso(fri,'21:57')));
 assert.equal(bars[0].open,104);assert.equal(bars[0].volume,32);assert.equal(bars[0].samples,2);
 assert.ok(bars[1].volume==null);assert.equal(bars.at(-1).to,t(iso(fri,'22:00')));
 assert.equal(bars.at(-1).provisional,true);assert.ok(bars.at(-1).close<300);
 const summer=make('2026-07-02','pre','04:00','09:30',candle('2026-07-02','13:25',100),candle('2026-07-02','13:30',111));
 const b=aggregateSession(summer,'60m').at(-1);assert.equal(b.to,t(iso(summer.sessionDate,'13:30')));
 assert.equal(b.samples,1);
});
test('level lines use only observed data and previous actual session even after early close or a weekend',()=>{
 const result=sessionPriceLevels(data(),frames,t(iso(mon,'14:22')));
 assert.deepEqual(result.map(p=>p.key),['close','preHigh','preLow','postHigh','postLow']);
 assert.equal(result[0].price,101);
 assert.equal(result[0].knownAt,t(iso(fri,'18:00')));
 assert.equal(result[1].price,115.5);
 assert.equal(result[1].knownAt,t(iso(mon,'14:22')));
 assert.equal(result[1].provisional,true);
 const later=data(iso(mon,'14:40'));
 const after=sessionPriceLevels(later,frames,t(later.collectedAt));
 assert.equal(after[1].price,135.5);assert.equal(after[1].provisional,false);
 const prefix=sessionPriceLevels(later,frames,t(iso(mon,'14:15')));
 assert.equal(prefix[1].price,109.5);assert.ok(prefix.every(x=>x.knownAt<=t(iso(mon,'14:15'))));
 assert.equal(sessionPriceLevels(later,frames,t(iso(mon,'14:22')))[1].price,109.5);
});
test('all-session indicators are independent, causal, and equivalent to the same EMA and RSI formulas',()=>{
 const date=fri,base=t(iso(date,'14:30'));
 const rows=Array.from({length:40},(_,i)=>{
  const start=new Date(base+i*300000).toISOString(),end=new Date(base+(i+1)*300000).toISOString();
  return {start,end,asOf:end,sessionDate:date,open:100+i,close:100+i,high:100+i,low:100+i,volume:100};
 });
 const d=data(iso(fri,'19:00')),before=structuredClone(rows); d.extendedSession.history=[history[2]];
 const added=aggregateSession(history[2],'5m').map(x=>({...x,asOf:new Date(x.to).toISOString()}));
 const reference=analyzeGuide([...added,...rows]).frames;
 const study=fullSessionIndicators(rows,d,'5m').get(t(rows[20].start)),baseline=analyzeGuide(rows).frames[20];
 assert.notEqual(study.ema21,baseline.ema21);
 assert.equal(study.ema21,reference[21].ema21);
 assert.equal(study.rsi,reference[21].rsi);
 assert.deepEqual(rows,before);
 assert.equal(fullSessionIndicators(rows,{...d,extendedSession:undefined},'5m'),null);
});
test('monthly collection falls back to five days and never presents provider zero as extended volume',async()=>{
 const series=history[3].candles.slice(0,2);
 const calls=[];
 const payload={chart:{result:[{meta:{symbol:'NVDA',instrumentType:'EQUITY',currency:'USD',exchangeTimezoneName:'America/New_York',dataGranularity:'5m'},
  timestamp:series.map(p=>t(p.at)/1000),indicators:{quote:[{...Object.fromEntries(['open','high','low','close'].map(k=>[k,series.map(p=>p[k])])),volume:[0,12]}]}}]}};
 const result=await collectUsSession({market:'US',symbol:'NVDA',historyRange:'1mo'},async url=>{
  const range=new URL(url).searchParams.get('range');calls.push(range);return {ok:range==='5d',json:async()=>payload};
 },new Date(iso(fri,'19:00')));
 assert.deepEqual(calls,['1mo','5d']);
 assert.equal(result.historyRange,'5d');assert.equal(result.instrumentType,'EQUITY');
 assert.deepEqual(result.history[0].candles.map(p=>p.volume),[null,12]);
});
