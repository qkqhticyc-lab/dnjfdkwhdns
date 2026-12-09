import {sessionClock} from './premarket-core.mjs';

const timeframeMinutes={'5m':5,'15m':15,'30m':30,'60m':60,'4h':240,'1d':330,'1w':330};
const minute=60000;
const clockMinutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
const dateOnly=/^\d{4}-\d{2}-\d{2}$/;
const nyTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const styles={
  pre:{label:'프리장',tone:'#efcf91',dash:'2 1',angle:45},
  post:{label:'애프터장',tone:'#ccb4f1',dash:'3 2',angle:-45},
};

export function aggregateExtendedCandles(session,timeframe){
  const size=timeframeMinutes[timeframe],kind=session?.session,first=Date.parse(session?.candles?.[0]?.at);
  if(!size||!Object.hasOwn(styles,kind)||!Number.isFinite(first))return [];
  const startMinute=clockMinutes(session.sessionStart||(kind==='pre'?'04:00':'16:00'));
  const endMinute=clockMinutes(session.sessionEnd||(kind==='pre'?'09:30':'20:00'));
  const local=sessionClock(first);
  if(local.date!==session.sessionDate||!(endMinute>startMinute))return [];
  const start=Math.floor(first/minute)*minute-(clockMinutes(local.time)-startMinute)*minute;
  const limit=start+(endMinute-startMinute)*minute,buckets=new Map();
  for(const {at,open,high,low,close} of session.candles){
    const time=Date.parse(at);
    if(!(time>=start&&time<limit)||time%(5*minute)!==0||
       ![open,high,low,close].every(x=>Number.isFinite(x)&&x>0)||low>Math.min(open,close)||high<Math.max(open,close))continue;
    const bucket=Math.floor((time-start)/(size*minute)),bar=buckets.get(bucket);
    if(bar){
      bar.high=Math.max(bar.high,high);bar.low=Math.min(bar.low,low);
      bar.close=close;bar.lastAt=time;bar.samples++;
    }else{
      const from=start+bucket*size*minute;
      buckets.set(bucket,{kind,date:session.sessionDate,bucket,from,to:Math.min(limit,from+size*minute),open,high,low,close,lastAt:time,samples:1});
    }
  }
  return [...buckets.values()];
}

const regularTime=row=>Date.parse(row?.end||row?.asOf);
const regularDate=row=>row?.sessionDate||(dateOnly.test(row?.asOf)?row.asOf:Number.isFinite(regularTime(row))?sessionClock(regularTime(row)).date:null);
const dailyKey=(date,phase)=>Date.parse(date)+phase;

// Only visible positions are merged. The regular rows and their indicator indices stay separate.
export function extendedTimeline(frames,data,timeframe,{before,after,latest}){
  const session=data.extendedSession||data.premarket;
  if(data.market!=='US'||session?.market!==data.market||session.symbol!==data.symbol||
    session.currency!==data.currency||session.intervalMinutes!==5||!frames.length)return null;
  const history=session.history?.length?session.history:[session];
  const wide=timeframe==='1d'||timeframe==='1w',first=frames[0],last=frames.at(-1);
  const firstDate=regularDate(first),lastDate=regularDate(last);
  if(!firstDate||!lastDate)return null;
  const afterTime=Date.parse(after?.start||after?.asOf),firstTime=Date.parse(first.start||first.asOf);
  const beforeDate=regularDate(before),afterDate=regularDate(after);
  const sessions=history.filter(item=>item.sessionDate>=firstDate&&(latest||item.sessionDate<=lastDate)&&
    (timeframe!=='1w'||latest&&item.sessionDate>=lastDate&&(item.sessionDate!==lastDate||item.session==='post')));
  const extended=sessions.flatMap(item=>aggregateExtendedCandles(item,timeframe)).filter(bar=>wide||
    !(bar.date===firstDate&&beforeDate===firstDate&&bar.from<firstTime||
      !latest&&bar.date===lastDate&&afterDate===lastDate&&bar.from>=afterTime));
  if(!extended.length)return null;
  const regular=frames.map((row,index)=>({index,order:wide?dailyKey(regularDate(row),1):regularTime(row)}));
  const merged=[...regular,...extended.map(bar=>({bar,order:wide?dailyKey(bar.date,bar.kind==='pre'?0:2):bar.from}))]
    .sort((a,b)=>a.order-b.order||Number(Boolean(a.bar))-Number(Boolean(b.bar)));
  const regularSlots=[],atSlot=new Map(),bands=[],candles=[];
  let slot=-1,previous;
  for(const item of merged){
    const bar=item.bar;
    const continuation=bar&&previous?.kind===bar.kind&&previous.date===bar.date;
    slot+=continuation?Math.max(1,bar.bucket-previous.bucket):1;
    atSlot.set(slot,item);
    if(bar){
      candles.push({...bar,slot});
      if(continuation)bands.at(-1).last=slot;
      else bands.push({kind:bar.kind,date:bar.date,first:slot,last:slot});
    }else regularSlots[item.index]=slot;
    previous=bar;
  }
  return {count:slot+1,regularSlots,atSlot,bands,candles,stale:session.historyStale===true};
}

export function drawExtendedCandles(plot,defs,timeline,{svg,id,detail,top,bottom,x,step,y,format,unit}){
  const layer=svg('g',{'data-extended-candles':'',role:'group','aria-label':'미국 프리장·애프터장 봉'});
  for(const {kind,first,last} of timeline.bands){
    const {label,tone}=styles[kind],left=x(first)-step*.5,width=(last-first+1)*step;
    layer.append(svg('rect',{x:left,y:top,width,height:bottom-top,fill:tone,'fill-opacity':.065,'pointer-events':'none'}));
    if(width>=label.length*9+8)layer.append(svg('text',{x:left+4,y:top+11,fill:tone,'font-size':9,'pointer-events':'none'},label));
  }
  for(const [kind,{tone,angle}] of Object.entries(styles)){
    const stripe=svg('pattern',{id:id+'-extended-'+kind,width:4,height:4,patternUnits:'userSpaceOnUse',patternTransform:'rotate('+angle+')'});
    stripe.append(svg('path',{d:'M0 0V4',stroke:tone,'stroke-width':1.3}));
    defs.append(stripe);
  }
  for(const bar of timeline.candles){
    const {label,dash}=styles[bar.kind],xx=x(bar.slot),color=bar.close>=bar.open?'#ee6972':'#659cf0';
    const width=Math.max(1,step*.67);
    const body={x:xx-width/2,y:Math.min(y(bar.open),y(bar.close)),width,height:Math.max(1.5,Math.abs(y(bar.open)-y(bar.close)))};
    const summary='시 '+format(bar.open)+' / 고 '+format(bar.high)+' / 저 '+format(bar.low)+' / 종 '+format(bar.close)+' '+unit;
    const title=label+' · '+bar.date+' '+nyTime.format(bar.from)+'–'+nyTime.format(bar.to)+' ET';
    const mark=svg('g',{'data-extended-candle':bar.kind,[bar.kind==='pre'?'data-premarket-candle':'data-afterhours-candle']:'',
      'data-extended-slot':bar.slot,'data-extended-date':bar.date,role:'button',tabindex:0,'aria-label':title+' · '+summary});
    mark.append(svg('rect',{x:xx-step/2,y:y(bar.high)-5,width:step,height:Math.max(10,y(bar.low)-y(bar.high)+10),fill:'transparent'}),
      svg('line',{x1:xx,x2:xx,y1:y(bar.high),y2:y(bar.low),stroke:color,'stroke-dasharray':'2 2'}),
      svg('rect',{...body,fill:color,'fill-opacity':.2}),svg('rect',{...body,fill:'url(#'+id+'-extended-'+bar.kind+')',stroke:color,'stroke-dasharray':dash}));
    detail.bind(mark,()=>{
      const box=document.createElement('div'),heading=document.createElement('strong'),quote=document.createElement('p'),through=document.createElement('p');
      heading.textContent=title;quote.textContent=summary;
      through.textContent='마지막 수신 5분봉 '+nyTime.format(bar.lastAt)+' ET · 실제 제공 '+bar.samples+'개';
      box.append(heading,quote,through);return box;
    });
    layer.append(mark);
  }
  plot.append(layer);
}
