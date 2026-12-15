import {compareReplacements,retainedCandidates,prunedCandidates,difficultOpponents,replacementRows} from './replacements.js';
import {optimizeRunes} from './rune-optimizer.js';
import {runTierlist,tierlistRows,tierlistTSV,tierlistCSV,tierlistClassifier,parseChampionLevels} from './tierlist.js';
import {deckSimSummary,runDeckMatrix,deckSimRankingsTSV,deckSimMatrixTSV} from './deck-sim.js';
import {parseEnemies,classifyEnemyImports,opponentPool,formatHashes,parseAccountInput,enemyPool} from './model.js';
import {AccountStore} from './account-store.js';
import {optimize} from './optimizer.js';
const $=id=>document.getElementById(id),state={identity:null,credentials:null,decks:[],rawDecks:[],inventory:[],library:{decks:[],enemies:[]},catalog:null,pool:null,busy:false,bgeInitialized:false,lastOptimization:null,guildLoading:false};
const note=(message,error=false)=>{$('notice').textContent=message;$('notice').classList.toggle('error',error);};
const guarded=fn=>async(...args)=>{try{await fn(...args);}catch(e){note(e.message,true);}};
async function connectAccount(account){if(state.busy)throw Error('Stop the current task before connecting.');busy(true);try{const result=await api('connect',account);state.credentials=account;$('user-id').value=account.user_id;if($('remember-account').checked)rememberVerified(account,result.identity);$('api-password').value='';$('auth-json').value='';await connected(result);}finally{busy(false);}}
let accountStore,loadedAuth=null,accessTimer=null;
function renderAccounts(selected=''){
 const rows=accountStore.list();options('saved-account',[['','Choose a Saved Account…'],...rows.map(r=>[r.user_id,`${r.label}${r.guild_name?' · '+r.guild_name:''}`])]);
 $('saved-account').value=rows.some(r=>r.user_id===selected)?selected:'';$('remove-account').disabled=!$('saved-account').value;
 $('saved-account-status').textContent=rows.length?`${rows.length} account${rows.length===1?'':'s'} saved in this browser profile.`:'No accounts saved in this browser profile.';
}
function loadLocalAccount(){
 if(state.busy)throw Error('Stop the current task before selecting another account.');
 const row=accountStore.list().find(r=>r.user_id===$('saved-account').value);loadedAuth=row?{...row.auth}:null;
 $('user-id').value=row?.user_id||'';$('api-password').value=row?.auth.password||'';$('auth-json').value='';$('remember-account').checked=!!row;$('remove-account').disabled=!row;
 if(row)note(`Saved account ${row.label} loaded. Click Connect & load decks to verify and connect.`);
}
function rememberVerified(account,identity){
 try{accountStore.save(account,identity);renderAccounts(account.user_id);}catch(e){$('saved-account-status').textContent=e.message;}
}
$('saved-account').onchange=guarded(loadLocalAccount);
$('remove-account').onclick=guarded(async()=>{
 if(state.busy)throw Error('Stop the current task before removing a saved account.');
 const id=$('saved-account').value;if(!id)return;
 const selected=accountStore.list().find(row=>row.user_id===id);if(!selected)return;
 if(!window.confirm(`Remove the saved login for ${selected.label} from this browser?\n\nYou will need its API details to save it again.`))return;
 accountStore.remove(id);loadedAuth=null;
 if(state.credentials?.user_id===id)state.credentials=null;
 $('user-id').value='';$('api-password').value='';$('auth-json').value='';$('remember-account').checked=false;renderAccounts();note('Saved account removed from this browser. Your current tool session is unchanged.');
});
$('remember-account').onchange=guarded(async()=>{
 const active=state.credentials,id=$('user-id').value.trim();
 if(!$('remember-account').checked){if(accountStore.list().some(r=>r.user_id===id)){accountStore.remove(id);renderAccounts();}return;}
 if(active&&state.identity&&id===active.user_id&&(!$('api-password').value.trim()||$('api-password').value.trim()===active.password)){
  rememberVerified(active,state.identity);
 }
});
try{accountStore=new AccountStore(window.localStorage);renderAccounts();}catch(e){$('saved-account-status').textContent=e.message;$('saved-account').disabled=true;$('remove-account').disabled=true;$('remember-account').disabled=true;}
async function api(path,value){const response=await fetch('/api/'+path,{method:value===undefined?'GET':'POST',headers:value===undefined?{}:{'Content-Type':'application/json'},body:value===undefined?undefined:JSON.stringify(value),credentials:'same-origin'});const data=await response.json();if(!response.ok){if(response.status===401&&path!=='session'&&state.identity)expireAccess();throw Error(data.error||'Request failed.');}return data;}
let connectionRows=[];
function setAccess(allowed,expiresAt){$('clash-tracker-panel').hidden=!allowed||!state.identity?.can_reset_decks;$('clash-tracker-rows').replaceChildren();$('clash-tracker-status').textContent='';$('clash-cutoff-balances').replaceChildren();$('clash-cutoff-balances').hidden=true;$('last-connections-panel').hidden=!allowed||!state.identity?.can_reset_decks;if(!allowed){$('connections-rows').replaceChildren();$('connections-guild').replaceChildren();connectionRows=[];}clearTimeout(accessTimer);accessTimer=null;document.body.classList.toggle('authenticated',allowed);for(const button of document.querySelectorAll('nav button'))if(button.dataset.tab!=='connect'){button.hidden=!allowed;button.disabled=!allowed;}$('account-decks').hidden=!allowed;$('refresh').hidden=!allowed;$('logout').hidden=!allowed;if(!allowed)tab('connect');else{const expiry=Number(expiresAt)||Date.now()/1000+8*3600;accessTimer=setTimeout(expireAccess,Math.max(0,expiry*1000-Date.now()));accessTimer?.unref?.();}}
function expireAccess(){clearReplacementSearch();clearTierlist();state.identity=null;state.pool?.close();state.pool=null;state.decks=[];state.rawDecks=[];state.inventory=[];state.library={decks:[],enemies:[]};state.lastOptimization=null;for(const id of ['library-rows','results','decksim-results','pve-results','tier-results'])$(id).replaceChildren();for(const id of ['deck-hash','enemies','enemy-import','decksim-offence','decksim-defence','tier-base','tier-defences'])$(id).value='';$('saved-hash').textContent='';$('opt-log').textContent='';$('account-status').textContent='Not connected';$('deck-reset-panel').hidden=true;options('saved-deck',[['','Connect to Load Decks']]);options('mass-deck',[['','Manual Deck Hash']]);options('opt-deck',[['','Connect to Load Decks']]);setAccess(false);note('Your connection expired. Connect an approved account again to access the tool.',true);}
function tab(name){if(!state.identity&&name!=='connect')name='connect';for(const panel of document.querySelectorAll('.panel'))panel.hidden=panel.id!==name;for(const button of document.querySelectorAll('nav button'))button.classList.toggle('selected',button.dataset.tab===name);}
for(const button of document.querySelectorAll('nav button'))button.onclick=()=>tab(button.dataset.tab);
class Pool{
 constructor(size,query=''){this.pending=new Map();this.id=0;this.index=0;this.dead=false;this.workers=[];this.addWorkers(size,query);}
 addWorkers(size,query=''){for(let i=0;i<size;i++){const w=new Worker('/sim-worker.js'+query);w.onmessage=({data})=>{const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result);};w.onerror=e=>{this.close(Error('Simulator could not load. Reconnect or refresh the page.'));};this.workers.push(w);}}
 call(data,index){if(this.dead)return Promise.reject(Error('Simulation stopped.'));const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.workers[index??this.index++%this.workers.length].postMessage({...data,id});});}
 close(error=Error('Simulation stopped.')){this.dead=true;for(const w of this.workers)w.terminate();for(const p of this.pending.values())p.reject(error);this.pending.clear();}
}
async function initialize(){if(!state.identity)throw Error('Connect an approved guild account first.');if(state.pool&&!state.pool.dead)return;const existing=!!state.catalog;state.pool=new Pool(Math.max(1,Math.min(6,(navigator.hardwareConcurrency||2)-1)));state.catalog=await state.pool.call({type:'catalog'},0);if(existing)populateBges(!state.bgeInitialized);else populateCatalog();}
function option(value,label){const el=document.createElement('option');el.value=value;el.textContent=label;return el;}
function options(id,rows){$(id).replaceChildren(...rows.map(([value,label])=>option(value,label)));}
async function connected(result){
 clearReplacementSearch();
 const accountChanged=state.identity?.user_id!==result.identity.user_id,previousMassId=$('mass-deck').value,previousMassHash=$('deck-hash').value.trim();
 if(state.identity?.user_id!==result.identity.user_id){state.lastOptimization=null;$('pve-results').replaceChildren();$('opt-log').textContent='';}
 if(['5850001','126001'].includes(String(state.identity?.guild_id))&&!['5850001','126001'].includes(String(result.identity.guild_id))){state.library={decks:[],enemies:[],guilds:[]};for(const id of ['library-rows','results','decksim-results','tier-results'])$(id).replaceChildren();for(const id of ['enemies','decksim-offence','decksim-defence','tier-defences'])$(id).value='';}
 state.identity=result.identity;setAccess(true,result.expires_at);$('deck-reset-panel').hidden=!result.identity.can_reset_decks;$('last-connections-panel').hidden=!result.identity.can_reset_decks;$('connections-rows').replaceChildren();$('account-status').textContent=`${result.identity.name} · ${result.identity.guild_name}`;
 if(!result.decks&&accountStore){try{const local=accountStore.list().find(r=>r.user_id===result.identity.user_id);if(local){state.credentials={...local.auth};renderAccounts(local.user_id);loadLocalAccount();}}catch(e){$('saved-account-status').textContent=e.message;}}
 if(result.decks){state.decks=[];state.rawDecks=result.decks;state.inventory=result.inventory||[];options('saved-deck',[['','Loading Decks…']]);$('saved-hash').textContent='';}
 await initialize();
 if(result.decks){state.decks=await state.pool.call({type:'decks',decks:result.decks});options('saved-deck',state.decks.map(d=>[d.id,d.name+(d.id===result.active_id?' (active)':'')]));$('saved-deck').value=result.active_id;showSaved();options('mass-deck',[['','Manual Deck Hash'],...state.decks.map(d=>[d.id,d.name+(d.id===result.active_id?' (active)':'')])]);const previousMass=state.decks.find(d=>d.id===previousMassId),initialMass=state.decks.find(d=>d.id===result.active_id)||state.decks[0];if(!accountChanged&&previousMass)setMassHash(previousMass.hash,previousMass.id);else if(!accountChanged&&previousMassHash)setMassHash(previousMassHash);else if(initialMass)setMassHash(initialMass.hash,initialMass.id);const active=state.decks.find(d=>d.id===result.active_id);if(active){if(!$('deck-hash').value)$('deck-hash').value=active.hash;await api('publish',{decks:[{kind:'active',hash:active.hash,deck_name:active.name}]});}}
 await loadLibrary();note(`Connected as ${result.identity.name}. Decks and local simulator are ready.`);
 if(result.decks){const previous=$('opt-deck').value;options('opt-deck',state.decks.map(d=>[d.id,d.name+(d.id===result.active_id?' (active)':'')]));$('opt-deck').value=state.decks.some(d=>d.id===previous)?previous:result.active_id;$('inventory-status').textContent=state.inventory.length?`${state.inventory.length} owned card copies loaded privately. Refresh your account after in-game changes.`:'Inventory not loaded. Reconnect or refresh your account before optimizing.';}
}
function credentials(){return parseAccountInput({text:$('auth-json').value,userId:$('user-id').value,password:$('api-password').value,loadedAuth});}
$('login').onsubmit=guarded(async event=>{event.preventDefault();if(state.busy)throw Error('Stop the simulation before connecting another account.');note('Verifying account and loading saved decks…');await connectAccount(credentials());});
$('refresh').onclick=guarded(async()=>{if(!state.credentials)throw Error('Enter your API details and connect to reload decks after reopening this page.');if(state.busy)throw Error('Stop the simulation before refreshing decks.');note('Refreshing your saved decks…');await connected(await api('connect',state.credentials));});
$('logout').onclick=guarded(async()=>{clearReplacementSearch();clearTierlist();if(state.busy)stop();await api('logout',{});state.pool?.close();state.pool=null;state.identity=null;setAccess(false);$('deck-reset-panel').hidden=true;state.credentials=null;state.decks=[];state.rawDecks=[];state.inventory=[];state.lastOptimization=null;$('pve-results').replaceChildren();$('opt-log').textContent='';options('opt-deck',[['','Connect to Load Decks']]);$('inventory-status').textContent='Connect or refresh your account to load inventory.';state.library={decks:[],enemies:[]};loadedAuth=null;$('account-status').textContent='Not connected';options('saved-deck',[['','Connect to Load Decks']]);options('mass-deck',[['','Manual Deck Hash']]);$('saved-hash').textContent='';$('user-id').value='';$('api-password').value='';$('auth-json').value='';$('remember-account').checked=false;if(accountStore){try{renderAccounts();}catch{}}$('deck-hash').value='';$('enemies').value='';$('library-rows').replaceChildren();$('results').replaceChildren();$('decksim-results').replaceChildren();$('decksim-offence').value='';$('decksim-defence').value='';for(const side of ['offence','defence']){for(const c of deckSimChecks(side))c.checked=false;deckSimCount(side);}tab('connect');note('Disconnected. Saved accounts remain on this device until you remove them.');});
function showSaved(){const d=state.decks.find(d=>d.id===$('saved-deck').value);$('saved-hash').textContent=d?.hash||'';}
$('saved-deck').onchange=showSaved;
function syncMassDeck(preferred=''){const hash=$('deck-hash').value.trim(),match=state.decks.find(d=>d.id===preferred&&d.hash===hash)||state.decks.find(d=>d.hash===hash);$('mass-deck').value=match?.id||'';}
function setMassHash(hash,preferred=''){$('deck-hash').value=hash;syncMassDeck(preferred);}
$('mass-deck').onchange=()=>{const deck=state.decks.find(d=>d.id===$('mass-deck').value);if(deck)setMassHash(deck.hash,deck.id);};
$('deck-hash').addEventListener('input',()=>syncMassDeck());

$('publish').onclick=guarded(async()=>{const d=state.decks.find(d=>d.id===$('saved-deck').value);if(!d)throw Error('Load your saved decks first.');await api('publish',{decks:[{kind:$('publish-kind').value,hash:d.hash,deck_name:d.name}]});await loadLibrary();note('Your selected deck is now available to alliance members.');});
async function loadLibrary(){state.library=await api('library');renderGuildChoices();renderLibrary();for(const side of ['offence','defence'])if(deckSimChecks(side).some(c=>c.checked))loadDeckSimSide(side);}
function renderGuildChoices(){
 const defaults=[...((state.library.can_view_core_guilds||(state.library.guilds||[]).some(g=>['5850001','126001'].includes(String(g.id))))?['Dragon Family','Family Inc']:[]),'Kinderdraken Family','LastSouls'],names=[...new Set([...defaults,...(state.library.guilds||[]).map(g=>g.name),...state.library.decks.map(r=>r.guild_name)].filter(Boolean))],labels={'Dragon Family':'DF','Family Inc':'Inc'},enemies=[['enemy:SS Tidal Ashes','Collected SS Tidal Ashes'],['enemy:The Skids','Collected The Skids'],['enemy:SS Dire Phoenix','Collected SS Dire Phoenix']],selected=$('library-guild').value,choices=[['','Select a Guild…'],...names.map(name=>[name,name]),['enemy:SS Tidal Ashes','SS Tidal Ashes'],['enemy:The Skids','The Skids'],['enemy:SS Dire Phoenix','SS Dire Phoenix']];options('library-guild',choices);$('library-guild').value=choices.some(([value])=>value===selected)?selected:'';
 for(const id of ['opponent-source','decksim-offence-sources','decksim-defence-sources']){const box=$(id),checked=new Set([...box.querySelectorAll('input:checked')].map(c=>c.value)),selectedTypes=new Map([...box.querySelectorAll('select[data-guild]')].map(s=>[s.dataset.guild,s.value])),side=id==='decksim-offence-sources'?'offence':id==='decksim-defence-sources'?'defence':null;box.replaceChildren();for(const [value,text]of [...names.map(name=>[name,labels[name]||name]),...enemies]){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=value;input.checked=checked.has(value);label.append(input,document.createTextNode(text));if(side&&!value.startsWith('enemy:')){const row=document.createElement('div');row.className='decksim-source-row';const select=document.createElement('select');select.dataset.guild=value;select.setAttribute('aria-label',`${text} ${side} pool deck type`);select.append(option(side,side==='offence'?'Stored Offence':'Stored Defence'),option('active','Active Deck'));select.value=selectedTypes.get(value)||side;select.disabled=!input.checked;row.append(label,select);box.append(row);}else box.append(label);}}
}
function selectedEnemyGuild(){const value=$('library-guild').value;return value.startsWith('enemy:')?value.slice(6):null;}
function selectedLibrary(){const guild=$('library-guild').value,enemy=selectedEnemyGuild();return enemy?enemyPool(state.library.enemies,enemy,$('library-kind').value).map(r=>({...r,guild_name:enemy,source:'collected',updated_at:r.captured_at||r.updated_at})):guild?opponentPool(state.library.decks,guild,$('library-kind').value):[];}
function cell(tr,value){const td=document.createElement('td');td.textContent=value;tr.append(td);return td;}
function renderLibrary(){const body=$('library-rows');body.replaceChildren();const selected=!!$('library-guild').value,enemy=!!selectedEnemyGuild();$('library-kind').closest('label').hidden=enemy;$('guild-reload').hidden=enemy;$('guild-clear').hidden=enemy;$('enemy-clear').hidden=!enemy;for(const id of ['library-to-enemies','copy-library','guild-reload','guild-clear','enemy-clear'])$(id).disabled=!selected||(state.busy&&['guild-reload','guild-clear','enemy-clear'].includes(id));guildLoadStatus();for(const r of selectedLibrary()){const tr=document.createElement('tr'),nameCell=cell(tr,''),link=document.createElement('a');link.textContent=r.name;link.href='https://vuzaldo.github.io/SIMSpellstone/DeckBuilder.html?hash='+encodeURIComponent(r.hash);link.target='_blank';link.rel='noopener';link.title='View this deck';nameCell.append(link);cell(tr,r.guild_name);const td=cell(tr,r.fallback?'Active Fallback':selectedEnemyGuild()?'Collected':r.kind);td.title=r.hash;cell(tr,r.updated_at?new Date(r.updated_at).toLocaleString():'Unknown');cell(tr,r.source);body.append(tr);}if(!body.children.length){const tr=document.createElement('tr');cell(tr,selected?'No decks saved for this selection yet.':'Select a guild to show its players.').colSpan=5;body.append(tr);}}
function selectedGuildId(){return (state.library.guilds||[]).find(g=>g.name===$('library-guild').value)?.id;}
function guildLoadStatus(){const enemy=selectedEnemyGuild();if(enemy){$('guild-load-status').textContent=`${selectedLibrary().length} collected decks. Click a player to view their deck. Clear collected decks to start a fresh shared collection for this guild.`;return;}const g=(state.library.guilds||[]).find(g=>g.name===$('library-guild').value);$('guild-load-status').textContent=!g?'Select a guild to load its current decks.':g.updated_at?`Last loaded: ${new Date(g.updated_at).toLocaleString()}. Reload to check the current in-game roster and decks.`:'No full guild roster loaded yet. Click Reload selected guild from game.';}
async function reloadGuildFromGame(guild_id,progress=()=>{}){let batch;do{batch=await api('guild-reload',{guild_id,...(batch?.job_id?{job_id:batch.job_id}:{})});progress(batch);}while(!batch.done);return batch;}
$('guild-reload').onclick=guarded(async()=>{
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('Stop the current task first.');const guild_id=selectedGuildId();if(!guild_id)throw Error('Select a guild first.');state.guildLoading=true;busy(true);$('guild-load-status').textContent='Loading the current guild roster and decks from the game…';
 try{const batch=await reloadGuildFromGame(guild_id,b=>{$('guild-load-status').textContent=`Loaded ${b.loaded} / ${b.total} current members from the game…`;});await loadLibrary();if(sourceChecks().some(c=>c.checked))selectOpponents();note(`Reloaded ${batch.total} current guild members from the game. Players who left no longer appear.`);}catch(e){$('guild-load-status').textContent='Reload failed. The previous complete roster was kept. '+e.message;throw e;}finally{state.guildLoading=false;busy(false);for(const id of ['guild-reload','guild-clear'])$(id).disabled=!$('library-guild').value;}
});
$('guild-clear').onclick=guarded(async()=>{if(state.busy)throw Error('Stop the current task first.');const guild_id=selectedGuildId();if(!guild_id)throw Error('Select a guild first.');if(!window.confirm(`Clear loaded decks for ${$('library-guild').value}? You can reload them from the game. Individually published decks are retained but hidden until current membership is loaded again.`))return;state.guildLoading=true;busy(true);try{await api('guild-clear',{guild_id});await loadLibrary();if(sourceChecks().some(c=>c.checked))selectOpponents();note('Loaded guild decks cleared. Reload the guild from the game to repopulate it.');}finally{state.guildLoading=false;busy(false);for(const id of ['guild-reload','guild-clear'])$(id).disabled=!$('library-guild').value;}});
$('enemy-clear').onclick=guarded(async()=>{if(state.busy)throw Error('Stop the current task first.');const guild=selectedEnemyGuild();if(!guild)throw Error('Select a collected enemy guild.');if(!window.confirm(`Clear ALL collected decks for ${guild} for everyone?\n\nThis removes them from the Sim Tool and its Cloudflare database. Other guilds are unchanged. Older unsynced captures will be skipped if uploaded later.`))return;busy(true);try{await api('enemies-clear',{guild,confirm:'CLEAR COLLECTED DECKS'});await loadLibrary();if(sourceChecks().some(c=>c.checked))selectOpponents();note(`Collected decks for ${guild} cleared for everyone. New captures can now be synced.`);}finally{busy(false);renderLibrary();}});
$('decks-reset').onclick=guarded(async()=>{
 if(!state.identity?.can_reset_decks)throw Error('Only RaphaelP236 can reset all shared deck hashes.');if(state.busy)throw Error('Stop the current task before resetting decks.');
 if(!window.confirm('Reset ALL loaded, published and collected deck hashes in Family Sim Tool for EVERYONE?\n\nThis deletes them from the Cloudflare database and cannot be undone. Saved logins, the Guild Tool and unsynced desktop collector decks are not affected.'))return;
 busy(true);try{await api('decks-reset',{confirm:'RESET ALL DECKS'});clearTierlist();state.decks=[];state.rawDecks=[];state.lastOptimization=null;for(const id of ['deck-hash','enemies','enemy-import','decksim-offence','decksim-defence','tier-base','tier-defences'])$(id).value='';for(const id of ['saved-hash','opt-log'])$(id).textContent='';for(const id of ['results','decksim-results','pve-results','tier-results'])$(id).replaceChildren();options('saved-deck',[['','Refresh My Decks to Load Again']]);options('mass-deck',[['','Manual Deck Hash']]);options('opt-deck',[['','Refresh My Decks to Load Again']]);for(const side of ['offence','defence'])deckSimCount(side);await loadLibrary();renderOpponentChoices();$('decksim-status').textContent='Deck hashes reset. Load guild decks again to simulate.';note('All shared deck hashes were deleted from the Sim Tool and its Cloudflare database.');}finally{busy(false);}
});
$('reload-library').onclick=guarded(loadLibrary);$('library-guild').onchange=renderLibrary;$('library-kind').onchange=renderLibrary;
$('copy-library').onclick=guarded(async()=>{await navigator.clipboard.writeText(formatHashes(selectedLibrary()));note('Copied selected guild decks.');});
$('library-to-enemies').onclick=guarded(async()=>{$('enemies').value=formatHashes(selectedLibrary());for(const check of sourceChecks())check.checked=check.value===$('library-guild').value;$('opponent-kind').value=$('library-kind').value;renderOpponentChoices();tab('mass');});
function sourceChecks(){return [...$('opponent-source').querySelectorAll('input[type=checkbox]')];}
function selectOpponents(){const rows=[];for(const check of sourceChecks().filter(c=>c.checked)){const source=check.value;rows.push(...(source.startsWith('enemy:')?enemyPool(state.library.enemies,source.slice(6),$('opponent-kind').value):opponentPool(state.library.decks,source,$('opponent-kind').value)));}$('enemies').value=formatHashes(rows);renderOpponentChoices();}
$('opponent-source').onchange=selectOpponents;$('opponent-kind').onchange=()=>{if(sourceChecks().some(c=>c.checked))selectOpponents();};
$('enemies').oninput=()=>{for(const check of sourceChecks())check.checked=false;renderOpponentChoices();};
let opponentText=null,opponentRows=[],opponentSelected=new Set();
function renderOpponentChoices(){
 const text=$('enemies').value;if(text===opponentText)return;opponentText=text;opponentRows=[];opponentSelected=new Set();
 try{opponentRows=parseEnemies(text);}catch(e){$('opponents-status').textContent=text.trim()?e.message:'Choose opponent sources or paste decks above.';return;}
 opponentSelected=new Set(opponentRows.map((_,i)=>i));opponentSelectionStatus();
}
function opponentSelectionStatus(){ $('opponents-status').textContent=`Using ${opponentSelected.size} / ${opponentRows.length} loaded opponents`; }
function setOpponentSelection(indices){opponentSelected=new Set(indices);opponentSelectionStatus();}
function chosenOpponents(){renderOpponentChoices();const rows=parseEnemies($('enemies').value).filter((_,i)=>opponentSelected.has(i));if(!rows.length)throw Error('Load at least one opponent.');return rows;}
$('opponents-all').onclick=()=>{renderOpponentChoices();setOpponentSelection(opponentRows.map((_,i)=>i));};
$('opponents-top').onclick=guarded(async()=>{
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('A simulation is already running.');
 renderOpponentChoices();const rows=parseEnemies($('enemies').value),text=$('enemies').value,hash=$('deck-hash').value.trim(),x=Number($('opponents-top-count').value),count=Number($('sims').value);
 if(!Number.isInteger(x)||x<1||x>1000)throw Error('Choose a top X between 1 and 1,000.');if(!Number.isInteger(count)||count<100||count>1000000)throw Error('Choose 100–1,000,000 sims per candidate.');
 await initialize();const pool=state.pool,options=battleOptions(),mode=$('mode').value,hashes=[...new Set(rows.map(r=>r.hash))],scores=new Map(),per=Math.ceil(count/hashes.length);let next=0,done=0;busy(true);
 try{await pool.call({type:'validate',hash});await Promise.all(hashes.map(hash=>pool.call({type:'validate',hash})));await Promise.all(pool.workers.map(async(_,wi)=>{while(next<hashes.length){const enemy=hashes[next++],r=await pool.call({type:'simulate',attacker:mode==='offence'?hash:enemy,defender:mode==='offence'?enemy:hash,options,sims:per,seed:1337},wi);scores.set(enemy,mode==='defence'?100-100*r.wins/r.games:100*r.wins/r.games);$('opponents-status').textContent=`Ranking opponents: ${++done} / ${hashes.length}`;}}));
 if($('enemies').value!==text)throw Error('Opponent input changed during ranking. Run the ranking again.');const ranked=rows.map((r,i)=>({i,score:scores.get(r.hash)})).sort((a,b)=>a.score-b.score||a.i-b.i).slice(0,x);setOpponentSelection(ranked.map(r=>r.i));$('opponents-status').textContent+=` · strongest against this deck (${mode}, ${per} battles per unique deck)`;note('Strongest opponents selected. Run a Mass sim against this selection.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;throw e;}finally{busy(false);}
});
$('import-enemies').onclick=async()=>{
 const status=$('enemy-import-status');if(state.busy){status.textContent='Wait for the current task to finish before importing.';return;}
 busy(true);status.textContent='Checking enemy decks…';
 try{const rows=parseEnemies($('enemy-import').value),classified=classifyEnemyImports(rows);await initialize();for(const row of rows)await state.pool.call({type:'validate',hash:row.hash});status.textContent=`Sharing ${rows.length} enemy deck${rows.length===1?'':'s'}…`;await api('enemies',{decks:rows});const message=`Shared ${rows.length} enemy deck${rows.length===1?'':'s'} with the alliance (${[...new Set(classified.map(r=>r.guild))].join(', ')}).`;status.textContent=message;note(message);try{await loadLibrary();}catch(e){status.textContent=message+' Library refresh failed: '+e.message;}}
 catch(e){status.textContent='Import failed: '+e.message;note(e.message,true);}finally{busy(false);}
};
$('view-deck').onclick=guarded(async()=>{await initialize();const hash=$('deck-hash').value.trim();await state.pool.call({type:'validate',hash});window.open('https://vuzaldo.github.io/SIMSpellstone/DeckBuilder.html?hash='+encodeURIComponent(hash),'_blank','noopener');});
function populateCatalog(){
 const c=state.catalog;populateBges(!state.bgeInitialized);
 options('tower',[['','No Tower'],...c.towers.map(t=>[t.id,t.name])]);$('tower').value=c.towers.some(t=>t.id==='501')?'501':'';towerLevel();
 options('location',Object.entries(c.locations).map(([id,v])=>[id,v.name]));
 options('raid',Object.entries(c.raids).sort((a,b)=>Number(b[0])-Number(a[0])).map(([id,v])=>[id,v.name]));campaigns();
}
function populateBges(defaults=false){
 const c=state.catalog,container=$('bges'),selected=new Set(defaults?(c.current_bges||[]):[...container.querySelectorAll('input:checked')].map(e=>e.value));container.replaceChildren();
 for(const b of c.bges){const label=document.createElement('label');label.title=(b.legacy?'Legacy effect (+1 delay).\n':'')+b.desc;label.classList.toggle('legacy',b.legacy);const check=document.createElement('input');check.type='checkbox';check.value=b.id;check.checked=selected.has(b.id);label.append(check,document.createTextNode(b.name));container.append(label);}
 state.bgeInitialized=true;
}
$('update-bge').onclick=guarded(async()=>{
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('Stop the current task before updating the BGE.');
 busy(true);note('Updating current BGE from the official simulator…');state.pool?.close();
 const version=Date.now(),fresh=new Pool(1,`?refresh=1&version=${version}`);state.pool=fresh;
 try{const catalog=await fresh.call({type:'catalog'},0);fresh.addWorkers(Math.max(1,Math.min(6,(navigator.hardwareConcurrency||2)-1))-1,`?version=${version}`);state.catalog=catalog;populateBges(true);const names=catalog.bges.filter(b=>catalog.current_bges.includes(b.id)).map(b=>b.name);note('Current BGE selected: '+(names.join(', ')||'none')+'.');}
 catch(e){fresh.close();if(state.pool===fresh)state.pool=null;throw e;}finally{busy(false);}
});
function towerLevel(){const item=state.catalog?.towers.find(t=>t.id===$('tower').value);options('tower-level',(item?.levels||[18]).map(v=>[String(v),String(v)]));$('tower-level').value=item?.levels.includes(18)?'18':String(item?.levels.at(-1)||18);$('tower-level').disabled=!item;}
$('tower').onchange=towerLevel;
$('bge-search').oninput=()=>{for(const label of $('bges').children)label.hidden=!label.textContent.toLowerCase().includes($('bge-search').value.toLowerCase());};
function campaigns(){const c=state.catalog;if(!c)return;options('campaign',Object.entries(c.campaigns).filter(([,v])=>String(v.location_id)===$('location').value).map(([id,v])=>[id,v.name]));missions();mapBges();}
function missions(){const c=state.catalog;if(!c)return;const parent=c.campaigns[$('campaign').value];const ids=parent?.missions||[];options('mission',Object.entries(c.missions).filter(([id,v])=>String(v.campaign_id)===$('campaign').value||ids.map(String).includes(id)).map(([id,v])=>[id,v.name||`Mission ${id}`]));}
function mapBges(){const c=state.catalog,container=$('map-bges');container.replaceChildren();for(const [id,b] of Object.entries(c.map_bges||{})){if(String(b.location_id)!==$('location').value)continue;for(const [effectKey,effect] of Object.entries(b.effects||{})){const label=document.createElement('label');label.textContent=`${b.name}: ${effect.name||effectKey}`;const select=document.createElement('select');select.dataset.mapBge=b.location_id;select.dataset.effect=effectKey;select.append(option('','None'));for(const [level,upgrade] of Object.entries(effect.upgrades||{}))select.append(option(level,upgrade.desc||`Level ${level}`));label.append(select);container.append(label);}}}
$('location').onchange=campaigns;$('campaign').onchange=missions;
$('pve-type').onchange=()=>{const raid=$('pve-type').value==='raid';for(const id of ['location-label','campaign-label','mission-label','map-bges'])$(id).hidden=raid;$('raid-label').hidden=!raid;};
function battleOptions(){return {bge:[...$('bges').querySelectorAll('input:checked')].map(e=>e.value).join(','),towerType:$('tower').value,towerLevel:$('tower-level').value};}
function busy(value){state.busy=value;for(const id of ['mass-deck','run-runes','run-pve-runes','run-tierlist','import-enemies','run-deck','run-heroes','run-weakest','run-pve','update-bge','run-opt','opponents-top','run-decksim','decksim-refresh','guild-reload','guild-clear','decks-reset','enemy-clear'])$(id).disabled=value;for(const id of ['stop-tierlist','stop','stop-pve','stop-decksim'])$(id).disabled=!value||state.guildLoading;for(const id of ['guild-reload','guild-clear'])$(id).disabled=value||!selectedGuildId();$('enemy-clear').disabled=value||!selectedEnemyGuild();}
function stop(){state.pool?.close();state.pool=null;note('Simulation stopped. Completed results remain visible.');}
$('stop').onclick=stop;$('stop-pve').onclick=stop;$('stop-decksim').onclick=stop;
function deckSimChecks(side){return [...$(`decksim-${side}-sources`).querySelectorAll('input[type=checkbox]')];}
function deckSimCount(side){try{$(`decksim-${side}-count`).textContent=`${parseEnemies($(`decksim-${side}`).value).length} ${side} decks loaded`;}catch{$(`decksim-${side}-count`).textContent=$(`decksim-${side}`).value.trim()?'Check named-hash input before running.':'Select guilds or paste decks.';}}
function loadDeckSimSide(side){for(const select of $(`decksim-${side}-sources`).querySelectorAll('select[data-guild]'))select.disabled=!deckSimChecks(side).find(c=>c.value===select.dataset.guild)?.checked;const rows=[],short={'Dragon Family':'DF','Family Inc':'Inc','Kinderdraken Family':'KF','LastSouls':'LS'};for(const check of deckSimChecks(side).filter(c=>c.checked)){const enemy=check.value.startsWith('enemy:'),guild=enemy?check.value.slice(6):check.value;const selected=enemy?enemyPool(state.library.enemies,guild,side):opponentPool(state.library.decks,guild,[...$(`decksim-${side}-sources`).querySelectorAll('select[data-guild]')].find(s=>s.dataset.guild===guild)?.value||side);rows.push(...selected.map(r=>({...r,name:`${r.name} [${short[guild]||guild}]`})));} $(`decksim-${side}`).value=formatHashes(rows);deckSimCount(side);}
for(const side of ['offence','defence']){$(`decksim-${side}-sources`).onchange=()=>loadDeckSimSide(side);$(`decksim-${side}`).oninput=()=>{for(const c of deckSimChecks(side))c.checked=false;for(const select of $(`decksim-${side}-sources`).querySelectorAll('select,input[data-collected-after]'))select.disabled=true;deckSimCount(side);};}
$('decksim-refresh').onclick=guarded(loadLibrary);$('decksim-settings').onclick=()=>tab('mass');
function deckSimResults(report,matrix,settings){const output=$('decksim-results');output.replaceChildren();const summary=document.createElement('p');summary.textContent=settings;output.append(summary);const actions=document.createElement('div');actions.className='actions';for(const [id,label,format]of [['copy-decksim-rankings','Copy Rankings for Sheets',()=>deckSimRankingsTSV(report)],['copy-decksim-matrix','Copy Full Matchup Matrix',()=>deckSimMatrixTSV(report,matrix)]]){const button=document.createElement('button');button.id=id;button.textContent=label;button.onclick=guarded(async()=>{await navigator.clipboard.writeText(format());note('Copied. Paste into Google Sheets to fill rows and columns.');});actions.append(button);}output.append(actions);const rankings=document.createElement('div');rankings.className='decksim-rankings';output.append(rankings);
 function ranking(title,rows,opponentCount){const h=document.createElement('h3');h.textContent=title;const section=document.createElement('div');section.append(h);rankings.append(section);const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table'),head=document.createElement('tr');for(const label of ['Rank','Player','Average Win Rate',`Win rate vs top ${opponentCount}`,`Rank vs top ${opponentCount}`,'Deck']){const th=document.createElement('th');th.textContent=label;head.append(th);}const thead=document.createElement('thead');thead.append(head);table.append(thead);const body=document.createElement('tbody');for(const r of rows){const tr=document.createElement('tr');cell(tr,r.rank);cell(tr,r.name);cell(tr,`${r.average.toFixed(2)}%`);cell(tr,`${r.topAverage.toFixed(2)}%`);cell(tr,r.topRank);const td=cell(tr,''),a=document.createElement('a');a.href='https://vuzaldo.github.io/SIMSpellstone/DeckBuilder.html?hash='+encodeURIComponent(r.hash);a.target='_blank';a.rel='noopener';a.textContent='View Deck';td.append(a);body.append(tr);}table.append(body);wrap.append(table);section.append(wrap);}
 ranking('Offence Ranking',report.offence,report.topDefenceCount);ranking('Defence Ranking',report.defence,report.topAttackCount);
 const details=document.createElement('details'),title=document.createElement('summary');title.textContent='Matchup Matrix (Attacker Win Rates)';details.append(title);const desc=document.createElement('p');desc.textContent='Rows: offence. Columns: defence. Defence win rate = 100 − attacker win rate, including draws as successful defences. Showing up to the top 50 decks on each side.';details.append(desc);const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table'),thead=document.createElement('thead'),header=document.createElement('tr');for(const label of ['Offence / Defence',...report.defence.slice(0,50).map(r=>r.name)]){const th=document.createElement('th');th.textContent=label;header.append(th);}thead.append(header);table.append(thead);const body=document.createElement('tbody');for(const a of report.offence.slice(0,50)){const tr=document.createElement('tr');cell(tr,a.name);for(const d of report.defence.slice(0,50))cell(tr,`${matrix[a.index][d.index].toFixed(2)}%`);body.append(tr);}table.append(body);wrap.append(table);details.append(wrap);output.append(details);
}
async function refreshActiveDeckSimGuilds(){
 const guilds=new Map();for(const side of ['offence','defence'])for(const check of deckSimChecks(side).filter(c=>c.checked&&!c.value.startsWith('enemy:'))){const select=[...$(`decksim-${side}-sources`).querySelectorAll('select[data-guild]')].find(s=>s.dataset.guild===check.value);if(select?.value==='active'){const guild=(state.library.guilds||[]).find(g=>g.name===check.value);if(!guild?.id)throw Error('Refresh the shared library to load this guild’s ID.');guilds.set(guild.id,guild.name);}}
 if(!guilds.size)return;const controls=[...$('decksim').querySelectorAll('.source-checks input,.source-checks select,textarea')].map(el=>({el,disabled:el.disabled}));for(const {el}of controls)el.disabled=true;state.guildLoading=true;busy(true);$('decksim-results').replaceChildren();$('decksim-progress').value=0;
 try{let index=0;for(const [id,name]of guilds){index++;await reloadGuildFromGame(id,b=>{$('decksim-status').textContent=`Loading current active decks from game · guild ${index} / ${guilds.size}: ${name} · ${b.loaded} / ${b.total} players`;});}await loadLibrary();}
 catch(e){$('decksim-status').textContent='Active decks could not be reloaded. Simulation was not started; saved active hashes were not used.';throw e;}
 finally{for(const {el,disabled}of controls)el.disabled=disabled;state.guildLoading=false;busy(false);}
}
$('run-decksim').onclick=guarded(async()=>{
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('A simulation is already running.');const sims=Number($('decksim-sims').value),top=Number($('decksim-top').value);if(!Number.isInteger(sims)||sims<100||sims>1000000)throw Error('Choose 100–1,000,000 sims per offence deck.');if(!Number.isInteger(top)||top<1||top>1000)throw Error('Choose a top X between 1 and 1,000.');
 await refreshActiveDeckSimGuilds();const attacks=parseEnemies($('decksim-offence').value),defences=parseEnemies($('decksim-defence').value);await initialize();const pool=state.pool,options=battleOptions(),started=performance.now(),status=$('decksim-status');busy(true);$('decksim-results').replaceChildren();$('decksim-progress').value=0;status.textContent='Validating deck pools…';
 try{await Promise.all([...new Set([...attacks,...defences].map(r=>r.hash))].map(hash=>pool.call({type:'validate',hash})));const result=await runDeckMatrix(attacks,defences,sims,pool.workers.length,(attacker,defender,count,worker)=>pool.call({type:'simulate',attacker,defender,sims:count,options,seed:1337},worker),(done,total)=>{$('decksim-progress').value=done/total;status.textContent=`${done} / ${total} unique matchups · ${((performance.now()-started)/1000).toFixed(1)}s · running on your device`;});const report=deckSimSummary(attacks,defences,result.matrix,top);const names=state.catalog.bges.filter(b=>options.bge.split(',').includes(b.id)).map(b=>b.name).join(', ')||'None';const tower=state.catalog.towers.find(t=>t.id===options.towerType);deckSimResults(report,result.matrix,`BGEs: ${names} · Tower: ${tower?tower.name+' level '+options.towerLevel:'None'} · ${sims.toLocaleString()} target battles per offence deck · ${result.battlesPerMatchup.toLocaleString()} battles per matchup · seed 1337`);status.textContent=`Complete · ${attacks.length} offence × ${defences.length} defence decks · ${result.uniqueMatchups} unique matchups · ${((performance.now()-started)/1000).toFixed(1)} seconds`;note('Deck simulation complete. Results stay on this device.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;status.textContent='Stopped or failed; no incomplete rankings are shown.';throw e;}finally{busy(false);}
});
function pveOptions(){const options=battleOptions();options.towerType='';const level=Number($('pve-level').value);if(!Number.isInteger(level)||level<1||level>10000)throw Error('Choose a valid level.');if($('pve-type').value==='raid'){options.raidID=$('raid').value;options.raidLevel=level;}else{options.missionID=$('mission').value;options.missionLevel=level;options.campaignID=$('campaign').value;options.mapbges=[...$('map-bges').querySelectorAll('select')].filter(e=>e.value!=='').map(e=>`${e.dataset.mapBge}-${e.dataset.effect}-${e.value}`).join(',');}if(!options.raidID&&!options.missionID)throw Error('Choose a mission or dungeon.');return options;}
function optimizationResult(report){
 const output=$('pve-results');output.replaceChildren();const title=document.createElement('h3');title.textContent=report.status;output.append(title);
 if(report.validation){const summary=document.createElement('p');summary.textContent=`Independent final comparison: original ${report.validation[0].toFixed(2)}%, search result ${report.validation[1].toFixed(2)}%.`;output.append(summary);}
 const input=document.createElement('input');input.value=report.hash;input.readOnly=true;input.setAttribute('aria-label','Optimized deck hash');output.append(input);
 const actions=document.createElement('div');actions.className='actions';const use=document.createElement('button');use.textContent='Use in Mass Sim';use.onclick=()=>{setMassHash(report.hash);tab('mass');};const copy=document.createElement('button');copy.textContent='Copy Hash';copy.onclick=guarded(async()=>{await navigator.clipboard.writeText(report.hash);note('Optimized deck hash copied.');});actions.append(use,copy);output.append(actions);
 const cards=document.createElement('p');cards.textContent=report.cards.join(' · ');output.append(cards);
}
$('run-opt').onclick=guarded(async()=>{
 if(!state.identity)throw Error('Connect your account first.');if(state.busy)throw Error('A task is already running.');if(!state.inventory.length)throw Error('Reconnect or refresh your account to load your inventory.');
 const rounds=Number($('opt-rounds').value),replacementSlots=Number($('opt-slots').value);if(!Number.isInteger(rounds)||rounds<1||rounds>500||!Number.isInteger(replacementSlots)||replacementSlots<1||replacementSlots>30)throw Error('Choose 1–500 rounds and 1–30 replacement slots.');
 await initialize();const options=pveOptions(),pool=state.pool,owner={...state.identity},deckId=$('opt-deck').value,started=performance.now(),cache=new Map();let tested=0,last='Preparing inventory',timer;
 busy(true);$('opt-log').textContent='';$('pve-results').replaceChildren();state.lastOptimization=null;
 const log=text=>{last=text;$('opt-log').textContent+=text+'\n';$('opt-log').scrollTop=$('opt-log').scrollHeight;$('pve-status').textContent=`${Math.floor((performance.now()-started)/1000)}s · ${tested} candidate evaluations · ${text}`;};
 try{
  timer=setInterval(()=>{$('pve-status').textContent=`${Math.floor((performance.now()-started)/1000)}s · ${tested} candidate evaluations · ${last}`;},1000);
  const prepared=await pool.call({type:'prepare-optimization',inventory:state.inventory,decks:state.rawDecks,deckId});
  log(`Inventory: ${prepared.inventory.length} owned copies, ${prepared.inventory.filter(u=>u.eligible&&!u.hero).length} eligible replacements. Initial hero comparison follows.`);
  const score=async(hashes,sims,seed)=>{const missing=[...new Set(hashes)].filter(h=>!cache.has(`${h}|${sims}|${seed}`));let next=0;await Promise.all(pool.workers.map(async(_,wi)=>{while(next<missing.length){const hash=missing[next++];const result=await pool.call({type:'simulate',attacker:hash,defender:'',options,sims,seed},wi);if(result.games!==sims)throw Error('Simulator returned an incomplete optimization result.');cache.set(`${hash}|${sims}|${seed}`,result.wins/result.games*100);tested++;}}));return hashes.map(h=>cache.get(`${h}|${sims}|${seed}`));};
  const report=await optimize({...prepared,rounds,replacementSlots},score,{log,stopped:()=>pool.dead,checkpoint:checkpoint=>{const report={...checkpoint,account:owner.name,user_id:owner.user_id,options,round_limit:rounds,replacement_slots:replacementSlots,updated_at:new Date().toISOString(),elapsed_seconds:(performance.now()-started)/1000};state.lastOptimization=report;optimizationResult(report);}});
  log(`Complete: ${report.status}. ${report.history.length} accepted search changes.`);note('Local map/dungeon optimization complete. Your in-game deck was not changed.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;log('Stopped or failed. Any displayed checkpoint has not completed final validation.');throw e;}finally{clearInterval(timer);busy(false);}
});
async function run(action,pve=false){
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('A simulation is already running.');
 await initialize();const hash=$('deck-hash').value.trim();await state.pool.call({type:'validate',hash});
 const suppliedOpponents=pve?[{name:'Selected battle',hash:''}]:chosenOpponents();
 const grouped=new Map();for(const enemy of suppliedOpponents){const old=grouped.get(enemy.hash);if(old)old.weight++;else grouped.set(enemy.hash,{...enemy,weight:1});}
 const opponents=[...grouped.values()];
 if(!pve)await Promise.all([...new Set(opponents.map(r=>r.hash))].map(hash=>state.pool.call({type:'validate',hash})));
 const count=Number($('sims').value);if(!Number.isInteger(count)||count<100||count>1000000)throw Error('Choose 100–1,000,000 sims per candidate.');
 const cases=await state.pool.call({type:'cases',action,hash}),base={label:'Original Deck',hash};const candidates=[base,...cases.filter(r=>r.hash!==hash)];
 const options=pve?pveOptions():battleOptions();
 const mode=pve?'offence':$('mode').value,pool=state.pool,per=Math.ceil(count/opponents.length),jobs=[];
 for(let ci=0;ci<candidates.length;ci++)for(let oi=0;oi<opponents.length;oi++)jobs.push({ci,oi,sims:per});
 const totals=candidates.map(()=>opponents.map(()=>({wins:0,games:0})));let next=0,done=0;const started=performance.now();busy(true);$('progress').value=0;const status=pve?$('pve-status'):$('run-status'),output=pve?$('pve-results'):$('results');output.replaceChildren();
 try{
  await Promise.all(pool.workers.map(async(_,wi)=>{while(next<jobs.length){const j=jobs[next++],candidate=candidates[j.ci],enemy=opponents[j.oi];const result=await pool.call({type:'simulate',attacker:mode==='offence'?candidate.hash:enemy.hash,defender:mode==='offence'?enemy.hash:candidate.hash,options,sims:j.sims,seed:1337},wi);const total=totals[j.ci][j.oi];total.wins+=result.wins;total.games+=result.games;done++;$('progress').value=done/jobs.length;status.textContent=`${done} / ${jobs.length} matchups · ${Math.floor((performance.now()-started)/1000)}s · running on your device`;}}));
  const scores=candidates.map((c,i)=>({...c,score:totals[i].reduce((sum,t,oi)=>sum+(mode==='defence'?100-100*t.wins/t.games:100*t.wins/t.games)*opponents[oi].weight,0)/suppliedOpponents.length}));const baseline=scores[0].score;scores.sort((a,b)=>b.score-a.score);renderResults(output,scores,baseline,!pve&&action==='weakest'?{account:state.identity.user_id,hash,options,mode,opponents:suppliedOpponents}:null);status.textContent=`Complete · ${((performance.now()-started)/1000).toFixed(1)} seconds · original ${baseline.toFixed(2)}% · ${mode}`;note('Local simulations complete.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;status.textContent='Stopped or failed; no incomplete score is shown.';throw e;}finally{busy(false);}
}
function renderResults(output,rows,baseline,replacementContext=null){const table=document.createElement('table'),thead=document.createElement('thead'),head=document.createElement('tr');for(const title of ['Candidate','Win Rate','Change','Deck']){const th=document.createElement('th');th.textContent=title;head.append(th);}thead.append(head);table.append(thead);const tbody=document.createElement('tbody');for(const row of rows){const tr=document.createElement('tr');cell(tr,row.label);cell(tr,`${row.score.toFixed(2)}%`);cell(tr,`${row.score-baseline>=0?'+':''}${(row.score-baseline).toFixed(2)} pp`);const td=cell(tr,'');const button=document.createElement('button');button.textContent='Use Deck';button.onclick=()=>{setMassHash(row.hash);note('Result deck loaded in Mass sim.');};td.append(button);if(replacementContext&&row.slot){const find=document.createElement('button');find.textContent='Find Replacement';find.onclick=guarded(()=>findReplacement(replacementContext,row.slot));td.append(find);}const hash=document.createElement('input');hash.value=row.hash;hash.readOnly=true;hash.setAttribute('aria-label','Result deck hash');td.append(hash);tbody.append(tr);}table.append(tbody);output.append(table);}
let replacementPools=new Map(),replacementViews=new Map();
function clearReplacementSearch(){replacementPools.clear();replacementViews.clear();$('replacement-results').replaceChildren();$('replacement-status').textContent='';$('replacement-panel').hidden=true;}
$('replacement-reset').onclick=guarded(()=>{if(state.busy)throw Error('Stop the current simulation first.');replacementPools.clear();$('replacement-status').textContent='Pool reset. The next Find Replacement search will test every eligible owned card again.';});
$('replacement-stop').onclick=stop;
async function findReplacement(context,slot){
 if(state.busy)throw Error('Stop the current simulation first.');
 if(!state.identity||context.account!==state.identity.user_id)throw Error('Run Find Weakest Card again for the connected account.');
 await initialize();const pool=state.pool,status=$('replacement-status'),output=$('replacement-results'),count=Number($('sims').value);
 const grouped=new Map();for(const enemy of context.opponents){const old=grouped.get(enemy.hash);if(old)old.weight++;else grouped.set(enemy.hash,{...enemy,weight:1});}
 const opponents=[...grouped.values()],scope=JSON.stringify([context.account,state.inventory,context.options,context.mode,opponents,count]);
 busy(true);$('replacement-panel').hidden=false;output.replaceChildren();status.textContent='Preparing owned replacement cards…';$('replacement-panel').scrollIntoView({block:'start',behavior:'smooth'});
 const started=performance.now();
 try{
  const prepared=await pool.call({type:'replacement-candidates',hash:context.hash,slot,inventory:state.inventory});
  const benched=replacementPools.get(scope),candidates=prepared.candidates.filter(c=>c.original||!benched||!benched.has(c.key));
  if(candidates.length===1)throw Error('No legal replacements in the current pool. Reset the replacement pool to test all eligible owned cards.');
  const features=await pool.call({type:'enemy-features',hashes:opponents.map(o=>o.hash)});
  const report=await compareReplacements({candidates,opponents,features,budget:count,workers:pool.workers.length,
   simulate:async(hash,enemy,sims,wi)=>{const result=await pool.call({type:'simulate',attacker:context.mode==='offence'?hash:enemy,defender:context.mode==='offence'?enemy:hash,options:context.options,sims,seed:1337},wi);return {...result,rate:context.mode==='defence'?100-100*result.wins/result.games:100*result.wins/result.games};},
   progress:(done,total)=>{status.textContent=`Slot ${slot}: ${prepared.removed} · ${candidates.length-1} replacements · ${done}/${total} matchups · ${Math.floor((performance.now()-started)/1000)}s`;}});
  const kept=retainedCandidates(report);replacementPools.set(scope,prunedCandidates(report,benched));
  renderReplacements(report,context,slot);
  status.textContent=`Complete · slot ${slot}: ${prepared.removed} · original ${report.baseline.toFixed(2)}% · tested ${candidates.length-1} of ${prepared.candidates.length-1} legal replacements · ${kept.size} tested card variants retained for the next search · ${((performance.now()-started)/1000).toFixed(1)}s · ${context.mode}.`;
  note('Replacement tierlist ready. Use a deck, then run Find Weakest Card again to choose the next slot.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;output.replaceChildren();status.textContent='Stopped or failed: '+e.message+' No incomplete shortlist was saved.';throw e;}finally{busy(false);}
}
function renderReplacements(report,context,slot){
 const output=$('replacement-results'),original=report.rows.find(r=>r.original),viewKey=JSON.stringify(report.opponents.map(o=>o.hash));
 const enemyLink=i=>{const enemy=report.opponents[i],link=document.createElement('a');link.textContent=enemy.name||'Enemy deck';link.href='https://vuzaldo.github.io/SIMSpellstone/DeckBuilder.html?hash='+encodeURIComponent(enemy.hash);link.target='_blank';link.rel='noopener';link.title=`View deck for ${enemy.name||'this enemy'}`;link.onclick=event=>event.stopPropagation();return link;};
 const view=replacementViews.get(viewKey)||{count:5,hashes:null};replacementViews.set(viewKey,view);
 if(view.sort!=='average'&&!report.opponents.some(o=>o.hash===view.sort))view.sort='average';view.sort=view.sort||'average';view.order=view.order||'desc';
 let selected=view.hashes===null?new Set(difficultOpponents(original.rates,report.features,view.count)):new Set(report.opponents.map((o,i)=>view.hashes.includes(o.hash)?i:-1).filter(i=>i>=0));
 const explanation=document.createElement('p');explanation.className='muted';
 explanation.textContent='Average uses all simulated enemy decks, including duplicate weights. Choose how many difficult matchups to display, or tick individual decks below. Click a win-rate column heading to sort, and click again to reverse. Click enemy names to preview their decks. These controls change columns only: no extra simulations, average changes or shortlist changes. Automatic selection uses the original deck’s lowest win rates and groups decks sharing at least 65% of their card composition (ignoring levels/runes). A tested replacement is removed from future searches if its average change is below -5 pp, or its average change plus its best single-enemy change is below -1 pp. Both compare with the full deck before this slot was removed, using every simulated enemy. Exact boundaries are retained. Reset Replacement Pool restores all eligible cards.';
 const controls=document.createElement('div');controls.className='actions';
 const label=document.createElement('label');label.className='top-count';label.textContent='Number of Difficult Matchups';
 const count=document.createElement('input');count.id='replacement-matchup-count';count.type='number';count.min='1';count.max=String(report.opponents.length);count.step='1';count.value=String(Math.min(view.count,report.opponents.length));label.append(count);
 const automatic=document.createElement('button');automatic.id='replacement-matchup-auto';automatic.textContent='Show Hardest Distinct';
 const all=document.createElement('button');all.id='replacement-matchup-all';all.textContent='Show All Enemy Decks';
 const none=document.createElement('button');none.id='replacement-matchup-none';none.textContent='Hide Enemy Columns';controls.append(label,automatic,all,none);
 const chooser=document.createElement('details'),summary=document.createElement('summary'),search=document.createElement('input'),choices=document.createElement('div');
 summary.textContent='Choose Individual Enemy Decks';search.type='search';search.placeholder='Find an enemy deck…';search.setAttribute('aria-label','Find replacement enemy deck');choices.className='opponent-checks';
 const checks=[];
 for(const i of original.rates.map((_,i)=>i).sort((a,b)=>original.rates[a]-original.rates[b]||a-b)){
  const row=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.value=String(i);check.checked=selected.has(i);check.dataset.enemyHash=report.opponents[i].hash;
  row.title=report.opponents[i].hash;row.append(check,enemyLink(i),document.createTextNode(` · original ${original.rates[i].toFixed(2)}%`));choices.append(row);checks.push({check,row,i});
  check.onchange=()=>{if(check.checked)selected.add(i);else selected.delete(i);view.hashes=[...selected].map(j=>report.opponents[j].hash);draw();};
 }
 search.oninput=()=>{const query=search.value.trim().toLowerCase();for(const {row}of checks)row.hidden=!row.textContent.toLowerCase().includes(query)&&!row.title.toLowerCase().includes(query);};
 chooser.append(summary,search,choices);const status=document.createElement('p');status.id='replacement-matchup-status';status.className='muted';status.setAttribute('role','status');
 const tableBox=document.createElement('div');tableBox.className='table-wrap';let shown=100;
 const more=document.createElement('button');more.textContent='Show More Replacements';more.onclick=()=>{shown+=100;draw();};
 const synchronize=()=>{for(const {check,i}of checks)check.checked=selected.has(i);draw();};
 automatic.onclick=guarded(()=>{const n=Number(count.value);if(!Number.isInteger(n)||n<1||n>report.opponents.length)throw Error(`Choose 1–${report.opponents.length} difficult matchups.`);view.count=n;view.hashes=null;selected=new Set(difficultOpponents(original.rates,report.features,n));synchronize();});
 all.onclick=()=>{selected=new Set(report.opponents.map((_,i)=>i));view.hashes=report.opponents.map(o=>o.hash);synchronize();};
 none.onclick=()=>{selected.clear();view.hashes=[];synchronize();};

 function draw(){
  if(view.sort!=='average'&&![...selected].some(i=>report.opponents[i].hash===view.sort)){view.sort='average';view.order='desc';}
  const indices=[...selected].sort((a,b)=>original.rates[a]-original.rates[b]||a-b),table=document.createElement('table'),thead=document.createElement('thead'),head=document.createElement('tr');
  function sortable(th,key,label){
   th.scope='col';th.tabIndex=0;th.className='replacement-sort-header';th.dataset.sortKey=key;
   const active=view.sort===key;th.setAttribute('aria-sort',active?(view.order==='asc'?'ascending':'descending'):'none');th.title=`Sort by ${label}. Click again to reverse. Enemy names open deck previews.`;
   const arrow=document.createElement('span');arrow.className='replacement-sort-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent=active?(view.order==='asc'?' ▲':' ▼'):' ↕';th.append(arrow);
   const activate=()=>{view.order=view.sort===key&&view.order==='desc'?'asc':'desc';view.sort=key;shown=100;draw();};
   th.onclick=activate;th.onkeydown=event=>{if(event.target===th&&(event.key==='Enter'||event.key===' ')){event.preventDefault();activate();[...tableBox.querySelectorAll('th[data-sort-key]')].find(h=>h.dataset.sortKey===key)?.focus();}};
  }
  const replacementHeading=document.createElement('th');replacementHeading.textContent='Replacement';head.append(replacementHeading);
  const averageHeading=document.createElement('th');averageHeading.textContent='Average Win Rate';sortable(averageHeading,'average','average win rate');head.append(averageHeading);
  const changeHeading=document.createElement('th');changeHeading.textContent='Change';head.append(changeHeading);
  for(const i of indices){const th=document.createElement('th');th.append(document.createTextNode('vs '),enemyLink(i));sortable(th,report.opponents[i].hash,`win rate against ${report.opponents[i].name||'enemy deck'}`);head.append(th);}
  const deckHeading=document.createElement('th');deckHeading.textContent='Deck';head.append(deckHeading);
  thead.append(head);table.append(thead);const body=document.createElement('tbody');
  const add=row=>{const tr=document.createElement('tr');cell(tr,row.original?'Original Deck (before removal)':row.label);cell(tr,`${row.average.toFixed(2)}%`);cell(tr,`${row.gain>=0?'+':''}${row.gain.toFixed(2)} pp`);
   for(const i of indices){const td=cell(tr,`${row.rates[i].toFixed(2)}%`),diff=row.rates[i]-original.rates[i];td.title=`${diff>=0?'+':''}${diff.toFixed(2)} pp vs original · ${report.opponents[i].hash}`;}
   const td=cell(tr,''),use=document.createElement('button');use.textContent='Use This Deck';use.onclick=guarded(()=>{if(state.busy)throw Error('Stop the current simulation first.');if(state.identity?.user_id!==context.account)throw Error('Account changed. Run Find Weakest Card again.');setMassHash(row.hash);note(`Deck with ${row.original?'original card':row.label} in slot ${slot} loaded. Run Find Weakest Card to continue.`);});td.append(use);
   const hash=document.createElement('input');hash.value=row.hash;hash.readOnly=true;hash.setAttribute('aria-label','Replacement deck hash');td.append(hash);body.append(tr);};
  add(original);const rows=replacementRows(report,{enemyHash:view.sort==='average'?null:view.sort,ascending:view.order==='asc'});for(const row of rows.slice(0,shown))add(row);more.hidden=shown>=rows.length;table.append(body);tableBox.replaceChildren(table);
  status.textContent=`Showing ${indices.length} of ${report.opponents.length} enemy decks · ${view.hashes===null?'automatically selected distinct difficult matchups':'custom selection'} · sorted by ${view.sort==='average'?'overall average':report.opponents.find(o=>o.hash===view.sort).name||'enemy matchup'} (${view.order==='asc'?'lowest':'highest'} first). Original deck stays pinned. Sorting reuses completed results; average and shortlist rules are unchanged.`;
 }
 output.append(explanation,controls,chooser,status,tableBox,more);draw();
}
for(const [id,action] of [['run-deck','deck'],['run-heroes','heroes'],['run-weakest','weakest']])$(id).onclick=guarded(()=>run(action));$('run-pve').onclick=guarded(()=>run('deck',true));
let tierReport=null,tierPage=0;
function clearTierlist(){tierReport=null;tierPage=0;$('tier-report').hidden=true;$('tier-results').replaceChildren();$('tier-summary').textContent='';$('tier-status').textContent='Enter a base deck and named defence decks.';}
function renderTierlist(){
 if(!tierReport)return;for(const mode of ['beginner','pro'])$('export-tier-'+mode).disabled=!tierlistRows(tierReport.rows,mode).some(r=>r.card_id!=='base');const rows=tierlistRows(tierReport.rows,$('tier-mode').value,$('tier-search').value),pages=Math.max(1,Math.ceil(rows.length/150));tierPage=Math.max(0,Math.min(tierPage,pages-1));$('tier-prev').disabled=tierPage===0;$('tier-next').disabled=tierPage===pages-1;$('tier-page').textContent=`${rows.length.toLocaleString()} rows · page ${tierPage+1} / ${pages} · copied results include all matching rows`;
 const table=document.createElement('table'),head=document.createElement('tr'),thead=document.createElement('thead');for(const title of ['Card','Classifier','Champion Level','Tribe 1','Tribe 2','Rune','Win Rate','Improvement','Deck']){const th=document.createElement('th');th.textContent=title;head.append(th);}thead.append(head);table.append(thead);const body=document.createElement('tbody');
 for(const row of rows.slice(tierPage*150,(tierPage+1)*150)){const tr=document.createElement('tr');for(const value of [row.name,tierlistClassifier(row),row.champion?row.level:'',row.tribe1||'',row.tribe2||'',row.rune||'',`${row.average.toFixed(2)}%`,`${row.improvement>=0?'+':''}${row.improvement.toFixed(2)} pp`])cell(tr,value);const td=cell(tr,''),view=document.createElement('a');view.textContent='View';view.href='https://vuzaldo.github.io/SIMSpellstone/DeckBuilder.html?hash='+encodeURIComponent(row.hash);view.target='_blank';view.rel='noopener';td.append(view);body.append(tr);}table.append(body);$('tier-results').replaceChildren(table);
}
$('tier-settings').onclick=()=>tab('mass');$('stop-tierlist').onclick=stop;
$('tier-mode').onchange=$('tier-search').oninput=()=>{tierPage=0;renderTierlist();};$('tier-prev').onclick=()=>{tierPage--;renderTierlist();};$('tier-next').onclick=()=>{tierPage++;renderTierlist();};
$('copy-tierlist').onclick=guarded(async()=>{if(!tierReport)throw Error('Generate a tierlist first.');await navigator.clipboard.writeText(tierlistTSV(tierReport,$('tier-mode').value,$('tier-search').value));note('Tierlist results copied for Sheets.');});
for(const mode of ['beginner','pro'])$('export-tier-'+mode).onclick=guarded(async()=>{
 if(!tierReport)throw Error('Generate a tierlist first.');
 const blob=new Blob([tierlistCSV(tierReport,mode)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`tierlist_${mode}.csv`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);note(`${mode==='pro'?'Pro':'Beginner'} tierlist exported.`);
});
$('run-tierlist').onclick=guarded(async()=>{
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('A task is already running.');
 const base=$('tier-base').value.trim(),defences=parseEnemies($('tier-defences').value),budget=Number($('tier-sims').value),copies=Number($('tier-copies').value),levels=parseChampionLevels($('tier-levels').value),runMode=$('tier-run-mode').value;if(!Number.isInteger(budget)||budget<100||budget>1000000)throw Error('Choose 100–1,000,000 sims per candidate.');if(!Number.isInteger(copies)||copies<1||copies>3)throw Error('Choose 1–3 added copies.');
 await initialize();const pool=state.pool,options=battleOptions(),status=$('tier-status'),started=performance.now();busy(true);clearTierlist();$('tier-progress').value=0;status.textContent='Preparing card and rune candidates…';
 let timer;try{
  await Promise.all([...new Set([base,...defences.map(r=>r.hash)])].map(hash=>pool.call({type:'validate',hash})));
  const candidates=await pool.call({type:'tierlist-candidates',hash:base,copies,bge:options.bge,levels,mode:runMode});let completed=0,total=0;
  const progress=(done,count)=>{completed=done;total=count;$('tier-progress').value=done/count;status.textContent=`${done.toLocaleString()} / ${count.toLocaleString()} unique matchups · ${((performance.now()-started)/1000).toFixed(1)}s · running on your device`;};
  timer=setInterval(()=>{if(total)progress(completed,total);},1000);
  const report=await runTierlist(candidates,base,defences,budget,pool.workers.length,(attacker,defender,sims,worker)=>pool.call({type:'simulate',attacker,defender,options,sims,seed:1337},worker),progress);
  tierReport=report;$('tier-mode').value=runMode==='both'?'all':runMode;const bges=state.catalog.bges.filter(b=>options.bge.split(',').includes(b.id)).map(b=>b.name).join(', ')||'None',tower=state.catalog.towers.find(t=>t.id===options.towerType);
  $('tier-summary').textContent=`Base win rate ${report.baseline.toFixed(2)}% · ${candidates.length.toLocaleString()} card/level/rune variants · ${copies} added copies · ${defences.length} defenders · ${report.battlesPerMatchup.toLocaleString()} battles per matchup · BGEs: ${bges} · Tower: ${tower?tower.name+' level '+options.towerLevel:'None'} · seed 1337`;
  $('tier-report').hidden=false;renderTierlist();status.textContent=`Complete · ${((performance.now()-started)/1000).toFixed(1)} seconds · results stay on this device`;note('Offence tierlist complete.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;status.textContent='Stopped or failed: '+e.message+' No incomplete rankings are shown.';throw e;}finally{clearInterval(timer);busy(false);}
});
function renderRuneResult(output,report){
 const title=document.createElement('h3');title.textContent=`Rune Optimization: ${report.gain>=0?'+':''}${report.gain.toFixed(2)} pp total`;output.append(title);const summary=document.createElement('p');summary.textContent=`Original ${report.baseline.toFixed(2)}% → combined result ${report.winrate.toFixed(2)}% · ${report.changes.filter(r=>r.changed).length} rune changes · ${report.evaluations} unique deck variants tested.`;output.append(summary);
 const explanation=document.createElement('p');explanation.className='muted';explanation.textContent='Individual gain tests the selected rune alone on the original deck. Step gain includes earlier changes; step gains add up to the total. One pass through creature slots; compatible legendary runes are tested regardless of ownership. The current rune is always retained as a baseline.';output.append(explanation);
 const actions=document.createElement('div');actions.className='actions';const use=document.createElement('button');use.textContent='Use Deck';use.onclick=()=>{setMassHash(report.hash);note('Rune result hash loaded in Mass sim.');};const copy=document.createElement('button');copy.textContent='Copy Hash';copy.onclick=guarded(async()=>{await navigator.clipboard.writeText(report.hash);note('Rune result hash copied.');});actions.append(use,copy);output.append(actions);const hash=document.createElement('input');hash.value=report.hash;hash.readOnly=true;hash.setAttribute('aria-label','Rune optimized deck hash');output.append(hash);
 const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table'),head=document.createElement('tr');for(const label of ['Card','Rune Change','Individual Gain','Step Gain','Win Rate After Step']){const th=document.createElement('th');th.textContent=label;head.append(th);}table.append(head);const pp=n=>`${n>=0?'+':''}${n.toFixed(2)} pp`;
 for(const row of report.changes){const tr=document.createElement('tr');cell(tr,`${row.slot}. ${row.name}`);cell(tr,row.changed?`${row.oldRune} → ${row.rune}`:`${row.rune} (unchanged)`);cell(tr,pp(row.individual));cell(tr,pp(row.gain));cell(tr,`${row.after.toFixed(2)}%`);table.append(tr);}wrap.append(table);output.append(wrap);
 const trials=document.createElement('details'),label=document.createElement('summary');label.textContent='Rune Comparisons by Card';trials.append(label);for(const row of report.changes){const name=document.createElement('h4');name.textContent=`${row.slot}. ${row.name}`;trials.append(name);const list=document.createElement('ul');for(const trial of row.trials){const li=document.createElement('li');li.textContent=`${trial.rune}: ${trial.winrate.toFixed(2)}% (${pp(trial.gain)} for this step)`;list.append(li);}trials.append(list);}output.append(trials);
}
async function runRuneOptimization(pve=false){
 if(!state.identity)throw Error('Connect an approved guild account first.');if(state.busy)throw Error('A simulation is already running.');const count=Number($('sims').value);if(!Number.isInteger(count)||count<100||count>1000000)throw Error('Choose 100–1,000,000 sims per candidate in Mass sim.');
 await initialize();const hash=$('deck-hash').value.trim(),options=pve?pveOptions():battleOptions(),mode=pve?'offence':$('mode').value,supplied=pve?[{name:'Selected battle',hash:''}]:chosenOpponents(),grouped=new Map();for(const enemy of supplied){const old=grouped.get(enemy.hash);if(old)old.weight++;else grouped.set(enemy.hash,{...enemy,weight:1});}const opponents=[...grouped.values()],per=Math.ceil(count/opponents.length),pool=state.pool,status=pve?$('pve-status'):$('run-status'),output=pve?$('pve-results'):$('results'),started=performance.now();let done=0,total=0,name='Preparing deck',matchups=0,timer;
 const show=()=>{status.textContent=`Runes: ${done}/${total} cards · ${name} · ${matchups} matchups · ${((performance.now()-started)/1000).toFixed(1)}s`;$('progress').value=total?done/total:0;};busy(true);output.replaceChildren();if(pve){$('opt-log').textContent='';state.lastOptimization=null;}show();
 try{
  timer=setInterval(show,1000);await pool.call({type:'validate',hash});if(!pve)await Promise.all(opponents.map(r=>pool.call({type:'validate',hash:r.hash})));const slots=await pool.call({type:'rune-slots',hash});
  const score=async hashes=>{const jobs=[];for(let ci=0;ci<hashes.length;ci++)for(let oi=0;oi<opponents.length;oi++)jobs.push({ci,oi});const totals=hashes.map(()=>opponents.map(()=>0));let next=0;
   await Promise.all(pool.workers.map(async(_,wi)=>{while(next<jobs.length){const {ci,oi}=jobs[next++],enemy=opponents[oi],result=await pool.call({type:'simulate',attacker:mode==='offence'?hashes[ci]:enemy.hash,defender:mode==='offence'?enemy.hash:hashes[ci],options,sims:per,seed:1337},wi);if(result.games!==per||!Number.isFinite(result.wins)||result.wins<0||result.wins>result.games)throw Error('Incomplete rune simulation results.');totals[ci][oi]=mode==='defence'?100-100*result.wins/result.games:100*result.wins/result.games;matchups++;show();}}));
   return totals.map(rates=>rates.reduce((sum,rate,i)=>sum+rate*opponents[i].weight,0)/supplied.length);
  };
  const report=await optimizeRunes(hash,slots,(deck,slot)=>pool.call({type:'rune-cases',hash:deck,slot}),score,{stopped:()=>pool.dead,progress:(d,t,card)=>{done=d;total=t;name=card;show();}});renderRuneResult(output,report);status.textContent=`Rune optimization complete · ${((performance.now()-started)/1000).toFixed(1)}s · ${report.baseline.toFixed(2)}% → ${report.winrate.toFixed(2)}% · ${mode}`;note('Local rune optimization complete. Use or copy the result hash when ready.');
 }catch(e){pool.close();if(state.pool===pool)state.pool=null;output.replaceChildren();status.textContent='Stopped or failed; no incomplete rune result is shown.';throw e;}finally{clearInterval(timer);busy(false);}
}
$('run-runes').onclick=guarded(()=>runRuneOptimization());$('run-pve-runes').onclick=guarded(()=>runRuneOptimization(true));
// A fresh page always starts locked. Saved credentials require an explicit Connect.
setAccess(false);

function renderConnections(){
 $('connections-rows').replaceChildren();
 const guild=$('connections-guild').value;
 for(const row of connectionRows.filter(r=>r.guild_name===guild)){
  const tr=document.createElement('tr');cell(tr,row.name);
  cell(tr,row.connected_at?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'medium',timeZone:'Europe/Zurich'}).format(new Date(row.connected_at)):'Never Connected');$('connections-rows').append(tr);
 }
}
$('connections-guild').onchange=renderConnections;
$('refresh-connections').onclick=guarded(async()=>{
 const status=$('connections-status');status.textContent='Loading connections…';
 try{
  const result=await api('last-connections');connectionRows=result.connections;
  const previous=$('connections-guild').value,guilds=[...new Set(connectionRows.map(r=>r.guild_name))];
  options('connections-guild',[['','Select a Guild…'],...guilds.map(g=>[g,g])]);
  $('connections-guild').value=guilds.includes(previous)?previous:guilds[0]||'';
  renderConnections();status.textContent='Latest connections first. Never Connected means no connection recorded since tracking started. Rosters follow the last guild deck reload.';
 }catch(e){status.textContent=e.message;throw e;}
});


const clashTime = new Intl.DateTimeFormat('en-GB', {
 dateStyle:'medium', timeStyle:'short', timeZone:'Europe/Zurich'
});

const clashClock = new Intl.DateTimeFormat('en-GB', {hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Europe/Zurich'});
function clashEnergyClock(value){return Number.isFinite(value)&&value>0&&Number.isFinite(new Date(value*1000).getTime())?clashClock.format(value*1000):'Not recorded';}
function lastExpectedRecharge(event,at){
 const steps=Math.floor((Math.min(at,event.cutoff)-event.start)/event.recharge);
 return Number.isFinite(steps)&&steps>=1?event.start+steps*event.recharge:null;
}

async function showClashTracker() {
 const status = $('clash-tracker-status');
 const player = state.identity?.user_id;
 status.textContent = 'Loading tracker…';
 try {
  const result = await api('clash-tracker');
  if (state.identity?.user_id !== player || !state.identity?.can_reset_decks) return;
  const rows = $('clash-tracker-rows');
  rows.replaceChildren();
  const {run,next_check} = result;
  const balances = $('clash-cutoff-balances');
  balances.replaceChildren();
  balances.hidden = true;
  for (const account of run?.accounts || []) {
   const reading = run.latest[account.user_id];
   if (!reading?.finished || reading.at <= run.event.cutoff) continue;
   const item = document.createElement('li');
   item.textContent = account.name+' · '+reading.energy+' attacks left at '+clashTime.format(reading.at*1000);
   balances.append(item);
   balances.hidden = false;
  }
  if (!run) {
   status.textContent = 'Waiting for the Friday check.';
   return;
  }
  const labels = {running:'Tracking',stopped:'Stopped',finished:'Cutoff balances recorded',ended:'Event ended'};
  const next = next_check ? ' · Next check '+clashTime.format(next_check) : '';
  status.textContent = run.event.name+' · '+labels[run.status]+next+
   ' · Recharge cutoff '+clashTime.format(run.event.cutoff*1000);
  const previousScores = new Map();
  const comparisonStart = new Map();
  const comparisons = new Map();
  const unchangedNotes = new Map();
  const visibleRows = new Set();
  const rechargeCount = time => Math.max(0,
   Math.floor((Math.min(time,run.event.cutoff)-run.event.start)/run.event.recharge));
  for (const check of run.history) {
   for (const account of run.accounts) {
    const row = check.accounts[account.user_id];
    if (row?.score == null) continue;
    const previous = previousScores.get(account.user_id);
    if (!previous) comparisonStart.set(account.user_id,row);
    const scoreChanged = previous && previous.score !== row.score;
    const unchangedWithoutMoreAttacks = previous && !scoreChanged && row.remaining <= previous.remaining;
    if (scoreChanged || unchangedWithoutMoreAttacks) {
     if (scoreChanged) {
      visibleRows.add(previous);
      visibleRows.add(row);
      const baseline = comparisonStart.get(account.user_id);
      const recharged = rechargeCount(row.at)-rechargeCount(baseline.at);
      const available = baseline.energy+recharged;
      comparisons.set(row,{recharged,available,spent:available>=row.energy?available-row.energy:null});
      comparisonStart.set(account.user_id,row);
     } else {
      const fewer = previous.remaining-row.remaining;
      const due = rechargeCount(row.at)-rechargeCount(previous.at);
      const balance = fewer ? 'total attacks left down by '+fewer : 'total attacks left unchanged';
      const lastRecharge = lastExpectedRecharge(run.event,row.at);
      const recharge = due ? due+' expected recharge'+(due===1?'':'s')+' (last '+clashEnergyClock(lastRecharge)+')' : 'no expected recharge';
      unchangedNotes.set(row,'Score unchanged · '+balance+' · energy '+previous.energy+' → '+row.energy+' · '+recharge+' · game energy update '+clashEnergyClock(row.energy_update_time));
     }
    }
    previousScores.set(account.user_id, row);
   }
  }
  for (const check of [...run.history].reverse()) {
   for (const account of run.accounts) {
    const row = check.accounts[account.user_id];
    const note = unchangedNotes.get(row);
    if (note) {
     const summary = document.createElement('tr');
     const message = document.createElement('td');
     message.colSpan = 13;
     message.textContent = clashTime.format(row.at*1000)+' · '+account.name+' · '+note;
     summary.append(message);
     rows.append(summary);
    }
    if (!visibleRows.has(row)) continue;
    const tr = document.createElement('tr');
    const values = [clashTime.format((row.at||check.at)*1000),account.name,row.played,
     row.energy,row.future,row.remaining,row.score,
     row.finished?'Finished':''];
    for (const value of values) cell(tr,value??'Unavailable');
    const comparison = comparisons.get(row);
    cell(tr,comparison?.recharged??'');
    cell(tr,comparison?.available??'');
    cell(tr,comparison ? comparison.spent??'Unavailable' : '');
    cell(tr,clashEnergyClock(row.energy_update_time));
    if(clashEnergyClock(row.energy_update_time)!=='Not recorded')tr.lastElementChild.title=clashTime.format(row.energy_update_time*1000);
    const scheduledRecharge=lastExpectedRecharge(run.event,row.at);
    cell(tr,scheduledRecharge?clashEnergyClock(scheduledRecharge):'None yet');
    if(scheduledRecharge)tr.lastElementChild.title=clashTime.format(scheduledRecharge*1000);
    rows.append(tr);
   }
  }
 } catch (error) {
  if (state.identity?.user_id === player) status.textContent = error.message;
 }
}

$('clash-tracker-panel').ontoggle = () => {
 if ($('clash-tracker-panel').open && state.identity?.can_reset_decks) showClashTracker();
};
