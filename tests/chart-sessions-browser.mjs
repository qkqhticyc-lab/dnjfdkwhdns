import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sessionClock} from '../premarket-core.mjs';
import {decodeSeries} from '../intraday-feed.mjs';
import {analyzeStrategy} from '../strategy-core.mjs';
import {collectExtendedSession} from '../extended-session-core.mjs';
import {collectChartSeries} from '../intraday-feed.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const base=process.env.TEST_SITE_URL||'http://127.0.0.1:5183/preview/';
const live=process.env.SESSION_TEST_LIVE==='1';
const fixture=live||!process.env.SESSION_TEST_FIXTURE?{}:
 JSON.parse(await readFile(process.env.SESSION_TEST_FIXTURE,'utf8'));
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const symbols=['NVDA','AVGO','SPY','QQQ','SOXS','SBIT','NQ=F','005930'];
const cand='[data-extended-candle]',session=id=>'[data-chart-session="'+id+'"]';
const single='.guide-plot-scroll svg[role=img]',multi='.matrix-plot svg[role=img]';
const bounds=async(page,selector)=>{
 const b=await page.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect();return [r.left,r.right,innerWidth];});
 assert.ok(b[0]>=-0.5&&b[1]<=b[2]+0.5,JSON.stringify(b));
};
const keyFrames=['fiveMinute','fifteenMinute','thirtyMinute','oneHour'];
const {supabase}=JSON.parse(await readFile(new URL('../site.config.json',import.meta.url)));
async function downloadFixture(symbol,market){
 const stock={market,symbol,currency:market==='KR'?'KRW':'USD',exchange:market==='KR'?'코스피':''},now=new Date();
 const url=supabase.url+'/functions/v1/chart-intraday?'+new URLSearchParams(stock);
 const [response,series,extendedSession]=await Promise.all([
  fetch(url,{headers:{apikey:supabase.publishableKey,Authorization:'Bearer '+supabase.edgeAnonKey},signal:AbortSignal.timeout(24000)}),
  collectChartSeries(stock,fetch,now),collectExtendedSession({...stock,historyRange:'1mo'},fetch,now)
 ]);
 assert.ok(response.ok,symbol+' HTTP '+response.status);
 return {existing:await response.json(),bundle:{...series,extendedSession,status:'ok'}};
}
function validateRegular(bundle,prior){
 for(const key of keyFrames){
  const previous=prior.frames[key]?.rows||[],now=bundle.frames[key]?.rows||[];
  const verifiedAt=new Map(previous.filter(r=>!(r[7]&1)).map(r=>[r[0],r]));
  const verified=now.filter(r=>verifiedAt.has(r[0])&&!(r[7]&1));
  assert.ok(verified.length>100,key);
  for(const row of verified)assert.deepEqual(row.slice(0,7),verifiedAt.get(row[0]).slice(0,7));
  // Same series in both versions after trimming each input to the shared range.
  const a=decodeSeries({rows:verified.map(row=>verifiedAt.get(row[0]))});
  const b=decodeSeries({rows:verified});
  assert.deepEqual(analyzeStrategy(a,{observedIndicators:true}),analyzeStrategy(b,{observedIndicators:true}));
 }
}
async function tapExtended(page,plot){
 await plot.scrollIntoViewIfNeeded();
 const points=await plot.evaluate(svg=>{
  const transform=svg.getScreenCTM();
  const bars=[...svg.querySelectorAll('[data-extended-candle]')];
  const top=svg.querySelector('[data-price-axis]').getAttribute('y');
  return bars.filter((_,i)=>i%4===0).flatMap(bar=>{
   const box=bar.getBBox();
   return [Number(top)+12,Number(top)+38].map(y=>new DOMPoint(box.x+box.width/2,y).matrixTransform(transform))
    .filter(p=>p.y>=0&&p.y<innerHeight&&document.elementFromPoint(p.x,p.y)?.closest('svg')===svg);
  }).map(p=>[p.x,p.y]);
 });
 for(const [x,y] of points){
  await page.touchscreen.tap(x,y);
  if(await page.locator('[data-selected-candle][data-session]:not([data-session=regular])').count())return;
 }
 assert.fail('No extended-hours candle could be selected');
}
try{
 for(const symbol of symbols){
  const market=symbol==='NQ=F'?'FUT':symbol==='005930'?'KR':'US';
  const f=live?null:(fixture[symbol]??=await downloadFixture(symbol,market));
  if(f)validateRegular(f.bundle,f.existing);
  const page=await browser.newPage({viewport:{width:1280,height:860}});const problems=[];
  page.on('pageerror',e=>problems.push(e.message));
  if(f){
   await page.clock.setFixedTime(new Date(f.bundle.collectedAt));
   await page.route('**/functions/v1/chart-intraday?**',r=>r.fulfill({json:f.bundle}));
  }
  const params=new URLSearchParams({market,symbol,frame:'15m'});
  await page.goto(new URL('charts.html?'+params,base).href);
  const plot=page.locator(single);await plot.waitFor({timeout:26000});
  if(market==='US'){
   const isEtf=['SPY','QQQ','SOXS','SBIT'].includes(symbol),defaultMode=isEtf?'all':'recent';
   await page.waitForFunction(({id})=>document.querySelector('[data-chart-session="'+id+'"][aria-pressed=true]'),{id:defaultMode});
   const initial=await plot.locator(cand).count();
   assert.ok(initial>0,symbol);
   const initialDates=await plot.locator(cand).evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.extendedDate))]);
   if(!isEtf)assert.ok(initialDates.length<=2,JSON.stringify(initialDates));else assert.ok(initialDates.length>2);
   await page.locator(session('regular')).click();
   assert.equal(await plot.locator(cand).count(),0);
   const snapshot=()=>plot.locator('[data-guide-signal]').evaluateAll(n=>n.map(x=>x.getAttribute('data-guide-signal')));
   const signals=await snapshot();
   const ma=await page.locator('.guide-legend').innerText();
   await page.locator(session('all')).click();
   assert.ok(await plot.locator(cand).count()>=initial);
   assert.deepEqual(await snapshot(),signals);
   await page.locator(session('regular')).click();
   assert.equal(await page.locator('.guide-legend').innerText(),ma);
   if(symbol==='NVDA'){
    await page.locator('[data-session-basis]').selectOption('all');
    assert.match(await page.locator('[data-session-basis-badge=all]').innerText(),/전체/);
    assert.equal(await plot.locator(cand).count(),0);
    assert.notEqual(await page.locator('.guide-legend').innerText(),ma);
    assert.deepEqual(await snapshot(),signals);
    await page.locator('[data-session-basis]').selectOption('regular');
    assert.equal(await page.locator('.guide-legend').innerText(),ma);
    await page.locator(session('recent')).click();
    const mini=page.locator('#chart-premarket details');
    if(await mini.isVisible()){
     assert.equal(await mini.evaluate(n=>n.open),false);
     await mini.locator('summary').click();
     assert.equal(await mini.evaluate(n=>n.open),true);
     await mini.locator('summary').click();
    }
    const toggle=page.locator('[data-session-level-toggle=enabled]');
    await toggle.check();
    let lines=await plot.locator('[data-session-level]').count();
    assert.ok(lines>0);const close=plot.locator('[data-session-level=close]');
    if(await close.count()){await page.locator('[data-session-level-toggle=close]').uncheck();assert.equal(await close.count(),0);}
    else assert.ok(await plot.locator('[data-session-level-label]').count()>0);
    for(const frame of keyFrames){
     await page.locator('[data-guide-frame="'+frame+'"]').click();
     await page.waitForFunction(()=>document.querySelector('[data-chart-session=recent][aria-pressed=true]'));
     assert.ok(await plot.locator(cand).count()>0,frame);
    }
    await page.locator('#chart-matrix-toggle').click();
    const tiles=page.locator(multi);await tiles.nth(3).waitFor({timeout:20000});
    await page.locator(session('all')).click();
    assert.equal(await tiles.evaluateAll((nodes,sel)=>nodes.filter(n=>n.querySelector(sel)).length,cand),4);
    const boundsByFrame=await tiles.evaluateAll((nodes,selector)=>nodes.map(n=>{
     const bars=Array.from(n.querySelectorAll(selector)),latest=bars.at(-1);
     return latest?.dataset.extendedDate;
    }),cand);
    assert.equal(new Set(boundsByFrame).size,1);
    await page.locator(session('regular')).click();
    assert.equal(await tiles.locator(cand).count(),0);
   }
  }else{
   assert.equal(await page.locator('[data-chart-session]').count(),0);
   assert.equal(await plot.locator(cand).count(),0);
  }
  assert.deepEqual(problems,[],symbol);console.log(symbol+' OK');
  await page.close();
 }
 for(const width of [320,390]){
  const f=fixture.NVDA,page=await browser.newPage({viewport:{width,height:820},hasTouch:true,isMobile:true}),problems=[];
  page.on('pageerror',e=>problems.push(e.message));
  if(f){
   await page.clock.setFixedTime(new Date(f.bundle.collectedAt));
   await page.route('**/functions/v1/chart-intraday?**',r=>r.fulfill({json:f.bundle}));
  }
  await page.goto(new URL('charts.html?market=US&symbol=NVDA&frame=5m',base).href);
  const control=page.locator(session('recent'));await control.waitFor({timeout:24000});
  await bounds(page,'.chart-session-tabs');await bounds(page,session('all'));
  await bounds(page,'[data-session-basis-badge=regular]');
  await tapExtended(page,page.locator(single));
  const inspect=page.locator('[data-selected-candle] .guide-mobile-time');
  assert.equal(await inspect.isVisible(),true);
  assert.match(await inspect.innerText(),/ET · (프리장|애프터장)/);
  await page.locator(session('all')).tap();
  assert.equal(await page.locator(session('all')).getAttribute('aria-pressed'),'true');
  await page.reload();await page.locator('[data-chart-session=all][aria-pressed=true]').waitFor();
  await page.locator('.chart-tool-menu summary').tap();await page.locator('#chart-matrix-toggle').tap();
  await page.locator(multi).nth(3).waitFor({timeout:20000});
  await bounds(page,'.chart-session-tabs');
  const y=await page.locator('.chart-matrix-card').evaluateAll(n=>n.map(c=>c.getBoundingClientRect().top));
  assert.ok(y.every((top,i)=>!i||top>y[i-1]));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(problems,[]);console.log(width+'px OK');await page.close();
 }
 if(!live){
  const f=fixture.NVDA,page=await browser.newPage();
  await page.route('**/functions/v1/chart-intraday?**',r=>r.fulfill({json:{...f.bundle,extendedSession:null}}));
  await page.goto(new URL('charts.html?market=US&symbol=NVDA&frame=15m',base).href);
  await page.locator(single).waitFor();
  assert.equal(await page.locator(cand).count(),0);
  assert.match(await page.locator('[data-session-readout]').innerText(),/시간외 봉 미수신/);
  console.log('No extended feed OK');
 }
}finally{await browser.close();}
