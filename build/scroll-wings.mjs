// Seven bird's wings that turn about one point, all the same way round: a turned figure, not a mirrored one.
//
// A wing is drawn once, in terms of its own share of the circle: how far out it is (0 to 1), and how far across from its
// leading edge to the next wing's (0 to 1). Its arm runs straight out from the middle; past that, the whole share then sweeps round as it goes out, so that however the wings are
// swept, none can touch the next. wings({ detail, sweep, count }) → { outline, cuts }, both lists of [out, turn (radians)]:
// whoever draws it says where that lies, so the point can be opened to hold a hole;
// open is how wide that is, to the wing's length, so that the arms are no fatter for it.

const { PI, min, max, ceil, hypot } = Math;
const lerp = (a, b, k) => a + (b - a) * k;

// A smooth line through points, by Catmull and Rom's rule.
const through = (p, m = 8) => p.slice(0, -1).flatMap((b, i) => {
  const a = p[max(0, i - 1)], c = p[i + 1], d = p[min(p.length - 1, i + 2)];
  return Array.from({ length: m }, (_, q) => { const t = q / m; return [0, 1].map(o => 0.5 * (2 * b[o] + (c[o] - a[o]) * t + (2 * a[o] - 5 * b[o] + 4 * c[o] - d[o]) * t * t + (3 * b[o] - a[o] - 3 * c[o] + d[o]) * t * t * t)); });
}).concat([p.at(-1)]);

// The tips of its feathers, from the longest, at the wing's own tip, in to the shortest by its root; and where on the arm
// each comes from.
const TIPS = [[1, 0.2], [0.975, 0.46], [0.91, 0.68], [0.82, 0.84], [0.715, 0.91], [0.61, 0.9], [0.51, 0.8]];
const FROM = [[0.66, 0.15], [0.62, 0.19], [0.57, 0.23], [0.51, 0.27], [0.45, 0.3], [0.39, 0.33], [0.33, 0.36]];

export function wings({ detail = 0.02, sweep = 1.25, count = 7, open = 0 } = {}) {
  const share = (2 * PI) / count, outline = [], cuts = [];
  const few = detail > 0.055 ? [0, 2, 4, 6] : detail > 0.038 ? [0, 1, 3, 4, 6] : [0, 1, 2, 3, 4, 5, 6], tips = few.map(i => TIPS[i]), from = few.map(i => FROM[i]), n = tips.length;
  const slim = o => lerp(o / (o + open), 1, min(1, max(0, (o - 0.2) / 0.5)));
  const place = (out, across, w) => [out, (w + (0.3 + (across - 0.3) * slim(out)) * 0.95) * share + sweep * max(0, (out - 0.28) / 0.72) ** 1.5];
  // The side of a feather: from the arm, bowed, to its tip.
  const side = (a, b, k) => { const bow = 0.1 * 4 * k * (1 - k); return [lerp(a[0], b[0], k) + bow * 0.35, lerp(a[1], b[1], k) - bow]; };
  const mid = (list, i) => [(list[i][0] + list[i + 1][0]) / 2, (list[i][1] + list[i + 1][1]) / 2];
  const wing = [...through([[0.07, -0.12], [0.1, 0.0], [0.15, 0.1], [0.23, 0.15], [0.34, 0.135], [0.46, 0.09], [0.6, 0.055], [0.8, 0.05], [0.94, 0.075]])];
  const notch = i => side(mid(from, i), mid(tips, i), 0.86);
  tips.forEach((t, i) => {
    // Round at the end: half an oval between its two notches, leaning toward the wing's tip.
    const b = i ? notch(i - 1) : [0.94, 0.075], a = i < n - 1 ? notch(i) : [0.37, 0.52], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (let k = i ? 1 : 0; k <= 14; k++) { const q = (k / 14) * PI; wing.push([0, 1].map(o => c[o] + ((b[o] - a[o]) / 2) * Math.cos(q) + (t[o] - c[o]) * Math.sin(q) ** 0.85)); }
  });
  wing.push(...through([[0.37, 0.52], [0.23, 0.45], [0.15, 0.5], [0.1, 0.6], [0.07, 0.72]], 6).slice(1));
  const stroke = (line, h) => { // half as wide as h says, in the wing's own terms made even
    const m = line.length - 1, l = [], r = [];
    line.forEach(([o, a], i) => {
      const p = line[max(0, i - 1)], q = line[min(m, i + 1)], s = share * max(0.05, o), dx = q[0] - p[0], dy = (q[1] - p[1]) * s, d = hypot(dx, dy) || 1, w = h(i / m);
      l.push([o - (dy / d) * w, a + ((dx / d) * w) / s]); r.push([o + (dy / d) * w, a - ((dx / d) * w) / s]);
    });
    return [...l, ...r.reverse()];
  };
  const marks = [];
  for (let i = 0; i < n - 1; i++) { // between feathers, a cut that opens into the notch
    const a = mid(from, i), b = mid(tips, i), wide = max(0.013, detail * 0.45);
    marks.push(stroke(Array.from({ length: 16 }, (_, k) => side(a, b, lerp(0.12, 0.9, k / 15))), k => wide * (0.18 + 0.82 * k ** 1.5)));
  }
  if (detail < 0.03) tips.forEach((t, i) => i && marks.push(stroke(Array.from({ length: 12 }, (_, k) => side(from[i], t, lerp(0.42, 0.86, k / 11))), k => max(0.005, detail * 0.22) * Math.sin(PI * min(1, k * 1.2 + 0.05)) ** 0.7))); // a quill down each
  // The short feathers that cover the roots of the long ones: a row of scallops below the arm, one over each.
  if (detail < 0.045) for (let i = 0; i < n; i++) {
    const at = j => (j < 0 ? [from[0][0] + 0.06, from[0][1] - 0.05] : j > n - 2 ? [from[n - 1][0] - 0.03, from[n - 1][1] + 0.02] : side(mid(from, j), mid(tips, j), 0.1)), a = at(i - 1), b = at(i), t = side(from[i], tips[i], 0.1 + 0.085 / hypot(tips[i][0] - from[i][0], (tips[i][1] - from[i][1]) * share * 0.5));
    marks.push(stroke(Array.from({ length: 13 }, (_, k) => { const q = (k / 12) * PI; return [0, 1].map(o => (a[o] + b[o]) / 2 + ((a[o] - b[o]) / 2) * Math.cos(q) + (t[o] - (a[o] + b[o]) / 2) * Math.sin(q)); }), k => max(0.0065, detail * 0.3) * Math.sin(PI * (0.08 + 0.84 * k)) ** 0.6));
  }
  for (let w = 0; w < count; w++) {
    outline.push(...wing.map(([o, a]) => place(o, a, w)));
    const [a, b] = [outline.at(-1), place(wing[0][0], wing[0][1], w + 1)]; // round the middle to the next
    for (let k = 1; k < 6; k++) outline.push([a[0], lerp(a[1], b[1], k / 6)]);
    cuts.push(...marks.map(m => m.map(([o, a]) => place(o, a, w))));
  }
  return { outline, cuts };
}
