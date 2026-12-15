export async function optimizeRunes(original,slots,casesFor,score,{progress=()=>{},stopped=()=>false}={}){
 if(!slots.length)throw Error('Add creature cards to the deck before optimizing runes.');
 const cache=new Map(),check=()=>{if(stopped())throw Error('Rune optimization stopped.');};
 async function evaluate(hashes){check();const missing=[...new Set(hashes)].filter(h=>!cache.has(h));if(missing.length){const values=await score(missing);check();if(values.length!==missing.length||values.some(n=>!Number.isFinite(n)||n<0||n>100))throw Error('Incomplete rune simulation results.');missing.forEach((h,i)=>cache.set(h,values[i]));}return hashes.map(h=>cache.get(h));}
 const baseline=(await evaluate([original]))[0];let hash=original,winrate=baseline;const changes=[];
 for(const [index,slot]of slots.entries()){
  check();progress(index,slots.length,slot.name);const variants=await casesFor(hash,slot.slot);check();if(!variants.length||variants[0].hash!==hash)throw Error('Invalid rune comparison baseline.');
  const values=await evaluate(variants.map(v=>v.hash)),before=winrate;let best=0;for(let i=1;i<values.length;i++)if(values[i]>values[best]+1e-9)best=i;
  const winner=variants[best];let individual=0;
  if(best&&values[best]>before+1e-9){const standalone=await casesFor(original,slot.slot),single=standalone.find(v=>v.rune_id===winner.rune_id);if(!single)throw Error('Selected rune could not be compared with the original deck.');individual=(await evaluate([single.hash]))[0]-baseline;hash=winner.hash;winrate=values[best];}
  changes.push({slot:slot.slot,name:slot.name,oldRune:variants[0].rune,rune:winner.rune,rune_id:winner.rune_id,before,after:winrate,gain:winrate-before,individual,changed:hash!==variants[0].hash,trials:variants.map((v,i)=>({rune:v.rune,winrate:values[i],gain:values[i]-before}))});
  progress(index+1,slots.length,slot.name);
 }
 return {original,hash,baseline,winrate,gain:winrate-baseline,changes,evaluations:cache.size};
}
