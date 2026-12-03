import test from'node:test';import assert from'node:assert/strict';
import{collectCreditReliable,acceptCreditCollection}from'../credit-collection.mjs';import{CREDIT_SOURCE,DEPOSIT_SOURCE}from'../credit-core.mjs';
const now=new Date('2026-12-04T00:00:00Z'),config={supabase:{url:'https://project.supabase.co',publishableKey:'public-key',edgeAnonKey:'anonymous-jwt'}},fixture=()=>({schemaVersion:1,status:'ok',sourceProvider:'KOFIA',sourceUnit:'백만원',unit:'억원',source:CREDIT_SOURCE,depositSource:DEPOSIT_SOURCE,collectedAt:now.toISOString(),asOf:'2026-12-02',sourceDates:{credit:'2026-12-02',deposit:'2026-12-02'},points:[{date:'2026-12-01',credit:245375.74,creditKospi:189191.78,creditKosdaq:56183.97,deposit:893957},{date:'2026-12-02',credit:245107.05,creditKospi:187830.32,creditKosdaq:57276.73,deposit:917152.8}]});
test('network failures switch to the Seoul official collector after bounded direct retries',async()=>{
 const seen=[];const result=await collectCreditReliable({config,previous:fixture(),pause:async()=>{}},async(url,options)=>{seen.push({url,options});if(url.includes('kofia'))throw Object.assign(Error('fetch failed'),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});return{ok:true,json:async()=>fixture()};},now);
 assert.equal(seen.length,4);assert.ok(seen.slice(0,3).every(p=>p.url==='https://freesis.kofia.or.kr/meta/getMetaDataList.do'));assert.equal(seen[3].url,'https://project.supabase.co/functions/v1/credit-balances');assert.equal(seen[3].options.headers['x-region'],'ap-northeast-2');assert.equal(result.collectionRoute,'seoul-fallback');assert.equal(result.asOf,'2026-12-02');assert.equal(result.sourceProvider,'KOFIA');
});
test('backup responses cannot silently substitute a different provider, stale timestamps or older dates',async()=>{
 const bad=[{status:'stale'},{sourceProvider:'NAVER'},{collectedAt:'2026-12-03T00:00:00Z'},{collectedAt:'2026-12-05T00:00:00Z'},{source:'https://example.com/'},{points:fixture().points.map(p=>({...p,credit:0}))}];
 for(const change of bad)await assert.rejects(collectCreditReliable({config,pause:async()=>{}},async url=>{if(url.includes('kofia'))throw Error('offline');return{ok:true,json:async()=>({...fixture(),...change})}},now),/backup:/);
 const older={...fixture(),asOf:'2026-11-25',points:fixture().points.map((p,i)=>({...p,date:i?'2026-11-25':'2026-11-24'}))};assert.throws(()=>acceptCreditCollection(older,fixture(),now),/older/);assert.throws(()=>acceptCreditCollection({...fixture(),asOf:'2026-12-05',points:fixture().points.map((p,i)=>({...p,date:i?'2026-12-05':'2026-12-04'}))},null,now),/Invalid/);
});
test('both routes unavailable report the failure and never fabricate a fresh successful snapshot',async()=>{
 await assert.rejects(collectCreditReliable({config,pause:async()=>{}},async url=>{if(url.includes('kofia'))throw Error('network timeout');return{ok:false,status:503}},now),/Direct:.*network timeout; backup:.*503/);
});
