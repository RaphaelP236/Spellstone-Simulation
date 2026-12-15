import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {compareReplacements,difficultOpponents,retainedCandidates,prunedCandidates,replacementRows} from '../public/replacements.js';
function engine(){
 const ctx={console,setTimeout,clearTimeout,Math:Object.create(Math),location:{search:''}};ctx.self=ctx;
 ctx.importScripts=(...paths)=>{for(let p of paths){if(p.startsWith('/api/'))p='/engine/data.js';vm.runInContext(readFileSync(new URL('../public'+p,import.meta.url),'utf8'),ctx);}};
 ctx.postMessage=r=>ctx.response=r;vm.createContext(ctx);vm.runInContext(readFileSync(new URL('../public/sim-worker.js',import.meta.url),'utf8'),ctx);
 const call=data=>{ctx.onmessage({data:{id:1,...data}});if(ctx.response.error)throw Error(ctx.response.error);return JSON.parse(JSON.stringify(ctx.response.result));};
 const cards=Object.values(ctx.CARDS),find=f=>{const c=cards.find(f);assert.ok(c);return c;};
 const hero=find(c=>String(c.card_type)==='1'),weak=find(c=>String(c.card_type)!=='1'&&Number(c.rarity)===1),champ=find(c=>String(c.card_type)!=='1'&&[5000,5100,5200].includes(Number(c.set))),mythic=find(c=>String(c.card_type)!=='1'&&Number(c.rarity)===5),quad=find(c=>String(c.card_type)!=='1'&&Number(c.rarity)===4&&Math.floor(Number(c.id)/10000)===2),epic=find(c=>String(c.card_type)!=='1'&&Number(c.rarity)===3&&Math.floor(Number(c.id)/10000)===2),single=find(c=>String(c.card_type)!=='1'&&Number(c.rarity)===4&&Number(c.id)<10000&&![5000,5100,5200].includes(Number(c.set)));
 let index=0;const raw=(c,level=1,runes={})=>({unit_index:String(++index),unit_id:Number(c.id),level,runes});
 const hash=rows=>ctx.hash_encode({commander:ctx.unit(rows[0]),deck:rows.slice(1).map(r=>ctx.unit(r))});
 return {ctx,call,raw,hash,hero,weak,champ,mythic,quad,epic,single};
}
test('owned candidates include all champion/Mythic levels and unfinished quad epics/legendaries; original slot and equipped runes preserved',()=>{
 const e=engine(),{call,raw,hash}=e,starting=[raw(e.hero),raw(e.weak)],inventory=[...starting,raw(e.champ),raw(e.mythic),raw(e.quad),raw(e.epic),raw(e.single)],h=hash(starting);
 const result=call({type:'replacement-candidates',hash:h,slot:1,inventory});
 assert.equal(result.candidates.length,5);assert.equal(result.candidates[0].hash,h);assert.ok(result.candidates[0].original);
 for(const c of result.candidates.slice(1)){assert.equal(c.hash.slice(0,5),h.slice(0,5));assert.equal(c.hash.length,h.length);assert.equal(e.ctx.hash_decode(c.hash).deck[0].level,1);}
 const removals=call({type:'cases',action:'weakest',hash:h});assert.equal(removals[0].slot,1);
 const runed=raw(e.quad,1,{0:{item_id:5013}}),withRune=call({type:'replacement-candidates',hash:h,slot:1,inventory:[...starting,runed]});
 assert.equal(e.ctx.hash_decode(withRune.candidates[1].hash).deck[0].runes[0].id,5013);
});
test('copies cannot be reused; identical spare copies are deduplicated; fourth Mythic rejected; unowned decks fail',()=>{
 const e=engine(),{call,raw,hash}=e,starting=[raw(e.hero),raw(e.weak),raw(e.quad)],h=hash(starting);
 assert.equal(call({type:'replacement-candidates',hash:h,slot:1,inventory:starting}).candidates.length,1);
 const inventory=[...starting,raw(e.quad),raw(e.quad)];assert.equal(call({type:'replacement-candidates',hash:h,slot:1,inventory}).candidates.length,2);
 assert.throws(()=>call({type:'replacement-candidates',hash:h,slot:1,inventory:starting.slice(0,2)}),/not present/);
 assert.throws(()=>call({type:'replacement-candidates',hash:h,slot:0,inventory}),/creature slot/);
 assert.throws(()=>call({type:'replacement-candidates',hash:h,slot:1,inventory:[...starting,starting[2]]}),/duplicate/);
 const full=[raw(e.hero),raw(e.weak),raw(e.mythic),raw(e.mythic),raw(e.mythic)],all=[...full,raw(e.mythic),raw(e.quad)];
 const result=call({type:'replacement-candidates',hash:hash(full),slot:1,inventory:all});
 assert.equal(result.candidates.length,2);assert.ok(result.candidates.every(c=>e.ctx.hash_decode(c.hash).deck.filter(u=>Number(e.ctx.CARDS[u.id].rarity)===5).length<=3));
});
test('difficult matchups are ranked against original and near-identical decks form one group',()=>{
 assert.deepEqual(difficultOpponents([5,10,20,30],[[1,2,3,4],[1,2,3,5],[8,9,10],[11,12]]),[0,2,3]);
});
test('weighted averages, exact ceil budgets, hard-deck columns and candidate application hashes',async()=>{
 const candidates=[{hash:'old',key:'a',label:'Original',original:true},{hash:'new',key:'b',label:'Replacement'}],calls=[];
 const report=await compareReplacements({candidates,opponents:[{hash:'e1',weight:2},{hash:'e2',weight:1}],features:[[1],[2]],budget:101,workers:2,simulate:async(h,e,sims)=>{calls.push(sims);return {games:sims,wins:h==='old'?0:51};}});
 assert.ok(calls.every(n=>n===51));assert.equal(report.baseline,0);assert.equal(report.rows[0].average,100);assert.equal(report.rows[0].hash,'new');assert.equal(report.rows[0].gain,100);
 const defence=await compareReplacements({candidates,opponents:[{hash:'e'}],features:[[1]],budget:100,workers:1,simulate:async()=>({games:100,wins:25,rate:75})});assert.equal(defence.baseline,75);
 await assert.rejects(compareReplacements({candidates,opponents:[{hash:'e'}],features:[[1]],budget:100,workers:1,simulate:async()=>({games:99,wins:25})}),/Incomplete/);
 await assert.rejects(compareReplacements({candidates,opponents:[{hash:'e'}],features:[[1]],budget:100,workers:1,simulate:async()=>{throw Error('Stopped');}}),/Stopped/);
});
test('shortlist drops clear losers, retains near-baseline, uncertain and useful specialist cards',()=>{
 const row=(key,rates,original=false)=>({key,rates,average:rates.reduce((a,b)=>a+b)/rates.length,original});
 const report={per:10000,opponents:[{weight:1},{weight:1}],hard:[0],rows:[row('original',[50,50],true),row('weak',[40,40]),row('close',[49.5,49.5]),row('specialist',[55,35])]};
 assert.deepEqual([...retainedCandidates(report)],['original','close','specialist']);
 const pruned=prunedCandidates(report,new Set(['earlier-loser']));
 assert.deepEqual([...pruned],['earlier-loser','weak']);
 assert.equal(pruned.has('newly-freed-copy'),false,'previously unavailable copies must be eligible in later slots');
 report.per=10;assert.ok(retainedCandidates(report).has('weak'));
});
test('individual opponent sorting surfaces specialists without changing the scores or shortlist input',()=>{
 const report={opponents:[{hash:'one'},{hash:'two'}],rows:[{original:true,label:'Original',average:50,rates:[50,50]},{label:'General',average:60,rates:[80,40]},{label:'Specialist',average:50,rates:[10,90]}]},before=JSON.stringify(report);
 assert.deepEqual(replacementRows(report).map(r=>r.label),['General','Specialist']);
 assert.deepEqual(replacementRows(report,{enemyHash:'two'}).map(r=>r.label),['Specialist','General']);
 assert.deepEqual(replacementRows(report,{enemyHash:'two',ascending:true}).map(r=>r.label),['General','Specialist']);
 assert.equal(JSON.stringify(report),before);assert.throws(()=>replacementRows(report,{enemyHash:'missing'}),/Unknown enemy/);
});
