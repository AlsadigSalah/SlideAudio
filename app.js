const $=id=>document.getElementById(id),RATE=22050;let decks=[],urls=[],lock,working=false;
const say=t=>$('status').textContent=t;
const progress=(done,total,label)=>{$('bar').hidden=false;$('bar').value=done/total;say(`${label} (${Math.round(done/total*100)}%)`);document.title=`${Math.round(done/total*100)}% Slide Audio`};
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
const busy=b=>{working=b;['file','audio','mode'].forEach(i=>$(i).disabled=b)};
const clear=()=>{urls.forEach(URL.revokeObjectURL);urls=[];$('out').innerHTML=''};
// Saved results (survive closing the app)
const db=new Promise(r=>{const q=indexedDB.open('slide-audio',1);q.onupgradeneeded=()=>q.result.createObjectStore('r',{autoIncrement:true});q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)});
const store=async(mode,fn)=>{const d=await db;if(!d)return;return new Promise(r=>{const q=fn(d.transaction('r',mode).objectStore('r'));q.onsuccess=()=>r(q.result);q.onerror=()=>r()})};
function card(blob,name,target){
  const url=URL.createObjectURL(blob);urls.push(url);
  const c=el('div',{className:'card'},el('div',{textContent:`${name} (${(blob.size/1048576).toFixed(1)} MB)`}),
    el('audio',{controls:true,src:url,preload:'none'}),el('a',{className:'btn',href:url,download:name,textContent:'Save'}));
  target.append(c);
}
async function showSaved(){
  $('saved').innerHTML='';const all=await store('readonly',s=>s.getAll())||[];if(!all.length)return;
  $('saved').append(el('h2',{textContent:'Finished earlier'}),el('button',{className:'btn',textContent:'Clear saved files',onclick:async()=>{await store('readwrite',s=>s.clear());showSaved()}}));
  all.forEach(r=>card(r.blob,r.name,$('saved')));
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
  busy(false);$('bar').hidden=true;document.title='Slide Audio';$('actions').hidden=!decks.length;
  say(bad.length?'Could not read: '+bad.join(', '):'Ready. Tap a presentation to untick recordings.');
};
async function decode(clip){
  const a=await new OfflineAudioContext(1,1,RATE).decodeAudioData(await clip.load()),out=new Int16Array(a.length);
  const ch=[...Array(a.numberOfChannels)].map((_,i)=>a.getChannelData(i)),n=ch.length;
  for(let i=0;i<a.length;i++){let s=0;for(let j=0;j<n;j++)s+=ch[j][i];out[i]=Math.max(-1,Math.min(1,s/n))*32767}
  return out;
}
// Worker pool: several MP3 encoders run in parallel
function pool(){
  const n=Math.max(2,Math.min(4,navigator.hardwareConcurrency||2)),ws=[],cbs={};let id=0;
  for(let i=0;i<n;i++){const w=new Worker('worker.js');w.pending=0;
    w.onmessage=({data})=>{w.pending--;cbs[data.id].res(new Blob(data.parts,{type:'audio/mpeg'}));delete cbs[data.id]};
    w.onerror=e=>Object.values(cbs).forEach(c=>c.rej(Error('Encoder failed')));ws.push(w)}
  return {n,encode:pcm=>new Promise((res,rej)=>{const w=ws.reduce((a,b)=>a.pending<=b.pending?a:b);w.pending++;cbs[++id]={res,rej};w.postMessage({id,pcm,rate:RATE},[pcm.buffer])}),
    stop:()=>ws.forEach(w=>w.terminate())};
}
const visible=()=>new Promise(r=>{const f=()=>{if(!document.hidden){document.removeEventListener('visibilitychange',f);r()}};document.addEventListener('visibilitychange',f)});
async function keepAwake(){try{lock=await navigator.wakeLock?.request('screen')}catch{}}
document.addEventListener('visibilitychange',()=>{if(working&&!document.hidden)keepAwake()});
$('audio').onclick=async()=>{
  const mode=$('mode').value,jobs=decks.flatMap(d=>d.clips.filter(c=>c.box.checked).map(c=>({d,c})));
  if(!jobs.length)return say('No recordings selected.');
  if('Notification' in window&&Notification.permission==='default')Notification.requestPermission();
  clear();busy(true);keepAwake();const P=pool(),res=[],skipped=[];let next=0,done=0;
  const loop=async()=>{while(next<jobs.length){
    const i=next++,{d,c}=jobs[i];
    let pcm;
    for(let t=0;t<3&&!pcm;t++){
      if(document.hidden){say('Paused. Return to the app to continue.');await visible()}
      try{pcm=await decode(c)}catch{await new Promise(r=>setTimeout(r,300))}
    }
    try{if(!pcm)throw 0;res[i]=await P.encode(pcm)}catch{skipped.push(`${d.base} slide ${c.slide}`)}
    progress(++done,jobs.length,`Processed ${done} of ${jobs.length} recordings`);
  }};
  try{
    await Promise.all(Array.from({length:P.n+1},loop));
    const groups=new Map();
    jobs.forEach(({d,c},i)=>{if(!res[i])return;const k=mode==='all'?'all':mode==='each'?d:c;
      if(!groups.has(k))groups.set(k,{name:(mode==='all'?'combined':mode==='each'?d.base:`${d.base}-slide${c.slide}-${i+1}`)+'.mp3',parts:[]});groups.get(k).parts.push(res[i])});
    for(const g of groups.values()){const blob=new Blob(g.parts,{type:'audio/mpeg'});card(blob,g.name,$('out'));await store('readwrite',s=>s.add({name:g.name,blob}))}
    say((groups.size?'Done. Your audio is ready.':'Nothing could be decoded.')+(skipped.length?' Skipped: '+skipped.join(', '):''));
    if(groups.size&&document.hidden&&Notification.permission==='granted')new Notification('Slide Audio',{body:'Your audio is ready.'});
  }catch(err){say('Stopped: '+err.message)}
  P.stop();lock?.release?.();busy(false);document.title='Slide Audio';
};
showSaved();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
