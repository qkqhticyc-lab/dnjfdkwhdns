import{sessionClock,collectUsSession}from'./premarket-core.mjs';
const positive=v=>Number.isFinite(v)&&v>0,num=v=>v!=null&&String(v).trim()!==''&&/^[+-]?[\d,]+(?:\.\d+)?$/.test(String(v))?Number(String(v).replaceAll(',','')):null;
const dateTime=s=>/^\d{14}$/.test(s||'')?s.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/,'$1-$2-$3T$4:$5:$6+09:00'):null;
export function parseKrxRegularClose(raw,symbol,now=new Date(),date=sessionClock(now,'Asia/Seoul').date){
 const base={status:'unavailable',market:'KR',symbol,currency:'KRW',sessionDate:date,collectedAt:now.toISOString()};
 if(raw?.isSuccess!==true||raw.result?.stockExchangeType!=='KRX')return base;
 // The daily close and current KRX quote can include KRX after-hours trades.
 // Use the explicitly observed 15:30 closing-auction price, never a 15:25 proxy.
 const chart=raw.result,p=chart.priceInfos?.find(p=>p.localDateTime===date.replaceAll('-','')+'153000'),at=dateTime(p?.localDateTime);
 if(!at||Date.parse(at)>now.getTime()||!positive(p.currentPrice))return base;
 const reference=positive(chart.lastClosePrice)?chart.lastClosePrice:null;
 return{...base,status:'ok',price:p.currentPrice,asOf:new Date(at).toISOString(),changePercent:reference?(p.currentPrice/reference-1)*100:null,referencePrice:reference,sessionEnd:'15:30',source:'KRX 정규장 마감 동시호가'};
}
export function parseNxtSession(raw,detail,symbol,now=new Date()){
 const c=sessionClock(now,'Asia/Seoul'),base={market:'KR',symbol,currency:'KRW',session:'nxt',timezone:'Asia/Seoul',sessionDate:c.date,sessionStart:'15:40',sessionEnd:'20:00',referenceLabel:'전일 종가 대비',collectedAt:now.toISOString(),intervalMinutes:5,source:'https://m.stock.naver.com/domestic/stock/'+encodeURIComponent(symbol)+'/total'},snapshot=detail?.isSuccess===true?detail.result:null,q=snapshot?.nxt;
 if(snapshot?.krx?.itemCode===symbol&&!q)return{...base,status:'not_supported'};
 if(q&&(q.itemCode!==symbol||q.stockExchangeType!=='NXT'||q.isNxt!==true))throw Error('NXT identity mismatch');
 if(c.time<'15:30')return{...base,status:'not_applicable'};
 if(c.time<'15:40')return{...base,status:'waiting'};
 const chart=raw?.isSuccess===true&&raw.result?.stockExchangeType==='NXT'?raw.result:null;
 const points=(chart?.priceInfos||[]).flatMap(p=>{const at=dateTime(p.localDateTime);return at&&Date.parse(at)<=now.getTime()+60000&&p.localDateTime.slice(8)>='154000'&&p.localDateTime.slice(8)<='200000'&&positive(p.currentPrice)?[{at:new Date(at).toISOString(),price:p.currentPrice}]:[];}).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const quoteAt=Date.parse(q?.localTradedAt),quoteClock=Number.isFinite(quoteAt)?sessionClock(quoteAt,'Asia/Seoul'):null,validQuote=q&&positive(q.currentPrice)&&quoteAt<=now.getTime()+120000&&quoteClock.time>='15:40',last=points.at(-1),useQuote=validQuote&&(!last||quoteAt>=Date.parse(last.at)),asOf=useQuote?q.localTradedAt:last?.at;
 if(!asOf)return{...base,status:'unavailable'};const date=sessionClock(asOf,'Asia/Seoul').date;if(date!==c.date&&c.time<'20:00')return{...base,status:'unavailable'};
 const sessionPoints=points.filter(p=>sessionClock(p.at,'Asia/Seoul').date===date),price=useQuote?q.currentPrice:last.price;
 let change=num(q?.fluctuations),ratio=num(q?.fluctuationsRatio);if(q?.fluctuationsType==='FALLING'||q?.fluctuationsType==='LOWER_LIMIT'){if(change!==null)change=-Math.abs(change);if(ratio!==null)ratio=-Math.abs(ratio);}else if(q?.fluctuationsType==='RISING'||q?.fluctuationsType==='UPPER_LIMIT'){if(change!==null)change=Math.abs(change);if(ratio!==null)ratio=Math.abs(ratio);}
 const sameQuoteDate=validQuote&&quoteClock.date===date,reference=sameQuoteDate&&positive(q.currentPrice-change)&&change!==null?q.currentPrice-change:sessionPoints.length&&positive(chart?.lastClosePrice)?chart.lastClosePrice:null;
 return{...base,status:'ok',sessionDate:date,state:date<c.date?'previous':c.time<'20:00'?'open':'closed',price,asOf:new Date(asOf).toISOString(),referencePrice:reference,changePercent:useQuote&&ratio!==null?ratio:reference?(price/reference-1)*100:null,points:sessionPoints};
}
export async function collectNxtSession({market,symbol},fetcher=fetch,now=new Date()){
 if(market!=='KR')return{status:'not_applicable'};const c=sessionClock(now,'Asia/Seoul');if(c.time<'15:30')return{status:'not_applicable',market,symbol,session:'nxt'};
 const json=async u=>{const r=await fetcher(u,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});if(!r.ok)throw Error('NXT HTTP '+r.status);return r.json();},url='https://m.stock.naver.com/front-api/';
 const chartUrl=venue=>url+'chart/domesticPriceByTime/marketInfo?'+new URLSearchParams({chartInfoType:'item',reutersCode:symbol,timeFrame:'minute5',exchangeType:venue});
 const [detail,chart,regular]=await Promise.allSettled([json(url+'domestic/stock/detail?'+new URLSearchParams({itemCode:symbol})),c.time<'15:40'?Promise.resolve(null):json(chartUrl('NXT')),json(chartUrl('KRX'))]);
 let result;try{result=parseNxtSession(chart.status==='fulfilled'?chart.value:null,detail.status==='fulfilled'?detail.value:null,symbol,now);}catch{result={status:'unavailable',market,symbol,currency:'KRW',session:'nxt',sessionDate:c.date,sessionStart:'15:40',sessionEnd:'20:00',collectedAt:now.toISOString()};}
 return{...result,regularClose:parseKrxRegularClose(regular.status==='fulfilled'?regular.value:null,symbol,now,result.sessionDate||c.date)};
}
export const collectExtendedSession=(request,fetcher=fetch,now=new Date())=>request.market==='US'?collectUsSession(request,fetcher,now):request.market==='KR'?collectNxtSession(request,fetcher,now):Promise.resolve({status:'not_applicable'});
// Retain observations only inside the same market, symbol, session and trading date.
export function retainExtendedSession(next,previous){
 if(next?.market==='US'&&previous?.market==='US'&&next.symbol===previous.symbol&&next.currency===previous.currency&&
    next.status==='unavailable'&&!next.history?.length&&previous.history?.length)
  next={...next,history:previous.history,historyStale:true,historyRange:previous.historyRange,historyFrom:previous.historyFrom,
   historyCollectedAt:previous.historyCollectedAt||previous.collectedAt,instrumentType:previous.instrumentType,delayMinutes:previous.delayMinutes};
 if(!previous||!['ok','stale'].includes(previous.status)||!['ok','unavailable'].includes(next?.status)||!['market','symbol','session','sessionDate'].every(k=>next[k]&&next[k]===previous[k]))return next;
 if(next.status==='unavailable'||Date.parse(next.asOf)<Date.parse(previous.asOf))return{...previous,
  ...(next.regularClose?{regularClose:next.regularClose}:{}),
  ...(next.history?.length?{history:next.history,historyStale:next.historyStale}:{}),
  status:'stale',collectedAt:next.collectedAt};return next;
}
