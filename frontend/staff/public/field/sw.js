const CACHE_NAME = "srnc-field-shell-v2";
const FIELD_SCOPE = "/staff/field/";
const STAFF_ASSETS_PREFIX = "/staff/assets/";

function isFieldNavigation(pathname) {
  return pathname === "/staff/field" || pathname.startsWith(FIELD_SCOPE);
}

function isFieldShellAsset(pathname) {
  return pathname.startsWith(FIELD_SCOPE) || pathname.startsWith(STAFF_ASSETS_PREFIX);
}

// IS 403: Cache only same-origin shell documents and static assets, never auth redirects or error HTML.
function isCacheableShellResponse(response, requestUrl, navigation = false) {
  if (!response?.ok || response.redirected) return false;
  const requested = new URL(requestUrl, self.location.origin);
  const finalUrl = new URL(response.url || requested.href, self.location.origin);
  if (finalUrl.origin !== self.location.origin || finalUrl.pathname === "/staff/sign-in") return false;
  const contentType = response.headers.get("Content-Type") || "";
  if (/\bno-store\b/i.test(response.headers.get("Cache-Control") || "")) return false;
  if (navigation || requested.pathname === FIELD_SCOPE || requested.pathname === `${FIELD_SCOPE}capture/`) {
    return requested.pathname.startsWith(FIELD_SCOPE) && finalUrl.pathname.startsWith(FIELD_SCOPE) && /text\/html/i.test(contentType);
  }
  return /\.(?:js|css|woff2?|ttf|svg|webmanifest|png|jpe?g|webp|ico)$/i.test(requested.pathname)
    && !/text\/html/i.test(contentType);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const request = new Request(FIELD_SCOPE, { credentials: "same-origin", redirect: "error" });
      const response = await fetch(request);
      if (isCacheableShellResponse(response, request.url, true)) await cache.put(FIELD_SCOPE, response.clone());
    } catch { /* Keep install safe when sign-in or an error page replaces the field shell. */ }
  })());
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
        const request = new Request(url, { credentials: "same-origin", redirect: "error" });
        const response = await fetch(request);
        if (isCacheableShellResponse(response, request.url, false)) await cache.put(request, response.clone());
      } catch { /* Keep the cached field shell usable when an asset is unavailable. */ }
    }));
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
        if (isCacheableShellResponse(response, request.url, true)) await cache.put(FIELD_SCOPE, response.clone());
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
      if (isCacheableShellResponse(response, request.url, false)) await cache.put(request, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
