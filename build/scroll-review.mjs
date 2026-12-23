// A review of filled shapes (build/english-scroll.mjs), for making the scroll better a step at a time.
//
//   npm run scroll:review            fills a few awkward shapes, draws them on a sheet, says what is wrong and where
//   npm run scroll:review -- --keep  the same, and makes this the score to beat (test/scroll-review.json)
//
// A rule is something the eye found wrong once. What it can't measure is whether the sheet is good: look at it too.
//   border   a leaf or stem over the border
//   hidden   a leaf's round tip under another: tips are always whole
//   through  a leaf that comes out on the other side of what it springs from
//   loose    a leaf that springs from nothing
//   kink     a stem that turns sharply
//   bare     the widest empty place, to a full scroll's radius
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { englishScroll, inside, edgeDistance } from './english-scroll.mjs';

const { hypot, max, min, abs, floor, cos, sin, PI } = Math;
const round = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * cos((i / n) * 2 * PI), y + r * sin((i / n) * 2 * PI)]);
export const SHAPES = {
  panel: [[[0, 0], [800, 0], [800, 600], [0, 600]], { size: 105 }],
  wedge: [[[0, 0], [900, 120], [380, 800]], { size: 120 }],
  ring: [[round(400, 400, 390, 80), round(400, 400, 150, 50)], { size: 80 }],
  star: [Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 210 : 480, a = (i * PI) / 5 - PI / 2; return [500 + r * cos(a), 500 + r * sin(a)]; }), { size: 90 }],
  lockplate: [[[0, 150], [90, 60], [330, 40], [420, 90], [640, 100], [900, 60], [1080, 10], [1100, 60], [960, 170], [900, 300], [700, 330], [560, 280], [420, 330], [250, 310], [120, 260]], { size: 62 }],
};

export function review({ strokes, plan }) {
  const { rings, edges, size, box } = plan, faults = { border: 0, hidden: 0, through: 0, loose: 0, kink: 0, bare: 0 }, notes = [];
  const add = (kind, [x, y]) => { faults[kind]++; notes.push(`${kind} at ${x.toPrecision(4)}, ${y.toPrecision(4)}`); };
  const cell = size * 0.3, grid = new Map(), key = (x, y) => floor((x - box.x0) / cell) * 1e6 + floor((y - box.y0) / cell);
  const depth = new Map(strokes.map((s, i) => [s.id, i])), byId = new Map(strokes.map(s => [s.id, s]));
  strokes.forEach(s => s.st.spine.forEach(([x, y], i) => { const k = key(x, y), d = [x, y, s.st.w[i], s, i]; if (grid.has(k)) grid.get(k).push(d); else grid.set(k, [d]); }));
  const near = (x, y, n = 1) => { const out = []; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) out.push(...(grid.get(key(x + i * cell, y + j * cell)) ?? [])); return out; };
  for (const s of strokes) {
    const { spine, w, left } = s.st, tip = spine.at(-1);
    if (spine.some(([x, y], i) => !inside(rings, x, y) || edgeDistance(edges, x, y) < w[i])) add('border', tip);
    if (s.kind === 'stem') {
      for (let i = 2; i < spine.length; i++) {
        const [a, b] = [left[i - 1], left[i]];
        if (abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])) > 0.35) { add('kink', spine[i]); break; }
      }
      continue;
    }
    if (near(...tip).some(([x, y, r, o]) => depth.get(o.id) > depth.get(s.id) && hypot(x - tip[0], y - tip[1]) < r + w.at(-1) * 0.98)) add('hidden', tip);
    const from = byId.get(s.parent).st, root = spine[0];
    if (!from.spine.some(([x, y], i) => hypot(x - root[0], y - root[1]) < from.w[i] + size * 0.02)) add('loose', root);
    // Through: the leaf's back, seen past the far side of its parent, where the parent runs beside it.
    let at = 0; from.spine.forEach((p, i) => { if (hypot(p[0] - root[0], p[1] - root[1]) < hypot(from.spine[at][0] - root[0], from.spine[at][1] - root[1])) at = i; });
    const mid = spine[24], n = from.left[at], which = Math.sign((mid[0] - from.spine[at][0]) * n[0] + (mid[1] - from.spine[at][1]) * n[1]);
    const out = spine.some((p, i) => i > 3 && i < 40 && from.spine.some((q, j) => {
      if (abs(j - at) > from.spine.length / 4) return false;
      const dx = p[0] - q[0], dy = p[1] - q[1], [nx, ny] = from.left[j];
      return abs(dx * ny - dy * nx) < from.w[j] * 0.25 && hypot(dx, dy) < w[i] + from.w[j] && (dx * nx + dy * ny) * which - w[i] < -from.w[j] - size * 0.012;
    }));
    if (out) add('through', root);
  }
  for (let i = 0; i < 90; i++) for (let j = 0; j < 90; j++) {
    const x = box.x0 + ((box.x1 - box.x0) * (i + 0.5)) / 90, y = box.y0 + ((box.y1 - box.y0) * (j + 0.5)) / 90;
    if (!inside(rings, x, y)) continue;
    let r = edgeDistance(edges, x, y);
    if (r / size <= faults.bare) continue;
    for (const d of near(x, y, 2)) r = min(r, hypot(d[0] - x, d[1] - y) - d[2]);
    faults.bare = max(faults.bare, r / size);
  }
  return { faults, notes };
}

export function reviewAll() {
  const total = { border: 0, hidden: 0, through: 0, loose: 0, kink: 0, bare: 0, covered: 1 }, notes = [], pictures = {};
  for (const [name, [shape, options]] of Object.entries(SHAPES)) {
    const out = englishScroll(shape, options), r = review(out);
    for (const k of Object.keys(r.faults)) total[k] = k === 'bare' ? max(total.bare, +r.faults.bare.toFixed(3)) : total[k] + r.faults[k];
    total.covered = min(total.covered, +out.stats.covered.toFixed(3));
    notes.push(...r.notes.map(n => `${name}: ${n}`));
    pictures[name] = out.svg;
  }
  return { total, notes, pictures };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { total, notes, pictures } = reviewAll(), kept = new URL('../test/scroll-review.json', import.meta.url);
  console.log(total, '\nto beat:', JSON.parse(readFileSync(kept, 'utf8')));
  for (const n of notes.slice(0, 20)) console.log(' ', n);
  if (process.argv.includes('--keep')) writeFileSync(kept, JSON.stringify(total, null, 2) + '\n');
  const { chromium } = (await import('node:module')).createRequire('/opt/')('playwright');
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 2 });
  await page.setContent('<style>body{margin:0;background:#fff}svg{height:auto;margin:8px}</style>' + Object.values(pictures).map((s, i) => s.replace(/width="[^"]+" height="[^"]+"/, `width="${[640, 480, 480, 480, 960][i]}"`)).join(''));
  const file = fileURLToPath(new URL('../.cache/scroll-review.png', import.meta.url));
  mkdirSync(fileURLToPath(new URL('../.cache/', import.meta.url)), { recursive: true });
  await page.screenshot({ path: file, fullPage: true });
  await browser.close();
  console.log('drawn in .cache/scroll-review.png');
}
