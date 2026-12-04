const zone = 'America/New_York';
const dateFormatter = new Intl.DateTimeFormat('sv-SE',{timeZone:zone});
const timeFormatter = new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

function localUrl(value,source){
  if(typeof value!=='string'||!value.trim())return null;
  try{
    const url=new URL(value,source);
    return url.protocol==='https:'&&url.origin===new URL(source).origin?url.href:null;
  }catch{return null;}
}

export function upcomingCalendarLinks(html,source){
  const heading=/<(?:h[1-6]\b[^>]*|div\b[^>]*class="nir-widget--label"[^>]*)>\s*Upcoming Events\s*<\/(?:h[1-6]|div)>/i.exec(html);
  if(!heading)throw Error('Upcoming events section unavailable');
  const after=html.slice(heading.index+heading[0].length);
  const upcoming=after.split(/<h[1-6]\b[^>]*>\s*(?:Past|Archived|Previous) Events\s*<\/h[1-6]>/i)[0];
  const links=new Map();
  let details=null;
  for(const match of upcoming.matchAll(/\bhref=["']([^"']+)["']/gi)){
    const href=localUrl(match[1].replaceAll('&amp;','&'),source);
    if(!href)continue;
    if(/\/(?:events\/event-details|ir-calendar\/detail)\//.test(href))details=href;
    if(/(?:\/ics\/?|\.ics|\/ical(?:\?.*)?)$/i.test(href)){
      links.set(href,{ics:href,url:details||source});
      details=null;
    }
  }
  return [...links.values()].slice(0,20);
}

function eventTime(value){
  const match=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/.exec(value||'');
  if(!match)return null;
  const [,year,month,day,hour,minute,second]=match,date=year+'-'+month+'-'+day;
  const checked=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(+checked)||checked.toISOString().slice(0,10)!==date)return null;
  if(!hour)return{date,at:null};
  const at=new Date(date+'T'+hour+':'+minute+':'+second+'Z');
  return Number.isFinite(+at)?{date:dateFormatter.format(at),at}:null;
}

export function parseCompanyCalendar(ics,source,link){
  if(!ics.startsWith('BEGIN:VCALENDAR'))throw Error('Invalid company calendar');
  return [...ics.replace(/\r?\n[ \t]/g,'').matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)\r?\nEND:VEVENT/g)].flatMap(([,body])=>{
    const fields = {};
    for(const line of body.split(/\r?\n/)){
      const index=line.indexOf(':');
      if(index>0)fields[line.slice(0,index).split(';')[0]]=line.slice(index+1);
    }
    if(fields.STATUS==='CANCELLED')return [];
    const start=eventTime(fields.DTSTART),end=eventTime(fields.DTEND);
    const summary=fields.SUMMARY?.replace(/\\([,;\\])/g,'$1').replace(/\s+/g,' ').trim()||'';
    const prefix=source.company+' - ';
    const title=summary.startsWith(prefix)?summary.slice(prefix.length):summary;
    if(!start||!title)return [];
    const descriptionUrl=fields.DESCRIPTION?.match(/https:\/\/[^\s\\]+/)?.[0];
    const url=localUrl(descriptionUrl,source.url)||link.url;
    const time=start.at?timeFormatter.format(start.at)+(end?.at>start.at&&end.date===start.date?'–'+timeFormatter.format(end.at):'')+' ET':'';
    return [{market:source.market,symbol:source.symbol,title,kind:/earnings|financial results/i.test(title)?'earnings':'company',
      date:start.date,time,url,startsAt:start.at?.toISOString()||null,endsAt:end?.at>start.at?end.at.toISOString():null}];
  });
}
