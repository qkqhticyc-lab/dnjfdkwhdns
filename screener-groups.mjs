import{filterScreen,screenKey}from'./screener-core.mjs';
export const ENTRY_GROUPS={all:'전체',breakouts:'돌파',retests:'눌림·재확인',trends:'추세·회복',rebounds:'반등·역추세'};
export const GROUP_TYPES={all:['all','reboundCandidate'],breakouts:['breakout','triangle'],retests:['pullback','boxRetest'],trends:['confirmed','reclaim'],rebounds:['reboundCandidate','supportBounce','oversoldBounce']};
export function migrateEntryGroup(value){if(Object.hasOwn(ENTRY_GROUPS,value))return value;return({breakout:'breakouts',triangle:'breakouts',pullback:'retests',boxRetest:'retests',confirmed:'trends',reclaim:'trends',reboundCandidate:'rebounds',supportBounce:'rebounds',oversoldBounce:'rebounds'})[value]||'all';}
export function filterGroupedScreen(items,{group='all',...options}={}){
 const selected=new Map(),types=GROUP_TYPES[migrateEntryGroup(group)];
 for(const entryType of types.filter(t=>t!=='reboundCandidate'))for(const p of filterScreen(items,{...options,entryType}))selected.set(screenKey(p),{...p,screenSubject:'signal'});
 if(types.includes('reboundCandidate')&&['active','all',undefined].includes(options.state))for(const p of filterScreen(items,{...options,entryType:'reboundCandidate'})){const key=screenKey(p),candidate={...p,signal:null,screenSubject:'candidate'};if(!selected.has(key)||!selected.get(key).signal)selected.set(key,candidate);else selected.get(key).screenAlternatives=[candidate];}
 return[...selected.values()];
}
