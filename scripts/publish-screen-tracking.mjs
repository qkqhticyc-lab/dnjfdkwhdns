import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {firstPublishedSelections} from '../screening-history-core.mjs';
import {FILTER_VERSION,PRESET_LABELS} from '../screener-v2-core.mjs';
import {mergeTrackedSelections,observeTrackedSignal,trackingCutoff} from '../screen-tracking-core.mjs';

const site = 'https://qkqhticyc-lab.github.io/dnjfdkwhdns/';
const repo = process.env.GITHUB_REPOSITORY || 'qkqhticyc-lab/dnjfdkwhdns';
const root = '.cache/screening-history';
const read = async path => JSON.parse(await readFile(path,'utf8'));
const gh = (args) => execFileSync('gh',args,{encoding:'utf8',maxBuffer:32*1024*1024,timeout:30000});
const api = (path) => JSON.parse(gh(['api','--paginate','--slurp','repos/'+repo+path]));
const now = Date.now(), cutoff = trackingCutoff(now), attemptedAt = new Date(now).toISOString();
const previous = await (async () => {
  try {
    const response = await fetch(site+'data/screen-tracking.json',{signal:AbortSignal.timeout(15000)});
    if (!response.ok) return null;
    const data=await response.json();
    if(data.schemaVersion===1&&Array.isArray(data.rows)&&Array.isArray(data.processed))return data;
  } catch {}
  return null;
})();
const release=(await read('data/filter-releases.json')).releases.find(row=>row.filterVersion===FILTER_VERSION);
const earliest=Math.max(Date.parse(cutoff),Date.parse(release?.firstPublishedAt||cutoff)-3600000,
  Date.parse(previous?.checkedThrough||cutoff)-2*86400000);
const processed = new Map((previous?.processed||[]).filter(([,date])=>date>=cutoff));
let rows=previous?.rows||[], failed=false, received=0;
const snapshots=[], receipts=[];
const archiveDir=await mkdtemp(join(tmpdir(),'screen-publication-'));
const localArchive=process.env.SCREEN_TRACKING_ARCHIVE_DIR;

async function ingest(decisionPath,receiptPath) {
  const snapshot=JSON.parse(gunzipSync(await readFile(decisionPath)));
  const receipt=await read(receiptPath);
  const {decisionId,snapshotSha256,...payload}=snapshot;
  const hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  if (snapshot.stage!=='publication'||snapshot.filterVersion!==FILTER_VERSION||receipt.type!=='publication'
      ||!receipt.deploymentId||receipt.codeVersion!==snapshot.codeVersion
      ||receipt.runId!==snapshot.runId||receipt.attempt!==snapshot.attempt||hash!==snapshotSha256
      ||receipt.decisionId!==decisionId||receipt.snapshotSha256!==hash
      ||!(Date.parse(receipt.publishedAt)>=Date.parse(snapshot.evaluatedAt))) throw Error('Publication archive mismatch');
  if (receipt.publishedAt<cutoff) return;
  snapshots.push(snapshot);
  receipts.push(receipt);
}
try {
  if(localArchive) {
    // Offline replay accepts exactly the same verified decision/receipt pairs.
    const {readdir}=await import('node:fs/promises');
    for(const dir of await readdir(localArchive,{withFileTypes:true}))if(dir.isDirectory()){
      await ingest(join(localArchive,dir.name,'decision.json.gz'),join(localArchive,dir.name,'publication.json'));
    }
  } else {
    const query=new URLSearchParams({status:'completed',created:'>='+new Date(earliest).toISOString(),per_page:'100'});
    const runs=api('/actions/workflows/pages.yml/runs?'+query).flatMap(page=>page.workflow_runs||[]);
    for(const run of runs.sort((a,b)=>a.created_at.localeCompare(b.created_at))){
      const marker='run:'+run.id+':'+run.run_attempt;
      if(processed.has(marker))continue;
      try {
        const artifacts=api('/actions/runs/'+run.id+'/artifacts?per_page=100').flatMap(page=>page.artifacts||[]);
        for(const receipt of artifacts.filter(a=>!a.expired&&a.name.startsWith('screening-publication-receipt-'+run.id+'-'))){
          const suffix=receipt.name.slice('screening-publication-receipt-'.length);
          if(processed.has(suffix))continue;
          const decision=artifacts.find(a=>!a.expired&&a.name==='screening-publication-decisions-'+suffix);
          if(!decision)throw Error('Missing decision '+suffix);
          const dir=join(archiveDir,suffix);
          gh(['run','download',String(run.id),'--repo',repo,'--name',decision.name,'--dir',dir]);
          gh(['run','download',String(run.id),'--repo',repo,'--name',receipt.name,'--dir',dir]);
          await ingest(join(dir,'decision.json.gz'),join(dir,'publication.json'));
          processed.set(suffix,receipt.created_at);
          received++;
        }
        processed.set(marker,run.created_at);
      } catch(error) {failed=true;console.warn('Publication archive '+run.id+': '+error.message.split('\n')[0]);}
    }
  }
} catch(error) {failed=true;console.warn('Screening publication archive: '+error.message.split('\n')[0]);}
const verified=Object.keys(PRESET_LABELS).flatMap(preset=>firstPublishedSelections(snapshots,receipts,{preset}));
rows=mergeTrackedSelections(rows,verified).filter(row=>row.firstPublishedAt>=cutoff&&row.filterVersion===FILTER_VERSION);

const published=await read(process.env.SCREEN_TRACKING_SCAN||'data/screener.json');
const full=await read(process.env.SCREEN_TRACKING_FULL_SCAN||'.cache/screener-full/screener.json').catch(()=>null);
const sameScan=full?.collectedAt===published.collectedAt;
const raw=new Map((sameScan?full.items:[]).map(row=>[row.market+':'+row.symbol,row]));
const stocks=new Map(published.items.map(row=>[row.market+':'+row.symbol,row]));
const dates={KR:new Set(),US:new Set(),JP:new Set()}, latest={};
for(const stock of published.items)if(stock.status==='ok'&&dates[stock.market]){
  if(stock.asOf>(latest[stock.market]||''))latest[stock.market]=stock.asOf;
  dates[stock.market].add(stock.asOf);
}
for(const [market, benchmark] of Object.entries({KR:'KOSPI',US:'SPY',JP:'TOPIX'})){
  for(const bar of published.rankBenchmarks?.[benchmark]?.points||[])if(bar.date<=latest[market])dates[market].add(bar.date);
}
for(const stock of raw.values())for(const [date] of stock.trackingBars||[])dates[stock.market]?.add(date);
const marketDates=Object.fromEntries(Object.entries(dates).map(([market,values])=>[market,[...values].sort()]));
for(const row of rows){
  const stock=stocks.get(row.key), source=raw.get(row.key);
  row.observation=observeTrackedSignal(row,stock,source?.trackingBars,source?.trackingExits||source?.alertHistory,marketDates[row.market]);
}
const output={schemaVersion:1,filterVersion:FILTER_VERSION,checkedThrough:failed?previous?.checkedThrough||null:attemptedAt,
  collectedAt:published.collectedAt,attemptedAt,status:failed?(rows.length?'stale':'unavailable'):'ok',
  processed:[...processed],rows};
await mkdir(root,{recursive:true});
await writeFile(root+'/screen-tracking.json',JSON.stringify(output));
console.log(JSON.stringify({tracked:rows.length,archivePairs:received,status:output.status,priceBars:sameScan&&raw.values().some(row=>row.trackingBars?.length)}));
