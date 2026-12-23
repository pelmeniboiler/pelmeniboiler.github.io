// The anatomy of one English scroll.
//
// Measured from an engraver's construction sheet for scrolls with no background, every edge of it: the sheet's stages
// were unrolled along the line, and each cut's two sides read off. t is degrees along the line, 0 where the scroll's
// circle is touched by its parent's, more going in; u the depth across the lane, 0 at the line and 1 at the next coil
// in. In the eye, where there is no lane left, x and y, the circle's radius 1.
//
//   line    the backbone, one stroke from the tail to the eye
//   leaf    comes off the backbone, swells across the lane, and rolls over at the coil in two lobes. The leaves are the
//           scroll: they fill the lane, and nothing lies between them but a cut
//   cut     the shadow of one leaf on the next. It starts as a hair along the backbone, up to a quarter turn before,
//           swells to a head two thirds of the way in, and is undercut to a narrow neck: the undercut is the next
//           leaf's round tip. far is the edge of the leaf before it, near of the one after
//   thorn   the claw between a leaf's two lobes: its foot spread along the coil, its point leaning back over the first
//   veins   run from a leaf's root round into its tip, and hook back there as the cut behind them does. Dark at the
//           root, under the leaf before, and at the coil; bare where the leaf swells into the light
//   eye     the lane curls over in a little ball; the last cut goes up behind it and thins to a hook

const { min, max, sin, cos, atan2, PI, sqrt, hypot, exp, ceil } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => min(b, max(a, x));
export const DEG = PI / 180;

// The line is a growth spiral: its bend only ever tightens, going in, as a shell's does. The logarithm of the bend, by the
// turns made since the foot of the tail, fitted to the sheet's line (it lies within a twentieth of it).
const BEND = [-0.70585, 1.9806, -1.10703, 0.43226], START = [-0.62895, -1.78937, -0.02035], TURNS = 12.96712 / (2 * PI);

const CUTS = [
  { far: [[-108, 0.11], [-103, 0.17], [-101, 0.25], [-99.5, 0.33], [-99, 0.42], [-98, 0.5], [-98, 0.6], [-99, 0.68], [-102, 0.75], [-107, 0.8], [-111.5, 0.84], [-115, 0.9], [-116, 0.96], [-114, 1.01]],
    near: [[-108, 0.11], [-98.5, 0.2], [-96, 0.28], [-93.5, 0.36], [-91.5, 0.45], [-90, 0.54], [-89, 0.63], [-90.5, 0.7], [-93.5, 0.755], [-99, 0.79], [-105.5, 0.83], [-109, 0.87], [-109.5, 0.92], [-107, 0.965], [-100, 0.99]] },
  { far: [[-79, 0.15], [-68, 0.22], [-62, 0.31], [-59.5, 0.38], [-57.5, 0.46], [-56, 0.54], [-53.5, 0.62], [-52, 0.7], [-52, 0.78], [-52.5, 0.86], [-55, 0.92], [-59, 0.97], [-63, 1]],
    near: [[-79, 0.15], [-66, 0.22], [-57, 0.31], [-50, 0.38], [-47, 0.44], [-43.5, 0.5], [-40, 0.58], [-37, 0.64], [-35, 0.7], [-36.5, 0.75], [-41, 0.79], [-45.5, 0.83], [-47, 0.88], [-46.5, 0.94], [-43, 1]] },
  { far: [[-38, 0.14], [-25, 0.18], [-18, 0.22], [-12, 0.27], [-8, 0.32], [-4, 0.36], [0, 0.4], [5, 0.49], [8, 0.53], [11, 0.58], [14, 0.62], [17, 0.66], [21, 0.7], [23, 0.76], [25, 0.83], [26, 0.9], [23.5, 0.955], [19, 1]],
    near: [[-38, 0.14], [-21, 0.185], [-11, 0.23], [-4.5, 0.27], [1, 0.32], [9, 0.36], [16, 0.4], [22, 0.45], [27, 0.49], [31, 0.53], [35, 0.58], [40, 0.62], [43, 0.66], [44.5, 0.7], [44, 0.75], [41.5, 0.79], [38.5, 0.83], [38, 0.9], [39.5, 0.96], [44, 1]] },
  { far: [[25, 0.2], [48, 0.232], [62, 0.262], [74, 0.32], [82, 0.36], [88, 0.4], [93, 0.45], [97, 0.49], [101, 0.53], [105, 0.58], [108, 0.64], [111, 0.7], [113.5, 0.76], [114.5, 0.83], [113.5, 0.89], [110.5, 0.94], [103, 1]],
    near: [[25, 0.2], [52, 0.237], [71, 0.27], [83, 0.32], [93, 0.36], [102, 0.4], [111, 0.45], [119, 0.49], [123, 0.53], [126, 0.6], [128, 0.66], [126, 0.72], [124, 0.78], [124, 0.85], [126.5, 0.93], [132, 1]] },
  { far: [[104, 0.1], [131, 0.145], [139, 0.19], [147, 0.23], [153, 0.275], [157, 0.32], [160, 0.36], [163, 0.42], [166, 0.5], [169.5, 0.58], [172, 0.66], [174, 0.75], [174.5, 0.81], [172.5, 0.87], [168, 0.93], [159, 1]],
    near: [[104, 0.1], [140, 0.15], [148, 0.19], [156, 0.23], [163, 0.27], [171, 0.32], [176, 0.36], [180, 0.42], [185, 0.49], [187, 0.56], [186, 0.62], [183.5, 0.67], [182, 0.73], [182, 0.8], [182, 0.86], [184, 0.93], [190, 1]] },
];
// The last cut, read in the eye itself: up to the eye it has a lane, after that x and y.
const EYE = {
  far: { lane: [[165, 0.2], [190, 0.235], [215, 0.275], [238, 0.325]], page: [[-0.25, 0.262], [-0.165, 0.24], [-0.115, 0.205], [-0.1, 0.165], [-0.11, 0.135], [-0.138, 0.102]] },
  ball: [[-0.145, 0.055], [-0.11, 0.077], [-0.078, 0.08], [-0.05, 0.064], [-0.037, 0.03], [-0.04, -0.02], [-0.055, -0.06], [-0.05, -0.1], [-0.012, -0.145], [0.05, -0.162], [0.12, -0.14], [0.19, -0.08]],
  near: { lane: [[165, 0.2], [200, 0.23], [225, 0.265], [243, 0.303]], page: [[-0.25, 0.296], [-0.15, 0.286], [-0.05, 0.25], [0.01, 0.2], [0.035, 0.15], [0.045, 0.08], [0.04, 0.02], [0.02, -0.035], [-0.004, -0.075], [0.002, -0.118], [0.05, -0.147], [0.12, -0.133], [0.19, -0.08]] },
  // the leaf's own veins there, from under the ball out along the lane, and one inside the curl: [half width, points]
  veins: [
    [0.005, [[-0.185, 0.093], [-0.28, 0.09], [-0.37, 0.06]]],
    [0.0052, [[-0.12, 0.128], [-0.27, 0.13], [-0.42, 0.065]]],
    [0.0055, [[-0.105, 0.163], [-0.27, 0.168], [-0.43, 0.098]]],
    [0.006, [[-0.105, 0.2], [-0.28, 0.206], [-0.45, 0.132]]],
    [0.0095, [[0.03, -0.04], [0.09, -0.02], [0.13, 0.03], [0.145, 0.1], [0.125, 0.19], [0.07, 0.27], [-0.02, 0.33], [-0.12, 0.355]]],
    [0.0065, [[0.035, 0], [0.075, 0.03], [0.098, 0.1], [0.085, 0.17], [0.04, 0.24], [-0.04, 0.3], [-0.11, 0.322]]],
    [0.0045, [[0.04, 0.04], [0.066, 0.1], [0.055, 0.165], [0.015, 0.23]]],
    [0.006, [[-0.05, 0.02], [-0.095, 0.0], [-0.128, -0.05], [-0.125, -0.1], [-0.098, -0.15]]],
  ],
};
// [the first lobe's edge, from the coil to the point], [the second's, from the point to the coil]
const THORNS = [
  [[[-98, 1], [-90, 0.955], [-84.5, 0.92], [-81, 0.87], [-78, 0.75]], [[-78, 0.75], [-79.5, 0.87], [-80, 0.94], [-76, 1]]],
  [[[-31, 1], [-25, 0.96], [-20, 0.92], [-16.5, 0.87], [-15.5, 0.81], [-18, 0.72]], [[-18, 0.72], [-13, 0.82], [-11.5, 0.88], [-10.5, 0.94], [-4, 1]]],
  [[[55, 1], [62, 0.96], [67, 0.92], [70, 0.87], [71, 0.81], [66, 0.65]], [[66, 0.65], [73.5, 0.8], [75, 0.87], [77, 0.93], [86, 1]]],
  [[[126, 1], [136, 0.94], [142, 0.9], [145.5, 0.85], [146, 0.79], [143.5, 0.65]], [[143.5, 0.65], [148, 0.8], [148.5, 0.88], [150, 0.94], [157, 1]]],
  [[[189, 1], [197, 0.93], [203, 0.88], [207, 0.83], [208, 0.77], [204, 0.63]], [[204, 0.63], [210.5, 0.78], [213, 0.84], [215, 0.9], [225, 1]]],
];

// Each leaf's veins at the root, from under the leaf before: darkest there, the tail's running on into its tip.
const ROOTS = [
  [[[-103, 0.13], [-91, 0.26], [-85, 0.4], [-83, 0.54], [-85, 0.68]], [[-98, 0.1], [-83, 0.23], [-75, 0.38], [-72.5, 0.5]], [[-90, 0.09], [-76, 0.2], [-69, 0.32], [-66, 0.42]]],
  [[[-73, 0.145], [-56, 0.235], [-43, 0.35], [-35, 0.48]], [[-68, 0.12], [-50, 0.185], [-35, 0.29], [-26, 0.42]], [[-58, 0.11], [-42, 0.155], [-28, 0.235], [-19, 0.33]]],
  [[[-26, 0.14], [0, 0.235], [22, 0.34], [40, 0.47]], [[-14, 0.14], [8, 0.22], [28, 0.31], [44, 0.42]], [[0, 0.15], [20, 0.22], [38, 0.31]]],
  [[[52, 0.2], [82, 0.27], [108, 0.375], [127, 0.5]], [[64, 0.19], [92, 0.255], [115, 0.345], [131, 0.45]], [[78, 0.185], [103, 0.245], [124, 0.335]]],
  [[[126, 0.1], [152, 0.17], [174, 0.28], [189, 0.42], [194, 0.56]], [[142, 0.125], [162, 0.2], [180, 0.285], [193, 0.39]]],
];

// Through a table without overshooting between its points (Fritsch and Carlson).
function smoothTable(points) {
  const n = points.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return x => {
    let i = 0;
    while (i < n - 2 && x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0], k = clamp((x - points[i][0]) / h, 0, 1), a = 1 - k;
    return points[i][1] * (1 + 2 * k) * a * a + points[i + 1][1] * k * k * (3 - 2 * k) + h * (m[i] * k * a * a - m[i + 1] * k * k * a);
  };
}
// The last curl, in the eye, is no spiral: it tucks round the ball. As measured, and joined on evenly.
const TUCK = smoothTable([[293, 0.432], [322, 0.373], [357, 0.331], [396, 0.3], [438, 0.28], [482, 0.268], [529, 0.24], [565, 0.2], [600, 0.148], [626, 0.117]]);
export const LINE_END = 626;
// Its distance from the eye by degrees round it, walked along the curve once, both ways from the foot.
const LINE = (() => {
  const walk = (to, n) => {
    const out = [], h = (to * 2 * PI) / n;
    let [x, y, a] = START;
    for (let i = 0; i <= n; i++) {
      out.push([x, y]);
      const v = (to * (i + 0.5)) / n, k = exp(BEND.reduceRight((sum, c) => sum * v + c, 0)), turn = a + h / 2;
      x += (cos(turn) / k) * h; y += (sin(turn) / k) * h; a += h;
    }
    return out;
  };
  const pts = [...walk(-0.2, 120).slice(1).reverse(), ...walk(TURNS, 1500)];
  let last = null;
  return pts.map(([x, y]) => { let t = atan2(y, x) / DEG; t += 360 * Math.round(((last ?? -150) - t) / 360); last = t; return [t, hypot(x, y)]; });
})();
export const LINE_START = LINE[0][0];
export const lineRadius = t => {
  let a = 0, b = LINE.length - 1;
  if (t <= LINE[0][0]) return LINE[0][1];
  const near = clamp((t - 320) / 110, 0, 1);
  if (near === 1) return TUCK(min(t, LINE_END));
  while (b - a > 1) { const m = (a + b) >> 1; if (LINE[m][0] <= t) a = m; else b = m; }
  const r = lerp(LINE[a][1], LINE[b][1], (t - LINE[a][0]) / (LINE[b][0] - LINE[a][0]));
  return near ? lerp(r, TUCK(t), near * near * (3 - 2 * near)) : r;
};

// A hand's line through measured points: close steps along them, evened over `by` on the page, the ends kept.
export function even(points, by, step = 0.006) {
  const p = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], n = max(1, ceil(hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 1; j <= n; j++) p.push([lerp(a[0], b[0], j / n), lerp(a[1], b[1], j / n)]);
  }
  const reach = ceil((by * 2.5) / step), last = p.length - 1;
  // Past an end the line goes on as it came, turned about the end, which so stays where it is.
  const long = last + 1 + 2 * reach, xs = new Float64Array(long), ys = new Float64Array(long), weigh = new Float64Array(2 * reach + 1);
  let all = 0;
  for (let j = -reach; j <= reach; j++) all += weigh[j + reach] = exp(-0.5 * ((j * step) / by) ** 2);
  for (let i = -reach; i <= last + reach; i++) {
    const end = i < 0 ? p[0] : p[last], q = i < 0 ? p[min(last, -i)] : i > last ? p[max(0, 2 * last - i)] : p[i], past = i < 0 || i > last;
    xs[i + reach] = past ? 2 * end[0] - q[0] : q[0]; ys[i + reach] = past ? 2 * end[1] - q[1] : q[1];
  }
  return p.map((_, i) => {
    let x = 0, y = 0;
    for (let j = 0; j < weigh.length; j++) { x += xs[i + j] * weigh[j]; y += ys[i + j] * weigh[j]; }
    return [x / all, y / all];
  });
}

// Through every point, turning evenly at each (Catmull and Rom, by the distance between them).
function roundish(p) {
  const far = (a, b) => max(1e-6, hypot((a[0] - b[0]) / 60, a[1] - b[1]) ** 0.5);
  return x => {
    const i = clamp(Math.floor(x), 0, p.length - 2), k = x - i, b = p[i], c = p[i + 1];
    const a = p[i - 1] ?? [2 * b[0] - c[0], 2 * b[1] - c[1]], d = p[i + 2] ?? [2 * c[0] - b[0], 2 * c[1] - b[1]];
    const [u, v, w] = [far(a, b), far(b, c), far(c, d)];
    return [0, 1].map(o => {
      const m = v * ((b[o] - a[o]) / u - (c[o] - a[o]) / (u + v) + (c[o] - b[o]) / v), n = v * ((c[o] - b[o]) / v - (d[o] - b[o]) / (v + w) + (d[o] - c[o]) / w), j = 1 - k;
      return b[o] * (1 + 2 * k) * j * j + c[o] * k * k * (3 - 2 * k) + m * k * j * j - n * k * k * j;
    });
  };
}
const smoothly = pts => { const bend = roundish(pts), n = (pts.length - 1) * 12; return Array.from({ length: n + 1 }, (_, i) => bend(i / 12)); };

// A curve through points on the page, by John Hobby's method (METAFONT's), which bends as evenly as it can. (The curves
// were once smoothed on the unrolled lane; rolled up again they dented.)
export function curve(points, steps = 12) {
  const n = points.length - 1, d = [], turn = [0];
  for (let i = 0; i < n; i++) d.push([points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]]);
  const len = d.map(v => hypot(...v) || 1e-9);
  for (let i = 1; i < n; i++) turn.push(atan2(d[i - 1][0] * d[i][1] - d[i - 1][1] * d[i][0], d[i - 1][0] * d[i][0] + d[i - 1][1] * d[i][1]));
  turn.push(0);
  const c = [1], e = [-turn[1]], th = new Array(n + 1);
  for (let i = 1; i < n; i++) {
    const a = 1 / len[i - 1], b = 1 / len[i], q = 2 * a + 2 * b - a * c[i - 1];
    c.push(b / q); e.push((-2 * a * turn[i] - b * turn[i + 1] - a * e[i - 1]) / q);
  }
  th[n] = n > 1 ? -e[n - 1] / (1 - c[n - 1]) : 0;
  for (let i = n - 1; i >= 0; i--) th[i] = n > 1 ? e[i] - c[i] * th[i + 1] : 0;
  const pull = (a, b) => (2 + sqrt(2) * (sin(a) - sin(b) / 16) * (sin(b) - sin(a) / 16) * (cos(a) - cos(b))) / (3 * (1 + 0.5 * (sqrt(5) - 1) * cos(a) + 0.5 * (3 - sqrt(5)) * cos(b)));
  const turned = ([x, y], a, k) => [k * (x * cos(a) - y * sin(a)), k * (x * sin(a) + y * cos(a))], out = [];
  for (let i = 0; i < n; i++) {
    const a = th[i], b = -turn[i + 1] - th[i + 1], u = turned(d[i], a, pull(a, b)), v = turned(d[i], -b, pull(b, a));
    const [p, z] = [points[i], points[i + 1]], q = [p[0] + u[0], p[1] + u[1]], r = [z[0] - v[0], z[1] - v[1]];
    for (let s = 0; s < steps; s++) {
      const k = s / steps, j = 1 - k;
      out.push([0, 1].map(o => j ** 3 * p[o] + 3 * j * j * k * q[o] + 3 * j * k * k * r[o] + k ** 3 * z[o]));
    }
  }
  out.push(points[n].slice());
  return out;
}

// The few of many points that tell a line's shape, to within `off` (Douglas and Peucker): the ends and the turns, without the
// tremble of the hand that drew it or of the measuring.
function turns(p, off) {
  const [a, b] = [p[0], p.at(-1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
  let most = off, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const h = Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / d; if (h > most) { most = h; at = i; } }
  return at ? [...turns(p.slice(0, at + 1), off).slice(0, -1), ...turns(p.slice(at), off)] : [a, b];
}
const drawn = (pts, by, off = 0.011) => even(curve(turns(pts, off)), by);

// The one bend that lies nearest to measured points: t as a cubic in u, by least squares.
function single(points) {
  const n = 4, m = Array.from({ length: n }, (_, r) => [...Array.from({ length: n }, (_, c) => points.reduce((a, [, u]) => a + u ** (r + c), r === c ? 1e-6 : 0)), points.reduce((a, [t, u]) => a + t * u ** r, 0)]);
  for (let i = 0; i < n; i++) for (let r = 0; r < n; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c]; }
  const k = m.map((row, i) => row[n] / row[i]);
  return u => k[0] + u * (k[1] + u * (k[2] + u * k[3]));
}

const flat = (t, u) => { const r = lerp(lineRadius(t), lineRadius(t + 360), u); return [r * cos(t * DEG), r * sin(t * DEG)]; };
// Back again: a line on the page, by degrees along the lane and depth in it, starting near the degree given.
const unrolled = (pts, near) => pts.map(([x, y]) => {
  const t = atan2(y, x) / DEG; near = t + 360 * Math.round((near - t) / 360);
  const a = lineRadius(near), b = lineRadius(near + 360);
  return [near, (a - hypot(x, y)) / (a - b)];
});
// The round end of a lobe between two edges, going in: the dark between it and the coil. Its sides and its end are one
// curve, without a corner, and it never touches the coil.
function tip(from, to, most = 0.3) {
  const a = from.slice().sort((p, q) => p[1] - q[1]), b = to.slice().sort((p, q) => p[1] - q[1]), t = (across(a, 0.88) + across(b, 0.88)) / 2;
  const deep = lineRadius(t) - lineRadius(t + 360), wide = Math.abs(across(b, 0.86) - across(a, 0.86)) * DEG * lineRadius(t + 330);
  const top = 1 - 0.042 / deep, low = min(most, (wide * 0.5) / deep), n = 28, edge = [], lead = min(0.16, 0.09 / deep);
  const side = (p, way, off = 0) => Array.from({ length: 9 }, (_, i) => { const u = top - low - lead * (way > 0 ? 1 - i / 9 : (i + 1) / 9); return flat(across(p, max(u, p[0][1])) + off, max(u, p[0][1])); });
  edge.push(...side(a, 1));
  for (let i = 0; i <= n; i++) {
    const w = 0.5 - 0.5 * cos((PI * i) / n), u = top - low * (1 - sqrt(max(0, 1 - (2 * w - 1) ** 2)));
    edge.push(flat(lerp(across(a, u), across(b, u), w), u));
  }
  edge.push(...side(b, -1));
  const out = even(edge, min(0.03, wide * 0.13), 0.005).filter((_, i, all) => i % 3 === 0 || i === all.length - 1);
  // And back outside the lobe: down the far edge to the coil, along it, and up the near one.
  const start = max(top - low - lead, a[0][1], b[0][1]), down = Array.from({ length: 12 }, (_, i) => lerp(start, 1, i / 11)), past = u => 1.2 * ((u - start) / (1 - start)) ** 1.5;
  for (const u of down) out.push(flat(across(b, u) + past(u), u));
  for (let i = 1; i < 10; i++) out.push(flat(lerp(across(b, 1) + 1.2, across(a, 1) - 1.2, i / 10), 1));
  for (const u of down.reverse()) out.push(flat(across(a, u) - past(u), u));
  return out;
}
// The sheet's page in the scroll's own terms: it stands turned, and winds the other way.
const TURN = 27.29296;
const page = ([x, y]) => { const a = (TURN - atan2(y, x) / DEG) * DEG, r = hypot(x, y); return [r * cos(a), r * sin(a)]; };

// ---- how the leaves are shared out ----
// No two scrolls of an engraver's have the same leaves. The cut the tail ends at, the last one and the eye stay as they
// were measured; between them stand more leaves or fewer, wider or narrower. A cut that stands between two measured ones is
// drawn between them, and what is in a leaf, its thorn and the veins at its root, keeps its place between the leaf's two
// edges at every depth, so nothing that lay clear of anything comes to cross it.
const EYEWARD = [...EYE.far.lane, [249, 0.36], [254, 0.42], [261, 0.5], [267, 0.6], [272, 0.7], [275, 0.8], [276, 1]];
const across = (pts, u) => { for (let i = 1; i < pts.length; i++) if (pts[i][1] >= u) return lerp(pts[i - 1][0], pts[i][0], clamp((u - pts[i - 1][1]) / (pts[i][1] - pts[i - 1][1] || 1), 0, 1)); return pts.at(-1)[0]; };
const between = (a, b, k) => { // two edges, depth for depth
  const deep = (p, w) => lerp(p[0][1], p.at(-1)[1], w), n = 17;
  return Array.from({ length: n }, (_, i) => { const w = i / (n - 1); return [lerp(across(a, deep(a, w)), across(b, deep(b, w)), k), lerp(deep(a, w), deep(b, w), k)]; });
};
const cutAt = (x, wide) => {
  const i = min(CUTS.length - 2, Math.floor(x)), k = x - i, c = { far: between(CUTS[i].far, CUTS[i + 1].far, k), near: between(CUTS[i].near, CUTS[i + 1].near, k) };
  const mid = (across(c.far, 0.6) + across(c.near, 0.6)) / 2, about = pts => pts.map(([t, u]) => [mid + (t - mid) * wide, u]);
  return { far: about(c.far), near: about(c.near) };
};
// The fewest leaves more than the sheet's, for each length of tail: a leaf wider than that has no shape.
export const FEWEST = [-1, 0, 0];
// The leaves of one scroll: cuts, thorns (a list for each leaf) and roots. leaves is how many more than on the sheet, less
// than none for fewer; rnd gives numbers from 0 to 1.
export function share(first, leaves, rnd) {
  const last = CUTS.length - 1, inner = max(0, last - first - 1 + leaves), wide = (last - first) / (inner + 1), at = [first];
  for (let i = 1; i <= inner; i++) at.push(first + wide * (i + (rnd() - 0.5) * 0.34));
  at.push(last);
  const cuts = at.map((x, i) => (i === 0 || i === at.length - 1 ? CUTS[x] : cutAt(x, lerp(1, wide, 0.7))));
  const thorns = [], roots = [];
  at.forEach((x, i) => {
    if (i === at.length - 1) { thorns.push([THORNS[last]]); roots.push(ROOTS[last]); return; }
    // The measured leaf that stands nearest lends what is in it.
    const like = clamp(Math.floor((x + at[i + 1]) / 2), first, last - 1), a = CUTS[like].near, b = CUTS[like + 1].far, c = cuts[i].near, d = cuts[i + 1].far;
    const place = (shift = 0, small = 1) => ([t, u]) => {
      const v = (t - across(a, u)) / (across(b, u) - across(a, u)) + shift, q = 1 - (1 - u) * small;
      return [across(c, q) + v * (across(d, q) - across(c, q)), q];
    };
    const size = (at[i + 1] - x), deep = 0.82 + rnd() * 0.26;
    const claw = (shift, small) => THORNS[like].map(side => side.map(place(shift, small)));
    // The last is the one the tip's veins lie up to. A wide leaf rolls over in three lobes, a narrow one now and then in one.
    thorns.push(size > 1.2 ? [claw(-0.24, deep * 0.72), claw(0.06, deep)] : size < 0.85 && rnd() < 0.3 ? [] : [claw(0, deep)]);
    roots.push(ROOTS[like].map(v => v.map(place())));
  });
  return { cuts, thorns, roots };
}
const SHEET = first => ({ cuts: CUTS.slice(first), thorns: THORNS.slice(first).map(t => [t]), roots: ROOTS.slice(first) });

// The curl's own end, round, out of the coil's line; in the scroll's own terms.
const CURL = [flat(574, 0), [-0.088, -0.107], [-0.05, -0.098], [-0.021, -0.072]];

// One scroll. pos(t, r) gives a point: t degrees, r in the circle's radii; it must keep shapes (turn, scale, mirror).
// unit is the circle's radius in pos's terms, centre is the line, [x, y, half width]; ink the cuts
// and thorns, hair the veins, as outlines. first is the cut the tail ends at: 0 has every leaf, 1 and 2 a shorter tail.
// detail is how heavy the veins are, and how few: 1 as on the sheet, 2 twice as thick and every other one, 0 none.
// leaves is how they are shared out, from share(); without it they are as on the sheet.
export function engraveScroll({ pos, unit = 1, detail = 1, tail = -100, first = 0, leaves = SHEET(first) }) {
  const out = ([x, y]) => pos(atan2(y, x) / DEG, hypot(x, y)), lane = pts => { // close steps in the lane, so that a long run bends with it
    const bend = roundish(pts), n = (pts.length - 1) * 12;
    return Array.from({ length: n + 1 }, (_, i) => flat(...bend(i / 12)));
  };
  const centre = [], ink = [], hair = [], veins = [];
  for (let i = 0; i <= 900; i++) { const t = lerp(tail, LINE_END - 5, i / 900); centre.push([...pos(t, lineRadius(t)), unit * lerp(0.0235, 0.018, clamp(t / 500, 0, 1)) * lerp(1, 0.4, clamp((t - LINE_END + 30) / 25, 0, 1))]); }

  const cuts = leaves.cuts.map(c => ({ far: drawn(even(lane(c.far), 0.03), 0.045, 0.016), near: drawn(even(lane(c.near), 0.028), 0.036, 0.014) }));
  cuts.forEach((c, i) => { if (i > 0 || tail <= -100) ink.push([...c.far, ...c.near.slice().reverse()].map(out)); });
  const { far, ball, near, veins: strands } = EYE;
  const eye = { far: drawn(smoothly([...far.lane.map(p => flat(...p)), ...far.page.map(page)]), 0.024, 0.004), ball: even(curve([...CURL, ...ball.slice(4).filter((_, i) => i % 2 === 0 || i > 5).map(page)]), 0.014), near: drawn(smoothly([...near.lane.map(p => flat(...p)), ...near.page.map(page)]), 0.024, 0.004) };
  ink.push([...eye.far, ...eye.ball, ...eye.near.slice().reverse()].map(out));
  cuts.push(eye);
  const thorns = leaves.thorns.flat().map(([lobe, under]) => ({ lobe: drawn(even(lane(lobe), 0.016), 0.014, 0.006), under: drawn(even(lane(under), 0.016), 0.014, 0.006), foot: Array.from({ length: 9 }, (_, i) => flat(lerp(under.at(-1)[0], lobe[0][0], i / 8), 1)) }));
  for (const { lobe, under, foot } of thorns) ink.push([...lobe, ...under, ...foot].map(out)); // its foot follows the coil
  // Every lobe ends round: from the leaf's near edge to the first thorn, thorn to thorn, and the last to the far edge.
  const tips = [];
  let from = 0;
  leaves.thorns.forEach((claws, i) => {
    const mine = thorns.slice(from, from += claws.length), about = claws.flat(2).concat(leaves.cuts[i].near).at(-1)[0];
    const sides = [unrolled(cuts[i].near, about), ...mine.flatMap(c => [unrolled(c.lobe, about), unrolled(c.under, about)]), unrolled(cuts[i + 1].far.slice(0, Math.ceil(cuts[i + 1].far.length * (i + 1 < leaves.cuts.length ? 1 : 0.97))), about - 30)];
    for (let k = 0; k < sides.length; k += 2) tips.push(tip(sides[k], sides[k + 1], i + 1 === leaves.cuts.length && k + 2 === sides.length ? 0.2 : 0.3).map(out));
  });
  const edges = [...cuts.flatMap(c => [c.far, c.near]), ...thorns.flatMap(t => [t.lobe, t.under])];
  if (!detail) return { centre, ink, tips, hair, veins, edges };

  // [points], half width: thick where it comes out of the dark, and fading into the light.
  let turn = 0;
  const stroke = (pts, w) => {
    if (turn++ % Math.ceil(detail - 0.25)) return;
    w *= detail;
    veins.push(pts);
    const n = pts.length - 1, left = [], right = [];
    pts.forEach((p, i) => {
      const a = pts[max(0, i - 1)], b = pts[min(n, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1, h = w * (1 - i / n) ** 0.75 * sin(min(1, 0.1 + (i / n) * 5) * PI / 2);
      left.push(out([p[0] - ((b[1] - a[1]) / d) * h, p[1] + ((b[0] - a[0]) / d) * h])); right.push(out([p[0] + ((b[1] - a[1]) / d) * h, p[1] - ((b[0] - a[0]) / d) * h]));
    });
    hair.push([...left, ...right.reverse()]);
  };
  // A leaf's veins keep the bend of its far edge, and so hook at the coil as that does; they lie evenly from there to its
  // near edge at the root, and to the thorn in the tip.
  leaves.cuts.forEach(({ near: a }, i) => {
    const b = leaves.cuts[i + 1]?.far ?? EYEWARD, under = leaves.thorns[i].at(-1)?.[1] ?? a, wave = q => 0.5 + 0.5 * sin(q * 2.4 + 1 + i + first);
    const back = single(b), front = single(a.filter(p => p[1] < 0.62)), tip = back(0.93) - across(under, 0.93);
    const strand = (v, u) => { const k = clamp((u - 0.3) / 0.6, 0, 1); return back(u) - (1 - v) * lerp(back(min(u, 0.6)) - front(min(u, 0.6)), tip, k * k * (3 - 2 * k)); };
    const run = (v, from, to) => { // lifted before either edge of the leaf, where that bulges into its way
      for (let u = from - 0.1; u > to; u -= 0.02) if (strand(v, u) < across(a, u) + 3.5 || strand(v, u) > across(b, u) - 1) { to = u + 0.05; break; }
      return from - to > 0.14 ? even(lane(Array.from({ length: 7 }, (_, j) => { const u = lerp(from, to, j / 6); return [strand(v, u), u]; })), 0.05) : null;
    };
    leaves.roots[i].forEach((pts, q) => stroke(even(lane(pts), 0.05), 0.0062 - 0.0011 * q));
    if (i === leaves.cuts.length - 1) return; // its tip is in the eye
    const n = clamp(Math.round(tip / 6.5), 3, 6);
    for (let q = 1; q <= n; q++) { const v = run((q - 0.1) / (n + 0.6), 0.985, (i + first ? lerp(0.7, 0.36, q / n) : lerp(0.72, 0.5, q / n)) + 0.12 * wave(q)); if (v) stroke(v, 0.0056); }
  });
  for (const [w, pts] of strands) stroke(even(curve(pts.map(page)), 0.03), w);
  return { centre, ink, tips, hair, veins, edges };
}

// Where a scroll's stem parts from the back it springs from, for each length of tail: degrees along its line.
export const FEET = [-108, -79, -38];
// The outline of a whole scroll whose tail ends at that cut, from the foot once round the line and back down the last
// leaf's edge, in the circle's radii.
export function outline(first) {
  const { near } = CUTS[first], end = near.at(-1)[0] + 360, pts = [], n = 120;
  for (let i = 0; i <= n; i++) pts.push(flat(lerp(FEET[first], end, i / n), 0));
  const bend = roundish(near), lane = Array.from({ length: (near.length - 1) * 12 + 1 }, (_, i) => flat(...bend(i / 12)));
  const back = drawn(even(lane, 0.028), 0.036, 0.014).reverse();
  return { line: pts, leaf: back.filter((_, i) => i % 6 === 0 || i === back.length - 1) };
}
