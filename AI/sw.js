/* ===========================================================
   sw.js — 여행 아카이브 서비스워커
   앱 셸(HTML/CSS/JS/아이콘)을 캐시해 오프라인에서도 동작.
   사용자 데이터(사진/기록)는 IndexedDB·localStorage에 저장되므로
   셸만 캐시하면 비행기 모드에서도 전체 기능 사용 가능.
   =========================================================== */
const VERSION = "v1.1.1";
const CACHE = "travel-archive-" + VERSION;

// 앱 셸 — 설치 시 미리 캐시
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./js/cities.js",
  "./js/db.js",
  "./js/data.js",
  "./js/share.js",
  "./js/app.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
];

// 설치: 셸 프리캐시 (개별 실패는 무시해 설치가 막히지 않게)
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) =>
        cache.add(url).catch(() => null)
      )))
      .then(() => self.skipWaiting())
  );
});

// 활성화: 이전 버전 캐시 정리
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// 즉시 업데이트 트리거(페이지에서 메시지로 호출 가능)
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

// fetch 전략
//  - 탐색 요청(navigate): 네트워크 우선 → 실패 시 캐시된 index.html
//  - 그 외 동일 출처 GET: stale-while-revalidate (캐시 즉시 반환 + 백그라운드 갱신)
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 외부 요청은 그대로

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
