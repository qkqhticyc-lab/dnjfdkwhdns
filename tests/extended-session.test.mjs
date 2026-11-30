import test from'node:test';import assert from'node:assert/strict';
import{parseUsSession,collectUsSession,usSessionChoice}from'../premarket-core.mjs';
import{parseNxtSession,collectNxtSession,collectExtendedSession,retainExtendedSession}from'../extended-session-core.mjs';
const raw=(dates,prices,meta={})=>({chart:{result:[{meta:{symbol:'AAPL',currency:'USD',exchangeTimezoneName:'America/New_York',chartPreviousClose:1,...meta},timestamp:dates.map(s=>Date.parse(s)/1000),indicators:{quote:[{close:prices}]}}]}}),time=s=>new Date(s);
test('US after-hours uses same-day regular close and excludes premarket/regular/overnight prices',()=>{
 const r=raw(['2026-11-30T09:00Z','2026-11-30T20:55Z','2026-11-30T21:00Z','2026-11-30T22:00Z','2026-12-01T01:05Z'],[90,100,101,103,80],{regularMarketTime:Date.parse('2026-11-30T21:00:01Z')/1000,regularMarketPrice:100.5});
 const d=parseUsSession(r,'AAPL',time('2026-12-01T02:00Z'),'post');assert.equal(d.sessionDate,'2026-11-30');assert.equal(d.price,103);assert.equal(d.points.length,2);assert.equal(d.referencePrice,100.5);assert.equal(d.state,'closed');assert.equal(d.referenceLabel,'당일 정규장 종가 대비');assert.equal(d.sessionStart,'16:00');assert.equal(d.sessionEnd,'20:00');
 assert.equal(parseUsSession(raw(['2026-11-30T21:10Z'],[103]),'AAPL',time('2026-11-30T22:00Z'),'post').changePercent,null);
});
test('US switches at local session boundaries including DST and early closes',()=>{
 for(const[at,expected]of[['2026-11-30T08:59Z','post'],['2026-11-30T09:00Z','pre'],['2026-11-30T20:59Z','pre'],['2026-11-30T21:00Z','post'],['2026-07-01T19:59Z','pre'],['2026-07-01T20:00Z','post'],['2026-11-27T18:00Z','post']])assert.equal(usSessionChoice(time(at)),expected,at);
 const d=parseUsSession(raw(['2026-11-27T17:55Z','2026-11-27T18:00Z','2026-11-27T19:00Z','2026-11-27T22:05Z'],[100,101,102,103]),'AAPL',time('2026-11-28T00:00Z'),'post');assert.equal(d.points.length,2);assert.equal(d.referencePrice,100);assert.equal(d.price,102);assert.equal(d.sessionStart,'13:00');assert.equal(d.sessionEnd,'17:00');
});
test('an active session without current-day observations is unavailable, never a previous session shown as live',async()=>{
 const fetcher=async()=>({ok:true,json:async()=>raw(['2026-11-27T09:00Z','2026-11-27T17:55Z','2026-11-27T18:10Z'],[101,102,103])});
 const pre=await collectUsSession({market:'US',symbol:'AAPL'},fetcher,time('2026-11-30T10:00Z'));assert.equal(pre.status,'unavailable');assert.equal(pre.session,'pre');assert.equal(pre.sessionDate,'2026-11-30');const post=await collectUsSession({market:'US',symbol:'AAPL'},fetcher,time('2026-11-30T22:00Z'));assert.equal(post.status,'unavailable');assert.equal(post.session,'post');
});
const chart=(venue='NXT')=>({isSuccess:true,result:{stockExchangeType:venue,lastClosePrice:100,priceInfos:[['20261130080000',101],['20261130151500',105],['20261130154000',106],['20261130154500',107],['20261130200500',108]].map(([localDateTime,currentPrice])=>({localDateTime,currentPrice}))}}),detail=(q={})=>({isSuccess:true,result:{krx:{itemCode:'005930'},nxt:{itemCode:'005930',stockExchangeType:'NXT',isNxt:true,currentPrice:108,fluctuations:'8',fluctuationsRatio:'8.00',fluctuationsType:'RISING',localTradedAt:'2026-11-30T15:46:00+09:00',...q}}});
test('NXT takes only explicitly identified after-hours observations and keeps previous-day comparison',()=>{
 const d=parseNxtSession(chart(),detail(),'005930',time('2026-11-30T07:00Z'));assert.equal(d.price,108);assert.equal(d.changePercent,8);assert.equal(d.referencePrice,100);assert.equal(d.points.length,2);assert.equal(d.sessionDate,'2026-11-30');assert.equal(d.state,'open');assert.equal(d.session,'nxt');assert.equal(d.currency,'KRW');
 const down=parseNxtSession(chart(),detail({currentPrice:98,fluctuations:'2',fluctuationsRatio:'2.00',fluctuationsType:'FALLING'}),'005930',time('2026-11-30T07:00Z'));assert.equal(down.referencePrice,100);assert.equal(down.changePercent,-2);
 assert.throws(()=>parseNxtSession(chart(),detail({itemCode:'000660'}),'005930',time('2026-11-30T07:00Z')),/identity/);
});
test('NXT handles 15:30 waiting, unsupported stocks, source failure, and an explicit NXT-only chart fallback',()=>{
 assert.equal(parseNxtSession(chart(),detail(),'005930',time('2026-11-30T06:29Z')).status,'not_applicable');assert.equal(parseNxtSession(chart(),detail(),'005930',time('2026-11-30T06:35Z')).status,'waiting');
 assert.equal(parseNxtSession(chart(),{isSuccess:true,result:{krx:{itemCode:'005930'}}},'005930',time('2026-11-30T07:00Z')).status,'not_supported');
 assert.equal(parseNxtSession(chart('KRX'),null,'005930',time('2026-11-30T07:00Z')).status,'unavailable');
 const d=parseNxtSession(chart(),null,'005930',time('2026-11-30T07:00Z'));assert.equal(d.price,107);assert.equal(d.referencePrice,100);assert.ok(Math.abs(d.changePercent-7)<1e-8);assert.equal(parseNxtSession(null,detail(),'005930',time('2026-11-30T07:00Z')).price,108);
 assert.equal(parseNxtSession(null,detail({localTradedAt:'2026-11-27T19:00:00+09:00'}),'005930',time('2026-11-30T07:00Z')).status,'unavailable');
});
test('NXT collectors never request unsupported markets or pre-close sessions and isolate optional graph failure',async()=>{
 const fail=()=>{throw Error('must not fetch')};assert.equal((await collectNxtSession({market:'KR',symbol:'005930'},fail,time('2026-11-30T06:29Z'))).status,'not_applicable');assert.equal((await collectExtendedSession({market:'JP',symbol:'7203'},fail)).status,'not_applicable');
 const calls=[],data=await collectNxtSession({market:'KR',symbol:'005930'},async u=>{calls.push(u);if(u.includes('domesticPriceByTime'))throw Error('graph unavailable');return{ok:true,json:async()=>detail()}},time('2026-11-30T07:00Z'));assert.equal(data.status,'ok');assert.equal(data.price,108);assert.equal(data.points.length,0);assert.ok(calls.some(u=>u.includes('exchangeType=NXT')));
});
test('cached observations never cross pre/post, markets, symbols, or trading dates',()=>{
 const previous={status:'ok',market:'US',symbol:'AAPL',session:'pre',sessionDate:'2026-11-30',asOf:'2026-11-30T14:00Z',price:100},failure={...previous,status:'unavailable'};assert.equal(retainExtendedSession(failure,previous).status,'stale');
 for(const changed of[{session:'post'},{symbol:'MSFT'},{market:'KR'},{sessionDate:'2026-12-01'},{status:'not_supported'},{status:'waiting'}])assert.equal(retainExtendedSession({...failure,...changed},previous).status,{...failure,...changed}.status);
 const older={...previous,asOf:'2026-11-30T13:59Z',price:99};assert.equal(retainExtendedSession(older,previous).price,100);assert.equal(retainExtendedSession({...previous,asOf:'2026-11-30T14:01Z',price:101},previous).price,101);
});
