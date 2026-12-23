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
//   2. englishScroll(): wind a stem into each circle, springing from its parent's, and let leaves grow from the stems
//      and from each other, each the longest that lies whole on free ground, so none is cut off by the border or by
//      another. All of it is one form, a stroke that swells along a curl to a round tip, in white on the dark ground.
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

// The most first.
function heapOf(rank) {
  const heap = [], swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; };
  return {
    size: () => heap.length,
    top: () => heap[0],
    push(item) {
      let i = heap.push(item) - 1;
      for (let p; i > 0 && rank(heap[p = (i - 1) >> 1]) < rank(heap[i]); i = p) swap(p, i);
    },
    pop() {
      const first = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0, c; (c = 2 * i + 1) < heap.length; i = c) {
          if (c + 1 < heap.length && rank(heap[c + 1]) > rank(heap[c])) c++;
          if (rank(heap[i]) >= rank(heap[c])) break;
          swap(i, c);
        }
      }
      return first;
    },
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
  const heap = heapOf(n => n.r), { push, pop } = heap;
  const promise = node => { const b = best(node); if (b) push({ node, r: b.r }); };
  const limit = options.limit ?? 60000;
  const grow = () => {
    while (heap.size() && nodes.length < limit) {
      const { node, r } = pop();
      const b = best(node);
      if (!b) continue;
      if (b.r < r - size * 1e-6 && heap.size() && b.r < heap.top().r) { push({ node, r: b.r }); continue; }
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

// ---- 2. the stroke ----
// Everything drawn is one form: a stroke that swells along a curl and ends in a round tip. A stem is a long one, a leaf
// a short one, an acanthus several from one root. Being a string of discs, it has no corner to cut off, and whether it
// lies clear of another is only whether their discs do.

// spine: points; width: each one's half width. at(s, v): the point s of the way along, v of the half width to the left.
function stroke(spine, width) {
  const n = spine.length, len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + hypot(spine[i][0] - spine[i - 1][0], spine[i][1] - spine[i - 1][1]));
  const L = len.at(-1), w = spine.map((_, i) => width(len[i] / L, i));
  const left = spine.map((_, i) => {
    const a = spine[max(0, i - 1)], b = spine[min(n - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
  });
  const at = (s, v) => {
    const q = clamp(s, 0, 1) * L;
    let lo = 1, hi = n - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (len[m] < q) lo = m + 1; else hi = m; }
    const t = clamp((q - len[lo - 1]) / (len[lo] - len[lo - 1] || 1), 0, 1), on = f => lerp(f(lo - 1), f(lo), t), r = on(i => w[i]) * v;
    return [on(i => spine[i][0]) + on(i => left[i][0]) * r, on(i => spine[i][1]) + on(i => left[i][1]) * r];
  };
  return { spine, w, L, left, at };
}

function outline({ spine, w, left }) {
  const side = v => spine.map((p, i) => [p[0] + left[i][0] * w[i] * v, p[1] + left[i][1] * w[i] * v]);
  const [x, y] = spine.at(-1), [nx, ny] = left.at(-1), r = w.at(-1), tip = [];
  for (let k = 1; k < 10; k++) { const a = (PI * k) / 10; tip.push([x + (nx * cos(a) + ny * sin(a)) * r, y + (ny * cos(a) - nx * sin(a)) * r]); }
  return [...side(1), ...tip, ...side(-1).reverse()];
}

// A habit: how a leaf grows, drawn one unit long from the origin along x and turning left. Every leaf is a habit moved,
// turned and scaled. lean: its angle to the stem; turn: how far it curls, gathering towards the tip; ball: the tip's
// size to the widest place's, which is belly along; worth: what a length of it counts for when leaves compete.
const STEPS = 60;
function habit({ turn, gather, width, ball, lean, belly = 0.56, worth = 1 }) {
  const spine = [[0, 0]];
  for (let i = 0, x = 0, y = 0; i < STEPS; i++) {
    const s = (i + 0.5) / STEPS, h = lean + turn * (0.3 * s + 0.7 * s ** gather);
    x += cos(h) / STEPS; y += sin(h) / STEPS;
    spine.push([x, y]);
  }
  const swell = s => width * max(0.03, lerp(max(0, sin(PI * s ** (Math.log(0.5) / Math.log(belly)))) ** 0.9, ball, smooth(clamp((s - 0.6) / 0.4, 0, 1))));
  const st = stroke(spine, swell), discs = [];
  for (let i = STEPS; i > 6; i -= i > 40 ? 2 : 4) discs.push([spine[i][0], spine[i][1], st.w[i], i / STEPS]);
  return { spine, w: st.w, discs, turn, worth, long: worth < 0.8 ? 1.5 : 1.05 };
}
const INNER = habit({ turn: 4.2, gather: 2.7, width: 0.19, ball: 0.66, lean: 0.22, belly: 0.5 });
const OUTER = [
  // lobes, curled right over, half over, or away from the stem
  { turn: 3.7, gather: 2.7, width: 0.145, ball: 0.7, lean: 0.35 },
  { turn: 3.7, gather: 2.7, width: 0.145, ball: 0.7, lean: 0.75 },
  { turn: 2.7, gather: 2.3, width: 0.145, ball: 0.62, lean: 0.4, worth: 0.97 },
  { turn: 2.7, gather: 2.3, width: 0.145, ball: 0.62, lean: 0.8, worth: 0.97 },
  { turn: -2.6, gather: 2.3, width: 0.14, ball: 0.66, lean: 1, worth: 0.85 },
  // pointed leaves, for the corners
  { turn: 1.4, gather: 1.6, width: 0.15, ball: 0.1, lean: 0.5, belly: 0.45, worth: 0.72 },
  { turn: -1.5, gather: 1.8, width: 0.15, ball: 0.1, lean: 0.7, belly: 0.45, worth: 0.72 },
  { turn: 0.7, gather: 1.6, width: 0.11, ball: 0.1, lean: 0.4, belly: 0.45, worth: 0.6 },
  { turn: -0.8, gather: 1.6, width: 0.11, ball: 0.1, lean: 0.8, belly: 0.45, worth: 0.6 },
].map(habit);

// ---- 3. the growth ----

const TURNS = 1.62; // how far a stem winds in
const coil = t => 0.94 * (1 - t / 1.93); // its distance from the middle, t turns in; the circle's radius is 1

function growth(plan) {
  const { rings, edges, box, size, margin } = plan, gap = size * 0.026;
  // A seedling on its own in a corner is left out: a neighbour's leaf reaches there.
  const rootOf = n => { while (n.parent) n = n.parent; return n; }, kin = new Map(), roots = [];
  for (const n of plan.nodes) { const q = rootOf(n); if (!kin.has(q)) roots.push(q); kin.set(q, (kin.get(q) ?? 0) + 1); }
  const weak = new Set(roots.filter(q => q.r < size * 0.4 && kin.get(q) < 3
    && plan.nodes.some(m => m.r > q.r && rootOf(m) !== q && hypot(m.x - q.x, m.y - q.y) < m.r + 2.5 * size)));
  const nodes = plan.nodes.filter(n => !weak.has(rootOf(n)));

  // The ground: every stroke's discs in a grid, each [x, y, r, whose, how far along, the stroke's left].
  const cell = size * 0.15, ground = new Map(), key = (i, j) => i * 1000003 + j;
  const col = x => floor((x - box.x0) / cell), row = y => floor((y - box.y0) / cell);
  const strokes = [];
  const add = s => {
    s.id = strokes.length;
    strokes.push(s);
    const { spine, w, left } = s.st;
    for (let i = 0; i < spine.length; i += 2) {
      const [x, y] = spine[i], r = w[i], disc = [x, y, r, s.id, i / (spine.length - 1), left[i][0], left[i][1]];
      for (let a = col(x - r); a <= col(x + r); a++) for (let b = row(y - r); b <= row(y + r); b++) {
        const k = key(a, b), held = ground.get(k);
        if (held) held.push(disc); else ground.set(k, [disc]);
      }
    }
    return s;
  };
  // Whether a disc is over the border: exactly where it is near, else from the middle of the grid's cell.
  const depths = new Map(), deep = (x, y) => (inside(rings, x, y) ? 1 : -1) * edgeDistance(edges, x, y);
  const over = (x, y, r) => {
    const a = col(x), b = row(y), k = key(a, b);
    let d = depths.get(k);
    if (d === undefined) depths.set(k, d = deep(box.x0 + (a + 0.5) * cell, box.y0 + (b + 0.5) * cell));
    return d - cell * 0.75 > r ? false : d + cell * 0.75 < r ? true : deep(x, y) < r;
  };

  // The longest leaf of a habit that can spring from a bud (p, heading h, side) and lie on free ground. may(whose, how
  // far along it, how far along the leaf, the leaf's length) says what it may lie under or over. Even so it never
  // comes out on the other side of what it springs from.
  const longest = (kind, bud, least, most, may) => {
    const { p, h, side, from } = bud, ch = cos(h), sh = sin(h);
    let own = false, first = 0; // whether its own stem was in the way, and which disc met something: try that one first
    const free = k => {
      const n = kind.discs.length;
      for (let i = 0; i < n; i++) {
        const now = (first + i) % n, [u, v, w, s] = kind.discs[now];
        const x = p[0] + k * (u * ch - v * side * sh), y = p[1] + k * (u * sh + v * side * ch), r = w * k, reach = r + gap;
        if (over(x, y, r + margin * 0.7)) { first = now; own = false; return false; }
        for (let a = col(x - reach); a <= col(x + reach); a++) for (let b = row(y - reach); b <= row(y + reach); b++) {
          const held = ground.get(key(a, b));
          if (held) for (const d of held) {
            const dx = d[0] - x, dy = d[1] - y, m = reach + d[2];
            if (dx * dx + dy * dy >= m * m) continue;
            if (may(d[3], d[4], s, k) && !(d[3] === from && abs(dx * d[6] - dy * d[5]) < d[2] + r * 0.3 && -(dx * d[5] + dy * d[6]) * side - r < -d[2] * 0.8)) continue;
            first = now; own = d[3] === from;
            return false;
          }
        }
      }
      return true;
    };
    // A longer one may come out from behind its own stem; but where a short one meets another leaf, so does a long one.
    let k = 0;
    for (let q = least; q <= most * 1.001; q *= 1.12) { if (free(q)) k = q; else if (k || !own) break; }
    if (!k) return 0;
    for (let j = 0, bad = k * 1.12; j < 4; j++) { const m = (k + bad) / 2; if (m <= most && free(m)) k = m; else bad = m; }
    return k;
  };
  const leaf = (kind, { p, h, side }, k) => stroke(
    kind.spine.map(([x, y]) => [p[0] + k * (x * cos(h) - y * side * sin(h)), p[1] + k * (x * sin(h) + y * side * cos(h))]), (_, i) => kind.w[i] * k);

  // Stems: each leaves its parent's before the circles touch, and winds in to a ball.
  const on = (n, t) => { const a = n.a + n.dir * t * TAU, r = n.r * coil(t); return [n.x + r * cos(a), n.y + r * sin(a)]; };
  const heading = (n, t) => { const a = on(n, t - 1e-4), b = on(n, t + 1e-4); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  for (const n of nodes) {
    const pts = [], from = n.parent ? 0.1 : 0, N = 200, IN = 24;
    if (n.parent) {
      const q = n.parent, touch = mod((Math.atan2(n.y - q.y, n.x - q.x) - q.a) * q.dir) / TAU, t0 = max(0.02, touch - 0.13 * sqrt(n.r / q.r));
      const a = on(q, t0), b = on(n, from), ha = heading(q, t0), hb = heading(n, from), arm = hypot(b[0] - a[0], b[1] - a[1]) * 0.38;
      const c = [a[0] + cos(ha) * arm, a[1] + sin(ha) * arm], d = [b[0] - cos(hb) * arm, b[1] - sin(hb) * arm];
      for (let i = 0; i < IN; i++) {
        const t = i / IN, u = 1 - t;
        pts.push([0, 1].map(k => u ** 3 * a[k] + 3 * u * u * t * c[k] + 3 * u * t * t * d[k] + t ** 3 * b[k]));
      }
    }
    for (let i = 0; i <= N; i++) pts.push(on(n, lerp(from, TURNS, i / N)));
    const foot = n.parent ? 0.5 : 0.15;
    n.stem = add({
      kind: 'stem', node: n, side: n.dir, parent: n.parent ? n.parent.stem.id : -1,
      st: stroke(pts, s => n.r * (lerp(0.08, 0.04, min(1, s / 0.85)) * lerp(foot, 1, min(1, s / 0.12)) + 0.065 * clamp((s - 0.88) / 0.12, 0, 1) ** 1.2)),
    });
  }

  // Inner leaves: a fan in the lane between the coils, each root over the leaf before, every tip in sight.
  for (const n of nodes) {
    const kin = new Set(), { spine, L } = n.stem.st, own = n.stem.id;
    for (let i = 0; i < 9; i++) {
      const t = (n.parent ? 0.1 : 0.01) + i / 8.5, p = on(n, t);
      let u0 = 0, near = Infinity;
      spine.forEach((q, j) => { const d = hypot(q[0] - p[0], q[1] - p[1]); if (d < near) { near = d; u0 = j / (spine.length - 1); } });
      const bud = { p, h: heading(n, t), side: n.dir, from: own };
      const k = longest(INNER, bud, n.r * 0.3, n.r * 1.3, (id, u, s, k) => (kin.has(id) ? u < 0.72 : id === own && (s < 0.5 || (s < 0.85 && u > u0)) && abs(u - u0) * L < k));
      if (k) kin.add(add({ kind: 'inner', side: n.dir, st: leaf(INNER, bud, k), parent: own }).id);
    }
  }

  // Outer leaves: from the backs of the stems and of each other, the longest always next, roots overlapping. Ground is
  // only ever taken, so what a bud promised is the most it can do: look again when its turn comes.
  const heap = heapOf(b => b.score), least = size * 0.2;
  const best = bud => {
    const { L } = strokes[bud.from].st;
    const may = (id, u, s, k) => (id === bud.from ? s < 0.7 && abs(u - bud.u) * L < k * 0.9
      : strokes[id].parent === bud.from && strokes[id].kind === 'outer' && s < 0.62 && u < 0.62);
    bud.score = 0;
    bud.most ??= OUTER.map(kind => size * kind.long);
    for (const [i, kind] of OUTER.entries()) {
      if (bud.most[i] * kind.worth <= bud.score) continue;
      const k = bud.most[i] = longest(kind, bud, max(least, min(bud.w, size * 0.08) * 4), bud.most[i], may);
      if (k * kind.worth > bud.score) { bud.score = k * kind.worth; bud.k = k; bud.kind = kind; }
    }
    return bud.score > 0;
  };
  const buds = (s, along) => {
    const { spine, w, left } = s.st;
    for (const u of along) for (const side of [1, -1]) {
      const i = floor(u * (spine.length - 1)), [nx, ny] = left[i], e = w[i] * 0.6 * side;
      const bud = { p: [spine[i][0] + nx * e, spine[i][1] + ny * e], h: Math.atan2(-nx, ny), side, u, w: w[i], from: s.id };
      if (best(bud)) heap.push(bud);
    }
  };
  for (const n of nodes) buds(n.stem, Array.from({ length: 46 }, (_, i) => 0.01 + i * 0.0152));
  while (heap.size()) {
    const bud = heap.pop(), was = bud.score;
    if (!best(bud)) continue;
    if (bud.score < was * 0.97) { heap.push(bud); continue; }
    buds(add({ kind: 'outer', side: bud.side * Math.sign(bud.kind.turn), st: leaf(bud.kind, bud, bud.k), parent: bud.from }), [0.06, 0.15, 0.25, 0.36, 0.5, 0.65]);
  }

  // How much of the ground is held.
  const rnd = random(7);
  let held = 0, all = 0;
  for (let i = 0; i < 40000; i++) {
    const x = lerp(box.x0, box.x1, rnd()), y = lerp(box.y0, box.y1, rnd());
    if (!inside(rings, x, y)) continue;
    all++;
    if ((ground.get(key(col(x), row(y))) ?? []).some(d => hypot(d[0] - x, d[1] - y) < d[2] + gap)) held++;
  }
  // Back to front: what springs from a thing lies under it, except that inner leaves lie each over the one before.
  const of = kind => strokes.filter(s => s.kind === kind);
  return { nodes, gap, held: held / max(1, all), strokes: [...of('outer').reverse(), ...of('inner'), ...of('stem').reverse()] };
}

// ---- 4. the graver ----

export function englishScroll(input, options = {}) {
  const plan = route(input, options), { rings, box, size, margin } = plan;
  const { nodes, strokes, held } = growth(plan);
  plan.nodes = nodes;
  const ink = options.ink ?? '#000', paper = options.paper ?? '#fff';

  // Written in units of a 500th of a scroll, from the shape's corner, so the file is as small whatever the units are.
  const unit = size / 500;
  const local = q => [Math.round((q[0] - box.x0) / unit), Math.round((q[1] - box.y0) / unit)];
  const path = (pts, curved = true) => {
    const q = pts.map(local).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
    if (q.length < 3) return '';
    // Curved: through the middle of every side, bending at the points between.
    const mid = i => { const a = q[i % q.length], b = q[(i + 1) % q.length]; return [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)]; };
    let [x, y] = curved ? mid(q.length - 1) : q[0], d = `M${x} ${y}${curved ? 'q' : 'l'}`;
    const put = (...v) => { for (const n of v) d += (n >= 0 && /\d$/.test(d) ? ' ' : '') + n; };
    for (let i = curved ? 0 : 1; i < q.length; i++) {
      const [u, v] = curved ? mid(i) : q[i];
      if (curved) put(q[i][0] - x, q[i][1] - y);
      put(u - x, v - y);
      [x, y] = [u, v];
    }
    return d + 'z';
  };
  // A graver's line down a stroke, from s0 to s1 along and v0 to v1 across: in quickly, and out to nothing.
  const cut = (st, s0, s1, v0, v1, wide, n) => {
    const pts = Array.from({ length: n + 1 }, (_, i) => st.at(lerp(s0, s1, i / n), lerp(v0, v1, i / n)));
    const line = stroke(pts, s => (wide / 2) * min(1, s * 6) * (1 - s) ** 0.8), side = v => pts.map((p, i) => [p[0] + line.left[i][0] * line.w[i] * v, p[1] + line.left[i][1] * line.w[i] * v]);
    return path([...side(1), ...side(-1).reverse()]);
  };
  const drawn = strokes.map(({ kind, st, side, node }) => {
    let shade = '';
    if (kind === 'stem') {
      for (let k = 0; k < 2; k++) shade += cut(st, 0.02, 0.8 - k * 0.15, side * (k * 0.35 - 0.5), side * (k * 0.35 - 0.4), node.r * 0.018, 60);
    } else { // fanning from the root, down the hollow side
      const n = min(6, 3 + floor((st.L / size) * 3.5)), wide = min(st.L * 0.019, size * 0.015);
      for (let k = 0; k < n; k++) { const v = 0.78 - (k * 1.35) / n; shade += cut(st, 0.02 + (k * 0.25) / n, 0.86 - (k * 0.5) / n, side * v, side * (v - 0.04), wide, 9); }
    }
    const few = { ...st, spine: [], w: [], left: [] }, last = st.spine.length - 1;
    for (let i = 0; i <= last; i += i < last - 2 ? 3 : 1) { few.spine.push(st.spine[i]); few.w.push(st.w[i]); few.left.push(st.left[i]); }
    return `<path stroke-width="${Math.round(min(size * 0.026, st.L * 0.05) / unit)}" d="${path(outline(few))}"/>` + (shade && `<path fill="${ink}" stroke="none" d="${shade}"/>`);
  });

  const border = rings.map(r => path(r, false)).join('');
  const pad = size * 0.16, across = box.x1 - box.x0 + 2 * pad, down = box.y1 - box.y0 + 2 * pad;
  const view = [-pad, -pad, across, down].map(v => Math.round(v / unit)).join(' ');
  // Round the ground, two border lines, clear of it.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${+across.toPrecision(8)}" height="${+down.toPrecision(8)}" viewBox="${view}">`
    + `<g fill="none" stroke-linejoin="round"><path stroke="${ink}" stroke-width="76" d="${border}"/><path stroke="${paper}" stroke-width="54" d="${border}"/></g>`
    + `<path fill="${ink}" fill-rule="evenodd" d="${border}"/>`
    + `<g fill="${paper}" stroke="${ink}" stroke-linejoin="round">${drawn.join('')}</g></svg>\n`;
  const routes = strokes.map(s => ({ id: s.id, parent: s.parent, leaf: s.kind !== 'stem', points: s.st.spine })).sort((a, b) => a.id - b.id);
  const stats = { scrolls: nodes.length, leaves: strokes.length - nodes.length, roots: nodes.filter(n => !n.parent).length, size, margin, covered: held };
  return { svg, routes, stats, plan, strokes };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = [], options = {};
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (!arg.startsWith('--')) { files.push(arg); continue; }
    const value = process.argv[++i];
    options[arg.slice(2)] = /^(size|seed|margin|scrollMin|limit)$/.test(arg.slice(2)) ? Number(value) : value;
  }
  if (files.length !== 2) {
    console.error('node build/english-scroll.mjs shape.json out.svg [--size 40] [--seed 1] [--ink "#000"] [--paper "#fff"]');
    process.exit(1);
  }
  const { svg, stats } = englishScroll(JSON.parse(readFileSync(files[0], 'utf8')), options);
  writeFileSync(files[1], svg);
  console.log(stats);
}
