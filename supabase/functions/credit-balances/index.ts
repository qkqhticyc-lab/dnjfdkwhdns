import{collectCredit,retainCredit}from'../../../credit-core.mjs';
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-region','Access-Control-Allow-Methods':'GET,OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
let cached:any=null,expires=0,pending:Promise<any>|null=null;
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='GET')return new Response('{}',{status:405,headers});
 try{
  if(!cached||Date.now()>=expires){
   if(!pending)pending=collectCredit(fetch,new Date(),{previous:cached}).then(data=>{cached=data;expires=Date.now()+300000;return data;}).finally(()=>pending=null);
   await pending;
  }
  return new Response(JSON.stringify(cached),{headers});
 }catch(error){console.error('Official credit collection failed:',error.message);return new Response(JSON.stringify(cached?retainCredit(cached,new Date(),'Official collection unavailable'):{status:'unavailable'}),{headers,status:cached?200:503});}
});
