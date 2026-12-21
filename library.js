// Finished files: side drawer, storage and the player page
const lib=(()=>{
  const g=id=>document.getElementById(id);
  const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
  const db=new Promise(r=>{const q=indexedDB.open('slide-audio',1);q.onupgradeneeded=()=>q.result.createObjectStore('r',{autoIncrement:true});
    q.onsuccess=()=>r(q.result);q.onerror=()=>r(null);setTimeout(()=>r(null),3000)});
  const tx=async(mode,fn)=>{const d=await db;if(!d)return;
    return new Promise(res=>{const t=d.transaction('r',mode);let out;fn(t.objectStore('r'),v=>out=v);t.oncomplete=()=>res(out);t.onerror=t.onabort=()=>res()})};
  const all=async()=>{const items=[];await tx('readonly',s=>{s.openCursor(null,'prev').onsuccess=e=>{const c=e.target.result;if(c){items.push({id:c.key,...c.value});c.continue()}}});return items};
  const get=id=>tx('readonly',(s,set)=>{s.get(id).onsuccess=e=>set(e.target.result)});
  const del=ids=>tx('readwrite',s=>ids.forEach(i=>s.delete(i)));
  const mb=b=>(b/1048576).toFixed(1)+' MB';
  const time=s=>{s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=String(s%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${x}`:`${m}:${x}`};
  let items=[],sel=new Set(),pending=null,cur=null,url=null,fromHome=false;
  const openFile=id=>{fromHome=true;location.hash='file-'+id};

  // Drawer
  const open=o=>{g('drawer').classList.toggle('open',o);g('drawer').inert=!o;g('scrim').classList.toggle('show',o);g('menu').setAttribute('aria-expanded',o);
    if(o){refresh();g('dclose').focus()}else g('menu').focus()};
  g('menu').onclick=()=>open(true);g('dclose').onclick=g('scrim').onclick=()=>open(false);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&g('drawer').classList.contains('open'))open(false)});
  g('drawer').inert=true;
  async function refresh(){items=await all();sel=new Set([...sel].filter(id=>items.some(i=>i.id===id)));render()}
  function render(){
    const list=g('flist');list.innerHTML='';
    g('badge').hidden=!items.length;g('badge').textContent=items.length>99?'99+':items.length;
    if(!items.length)list.append(el('p',{className:'empty',textContent:'No finished files yet. Audio you make will appear here.'}));
    for(const it of items){
      const d=it.date?new Date(it.date).toLocaleDateString(undefined,{month:'short',day:'numeric'})+' · ':'';
      list.append(el('div',{className:'frow'},
        el('input',{type:'checkbox',checked:sel.has(it.id),ariaLabel:'Select '+it.name,onchange:e=>{e.target.checked?sel.add(it.id):sel.delete(it.id);render()}}),
        el('button',{className:'finfo',onclick:()=>{open(false);openFile(it.id)}},el('b',{textContent:it.name}),el('span',{textContent:d+mb(it.blob.size)}))));
    }
    g('dclear').disabled=!items.length;g('dsel').hidden=!items.length;
    g('dclear').textContent=sel.size?`Delete selected (${sel.size})`:'Clear all';
    g('dsel').textContent=sel.size===items.length&&items.length?'Deselect all':'Select all';
  }
  g('dsel').onclick=()=>{sel=sel.size===items.length?new Set():new Set(items.map(i=>i.id));render()};
  function confirmDelete(ids,text){pending=ids;g('dmsg').textContent=text;g('ddlg').showModal()}
  g('dclear').onclick=()=>{const ids=sel.size?[...sel]:items.map(i=>i.id);
    confirmDelete(ids,sel.size?`Delete ${ids.length} selected ${ids.length===1?'file':'files'}? This can't be undone.`:`Delete all ${ids.length} finished ${ids.length===1?'file':'files'}? This can't be undone.`)};
  g('dkeep').onclick=()=>g('ddlg').close();
  g('dgo').onclick=async()=>{g('ddlg').close();const ids=pending;pending=null;await del(ids);sel.clear();await refresh();
    if(cur&&ids.includes(cur.id))leave()};

  // Player page
  const SPEEDS=[0.75,1,1.25,1.5,2],au=g('paudio'),players=new Set([au]),miniUrls=[];
  let speed=1;try{speed=+localStorage.getItem('speed')||1}catch{}
  const total=()=>isFinite(au.duration)?au.duration:(cur&&cur.dur)||0;
  function paint(){
    const t=total();g('tcur').textContent=time(au.currentTime);g('tdur').textContent=time(t);
    g('seek').value=t?Math.min(1000,au.currentTime/t*1000):0;g('seek').style.setProperty('--p',(g('seek').value/10)+'%');
    g('play').classList.toggle('playing',!au.paused);g('play').setAttribute('aria-label',au.paused?'Play':'Pause');
  }
  ['timeupdate','loadedmetadata','durationchange','play','pause','ended'].forEach(ev=>au.addEventListener(ev,paint));
  g('play').onclick=()=>au.paused?au.play():au.pause();
  g('seek').oninput=()=>{const t=total();if(t)au.currentTime=g('seek').value/1000*t};
  const skip=d=>au.currentTime=Math.max(0,Math.min(total()||1e9,au.currentTime+d));
  g('back10').onclick=()=>skip(-10);g('fwd10').onclick=()=>skip(10);
  g('speeds').append(...SPEEDS.map(v=>el('button',{className:'chip',role:'radio',textContent:v+'×',onclick:()=>setSpeed(v)})));
  function setSpeed(v){speed=v;au.playbackRate=v;try{localStorage.setItem('speed',v)}catch{}
    [...g('speeds').children].forEach((b,i)=>b.setAttribute('aria-checked',SPEEDS[i]===v))}
  async function show(id){
    const rec=await get(id);if(!rec)return leave();
    free();cur={id,...rec};url=URL.createObjectURL(rec.blob);
    g('pname').textContent=rec.name;
    g('pmeta').textContent=(rec.date?new Date(rec.date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})+' · ':'')+mb(rec.blob.size);
    au.src=url;au.playbackRate=speed;setSpeed(speed);g('dl').href=url;g('dl').download=rec.name;
    const f=new File([rec.blob],rec.name,{type:rec.blob.type||'audio/mpeg'});g('share').hidden=!(navigator.canShare&&navigator.canShare({files:[f]}));
    g('share').onclick=()=>navigator.share({files:[f],title:rec.name}).catch(()=>{});
    g('home').hidden=true;g('player').hidden=false;g('player').classList.remove('pop');void g('player').offsetWidth;g('player').classList.add('pop');scrollTo(0,0);paint();
    if('mediaSession' in navigator){try{
      navigator.mediaSession.metadata=new MediaMetadata({title:rec.name,artist:'Slide Audio'});
      navigator.mediaSession.setActionHandler('play',()=>au.play());navigator.mediaSession.setActionHandler('pause',()=>au.pause());
      navigator.mediaSession.setActionHandler('seekbackward',()=>skip(-10));navigator.mediaSession.setActionHandler('seekforward',()=>skip(10));
    }catch{}}
  }
  function free(){au.pause();if(url)URL.revokeObjectURL(url);url=null;au.removeAttribute('src');au.load()}
  function leave(){free();cur=null;g('player').hidden=true;g('home').hidden=false;
    if(location.hash){fromHome&&history.length>1?history.back():history.replaceState(null,'',location.pathname+location.search)}fromHome=false}
  g('pback').onclick=()=>{if(fromHome&&history.length>1){history.back()}else leave()};
  g('pdel').onclick=()=>cur&&confirmDelete([cur.id],'Delete this file? This can\'t be undone.');
  function route(){const m=/^#file-(\d+)$/.exec(location.hash);if(m)show(+m[1]);else if(cur||!g('player').hidden){free();cur=null;fromHome=false;g('player').hidden=true;g('home').hidden=false}}
  addEventListener('hashchange',route);
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('click',e=>{if(e.target===d)d.close()});
  refresh();route();
  // Compact player for new results on the home page
  const ICONS='<svg class="i-play" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg><svg class="i-pause" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
  function mini(rec,target){
    const u=URL.createObjectURL(rec.blob);miniUrls.push(u);
    const a=new Audio();a.preload='metadata';a.src=u;a.playbackRate=speed;players.add(a);
    const play=el('button',{className:'round pbtn',ariaLabel:'Play'}),seek=el('input',{type:'range',min:0,max:1000,value:0,step:1,className:'seek',ariaLabel:'Seek'}),
      cur_=el('span',{textContent:'0:00'}),dur_=el('span',{textContent:time(rec.dur)}),
      tot=()=>isFinite(a.duration)?a.duration:rec.dur||0;
    play.innerHTML=ICONS;
    const paint=()=>{const t=tot();cur_.textContent=time(a.currentTime);dur_.textContent=time(t);seek.value=t?Math.min(1000,a.currentTime/t*1000):0;
      seek.style.setProperty('--p',(seek.value/10)+'%');play.classList.toggle('playing',!a.paused);play.setAttribute('aria-label',a.paused?'Play':'Pause')};
    ['timeupdate','loadedmetadata','durationchange','pause','ended'].forEach(ev=>a.addEventListener(ev,paint));
    a.addEventListener('play',()=>{players.forEach(p=>{if(p!==a)p.pause()});paint()});
    play.onclick=()=>a.paused?a.play():a.pause();
    seek.oninput=()=>{const t=tot();if(t)a.currentTime=seek.value/1000*t};
    const chip=el('button',{className:'chip',ariaLabel:'Playback speed',textContent:speed+'×',onclick:()=>{
      const n=SPEEDS[(SPEEDS.indexOf(a.playbackRate)+1)%SPEEDS.length]||1;a.playbackRate=n;chip.textContent=n+'×'}});
    const row=el('div',{className:'mrow'},chip,el('a',{className:'btn',href:u,download:rec.name,textContent:'Save'}));
    const card=el('div',{className:'card pop mini'},el('div',{className:'mtop'},play,el('div',{className:'mmeta'},el('b',{textContent:rec.name}),el('span',{textContent:mb(rec.blob.size)}))),
      seek,el('div',{className:'times'},cur_,dur_),row);
    let opened=false;
    card.setId=id=>{if(id==null||opened)return;opened=true;row.append(el('button',{className:'btn alt',textContent:'Open',onclick:()=>openFile(id)}))};
    card.setId(rec.id);
    target.append(card);return card;
  }
  function clearMini(){miniUrls.splice(0).forEach(x=>URL.revokeObjectURL(x));players.forEach(p=>{if(p!==au){p.pause();players.delete(p)}});g('out').innerHTML=''}
  return {save:async rec=>{const id=await tx('readwrite',(s,set)=>{s.add(rec).onsuccess=e=>set(e.target.result)});await refresh();return id},refresh,mini,clearMini};
})();
