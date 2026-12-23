// The anatomy of one English scroll, for build/english-scroll.mjs.
//
// Proportions measured from an engraver's construction sheet for scrolls with no background, by tracing its line and
// unrolling each stage along it: angle round the eye one way, depth across the lane the other. In that view the
// anatomy is one pattern, repeated. Everything below is in it: t, degrees along the line, 0 where the scroll's circle
// is touched by its parent's, more going in, less out along the tail; u, depth, 0 at the line and 1 at the next coil in.
//
//   line   drops fast through the tail, holds its radius most of the way round, dives, and levels off about the eye
//   cut    starts in the open a little inside the line and runs beside it, never joining it; sweeps in; is widest past
//          half way; ends there in a blunt shoulder on its far side; and only a narrow neck goes on to the coil
//   thorn  one to a leaf, off the coil between two necks: it parts the leaf's tip in two
//   shade  two kinds: long lines fanning from the leaf's foot, over the cut's back; short ones rising off the coil, in
//          its hollow
//   tail   the first leaf's tip is a round curl, and its neck hooks over it
//   eye    the last cut runs right into the end of the line, and a small curl answers it

const { min, max, sin, PI, sqrt, hypot, ceil } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => min(b, max(a, x));
export const DEG = PI / 180;

// The line: [t, radius], the circle's radius 1. Before 0 is the tail as the sheet has it; a routed scroll has its own.
const LINE = [[-100, 1.92], [-88, 1.73], [-75, 1.53], [-59, 1.35], [-41, 1.2], [-20, 1.08], [0, 1], [28, 0.985], [54, 0.97],
  [80, 0.945], [106, 0.918], [133, 0.882], [162, 0.832], [192, 0.757], [226, 0.64], [246, 0.572], [268, 0.5], [293, 0.432],
  [322, 0.373], [357, 0.331], [396, 0.3], [438, 0.28], [482, 0.268], [529, 0.247], [582, 0.185], [600, 0.14]];
export const LINE_END = 600;

// Through the points without overshooting between them (Fritsch and Carlson).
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
const line = smoothTable(LINE);
// The line's radius; past its end, shrinking to the very middle, so that the last cut has somewhere to go.
export const lineRadius = t => (t > LINE_END ? line(LINE_END) * max(0, 1 - (t - LINE_END) / 69) : line(t));

// A smooth curve through points (Catmull and Rom), so many steps to each.
function through(points, steps = 6) {
  const out = [], at = i => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const k = s / steps;
      out.push(b.map((v, j) => 0.5 * (2 * v + (c[j] - a[j]) * k + (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * k * k + (3 * v - a[j] - 3 * c[j] + d[j]) * k ** 3)));
    }
  }
  out.push(at(points.length - 1).slice());
  return out;
}

// The two sides of a cut, by [t from its neck, u]: the hollow (the first cut) and the back (the second).
const CUT = {
  hollow: [[-66, 0.12], [-46, 0.21], [-28, 0.41], [-15, 0.6], [-7, 0.76], [-4, 0.88], [-7, 1.01]],
  back: [[-66, 0.11], [-40, 0.22], [-19, 0.35], [-2, 0.5], [8, 0.63], [10.5, 0.72], [6, 0.815], [4, 0.9], [8, 1.01]],
  foot: 5, // the back's shoulder is its point of this number
};
const TAIL_CUT = {
  hollow: [[-8, 0.05], [-2, 0.16], [1.5, 0.3], [2.5, 0.46], [1, 0.68], [-1, 0.75], [-5, 0.8], [-13, 0.85], [-16, 0.93], [-9, 1.01]],
  back: [[-7, 0.045], [0, 0.14], [5, 0.28], [9.5, 0.42], [12, 0.56], [11, 0.7], [4, 0.785], [-6, 0.835], [-9.5, 0.885], [-6, 0.96], [5, 1.01]],
  foot: 5,
};
const EYE_CUT = {
  hollow: [[-88, 0.18], [-70, 0.24], [-48, 0.3], [-30, 0.42], [-17, 0.55], [-9, 0.68], [-10, 0.8], [-20, 0.93], [-38, 1.04]],
  back: [[-88, 0.17], [-72, 0.215], [-45, 0.26], [-25, 0.34], [-5, 0.45], [15, 0.57], [35, 0.72], [50, 0.82], [75, 0.9], [95, 1.0]],
  foot: 6,
};
const THORN = [[-10, 1.01], [-4, 0.955], [-1.6, 0.87], [-2, 0.78], [-4, 0.69], [-0.4, 0.78], [1.2, 0.87], [3.5, 0.955], [10, 1.01]];
const THORN_AT = 0.44;
const EYE_AT = 275;
const NECKS = [32, 120, 177]; // then the eye's
// How long a cut is, against CUT: short in the tail, where the lane is steep, long where it runs level.
const reach = smoothTable([[-100, 0.05], [-50, 0.38], [0, 0.85], [32, 1.1], [120, 1.45], [177, 1.05], [260, 1]]);

// How deep the belly sits: a little higher in each cut further in.
const depth = smoothTable([[-100, 1], [-50, 1], [32, 1.03], [120, 0.93], [177, 0.85], [260, 0.85]]);
const SHOULDER = 0.72;

// One scroll. pos(t, r) gives a point; radius(t) the line's radius from start, the first place there is lane for a
// leaf, inward; both in the circle's own terms, and unit its radius in pos's. detail 0 leaves out the shade. Gives closed outlines, all to be inked
// but body, the paper under them, and the plan, for checking.
export function engraveScroll({ radius = lineRadius, pos, start = -100, tail = start, detail = 1, unit = 1 }) {
  const far = t => radius(t + 360);
  const lane = (t, u) => pos(t, lerp(radius(t), far(t), u));
  const tall = t => (radius(t) - far(t)) / max(0.2, (radius(t) + far(t)) / 2); // the lane's shape there
  const ink = [], hair = [], plan = { cuts: [], thorns: [] };
  const ribbon = points => { // [x, y, half width]
    const left = [], right = [];
    points.forEach(([x, y, w], i) => {
      const a = points[max(0, i - 1)], b = points[min(points.length - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (-(b[1] - a[1]) / d) * w * unit, ny = ((b[0] - a[0]) / d) * w * unit;
      left.push([x + nx, y + ny]); right.push([x - nx, y - ny]);
    });
    return left.concat(right.reverse());
  };

  const centre = [];
  for (let i = 0, n = 260; i <= n; i++) {
    const t = lerp(tail, LINE_END, i / n), k = clamp(t / LINE_END, 0, 1);
    centre.push([...pos(t, radius(t)), unit * lerp(0.026, 0.02, k) * sqrt(1 - 0.9 * clamp((t - LINE_END + 8) / 8, 0, 1) ** 2)]);
  }

  // The necks, from the eye out: the round ones where the sheet has them, then down the tail as far as there is lane.
  const necks = [...NECKS];
  for (const t of [-50, -100]) if (t - 14 - 30 * reach(t) >= start) necks.unshift(t);
  const cuts = necks.map((neck, i) => {
    const shape = i === 0 ? TAIL_CUT : CUT, deep = i === 0 ? 1 : depth(neck), long = min(reach(neck), max(0.3, (neck - start) / 66));
    // The foot stretches with the cut's length; the head keeps its proportions.
    const place = i === 0 ? ([dt, u]) => [neck + dt - 62 * long * clamp((0.7 - u) / 0.65, 0, 1) ** 1.6, u] : ([dt, u]) => [neck + (dt < -7 && u < 0.7 ? -7 + (dt + 7) * long : dt * min(1, 0.75 + long * 0.25)),
      u <= SHOULDER ? u * deep : 1 - ((1 - u) * (1 - SHOULDER * deep)) / (1 - SHOULDER)];
    return { neck, hollow: through(shape.hollow.map(place)), back: through(shape.back.map(place)), foot: shape.foot * 6 };
  });
  const eye = { neck: EYE_AT, hollow: through(EYE_CUT.hollow.map(([d, u]) => [EYE_AT + d, u])), back: through(EYE_CUT.back.map(([d, u]) => [EYE_AT + d, u])), foot: EYE_CUT.foot * 6 };
  cuts.push(eye);
  for (const c of cuts) {
    ink.push([...c.hollow, ...c.back.slice().reverse()].map(p => lane(...p)));
    plan.cuts.push({ neck: c.neck, hollow: c.hollow, back: c.back });
  }

  cuts.forEach((c, i) => {
    const next = cuts[i + 1];
    let thorn = null;
    if (next) {
      thorn = lerp(c.neck, next.neck, next === eye ? 0.33 : THORN_AT);
      const wide = clamp((next.neck - c.neck) / 80, 0.5, 1.1);
      ink.push(through(THORN.map(([d, u]) => [thorn + d * wide, u]), 4).map(p => lane(...p)));
      plan.thorns.push(thorn);
    }
    if (!detail) return;
    // Over the back, from the foot: together at first, then fanning.
    const back = c.back.slice(0, c.foot + 1), n = back.length - 1;
    const lines = detail > 0.6 ? 4 : 3, gap = (5 / lines) * (c === eye ? 1.5 : 1);
    for (let q = 1; q <= lines; q++) {
      const to = [0.97, 0.78, 0.9, 0.7, 0.82][q - 1], from = 0.05 + 0.04 * q, points = [];
      for (let s = 0; s <= 20; s++) {
        const k = lerp(from, to, s / 20), f = k * n, j = min(n - 1, f | 0), t = lerp(back[j][0], back[j + 1][0], f - j), u = lerp(back[j][1], back[j + 1][1], f - j);
        points.push([...lane(t + q * gap * 4.2 * k ** 1.3, max(0.07, u - q * gap * (0.012 + 0.016 * k))), 0.0036 * (1 - s / 20) ** 0.5 * min(1, 0.3 + s / 5)]);
      }
      hair.push(ribbon(points));
    }
    // In the hollow of the next cut, off the coil: longest by its neck, up to the thorn.
    if (!next) return;
    const hollow = next.hollow.slice().reverse(), room = next.neck - thorn, count = max(2, ((detail > 0.6 ? 5 : 3) * clamp(room / 45, 0.6, 1.3)) | 0);
    for (let q = 1; q <= count; q++) {
      const top = lerp(0.42, 0.74, (q - 1) / count) + (q % 2 ? 0 : 0.05), points = [];
      const run = hollow.filter(([, u]) => u <= 0.985 && u >= top);
      run.forEach(([t, u], s) => {
        const k = s / max(1, run.length - 1);
        points.push([...lane(t - (q / (count + 0.6)) * (room - 9), u), 0.0046 * (1 - k) ** 0.6]);
      });
      if (points.length > 3) hair.push(ribbon(points));
    }
  });

  // The eye: the line's end, the last cut's and the curl's all meet in the middle.
  const at = ([t, r, w]) => [...pos(t, r), w];
  ink.push(Array.from({ length: 16 }, (_, i) => pos(i * 22.5, 0.062)));
  ink.push(ribbon(through([[592, 0.163, 0.02], [602, 0.13, 0.026], [618, 0.085, 0.036], [650, 0.03, 0.045]]).map(at)));
  ink.push(ribbon(through([[522, 0.055, 0.03], [505, 0.1, 0.024], [480, 0.144, 0.015], [451, 0.18, 0.008], [416, 0.21, 0.003]]).map(at)));

  // The paper: round the line from the first cut's foot, to the coil where its neck stands, and back along the cut.
  const first = cuts[0], edge = first.hollow, body = [];
  const from = edge[0][0], to = edge.at(-1)[0] + 360;
  for (let i = 0; i <= 90; i++) { const t = lerp(from, to, i / 90); body.push(pos(t, radius(t))); }
  for (let i = edge.length - 1; i >= 0; i--) body.push(lane(...edge[i]));
  return { centre, ink, hair, body, plan, lane, tall };
}
