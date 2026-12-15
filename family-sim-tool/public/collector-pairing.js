const id=new URLSearchParams(location.hash.slice(1)).get('collector-pair');
if(id&&/^[a-f0-9-]{36}$/.test(id)){
 const panel=document.createElement('section');panel.className='panel';panel.id='collector-pair-panel';
 const title=document.createElement('h2');title.textContent='Link Desktop Collector';
 const text=document.createElement('p');text.textContent='Only approve if you just clicked Link Account in your desktop collector.';
 const button=document.createElement('button');button.textContent='Approve Collector Connection';
 const status=document.createElement('p');status.setAttribute('role','status');
 panel.append(title,text,button,status);document.querySelector('main').prepend(panel);
 button.onclick=async()=>{
  button.disabled=true;
  try{
   const info=await fetch('/api/collector-pair-info');if(!info.ok)throw Error('Connect your account below, then approve here.');
   const account=await info.json();
   if(!confirm(`Save a collector login for ${account.name} · ${account.guild_name} on the computer requesting this link?`))return;
   const response=await fetch('/api/collector-pair-approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});
   const result=await response.json();if(!response.ok)throw Error(result.error);
   status.textContent='Collector linked. You can close this tab and return to the app.';
   button.hidden=true;history.replaceState(null,'',location.pathname);
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
 };
 fetch('/api/collector-pair-info').then(async response=>{if(response.ok){const account=await response.json();status.textContent=`Ready to link ${account.name} · ${account.guild_name}.`;}else status.textContent='Connect your account below, then approve here.';}).catch(()=>{});
}
