// build/metrics/serve.mjs — serve a folder as GitHub Pages does, for measuring: text and TrueType and
// OpenType fonts gzipped (HTML, CSS, scripts, JSON, SVG, XML, .ttf, .otf), WOFF2 and images as they
// are, a folder's index.html,
// 404.html for what isn't there.
//
//   node build/metrics/serve.mjs <folder> <port>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [root, port] = [path.resolve(process.argv[2]), Number(process.argv[3] || 8790)];
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
    '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json',
};
const GZIP = /\.(html|css|js|mjs|json|svg|xml|txt|webmanifest|ttf|otf)$/;

http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { /* not there */ }
    let status = 200;
    if (!fs.existsSync(file)) { status = 404; file = path.join(root, '404.html'); }
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    let body = fs.readFileSync(file);
    const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'max-age=600' };
    if (GZIP.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { body = zlib.gzipSync(body); headers['Content-Encoding'] = 'gzip'; }
    res.writeHead(status, headers).end(body);
}).listen(port);
