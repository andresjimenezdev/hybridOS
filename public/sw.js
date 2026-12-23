const ICONS = "hybridos-shell-v1";
const ASSETS = "hybridos-assets-v1";
const PAGES = "hybridos-pages-v1";
const SHELL = ["/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];
const SLOW_MS = 8000;
const MAX_ASSETS = 300;
const WORKOUT = /^\/entrenar\/fuerza\/[0-9a-f-]{36}$/;
const keeps = (path) => path === "/hoy" || path === "/entrenar" || WORKOUT.test(path);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(ICONS).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => ![ICONS, ASSETS, PAGES].includes(key)).map((key) => caches.delete(key)))));
  self.clients.claim();
});

async function asset(request) {
  const cache = await caches.open(ASSETS);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

/** Saves a page with the files it needs, so it also opens after a new version is published. */
async function storePage(path, response) {
  const html = await response.text();
  const files = [...new Set(html.match(/static\/(?:chunks|css|media)\/[^"'\\\s<>?]+\.(?:js|css|woff2)/g) || [])].map((file) => `/_next/${file}`);
  await Promise.all(files.map((file) => asset(new Request(file)).catch(() => undefined)));
  const pages = await caches.open(PAGES);
  if (WORKOUT.test(path)) {
    const old = (await pages.keys()).filter((request) => { const other = new URL(request.url).pathname; return WORKOUT.test(other) && other !== path; });
    await Promise.all(old.map((request) => pages.delete(request)));
  }
  await pages.put(path, new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "x-saved-at": new Date().toISOString() } }));
  const assets = await caches.open(ASSETS);
  const stored = await assets.keys();
  await Promise.all(stored.slice(0, Math.max(0, stored.length - MAX_ASSETS)).map((request) => assets.delete(request)));
}

async function savedPage(path) {
  const saved = await (await caches.open(PAGES)).match(path);
  if (!saved) return null;
  // The page reads this to say that it is a copy.
  const html = (await saved.text()).replace("<html", `<html data-copy="${saved.headers.get("x-saved-at")}"`);
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

const noCopy = () => new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Sin conexión</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:12px;padding:24px;background:#000;color:#fff;font:17px/1.5 system-ui;text-align:center"><h1 style="margin:0;font-size:26px;font-weight:500">Sin conexión</h1><p style="margin:0;color:#a0a0a0">Esta pantalla necesita internet.<br>Tu entreno de hoy sí se puede abrir.</p><a href="/hoy" style="margin-top:12px;padding:16px;border-radius:18px;background:#fff;color:#000;text-decoration:none">Ir a Hoy</a></body></html>`, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });

async function page(event, url) {
  const network = fetch(event.request).then((response) => {
    if (response.ok && !url.search && keeps(url.pathname)) event.waitUntil(storePage(url.pathname, response.clone()).catch(() => undefined));
    return response;
  });
  const hasCopy = Boolean(await (await caches.open(PAGES)).match(url.pathname));
  try {
    // Barely any signal is as bad as none, but only when there is something to show.
    return await (hasCopy ? Promise.race([network, new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), SLOW_MS))]) : network);
  } catch {
    network.catch(() => undefined);
    return await savedPage(url.pathname) || noCopy();
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (event.request.mode === "navigate") event.respondWith(page(event, url));
  else if (url.pathname.startsWith("/_next/static/")) event.respondWith(asset(event.request));
  else if (SHELL.includes(url.pathname)) event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "clear") event.waitUntil(caches.delete(PAGES));
  if (event.data?.type === "keep") {
    event.waitUntil(Promise.all(event.data.paths.filter(keeps).map(async (path) => {
      const response = await fetch(path, { headers: { accept: "text/html" } });
      // A redirect is the sign-in page, never the one that was asked for.
      if (response.ok && !response.redirected) await storePage(path, response);
    })).catch(() => undefined));
  }
});

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(data.title || "HybridOS", { body: data.body, icon: "/icon-192.png", tag: data.tag, data: { path: data.path || "/hoy" } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => windows.length ? windows[0].focus() : self.clients.openWindow(event.notification.data.path)));
});
