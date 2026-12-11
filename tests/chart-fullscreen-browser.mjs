import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const base=process.env.TEST_SITE_URL||'http://127.0.0.1:5183/preview/';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const single='#stock-chart .guide-plot-scroll>svg[role=img]';
const expand='#chart-expand';

async function checkPanes(page,label){
 const result=await page.locator(single).evaluate(svg=>{
  const bottom=svg.getBoundingClientRect().bottom,top=svg.getBoundingClientRect().top;
  const dock=document.querySelector('.chart-mobile-dock').getBoundingClientRect();
  const viewport=window.visualViewport?.height||innerHeight;
  const volume=svg.querySelector('[data-guide-volume]')?.getBoundingClientRect();
  const rsi=svg.querySelector('[data-guide-rsi]')?.getBoundingClientRect();
  const analysis=svg.closest('.guide-content').querySelector('.chart-auction')?.getBoundingClientRect().top;
  return {bottom,top,dock:dock.top,dockBottom:dock.bottom,viewport,volume:volume?.bottom,rsi:rsi?.bottom,
   analysis,volumeHeight:volume?.height,viewportHeight:svg.getBoundingClientRect().height,viewBoxHeight:svg.viewBox.baseVal.height};
 });
 const details=label+' '+JSON.stringify(result);
 assert.ok(result.bottom<=result.dock+1&&result.dockBottom<=result.viewport+1,details);
 assert.ok(result.volumeHeight>0&&result.volume<=result.bottom&&result.rsi>result.volume&&result.rsi<=result.bottom,details);
 assert.ok(result.analysis==null||result.analysis>=result.bottom,details);
 assert.ok(Math.abs(result.viewportHeight-result.viewBoxHeight)<=1,details);
 return result;
}

try{
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:width===320?640:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
   // Exercise the site mode even on mobile browsers without native fullscreen.
   Element.prototype.requestFullscreen=()=>Promise.reject(new Error('Unavailable'));
   localStorage.setItem('chart-display-v1',JSON.stringify({selected:'custom',custom:{rsi:true}}));
  });
  await page.goto(new URL('charts.html?market=US&symbol=AMD&frame=15m&name='+encodeURIComponent('AMD(어드밴스드 마이크로 디바이시스)'),base).href);
  await page.locator(single+' [data-guide-rsi]').waitFor({timeout:26000});
  const before=await page.locator(single).evaluate(svg=>svg.viewBox.baseVal.height);
  await page.locator(expand).tap();
  await page.locator('body.chart-focus').waitFor();
  await page.waitForTimeout(220);
  const initial=await checkPanes(page,width+'px · recent');
  await page.locator('[data-chart-session=all]').tap();
  await checkPanes(page,width+'px · all');
  await page.setViewportSize({width,height:530});
  await page.waitForTimeout(220);
  assert.ok((await checkPanes(page,width+'px · shorter viewport')).viewportHeight<initial.viewportHeight);
  await page.setViewportSize({width,height:410});
  await page.waitForTimeout(220);
  const scrolled=await page.locator('#stock-chart').evaluate(host=>{
   const plot=host.querySelector('.guide-plot-scroll');
   const edge=host.getBoundingClientRect().bottom;
   host.scrollTop=Math.max(0,Math.ceil(plot.getBoundingClientRect().bottom-edge));
   return {scroll:host.scrollTop,bottom:plot.getBoundingClientRect().bottom,edge};
  });
  assert.ok(scrolled.scroll>0&&scrolled.bottom<=scrolled.edge+1,JSON.stringify(scrolled));
  await page.setViewportSize({width,height:530});
  await page.locator('#stock-chart').evaluate(host=>host.scrollTop=0);
  await page.locator('[data-guide-frame=daily]').tap();
  await page.locator('#chart-info').filter({hasText:'일봉'}).waitFor({state:'attached'});
  await page.locator(single+' [data-guide-rsi]').waitFor({timeout:26000});
  const daily=await checkPanes(page,width+'px · daily');
  assert.ok(daily.viewportHeight>220);
  await page.setViewportSize({width,height:width===320?640:844});
  await page.locator(expand).tap();
  await page.waitForFunction(()=>!document.body.classList.contains('chart-focus'));
  await page.waitForFunction(expected=>document.querySelector('#stock-chart .guide-plot-scroll>svg[role=img]')?.viewBox.baseVal.height===expected,before);
  assert.deepEqual(errors,[]);
  console.log(width+'px fullscreen panes and viewport resize OK');
  await page.close();
 }
}finally{await browser.close();}
