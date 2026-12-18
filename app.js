const $=id=>document.getElementById(id),RATE0=16000;let RATE=RATE0,hwCfg,hwInfo='',hwBroken=false,decks=[],urls=[],lock,working=false,prefetch=Promise.resolve(),prepSel=0,workerDec=true,POOL;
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
  const t0=performance.now();let finished=0;
  const results=await Promise.all(files.map(async file=>{
    try{
      const clips=await readClips(file);progress(++finished,files.length,'Read '+file.name);
      return {file,clips,base:file.name.replace(/\.pptx$/i,'')};
    }catch{progress(++finished,files.length,'Read '+file.name);bad.push(file.name)}
  }));
  for(const deck of results.filter(Boolean)){
    decks.push(deck);
    const d=el('details',{className:'card'},el('summary',{textContent:`${deck.file.name}: ${deck.clips.length} recordings`}));
    for(const c of deck.clips){c.box=el('input',{type:'checkbox',checked:true});d.append(el('label',{},c.box,` Slide ${c.slide}: ${c.name}`),el('br'))}
    $('list').append(d);
  }
  busy(false);$('bar').hidden=true;document.title='Slide Audio';$('actions').hidden=!decks.length;
  pool();const ts=performance.now();
  prefetch=prepare(decks.flatMap(d=>d.clips),true).then(()=>{prepSel=performance.now()-ts});
  say(bad.length?'Could not read: '+bad.join(', '):`Ready (read in ${((performance.now()-t0)/1000).toFixed(1)} s). Tap a presentation to untick recordings.`);
};
let prefBytes=0;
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
async function decodePcm(c,T){
  if(c.w){
    try{
      const w=c.w,r=await pool().call({type:'wav',data:c.data.slice(w.off,w.off+w.len),fmt:w.fmt,ch:w.ch,bits:w.bits,srate:w.rate,to:RATE});
      T.wdec++;return r.pcm;
    }catch{}
  }
  if(c.m&&workerDec){
    try{
      const sizes=Uint32Array.from(c.m.frames,f=>f.length),data=new Uint8Array(sizes.reduce((s,x)=>s+x,0));
      let o=0;for(const f of c.m.frames){data.set(f,o);o+=f.length}
      const r=await pool().call({type:'dec',asc:c.m.asc,srate:c.m.rate,ch:c.m.ch,data:data.buffer,sizes,to:RATE},[data.buffer]);
      T.wdec++;return r.pcm;
    }catch(e){if(/nodecoder/.test(e.message))workerDec=false}
  }
  T.mdec++;return decodeMain(c);
}
const toInt16=f=>Int16Array.from(f,x=>Math.max(-1,Math.min(1,x))*32767);
async function hwOK(){
  if(hwBroken){hwInfo='hardware AAC failed, using MP3';return false}
  if(hwCfg!==undefined)return !!hwCfg;
  hwCfg=false;
  if(!window.AudioEncoder){hwInfo='AudioEncoder missing in this browser';return false}
  for(const r of [16000,24000,22050,32000,44100,48000]){
    const c={codec:'mp4a.40.2',sampleRate:r,numberOfChannels:1,bitrate:32000,aac:{format:'aac'}};
    try{if((await AudioEncoder.isConfigSupported(c)).supported){hwCfg=c;RATE=r;hwInfo=`AAC at ${r} Hz`;return true}}catch{}
  }
  hwInfo='AudioEncoder exists but AAC is not supported';return false;
}
async function hwEncode(f32){
  const frames=[];let asc,err;
  const enc=new AudioEncoder({error:e=>{err=e},output:(c,m)=>{const u=new Uint8Array(c.byteLength);c.copyTo(u);frames.push(u);
    const d=m?.decoderConfig?.description;if(d)asc=(ArrayBuffer.isView(d)?new Uint8Array(d.buffer,d.byteOffset,d.byteLength):new Uint8Array(d)).slice()}});
  enc.configure(hwCfg);
  for(let o=0;o<f32.length;o+=48000){const x=f32.subarray(o,o+48000),ad=new AudioData({format:'f32',sampleRate:RATE,numberOfFrames:x.length,numberOfChannels:1,timestamp:Math.round(o/RATE*1e6),data:x});enc.encode(ad);ad.close()}
  await enc.flush();enc.close();
  if(err||!asc||!frames.length)throw err||Error('no output');
  return {frames,asc};
}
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
$('audio').onclick=async()=>{
  const mode=$('mode').value,method=$('method').value,jobs=decks.flatMap(d=>d.clips.filter(c=>c.box.checked).map(c=>({d,c})));
  if(!jobs.length)return say('No recordings selected.');
  if('Notification' in window&&Notification.permission==='default')Notification.requestPermission();
  clear();$('timing').hidden=true;busy(true);keepAwake();
  const t0=performance.now(),T={prep:0,dec:0,enc:0,mux:0,wdec:0,mdec:0},now=()=>performance.now();
  try{
    const hw=method==='aac'&&await hwOK(),groups=new Map();
    if(!hw){RATE=RATE0;if(method!=='aac')hwInfo='not used (MP3 selected)'}
    say('Preparing recordings…');let t=now();
    await prefetch;await prepare(jobs.map(j=>j.c));T.prep=now()-t;
    jobs.forEach((j,n)=>{const k=mode==='all'?'all':mode==='each'?j.d:j.c;
      if(!groups.has(k))groups.set(k,{jobs:[],name:mode==='all'?'combined':mode==='each'?j.d.base:`${j.d.base}-slide${j.c.slide}-${n+1}`});
      j.g=groups.get(k);j.g.jobs.push(j)});
    if(method==='copy')for(const g of groups.values()){const f=g.jobs[0].c,same=k=>g.jobs.every(j=>j.c[k]&&j.c[k].sig===f[k].sig);g.copy=f.m&&same('m')?'m4a':f.w&&same('w')?'wav':false}
    const todo=jobs.filter(j=>!j.g.copy),skipped=[];let next=0,done=0,hwFail=false;
    const loop=async()=>{while(next<todo.length&&!hwFail){
      const j=todo[next++];let pcm;
      for(let k=0;k<3&&!pcm;k++){
        if(document.hidden){say('Paused. Return to the app to continue.');await visible()}
        try{const s=now();pcm=await decodePcm(j.c,T);T.dec+=now()-s}catch{await new Promise(r=>setTimeout(r,300))}
      }
      try{
        if(!pcm)throw 0;const s=now();
        j.out=hw?await hwEncode(pcm).catch(()=>{throw Error('HWFAIL')}):(await pool().call({type:'mp3',pcm:toInt16(pcm),rate:RATE})).parts;T.enc+=now()-s;
      }catch(e){if(e.message==='HWFAIL')hwFail=true;else skipped.push(`${j.d.base} slide ${j.c.slide}`)}
      progress(++done,todo.length,`Processed ${done} of ${todo.length} recordings`);
    }};
    if(todo.length)await Promise.all(Array.from({length:pool().n+1},loop));
    if(hwFail)throw Error('HWFAIL');
    t=now();
    for(const g of groups.values()){
      const ok=g.jobs.filter(j=>g.copy||j.out);if(!ok.length)continue;
      let blob,ext='.m4a';
      if(g.copy==='wav'){blob=muxWav(ok[0].c.w,ok.map(j=>new Uint8Array(j.c.data,j.c.w.off,j.c.w.len)));ext='.wav'}
      else if(g.copy)blob=muxM4a({...ok[0].c.m,frames:ok.flatMap(j=>j.c.m.frames)});
      else if(hw)blob=muxM4a({asc:ok[0].out.asc,rate:RATE,ch:1,frames:ok.flatMap(j=>j.out.frames)});
      else{blob=new Blob(ok.flatMap(j=>j.out),{type:'audio/mpeg'});ext='.mp3'}
      card(blob,g.name+ext,$('out'));await store('readwrite',s=>s.add({name:g.name+ext,blob}));
    }
    T.mux=now()-t;$('bar').value=1;
    const ext={};jobs.forEach(j=>{const e=j.c.name.split('.').pop().toLowerCase();ext[e]=(ext[e]||0)+1});
    const bad=jobs.find(j=>!j.c.m&&!j.c.w),gs=[...groups.values()],
      diag=`Recording files: ${Object.entries(ext).map(([k,v])=>v+' x .'+k).join(', ')}\nInstant join possible: ${gs.filter(g=>g.copy).length} of ${gs.length} outputs${gs.some(g=>g.copy==='wav')?' (WAV, large files)':''}${bad?` (first problem: ${bad.c.name}, ${bad.c.err})`:''}\nHardware encoder: ${hwInfo}`;
    const fb=method==='copy'&&todo.length,s=x=>(x/1000).toFixed(1)+' s';
    say(($('out').children.length?'Done. Your audio is ready.':'Nothing could be processed.')+(fb?' Some recordings were not compatible for instant join, so they were re-encoded.':'')+(skipped.length?' Skipped: '+skipped.join(', '):''));
    $('timing').hidden=false;$('timing').textContent=`Timing\nTotal: ${s(now()-t0)}\nBackground reading (while choosing files): ${s(prepSel)}\nPreparing before start: ${s(T.prep)}\nDecoding: ${s(T.dec)} of work (${T.wdec} in workers, ${T.mdec} on main thread)\nEncoding: ${s(T.enc)} of work (${todo.length?hw?'hardware AAC':'MP3 workers':'none, instant join'})\nJoining and saving: ${s(T.mux)}\n${diag}\nDecoding and encoding overlap, so their work times can add up to more than the total.`;
    if($('out').children.length&&document.hidden&&Notification.permission==='granted')new Notification('Slide Audio',{body:'Your audio is ready.'});
  }catch(err){
    if(err.message==='HWFAIL'){hwBroken=true;RATE=RATE0;return $('audio').onclick()}
    say('Stopped: '+err.message)}
  decks.forEach(d=>d.clips.forEach(c=>{c.data=c.m=null}));prefBytes=0;prefetch=Promise.resolve();
  lock?.release?.();busy(false);document.title='Slide Audio';
};
showSaved();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
