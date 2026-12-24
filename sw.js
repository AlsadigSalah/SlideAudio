const C='slide-audio-v22';
const CORE=['./','index.html','app.js','library.js','pptx.js','m4a.js','plain.js','worker.js','manifest.json','icon-192.png','icon-512.png'];
const LAME='https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
// The app itself must be saved for the install to succeed. The MP3 encoder is saved on a best-effort
// basis, so a blocked or slow CDN never stops the app from working offline.
self.addEventListener('install',e=>{
  self.skipWaiting();
  e.waitUntil(caches.open(C).then(async c=>{
    await c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})));
    for(const u of [LAME,'lame.min.js']){try{await c.add(new Request(u,{cache:'reload'}))}catch(err){}}
  }));
});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n)))).then(()=>clients.claim())));
// Pages open straight from the saved copy with no waiting for the network.
// A new version arrives the next time the app is opened.
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||fetch(e.request).then(res=>{
    if(res&&(res.ok||res.type==='opaque')){const c=res.clone();caches.open(C).then(x=>x.put(e.request,c))}
    return res;
  })));
});
