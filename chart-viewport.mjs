// View-only state: never changes indicator inputs or signal history.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function viewWindow(rows,state){
 if(state.timeRange&&rows.length){
  const {from,to}=state.timeRange;
  const start=rows.findIndex(row=>barEnd(row)>from);
  const end=rows.findLastIndex(row=>barStart(row)<to||barEnd(row)===to)+1;
  if(start>=0&&end>start)return {start,end,count:end-start};
  // A requested window outside retained history must not jump to the latest bars.
  const boundary=to<=barStart(rows[0])?0:rows.length-1;
  return {start:boundary,end:boundary+1,count:1,outside:true};
 }
 const count=clamp(Math.round(state.count||rows.length),Math.min(8,rows.length),rows.length);
 let start=state.follow?rows.length-count:rows.findIndex(p=>p.asOf>=state.startAt);
 if(start<0)start=rows.length-count;start=clamp(start,0,rows.length-count);
 return{start,count,end:start+count};
}
export function setWindow(rows,state,start,count){
 delete state.timeRange;
 count=clamp(Math.round(count),Math.min(8,rows.length),rows.length);start=clamp(Math.round(start),0,rows.length-count);
 Object.assign(state,{count,startAt:rows[start]?.asOf,follow:start+count===rows.length});return viewWindow(rows,state);
}
const barEnd=bar=>Date.parse(bar?.end||bar?.asOf);
const barStart=bar=>Date.parse(bar?.start||bar?.asOf);
export function timeframeWindow(rows,window){
 if(!window||!rows.length)return null;
 return {from:barStart(rows[window.start]),to:barEnd(rows[window.end-1])};
}
export function cursorBar(rows,at){
 if(!Number.isFinite(at))return -1;
 return rows.findIndex(row=>at===barEnd(row)||barStart(row)<=at&&at<barEnd(row));
}
export function zoomWindow(rows,state,factor,anchor=.5){
 const w=viewWindow(rows,state),count=clamp(Math.round(w.count*factor),Math.min(8,rows.length),rows.length);
 return setWindow(rows,state,w.start+clamp(anchor,0,1)*(w.count-count),count);
}
export function scalePrice(range,factor,anchor=.5){
 const center=range.min+(range.max-range.min)*clamp(anchor,0,1),span=clamp((range.max-range.min)*factor,Math.max(Math.abs(center)*1e-6,1e-8),Math.max(Math.abs(center),1)*1e5);
 return{min:center-span*anchor,max:center+span*(1-anchor)};
}
// Pane sizes and empty viewing space affect presentation only, never the OHLCV series.
export function chartPaneLayout(height,fraction=.16,{compact=false,volume=true,rsi=0,mobileReadout=false}={}){
 const h=Math.max(compact?126:220,height),top=compact&&!mobileReadout?12:24,footer=compact?22:32,usable=h-(compact?52:94);
 const rsiHeight=rsi?clamp(usable*rsi,compact?18:32,usable*.4):0,rsiBottom=h-footer;
 const volumeBottom=rsiBottom-(rsiHeight?rsiHeight+10:0),volumeHeight=volume?clamp(usable*fraction,compact?12:24,usable*.5):0;
 const separator=volumeBottom-volumeHeight-(volume?(compact?12:28):0);
 return {top,volumeBottom,volumeHeight,separator,priceBottom:separator-(compact?5:10),usable,volumeFraction:volumeHeight/usable,rsiBottom,rsiHeight};
}
export function volumeFractionAt(height,separator,options={}){const p=chartPaneLayout(height,.16,options);return clamp((p.volumeBottom-(options.compact?12:28)-separator)/p.usable,(options.compact?12:24)/p.usable,.5);}
export function chartHorizontalLayout(width,count,projection=0,rightRoom=0){
 const left=20,right=width-82,span=right-left,padding=Math.max(clamp(span*.14,40,96),rightRoom),paddingSlots=count*padding/(span-padding),extra=Math.max(paddingSlots,projection);
 const step=span/(count+extra);return{left,right,step,extra,lastX:left+(count-.5)*step,padding:right-(left+(count-.5)*step)};
}
