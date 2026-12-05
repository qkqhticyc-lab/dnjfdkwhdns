import {chartSymbols,localDate} from '../stock-chart/quotes-core.mjs';

const zones={KR:'Asia/Seoul',US:'America/New_York',JP:'Asia/Tokyo',HK:'Asia/Hong_Kong'};
const currencies={KR:['KRW'],US:['USD'],JP:['JPY'],HK:['HKD','CNY','USD']};
const fundTypes=new Set(['ETF','ETN']);

export function structureSymbols({market,symbol,exchange,currency}){
  if(!currencies[market]?.includes(currency))throw Error('Invalid chart currency');
  return chartSymbols(market,symbol,exchange);
}

export function normalizeStructureMetadata(payload,request,providerSymbol){
  const result=payload?.chart?.result?.[0],meta=result?.meta,zone=zones[request.market];
  if(payload?.chart?.error||meta?.symbol?.toUpperCase()!==providerSymbol.toUpperCase()||
     meta.exchangeTimezoneName!==zone||meta.currency!==request.currency||
     meta.dataGranularity!=='1d'||!result.timestamp?.length)throw Error('Corporate action identity unavailable');
  const splits=new Map();
  for(const action of Object.values(result.events?.splits||{})){
    if(![action.date,action.denominator,action.numerator].every(n=>Number.isFinite(n)&&n>0))continue;
    const date=localDate(action.date,zone),factor=action.denominator/action.numerator;
    if(factor!==1)splits.set(date,{date,factor});
  }
  const quote=result.indicators?.quote?.[0],knownGaps=[];
  for(let i=1;i<result.timestamp.length;i++){
    const open=quote?.open?.[i],previous=quote?.close?.[i-1],at=result.timestamp[i];
    if(![open,previous,at].every(n=>Number.isFinite(n)&&n>0))continue;
    const ratio=open/previous;
    if(Math.abs(Math.log(ratio))>=Math.log(1.47))knownGaps.push({date:localDate(at,zone),ratio});
  }
  const name=meta.longName||meta.shortName||'';
  const leveraged=fundTypes.has(meta.instrumentType)&&
    /(?:\b[2-9](?:\.\d+)?\s*[x×]\b|\bultra(?:pro|short)?\b|\bleveraged\b|레버리지|ブル[２３23]倍|ベア[２３23]倍)/i.test(name);
  return {status:'ok',market:request.market,symbol:request.symbol,currency:request.currency,
    splits:[...splits.values()].sort((a,b)=>a.date.localeCompare(b.date)),knownGaps,name,leveraged,
    source:'https://finance.yahoo.com/quote/'+encodeURIComponent(providerSymbol)+'/history/'};
}

export async function collectStructureMetadata(request,fetcher=fetch){
  for(const symbol of structureSymbols(request)){
    try{
      const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+
        '?range=2y&interval=1d&events=splits';
      const r=await fetcher(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},
        signal:AbortSignal.timeout(4500)});
      if(r.ok)return normalizeStructureMetadata(await r.json(),request,symbol);
    }catch{}
  }
  return {status:'unavailable',market:request.market,symbol:request.symbol,currency:request.currency,splits:[]};
}
