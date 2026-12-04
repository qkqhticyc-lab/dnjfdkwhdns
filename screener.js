import{initScreenerV2}from'./screener-v2-ui.js';import{initEnhancedStudy}from'./enhanced-study.js';import{initScreenWatchlist}from'./watchlist-ui.js';
import{entryLocation,matchesLocation}from'./screener-location.mjs';import{rankScreenItem}from'./screener-rank.mjs';import{screenMarketDates,screenMarketDateText}from'./screener-freshness.mjs';import{screenerReferences,screenRefreshText}from'./scan-watchdog-core.mjs';import{SECTORS,sectorMatch}from'./sector-core.mjs';import{ENTRY_GROUPS,migrateEntryGroup,filterGroupedScreen}from'./screener-groups.mjs';
import {filterTrackedSignals} from './screen-tracking-core.mjs';
import {trackingHeaders,trackingRow} from './screen-tracking-ui.js';
import {FOUR_HOUR_MARKETS,validFourHourSnapshot,fourHourBasis,joinFourHourRows,formatScreenerTime} from './screener-fourhour.mjs';
import {localDate} from './quotes-core.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;},candidateLocation={code:'unknown',label:'확인 전 후보',reason:'반등 확인 전 관찰 후보입니다. 확정 진입 신호가 아닙니다.'};
export async function initScreener(config={}){
 let data,sectorData,earningsData,freshness,shown=50,excluded=[],checking=false;const $=id=>document.getElementById(id),params=new URLSearchParams(location.search);
 try{excluded=JSON.parse(localStorage.getItem('screen-excluded-v1')||'[]');if(!Array.isArray(excluded))excluded=[];}catch{}
 $('screen-candidate-cards')?.remove();$('screen-candidate-note').hidden=true;
 const select=$('screen-entry-type');let stored;try{stored=localStorage.getItem('screen-entry-type');}catch{}const initial=params.get('group')||params.get('type')||stored||select.value;select.replaceChildren();for(const[value,label]of Object.entries(ENTRY_GROUPS)){const option=el('option',label);option.value=value;select.append(option);}select.value=migrateEntryGroup(initial);try{localStorage.setItem('screen-entry-type',select.value);}catch{}
 const watchHost=el('div');watchHost.id='screen-watch-tools';$('screen-excluded').before(watchHost);const watchActions=initScreenWatchlist(watchHost),v2=initScreenerV2({before:$('screen-filter-anchor'),onChange:()=>{shown=50;draw();}});initEnhancedStudy({settings:()=>v2.settings()});
 let mode='entry',tracking,trackingPending,trackingError=false,frame=params.get('frame')==='4h'?'4h':'1d';
 let fourHourPending,fourHourChecked=false;
 const fourHourSnapshots={};
 const modeControls=el('div');modeControls.className='screen-tracking-switch';modeControls.setAttribute('role','group');modeControls.setAttribute('aria-label','선별 결과 보기');
 document.querySelector('.v2-presets').after(modeControls);
 const trackingBasis=el('p');trackingBasis.className='screen-info';trackingBasis.id='screen-tracking-basis';trackingBasis.hidden=true;
 $('screen-count').after(trackingBasis);
 const entryEmpty=$('screen-empty').textContent;
 const datesForMode={};
 const savePeriod=()=>['screen-state','screen-age'].map(id=>$(id).value);
 function switchMode(next){
  if(mode===next)return;
  const [state,age]=savePeriod();datesForMode[mode]=[state,age];
  mode=next;shown=50;
  document.body.classList.toggle('screen-tracking-mode',mode==='tracking');
  trackingBasis.hidden=mode!=='tracking';
  const [nextState,nextAge]=datesForMode[mode]||(mode==='tracking'?[state==='active'?'all':state,age==='3'?'all':age]:[state,age]);
  ['screen-state','screen-age'].forEach((id,i)=>{$(id).value=i?nextAge:nextState;$(id).dispatchEvent(new Event('input'));});
  for(const button of modeControls.children)button.setAttribute('aria-pressed',String(button.dataset.screenMode===mode));
  const options=$('screen-sort').options;
  for(const [value,entry,track] of [['priority','우선순위 높은순','최초 선별 최근순'],['change','등락률 높은순','신호 수익률 높은순']]){
   const option=[...options].find(option=>option.value===value);if(option)option.textContent=mode==='tracking'?track:entry;
  }
  if(mode==='tracking'){loadTracking();draw();}else draw();
 }
 for(const [id,label] of [['entry','신규 진입'],['tracking','신호 추적']]){
  const button=el('button',label);button.type='button';button.dataset.screenMode=id;button.setAttribute('aria-pressed',String(id===mode));button.onclick=()=>switchMode(id);modeControls.append(button);
 }
 const frameControls=el('div');frameControls.className='screen-chip-row';frameControls.setAttribute('role','group');frameControls.setAttribute('aria-label','신호 봉 주기');
 frameControls.append(el('span','신호 봉 주기'));$('screen-quick').append(frameControls);
 for(const [id,label] of [['1d','일봉'],['4h','4시간봉']]){
  const button=el('button',label);button.type='button';button.dataset.screenFrame=id;
  button.setAttribute('aria-pressed',String(frame===id));
  button.onclick=()=>{if(frame===id)return;frame=id;shown=50;
   for(const b of frameControls.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button));
   if(frame==='4h')loadFourHour();draw();
  };
  frameControls.append(button);
 }
 const exclude=p=>{
  excluded=[...new Set([...excluded,p.market+':'+p.symbol])];
  try{localStorage.setItem('screen-excluded-v1',JSON.stringify(excluded));}catch{}
  draw();
 };
 async function loadTracking(){
  if(trackingPending)return trackingPending;
  trackingError=false;
  trackingPending=(async()=>{
   try{
    const response=await fetch('./data/screen-tracking.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error();
    const next=await response.json();
    if(next.schemaVersion!==1||!Array.isArray(next.rows))throw Error();
    tracking=next;
   }catch{trackingError=true;}
   finally{trackingPending=null;if(mode==='tracking')draw();}
  })();
  return trackingPending;
 }
 async function loadFourHour(){
  if(fourHourPending)return fourHourPending;
  fourHourPending=Promise.all(Object.keys(FOUR_HOUR_MARKETS).map(async market=>{
   try{
    const response=await fetch('./data/screener-4h-'+market+'.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)return;
    const next=await response.json(),prior=fourHourSnapshots[market];
    if(validFourHourSnapshot(next,market)&&(!prior||next.collectedAt>=prior.collectedAt))fourHourSnapshots[market]=next;
   }catch{}
  })).finally(()=>{fourHourChecked=true;fourHourPending=null;if(mode==='entry'&&frame==='4h')draw();});
  return fourHourPending;
 }
 function drawTracking(){
  const stockByKey=new Map((data?.items||[]).map(stock=>[stock.market+':'+stock.symbol,stock]));
  const states=filterTrackedSignals(tracking?.rows||[],{preset:v2.settings().preset,market:$('screen-market').value,
   group:$('screen-entry-type').value,state:$('screen-state').value,age:$('screen-age').value,
   query:$('screen-query').value.trim(),excluded});
  const rows=states.filter(row=>{
   const stock=stockByKey.get(row.key)||{sector:{id:row.metrics?.sector}};
   return sectorMatch(stock,$('screen-sector').value,$('screen-industry').value)
    &&($('screen-trend').value==='ALL'||stock.trend===$('screen-trend').value);
  });
  const sort=$('screen-sort').value,field={change:'returnPct',volume:'volumeRatio',average:'averageTurnover',median:'medianTurnover',rsi:'rsi'}[sort];
  const value=row=>sort==='change'?row.observation?.[field]:row.metrics?.[field];
  rows.sort((a,b)=>(field?(value(b)??-Infinity)-(value(a)??-Infinity):sort==='signal'?b.signal.date.localeCompare(a.signal.date):0)
   ||b.firstPublishedAt.localeCompare(a.firstPublishedAt)||a.key.localeCompare(b.key));
  document.body.classList.add('screen-enhanced-mode');
  $('screen-table-head').replaceChildren(...trackingHeaders.map(label=>{const th=el('th',label);th.scope='col';return th;}));
  $('screen-body').replaceChildren(...rows.slice(0,shown).map(row=>trackingRow(row,stockByKey.get(row.key),watchActions,exclude)));
  $('screen-excluded').textContent='직접 제외 '+excluded.length+'종목 · 이 브라우저에 저장';
  $('screen-count').textContent=tracking?'추적 결과 '+rows.length+'개 신호 · 최근 90일 최초 게시 기록':'실제 선별 기록 확인 중';
  trackingBasis.textContent='신호가 대비 최신 마감 수익률과 신호 다음 봉부터 확인된 최고가를 표시합니다. TP·손절은 고가·저가의 고정 가격 접촉 기준이며 같은 봉의 순서는 미확인입니다.';
  $('screen-warning').textContent=trackingError||tracking?.status==='stale'||tracking?.status==='unavailable'?'실제 선별 기록의 갱신이 지연되었습니다. 확인된 기록만 표시합니다.':'';
  $('screen-empty').textContent=!trackingPending&&(!tracking||tracking.status==='unavailable')?'실제 선별 기록을 아직 확인하지 못했습니다.':'선택한 조건의 실제 선별 기록이 없습니다.';
  $('screen-empty').hidden=!!rows.length||!!trackingPending;
  $('screen-more').hidden=shown>=rows.length;
 }
 for(const[id,label]of Object.entries(SECTORS)){const o=el('option',label);o.value=id;$('screen-sector').append(o);}
 function syncIndustries(){if(!data)return;const host=$('screen-industry'),value=host.value,market=$('screen-market').value,sector=$('screen-sector').value,names=[...new Set(data.items.filter(p=>(market==='ALL'||p.market===market)&&sectorMatch(p,sector)).map(p=>p.sector?.industry).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));host.replaceChildren();const all=el('option','전체 업종');all.value='ALL';host.append(all);for(const name of names){const o=el('option',name);o.value=name;host.append(o);}host.value=names.includes(value)?value:'ALL';}
 $('screen-sector').addEventListener('input',()=>{$('screen-industry').value='ALL';syncIndustries();});$('screen-market').addEventListener('input',()=>{$('screen-industry').value='ALL';syncIndustries();});
 const quickRows=new Map();for(const id of['screen-market','screen-age','screen-state','screen-entry-type','screen-location']){
  const source=$(id),group=el('div');group.className='screen-chip-row';if(id==='screen-entry-type')group.classList.add('screen-entry-types');if(id==='screen-location')group.classList.add('screen-location-options');group.append(el('span',source.parentElement.firstChild.textContent));
  for(const option of source.options){const b=el('button',option.textContent);b.type='button';b.dataset.value=option.value;b.dataset.label=option.textContent;b.setAttribute('aria-pressed',String(source.value===option.value));b.onclick=()=>{source.value=option.value;source.dispatchEvent(new Event('input'));};group.append(b);}source.addEventListener('input',()=>{for(const b of group.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.value===source.value));});$('screen-quick').append(group);quickRows.set(id,group);source.parentElement.classList.add('screen-quick-select');
 }
 const controls=['screen-location','screen-min-score','screen-max-gap','screen-sector','screen-industry','screen-entry-type','screen-market','screen-query','screen-age','screen-state','screen-trend','screen-sort'];
 function draw(){
  frameControls.hidden=mode==='tracking';
  if(mode==='tracking'){drawTracking();return;}
  if(!data)return;
  const intraday=frame==='4h',basis=intraday?fourHourBasis(fourHourSnapshots):[];
  const activeBasis=basis.filter(row=>$('screen-market').value==='ALL'||$('screen-market').value===row.market);
  const latest={};
  if(intraday){for(const p of basis)if(p.latest)latest[p.market]=p.latest;}
  else{for(const p of data.items)if(p.status==='ok'&&p.asOf>(latest[p.market]||''))latest[p.market]=p.asOf;for(const p of data.marketDates||[])if(p.reference>(latest[p.market]||''))latest[p.market]=p.reference;}
  const opts={group:$('screen-entry-type').value,market:$('screen-market').value,query:$('screen-query').value.trim(),age:$('screen-age').value,state:$('screen-state').value,trend:$('screen-trend').value,excludeSpecial:true,excluded},
   dataset=intraday?joinFourHourRows(data.items,fourHourSnapshots):data.items,
   source=dataset.filter(p=>sectorMatch(p,$('screen-sector').value,$('screen-industry').value)).map(p=>intraday||data.candidateRulesVersion===2?p:{...p,candidate:null});
  let rows=filterGroupedScreen(source,opts).map(p=>({...p,priority:p.screenSubject==='candidate'?null:rankScreenItem(p),location:p.screenSubject==='candidate'?candidateLocation:entryLocation(p,{latestDate:latest[p.market]}),screenAlternatives:p.screenAlternatives?.map(a=>({...a,priority:null,location:candidateLocation}))}));
  const rankFilters={minScore:+$('screen-min-score').value,maxGap:+$('screen-max-gap').value};v2.enabled(opts.market);rows=v2.apply(rows,latest,{rankFilters,collectedAt:intraday?null:data.collectedAt});const choice=$('screen-location').value,counts={all:rows.length,nearby:0};for(const p of rows){counts[p.location.code]=(counts[p.location.code]||0)+1;if(matchesLocation(p.location,'nearby'))counts.nearby++;}for(const b of quickRows.get('screen-location').querySelectorAll('button'))b.textContent=b.dataset.label+' '+(counts[b.dataset.value]||0);rows=rows.filter(p=>matchesLocation(p.location,choice));
  const label=id=>$(id).selectedOptions?.[0]?.textContent||'',summary=(intraday?'4시간봉':'일봉')+' · '+['screen-market','screen-age','screen-entry-type','screen-state','screen-sector','screen-industry','screen-trend','screen-location','screen-sort'].map(label).join(' · ')+' · V1 최소 '+$('screen-min-score').value+'점 · 공통 최대 이격 '+($('screen-max-gap').value==='0'?'제한 없음':$('screen-max-gap').value+'%')+(opts.query?' · 검색어 '+opts.query:'');v2.report({baseSummary:summary,finalRows:rows,locationChoice:choice});
  const ref=p=>p.screenSubject==='candidate'?p.candidate:p.signal,sort=$('screen-sort').value;rows.sort((a,b)=>sort==='priority'?(b.priority?.score??-1)-(a.priority?.score??-1)||(ref(a)?.age??9999)-(ref(b)?.age??9999):sort==='volume'?(b.volumeRatio??-1)-(a.volumeRatio??-1):['average','median'].includes(sort)?(b.liquidity?.[sort]??-1)-(a.liquidity?.[sort]??-1):sort==='rsi'?(b.rsi??-1)-(a.rsi??-1):sort==='change'?b.changePercent-a.changePercent:(ref(a)?.age??9999)-(ref(b)?.age??9999)||b.asOf.localeCompare(a.asOf));
  document.body.classList.remove('screen-candidate-mode');document.body.classList.add('screen-enhanced-mode');$('screen-table-head').replaceChildren(...v2.headers.map(t=>{const th=el('th',t);th.scope='col';return th;}));$('screen-body').replaceChildren();$('screen-empty').textContent=entryEmpty;for(const p of rows.slice(0,shown))$('screen-body').append(v2.row(p,watchActions,exclude));
  const hasFourHour=activeBasis.some(p=>p.latest);
  const waiting=intraday&&!fourHourChecked&&!hasFourHour;
  $('screen-excluded').textContent='직접 제외 '+excluded.length+'종목 · 이 브라우저에 저장';
  $('screen-count').textContent=intraday
   ? hasFourHour?'최근 마감 4시간봉 '+activeBasis.reduce((n,p)=>n+p.current,0).toLocaleString()+'종목 확인 · 필터 결과 '+rows.length+'종목':waiting?'4시간봉 자료 확인 중':'선택한 시장의 4시간봉 자료 미제공'
   : '정상 분석 '+data.items.filter(p=>p.status==='ok').length+' / 대상 '+data.items.length+'종목 · 필터 결과 '+rows.length+'종목';
  if(intraday&&!hasFourHour)$('screen-empty').textContent=waiting?'4시간봉 자료를 불러오고 있습니다.':'4시간봉 검사를 마친 자료가 아직 없습니다.';
  $('screen-empty').hidden=rows.length>0;$('screen-more').hidden=shown>=rows.length;
  $('screen-location-basis').textContent=intraday
   ? '정규장 마감 4시간봉 · 장 끝 단축봉 포함 · 시총·평균 거래대금·20일 RS·업종 강도는 일봉 기준 · 신호 추적과 검증 통계는 일봉 기준'
   : '마감 일봉 기반 · 실시간 진입 가능 판단이 아닙니다. 반등 후보는 확인 전 상태로 구분합니다.';
  const classified=data.items.filter(p=>p.sector?.id&&p.sector.id!=='unknown').length;$('screen-sector-status').textContent='업종 분류 '+classified.toLocaleString()+' / '+data.items.length.toLocaleString()+'종목 · 미분류는 미확인으로 표시';$('screen-updated').textContent='검사 시작 '+new Date(data.collectedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST'+(data.completedAt?' · 완료 '+new Date(data.completedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST':'')+' · 진행 봉 제외';
  let dates=$('screen-market-updated');if(!dates){dates=el('p');dates.id='screen-market-updated';dates.className='screen-info';$('screen-updated').after(dates);}const observed=screenMarketDates(data.items,screenerReferences(data.marketDates,freshness));dates.textContent='시장별 최근 분석일 · '+screenMarketDateText(observed);
  let refresh=$('screen-refresh-state');if(!refresh){refresh=el('p');refresh.id='screen-refresh-state';refresh.className='screen-info';dates.after(refresh);}refresh.textContent=screenRefreshText(observed,freshness,data.refresh);refresh.hidden=!refresh.textContent;
  $('screen-coverage').textContent='전체 목록 수집: '+data.coverage.map(p=>p.label+' '+p.requested.toLocaleString()+'개'+(p.status!=='ok'?' (수집 지연)':'')).join(' / ');const failures=data.items.filter(p=>p.status!=='ok').length;$('screen-warning').textContent=(Date.now()-Date.parse(data.collectedAt)>30*3600000?'전체 수집이 30시간 이상 지연됐습니다. ':'')+(failures?failures+'종목은 조회 지연·자료 부족으로 제외했습니다. ':'');
  if(intraday){
   $('screen-coverage').textContent='4시간봉 수집 대상 · 일봉 거래대금 등 선별 방식의 기본 유동성 조건을 만족한 종목';
   $('screen-updated').textContent=hasFourHour?'최근 4시간봉 검사 완료 · '+activeBasis.filter(p=>p.collectedAt).map(p=>p.label+' '+formatScreenerTime(p.collectedAt,'4h')).join(' / ')+' KST':'';
   dates.textContent='시장별 최근 마감 4시간봉 · '+activeBasis.map(p=>p.label+' '+(p.latest?formatScreenerTime(p.latest,'4h')+' ('+p.current.toLocaleString()+'/'+p.requested.toLocaleString()+'종목)':'자료 미제공')).join(' / ')+' · 한국 시간';
   const lag=activeBasis.filter(p=>p.latest&&localDate(Date.parse(p.latest)/1000,FOUR_HOUR_MARKETS[p.market].timezone)<observed.find(o=>o.market===p.market)?.latest);
   refresh.textContent=lag.length?lag.map(p=>p.label).join('·')+'의 4시간봉 수집이 최근 일봉 날짜보다 늦습니다.':'';
   refresh.hidden=!refresh.textContent;
   const missing=activeBasis.reduce((n,p)=>n+(p.requested??0)-p.current,0);
   $('screen-warning').textContent=(missing?missing.toLocaleString()+'종목은 최신 4시간봉 부족·조회 지연으로 제외했습니다. ':'')+(activeBasis.some(p=>p.market==='KR')?'국내 4시간봉은 제공처 정규장 자료가 통상 15:00까지 집계됩니다.':'');
  }
 }
 async function load(){try{
  $('screen-refresh').disabled=true;const requests=['screener','sectors','earnings','screener-profiles','filter-releases'].map(async id=>{try{const r=await fetch('./data/'+id+'.json',{cache:'no-store',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error();return await r.json();}catch{return null;}}),[next,sectors,earnings,profiles,releases]=await Promise.all(requests);
  if(next?.schemaVersion!==1||next.rulesVersion!=='independent-v3'||!Array.isArray(next.items))throw Error();if(sectors?.schemaVersion===1&&Array.isArray(sectors.items)&&(!sectorData||sectors.collectedAt>=sectorData.collectedAt))sectorData=sectors;if(earnings?.schemaVersion===1)earningsData=earnings;const sectorsBy=new Map((sectorData?.items||[]).map(p=>[p.key,p])),profilesBy=new Map((profiles?.items||[]).map(p=>[p.market+':'+p.symbol,p]));if(!data||next.collectedAt>=data.collectedAt)data={...next,items:next.items.map(p=>({...p,sector:sectorsBy.get(p.market+':'+p.symbol)||{id:'unknown',industry:null},profile:profilesBy.get(p.market+':'+p.symbol)||null}))};v2.update(data,sectorData,earningsData);v2.updateRelease(releases);syncIndustries();draw();
  if(!releases?.releases?.some(p=>p.filterVersion===4&&p.firstPublishedAt))fetch('https://raw.githubusercontent.com/qkqhticyc-lab/dnjfdkwhdns/main/data/filter-releases.json',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).then(r=>{if(r)v2.updateRelease(r);}).catch(()=>{});
 }catch{$('screen-warning').textContent='검색 자료를 불러오지 못했습니다. 이전 결과가 있으면 유지합니다.';}finally{$('screen-refresh').disabled=false;}}
 async function checkFreshness(){if(!config.supabase?.url||checking)return;checking=true;try{const r=await fetch(config.supabase.url+'/functions/v1/screener-watchdog',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const d=await r.json();if(d.schemaVersion===1&&Array.isArray(d.dates)&&(!freshness||d.checkedAt>=freshness.checkedAt)){freshness=d;draw();}}catch{}finally{checking=false;}}
 $('screen-entry-type').addEventListener('input',()=>{try{localStorage.setItem('screen-entry-type',$('screen-entry-type').value);}catch{}});$('screen-location').addEventListener('input',()=>{if($('screen-location').value!=='all'){$('screen-state').value='all';for(const b of quickRows.get('screen-state').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.value==='all'));}});
 $('screen-reset-excluded').onclick=()=>{excluded=[];try{localStorage.removeItem('screen-excluded-v1');}catch{}draw();};for(const id of controls)$(id)?.addEventListener('input',()=>{shown=50;draw();});$('screen-more').onclick=()=>{shown+=50;draw();};const refresh=()=>Promise.allSettled([load(),checkFreshness(),...(mode==='tracking'?[loadTracking()]:frame==='4h'?[loadFourHour()]:[])]);$('screen-refresh').onclick=refresh;
 if(params.get('view')==='rebound'){$('screen-entry-type').value='rebounds';$('screen-age').value='all';$('screen-state').value='all';for(const id of['screen-entry-type','screen-age','screen-state'])$(id).dispatchEvent(new Event('input'));}if(['KR','US','JP'].includes(params.get('market'))){$('screen-market').value=params.get('market');$('screen-market').dispatchEvent(new Event('input'));}
 await refresh();setInterval(()=>{if(!document.hidden){load();if(mode==='tracking')loadTracking();else if(frame==='4h')loadFourHour();}},300000);setInterval(()=>{if(!document.hidden)checkFreshness();},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
}
