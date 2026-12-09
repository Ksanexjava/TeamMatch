/* Mate – мини-приложение для Telegram и MAX.
   Без сборки и зависимостей: один файл, работает в обоих мессенджерах.
   Дизайн «Версия 3: спокойная» (miniapp.css): светлая и тёмная тема по теме устройства,
   карточка человека в цвете его фотографии.
   Весь пользовательский текст вставляется через textContent (см. el()), не через innerHTML. */
(function () {
  "use strict";

  // ---------------------------------------------------------------- площадка

  const P = (function () {
    const name = window.__PLATFORM__ || "web";
    const root = document.documentElement;
    const query = new URLSearchParams(location.search);

    // SDK ищем каждый раз заново, а не один раз при старте: он грузится
    // асинхронно и может появиться уже после первой отрисовки. До его
    // появления приложение работает полностью, просто без кнопки «Назад»,
    // темы от мессенджера и вибрации.
    const tg = () => (name === "tg" && window.Telegram && window.Telegram.WebApp) || null;
    const mx = () => (name === "max" && window.WebApp) || null;
    const sdk = () => tg() || mx() || null;

    // Данные запуска мессенджер кладёт во фрагмент адреса, и они доступны
    // сразу, без SDK: Telegram – tgWebAppData, MAX – WebAppData.
    const fromHash = () => {
      const frag = new URLSearchParams((location.hash || "").replace(/^#/, ""));
      return frag.get(name === "tg" ? "tgWebAppData" : "WebAppData") || "";
    };
    const launchData = fromHash();

    // Проверка в браузере: ?theme=dark или ?theme=light. Без параметра –
    // тема устройства (prefers-color-scheme), в мессенджере – его тема.
    const forced = query.get("theme");
    if (name === "web" && (forced === "dark" || forced === "light")) root.dataset.theme = forced;

    let backHandler = null;
    let ready = false;
    const safe = (fn) => { try { return fn(); } catch (e) { return undefined; } };
    const isDark = () => (root.dataset.theme
      ? root.dataset.theme === "dark"
      : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
    // Шапка и низ окна Telegram – в цвет фона, чтобы окно не выглядело вставкой.
    const paint = () => {
      const t = tg();
      if (!t) return;
      const dark = isDark();
      // Те же цвета, что --bg-b в miniapp.css: шапка и фон мессенджера сливаются с экраном.
      safe(() => t.setHeaderColor && t.setHeaderColor(dark ? "#0E1118" : "#F6F4EF"));
      safe(() => t.setBackgroundColor && t.setBackgroundColor(dark ? "#0E1118" : "#F6F4EF"));
      safe(() => t.setBottomBarColor && t.setBottomBarColor(dark ? "#0E1118" : "#F6F4EF"));
    };
    const takeScheme = (s) => { if (s === "dark" || s === "light") root.dataset.theme = s; };
    // Отступы полноэкранного режима: вырез экрана и кнопки Telegram «Закрыть» / «⋯».
    // Свежий SDK сам кладёт их в --tg-*-safe-area-inset-*, здесь – подстраховка для старых
    // версий и для момента, когда SDK уже знает отступы, а переменные ещё не выставил.
    const insets = () => {
      const t = tg();
      if (!t) return;
      [["safe-area-inset", t.safeAreaInset], ["content-safe-area-inset", t.contentSafeAreaInset]].forEach(([name, v]) => {
        if (!v) return;
        ["top", "bottom", "left", "right"].forEach((side) => {
          if (typeof v[side] === "number") root.style.setProperty("--tg-" + name + "-" + side, v[side] + "px");
        });
      });
    };

    const api = {
      name,
      get initData() {
        const s = sdk();
        return (s && s.initData) || launchData;
      },
      label: { tg: "Telegram", max: "MAX" }[name] || "браузер",
      other: { tg: "MAX", max: "Telegram" }[name] || "Telegram или MAX",
      devName: query.get("dev") || "local",
      ready() {
        const t = tg(), m = mx();
        if (t) {
          safe(() => t.ready());
          safe(() => t.expand());
          // Иначе вертикальный свайп закрывает окно вместо прокрутки страницы.
          safe(() => t.disableVerticalSwipes && t.disableVerticalSwipes());
          takeScheme(t.colorScheme);
          paint();
          safe(insets);
          if (!ready) {
            safe(() => t.onEvent("themeChanged", () => { takeScheme(t.colorScheme); paint(); }));
            ["safeAreaChanged", "contentSafeAreaChanged", "fullscreenChanged"].forEach((e) => safe(() => t.onEvent(e, () => safe(insets))));
          }
        }
        if (m) {
          safe(() => m.ready && m.ready());
          // Без разворота окна MAX открывает приложение шторкой, и хозяин
          // окна перехватывает вертикальные жесты – страница не прокручивается.
          safe(() => m.expand && m.expand());
          safe(() => m.disableVerticalSwipes && m.disableVerticalSwipes());
          takeScheme(m.colorScheme);
        }
        ready = true;
      },
      setBack(fn) {
        const s = sdk();
        if (!s || !s.BackButton) { backHandler = fn; return; }
        if (backHandler) safe(() => s.BackButton.offClick(backHandler));
        backHandler = fn || null;
        if (fn) { safe(() => s.BackButton.onClick(fn)); safe(() => s.BackButton.show()); }
        else safe(() => s.BackButton.hide());
      },
      haptic(kind) {
        const s = sdk();
        const h = s && s.HapticFeedback;
        if (!h) return;
        safe(() => {
          let r;
          if (kind === "success" || kind === "error" || kind === "warning") r = h.notificationOccurred(kind);
          else if (kind === "select") r = h.selectionChanged();
          else r = h.impactOccurred(kind || "light");
          if (r && r.catch) r.catch(() => {});
        });
      },
      closingConfirmation(on) {
        const s = sdk();
        if (!s) return;
        safe(() => on ? s.enableClosingConfirmation() : s.disableClosingConfirmation());
      },
      openLink(url) {
        const abs = new URL(url, location.href).href;
        const s = sdk();
        if (s && s.openLink) safe(() => s.openLink(abs));
        else window.open(abs, "_blank", "noopener");
      },
      openMessengerLink(url) {
        // Ссылка на бота в мессенджере: внутри Telegram – t.me, внутри MAX – max.ru.
        const t = tg(), m = mx();
        if (t && url.startsWith("https://t.me/") && t.openTelegramLink) return safe(() => t.openTelegramLink(url));
        if (m && url.startsWith("https://max.ru/") && m.openMaxLink) return safe(() => m.openMaxLink(url));
        this.openLink(url);
      },
    };

    // SDK догрузился позже первой отрисовки – доприменяем то, что он даёт.
    window.addEventListener("sdkready", () => {
      api.ready();
      if (backHandler) api.setBack(backHandler);
    });

    return api;
  })();

  // ---------------------------------------------------------------- API

  class ApiError extends Error {
    constructor(status, data) {
      // Прокси может вернуть 502 без текста – тогда хотя бы понятно, что делать.
      const fallback = status >= 500 ? "Сервер не ответил. Попробуй ещё раз через минуту" : "Не получилось. Попробуй ещё раз";
      super((data && data.detail) || fallback);
      this.status = status; this.errors = (data && data.errors) || {}; this.data = data || {};
    }
  }

  function authHeaders() {
    return { "X-Platform": P.name, Authorization: P.name === "web" ? "dev " + P.devName : "tma " + P.initData };
  }

  async function api(method, path, body) {
    const headers = authHeaders();
    const init = { method, headers };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) { headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, init); }
    catch (e) { throw new ApiError(0, { detail: "Нет соединения. Проверь интернет и попробуй ещё раз" }); }
    let data = null;
    try { data = await res.json(); } catch (e) { /* пустой ответ */ }
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  // ---------------------------------------------------------------- DOM-хелперы

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else if (k === "style") node.style.cssText = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  // Иконки – линейные, скруглённые, как в макете. Строка – path, объект – circle/rect.
  const ICONS = {
    calendar: [{ rect: [3, 4, 18, 18, 3] }, "M16 2v4M8 2v4M3 10h18"],
    people: [{ rect: [3, 7, 14, 14, 3] }, "M7 3h11a3 3 0 0 1 3 3v11"],
    chats: ["M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z", "M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"],
    target: [{ circle: [12, 12, 10] }, { circle: [12, 12, 6] }, { circle: [12, 12, 2] }],
    down: ["m6 9 6 6 6-6"],
    right: ["m9 6 6 6-6 6"],
    back: ["m15 18-6-6 6-6"],
    sliders: ["M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"],
    close: ["M18 6 6 18M6 6l12 12"],
    send: ["M22 2 11 13", "M22 2 15 22l-4-9-9-4Z"],
    check: ["M20 6 9 17l-5-5"],
    heart: ["M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"],
    copy: [{ rect: [9, 9, 13, 13, 2] }, "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"],
    share: ["M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8", "M16 6l-4-4-4 4", "M12 2v13"],
    edit: ["M12 20h9", "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"],
    camera: ["M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z", { circle: [12, 13, 3] }],
    external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
    plus: ["M12 5v14M5 12h14"],
    chat: ["M7.9 20A9 9 0 1 0 4 16.1L2 22Z"],
    sparkle: ["M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"],
    hand: ["M18 11V6a2 2 0 0 0-4 0v5", "M14 10V4a2 2 0 0 0-4 0v6", "M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-2a2 2 0 0 0-4 0"],
    trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
    flag: ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"],
    clock: [{ circle: [12, 12, 9] }, "M12 7v5l3 2"],
    lock: [{ rect: [4, 11, 16, 10, 2] }, "M8 11V7a4 4 0 0 1 8 0v4"],
    globe: [{ circle: [12, 12, 10] }, "M2 12h20", "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"],
    user: [{ circle: [12, 8, 4] }, "M4 21a8 8 0 0 1 16 0"],
    image: [{ rect: [3, 3, 18, 18, 2] }, { circle: [9, 9, 2] }, "m21 15-5-5L5 21"],
  };
  function icon(name, size, o) {
    o = o || {};
    const NS = "http://www.w3.org/2000/svg";
    const set = (n, a) => { for (const k in a) n.setAttribute(k, a[k]); };
    const svg = document.createElementNS(NS, "svg");
    set(svg, { viewBox: "0 0 24 24", width: size || 20, height: size || 20, "aria-hidden": "true",
      fill: "none", stroke: "currentColor", "stroke-width": o.width || 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" });
    // Цвет через style, а не атрибут: в атрибуте var(--…) работает не везде.
    if (o.fill) { svg.style.fill = o.fill; svg.style.stroke = "none"; }
    if (o.stroke) svg.style.stroke = o.stroke;
    if (o.color) svg.style.color = o.color;
    if (o.cls) svg.setAttribute("class", o.cls);
    ICONS[name].forEach((s) => {
      let n;
      if (typeof s === "string") { n = document.createElementNS(NS, "path"); n.setAttribute("d", s); }
      else if (s.circle) { n = document.createElementNS(NS, "circle"); set(n, { cx: s.circle[0], cy: s.circle[1], r: s.circle[2] }); }
      else { n = document.createElementNS(NS, "rect"); set(n, { x: s.rect[0], y: s.rect[1], width: s.rect[2], height: s.rect[3], rx: s.rect[4] }); }
      n.setAttribute("vector-effect", "non-scaling-stroke"); // штрих в экранных пикселях, при любом размере иконки
      svg.append(n);
    });
    return svg;
  }

  const $app = document.getElementById("app");
  const $sheetRoot = document.getElementById("sheet-root");
  const $toast = document.getElementById("toast");

  // Node.append/replaceChildren, в отличие от el(), печатают null как текст – пропуски убираем.
  const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter(Boolean));

  function mount(...nodes) {
    S.deckAct = null;
    $app.replaceChildren(...nodes.filter(Boolean));
    window.scrollTo(0, 0);
  }
  // Перерисовка той же формы (выбрали вариант, добавили интерес) – без прыжка наверх.
  function keepScroll(fn) { const y = window.scrollY; fn(); window.scrollTo(0, y); }

  let toastTimer = null;
  // Обычное сообщение уходит само. Ошибка висит, пока её не закроют.
  function toast(text, opts) {
    opts = opts || {};
    clearTimeout(toastTimer);
    const hide = () => $toast.classList.remove("show");
    if (opts.error) {
      fill($toast, el("span", { text }),
        el("button", { class: "toast-x", type: "button", "aria-label": "Скрыть сообщение", onclick: hide }, icon("close", 18)));
    } else {
      $toast.textContent = text;
      toastTimer = setTimeout(hide, 2800);
    }
    $toast.classList.toggle("error", !!opts.error);
    $toast.classList.add("show");
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const t = el("textarea", { style: "position:fixed;opacity:0" }); t.value = text;
      document.body.append(t); t.select(); try { document.execCommand("copy"); } catch (_) {} t.remove();
    }
    P.haptic("success");
    toast("Скопировано");
  }

  // ---------------------------------------------------------------- слои: шторки, анкета, обучение

  // Всё, что открывается поверх экрана, – слой. Кнопка «Назад» мессенджера
  // и Esc закрывают верхний слой.
  const layers = [];
  let currentBack = null;
  function setBack(fn) { currentBack = fn; P.setBack(fn); }

  function pushLayer(node, onClose) {
    const prevBack = currentBack;
    const opener = document.activeElement;
    // Фон и нижние слои недоступны для Tab и читалки, пока открыт этот слой.
    $app.inert = true;
    [...$sheetRoot.children].forEach((n) => { n.inert = true; });
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      node.remove();
      const top = $sheetRoot.lastElementChild;
      if (top) top.inert = false;
      else $app.inert = false;
      const i = layers.indexOf(close); if (i >= 0) layers.splice(i, 1);
      setBack(prevBack);
      if (onClose) onClose();
      // Фокус – обратно на кнопку, которая открыла слой (если она ещё на экране).
      if (opener && opener.isConnected && typeof opener.focus === "function" && !node.contains(document.activeElement)) {
        opener.focus({ preventScroll: true });
      }
    };
    $sheetRoot.append(node);
    layers.push(close);
    setBack(close);
    return close;
  }
  function closeAllSheets() { while (layers.length) layers[layers.length - 1](); }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && layers.length) { layers[layers.length - 1](); return; }
    if (e.key === "Tab" && layers.length) {
      // Фокус ходит по кругу внутри верхнего слоя и не проваливается на экран под ним.
      const top = $sheetRoot.lastElementChild;
      const items = top ? [...top.querySelectorAll("button,a[href],input,textarea,select,[tabindex]:not([tabindex='-1'])")]
        .filter((n) => !n.disabled && n.offsetParent !== null) : [];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!top.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === top.querySelector("[role=dialog]"))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    // Стрелки на ленте: вправо – лайк, влево – мимо.
    if (layers.length || !S.deckAct || e.target.closest("input,textarea,button,a")) return;
    if (e.key === "ArrowRight") S.deckAct("like");
    else if (e.key === "ArrowLeft") S.deckAct("skip");
  });

  // Шторка снизу или окно по центру. build получает функцию закрытия.
  function openSheet(build, { center = false, onClose, label, tall = false } = {}) {
    const sheet = el("div", { class: "sheet" + (tall ? " tall" : ""), role: "dialog", "aria-modal": "true", "aria-label": label || null, tabindex: "-1" },
      el("span", { class: "handle", "aria-hidden": "true" }));
    const overlay = el("div", { class: "overlay" + (center ? " center" : "") }, sheet);
    const close = pushLayer(overlay, onClose);
    sheet.append(typeof build === "function" ? build(close) : build);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    sheet.focus({ preventScroll: true });
    return close;
  }

  function sheetHead(title, sub, close) {
    return el("div", { class: "sheet-head" },
      el("div", { class: "grow" },
        el("h2", { class: "title", text: title }),
        sub ? el("p", { class: "sub", style: "margin-top:4px", text: sub }) : null),
      close ? el("button", { class: "soft ib", "aria-label": "Закрыть", onclick: close }, icon("close", 18)) : null);
  }

  function confirmSheet({ title, text, ok, danger }) {
    return new Promise((resolve) => {
      let result = false;
      openSheet((close) => el("div", { class: "stack" },
        sheetHead(title, text),
        el("button", { class: "cta " + (danger ? "danger-btn" : "solid"), text: ok, onclick: () => { result = true; close(); } }),
        el("button", { class: "cta soft", text: "Отмена", onclick: () => close() }),
      ), { center: true, label: title, onClose: () => resolve(result) });
    });
  }

  // ---------------------------------------------------------------- цвет человека

  // Карточка берёт цвет из нижней трети фотографии. Пока фото нет или цвет
  // ещё считается – цвет из палитры по имени: один человек всегда одного цвета.
  const PALETTE = [
    ["#3A4130", "#DDE09C"], ["#563A36", "#F2C6BC"], ["#29403A", "#B5E0CF"],
    ["#33384A", "#D3DAF0"], ["#3D3552", "#D9CCF2"], ["#4A3A2A", "#F0D2A8"],
  ];
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  function hashOf(s) {
    s = String(s || "");
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function paletteTone(key) {
    const [a, l] = PALETTE[hashOf(key) % PALETTE.length];
    return { accent: hexRgb(a), light: hexRgb(l) };
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToRgb(h, s, l) {
    if (!s) return [l * 255, l * 255, l * 255];
    const f = (p, q, t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
  }
  function luminance(rgb) {
    const c = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  // Цвет фото → тёмный тон под белый текст (контраст не ниже 4,5:1) и светлый для акцентов.
  function toneFrom(rgb) {
    const [h, s0, l0] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    const s = Math.min(Math.max(s0, 0.14), 0.5);
    let l = Math.min(Math.max(l0 * 0.55, 0.14), 0.3);
    let accent = hslToRgb(h, s, l);
    while (1.05 / (luminance(accent) + 0.05) < 4.5 && l > 0.06) { l -= 0.02; accent = hslToRgb(h, s, l); }
    return { accent, light: hslToRgb(h, Math.min(Math.max(s + 0.15, 0.3), 0.6), 0.84) };
  }
  function measure(img) {
    const W = 24, H = 36;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d", { willReadFrequently: true });
    // Как object-fit: cover – та же часть кадра, что видна на карточке.
    const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    const top = Math.floor(H * 2 / 3);
    const d = x.getImageData(0, top, W, H - top).data;
    let R = 0, G = 0, B = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const hsl = rgbToHsl(d[i], d[i + 1], d[i + 2]);
      // Насыщенные средние тона важнее серого и бликов.
      const wt = 0.25 + hsl[1] * Math.max(0, 1 - Math.abs(hsl[2] - 0.5) * 1.4);
      R += d[i] * wt; G += d[i + 1] * wt; B += d[i + 2] * wt; sum += wt;
    }
    return toneFrom([R / sum, G / sum, B / sum]);
  }
  const toneWait = new Map();   // url → Promise
  const toneDone = new Map();   // url → готовый тон, чтобы не мигать палитрой
  function photoTone(url) {
    if (!url) return Promise.resolve(null);
    if (!toneWait.has(url)) {
      toneWait.set(url, new Promise((resolve) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          let t = null;
          try { t = measure(img); } catch (e) { /* чужой домен или битая картинка */ }
          if (t) toneDone.set(url, t);
          resolve(t);
        };
        img.onerror = () => resolve(null);
        img.src = url;
      }));
    }
    return toneWait.get(url);
  }
  function toneVars(t) {
    const a = t.accent.map(Math.round), d = a.map((v) => Math.round(v * 0.66)), l = t.light.map(Math.round);
    const c = (arr, op) => "rgba(" + arr.join(",") + "," + op + ")";
    const deep = "rgb(" + d.join(",") + ")";
    return {
      deep, light: "rgb(" + l.join(",") + ")", accent: "rgb(" + a.join(",") + ")",
      deep2: c(d, 0.94),
      grad: "linear-gradient(180deg," + c(a, 0) + " 0%," + c(a, 0) + " 36%," + c(a, 0.5) + " 54%," + c(a, 0.9) + " 68%," + deep + " 84%)",
    };
  }
  function applyTone(node, t, grad, hasPhoto) {
    const v = toneVars(t);
    node.style.setProperty("--deep", v.deep);
    node.style.setProperty("--light", v.light);
    node.style.setProperty("--deep2", v.deep2);
    node.style.setProperty("--accent", v.accent);
    if (grad) grad.style.background = hasPhoto ? v.grad : "none"; // без фото – ровный тон
  }
  function paintPerson(node, p, grad) {
    const url = p.photo_url || "";
    applyTone(node, toneDone.get(url) || paletteTone(p.id || p.name), grad, !!url);
    if (url && !toneDone.has(url)) photoTone(url).then((t) => { if (t) applyTone(node, t, grad, true); });
  }

  // ---------------------------------------------------------------- состояние

  const S = {
    me: null, options: null,
    feed: [], feedRemaining: 0, feedSkipped: 0, feedLoaded: false, feedEvent: null,
    matches: null, events: null, tab: "feed", prevTab: "feed", startHandled: false,
    likesShown: false, deckAct: null,
  };

  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const initial = (name) => ((name || "?").trim()[0] || "?").toUpperCase();
  const platformName = (k) => ({ tg: "Telegram", max: "MAX" })[k] || "";

  function studyLine(p) {
    // Обычная фраза, а не строка через разделители: «3 курс НГУ, бакалавриат».
    let s = [p.course ? p.course + " курс" : "", p.university || ""].filter(Boolean).join(" ");
    if (p.degree) s = s ? s + ", " + p.degree : p.degree;
    return s;
  }
  function metaParts(p) {
    const study = [p.university, p.course ? p.course + " курс" : ""].filter(Boolean).join(", ");
    return [cap(p.role), p.looking_for ? "ищет " + p.looking_for : "", study].filter(Boolean);
  }
  function metaLine(parts) {
    const node = el("p", { class: "meta" });
    parts.forEach((t, i) => {
      // Пробел после точки – место переноса; короткие части не рвутся посередине («НГУ, 4 курс»).
      if (i) node.append(el("span", { class: "sep", "aria-hidden": "true", text: "·" }), el("span", { class: "sr", text: ", " }), " ");
      node.append(el("span", { class: t.length <= 24 ? "nw" : null, text: t }));
    });
    return node;
  }
  function reasonChips(r) {
    if (!r) return [];
    const out = [];
    if (r.complementary_roles) out.push("Роли дополняют");
    if (r.same_goal) out.push("Ищете одно и то же");
    const si = r.shared_interests || [];
    if (si.length) out.push(si.slice(0, 2).join(", ") + (si.length > 2 ? " +" + (si.length - 2) : ""));
    if (r.same_city) out.push("Один город");
    return out;
  }
  function reasonList(r, explainText) {
    const out = [];
    if (r.shared_interests && r.shared_interests.length) out.push("Общие темы: " + r.shared_interests.join(", "));
    if (r.same_goal) out.push("Ищете одно и то же");
    if (r.complementary_roles) out.push("Роли дополняют друг друга");
    if (r.same_city) out.push("Один город");
    if (!out.length) out.push(cap(explainText || "пока мало общего"));
    return out;
  }
  
  function av(p, cls) {
    const box = el("span", { class: "av" + (cls ? " " + cls : ""), "aria-hidden": "true" });
    if (p.photo_url) box.append(el("img", { src: p.photo_url, alt: "", loading: "lazy" }));
    else box.textContent = initial(p.name);
    paintPerson(box, p, null);
    return box;
  }

  // Ссылки на документы: согласие и политика открываются внутри приложения, закон – на сайте.
  function legalLink(text, url, title) {
    return el("a", { href: url, text, onclick: (e) => {
      e.preventDefault(); e.stopPropagation();
      if (title) openDoc(url, title); else P.openLink(url);
    } });
  }

  // Документ с нашего сервера показываем в шторке, в оформлении приложения, без перехода в браузер.
  async function openDoc(url, title) {
    const body = el("div", { class: "doc" }, el("p", { class: "sub", text: "Загружаю…" }));
    openSheet((close) => el("div", { class: "stack" }, sheetHead(title, null, close), body), { label: title, tall: true });
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const page = new DOMParser().parseFromString(await res.text(), "text/html");
      const main = page.querySelector("main .doc-body") || page.querySelector("main");
      main.querySelectorAll("script,style,link,header.doc-top,h1").forEach((n) => n.remove());
      body.replaceChildren(...[...main.childNodes].map((n) => document.importNode(n, true)));
      // Ссылки между нашими документами – тоже шторкой, остальные – в браузере.
      const DOCS = { "/legal/consent": "Согласие на обработку данных", "/legal/privacy": "Политика обработки данных" };
      body.querySelectorAll("a[href]").forEach((a) => a.addEventListener("click", (e) => {
        e.preventDefault();
        const u = new URL(a.getAttribute("href"), location.href);
        const doc = u.origin === location.origin && DOCS[u.pathname.replace(/\.html$/, "").replace(/\/$/, "")];
        if (doc) openDoc(u.pathname, doc); else P.openLink(u.href);
      }));
    } catch (e) {
      body.replaceChildren(el("p", { text: "Не удалось открыть документ." }),
        el("button", { class: "cta soft", text: "Открыть в браузере", onclick: () => P.openLink(url) }));
    }
  }

  // ---------------------------------------------------------------- старт

  async function boot() {
    P.ready();
    try {
      S.me = await api("GET", "/api/me");
      S.options = S.me.options;
      // Локальная разработка (?dev=tg:1 / ?dev=max:1): подписи как в настоящем мессенджере.
      const pf = S.me.user.platform;
      if (P.name === "web" && (pf === "tg" || pf === "max")) {
        P.label = pf === "tg" ? "Telegram" : "MAX";
        P.other = pf === "tg" ? "MAX" : "Telegram";
      }
    } catch (e) {
      return renderFatal(e);
    }
    if (S.me.profile) {
      renderMain("feed");
      if (S.me.consent_outdated) openConsentUpdate();
    } else renderWelcome();
    // Открыли по ссылке «подключить мессенджер» (startapp=link-КОД).
    const sp = S.me.user.start_param || "";
    if (!S.startHandled && sp.startsWith("link-")) {
      S.startHandled = true;
      openLinkSheet(sp.slice(5));
    }
  }

  // Документы обновились: в анкете появились новые данные. Просим подтвердить согласие заново.
  function openConsentUpdate() {
    const legal = S.me.legal;
    openSheet((close) => el("div", { class: "stack" },
      sheetHead("Мы обновили документы"),
      el("p", { class: "sub" }, "В анкете теперь можно указать сайт, а фото и контакт – взять из мессенджера. Подробности – в ",
        legalLink("согласии на обработку данных", legal.consent_url, "Согласие на обработку данных"), " и ",
        legalLink("политике обработки данных", legal.privacy_url, "Политика обработки данных"), "."),
      el("button", { class: "cta solid", text: "Принимаю", onclick: async () => {
        try { await api("POST", "/api/consent"); S.me.consent_outdated = false; P.haptic("success"); close(); }
        catch (e) { toast(e.message, { error: true }); }
      } }),
      el("button", { class: "cta soft", text: "Напомнить позже", onclick: () => close() }),
    ), { center: true, label: "Мы обновили документы" });
  }

  function renderFatal(e) {
    const outside = e.status === 401;
    mount(el("main", { class: "screen", style: "min-height:100vh;min-height:100dvh;justify-content:center" },
      el("div", { class: "panel pad stack", style: "text-align:center;padding:28px 20px" },
        el("h1", { class: "title", text: outside ? "Открой в мессенджере" : "Не загрузилось" }),
        el("p", { class: "sub", text: outside
          ? "Приложение работает внутри Telegram и MAX – найди бота и нажми «Открыть»."
          : e.message }),
        outside ? null : el("button", { class: "cta solid", text: "Попробовать ещё раз", onclick: boot }),
      ),
    ));
  }

  // ---------------------------------------------------------------- приветствие и согласие (152-ФЗ)

  // Примеры анкет – люди со стоковых фото (Unsplash, свободная лицензия), те же, что в обучении.
  const PEOPLE = {
    liza: "/static/people/liza.jpg",
    vika: "/static/people/vika.jpg",
    artem: "/static/people/artem.jpg",
  };

  function welcomeDeck() {
    const deck = el("div", { class: "wdeck", "aria-hidden": "true" });
    [
      { id: "demo-1", name: "Лиза", role: "дизайн", photo_url: PEOPLE.liza, rot: "0deg", x: "-96px" },
      { id: "demo-2", name: "Артём", role: "разработка", photo_url: PEOPLE.artem, rot: "0deg", x: "0px" },
      { id: "demo-3", name: "Вика", role: "аналитика", photo_url: PEOPLE.vika, rot: "0deg", x: "96px" },
    ].forEach((p) => {
      const shade = el("span", { class: "shade" });
      const card = el("span", { class: "wcard", style: "transform:translateX(" + p.x + ") rotate(" + p.rot + ") scale(" + (p.x === "0px" ? 1 : .9) + ")" },
        el("img", { src: p.photo_url, alt: "", draggable: "false" }), shade,
        el("span", { class: "who" }, el("b", { text: p.name }), el("small", { text: p.role })));
      paintPerson(card, p, shade);
      deck.append(card);
    });
    return deck;
  }

  function renderWelcome() {
    setBack(null);
    const legal = S.me.legal;
    const consent = el("input", { type: "checkbox", id: "consent", "aria-labelledby": "consent-text", "aria-describedby": "consent-err" });
    const err = el("p", { class: "consent-err hidden", id: "consent-err", role: "alert", text: "Отметь согласие, чтобы продолжить" });
    const box = el("label", { class: "check consent", for: "consent" },
      el("span", { class: "cbx" }, consent, icon("check", 16)),
      el("span", { id: "consent-text" },
        "Даю ", legalLink("согласие на обработку персональных данных", legal.consent_url, "Согласие на обработку данных"),
        " и принимаю ", legalLink("политику обработки данных", legal.privacy_url, "Политика обработки данных")));
    consent.addEventListener("change", () => {
      P.haptic("select");
      if (consent.checked) { err.classList.add("hidden"); box.classList.remove("invalid"); }
    });
    const go = el("button", { class: "cta solid", text: "Создать анкету", onclick: () => {
      if (!consent.checked) {
        err.classList.remove("hidden"); box.classList.add("invalid"); P.haptic("error");
        return;
      }
      const u = S.me.user;
      startWizard({ name: u.first_name || "", username: u.contact || "", interests: [] });
    } });
    const perks = [
      ["edit", "Анкета за 2 минуты", "Почти всё – кнопками"],
      ["sparkle", "Подбор по ролям и интересам", "На карточке видно, чем вы подходите"],
      ["lock", "Контакт – только при взаимном лайке", "Удалить данные можно в любой момент"],
    ];
    mount(el("main", { class: "screen welcome" },
      welcomeDeck(),
      el("div", { class: "hello" },
        el("h1", { class: "brandmark", text: "Mate" }),
        el("p", { class: "sub", text: "Сокомандники на хакатон, кейс‑чемпионат или олимпиаду" })),
      el("ul", { class: "panel perks" }, perks.map(([ic, t, sub]) =>
        el("li", {}, el("span", { class: "ic" }, icon(ic, 20)), el("div", {}, el("b", { text: t }), el("span", { text: sub }))))),
      el("div", { class: "footer" },
        box, err, go,
        el("button", { class: "textbtn", text: "У меня уже есть анкета в " + P.other, onclick: () => openLinkSheet("") })),
    ));
  }

  // ---------------------------------------------------------------- одна анкета на человека

  // Ввод кода из другого мессенджера: аккаунт подключается к уже существующей анкете.
  function openLinkSheet(prefill) {
    const input = el("input", { class: "input code-input", id: "f-code", maxlength: "12", autocomplete: "off",
      autocapitalize: "characters", placeholder: "XXXXXXXX", enterkeyhint: "done", "aria-label": "Код" });
    input.value = prefill || "";
    const errorBox = el("p", { class: "field error hidden", role: "alert" });
    const submit = el("button", { class: "cta solid", text: "Подключить" });
    const close = openSheet((close) => el("div", { class: "stack" },
      sheetHead("Код из " + P.other,
        "Открой бота в " + P.other + " → «Моя анкета» → «Подключить " + P.label + "». Там будет код из 8 символов – введи его здесь. Код действует 10 минут.",
        close),
      input, errorBox, submit,
    ), { label: "Подключить анкету" });
    let sending = false;
    const run = async (replace) => {
      if (sending) return; // Enter во время запроса не отправляет код второй раз
      sending = true;
      submit.disabled = true;
      try {
        await api("POST", "/api/link", { code: input.value, replace: !!replace });
        P.haptic("success");
        close();
        toast(P.label + " подключён к твоей анкете");
        S.feed = []; S.feedLoaded = false;
        await boot();
      } catch (e) {
        submit.disabled = false;
        sending = false;
        if (e.data.code === "has_profile") {
          const ok = await confirmSheet({
            title: "Две анкеты?",
            text: "В " + P.label + " у тебя уже есть своя анкета. Чтобы осталась одна – удалим анкету из " + P.label +
              " (вместе с её лайками и мэтчами) и подключим тебя к анкете из " + P.other + ".",
            ok: "Удалить и подключить", danger: true,
          });
          if (ok) return run(true);
          return;
        }
        P.haptic("error");
        errorBox.textContent = e.message; errorBox.classList.remove("hidden");
      }
    };
    submit.addEventListener("click", () => run(false));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(false); });
    if (!prefill) setTimeout(() => input.focus(), 250);
  }

  // Выдать код для подключения второго мессенджера к моей анкете.
  async function openCodeSheet() {
    let r;
    try { r = await api("POST", "/api/link/code"); } catch (e) { return toast(e.message, { error: true }); }
    openSheet((close) => el("div", { class: "stack" },
      sheetHead("Подключить " + P.other,
        "Открой бота в " + P.other + " и на первом экране нажми «У меня уже есть анкета» – введи код. Лента, лайки и мэтчи станут общими, второй анкеты не будет.",
        close),
      el("div", { class: "panel pad", style: "text-align:center" },
        el("p", { class: "code-input", style: "font-size:34px", text: r.code }),
        el("p", { class: "sub foot", style: "margin-top:6px", text: "Действует 10 минут, одноразовый" }),
      ),
      el("button", { class: "cta soft", onclick: () => copy(r.code) }, icon("copy", 18), "Скопировать код"),
      r.link ? el("button", { class: "cta solid", text: "Открыть " + P.other, onclick: () => P.openMessengerLink(r.link) }) : null,
    ), { label: "Подключить " + P.other });
  }

  // ---------------------------------------------------------------- поля анкеты

  const CITY_SUGGEST = ["Новосибирск", "Москва", "Санкт-Петербург", "Томск", "Екатеринбург", "Казань"];
  const UNI_SUGGEST = ["НГУ", "НГТУ", "СГУПС", "НГУЭУ", "СибГУТИ", "НГПУ", "НГМУ", "НГАУ"];
  const INTEREST_SUGGEST = ["python", "ML", "аналитика", "данные", "frontend", "backend", "мобильная разработка",
    "дизайн", "figma", "ui", "продукт", "маркетинг", "финансы", "экономика", "нейросети", "gamedev",
    "кибербезопасность", "выступления", "IT", "стартапы"];
  const MAX_INTERESTS = 10;

  // Справочник городов России (≈1100 названий, крупные – первыми). Город выбирают из списка.
  let CITIES = null;
  async function loadCities() {
    if (!CITIES) {
      try { CITIES = (await api("GET", "/api/cities")).items || []; } catch (e) { CITIES = null; throw e; }
    }
    return CITIES;
  }
  const cityKey = (s) => (s || "").trim().toLowerCase().replace(/ё/g, "е")
    .replace(/^(г\.|г |город )\s*/, "").replace(/[\s\-\u2010\u2013\u2014]+/g, "-").replace(/^[-. ]+|[-. ]+$/g, "");
  const CITY_ALIASES = { "спб": "Санкт-Петербург", "питер": "Санкт-Петербург", "мск": "Москва", "нск": "Новосибирск" };
  function cityCanonical(s) {
    const k = cityKey(s);
    if (!k) return "";
    return (CITIES || []).find((c) => cityKey(c) === k) || CITY_ALIASES[k] || "";
  }
  function cityMatches(q, limit) {
    const k = cityKey(q);
    if (!k || !CITIES) return [];
    const starts = [], inside = [];
    for (const c of CITIES) {
      const ck = cityKey(c);
      if (ck.startsWith(k)) { starts.push(c); if (starts.length >= limit) break; }
      else if (inside.length < limit && ck.includes(k)) inside.push(c);
    }
    if (CITY_ALIASES[k] && !starts.includes(CITY_ALIASES[k])) starts.unshift(CITY_ALIASES[k]);
    return starts.concat(inside).slice(0, limit);
  }

  // Поле города: подсказки выпадают списком под полем, принять можно только город из справочника.
  function cityField(d, errors) {
    const input = el("input", { class: "input", id: "f-city", role: "combobox", "aria-autocomplete": "list",
      "aria-expanded": "false", "aria-controls": "f-city-list", placeholder: "Начни вводить, например: Томск",
      autocomplete: "off", autocapitalize: "words", enterkeyhint: "done", maxlength: "60",
      "aria-invalid": errors.city ? "true" : null, "aria-describedby": "h-city" });
    input.value = d.cityRaw !== undefined ? d.cityRaw : (d.city || "");
    const list = el("ul", { class: "suggest hidden", id: "f-city-list", role: "listbox", "aria-label": "Города" });
    const note = el("div", { class: errors.city ? "error" : "hint", id: "h-city",
      text: errors.city || (d.city ? "" : "Только города России из справочника") });
    const chips = el("div", { class: "chips" });
    let items = [], active = -1;

    const close = () => { list.classList.add("hidden"); input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1; };
    const syncChips = () => chips.replaceChildren(...(input.value.trim() && !d.city ? [] : CITY_SUGGEST.map((c) =>
      el("button", { class: "soft pill", type: "button", text: c, "aria-pressed": String(d.city === c), onclick: () => pick(c) }))));
    const pick = (c) => {
      d.city = c; d.cityRaw = c; input.value = c;
      input.removeAttribute("aria-invalid"); note.className = "hint"; note.textContent = "";
      close(); syncChips(); P.haptic("select");
    };
    const draw = () => {
      const q = input.value.trim();
      if (!q || d.city === input.value) return close();
      items = cityMatches(q, 6);
      list.replaceChildren(...(items.length ? items.map((c, i) => {
        const k = cityKey(q), at = cityKey(c).indexOf(k);
        const label = at >= 0 ? [c.slice(0, at), el("b", { text: c.slice(at, at + k.length) }), c.slice(at + k.length)] : [c];
        return el("li", { role: "option", id: "f-city-o" + i, "aria-selected": String(i === active),
          onpointerdown: (e) => e.preventDefault(), onclick: () => pick(c) }, ...label);
      }) : [el("li", { class: "none", text: "Такого города нет в справочнике" })]));
      list.classList.remove("hidden");
      input.setAttribute("aria-expanded", "true");
      if (active >= 0) input.setAttribute("aria-activedescendant", "f-city-o" + active); else input.removeAttribute("aria-activedescendant");
    };
    input.addEventListener("input", () => {
      d.cityRaw = input.value;
      d.city = cityCanonical(input.value);
      if (note.className !== "error") note.textContent = d.city ? "" : "Только города России из справочника";
      active = -1; draw(); syncChips();
    });
    input.addEventListener("focus", draw);
    input.addEventListener("blur", () => setTimeout(close, 150));
    input.addEventListener("keydown", (e) => {
      if (list.classList.contains("hidden") || !items.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        draw();
      } else if (e.key === "Enter") {
        e.preventDefault(); pick(items[Math.max(active, 0)]);
      } else if (e.key === "Escape") { close(); }
    });
    syncChips();
    return el("div", { class: "field" + (errors.city ? " invalid" : "") },
      el("label", { class: "k", for: "f-city", text: "Город" }), input, list, note, chips);
  }

  // Роль: из списка или своя – в плашке «Другое».
  function roleField(d, errors, rerender) {
    const roles = S.options.roles;
    const known = roles.find((r) => r.toLowerCase() === (d.role || "").trim().toLowerCase());
    const other = !!d.roleOther || (!!(d.role || "").trim() && !known);
    let own = null;
    if (other) {
      own = el("input", { class: "input", id: "f-role-own", placeholder: "Например: продакт, юрист, 3D-художник",
        maxlength: String((S.options.limits || {}).role || 40), autocomplete: "off", enterkeyhint: "done",
        "aria-invalid": errors.role ? "true" : null });
      own.value = known ? "" : (d.role || "");
      own.addEventListener("input", () => { d.role = own.value; });
    }
    return el("div", { class: "field" + (errors.role ? " invalid" : "") },
      el("div", { class: "k", id: "l-role", text: "Твоя роль в команде" }),
      el("div", { class: "chips", role: "group", "aria-labelledby": "l-role" },
        roles.map((r) => el("button", { class: "soft pill", type: "button", text: cap(r), "aria-pressed": String(!other && known === r),
          onclick: () => { d.role = r; d.roleOther = false; P.haptic("select"); rerender(); } })),
        el("button", { class: "soft pill", type: "button", "aria-pressed": String(other),
          onclick: () => { if (!other) { d.roleOther = true; d.role = ""; P.haptic("select"); rerender("f-role-own"); } } },
          icon("plus", 16), "Другое")),
      other ? el("label", { class: "k", for: "f-role-own", style: "margin-top:4px", text: "Как называется твоя роль" }) : null,
      own,
      errors.role ? el("div", { class: "error", text: errors.role }) : null,
    );
  }

  // Каждое поле – функция (draft, errors, rerender) → элемент.
  function textField(key, label, { placeholder, hint, suggest, multiline, optional, inputmode } = {}) {
    return (d, errors) => {
      const limit = (S.options.limits || {})[key] || 200;
      const counter = el("div", { class: "counter" });
      const input = el(multiline ? "textarea" : "input", {
        class: "input", id: "f-" + key, placeholder: placeholder || "", maxlength: String(limit),
        autocomplete: "off", inputmode: inputmode || null, enterkeyhint: "next",
        "aria-invalid": errors[key] ? "true" : null, "aria-describedby": errors[key] || hint ? "h-" + key : null,
      });
      input.value = d[key] || "";
      const pills = [];
      const sync = () => {
        d[key] = input.value;
        counter.textContent = input.value.length + " / " + limit;
        pills.forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === input.value)));
      };
      input.addEventListener("input", sync);
      if (suggest) suggest.forEach((s) => pills.push(el("button", { class: "soft pill", type: "button", text: s,
        onclick: () => { input.value = s; sync(); P.haptic("select"); } })));
      sync();
      return el("div", { class: "field" + (errors[key] ? " invalid" : "") },
        el("label", { class: "k", for: "f-" + key, text: label + (optional ? " · необязательно" : "") }),
        input,
        pills.length ? el("div", { class: "chips" }, pills) : null,
        errors[key] ? el("div", { class: "error", id: "h-" + key, text: errors[key] })
          : (hint ? el("div", { class: "hint", id: "h-" + key, text: hint }) : null),
        multiline ? counter : null,
      );
    };
  }

  function choiceField(key, label, getOptions, { onPick } = {}) {
    return (d, errors, rerender) => el("div", { class: "field" + (errors[key] ? " invalid" : "") },
      el("div", { class: "k", id: "l-" + key, text: label }),
      el("div", { class: "chips", role: "group", "aria-labelledby": "l-" + key }, getOptions(d).map((o) => {
        const value = typeof o === "object" ? o.value : o;
        const text = typeof o === "object" ? o.label : cap(o);
        return el("button", {
          class: "soft pill", type: "button", text, "aria-pressed": String(d[key] === value),
          onclick: () => { d[key] = value; if (onPick) onPick(d, o); P.haptic("select"); rerender(); },
        });
      })),
      errors[key] ? el("div", { class: "error", text: errors[key] }) : null,
    );
  }

  function interestsField(d, errors, rerender) {
    d.interests = d.interests || [];
    const has = (x) => d.interests.some((i) => i.toLowerCase() === x.toLowerCase());
    const add = (raw) => {
      raw.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).forEach((s) => {
        if (d.interests.length < MAX_INTERESTS && !has(s) && s.length <= 40) d.interests.push(s);
      });
    };
    const input = el("input", { class: "input", id: "f-interests", placeholder: "Например: python, Цифровой прорыв", enterkeyhint: "done", autocomplete: "off" });
    const commit = () => { if (input.value.trim()) { add(input.value); input.value = ""; P.haptic("select"); rerender("f-interests"); } };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); commit(); } });
    input.addEventListener("blur", () => { if (input.value.trim()) { add(input.value); input.value = ""; rerender(); } });
    return el("div", { class: "field" + (errors.interests ? " invalid" : "") },
      el("label", { class: "k", for: "f-interests", text: "Твои интересы · " + d.interests.length + " из " + MAX_INTERESTS }),
      d.interests.length ? el("div", { class: "chips" }, d.interests.map((t, i) =>
        el("span", { class: "tagx" }, t, el("button", { type: "button", "aria-label": "Убрать " + t, text: "×",
          onclick: () => { d.interests.splice(i, 1); rerender(); } })))) : null,
      el("div", { class: "row" }, el("div", { class: "grow" }, input),
        el("button", { class: "solid ib", type: "button", "aria-label": "Добавить интерес", style: "width:52px;height:52px", onclick: commit }, icon("plus", 22))),
      errors.interests ? el("div", { class: "error", text: errors.interests }) : null,
      el("div", { class: "k", style: "margin-top:8px", text: "Популярное" }),
      el("div", { class: "chips" }, INTEREST_SUGGEST.filter((s) => !has(s)).map((s) =>
        el("button", { class: "soft pill", type: "button", text: "+ " + s, disabled: d.interests.length >= MAX_INTERESTS,
          onclick: () => { add(s); P.haptic("select"); rerender(); } }))),
    );
  }

  const FIELDS = {
    name: textField("name", "Имя", { placeholder: "Как к тебе обращаться" }),
    city: cityField,
    university: textField("university", "Вуз", { placeholder: "Например, НГУ", suggest: UNI_SUGGEST }),
    degree: choiceField("degree", "Уровень образования", () => S.options.degrees, {
      onPick: (d, o) => { if (d.course && d.course > o.max_course) d.course = null; },
    }),
    course: (d, errors, rerender) => {
      const deg = S.options.degrees.find((x) => x.value === d.degree);
      if (!deg) return null;
      const list = Array.from({ length: deg.max_course }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
      return choiceField("course", "Курс", () => list)(d, errors, rerender);
    },
    direction: textField("direction", "Направление подготовки", { placeholder: "Например, Прикладная информатика" }),
    role: roleField,
    looking_for: choiceField("looking_for", "Для чего ищешь команду", () => S.options.looking_for),
    interests: interestsField,
    about: textField("about", "О себе", { multiline: true, optional: true, placeholder: "Опыт, что умеешь, какую команду ищешь" }),
    github: textField("github", "GitHub", { optional: true, placeholder: "github.com/username", inputmode: "url" }),
    website: textField("website", "Сайт или портфолио", { optional: true, placeholder: "example.com", inputmode: "url",
      hint: "Behance, Dribbble, личный сайт – любая ссылка на твои работы" }),
    username: textField("username", "Контакт для связи", {
      placeholder: "Телефон, e-mail или ник в другом мессенджере",
      hint: "Увидит только тот, с кем у тебя взаимный лайк",
    }),
    contact: contactInfo,
  };

  // Контакт берём из мессенджера сами. Поле для ввода – только тем, у кого нет @username.
  const contactAuto = () => S.me.user.contact || "";
  function contactInfo() {
    return el("div", { class: "field" },
      el("div", { class: "k", text: "Контакт для связи" }),
      el("div", { class: "auto-contact" }, icon("lock", 18),
        el("div", { class: "grow" }, el("b", { text: contactAuto() }),
          el("span", { text: "Берём из " + P.label + " сами. Сменишь ник там – обновится и здесь. Увидит только тот, с кем лайк взаимный" }))));
  }

  const requiredKeys = () => ["name", "city", "university", "degree", "course", "direction", "role", "looking_for", "interests"]
    .concat(contactAuto() ? [] : ["username"]);

  function localErrors(d, keys) {
    const errors = {};
    const required = requiredKeys();
    keys.forEach((key) => {
      if (!required.includes(key)) return;
      const v = d[key];
      if (key === "city" && !d.city) {
        errors.city = (d.cityRaw || "").trim() ? "Выбери город из списка" : "Заполни это поле";
      } else if (key === "city" && CITIES && !cityCanonical(d.city)) {
        errors.city = "Выбери город из списка";
      } else if (key === "role" && !(v || "").trim()) {
        errors.role = d.roleOther ? "Напиши, как называется твоя роль" : "Выбери вариант";
      } else if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "string" && !v.trim())) {
        errors[key] = key === "interests" ? "Добавь хотя бы один интерес"
          : (["degree", "course", "looking_for"].includes(key) ? "Выбери вариант" : "Заполни это поле");
      }
    });
    return errors;
  }

  function payload(d, extra) {
    const keys = ["name", "city", "university", "degree", "course", "direction", "role", "looking_for", "interests", "about", "github", "website", "username"];
    const out = {};
    keys.forEach((key) => { out[key] = typeof d[key] === "string" ? d[key].trim() : d[key]; });
    return Object.assign(out, extra || {});
  }

  function fieldsPanel(keys, draft, errors, rerender) {
    return el("div", { class: "panel pad" }, keys.map((key) => FIELDS[key](draft, errors, rerender)).filter(Boolean));
  }

  // ---------------------------------------------------------------- визард

  function wizardSteps() {
    const steps = [
      { title: "Как тебя зовут", sub: "Имя и город увидят другие участники", fields: ["name", "city"] },
      { title: "Учёба", sub: "Помогает искать людей из своего вуза", fields: ["university", "degree", "course", "direction"] },
      { title: "Команда", sub: "Разработчику подбираем аналитиков, дизайнеров, экономистов – и наоборот", fields: ["role", "looking_for"] },
      { title: "Интересы", sub: "Темы и конкретные соревнования. Чем больше общих – тем выше человек в ленте", fields: ["interests"] },
      { title: "О себе", sub: "Можно пропустить, но с описанием лайкают чаще", fields: ["about", "github", "website"] },
    ];
    if (!contactAuto()) {
      steps.push({ title: "Как с тобой связаться", fields: ["username"],
        sub: "В " + P.label + " у тебя не задано имя пользователя (@username), поэтому контакт впиши сам. Его увидит только тот, с кем лайк взаимный" });
    }
    steps.push({ title: "Фото", kind: "photo", fields: [],
      sub: "Карточка возьмёт цвет фотографии, а анкеты с фото лайкают охотнее" });
    steps.push({ title: "Проверь анкету", kind: "preview", fields: [],
      sub: "Так тебя увидят в ленте. Нажми на карточку, чтобы открыть её целиком" });
    return steps;
  }

  const canUseMessengerPhoto = () => ["tg", "max"].includes(S.me.user.platform);

  // Фото профиля из мессенджера: сервер достаёт его сам и отдаёт картинкой.
  async function fetchMessengerPhoto() {
    let res;
    try { res = await fetch("/api/messenger-photo", { headers: authHeaders() }); }
    catch (e) { throw new ApiError(0, { detail: "Нет соединения. Проверь интернет и попробуй ещё раз" }); }
    if (!res.ok) {
      let data = null;
      try { data = await res.json(); } catch (e) { /* без текста */ }
      throw new ApiError(res.status, data);
    }
    return res.blob();
  }

  // Фото с камеры телефона бывает 8–15 МБ и с EXIF (координаты съёмки). Пересобираем его
  // на устройстве: длинная сторона до 1600 px, JPEG – так оно лёгкое и без метаданных.
  async function shrinkPhoto(file) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!blob) throw new Error("toBlob");
    return blob;
  }

  function pickImageFile(onFile) {
    const input = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", style: "display:none" });
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      let photo = file;
      try { photo = await shrinkPhoto(file); }
      catch (e) { /* старый браузер – отправим как есть, сервер сам уберёт метаданные */ }
      if (photo.size > 5 * 1024 * 1024) return toast("Фото больше 5 МБ – выбери другое");
      onFile(photo);
    });
    document.body.append(input);
    input.click();
  }

  async function startWizard(draft) {
    try { await loadCities(); } catch (e) { return toast(e.message, { error: true }); }
    P.closingConfirmation(true);
    const STEPS = wizardSteps();
    let step = 0;
    let errors = {};
    let busy = false;

    const setPhoto = async (blob) => {
      if (draft.photo_url) URL.revokeObjectURL(draft.photo_url);
      draft.photoBlob = blob;
      draft.photo_url = blob ? URL.createObjectURL(blob) : "";
      if (draft.photo_url) await photoTone(draft.photo_url);
      render();
    };

    const fromMessenger = async (btn) => {
      btn.disabled = true;
      try {
        await setPhoto(await fetchMessengerPhoto());
        P.haptic("success");
      } catch (e) {
        btn.disabled = false;
        P.haptic("error");
        toast(e.message, { error: true });
      }
    };

    const save = async (next, extra) => {
      if (busy) return;
      busy = true; next.disabled = true;
      try {
        await api("PUT", "/api/profile", payload(draft, Object.assign({ consent: true }, extra)));
        P.closingConfirmation(false);
        if (draft.photoBlob) {
          const fd = new FormData();
          fd.append("file", draft.photoBlob, "photo." + ((draft.photoBlob.type || "image/jpeg").split("/")[1] || "jpg"));
          try { await api("POST", "/api/profile/photo", fd); }
          catch (e) { toast("Анкета сохранена, а фото не загрузилось – добавь его в «Моей анкете»"); }
        }
        P.haptic("success");
        S.me = await api("GET", "/api/me");
        renderMain("feed");
      } catch (e) {
        busy = false; next.disabled = false;
        if (e.status === 409 && e.data.code === "duplicate") return duplicateSheet(e.data, () => save(next, { force_new: true }));
        if (e.status === 422 && e.errors) {
          errors = e.errors;
          const first = STEPS.findIndex((st) => st.fields.some((f) => errors[f]));
          if (first >= 0) step = first;
          P.haptic("error");
          toast(e.message, { error: true });
          return render();
        }
        toast(e.message, { error: true });
      }
    };

    const back = () => { if (step === 0) return renderWelcome(); step -= 1; errors = {}; render(); };

    const photoBody = () => {
      const p = previewProfile(draft);
      const frame = el("div", { class: "photo-frame" });
      if (draft.photo_url) frame.append(el("img", { src: draft.photo_url, alt: "Твоё фото" }));
      else frame.append(el("span", { class: "letter", "aria-hidden": "true", text: initial(p.name) }), el("span", { class: "hint" }, icon("image", 22), "Фото пока нет"));
      paintPerson(frame, p, null);
      const mBtn = canUseMessengerPhoto() ? el("button", { class: "cta soft", type: "button" }, icon("user", 20), "Взять фото из " + P.label) : null;
      if (mBtn) mBtn.addEventListener("click", () => fromMessenger(mBtn));
      return el("div", { class: "stack photo-step" }, frame,
        el("div", { class: "stack", style: "gap:8px" },
          mBtn,
          el("button", { class: "cta soft", type: "button", onclick: () => pickImageFile((f) => { setPhoto(f); P.haptic("select"); }) },
            icon("camera", 20), draft.photo_url ? "Выбрать другое фото" : "Загрузить с устройства"),
          draft.photo_url ? el("button", { class: "textbtn", type: "button", text: "Убрать фото", onclick: () => setPhoto(null) }) : null));
    };

    const previewBody = () => {
      const p = previewProfile(draft);
      return el("div", { class: "stack" },
        el("div", { class: "preview-deck" }, personCard({ profile: p }, { onOpen: () => openPerson(p, { contact: true }) }).card),
        el("div", { class: "auto-contact" }, icon("lock", 18),
          el("div", { class: "grow" }, el("b", { text: p.contact }),
            el("span", { text: contactAuto() ? "Контакт из " + P.label + ". Откроется только при взаимном лайке" : "Откроется только при взаимном лайке" }))));
    };

    let shownStep = -1;
    const render = (focusId) => {
      const s = STEPS[step];
      setBack(back);
      const isLast = step === STEPS.length - 1;
      const next = el("button", { class: "cta solid", text: isLast ? "Опубликовать анкету"
        : s.kind === "photo" && !draft.photo_url ? "Продолжить без фото" : "Далее" });
      next.addEventListener("click", () => {
        if (isLast) return save(next);
        errors = localErrors(draft, s.fields);
        if (Object.keys(errors).length) { P.haptic("error"); return render(); }
        step += 1; errors = {}; render();
        window.scrollTo(0, 0);
      });
      const body = s.kind === "photo" ? photoBody()
        : s.kind === "preview" ? previewBody()
        : fieldsPanel(s.fields, draft, errors, (id) => keepScroll(() => render(id)));
      mount(el("main", { class: "screen" },
        el("div", { class: "wizard-top" },
          el("button", { class: "soft ib", "aria-label": "Назад", onclick: back }, icon("back", 22)),
          el("div", { class: "progress", role: "progressbar", "aria-label": "Шаг " + (step + 1) + " из " + STEPS.length,
            "aria-valuemin": "1", "aria-valuemax": String(STEPS.length), "aria-valuenow": String(step + 1) },
            el("i", { style: "width:" + Math.round(((step + 1) / STEPS.length) * 100) + "%" })),
          el("span", { class: "n", text: (step + 1) + "/" + STEPS.length }),
        ),
        el("div", { style: "padding:6px 6px 0" },
          el("h1", { class: "title", id: "wizard-title", tabindex: "-1", text: s.title }),
          el("p", { class: "sub", style: "margin-top:6px", text: s.sub }),
        ),
        body,
        el("div", { class: "footer" }, next),
      ));
      if (focusId) { const f = document.getElementById(focusId); if (f) f.focus(); }
      else if (shownStep !== step && shownStep !== -1) {
        // Новый шаг: читалка экрана начинает с его заголовка, а не теряет место.
        const h = document.getElementById("wizard-title"); if (h) h.focus({ preventScroll: true });
      }
      shownStep = step;
    };
    render();
  }

  // Анкета с тем же контактом уже есть в другом мессенджере.
  function duplicateSheet(info, forceSave) {
    P.haptic("warning");
    openSheet((close) => el("div", { class: "stack" },
      sheetHead("Уже с нами?"),
      el("p", {}, "В ", el("b", { text: info.platform }), " есть анкета с тем же контактом ",
        el("b", { text: info.contact }), ". Чтобы не было двух анкет, подключи её: в " + info.platform +
        " открой бота → «Моя анкета» → «Подключить " + P.label + "» и введи код здесь."),
      el("button", { class: "cta solid", text: "Ввести код", onclick: () => { close(); openLinkSheet(""); } }),
      el("button", { class: "cta soft", text: "Это не я – создать анкету", onclick: () => { close(); forceSave(); } }),
    ), { center: true, label: "Уже с нами?" });
  }

  function previewProfile(d) {
    return {
      id: "me-preview", name: (d.name || "").trim() || "Без имени", university: d.university, degree: d.degree, course: d.course,
      direction: d.direction, city: d.city, role: (d.role || "").trim(), looking_for: d.looking_for,
      interests: d.interests || [], about: d.about, github: d.github, website: d.website,
      contact: contactAuto() || (d.username || "").trim(), photo_url: d.photo_url || "",
    };
  }

  // Фото для готовой анкеты: с устройства или из мессенджера, загружается сразу.
  function photoPicker(after) {
    return () => pickImageFile((file) => uploadPhoto(file, after));
  }
  function messengerPhotoPicker(after) {
    return async () => {
      toast("Беру фото из " + P.label + "…");
      try { await uploadPhoto(await fetchMessengerPhoto(), after); }
      catch (e) { P.haptic("error"); toast(e.message, { error: true }); }
    };
  }
  async function uploadPhoto(blob, after) {
    const fd = new FormData();
    fd.append("file", blob, "photo." + ((blob.type || "image/jpeg").split("/")[1] || "jpg"));
    toast("Загружаю фото…");
    try {
      const r = await api("POST", "/api/profile/photo", fd);
      S.me.profile.photo_url = r.photo_url;
      await photoTone(r.photo_url);
      P.haptic("success");
      toast("Фото обновлено");
      after();
    } catch (e) { toast(e.message, { error: true }); }
  }

  // ---------------------------------------------------------------- карточка человека

  // item: { profile, reasons?, explain? }. Без колбэков – карточка-превью без кнопок.
  function personCard(item, { onLike, onSkip, onLetter, onOpen, demo } = {}) {
    const p = item.profile;
    const chips = reasonChips(item.reasons);
    const parts = metaParts(p);
    const card = el("article", { class: "pcard", "aria-label": [p.name].concat(parts).join(", ") });
    const grad = el("div", { class: "grad", "aria-hidden": "true" });
    if (p.photo_url) {
      card.append(el("img", { class: "csh", src: p.photo_url, alt: "Фото: " + p.name, draggable: "false" }));
    } else {
      card.append(el("span", { class: "initials", "aria-hidden": "true", text: initial(p.name) }));
    }
    card.append(grad);
    if (demo) card.append(el("span", { class: "chip corner" }, "Пример анкеты"));
    const stamps = [
      el("span", { class: "stamp like", "aria-hidden": "true" }, icon("heart", 18, { fill: "currentColor" }), "Лайк"),
      el("span", { class: "stamp nope", "aria-hidden": "true" }, icon("close", 18), "Мимо"),
    ];
    card.append(...stamps);

    const name = onOpen
      ? el("h2", {}, el("button", { class: "who", type: "button", "aria-label": p.name + " – вся анкета", onclick: onOpen }, p.name, icon("right", 20)))
      : el("h2", { text: p.name });

    card.append(el("div", { class: "info" },
      name,
      parts.length ? metaLine(parts) : null,
      chips.length ? el("p", { class: "why" }, el("span", { class: "sr", text: "Почему подходит: " }),
        // Каждая причина целиком: строка переносится только между ними.
        chips.flatMap((c, i) => (i ? [" · "] : []).concat(el("span", { class: "nw", text: c })))) : null,
      actionBar(p, { onSkip, onLike, onLetter }),
    ));
    paintPerson(card, p, grad);
    return { card, stamps };
  }

  // «Пропустить» · «Лайк» · «Написать с лайком». Главная – одна, «Лайк».
  function actionBar(p, { onSkip, onLike, onLetter }) {
    if (!onSkip && !onLike && !onLetter) return null;
    return el("div", { class: "actbar" },
      onSkip ? el("button", { class: "round", type: "button", "aria-label": "Пропустить – " + p.name, onclick: onSkip }, icon("close", 22)) : null,
      onLike ? el("button", { class: "like", type: "button", "aria-label": "Лайк – " + p.name, onclick: onLike }, icon("heart", 20, { fill: "currentColor" }), "Лайк") : null,
      onLetter ? el("button", { class: "round", type: "button", "aria-label": "Написать сообщение с лайком – " + p.name, onclick: onLetter }, icon("send", 22)) : null,
    );
  }

  function attachSwipe(card, stampLike, stampNope, onSwipe, onTap) {
    let startX = 0, startY = 0, dx = 0, active = false, horizontal = null, moved = false;
    card.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || e.target.closest("a,button,input,textarea")) return;
      active = true; horizontal = null; moved = false; startX = e.clientX; startY = e.clientY; dx = 0;
      card.classList.remove("nudgeR", "nudgeL"); // анимация подсказки иначе перебивает движение за пальцем
    });
    card.addEventListener("pointermove", (e) => {
      if (!active) return;
      const mx = e.clientX - startX, my = e.clientY - startY;
      if (horizontal === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
        moved = true;
        horizontal = Math.abs(mx) > Math.abs(my);
        if (horizontal) { card.setPointerCapture(e.pointerId); card.classList.add("dragging"); }
      }
      if (!horizontal) return;
      dx = mx;
      card.style.transform = "translateX(" + dx + "px) rotate(" + dx / 40 + "deg)";
      stampLike.style.opacity = String(Math.max(0, Math.min(1, dx / 90)));
      stampNope.style.opacity = String(Math.max(0, Math.min(1, -dx / 90)));
    });
    const end = (e) => {
      if (!active) return;
      active = false;
      card.classList.remove("dragging");
      if (horizontal && Math.abs(dx) > 110) { onSwipe(dx > 0 ? "right" : "left"); return; }
      card.style.transform = ""; stampLike.style.opacity = ""; stampNope.style.opacity = "";
      if (!moved && onTap && e.type === "pointerup") onTap();
    };
    card.addEventListener("pointerup", end);
    card.addEventListener("pointercancel", end);
  }

  function flyOut(card, stamps, dir) {
    const out = dir === "right" ? 1 : -1;
    card.classList.remove("dragging", "nudgeR", "nudgeL");
    stamps[out > 0 ? 0 : 1].style.opacity = "1";
    card.style.transform = "translateX(" + out * 130 + "%) rotate(" + out * 5 + "deg)";
    card.style.opacity = "0";
  }

  // Контакт: «Написать» (ник в Telegram) и «Скопировать».
  function contactRow(p, onColor) {
    const c = (p.contact || "").trim();
    const nick = /^@?([A-Za-z0-9_]{5,32})$/.exec(c);
    const canOpenTg = nick && P.name === "tg";
    return el("div", { class: "row" },
      el("p", { class: "grow", style: "font-size:var(--fs-body);font-weight:500;overflow-wrap:anywhere", text: c }),
      canOpenTg ? el("button", { class: (onColor ? "glass-light" : "solid") + " pill", text: "Написать",
        onclick: () => P.openMessengerLink("https://t.me/" + nick[1]) }) : null,
      el("button", { class: (onColor ? "glass" : "soft") + " ib", "aria-label": "Скопировать контакт", onclick: () => copy(c) }, icon("copy", 18)),
    );
  }

  // Анкета целиком: карточка раскрывается на весь экран, весь экран – в цвете фото.
  function openPerson(p, o) {
    o = o || {};
    const view = el("div", { class: "pview", role: "dialog", "aria-modal": "true", "aria-label": "Анкета: " + p.name, tabindex: "-1" });
    const photo = el("div", { class: "photo" });
    if (p.photo_url) {
      photo.append(el("img", { class: "csh", src: p.photo_url, alt: "Фото: " + p.name }));
    } else {
      photo.append(el("span", { class: "initials", "aria-hidden": "true", text: initial(p.name) }));
    }
    photo.append(el("div", { class: "grad", "aria-hidden": "true" }));
    let close = () => {};
    const shared = new Set(((o.reasons && o.reasons.shared_interests) || []).map((x) => x.toLowerCase()));
    const sec = (title, ...kids) => el("section", { class: "sec" }, el("h2", { class: "k", text: title }), ...kids);
    const study = [studyLine(p), p.direction].filter(Boolean).join("\n");
    const body = el("div", { class: "body" },
      el("div", { style: "text-align:center" },
        el("h1", { text: p.name }),
        metaLine(metaParts(p)),
      ),
      o.message ? sec("Письмо от " + p.name, el("p", { text: o.message })) : null,
      o.myMessage ? sec("Твоё сообщение", el("p", { text: o.myMessage })) : null,
      o.reasons ? sec("Почему подходит", el("p", { text: reasonList(o.reasons, o.explainText).join("\n") })) : null,
      p.interests && p.interests.length ? sec("Интересы", el("div", { class: "tags" }, p.interests.map((t) =>
        el("span", { class: "glass chip tag" + (shared.has(t.toLowerCase()) ? " shared" : ""), text: t })))) : null,
      p.about ? sec("О себе", el("p", { text: p.about })) : null,
      study ? sec("Учёба", el("p", { text: study })) : null,
      p.city ? sec("Город", el("p", { text: p.city })) : null,
      p.github ? sec("GitHub", el("p", {}, el("a", { href: p.github, text: p.github.replace(/^https?:\/\//, ""),
        onclick: (e) => { e.preventDefault(); P.openLink(p.github); } }))) : null,
      p.website ? sec("Сайт", el("p", {}, el("a", { href: p.website, text: p.website.replace(/^https?:\/\//, ""),
        rel: "noopener nofollow", onclick: (e) => { e.preventDefault(); P.openLink(p.website); } }))) : null,
      o.contact && p.contact ? sec("Контакт", contactRow(p, true)) : null,
      S.me.profile && p.id && p.id !== S.me.profile.id
        ? el("button", { class: "textbtn report-link", type: "button", onclick: () => openReport(p) }, icon("flag", 16), "Пожаловаться на анкету")
        : null,
    );
    view.append(photo,
      el("div", { class: "bar" }, el("button", { class: "ib", "aria-label": "Закрыть анкету", onclick: () => close() }, icon("back", 22))),
      body);
    if (o.onLike) {
      view.append(el("div", { class: "dock" }, el("div", {}, actionBar(p, { onSkip: o.onSkip, onLike: o.onLike, onLetter: o.onLetter }))));
    }
    paintPerson(view, p, null);
    close = pushLayer(view, o.onClose);
    view.focus({ preventScroll: true });
    return close;
  }

  // ---------------------------------------------------------------- основной экран

  function meButton() {
    const p = S.me.profile;
    const b = el("button", { class: "navy ib me-btn", "aria-label": "Моя анкета", onclick: () => renderMain("profile") });
    if (p.photo_url) b.append(el("img", { src: p.photo_url, alt: "" }));
    else b.textContent = initial(p.name);
    return b;
  }

  function pageHead(title, sub) {
    return el("header", { class: "topbar" }, meButton(),
      el("div", { class: "grow" },
        el("h1", { class: "title", text: title }),
        sub ? el("p", { class: "sub foot", text: sub }) : null));
  }

  // Какие мэтчи человек уже видел – чтобы значок на вкладке показывал только новые.
  const seenKey = () => "mate.seenMatches." + ((S.me.profile && S.me.profile.id) || "");
  function seenMatches() {
    try { return new Set(JSON.parse(localStorage.getItem(seenKey()) || "[]")); } catch (e) { return null; }
  }
  function markMatchesSeen(ids) {
    try { localStorage.setItem(seenKey(), JSON.stringify(ids)); } catch (e) { /* без хранилища – значок как раньше */ }
  }

  function tabbar() {
    const tabs = [["events", "События", "calendar"], ["feed", "Люди", "people"], ["matches", "Мэтчи", "chats"]];
    const seen = seenMatches();
    const total = (S.me.stats || {}).matches || 0;
    const m = seen ? Math.max(0, total - seen.size) : total;
    return el("nav", { class: "tabbar", "aria-label": "Разделы" }, tabs.map(([id, label, ic]) =>
      el("button", { class: "tab", "aria-current": (S.tab === id || (S.tab === "profile" && S.prevTab === id)) ? "page" : null,
        onclick: () => { if (S.tab !== id) { P.haptic("select"); renderMain(id); } } },
        icon(ic, 22), label,
        id === "matches" && m ? el("span", { class: "badge", text: String(m) }) : null,
        id === "matches" && m ? el("span", { class: "sr", text: ", новых мэтчей: " + m }) : null)));
  }

  function renderMain(tab) {
    if ($toast.classList.contains("error")) $toast.classList.remove("show"); // ошибка прошлого экрана не висит на новом
    closeAllSheets();
    P.closingConfirmation(false);
    const next = tab || S.tab;
    if (next === "profile" && S.tab !== "profile") S.prevTab = S.tab;
    S.tab = next;
    setBack(S.tab === "profile" ? () => renderMain(S.prevTab || "feed") : null);
    const content = el("main", { class: "screen with-tabs" + (S.tab === "feed" ? " feed" : "") });
    mount(content, tabbar());
    if (S.tab === "feed") renderFeed(content);
    else if (S.tab === "events") renderEvents(content);
    else if (S.tab === "matches") renderMatches(content);
    else renderProfile(content);
  }

  async function refreshMe() {
    try { S.me = await api("GET", "/api/me"); } catch (e) { /* не критично */ }
  }

  // ---------------------------------------------------------------- лента

  const MODES = [
    ["all", "Все", () => "Подбор сам отсортирует людей по совместимости"],
    ["university", "Мой вуз", (p) => p.university || "Вуз не указан"],
    ["city", "Мой город", (p) => p.city || "Город не указан"],
  ];

  const pendingSwipes = new Set();
  async function loadFeed() {
    const r = await api("GET", "/api/feed");
    // Тех, по кому свайп ещё летит на сервер, обратно в колоду не берём.
    const known = new Set(S.feed.map((i) => i.profile.id).concat([...pendingSwipes]));
    S.feed = S.feed.concat(r.items.filter((i) => !known.has(i.profile.id)));
    S.feedRemaining = r.remaining;
    S.feedSkipped = r.skipped;
    S.me.search_mode = r.search_mode;
    S.feedEvent = r.event || null;
    S.me.event_id = r.event ? r.event.id : null;
    S.feedLoaded = true;
    // Цвет следующих карточек считаем заранее – чтобы не мигали палитрой.
    S.feed.slice(0, 4).forEach((i) => photoTone(i.profile.photo_url));
  }

  async function ensureEvents() {
    if (S.events) return S.events;
    const r = await api("GET", "/api/events");
    S.events = r.items || [];
    S.me.event_id = r.event_id || null;
    return S.events;
  }

  // После выбора остаёмся в «Моей анкете», из остальных мест – к людям.
  const afterSettings = () => renderMain(S.tab === "profile" ? "profile" : "feed");

  async function setEvent(id) {
    const next = id || null;
    if ((S.me.event_id || null) === next) return;
    P.haptic("select");
    try {
      const r = await api("PUT", "/api/settings", { event_id: next });
      S.me.event_id = r.event_id || null;
      S.feed = []; S.feedLoaded = false; S.events = null;
      toast(next ? "Ищем команду на это мероприятие" : "Ищем без привязки к мероприятию");
      afterSettings();
    } catch (e) { toast(e.message, { error: true }); }
  }

  async function setMode(mode) {
    if (S.me.search_mode === mode) return;
    P.haptic("select");
    try {
      await api("PUT", "/api/settings", { search_mode: mode });
      S.me.search_mode = mode; S.feed = []; S.feedLoaded = false;
      afterSettings();
    } catch (e) { toast(e.message, { error: true }); }
  }

  function option(title, meta, pressed, onclick) {
    return el("button", { class: "opt", type: "button", "aria-pressed": String(pressed), onclick },
      el("span", { class: "grow" }, el("span", { class: "t", text: title }), meta ? el("span", { class: "m", text: meta }) : null),
      icon("check", 22, { cls: "tick" }));
  }

  function eventTitle(id) {
    if (!id) return "";
    if (S.feedEvent && S.feedEvent.id === id) return S.feedEvent.title;
    const ev = (S.events || []).find((x) => x.id === id);
    return ev ? ev.title : "";
  }

  async function openTargetSheet() {
    let events;
    try { events = await ensureEvents(); } catch (e) { return toast(e.message, { error: true }); }
    const cur = S.me.event_id || null;
    openSheet((close) => el("div", { class: "stack", style: "gap:8px" },
      sheetHead("Ищу команду на", "В «Людях» останутся те, кто идёт туда же", close),
      el("div", { class: "opts" },
        option("Любое мероприятие", "Без привязки – все, кто в поиске", cur === null, () => { close(); setEvent(null); }),
        events.map((ev) => option(ev.title, [eventWhen(ev), seekersText(ev)].join(" · "), cur === ev.id, () => { close(); setEvent(ev.id); })),
      ),
    ), { label: "Цель поиска" });
  }

  function openModeSheet() {
    const p = S.me.profile;
    const left = S.feed.length + S.feedRemaining;
    openSheet((close) => el("div", { class: "stack", style: "gap:8px" },
      sheetHead("Кого показывать", S.feedLoaded ? "В ленте сейчас: " + left : null, close),
      el("div", { class: "opts" }, MODES.map(([mode, label, meta]) =>
        option(label, meta(p), S.me.search_mode === mode, () => { close(); setMode(mode); }))),
    ), { label: "Кого показывать" });
  }

  async function renderFeed(root) {
    const mode = MODES.find((m) => m[0] === S.me.search_mode) || MODES[0];
    const targetText = el("span", { text: "Любое мероприятие" });
    root.append(el("header", { class: "topbar" },
      meButton(),
      el("button", { class: "soft pill target", "aria-label": "Цель поиска", onclick: openTargetSheet },
        icon("target", 18, { color: "var(--link)" }), targetText, icon("down", 16)),
      el("button", { class: (mode[0] === "all" ? "soft" : "solid") + " ib", "aria-label": "Кого показывать: " + mode[1], onclick: openModeSheet },
        icon("sliders", 20)),
    ));
    const deck = el("div", { class: "deck" });
    root.append(deck);
    if (!S.feedLoaded) {
      deck.append(el("div", { class: "empty" }, el("p", { class: "sub", text: "Подбираю людей…" })));
      try { await loadFeed(); }
      catch (e) {
        deck.replaceChildren(emptyBox("Не загрузилось", e.message, "Попробовать ещё раз", () => renderMain("feed")));
        return;
      }
    }
    if (!deck.isConnected) return;
    if (S.feedEvent) targetText.textContent = S.feedEvent.title;
    drawDeck(deck);
    const incoming = (S.me.stats || {}).incoming_likes || 0;
    if (incoming && !S.likesShown) {
      S.likesShown = true;
      toast("Тебя лайкнули: " + incoming + ". Они уже в ленте – лайкни в ответ, и будет мэтч");
    }
    if (S.feed.length && !tutorialSeen()) openTutorial();
  }

  function drawDeck(deck) {
    const item = S.feed[0];
    if (!item) { S.deckAct = null; return deck.replaceChildren(feedEmpty()); }
    const nodes = [];
    let back = null;
    if (S.feed[1]) {
      back = personCard(S.feed[1], {}).card;
      back.classList.add("back");
      back.setAttribute("aria-hidden", "true");
      back.inert = true;
      nodes.push(back);
    }

    let used = false;
    let card, stamps;
    // Следующая карточка уже загружена – показываем её сразу, а свайп уходит на сервер в фоне:
    // на медленной сети лента не «замерзает». Не ушёл – человек возвращается наверх колоды.
    async function act(kind, message) {
      if (used) return;
      used = true;
      closeAllSheets();
      flyOut(card, stamps, kind === "skip" ? "left" : "right");
      if (back) back.classList.remove("back");
      P.haptic(kind === "skip" ? "light" : "medium");
      const id = item.profile.id;
      S.feed = S.feed.filter((i) => i !== item);
      pendingSwipes.add(id);
      const shown = S.feed.length > 0;
      if (shown) setTimeout(() => { if (deck.isConnected) drawDeck(deck); }, 260);
      let r;
      try {
        r = await api("POST", "/api/swipe", { to_id: id, action: kind === "skip" ? "skip" : "like", message: message || "" });
      } catch (e) {
        pendingSwipes.delete(id);
        if (e.status === 404) { if (!shown && deck.isConnected) drawDeck(deck); return; } // анкету уже удалили
        S.feed.unshift(item);
        toast(e.message, { error: true });
        if (deck.isConnected) drawDeck(deck);
        return;
      }
      pendingSwipes.delete(id);
      if (S.feed.length < 3 && S.feedRemaining > 0) {
        const more = loadFeed().catch(() => {});
        if (!S.feed.length) await more;
      }
      // После мэтча перерисовываем экран целиком – чтобы обновился счётчик на вкладке «Мэтчи».
      if (r.matched) { await refreshMe(); showMatch(r.partner, () => { if (S.tab === "feed" && deck.isConnected) renderMain("feed"); }); }
      else if (!shown && deck.isConnected) drawDeck(deck);
    }
    const letter = () => openLetter(item.profile, (m) => act("like", m));
    const open = () => openPerson(item.profile, {
      reasons: item.reasons, explainText: item.explain,
      onLike: () => act("like"), onSkip: () => act("skip"), onLetter: letter,
    });
    ({ card, stamps } = personCard(item, { onLike: () => act("like"), onSkip: () => act("skip"), onLetter: letter, onOpen: open }));
    attachSwipe(card, stamps[0], stamps[1], (dir) => act(dir === "right" ? "like" : "skip"), open);
    nodes.push(card);
    deck.replaceChildren(...nodes);
    S.deckAct = (kind) => act(kind);
  }

  function errorPanel(message, retry) {
    return el("div", { class: "panel pad stack", style: "text-align:center" },
      el("p", { text: message }),
      el("button", { class: "cta soft", text: "Попробовать ещё раз", onclick: retry }));
  }

  function emptyBox(title, text, button, onclick, cls) {
    return el("div", { class: "empty" },
      el("h2", { class: "title", text: title }),
      el("p", { class: "sub", text }),
      button ? el("button", { class: "cta " + (cls || "solid"), text: button, onclick }) : null);
  }

  // «Позвать однокурсников»: в Telegram – окно «Поделиться», в остальных – системное
  // «Поделиться» или ссылка на бота в буфер обмена.
  function inviteLink() {
    const inv = S.me.invite || {};
    return P.name === "max" ? (inv.max || inv.tg || "") : (inv.tg || inv.max || "");
  }
  async function invite() {
    const url = inviteLink();
    const text = S.feedEvent
      ? "Собираю команду на «" + S.feedEvent.title + "» – заходи в Mate-бот, найдёмся там"
      : "Ищу сокомандников на хакатоны и кейс-чемпионаты – заходи в Mate-бот";
    if (P.name === "tg" && url.startsWith("https://t.me/")) {
      return P.openMessengerLink("https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent(text));
    }
    if (navigator.share) {
      try { await navigator.share({ text, url }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    copy(text + ": " + url);
  }
  function inviteButton() {
    return inviteLink() ? el("button", { class: "cta soft", type: "button", onclick: invite }, icon("share", 18), "Позвать однокурсников") : null;
  }

  function feedEmpty() {
    if (S.feedEvent) {
      const box = emptyBox("Пока пусто",
        "На «" + S.feedEvent.title + "» ещё никто не ищет команду. Сними привязку – и увидишь всех, кто в поиске, или позови однокурсников на это мероприятие.",
        "Искать без мероприятия", () => setEvent(null));
      box.append(...[inviteButton()].filter(Boolean));
      return box;
    }
    if (S.me.search_mode !== "all") {
      return emptyBox("Пусто",
        "По этому фильтру анкет пока нет. Покажи всех – подбор всё равно отсортирует людей по совместимости.",
        "Показать всех", () => setMode("all"));
    }
    const box = emptyBox("Пока всё",
      S.feedSkipped
        ? "Подходящие анкеты закончились. Пропущено анкет: " + S.feedSkipped + ". Можно пройтись по ним ещё раз. Лайкнутых не покажем: если ответят взаимностью, придёт мэтч."
        : "Подходящие анкеты закончились. Новые люди появятся – покажем первыми." + (inviteLink() ? " А пока позови однокурсников." : ""),
      S.feedSkipped ? "Пройтись ещё раз" : null,
      async () => {
        try { await api("POST", "/api/feed/reset-skips"); S.feed = []; S.feedLoaded = false; renderMain("feed"); }
        catch (e) { toast(e.message, { error: true }); }
      });
    box.append(...[inviteButton()].filter(Boolean));
    return box;
  }

  // Сообщение с лайком: быстрые ответы уходят сразу, свой текст – по кнопке.
  function openLetter(p, send) {
    const limit = (S.options.limits || {}).message || 300;
    const quick = [
      S.feedEvent ? "Пойдёшь в команду на «" + S.feedEvent.title + "»?" : "Пойдёшь ко мне в команду?",
      "Привет! Нам нужен человек твоей роли",
      "Расскажу идею – созвонимся?",
    ].filter((t) => t.length <= limit);
    const input = el("textarea", { id: "letter", rows: "1", maxlength: String(limit), placeholder: "Написать сообщение…" });
    const counter = el("div", { class: "counter", text: "0 / " + limit });
    const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 140) + "px"; };
    input.addEventListener("input", () => { counter.textContent = input.value.length + " / " + limit; grow(); });
    openSheet((close) => {
      const submit = () => {
        const text = input.value.trim();
        if (!text) { toast("Напиши пару слов или выбери быстрый ответ"); input.focus(); return; }
        close(); send(text);
      };
      const thumb = p.photo_url
        ? el("img", { src: p.photo_url, alt: "", style: "flex:none;width:44px;height:56px;border-radius:12px;object-fit:cover;object-position:50% 28%" })
        : av(p);
      return el("div", { class: "stack" },
        el("div", { class: "sheet-head", style: "align-items:center" }, thumb,
          el("div", { class: "grow" },
            el("h2", { class: "title", text: "Сообщение с лайком" }),
            el("p", { class: "sub foot", text: p.name + " увидит его вместе с лайком. Контакты откроются, если лайк будет взаимным." })),
          el("button", { class: "soft ib", "aria-label": "Закрыть", onclick: close }, icon("close", 18))),
        el("p", { class: "lbl", text: "Быстрый ответ – отправится сразу" }),
        el("div", { class: "quick" }, quick.map((t) => el("button", { class: "soft pill", type: "button", text: t, onclick: () => { close(); send(t); } }))),
        el("p", { class: "lbl", text: "Или своими словами" }),
        el("div", { class: "field-box" },
          el("label", { class: "sr", for: "letter", text: "Сообщение для " + p.name }),
          input,
          el("span", { class: "counter", style: "align-self:center", text: "+ лайк" }),
          el("button", { class: "send", type: "button", "aria-label": "Отправить с лайком", onclick: submit }, icon("send", 20))),
        counter,
      );
    }, { label: "Сообщение с лайком" });
  }

  function showMatch(partner, onContinue) {
    P.haptic("success");
    openSheet((close) => el("div", { class: "stack", style: "text-align:center" },
      el("div", { class: "pair", "aria-hidden": "true" }, av(S.me.profile, "lg"), av(partner, "lg")),
      el("h2", { class: "display", style: "font-size:2.5rem", text: "Это мэтч" }),
      el("p", { class: "sub", text: partner.name + " – взаимный лайк. Напиши первым и договоритесь о команде." }),
      partner.contact
        ? el("div", { class: "panel pad", style: "text-align:left" }, el("p", { class: "lbl", style: "margin:0 0 6px", text: "Контакт" }), contactRow(partner, false))
        : el("p", { class: "sub", text: "Контакт не указан." }),
      el("button", { class: "cta solid", text: "Смотреть дальше", onclick: () => close() }),
      el("button", { class: "textbtn", text: "Все мэтчи", onclick: () => { close(); renderMain("matches"); } }),
    ), { center: true, label: "Это мэтч", onClose: onContinue });
  }

  // ---------------------------------------------------------------- обучение

  // Один раз после входа: три шага на примерных карточках, не на живых людях –
  // чтобы случайный лайк в обучении никуда не ушёл.
  const TUTORIAL_KEY = "mate.tutorial.v2";
  function tutorialSeen() { try { return localStorage.getItem(TUTORIAL_KEY) === "1"; } catch (e) { return true; } }
  function markTutorial() { try { localStorage.setItem(TUTORIAL_KEY, "1"); } catch (e) { /* без хранилища – покажем ещё раз */ } }

  const DEMO = [
    { profile: { id: "demo-1", name: "Лиза", role: "дизайн", looking_for: "хакатон", university: "НГУ", course: 3, photo_url: PEOPLE.liza },
      reasons: { complementary_roles: true, shared_interests: ["ML", "продукт"], same_city: true } },
    { profile: { id: "demo-2", name: "Артём", role: "разработка", looking_for: "стартап", university: "НГТУ", course: 2, photo_url: PEOPLE.artem },
      reasons: { same_goal: true, shared_interests: ["python"] } },
    { profile: { id: "demo-3", name: "Вика", role: "аналитика", looking_for: "кейс-чемпионат", university: "НГУЭУ", course: 4, photo_url: PEOPLE.vika },
      reasons: { complementary_roles: true, same_city: true } },
  ];
  const TIPS = [
    { ic: "heart", title: "Нравится – тяни вправо", text: "Попробуй сам: потяни карточку", wrong: "Не туда: потяни карточку вправо" },
    { ic: "close", title: "Не твоё – тяни влево", text: "Пропущенных можно пересмотреть позже", wrong: "Не туда: потяни карточку влево" },
    { ic: "send", title: "Хочешь выделиться – напиши", text: "Нажми на стрелку справа от «Лайк»: сообщение придёт вместе с лайком", wrong: "Нажми на стрелку справа от «Лайк»" },
  ];

  function openTutorial() {
    let step = 0, idx = 0;
    const wrap = el("div", { class: "tutorial", role: "dialog", "aria-modal": "true", "aria-label": "Как пользоваться лентой" });
    const dots = el("div", { class: "tdots", "aria-hidden": "true" }, TIPS.map(() => el("i")));
    let close = () => {};
    const finish = () => { markTutorial(); close(); };
    const stage = el("div", { class: "tdeck" });
    const tip = el("div", { class: "tip navy", role: "status", "aria-live": "polite" });
    wrap.append(el("div", { class: "tt-top" }, dots, el("button", { class: "soft pill", text: "Пропустить", onclick: finish })), stage, tip);

    const draw = (wrong) => {
      [...dots.children].forEach((d, i) => { d.className = i < step ? "done" : i === step ? "on" : ""; });
      if (step >= TIPS.length) {
        tip.remove();
        dots.classList.add("hidden");
        stage.replaceChildren(el("div", { class: "empty", style: "bottom:calc(26px + var(--safe-b));text-align:center;align-items:center" },
          el("h2", { class: "title", text: "Всё, ты в теме" }),
          el("p", { class: "sub", text: "Вправо – лайк, влево – мимо, стрелка справа – сообщение. Тап по фото открывает анкету целиком." }),
          el("button", { class: "cta solid", style: "margin-top:6px", text: "Смотреть людей", onclick: finish }),
          el("button", { class: "textbtn", text: "Пройти ещё раз", onclick: () => { step = 0; tip.replaceChildren(); wrap.append(tip); dots.classList.remove("hidden"); draw(false); } }),
        ));
        return;
      }
      const t = TIPS[step];
      const item = DEMO[idx % DEMO.length];
      let typed = false;
      let card = null;
      // Жест или кнопка «Мимо/Лайк» – одно и то же (свайп доступен не всем).
      const decide = (dir) => {
        const ok = (step === 0 && dir === "right") || (step === 1 && dir === "left");
        if (step === 2) { card.style.transform = ""; built.stamps.forEach((s) => { s.style.opacity = ""; }); draw(true); return; }
        flyOut(card, built.stamps, dir);
        P.haptic(ok ? "medium" : "warning");
        setTimeout(() => { idx += 1; if (ok) step += 1; draw(!ok); }, 300);
      };
      const built = personCard(item, { demo: true, onLike: () => decide("right"), onSkip: () => decide("left"), onLetter: () => {
        if (step !== 2 || typed) return;
        typed = true;
        P.haptic("medium");
        setTimeout(() => { flyOut(built.card, built.stamps, "right"); setTimeout(() => { idx += 1; step += 1; draw(false); }, 320); }, 200);
      } });
      card = built.card;
      if (step === 0) card.classList.add("nudgeR");
      if (step === 1) card.classList.add("nudgeL");
      if (step === 2) card.querySelector(".actbar .round:last-child").classList.add("ring");
      attachSwipe(card, built.stamps[0], built.stamps[1], decide);
      stage.replaceChildren(card);
      tip.replaceChildren(
        el("span", { class: "ic" }, icon(t.ic, 22, t.ic === "heart" ? { fill: "currentColor" } : {})),
        el("div", { class: "grow" }, el("b", { text: t.title }), el("span", { text: wrong ? t.wrong : t.text })),
      );
    };
    close = pushLayer(wrap, markTutorial);
    draw(false);
  }

  // ---------------------------------------------------------------- события

  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
                  "июля", "августа", "сентября", "октября", "ноября", "декабря"];

  function humanDate(iso) {
    if (!iso) return "";
    const [, m, d] = iso.split("-");
    return Number(d) + " " + MONTHS[Number(m) - 1];
  }

  function eventWhen(ev) {
    const parts = [];
    if (ev.deadline_on) parts.push("заявки до " + humanDate(ev.deadline_on));
    if (ev.starts_on) parts.push("старт " + humanDate(ev.starts_on));
    return parts.join(", ") || "даты уточняются";
  }
  function eventFacts(ev, withTeam) {
    const out = [];
    [eventWhen(ev), cap(ev.format || ""), cap(ev.city || ""), withTeam && ev.team_size ? "команда " + ev.team_size : ""].forEach((t) => {
      if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    });
    return out;
  }
  const seekersText = (ev) => (ev.seekers ? "ищут команду: " + ev.seekers : "пока никто не ищет – будь первым");
  const plural = (n, forms) => forms[(n % 10 === 1 && n % 100 !== 11) ? 0 : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 1 : 2];

  // Регистрация уже закрыта, а само мероприятие ещё не прошло (такие сервер ещё показывает).
  const regClosed = (ev) => !!ev.deadline_on && new Date(ev.deadline_on + "T23:59:59") < Date.now();
  const startsLater = (ev) => !!ev.starts_on && new Date(ev.starts_on + "T00:00:00") > Date.now();

  // Срок заявок – строкой над названием в карусели и в карточке события.
  function closesText(ev) {
    if (regClosed(ev)) return "Регистрация закрыта" + (startsLater(ev) ? ", старт " + humanDate(ev.starts_on) : "");
    if (ev.deadline_on) {
      const end = new Date(ev.deadline_on + "T23:59:59");
      const days = Math.floor((end - Date.now()) / 864e5);
      if (days >= 0) {
        if (days === 0) return "Последний день регистрации";
        if (days === 1) return "Закрывается завтра";
        if (days <= 14) return "Закрывается через " + days + " " + plural(days, ["день", "дня", "дней"]);
        return "Заявки до " + humanDate(ev.deadline_on);
      }
    }
    if (ev.starts_on) return "Старт " + humanDate(ev.starts_on);
    return "Даты уточняются";
  }
  function tileDate(ev) {
    if (regClosed(ev)) return "регистрация закрыта";
    if (ev.deadline_on) return "до " + humanDate(ev.deadline_on);
    if (ev.starts_on) return "старт " + humanDate(ev.starts_on);
    return "даты уточняются";
  }

  // Сначала открытые – по дедлайну; с закрытой регистрацией – в конце, по дате старта.
  function sortEvents(list) {
    const key = (ev) => regClosed(ev) ? "1" + (ev.starts_on || "9999") : "0" + (ev.deadline_on || ev.starts_on || "9999");
    return list.slice().sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  }

  const eventSource = (ev) => ev.organizer || cap(ev.format || "") || "";

  function coverArt(ev, big) {
    if (ev.cover_url) return [el("img", { src: ev.cover_url, alt: "", draggable: "false", loading: "lazy" })];
    const org = eventSource(ev);
    return big ? [org ? el("span", { class: "org", text: org }) : null, el("span", { class: "ttl", text: ev.title })]
      : [el("span", { class: "ph" }, icon("calendar", 22)), org ? el("span", { class: "org", text: org }) : null];
  }
  const seekersLine = (ev) => ev.seekers
    ? ev.seekers + " " + plural(ev.seekers, ["человек ищет", "человека ищут", "человек ищут"]) + " команду" : "";

  function targetButton(ev, cls) {
    const active = (S.me.event_id || null) === ev.id;
    return el("button", { class: (active ? "soft" : "solid") + " " + (cls || "pill"),
      text: active ? "Не искать здесь" : "Искать команду здесь", onclick: () => setEvent(active ? null : ev.id) });
  }

  function openEvent(ev) {
    openSheet((close) => {
      const cover = ev.cover_url ? el("div", { class: "sheet-cover" }, el("img", { src: ev.cover_url, alt: "Обложка: " + ev.title })) : null;
      return el("div", { class: "stack" },
        cover,
        sheetHead(ev.title, ev.organizer || null, close),
        el("div", { class: "chips" }, [closesText(ev)].concat(eventFacts(ev, true).slice(1)).map((t) => el("span", { class: "soft chip", text: t }))),
        ev.about ? el("p", { style: "white-space:pre-line;overflow-wrap:anywhere", text: ev.about }) : null,
        el("p", { style: "color:var(--mut)", text: cap(seekersText(ev)) }),
        regClosed(ev) && (S.me.event_id || null) !== ev.id ? null : targetButton(ev, "cta"),
        ev.url ? el("button", { class: "cta soft", onclick: () => P.openLink(ev.url) }, "Сайт мероприятия", icon("external", 18)) : null,
      );
    }, { label: ev.title });
  }

  async function renderEvents(root) {
    const me = S.me.profile;
    root.append(el("header", { class: "topbar" }, meButton(), el("h1", { class: "title", text: "События" })));
    const slot = el("div", { class: "stack" }, el("p", { class: "sub", text: "Загружаю…" }));
    root.append(slot);
    let events;
    S.events = null;
    try { events = await ensureEvents(); }
    catch (e) { slot.replaceChildren(errorPanel(e.message, () => renderMain("events"))); return; }
    if (!events.length) {
      slot.replaceChildren(el("div", { class: "panel pad stack" },
        el("h2", { class: "title", text: "Пока пусто" }),
        el("p", { class: "sub", text: "Открытых мероприятий пока нет. Загляни позже – список обновляем вручную." })));
      return;
    }
    const all = sortEvents(events);
    const filters = [["all", "Все"], ["online", "Онлайн"]];
    if (me.city) filters.push(["city", me.city]);
    let f = "all";
    const fits = (ev) => f === "all" ? true
      : f === "online" ? /онлайн/i.test((ev.format || "") + " " + (ev.city || ""))
      : (ev.city || "").trim().toLowerCase() === me.city.trim().toLowerCase();

    const draw = () => {
      const list = all.filter(fits);
      const open = list.filter((ev) => !regClosed(ev));
      const soon = (open.length ? open : list).slice(0, 5);
      const fbar = el("div", { class: "seg", role: "group", "aria-label": "Фильтр событий" }, filters.map(([id, label]) =>
        el("button", { type: "button", "aria-pressed": String(f === id), text: label,
          onclick: () => { if (f !== id) { f = id; P.haptic("select"); draw(); } } })));
      if (!list.length) {
        fill(slot, fbar, el("p", { class: "sub", style: "padding:24px 0;text-align:center", text: "По этому фильтру мероприятий нет" }));
        return;
      }

      // Карусель ближайших по дедлайну: текущая обложка по центру, соседние выглядывают по краям.
      let cur = Math.max(0, soon.findIndex((ev) => ev.id === S.me.event_id));
      const car = el("div", { class: "carousel", "aria-label": "Ближайшие по дедлайну" });
      const dots = el("div", { class: "dots", "aria-hidden": "true" });
      const info = el("div", { class: "ev-info", "aria-live": "polite" });
      soon.forEach((ev, i) => {
        const b = el("button", { class: "cover", type: "button", "aria-label": ev.title + ", " + closesText(ev) + ". Подробнее",
          onclick: () => { if (i === cur) openEvent(ev); else go(i); } }, ...coverArt(ev, true));
        car.append(b);
        dots.append(el("i"));
      });
      const paint = () => {
        const ev = soon[cur];
        [...dots.children].forEach((d, i) => { d.className = i === cur ? "on" : ""; });
        [...car.children].forEach((c, i) => c.classList.toggle("dim", i !== cur));
        const active = (S.me.event_id || null) === ev.id;
        const meta = [ev.organizer, cap(ev.format || ""), ev.city && !/онлайн/i.test(ev.city) ? ev.city : ""].filter(Boolean);
        const seek = seekersLine(ev);
        info.replaceChildren(...[
          el("p", { class: "when", text: closesText(ev) }),
          el("h2", { text: ev.title }),
          meta.length ? el("p", { class: "sub", text: meta.join(", ") }) : null,
          seek ? el("p", { class: "sub", text: seek }) : null,
          el("div", { class: "ev-actions" },
            active
              ? el("button", { class: "soft pill", type: "button", onclick: () => renderMain("feed") }, icon("check", 16), "Ищешь здесь")
              : regClosed(ev) ? null
              : el("button", { class: "solid pill go", type: "button", onclick: () => setEvent(ev.id) }, "Искать команду здесь"),
            ev.url ? el("button", { class: "soft ib", type: "button", "aria-label": "Сайт мероприятия: " + ev.title,
              onclick: () => P.openLink(ev.url) }, icon("external", 18)) : null),
        ].filter(Boolean));
      };
      const step = () => (car.children[0] ? car.children[0].offsetWidth + 12 : 1);
      const go = (i) => { cur = i; car.scrollTo({ left: i * step(), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); paint(); };
      let raf = 0;
      car.addEventListener("scroll", () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          const i = Math.round(car.scrollLeft / step());
          if (i !== cur && soon[i]) { cur = i; paint(); }
        });
      }, { passive: true });

      // Ещё события: обложка, под ней название и дата – по дедлайну.
      const rest = list.filter((ev) => !soon.includes(ev)); // что уже в карусели, второй раз не показываем
      const tiles = rest.map((ev) => {
        const active = (S.me.event_id || null) === ev.id;
        const thumb = el("span", { class: "tcover", "aria-hidden": "true" }, ...coverArt(ev, false));
        const note = active ? "ищешь здесь" : ev.seekers ? "ищут: " + ev.seekers : "";
        return el("button", { class: "tile" + (active ? " on" : ""), type: "button",
          "aria-label": ev.title + ", " + tileDate(ev) + (note ? ", " + note : ""), onclick: () => openEvent(ev) },
          thumb, el("b", { text: ev.title }), el("small", { text: tileDate(ev) + (note ? ", " + note : "") }));
      });

      paint();
      fill(slot, fbar, car, soon.length > 1 ? dots : null, info,
        rest.length ? el("section", { class: "ev-all stack" },
          el("div", { class: "head" }, el("h2", { class: "title", text: "Ещё события" }),
            el("span", { class: "sub", text: String(rest.length) })),
          el("div", { class: "tiles" }, tiles)) : null);
      requestAnimationFrame(() => { car.scrollLeft = cur * step(); });
    };
    draw();
  }

  // ---------------------------------------------------------------- мэтчи

  function openMatch(m) {
    openPerson(m.profile, { contact: true, message: m.their_message, myMessage: m.my_message });
  }

  async function renderMatches(root) {
    root.append(pageHead("Мэтчи", "Взаимные лайки – контакт открыт, напиши первым"));
    const slot = el("div", { class: "stack" }, el("p", { class: "sub", style: "padding:0 8px", text: "Загружаю…" }));
    root.append(slot);
    try {
      const r = await api("GET", "/api/matches");
      S.matches = r.items;
    } catch (e) { slot.replaceChildren(errorPanel(e.message, () => renderMain("matches"))); return; }
    const incoming = (S.me.stats || {}).incoming_likes || 0;
    // Постеры – только то, что ещё не видели: новые мэтчи и «Лайкнули тебя». Все мэтчи – списком ниже.
    const seen = seenMatches() || new Set();
    const fresh = S.matches.filter((m) => !seen.has(m.profile.id));
    markMatchesSeen(S.matches.map((m) => m.profile.id));
    document.querySelectorAll(".tabbar .badge, .tabbar .sr").forEach((n) => n.remove());
    const posters = el("div", { class: "posters" });
    if (incoming) {
      posters.append(el("button", { class: "poster likes", onclick: () => renderMain("feed") },
        icon("heart", 26, { fill: "currentColor" }), el("b", { text: "Лайкнули тебя: " + incoming })));
    }
    fresh.slice(0, 10).forEach((m) => {
      const p = m.profile;
      const b = el("button", { class: "poster", "aria-label": p.name, onclick: () => openMatch(m) },
        p.photo_url ? el("img", { src: p.photo_url, alt: "", loading: "lazy" }) : el("span", { class: "letter", text: initial(p.name) }),
        el("span", { class: "shade" }), el("b", { text: p.name }));
      paintPerson(b, p, null);
      posters.append(b);
    });

    if (!S.matches.length) {
      fill(slot, incoming ? posters : null,
        el("div", { class: "panel pad stack", style: "text-align:center;padding:28px 20px" },
          el("h2", { class: "title", text: "Пока мэтчей нет" }),
          el("p", { class: "sub", text: incoming
            ? "Тебя уже лайкнули – эти люди в «Людях». Лайкни в ответ, и здесь появится контакт."
            : "Лайкай анкеты в «Людях». Когда интерес взаимный – здесь появится контакт." }),
          el("button", { class: "cta solid", text: "Смотреть людей", onclick: () => renderMain("feed") })));
      return;
    }

    const rows = el("div", { class: "panel" }, S.matches.map((m) => {
      const p = m.profile;
      const c = (p.contact || "").trim();
      const nick = /^@?([A-Za-z0-9_]{5,32})$/.exec(c);
      return el("div", { class: "mrow" },
        el("button", { class: "who", onclick: () => openMatch(m) }, av(p),
          el("span", { class: "grow" },
            el("strong", { text: p.name }),
            el("span", { class: "msg", style: "display:block", text: m.their_message ? p.name + ": «" + m.their_message + "»"
              : m.my_message ? "Ты: «" + m.my_message + "»" : "Мэтч без письма – напиши первым" }),
            el("span", { class: "ok", style: "display:block", text: c ? (platformName(p.platform) ? "Контакт в " + platformName(p.platform) : "Контакт открыт") : "Контакт не указан" }))),
        nick && P.name === "tg"
          ? el("button", { class: "navy ib", "aria-label": "Написать " + p.name, onclick: () => P.openMessengerLink("https://t.me/" + nick[1]) }, icon("chat", 20))
          : c ? el("button", { class: "soft ib", "aria-label": "Скопировать контакт " + p.name, onclick: () => copy(c) }, icon("copy", 18)) : null,
      );
    }));
    const me = S.me.profile;
    const hasNew = posters.children.length > 0;
    fill(slot,
      hasNew ? el("p", { class: "lbl", text: "Новое" }) : null, hasNew ? posters : null,
      el("p", { class: "lbl", text: "Все мэтчи: " + S.matches.length }), rows,
      me.is_active ? el("div", { class: "panel pad row" },
        el("div", { class: "grow" },
          el("b", { style: "display:block;font-weight:600", text: "Команда собрана?" }),
          el("span", { class: "sub foot", style: "display:block", text: "Скрой анкету из ленты – новые лайки перестанут приходить. Вернуть можно в «Моей анкете»." })),
        el("button", { class: "soft pill", text: "Скрыть", onclick: () => setVisible(false, () => renderMain("matches")) })) : null,
    );
  }

  async function setVisible(active, after) {
    try {
      const r = await api("POST", "/api/profile/visibility", { active });
      S.me.profile.is_active = r.is_active;
      P.haptic("select");
      toast(r.is_active ? "Анкета снова видна в ленте" : "Анкета скрыта: другие тебя не увидят");
      if (after) after();
      return true;
    } catch (e) { toast(e.message, { error: true }); return false; }
  }

  // ---------------------------------------------------------------- моя анкета

  function renderProfile(root) {
    const p = S.me.profile;
    const legal = S.me.legal;
    const linked = new Set(S.me.linked || []);
    const otherKey = S.me.user.platform === "max" ? "tg" : "max";

    root.append(el("header", { class: "topbar" },
      el("button", { class: "soft ib", "aria-label": "Назад", onclick: () => renderMain(S.prevTab || "feed") }, icon("back", 22)),
      el("h1", { class: "title grow", text: "Моя анкета" }),
      el("button", { class: "soft pill", onclick: openEditor }, icon("edit", 18), "Изменить")));

    root.append(el("p", { class: "lbl", text: "Так тебя видят в ленте" }),
      el("div", { class: "preview-deck" }, personCard({ profile: p }, { onOpen: () => openPerson(p, { contact: true }) }).card));

    // Заполненность: обязательное есть всегда, остальное – то, что повышает шансы.
    const parts = [
      [true, "", null],
      [!!p.photo_url, "Добавь фото – карточка возьмёт его цвет", photoPicker(() => renderMain("profile"))],
      [!!p.about, "Расскажи о себе – с описанием лайкают чаще", openEditor],
      [(p.interests || []).length >= 3, "Добавь ещё интересов – подбор станет точнее", openEditor],
      [!!(p.github || p.website), "Добавь GitHub или сайт – покажи, что уже делал(а)", openEditor],
    ];
    const done = parts.filter((x) => x[0]).length;
    const missing = parts.find((x) => !x[0]);
    if (missing) {
      root.append(el("div", { class: "panel pad stack", style: "gap:10px" },
        el("div", { class: "row" },
          el("b", { class: "grow", text: "Анкета заполнена на " + Math.round(done / parts.length * 100) + "%" }),
          el("span", { class: "sub foot", text: done + " из " + parts.length })),
        el("div", { class: "progress", "aria-hidden": "true" }, el("i", { style: "width:" + Math.round(done / parts.length * 100) + "%" })),
        el("button", { class: "textbtn", style: "text-align:left;align-self:flex-start", onclick: missing[2] }, missing[1], " →")));
    }

    const prow = (k, v, onclick, extra) => el("button", { class: "prow", type: "button", onclick },
      el("span", { class: "k", text: k }), v ? el("span", { class: "v" + (extra ? " " + extra : ""), text: v }) : null,
      icon("right", 18, { cls: "chev" }));
    const targetValue = el("span", { class: "v", text: S.me.event_id ? (eventTitle(S.me.event_id) || "Выбрано") : "Любое мероприятие" });
    const targetRow = el("button", { class: "prow", type: "button", onclick: openTargetSheet },
      el("span", { class: "k", text: "Цель поиска" }), targetValue, icon("right", 18, { cls: "chev" }));
    if (S.me.event_id && !eventTitle(S.me.event_id)) {
      ensureEvents().then(() => { targetValue.textContent = eventTitle(S.me.event_id) || "Выбрано"; }).catch(() => {});
    }
    const mode = MODES.find((m) => m[0] === S.me.search_mode) || MODES[0];

    const visible = el("input", { type: "checkbox", role: "switch", "aria-label": "Показывать меня в ленте" });
    visible.checked = !!p.is_active;
    visible.addEventListener("change", async () => {
      const ok = await setVisible(visible.checked);
      if (!ok) visible.checked = !visible.checked;
    });

    const messenger = (key, name) => linked.has(key)
      ? el("div", { class: "prow" }, el("span", { class: "k", text: name }), el("span", { class: "v", text: "Подключён" }), icon("check", 18, { color: "var(--mut)" }))
      : key === otherKey
        ? prow(name, "Подключить", openCodeSheet, "link")
        : el("div", { class: "prow" }, el("span", { class: "k", text: name }), el("span", { class: "v", text: "Не подключён" }));

    const linkRow = (text, url, title) => el("a", { class: "prow", href: url, onclick: (e) => { e.preventDefault(); if (title) openDoc(url, title); else P.openLink(url); } },
      el("span", { class: "k", text }), icon(title ? "right" : "external", 18, { cls: "chev" }));

    root.append(
      el("p", { class: "lbl", text: "Поиск" }),
      el("div", { class: "panel" }, targetRow, prow("Кого показывать", mode[1], openModeSheet),
        el("label", { class: "prow" },
          el("span", { class: "k" }, el("span", { style: "display:block", text: "Показывать меня в ленте" }),
            el("span", { class: "sub foot", style: "display:block", text: "Выключи, если команда уже собрана" })),
          el("span", { class: "sw" }, visible, el("span", {})))),
      el("p", { class: "lbl", text: "Анкета" }),
      el("div", { class: "panel" },
        prow("Роль", cap(p.role), openEditor),
        prow("Ищу", cap(p.looking_for), openEditor),
        prow("Интересы", (p.interests || []).join(", "), openEditor),
        prow("О себе", p.about || "Не заполнено", openEditor),
        prow("Контакт", p.contact, openEditor),
        prow(p.photo_url ? "Сменить фото" : "Добавить фото", "", photoPicker(() => renderMain("profile"))),
        canUseMessengerPhoto() ? prow("Фото из " + P.label, "", messengerPhotoPicker(() => renderMain("profile"))) : null,
        p.photo_url ? el("button", { class: "prow", type: "button", style: "color:var(--danger)", onclick: async () => {
          const ok = await confirmSheet({
            title: "Убрать фото?",
            text: "Карточка станет одноцветной, с инициалом вместо фото. Вернуть фото можно, загрузив его снова.",
            ok: "Убрать фото", danger: true,
          });
          if (!ok) return;
          try { await api("DELETE", "/api/profile/photo"); p.photo_url = ""; renderMain("profile"); toast("Фото убрано"); }
          catch (e) { toast(e.message, { error: true }); }
        } }, el("span", { class: "k", text: "Убрать фото" })) : null),
      el("p", { class: "lbl", text: "Мессенджеры" }),
      el("div", { class: "panel" }, messenger("tg", "Telegram"), messenger("max", "MAX")),
      el("p", { class: "sub foot", style: "padding:0 8px", text: "Одна анкета на оба мессенджера: лента, лайки и мэтчи общие." }),
      el("p", { class: "lbl", text: "Документы" }),
      el("div", { class: "panel" },
        linkRow("Согласие на обработку данных", legal.consent_url, "Согласие на обработку данных"),
        linkRow("Политика обработки данных", legal.privacy_url, "Политика обработки данных"),
        linkRow("Закон № 152-ФЗ «О персональных данных»", legal.law_url)),
      el("div", { class: "panel", style: "margin-top:8px" },
        el("button", { class: "prow", type: "button", onclick: () => openReport() }, icon("flag", 18, { color: "var(--mut)" }), el("span", { class: "k", text: "Пожаловаться / ошибка" })),
        el("button", { class: "prow", type: "button", style: "color:var(--danger)", onclick: deleteAll }, icon("trash", 18), el("span", { class: "k", text: "Удалить мои данные" }))),
    );
  }

  // Жалоба: на конкретную анкету (из полной анкеты человека) или общая – из «Моей анкеты».
  function openReport(person) {
    const about = person ? "Анкета «" + person.name + "», номер " + person.id : "";
    openSheet((close) => el("div", { class: "stack" },
      sheetHead(person ? "Пожаловаться на анкету" : "Пожаловаться",
        person
          ? "Напиши нам, что не так: спам, оскорбления, чужие фото. Вставь в письмо номер анкеты – разберёмся и при необходимости скроем её."
          : "Неприемлемая анкета, спам или ошибка? Напиши нам – укажи имя из анкеты и что случилось. Разберёмся и при необходимости скроем анкету.", close),
      person ? el("div", { class: "panel pad row" },
        el("p", { class: "grow", style: "overflow-wrap:anywhere", text: about }),
        el("button", { class: "soft ib", "aria-label": "Скопировать номер анкеты", onclick: () => copy(about) }, icon("copy", 18))) : null,
      el("div", { class: "panel pad row" },
        el("p", { class: "grow", style: "font-weight:500;overflow-wrap:anywhere", text: S.me.report_email }),
        el("button", { class: "soft ib", "aria-label": "Скопировать адрес", onclick: () => copy(S.me.report_email) }, icon("copy", 18))),
      person ? el("p", { class: "sub", text: "Чтобы этот человек больше не попадался в ленте, нажми «Мимо»." }) : null,
    ), { label: "Пожаловаться" });
  }

  async function deleteAll() {
    const ok = await confirmSheet({ title: "Удалить анкету и все данные?",
      text: "Анкета, фото, лайки, мэтчи и привязки мессенджеров будут удалены везде – в Telegram и в MAX. Восстановить нельзя.",
      ok: "Удалить всё", danger: true });
    if (!ok) return;
    try {
      await api("DELETE", "/api/profile");
      P.haptic("warning");
      S.feed = []; S.feedLoaded = false; S.matches = null; S.events = null;
      await boot();
      toast("Все твои данные удалены");
    } catch (e) { toast(e.message, { error: true }); }
  }

  async function openEditor() {
    try { await loadCities(); } catch (e) { return toast(e.message, { error: true }); }
    const p = S.me.profile;
    const draft = {
      name: p.name, city: cityCanonical(p.city), cityRaw: p.city, university: p.university, degree: p.degree, course: p.course,
      direction: p.direction, role: p.role, looking_for: p.looking_for, interests: (p.interests || []).slice(),
      about: p.about, github: p.github, website: p.website || "", username: p.contact,
    };
    let errors = {};
    P.closingConfirmation(true);
    const sections = [
      ["Основное", ["name", "city"]],
      ["Учёба", ["university", "degree", "course", "direction"]],
      ["Команда", ["role", "looking_for"]],
      ["Интересы", ["interests"]],
      ["О себе", ["about", "github", "website"]],
      ["Контакт", [contactAuto() ? "contact" : "username"]],
    ];
    const render = (focusId) => {
      setBack(() => renderMain("profile"));
      const save = el("button", { class: "cta solid", text: "Сохранить" });
      save.addEventListener("click", async () => {
        errors = localErrors(draft, requiredKeys());
        if (Object.keys(errors).length) { P.haptic("error"); toast("Проверь отмеченные поля", { error: true }); return render(); }
        save.disabled = true;
        try {
          await api("PUT", "/api/profile", payload(draft));
          await refreshMe();
          S.feed = []; S.feedLoaded = false;
          P.haptic("success");
          toast("Изменения сохранены");
          renderMain("profile");
        } catch (e) {
          save.disabled = false;
          if (e.status === 422 && e.errors) { errors = e.errors; P.haptic("error"); toast(e.message, { error: true }); return render(); }
          toast(e.message, { error: true });
        }
      });
      const rerender = (id) => keepScroll(() => render(id));
      mount(el("main", { class: "screen" },
        el("header", { class: "topbar" },
          el("button", { class: "soft ib", "aria-label": "Назад", onclick: () => renderMain("profile") }, icon("back", 22)),
          el("h1", { class: "title grow", text: "Редактирование" })),
        sections.map(([title, keys]) => el("section", { class: "stack", style: "gap:8px" },
          el("h2", { class: "lbl", text: title }),
          fieldsPanel(keys, draft, errors, rerender))),
        el("div", { class: "footer" },
          save,
          el("button", { class: "textbtn", text: "Отмена", onclick: () => renderMain("profile") })),
      ));
      if (focusId) { const f = document.getElementById(focusId); if (f) f.focus(); }
    };
    render();
  }

  boot();
})();
