import {SESSION_MODES,SESSION_LEVELS,sessionProduct,sessionLabel} from './chart-session-core.mjs';

const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const key='chart-us-sessions-v1';
export function initChartSessions(change){
 let prefs={};
 try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&typeof saved==='object')prefs=saved;}catch{}
 function options(data){
  const product=sessionProduct(data),defaultMode=product==='etf'?'all':'recent';
  return {mode:Object.hasOwn(SESSION_MODES,prefs[product])?prefs[product]:defaultMode,
   basis:prefs.basis==='all'?'all':'regular',showLevels:prefs.showLevels===true,
   levels:Object.fromEntries(Object.keys(SESSION_LEVELS).map(k=>[k,prefs.levels?.[k]!==false]))};
 }
 function set(next,focus){
  prefs={...prefs,...next};try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}
  change();
  if(focus)document.querySelector(focus)?.focus({preventScroll:true});
 }
 function buttons(data){
  const bar=el('div'),{mode,basis}=options(data);bar.className='chart-session-tabs';
  bar.setAttribute('role','group');bar.setAttribute('aria-label','미국 주식 세션 표시');
  for(const [id,label] of Object.entries(SESSION_MODES)){
   const button=el('button'),full=el('span',label),short=el('span',id==='recent'?'최근 시간외':id==='all'?'전체 세션':label);
   full.className='chart-session-full';short.className='chart-session-short';short.setAttribute('aria-hidden','true');
   button.append(full,short);button.type='button';button.dataset.chartSession=id;button.setAttribute('aria-label',label);
   button.setAttribute('aria-pressed',String(mode===id));button.onclick=()=>{
    set({[sessionProduct(data)]:id},'[data-chart-session="'+id+'"]');
   };bar.append(button);
  }
  const badge=el('span',basis==='all'?'지표 · 전체':'지표 · 정규장');
  badge.dataset.sessionBasisBadge=basis;badge.title='이동평균·RSI '+(basis==='all'?'전체 세션 기준':'정규장 기준');bar.append(badge);
  return bar;
 }
 function settings(data){
  const field=el('fieldset'),state=options(data);
  field.className='chart-session-settings';field.append(el('legend','미국 주식 분봉 세션'));
  const basisLabel=el('label','보조지표 계산 범위'),basis=el('select');basis.dataset.sessionBasis='';
  basis.add(new Option('정규장 기준','regular'));basis.add(new Option('전체 세션 기준','all'));basis.value=state.basis;
  basis.onchange=()=>set({basis:basis.value},'[data-session-basis]');basisLabel.append(basis);
  field.append(basisLabel,el('small','이동평균·RSI에 적용합니다. 진입·청산 신호, 패턴과 검증은 정규장 기준을 유지합니다.'));
  function toggle(id,label,value,disabled,update){
   const row=el('label'),input=el('input');input.type='checkbox';input.checked=value;input.disabled=disabled;input.dataset.sessionLevelToggle=id;
   input.onchange=()=>set(update(input.checked),'[data-session-level-toggle="'+id+'"]');
   row.append(input,document.createTextNode(label));return row;
  }
  field.append(toggle('enabled','시간외 주요 가격대',state.showLevels,false,showLevels=>({showLevels})));
  const levels=el('div');levels.className='chart-session-level-settings';levels.hidden=!state.showLevels;
  for(const [id,label] of Object.entries(SESSION_LEVELS))levels.append(toggle(id,label,state.levels[id],!state.showLevels,
   checked=>({levels:{...state.levels,[id]:checked}})));
  field.append(levels);return field;
 }
 return {options,buttons,settings};
}

const tformat=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const sessionTime=at=>tformat.format(at);
const tone={pre:'#b8c3cd',post:'#baa8ee',regular:'#91a5b1'};
export function drawSessionBackground(pricePane,plot,timeline,{svg,x,step,top,bottom,height,left,right}){
 const layer=svg('g',{'data-session-bands':'','pointer-events':'none'});
 for(const {kind,first,last} of timeline.bands){
  const left=x(first)-step/2,width=(last-first+1)*step;
  layer.append(svg('rect',{'data-session-shade':kind,x:left,y:top,width,height:bottom-top,fill:tone[kind],'fill-opacity':.075}));
  if(width>52)layer.append(svg('text',{x:left+4,y:top+10,fill:tone[kind],'font-size':9},sessionLabel[kind]));
 }
 pricePane.append(layer);
 let lastLabel=-Infinity;
 for(const {slot,date,first,kind,gap,skipped,closed,unobserved} of timeline.boundaries){
  const xx=Math.max(left+.5,x(slot)-step/2),y=height-2;
  if(xx>=right)continue;
  const tag=date?'date':gap?'gap':kind;
  const title=date?date+' ET'+(!first?' · 거래일 사이 시간 압축':'')+(closed?' · 휴장·주말 '+closed+'일':'')+(unobserved?' · 봉 미수신 '+unobserved+'거래일':''):
   gap?gap+'분 구간에 수신 봉 없음 · 미체결 또는 제공처 누락':sessionLabel[kind]+' 경계'+
    (skipped?' · '+skipped+'분 구간 압축 · 표시 제외 또는 봉 미수신':'');
  const g=svg('g',{'data-session-boundary':tag,'aria-label':title,...(date?{'data-session-date':date}:{})});
  g.append(svg('title',{},title));
  if(!first)g.append(svg('line',{x1:xx,x2:xx,y1:top,y2:bottom,stroke:date?'#7d96aa':'#a3afc0',
   opacity:date ? .54 : gap ? .32 : .47,'stroke-dasharray':date?'none':gap?'1 4':'2 3','pointer-events':'none'}));
  if(date&&xx-lastLabel>=57&&right-xx>=37){
   g.append(svg('text',{x:xx+2,y,fill:'#bdccd8','font-size':9},date.slice(5).replace('-','/')+(closed||unobserved?' ›':'')));lastLabel=xx;
  }
  if(!first)g.append(svg('rect',{x:xx-1,y:top,width:3,height:bottom-top,fill:'transparent'}));
  plot.append(g);
 }
}

export function drawSessionBars(pricePane,plot,timeline,{svg,x,step,y,volMax,volHeight,volBottom,volume,format,unit,lineMode}){
 const layer=svg('g',{'data-extended-candles':'',role:'group','aria-label':'미국 프리장·애프터장 봉'});
 for(const bar of timeline.candles){
  const xx=x(bar.slot),color=bar.close>=bar.open?'#c97881':'#789bce',width=Math.max(1,step*.65);
  const text=sessionLabel[bar.kind]+' · '+bar.date+' '+sessionTime(bar.from)+'–'+sessionTime(bar.to)+' ET · '+
    (bar.provisional?'진행 봉 · 잠정':'종료 봉')+' · 시 '+format(bar.open)+' / 고 '+format(bar.high)+' / 저 '+format(bar.low)+' / 종 '+format(bar.close)+' '+unit+
    ' · 거래량 '+(bar.volume==null?'미제공':bar.volume.toLocaleString('ko-KR'))+
    (bar.samples<bar.expected?' · 수신 5분봉 '+bar.samples+'/'+bar.expected+'개':'');
  const g=svg('g',{'data-extended-candle':bar.kind,[bar.kind==='pre'?'data-premarket-candle':'data-afterhours-candle']:'',
   'data-extended-slot':bar.slot,'data-extended-date':bar.date,'data-session-start':new Date(bar.from).toISOString(),
   'data-session-end':new Date(bar.to).toISOString(),'data-provisional':bar.provisional,'aria-label':text});
  g.append(svg('title',{},text));
  if(lineMode)g.append(svg('circle',{cx:xx,cy:y(bar.close),r:1.8,fill:color}));
  else g.append(svg('line',{x1:xx,x2:xx,y1:y(bar.high),y2:y(bar.low),stroke:color,opacity:.77}),
   svg('rect',{x:xx-width/2,y:Math.min(y(bar.open),y(bar.close)),width,height:Math.max(1.2,Math.abs(y(bar.open)-y(bar.close))),
    fill:color,'fill-opacity':.57,stroke:bar.provisional?color:'none','stroke-dasharray':'2 2'}));
  layer.append(g);
  if(volume&&bar.volume!=null){
   const height=bar.volume/volMax*volHeight;
   plot.append(svg('rect',{'data-extended-volume':bar.kind,x:xx-width/2,y:volBottom-height,width,height,fill:color,opacity:.39},
    null));
  }
 }
 pricePane.append(layer);
}

export function drawSessionLevels(pricePane,levels,timeline,{svg,x,step,y,left,right,top,bottom,format,reserveLabel}){
 for(const level of levels){
  const yy=y(level.price);if(yy<top||yy>bottom)continue;
  const slot=[...timeline.atSlot].find(([,p])=>p.from>=level.knownAt)?.[0];
  const xx=Math.max(left,slot!=null?x(slot)-step/2:x(timeline.count-1)+step/2),tx=right-4;
  if(xx>=right)continue;
  const name=SESSION_LEVELS[level.key],color=level.key==='close'?'#a6bfcb':tone[level.key.startsWith('pre')?'pre':'post'];
  const label=name+' '+format(level.price)+(level.provisional?' 잠정':'');
  const line=svg('line',{'data-session-level':level.key,'data-known-at':new Date(level.knownAt).toISOString(),
   'data-provisional':!!level.provisional,x1:xx,x2:right,y1:yy,y2:yy,stroke:color,opacity:.8,
   'stroke-dasharray':level.provisional?'2 4':'6 4'});
  line.append(svg('title',{},level.date+' · '+label+' · '+(level.provisional?'세션 진행 중':'세션 종료')+' · 확인 '+sessionTime(level.knownAt)+' ET'));
  pricePane.append(line);
  for(const delta of [-4,12,-17,24,-29,36,-41,48,60]){
   if(!reserveLabel(tx,yy+delta,label.length*6.4+7,'end'))continue;
   pricePane.append(svg('text',{'data-session-level-label':level.key,x:tx,y:yy+delta,'text-anchor':'end',fill:color,
    'font-size':9,'paint-order':'stroke',stroke:'#101a22','stroke-width':3},label));break;
  }
 }
}
