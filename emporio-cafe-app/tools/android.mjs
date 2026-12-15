/* Empório Café · aplicativo Android (APK)
   node tools/android.mjs            → monta o app, atualiza o projeto android/ e gera o APK de teste em dist/
   node tools/android.mjs --sem-apk  → só atualiza ícones, tela de abertura e arquivos do app dentro de android/
   Precisa de: Node 24 ou mais novo (exigência do Capacitor 9), Java 21 e o Android SDK (variável ANDROID_HOME).
   A pasta android/ é o projeto nativo (Capacitor): ela embrulha o mesmo app de www/ em um APK. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/app.config.json'), 'utf8'));
const RES = path.join(ROOT, 'android/app/src/main/res');
const NO_APK = process.argv.includes('--sem-apk');
const fail = m => { console.error('\nERRO: ' + m + '\n'); process.exit(1); };
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd: cwd || ROOT, stdio: 'inherit', env: process.env });

if (!fs.existsSync(RES)) fail('a pasta android/ não existe. Crie com: npx cap add android');

/* 1. monta o app (www/) */
run(process.execPath, [path.join(ROOT, 'tools/build.mjs')]);

/* 2. ícone e tela de abertura, a partir da mesma logo dos ícones do app */
const logoPng = path.join(ROOT, 'www/icons/icon-512.png');           /* logo redonda, fundo transparente */
const iconBg = cfg.iconBackground || '#000000', splashBg = cfg.backgroundColor || '#f3ebdb';
const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const logo = size => sharp(logoPng).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
const canvas = (w, h, bg) => sharp({ create: { width: w, height: h, channels: 4, background: bg } });
const put = async (file, buf) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf); };
let n = 0;
for (const [d, k] of Object.entries(DENS)) {
  /* ícone adaptável: 108dp, com a logo dentro da área que nenhum formato de ícone corta (66dp) */
  const full = Math.round(108 * k), inner = Math.round(full * 0.63), off = Math.round((full - inner) / 2);
  await put(path.join(RES, `mipmap-${d}/ic_launcher_foreground.png`), await canvas(full, full, { r: 0, g: 0, b: 0, alpha: 0 }).composite([{ input: await logo(inner), left: off, top: off }]).png().toBuffer());
  /* ícones antigos (48dp): só aparecem em lugares que não usam o ícone adaptável */
  const old = Math.round(48 * k);
  await put(path.join(RES, `mipmap-${d}/ic_launcher.png`), await logo(old));
  await put(path.join(RES, `mipmap-${d}/ic_launcher_round.png`), await logo(old));
  n += 3;
}
await put(path.join(RES, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${iconBg.toUpperCase()}</color>\n</resources>\n`);
for (const f of ['drawable-v24/ic_launcher_foreground.xml', 'drawable/ic_launcher_background.xml']) fs.rmSync(path.join(RES, f), { force: true });   /* desenhos do modelo, sem uso */
/* tela de abertura (Android 11 e anteriores; do 12 em diante o sistema mostra o ícone sobre a cor de fundo) */
for (const dir of fs.readdirSync(RES).filter(x => /^drawable/.test(x))) {
  const f = path.join(RES, dir, 'splash.png'); if (!fs.existsSync(f)) continue;
  const m = await sharp(f).metadata(), side = Math.round(Math.min(m.width, m.height) * 0.34);
  await put(f, await canvas(m.width, m.height, splashBg).composite([{ input: await logo(side), left: Math.round((m.width - side) / 2), top: Math.round((m.height - side) / 2) }]).flatten({ background: splashBg }).png().toBuffer());
  n++;
}
console.log(`\nAndroid: ${n} imagens de ícone e de abertura atualizadas`);

/* 3. nome do app e arquivos do app dentro do projeto Android */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, "\\'").replace(/"/g, '\\"');
const strings = path.join(RES, 'values/strings.xml');
fs.writeFileSync(strings, fs.readFileSync(strings, 'utf8')
  .replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${esc(cfg.name)}$2`)
  .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, `$1${esc(cfg.name)}$2`));
if (+process.versions.node.split('.')[0] < 24) fail(`o Capacitor 9 precisa do Node 24 ou mais novo (este é o ${process.versions.node}). Rode de novo com o Node 24.`);
const cap = path.join(ROOT, 'node_modules/@capacitor/cli/bin/capacitor');
run(process.execPath, [cap, 'sync', 'android']);
/* dentro do APK não vão: o modo offline do navegador (os arquivos já estão no aparelho) nem as capturas da janela de instalar */
const pub = path.join(ROOT, 'android/app/src/main/assets/public');
for (const f of ['sw.js', 'screens', 'manifest.webmanifest', 'icons/store-1024.png', 'icons/maskable-192.png', 'icons/maskable-512.png', 'icons/icon-512.png']) fs.rmSync(path.join(pub, f), { recursive: true, force: true });
const idx = path.join(pub, 'index.html');
fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace(/<link rel="manifest"[^>]*>\n?/, '').replace(/ data-sw="[^"]*"/, ''));

if (NO_APK) { console.log('\nProjeto android/ atualizado (sem gerar APK).'); process.exit(0); }

/* 4. APK de teste */
if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT && !fs.existsSync(path.join(ROOT, 'android/local.properties'))) fail('defina ANDROID_HOME com a pasta do Android SDK.');
const [a, b, c] = String(cfg.version).split('.').map(x => parseInt(x, 10) || 0);
const code = a * 10000 + b * 100 + c;
const gradlew = path.join(ROOT, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(gradlew, ['--no-daemon', '-q', 'assembleDebug', `-PecVersionName=${cfg.version}`, `-PecVersionCode=${code}`], path.join(ROOT, 'android'));
const apk = path.join(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk');
if (!fs.existsSync(apk)) fail('o Gradle terminou, mas o APK não apareceu em ' + path.relative(ROOT, apk));
const out = path.join(ROOT, 'dist', 'Emporio-Cafe-app-android-teste.apk');
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.copyFileSync(apk, out);
console.log(`\nAPK de teste: ${path.relative(ROOT, out)}  (${Math.round(fs.statSync(out).size / 1024)} KB, versão ${cfg.version}, código ${code})`);
console.log('É um APK de teste (assinado com a chave de teste desta máquina): serve para instalar e mostrar, não para publicar na loja.');
