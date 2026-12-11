import {guideView} from './chart-guide.js';
import {SHORT_FRAMES} from './intraday-feed.mjs';
import {seriesTime} from './chart-intraday.js';
import {auctionComparison,auctionOverview} from './chart-auction.js';
import {chartAxisPrices} from './chart-price.mjs';
import {showsExtendedCandles} from './chart-extended-candles.js';

export const matrixOrder=['oneHour','thirtyMinute','fifteenMinute','fiveMinute'];
const preferences='chart-matrix-sync-v1';
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
const button=(label,run)=>{const node=el('button',label);node.type='button';node.onclick=run;return node;};

export function chartMatrix(host,{fullscreen,onInteractionEnd}){
  let syncTime=false,syncCursor=true;
  try{const saved=JSON.parse(localStorage.getItem(preferences));syncTime=saved?.time===true;syncCursor=saved?.cursor!==false;}catch{}
  let active=matrixOrder[0],expanded=null,lastCursor=null,cursorSource,requested=null,windowTask,options,lastFlags,lastSession,currentData=[];
  const cells=new Map(),shell=el('section',null,'chart-matrix-shell');
  shell.setAttribute('aria-label','다중 시간봉');
  const toolbar=el('div',null,'matrix-toolbar'),sessionToolbar=el('div',null,'matrix-session-toolbar'),grid=el('div',null,'chart-matrix');
  const tools=[
    ['back','← 과거'],['forward','최근 →'],['zoom-in','시간 +'],['zoom-out','시간 −'],
    ['latest','최신 위치'],['auto-price','가격축 자동']
  ];
  for(const [key,label] of tools){
    const tool=button(label,()=>cells.get(active)?.view?.navigate(key));tool.dataset.matrixAction=key;
    toolbar.append(tool);
  }
  const save=()=>{try{localStorage.setItem(preferences,JSON.stringify({time:syncTime,cursor:syncCursor}));}catch{}};
  const timeButton=button('시간 동기화',()=>{
    syncTime=!syncTime;timeButton.setAttribute('aria-pressed',String(syncTime));save();
    if(syncTime)publishWindow(active,cells.get(active)?.view?.timeWindow());
    else{requested=null;for(const cell of cells.values())cell.view?.detachTimeWindow();}
  });
  const cursorButton=button('십자선 동기화',()=>{
    syncCursor=!syncCursor;cursorButton.setAttribute('aria-pressed',String(syncCursor));save();
    if(!syncCursor)for(const [key,cell] of cells)if(key!==active)cell.view?.setCursor(null);
  });
  timeButton.setAttribute('aria-pressed',String(syncTime));cursorButton.setAttribute('aria-pressed',String(syncCursor));
  const status=el('p',null,'matrix-status');status.setAttribute('aria-live','polite');
  const full=button('전체화면',fullscreen);full.dataset.matrixFullscreen='';
  const analysis=button('시간봉 요약·검증',()=>openDetails(auctionOverview(currentData),auctionComparison(currentData)));
  toolbar.append(timeButton,cursorButton,full,analysis);
  sessionToolbar.hidden=true;shell.append(sessionToolbar,toolbar,status,grid);host.replaceChildren(shell);

  function openDetails(...content){
    const dialog=el('dialog',null,'chart-structure-dialog'),heading=el('h3','다중 시간봉 분석');
    const close=button('닫기',()=>dialog.close());dialog.setAttribute('aria-label','다중 시간봉 분석');
    dialog.append(heading,close,...content);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
  }
  function updateHeader(key){
    const cell=cells.get(key);if(!cell?.data)return;
    const {alignment,structure,event,signal,outside}=cell.headerData||{};
    cell.description.textContent=outside?'선택 구간의 이력 없음':
      [alignment&&'이평: '+alignment,structure&&'구조: '+structure,event?.brief||signal].filter(Boolean).join(' | ');
    cell.description.title=cell.description.textContent;
  }
  function select(key){
    active=key;for(const [k,cell] of cells)cell.card.dataset.active=String(k===key);
  }
  function toggle(key){
    expanded=expanded===key?null:key;select(key);
    grid.dataset.expanded=String(Boolean(expanded));
    for(const [k,cell] of cells){
      cell.card.hidden=Boolean(expanded&&expanded!==k);
      cell.zoom.textContent=expanded===k?'복귀':'확대';cell.zoom.setAttribute('aria-pressed',String(expanded===k));
      cell.zoom.setAttribute('aria-label',SHORT_FRAMES[k].label+(expanded===k?' 축소':' 확대'));
    }
  }
  function publishWindow(key,range){
    if(!syncTime||!range||!Number.isFinite(range.from)||!(range.to>range.from))return;
    requested={key,range};cancelAnimationFrame(windowTask);
    windowTask=requestAnimationFrame(()=>{
      if(syncTime&&requested?.range===range)for(const [k,cell] of cells)if(k!==key)cell.view?.setTimeWindow(range);
    });
  }
  function publishCursor(key,time){
    if(lastCursor===time&&cursorSource===key)return;
    lastCursor=time;cursorSource=key;
    if(syncCursor)for(const [k,cell] of cells)if(k!==key)cell.view?.setCursor(time);
  }
  function size(cell){
    return {width:cell.plot.clientWidth,height:cell.plot.clientHeight};
  }
  const observer=new ResizeObserver(entries=>{
    for(const entry of entries){
      const cell=cells.get(entry.target.dataset.frame);
      if(!cell?.view||cell.card.hidden)continue;
      const dimensions=size(cell);
      if(dimensions.width&&dimensions.height&&(dimensions.width!==cell.width||dimensions.height!==cell.height)){
        Object.assign(cell,dimensions);cell.view.updateChart(cell.data,dimensions);
      }
    }
  });
  for(const key of matrixOrder){
    const card=el('section',null,'chart-matrix-card'),header=el('div',null,'matrix-card-heading');
    const title=el('h3',SHORT_FRAMES[key].label),description=el('span',null,'matrix-card-signal');
    card.dataset.frame=key;card.setAttribute('aria-label',SHORT_FRAMES[key].label+' · '+SHORT_FRAMES[key].role);
    title.title=SHORT_FRAMES[key].role;
    const zoom=button('확대',()=>toggle(key));zoom.setAttribute('aria-label',SHORT_FRAMES[key].label+' 확대');
    zoom.setAttribute('aria-pressed','false');
    const plot=el('div',null,'matrix-plot');plot.dataset.frame=key;
    header.append(title,description,zoom);card.append(header,plot);grid.append(card);
    card.addEventListener('pointerdown',()=>select(key),true);card.addEventListener('focusin',()=>select(key));
    const cell={card,description,plot,zoom};
    cells.set(key,cell);observer.observe(plot);
  }
  select(active);
  function update(frames,nextOptions){
    currentData=frames;
    full.textContent=document.body.classList.contains('chart-focus')?'전체화면 종료':'전체화면';
    const sessionKey=JSON.stringify(nextOptions.session),sessionChanged=lastSession!==sessionKey;
    const displayModeChanged=options?.session?.mode!==nextOptions.session?.mode;
    const flags=nextOptions.display?.flags(),newSettings=lastFlags!==flags||sessionChanged,showPrice=nextOptions.display?.currentPrice();
    const sessionButton=nextOptions.sessionControls&&sessionChanged?nextOptions.sessionControls():null;
    if(sessionChanged){
      sessionToolbar.replaceChildren(...(sessionButton?[sessionButton]:[]));
      sessionToolbar.hidden=!sessionButton;lastSession=sessionKey;
    }
    lastFlags=flags;
    options=nextOptions;
    const overview=auctionOverview(frames,{summaryOnly:true});
    const gaps=frames.filter(frame=>frame.frameInfo.gaps).map(frame=>SHORT_FRAMES[frame.frame].label+' '+frame.frameInfo.gaps+'개');
    const delayed=frames.some(frame=>frame.frameInfo.status==='stale');
    const missing=frames.filter(frame=>!frame.bars.length).map(frame=>SHORT_FRAMES[frame.frame].label);
    const source=frames.find(d=>d.frame==='fiveMinute')||frames[0];
    status.textContent=[overview?.text,source&&seriesTime(source),gaps.length?'원본 누락 '+gaps.join(' / '):null,
      missing.length?'조회 불가 '+missing.join(' / '):null,delayed?'이전 자료 표시 중':null].filter(Boolean).join(' · ');
    status.hidden=!status.textContent;
    const history=frames[0]?.extendedSession;
    const historyKey=nextOptions.session?[history?.historyCollectedAt||history?.collectedAt,history?.historyStale,frames[0]?.collectedAt].join(':'):
      showsExtendedCandles(frames[0],frames[0]?.frameInfo?.timeframe)?
      JSON.stringify([history?.history||history?.candles,history?.historyStale]):'';
    for(const data of frames){
      const key=data.frame,cell=cells.get(key),dimensions=size(cell),old=cell.data;
      const quoteKey=showPrice?JSON.stringify(chartAxisPrices(data)):'';
      cell.data=data;
      if(!cell.view){
        Object.assign(cell,dimensions);
        cell.view=guideView(data,{...dimensions,...options,frame:key,range:'5d',scope:'matrix',compact:true,
          onWindow:range=>publishWindow(key,range),onCursor:at=>publishCursor(key,at),
          onExpand:()=>toggle(key),onHeader:header=>{cell.headerData=header;updateHeader(key);},
          onInteractionEnd});
        cell.plot.replaceChildren(cell.view);
      }else if(old?.guide!==data.guide||old?.frameInfo.status!==data.frameInfo.status||newSettings||cell.quoteKey!==quoteKey||cell.historyKey!==historyKey||
        cell.mode!==options.mode||cell.auctionEnabled!==!!options.auction||
        cell.metadata!==options.structure?.metadata||cell.paneRevision!==options.paneRevision){
        cell.view.updateChart(data,{mode:options.mode,auction:options.auction,structure:options.structure,session:options.session});
      }
      cell.quoteKey=quoteKey;cell.historyKey=historyKey;cell.mode=options.mode;cell.auctionEnabled=!!options.auction;cell.metadata=options.structure?.metadata;cell.paneRevision=options.paneRevision;
      updateHeader(key);
    }
    if(syncTime){
      if(displayModeChanged&&requested?.range.follow){
        requested=null;for(const cell of cells.values())cell.view?.detachTimeWindow();
      }
      let desired=requested?.range;
      if(!desired){
        const range=cells.get(active)?.view?.timeWindow();
        if(range)publishWindow(active,range);
      }else if(desired.follow){
        const view=cells.get(requested.key)?.view;
        // Re-anchor from the live source while preserving the selected time span.
        const source=cells.get(requested.key)?.data?.bars.at(-1);
        const to=options.session?view?.latestSessionTime?.()??Date.parse(source?.end||source?.asOf):Date.parse(source?.end||source?.asOf);
        if(Number.isFinite(to)&&to>desired.to){
          desired={...desired,from:to-(desired.to-desired.from),to};
          view?.setTimeWindow(desired);publishWindow(requested.key,desired);
        }
      }
    }
    if(syncCursor&&lastCursor)for(const [key,cell] of cells)if(key!==cursorSource)cell.view?.setCursor(lastCursor);
  }
  return {update,destroy(){observer.disconnect();cancelAnimationFrame(windowTask);shell.remove();}};
}
