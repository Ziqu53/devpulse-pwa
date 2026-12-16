const express = require("express");
const path = require("node:path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const TIPS_DELAY_MS = 750;

app.disable("x-powered-by");
app.set("etag", false);

// /api/news — свежая лента. Network-First в Service Worker кладёт успешный ответ в runtime-кэш.
const news = [
  { id: 1, title: "Service Worker уже давно не просто прокси", category: "Архитектура", summary: "Разбираем жизненный цикл install → activate → fetch и объясняем, почему fetch-обработчик должен быть быстрым, а тяжёлая работа ждёт в event.waitUntil." },
  { id: 2, title: "Cache Storage: что именно вы кэшируете", category: "Практика", summary: "Request и Response — ключ и значение. Клонируйте поток ответа перед записью и никогда не сохраняйте 404 или 500: response.ok — обязательная проверка." },
  { id: 3, title: "Stale-While-Revalidate в интерфейсе", category: "UX", summary: "Кэш отдаёт данные мгновенно, пока в фоне идёт запрос. Пользователь видит ответ сразу, а свежесть догоняет его на следующем открытии." },
  { id: 4, title: "Network-First для новостей и HTML-навигации", category: "Стратегии", summary: "Сеть — лучший источник свежести, пока она доступна. При обрыве включается последний удачный снимок из runtime-кэша." },
  { id: 5, title: "Cache-First и дисциплина версий", category: "Производительность", summary: "App Shell отвечает за мгновенный старт. Меняете CSS или JS — меняете CACHE_VERSION; activate удаляет старые имена кэшей." },
  { id: 6, title: "Offline-страница без иллюзий", category: "Надёжность", summary: "Неизвестный маршрут без сети не должен показывать ошибку браузера. Закэшированный offline.html объясняет ситуацию и предлагает повторить попытку." },
  { id: 7, title: "Манифест: от вкладки к установленному окну", category: "PWA", summary: "Имя, иконки 192 и 512, start_url и display: standalone — основа. beforeinstallprompt позволяет показать собственную кнопку установки." },
];

// /api/tips — справочник. SWR: сначала кэш, фоновое обновление раз в открытие. Задержка 750 мс делает разницу заметной.
const tips = [
  { id: "t1", tag: "SW", title: "Клонируйте ответ", text: "Перед cache.put() передавайте response.clone(), а оригинал возвращайте странице." },
  { id: "t2", tag: "CACHE", title: "Проверяйте .ok", text: "Кэшируйте только успешные ответы 2xx — иначе ошибка сервера останется с пользователем надолго." },
  { id: "t3", tag: "LIFECYCLE", title: "Ждите установку", text: "event.waitUntil() удерживает жизненный цикл, пока App Shell и фоновый fetch действительно не завершатся." },
  { id: "t4", tag: "SCOPE", title: "Файл — в корень", text: "/sw.js контролирует весь сайт, а /assets/js/sw.js — только /assets/js/." },
  { id: "t5", tag: "FETCH", title: "Фильтруйте запросы", text: "Только GET и только свой origin: Cache API не предназначен для POST и chrome-extension://." },
];

app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.get("/api/news", (_req, res) => {
  res.json({ items: news, serverTime: new Date().toISOString() });
});

app.get("/api/tips", (_req, res) => {
  setTimeout(() => {
    if (res.writableEnded || res.destroyed) return;
    res.json({ items: tips, updatedAt: new Date().toISOString() });
  }, TIPS_DELAY_MS);
});

const staticOptions = {
  dotfiles: "ignore",
  setHeaders(res, filePath) {
    if (filePath.endsWith("sw.js") || filePath.endsWith("manifest.webmanifest") || filePath.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-cache");
    }
    if (filePath.endsWith("sw.js")) res.setHeader("Service-Worker-Allowed", "/");
  },
};

app.use(express.static(PUBLIC_DIR, staticOptions));

app.use((req, res) => {
  res.status(404).type("text/plain; charset=utf-8").send("404 · Такой страницы нет. Вернитесь на главную: /");
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`DevPulse PWA: http://localhost:${PORT}`);
    console.log(`API: http://localhost:${PORT}/api/news и /api/tips (задержка ${TIPS_DELAY_MS} мс)`);
  });
}

module.exports = { app, PORT, TIPS_DELAY_MS, news, tips };
