import assert from 'node:assert/strict';
import test from 'node:test';
import {analyzeChartStructure,structureBars,structureLinePrice,structurePivots} from '../chart-structure-core.mjs';
import {normalizeStructureMetadata} from '../supabase/functions/chart-structure/source.mjs';

const day=i=>new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10);
const series=(direction=0,count=380)=>Array.from({length:count},(_,i)=>{
  const center=120*Math.exp(direction*.0022*i),t=i/4;
  const close=center*(1+Math.sin(t)*.045+Math.sin(t/3)*.009),open=close*(1-.002*Math.sin(t*1.7));
  return {asOf:day(i),open,high:Math.max(open,close)*1.008,low:Math.min(open,close)*.992,close,volume:i%18===0?350:100};
});
const rescale=(bar,factor)=>({...bar,open:bar.open*factor,high:bar.high*factor,low:bar.low*factor,
  close:bar.close*factor,volume:bar.volume/factor});

test('pivots require three completed following bars and view replay ignores later data and actions',()=>{
  const bars=series(1);
  const full=analyzeChartStructure(bars);
  const point=full.pivots.confirmed.find(p=>p.index>60);
  assert.ok(point);
  const prefix=structureBars(bars,point.index+2);
  assert.equal(structurePivots(prefix.rows,full.atr).pending.find(p=>p.index===point.index)?.confirmedAt,null);
  const confirmed=structurePivots(structureBars(bars,point.index+3).rows,full.atr)
    .confirmed.find(p=>p.index===point.index&&p.kind===point.kind);
  assert.equal(confirmed?.confirmedAt,day(point.index+3));
  const through=300;
  assert.deepEqual(analyzeChartStructure(bars,{through,splits:[{date:day(350),factor:.5}]}),
    analyzeChartStructure(bars.slice(0,through+1)));
  const pending={...bars.at(-1),asOf:day(381),provisional:true,high:1e6};
  assert.deepEqual(analyzeChartStructure([...bars,pending]),full);
});

test('causal model handles ascending and descending parallel log channels, withholds a channel in a range',()=>{
  for(const direction of [1,-1]){
    const model=analyzeChartStructure(series(direction));
    assert.equal(model.scale,'log');
    assert.ok(model.channels.some(c=>c.horizon==='장기'));
    assert.ok(model.channels.every(c=>c.direction===(direction===1?'up':'down')&&c.touches>=4&&c.containment>=.82));
    for(const channel of model.channels){
      const [u,m,l,extU,extL]=channel.lines;
      assert.ok(new Set(channel.lines.map(p=>p.slope)).size===1);
      const at=channel.from+40;
      assert.ok(structureLinePrice(extU,at)>structureLinePrice(u,at));
      assert.ok(structureLinePrice(u,at)>structureLinePrice(m,at));
      assert.ok(structureLinePrice(m,at)>structureLinePrice(l,at));
      assert.ok(structureLinePrice(l,at)>structureLinePrice(extL,at));
    }
    assert.ok(model.fibonacci.levels.some(level=>level.label.includes('확장')));
  }
  const flat=analyzeChartStructure(series());
  assert.equal(flat.trend,'mixed');
  assert.deepEqual(flat.channels,[]);
  assert.ok(flat.horizontal.length>0);
  assert.ok(flat.zones.every(zone=>zone.lower>0&&zone.upper>zone.lower&&zone.evidence.length>=2));
});

test('coincident averages alone cannot form a key zone or manufacture a trend channel',()=>{
  const model=analyzeChartStructure(series().map(bar=>({...bar,open:100,high:100.1,low:99.9,close:100,volume:100})));
  assert.ok(model.averages.length>=4);
  assert.deepEqual(model.zones,[]);
  assert.deepEqual(model.channels,[]);
  assert.equal(model.fibonacci,null);
});

test('projected time-price crossings are separate from current zones and follow the displayed line equation',()=>{
  const model=analyzeChartStructure(series(-1));
  const hit=model.crossings[0];
  assert.ok(hit&&hit.after>=2&&hit.after<=20);
  assert.ok(model.horizontal.some(line=>line.price===hit.price));
  const lines=[...model.trendLines,...model.channels.flatMap(channel=>channel.lines.map(line=>({...line,label:channel.horizon+' '+line.label})))];
  assert.ok(lines.some(line=>line.label===hit.line&&Math.abs(structureLinePrice(line,hit.index)-hit.price)<1e-6));
  assert.ok(model.zones.every(zone=>zone.after===undefined));
});

test('split and reverse split adjust raw prices and volume only once, after their effective session',()=>{
  const normal=series(0,110),date=day(70);
  for(const factor of [.5,10]){
    const raw=normal.map((bar,i)=>i<70?rescale(bar,1/factor):bar);
    const original=structuredClone(raw),split={date,factor};
    const adjusted=structureBars(raw,109,[split]);
    assert.equal(adjusted.adjustments.length,1);
    assert.equal(adjusted.rows[69].scale,factor);
    assert.ok(Math.abs(adjusted.rows[69].close-normal[69].close)<1e-8);
    assert.ok(Math.abs(adjusted.rows[69].volume-normal[69].volume)<1e-8);
    assert.deepEqual(raw,original);
    assert.equal(structureBars(normal,109,[split]).adjustments.length,0);
    const historical=structureBars(raw,69,[split]);
    assert.equal(historical.adjustments.length,0);
    assert.equal(historical.rows.at(-1).close,raw[69].close);
  }
});

test('unverified major gaps are isolated while a matching independent feed permits a real price gap',()=>{
  const rows=series(0,90).map((p,i)=>i<60?p:rescale(p,.48));
  const ratio=rows[60].open/rows[59].close;
  assert.equal(structureBars(rows,89).rows.length,30);
  assert.equal(structureBars(rows,89,[],[{date:day(60),ratio}]).rows.length,90);
});

test('metadata locks market identity and recognizes a reverse split and an explicit leveraged ETF',()=>{
  const date=Date.parse('2026-07-15T13:30:00Z')/1000;
  const payload={chart:{result:[{meta:{symbol:'SOXS',currency:'USD',instrumentType:'ETF',exchangeTimezoneName:'America/New_York',
    dataGranularity:'1d',longName:'Direxion Daily Semiconductor Bear 3X Shares'},
    timestamp:[date-86400,date],indicators:{quote:[{open:[42,41],close:[42.8,41.25]}]},
    events:{splits:{[date]:{date,denominator:10,numerator:1}}}}]}};
  const metadata=normalizeStructureMetadata(payload,{market:'US',symbol:'SOXS',currency:'USD'},'SOXS');
  assert.equal(metadata.leveraged,true);
  assert.deepEqual(metadata.splits,[{date:'2026-07-15',factor:10}]);
  assert.throws(()=>normalizeStructureMetadata(payload,{market:'JP',symbol:'SOXS',currency:'JPY'},'SOXS'));
});
