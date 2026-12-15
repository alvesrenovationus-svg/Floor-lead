/* Empório Café · service worker (modelo: o build preenche a versão e a lista; não edite a cópia em www/)
   Guarda o aplicativo inteiro no aparelho para abrir sem internet.
   - página: tenta a rede primeiro (cardápio e preços sempre atuais) e cai para a cópia guardada;
   - arquivos com hash no nome (fotos, fontes, modelos 3D, app.css, app.js): cópia guardada primeiro, nunca mudam;
   - o resto (ícones, manifest): cópia guardada e atualiza por trás. */
const VERSION = '__VERSION__';
const PREFIX = 'eca-';
const CACHE = PREFIX + VERSION;
const PRECACHE = __PRECACHE__;
const SHELL = new URL('index.html', self.registration.scope).href;
const NAV_TIMEOUT = 3500;

const abs = u => new URL(u, self.registration.scope).href;
const hashed = url => /\.[0-9a-f]{8,}\.[a-z0-9]+$/i.test(new URL(url).pathname);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async rel => {
      const url = abs(rel);
      if (hashed(url)) {                      /* já baixado por uma versão anterior: reaproveita */
        const hit = await caches.match(url);
        if (hit) { await cache.put(url, hit); return; }
      }
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (!res.ok) throw new Error('precache ' + rel + ' ' + res.status);
      await cache.put(url, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function put(url, res) {
  try { const cache = await caches.open(CACHE); await cache.put(url, res); } catch (e) { /* sem espaço: segue pela rede */ }
}

async function navigate(event) {
  const fromNet = (async () => {
    const res = await fetch(event.request);
    const type = res.headers.get('content-type') || '';
    if (res.ok && !res.redirected && type.indexOf('text/html') >= 0) await put(SHELL, res.clone());
    return res;
  })();
  event.waitUntil(fromNet.catch(() => { }));
  const timer = new Promise(resolve => setTimeout(resolve, NAV_TIMEOUT, null));
  const first = await Promise.race([fromNet.catch(() => null), timer]);
  if (first) return first;
  const cached = await caches.match(SHELL);
  if (cached) return cached;
  return fromNet;
}

async function cacheFirst(event) {
  const hit = await caches.match(event.request.url);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok) event.waitUntil(put(event.request.url, res.clone()));
  return res;
}

async function staleWhileRevalidate(event) {
  const hit = await caches.match(event.request.url);
  const fresh = fetch(event.request).then(res => { if (res.ok) return put(event.request.url, res.clone()).then(() => res); return res; });
  if (hit) { event.waitUntil(fresh.catch(() => { })); return hit; }
  return fresh;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !req.url.startsWith(self.registration.scope)) return;
  if (req.mode === 'navigate') { event.respondWith(navigate(event)); return; }
  if (req.headers.has('range')) return;
  event.respondWith(hashed(req.url) ? cacheFirst(event) : staleWhileRevalidate(event));
});

self.addEventListener('message', event => {
  if (event.data === 'version' && event.source) event.source.postMessage({ version: VERSION });
});
