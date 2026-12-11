import{priceCrosshair}from'./chart-crosshair.js';
import{formatPrice}from'./price-display.mjs';
const ns='http://www.w3.org/2000/svg',el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},svg=(tag,attrs,text)=>{const n=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;return n;};
export function renderExtendedSession(host,data,market,{collapsed=false,onToggle}={}){
 host.replaceChildren();host.hidden=!['KR','US'].includes(market)||data?.status==='not_applicable'||market==='KR'&&!data;if(host.hidden)return;
 const session=data?.session||(market==='KR'?'nxt':'pre'),label=session==='nxt'?'한국 NXT 애프터장':session==='post'?'미국 애프터장':'미국 프리장',short=session==='nxt'?'NXT 애프터장':session==='post'?'애프터장':'프리장',zone=data?.timezone||(market==='KR'?'Asia/Seoul':'America/New_York'),zoneLabel=market==='KR'?'한국':'뉴욕',currency=market==='KR'?'KRW':'USD',start=data?.sessionStart||(session==='nxt'?'15:40':session==='post'?'16:00':'04:00'),end=data?.sessionEnd||(session==='pre'?'09:30':'20:00'),time=at=>new Date(at).toLocaleTimeString('ko-KR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hour12:false});
 host.dataset.session=session;
 const box=market==='US'?el('details'):host,summaryBox=market==='US'?el('summary'):host;
 if(market==='US'){
  box.open=!collapsed;box.className='premarket-collapsible';box.append(summaryBox);host.append(box);
  summaryBox.onclick=event=>{if(!onToggle)return;event.preventDefault();onToggle(box.open);};
 }
 summaryBox.append(el('h3',label+(market==='US'&&collapsed?'':' · '+start+'–'+end+' '+zoneLabel+' 시간')));
 if(!data||!['ok','stale'].includes(data.status)||!Number.isFinite(data.price)){const message=data?.status==='waiting'?'NXT 체결 시작 대기 · 15:30–15:40은 호가 접수 시간입니다.':data?.status==='not_supported'?'이 종목은 NXT 거래 대상이 아닙니다.':short+' 자료를 아직 확인하지 못했습니다. 정규장 차트는 별도로 표시됩니다.';summaryBox.append(el('p',message,'premarket-note'));return;}
 const pct=data.changePercent,color=pct==null?'#78928d':pct>0?'#ed5965':pct<0?'#367ddb':'#78928d',summary=el('div',null,'premarket-summary'),price=el('strong',formatPrice(data.price,currency)+' '+currency),reference=data.referenceLabel||(session==='post'?'당일 정규장 종가 대비':session==='pre'?'전일 정규장 종가 대비':'전일 종가 대비');price.style.color=color;summary.append(price,el('span',pct==null?reference+' 미제공':(pct>=0?'+':'')+pct.toLocaleString('ko-KR',{maximumFractionDigits:2})+'% · '+reference),el('small',data.sessionDate+' · '+(market==='US'?'시세 '+time(data.asOf)+' ET · ':'')+(data.state==='open'?short+' 진행 중':data.state==='previous'?'최근 '+short+' 종료':short+' 종료')+(data.status==='stale'?' · 이전 조회 자료':'')));summaryBox.append(summary);
 if(market==='US'&&collapsed)return;
 const points=(data.points||[]).filter(p=>Number.isFinite(p.price)&&Number.isFinite(Date.parse(p.at)));
 if(points.length){
  const plot=svg('svg',{role:'img','aria-label':label+' 5분봉 가격 추이'});
  box.append(plot);
  const width=Math.max(180,plot.clientWidth||Math.min(634,host.parentElement?.clientWidth||634));
  const height=90,labelGap=8,labelWidth=96;
  const left=5,right=width-labelWidth-labelGap-5,top=8,bottom=70;
  plot.setAttribute('viewBox',`0 0 ${width} ${height}`);
  const lo=Math.min(...points.map(p=>p.price)),hi=Math.max(...points.map(p=>p.price));
  const pad=(hi-lo||hi*.002)*.15,first=points[0],last=points.at(-1);
  const startAt=Date.parse(first.at),endAt=Date.parse(last.at);
  const x=p=>left+(Date.parse(p.at)-startAt)/Math.max(1,endAt-startAt)*(right-left);
  const y=p=>bottom-(p.price-lo+pad)/(hi-lo+pad*2)*(bottom-top);
  const path=points.map((p,i)=>{
   const command=i&&Date.parse(p.at)-Date.parse(points[i-1].at)<=360000?'L':'M';
   return command+x(p).toFixed(2)+','+y(p).toFixed(2);
  }).join(' ');
  plot.append(svg('path',{d:path,fill:'none',stroke:color,'stroke-width':2}),
   svg('circle',{cx:x(last),cy:y(last),r:2.5,fill:color}),
   svg('text',{x:left,y:height-2,fill:'#718078','font-size':11},time(first.at)),
   svg('text',{x:right,y:height-2,fill:'#718078','font-size':11,'text-anchor':'end'},time(last.at)));
  priceCrosshair(plot,{left,right,top,bottom,min:lo-pad,max:hi+pad,labelGap,labelWidth,
   format:value=>formatPrice(value,currency)+' '+currency});
 }
 box.append(el('p','시세 '+time(data.asOf)+' '+zoneLabel+(points.length?' · 추이 '+time(points.at(-1).at)+' · 5분봉':' · 가격 추이 연결 대기')+' · 30초마다 조회 · 제공처 지연 가능. 정규장 캔들·진입 신호에는 합산하지 않습니다.','premarket-note'));
}
export const renderPremarket=renderExtendedSession;
