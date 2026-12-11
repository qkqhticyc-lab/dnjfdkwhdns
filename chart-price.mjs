import {sessionClock,usSessionHours} from './premarket-core.mjs';

const numeric=v=>v!=null&&String(v).trim()!==''&&/^[+-]?[\d,]+(?:\.\d+)?$/.test(String(v))&&Number.isFinite(Number(String(v).replaceAll(',','')))?Number(String(v).replaceAll(',','')):null;
const direction=percent=>percent==null?'unknown':percent>0?'up':percent<0?'down':'flat';
// Official quote comparisons can differ from historical adjusted daily closes.
export function normalizeChartQuote(raw,{market,symbol,providerSymbol,currency},now=new Date()){
 const nation={KR:'KOR',US:'USA',HK:'HKG',JP:'JPN'}[market];
 if(!nation||raw?.reutersCode!==providerSymbol||(market==='KR'?raw.itemCode:raw.symbolCode)!==symbol||raw.stockExchangeType?.nationCode!==nation)throw Error('Quote identity mismatch');
 const price=numeric(raw.closePrice),asOf=raw.localTradedAt;
 if(!(price>0)||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(asOf||'')||!Number.isFinite(Date.parse(asOf))||Date.parse(asOf)>now.getTime()+120000)throw Error('Invalid quote');
 let changePercent=numeric(raw.fluctuationsRatio);const direction=raw.compareToPreviousPrice?.code;
 if(changePercent!=null){if(['1','2'].includes(direction))changePercent=Math.abs(changePercent);if(['4','5'].includes(direction))changePercent=-Math.abs(changePercent);if(direction==='3'&&changePercent!==0)changePercent=null;}
 if(changePercent===0)changePercent=0;
 const delay=numeric(raw.delayTime??raw.stockExchangeType.delayTime);
 return{status:'ok',market,symbol,currency,price,changePercent,asOf,delayMinutes:delay!=null&&delay>=0?delay:null,collectedAt:now.toISOString()};
}
export function chartPriceSummary(data){
 const close=data?.regularClose;
 if(['ok','stale'].includes(close?.status)&&close.market===data.market&&close.symbol===data.symbol&&close.currency===data.currency&&Number.isFinite(close.price)&&close.price>0&&/^\d{4}-\d{2}-\d{2}$/.test(close.sessionDate||'')&&Number.isFinite(Date.parse(close.asOf))){
  const percent=Number.isFinite(close.changePercent)?close.changePercent:null;
  return{price:close.price,percent,direction:direction(percent),priceDate:close.asOf,sessionDate:close.sessionDate,sessionEnd:close.sessionEnd,source:'regular-close',stale:close.status==='stale'};
 }
 const quote=data?.quote;
 if(['ok','stale'].includes(quote?.status)&&quote.market===data.market&&quote.symbol===data.symbol&&quote.currency===data.currency&&Number.isFinite(quote.price)&&quote.price>0){
  const percent=Number.isFinite(quote.changePercent)?quote.changePercent:null;
  return{price:quote.price,percent,direction:direction(percent),priceDate:quote.asOf,source:'quote',stale:quote.status==='stale'};
 }
 const last=data?.bars?.at(-1);
 if(!Number.isFinite(last?.close)||last.close<=0)return null;
 return{price:last.close,percent:null,direction:'unknown',priceDate:last.date,source:'daily',stale:false};
}
export function retainRegularClose(next,previous){
 if(next?.status==='unavailable'&&['ok','stale'].includes(previous?.status)&&['market','symbol','currency','sessionDate'].every(k=>next[k]&&next[k]===previous[k]))return{...previous,status:'stale'};return next;
}

// The chart uses the same session precedence as its headline quote. A candle
// fallback must come from a completed bar and is identified as a close.
export function chartAxisPrice(data){
 const summary=chartPriceSummary(data);
 const bar=completedBarPrice(data);
 return summary&&summary.source!=='daily'?{...summary,lastClose:bar?.lastClose||null}:bar;
}

function completedBarPrice(data){
 const last=data?.bars?.findLast(bar=>!bar.provisional&&Number.isFinite(bar.close)&&bar.close>0);
 const lastClose=last?{price:last.close,at:last.date||last.end||last.asOf}:null;
 return lastClose?{price:lastClose.price,priceDate:lastClose.at,source:'bar-close',direction:'unknown',
  stale:data.status==='stale'||data.frameInfo?.status==='stale',lastClose}:null;
}

export function activeChartExtended(data,now=new Date()){
 const session=data.extendedSession||data.premarket;
 if(data.market!=='US'||!['pre','post'].includes(session?.session)||session.state!=='open'||!['ok','stale'].includes(session.status)||
    session.market!==data.market||session.symbol!==data.symbol||session.currency!==data.currency||
    !Number.isFinite(session.price)||session.price<=0)return null;
 const at=Date.parse(session.asOf);
 if(!Number.isFinite(at)||at>now.getTime()+60000)return null;
 const current=sessionClock(now),traded=sessionClock(at),hours=usSessionHours(current.date);
 const pre=session.session==='pre',start=pre?hours.preStart:(session.sessionStart||hours.regularEnd);
 const end=pre?hours.regularStart:(session.sessionEnd||hours.postEnd);
 if(current.date!==session.sessionDate||traded.date!==current.date||
    current.time<start||current.time>=end||traded.time<start||traded.time>=end)return null;
 return session;
}

export function chartExtendedPanelSession(data,now=new Date(),keepClosed=false){
 const session=data?.extendedSession||data?.premarket;
 if(data?.market==='US'&&session?.session==='pre'){
  const {date,time}=sessionClock(now),{regularStart,regularEnd}=usSessionHours(date);
  if(time>=regularStart&&time<regularEnd)return keepClosed&&session.sessionDate===date?
   {...session,state:'closed'}:{status:'not_applicable'};
 }
 return session;
}

export function chartAxisPrices(data,now=new Date(),session=activeChartExtended(data,now)){
 const base=chartAxisPrice(data);
 if(!session)return base?[base]:[];
 const pre=session.session==='pre';
 const close=base?.source==='regular-close'&&(pre?base.sessionDate<session.sessionDate:base.sessionDate===session.sessionDate)?base:completedBarPrice(data);
 const percent=Number.isFinite(session.changePercent)?session.changePercent:null;
 const extended={source:pre?'premarket':'afterhours',price:session.price,priceDate:session.asOf,percent,direction:direction(percent),
  stale:session.status==='stale'};
 return close?[close,extended]:[extended];
}
