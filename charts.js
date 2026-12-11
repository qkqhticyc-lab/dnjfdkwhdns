import{initChartNews}from'./chart-news.js';
import {chartSchedule} from './chart-schedule.mjs';
import{analyzeStrategy}from'./strategy-core.mjs';
import{renderExtendedSession}from'./premarket.js';
import{retainExtendedSession}from'./extended-session-core.mjs';
import{initChartWorkspace}from'./chart-workspace.js';
import {initChartAnalysis} from './chart-analysis.js';
import {guideView} from './chart-guide.js';
import {chartExtendedPanelSession,chartPriceSummary,retainRegularClose} from './chart-price.mjs';
import {marketLabels} from './stock-search-core.mjs';
import {SHORT_FRAMES} from './intraday-feed.mjs';
import {chartInstrument,findChartInstruments,isChartInstrumentMarket} from './chart-instruments.mjs';
import {chartIntradayClient,chartFrameLabels,frameRoutes,seriesTime,shortFrameKeys} from './chart-intraday.js';
import {chartMatrix,matrixOrder} from './chart-matrix.js';
import {initChartDisplay} from './chart-display.js';
import {weeklyChart} from './chart-weekly.mjs';
import {initChartSessions} from './chart-session-ui.js';
import {matchedSession,supportsSessions} from './chart-session-core.mjs';
const $=id=>document.getElementById(id),num=(v,d=2)=>v==null?'미제공':Number(v).toLocaleString('ko-KR',{maximumFractionDigits:d});
const marketLabel=market=>marketLabels[market]||({FUT:'선물',INDEX:'지수',CRYPTO:'암호화폐'})[market];
export async function initCharts(config,{embedded=false}={}){
 const headers={apikey:config.supabase.publishableKey,Authorization:'Bearer '+config.supabase.edgeAnonKey},query=$('chart-query'),list=$('chart-suggestions'),market=$('chart-market');
 const analysis=embedded?{select(){},refresh(){}}:initChartAnalysis(config),news=initChartNews(config,{onChange:()=>draw()});
 let item={market:'KR',symbol:'005930',name:'삼성전자',currency:'KRW',exchange:'코스피'},data,range='6mo',mode='candle',frame='daily',viewRevision=0,pendingDraw=false,generation=0,controller,busy=false,searchTimer,searchAbort,searchGeneration=0,candidates=[],active=-1;
 const frameRanges={daily:'6mo',weekly:'2y',fourHour:'1mo',...Object.fromEntries(shortFrameKeys.map(key=>[key,'5d']))};
 const frameLabels=chartFrameLabels,intraday=chartIntradayClient(config.supabase.url,headers);
 let bundle,matrix=false,matrixView,matrixFlags,matrixSettings,paneRevision=0,miniOpen;
 const shortFrame=()=>Object.hasOwn(SHORT_FRAMES,frame);
 let scheduleFeeds=[],scheduleFetchedAt=0,schedulePending=false;
 const structureCache=new Map();
 function refreshStructure(){
  if(embedded||isChartInstrumentMarket(item.market))return;
  const stock=item,key=stock.market+':'+stock.symbol+':'+stock.currency,previous=structureCache.get(key);
  if(previous&&(previous.pending||Date.now()<previous.expires))return;
  const entry={pending:true,metadata:previous?.metadata,expires:0};structureCache.set(key,entry);
  if(structureCache.size>24)structureCache.delete(structureCache.keys().next().value);
  const url=new URL(config.supabase.url+'/functions/v1/chart-structure');
  for(const field of ['market','symbol','currency','exchange'])url.searchParams.set(field,stock[field]||'');
  fetch(url,{headers,signal:AbortSignal.timeout(11000)}).then(async response=>{
   if(!response.ok)throw Error();
   const result=await response.json();
   if(result.status==='ok'&&result.market===stock.market&&result.symbol===stock.symbol&&result.currency===stock.currency&&
      Array.isArray(result.splits))entry.metadata=result;
  }).catch(()=>{}).finally(()=>{
   entry.pending=false;entry.expires=Date.now()+(entry.metadata?6*3600000:120000);
   if(data&&item===stock&&entry.metadata!==previous?.metadata)
    for(const chart of $('stock-chart').querySelectorAll('.chart-guide'))chart.refreshStructure?.(entry.metadata);
  });
 }
 async function refreshSchedule(){
  if(embedded||isChartInstrumentMarket(item.market)||schedulePending||Date.now()-scheduleFetchedAt<300000)return;
  schedulePending=true;
  scheduleFetchedAt=Date.now();
  try{
   const results=await Promise.allSettled(['earnings','company-events'].map(async id=>{
    const r=await fetch('./data/'+id+'.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error();
    return r.json();
   }));
   results.forEach((r,i)=>{if(r.status==='fulfilled'&&Array.isArray(r.value?.items))scheduleFeeds[i]=r.value;});
   draw();
  }finally{schedulePending=false;}
 }
 const params=new URLSearchParams(location.search),m=params.get('market'),s=params.get('symbol');if(['KR','US','JP','HK'].includes(m)&&/^[A-Z0-9.-]{1,20}$/.test(s||''))item={market:m,symbol:s,currency:({KR:['KRW'],US:['USD'],JP:['JPY'],HK:['HKD','CNY','USD']})[m].includes(params.get('currency'))?params.get('currency'):({KR:'KRW',US:'USD',JP:'JPY',HK:'HKD'})[m],name:(params.get('name')||s).slice(0,120),exchange:(params.get('exchange')||'').slice(0,60)};
 const requestedInstrument=!embedded&&chartInstrument(m,s);
 if(requestedInstrument)item=requestedInstrument;
 const initialFrame=frameRoutes[params.get('frame')];
 if(initialFrame){frame=initialFrame;range=frameRanges[frame];}
 const workspace=initChartWorkspace({select:selectItem,embedded,config});
 workspace.setCurrent(isChartInstrumentMarket(item.market)?null:item);
 if(!isChartInstrumentMarket(item.market)){market.value=item.market;news.select(item);}
 const premarketHost=document.createElement('section');premarketHost.id='chart-premarket';premarketHost.className='chart-premarket';premarketHost.hidden=true;document.querySelector('.stock-chart-heading').after(premarketHost);
 const seriesNote=document.createElement('p');seriesNote.id='chart-series-time';seriesNote.hidden=true;$('stock-chart').before(seriesNote);
 const plotSize=document.createElement('span');plotSize.className='chart-size-reference';plotSize.setAttribute('aria-hidden','true');$('stock-chart').after(plotSize);
 const notify=type=>{if(embedded&&parent!==window)parent.postMessage({type,version:1,item:{market:item.market,symbol:item.symbol,name:item.name,currency:item.currency,exchange:item.exchange}},location.origin);};
 function closeSearch(){list.hidden=true;query.setAttribute('aria-expanded','false');query.removeAttribute('aria-activedescendant');active=-1;}
 function showPrice(value){showMini(value);const host=$('chart-latest-price'),summary=chartPriceSummary(value);host.replaceChildren();host.className='';host.removeAttribute('title');host.removeAttribute('aria-label');delete host.dataset.direction;if(!summary){host.textContent='—';return;}host.dataset.direction=summary.direction;host.classList.add('chart-price-'+summary.direction);const price=document.createElement('span');price.textContent=num(summary.price,value.digits??4)+' '+(value.unit||value.currency);const change=document.createElement('span');change.className='chart-price-change';change.textContent=summary.percent==null?'(등락률 미제공)':`(${summary.percent>0?'+':''}${summary.percent.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})}%)`;if(summary.source==='regular-close'){const basis=document.createElement('small');basis.className='chart-price-session';basis.textContent=summary.sessionDate+' · '+(summary.sessionEnd||'')+' 정규장 종가';host.append(basis);}else if(value.regularClose?.status==='unavailable'){const basis=document.createElement('small');basis.className='chart-price-session';basis.textContent='최근 시세 · 정규장 종가 확인 중';host.append(basis);}host.append(price,document.createTextNode(' '),change);host.title=summary.source==='regular-close'?summary.sessionDate+' 정규장 종가 · 전일 종가 대비'+(summary.stale?' · 이전 조회 자료':''):summary.source==='quote'?`시세 ${new Date(summary.priceDate).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})} KST · ${value.market==='CRYPTO'?'UTC 전일 종가 대비':'제공처 전일 종가 대비'}${summary.stale?' · 이전 조회 자료':''}`:`${summary.priceDate} 일봉 가격 · 공식 전일 대비 시세 연결 지연`;host.setAttribute('aria-label',host.textContent+' · '+host.title);}
 function renderSearchResults(items){
  const selected=candidates[active];
  candidates=items;active=items.indexOf(selected);list.replaceChildren();
  for(const [i,result] of items.entries()){
   const option=document.createElement('button');option.type='button';option.id='chart-option-'+i;
   option.setAttribute('role','option');option.setAttribute('aria-selected',String(i===active));
   option.textContent=[result.name,result.symbol,[marketLabel(result.market),result.exchange].filter(Boolean).join(' / ')].join(' · ');
   option.onpointerdown=e=>e.preventDefault();option.onclick=()=>selectItem(result);list.append(option);
  }
  list.hidden=!items.length;query.setAttribute('aria-expanded',String(!list.hidden));
  if(active>=0)query.setAttribute('aria-activedescendant','chart-option-'+active);
  else query.removeAttribute('aria-activedescendant');
 }
 function scheduleSearch(delay=300){
  clearTimeout(searchTimer);searchAbort?.abort();closeSearch();
  const q=query.value.trim(),g=++searchGeneration;
  if(!q)return;
  const local=embedded?[]:findChartInstruments(q),status=$('chart-search-status');
  renderSearchResults(local);
  status.textContent=local.length?'주식 검색 중…':'검색 중…';
  searchTimer=setTimeout(async()=>{
   searchAbort=new AbortController();
   try{
    const u=new URL(config.supabase.url+'/functions/v1/stock-search');
    u.searchParams.set('q',q);u.searchParams.set('market',market.value);
    const r=await fetch(u,{headers,signal:searchAbort.signal});if(!r.ok)throw Error();
    const d=await r.json();if(g!==searchGeneration)return;
    renderSearchResults([...local,...(Array.isArray(d.items)?d.items:[])]);
    status.textContent=candidates.length?'종목을 선택하세요.':'검색 결과가 없습니다. 이름이나 티커로 검색해 주세요.';
   }catch(e){
    if(e.name!=='AbortError'&&g===searchGeneration)
     status.textContent=local.length?'시세 상품을 선택할 수 있습니다. 주식 검색 연결은 지연 중입니다.':'검색 연결이 지연되고 있습니다. 잠시 후 다시 검색해 주세요.';
   }
  },delay);
 }
 function selectItem(s){
  workspace.closeSearch?.();
  const special=isChartInstrumentMarket(s.market);
  if(!special){analysis.select(s);news.select(s);market.value=s.market;}
  else if(!matrix){frame='daily';range=frameRanges.daily;}
  bundle=null;matrixView?.destroy();matrixView=null;miniOpen=undefined;searchGeneration++;searchAbort?.abort();closeSearch();item=s;
  notify('chart-compare-selection');workspace.setCurrent(special?null:s);workspace.clear();
  query.value=s.name;syncButtons();data=null;showLoadingGuide();showPrice(null);
  $('chart-source').hidden=true;$('chart-info').textContent='';
  $('chart-search-status').textContent=marketLabel(s.market)+' · '+s.symbol+' 선택됨';
  load();
 }
 function syncButtons(){
  const period=$('chart-range-select');
  if(period){
   if(!period.querySelector('[value="5d"]')){
    const option=new Option('최근 5거래일','5d');period.prepend(option);
   }
   period.onchange=()=>{range=period.value;frameRanges[frame]=range;viewRevision++;syncButtons();draw();};
   for(const option of period.options){
    const available=shortFrame()||matrix||isChartInstrumentMarket(item.market)&&frame==='fourHour'?
      ['5d','1mo'].includes(option.value):option.value!=='5d';
    option.hidden=!available;
    option.disabled=!available;
    option.textContent=({'5d':item.market==='CRYPTO'?'최근 5일':'최근 5거래일','1mo':'1개월','3mo':'3개월','6mo':'6개월','1y':'1년','2y':'2년'})[option.value];
   }
   period.value=range;
  }
  document.querySelectorAll('[data-chart-range]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.chartRange===range)));
  document.querySelectorAll('[data-chart-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.chartMode===mode)));
 }
 function changeFrame(key){
  if(key===frame&&!matrix)return;
  matrix=false;document.body.classList.remove('chart-matrix-mode');matrixButton?.setAttribute('aria-pressed','false');
  frameRanges[frame]=range;
  frame=key;
  range=frameRanges[frame];
  syncButtons();
  data=null;
  workspace.clear();
  showLoadingGuide();
  $('stock-chart').querySelector('[data-guide-frame="'+key+'"]')?.focus({preventScroll:true});
  load();
 }
 function chartButton(id,label,click){
  const button=document.createElement('button');button.type='button';button.id=id;button.textContent=label;button.onclick=click;
  document.querySelector('.chart-controls').insertBefore(button,$('chart-expand'));return button;
 }
 const matrixButton=embedded?null:chartButton('chart-matrix-toggle','다중 차트',()=>{
  matrix=!matrix;matrixButton.setAttribute('aria-pressed',String(matrix));
  document.body.classList.toggle('chart-matrix-mode',matrix);
  if(matrix&&bundle)draw();
  if(!matrix){matrixView?.destroy();matrixView=null;data=null;showLoadingGuide();}
  load();
 });
 matrixButton?.setAttribute('aria-pressed','false');
 const display=embedded?null:initChartDisplay(draw);
 const sessions=embedded?null:initChartSessions(()=>{if(data)showMini(data);draw();});
 function sessionOptions(value){
  if(!sessions||!supportsSessions(value,matrix?'15m':value?.frameInfo?.timeframe))return null;
  return sessions.options(value);
 }
 function showMini(value){
  const state=sessionOptions(value),now=new Date(),hasHistory=matchedSession(value||{})?.history?.length;
  const active=state&&state.mode!=='regular'&&hasHistory;
  renderExtendedSession(premarketHost,chartExtendedPanelSession(value,now,!!state),item.market,{
   collapsed:miniOpen===undefined?!!active:!miniOpen,onToggle:open=>{
    miniOpen=!open;showMini(value);premarketHost.querySelector('summary')?.focus({preventScroll:true});
   }
  });
 }
 if(!embedded){
  const toolbar=document.querySelector('.chart-controls'),menu=document.createElement('details'),summary=document.createElement('summary');
  const actions=document.createElement('div'),layout=matchMedia('(max-width:760px), (max-width:1099px) and (pointer:coarse)');
  menu.className='chart-tool-menu';summary.textContent='⋯';summary.setAttribute('aria-label','차트 도구');
  actions.className='chart-tool-actions';menu.append(summary,actions);
  toolbar.insertBefore(menu,$('chart-expand'));
  const controls=[$('chart-range-select'),matrixButton,display.choice];
  function placeActions(){
   menu.open=false;menu.hidden=!layout.matches;
   for(const control of controls){
    if(layout.matches)actions.append(control);
    else toolbar.insertBefore(control,menu);
   }
  }
  actions.addEventListener('click',event=>{if(event.target.closest('button'))menu.open=false;});
  document.addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;});
  menu.addEventListener('keydown',event=>{if(event.key==='Escape'&&menu.open){event.stopPropagation();menu.open=false;summary.focus();}});
  layout.addEventListener('change',placeActions);placeActions();
 }
 function arrangeControls(view){
  const toolbar=document.querySelector('.chart-controls');toolbar.querySelector('.guide-controls')?.remove();
  const controls=view.querySelector('.guide-controls');
  if(controls)toolbar.prepend(controls);
 }
 function showLoadingGuide(){
  const view=guideView({currency:item.currency,guide:{frames:[]},frameInfo:{reason:'선택한 봉 주기를 불러오고 있습니다.'}},
   {frame,range,settingsHost:workspace.settingsHost,onFrame:changeFrame,allowFifteenMinute:true});
  $('stock-chart').replaceChildren(view);arrangeControls(view);
 }
 function structureOptions(){
  return embedded?null:{metadata:structureCache.get(item.market+':'+item.symbol+':'+item.currency)?.metadata};
 }
 const auctionOptions=()=>display?.flags().auction?{context:timeframe=>{
  const key=({ '1d':'daily','4h':'fourHour','60m':'oneHour','30m':'thirtyMinute','15m':'fifteenMinute' })[timeframe];
  return bundle&&key?intraday.rows(bundle,key):null;
 }}:null;
 function drawMatrix(host){
  if(!bundle)return;
  if(!matrixView){
   workspace.clear();matrixFlags=null;matrixSettings=null;
   matrixView=chartMatrix(host,{fullscreen:()=>$('chart-expand').click(),onInteractionEnd:()=>{if(pendingDraw)draw();}});
  }
  const session=sessionOptions(data),settingsKey=JSON.stringify(session);
  if(matrixFlags!==display.flags()||matrixSettings!==settingsKey){
   matrixFlags=display.flags();matrixSettings=settingsKey;
   guideView({guide:{frames:[]},currency:item.currency},{frame,display,settingsHost:workspace.settingsHost,
    onSettingsChange:()=>{paneRevision++;draw();}});
   if(session)workspace.settingsHost.append(sessions.settings(data));
  }
  const frames=matrixOrder.map(key=>({...intraday.frame(bundle,key),quote:data.quote,regularClose:data.regularClose,extendedSession:data.extendedSession}));
  matrixView.update(frames,{mode,display,structure:structureOptions(),auction:auctionOptions(),paneRevision,session,
   sessionControls:session?()=>sessions.buttons(data):null});
 }
 const mobileFocus=matchMedia('(max-width:1099px)');
 function fitMobileFullscreen(){
  if(matrix||!mobileFocus.matches||!document.body.classList.contains('chart-focus'))return;
  const view=$('stock-chart').firstElementChild;
  if(view?.dataset.interacting){pendingDraw=true;return;}
  view?.fitPlotHeight?.();
 }
 function draw(){if(!data)return;if(document.querySelector('.chart-guide[data-interacting]')){pendingDraw=true;return;}pendingDraw=false;const host=$('stock-chart');if(matrix){drawMatrix(host);return;}matrixView?.destroy();matrixView=null;const focused=document.activeElement,focusKey=focused?.dataset?.guideToggle,frameFocus=focused?.dataset?.guideFrame,structureFocus=focused?.dataset?.structureToggle,details=[...host.querySelectorAll('details')].map(d=>d.open);const session=sessionOptions(data),view=guideView(data,{frame,range,mode,viewRevision,display,session,sessionControls:session?()=>sessions.buttons(data):null,onSettingsChange:draw,structure:structureOptions(),auction:auctionOptions(),schedule:isChartInstrumentMarket(item.market)?[]:chartSchedule(item,...scheduleFeeds),newsEvents:isChartInstrumentMarket(item.market)?[]:news.events,onNews:(event,anchor)=>news.open(event,anchor),width:host.clientWidth,height:plotSize.offsetHeight,dashboardHost:workspace.dashboardHost,notesHost:workspace.notesHost,settingsHost:workspace.settingsHost,navigationHost:workspace.navigationHost,onInteractionEnd:()=>{if(pendingDraw)draw();},onFrame:changeFrame,allowFifteenMinute:true});host.replaceChildren(view);if(session)workspace.settingsHost.append(sessions.settings(data));arrangeControls(view);fitMobileFullscreen();view.querySelectorAll('details').forEach((d,i)=>d.open=!!details[i]);if(structureFocus)document.querySelector('[data-structure-toggle="'+structureFocus+'"]')?.focus({preventScroll:true});if(frameFocus)document.querySelector('[data-guide-frame="'+frameFocus+'"]')?.focus({preventScroll:true});if(focusKey)document.querySelector('[data-guide-toggle="'+focusKey+'"]')?.focus({preventScroll:true});}

 async function legacyFrame(signal,sourceFrame=frame){
  const url=new URL(config.supabase.url+'/functions/v1/stock-chart');
  for(const [key,value] of Object.entries({market:item.market,symbol:item.symbol,currency:item.currency,exchange:item.exchange,range,live:'1',frame:sourceFrame}))
   url.searchParams.set(key,value||'');
  const response=await fetch(url,{headers,cache:'no-store',signal});
  if(!response.ok)throw Error('Chart HTTP '+response.status);
  const d=await response.json();
  if(d.symbol!==item.symbol||d.market!==item.market||d.frame!==sourceFrame||d.liveVersion!==2||!Array.isArray(d.bars))throw Error('Chart identity mismatch');
  if(d.guide?.supportRulesVersion!==1||d.guide?.pyramidRulesVersion!==2||d.guide.frames?.length!==d.bars.length)
   d.guide=analyzeStrategy(d.bars.map(p=>({...p,asOf:p.asOf||p.date})),{observedIndicators:sourceFrame!=='daily'});
  return d;
 }
 function receivedFrame(incoming){
  const d={...incoming};
  const sameFrame=data?.frame===d.frame;
  if(data?.quote&&d.quote&&Date.parse(d.quote.asOf)<Date.parse(data.quote.asOf))d.quote={...data.quote,status:'stale'};
  if(sameFrame&&data.guide?.frames?.length&&
     (d.frameInfo.status==='unavailable'||d.guide?.frames?.length&&Date.parse(d.frameInfo.sourceThrough)<Date.parse(data.frameInfo.sourceThrough))){
   d.guide=data.guide;d.bars=data.bars;d.frameInfo={...data.frameInfo,status:'stale'};d.reversal=data.reversal;
  }
  d.extendedSession=retainExtendedSession(d.extendedSession,data?.extendedSession);
  d.regularClose=retainRegularClose(d.regularClose||d.extendedSession?.regularClose,data?.regularClose);
  if(data?.premarket&&['ok','stale'].includes(data.premarket.status)&&
    (d.premarket?.status!=='ok'||Date.parse(d.premarket.asOf)<Date.parse(data.premarket.asOf)))d.premarket={...data.premarket,status:'stale'};
  return d;
 }
 async function load(){
  void refreshSchedule();refreshStructure();
  const g=++generation,stock=item;
  controller?.abort();controller=new AbortController();busy=true;
  $('chart-refresh').disabled=true;$('chart-title').textContent=stock.name+' · '+stock.symbol;
  const special=isChartInstrumentMarket(stock.market);
  $('chart-news-menu').hidden=special;
  document.querySelector('.chart-analysis-section')?.toggleAttribute('hidden',special);
  if(!data||matrix&&!bundle)$('chart-status').textContent='가격·거래량을 불러오고 있습니다.';
  try{
   const usesBundle=matrix||shortFrame()||special;
   const weekly=!matrix&&frame==='weekly',sourceFrame=weekly?'daily':frame;
   let incoming;
   if(usesBundle){
    const next=await intraday.fetchBundle(stock);
    if(g!==generation)return;
    bundle=next;incoming=intraday.frame(bundle,matrix?'fifteenMinute':sourceFrame);
   }else incoming=await legacyFrame(controller.signal,sourceFrame);
   if(g!==generation)return;
   const d=receivedFrame(weekly?weeklyChart(incoming):incoming);data=d;
   if(!special){workspace.updateQuote?.(d.quote);news.update(d);}
   $('chart-status').textContent=matrix?'':d.frameInfo.reason||'';
   showPrice(d);
   $('chart-info').textContent=[marketLabel(d.market),d.exchange,matrix?'다중 차트':frameLabels[frame],'30초마다 조회'].join(' · ');
   seriesNote.hidden=!usesBundle||matrix;
   seriesNote.textContent=usesBundle?seriesTime(d):'';
   const link=$('chart-source');
   if(d.frameInfo.source)link.href=d.frameInfo.source;
   link.hidden=!d.frameInfo.source;
   const kst=at=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST';
   const delay=d.quote?.delayMinutes;
   $('chart-collected').textContent=usesBundle?seriesTime(d):[
    '조회 '+kst(d.collectedAt),'시세 '+(d.quote?.asOf?kst(d.quote.asOf):'미제공'),
    delay===0?'제공처 실시간':delay>0?delay+'분 지연':'제공처 지연 여부 미제공'
   ].join(' · ');
   draw();
  }catch(e){
   if(g!==generation||e.name==='AbortError')return;
   if(data){
    if(matrix&&!bundle){
     matrix=false;matrixButton.setAttribute('aria-pressed','false');document.body.classList.remove('chart-matrix-mode');
     $('chart-status').textContent='다중 시간봉 자료를 받지 못했습니다. 이전 단일 차트를 표시합니다.';
    }else $('chart-status').textContent='새 자료 연결 지연 · 표시 중인 종목의 이전 자료를 유지합니다.';
    data={...data,status:'stale'};draw();
   }
   else{$('chart-status').textContent='이 종목의 차트 제공이 지연되거나 지원되지 않습니다. 다시 불러오거나 다른 종목을 선택해 주세요.';
    $('chart-collected').textContent='';seriesNote.hidden=true;}
  }finally{
   if(g===generation){busy=false;$('chart-refresh').disabled=false;notify('chart-compare-ready');}
  }
 }
 $('chart-search-form').addEventListener('chart-search-close',()=>{clearTimeout(searchTimer);searchGeneration++;searchAbort?.abort();closeSearch();});
 query.oninput=()=>scheduleSearch();market.onchange=()=>scheduleSearch(0);
 query.onblur=()=>setTimeout(()=>{if(!$('chart-search-form').contains(document.activeElement))closeSearch();},160);
 query.onkeydown=e=>{
  if(list.hidden)return;
  if(e.key==='Escape'){e.preventDefault();clearTimeout(searchTimer);searchGeneration++;searchAbort?.abort();closeSearch();return;}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();
   const direction=e.key==='ArrowDown'?1:-1;
   active=active<0?(direction>0?0:candidates.length-1):(active+direction+candidates.length)%candidates.length;
   [...list.children].forEach((button,index)=>button.setAttribute('aria-selected',String(index===active)));
   query.setAttribute('aria-activedescendant','chart-option-'+active);
   list.children[active]?.scrollIntoView({block:'nearest'});
  }
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(active>=0||candidates.length===1)selectItem(candidates[Math.max(active,0)]);}
 };
 $('chart-search-form').onsubmit=e=>e.preventDefault();$('chart-refresh').onclick=()=>{load();if(!isChartInstrumentMarket(item.market))analysis.refresh();};document.querySelectorAll('[data-chart-range]').forEach(b=>b.onclick=()=>{range=b.dataset.chartRange;frameRanges[frame]=range;viewRevision++;syncButtons();draw();});document.querySelectorAll('[data-chart-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.chartMode;syncButtons();draw();});
 let resizeTimer;const resizeChart=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(draw,100);};window.addEventListener('resize',resizeChart);new ResizeObserver(fitMobileFullscreen).observe($('stock-chart'));syncButtons();showLoadingGuide();if(!isChartInstrumentMarket(item.market))analysis.select(item);await load();setInterval(()=>{if(!document.hidden&&!busy)load();},30000);setInterval(()=>{if(!document.hidden&&!isChartInstrumentMarket(item.market))analysis.refresh();},300000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)load();});
}
