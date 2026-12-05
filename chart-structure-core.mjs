import {wilderRange} from './technical-core.mjs';

const finite=Number.isFinite;
const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const valid=bar=>bar&&[bar.open,bar.high,bar.low,bar.close].every(p=>finite(p)&&p>0)&&
  bar.high>=Math.max(bar.close,bar.open,bar.low)&&bar.low<=Math.min(bar.close,bar.open);
const dateOf=bar=>String(bar.start||bar.asOf).slice(0,10);

// Keep rendered candles and strategy data intact. Only this analysis uses the normalized copy.
export function structureBars(input,through,splits=[],knownGaps=[]){
  const prefix=input.slice(0,through+1);
  while(prefix.at(-1)?.provisional)prefix.pop();
  const last=prefix.at(-1),asOf=last?.asOf;
  if(!asOf)return {rows:[],asOf:null,adjustments:[],uncertain:[]};
  const actions=new Map(splits.filter(s=>finite(s.factor)&&s.factor>0&&s.factor!==1&&s.date<=dateOf(last))
    .map(s=>[s.date,s.factor]));
  const corroborated=new Map(knownGaps.filter(gap=>finite(gap.ratio)&&gap.ratio>0).map(gap=>[gap.date,gap.ratio]));
  const start=Math.max(0,prefix.length-420);
  let factor=1;
  const adjustments=[],uncertain=[],rows=[];
  for(let i=prefix.length-1;i>=start;i--){
    const bar=prefix[i];
    if(!valid(bar)||bar.provisional)break;
    rows.push({...bar,index:i,scale:factor,open:bar.open*factor,high:bar.high*factor,
      low:bar.low*factor,close:bar.close*factor,volume:finite(bar.volume)?bar.volume/factor:null});
    const previous=prefix[i-1];
    if(!valid(previous)||dateOf(bar)===dateOf(previous))continue;
    const observed=Math.log(bar.open/previous.close),action=actions.get(dateOf(bar));
    if(action){
      const originalError=Math.abs(observed-Math.log(action)),adjustedError=Math.abs(observed);
      if(originalError<.22&&originalError+.075<adjustedError){
        factor*=action;
        adjustments.push({index:i,date:dateOf(bar),factor:action});
        continue;
      }
      if(adjustedError<.27)continue;
    }else if(Math.abs(observed)<Math.log(1.55)||
      Math.abs(observed-Math.log(corroborated.get(dateOf(bar))))<.10)continue;
    // A large unidentified gap is kept on the chart but is not bridged by the model.
    uncertain.push({index:i,date:dateOf(bar)});
    break;
  }
  return {rows:rows.reverse(),asOf,adjustments,uncertain};
}

export function structurePivots(rows,atr,strength=3){
  const confirmed=[],pending=[];
  for(let i=strength;i<rows.length;i++){
    const row=rows[i],end=Math.min(rows.length-1,i+strength),ready=i+strength<=end;
    const neighbors=rows.slice(i-strength,end+1);
    if(neighbors.slice(1).some(p=>p.gapBefore))continue;
    for(const kind of ['high','low']){
      const sign=kind==='high'?1:-1,price=row[kind];
      if(!neighbors.every(p=>p===row||sign*(price-p[kind])>0))continue;
      const prominence=sign*(price-(kind==='high'?Math.min(...neighbors.map(p=>p.low)):Math.max(...neighbors.map(p=>p.high))));
      if(prominence<Math.max(atr*.35,price*.003))continue;
      const pivot={index:row.index,at:row.asOf,price,kind,confirmedAt:ready?rows[end].asOf:null};
      (ready?confirmed:pending).push(pivot);
    }
  }
  return {confirmed,pending};
}

const coordinate=(value,scale)=>scale==='log'?Math.log(value):value;
const priceAt=(value,scale)=>scale==='log'?Math.exp(value):value;
export function structureLinePrice(line,index){
  return priceAt(line.origin+line.slope*(index-line.start),line.scale);
}
function projectLine(a,b,scale){
  const origin=coordinate(a.price,scale);
  return {start:a.index,origin,slope:(coordinate(b.price,scale)-origin)/(b.index-a.index),scale};
}
function spaced(values,gap=5){
  const selected=[];
  for(const value of values)if(!selected.length||value-selected.at(-1)>=gap)selected.push(value);
  return selected;
}
function trendLines(rows,pivots,atr,scale,direction,lookback,minSpan){
  const side=direction==='up'?'low':'high',sign=direction==='up'?1:-1;
  const last=rows.at(-1),start=last.index-lookback+1;
  const pool=pivots.filter(p=>p.kind===side&&p.index>=start).slice(-24),candidates=[];
  for(let a=0;a<pool.length-1;a++)for(let b=a+1;b<pool.length;b++){
    const first=pool[a],second=pool[b],span=second.index-first.index;
    if(span<minSpan||last.index-second.index>lookback*.33)continue;
    const line=projectLine(first,second,scale),level=structureLinePrice(line,last.index);
    if(!(level>0&&sign*line.slope>0)||Math.abs(second.price-first.price)<atr*1.25||
       Math.abs(level-last.close)>Math.max(atr*10,last.close*.17))continue;
    const segment=rows.slice(first.index-rows[0].index),tolerance=Math.max(atr*.52,last.close*.0035);
    const breaches=segment.filter(row=>sign*(row.close-structureLinePrice(line,row.index))<-tolerance).length;
    if(breaches/segment.length>.14||sign*(last.close-level)<-tolerance*1.8)continue;
    const touches=spaced(pool.filter(p=>p.index>=first.index&&
      Math.abs(p.price-structureLinePrice(line,p.index))<=tolerance).map(p=>p.index));
    if(touches.length<2)continue;
    const score=touches.length*2+span/lookback*3+(1-breaches/segment.length)*3-(last.index-second.index)/lookback*2;
    candidates.push({...line,direction,side,touches,score,span,through:last.index});
  }
  return candidates.sort((a,b)=>b.score-a.score).slice(0,10);
}

function fitChannel(rows,pivots,atr,scale,direction,lookback,minSpan){
  const sign=direction==='up'?1:-1,last=rows.at(-1),options=[];
  for(const base of trendLines(rows,pivots,atr,scale,direction,lookback,minSpan)){
    const opposite=pivots.filter(p=>p.kind!==base.side&&p.index>=base.start).map(p=>{
      const at=coordinate(structureLinePrice(base,p.index),scale);
      return {...p,offset:sign*(coordinate(p.price,scale)-at)};
    }).filter(p=>p.offset>0);
    const segment=rows.slice(base.start-rows[0].index);
    const axisPrice=structureLinePrice(base,last.index);
    const tolerance=scale==='log'?Math.log1p(atr*.68/last.close):atr*.68;
    for(const {offset} of opposite){
      const width=Math.abs(priceAt(coordinate(axisPrice,scale)+sign*offset,scale)-axisPrice);
      if(width<atr*1.65||width>Math.max(atr*14,last.close*.42))continue;
      const touches=spaced(opposite.filter(p=>Math.abs(p.offset-offset)<=tolerance).map(p=>p.index));
      if(touches.length<2||touches.at(-1)-touches[0]<Math.max(10,minSpan*.25))continue;
      const inside=segment.filter(row=>{
        const observed=sign*(coordinate(row.close,scale)-coordinate(structureLinePrice(base,row.index),scale));
        return observed>=-tolerance&&observed<=offset+tolerance;
      }).length/segment.length;
      if(inside<.82||segment.length<minSpan+10)continue;
      const center=direction==='up'?offset/2:-offset/2;
      const upper=direction==='up'?offset:0,lower=direction==='up'?0:-offset;
      const lines=[['upper','채널 상단',upper],['center','채널 중심',center],['lower','채널 하단',lower],
        ['upperExtension','채널 상방 확장',upper+offset/2],['lowerExtension','채널 하방 확장',lower-offset/2]]
        .map(([kind,label,shift])=>({...base,kind,label,origin:base.origin+shift,
          origins:[...base.touches,...touches]}));
      options.push({direction,scale,lines,from:base.start,span:segment.length,touches:base.touches.length+touches.length,
        containment:inside,score:base.score+inside*4+touches.length});
    }
  }
  return options.sort((a,b)=>b.score-a.score)[0]||null;
}

function cluster(items,tolerance){
  const groups=[];
  for(const item of [...items].sort((a,b)=>a.price-b.price)){
    const last=groups.at(-1);
    if(!last||item.price-last[0].price>tolerance){groups.push([item]);continue;}
    last.push(item);
  }
  return groups;
}

function averageLevels(rows){
  const levels=[];
  for(const [kind,n] of [['EMA',21],['EMA',55],['SMA',100],['SMA',200]]){
    if(rows.length<n)continue;
    let price=mean(rows.slice(0,n).map(p=>p.close));
    if(kind==='EMA')for(const p of rows.slice(n))price+=(p.close-price)*2/(n+1);
    else price=mean(rows.slice(-n).map(p=>p.close));
    levels.push({family:'average',label:kind+n,price});
  }
  return levels;
}

function momentum(rows,averages,atr){
  const last=rows.at(-1),prior=rows.at(-21);
  const fast=averages.find(p=>p.label==='EMA21')?.price,slow=averages.find(p=>p.label==='EMA55')?.price;
  if(prior&&fast>slow&&last.close>=fast&&last.close-prior.close>atr)return 'up';
  if(prior&&fast<slow&&last.close<=fast&&prior.close-last.close>atr)return 'down';
  return 'mixed';
}

function fibonacci(pivots,atr,last,trend,scale){
  const choices=[];
  for(const b of pivots.slice(-24)){
    if(last.index-b.index>70)continue;
    const direction=b.kind==='high'?'up':'down',sign=direction==='up'?1:-1;
    if(trend!=='mixed'&&direction!==trend)continue;
    for(const a of pivots){
      const span=b.index-a.index;
      if(a.kind===b.kind||span<8||span>160||sign*(b.price-a.price)<Math.max(atr*3,last.close*.025))continue;
      const leg=pivots.filter(p=>p.index>a.index&&p.index<b.index);
      if(leg.some(p=>p.kind===a.kind&&sign*(p.price-a.price)<0||p.kind===b.kind&&sign*(p.price-b.price)>0))continue;
      choices.push({a,b,direction,score:Math.abs(Math.log(b.price/a.price))/(1+(last.index-b.index)/30)});
    }
  }
  const leg=choices.sort((a,b)=>b.score-a.score)[0];
  if(!leg)return null;
  const base=coordinate(leg.a.price,scale),end=coordinate(leg.b.price,scale),swing=end-base;
  const levels=[
    ...[.382,.5,.618,.786].map(r=>({label:'피보나치 되돌림 '+r,price:priceAt(end-swing*r,scale)})),
    ...[1.272,1.618].map(r=>({label:'피보나치 확장 '+r,price:priceAt(base+swing*r,scale)}))
  ].filter(level=>level.price>0).map(level=>({...level,family:'fibonacci',origins:[leg.a.index,leg.b.index]}));
  return {...leg,scale,levels};
}

function reactions(rows,atr){
  const reactions=[];
  for(let i=20;i+2<rows.length;i++){
    const p=rows[i],a=rows[i+1],b=rows[i+2];
    if(a.gapBefore||b.gapBefore)continue;
    const candidates=rows.slice(0,i);
    const comparable=p.durationMinutes==null?candidates.slice(-20):candidates
      .filter(q=>q.bucket===p.bucket&&q.durationMinutes===p.durationMinutes).slice(-20);
    const average=comparable.length===20&&comparable.every(c=>finite(c.volume)&&c.volume>=0)
      ?mean(comparable.map(c=>c.volume)):null;
    const volumeRatio=average>0&&finite(p.volume)?p.volume/average:null;
    const move=Math.max(atr*.48,p.close*.004);
    if(Math.max(a.close,b.close)-p.low>=move&&Math.min(a.low,b.low)>p.low)
      reactions.push({index:p.index,price:p.low,kind:'low',volumeRatio});
    if(p.high-Math.min(a.close,b.close)>=move&&Math.max(a.high,b.high)<p.high)
      reactions.push({index:p.index,price:p.high,kind:'high',volumeRatio});
  }
  return reactions;
}

function zoneCandidates(evidence,observations,last,atr,tolerance){
  const reach=Math.max(atr*10,last.close*.15);
  const eligible=evidence.filter(e=>finite(e.price)&&e.price>0&&Math.abs(e.price-last.close)<=reach);
  return cluster(eligible,tolerance*1.65).flatMap(group=>{
    const families=new Map();
    for(const p of group){const others=families.get(p.family)||[];others.push(p);families.set(p.family,others);}
    const origins=new Set((families.get('swings')||[]).flatMap(p=>p.origins));
    for(const family of ['sloping','fibonacci']){
      const items=families.get(family);
      if(!items)continue;
      const distinct=items.filter(item=>item.origins.some(p=>!origins.has(p)));
      if(!distinct.length)families.delete(family);
      else{
        families.set(family,distinct);
        for(const item of distinct)for(const p of item.origins)origins.add(p);
      }
    }
    const volume=families.get('volume');
    if(volume){
      const prior=[...origins];
      const distinct=volume.filter(v=>v.origins.some(i=>!prior.some(p=>Math.abs(i-p)<5)));
      if(distinct.length)families.set('volume',distinct);
      else families.delete('volume');
    }
    if(families.size<2)return [];
    const active=[...families.values()],center=mean(active.map(list=>mean(list.map(v=>v.price))));
    const prices=active.flat().map(e=>e.price),lower=Math.min(center-tolerance*.48,Math.min(...prices)-tolerance*.17);
    const upper=Math.max(center+tolerance*.48,Math.max(...prices)+tolerance*.17);
    if(lower<=0)return [];
    const side=last.close<lower?'above':last.close>upper?'below':'inside';
    const nearby=observations.filter(r=>r.price>=lower-tolerance*.2&&r.price<=upper+tolerance*.2&&
      (side==='above'?r.kind==='high':side==='below'?r.kind==='low':true));
    const episodes=spaced([...new Set(nearby.map(r=>r.index))].sort((a,b)=>a-b));
    const distance=side==='above'?(lower/last.close-1)*100:side==='below'?(upper/last.close-1)*100:0;
    const highVolume=spaced([...new Set(nearby.filter(r=>r.volumeRatio>=1.5).map(r=>r.index))].sort((a,b)=>a-b)).length;
    const score=families.size*3+Math.min(episodes.length,6)+Math.min(highVolume,3)-Math.abs(distance)*.1;
    const confidence=families.size>=3&&episodes.length>=3?'높음':episodes.length>=2||families.size>=3?'보통':'탐색';
    if(confidence==='탐색'&&Math.abs(center-last.close)>atr*4)return [];
    return [{lower,upper,center,side,distance,reactions:episodes.length,highVolume,confidence,score,
      evidence:active.map(list=>list.map(p=>p.label).filter((v,i,a)=>a.indexOf(v)===i).join(' · '))}];
  });
}

function keyZones(candidates,trend){
  const ranked=[...candidates].sort((a,b)=>Math.abs(a.distance)-Math.abs(b.distance)||b.score-a.score);
  const above=ranked.filter(z=>z.side==='above'),below=ranked.filter(z=>z.side==='below');
  const selected=[];
  const add=(zone,role,label)=>{if(zone&&!selected.some(z=>z.center===zone.center))selected.push({...zone,role,label});};
  const at=ranked.find(z=>z.side==='inside');
  if(at)add(at,'inside','현재 확인 구간');
  if(trend==='down'){
    add(above[0],'resistance','반등 저항 · 전환 확인');
    add(below[0],'support','1차 지지');
    add(below[1],'deep','2차 지지 · 심화 조정');
    add(above.slice(1).find(z=>z.confidence!=='탐색'),'invalidateDown','하락 추세 무효화');
  }else{
    add(below[0],'support',trend==='up'?'1차 지지 · 눌림 후보':'1차 지지');
    add(above[0],'resistance',trend==='up'?'돌파 확인':'반등 저항');
    add(below[1],'deep','2차 지지 · 심화 조정');
    if(trend==='up')add(below.slice(2).find(z=>z.confidence!=='탐색'),'invalidateUp','상승 추세 무효화');
  }
  return selected.slice(0,4);
}

function crossings(lines,horizontal,last,tolerance){
  const hits=[];
  for(const line of lines)for(const level of horizontal){
    if(!line.slope)continue;
    const index=line.start+(coordinate(level.price,line.scale)-line.origin)/line.slope;
    const after=Math.ceil(index-last.index);
    if(after<2||after>20||Math.abs(last.close-level.price)>tolerance*14)continue;
    hits.push({index,after,price:level.price,line:line.label,level:level.label});
  }
  const selected=[];
  for(const hit of hits.sort((a,b)=>a.after-b.after)){
    if(selected.some(p=>Math.abs(p.price-hit.price)<=tolerance))continue;
    selected.push(hit);if(selected.length===2)break;
  }
  return selected;
}

export function analyzeChartStructure(input,{through=input.length-1,splits=[],knownGaps=[]}={}){
  const basis=structureBars(input,through,splits,knownGaps),{rows}=basis,last=rows.at(-1);
  const empty={...basis,trend:'mixed',pivots:{confirmed:[],pending:[]},channels:[],trendLines:[],horizontal:[],
    averages:[],fibonacci:null,zones:[],crossings:[]};
  if(rows.length<25)return empty;
  const atr=wilderRange(rows).atr;
  if(!(atr>0))return empty;
  const long=rows.length>=100,ratio=Math.max(...rows.map(p=>p.high))/Math.min(...rows.map(p=>p.low));
  const scale=long&&ratio>=1.8?'log':'linear';
  const tolerance=clamp(atr*.42,last.close*.0025,last.close*.025);
  const pivots=structurePivots(rows,atr),p=pivots.confirmed;
  const averages=averageLevels(rows),trend=momentum(rows,averages,atr);
  const trendLinesBySide=['up','down'].map(dir=>trendLines(rows,p,atr,scale,dir,110,9)[0]).filter(Boolean)
    .map(line=>({...line,label:line.direction==='up'?'상승 추세선':'하락 추세선'}));
  const channels=[];
  for(const [horizon,lookback,span] of [['중기',155,42],['장기',390,105]]){
    const candidates=['up','down'].map(dir=>fitChannel(rows,p,atr,scale,dir,lookback,span)).filter(Boolean);
    const channel=candidates.sort((a,b)=>b.score-a.score)[0];
    if(channel&&!channels.some(c=>c.direction===channel.direction&&Math.abs(c.from-channel.from)<24))
      channels.push({...channel,horizon});
  }
  const confirmed=p.filter(point=>last.index-point.index<=210);
  const horizontal=cluster(confirmed,tolerance).flatMap(group=>{
    const indices=spaced(group.map(p=>p.index).sort((a,b)=>a-b));
    if(indices.length<2)return [];
    const price=mean(group.map(p=>p.price));
    return [{price,family:'swings',label:price>last.close?'반복 저항':'반복 지지',origins:indices,reactions:indices.length}];
  }).sort((a,b)=>Math.abs(a.price-last.close)-Math.abs(b.price-last.close)).slice(0,12);
  const fib=fibonacci(p,atr,last,trend,scale),observations=reactions(rows.slice(-240),atr);
  const mainTrend=channels.flatMap(c=>c.lines.filter(line=>line.kind!=='center')
    .map(line=>({...line,label:c.horizon+' '+line.label})));
  const sloping=[...trendLinesBySide,...mainTrend];
  const evidence=[
    ...confirmed.slice(-28).map(point=>({price:point.price,family:'swings',label:point.kind==='high'?'확정 스윙 고점':'확정 스윙 저점',origins:[point.index]})),
    ...horizontal,...averages,...(fib?.levels||[]),
    ...sloping.map(line=>({price:structureLinePrice(line,last.index),family:'sloping',label:line.label,origins:line.origins||line.touches})),
    ...observations.filter(r=>r.volumeRatio>=1.5).slice(-32).map(r=>({price:r.price,family:'volume',label:'거래량 동반 가격 반응',origins:[r.index]}))
  ];
  const candidates=zoneCandidates(evidence,observations,last,atr,tolerance);
  return {...basis,last,atr,scale,trend,pivots,channels,trendLines:trendLinesBySide,horizontal,averages,
    fibonacci:fib,zones:keyZones(candidates,trend),crossings:crossings(sloping,horizontal,last,tolerance)};
}
