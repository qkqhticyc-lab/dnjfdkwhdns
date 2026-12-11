import {chartSymbols} from './quotes-core.mjs';
import {chartInstrument,isChartInstrumentMarket} from './chart-instruments.mjs';

export const SHORT_FRAMES={fiveMinute:{label:'5분봉',minutes:5,role:'세부 돌파·재테스트'},
  fifteenMinute:{label:'15분봉',minutes:15,role:'매물대·트랩 기본 분석'},
  thirtyMinute:{label:'30분봉',minutes:30,role:'추세 지속·전환'},
  oneHour:{label:'1시간봉',minutes:60,role:'주요 추세·지지저항'}};
export const NQ_CHART=chartInstrument('FUT','NQ=F');
const zones={KR:'Asia/Seoul',US:'America/New_York',JP:'Asia/Tokyo',HK:'Asia/Hong_Kong',
  FUT:'America/Chicago',INDEX:'America/Chicago',CRYPTO:'UTC'};
const currencies={KR:['KRW'],US:['USD'],JP:['JPY'],HK:['HKD','CNY','USD'],FUT:['USD'],INDEX:['USD'],CRYPTO:['USD']};
const delayedOpen=new Set(['2025-01-02','2025-11-13','2026-01-02','2026-11-19']);
const delayedKrxClose=new Set(['2025-11-13','2026-11-19']);
const formatters=new Map();
const dateFormatters=new Map();
function localDate(at,zone){
  if(!dateFormatters.has(zone))dateFormatters.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone}));
  return dateFormatters.get(zone).format(new Date(at*1000));
}
function clock(at,zone){
  if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}));
  const time=formatters.get(zone).format(new Date(at*1000));return +time.slice(0,2)*60+ +time.slice(3);
}
const nextDate=(date,days)=>new Date(Date.parse(date+'T00:00Z')+days*86400000).toISOString().slice(0,10);
const epoch=date=>Math.floor(date.getTime()/1000);
const positive=n=>Number.isFinite(n)&&n>0;
const iso=at=>new Date(at*1000).toISOString();
function wall(date,mins,zone){
  const utc=Date.parse(date+'T00:00:00Z')/1000+mins*60;
  let at=utc;
  for(let i=0;i<3;i++){
    const dateHere=localDate(at,zone),seconds=(Date.parse(dateHere)-Date.parse(date))/1000+clock(at,zone)*60;
    at+=mins*60-seconds;
  }
  return at;
}

export function chartSeriesSymbols(request){
  if(!currencies[request.market]?.includes(request.currency))throw Error('Invalid currency');
  if(isChartInstrumentMarket(request.market)){
    const instrument=chartInstrument(request.market,request.symbol);
    if(!instrument)throw Error('Unsupported chart instrument');
    return [instrument.symbol];
  }
  return chartSymbols(request.market,request.symbol,request.exchange);
}

function equitySessions(meta,market){
  const zone=zones[market],raw=Array.isArray(meta.tradingPeriods)?meta.tradingPeriods:meta.tradingPeriods?.regular;
  if(!Array.isArray(raw))throw Error('Missing equity sessions');
  const unique=new Map();
  const lunch={JP:[690,750],HK:[720,780]}[market],last={KR:930,JP:930,HK:960,US:960,INDEX:915}[market];
  for(const p of raw.flat(3)){
    if(!p||!positive(p.start)||!positive(p.end)||p.end<=p.start||p.end-p.start>=86400)continue;
    const date=localDate(p.start,zone),opening=clock(p.start,zone);
    const start=market==='INDEX'?Math.max(p.start,wall(date,135,zone)):
      market==='KR'&&opening===540&&delayedOpen.has(date)?p.start+3600:p.start;
    const end=Math.min(p.end,p.start+(last-opening)*60);
    const times=lunch?[[start,Math.min(end,wall(date,lunch[0],zone))],[Math.max(start,wall(date,lunch[1],zone)),end]]:[[start,end]];
    for(const [part,[a,b]] of times.entries())if(a<b)unique.set(a,{start:a,end:b,date,part});
  }
  return [...unique.values()].sort((a,b)=>a.start-b.start);
}

const equityFutures=new Set(['NQ=F','ES=F','YM=F']);
// CME Globex holiday hours are product-specific. Times here are America/Chicago.
// https://www.cmegroup.com/trading-hours
const equityHolidayClose={
  '2026-01-01':null,'2026-01-19':720,'2026-02-16':720,'2026-04-03':495,
  '2026-05-25':720,'2026-06-19':720,'2026-07-03':720,'2026-09-07':720,
  '2026-11-26':720,'2026-11-27':735,'2026-12-24':735,'2026-12-25':null,'2027-01-01':null
};
const metalsHolidayClose={
  '2026-01-01':null,'2026-04-03':null,'2026-06-19':720,'2026-07-03':720,'2026-09-07':810,
  '2026-11-26':810,'2026-11-27':825,'2026-12-25':null,'2027-01-01':null
};
function futuresClose(date,symbol){
  const calendar=equityFutures.has(symbol)?equityHolidayClose:metalsHolidayClose;
  return Object.hasOwn(calendar,date)?calendar[date]:960;
}
function futuresSessions(times,symbol){
  const zone=zones.FUT,dates=[];
  for(const at of times){
    if(!positive(at))continue;
    const date=localDate(at,zone),minutes=clock(at,zone);
    if(minutes>=960&&minutes<1020)continue;
    const tradeDate=minutes>=1020?nextDate(date,1):date,weekday=new Date(tradeDate+'T00:00Z').getUTCDay();
    if(weekday===0||weekday===6)continue;
    dates.push(tradeDate);
  }
  dates.sort();
  const sessions=[];
  for(let date=dates[0];date&&date<=dates.at(-1);date=nextDate(date,1)){
    const day=new Date(date+'T00:00Z').getUTCDay(),close=futuresClose(date,symbol);
    if(!day||day===6||close==null)continue;
    sessions.push({start:wall(nextDate(date,-1),1020,zone),end:wall(date,close,zone),date,part:0});
  }
  return sessions;
}

function cryptoSessions(times){
  const dates=new Set(times.filter(positive).map(at=>Math.floor(at/86400)*86400));
  return [...dates].sort((a,b)=>a-b).map(start=>({start,end:start+86400,date:iso(start).slice(0,10),part:0}));
}

function matchesVenue(meta,request){
  const instrument=chartInstrument(request.market,request.symbol);
  if(!instrument)return meta.exchangeTimezoneName===zones[request.market]&&
    !['INDEX','FUTURE','CRYPTOCURRENCY'].includes(meta.instrumentType);
  if(meta.exchangeName!==instrument.venue)return false;
  if(request.market==='FUT')return ['FUTURE','ALTSYMBOL'].includes(meta.instrumentType)&&
    ['America/New_York','America/Chicago'].includes(meta.exchangeTimezoneName);
  return meta.exchangeTimezoneName===zones[request.market]&&
    meta.instrumentType===(request.market==='CRYPTO'?'CRYPTOCURRENCY':'INDEX');
}

function futuresClosedCutoff(cutoff,now,symbol){
  const zone=zones.FUT,date=localDate(cutoff,zone),closing=futuresClose(date,symbol);
  if(closing==null)return cutoff;
  const close=wall(date,closing,zone);
  return cutoff>=close-60&&cutoff<close&&epoch(now)>=close?close:cutoff;
}

function verifiedResult(payload,request,symbol,granularity){
  const result=payload?.chart?.result?.[0],meta=result?.meta,quote=result?.indicators?.quote?.[0];
  if(payload?.chart?.error||meta?.symbol?.toUpperCase()!==symbol||meta.currency!==request.currency||
     !matchesVenue(meta,request)||
     meta.dataGranularity!==granularity||!Array.isArray(result.timestamp)||result.timestamp.length>20000||!quote)
    throw Error('Incorrect series identity or interval');
  return {meta,quote,times:result.timestamp};
}

export function parseIntradaySource(payload,request,symbol,baseMinutes,now=new Date()){
  const {meta,quote,times}=verifiedResult(payload,request,symbol,baseMinutes+'m');
  const sessions=request.market==='FUT'?futuresSessions(times,symbol):request.market==='CRYPTO'?cryptoSessions(times):equitySessions(meta,request.market);
  if(!sessions.length||!positive(meta.regularMarketTime))throw Error('Trading session data unavailable');
  const observed=Math.min(epoch(now),meta.regularMarketTime);
  const cutoff=request.market==='FUT'?futuresClosedCutoff(observed,now,symbol):observed,bars=new Map();
  for(const [i,start] of times.entries()){
    const open=quote.open?.[i],high=quote.high?.[i],low=quote.low?.[i],close=quote.close?.[i],volume=quote.volume?.[i];
    if(!positive(start)||start>cutoff||![open,high,low,close].every(positive)||
       high<Math.max(open,low,close)||low>Math.min(open,close))continue;
    bars.set(start,{open,high,low,close,volume:request.market!=='INDEX'&&Number.isFinite(volume)&&volume>=0?volume:null});
  }
  return {meta,cutoff,sessions,bars,step:baseMinutes*60};
}

export function aggregateIntradaySeries(source,minutes){
  const {bars,sessions,cutoff,step}=source,size=minutes*60;
  if(size<step||size%step)throw Error('Cannot split bars');
  const history=[];
  let missing=0,gap=false;
  const earliest=Math.min(...bars.keys());
  for(const session of sessions){
    for(let start=session.start;start<Math.min(session.end,cutoff);start+=size){
      if(start<earliest)continue;
      const end=Math.min(start+size,session.end),provisional=end>cutoff;
      const parts=[];
      for(let i=start;i<end&&i<=cutoff;i+=step){
        if(i>=session.pauseAt&&i<session.end-step)continue;
        if(i===session.end-step&&session.pauseAt!=null&&cutoff<session.end)continue;
        parts.push(bars.get(i));
      }
      if(!parts.length)continue;
      if(parts.some(p=>!p)){gap=true;missing++;continue;}
      const volume=parts.every(p=>p.volume!=null)?parts.reduce((sum,p)=>sum+p.volume,0):null;
      history.push([start,end,parts[0].open,Math.max(...parts.map(p=>p.high)),Math.min(...parts.map(p=>p.low)),
        parts.at(-1).close,volume,(provisional?1:0)|(gap?2:0)|(parts.at(-1).auction?4:0),session.part*100+Math.floor((start-session.start)/size),session.date]);
      gap=false;
    }
  }
  return {rows:history,missing,sourceThrough:history.length?iso(Math.min(history.at(-1)[1],cutoff)):null};
}

export function parseKrxFiveMinute(raw,reference,now){
  const chart=raw?.result,session=reference?.sessions.at(-1),pattern=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/;
  if(raw?.isSuccess!==true||chart?.stockExchangeType!=='KRX'||!session||!Array.isArray(chart.priceInfos))return null;
  const start=pattern.exec(chart.openTime||'');
  if(!start||start.slice(1,4).join('-')!==session.date)return null;
  const zone=zones.KR,opening=Math.max(+start[4]*60+ +start[5],clock(session.start,zone)),regularEnd=delayedKrxClose.has(session.date)?990:930;
  const startAt=wall(session.date,opening,zone),end=wall(session.date,regularEnd,zone);
  const pauseAt=end-600,bars=new Map();
  let matched=0,through=0;
  for(const p of chart.priceInfos){
    const t=pattern.exec(p.localDateTime||''),price=p.currentPrice;
    if(!t||t.slice(1,4).join('-')!==session.date||+t[6]!==0)continue;
    const minute=+t[4]*60+ +t[5],at=startAt+(minute-opening)*60;
    const auction=at===end;
    if(at<startAt||at>=pauseAt&&!auction||(at-startAt)%300!==0||at>epoch(now)||
       ![p.openPrice,p.highPrice,p.lowPrice,price].every(positive)||
       p.highPrice<Math.max(p.openPrice,price)||p.lowPrice>Math.min(p.openPrice,price))continue;
    const source=reference.bars.get(at);
    if(source?.open===p.openPrice&&source?.close===price)matched++;
    bars.set(auction?end-300:at,{open:p.openPrice,high:p.highPrice,low:p.lowPrice,close:price,
      volume:Number.isFinite(p.accumulatedTradingVolume)&&p.accumulatedTradingVolume>=0?p.accumulatedTradingVolume:null,auction});
    through=Math.max(through,at+(auction?0:300));
  }
  const reported=Date.parse(String(chart.localDateTimeNow||'').replace(pattern,'$1-$2-$3T$4:$5:$6+09:00'))/1000;
  const cutoff=Math.min(epoch(now),through,Number.isFinite(reported)?reported:Infinity);
  if(matched<2||cutoff<=startAt||!bars.size)return null;
  return {bars,cutoff,step:300,sessions:[{start:startAt,end,pauseAt,date:session.date,part:0}]};
}

function dailySeries(payload,request,symbol,now){
  const {meta,times,quote}=verifiedResult(payload,request,symbol,'1d');
  const observed=Math.min(epoch(now),meta.regularMarketTime);
  const cutoff=request.market==='FUT'?futuresClosedCutoff(observed,now,symbol):observed,rows=[],used=new Set();
  for(const [i,at] of times.entries()){
    const open=quote.open?.[i],high=quote.high?.[i],low=quote.low?.[i],close=quote.close?.[i],volume=quote.volume?.[i];
    if(!positive(at)||at>cutoff||![open,high,low,close].every(positive)||high<Math.max(open,low,close)||low>Math.min(open,close))continue;
    const zone=zones[request.market],day=localDate(at,zone),date=request.market==='FUT'&&clock(at,zone)>=1020?nextDate(day,1):day;
    const futuresEnd=request.market==='FUT'?futuresClose(date,symbol):960;
    if(used.has(date)||futuresEnd==null)continue;used.add(date);
    const session=meta.currentTradingPeriod?.regular;
    const defaultEnd=request.market==='CRYPTO'?1440:request.market==='INDEX'?915:
      request.market==='KR'&&delayedKrxClose.has(date)?990:['KR','JP'].includes(request.market)?930:futuresEnd;
    const end=session?.end&&localDate(session.end-1,zone)===date&&session.end-at<86400&&!['FUT','KR','CRYPTO'].includes(request.market)?
      session.end:wall(date,defaultEnd,zone);
    rows.push([at,end,open,high,low,close,request.market!=='INDEX'&&Number.isFinite(volume)&&volume>=0?volume:null,end>cutoff?1:0,0,date]);
  }
  return {meta,cutoff,series:{rows,missing:0,sourceThrough:rows.length?iso(Math.min(rows.at(-1)[1],cutoff)):null}};
}

export function decodeSeries(series,{daily=false}={}){
  return (series?.rows||[]).map(([start,end,open,high,low,close,volume,flags,bucket,sessionDate])=>({
    asOf:daily?sessionDate:iso(end),start:iso(start),end:iso(end),open,high,low,close,volume,sessionDate,
    provisional:(flags&1)!==0,...(flags&2?{gapBefore:true}:{}),...(flags&4?{closingAuction:true}:{}),
    ...(!daily?{bucket,durationMinutes:(end-start)/60}:{})
  }));
}

function frameWithKrx(source,minutes,krx){
  const series=aggregateIntradaySeries(source,minutes);
  if(!krx)return series;
  const primary=aggregateIntradaySeries(krx,minutes),tradeDate=krx.sessions[0].date;
  if(!primary.rows.length||Date.parse(primary.sourceThrough)<Date.parse(series.sourceThrough))return series;
  return {...primary,rows:[...series.rows.filter(row=>row[9]<tradeDate),...primary.rows],
    missing:series.missing+primary.missing,krxSessionDate:tradeDate};
}

export async function collectChartSeries(request,fetcher=fetch,now=new Date()){
  const instrument=chartInstrument(request.market,request.symbol);
  for(const symbol of chartSeriesSymbols(request)){
    const frames={};
    const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?';
    const get=async (interval,params)=>{
      const r=await fetcher(url+new URLSearchParams({...params,interval,includePrePost:'false'}),
        {headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error('Series HTTP '+r.status);
      return r.json();
    };
    const end=epoch(now),settled=await Promise.allSettled([
      get('5m',{range:'1mo'}).then(p=>parseIntradaySource(p,request,symbol,5,now)),
      get('15m',{period1:String(end-58*86400),period2:String(end)}).then(p=>parseIntradaySource(p,request,symbol,15,now)),
      get('1d',{range:instrument?'2y':'6mo'}).then(p=>dailySeries(p,request,symbol,now)),
      ...(request.market==='KR'?[fetcher('https://m.stock.naver.com/front-api/chart/domesticPriceByTime/marketInfo?'+
        new URLSearchParams({chartInfoType:'item',reutersCode:request.symbol,timeFrame:'minute5',exchangeType:'KRX'}),
        {signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}}).then(r=>r.ok?r.json():null)]:[])
    ]);
    const five=settled[0].value,fifteen=settled[1].value;
    const daily=settled[2].value;
    if(!five&&!fifteen&&!daily?.series.rows.length)continue;
    const krx=five&&settled[3]?.value?parseKrxFiveMinute(settled[3].value,five,now):null;
    for(const [key,{minutes}] of Object.entries(SHORT_FRAMES)){
      const source=minutes===5?five:(fifteen||five);
      if(source)frames[key]=frameWithKrx(source,minutes,krx);
    }
    if(fifteen||five)frames.fourHour=frameWithKrx(fifteen||five,240,krx);
    if(daily)frames.daily=daily.series;
    if(!Object.values(frames).some(f=>f.rows.length))continue;
    const {meta}=five||fifteen||daily;
    const cutoff=Math.min(meta.regularMarketTime,epoch(now));
    const prior=request.market==='CRYPTO'?daily?.series.rows.findLast(row=>row[9]<localDate(cutoff,zones.CRYPTO)&&!(row[7]&1))?.[5]:
      instrument?meta.previousClose:null;
    const changePercent=positive(prior)?(meta.regularMarketPrice/prior-1)*100:
      request.market!=='CRYPTO'&&Number.isFinite(meta.regularMarketChangePercent)?meta.regularMarketChangePercent:null;
    const delay=Number.isFinite(meta.exchangeDataDelayedBy)&&meta.exchangeDataDelayedBy>=0?meta.exchangeDataDelayedBy:null;
    const quote=positive(meta.regularMarketPrice)?{status:'ok',market:request.market,symbol:request.symbol,
      currency:request.currency,price:meta.regularMarketPrice,asOf:iso(cutoff),delayMinutes:delay,
      changePercent}:null;
    return {schemaVersion:1,market:request.market,symbol:request.symbol,currency:request.currency,frames,
      providerSymbol:symbol,instrumentType:meta.instrumentType,exchange:instrument?.exchange||meta.fullExchangeName||request.exchange||meta.exchangeName,
      name:instrument?.name||meta.longName||meta.shortName||request.symbol,quote,timezone:zones[request.market],
      ...(instrument?{unit:instrument.unit,digits:instrument.digits}:{}),
      delayMinutes:delay,collectedAt:now.toISOString(),source:'https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/chart/'};
  }
  throw Error('No verified market candles');
}
