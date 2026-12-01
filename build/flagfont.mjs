// build/flagfont.mjs — the site's flags as a font anyone can install: Pelmeniboiler Flags.
//
//   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/flagfont.mjs     (after build/flags.mjs)
//
// Each flag in styles/flags/ is drawn black on white, 720 high, and traced: its black is the glyph, its white
// is the paper, as on the site in a light theme. One colour, so it follows the text colour wherever it's typed.
// The tracing is our own (along the pixels' edges, then straightened to within half a pixel), so no tracer
// needs installing. build/flagfont.py then makes the font: a flag emoji (two Regional Indicators, 🇫🇷, or the
// black flag and its code in tag letters, 🏴 g b e n g) becomes its flag, by a ligature.
// Writes styles/fonts/PelmeniboilerFlags.otf and .woff2, and styles/fonts/PelmeniboilerFlags-LICENSE.txt.
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIR = path.join(ROOT, 'styles', 'flags');
const H = 720;   // pixels high: a flag's detail, at a font's sizes, to well under a pixel
const keys = JSON.parse(await fs.readFile(path.join(DIR, 'index.json'), 'utf8'));
const ONLY = process.env.FLAGS_ONLY ? new Set(process.env.FLAGS_ONLY.split(',')) : null;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
const out = {};
for (const key of keys) {
    if (ONLY && !ONLY.has(key)) continue;
    const svg = await fs.readFile(path.join(DIR, `${key}.svg`), 'utf8');
    out[key] = await page.evaluate(async ({ svg, H }) => {
        const vb = (svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) || [0, 640, 480]).slice(1).map(Number);
        const W = Math.round(H * vb[0] / vb[1]);
        const src = svg.replace(/var\(--flag-dark\)/g, '#000').replace(/var\(--flag-light\)/g, '#fff').replace(/var\(--text-color\)/g, '#000')
            .replace('<svg ', `<svg width="${W}" height="${H}" `);
        const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src); await im.decode();
        const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
        g.drawImage(im, 0, 0, W, H);
        const d = g.getImageData(0, 0, W, H).data;
        // Dark: black enough and opaque enough (what isn't drawn is paper).
        const dark = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) dark[i] = d[i * 4 + 3] > 127 && (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) < 3 * 128 ? 1 : 0;
        const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? dark[y * W + x] : 0);
        // The boundary between dark and light, as edges between pixel corners, each with the dark on its right:
        // outlines go one way round, holes the other.
        const V = W + 1, next = new Map();
        const add = (x0, y0, x1, y1) => { const k = y0 * V + x0; const e = y1 * V + x1; const l = next.get(k); if (l) l.push(e); else next.set(k, [e]); };
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (!dark[y * W + x]) continue;
            if (!at(x, y - 1)) add(x, y, x + 1, y);
            if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
            if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
            if (!at(x - 1, y)) add(x, y + 1, x, y);
        }
        const loops = [];
        for (const [start] of next) {
            while (next.has(start)) {
                const pts = []; let k = start, prev = null;
                for (;;) {
                    const l = next.get(k); if (!l) break;
                    // Where two dark pixels touch at a corner, turn so each stays its own shape.
                    let i = 0;
                    if (l.length > 1 && prev !== null) {
                        const [px, py] = [prev % V, Math.floor(prev / V)], [x, y] = [k % V, Math.floor(k / V)];
                        const dx = x - px, dy = y - py;
                        i = l.findIndex((e) => { const ex = e % V - x, ey = Math.floor(e / V) - y; return ex === -dy && ey === dx; });   // a right turn
                        if (i < 0) i = 0;
                    }
                    const e = l.splice(i, 1)[0]; if (!l.length) next.delete(k);
                    pts.push(k % V, Math.floor(k / V)); prev = k; k = e;
                    if (k === start) break;
                }
                if (pts.length >= 6) loops.push(pts);
            }
        }
        // Straightened: corners only, then any point within half a pixel of the line past it dropped.
        const simplify = (p) => {
            const n = p.length / 2, P = []; for (let i = 0; i < n; i++) P.push([p[2 * i], p[2 * i + 1]]);
            const keep = new Uint8Array(n);
            const dp = (a, b) => {
                const [ax, ay] = P[a], [bx, by] = P[b % n]; let far = -1, fd = 0.5;
                const len = Math.hypot(bx - ax, by - ay) || 1;
                for (let i = a + 1; i < b; i++) { const [x, y] = P[i]; const dd = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len; if (dd > fd) { fd = dd; far = i; } }
                if (far >= 0) { keep[far] = 1; dp(a, far); dp(far, b); }
            };
            // Split at the point farthest from the first, so the closed loop has two fixed ends.
            let f = 0, fd = -1; for (let i = 1; i < n; i++) { const dd = Math.hypot(P[i][0] - P[0][0], P[i][1] - P[0][1]); if (dd > fd) { fd = dd; f = i; } }
            keep[0] = keep[f] = 1; dp(0, f); dp(f, n);
            const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(P[i][0], P[i][1]);
            return o;
        };
        return { w: W, h: H, loops: loops.map(simplify).filter((l) => l.length >= 6) };
    }, { svg, H });
}
await browser.close();
const tmp = path.join(os.tmpdir(), 'flagfont-traced.json');
await fs.writeFile(tmp, JSON.stringify(out));
console.log(`${Object.keys(out).length} flags traced`);
const r = spawnSync('python3', [path.join(ROOT, 'build', 'flagfont.py'), tmp], { stdio: 'inherit' });
process.exit(r.status ?? 1);
