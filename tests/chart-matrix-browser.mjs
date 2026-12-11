import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {analyzeStrategy} from '../strategy-core.mjs';
import {analyzeAuction,auctionAt} from '../chart-auction-core.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const base=process.env.TEST_SITE_URL||'http://127.0.0.1:5183/preview/';
const chrome=process.env.CHROME_EXECUTABLE||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const symbols=[
  ['삼성전자','','주봉'],['NQ=F','?market=FUT&symbol=NQ%3DF','4시간봉'],
  ['SOXL','?market=US&symbol=SOXL&exchange=AMEX','5분봉'],
  ['QQQ','?market=US&symbol=QQQ&exchange=NASDAQ','30분봉'],['BTC','?market=CRYPTO&symbol=BTC-USD','1시간봉']
];
const frames=['oneHour','thirtyMinute','fifteenMinute','fiveMinute'];
const browser=await chromium.launch({headless:true,executablePath:chrome});
const plot='.matrix-plot svg[role=img]';
const firstPlot='.guide-plot-scroll svg[role=img]';
const order=page=>page.locator('.chart-matrix-card').evaluateAll(cards=>cards.map(card=>card.dataset.frame));
const view=page=>page.locator(plot).evaluateAll(nodes=>nodes.map(p=>p.dataset.viewEnd));
const priceLayer='[data-current-price]';
async function checkPriceLabels(charts,unit){
  const checks=await charts.evaluateAll(nodes=>nodes.map(svg=>{
    const group=svg.querySelector('[data-current-price]');
    if(!group)return null;
    const badge=group.querySelector('rect'),label=group.querySelector('[data-current-price-label]');
    const bounds=badge.getBoundingClientRect(),text=label.getBoundingClientRect(),plot=svg.getBoundingClientRect();
    const overlaps=(a,b)=>a.top<b.bottom&&a.bottom>b.top&&a.left<b.right&&a.right>b.left;
    return {label:label.textContent,price:Number(group.dataset.priceValue),
      fits:text.left>=bounds.left&&text.right<=bounds.right&&text.right<=plot.right,
      clear:[...svg.querySelectorAll('[data-price-tick]')].every(tick=>!overlaps(tick.getBoundingClientRect(),bounds))};
  }));
  assert.ok(checks.length&&checks.every(row=>row?.price>0&&row.label.endsWith(' '+unit)&&row.fits&&row.clear),
    JSON.stringify(checks));
}
const matrixToggle=async(page,mobile)=>{
  if(mobile)await page.locator('.chart-tool-menu summary').click();
  await page.locator('#chart-matrix-toggle').click();
  await page.locator(plot).nth(3).waitFor({timeout:24000});
};
const selectPreset=async(page,name,mobile)=>{
  const picker=page.locator('#chart-display-preset');
  if(mobile&&!await picker.isVisible())await page.locator('.chart-tool-menu summary').click();
  await picker.selectOption(name);
  if(mobile&&await picker.isVisible())await page.locator('.chart-tool-menu summary').click();
};
async function checkMobileTools(page){
  const toggle=page.locator('.chart-tool-menu summary'),panel=page.locator('.chart-tool-actions');
  await toggle.scrollIntoViewIfNeeded();
  const geometry=()=>page.locator(firstPlot).evaluate(svg=>({
    left:svg.getBoundingClientRect().left,width:svg.getBoundingClientRect().width,scrollX:window.scrollX
  }));
  const before=await geometry();
  await toggle.tap();
  const bounds=await panel.evaluate(el=>{
    const b=el.getBoundingClientRect();
    const controls=[...el.children].filter(child=>getComputedStyle(child).display!=='none');
    return {left:b.left,right:b.right,viewport:document.documentElement.clientWidth,
      fits:controls.every(control=>{const r=control.getBoundingClientRect();return r.left>=b.left&&r.right<=b.right;})};
  });
  assert.ok(bounds.left>=0&&bounds.right<=bounds.viewport&&bounds.fits,JSON.stringify(bounds));
  assert.deepEqual(await geometry(),before);
  await toggle.press('Escape');
  assert.equal(await panel.isVisible(),false);
}
await mkdir('outputs',{recursive:true});
try{
  const bars=Array.from({length:63},(_,i)=>{
    const close=[98.4,99.2,100.1,99.4,98.8,97.9,98][i%7];
    return {asOf:new Date(Date.UTC(2026,9,3+i)).toISOString().slice(0,10),
      open:close,close,high:close+.25,low:close-.25,volume:1000};
  });
  const guide=analyzeStrategy(bars),entry=guide.frames.at(-9),exit=guide.frames.at(-6);
  guide.frames.forEach(row=>{row.signals=[];row.trade=null;});
  entry.signals=['breakoutEntry'];exit.signals=['exit'];
  guide.events=[
    {asOf:entry.asOf,key:'breakoutEntry',close:entry.close,reason:'테스트 진입'},
    {asOf:exit.asOf,key:'exit',close:exit.close,reason:'직전 추적 손절선 98. 목표 도달과 같은 봉이면 체결 순서 미확인.'}
  ];
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:{width:mobile?390:1366,height:mobile?844:768},hasTouch:mobile,isMobile:mobile});
    try{
      if(mobile)await page.addInitScript(()=>localStorage.setItem('chart-display-v1',JSON.stringify({selected:'auction'})));
      let price=99.31;
      await page.route('**/functions/v1/stock-chart?**',route=>route.fulfill({json:{
        market:'US',symbol:'MSFT',currency:'USD',frame:'daily',liveVersion:2,exchange:'NASDAQ',
        guide,bars,collectedAt:new Date().toISOString(),frameInfo:{timeframe:'1d',status:'ok'},
        quote:{status:'ok',market:'US',symbol:'MSFT',currency:'USD',price,changePercent:price>99?1:-1,asOf:new Date().toISOString(),delayMinutes:0},
      }}));
      await page.goto(new URL('charts.html?market=US&symbol=MSFT&exchange=NASDAQ',base).href);
      const chart=page.locator(firstPlot),picker=page.locator('#chart-display-preset');
      await chart.waitFor();
      await checkPriceLabels(chart,'USD');
      assert.match(await chart.locator(priceLayer).getAttribute('aria-label'),/현재가 99.31 USD.*최근 마감봉 종가/);
      assert.equal(await chart.locator(priceLayer).getAttribute('data-direction'),'up');
      assert.match(await page.locator('.guide-inspect').textContent(),/이평: .*구조: /);
      assert.equal(await picker.inputValue(),'basic');
      assert.equal(await picker.locator('[value=entry]').count(),0);
      assert.equal(await picker.locator('[value=auction]').count(),0);
      const mark=chart.locator('[data-entry-marker]');
      assert.equal(await mark.count(),1);
      assert.ok((await mark.locator('[data-guide-signal-label]').textContent()).length>0);
      const details=page.locator('.guide-chart-detail');
      if(!mobile){
        await mark.locator('circle').last().hover();
        assert.match(await details.textContent(),/테스트 진입/);
        assert.equal(await details.getAttribute('data-pinned'),'false');
      }
      await mark.locator('circle').last().click();
      assert.match(await details.textContent(),/테스트 진입/);
      assert.equal(await details.getAttribute('data-pinned'),'true');
      assert.equal(await page.locator('dialog[open]').count(),0);
      await details.getByRole('button',{name:'차트 상세 닫기'}).click();
      assert.equal(await details.isVisible(),false);
      const height=()=>chart.evaluate(n=>n.getBoundingClientRect().height);
      const before=await height();
      await page.evaluate(()=>scrollTo(0,180));
      await page.waitForFunction(()=>window.scrollY>50);
      await page.waitForTimeout(250);
      assert.equal(await height(),before);
      price=98.72;
      await page.locator('#chart-refresh').click();
      await page.waitForFunction(()=>!document.querySelector('#chart-refresh').disabled);
      assert.equal(await chart.locator(priceLayer).getAttribute('data-price-value'),'98.72');
      assert.equal(await chart.locator(priceLayer).getAttribute('data-direction'),'down');
      assert.equal(await height(),before);
      assert.match(await page.locator('.guide-ended-result').textContent(),/종료 수익률 · 봉 가격 기준/);
      assert.doesNotMatch(await page.locator('#chart-dashboard').textContent(),/체결 순서 미확인/);
      assert.equal(await chart.locator('[data-entry-marker]').count(),1);
      assert.match((await chart.locator('[data-auction-zone-label]').allTextContents()).join(' / '),/지지 매물대.*저항 매물대/);
      const support=chart.locator('[data-auction-zone-label]').filter({hasText:'지지 매물대'});
      await support.click();
      assert.match(await details.textContent(),/지지 매물대.*접촉/s);
      assert.equal(await page.locator('dialog[open]').count(),0);
      await selectPreset(page,'trend',mobile);
      await checkPriceLabels(chart,'USD');
      assert.equal(await chart.locator('[data-auction-bands]').count(),0);
      const lines=chart.locator('[data-structure-line=horizontal]');
      const captions=chart.locator('[data-structure-line-label=horizontal]');
      assert.ok(await lines.count()>0&&await lines.count()<=4);
      assert.equal(await lines.count(),await captions.count());
      assert.ok((await captions.allTextContents()).every(text=>/반복 (지지|저항) [\d,.]+/.test(text)));
      if(mobile){
        await checkMobileTools(page);
        await page.setViewportSize({width:320,height:700});
        await checkMobileTools(page);
        await page.locator('#chart-expand').click();
        await page.waitForFunction(()=>document.body.classList.contains('chart-focus'));
        await checkMobileTools(page);
      }else assert.equal(await page.locator('.chart-tool-menu').isVisible(),false);
    }finally{await page.close();}
  }
  {
    const bar=(i,close=100,extra={})=>({asOf:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),
      open:close-.2,high:close+.5,low:close-.5,close,volume:100,...extra});
    const bars=[...Array.from({length:205},(_,i)=>bar(i)),
      ...Array.from({length:37},(_,i)=>{
        const close=100+Math.sin(i*Math.PI/4)*(9.7-.15*i);
        return bar(205+i,close,{open:close-.1,high:close+.2,low:close-.2});
      }),bar(242,108,{open:106,high:109,low:105,volume:250})];
    const guide=analyzeStrategy(bars);
    assert.ok(guide.events.some(event=>event.key==='triangleEntry'));
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    try{
      await page.route('**/functions/v1/stock-chart?**',route=>route.fulfill({json:{
        market:'US',symbol:'MSFT',currency:'USD',frame:'daily',liveVersion:2,exchange:'NASDAQ',
        guide,bars,collectedAt:new Date().toISOString(),frameInfo:{timeframe:'1d',status:'ok'},
      }}));
      await page.goto(new URL('charts.html?market=US&symbol=MSFT&exchange=NASDAQ',base).href);
      await page.locator(firstPlot).waitFor();
      await page.locator('[data-pattern-shape=triangle][data-pattern-state=breakout] polygon').waitFor();
      assert.match(await page.locator('[data-entry-marker=triangle] [data-guide-signal-label]').textContent(),/삼각수렴 돌파/);
    }finally{await page.close();}
  }
  console.log('Default auction overlay, inline chart details, trend labels and triangle breakout geometry verified.');
  {
    let seed=30;
    const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
    const bars=Array.from({length:66},(_,i)=>{
      const close=i===65?100:100+(random()-.5)*2.8;
      return {asOf:new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10),open:close,close,
        high:close+.02+random()*.4,low:close-.02-random()*.4,volume:1000};
    });
    const {support,resistance}=auctionAt(analyzeAuction(bars,'1d'));
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    try{
      await page.route('**/functions/v1/stock-chart?**',route=>route.fulfill({json:{
        market:'US',symbol:'MSFT',currency:'USD',frame:'daily',liveVersion:2,exchange:'NASDAQ',
        guide:analyzeStrategy(bars),bars,collectedAt:new Date().toISOString(),frameInfo:{timeframe:'1d',status:'ok'},
      }}));
      await page.goto(new URL('charts.html?market=US&symbol=MSFT&exchange=NASDAQ',base).href);
      const chart=page.locator(firstPlot);
      const band=kind=>chart.locator('[data-auction-zone-kind='+kind+']');
      const bounds=async kind=>[Number(await band(kind).getAttribute('data-zone-lower')),
        Number(await band(kind).getAttribute('data-zone-upper'))];
      assert.deepEqual(await bounds('support'),[support.lower,resistance.lower]);
      assert.deepEqual(await bounds('mixed'),[resistance.lower,support.upper]);
      assert.deepEqual(await bounds('resistance'),[support.upper,resistance.upper]);
      await chart.locator('[data-auction-zone-label]').filter({hasText:'지지·저항 혼재'}).click();
      assert.match(await page.locator('.guide-chart-detail').textContent(),/원래 지지.*원래 저항.*방향 판단을 보류/s);
    }finally{await page.close();}
  }
  {
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    try{
      const ts=Date.parse('2026-12-04T19:00:00Z')/1000;
      const series=(minutes,length)=>({sourceThrough:new Date(ts*1000).toISOString(),
        rows:Array.from({length},(_,i)=>{
          const end=ts-(length-1-i)*minutes*60;
          const close=[98.4,99.2,100.1,99.4,98.8,97.9,98][i%7];
          return [end-minutes*60,end,close,close+.25,close-.25,close,1000,0,0,new Date(end*1000).toISOString().slice(0,10)];
        })});
      const payload={schemaVersion:1,status:'ok',market:'US',symbol:'SOXX',currency:'USD',providerSymbol:'SOXX',
        exchange:'NASDAQ',timezone:'America/New_York',collectedAt:new Date(ts*1000).toISOString(),
        frames:{daily:series(1440,250),oneHour:series(60,400),thirtyMinute:series(30,400),
          fifteenMinute:series(15,400),fiveMinute:series(5,600)}};
      let price=98.72,extendedSession;
      await page.clock.install({time:new Date('2026-12-07T13:25:00Z')});
      await page.route('**/functions/v1/chart-intraday?**',async route=>{
        const collectedAt=await page.evaluate(()=>new Date().toISOString());
        await route.fulfill({json:{...payload,collectedAt,extendedSession:extendedSession?{...extendedSession,collectedAt}:undefined,
          quote:{market:'US',symbol:'SOXX',currency:'USD',status:'ok',price,changePercent:price>99?2:-1,
            asOf:new Date(ts*1000+(price>99?30000:0)).toISOString()}}});
      });
      await page.goto(new URL('charts.html?market=US&symbol=SOXX&exchange=NASDAQ&frame=15m',base).href);
      await page.locator(firstPlot).waitFor();
      await matrixToggle(page,false);
      const plots=page.locator(plot);
      await checkPriceLabels(plots,'USD');
      const before=await view(page);
      price=170.23;
      await page.clock.fastForward(31000);
      await page.waitForFunction(()=>document.querySelectorAll('.matrix-plot [data-price-value="170.23"]').length===4);
      assert.deepEqual(await view(page),before);
      await checkPriceLabels(plots,'USD');
      await page.locator('[data-matrix-action=back]').click();
      assert.equal(await plots.first().locator(priceLayer).count(),0);
      assert.ok(Number(await plots.first().getAttribute('data-price-max'))<170.23);
      await page.locator('[data-matrix-action=latest]').click();
      assert.equal(await plots.first().locator(priceLayer).getAttribute('data-price-value'),'170.23');
      const premarket='[data-premarket-price]';
      const identity={market:'US',symbol:'SOXX',currency:'USD',status:'ok'};
      extendedSession={...identity,session:'pre',state:'open',sessionDate:'2026-12-07',price:98.73,changePercent:.01,
        intervalMinutes:5,candles:[{at:'2026-12-07T13:15:00Z',open:98.51,high:98.88,low:98.42,close:98.60},
          {at:'2026-12-07T13:20:00Z',open:98.60,high:99.15,low:98.55,close:98.73}],
        asOf:'2026-12-07T13:20:00Z',regularClose:{...identity,sessionDate:'2026-12-04',price:98.72,asOf:'2026-12-04T21:00:00Z'}};
      await page.clock.fastForward(31000);
      await page.waitForFunction(()=>document.querySelectorAll('.matrix-plot [data-premarket-price]').length===4);
      assert.deepEqual(await plots.evaluateAll(charts=>charts.map(chart=>chart.querySelectorAll('[data-premarket-candle]').length)),[1,1,1,2]);
      assert.ok(await plots.evaluateAll(charts=>charts.every(chart=>{
        const [a,b]=[...chart.querySelectorAll('[data-current-price-badge]')].map(node=>node.getBoundingClientRect());
        return a&&b&&(a.bottom<=b.top||b.bottom<=a.top);
      })));
      extendedSession={...extendedSession,candles:[extendedSession.candles[0],{...extendedSession.candles[1],high:102.50}]};
      await page.clock.fastForward(31000);
      await page.waitForFunction(()=>[...document.querySelectorAll('.matrix-plot [data-premarket-candle]')].filter(el=>el.getAttribute('aria-label').includes('고 102.50')).length===4);
      extendedSession={...extendedSession,price:170.15,changePercent:72.36,asOf:'2026-12-07T13:24:00Z'};
      await page.clock.fastForward(31000);
      await page.waitForFunction(()=>document.querySelectorAll('.matrix-plot [data-premarket-price][data-price-value="170.15"]').length===4);
      assert.deepEqual(await view(page),before);
      await page.locator('[data-matrix-action=back]').click();
      assert.equal(await plots.first().locator(premarket).count(),0);
      assert.equal(await plots.first().locator('[data-premarket-candle]').count(),0);
      assert.ok(Number(await plots.first().getAttribute('data-price-max'))<170.15);
      await page.locator('[data-matrix-action=latest]').click();
      assert.equal(await plots.first().locator(premarket).getAttribute('data-price-value'),'170.15');
      const preset=await page.locator('#chart-display-preset').inputValue();
      await page.locator('[data-matrix-fullscreen]').click();
      await page.locator('[data-workspace-open=settings]').click();
      await page.locator('[data-display-toggle=currentPrice]').uncheck();
      assert.equal(await page.locator('.matrix-plot '+priceLayer).count(),0);
      assert.equal(await page.locator('.matrix-plot '+premarket).count(),0);
      assert.equal(await page.locator('#chart-display-preset').inputValue(),preset);
      await page.locator('[data-display-toggle=currentPrice]').check();
      await page.keyboard.press('Escape');
      await checkPriceLabels(plots,'USD');
      assert.equal(await page.locator('.matrix-plot '+premarket).count(),4);
      const prior={session:'post',sessionDate:'2026-12-04',sessionStart:'16:00',sessionEnd:'20:00',
        candles:[{at:'2026-12-04T21:00:00Z',open:98,high:99,low:97,close:98.5}]};
      extendedSession={...extendedSession,history:[prior,{session:'pre',sessionDate:extendedSession.sessionDate,candles:extendedSession.candles}]};
      await page.clock.fastForward(31000);
      await page.waitForFunction(()=>document.querySelectorAll('.matrix-plot [data-afterhours-candle]').length===4);
      await page.clock.fastForward(65*60000);
      await page.waitForFunction(()=>document.querySelectorAll('.matrix-plot [data-premarket-price]').length===0);
      assert.equal(await page.locator('.matrix-plot [data-premarket-candle]').count(),5);
      assert.equal(await page.locator('.matrix-plot [data-afterhours-candle]').count(),4);
    }finally{await page.close();}
  }
  console.log('Quote-only and premarket-only matrix refresh, distinct session labels, historical axis and price visibility verified.');
  for(const [symbol,query,frame] of symbols){
    for(const mobile of [false,true]){
      const page=await browser.newPage({viewport:{width:mobile?390:1366,height:mobile?844:768},hasTouch:mobile,isMobile:mobile});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(new URL('charts.html'+query,base).href,{waitUntil:'domcontentloaded'});
      try {
        await page.locator(firstPlot).waitFor({timeout:24000});
        const instruments=['NQ=F','BTC'].includes(symbol);
        const unit=symbol==='NQ=F'?'pt':symbol==='삼성전자'?'KRW':'USD';
        await checkPriceLabels(page.locator(firstPlot),unit);
        assert.match(await page.locator('#chart-latest-price').textContent(),instruments&&symbol==='NQ=F'?/pt/:/USD|KRW/);
        if(symbol==='NQ=F')assert.match(await page.locator('.guide-entry-review').textContent(),/분석 기준가 [\d,.]+ pt/);
        const averages=await page.locator(firstPlot+' [data-guide-line]').evaluateAll(nodes=>nodes.map(n=>n.dataset.guideLine));
        assert.ok(averages.includes('ema21')&&averages.includes('ema55'));
        assert.ok(!averages.includes('ema8'));
        await page.getByRole('button',{name:frame,exact:true}).click();
        await page.locator(firstPlot).waitFor({timeout:24000});
        await checkPriceLabels(page.locator(firstPlot),unit);
        await page.locator('#chart-expand').click();
        await page.waitForFunction(()=>document.body.classList.contains('chart-focus'));
        await checkPriceLabels(page.locator(firstPlot),unit);
        await page.locator('#chart-expand').click();
        await matrixToggle(page,mobile);
        assert.deepEqual(await order(page),frames);
        assert.equal(await page.locator('.guide-tabs').count(),0);
        assert.equal(await page.locator('[data-chart-panel=dashboard]').isVisible(),false);
        await page.locator('[data-matrix-fullscreen]').click();
        await page.waitForFunction(()=>document.body.classList.contains('chart-focus'));
        if(!mobile)await page.waitForFunction(selector=>[...document.querySelectorAll(selector)].every(p=>p.getBoundingClientRect().bottom<=innerHeight-40),plot);
        else await page.waitForFunction(selector=>[...document.querySelectorAll(selector)].every(p=>p.getBoundingClientRect().height<=365),plot);
        const positions=await page.locator(plot).evaluateAll(nodes=>nodes.map(p=>p.getBoundingClientRect().toJSON()));
        if(mobile){
          assert.ok(positions.every(b=>Math.abs(b.left-positions[0].left)<2));
          assert.ok(positions[1].top>=positions[0].bottom);
        }else{
          assert.ok(positions[1].left>positions[0].left&&positions[2].top>=positions[0].bottom);
          if(symbol==='삼성전자')await page.screenshot({path:'outputs/chart-matrix-desktop.png'});
        }
        assert.equal(await page.locator('[data-auction-bands]').count(),4);
        await checkPriceLabels(page.locator(plot),unit);
        for(const heading of await page.locator('.matrix-card-signal').allTextContents())assert.match(heading,/이평: .*구조: /);
        await page.getByRole('button',{name:'시간봉 요약·검증'}).click();
        const dialog=page.getByRole('dialog',{name:'다중 시간봉 분석'});
        assert.equal(await dialog.locator('.auction-overview-grid p').count(),4);
        for(const kind of ['alignment','structure','event','confirmation'])
          assert.equal(await dialog.locator('[data-auction-readout='+kind+']').count(),4);
        if(symbol==='NQ=F'){
          assert.ok(!(await dialog.textContent()).includes('USD'));
          assert.match(await page.locator('.matrix-status').textContent(),/원본 누락/);
        }
        await dialog.getByText('같은 기간의 시간봉별 검증').click();
        await dialog.locator('tbody tr').last().waitFor();
        assert.equal(await dialog.locator('tbody tr').count(),4);
        await dialog.getByLabel('검증 관찰 시간').selectOption('6');
        await dialog.getByRole('button',{name:'닫기'}).click();
        await page.getByRole('button',{name:'1시간봉 확대'}).click();
        assert.equal(await page.locator(plot+':visible').count(),1);
        await page.getByRole('button',{name:'1시간봉 축소'}).click();
        if(!mobile){
          const old=await view(page);
          await page.locator('[data-matrix-action=back]').click();
          const independent=await view(page);
          assert.notEqual(independent[0],old[0]);
          assert.deepEqual(independent.slice(1),old.slice(1));
          await page.getByRole('button',{name:'시간 동기화',exact:true}).click();
          await page.waitForFunction(selector=>[...document.querySelectorAll(selector)].slice(1).every(n=>n.dataset.follow==='false'),plot);
          const synchronized=await view(page);
          assert.ok(synchronized.every(x=>Math.abs(Date.parse(x)-Date.parse(synchronized[0]))<=3600e3));
          const first=page.locator(plot).first();
          await first.press('End');
          await page.waitForFunction(()=>document.querySelectorAll('.matrix-plot [data-chart-cursor][visibility=visible]').length>=2);
          await page.getByRole('button',{name:'십자선 동기화',exact:true}).click();
          assert.equal(await page.locator('.matrix-plot [data-chart-cursor][visibility=visible]').count(),1);
          await page.locator('#chart-refresh').click();
          await page.waitForFunction(()=>!document.querySelector('#chart-refresh').disabled);
          assert.deepEqual(await view(page),synchronized);
          await page.locator('#chart-title').click();
          await page.locator('#chart-stock-search').waitFor();
          await page.keyboard.press('Escape');
          await page.locator('[data-workspace-open=watchlist]').click();
          assert.equal(await page.locator('[data-chart-panel=watchlist]').getAttribute('data-open'),'true');
          await page.keyboard.press('Escape');
          if(symbol==='삼성전자'){
            await page.locator('[data-workspace-open=settings]').click();
            await page.locator('#chart-display-settings [data-display-toggle=rsi]').check();
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('.matrix-plot [data-guide-rsi]').count(),4);
            const low=()=>page.locator(plot).evaluateAll(nodes=>nodes.map(n=>n.dataset.priceMin));
            const before=await low();
            await page.locator('.matrix-plot [data-price-axis]').first().press('ArrowUp');
            const after=await low();
            assert.notEqual(after[0],before[0]);
            assert.deepEqual(after.slice(1),before.slice(1));
            await page.locator('#chart-title').click();
            await page.locator('#chart-query').fill('NQ=F');
            await page.getByRole('option',{name:/NQ=F/}).first().click();
            await page.locator(plot).nth(3).waitFor({timeout:24000});
            assert.match(await page.locator('#chart-title').textContent(),/NQ=F/);
            assert.equal(await page.locator('body.chart-focus').count(),1);
          }
        }
        if(mobile&&symbol==='삼성전자'){
          await page.screenshot({path:'outputs/chart-matrix-mobile.png'});
          const cdp=await page.context().newCDPSession(page);
          const y=await page.locator(plot).first().evaluate(n=>Math.floor(n.getBoundingClientRect().top+160));
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:130,y}]});
          for(let step=1;step<=8;step++){
            await page.waitForTimeout(35);
            await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:130,y:y-step*30}]});
          }
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
          await page.waitForFunction(()=>document.querySelector('.chart-center').scrollTop>80);
          await page.locator('.chart-center').evaluate(n=>n.scrollTop=0);
        }
        await page.locator('[data-matrix-fullscreen]').click();
        await page.waitForFunction(()=>!document.body.classList.contains('chart-focus'));
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({symbol,mobile,frame,fullscreen:true,auction:true,comparison:true,sync:!mobile}));
      }catch(error){
        throw new Error(symbol+' '+(mobile?'mobile':'desktop')+' · '+await page.locator('#chart-status').textContent()+' · '+errors.join(' / '),{cause:error});
      }finally{await page.close();}
    }
  }
  const page=await browser.newPage();
  await page.route('**/functions/v1/chart-intraday?**',route=>route.fulfill({status:502,json:{status:'source_unavailable'}}));
  await page.goto(new URL('charts.html?market=FUT&symbol=NQ%3DF',base).href);
  await page.getByText('이 종목의 차트 제공이 지연되거나 지원되지 않습니다.',{exact:false}).waitFor();
  assert.equal(await page.locator(firstPlot).count(),0);
  await page.close();
  console.log('Intraday timeout / provider failure shows an empty chart with retry text.');
}finally{await browser.close();}
