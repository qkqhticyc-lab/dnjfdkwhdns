// One in-chart readout shared by signals and marked price levels.
export function chartDetail(host,plot){
  const card=document.createElement('aside'),body=document.createElement('div'),close=document.createElement('button');
  card.className='guide-chart-detail';card.hidden=true;card.setAttribute('aria-label','차트 표시 상세');
  close.type='button';close.textContent='×';close.setAttribute('aria-label','차트 상세 닫기');close.hidden=true;
  card.append(close,body);host.append(card);
  let pinned=null,anchor=null;

  function hide(restore=false){
    const previous=pinned;
    if(restore)previous?.focus({preventScroll:true});
    card.hidden=true;anchor=null;pinned=null;
  }
  function show(mark,content,lock=false){
    if(!lock&&pinned)return;
    if(lock&&pinned===mark){hide();return;}
    anchor=mark;
    if(lock)pinned=mark;
    body.replaceChildren(content());
    card.dataset.pinned=String(lock);
    close.hidden=!lock;card.hidden=false;
    const shell=host.getBoundingClientRect(),area=plot.getBoundingClientRect(),at=mark.getBoundingClientRect();
    const top=area.top-shell.top,bottom=area.bottom-shell.top;
    card.style.maxHeight=Math.max(40,area.height-12)+'px';
    const x=(at.left+at.right)/2-shell.left,y=(at.top+at.bottom)/2-shell.top;
    const width=card.offsetWidth,height=card.offsetHeight;
    const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
    const markerGap=12;
    const nearby=x+width+markerGap<=shell.width-6?x+markerGap:x-width-markerGap;
    card.style.left=clamp(nearby,6,shell.width-width-6)+'px';
    const above=y-height-markerGap;
    card.style.top=clamp(above>=top+6?above:y+markerGap,top+6,bottom-height-6)+'px';
  }
  close.onclick=()=>hide(true);
  plot.addEventListener('pointerdown',()=>hide());
  host.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!card.hidden){event.preventDefault();event.stopPropagation();hide();}
  });
  return {
    bind(mark,content){
      mark.dataset.chartDetail='';
      mark.addEventListener('pointerdown',event=>event.stopPropagation());
      mark.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')show(mark,content);});
      const leave=()=>{if(!pinned&&anchor===mark)hide();};
      mark.addEventListener('pointerleave',leave);
      mark.addEventListener('focus',()=>show(mark,content));
      mark.addEventListener('blur',leave);
      mark.addEventListener('click',event=>{event.stopPropagation();show(mark,content,true);});
      mark.addEventListener('keydown',event=>{
        if(!['Enter',' '].includes(event.key))return;
        event.preventDefault();event.stopPropagation();show(mark,content,true);
      });
    }
  };
}
