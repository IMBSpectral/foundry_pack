// Private workspace: never cache authenticated pages or operational data.
const CACHE_PREFIX = "heat-production-" + self.registration.scope + "-";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith(CACHE_PREFIX)).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch", () => {});
