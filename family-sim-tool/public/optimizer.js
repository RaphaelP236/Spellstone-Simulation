// Map/dungeon hill-climb, ported from deck_opimization_node.py. No network access.
export async function optimize({deck:starting,inventory,rounds=30,replacementSlots=7,minGain=.3,screenSims=2000,verifySims=20000,seed=1337},score,{log=()=>{},checkpoint=()=>{},stopped=()=>false}={}){
 if(!Number.isInteger(rounds)||rounds<1||rounds>500||!Number.isInteger(replacementSlots)||replacementSlots<1||replacementSlots>30)throw Error('Choose 1–500 rounds and 1–30 replacement slots.');
 const byId=new Map(inventory.map(u=>[u.index,u])),hash=d=>d.map(i=>byId.get(i).code).join('');
 const legal=d=>new Set(d).size===d.length&&d.filter(i=>byId.get(i).mythic).length<=3;
 if(!starting?.length||starting.some(i=>!byId.has(i))||!legal(starting))throw Error('Invalid owned starting deck.');
 const original=[...starting],originalHash=hash(original),history=[],visited=new Set([originalHash]);let deck=[...original],budget=screenSims,stable=0,lastHero=0;
 const check=()=>{if(stopped())throw Error('Optimization stopped.');};
 const scores=async(decks,n,s)=>{check();const values=await score(decks.map(hash),n,s);check();if(values.length!==decks.length||values.some(v=>!Number.isFinite(v)||v<0||v>100))throw Error('Invalid optimization scores.');return values;};
 const emit=(status='checkpoint',validation=null)=>checkpoint({hash:hash(deck),original_hash:originalHash,history:[...history],status,validation,cards:deck.map(i=>byId.get(i).label)});
 emit('Starting deck');
 for(let round=1;round<=rounds;round++){
  check();log(`Round ${round}/${rounds} · ${budget} screening battles per candidate`);
  if(stable<3||round-lastHero>=5){
   const variants=new Map([[hash(deck),deck]]),used=new Set(deck.slice(1));
   for(const u of inventory)if(u.hero&&!used.has(u.index)){const proposed=[u.index,...deck.slice(1)];if(legal(proposed)&&!variants.has(hash(proposed)))variants.set(hash(proposed),proposed);}
   const choices=[...variants.values()];log(`Comparing ${choices.length} owned hero variants (${verifySims} battles each)`);
   const rates=await scores(choices,verifySims,seed+20000+round);let winner=0;for(let i=1;i<rates.length;i++)if(rates[i]>rates[winner])winner=i;
   let changed=false;
   if(winner&&rates[winner]-rates[0]>=minGain){const checked=await scores([deck,choices[winner]],verifySims,seed+30000+round);const gain=checked[1]-checked[0];if(gain>=minGain){const proposed=choices[winner];history.push({round,stage:'hero',slot:0,removed:byId.get(deck[0]).label,added:byId.get(proposed[0]).label,gain_pp:gain,before_score:checked[0],after_score:checked[1]});deck=proposed;visited.add(hash(deck));changed=true;log(`Hero improved by ${gain.toFixed(2)} pp: ${history.at(-1).removed} -> ${history.at(-1).added}`);emit();}}
   stable=changed?1:stable+1;lastHero=round;
  }else log('Hero stable; skipping hero comparison this round');
  if(deck.length<2)break;
  const s=seed+round,baseline=(await scores([deck],budget,s))[0];
  const removals=deck.slice(1).map((_,i)=>deck.filter((__,j)=>j!==i+1)),removalRates=await scores(removals,budget,s);
  const slots=deck.slice(1).map((_,i)=>i+1).sort((a,b)=>removalRates[b-1]-removalRates[a-1]).slice(0,replacementSlots);
  log(`Baseline ${baseline.toFixed(2)}% · testing ${slots.length} weakest slots (all ${deck.length-1} slots ranked)`);
  const strikes=new Map(),candidates=new Map(),earlyChecked=new Set();let early=null,screened=0;
  for(const slot of slots){
   const slotLabel=byId.get(deck[slot]).label;
   log(`Testing slot ${slot}: ${slotLabel}`);
   const used=new Set(deck.filter((_,i)=>i!==slot)),variants=new Map();
   for(const u of inventory){if(!u.eligible||u.hero||used.has(u.index)||(strikes.get(u.code)||0)>=5)continue;const proposed=[...deck];proposed[slot]=u.index;const h=hash(proposed);if(legal(proposed)&&!visited.has(h)&&!variants.has(h))variants.set(h,{deck:proposed,key:u.code,slot,hash:h});}
   const entries=[...variants.values()];
   for(let start=0;start<entries.length;start+=40){
    check();const batch=entries.slice(start,start+40),rates=await scores(batch.map(v=>v.deck),budget,s);
    batch.forEach((v,i)=>{candidates.set(v.hash,{...v,score:rates[i]});if(rates[i]<baseline-3)strikes.set(v.key,(strikes.get(v.key)||0)+1);});screened+=batch.length;
    log(`Slot ${slot} (${slotLabel}): ${screened} candidates screened · ${[...strikes.values()].filter(n=>n>=5).length} variants benched`);
    const strong=[...candidates.values()].filter(v=>v.score-baseline>=2&&!earlyChecked.has(v.hash)).sort((a,b)=>b.score-a.score).slice(0,5);
    for(const candidate of strong){earlyChecked.add(candidate.hash);const checked=await scores([deck,candidate.deck],verifySims,seed+10000+round);if(checked[1]-checked[0]>=Math.max(2,minGain)){early={candidate,checked};log(`Strong replacement confirmed for slot ${candidate.slot}: ${byId.get(deck[candidate.slot]).label} -> ${byId.get(candidate.deck[candidate.slot]).label}; applying immediately`);break;}}
    if(early)break;
   }
   if(early)break;
  }
  if(!candidates.size){log('No untested legal replacements remain');break;}
  let candidate,checked;
  if(early)({candidate,checked}=early);
  else{
   const finalists=[...candidates.values()].sort((a,b)=>b.score-a.score).slice(0,5),rates=await scores([deck,...finalists.map(v=>v.deck)],verifySims,seed+10000+round);let winner=0;
   for(let i=1;i<finalists.length;i++)if(rates[i+1]>rates[winner+1])winner=i;
   if(rates[winner+1]-rates[0]<minGain){log(`No confirmed improvement ≥ ${minGain} pp; proceeding to final comparison`);break;}
   candidate=finalists[winner];checked=[rates[0],rates[winner+1]];
  }
  const gain=checked[1]-checked[0];history.push({round,stage:'card',slot:candidate.slot,removed:byId.get(deck[candidate.slot]).label,added:byId.get(candidate.deck[candidate.slot]).label,gain_pp:gain,before_score:checked[0],after_score:checked[1],screen_sims:budget});deck=candidate.deck;visited.add(hash(deck));budget=gain>1?screenSims:gain>.5?screenSims*2:screenSims*4;
  log(`Accepted +${gain.toFixed(2)} pp · slot ${candidate.slot}: ${history.at(-1).removed} -> ${history.at(-1).added}`);emit();
 }
 check();log(`Final independent comparison: original vs search result (${verifySims} battles each)`);
 const validation=await scores([original,deck],verifySims,seed+999999);let status='validated';
 if(hash(deck)!==originalHash&&validation[1]-validation[0]<minGain){deck=original;status='original retained; search improvement not confirmed';}
 emit(status,validation);return {hash:hash(deck),original_hash:originalHash,cards:deck.map(i=>byId.get(i).label),history,status,validation};
}
