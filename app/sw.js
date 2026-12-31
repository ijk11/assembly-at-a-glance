// 앱 화면 파일과 한 번 본 데이터를 저장해 오프라인에서도 열리게 한다.
const CACHE = 'assembly-v2';
const SHELL = ['./', 'app.js', 'status.js', 'topics.js', 'summary.js', 'learn.js', 'search.js', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png',
  'data/meta.json', 'data/org.json', 'data/members.json', 'data/committees.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 온라인이면 항상 최신 것을, 연결이 없으면 저장해 둔 것을 보여준다.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      if (e.request.cache === 'reload') throw err; // 업데이트 버튼: 저장해 둔 것으로 대신하지 않는다
      const hit = await cache.match(e.request, { ignoreSearch: true })
        || (e.request.mode === 'navigate' && await cache.match('./'));
      if (hit) return hit;
      throw err;
    }
  })());
});
