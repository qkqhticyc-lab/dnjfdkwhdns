const zones={KR:'Asia/Seoul',US:'America/New_York',JP:'Asia/Tokyo',HK:'Asia/Hong_Kong'};
const dayMs=86400000;
const dayDate=/^\d{4}-\d{2}-\d{2}$/;

export function chartSchedule(item, earnings, companyEvents, now=new Date()){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:zones[item.market]||'Asia/Seoul'}).format(now);
 const dayDistance=date=>dayDate.test(date||'')?(Date.parse(date)-Date.parse(today))/dayMs:NaN;
 const near=date=>dayDistance(date)>=0&&dayDistance(date)<=14;
 const record=earnings?.items?.find(row=>row.market===item.market&&row.symbol===item.symbol);
 const next=record?.upcoming;
 const events=(companyEvents?.items||[]).filter(event=>
  event.market===item.market&&event.symbol===item.symbol&&near(event.date)
  &&['company','earnings'].includes(event.kind)&&now-Date.parse(event.checkedAt)<=(event.cached?14*24:48)*3600000
  &&(!event.startsAt||Date.parse(event.endsAt||event.startsAt)>now.getTime())
 ).map(event=>({...event,title:event.kind==='earnings'
  ?(/call|webcast/i.test(event.title)?'실적 설명회 · ':'실적 발표 · ')+event.title:event.title}));
 const officialEarnings=events.some(event=>event.kind==='earnings');
 if(!officialEarnings&&!record?.stale&&next&&next.status!=='stale'&&near(next.announcedOn)
    &&next.period>record.period&&next.announcedOn>(record.announcedOn||'')
    &&now-Date.parse(next.fetchedAt)<=72*3600000){
  const time=({'after-hours':'장후','pre-market':'장전'})[next.time];
  events.push({title:'실적 발표'+(next.dateBasis==='provider-estimate'?' (예상)':''),date:next.announcedOn,
   time:[time,item.market==='US'?'뉴욕 시간':null].filter(Boolean).join(' · '),url:next.sourceUrl||record.sourceUrl});
 }
 return events.map(event=>({...event,days:dayDistance(event.date)})).sort((a,b)=>a.days-b.days);
}
