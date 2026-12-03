import{passesLiquidity}from'./screener-core.mjs';
import{passesRankFilters,rankScreenItem}from'./screener-rank.mjs';
import{applyV2Filters,rankV2,filterSettings,liquidityMode}from'./screener-v2-core.mjs';
export{liquidityMode}from'./screener-v2-core.mjs';
export const FLOW_STAGES=[['liquidity','시총·유동성'],['stockRS','종목 RS'],['sectorStrength','섹터 강도'],['sectorRS','섹터 내 상대강도'],['volume','유형별 거래량'],['riskReward','손익비·이격'],['risk','특수 위험'],['other','추가 공통 조건']];
export function legacyScope(item,{candidate=false,settings}={}){return(candidate||item.screenSubject==='candidate')&&settings?.preset!=='strict';}
export function runFilterFlow(rows,{settings=filterSettings(),contextFor=()=>null,optionsFor=()=>({}),candidateLiquidity='standard',candidateVolume=0,candidate=false,rankFilters={},collectedAt,now=Date.now()}={}){
 const evaluate=item=>{const legacy=legacyScope(item,{candidate,settings}),mode=legacy?candidateLiquidity:liquidityMode(settings),volume=legacy?candidateVolume:settings.commonVolume||0,context=contextFor(item),result=legacy?{pass:true,missing:[],checks:[]}:applyV2Filters(item,context,settings,{...optionsFor(item),now});return{item,result,legacy,mode,volume,context};};
 const evaluated=rows.map(item=>({original:item,variants:[item,...item.screenAlternatives||[]].map(evaluate)}));
 let selected=evaluated;const stages=[],missing=new Map(),incomparable=new Map();
 const stageFailures=(p,id)=>{
  const{item,result,mode,volume}=p,failures=result.checks.filter(c=>c.stage===id&&!c.pass),check=(pass,reason,known=true,status)=>{if(!pass)failures.push({reason,known,status});};
  if(id==='liquidity'){
   if(['standard','strict'].includes(mode))check(passesLiquidity(item,mode),'기존 유동성 기준',Number.isFinite(item.liquidity?.average)?Number.isFinite(item.liquidity?.median)&&Number.isFinite(item.liquidity?.activeDays):Number.isFinite(item.listTurnover));
   if(mode!=='all'&&collectedAt)check(Date.parse(collectedAt)-Date.parse(item.asOf)<7*86400000,'최종 봉 갱신 지연',false);
   if(mode!=='all'||p.legacy)check(passesRankFilters(item,{turnoverLimits:rankFilters.turnoverLimits}),'추가 평균 거래대금',Number.isFinite(item.liquidity?.average));
  }
  if(id==='volume'&&volume>0){const short=!p.legacy&&item.screenFeatures?.currentVolume?.shortSession;check(!short&&Number.isFinite(item.volumeRatio)&&item.volumeRatio>=volume,'공통 최근봉 상대 거래량',!short&&Number.isFinite(item.volumeRatio),short?'incomparable':null);}
  if(id==='other')check(passesRankFilters(item,{minScore:rankFilters.minScore,maxGap:rankFilters.maxGap}),'기존 V1 점수·이격',!!(item.priority||rankScreenItem(item)));
  return failures;
 };
 for(const[id,label]of FLOW_STAGES){
  const before=selected.length,diagnostics={unmet:0,missing:0,incomparable:0,unset:0},volumeStates={pass:0,fail:0,missing:0,incomparable:0,unset:0};
  selected=selected.filter(p=>{
   const observations=p.variants.map(v=>({variant:v,failures:stageFailures(v,id)}));
   if(id==='volume'){const volume=p.variants[0].result.volume;if(volume)volumeStates[volume.status]++;}
   const survivors=observations.filter(v=>!v.failures.length).map(v=>v.variant);
   if(survivors.length){p.variants=survivors;return true;}
   const c=observations[0].failures[0],category=['incomparable','unset'].includes(c.status)?c.status:!c.known?'missing':'unmet';
   p.firstFailure={stage:id,reason:c.reason,category};p.failedVariant=observations[0].variant;diagnostics[category]++;
   if(category==='incomparable')incomparable.set(c.reason,(incomparable.get(c.reason)||0)+1);else if(category==='missing')missing.set(c.reason,(missing.get(c.reason)||0)+1);return false;
  });
  stages.push({id,label,before,remaining:selected.length,removed:before-selected.length,diagnostics,...(id==='volume'?{volumeStates,evaluationOnly:settings.typedVolume==='score'&&!candidate}:{})});
 }
 return{rows:selected.map(p=>{const{item,result,legacy,context}=p.variants[0];return{...item,v2Context:context,v2Result:result,priority:!legacy&&settings.preset!=='legacy'&&settings.scoreVersion==='v2'?rankV2(item,context,settings):item.priority};}),stages,missing,incomparable,
  verdicts:evaluated.map(p=>{const v=p.failedVariant||p.variants[0];return{key:p.original.market+':'+p.original.symbol,subject:v.item.screenSubject||'signal',pass:!p.firstFailure,firstFailure:p.firstFailure||null,checks:v.result.checks,volume:v.result.volume||null};})};
}
