import {usSessionHours} from './premarket-core.mjs';
import {calendarParts,etInstant} from './us-market-calendar-core.mjs';

const zones={KR:'Asia/Seoul',US:'America/New_York',JP:'Asia/Tokyo',HK:'Asia/Hong_Kong'};
const dayMs=86400000;
const dayDate=/^\d{4}-\d{2}-\d{2}$/;
const sessionLabels={'pre-market':'미국 장 시작 전','regular':'미국 장중','after-hours':'미국 장 마감 후'};

function koreanTiming(event){
 const at=Date.parse(event.startsAt);
 if(Number.isFinite(at)){
  const east=calendarParts(at),korea=calendarParts(at,zones.KR),{regularStart,regularEnd}=usSessionHours(east.date);
  const slot=east.time<regularStart?'pre-market':east.time>=regularEnd?'after-hours':'regular';
  const weekend=[0,6].includes(new Date(east.date).getUTCDay());
  return {
   sessionLabel:event.kind==='earnings'?(weekend?'미국 정규장 휴장':sessionLabels[slot]):null,
   eastern:east.date+' · '+(event.time||east.time+' ET'),
   korea:korea.date+' · '+korea.time+' KST',koreaDate:korea.date
  };
 }
 const slot=event.timeSlot;
 if(slot==='pre-market'||slot==='after-hours'){
  const before=slot==='pre-market',hours=usSessionHours(event.date);
  const korea=calendarParts(etInstant(event.date,before?hours.regularStart:hours.regularEnd),zones.KR);
  return {sessionLabel:sessionLabels[slot],eastern:event.date+' ET · 시각 미공개',
   korea:korea.date+' · '+korea.time+' KST '+(before?'전':'이후')+' · 시각 미공개',koreaDate:korea.date};
 }
 return event.kind==='earnings'?{sessionLabel:'미국 장전·장후 미확인',eastern:event.date+' ET · 시각 미공개',korea:'한국 날짜·시각 미확인'}:null;
}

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
  events.push({kind:'earnings',title:'실적 발표'+(next.dateBasis==='provider-estimate'?' (예상)':''),date:next.announcedOn,
   time:({'after-hours':'장후','pre-market':'장전'})[next.time],timeSlot:next.time,url:next.sourceUrl||record.sourceUrl});
 }
 return events.map(event=>({...event,days:dayDistance(event.date),
  timing:item.market==='US'?koreanTiming(event):null})).sort((a,b)=>a.days-b.days);
}
