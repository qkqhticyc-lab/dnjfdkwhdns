import {validateEntryMethods} from './entry-method-validation.mjs';
import{newsDateForBar}from'./stock-news-core.mjs';
import{reboundCandidate}from'./rebound-candidate-core.mjs';
import{entryTrigger,ENTRY_KEYS}from'./entry-types.mjs';
import{formatPrice,formatTarget,formatPriceReason,displayPrice,priceDistancePct}from'./price-display.mjs';
import{chartPriceSummary,chartAxisPrices}from'./chart-price.mjs';
import{drawAxisPrices}from'./chart-axis-price.js';
import{extendedTimeline,drawExtendedCandles}from'./chart-extended-candles.js';
import{sessionTimeline,sessionPriceLevels,sessionLabel,sessionSnapshotAt,fullSessionIndicators}from'./chart-session-core.mjs';
import{drawSessionBackground,drawSessionBars,drawSessionLevels,sessionTime}from'./chart-session-ui.js';
import{viewWindow,setWindow,zoomWindow,scalePrice,chartPaneLayout,volumeFractionAt,chartHorizontalLayout,timeframeWindow,cursorBar}from'./chart-viewport.mjs';
import{SHORT_FRAMES}from'./intraday-feed.mjs';
import{chartWeekStart}from'./chart-weekly.mjs';
import{prepareAuction,renderAuction,chartStructureReadout,structureStatus,maAlignment}from'./chart-auction.js';
import{chartDetail}from'./chart-detail.js';
import{GUIDE_LINES}from'./chart-guide-core.mjs';
import{STRATEGY_RULES}from'./strategy-core.mjs';
import{buildTradePlan,PLAN_RULES}from'./trade-plan.mjs';
import{entrySnapshot,entryRecords}from'./entry-snapshot.mjs';
import{priceCrosshair}from'./chart-crosshair.js';
import{chartDrawingTools}from'./chart-drawing.js';
import{entryReviewCard}from'./entry-review.js';
import{chartStructureAt,renderChartStructure,showStructureCrossings,showStructureZones,structureControls}from'./chart-structure.js';
const GUIDE_RULES=STRATEGY_RULES.map(r=>['tp1','tp2'].includes(r.key)?{...r,label:r.key==='tp1'?'과거 신호 TP1 · 1.5R':'과거 신호 TP2 · 2.5R',rule:r.key==='tp1'?'TP1은 신호 당시 초기 위험의 1.5배로 고정합니다. 추세·수렴 진입은 최근 5봉 저점을 참고한 0.75~1.5ATR 위험, 과매도 반등은 해당 구간 저점−0.2ATR의 0.75~2ATR·8% 이내 위험을 씁니다. 진입 다음 봉부터 고가 도달을 확인합니다.':r.rule}:r);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},ns='http://www.w3.org/2000/svg',svg=(tag,attrs={},text)=>{const n=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;return n;},num=(v,d=2)=>Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
const viewStates=new Map();
const storedVolume=()=>{try{const value=localStorage.getItem('chart-volume-fraction-v1'),n=value==null?NaN:Number(value);return Number.isFinite(n)&&n>0&&n<=.5?n:.16;}catch{return .16;}};
const storedRSI=()=>{try{const v=Number(localStorage.getItem('chart-rsi-fraction-v1'));return v>=.08&&v<=.35?v:.15;}catch{return .15;}};
const prefs={volumeFraction:storedVolume(),rsiFraction:storedRSI(),frame:'daily',count:120,averages:true,signals:true,patterns:true,levels:true,maxRiskPct:8};
const when=(at,frame)=>['1d','1w'].includes(frame.timeframe)?at:new Date(at).toLocaleString('ko-KR',{timeZone:frame.timezone||'UTC',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const trendLabel=maAlignment;
const mobileControls=matchMedia('(max-width:760px), (max-width:1099px) and (pointer:coarse)');
export function guideView(data,options={}){
 const unit=data.unit||data.currency;
 const price=v=>formatPrice(v,data.currency,{digits:data.digits}),target=v=>data.digits==null?formatTarget(v,data.currency):price(v);
 const reason=s=>formatPriceReason(String(s||'')
  .replaceAll('20봉 고가 대비 낙폭','관찰 시작 시 20봉 고가 대비 낙폭')
  .replace(/(?: · 같은 봉 TP 접촉 시| 목표 도달과 같은 봉이면) 체결 순서 미확인\./g,'').trim(),data.currency);
 let guideFrame=options.frame||prefs.frame;
 if(options.count)prefs.count=options.count;
 const section=el('section',null,'panel chart-guide');section.setAttribute('aria-label','공개 규칙 보조지표');
 const head=el('div',null,'guide-heading');head.append(el('div','LIVE CHART · 자체 규칙 v3','eyebrow'));
 section.append(head,el('p','가격·거래량·이동평균·매매 신호를 함께 봅니다. 진행 봉의 잠정 신호는 가격 변화에 따라 사라질 수 있습니다.','guide-note'));
 const toggleControls=el('div',null,'guide-toggle-controls');
 const controls=el('div',null,'guide-controls'),tabs=options.compact?options.frameTabs:el('div',null,'guide-tabs');
 if(!options.compact){
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','차트 시간봉');
  const timeframes=[...(options.allowFifteenMinute?Object.entries(SHORT_FRAMES).map(([key,{label,minutes}])=>[key,label,minutes===60?'1h':minutes+'m']):[]),
   ['fourHour','4시간봉','4h'],['daily','일봉','1D'],['weekly','주봉','1w']];
  for(const [key,label,short] of timeframes){
   const button=el('button',short);button.type='button';button.dataset.guideFrame=key;
   button.setAttribute('aria-label',label);button.title=label;
   button.onclick=()=>{if(options.onFrame)options.onFrame(key);else{guideFrame=key;draw();}};
   tabs.append(button);
  }
 }
 const range=el('label','표시 봉 수 '),select=el('select');select.setAttribute('aria-label','보조지표 표시 봉 수');for(const count of[22,60,66,120,132,240,252,500]){const o=el('option',count===500?'전체 (최대 500봉)':count+'봉');o.value=count;select.append(o);}select.value=prefs.count;select.onchange=()=>{prefs.count=+select.value;draw();};range.append(select);if(!options.range)controls.append(range);
 if(options.display){if(!options.compact)toggleControls.append(options.display.controls());}
 else for(const[key,label]of[['averages','이동평균'],['signals','신호 표시'],['patterns','삼각수렴·박스 패턴'],['levels','신호 진입가·TP']]){const l=el('label'),input=el('input');input.type='checkbox';input.checked=prefs[key];input.dataset.guideToggle=key;input.onchange=()=>{prefs[key]=input.checked;if(options.onSettingsChange)options.onSettingsChange();else draw();};l.append(input,document.createTextNode(label));toggleControls.append(l);}if(options.settingsHost)options.settingsHost.replaceChildren(toggleControls);else controls.append(toggleControls);section.append(controls);
 const volumeLabel=el('label','거래량 영역 '),volumeControl=el('input');volumeControl.type='range';volumeControl.min='1';volumeControl.max='50';volumeControl.step='1';volumeControl.value=Math.round(prefs.volumeFraction*100);volumeControl.setAttribute('aria-label','거래량 영역 높이');volumeControl.dataset.volumeControl='';volumeControl.oninput=()=>{prefs.volumeFraction=+volumeControl.value/100;redraw();};const saveVolume=()=>{try{localStorage.setItem('chart-volume-fraction-v1',String(prefs.volumeFraction));}catch{}};volumeControl.onchange=()=>{saveVolume();options.onSettingsChange?.();};volumeLabel.append(volumeControl);(options.settingsHost||toggleControls).append(volumeLabel);
 const drawingHost=el('div',null,'guide-drawing-controls');controls.append(drawingHost);
 if(options.structure&&!options.display)toggleControls.append(structureControls(options.onSettingsChange||(()=>draw())));
 const saveRSI=()=>{try{localStorage.setItem('chart-rsi-fraction-v1',String(prefs.rsiFraction));}catch{}};
 if(options.display){
  const label=el('label','RSI 영역 '),slider=el('input');slider.type='range';slider.min=8;slider.max=35;slider.value=Math.round(prefs.rsiFraction*100);
  slider.setAttribute('aria-label','RSI 영역 높이');slider.onchange=()=>{prefs.rsiFraction=+slider.value/100;saveRSI();(options.onSettingsChange||draw)();};
  label.append(slider);(options.settingsHost||toggleControls).append(label);
 }
 let auction=options.auction?prepareAuction(data,options.auction.context):null;
 const content=el('div',null,'guide-content');section.append(content);
 const plotShell=()=>{const shell=el('div',null,'guide-plot-scroll');if(tabs)shell.append(tabs);if(options.sessionControls&&!options.compact)shell.append(options.sessionControls());return shell;};
 const viewKey=[data.market,data.symbol,guideFrame,options.scope||'single'].join(':'),stateKey=(options.range||prefs.count)+':'+(options.viewRevision||0);let view=viewStates.get(viewKey);
 if(!view||view.key!==stateKey){view={key:stateKey,count:0,follow:true,startAt:null,price:null};if(viewStates.size>30)viewStates.delete(viewStates.keys().next().value);viewStates.set(viewKey,view);}
 let drag=null,current=null,pointers=new Map(),wheelTimer,inspectTimer,updateStructure;
 if(options.structure)section.refreshStructure=metadata=>{
  options.structure.metadata=metadata;
  updateStructure?.();
 };
 const redraw=()=>{const focusPlot=document.activeElement?.tagName?.toLowerCase()==='svg',focusVolume=document.activeElement?.hasAttribute('data-volume-divider');draw();if(focusVolume)content.querySelector('[data-volume-divider]')?.focus({preventScroll:true});else if(focusPlot)content.querySelector('svg')?.focus({preventScroll:true});};
 section.fitPlotHeight=()=>{
  const plot=content.querySelector('.guide-plot-scroll>svg[role=img]');
  if(!plot)return;
  const height=Math.round(plot.getBoundingClientRect().height);
  if(height>=220&&height!==plot.viewBox.baseVal.height){options.height=height;redraw();}
 };
 const notifyWindow=()=>{if(current)options.onWindow?.(section.timeWindow());};
 if(options.compact){
  section.updateChart=(next,delta={})=>{if(next===data&&!Object.keys(delta).length)return;data=next;Object.assign(options,delta);auction=options.auction?prepareAuction(data,options.auction.context):null;draw();};
  section.timeWindow=()=>current?{...(view.timeRange||current.sessionWindow||timeframeWindow(current.rows,current.window)),follow:view.follow}:null;
  section.setTimeWindow=range=>{if(!range||!current)return;if(view.timeRange?.from===range.from&&view.timeRange?.to===range.to&&view.follow===range.follow)return;view.timeRange=range;view.follow=range.follow;draw();};
  section.detachTimeWindow=()=>{if(view.timeRange&&current){setWindow(current.rows,view,current.window.start,current.window.count);draw();}};
  section.navigate=name=>{if(!current)return;const {rows,window}=current,offset=Math.max(1,Math.round(window.count*.5));
   if(name==='back'||name==='forward')setWindow(rows,view,window.start+(name==='back'?-offset:offset),window.count);
   if(name==='zoom-in'||name==='zoom-out')zoomWindow(rows,view,name==='zoom-in'?.75:1.35);
   if(name==='latest'){delete view.timeRange;view.follow=true;}
   if(name==='auto-price')view.price=null;
   draw();if(name!=='auto-price')notifyWindow();
  };
 }
 section.ondblclick=e=>{if(!current)return;const r=content.querySelector('svg')?.getBoundingClientRect();if(r&&(e.clientX-r.left)/r.width*current.width>=current.width-82&&e.clientY>=r.top&&e.clientY<=r.bottom){view.price=null;redraw();}};
 const interactionDone=()=>{delete section.dataset.interacting;options.onInteractionEnd?.();};
 section.onpointermove=e=>{
  if(!pointers.has(e.pointerId)||!drag||!current)return;
  e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const {rows,width,rect,step}=drag;
  if(drag.kind==='inspect'){current.inspectAt?.(e);return;}
  if(drag.touchCandidate){
   if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8)return;
   clearTimeout(inspectTimer);drag.touchCandidate=false;
  }
  if(pointers.size===2&&drag.kind==='pinch'){const a=[...pointers.values()],dist=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y),count=drag.count*drag.distance/Math.max(10,dist);setWindow(rows,view,drag.start+drag.anchor*(drag.count-count),count);}
  else if(drag.kind==='volume'){prefs.volumeFraction=volumeFractionAt(drag.height,drag.separator+(e.clientY-drag.y)/rect.height*drag.height,drag.paneOptions);}
  else if(drag.kind==='rsi'){prefs.rsiFraction=Math.max(.08,Math.min(.35,drag.rsiFraction-(e.clientY-drag.y)/rect.height));saveRSI();}
  else if(drag.kind==='price')view.price=scalePrice(drag.price,Math.exp((e.clientY-drag.y)/rect.height*3));
  else if(drag.kind==='pan'){setWindow(rows,view,drag.start-(e.clientX-drag.x)/rect.width*width/step,drag.count);const dy=e.clientY-drag.y;if(Math.abs(dy)>3){const shift=dy/rect.height*drag.height/drag.priceHeight*(drag.price.max-drag.price.min);view.price={min:drag.price.min+shift,max:drag.price.max+shift};}}
  redraw();
  if(drag.kind==='pinch'||drag.kind==='pan')notifyWindow();
 };
 const endPointer=e=>{if(!pointers.has(e.pointerId))return;clearTimeout(inspectTimer);if(drag?.kind==='volume')saveVolume();pointers.delete(e.pointerId);try{section.releasePointerCapture(e.pointerId);}catch{}if(pointers.size){const [id,p]=[...pointers][0];drag={...current,kind:'pan',x:p.x,y:p.y,start:current.window.start,count:current.window.count};}else{drag=null;interactionDone();}};
 section.onpointerup=endPointer;section.onpointercancel=endPointer;section.onlostpointercapture=e=>{if(pointers.has(e.pointerId))endPointer(e);};

 function draw(){
  if(!options.compact)tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.guideFrame===guideFrame)));
  content.replaceChildren();
  updateStructure=null;
  const display=options.display?.flags(),enabled=display||prefs;
  const averages=GUIDE_LINES.filter(line=>display?display[line.key]:prefs.averages);
  const mobile=mobileControls.matches&&!document.body.classList.contains('chart-embedded');
  const paneOptions={compact:options.compact,volume:display?.volume!==false,rsi:display?.rsi?prefs.rsiFraction:0,mobileReadout:mobile};
  const frame=data.frameInfo||data.reversals?.[guideFrame],guide=data.guide||frame?.guide;
  if(!guide?.frames?.length){
   current=null;section.setCursor=()=>{};
   options.onHeader?.({alignment:trendLabel.insufficient,structure:'판단 보류'});
   if(tabs)content.append(plotShell());
   content.append(el('p',frame?.reason||'이 주기의 보조지표 자료가 없습니다. 분석 다시 불러오기로 확인해 주세요.','guide-notice'));return;
  }
  const eventRows=new Map(),indices=new Map();
  guide.events.forEach(e=>{if(!eventRows.has(e.asOf))eventRows.set(e.asOf,[]);eventRows.get(e.asOf).push(e);});
  guide.frames.forEach((p,i)=>indices.set(p.asOf,i));
  const eventLabel=(key,at)=>key==='pyramid'?'피라미딩 '+(eventRows.get(at)?.find(e=>e.key===key)?.count||1)+'차':ENTRY_KEYS.includes(key)?entryTrigger(guide.frames,indices.get(at),key).label:GUIDE_RULES.find(r=>r.key===key)?.label;
  const weekly=frame.timeframe==='1w',intraday=!weekly&&frame.timeframe!=='1d';
  const frameLabel=SHORT_FRAMES[guideFrame]?.label||(weekly?'주봉':intraday?'4시간봉':'일봉');
  let frames=guide.frames.slice(-Math.min(prefs.count,500));
  if(options.range==='5d'){
   const format=new Intl.DateTimeFormat('sv-SE',{timeZone:frame.timezone||'UTC'});
   const dates=new Set();
   let first=guide.frames.length-1;
   for(;first>=0;first--){
    const row=guide.frames[first],date=row.sessionDate||format.format(new Date(row.start||row.asOf));
    dates.add(date);
    if(dates.size>5)break;
   }
   frames=guide.frames.slice(first+1);
  }else if(options.range){const end=new Date(guide.frames.at(-1).asOf),months=({'1mo':1,'3mo':3,'6mo':6,'1y':12,'2y':24})[options.range];end.setUTCMonth(end.getUTCMonth()-months);frames=guide.frames.filter(p=>Date.parse(p.asOf)>=end.getTime()).slice(options.session?-2600:intraday?-1200:-500);}
  if(options.compact)frames=frames.slice(-88);
  if(!view.count)view.count=frames.length;
  const window=viewWindow(guide.frames,view);frames=guide.frames.slice(window.start,window.end);
  if(options.compact&&window.outside){
   current={rows:guide.frames,window};section.setCursor=()=>{};
   options.onHeader?.({outside:true});
   content.append(el('p','선택한 시간 범위에 수신된 봉이 없습니다.','guide-notice'));
   return;
  }
  const latestView=view.follow&&window.end===guide.frames.length,visible=frames.at(-1);
  const marketStructure=options.display?structureStatus(chartStructureReadout(data,visible.asOf,latestView)):null;
  const structureText=marketStructure?' · 구조: '+marketStructure.structure+
    (marketStructure.event?' · '+marketStructure.event.brief:''):'';
  const last=guide.frames.at(-1),title=el('div',null,'guide-latest');
  title.append(el('strong','이평: '+trendLabel[visible.trend],'guide-trend guide-'+visible.trend));
  if(marketStructure)title.append(el('span','가격 구조: '+marketStructure.structure),
   el('span',marketStructure.event?'최신 이벤트: '+marketStructure.event.brief:'최신 이벤트: 없음'));
  title.append(el('span',(last.provisional?'진행 봉 · 잠정 ':'최근 마감봉 ')+price(last.close)+' '+unit+(last.closingAuction?' · 종가 동시호가 포함':'')),
   el('span',(last.start?when(last.start,frame)+' → ':'')+when(last.asOf,frame)+(intraday?' (현지)':'')));content.append(title);
  const active=last.active.map(k=>GUIDE_RULES.find(r=>r.key===k).label);content.append(el('p','현재 충족 조건: '+(active.join(' · ')||'없음')+' · RSI '+num(last.rsi,1)+' · ATR '+num(last.atr,data.currency==='KRW'?0:2)+' · 거래량 '+(last.volumeRatio==null?'비교 자료 부족':num(last.volumeRatio)+'배'),'guide-note'));
  if(frame.status==='stale'||data.status==='stale')content.append(el('p','새 자료 연결 지연 · 이전 분석과 원래 기준 시각을 유지합니다.','guide-notice'));
  content.append(el('p',frame.sessionNote||'진행 봉 포함 · 30초마다 조회','guide-note'));
  if(frame.sourceThrough)content.append(el('p',(intraday?'분봉 기준 ':'가격·일봉 조회 기준 ')+new Date(frame.sourceThrough).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST · 제공처 지연 가능','guide-note'));
  const candidate=options.compact?null:reboundCandidate(guide.frames.slice(0,window.end)),support=frames.at(-1).supportBounce;
  if(candidate){const note=el('div',null,'guide-bounce guide-notice');note.dataset.reboundCandidate='true';note.append(el('strong','지지 반등 후보 · '+candidate.pattern),el('p','지지 관찰 '+price(candidate.lower)+' ~ '+price(candidate.upper)+' '+unit+' · 무효 기준 '+price(support.floor)),el('p',candidate.checks.filter(c=>c.met).map(c=>c.label).join(' · ')),el('p',candidate.blocked.join(' · ')),el('p','가격이 싸다는 이유로 매수하지 않습니다. 회복 조건 확인 전이며 승률 검증 중입니다.'));content.append(note);}
  else if(support?.state==='invalidated')content.append(el('p','지지 하단 종가 이탈로 반등 후보가 무효화됐습니다.','guide-notice'));
  if(intraday&&guide.indicatorBasis==='observed-bars')content.append(el('p','중간 누락이 있어 이평선은 수신한 유효봉으로 계산합니다. 누락 구간의 거래 추적은 초기화하며 이후 20봉은 신규 진입을 보류합니다.'+(guide.gapGuardRemaining?' 현재 '+guide.gapGuardRemaining+'봉 더 확인 대기.':''),'guide-note'));
  const plan=options.compact?null:buildTradePlan(guide.frames.slice(0,window.end),{maxRiskPct:prefs.maxRiskPct});
  if(options.dashboardHost)content.append(entryReviewCard(guide.frames.slice(0,window.end),{currency:data.currency,unit,timeframe:frame.timeframe,stale:frame.status==='stale'||data.status==='stale'||data.quote?.status==='stale',historical:!view.follow,maxRiskPct:prefs.maxRiskPct,quotePrice:data.quote?.price,schedule:options.schedule}));
  const records=options.compact?[]:entryRecords(guide,frames.at(-1).asOf);
  const signal=options.compact?entrySnapshot(guide,frames.at(-1).asOf):
   records.find(s=>s.status==='active')||records[0];
  const signalCard=el('div',null,'guide-entry');
  signalCard.dataset.entryStatus=signal?.status||'none';signalCard.dataset.entryType=signal?.entryType||'none';
  if(!options.compact){
  function closedDetails(s){
   const host=el('div',null,'guide-ended-detail'),pct=n=>n==null?'미확인':(n>0?'+':'')+num(n)+'%';
   const result=el('div',null,'guide-ended-result'),prices=el('dl',null,'guide-ended-prices');
   result.append(el('span','종료 수익률 · 봉 가격 기준'),
    el('strong',pct(s.exitReturn),s.exitReturn>0?'guide-up':s.exitReturn<0?'guide-down':''));
   for(const [label,value,at] of [['진입가',s.entry,s.asOf],[s.exitProvisional?'종료가 · 잠정':'종료가',s.exitPrice,s.exitAt]]){
    const cell=el('div'),valueRow=el('dd');
    valueRow.append(el('strong',price(value)+' '+unit),el('time',when(at,frame)));
    cell.append(el('dt',label),valueRow);prices.append(cell);
   }
   const why=el('p',null,'guide-ended-reason'),follow=el('p',null,'guide-ended-follow');
   why.append(el('strong','종료 사유'),document.createTextNode(reason(s.exitReason)||'미제공'));
   follow.append(document.createTextNode('종료 후 가격 변화'),el('strong',pct(s.postExitChange)),
    el('time','종료가 대비 · '+when(s.referenceAt,frame)+' 기준'));
   host.append(result,prices,why,follow,el('small','분할 청산·비용·실제 체결 제외','guide-note'));
   return host;
  }
  signalCard.append(el('h3',signal?.status==='active'?'유효한 진입 신호':signal?.status==='closed'?'최근 종료된 신호':'최근 진입 신호'));
  if(signal){
   if(signal.status==='closed')signalCard.append(el('p',signal.entryLabel+(signal.exitProvisional?' · 잠정 종료':''),'guide-ended-name'),closedDetails(signal));
   else{
   const state=signal.status==='closed'?(signal.exitProvisional?'종료 신호 잠정':'종료된 신호'):signal.status==='active'?(signal.provisional?'잠정 진입 · 진행 봉':'진입 후 추적 중'):'추적 상태 미확인';
   if(signal.entryType==='oversoldBounce')signalCard.append(el('p','단기 역추세 실험 신호 · 하락 추세가 이어질 수 있습니다. 저점 기준 손절과 8봉 추적 기한을 함께 확인하세요.','guide-notice'));
   signalCard.append(el('span',state,'guide-entry-state'));const cells=el('div',null,'guide-entry-grid');
   const quote=chartPriceSummary(data),useQuote=view.follow&&quote?.source==='quote'&&Number.isFinite(Date.parse(quote.priceDate))&&Date.parse(quote.priceDate)>=Date.parse(signal.referenceAt),referencePrice=useQuote?quote.price:signal.referencePrice,referenceAt=useQuote?quote.priceDate:signal.referenceAt;
   for(const[key,label,value,note]of[
    ['date',signal.entryLabel+' 신호',when(signal.asOf,frame),frameLabel+(intraday?' · 현지 시간':'')],
    ['price','신호 기준 진입가',signal.entry,signal.provisional?'진행 봉 가격 · 마감 전 변경 가능':'신호 발생 봉의 종가'],
    ['tp1','TP1',signal.tp1,signal.tp1Hit?'신호 이후 고가 도달 확인':'신호 당시 고정 · 1.5R'],
    ['tp2','TP2',signal.tp2,signal.tp2Hit?'신호 이후 고가 도달 확인':'신호 당시 고정 · 2.5R'],
    ['stop','손절가',signal.initialStop,signal.entryType==='supportBounce'?'신호 초기 손절 · 재시험 지지 저점−0.2ATR':signal.entryType==='oversoldBounce'?'신호 초기 손절 · 과매도 구간 저점−0.2ATR':'신호 초기 손절 · 변동성 위험 예산'],
    ['reference',view.follow?'현재가':'표시 마지막 봉 가격',referencePrice,(useQuote?new Date(referenceAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' KST'+(quote.stale?' · 이전 조회 자료':''):when(referenceAt,frame))]
   ]){const cell=el('div');cell.dataset.entryValue=key;const line=el('div',null,'guide-entry-value'),valueNode=el('strong',key==='date'?value:price(value));if(key!=='date'){valueNode.append(document.createTextNode(' '),el('span',unit,'guide-entry-currency'));if(price(value).length>8)line.dataset.compact='true';}line.append(valueNode);
    if(key!=='date'){const pct=priceDistancePct(value,signal.entry,data.currency);if(pct!=null){const label=key==='reference'?'진입가 대비 등락률':key==='stop'&&pct<0?'진입가 대비 예상 손실률':['tp1','tp2'].includes(key)&&pct>=0?'진입가 대비 예상 수익률':'진입가 대비 이격률',text=(pct>0?'+':'')+num(pct,2)+'%',change=el('span','('+text+')','guide-entry-percent '+(pct>0?'guide-up':pct<0?'guide-down':''));change.dataset.entryPercent=key;change.title=label+' '+text;change.setAttribute('aria-label',label+' '+text);line.append(change);}}
    cell.append(el('small',label),line,el('small',note));cells.append(cell);}signalCard.append(cells);
   signalCard.append(el('p','괄호는 신호 진입가 기준 가격 차이입니다.','guide-note'));
   }
  }else signalCard.append(el('p','이 시점까지 수신된 이력에는 진입 신호가 없습니다.','guide-note'));content.append(signalCard);
  const closed=records.filter(s=>s.status==='closed'&&s!==signal);
  if(closed.length){
   const history=el('details',null,'guide-entry-history');
   history.append(el('summary','종료 이력 '+closed.length+'건'));
   for(const s of closed){
    const row=el('details');row.append(el('summary',when(s.exitAt,frame)+' · '+s.entryLabel),closedDetails(s));history.append(row);
   }
   content.append(history);
  }
  if(signal?.status==='active'){
   const add=guide.events.filter(e=>e.key==='pyramid'&&e.entryAt===signal.asOf&&(e.patternType||null)===signal.patternType&&e.asOf<=signal.referenceAt).at(-1),age=add?window.end-1-guide.frames.findIndex(f=>f.asOf===add.asOf):Infinity;
   if(add?.add&&age<=3){const a=add.add,card=el('div',null,'guide-pyramid guide-notice'),ended=signal.referencePrice<=a.stop||signal.referencePrice>a.price+frames.at(-1).atr;card.dataset.pyramidReview=ended?'expired':'candidate';card.append(el('strong','피라미딩 '+a.count+'차 후보 · 검증 중'+(age?' · '+age+'봉 전':'')),el('p','추가 후보 '+price(a.price)+' '+unit+' · 관리 손절 '+price(a.stop)),el('p',a.type+' · 신호 진입 대비 '+num(a.gainR,2)+'R · 거래량 '+num(a.volumeRatio,2)+'배'),el('p',ended?'가격 이격 또는 관리선 이탈로 추가 조건을 다시 확인해야 합니다.':'수익 중인 신호의 추가 진입 후보입니다. 최초 수량 1 대비 '+a.units+' 가정의 총 계획손실 '+num(a.plannedRiskR,2)+'R.'),el('small','실제 보유·평단·체결을 확인하지 않습니다. 물린 포지션의 추가 매수 근거로 사용하지 않습니다.'));content.append(card);}
  }

  const explanation=el('div',null,'guide-explanation'),recent=signal?guide.events.find(e=>signal.status==='closed'?e.asOf===signal.exitAt&&['exit','patternExit'].includes(e.key)&&(signal.patternType?e.patternType===signal.patternType:!e.patternType):e.asOf===signal.asOf&&e.key===signal.kind):null;
  explanation.append(el('h3',['exit','patternExit'].includes(recent?.key)?'이탈 이유':signal?.status==='active'?'진입 신호 이유':'진입 대기 이유'));
  explanation.append(el('p',recent&&(['exit','patternExit'].includes(recent.key)||signal?.status==='active')?reason((['exit','patternExit'].includes(recent.key)?'':signal?.entryReason||'')+' '+recent.reason):reason(plan.reasons.join(' ')),'guide-note'));content.append(explanation);
  const validation=el('details',null,'guide-method-validation'),validationSummary=el('summary','이 종목·주기의 신호 검증');validation.append(validationSummary);let validationBuilt=false;
  validation.ontoggle=()=>{if(!validation.open||validationBuilt)return;validationBuilt=true;const result=validateEntryMethods(guide.frames.slice(0,window.end),guide),select=el('select');select.setAttribute('aria-label','검증 기간');for(const[value,label]of[['history','과거 구간'],['forward','2026-11-26 이후 추적']]){const option=el('option',label);option.value=value;select.append(option);}const table=el('table'),body=el('tbody');const head=el('tr');for(const label of ['유형','표본','TP1 선행','TP2 선행','TP1 전 손절'])head.append(el('th',label));table.append(head,body);const drawValidation=()=>{body.replaceChildren();for(const g of result.groups.filter(g=>g.phase===select.value)){const tr=el('tr');for(const value of [g.label,g.count+(g.count<30?' · 부족':''),g.count?num(g.tp1Rate,1)+'%':'—',g.count?num(g.tp2Rate,1)+'%':'—',g.count?num(g.stopRate,1)+'%':'—'])tr.append(el('td',value));body.append(tr);}if(!body.children.length){const tr=el('tr'),td=el('td','이 구간에 완료된 표본이 없습니다.');td.colSpan=5;tr.append(td);body.append(tr);}};select.onchange=drawValidation;drawValidation();validation.append(select,table,el('p','선택한 종목·주기만의 과거 자료입니다. 다음 봉 시가부터 20봉을 관찰하며, 지지 반등은 12봉·과매도 반등은 8봉까지만 추적합니다. 누락 구간·진입 갭은 제외하고 TP1 선행이 불명확한 같은 봉 목표·손절 접촉은 손절 우선으로 집계합니다. TP1을 먼저 달성한 뒤 손절선에 닿은 신호는 손절 건수에서 제외하며 전체 완료 표본은 분모에 유지합니다. 비용과 실제 체결 차이는 별도이며 전체 시장의 승률이 아닙니다.','guide-note'));};content.append(validation);
  if(data.reversal?.label)content.append(el('p',data.reversal.label+' · 20·60봉선 기준'+(last.provisional?' · 진행 봉 포함 잠정 판정':''),'guide-note'));
  if(data.metrics)content.append(el('p','추세 강도 ADX(14) '+num(data.metrics.adx,1)+' · +DI '+num(data.metrics.plusDI,1)+' / −DI '+num(data.metrics.minusDI,1)+' · ADX 25 이상은 강한 추세, 방향은 위 추세 판정과 별도로 확인하세요.','guide-note'));
  if(guide.missingLines.length)content.append(el('p',guide.missingLines.join(' · ')+' 자료 부족 — '+guide.observations+'개 봉만 수신했습니다.','guide-notice'));
  }
  const navigation=el('div',null,'guide-navigation');
  const action=(key,text,run)=>{const b=el('button',text);b.type='button';b.dataset.guideAction=key;b.onclick=()=>{run();redraw();};navigation.append(b);return b;};
  action('back','← 과거',()=>setWindow(guide.frames,view,window.start-Math.max(1,Math.round(window.count*.5)),window.count)).disabled=window.start===0;
  action('forward','최근 →',()=>setWindow(guide.frames,view,window.start+Math.max(1,Math.round(window.count*.5)),window.count)).disabled=window.end===guide.frames.length;
  action('zoom-in','시간 확대 +',()=>zoomWindow(guide.frames,view,.75));action('zoom-out','시간 축소 −',()=>zoomWindow(guide.frames,view,1.35));
  action('latest','최신으로',()=>{delete view.timeRange;view.follow=true;});action('auto-price','가격 자동',()=>{view.price=null;});
  const viewLabel=el('span',when(frames[0].asOf,frame)+' ~ '+when(frames.at(-1).asOf,frame)+' · '+frames.length+'봉'+(view.follow?' · 최신 추적':' · 과거 조회'),'guide-window-label');navigation.append(viewLabel);content.append(navigation);
  const model=options.structure?chartStructureAt(guide.frames,window.end-1,options.structure.metadata,display):null;
  const width=Math.max(320,Math.round(options.width||1000)),height=Math.max(options.compact?126:220,options.height||420),pane=chartPaneLayout(height,prefs.volumeFraction,paneOptions),volBottom=pane.volumeBottom,volHeight=pane.volumeHeight,scroll=plotShell(),plot=svg('svg',{viewBox:'0 0 '+width+' '+height,role:'img',tabindex:0,'aria-label':frameLabel+' 가격과 이동평균·거래량·보조 신호. 좌우 방향키로 봉 조회.'});plot.style.height=height+'px';scroll.append(plot);content.append(scroll);volumeControl.value=Math.round(pane.volumeFraction*100);
  const detail=chartDetail(scroll,plot);
  const currentTriangle=frames.at(-1).pattern?.triangle,triangle=(currentTriangle?.state!=='failed'?currentTriangle:null)||frames.findLast(f=>f.pattern?.triangleSignal)?.pattern.triangle,projected=enabled.patterns&&view.follow&&triangle&&triangle.state!=='failed'?Math.min(30,Math.max(0,Math.ceil(triangle.apex-(window.end-1)))):0;
  const crossingRoom=showStructureCrossings(display)?Math.max(0,...(model?.crossings||[]).map(h=>h.index-window.end+2)):0;
  const session=options.session;
  const crop={before:guide.frames[window.start-1],after:guide.frames[window.end],latest:latestView};
  const sessionView=session?sessionTimeline(frames,data,frame.timeframe,{...crop,mode:session.mode,
    allRows:guide.frames,timeRange:view.timeRange}):null;
  section.latestSessionTime=()=>session?sessionTimeline(guide.frames.slice(-2),data,frame.timeframe,
   {mode:session.mode,allRows:guide.frames,latest:true})?.to:undefined;
  const timeline=sessionView||(!session&&options.display&&options.mode!=='line'?extendedTimeline(frames,data,frame.timeframe,crop):null);
  const fullBasis=session?.basis==='all',full=fullBasis?fullSessionIndicators(guide.frames,data,frame.timeframe):null;
  const extLevels=sessionView&&session.showLevels?sessionPriceLevels(data,guide.frames,
   latestView?sessionSnapshotAt(data):Math.min(sessionSnapshotAt(data),sessionView.to)).filter(l=>session.levels[l.key]):[];
  const studyAt=(row,bar)=>fullBasis?full?.get(bar?.from??Date.parse(row?.start||row?.asOf)):row;
  const studies=sessionView?[...sessionView.atSlot.entries()].map(([slot,item])=>({slot,study:studyAt(frames[item.index],item.bar)})):
    frames.map((row,slot)=>({slot,study:row}));
  const count=timeline?.count??frames.length;
  const horizontal=chartHorizontalLayout(width,count,Math.max(projected,crossingRoom));
  const {left,right,step}=horizontal,top=pane.top,bottom=pane.priceBottom,slotX=slot=>left+(slot+.5)*step;
  const slotFor=i=>timeline?.regularSlots[i]??(timeline?(i<0?timeline.regularSlots[0]+i:count+i-frames.length):i);
  const x=i=>{const floor=Math.floor(i),slot=slotFor(floor);return slotX(slot+(i-floor)*(slotFor(floor+1)-slot));};
  const slotAt=xx=>Math.floor((xx-left)/step);
  const indexAt=xx=>timeline?timeline.atSlot.get(slotAt(xx))?.index??-1:slotAt(xx);
  const values=[...frames.flatMap(p=>[p.high,p.low,p.close]),...studies.flatMap(({study})=>averages.map(l=>study?.[l.key])),
   ...(enabled.levels&&signal?.status==='active'?[signal.entry,signal.initialStop,signal.tp1,signal.tp2]:[])].filter(v=>Number.isFinite(v)&&v>0);
  const quotes=options.display?.currentPrice()?chartAxisPrices(data).filter(quote=>latestView||!['premarket','afterhours'].includes(quote.source)):[];
  if(latestView&&!view.price)values.push(...quotes.map(quote=>quote.price));
  if(timeline&&!view.price)values.push(...timeline.candles.flatMap(bar=>[bar.low,bar.high]));
  if(latestView&&!view.price)values.push(...extLevels.map(l=>l.price));
  const visibleLow=Math.min(...values),visibleHigh=Math.max(...values),pad=(visibleHigh-visibleLow||visibleHigh*.01)*.09;
  const nearZones=showStructureZones(display)?(model?.zones||[]).filter(zone=>zone.lower>=visibleLow-pad&&zone.upper<=visibleHigh+pad):[];
  const lo=Math.min(visibleLow,...nearZones.map(zone=>zone.lower)),hi=Math.max(visibleHigh,...nearZones.map(zone=>zone.upper));
  const min=view.price?.min??lo-pad,max=view.price?.max??hi+pad,y=v=>bottom-(v-min)/(max-min)*(bottom-top);
  plot.dataset.lastBarX=String(x(frames.length-1));plot.dataset.plotRight=String(right);plot.dataset.rightPadding=String(horizontal.padding);plot.dataset.volumeHeight=String(volHeight);plot.dataset.volumeSeparator=String(pane.separator);plot.dataset.viewStart=frames[0].asOf;plot.dataset.viewEnd=frames.at(-1).asOf;plot.dataset.viewCount=String(frames.length);plot.dataset.priceMin=String(min);plot.dataset.priceMax=String(max);plot.dataset.follow=String(view.follow);
  const axisStep=data.currency==='KRW'?Math.max(1,10**Math.max(0,Math.floor(Math.log10((max-min)/4))-1)):null;
  const priceTicks=[];
  for(let i=0;i<5;i++){const value=max-(max-min)*i/4,tick=axisStep?Math.round(value/axisStep)*axisStep:value,yy=y(tick);
   plot.append(svg('line',{x1:left,x2:right,y1:yy,y2:yy,stroke:'#293b47'}));priceTicks.push({tick,yy});
  }
  const volumes=[...frames,...(sessionView?.candles||[])].map(p=>p.volume).filter(Number.isFinite);
  const volMax=Math.max(1,...volumes),hasVolume=volumes.length>0;
  if(paneOptions.volume&&!options.compact)plot.append(svg('text',{x:left,y:pane.separator+17,fill:'#b2c4cf','font-size':11},hasVolume?'거래량 · 경계선 ↕ 크기 조절':'거래량 미제공'));
  if(hasVolume&&paneOptions.volume&&!options.compact)plot.append(svg('text',{x:right+9,y:pane.separator+17,fill:'#b2c4cf','font-size':10},num(volMax,0)));
  const defs=svg('defs'),clip=svg('clipPath',{id:'price-clip-'+viewKey.replace(/[^a-z0-9]/gi,'')});clip.append(svg('rect',{x:left,y:top,width:right-left,height:bottom-top}));defs.append(clip);plot.append(defs);const pricePane=svg('g',{'clip-path':'url(#'+clip.id+')','data-price-pane':''});plot.append(pricePane);
  if(sessionView)drawSessionBackground(pricePane,plot,sessionView,{svg,x:slotX,step,top,bottom,height,left,right});
  if(options.structure){
   let summary;
   updateStructure=()=>{
    const metadata=options.structure.metadata,structure=chartStructureAt(guide.frames,window.end-1,metadata,display);
    const livePrice=view.follow?chartPriceSummary(data)?.price:null;
    const reference=livePrice>0?livePrice:structure?.last?.close;
    plot.querySelector('[data-chart-structure-layer]')?.remove();
    plot.querySelector('[data-structure-zone-buttons]')?.remove();
    plot.querySelector('[data-structure-labels]')?.remove();
    const next=renderChartStructure(structure,{x,y,plot,pricePane,window,left,right,top,bottom,format:price,
     when:at=>when(at,frame),currency:data.currency,unit:data.unit,metadata,reference,layers:display,compact:options.compact,detail,
     referenceLabel:livePrice>0?'최신 표시 가격':'마감 가격',historical:!view.follow});
    if(summary?.isConnected)summary.replaceWith(next);else if(!options.compact)content.append(next);
    summary=next;
   };
   updateStructure();
  }
  if(enabled.patterns||enabled.signals){
   const shapes=new Map(),add=(type,p)=>{if(p&&p.state!=='failed')shapes.set(type+':'+p.id,{type,p});};
   if(enabled.patterns){
    add('triangle',frames.at(-1).pattern?.triangle);add('boxRetest',frames.at(-1).pattern?.box);
   }
   for(const f of frames){
    if(f.signals.includes('triangleEntry')||enabled.patterns&&f.pattern?.triangleSignal)add('triangle',f.pattern?.triangle);
    if(enabled.patterns&&f.pattern?.boxSignal)add('boxRetest',f.pattern.box);
   }
   const gx=i=>x(i-window.start),at=(l,i)=>l.m*i+l.b;
   for(const {type,p}of [...shapes.values()].slice(-3)){
    const color=type==='triangle'?'#cda5ff':'#76c4ff',group=svg('g',{'data-pattern-shape':type,'data-pattern-state':p.state});
    if(type==='triangle'){
     const tip=(at(p.upper,p.apex)+at(p.lower,p.apex))/2,end=Math.min(p.end,p.apex);
     group.append(svg('polygon',{points:[[gx(p.start),y(at(p.upper,p.start))],[gx(p.start),y(at(p.lower,p.start))],[gx(p.apex),y(tip)]].map(a=>a.join(',')).join(' '),fill:color,'fill-opacity':.065}),svg('line',{x1:gx(p.start),x2:gx(p.start),y1:y(at(p.upper,p.start)),y2:y(at(p.lower,p.start)),stroke:color,opacity:.35}));
     for(const l of [p.upper,p.lower])group.append(svg('line',{x1:gx(p.start),x2:gx(end),y1:y(at(l,p.start)),y2:y(at(l,end)),stroke:color,'stroke-width':1.5}),svg('line',{'data-pattern-projection':'',x1:gx(end),x2:gx(p.apex),y1:y(at(l,end)),y2:y(tip),stroke:color,'stroke-dasharray':'4 4',opacity:.6}));
     for(const pivot of p.pivots)group.append(svg('circle',{cx:gx(pivot.index),cy:y(pivot.price),r:2.5,fill:color}));
     group.append(svg('title',{},'삼각수렴 '+(p.state==='breakout'?'돌파':'형성 중')+' · 좌우 2봉으로 확인된 고점·저점 연결. 점선은 현재 경계선의 연장 교점이며 미래 가격 예측이 아닙니다.'));
    }else{
     const end=p.retest??Math.min(window.end-1,p.expires),xx=gx(p.start),ww=Math.max(step,gx(end)-xx);
     group.append(svg('rect',{x:xx,y:y(p.top),width:ww,height:y(p.bottom)-y(p.top),fill:color,'fill-opacity':.055,stroke:color,'stroke-width':1.3,'stroke-dasharray':p.state==='armed'?'5 3':'none'}),svg('line',{x1:gx(p.breakout),x2:gx(p.breakout),y1:y(p.top),y2:y(p.bottom),stroke:color,'stroke-dasharray':'2 4',opacity:.6}),svg('title',{},'박스권 '+(p.state==='confirmed'?'재확인':'돌파 · 재확인 대기')+' · 돌파 전 20봉 상단 '+price(p.top)+' / 하단 '+price(p.bottom)+' · 돌파 이후 봉에서 지지 확인.'));
     if(ww>=50)for(const [label,level] of [['박스 상단',p.top],['박스 하단',p.bottom]])
      group.append(svg('text',{x:Math.max(left+3,xx+3),y:y(level)-4,fill:color,'font-size':10,
       'paint-order':'stroke',stroke:'#101a22','stroke-width':3},label));
    }
    pricePane.append(group);
   }
  }
  if(candidate&&enabled.levels){const start=Math.max(0,frames.findIndex(p=>p.asOf>=candidate.asOf)),xx=x(start),zone=svg('g',{'data-support-zone':'true'});zone.append(svg('rect',{x:xx,y:y(candidate.upper),width:Math.max(1,right-xx),height:Math.max(1,y(candidate.lower)-y(candidate.upper)),fill:'#7ed0c5','fill-opacity':.08,stroke:'#7ed0c5','stroke-dasharray':'4 4'}),svg('text',{x:right-5,y:y(candidate.lower)-5,fill:'#7ed0c5','font-size':10,'text-anchor':'end'},'지지 관찰 '+price(candidate.lower)),svg('title',{},'지지 재시험·거래량 감소로 관찰하는 구간. 회복 조건 확인 전이며 매수 확정선이 아닙니다.'));pricePane.append(zone);}
  for(const[p,i]of frames.map((p,i)=>[p,i])){const xx=x(i),color=p.close>=(p.open??p.close)?'#ee6972':'#659cf0';if(options.mode!=='line'&&[p.open,p.high,p.low].every(Number.isFinite)){pricePane.append(svg('line',{x1:xx,x2:xx,y1:y(p.high),y2:y(p.low),stroke:color}),svg('rect',{x:xx-Math.max(1,step*.65)/2,y:Math.min(y(p.open),y(p.close)),width:Math.max(1,step*.65),height:Math.max(1,Math.abs(y(p.open)-y(p.close))),fill:color}));}else pricePane.append(svg('circle',{cx:xx,cy:y(p.close),r:1.5,fill:'#d5e2e5'}));if(paneOptions.volume&&p.volume!=null)plot.append(svg('rect',{'data-guide-volume':'',x:xx-step*.32,y:volBottom-p.volume/volMax*volHeight,width:Math.max(1,step*.64),height:p.volume/volMax*volHeight,fill:p.volumeRatio>=1.5?'#e4ba63':color,opacity:p.volumeRatio>=1.5?1:.5}));}
  if(sessionView)drawSessionBars(pricePane,plot,sessionView,{svg,x:slotX,step,y,volMax,volHeight,volBottom,volume:paneOptions.volume,format:price,unit,lineMode:options.mode==='line'});
  function line(key,color,dash){
   const points=key==='close'&&sessionView?[...sessionView.atSlot].map(([slot,item])=>({slot,study:item.bar||frames[item.index]})):
    sessionView?studies:frames.map((study,i)=>({slot:slotFor(i),study}));
   let path='',previous=-2;
   for(const {slot,study} of points){
    if(!Number.isFinite(study?.[key]))continue;
    path+=(slot===previous+1?'L':'M')+slotX(slot).toFixed(2)+','+y(study[key]).toFixed(2)+' ';previous=slot;
   }
   if(path)pricePane.append(svg('path',{'data-guide-line':key,...(session?{'data-indicator-basis':session.basis}:{}),
    d:path,fill:'none',stroke:color,'stroke-width':key==='sma200'?2.5:1.5,...(dash?{'stroke-dasharray':dash}:{})}));
  }
  if(options.mode==='line')line('close','#70d7bd');
  for(const l of averages)line(l.key,l.color);
  const labelAreas=[];
  function reserveLabel(xx,yy,w,anchor='middle'){
   const start=anchor==='end'?xx-w:anchor==='start'?xx:xx-w/2;
   const area={left:start,right:start+w,top:yy-11,bottom:yy+3};
   if(area.top<top||area.bottom>bottom||area.left<left||area.right>right||
    labelAreas.some(a=>area.left<a.right+4&&area.right>a.left-4&&area.top<a.bottom+2&&area.bottom>a.top-2))return false;
   labelAreas.push(area);return true;
  }
  if(enabled.levels&&signal?.status==='active'){
   const start=Math.max(0,frames.findIndex(p=>p.asOf>=signal.asOf));
   const labels=[
    ['entry','진입가',signal.entry,start,'#70d7bd'],
    ['initialStop','손절가',signal.initialStop,Math.max(0,frames.length-20),'#e6a5b7'],
    ['tp1','TP1',signal.tp1,Math.max(0,frames.length-20),'#c6a2ff'],
    ['tp2','TP2',signal.tp2,Math.max(0,frames.length-20),'#c6a2ff']
   ];
   for(const [key,label,value,from,color] of labels){
    if(!Number.isFinite(value))continue;
    const yy=y(displayPrice(value,data.currency)),xx=right-5;
    pricePane.append(svg('line',{[key==='entry'?'data-guide-entry-line':'data-signal-target']:key,
     x1:x(from),x2:right,y1:yy,y2:yy,stroke:color,'stroke-dasharray':'3 5'}));
    const text=label+' '+target(value),w=text.length*5.4+8;
    if(yy<top||yy>bottom)continue;
    const baseline=[-4,13,-21,30,-38,47].map(delta=>yy+delta).find(at=>reserveLabel(xx,at,w,'end'));
    if(baseline==null)continue;
    if(Math.abs(baseline-yy)>7)pricePane.append(svg('line',{x1:right-3,x2:right-3,y1:yy,y2:baseline-3,stroke:color,opacity:.6}));
    pricePane.append(svg('text',{x:xx,y:baseline,fill:color,'font-size':10,'text-anchor':'end',
     'paint-order':'stroke',stroke:'#101a22','stroke-width':3},text));
   }
  }
  if(auction){
   const auctionBands=svg('g',{'data-auction-bands':''});
   pricePane.prepend(auctionBands);
   content.append(renderAuction(auction,{frames,atLatest:view.follow&&window.end===guide.frames.length,format:price,when:at=>when(at,frame),currency:data.unit||data.currency,compact:options.compact,detail,
    plot,layer:auctionBands,x,y,left,right,top,bottom,reserveLabel}));
  }
  const ticks=width<600?2:4;for(let i=0;i<=ticks;i++){
   const target=Math.round((count-1)*i/ticks);
   let k=target;while(timeline&&!timeline.atSlot.has(k)&&k>0)k--;
   const item=timeline?.atSlot.get(k),bar=item?.bar;
   const at=bar?new Date(bar.from).toISOString():frames[item?.index??k].asOf;
   plot.append(svg('text',{x:slotX(k),y:height-(sessionView?14:12),fill:'#b2c4cf','font-size':10,'text-anchor':i===0?'start':i===ticks?'end':'middle'},sessionView?sessionTime(Date.parse(at)):when(at,frame)));
  }
  if(enabled.signals){const candidates=frames.map((p,i)=>({p,i})).filter(v=>v.p.signals.length),isEntry=p=>{const key=ENTRY_KEYS.find(k=>p.signals.includes(k));return key&&['breakout','pullback','triangle','boxRetest','supportBounce','oversoldBounce'].includes(entryTrigger(guide.frames,indices.get(p.asOf),key).type);},marked=[...candidates.filter(v=>isEntry(v.p)).slice(-(step>8?18:step>4?10:5)).reverse(),...candidates.filter(v=>!isEntry(v.p)&&v.p.signals.includes('pyramid')).slice(-4).reverse(),...candidates.filter(v=>!isEntry(v.p)&&!v.p.signals.includes('pyramid')).slice(-4).reverse()];
   const heatLabels=[];
   for(const {p,i} of marked){const rules=p.signals.map(k=>GUIDE_RULES.find(r=>r.key===k)),r=ENTRY_KEYS.map(k=>rules.find(r=>r.key===k)).find(Boolean)||rules.find(r=>r.key==='pyramid')||rules[0],trigger=ENTRY_KEYS.includes(r.key)?entryTrigger(guide.frames,indices.get(p.asOf),r.key):null,highlight=trigger&&['breakout','pullback','triangle','boxRetest','supportBounce','oversoldBounce'].includes(trigger.type),color=trigger?.type==='supportBounce'?'#7ed0c5':trigger?.type==='oversoldBounce'?'#ffc078':trigger?.type==='triangle'?'#cda5ff':trigger?.type==='boxRetest'?'#76c4ff':trigger?.type==='breakout'?'#f7bb4a':trigger?.type==='pullback'?'#60d8bb':trigger?'#9caec4':r.color,event=eventRows.get(p.asOf)?.find(e=>e.key===r.key),xx=x(i),anchor=highlight?y(p.low||p.close)+7:y(p.high||p.close)-4,text=(p.provisional?'잠정 ':'')+eventLabel(r.key,p.asOf)+(event?.count&&r.key!=='pyramid'?' ×'+event.count:'')+(rules.length>1?' +'+(rules.length-1):''),width=Math.max(70,[...text].reduce((n,c)=>n+(/[^\x00-\xff]/.test(c)?11:6.2),0)),tx=Math.min(right-width/2-8,Math.max(left+width/2+8,xx)),group=svg('g',{'data-guide-signal':p.asOf,...(trigger?{'data-entry-marker':trigger.type}:r.key==='pyramid'?{'data-pyramid-marker':event?.count||1}:{})});
    const descriptions=(eventRows.get(p.asOf)||[]).map(e=>(e.provisional?'[잠정] ':'')+eventLabel(e.key,e.asOf)+' · '+reason(e.reason));
    group.append(svg('circle',{cx:xx,cy:anchor,r:7,fill:'transparent'}),svg('circle',{cx:xx,cy:anchor,r:step<4?2:3,fill:color}));
    group.setAttribute('role','button');group.setAttribute('tabindex',0);group.setAttribute('aria-label',text+' · '+when(p.asOf,frame));
    detail.bind(group,()=>{
     const body=el('div');body.append(el('strong',text+' · '+when(p.asOf,frame)),...descriptions.map(s=>el('p',s)));
     return body;
    });
    if(r.key==='heat'&&heatLabels.some(index=>Math.abs(index-i)<=5)){pricePane.append(group);continue;}
    for(const offset of(highlight?[22,42,62,82,-20,-40,-60,-80]:[-12,-30,-48,-66,22,40,58,76])){const yy=anchor+offset,box={left:tx-width/2,right:tx+width/2,top:yy-11,bottom:yy+3};if(!reserveLabel(tx,yy,width+8))continue;if(r.key==='heat')heatLabels.push(i);group.append(svg('line',{x1:xx,x2:tx,y1:anchor,y2:yy,stroke:color,opacity:.5}),...(highlight?[svg('rect',{x:box.left-4,y:box.top-2,width:width+8,height:18,rx:4,fill:'#10252d',stroke:color,'stroke-width':.7})]:[]),svg('text',{x:tx,y:yy,fill:color,'font-size':highlight?11:10,'font-weight':highlight?700:400,'text-anchor':'middle','paint-order':'stroke',stroke:'#101a22','stroke-width':3,'data-guide-signal-label':''},text));break;}pricePane.append(group);
   }
  }
  if(display?.news!==false&&options.onNews&&options.newsEvents?.length){const dates=new Map();const newsKey=date=>weekly?chartWeekStart(date):date;frames.forEach((p,i)=>dates.set(newsKey(newsDateForBar(p,data.market)),i));const news=options.newsEvents.filter(e=>dates.has(newsKey(e.date))).slice(-24);news.forEach((event,n)=>{const i=dates.get(newsKey(event.date)),xx=Math.max(left+18,Math.min(right-18,x(i))),yy=bottom-12-(n%3)*23,group=svg('g',{'data-chart-news':event.date,tabindex:0,role:'button','aria-label':event.date+' · '+(event.percent>0?'+':'')+num(event.percent,2)+'% · 관련 뉴스 보기'});group.append(svg('rect',{x:xx-16,y:yy-14,width:32,height:23,rx:4,fill:'#244455',stroke:event.percent>=0?'#ef8790':'#8bb6f4','stroke-width':1}),svg('text',{x:xx,y:yy+1,'text-anchor':'middle','font-size':10,fill:'#eaf4f8','pointer-events':'none'},'뉴스'),svg('title',{},event.date+' · 전일 종가 대비 '+(event.percent>0?'+':'')+num(event.percent,2)+'%'+(event.provisional?' · 진행 중':'')));group.onpointerdown=e=>e.stopPropagation();group.onclick=e=>{e.stopPropagation();options.onNews(event,group);};group.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation();options.onNews(event,group);}};plot.append(group);});}
  const divider=svg('g',{'data-volume-divider':'',tabindex:0,role:'separator','aria-orientation':'horizontal','aria-label':'가격과 거래량 영역 크기 조절. 위아래 드래그 또는 방향키, Home으로 기본 크기.','aria-valuemin':1,'aria-valuemax':50,'aria-valuenow':Math.round(pane.volumeFraction*100)});divider.style.cursor='ns-resize';divider.append(svg('rect',{x:left,y:pane.separator-14,width:right-left,height:28,fill:'transparent'}),svg('line',{x1:left,x2:right,y1:pane.separator,y2:pane.separator,stroke:'#3b5969','stroke-width':1}),svg('rect',{x:(left+right)/2-25,y:pane.separator-2,width:50,height:4,rx:2,fill:'#7395a9'}));divider.onkeydown=e=>{if(!['ArrowUp','ArrowDown','Home'].includes(e.key))return;e.preventDefault();e.stopPropagation();prefs.volumeFraction=e.key==='Home'?.16:volumeFractionAt(height,pane.separator+(e.key==='ArrowUp'?-12:12),paneOptions);saveVolume();redraw();};divider.ondblclick=e=>{e.preventDefault();e.stopPropagation();prefs.volumeFraction=.16;saveVolume();redraw();};if(paneOptions.volume)plot.append(divider);
  if(pane.rsiHeight){
   const ry=value=>pane.rsiBottom-pane.rsiHeight*value/100,rTop=ry(100),grip=svg('g',{'data-rsi-divider':'',tabindex:0,role:'separator','aria-label':'RSI 영역 높이 조절'});
   for(const level of [30,70])plot.append(svg('line',{x1:left,x2:right,y1:ry(level),y2:ry(level),stroke:'#40526a','stroke-dasharray':'3 4'}));
   let path='',lastRsiSlot=-2;
   for(const {slot,study} of(sessionView?studies:frames.map((study,i)=>({slot:slotFor(i),study})))){
    if(!Number.isFinite(study?.rsi))continue;
    path+=(slot===lastRsiSlot+1?'L':'M')+slotX(slot)+','+ry(study.rsi);lastRsiSlot=slot;
   }
   plot.append(svg('path',{d:path,fill:'none',stroke:'#bdadf9','data-guide-rsi':'',...(session?{'data-indicator-basis':session.basis}:{})}),svg('text',{x:right+5,y:ry(50),fill:'#c8bdff','font-size':10},'RSI'));
   grip.append(svg('rect',{x:left,y:rTop-6,width:right-left,height:12,fill:'transparent'}),svg('line',{x1:left,x2:right,y1:rTop,y2:rTop,stroke:'#4a5e76'}));
   grip.style.cursor='ns-resize';grip.onkeydown=e=>{if(!['ArrowUp','ArrowDown','Home'].includes(e.key))return;e.preventDefault();prefs.rsiFraction=e.key==='Home'?.15:Math.max(.08,Math.min(.35,prefs.rsiFraction+(e.key==='ArrowUp'?.02:-.02)));saveRSI();redraw();content.querySelector('[data-rsi-divider]')?.focus({preventScroll:true});};plot.append(grip);
  }
  if(timeline&&!sessionView)drawExtendedCandles(pricePane,defs,timeline,{svg,id:clip.id,detail,top,bottom,x:slotX,step,y,format:price,unit});
  if(extLevels.length)drawSessionLevels(pricePane,extLevels,sessionView,{svg,x:slotX,step,y,left,right,top,bottom,format:price,reserveLabel});
  const cursor=svg('line',{'data-chart-cursor':'',x1:x(frames.length-1),x2:x(frames.length-1),y1:top,y2:volBottom,stroke:'#b2c4cf','stroke-width':1,'stroke-dasharray':'2 4','pointer-events':'none',visibility:'hidden','aria-hidden':'true'});plot.append(cursor);
  const quoteFormat=v=>v.toLocaleString('ko-KR',{minimumFractionDigits:data.currency==='USD'?Math.min(2,data.digits??2):0,
   maximumFractionDigits:data.digits??(data.currency==='KRW'||data.currency==='JPY'?0:data.currency==='USD'&&v<1?4:2)});
  const quoteBounds=drawAxisPrices(plot,quotes,{left,right,top,bottom,width,min,max,y,format:quoteFormat,unit});
  for(const {tick,yy} of priceTicks)if(quoteBounds.every(box=>yy+12<box.top||yy-12>box.bottom))
   plot.append(svg('text',{'data-price-tick':'',x:right+9,y:yy+4,fill:'#b2c4cf','font-size':11},num(tick,data.digits??(data.currency==='KRW'?0:2))));
  const crosshair=priceCrosshair(plot,{left,right,top,bottom,min,max,format:price,interactive:false,labelWidth:width-right-2,avoidLabels:quoteBounds});
  const inspect=el('p',null,'guide-inspect'),legend=el('div',null,'guide-legend'),readout=el('div',null,'guide-chart-readout');readout.setAttribute('aria-label','선택한 봉 가격과 이동평균');readout.append(inspect,legend);scroll.insertBefore(readout,plot);const signalInfo=el('p',null,'guide-inspect-signals');content.append(signalInfo);let selected=frames.length-1;
  const mobileReadout=el('div',null,'guide-mobile-readout'),mobileData=el('div',null,'guide-mobile-candle');
  const timeLine=el('div',null,'guide-mobile-time'),mobileTime=el('span'),mobileVolume=el('span');
  const mobilePrices=el('div',null,'guide-mobile-ohlc'),priceFields=['시','고','저','종'].map(label=>{
   const pair=el('span'),value=el('b');pair.append(el('span',label),value);mobilePrices.append(pair);return value;
  });
  mobilePrices.style.width=(100*right/width)+'%';
  mobileData.setAttribute('aria-label','선택한 봉 가격과 거래량');timeLine.append(mobileTime,mobileVolume);
  mobileData.append(timeLine,mobilePrices);mobileReadout.append(mobileData);scroll.insertBefore(mobileReadout,plot);
  if(sessionView){
   const lastExtended=sessionView.candles.at(-1);
   const caption=el('p',[
    '이동평균·RSI '+(fullBasis?'전체 세션 기준':'정규장 기준'), '신호·패턴 정규장 기준',
    session.mode!=='regular'?(sessionView.available?'프리장 회색 · 애프터장 보라 · ET':'시간외 봉 미수신 · 정규장 표시'):null,
    session.mode!=='regular'&&sessionView.coverage?'시간외 수신 '+sessionView.coverage+'부터':null,
    lastExtended?'마지막 시간외 원본 봉 '+lastExtended.date+' '+sessionTime(lastExtended.lastAt)+' ET':null,
    lastExtended?(sessionView.delayMinutes===0?'제공처 실시간':sessionView.delayMinutes>0?
     sessionView.delayMinutes+'분 지연':'시간외 지연 여부 미확인'):null,
    fullBasis&&!full?'전체 세션 지표 자료 부족':null,sessionView.stale?'이전 조회 자료':null
   ].filter(Boolean).join(' · '),'guide-session-caption');
   caption.dataset.sessionReadout=session.basis;readout.append(caption);
  }else if(timeline)readout.append(el('p','미국 장외 봉 · 금색 빗금 프리장 · 보라 빗금 애프터장'+(timeline.stale?' · 이전 조회 자료':''),'guide-session-caption'));
  let selectedSlot=count-1;
  function choose(i,showCursor=true,priceY=undefined,publish=true,slot){
   selected=Math.max(0,Math.min(frames.length-1,i));selectedSlot=slot??slotFor(selected);
   const bar=sessionView?.atSlot.get(selectedSlot)?.bar,p=bar||frames[selected],study=studyAt(frames[selected],bar);
   readout.toggleAttribute('data-extended-inspect',Boolean(bar&&showCursor));
   if(showCursor&&priceY!==null)crosshair.showAt(priceY??y(p.close));else crosshair.hide();
   const stamp=bar?new Date(bar.from).toISOString():p.asOf,xx=slotX(selectedSlot);
   cursor.setAttribute('x1',xx);cursor.setAttribute('x2',xx);cursor.setAttribute('visibility',showCursor?'visible':'hidden');
   if(showCursor)cursor.dataset.asOf=stamp;else delete cursor.dataset.asOf;
   if(publish){
    const openAt=Date.parse(p.start||p.asOf),closeAt=Date.parse(p.end||p.asOf);
    view.cursorAt=showCursor?(bar?bar.lastAt:sessionView?Math.min(sessionSnapshotAt(data)||closeAt,(openAt+closeAt)/2):closeAt):null;
    options.onCursor?.(view.cursorAt);
   }
   const whenLabel=bar?bar.date+' '+sessionTime(bar.from)+'–'+sessionTime(bar.to)+' ET · '+sessionLabel[bar.kind]+
    (bar.provisional?' · 잠정':' · 종료')+(bar.samples<bar.expected?' · 수신 '+bar.samples+'/'+bar.expected+'봉':''):
    when(p.asOf,frame)+(p.closingAuction?' · 종가 동시호가 포함':'')+(sessionView?' · 정규장':'');
   if(mobile){
    mobileTime.textContent=bar?bar.date.slice(5)+' '+sessionTime(bar.from)+'–'+sessionTime(bar.to)+' ET · '+sessionLabel[bar.kind]+(bar.provisional?' · 잠정':''):
     when(p.asOf,frame)+(sessionView?' · 정규장':'')+(p.provisional?' · 잠정':'');
    mobileVolume.textContent='거래량 '+(p.volume==null?'미제공':num(p.volume,0));
    [p.open,p.high,p.low,p.close].forEach((value,i)=>priceFields[i].textContent=price(value));
    mobileReadout.toggleAttribute('data-selected-candle',showCursor);
    mobileReadout.dataset.session=bar?.kind||'regular';
   }
   inspect.textContent=whenLabel+' · 시 '+price(p.open)+' / 고 '+price(p.high)+' / 저 '+price(p.low)+' / 종 '+price(p.close)+
    ' · 거래량 '+(p.volume==null&&bar?'미제공':num(p.volume,0))+' · RSI '+num(study?.rsi,1)+
    (bar?'':' · 이평'+(fullBasis?'(정규장)':'')+': '+trendLabel[p.trend]+(p===visible&&!options.compact?structureText:''));
   signalInfo.textContent=bar?'':(eventRows.get(p.asOf)||[]).map(e=>(e.provisional?'[잠정] ':'[마감] ')+eventLabel(e.key,e.asOf)+' — '+reason(e.reason)).join(' / ');
   legend.replaceChildren();
   for(const l of averages){
    const span=el('span',l.label+' '+(study?.[l.key]==null?(bar&&!fullBasis?'정규장 기준':'자료 부족'):price(study[l.key])));
    span.style.setProperty('--guide-line',l.color);legend.append(span);
   }
  }
  section.setCursor=at=>{
   view.cursorAt=at;
   const extended=Number.isFinite(at)&&sessionView?.candles.find(b=>b.from<=at&&at<b.to);
   if(extended){choose(frames.length-1,true,null,false,extended.slot);return;}
   const index=cursorBar(frames,at);
   choose(index<0?frames.length-1:index,index>=0,null,false,index<0&&sessionView?count-1:undefined);
  };
  const axis=svg('rect',{'data-price-axis':'',x:right,y:top,width:width-right,height:bottom-top,fill:'transparent',role:'slider',tabindex:0,'aria-label':'가격 범위 조절. 위아래 드래그 또는 위아래 방향키, Home으로 자동 범위.','aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':50});axis.style.cursor='ns-resize';plot.append(axis);
  const coords=e=>{
   const rect=plot.getBoundingClientRect(),matrix=mobile?plot.getScreenCTM():null;
   if(matrix){const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return{x:point.x,y:point.y,rect};}
   return{x:(e.clientX-rect.left)/rect.width*width,y:(e.clientY-rect.top)/rect.height*height,rect};
  };
  const regularStep=step*count/frames.length;
  current={rows:guide.frames,width,height,separator:pane.separator,priceHeight:bottom-top,rect:plot.getBoundingClientRect(),step:regularStep,window,paneOptions,rsiFraction:prefs.rsiFraction,price:{min,max},
   sessionWindow:sessionView?{from:sessionView.from,to:sessionView.to}:null};
  const resetReadout=()=>choose(frames.length-1,false,undefined,true,sessionView?count-1:undefined);
  const selectAt=(e,c)=>{
   const slot=slotAt(c.x),i=indexAt(c.x),bar=sessionView?.atSlot.get(slot)?.bar;
   if((i>=0||bar)&&c.x<right&&c.y>=top&&c.y<=volBottom&&!e.target.closest('[data-volume-divider],[data-rsi-divider]'))
    choose(bar?frames.length-1:i,true,c.y<=bottom?c.y:null,true,bar?slot:undefined);
   else resetReadout();
  };
  current.inspectAt=e=>selectAt(e,coords(e));
  const pick=e=>{if(!drag)current.inspectAt(e);};plot.onpointermove=pick;plot.onclick=e=>{if(!(mobile||sessionView)||e.pointerType!=='touch')pick(e);};plot.onpointerleave=e=>{if(!drag&&e.pointerType!=='touch')resetReadout();};
  if(options.onExpand)plot.ondblclick=e=>{if(!e.target.closest('[data-price-axis],[role=separator],[role=button]'))options.onExpand();};
  plot.onpointerdown=e=>{if(e.button!==0||e.target===axis&&e.pointerType==='touch'&&pointers.size)return;e.preventDefault();const c=coords(e);selectAt(e,c);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});section.setPointerCapture(e.pointerId);section.dataset.interacting='true';current.rect=c.rect;
   if(e.target.closest('[data-volume-divider],[data-rsi-divider]'))drag={...current,kind:e.target.closest('[data-rsi-divider]')?'rsi':'volume',x:e.clientX,y:e.clientY};
   else if(pointers.size===2){clearTimeout(inspectTimer);const points=[...pointers.values()],anchor=Math.max(0,Math.min(1,(((points[0].x+points[1].x)/2-c.rect.left)/c.rect.width*width-left)/(regularStep*window.count)));drag={...current,kind:'pinch',start:window.start,count:window.count,anchor,distance:Math.max(10,Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y))};}
   else{
    const touchCandidate=mobile&&e.pointerType==='touch'&&c.x<right&&c.y>=top&&c.y<=volBottom&&!e.target.closest('[role=button]');
    drag={...current,kind:c.x>=right?'price':'pan',x:e.clientX,y:e.clientY,start:window.start,count:window.count,touchCandidate};
    if(touchCandidate)inspectTimer=setTimeout(()=>{if(drag?.touchCandidate&&pointers.size===1)drag.kind='inspect';},340);
   }
  };
  plot.addEventListener('wheel',e=>{e.preventDefault();const c=coords(e),delta=Math.max(-300,Math.min(300,e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1)));section.dataset.interacting='true';clearTimeout(wheelTimer);
   if(c.x>=right)view.price=scalePrice({min,max},Math.exp(delta*.002),Math.max(0,Math.min(1,(bottom-c.y)/(bottom-top))));
   else if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))setWindow(guide.frames,view,window.start+(e.deltaX||e.deltaY)/5,window.count);
   else zoomWindow(guide.frames,view,Math.exp(delta*.002),Math.max(0,Math.min(1,(c.x-left)/(regularStep*window.count))));
   redraw();if(c.x<right)notifyWindow();wheelTimer=setTimeout(interactionDone,180);
  },{passive:false});
  axis.ondblclick=e=>{e.stopPropagation();view.price=null;redraw();};axis.onkeydown=e=>{if(['ArrowUp','ArrowDown','Home'].includes(e.key)){e.preventDefault();e.stopPropagation();view.price=e.key==='Home'?null:scalePrice({min,max},e.key==='ArrowUp'?.85:1/.85);redraw();content.querySelector('[data-price-axis]')?.focus({preventScroll:true});}};
  plot.onkeydown=e=>{if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();setWindow(guide.frames,view,window.start+(e.key==='PageUp'?-1:1)*Math.round(window.count*.5),window.count);redraw();notifyWindow();}else if(['+','=','-'].includes(e.key)){e.preventDefault();zoomWindow(guide.frames,view,e.key==='-'?1.35:.75);redraw();notifyWindow();}else if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();if(sessionView){const slot=Math.max(0,Math.min(count-1,e.key==='Home'?0:e.key==='End'?count-1:selectedSlot+(e.key==='ArrowLeft'?-1:1)));choose(sessionView.atSlot.get(slot)?.index??frames.length-1,true,undefined,true,slot);}else choose(e.key==='Home'?0:e.key==='End'?frames.length-1:selected+(e.key==='ArrowLeft'?-1:1));}};section.setCursor(view.cursorAt);
  if(!options.compact)chartDrawingTools({host:drawingHost,plot,section,rows:guide.frames,geometry:{left,right,top,bottom,min,max,start:window.start,end:window.end,step,
   ...(timeline?{xFor:index=>x(index-window.start),indexAt:xx=>{const i=indexAt(xx);return i<0?-1:window.start+i;}}:{})},
   identity:{market:data.market,symbol:data.symbol,frame:guideFrame,currency:data.currency},format:price,onInteractionEnd:options.onInteractionEnd});
  content.append(el('p','가격·거래량 경계선: 위아래로 끌어 크기 조절 · 차트 드래그: 좌우·상하 이동 · 휠/두 손가락: 시간 확대·축소 · 작도: 두 지점 선택으로 추세선 · 오른쪽 가격축 드래그/휠: 가격 범위 조절 · 가격축 더블클릭: 자동 범위. 수신된 이력 안에서 이동합니다.','guide-note'));
  const events=guide.events.filter(e=>e.asOf>=frames[0].asOf&&e.asOf<=frames.at(-1).asOf),list=el('div',null,'guide-events');list.append(el('h4','이 구간의 최근 신호 · '+events.length+'건'));
  if(!events.length)list.append(el('p','공개 규칙에 맞는 새 신호가 없습니다.','guide-note'));
  for(const e of events.slice(-8).reverse()){const rule=GUIDE_RULES.find(r=>r.key===e.key),row=el('details');row.append(el('summary',when(e.asOf,frame)+' · '+(e.provisional?'[잠정] ':'[마감] ')+rule.label+' · 신호 가격 '+price(e.close)),el('p',reason(e.reason)),el('p',rule.rule));list.append(row);}content.append(list);
  if(options.compact){
   options.onHeader?.({alignment:trendLabel[visible.trend],structure:marketStructure?.structure,event:marketStructure?.event,
    signal:signal?.status==='active'?signal.entryLabel+(signal.provisional?' · 후보':' · 진입 신호'):'',outside:window.outside});
   for(const child of [...content.children])if(!child.matches('.guide-plot-scroll'))child.remove();return;
  }
  if(options.dashboardHost){
   const past=[...options.dashboardHost.querySelectorAll('.guide-entry-history, .guide-entry-history details')].map(d=>d.open);
   const opened=[...(options.notesHost?.querySelectorAll('details')||[])].map(d=>d.open);options.dashboardHost.replaceChildren();const more=el('details',null,'guide-more');more.append(el('summary','시세·추세 상세 · 최근 신호'));
   for(const child of [...content.children]){
    if(child.matches('.guide-latest,.guide-entry,.guide-entry-history,.guide-explanation,.guide-bounce,.guide-entry-review,.guide-pyramid,.guide-method-validation'))options.dashboardHost.append(child);
    else if(child.matches('p.guide-note,.guide-notice,.guide-events'))more.append(child);
   }
   options.notesHost?.replaceChildren();options.settingsHost?.append(methods);options.notesHost?.querySelectorAll('details').forEach((d,i)=>d.open=!!opened[i]);
   options.dashboardHost.querySelectorAll('.guide-entry-history, .guide-entry-history details').forEach((d,i)=>d.open=!!past[i]);
   options.navigationHost?.replaceChildren(navigation);
  }
 }
 const methods=el('details',null,'guide-methods');methods.append(el('summary','자체 계산 규칙 · 잠정 신호와 확정 신호'));
 methods.append(el('p','EMA8·14·21·55는 종가 기준, 최초 N개 종가의 단순평균으로 시작해 α=2/(N+1)로 갱신합니다. SMA100·200은 종가 단순평균입니다. 화면의 표시 봉 수를 바꿔도 전체 수신 이력에서 계산한 값은 유지합니다. 이력 시작일·가격 보정·정규장/장외 설정에 따라 다른 차트와 차이가 생길 수 있습니다.'));
 for(const rule of GUIDE_RULES)methods.append(el('p',rule.label+': '+rule.rule));
 methods.append(el('p','RSI·ATR은 14봉 Wilder 방식. 거래량 비교에서 현재 봉은 제외하며, 4시간봉은 같은 시간대·같은 길이의 직전 20개 봉을 사용합니다. 진행 봉은 아직 누적 중인 거래량으로 비교하며 마감 거래량으로 추정하지 않습니다. 매 조회마다 과거부터 다시 계산하므로 잠정 신호를 영구 저장하지 않습니다.'));
 methods.append(el('p','신호는 해당 봉까지 알려진 자료만 사용합니다. 미래 봉을 보고 과거에 신호를 옮겨 붙이지 않습니다. 다만 원자료 정정·분할 보정·조회 이력 변경으로 재계산 값은 달라질 수 있습니다. 신호 종가는 체결가가 아니며, 거래비용을 반영한 백테스트나 수익률 검증은 아직 하지 않았습니다.'));
 methods.append(el('h4','현재 가격 기준 매매 검토'),el('p',PLAN_RULES),el('p','일봉과 4시간봉은 각 주기의 마감봉·ATR로 따로 계산합니다. 진행 봉 현재가로 돌파 여부와 가격대는 바뀔 수 있습니다. 2봉 확인이 필요한 고점·저점은 확인 전에는 사용하지 않습니다. 목표가는 도달 예측이 아닌 위험 예산이며 저항 돌파가 선행되어야 할 수 있습니다. 갭·슬리피지로 실제 매도 가격은 손절 후보보다 불리할 수 있습니다.'));
 methods.append(el('p','캡처를 참고한 독립 규칙이며 유료 지표의 원본 수식과 동일하지 않습니다. 신호 진입은 해당 봉 종가로 가상 추적하며 최근 5봉 저점을 참고해 초기 위험을 0.75~1.5ATR로 제한합니다. TP1·TP2는 초기 위험의 1.5배·2.5배로 고정합니다. 과매도 반등은 구간 저점−0.2ATR의 실제 위험 거리를 쓰고 8%·2ATR 한도를 넘으면 제외합니다. 추세·수렴 신호와 별도로 추적합니다. 삼각수렴·박스 재확인은 각각 별도로 추적하며, 새로운 패턴은 수익성 검증 전의 실험 규칙입니다. 사선 채널·@SR의 비공개 계산식은 구현하지 않았습니다.'));
 for(const[label,url]of[['지지·저항 개념 참고','https://www.cmegroup.com/education/courses/technical-analysis/support-and-resistance'],['ATR·목표·손절 활용 참고','https://www.schwab.com/learn/story/average-true-range-indicator-and-volatility']]){const a=el('a',label+' ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';methods.append(a);}
 for(const[label,url]of[['RSI 과매도 개념·한계 참고','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/RSI'],['EMA 계산 참고','https://www.tradingview.com/support/solutions/43000592270-exponential-moving-average/'],['ATR 계산 참고','https://www.tradingview.com/support/solutions/43000501823-average-true-range-atr/'],['확정봉·리페인팅 참고','https://www.tradingview.com/pine-script-docs/concepts/repainting/']]){const a=el('a',label+' ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';methods.append(a);}section.append(methods);draw();return section;
}
