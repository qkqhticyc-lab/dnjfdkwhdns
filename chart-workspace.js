import{watchItem,watchKey}from'./watchlist-core.mjs';
import{parseWatchState,visibleWatchItems,mergeWatchStates,addGroupedWatch,removeGroupedWatch,reorderGroupedWatch}from'./watch-groups-core.mjs';
import{readWatchState,updateWatchState,onWatchStateChange}from'./watchlist-store.js';
import{initWatchGroupControls,editWatchItem}from'./watchlist-ui.js';
import {initWatchlistReorder} from './watchlist-reorder.js';
import {initChartStockPicker} from './chart-stock-picker.js';
import {initWatchlistQuotes,watchQuoteText} from './watchlist-quotes.js';
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;},button=(text,run)=>{const b=node('button',text);b.type='button';b.onclick=run;return b;};
export function initChartWorkspace({select,embedded=false,config}){
 if(embedded)return initEmbeddedWorkspace({select});
 const main=document.querySelector('main'),form=document.getElementById('chart-search-form'),chart=document.querySelector('.stock-chart-panel'),intro=document.querySelector('.page-intro');intro?.remove();
 const workspace=node('div',null,'chart-workspace');workspace.id='chart-workspace';main.insertBefore(workspace,form);const sidebar=node('aside',null,'chart-sidebar');workspace.append(sidebar,chart);chart.classList.add('chart-center');
 const panels=new Map(),dock=node('div',null,'chart-mobile-dock'),backdrop=node('div',null,'chart-sheet-backdrop'),media=matchMedia('(max-width:1099px)');let opened=null,previousFocus=null,dragY=null;backdrop.hidden=true;backdrop.onclick=()=>close();
 function panel(key,title,parent){const p=node('section',null,'chart-workspace-panel');p.id='chart-panel-'+key;p.dataset.chartPanel=key;p.setAttribute('aria-label',title);const handle=node('div',null,'chart-sheet-handle');handle.setAttribute('aria-hidden','true');p.append(handle);const heading=node('div',null,'chart-panel-heading');heading.append(node('h2',title),button('×',close));heading.lastChild.setAttribute('aria-label',title+' 닫기');p.append(heading);parent.append(p);panels.set(key,p);
  handle.onpointerdown=e=>{dragY=e.clientY;handle.setPointerCapture(e.pointerId);};handle.onpointerup=e=>{if(dragY==null)return;const d=e.clientY-dragY;dragY=null;if(d>65)close();else if(d< -35)p.dataset.sheetSize='expanded';};
  heading.ondblclick=()=>{p.dataset.sheetSize=p.dataset.sheetSize==='expanded'?'normal':'expanded';};
  const tab=button(key==='watchlist'?'☆ 관심':key==='settings'?'⚙ 설정':'▤ 대시보드',()=>open(key));tab.dataset.workspaceOpen=key;tab.setAttribute('aria-controls',p.id);tab.setAttribute('aria-expanded','false');dock.append(tab);return p;}
 const picker=initChartStockPicker({form,title:document.getElementById('chart-title'),select,marketInstruments:true});
 const watch=panel('watchlist','관심종목',sidebar);const storageNote=node('p','이 브라우저에 저장합니다. 기기·브라우저 이전은 내보내기 파일을 사용하세요.','chart-storage-note');watch.append(storageNote);const status=node('p',null,'chart-watch-status');status.id='chart-watch-status';status.setAttribute('role','status');watch.append(status);const list=node('div',null,'chart-watch-list');list.id='chart-watch-list';watch.append(list);
 const transfer=node('div',null,'chart-watch-transfer'),file=node('input');file.type='file';file.accept='application/json,.json';file.hidden=true;file.id='chart-watch-import';
 let state=parseWatchState(),items=state.items,current=null;try{state=readWatchState();items=state.items;}catch{status.textContent='저장 목록을 읽지 못했습니다. 내보낸 파일이나 브라우저 저장 상태를 확인해 주세요.';}
 if(!status.textContent)status.textContent='드래그 정렬 · 모바일 길게 누르기';
 const groupsHost=node('div');watch.insertBefore(groupsHost,list);initWatchGroupControls(groupsHost,{announce:text=>status.textContent=text});
 const reorder=initWatchlistReorder({list,announce:text=>status.textContent=text,onMove:(key,before)=>mutate(s=>reorderGroupedWatch(s,key,before),'관심종목 순서를 변경했습니다.')});
 const watchQuotes=initWatchlistQuotes(config,(key,quote)=>{
  const pick=[...list.querySelectorAll('[data-watch-select]')].find(button=>button.dataset.watchSelect===key);
  if(pick)showQuote(pick,quote);
 });
 function showQuote(pick,quote){
  const value=pick.querySelector('.chart-watch-change');
  value.textContent=watchQuoteText(quote);
  value.dataset.direction=Number.isFinite(quote?.changePercent)?quote.changePercent>0?'up':quote.changePercent<0?'down':'flat':'unknown';
  value.dataset.stale=String(quote?.status==='stale');
  const time=quote?.asOf?new Date(quote.asOf).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST':'';
  value.title='전일 종가 대비 '+watchQuoteText(quote)+(time?' · 시세 '+time:' · 시세 확인 중')+(quote?.delayMinutes>0?' · '+quote.delayMinutes+'분 지연':'')+(quote?.status==='stale'?' · 이전 조회 자료':'');
  value.setAttribute('aria-label',value.title);
 }
 function mutate(change,message){try{state=updateWatchState(change);items=state.items;render();status.textContent=message||'관심종목 '+items.length+'개 · 이 브라우저에 저장됨';return true;}catch(e){status.textContent=e.message||'브라우저 저장 상태를 확인해 주세요.';return false;}}
 function render(){
  reorder.cancel();
  list.replaceChildren();
  const shown=visibleWatchItems(state);
  if(!shown.length)list.append(node('p',items.length?'이 그룹에 종목이 없습니다. 진입필터에서 추가하거나 다른 그룹의 종목을 옮겨보세요.':'차트의 ☆ 또는 진입필터의 ☆로 종목을 추가하세요.','chart-watch-empty'));
  for(const item of shown){
   const row=node('div',null,'chart-watch-row');
   row.dataset.watchRow=watchKey(item);
   const pick=button(null,()=>{select(item);setCurrent(item);if(media.matches)close();});
   pick.dataset.watchSelect=watchKey(item);
   pick.setAttribute('aria-pressed',String(current&&watchKey(current)===watchKey(item)));
   pick.setAttribute('aria-label',item.name+' · '+item.symbol+' · '+item.market);
   pick.title=pick.getAttribute('aria-label')+' · 드래그 또는 Alt+↑/↓로 순서 변경';
   pick.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
   pick.append(node('span',item.market==='US'?item.symbol:item.name,'chart-watch-name'),node('small',item.market,'chart-watch-market'));
   pick.append(node('span','—','chart-watch-change'));
   showQuote(pick,watchQuotes.get(item));
   const more=button('⋯',()=>editWatchItem(item,text=>status.textContent=text));more.className='chart-watch-edit';more.setAttribute('aria-label',item.name+' 관심종목 그룹 변경');
   const remove=button('×',()=>mutate(s=>removeGroupedWatch(s,watchKey(item))));
   remove.setAttribute('aria-label',item.name+' 관심종목 삭제');
   row.append(pick,more,remove);
   list.append(row);
  }
  updateStar();
  watchQuotes.setItems(shown);
 }
 function exportList(){try{const url=URL.createObjectURL(new Blob([JSON.stringify(readWatchState(),null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='investment-watchlist.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){status.textContent=e.message;}}
 transfer.append(button('내보내기',exportList),button('가져오기',()=>file.click()),file);watch.append(transfer);
 file.onchange=async()=>{try{const f=file.files?.[0];if(!f)return;if(f.size>256000)throw Error('파일이 너무 큽니다.');const incoming=parseWatchState(await f.text());mutate(s=>mergeWatchStates(s,incoming),'관심종목과 그룹을 가져왔습니다.');}catch(e){status.textContent='가져오기 실패: '+(e instanceof SyntaxError?'파일 형식을 확인해 주세요.':e.message||'파일을 확인해 주세요.');}finally{file.value='';}};
 const settings=panel('settings','차트 설정',sidebar),display=node('div',null,'chart-display-settings'),navigation=node('div',null,'chart-navigation-settings');display.id='chart-display-settings';navigation.id='chart-navigation-settings';const actions=document.querySelector('.chart-controls>[aria-label="차트 표현"]');actions.append(document.getElementById('chart-news-menu'));settings.append(actions,display,navigation);
 const period=node('select');period.id='chart-range-select';period.className='chart-period-select';period.setAttribute('aria-label','차트 표시 기간');for(const[value,label]of[['1mo','1개월'],['3mo','3개월'],['6mo','6개월'],['1y','1년'],['2y','2년']]){const o=node('option',label);o.value=value;period.append(o);}period.value='6mo';period.onchange=()=>document.querySelector('[data-chart-range="'+period.value+'"]').click();document.querySelector('.chart-controls').append(period);
 const expand=button('⛶',()=>toggleFocus());expand.id='chart-expand';expand.setAttribute('aria-pressed','false');expand.setAttribute('aria-label','차트 전체화면으로 크게 보기');expand.title='차트 전체화면';const toolbar=document.querySelector('.chart-controls');toolbar.append(expand,document.getElementById('chart-refresh'));let ownedFullscreen=false,savedScroll=0;
 function focusMode(active){close(false);if(active)savedScroll=window.scrollY;document.body.classList.toggle('chart-focus',active);expand.textContent=active?'✕':'⛶';expand.title=active?'전체화면 종료':'차트 전체화면';expand.setAttribute('aria-pressed',String(active));expand.setAttribute('aria-label',active?'차트 전체화면 종료':'차트 전체화면으로 크게 보기');window.dispatchEvent(new Event('resize'));if(!active)requestAnimationFrame(()=>{window.scrollTo(0,savedScroll);expand.focus({preventScroll:true});});}
 async function toggleFocus(){if(document.body.classList.contains('chart-focus')){focusMode(false);if(ownedFullscreen&&document.fullscreenElement){ownedFullscreen=false;try{await document.exitFullscreen();}catch{}}return;}focusMode(true);if(!document.fullscreenElement&&document.documentElement.requestFullscreen)try{await document.documentElement.requestFullscreen();ownedFullscreen=true;}catch{}}
 document.addEventListener('fullscreenchange',()=>{if(ownedFullscreen&&!document.fullscreenElement){ownedFullscreen=false;focusMode(false);}});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!opened&&!document.getElementById('chart-stock-search')?.open&&document.body.classList.contains('chart-focus')){e.preventDefault();toggleFocus();}});
 const docs=node('details',null,'chart-source-details');docs.append(node('summary','시세 기준·출처·조작법'),document.querySelector('.chart-footnote'));settings.append(docs);
 const dashboardPanel=panel('dashboard','신호 · 매매 대시보드',workspace),dashboard=node('div');dashboard.id='chart-dashboard';dashboardPanel.append(dashboard);const notes=node('div');notes.id='chart-dashboard-notes';dashboardPanel.append(notes);
 const star=button('☆',()=>{if(!current)return;mutate(s=>s.items.some(i=>watchKey(i)===watchKey(current))?removeGroupedWatch(s,watchKey(current)):addGroupedWatch(s,current));});star.id='chart-watch-toggle';star.setAttribute('aria-label','현재 종목 관심종목 추가');document.querySelector('.stock-chart-heading>div').append(star);
 function updateStar(){const saved=current&&items.some(i=>watchKey(i)===watchKey(current));star.hidden=!current;star.textContent=saved?'★':'☆';star.setAttribute('aria-pressed',String(!!saved));star.setAttribute('aria-label',saved?'현재 종목 관심종목 해제':'현재 종목 관심종목 추가');}
 function setCurrent(i){current=i?watchItem(i):null;if(i)picker.remember(i);render();}
 function close(restoreFocus=true){const wasOpen=!!opened;for(const p of panels.values()){p.removeAttribute('data-open');p.removeAttribute('role');p.removeAttribute('aria-modal');}for(const b of dock.children)b.setAttribute('aria-expanded','false');opened=null;backdrop.hidden=true;document.body.classList.remove('chart-sheet-open');if(wasOpen&&restoreFocus!==false&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});}
 function open(key){close(false);if(!media.matches&&!document.body.classList.contains('chart-focus'))return;previousFocus=document.activeElement;const p=panels.get(key);opened=p;p.dataset.open='true';p.dataset.sheetSize='normal';p.setAttribute('role','dialog');p.setAttribute('aria-modal','true');dock.querySelector('[data-workspace-open='+key+']').setAttribute('aria-expanded','true');backdrop.hidden=false;document.body.classList.add('chart-sheet-open');p.querySelector('button,input,select')?.focus({preventScroll:true});}
 document.addEventListener('keydown',e=>{if(!opened||document.querySelector('.watch-item-dialog[open]'))return;if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const focus=[...opened.querySelectorAll('button,input,select,summary,a[href]')].filter(n=>!n.disabled&&n.getClientRects().length),first=focus[0],last=focus.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});media.addEventListener('change',()=>close());document.body.append(backdrop,dock);render();
 onWatchStateChange(()=>{try{state=readWatchState();items=state.items;render();}catch(e){status.textContent=e.message;}});
 return {updateQuote:watchQuotes.update,setCurrent,closeSearch:picker.close,openMarkets:picker.openMarkets,clear(){dashboard.replaceChildren();notes.replaceChildren();display.replaceChildren();navigation.replaceChildren();document.querySelector('.chart-controls>.guide-controls')?.remove();},dashboardHost:dashboard,notesHost:notes,settingsHost:display,navigationHost:navigation,open};
}
function initEmbeddedWorkspace({select}){
 document.body.classList.add('chart-embedded');document.querySelector('header')?.remove();document.querySelector('footer')?.remove();document.querySelector('.page-intro')?.remove();document.querySelector('.chart-analysis-section')?.remove();
 const picker=initChartStockPicker({form:document.getElementById('chart-search-form'),title:document.getElementById('chart-title'),select});
 const controls=document.querySelector('.chart-controls'),settings=document.createElement('details'),summary=document.createElement('summary'),display=document.createElement('div'),navigation=document.createElement('div'),dashboard=document.createElement('div'),notes=document.createElement('div');
 settings.className='chart-embedded-settings';summary.textContent='표시 설정';const popup=document.createElement('div'),refresh=document.getElementById('chart-refresh'),modes=controls.querySelector('[aria-label="차트 표현"]');refresh.remove();modes.append(document.getElementById('chart-news-menu'));popup.append(modes,display,navigation);settings.append(summary,popup);controls.after(settings);navigation.className='chart-embedded-navigation';
 const period=document.createElement('select');period.id='chart-range-select';period.setAttribute('aria-label','차트 표시 기간');for(const[value,label]of[['1mo','1개월'],['3mo','3개월'],['6mo','6개월'],['1y','1년'],['2y','2년']]){const o=document.createElement('option');o.value=value;o.textContent=label;period.append(o);}period.value='6mo';period.onchange=()=>document.querySelector('[data-chart-range="'+period.value+'"]').click();controls.append(period,refresh);
 document.getElementById('chart-market').value=new URLSearchParams(location.search).get('market')||'KR';
 return{setCurrent:picker.remember,closeSearch:picker.close,clear(){dashboard.replaceChildren();notes.replaceChildren();display.replaceChildren();navigation.replaceChildren();controls.querySelector('.guide-controls')?.remove();},dashboardHost:dashboard,notesHost:notes,settingsHost:display,navigationHost:navigation};
}
