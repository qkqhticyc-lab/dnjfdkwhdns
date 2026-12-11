import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const base=process.env.TEST_SITE_URL||'http://127.0.0.1:5183/preview/';
const chrome=process.env.CHROME_EXECUTABLE||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await chromium.launch({headless:true,executablePath:chrome});
const chart=new URL('charts.html?market=US&symbol=AMD&frame=15m',base).href;
const plot='#stock-chart .guide-plot-scroll>svg[role=img]';
const allowed=['차트비교','진입필터','ETF 도우미','리포트','뉴스','신용잔고','정버핏모임','나의 반성일기','당신들의 반성일기'];
const dimensions=[[320,640],[360,740],[390,844],[430,932],[844,390]];
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<=1,message+' '+a+' / '+b);
async function fit(page,selector){return page.locator(selector).evaluate(n=>{const r=n.getBoundingClientRect();return {x:r.left,width:r.width,height:r.height,top:r.top,bottom:r.bottom};});}
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
async function row(page,selector,minWidth,minHeight){
 const positions=await page.locator(selector).evaluateAll(elements=>elements.map(n=>{
  const r=n.getBoundingClientRect();return [r.left,r.right,r.top,r.height,innerWidth];
 }));
 assert.ok(positions.length>0&&positions.every((p,i)=>p[0]>=0&&p[1]<=p[4]+1&&p[1]-p[0]>=minWidth&&p[3]>=minHeight&&
  (i===0||p[0]>=positions[i-1][1]-.5&&Math.abs(p[2]-positions[0][2])<=1)),JSON.stringify(positions));
}
async function fullscreen(page,width,height){
 await page.locator('#chart-expand').tap(); await page.locator('body.chart-focus').waitFor();
 await page.waitForTimeout(170);
 const box=await fit(page,plot),dock=await fit(page,'.chart-mobile-dock');
 if(process.env.MOBILE_SCREENSHOTS==='1')await page.screenshot({path:'outputs/chart-mobile-ui-'+width+'.png'});
 if(height>=530)assert.ok(box.bottom<=dock.top+1,JSON.stringify({width,height,box,dock}));
 else{
  const result=await page.locator('#stock-chart').evaluate(host=>{
   const svg=host.querySelector('.guide-plot-scroll>svg');
   host.scrollTop=Math.max(0,Math.ceil(svg.getBoundingClientRect().bottom-host.getBoundingClientRect().bottom));
   return svg.getBoundingClientRect().bottom<=host.getBoundingClientRect().bottom+1;
  });
  assert.ok(result);
 }
 for(const key of ['watchlist','settings','dashboard']){
  await page.locator('[data-workspace-open='+key+']').tap();
  const panel=page.locator('[data-chart-panel='+key+'][data-open=true]');
  await panel.waitFor();await panel.locator('.chart-panel-heading button').tap();await panel.waitFor({state:'hidden'});
 }
 await page.locator('#chart-expand').tap();await page.waitForFunction(()=>!document.body.classList.contains('chart-focus'));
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
 if(process.env.MOBILE_BASELINE==='1'){
  const output=[];
  for(const [width,height] of dimensions){
   const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
   await p.goto(chart);await p.locator(plot).waitFor({timeout:26000});
   output.push([width,height,(await fit(p,plot)).height,(await fit(p,'header')).height]);
   await p.close();
  }
  console.log(JSON.stringify(output));process.exitCode=0;
 }else{
  const errors=[];
  for(const [width,height] of dimensions){
   const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
   p.on('pageerror',e=>errors.push(e.message));
   await p.addInitScript(()=>{Element.prototype.requestFullscreen=()=>Promise.reject(new Error('Unavailable'));
    localStorage.setItem('chart-display-v1',JSON.stringify({selected:'custom',custom:{rsi:true}}));});
   await p.goto(chart);await p.locator(plot).waitFor({timeout:26000});await noOverflow(p);
   const nav=p.locator('header nav[data-mobile-nav]'),more=nav.getByRole('button',{name:/더보기/});
   assert.deepEqual(await nav.locator(':scope>a').allTextContents(),['시장 한눈에','시장 현황','차트']);
   assert.equal(await nav.locator('[aria-current=page]').textContent(),'차트');
   await more.tap();const menu=p.locator('#nav-more');
   assert.deepEqual(await menu.locator('a:not([hidden])').allTextContents(),allowed);
   const rect=await fit(p,'#nav-more');assert.ok(rect.x>=0&&rect.x+rect.width<=width&&rect.bottom<=height,JSON.stringify(rect));
   const hit=await menu.locator('a').first().evaluate(a=>{const r=a.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('a')===a&&r.height>=44;});
   assert.ok(hit);await p.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
   await row(p,'.guide-tabs button',41,36);await row(p,'.chart-session-tabs button',43,36);
   for(const s of ['.guide-drawing-tools>summary','.chart-tool-menu>summary','#chart-expand','#chart-refresh']){
    const r=await fit(p,s);assert.ok(r.width>=44&&r.height>=44,s+JSON.stringify(r));
   }
   const tools=p.locator('.chart-tool-menu summary');await tools.tap();
   for(const s of ['#chart-range-select','#chart-display-preset','#chart-matrix-toggle'])assert.equal(await p.locator('.chart-tool-actions '+s).isVisible(),true);
   await tools.tap();
   await p.locator('[data-chart-session=all]').tap();
   assert.equal(await p.locator('[data-chart-session=all]').getAttribute('aria-pressed'),'true');
   const start=await fit(p,plot);
   await tapExtended(p,p.locator(plot));
   const read=p.locator('[data-selected-candle] .guide-mobile-candle');await read.waitFor({timeout:5000});
   assert.match(await read.innerText(),/프리장|애프터장/);assert.match(await read.innerText(),/거래량/);
   assert.equal(await read.locator('.guide-mobile-ohlc b').count(),4);
   near((await fit(p,plot)).height,start.height,'chart height after selection');
   await p.locator('[data-chart-session=regular]').tap();
   await p.locator('[data-guide-frame=fiveMinute]').tap();await p.locator('[data-guide-frame=fiveMinute][aria-pressed=true]').waitFor();
   if(width===390){
    await p.locator(plot).scrollIntoViewIfNeeded();
    const box=await fit(p,plot),x=box.x+120,y=Math.min(box.top+66,height-60),cdp=await p.context().newCDPSession(p);
    const touch=(type,px)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:px,y}]});
    await touch('touchStart',x);await p.waitForTimeout(390);
    const viewStart=await p.locator(plot).getAttribute('data-view-start');
    const initial=await p.locator('[data-chart-cursor]').getAttribute('data-as-of');
    await touch('touchMove',x+38);await touch('touchEnd',0);
    assert.equal(await p.locator(plot).getAttribute('data-view-start'),viewStart);
    assert.notEqual(await p.locator('[data-chart-cursor]').getAttribute('data-as-of'),initial);
    assert.match(await p.locator('[data-selected-candle] .guide-mobile-time').innerText(),/정규장.*거래량/s);
   }
   await fullscreen(p,width,height);await noOverflow(p);
   if(width===390){
    await p.locator('#chart-expand').tap();
    await p.setViewportSize({width:844,height:390});
    await p.waitForTimeout(180);await noOverflow(p);
    await p.setViewportSize({width,height});
    await p.waitForTimeout(180);
    assert.ok((await fit(p,plot)).bottom<=(await fit(p,'.chart-mobile-dock')).top+1);
    await p.locator('#chart-expand').tap();
   }
   console.log(width+'×'+height+' chart and menu OK');
   await p.close();
  }
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  await p.goto(chart);await p.locator(plot).waitFor({timeout:26000});
  assert.equal(await p.locator('header nav[data-mobile-nav]').count(),0);
  assert.equal(await p.locator('#nav-more').count(),0);
  assert.equal(await p.locator('.guide-mobile-readout').isVisible(),false);
  assert.equal(await p.locator('.chart-tool-menu').isVisible(),false);
  assert.equal(await p.locator('#chart-range-select').isVisible(),true);
  await p.close();
  const config=await (await fetch(new URL('site.config.json',base))).json();
  for(const owner of [false,true]){
   const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   const id=owner?config.journalOwnerId:'11111111-1111-4111-8111-111111111111',exp=Math.floor(Date.now()/1000)+3600;
   const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp,role:'authenticated',aud:'authenticated'}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.')+'.test';
   await c.addInitScript(({key,id,exp,token})=>localStorage.setItem(key,JSON.stringify({access_token:token,refresh_token:'test',token_type:'bearer',expires_at:exp,expires_in:3600,user:{id,aud:'authenticated',role:'authenticated',app_metadata:{provider:'github'},user_metadata:{}}})),
    {key:'sb-'+new URL(config.supabase.url).hostname.split('.')[0]+'-auth-token',id,exp,token});
   const p=await c.newPage();
   await p.goto(new URL('lounge.html',base).href);
   await p.locator('#signout').waitFor();
   const nav=p.locator('header nav'),more=nav.getByRole('button',{name:/더보기/});
   assert.equal(await nav.locator('[aria-current=page]').textContent(),'시장 한눈에');
   await more.tap();assert.equal(await nav.locator('[data-private]').isVisible(),owner);
   await nav.getByRole('link',{name:'뉴스',exact:true}).tap();await p.waitForURL('**/news.html');
   await p.locator('#signout').waitFor();assert.equal(await more.evaluate(n=>n.classList.contains('is-current')),true);
   await more.tap();assert.equal(await nav.locator('[data-private]').isVisible(),owner);
   assert.equal(await nav.locator('[aria-current=page]').textContent(),'뉴스');
   await p.setViewportSize({width:1440,height:850});
   assert.equal(await nav.locator('[data-private]').evaluate(n=>!n.hidden),owner);
   await c.close();
  }
  assert.deepEqual(errors,[]);console.log('Desktop layout and mobile authenticated menu roles OK');
 }
}finally{await browser.close();}
