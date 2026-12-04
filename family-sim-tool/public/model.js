export function parseEnemies(text){
 const lines=text.trim();if(!lines)throw Error('Enter at least one opponent deck.');
 let rows;
 if(lines.startsWith('{'))rows=Object.entries(JSON.parse(lines));
 else rows=lines.split(/\r?\n/).filter(l=>l.trim()&&!l.trim().startsWith('#')).map((line,i)=>{const match=line.trim().match(/^("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*")\s*,?$/);if(!match)throw Error(`Line ${i+1}: use "Name" : "Hash".`);return [JSON.parse(match[1]),JSON.parse(match[2])];});
 if(!rows.length||rows.length>1000)throw Error('Use 1–1,000 opponents.');
 return rows.map(([name,hash])=>{if(!name.trim()||typeof hash!=='string'||!/^[A-Za-z0-9!~]{5,155}$/.test(hash)||hash.length%5)throw Error('Invalid opponent name or deck hash.');return {name,hash};});
}
export function classifyEnemyImports(rows){
 const guilds={ta:'SS Tidal Ashes',skids:'The Skids',dp:'SS Dire Phoenix'};
 return rows.map(row=>{
  const match=typeof row.name==='string'&&row.name.trim().match(/^(.*?)\s*\[([^\]]+)\]$/);
  const guild=match&&guilds[match[2].trim().toLowerCase()];
  if(!guild||!match[1].trim())throw Error('Each name must end with [TA], [Skids] or [DP], for example "Player [TA]" : "Hash".');
  return {name:match[1].trim(),guild,hash:row.hash};
 });
}
export function opponentPool(rows,guild,kind){
 const chosen=new Map();
 for(const row of rows){if(guild&&row.guild_name!==guild)continue;if(![kind,'active'].includes(row.kind))continue;const old=chosen.get(row.user_id);if(!old||row.kind===kind)chosen.set(row.user_id,{...row,fallback:row.kind!==kind});}
 return [...chosen.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
export const formatHashes=rows=>rows.map(r=>`${JSON.stringify(r.name)} : ${JSON.stringify(r.hash)}`).join('\n');
export function parseAccountInput({text='',userId='',password='',loadedAuth=null}){
 let source;
 if(text.trim()){
  if(text.length>20000000)throw Error('This response is too large. Copy one game API response.');
  let parsed;try{parsed=JSON.parse(text.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/,'$1'));}catch{throw Error('Paste the complete JSON response using Network → Copy → Copy response.');}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('Paste a game API response or account JSON object.');
  source=parsed.request??parsed;
  if(!source||typeof source!=='object'||Array.isArray(source))throw Error('This response does not contain usable login details. Copy another game API response.');
  source={...source,user_id:source.user_id??parsed.user_data?.user_id};
 }else{
  const id=String(userId).trim(),token=String(password).trim();
  source={...(loadedAuth?.user_id===id&&loadedAuth.password===token?loadedAuth:{}),user_id:id,password:token};
 }
 const id=String(source.user_id??'').trim(),token=typeof source.password==='string'?source.password.trim():'';
 if(!/^\d{1,15}$/.test(id)||!token)throw Error('No API user ID/password found. Copy a game API response containing its request, or enter the two fields manually.');
 if(/^[*•●]+$/.test(token))throw Error('That is a masked password. Copy the original game API response or enter the actual API password.');
 const account={user_id:id,password:token};for(const key of ['kong_id','kong_token','kong_name','kong_vars','unity','client_version','platform','client_time','client_signature'])if(source[key]!=null)account[key]=source[key];
 return account;
}

export function enemyPool(rows,guild,kind,collectedAfter='',collectedBefore=''){
 const upper=collectedBefore?new Date(collectedBefore).getTime():null;if(upper!==null&&!Number.isFinite(upper))return [];
 const cutoff=collectedAfter?new Date(collectedAfter).getTime():null;if(cutoff!==null&&!Number.isFinite(cutoff))return [];
 const captured=row=>Date.parse(row.captured_at===undefined?row.updated_at:row.captured_at);
 const chosen=new Map();for(const row of rows){const time=captured(row);if(row.guild!==guild||(cutoff!==null&&(!Number.isFinite(time)||time<cutoff))||(upper!==null&&(!Number.isFinite(time)||time>=upper)))continue;const key=row.player_id||row.name,old=chosen.get(key);if(!old||(Number.isFinite(time)?time:0)>=(Number.isFinite(captured(old))?captured(old):0))chosen.set(key,row);}return [...chosen.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
