// Minimal ZIP + PPTX reader, no libraries
async function openZip(blob){
  const tail=new DataView(await blob.slice(Math.max(0,blob.size-65557)).arrayBuffer());
  let e=tail.byteLength-22; while(e>=0&&tail.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw Error('This is not a valid .pptx file.');
  const count=tail.getUint16(e+10,true),size=tail.getUint32(e+12,true),off=tail.getUint32(e+16,true);
  const buf=await blob.slice(off,off+size).arrayBuffer(),d=new DataView(buf),files={};
  for(let i=0,p=0;i<count;i++){
    const n=d.getUint16(p+28,true);
    files[new TextDecoder().decode(new Uint8Array(buf,p+46,n))]={n,method:d.getUint16(p+10,true),size:d.getUint32(p+20,true),at:d.getUint32(p+42,true)};
    p+=46+n+d.getUint16(p+30,true)+d.getUint16(p+32,true);
  }
  let active=0;const waiting=[];
  const slot=async()=>{while(active>=16)await new Promise(r=>waiting.push(r));active++};
  const release=()=>{active--;waiting.shift()?.()};
  const cache=[];
  const read=async name=>{
    const f=files[name]; if(!f)return null;
    const want=30+f.n+256+f.size,hit=cache.find(r=>f.at>=r.start&&f.at+want<=r.end);
    await slot();
    try{
      if(hit){const o=f.at-hit.start,h=new DataView(hit.buf,o),s=o+30+h.getUint16(26,true)+h.getUint16(28,true);
        if(s+f.size<=hit.buf.byteLength){const data=hit.buf.slice(s,s+f.size);
          return f.method===0?data:await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()}}
      // one read covers header and data in most cases
      const buf=await blob.slice(f.at,f.at+30+f.n+256+f.size).arrayBuffer(),h=new DataView(buf);
      const start=30+h.getUint16(26,true)+h.getUint16(28,true);
      const data=start+f.size<=buf.byteLength?buf.slice(start,start+f.size):await blob.slice(f.at+start,f.at+start+f.size).arrayBuffer();
      if(f.method===0)return data;
      return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    }finally{release()}
  };
  // Fetch neighbouring small entries with a few big reads instead of many tiny ones
  read.warm=async names=>{
    const es=names.map(n=>files[n]).filter(Boolean).sort((a,b)=>a.at-b.at),ranges=[];
    for(const f of es){
      const end=Math.min(blob.size,f.at+30+f.n+256+f.size),last=ranges[ranges.length-1];
      if(last&&f.at-last.end<=262144)last.end=Math.max(last.end,end);else ranges.push({start:f.at,end});
    }
    await Promise.all(ranges.map(async r=>{r.buf=await blob.slice(r.start,r.end).arrayBuffer();cache.push(r)}));
  };
  return read;
}
const attr=(tag,name)=>(tag.match(new RegExp('(?:^|\\s)'+name+'="([^"]*)"'))||[])[1];
const resolve=(base,target)=>new URL(target,'http://z/'+base).pathname.slice(1);
async function readClips(blob){
  const read=await openZip(blob);
  const text=async n=>{const b=await read(n);return b?new TextDecoder().decode(b):''};
  const rels=async part=>{
    const xml=await text(part.replace(/([^/]+)$/,'_rels/$1.rels')),map={};
    for(const [t] of xml.matchAll(/<Relationship\s[^>]*>/g))
      if(attr(t,'TargetMode')!=='External')map[attr(t,'Id')]=resolve(part,attr(t,'Target'));
    return map;
  };
  const main='ppt/presentation.xml',pr=await rels(main),clips=[];
  const ids=[...(await text(main)).matchAll(/<p:sldId\s[^>]*>/g)].map(m=>attr(m[0],'r:id'));
  const relsOf=p=>p.replace(/([^/]+)$/,'_rels/$1.rels');
  await read.warm(ids.flatMap(id=>pr[id]?[pr[id],relsOf(pr[id])]:[]));
  const perSlide=await Promise.all(ids.map(async(id,i)=>{
    const path=pr[id],[xml,sr]=await Promise.all([text(path),rels(path)]),seen=new Set(),found=[];
    for(const [t] of xml.matchAll(/<(?:a:audioFile|a:videoFile|p14:media)\s[^>]*>/g)){
      const target=sr[attr(t,'r:embed')||attr(t,'r:link')];
      if(target&&!seen.has(target)){seen.add(target);found.push({slide:i+1,name:target.split('/').pop(),load:()=>read(target)});}
    }
    return found;
  }));
  return perSlide.flat();
}
if(typeof module!=='undefined')module.exports={readClips};
