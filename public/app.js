(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "devpulse.bookmarks";
  const state = { news: [], tips: [], saved: readBookmarks(), installPrompt: null, loading: false, controllerReady: false, toastTimer: null };
  const categoryClass = { "Архитектура": "architecture", "Практика": "practice", "UX": "ux", "Стратегии": "strategies", "Производительность": "performance", "Надёжность": "reliability", "PWA": "pwa" };

  function showToast(text) {
    const toast = $("toast");
    toast.textContent = text;
    toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function formatClock(iso) {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function setServerTime(element, iso, stale = false) {
    element.textContent = formatClock(iso);
    element.title = iso || "";
    element.classList.toggle("stale", stale);
  }

  function setNetworkStatus(online) {
    $("networkStatus").classList.toggle("online", online);
    $("networkStatus").classList.toggle("offline", !online);
    $("networkLabel").textContent = online ? "Онлайн" : "Вы офлайн";
    $("offlineNotice").hidden = online;
  }

  function emptyState(text) {
    const div = document.createElement("div");
    div.className = "empty-state";
    div.textContent = text;
    return div;
  }

  function readBookmarks() {
    try {
      const ids = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(ids)) return new Set(ids.map(String));
    } catch { /* Хранилище может быть недоступно в приватном режиме. */ }
    return new Set();
  }

  function bindFilters() {
    $("aboutBtn").addEventListener("click", () => $("about").showModal());
    $("search").addEventListener("input", () => renderNews(state.news));
    $("savedOnly").addEventListener("click", (event) => {
      const button = event.currentTarget;
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      renderNews(state.news);
    });
    window.addEventListener("storage", (event) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        state.saved = readBookmarks();
        renderNews(state.news);
      }
    });
  }

  function bookmark(item) {
    const id = String(item.id);
    const button = document.createElement("button");
    button.className = "save";
    button.setAttribute("aria-label", "В закладках · " + item.title);
    button.append($("savedOnly").querySelector("svg").cloneNode(true));
    function reflect() {
      button.setAttribute("aria-pressed", String(state.saved.has(id)));
      button.title = state.saved.has(id) ? "Убрать из закладок" : "Добавить в закладки";
    }
    reflect();
    button.addEventListener("click", () => {
      if (state.saved.has(id)) state.saved.delete(id);
      else state.saved.add(id);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.saved]));
      } catch {
        showToast("Хранилище недоступно. Закладки действуют до перезагрузки страницы.");
      }
      if ($("savedOnly").getAttribute("aria-pressed") === "true") {
        const index = [...$("newsList").querySelectorAll(".save")].indexOf(button);
        renderNews(state.news);
        const buttons = $("newsList").querySelectorAll(".save");
        (buttons[index] || buttons[index - 1] || $("savedOnly")).focus();
      } else {
        reflect();
        $("savedCount").textContent = state.saved.size;
      }
    });
    return button;
  }

  function renderNews(items) {
    const list = $("newsList");
    list.replaceChildren();
    const savedOnly = $("savedOnly").getAttribute("aria-pressed") === "true";
    const query = $("search").value.trim().toLowerCase();
    const results = items.filter((item) => {
      if (savedOnly && !state.saved.has(String(item.id))) return false;
      return [item.category, item.title, item.summary].some((text) => text.toLowerCase().includes(query));
    });
    $("articleCount").textContent = results.length;
    $("savedCount").textContent = state.saved.size;
    if (!results.length) {
      let message = query ? "Ничего не найдено. Попробуйте другое слово." : "Здесь появятся статьи, которые вы добавите в закладки.";
      if (!items.length) message = "Лента недоступна. Подключитесь к сети и нажмите «Обновить данные».";
      list.appendChild(emptyState(message));
      return;
    }
    results.forEach((item) => {
      const card = document.createElement("article");
      card.className = "news-card";
      card.dataset.id = String(item.id);

      const top = document.createElement("div");
      top.className = "news-top";
      const category = document.createElement("span");
      category.className = `category cat-${categoryClass[item.category] || "practice"}`;
      category.textContent = item.category;
      top.append(category, bookmark(item));

      const title = document.createElement("h3");
      title.textContent = item.title;
      const summary = document.createElement("p");
      summary.textContent = item.summary;
      const foot = document.createElement("div");
      foot.className = "news-foot";
      const reading = document.createElement("span");
      const words = String(item.summary || "").trim().split(/\s+/).filter(Boolean).length;
      reading.textContent = `≈ ${Math.max(1, Math.ceil(words / 18))} мин чтения`;
      foot.append(reading);
      card.append(top, title, summary, foot);
      list.appendChild(card);
    });
  }

  function renderTips(items) {
    const list = $("tipsList");
    list.replaceChildren();
    if (!items.length) {
      list.appendChild(emptyState("Шпаргалки ещё не загружены. Они появятся после первого успешного ответа сервера."));
      return;
    }
    items.forEach((item, index) => {
      const card = document.createElement("article");
      card.className = "tip-card";
      card.dataset.id = String(item.id);
      const number = document.createElement("span");
      number.className = "tip-number";
      number.textContent = String(index + 1).padStart(2, "0");
      const copy = document.createElement("div");
      copy.className = "tip-copy";
      const head = document.createElement("div");
      head.className = "tip-head";
      const tag = document.createElement("span");
      tag.className = "tip-tag";
      tag.textContent = item.tag;
      const title = document.createElement("h3");
      title.textContent = item.title;
      head.append(tag, title);
      const text = document.createElement("p");
      text.textContent = item.text;
      copy.append(head, text);
      card.append(number, copy);
      list.appendChild(card);
    });
  }

  async function requestJson(url) {
    const response = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error(`Некорректный ответ ${url}: HTTP ${response.status}`);
    }
    if (!response.ok && !data.offline) throw new Error(`${url}: HTTP ${response.status}`);
    return data;
  }

  async function loadNews() {
    try {
      const data = await requestJson("/api/news");
      if (Array.isArray(data.items) && data.items.length) {
        state.news = data.items;
        renderNews(state.news);
        setServerTime($("newsTime"), data.serverTime);
      } else if (!state.news.length) {
        renderNews([]);
        setServerTime($("newsTime"), null, true);
      }
      return { ok: true };
    } catch (error) {
      if (!state.news.length) {
        renderNews([]);
        $("newsTime").textContent = "нет связи";
        $("newsTime").classList.add("stale");
      }
      return { ok: false, error: error.message };
    }
  }

  async function loadTips() {
    try {
      const data = await requestJson("/api/tips");
      if (Array.isArray(data.items) && data.items.length) {
        state.tips = data.items;
        renderTips(state.tips);
        setServerTime($("tipsTime"), data.updatedAt);
      } else if (!state.tips.length) {
        renderTips([]);
        setServerTime($("tipsTime"), null, true);
      }
      return { ok: true };
    } catch (error) {
      if (!state.tips.length) {
        renderTips([]);
        $("tipsTime").textContent = "нет связи";
        $("tipsTime").classList.add("stale");
      }
      return { ok: false, error: error.message };
    }
  }

  async function refreshAll({ initial = false } = {}) {
    if (state.loading) return;
    state.loading = true;
    const button = $("refreshBtn");
    const label = $("refreshLabel");
    const last = $("lastRefresh");
    button.disabled = true;
    button.classList.add("busy");
    label.textContent = "Синхронизируем…";
    if (initial) last.textContent = "Загружаем ленты…";
    const started = performance.now();
    try {
      const [newsResult, tipsResult] = await Promise.all([loadNews(), loadTips()]);
      const elapsed = Math.round(performance.now() - started);
      if (newsResult.ok || tipsResult.ok) {
        if (!newsResult.ok || !tipsResult.ok) {
          last.textContent = "Часть данных недоступна";
        } else if (!navigator.onLine) {
          last.textContent = "Данные из кэша";
        } else {
          last.textContent = `Ответ за ${elapsed} мс`;
        }
        if (!initial && newsResult.ok && tipsResult.ok) showToast(navigator.onLine ? "Лента обновлена." : "Показана последняя сохранённая версия.");
      } else {
        last.textContent = "Нет соединения и нет сохранённых данных";
        if (!initial) showToast("Не удалось получить данные: сети нет, кэш пуст.");
      }
    } finally {
      state.loading = false;
      button.disabled = false;
      button.classList.remove("busy");
      label.textContent = "Обновить данные";
    }
  }

  function setSwStatus(text, ready = false) {
    const chip = $("swStatus");
    chip.querySelector("span").textContent = text;
    chip.classList.toggle("ready", ready);
  }

  function controllerReady(timeoutMs = 1800) {
    if (navigator.serviceWorker.controller) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        navigator.serviceWorker.removeEventListener("controllerchange", onChange);
        resolve(value);
      };
      const onChange = () => done(Boolean(navigator.serviceWorker.controller));
      navigator.serviceWorker.addEventListener("controllerchange", onChange);
      setTimeout(() => done(Boolean(navigator.serviceWorker.controller)), timeoutMs);
    });
  }

  async function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      setSwStatus("SW не поддерживается");
      return false;
    }
    try {
      setSwStatus("SW регистрируется…");
      const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      const scope = new URL(registration.scope).pathname;
      $("swStatus").title = `Service Worker · scope: ${scope}`;
      await navigator.serviceWorker.ready;
      await controllerReady();
      state.controllerReady = Boolean(navigator.serviceWorker.controller);
      setSwStatus(state.controllerReady ? `SW активен · scope ${scope}` : "SW готов к работе", state.controllerReady);
      console.log("Page controller:", state.controllerReady ? "Service Worker active" : "network only");
      return true;
    } catch (error) {
      setSwStatus("SW недоступен · работаем из сети");
      console.warn("Регистрация Service Worker не удалась:", error.message);
      return false;
    }
  }

  function bindInstallPrompt() {
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      state.installPrompt = event;
      $("installBtn").hidden = false;
      showToast("DevPulse готов к установке как приложение.");
    });
    $("installBtn").addEventListener("click", async () => {
      const deferred = state.installPrompt;
      if (!deferred) return;
      const button = $("installBtn");
      button.disabled = true;
      try {
        await deferred.prompt();
        const choice = await deferred.userChoice;
        state.installPrompt = null;
        button.hidden = true;
        showToast(choice?.outcome === "accepted" ? "Отлично! DevPulse устанавливается." : "Установку можно повторить позже из меню браузера.");
      } catch {
        showToast("Не удалось открыть диалог установки. Попробуйте из меню браузера.");
      } finally {
        button.disabled = false;
      }
    });
    window.addEventListener("appinstalled", () => {
      state.installPrompt = null;
      $("installBtn").hidden = true;
      showToast("DevPulse установлен как приложение.");
    });
  }

  async function start() {
    setNetworkStatus(navigator.onLine);
    bindFilters();
    bindInstallPrompt();
    $("refreshBtn").addEventListener("click", () => void refreshAll());
    window.addEventListener("online", () => {
      setNetworkStatus(true);
      showToast("Соединение восстановлено. Можно обновить данные.");
    });
    window.addEventListener("offline", () => {
      setNetworkStatus(false);
      showToast("Соединение потеряно. DevPulse работает из кэша.");
    });
    navigator.serviceWorker?.addEventListener("controllerchange", () => {
      setSwStatus("SW активен · scope /", true);
    });
    await registerServiceWorker();
    await refreshAll({ initial: true });
  }

  void start();
})();
