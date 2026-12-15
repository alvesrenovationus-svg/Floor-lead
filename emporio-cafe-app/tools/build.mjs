#!/usr/bin/env node
/* Empório Café · montagem do aplicativo
   Lê o site de arquivo único (fonte/…html) e gera:
     www/   o aplicativo instalável (PWA): página leve, fotos/fontes/modelos 3D em arquivos, ícones, manifest e service worker
     dist/  uma prévia em arquivo único, para abrir em qualquer lugar e ver as abas (sem instalação nem modo offline)
   Uso:  node tools/build.mjs [caminho-do-site.html]
   O site não é alterado: o app é uma camada por cima (src/app.css, src/app.js, src/app.html). */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const cfg = JSON.parse(rd('src/app.config.json'));
const argSrc = process.argv.slice(2).find(a => !a.startsWith('--'));
const SRC = argSrc ? path.resolve(argSrc) : path.join(ROOT, cfg.source);
const OUT = path.join(ROOT, 'www');
const DIST = path.join(ROOT, 'dist');

const warns = [];
const warn = s => { warns.push(s); };
const fail = s => { console.error('\nERRO: ' + s + '\n'); process.exit(1); };
const sha = (buf, n = 10) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, n);
const slug = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/* JSON que pode ir dentro de <script>: sem "<" e sem separadores de linha invisíveis */
const BS = String.fromCharCode(92);
const uesc = c => BS + 'u' + c.charCodeAt(0).toString(16).padStart(4, '0');
/* caracteres invisíveis, montados pelo código (escritos direto no arquivo eles quebram o script) */
const INVIS = [0x2028, 0x2029, 0x200b, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0xfeff].map(c => String.fromCharCode(c));
const hasInvisible = s => INVIS.some(c => s.includes(c));
const safeJson = o => { let s = JSON.stringify(o).replace(/</g, uesc); for (const c of INVIS.slice(0, 2)) s = s.split(c).join(uesc(c)); return s; };
const EXT = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/avif': 'avif', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'font/woff2': 'woff2', 'font/woff': 'woff', 'application/octet-stream': 'bin' };
const DATA_RE = /data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/gi;
const isData = s => typeof s === 'string' && /^data:[^;,]+;base64,/i.test(s);

if (!fs.existsSync(SRC)) fail('não achei o arquivo do site: ' + SRC);
const original = fs.readFileSync(SRC, 'utf8');
for (const mark of ['data-ec="config"', 'data-ec="cat"', '<button class="fab"', 'id="como"', 'id="duvidas"', '</head>', '</body>']) {
  if (!original.includes(mark)) fail('o arquivo do site não tem a marca esperada: ' + mark + '. Ele é um site no padrão Empório (arquivo único)?');
}

/* ====================================================================
   1. Tira do HTML tudo o que está embutido em base64 e guarda como arquivo
   ==================================================================== */
const files = new Map();      /* caminho relativo em www/ → Buffer */
const byHash = new Map();
function asset(uri, dir, base) {
  const m = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(uri);
  if (!m) return uri;
  const ext = EXT[m[1].toLowerCase()];
  if (!ext) { warn('tipo embutido desconhecido, deixado como está: ' + m[1]); return uri; }
  const buf = Buffer.from(m[2], 'base64'), h = sha(buf);
  if (byHash.has(h)) return byHash.get(h);
  const rel = `assets/${dir}/${slug(base)}.${h}.${ext}`;
  files.set(rel, buf); byHash.set(h, rel);
  return rel;
}

let shop = {}, logoUri = '', nItems = 0, nCats = 0;
function extract(html) {
  /* dados da loja, cardápio e modelos 3D (blocos application/json) */
  html = html.replace(/<script\b([^>]*\btype="application\/json"[^>]*)>([\s\S]*?)<\/script>/g, (all, attrs, body) => {
    let data;
    try { data = JSON.parse(body); } catch (e) { warn('bloco JSON ilegível, deixado como está: ' + attrs.trim()); return all; }
    if (/data-ec="config"/.test(attrs)) {
      shop = data;
      if (isData(data.logo)) { logoUri = data.logo; data.logo = asset(data.logo, 'brand', 'logo'); }
    } else if (/data-ec="cat"/.test(attrs)) {
      nCats++;
      for (const x of data.items || []) { nItems++; if (isData(x.img)) x.img = asset(x.img, 'img', x.id || 'item'); }
    } else if (/id="m3dData"/.test(attrs)) {
      for (const [id, d] of Object.entries(data)) {
        if (!d || typeof d !== 'object') continue;
        if (isData(d.bin)) d.bin = asset(d.bin, 'm3d', id);
        if (isData(d.tex)) d.tex = asset(d.tex, 'm3d', id + '-tex');
      }
    } else return all;
    return `<script${attrs}>${safeJson(data)}</script>`;
  });
  /* fontes */
  html = html.replace(/@font-face\{[^}]*\}/g, block => {
    const fam = (/font-family:\s*"?([^;"}]+)"?/.exec(block) || [])[1] || 'fonte';
    return block.replace(DATA_RE, uri => asset(uri, 'fonts', fam));
  });
  /* o que sobrar em atributos (logo nas imagens da página) */
  html = html.replace(DATA_RE, (uri, mime, b64) => {
    if (b64.length < 1200) return uri;                       /* enfeites pequenos podem ficar embutidos */
    const h = sha(Buffer.from(b64, 'base64'));
    return asset(uri, byHash.has(h) ? 'brand' : 'misc', 'arquivo');
  });
  return html;
}

/* ====================================================================
   2. Ícones do aplicativo, a partir da logo do site (ou de src/logo.png, se existir)
   ==================================================================== */
async function logoBitmap() {
  const custom = path.join(ROOT, 'src/logo.png');
  if (fs.existsSync(custom)) return { buf: fs.readFileSync(custom), from: 'src/logo.png' };
  if (!logoUri) fail('o site não tem logo na configuração e não existe src/logo.png');
  const m = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(logoUri);
  let buf = Buffer.from(m[2], 'base64');
  if (/svg/i.test(m[1])) {                                   /* logo em SVG que embrulha uma foto: usa a foto */
    const inner = /href="(data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+)"/.exec(buf.toString('utf8'));
    if (inner) buf = Buffer.from(inner[1].split(',')[1], 'base64');
  }
  return { buf, from: 'logo do site' };
}
async function icons() {
  const { buf, from } = await logoBitmap();
  const meta = await sharp(buf).metadata();
  if (Math.min(meta.width || 0, meta.height || 0) < 512) warn(`a logo usada nos ícones tem só ${meta.width}×${meta.height}px (${from}): os ícones saem ampliados e um pouco borrados. Salve a logo original (512px ou mais) em src/logo.png e rode de novo.`);
  const bg = cfg.iconBackground || '#000000';
  const logo = size => sharp(buf).resize(size, size, { fit: 'cover', kernel: 'lanczos3' }).png().toBuffer();
  const circle = size => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);
  /* logo redonda, com o resto transparente */
  const round = async size => sharp(await logo(size)).composite([{ input: circle(size), blend: 'dest-in' }]).png().toBuffer();
  /* quadrado cheio com a logo no meio ocupando "k" do lado (o sistema recorta as bordas) */
  const padded = async (size, k) => {
    const inner = Math.round(size * k), off = Math.round((size - inner) / 2);
    return sharp({ create: { width: size, height: size, channels: 4, background: bg } }).composite([{ input: await round(inner), left: off, top: off }]).png().toBuffer();
  };
  const out = {
    'icons/icon-192.png': await round(192),
    'icons/icon-512.png': await round(512),
    'icons/maskable-192.png': await padded(192, 0.76),
    'icons/maskable-512.png': await padded(512, 0.76),
    'icons/apple-touch-icon.png': await sharp(await padded(180, 0.94)).flatten({ background: bg }).png().toBuffer(),
    'icons/favicon-32.png': await round(32),
    'icons/favicon-48.png': await round(48),
    'icons/store-1024.png': await sharp(await padded(1024, 0.94)).flatten({ background: bg }).png().toBuffer()
  };
  for (const [k, v] of Object.entries(out)) files.set(k, v);
}

/* ====================================================================
   3. Página: liga a camada de aplicativo
   ==================================================================== */
function slots() {
  const src = rd('src/app.html'), out = {};
  const re = /<!--@slot:([a-z-]+)[^>]*-->([\s\S]*?)(?=<!--@slot:|$)/g;
  let m; while ((m = re.exec(src))) out[m[1]] = m[2].trim();
  for (const k of ['store-header', 'install-card', 'shell']) if (!out[k]) fail('src/app.html está sem o bloco ' + k);
  return out;
}
function insertBefore(html, anchor, piece, what) {
  const i = html.indexOf(anchor);
  if (i < 0) fail(`não achei onde colocar ${what} (procurei: ${anchor})`);
  if (html.indexOf(anchor, i + anchor.length) >= 0) fail(`o ponto para ${what} aparece mais de uma vez (${anchor})`);
  return html.slice(0, i) + piece + '\n' + html.slice(i);
}
function patchTexts(html) {
  for (const p of cfg.textPatches || []) {
    if (!html.includes(p.from)) { warn(`texto não encontrado, não foi trocado (${p.why}): "${p.from}"`); continue; }
    html = html.split(p.from).join(p.to);
  }
  return html;
}
function transform(html, o) {
  const fill = s => s.replace(/\{\{(\w+)\}\}/g, (m, k) => escAttr({ logo: o.logo, icon: o.icon, name: cfg.name, version: cfg.version }[k] ?? ''));
  const sl = slots();
  html = patchTexts(html);
  /* <html>: marca o modo aplicativo */
  html = html.replace(/<html\b([^>]*)>/i, (m, a) => {
    if (/\bclass="/.test(a)) a = a.replace(/\bclass="([^"]*)"/, (x, c) => `class="${c} app"`); else a += ' class="app"';
    return `<html${a} data-tab="home" data-app-v="${escAttr(cfg.version)}"${o.sw ? ` data-sw="${o.sw}"` : ''}>`;
  });
  if (!/<html[^>]*\bclass="[^"]*\bapp\b/.test(html)) fail('não consegui marcar o <html> como aplicativo');
  /* tela inteira, incluindo a área do entalhe e da barra de gestos */
  html = html.replace(/<meta name="viewport"[^>]*>/i, '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">');
  if (!html.includes('viewport-fit=cover')) fail('o site não tem <meta name="viewport">');
  html = html.replace(/<link rel="icon"[^>]*>\s*/gi, '');
  /* sem JavaScript a página fica como o site comum (sem abas mortas cobrindo o aviso do site) */
  const noJs = '<noscript><style>html.app .tabs,html.app .atop,html.app .ibar{display:none!important}html.app main,html.app footer{display:block!important}</style></noscript>';
  html = insertBefore(html, '</head>', o.head + '\n' + noJs, 'as marcações do aplicativo');
  html = insertBefore(html, '<section class="band how" id="como">', fill(sl['store-header']), 'o cabeçalho da aba Loja');
  html = insertBefore(html, '<section class="band faq" id="duvidas">', fill(sl['install-card']), 'o cartão de instalação');
  html = insertBefore(html, '<button class="fab"', fill(sl.shell), 'a barra de abas');
  html = insertBefore(html, '</body>', o.tail, 'o script do aplicativo');
  return html;
}

/* ====================================================================
   4. Monta tudo
   ==================================================================== */
const appCss = rd('src/app.css'), appJs = rd('src/app.js');
if (hasInvisible(appCss + appJs + rd('src/app.html'))) fail('há caractere invisível nos arquivos de src/: apague e digite de novo o trecho');

/* --- www/ : o aplicativo --- */
const extracted = extract(original);
const leftover = (extracted.match(DATA_RE) || []).filter(u => u.length > 1500).length;
if (leftover) warn(leftover + ' arquivo(s) embutido(s) continuaram dentro da página');
await icons();
const logoRel = byHash.get(logoUri ? sha(Buffer.from(logoUri.split(',')[1], 'base64')) : '') || 'icons/icon-192.png';
const cssName = `app.${sha(Buffer.from(appCss))}.css`, jsName = `app.${sha(Buffer.from(appJs))}.js`;
files.set(cssName, Buffer.from(appCss)); files.set(jsName, Buffer.from(appJs));

const preload = [...files.keys()].filter(f => /^assets\/fonts\/(league-gothic|figtree|young-serif)\./.test(f))
  .map(f => `<link rel="preload" as="font" type="font/woff2" href="${f}" crossorigin>`).join('\n');
const headPwa = [
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="icon" href="icons/favicon-32.png" sizes="32x32" type="image/png">',
  '<link rel="icon" href="icons/icon-192.png" sizes="192x192" type="image/png">',
  '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  `<meta name="apple-mobile-web-app-title" content="${escAttr(cfg.shortName)}">`,
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  `<meta name="application-name" content="${escAttr(cfg.name)}">`,
  '<meta name="format-detection" content="telephone=no">',
  preload,
  `<link rel="stylesheet" href="${cssName}">`
].filter(Boolean).join('\n');
/* se o script do aplicativo não carregar (uma falha de rede, navegador muito antigo), a página volta a ser o site
   comum, com tudo à vista, em vez de ficar presa na primeira tela */
const guard = `<script data-eca="guard">document.addEventListener('DOMContentLoaded',function(){setTimeout(function(){var h=document.documentElement;if(!h.classList.contains('eca-on'))h.classList.remove('app')},0)})</script>`;
/* marca da página: o app compara com a do service worker para saber se o que está na tela já é a versão nova */
const stamp = html => html.replace(' data-app-v="', ` data-page="${sha(Buffer.from(html), 12)}" data-app-v="`);
const page = stamp(transform(extracted, { logo: logoRel, icon: 'icons/icon-192.png', head: headPwa, tail: `<script src="${jsName}"></script>\n${guard}`, sw: 'sw.js' }));
const pageId = (page.match(/ data-page="([0-9a-f]+)"/) || [])[1];
if (!pageId) fail('não consegui marcar a versão da página');
files.set('index.html', Buffer.from(page));

/* capturas de tela para a janela de instalação do Android (opcionais: src/screens/*.png) */
const screens = [];
const scrDir = path.join(ROOT, 'src/screens');
if (fs.existsSync(scrDir)) for (const f of fs.readdirSync(scrDir).filter(f => /\.(png|jpe?g|webp)$/i.test(f)).sort()) {
  const buf = fs.readFileSync(path.join(scrDir, f)), m = await sharp(buf).metadata();
  files.set('screens/' + f, buf);
  screens.push({ src: 'screens/' + f, sizes: `${m.width}x${m.height}`, type: 'image/' + (m.format === 'jpg' ? 'jpeg' : m.format), form_factor: m.width > m.height ? 'wide' : 'narrow' });
}

/* sem "id": ele passa a ser o endereço de abertura (a pasta do app). Um id relativo valeria para o domínio inteiro,
   e dois apps no mesmo domínio seriam tratados como um só */
const manifest = {
  name: cfg.name,
  short_name: cfg.shortName,
  description: cfg.description,
  lang: cfg.lang,
  dir: 'ltr',
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: cfg.backgroundColor,
  theme_color: cfg.themeColor,
  categories: cfg.categories,
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ],
  shortcuts: (cfg.shortcuts || []).map(s => ({ ...s, icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] })),
  ...(screens.length ? { screenshots: screens } : {})
};
files.set('manifest.webmanifest', Buffer.from(JSON.stringify(manifest, null, 2)));

/* service worker: a versão muda sempre que qualquer arquivo muda */
const skipPrecache = f => f === 'sw.js' || f.startsWith('screens/') || (f.startsWith('icons/') && !/icon-192|favicon-32|apple-touch/.test(f));
const precache = [...files.keys()].filter(f => !skipPrecache(f)).sort();
/* a versão muda quando muda qualquer arquivo guardado ou o próprio service worker */
const version = cfg.version + '-' + sha(Buffer.concat([Buffer.from(rd('src/sw.js')), ...precache.map(f => Buffer.concat([Buffer.from(f), files.get(f)]))]), 12);
const sw = rd('src/sw.js').replace('__VERSION__', () => version).replace('__PAGE__', () => pageId).replace('__PRECACHE__', () => JSON.stringify(precache));
if (/__VERSION__|__PAGE__|__PRECACHE__/.test(sw)) fail('src/sw.js perdeu as marcas __VERSION__/__PAGE__/__PRECACHE__');
files.set('sw.js', Buffer.from(sw));

fs.rmSync(OUT, { recursive: true, force: true });
let total = 0;
for (const [rel, buf] of files) {
  const dst = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf); total += buf.length;
}

/* --- dist/ : prévia em arquivo único (mesmas abas, tudo embutido) --- */
const headOne = `<link rel="icon" href="${logoUri}">\n<style>\n${appCss}</style>`;
const one = transform(original, { logo: logoUri, icon: logoUri, head: headOne, tail: `<script>\n${appJs.replace(/<\/script/gi, '<\\/script')}</script>\n${guard}`, sw: '' });
fs.mkdirSync(DIST, { recursive: true });
const oneName = `${slug(cfg.name).split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('-')}-app-previa.html`;
fs.writeFileSync(path.join(DIST, oneName), one);

/* --- relatório --- */
const kb = n => (n / 1024).toFixed(0) + ' KB';
const sum = re => [...files].filter(([f]) => re.test(f)).reduce((a, [, b]) => a + b.length, 0);
console.log(`Aplicativo ${cfg.name} ${cfg.version} montado a partir de ${path.relative(ROOT, SRC)}`);
console.log(`  cardápio: ${nCats} categorias, ${nItems} itens · loja: ${shop.name || '?'} · WhatsApp ${shop.wa || '?'}`);
console.log(`  www/  ${files.size} arquivos, ${kb(total)} no total`);
console.log(`        página ${kb(files.get('index.html').length)} (era ${kb(Buffer.byteLength(original))} em arquivo único) · fotos ${kb(sum(/^assets\/img\//))} · 3D ${kb(sum(/^assets\/m3d\//))} · fontes ${kb(sum(/^assets\/fonts\//))}`);
console.log(`        versão do modo offline: ${version} (${precache.length} arquivos guardados no aparelho)`);
console.log(`  dist/${oneName}  ${kb(Buffer.byteLength(one))} (prévia em arquivo único)`);
if (warns.length) { console.log('\nAvisos:'); for (const w of warns) console.log('  - ' + w); }
