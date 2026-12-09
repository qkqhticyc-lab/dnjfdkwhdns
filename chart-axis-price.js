const ns='http://www.w3.org/2000/svg';
const tag=(name,attributes,text)=>{
  const element=document.createElementNS(ns,name);
  for(const [key,value] of Object.entries(attributes))element.setAttribute(key,value);
  if(text)element.textContent=text;
  return element;
};
const colors={up:'#ce4149',down:'#3376ce',flat:'#456170',unknown:'#456170'};
const types={quote:'현재가','regular-close':'정규장 종가','bar-close':'마감봉 종가',premarket:'미국 프리장',afterhours:'미국 애프터장'};
const premarketTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function drawAxisPrices(plot,quotes,{top,bottom,min,max,y,unit,...layout}){
  const separateUnit=unit.length>5,height=separateUnit?38:28;
  const visible=quotes.filter(({price})=>price>=min&&price<=max).map(quote=>({quote,at:y(quote.price)}));
  if(bottom-top<height)return [];
  const place=at=>Math.max(top,Math.min(bottom-height,at-height/2));
  for(const item of visible)item.labelTop=place(item.at);
  if(visible.length===2){
    if(bottom-top<height*2+2)visible.shift(); // Reserve the available badge for the active session.
    else{
      const [upper,lower]=[...visible].sort((a,b)=>a.at-b.at);
      const gap=height+2;
      if(lower.labelTop-upper.labelTop<gap){
        upper.labelTop=Math.max(top,Math.min(bottom-height-gap,(upper.at+lower.at-height-gap)/2));
        lower.labelTop=upper.labelTop+gap;
      }
    }
  }
  return visible.map(item=>drawAxisPrice(plot,item,{...layout,height,separateUnit,unit}));
}

function drawAxisPrice(plot,{quote,at,labelTop},{left,right,width,format,unit,height,separateUnit}){
  const x=right+1,w=width-x-2,premarket=quote.source==='premarket',afterhours=quote.source==='afterhours',extended=premarket||afterhours;
  const color=colors[quote.direction],amount=format(quote.price),price=amount+' '+unit;
  const basis=(quote.stale?'이전 ':'')+types[quote.source];
  const change=extended&&quote.percent!=null?(quote.percent>0?'+':'')+
    quote.percent.toLocaleString('ko-KR',{maximumFractionDigits:2})+'% · '+(premarket?'전일':'당일')+' 정규장 종가 대비':null;
  const title=[basis+' '+price,extended?premarketTime.format(new Date(quote.priceDate))+' ET':quote.priceDate,change,
    quote.lastClose&&quote.lastClose.price!==quote.price?'최근 마감봉 종가 '+format(quote.lastClose.price)+' '+unit:null].filter(Boolean).join(' · ');
  const group=tag('g',{[extended?'data-'+quote.source+'-price':'data-current-price']:'','data-price-value':quote.price,'data-price-source':quote.source,
    'data-direction':quote.direction,role:'img','aria-label':title,'pointer-events':'none'});
  group.append(tag('title',{},title),tag('line',{'data-current-price-line':'',x1:left,x2:right,y1:at,y2:at,
    stroke:color,'stroke-width':1,'stroke-dasharray':premarket?'6 3':afterhours?'6 2 1 2':'3 4'}));
  const center=labelTop+height/2;
  if(center!==at)group.append(tag('line',{x1:right,x2:x,y1:at,y2:center,stroke:color}));
  const label=(text,offset,size,attrs={})=>tag('text',{x:x+w/2,y:labelTop+offset,fill:'#fff','text-anchor':'middle',
    'font-size':Math.min(size,(w-6)/[...text].reduce((length,char)=>length+(char.charCodeAt(0)<128?.65:1),0)),...attrs},text);
  group.append(tag('rect',{'data-current-price-badge':'',x,y:labelTop,width:w,height,rx:3,fill:color}),
    label(basis,10,9),label(separateUnit?amount:price,22,11,{'data-current-price-label':'','font-weight':700}));
  if(separateUnit)group.append(label(unit,33,9));
  plot.append(group);
  return {top:labelTop,bottom:labelTop+height};
}
