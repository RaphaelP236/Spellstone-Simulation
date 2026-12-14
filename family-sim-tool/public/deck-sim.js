// All calculations stay in the browser. Repeated hashes keep their player weights.
export function deckSimSummary(attacks,defences,matrix,topX){
 if(!attacks.length||!defences.length||matrix.length!==attacks.length||matrix.some(r=>r.length!==defences.length||r.some(v=>!Number.isFinite(v)||v<0||v>100)))throw Error('Incomplete deck simulation results.');
 const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
 const off=attacks.map((r,i)=>({...r,index:i,average:mean(matrix[i])}));
 const def=defences.map((r,j)=>({...r,index:j,average:mean(matrix.map(row=>100-row[j]))}));
 const order=rows=>[...rows].sort((a,b)=>b.average-a.average||a.index-b.index);
 const topAttack=order(off).slice(0,topX),topDefence=order(def).slice(0,topX);
 for(const r of off)r.topAverage=mean(topDefence.map(d=>matrix[r.index][d.index]));
 for(const r of def)r.topAverage=mean(topAttack.map(a=>100-matrix[a.index][r.index]));
 function ranked(rows){const result=order(rows);result.forEach((r,i)=>r.rank=i+1);[...rows].sort((a,b)=>b.topAverage-a.topAverage||a.index-b.index).forEach((r,i)=>r.topRank=i+1);return result;}
 return {offence:ranked(off),defence:ranked(def),topAttackCount:topAttack.length,topDefenceCount:topDefence.length};
}
export function deckSimBudget(total,defenceCount){
 if(!Number.isInteger(total)||total<100||total>1000000||!Number.isInteger(defenceCount)||defenceCount<1)throw Error('Choose a valid simulation budget and defence pool.');
 // Python round uses ties to even, unlike JavaScript Math.round.
 const whole=Math.floor(total/defenceCount),remainder=total%defenceCount;
 const sims=whole+(remainder*2>defenceCount||(remainder*2===defenceCount&&whole%2)?1:0);
 if(sims<1)throw Error('Increase sims per offence deck: the budget is too small for this defence pool.');return sims;
}
export async function runDeckMatrix(attacks,defences,budget,workers,simulate,progress=()=>{}){
 const sims=deckSimBudget(budget,defences.length);
 const uniqueAttack=[...new Set(attacks.map(r=>r.hash))],uniqueDefence=[...new Set(defences.map(r=>r.hash))];
 const total=uniqueAttack.length*uniqueDefence.length;if(!total||total>250000)throw Error('Choose pools containing 1–250,000 unique deck matchups.');
 const scores=Array.from({length:uniqueAttack.length},()=>Array(uniqueDefence.length));let next=0,done=0;
 await Promise.all(Array.from({length:workers},async(_,worker)=>{while(next<total){const job=next++,i=Math.floor(job/uniqueDefence.length),j=job%uniqueDefence.length;const result=await simulate(uniqueAttack[i],uniqueDefence[j],sims,worker);if(result.games!==sims||!Number.isFinite(result.wins)||result.wins<0||result.wins>result.games)throw Error('Simulator returned an incomplete matchup.');scores[i][j]=100*result.wins/result.games;progress(++done,total);}}));
 const ai=new Map(uniqueAttack.map((h,i)=>[h,i])),di=new Map(uniqueDefence.map((h,i)=>[h,i]));return {matrix:attacks.map(a=>defences.map(d=>scores[ai.get(a.hash)][di.get(d.hash)])),uniqueMatchups:total,battlesPerMatchup:sims};
}

function sheetCell(value){const text=String(value??'').replace(/[\t\r\n]+/g,' ');return /^\s*[=+@-]/.test(text)?"'"+text:text;}
const sheetRows=rows=>rows.map(row=>row.map(sheetCell).join('\t')).join('\n');
export function deckSimRankingsTSV(report){
 const rows=[];
 for(const [title,data,count]of [['Offence',report.offence,report.topDefenceCount],['Defence',report.defence,report.topAttackCount]]){
  if(rows.length)rows.push([]);rows.push([title]);
  for(const [label,value]of [['Player',r=>r.name],['Deck hash',r=>r.hash],['Average win rate',r=>`${r.average.toFixed(2)}%`],['Rank',r=>r.rank],[`Win rate vs top ${count}`,r=>`${r.topAverage.toFixed(2)}%`],[`Rank vs top ${count}`,r=>r.topRank]])rows.push([label,...data.map(value)]);
 }
 return sheetRows(rows);
}
export function deckSimMatrixTSV(report,matrix){return sheetRows([['Attacker win rate',...report.defence.map(r=>r.name)],...report.offence.map(a=>[a.name,...report.defence.map(d=>`${matrix[a.index][d.index].toFixed(2)}%`)])]);}
