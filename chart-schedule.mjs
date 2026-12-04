const zones={KR:'Asia/Seoul',US:'America/New_York',JP:'Asia/Tokyo',HK:'Asia/Hong_Kong'};
const dayMs=86400000;
const dayDate=/^\d{4}-\d{2}-\d{2}$/;

export function chartSchedule(item, earnings, calendar, now=new Date()){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:zones[item.market]||'Asia/Seoul'}).format(now);
 const dayDistance=date=>dayDate.test(date||'')?(Date.parse(date)-Date.parse(today))/dayMs:NaN;
 const near=date=>dayDistance(date)>=0&&dayDistance(date)<=14;
 const record=earnings?.items?.find(row=>row.market===item.market&&row.symbol===item.symbol);
 const next=record?.upcoming;
 const events=[];
 if(!record?.stale&&next&&next.status!=='stale'&&near(next.announcedOn)
    &&next.period>record.period&&next.announcedOn>(record.announcedOn||'')
    &&now-Date.parse(next.fetchedAt)<=72*3600000){
  const time=({'after-hours':'장후','pre-market':'장전'})[next.time];
  events.push({title:'실적 발표'+(next.dateBasis==='provider-estimate'?' (예상)':''),date:next.announcedOn,
   time:[time,item.market==='US'?'뉴욕 시간':null].filter(Boolean).join(' · '),url:next.sourceUrl||record.sourceUrl,group:'company'});
 }
 if(item.market==='US'){
  const nearby=(calendar?.items||[]).filter(event=>!event.stale&&event.important&&near(event.date)&&(
    event.kind==='holiday'||['policy','economic','earlyClose'].includes(event.kind)&&Date.parse(event.scheduledAt)>now.getTime()));
  for(const event of nearby.sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')).slice(0,3)){
   events.push({title:event.title,date:event.date,time:event.time?event.time+' ET':'뉴욕 시간',url:event.url,group:'market'});
  }
 }
 return events.map(event=>({...event,days:dayDistance(event.date)})).sort((a,b)=>a.days-b.days);
}
