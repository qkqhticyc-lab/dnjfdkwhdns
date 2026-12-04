import {appendFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {shardFor} from '../screener-core.mjs';
import {fourHourRow, fourHourUniverse, FOUR_HOUR_MARKETS} from '../screener-fourhour.mjs';
import {collectFourHourHistory} from '../reversal-core.mjs';

const dir = '.cache/screener-fourhour';
const production = 'https://qkqhticyc-lab.github.io/dnjfdkwhdns/data/screener.json';
const [mode,market,part] = process.argv.slice(2);
const parts = 3;
await mkdir(dir,{recursive:true});

if (mode==='prepare') {
  const cron = process.env.FOUR_HOUR_CRON||'';
  const markets = !cron ? Object.keys(FOUR_HOUR_MARKETS) : /^12 13 |^42 15 /.test(cron) ? ['KR','JP'] : ['US'];
  const response = await fetch(production+'?scan='+Date.now(),{signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw Error('Daily screening snapshot HTTP '+response.status);
  const daily = await response.json();
  if(daily.rulesVersion!=='independent-v3'||!daily.items?.length) throw Error('Daily screening snapshot unavailable');
  const include = [];
  for (const market of markets) {
    const rows = fourHourUniverse(daily,market).map(({market,symbol,exchange,currency})=>({market,symbol,exchange,currency}));
    if(!rows.length) throw Error('Empty four-hour liquidity universe '+market);
    await writeFile(dir+'/universe-'+market+'.json',JSON.stringify(rows));
    for(let shard=0;shard<parts;shard++) include.push({market,shard});
    console.log(market,rows.length);
  }
  await appendFile(process.env.GITHUB_OUTPUT,'matrix='+JSON.stringify({include})+'\nmarkets='+JSON.stringify(markets)+'\n');
} else if(mode==='collect') {
  if(!FOUR_HOUR_MARKETS[market]||!['0','1','2'].includes(part)) throw Error('Invalid four-hour partition');
  const rows = JSON.parse(await readFile(dir+'/universe-'+market+'.json','utf8')).filter(row=>shardFor(row,parts)===+part);
  const start = new Date(), items = [];
  let cursor=0, failures=0, lastError=null;
  await Promise.all(Array.from({length:4},async()=>{
    while(cursor<rows.length){
      const stock=rows[cursor++];
      try {
        const history=await collectFourHourHistory({...stock,timezone:FOUR_HOUR_MARKETS[market].timezone},fetch,start);
        items.push(fourHourRow(stock,history.history,start));
      }catch(error){failures++;lastError=error.message;}
    }
  }));
  console.log(JSON.stringify({market,part,requested:rows.length,ok:items.length,failures,lastError}));
  await writeFile(dir+'/'+market+'-'+part+'.json',JSON.stringify({requested:rows.length,failed:failures,items}));
} else if(mode==='merge') {
  if(!FOUR_HOUR_MARKETS[market]) throw Error('Invalid four-hour market');
  const sections=await Promise.all(Array.from({length:parts},(_,n)=>readFile(dir+'/'+market+'-'+n+'.json','utf8').then(JSON.parse)));
  const items=sections.flatMap(part=>part.items).sort((a,b)=>a.symbol.localeCompare(b.symbol));
  const data={schemaVersion:1,timeframe:'4h',market,collectedAt:new Date().toISOString(),
    requested:sections.reduce((n,p)=>n+p.requested,0),failed:sections.reduce((n,p)=>n+p.failed,0),items};
  if(!items.length) throw Error('No complete four-hour histories '+market);
  await writeFile(dir+'/screener-4h-'+market+'.json',JSON.stringify(data));
  console.log(JSON.stringify({market,requested:data.requested,ok:items.length,failed:data.failed,latest:items.reduce((at,row)=>row.asOf>at?row.asOf:at,'')}));
} else {
  throw Error('Invalid four-hour scan stage');
}
