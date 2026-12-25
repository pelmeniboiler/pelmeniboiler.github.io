// A review of filled shapes (build/english-scroll.mjs), for making the scroll better a step at a time.
//
//   npm run scroll:review            fills a few awkward shapes, draws them on a sheet, says what is wrong and where
//   npm run scroll:review -- --keep  the same, and makes this the score to beat (test/scroll-review.json)
//
// A rule is something the eye found wrong once. What it can't measure is whether the sheet is good: look at it too.
//   border   a form over the border, or cut off by it
//   over     a form lying on another
//   band     a form lying on a border that ought to have made way for it
//   loose    a form that springs from nothing
//   same     a scroll that coils the way its parent does, not the other
//   kink     a stem that turns sharply where it parts from the back
//   bent     a scroll's line that slackens or flattens on its way in: a growth spiral only ever tightens (one let out to
//            follow the outline, or eased to a shape drawn by hand or drawn out, may a little)
//   small    a form too small for the tool's detail
//   bare     the widest empty place, to a full scroll's radius
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { englishScroll, bands, edgeDistance, deformed, TRUE } from './english-scroll.mjs';

const { hypot, max, min, abs, floor, cos, sin, PI } = Math;
const round = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * cos((i / n) * 2 * PI), y + r * sin((i / n) * 2 * PI)]);
export const SHAPES = {
  panel: [[[0, 0], [800, 0], [800, 600], [0, 600]], { size: 105 }],
  wedge: [[[0, 0], [900, 120], [380, 800]], { size: 120 }],
  ring: [[round(400, 400, 390, 80), round(400, 400, 150, 50)], { size: 80 }],
  star: [Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 210 : 480, a = (i * PI) / 5 - PI / 2; return [500 + r * cos(a), 500 + r * sin(a)]; }), { size: 90 }],
  lockplate: [[[0, 150], [90, 60], [330, 40], [420, 90], [640, 100], [900, 60], [1080, 10], [1100, 60], [960, 170], [900, 300], [700, 330], [560, 280], [420, 330], [250, 310], [120, 260]], { size: 62 }],
};

export function review({ forms, plan }) {
  const { rings, edges, size, box, gap, margin, detail } = plan, faults = { border: 0, over: 0, band: 0, loose: 0, same: 0, kink: 0, bent: 0, small: 0, bare: 0 }, notes = [], rails = (plan.lace?.lines ?? []).flatMap(l => l.slice(1).map((b, i) => { const a = l[i], len = hypot(b[0] - a[0], b[1] - a[1]) || 1e-9; return { ax: a[0], ay: a[1], bx: b[0], by: b[1], ux: (b[0] - a[0]) / len, uy: (b[1] - a[1]) / len, len }; }));
  const plots = (plan.lace?.plots ?? []).map(ring => ({ ring, has: bands([ring]), box: ring.reduce(([a, b, c, d], [x, y]) => [min(a, x), min(b, y), max(c, x), max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]) }));
  let now = null, barest = null;
  const add = (kind, [x, y]) => { faults[kind]++; notes.push(`${kind} ${now?.kind ?? ''} at ${x.toPrecision(4)}, ${y.toPrecision(4)}`); };
  const cell = size * 0.3, grid = new Map(), key = (x, y) => floor((x - box.x0) / cell) * 1e6 + floor((y - box.y0) / cell);
  for (const f of forms) f.body.forEach(([x, y], i, all) => { // points close enough together to feel a side between
    const [u, v] = all[(i + 1) % all.length], n = max(1, Math.ceil(hypot(u - x, v - y) / (size * 0.05)));
    for (let k = 0; k < n; k++) { const p = [x + ((u - x) * k) / n, y + ((v - y) * k) / n, f], at = key(p[0], p[1]); if (grid.has(at)) grid.get(at).push(p); else grid.set(at, [p]); }
  });
  const near = (x, y, n = 1) => { const out = []; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) out.push(...(grid.get(key(x + i * cell, y + j * cell)) ?? [])); return out; };
  const boxes = new Map(forms.map(f => [f, f.body.reduce(([a, b, c, d], [x, y]) => [min(a, x), min(b, y), max(c, x), max(d, y)], [Infinity, Infinity, -Infinity, -Infinity])]));
  // Nor may one stretch of a border lie on another, as in an arm too thin for one down each side.
  const beds = (plan.lace?.beds ?? []).map(b => { const c = [0, 1].map(o => b.ring.reduce((a, p) => a + p[o], 0) / b.ring.length); return { ...b, at: c, has: bands([b.ring]), few: b.ring.map(p => p.map((v, o) => c[o] + (v - c[o]) * 0.75)) }; });
  beds.forEach((a, i) => { if (beds.some((b, j) => i !== j && !(a.run && a.run === b.run) && a.few.some(p => b.has(...p)))) { faults.band++; notes.push(`border on border at ${a.at.map(v => v.toFixed(1)).join(', ')}`); } });
  const free = bands(rings), into = new Map(forms.map(f => [f, bands([f.body])]));
  const within = (f, x, y) => { const [a, b, c, d] = boxes.get(f); return x > a && x < c && y > b && y < d && into.get(f)(x, y); };
  for (const f of forms) {
    now = f;
    const [x0, y0, x1, y1] = boxes.get(f), by = forms.filter(o => { const [a, b, c, d] = boxes.get(o); return o !== f && a < x1 && c > x0 && b < y1 && d > y0; });
    const [x, y, ux, uy] = f.foot;
    if (f.body.some(p => !free(...p) || edgeDistance(edges, ...p) < gap * 0.4)) add('border', f.body.find(p => !free(...p) || edgeDistance(edges, ...p) < gap * 0.4));
    // A foot may graze the back it leaves; past that, nothing of one form lies in another.
    // Well in from the edge of the ground the border has: a point may graze that.
    const on = f.body.find(p => plots.some(({ ring, box: [a, b, c, d], has }) => p[0] > a && p[0] < c && p[1] > b && p[1] < d && has(...p) && ring.every(([u, v], i) => { const [q, r] = ring[(i + 1) % ring.length], k = max(0, min(1, ((p[0] - u) * (q - u) + (p[1] - v) * (r - v)) / ((q - u) ** 2 + (r - v) ** 2 || 1))); return hypot(p[0] - u - (q - u) * k, p[1] - v - (r - v) * k) > gap * 0.6; })));
    if (on) add('band', on);
    const lies = f.body.find(([a, b]) => hypot(a - x, b - y) > size * 0.15 && by.some(o => within(o, a, b) && near(a, b).every(([u, v, w]) => w !== o || hypot(u - a, v - b) > gap * 0.3)));
    if (lies) add('over', lies);
    if (f.eye || f.alone || (plan.axis && !f.parent && abs((x - plan.axis.c[0]) * sin(plan.axis.angle) - (y - plan.axis.c[1]) * cos(plan.axis.angle)) < size * 0.12)) ; else if (f.parent ? !near(x, y).some(([u, v, o]) => o === f.parent && hypot(u - x, v - y) < size * (o.alone ? 0.3 : 0.12)) : min(edgeDistance(edges, x, y), rails.length ? edgeDistance(rails, x, y) : Infinity) > max(margin * 1.5, size * 0.12)) add('loose', [x, y]);
    if (f.kind === 'scroll') {
      if (f.parent && f.parent.dir === f.dir) add('same', [x, y]);
      const [p, q] = f.line, turn = abs(Math.atan2(ux * (q[1] - p[1]) - uy * (q[0] - p[0]), ux * (q[0] - p[0]) + uy * (q[1] - p[1])));
      if (turn > 0.15) add('kink', [x, y]);
      if (deformed(f) > TRUE * 1.1) add('bent', [x, y]);
      // The bend at each point, by the circle through it and its neighbours.
      const some = f.line.filter((_, i) => i % 7 === 0), bend = [];
      for (let i = 1; i < some.length - 1; i++) { const [a, b, c] = [some[i - 1], some[i], some[i + 1]]; bend.push(abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / (hypot(b[0] - a[0], b[1] - a[1]) * hypot(c[0] - b[0], c[1] - b[1]) * hypot(c[0] - a[0], c[1] - a[1]))); }
      if (bend.some((k, i) => i && k < bend[i - 1] * (f.eye ? 0.6 : f.eased ? 0.45 : (plan.axis ?? plan.turns)?.off > 0.002 || plan.turns?.frame.some((v, i) => abs(v - [1, 0, 0, 1][i]) > 1e-6) ? 0.45 : 0.97))) add('bent', [x, y]);
      if (f.r < detail * 12.9) add('small', [x, y]);
    } else if (!f.alone && max(...f.lines.map(l => hypot(l.at(-1)[0] - x, l.at(-1)[1] - y))) < detail * 5) add('small', [x, y]);
  }
  for (let i = 0; i < 90; i++) for (let j = 0; j < 90; j++) {
    const x = box.x0 + ((box.x1 - box.x0) * (i + 0.5)) / 90, y = box.y0 + ((box.y1 - box.y0) * (j + 0.5)) / 90;
    if (!free(x, y)) continue;
    let r = min(edgeDistance(edges, x, y), cell * 2);
    if (r / size <= faults.bare) continue;
    for (const d of near(x, y, 2)) r = min(r, hypot(d[0] - x, d[1] - y));
    for (const { ring, has } of plots) { if (has(x, y)) r = 0; for (const p of ring) r = min(r, hypot(p[0] - x, p[1] - y)); }
    if (r / size > faults.bare && !forms.some(f => within(f, x, y))) { faults.bare = r / size; barest = [x, y]; }
  }
  return { faults, notes, barest };
}

export function reviewAll() {
  const total = { border: 0, over: 0, band: 0, loose: 0, same: 0, kink: 0, bent: 0, small: 0, bare: 0, covered: 1 }, notes = [], pictures = {};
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
