const C='slide-audio-v21',F=['./','index.html','app.js','library.js','pptx.js','m4a.js','plain.js','worker.js','manifest.json','icon-192.png','icon-512.png','https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:'reload'})))))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n)))).then(()=>clients.claim())));
// Everything the app needs is saved on install, so pages open straight from the saved copy
// with no waiting for the network. A new version arrives the next time the app is opened.
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||fetch(e.request).then(res=>{
    if(res&&(res.ok||res.type==='opaque')){const c=res.clone();caches.open(C).then(x=>x.put(e.request,c))}
    return res;
  })));
});
