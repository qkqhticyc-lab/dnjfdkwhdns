import {collectStructureMetadata,structureSymbols} from './source.mjs';

const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type',
  'Access-Control-Allow-Methods':'GET,OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const cache=new Map<string,{expires:number,value:any}>();
const pending=new Map<string,Promise<any>>();

Deno.serve(async request=>{
  if(request.method==='OPTIONS')return new Response(null,{headers});
  if(request.method!=='GET')return new Response('{}',{status:405,headers});
  const q=new URL(request.url).searchParams;
  const item={market:q.get('market')||'',symbol:(q.get('symbol')||'').toUpperCase(),
    currency:q.get('currency')||'',exchange:(q.get('exchange')||'').slice(0,60)};
  try{structureSymbols(item);}
  catch{return new Response('{}',{status:400,headers});}
  const key=JSON.stringify(item),cached=cache.get(key);
  if(cached&&cached.expires>Date.now())return new Response(JSON.stringify(cached.value),{headers});
  if(!pending.has(key))pending.set(key,collectStructureMetadata(item).then(value=>{
    if(cache.size>=300)cache.delete(cache.keys().next().value!);
    cache.set(key,{value,expires:Date.now()+(value.status==='ok'?6*3600000:60000)});
    return value;
  }).finally(()=>pending.delete(key)));
  return new Response(JSON.stringify(await pending.get(key)),{headers});
});
