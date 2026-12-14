// Local browser profile only. Deliberately no passphrase, as requested.
const KEY='family-sim-tool.accounts.v1';
const FIELDS=['user_id','password','kong_id','kong_token','kong_name','kong_vars','unity','client_version','platform','client_time','client_signature'];
function cleanAuth(value){
 if(!value||typeof value!=='object')throw Error('Invalid saved account.');
 const auth={};for(const key of FIELDS)if(value[key]!=null)auth[key]=String(value[key]);
 auth.user_id=(auth.user_id||'').trim();auth.password=(auth.password||'').trim();
 if(!/^\d{1,15}$/.test(auth.user_id)||!auth.password||auth.password.length>200||Object.values(auth).some(v=>v.length>4000))throw Error('Invalid saved account.');
 return auth;
}
export class AccountStore{
 constructor(storage){this.storage=storage;}
 list(){
  let raw;try{raw=this.storage.getItem(KEY);}catch{throw Error('Browser storage is unavailable. You can still connect without saving.');}
  if(!raw)return [];
  let data;try{data=JSON.parse(raw);}catch{throw Error('Saved account data could not be read. Browser storage was left unchanged.');}
  if(data.version!==1||!Array.isArray(data.accounts))throw Error('Saved account data could not be read. Browser storage was left unchanged.');
  const rows=[];
  for(const row of data.accounts){try{const auth=cleanAuth(row.auth);rows.push({user_id:auth.user_id,label:String(row.label||auth.user_id).slice(0,100),guild_name:String(row.guild_name||'').slice(0,100),auth});}catch{/* Ignore malformed entries, never return arbitrary stored properties. */}}
  return rows.sort((a,b)=>a.label.localeCompare(b.label));
 }
 save(account,identity){
  const auth=cleanAuth(account);if(String(identity?.user_id)!==auth.user_id)throw Error('Verify this account before saving it.');
  const rows=this.list().filter(row=>row.user_id!==auth.user_id);
  rows.push({user_id:auth.user_id,label:String(identity.name||auth.user_id).slice(0,100),guild_name:String(identity.guild_name||'').slice(0,100),auth});this.write(rows);
 }
 remove(userId){this.write(this.list().filter(row=>row.user_id!==String(userId)));}
 write(rows){try{if(rows.length)this.storage.setItem(KEY,JSON.stringify({version:1,accounts:rows}));else this.storage.removeItem(KEY);}catch{throw Error('The browser could not save these account details. Check its site-storage settings.');}}
}
