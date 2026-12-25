// Borders that scrolls can break through (build/english-scroll.mjs, border). A band runs inside the shape's outline, and wherever
// a scroll has crossed it already, it stops short and begins again on the other side, always with whole units and a bud at each end.
//
//   vine    a stem that winds from side to side, a shoot coiling into every bend, in a flower, a berry or a leaf by turns
//   laurel  leaves in pairs, from both ends of a run to a flower in its middle
//   rope    twisted strands
//   wave    a row of breaking waves, the running dog
//   braid   two strands, one over the other by turns, a pearl in every eye
//
// A flower stands in each corner. Every pattern is drawn on a straight strip, s along it and h across (-0.5 at the outline, 0.5
// inside), both in widths of the band, and the strip is then bent along the shape.
import { stroke } from './scroll-fitted.mjs';

const { PI, sin, cos, tan, min, max, hypot, ceil, floor, round, abs, atan2, sqrt } = Math;
const lerp = (a, b, t) => a + (b - a) * t, many = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
export const LACES = ['vine', 'laurel', 'rope', 'wave', 'braid'];

// ---- shapes on the strip ----
const dot = ([x, y], r, n = 20) => many(n, t => [x + r * cos(t * 2 * PI), y + r * sin(t * 2 * PI)]).slice(0, -1);
// A leaf from a to b, bowed to one side, and the cut down its middle.
const leaf = (a, b, wide, bow = 0) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], mid = t => [a[0] + dx * t - dy * bow * sin(PI * t), a[1] + dy * t + dx * bow * sin(PI * t)], line = many(14, mid);
  return { paper: stroke(line, t => wide * (sin(PI * t ** 0.8) ** 0.85) + 0.004), ink: [line.slice(1, 11), t => (1 - t) ** 0.7] };
};
const flower = ([x, y], r, n, turned = 0) => many(n * 12, t => { const k = (t * n) % 1, h = r * (0.7 + 0.3 * sin(PI * k) ** 0.6), a = t * 2 * PI + turned; return [x + h * cos(a), y + h * sin(a)]; }).slice(0, -1);
// All of a flower: its petals, the cuts between them, its eye (a hoop, since all the ink is laid over all the paper).
const bloom = (add, c, r, n, turned, fine) => {
  add.paper(flower(c, r, n, turned));
  if (r < fine * 3) return add.ink(dot(c, r * 0.3));
  for (let i = 0; i < n; i++) { const a = (i / n) * 2 * PI + turned; add.line([[c[0] + r * 0.36 * cos(a), c[1] + r * 0.36 * sin(a)], [c[0] + r * 0.74 * cos(a), c[1] + r * 0.74 * sin(a)]], 0.55); }
  const o = dot(c, r * 0.34), i = dot(c, max(r * 0.1, r * 0.34 - fine * 0.75)); add.ink([...o, o[0], i[0], ...i.slice(1).reverse(), i[0]]);
};

// The same pen further along, or going the other way.
const moved = (add, from, way = 1) => { const f = p => p.map(([s, h]) => [from + way * s, h]); return { paper: p => add.paper(f(p)), ink: p => add.ink(f(p)), ribbon: (p, w) => add.ribbon(f(p), w), line: (p, w) => add.line(f(p), w) }; };
// Two halves, each the other's mirror image, that meet at a flower.
const halved = (draw, add, long, fine) => { const half = long / 2 - 0.52; for (const [from, way] of [[0, 1], [long, -1]]) draw(moved(add, from, way), half, true, fine); bloom(add, [long / 2, 0], 0.4, 8, PI / 8, fine); };
// Where there is room for no more: a flower between leaves.
const sprig = (add, long, fine) => {
  const c = long / 2, r = min(0.36, long * 0.2);
  for (const way of [1, -1]) for (const [h0, to, h, w, bow] of [[0, 1, 0, 0.1, 0], [0.12, 0.86, 0.34, 0.085, -0.14], [-0.12, 0.86, -0.34, 0.085, 0.14]]) { const l = leaf([c + way * r * 0.8, h0], [c + way * lerp(r, c, to), h], w, bow * way); add.paper(l.paper); if (long > 1.5) add.line(...l.ink); }
  bloom(add, [c, 0], r, 8, PI / 8, fine);
};

// Each fills a strip so long; open: it has ends, where otherwise it meets itself; amid: it lies across the shape's axis, and so must be the
// same from its middle both ways. least: the shortest that shows what it is; a sprig stands in anything shorter.
const LEAST = { vine: 1.7, laurel: 1.9, rope: 2.3, wave: 1.6, braid: 1.5 };
const PATTERNS = {
  vine(add, long, open, fine, amid) {
    const count = amid ? 2 * max(1, round(long / 1.84)) : open ? max(2, round(long / 0.92)) : max(2, 2 * round(long / 1.84)), step = long / count, tall = 0.29, stem = s => -tall * cos((PI * s) / step);
    const calm = s => (open ? min(1, 0.25 + (1.5 * s) / step, 0.25 + (1.5 * (long - s)) / step) : 1), line = s => [s, stem(s) * calm(s)];
    // Bends at the whole steps, the hollows across from them by turns above and below.
    add.ribbon(many(count * 20, t => line(t * long)), t => 0.042 * (open ? min(1, 0.35 + t * count, 0.35 + (1 - t) * count) : 1));
    for (let i = open ? 1 : 0; i < count; i++) {
      const s = i * step, side = i % 2 ? -1 : 1, way = open && i > count / 2 ? -1 : 1, c = [s + way * step * 0.04, side * 0.1], nth = open ? min(i, count - i) : i, kind = nth % 2 ? (nth % 4 === 1 ? 'berry' : 'bud') : nth % 4 ? 'flower' : 'berries', end = { berry: 0.11, bud: 0.13, flower: 0.15, berries: 0.15 }[kind];
      if (amid && i === count / 2) { // on the axis itself: a flower standing on the bend, a leaf to each side
        for (const w of [1, -1]) { const l = leaf([s + w * 0.05, side * -0.16], [s + w * step * 0.56, side * 0.3], 0.085, -0.2 * w * side); add.paper(l.paper); add.line(...l.ink); }
        bloom(add, [s, side * 0.12], 0.25, 7, side * PI / 2 - PI / 7, fine); continue;
      }
      // The shoot leaves the stem before its bend, runs along the bottom of the hollow and coils up in it.
      const at = t => { const a = -PI / 2 + t * 2 * PI * 0.98, r = lerp(0.31, end, t ** 0.9); return [c[0] + way * r * cos(a), c[1] + side * r * sin(a)]; };
      const a = line(s - way * step * 0.5), b = at(0.02), root = many(10, t => { const u = 1 - t, p = [a[0] + way * step * 0.16, lerp(a[1], stem(s), 0.42)], q = [b[0] - way * step * 0.2, b[1]]; return [0, 1].map(k => u ** 3 * a[k] + 3 * u * u * t * p[k] + 3 * u * t * t * q[k] + t ** 3 * b[k]); });
      add.ribbon([...root.slice(0, -1), ...many(34, t => at(0.02 + 0.98 * t))], t => 0.016 + 0.024 * sin(PI * min(1, 0.15 + t)) ** 0.8);
      if (kind === 'flower') bloom(add, c, 0.185, 5, (side * PI) / 2, fine);
      else if (kind === 'berry') { add.paper(dot(c, 0.115)); if (fine < 0.09) add.ink(dot([c[0] + 0.03 * way, c[1] - 0.03 * side], 0.03)); }
      else if (kind === 'berries') for (const a of [0, 1, 2]) add.paper(dot([c[0] + 0.095 * cos(PI / 2 + (a * 2 * PI) / 3), c[1] - side * 0.095 * sin(PI / 2 + (a * 2 * PI) / 3)], 0.072));
      else for (const a of [-0.75, 0, 0.75]) add.paper(leaf([c[0] + way * 0.02, c[1] - side * 0.13], [c[0] + way * 0.02 + 0.3 * sin(a), c[1] - side * (0.13 - 0.3 * cos(a))], 0.052, 0.12 * a * -side).paper); // a bud, opening
      // Leaves off its back, into the corners it leaves; one off the stem.
      for (const [t, dx, h, w, bow] of [[0.3, 0.52, 0.38, 0.085, 0.14], [0.56, -0.34, 0.39, 0.075, -0.16]]) { const l = leaf(at(t), [c[0] + way * dx * step, side * h], w, bow * way * side); add.paper(l.paper); add.line(...l.ink); }
    }
    if (open) for (const [s, way] of [[0, 1], [long, -1]]) { // a spray to end on
      const root = line(s + way * step * 0.42), up = stem(s) < 0 ? 1 : -1;
      for (const [to, w, bow] of [[[s - way * 0.02, -up * 0.36], 0.09, 0.14], [[s - way * 0.12, up * 0.02], 0.1, -0.06], [[s + way * 0.04, up * 0.4], 0.09, -0.16]]) { const l = leaf(root, to, w, bow * way * up); add.paper(l.paper); add.line(...l.ink); }
    }
  },
  laurel(add, long, open, fine) {
    const parts = round(long / 5.2); // a long one is a garland, a flower in every length of it
    if (parts > 1) { const each = long / parts; for (let i = 0; i < parts; i++) { PATTERNS.laurel(moved(add, i * each), each, true, fine); if (i) add.paper(dot([i * each, 0], 0.13)); } return; }
    const heart = min(0.4, long * 0.2), room = max(0, long / 2 - heart - 0.58), half = 1 + max(room > 0.18 ? 1 : 0, round(room / 0.46)), step = half > 1 ? room / (half - 1) : 0;
    for (const [from, way] of [[0, 1], [long, -1]]) for (let i = 0; i < half; i++) {
      const s = from + way * i * step;
      add.ribbon([[s, 0], [i < half - 1 ? s + way * step : long / 2 - way * (heart + 0.03), 0]], () => 0.03);
      for (const side of [1, -1]) {
        const l = leaf([s, side * 0.05], [s + way * 0.54, side * 0.4], 0.1, -0.18 * way * side);
        add.paper(l.paper); add.line(...l.ink);
        if (i % 2) add.paper(dot([s, side * 0.38], 0.055)); else if (i) { const b = leaf([s - way * 0.02, side * 0.2], [s - way * 0.04, side * 0.44], 0.045, 0.1 * way * side); add.paper(b.paper); }
      }
    }
    bloom(add, [long / 2, 0], heart, 8, PI / 8, fine);
  },
  rope(add, long, open, fine) {
    if (open && long > 3) return halved(PATTERNS.strands, add, long, fine);
    PATTERNS.strands(add, long, open, fine);
  },
  strands(add, long, open, fine) {
    const count = max(3, round(long / 0.36)), step = long / count, tall = 0.36, lean = 0.3, lies = tall / hypot(tall, lean);
    for (let i = 0; i < count; i++) {
      const c = (i + 0.5) * step, line = many(20, t => { const u = 2 * t - 1; return [c + lean * u + 0.07 * sin(PI * u), tall * u]; }), whole = line.filter(([s]) => !open || (s > 0.03 && s < long - 0.03));
      if (whole.length < 5) continue;
      add.paper(stroke(whole, t => (step * 0.5 * lies - max(0.014, fine * 0.3)) * (0.25 + 0.75 * sin(PI * t) ** 0.45)));
      for (const [o, w] of [[0.2, 0.8], [-0.05, 0.5]]) add.line(whole.slice(3, -5).map(([s, h]) => [s + step * o, h]), t => w * (1 - t * 0.6));
    }
    if (open) for (const s of [0, long]) add.paper(dot([s + (s ? -0.02 : 0.02), 0], 0.13));
  },
  wave(add, long, open, fine, amid) {
    const count = amid ? 2 * max(1, round(long / 1.84)) : max(1, round(long / 0.92)), step = long / count, foot = 0.4;
    add.ribbon([[0, foot], [long, foot]], () => 0.04);
    for (let i = 0; i < count; i++) {
      // Half of them break one way and half the other, to meet in the middle of a run.
      const way = open && i >= count / 2 ? -1 : 1, s = way > 0 ? i * step : (i + 1) * step, c = [s + way * step * 0.62, -0.07], first = PI * 1.2;
      // A long back up from the foot, over the crest, and in.
      const coil = many(80, t => { const a = first + t * 2 * PI * 1.16, r = lerp(0.33, 0.085, 1 - (1 - t) ** 1.35); return [c[0] + way * r * cos(a), c[1] + r * sin(a)]; }), [q, n] = coil, d = hypot(n[0] - q[0], n[1] - q[1]);
      const from = [open && (way > 0 ? s < 0.01 : s > long - 0.01) ? s : s - way * step * 0.22, foot], a = [from[0] + way * step * 0.36, foot], b = [q[0] - ((n[0] - q[0]) / d) * 0.24, q[1] - ((n[1] - q[1]) / d) * 0.24];
      const rise = many(40, t => { const u = 1 - t; return [0, 1].map(k => u ** 3 * from[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t ** 3 * q[k]); });
      add.ribbon([...rise.slice(0, -1), ...coil], t => 0.02 + 0.062 * sin(PI * min(1, 0.05 + t)) ** 1.3);
      add.paper(dot(coil.at(-1), 0.085));
    }
  },
  braid(add, long, open, fine, amid) {
    if (amid) return long > 2.8 ? halved(PATTERNS.braid, add, long, fine) : sprig(add, long, fine);
    const count = max(1, round(long / 0.86)), step = long / count, tall = 0.3, half = 0.092, gone = 0.135;
    const run = (from, to, sign) => { const pts = many(max(8, ceil((to - from) * 26)), t => { const s = lerp(from, to, t); return [s, sign * tall * sin((PI * s) / step)]; }); add.ribbon(pts, () => half); add.line(pts, () => 0.7); };
    // Cut where it goes under: at every other crossing.
    for (const sign of [1, -1]) {
      let from = 0;
      for (let i = open ? 1 : 0; i < count + (open ? 0 : 1); i++) if ((i % 2 ? 1 : -1) === sign) { if (i * step - gone > from) run(from, i * step - gone, sign); from = i * step + gone; }
      if (from < long) run(from, long, sign);
    }
    for (let i = 0; i < count; i++) add.paper(dot([(i + 0.5) * step, 0], 0.095));
    for (let i = open ? 1 : 0; i < count; i++) for (const side of [1, -1]) add.paper(dot([i * step, side * 0.34], 0.065));
    if (open) for (const s of [0, long]) add.paper(dot([s, 0], 0.12));
  },
};

// A line along points already where they go, sharp where they are.
const mitred = (pts, h, shut) => {
  const n = pts.length, side = way => pts.map((p, i) => {
    const a = shut ? pts[(i + n - 1) % n] : pts[max(0, i - 1)], b = shut ? pts[(i + 1) % n] : pts[min(n - 1, i + 1)], u = atan2(p[1] - a[1], p[0] - a[0]), v = atan2(b[1] - p[1], b[0] - p[0]), s = i || shut ? u : v, e = i < n - 1 || shut ? v : u, x = cos(s) + cos(e), y = sin(s) + sin(e), l = hypot(x, y) || 1, w = (way * h) / max(0.3, l / 2);
    return [p[0] - (y / l) * w, p[1] + (x / l) * w];
  });
  const [l, r] = [side(1), side(-1)];
  return shut ? [...l, l[0], r[0], ...r.slice().reverse()] : [...l, ...r.reverse()];
};
const spread = (ring, step) => { // evenly, but keeping what corners there are
  const out = [];
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], d = hypot(q[0] - p[0], q[1] - p[1]), n = max(1, round(d / step)); for (let k = 0; k < n; k++) out.push([lerp(p[0], q[0], k / n), lerp(p[1], q[1], k / n)]); });
  return out;
};

// spines: rings half the band in from the outline, rails: its inner edge, all with the inside on their left; free: how far it is from a
// point to the nearest thing there; axis: { c, angle }, the line both sides are the same from, if there is one, and then so is the border. → { paper, ink: polygons, plots: the ground it takes, rails: lines that scrolls can spring from }.
export function laced(name, spines, rails, wide, fine, gap, free, axis = null) {
  const paper = [], ink = [], plots = [], beds = [], lines = [], thin = fine / wide, step = wide / 14, Q = 28, K = 10;
  const side = p => (axis ? (p[0] - axis.c[0]) * sin(axis.angle) - (p[1] - axis.c[1]) * cos(axis.angle) : 0), across = p => { const d = 2 * side(p); return [p[0] - d * sin(axis.angle), p[1] + d * cos(axis.angle)]; };
  // Where the shape is too thin for a border down both its sides it has none, and the scrolls have it all.
  const all = spines.map(ring => spread(ring, wide / 4)).flatMap(p => p.map((q, i) => { const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length], d = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [...q, -(b[1] - a[1]) / d, (b[0] - a[0]) / d]; }));
  const tight = all.filter(([x, y, u, v]) => all.some(([p, q, s, t]) => { const a = p - x, b = q - y, d = a * a + b * b; return d < (wide * 1.45) ** 2 && u * s + v * t < -0.8 && a * u + b * v > 0.8 * sqrt(d); }));
  const narrow = (p, far = wide * 0.3) => tight.some(([x, y]) => abs(x - p[0]) < far && abs(y - p[1]) < far && hypot(x - p[0], y - p[1]) < far);
  for (const ring of spines) {
    const pts = spread(ring, wide / Q), n = pts.length, at = i => pts[((i % n) + n) % n], head = (i, j) => { const [a, b] = [at(i), at(j)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
    const turns = pts.map((_, i) => { const [a, b] = head(i - K, i), [c, d] = head(i, i + K); return atan2(a * d - b * c, a * c + b * d); });
    // A corner is wherever it turns sharply, all of that taken together: its middle, not wherever it happens to be sharpest.
    const corners = [], calm = turns.findIndex(t => abs(t) < 0.4);
    for (let k = 0, now = null; calm >= 0 && k <= n; k++) {
      const i = calm + k, t = turns[i % n];
      if (now && (abs(t) < 0.4 || t * now.sum < 0)) { if (now.most > 0.62 && now.many < Q * 2.4) corners.push({ i: round(now.at / now.sum), turn: now.most * Math.sign(now.sum) }); now = null; }
      if (abs(t) >= 0.4) { now ??= { sum: 0, at: 0, most: 0, many: 0 }; now.sum += t; now.at += t * i; now.most = max(now.most, abs(t)); now.many++; }
    }
    const bent = new Set(corners.map(c => c.i % n)), normal = i => { let a = i, b = i; while (a > i - K && !bent.has(((a % n) + n) % n)) a--; while (b < i + K && !bent.has(((b % n) + n) % n)) b++; const [u, v] = head(a, b); return [-v, u]; };
    const off = pts.map(() => false);
    for (const { i, turn } of corners) { const m = ceil(max(0.62, turn > 0 ? 0.5 * tan(min(1.45, turn / 2)) + 0.12 : 0.62) * Q); for (let k = -m; k <= m; k++) off[(i + k + 2 * n) % n] = true; }
    pts.forEach((p, i) => { if (off[i]) return; const [x, y] = normal(i); off[i] = narrow(p) || free(p[0] + x * wide * 0.5, p[1] + y * wide * 0.5) < gap || free(...p) < wide * 0.4; });
    const flowers = [];
    for (const { i, turn } of corners) { // a flower, if there is still room, looking the way the corner does
      let c = at(i), [[a, b], [u, v]] = [head(i - K, i), head(i, i + K)], look = atan2(v - b, u - a);
      if (axis && abs(side(c)) < wide * 0.3) { const d = side(c); c = [c[0] - d * sin(axis.angle), c[1] + d * cos(axis.angle)]; look = axis.angle; }
      if (free(...c) < wide * 0.42 || (turn < 1.2 && narrow(at(i)))) continue;
      if (!flowers.some(f => hypot(f.c[0] - c[0], f.c[1] - c[1]) < wide * 0.92) && !beds.some(b => b.c && hypot(b.c[0] - c[0], b.c[1] - c[1]) < wide * 0.92)) flowers.push({ c, look });
    }
    for (const { c, look } of flowers) {
      if (axis && !flowers.some(f => { const [x, y] = across(c); return hypot(f.c[0] - x, f.c[1] - y) < wide * 0.4; })) continue; // both of a pair or neither
      const put = ([x, y]) => [c[0] + x * wide, c[1] + y * wide];
      bloom({ paper: p => paper.push(p.map(put)), ink: p => ink.push(p.map(put)), line: (p, w = 1) => { if (thin < 0.1) ink.push(stroke(p, () => max(thin, 0.02) * 0.5 * w).map(put)); } }, [0, 0], 0.4, 8, look, thin);
      plots.push(dot(c, wide * 0.45)); beds.push({ c, ring: plots.at(-1) });
    }
    const start = off.indexOf(true), open = start >= 0, runs = open ? [] : [{ from: 0, to: n }];
    if (open) for (let k = 1, from = null; k <= n; k++) { const i = start + k, gone = off[i % n]; if (!gone && from === null) from = i; if (gone && from !== null) { runs.push({ from, to: i - 1 }); from = null; } }
    for (const run of runs) {
      run.far = [0]; for (let i = run.from; i < run.to; i++) { const [a, b] = [at(i), at(i + 1)]; run.far.push(run.far.at(-1) + hypot(b[0] - a[0], b[1] - a[1])); }
      run.all = run.far.at(-1) / wide; run.long = run.all - (open ? 0.24 : 0); run.mid = at((run.from + run.to) >> 1);
    }
    // One on each side of the axis are a pair: as long as each other, and drawn in opposite ways.
    if (axis && open) for (const run of runs) {
      run.amid = abs(side(run.mid)) < wide * 0.12; run.back = !run.amid && side(run.mid) < 0;
      const to = across(run.mid), mate = run.amid ? null : runs.find(o => o !== run && hypot(o.mid[0] - to[0], o.mid[1] - to[1]) < wide * 0.3 && abs(o.all - run.all) < 0.5);
      if (mate) run.long = min(run.long, mate.all - 0.24);
    }
    for (const { from, to, far, all, long, amid, back } of runs) {
      if (long < 1.05) continue;
      const end = ((all - long) / 2) * wide;
      const place = ([s, h]) => {
        let d = (back ? long - s : s) * wide + end; if (!open) d = ((d % far.at(-1)) + far.at(-1)) % far.at(-1);
        let lo = 0, hi = far.length - 1; const want = min(far.at(-1), max(0, d)); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (far[m] <= want) lo = m; else hi = m; }
        const t = (d - far[lo]) / (far[hi] - far[lo] || 1), [a, b] = [at(from + lo), at(from + hi)], [u, v] = [normal(from + lo), normal(from + hi)];
        return [lerp(a[0], b[0], t) + lerp(u[0], v[0], t) * h * wide, lerp(a[1], b[1], t) + lerp(u[1], v[1], t) * h * wide];
      };
      const cut = w => (typeof w === 'function' ? w : () => w), add = {
        paper: p => paper.push(p.map(place)), ink: p => { ink.push(p.map(place)); },
        ribbon: (p, w) => paper.push(stroke(p, t => max(w(t), thin * 0.45)).map(place)),
        line: (p, w = 1) => { if (thin < 0.1) ink.push(stroke(p, t => max(thin, 0.02) * 0.5 * cut(w)(t)).map(place)); },
      };
      if (open && long < LEAST[name]) sprig(add, long, thin); else PATTERNS[name](add, long, open, thin, amid);
      for (let i = from; i < to; i += 48) { const part = Array.from({ length: min(27, ((to - i) >> 1) + 1) }, (_, k) => i + 2 * k), edge = h => part.map(j => { const [x, y] = normal(j), p = at(j); return [p[0] + x * h * wide, p[1] + y * h * wide]; }); if (part.length > 1) { plots.push([...edge(-0.5), ...edge(0.5).reverse()]); beds.push({ run: far, ring: plots.at(-1) }); } }
    }
  }
  // The line along its inner edge runs on until a scroll stands in its way.
  for (const ring of rails) {
    const pts = spread(ring, step), n = pts.length, off = pts.map(p => free(...p) < gap * 0.9 || narrow(p, wide * 0.62)), start = off.indexOf(true), h = max(fine * 0.45, wide * 0.022);
    const lay = (run, shut) => { if (run.length * step < wide * 0.9) return; paper.push(mitred(run, h, shut)); lines.push(shut ? [...run, run[0]] : run); for (let i = 0; i < run.length - 1; i += 40) plots.push(mitred(run.slice(i, i + 42), h, false)); };
    if (start < 0) { lay(pts, true); continue; }
    let run = [];
    for (let k = 1; k <= n; k++) { const i = (start + k) % n; if (off[i]) { lay(run, false); run = []; } else run.push(pts[i]); }
  }
  // All one way round, so that where two overlap neither undoes the other.
  const one = p => (p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + x * v - u * y; }, 0) < 0 ? p.slice().reverse() : p);
  return { paper: paper.map(one), ink: ink.map(one), plots, beds, lines };
}
