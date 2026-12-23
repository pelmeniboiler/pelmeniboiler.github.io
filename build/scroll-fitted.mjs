// Motifs made to the measure of the place they stand in, and bands to go round a border. No scroll in these: how far there is
// ground in each direction is asked for, and they are drawn to that.
//
//   star      pointed petals, each reaching as far as there is ground, for a hollow between scrolls
//   palmette  a fan of lances on a border
//   bloom     half a flower on a border, its petals broad and veined
//   check     diamonds, a dot in each, for a corner that the scrolls leave
//   borders   leaves, beads, teeth: one after another along a band, a whole number of them from corner to corner
import { curve } from './scroll-anatomy.mjs';

const { PI, sin, cos, min, max, hypot, floor, ceil, round, abs, atan2 } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const many = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n, i));
const ring = (c, r, n = 36) => many(n - 1, (_, i) => [c[0] + r * cos((i / n) * 2 * PI), c[1] + r * sin((i / n) * 2 * PI)]);
const hoop = (c, r, w, n = 40) => { const at = q => many(n, k => [c[0] + q * cos(k * 2 * PI), c[1] + q * sin(k * 2 * PI)]); return [...at(r + w), ...at(r - w).reverse()]; };
export const stroke = (pts, h) => {
  const n = pts.length - 1, side = way => pts.map((p, i) => { const a = pts[max(0, i - 1)], b = pts[min(n, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1, w = way * h(i / n); return [p[0] - ((b[1] - a[1]) / d) * w, p[1] + ((b[0] - a[0]) / d) * w]; });
  return [...side(1), ...side(-1).reverse()];
};

// Petals out of c: [direction, length, half width] each, and how far out they part. shape: how wide it is on the way.
const LANCE = [[0.36, 0.84], [0.58, 1], [0.8, 0.66], [0.92, 0.3]], POINTED = [[0.42, 0.98], [0.62, 0.86], [0.82, 0.45]], ROUND = [[0.5, 0.78], [0.7, 1], [0.87, 0.84], [0.965, 0.42]];
function petals(c, list, part, closed, shape) {
  const at = (a, along, over) => [c[0] + cos(a) * along - sin(a) * over, c[1] + sin(a) * along + cos(a) * over], out = [];
  list.forEach(([a, l, w], i) => {
    const before = i || closed ? list[(i + list.length - 1) % list.length][0] : a - 0.5, turn = ((a - before + 5 * PI) % (2 * PI)) - PI, valley = at(a - turn / 2, part, 0);
    const after = i < list.length - 1 || closed ? list[(i + 1) % list.length][0] : a + 0.5, turn2 = ((after - a + 5 * PI) % (2 * PI)) - PI, valley2 = at(a + turn2 / 2, part, 0);
    const side = s => shape.map(([q, v]) => at(a, max(part * 1.05, l * q), s * w * v)), tip = at(a, l, 0);
    out.push(...curve([valley, ...side(-1), tip], 6).slice(0, -1), ...curve([tip, ...side(1).reverse(), valley2], 6).slice(0, -1));
  });
  return out;
}
const veined = (c, [a, l, w], from, fine, many = 1) => {
  const at = (q, over) => [c[0] + cos(a) * l * q - sin(a) * over, c[1] + sin(a) * l * q + cos(a) * over], marks = [stroke([[from / l, 0], [0.4, 0], [0.62, 0], [0.82, 0]].map(([q, v]) => at(q, v)), k => fine * 0.5 * (1 - k) ** 0.6)];
  if (many > 1 && w > fine * 2.6) for (const s of [1, -1]) {
    marks.push(stroke(curve([at(lerp(from / l, 0.5, 0.35), s * w * 0.18), at(0.5, s * w * 0.46), at(0.68, s * w * 0.42)], 6), k => fine * 0.34 * (1 - k) ** 0.6));
    if (w > fine * 5) marks.push(stroke(curve([at(lerp(from / l, 0.5, 0.6), s * w * 0.4), at(0.5, s * w * 0.72), at(0.6, s * w * 0.72)], 6), k => fine * 0.28 * (1 - k) ** 0.6));
  }
  return marks;
};
const heart = (c, r, fine) => ({ paper: [ring(c, r)], ink: [hoop(c, r, fine * 0.55), ...(r > fine * 2.6 ? [ring(c, max(fine * 0.5, r * 0.3), 20)] : [])] });

// ray(a): how far there is ground from c that way. Null if there is nothing there worth filling.
export function star(c, ray, { fine, rnd, most }) {
  const rays = many(119, (_, i) => min(most, ray((i / 120) * 2 * PI))), at = a => rays[((round((a / (2 * PI)) * 120) % 120) + 120) % 120];
  let best = null;
  for (const n of [4, 5, 6]) for (let q = 0; q < 20; q++) {
    const step = (2 * PI) / n, turn = (q / 20) * step, list = many(n - 1, (_, i) => { // each looks a little to either side for the longest way
      let a = i * step + turn; for (const o of [-0.16, -0.08, 0.08, 0.16]) if (at(i * step + turn + o * step) > at(a) * 1.04) a = i * step + turn + o * step; return [a, at(a)]; });
    const short = min(...list.map(p => p[1])), score = short * 1.2 + list.reduce((s, p) => s + p[1], 0) / n - (n - 4) * most * 0.02;
    if (!best || score > best.score) best = { score, list, short, step };
  }
  const { short, step } = best, part = short * 0.36, r = max(fine * 1.7, short * 0.15);
  if (short < fine * 6) return null;
  const list = best.list.map(([a, l]) => { l = min(l, short * 2.1); return [a, l, min(l * 0.24, max(short * 0.3, l * 0.17), Math.tan(step / 2) * short * 0.62)]; });
  return { body: petals(c, list, part, true, POINTED), list, marks: [...list.flatMap(p => veined(c, p, r * 1.2, fine, 2)), ...list.map((p, i) => { const q = list[(i + 1) % list.length], turn = ((q[0] - p[0] + 5 * PI) % (2 * PI)) - PI, a = p[0] + turn / 2; return stroke([[r * 1.1], [part * 1.04]].map(([d]) => [c[0] + d * cos(a), c[1] + d * sin(a)]), k => fine * (0.3 + 0.4 * k)); })], heart: heart(c, r, fine) };
}

// On a border: c its foot, up the way it stands (radians).
export function palmette(c, up, ray, { fine, tall }) {
  const n = 9, list = many(n - 1, k => { const a = up + lerp(-1.4, 1.4, k), l = min(tall * (0.84 + 0.16 * cos((k - 0.5) * PI)), ray(a)); return [a, l, min(l * 0.13, l * Math.tan(1.4 / (n - 1)) * 0.6)]; });
  if (min(...list.map(p => p[1])) < tall * 0.5 || tall < fine * 11) return null;
  const part = tall * 0.27, cup = max(fine * 2, tall * 0.17), marks = [];
  list.forEach((p, i) => { marks.push(...veined(c, p, cup * 1.35, fine, 1)); if (i) { const a = (p[0] + list[i - 1][0]) / 2; marks.push(stroke([cup * 1.1, part * 1.03].map(d => [c[0] + d * cos(a), c[1] + d * sin(a)]), k => fine * (0.25 + 0.3 * k))); } });
  const arch = (r, w) => stroke(many(24, k => { const a = up + lerp(-1.75, 1.75, k); return [c[0] + r * cos(a), c[1] + r * sin(a)]; }), () => w);
  return { body: onBorder(c, up, petals(c, list, part, false, LANCE), cup), list, marks: [...marks, arch(cup, fine * 0.45), ...(cup > fine * 2.6 ? [arch(cup * 0.6, fine * 0.35)] : [])] };
}
export function bloom(c, up, ray, { fine, tall }) {
  const n = 5, list = many(n - 1, k => { const a = up + lerp(-1.24, 1.24, k), l = min(tall * (0.86 + 0.14 * cos((k - 0.5) * PI)), ray(a)); return [a, l, l * 0.235]; });
  if (min(...list.map(p => p[1])) < tall * 0.5 || tall < fine * 9) return null;
  const part = tall * 0.46, r = max(fine * 2, tall * 0.17), marks = [];
  list.forEach((p, i) => { marks.push(...veined(c, p, r * 1.4, fine, 2)); if (i) { const a = (p[0] + list[i - 1][0]) / 2; marks.push(stroke([r * 1.15, part * 1.02].map(d => [c[0] + d * cos(a), c[1] + d * sin(a)]), k => fine * (0.3 + 0.5 * k))); } });
  const mid = [c[0] + cos(up) * r * 0.55, c[1] + sin(up) * r * 0.55];
  return { body: onBorder(c, up, petals(c, list, part, false, ROUND), r), list, marks, heart: heart(mid, r * 0.95, fine) };
}
// Its ends are brought straight down to the border it stands on.
const onBorder = (c, up, pts, foot) => { const over = p => (p[0] - c[0]) * cos(up) + (p[1] - c[1]) * sin(up), low = pts.map(p => { const h = over(p); return h < 0 ? [p[0] - h * cos(up), p[1] - h * sin(up)] : p; }), side = s => [c[0] - sin(up) * foot * s, c[1] + cos(up) * foot * s]; return [side(-1), ...low, side(1)]; };

// Diamonds over a box, to be clipped: lines and dots.
export function check([x0, y0, x1, y1], turn, wide, fine) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, far = hypot(x1 - x0, y1 - y0) / 2 + wide, n = ceil(far / wide), lean = 1.12, out = [], at = (a, along, over) => [cx + cos(a) * along - sin(a) * over, cy + sin(a) * along + cos(a) * over];
  const a = turn + lean / 2, b = turn - lean / 2;
  for (const dir of [a, b]) for (let i = -n; i <= n; i++) out.push(stroke([at(dir, -far, i * wide), at(dir, far, i * wide)], () => fine * 0.42));
  const s = wide / sin(lean); // from one crossing to the next
  for (let i = -n * 2; i <= n * 2; i++) for (let j = -n * 2; j <= n * 2; j++) { const x = cx + ((i + 0.5) * cos(a) + (j + 0.5) * cos(b)) * s, y = cy + ((i + 0.5) * sin(a) + (j + 0.5) * sin(b)) * s; if (x > x0 && x < x1 && y > y0 && y < y1) out.push(ring([x, y], fine * 0.5, 10)); }
  return out;
}

// ---- borders ----
// Each a unit, in how far along (0 to 1) and how far in (0 the border, 1 the inner edge): white shapes, and cuts in them.
const UNITS = {
  leaves: { long: 0.8, paper: [[...curve([[0.36, 0.08], [0.12, 0.26], [0.04, 0.5], [0.14, 0.7], [0.32, 0.76], [0.5, 0.92]], 6), ...curve([[0.5, 0.92], [0.68, 0.76], [0.86, 0.7], [0.96, 0.5], [0.88, 0.26], [0.64, 0.08]], 6)], [[0.0, 0.92], [-0.09, 0.93], [-0.045, 0.84], [0, 0.72], [0.045, 0.84], [0.09, 0.93]]], ink: [[[0.5, 0.1], [0.5, 0.72], 0.9], [[0.4, 0.12], [0.24, 0.6], 0.6], [[0.6, 0.12], [0.76, 0.6], 0.6]] },
  beads: { long: 1.3, paper: [curve([[0.5, 0.14], [0.18, 0.22], [0.05, 0.5], [0.18, 0.78], [0.5, 0.86], [0.82, 0.78], [0.95, 0.5], [0.82, 0.22], [0.5, 0.14]], 6)], ink: [[[0.24, 0.66], [0.76, 0.66], 0.7, 0.12], [[0.32, 0.5], [0.68, 0.5], 0.5, 0.12]] },
  teeth: { long: 0.62, paper: [[[0.0, 0.1], [1, 0.1], [0.5, 0.9]]], ink: [[[0.3, 0.12], [0.5, 0.7], 0.5], [[0.52, 0.12], [0.58, 0.55], 0.5], [[0.72, 0.12], [0.68, 0.42], 0.5]] },
};
export const BORDERS = Object.keys(UNITS);
// Along the outline: a band so wide, on its inside. inward tells which side that is.
export function banded(name, outline, wide, fine, inside) {
  const unit = UNITS[name], n = outline.length, side = i => { const [a, b] = [outline[i % n], outline[(i + 1) % n]], d = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d, d]; };
  const long = many(n - 1, (_, i) => i).reduce((a, i) => (side(i)[2] > side(a)[2] ? i : a), 0), [u, v, d] = side(long), m = [outline[long][0] + (u * d) / 2, outline[long][1] + (v * d) / 2], way = inside(m[0] - v * wide * 0.01, m[1] + u * wide * 0.01) ? 1 : -1;
  const turn = i => { const [a, b] = side((i + n - 1) % n), [c, e] = side(i); return atan2(a * e - b * c, a * c + b * e) * way; }, corners = many(n - 1, (_, i) => i).filter(i => abs(turn(i)) > 0.6), paper = [], ink = [];
  const runs = corners.length ? corners.map((c, k) => [c, corners[(k + 1) % corners.length] + (k + 1 === corners.length ? n : 0)]) : [[0, n]];
  for (const [from, to] of runs) {
    const pts = [], far = [0]; for (let i = from; i <= to; i++) pts.push(outline[i % n]);
    for (let i = 1; i < pts.length; i++) far.push(far[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const at = s => { let i = 1; while (i < far.length - 1 && far[i] < s) i++; const k = (s - far[i - 1]) / (far[i] - far[i - 1] || 1); return [0, 1].map(o => lerp(pts[i - 1][o], pts[i][o], k)); };
    const cut = i => (corners.length ? max(0, wide * Math.tan(max(0, turn(i % n)) / 2)) + wide * 0.04 : 0), s0 = cut(from), s1 = far.at(-1) - cut(to), count = round((s1 - s0) / (wide * unit.long));
    if (count < 1) continue;
    const step = (s1 - s0) / count, put = (i, [q, h]) => { const s = s0 + (i + q) * step, w = wide * 0.35, a = at(max(corners.length ? 0 : -1e9, s - w)), b = at(min(far.at(-1), s + w)), d = hypot(b[0] - a[0], b[1] - a[1]) || 1, p = at(s); return [p[0] - ((b[1] - a[1]) / d) * way * h * wide, p[1] + ((b[0] - a[0]) / d) * way * h * wide]; };
    for (let i = 0; i < count; i++) {
      for (const p of unit.paper) paper.push(p.map(q => put(i, q)));
      if (wide > fine * 6) for (const [a, b, w, bow = 0] of unit.ink) ink.push(stroke(many(8, k => put(i, [lerp(a[0], b[0], k), lerp(a[1], b[1], k) + bow * sin(PI * k)])), k => fine * 0.6 * w * (bow ? sin(PI * lerp(0.08, 0.92, k)) : (1 - k) ** 0.6 + 0.05)));
    }
  }
  for (const i of corners) if (turn(i) > 0) { // a stud in each corner
    const [a, b] = side((i + n - 1) % n), [c, e] = side(i), x = c - a, y = e - b, l = hypot(x, y) || 1, off = (wide * 0.5) / cos(turn(i) / 2), p = [outline[i][0] + (x / l) * off, outline[i][1] + (y / l) * off];
    paper.push(ring(p, wide * 0.3)); ink.push(hoop(p, wide * 0.17, fine * 0.4));
  }
  return { paper, ink };
}
