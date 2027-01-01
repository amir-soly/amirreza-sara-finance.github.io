/* Versioned app-only offline shell; never cache personal API requests. */
const CACHE_NAME = 'amirreza-sara-finance-v31';
const PREFIX = 'amirreza-sara-finance-';
const ASSETS = ['./','./index.html','./finance-core.js','./finance-sync.js','./planning.js','./receipts.js','./advanced.js','./bank-sms.js','./bank-ledger.js','./bank-assistant.js','./apple-bank.js','./native-bank-sms.js','./onboarding.css','./assistant.css','./fonts/shabnam-regular.woff2','./fonts/shabnam-medium.woff2','./fonts/shabnam-bold.woff2','./fonts/estedad-arabic.woff2','./fonts/estedad-latin.woff2','./manifest.json','./hamro.svg','./launcher-180.png?v=13','./launcher-192.png?v=13','./launcher-512.png?v=13','./launcher-180.png','./launcher-192.png','./launcher-512.png'];
const allowed = new Set(ASSETS.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
  const navigation=request.mode==='navigate';
  if(!navigation&&!allowed.has(url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    try{
      const response=await fetch(request);
      if(response.ok&&response.type==='basic'&&allowed.has(url.href))await cache.put(request,response.clone());
      return response;
    }catch(e){
      return (await cache.match(request))||(navigation?await cache.match(new URL('./index.html',self.registration.scope).href):null)||Response.error();
    }
  })());
});
