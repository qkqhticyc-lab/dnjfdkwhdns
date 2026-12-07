const ns='http://www.w3.org/2000/svg';
const tag=(name,attributes,text)=>{
  const element=document.createElementNS(ns,name);
  for(const [key,value] of Object.entries(attributes))element.setAttribute(key,value);
  if(text)element.textContent=text;
  return element;
};
const colors={up:'#ce4149',down:'#3376ce',flat:'#456170',unknown:'#456170'};
const types={quote:'현재가','regular-close':'정규장 종가','bar-close':'마감봉 종가'};

export function drawAxisPrice(plot,quote,{left,right,top,bottom,width,min,max,y,format,unit}){
  if(!quote||quote.price<min||quote.price>max)return null;
  const separateUnit=unit.length>5,at=y(quote.price),height=separateUnit?38:28,x=right+1,w=width-x-2;
  if(bottom-top<height)return null;
  const labelTop=Math.max(top,Math.min(bottom-height,at-height/2));
  const color=colors[quote.direction],amount=format(quote.price),price=amount+' '+unit;
  const basis=(quote.stale?'이전 ':'')+types[quote.source];
  const title=[basis+' '+price,quote.priceDate,
    quote.lastClose&&quote.lastClose.price!==quote.price?'최근 마감봉 종가 '+format(quote.lastClose.price)+' '+unit:null].filter(Boolean).join(' · ');
  const group=tag('g',{'data-current-price':'','data-price-value':quote.price,'data-price-source':quote.source,
    'data-direction':quote.direction,role:'img','aria-label':title,'pointer-events':'none'});
  group.append(tag('title',{},title),tag('line',{'data-current-price-line':'',x1:left,x2:right,y1:at,y2:at,
    stroke:color,'stroke-width':1,'stroke-dasharray':'3 4'}));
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
