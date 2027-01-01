/* keeps the game playable offline; online, the newest file always wins */
const V='kampung-e9e0f52f91',F=["./", "bahasa.js", "logo.webp", "bunyi.js", "ikon-180-v3.png", "ikon-192-v3.png", "ikon-512-v3.png", "index.html", "manifest.webmanifest", "nunito-latin-600-normal.woff2", "nunito-latin-800-normal.woff2", "pixelify-sans-latin-500-normal.woff2", "pixelify-sans-latin-700-normal.woff2", "three.min.js"];
addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'})))).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('kampung-')&&x!=V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
addEventListener('fetch',e=>{const r=e.request;if(r.method!='GET'||/\/(api\/|statistik)|\.mp3$/.test(new URL(r.url).pathname)||new URL(r.url).origin!=location.origin)return;
 e.respondWith(fetch(r).then(q=>{if(q.ok){const c=q.clone();caches.open(V).then(x=>x.put(r,c))}return q}).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||(r.mode=='navigate'?caches.match('./'):Response.error()))))});
