import {analyzeAuction,auctionAt,auctionMetrics,AUCTION_VERSION} from './chart-auction-core.mjs';

const trendText={up:'상승',down:'하락',flat:'횡보',transition:'전환 중',unknown:'판단 보류'};
const statusText={candidate:'후보',confirmed:'확인',retest:'재테스트',valid:'유효',invalid:'무효',target:'목표 구간 도달',expired:'관찰 종료'};
const typeText={bullTrap:'불트랩',bearTrap:'베어트랩'};
const colors={up:'#59d6ad',down:'#ff7e87',pending:'#f1c86e',neutral:'#96b4c5'};
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const svg=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value);return n;};
const title=e=>typeText[e.type]||(e.side==='up'?'상방 돌파':'하방 이탈');
const timeFrames=[['5m','5분'],['15m','15분'],['30m','30분'],['60m','1시간'],['4h','4시간'],['1d','일봉']];
const ranks=new Map(timeFrames.map(([key],index)=>[key,index]));
const labels=new Map([...timeFrames,['1w','주봉']]);
const ratio=(numerator,denominator)=>denominator?
  (100*numerator/denominator).toFixed(1)+'% ('+numerator+'/'+denominator+')':'표본 없음';
const models=new WeakMap();
function modelFor(rows,timeframe){
  if(!models.has(rows))models.set(rows,new Map());
  const cached=models.get(rows);
  if(!cached.has(timeframe))cached.set(timeframe,analyzeAuction(rows,timeframe));
  return cached.get(timeframe);
}

const storageKey='chart-auction-confirmed-v'+AUCTION_VERSION;
function firstConfirmations(data,model){
  const key=[data.market,data.symbol,model.timeframe].join(':'),seen=new Map();
  try{
    const archive=JSON.parse(localStorage.getItem(storageKey)||'{}'),now=Date.now();
    const stored=archive[key]?.events||[];
    for(const event of stored)if(Date.parse(event.at)>now-90*864e5)seen.set(event.id,event);
    let changed=stored.length!==seen.size;
    for(const e of model.events)if(e.state==='confirmed'&&!seen.has(e.id)){
      seen.set(e.id,{id:e.id,type:e.type,side:e.side,state:e.state,at:e.at,price:e.price,reason:e.reason,
        zone:{lower:e.zone.lower,upper:e.zone.upper},invalidation:e.invalidation,startedAt:e.startedAt,confirmedAt:e.confirmedAt});
      changed=true;
    }
    if(!changed)return seen;
    delete archive[key];archive[key]={events:[...seen.values()].slice(-240)};
    for(const old of Object.keys(archive).slice(0,-16))delete archive[old];
    localStorage.setItem(storageKey,JSON.stringify(archive));
  }catch{}
  return seen;
}

export function prepareAuction(data,context){
  const timeframe=data.frameInfo?.timeframe;
  if(!timeframe||!data.bars?.length)return null;
  const model=modelFor(data.bars,timeframe);
  const archive=firstConfirmations(data,model);
  return {model,archive,context};
}

export function auctionComparison(frames){
  const block=node('details',null,'chart-auction auction-comparison');
  block.append(node('summary','같은 기간의 시간봉별 검증'));
  const observed=frames.filter(d=>d.bars.some(bar=>!bar.provisional));
  if(observed.length<2){block.append(node('p','비교할 시간봉 자료가 부족합니다.'));return block;}
  const at=bar=>Date.parse(bar.end||bar.asOf);
  const from=Math.max(...observed.map(d=>at(d.bars.find(bar=>!bar.provisional))));
  const to=Math.min(...observed.map(d=>at(d.bars.findLast(bar=>!bar.provisional))));
  if(from>=to){block.append(node('p','시간봉의 공통 거래 기간을 확인할 수 없습니다.'));return block;}
  const date=value=>new Date(value).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'});
  block.append(node('p',date(from)+' ~ '+date(to)+' KST · 공통 기간의 마감봉','auction-note'));
  const scroll=node('div',null,'auction-comparison-scroll'),table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
  for(const label of ['시간봉','확인 / 100봉당','허위 돌파 탐지','확인 지연','방향 1ATR 도달','구조 목표 도달'])
    header.append(node('th',label));
  head.append(header);
  for(const d of observed){
    const model=modelFor(d.bars,d.frameInfo.timeframe),m=auctionMetrics(model,{from,to}),row=node('tr');
    row.append(node('th',labels.get(model.timeframe)));
    for(const value of [m.confirmed+'건 / '+(m.bars? (100*m.confirmed/m.bars).toFixed(2):'—'),
      ratio(m.detected,m.failures),m.delay==null?'—':m.delay+'봉',ratio(m.correct,m.evaluated),ratio(m.targets,m.targeted)])
      row.append(node('td',value));
    body.append(row);
  }
  table.append(head,body);scroll.append(table);block.append(scroll);
  block.append(node('p','허위 돌파 분모는 구간 안쪽을 지나 반대편에서 마감한 사례입니다. 방향과 구조 목표는 확인 이후 봉에서 평가합니다.','auction-note'));
  return block;
}

function matchingContext(input,cutoff,direction){
  return timeFrames.filter(([timeframe])=>ranks.get(timeframe)>ranks.get(input.model.timeframe)).map(([timeframe,label])=>{
    const rows=input.context?.(timeframe),last=rows?.findLastIndex(row=>!row.provisional&&Date.parse(row.end||row.asOf)<=cutoff)??-1;
    const trend=last>=0?auctionAt(modelFor(rows,timeframe),Date.parse(rows[last].end||rows[last].asOf))?.trend:'unknown';
    const comparison=['up','down'].includes(direction)&&['up','down'].includes(trend)?(direction===trend?'일치':'충돌'):'비교 보류';
    return label+' '+trendText[trend]+' · '+comparison;
  });
}

export function renderAuction(input,{frames,atLatest,format,when,currency,plot,layer,x,y,left,right,top,bottom}){
  const cut=atLatest?Infinity:Date.parse(input.model.bars.find(p=>p.asOf===frames.at(-1).asOf)?.end||frames.at(-1).asOf);
  const summary=auctionAt(input.model,cut),panel=node('section',null,'chart-auction');
  panel.setAttribute('aria-label','매물대·트랩 분석');
  panel.append(node('h3','매물대·트랩 분석'));
  if(!summary?.atr){
    panel.append(node('p','판단 보류 · 연속 마감봉과 변동성 표본이 부족합니다.'));
    return panel;
  }
  const {current,absorption,support,resistance,provisional}=summary;
  const direction=absorption.length===1?absorption[0].side:null;
  const range=z=>z?format(z.lower)+' ~ '+format(z.upper):'판단 보류';
  const phase=current?title(current)+' · '+statusText[current.state]:'판단 보류';
  const dataTime=when(summary.at),rows=node('dl',null,'auction-overview');
  for(const [key,value] of [
    ['마감 기준',dataTime+' · '+labels.get(input.model.timeframe)],['현재 추세',trendText[summary.trend]],
    ['매물대 소화',direction?(direction==='up'?'상방 후보':'하방 후보'):'불명확'],
    ['현재 신호',phase],['지지 구간',range(support)],['저항 구간',range(resistance)]
  ])rows.append(node('dt',key),node('dd',value));
  panel.append(rows);
  const comparisons=matchingContext(input,cut,current?.side||direction||(summary.trend==='up'||summary.trend==='down'?summary.trend:null));
  if(comparisons.length)panel.append(node('p',comparisons.join(' / '),'auction-note'));
  const detail=node('div',null,'auction-detail');
  detail.setAttribute('aria-live','polite');
  const selectedButtons=[];
  function show(value){
    const {zone,side}=value,key=value.state?title(value)+' · '+statusText[value.state]:value.label;
    const test=zone&&side?(side==='up'?'상단 ': '하단 ')+format(side==='up'?zone.upper:zone.lower)+' 바깥 종가와 후속 구조 확인':null;
    detail.replaceChildren(node('strong',key),node('p',range(zone)+' '+currency+(zone?.touches?.length?' · 접촉 '+zone.touches.length+'회':'')));
    if(value.at)detail.append(node('p','발생 '+when(value.at)+' · '+labels.get(input.model.timeframe)));
    if(value.reason)detail.append(node('p',value.reason));
    if(test)detail.append(node('p','경계 기준 '+test));
    if(value.invalidation)detail.append(node('p','무효화 · '+format(value.invalidation)+(side==='up'?' 아래':' 위')+' 종가'));
    if(value.target)detail.append(node('p','다음 '+(side==='up'?'저항 ':'지지 ')+range(value.target)+' '+currency));
    if(value.reasons?.length)detail.append(node('p','근거 · '+value.reasons.join(' / ')));
    if(value.counter?.length)detail.append(node('p','반대·미확인 근거 · '+value.counter.join(' / ')));
    selectedButtons.forEach(([button,item])=>button.setAttribute('aria-pressed',String(value===item)));
  }
  const positions=new Map(frames.map((p,i)=>[p.asOf,i]));
  const actions=node('div',null,'auction-actions');
  function detailButton(label,value){
    const button=node('button',label);button.type='button';button.setAttribute('aria-pressed','false');button.onclick=()=>show(value);
    selectedButtons.push([button,value]);actions.append(button);return button;
  }
  function interaction(marker,value){
    marker.setAttribute('role','button');marker.setAttribute('tabindex','0');
    marker.setAttribute('aria-label',value.label||title(value)+' '+statusText[value.state]);
    marker.onpointerdown=e=>e.stopPropagation();
    const open=()=>{show(value);detail.scrollIntoView({block:'nearest'});};
    marker.onclick=e=>{e.stopPropagation();open();};
    marker.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();open();}};
  }
  const bands=new Map();
  function band(value,color){
    const z=value.zone,upper=Math.max(top,y(z.upper)),lower=Math.min(bottom,y(z.lower));
    if(lower<=upper)return;
    const start=Math.max(left,x(positions.get(value.startAt||z.startAt)??0)-3);
    const box=svg('rect',{x:start,y:upper,width:Math.max(1,right-start),height:Math.max(2,lower-upper),fill:color,
      'fill-opacity':.13,stroke:color,'stroke-opacity':.52,'stroke-dasharray':'4 3','data-auction-zone':''});
    const key=z.lower+':'+z.upper,previous=bands.get(key);
    interaction(box,value);
    if(previous)previous.replaceWith(box);else layer.append(box);
    bands.set(key,box);
  }
  for(const [zone,label,side] of [[support,'지지 매물대','down'],[resistance,'저항 매물대','up']]){
    if(!zone)continue;const value={zone,label,side};detailButton(label,value);band(value,colors.neutral);
  }
  for(const a of absorption){
    const value={...a,label:(a.side==='up'?'상방':'하방')+' 소화 후보'};
    detailButton(value.label,value);band(value,colors.pending);
  }
  if(provisional){
    const value={...provisional,label:'진행 봉 · '+(provisional.side==='up'?'상방':'하방')+' 후보',reason:'진행 중인 봉에서 경계를 넘었습니다. 마감 이후 다시 확인합니다.'};
    detailButton(value.label,value);band(value,colors.pending);
  }
  const merged=new Map(summary.events.map(e=>[e.id+':'+e.state+':'+e.at,e]));
  for(const e of input.archive.values())if(positions.has(e.at)&&Date.parse(e.at)<=cut){
    const found=[...merged].find(([,item])=>item.id===e.id&&item.state==='confirmed');
    if(found)merged.delete(found[0]);
    merged.set(e.id+':confirmed:'+e.at,found?{...found[1],...e}:e);
  }
  const markerEvents=[...merged.values()].filter(e=>positions.has(e.at)&&(['confirmed','retest'].includes(e.state)||e===current&&e.state==='candidate'))
    .sort((a,b)=>positions.get(a.at)-positions.get(b.at)).slice(-10);
  const marks=svg('g',{'data-auction-marks':''});plot.append(marks);
  markerEvents.forEach((e,index)=>{
    const cx=x(positions.get(e.at)),cy=y(e.price);
    if(cy<top||cy>bottom)return;
    const g=svg('g',{'data-auction-signal':e.type,'data-auction-state':e.state});
    const label=e.state==='retest'?'재시험':title(e)+(e.state==='candidate'?' 후보':''),w=Math.max(26,label.length*11+8),color=e.state==='candidate'?colors.pending:colors[e.side];
    const xx=Math.max(left+w/2,Math.min(right-w/2,cx)),yy=Math.max(top+12,Math.min(bottom-12,cy+(index%2?-18:20)));
    const box=svg('rect',{x:xx-w/2,y:yy-10,width:w,height:17,rx:4,fill:'#132029',stroke:color});
    const text=svg('text',{x:xx,y:yy+2,'text-anchor':'middle',fill:color,'font-size':10,'pointer-events':'none'});text.textContent=label;
    g.append(svg('line',{x1:cx,x2:xx,y1:cy,y2:yy,stroke:color}),box,text);interaction(g,e);marks.append(g);
  });
  if(current){
    detailButton(phase,current);
    if(['confirmed','retest','valid'].includes(current.state)){
      const from=x(frames.length-1),color=colors[current.side],stop=y(current.invalidation);
      if(stop>top&&stop<bottom)layer.append(svg('line',{x1:Math.max(left,from-36),x2:right,y1:stop,y2:stop,
        stroke:color,'stroke-dasharray':'2 4','data-auction-invalidation':''}));
      if(current.target){
        const goal=(current.target.upper+current.target.lower)/2,endpoint=y(goal),origin=y(summary.close);
        const value={...current,zone:current.target,label:'다음 주요 가격 구간'};
        detailButton(value.label,{...value,state:null});band(value,color);
        if(endpoint>=top&&endpoint<=bottom&&origin>=top&&origin<=bottom)layer.append(svg('path',{
          d:'M '+from+','+origin+' L '+(right-2)+','+endpoint,fill:'none',stroke:color,'stroke-opacity':.75,
          'stroke-dasharray':'4 4','data-auction-conditional':''}));
      }
    }
  }
  const recent=[...merged.values()].filter(e=>e.state==='confirmed').sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).slice(-8).reverse();
  const history=node('details',null,'auction-history');history.append(node('summary','확인 신호 및 검증'));
  const list=node('ul');
  for(const e of recent){
    const item=node('li'),button=node('button',when(e.at)+' · '+title(e));
    const outcome=summary.events.findLast(row=>row.id===e.id&&row.state!=='candidate');
    button.type='button';button.onclick=()=>show({...e,reason:[e.reason,outcome&&outcome.state!=='confirmed'?'후속 상태 '+statusText[outcome.state]:null].filter(Boolean).join(' · ')});
    item.append(button);list.append(item);
  }
  history.append(list);
  const metric=auctionMetrics(input.model,{to:cut});
  history.append(node('p','검증 '+metric.bars+'봉 · 확인 '+metric.confirmed+'건 · 100봉당 '+(metric.bars?(100*metric.confirmed/metric.bars).toFixed(2):'—')+'건'));
  history.append(node('p','허위 돌파 탐지 '+ratio(metric.detected,metric.failures)+' · 확인 지연 중앙값 '+(metric.delay??'—')+'봉'));
  history.append(node('p','확인 방향 1ATR 도달 '+ratio(metric.correct,metric.evaluated)+' · 구조 목표 도달 '+ratio(metric.targets,metric.targeted)));
  history.append(node('p','마감봉 기준으로 평가합니다. 후속 표본이 부족하거나 누락 구간을 만난 미완료 사례는 집계에서 빠집니다. 확인 기록은 이 브라우저에 보관됩니다.','auction-note'));
  panel.append(actions,detail,history,node('p','OHLCV로 추정한 관찰 구조입니다. 주문장·체결 방향·가격대별 거래량 자료는 제공되지 않습니다. 점선은 재시험 유지 시 다음 관찰 구간입니다.','auction-note'));
  if(current)show(current);
  else if(absorption.length)show({...absorption[0],label:'매물대 소화 후보'});
  else detail.append(node('p','구간이나 신호를 선택하면 근거와 확인 기준을 볼 수 있습니다.'));
  return panel;
}
