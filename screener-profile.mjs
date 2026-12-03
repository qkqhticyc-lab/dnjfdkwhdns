const clean=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
export const PROFILE_TTL=7*86400000;
export function normalizeUsProfile(basic,detail,{symbol,provider},now=new Date()){
 if(basic?.reutersCode!==provider||basic.symbolCode!==symbol||!['stock','etf','etn'].includes(basic.stockEndType))throw Error('Company identity mismatch');
 const summary=clean(detail?.corporateOverview||detail?.summaries?.summary),code=basic.stockCodeClassificationType||null,types={ORD:'보통주',ADR:'ADR',GDR:'GDR',PREF:'우선주',PRF:'우선주',ETFE:'ETF',ETF:'ETF',ETN:'ETN',SPAC:'SPAC'},type=types[code]||(basic.isEtf===true?'ETF':basic.stockEndType==='etn'?'ETN':null),fund=['ETF','ETN'].includes(type),objective=fund?summary.match(/(-?\d+(?:\.\d+)?)\s*%\s*의?\s*일일/):null,multiple=objective?Number(objective[1])/100:null;
 const rawDate=detail?.corporateOverviewUpdatedAt||detail?.summaries?.updatedAt,sourceAsOf=typeof rawDate==='string'&&/^\d{4}-\d{2}-\d{2}/.test(rawDate)?rawDate.slice(0,10):null;
 return{schemaVersion:1,market:'US',symbol,provider,status:'ok',companyName:basic.stockName||null,companyNameEng:basic.stockNameEng||null,industry:basic.industryCodeType?.industryGroupKor||null,summary:summary.split(/(?<=[.!?。])\s+/).slice(0,2).join(' ').slice(0,450),oneLine:summary.split(/(?<=[.!?。])\s+/)[0]?.slice(0,140)||null,
  instrument:{type,code,adr:code==='ADR'?true:code==='ORD'?false:null,spac:code==='SPAC'?true:null,leveraged:multiple!==null?Math.abs(multiple)>1:fund?null:code==='ORD'||code==='ADR'?false:null,inverse:multiple!==null?multiple<0:fund?null:code==='ORD'||code==='ADR'?false:null,dailyMultiple:multiple},sourceAsOf,fetchedAt:now.toISOString(),source:'https://stock.naver.com/worldstock/stock/'+encodeURIComponent(provider)+'/overview'};
}
export function profilePresentation(profile,now=Date.now()){
 const valid=profile?.schemaVersion===1&&Number.isFinite(Date.parse(profile.fetchedAt)),stale=valid&&(profile.status==='stale'||now-Date.parse(profile.fetchedAt)>PROFILE_TTL),known=valid&&profile.status!=='unavailable';
 return{known,stale,summary:known?profile.oneLine||profile.summary||'사업 내용 미확인':'사업 내용 미확인',type:known?profile.instrument?.type||'상품 유형 미확인':'상품 유형 미확인',flags:known?[profile.instrument?.leveraged===true?'레버리지':null,profile.instrument?.inverse===true?'인버스':null].filter(Boolean):[],dateLabel:known?(stale?'갱신 필요 · ':'')+(profile.sourceAsOf?'원문 '+profile.sourceAsOf:'원문 기준일 미확인')+' · 조회 '+profile.fetchedAt.slice(0,10):'정보 미확인'};
}
export function upcomingEarnings(item,earnings,now=Date.now()){
 const record=earnings?.items?.find(p=>p.market===item.market&&p.symbol===item.symbol),event=record?.upcoming,date=event?.announcedOn,observed=event?.fetchedAt||record?.earningsFetchedAt||record?.fetchedAt||record?.collectedAt||earnings?.collectedAt,today=new Date(now).toISOString().slice(0,10);
 if(!record||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||date<today)return{label:'실적 발표 예정일 미확인',known:false};
 const stale=record.stale||!Number.isFinite(Date.parse(observed))||now-Date.parse(observed)>72*3600000;
 return{label:date+(event.timeLabel?' · '+event.timeLabel:['after','after-hours'].includes(event.time)?' · 장후':['before','pre-market'].includes(event.time)?' · 장전':' · 시간 미확인')+(stale?' · 갱신 필요':''),known:!stale,date,source:event.sourceUrl||record.sourceUrl||null};
}
