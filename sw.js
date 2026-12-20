/* Утро — ритуал · сервис-воркер (офлайн-кеш) */
const CACHE = "utro-v8";
// Оболочка — обязательна: без неё приложение не поднимется офлайн.
const ASSETS = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "techniques.js",
  "content.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/apple-touch-icon.png",
  "icons/favicon-64.png",
];
// Трек — 7 МБ. addAll работает по принципу «всё или ничего», так что в общий
// список его класть нельзя: оборвался на плохой мобильной сети — и обновление
// не встало целиком, владелец остался на старой сборке. Качаем отдельно и
// необязательно, а если не вышло — плеер докачает сам при первом включении.
const AUDIO = "audio/walkout.m4a";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS).then(() => { c.add(AUDIO).catch(() => {}); }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// <audio> просит файл кусками (Range), а Cache.match отдал бы целую 200-ку —
// WebView на это ругается. Поэтому куски режем сами из полного тела в кеше.
// Режем через Blob, а не ArrayBuffer: 7 МБ в памяти телефона на каждую перемотку
// — это мусор и рывки, блоб же остаётся лежать на диске.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!m) return null;
  if (m[1] === "") {                       // bytes=-500 — последние N байт
    const n = parseInt(m[2], 10);
    if (!n) return "invalid";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = parseInt(m[1], 10);
  const end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  if (!(start >= 0 && start < size && end >= start)) return "invalid";
  return { start, end };
}

async function rangeResponse(e) {
  const req = e.request;
  const key = new Request(req.url);
  let full = await caches.match(key, { ignoreVary: true });
  if (!full) {
    full = await fetch(key);
    if (!full || !full.ok) return fetch(req);
    // Кладём копию в кеш в фоне: ответ не ждёт записи 7 МБ.
    const copy = full.clone();
    e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {}));
  }
  const blob = await full.blob();
  const size = blob.size;
  const r = parseRange(req.headers.get("range"), size);
  if (r === "invalid") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  if (!r) return new Response(blob, { status: 200, headers: { "Content-Type": blob.type || "audio/mp4", "Accept-Ranges": "bytes" } });
  const part = blob.slice(r.start, r.end + 1);
  return new Response(part, {
    status: 206,
    headers: {
      "Content-Type": full.headers.get("content-type") || blob.type || "audio/mp4",
      "Content-Length": String(part.size),
      "Content-Range": `bytes ${r.start}-${r.end}/${size}`,
      "Accept-Ranges": "bytes",
    },
  });
}

// stale-while-revalidate для своих файлов, network-first-fallback для остального
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Режем только свой трек: чужой файл с Range не должен оседать в кеше утра.
  if (req.headers.has("range") && url.pathname.endsWith("/" + AUDIO)) {
    e.respondWith(rangeResponse(e).catch(() => fetch(req)));
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});

// клик по уведомлению — открыть/сфокусировать приложение
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ("focus" in c) return c.focus(); }
      if (self.clients.openWindow) return self.clients.openWindow("./index.html");
    })
  );
});
