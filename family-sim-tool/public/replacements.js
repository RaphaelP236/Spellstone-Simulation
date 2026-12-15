// Player-deck inventory comparisons. No game actions or network requests.
export function weightedRate(rates, opponents) {
 const total=opponents.reduce((n,o)=>n+(o.weight||1),0);
 return rates.reduce((n,r,i)=>n+r*(opponents[i].weight||1),0)/total;
}
function similarity(a,b){
 const counts=xs=>{const m=new Map();for(const x of xs)m.set(x,(m.get(x)||0)+1);return m;},aa=counts(a),bb=counts(b);
 let shared=0;for(const [id,n]of aa)shared+=Math.min(n,bb.get(id)||0);
 return shared/Math.max(a.length,b.length,1);
}
export function difficultOpponents(rates,features,limit=5){
 const selected=[];
 for(const i of rates.map((_,i)=>i).sort((a,b)=>rates[a]-rates[b]||a-b)){
  if(selected.every(j=>similarity(features[i],features[j])<.65))selected.push(i);
  if(selected.length===limit)break;
 }
 return selected;
}
export function retainedCandidates(report){
 const base=report.rows.find(r=>r.original),hard=report.hard;
 return new Set(report.rows.filter(r=>{
  if(r.original)return true;
  // Conservative binomial uncertainty: don't bench a card on a noisy small run.
  const totalWeight=report.opponents.reduce((n,o)=>n+(o.weight||1),0);
  let variance=0;
  for(let i=0;i<report.opponents.length;i++){
   const w=(report.opponents[i].weight||1)/totalWeight,p=r.rates[i]/100,q=base.rates[i]/100;
   variance+=w*w*(p*(1-p)+q*(1-q))/report.per;
  }
  const margin=1.96*100*Math.sqrt(variance);
  const hardGain=hard.length?hard.reduce((n,i)=>n+r.rates[i]-base.rates[i],0)/hard.length:0;
  return r.average-base.average+margin>=-1||hardGain>=1;
 }).map(r=>r.key));
}
export function prunedCandidates(report,previous=new Set()){
 const retained=retainedCandidates(report),pruned=new Set(previous);
 // Only bench variants actually tested. A copy unavailable in an earlier slot
 // may become legal when a different card is removed on the next iteration.
 for(const row of report.rows){if(retained.has(row.key))pruned.delete(row.key);else pruned.add(row.key);}
 return pruned;
}
export function replacementRows(report,{enemyHash=null,ascending=false}={}){
 const index=enemyHash===null?-1:report.opponents.findIndex(o=>o.hash===enemyHash);
 if(enemyHash!==null&&index<0)throw Error('Unknown enemy deck for sorting.');
 const value=row=>index<0?row.average:row.rates[index];
 return report.rows.filter(row=>!row.original).sort((a,b)=>(ascending?1:-1)*(value(a)-value(b))||b.average-a.average||a.label.localeCompare(b.label));
}
export async function compareReplacements({candidates,opponents,features,budget,workers,simulate,progress=()=>{}}){
 if(!candidates.length||!candidates[0].original||!opponents.length)throw Error('Missing original deck or opponents.');
 if(!Number.isInteger(budget)||budget<100||budget>1000000)throw Error('Choose 100–1,000,000 sims per candidate.');
 const per=Math.ceil(budget/opponents.length),rates=candidates.map(()=>Array(opponents.length)),jobs=candidates.length*opponents.length;
 let next=0,done=0;
 await Promise.all(Array.from({length:workers},async(_,wi)=>{
  while(next<jobs){
   const job=next++,ci=Math.floor(job/opponents.length),oi=job%opponents.length;
   const result=await simulate(candidates[ci].hash,opponents[oi].hash,per,wi);
   if(result.games!==per||!Number.isInteger(result.wins)||result.wins<0||result.wins>per)throw Error('Incomplete replacement simulation results.');
   rates[ci][oi]=result.rate??100*result.wins/per;
   progress(++done,jobs);
  }
 }));
 const rows=candidates.map((c,i)=>({...c,rates:rates[i],average:weightedRate(rates[i],opponents)}));
 const baseline=rows[0].average,hard=difficultOpponents(rates[0],features);
 for(const row of rows)row.gain=row.average-baseline;
 rows.sort((a,b)=>b.average-a.average||Number(b.original)-Number(a.original)||a.label.localeCompare(b.label));
 return {rows,opponents,features,hard,per,baseline};
}
