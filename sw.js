/* ラマダッシュ Service Worker（オフライン対応）
 * ・一度オンラインで開くと端末に保存し、次から圏外でも開ける
 * ・オンライン中は最新版を取りに行くので、ふだんの更新でこのファイルを変える必要はない
 * ・アプリで使うファイルを増やしたときは FILES に追加する
 */
const PREFIX = 'llama-dash-';
const APP = PREFIX + 'app-v1';
const FONT = PREFIX + 'font-v1';
const TIMEOUT_MS = 3000;
const abs = f => new URL(f, self.registration.scope).href;
const PAGES = ['./', 'index.html', 'llama-dash.html'].map(abs);       // 公開のしかたで名前が変わるので、ある分だけ保存する
const FILES = PAGES.concat([].map(abs));

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(APP);
  const saved = await Promise.all(FILES.map(async u => {
    try {
      const res = await fetch(u, { cache: 'no-cache' });
      if (res.ok) { await cache.put(u, res); return u; }
      await res.arrayBuffer();           // 無いファイルの応答も読み切る（残すと通信が詰まり、保存が終わらなくなる）
    } catch (err) {}
  }));
  if (!saved.some(u => PAGES.includes(u))) throw new Error('ページ本体を保存できませんでした');
  await self.skipWaiting();
})()));

// 同じドメインの他のアプリの保存データは消さない（自分の古いものだけ消す）
self.addEventListener('activate', e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== APP && k !== FONT).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(url.href));
    return;
  }
  const key = url.origin + url.pathname;
  if (FILES.includes(key)) e.respondWith(networkFirst(e, key));
});

// ネット優先。圏外・エラー・時間切れのときは保存済みを返す
async function networkFirst(e, key) {
  const cache = await caches.open(APP);
  const net = fetch(key, { cache: 'no-cache' }).then(async res => {
    if (res.ok) { try { await cache.put(key, res.clone()); } catch (err) {} }
    return res;
  });
  e.waitUntil(net.catch(() => {}));      // 時間切れのあとに届いた最新版も保存する
  let timer;
  const timeout = new Promise(r => { timer = setTimeout(r, TIMEOUT_MS); });
  const res = await Promise.race([net.catch(() => null), timeout]);
  clearTimeout(timer);
  if (res && res.ok) return res;
  return (await cache.match(key)) || net;
}

// 中身が変わらないもの（フォントなど）は保存済み優先
async function cacheFirst(href) {
  const cache = await caches.open(FONT);
  const hit = await cache.match(href);
  if (hit) return hit;
  const res = await fetch(href, { mode: 'cors', credentials: 'omit' });
  if (res.ok) { try { await cache.put(href, res.clone()); } catch (err) {} }
  return res;
}
