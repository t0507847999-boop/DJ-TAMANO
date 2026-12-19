// Offline opt-in caches only static music assets. No API responses are cached.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if(request.method==='GET' && url.origin===self.location.origin &&
    /^\/admin\/(music-offline\.html|music-(offline|live|model)\.mjs|music\.css|admin\.css)$/.test(url.pathname)){
    event.respondWith(fetch(request).catch(async()=>await caches.match(request)||Response.error()));
    return;
  }
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== self.location.origin ||
      !url.pathname.startsWith('/admin/') || url.pathname.startsWith('/admin/api/')) return;
  event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => new Response(
    '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>אין חיבור</title><h1>אין חיבור ל־DJ TAMANO CRM</h1><p>התחברו לאינטרנט וטענו את המסך מחדש.</p></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )));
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
