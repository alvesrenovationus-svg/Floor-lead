#!/usr/bin/env node
/* Servidor local simples para abrir o aplicativo no computador: node tools/serve.mjs [porta] [pasta]
   Abra http://localhost:8080 no navegador. (Para instalar no celular o app precisa estar em um endereço https.) */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = +process.argv[2] || 8080;
const dir = path.resolve(ROOT, process.argv[3] || 'www');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2', bin: 'application/octet-stream', ico: 'image/x-icon' };

export function handler(base) {
  return (req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400).end(); return; }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(base, p);
    if (!file.startsWith(base + path.sep) && file !== base) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('não encontrado'); return; }
      const ext = path.extname(file).slice(1).toLowerCase();
      res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': /sw\.js$|index\.html$|webmanifest$/.test(file) ? 'no-cache' : 'public, max-age=600' }).end(buf);
    });
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  http.createServer(handler(dir)).listen(port, () => console.log(`Empório Café app em http://localhost:${port}  (pasta ${path.relative(ROOT, dir) || '.'})`));
}
