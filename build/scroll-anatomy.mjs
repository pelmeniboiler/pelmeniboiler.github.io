// The anatomy of one English scroll, for build/english-scroll.mjs.
//
// Proportions measured from an engraver's construction sheet for scrolls with no background, by tracing its line and
// unrolling each stage along it: angle round the eye one way, depth across the lane the other. In that view the
// anatomy is one pattern, repeated. Everything below is in it: t, degrees along the line, 0 where the scroll's circle
// is touched by its parent's, more going in, less out along the tail; u, depth, 0 at the line and 1 at the next coil in.
//
//   line    the backbone: drops fast through the tail, holds its radius most of the way round, dives, and levels off
//           about the eye
//   stem    the bare band just inside the line. It never stops: the leaves peel off it, so no cut reaches the line
//   leaf    peels off the stem, swells, and ends in two lobes at the coil. All its veins (an acanthus's pipes) run from
//           the stem to the tip
//   lobes   the first is round, and in the light; the second goes under it
//   cut     not a thing but a shadow: the gap between one leaf's far edge and the next leaf's near one, widest under the
//           next one's first lobe, then only a neck to the coil. The graver's first cut is the far edge, its second the
//           near one
//   thorn   the same shadow, small, where the first lobe's edge lies over the second
//   shade   the veins, seen only where the leaf is dark: at its root, coming out from under the leaf before, and in its
//           second lobe, going under the first and the coil. Between them it swells into the light, and is left bare
//   tail    the first leaf has none before it, so its first lobe is a whole ball, and the shadow hooks over it
//   eye     the last cut runs right into the end of the line, and a small curl answers it
//
// What lies over what, front to back: the line and its coil; the tail's leaf; each next leaf in, under the one before; and
// in each leaf the first lobe over the second. (Growth, sheaths and overlapping leaflets: James Ward, The Principles of
// Ornament, 1896. Backbone, leaves and the two cuts: the engravers' own glossary and forums.)

const { min, max, sin, PI, sqrt, hypot, round } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => min(b, max(a, x));
export const DEG = PI / 180;

// The line: [t, radius], the circle's radius 1. Before 0 is the tail as the sheet has it; a routed scroll has its own.
const LINE = [[-150, 2.92], [-137, 2.63], [-125, 2.37], [-112, 2.13], [-100, 1.92], [-88, 1.73], [-75, 1.53], [-59, 1.35], [-41, 1.2], [-20, 1.08], [0, 1], [28, 0.985], [54, 0.97],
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
const traced = smoothTable(LINE);
// Evened over 40 degrees outside, where a hand's wobble would show as an elbow; the eye is too tight for that.
const line = t => {
  const by = 20 * clamp((200 - t) / 120, 0, 1);
  return [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].reduce((a, d) => a + traced(t + d * by), 0) / 9;
};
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
  back: [[-66, 0.12], [-40, 0.22], [-19, 0.35], [-2, 0.5], [8, 0.63], [10.5, 0.72], [6, 0.815], [4, 0.9], [8, 1.01]],
  foot: 5, // the back's shoulder is its point of this number
};
const TAIL_CUT = {
  hollow: [[-9, 0.05], [-3, 0.14], [0, 0.23], [2.5, 0.4], [3, 0.5], [2, 0.6], [0, 0.68], [-4, 0.77], [-11, 0.815], [-14.5, 0.865], [-14.5, 0.93], [-8, 1.01]],
  back: [[-9, 0.05], [0.5, 0.14], [3, 0.23], [8, 0.41], [10, 0.5], [11.5, 0.59], [10.5, 0.68], [5, 0.765], [-4.5, 0.81], [-8.5, 0.86], [-8.5, 0.91], [-5, 0.955], [4, 1.01]],
  foot: 5,
};
const EYE_CUT = {
  hollow: [[-88, 0.18], [-70, 0.24], [-48, 0.3], [-30, 0.42], [-17, 0.55], [-9, 0.68], [-10, 0.8], [-20, 0.93], [-38, 1.04]],
  back: [[-88, 0.18], [-72, 0.215], [-45, 0.26], [-25, 0.34], [-5, 0.45], [15, 0.57], [35, 0.72], [50, 0.82], [75, 0.9], [95, 1.0]],
  foot: 6,
};
// The thorn, off the vein it lies along: [t from it, u], the first lobe's round side first.
const THORN = [[-15, 1.01], [-6, 0.965], [-2.4, 0.9], [-1, 0.81], [0, 0.66], [0.9, 0.81], [2.6, 0.9], [4.5, 0.96], [8, 1.01]];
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
  const ink = [], hair = [], plan = { cuts: [], leaves: [], thorns: [] };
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

  // The leaves: each from one cut's back to the next one's hollow. A vein is a way across the leaf, 0 its near edge and
  // 1 its far one. At the lobe the near edge bulges and tucks in again; the veins under it run straight on.
  const side = (points, u) => {
    for (let i = 1; i < points.length; i++) if (points[i][1] >= u) {
      const [a, b] = [points[i - 1], points[i]];
      return lerp(a[0], b[0], clamp((u - a[1]) / (b[1] - a[1] || 1), 0, 1));
    }
    return points.at(-1)[0];
  };
  const wave = q => 0.5 + 0.5 * sin(q * 2.4 + 1); // no two strokes the same length, and always the same ones
  cuts.forEach((c, i) => {
    const next = cuts[i + 1];
    if (!next) return;
    const middle = lerp(c.neck, next.neck, next === eye ? 0.33 : i === 0 ? 0.31 : THORN_AT);
    const deepest = side(c.back, 0.55) - side(c.hollow, 0.55);
    const near = u => (u < 0.55 ? side(c.back, u) : i === 0 ? side(c.back, 0.55) - 13 * (u - 0.55) : side(c.hollow, u) + deepest);
    // Evened over a little depth, so that no vein takes a corner of its edges'.
    const past = (f, u) => (u > 1 ? 2 * f(1) - f(2 - u) : f(u));
    const even = f => u => [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12].reduce((a, d) => a + past(f, u + d * min(1, max(0, u - 0.1) * 8)), 0) / 7;
    const [nearly, farly] = [even(near), even(u => side(next.hollow, u))];
    const vein = (v, u) => lerp(nearly(u), farly(u), v);
    // The vein that comes to the coil at the thorn.
    const parts = clamp((middle - near(1)) / (side(next.hollow, 1) - near(1)), 0.1, 0.7);
    const wide = clamp((next.neck - c.neck) / 80, 0.5, 1.1);
    ink.push(through(THORN.map(([d, u]) => [vein(parts, min(1, u)) + d * wide, u]), 4).map(p => lane(...p)));
    plan.thorns.push(middle);
    plan.leaves.push({ near: c.back, far: next.hollow, parts, vein });
    if (!detail) return;

    const stroke = (v, from, to, w) => {
      const points = [];
      for (let s = 0; s <= 24; s++) {
        const k = s / 24;
        points.push([...lane(vein(v, lerp(from, to, k)), lerp(from, to, k)), w * (1 - k) ** 0.7 * min(1, 0.08 + k * 6)]);
      }
      hair.push(ribbon(points));
    };
    // The root, darkest against the leaf before: close there, wider apart and shorter as it comes out into the light.
    // The tail's leaf comes from under nothing, and shows its veins most of their length.
    const roots = detail > 0.6 ? 4 : 3, tail = i === 0;
    for (let q = 1; q <= roots; q++) {
      const k = q / roots, v = 0.02 + 0.36 * k ** 1.4;
      stroke(v, 0.15 + 0.03 * k, tail ? 0.78 - 0.12 * wave(q) : lerp(0.7, 0.42, k) + 0.08 * wave(q + i), 0.0062 - 0.0026 * k);
    }
    // The second lobe, dark along the coil: longest against the next cut.
    const tips = max(2, round((detail > 0.6 ? 6 : 3) * clamp((next.neck - middle) / 48, 0.75, 1.2)));
    for (let q = 0; q < tips; q++) {
      const k = (q + 0.7) / (tips + 0.1);
      stroke(lerp(parts, 0.97, k), 0.99, lerp(0.68, 0.34, k) + 0.14 * wave(q + i), 0.0058);
    }
  });
  // The stem runs on past the last cut into the eye: the same root, over that cut's back.
  if (detail) for (let q = 1; q <= 3; q++) {
    const back = eye.back.slice(0, eye.foot + 1), points = [];
    for (let s = 0; s <= 24; s++) {
      const f = lerp(0.12 * q, 1.02 - 0.1 * q, s / 24) * (back.length - 1), j = min(back.length - 2, f | 0);
      const t = lerp(back[j][0], back[j + 1][0], f - j), u = lerp(back[j][1], back[j + 1][1], f - j);
      points.push([...lane(t, u * (1 - 0.13 * q - 0.02 * q * q)), 0.005 * (1 - s / 24) ** 0.6 * min(1, 0.3 + s / 5)]);
    }
    hair.push(ribbon(points));
  }

  // The eye: the line's end, the last cut's and the curl's all meet in the middle.
  const at = ([t, r, w]) => [...pos(t, r), w];
  ink.push(Array.from({ length: 24 }, (_, i) => pos(i * 15, 0.06)));
  ink.push(ribbon(through([[592, 0.163, 0.02], [602, 0.13, 0.026], [618, 0.09, 0.034], [640, 0.05, 0.04], [650, 0.02, 0.045]]).map(at)));
  ink.push(ribbon(through([[540, 0.02, 0.045], [522, 0.055, 0.038], [505, 0.1, 0.027], [480, 0.144, 0.015], [451, 0.18, 0.008], [416, 0.21, 0.003]]).map(at)));

  // The paper: round the line from the first cut's foot, to the coil where its neck stands, and back along the cut.
  const first = cuts[0], edge = first.hollow, body = [];
  const from = edge[0][0], to = edge.at(-1)[0] + 360;
  for (let i = 0; i <= 90; i++) { const t = lerp(from, to, i / 90); body.push(pos(t, radius(t))); }
  for (let i = edge.length - 1; i >= 0; i--) body.push(lane(...edge[i]));
  return { centre, ink, hair, body, plan, lane, tall };
}
