import {GUIDE_LINES} from './chart-guide-core.mjs';

const key='chart-display-v1';
const common={ema8:false,ema14:false,ema21:true,ema55:true,sma100:false,sma200:true,
  volume:true,rsi:false,auto:false,channels:false,horizontal:false,fibonacci:false,zones:false,
  patterns:false,signals:true,levels:true,news:false,auction:true};
const presets={
  basic:['기본',common],
  trend:['추세·패턴',{...common,auto:true,channels:true,horizontal:true,patterns:true,auction:false}],
  custom:['사용자 설정',null]
};
const labels={volume:'거래량',rsi:'RSI',patterns:'삼각수렴·박스',signals:'진입·청산 마커',
  levels:'진입가·손절가·TP',news:'급등락 뉴스',auction:'매물대·트랩',auto:'자동 추세선',
  channels:'추세 채널',horizontal:'지지·저항',fibonacci:'피보나치',zones:'핵심 타점'};
const elem=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
export function initChartDisplay(change){
  let selected='basic',custom={...common},currentPrice=true;
  try{
    const saved=JSON.parse(localStorage.getItem(key)||'null');
    const legacy=JSON.parse(localStorage.getItem('chart-structure-options-v1')||'null');
    currentPrice=saved?.currentPrice!==false;
    if(['entry','auction'].includes(saved?.selected))selected='basic';
    else if(saved&&Object.hasOwn(presets,saved.selected))selected=saved.selected;
    else if(legacy&&typeof legacy==='object'){
      selected='custom';
      Object.assign(custom,{ema8:true,ema14:true,sma100:true,signals:true,patterns:true,levels:true,news:true});
    }
    for(const name of Object.keys(custom)){
      const value=(saved?.custom||legacy)?.[name];
      if(typeof value==='boolean')custom[name]=value;
    }
  }catch{}
  const flags=()=>presets[selected][1]||custom;
  const choice=elem('select');
  choice.id='chart-display-preset';choice.setAttribute('aria-label','차트 표시 프리셋');
  for(const [name,[label]] of Object.entries(presets))choice.add(new Option(label,name));
  choice.value=selected;
  function update(){
    choice.value=selected;
    try{localStorage.setItem(key,JSON.stringify({selected,custom,currentPrice}));}catch{}
    change();
  }
  function select(name){if(!Object.hasOwn(presets,name))return;selected=name;update();}
  choice.onchange=()=>select(choice.value);
  function controls(){
    const field=elem('fieldset');field.className='chart-display-options';field.append(elem('legend','표시 요소'));
    for(const [name,label] of [...GUIDE_LINES.map(line=>[line.key,line.label]),...Object.entries(labels)]){
      const row=elem('label'),input=elem('input');
      input.type='checkbox';input.checked=flags()[name];input.dataset.displayToggle=name;
      if(['auto','channels','horizontal','fibonacci','zones'].includes(name))input.dataset.structureToggle=name;
      input.onchange=()=>{custom={...flags(),[name]:input.checked};selected='custom';update();};
      row.append(input,document.createTextNode(label));field.append(row);
    }
    const row=elem('label'),input=elem('input');
    input.type='checkbox';input.checked=currentPrice;input.dataset.displayToggle='currentPrice';
    input.onchange=()=>{currentPrice=input.checked;update();};
    row.append(input,document.createTextNode('현재가 표시'));field.append(row);
    return field;
  }
  return {flags,choice,controls,currentPrice:()=>currentPrice};
}
