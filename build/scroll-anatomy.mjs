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

import { readFileSync } from 'node:fs';

const { min, max, sin, cos, atan2, PI, sqrt, hypot, round } = Math;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => min(b, max(a, x));
export const DEG = PI / 180;

// Every proportion is in scroll-anatomy.json, so that build/scroll-review.mjs can try others and keep the better:
//   line    [t, radius], the circle's radius 1. Before 0 is the tail as the sheet has it; a routed scroll has its own
//   far     the edge of the leaf before a cut, and near of the one after it: [t from the cut's neck, u]
export const SHAPE = JSON.parse(readFileSync(new URL('./scroll-anatomy.json', import.meta.url), 'utf8'));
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
const traced = smoothTable(SHAPE.line);
// Evened over 40 degrees outside, where a hand's wobble would show as an elbow; the eye is too tight for that.
const line = t => {
  const by = 20 * clamp((200 - t) / 120, 0, 1);
  return [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].reduce((a, d) => a + traced(t + d * by), 0) / 9;
};
// The line's radius; past its end, shrinking to the very middle, so that the last cut has somewhere to go.
export const lineRadius = t => (t > LINE_END ? line(LINE_END) * max(0, 1 - (t - LINE_END) / 69) : line(t));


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

// How long a cut is, against the shape in the table: short in the tail, where the lane is steep, long where it runs level.
const reach = smoothTable([[-100, 0.05], [-50, 0.38], [0, 0.85], [32, 1.1], [120, 1.45], [177, 1.05], [260, 1]]);

// One scroll. pos(t, r) gives a point; radius(t) the line's radius from start, the first place there is lane for a
// leaf, inward; both in the circle's own terms, and unit its radius in pos's. detail 0 leaves out the shade. Gives closed outlines, all to be inked
// but body, the paper under them, and the plan, for checking.
export function engraveScroll({ radius = lineRadius, pos, start = -100, tail = start, detail = 1, unit = 1, shape = SHAPE }) {
  const far = t => radius(t + 360);
  // The page: the circle's own, flat. A point there goes out through pos.
  const flat = (t, u) => { const r = lerp(radius(t), far(t), u); return [r * cos(t * DEG), r * sin(t * DEG)]; };
  const out = ([x, y], t = 0) => pos(t + ((atan2(y, x) / DEG - t) % 360 + 540) % 360 - 180, hypot(x, y));
  const lane = (t, u) => pos(t, lerp(radius(t), far(t), u));
  const ink = [], hair = [], veins = [], plan = { cuts: [], leaves: [], thorns: [] };
  const ribbon = points => { // [x, y, half width]
    const left = [], right = [];
    points.forEach(([x, y, w], i) => {
      const a = points[max(0, i - 1)], b = points[min(points.length - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (-(b[1] - a[1]) / d) * w * unit, ny = ((b[0] - a[0]) / d) * w * unit;
      left.push([x + nx, y + ny]); right.push([x - nx, y - ny]);
    });
    return left.concat(right.reverse());
  };
  // A side of a cut or a leaf: points of the lane, a curve through them on the page.
  // (more: further points of it, past the lane, by angle and radius.)
  const polar = (t, r) => [r * cos(t * DEG), r * sin(t * DEG)];
  const drawn = (points, steps, more = []) => {
    const line = curve([...points.map(p => flat(...p)), ...more.map(p => polar(...p))], steps), n = (line.length - 1) / (points.length + more.length - 1);
    line.t = line.slice(0, (points.length - 1) * n + 1).map(([x, y], i) => { // and where in the lane it has come out: which turn of the scroll is told by the points
      const j = min(points.length - 2, (i / n) | 0), near = lerp(points[j][0], points[j + 1][0], i / n - j);
      const t = near + ((atan2(y, x) / DEG - near) % 360 + 540) % 360 - 180;
      return [t, (hypot(x, y) - radius(t)) / (far(t) - radius(t))];
    });
    return line;
  };

  const centre = [], half = t => lerp(0.026, 0.02, clamp(t / LINE_END, 0, 1));
  for (let i = 0, n = 300; i <= n; i++) {
    const t = lerp(tail, LINE_END - 5, i / n); // the eye's black takes it from there
    centre.push([...pos(t, radius(t)), unit * half(t) * sqrt(clamp((LINE_END - 4 - t) / 12, 0, 1))]);
  }

  // The necks, from the eye out: the round ones where the sheet has them, then down the tail as far as there is lane.
  const all = shape.necks, necks = all.filter((t, i) => i > 1 || t - 14 - 30 * reach(t) >= start);
  const parts = shape.parts.slice(all.length - necks.length);
  const cuts = necks.map((neck, i) => {
    const last = i === necks.length - 1, first = i === 0 && neck === all[0], sides = first ? shape.tail : neck === all[1] ? shape.second : last ? shape.eye : shape.cut;
    const long = last ? 1 : min(reach(neck), max(0.3, (neck - start) / 66));
    // The foot stretches with the cut's length; the head keeps its proportions.
    const place = ([dt, u]) => [neck + (last || neck === all[1] ? dt : first ? dt - 62 * long * clamp((0.7 - u) / 0.65, 0, 1) ** 1.6
      : dt < 0 && u < 0.7 ? dt * lerp(1, long, clamp((-dt - 4) / 30, 0, 1)) : dt), u];
    // The eye: the last cut goes on past the middle into a hook, round the curl of white that the coil ends in.
    return { neck, far: drawn(sides.far.map(place)), near: drawn(sides.near.map(place), 12, last ? shape.hook : []) };
  });
  const eye = cuts.at(-1);
  // Where a shape ends on the coil it is closed along it, not across.
  const coil = (a, b) => Array.from({ length: 9 }, (_, i) => flat(lerp(a.t.at(-1)[0], b.t.at(-1)[0], i / 8), 1));
  const swirl = points => curve(points.map(p => polar(...p)));
  for (const c of cuts) {
    ink.push([...c.far, ...(c === eye ? swirl(shape.bay) : coil(c.far, c.near)), ...c.near.slice().reverse()].map(p => out(p)));
    plan.cuts.push({ neck: c.neck, far: c.far, near: c.near });
  }

  // The leaves: each from one cut's near side to the next one's far one. A vein is a way across the leaf, 0 its near edge
  // and 1 its far one. At the lobe the near edge bulges and tucks in again; the veins under it run straight on.
  const side = (line, u) => {
    const p = line.t;
    for (let i = 1; i < p.length; i++) if (p[i][1] >= u) return lerp(p[i - 1][0], p[i][0], clamp((u - p[i - 1][1]) / (p[i][1] - p[i - 1][1] || 1), 0, 1));
    return p.at(-1)[0];
  };
  const wave = q => 0.5 + 0.5 * sin(q * 2.4 + 1); // no two strokes the same length, and always the same ones
  const walls = cuts.flatMap(c => [...c.far, ...c.near]);
  cuts.forEach((c, i) => {
    const next = cuts[i + 1];
    if (!next) return;
    const middle = lerp(c.neck, next.neck, parts[i]), deepest = side(c.near, 0.55) - side(c.far, 0.55);
    const tail = c.neck === all[0], near = u => (u < 0.55 ? side(c.near, u) : tail ? side(c.near, 0.55) - 13 * (u - 0.55) : side(c.far, u) + deepest);
    // By the coil the edges turn away into their lobes; the veins ease over with them, and meet the coil square.
    const on = f => { const slope = (f(0.7) - f(0.5)) / 0.2, x = u => u - 0.7; return u => (u < 0.7 ? f(u) : f(0.7) + slope * (x(u) - x(u) ** 2 / 0.4)); };
    const [nearly, farly] = [on(near), on(u => side(next.far, u))], vein = (v, u) => lerp(nearly(u), farly(u), v);
    // The vein that comes to the coil at the thorn.
    const part = clamp((middle - nearly(0.92)) / (farly(0.92) - nearly(0.92)), 0.1, 0.7);
    const wide = clamp((next.neck - c.neck) / 80, 0.5, 1.1), tip = shape.thorn.findIndex((p, j, a) => p[1] === min(...a.map(q => q[1])));
    const spine = shape.thorn.map(([d, u]) => [vein(part, min(1, u)) + d * wide, u]);
    const lobe = drawn(spine.slice(0, tip + 1)), under = drawn(spine.slice(tip));
    ink.push([...lobe, ...under, ...coil(under, { t: lobe.t.slice().reverse() })].map(p => out(p)));
    plan.thorns.push(middle);
    plan.leaves.push({ near: c.near, far: next.far, lobe, under, part, vein });
    if (!detail) return;

    // One vein's stroke, only where it keeps clear of what is inked already: a stroke that closes on its neighbour cuts
    // a sliver of the leaf off from the rest.
    const kept = [];
    const stroke = (v, from, to, w, room) => {
      const line = drawn([0, 0.25, 0.5, 0.75, 1].map(k => { const u = lerp(from, to, k); return [vein(v, u), u]; }), 10);
      const near = p => {
        let d = Infinity;
        for (const q of walls) d = min(d, hypot(p[0] - q[0], p[1] - q[1]));
        for (const s of kept) for (const q of s) d = min(d, hypot(p[0] - q[0], p[1] - q[1]) - q[2]);
        for (const q of [...lobe, ...under]) d = min(d, hypot(p[0] - q[0], p[1] - q[1]));
        return d;
      };
      let best = [0, 0], a = -1;
      // A dark lobe's strokes begin in the black along the coil, and need only to come clear of it, not to close again.
      const off = from > to ? line.findIndex(p => near(p) > room) : 0;
      if (off < 0 || off > line.length * 0.45) return;
      line.forEach((p, s) => {
        const clear = s < off || near(p) > room;
        if (clear && a < 0) a = s;
        if ((!clear || s === line.length - 1) && a >= 0) { const b = clear ? s : s - 1; if (b - a > best[1] - best[0]) best = [a, b]; a = -1; }
      });
      const [b, e] = best;
      if (e - b < 12 || (from > to && b > 0)) return; // too short; or off the coil, where a dark lobe's strokes begin
      const run = line.slice(b, e + 1).map((p, s, r) => { const k = s / (r.length - 1); return [...p, w * (1 - k) ** 0.7 * (from > to && b === 0 ? 1 : min(1, 0.05 + k * 6))]; });
      kept.push(run);
      run.leaf = i; run.lobe = from > to; veins.push(run);
      hair.push(ribbon(run.map(([x, y, q]) => [...out([x, y]), q])));
    };
    // The root, darkest against the leaf before: close there, wider apart and shorter as it comes out into the light.
    // The tail's leaf comes from under nothing, and shows its veins most of their length.
    const roots = detail > 0.6 ? 4 : 3, first = tail;
    for (let q = 1; q <= roots; q++) {
      const k = q / roots, v = 0.05 + 0.36 * k ** 1.2;
      stroke(v, 0.15 + 0.02 * k, first ? 0.78 - 0.12 * wave(q) : lerp(0.7, 0.42, k) + 0.08 * wave(q + i), 0.0062 - 0.0026 * k, shape.gap);
    }
    // The second lobe, dark along the coil: longest against the next cut.
    const tips = max(2, round((detail > 0.6 ? 6 : 5) * clamp((next.neck - middle) / 48, 0.75, 1.2)));
    for (let q = 0; q < tips; q++) {
      const k = (q + 0.7) / (tips + 0.1);
      stroke(lerp(part, 0.97, k), 0.99, lerp(0.68, 0.34, k) + 0.14 * wave(q + i), 0.0058, shape.gap * 0.8);
    }
  });
  // The stem runs on past the last cut into the eye: the same root, over that cut's back.
  if (detail) for (let q = 1; q <= 3; q++) {
    const [a, b] = [-60 + 22 * q, 48 - 4 * q];
    const line = drawn([0, 0.33, 0.67, 1].map(k => { const t = eye.neck + lerp(a, b, k), over = eye.near.t.reduce((m, p) => (Math.abs(p[0] - t) < Math.abs(m[0] - t) ? p : m)); return [t, over[1] * (1 - 0.13 * q - 0.02 * q * q)]; }));
    veins.push(line);
    hair.push(ribbon(line.map((p, s) => { const k = s / (line.length - 1); return [...out(p), 0.005 * (1 - k) ** 0.6 * min(1, 0.05 + k * 6)]; })));
  }

  // The paper: round the line from the first cut's foot, to the coil where its neck stands, and back along the cut.
  const edge = cuts[0].far, body = [], from = edge.t[0][0], to = edge.t.at(-1)[0] + 360;
  for (let i = 0; i <= 90; i++) { const t = lerp(from, to, i / 90); body.push(pos(t, radius(t))); }
  for (let i = edge.length - 1; i >= 0; i--) body.push(out(edge[i]));
  return { centre, ink, hair, body, plan, veins, lane };
}
