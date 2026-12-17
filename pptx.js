// Minimal ZIP + PPTX reader, no libraries
async function openZip(blob){
  const tail=new DataView(await blob.slice(Math.max(0,blob.size-65557)).arrayBuffer());
  let e=tail.byteLength-22; while(e>=0&&tail.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw Error('This is not a valid .pptx file.');
  const count=tail.getUint16(e+10,true),size=tail.getUint32(e+12,true),off=tail.getUint32(e+16,true);
  const buf=await blob.slice(off,off+size).arrayBuffer(),d=new DataView(buf),files={};
  for(let i=0,p=0;i<count;i++){
    const n=d.getUint16(p+28,true);
    files[new TextDecoder().decode(new Uint8Array(buf,p+46,n))]={method:d.getUint16(p+10,true),size:d.getUint32(p+20,true),at:d.getUint32(p+42,true)};
    p+=46+n+d.getUint16(p+30,true)+d.getUint16(p+32,true);
  }
  return async name=>{
    const f=files[name]; if(!f)return null;
    const h=new DataView(await blob.slice(f.at,f.at+30).arrayBuffer());
    const start=f.at+30+h.getUint16(26,true)+h.getUint16(28,true);
    const data=blob.slice(start,start+f.size);
    if(f.method===0)return data.arrayBuffer();
    return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  };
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
  for(let i=0;i<ids.length;i++){
    const path=pr[ids[i]],xml=await text(path),sr=await rels(path),seen=new Set();
    for(const [t] of xml.matchAll(/<(?:a:audioFile|a:videoFile|p14:media)\s[^>]*>/g)){
      const target=sr[attr(t,'r:embed')||attr(t,'r:link')];
      if(target&&!seen.has(target)){seen.add(target);clips.push({slide:i+1,name:target.split('/').pop(),load:()=>read(target)});}
    }
  }
  return clips;
}
if(typeof module!=='undefined')module.exports={readClips};
