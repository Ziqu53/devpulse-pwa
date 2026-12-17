# Отчёт по практической работе №4.6

**Тема:** PWA, веб-манифест, Service Worker и стратегии кэширования  
**Проект:** DevPulse · **Исходный запуск:** Microsoft Edge 159 (Chromium), 16–17.12.2026

DevPulse объединяет новости и шпаргалки для разработчиков. В обновлённом дайджесте можно искать материалы, сохранять статьи в локальные закладки и читать их без сети после первой загрузки. Кнопка «О кэше» объясняет, как приложение выбирает между тремя стратегиями кэширования.

**Стек:** Node.js 24, Express 5.3, чистые HTML/CSS/JS на клиенте. Сборка не требуется.

## Запуск

```powershell
npm install
npm start          # http://localhost:3000
# npm run dev       # nodemon
npm test           # тесты запускаются в отдельном терминале
```

Открыть `http://localhost:3000` в Chrome/Edge. Для проверки кэшей: DevTools → Application → Manifest / Service workers / Хранилище кэша. Офлайн: DevTools → Сеть → «Нет в сети» (Offline), затем F5. Не открывайте через `file://`: Service Worker работает только на HTTPS или `localhost`.

## Структура

```text
./
├── server.js                 # Express: public/, GET /api/news, GET /api/tips
├── package.json, package-lock.json
├── public/
│   ├── index.html            # дайджест, поиск, закладки, статус сети и SW
│   ├── offline.html          # автономная резервная страница
│   ├── manifest.webmanifest  # name, standalone, theme, icons 192/512
│   ├── sw.js                 # Service Worker строго в корне public/, scope "/"
│   ├── styles.css            # адаптивный интерфейс, без внешних шрифтов/CDN
│   ├── app.js                # загрузка данных, SW, закладки, установка
│   ├── stack.svg             # иллюстрация в составе App Shell
│   └── icons/icon-192.png, icon-512.png  # настоящие PNG соответствующего размера
├── tests/lab.test.js         # node:test — 5 тестов
└── docs/
    ├── screenshots/          # 01–04 — исходная версия, 05–08 — обновлённая
    ├── logs/                 # unit-tests.txt, browser-e2e.txt
    └── REPORT.md / REPORT.pdf
```

`node_modules/` в репозиторий не входит (`.gitignore`), восстанавливается `npm install`; `package-lock.json` зафиксирован.

## Часть 1. Сервер и manifest

`server.js`:
- `express.static(public/)`, для `sw.js`, `manifest.webmanifest`, HTML — `Cache-Control: no-cache`; для `sw.js` также `Service-Worker-Allowed: /`.
- **`GET /api/news`** → `{ items: [7 объектов {id,title,category,summary}], serverTime: new Date().toISOString() }`, ответ без задержки, `Cache-Control: no-store`.
- **`GET /api/tips`** → через `setTimeout(…, 750)` → `{ items: [5 объектов {id,tag,title,text}], updatedAt: new Date().toISOString() }`, `Cache-Control: no-store`. Задержка 750 мс нужна, чтобы отличить SWR-кэш (мгновенно) от сетевого ответа.
- Неизвестный маршрут без SW → 404; в офлайне его перехватывает SW и отдаёт `offline.html`.

`public/manifest.webmanifest`: `id:"/"`, `name:"DevPulse — Технический дайджест"`, `short_name:"DevPulse"`, `description`, `lang:"ru"`, `start_url:"/"`, `scope:"/"`, `display:"standalone"`, `background_color:"#f4f0e6"`, `theme_color:"#163c32"`, `categories`. Иконки: `/icons/icon-192.png` `192x192`, `/icons/icon-512.png` `512x512`, `type:image/png`, `purpose:"any"`; на обеих иконках обновлённой версии изображена оранжевая молния на зелёном фоне. В `index.html`: `<link rel="manifest" href="/manifest.webmanifest">`, `<meta name="theme-color" content="#163c32">`, favicon/apple-touch-icon.

**Установка приложения.** `app.js` в начале запускает `bindInstallPrompt()`: `window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); state.installPrompt = event; installBtn.hidden = false; … })`. Собственная кнопка установки появляется в шапке. При исходной проверке Edge отправил событие `beforeinstallprompt`. Клик: `await deferred.prompt(); const choice = await deferred.userChoice;` → после `accepted` кнопка скрывается; `appinstalled` также скрывает кнопку и показывает toast. Без события кнопка скрыта атрибутом `hidden`. В исходном запуске без видимого окна браузера дополнительно проверен обработчик синтетическим `beforeinstallprompt`: `defaultPrevented===true`, кнопка показана, `prompt()` вызван, после `accepted` кнопка скрыта.

## Часть 2. Жизненный цикл и версионирование

`public/sw.js` лежит в корне `public/`, регистрируется как `navigator.serviceWorker.register("/sw.js", {updateViaCache:"none"})`; scope — `/` (виден в статусе приложения «SW активен · scope /»).

```js
const CACHE_VERSION = "v2";               // текущая версия кэшей
const STATIC_CACHE = `static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `runtime-${CACHE_VERSION}`;
const APP_SHELL = ["/", "/index.html", "/offline.html", "/styles.css", "/app.js",
  "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/stack.svg"];
```

- **install:** `event.waitUntil((async()=>{ const cache=await caches.open(STATIC_CACHE); await cache.addAll(APP_SHELL); await self.skipWaiting(); })())`. `cache.addAll` атомарен: при ошибке хотя бы одного запроса установка не завершится. В обновлённом App Shell девять адресов, включая `/stack.svg`. `skipWaiting()` ускоряет переход нового SW в activating.
- **activate:** `const allowedCaches=[STATIC_CACHE,RUNTIME_CACHE]; const keys=await caches.keys(); await Promise.all(keys.filter(k=>!allowedCaches.includes(k)).map(k=>caches.delete(k))); await self.clients.claim();`. Удаляются только устаревшие имена; текущие static/runtime сохраняются; `clients.claim()` сразу берёт открытые вкладки под контроль.
- **Проверка версионирования при исходном запуске.** первый запуск создал `static-v1` (8 ресурсов) и `runtime-v1` (`/api/news`, `/api/tips`). Затем `CACHE_VERSION` изменён на `"v2"`, вызван `registration.update()` — новый SW установился и активировался, `static-v1` и `runtime-v1` удалены, остался `static-v2` (8 ресурсов). После следующих запросов API появился `runtime-v2` (`/api/news`, `/api/tips`). На исходных снимках в кэше восемь ресурсов. В новой версии имена `static-v2` и `runtime-v2` сохранены.

## Часть 3. Маршрутизация fetch и три стратегии

В начале обработчика: `if (request.method !== "GET") return; const url=new URL(request.url); if (url.origin !== self.location.origin) return; if (url.pathname === "/sw.js") return;` → POST/PUT/DELETE не перехватываются, `chrome-extension://` и сторонние origin игнорируются, сам SW не кэшируется.

### 1. Навигация — Network-First с offline fallback
`request.mode === "navigate"`: сначала `fetch(request)`. Успешный/404 ответ сети возвращается как есть; 5xx или сетевое исключение → `caches.match(request)`, если страницы нет — `caches.match("/offline.html")`. В исходном запуске при офлайн-переходе на `/unknown-page` URL остаётся неизменным, статус 200, заголовок «Вы офлайн — DevPulse», отображается `offline.html` с кнопкой **«↻ Попробовать снова»** (`location.reload()`) и ссылкой **«На главную →»** `/`.

### 2. `/api/news` — Network-First
`const response=await fetch(request); if(response.ok) await cache.put(request,response.clone()); return response;` При сетевой ошибке `cache.match(request)` → последний удачный ответ. Если кэш пуст: `new Response(JSON.stringify({offline:true,items:[]}),{status:503,headers:{"Content-Type":"application/json; charset=utf-8"}})`. Ошибки 4xx/5xx не кэшируются. На каждый онлайн-запрос время `serverTime` меняется; в офлайне показывается сохранённое.

### 3. `/api/tips` — Stale-While-Revalidate
```js
function staleWhileRevalidateTips(event) {
  const networkPromise = fetch(event.request).then(async response => {
    if (response.ok) { const cache=await caches.open(RUNTIME_CACHE); await cache.put(event.request,response.clone()); }
    return response;
  }).catch(() => null);
  event.waitUntil(networkPromise);          // фоновое обновление удерживает SW живым
  return (async () => {
    const cache=await caches.open(RUNTIME_CACHE);
    const cached=await cache.match(event.request);
    if (cached) return cached;              // мгновенно, не дожидаясь 750 мс сервера
    return (await networkPromise) || json503;
  })();
}
```
`event.waitUntil(networkPromise)` вызывается синхронно в обработчике до первого await — SW не будет остановлен, пока фоновый fetch не завершится и не обновит `runtime-v2`. Кэшируется только `response.ok`, обязательно через `clone()`. В офлайне при наличии кэша мгновенно возвращается stale, фоновый fetch тихо отклоняется и не ломает страницу.

### 4. Статика — Cache-First
Для всех остальных GET своего origin (CSS, JS, иконки, manifest, шрифты): `cache.match(request)` → если есть, сразу ответ; иначе сеть, `if(response.ok) cache.put(request,response.clone())`, вернуть ответ; при сетевой ошибке — 503 текст. App Shell уже лежит в `static-v2` после install.

## Клиент `app.js`

Поиск помогает найти нужный материал в дайджесте. Закладки для статей хранятся локально в браузере. Статические файлы и ответы двух API обслуживает Service Worker. Если запрошенной страницы нет в кэше и сеть недоступна, открывается резервная страница `offline.html`.

### Обновлённый интерфейс

- `docs/screenshots/05-digest.png` — главная страница с поиском и закладками.
- `docs/screenshots/06-offline.png` — сохранённая лента без подключения к сети.
- `docs/screenshots/07-fallback.png` — резервная страница при отсутствии копии в кэше.
- `docs/screenshots/08-mobile.png` — мобильная версия дайджеста.

### Поведение клиента при исходном запуске

- Регистрация `/sw.js`, ожидание `navigator.serviceWorker.ready` + `controllerchange`/`controllerReady`, статус в шапке **«SW активен · scope /»**, лог `[SW v2] install: App Shell (8) сохранён в static-v2`, `activate: удалено старых кэшей …`, `Page controller: Service Worker active`.
- `GET /api/news` и `/api/tips` с `cache:"no-store"` (чтобы HTTP-кэш не маскировал SW), заголовок `Accept: application/json`. Отрисовка карточек 7 новостей и 5 шпаргалок — только `createElement`/`textContent`.
- Время последнего ответа сервера: `#newsTime` (`serverTime`, формат ЧЧ:ММ:СС) и `#tipsTime` (`updatedAt`), рядом в hero `#lastRefresh` — длительность запроса. На скриншоте 03 видны 20:19:41 / 20:19:42 из кэша.
- Кнопка **«↻ Обновить данные»**: `Promise.all([loadNews(), loadTips()])` без перезагрузки. `#refreshBtn.disabled`, спиннер, тост с длительностью. 
- Статус сети: `navigator.onLine` при старте + события `online` / `offline`; классы чипа **«Онлайн» / «Вы офлайн»**, баннер `#offlineNotice` **«Вы офлайн — показаны сохранённые данные»**; тост при потере/восстановлении связи. При офлайн-загрузке с кэшем hero показывает «Офлайн-режим · данные из Cache Storage».
- Установка: `beforeinstallprompt`, `prompt()`, `userChoice`, `appinstalled` (см. выше). 
- При отсутствии сети и пустом кэше: API возвращает `{offline:true,items:[]}` 503, клиент не падает, показывает пустое состояние/`нет связи`.

## Проверки исходного запуска

### Node-тесты — `npm test`
**5 / 5 pass**, ~1.46 с, лог `docs/logs/unit-tests.txt`: manifest standalone и реальные размеры PNG; наличие manifest/meta/скрипта/SW/кнопок; статическая проверка `beforeinstallprompt.preventDefault/prompt/userChoice/appinstalled/onLine/online/offline/register`; SW v2, App Shell 8, install/skipWaiting/activate caches.keys/delete/clients.claim, фильтрация методов/origin, navigate+offline fallback, три стратегии, `.ok`, `.clone`, `waitUntil`, synthetic 503; запуск Express на случайном порту: `/api/news` 7 объектов и новое `serverTime` на каждый запрос, `/api/tips` 5 объектов, задержка ≥600 мс (фактически ~750), `Cache-Control:no-store`, 404 неизвестного маршрута, `/sw.js` 200 no-cache. `node --check server.js public/app.js public/sw.js` — успешно.

### Реальный Edge 159 E2E — `docs/logs/browser-e2e.txt`
Полностью пройдено: **`ALL_PWA_E2E_PASSED`**, `PAGEERRORS 0`.

- Загрузка `http://localhost:3000/`: 7 news-card, 5 tip-card, статус «SW активен · scope /», «Онлайн».
- CDP `Page.getAppManifest`: URL `http://localhost:3000/manifest.webmanifest`, `errors: []`; `Page.getInstallabilityErrors`: **`installabilityErrors: []`**. Иконки 192 и 512 — корректные PNG.
- До обновления: `caches.keys()` = `runtime-v1, static-v1`; static-v1 — 8 URL App Shell, runtime-v1 — `/api/news`, `/api/tips`. API-ответы пришли через Service Worker.
- `beforeinstallprompt` обработчик: `defaultPrevented:true`, кнопка показана; клик → `prompt()` вызван, после accepted кнопка скрыта.
- **SWR:** первый клик «Обновить данные» занял ~81–123 мс (меньше 750 мс tips); `newsTime` изменился; `tipsTime` остался прежним (stale из кэша). В фоне кэш tips обновился: `updatedAt` из runtime-кэша изменился. Следующий клик показал уже новое время tips, совпадающее с обновлённым кэшем, и снова ушёл в фон. 
- **Офлайн:** `context.setOffline(true)` → чип «Вы офлайн», баннер виден. После reload главная открылась: 7 новостей, 5 советов, статус «Вы офлайн». Все ответы в офлайне (`/`, `/styles.css`, `/app.js`, `/icons/icon-192.png`, `/manifest.webmanifest`, `/api/tips`, `/api/news`) — `fromServiceWorker: true`, прямых сетевых ответов нет. 
- `/unknown-page` в офлайне: URL неизменен, title «Вы офлайн — DevPulse», h1 «Вы офлайн. / Но не одни.», кнопка «↻ Попробовать снова» и ссылка «На главную →» присутствуют, навигационной ошибки нет.
- Онлайн восстановлен → «Онлайн». `CACHE_VERSION` v1→v2, `registration.update()`: `caches.keys()` = только `static-v2`; v1-кэши удалены; static-v2 — 8 ресурсов; после запросов `/api/news` и `/api/tips` появился `runtime-v2` с двумя API-записями. UI продолжил работать.
- Примечание о headless-эмуляции: после reload, обслуженного SW, `navigator.onLine` в headless мог возвращать `true`; для проверки UI-индикатора в E2E отправлено событие `offline`. В реальном headed Edge с настоящим DevTools «Нет в сети» индикатор и запросы проверены напрямую (скриншот 03): шапка «Вы офлайн», баннер, кнопки и кэшированные ленты видны, колонка Size содержит `(ServiceWor…)`, событие offline сработало без ручного вмешательства.

## Снимки исходного запуска в Edge и DevTools

1. **`docs/screenshots/01-manifest.png`** (1920×1080, настоящий экран Windows): слева работающее приложение DevPulse с собственной кнопкой **«↓ Установить приложение»** (реальное событие beforeinstallprompt), статусами SW/Онлайн; справа DevTools → Application → **Манифест**: `manifest.webmanifest`, поля Имя «DevPulse — Технический дайджест», Короткое имя DevPulse, описание, start_url, display **standalone**, ориентация any, theme/background, иконки **192×192** и **512×512** с реальными изображениями. В блоке «Ошибки и предупреждения» только рекомендации для *расширенного* install UI (добавить screenshots/form_factor для wide/narrow); это предупреждения, не ошибки установки. CDP: `errors: []`, `installabilityErrors: []`, приложение реально предлагает установку (кнопка в шапке).
2. **`docs/screenshots/02-service-workers-cache-names.png`** (1920×1080, реальный экран): Application → **Service workers**: `http://localhost:3000/`, зелёная точка, «активировано и работает», получен 16.12.2026 20:12:33, Clients `http://localhost:3000/`, кнопка «Остановить», timeline Version v2: Install/Activate. Слева раскрыто «Хранилище кэша»: **static-v2 — http://localhost:3000/** и **runtime-v2 — http://localhost:3000/**. Дополнительно: **`02b-cache-storage-static-v2.png`** — таблица static-v2: 8 записей (`/`, `/app.js`, `/icons/icon-192.png`, `/icons/icon-512.png`, `/index.html`, `/manifest.webmanifest`, `/offline.html`, `/styles.css`), внизу «Всего записей: 8»; **`02c-cache-storage-runtime-v2.png`** — таблица runtime-v2: `/api/news`, `/api/tips`, «Всего записей: 2».
3. **`docs/screenshots/03-offline-network.png`** (1920×1080, реальный экран): DevTools → **Сеть**, в селекте ограничения выбрано **«Не в сети»** (Offline), чекбокс «Отключить кэш» не включён. Слева приложение: чип **«Вы офлайн»**, баннер **«Вы офлайн — показаны сохранённые данные»**, hero «Офлайн-режим · данные из Cache Storage», загружены 7 новостей и 5 шпаргалок с серверными временами из кэша. Справа таблица Network: строки localhost, styles.css, app.js, icon-192.png, manifest.webmanifest, news, tips (и повторные иконки) со статусом 200, type document/stylesheet/script/png/manifest/fetch, Initiator sw.js/контент, Size **`(ServiceWor…`** — ответы из Service Worker; внизу «Запросов: 12, Передано 0 Б, 80.9 кБ ресурсов». Настоящая загрузка F5 при активном Offline.
4. **`docs/screenshots/04-offline-fallback.png`** (1440×1000, фактический рендер Edge в E2E перехода `/unknown-page` при offline): тёмная автономная страница «Вы офлайн. Но не одни.», бейдж «СЕТЬ НЕДОСТУПНА», пояснение, кнопка **«↻ Попробовать снова»**, ссылка **«На главную →»**, декоративная карточка cached offline.html. URL в E2E остался `http://localhost:3000/unknown-page`. Также `offline-main-page.png` — сырой снимок главной в офлайне.

## Примечания к исходной проверке

- Скриншоты 01–03 — настоящие единые снимки экрана Windows из headed Edge с DevTools. Для читаемости DevTools уменьшен масштаб его панели (Ctrl+-), поэтому масштаб элементов DevTools мельче страницы. Отдельные кадры 02b/02c сделаны переключением между static-v2 и runtime-v2.
- Приложение и API полностью локальные; внешних CDN, шрифтов и изображений нет — офлайн ничего не тянется извне. Иконки хранятся в проекте.

## Ответы на вопросы самопроверки

1. **Минимальные условия установки PWA:** сайт в secure context (HTTPS или `http://localhost`, не file://); подключён валидный web app manifest с `name`/`short_name`, `start_url`, `display` (standalone/fullscreen/minimal-ui), иконками не менее 192×192 и 512×512; зарегистрирован Service Worker с fetch-обработчиком (в современных Chromium требование fetch-обработчика для установки ослаблено, но для офлайн-надёжности он нужен); желательно `theme_color`, `background_color`, `scope`; пользователь должен взаимодействовать с сайтом, браузер сам решает, когда выдать `beforeinstallprompt`; страница не должна уже быть установлена и не в standalone. Также нужен валидный manifest без ошибок парсинга и доступные иконки. 
2. **Почему `sw.js` в корень:** scope по умолчанию — каталог скрипта. `/assets/js/sw.js` контролирует только `/assets/js/*`, не видит `/index.html`, `/styles.css`, `/api/news` и не может обслуживать навигации/офлайн всего приложения. `/sw.js` получает scope `/` и перехватывает все запросы своего origin. Расширить scope можно заголовком `Service-Worker-Allowed`, но корень — простой и надёжный вариант; у нас сервер дополнительно отдаёт этот заголовок.
3. **Зачем удалять старые кэши в activate:** при смене версии создаются новые имена `static-v2`/`runtime-v2`, старые `v1` больше не читаются, но занимали бы диск пользователя и могли содержать устаревшие/небезопасные ресурсы. Перебор `caches.keys()` + удаление всего, чего нет в `allowedCaches`, освобождает место, исключает накопление мусора и гарантирует, что после обновления используются только актуальные данные. Важно не удалить текущие кэши и делать это после успешного install новой версии.
4. **SWR vs Network-First для пользователя:** Network-First ждёт ответ сети (при медленном соединении — задержку, у tips 750 мс), поэтому показывает самые свежие данные, но медленнее. Stale-While-Revalidate отвечает немедленно из кэша (пользователь не ждёт 750 мс), но данные могут отставать на один цикл — свежесть появится только при следующем запросе/открытии; при этом грузится быстрее и устойчивее к плохой сети, тихо обновляясь в фоне. Для новостей важнее свежесть, для справочника — скорость.
5. **Зачем `response.clone()`:** тело `Response` — одноразовый `ReadableStream`; `cache.put()` читает поток, и после этого вернуть тот же экземпляр браузеру/странице уже нельзя (`Response body is already used`), либо страница получит пустое тело. `clone()` до чтения создаёт независимую копию с разделяемым внутренним потоком: оригинал возвращается клиенту, клон сохраняется в Cache API. Клонировать нужно **до** возврата/чтения оригинала и только проверенный `response.ok` ответ.
6. **Зачем `event.waitUntil()` вокруг фонового fetch SWR:** событие fetch и его `respondWith` завершаются, как только отправлен stale-ответ. Без продления жизненного цикла Service Worker может быть остановлен браузером до завершения фонового сетевого запроса/записи в кэш — обновление потерялось бы. `event.waitUntil(networkPromise)` сообщает браузеру, что нужно ждать фоновый fetch и `cache.put`, даже хотя пользователь уже получил ответ. Важно вызывать его синхронно и обрабатывать ошибки, чтобы не было unhandled rejection.
