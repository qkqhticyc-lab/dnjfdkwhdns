import assert from'node:assert/strict';import{mkdir}from'node:fs/promises';import{analyzeStrategy}from'../strategy-core.mjs';
const liveRegularDay='2026-11-30';
const{chromium}=await import(process.env.PLAYWRIGHT_MODULE),base=process.env.TEST_SITE_URL||'http://127.0.0.1:5183/preview/';await mkdir('outputs',{recursive:true});
const bars=Array.from({length:260},(_,i)=>{const close=100+i*.2+Math.sin(i/7)*2;return{date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),asOf:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),open:close-1,high:close+2,low:close-2,close,volume:10000};}),guide=analyzeStrategy(bars),last=bars.at(-1),b=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{for(const width of[1366,390,320]){const p=await b.newPage({viewport:{width,height:900},hasTouch:width<600,isMobile:width<600}),errors=[];p.on('pageerror',e=>errors.push(e.message));let extended={status:'not_applicable'},requests=0;await p.route('**/functions/v1/**',async r=>{const u=new URL(r.request().url());if(!u.pathname.endsWith('/stock-chart'))return r.fulfill({json:{status:'unavailable',items:[],dates:[]}});requests++;const market=u.searchParams.get('market'),symbol=u.searchParams.get('symbol'),currency=market==='KR'?'KRW':'USD';await r.fulfill({json:{schemaVersion:1,liveVersion:2,market,symbol,currency,range:'6mo',frame:'daily',name:symbol,exchange:market==='KR'?'코스피':'NASDAQ',timezone:market==='KR'?'Asia/Seoul':'America/New_York',bars,guide,quote:{status:'ok',market,symbol,currency,price:last.close,changePercent:1,asOf:'2026-11-30T06:30:00Z',delayMinutes:0},frameInfo:{status:'ok',gaps:0,sourceThrough:'2026-11-30T06:30:00Z',source:'https://stock.naver.com/',timeframe:'1d',timezone:'UTC'},collectedAt:'2026-11-30T07:00:00Z',extendedSession:extended,regularClose:extended.regularClose}});});
const host=p.locator('#chart-premarket'),refresh=async()=>{const old=requests,response=p.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/stock-chart'));await p.locator('#chart-refresh').click();await response;await p.waitForFunction(()=>!document.querySelector('#chart-refresh').disabled);assert.ok(requests>old);};
const checkPriceGutter=async currency=>{
 const plot=host.locator('svg');await plot.scrollIntoViewIfNeeded();
 const point=await plot.evaluate(svg=>{
  const line=svg.querySelector('[data-price-crosshair-line]'),point=svg.createSVGPoint();
  point.x=Number(line.getAttribute('x2'))-5;point.y=35;
  const screen=point.matrixTransform(svg.getScreenCTM());
  return {x:screen.x,y:screen.y};
 });
 if(width<600)await p.touchscreen.tap(point.x,point.y);
 else await p.mouse.move(point.x,point.y);
 const cross=plot.locator('[data-price-crosshair]');
 assert.equal(await cross.getAttribute('visibility'),'visible');
 const geometry=await plot.evaluate(svg=>{
  const dot=svg.querySelector('circle').getBoundingClientRect(),label=svg.querySelector('[data-price-crosshair-label]');
  const box=label.parentElement.querySelector('rect').getBoundingClientRect();
  return {gap:box.left-dot.right,inside:box.right<=svg.getBoundingClientRect().right+1,
   font:parseFloat(getComputedStyle(label).fontSize)*svg.getScreenCTM().a,label:label.textContent};
 });
 assert.ok(geometry.gap>0&&geometry.inside,JSON.stringify({width,currency,geometry}));
 assert.ok(geometry.font>=9.5,JSON.stringify({width,currency,geometry}));
 assert.ok(geometry.label.endsWith(currency));
};
await p.goto(base+'charts.html?market=KR&symbol=005930&currency=KRW');await p.locator('#chart-refresh').waitFor();await p.locator('.guide-plot-scroll svg').first().waitFor({timeout:45000});await p.waitForFunction(()=>!document.querySelector('#chart-refresh').disabled);assert.equal(await host.isVisible(),false);
extended={status:'waiting',market:'KR',symbol:'005930',session:'nxt',sessionDate:'2026-11-30'};await refresh();assert.match(await host.textContent(),/호가 접수/);
extended={status:'ok',market:'KR',symbol:'005930',currency:'KRW',session:'nxt',sessionDate:'2026-11-30',state:'open',price:191100,regularClose:{status:'ok',market:'KR',symbol:'005930',currency:'KRW',sessionDate:'2026-11-30',sessionEnd:'15:30',price:189000,changePercent:5.5,asOf:'2026-11-30T06:30:00Z'},changePercent:6.7,asOf:'2026-11-30T07:00:00Z',referenceLabel:'전일 종가 대비',points:[{at:'2026-11-30T06:40:00Z',price:190000},{at:'2026-11-30T07:00:00Z',price:191100}]};await refresh();assert.match(await p.locator('#chart-latest-price').textContent(),/15:30 정규장 종가189,000 KRW/);assert.match(await host.textContent(),/191,100 KRW/);assert.match(await host.textContent(),/6.7% · 전일 종가 대비/);assert.equal(await host.locator('svg').count(),1);await checkPriceGutter('KRW');await host.screenshot({path:'outputs/nxt-session-'+width+'.png'});
extended={...extended,status:'unavailable'};await refresh();assert.match(await host.textContent(),/이전 조회 자료/);assert.match(await host.textContent(),/191,100/);
const premarket=p.locator('#stock-chart [data-premarket-price]'),normal=p.locator('#stock-chart [data-current-price]');
assert.equal(await premarket.count(),0);
await p.clock.setFixedTime(new Date('2026-11-30T14:05:00Z'));
const regularPrice=Number(last.close.toFixed(2));
const identity={market:'US',symbol:'AAPL',currency:'USD',status:'ok'};
extended={...identity,session:'pre',sessionDate:'2026-11-30',state:'open',price:regularPrice+.02,changePercent:.01,asOf:'2026-11-30T13:00:00Z',
 regularClose:{...identity,sessionDate:'2026-11-27',sessionEnd:'13:00',asOf:'2026-11-27T18:00:00Z',price:regularPrice},
 intervalMinutes:5,candles:[{at:'2026-11-30T12:55:00Z',open:regularPrice,high:regularPrice+.25,low:regularPrice-.15,close:regularPrice+.1},
  {at:'2026-11-30T13:00:00Z',open:regularPrice+.1,high:regularPrice+.3,low:regularPrice-.2,close:regularPrice+.02}],
 points:[{at:'2026-11-30T09:00:00Z',price:regularPrice-.05},{at:'2026-11-30T13:00:00Z',price:regularPrice+.02}]};
await p.goto(base+'charts.html?market=US&symbol=AAPL&currency=USD');await p.locator('.guide-plot-scroll svg').first().waitFor({timeout:45000});
await p.waitForFunction(()=>!document.querySelector('#chart-refresh').disabled);
assert.match(await host.locator('h3').textContent(),/미국 프리장/);await checkPriceGutter('USD');
assert.match(await premarket.getAttribute('aria-label'),/미국 프리장.*08:00 ET.*전일 정규장 종가 대비/);
assert.equal(await normal.getAttribute('data-price-source'),'regular-close');
const extendedCandles=p.locator('#stock-chart [data-extended-candle]');
const regularPlot=p.locator('#stock-chart .guide-plot-scroll svg').first();
assert.equal(await extendedCandles.count(),0);
assert.notEqual(await regularPlot.getAttribute('data-view-end'),liveRegularDay);
const layered=await p.locator('#stock-chart .guide-plot-scroll svg').first().evaluate(plot=>{
 const guides=[...plot.querySelectorAll('[data-current-price-badge]')].map(el=>el.getBoundingClientRect());
 const [a,b]=guides,overlap=(first,second)=>first.top<second.bottom&&first.bottom>second.top;
 return !!a&&!!b&&!overlap(a,b)&&guides.every(rect=>rect.right<=plot.getBoundingClientRect().right&&
  [...plot.querySelectorAll('[data-price-tick]')].every(tick=>!overlap(tick.getBoundingClientRect(),rect)));
});
assert.ok(layered,'premarket and regular labels share the gutter without collisions');
extended={...extended,price:regularPrice-1.25,changePercent:-.83,asOf:'2026-11-30T14:00:00Z'};
await refresh();
assert.equal(Number(await premarket.getAttribute('data-price-value')),regularPrice-1.25);
assert.equal(await premarket.getAttribute('data-direction'),'down');
await p.clock.setFixedTime(new Date('2026-11-30T14:35:00Z'));
const regularBar={...last,date:liveRegularDay,asOf:liveRegularDay,close:regularPrice+1,provisional:true};
const tradingBars=[...bars,regularBar],tradingGuide=analyzeStrategy(tradingBars);
await p.route('**/functions/v1/stock-chart?**',route=>route.fulfill({json:{...identity,
  frame:'daily',exchange:'NASDAQ',liveVersion:2,bars:tradingBars,guide:tradingGuide,
  frameInfo:{timeframe:'1d',timezone:'America/New_York',status:'ok'},extendedSession:{...extended,regularClose:undefined,state:'closed'},
  quote:{...identity,price:regularBar.close,changePercent:1,asOf:'2026-11-30T14:35:00Z'},collectedAt:'2026-11-30T14:35:00Z'}}));
await p.locator('#chart-refresh').click();
await p.waitForFunction(()=>document.querySelector('#stock-chart svg[data-view-end="2026-11-30"]'));
assert.equal(await premarket.count(),0);assert.equal(await extendedCandles.count(),0);assert.equal(await host.isVisible(),false);
assert.equal(await normal.getAttribute('data-price-source'),'quote');
assert.equal(Number(await normal.getAttribute('data-price-value')),regularBar.close);
await p.unroute('**/functions/v1/stock-chart?**');
await p.clock.setFixedTime(new Date('2026-11-30T22:05:00Z'));
const preHistory={session:'pre',sessionDate:extended.sessionDate,sessionStart:'04:00',sessionEnd:'09:30',candles:extended.candles};
extended={...extended,history:[preHistory]};
extended={...extended,status:'unavailable',session:'post'};await refresh();assert.match(await host.locator('h3').textContent(),/미국 애프터장/);assert.doesNotMatch(await host.textContent(),/100 USD|이전 조회 자료/);
const postHistory={session:'post',sessionDate:'2026-11-30',sessionStart:'16:00',sessionEnd:'20:00',
 candles:[{at:'2026-11-30T21:00:00Z',open:103,high:103.5,low:102.75,close:103.25},
 {at:'2026-11-30T22:00:00Z',open:104.5,high:105.25,low:104.25,close:105.25}]};
extended={...extended,status:'ok',state:'open',price:105.25,changePercent:2.5,asOf:'2026-11-30T22:00:00Z',history:[preHistory,postHistory],referenceLabel:'당일 정규장 종가 대비',regularClose:{status:'ok',market:'US',symbol:'AAPL',currency:'USD',sessionDate:'2026-11-30',sessionEnd:'16:00',price:102.68,changePercent:1.8,asOf:'2026-11-30T21:00:00Z'},points:[{at:'2026-11-30T21:00:00Z',price:103},{at:'2026-11-30T22:00:00Z',price:105.25}]};
await refresh();
assert.equal(await extendedCandles.count(),0);
assert.equal(await p.locator('#stock-chart [data-afterhours-price]').getAttribute('data-price-value'),'105.25');
assert.match(await p.locator('#chart-latest-price').textContent(),/16:00 정규장 종가102.68 USD/);assert.match(await host.textContent(),/105.25 USD/);assert.match(await host.textContent(),/당일 정규장 종가 대비/);assert.match(await host.locator('h3').textContent(),/16:00–20:00/);await checkPriceGutter('USD');await host.screenshot({path:'outputs/us-post-session-'+width+'.png'});
extended={...extended,status:'unavailable',sessionDate:'2026-12-01'};await refresh();assert.doesNotMatch(await host.textContent(),/105.25|이전 조회 자료/);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);console.log(JSON.stringify({width,nxt:true,prePostSwitch:true,noCrossSessionStale:true,errors}));await p.close();}}finally{await b.close();}
