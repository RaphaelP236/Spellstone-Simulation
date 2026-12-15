// Cloudflare's per-asset size limit requires parts; users receive one normal ZIP.
export async function downloadCollector(button,status){
 button.disabled=true;status.textContent='Preparing Windows download…';
 try{
  const response=await fetch('/downloads/desktop/manifest.json',{cache:'no-store'});
  if(!response.ok)throw Error();
  const manifest=await response.json(),parts=[];let received=0;
  for(const part of manifest.parts){
   const response=await fetch('/downloads/desktop/'+part.name);
   if(!response.ok)throw Error();
   const data=await response.arrayBuffer();
   if(data.byteLength!==part.size)throw Error();
   const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(n=>n.toString(16).padStart(2,'0')).join('');
   if(digest!==part.sha256)throw Error();
   parts.push(data);received+=data.byteLength;
   status.textContent=`Downloading Collector: ${Math.round(received/manifest.size*100)}%`;
  }
  if(received!==manifest.size)throw Error();
  const url=URL.createObjectURL(new Blob(parts,{type:'application/zip'})),link=document.createElement('a');
  link.href=url;link.download='FamilyDeckCollector-Windows.zip';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  status.textContent='Download ready. Extract the ZIP, then run FamilyDeckCollector.exe.';
 }catch{status.textContent='Download failed. Please try again.';}
 finally{button.disabled=false;}
}
const button=document.getElementById('download-desktop-collector');
if(button)button.addEventListener('click',()=>downloadCollector(button,document.getElementById('desktop-download-status')));
