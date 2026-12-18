const $=id=>document.getElementById(id),RATE=22050;let decks=[],urls=[],lock,working=false;
const say=t=>$('status').textContent=t;
const progress=(done,total,label)=>{$('bar').hidden=false;$('bar').value=done/total;say(`${label} (${Math.round(done/total*100)}%)`);document.title=`${Math.round(done/total*100)}% Slide Audio`};
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
const busy=b=>{working=b;['file','audio','mode','method'].forEach(i=>$(i).disabled=b)};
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
  const a=await new OfflineAudioContext(1,1,RATE).decodeAudioData(await clip.load()),out=new Float32Array(a.length);
  const ch=[...Array(a.numberOfChannels)].map((_,i)=>a.getChannelData(i)),n=ch.length;
  for(let i=0;i<a.length;i++){let s=0;for(let j=0;j<n;j++)s+=ch[j][i];out[i]=s/n}
  return out;
}
const toInt16=f=>Int16Array.from(f,x=>Math.max(-1,Math.min(1,x))*32767);
const hwCfg={codec:'mp4a.40.2',sampleRate:RATE,numberOfChannels:1,bitrate:32000,aac:{format:'aac'}};
const hwOK=async()=>{try{return !!window.AudioEncoder&&(await AudioEncoder.isConfigSupported(hwCfg)).supported}catch{return false}};
async function hwEncode(f32){
  const frames=[];let asc;
  const enc=new AudioEncoder({error:e=>{throw e},output:(c,m)=>{const u=new Uint8Array(c.byteLength);c.copyTo(u);frames.push(u);
    const d=m?.decoderConfig?.description;if(d)asc=(ArrayBuffer.isView(d)?new Uint8Array(d.buffer,d.byteOffset,d.byteLength):new Uint8Array(d)).slice()}});
  enc.configure(hwCfg);
  for(let o=0;o<f32.length;o+=48000){const x=f32.subarray(o,o+48000),ad=new AudioData({format:'f32',sampleRate:RATE,numberOfFrames:x.length,numberOfChannels:1,timestamp:Math.round(o/RATE*1e6),data:x});enc.encode(ad);ad.close()}
  await enc.flush();enc.close();
  if(!asc||!frames.length)throw Error('no output');
  return {frames,asc};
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
  const mode=$('mode').value,method=$('method').value,jobs=decks.flatMap(d=>d.clips.filter(c=>c.box.checked).map(c=>({d,c})));
  if(!jobs.length)return say('No recordings selected.');
  if('Notification' in window&&Notification.permission==='default')Notification.requestPermission();
  clear();busy(true);keepAwake();let P;
  try{
    const hw=await hwOK(),groups=new Map();
    jobs.forEach((j,n)=>{const k=mode==='all'?'all':mode==='each'?j.d:j.c;
      if(!groups.has(k))groups.set(k,{jobs:[],name:mode==='all'?'combined':mode==='each'?j.d.base:`${j.d.base}-slide${j.c.slide}-${n+1}`});
      j.g=groups.get(k);j.g.jobs.push(j)});
    if(method==='copy'){
      say('Checking recordings…');
      for(const j of jobs)try{j.m=parseM4a(await j.c.load())}catch{}
      for(const g of groups.values())g.copy=g.jobs.every(j=>j.m&&j.m.sig===g.jobs[0].m.sig);
    }
    const todo=jobs.filter(j=>!j.g.copy),skipped=[];let next=0,done=0;
    if(todo.length&&!hw)P=pool();
    const loop=async()=>{while(next<todo.length){
      const j=todo[next++];let pcm;
      for(let t=0;t<3&&!pcm;t++){
        if(document.hidden){say('Paused. Return to the app to continue.');await visible()}
        try{pcm=await decode(j.c)}catch{await new Promise(r=>setTimeout(r,300))}
      }
      try{if(!pcm)throw 0;j.out=hw?await hwEncode(pcm):await P.encode(toInt16(pcm))}catch{skipped.push(`${j.d.base} slide ${j.c.slide}`)}
      progress(++done,todo.length,`Processed ${done} of ${todo.length} recordings`);
    }};
    if(todo.length)await Promise.all(Array.from({length:hw?3:P.n+1},loop));
    for(const g of groups.values()){
      const ok=g.jobs.filter(j=>g.copy?j.m:j.out);if(!ok.length)continue;
      let blob,ext='.m4a';
      if(g.copy)blob=muxM4a({...ok[0].m,frames:ok.flatMap(j=>j.m.frames)});
      else if(hw)blob=muxM4a({asc:ok[0].out.asc,rate:RATE,ch:1,frames:ok.flatMap(j=>j.out.frames)});
      else{blob=new Blob(ok.map(j=>j.out),{type:'audio/mpeg'});ext='.mp3'}
      card(blob,g.name+ext,$('out'));await store('readwrite',s=>s.add({name:g.name+ext,blob}));
    }
    $('bar').value=1;const fb=method==='copy'&&todo.length;
    say(($('out').children.length?'Done. Your audio is ready.':'Nothing could be processed.')+(fb?' Some recordings were not compatible for instant join, so they were re-encoded.':'')+(skipped.length?' Skipped: '+skipped.join(', '):''));
    if($('out').children.length&&document.hidden&&Notification.permission==='granted')new Notification('Slide Audio',{body:'Your audio is ready.'});
  }catch(err){say('Stopped: '+err.message)}
  P?.stop();lock?.release?.();busy(false);document.title='Slide Audio';
};
showSaved();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
