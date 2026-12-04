import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {gunzipSync} from 'node:zlib';
import {filterSettings,migrateFilterSettings,PRESET_LABELS,applyV2Filters,riskFacts} from '../screener-v2-core.mjs';
import {restoreStoredPreset,signalLabel,PRESET_STORAGE_KEY} from '../screener-v2-ui.js';
import {ENTRY_GROUPS,GROUP_TYPES,migrateEntryGroup,filterGroupedScreen} from '../screener-groups.mjs';
import {filterScreen} from '../screener-core.mjs';
import {runFilterFlow} from '../screener-filter-flow.mjs';
import {normalizeUsProfile,profilePresentation,upcomingEarnings} from '../screener-profile.mjs';
import {buildScreeningSnapshot,publicationReceipt,firstPublishedSelections,marketOpenAt,evaluateRecordedSelections} from '../screening-history-core.mjs';
import {historicalMatch,S} from '../enhanced-study-core.mjs';
import {mergeTrackedSelections,observeTrackedSignal,filterTrackedSignals} from '../screen-tracking-core.mjs';

test('tracking preserves the earliest verified signal despite later price and status; new signals have separate records',()=>{
 const signal={type:'breakout',date:'2026-12-01',entry:100,tp1:110,tp2:120,initialStop:94};
 const first={key:'US:TEST',market:'US',symbol:'TEST',name:'Test stock',filterVersion:4,preset:'strict',signal,firstPublishedAt:'2026-12-01T22:00:00Z'};
 const later={...first,signal:{...signal,entry:105},firstPublishedAt:'2026-12-02T22:00:00Z'};
 const next={...later,signal:{...signal,date:'2026-12-03'},firstPublishedAt:'2026-12-03T22:00:00Z'};
 const saved=mergeTrackedSelections([first],[later,next]);
 assert.equal(saved.length,2);
 assert.equal(saved[0].signal.entry,100);
 const bars=[['2026-12-01',129,90,100],['2026-12-02',118,103,114],['2026-12-03',121,92,97]];
 const stock={status:'ok',signal:{asOf:'2026-12-03',entryType:'pullback',status:'active'},asOf:'2026-12-03',price:97};
 const observed=observeTrackedSignal(saved[0],stock,bars,[{kind:'exit',entryAt:'2026-12-01',type:'breakout',asOf:'2026-12-03'}],bars.map(([day])=>day));
 assert.equal(observed.status,'closed');
 assert.equal(observed.tp1.date,'2026-12-02');
 assert.equal(observed.tp2.date,'2026-12-03');
 assert.equal(observed.stop.date,'2026-12-03');
 assert.ok(Math.abs(observed.returnPct-(-3))<1e-8);
 assert.ok(Math.abs(observed.peakPct-21)<1e-8);
 const ended={...saved[0],observation:observed};
 assert.equal(filterTrackedSignals([ended],{preset:'strict',market:'US',group:'breakouts',age:'3',state:'closed'}).length,1);
 assert.equal(filterTrackedSignals([ended],{preset:'strict',state:'active'}).length,0);
 assert.equal(filterTrackedSignals([ended],{preset:'strict',group:'retests'}).length,0);
 assert.equal(filterTrackedSignals([ended],{preset:'leaders'}).length,0);
 assert.equal(filterTrackedSignals([ended],{preset:'strict',age:'0'}).length,0);
 const unavailable=observeTrackedSignal(first,stock,undefined,[],[]);
 assert.equal(unavailable.peakPct,null);
 assert.deepEqual(unavailable.stop,{date:null,known:false});
});

const now=Date.parse('2026-12-04T08:00:00Z'),at=new Date(now).toISOString();
const stock=(symbol='TEST',entryType='breakout',extra={})=>({market:'US',symbol,name:symbol,currency:'USD',status:'ok',state:'active',asOf:'2026-12-03',collectedAt:at,price:100,volumeRatio:1.6,rsi:60,rankInputs:{shortAligned:true,mediumAligned:true},liquidity:{average:6e7,median:3e7,activeDays:20},marketCap:{value:3e9,currency:'USD'},listingRisk:{tradable:true},signal:{entryType,asOf:'2026-12-03',status:'active',age:0,entry:100,initialStop:95,tp1:106,tp2:108},screenFeatures:{signalVolume:{type:entryType,ratio:1.5,regularRatio:1.5,contraction:true,sellContraction:true,recoveryIncrease:true}},locationInputs:{atr:3},...extra});
const context=()=>({rs:{windows:{20:{percentile:72,sectorExcess:-2}}},sector:{state:'defensive',score:60,percentile:55}});
const verdict=(p,preset='strict')=>applyV2Filters(p,context(),filterSettings(preset),{now,latestDate:p.asOf});

test('the other three presets retain every pre-change canonical selection setting',async()=>{
 const baseline=JSON.parse(await readFile('tests/fixtures/screener-presets-v3.json','utf8'));
 for(const preset of ['legacy','liquid','leaders']){const current=filterSettings(preset),previous=baseline[preset];delete current.version;delete previous.version;assert.deepEqual(current,previous);}
});

test('only four canonical presets survive migration; old custom edits cannot leak and private lists are untouched',()=>{
 const data=new Map([['screen-filter-v2',JSON.stringify({preset:'custom',rsTop:1,limits:{US:{cap:1}},commonVolume:100})],['screen-excluded-v1','["US:X"]'],['watchlist-v1','private-watch-data']]);
 const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 assert.deepEqual(Object.keys(PRESET_LABELS),['legacy','liquid','leaders','strict']);assert.deepEqual(restoreStoredPreset(storage),filterSettings('leaders'));assert.equal(data.get('watchlist-v1'),'private-watch-data');assert.equal(data.get('screen-excluded-v1'),'["US:X"]');assert.deepEqual(JSON.parse(data.get(PRESET_STORAGE_KEY)),{version:4,preset:'leaders'});
 for(const preset of Object.keys(PRESET_LABELS))assert.deepEqual(migrateFilterSettings({preset,commonVolume:99,risks:{penny:true},limits:{}}),filterSettings(preset));assert.equal(migrateFilterSettings('leadersPrevious').preset,'leaders');assert.equal(restoreStoredPreset({getItem(){throw Error();}}).preset,'legacy');
});

test('strict uses exactly leaders basic thresholds and no old strict sector, cap, RS or reward floors',()=>{
 const a=filterSettings('leaders'),b=filterSettings('strict');for(const key of ['limits','rsTop','sectorMode','sectorLeaderStock','sectorStockBonus','minTp1R','minTp2R','maxUpGap','maxUpAtr'])assert.deepEqual(b[key],a[key]);
 assert.equal(b.typedVolume,'basic');assert.equal(b.rsTop,30);assert.equal(b.sectorMode,'50');assert.equal(b.minTp2R,1.5);assert.equal(b.maxUpGap,2);assert.equal(verdict(stock()).pass,true);
 const lessVolume=stock();lessVolume.screenFeatures.signalVolume.regularRatio=1.49;assert.equal(verdict(lessVolume,'leaders').pass,true);assert.equal(verdict(lessVolume).pass,false);
 for(const [market,currency,cap,average,median]of [['KR','KRW',3e11,2e10,1e10],['JP','JPY',3e11,2e9,1e9],['US','USD',2e9,5e7,2.5e7]]){const p=stock('LOW','breakout',{market,currency,marketCap:{value:cap,currency},liquidity:{average,median,activeDays:20}});assert.equal(verdict(p).pass,true);}
});

test('old presets keep reading the stored volume type even when a legacy signal lacks its detailed identifier',()=>{
 const p=stock();delete p.signal.entryType;
 assert.equal(verdict(p,'liquid').pass,true);assert.equal(verdict(p,'leaders').volume.status,'pass');
 assert.equal(verdict(p).volume.status,'unset');assert.equal(verdict(p).pass,false);
});

test('basic volume is type-specific, unsupported signals cannot silently pass, and missing/early close stay distinct',()=>{
 for(const [type,ratio]of [['breakout',1.5],['pullback',1],['triangle',1.5],['boxRetest',1]]){const p=stock('T',type);p.screenFeatures.signalVolume.regularRatio=ratio;assert.equal(verdict(p).volume.status,'pass');assert.equal(verdict(p).pass,true);}
 for(const type of ['pullback','triangle']){const p=stock('T',type);p.screenFeatures.signalVolume.contraction=false;assert.equal(verdict(p).volume.status,'fail');}
 const box=stock('B','boxRetest');box.screenFeatures.signalVolume.recoveryIncrease=false;assert.equal(verdict(box).pass,false);
 for(const type of ['reclaim','supportBounce','oversoldBounce','unknown']){const p=stock('U',type);assert.equal(verdict(p).volume.status,'unset');assert.ok(verdict(p).reasons.includes('해당 유형의 거래량 기준 미설정'));assert.equal(verdict(p,'leaders').pass,true);}
 const missing=stock();missing.screenFeatures=null;assert.equal(verdict(missing).volume.status,'missing');const short=stock();short.screenFeatures.signalVolume.comparisonBlocked=true;assert.equal(verdict(short).volume.status,'incomparable');assert.equal(verdict(short,'leaders').pass,true);
 const p=stock('BASE');assert.equal(verdict({...p,listingRisk:{tradable:false}}).pass,false);assert.equal(verdict({...p,price:4}).risk.penny,true);assert.equal(verdict({...p,profile:{instrument:{spac:true}}}).pass,false);assert.equal(verdict(p).risk.spac,null);
});

test('five groups are exact OR unions, deduplicate stocks and retain original candidate versus confirmed labels',()=>{
 assert.deepEqual(Object.keys(ENTRY_GROUPS),['all','breakouts','retests','trends','rebounds']);
 const candidate={state:'watch',method:'support',asOf:'2026-12-03',age:0,checks:['support','dry','hold','risk'].map(key=>({key,met:true}))};
 const items=['breakout','triangle','pullback','boxRetest','reclaim','supportBounce','oversoldBounce'].map(t=>stock(t,t));items.push(stock('CAND','reclaim',{candidate,signal:null}));items[5].candidate=candidate;
 const opts={age:'3',state:'active'};
 for(const [group,types]of Object.entries(GROUP_TYPES)){const expected=new Set(types.flatMap(entryType=>filterScreen(items,{...opts,entryType}).map(p=>p.symbol))),rows=filterGroupedScreen(items,{...opts,group});assert.deepEqual(new Set(rows.map(p=>p.symbol)),expected);assert.equal(rows.length,expected.size);}
 for(const [old,group]of Object.entries({breakout:'breakouts',triangle:'breakouts',pullback:'retests',boxRetest:'retests',confirmed:'trends',reclaim:'trends',reboundCandidate:'rebounds',supportBounce:'rebounds',oversoldBounce:'rebounds'}))assert.equal(migrateEntryGroup(old),group);
 const rows=filterGroupedScreen(items,{...opts,group:'rebounds'}),watch=rows.find(p=>p.symbol==='CAND'),confirmed=rows.find(p=>p.symbol==='supportBounce');assert.equal(watch.signal,null);assert.match(signalLabel(watch),/확인 전/);assert.equal(signalLabel(confirmed),'지지 반등 확인');assert.equal(confirmed.screenAlternatives.length,1);
 const flow=runFilterFlow(rows,{settings:filterSettings('strict'),contextFor:context,now,collectedAt:at});assert.equal(flow.rows.length,0);assert.equal(flow.stages.reduce((sum,s)=>sum+s.removed,0),rows.length);
});

test('fixed-stage first failure categories count every stock once including volume unset, missing and incomparable',()=>{
 const rows=['LIQ','RS','SECTOR','VOL','MISSING','SHORT','UNSET','RR','RISK','PASS'].map(id=>stock(id));rows[0].marketCap=null;rows[3].screenFeatures.signalVolume.regularRatio=1;rows[4].screenFeatures=null;rows[5].screenFeatures.signalVolume.shortSession=true;rows[6].signal.entryType='reclaim';rows[7].price=103;rows[8].listingRisk.tradable=false;
 const f=runFilterFlow(rows,{settings:filterSettings('strict'),collectedAt:at,now,contextFor:p=>{const c=context();if(p.symbol==='RS')c.rs.windows[20].percentile=50;if(p.symbol==='SECTOR')c.sector.percentile=25;return c;}});assert.deepEqual(f.rows.map(p=>p.symbol),['PASS']);assert.deepEqual(f.stages.map(s=>s.removed),[1,1,1,0,4,1,1,0]);assert.deepEqual(f.stages.find(s=>s.id==='volume').diagnostics,{unmet:1,missing:1,incomparable:1,unset:1});assert.equal(f.stages.reduce((n,s)=>n+s.removed,f.rows.length),rows.length);
});

test('source codes and fund objectives identify US products; names never invent business, ADR or clinical dependency',()=>{
 const basic={reutersCode:'EX.O',symbolCode:'EX',stockEndType:'stock',stockCodeClassificationType:'ORD',stockName:'Example'},detail={corporateOverview:'실제 출처에 있는 사업 설명입니다.'},options={symbol:'EX',provider:'EX.O'},profile=normalizeUsProfile(basic,detail,options,new Date(now));
 assert.equal(profile.instrument.type,'보통주');assert.equal(profile.instrument.adr,false);assert.equal(profile.sourceAsOf,null);assert.match(profilePresentation(profile,now).dateLabel,/원문 기준일 미확인/);assert.equal(profilePresentation(profile,now+8*86400000).stale,true);
 assert.equal(normalizeUsProfile({...basic,stockCodeClassificationType:'ADR'},detail,options,new Date(now)).instrument.adr,true);
 const fund={...basic,stockEndType:'etf',stockCodeClassificationType:'ETFE',isEtf:true};assert.equal(normalizeUsProfile(fund,{corporateOverview:'목표는 -300 %의 일일 투자 결과입니다.'},options,new Date(now)).instrument.inverse,true);assert.equal(normalizeUsProfile(fund,{corporateOverview:''},options,new Date(now)).instrument.leveraged,null);
 const unknown=normalizeUsProfile({...basic,stockCodeClassificationType:null,stockName:'3X inverse ADR biotech'}, {},options,new Date(now));assert.equal(unknown.instrument.adr,null);assert.equal(unknown.oneLine,null);assert.equal(unknown.instrument.leveraged,null);assert.equal(riskFacts(stock('ADR','breakout',{name:'Test ADR Biotech'}),null,null,filterSettings(),now).adr,null);assert.equal(riskFacts(stock(),{industry:'생명공학'},null,filterSettings(),now).clinical,null);assert.throws(()=>normalizeUsProfile({...basic,symbolCode:'OTHER'},detail,options),/identity/);
});

test('earnings date is only shown when available, source-backed and freshness-labelled',()=>{
 const p=stock(),earnings={items:[{market:'US',symbol:'TEST',upcoming:{announcedOn:'2026-12-10',time:'after',fetchedAt:at,sourceUrl:'https://www.nasdaq.com/market-activity/stocks/test/earnings'}}]};const r=upcomingEarnings(p,earnings,now);assert.equal(r.known,true);assert.match(r.label,/장후/);assert.match(r.source,/nasdaq/);assert.match(upcomingEarnings(p,earnings,now+4*86400000).label,/갱신 필요/);earnings.items[0].upcoming.announcedOn=null;assert.equal(upcomingEarnings(p,earnings,now).known,false);
});

test('collection history contains only public allowlisted metrics; repeated judgments and first publication remain immutable',async()=>{
 const scan={collectedAt:at,completedAt:at,items:[{...stock(),privateAccount:'SECRET',watchlist:['SECRET'],candidate:null}]},options={evaluatedAt:at,codeVersion:'commit-a',runId:'100',attempt:1},snapshot=buildScreeningSnapshot(scan,null,options);assert.equal(snapshot.filterVersion,4);assert.equal(snapshot.priceSession,'regular-close');assert.equal(snapshot.publishedAt,null);assert.ok(!JSON.stringify(snapshot).includes('SECRET'));assert.equal(snapshot.records[0].filters.strict.pass,false);
 const a={...snapshot,decisionId:'a',snapshotSha256:'hash-a'},b={...snapshot,decisionId:'b',snapshotSha256:'hash-b',evaluatedAt:'2026-12-04T09:00:00Z'};for(const s of[a,b]){s.records=structuredClone(s.records);s.records[0].filters.strict={pass:true,subject:'signal'};}b.records[0].price=101;
 const ra=publicationReceipt(a,{decisionId:'a',snapshotSha256:'hash-a',publishedAt:'2026-12-04T08:05:00Z'}),rb=publicationReceipt(b,{decisionId:'b',snapshotSha256:'hash-b',publishedAt:'2026-12-04T09:05:00Z'});assert.equal(firstPublishedSelections([a,b],[rb,ra])[0].firstPublishedAt,ra.publishedAt);assert.equal(firstPublishedSelections([a,b],[rb,ra])[0].price,100);assert.equal(firstPublishedSelections([a,b],[]).length,0);assert.equal(firstPublishedSelections([a,b],[{...ra,filterVersion:3}]).length,0);assert.equal(firstPublishedSelections([a,b],[ra],{filterVersion:3}).length,0);
 const dir=await mkdtemp(join(tmpdir(),'screen-history-v4-')),input=join(dir,'scan.json');await writeFile(input,JSON.stringify(scan));const env={...process.env,SCREENING_HISTORY_INPUT:input,SCREENING_HISTORY_OUTPUT:join(dir,'archive'),GITHUB_SHA:'commit-a'};execFileSync(process.execPath,['scripts/archive-screening.mjs'],{env});const archive=JSON.parse(gunzipSync(await readFile(join(dir,'archive','decision.json.gz'))));assert.equal(archive.filterVersion,4);assert.throws(()=>execFileSync(process.execPath,['scripts/archive-screening.mjs'],{env,stdio:'pipe'}));assert.deepEqual(await readdir(join(dir,'archive')),['decision.json.gz','manifest.json']);
});

test('actual-selection performance begins after publication and only uses verified future regular bars; reconstruction excludes unset strict types',()=>{
 assert.equal(new Date(marketOpenAt('2026-12-07','US')).toISOString(),'2026-12-07T14:30:00.000Z');assert.equal(new Date(marketOpenAt('2026-07-07','US')).toISOString(),'2026-07-07T13:30:00.000Z');
 const selection={key:'US:TEST',market:'US',firstPublishedAt:'2026-12-04T22:00:00Z',signal:{initialStop:95,tp1:106,tp2:108,type:'breakout'}},bars=Array.from({length:5},(_,i)=>({asOf:'2026-12-'+String(7+i).padStart(2,'0'),open:100,high:107,low:99,close:105,regularSession:true}));bars[1].low=94;const r=evaluateRecordedSelections([selection],new Map([['US:TEST',bars]]),{horizon:5});assert.equal(r.count,1);assert.equal(r.tp1Rate,100);assert.equal(r.stopBeforeTp1Rate,0);assert.equal(evaluateRecordedSelections([selection],new Map(),{horizon:5}).pending,1);assert.equal(evaluateRecordedSelections([selection],new Map([['US:TEST',bars.map(p=>({...p,regularSession:undefined}))]]),{horizon:5}).unverified,1);
 const record=Array(24).fill(null);record[S.type]='reclaim';record[S.average]=1e8;record[S.median]=5e7;record[S.volumeKnown]=1;record[S.volumePass]=1;assert.equal(historicalMatch(record,'US',filterSettings('strict'),{supportedOnly:true}),false);
});

test('workflow records collection and publication separately for 90 days and preserves exact artifact deployment',async()=>{
 const scan=await readFile('.github/workflows/screener.yml','utf8'),pages=await readFile('.github/workflows/pages.yml','utf8');assert.match(scan,/screening-decisions-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}/);assert.match(scan,/archive-screening\.mjs[\s\S]*retention-days: 90/);assert.match(pages,/archive-screening\.mjs --publication/);assert.ok(pages.indexOf('record-screening-publication.mjs')>pages.indexOf('node scripts/pages-deploy.mjs'));assert.match(pages,/PAGES_ARTIFACT_ID: \$\{\{ steps.upload.outputs.artifact_id \}\}/);assert.equal((pages.match(/retention-days: 90/g)||[]).length,2);
});
