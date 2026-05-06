/* CineWatch Service Worker — minimal, iOS 16 safe */
const VERSION = "cinewatch-v1";
const STATIC_CACHE = `${VERSION}-static`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
const MAX_RUNTIME_ENTRIES = 60;

const PRECACHE = ["/", "/manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(STATIC_CACHE);
        await cache.addAll(PRECACHE);
      } catch (_) {}
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((n) => n !== STATIC_CACHE && n !== RUNTIME_CACHE)
            .map((n) => caches.delete(n)),
        );
      } catch (_) {}
      await self.clients.claim();
    })(),
  );
});

async function trimCache(name, max) {
  try {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    if (keys.length > max) {
      await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
    }
  } catch (_) {}
}

function isStaticAsset(url) {
  return /\.(?:css|js|mjs|woff2?|ttf|otf|svg|png|jpg|jpeg|webp|ico|gif)$/i.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // HTML navigations: network-first, fall back to cached shell
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(STATIC_CACHE);
          cache.put("/", fresh.clone()).catch(() => {});
          return fresh;
        } catch (_) {
          const cache = await caches.open(STATIC_CACHE);
          return (await cache.match("/")) || Response.error();
        }
      })(),
    );
    return;
  }

  // Static assets: cache-first
  if (isStaticAsset(url)) {
    event.respondWith(
      (async () => {
        try {
          const cache = await caches.open(STATIC_CACHE);
          const cached = await cache.match(req);
          if (cached) return cached;
          const fresh = await fetch(req);
          if (fresh.ok) cache.put(req, fresh.clone()).catch(() => {});
          return fresh;
        } catch (_) {
          const cache = await caches.open(STATIC_CACHE);
          return (await cache.match(req)) || Response.error();
        }
      })(),
    );
    return;
  }

  // Everything else (APIs/dynamic): network-first, do not persist long-term
  event.respondWith(
    (async () => {
      try {
        const fresh = await fetch(req);
        if (fresh.ok) {
          const cache = await caches.open(RUNTIME_CACHE);
          cache.put(req, fresh.clone()).catch(() => {});
          trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES);
        }
        return fresh;
      } catch (_) {
        const cache = await caches.open(RUNTIME_CACHE);
        const cached = await cache.match(req);
        return cached || Response.error();
      }
    })(),
  );
});
