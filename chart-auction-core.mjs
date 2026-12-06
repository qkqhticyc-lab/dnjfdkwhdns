export const AUCTION_VERSION=1;
const rules={
  '5m': {lookback:84, separation:4, tolerance:.43, confirm:14, outcome:30},
  '15m':{lookback:66, separation:3, tolerance:.45, confirm:12, outcome:24},
  '30m':{lookback:55, separation:3, tolerance:.48, confirm:10, outcome:20},
  '60m':{lookback:45, separation:3, tolerance:.52, confirm:9, outcome:18},
  '4h': {lookback:42, separation:3, tolerance:.55, confirm:8, outcome:16},
  '1d': {lookback:48, separation:3, tolerance:.55, confirm:8, outcome:16}
};
const mean=items=>items.reduce((n,x)=>n+x,0)/items.length;
const median=items=>{const sorted=[...items].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;};
const ready=n=>Number.isFinite(n)&&n>0;
const sign=side=>side==='up'?1:-1;
const opposite=side=>side==='up'?'down':'up';
const edge=(z,side)=>side==='up'?z.upper:z.lower;
const back=(z,side)=>side==='up'?z.lower:z.upper;
const beyond=(price,line,side,margin=0)=>sign(side)*(price-line)>margin;
const time=row=>Date.parse(row.end||row.asOf);
const range=p=>p.high-p.low;

function pivotsAt(bars,index,from){
  const pivot=index-2;
  if(pivot-2<from)return [];
  const bar=bars[pivot],neighbors=bars.slice(pivot-2,index+1).filter(p=>p!==bar);
  return ['high','low'].flatMap(type=>{
    const direction=type==='high'?1:-1,price=bar[type];
    const confirmed=neighbors.every(p=>(price-p[type])*direction>=0)&&
      neighbors.slice(0,2).every(p=>(price-p[type])*direction>0);
    return confirmed?[{type,index:pivot,price,at:bar.asOf}]:[];
  });
}

function makeZones(pivots,atr,rule,bars){
  const groups=[];
  for(const pivot of pivots){
    const same=groups.find(g=>g.type===pivot.type&&Math.abs(g.price-pivot.price)<=atr*rule.tolerance);
    if(!same){groups.push({type:pivot.type,price:pivot.price,touches:[pivot]});continue;}
    const previous=same.touches.at(-1);
    if(pivot.index-previous.index<rule.separation)continue;
    const leftZone=bars.slice(previous.index+1,pivot.index).some(bar=>pivot.type==='high'?
      bar.low<same.price-atr*.48:bar.high>same.price+atr*.48);
    if(!leftZone)continue;
    same.touches.push(pivot);same.price=median(same.touches.map(p=>p.price));
  }
  return groups.filter(g=>g.touches.length>=2).map(g=>{
    const prices=g.touches.map(p=>p.price),start=g.touches[0].index;
    return {...g,start,startAt:bars[start].asOf,lower:Math.min(...prices)-atr*.18,upper:Math.max(...prices)+atr*.18};
  });
}

function nearest(zones,side,price,atr=0){
  const ahead=zones.filter(z=>z.type===(side==='up'?'high':'low')&&beyond(back(z,side),price,side,atr*.16));
  return ahead.sort((a,b)=>Math.abs(a.price-price)-Math.abs(b.price-price)||b.touches.length-a.touches.length)[0]||null;
}

function absorption(zone,bars,index,side,atr,volumeRatios){
  if(!zone||zone.touches.length<3)return null;
  const touches=zone.touches.slice(-3),key=side==='up'?'low':'high',direction=sign(side),touchKey=side==='up'?'high':'low';
  const first=touches[0].index,latest=touches.at(-1).index;
  if(index-latest>10||index-first<7)return null;
  const legs=touches.slice(0,-1).map((p,k)=>bars.slice(p.index+1,touches[k+1].index));
  if(legs.some(leg=>leg.length<1))return null;
  const extremes=legs.map(leg=>leg.reduce((s,p)=>direction*p[key]<direction*s?p[key]:s,leg[0][key]));
  const depths=extremes.map((p,k)=>direction*(bars[touches[k].index][touchKey]-p));
  const legVolume=legs.map((leg,k)=>{
    const ratios=volumeRatios.slice(touches[k].index+1,touches[k+1].index).filter(ready);
    return ratios.length>=Math.ceil(leg.length*.7)?mean(ratios):null;
  });
  const early=bars.slice(first,Math.max(first+3,first+Math.floor((index-first)/2)));
  const late=bars.slice(Math.max(first+3,index-5),index+1);
  const compression=late.length>2&&mean(late.map(range))<=mean(early.map(range))*.86;
  const overlap=late.slice(1).filter((p,k)=>{
    const prev=late[k],intersection=Math.min(p.high,prev.high)-Math.max(p.low,prev.low);
    return intersection>0&&intersection>=Math.min(range(p),range(prev))*.32;
  }).length>=Math.ceil((late.length-1)*.6);
  const rising=(extremes[1]-extremes[0])*direction>=atr*.12,shallower=depths[1]<depths[0]*.88;
  const volumeKnown=legVolume.every(ready),light=volumeKnown&&legVolume[1]<=legVolume[0]*.85;
  const dwell=rows=>rows.filter(bar=>Math.abs(bar.close-zone.price)<=atr*.85).length/rows.length;
  const dwellIncreased=dwell(late)>.5&&dwell(late)>dwell(early);
  const checks=[
    [rising,side==='up'?'조정 저점 상승':'반등 고점 하락','직전 조정의 가격 구조 개선 미확인'],
    [shallower,side==='up'?'눌림 깊이 감소':'반등 폭 감소','눌림·반등 폭 감소 미확인'],
    [compression,'봉 변동폭 축소','봉 변동폭 축소 미확인'],
    [overlap,'최근 봉의 가격 범위 중첩','최근 봉 중첩 부족'],
    [dwellIncreased,'경계 부근 마감 비중 증가','경계 부근 체류 시간 증가 미확인'],
    [light,side==='up'?'눌림 거래량 감소':'반등 거래량 감소',volumeKnown?'조정 거래량 감소 미확인':'같은 세션 구간 거래량 표본 부족']
  ];
  const current=bars[index].close,near=Math.abs(current-zone.price)<=atr*1.8;
  const reasons=['분리된 피벗 접촉 '+zone.touches.length+'회',...checks.filter(c=>c[0]).map(c=>c[1])];
  const counter=checks.filter(c=>!c[0]).map(c=>c[2]);
  if(!near||!rising||!shallower||(!compression&&!overlap)||!(light||dwellIncreased))return null;
  return {side,zone,reasons,counter,startAt:touches[0].at};
}

export function auctionTrend(bars,index,directionStart=0){
  const start=index-24;
  if(start<directionStart)return 'unknown';
  const rows=bars.slice(start,index+1);
  if(rows.some(row=>row.provisional)||rows.slice(1).some(row=>row.gapBefore))return 'unknown';
  const last=rows.at(-1),atr=mean(rows.slice(-14).map(range));
  if(!ready(atr))return 'unknown';
  const slow=mean(rows.slice(-20).map(r=>r.close)),prior=mean(rows.slice(0,20).map(r=>r.close));
  const fast=mean(rows.slice(-8).map(r=>r.close));
  if(fast-slow>atr*.28&&slow-prior>atr*.20&&last.close>=slow)return 'up';
  if(slow-fast>atr*.28&&prior-slow>atr*.20&&last.close<=slow)return 'down';
  if(Math.abs(fast-slow)>atr*.45||Math.abs(last.close-slow)>atr*1.1)return 'transition';
  return 'flat';
}

export function analyzeAuction(input,timeframe){
  const rule=rules[timeframe==='1w'?'1d':timeframe]||rules['15m'],bars=[],states=[],events=[],attempts=[],volumeRatios=[],volumes=new Map();
  let active=[],follow=[],pivots=[],segment=0,trueRanges=[],last=null,provisional=null;
  function record(signal,state,i,reason){
    const {id,type,side,zone,invalidation,target,startedAt,confirmedAt,reasons,counter,confirmDelay}=signal;
    const event={id,type,side,zone,invalidation,target,startedAt,confirmedAt,reasons,counter,confirmDelay,state,
      index:i,at:bars[i].asOf,price:bars[i].close,reason};
    signal.state=state;signal.last=event;events.push(event);
    return event;
  }
  function confirm(signal,i,atr,reason){
    signal.confirmedAt=bars[i].asOf;signal.confirmDelay=i-signal.start;
    const event=record(signal,'confirmed',i,reason);
    event.confirmationATR=atr;
    event.elapsedMinutes=(time(bars[i])-time(bars[signal.start]))/60000;
    follow.push({id:signal.id,signal,from:i,edge:bars[i].close+sign(signal.side)*atr,end:i+rule.outcome,result:null});
  }
  function advanceTests(i,p){
    for(const test of follow){
      const {signal}=test;
      if(!test.result){
        if(beyond(p.close,signal.invalidation,opposite(signal.side)))test.result='invalid';
        else if(beyond(p.close,test.edge,signal.side))test.result='favorable';
        else if(i>=test.end)test.result='flat';
        if(test.result)signal.directionResult={state:test.result,index:i};
      }
      if(signal.target&&!signal.targetResult){
        if(beyond(p.close,signal.invalidation,opposite(signal.side)))signal.targetResult={state:'invalid',index:i};
        else if((p.close-back(signal.target,signal.side))*sign(signal.side)>=0)signal.targetResult={state:'target',index:i};
        else if(i>=test.end)signal.targetResult={state:'expired',index:i};
      }
    }
    follow=follow.filter(test=>!test.result||test.signal.target&&!test.signal.targetResult);
  }
  for(const p of input){
    if(p.provisional){provisional=p;continue;}
    if(![p.high,p.low,p.close].every(ready)||last&&time(p)<=time(last))continue;
    provisional=null;
    const i=bars.length;bars.push(p);
    if(p.gapBefore){
      for(const a of active){
        a.interruptedAt=i;
        if(!a.failureSettledAt)a.failureObservedAt=null;
      }
      active=[];follow=[];pivots=[];segment=i;trueRanges=[];
    }
    const slot=[p.bucket??0,p.durationMinutes??0].join(':'),samples=volumes.get(slot)||[],validVol=ready(p.volume);
    const typical=samples.length>=5?median(samples):null;
    const volumeRatio=validVol&&ready(typical)?p.volume/typical:null;volumeRatios.push(volumeRatio);
    if(validVol){samples.push(p.volume);volumes.set(slot,samples.slice(-16));}
    trueRanges.push(last&&!p.gapBefore?Math.max(range(p),Math.abs(p.high-last.close),Math.abs(p.low-last.close)):range(p));
    if(trueRanges.length>14)trueRanges.shift();
    const atr=trueRanges.length===14?mean(trueRanges):null;
    const prior=states.at(-1);
    if(ready(atr)){
      advanceTests(i,p);
      for(const a of active){
        const {zone,side}=a,reverse=opposite(side),age=i-a.start,backInside=beyond(p.close,back(zone,side),reverse,atr*.06);
        if(!a.failureSettledAt){
          if(backInside&&age<=rule.confirm){a.failureObservedAt=i;a.failureSettledAt=i;}
          else if(age>=rule.confirm)a.failureSettledAt=i;
        }
        const b=a.breakout;
        if(b.state==='candidate'){
          if(backInside)record(b,'invalid',i,'마감 가격이 돌파 구간 안쪽을 지나 반대편으로 되돌아왔습니다.');
          else if(age<=rule.confirm&&age>=1&&beyond(p.close,edge(zone,side),side,atr*.12)){
            a.held++;
            if((a.held>=2&&Math.max(a.volumeRatio||0,volumeRatio||0)>=1.2)||a.held>=3)
              confirm(b,i,atr,a.held>=3&&Math.max(a.volumeRatio||0,volumeRatio||0)<1.2?'후속 3개 종가 안착 · 거래량 확대 근거 미확인':'후속 종가 안착과 상대 거래량 확인');
          }else a.held=0;
        }
        if(a.failureObservedAt===i&&!a.trap){
          const pivot=bars.slice(Math.max(segment,a.start-5),a.start);
          const structural=pivot.length>=3?(side==='up'?Math.min(...pivot.map(r=>r.low)):Math.max(...pivot.map(r=>r.high))):null;
          if(ready(structural)){
            const t={id:a.id+':trap',type:side==='up'?'bullTrap':'bearTrap',side:reverse,zone,start:a.start,
              startedAt:a.startedAt,invalidation:edge(zone,side),target:nearest(prior?.zones||[],reverse,p.close,atr),
              reasons:[side==='up'?'저항 위 마감 후 저항 하단 아래 마감':'지지 아래 마감 후 지지 상단 위 마감','직전 단기 구조 확인선 '+structural.toPrecision(7)],
              counter:['후속 재시험과 단기 구조 이탈 확인 필요'],structural,retouch:null};
            a.trap=t;record(t,'candidate',i,'돌파·이탈 후 반대편 마감');
          }
        }
        const t=a.trap;
        if(t?.state==='candidate'&&i>a.failureObservedAt){
          const outer=side==='up'?p.high:p.low;
          if(beyond(p.close,t.invalidation,side))record(t,'invalid',i,'마감 가격이 원래 돌파 방향을 회복했습니다.');
          else if(!t.retouch&&beyond(outer,back(zone,side),side,-atr*.18)&&backInside){
            t.retouch=i;record(t,'candidate',i,side==='up'?'반등 재시험에서 돌파 구간 회복 실패':'되돌림 재시험에서 지지 확인');
          }else if(t.retouch&&i>t.retouch&&beyond(p.close,t.structural,reverse,atr*.05)){
            t.counter=[];confirm(t,i,atr,'재시험 후 단기 '+(side==='up'?'저점 아래':'고점 위')+' 종가 마감');
            a.trapConfirmedAt=i;
          }
        }
        for(const s of [b,t]){
          if(!s?.confirmedAt||['invalid','target','expired'].includes(s.state)||s.last.index>=i)continue;
          if(s.targetResult?.state==='target'){record(s,'target',i,'다음 관찰 구간에 종가가 도달했습니다.');continue;}
          if(beyond(p.close,s.invalidation,opposite(s.side))){record(s,'invalid',i,'무효화 기준을 넘어 마감했습니다.');continue;}
          const near=s.side==='up'?p.low:p.high;
          if(s.state==='confirmed'&&!beyond(near,edge(zone,s.side),s.side,atr*.18)&&beyond(p.close,zone.price,s.side)){
            s.retest=i;record(s,'retest',i,s.side==='up'?'가격 구간 재시험 후 상단 쪽 마감':'가격 구간 재시험 후 하단 쪽 마감');
          }else if(s.state==='retest'&&beyond(p.close,bars[s.retest].close,s.side,atr*.08))record(s,'valid',i,'재시험 이후 같은 방향의 종가 확인');
          else if(i-s.last.index>=rule.outcome)record(s,'expired',i,'관찰 기간 종료');
        }
        for(const s of [b,t])if(s?.state==='candidate'&&!s.confirmedAt&&age>=rule.confirm)
          record(s,'expired',i,'기한 안에 후속 마감 구조를 확인하지 못했습니다.');
      }
      if(prior?.atr&&prior.segment===segment){
        for(const side of ['up','down']){
          const type=side==='up'?'high':'low',zone=prior.zones.filter(z=>z.type===type&&
            beyond(p.close,edge(z,side),side,atr*.10)&&!beyond(last.close,edge(z,side),side))
            .sort((a,b)=>Math.abs(a.price-last.close)-Math.abs(b.price-last.close))[0];
          if(!zone||active.some(a=>a.side===side&&i-a.start<=rule.confirm&&Math.abs(a.zone.price-zone.price)<atr*.55))continue;
          const candidate=prior.absorption.find(a=>a.side===side&&Math.abs(a.zone.price-zone.price)<atr*.4);
          const id=[timeframe,p.asOf,side].join(':'),reasons=['반복 접촉 구간 바깥 종가 마감'];
          if(candidate)reasons.push(...candidate.reasons);
          if(volumeRatio>=1.2)reasons.push('같은 세션 구간 거래량 '+volumeRatio.toFixed(2)+'배');
          const breakout={id,type:'break',side,zone,start:i,startedAt:p.asOf,invalidation:back(zone,side),
            target:nearest(prior.zones,side,p.close,atr),reasons,
            counter:[...(candidate?.counter||[]),...(!candidate?['돌파 전 매물대 소화 구조 미확인']:[]),
              ...(volumeRatio<1.2?[volumeRatio==null?'비교 거래량 자료 부족':'돌파 거래량 확대 미확인']:[])]};
          const attempt={id,zone,side,startedAt:p.asOf,start:i,breakout,held:0,volumeRatio};attempts.push(attempt);active.push(attempt);
          record(breakout,'candidate',i,'돌파·이탈 첫 마감 · 후속 구조 관찰');
        }
      }
      active=active.filter(a=>i-a.start<=rule.confirm+rule.outcome*2&&
        (i-a.start<=rule.confirm||[a.breakout,a.trap].some(s=>['confirmed','retest','valid'].includes(s?.state))));
    }
    pivots.push(...pivotsAt(bars,i,segment));pivots=pivots.filter(pivot=>pivot.index>=Math.max(segment,i-rule.lookback));
    const zones=ready(atr)?makeZones(pivots,atr,rule,bars):[];
    const candidates=ready(atr)?['up','down'].map(side=>{
      const zone=zones.filter(z=>z.type===(side==='up'?'high':'low')&&!beyond(p.close,edge(z,side),side))
        .sort((a,b)=>Math.abs(a.price-p.close)-Math.abs(b.price-p.close))[0];
      return absorption(zone,bars,i,side,atr,volumeRatios);
    }).filter(Boolean):[];
    states.push({at:p.asOf,end:time(p),segment,atr,volumeRatio,zones,absorption:candidates,
      close:p.close,trend:auctionTrend(bars,i,segment),eventCount:events.length,
      active:active.flatMap(a=>[a.breakout,a.trap].filter(Boolean).map(s=>s.last))
        .filter(e=>!['expired','target','invalid'].includes(e.state)).slice(-6)});
    last=p;
  }
  return {bars,states,events,attempts,provisional,rule,timeframe};
}

export function auctionAt(model,cutoff=Infinity){
  const {states,events,provisional}=model;
  let a=0,b=states.length;
  while(a<b){const mid=(a+b)>>1;if(states[mid].end<=cutoff)a=mid+1;else b=mid;}
  if(!a)return null;
  const state=states[a-1];
  const recent=events[state.eventCount-1],current=state.active.at(-1)||
    (recent?.index>=a-3&&recent.index>=state.segment?recent:null);
  const near=(side)=>state.zones.filter(zone=>zone.type===(side==='up'?'high':'low')&&
    !beyond(state.close,edge(zone,side),side)).sort((a,b)=>Math.abs(state.close-a.price)-Math.abs(state.close-b.price))[0];
  const support=near('down'),resistance=near('up');
  const pending=cutoff===Infinity&&provisional&&!provisional.gapBefore&&ready(state.atr)?
    [resistance,support].find((zone,index)=>zone&&beyond(provisional.close,edge(zone,index?'down':'up'),index?'down':'up',state.atr*.10)):null;
  return {...state,support,resistance,current,events:events.slice(0,state.eventCount),
    provisional:pending?{zone:pending,at:provisional.asOf,side:pending.type==='high'?'up':'down'}:null};
}

export function auctionMetrics(model,{from=-Infinity,to=Infinity}={}){
  const {bars,attempts,events,rule}=model;
  const end=bars.findLastIndex(p=>time(p)<=to),start=bars.findIndex(p=>time(p)>=from),begin=start<0?bars.length:start;
  const sample=attempts.filter(a=>a.start>=begin&&a.start<=end);
  const attemptedFailures=sample.filter(a=>a.failureObservedAt!=null&&a.failureObservedAt<=end&&
    (a.trapConfirmedAt<=end||(a.start+rule.confirm<=end&&!(a.interruptedAt<=a.start+rule.confirm))));
  const confirmed=events.filter(e=>e.state==='confirmed'&&e.index>=begin&&e.index<=end);
  const signals=sample.flatMap(a=>[a.breakout,a.trap].filter(Boolean));
  const evaluated=signals.filter(s=>s.directionResult?.index<=end);
  const targeted=signals.filter(s=>s.targetResult?.index<=end);
  return {bars:Math.max(0,end-begin+1),attempts:sample.length,confirmed:confirmed.length,
    traps:confirmed.filter(e=>e.type!=='break').length,failures:attemptedFailures.length,
    detected:attemptedFailures.filter(a=>a.trapConfirmedAt<=end).length,
    delay:confirmed.length?median(confirmed.map(e=>e.confirmDelay)):null,
    correct:evaluated.filter(s=>s.directionResult.state==='favorable').length,evaluated:evaluated.length,
    targets:targeted.filter(s=>s.targetResult.state==='target').length,targeted:targeted.length};
}

export function auctionOutcomes(model,{from=-Infinity,to=Infinity,hours=0}={}){
  const {bars,events,attempts,rule}=model;
  const within=bar=>bar&&time(bar)>=from&&time(bar)<=to;
  const confirmations=events.filter(e=>e.state==='confirmed'&&within(bars[e.index]));
  const result={...auctionMetrics(model,{from,to}),pending:0,insufficient:0,ended:0,ambiguous:0,
    invalid:0,stops:0,goalDenominator:0,goals:0,atrHits:0,atrDenominator:0};
  const targetTimes=[],favorable=[],adverse=[];
  const completed=attempts.filter(a=>within(bars[a.start])&&a.failureSettledAt!=null&&within(bars[a.failureSettledAt]));
  result.finishedBreaks=completed.length;
  result.falseBreaks=completed.filter(a=>a.failureObservedAt!=null&&within(bars[a.failureObservedAt])).length;
  const latestStage=new Map(events.filter(e=>within(bars[e.index])).map(e=>[e.id,e.state]));
  result.invalid=[...latestStage.values()].filter(value=>value==='invalid').length;
  for(const e of confirmations){
    const direction=sign(e.side),begin=time(bars[e.index]),deadline=hours?begin+hours*3600e3:Infinity;
    let handled=false,atrHit=false,up=0,down=0,count=0,interrupted=false,windowComplete=false;
    const goal=e.target?back(e.target,e.side):null,atrLevel=e.price+direction*e.confirmationATR;
    for(let i=e.index+1;i<bars.length;i++){
      const bar=bars[i],at=time(bar);
      if(at>to)break;
      if(at>deadline){windowComplete=true;break;}
      if(bar.gapBefore){interrupted=true;break;}
      count++;
      const best=direction===1?bar.high-e.price:e.price-bar.low;
      const worst=direction===1?e.price-bar.low:bar.high-e.price;
      up=Math.max(up,best);down=Math.max(down,worst);
      const stop=worst>=direction*(e.price-e.invalidation),target=goal!=null&&best>=direction*(goal-e.price);
      const touchesATR=best>=direction*(atrLevel-e.price);
      if(stop&&(target||touchesATR&&!atrHit)){
        result.ambiguous++;handled=true;break;
      }
      if(!stop&&touchesATR)atrHit=true;
      if(stop||target){
        if(stop)result.stops++;
        else{result.goals++;targetTimes.push((at-begin)/60000);}
        windowComplete=true;break;
      }
      if(at>=deadline||!hours&&count>=rule.outcome){windowComplete=true;break;}
    }
    if(interrupted){result.insufficient++;continue;}
    if(handled){result.ended++;continue;}
    if(!windowComplete){result.pending++;continue;}
    if(!count){result.insufficient++;continue;}
    result.ended++;result.atrDenominator++;if(atrHit)result.atrHits++;
    if(goal!=null)result.goalDenominator++;
    favorable.push(up/e.price*100);adverse.push(-down/e.price*100);
  }
  result.elapsedMinutes=confirmations.length?median(confirmations.map(e=>e.elapsedMinutes)):null;
  result.targetMinutes=targetTimes.length?median(targetTimes):null;
  result.mfe=favorable.length?median(favorable):null;
  result.mae=adverse.length?median(adverse):null;
  return result;
}
