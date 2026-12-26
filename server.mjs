#!/usr/bin/env node
/**
 * 零依赖本地静态服务器：`npm start` 先构建 dist/ 再预览 → http://127.0.0.1:4173/
 * 仅托管发布产物 dist/（运行时 + 数据），GitHub Pages 使用同一构建结果。
 */
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.SITE_ROOT ? path.resolve(PROJECT_ROOT, process.env.SITE_ROOT) : path.join(PROJECT_ROOT, 'dist');
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '127.0.0.1';

if (!existsSync(path.join(ROOT, 'index.html'))) {
  console.error('未找到站点构建 dist/index.html，请先运行 npm run build:site（或 npm start）。');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gz': 'application/gzip',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const target = path.resolve(ROOT, `.${pathname}`);
    if (target !== ROOT && !target.startsWith(ROOT + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('403 Forbidden');
      return;
    }
    let info = await stat(target);
    if (info.isDirectory()) {
      const indexFile = path.join(target, 'index.html');
      info = await stat(indexFile);
      return sendFile(indexFile);
    }
    return sendFile(target);

    async function sendFile(file) {
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'content-length': body.length,
        'cache-control': 'no-store',
      });
      res.end(body);
    }
  } catch (error) {
    const status = error?.code === 'ENOENT' ? 404 : 500;
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(status === 404 ? '404 Not Found' : `500 ${error?.message ?? 'Server Error'}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`鲨戈尔演算台 · 本地预览：http://${HOST}:${PORT}/`);
});
