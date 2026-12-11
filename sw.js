/* オフラインでも開けるようにするための仕組み（Service Worker）
 * ネットにつながれば最新を使い、3秒以内に返事がなければ保存分で開く。 */
const PREFIX = 'code-scanner-';
const CACHE = PREFIX + '2026.12.11-1c2178';
const FILES = ['./', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(FILES.map((f) => c.add(f).catch(() => null))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // 同じサイトの別アプリの保存分は消さない（自分の古い版だけ消す）
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  // 試作版（preview/）は別のアプリとして扱い、ここでは保存しない
  if (url.pathname.startsWith(scope.pathname + 'preview/')) return;
  const fromNet = fetch(req).then((res) => {
    // 転送されたもの・エラーは保存しない
    if (res && res.ok && !res.redirected && res.type === 'basic') {
      // ?openExternalBrowser=1 などの付いた形ごとに増やさない
      const key = url.search ? url.origin + url.pathname : req;
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});
    }
    return res;
  });
  const fromCache = () => caches.match(req, { ignoreSearch: true })
    .then((r) => r || (req.mode === 'navigate' ? caches.match('./') : undefined));
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => fromCache().then(finish), 3000);
    // サーバーがエラーを返したときは、保存分があればそちらを使う
    fromNet.then((r) => { clearTimeout(timer); if (r.ok) finish(r); else fromCache().then((c) => finish(c || r)); })
      .catch(() => { clearTimeout(timer); fromCache().then((r) => { if (r) finish(r); else if (!done) { done = true; resolve(Response.error()); } }); });
  }));
});
