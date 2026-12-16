const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { app } = require("../server.js");

const PUBLIC = path.join(__dirname, "..", "public");

test("manifest: standalone, start_url, scope и две настоящие PNG-иконки 192/512", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC, "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.name, "DevPulse — Технический дайджест");
  assert.equal(manifest.short_name, "DevPulse");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.theme_color, "#163c32");
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ["192x192", "512x512"]);
  for (const icon of manifest.icons) {
    const png = fs.readFileSync(path.join(PUBLIC, icon.src));
    const [width, height] = icon.sizes.split("x").map(Number);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), height);
    assert.equal(icon.type, "image/png");
  }
});

test("index.html и offline.html: manifest, meta theme-color, регистрация и резервная страница", () => {
  const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<meta name="theme-color" content="#163c32">/);
  assert.match(html, /<script src="\/app\.js" defer><\/script>/);
  assert.match(html, /id="networkStatus"/);
  assert.match(html, /id="installBtn"[^>]*hidden/);
  const offline = fs.readFileSync(path.join(PUBLIC, "offline.html"), "utf8");
  assert.match(offline, /Попробовать снова/);
  assert.match(offline, /href="\/"/);
  assert.match(offline, /location\.reload\(\)/);
});

test("app.js: beforeinstallprompt.preventDefault и prompt/userChoice/appinstalled; onLine/online/offline", () => {
  const js = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.match(js, /addEventListener\("beforeinstallprompt"/);
  assert.match(js, /event\.preventDefault\(\)/);
  assert.match(js, /\.prompt\(\)/);
  assert.match(js, /userChoice/);
  assert.match(js, /addEventListener\("appinstalled"/);
  assert.match(js, /navigator\.onLine/);
  assert.match(js, /addEventListener\("online"/);
  assert.match(js, /addEventListener\("offline"/);
  assert.match(js, /navigator\.serviceWorker\.register\("\/sw\.js"/);
  assert.doesNotMatch(js, /innerHTML\s*=/);
  assert.match(js, /\/api\/news/);
  assert.match(js, /\/api\/tips/);
});

test("sw.js: версия v2, App Shell, три стратегии, clone(), response.ok, activate cleanup, waitUntil", () => {
  const sw = fs.readFileSync(path.join(PUBLIC, "sw.js"), "utf8");
  assert.match(sw, /const CACHE_VERSION = "v2";/);
  for (const shell of ["/", "/index.html", "/offline.html", "/styles.css", "/app.js", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"]) {
    assert.ok(sw.includes(`"${shell}"`), shell);
  }
  assert.match(sw, /addEventListener\("install"/);
  assert.match(sw, /cache\.addAll\(APP_SHELL\)/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /addEventListener\("activate"/);
  assert.match(sw, /caches\.keys\(\)/);
  assert.match(sw, /caches\.delete\(key\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /request\.method !== "GET"/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /request\.mode === "navigate"/);
  assert.match(sw, /caches\.match\(OFFLINE_URL\)/);
  assert.match(sw, /async function networkFirstNews/);
  assert.match(sw, /function staleWhileRevalidateTips\(event\)/);
  assert.match(sw, /event\.waitUntil\(networkPromise\)/);
  assert.match(sw, /async function cacheFirst/);
  assert.match(sw, /networkResponse\.ok/);
  assert.match(sw, /response\.ok/);
  assert.match(sw, /response\.clone\(\)/);
  assert.match(sw, /status: 503/);
  assert.match(sw, /offline: true, items: \[\]/);
});

test("Express: /api/news — 7 свежих объектов, /api/tips — 5 объектов с задержкой ≥600 мс", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const n1 = await (await fetch(`${base}/api/news`)).json();
  assert.equal(n1.items.length, 7);
  assert.ok(n1.items.every((item) => item.id && item.title && item.category && item.summary));
  assert.ok(Math.abs(Date.now() - Date.parse(n1.serverTime)) < 3000);
  const n2 = await (await fetch(`${base}/api/news`)).json();
  assert.notEqual(n2.serverTime, n1.serverTime, "каждый ответ news получает новое серверное время");

  const started = Date.now();
  const tipsResponse = await fetch(`${base}/api/tips`);
  const tips = await tipsResponse.json();
  const elapsed = Date.now() - started;
  assert.equal(tips.items.length, 5);
  assert.ok(tips.items.every((item) => item.id && item.title && item.text && item.tag));
  assert.ok(Math.abs(Date.now() - Date.parse(tips.updatedAt)) < 3000);
  assert.ok(elapsed >= 600, `tips задержка ${elapsed} мс`);
  assert.equal(tipsResponse.headers.get("cache-control"), "no-store");

  assert.equal((await fetch(`${base}/unknown-page`)).status, 404);
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /DevPulse/);
  const sw = await fetch(`${base}/sw.js`);
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get("cache-control"), /no-cache/);
});
