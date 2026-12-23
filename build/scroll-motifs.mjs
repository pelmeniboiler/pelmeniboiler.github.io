// The small things between English scrolls, besides their leaves: each springs from a back, like everything else.
//
//   curl     a tendril that coils round a ball: a growth spiral, its stem as wide as its turn allows
//   bud      a pointed bud between two sepals that roll outward
//   blossom  a round flower, its petals cut apart and veined, on a stem
//   comma    a tendril of an American scroll, and
//   flame    a leaf of one (both in scroll-american.mjs)
//   berries  three berries on a stem, each with its shade
//
// A motif is drawn in its own terms: its foot at 0, 0, running along x, itself to the left of that, its radius about 1.
// outline is its edge, once round; cuts are the darks in it, lights the lights in those; line is its stem. fine is the
// narrowest mark in the same terms: a small one has fewer veins and wider cuts than a large one, but the same outline.

import { curve, even } from './scroll-anatomy.mjs';
import { GROWTHS } from './scroll-american.mjs';

const { PI, sin, cos, min, max, hypot, sqrt, exp, abs, atan2 } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const many = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n, i));
const ball = (x, y, r, n = 26) => many(n - 1, k => [x + r * cos(k * 2 * PI * ((n - 1) / n)), y + r * sin(k * 2 * PI * ((n - 1) / n))]);
// A stroke along a line, half as wide as h says.
const stroke = (pts, h) => {
  const left = [], right = [], n = pts.length - 1;
  pts.forEach(([x, y], i) => {
    const a = pts[max(0, i - 1)], b = pts[min(n, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1, w = h(i / n);
    left.push([x - ((b[1] - a[1]) / d) * w, y + ((b[0] - a[0]) / d) * w]); right.push([x + ((b[1] - a[1]) / d) * w, y - ((b[0] - a[0]) / d) * w]);
  });
  return { left, right, all: [...left, ...right.slice().reverse()] };
};
const fades = (w, from = 0.3) => k => w * sin(min(1, k / from) * (PI / 2)) * (1 - k) ** 0.8; // out of the dark, into the light

// A stem that leaves the back and turns to the way given (radians), as it goes bending more and more.
function stem(turn, long) {
  const pts = [[0, 0]], n = 24;
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) { const a = turn * ((i + 0.5) / n) ** 1.6; x += (cos(a) * long) / n; y += (sin(a) * long) / n; pts.push([x, y]); }
  return pts;
}

function curl(rnd, fine) {
  const g = 0.27 + rnd() * 0.06, turns = 2 * PI * (1.12 + rnd() * 0.3), n = 130, line = [[0, 0]], fat = 0.19 + rnd() * 0.05;
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) { const a = (turns * (i + 0.5)) / n, r = exp(-g * a); x += (cos(a) * r * turns) / n; y += (sin(a) * r * turns) / n; line.push([x, y]); }
  const wide = k => fat * exp(-g * turns * k) * sin(min(1, k * 4.2) * (PI / 2)) ** 1.3, { left, right } = stroke(line, wide);
  // The ball it ends in, on the pole of the spiral, joined on where the stem runs into it.
  const end = exp(-g * turns), a = turns + atan2(1, g), px = x + (end / sqrt(1 + g * g)) * cos(a), py = y + (end / sqrt(1 + g * g)) * sin(a), big = (end / sqrt(1 + g * g)) + wide(1);
  const at = p => atan2(p[1] - py, p[0] - px), from = at(right.at(-1));
  const round = many(30, k => { const t = from + k * (2 * PI - 0.5); return [px + big * cos(t), py + big * sin(t)]; });
  const vein = (off, k0, k1, w) => stroke(many(40, k => { const q = lerp(k0, k1, k), i = min(n, max(1, Math.round(q * n))), p = line[i], o = line[i - 1], d = hypot(p[0] - o[0], p[1] - o[1]); const s = off * wide(q); return [p[0] - ((p[1] - o[1]) / d) * s, p[1] + ((p[0] - o[0]) / d) * s]; }), fades(w)).all;
  const shade = many(20, k => { const t = from + 0.9 + k * 2.6; return [px + big * 0.62 * cos(t), py + big * 0.62 * sin(t)]; });
  return { outline: [...right, ...round, ...left.reverse()], cuts: [vein(fine > 0.09 ? 0.15 : 0.42, 0.07, 0.52, max(0.024, fine * 0.42)), ...(fine > 0.09 ? [] : [vein(-0.05, 0.12, 0.4, max(0.02, fine * 0.35))]), ...(big * 0.26 > fine * 0.6 ? [stroke(shade, k => big * 0.13 * sin(PI * k)).all] : [])], lights: [], line };
}

// What stands on a stem: its head's edge as a distance from its middle, by angle from the stem's own way.
function headed(rnd, rim, marks, { turn = 1.2 + rnd() * 0.5, long = 1.5 } = {}) {
  const line = stem(turn, long), [x, y] = line.at(-1), foot = rim(PI) * 0.94, c = [x + cos(turn) * foot, y + sin(turn) * foot];
  const { left, right } = stroke(line, k => 0.1 * sin(min(1, k * 2.2) * (PI / 2)) * (1 + 0.5 * k ** 6)), put = ([t, r]) => [c[0] + r * cos(turn + t), c[1] + r * sin(turn + t)];
  const gap = 0.11 / rim(PI), edge = many(150, k => { const t = -PI + gap + k * 2 * (PI - gap); return put([t, rim(t)]); });
  const { cuts, lights } = marks(put);
  return { outline: [...right, ...edge, ...left.reverse()], cuts, lights, line: [...line, c] };
}

function blossom(rnd, fine) {
  const n = 6 + Math.floor(rnd() * 3), shift = PI / n + PI; // a petal stands on the stem
  const part = t => { const k = (((t + shift) * n) / (2 * PI)) % 1; return k < 0 ? k + 1 : k; }; // 0 and 1 at the cuts
  const rim = t => { const k = part(t); return 0.74 + 0.26 * sin(PI * k) ** 0.6 - 0.05 * exp(-(((k - 0.5) / 0.11) ** 2)); };
  return headed(rnd, rim, put => {
    const cuts = [], step = (2 * PI) / n, slit = max(0.055, fine * 0.75);
    for (let i = 0; i < n; i++) {
      const at = i * step - shift;
      cuts.push(stroke(many(16, k => put([at, lerp(0.24, 0.84, k)])), k => slit * 0.72 * min(1, k / 0.75) ** 1.5 * min(1, (1 - k) * 4)).all);
      for (const [o, far] of fine > 0.115 ? [] : fine > 0.075 ? [[0.5, 0.72]] : [[0.3, 0.6], [0.5, 0.74], [0.7, 0.6]]) cuts.push(stroke(many(12, k => put([at + step * lerp(0.5, o, 0.5 + 0.5 * k), lerp(0.25, far, k)])), fades(max(0.017, fine * 0.36), 0.05)).all);
    }
    const middle = r => many(35, k => put([(k * 2 * PI * 35) / 36, r]));
    return { cuts: [...cuts, middle(max(0.27, 0.16 + fine * 0.8))], lights: [middle(0.185)] };
  });
}

function berries(rnd, fine) {
  const d = 0.5, r = 0.49, near = t => { const q = (((t + PI / 3) % ((2 * PI) / 3)) + (2 * PI) / 3) % ((2 * PI) / 3); return q - PI / 3; };
  const rim = t => { const q = near(t); return d * cos(q) + sqrt(max(0, r * r - (d * sin(q)) ** 2)); };
  return headed(rnd, rim, put => {
    const cuts = [], from = ([t, a], [u, b]) => [atan2(a * sin(t) + b * sin(u), a * cos(t) + b * cos(u)), hypot(a * cos(t) + b * cos(u), a * sin(t) + b * sin(u))];
    for (const at of [0, (2 * PI) / 3, (-2 * PI) / 3]) {
      cuts.push(stroke(many(10, k => put([at + PI / 3, lerp(0.02, 0.56, k)])), k => (max(0.014, fine * 0.25) + 0.022 * k * k) * min(1, (1 - k) * 5)).all);
      for (const [q, w] of fine > 0.09 ? [[0.62, max(0.045, fine * 0.4)]] : [[0.7, 0.045], [0.42, 0.028]]) cuts.push(stroke(many(18, k => put(from([at, d], [2.2 + k * 2.3, r * q]))), k => w * sin(PI * k) ** 0.8).all);
    }
    return { cuts: [...cuts, ball(0, 0, max(0.1, fine * 0.9)).map(([x, y]) => put([atan2(y, x), hypot(x, y)]))], lights: [] };
  }, { long: 1.35 });
}

function bud(rnd, fine) {
  const turn = 0.9 + rnd() * 0.7, long = 1.1, line = stem(turn, long), [x, y] = line.at(-1), lean = 0.12 + rnd() * 0.14;
  // Across the bud and along it; along, it goes on bending the way its stem does.
  const put = ([p, q]) => { const a = turn + lean * q, s = (q * sin(lean * q * 0.5)) / (lean * q * 0.5 || 1) || 0; return [x + cos(turn + lean * q * 0.5) * s - sin(a) * p, y + sin(turn + lean * q * 0.5) * s + cos(a) * p]; };
  const half = [[0.085, 0], [0.13, 0.12], [0.33, 0.24], [0.53, 0.42], [0.66, 0.66], [0.62, 0.82], [0.5, 0.8], [0.42, 0.68]], leaf = [[0.36, 0.62], [0.385, 0.82], [0.31, 1.12], [0.15, 1.42], [0, 1.62]];
  const side = way => [...curve(half.map(([p, q]) => [p * way, q]), 8), ...curve(leaf.map(([p, q]) => [p * way, q]), 8)];
  const { left, right } = stroke(line, k => 0.085 * sin(min(1, k * 2.2) * (PI / 2)));
  const cut = way => stroke(curve([[0.41, 0.76], [0.39, 0.66], [0.34, 0.5], [0.2, 0.33], [0.06, 0.22]].map(([p, q]) => put([p * way, q])), 8), k => max(0.035, fine * 0.45) * min(1, k * 5) * (1 - k) ** 0.7).all;
  const vein = (p, q0, q1, w) => stroke(many(16, k => put([p * (1 - 0.75 * k ** 1.7), lerp(q0, q1, k)])), fades(w, 0.22)).all;
  const curlIn = way => stroke(curve([[0.18, 0.27], [0.36, 0.38], [0.5, 0.56], [0.54, 0.7]].map(([p, q]) => put([p * way, q])), 6), fades(0.018)).all;
  return { outline: [...right, ...side(-1).map(put), ...side(1).reverse().map(put), ...left.reverse()], cuts: [cut(1), cut(-1), vein(0, 0.36, 1.3, max(0.024, fine * 0.38)), ...(fine > 0.09 ? [] : [vein(0.17, 0.42, 1.12, 0.022), vein(-0.17, 0.42, 1.12, 0.022), curlIn(1), curlIn(-1)])], lights: [], line: [...line, put([0, 1.5])] };
}

const grown = make => (rnd, fine) => { const { outline, marks, line } = make(rnd); return { outline, cuts: marks(max(0.018, fine)), lights: [], line }; };
const MOTIFS = { curl, bud, blossom, berries, comma: grown(GROWTHS.comma), flame: grown(GROWTHS.flame) };
export const MOTIF_NAMES = Object.keys(MOTIFS);
const seeded = seed => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
// One motif, grown from its seed: about 2.2 across, its foot at 0, 0. order is its edge in an order that finds a clash
// soon (far points first, then those between), each with its distance from the foot.
export function motif(name, seed, fine = 0) {
  const span = m => { const b = m.outline.reduce(([a, b, c, d], [x, y]) => [min(a, x), min(b, y), max(c, x), max(d, y)], [9, 9, -9, -9]); return 2.2 / max(b[2] - b[0], b[3] - b[1]); };
  const k = span(MOTIFS[name](seeded(seed), 0)), m = MOTIFS[name](seeded(seed), fine / k), to = p => p.map(([x, y]) => [x * k, y * k]);
  const outline = even(to(m.outline), name === 'berries' ? 0.02 : 0.03, 0.02), order = [];
  for (let gap = 64; gap >= 1; gap /= 2) outline.forEach((p, i) => { if (i % gap === 0 && (gap === 64 || i % (gap * 2))) order.push([...p, hypot(...p)]); });
  return { name, seed, foot: [0, 0], ux: 1, uy: 0, outline, cuts: m.cuts.map(to), lights: m.lights.map(to), line: to(m.line), order, points: Float64Array.from(order.flat()) };
}
