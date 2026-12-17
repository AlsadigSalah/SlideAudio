const $=id=>document.getElementById(id),RATE=22050;let decks=[],urls=[];
const say=t=>$('status').textContent=t,tick=()=>new Promise(r=>setTimeout(r));
const progress=(done,total,label)=>{$('bar').hidden=false;$('bar').value=done/total;say(`${label} (${Math.round(done/total*100)}%)`)};
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
const busy=b=>['file','audio','pdf','mode'].forEach(i=>$(i).disabled=b);
const clear=()=>{urls.forEach(URL.revokeObjectURL);urls=[];$('out').innerHTML=''};
function output(blob,name){
  const url=URL.createObjectURL(blob);urls.push(url);
  const card=el('div',{className:'card'},el('div',{textContent:`${name} (${(blob.size/1048576).toFixed(1)} MB)`}));
  if(blob.type.startsWith('audio'))card.append(el('audio',{controls:true,src:url,preload:'none'}));
  card.append(el('a',{className:'btn',href:url,download:name,textContent:'Save'}));$('out').append(card);
}
$('file').onchange=async e=>{
  const files=[...e.target.files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  if(!files.length)return;
  clear();busy(true);decks=[];$('list').innerHTML='';$('actions').hidden=true;const bad=[];
  for(const [i,file] of files.entries()){
    progress(i,files.length,'Reading '+file.name);
    try{
      const clips=await readClips(file),deck={file,clips,base:file.name.replace(/\.pptx$/i,'')};decks.push(deck);
      const d=el('details',{className:'card'},el('summary',{textContent:`${file.name}: ${clips.length} recordings`}));
      for(const c of clips){c.box=el('input',{type:'checkbox',checked:true});d.append(el('label',{},c.box,` Slide ${c.slide}: ${c.name}`),el('br'))}
      $('list').append(d);
    }catch{bad.push(file.name)}
  }
  busy(false);$('bar').hidden=true;$('actions').hidden=!decks.length;
  say(bad.length?'Could not read: '+bad.join(', '):'Ready. Tap a presentation to untick recordings.');
};
async function decode(clip){
  const a=await new OfflineAudioContext(1,1,RATE).decodeAudioData(await clip.load()),out=new Int16Array(a.length);
  const ch=[...Array(a.numberOfChannels)].map((_,i)=>a.getChannelData(i));
  for(let i=0;i<a.length;i++){let s=0;for(const d of ch)s+=d[i];out[i]=Math.max(-1,Math.min(1,s/ch.length))*32767}
  return out;
}
function mp3(){
  const enc=new lamejs.Mp3Encoder(1,RATE,64),parts=[];
  return {async add(pcm){for(let i=0;i<pcm.length;i+=115200){parts.push(enc.encodeBuffer(pcm.subarray(i,i+115200)));await tick()}},
    blob(){parts.push(enc.flush());return new Blob(parts,{type:'audio/mpeg'})}};
}
$('audio').onclick=async()=>{
  const mode=$('mode').value,jobs=decks.flatMap(d=>d.clips.filter(c=>c.box.checked).map(c=>({d,c})));
  if(!jobs.length)return say('No recordings selected.');
  clear();busy(true);const skipped=[];let cur,key,name,done=0;
  const flush=()=>{if(cur)output(cur.blob(),name);cur=null};
  try{
    for(const [i,{d,c}] of jobs.entries()){
      progress(i,jobs.length,`${d.base}, slide ${c.slide}`);
      let pcm;try{pcm=await decode(c)}catch{skipped.push(`${d.base} slide ${c.slide}`);continue}
      const k=mode==='all'?'all':mode==='each'?d:c;
      if(k!==key){flush();key=k;cur=mp3();name=(mode==='all'?'combined':mode==='each'?d.base:`${d.base}-slide${c.slide}-${++done}`)+'.mp3'}
      await cur.add(pcm);
    }
    flush();$('bar').value=1;say(skipped.length?'Done. Skipped: '+skipped.join(', '):'Done. Your audio is ready.');
  }catch(err){say('Stopped: '+err.message)}
  busy(false);
};
$('pdf').onclick=async()=>{
  clear();busy(true);const bad=[];
  for(const d of decks){
    try{output(await toPdf(d.file,(i,n)=>progress(i,n,`${d.base}: page ${i+1} of ${n}`)),d.base+'.pdf')}
    catch{bad.push(d.base)}
  }
  busy(false);$('bar').hidden=true;say(bad.length?'PDF failed for: '+bad.join(', '):'Done. Check each PDF before sharing it.');
};
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
