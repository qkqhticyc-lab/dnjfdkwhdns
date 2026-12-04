import {ENTRY_LABELS,screenEntryType} from './entry-types.mjs';
import {GROUP_TYPES} from './screener-groups.mjs';

const idOf = row => [row.filterVersion, row.preset, row.key, row.signal.type, row.signal.date].join(':');
export const trackingCutoff = now => new Date(now - 90 * 86400000).toISOString();
const pct = (value, entry) => Number.isFinite(value) && value > 0 && entry > 0 ? (value / entry - 1) * 100 : null;

export function mergeTrackedSelections(previous, verified) {
  const rows = new Map();
  for (const record of [...previous, ...verified]) {
    const id = idOf(record), saved = rows.get(id);
    if (saved && saved.firstPublishedAt <= record.firstPublishedAt) continue;
    const {key, market, symbol, name, currency, signal, preset, filterVersion, firstPublishedAt, decisionId, metrics} = record;
    rows.set(id, {key, market, symbol, name, currency, signal, preset, filterVersion, firstPublishedAt, decisionId,
      metrics: {sector: metrics?.sector, rsi: metrics?.rsi, volumeRatio: metrics?.volumeRatio,
        averageTurnover: metrics?.averageTurnover, medianTurnover: metrics?.medianTurnover},
      ...(record.observation ? {observation: record.observation} : {}),
    });
  }
  return [...rows.values()];
}

export function observeTrackedSignal(record, stock, bars, events = [], marketDates = []) {
  const {signal} = record, previous = record.observation || {};
  const current = stock?.status==='ok' && (!previous.date || stock.asOf>=previous.date);
  const same = current && stock.signal?.asOf === signal.date && screenEntryType(stock.signal) === signal.type;
  const exit = events.find(event => event.kind === 'exit' && event.entryAt === signal.date && event.type === signal.type);
  const exitDate = previous.exitDate || exit?.asOf || (same && stock.signal.status === 'closed' ? stock.signal.exitAt : null) || null;
  const status = exitDate || previous.status==='closed' || same && stock.signal.status === 'closed' ? 'closed'
    : same && stock.signal.status === 'active' ? 'active' : current ? 'unknown' : previous.status || 'unknown';
  const date = current ? stock.asOf : previous.date;
  const close = current ? stock.price : previous.close;
  const after = (bars || []).filter(([day]) => day > signal.date && (!date || day <= date));
  const barDates = new Set(bars?.map(([day]) => day));
  const complete = (barDates.has(signal.date) && bars.at(-1)?.[0] === date &&
    marketDates.every(day => day <= signal.date || day > date || barDates.has(day)))
    || (!bars?.length && previous.date===date && previous.partial===false);
  const peak = Math.max(previous.peak ?? signal.entry, ...after.map(([,high]) => high));
  function touch(level, index, direction, earlier) {
    if (!(level > 0)) return {date:null, known:false};
    const found = after.find(bar => direction * bar[index] >= direction * level)?.[0];
    const hit = [earlier?.date, found].filter(Boolean).sort()[0] || null;
    return {date:hit, known:!!hit || complete};
  }
  const dates = bars?.length && date === marketDates.at(-1) ? bars.map(([day]) => day) : marketDates;
  const age = same && stock.asOf === marketDates.at(-1) && Number.isFinite(stock.signal.age) ? stock.signal.age
    : dates.length && dates[0] <= signal.date ? dates.filter(day => day > signal.date).length
    : dates.length && dates.at(-1) > signal.date ? dates.length : null;
  return {status, exitDate, date:date||null,close:close??null, age, returnPct:pct(close,signal.entry),
    peak:after.length || complete || previous.peak != null ? peak : null,
    peakPct:after.length || complete || previous.peak != null ? pct(peak,signal.entry) : null,
    partial:!complete, tp1:touch(signal.tp1,1,1,previous.tp1), tp2:touch(signal.tp2,1,1,previous.tp2),
    stop:touch(signal.initialStop,2,-1,previous.stop),
  };
}

export function filterTrackedSignals(rows, {preset, market='ALL', group='all', state='all', age='all', query='', excluded=[]}) {
  const needle=query.toLowerCase(), hidden=new Set(excluded);
  return rows.filter(row => {
    const type=row.signal.type, observation=row.observation;
    const types=GROUP_TYPES[group]||GROUP_TYPES.all;
    const groupMatch=group==='all'||types.includes(type)||types.includes('confirmed')&&['breakout','pullback','triangle','boxRetest'].includes(type);
    return row.preset===preset && !hidden.has(row.key) && (market==='ALL'||row.market===market)
      && groupMatch && (state==='all'||observation?.status===state)
      && (age==='all'||Number.isFinite(observation?.age)&&observation.age<(Number(age)===0?1:Number(age)))
      && (!needle||[row.name,row.symbol].some(value=>value?.toLowerCase().includes(needle)));
  });
}

export const trackedSignalLabel = type => type==='supportBounce' ? '지지 반등 확인' : ENTRY_LABELS[type]||'유형 확인 중';
