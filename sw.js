// Change VERSION with every release so installed copies pick up the new files.
const VERSION = 'v44';
const FILES = ['./', 'index.html', 'signin.html', 'privacy.html', 'app.css', 'manifest.webmanifest', 'fonts/gabarito.woff2', 'menu/tabs.js', 'menu/mona-sans.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/ui.js', 'js/store.js', 'js/model.js', 'js/diagram.js', 'js/light.js', 'js/gear.js', 'js/exposure.js', 'js/pdf.js', 'js/release.js', 'js/sortable.js',
  'js/home.js', 'js/update.js', 'js/xvideo.js', 'js/drive.js', 'js/config.js', 'js/signin.js', 'js/plan.js', 'js/shot.js', 'js/edit.js', 'js/library.js',
  'js/records.js', 'js/form.js', 'js/join.js', 'js/post.js', 'js/guest.js', 'js/links.js', 'js/keeper.js', 'js/private.js', 'js/vault.js', 'js/footage.js', 'js/videos.js',
  'js/photos.js', 'js/refs.js', 'js/heic.js',
  'js/formparts.js', 'js/formedit.js', 'js/crypt.js', 'js/locker.js', 'js/lockscreen.js', 'js/idcard.js', 'js/scan.js', 'lib/zxing/reader.js', 'lib/zxing/zxing_reader.wasm',
  'lib/noble/argon2.js', 'lib/noble/blake2.js', 'lib/noble/_blake.js', 'lib/noble/_md.js', 'lib/noble/_u64.js', 'lib/noble/utils.js', 'lib/noble/sha2.js'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request.mode !== 'navigate' ? e.request : url.pathname.match(/\/((?:signin|privacy)\.html)$/)?.[1] || 'index.html', { ignoreSearch: true });
    if (hit) return hit;
    const got = await fetch(e.request);
    // The large photo reader is only kept on devices that need it.
    if (got.ok && url.pathname.endsWith('/lib/libheif.js')) cache.put(e.request, got.clone());
    return got;
  })());
});
