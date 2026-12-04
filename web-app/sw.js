// Offline support: serve the app from cache, refresh it in the background; never touches other sites (AI calls).
const VERSION = 'sb-v0.9.0';
const MODEL = 'sb-model-potion-base-8M-v1';   // the smart-search model (7.6 MB) is kept across app updates
const SHELL = ['./', 'index.html', 'app.css', 'themes.css', 'ds.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/theme.js', 'js/config.js', 'js/licence.js', 'js/vault.js', 'js/db.js', 'js/search.js', 'js/text.js', 'js/brain.js', 'js/briefing.js',
  'js/importers.js', 'js/import-worker.js', 'js/stream.js', 'js/embed.js', 'js/dates.js', 'js/cos.js', 'js/zip.js', 'js/secrets.js', 'js/areas.js', 'js/howto.js', 'js/assistant.js', 'js/clone.js', 'js/clone-ui.js', 'js/mail-parse.js', 'js/mail-sort.js', 'js/mail-tools.js', 'js/mail-connect.js', 'js/mail-ui.js', 'js/icons.js', 'js/themes.js', 'js/snooze.js', 'js/palette.js', 'js/markdown.js', 'js/chats.js', 'js/chatcards.js', 'js/send.js', 'js/compose-ui.js', 'js/google-auth.js', 'js/oauth-return.js', 'oauth.html', 'examples/example-backup.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== MODEL).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/__sb')) return;
  if (u.pathname.includes('/models/')) {   // model files never change (new model = new folder): cache first, forever
    e.respondWith(caches.open(MODEL).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit || Response.error());
    return hit || net;
  })));
});
