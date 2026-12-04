import {formatPrice,formatTarget} from './price-display.mjs';
import {trackedSignalLabel} from './screen-tracking-core.mjs';

const el = (tag,text) => {
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  return node;
};
const percent = value => Number.isFinite(value)?(value>0?'+':'')+value.toFixed(2)+'%':'미확인';
const labels={active:'추적 중',closed:'종료',unknown:'상태 미확인'};
export const trackingHeaders=['종목','최초 신호','최초 선별','최근 마감·수익률','최고 상승률','TP1','TP2','초기 손절선','상태·제외'];

export function trackingRow(row,stock,watchActions,exclude) {
  const tr=el('tr'), signal=row.signal, obs=row.observation||{};
  const cell=(value,sub,className) => {
    const td=el('td'), title=el('strong',value);
    if(className)title.className=className;
    td.append(title);
    if(sub)td.append(el('small',sub));
    tr.append(td);
    return td;
  };
  const name=cell(null),pick=el('div'),link=el('a',row.name+' · '+row.symbol);
  pick.className='screen-stock-pick';
  name.replaceChildren(pick,el('small',row.market+' · '+(stock?.sector?.industry||stock?.exchange||'')));
  link.href='./charts.html?'+new URLSearchParams({market:row.market,symbol:row.symbol,currency:row.currency,name:row.name,exchange:stock?.exchange||''});
  pick.append(watchActions.button({...row,exchange:stock?.exchange}),link);
  cell(trackedSignalLabel(signal.type),signal.date+' · '+formatPrice(signal.entry,row.currency)+' '+row.currency);
  const initial=new Date(row.firstPublishedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
  cell(initial,'KST · 필터 v'+row.filterVersion);
  cell(percent(obs.returnPct),obs.date?obs.date+' · '+formatPrice(obs.close,row.currency)+' '+row.currency:'마감가 확인 중',obs.returnPct>0?'up':obs.returnPct<0?'down':undefined);
  cell(percent(obs.peakPct),obs.partial&&Number.isFinite(obs.peakPct)?'확인된 구간 기준':null);
  for(const [key,price] of [['tp1',signal.tp1],['tp2',signal.tp2],['stop',signal.initialStop]]){
    const outcome=obs[key];
    cell(outcome?.date?outcome.date+' 도달':outcome?.known?'미도달':'미확인',price>0?formatTarget(price,row.currency)+' '+row.currency:null);
  }
  const state=cell(labels[obs.status]||labels.unknown,obs.exitDate);
  const button=el('button','제외');button.type='button';button.onclick=()=>exclude(row);state.append(button);
  [...tr.children].forEach((td,index)=>td.dataset.label=trackingHeaders[index]);
  return tr;
}
