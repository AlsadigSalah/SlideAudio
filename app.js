const $=id=>document.getElementById(id),C=2*Math.PI*52;
let RATE=16000,compress=false,level='moderate';
const LEVELS={low:{rate:22050,kbps:64,hint:'About 0.5 MB per minute'},moderate:{rate:16000,kbps:32,hint:'About 0.25 MB per minute'},high:{rate:16000,kbps:16,hint:'About 0.12 MB per minute'}};
let decks=[],urls=[],lock,working=false,prefetch=Promise.resolve(),workerDec=true,POOL,prefBytes=0,tm;
const say=t=>$('status').textContent=t;
// Needs features that older browsers lack: explain instead of failing quietly
if(typeof DecompressionStream==='undefined'||typeof HTMLDialogElement==='undefined'){
  say('This browser is too old for Slide Audio. Please update it: Chrome or Edge 80+, Safari 16.4+, or Firefox 113+.');
  $('file').disabled=true;
}
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
const busy=b=>{working=b;['file','audio','modeBtn','all','compress'].forEach(i=>$(i).disabled=b);document.querySelectorAll('.segb').forEach(x=>x.disabled=b)};
const clear=()=>lib.clearMini();
function ring(p){ // undefined hides it, null spins, a number from 0 to 1 fills it
  $('ring').hidden=p===undefined;$('ring').classList.toggle('spin',p===null);
  if(typeof p==='number'){$('val').style.strokeDashoffset=C*(1-p);$('pct').textContent=Math.round(p*100)+'%'}else $('pct').textContent='';
}
const focusOn=(n,block='center')=>requestAnimationFrame(()=>n.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block}));
const left=s=>{s=Math.max(1,Math.round(s));return s>=60?`${Math.floor(s/60)} min ${s%60} secs left`:s===1?'1 sec left':`${s} secs left`};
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
    const d=el('details',{className:'card pop'},deck.sum);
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
    w.onerror=()=>{w.dead=true;for(const k in cbs)if(cbs[k].w===w){cbs[k].rej(Error('worker failed'));delete cbs[k]}};ws.push(w)}
  return POOL={n,stop(){ws.forEach(w=>w.terminate());POOL=null},call:(msg,tr)=>new Promise((res,rej)=>{const alive=ws.filter(x=>!x.dead);if(!alive.length){POOL=null;return rej(Error('worker failed'))}const w=alive.reduce((a,b)=>a.pending<=b.pending?a:b);w.pending++;cbs[++id]={res,rej,w};w.postMessage({...msg,id},tr)})};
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
function syncCompress(){
  $('levels').hidden=$('lhint').hidden=!compress;
  $('chint').textContent=compress?'On: smaller files, takes longer':'Off: fastest, original quality, larger files';
  $('lhint').textContent=LEVELS[level].hint;
  document.querySelectorAll('.segb').forEach(b=>b.setAttribute('aria-checked',b.dataset.l===level));
}
$('compress').onchange=()=>{compress=$('compress').checked;syncCompress()};
document.querySelectorAll('.segb').forEach(b=>b.onclick=()=>{level=b.dataset.l;syncCompress()});
syncCompress();
// Cancel: takes effect at once
let R=null;
$('cancel').onclick=()=>$('cdlg').showModal();
$('keep').onclick=()=>$('cdlg').close();
$('stop').onclick=()=>{$('cdlg').close();if(R&&!R.cancel){R.cancel=true;R.abort();POOL?.stop()}};
$('audio').onclick=async()=>{
  const jobs=decks.flatMap(d=>d.clips.filter(c=>c.box.checked).map(c=>({d,c})));
  if(!jobs.length)return say('No recordings selected.');
  if('Notification' in window&&Notification.permission==='default')Notification.requestPermission();
  clear();busy(true);keepAwake();ring(null);say('Preparing recordings…');focusOn($('ring'));
  R={cancel:false,eta:null,etaAt:0};const run=R;let away=false;
  const cancelled=new Promise((_,rej)=>{R.abort=()=>rej(new Error('CANCELLED'))});cancelled.catch(()=>{});
  const guard=p=>Promise.race([p,cancelled]);$('ctl').hidden=false;
  try{
    await guard(prefetch.then(()=>prepare(jobs.map(j=>j.c))));
    const groups=new Map();
    const per={},seen={};jobs.forEach(j=>{const key=j.d.base+'|'+j.c.slide;per[key]=(per[key]||0)+1});
    jobs.forEach(j=>{const k=mode==='combine'?j.d:j.c,key=j.d.base+'|'+j.c.slide;seen[key]=(seen[key]||0)+1;
      if(!groups.has(k))groups.set(k,{jobs:[],name:mode==='combine'?j.d.base:`${j.d.base}-slide${String(j.c.slide).padStart(2,'0')}`+(per[key]>1?'-'+seen[key]:'')});
      j.g=groups.get(k);j.g.jobs.push(j)});
    const weight=j=>j.c.data?j.c.data.byteLength:1,total=jobs.reduce((s,j)=>s+weight(j),0),skipped=[];
    let next=0,doneW=0;const start=performance.now();
    ring(0);say('Estimating time left…');
    tm=setInterval(()=>{if(run.eta!==null&&!away)say(left(run.eta-(performance.now()-run.etaAt)/1000))},1000);
    const advance=w=>{
      doneW+=w;ring(Math.min(1,doneW/total)*0.9); // the last 10% is for showing the finished files
      if(run.cancel)return;
      const now=performance.now(),rest=((now-start)/1000)*Math.max(0,total-doneW)/Math.max(doneW,1);
      run.eta=run.eta===null?rest:run.eta*.6+rest*.4;run.etaAt=now;if(!away)say(left(run.eta));
    };
    const outputs=[],notes=[];
    if(compress){
      const L=LEVELS[level];RATE=L.rate;
      const loop=async()=>{while(next<jobs.length&&!run.cancel){
        const j=jobs[next++];let pcm;
        for(let k=0;k<3&&!pcm;k++){
          if(document.hidden){away=true;say('Paused. Return to the app to continue.');await visible();away=false}
          try{pcm=await decodePcm(j.c)}catch{await new Promise(r=>setTimeout(r,300))}
        }
        if(run.cancel)break;
        if(pcm)j.dur=pcm.length/RATE;
        try{if(!pcm)throw 0;j.out=(await pool().call({type:'mp3',pcm:toInt16(pcm),rate:RATE,kbps:L.kbps})).parts}catch{skipped.push(`${j.d.base} slide ${j.c.slide}`)}
        advance(weight(j));
      }};
      await guard(Promise.all(Array.from({length:pool().n+1},loop)));
      for(const g of groups.values()){
        const ok=g.jobs.filter(j=>j.out);if(!ok.length)continue;
        outputs.push({name:g.name+'.mp3',blob:new Blob(ok.flatMap(j=>j.out),{type:'audio/mpeg'}),dur:ok.reduce((s,j)=>s+(j.dur||0),0)});
      }
    }else{
      const r=await guard(plainFlow(groups,advance,run,visible,skipped));
      outputs.push(...r.outs);notes.push(...r.notes);
    }
    if(run.cancel)throw Error('CANCELLED');
    // Show every result at once; the circle reaches 100% when the last one is on screen.
    // Saving to the finished-files list continues quietly in the background.
    outputs.forEach((o,k)=>{
      const card=lib.mini({id:null,name:o.name,blob:o.blob,dur:o.dur},$('out'));
      ring(0.9+0.1*(k+1)/outputs.length);
      lib.save({name:o.name,blob:o.blob,date:Date.now(),dur:o.dur}).then(id=>card.setId(id)).catch(()=>{});
    });
    const made=$('out').children.length;
    say((made?'Done. Your audio is ready.':'Nothing could be processed.')+(notes.length?' '+notes.join(' '):'')+(skipped.length?' Skipped: '+skipped.join(', '):''));
    if(made)focusOn($('out'),'start');
    if(made&&document.hidden&&'Notification' in window&&Notification.permission==='granted')new Notification('Slide Audio',{body:'Your audio is ready.'});
  }catch(err){say(err.message==='CANCELLED'?'Cancelled. Nothing was saved.':'Stopped: '+err.message)}
  clearInterval(tm);ring();$('ctl').hidden=true;if($('cdlg').open)$('cdlg').close();
  decks.forEach(d=>d.clips.forEach(c=>{c.data=c.m=c.w=null}));prefBytes=0;prefetch=Promise.resolve();
  lock?.release?.();busy(false);
};
// Keep the title on one line: shrink it until it fits the space it has
const ttl=$('ttl');
function fitTitle(){
  ttl.style.fontSize='';
  let size=parseFloat(getComputedStyle(ttl).fontSize);
  for(let i=0;i<8&&ttl.scrollWidth>ttl.clientWidth+0.5&&size>12;i++){
    size=Math.max(12,size*ttl.clientWidth/ttl.scrollWidth-0.3);ttl.style.fontSize=size+'px';
  }
}
fitTitle();
addEventListener('resize',fitTitle);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTitle);
if(window.ResizeObserver){let w=0;new ResizeObserver(()=>{const x=ttl.parentElement.clientWidth;if(x!==w){w=x;fitTitle()}}).observe(ttl.parentElement)}
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
