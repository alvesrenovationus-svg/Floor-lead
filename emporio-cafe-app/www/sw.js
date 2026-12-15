/* Empório Café · service worker (modelo: o build preenche a versão e a lista; não edite a cópia em www/)
   Guarda o aplicativo inteiro no aparelho para abrir sem internet.
   - página: tenta a rede primeiro (cardápio e preços sempre atuais) e cai para a cópia guardada;
   - arquivos com hash no nome (fotos, fontes, modelos 3D, app.css, app.js): cópia guardada primeiro, nunca mudam;
   - o resto (ícones, manifest): cópia guardada e atualiza por trás. */
const VERSION = '1.0.0-58e3827338b5';
const PAGE = '8c6f2b7f6ecc';                                       /* marca da página desta versão (o app compara com a que está na tela) */
const SCOPE = self.registration.scope;                         /* a pasta do app, terminando em "/" */
const ROOT = new URL(SCOPE).pathname;
/* o nome do cache leva a pasta: dois apps no mesmo endereço (site.com/loja-a/, site.com/loja-b/) não se apagam */
const PREFIX = 'eca:' + ROOT + ':';
const CACHE = PREFIX + VERSION;
const PRECACHE = ["app.ad240cd562.css","app.ad6c2d293e.js","assets/brand/logo.b7fbb12b36.svg","assets/fonts/figtree.4ba7d3d096.woff2","assets/fonts/great-vibes.c59dc73d29.woff2","assets/fonts/league-gothic.44dceee4d9.woff2","assets/fonts/young-serif.6ba68b9927.woff2","assets/img/ac.a1d869c510.webp","assets/img/ag.6c8006da69.webp","assets/img/ba.33e69b377a.webp","assets/img/bc.bfd85c7370.webp","assets/img/bf.d2f0aab427.webp","assets/img/bg.7f7eff2296.webp","assets/img/bj.c32a589141.webp","assets/img/bm.89174c2795.webp","assets/img/br.34cb00f878.webp","assets/img/cap.1c227667fa.webp","assets/img/cc.55155e3044.webp","assets/img/ch.869e210252.webp","assets/img/cl.9207a04cb9.webp","assets/img/cm.6e11880b4f.webp","assets/img/cm2.07a24343c5.webp","assets/img/cp.1ed4abafdd.webp","assets/img/cu.7451fbb7d0.webp","assets/img/cv.e6c966d570.webp","assets/img/cx.af9a402167.webp","assets/img/ep.5276e21af2.webp","assets/img/es.0b0aeb5abe.webp","assets/img/ex.0563e83338.webp","assets/img/fg.c4a87962ac.webp","assets/img/fj.93168f11cd.webp","assets/img/fo.e0732f87a6.webp","assets/img/ga.ebedca168f.webp","assets/img/hb.088d0a95a7.webp","assets/img/hd.3a54552858.webp","assets/img/ks.2a370095b4.webp","assets/img/mm.ea28c51d5e.webp","assets/img/mq.e97f12f909.webp","assets/img/pa.d3b1ba0a2e.webp","assets/img/pc.2a8f11f94d.webp","assets/img/pf.865f7b8646.webp","assets/img/pff.cbcd5d3727.webp","assets/img/pg.4c00667021.webp","assets/img/pi.4e47faa540.webp","assets/img/pl.0c4f63f12c.webp","assets/img/pq.fe0b1c00b9.webp","assets/img/pqr.90505516a6.webp","assets/img/ps.cad6a9c760.webp","assets/img/pt.78348bf669.webp","assets/img/pu.950beb8807.webp","assets/img/rg.7a1cdf75fd.webp","assets/img/rs.9003ff1f90.webp","assets/img/sl.7a0d7813e6.webp","assets/img/sm.a997f0782e.webp","assets/img/sn.f15635cd34.webp","assets/img/sp.55b9128b00.webp","assets/img/sv.18ee7de0ab.webp","assets/img/tp.0c1d55b2e6.webp","assets/img/ts.92d7f3ab5b.webp","assets/img/va.430642b12b.webp","assets/img/xt.e32b1d1a5b.webp","assets/img/zc.618bd7a9aa.webp","assets/img/zf.ed4590ea63.webp","assets/img/zm.f509f7801e.webp","assets/img/zp.b99c037b0d.webp","assets/m3d/cx-tex.d6b5986eea.webp","assets/m3d/cx.61a680ce03.bin","assets/m3d/pq-tex.08f726dc83.webp","assets/m3d/pq.6ea84359c6.bin","assets/m3d/pu-tex.0c73a1c378.webp","assets/m3d/pu.d3c6b260c9.bin","assets/m3d/xt-tex.4afe9960f9.webp","assets/m3d/xt.abdbedf536.bin","icons/apple-touch-icon.png","icons/favicon-32.png","icons/icon-192.png","index.html","manifest.webmanifest"];
const SHELL = SCOPE;                                           /* a página fica guardada pelo endereço da pasta */
const NAV_TIMEOUT = 3500;

const abs = u => new URL(u, SCOPE).href;
const hashed = url => /\.[0-9a-f]{8,}\.[a-z0-9]+$/i.test(new URL(url).pathname);
const isHtml = res => (res.headers.get('content-type') || '').indexOf('text/html') >= 0;
const isShell = url => { const p = new URL(url).pathname; return p === ROOT || p === ROOT + 'index.html'; };
/* hospedagens que redirecionam (index.html → pasta) devolvem uma resposta "redirecionada", que o navegador
   recusa ao abrir a página pelo cache: guarda uma cópia limpa */
const clean = res => res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
const mine = () => caches.open(CACHE);
/* procura só nos caches deste app (o da versão atual primeiro). Cache com defeito não derruba nada: segue pela rede */
async function lookup(url) {
  try {
    const cur = await (await mine()).match(url);
    if (cur) return cur;
    for (const key of await caches.keys()) {
      if (key === CACHE || !key.startsWith(PREFIX)) continue;
      const hit = await (await caches.open(key)).match(url);
      if (hit) return hit;
    }
  } catch (e) { /* segue pela rede */ }
  return undefined;
}

async function fetchShell() {
  /* a pasta primeiro (é o endereço que as pessoas abrem); se a hospedagem não servir a pasta, o index.html */
  let res = await fetch(new Request(SCOPE, { cache: 'reload' })).catch(() => null);
  if (!res || !res.ok || !isHtml(res)) res = await fetch(new Request(abs('index.html'), { cache: 'reload' }));
  if (!res.ok || !isHtml(res)) throw new Error('precache index.html ' + res.status);
  return clean(res);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await mine();
      await Promise.all(PRECACHE.map(async rel => {
        if (rel === 'index.html') { await cache.put(SHELL, await fetchShell()); return; }
        const url = abs(rel);
        if (hashed(url)) {                    /* já baixado por uma versão anterior: reaproveita */
          const hit = await lookup(url);
          if (hit) { await cache.put(url, hit); return; }
        }
        /* arquivo com hash no nome nunca muda: vale o que o navegador acabou de baixar para a página */
        const res = await fetch(new Request(url, hashed(url) ? {} : { cache: 'reload' }));
        if (!res.ok) throw new Error('precache ' + rel + ' ' + res.status);
        await cache.put(url, clean(res));
      }));
    } catch (e) {
      /* instalação pela metade não fica no aparelho: a versão anterior continua valendo inteira */
      await caches.delete(CACHE).catch(() => { });
      throw e;
    }
    /* a versão nova fica pronta e espera: quem pede para ela entrar é a página, já carregada e parada
       (mensagem "skip"), ou o próprio navegador na próxima vez que o app for aberto do zero.
       Trocar sozinha no meio de um carregamento faz o navegador perder a troca */
  })());
});

/* páginas deste app abertas agora (fora a que está sendo aberta) */
async function openPages(event) {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return all.filter(c => c.url.startsWith(SCOPE) && (!event || (c.id !== event.resultingClientId && c.id !== event.clientId)));
}
/* apaga as versões ANTERIORES a esta ("keep" = quantas das mais recentes ficam). A lista vem na ordem de criação:
   o que foi criado depois deste cache é uma versão mais nova ainda sendo instalada, e não pode ser tocado */
async function tidy(keep) {
  const own = (await caches.keys()).filter(key => key.startsWith(PREFIX)), at = own.indexOf(CACHE);
  if (at < 1) return;
  for (const key of own.slice(0, Math.max(0, at - keep))) await caches.delete(key);
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    /* uma página que ficou aberta ainda pode pedir fotos da versão anterior: ela fica até o app ser aberto de novo */
    await tidy((await openPages()).length ? 1 : 0);
    await self.clients.claim();
  })());
});

async function put(url, res) {
  try { await (await mine()).put(url, res); } catch (e) { /* sem espaço: segue pela rede */ }
}

async function navigate(event) {
  const req = event.request;
  if (!isShell(req.url)) {
    /* outro endereço dentro da pasta: vale a rede; sem rede, abre o app */
    try { return await fetch(req); } catch (e) { return (await lookup(SHELL)) || Response.error(); }
  }
  const fromNet = (async () => {
    /* "no-cache": confere com o servidor mesmo quando a hospedagem manda o navegador guardar a página por um tempo
       (senão uma página velha voltaria e seria gravada por cima da nova) */
    const res = await fetch(req, { cache: 'no-cache' }).catch(() => fetch(req));
    /* grava por trás: a página começa a aparecer assim que o servidor responde */
    if (res.ok && isHtml(res)) event.waitUntil(put(SHELL, clean(res.clone())));
    return res;
  })();
  event.waitUntil(fromNet.catch(() => { }));
  /* app aberto do zero (nenhuma outra página dele aberta): a versão anterior não é mais necessária */
  event.waitUntil(openPages(event).then(pages => pages.length ? null : tidy(0)).catch(() => { }));
  /* resposta boa da rede (ou um redirecionamento da hospedagem) dentro do prazo; senão, a cópia guardada */
  const good = fromNet.then(res => (res.ok && isHtml(res)) || res.type === 'opaqueredirect' ? res : null, () => null);
  const timer = new Promise(resolve => setTimeout(resolve, NAV_TIMEOUT, null));
  const first = await Promise.race([good, timer]);
  if (first) return first;
  const cached = await lookup(SHELL);
  if (cached) return cached;
  return fromNet;                              /* primeira visita: o que a rede der */
}

async function cacheFirst(event) {
  const hit = await lookup(event.request.url);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok) event.waitUntil(put(event.request.url, res.clone()));
  return res;
}

async function staleWhileRevalidate(event) {
  const hit = await lookup(event.request.url);
  const fresh = fetch(event.request).then(res => { if (res.ok) return put(event.request.url, clean(res.clone())).then(() => res); return res; });
  if (hit) { event.waitUntil(fresh.catch(() => { })); return hit; }
  return fresh;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !req.url.startsWith(SCOPE)) return;
  if (req.mode === 'navigate') { event.respondWith(navigate(event)); return; }
  if (req.headers.has('range')) return;
  event.respondWith(hashed(req.url) ? cacheFirst(event) : staleWhileRevalidate(event));
});

self.addEventListener('message', event => {
  if (event.data === 'skip') { self.skipWaiting(); return; }
  if (event.data === 'version' && event.source) event.source.postMessage({ version: VERSION, page: PAGE });
});
