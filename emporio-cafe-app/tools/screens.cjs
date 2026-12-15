/* Empório Café · capturas de tela do aplicativo
   node tools/screens.cjs            → grava as capturas que aparecem na janela "Instalar" do Android (src/screens/)
   node tools/screens.cjs pasta      → grava também as capturas de apresentação (celular e computador) na pasta
   Usa o app já montado em www/. Depois de rodar, monte de novo (npm run build) para as capturas entrarem no app. */
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src/screens');
const EXTRA = process.argv[2] ? path.resolve(process.argv[2]) : '';
/* terça, 15/12/2026, 12:30 em Nova York: loja aberta */
const NOW = Date.UTC(2026, 11, 15, 17, 30, 0);

(async () => {
  const { handler } = await import(path.join(ROOT, 'tools/serve.mjs'));
  const srv = http.createServer(handler(path.join(ROOT, 'www')));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  if (EXTRA) fs.mkdirSync(EXTRA, { recursive: true });

  async function open(w, h, dpr, mobile) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    await ctx.addInitScript(t => { window.__ecNow = t; }, NOW);
    await ctx.route(u => !/^(http:\/\/localhost|data:|blob:|about:)/.test(u.toString()), r => r.abort());
    const page = await ctx.newPage();
    await page.goto(base);
    await page.waitForFunction(() => window.__eca && document.documentElement.classList.contains('ec-on'));
    await page.waitForTimeout(2500);
    return { ctx, page };
  }
  const save = async (page, name, dirs, type) => {
    for (const d of dirs.filter(Boolean)) {
      const f = path.join(d, name + (type === 'jpeg' ? '.jpg' : '.png'));
      await page.screenshot(type === 'jpeg' ? { path: f, type: 'jpeg', quality: 84 } : { path: f });
      console.log('  ' + path.relative(ROOT, f));
    }
  };
  const tab = async (page, t) => { await page.click(`.tab[data-tab="${t}"]`); await page.waitForTimeout(1400); };

  /* celular */
  {
    const { ctx, page } = await open(390, 844, 2, true);
    await save(page, '1-inicio', [OUT, EXTRA], 'jpeg');
    await tab(page, 'menu');
    await page.click('#cats [data-add="cx"]'); await page.click('#cats [data-add="pq"]'); await page.click('#cats .stp [data-add="pq"]');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(1500);
    await save(page, '2-cardapio', [OUT, EXTRA], 'jpeg');
    await page.click('#cats .rm[data-open="cx"]'); await page.waitForSelector('#dItem[open]'); await page.waitForTimeout(700);
    await save(page, 'celular-item', [EXTRA]);
    await page.click('#dItem [data-act="iClose"]'); await page.waitForTimeout(400);
    await page.click('.tab[data-tab="order"]'); await page.waitForSelector('#dOrder[open]'); await page.waitForTimeout(700);
    await save(page, '3-pedido', [OUT, EXTRA], 'jpeg');
    await page.click('#oFoot [data-act="toCk"]'); await page.waitForTimeout(500);
    await save(page, 'celular-dados', [EXTRA]);
    await page.evaluate(() => document.querySelector('#dOrder').close()); await page.waitForTimeout(400);
    await tab(page, 'store');
    await save(page, 'celular-loja', [EXTRA]);
    await page.evaluate(() => document.querySelector('#visite').scrollIntoView({ behavior: 'instant' })); await page.waitForTimeout(1200);
    await save(page, 'celular-loja-horarios', [EXTRA]);
    await tab(page, 'home');
    await page.evaluate(() => document.querySelector('#mkS').scrollIntoView({ behavior: 'instant' }));
    await page.waitForFunction(() => window.__m3d && window.__m3d().ready, null, { timeout: 20000 }).catch(() => { });
    await page.waitForTimeout(1500);
    await save(page, 'celular-vitrine', [EXTRA]);
    await ctx.close();
  }
  /* computador */
  {
    const { ctx, page } = await open(1280, 800, 1, false);
    await page.evaluate(() => document.querySelector('#cardapio').scrollIntoView({ behavior: 'instant' })); await page.waitForTimeout(900);
    await page.click('#cats [data-add="cx"]'); await page.click('#cats [data-add="pq"]');
    await page.evaluate(() => { const c = document.querySelector('#cats h2'), bar = document.querySelector('main > .bar'); window.scrollTo({ top: c.getBoundingClientRect().top + scrollY - (bar ? bar.offsetHeight : 0) - 56, behavior: 'instant' }); });
    await page.waitForTimeout(1500);
    await save(page, '4-computador', [OUT, EXTRA], 'jpeg');
    await ctx.close();
  }
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
