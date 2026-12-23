// English scroll, routed into any polygon.
//
// The small scroll of London best guns: tight spirals, each springing off the back of the one before and turning the
// other way. Two circles that touch turn like meshed gears, opposite ways, and share their direction where they
// touch; so if the scrolls are touching circles, a stem can always leave one and enter the next without a kink. That
// makes filling a shape a packing problem, solved exactly:
//
//   1. route(): grow a tree of touching circles from an edge. The largest circle touching a given one at a given
//      angle has a closed form against every neighbour and edge, so there is no grid and no tolerance to tune. The
//      largest that fits anywhere always goes next. Where a neck is too narrow, a new root starts beyond it.
//   2. englishScroll(): cut each circle as a scroll, its tail the stem from its parent, then fill what is left with
//      free leaves springing from the stems and from each other, each the longest that lies whole on free ground, so
//      none is cut off by the border.
//
// import { englishScroll } from './english-scroll.mjs';  englishScroll(rings, options) → { svg, routes, stats }
// node build/english-scroll.mjs shape.json out.svg [--size 40] [--seed 1] [--ink "#000"] [--paper "#fff"]
//
// rings: one ring of [x, y] points, or several (holes and separate islands, even-odd), wound either way, any units.
// size: the radius of a full scroll, in the shape's units (left out, it is judged from the area).
// routes: every stem's and leaf's centre line, parents before children, for a plotter, a laser or a CNC spindle.

import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TAU = Math.PI * 2;
const { min, max, abs, cos, sin, hypot, sqrt, PI, floor, ceil } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => min(b, max(a, x));
const smooth = t => t * t * (3 - 2 * t);
const mod = a => ((a % TAU) + TAU) % TAU;

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- the shape ----

function readRings(input) {
  const rings = (typeof input?.[0]?.[0] === 'number' ? [input] : input ?? []).map(ring => {
    const out = [];
    for (const [x, y] of ring) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('english-scroll: a point is not two numbers');
      const last = out[out.length - 1];
      if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
    }
    if (out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
    return out;
  }).filter(r => r.length >= 3);
  if (!rings.length) throw new Error('english-scroll: a shape needs at least one ring of three points');
  return rings;
}

export function inside(rings, x, y) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
  }
  return hit;
}

function toEdges(rings) {
  const edges = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
      const len = hypot(bx - ax, by - ay);
      edges.push({ ax, ay, bx, by, len, ux: (bx - ax) / len, uy: (by - ay) / len });
    }
  }
  return edges;
}

export function edgeDistance(edges, x, y) {
  let best = Infinity;
  for (const e of edges) {
    const t = clamp((x - e.ax) * e.ux + (y - e.ay) * e.uy, 0, e.len);
    best = min(best, hypot(x - e.ax - e.ux * t, y - e.ay - e.uy * t));
  }
  return best;
}

// The area by scanlines, even-odd, so holes and self-crossings count as they are drawn.
function areaOf(rings, box) {
  const rows = 400, h = (box.y1 - box.y0) / rows;
  let sum = 0;
  for (let i = 0; i < rows; i++) {
    const y = box.y0 + (i + 0.5) * h, xs = [];
    for (const ring of rings) for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
      const [ax, ay] = ring[k], [bx, by] = ring[j];
      if ((ay > y) !== (by > y)) xs.push(((bx - ax) * (y - ay)) / (by - ay) + ax);
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) sum += (xs[k + 1] - xs[k]) * h;
  }
  return sum;
}

// ---- how big a circle fits ----
// All of these: the largest r for which the circle that touches (px, py), centred r along (nx, ny), stays clear.
// Such circles are nested as r grows, so the first thing one meets is the limit.

function limitCircle(px, py, nx, ny, cx, cy, R) {
  const qx = px - cx, qy = py - cy;
  const room = qx * qx + qy * qy - R * R;
  if (room <= 0) return 0;
  const den = 2 * (R - (qx * nx + qy * ny));
  return den <= 0 ? Infinity : room / den;
}

function limitEdge(px, py, nx, ny, e, margin) {
  let r = min(limitCircle(px, py, nx, ny, e.ax, e.ay, margin), limitCircle(px, py, nx, ny, e.bx, e.by, margin));
  const qx = px - e.ax, qy = py - e.ay;
  let d = qy * e.ux - qx * e.uy, across = ny * e.ux - nx * e.uy;
  if (d < 0) { d = -d; across = -across; }
  const den = 1 - across;
  const line = den <= 1e-12 ? Infinity : max(0, (d - margin) / den);
  if (line < r) {
    const foot = (qx + nx * line) * e.ux + (qy + ny * line) * e.uy;
    if (foot >= 0 && foot <= e.len) r = line;
  }
  return r;
}

// ---- 1. the router ----

export function route(input, options = {}) {
  const rings = readRings(input);
  const edges = toEdges(rings);
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of rings.flat()) {
    box.x0 = min(box.x0, x); box.y0 = min(box.y0, y); box.x1 = max(box.x1, x); box.y1 = max(box.y1, y);
  }
  const area = areaOf(rings, box);
  if (!(area > 0)) throw new Error('english-scroll: the shape has no area');
  const rnd = random(options.seed ?? 1);

  // Where a root can start: along the edges, facing in. Also what measures the shape's widest place.
  const span = hypot(box.x1 - box.x0, box.y1 - box.y0);
  const doors = (step, margin) => {
    const out = [];
    for (const e of edges) {
      const n = clamp(ceil(e.len / step), 1, 4000);
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) * e.len, x = e.ax + e.ux * t, y = e.ay + e.uy * t;
        for (const s of [1, -1]) {
          const nx = -e.uy * s, ny = e.ux * s;
          if (inside(rings, x + nx * span * 1e-7, y + ny * span * 1e-7)) {
            const inset = margin * (1 + 1e-9);
            out.push({ x: x + nx * inset, y: y + ny * inset, nx, ny });
          }
        }
      }
    }
    return out;
  };
  let widest = 0;
  for (const d of doors(span / 300, span * 1e-9)) {
    let r = Infinity;
    for (const e of edges) r = min(r, limitEdge(d.x, d.y, d.nx, d.ny, e, 0));
    if (r < Infinity) widest = max(widest, r);
  }

  const size = min(options.size ?? sqrt(area) / 9, widest * 0.97);
  if (!(size > 0)) throw new Error('english-scroll: size must be more than nothing');
  const scrollMin = size * (options.scrollMin ?? 0.4);
  const least = size * 0.06;
  // How small a child may be: no less than scrollMin, for smaller gaps are the leaves'; but a spike or a thin tail is
  // followed down, each scroll a little smaller than the last.
  const smallest = node => max(least, min(scrollMin, node.r * 0.55));
  const margin = size * (options.margin ?? 0.1);
  const gap = size * 0.035;

  const nodes = [];
  const cell = size * 2, grid = new Map();
  const key = (i, j) => i + ',' + j;
  const add = node => {
    node.id = nodes.length;
    node.cap = size * (0.8 + 0.2 * rnd());
    node.edges = edges.filter(e => {
      const t = clamp((node.x - e.ax) * e.ux + (node.y - e.ay) * e.uy, 0, e.len);
      return hypot(node.x - e.ax - e.ux * t, node.y - e.ay - e.uy * t) < node.r + 2 * size + margin;
    });
    nodes.push(node);
    const k = key(floor(node.x / cell), floor(node.y / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(node);
    return node;
  };
  const near = (x, y, reach) => {
    const out = [];
    for (let i = floor((x - reach - size) / cell); i <= floor((x + reach + size) / cell); i++) {
      for (let j = floor((y - reach - size) / cell); j <= floor((y + reach + size) / cell); j++) {
        for (const n of grid.get(key(i, j)) ?? []) if (hypot(n.x - x, n.y - y) < reach + n.r + gap) out.push(n);
      }
    }
    return out;
  };

  // The best circle touching node: the biggest, and of equals the one tucked in against something else.
  const best = node => {
    const others = near(node.x, node.y, node.r + 2 * size).filter(n => n !== node);
    const room = smallest(node);
    const fit = a => {
      const nx = cos(a), ny = sin(a), px = node.x + nx * node.r, py = node.y + ny * node.r;
      let r = node.cap;
      for (const o of others) {
        r = min(r, limitCircle(px, py, nx, ny, o.x, o.y, o.r + gap));
        if (r < room) return 0;
      }
      for (const e of node.edges) {
        r = min(r, limitEdge(px, py, nx, ny, e, margin));
        if (r < room) return 0;
      }
      return r;
    };
    // A stem runs once round the outside before it turns in, so a child can spring from anywhere on that turn.
    const from = 0.09 * TAU, to = 0.8 * TAU, n = 90, at = i => node.a + node.dir * lerp(from, to, i / n);
    const rs = Array.from({ length: n + 1 }, (_, i) => fit(at(i)));
    let top = null;
    const offer = (i, r) => {
      if (r < scrollMin) { // a small one must be alone with its parent, in a spike, not in a gap between scrolls
        const x = node.x + cos(at(i)) * (node.r + r), y = node.y + sin(at(i)) * (node.r + r);
        if (others.some(o => hypot(o.x - x, o.y - y) < o.r + 2.5 * r)) return;
      }
      const score = r + size * 1e-3 * rnd();
      if (r >= room && (!top || score > top.score)) top = { a: at(i), r, score };
    };
    const full = node.cap * (1 - 1e-9);
    for (let i = 0; i <= n; i++) {
      if (rs[i] >= full) {
        for (const j of [i - 1, i + 1]) {
          if (j < 0 || j > n || rs[j] >= full) continue;
          let yes = i, no = j;
          for (let k = 0; k < 30; k++) { const m = (yes + no) / 2; if (fit(at(m)) >= full) yes = m; else no = m; }
          offer(yes, node.cap);
        }
        if (i === floor(n * 0.45)) offer(i, node.cap * (1 - 2e-3));
      } else if (rs[i] > 0 && rs[i] >= (rs[i - 1] ?? 0) && rs[i] >= (rs[i + 1] ?? 0)) {
        let lo = max(0, i - 1), hi = min(n, i + 1);
        for (let k = 0; k < 40; k++) {
          const a = lerp(lo, hi, 0.382), b = lerp(lo, hi, 0.618);
          if (fit(at(a)) > fit(at(b))) hi = b; else lo = a;
        }
        const m = (lo + hi) / 2, r = fit(at(m));
        if (r > rs[i]) offer(m, r); else offer(i, rs[i]);
      }
    }
    return top;
  };

  // A heap of nodes by the best child each could have. Room only ever shrinks, so an old promise is an upper bound:
  // look again when it comes up, and put it back if it has got worse.
  const heap = [];
  const push = item => {
    let i = heap.push(item) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].r >= heap[i].r) break;
      [heap[p], heap[i]] = [heap[i], heap[p]]; i = p;
    }
  };
  const pop = () => {
    const first = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1].r > heap[c].r) c++;
        if (heap[i].r >= heap[c].r) break;
        [heap[c], heap[i]] = [heap[i], heap[c]]; i = c;
      }
    }
    return first;
  };
  const promise = node => { const b = best(node); if (b) push({ node, r: b.r }); };
  const limit = options.limit ?? 60000;
  const grow = () => {
    while (heap.length && nodes.length < limit) {
      const { node, r } = pop();
      const b = best(node);
      if (!b) continue;
      if (b.r < r - size * 1e-6 && heap.length && b.r < heap[0].r) { push({ node, r: b.r }); continue; }
      const child = add({
        x: node.x + cos(b.a) * (node.r + b.r), y: node.y + sin(b.a) * (node.r + b.r), r: b.r,
        dir: -node.dir, a: b.a + PI, parent: node,
      });
      promise(node);
      promise(child);
    }
  };

  // Roots: the biggest place first, then again wherever growth could not reach.
  let entrances = doors(size / 3, margin);
  for (;;) {
    let top = null;
    entrances = entrances.filter(d => {
      let r = size;
      for (const e of edges) { r = min(r, limitEdge(d.x, d.y, d.nx, d.ny, e, margin)); if (r < least * 1.5) return false; }
      for (const o of near(d.x, d.y, 2 * size)) {
        r = min(r, limitCircle(d.x, d.y, d.nx, d.ny, o.x, o.y, o.r + gap));
        if (r < least * 1.5) return false;
      }
      // A small one only where no scroll is by: a gap between scrolls is the leaves'.
      if (r < scrollMin && near(d.x + d.nx * r, d.y + d.ny * r, 4 * r).length) return false;
      if (!top || r > top.r * (1 + 1e-9)) top = { ...d, r };
      return true;
    });
    if (!top || nodes.length >= limit) break;
    const { x, y, nx, ny, r } = top;
    promise(add({
      x: x + nx * r, y: y + ny * r, r, dir: rnd() < 0.5 ? 1 : -1, a: Math.atan2(-ny, -nx), parent: null,
    }));
    grow();
  }
  return { nodes, rings, edges, box, area, size, margin, gap };
}

// ---- 2. the graver ----

export function englishScroll(input, options = {}) {
  const plan = route(input, options);
  const { nodes, rings, edges, box, size, margin } = plan;
  const ink = options.ink ?? '#000', paper = options.paper ?? '#fff';
  const rnd = random((options.seed ?? 1) + 77);
  const ground = size * 0.02; // the dark left round every leaf

  // Written in units of a 500th of a scroll, from the shape's corner, so the file is as small whatever the units are.
  const unit = size / 500, f = v => String(Math.round(v));
  const local = q => [Math.round((q[0] - box.x0) / unit), Math.round((q[1] - box.y0) / unit)];
  // Every shape is wound the same way, so those that overlap in one path add up and never cancel (nonzero fill).
  const path = (pts, curved = true) => {
    const q = pts.map(local).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
    if (q.length < 3) return '';
    let turn = 0;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) turn += q[j][0] * q[i][1] - q[i][0] * q[j][1];
    if (turn > 0) q.reverse();
    let d = '', x = 0, y = 0;
    const put = (...v) => { for (const n of v) d += (n >= 0 && /\d$/.test(d) ? ' ' : '') + n; };
    // Curved: through the middle of every side, bending at the points between.
    const mid = i => { const a = q[i % q.length], b = q[(i + 1) % q.length]; return [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)]; };
    [x, y] = curved ? mid(q.length - 1) : q[0];
    d = `M${x} ${y}${curved ? 'q' : 'l'}`;
    for (let i = curved ? 0 : 1; i < q.length; i++) {
      const [u, v] = curved ? mid(i) : q[i];
      if (curved) put(q[i][0] - x, q[i][1] - y);
      put(u - x, v - y);
      [x, y] = [u, v];
    }
    return d + 'z';
  };
  const dot = (x, y, r) => {
    const [cx, cy] = local([x, y]), q = max(1, Math.round(r / unit));
    return `M${cx - q} ${cy}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0z`;
  };
  // The two sides of a stroke: pts are [x, y, half width].
  const ribbon = (pts, extra = 0) => {
    const left = [], right = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)];
      const d = hypot(b[0] - a[0], b[1] - a[1]) || 1, w = pts[i][2] + extra;
      const nx = (-(b[1] - a[1]) / d) * w, ny = ((b[0] - a[0]) / d) * w;
      left.push([pts[i][0] + nx, pts[i][1] + ny]);
      right.push([pts[i][0] - nx, pts[i][1] - ny]);
    }
    return left.concat(right.reverse());
  };

  // Who holds each spot, on a fine grid made a tile at a time: 0 free, -1 outside or too near the border.
  const px = size / 45, T = 32, tiles = new Map();
  let lastKey = NaN, last = null; // the next look is nearly always in the same tile
  const tileAt = (i, j) => {
    const k = (i + 4) * 2 ** 26 + j + 4;
    if (k === lastKey) return last;
    let tile = tiles.get(k);
    lastKey = k;
    if (tile) return last = tile;
    tiles.set(k, last = tile = new Int32Array(T * T));
    const cx = box.x0 + (i + 0.5) * T * px, cy = box.y0 + (j + 0.5) * T * px, reach = T * px * 0.75 + margin;
    const close = edges.filter(e => edgeDistance([e], cx, cy) < reach);
    const whole = close.length ? null : inside(rings, cx, cy);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const wx = box.x0 + (i * T + x + 0.5) * px, wy = box.y0 + (j * T + y + 0.5) * px;
      const ok = whole ?? (edgeDistance(close, wx, wy) >= margin * 0.7 && inside(rings, wx, wy));
      if (!ok) tile[y * T + x] = -1;
    }
    return tile;
  };
  const spot = (x, y) => {
    const i = floor((x - box.x0) / px), j = floor((y - box.y0) / px), ti = floor(i / T), tj = floor(j / T);
    return [tileAt(ti, tj), (j - tj * T) * T + i - ti * T];
  };
  const holder = (x, y) => {
    const i = floor((x - box.x0) / px), j = floor((y - box.y0) / px), ti = floor(i / T), tj = floor(j / T);
    return tileAt(ti, tj)[(j - tj * T) * T + i - ti * T];
  };
  const stamp = (x, y, r, id) => {
    const n = ceil(r / px);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (i * i + j * j > n * n) continue;
      const [t, k] = spot(x + i * px, y + j * px);
      if (!t[k]) t[k] = id;
    }
  };

  // Where on its parent each child touches, and how far back along it its stem springs.
  for (const n of nodes) {
    const p = n.parent;
    if (!p) continue;
    const at = mod((n.a + PI - p.a) * p.dir);
    n.spring = [at - min(at * 0.95, 1.3), at];
  }

  // The scroll, built the way engravers build one with no background. (1) One line winds in, tail to eye. (2) Cuts
  // leave it at a tangent and sweep in across the lane to the next coil; what lies between two cuts is a leaf. (3) Each
  // cut swells to a dark crescent with a blunt head. (4) The leaves' tips round off either side of the heads. (5)
  // Shade fans up each leaf from its foot. The tail, which is the stem from the parent, carries leaves too.
  const SPINE = 0.09; // the white band outside the line, carrying the eye from scroll to scroll, by the scroll's radius
  const COIL = 0.4, END = 2.25 * TAU, SWEEP = 1.32; // a turn's shrinking; the line's length; how far round a cut goes
  const spines = [], edging = [], bodies = [], lines = [], shade = [], routes = [];
  for (const n of nodes) {
    const { r: R, a, dir, parent: p } = n;
    n.way = t => R * (1 - SPINE * smooth(clamp(t / 0.9, 0, 1))) * COIL ** ((t * t / (t + 0.4)) / TAU); // sets off along its circle, then winds in
    n.pos = (t, r) => [n.x + cos(a + dir * t) * r, n.y + sin(a + dir * t) * r];
    n.width = t => R * lerp(0.034, 0.017, clamp(t / END, 0, 1));
    const centre = [], tail = [[0, R]];
    if (p) { // the way in: off the parent's line, easing out to the point where the circles touch
      const [from, at] = n.spring, root = min(n.width(0), p.width(from)) * 0.7;
      for (let i = 0; i < 24; i++) {
        const k = i / 24, t = lerp(from, at, k);
        centre.push([...p.pos(t, lerp(p.way(t), p.r, smooth(k))), lerp(root, n.width(0), smooth(k))]);
      }
      // The same stem seen from this scroll's middle, as angle and radius, for as far as it keeps going round.
      for (let i = centre.length - 1; i >= 0; i--) {
        const dx = centre[i][0] - n.x, dy = centre[i][1] - n.y;
        const t = mod((Math.atan2(dy, dx) - a) * dir + PI) - PI, r = hypot(dx, dy);
        if (t > tail.at(-1)[0] - 0.004 || r > R * 2.1) break;
        tail.push([t, r]);
      }
    }
    n.lead = centre.length;
    n.rad = t => {
      if (t >= 0) return n.way(t);
      let i = 1;
      while (i < tail.length - 1 && tail[i][0] > t) i++;
      const [t1, r1] = tail[i], [t0, r0] = tail[i - 1];
      return lerp(r0, r1, clamp((t - t0) / (t1 - t0), 0, 1));
    };
    n.tail = tail.at(-1)[0];
    const steps = 200;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps, t = k * END;
      const swell = (1 + 1.7 * smooth(clamp((k - 0.86) / 0.1, 0, 1))) * sqrt(1 - 0.96 * clamp((k - 0.98) / 0.02, 0, 1) ** 2);
      centre.push([...n.pos(t, n.way(t)), n.width(t) * swell * (p ? 1 : clamp(t / 0.7, 0.05, 1))]);
    }
    n.centre = centre;
    n.lane = (t, u) => n.pos(t, lerp(n.rad(t), n.way(t + TAU), u));
    routes.push({ id: n.id, parent: p?.id ?? null, leaf: false, points: centre.map(q => [q[0], q[1]]) });
  }

  // A cut, by where its head is: s is 0 at the line and 1 at the coil, a quarter of an ellipse across the lane.
  const cut = (head, s) => [head - SWEEP * (1 - sin(s * PI / 2)), 1 - cos(s * PI / 2)];
  // The paper of a scroll: from its first cut, round the line, to where the coil meets that cut again.
  const bodyOf = n => {
    const body = [];
    for (let i = 0; i <= 90; i++) { const t = lerp(n.start, n.start + SWEEP + TAU, i / 90); body.push(n.pos(t, n.rad(t))); }
    for (let i = 14; i > 0; i--) body.push(n.lane(...cut(n.start + SWEEP, i / 15)));
    return body;
  };
  const claim = (poly, id) => { // a row at a time, between its crossings
    let y0 = Infinity, y1 = -Infinity;
    for (const [, y] of poly) { y0 = min(y0, y); y1 = max(y1, y); }
    for (let j = floor((y0 - box.y0) / px); j <= ceil((y1 - box.y0) / px); j++) {
      const y = box.y0 + (j + 0.5) * px, xs = [];
      for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[k];
        if ((ay > y) !== (by > y)) xs.push(((bx - ax) * (y - ay)) / (by - ay) + ax);
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = xs[i]; x < xs[i + 1] + px; x += px) {
        const [tile, k] = spot(min(x, xs[i + 1]), y);
        if (!tile[k]) tile[k] = id;
      }
    }
  };

  // Each scroll holds its line, its spine and its paper; then each takes as much tail as is free.
  for (const n of nodes) {
    n.start = 0;
    n.stop = n.lead + ceil((200 * (SWEEP * 0.5 + TAU)) / END); // where the spine runs out
    for (let i = 0; i < n.stop; i++) {
      const [x, y, w] = n.centre[i], [u, v] = n.centre[i + 1], few = ceil(hypot(u - x, v - y) / px);
      const band = w + n.r * SPINE * 0.8 * (1 - clamp((i - n.lead) / (n.stop - n.lead), 0, 1));
      for (let k = 0; k < few; k++) stamp(lerp(x, u, k / few), lerp(y, v, k / few), band, n.id + 1);
    }
  }
  for (const n of nodes) claim(bodyOf(n), n.id + 1);
  for (const n of nodes) {
    const free = t => {
      for (let u = 0.1; u < 0.95; u += 0.05) {
        const id = holder(...n.lane(t, u));
        if (id && id !== n.id + 1) return false;
      }
      return true;
    };
    while (n.start - 0.05 > n.tail && free(n.start - 0.05)) n.start -= 0.05;
    if (n.start < 0) claim(bodyOf(n), n.id + 1);
  }

  // Cut them.
  for (const n of nodes) {
    const R = n.r, lane = n.lane;
    const heads = [];
    for (let t = n.start + SWEEP; t < 0.97 * TAU;) {
      heads.push(t);
      t += (0.86 / 0.6) * (1 - n.way(t + TAU) / n.rad(t)) * (t < 0.6 ? 0.86 : 1);
    }
    bodies.push(path(bodyOf(n)));
    lines.push(path(ribbon(n.centre)));
    // The spine: along the outside of the line, from where it springs until its first turn is done.
    const spine = [], stop = n.stop;
    for (let i = 0; i <= stop; i++) {
      const [x, y] = n.centre[i], [x0, y0] = n.centre[max(0, i - 1)], [x1, y1] = n.centre[i + 1], d = hypot(x1 - x0, y1 - y0);
      const w = (R * SPINE / 2) * min(1, 0.25 + i / 16) * (1 - 0.94 * clamp((i - n.lead) / (stop - n.lead), 0, 1) ** 1.6);
      spine.push([x + ((y1 - y0) / d) * w * n.dir, y - ((x1 - x0) / d) * w * n.dir, w]);
    }
    spines.push(path(ribbon(spine)));
    edging.push(path(ribbon(spine, size * 0.016)));

    heads.forEach((h, j) => {
      const H = n.rad(h) - n.way(h + TAU), crescent = [];
      for (let i = 0; i <= 18; i++) {
        const k = i / 18;
        const w = 0.012 + 0.098 * smooth(clamp((k - 0.1) / 0.62, 0, 1)) * (1 - 0.3 * smooth(clamp((k - 0.72) / 0.2, 0, 1)));
        crescent.push([...lane(...cut(h, k * 0.93)), H * w * sqrt(1 - 0.93 * clamp((k - 0.86) / 0.14, 0, 1) ** 2)]);
      }
      lines.push(path(ribbon(crescent)));
      const thorn = [[-0.4, 1.01], [-0.25, 0.985], [-0.12, 0.95], [-0.055, 0.88], [-0.045, 0.78], [0.05, 0.78], [0.07, 0.88], [0.15, 0.955], [0.3, 0.99], [0.46, 1.01]];
      lines.push(path(thorn.map(([x, u]) => lane(h + (x * 1.25 * H) / n.rad(h), u))));
      if (R < size * 0.2) return;
      const next = heads[j + 1] ?? h + 0.72, N = R > size * 0.55 ? 8 : 6;
      for (let q = 1; q < N; q++) {
        const v = q / N, to = lerp(0.78, 0.5, v) * (q % 2 ? 1 : 0.8), hair = [];
        for (let i = 0; i <= 8; i++) {
          const k = i / 8;
          hair.push([...lane(...cut(lerp(h, next, v), lerp(0.1, to, k))), H * 0.0115 * (1 - k) ** 0.6 * min(1, 0.2 + k * 6)]);
        }
        shade.push(path(ribbon(hair)));
      }
    });
    if (R < size * 0.2) continue;
    for (let t0 = TAU + 0.5; t0 < END - 1.5; t0 += 0.52) { // ticks round the inside of the coil
      const tick = [], h = n.way(t0);
      for (let i = 0; i <= 5; i++) { const k = i / 5, t = t0 + k * 0.75; tick.push([...n.pos(t, n.way(t) - h * 0.42 * k ** 1.4 - R * 0.012), R * 0.011 * (1 - k) ** 0.6]); }
      shade.push(path(ribbon(tick)));
    }
  }

  // The leaves outside: acanthus. A leaf springs off a stem, or off the back of another leaf, and is bent until all
  // of it, tip and curl, lies on free ground. The longest that fits anywhere goes first; what is left takes shorter
  // ones. So a leaf comes up to the border or its neighbour and finishes there; none is ever cut off.
  const springs = [], leaves = [];
  const spring = (x, y, h, side, owner, most, depth) => springs.push({ x, y, h, side, owner, most, depth });
  for (const n of nodes) {
    const c = n.centre;
    let gone = size;
    for (let i = 1; i < c.length - 1; i++) {
      gone += hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
      if (gone < size * 0.13) continue;
      const t = i < n.lead ? -1 : ((i - n.lead) / (c.length - 1 - n.lead)) * END;
      if (t > TAU + n.start + SWEEP) break;
      gone = 0;
      const h = Math.atan2(c[i + 1][1] - c[i - 1][1], c[i + 1][0] - c[i - 1][0]);
      spring(c[i][0], c[i][1], h, -n.dir, n.id + 1, 1.5 * n.r, 0); // the outside of the coil
      if (t < 0) spring(c[i][0], c[i][1], h, n.dir, n.id + 1, 1.5 * n.r, 0);
    }
  }
  const STEPS = 26, ACROSS = [0, 1, -1, 0.5, -0.5];
  // Half the width along a leaf: a narrow foot, a full belly toward the end, a round tip.
  const girth = Array.from({ length: STEPS + 1 }, (_, i) => {
    const s = i / STEPS;
    const belly = lerp(0.2, 1, smooth(clamp(s / 0.5, 0, 1))) * lerp(1, 0.42, smooth(clamp((s - 0.55) / 0.4, 0, 1)));
    return belly * sqrt(1 - clamp((s - 0.84) / 0.16, 0, 1) ** 2);
  });
  const SHAPES = [];
  for (const wide of [0.21, 0.165, 0.125, 0.09]) for (const lean of [0.45, 0.8, 0.2, 1.2]) for (const bend of [0.9, 0.2, 1.7, -0.7, -1.5, 2.6]) SHAPES.push([wide, lean, bend]);
  // Each shape once, for a leaf of length 1 heading along x and bending to +y; a spring only turns and scales it.
  const FORMS = SHAPES.map(([wide, lean, bend]) => {
    const tight = bend < 0 ? -1 : 1, form = [];
    let x = 0, y = 0;
    for (let i = 0; i <= STEPS; i++) {
      const k = i / STEPS, h = lean + bend * k + tight * 2.6 * clamp((k - 0.5) / 0.5, 0, 1) ** 1.6;
      // Inside a tight curl a side can't be further off than the curl's own radius, or it would fold over.
      const w = girth[i] * wide, bent = max(1e-6, tight * (bend + tight * 2.6 * 3.2 * clamp((k - 0.5) / 0.5, 0, 1) ** 0.6));
      form.push({ x, y, h, c: cos(h), s: sin(h), w, in: min(w, 0.7 / bent) });
      x += cos(h) / STEPS; y += sin(h) / STEPS;
    }
    for (let pass = 0; pass < 4; pass++) { // evened out, so the hollow side has no corner where the curl begins
      const was = form.map(p => p.in);
      form.forEach((p, i) => { if (i && i < STEPS) p.in = min(p.w, (was[i - 1] + was[i] + was[i + 1]) / 3); });
    }
    return { form, back: tight };
  });
  // The places likeliest to be taken are tried first: half way, the tip, then the rest.
  const ORDER = [13, STEPS, 19, 8, 22, 16, 10, 5];
  for (let i = 4; i < STEPS; i++) if (!ORDER.includes(i)) ORDER.push(i);
  const grow = (s, L, { form }) => {
    const C = cos(s.h), D = sin(s.h), side = s.side;
    for (const i of ORDER) {
      const p = form[i], fx = p.x * L, fy = p.y * L * side, room = p.w * L + ground, own = i < 0.36 * STEPS;
      const x = s.x + fx * C - fy * D, y = s.y + fx * D + fy * C;
      const hx = p.c * C - p.s * side * D, hy = p.c * D + p.s * side * C;
      for (const e of ACROSS) {
        const id = holder(x - hy * room * e, y + hx * room * e);
        if (id && !(own && id === s.owner)) return null;
      }
      if (i === STEPS && holder(x + hx * ground, y + hy * ground)) return null;
    }
    return form.map(p => {
      const fx = p.x * L, fy = p.y * L * side;
      return [s.x + fx * C - fy * D, s.y + fx * D + fy * C, p.w * L, s.h + side * p.h, p.in * L];
    });
  };
  const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } };
  let next = nodes.length + 1;
  for (let L = size * 1.45; L > size * (options.leafMin ?? 0.2); L *= 0.9) {
    shuffle(springs);
    for (let q = 0; q < springs.length; q++) { // springs grows as leaves are set: theirs come round in the same pass
      const s = springs[q];
      if (L > s.most) continue;
      for (const shape of FORMS) {
        const pts = grow(s, L, shape);
        if (!pts) continue;
        const id = next++, side = shape.back * s.side;
        for (let i = 0; i < pts.length - 1; i++) {
          const few = ceil(L / STEPS / px);
          for (let k = 0; k < few; k++) stamp(lerp(pts[i][0], pts[i + 1][0], k / few), lerp(pts[i][1], pts[i + 1][1], k / few), max(pts[i][2], px * 0.5), id);
        }
        leaves.push({ pts, L, side, depth: s.depth });
        routes.push({ id: id - 1, parent: s.owner - 1, leaf: true, points: pts.map(p => [p[0], p[1]]) });
        // Its own leaflets, off its back and, less, its front.
        for (const i of [6, 10, 14, 18]) {
          const [x, y, , h] = pts[i];
          spring(x, y, h, -side, id, L * 0.85, s.depth + 1);
          if (i < 16) spring(x, y, h, side, id, L * 0.6, s.depth + 1);
        }
        break;
      }
    }
  }
  const outlineOf = (pts, side) => {
    const edge = v => pts.map(([x, y, out, h, hollow]) => { const w = (v > 0 ? hollow : out) * v * side; return [x - sin(h) * w, y + cos(h) * w]; });
    return edge(-1).concat(edge(1).reverse());
  };
  const outer = leaves.sort((a, b) => b.depth - a.depth).map(({ pts, L, side }) => {
    const cuts = [], across = (i, v) => { const [x, y, out, h, hollow] = pts[i], w = v > 0 ? hollow : out; return [x - sin(h) * w * v * side, y + cos(h) * w * v * side]; };
    // The same cuts as a scroll's leaf: a dark crescent up its hollow side, under the curl of the tip...
    const crescent = [];
    for (let i = 3; i <= 21; i++) {
      const k = (i - 3) / 18, w = 0.03 + 0.36 * smooth(clamp(k / 0.6, 0, 1)) * (1 - smooth(clamp((k - 0.62) / 0.38, 0, 1)));
      crescent.push([...across(i, 1 - w * 0.55), pts[i][2] * w]);
    }
    cuts.push(path(ribbon(crescent)));
    // ...and shade fanning from its foot, longest along the back.
    const N = L > size * 0.7 ? 6 : L > size * 0.4 ? 4 : 2;
    for (let q = 0; q < N; q++) {
      const v = lerp(-0.82, 0.25, q / max(1, N - 1)), to = lerp(0.8, 0.45, q / N) * (q % 2 ? 0.8 : 1), n = floor(to * STEPS), hair = [];
      for (let i = 3; i <= n; i++) { const k = (i - 3) / (n - 3); hair.push([...across(i, v), max(size * 0.006, L * 0.0065) * (1 - k) ** 0.6 * min(1, 0.2 + k * 6)]); }
      cuts.push(path(ribbon(hair)));
    }
    return [path(outlineOf(pts, side)), cuts.join('')];
  });

  const outline = rings.map(r => path(r, false)).join('');
  const pad = size * 0.16;
  const view = [-pad, -pad, box.x1 - box.x0 + 2 * pad, box.y1 - box.y0 + 2 * pad].map(v => f(v / unit)).join(' ');
  const wide = +(box.x1 - box.x0 + 2 * pad).toPrecision(8), high = +(box.y1 - box.y0 + 2 * pad).toPrecision(8);
  const layer = (parts, fill) => parts.length ? `<path fill="${fill}" d="${parts.join('')}"/>` : '';
  const each = list => `<g fill="${paper}" stroke="${ink}" stroke-width="9" stroke-linejoin="round">`
    + list.map(([d, c]) => `<path d="${d}"/>${c ? `<path fill="${ink}" stroke="none" d="${c}"/>` : ''}`).join('') + '</g>';
  // Round the ground, two border lines, clear of it.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${high}" viewBox="${view}">`
    + `<g fill="none" stroke-linejoin="round"><path stroke="${ink}" stroke-width="76" d="${outline}"/><path stroke="${paper}" stroke-width="54" d="${outline}"/></g>`
    + `<path fill="${ink}" fill-rule="evenodd" d="${outline}"/>`
    + each(outer) + layer(edging, ink) + layer(bodies, paper) + layer(spines, paper) + layer(lines, ink) + layer(shade, ink)
    + '</svg>\n';
  // How much of the ground the scrolls and leaves cover.
  let held = 0, all = 0;
  for (const tile of tiles.values()) for (const id of tile) { if (id >= 0) all++; if (id > 0) held++; }
  const stats = {
    scrolls: nodes.length, leaves: leaves.length, roots: nodes.filter(n => !n.parent).length, size, margin,
    covered: held / all,
  };
  return { svg, routes, stats, plan, leaves: leaves.map(l => outlineOf(l.pts, l.side)) };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = [], options = {};
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (!arg.startsWith('--')) { files.push(arg); continue; }
    const value = process.argv[++i];
    options[arg.slice(2)] = /^(size|seed|margin|scrollMin|leafMin|limit)$/.test(arg.slice(2)) ? Number(value) : value;
  }
  if (files.length !== 2) {
    console.error('node build/english-scroll.mjs shape.json out.svg [--size 40] [--seed 1] [--ink "#000"] [--paper "#fff"]');
    process.exit(1);
  }
  const { svg, stats } = englishScroll(JSON.parse(readFileSync(files[0], 'utf8')), options);
  writeFileSync(files[1], svg);
  console.log(stats);
}
