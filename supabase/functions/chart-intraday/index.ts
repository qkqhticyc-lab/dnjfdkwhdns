import {chartSeriesSymbols,collectChartSeries} from '../../../intraday-feed.mjs';
import {collectExtendedSession,retainExtendedSession} from '../stock-chart/extended-session-core.mjs';

const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type',
  'Access-Control-Allow-Methods':'GET, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,
  'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
type Bundle=Awaited<ReturnType<typeof collectChartSeries>>;
type Snapshot=Bundle&{status:string;extendedSession:ReturnType<typeof retainExtendedSession>};
const cache=new Map<string,{data:Snapshot;expires:number}>();
const pending=new Map<string,Promise<Snapshot>>();

function shareKrxRequest():typeof fetch{
  const requests=new Map<string,Promise<Response>>();
  return (input,init)=>{
    if(typeof input!=='string'||!input.startsWith('https://m.stock.naver.com/front-api/chart/domesticPriceByTime/marketInfo?'))
      return fetch(input,init);
    if(!requests.has(input))requests.set(input,fetch(input,init));
    return requests.get(input)!.then(response=>response.clone());
  };
}

Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='GET')return json({status:'method_not_allowed'},405);
  const q=new URL(req.url).searchParams;
  const stock={market:q.get('market')||'',symbol:q.get('symbol')||'',currency:q.get('currency')||'',exchange:q.get('exchange')||''};
  let symbols:string[];
  try{if(stock.exchange.length>60)throw Error();symbols=chartSeriesSymbols(stock);}
  catch{return json({status:'invalid_symbol'},400);}
  const key=[stock.market,stock.symbol,stock.currency,...symbols].join(':');
  const last=cache.get(key);
  if(last&&Date.now()<last.expires)return json(last.data);
  let request=pending.get(key);
  if(!request){
    if(pending.size>=12)return last?json({...last.data,status:'stale'}):json({status:'busy'},503);
    request=(async()=>{
      const now=new Date(),fetchSource=shareKrxRequest();
      const [series,session]=await Promise.all([
        collectChartSeries(stock,fetchSource,now),
        collectExtendedSession({...stock,historyRange:'1mo'},fetchSource,now).catch(()=>null)
      ]);
      for(const [frame,history] of Object.entries(last?.data.frames||{}) as [string,Bundle['frames'][string]][]){
        const current=series.frames[frame];
        if(last?.data.providerSymbol===series.providerSymbol&&history.rows.length&&
           (!current?.rows.length||Date.parse(current.sourceThrough||'')<Date.parse(history.sourceThrough||''))){
          series.frames[frame]={...history,stale:true};
        }
      }
      const data={...series,status:'ok',extendedSession:stock.market==='US'?retainExtendedSession(session,last?.data.extendedSession):session};
      cache.delete(key);cache.set(key,{data,expires:Date.now()+27000});
      if(cache.size>18)cache.delete(cache.keys().next().value!);
      return data;
    })().finally(()=>pending.delete(key));
    pending.set(key,request);
  }
  try{return json(await request);}
  catch{return last?json({...last.data,status:'stale'}):json({status:'source_unavailable'},502);}
});
