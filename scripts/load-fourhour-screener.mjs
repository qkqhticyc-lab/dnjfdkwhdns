import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {FOUR_HOUR_MARKETS, validFourHourSnapshot, fourHourBasis} from '../screener-fourhour.mjs';

const dir='.cache/screener-fourhour';
const ownerRepo='qkqhticyc-lab/dnjfdkwhdns';
const gh=args=>execFileSync('gh',args,{encoding:'utf8',timeout:30000});
await mkdir(dir,{recursive:true});
for(const market of Object.keys(FOUR_HOUR_MARKETS)){
  const name='screener-4h-'+market,file=name+'.json';
  const previous=await fetch('https://qkqhticyc-lab.github.io/dnjfdkwhdns/data/'+file,{
    signal:AbortSignal.timeout(12000)
  }).then(r=>r.ok?r.json():null).catch(()=>null);
  let latest;
  try{
    const artifacts=JSON.parse(gh(['api',`repos/${ownerRepo}/actions/artifacts?name=${name}&per_page=5`])).artifacts;
    const artifact=artifacts.find(asset=>!asset.expired&&asset.name===name&&asset.workflow_run?.head_branch==='main');
    if(artifact){
      const target=dir+'/download-'+market;
      gh(['run','download',String(artifact.workflow_run.id),'--name',name,'--dir',target]);
      latest=JSON.parse(await readFile(target+'/'+file,'utf8'));
    }
  }catch(error){console.log(market,'Four-hour artifact unavailable:',error.message.slice(0,160));}
  const valid=[latest,previous].filter(snapshot=>validFourHourSnapshot(snapshot,market)&&snapshot.items.length)
    .map(snapshot=>({snapshot,basis:fourHourBasis({[market]:snapshot}).find(row=>row.market===market)}));
  valid.sort((a,b)=>b.basis.latest.localeCompare(a.basis.latest)||b.basis.current-a.basis.current||
    b.snapshot.collectedAt.localeCompare(a.snapshot.collectedAt));
  if(valid.length){
    await writeFile(dir+'/'+file,JSON.stringify(valid[0].snapshot));
    console.log(JSON.stringify(valid[0].basis));
  }
}
