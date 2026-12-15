/* Empório Café · testes do aplicativo
   Roda inteiro a cada mudança:  node tests/run.cjs  (ou npm test, que monta o app antes)
   Abre o app montado (www/) em um navegador de verdade, sem internet de fora, com a hora da loja simulada,
   e confere abas, pedido, botão Voltar, instalação, modo offline e a mensagem do WhatsApp
   (comparada com a do site original). Nenhuma mensagem é enviada: o link é só lido. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/app.config.json'), 'utf8'));
const SRC = path.join(ROOT, cfg.source);
const ONE = path.join(ROOT, 'dist', 'Emporio-Cafe-app-previa.html');
const SHOTS = process.env.SHOTS || '';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);

let pass = 0; const fails = [];
function check(name, ok, detail) {
  if (ok) { pass++; if (process.env.VERBOSE) console.log('  ✓ ' + name); return true; }
  fails.push(name + (detail !== undefined ? '  →  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
  console.log('  ✗ ' + name + (detail !== undefined ? '  →  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
  return false;
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 2 : tol);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* hora da loja: terça, 15/12/2026, 12:30 em Nova York (loja aberta, delivery aberto) */
const OPEN = Date.UTC(2026, 11, 15, 17, 30, 0);
/* domingo, 20/12/2026, 23:10 em Nova York (loja fechada) */
const CLOSED = Date.UTC(2026, 11, 21, 4, 10, 0);

const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const UA_IG = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.85';
const UA_AND = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

let browser, server, base;
async function serve(dir) {
  const { handler } = await import(path.join(ROOT, 'tools/serve.mjs'));
  const s = http.createServer(handler(dir));
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { s, url: `http://localhost:${s.address().port}/` };
}

/* abre uma página do app; devolve { page, ctx, errs } */
async function open(o) {
  o = o || {};
  const ctx = await browser.newContext({
    viewport: { width: o.w || 390, height: o.h || 844 }, deviceScaleFactor: 1,
    isMobile: o.mobile !== false && (o.w || 390) < 1000, hasTouch: (o.w || 390) < 1000,
    userAgent: o.ua, reducedMotion: o.reduce ? 'reduce' : 'no-preference', serviceWorkers: o.sw ? 'allow' : 'block'
  });
  const now = o.now === undefined ? OPEN : o.now;
  await ctx.addInitScript(t => { window.__ecNow = t; }, now);
  if (o.init) await ctx.addInitScript(o.init);
  if (o.storage) await ctx.addInitScript(s => { try { for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { } }, o.storage);
  /* nada sai para a internet: só o próprio app (localhost) e arquivos locais */
  await ctx.route(u => !/^(http:\/\/localhost|http:\/\/127\.0\.0\.1|file:|data:|blob:|about:)/.test(u.toString()), r => r.abort());
  if (o.block) await ctx.route(u => o.block.test(u.toString()), r => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' && !/GPU stall|Failed to load resource: net::ERR_FAILED/.test(m.text())) errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('requestfailed', r => { if (/^http:\/\/localhost/.test(r.url()) && !/ERR_ABORTED/.test((r.failure() || {}).errorText || '')) errs.push('falhou: ' + r.url()); });
  await page.goto(o.url || base + (o.hash || ''));
  await page.waitForFunction(() => document.documentElement.classList.contains('ec-on') && (window.__eca || !document.documentElement.classList.contains('app')));
  await page.waitForTimeout(o.wait == null ? 500 : o.wait);
  return { page, ctx, errs };
}
const S = page => page.evaluate(() => window.__eca());
const tabOf = async page => (await S(page)).tab;
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const tapTab = async (page, t) => { await page.click(`.tab[data-tab="${t}"]`); await page.waitForTimeout(250); };
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; }, sel);
const rect = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height }; }, sel);
const theme = page => page.evaluate(() => { const m = [...document.querySelectorAll('meta[name="theme-color"]')].find(x => !x.media || matchMedia(x.media).matches); return m ? m.content : ''; });

/* monta um pedido e chega à tela de confirmação; devolve o texto da mensagem do WhatsApp */
async function buildOrder(page, o) {
  o = o || {};
  if (o.goMenu) await tapTab(page, 'menu');
  await page.click('#cats [data-add="xt"]');
  await page.click('#cats [data-add="pq"]'); await page.click('#cats .stp [data-add="pq"]');
  await page.click('#cats .add[data-open="ps"]');
  await page.waitForSelector('#dItem[open]');
  await page.click('#dItem input[name="iopt"][value="0"]', { force: true });
  await page.fill('#iNote', 'sem cebola');
  await page.click('#dItem [data-act="iAdd"]');
  await page.waitForTimeout(350);
  await page.click('#fab');
  await page.waitForSelector('#dOrder[open]');
  await page.click('#oFoot [data-act="toCk"]');
  if (o.pickup) await page.click('#ckForm input[name="mode"][value="ret"]', { force: true });
  await page.fill('#ckName', 'Maria Teste');
  await page.fill('#ckPhone', '2675550100');
  if (!o.pickup) { await page.fill('#ckAddr', '123 Test St'); await page.fill('#ckComp', 'Apt 2'); }
  if (o.cash) { await page.click('#ckForm input[name="pay"][value="cash"]', { force: true }); await page.fill('#ckTroco', '50'); }
  await page.fill('#ckObs', 'tocar a campainha');
  await page.click('#oFoot [data-act="toRev"]');
  await page.waitForSelector('#waSend');
  if (!o.cash) await page.click('#paid');
  const href = await page.getAttribute('#waSend', 'href');
  return href || '';
}
const waText = href => decodeURIComponent((href.split('?text=')[1] || ''));

/* "publica" uma versão nova na pasta: troca um texto da página (ex.: um preço), a marca da página e a versão */
function publish(dir, from, to, tag) {
  tag = tag || 'b';
  const idx = path.join(dir, 'index.html'), swf = path.join(dir, 'sw.js');
  let h = fs.readFileSync(idx, 'utf8'); const w = fs.readFileSync(swf, 'utf8');
  const id = / data-page="([^"]+)"/.exec(h)[1];
  if (from) { if (!h.includes(from)) throw new Error('publish: não achei ' + from); h = h.replace(from, to); }
  fs.writeFileSync(idx, h.replace(` data-page="${id}"`, ` data-page="${id}${tag}"`));
  fs.writeFileSync(swf, w.replace(/const VERSION = '([^']+)'/, `const VERSION = '$1-${tag}'`).replace(/const PAGE = '([^']+)'/, `const PAGE = '$1${tag}'`));
}
const appReady = page => page.waitForFunction(() => window.__eca && document.documentElement.classList.contains('ec-on'), null, { timeout: 20000 });
const swUpdate = page => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); try { await r.update(); } catch (e) { return String(e); } return 'ok'; });
/* estado do service worker visto pela página (i = instalando, w = esperando, a = ativo), sem acordar o service worker */
const swState = page => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? (r.installing ? 'i' : '') + (r.waiting ? 'w' : '') + (r.active ? 'a' : '') : ''; });
const swVersion = page => page.evaluate(() => new Promise(res => { const c = navigator.serviceWorker.controller; if (!c) return res(''); navigator.serviceWorker.addEventListener('message', e => res(e.data && e.data.version || ''), { once: true }); c.postMessage('version'); setTimeout(() => res(''), 1500); }));
/* espera a versão nova assumir o controle (quem pede a troca é a própria página, sozinha) */
async function settled(page, re, ms) {
  const t = Date.now();
  while (Date.now() - t < (ms || 30000)) {
    try { if ((await swState(page)) === 'a' && re.test(await swVersion(page))) return true; } catch (e) { /* a página está recarregando */ }
    await sleep(250);
  }
  return false;
}
/* o app vai para o fundo e volta (ex.: a pessoa abriu o WhatsApp e voltou); "min" = minutos que ficou fora */
const awayAndBack = (page, min) => page.evaluate(m => {
  const real = Date.now;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!window.__hid });
  window.__hid = true; Date.now = () => real() - m * 60000; document.dispatchEvent(new Event('visibilitychange'));
  Date.now = real; window.__hid = false; document.dispatchEvent(new Event('visibilitychange'));
}, min || 0);
const priceOf = (page, id) => page.evaluate(i => { const e = document.querySelector(`#cats [data-row="${i}"] .pr`); return e ? e.textContent : ''; }, id);

/* ==================================================================== */
const groups = [];
const group = (name, fn) => groups.push({ name, fn });

group('arquivos do app', async () => {
  const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');
  const src = fs.readFileSync(SRC, 'utf8');
  check('página leve (menos de 400 KB)', html.length < 400 * 1024, html.length);
  check('nenhum arquivo grande embutido na página', !(html.match(/data:[a-z0-9.+\/-]+;base64,[A-Za-z0-9+\/=]{1500,}/gi) || []).length);
  check('html marcado como aplicativo', /<html[^>]*class="[^"]*\bapp\b/.test(html) && /data-tab="home"/.test(html) && /data-sw="sw.js"/.test(html));
  check('viewport cobre a tela inteira', /viewport-fit=cover/.test(html));
  check('manifest ligado', /<link rel="manifest" href="manifest.webmanifest">/.test(html));
  check('ícone para iPhone ligado', /<link rel="apple-touch-icon" href="icons\/apple-touch-icon.png">/.test(html));
  /* tudo o que a página cita existe */
  const refs = [...new Set([...html.matchAll(/(?:assets|icons)\/[A-Za-z0-9_.\/-]+\.[a-z0-9]+/g)].map(m => m[0]))];
  const missing = refs.filter(r => !fs.existsSync(path.join(WWW, r)));
  check('todo arquivo citado existe (' + refs.length + ')', refs.length > 60 && !missing.length, missing.slice(0, 5));
  /* cardápio idêntico ao do site */
  const cats = h => [...h.matchAll(/<script type="application\/json" data-ec="cat">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const a = cats(src), b = cats(html);
  check('mesmas categorias do site', a.length === b.length && a.length > 5, [a.length, b.length]);
  let same = true, imgs = 0, bad = '';
  a.forEach((k, i) => k.items.forEach((x, j) => {
    const y = (b[i] || { items: [] }).items[j] || {};
    for (const f of ['id', 'n', 'd', 'de', 'p', 't', 'te', 'o', 'oe', 'f', 'c', 'cu', 'off', 'm']) if (x[f] !== y[f]) { same = false; bad = x.id + '.' + f; }
    if (/^data:/.test(x.img)) {
      const buf = Buffer.from(x.img.split(',')[1], 'base64'), file = path.join(WWW, y.img || 'x');
      if (!fs.existsSync(file) || !fs.readFileSync(file).equals(buf)) { same = false; bad = x.id + '.img'; } else imgs++;
    }
  }));
  check('mesmos itens, preços, textos e fotos do site', same, bad);
  check('58 fotos extraídas byte a byte', imgs === 58, imgs);
  const conf = h => JSON.parse(/<script type="application\/json" data-ec="config">([\s\S]*?)<\/script>/.exec(h)[1]);
  const ca = conf(src), cb = conf(html);
  check('mesmos dados da loja (WhatsApp, Zelle, taxa, mínimo, horários)', ['name', 'wa', 'phone', 'zelle', 'zelleName', 'fee', 'min', 'addr1', 'addr2', 'ig'].every(k => ca[k] === cb[k]) && JSON.stringify(ca.hours) === JSON.stringify(cb.hours));
  /* scripts do site intactos (fora os textos trocados de propósito) */
  const scripts = h => [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  let sa = scripts(src), sb = scripts(html);
  for (const p of cfg.textPatches) sa = sa.map(s => s.split(p.from).join(p.to));
  check('os 4 scripts do site não foram alterados', sa.length === 4 && sb.length === 4 && sa.every((s, i) => s === sb[i]));
  for (const p of cfg.textPatches) check('texto trocado: ' + p.why, html.includes(p.to) && !html.includes(p.from));
  /* manifest */
  const man = JSON.parse(fs.readFileSync(path.join(WWW, 'manifest.webmanifest'), 'utf8'));
  check('manifest: nome, início, escopo e modo de tela', man.name === 'Empório Café' && man.short_name && man.start_url === './' && man.scope === './' && man.display === 'standalone');
  check('manifest: sem "id" (vale a pasta do app; um id relativo valeria para o domínio inteiro)', !('id' in man));
  check('manifest: cores', /^#[0-9a-f]{6}$/i.test(man.theme_color) && /^#[0-9a-f]{6}$/i.test(man.background_color));
  const png = f => { const b = fs.readFileSync(path.join(WWW, f)); return b.slice(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : [0, 0]; };
  for (const ic of man.icons) { const [w, h] = png(ic.src); check('ícone ' + ic.src + ' tem ' + ic.sizes, ic.sizes === w + 'x' + h && ic.type === 'image/png'); }
  check('manifest: ícones 192 e 512, normais e recortáveis', ['any', 'maskable'].every(p => ['192x192', '512x512'].every(s => man.icons.some(i => i.purpose === p && i.sizes === s))));
  check('ícone do iPhone tem 180px e não é transparente', png('icons/apple-touch-icon.png').join('x') === '180x180' && fs.readFileSync(path.join(WWW, 'icons/apple-touch-icon.png'))[25] === 2);
  check('manifest: atalhos apontam para dentro do app', man.shortcuts.length === 2 && man.shortcuts.every(s => /^\.\/#/.test(s.url)));
  /* service worker */
  const sw = fs.readFileSync(path.join(WWW, 'sw.js'), 'utf8');
  const list = JSON.parse(/const PRECACHE = (\[[^\]]*\]);/.exec(sw)[1]);
  check('service worker: versão preenchida', /const VERSION = '1\.0\.0-[0-9a-f]{12}'/.test(sw));
  const pid = (/<html[^>]* data-page="([0-9a-f]{12})"/.exec(html) || [])[1];
  check('página e service worker levam a mesma marca de versão da página', !!pid && sw.includes(`const PAGE = '${pid}'`), pid);
  check('página tem a proteção para quando o script do app não carrega', /<script data-eca="guard">/.test(html) && html.indexOf('data-eca="guard"') > html.indexOf('<script src="app.'));
  check('service worker: lista com a página, o estilo, o script, as fotos, as fontes e o 3D', list.includes('index.html') && list.some(f => /^app\..*\.css$/.test(f)) && list.some(f => /^app\..*\.js$/.test(f)) && list.filter(f => /^assets\/img\//.test(f)).length === 58 && list.filter(f => /^assets\/fonts\//.test(f)).length === 4 && list.filter(f => /^assets\/m3d\//.test(f)).length === 8);
  check('service worker: todo arquivo da lista existe', list.every(f => fs.existsSync(path.join(WWW, f))));
  check('prévia em arquivo único existe', fs.existsSync(ONE) && fs.statSync(ONE).size > 3e6);
});

group('abas no celular', async () => {
  const { page, ctx, errs } = await open();
  check('abre no início', (await tabOf(page)) === 'home');
  check('barra de abas visível com 4 abas', (await vis(page, '#tabs')) && (await page.locator('.tab').count()) === 4);
  const tb = await rect(page, '#tabs');
  check('barra de abas colada embaixo, na largura da tela', near(tb.bottom, 844) && near(tb.w, 390) && tb.h >= 56, tb);
  const sizes = await page.evaluate(() => [...document.querySelectorAll('.tab')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  check('cada aba tem alvo de toque de 44px ou mais', sizes.every(s => s[0] >= 44 && s[1] >= 44), sizes);
  check('rótulos em português', (await page.locator('.tab span').allTextContents()).join('|') === 'Início|Cardápio|Pedido|Loja');
  check('aba Início marcada como atual', (await page.getAttribute('.tab[data-tab="home"]', 'aria-current')) === 'page');
  check('início: cardápio e rodapé escondidos', !(await vis(page, 'main')) && !(await vis(page, 'footer')) && (await vis(page, '#topo')));
  check('início: sem rolagem lateral', (await overflow(page)) === 0);
  check('início: palco 3D ligado', (await page.evaluate(() => window.__moState && window.__moState().gl)) === true);
  const foot = await rect(page, '.mo-foot');
  check('início: botão "Ver cardápio" fica acima da barra de abas', foot.bottom <= tb.top - 4, [foot.bottom, tb.top]);
  check('início: cor da barra de status é a do palco', (await theme(page)) === '#f3ebdb', await theme(page));
  await shot(page, '01-inicio');

  await tapTab(page, 'menu');
  check('aba Cardápio abre o cardápio', (await tabOf(page)) === 'menu' && (await vis(page, '#cardapio')) && (await vis(page, '#q')));
  check('cardápio: início fora da tela e invisível', !(await vis(page, '#mz')) && !(await vis(page, 'footer')) && !(await vis(page, '#como')));
  check('cardápio: aba marcada como atual', (await page.getAttribute('.tab[data-tab="menu"]', 'aria-current')) === 'page' && (await page.getAttribute('.tab[data-tab="home"]', 'aria-current')) === null);
  const stick = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stick')));
  check('cardápio: a barra de busca foi medida ao aparecer', stick > 90 && stick < 200, stick);
  check('cardápio: 58 itens e 11 capítulos', (await page.locator('#cats .row').count()) === 58 && (await page.locator('#cats .ch-hd').count()) === 11);
  await page.waitForTimeout(900);
  const seen = await page.evaluate(() => [...document.querySelectorAll('#cats .row')].slice(0, 4).map(r => +getComputedStyle(r).opacity));
  check('cardápio: os primeiros itens aparecem', seen.every(o => o > 0.9), seen);
  check('cardápio: sem rolagem lateral', (await overflow(page)) === 0);
  check('cardápio: cor da barra de status branca', (await theme(page)) === '#ffffff');
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' })); await page.waitForTimeout(300);
  const bar = await rect(page, 'main .bar');
  check('cardápio: busca e categorias presas no topo ao rolar', near(bar.top, 0, 1), bar.top);
  check('cardápio: nada acima da barra presa', (await page.evaluate(() => { const e = document.elementFromPoint(195, 2); return !!e && !!e.closest('.bar'); })));
  await shot(page, '02-cardapio');
  /* chip de categoria rola até a seção */
  await page.click('#chips .chip:nth-child(3)'); await page.waitForTimeout(900);
  const c2 = await rect(page, '#cat2');
  check('cardápio: tocar na categoria rola até ela', c2.top > 60 && c2.top < 220, c2.top);
  /* memória de rolagem por aba */
  await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' })); await page.waitForTimeout(150);
  await tapTab(page, 'store');
  check('aba Loja abre a loja', (await tabOf(page)) === 'store' && (await vis(page, '#como')) && (await vis(page, '#visite')) && (await vis(page, 'footer')) && !(await vis(page, '#cardapio')));
  check('loja: começa no topo', (await page.evaluate(() => scrollY)) === 0);
  check('loja: cabeçalho com a marca e o idioma', (await vis(page, '.atop')) && (await page.locator('.atop [data-lang]').count()) === 2);
  check('loja: texto não fala mais "sem aplicativo"', !/sem aplicativo/i.test(await page.textContent('#como')));
  check('loja: sem rolagem lateral', (await overflow(page)) === 0);
  check('loja: cor da barra de status café', (await theme(page)) === '#16100b');
  await shot(page, '03-loja');
  await tapTab(page, 'menu');
  check('voltar ao cardápio restaura a rolagem', near(await page.evaluate(() => scrollY), 1500, 3), await page.evaluate(() => scrollY));
  await tapTab(page, 'menu'); await page.waitForTimeout(700);
  check('tocar de novo na aba atual volta ao topo', (await page.evaluate(() => scrollY)) < 5, await page.evaluate(() => scrollY));
  /* idioma */
  await tapTab(page, 'store');
  await page.click('.atop [data-lang="en"]'); await page.waitForTimeout(300);
  check('EN: abas em inglês', (await page.locator('.tab span').allTextContents()).join('|') === 'Home|Menu|Order|Store', (await page.locator('.tab span').allTextContents()).join('|'));
  check('EN: página em inglês', (await page.getAttribute('html', 'lang')) === 'en' && /Order in three steps/.test(await page.textContent('#como')) && !/no app/i.test(await page.textContent('#como')));
  check('EN: os dois botões de idioma acompanham', (await page.getAttribute('.atop [data-lang="en"]', 'aria-pressed')) === 'true' && (await page.getAttribute('.mo-hd [data-lang="en"]', 'aria-pressed')) === 'true');
  await page.click('.atop [data-lang="pt"]'); await page.waitForTimeout(200);
  check('PT de volta', (await page.locator('.tab span').first().textContent()) === 'Início');
  /* fim da loja não fica atrás das abas */
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })); await page.waitForTimeout(250);
  const last = await rect(page, 'footer .ft > :last-child');
  check('loja: fim do rodapé acima da barra de abas', last.bottom <= tb.top, [last.bottom, tb.top]);
  await tapTab(page, 'home');
  check('volta ao início', (await tabOf(page)) === 'home' && (await vis(page, '#topo')) && (await page.evaluate(() => scrollY)) === 0);
  check('início: palco responde de novo à rolagem', await page.evaluate(async () => { window.scrollTo({ top: 1200, behavior: 'instant' }); await new Promise(r => setTimeout(r, 700)); return window.__moState().p > 0.1; }));
  check('sem erros no console (abas)', errs.length === 0, errs.slice(0, 3));
  await ctx.close();
});

group('atalhos do site levam para a aba certa', async () => {
  const { page, ctx, errs } = await open();
  await page.click('.mo-cta'); await page.waitForTimeout(300);
  check('"Ver cardápio" do início abre a aba Cardápio no topo', (await tabOf(page)) === 'menu' && (await page.evaluate(() => scrollY)) === 0);
  check('entrou uma etapa no histórico', (await S(page)).depth === 1);
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar do aparelho retorna ao início', (await tabOf(page)) === 'home' && (await S(page)).depth === 0);
  /* botão "Ver os cafés" (aparece no meio do palco) */
  await page.evaluate(() => document.querySelector('#moCafes').click()); await page.waitForTimeout(350);
  const cafe = await page.evaluate(() => { const b = document.querySelector('#moCafes'), c = document.getElementById(b.dataset.go); return { tab: window.__eca().tab, top: Math.round(c.getBoundingClientRect().top), stick: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stick')), name: c.querySelector('h2').textContent.trim() }; });
  check('"Ver os cafés" abre o Cardápio direto na categoria Cafés (sem rolar o cardápio inteiro)', cafe.tab === 'menu' && /caf/i.test(cafe.name) && near(cafe.top, cafe.stick, 6), cafe);
  await page.waitForTimeout(1200);
  const cafe2 = await page.evaluate(() => { const b = document.querySelector('#moCafes'), c = document.getElementById(b.dataset.go); return Math.round(c.getBoundingClientRect().top); });
  check('a categoria continua no lugar depois de assentar', near(cafe2, cafe.stick, 6), [cafe2, cafe.stick]);
  check('a categoria Cafés fica marcada na barra', await page.evaluate(() => { const b = document.querySelector('#moCafes'), c = document.querySelector('#chips [aria-current="true"], .chips [aria-current="true"], [data-go][aria-current="true"]'); return !!c && c.dataset.go === b.dataset.go; }));
  await tapTab(page, 'home');
  /* vitrine: adicionar direto do início */
  await page.evaluate(() => document.querySelector('#mdS').scrollIntoView({ behavior: 'instant' })); await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#vit [data-add]').click()); await page.waitForTimeout(400);
  check('adicionar pela vitrine do início mostra a barra do pedido', (await vis(page, '#fab')) && (await page.textContent('#tabN')) === '1' && (await vis(page, '#tabN')));
  await ctx.close();
  /* abrir direto em uma aba pelo endereço */
  for (const [hash, tab] of [['#cardapio', 'menu'], ['#visite', 'store'], ['#duvidas', 'store'], ['#topo', 'home']]) {
    const o = await open({ hash });
    check('endereço ' + hash + ' abre a aba ' + tab, (await tabOf(o.page)) === tab && (await S(o.page)).depth === 0);
    await o.ctx.close();
  }
  const o = await open({ hash: '#pedido' });
  await o.page.waitForTimeout(300);
  check('endereço #pedido abre o pedido', await o.page.evaluate(() => document.querySelector('#dOrder').open));
  await o.ctx.close();
  check('sem erros no console (atalhos)', errs.length === 0, errs.slice(0, 3));
});

group('pedido completo no celular (Zelle, delivery)', async () => {
  const { page, ctx, errs } = await open();
  const tb = await rect(page, '#tabs');
  await tapTab(page, 'order');
  check('aba Pedido com o pedido vazio abre a folha', await page.evaluate(() => document.querySelector('#dOrder').open) && /vazio/.test(await page.textContent('#oBody')));
  const d0 = await rect(page, '#dOrder');
  check('pedido em tela cheia no celular', near(d0.top, 0) && near(d0.h, 844) && near(d0.w, 390), d0);
  check('pedido aberto: barra de status branca', (await theme(page)) === '#ffffff');
  await page.click('#oFoot [data-act="close"]'); await page.waitForTimeout(350);
  check('"Ver cardápio" fecha a folha e abre a aba Cardápio', !(await page.evaluate(() => document.querySelector('#dOrder').open)) && (await tabOf(page)) === 'menu');
  check('histórico: uma etapa (cardápio sobre o início)', (await S(page)).depth === 1, await S(page));

  await page.click('#cats [data-add="pq"]'); await page.waitForTimeout(500);
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(400);
  const toast = await page.evaluate(() => { const e = document.querySelector('#toast'), t = e.getBoundingClientRect(), f = document.querySelector('#fab').getBoundingClientRect(); return [t.bottom, f.top, e.classList.contains('on'), t.top]; });
  const fab = await rect(page, '#fab');
  check('barra "Ver pedido" aparece acima das abas', fab.bottom <= tb.top - 6 && fab.h >= 44, [fab.bottom, tb.top]);
  check('contador na aba Pedido', (await page.textContent('#tabN')) === '1' && (await page.getAttribute('.tab[data-tab="order"]', 'aria-label')) === 'Pedido, 1 item');
  check('aviso curto aparece logo acima da barra do pedido', toast[2] && toast[0] <= toast[1] - 4 && toast[3] > 500, toast);
  await page.click('#cats .stp [data-dec="pq"]'); await page.waitForTimeout(250);
  check('tirar o item esconde a barra e o contador', !(await vis(page, '#fab')) && !(await vis(page, '#tabN')));
  /* fim do cardápio não fica atrás das barras */
  await page.click('#cats [data-add="pq"]');
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })); await page.waitForTimeout(500);
  const lastBtn = await page.evaluate(() => { const b = document.querySelector('#party').getBoundingClientRect(), f = document.querySelector('#fab').getBoundingClientRect(); return [b.bottom, f.top]; });
  check('último botão do cardápio fica acima da barra do pedido', lastBtn[0] <= lastBtn[1], lastBtn);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.click('#cats .stp [data-dec="pq"]');

  const href = await buildOrder(page);
  const msg = waText(href);
  await shot(page, '06-confirmacao');
  check('link do WhatsApp com o número da loja', /^https:\/\/wa\.me\/12676160381\?text=/.test(href), href.slice(0, 60));
  check('mensagem diz que veio do aplicativo', /^Olá, Empório Café\. Segue o pedido realizado pelo aplicativo\./.test(msg), msg.slice(0, 80));
  check('mensagem tem os itens, a opção e a observação', /1x X-tudo — \$13\.99/.test(msg) && /2x Pão de queijo — \$1\.50/.test(msg) && /1x Pastel \(Carne\) — \$4\.99\n {3}Obs\.: sem cebola/.test(msg), msg);
  check('mensagem tem subtotal, taxa e total', /Subtotal: \$20\.48/.test(msg) && /Taxa de entrega: \$5\.00/.test(msg) && /\*Total: \$25\.48\*/.test(msg));
  check('mensagem tem recebimento, endereço e cliente', /\*Recebimento:\* Delivery/.test(msg) && /Endereço: 123 Test St \(Apt 2\)/.test(msg) && /\*Cliente:\* Maria Teste\nTelefone: \(267\) 555-0100/.test(msg) && /Observações: tocar a campainha/.test(msg));
  check('mensagem termina na linha do pagamento', /\n\nPagamento: Zelle$/.test(msg), msg.slice(-40));
  const dr = await rect(page, '#dOrder');
  check('confirmação continua em tela cheia', near(dr.h, 844) && near(dr.top, 0));
  check('confirmação: rodapé com o botão de enviar visível', await page.evaluate(() => { const r = document.querySelector('#waSend').getBoundingClientRect(); return r.bottom <= innerHeight && r.top > 0; }));
  check('confirmação: sem rolagem lateral dentro da folha', await page.evaluate(() => { const b = document.querySelector('#oBody'); return b.scrollWidth <= b.clientWidth; }));
  /* enviar: abre o WhatsApp em outra aba (bloqueada no teste) e mostra a tela final */
  const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('#waSend')]);
  check('o envio abre o wa.me fora do app', /^https:\/\/wa\.me\/12676160381/.test(pop.url()) || pop.url() === 'about:blank' || /chrome-error/.test(pop.url()), pop.url());
  await pop.close(); await page.waitForTimeout(1000);
  check('tela final "Confirme o envio no WhatsApp"', /Confirme o envio no WhatsApp/.test(await page.textContent('#oBody')));
  await shot(page, '07-final');
  await page.click('#oFoot [data-act="close"]'); await page.waitForTimeout(400);
  check('"Fazer novo pedido" fecha e fica no Cardápio com o pedido zerado', !(await page.evaluate(() => document.querySelector('#dOrder').open)) && (await tabOf(page)) === 'menu' && !(await vis(page, '#fab')) && !(await vis(page, '#tabN')));
  check('histórico não acumulou entradas', (await S(page)).depth === 1, await S(page));
  await tapTab(page, 'home');
  check('início oferece "Pedir de novo"', (await vis(page, '#again')) && /X-tudo/.test(await page.textContent('#againT')));
  await page.click('#again [data-act="reorder"]'); await page.waitForTimeout(400);
  check('"Pedir de novo" abre o pedido com os itens', await page.evaluate(() => document.querySelector('#dOrder').open) && /X-tudo/.test(await page.textContent('#oBody')) && (await page.textContent('#tabN')) === '4');
  check('sem erros no console (pedido)', errs.length === 0, errs.slice(0, 3));
  await ctx.close();
});

group('mensagem igual à do site original', async () => {
  for (const o of [{}, { cash: true, pickup: true }]) {
    const app = await open();
    const a = waText(await buildOrder(app.page, { goMenu: true, ...o }));
    await app.ctx.close();
    const site = await open({ url: 'file://' + SRC, wait: 800 });
    const b = waText(await buildOrder(site.page, o));
    await site.ctx.close();
    const norm = s => s.replace(/Pedido nº \d+/, 'Pedido nº N');
    check('mesma mensagem do site (' + (o.cash ? 'dinheiro, retirada' : 'Zelle, delivery') + '), só trocando "site" por "aplicativo"', norm(a) === norm(b).replace('pelo site.', 'pelo aplicativo.') && a.length > 200, [a, b]);
    if (o.cash) check('dinheiro: última linha com o troco', /Pagamento: Dinheiro \(troco para \$50\)$/.test(a) && /\*Recebimento:\* Retirada na loja/.test(a) && !/Taxa de entrega/.test(a), a.slice(-60));
  }
});

group('botão Voltar do aparelho', async () => {
  const { page, ctx, errs } = await open();
  const isOpen = id => page.evaluate(i => document.getElementById(i).open, id);
  await tapTab(page, 'menu');
  const d = async () => (await S(page)).depth;
  check('cardápio: 1 etapa no histórico', (await d()) === 1);
  /* folha do item */
  await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]');
  check('abrir o item entra no histórico', (await d()) === 2 && (await S(page)).dialog === 'dItem');
  await page.waitForTimeout(450);
  const ir = await rect(page, '#dItem');
  check('folha do item continua subindo de baixo (não é tela cheia)', near(ir.bottom, 844) && ir.h < 800 && ir.top > 30, ir);
  await shot(page, '04-item');
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar fecha a folha do item e fica no cardápio', !(await isOpen('dItem')) && (await tabOf(page)) === 'menu' && (await d()) === 1);
  /* fechar pelo × não deixa entrada sobrando */
  await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]');
  await page.click('#dItem [data-act="iClose"]'); await page.waitForTimeout(300);
  check('fechar pelo × tira a entrada do histórico', !(await isOpen('dItem')) && (await d()) === 1 && (await S(page)).pendingBack === 0, await S(page));
  /* Esc */
  await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check('fechar com Esc tira a entrada do histórico', !(await isOpen('dItem')) && (await d()) === 1);
  /* fundo escuro */
  await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]');
  await page.mouse.click(195, 20); await page.waitForTimeout(300);
  check('tocar fora fecha e tira a entrada do histórico', !(await isOpen('dItem')) && (await d()) === 1);
  /* adicionar pela folha fecha a folha */
  await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]');
  await page.click('#dItem [data-act="iAdd"]'); await page.waitForTimeout(350);
  check('adicionar pela folha fecha e mantém o histórico certo', !(await isOpen('dItem')) && (await d()) === 1 && (await page.textContent('#tabN')) === '1');
  /* pedido: Voltar anda uma etapa por vez */
  await page.click('#cats [data-add="xt"]');
  await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  check('abrir o pedido entra no histórico', (await d()) === 2 && (await S(page)).dialog === 'dOrder');
  await shot(page, '05-pedido');
  await page.click('#oFoot [data-act="toCk"]'); await page.waitForTimeout(200);
  await page.fill('#ckName', 'Maria Teste'); await page.fill('#ckPhone', '2675550100'); await page.fill('#ckAddr', '123 Test St');
  await shot(page, '05b-dados');
  await page.click('#oFoot [data-act="toRev"]'); await page.waitForSelector('#waSend');
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar na confirmação retorna para os dados', (await isOpen('dOrder')) && (await vis(page, '#ckForm')) && (await page.inputValue('#ckName')) === 'Maria Teste');
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar nos dados retorna para o pedido', (await isOpen('dOrder')) && !(await vis(page, '#ckForm')) && /X-tudo/.test(await page.textContent('#oBody')));
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar no pedido fecha a folha', !(await isOpen('dOrder')) && (await tabOf(page)) === 'menu' && (await d()) === 1);
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar no cardápio retorna ao início', (await tabOf(page)) === 'home' && (await d()) === 0);
  /* créditos das fotos */
  await tapTab(page, 'menu');
  await page.click('#cardapio [data-act="cred"]'); await page.waitForSelector('#dCred[open]');
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar fecha os créditos das fotos', !(await isOpen('dCred')) && (await tabOf(page)) === 'menu');
  /* toques rápidos entre abas não bagunçam o histórico */
  for (const t of ['store', 'menu', 'store', 'home', 'menu', 'home', 'store']) await page.click(`.tab[data-tab="${t}"]`);
  await page.waitForTimeout(500);
  check('trocas rápidas de aba: termina na última e com 1 etapa', (await tabOf(page)) === 'store' && (await d()) === 1 && (await S(page)).pendingBack === 0, await S(page));
  await page.goBack(); await page.waitForTimeout(300);
  check('e o Voltar retorna ao início', (await tabOf(page)) === 'home' && (await d()) === 0);
  check('sem erros no console (voltar)', errs.length === 0, errs.slice(0, 3));
  await ctx.close();
});

group('botão Voltar, atalhos e rolagem: casos especiais', async () => {
  /* conta as entradas criadas no histórico na hora do Voltar: o Chrome trata isso como armadilha e, no Voltar
     seguinte, pula o app inteiro (o cliente seria jogado para fora no meio do pedido) */
  const SPY = () => {
    const p = history.pushState, g = history.go, bk = history.back; let inPop = false, own = 0; window.__pushInPop = 0;
    history.go = function (n) { if (n < 0) own++; return g.apply(this, arguments); };
    history.back = function () { own++; return bk.apply(this, arguments); };
    /* só conta depois de um Voltar do aparelho; as voltas pedidas pelo próprio app (após um toque) não entram */
    addEventListener('popstate', () => { if (own > 0) { own--; return; } inPop = true; setTimeout(() => { inPop = false; }, 0); }, true);
    history.pushState = function () { if (inPop) window.__pushInPop++; return p.apply(this, arguments); };
  };
  const isOpen = (page, id) => page.evaluate(i => document.getElementById(i).open, id);
  const y = page => page.evaluate(() => Math.round(scrollY));
  const scrollTo = (page, top) => page.evaluate(t => { window.scrollTo({ top: t, behavior: 'instant' }); }, top);
  const toReview = async page => {
    await page.click('#oFoot [data-act="toCk"]'); await page.waitForTimeout(200);
    await page.fill('#ckName', 'Maria Teste'); await page.fill('#ckPhone', '2675550100'); await page.fill('#ckAddr', '123 Test St');
    await page.click('#oFoot [data-act="toRev"]'); await page.waitForSelector('#waSend');
  };

  let o = await open({ init: SPY }); let page = o.page;
  await tapTab(page, 'menu');
  await page.click('#cats [data-add="xt"]');
  await scrollTo(page, 2400); await page.waitForTimeout(200);
  await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  await toReview(page);
  let st = (await S(page)).state;
  check('cada etapa do pedido tem a sua entrada no histórico', st.dlg === 'dOrder' && st.step === 2 && st.d === 4, st);
  await page.goBack(); await page.waitForTimeout(300);
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar duas vezes na conferência chega ao pedido sem criar entradas novas', (await isOpen(page, 'dOrder')) && !(await vis(page, '#ckForm')) && (await page.evaluate(() => window.__pushInPop)) === 0 && (await S(page)).state.step === undefined, await S(page));
  await page.goBack(); await page.waitForTimeout(300);
  check('…e o terceiro fecha a folha, com o cardápio no mesmo lugar', !(await isOpen(page, 'dOrder')) && (await tabOf(page)) === 'menu' && near(await y(page), 2400, 3) && (await S(page)).depth === 1, [await y(page), await S(page)]);
  /* o Voltar da própria folha (botão na tela) também tira a entrada da etapa */
  await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  await toReview(page);
  await page.click('#oFoot .bk[data-act="toCk"]'); await page.waitForTimeout(300);
  check('"Voltar" da folha tira a etapa do histórico', (await S(page)).state.step === 1 && (await S(page)).pendingBack === 0, await S(page));
  await page.click('#dOrder .x[data-act="close"]'); await page.waitForTimeout(400);
  check('fechar pelo × no meio do pedido tira todas as etapas de uma vez', !(await isOpen(page, 'dOrder')) && (await S(page)).depth === 1 && !(await S(page)).state.dlg, await S(page));
  /* "Adicionar mais itens" com o cardápio já aberto: a tela não pula para o topo */
  await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  await page.click('#oBody [data-act="close"], #oFoot [data-act="close"]'); 
  await page.waitForTimeout(120); const y1 = await y(page);
  await page.waitForTimeout(700); const y2 = await y(page);
  check('"Adicionar mais itens" no cardápio: a tela fica onde estava', !(await isOpen(page, 'dOrder')) && near(y1, 2400, 3) && near(y2, 2400, 3), [y1, y2]);
  /* o mesmo botão acionado por leitor de tela (clique sem toque), a partir da aba Loja */
  await tapTab(page, 'store'); await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  await page.evaluate(() => document.querySelector('#oBody [data-act="close"], #oFoot [data-act="close"]').click()); await page.waitForTimeout(700);
  st = await S(page);
  check('"Adicionar mais itens" por leitor de tela: vai ao cardápio com o histórico certo', st.tab === 'menu' && st.state.tab === 'menu' && st.depth === 1 && st.pendingBack === 0, st);
  await tapTab(page, 'home');
  check('…e a aba Início continua batendo com o histórico', (await S(page)).state.tab === 'home' && (await S(page)).depth === 0);
  /* depois de enviar, o Voltar só fecha a folha */
  await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  await toReview(page); await page.click('#paid');
  const [pop] = await Promise.all([o.ctx.waitForEvent('page'), page.click('#waSend')]);
  await pop.close(); await page.waitForTimeout(800);
  st = await S(page);
  check('pedido enviado: as etapas saem do histórico', st.state.dlg === 'dOrder' && !st.state.step && st.pendingBack === 0, st);
  await page.goBack(); await page.waitForTimeout(300);
  check('…e o Voltar fecha a tela final', !(await isOpen(page, 'dOrder')) && (await tabOf(page)) === 'home');
  /* dois toques no mesmo instante */
  await tapTab(page, 'store');
  await page.evaluate(() => { const b = document.querySelector('.tab[data-tab="home"]'); b.click(); b.click(); }); await page.waitForTimeout(400);
  st = await S(page);
  check('dois toques seguidos em Início: uma volta só', st.tab === 'home' && st.depth === 0 && st.state.tab === 'home' && st.pendingBack === 0, st);
  await tapTab(page, 'menu');
  await page.evaluate(() => { for (const t of ['home', 'store', 'home', 'home']) document.querySelector(`.tab[data-tab="${t}"]`).click(); }); await page.waitForTimeout(500);
  st = await S(page).catch(() => null);
  check('toques empilhados entre abas: o app não sai de si mesmo', !!st && st.tab === 'home' && st.pendingBack === 0 && /^http:\/\/localhost/.test(page.url()), st);
  check('nenhuma entrada criada na hora do Voltar', (await page.evaluate(() => window.__pushInPop)) === 0);
  check('sem erros no console (voltar, casos especiais)', o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();

  /* recarregar com uma folha aberta (o Android pode descartar a página enquanto o cliente paga no banco) */
  o = await open(); page = o.page;
  await tapTab(page, 'menu'); await page.click('#cats [data-add="xt"]');
  await tapTab(page, 'order'); await page.waitForSelector('#dOrder[open]');
  await page.click('#oFoot [data-act="toCk"]'); await page.waitForTimeout(200);
  await page.reload(); await appReady(page); await page.waitForTimeout(500);
  st = await S(page);
  check('recarregar com o pedido aberto: as entradas da folha saem do histórico', st.tab === 'menu' && !st.dialog && !st.state.dlg && st.depth === 1 && st.pendingBack === 0, st);
  await page.goBack(); await page.waitForTimeout(300);
  check('…e o primeiro Voltar já retorna ao início', (await tabOf(page)) === 'home' && (await S(page)).depth === 0);
  /* recarregar no meio do cardápio: a posição volta (e fica certa para a troca de abas) */
  await tapTab(page, 'menu'); await scrollTo(page, 2400); await page.waitForTimeout(200);
  await page.reload(); await appReady(page); await page.waitForTimeout(600);
  check('recarregar no meio do cardápio volta para o mesmo lugar', (await tabOf(page)) === 'menu' && near(await y(page), 2400, 3), await y(page));
  await tapTab(page, 'home'); await tapTab(page, 'menu');
  check('…e a posição guardada continua certa ao trocar de aba', near(await y(page), 2400, 3), await y(page));
  check('sem erros no console (recarregar)', o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();

  /* aberto pelo atalho "Cardápio" (./#cardapio) */
  o = await open({ hash: '#cardapio', wait: 900 }); page = o.page;
  const top = await page.evaluate(() => ({ hash: location.hash, y: Math.round(scrollY), tab: window.__eca().tab, title: Math.round(document.querySelector('#cats h2').getBoundingClientRect().top), stick: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stick')) }));
  check('atalho #cardapio: abre o cardápio no topo, com o primeiro título inteiro à vista', top.tab === 'menu' && top.y === 0 && top.title >= top.stick - 1, top);
  check('o #atalho sai do endereço depois de usado', top.hash === '', top.hash);
  await scrollTo(page, 3000); await page.waitForTimeout(200);
  await page.evaluate(() => { const r = [...document.querySelectorAll('#cats .rm[data-open]')].find(e => { const b = e.getBoundingClientRect(); return b.top > 200 && b.bottom < 700; }); r.click(); });
  await page.waitForSelector('#dItem[open]'); await page.waitForTimeout(300);
  await page.click('#dItem [data-act="iClose"]'); await page.waitForTimeout(700);
  check('atalho #cardapio: fechar a primeira folha não joga o cardápio para o topo', near(await y(page), 3000, 3), await y(page));
  /* "Ver os cafés" quando o app abriu direto no cardápio */
  await tapTab(page, 'home');
  await page.evaluate(() => document.querySelector('#moCafes').click()); await page.waitForTimeout(1500);
  const cafe = await page.evaluate(() => { const b = document.querySelector('#moCafes'), c = document.getElementById(b.dataset.go); return { tab: window.__eca().tab, top: Math.round(c.getBoundingClientRect().top), stick: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stick')) }; });
  check('"Ver os cafés" também acerta a categoria quando o app abriu pelo atalho', cafe.tab === 'menu' && near(cafe.top, cafe.stick, 6), cafe);
  check('sem erros no console (atalho do cardápio)', o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();

  /* um #atalho que chega com o app já aberto (atalho do ícone, link do WhatsApp) */
  o = await open(); page = o.page;
  await tapTab(page, 'store');
  await page.evaluate(() => { location.hash = '#cardapio'; }); await page.waitForTimeout(500);
  st = await S(page);
  check('atalho com o app já aberto: troca de aba e não deixa entrada morta', st.tab === 'menu' && st.state && st.state.tab === 'menu' && st.depth === 1 && st.pendingBack === 0 && (await page.evaluate(() => location.hash)) === '', st);
  await page.goBack(); await page.waitForTimeout(300);
  check('…e o Voltar seguinte retorna ao início', (await tabOf(page)) === 'home' && (await S(page)).depth === 0, await S(page));
  await page.evaluate(() => { location.hash = '#pedido'; }); await page.waitForTimeout(600);
  check('atalho "Meu pedido" com o app já aberto abre o pedido', (await isOpen(page, 'dOrder')) && (await page.evaluate(() => location.hash)) === '');
  await page.goBack(); await page.waitForTimeout(300);
  check('…e o Voltar fecha a folha', !(await isOpen(page, 'dOrder')) && (await tabOf(page)) === 'home' && (await S(page)).depth === 0, await S(page));
  check('sem erros no console (atalhos)', o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();

  /* aberto pelo atalho "Meu pedido" (./#pedido): recarregar não reabre a folha */
  o = await open({ hash: '#pedido', wait: 700 }); page = o.page;
  check('atalho #pedido abre o pedido', await isOpen(page, 'dOrder'));
  await page.evaluate(() => document.querySelector('#dOrder').close()); await page.waitForTimeout(300);
  await page.reload(); await appReady(page); await page.waitForTimeout(600);
  check('…e recarregar depois não reabre a folha sozinha', !(await isOpen(page, 'dOrder')) && (await page.evaluate(() => location.hash)) === '');
  await o.ctx.close();

  /* endereço com % solto (link de campanha cortado) */
  o = await open({ hash: '#50%off' }); page = o.page;
  check('endereço com % solto: o app abre normalmente', (await page.evaluate(() => document.documentElement.classList.contains('eca-on') && document.documentElement.classList.contains('app'))) && (await tabOf(page)) === 'home' && o.errs.length === 0, o.errs.slice(0, 2));
  await o.ctx.close();
});

group('instalação', async () => {
  /* Android/Chrome: o navegador avisa que dá para instalar */
  let o = await open({ ua: UA_AND });
  check('sem aviso do navegador, a faixa de instalar não aparece', !(await vis(o.page, '#ibar')));
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); });
  await o.page.waitForTimeout(500);   /* o botão do palco sobe com uma animação de 0,25 s */
  check('com o aviso do navegador, a faixa aparece no início', (await vis(o.page, '#ibar')) && (await S(o.page)).canInstall);
  const tb = await rect(o.page, '#tabs'), ib = await rect(o.page, '#ibar'), ft = await rect(o.page, '.mo-foot');
  check('faixa de instalar fica entre o botão do palco e as abas', ib.bottom <= tb.top - 4 && ft.bottom <= ib.top, [ft.bottom, ib.top, ib.bottom, tb.top]);
  const t44 = await o.page.evaluate(() => [...document.querySelectorAll('#ibar button')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  check('botões da faixa com 44px', t44.every(s => s[0] >= 44 && s[1] >= 44), t44);
  check('faixa não causa rolagem lateral', (await overflow(o.page)) === 0);
  await shot(o.page, '08-instalar');
  await tapTab(o.page, 'menu');
  check('faixa só aparece no início', !(await vis(o.page, '#ibar')));
  await tapTab(o.page, 'store');
  check('aba Loja tem o cartão "Instale o aplicativo"', (await vis(o.page, '#instc')) && /Vers[aã]o 1\.0\.0/.test(await o.page.textContent('.appv')));
  await o.page.click('#instalar [data-app="install"]'); await o.page.waitForTimeout(150);
  check('"Instalar" chama a janela de instalação do navegador', (await o.page.evaluate(() => window.__prompted)) === 1);
  check('aceitou instalar: o cartão e a faixa somem na hora (o aparelho ainda está instalando)', !(await vis(o.page, '#instc')) && !(await o.page.evaluate(() => document.documentElement.classList.contains('has-ibar'))));
  await o.page.evaluate(() => window.dispatchEvent(new Event('appinstalled'))); await o.page.waitForTimeout(150);
  check('depois de instalado, o cartão e a faixa somem', !(await vis(o.page, '#instc')) && !(await vis(o.page, '#ibar')));
  await o.ctx.close();
  /* dispensar a faixa */
  o = await open({ ua: UA_AND });
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { }; window.dispatchEvent(e); });
  await o.page.click('#ibar [data-app="bar-close"]'); await o.page.waitForTimeout(150);
  const until = await o.page.evaluate(() => +JSON.parse(localStorage.getItem('eca-inst')));
  check('fechar a faixa a esconde por 30 dias', !(await vis(o.page, '#ibar')) && until > Date.now() + 29 * 864e5);
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { }; window.dispatchEvent(e); }); await o.page.waitForTimeout(100);
  check('e ela não volta no mesmo período', !(await vis(o.page, '#ibar')));
  await o.ctx.close();
  /* a janela do navegador falha depois do toque: o passo a passo manual abre no lugar, sem erro */
  o = await open({ ua: UA_AND });
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => Promise.reject(new Error('The prompt() method must be called with a user gesture')); e.userChoice = new Promise(() => { }); window.dispatchEvent(e); });
  await o.page.waitForTimeout(300);
  await o.page.click('#ibar [data-app="install"]'); await o.page.waitForTimeout(400);
  check('se a janela do navegador falhar, abre o passo a passo (sem erro)', (await o.page.evaluate(() => document.querySelector('#dInst').open)) && /menu/.test(await o.page.textContent('#inB')) && o.errs.length === 0, o.errs.slice(0, 2));
  check('cor da barra de status com o passo a passo aberto: escura, como a página por trás', (await theme(o.page)) === '#16100b', await theme(o.page));
  await o.ctx.close();
  /* tela estreita (320px): a faixa fica em uma linha e não cobre o botão do início */
  o = await open({ ua: UA_AND, w: 320, h: 568 });
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { }; window.dispatchEvent(e); });
  await o.page.waitForTimeout(500);
  const nar = await o.page.evaluate(() => { const b = document.querySelector('#ibar').getBoundingClientRect(), c = document.querySelector('.mo-foot .btn, .mo-foot a, .mo-foot button'), r = c.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { bar: Math.round(b.height), cta: [Math.round(r.top), Math.round(r.bottom)], barTop: Math.round(b.top), hit: !!hit && (hit === c || c.contains(hit)) }; });
  check('tela estreita: faixa de instalar em uma linha, sem cobrir "Ver cardápio"', nar.bar <= 64 && nar.hit && nar.cta[1] <= nar.barTop, nar);
  check('tela estreita: sem rolagem lateral com a faixa', (await overflow(o.page)) === 0);
  await o.ctx.close();
  /* celular deitado, cliente que já pediu: a faixa não aparece e "Pedir de novo" continua tocável */
  o = await open({ ua: UA_AND });
  await buildOrder(o.page, { goMenu: true });
  { const [pop] = await Promise.all([o.ctx.waitForEvent('page'), o.page.click('#waSend')]); await pop.close(); }
  await o.page.waitForTimeout(600); await o.page.click('#oFoot [data-act="close"]'); await o.page.waitForTimeout(400);
  await tapTab(o.page, 'home');
  await o.page.setViewportSize({ width: 844, height: 390 }); await o.page.waitForTimeout(400);
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { }; window.dispatchEvent(e); });
  await o.page.waitForTimeout(500);
  const land = await o.page.evaluate(() => { const c = document.querySelector('#again [data-act="reorder"]'), r = c.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), b = document.querySelector('#ibar'); return { vis: r.width > 0, hit: !!hit && (hit === c || c.contains(hit)), bar: getComputedStyle(b).display }; });
  check('celular deitado: sem faixa de instalar e "Pedir de novo" tocável', land.vis && land.hit && land.bar === 'none', land);
  await o.ctx.close();
  /* iPhone: passo a passo */
  o = await open({ ua: UA_IOS });
  check('iPhone: a faixa aparece mesmo sem aviso do navegador', await vis(o.page, '#ibar'));
  await o.page.click('#ibar [data-app="install"]'); await o.page.waitForSelector('#dInst[open]');
  check('iPhone: abre o passo a passo de 3 passos', (await o.page.locator('#inB .ins li').count()) === 3 && /Compartilhar/.test(await o.page.textContent('#inB')) && /Adicionar à Tela de Início/.test(await o.page.textContent('#inB')));
  check('iPhone: o passo a passo avisa onde achar o Compartilhar quando ele não está à vista', /•••/.test(await o.page.textContent('#inB')) && /iPhone ou iPad/.test(await o.page.textContent('#inB')));
  await shot(o.page, '09-instalar-iphone');
  check('iPhone: o passo a passo entra no histórico', (await S(o.page)).dialog === 'dInst');
  await o.page.goBack(); await o.page.waitForTimeout(250);
  check('iPhone: Voltar fecha o passo a passo', !(await o.page.evaluate(() => document.querySelector('#dInst').open)));
  await o.page.click('.mo-hd [data-lang="en"]'); await o.page.click('#ibar [data-app="install"]'); await o.page.waitForSelector('#dInst[open]');
  check('iPhone: passo a passo em inglês', /Add to Home Screen/.test(await o.page.textContent('#inB')) && (await o.page.textContent('#inT')) === 'Install the app');
  await o.page.click('#dInst .df [data-app="inst-close"]');
  await o.ctx.close();
  /* aberto dentro do Instagram */
  o = await open({ ua: UA_IG });
  check('dentro do Instagram: sem faixa', !(await vis(o.page, '#ibar')));
  await tapTab(o.page, 'store');
  await o.page.click('#instalar [data-app="install"]'); await o.page.waitForSelector('#dInst[open]');
  check('dentro do Instagram: explica como abrir no navegador', /Abrir no navegador/.test(await o.page.textContent('#inB')));
  await o.ctx.close();
  /* dentro de outros aplicativos no iPhone (Threads, LinkedIn, X): eles não se identificam como Safari */
  for (const [nome, ua] of [['Threads', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Barcelona 339.0.2.14.78'], ['LinkedIn', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.29.8291'], ['X', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.47']]) {
    o = await open({ ua });
    const semFaixa = !(await vis(o.page, '#ibar'));
    await tapTab(o.page, 'store');
    await o.page.click('#instalar [data-app="install"]'); await o.page.waitForSelector('#dInst[open]');
    check(`dentro do ${nome} (iPhone): sem faixa e com a explicação de abrir no navegador`, semFaixa && /Abrir no navegador/.test(await o.page.textContent('#inB')));
    await o.ctx.close();
  }
  /* navegadores de verdade no iPhone continuam com o passo a passo */
  o = await open({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1' });
  check('Chrome no iPhone: a faixa aparece (é um navegador de verdade)', await vis(o.page, '#ibar'));
  await o.ctx.close();
  /* computador: Safari do Mac tem o seu caminho; o Firefox não instala aplicativos */
  o = await open({ w: 1280, h: 800, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15' });
  await o.page.click('#instalar [data-app="install"]'); await o.page.waitForSelector('#dInst[open]');
  check('Safari do Mac: o passo a passo fala do menu Arquivo', /Arquivo/.test(await o.page.textContent('#inB')) && /Adicionar ao Dock/.test(await o.page.textContent('#inB')) && (await o.page.locator('#inB .ins li').count()) === 2);
  await o.ctx.close();
  o = await open({ w: 1280, h: 800, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0' });
  check('Firefox no computador: sem cartão de instalar (ele não instala aplicativos)', !(await vis(o.page, '#instc')) && (await vis(o.page, '.appv')));
  await o.ctx.close();
  /* já instalado (aberto pelo ícone) */
  const asInstalled = () => { const mm = window.matchMedia.bind(window); window.matchMedia = q => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() { }, removeEventListener() { }, addListener() { }, removeListener() { } } : mm(q); };
  o = await open({ ua: UA_AND, init: asInstalled });
  await o.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { }; window.dispatchEvent(e); });
  check('Android aberto pelo ícone: sem faixa de instalar no início', (await S(o.page)).standalone && !(await vis(o.page, '#ibar')) && (await o.page.evaluate(() => document.documentElement.classList.contains('standalone'))), await S(o.page));
  await tapTab(o.page, 'store');
  check('Android aberto pelo ícone: sem cartão de instalar na Loja', !(await vis(o.page, '#instc')) && (await vis(o.page, '.appv')));
  await o.ctx.close();
  o = await open({ ua: UA_IOS, init: () => { try { Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true }); } catch (e) { } } });
  check('iPhone aberto pelo ícone: sem faixa de instalar', (await S(o.page)).standalone && !(await vis(o.page, '#ibar')), await S(o.page));
  await tapTab(o.page, 'store');
  check('iPhone aberto pelo ícone: sem cartão de instalar na Loja', !(await vis(o.page, '#instc')));
  await o.ctx.close();
});

group('sem internet (service worker)', async () => {
  /* cópia do app em pasta temporária, para poder simular uma atualização */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eca-'));
  fs.cpSync(WWW, tmp, { recursive: true });
  const sv = await serve(tmp);
  const { page, ctx, errs } = await open({ sw: true, url: sv.url, wait: 300 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  const cached = await page.evaluate(async () => { const k = (await caches.keys()).filter(x => x.startsWith('eca:')); const c = await caches.open(k[0]); return { keys: k, n: (await c.keys()).length }; });
  const list = JSON.parse(/const PRECACHE = (\[[^\]]*\]);/.exec(fs.readFileSync(path.join(WWW, 'sw.js'), 'utf8'))[1]);
  check('service worker instalado e no controle', cached.keys.length === 1);
  check('app inteiro guardado no aparelho (' + list.length + ' arquivos)', cached.n === list.length, cached);
  await ctx.setOffline(true);
  await page.reload(); await page.waitForFunction(() => window.__eca && document.documentElement.classList.contains('ec-on')); await page.waitForTimeout(600);
  check('sem internet: o app abre', (await tabOf(page)) === 'home' && (await vis(page, '#tabs')));
  await tapTab(page, 'menu'); await page.waitForTimeout(1200);
  const pics = await page.evaluate(() => [...document.querySelectorAll('#cats .row img')].slice(0, 6).map(i => i.complete && i.naturalWidth > 0));
  check('sem internet: as fotos do cardápio carregam', pics.length === 6 && pics.every(Boolean), pics);
  check('sem internet: as fontes carregam', await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Figtree') && document.fonts.check('16px "Young Serif"'); }));
  await tapTab(page, 'home');
  await page.evaluate(() => document.querySelector('#mkS').scrollIntoView({ behavior: 'instant' }));
  await page.waitForFunction(() => window.__m3d && window.__m3d().ready, null, { timeout: 20000 }).catch(() => { });
  const m3 = await page.evaluate(() => window.__m3d());
  check('sem internet: a vitrine 3D carrega os modelos', m3.ready && !m3.dead && m3.dishes.length === 5, m3);
  await shot(page, '10-vitrine-3d-offline');
  await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await page.waitForTimeout(150);
  check('aviso "Sem internet" aparece', /Sem internet/.test(await page.textContent('#toast')));
  const href = await buildOrder(page, { goMenu: true });
  check('sem internet: dá para montar o pedido até o link do WhatsApp', /^https:\/\/wa\.me\/12676160381\?text=/.test(href));
  await page.evaluate(() => document.querySelector('#dOrder').close());
  /* voltar ao app sem internet depois de um bom tempo: a busca por versão nova falha em silêncio */
  const before = errs.length;
  await awayAndBack(page, 11); await page.waitForTimeout(700);
  check('sem internet: voltar ao app depois de um tempo não gera erro', errs.length === before, errs.slice(before, before + 2));

  /* ---- atualização 1: a loja muda um preço e publica; o app é recarregado bem no meio da instalação ---- */
  await ctx.setOffline(false);
  let loads = 0; page.on('load', () => loads++);
  const cachesNow = () => page.evaluate(async () => { const out = []; for (const k of (await caches.keys()).filter(x => x.startsWith('eca:'))) out.push([k, (await (await caches.open(k)).keys()).length]); return out; });
  publish(tmp, '"p":"0.75"', '"p":"0.80"', 'b');
  await swUpdate(page);
  await page.waitForFunction(async () => (await caches.keys()).some(x => /-b$/.test(x)), null, { timeout: 20000, polling: 20 }).catch(() => { });
  await page.reload(); await appReady(page);
  const okB = await settled(page, /-b$/);
  let after = await cachesNow();
  check('recarregar no meio da atualização não estraga a versão nova', okB && after.length >= 1 && /-b$/.test(after[after.length - 1][0]) && after[after.length - 1][1] === list.length, [okB, after]);
  after = after.map(x => x[0]);
  check('atualização: versão nova guardada; a anterior fica enquanto a página antiga está aberta', after.length === 2 && /-b$/.test(after[1]) && !/-b$/.test(after[0]), after);
  /* a página antiga ainda consegue um arquivo que só existe na versão anterior (ex.: foto trocada e apagada do servidor) */
  const oldPhoto = fs.readdirSync(path.join(tmp, 'assets/img'))[0];
  fs.renameSync(path.join(tmp, 'assets/img', oldPhoto), path.join(tmp, 'assets/img', oldPhoto + '.apagada'));
  check('atualização: a página antiga ainda recebe as fotos da versão dela', await page.evaluate(async f => { const r = await fetch('assets/img/' + f); return r.ok && (await r.blob()).size > 500; }, oldPhoto));
  fs.renameSync(path.join(tmp, 'assets/img', oldPhoto + '.apagada'), path.join(tmp, 'assets/img', oldPhoto));
  await page.waitForTimeout(1200);
  check('atualização: quem já abriu a página nova não é recarregado de novo', loads === 1 && /\$0\.80/.test(await priceOf(page, 'pq')) && (await tabOf(page)) === 'menu' && (await page.textContent('#tabN')) === '4', [loads, await priceOf(page, 'pq')]);
  await awayAndBack(page, 1); await page.waitForTimeout(800);
  check('…nem quando o app vai para o fundo e volta', loads === 1, loads);

  /* ---- atualização 2: preço muda com o app aberto e em uso: nada recarrega na frente da pessoa ---- */
  await tapTab(page, 'home'); await tapTab(page, 'menu');
  publish(tmp, '"p":"0.80"', '"p":"0.85"', 'c');
  await swUpdate(page);
  const okC = await settled(page, /-c$/);
  await page.waitForTimeout(1200);
  check('atualização com o app em uso: a versão nova entra sem recarregar a tela', okC && loads === 1 && /\$0\.80/.test(await priceOf(page, 'pq')) && (await tabOf(page)) === 'menu', [okC, loads]);
  /* com uma folha aberta, nem voltando do fundo */
  await page.click('#cats .add[data-open="ps"]'); await page.waitForSelector('#dItem[open]');
  await awayAndBack(page, 1); await page.waitForTimeout(800);
  check('atualização: com uma folha aberta nada recarrega', loads === 1 && await page.evaluate(() => document.querySelector('#dItem').open));
  await page.evaluate(() => document.querySelector('#dItem').close()); await page.waitForTimeout(300);
  await awayAndBack(page, 1);
  await page.waitForFunction(() => { const e = document.querySelector('#cats [data-row="pq"] .pr'); return window.__eca && e && /0\.85/.test(e.textContent); }, null, { timeout: 15000 }).catch(() => { });
  await appReady(page); await page.waitForTimeout(300);
  check('atualização: quando o app volta para a frente, o preço novo aparece', loads === 2 && /\$0\.85/.test(await priceOf(page, 'pq')), [loads, await priceOf(page, 'pq')]);
  check('atualização: o pedido em andamento e a aba foram mantidos', (await page.textContent('#tabN')) === '4' && (await tabOf(page)) === 'menu');

  /* ---- atualização 3: a pessoa voltou ao app e ainda não mexeu em nada: o cardápio novo entra sozinho ---- */
  publish(tmp, '"p":"0.85"', '"p":"0.90"', 'd');
  await swUpdate(page);
  await page.waitForFunction(() => { const e = document.querySelector('#cats [data-row="pq"] .pr'); return window.__eca && e && /0\.90/.test(e.textContent); }, null, { timeout: 30000 }).catch(() => { });
  await appReady(page); await page.waitForTimeout(300);
  check('atualização: sem ninguém mexendo, o preço novo entra sozinho em segundos', loads === 3 && /\$0\.90/.test(await priceOf(page, 'pq')), [loads, await priceOf(page, 'pq')]);
  check('…com o pedido e a aba mantidos', (await page.textContent('#tabN')) === '4' && (await tabOf(page)) === 'menu');
  await page.waitForTimeout(1500);
  check('…e sem recarregar em círculos', loads === 3, loads);
  const kept = (await cachesNow()).map(x => x[0]);
  check('atualização: versões antigas não se acumulam no aparelho', kept.length <= 2 && /-d$/.test(kept[kept.length - 1]) && (kept.length === 1 || /-c$/.test(kept[0])), kept);

  await ctx.setOffline(true);
  await page.reload(); await appReady(page); await tapTab(page, 'menu');
  check('atualização: sem internet abre já com o preço novo', /\$0\.90/.test(await priceOf(page, 'pq')));
  /* fechar o app e abrir de novo: a versão anterior sai do aparelho */
  await ctx.setOffline(false);
  await page.close();
  const again = await ctx.newPage(); await again.addInitScript(t => { window.__ecNow = t; }, OPEN);
  await again.goto(sv.url); await appReady(again);
  let fin = [];
  for (let i = 0; i < 40; i++) { fin = await again.evaluate(async () => (await caches.keys()).filter(x => x.startsWith('eca:'))); if (fin.length === 1) break; await sleep(250); }
  check('atualização: ao abrir o app de novo, a versão anterior é apagada do aparelho', fin.length === 1 && /-d$/.test(fin[0]), fin);
  check('sem erros no console (offline)', errs.length === 0, errs.slice(0, 3));
  await ctx.close(); sv.s.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

group('hospedagem (pastas, redirecionamentos e falhas do servidor)', async () => {
  const copy = sub => { const t = fs.mkdtempSync(path.join(os.tmpdir(), 'eca-')); for (const d of sub) fs.cpSync(WWW, path.join(t, d), { recursive: true }); return t; };
  const serveFn = async fn => { const s = http.createServer(fn); await new Promise(r => s.listen(0, '127.0.0.1', r)); return { s, url: `http://localhost:${s.address().port}/` }; };
  const { handler } = await import(path.join(ROOT, 'tools/serve.mjs'));
  const ready = async page => { await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 }); };
  const keys = page => page.evaluate(async () => (await caches.keys()).filter(x => x.startsWith('eca:')).sort());
  const appUp = async page => { await page.waitForFunction(() => window.__eca && document.documentElement.classList.contains('ec-on'), null, { timeout: 15000 }).catch(() => { }); return vis(page, '#tabs'); };
  const bump = dir => { const f = path.join(dir, 'sw.js'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/const VERSION = '([^']+)'/, "const VERSION = '$1-b'")); };
  const update = page => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); try { await r.update(); } catch (e) { return String(e); } return 'ok'; });

  /* A. dois apps no mesmo endereço, cada um em uma pasta */
  {
    const tmp = copy(['loja-a', 'loja-b']); const sv = await serveFn(handler(tmp));
    const a = await open({ sw: true, url: sv.url + 'loja-a/', wait: 300 }); await ready(a.page);
    const pb = await a.ctx.newPage(); await pb.addInitScript(t => { window.__ecNow = t; }, OPEN); await pb.goto(sv.url + 'loja-b/'); await ready(pb);
    const k1 = await keys(a.page);
    check('em uma pasta: cada app guarda o seu cache com o nome da pasta', k1.length === 2 && k1[0].startsWith('eca:/loja-a/:') && k1[1].startsWith('eca:/loja-b/:'), k1);
    check('em uma pasta: manifest, ícones e arquivos saem da própria pasta', await a.page.evaluate(async () => { const m = document.querySelector('link[rel=manifest]').href; const j = await (await fetch(m)).json(); return /\/loja-a\/manifest\.webmanifest$/.test(m) && new URL(j.start_url, m).pathname === '/loja-a/' && new URL(j.scope, m).pathname === '/loja-a/' && (await fetch(new URL(j.icons[0].src, m))).ok; }));
    bump(path.join(tmp, 'loja-b')); await update(pb);
    let k2 = []; for (let i = 0; i < 40; i++) { k2 = await keys(pb); if (k2.some(k => /^eca:\/loja-b\/:.*-b$/.test(k))) break; await sleep(250); }
    check('atualizar o app de uma pasta não apaga o da outra', k2.includes(k1[0]) && k2.filter(k => k.startsWith('eca:/loja-a/:')).length === 1 && k2.some(k => /^eca:\/loja-b\/:.*-b$/.test(k)), k2);
    await a.ctx.setOffline(true);
    await a.page.reload();
    check('sem internet, o app da outra pasta continua abrindo', await appUp(a.page));
    await tapTab(a.page, 'menu'); await a.page.waitForTimeout(900);
    check('…e com as fotos', await a.page.evaluate(() => [...document.querySelectorAll('#cats .row img')].slice(0, 4).every(i => i.complete && i.naturalWidth > 0)));
    check('sem erros no console (duas pastas)', a.errs.length === 0, a.errs.slice(0, 3));
    await a.ctx.close(); sv.s.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }

  /* B. hospedagens que redirecionam: index.html → pasta (Cloudflare Pages, Netlify) e pasta → index.html */
  for (const mode of ['index→pasta', 'pasta→index']) {
    const tmp = copy(['.']); const h = handler(tmp);
    const sv = await serveFn((req, res) => {
      const p = new URL(req.url, 'http://x').pathname;
      if (mode === 'index→pasta' && p === '/index.html') { res.writeHead(308, { location: '/' }).end(); return; }
      if (mode === 'pasta→index' && p === '/') { res.writeHead(302, { location: '/index.html' }).end(); return; }
      h(req, res);
    });
    const o = await open({ sw: true, url: sv.url, wait: 300 }); await ready(o.page);
    const k = await keys(o.page);
    check(`hospedagem que redireciona (${mode}): o app é guardado`, k.length === 1, k);
    await o.ctx.setOffline(true);
    await o.page.reload().catch(() => { });
    check(`hospedagem que redireciona (${mode}): abre sem internet`, await appUp(o.page), await o.page.title().catch(() => ''));
    await o.page.goto(sv.url + '?utm_source=ig#cardapio').catch(() => { });
    check(`hospedagem que redireciona (${mode}): abre sem internet também com ?utm e #cardapio`, (await appUp(o.page)) && (await tabOf(o.page)) === 'menu');
    await o.ctx.close(); sv.s.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }

  /* C. servidor com erro, outra página na mesma pasta e instalação que falha no meio */
  {
    const tmp = copy(['.']); const h = handler(tmp); let down = false;
    fs.writeFileSync(path.join(tmp, 'outra.html'), '<!doctype html><meta charset="utf-8"><title>outra pagina</title><p id="outra">outra</p>');
    const sv = await serveFn((req, res) => {
      if (down && (req.headers.accept || '').includes('text/html')) { res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' }).end('<title>erro 503</title>servidor fora do ar'); return; }
      h(req, res);
    });
    const o = await open({ sw: true, url: sv.url, wait: 300 }); await ready(o.page);
    down = true;
    await o.page.reload();
    check('servidor com erro (503): o app abre pela cópia guardada, não a página de erro', (await appUp(o.page)) && !/503/.test(await o.page.title()), await o.page.title());
    down = false;
    await o.page.goto(sv.url + 'outra.html');
    check('outra página da mesma pasta abre normalmente', (await o.page.title()) === 'outra pagina');
    await o.ctx.setOffline(true);
    await o.page.goto(sv.url).catch(() => { });
    check('…e não toma o lugar do app na cópia guardada', await appUp(o.page), await o.page.title().catch(() => ''));
    await o.page.goto(sv.url + 'outra.html').catch(() => { });
    check('sem internet, um endereço desconhecido da pasta abre o app', await appUp(o.page));
    await o.ctx.setOffline(false);
    await o.page.goto(sv.url); await appUp(o.page);
    /* nova versão publicada pela metade: falta um arquivo */
    const k1 = await keys(o.page);
    fs.renameSync(path.join(tmp, 'icons/icon-192.png'), path.join(tmp, 'icons/icon-192.png.sumiu'));   /* arquivo sem hash: é baixado de novo a cada versão */
    bump(tmp); await update(o.page); await sleep(2500);
    const k2 = await keys(o.page);
    check('atualização publicada pela metade: a versão anterior continua inteira e nada fica pela metade', k2.length === 1 && k2[0] === k1[0], [k1, k2]);
    await o.ctx.setOffline(true);
    await o.page.reload().catch(() => { });
    check('…e o app continua abrindo sem internet', (await appUp(o.page)) && await o.page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Figtree') && document.fonts.check('16px "Young Serif"'); }));
    await o.ctx.close(); sv.s.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }

  /* D. hospedagem que manda o navegador guardar tudo por 10 minutos, a página inclusive (GitHub Pages).
        Aqui o teste não intercepta a rede: interceptar desliga a memória do navegador, que é o que se quer testar */
  {
    const tmp = copy(['.']); const h = handler(tmp); const hits = {};
    const sv = await serveFn((req, res) => {
      const p = new URL(req.url, 'http://x').pathname; hits[p] = (hits[p] || 0) + 1;
      const wh = res.writeHead.bind(res); res.writeHead = (code, headers) => wh(code, Object.assign({}, headers, { 'cache-control': 'public, max-age=600' }));
      h(req, res);
    });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
    await ctx.addInitScript(t => { window.__ecNow = t; }, OPEN);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto(sv.url); await appUp(page); await ready(page); await page.waitForTimeout(1500);
    const twice = Object.entries(hits).filter(([p, n]) => /\.[0-9a-f]{8,}\.[a-z0-9]+$/.test(p) && n > 1);
    check('primeira visita: nenhum arquivo de nome fixo (fotos, fontes, 3D) é baixado duas vezes', twice.length === 0, twice.slice(0, 4));
    /* a pessoa mexe no app (para ele não recarregar sozinho) e a loja publica um preço novo */
    await tapTab(page, 'menu');
    publish(tmp, '"p":"0.75"', '"p":"0.80"', 'b');
    await update(page);
    const okB = await settled(page, /-b$/);
    await page.close();
    const p2 = await ctx.newPage();
    await p2.goto(sv.url); await appUp(p2);
    check('página guardada pelo navegador: ao abrir de novo vale o preço novo, não a página velha', okB && /\$0\.80/.test(await priceOf(p2, 'pq')), [okB, await priceOf(p2, 'pq')]);
    await ctx.setOffline(true);
    await p2.close();
    const p3 = await ctx.newPage();
    await p3.goto(sv.url).catch(() => { }); 
    check('…e sem internet também', (await appUp(p3)) && /\$0\.80/.test(await priceOf(p3, 'pq')), await priceOf(p3, 'pq').catch(() => ''));
    check('sem erros (hospedagem com memória de 10 minutos)', errs.length === 0, errs.slice(0, 3));
    await ctx.close(); sv.s.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }

  /* E. o armazenamento do aparelho dá defeito (leitura falha): com internet, o app segue pela rede */
  {
    const tmp = copy(['.']);
    const swf = path.join(tmp, 'sw.js');
    fs.writeFileSync(swf, "let __bad = false; const __open = CacheStorage.prototype.open;\nCacheStorage.prototype.open = function () { return __bad ? Promise.reject(new Error('cache com defeito')) : __open.apply(this, arguments); };\nself.addEventListener('message', e => { if (e.data === 'quebrar') __bad = true; });\n" + fs.readFileSync(swf, 'utf8'));
    const sv = await serveFn(handler(tmp));
    const o = await open({ sw: true, url: sv.url, wait: 300 }); await ready(o.page);
    await o.page.evaluate(() => navigator.serviceWorker.controller.postMessage('quebrar')); await o.page.waitForTimeout(250);
    await o.page.reload();
    const up = await appUp(o.page);
    await tapTab(o.page, 'menu'); await o.page.waitForTimeout(900);
    const okPics = await o.page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Figtree') && [...document.querySelectorAll('#cats .row img')].slice(0, 4).every(i => i.complete && i.naturalWidth > 0); });
    check('armazenamento do aparelho com defeito: o app abre pela rede, com fontes e fotos', up && okPics && o.errs.length === 0, o.errs.slice(0, 3));
    await o.ctx.close(); sv.s.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
});

group('tamanhos de tela', async () => {
  for (const [w, h] of [[360, 640], [390, 844], [430, 932], [768, 1024]]) {
    const { page, ctx, errs } = await open({ w, h });
    const tag = w + 'px: ';
    for (const t of ['home', 'menu', 'store']) {
      await tapTab(page, t);
      check(tag + 'aba ' + t + ' sem rolagem lateral', (await overflow(page)) === 0, await overflow(page));
    }
    check(tag + 'barra de abas visível', await vis(page, '#tabs'));
    await tapTab(page, 'home');
    const a = await page.evaluate(() => { const f = document.querySelector('.mo-foot').getBoundingClientRect(), t = document.querySelector('#tabs').getBoundingClientRect(), b = document.querySelector('.mw-b').getBoundingClientRect(); return { foot: [f.top, f.bottom], tabs: t.top, wordB: b.bottom }; });
    check(tag + 'rodapé do palco acima das abas', a.foot[1] <= a.tabs - 4, a);
    const href = await buildOrder(page, { goMenu: true });
    check(tag + 'pedido chega ao link do WhatsApp', /^https:\/\/wa\.me\//.test(href));
    const d = await page.evaluate(() => { const r = document.querySelector('#dOrder').getBoundingClientRect(), b = document.querySelector('#oBody'), f = document.querySelector('#oFoot').getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, bw: b.scrollWidth - b.clientWidth, foot: f.bottom, ih: innerHeight, iw: innerWidth }; });
    if (w < 700) check(tag + 'pedido em tela cheia', near(d.w, w) && near(d.h, h) && near(d.top, 0), d);
    else check(tag + 'pedido em caixa central (como no site)', d.w < w - 40 && d.h < h, d);
    check(tag + 'folha do pedido sem rolagem lateral e com rodapé à vista', d.bw <= 0 && d.foot <= d.ih + 1, d);
    await page.evaluate(() => document.querySelector('#dOrder').close()); await page.waitForTimeout(200);
    await tapTab(page, 'home');
    if (h <= 700) {
      const c = await page.evaluate(() => { const f = document.querySelector('.mo-foot').getBoundingClientRect(), b = document.querySelector('.mw-b').getBoundingClientRect(), hint = document.querySelector('.mo-hint'); return { foot: f.top, word: b.bottom, hint: getComputedStyle(hint).display }; });
      check(tag + 'com pedido aberto em tela baixa, a dica de rolagem não cobre o letreiro', c.hint === 'none' || c.foot >= c.word - 2, c);
    }
    check(tag + 'sem erros no console', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }
  /* entalhe e cantos arredondados (áreas seguras de verdade, simuladas pelo navegador) */
  const insets = async (page, ctx, i) => { const c = await ctx.newCDPSession(page); await c.send('Emulation.setSafeAreaInsetsOverride', { insets: i }); await page.waitForTimeout(300); };
  {
    const { page, ctx } = await open({ w: 844, h: 390 });
    let ok = true; try { await insets(page, ctx, { left: 47, right: 47, bottom: 21 }); } catch (e) { ok = false; console.log('  (áreas seguras: este navegador não simula; verificação pulada)'); }
    if (ok) {
      await tapTab(page, 'menu');
      await page.evaluate(() => { document.querySelector('#cats .row').scrollIntoView({ block: 'center', behavior: 'instant' }); }); await page.waitForTimeout(300);
      const m = await page.evaluate(() => { const box = s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }); return { add: box('#cats .add, #cats .stp button'), img: box('#cats .row img'), q: box('#q'), tabs: box('.tab') }; });
      const inside = a => a.length > 0 && a.every(r => r[0] >= 47 && r[1] <= 844 - 47);
      check('celular deitado com entalhe: botões de adicionar, fotos e busca ficam fora do entalhe', inside(m.add) && inside(m.img) && inside(m.q) && inside(m.tabs), m);
      check('celular deitado com entalhe: sem rolagem lateral', (await overflow(page)) === 0);
      await page.click('#cats [data-add="xt"]'); await page.waitForTimeout(300);
      const f = await rect(page, '#fab');
      check('celular deitado com entalhe: "Ver pedido" fora do entalhe', f.left >= 47 && f.right <= 844 - 47, f);
    }
    await ctx.close();
  }
  {
    const { page, ctx } = await open();
    let ok = true; try { await insets(page, ctx, { top: 47, bottom: 34 }); } catch (e) { ok = false; }
    if (ok) {
      const h = await page.evaluate(() => { const t = s => Math.round(document.querySelector(s).getBoundingClientRect().top); return { brand: t('.mo-hd .brand'), lang: t('.mo-hd .lang'), hello: t('.mo-hello'), hd: Math.round(document.querySelector('.mo-hd').getBoundingClientRect().bottom) }; });
      check('início: marca e idioma abaixo da barra de status', h.brand >= 47 && h.lang >= 47 && h.hello >= h.hd - 12, h);
      await tapTab(page, 'store');
      check('Loja: cabeçalho abaixo da barra de status', (await rect(page, '.atop .brand')).top >= 47);
    }
    await ctx.close();
  }
});

group('revisão: acessibilidade, palco do início e telas estreitas', async () => {
  const m = JSON.parse(fs.readFileSync(path.join(WWW, 'manifest.webmanifest'), 'utf8'));
  check('app instalado pode girar a tela (sem trava de retrato)', !('orientation' in m) || m.orientation === 'any', m.orientation);
  check('sem JavaScript a página volta a ser o site comum', /<noscript><style>[^<]*html\.app \.tabs[^<]*display:none/.test(fs.readFileSync(path.join(WWW, 'index.html'), 'utf8')));

  let { page, ctx, errs } = await open();
  check('início: a zona do início não está "inerte"', (await page.evaluate(() => document.querySelector('#mz').inert)) === false);
  await page.focus('.skip'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('"Pular para o cardápio" abre o cardápio e leva o foco junto', (await tabOf(page)) === 'menu' && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'cardapio');
  check('cardápio: o início escondido sai do leitor de tela e do Tab (inert)', await page.evaluate(() => document.querySelector('#mz').inert === true));
  await page.waitForTimeout(500);
  /* voltar ao início não pode mostrar a animação andando de trás para frente */
  const smp = await page.evaluate(() => new Promise(res => {
    const out = [], kid = document.querySelector('#mz .mo-pin').firstElementChild, H = document.documentElement;
    document.querySelector('.tab[data-tab="home"]').click();
    const t0 = performance.now();
    (function f() { const shown = H.dataset.tab === 'home' && getComputedStyle(kid).opacity !== '0'; out.push([shown, window.__moState().p]); if (performance.now() - t0 < 900) requestAnimationFrame(f); else res(out); })();
  }));
  const bad = smp.filter(x => x[0] && x[1] > 0.05);
  check('volta ao início sem "rebobinar" o palco', bad.length === 0 && smp[smp.length - 1][0], { quadros: smp.length, ruins: bad.slice(0, 3) });
  check('volta ao início: zona do início ativa de novo', await page.evaluate(() => document.querySelector('#mz').inert === false));
  /* pedido em tela cheia: o palco para por trás e a rolagem volta ao fechar */
  await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' })); await page.waitForTimeout(400);
  await page.click('.tab[data-tab="order"]'); await page.waitForSelector('#dOrder[open]'); await page.waitForTimeout(400);
  check('pedido em tela cheia: o início sai de trás (palco para de desenhar)', await page.evaluate(() => document.documentElement.classList.contains('eca-full') && document.querySelector('#mz').getBoundingClientRect().top < -100000));
  await page.keyboard.press('Escape'); await page.waitForTimeout(700);
  check('fechar o pedido devolve o início no mesmo lugar', await page.evaluate(() => !document.documentElement.classList.contains('eca-full') && Math.abs(window.scrollY - 300) < 3), await page.evaluate(() => window.scrollY));
  check('sem erros no console (revisão)', errs.length === 0, errs.slice(0, 3));
  await ctx.close();

  ({ page, ctx, errs } = await open({ w: 280, h: 606 }));
  await tapTab(page, 'store'); await page.waitForTimeout(300);
  const lim = await page.evaluate(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, tb: document.querySelector('#tabs').getBoundingClientRect().bottom, ih: innerHeight }));
  check('tela de 280px: aba Loja cabe na tela e a barra de abas fica visível', lim.iw === 280 && lim.sw <= 280 && lim.tb <= lim.ih + 1, lim);
  const lb = await rect(page, '.atop [data-lang="pt"]');
  check('aba Loja: botões PT/EN com 44px de largura', lb && lb.w >= 44, lb);
  await ctx.close();

  ({ page, ctx, errs } = await open({ w: 390, h: 450 }));
  await page.click('.tab[data-tab="order"]'); await page.waitForSelector('#dOrder[open]'); await page.waitForTimeout(300);
  check('teclado aberto (tela baixa): o indicador de etapas sai para sobrar espaço', !(await vis(page, '#oSteps')));
  await ctx.close();

  ({ page, ctx, errs } = await open({ w: 844, h: 390 }));
  const t = await rect(page, '#tabs');
  check('celular deitado: barra de abas mais baixa (48px)', t && t.h <= 50, t);
  await ctx.close();

  ({ page, ctx, errs } = await open({ w: 1280, h: 800 }));
  if (await vis(page, '#instc')) {
    const c = await rect(page, '#instc');
    check('computador: cartão de instalar do tamanho de um cartão, com texto de computador', c.w <= 620 && /computador/.test(await page.textContent('#instc p')), c);
  } else check('computador: cartão de instalar escondido', true);
  await ctx.close();
});

group('computador (1280px): o site fica como é', async () => {
  const { page, ctx, errs } = await open({ w: 1280, h: 800 });
  check('sem barra de abas nem cabeçalho de aba', !(await vis(page, '#tabs')) && !(await vis(page, '.atop')));
  check('tudo visível em uma página só', (await vis(page, '#topo')) && (await vis(page, 'main')) && (await vis(page, '#cardapio')) && (await vis(page, '#como')) && (await vis(page, 'footer')) && (await vis(page, '#side')));
  check('sem rolagem lateral', (await overflow(page)) === 0);
  await page.click('.tnav a[href="#visite"]'); await page.waitForTimeout(1500);
  const v = await rect(page, '#visite');
  check('links do topo rolam a página (não trocam de aba)', v.top < 200 && v.top > -50, v.top);
  await page.evaluate(() => document.querySelector('#cardapio').scrollIntoView({ behavior: 'instant' })); await page.waitForTimeout(400);
  await page.click('#cats [data-add="xt"]'); await page.waitForTimeout(300);
  check('comanda ao lado recebe o item', /X-tudo/.test(await page.textContent('#side')));
  await page.click('#side [data-act="checkout"]'); await page.waitForSelector('#dOrder[open]');
  const d = await rect(page, '#dOrder');
  check('pedido em caixa central', d.w <= 560 && d.h < 800 && d.left > 300, d);
  check('no computador o pedido abre em "Entrega e pagamento"', await page.evaluate(() => !!document.querySelector('#ckForm')));
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar no computador: primeiro volta uma etapa (Seu pedido)', await page.evaluate(() => document.querySelector('#dOrder').open && !document.querySelector('#ckForm') && !!document.querySelector('#oFoot [data-act="toCk"]')));
  await page.goBack(); await page.waitForTimeout(300);
  check('Voltar de novo fecha a folha também no computador', !(await page.evaluate(() => document.querySelector('#dOrder').open)));
  check('a página não saiu do lugar ao fechar', (await page.evaluate(() => location.pathname)) === '/' && (await vis(page, '#side')));
  check('cor da barra de status segue o site', ['#f3ebdb', '#ffffff', '#16100b'].includes(await theme(page)));
  check('sem erros no console (computador)', errs.length === 0, errs.slice(0, 3));
  await ctx.close();
});

group('dentro do app Android (simulado)', async () => {
  /* o Capacitor não roda aqui: o teste imita a ponte dele e confere o que o app pede ao aparelho */
  const fake = () => {
    const calls = { bars: [], min: 0, exit: 0 }; let back = null;
    window.__cap = calls;
    window.__capBack = canGoBack => { if (back) back({ canGoBack }); return !!back; };
    window.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'android',
      Plugins: {
        App: { addListener: (n, f) => { if (n === 'backButton') back = f; return Promise.resolve({ remove() { } }); }, minimizeApp: () => { calls.min++; }, exitApp: () => { calls.exit++; } },
        SystemBars: { setStyle: o => { calls.bars.push(o.bar + ':' + o.style); return Promise.resolve(); } }
      }
    };
  };
  const { page, ctx, errs } = await open({ ua: UA_AND, init: fake, sw: true, wait: 900 });
  const cap = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__cap)));
  const back = async can => { await page.evaluate(c => window.__capBack(c), can); await page.waitForTimeout(350); };
  const last = async bar => { const c = await cap(); return (c.bars.filter(x => x.startsWith(bar + ':')).pop() || '').split(':')[1] || ''; };
  const isOpen = id => page.evaluate(i => document.getElementById(i).open, id);
  check('reconhece que está dentro do app Android', (await S(page)).native && (await page.evaluate(() => document.documentElement.classList.contains('native'))));
  check('dentro do app não instala o modo offline do navegador (os arquivos já estão no aparelho)', (await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0);
  await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { }; window.dispatchEvent(e); });
  check('dentro do app não aparece convite para instalar', !(await vis(page, '#ibar')));
  check('sem tela de ponta a ponta, os ícones das barras ficam escuros (fundo claro)', (await cap()).bars.length > 0 && (await cap()).bars.every(x => /:LIGHT$/.test(x)), (await cap()).bars);
  /* Voltar no início: o app vai para o fundo */
  await back(false);
  check('Voltar no início manda o app para o fundo (não fecha de vez)', (await cap()).min === 1 && (await cap()).exit === 0);
  /* Voltar em outra aba */
  await tapTab(page, 'store');
  check('aba Loja sem cartão de instalar, com a versão', !(await vis(page, '#instc')) && (await vis(page, '.appv')));
  await back(true);
  check('Voltar na aba Loja retorna ao início', (await tabOf(page)) === 'home' && (await cap()).min === 1);
  /* Voltar com folhas abertas */
  await tapTab(page, 'menu');
  await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]');
  await back(true);
  check('Voltar fecha a folha do item', !(await isOpen('dItem')) && (await tabOf(page)) === 'menu');
  await page.click('#cats [data-add="xt"]'); await page.click('#fab'); await page.waitForSelector('#dOrder[open]');
  await page.click('#oFoot [data-act="toCk"]'); await page.waitForSelector('#ckForm');
  await back(true);
  check('Voltar no pedido volta uma etapa', (await isOpen('dOrder')) && !(await page.$('#ckForm')));
  await back(true);
  check('Voltar de novo fecha o pedido', !(await isOpen('dOrder')) && (await tabOf(page)) === 'menu');
  await back(true);
  check('e mais um Voltar retorna ao início', (await tabOf(page)) === 'home');
  /* tela de ponta a ponta: o aparelho entrega as margens seguras (aqui, 32px em cima e 24px embaixo) */
  await page.addStyleTag({ content: ':root{--sat:32px;--sab:24px}' });
  await page.evaluate(() => window.dispatchEvent(new Event('resize'))); await page.waitForTimeout(200);
  check('de ponta a ponta, no início: ícones escuros em cima (fundo creme) e claros embaixo (abas escuras)', (await last('StatusBar')) === 'LIGHT' && (await last('NavigationBar')) === 'DARK', (await cap()).bars.slice(-4));
  const tb = await rect(page, '#tabs'), tabBtn = await rect(page, '.tab[data-tab="home"]');
  check('barra de abas cresce para baixo e os botões ficam acima da margem do aparelho', near(tb.h, 58 + 24) && near(tb.bottom, 844) && tabBtn.bottom <= 844 - 24 + 1 && tabBtn.h >= 44, [tb, tabBtn]);
  await tapTab(page, 'store');
  check('na aba Loja (topo escuro): ícones claros em cima', (await last('StatusBar')) === 'DARK');
  const at = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.atop')).paddingTop));
  check('cabeçalho da Loja desce abaixo da barra de status', near(at, 32), at);
  await tapTab(page, 'menu');
  check('no Cardápio (topo branco): ícones escuros em cima', (await last('StatusBar')) === 'LIGHT');
  const bp = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.bar')).paddingTop));
  check('busca do cardápio desce abaixo da barra de status', near(bp, 42), bp);
  const fab = await rect(page, '#fab'), tb2 = await rect(page, '#tabs');
  check('"Ver pedido" continua acima das abas', fab.bottom <= tb2.top - 6, [fab.bottom, tb2.top]);
  await page.click('#fab'); await page.waitForSelector('#dOrder[open]'); await page.waitForTimeout(350);
  check('pedido em tela cheia: ícones escuros em cima e embaixo', (await last('StatusBar')) === 'LIGHT' && (await last('NavigationBar')) === 'LIGHT', (await cap()).bars.slice(-4));
  const dh = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#dOrder .dh')).paddingTop));
  check('título do pedido desce abaixo da barra de status', near(dh, 14 + 32), dh);
  await shot(page, '11-android-margens');
  await back(true);
  check('fechando o pedido, os ícones de baixo voltam a ficar claros', (await last('NavigationBar')) === 'DARK' && !(await isOpen('dOrder')));
  check('sem erros no console (Android simulado)', errs.length === 0, errs.slice(0, 3));
  await ctx.close();

  /* os arquivos que vão dentro do APK (android/…/assets/public), quando o projeto Android já foi atualizado */
  const PUB = path.join(ROOT, 'android/app/src/main/assets/public');
  const jsName = fs.readdirSync(WWW).find(f => /^app\.[0-9a-f]+\.js$/.test(f));
  if (!fs.existsSync(path.join(PUB, 'index.html'))) console.log('  (projeto Android ainda não atualizado: confere depois de "npm run android")');
  else if (!fs.existsSync(path.join(PUB, jsName))) console.log('  (a pasta do APK está com uma versão anterior do app: rode "npm run android" para atualizar)');
  else {
    const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
    check('APK: a página de dentro não usa o modo offline nem o manifest do navegador', !/rel="manifest"/.test(html) && !/data-sw=/.test(html) && !fs.existsSync(path.join(PUB, 'sw.js')) && !fs.existsSync(path.join(PUB, 'screens')));
    const sv = await serve(PUB);
    const o = await open({ ua: UA_AND, init: fake, url: sv.url, sw: true, wait: 900 });
    await tapTab(o.page, 'menu'); await o.page.waitForTimeout(1200);
    const pics = await o.page.evaluate(() => [...document.querySelectorAll('#cats .row img')].slice(0, 6).map(i => i.complete && i.naturalWidth > 0));
    check('APK: abre, troca de aba e carrega fotos e fontes sem arquivo faltando', (await tabOf(o.page)) === 'menu' && pics.length === 6 && pics.every(Boolean) && (await o.page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Figtree'); })) && o.errs.length === 0, [pics, o.errs.slice(0, 3)]);
    await tapTab(o.page, 'home');
    await o.page.evaluate(() => document.querySelector('#mkS').scrollIntoView({ behavior: 'instant' }));
    await o.page.waitForFunction(() => window.__m3d && window.__m3d().ready, null, { timeout: 20000 }).catch(() => { });
    const m3 = await o.page.evaluate(() => window.__m3d());
    check('APK: a vitrine 3D carrega os modelos de dentro do pacote', m3.ready && !m3.dead && m3.dishes.length === 5, m3);
    const href = await buildOrder(o.page, { goMenu: true });
    check('APK: o pedido chega ao link do WhatsApp', /^https:\/\/wa\.me\/12676160381\?text=/.test(href) && /pelo aplicativo/.test(waText(href)));
    check('APK: sem erros no console', o.errs.length === 0, o.errs.slice(0, 3));
    await o.ctx.close(); sv.s.close();
  }
});

group('situações especiais', async () => {
  /* loja fechada */
  let o = await open({ now: CLOSED });
  check('loja fechada: status no início', /Fechado agora/.test(await o.page.textContent('#stTxt')));
  await o.ctx.close();
  /* reduzir movimento */
  o = await open({ reduce: true });
  check('reduzir movimento: palco parado', await o.page.evaluate(() => document.documentElement.classList.contains('mo-static')));
  const a = await o.page.evaluate(() => { const f = document.querySelector('.mo-foot').getBoundingClientRect(), t = document.querySelector('#tabs').getBoundingClientRect(); return [f.bottom, t.top, innerHeight]; });
  check('reduzir movimento: botão do palco acima das abas', a[0] <= a[1] - 4, a);
  await tapTab(o.page, 'menu'); await tapTab(o.page, 'store'); await tapTab(o.page, 'home');
  check('reduzir movimento: abas funcionam e não há erros', (await tabOf(o.page)) === 'home' && o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();
  /* dados estragados guardados no aparelho */
  o = await open({ storage: { 'ec3-cart': '{"x":[', 'ec3-ck': 'null', 'ec3-last': '[1,2', 'eca-inst': '{oops', 'ec3-lang': '"xx"' } });
  check('dados estragados no aparelho: o app abre mesmo assim', (await tabOf(o.page)) === 'home' && (await vis(o.page, '#tabs')) && o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();
  o = await open({ storage: { 'ec3-cart': JSON.stringify([{ id: 'constructor', o: -1, n: '', q: 2 }, { id: 'pq', o: -1, n: '', q: 1e9 }, { id: 'xt', o: -1, n: '', q: 2 }]) } });
  check('pedido guardado com dado malicioso: é limpo e o contador fica certo', (await o.page.textContent('#tabN')) === '101' || (await o.page.textContent('#tabN')) === '99+', await o.page.textContent('#tabN'));
  check('sem erros com pedido guardado adulterado', o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();
  /* o script do aplicativo não carregou (falha de rede): a página volta a ser o site comum, com tudo ao alcance */
  o = await open({ block: /\/app\.[0-9a-f]+\.js$/ });
  const plain = await o.page.evaluate(() => ({ app: document.documentElement.classList.contains('app'), tabs: getComputedStyle(document.querySelector('#tabs')).display, menu: (() => { const r = document.querySelector('#cats').getBoundingClientRect(); return r.height > 500; })(), main: getComputedStyle(document.querySelector('main')).display, tall: document.documentElement.scrollHeight > 3000 }));
  check('sem o script do app: vira o site comum (cardápio ao alcance, sem abas mortas)', !plain.app && plain.tabs === 'none' && plain.menu && plain.main !== 'none' && plain.tall, plain);
  await o.page.evaluate(() => document.querySelector('#cats').scrollIntoView({ behavior: 'instant' })); await o.page.waitForTimeout(300);
  await o.page.click('#cats [data-add="xt"]'); await o.page.waitForTimeout(300);
  check('sem o script do app: dá para pedir pelo site', await vis(o.page, '#fab'));
  await o.ctx.close();
  /* idioma guardado */
  o = await open({ storage: { 'ec3-lang': '"en"' } });
  check('idioma guardado em inglês: abas já abrem em inglês', (await o.page.locator('.tab span').allTextContents()).join('|') === 'Home|Menu|Order|Store');
  await o.ctx.close();
  /* girar a tela / mudar de tamanho: celular → computador → celular */
  o = await open();
  await tapTab(o.page, 'store');
  await o.page.setViewportSize({ width: 1280, height: 800 }); await o.page.waitForTimeout(400);
  check('ao alargar a tela, a página inteira reaparece', (await vis(o.page, '#topo')) && (await vis(o.page, '#cardapio')) && !(await vis(o.page, '#tabs')));
  await o.page.setViewportSize({ width: 390, height: 844 }); await o.page.waitForTimeout(400);
  check('ao estreitar de novo, volta para a aba em que estava', (await tabOf(o.page)) === 'store' && (await vis(o.page, '#tabs')) && !(await vis(o.page, '#cardapio')));
  check('sem erros ao mudar o tamanho', o.errs.length === 0, o.errs.slice(0, 3));
  await o.ctx.close();
});

group('prévia em arquivo único', async () => {
  const { page, ctx, errs } = await open({ url: 'file://' + ONE, wait: 900 });
  check('prévia: abre com as abas', (await tabOf(page)) === 'home' && (await vis(page, '#tabs')));
  await tapTab(page, 'menu');
  check('prévia: cardápio com fotos', (await page.locator('#cats .row').count()) === 58 && await page.evaluate(() => { const i = document.querySelector('#cats .row img'); return i.complete && i.naturalWidth > 0; }));
  const href = await buildOrder(page);
  check('prévia: pedido chega ao link do WhatsApp', /^https:\/\/wa\.me\/12676160381/.test(href));
  check('prévia: não tenta instalar nem guardar offline', await page.evaluate(async () => !document.documentElement.dataset.sw && !document.querySelector('link[rel="manifest"]')));
  {
    const ip = await open({ url: 'file://' + ONE, wait: 700, ua: UA_IOS });
    const semFaixa = !(await vis(ip.page, '#ibar'));
    await tapTab(ip.page, 'store');
    check('prévia no iPhone: não oferece instalar (ela não tem como ser instalada)', semFaixa && !(await vis(ip.page, '#instc')) && (await vis(ip.page, '.appv')));
    await ip.ctx.close();
  }
  check('prévia: sem erros no console', errs.length === 0, errs.slice(0, 3));
  await ctx.close();
});

(async () => {
  for (const f of [path.join(WWW, 'index.html'), SRC, ONE]) if (!fs.existsSync(f)) { console.error('Falta ' + f + '. Rode "node tools/build.mjs" antes.'); process.exit(2); }
  browser = await chromium.launch();
  const sv = await serve(WWW); server = sv.s; base = sv.url;
  const t0 = Date.now();
  for (const g of groups) {
    if (ONLY.length && !ONLY.some(k => g.name.toLowerCase().includes(k.toLowerCase()))) continue;
    const before = pass, bf = fails.length;
    console.log('• ' + g.name);
    try { await g.fn(); } catch (e) { check(g.name + ': o teste parou', false, String(e && e.message || e).split('\n')[0]); }
    console.log('  ' + (pass - before) + ' ok' + (fails.length > bf ? ', ' + (fails.length - bf) + ' com problema' : ''));
  }
  await browser.close(); server.close();
  console.log('\n' + pass + ' verificações passaram, ' + fails.length + ' falharam, em ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s.');
  if (fails.length) { console.log('\nFalhas:'); fails.forEach(f => console.log('  - ' + f.slice(0, 600))); process.exit(1); }
})();
