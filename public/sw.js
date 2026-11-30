// 서비스 워커: 브라우저가 앱 뒤에서 따로 돌리는 스크립트 (홈 화면 설치, 알림 누름 처리)
// 등록은 src/lib/pwa.js 에서 배포 빌드일 때만 함 (개발 서버에서는 저장된 옛 화면이 보이는 혼란을 막으려고 등록 안 함)
//
// 저장(캐시) 규칙 — 위치 같은 개인 정보는 절대 저장하지 않음
//   /api/*            : 저장하지 않음 (서버 응답, 위치·계정 정보)
//   /assets/*         : 저장해 두고 씀 (빌드할 때 파일 이름에 내용 해시가 붙어 내용이 바뀌면 이름도 바뀜)
//   화면 주소(페이지)   : 항상 서버에서 새로 받고, 인터넷이 끊겼을 때만 저장해 둔 첫 화면을 보여줌
//   그 밖(지도·글꼴·위험도 데이터 등) : 서비스 워커가 손대지 않음 (브라우저 기본 동작)
const CACHE = 'anshim-v1'; // 저장 규칙을 바꾸면 숫자를 올림 → 옛 저장소는 activate 때 지움

self.addEventListener('install', () => self.skipWaiting()); // 새 버전을 기다리지 않고 바로 적용

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim(); // 이미 열린 화면도 이 서비스 워커가 맡음
  })());
});

// 첫 화면(index.html)을 저장하고, 그 화면이 쓰지 않는 옛 빌드 파일은 지움 (배포할 때마다 쌓이지 않게)
async function saveHome(res) {
  const html = await res.clone().text();
  const cache = await caches.open(CACHE);
  await cache.put('/', res);
  const used = new Set((html.match(/\/assets\/[^"'\s>]+/g) || []));
  for (const k of await cache.keys()) {
    const p = new URL(k.url).pathname;
    if (p.startsWith('/assets/') && !used.has(p)) await cache.delete(k);
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // 카카오맵·글꼴 등 다른 사이트
  if (url.pathname.startsWith('/api/')) return;       // 서버 API 는 저장하지 않음

  if (req.mode === 'navigate') {
    // 페이지: 서버 먼저. 받으면 첫 화면을 저장해 두고, 인터넷이 끊기면 저장한 것을 보여줌
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && url.pathname === '/') e.waitUntil(saveHome(res.clone()));
        return res;
      } catch (err) {
        const cached = await caches.match('/');
        return cached || Response.error();
      }
    })());
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    // 빌드 파일: 저장해 둔 게 있으면 그것, 없으면 받아서 저장
    e.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    })());
  }
});

// 알림(이탈·도착)을 누르면 열려 있는 앱 화면으로 돌아감. 없으면 새로 엶
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = list.find(c => new URL(c.url).origin === self.location.origin && !new URL(c.url).pathname.startsWith('/s/'));
    if (app) return app.focus();
    return self.clients.openWindow('/');
  })());
});
