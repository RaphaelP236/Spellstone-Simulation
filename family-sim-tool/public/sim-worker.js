/* Local browser worker. No account credentials are sent here. */
// The official page's UI normally declares this engine output buffer.
var echo='';
importScripts('/engine/seedrandom.js','/api/simulator-data'+(self.location.search||''),'/engine/simulator.js');
function decode(hash){
 if(typeof hash!=='string'||!/^[A-Za-z0-9!~]{5,155}$/.test(hash)||hash.length%5)throw Error('Invalid deck hash.');
 const deck=hash_decode(hash);
 if(hash_encode(deck)!==hash||deck.deck.some(c=>String(CARDS[c.id]?.card_type)==='1'))throw Error('Unknown card, invalid hero or invalid deck hash.');
 for(const unit of [deck.commander,...deck.deck])if(!CARDS[unit.id]||unit.level<1||unit.level>Number(CARDS[unit.id].maxLevel)||unit.runes.some(r=>!RUNES[r.id]))throw Error('Invalid card level or rune.');
 return deck;
}
function unit(raw){return {id:Number(raw.unit_id),level:Number(raw.level),runes:Object.values(raw.runes||{}).map(r=>({id:Number(typeof r==='object'?(r.item_id??r.id):r)}))};}
function plain(value){return String(value||'').replace(/<[^>]*>/g,'');}
function prepareOptimization(inventory,decks,deckId){
 if(!inventory?.length)throw Error('Inventory was not loaded. Reconnect or refresh your account first.');
 const byIndex=new Map(),units=[];
 for(const raw of inventory){
  const info=unit(raw),card=CARDS[info.id],index=String(raw.unit_index??'');
  if(!index||byIndex.has(index))throw Error('Missing or duplicate inventory copy IDs. Refresh your account.');
  if(!card)throw Error(`Inventory card ${info.id} is missing from simulator data. Update simulator data and refresh your account.`);
  if(info.level<1||info.level>Number(card.maxLevel)||info.runes.length>1||info.runes.some(r=>!RUNES[r.id]))throw Error('Unsupported inventory level or rune. Refresh your account.');
  const hero=String(card.card_type)==='1',mythic=Number(card.rarity)===5;
  const eligible=hero||mythic||([5000,5100,5200].includes(Number(card.set))?info.level>=5:[3,4].includes(Number(card.rarity))&&Math.floor(info.id/10000)===2);
  const value={index,code:unitInfo_to_base64(info),hero,mythic,eligible,label:`${card.name} L${info.level}${info.runes.length?' · '+(RUNES[info.runes[0].id]?.name||'rune'):''}`};
  units.push(value);byIndex.set(index,value);
 }
 const saved=decks.find(d=>String(d.id)===String(deckId));if(!saved)throw Error('Select a saved starting deck.');
 const deck=[saved.commander,...saved.units].map(raw=>{const index=String(raw.unit_index??''),owned=byIndex.get(index);if(!owned||owned.code!==unitInfo_to_base64(unit(raw)))throw Error('Starting deck and inventory disagree. Refresh your account.');return index;});
 if(new Set(deck).size!==deck.length||!byIndex.get(deck[0]).hero||deck.slice(1).some(i=>byIndex.get(i).hero))throw Error('The selected starting deck is invalid.');
 if(deck.filter(i=>byIndex.get(i).mythic).length>3)throw Error('Select a starting deck with at most three Mythics.');
 decode(deck.map(i=>byIndex.get(i).code).join(''));return {deck,inventory:units};
}
function replacementCandidates(hash,slot,inventory){
 const deck=decode(hash);
 if(!Number.isInteger(slot)||slot<1||slot>deck.deck.length)throw Error('Select a removed creature slot from Find Weakest Card.');
 if(!inventory?.length)throw Error('Refresh your account to load your inventory first.');
 const owned=new Map(),counts=new Map(),indices=new Set();
 for(const raw of inventory){
  const index=String(raw.unit_index??'');if(!index||indices.has(index))throw Error('Missing or duplicate inventory copy IDs. Refresh your account.');indices.add(index);
  const info=unit(raw),card=CARDS[info.id];
  if(!card)throw Error('Inventory contains cards missing from simulator data. Update Current BGE and refresh your account.');
  if(!Number.isInteger(info.level)||info.level<1||info.level>Number(card.maxLevel)||info.runes.length>1||info.runes.some(r=>!RUNES[r.id]))throw Error('Unsupported inventory level or rune. Refresh your account.');
  const code=unitInfo_to_base64(info);counts.set(code,(counts.get(code)||0)+1);
  const eligible=String(card.card_type)!=='1'&&(Number(card.rarity)===5||[5000,5100,5200].includes(Number(card.set))||([3,4].includes(Number(card.rarity))&&Math.floor(info.id/10000)===2));
  if(eligible)owned.set(code,{info,label:`${card.name} L${info.level} · ${info.runes.length?RUNES[info.runes[0].id].name:'No Rune'}`});
 }
 const used=new Map();
 for(const info of [deck.commander,...deck.deck]){const code=unitInfo_to_base64(info);used.set(code,(used.get(code)||0)+1);}
 for(const [code,n]of used)if(n>(counts.get(code)||0))throw Error('This deck uses cards, levels or equipped runes not present in your inventory. Refresh your account or choose an owned deck.');
 const oldCode=unitInfo_to_base64(deck.deck[slot-1]);used.set(oldCode,used.get(oldCode)-1);
 const remainingMythics=deck.deck.filter((c,i)=>i!==slot-1&&Number(CARDS[c.id].rarity)===5).length;
 const candidates=[{key:oldCode,hash,label:'Original Deck',original:true}];
 for(const [key,c]of owned){
  if(key===oldCode||(counts.get(key)||0)<=(used.get(key)||0)||remainingMythics+(Number(CARDS[c.info.id].rarity)===5?1:0)>3)continue;
  const cards=[...deck.deck];cards[slot-1]=c.info;
  const candidateHash=hash_encode({...deck,deck:cards});decode(candidateHash);
  candidates.push({key,hash:candidateHash,label:c.label,original:false});
 }
 return {slot,candidates,removed:CARDS[deck.deck[slot-1].id].name};
}
function catalog(){return {
 current_bges:typeof current_bges==='undefined'?[]:current_bges.map(String),
 bges:Object.entries(BATTLEGROUNDS).filter(([,v])=>!v.hidden&&!v.isTower).map(([id,v])=>({id,name:v.name,desc:plain(v.desc),legacy:id==='514'})).sort((a,b)=>a.name.localeCompare(b.name)),
 towers:Object.entries(BATTLEGROUNDS).filter(([,v])=>v.isTower).map(([id,v])=>({id,name:v.name,levels:Object.keys(v.effect||{}).filter(k=>/^\d+$/.test(k)&&v.effect[k]?.id).map(Number).sort((a,b)=>a-b)})).filter(v=>v.levels.length).sort((a,b)=>a.name.localeCompare(b.name)),
 locations:LOCATIONS,campaigns:CAMPAIGNS,missions:MISSIONS,raids:RAIDS,map_bges:MAP_BATTLEGROUNDS
};}
function cases(action,hash){const deck=decode(hash);if(action==='heroes'){
 const rows=Object.values(CARDS).filter(c=>String(c.card_type)==='1'&&String(c.set)==='7000'&&[4,5].includes(Number(c.rarity))).map(c=>({label:c.name,hash:hash_encode({...deck,commander:{id:c.id,level:Number(c.maxLevel),runes:[]}})}));
 if(!rows.some(r=>r.hash===hash))rows.push({label:'Original hero',hash});return rows;
 }if(action==='weakest') {if(!deck.deck.length)throw Error('Add cards to the deck first.');return deck.deck.map((c,i)=>({slot:i+1,label:`Remove slot ${i+1}: ${CARDS[c.id].name} · ${c.runes.length?c.runes.map(r=>RUNES[r.id].name).join(', '):'No Rune'}`,hash:hash_encode({...deck,deck:deck.deck.filter((_,j)=>i!==j)})}));}
 return [{label:'Current deck',hash}];}
function simulate(payload){
 const {attacker,defender,options={},sims,seed=1337}=payload;decode(attacker);if(defender)decode(defender);
 if(!Number.isInteger(sims)||sims<1||sims>1000000)throw Error('Invalid simulation count.');
 const config={playerDeck:attacker,cpuDeck:defender||'',getbattleground:options.bge||'',enemybges:'',selfbges:'',mapbges:options.mapbges||'',siegeMode:!!options.towerType,towerType:options.towerType||'',towerLevel:String(options.towerLevel||18),missionID:options.missionID||'',missionLevel:Number(options.missionLevel||1),campaignID:options.campaignID||'',raidID:options.raidID||'',raidLevel:Number(options.raidLevel||1),playerOrdered:false,cpuOrdered:false,playerExactOrdered:false,cpuExactOrdered:false,surge:false,tournament:false,debug:false,logPlaysOnly:false,showAnimations:false};
 if(!defender&&!config.missionID&&!config.raidID)throw Error('Choose an enemy deck, mission or raid.');
 if(config.missionID&&!MISSIONS[config.missionID])throw Error('Unknown mission.');
 if(config.raidID&&!RAIDS[config.raidID])throw Error('Unknown dungeon or raid.');
 if(!defender){
  const preset=config.missionID?load_deck_mission(config.missionID,config.missionLevel):load_deck_raid(config.raidID,config.raidLevel);
  if(!preset?.commander||[preset.commander,...preset.deck].some(c=>!CARDS[c.id]))throw Error('This historical mission or raid references cards missing from the current simulator data. Choose a different battle.');
 }
 // One uninterrupted RNG stream per matchup, seeded before setup like simulator.js.
 Math.seedrandom(seed);
 SIMULATOR.config=config;SIMULATOR.battlegrounds=getBattlegrounds(config);SIMULATOR.setupDecks();SIMULATOR.userControlled=false;SIMULATOR.simsLeft=sims;SIMULATOR.total_turns=0;
 SIMULATOR.games=0;SIMULATOR.wins=0;SIMULATOR.losses=0;SIMULATOR.draws=0;SIMULATOR.points=0;echo='';
 for(let i=0;i<sims;i++){SIMULATOR.simulate();SIM_CONTROLLER.processSimResult();}
 return {wins:SIMULATOR.wins,draws:SIMULATOR.draws,games:SIMULATOR.games};
}
self.onmessage=({data})=>{try{let result;
 if(data.type==='catalog')result=catalog();
 else if(data.type==='prepare-optimization')result=prepareOptimization(data.inventory,data.decks,data.deckId);
 else if(data.type==='replacement-candidates')result=replacementCandidates(data.hash,data.slot,data.inventory);
 else if(data.type==='enemy-features')result=data.hashes.map(hash=>decode(hash).deck.map(c=>String(Number(c.id)%10000)));
 else if(data.type==='rune-slots'||data.type==='rune-cases'){
  if(!self.RuneWorker)importScripts('/rune-worker.js');
  result=data.type==='rune-slots'?self.RuneWorker.slots(data.hash):self.RuneWorker.cases(data.hash,data.slot);
 }
 else if(data.type==='tierlist-candidates'){
  decode(data.hash);if(!self.TierlistRules)importScripts('/tierlist-rules.js');
  result=self.TierlistRules.generate(CARDS,BATTLEGROUNDS,data.bge,unitInfo_to_base64,data.hash,data.copies,{levels:data.levels,mode:data.mode});
 }

 else if(data.type==='cases')result=cases(data.action,data.hash);
 else if(data.type==='validate'){decode(data.hash);result=true;}
 else if(data.type==='decks')result=data.decks.map(d=>{const hash=hash_encode({commander:unit(d.commander),deck:d.units.map(unit)});decode(hash);return {id:d.id,name:d.name,hash};});
 else if(data.type==='simulate')result=simulate(data);
 else throw Error('Unknown worker command.');
 self.postMessage({id:data.id,result});
 }catch(error){self.postMessage({id:data.id,error:error.message||'Local simulation failed.'});}};
