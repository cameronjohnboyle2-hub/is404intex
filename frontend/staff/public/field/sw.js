const CACHE_NAME = "srnc-field-shell-v2";
const FIELD_SCOPE = "/staff/field/";
const STAFF_ASSETS_PREFIX = "/staff/assets/";

function isFieldNavigation(pathname) {
  return pathname === "/staff/field" || pathname.startsWith(FIELD_SCOPE);
}

function isFieldShellAsset(pathname) {
  return pathname.startsWith(FIELD_SCOPE) || pathname.startsWith(STAFF_ASSETS_PREFIX);
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.add(FIELD_SCOPE)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("srnc-field-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "CACHE_FIELD_ASSETS" || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = event.data.urls.filter((url) => {
      const parsed = new URL(url, self.location.origin);
      return parsed.origin === self.location.origin && isFieldShellAsset(parsed.pathname);
    });
    await Promise.all(urls.map(async (url) => {
      try {
        const request = new Request(url, { credentials: "same-origin" });
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
      } catch { /* Keep the cached field shell usable when an asset is unavailable. */ }
    }));
    if (event.source && typeof event.source.postMessage === "function") {
      event.source.postMessage({ type: "CACHE_FIELD_ASSETS_ACK", ok: true, count: urls.length });
    }
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    if (!isFieldNavigation(url.pathname)) return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(FIELD_SCOPE, response.clone());
        return response;
      } catch {
        return (await cache.match(FIELD_SCOPE)) || Response.error();
      }
    })());
    return;
  }

  if (!isFieldShellAsset(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
