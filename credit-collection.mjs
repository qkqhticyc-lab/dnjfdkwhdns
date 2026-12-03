import{collectCredit,validateCreditData,CREDIT_SOURCE,DEPOSIT_SOURCE}from'./credit-core.mjs';
export function acceptCreditCollection(data,previous,now=new Date()){
 const today=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 if(!validateCreditData(data)||data.status!=='ok'||data.sourceProvider!=='KOFIA'||data.source!==CREDIT_SOURCE||data.depositSource!==DEPOSIT_SOURCE||data.asOf>today)throw Error('Invalid official credit collection');
 if(Date.parse(data.collectedAt)>now.getTime()+120000||now.getTime()-Date.parse(data.collectedAt)>6*3600000)throw Error('Credit collection is not fresh');
 if(previous?.sourceProvider==='KOFIA'&&(data.asOf<previous.asOf||data.sourceDates?.credit<previous.asOf&&data.sourceDates?.deposit<previous.asOf))throw Error('Official source returned an older basis date');
 return data;
}
export async function collectCreditReliable({previous,config,pause}={},fetcher=fetch,now=new Date()){
 let directError;try{return acceptCreditCollection(await collectCredit(fetcher,now,{previous,pause}),previous,now);}catch(error){directError=error;}
 try{
  if(!config?.supabase?.url||!config.supabase.publishableKey||!config.supabase.edgeAnonKey)throw Error('Backup collector not configured');
  const r=await fetcher(config.supabase.url+'/functions/v1/credit-balances',{headers:{apikey:config.supabase.publishableKey,Authorization:'Bearer '+config.supabase.edgeAnonKey,'x-region':'ap-northeast-2'},cache:'no-store',signal:AbortSignal.timeout(75000)});
  if(!r.ok)throw Error('Backup credit source HTTP '+r.status);const data=acceptCreditCollection(await r.json(),previous,now);
  return{...data,collectionRoute:'seoul-fallback'};
 }catch(error){throw Error('Direct: '+directError.message+'; backup: '+error.message);}
}
