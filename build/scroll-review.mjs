#!/usr/bin/env node
// Is the scroll any good, and can it be better? The review of build/scroll-anatomy.mjs.
//
//   npm run scroll:review                 draw the scroll every way it is used, measure the faults, write a sheet of them
//   npm run scroll:review -- --improve 60 then try other proportions for 60 seconds, and keep them only if they are better
//   npm run scroll:review -- --keep       take today's score as the one to beat (test/scroll-anatomy.test.mjs holds it)
//
// The rules are what real work has in common: Alfano's construction sheet, a Nimschke revolver, a large English scroll,
// a German frame, and Giancarli's friezes (about 1625).
//
//   bend     a far edge swells one way from stem to coil; a near edge hollows, then rolls into its lobe, and turns back
//            only that once; a vein never does. Counted in degrees turned the wrong way
//   corner   no edge turns sharply but at a point of black: a white tip is always round
//   round    the first lobe's radius, against the scroll's: 0.11 to 0.12 on Nimschke's leaves, 0.07 to 0.13 on the
//            English one's lobes and curls, 0.09 on the sheet's tail
//   crossed  a cut's two edges keep their sides, and a thorn's
//   cut off  a leaf is one piece of white with the stem: patches shut in by black, and flecks in the black
//   sliver   white too narrow to cut or to see, but for the point where a cut's foot leaves the stem
//   uneven   a curve whose bend jumps, even if it bends the right way
//   veins    every leaf has its veins at the root, and its second lobe has them along the coil
//   broken   the line and every cut are one piece of black
//   stub     a stroke too short to be a vein
//   sample   with .cache/scroll-samples.json, a list of {file, x, y, radius, angle}: how much of a real scroll's ink is
//            missed, and of this one's is stray. The samples are other people's, and stay out of the repository
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { engraveScroll, lineRadius, SHAPE, DEG } from './scroll-anatomy.mjs';

const { min, max, hypot, atan2, cos, sin, round, sqrt } = Math;
const file = name => new URL(name, import.meta.url);
const pos = (t, r) => [r * cos(t * DEG), r * sin(t * DEG)];
// The ways a scroll is used: with its whole tail, short, and plain for small sizes.
export const WAYS = [{ name: 'whole', start: -125, tail: -125 }, { name: 'short', start: -60, tail: -90 }, { name: 'round', start: -15, tail: -60 }, { name: 'plain', start: -125, tail: -125, detail: 0.5 }];

const evenly = (line, step) => { // the same line in equal steps
  const out = [line[0]]; let left = step;
  for (let i = 1; i < line.length; i++) {
    let [a, b] = [line[i - 1], line[i]], d = hypot(b[0] - a[0], b[1] - a[1]);
    while (d >= left && d > 0) { a = [a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d]; out.push(a); d -= left; left = step; }
    left -= d;
  }
  return out;
};
const STEP = 0.012;
const turns = line => {
  const p = evenly(line, STEP), out = [];
  for (let i = 1; i < p.length - 1; i++) {
    const [ax, ay] = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]], [bx, by] = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]];
    out.push(atan2(ax * by - ay * bx, ax * bx + ay * by) / DEG);
  }
  return out;
};
// The stretches that bend one way, in degrees; what is under 1.5 is drawing, not shape.
export const bends = line => turns(line).reduce((a, d) => { if (a.length && a.at(-1) * d >= 0) a[a.length - 1] += d; else a.push(d); return a; }, [])
  .filter(d => Math.abs(d) > 1.5).reduce((a, d) => { if (a.length && a.at(-1) * d > 0) a[a.length - 1] += d; else a.push(d); return a; }, []);
// Degrees beyond the allowed number of changes: the least that must go for the rest to be within it.
const wrong = (line, changes) => {
  let b = bends(line), sum = 0;
  while (b.length > changes + 1) {
    const i = b.reduce((m, d, j) => (Math.abs(d) < Math.abs(b[m]) ? j : m), 0);
    sum += Math.abs(b[i]); b.splice(i, 1);
    b = b.reduce((a, d) => { if (a.length && a.at(-1) * d > 0) a[a.length - 1] += d; else a.push(d); return a; }, []);
  }
  return sum;
};
const lobeRadius = line => { // of the round after the last change of bend, or of its tightest third
  const t = turns(line); let i = t.length - 1;
  while (i > 0 && t[i] * t[i - 1] >= 0) i--;
  const run = t.slice(i), all = Math.abs(run.reduce((a, b) => a + b, 0));
  return all < 20 ? 0 : (run.length * STEP) / (all * DEG);
};

// How far an edge is over another that should stay on its far side, all the way down.
const crossing = (a, b, room) => {
  const at = (p, u) => { for (let j = 1; j < p.length; j++) if (p[j][1] >= u) return p[j - 1][0] + ((p[j][0] - p[j - 1][0]) * (u - p[j - 1][1])) / (p[j][1] - p[j - 1][1] || 1); return p.at(-1)[0]; };
  let over = 0;
  for (let u = max(a[0][1], b[0][1]) + 0.03; u < 0.99; u += 0.02) over += max(0, at(a, u) - at(b, u) + room) / 4;
  return over;
};

const ribbon = c => { const l = [], r = []; c.forEach(([x, y, w], i) => { const a = c[max(0, i - 1)], b = c[min(c.length - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1; l.push([x - ((b[1] - a[1]) / d) * w, y + ((b[0] - a[0]) / d) * w]); r.push([x + ((b[1] - a[1]) / d) * w, y - ((b[0] - a[0]) / d) * w]); }); return l.concat(r.reverse()); };
const path = q => `M${q.map(p => `${p[0].toFixed(4)} ${p[1].toFixed(4)}`).join('L')}Z`;
// Each shape is its own path: two wound opposite ways in one would take each other out where they overlap.
export const drawing = s => [ribbon(s.centre), ...s.ink, ...s.hair].map(q => `<path d="${path(q)}"/>`).join('');
const SIZE = 220; // pixels to the circle's radius
async function raster(inner, box) {
  const [x, y, w, h] = box, W = round(w * SIZE), H = round(h * SIZE);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x} ${y} ${w} ${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>${inner}</svg>`;
  return { W, H, data: await sharp(Buffer.from(svg)).greyscale().raw().toBuffer() };
}

export async function review(shape = SHAPE, { ways = WAYS, samples = [], quick = false } = {}) {
  const faults = { bend: 0, corner: 0, round: 0, crossed: 0, 'cut off': 0, sliver: 0, stub: 0, uneven: 0, veins: 0, broken: 0 }, notes = [], drawn = [];
  const add = (kind, much, where) => { faults[kind] += much; if (much > 0.05) notes.push(`${kind} ${much.toFixed(1)}: ${where}`); };
  await Promise.all(ways.map(async way => {
    const s = engraveScroll({ ...way, pos, shape });
    drawn.push([way, s]);
    s.plan.cuts.forEach((c, i) => {
      const name = `${way.name}, cut ${i + 1} of ${s.plan.cuts.length}`, last = i === s.plan.cuts.length - 1;
      add('bend', wrong(c.far, c.neck === shape.necks[0] ? 2 : 0) / 10, `${name}, far edge`); // the tail one's is not a leaf's, but the hook round the ball
      add('bend', wrong(c.near, 1) / 10, `${name}, near edge`);
      for (const [side, line] of [['far', c.far], ['near', c.near]]) { const t = turns(line); add('uneven', t.slice(1).reduce((a, d, j) => a + max(0, Math.abs(d - t[j]) - 2.5), 0) / 40, `${name}, ${side} edge`); add('corner', max(0, max(...turns(line).map(Math.abs)) - 16) / 4, `${name}, ${side} edge`); }
      if (!last) add('crossed', crossing(c.far.t, c.near.t, 0.3), name);
      if (!last) { const r = lobeRadius(c.near); add('round', r < 0.055 ? (0.055 - r) * 40 : r > 0.14 ? (r - 0.14) * 40 : 0, `${name}, lobe of ${r.toFixed(3)}`); }
    });
    s.veins.forEach((v, i) => {
      add('bend', wrong(v, 0) / 20, `${way.name}, vein ${i + 1}`);
      let long = 0; for (let j = 1; j < v.length; j++) long += hypot(v[j][0] - v[j - 1][0], v[j][1] - v[j - 1][1]);
      add('stub', max(0, 0.1 - long) * 10, `${way.name}, vein ${i + 1}`);
    });
    s.plan.leaves.forEach((leaf, i) => {
      const thorn = `${way.name}, thorn ${i + 1}`;
      add('bend', (wrong(leaf.lobe, 0) + wrong(leaf.under, 1)) / 10, thorn);
      add('crossed', crossing(leaf.lobe.t.slice().reverse(), leaf.under.t, 0), thorn);
      const of = s.veins.filter(v => v.leaf === i), lobe = of.filter(v => v.lobe).length, root = of.length - lobe, least = way.detail ? 2 : 3;
      add('veins', (max(0, least - lobe) + max(0, least - root)) * 0.5, `${way.name}, leaf ${i + 1} has ${root} at its root and ${lobe} in its lobe`);
    });
    // White, on the page.
    const xs = s.body.map(p => p[0]), ys = s.body.map(p => p[1]), m = 0.06, box = [min(...xs) - m, min(...ys) - m, max(...xs) - min(...xs) + 2 * m, max(...ys) - min(...ys) + 2 * m];
    const [ink, bones, body] = await Promise.all([raster(drawing(s), box), raster(drawing({ ...s, hair: [] }), box), raster(`<path d="${path(s.body)}"/>`, box)]), { W, H } = ink;
    const white = new Uint8Array(W * H).map((_, i) => (body.data[i] < 128 && ink.data[i] > 127 ? 1 : 0));
    const pieces = of => { // the connected pieces of it, largest first: [size, where]
      const seen = new Uint8Array(W * H), out = [];
      for (let i = 0; i < W * H; i++) if (of[i] && !seen[i]) {
        const stack = [i]; let n = 0; seen[i] = 1;
        while (stack.length) { const j = stack.pop(); n++; for (const k of [j - 1, j + 1, j - W, j + W]) if (of[k] && !seen[k]) { seen[k] = 1; stack.push(k); } }
        out.push([n, i]);
      }
      return out.sort((a, b) => b[0] - a[0]);
    };
    const patches = pieces(white), blacks = pieces(new Uint8Array(W * H).map((_, i) => (bones.data[i] < 128 ? 1 : 0))).filter(b => b[0] > 60);
    add('broken', (blacks.length - 1) * 2, `${way.name}, in ${blacks.length} pieces`);
    for (const [n, i] of patches.slice(1)) add('cut off', 0.3 + n / 400, `${way.name}, a patch of ${n} px at ${(box[0] + (i % W) / SIZE).toFixed(2)}, ${(box[1] + ((i / W) | 0) / SIZE).toFixed(2)}`);
    if (quick) return;
    // Slivers: white that a disc of the least width does not reach.
    const R = 1.6, near = (from, r) => { const out = new Uint8Array(W * H), n = Math.ceil(r); for (let y = n; y < H - n; y++) for (let x = n; x < W - n; x++) { let hit = 0; for (let v = -n; v <= n && !hit; v++) for (let h = -n; h <= n; h++) if (h * h + v * v <= r * r && from[(y + v) * W + x + h]) { hit = 1; break; } out[y * W + x] = hit; } return out; };
    const black = white.map(v => 1 - v), core = near(black, R).map(v => 1 - v), open = near(core, R + 0.5); let thin = 0, area = 0;
    for (let i = 0; i < W * H; i++) { area += white[i]; if (white[i] && !open[i]) thin++; }
    add('sliver', max(0, (1000 * thin) / area - 4) / 4, `${way.name}, ${((1000 * thin) / area).toFixed(1)} parts in a thousand`);
  }));
  const fit = [];
  for (const { file: f, x, y, radius, angle, name = f } of samples) {
    const real = await sharp(f).greyscale().raw().toBuffer({ resolveWithObject: true }), { width, height } = real.info;
    const s = engraveScroll({ pos: (t, r) => [r * cos((angle - t) * DEG), r * sin((angle - t) * DEG)], start: -125, tail: -100, shape }), N = 200, box = [-1.45, -1.25, 2.9, 3.1];
    const mine = await raster(drawing(s), box), W = round(N * box[2]), H = round(N * box[3]), a = new Uint8Array(W * H), b = new Uint8Array(W * H);
    const at = (px, py) => { const i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j, g = (i, j) => (i < 0 || j < 0 || i >= width || j >= height ? 255 : real.data[j * width + i]); return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const X = box[0] + i / N, Y = box[1] + j / N, r = hypot(X, Y); if (r > 1.05 && !(Y > 0 && r < 1.75)) continue;
      a[j * W + i] = at(x + X * radius, y + Y * radius) < 120 ? 1 : 0;
      b[j * W + i] = mine.data[round((Y - box[1]) * SIZE) * mine.W + round((X - box[0]) * SIZE)] < 128 ? 1 : 0;
    }
    const near = (z, i, j) => { for (let v = -4; v <= 4; v++) for (let h = -4; h <= 4; h++) if (h * h + v * v <= 16 && z[(j + v) * W + i + h]) return 1; return 0; };
    let [ra, rh, ma, mh] = [0, 0, 0, 0];
    for (let j = 5; j < H - 5; j++) for (let i = 5; i < W - 5; i++) { if (a[j * W + i]) { ra++; rh += near(b, i, j); } if (b[j * W + i]) { ma++; mh += near(a, i, j); } }
    fit.push({ name, missed: 100 * (1 - rh / ra), stray: 100 * (1 - mh / ma) });
  }
  const total = Object.values(faults).reduce((a, b) => a + b, 0);
  return { total, faults, notes: notes.sort((a, b) => +b.match(/[\d.]+/)[0] - +a.match(/[\d.]+/)[0]), fit, drawn, score: total + fit.reduce((a, f) => a + (f.missed + f.stray) / 2, 0) };
}

export async function sheet(result, out) { // every way, large, with its faults to be looked at
  const tiles = result.drawn.map(([way, s], i) => { const x = (i % 2) * 4.4, y = (i >> 1) * 4.6; return `<g transform="translate(${x + 1.6} ${y + 2.9})"><text x="-1.4" y="-2.6" font-size=".16" font-family="DejaVu Sans">${way.name}</text>${drawing(s)}</g>`; });
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2200" viewBox="-.2 0 9 9.2"><rect x="-1" width="11" height="10" fill="#fff"/>${tiles.join('')}</svg>`)).png().toFile(out);
}

// The proportions as one list of numbers, with how far each may be tried from where it is.
const EDGES = ['tail', 'second', 'cut', 'eye'];
const knobs = shape => [...EDGES.flatMap(k => ['far', 'near'].flatMap(e => shape[k][e].flatMap((p, i) => (e === 'near' && i === 0 ? [] : [[p, 0, 3], [p, 1, 0.025]])))),
  ...shape.thorn.flatMap(p => [[p, 0, 2], [p, 1, 0.02]]), ...shape.hook.flatMap(p => [[p, 0, 4], [p, 1, 0.008]]), ...shape.bay.slice(0, -1).flatMap(p => [[p, 0, 4], [p, 1, 0.008]]), ...shape.parts.map((_, i) => [shape.parts, i, 0.02])].filter(([p, i]) => !(i === 1 && p[1] === 1));

export async function improve(shape, seconds, options, say = () => {}) {
  let best = structuredClone(shape), was = await review(best, options = { ...options, quick: true, ways: [WAYS[0], WAYS[2]] }), seed = Date.now() >>> 0, tried = 0, kept = 0;
  const home = structuredClone(shape), random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  // Straying from the measured proportions costs, so that a fault is not mended by leaving English scroll behind.
  const stray = s => { const [a, b] = [knobs(s), knobs(home)]; return a.reduce((sum, [p, i, w], j) => sum + ((p[i] - b[j][0][i]) / w) ** 2, 0) * 0.02; };
  let mark = was.score; const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const next = structuredClone(best), all = knobs(next), n = 1 + ((random() * 3) | 0), size = 0.3 + random() * 0.9;
    for (let q = 0; q < n; q++) { const [p, i, w] = all[(random() * all.length) | 0]; p[i] += (random() + random() - 1) * w * size; }
    for (const k of EDGES) next[k].near[0] = next[k].far[0].slice();
    next.bay[next.bay.length - 1] = next.hook.at(-1).slice();
    tried++;
    let r; try { r = await review(next, options); } catch { continue; }
    const s = r.score + stray(next);
    if (s < mark - 1e-3) { best = next; was = r; mark = s; kept++; say(`${mark.toFixed(2)} after ${tried}`); }
  }
  const tidy = v => (Array.isArray(v) ? v.map(tidy) : typeof v === 'number' ? +v.toFixed(3) : v);
  return { shape: Object.fromEntries(Object.entries(best).map(([k, v]) => [k, Array.isArray(v) ? tidy(v) : typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, tidy(b)])) : v])), result: was, tried, kept };
}
const written = v => `{\n${Object.entries(v).map(([k, x]) => `  "${k}": ${Array.isArray(x) || typeof x !== 'object' ? JSON.stringify(x) : `{\n${Object.entries(x).map(([a, b]) => `    "${a}": ${JSON.stringify(b)}`).join(',\n')}\n  }`}`).join(',\n')}\n}\n`.replace(/,(?=[\d[-])/g, ', ');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = n => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? null : process.argv[i + 1] ?? true; };
  const list = file('../.cache/scroll-samples.json'), samples = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : [];
  const best = file('../test/scroll-review.json'), beat = fs.existsSync(best) ? JSON.parse(fs.readFileSync(best, 'utf8')) : null;
  const tell = r => {
    console.log(Object.entries(r.faults).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('   '), `  total ${r.total.toFixed(1)}${beat ? ` (to beat: ${beat.total})` : ''}`);
    for (const f of r.fit) console.log(`${f.name}: ${f.missed.toFixed(1)}% of its ink missed, ${f.stray.toFixed(1)}% of this one's stray`);
    for (const n of r.notes.slice(0, 14)) console.log(`  ${n}`);
  };
  let result = await review(SHAPE, { samples });
  tell(result);
  if (arg('improve')) {
    const better = await improve(SHAPE, +arg('improve') || 60, { samples });
    console.log(`\ntried ${better.tried}, kept ${better.kept}`);
    if (better.kept) {
      const again = await review(better.shape, { samples }); // as it will be read back, rounded
      if (again.score < result.score) { fs.writeFileSync(file('./scroll-anatomy.json'), written(better.shape)); result = again; tell(result); }
    }
  }
  if (arg('keep')) fs.writeFileSync(best, `${JSON.stringify({ total: +result.total.toFixed(2), ...Object.fromEntries(Object.entries(result.faults).map(([k, v]) => [k, +v.toFixed(2)])) }, null, 2)}\n`);
  fs.mkdirSync(file('../.cache/'), { recursive: true });
  await sheet(result, new URL('../.cache/scroll-review.png', import.meta.url).pathname);
  console.log('drawn in .cache/scroll-review.png');
}
