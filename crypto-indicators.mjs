import {lastThreeDays} from './indicator-history.mjs';
import {indicatorFromHistory} from './quotes-core.mjs';

export const CRYPTO_INDICATORS = [
  {id:'btc', name:'비트코인', symbol:'BTC/USD', digits:2},
  {id:'eth', name:'이더리움', symbol:'ETH/USD', digits:2},
  {id:'sol', name:'솔라나', symbol:'SOL/USD', digits:2}
].map(def => ({
  ...def,
  kind:'crypto',
  unit:'USD',
  market:def.symbol.replace('/', '').toLowerCase(),
  source:'https://www.bitstamp.net/markets/'+def.symbol.toLowerCase()+'/'
}));

const provider = 'bitstamp';
const api = 'https://www.bitstamp.net/api/v2/';
const kst = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
});
const compactTime = date => kst.format(date).replace(/\D/g, '');

function quote(def, data, now) {
  const price = Number(data.last);
  const reference = Number(data.open_24);
  const time = Number(data.timestamp) * 1000;
  if (data.market_type !== 'SPOT' || !Number.isFinite(price) || price <= 0 ||
      !Number.isFinite(time) || time <= 0 || time > now.getTime() + 60000) {
    throw Error('Invalid crypto quote');
  }
  const change = Number.isFinite(reference) && reference > 0 ? price - reference : null;
  const date = new Date(time);
  return {
    ...def, code:def.symbol, provider, status:'ok', price, change,
    changePercent:change == null ? null : change / reference * 100,
    quoteAt:date.toISOString(), points:[{at:compactTime(date), price}]
  };
}

function history(def, data, step, now) {
  const feed = data?.data;
  if ((feed?.market ?? feed?.pair) !== def.symbol || !Array.isArray(feed.ohlc)) {
    throw Error('Invalid crypto history');
  }
  const bars = new Map();
  for (const row of feed.ohlc) {
    const time = Number(row.timestamp);
    const close = Number(row.close);
    if (time > 0 && Number.isInteger(time) && (time + step) * 1000 <= now.getTime() &&
        Number.isFinite(close) && close > 0) bars.set(time, {time, close});
  }
  const sorted = [...bars.values()].sort((a,b) => a.time - b.time);
  if (!sorted.length) throw Error('No completed crypto candles');
  if (step === 86400) {
    const dated = sorted.map(bar => ({...bar, date:new Date(bar.time * 1000).toISOString().slice(0,10)}));
    return {...indicatorFromHistory(def, {bars:dated}, now), source:def.source, provider};
  }
  const points = lastThreeDays(sorted.map(bar => ({
    at:compactTime(new Date((bar.time + step) * 1000)), price:bar.close
  })));
  return {id:def.id, code:def.symbol, provider, status:'ok', points};
}

export async function collectCryptoIndicators(type, fetcher = fetch, now = new Date()) {
  const step = type === 'intraday' ? 300 : 86400;
  const items = await Promise.all(CRYPTO_INDICATORS.map(async def => {
    const path = type === 'quote'
      ? 'ticker/'+def.market+'/'
      : 'ohlc/'+def.market+'/?'+new URLSearchParams({
        step:String(step), limit:type === 'intraday' ? '864' : '110', exclude_current_candle:'true'
      });
    try {
      const response = await fetcher(api + path, {cache:'no-store', signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw Error('Crypto source HTTP '+response.status);
      const data = await response.json();
      return type === 'quote' ? quote(def,data,now) : history(def,data,step,now);
    } catch {
      return {id:def.id, code:def.symbol, provider, status:'unavailable'};
    }
  }));
  return {collectedAt:now.toISOString(), items};
}
