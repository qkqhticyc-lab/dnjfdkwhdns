import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {upcomingCalendarLinks,parseCompanyCalendar} from '../company-events-core.mjs';

const sources=[
  {symbol:'LLY',company:'Eli Lilly and Company',url:'https://investor.lilly.com/webcasts-and-presentations'},
  {symbol:'AMD',company:'Advanced Micro Devices, Inc.',url:'https://ir.amd.com/news-events/ir-calendar'},
  {symbol:'AVGO',company:'Broadcom Inc.',url:'https://investors.broadcom.com/company-information/events-presentations'},
  {symbol:'CRWD',company:'CrowdStrike Holdings, Inc.',url:'https://ir.crowdstrike.com/events-and-presentations'},
].map(source=>({...source,market:'US'}));
const now=new Date(),collectedAt=now.toISOString();
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now);
const get=async url=>{
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok||new URL(response.url).origin!==new URL(url).origin)throw Error('IR source HTTP '+response.status);
  return response.text();
};
const previous=await fetch('https://qkqhticyc-lab.github.io/dnjfdkwhdns/data/company-events.json',{signal:AbortSignal.timeout(8000)})
  .then(r=>r.ok?r.json():null).catch(()=>null);
const verified=JSON.parse(await readFile(new URL('../data/company-events-verified.json',import.meta.url),'utf8'));
const results=await Promise.all(sources.map(async source=>{
  try{
    const links=upcomingCalendarLinks(await get(source.url),source.url);
    const results=await Promise.allSettled(links.map(async link=>parseCompanyCalendar(await get(link.ics),source,link)));
    if(results.some(r=>r.status==='rejected'))throw Error('One or more IR calendar entries unavailable');
    return results.flatMap(r=>r.value).map(event=>({...event,checkedAt:collectedAt}));
  }catch(error){
    console.warn(source.symbol+' '+error.message);
    const kept=new Map();
    for(const row of [...verified.items,...previous?.items||[]]){
      if(row.market!==source.market||row.symbol!==source.symbol||now-Date.parse(row.checkedAt)>14*86400000)continue;
      const key=row.date+':'+row.title;
      if(!kept.has(key)||row.checkedAt>kept.get(key).checkedAt)kept.set(key,{...row,cached:true});
    }
    return [...kept.values()];
  }
}));
// Official announcements can specify a session without publishing an exact time or an ICS entry.
const announcements=verified.items.filter(p=>p.kind==='earnings'&&!p.startsAt&&p.timeSlot&&now-Date.parse(p.checkedAt)<=14*86400000)
  .map(p=>({...p,cached:true}));
const windowEnd=new Date(+now+16*86400000).toISOString().slice(0,10);
const items=[...new Map([...announcements,...results.flat()].filter(p=>p.date>=today&&p.date<=windowEnd)
  .map(p=>[[p.market,p.symbol,p.date,p.title].join(':'),p])).values()];
await mkdir('.cache/company-events',{recursive:true});
await writeFile('.cache/company-events/publish.json',JSON.stringify({schemaVersion:1,collectedAt,items}));
console.log(JSON.stringify(items.map(({symbol,date,title})=>({symbol,date,title}))));
