// Basic slide renderer: pictures and text boxes only
async function toPdf(file,onPage){
  const read=await openZip(file);
  const xml=async n=>new DOMParser().parseFromString(new TextDecoder().decode(await read(n)||new ArrayBuffer(0)),'text/xml');
  const tags=(n,t)=>[...n.getElementsByTagName(t)],one=(n,t)=>n.getElementsByTagName(t)[0];
  const rels=async p=>Object.fromEntries(tags(await xml(p.replace(/([^/]+)$/,'_rels/$1.rels')),'Relationship')
    .map(r=>[r.getAttribute('Id'),{type:r.getAttribute('Type'),path:new URL(r.getAttribute('Target'),'http://z/'+p).pathname.slice(1)}]));
  const main='ppt/presentation.xml',doc=await xml(main),pr=await rels(main),sz=one(doc,'p:sldSz');
  const W=1280,k=W/sz.getAttribute('cx'),H=Math.round(sz.getAttribute('cy')*k);
  const box=s=>{const x=s&&one(s,'a:xfrm')||s&&one(s,'p:xfrm');if(!x)return;const o=one(x,'a:off'),e=one(x,'a:ext');
    return [o.getAttribute('x')*k,o.getAttribute('y')*k,e.getAttribute('cx')*k,e.getAttribute('cy')*k]};
  const ph=s=>{const p=one(s,'p:ph');return p&&{type:p.getAttribute('type')||'body',idx:p.getAttribute('idx')}};
  const ids=tags(doc,'p:sldId'),pages=[];
  for(const [i,id] of ids.entries()){
    onPage(i,ids.length);
    const path=pr[id.getAttribute('r:id')].path,slide=await xml(path),sr=await rels(path);
    const lp=Object.values(sr).find(r=>r.type.endsWith('/slideLayout'))?.path;
    const mp=lp&&Object.values(await rels(lp)).find(r=>r.type.endsWith('/slideMaster'))?.path;
    const parents=[lp&&await xml(lp),mp&&await xml(mp)].filter(Boolean);
    const cv=Object.assign(document.createElement('canvas'),{width:W,height:H}),g=cv.getContext('2d');
    g.fillStyle='#fff';g.fillRect(0,0,W,H);g.textBaseline='top';
    for(const s of tags(slide,'*').filter(n=>n.tagName==='p:sp'||n.tagName==='p:pic'||n.tagName==='p:graphicFrame')){
      const h=ph(s);let b=box(s);
      for(const p of parents){if(b||!h)break;b=box(tags(p,'p:sp').find(x=>{const q=ph(x);return q&&(h.idx?q.idx===h.idx:q.type.includes(h.type.replace('ctr','').replace('Title','title')))}))}
      const title=h&&/title/i.test(h.type);b=b||[60,title?40:160,W-120,title?100:H-200];
      const blip=one(s,'a:blip'),img=blip&&sr[blip.getAttribute('r:embed')];
      if(img){try{const bm=await createImageBitmap(new Blob([await read(img.path)]));g.drawImage(bm,...b)}catch{}}
      let y=b[1]+8;
      for(const p of tags(s,'a:p')){
        const text=tags(p,'a:t').map(t=>t.textContent).join('');
        const r=one(p,'a:rPr'),size=(r?.getAttribute('sz')/100||(title?36:20))*12700*k;
        g.font=`${title?'bold ':''}${size}px sans-serif`;g.fillStyle='#111';
        const rtl=/[\u0590-\u08FF]/.test(text);g.direction=rtl?'rtl':'ltr';g.textAlign=rtl?'right':'left';
        const x=rtl?b[0]+b[2]-8:b[0]+8;let line='';
        for(const w of text.split(' ')){
          if(line&&g.measureText(line+' '+w).width>b[2]-16){g.fillText(line,x,y);y+=size*1.2;line=w}else line=line?line+' '+w:w;
        }
        g.fillText(line,x,y);y+=size*1.3;
      }
    }
    const jpg=await new Promise(r=>cv.toBlob(r,'image/jpeg',.7));pages.push(jpg);
  }
  // Write a PDF with one JPEG per page
  const out=[],off=[];let len=0;
  const put=x=>{out.push(x);len+=typeof x==='string'?x.length:x.size};
  const obj=(n,...body)=>{off[n]=len;put(`${n} 0 obj\n`);body.forEach(put);put('\nendobj\n')};
  put('%PDF-1.4\n');obj(1,'<</Type/Catalog/Pages 2 0 R>>');
  obj(2,`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}]>>`);
  const ph2=H*.75,pw=W*.75;
  pages.forEach((j,i)=>{const n=3+i*3,c=`q ${pw} 0 0 ${ph2} 0 0 cm /I Do Q`;
    obj(n,`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph2}]/Resources<</XObject<</I ${n+2} 0 R>>>>/Contents ${n+1} 0 R>>`);
    obj(n+1,`<</Length ${c.length}>>\nstream\n${c}\nendstream`);
    obj(n+2,`<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.size}>>\nstream\n`,j,'\nendstream')});
  const x=len;put(`xref\n0 ${off.length}\n0000000000 65535 f \n${off.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(out,{type:'application/pdf'});
}
