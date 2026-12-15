import './tierlist-rules.js';
import {runDeckMatrix} from './deck-sim.js';
export async function runTierlist(candidates,baseHash,defences,budget,workers,simulate,progress){
 const attacks=[{name:'Base deck',hash:baseHash,card_id:'base'},...candidates];
 // Keep large tierlists within the fast matrix runner's per-batch bound.
 const defenders=new Set(defences.map(d=>d.hash)).size;
 if(!defenders)throw Error('Enter at least one defence deck.');
 const batchSize=Math.min(1000,Math.floor(250000/defenders)),total=attacks.length*defenders;
 const result={matrix:[],uniqueMatchups:0,battlesPerMatchup:0};
 for(let start=0;start<attacks.length;start+=batchSize){
  const offset=result.uniqueMatchups;
  const part=await runDeckMatrix(attacks.slice(start,start+batchSize),defences,budget,workers,simulate,(done)=>progress?.(offset+done,total));
  result.matrix.push(...part.matrix);result.uniqueMatchups+=part.uniqueMatchups;result.battlesPerMatchup=part.battlesPerMatchup;
 }
 const round=n=>Number(n.toFixed(4));
 const averages=result.matrix.map(row=>round(row.reduce((sum,n)=>sum+n,0)/row.length)),baseline=averages[0];
 const rows=attacks.map((r,i)=>({...r,average:averages[i],improvement:round(averages[i]-baseline),winrates:result.matrix[i]}));
 const best=new Map();for(const r of rows.slice(1))best.set(r.card_id,Math.max(best.get(r.card_id)??-Infinity,r.improvement));
 rows.sort((a,b)=>a.card_id==='base'?-1:b.card_id==='base'?1:best.get(b.card_id)-best.get(a.card_id)||a.name.localeCompare(b.name)||b.improvement-a.improvement||b.level-a.level||a.rune.localeCompare(b.rune));
 return {rows,baseline,defences,battlesPerMatchup:result.battlesPerMatchup,uniqueMatchups:result.uniqueMatchups};
}
export function parseChampionLevels(value){return globalThis.TierlistRules.parseLevels(value);}
export function tierlistClassifier(row){return globalThis.TierlistRules.classifier(row);}
export function tierlistRows(rows,mode='all',search=''){
 const term=search.trim().toLowerCase();
 return rows.filter(r=>globalThis.TierlistRules.belongs(r,mode)&&(r.card_id==='base'||!term||[r.name,r.rune,tierlistClassifier(r),r.card_id,r.tribe1,r.tribe2].join(' ').toLowerCase().includes(term)));
}
export function tierlistExportRows(report,mode='all',search=''){
 return [['Name','Classifier','Tribe 1','Tribe 2','Rune','Champion level',...report.defences.map(d=>d.name),'Average winrate','Improvement'],...tierlistRows(report.rows,mode,search).map(r=>[r.name,tierlistClassifier(r),r.tribe1||'',r.tribe2||'',r.rune||'',r.champion?r.level:'',...r.winrates.map(n=>Number(n.toFixed(4))),r.average,r.improvement])];
}
function safeCell(value){if(typeof value==='number')return String(value);const s=String(value??'').replace(/[\t\r\n]+/g,' ');return /^\s*[=+@-]/.test(s)?"'"+s:s;}
export function tierlistTSV(report,mode='all',search=''){return tierlistExportRows(report,mode,search).map(row=>row.map(safeCell).join('\t')).join('\n');}
export function tierlistCSV(report,mode){return '\uFEFF'+tierlistExportRows(report,mode).map(row=>row.map(value=>'"'+safeCell(value).replaceAll('"','""')+'"').join(',')).join('\r\n');}
