const $=id=>document.getElementById(id),RATE=16000,C=2*Math.PI*52;
let decks=[],urls=[],lock,working=false,prefetch=Promise.resolve(),workerDec=true,POOL,prefBytes=0,tm;
const say=t=>$('status').textContent=t;
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
const busy=b=>{working=b;['file','audio','modeBtn','all'].forEach(i=>$(i).disabled=b)};
const clear=()=>{urls.forEach(URL.revokeObjectURL);urls=[];$('out').innerHTML=''};
function ring(p){ // undefined hides it, null spins, a number from 0 to 1 fills it
  $('ring').hidden=p===undefined;$('ring').classList.toggle('spin',p===null);
  if(typeof p==='number'){$('val').style.strokeDashoffset=C*(1-p);$('pct').textContent=Math.round(p*100)+'%'}else $('pct').textContent='';
}
const focusOn=(n,block='center')=>requestAnimationFrame(()=>n.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block}));
const left=s=>{s=Math.max(1,Math.round(s));return s>=60?`${Math.floor(s/60)} min ${s%60} secs left`:s===1?'1 sec left':`${s} secs left`};
// Saved results (survive closing the app)
const db=new Promise(r=>{const q=indexedDB.open('slide-audio',1);q.onupgradeneeded=()=>q.result.createObjectStore('r',{autoIncrement:true});q.onsuccess=()=>r(q.result);q.onerror=()=>r(null);setTimeout(()=>r(null),3000)});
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
function sync(){
  for(const d of decks){
    const n=d.clips.filter(c=>c.box.checked).length;
    d.sum.textContent=`${d.file.name}: ${n} of ${d.clips.length} recordings selected`;
  }
  $('all').textContent=decks.flatMap(d=>d.clips).every(c=>c.box.checked)?'Deselect all':'Select all';
}
$('all').onclick=()=>{const on=$('all').textContent==='Select all';decks.forEach(d=>d.clips.forEach(c=>c.box.checked=on));sync()};
$('file').onchange=async e=>{
  const files=[...e.target.files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));e.target.value='';
  if(!files.length)return;
  clear();busy(true);decks=[];$('list').innerHTML='';$('actions').hidden=$('all').hidden=true;
  ring(null);say('Reading your presentation…');focusOn($('ring'));
  const bad=[];let finished=0;
  const results=await Promise.all(files.map(async file=>{
    try{const clips=await readClips(file);say(`Read ${++finished} of ${files.length} files…`);return {file,clips,base:file.name.replace(/\.pptx$/i,'')}}
    catch{finished++;bad.push(file.name)}
  }));
  for(const deck of results.filter(Boolean)){
    decks.push(deck);
    deck.sum=el('summary');
    const d=el('details',{className:'card pop',open:results.length===1},deck.sum);
    for(const c of deck.clips){c.box=el('input',{type:'checkbox',checked:true,onchange:sync});d.append(el('label',{},c.box,` Slide ${c.slide}: ${c.name}`),el('br'))}
    $('list').append(d);
  }
  sync();ring();busy(false);
  const total=decks.reduce((n,d)=>n+d.clips.length,0);
  $('actions').hidden=!total;$('all').hidden=!total;
  say(bad.length?'Could not read: '+bad.join(', '):total?`Ready. ${total} recordings found.`:'No recordings found in this file.');
  if(total)focusOn($('list'),'start');
  if(total){pool();prefetch=prepare(decks.flatMap(d=>d.clips),true)}
};
async function prepare(clips,cap){
  const todo=clips.filter(c=>!c.data);
  const loop=async()=>{while(todo.length&&!(cap&&prefBytes>4e8)){
    const c=todo.shift();c.data=await c.load();prefBytes+=c.data.byteLength;
    c.m=c.w=null;try{c.m=parseM4a(c.data)}catch(e){c.err=e instanceof TypeError?'not an MP4/M4A file':e.message}
    if(!c.m)try{c.w=parseWav(c.data)}catch(e){c.err=e.message}
  }};
  await Promise.all([loop(),loop(),loop(),loop()]);
}
async function decodeMain(c){
  const a=await new OfflineAudioContext(1,1,RATE).decodeAudioData(c.data.slice(0)),out=new Float32Array(a.length);
  const ch=[...Array(a.numberOfChannels)].map((_,i)=>a.getChannelData(i)),n=ch.length;
  for(let i=0;i<a.length;i++){let s=0;for(let j=0;j<n;j++)s+=ch[j][i];out[i]=s/n}
  return out;
}
async function decodePcm(c){
  if(c.w){
    try{
      const w=c.w,r=await pool().call({type:'wav',data:c.data.slice(w.off,w.off+w.len),fmt:w.fmt,ch:w.ch,bits:w.bits,srate:w.rate,to:RATE});
      return r.pcm;
    }catch{}
  }
  if(c.m&&workerDec){
    try{
      const sizes=Uint32Array.from(c.m.frames,f=>f.length),data=new Uint8Array(sizes.reduce((s,x)=>s+x,0));
      let o=0;for(const f of c.m.frames){data.set(f,o);o+=f.length}
      const r=await pool().call({type:'dec',asc:c.m.asc,srate:c.m.rate,ch:c.m.ch,data:data.buffer,sizes,to:RATE},[data.buffer]);
      return r.pcm;
    }catch(e){if(/nodecoder/.test(e.message))workerDec=false}
  }
  return decodeMain(c);
}
const toInt16=f=>Int16Array.from(f,x=>Math.max(-1,Math.min(1,x))*32767);
// Persistent worker pool: decoding and MP3 encoding run in parallel
function pool(){
  if(POOL)return POOL;
  const n=Math.max(2,Math.min(4,navigator.hardwareConcurrency||2)),ws=[],cbs={};let id=0;
  for(let i=0;i<n;i++){const w=new Worker('worker.js');w.pending=0;
    w.onmessage=({data})=>{w.pending--;const c=cbs[data.id];delete cbs[data.id];data.error?c.rej(Error(data.error)):c.res(data)};
    w.onerror=()=>{for(const k in cbs)if(cbs[k].w===w){cbs[k].rej(Error('worker failed'));delete cbs[k]}};ws.push(w)}
  return POOL={n,call:(msg,tr)=>new Promise((res,rej)=>{const w=ws.reduce((a,b)=>a.pending<=b.pending?a:b);w.pending++;cbs[++id]={res,rej,w};w.postMessage({...msg,id},tr)})};
}
const visible=()=>new Promise(r=>{const f=()=>{if(!document.hidden){document.removeEventListener('visibilitychange',f);r()}};document.addEventListener('visibilitychange',f)});
async function keepAwake(){try{lock=await navigator.wakeLock?.request('screen')}catch{}}
document.addEventListener('visibilitychange',()=>{if(working&&!document.hidden)keepAwake()});
let mode='combine';
const MODES={combine:'Combine',separate:'Separate'};
$('modeBtn').onclick=()=>$('modeDlg').showModal();
for(const dlg of document.querySelectorAll('dialog'))dlg.onclick=e=>{if(e.target===dlg)dlg.close()};
document.querySelectorAll('.opt').forEach(b=>b.onclick=()=>{
  mode=b.dataset.v;$('modeLbl').textContent=MODES[mode];
  document.querySelectorAll('.opt').forEach(o=>o.setAttribute('aria-checked',o===b));
  setTimeout(()=>$('modeDlg').close(),160);
});
// Pause, resume and cancel
const ctl={paused:false,cancel:false,waiters:[],pausedAt:0,etaAt:0};
const wakeAll=()=>{ctl.waiters.splice(0).forEach(r=>r())};
const gate=async()=>{while(ctl.paused&&!ctl.cancel)await new Promise(r=>ctl.waiters.push(r))};
function setPaused(p){
  if(p===ctl.paused)return;ctl.paused=p;$('pause').textContent=p?'Resume':'Pause';
  if(p){ctl.pausedAt=performance.now();say('Paused. Tap Resume to continue.')}
  else{const d=performance.now()-ctl.pausedAt;ctl.pausedMs+=d;ctl.etaAt+=d;wakeAll()}
}
$('pause').onclick=()=>setPaused(!ctl.paused);
$('cancel').onclick=()=>$('cdlg').showModal();
$('keep').onclick=()=>$('cdlg').close();
$('stop').onclick=()=>{$('cdlg').close();ctl.cancel=true;wakeAll()};
$('audio').onclick=async()=>{
  const jobs=decks.flatMap(d=>d.clips.filter(c=>c.box.checked).map(c=>({d,c})));
  if(!jobs.length)return say('No recordings selected.');
  if('Notification' in window&&Notification.permission==='default')Notification.requestPermission();
  clear();busy(true);keepAwake();ring(null);say('Preparing recordings…');focusOn($('ring'));
  Object.assign(ctl,{paused:false,cancel:false,pausedMs:0,eta:null});$('pause').textContent='Pause';$('ctl').hidden=false;let away=false;
  try{
    await prefetch;await prepare(jobs.map(j=>j.c));
    const groups=new Map();
    jobs.forEach((j,n)=>{const k=mode==='combine'?j.d:j.c;
      if(!groups.has(k))groups.set(k,{jobs:[],name:mode==='combine'?j.d.base:`${j.d.base}-slide${j.c.slide}-${n+1}`});
      j.g=groups.get(k);j.g.jobs.push(j)});
    const weight=j=>j.c.data?j.c.data.byteLength:1,total=jobs.reduce((s,j)=>s+weight(j),0),skipped=[];
    let next=0,doneW=0;const start=performance.now();
    ring(0);say('Estimating time left…');
    tm=setInterval(()=>{if(ctl.eta!==null&&!ctl.paused&&!away)say(left(ctl.eta-(performance.now()-ctl.etaAt)/1000))},1000);
    const loop=async()=>{while(next<jobs.length&&!ctl.cancel){
      await gate();if(ctl.cancel)break;
      const j=jobs[next++];let pcm;
      for(let k=0;k<3&&!pcm;k++){
        if(document.hidden){away=true;say('Paused. Return to the app to continue.');await visible();away=false}
        try{pcm=await decodePcm(j.c)}catch{await new Promise(r=>setTimeout(r,300))}
      }
      try{if(!pcm)throw 0;j.out=(await pool().call({type:'mp3',pcm:toInt16(pcm),rate:RATE})).parts}catch{skipped.push(`${j.d.base} slide ${j.c.slide}`)}
      doneW+=weight(j);ring(doneW/total);
      if(ctl.cancel)break;
      const now=performance.now(),active=(now-start-ctl.pausedMs-(ctl.paused?now-ctl.pausedAt:0))/1000,rest=active*(total-doneW)/doneW;
      ctl.eta=ctl.eta===null?rest:ctl.eta*.6+rest*.4;ctl.etaAt=now;if(!ctl.paused&&!away)say(left(ctl.eta));
    }};
    await Promise.all(Array.from({length:pool().n+1},loop));
    if(ctl.cancel)throw Error('CANCELLED');
    for(const g of groups.values()){
      const ok=g.jobs.filter(j=>j.out);if(!ok.length)continue;
      const blob=new Blob(ok.flatMap(j=>j.out),{type:'audio/mpeg'}),name=g.name+'.mp3';
      card(blob,name,$('out'));await store('readwrite',s=>s.add({name,blob}));
    }
    const made=$('out').children.length;
    say((made?'Done. Your audio is ready.':'Nothing could be processed.')+(skipped.length?' Skipped: '+skipped.join(', '):''));
    if(made)focusOn($('out'),'start');
    if(made&&document.hidden&&Notification.permission==='granted')new Notification('Slide Audio',{body:'Your audio is ready.'});
  }catch(err){say(err.message==='CANCELLED'?'Cancelled. Nothing was saved.':'Stopped: '+err.message)}
  clearInterval(tm);ring();$('ctl').hidden=true;ctl.paused=false;if($('cdlg').open)$('cdlg').close();
  decks.forEach(d=>d.clips.forEach(c=>{c.data=c.m=c.w=null}));prefBytes=0;prefetch=Promise.resolve();
  lock?.release?.();busy(false);
};
showSaved();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
