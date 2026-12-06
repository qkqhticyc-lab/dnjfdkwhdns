import {analyzeChartStructure,structureLinePrice} from './chart-structure-core.mjs';
import {krTick} from './price-display.mjs';

const ns='http://www.w3.org/2000/svg';
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(className)node.className=className;return node;};
const svg=(tag,attrs={},text)=>{const node=document.createElementNS(ns,tag);for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);if(text)node.textContent=text;return node;};
const settingsKey='chart-structure-options-v1';
const labels={auto:'자동 작도',channels:'추세 채널',horizontal:'지지·저항',fibonacci:'피보나치',zones:'핵심 타점'};
const trends={up:'상승',down:'하락',mixed:'횡보·혼조'};
const colors={support:'#71d7bf',deep:'#73a7f2',resistance:'#ffb477',inside:'#e2c887',invalidateUp:'#f89099',invalidateDown:'#f89099'};
const options={auto:false,channels:false,horizontal:false,fibonacci:false,zones:true};
try{
  const saved=JSON.parse(localStorage.getItem(settingsKey));
  for(const key of Object.keys(labels))if(typeof saved?.[key]==='boolean')options[key]=saved[key];
}catch{}
const memo=new WeakMap();

export function structureControls(onChange){
  const tools=el('fieldset',null,'chart-structure-controls');
  tools.append(el('legend','가격대 작도'));
  for(const [key,label] of Object.entries(labels)){
    const row=el('label'),input=el('input');
    input.type='checkbox';input.checked=options[key];input.dataset.structureToggle=key;
    input.onchange=()=>{
      options[key]=input.checked;
      try{localStorage.setItem(settingsKey,JSON.stringify(options));}catch{}
      onChange();
    };
    row.append(input,document.createTextNode(label));tools.append(row);
  }
  return tools;
}

export function chartStructureAt(frames,through,metadata,layers=options){
  if(!Object.keys(labels).some(key=>layers[key]))return null;
  let cache=memo.get(frames);
  if(!cache||cache.metadata!==metadata){cache={metadata,models:new Map()};memo.set(frames,cache);}
  if(!cache.models.has(through)){
    if(cache.models.size>=12)cache.models.delete(cache.models.keys().next().value);
    cache.models.set(through,analyzeChartStructure(frames,{through,splits:metadata?.splits,knownGaps:metadata?.knownGaps}));
  }
  return cache.models.get(through);
}

export const showStructureCrossings=(layers=options)=>layers.horizontal&&(layers.auto||layers.channels);
export const showStructureZones=(layers=options)=>layers.zones;

function displayedZone(zone,currency){
  const tick=price=>currency==='KRW'?krTick(price):currency==='JPY'?1:currency==='USD'&&price<1?.0001:.01;
  const lowerTick=tick(zone.lower),upperTick=tick(zone.upper);
  return {...zone,lower:Math.max(lowerTick,Math.floor(zone.lower/lowerTick)*lowerTick),
    upper:Math.ceil(zone.upper/upperTick)*upperTick};
}

function condition(zone,price){
  const lo=price(zone.lower),hi=price(zone.upper);
  if(zone.role==='invalidateUp')return `마감 종가가 ${lo} 아래면 이 상승 추세의 지지 가정을 무효로 봅니다.`;
  if(zone.role==='invalidateDown')return `마감 종가가 ${hi} 위로 올라서면 이 하락 추세의 저항 가정을 무효로 봅니다.`;
  if(zone.role==='resistance')return `마감 종가가 ${hi} 위에 안착하고 다음 재시험에서 구간을 지키면 돌파를 확인합니다. 다시 ${lo} 아래로 마감하면 돌파 가정을 취소합니다.`;
  if(zone.role==='inside')return `마감 종가가 ${hi} 위로 안착하거나 ${lo} 아래로 이탈하는지 확인합니다. 재시험의 지지·저항 여부로 방향을 판단합니다.`;
  return `${lo} 위를 지킨 뒤 ${hi} 위로 마감하는지 확인합니다. ${lo} 아래에서 마감하면 이 지지 가정을 취소합니다.`;
}

function showZone(zone,{format,model,reference,referenceLabel,when,trigger,currency}){
  const panel=el('dialog',null,'chart-structure-dialog');
  const head=el('div',null,'chart-structure-dialog-head'),close=el('button','닫기');
  close.type='button';close.onclick=()=>panel.close();head.append(el('h3',zone.label),close);panel.append(head);
  panel.append(el('strong',format(zone.lower)+' ~ '+format(zone.upper)+' '+currency),
    el('p','분석 기준 '+when(model.asOf)+' 마감 · '+trends[model.trend]));
  const distance=reference<zone.lower?(zone.lower/reference-1)*100:reference>zone.upper?(zone.upper/reference-1)*100:0;
  const details=el('dl');
  for(const [key,value] of [
    ['중첩 근거',zone.evidence.join(' / ')],
    ['과거 가격 반응',zone.reactions+'회'+(zone.highVolume?' · 거래량 동반 '+zone.highVolume+'회':'')],
    [referenceLabel+'와 거리',!distance?'구간 안':(distance>0?'+':'')+distance.toFixed(2)+'% · 가까운 경계 기준'],
    ['신뢰도',zone.confidence+' · 서로 다른 근거 '+zone.evidence.length+'개와 반복 반응 기준'],
    ['확인·무효화 조건',condition(zone,format)]
  ])details.append(el('dt',key),el('dd',value));
  panel.append(details);
  document.body.append(panel);panel.setAttribute('aria-label',zone.label+' 상세');
  panel.addEventListener('close',()=>{panel.remove();trigger?.focus({preventScroll:true});},{once:true});
  panel.addEventListener('click',e=>{if(e.target===panel){const rect=panel.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)panel.close();
  }});
  panel.showModal();
}

export function renderChartStructure(model,{x,y,plot,pricePane,window,left,right,top,bottom,
  format,when,currency,metadata,reference,referenceLabel,historical,layers=options,unit=currency}){
  const host=el('section',null,'chart-structure-summary');
  host.setAttribute('aria-label','자동 작도와 핵심 타점');
  if(!model)return host;
  host.dataset.structureAsOf=model.asOf||'';
  host.dataset.structureTrend=model.trend;
  const basis=el('p',model.asOf?'작도 기준 '+when(model.asOf)+' 마감 · '+trends[model.trend]+(model.scale==='log'?' · 로그 가격 계산':''):'마감봉 확인 중');
  host.append(basis);
  if(metadata?.leveraged)host.append(el('p','레버리지 ETF · 일일 배율과 복리 효과로 장기 채널이 기초지수와 다르게 나타날 수 있습니다.','chart-structure-warning'));
  if(model.uncertain.length)host.append(el('p','큰 가격 단절이 확인된 '+model.uncertain[0].date+' 이후 구간으로 작도를 제한했습니다.','chart-structure-warning'));
  if(model.adjustments.length)host.append(el('p','분할·병합 '+model.adjustments.length+'건을 분석 가격에 보정했습니다.'));
  if(historical)host.append(el('p','이 시점까지 마감된 봉 기준 · 화면 가격 단위로 표시'));
  const fx=i=>x(i-window.start),last=model.last?.index??window.end-1;
  const normalized=new Map(model.rows.map(row=>[row.index,row.scale]));
  const display=(price,index)=>price/(normalized.get(index)||1);
  const layer=svg('g',{'data-chart-structure-layer':'','pointer-events':'none'});
  pricePane.prepend(layer);
  const xEnd=right,knownEnd=fx(last);
  const available=Math.max(0,(right-knownEnd)/(fx(last+1)-knownEnd));
  const showLine=(line,color,style)=>{
    let solid='',projected='',scale=null;
    const start=Math.max(line.start,window.start),end=last+Math.floor(available);
    for(let index=start;index<=end;index++){
      const value=structureLinePrice(line,index);
      if(!(value>0))continue;
      const point=fx(index).toFixed(2)+','+y(display(value,index)).toFixed(2);
      if(index<=last){
        const next=normalized.get(index)||1;
        solid+=(scale===next?'L':'M')+point;
        scale=next;
      }
      if(index>=last)projected+=(projected?'L':'M')+point;
    }
    for(const [path,dash] of [[solid,style],[projected,'3 5']]){
      if(path.length&&!path.includes('L'))continue;
      if(path){
        const trace=svg('path',{d:path,fill:'none',stroke:color,'stroke-width':1.2,
          opacity:.78,'stroke-dasharray':dash,'data-structure-line':line.kind||'trend'});
        trace.append(svg('title',{},line.label));layer.append(trace);
      }
    }
  };
  if(layers.auto){
    for(const line of model.trendLines)showLine(line,line.direction==='up'?'#74d7bf':'#edac9d','none');
    for(const pivot of [...model.pivots.confirmed.slice(-18),...model.pivots.pending]){
      if(pivot.index<window.start||pivot.index>=window.end)continue;
      const candidate=!pivot.confirmedAt,color=pivot.kind==='high'?'#edac9d':'#74d7bf';
      const mark=svg('circle',{cx:fx(pivot.index),cy:y(display(pivot.price,pivot.index)),r:candidate?3.5:2.5,
        fill:candidate?'none':color,stroke:color,'stroke-dasharray':candidate?'2 2':'none',
        'data-structure-pivot':candidate?'candidate':'confirmed'});
      mark.append(svg('title',{},(candidate?'후보 피벗 · 확인 대기':'확정 피벗 · '+when(pivot.confirmedAt))));layer.append(mark);
    }
    host.append(el('p','피벗은 오른쪽 3개 봉이 마감된 뒤 확정합니다. 빈 원은 후보입니다.'));
  }
  if(layers.channels){
    for(const channel of model.channels)for(const line of channel.lines){
      const color=channel.direction==='up'?'#66c7ae':'#ea9e94';
      showLine({...line,label:channel.horizon+' '+line.label},color,line.kind.endsWith('Extension')?'2 6':line.kind==='center'?'5 5':'none');
    }
    host.append(el('p',model.channels.length?model.channels.map(c=>c.horizon+' '+trends[c.direction]+' 채널 · '+c.touches+'회 확인').join(' / '):'양쪽 접촉과 변동폭을 충족한 추세 채널이 없습니다.'));
  }
  const horizontal=(levels,color,kind,dash)=>{
    const first=Math.max(window.start,last-95,model.adjustments[0]?.index||0);
    for(const level of levels){
      const yy=y(level.price);
      if(yy<top||yy>bottom)continue;
      const line=svg('line',{x1:fx(first),x2:xEnd,y1:yy,y2:yy,stroke:color,'stroke-dasharray':dash,
        opacity:.66,'data-structure-line':kind});
      line.append(svg('title',{},level.label+' '+format(level.price)));layer.append(line);
      if(kind==='fibonacci')layer.append(svg('text',{x:right-5,y:yy-3,fill:color,'font-size':10,'text-anchor':'end'},level.label.replace('피보나치 ','')));
    }
  };
  if(layers.horizontal)horizontal(model.horizontal,'#b2cdd9','horizontal','5 5');
  if(layers.fibonacci){
    horizontal(model.fibonacci?.levels||[],'#cabcff','fibonacci','2 5');
    if(model.fibonacci)host.append(el('p','피보나치 '+trends[model.fibonacci.direction]+' 파동 · '+when(model.fibonacci.a.at)+' ~ '+when(model.fibonacci.b.at)));
  }
  if(layers.zones){
    const row=el('div',null,'chart-structure-zones'),buttons=svg('g',{'data-structure-zone-buttons':''});
    const markerSlots=[];
    for(const [index,raw] of model.zones.entries()){
      const zone=displayedZone(raw,currency);
      const color=colors[zone.role],label=(index+1)+' '+zone.label;
      const button=el('button',label+' · '+format(zone.lower)+' ~ '+format(zone.upper));
      button.type='button';button.dataset.structureZone=zone.role;
      const open=()=>showZone(zone,{format,model,reference,referenceLabel,when,trigger:button,currency:unit});
      button.onclick=open;row.append(button);
      const xx=Math.max(left,fx(Math.max(last-14,model.adjustments[0]?.index||0)));
      layer.append(svg('rect',{x:xx,y:y(zone.upper),width:Math.max(0,right-xx),
        height:Math.max(1,y(zone.lower)-y(zone.upper)),fill:color,stroke:color,
        'fill-opacity':.075,'stroke-opacity':.56,'stroke-width':.8,'data-structure-zone-band':zone.role}));
      const yy=y(zone.center);
      if(yy<top+10||yy>bottom-10||markerSlots.some(at=>Math.abs(at-yy)<23))continue;
      markerSlots.push(yy);
      const badge=svg('g',{role:'button',tabindex:0,'aria-label':label,'data-structure-zone-marker':zone.role});
      badge.append(svg('rect',{x:right-24,y:yy-9,width:21,height:18,rx:4,fill:'#162831',stroke:color}),
        svg('text',{x:right-13.5,y:yy+4,fill:color,'text-anchor':'middle','font-size':11,'pointer-events':'none'},String(index+1)));
      badge.onpointerdown=e=>e.stopPropagation();
      badge.onclick=e=>{e.stopPropagation();open();};
      badge.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation();open();}};
      buttons.append(badge);
    }
    plot.append(buttons);
    if(row.childElementCount)host.append(row);
    else host.append(el('p','독립 근거가 겹치는 핵심 가격대가 없습니다.'));
  }
  if(showStructureCrossings(layers)){
    for(const hit of model.crossings){
      const xx=fx(hit.index),yy=y(hit.price);
      if(xx<=xEnd-5&&yy>=top+5&&yy<=bottom-5){
        const mark=svg('rect',{x:xx-3,y:yy-3,width:6,height:6,fill:'#e7c98d',
          transform:`rotate(45 ${xx} ${yy})`,'data-structure-crossing':''});
        mark.append(svg('title',{},hit.after+'봉 뒤 기하 교차 · '+hit.line+' × '+hit.level+' '+format(hit.price)));layer.append(mark);
      }
      host.append(el('p','기하 교차 · 기준 시점에서 약 '+hit.after+'봉 뒤 · '+hit.line+' × '+hit.level+' '+format(hit.price)+' '+unit));
    }
  }
  return host;
}
