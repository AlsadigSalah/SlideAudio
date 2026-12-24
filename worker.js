// Uses lame.min.js from this site when it has been added (see README, "Self-host the encoder"),
// otherwise the pinned version from the jsDelivr CDN.
try{importScripts('lame.min.js')}catch(e){importScripts('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js')}
function resample(x,from,to){
  if(from===to)return x;
  const n=Math.floor(x.length*to/from),o=new Float32Array(n),r=from/to;
  for(let i=0;i<n;i++){const b=Math.min(x.length,(i+1)*r);let s=0,c=0;for(let j=Math.floor(i*r);j<b;j++){s+=x[j];c++}o[i]=c?s/c:0}
  return o;
}
function wavPcm(m){
  const dv=new DataView(m.data),b=m.bits/8,n=Math.floor(m.data.byteLength/b/m.ch),out=new Float32Array(n);
  for(let i=0;i<n;i++){
    let s=0;
    for(let c=0;c<m.ch;c++){
      const p=(i*m.ch+c)*b;let v;
      if(m.fmt===3)v=b===8?dv.getFloat64(p,true):dv.getFloat32(p,true);
      else if(m.bits===8)v=(dv.getUint8(p)-128)/128;
      else if(m.bits===16)v=dv.getInt16(p,true)/32768;
      else if(m.bits===24)v=(dv.getUint8(p)|dv.getUint8(p+1)<<8|dv.getInt8(p+2)<<16)/8388608;
      else v=dv.getInt32(p,true)/2147483648;
      s+=v;
    }
    out[i]=s/m.ch;
  }
  return resample(out,m.srate,m.to);
}
async function decodeAac(m){
  if(typeof AudioDecoder==='undefined')throw Error('nodecoder');
  const cfg={codec:'mp4a.40.2',sampleRate:m.srate,numberOfChannels:m.ch,description:m.asc};
  if(!(await AudioDecoder.isConfigSupported(cfg)).supported)throw Error('nodecoder');
  const chunks=[];let rate=m.srate,err;
  const dec=new AudioDecoder({error:e=>{err=e},output:a=>{
    const n=a.numberOfFrames,c=a.numberOfChannels,f=new Float32Array(n*c),mono=new Float32Array(n);rate=a.sampleRate;
    a.copyTo(f,{planeIndex:0,format:'f32'});a.close();
    for(let i=0;i<n;i++){let s=0;for(let j=0;j<c;j++)s+=f[i*c+j];mono[i]=s/c}
    chunks.push(mono)}});
  dec.configure(cfg);
  for(let i=0,o=0;i<m.sizes.length;o+=m.sizes[i++])
    dec.decode(new EncodedAudioChunk({type:'key',timestamp:Math.round(i*1024/m.srate*1e6),data:new Uint8Array(m.data,o,m.sizes[i])}));
  await dec.flush();dec.close();if(err)throw err;
  const all=new Float32Array(chunks.reduce((s,c)=>s+c.length,0));let p=0;for(const c of chunks){all.set(c,p);p+=c.length}
  return resample(all,rate,m.to);
}
onmessage=async({data:m})=>{
  try{
    if(m.type==='mp3'){
      const enc=new lamejs.Mp3Encoder(1,m.rate,m.kbps||32),parts=[];
      for(let i=0;i<m.pcm.length;i+=115200)parts.push(enc.encodeBuffer(m.pcm.subarray(i,i+115200)));
      parts.push(enc.flush());postMessage({id:m.id,parts});
    }else if(m.type==='wav'){const pcm=wavPcm(m);postMessage({id:m.id,pcm},[pcm.buffer])}
    else{const pcm=await decodeAac(m);postMessage({id:m.id,pcm},[pcm.buffer])}
  }catch(e){postMessage({id:m.id,error:String(e&&e.message||e)})}
};
