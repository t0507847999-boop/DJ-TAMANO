// Only opt-in, public static files. Never store authenticated pages, API or PDF responses.
const shell='music-shell-v2';
const assets=['music-offline.html','music-offline.mjs','music-live.mjs','music-model.mjs','music.css','admin.css']
  .map(name=>new URL('/admin/'+name,self.location.origin).href);
const isShell=name=>/^music-shell-v[0-9]+$/.test(name);
async function upgradeShell(){
  const keys=await caches.keys();
  if(!keys.some(isShell))return;
  const cache=await caches.open(shell);
  await cache.addAll(assets.map(url=>new Request(url,{cache:'no-store'})));
  await Promise.all(keys.filter(k=>isShell(k)&&k!==shell).map(k=>caches.delete(k)));
}
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([
  self.clients.claim(),upgradeShell().catch(()=>{}) // Preserve the last complete copy if interrupted.
])));
async function cached(url){
  const keys=(await caches.keys()).filter(isShell);
  for(const name of [shell,...keys.filter(k=>k!==shell)]){
    if(!keys.includes(name))continue;
    const hit=await caches.match(url,{cacheName:name});
    if(hit)return hit;
  }
}
self.addEventListener('fetch', event => {
  const {request}=event;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  if(assets.includes(url.href)){
    event.respondWith(fetch(request,{cache:'no-store'}).catch(async()=>await cached(url.href)||Response.error()));
    return;
  }
  if(request.mode!=='navigate'||!url.pathname.startsWith('/admin/')||url.pathname.startsWith('/admin/api/'))return;
  event.respondWith(fetch(request,{cache:'no-store'}).catch(async()=>{
    if(url.pathname==='/admin/'&&await cached(assets[0]))return Response.redirect(assets[0]);
    return new Response(
    '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>אין חיבור</title><h1>אין חיבור ל־DJ TAMANO CRM</h1><p>התחברו לאינטרנט וטענו את המסך מחדש.</p></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  );
  }));
});

const pushContractId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
self.addEventListener('push', event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if(pushContractId.test(payload?.music || '')){
    event.waitUntil(self.registration.showNotification(payload.due?'לו״ז מוזיקלי דורש השלמה':'בקשה מוזיקלית חדשה לאישור',{
      tag:'music:'+payload.music,icon:'/admin/icon-192.png',data:{music:payload.music}
    }));
    return;
  }
  if(pushContractId.test(payload?.review||'')){
    const due=payload.kind==='due';
    event.waitUntil(self.registration.showNotification(due?'תזכורת לשליחת בקשת המלצה':'התקבלה המלצה חדשה',{
      tag:'review:'+payload.kind+payload.review,icon:'/admin/icon-192.png',
      data:{review:payload.review,due}
    }));
    return;
  }
  if (pushContractId.test(payload?.quoteId || '')) {
    event.waitUntil(self.registration.showNotification('הצעת המחיר אושרה!', {
      body: 'הלקוח אישר את הצעת המחיר. אפשר להמיר אותה לחוזה.',
      icon: '/admin/icon-192.png', tag: 'quote:' + payload.quoteId, data: { quoteId: payload.quoteId },
    }));
    return;
  }
  if (!pushContractId.test(payload?.contractId || '') || !Number.isSafeInteger(payload.version) ||
      payload.version < 1) return;
  event.waitUntil(self.registration.showNotification('התקבל חוזה חתום!', {
    body: 'הלקוח חתם על החוזה. החוזה ממתין לחתימה שלך.',
    icon: '/admin/icon-192.png', tag: 'signature:' + payload.contractId + ':' + payload.version,
    data: { contractId: payload.contractId },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const r=event.notification.data;
  if(pushContractId.test(r?.music||'')){
    event.waitUntil(self.clients.openWindow('/admin/#music/'+r.music));
    return;
  }
  if(pushContractId.test(r?.review||'')){
    event.waitUntil(self.clients.openWindow('/admin/#'+(r.due?'events/'+r.review:'reviews')));
    return;
  }
  const quoteId = event.notification.data?.quoteId;
  if (pushContractId.test(quoteId || '')) {
    event.waitUntil(self.clients.openWindow('/admin/?quote=' + encodeURIComponent(quoteId)));
    return;
  }
  const id = event.notification.data?.contractId;
  if (!pushContractId.test(id || '')) return;
  const path = '/admin/sign/?contract=' + encodeURIComponent(id);
  event.waitUntil(self.clients.openWindow(path));
});
