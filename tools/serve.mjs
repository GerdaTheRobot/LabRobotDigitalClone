// Tiny static server for web/. Usage: node tools/serve.mjs [port]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
export function serve(port = 0) {
  const s = http.createServer((q, r) => {
    const p = path.normalize(path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname))); const f = p.endsWith(path.sep) ? p + 'index.html' : p;
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('Not found'); }
    const size = fs.statSync(f).size, h = { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache' }, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
    if (m) { const a = +m[1], b = m[2] ? +m[2] : size - 1; r.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 }); return fs.createReadStream(f, { start: a, end: b }).pipe(r); }
    r.writeHead(200, { ...h, 'content-length': size }); fs.createReadStream(f).pipe(r);
  });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok({ server: s, port: s.address().port, url: `http://127.0.0.1:${s.address().port}/` })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const { url } = await serve(+process.argv[2] || 8080); console.log(`Digital twin at ${url}`); }
