// Bump CACHE_NAME whenever this file's caching rules change: activation deletes
// every other cache, so visitors stop being served pages from an old deploy.
const CACHE_NAME = "gca-shell-v2";
const APP_SHELL = ["/", "/login", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

function saveCopy(request, response) {
  if (response.ok) {
    const clone = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api")) return;

  // Build-hashed files never change under the same URL, so cache-first is safe.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((r) => saveCopy(request, r))));
    return;
  }

  // Pages, RSC payloads and unhashed public files (e.g. the audio worklet):
  // always the latest deploy; the cached copy is only an offline fallback.
  event.respondWith(
    fetch(request)
      .then((response) => saveCopy(request, response))
      .catch(() => caches.match(request).then((cached) => cached || caches.match("/"))),
  );
});
