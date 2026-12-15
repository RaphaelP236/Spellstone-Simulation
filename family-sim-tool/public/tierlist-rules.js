/* Candidate rules ported from gen_tierlist_predefined.py. */
(function(){
const RUNES=[{"id": null, "dispname": "No Rune", "name": ""}, {"id": 5021, "dispname": "Invisibility", "name": "evade", "all": 0}, {"id": 5033, "dispname": "Barrier", "name": "protect", "all": 0}, {"id": 5034, "dispname": "Barrier all", "name": "protect", "all": 1}, {"id": 5043, "dispname": "Heal", "name": "heal", "all": 0}, {"id": 5045, "dispname": "Heal all", "name": "heal", "all": 1}, {"id": 5053, "dispname": "Vengeance", "name": "counter", "all": 0}, {"id": 5063, "dispname": "Armor", "name": "armored", "all": 0}, {"id": 5073, "dispname": "Empower", "name": "rally", "all": 0}, {"id": 5074, "dispname": "Empower all", "name": "rally", "all": 1}, {"id": 5082, "dispname": "Legion", "name": "legion", "all": 0}, {"id": 5092, "dispname": "Fervor", "name": "fervor", "all": 0}, {"id": 5103, "dispname": "Hex", "name": "enfeeble", "all": 0}, {"id": 5104, "dispname": "Hex all", "name": "enfeeble", "all": 1}, {"id": 5113, "dispname": "Bolt", "name": "strike", "all": 0}, {"id": 5114, "dispname": "Bolt all", "name": "strike", "all": 1}, {"id": 5122, "dispname": "Scorch", "name": "burn", "all": 0}, {"id": 5153, "dispname": "Weaken", "name": "weaken", "all": 0}, {"id": 5154, "dispname": "Weaken all", "name": "weaken", "all": 1}, {"id": 5172, "dispname": "Poison", "name": "poison", "all": 0}, {"id": 5183, "dispname": "Siphon", "name": "leech", "all": 0}, {"id": 5185, "dispname": "Berserk", "name": "berserk", "all": 0}, {"id": 5187, "dispname": "Frostbreath", "name": "frost", "all": 0}, {"id": 5192, "dispname": "Valor", "name": "valor", "all": 0}, {"id": 5202, "dispname": "Nullify", "name": "nullify", "all": 0}, {"id": 5212, "dispname": "Corrosive", "name": "corrosive", "all": 0}, {"id": 5222, "dispname": "Ward", "name": "absorb", "all": 0}, {"id": 5263, "dispname": "Enrage all", "name": "enrage", "all": 1}, {"id": 5272, "dispname": "Daze", "name": "daze", "all": 0}, {"id": 5013, "dispname": "HP", "name": "HP"}, {"id": 5501, "dispname": "Angel HP", "name": "Tribal HP", "tribe": "6"}, {"id": 5502, "dispname": "Elemental HP", "name": "Tribal HP", "tribe": "5"}, {"id": 5503, "dispname": "Undead HP", "name": "Tribal HP", "tribe": "7"}, {"id": 5504, "dispname": "Goblin HP", "name": "Tribal HP", "tribe": "11"}, {"id": 5505, "dispname": "Dragon HP", "name": "Tribal HP", "tribe": "9"}, {"id": 5506, "dispname": "Seafolk HP", "name": "Tribal HP", "tribe": "12"}, {"id": 5507, "dispname": "Avian HP", "name": "Tribal HP", "tribe": "10"}, {"id": 5508, "dispname": "Frog HP", "name": "Tribal HP", "tribe": "4"}, {"id": 5509, "dispname": "Mecha HP", "name": "Tribal HP", "tribe": "16"}, {"id": 5510, "dispname": "Insect HP", "name": "Tribal HP", "tribe": "13"}, {"id": 5511, "dispname": "Beast HP", "name": "Tribal HP", "tribe": "14"}];
const TRIBES={"4": "Frog", "5": "Elemental", "6": "Angel", "7": "Undead", "9": "Dragon", "10": "Avian", "11": "Goblin", "12": "Seafolk", "13": "Insect", "14": "Beast", "16": "Mecha"};
const LEVELS=[10, 8, 7, 5, 3, 1];
const champion=c=>[5000,5100,5200].includes(Number(c.set));
const mythic=c=>Number(c.set)===5200||(Number(c.set)===2100&&Number(c.rarity)===5);
const normal=(c,rarity)=>[1000,2000,3000].includes(Number(c.set))&&Number(c.rarity)===rarity&&Number(c.id)>=20000;
const tribes=c=>(Array.isArray(c.sub_type)?c.sub_type:[c.sub_type]).filter(v=>v!=null).map(String);
const source=c=>Number(c.set)===5200?'Mythic Champion':Number(c.set)===5000?'Reward Champion':Number(c.set)===5100?'P2W Champion':mythic(c)?'Mythic':Number(c.set)===3000?'P2W':'F2P/Reward';
const rarity=c=>Number(c.set)===5200||Number(c.rarity)>=5?'Mythic':Number(c.rarity)===4?(Number(c.set)===3000?'P2W Legendary':'F2P Legendary'):Number(c.rarity)===3?(Number(c.set)===3000?'P2W Epic':'F2P Epic'):String(c.rarity);
function matching(c,r){
 if(r.name==='HP')return true;
 if(r.name==='Tribal HP')return tribes(c).includes(String(r.tribe));
 return (c.skill||[]).some(s=>s.id===r.name&&(String(s.all||0)==='1'?1:0)===(r.all||0));
}
function parseLevels(value=LEVELS){
 const values=Array.isArray(value)?value:String(value).split(/[,\s]+/).filter(Boolean).map(Number);
 if(!values.length||values.some(n=>!Number.isInteger(n)||n<1||n>100))throw Error('Enter champion levels from 1 to 100, separated by commas.');
 return [...new Set(values)].sort((a,b)=>b-a);
}
function classifier(r){
 if(r.card_id==='base')return 'Base';
 if(r.source==='Mythic Champion')return 'Mythic Champions';
 if(r.group==='mythic')return 'Mythics';
 const type=r.champion?'Champions':r.group?.endsWith('legendary')?'Legendaries':'Epics';
 return `${r.source==='P2W'||r.source==='P2W Champion'?'P2W':'F2P'} ${type}`;
}
function belongs(r,mode){
 if(r.card_id==='base')return true;
 const mythic=r.group==='mythic',champ=r.champion??r.group?.endsWith('champion'),p2w=r.source==='P2W',normal=r.group?.endsWith('legendary')||r.group?.endsWith('epic');
 const pro=r.rune_id!=null&&(mythic||(champ&&r.level>5)||(normal&&p2w));
 const beginner=(mythic&&r.source!=='Mythic Champion')||(!mythic&&champ&&r.level<=5)||(normal&&r.source==='F2P/Reward');
 return mode==='pro'?pro:mode==='beginner'?beginner:pro||beginner;
}
function generate(cards,bges,bgeIds,encode,baseHash,copies,options={}){
 if(!Number.isInteger(copies)||copies<1||copies>3)throw Error('Choose 1–3 added copies.');
 if(baseHash.length+copies*5>155)throw Error('The base deck is too large for the added copies.');
 const selectedLevels=parseLevels(options.levels),mode=options.mode||'both';if(!['both','beginner','pro'].includes(mode))throw Error('Choose Beginner, Pro or Both.');
 const bgeTribes=new Set(),bgeSkills=new Set();
 for(const id of String(bgeIds||'').split(','))for(const effect of bges[id]?.effect||[]){if(effect.y!=null)bgeTribes.add(String(effect.y));if(effect.s!=null&&effect.y==null)bgeSkills.add(String(effect.s));}
 const rows=[];
 for(const c of Object.values(cards)){
  if(String(c.card_type)!=='2'||!(mythic(c)||champion(c)||normal(c,4)||normal(c,3)))continue;
  const inBge=tribes(c).some(t=>bgeTribes.has(t))||(c.skill||[]).some(s=>bgeSkills.has(String(s.id)));
  const group=mythic(c)?'mythic':`${inBge?'bge':'off_bge'}_${champion(c)?'champion':normal(c,4)?'legendary':'epic'}`;
  const levels=champion(c)?selectedLevels.filter(l=>l<=Number(c.maxLevel)):[Number(c.maxLevel)||1];
  // Stable sort keeps the Python RUNE_INFO order within each priority.
  const real=RUNES.filter(r=>r.id!==null&&matching(c,r)).sort((a,b)=>(a.name==='HP'?3:a.name==='Tribal HP'?2:1)-(b.name==='HP'?3:b.name==='Tribal HP'?2:1));
  let tribalUsed=false;
  const filtered=real.filter(r=>{if(Number(c.cost||0)<=1){if(r.name==='HP')return false;if(r.name==='Tribal HP'){if(tribalUsed)return false;tribalUsed=true;}}else if(r.name==='Tribal HP')return false;return true;});
  for(const level of levels){
   let runes=filtered.length?filtered:[RUNES[0]];
   if((champion(c)&&level<=5)||normal(c,3)||(normal(c,4)&&source(c)==='F2P/Reward')||(mythic(c)&&!champion(c)))runes=[RUNES[0],...runes.filter(r=>r.id!==null)];
   for(const rune of runes){
    const code=encode({id:Number(c.id),level,runes:rune.id===null?[]:[{id:rune.id}]});
    rows.push({name:c.name,card_id:String(c.id),level,rune:rune.name==='Tribal HP'?'Tribal HP':rune.dispname,champion:champion(c),rune_id:rune.id,card_hash:code,hash:baseHash+code.repeat(copies),group,in_bge:inBge,source:source(c),rarity:rarity(c),tribe1:TRIBES[tribes(c)[0]]||'',tribe2:TRIBES[tribes(c)[1]]||'',delay:Number(c.cost||0)});
   }
  }
 }
 if(!rows.length)throw Error('No tierlist candidates found in simulator data.');
 const selected=rows.filter(r=>belongs(r,mode));if(!selected.length)throw Error('No card variants match the selected tierlist and champion levels.');return selected;
}
globalThis.TierlistRules={generate,parseLevels,belongs,classifier};
})();
