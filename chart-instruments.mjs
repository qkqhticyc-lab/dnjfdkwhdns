const instrument=(market,symbol,name,exchange,venue,unit,digits)=>({market,symbol,name,exchange,venue,unit,digits,currency:'USD'});
export const CHART_INSTRUMENT_GROUPS=[
  {label:'미국 지수',items:[
    instrument('FUT','YM=F','다우 선물','CBOT','CBT','pt',0),
    instrument('FUT','NQ=F','나스닥 100 선물','CME','CME','pt',2),
    instrument('FUT','ES=F','S&P 500 선물','CME','CME','pt',2),
    instrument('INDEX','^VIX','VIX 변동성 지수','Cboe','CXI','pt',2)
  ]},
  {label:'금속 선물',items:[
    instrument('FUT','GC=F','금 선물','COMEX','CMX','USD/트로이온스',2),
    instrument('FUT','SI=F','은 선물','COMEX','CMX','USD/트로이온스',3),
    instrument('FUT','HG=F','구리 선물','COMEX','CMX','USD/파운드',4)
  ]},
  {label:'암호화폐 · USD 현물',items:[
    instrument('CRYPTO','BTC-USD','비트코인','Yahoo 종합 시세','CCC','USD',2),
    instrument('CRYPTO','ETH-USD','이더리움','Yahoo 종합 시세','CCC','USD',2),
    instrument('CRYPTO','SOL-USD','솔라나','Yahoo 종합 시세','CCC','USD',2)
  ]}
];
const catalog=new Map(CHART_INSTRUMENT_GROUPS.flatMap(group=>group.items.map(item=>[item.market+':'+item.symbol,item])));
export const chartInstrument=(market,symbol)=>catalog.get(market+':'+symbol);
export const isChartInstrumentMarket=market=>['FUT','INDEX','CRYPTO'].includes(market);

const aliases={
  'YM=F':['YM','Dow','Dow Jones'], 'NQ=F':['NQ','Nasdaq','Nasdaq 100'],
  'ES=F':['ES','SP500','S&P 500'], '^VIX':['VIX','변동성지수'],
  'GC=F':['GC','Gold','골드'], 'SI=F':['SI','Silver','실버'], 'HG=F':['HG','Copper','코퍼'],
  'BTC-USD':['BTC','Bitcoin'], 'ETH-USD':['ETH','Ethereum'], 'SOL-USD':['SOL','Solana']
};
const searchKey=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
export function findChartInstruments(query){
  const key=searchKey(query);
  if(!key)return [];
  return [...catalog.values()].filter(item=>[item.name,item.symbol,...aliases[item.symbol]]
    .some(value=>searchKey(value).includes(key)));
}
