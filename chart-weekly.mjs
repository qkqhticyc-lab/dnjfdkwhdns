import {analyzeStrategy} from './strategy-core.mjs';
import {analyzeReversal} from './reversal-core.mjs';
import {wilderRange} from './technical-core.mjs';

const dayMs=86400000;
const weekday=date=>(new Date(date+'T00:00:00Z').getUTCDay()+6)%7;
export function chartWeekStart(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return null;
  const at=Date.parse(date+'T00:00:00Z');
  return Number.isFinite(at)?new Date(at-weekday(date)*dayMs).toISOString().slice(0,10):null;
}

export function weeklyBars(daily,{today,weekends=false}){
  const weeks=new Map();
  for(const p of daily){
    const date=p.sessionDate||p.asOf||p.date,week=chartWeekStart(date);
    if(!week)continue;
    const seen=weeks.get(week),volume=Number.isFinite(p.volume)?p.volume:null;
    weeks.set(week,{
      asOf:date,date,weekStart:week,open:seen?.open??p.open,
      high:Math.max(seen?.high??p.high,p.high),low:Math.min(seen?.low??p.low,p.low),close:p.close,
      volume:seen?(seen.volume==null||volume==null?null:seen.volume+volume):volume,
      provisional:!!p.provisional,
      ...(p.end?{end:p.end}:{}),
      ...((seen?.gapBefore||p.gapBefore)?{gapBefore:true}:{})
    });
  }
  const rows=[...weeks.values()],last=rows.at(-1);
  if(last?.weekStart===chartWeekStart(today)){
    const finalDay=weekends?6:4;
    if(weekday(last.date)<finalDay&&weekday(today)<=finalDay)last.provisional=true;
  }
  return rows;
}

export function weeklyChart(daily,now=new Date()){
  const timezone=daily.frameInfo.timezone||'UTC';
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:timezone}).format(now);
  const weekends=daily.market==='CRYPTO',bars=weeklyBars(daily.bars,{today,weekends});
  return {...daily,frame:'weekly',bars,asOf:bars.at(-1)?.asOf||null,
    guide:analyzeStrategy(bars),metrics:wilderRange(bars),reversal:analyzeReversal(bars),
    frameInfo:{...daily.frameInfo,timeframe:'1w',
      sessionNote:weekends?'UTC 월요일~일요일 일봉 집계 · 진행 주는 잠정':'거래소 현지 시간 기준 월요일~금요일 일봉 집계 · 진행 주는 잠정'}};
}
