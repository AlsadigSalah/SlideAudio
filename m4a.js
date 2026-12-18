// Minimal M4A (AAC) reader and writer
const cat=(...a)=>{const o=new Uint8Array(a.reduce((s,x)=>s+x.length,0));let p=0;for(const x of a){o.set(x,p);p+=x.length}return o};
const nums=(w,v)=>{const o=new Uint8Array(v.length*w),d=new DataView(o.buffer);v.forEach((x,i)=>w==4?d.setUint32(i*4,x):d.setUint16(i*2,x));return o};
const u32=(...v)=>nums(4,v),u16=(...v)=>nums(2,v),zero=n=>new Uint8Array(n),tx=s=>Uint8Array.from(s,c=>c.charCodeAt(0));
const box=(t,...p)=>{const b=cat(...p);return cat(u32(b.length+8),tx(t),b)},fbox=(t,...p)=>box(t,u32(0),...p);
function muxM4a({asc,rate,ch,frames}){
  const n=frames.length,dur=n*1024,sizes=new Uint8Array(n*4),sv=new DataView(sizes.buffer);
  let total=0;frames.forEach((f,i)=>{sv.setUint32(i*4,f.length);total+=f.length});
  const dsi=cat(Uint8Array.of(5,asc.length),asc),dcd=cat(Uint8Array.of(4,13+dsi.length,0x40,0x15),zero(3),u32(0,0),dsi);
  const esds=fbox('esds',Uint8Array.of(3,3+dcd.length+3,0,0,0),dcd,Uint8Array.of(6,1,2));
  const mp4a=box('mp4a',zero(6),u16(1),zero(8),u16(ch,16,0,0),u32(rate*65536),esds);
  const mtx=u32(0x10000,0,0,0,0x10000,0,0,0,0x40000000);
  const moov=off=>box('moov',
    fbox('mvhd',u32(0,0,rate,dur,0x10000),u16(0x100),zero(10),mtx,zero(24),u32(2)),
    box('trak',box('tkhd',u32(3,0,0,1,0,dur),zero(8),u16(0,0,0x100,0),mtx,u32(0,0)),
      box('mdia',fbox('mdhd',u32(0,0,rate,dur),u16(0x55c4,0)),fbox('hdlr',u32(0),tx('soun'),zero(13)),
        box('minf',fbox('smhd',u16(0,0)),box('dinf',fbox('dref',u32(1),box('url ',u32(1)))),
          box('stbl',fbox('stsd',u32(1),mp4a),fbox('stts',u32(1,n,1024)),fbox('stsc',u32(1,1,n,1)),fbox('stsz',u32(0,n),sizes),fbox('stco',u32(1,off)))))));
  const ftyp=box('ftyp',tx('M4A '),u32(0),tx('M4A mp42isom')),len=ftyp.length+moov(0).length+8;
  return new Blob([ftyp,moov(len),u32(total+8),tx('mdat'),...frames],{type:'audio/mp4'});
}
function parseM4a(ab){
  const u=new Uint8Array(ab),d=new DataView(ab),s4=p=>String.fromCharCode(...u.subarray(p,p+4));
  const kids=(s,e)=>{const r=[];while(s+8<=e){let z=d.getUint32(s),h=8;if(z===1){z=Number(d.getBigUint64(s+8));h=16}else if(!z)z=e-s;if(z<h)break;r.push({t:s4(s+4),b:s+h,e:s+z});s+=z}return r};
  const find=(p,t)=>kids(p.b,p.e).find(k=>k.t===t),moov=kids(0,u.length).find(k=>k.t==='moov');
  const trak=kids(moov.b,moov.e).find(k=>k.t==='trak'&&s4(find(find(k,'mdia'),'hdlr').b+8)==='soun');
  const stbl=find(find(find(trak,'mdia'),'minf'),'stbl'),ent=kids(find(stbl,'stsd').b+8,find(stbl,'stsd').e)[0];
  if(!ent||ent.t!=='mp4a')throw Error('not AAC');
  const ch=d.getUint16(ent.b+16),rate=d.getUint16(ent.b+24),esds=kids(ent.b+28,ent.e).find(k=>k.t==='esds');
  const tag=p=>{let l=0,q=p+1,b;do{b=u[q++];l=l<<7|b&127}while(b&128);return [u[p],q,l]};
  let [,q]=tag(esds.b+4);[,q]=tag(q+3);const [,a,al]=tag(q+13),asc=u.slice(a,a+al);
  const stts=find(stbl,'stts');if(d.getUint32(stts.b+12)!==1024)throw Error('odd frames');
  const stsz=find(stbl,'stsz'),count=d.getUint32(stsz.b+8),fixed=d.getUint32(stsz.b+4);
  const co=find(stbl,'stco')||find(stbl,'co64'),wide=!find(stbl,'stco'),nc=d.getUint32(co.b+4);
  const stsc=find(stbl,'stsc'),runs=[...Array(d.getUint32(stsc.b+4))].map((_,i)=>[d.getUint32(stsc.b+8+i*12),d.getUint32(stsc.b+12+i*12)]);
  const frames=[];let si=0;
  for(let c=1;c<=nc;c++){
    let o=wide?Number(d.getBigUint64(co.b+8+(c-1)*8)):d.getUint32(co.b+8+(c-1)*4),spc=0;
    for(const r of runs)if(r[0]<=c)spc=r[1];
    for(let k=0;k<spc&&si<count;k++){const z=fixed||d.getUint32(stsz.b+12+si*4);si++;frames.push(u.subarray(o,o+z));o+=z}
  }
  return {asc,rate,ch,frames,sig:[...asc].join()+':'+rate+':'+ch};
}
function parseWav(ab){
  const d=new DataView(ab);
  if(d.byteLength<12||d.getUint32(0)!==0x52494646||d.getUint32(8)!==0x57415645)throw Error('not a WAV file');
  let p=12,f;
  while(p+8<=d.byteLength){
    const id=d.getUint32(p),z=d.getUint32(p+4,true);
    if(id===0x666d7420){let t=d.getUint16(p+8,true);if(t===0xFFFE&&z>=26)t=d.getUint16(p+32,true);
      f={fmt:t,ch:d.getUint16(p+10,true),rate:d.getUint32(p+12,true),bits:d.getUint16(p+22,true)}}
    else if(id===0x64617461){
      if(!f)throw Error('bad WAV');if(f.fmt!==1&&f.fmt!==3)throw Error('compressed WAV');
      let len=Math.min(z,d.byteLength-p-8);len-=len%(f.ch*f.bits/8);
      return {...f,off:p+8,len,sig:[f.fmt,f.ch,f.rate,f.bits].join()};
    }
    p+=8+z+(z&1);
  }
  throw Error('no audio data');
}
function muxWav(f,parts){
  const len=parts.reduce((s,x)=>s+x.length,0),h=new DataView(new ArrayBuffer(44)),s=(o,t)=>[...t].forEach((c,i)=>h.setUint8(o+i,c.charCodeAt(0)));
  s(0,'RIFF');h.setUint32(4,36+len,true);s(8,'WAVEfmt ');h.setUint32(16,16,true);h.setUint16(20,f.fmt,true);h.setUint16(22,f.ch,true);
  h.setUint32(24,f.rate,true);h.setUint32(28,f.rate*f.ch*f.bits/8,true);h.setUint16(32,f.ch*f.bits/8,true);h.setUint16(34,f.bits,true);
  s(36,'data');h.setUint32(40,len,true);return new Blob([h,...parts],{type:'audio/wav'});
}
if(typeof module!=='undefined')module.exports={muxM4a,parseM4a,parseWav,muxWav};
