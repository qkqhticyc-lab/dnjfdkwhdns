import assert from 'node:assert/strict';
import test from 'node:test';
import {analyzeAuction,auctionAt,auctionMetrics} from '../chart-auction-core.mjs';
import {aggregateIntradaySeries,parseIntradaySource,decodeSeries,NQ_CHART} from '../intraday-feed.mjs';

const fixture=()=>[
  ...Array.from({length:42},(_,i)=>[98.4,99.2,100.1,99.4,98.8,97.9,98][i%7]),
  98.9,100.1,102.2,102.7,101.8,100.1,99.7,99.3,100.35,99.4,97,96
].map((close,i)=>({asOf:new Date(1760000000000+i*900000).toISOString(),open:close,close,
  high:i<42&&i%7===2?100.6:close+.25,low:close-.25,bucket:0,volume:1000,durationMinutes:15}));

test('bull and bear traps require re-entry, failed recovery/retest, then a separate structure close',()=>{
  for(const bullish of [false,true]){
    const raw=fixture(),bars=bullish?raw.map(p=>({...p,close:200-p.close,open:200-p.open,high:200-p.low,low:200-p.high})):raw;
    const type=bullish?'bearTrap':'bullTrap',full=analyzeAuction(bars,'15m');
    assert.deepEqual(full.events.filter(e=>e.type===type).map(e=>[e.index,e.state]),
      [[47,'candidate'],[50,'candidate'],[52,'confirmed'],[53,'target']]);
    for(let length=1;length<=bars.length;length++){
      const prefix=analyzeAuction(bars.slice(0,length),'15m');
      assert.deepEqual(prefix.events,full.events.filter(e=>e.index<length));
      const cutoff=Date.parse(bars[length-1].asOf);
      assert.deepEqual(auctionAt(full,cutoff),auctionAt(prefix,cutoff));
    }
    const stats=auctionMetrics(full);
    assert.equal(stats.detected,1);
    assert.equal(stats.targets,1);
  }
});

test('a provisional or missing bar cannot confirm the trap',()=>{
  const bars=fixture().slice(0,53),last=bars.at(-1);
  for(const marker of ['provisional','gapBefore']){
    const snapshot=analyzeAuction([...bars.slice(0,-1),{...last,[marker]:true}],'15m');
    assert.equal(snapshot.events.filter(e=>e.state==='confirmed').length,0);
  }
});

test('native candles aggregate to actual OHLCV, stop at session boundaries and omit source gaps',()=>{
  const row=n=>({open:n,high:n+2,low:n-1,close:n+1,volume:100});
  const bars=new Map([[0,row(100)],[900,row(102)],[1800,row(103)],[3600,row(104)]]);
  const data={bars,step:900,cutoff:4500,sessions:[{start:0,end:2700,date:'2026-12-03',part:0},{start:3600,end:4500,date:'2026-12-03',part:1}]};
  assert.deepEqual(aggregateIntradaySeries(data,30).rows.map(r=>r.slice(0,7)),[
    [0,1800,100,104,99,103,200],[1800,2700,103,105,102,104,100],[3600,4500,104,106,103,105,100]
  ]);
  bars.delete(900);
  const merged=aggregateIntradaySeries(data,30);
  assert.equal(merged.missing,1);
  assert.equal(decodeSeries(merged)[0].gapBefore,true);
  assert.throws(()=>aggregateIntradaySeries(data,5),/Cannot split/);
});

test('futures venue, instrument and native bar interval are verified',()=>{
  assert.throws(()=>parseIntradaySource({chart:{result:[{meta:{symbol:'^IXIC',instrumentType:'INDEX'}}]}},NQ_CHART,'NQ=F',5),/Incorrect series/);
});
