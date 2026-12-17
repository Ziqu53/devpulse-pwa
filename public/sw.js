/* DevPulse Service Worker — Cache-First / Network-First / Stale-While-Revalidate.
 * SW лежит в корне public/, поэтому его scope — весь сайт "/".
 * Меняйте CACHE_VERSION при обновлении App Shell: activate удалит старые кэши.
 */
const CACHE_VERSION = "v2";
const STATIC_CACHE = `static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `runtime-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";

const APP_SHELL = [
  "/",
  "/index.html",
  "/offline.html",
  "/styles.css",
  "/stack.svg",
  "/app.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

// install: атомарно прекэшируем App Shell. Ошибка любого URL отменит установку.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
    console.log(`[SW ${CACHE_VERSION}] install: App Shell (${APP_SHELL.length}) сохранён в ${STATIC_CACHE}`);
  })());
});

// activate: удаляем все кэши, которых нет в allowedCaches, затем сразу управляем открытыми вкладками.
self.addEventListener("activate", (event) => {
  const allowedCaches = [STATIC_CACHE, RUNTIME_CACHE];
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const removed = keys.filter((key) => !allowedCaches.includes(key));
    await Promise.all(removed.map((key) => caches.delete(key)));
    await self.clients.claim();
    console.log(`[SW ${CACHE_VERSION}] activate: удалено старых кэшей ${removed.length}; активны ${allowedCaches.join(", ")}`);
  })());
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function offlineNewsResponse() {
  return jsonResponse({ offline: true, items: [] }, 503);
}

function offlineTipsResponse() {
  return jsonResponse({ offline: true, items: [] }, 503);
}

async function networkFirstNews(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse.ok) await cache.put(request, networkResponse.clone());
    return networkResponse;
  } catch {
    const cached = await cache.match(request);
    return cached || offlineNewsResponse();
  }
}

/**
 * SWR: отдаём cached немедленно; фоновый fetch стартует сразу и удерживается event.waitUntil.
 * Свежий ответ (только response.ok) сохраняется клоном для следующего открытия.
 */
function staleWhileRevalidateTips(event) {
  const request = event.request;
  const networkPromise = fetch(request).then(async (response) => {
    if (response.ok) {
      try {
        const cache = await caches.open(RUNTIME_CACHE);
        await cache.put(request, response.clone());
      } catch (error) {
        console.warn("[SW] SWR: не удалось обновить runtime-кэш", error.message);
      }
    }
    return response;
  }).catch(() => null);
  event.waitUntil(networkPromise);
  return (async () => {
    const cache = await caches.open(RUNTIME_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const fresh = await networkPromise;
    return fresh || offlineTipsResponse();
  })();
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return new Response("Ресурс недоступен в офлайн-режиме", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function navigationNetworkFirst(request) {
  try {
    const networkResponse = await fetch(request);
    if (networkResponse.status >= 500) throw new Error(`HTTP ${networkResponse.status}`);
    return networkResponse;
  } catch {
    const cachedPage = await caches.match(request);
    if (cachedPage) return cachedPage;
    const offlinePage = await caches.match(OFFLINE_URL);
    if (offlinePage) return offlinePage;
    return new Response("Вы офлайн, а резервная страница не найдена.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // Cache API хранит только GET; POST/PUT/DELETE и чужие схемы (chrome-extension:// и т.п.) не перехватываем.
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Скрипт самого SW браузер обновляет самостоятельно, его в Cache API не кладём.
  if (url.pathname === "/sw.js") return;

  if (url.pathname.startsWith("/api/news")) {
    event.respondWith(networkFirstNews(request));
    return;
  }
  if (url.pathname.startsWith("/api/tips")) {
    event.respondWith(staleWhileRevalidateTips(event));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(navigationNetworkFirst(request));
    return;
  }
  // Всё остальное своё статическое (CSS, JS, иконки, manifest, шрифты) — Cache-First.
  event.respondWith(cacheFirst(request));
});
