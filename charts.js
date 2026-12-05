import{initChartNews}from'./chart-news.js';
import {chartSchedule} from './chart-schedule.mjs';
import{analyzeStrategy}from'./strategy-core.mjs';
import{renderExtendedSession}from'./premarket.js';
import{retainExtendedSession}from'./extended-session-core.mjs';
import{initChartWorkspace}from'./chart-workspace.js';
import {initChartAnalysis} from './chart-analysis.js';
import {guideView} from './chart-guide.js';
import {chartPriceSummary,retainRegularClose} from './chart-price.mjs';
import {marketLabels} from './stock-search-core.mjs';
const $=id=>document.getElementById(id),num=(v,d=2)=>v==null?'미제공':Number(v).toLocaleString('ko-KR',{maximumFractionDigits:d}),ns='http://www.w3.org/2000/svg';
export async function initCharts(config,{embedded=false}={}){
 const headers={apikey:config.supabase.publishableKey,Authorization:'Bearer '+config.supabase.edgeAnonKey},query=$('chart-query'),list=$('chart-suggestions'),market=$('chart-market');
 const analysis=embedded?{select(){},refresh(){}}:initChartAnalysis(config),news=initChartNews(config,{onChange:()=>draw()});
 let item={market:'KR',symbol:'005930',name:'삼성전자',currency:'KRW',exchange:'코스피'},data,range='6mo',shownRange='6mo',mode='candle',frame='daily',viewRevision=0,pendingDraw=false,generation=0,controller,busy=false,selection=0,searchTimer,searchAbort,searchGeneration=0,candidates=[],active=-1;
 const frameRanges={daily:'6mo',fourHour:'1mo',fifteenMinute:'5d'};
 const frameLabels={daily:'일봉',fourHour:'4시간봉',fifteenMinute:'15분봉'};
 let scheduleFeeds=[],scheduleFetchedAt=0,schedulePending=false;
 const structureCache=new Map();
 function refreshStructure(){
  if(embedded)return;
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
    $('stock-chart').querySelector('.chart-guide')?.refreshStructure?.(entry.metadata);
  });
 }
 async function refreshSchedule(){
  if(embedded||schedulePending||Date.now()-scheduleFetchedAt<300000)return;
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
 if(params.get('frame')==='4h'){frame='fourHour';range=shownRange=frameRanges[frame];}
 const workspace=initChartWorkspace({select:selectItem,embedded,config});workspace.setCurrent(item);market.value=item.market;news.select(item);const premarketHost=document.createElement('section');premarketHost.id='chart-premarket';premarketHost.className='chart-premarket';premarketHost.hidden=true;document.querySelector('.stock-chart-heading').after(premarketHost);
 const notify=type=>{if(embedded&&parent!==window)parent.postMessage({type,version:1,item:{market:item.market,symbol:item.symbol,name:item.name,currency:item.currency,exchange:item.exchange}},location.origin);};
 function closeSearch(){list.hidden=true;query.setAttribute('aria-expanded','false');query.removeAttribute('aria-activedescendant');active=-1;}
 function showPrice(value){renderExtendedSession(premarketHost,value?.extendedSession||value?.premarket,item.market);const host=$('chart-latest-price'),summary=chartPriceSummary(value);host.replaceChildren();host.className='';host.removeAttribute('title');host.removeAttribute('aria-label');delete host.dataset.direction;if(!summary){host.textContent='—';return;}host.dataset.direction=summary.direction;host.classList.add('chart-price-'+summary.direction);const price=document.createElement('span');price.textContent=num(summary.price,4)+' '+value.currency;const change=document.createElement('span');change.className='chart-price-change';change.textContent=summary.percent==null?'(등락률 미제공)':`(${summary.percent>0?'+':''}${summary.percent.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})}%)`;if(summary.source==='regular-close'){const basis=document.createElement('small');basis.className='chart-price-session';basis.textContent=summary.sessionDate+' · '+(summary.sessionEnd||'')+' 정규장 종가';host.append(basis);}else if(value.regularClose?.status==='unavailable'){const basis=document.createElement('small');basis.className='chart-price-session';basis.textContent='최근 시세 · 정규장 종가 확인 중';host.append(basis);}host.append(price,document.createTextNode(' '),change);host.title=summary.source==='regular-close'?summary.sessionDate+' 정규장 종가 · 전일 종가 대비'+(summary.stale?' · 이전 조회 자료':''):summary.source==='quote'?`시세 ${new Date(summary.priceDate).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})} KST · 제공처 전일 종가 대비${summary.stale?' · 이전 조회 자료':''}`:`${summary.priceDate} 일봉 가격 · 공식 전일 대비 시세 연결 지연`;host.setAttribute('aria-label',host.textContent+' · '+host.title);}
 async function search(){const q=query.value.trim(),g=++searchGeneration;searchAbort?.abort();closeSearch();if(!q)return;searchAbort=new AbortController();$('chart-search-status').textContent='검색 중…';
  try{const u=new URL(config.supabase.url+'/functions/v1/stock-search');u.searchParams.set('q',q);u.searchParams.set('market',market.value);const r=await fetch(u,{headers,signal:searchAbort.signal});if(!r.ok)throw Error();const d=await r.json();if(g!==searchGeneration)return;candidates=Array.isArray(d.items)?d.items:[];list.replaceChildren();for(const[i,s]of candidates.entries()){const b=document.createElement('button');b.type='button';b.id='chart-option-'+i;b.setAttribute('role','option');b.setAttribute('aria-selected','false');b.textContent=`${s.name} · ${s.symbol} · ${marketLabels[s.market]} / ${s.exchange}`;b.onpointerdown=e=>e.preventDefault();b.onclick=()=>selectItem(s);list.append(b);}list.hidden=!candidates.length;query.setAttribute('aria-expanded',String(!!candidates.length));$('chart-search-status').textContent=candidates.length?'시장과 종목코드를 확인한 뒤 후보를 선택하세요.':'검색 결과가 없습니다. 종목명이나 코드를 바꿔 검색해 주세요.';
  }catch(e){if(e.name!=='AbortError'&&g===searchGeneration)$('chart-search-status').textContent='검색 연결이 지연되고 있습니다. 잠시 후 다시 검색해 주세요.';}
 }
 function selectItem(s){workspace.closeSearch?.();analysis.select(s);news.select(s);searchGeneration++;searchAbort?.abort();closeSearch();item=s;notify('chart-compare-selection');workspace.setCurrent(s);workspace.clear();query.value=s.name;market.value=s.market;data=null;$('stock-chart').replaceChildren();showPrice(null);$('chart-source').hidden=true;$('chart-info').textContent='';$('chart-search-status').textContent=`${marketLabels[s.market]} · ${s.symbol} 선택됨`;load();}
 function syncButtons(){
  const period=$('chart-range-select');
  if(period){
   if(!period.querySelector('[value="5d"]')){
    const option=new Option('최근 5거래일','5d');period.prepend(option);
   }
   period.onchange=()=>{range=period.value;frameRanges[frame]=range;viewRevision++;syncButtons();draw();};
   for(const option of period.options){
    const available=frame==='fifteenMinute'?['5d','1mo'].includes(option.value):option.value!=='5d';
    option.hidden=!available;
    option.disabled=!available;
    option.textContent=({'5d':'최근 5거래일','1mo':'1개월','3mo':'3개월','6mo':'6개월','1y':'1년','2y':'2년'})[option.value];
   }
   period.value=range;
  }
  document.querySelectorAll('[data-chart-range]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.chartRange===range)));
  document.querySelectorAll('[data-chart-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.chartMode===mode)));
 }
 function changeFrame(key){
  if(key===frame)return;
  frameRanges[frame]=range;
  frame=key;
  range=frameRanges[frame];
  syncButtons();
  data=null;
  workspace.clear();
  $('stock-chart').replaceChildren(guideView({currency:item.currency,guide:{frames:[]},frameInfo:{reason:'선택한 봉 주기를 불러오고 있습니다.'}},{frame,onFrame:changeFrame,allowFifteenMinute:true}));
  load();
 }
 function plotHeight(host){const viewport=window.visualViewport,limit=(viewport?.height||window.innerHeight)+(viewport?.offsetTop||0),plot=host.querySelector('.guide-plot-scroll svg'),rect=plot?.getBoundingClientRect();if(rect&&(rect.top<0||rect.top>limit))return parseFloat(plot.style.height)||420;const top=rect?.top??($('chart-status').getBoundingClientRect().bottom+8),dock=embedded?80:matchMedia('(max-width:1099px)').matches||document.body.classList.contains('chart-focus')?64:14;return Math.max(220,Math.floor(limit-Math.max(0,top)-dock));}
 function draw(){if(!data)return;if(document.querySelector('.chart-guide[data-interacting]')){pendingDraw=true;return;}pendingDraw=false;const host=$('stock-chart'),focused=document.activeElement,focusKey=focused?.dataset?.guideToggle,structureFocus=focused?.dataset?.structureToggle,details=[...host.querySelectorAll('details')].map(d=>d.open);const view=guideView(data,{frame,range,mode,viewRevision,structure:embedded?null:{metadata:structureCache.get(item.market+':'+item.symbol+':'+item.currency)?.metadata},schedule:chartSchedule(item,...scheduleFeeds),newsEvents:news.events,onNews:(event,anchor)=>news.open(event,anchor),width:host.clientWidth,height:plotHeight(host),dashboardHost:workspace.dashboardHost,notesHost:workspace.notesHost,settingsHost:workspace.settingsHost,navigationHost:workspace.navigationHost,onInteractionEnd:()=>{if(pendingDraw)draw();},onFrame:changeFrame,allowFifteenMinute:true});host.replaceChildren(view);const toolbar=document.querySelector('.chart-controls');toolbar.querySelector('.guide-controls')?.remove();toolbar.prepend(view.querySelector('.guide-controls'));view.querySelectorAll('details').forEach((d,i)=>d.open=!!details[i]);if(structureFocus)document.querySelector('[data-structure-toggle="'+structureFocus+'"]')?.focus({preventScroll:true});if(focusKey)document.querySelector('[data-guide-toggle="'+focusKey+'"]')?.focus({preventScroll:true});requestAnimationFrame(()=>{const plot=host.querySelector('.guide-plot-scroll svg');if(plot&&!document.querySelector('.chart-guide[data-interacting]')&&Math.abs(parseFloat(plot.style.height)-plotHeight(host))>3)draw();});}
 async function load(){void refreshSchedule();refreshStructure();const g=++generation;controller?.abort();controller=new AbortController();busy=true;$('chart-refresh').disabled=true;$('chart-title').textContent=`${item.name} · ${item.symbol}`;$('chart-status').textContent='가격·거래량을 불러오고 있습니다.';
  try{const u=new URL(config.supabase.url+'/functions/v1/stock-chart');for(const[k,v]of Object.entries({market:item.market,symbol:item.symbol,currency:item.currency,exchange:item.exchange,range:frame==='fifteenMinute'?'1mo':range,live:'1',frame}))u.searchParams.set(k,v);const r=await fetch(u,{headers,cache:'no-store',signal:controller.signal});if(!r.ok)throw Error();const d=await r.json();if(g!==generation)return;if(d.symbol!==item.symbol||d.market!==item.market||d.frame!==frame||d.liveVersion!==2||!Array.isArray(d.bars))throw Error();if(data?.quote&&d.quote&&Date.parse(d.quote.asOf)<Date.parse(data.quote.asOf))d.quote={...data.quote,status:'stale'};if(data?.guide?.frames?.length&&(frame==='fifteenMinute'&&d.frameInfo.status==='unavailable'||d.guide?.frames?.length&&Date.parse(d.frameInfo.sourceThrough)<Date.parse(data.frameInfo.sourceThrough))){d.guide=data.guide;d.bars=data.bars;d.frameInfo={...data.frameInfo,status:'stale'};d.reversal=data.reversal;}d.extendedSession=retainExtendedSession(d.extendedSession,data?.extendedSession);d.regularClose=retainRegularClose(d.regularClose||d.extendedSession?.regularClose,data?.regularClose);if(data?.premarket&&['ok','stale'].includes(data.premarket.status)&&(d.premarket?.status!=='ok'||Date.parse(d.premarket.asOf)<Date.parse(data.premarket.asOf)))d.premarket={...data.premarket,status:'stale'};if(d.guide?.supportRulesVersion!==1||d.guide?.pyramidRulesVersion!==2||d.guide.frames?.length!==d.bars.length)d.guide=analyzeStrategy(d.bars.map(p=>({...p,asOf:p.asOf||p.date})),{observedIndicators:frame!=='daily'});data=d;workspace.updateQuote?.(d.quote);news.update(d);shownRange=range;selection=d.bars.length-1;$('chart-status').textContent=d.frameInfo.gaps?d.frameInfo.reason:'';showPrice(d);$('chart-info').textContent=`${marketLabels[d.market]} · ${d.exchange} · ${frameLabels[frame]} · 가격·보조지표 30초마다 함께 조회`;const link=$('chart-source');link.href=d.frameInfo.source;link.hidden=false;$('chart-collected').textContent='조회 '+new Date(d.collectedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' (한국 시간) · 시세 '+(d.quote?.asOf?new Date(d.quote.asOf).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'미제공')+' · '+(d.quote?.delayMinutes===0?'제공처 실시간':d.quote?.delayMinutes>0?d.quote.delayMinutes+'분 지연':'제공처 지연 여부 미제공')+' · 30초마다 조회';draw();
  }catch(e){if(g!==generation||e.name==='AbortError')return;if(data){data={...data,status:'stale'};draw();$('chart-status').textContent='새 자료를 확인하지 못해 표시 중인 종목·기간의 자료를 유지합니다.';}else{$('chart-status').textContent='이 종목의 차트 제공이 지연되거나 지원되지 않습니다. 다시 불러오거나 다른 종목을 선택해 주세요.';$('chart-collected').textContent='';}}
  finally{if(g===generation){busy=false;$('chart-refresh').disabled=false;notify('chart-compare-ready');}}
 }
 $('chart-search-form').addEventListener('chart-search-close',()=>{clearTimeout(searchTimer);searchGeneration++;searchAbort?.abort();closeSearch();});
 query.oninput=()=>{clearTimeout(searchTimer);searchGeneration++;searchAbort?.abort();closeSearch();searchTimer=setTimeout(search,300);};market.onchange=search;
 query.onblur=()=>setTimeout(()=>{if(!$('chart-search-form').contains(document.activeElement))closeSearch();},160);
 query.onkeydown=e=>{
  if(list.hidden)return;
  if(e.key==='Escape'){closeSearch();return;}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();
   const direction=e.key==='ArrowDown'?1:-1;
   active=active<0?(direction>0?0:candidates.length-1):(active+direction+candidates.length)%candidates.length;
   [...list.children].forEach((button,index)=>button.setAttribute('aria-selected',String(index===active)));
   query.setAttribute('aria-activedescendant','chart-option-'+active);
   list.children[active]?.scrollIntoView({block:'nearest'});
  }
  if(e.key==='Enter'){e.preventDefault();if(active>=0)selectItem(candidates[active]);}
 };
 $('chart-search-form').onsubmit=e=>e.preventDefault();$('chart-refresh').onclick=()=>{load();analysis.refresh();};document.querySelectorAll('[data-chart-range]').forEach(b=>b.onclick=()=>{range=b.dataset.chartRange;frameRanges[frame]=range;viewRevision++;syncButtons();draw();});document.querySelectorAll('[data-chart-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.chartMode;syncButtons();draw();});
 let resizeTimer;const resizeChart=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(draw,100);};window.addEventListener('resize',resizeChart);window.visualViewport?.addEventListener('resize',resizeChart);window.addEventListener('scroll',()=>{const rect=$('stock-chart').querySelector('.guide-plot-scroll')?.getBoundingClientRect();if(rect&&rect.top>=0&&rect.top<innerHeight)resizeChart();},{passive:true});syncButtons();analysis.select(item);await load();setInterval(()=>{if(!document.hidden&&!busy)load();},30000);setInterval(()=>{if(!document.hidden)analysis.refresh();},300000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)load();});
}
