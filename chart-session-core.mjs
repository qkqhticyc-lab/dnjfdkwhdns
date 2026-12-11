import {sessionClock,usSessionHours} from './premarket-core.mjs';
import {GUIDE_LINES} from './chart-guide-core.mjs';
import {ETF_CATALOG} from './etf-catalog.mjs';

export const SESSION_MODES={regular:'정규장',recent:'최근 시간외 포함',all:'전체 세션'};
export const SESSION_LEVELS={close:'전일 종가',preHigh:'프리장 고',preLow:'프리장 저',postHigh:'전일 애프터 고',postLow:'전일 애프터 저'};
const shortMinutes={'5m':5,'15m':15,'30m':30,'60m':60,'1h':60};
const etfs=new Set([...ETF_CATALOG.filter(x=>x.market==='US').map(x=>x.symbol),'SOXX','SOXL','SOXS','SMH','SBIT']);
const minute=60000,day=86400000;
const ms=value=>Date.parse(value);
const clockMinutes=t=>Number(t?.slice(0,2))*60+Number(t?.slice(3,5));
const validPrice=v=>Number.isFinite(v)&&v>0;
const regularFrom=p=>ms(p?.start||p?.asOf);
const regularTo=p=>ms(p?.end||p?.asOf);
const dateOf=p=>p?.sessionDate||(Number.isFinite(regularFrom(p))?sessionClock(regularFrom(p)).date:null);
const hms=(date,time)=>{
 const guess=ms(date+'T'+time+':00Z');
 return guess+(clockMinutes(time)-clockMinutes(sessionClock(guess+6*60*minute).time)+6*60)*minute;
};
export const supportsSessions=(data,frame)=>data?.market==='US'&&Object.hasOwn(shortMinutes,frame);
export const sessionProduct=data=>data.instrumentType==='ETF'||data.extendedSession?.instrumentType==='ETF'||
 (!data.instrumentType&&!data.extendedSession?.instrumentType&&etfs.has(data.symbol))?'etf':'stock';

export function matchedSession(data){
 const e=data.extendedSession||data.premarket;
 return e?.market==='US'&&e.market===data.market&&e.symbol===data.symbol&&e.currency===data.currency&&e.intervalMinutes===5?e:null;
}
const historyOf=e=>e?.history?.length?e.history:e?.candles?.length?[e]:[];
export const sessionSnapshotAt=data=>ms(data.collectedAt||matchedSession(data)?.collectedAt);
const observedThrough=(e,at)=>Math.min(at,ms(e?.historyCollectedAt||e?.collectedAt)||at)-
 (Number.isFinite(e?.delayMinutes)&&e.delayMinutes>0?e.delayMinutes*minute:0);

export function aggregateSession(session,timeframe,observed=Infinity){
 const size=shortMinutes[timeframe],kind=session?.session,date=session?.sessionDate;
 if(!size||!['pre','post'].includes(kind)||!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return [];
 const h=usSessionHours(date),low=kind==='pre'?h.preStart:h.regularEnd,high=kind==='pre'?h.regularStart:h.postEnd;
 const startText=session.sessionStart||low,endText=session.sessionEnd||high;
 if(!/^\d\d:\d\d$/.test(startText)||!/^\d\d:\d\d$/.test(endText)||
    startText>='20:00'||startText<'04:00'||endText<=startText||endText>'20:00'||
    kind==='pre'&&endText>'09:30'||kind==='post'&&startText<'09:30')return [];
 const start=hms(date,startText),limit=hms(date,endText),unique=new Map();
 for(const row of session.candles||[]){
  const at=ms(row.at),{open,high,low,close,volume}=row;
  if(at<start||at>=limit||at>observed||at%(5*minute)!==0||![open,high,low,close].every(validPrice)||
    low>Math.min(open,close)||high<Math.max(open,close))continue;
  unique.set(at,{at,open,high,low,close,volume:validPrice(volume)?volume:null});
 }
 const buckets=new Map();
 for(const p of [...unique.values()].sort((a,b)=>a.at-b.at)){
  const bucket=Math.floor((p.at-start)/(size*minute)),from=start+bucket*size*minute,to=Math.min(limit,from+size*minute);
  let b=buckets.get(bucket);
  if(!b)buckets.set(bucket,b={kind,date,from,to,open:p.open,high:p.high,low:p.low,close:p.close,
   volume:p.volume,lastAt:p.at,samples:0,provisional:to>observed,limit});
  else{
   b.high=Math.max(b.high,p.high);b.low=Math.min(b.low,p.low);b.close=p.close;b.lastAt=p.at;
   b.volume=b.volume!==null&&p.volume!==null?b.volume+p.volume:null;
  }
  b.samples++;
 }
 for(const b of buckets.values()){
  b.expected=Math.min((b.to-b.from)/(5*minute),Math.max(0,Math.floor((observed-b.from)/(5*minute))+1));
 }
 return [...buckets.values()];
}

const historyCache=new WeakMap();
function prepared(e,frame,at){
 if(!e)return [];
 let cache=historyCache.get(e);
 if(!cache)historyCache.set(e,cache=new Map());
 const key=frame+':'+at;
 if(!cache.has(key)){
  if(cache.size>=8)cache.delete(cache.keys().next().value);
  const seen=new Map();
  for(const item of historyOf(e))for(const bar of aggregateSession(item,frame,at))seen.set(bar.from,bar);
  cache.set(key,[...seen.values()].sort((a,b)=>a.from-b.from));
 }
 return cache.get(key);
}

export function recentSessionScope(data,regular,at,history=[]){
 const c=sessionClock(at),h=usSessionHours(c.date);
 const days=[...new Set([...regular.map(dateOf),...(data.dailyCloses||[]).map(p=>p.sessionDate),...history.map(b=>b.date)]
   .filter(d=>d&&d<=c.date))].sort();
 const inPre=tradingWeekday(c.date)&&c.time>=h.preStart&&c.time<h.regularStart;
 const date=inPre?c.date:days.at(-1);
 return {date,prior:days.findLast(d=>d<date),includePriorPost:inPre};
}
const daysOff=new Set(('2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25 '+
 '2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 '+
 '2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24 '+
 '2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25').split(' '));
const tradingWeekday=date=>{const weekday=new Date(date+'T00:00Z').getUTCDay();return weekday>0&&weekday<6&&!daysOff.has(date);};
function gapDays(from,to){
 let closed=0,unobserved=0;
 for(let at=ms(from)+day;at<ms(to);at+=day){
  if(tradingWeekday(new Date(at).toISOString().slice(0,10)))unobserved++;else closed++;
 }
 return {closed,unobserved};
}

export function sessionTimeline(frames,data,timeframe,{mode,before,after,latest,allRows=frames,timeRange}){
 if(!frames.length||!supportsSessions(data,timeframe))return null;
 const e=matchedSession(data),at=sessionSnapshotAt(data),observed=observedThrough(e,at);
 const history=Number.isFinite(observed)?prepared(e,timeframe,observed):[],firstDate=dateOf(frames[0]),lastDate=dateOf(frames.at(-1));
 if(!firstDate||!lastDate)return null;
 const scope=Number.isFinite(at)?recentSessionScope(data,allRows,at,history):{};
 const min=timeRange?.from??(dateOf(before)===firstDate?regularFrom(frames[0]):-Infinity);
 const max=timeRange?.to??(!latest&&dateOf(after)===lastDate?regularFrom(after):Infinity);
 const candles=mode==='regular'?[]:history.filter(b=>
  (mode==='all'||b.date===scope.date||scope.includePriorPost&&b.kind==='post'&&b.date===scope.prior)&&
  b.date>=firstDate&&(latest||b.date<=lastDate)&&b.to>min&&b.from<max);
 const merged=[...frames.map((row,index)=>({index,kind:'regular',date:dateOf(row),from:regularFrom(row),to:regularTo(row)})),
   ...candles.map(bar=>({bar,kind:bar.kind,date:bar.date,from:bar.from,to:bar.to}))].sort((a,b)=>a.from-b.from);
 const regularSlots=[],atSlot=new Map(),bands=[],boundaries=[],visibleCandles=[];
 for(const [slot,item] of merged.entries()){
  const prev=merged[slot-1];atSlot.set(slot,item);
  if(item.bar)visibleCandles.push({...item.bar,slot});else regularSlots[item.index]=slot;
  if(!prev||prev.kind!==item.kind||prev.date!==item.date){
   if(item.bar)bands.push({kind:item.kind,date:item.date,first:slot,last:slot});
  }else if(item.bar)bands.at(-1).last=slot;
  if(!prev)boundaries.push({slot,date:item.date,first:true});
  else if(prev.date!==item.date)boundaries.push({slot,date:item.date,...gapDays(prev.date,item.date)});
  else if(prev.kind!==item.kind)boundaries.push({slot,kind:item.kind,skipped:Math.max(0,Math.round((item.from-prev.to)/minute))});
  else if(prev.to<item.from)boundaries.push({slot,gap:Math.round((item.from-prev.to)/minute)});
 }
 return {count:merged.length,regularSlots,atSlot,bands,boundaries,candles:visibleCandles,
  stale:e?.historyStale===true||data.status==='stale',coverage:e?.historyFrom||history[0]?.date,
  available:history.length>0,delayMinutes:e?.delayMinutes,from:merged[0].from,to:Math.min(at||Infinity,merged.at(-1).to)};
}

// The extra indicator series is display-only. Inputs before the first
// time-extended provider day do not masquerade as complete-session history.
const indicatorCache=new WeakMap();
export function fullSessionIndicators(rows,data,timeframe){
 const e=matchedSession(data),at=observedThrough(e,sessionSnapshotAt(data));
 if(!e||!Number.isFinite(at))return null;
 const extra=prepared(e,timeframe,at),first=e.historyFrom||extra[0]?.date;
 if(!first||!extra.length)return null;
 let cache=indicatorCache.get(rows);
 if(!cache)indicatorCache.set(rows,cache=new Map());
 const key=timeframe+':'+at;
 if(cache.get(key)?.source===e)return cache.get(key).value;
 const samples=[...rows.filter(row=>dateOf(row)>=first).map(row=>({row,from:regularFrom(row)})),
  ...extra.map(bar=>({row:bar,from:bar.from}))].sort((a,b)=>a.from-b.from);
 const value=new Map(),sums=[0],ema={};
 let gain=0,loss=0,previous;
 samples.forEach(({row,from},i)=>{
  const close=row.close;
  sums.push(sums.at(-1)+close);
  if(i){
   const d=close-previous;
   gain=i<=14?gain+Math.max(0,d)/14:(gain*13+Math.max(0,d))/14;
   loss=i<=14?loss+Math.max(0,-d)/14:(loss*13+Math.max(0,-d))/14;
  }
  previous=close;
  const study={rsi:i<14?null:gain===0&&loss===0?50:loss===0?100:100-100/(1+gain/loss)};
  for(const {key,period,type} of GUIDE_LINES){
   if(i+1<period)continue;
   const avg=(sums[i+1]-sums[i+1-period])/period;
   study[key]=type==='sma'?avg:ema[key]=ema[key]==null?avg:ema[key]+2/(period+1)*(close-ema[key]);
  }
  value.set(from,study);
 });
 if(cache.size>=4)cache.delete(cache.keys().next().value);
 cache.set(key,{source:e,value});return value;
}

export function sessionPriceLevels(data,rows,at){
 const e=matchedSession(data);
 if(!Number.isFinite(at))return [];
 const cutoff=observedThrough(e,at),sourceCutoff=observedThrough(e,sessionSnapshotAt(data));
 const history=prepared(e,'5m',cutoff).filter(b=>cutoff>=sourceCutoff||b.to<=cutoff);
 const {date,prior}=recentSessionScope(data,rows,at,history);
 if(!date)return [];
 const levels=[];
 const close=data.dailyCloses?.findLast(p=>p.sessionDate===prior&&validPrice(p.close)&&!p.provisional);
 if(close)levels.push({key:'close',price:close.close,knownAt:hms(prior,usSessionHours(prior).regularEnd),date:prior});
 else if(prior&&data.regularClose?.sessionDate===prior&&data.regularClose?.source==='제공처 정규장 종가'&&
    validPrice(data.regularClose.price)&&ms(data.regularClose.asOf)<=at)
  levels.push({key:'close',price:data.regularClose.price,knownAt:ms(data.regularClose.asOf),date:prior});
 for(const [kind,when] of [['pre',date],['post',prior]]){
  const bars=history.filter(b=>b.kind===kind&&b.date===when);
  if(!bars.length)continue;
  for(const [suffix,key,compare] of [['High','high',(a,b)=>a>b],['Low','low',(a,b)=>a<b]]){
   const best=bars.reduce((a,b)=>compare(b[key],a[key])?b:a);
   levels.push({key:kind+suffix,price:best[key],knownAt:Math.min(best.to,cutoff),date:when,provisional:best.limit>cutoff});
  }
 }
 return levels;
}

export const sessionLabel={pre:'프리장',post:'애프터장',regular:'정규장'};
