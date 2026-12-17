const $=id=>document.getElementById(id),RATE=22050;let clips=[],url;
const say=t=>$('status').textContent=t;
$('file').onchange=async e=>{
  const f=e.target.files[0]; if(!f)return;
  $('list').innerHTML='';$('go').hidden=$('player').hidden=$('save').hidden=true;
  try{
    say('Reading slides…'); clips=await readClips(f);
    clips.base=f.name.replace(/\.pptx$/i,'');
    for(const c of clips){
      const li=document.createElement('li'),l=document.createElement('label'),box=document.createElement('input');
      box.type='checkbox';box.checked=true;c.box=box;
      l.append(box,` Slide ${c.slide}: ${c.name}`);li.append(l);$('list').append(li);
    }
    say(clips.length?`Found ${clips.length} recordings. Untick any you don’t want, such as background music.`:'No embedded recordings found in this file.');
    $('go').hidden=!clips.length;
  }catch(err){say(err.message)}
};
$('go').onclick=async()=>{
  $('go').disabled=true;$('player').hidden=$('save').hidden=true;
  const parts=[],failed=[],ctx=new OfflineAudioContext(1,1,RATE);
  for(const c of clips.filter(c=>c.box.checked)){
    say(`Processing slide ${c.slide}…`);
    try{
      const a=await ctx.decodeAudioData(await c.load()),mono=new Int16Array(a.length);
      const ch=[...Array(a.numberOfChannels)].map((_,i)=>a.getChannelData(i));
      for(let i=0;i<a.length;i++){let s=0;for(const d of ch)s+=d[i];mono[i]=Math.max(-1,Math.min(1,s/ch.length))*32767;}
      parts.push(mono);
    }catch{failed.push(c.slide)}
  }
  $('go').disabled=false;
  if(!parts.length)return say('None of the selected recordings could be decoded.');
  const bytes=parts.reduce((n,p)=>n+p.byteLength,0),h=new DataView(new ArrayBuffer(44));
  const str=(o,s)=>[...s].forEach((c,i)=>h.setUint8(o+i,c.charCodeAt(0)));
  str(0,'RIFF');h.setUint32(4,36+bytes,true);str(8,'WAVEfmt ');h.setUint32(16,16,true);h.setUint16(20,1,true);h.setUint16(22,1,true);
  h.setUint32(24,RATE,true);h.setUint32(28,RATE*2,true);h.setUint16(32,2,true);h.setUint16(34,16,true);str(36,'data');h.setUint32(40,bytes,true);
  if(url)URL.revokeObjectURL(url);
  url=URL.createObjectURL(new Blob([h,...parts],{type:'audio/wav'}));
  $('player').src=$('save').href=url;$('save').download=clips.base+'.wav';
  $('player').hidden=$('save').hidden=false;
  say(failed.length?`Done, but these slides were skipped (unsupported format): ${failed.join(', ')}`:'Done. Your audio is ready.');
};
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
