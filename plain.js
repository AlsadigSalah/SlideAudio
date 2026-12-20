// No-compression output: the recordings are kept as they were made.
//   one recording            -> saved as recorded
//   all the same WAV         -> joined as WAV (no re-encoding)
//   all the same M4A (AAC)   -> joined as M4A (no re-encoding)
//   anything else / mixed    -> decoded and joined as WAV
const MIME={wav:'audio/wav',m4a:'audio/mp4',mp3:'audio/mpeg',mp4:'video/mp4'};
const extOf=n=>(n.split('.').pop()||'').toLowerCase();
const clipSecs=c=>c.w?c.w.len/(c.w.rate*c.w.ch*c.w.bits/8):c.m?c.m.frames.length*1024/c.m.rate:0;
const sameKind=(cl,k)=>cl.every(c=>c[k]&&cl[0][k]&&c[k].sig===cl[0][k].sig);

async function joinAsWav(cl,advance,wait,run){
  const known=cl.map(c=>c.w?c.w.rate:c.m?c.m.rate:0);
  const R=Math.max(...known,known.includes(0)?44100:0)||44100;
  const dec=new Array(cl.length);let next=0;
  const loop=async()=>{while(next<cl.length&&!run.cancel){
    const i=next++,c=cl[i];let ch;
    for(let k=0;k<3&&!ch;k++){
      if(document.hidden)await wait();
      try{
        const a=await new OfflineAudioContext(2,1,R).decodeAudioData(c.data.slice(0));
        ch=[...Array(a.numberOfChannels)].map((_,x)=>{const f=a.getChannelData(x),o=new Int16Array(a.length);
          for(let s=0;s<f.length;s++)o[s]=Math.max(-1,Math.min(1,f[s]))*32767;return o});
      }catch{await new Promise(r=>setTimeout(r,300))}
    }
    if(!ch)throw Error('decode failed');
    dec[i]=ch;advance(c.data.byteLength);
  }};
  await Promise.all([loop(),loop(),loop()]);
  const C=Math.min(2,Math.max(...dec.map(d=>d.length)));
  const parts=dec.map(d=>{const L=d[0].length,o=new Int16Array(L*C);
    for(let k=0;k<C;k++){const src=d[Math.min(k,d.length-1)];for(let s=0;s<L;s++)o[s*C+k]=src[s]}
    return new Uint8Array(o.buffer)});
  return {blob:muxWav({fmt:1,ch:C,rate:R,bits:16},parts),dur:dec.reduce((s,d)=>s+d[0].length/R,0)};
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
        const r=await joinAsWav(cl,advance,wait,run);
        if(run.cancel)break;
        outs.push({name:g.name+'.wav',blob:r.blob,dur:r.dur});
        notes.add('These recordings could not be joined as they are, so they were joined as WAV.');
      }
    }catch{skipped.push(g.name)}
  }
  return {outs,notes:[...notes]};
}
if(typeof module!=='undefined')module.exports={plainFlow};
