import{entryTrigger,ENTRY_KEYS}from'./entry-types.mjs';
// Compare a signal's reference price with the displayed bar, never a user's fills.
export function entrySnapshot(guide, endAt) {
 return entryRecords(guide,endAt,1)[0]||null;
}

export function entryRecords(guide,endAt,limit=12){
 const frames=guide.frames.filter(p=>p.asOf<=endAt),last=frames.at(-1);
 if(!last)return [];
 const segment=frames.findLast(p=>p.gapBefore)?.asOf,events=guide.events.filter(e=>e.asOf<=last.asOf);
 const entries=events.filter(e=>ENTRY_KEYS.includes(e.key)&&Number.isFinite(e.close)&&e.close>0);
 return entries.slice(-limit).reverse().flatMap(entry=>{
 const patternType=entry.patternType,matches=e=>patternType?e.entryAt===entry.asOf&&e.patternType===patternType:!e.entryAt||e.entryAt===entry.asOf;
 const next=entries.find(e=>e.asOf>entry.asOf&&e.patternType===patternType);
 const nextGap=frames.find(p=>p.gapBefore&&p.asOf>entry.asOf);
 const observed=events.filter(e=>e.asOf>entry.asOf&&(!next||e.asOf<=next.asOf)&&(!nextGap||e.asOf<nextGap.asOf)&&matches(e));
 const exit=observed.find(e=>e.key===(patternType?'patternExit':'exit'));
 if(segment&&entry.asOf<segment&&!exit)return [];
 const active=(!segment||entry.asOf>=segment)&&(patternType?last.patternTrades?.[patternType]:last.trade)?.started===entry.asOf;
 const index=frames.findIndex(p=>p.asOf===entry.asOf),initial=entry.levels||frames[index]?.trade,trigger=entryTrigger(frames,index,entry.key);
 const exitPrice=Number.isFinite(exit?.close)&&exit.close>0?exit.close:null;
 return {asOf:entry.asOf,entry:entry.close,kind:entry.key,patternType:patternType||null,entryType:trigger.type,entryLabel:trigger.label,entryReason:trigger.reason,provisional:!!entry.provisional,
  tp1:initial?.tp1??null,tp2:initial?.tp2??null,initialStop:initial?.initialStop??null,
  tp1Hit:observed.some(e=>e.key==='tp1'&&(!exit||e.asOf<=exit.asOf)),tp2Hit:observed.some(e=>e.key==='tp2'&&(!exit||e.asOf<=exit.asOf)),
  status:exit?'closed':active?'active':'unknown',exitAt:exit?.asOf,exitProvisional:!!exit?.provisional,
  exitPrice,exitReason:exit?.reason,exitReturn:exitPrice?(exitPrice/entry.close-1)*100:null,
  postExitChange:exitPrice?(last.close/exitPrice-1)*100:null,
  referenceAt:last.asOf,referencePrice:last.close,changePct:(last.close/entry.close-1)*100};
 });
}
