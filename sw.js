// 자동 생성 파일 — vite.config.ts 의 serviceWorker() 가 만든다.
const VERSION = "9ae572ec197f";
const PREFIX = "theboda-check-app-";
const CACHE = PREFIX + VERSION;
const EXTRA_CACHE = "theboda-check-extra";
const ASSETS = ["./","./index.html","./assets/pdf.worker.min-CIqJB0yW.mjs","./assets/index-DwBnmdqB.css","./assets/index-D8RUHgZY.js","./assets/pdf-C5rpLIzN.js","./assets/pdf.worker.min-Bv8u2HKX.js","./manifest.webmanifest","./theboda-logo.svg","./icon-192.png","./icon-512.png","./apple-touch-icon.png"];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // 이 앱의 옛 판 저장본만 지운다(같은 주소의 다른 앱 저장소는 건드리지 않는다)
    await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const opts = { ignoreSearch: true, ignoreVary: true };
      const hit = (await caches.match(req, opts)) || (await caches.match('./', opts)) || (await caches.match('./index.html', opts));
      return hit || fetch(req);
    })());
    return;
  }
  // pdf.js 부품: 쓸 때 받아 저장(다음부터는 인터넷 없이도)
  if (url.pathname.includes('/pdfjs/')) {
    event.respondWith((async () => {
      const cache = await caches.open(EXTRA_CACHE);
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  // ignoreVary: 서버가 'Vary: Origin' 을 붙이면 모듈 스크립트 요청(Origin 포함)과 저장본이 안 맞는 문제를 피한다
  event.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
