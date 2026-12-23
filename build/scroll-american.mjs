// The anatomy of one American scroll, as cut on Colts and Winchesters.
//
// An English scroll is all leaves: they fill the lane between two coils, with only a cut between one and the next. An
// American one is a stem, and what grows from it stands apart, on dark ground:
//
//   stem      runs from the root round to the middle, swelling and thinning, its outer edge the scroll's line, and ends
//             in a round ball
//   tendrils  part from its hollow side the way it runs, coil the way it coils, only tighter, and end in balls too
//   flames    leaves that open at the end, in lobes, one of them rolled over
//   nicks     a row of little crescents up the middle of each, and a line or two along its back; at a root, short lines
//             across it, close together, where it comes out of the shade
//
// Everything is in the scroll's own terms, as in scroll-anatomy.mjs: its circle's radius is 1, and its line is the same line,
// so that either sort of scroll fits where the other does.
import { lineRadius, outline, curve, even, DEG, FEET } from './scroll-anatomy.mjs';

const { PI, sin, cos, min, max, hypot, atan2, floor, ceil, round, sqrt, abs, exp } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => min(b, max(a, x));
const many = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n, i));
const table = pts => x => { for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = [pts[i - 1], pts[i]], k = clamp((x - a[0]) / (b[0] - a[0]), 0, 1); return lerp(a[1], b[1], k * k * (3 - 2 * k)); } return pts.at(-1)[1]; };

// Lines with the way they run at each point: [x, y, ux, uy]; left of that way is the hollow side.
const directed = pts => pts.map(([x, y], i) => { const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [x, y, (b[0] - a[0]) / d, (b[1] - a[1]) / d]; });
const beside = ([x, y, ux, uy], off) => [x - uy * off, y + ux * off];
const ribbon = (line, h) => { const l = directed(line), n = l.length - 1; return [...l.map((p, i) => beside(p, h(i / n))), ...l.map((p, i) => beside(p, -h(i / n))).reverse()]; };
// A little crescent across a line: its horns back toward the root, thick in the middle.
const nick = (p, half, bow, thick) => {
  const at = (v, w) => { const [x, y] = beside(p, v * half), f = bow * (1 - v * v) + w * (1 - v * v) ** 0.8; return [x + p[2] * f, y + p[3] * f]; };
  return [...many(8, k => at(2 * k - 1, thick)), ...many(8, k => at(1 - 2 * k, -thick))];
};
// The round end of a stem: from its outer edge once round a ball, and in to its inner edge.
const balled = (end, wide, big) => { // end: the middle of the stem there and the way it runs; the ball lies on the hollow side
  const [x, y, ux, uy] = end, c = [x - uy * (big - wide), y + ux * (big - wide)], from = atan2(-ux, uy); // from the outer edge, round forward
  return { c, big, from, edge: many(34, k => { const t = from - 0.12 + k * (PI * 1.62); return [c[0] + big * cos(t), c[1] + big * sin(t)]; }) };
};
const curls = (ball, fine) => { // rings round a ball, open where the stem runs in
  const out = [];
  for (const q of ball.big > fine * 3.4 ? [0.72, 0.42] : ball.big > fine * 1.7 ? [0.5] : []) out.push(ribbon(many(20, k => { const t = ball.from + 0.5 + k * (q > 0.6 ? 3.3 : 3.9), r = ball.big * q * (1 - 0.12 * k); return [ball.c[0] + r * cos(t), ball.c[1] + r * sin(t)]; }), k => fine * 0.36 * sin(PI * clamp(k * 0.86 + 0.14, 0, 1)) ** 0.6));
  return out;
};
// What shades a stem: lines along its back, and the row of nicks. wide(k) is half its width there.
function shaded(line, wide, fine, { from = 0.12, to = 0.93, root = 0 } = {}) {
  const l = directed(line), n = l.length - 1, far = [0], marks = [];
  for (let i = 1; i <= n; i++) far.push(far[i - 1] + hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
  const at = k => { const x = clamp(k, 0, 1) * n, i = min(n - 1, floor(x)), f = x - i; return l[i].map((v, o) => lerp(v, l[i + 1][o], f)); }, along = (off, a, b, w) => { if (b - a > 0.08) marks.push(ribbon(many(90, k => { const q = lerp(a, b, k); return beside(at(q), -wide(q) * off); }), k => fine * w * min(1, k * 8 + 0.15) * (1 - k) ** 0.5)); };
  let first = from, last = to;
  while (first < last && wide(first) < fine * 1.5) first += 0.01;
  while (last > first && wide(last) < fine * 1.4) last -= 0.01;
  if (last - first < 0.1) return marks;
  along(0.62, max(0.02, first * 0.6, root), last, 0.3);
  if (wide((first + last) / 2) > fine * 3.1) along(0.34, max(0.02, first * 0.5, root), lerp(first, last, 0.6), 0.24);
  for (let i = 0, next = -1; i <= n; i++) {
    const k = i / n, w = wide(k);
    if (k < root && w > fine) { // across the root, from the back
      if (far[i] < next) continue;
      const p = l[i], deep = w * lerp(1.3, 0.35, k / root);
      marks.push(ribbon(many(5, q => beside(p, -w + deep * q)), q => fine * 0.2 * (1 - q) ** 0.6)); next = far[i] + fine * 1.2;
    } else if (k > max(first, root) && k < last) {
      if (far[i] < next) continue;
      const swell = sin(PI * clamp((k - max(first, root)) / (last - max(first, root)), 0.12, 0.9)) ** 0.5, half = w * 0.5 * swell;
      if (half > fine * 0.6) marks.push(nick(beside(l[i], w * 0.2).concat(l[i][2], l[i][3]), half, half * 0.8, max(fine * 0.3, half * 0.13)));
      next = far[i] + max(fine * 2.3, w * 0.62);
    }
  }
  return marks;
}

// ---- what grows from a stem ----
// Each in its own terms: its foot at 0, 0, running along x, itself to the left, about 1 across. outline once round, stem
// its line, marks(fine) its cuts.
function spine(turn, bend) { // turning more and more, by so much in all
  const pts = [[0, 0]], n = 90;
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) { const a = turn * ((i + 0.5) / n) ** bend; x += cos(a) / n; y += sin(a) / n; pts.push([x, y]); }
  return pts;
}
export function comma(rnd) {
  const line = spine(3.5 + rnd() * 1.3, 1.5 + rnd() * 0.35), fat = 0.072 + rnd() * 0.016, big = fat * (1.35 + rnd() * 0.25);
  const wide = k => fat * sin(min(1, k * 2.1) * (PI / 2)) ** 1.2 * lerp(1, 0.78, clamp((k - 0.55) / 0.45, 0, 1)), l = directed(line), n = l.length - 1;
  const ball = balled(l[n], wide(1), big);
  return { name: 'comma', line, outline: [...l.map((p, i) => beside(p, -wide(i / n))), ...ball.edge, ...l.slice(0, -5).map((p, i) => beside(p, wide(i / n))).reverse()], marks: fine => [...shaded(line, wide, fine, { from: 0.2, to: 0.86 }), ...curls(ball, fine)] };
}
export function flame(rnd) {
  const line = spine((rnd() < 0.5 ? 1.5 : 2.3) + rnd() * 0.5, 1.25 + rnd() * 0.4), l = directed(line), n = l.length - 1, fat = 0.2 + rnd() * 0.05, s = () => 1 + (rnd() - 0.5) * 0.12;
  const put = ([q, p]) => { const i = clamp(q, 0, 1) * n, a = l[floor(i)], past = max(0, q - 1); return beside([a[0] + a[2] * past, a[1] + a[3] * past, a[2], a[3]], p * fat); };
  // Along it and across it: up its back, over the rolled lobe, and down by the others to the root.
  const back = [[0, 0], [0.16, -0.2], [0.36, -0.36], [0.58, -0.5], [0.78, -0.72], [0.92, -1.02 * s()]], end = [[1.0, -1.1], [1.07 * s(), -0.86], [1.05, -0.5], [0.97, -0.3], [1.02 * s(), 0.02], [0.99, 0.36], [0.9, 0.52], [0.8, 0.45]], front = [[0.8, 0.45], [0.82, 0.7], [0.74, 0.94 * s()], [0.62, 0.82], [0.48, 0.5], [0.28, 0.28], [0.12, 0.12], [0, 0]];
  const outline = [...curve([...back, ...end].map(put), 8), ...curve(front.map(put), 8).slice(1)], wide = k => fat * 0.36 * sin(min(1, k * 1.9) * (PI / 2));
  return { name: 'flame', line, outline, marks: fine => {
    const out = shaded(line, wide, fine, { from: 0.2, to: 0.84 });
    if (fine < 0.034) { // up into each lobe, and under the roll
      for (const v of [[[0.62, -0.25], [0.78, -0.42], [0.93, -0.72]], [[0.55, 0.2], [0.7, 0.34], [0.77, 0.6]], [[0.72, 0.08], [0.84, 0.1], [0.94, 0.12]]]) out.push(ribbon(curve(v.map(put), 8), k => fine * 0.36 * min(1, k * 6 + 0.2) * (1 - k) ** 0.6));
    }
    return out;
  } };
}
export const GROWTHS = { comma, flame };

// ---- the scroll ----
const LAST = 448, STEM = { 0: 0.085, 1: 0.115, 2: 0.12 };
// One scroll, its tail ending at that foot. detail is the narrowest mark, to its radius. open: its eye holds something, so
// the stem runs on round that, with no ball. layers: { ink: whether it is cut, and not left standing; paths }.
export function american({ first = 0, detail = 0.02, open = false, rnd = Math.random }) {
  const foot = FEET[first], last = open ? 560 : LAST + (rnd() - 0.5) * 40, fine = max(detail, 0.018), heavy = 0.94 + rnd() * 0.14;
  const { near } = { near: outline(first).leaf.at(-1) }, start = lineRadius(foot) - hypot(...near); // as wide as what comes to it
  const wide = table([[foot, start], [max(foot + 55, -10), 0.19 * heavy], [90, 0.235 * heavy], [190, 0.205 * heavy], [300, 0.145 * heavy], [400, 0.108 * heavy], [last, (open ? 0.05 : 0.092) * heavy]]);
  const polar = (t, r) => [r * cos(t * DEG), r * sin(t * DEG)], N = 260, at = k => lerp(foot, last, k), edgeOut = many(N, k => polar(at(k), lineRadius(at(k)))), mid = many(N, k => polar(at(k), lineRadius(at(k)) - wide(at(k)) / 2));
  const half = k => wide(at(k)) / 2, l = directed(mid), ball = open ? null : balled(l[N], half(1), 0.125 * heavy);
  const edgeIn = l.slice(0, open ? undefined : -4).map((p, i) => beside(p, half(i / N))), stem = [...edgeOut, ...(ball?.edge ?? []), ...edgeIn.slice().reverse()];
  const marks = [...shaded(mid, half, fine, { from: 0.1, to: 0.95, root: 0.16 }), ...(ball ? curls(ball, fine) : [])];
  const layers = [{ ink: false, paths: [stem] }, { ink: true, paths: marks }];
  // What grows inside: from everywhere along the hollow side, the largest that stands clear of everything else, again and again.
  const whole = outline(first), ring = [...whole.line, ...whole.leaf], held = (x, y) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit; } return hit; };
  const cell = 0.08, grid = new Map(), key = (x, y) => floor(x / cell) * 1000 + floor(y / cell), mark = pts => { for (const [x, y] of even(pts, 0.004, 0.022)) { const k = key(x, y); if (grid.has(k)) grid.get(k).push([x, y]); else grid.set(k, [[x, y]]); } };
  const taken = [], over = pts => taken.some(t => pts.some(([x, y]) => { let hit = false; for (let i = 0, j = t.length - 1; i < t.length; j = i++) { const [a, b] = t[i], [c, d] = t[j]; if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit; } return hit; }));
  const room = (x, y, grid) => { let d = cell; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get(key(x + i * cell, y + j * cell)) ?? []) d = min(d, hypot(p[0] - x, p[1] - y)); return d; };
  mark(whole.leaf); if (ball) { mark(ball.edge); mark(edgeIn.slice(-round(N * 0.1))); } // never over the ball
  const trunk = new Map(); for (const [x, y] of even(edgeIn, 0.004, 0.022)) { const k = key(x, y); if (trunk.has(k)) trunk.get(k).push([x, y]); else trunk.set(k, [[x, y]]); }
  const solid = [...stem], inStem = (x, y) => { let hit = false; for (let i = 0, j = solid.length - 1; i < solid.length; j = i++) { const [a, b] = solid[i], [c, d] = solid[j]; if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit; } return hit; };
  const gap = max(0.026, fine * 1.15), least = max(0.24, fine * 11), grown = [], roots = [];
  for (let tries = 0; tries < 16; tries++) {
    let best = null;
    const kind = tries % 2 ? 'flame' : 'comma';
    for (let i = 0; i < 90; i++) {
      const k = lerp(0.015, open ? 0.7 : 0.88, rnd() ** (tries < 4 ? 1.5 : 1)), p = l[round(k * N)], base = beside(p, half(k) * 0.6), lean = 0.2 + rnd() * 0.45, cl = cos(lean), sl = sin(lean), ux = p[2] * cl - p[3] * sl, uy = p[3] * cl + p[2] * sl;
      if (roots.some(q => abs(q - k) * (last - foot) < 11)) continue;
      const g = GROWTHS[kind](rnd), put = s => ([x, y]) => [base[0] + (ux * x - uy * y) * s, base[1] + (uy * x + ux * y) * s], pts = g.outline.filter((_, i) => i % 4 === 0);
      const fits = s => pts.every(q => { const far = hypot(...q) * s, [x, y] = put(s)(q); return held(x, y) && (far < half(k) || room(x, y, grid) > min(gap, gap * 0.3 + far * 0.1)) && (far < half(k) * 1.5 + s * 0.3 || (room(x, y, trunk) > gap * 0.9 && !inStem(x, y))); });
      let s = max(least, best ? best.score * 0.96 : 0);
      if (!fits(s)) continue;
      while (s < (kind === 'flame' ? 1.15 : 1.3) && fits(s * 1.07)) s *= 1.07;
      const [on, whole] = [put(s), g.outline]; // nor may it start on the root of another
      if ((!best || s > best.score) && !over(whole.map(on))) best = { ...g, score: s, put: put(s), k };
    }
    if (!best) { if (tries > 8) break; continue; }
    const pts = best.outline.map(best.put), halo = ribbon(even(pts, 0.002, 0.01), k => fine * 0.62 * min(1, k * 7, (1 - k) * 7) ** 0.8); // cut free of the stem it leaves
    layers.push({ ink: true, paths: [halo] }, { ink: false, paths: [pts] }, { ink: true, paths: best.marks(fine / best.score).map(m => m.map(best.put)) });
    mark(pts); taken.push(pts); grown.push(best); roots.push(best.k);
  }
  return { layers, inner: edgeIn, grown: grown.length };
}
