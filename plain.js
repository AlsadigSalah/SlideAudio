// No-compression output: the recordings are kept as they were made.
//   one recording            -> saved as recorded
//   all the same WAV         -> joined as WAV (no re-encoding)
//   all the same M4A (AAC)   -> joined as M4A (no re-encoding)
//   anything else / mixed    -> joined as M4A, or as MP3 where the browser cannot encode AAC
const MIME={wav:'audio/wav',m4a:'audio/mp4',mp3:'audio/mpeg',mp4:'video/mp4'};
const extOf=n=>(n.split('.').pop()||'').toLowerCase();
const clipSecs=c=>c.w?c.w.len/(c.w.rate*c.w.ch*c.w.bits/8):c.m?c.m.frames.length*1024/c.m.rate:0;
const sameKind=(cl,k)=>cl.every(c=>c[k]&&cl[0][k]&&c[k].sig===cl[0][k].sig);

// Decode one recording at a given sample rate; returns one Float32Array per channel.
async function decodeChannels(c,R,wait){
  for(let k=0;k<3;k++){
    if(document.hidden)await wait();
    try{
      const a=await new OfflineAudioContext(2,1,R).decodeAudioData(c.data.slice(0));
      return [...Array(a.numberOfChannels)].map((_,x)=>a.getChannelData(x));
    }catch{await new Promise(r=>setTimeout(r,300))}
  }
  throw Error('decode failed');
}
const rateOf=c=>c.w?c.w.rate:c.m?c.m.rate:0;
const weightOf=c=>c.data?c.data.byteLength:1;
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
// Run fn(i) for every index with a few at a time; stops when cancelled.
async function pooled(n,limit,run,fn){
  let next=0;
  await Promise.all(Array.from({length:limit},async()=>{while(next<n&&!run.cancel){await fn(next++)}}));
}

async function joinAsWav(cl,advance,wait,run){
  const known=cl.map(rateOf),R=Math.max(...known,known.includes(0)?44100:0)||44100;
  const dec=new Array(cl.length);
  await pooled(cl.length,3,run,async i=>{
    dec[i]=(await decodeChannels(cl[i],R,wait)).map(f=>{const o=new Int16Array(f.length);
      for(let s=0;s<f.length;s++)o[s]=Math.max(-1,Math.min(1,f[s]))*32767;return o});
    advance(weightOf(cl[i]));
  });
  const C=Math.min(2,Math.max(...dec.map(d=>d.length)));
  const parts=dec.map(d=>{const L=d[0].length,o=new Int16Array(L*C);
    for(let k=0;k<C;k++){const src=d[Math.min(k,d.length-1)];for(let s=0;s<L;s++)o[s*C+k]=src[s]}
    return new Uint8Array(o.buffer)});
  return {blob:muxWav({fmt:1,ch:C,rate:R,bits:16},parts),dur:dec.reduce((s,d)=>s+d[0].length/R,0)};
}

// ---- Mixed formats to M4A (AAC) using the phone's own encoder ----
async function aacConfig(cl){
  if(typeof AudioEncoder==='undefined')return null;
  const known=cl.map(rateOf),pref=Math.max(...known,known.includes(0)?44100:0)||44100;
  const stereo=cl.some(c=>(c.w&&c.w.ch>1)||(c.m&&c.m.ch>1)||(!c.w&&!c.m));
  for(const C of stereo?[2,1]:[1])
    for(const R of [...new Set([pref,48000,44100,32000,24000,22050,16000])]){
      const cfg={codec:'mp4a.40.2',sampleRate:R,numberOfChannels:C,bitrate:C===2?128000:64000,aac:{format:'aac'}};
      try{if((await AudioEncoder.isConfigSupported(cfg)).supported)return {R,C,cfg}}catch{}
    }
  return null;
}
async function aacEncode(x,cfg){ // x: interleaved Float32Array
  const frames=[];let asc,err;
  const enc=new AudioEncoder({error:e=>{err=e},output:(c,m)=>{const u=new Uint8Array(c.byteLength);c.copyTo(u);frames.push(u);
    const d=m&&m.decoderConfig&&m.decoderConfig.description;if(d)asc=(ArrayBuffer.isView(d)?new Uint8Array(d.buffer,d.byteOffset,d.byteLength):new Uint8Array(d)).slice()}});
  enc.configure(cfg);
  const ch=cfg.numberOfChannels,step=48000*ch;
  for(let o=0;o<x.length;o+=step){
    const s=x.subarray(o,o+step),ad=new AudioData({format:'f32',sampleRate:cfg.sampleRate,numberOfFrames:s.length/ch,numberOfChannels:ch,timestamp:Math.round(o/ch/cfg.sampleRate*1e6),data:s});
    enc.encode(ad);ad.close();
  }
  await enc.flush();enc.close();
  if(err||!asc||!frames.length)throw err||Error('no output');
  return {frames,asc};
}
async function joinAsM4a(cl,advance,wait,run){
  const t=await aacConfig(cl);if(!t)return null;
  const {R,C,cfg}=t,res=new Array(cl.length);
  const encodeClip=async i=>{
    const d=await decodeChannels(cl[i],R,wait),n=d[0].length,x=new Float32Array(n*C);
    for(let s=0;s<n;s++){
      if(C===1){let v=0;for(const f of d)v+=f[s];x[s]=v/d.length}
      else for(let k=0;k<2;k++)x[s*2+k]=d[Math.min(k,d.length-1)][s];
    }
    const e=await aacEncode(x,cfg);res[i]={frames:e.frames,asc:e.asc};
  };
  // AAC-LC recordings that already match are copied as they are.
  const todo=[];
  cl.forEach((c,i)=>{
    if(c.m&&c.m.rate===R&&c.m.ch===C&&(c.m.asc[0]>>3)===2){res[i]={frames:c.m.frames,asc:c.m.asc,copied:true};advance(weightOf(c))}
    else todo.push(i);
  });
  await pooled(todo.length,2,run,async k=>{await encodeClip(todo[k]);advance(weightOf(cl[todo[k]]))});
  if(run.cancel)return null;
  const asc=(res.find(r=>r&&!r.copied)||res[0]).asc;
  const redo=[];res.forEach((r,i)=>{if(r.copied&&!sameBytes(r.asc,asc))redo.push(i)});
  await pooled(redo.length,2,run,async k=>{await encodeClip(redo[k])});
  const frames=res.flatMap(r=>r.frames);
  return {blob:muxM4a({asc:res.find(r=>!r.copied)?.asc||asc,rate:R,ch:C,frames}),dur:frames.length*1024/R};
}

// ---- Mixed formats to MP3, for browsers without an AAC encoder (all versions of Firefox) ----
// Mono at 22 kHz and 64 kbps suits narration and keeps the encoding quick.
async function joinAsMp3(cl,advance,wait,run){
  const known=cl.map(rateOf),top=Math.max(...known,known.includes(0)?44100:0)||44100;
  const R=top>=22050?22050:16000,res=new Array(cl.length);
  await pooled(cl.length,pool().n,run,async i=>{
    const d=await decodeChannels(cl[i],R,wait),n=d[0].length,x=new Int16Array(n);
    for(let s=0;s<n;s++){let v=0;for(const f of d)v+=f[s];x[s]=Math.max(-1,Math.min(1,v/d.length))*32767}
    const r=await pool().call({type:'mp3',pcm:x,rate:R,kbps:64},[x.buffer]);
    res[i]={parts:r.parts,dur:n/R};advance(weightOf(cl[i]));
  });
  if(run.cancel)return null;
  return {blob:new Blob(res.flatMap(r=>r.parts),{type:'audio/mpeg'}),dur:res.reduce((s,r)=>s+r.dur,0)};
}

async function plainFlow(groups,advance,run,wait,skipped){
  const outs=[],notes=new Set();
  for(const g of groups.values()){
    if(run.cancel)break;
    const cl=g.jobs.map(j=>j.c),weight=cl.reduce((s,c)=>s+(c.data?c.data.byteLength:1),0);
    try{
      if(cl.length===1){
        const e=extOf(cl[0].name);
        outs.push({name:`${g.name}.${e}`,blob:new Blob([cl[0].data],{type:MIME[e]||'application/octet-stream'}),dur:clipSecs(cl[0])});
        advance(weight);
      }else if(sameKind(cl,'w')){
        outs.push({name:g.name+'.wav',blob:muxWav(cl[0].w,cl.map(c=>new Uint8Array(c.data,c.w.off,c.w.len))),dur:cl.reduce((s,c)=>s+clipSecs(c),0)});
        advance(weight);
      }else if(sameKind(cl,'m')){
        outs.push({name:g.name+'.m4a',blob:muxM4a({...cl[0].m,frames:cl.flatMap(c=>c.m.frames)}),dur:cl.reduce((s,c)=>s+clipSecs(c),0)});
        advance(weight);
      }else{
        // M4A where the browser can encode AAC, otherwise MP3. WAV only if neither works.
        let r=null,ext='m4a';
        try{r=await joinAsM4a(cl,advance,wait,run)}catch{r=null}
        if(!r&&!run.cancel){ext='mp3';try{r=await joinAsMp3(cl,advance,wait,run)}catch{r=null}}
        if(!r&&!run.cancel){ext='wav';r=await joinAsWav(cl,advance,wait,run)}
        if(run.cancel)break;
        outs.push({name:`${g.name}.${ext}`,blob:r.blob,dur:r.dur});
        notes.add('These recordings could not be joined as they are, so they were converted and joined as '+ext.toUpperCase()+'.');
      }
    }catch{skipped.push(g.name)}
  }
  return {outs,notes:[...notes]};
}
if(typeof module!=='undefined')module.exports={plainFlow};
