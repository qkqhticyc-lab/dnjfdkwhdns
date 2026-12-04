import {excludedStock, passesLiquidity} from './screener-core.mjs';
import {NEW_LIQUIDITY} from './screener-v2-core.mjs';
import {analyzeStrategy} from './strategy-core.mjs';
import {entrySnapshot} from './entry-snapshot.mjs';
import {rankInputs} from './screener-rank.mjs';
import {locationInputs} from './screener-location.mjs';
import {screenFeatureInputs} from './screen-feature-inputs.mjs';
import {reboundCandidate} from './rebound-candidate-core.mjs';

export const FOUR_HOUR_MARKETS = {
  KR:{label:'한국',timezone:'Asia/Seoul'},
  US:{label:'미국',timezone:'America/New_York'},
  JP:{label:'일본',timezone:'Asia/Tokyo'}
};

export function fourHourUniverse(daily, market) {
  const limits = NEW_LIQUIDITY[market].basic;
  const rows = daily.items.filter(row => row.market === market && row.status === 'ok' && !excludedStock(row));
  const latest = rows.reduce((date,row) => row.asOf > date ? row.asOf : date, '');
  return rows.filter(row => row.asOf === latest && (passesLiquidity(row) ||
    row.liquidity?.average >= limits.average && row.liquidity?.median >= limits.median &&
    row.marketCap?.currency === row.currency && row.marketCap?.value >= limits.cap));
}

export function fourHourRow(stock, history, now = new Date()) {
  const rows = history.filter(bar => !bar.provisional && Date.parse(bar.asOf) <= now.getTime());
  if (rows.length < 60) throw Error('Insufficient closed four-hour history');
  const guide = analyzeStrategy(rows,{observedIndicators:true});
  const last = guide.frames.at(-1), signal = entrySnapshot(guide,last.asOf);
  const index = signal ? guide.frames.findIndex(bar => bar.asOf === signal.asOf) : -1;
  const screenFeatures=screenFeatureInputs(rows,guide,signal,stock.market);
  return {
    market:stock.market, symbol:stock.symbol, status:'ok', timeframe:'4h',
    asOf:last.asOf, collectedAt:now.toISOString(), price:last.close,
    changePercent:(last.close/rows.at(-2).close-1)*100, rsi:last.rsi,
    volumeRatio:screenFeatures.currentVolume.regularRatio, trend:last.trend, durationMinutes:rows.at(-1).durationMinutes,
    signal:signal ? {...signal,age:guide.frames.length-1-index} : null,
    state:signal?.status==='active'?'active':last.ema8>last.ema14&&last.ema14>last.ema21&&last.close>last.ema14?'setup':signal?.status==='closed'?'closed':'none',
    candidate:reboundCandidate(guide.frames),
    screenFeatures,
    locationInputs:locationInputs(guide,signal), rankInputs:rankInputs(last)
  };
}

export function validFourHourSnapshot(data, market) {
  return data?.schemaVersion===1 && data.timeframe==='4h' && data.market===market &&
    Number.isFinite(Date.parse(data.collectedAt)) && Number.isInteger(data.requested) &&
    Number.isInteger(data.failed) && Array.isArray(data.items) &&
    data.requested===data.items.length+data.failed &&
    data.items.every(row => row.market===market && row.timeframe==='4h' && row.status==='ok' &&
      typeof row.symbol==='string' && Number.isFinite(Date.parse(row.asOf)) &&
      Date.parse(row.asOf)<=Date.parse(data.collectedAt) && Number.isFinite(row.price) && row.price>0);
}

export function fourHourBasis(snapshots) {
  return Object.entries(FOUR_HOUR_MARKETS).map(([market,{label}]) => {
    const scan = snapshots[market];
    const latest = scan?.items.reduce((at,row) => row.asOf > at ? row.asOf : at, '') || null;
    return {market,label,latest,current:scan?.items.filter(row=>row.asOf===latest).length||0,
      requested:scan?.requested??null,failed:scan?.failed??null,collectedAt:scan?.collectedAt??null};
  });
}

export function joinFourHourRows(daily, snapshots) {
  const byKey = new Map(daily.map(row=>[row.market+':'+row.symbol,row]));
  return fourHourBasis(snapshots).flatMap(({market,latest}) =>
    (snapshots[market]?.items||[]).filter(bar=>bar.asOf===latest).flatMap(bar=>{
      const stock = byKey.get(market+':'+bar.symbol);
      return stock ? [{...stock,...bar}] : [];
    }));
}

export function formatScreenerTime(at, timeframe) {
  if (timeframe!=='4h') return at||'—';
  if (!Number.isFinite(Date.parse(at))) return '—';
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at));
}
