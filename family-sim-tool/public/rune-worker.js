/* Candidate runes are checked on the unmodified, level-correct card. */
(function(){
 const runeName=id=>id==null?'No rune':RUNES[id]?.faction_req&&RUNES[id]?.stat_boost?.health&&!RUNES[id]?.stat_boost?.skill?'Tribal HP':RUNES[id]?.name||'Rune';
 function slots(hash){return decode(hash).deck.map((unit,index)=>({slot:index+1,name:CARDS[unit.id].name,rune_id:unit.runes[0]?.id??null,rune:runeName(unit.runes[0]?.id)}));}
 function cases(hash,slot){
  const deck=decode(hash);if(!Number.isInteger(slot)||slot<1||slot>deck.deck.length)throw Error('Choose a creature slot for rune optimization.');
  const unit=deck.deck[slot-1],card=getCardByID({...unit,runes:[]}),delay=Number(card.cost),current=unit.runes[0]?.id??null;
  const candidates=Object.values(RUNES).filter(r=>Number(r.rarity)===4&&canUseRune(card,Number(r.id))).sort((a,b)=>Number(a.id)-Number(b.id));
  let tribalUsed=false;const chosen=[];
  // Equivalent tribal health runes are tested once; prefer the equipped one.
  const matchingTribal=candidates.filter(r=>r.faction_req&&r.stat_boost?.health&&!r.stat_boost?.skill),tribal=matchingTribal.find(r=>Number(r.id)===Number(current))||matchingTribal[0];
  for(const rune of candidates){
   const healthOnly=rune.stat_boost?.health&&!rune.stat_boost?.skill;
   if(healthOnly&&rune.faction_req){if(delay>1||tribalUsed||rune!==tribal)continue;tribalUsed=true;}
   else if(healthOnly&&(delay<2||delay>4))continue;
   chosen.push(rune);
  }
  const result=[{hash,slot,rune_id:current,rune:runeName(current),current:true}];
  for(const rune of chosen){const id=Number(rune.id);if(id===Number(current))continue;const units=deck.deck.map((c,i)=>i===slot-1?{...c,runes:[{id}]}:c),next=hash_encode({...deck,deck:units});decode(next);result.push({hash:next,slot,rune_id:id,rune:runeName(id),current:false});}
  return result;
 }
 self.RuneWorker={slots,cases};
})();
