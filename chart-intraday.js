import {SHORT_FRAMES,decodeSeries} from './intraday-feed.mjs';
import {analyzeStrategy} from './strategy-core.mjs';
import {chartInstrument,isChartInstrumentMarket} from './chart-instruments.mjs';

export const chartFrameLabels={daily:'일봉',weekly:'주봉',fourHour:'4시간봉',
  ...Object.fromEntries(Object.entries(SHORT_FRAMES).map(([key,{label}])=>[key,label]))};
export const shortFrameKeys=Object.keys(SHORT_FRAMES);
export const frameRoutes={...Object.fromEntries(Object.entries(SHORT_FRAMES).map(([key,{minutes}])=>[minutes===60?'1h':minutes+'m',key])), '4h':'fourHour','1w':'weekly'};
const kst=at=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
export function seriesTime(data){
  const at=data.frameInfo.sourceThrough,delay=data.quote?.delayMinutes;
  const quality=data.frameInfo.status==='stale'?'이전 조회 자료':delay===0?'제공처 실시간':delay>0?delay+'분 지연':'제공처 지연 여부 미확인';
  return [at?'봉 기준 '+kst(at):'봉 자료 미제공',data.collectedAt?'수집 '+kst(data.collectedAt)+' KST':'',quality].filter(Boolean).join(' · ');
}

export function chartIntradayClient(url,headers){
  const cached=new Map(),models=new WeakMap(),histories=new WeakMap(),lastFrames=new Map();
  const rows=(bundle,key)=>{
    if(!histories.has(bundle))histories.set(bundle,{});
    const memo=histories.get(bundle);
    return memo[key]??=decodeSeries(bundle.frames[key],{daily:key==='daily'});
  };
  function fetchBundle(stock){
    const key=[stock.market,stock.symbol,stock.currency,stock.exchange].join(':');
    const last=cached.get(key);
    if(last&&Date.now()<last.expires)return last.request;
    const u=new URL(url+'/functions/v1/chart-intraday');
    for(const field of ['market','symbol','currency','exchange'])u.searchParams.set(field,stock[field]||'');
    const entry={expires:Infinity,request:fetch(u,{headers,signal:AbortSignal.timeout(18000)}).then(async response=>{
      if(!response.ok)throw Error('Intraday HTTP '+response.status);
      const bundle=await response.json();
      const instrument=chartInstrument(stock.market,stock.symbol);
      if(bundle.schemaVersion!==1||bundle.market!==stock.market||bundle.symbol!==stock.symbol||bundle.currency!==stock.currency||!bundle.frames||
         (isChartInstrumentMarket(stock.market)&&(!instrument||bundle.providerSymbol!==instrument.symbol||
           bundle.exchange!==instrument.exchange)))throw Error('Unverified intraday data');
      entry.expires=Date.now()+22000;
      return bundle;
    }).catch(error=>{if(cached.get(key)===entry)cached.delete(key);throw error;})};
    if(cached.size>=8)cached.delete(cached.keys().next().value);
    cached.set(key,entry);return entry.request;
  }
  function frame(bundle,key){
    if(!models.has(bundle))models.set(bundle,{});
    const memo=models.get(bundle);
    if(memo[key])return memo[key];
    const {frames,extendedSession,...stock}=bundle,series=frames[key],bars=rows(bundle,key);
    const {minutes}=SHORT_FRAMES[key]||{};
    const sessionNote=({
      FUT:'근월물 연속 선물 · 시카고 현지 시간 · 선물 교체에 따른 가격 차이 가능',
      INDEX:'Cboe VIX 현물 지수 · 시카고 현지 시간 · 거래량 미제공',
      CRYPTO:'USD 현물 종합 시세 · 주말 포함 24시간 · UTC 기준'
    })[bundle.market]||'정규장 봉 · 장외 시세 별도 표시 · 거래소 현지 시간';
    const koreanCoverage=stock.market==='KR'&&minutes?
      (series?.krxSessionDate?'최근 '+series.krxSessionDate+' KRX 정규장 · 이전 Yahoo 분봉은 마감 구간 미제공':'KRX 마감 구간 미수신 · Yahoo 분봉 기준'):'';
    const frameInfo={timeframe:key==='daily'?'1d':key==='fourHour'?'4h':minutes+'m',sourceThrough:series?.sourceThrough,
      source:bundle.source,timezone:bundle.timezone,gaps:series?.missing||0,sessionNote,
      status:!bars.length?'unavailable':(series?.stale||bundle.status==='stale')?'stale':'ok',
      reason:bars.length?[series.missing?series.missing+'개 원본 구간 누락 · 해당 봉 생략':'',koreanCoverage].filter(Boolean).join(' · '):
        '이 시간봉의 제공처 자료가 없습니다.'};
    const identity=[bundle.market,bundle.symbol,bundle.currency,bundle.providerSymbol,key].join(':');
    const priorFrame=lastFrames.get(identity),encoded=series?.rows||[];
    const identical=priorFrame?.encoded.length===encoded.length&&
      encoded.every((row,i)=>row.length===priorFrame.encoded[i].length&&row.every((v,j)=>v===priorFrame.encoded[i][j]));
    let guide=priorFrame?.guide;
    if(!identical){
      const computed=analyzeStrategy(bars,{observedIndicators:key!=='daily'});
      guide={...computed,frames:computed.frames.map((point,index)=>({...point,start:bars[index].start,end:bars[index].end,
        sessionDate:bars[index].sessionDate,closingAuction:bars[index].closingAuction}))};
    }
    const retained=identical?priorFrame.bars:bars;
    lastFrames.delete(identity);lastFrames.set(identity,{encoded,bars:retained,guide});
    if(lastFrames.size>24)lastFrames.delete(lastFrames.keys().next().value);
    let quote=stock.quote;
    const dailyRows=rows(bundle,'daily'),currentDay=bars.at(-1)?.sessionDate,prior=dailyRows.findLast(bar=>bar.sessionDate<currentDay&&!bar.provisional);
    if(quote&&quote.changePercent==null&&prior&&(!series?.sourceThrough||Date.parse(quote.asOf)>=Date.parse(series.sourceThrough))) {
      quote={...quote,changePercent:(quote.price/prior.close-1)*100};
    }
    return memo[key]={...stock,frame:key,frameInfo,bars:retained,guide,quote,extendedSession,regularClose:extendedSession?.regularClose,
      dailyCloses:stock.market==='US'?dailyRows:undefined};
  }
  return {fetchBundle,frame,rows};
}
