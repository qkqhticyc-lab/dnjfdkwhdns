import {sessionClock} from './premarket-core.mjs';

const timeframeMinutes={'5m':5,'15m':15,'30m':30,'60m':60,'4h':240,'1d':330,'1w':330};
const minute=60000,sourceMinutes=5;
const clockMinutes=clock=>Number(clock.slice(0,2))*60+Number(clock.slice(3));
const nyTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function premarketCandles(session,timeframe){
  const size=timeframeMinutes[timeframe];
  if(!size||session?.intervalMinutes!==sourceMinutes||!session.candles?.length)return [];
  const first=Date.parse(session.candles[0].at);
  if(!Number.isFinite(first))return [];
  const start=Math.floor(first/minute)*minute-(clockMinutes(sessionClock(first).time)-240)*minute;
  const limit=start+330*minute,asOf=Date.parse(session.asOf),buckets=new Map();
  for(const {at,open,high,low,close} of session.candles){
    const time=Date.parse(at);
    if(!Number.isFinite(time)||time<start||time>=limit||time>asOf||
       ![open,high,low,close].every(x=>Number.isFinite(x)&&x>0)||low>Math.min(open,close)||high<Math.max(open,close))continue;
    const slot=Math.floor((time-start)/(size*minute)),bar=buckets.get(slot);
    if(bar){
      bar.high=Math.max(bar.high,high);
      bar.low=Math.min(bar.low,low);
      bar.close=close;
      bar.lastAt=time;
      bar.samples++;
    }else{
      const from=start+slot*size*minute;
      buckets.set(slot,{slot,from,to:Math.min(limit,from+size*minute),open,high,low,close,lastAt:time,samples:1});
    }
  }
  return [...buckets.values()];
}

export function premarketPane(candles,width){
  if(!candles.length)return null;
  const step=10,maxSlots=Math.max(1,Math.floor(Math.min(240,(width-102)*.32)/step)-2);
  const last=candles.at(-1).slot,first=Math.max(0,last-maxSlots+1);
  return {candles:candles.filter(bar=>bar.slot>=first),first,step,reserve:Math.max(58,20+(last-first+1)*step)};
}

export function drawPremarketCandles(plot,defs,pane,{svg,id,detail,right,top,bottom,y,format,unit,session}){
  const start=right-pane.reserve,hatch=id+'-premarket-hatch';
  const stripe=svg('pattern',{id:hatch,width:4,height:4,patternUnits:'userSpaceOnUse',patternTransform:'rotate(45)'});
  stripe.append(svg('path',{d:'M0 0V4',stroke:'#ecce91','stroke-width':1.4}));
  defs.append(stripe);
  const layer=svg('g',{'data-premarket-candles':'',role:'group','aria-label':'미국 프리장 봉'});
  layer.append(svg('rect',{x:start,y:top,width:pane.reserve,height:bottom-top,fill:'#e7c68b','fill-opacity':.06}),
    svg('line',{x1:start,x2:start,y1:top,y2:bottom,stroke:'#c8b180','stroke-dasharray':'3 4'}),
    svg('text',{x:start+4,y:top+11,fill:'#efcf91','font-size':9},session.status==='stale'?'프리장 · 이전':'프리장'));
  for(const bar of pane.candles){
    const xx=start+14+(bar.slot-pane.first)*pane.step,color=bar.close>=bar.open?'#ee6972':'#659cf0';
    const body={x:xx-3.5,y:Math.min(y(bar.open),y(bar.close)),width:7,height:Math.max(1.5,Math.abs(y(bar.open)-y(bar.close)))};
    const summary='시 '+format(bar.open)+' / 고 '+format(bar.high)+' / 저 '+format(bar.low)+' / 종 '+format(bar.close)+' '+unit;
    const title='프리장 · '+nyTime.format(bar.from)+'–'+nyTime.format(bar.to)+' ET';
    const mark=svg('g',{'data-premarket-candle':'','data-premarket-slot':bar.slot,role:'button',tabindex:0,
      'aria-label':title+' · '+summary});
    mark.append(svg('rect',{x:xx-5,y:y(bar.high)-5,width:10,height:Math.max(10,y(bar.low)-y(bar.high)+10),fill:'transparent'}),
      svg('line',{x1:xx,x2:xx,y1:y(bar.high),y2:y(bar.low),stroke:color,'stroke-dasharray':'2 2'}),
      svg('rect',{...body,fill:color,'fill-opacity':.2}),svg('rect',{...body,fill:'url(#'+hatch+')',stroke:color,'stroke-dasharray':'2 1'}));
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
