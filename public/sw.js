// Orbit service worker — scope-relative (basePath-safe).
// HTML/navigations: network-first and revalidated (online always serves the
// latest build, falls back to cache when offline). Hashed assets and the
// versioned icon sprite: stale-while-revalidate.
const CACHE = "orbit-v3";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

function isNavigation(req) {
  return req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return;

  // Navigations: always try the network first so a fresh deploy shows up
  // immediately; cache the result and fall back to it when offline.
  if (isNavigation(req)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          // Revalidate with the server every time (GitHub Pages sends max-age=600,
          // which would otherwise hide a fresh deploy for up to ten minutes).
          const res = await fetch(req.url, { cache: "no-cache", credentials: "same-origin" });
          if (res && res.status === 200) cache.put(req, res.clone());
          return res;
        } catch {
          return (await cache.match(req)) || (await cache.match("./")) || Response.error();
        }
      })(),
    );
    return;
  }

  // Other same-origin GETs (hashed JS/CSS/images): stale-while-revalidate.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })(),
  );
});

// Reminder notifications (shown by the page via registration.showNotification):
// a tap focuses an open Orbit window or opens one, on the route in data.route.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = (event.notification.data && event.notification.data.route) || "/vandaag";
  const target = new URL(`./#${route}`, self.registration.scope).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (w.url.startsWith(self.registration.scope)) {
          await w.focus();
          w.postMessage({ type: "orbit:navigate", route });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
