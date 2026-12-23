const APP_CACHE = "hyper-altahara-shell-v1";
self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("hyper-altahara-") && key !== APP_CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
// Network-first: the installed app always requests the current storefront,
// so website updates appear without waiting for a cached app bundle.
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }));
});
