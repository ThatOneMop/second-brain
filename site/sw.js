// v0.2 ran the app at this address with a service worker. The app now lives at ./app/ —
// this worker removes the old cache, unregisters itself and reloads open pages.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  await caches.delete('sb-v0.2.0');
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
})()));
