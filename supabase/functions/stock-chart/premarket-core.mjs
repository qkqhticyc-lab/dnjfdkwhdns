import{EARLY_CLOSES}from'./screen-feature-inputs.mjs';
const clocks=new Map();
export const sessionClock=(at,zone='America/New_York')=>{
 if(!clocks.has(zone))clocks.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
 const m=Object.fromEntries(clocks.get(zone).formatToParts(new Date(at)).map(p=>[p.type,p.value]));
 return{date:m.year+'-'+m.month+'-'+m.day,time:m.hour+':'+m.minute};
};
const positive=v=>Number.isFinite(v)&&v>0;
export function usSessionHours(date,meta){
 const hours={preStart:'04:00',regularStart:'09:30',regularEnd:EARLY_CLOSES.has(date)?'13:00':'16:00',postEnd:EARLY_CLOSES.has(date)?'17:00':'20:00'},p=meta?.currentTradingPeriod;
 if(p?.regular&&p?.post){const start=sessionClock(p.regular.start*1000),end=sessionClock(p.regular.end*1000),post=sessionClock(p.post.end*1000);if(start.date===date&&end.date===date&&post.date===date&&start.time==='09:30'&&end.time>start.time&&end.time<=hours.regularEnd&&post.time>end.time&&post.time<='20:00'){hours.regularEnd=end.time;hours.postEnd=post.time;}}
 return hours;
}
export function usSessionChoice(now=new Date(),meta){const c=sessionClock(now),h=usSessionHours(c.date,meta);return c.time<'04:00'||c.time>=h.regularEnd?'post':'pre';}
// Historical exchange schedules arrive alongside the actual candles. Ignore
// malformed periods, and keep the documented early-close calendar as fallback.
function historicalUsHours(meta){
 const byDate=new Map(),periods=meta?.tradingPeriods;
 for(const name of ['regular','post'])for(const p of Array.isArray(periods?.[name])?periods[name].flat(2):[]){
  if(!positive(p?.start)||!positive(p?.end)||p.end<=p.start)continue;
  const a=sessionClock(p.start*1000),b=sessionClock(p.end*1000);
  if(a.date!==b.date)continue;
  const h=byDate.get(a.date)||usSessionHours(a.date,meta);
  if(name==='regular'&&a.time==='09:30'&&b.time<=h.regularEnd)h.regularEnd=b.time;
  else if(name==='post'&&a.time===h.regularEnd&&b.time<=h.postEnd)h.postEnd=b.time;
  byDate.set(a.date,h);
 }
 return date=>byDate.get(date)||usSessionHours(date,meta);
}
function usObservations(raw,symbol,now){
 const r=raw?.chart?.result?.[0],m=r?.meta,q=r?.indicators?.quote?.[0];if(m?.symbol!==symbol||m.currency!=='USD'||m.exchangeTimezoneName!=='America/New_York'||!Array.isArray(r.timestamp)||!q)throw Error('Extended session identity or data mismatch');
 const unique=new Map();
 for(const [i,ts] of r.timestamp.entries()){
  const [open,high,low,close,volume]=[q.open?.[i],q.high?.[i],q.low?.[i],q.close?.[i],q.volume?.[i]];
  if(!Number.isFinite(ts)||ts*1000>now.getTime()||!positive(close))continue;
  const candle=m.dataGranularity==='5m'&&ts%300===0&&[open,high,low].every(positive)&&
    low<=Math.min(open,close)&&high>=Math.max(open,close)?{open,high,low,close,volume:positive(volume)?volume:null}:null;
  unique.set(ts,{at:ts*1000,price:close,candle:candle||unique.get(ts)?.candle,...sessionClock(ts*1000)});
 }
 return {rows:[...unique.values()].sort((a,b)=>a.at-b.at),meta:m};
}

function usExtendedHistory(rows,meta){
 const history=new Map(),hoursFor=historicalUsHours(meta);
 for(const p of rows){
  if(!p.candle)continue;
  const h=hoursFor(p.date);
  const session=p.time>=h.preStart&&p.time<h.regularStart?'pre':p.time>=h.regularEnd&&p.time<h.postEnd?'post':null;
  if(!session)continue;
  const key=p.date+':'+session;
  if(!history.has(key))history.set(key,{session,sessionDate:p.date,
   sessionStart:session==='pre'?h.preStart:h.regularEnd,sessionEnd:session==='pre'?h.regularStart:h.postEnd,candles:[]});
  history.get(key).candles.push({at:new Date(p.at).toISOString(),...p.candle});
 }
 return [...history.values()];
}

export function parseUsSession(raw,symbol,now=new Date(),session='pre'){
 const {rows,meta}=usObservations(raw,symbol,now);
 return usSessionSnapshot(rows,meta,now,session,symbol,usExtendedHistory(rows,meta));
}

function usSessionSnapshot(rows,m,now,session,symbol,history){
 const hoursFor=historicalUsHours(m);
 const extended=rows.filter(p=>{const h=hoursFor(p.date);return session==='pre'?p.time>=h.preStart&&p.time<h.regularStart:p.time>=h.regularEnd&&p.time<=h.postEnd;});
 if(!extended.length)throw Error('No extended session observations');
 const date=extended.at(-1).date,h=hoursFor(date),sessionRows=extended.filter(p=>p.date===date);
 const points=sessionRows.map(p=>({at:new Date(p.at).toISOString(),price:p.price})),last=points.at(-1);
 const candles=history.find(item=>item.sessionDate===date&&item.session===session)?.candles||[];
 const regular=rows.filter(p=>{const x=hoursFor(p.date);return(session==='pre'?p.date<date:p.date===date)&&p.time>=x.regularStart&&p.time<x.regularEnd;}).at(-1);
 // The range's chartPreviousClose is not the close preceding this session.
 const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
 const closeEnough=regular&&minutes(hoursFor(regular.date).regularEnd)-minutes(regular.time)<=5;
 let reference=closeEnough?regular.price:null,referenceAt=closeEnough?new Date(regular.at).toISOString():null;
 if(positive(m.regularMarketPrice)&&Number.isFinite(m.regularMarketTime)){const at=m.regularMarketTime*1000,t=sessionClock(at),end=usSessionHours(t.date,m).regularEnd,minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3));if((session==='pre'?t.date<date:t.date===date)&&t.time>=end&&minutes(t.time)-minutes(end)<=5&&(!regular||at>=regular.at)){reference=m.regularMarketPrice;referenceAt=new Date(at).toISOString();}}
 const current=sessionClock(now),end=session==='pre'?h.regularStart:h.postEnd,start=session==='pre'?h.preStart:h.regularEnd;let regularClose;
 if(reference&&referenceAt&&(current.time<'09:30'||current.time>=usSessionHours(current.date,m).regularEnd)){
  const closeDate=sessionClock(referenceAt).date,closeEnd=usSessionHours(closeDate,m).regularEnd,minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3)),distance=minutes(sessionClock(referenceAt).time)-minutes(closeEnd),prior=rows.filter(p=>p.date<closeDate&&p.time>=usSessionHours(p.date,m).regularStart&&p.time<usSessionHours(p.date,m).regularEnd).at(-1),priorKnown=prior&&minutes(usSessionHours(prior.date,m).regularEnd)-minutes(prior.time)<=5,official=Date.parse(referenceAt)===m.regularMarketTime*1000;
  if(distance>=-5&&distance<=5)regularClose={status:'ok',market:'US',symbol,currency:'USD',sessionDate:closeDate,price:reference,asOf:referenceAt,sessionEnd:closeEnd,changePercent:official&&Number.isFinite(m.regularMarketChangePercent)?m.regularMarketChangePercent:priorKnown?(reference/prior.price-1)*100:null,collectedAt:now.toISOString(),source:official?'제공처 정규장 종가':'정규장 마지막 5분봉 종가'};
 }
 return{status:'ok',market:'US',symbol,currency:'USD',session,timezone:'America/New_York',sessionDate:date,sessionStart:start,sessionEnd:end,state:date<current.date?'previous':current.time>=start&&current.time<end?'open':'closed',price:last.price,asOf:last.at,referencePrice:reference,referenceAt,referenceLabel:session==='pre'?'전일 정규장 종가 대비':'당일 정규장 종가 대비',changePercent:reference?100*(last.price/reference-1):null,regularClose,points,candles,history,intervalMinutes:5,collectedAt:now.toISOString(),source:'https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/chart/'};
}
export const parsePremarket=(raw,symbol,now=new Date())=>parseUsSession(raw,symbol,now,'pre');
export async function collectUsSession({market,symbol,historyRange},fetcher=fetch,now=new Date(),forced){
 if(market!=='US')return{status:'not_applicable'};
 const yahooSymbol=symbol.replaceAll('.','-'),current=sessionClock(now);
 let session=forced||usSessionChoice(now),hours=usSessionHours(current.date),history=[],coverage={};
 try{
  const get=async range=>{
   const u='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(yahooSymbol)+'?'+new URLSearchParams({range,interval:'5m',includePrePost:'true'});
   const response=await fetcher(u,{headers:{'User-Agent':'Mozilla/5.0',Accept:'application/json'},signal:AbortSignal.timeout(5200)});
   if(!response.ok)throw Error('Extended session HTTP '+response.status);
   const result=usObservations(await response.json(),yahooSymbol,now);
   if(!result.rows.length)throw Error('Empty extended history');
   return {...result,range};
  };
  const {rows,meta,range}=await(historyRange==='1mo'?get('1mo').catch(()=>get('5d')):get('5d'));
  session=forced||usSessionChoice(now,meta);
  hours=usSessionHours(current.date,meta);
  history=usExtendedHistory(rows,meta);
  coverage={historyRange:range,historyFrom:rows[0].date,instrumentType:meta.instrumentType,
   delayMinutes:Number.isFinite(meta.exchangeDataDelayedBy)&&meta.exchangeDataDelayedBy>=0?meta.exchangeDataDelayedBy:null,
   historyCollectedAt:now.toISOString()};
  const data=usSessionSnapshot(rows,meta,now,session,yahooSymbol,history);
  const active=session==='pre'?current.time>='04:00'&&current.time<'09:30':current.time>=hours.regularEnd&&current.time<hours.postEnd;
  if(active&&data.sessionDate!==current.date)throw Error('Current session not yet supplied');
  return{...data,...coverage,symbol,regularClose:data.regularClose?{...data.regularClose,symbol}:undefined};
 }catch{
  return{status:'unavailable',market:'US',symbol,currency:'USD',session,sessionDate:current.date,
   sessionStart:session==='pre'?'04:00':hours.regularEnd,sessionEnd:session==='pre'?'09:30':hours.postEnd,
   ...coverage,history,intervalMinutes:5,collectedAt:now.toISOString()};
 }
}
export const collectPremarket=(request,fetcher=fetch,now=new Date())=>collectUsSession(request,fetcher,now,'pre');
