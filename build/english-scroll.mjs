// Engravers' scroll, filling any polygon: English, or American (style).
//
// The small scroll of London best guns. Every form springs from the back of another: its stem runs along that back, parts
// from it, and coils the other way (one scroll's anatomy is in scroll-anatomy.mjs). So filling a shape is one move, made
// again and again:
//
//   1. scrolls  from every place on every back, for each length of tail, the largest scroll that lies whole on free
//               ground. The largest anywhere is drawn next. Its line is a growth spiral, like a shell's, some opening faster and
//               some slower, but never bent to fit. The first springs from the border, and so does another wherever the rest can't reach.
//               Holes come before all else: a small one is the eye of a scroll, opened to hold it, or the heart of a flower;
//               one of an odd shape has feathers laid along its outline;
//               round a large one scrolls wheel, their stems running along its edge.
//   2. motifs   here and there in the hollows, something else: a tendril, a bud, a flower, berries (scroll-motifs.mjs).
//   3. leaves   where no scroll fits, in the crotches where two forms part, along the border, in the corners: a leaf
//               springs from the back, its lobes fanning out, each as far as there is ground.
//   4. ground   nothing is drawn smaller than the detail, so what is left then is bare ground, and it stays bare.
//
// import { englishScroll } from './english-scroll.mjs';  englishScroll(rings, options) → { svg, routes, stats, forms, plan }
// node build/scroll-cli.mjs shape.json out.svg [--size 40] [--detail 1] [--seed 1] [--ink "#000"] [--paper "#fff"]
//      [--inner logo.svg] [--inner-box x,y,width] [--halo 6] [--corners sharp] [--unround 13] [--motifs curl,bud,...|none] [--style american] [--border leaves|beads|teeth|vine|laurel|rope|wave|braid]
//      [--text "words" --font font.ttf] [--holes plain|feathers] [--composed yes] [--symmetry any|turn|mirror|none] [--bloom yes] [--arms 7] [--border-width 8]
// shape.json can be an SVG instead, to fill a logo with scroll.
//
// rings: one ring of [x, y] points, or several (holes and separate islands, even-odd), wound either way, any units.
// style: 'english' (left out), or 'american': stems that end in balls, on dark ground, with tendrils and leaves standing apart in
// them (scroll-american.mjs). The way of filling is the same; STYLES, below, says what differs.
// border: a band just inside the outline, of 'leaves', 'beads' or 'teeth'; borderWidth how wide (left out, a quarter of size). Or of 'vine',
// 'laurel', 'rope', 'wave' or 'braid' (scroll-borders.mjs; left out, two fifths of size), which a composed design's great scrolls
// break through, up to about a third of it.
// size: the radius of a full scroll, in the shape's units (left out, it is judged from the area).
// detail: the narrowest mark the tool can make, in the same units (left out, a fiftieth of size).
// composed: true to read the shape before filling it, as an engraver does (scroll-plan.mjs, and composed below): its axis is found, great
// scrolls are laid in its lobes with their tails run out into its points, smaller ones spring off the tails, flowers stand on the
// axis, one half mirrors the other, and only then is the rest filled as ever. A shape that comes round to itself as it is turned (any
// triangle, a square, a star, a disc) has a great scroll or more for each part instead, turning about the middle. Not with inner.
// bloom: true for the design to grow out of a middle instead of round the edge, false for it not to (left out, it does where the shape has a
// middle worth growing from: blooms, in scroll-plan.mjs): a flower where there is most room, or the shape's holes, every
// one. arms: how many spring from it (left out, as many as suit).
// symmetry: 'any' (left out), or only 'turn', 'mirror' or 'none'. axis: { c, angle, off }, to say which.
// motifs: which motifs may be used, a list from MOTIF_NAMES (left out, the style's own; [] for leaves alone). Any goes with either style:
// curl, bud, blossom, berries, comma and flame spring from a back (scroll-motifs.mjs); star, palmette, bloom and check are cut to
// the measure of where they stand (scroll-fitted.mjs);
// wings too, seven turning about a point (scroll-wings.mjs), only if it is named.
// holes: 'plain' to pay them no attention, but for keeping out; 'feathers' for a row of feathers round every one, and round inner.
// inner: something to leave in the middle for the scroll to grow round, such as a logo: an SVG, path data, or rings.
// innerBox: [x, y, width], where it goes (left out, an SVG goes where there is most room, and rings stay where they are).
// halo: how much bare ground is left round it. corners: 'round', or 'sharp' for a line round it with corners like its own (and the shape's border too);
// unround: how round the shape's own corners are, in its own units, for that line to have them sharp all the same.
// routes: every form's line, parents before children, for a plotter, a laser or a CNC spindle.

import { motif, MOTIF_NAMES as SPRUNG } from './scroll-motifs.mjs';
import { american } from './scroll-american.mjs';
import { star, palmette, bloom, check, banded, stroke, BORDERS } from './scroll-fitted.mjs';
import { laced, LACES } from './scroll-borders.mjs';
import { cut as bitten } from './scroll-cut.mjs';
import { wings } from './scroll-wings.mjs';
import { axisOf, turnsOf, blooms } from './scroll-plan.mjs';
import { readSvg, silhouette, signedArea, cornered, reckoner, locator } from './svg-shape.mjs';
import { engraveScroll, lineRadius, outline, share, even, FEET, FEWEST, DEG } from './scroll-anatomy.mjs';

const { PI, min, max, abs, cos, sin, hypot, floor, ceil, sqrt, atan2, round, exp } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => min(b, max(a, x));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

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

// Holes may come before what they are cut in, as in a file they often do.
const outerFirst = rings => (rings.some(r => abs(signedArea(r)) > abs(signedArea(rings[0]))) ? rings.toSorted((a, b) => abs(signedArea(b)) - abs(signedArea(a))) : rings);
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

// The same for many points: the sides sorted into bands by height, so that each point meets only a few of them.
export function bands(rings, wound = false) { // wound: as SVG fills by itself, not even-odd
  let low = Infinity, high = -Infinity, n = 0;
  for (const ring of rings) { n += ring.length; for (const p of ring) { low = min(low, p[1]); high = max(high, p[1]); } }
  const many = clamp(n >> 2, 1, 1024), tall = (high - low) / many || 1, lists = Array.from({ length: many }, () => []), band = y => clamp(floor((y - low) / tall), 0, many - 1);
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay !== by) for (let k = band(min(ay, by)), to = band(max(ay, by)); k <= to; k++) lists[k].push(ax, ay, bx, by);
  }
  const flat = lists.map(l => Float64Array.from(l));
  return (x, y) => {
    if (!(y >= low && y <= high)) return false;
    const l = flat[band(y)];
    if (wound) { let n = 0; for (let i = 0; i < l.length; i += 4) if ((l[i + 1] > y) !== (l[i + 3] > y) && x < ((l[i + 2] - l[i]) * (y - l[i + 1])) / (l[i + 3] - l[i + 1]) + l[i]) n += l[i + 1] > l[i + 3] ? 1 : -1; return n !== 0; }
    let hit = false;
    for (let i = 0; i < l.length; i += 4) if ((l[i + 1] > y) !== (l[i + 3] > y) && x < ((l[i + 2] - l[i]) * (y - l[i + 1])) / (l[i + 3] - l[i + 1]) + l[i]) hit = !hit;
    return hit;
  };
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
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i], t = clamp((x - e.ax) * e.ux + (y - e.ay) * e.uy, 0, e.len), a = x - e.ax - e.ux * t, b = y - e.ay - e.uy * t, d = a * a + b * b;
    if (d < best) best = d;
  }
  return sqrt(best);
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

// A ring with no more points than its shape needs, to within off.
const lighter = (r, off) => { const t = thinned([...r, r[0]], off).slice(0, -1); return t.length > 2 ? t : r; };

// Something to grow round: where it goes, and the line round it that the scroll keeps out of.
function setInside(outer, edges, box, options, near) {
  const lies = bands(outer), beside = locator(edges, near / 4);
  const drawing = typeof options.inner === 'string', from = drawing ? readSvg(options.inner) : readRings(options.inner);
  const [x0, y0, x1, y1] = from.flat().reduce(([a, b, c, d], [x, y]) => [min(a, x), min(b, y), max(c, x), max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]), wide = x1 - x0, tall = y1 - y0;
  if (!(wide > 0 && tall > 0)) throw new Error('english-scroll: inner has no area');
  let [x, y, across] = options.innerBox ?? [x0, y0, wide];
  if (drawing && !options.innerBox) { // the roomiest place, the nearer the middle the better
    let best = 0;
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, places = [];
    for (let j = 1; j < 40; j++) for (let i = 1; i < 40; i++) places.push([lerp(box.x0, box.x1, i / 40), lerp(box.y0, box.y1, j / 40)]);
    const holds = (p, q, w) => { const h = (w * tall) / wide; for (let i = 0; i <= 10; i++) for (const [a, b] of [[i / 10, 0], [i / 10, 1], [0, i / 10], [1, i / 10]]) if (!lies(p + (a - 0.5) * w, q + (b - 0.5) * h)) return false; return true; };
    for (const [p, q] of places.sort((a, b) => hypot(a[0] - cx, a[1] - cy) - hypot(b[0] - cx, b[1] - cy))) while (holds(p, q, max(best * 1.03, (box.x1 - box.x0) / 100))) { best = max(best * 1.03, (box.x1 - box.x0) / 100); [x, y] = [p, q]; }
    if (!best) throw new Error('english-scroll: no room for inner; say where with innerBox');
    across = best * 0.6;
    x -= across / 2; y -= (across * tall) / wide / 2;
  }
  const k = across / wide, rings = from.map(r => lighter(r.map(([a, b]) => [x + (a - x0) * k, y + (b - y0) * k]), near * 0.0005)), sharp = options.corners === 'sharp', halo = options.halo ?? near * (sharp ? 0.09 : 0.16);
  if (!(halo > near * 0.05)) throw new Error('english-scroll: halo is too narrow for the border round what is inside');
  const step = max(halo / (sharp ? 16 : 6), max(across, across * tall / wide) / (sharp ? 1600 : 400)), filled = bands(rings, drawing), hand = list => Math.sign(signedArea(list.reduce((a, r) => (abs(signedArea(r)) > abs(signedArea(a)) ? r : a))));
  const far = reckoner(rings, step * 8), tidy = r => cornered(thinned([...r, r[0]], step * (sharp ? 0.3 : 0.06)).slice(0, -1), sharp ? step * 5 : 0);
  let away = far;
  if (sharp) { // corners as sharp as can be: from inside the shape's own rounding, out again without any
    const off = (options.unround ?? 0) * k, core = silhouette(rings, filled, far, -off, step).filter(r => r.length > 8).map(tidy).filter(r => r.length > 2);
    if (core.length) { const from = reckoner(core, step * 8, 3, hand(core)); away = (x, y) => (filled(x, y) ? far(x, y) : min(from(x, y) - off, far(x, y) + halo * 0.3)); }
  }
  const outline = silhouette(rings, filled, away, halo, step, halo * (sharp ? 3 : 1)), out = hand(outline);
  // Its openings are ground too, all but slivers no wider than a few marks.
  const broad = r => (2 * abs(signedArea(r))) / r.reduce((a, [p, q], i) => a + hypot(r[(i + 1) % r.length][0] - p, r[(i + 1) % r.length][1] - q), 0);
  const keep = outline.filter(r => Math.sign(signedArea(r)) === out || broad(r) > near * 0.03).map(tidy);
  if (keep.flat().some(p => !lies(...p) || edgeDistance(beside(...p), ...p) < near * 0.12)) throw new Error('english-scroll: inner does not lie wholly inside the shape');
  return { rings, keep, rule: drawing ? 'nonzero' : 'evenodd' };
}

// ---- holes ----
// A hole as something to grow round: its middle, and how far out from there everything keeps, by angle. Only a roundish one
// with nothing in it; null for any other. Its corners are taken softly, so that what winds round it never kinks.
const SPOKES = 120;
function holeOf(ring, rings, within, off) {
  const area = signedArea(ring), n = ring.length;
  let cx = 0, cy = 0;
  ring.forEach(([x, y], i) => { const [u, v] = ring[(i + 1) % n], [ox, oy] = ring[0], k = (x - ox) * (v - oy) - (u - ox) * (y - oy); cx += (x + u - 2 * ox) * k; cy += (y + v - 2 * oy) * k; });
  const c = [ring[0][0] + cx / (6 * area), ring[0][1] + cy / (6 * area)], far = [];
  if (within(...c)) return null;
  for (let i = 0; i < SPOKES; i++) {
    const a = (i / SPOKES) * 2 * PI, ux = cos(a), uy = sin(a), hits = [];
    for (let k = 0; k < n; k++) {
      const x = ring[k][0] - c[0], y = ring[k][1] - c[1], ex = ring[(k + 1) % n][0] - c[0] - x, ey = ring[(k + 1) % n][1] - c[1] - y, d = ux * ey - uy * ex;
      if (!d) continue;
      const t = (x * ey - y * ex) / d, q = (x * uy - y * ux) / d;
      if (t > 0 && q > -1e-9 && q < 1 + 1e-9 && !hits.some(o => abs(o - t) < t * 1e-6)) hits.push(t);
    }
    if (hits.length !== 1) return null; // round a corner of itself, seen from there
    if (!within(c[0] + ux * (hits[0] + off * 0.2), c[1] + uy * (hits[0] + off * 0.2))) return null;
    far.push(hits[0]);
  }
  const least = min(...far), most = max(...far), at = i => far[(i + SPOKES) % SPOKES];
  if (most > least * 2.1 || ring.length < 3 || rings.some(r => r !== ring && r.some(([x, y]) => hypot(x - c[0], y - c[1]) < least))) return null;
  // A smooth oval round it all: the turns once and twice round of its edge, and as far out as it takes to clear its corners.
  const wave = [1, 2].flatMap(k => [cos, sin].map(f => [k, f, (far.reduce((a, d, i) => a + d * f((k * i * 2 * PI) / SPOKES), 0) * 2) / SPOKES]));
  const oval = far.map((_, i) => wave.reduce((a, [k, f, w]) => a + w * f((k * i * 2 * PI) / SPOKES), 0)), clear = max(...far.map((d, i) => d - oval[i])), soft = oval.map(d => d + clear + off);
  const reach = (x, y) => { const a = ((atan2(y, x) / (2 * PI) + 1) % 1) * SPOKES, i = floor(a); return lerp(soft[i % SPOKES], soft[(i + 1) % SPOKES], a - i); };
  // And its own outline, just clear of it, for what fills the corners; and how many corners that has.
  const M = SPOKES * 3, off2 = reckoner([ring], least / 4), hug = Array.from({ length: M }, (_, i) => { const u = cos((i / M) * 2 * PI), v = sin((i / M) * 2 * PI); let d = most + off * 1.5, step = off * 0.25; while (d > least && off2(c[0] + u * (d - step), c[1] + v * (d - step)) >= off && !(d - step < at(round((i / M) * SPOKES)) * 0.98)) d -= step; let low = d - step; for (let k = 0; k < 9; k++) { const m = (low + d) / 2; if (off2(c[0] + u * m, c[1] + v * m) >= off) d = m; else low = m; } return d; });
  const hugs = t => { const a = (((t / (2 * PI)) % 1) + 1) % 1 * M, i = floor(a) % M; return lerp(hug[i], hug[(i + 1) % M], a - floor(a)); };
  const peaks = far.map((d, i) => i).filter(i => far[i] > least * 1.08 && Array.from({ length: 15 }, (_, k) => k - 7).every(k => at(i + k) < far[i] || (at(i + k) === far[i] && k >= 0)));
  return { c, reach, hugs, corners: peaks.length, corner: ((peaks[0] ?? 0) / SPOKES) * 2 * PI, true: max(...soft.map((d, i) => d - off - far[i])) < off, edge: ring, r: soft.reduce((a, b) => a + b) / SPOKES, most: max(...soft), ring: soft.map((d, i) => [c[0] + d * cos((i / SPOKES) * 2 * PI), c[1] + d * sin((i / SPOKES) * 2 * PI)]) };
}
// A scroll with its eye opened to hold a hole: every distance from the eye pushed out, hardly at all at the scroll's own edge,
// to the hole's edge at the eye itself. Nothing of it is cut off, and it winds round the hole as it would round its eye.
function poseRound(hole, turned, r, dir) {
  const c = cos(turned) * r, s = sin(turned) * r;
  return { put: ([a, b]) => {
    const x = a * c - b * dir * s, y = a * s + b * dir * c, d = hypot(x, y) || r * 1e-9, h = d / r, q = hole.reach(x, y) / r, k = (sqrt(h * h * (1 - q * q) + q * q) * r) / d;
    return [hole.c[0] + x * k, hole.c[1] + y * k];
  } };
}

// ---- free ground ----
// How far it is from any point to the nearest thing, negative inside one, read from a grid. Kept in tiles, only where the
// shape is, so a long thin shape across a wide box costs no more than its area.

const TILE = 32;
// Only within the region given, if any.
function groundOf(within, nearest, edges, box, step, region) {
  const wide = ceil((box.x1 - box.x0) / step / TILE) + 2, x0 = box.x0 - step * TILE, y0 = box.y0 - step * TILE;
  const tall = ceil((box.y1 - box.y0) / step / TILE) + 2, across = step * TILE, tiles = new Array(wide * tall);
  const each = (e, reach, f) => { // tiles that an edge comes near
    const n = ceil(e.len / across) + 1, seen = new Set();
    for (let i = 0; i <= n; i++) {
      const x = e.ax + e.ux * e.len * (i / n), y = e.ay + e.uy * e.len * (i / n), k = ceil(reach / across) + 1, a = floor((x - x0) / across), b = floor((y - y0) / across);
      for (let q = b - k; q <= b + k; q++) for (let p = a - k; p <= a + k; p++) if (p >= 0 && q >= 0 && p < wide && q < tall && !seen.has(q * wide + p)) { seen.add(q * wide + p); f(q * wide + p, p, q); }
    }
  };
  const close = new Map();
  for (const e of edges) each(e, across, k => { if (close.has(k)) close.get(k).push(e); else close.set(k, [e]); });
  for (let q = 0; q < tall; q++) for (let p = 0; p < wide; p++) {
    const k = q * wide + p, mine = close.get(k), tx = x0 + p * across, ty = y0 + q * across;
    if (region && (tx > region[2] || ty > region[3] || tx + across < region[0] || ty + across < region[1])) continue;
    if (!mine && !within(tx + across / 2, ty + across / 2)) continue;
    const cells = new Float32Array(TILE * TILE).fill(mine ? 0 : across);
    if (mine) for (let j = 0; j < TILE; j++) {
      const y = ty + (j + 0.5) * step;
      for (let i = 0, held = false; i < TILE; i++) { // a step on, it is inside if it was, unless the edge is within the step
        const x = tx + (i + 0.5) * step, d = edgeDistance(nearest(x, y), x, y);
        if (!i || d < step * 1.01) held = within(x, y);
        cells[j * TILE + i] = held ? min(across, d) : -min(across, d);
      }
    }
    tiles[k] = cells;
  }
  const cell = (i, j) => { // of the whole grid
    if (i < 0 || j < 0 || i >= wide * TILE || j >= tall * TILE) return -across;
    const t = tiles[((j / TILE) | 0) * wide + ((i / TILE) | 0)];
    return t ? t[(j % TILE) * TILE + (i % TILE)] : -across;
  };
  const at = (x, y) => {
    const u = (x - x0) / step - 0.5, v = (y - y0) / step - 0.5, i = floor(u), j = floor(v), a = u - i, b = v - j;
    if (i >= 0 && j >= 0 && i < wide * TILE && j < tall * TILE && (i & 31) !== 31 && (j & 31) !== 31) { // all four in one tile
      const t = tiles[(j >> 5) * wide + (i >> 5)];
      if (!t) return -across;
      const k = ((j & 31) << 5) + (i & 31);
      return (t[k] * (1 - a) + t[k + 1] * a) * (1 - b) + (t[k + 32] * (1 - a) + t[k + 33] * a) * b;
    }
    return (cell(i, j) * (1 - a) + cell(i + 1, j) * a) * (1 - b) + (cell(i, j + 1) * (1 - a) + cell(i + 1, j + 1) * a) * b;
  };
  // Takes the ground under a form, an outline of points; more, if it is too thin for the grid to feel.
  const take = (pts, reach, more = 0) => {
    let [ax, ay, bx, by] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of pts) { ax = min(ax, x); ay = min(ay, y); bx = max(bx, x); by = max(by, y); }
    if (region) { ax = max(ax, region[0] - across); ay = max(ay, region[1] - across); bx = min(bx, region[2] + across); by = min(by, region[3] + across); }
    const sides = toEdges([pts]).filter(e => e.len > 0), within = bands([pts]), far = new Float64Array(sides.length), n = 8; // looked at in blocks, with only the sides that can matter there
    for (let J = floor((ay - reach - y0) / step / n); J <= (by + reach - y0) / step / n; J++) for (let I = floor((ax - reach - x0) / step / n); I <= (bx + reach - x0) / step / n; I++) {
      const cx = x0 + (I + 0.5) * n * step, cy = y0 + (J + 0.5) * n * step, half = n * step * 0.72;
      let least = Infinity;
      sides.forEach((e, i) => { const t = clamp((cx - e.ax) * e.ux + (cy - e.ay) * e.uy, 0, e.len); least = min(least, far[i] = hypot(cx - e.ax - e.ux * t, cy - e.ay - e.uy * t)); });
      const whole = within(cx, cy);
      if (!whole && least > reach + half) continue;
      const some = sides.filter((_, i) => far[i] <= least + 2 * half);
      for (let j = J * n; j < J * n + n; j++) for (let i = I * n; i < I * n + n; i++) {
        if (i < 0 || j < 0 || i >= wide * TILE) continue;
        const t = tiles[floor(j / TILE) * wide + floor(i / TILE)];
        if (!t) continue;
        const x = x0 + (i + 0.5) * step, y = y0 + (j + 0.5) * step, d = edgeDistance(some, x, y), k = (j % TILE) * TILE + (i % TILE);
        t[k] = min(t[k], (least > half ? whole : within(x, y)) ? -d - more : d - more);
      }
    }
  };
  const most = () => tiles.reduce((a, t) => (t ? t.reduce((b, v) => (v > b ? v : b), a) : a), 0);
  return { at, take, step, most };
}

// ---- forms ----

// Only the points that tell a line's shape, to within off.
function thinned(p, off) {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  for (const todo = [[0, p.length - 1]]; todo.length;) {
    const [i, j] = todo.pop(), [ax, ay] = p[i], d = hypot(p[j][0] - ax, p[j][1] - ay); let most = off, m = 0;
    for (let k = i + 1; k < j; k++) { const h = d < off ? hypot(p[k][0] - ax, p[k][1] - ay) : abs((p[j][0] - ax) * (p[k][1] - ay) - (p[j][1] - ay) * (p[k][0] - ax)) / d; if (h > most) { most = h; m = k; } }
    if (m) { keep[m] = 1; todo.push([i, m], [m, j]); }
  }
  return p.filter((_, i) => keep[i]);
}

// Points along a line, evenly, with the way it runs: [x, y, ux, uy].
function along(pts, step) {
  const out = [];
  let left = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], d = hypot(bx - ax, by - ay);
    if (!d) continue;
    for (; left <= d; left += step) out.push([lerp(ax, bx, left / d), lerp(ay, by, left / d), (bx - ax) / d, (by - ay) / d]);
    left -= d;
  }
  return out;
}

// The motifs that spring from a back, and one that stands by itself, drawn only when it is asked for: Wendy will draw how it
// should look (December 2026).
export const MOTIF_NAMES = [...SPRUNG, 'star', 'palmette', 'bloom', 'check', 'wings'];

// The styles. Filling a shape is the same in all of them; what they differ in is how one scroll is cut, and this: how large
// a scroll is to the shape (the shape's breadth over that), the smallest beside it, how fast they open, how close together the
// small things may stand (to one of the same kind, and to any), and what those are.
export const STYLES = {
  english: { breadth: 7, least: 0.27, rates: [0.86, 1.16], apart: [1.7, 0.85], motifs: ['curl', 'bud', 'blossom', 'berries'] },
  american: { breadth: 5.2, least: 0.4, rates: [0.74, 1], apart: [0.5, 0.42], motifs: ['comma', 'flame', 'star', 'palmette', 'bloom', 'check'] },
};

// Scrolls to choose from, by the length of the tail and by how fast they open. A growth spiral drawn to another rate is a
// growth spiral still (every distance from the eye to one power), so none is bent out of its curve to fit: a tighter or a
// more open one is chosen. foot is where it parts from the back, and which way it runs there.
// The rates run from the tightest to the most open.
const GOLDEN = 0.87;
const OUTLINES = FEET.map((_, first) => outline(first));
const growing = rate => ([x, y]) => { const g = hypot(x, y) ** (rate - 1); return [x * g, y * g]; };
// Kept by every scroll, so it holds on to nothing else.
const placing = (pose, rate) => { const grown = growing(rate); return p => pose.put(grown(p)); };
const scrollOf = (first, rate) => {
  const t = FEET[first];
  const grown = growing(rate);
  const { line, leaf } = OUTLINES[first], P = a => { const r = lineRadius(a); return grown([r * cos(a * DEG), r * sin(a * DEG)]); };
  const foot = P(t), on = P(t + 0.5), d = hypot(on[0] - foot[0], on[1] - foot[1]), own = { line: line.map(grown), leaf: leaf.map(grown) }, pts = [...own.line, ...own.leaf];
  // From the border it has no back to run along: its stem is its own line, from further out.
  const tail = Array.from({ length: 24 }, (_, i) => P(t - 34 + (34 * i) / 24));
  // Looked at in an order that finds a clash soon: far points first, then those between.
  const order = [];
  for (let gap = 64; gap >= 1; gap /= 2) pts.forEach((p, i) => { if (i % gap === 0 && (gap === 64 || i % (gap * 2))) order.push([...p, hypot(p[0] - foot[0], p[1] - foot[1])]); });
  return { first, rate, ...own, tail, foot, ux: (on[0] - foot[0]) / d, uy: (on[1] - foot[1]) / d, order, points: Float64Array.from(order.flat()) };
};

// Puts a scroll's own page on the shape's: its foot at (x, y) running along (ux, uy), r its circle, dir which way it turns.
function poseOf(kind, x, y, ux, uy, r, dir) {
  const vy = kind.uy * dir, c = (kind.ux * ux + vy * uy) * r, s = (kind.ux * uy - vy * ux) * r;
  const ox = x - (kind.foot[0] * c - kind.foot[1] * dir * s), oy = y - (kind.foot[0] * s + kind.foot[1] * dir * c);
  return { c, s, ox, oy, dir, r, put: ([a, b]) => [ox + a * c - b * dir * s, oy + a * s + b * dir * c] };
}

// How far a form is from what it was drawn as, turned and sized as may be: 0 where it has only been put in its place. In parts of its size.
export const TRUE = 0.004; // no more than rounding
export function deformed(f) {
  if (!f.pure) return 0;
  const from = f.pure, to = f.line ?? f.outline, { a, b, u, v, c, d, wide } = alike(from, to);
  return sqrt(from.reduce((s, [x, y], i) => { x -= a; y -= b; return s + (c + u * x - v * y - to[i][0]) ** 2 + (d + v * x + u * y - to[i][1]) ** 2; }, 0) / from.length) / (wide * hypot(u, v));
}
// What turning, sizing and moving comes nearest to putting one list of points on another; about their middles, or about one point of each.
const alike = (from, to, on) => {
  const n = from.length, mid = l => [0, 1].map(o => l.reduce((a, p) => a + p[o], 0) / n), [a, b] = on ? on[0] : mid(from), [c, d] = on ? on[1] : mid(to);
  let u = 0, v = 0, w = 0;
  from.forEach(([x, y], i) => { x -= a; y -= b; const p = to[i][0] - c, q = to[i][1] - d; u += x * p + y * q; v += x * q - y * p; w += x * x + y * y; });
  return { a, b, c, d, u: u / w, v: v / w, wide: sqrt(w / n) };
};
const boxed = pts => pts.reduce(([a, b, c, d], [x, y]) => [min(a, x), min(b, y), max(c, x), max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
export const englishScroll = (input, options) => scrollwork(input, options);
export function scrollwork(input, options = {}) {
  if (options.composed && !options.plan && !options.kept) return composed(input, options);
  const style = STYLES[options.style ?? 'english'];
  if (!style) throw new Error(`english-scroll: no style is called ${options.style}`);
  const [TIGHTEST, OPENEST] = style.rates, cutAmerican = options.style === 'american';
  const full = outerFirst(bitten(readRings(input))), rnd = random(options.seed ?? 1);
  let outer = full, band = 0, lace = null;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of full.flat()) { box.x0 = min(box.x0, x); box.y0 = min(box.y0, y); box.x1 = max(box.x1, x); box.y1 = max(box.y1, y); }
  if (LACES.includes(options.border)) lace = { wide: options.borderWidth ?? (options.size ?? sqrt(areaOf(full, box)) / style.breadth) * 0.42 };
  else if (options.border && options.border !== 'none') { // a band inside the shape's outline: the scroll fills what is left
    if (!BORDERS.includes(options.border)) throw new Error(`english-scroll: no border is called ${options.border}`);
    band = options.borderWidth ?? (options.size ?? sqrt(areaOf(full, box)) / style.breadth) * 0.24;
    const step = band / 10, first = [full[0]], lies = bands(first), inset = silhouette(first, lies, reckoner(first, step * 8), -band, step).map(r => cornered(thinned([...r, r[0]], step * 0.1).slice(0, -1), step * 5)).filter(r => r.length > 2);
    if (!inset.length || full.slice(1).some(r => r.some(p => !inside(inset, ...p) || edgeDistance(toEdges(inset), ...p) < band * 0.3))) throw new Error('english-scroll: there is no room for that border');
    outer = [...inset, ...full.slice(1)];
  }
  const whole = areaOf(outer, box), inner = options.inner ? setInside(outer, toEdges(outer), box, options, options.size ?? sqrt(whole) / style.breadth) : null;
  const rings = [...outer.map(r => (r.length > 300 ? lighter(r, (options.size ?? sqrt(whole) / style.breadth) * 0.0005) : r)), ...(inner?.keep ?? [])], edges = toEdges(rings), area = areaOf(rings, box);
  if (!(area > ((box.x1 - box.x0) ** 2 + (box.y1 - box.y0) ** 2) * 1e-9)) throw new Error('english-scroll: the shape has no area');
  // How wide the shape is at its widest: nothing larger can go in.
  const within = bands(rings), cache = options.cache ?? {}, { kept, region, plan } = options, mirror = !!plan?.mirror, turns = plan?.turns ?? 0; // mirror: the shape's axis is x = 0, and only its right half is filled
  // turns: the shape comes round to itself so many times about 0, 0. Every form stands for all its copies, and takes their ground too.
  const spins = Array.from({ length: max(0, turns - 1) }, (_, k) => { const a = (2 * PI * (k + 1)) / turns, c = cos(a), s = sin(a); return ([x, y]) => [x * c - y * s, x * s + y * c]; }), sector = (x, y) => !turns || ((atan2(y, x) + 2 * PI) % (2 * PI)) * turns < 2 * PI;
  const roomiest = () => { const rough = sqrt(area) / 60, first = groundOf(within, locator(edges, rough * 4), edges, box, max(rough, (box.x1 - box.x0 + box.y1 - box.y0) / 6000));
  let widest = first.most();
  for (const e of edges) for (let i = 0, n = clamp(ceil(e.len / rough), 1, 400); i < n; i++) for (const side of [1, -1]) {
    const x = e.ax + (e.ux * e.len * (i + 0.5)) / n, y = e.ay + (e.uy * e.len * (i + 0.5)) / n;
    let d = 0;
    for (let k = 0; k < 40; k++) { const q = d + rough * 0.5, v = first.at(x - e.uy * side * q, y + e.ux * side * q); if (v < q * 0.6 - rough) break; widest = max(widest, v); d = max(q, v); }
  }
  return max(widest, rough / 4); };
  const size = kept ? options.size : min(options.size ?? sqrt(whole) / style.breadth, roomiest() * 0.95);
  if (!(size > 0)) throw new Error('english-scroll: size must be more than nothing');
  const detail = max(options.detail ?? 0, size / 50), gap = size * 0.026, margin = size * (options.margin ?? 0.045);
  const nearest = locator(edges, size / 8), ground = groundOf(within, nearest, edges, box, size / 22, mirror ? [-size * 0.2, box.y0, box.x1, box.y1] : region && [region[0] - size * 0.3, region[1] - size * 0.3, region[2] + size * 0.3, region[3] + size * 0.3]);
  if (mirror) { const free = ground.at, least = ground.most; ground.free = (x, y) => free(abs(x), y); ground.at = (x, y) => min(free(x, y), x + gap * 0.6); ground.most = () => least(); }
  // A border that scrolls can break is laid once the great ones stand. Until then those that follow the outline keep inside it.
  if (lace) {
    const step = lace.wide / 10, solid = full.filter(r => full.filter(o => o !== r && inside([o], ...r[0])).length % 2 === 0), at = ground.at, near = locator(toEdges(solid), size / 8);
    const inset = by => solid.flatMap(r => silhouette([r], bands([r]), reckoner([r], step * 8), -by, step)).filter(r => abs(signedArea(r)) > lace.wide ** 2).map(r => { const c = cornered(thinned([...r, r[0]], step * 0.1).slice(0, -1), step * 5); return signedArea(c) < 0 ? c.reverse() : c; });
    lace.spines = inset(lace.wide / 2); lace.rails = inset(lace.wide * 0.97);
    if (!lace.rails.length) throw new Error('english-scroll: there is no room for that border');
    ground.at = (x, y) => (lace.held ? min(at(x, y), edgeDistance(near(x, y), x, y) - lace.wide) : at(x, y));
    lace.held = !!plan && !plan.bloom;
    // How much of it scrolls have crossed. When it is as much as it can bear, whatever comes next keeps inside.
    const stations = lace.spines.flatMap(r => along([...r, r[0]], lace.wide / 2)), free = ground.free ?? at;
    lace.full = () => { const n = stations.filter(([x, y]) => (mirror ? free(abs(x), y) : free(x, y)) < lace.wide * 0.4).length; lace.broken = n > 1; return (lace.held = n > stations.length * 0.3); };
  }
  if (turns) { const take = ground.take; ground.take = (pts, ...rest) => { take(pts, ...rest); for (const spin of spins) take(pts.map(spin), ...rest); }; }
  const least = max(size * style.least, detail * 13); // the smallest scroll whose cuts are still wider than the detail
  const forms = [...(kept ?? [])], reach = size * 0.3;

  // The backs forms can spring from: points along a line, the way it runs, and which way what springs there turns.
  // parent null is the border, met either way.
  const backs = [];
  const addBack = (parent, pts, dir, off, from = 0, to = 1) => { // off from the line, on the side that springs
    const all = along(along(pts, size * 0.03).map(([x, y, ux, uy]) => [x - uy * dir * off, y + ux * dir * off]), size * 0.03), had = backs.length, flat = Float64Array.from(all.flat());
    all.forEach(([x, y, ux, uy], i) => { if (i % 3 === 1 && i >= all.length * from && i <= all.length * to && !(mirror && x < 0) && (parent || sector(x, y))) backs.push({ parent, x, y, ux, uy, dir, line: flat, i }); });
    return backs.slice(had);
  };
  const nudge = margin * 1.02;
  const apartBoxes = (a, b, d = size * 0.3) => a[0] > b[2] + d || b[0] > a[2] + d || a[1] > b[3] + d || b[1] > a[3] + d, hereabouts = e => !region || !apartBoxes(boxed([[e.ax, e.ay], [e.bx, e.by]]), region);
  for (const e of edges) for (const way of e.len < size * 0.03 || !hereabouts(e) ? [] : [1, -1]) {
    const [ux, uy] = [e.ux * way, e.uy * way], [ax, ay] = way > 0 ? [e.ax, e.ay] : [e.bx, e.by], m = [ax + (ux * e.len) / 2, ay + (uy * e.len) / 2];
    for (const dir of [1, -1]) { // its middle must lie inside: to the left of the way it runs if it turns left
      const nx = -uy * dir, ny = ux * dir;
      if (within(m[0] + nx * size * 1e-5, m[1] + ny * size * 1e-5)) addBack(null, [[ax, ay], [ax + ux * e.len, ay + uy * e.len]], dir, nudge);
    }
  }

  // Off the axis itself, both ways.
  if (mirror) for (const way of [1, -1]) {
    const ys = Array.from({ length: ceil((box.y1 - box.y0) / (size * 0.03)) }, (_, i) => box.y0 + i * size * 0.03), runs = [[]];
    for (const y of ys) { if (ground.free(0, y) > gap) runs.at(-1).push([0, y]); else if (runs.at(-1).length) runs.push([]); }
    for (const run of runs) if (run.length > 6) addBack(null, way > 0 ? run : run.reverse(), -way, gap * 0.3).forEach(b => { b.axial = true; });
  }

  const edging = () => {
    lace.held = false;
    Object.assign(lace, laced(options.border, lace.spines, lace.rails, lace.wide, detail, gap, ground.free ?? ground.at, mirror ? { c: [0, 0], angle: PI / 2 } : turns ? null : axisOf(full)));
    for (const p of lace.plots) ground.take(p, reach, ground.step * 0.2);
    for (const l of lace.lines) { addBack(null, l, 1, nudge * 0.8); addBack(null, l.slice().reverse(), -1, nudge * 0.8); }
  };
  // Forms that stand already, and what can spring from them where there is ground again.
  let had = kept?.length ?? 0;
  const first = new Set(kept?.filter(f => f.lead).flatMap(f => [f, f.parent])); // and what a great one springs from
  for (const f of kept ? kept.toSorted((a, b) => first.has(b) - first.has(a)) : []) {
    if (lace && !lace.plots && !first.has(f)) {
      edging();
      // Nothing small may lie on the border, nor what springs from it stay without it.
      const beds = lace.plots.map(ring => ({ box: boxed(ring), has: bands([ring]) })), gone = new Set(forms.filter(o => !first.has(o) && o.body.some(([x, y]) => beds.some(({ box: [a, b, c, d], has }) => x > a && x < c && y > b && y < d && has(x, y)))));
      for (const o of forms) if (gone.has(o.parent) && !first.has(o)) gone.add(o);
      forms.splice(0, forms.length, ...forms.filter(o => !gone.has(o))); had = forms.length;
    }
    if (!forms.includes(f) || apartBoxes(boxed(f.body), region)) continue;
    ground.take(f.light ??= thinned(f.outline, size * 0.004), reach);
    if (f.stem && f.sliver) ground.take(f.lightStem ??= thinned([...f.stem, f.line[0], f.outline.at(-1), ...f.sliver.slice().reverse()], size * 0.004), reach, ground.step * 0.5);
    if (f.kind === 'scroll') addBack(f, f.line, -f.dir, gap * 1.05, 0.02, 0.88);
    else if (f.kind === 'leaf') { addBack(f, f.sides[0], -f.dir, gap * 1.05, 0.1, 1); addBack(f, f.sides[1], f.dir, gap * 1.05, 0.1, 1); }
  }
  if (kept && lace && !lace.plots) edging();
  const open = b => !region || ground.at(b.x, b.y) > gap * 0.5;
  if (region) backs.splice(0, backs.length, ...backs.filter(open));

  const plain = options.holes === 'plain';
  // Along each part of a ring that passes the test, both ways, on the side where there is more ground.
  const addRuns = (ring, test) => {
    const by = ring.map(test), from = by.indexOf(false) + 1, runs = [[]], added = [];
    for (let i = 0; i <= ring.length; i++) { const k = (from + i) % ring.length; if (by[k]) runs.at(-1).push(ring[k]); else if (runs.at(-1).length) runs.push([]); }
    for (const run of runs) {
      const line = run.length > 2 ? even(run.map(([x, y]) => [x / size, y / size]), 0.03, 0.03).map(([x, y]) => [x * size, y * size]) : [];
      if (line.length < 4) continue;
      const m = line.length >> 1, [a, b] = [line[m - 1], line[m + 1]], d = hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / d) * size * 0.05, ny = ((b[0] - a[0]) / d) * size * 0.05, left = ground.at(line[m][0] + nx, line[m][1] + ny) > ground.at(line[m][0] - nx, line[m][1] - ny) ? 1 : -1;
      const smooth = line.every((p, i) => { const a = line[max(0, i - 2)], c = line[min(line.length - 1, i + 2)], [ux, uy, vx, vy] = [p[0] - a[0], p[1] - a[1], c[0] - p[0], c[1] - p[1]]; return abs(ux * vy - uy * vx) <= 0.3 * hypot(ux, uy) * hypot(vx, vy); });
      const mine = [...addBack(null, line, left, 0), ...addBack(null, line.slice().reverse(), -left, 0)];
      if (smooth && !plain) for (const b of mine) b.clings = true; // a stem can run along it, as along a scroll's back
      added.push(...mine);
    }
    return added;
  };
  if (lace && !plan && !kept) edging();
  const corners = [[[box.x0, box.y0], [box.x1, box.y1]]], level = far => silhouette(corners, () => false, ground.at, far, ground.step);
  // Where the border is made of short sides, curved or rough, none is long enough to spring from: there, the line that runs
  // along inside it all, just clear of it.
  const SHORT = size * 0.12;
  const shores = () => { if (edges.some(e => e.len < SHORT)) for (const ring of level(nudge)) addRuns(ring, ([x, y]) => { let best = null, least = Infinity; for (const e of nearest(x, y)) { const d = edgeDistance([e], x, y); if (d < least) { least = d; best = e; } } return best.len < SHORT && least < nudge * 1.6; }); };
  shores();
  // And where it is all points and crevices, the line a wheel would run along: over the points, not down between them.
  const skimmed = () => {
    const wheel = size * 0.35, hubs = level(wheel).filter(r => r.length > 3);
    if (!hubs.length) return [];
    return silhouette(hubs, (x, y) => ground.at(x, y) >= wheel, reckoner(hubs, size / 8), wheel - nudge, ground.step).flatMap(ring => addRuns(ring, ([x, y]) => edgeDistance(nearest(x, y), x, y) < size * 0.11));
  };

  // ---- 1. scrolls ----
  const hubOf = kind => { if (!kind.outline) return [0, 0, 1]; const [a, b, c, d] = boxed(kind.outline), x = (a + c) / 2, y = (b + d) / 2; return [x, y, kind.outline.reduce((q, p) => max(q, hypot(p[0] - x, p[1] - y)), 0) * 0.9]; };
  // The largest that fits from a back, for every length of tail. Near its foot it may lie against the back.
  const clear = (kind, x, y, ux, uy, r, dir) => {
    const { c, s, ox, oy } = poseOf(kind, x, y, ux, uy, r, dir);
    if (turns) { const [a, b, q] = (kind.hub ??= hubOf(kind)); if (2 * hypot(ox + (a * c - b * dir * s) * r, oy + (a * s + b * dir * c) * r) * sin(PI / turns) < 2 * q * r + gap) return false; } // clear of its own copies
    for (let i = 0, p = kind.points; i < p.length; i += 3) { const a = p[i], b = p[i + 1]; if (ground.at(ox + a * c - b * dir * s, oy + a * s + b * dir * c) < min(gap, gap * 0.7 + p[i + 2] * r * 0.1)) return false; }
    return true;
  };
  // Its stem runs along the back before it parts: how far back there is ground for that, in steps of the back's line.
  const lineOf = r => max(1, (detail * 0.8) / (r * 0.047)); // how much heavier a small scroll's line is
  const stemOf = (b, r, enough = Infinity, eye = null) => { // eye: its own, so that it stops short of its copies
    const eyes = turns && eye ? spins.map(f => f(eye)) : [];
    const most = min(b.i, b.hold ?? Infinity, b.lead && !b.arm ? Infinity : round((r * (b.clings ? 1.5 : 0.9)) / (size * 0.03))); // round a curve, further
    if (enough < Infinity && most * size * 0.03 < enough) return 0;
    for (let n = 0; n < most && n * size * 0.03 < enough; n++) {
      const at = (b.i - n - 1) * 4, l = b.line, x = l[at], y = l[at + 1], ux = l[at + 2], uy = l[at + 3], w = r * (lineOf(r) * 0.0235 + 0.15 * (1 - n / (most + 1)));
      if (ground.at(x - uy * b.dir * w, y + ux * b.dir * w) < gap * 0.6 || ground.at(x, y) < gap * 0.5 || eyes.some(e => hypot(e[0] - x, e[1] - y) < r * 1.12 + gap * 2)) return n;
    }
    return most;
  };
  const sprung = (b, kind, r, known) => { // known: what has been found of its stem, which is the same for every kind
    if (b.parent || b.clings) { let ok = known?.get(r); if (ok === undefined) { ok = stemOf(b, r, r * 0.4) * size * 0.03 >= r * 0.4; known?.set(r, ok); } return ok; }
    const { put } = poseOf(kind, b.x, b.y, b.ux, b.uy, r, b.dir);
    return kind.tail.every(p => ground.at(...put(p)) > gap * 0.8);
  };
  // One bank of scrolls to choose from, by tail and rate. One that has been drawn is swapped for the rate furthest from
  // every rate there has been, so that no two scrolls look the same.
  const BANK = 13, rates = FEET.map(() => Array.from({ length: BANK }, (_, i) => lerp(TIGHTEST, OPENEST, (i + 0.25 + rnd() / 2) / BANK)));
  const bank = (cache.bank ??= rates.flatMap((list, first) => list.map(rate => scrollOf(first, rate)))).slice(), all = bank.map((_, i) => i);
  const swap = at => {
    const first = floor(at / BANK), list = [TIGHTEST, ...rates[first].sort((a, b) => a - b), OPENEST];
    let wide = 1;
    for (let i = 2; i < list.length; i++) if (list[i] - list[i - 1] > list[wide] - list[wide - 1]) wide = i;
    const rate = (list[wide] + list[wide - 1]) / 2;
    rates[first].push(rate);
    bank[at] = scrollOf(first, rate);
  };
  const fit = b => {
    let best = null;
    const known = new Map();
    b.kinds ??= FEET.flatMap((_, first) => [0, 1].map(() => first * BANK + floor(rnd() * BANK)));
    for (const at of b.kinds) {
      const kind = bank[at];
      if (!b.parent && !b.clings && kind.first) continue; // from the border, a whole tail
      let r = b.cap ??= size * (0.72 + 0.28 * rnd()), was = 0;
      while (r >= least && !(sprung(b, kind, r, known) && clear(kind, b.x, b.y, b.ux, b.uy, r, b.dir))) { was = r; r *= 0.9; }
      if (r < least) continue;
      if (was) { let hi = was; for (let k = 0; k < 4; k++) { const m = (r + hi) / 2; if (sprung(b, kind, m, known) && clear(kind, b.x, b.y, b.ux, b.uy, m, b.dir)) r = m; else hi = m; } }
      // Snug against what is there already, and with a whole tail for choice.
      const { put } = poseOf(kind, b.x, b.y, b.ux, b.uy, r, b.dir), snug = kind.order.reduce((a, p) => a + (ground.at(...put(p)) < gap * 3), 0) / kind.order.length;
      // A great one opens by the golden ratio every half turn, or as near that as will do.
      const golden = b.lead ? 1 - 1.3 * abs(kind.rate - GOLDEN) : 1, score = golden * (r / size) * (1 + 0.55 * snug - 0.14 * kind.first) * (b.clings ? 1.2 : 1);
      if (!best || score > best.score) best = { at, kind, r, score };
    }
    return best;
  };
  // The grid feels its way; this is exact: nothing over the border, and neither form in the other.
  const boxOf = f => (f.box ??= f.body.reduce(([a, c, d, e], [x, y]) => [min(a, x), min(c, y), max(d, x), max(e, y)], [Infinity, Infinity, -Infinity, -Infinity]));
  const into = f => (f.within ??= bands([f.body])), wary = ground.step * 1.6; // further than that from anything, the grid is sure
  const spunOf = f => (f.spun ??= spins.map(spin => ({ body: f.body.map(spin) })));
  const alone = f => {
    const near = f.body.filter(([x, y]) => ground.at(x, y) < wary);
    if (near.some(([x, y]) => edgeDistance(nearest(x, y), x, y) < gap * 0.42 || !within(x, y))) return false;
    const a = boxOf(f), meet = (pts, q) => { const [x0, y0, x1, y1] = boxOf(q), has = into(q); return pts.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1 && has(x, y)); };
    const over = (pts, o) => { const c = boxOf(o); return a[0] < c[2] && c[0] < a[2] && a[1] < c[3] && c[1] < a[3] && (meet(pts, o) || meet(o.body, f)); };
    return !forms.some(o => over(near, o) || spunOf(o).some(p => over(near, p))) && (f.axial || !spunOf(f).some(p => over(f.body, p)));
  };
  const grow = b => {
    const { kind, r } = b.best, pose = b.best.pose ?? poseOf(kind, b.x, b.y, b.ux, b.uy, r, b.dir), clings = b.parent || b.clings;
    const { put } = pose, swell = p => put(p), line = kind.line.map(swell), leaf = kind.leaf.map(swell), foot = leaf.at(-1), half = lineOf(r) * 0.0235 * r;
    // The stem, before it parts: a sliver along the back it comes from, or along its own line from the border, widening
    // evenly into the first leaf.
    const wide = (b.uy * (b.x - foot[0]) - b.ux * (b.y - foot[1])) * b.dir - half, sliver = [], stem = [], n = clings ? stemOf(b, r, Infinity, pose.put([0, 0])) : kind.tail.length;
    const own = clings ? null : along([...kind.tail.map(swell), line[0]], size * 0.01), back = i => (own ? own[max(0, round(own.length * (1 - i / n)))] : b.line.subarray((b.i - i) * 4, (b.i - i) * 4 + 4));
    for (let i = n; i > 0; i--) { const [x, y, ux, uy] = back(i), q = 1 - i / (n + 1), w = half * min(1, q * 3) + wide * q * (0.4 + 0.6 * q); stem.push([x - uy * b.dir * half * min(1, q * 3), y + ux * b.dir * half * min(1, q * 3)]); sliver.push([x - uy * b.dir * w, y + ux * b.dir * w]); }
    const inner = even([...sliver, ...leaf.slice().reverse()].map(p => [p[0] / r, p[1] / r]), 0.045, 0.012).map(p => [p[0] * r, p[1] * r]);
    const form = {
      id: forms.length, kind: 'scroll', parent: b.parent, r, dir: b.dir, rate: kind.rate, place: placing({ put }, kind.rate), first: kind.first, line, sliver,
      outline: [...line, ...leaf], stem, body: [...stem, ...line.map(([x, y], i) => { // to the inside of its line: the line itself is the ground's
        const a = line[max(0, i - 1)], c = line[min(line.length - 1, i + 1)], d = hypot(c[0] - a[0], c[1] - a[1]), h = half * (1 - i / line.length);
        return [x - ((c[1] - a[1]) / d) * b.dir * h, y + ((c[0] - a[0]) / d) * b.dir * h];
      }), ...inner.slice().reverse()], foot: [b.x, b.y, b.ux, b.uy],
    };
    if (mirror && form.body.some(p => p[0] < 0) || !alone(form)) return null;
    swap(b.best.at);
    forms.push(form);
    ground.take(thinned(form.outline, size * 0.004), reach);
    if (n) ground.take([...stem, line[0], foot, ...sliver.slice().reverse()], reach, ground.step * 0.5);
    // A leaf can spring in the crook of the tail too, off the stem's hollow side.
    form.crook = [...sliver.slice(b.parent ? -ceil(n / 2) : 2), ...leaf.slice(ceil(leaf.length * 0.15)).reverse()];
    return form;
  };
  const limit = options.limit ?? 20000;
  let every = false, skims = !!region;
  // Every back by the best scroll it could have. Room only ever shrinks, so an old best is still the most to hope for:
  // look again when it comes up, and put it back if it no longer fits.
  const children = heapOf(b => b.best.score), starts = heapOf(b => b.best.score);
  const offer = b => { b.best = fit(b); if (b.best) (b.parent ? children : starts).push(b); };
  const next = heap => {
    for (let b; (b = heap.top());) {
      if (bank[b.best.at] === b.best.kind && sprung(b, b.best.kind, b.best.r) && clear(b.best.kind, b.x, b.y, b.ux, b.uy, b.best.r, b.dir)) return b;
      heap.pop();
      offer(b);
    }
    return null;
  };
  const chosen = options.motifs ?? style.motifs;
  for (const n of chosen) if (!MOTIF_NAMES.includes(n)) throw new Error(`english-scroll: no motif is called ${n}`);
  // A place just off a ring's longest side, out of it or in.
  const beyond = (r, way) => { let best = 0, at = 0; r.forEach(([x, y], i) => { const [u, v] = r[(i + 1) % r.length], d = hypot(u - x, v - y); if (d > best) { best = d; at = i; } }); const [x, y] = r[at], [u, v] = r[(at + 1) % r.length], k = (min(best, size) * 1e-3 * way * Math.sign(signedArea(r))) / best; return [(x + u) / 2 + (v - y) * k, (y + v) / 2 - (u - x) * k]; };
  // Holes first, as an engraver begins with the screws: a small one is the eye of a scroll, or the heart of a flower.
  // No eye opens further than this, to the scroll it is in: past it, the leaves are squashed against the scroll's own line.
  const EYE = 0.36;
  const wind = hole => {
    const found = [];
    for (let r = min(size * (0.85 + 0.3 * rnd()), hole.r * 5.5), left = 3; left && r >= max(least, hole.most / EYE); r *= 0.92) {
      for (let k = 0; k < 6; k++) {
        const at = floor(rnd() * BANK), kind = bank[at], dir = k % 2 ? 1 : -1;
        for (let a = rnd(), i = 0; i < 24; i++) {
          const pose = poseRound(hole, ((a + i) / 24) * 2 * PI, r, dir), { put } = pose;
          if (!kind.order.every(p => ground.at(...put(p)) > gap) || !kind.tail.every(p => ground.at(...put(p)) > gap * 0.8)) continue;
          const [x, y] = put(kind.foot), [u, v] = put([kind.foot[0] + kind.ux * 1e-3, kind.foot[1] + kind.uy * 1e-3]), d = hypot(u - x, v - y);
          found.push({ b: { parent: null, x, y, ux: (u - x) / d, uy: (v - y) / d, dir, best: { at, kind, r, pose } }, score: (r / size) * (1 + 0.6 * clamp(1 - ground.at(...put(kind.tail[0])) / (size * 0.3), 0, 1)) }); // its tail from something, for choice
        }
      }
      if (found.length) left--;
    }
    for (const { b } of found.sort((p, q) => q.score - p.score)) { const form = grow(b); if (form) { form.eye = hole; addBack(form, [...b.best.kind.tail.map(b.best.pose.put), ...form.line], -b.dir, gap * 1.05, 0.02, 0.9); return true; } }
    return false;
  };
  // A form that stands by itself, round a hole or a point. Things spring from its rim, either way round.
  const stand = (form, rim, around) => {
    if (form.body.some(p => (form.axial ? ground.free ?? ground.at : ground.at)(...p) < gap) || !(form.axial && mirror) && !alone(form)) return false;
    forms.push(form);
    ground.take(thinned(form.body, size * 0.004), reach);
    addBack(form, rim, -around, gap * 1.05); addBack(form, rim.slice().reverse(), around, gap * 1.05);
    return true;
  };
  const circle = Array.from({ length: SPOKES * 2 + 1 }, (_, i) => (i / SPOKES) * PI);
  // A flower with the hole for its heart: its petals reach from the hole's own outline, whatever that is, to a round rim,
  // and are shared out evenly among its corners.
  const flower = (hole, by = 0) => { // by: it stands in the middle of a design, its petals in as many parts
    const c = hole.c, lean = by || hole.corners || rnd() < 0.5 ? 0 : (rnd() < 0.5 ? -1 : 1) * (0.5 + 0.3 * rnd());
    for (let tall = min(size * 0.24, max(hole.r * 1.1, size * 0.14)); tall > detail * 5; tall *= 0.9) {
      const m = by || (hole.corners > 2 ? hole.corners : 1), n = max(m > 1 ? m * 2 : 6, m * round((2 * PI * (hole.r + tall * 0.6)) / (tall * 1.15) / m)), step = (2 * PI) / n;
      // By angle, and how far out through the petals.
      const put = (t, h) => { const u = t + hole.corner, a = u + (lean * h * h * tall) / (hole.r + tall), from = hole.hugs(u), d = lerp(from, max(from, hole.reach(cos(u), sin(u))) + tall, h); return [c[0] + d * cos(a), c[1] + d * sin(a)]; };
      const body = Array.from({ length: n * 24 }, (_, i) => { const k = (i % 24) / 24; return put((i / 24) * step, 0.72 + 0.28 * sin(PI * k) ** 0.6 - 0.04 * exp(-(((k - 0.5) / 0.11) ** 2))); });
      const form = { id: forms.length, kind: 'motif', name: 'flower', eye: hole, open: Array.from({ length: SPOKES * 3 }, (_, i) => put((i / SPOKES / 3) * 2 * PI, 0)), parent: null, r: hole.r + tall, dir: 0, at: c, outline: body, body, lines: [[c, body[12]]], foot: [...c, 1, 0], petals: { n, step, put, tall } };
      if (by) form.axial = true;
      if (stand(form, circle.map(t => put(t, 1)), 1)) return true;
    }
    return false;
  };
  // Seven wings that turn about a point; or about a hole, the point opened to hold it.
  const winged = (c, tall, hole) => {
    const way = rnd() < 0.5 ? 1 : -1, turned = rnd() * 2 * PI, sweep = 0.75 + 0.5 * rnd();
    const put = ([o, t]) => { const a = turned + t * way, d = (hole ? hole.reach(cos(a), sin(a)) : 0) + o * tall; return [c[0] + d * cos(a), c[1] + d * sin(a)]; };
    const w = wings({ detail: detail / tall, sweep, open: (hole?.r ?? 0) / tall }), body = w.outline.map(put);
    const form = { id: forms.length, kind: 'motif', name: 'wings', ...(hole && { eye: hole, open: hole.ring }), parent: null, r: tall + (hole?.r ?? 0), dir: 0, at: c, alone: true, outline: body, body, lines: [[c, put([1, 0])]], foot: [...c, 1, 0], marks: w.cuts.map(p => p.map(put)) };
    return stand(form, circle.map(t => put([1, t])), way);
  };
  // A small flower with no stem, its heart a ring, for a hollow that nothing reaches.
  const rosette = (c, tall) => {
    const n = 7 + floor(rnd() * 3), step = (2 * PI) / n, turned = rnd() * step, wide = max(0.034, (detail / tall) * 0.38), put = (t, h) => [c[0] + h * tall * cos(t + turned), c[1] + h * tall * sin(t + turned)];
    const body = Array.from({ length: n * 24 }, (_, i) => { const k = (i % 24) / 24; return put((i / 24) * step, 0.76 + 0.24 * sin(PI * k) ** 0.6 - 0.04 * exp(-(((k - 0.5) / 0.11) ** 2))); });
    const slit = (t, h0, h1, w) => { const side = z => Array.from({ length: 12 }, (_, i) => { const k = i / 11, h = lerp(h0, h1, k); return put(t + (z * w(k)) / h, h); }); return [...side(-1), ...side(1).reverse()]; }, loop = (h, w) => { const at = r => Array.from({ length: 49 }, (_, i) => put((i / 48) * 2 * PI, r)); return [...at(h + w), ...at(h - w).reverse()]; };
    const marks = [loop(0.24, wide)];
    for (let i = 0; i < n; i++) { marks.push(slit(i * step, 0.25, 0.88, k => wide * (0.5 + 0.7 * k) * min(1, (1 - k) * 4))); marks.push(slit((i + 0.5) * step, 0.25, 0.66, k => wide * 0.7 * (1 - k) ** 0.8)); }
    return stand({ id: forms.length, kind: 'motif', name: 'rosette', parent: null, r: tall, dir: 0, at: c, alone: true, outline: body, body, lines: [[c, body[12]]], foot: [...c, 1, 0], marks }, circle.map(t => put(t, 1)), 1);
  };
  // Feathers laid one on the next along an outline of any shape, all one way round it.
  const feathers = ring => {
    const way = rnd() < 0.5 ? 1 : -1, biggest = list => list.reduce((a, r) => (abs(signedArea(r)) > abs(signedArea(a ?? [[0, 0]])) ? r : a), null), pace = size * 0.03;
    for (let tall = min(size * 0.2, sqrt(abs(signedArea(ring))) * 0.4); tall > detail * 5.5; tall *= 0.88) {
      // Out past its hollows and back, so that none is too tight for the feathers in it.
      const off = tall * 1.3, wide = biggest(silhouette([ring], bands([ring]), reckoner([ring], size / 8), margin + off, pace)), base = wide && biggest(silhouette([wide], bands([wide]), reckoner([wide], size / 8), -off, pace));
      if (!base || base.length < 12) return false;
      const open = signedArea(base) * way > 0 ? base : base.slice().reverse(), line = along([...open, open[0]], pace), m = line.length, n = max(5, round((m * pace) / (tall * 0.72))), at = i => line[((i % m) + m) % m];
      // By how many feathers along, and how far out.
      const W = max(2, ceil((tall * 0.5) / pace)), soft = line.map((_, i) => { let x = 0, y = 0, u = 0, v = 0; for (let k = -W; k <= W; k++) { const p = at(i + k); u += p[2]; v += p[3]; if (abs(k) <= 2) { x += p[0] / 5; y += p[1] / 5; } } const d = hypot(u, v) || 1; return [x, y, u / d, v / d]; });
      const put = (q, h) => { const i = ((((q + 0.75 * h ** 1.4) / n) * m) % m + m) % m, a = soft[floor(i) % m], b = soft[(floor(i) + 1) % m], k = i - floor(i), [x, y, u, v] = [0, 1, 2, 3].map(o => lerp(a[o], b[o], k)); return [x + v * way * h * tall, y - u * way * h * tall]; };
      const top = [[0, 0.5], [0.1, 0.66], [0.26, 0.8], [0.46, 0.92], [0.66, 0.99], [0.82, 1], [0.93, 0.94], [0.985, 0.82], [1, 0.66]], body = [];
      for (let i = 0; i < n; i++) for (let k = 0; k < top.length - 1; k++) for (let q = 0; q < 3; q++) body.push(put(i + lerp(top[k][0], top[k + 1][0], q / 3), lerp(top[k][1], top[k + 1][1], q / 3)));
      const c = open[0], marks = [], slit = (q0, q1, h0, h1, w) => { const side = z => Array.from({ length: 12 }, (_, i) => { const k = i / 11; return put(lerp(q0, q1, k) + (z * w(k)) / (tall * 0.72), lerp(h0, h1, k)); }); return [...side(-1), ...side(1).reverse()]; };
      for (let i = 0; i < n; i++) {
        marks.push(slit(i, i, 0, 0.62, k => max(detail * 0.4, tall * 0.035) * (0.3 + 0.7 * k)));
        if (tall > detail * 7) marks.push(slit(i + 0.4, i + 0.62, 0.08, 0.8, k => detail * 0.3 * (1 - k) ** 0.7));
        if (tall > detail * 9) marks.push(slit(i + 0.7, i + 0.84, 0.05, 0.6, k => detail * 0.22 * (1 - k) ** 0.7));
      }
      const form = { id: forms.length, kind: 'motif', name: 'feathers', eye: { ring: base }, open: base, parent: null, r: tall, dir: 0, at: c, alone: true, outline: body, body: [...body, body[0], open[0], ...open.slice().reverse()], lines: [Array.from({ length: n * 6 + 1 }, (_, i) => put(i / 6, 0.5))], foot: [...c, 1, 0], marks };
      if (stand(form, Array.from({ length: n * 6 + 1 }, (_, i) => put(i / 6, 1)), way)) return true;
    }
    return false;
  };
  if (!plain && !plan?.bloom && forms.length < limit) {
    const mid = r => [0, 1].map(k => r.reduce((a, p) => a + p[k], 0) / r.length), openings = rings.filter(r => (inner?.keep.includes(r) ? options.holes === 'feathers' : r !== rings[0] || rings.length === 1) && !within(...beyond(r, -1)) && within(...beyond(r, 1)) && !(mirror && r.some(p => p[0] < gap)) && !(turns && (!sector(...mid(r)) || hypot(...mid(r)) < size * 0.05)));
    const seen = openings.map(ring => ({ ring, hole: holeOf(ring, rings, within, margin) })), holes = seen.map(h => h.hole).filter(Boolean).sort((a, b) => b.r - a.r), sets = kinds => { for (const f of kinds) if (forms.length < limit && f()) return; };
    for (const { ring, hole } of seen) if (options.holes === 'feathers' || !hole || (hole.most >= size * 0.68 && !hole.true)) feathers(ring);
    if (options.holes !== 'feathers') for (const hole of holes) if (hole.most < size * 0.68) {
      const eye = () => wind(hole), petals = () => flower(hole), wing = () => chosen.includes('wings') && !hole.corners && [0.6, 0.5, 0.4].some(k => winged(hole.c, size * k, hole)), row = () => feathers(hole.edge), luck = rnd();
      sets(hole.corners ? (luck < 0.35 ? [eye, petals, row] : [petals, eye, row]) : hole.r > size * 0.36 ? (luck < 0.5 ? [petals, row, eye] : [row, petals, eye]) : luck < 0.6 ? [eye, petals] : luck < 0.8 ? [petals, eye] : [wing, eye, petals]);
    }
    // Round a large one, scrolls wheel all one way, each stem along its edge before it parts.
    for (const hole of holes) if (options.holes !== 'feathers' && hole.true && hole.most >= size * 0.68) {
      let left = clamp(round((2 * PI * hole.r) / (size * 3.2)), 2, 9), way = 0;
      const mine = addRuns(hole.ring, () => true).filter((_, i) => i % 2 === 0);
      while (left > 0 && forms.length < limit) {
        let b = null;
        for (const o of mine) if (!way || o.dir === way) { o.best = fit(o); if (o.best && o.best.r > size * 0.45 && (!b || o.best.score * o.best.r > b.best.score * b.best.r)) b = o; }
        if (!b) break;
        left--;
        const form = grow(b);
        if (!form) { mine.splice(mine.indexOf(b), 1); continue; }
        way = b.dir;
        addBack(form, form.line, -b.dir, gap * 1.05, 0.02, 0.88);
      }
    }
  }
  // How far there is ground from a point, a way: to where it comes nearer than that to anything.
  const rayFrom = (c, most, from = 0) => a => { let d = from; while (d < most) { const g = ground.at(c[0] + cos(a) * d, c[1] + sin(a) * d); if (g < gap * 1.2) return max(from, d - gap * 0.6); d += max(gap * 0.4, (g - gap * 1.2) * 0.8); } return most; };
  // A form that was made to fit: heart is drawn over the rest.
  const made = (name, at, r, fits) => ({ id: forms.length, kind: 'motif', name, parent: null, r, dir: 0, at, alone: true, outline: fits.body, body: fits.body, lines: fits.list?.map(([a, l]) => [at, [at[0] + cos(a) * l, at[1] + sin(a) * l]]) ?? [[at, fits.body[0]]], foot: [...at, 1, 0], marks: fits.marks, heart: fits.heart, clip: fits.clip });
  // ---- the plan ----
  // First the great scrolls, as large as the shape has room for: each lies along the outline, or along the back of one
  // before it, its tail run out as far as it will go. Then smaller ones off their tails, into the hollow. And if the shape has an
  // axis, things that are the same on both sides stand on it.
  function compose() {
    const lead = [], leads = [], step = size * 0.03; let great = size * 0.7;
    const offers = (list, own) => list.forEach((b, i) => { b.clings = b.lead = true; b.cap = size * 3.4; b.kinds = all; if (i % 2 === 0) lead.push(b); if (own) b.own = own; });
    if (plan.bloom) flourish(leads, offers);
    else for (const ring of level(nudge)) {
      // In runs, broken where it turns sharply: a line for a stem to follow.
      const pts = even([...ring, ring[0]].map(([x, y]) => [x / size, y / size]), 0.05, 0.02).map(([x, y]) => [x * size, y * size]), n = pts.length, at = new Map(pts.map((p, i) => [p, i]));
      const sharp = pts.map((p, i) => { const a = pts[(i + n - 4) % n], c = pts[(i + 4) % n]; return abs(atan2((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0]), (p[0] - a[0]) * (c[0] - p[0]) + (p[1] - a[1]) * (c[1] - p[1]))) > 0.6; });
      offers(addRuns(pts, p => !sharp[at.get(p)] && !(mirror && p[0] < nudge * 1.3)));
    }
    if (lace && plan.bloom) lace.full();
    while (leads.length < 24) {
      let best = null;
      for (const o of lead) {
        if (o.best === undefined || (o.best && !clear(o.best.kind, o.x, o.y, o.ux, o.uy, o.best.r, o.dir))) o.best = fit(o);
        if (!o.best || o.best.r < great) continue;
        const { kind, r } = o.best, pose = poseOf(kind, o.x, o.y, o.ux, o.uy, r, o.dir), hug = kind.line.reduce((n, p) => { const [x, y] = pose.put(p); return n + (ground.at(x, y) < size * 0.16); }, 0) / kind.line.length;
        const eye = pose.put([0, 0]), j = max(0, o.i - stemOf(o, r, Infinity, eye)) * 4, far = hypot(o.line[j] - eye[0], o.line[j + 1] - eye[1]) / r; // its tail reaching well away, into a point
        // A border that nothing has crossed yet is asking for it.
        const cross = lace && !plan.bloom && leads.length && !lace.held && !lace.broken && kind.line.some(p => { const [x, y] = pose.put(p); return edgeDistance(nearest(x, y), x, y) < lace.wide * 0.7; });
        const worth = (cross ? 2 : 1) * r * (1 + 0.7 * hug + 0.22 * min(far, 3) + (o.own ? 0.3 : 0));
        if (!best || worth > best.worth) best = { o, worth };
      }
      if (!best) break;
      const b = best.o, form = grow(b);
      if (!form) { lead.splice(lead.indexOf(b), 1); continue; }
      form.lead = true; leads.push(form);
      if (lace) { const was = lace.held; if (!lace.full() && was) for (const o of lead) o.best = undefined; }
      if (leads.length === 1) great = max(great, min(size * 1.15, form.r * 0.62));
      offers(addBack(form, form.line, -b.dir, gap * 1.05, 0.02, 0.88), form);
    }
    if (turns && !plan.bloom) atCentre();
    for (const f of leads) {
      // Whichever side of the stem looks into the hollow: near the tip its own line is the wider.
      const m = f.stem.length, tail = f.stem.map((p, i) => { const q = f.sliver[i], [x, y] = f.stem[min(m - 1, i + 1)], [u, v] = f.stem[max(0, i - 1)]; return ((q[1] - p[1]) * (x - u) - (q[0] - p[0]) * (y - v)) * f.dir > 0 ? q : p; }).slice(3);
      if (tail.length < 5) continue;
      const twigs = addBack(f, tail.slice().reverse(), -f.dir, gap * 1.9);
      for (let left = clamp(round((tail.length * step) / (size * 0.9)), 1, 5); left > 0 && twigs.length;) {
        let b = null;
        for (const o of twigs) { o.cap = min(size * 1.6, f.r * 0.62); o.kinds = all; if (o.best === undefined || (o.best && !clear(o.best.kind, o.x, o.y, o.ux, o.uy, o.best.r, o.dir))) o.best = fit(o); if (o.best && (!b || o.best.score > b.best.score)) b = o; }
        if (!b) break;
        const form = grow(b);
        if (!form) { twigs.splice(twigs.indexOf(b), 1); continue; }
        left--; form.twig = true;
        addBack(form, form.line, -b.dir, gap * 1.05, 0.02, 0.88);
      }
    }
    if (lace) {
      const inward = lace.held;
      edging();
      // While the border's ground was kept, things sprang from its inner edge: where it has none after all, from the outline.
      const rails = lace.lines.flat(), far = max(margin * 1.5, size * 0.12) * 0.9;
      backs.splice(0, backs.length, ...backs.filter(b => b.parent || b.own || b.arm || b.axial || edgeDistance(nearest(b.x, b.y), b.x, b.y) < far || rails.some(([x, y]) => hypot(x - b.x, y - b.y) < far)));
      if (inward) shores();
    }
    for (const b of backs) { if (b.lead || b.best !== undefined) b.kinds = b.cap = null; b.best = null; b.lead = false; }
    if (mirror && !plan.bloom) onAxis(); else if (mirror) onAxis(1);
  }
  // Or everything grows from a middle: a flower where there is most room, or every hole there is, with arms springing from its rim, as
  // even as the ground lets them be, each as large as it can and all turning one way. What follows springs from their backs, outward.
  const r0 = (r, k) => { let a = 0, s = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length], v = (p[0] - r[0][0]) * (q[1] - r[0][1]) - (q[0] - r[0][0]) * (p[1] - r[0][1]); a += v; s += v * (p[k] + q[k] + r[0][k]) / 3; }); return s / a; }; // the middle of a ring
  function flourish(leads, offers) {
    const holes = rings.filter(r => rings.filter(o => o !== r && inside([o], ...r[0])).length % 2), centres = [];
    for (const ring of holes) {
      const c = [0, 1].map(k => r0(ring, k)), central = turns && hypot(...c) < size * 0.08, crossed = mirror && abs(c[0]) < size * 0.08;
      if ((turns && !central && !sector(...c)) || (mirror && !crossed && c[0] < 0)) continue;
      const hole = holeOf(ring, rings, within, margin), was = forms.length;
      if (hole) { if (central || crossed) hole.c = c; flower(hole, central ? turns : crossed ? 2 : 0) || (!central && !crossed && feathers(ring)); } else if (!central && !crossed) feathers(ring);
      if (forms.length === was && !hole) continue;
      const form = forms.length > was ? forms.at(-1) : null;
      centres.push({ c, r: form?.kind === 'motif' && hole ? form.r : hole ? hole.r : sqrt(abs(signedArea(ring)) / PI), form, ring: hole?.ring, central, crossed });
    }
    if (!centres.length || (turns && !centres.some(o => o.central) && ground.at(0, 0) > size * (plan.arms ? 0.6 : 0.75))) {
      let c = [0, 0], far = 0;
      const free = ground.free ?? ground.at;
      if (mirror) { for (let y = box.y0; y < box.y1; y += size * 0.03) { const v = free(0, y); if (v > far + size * 0.01) { far = v; c = [0, y]; } } }
      else if (plan.middle) c = plan.middle;
      else if (!turns) for (let y = box.y0; y < box.y1; y += size * 0.05) for (let x = box.x0; x < box.x1; x += size * 0.05) { const v = free(x, y); if (v > far) { far = v; c = [x, y]; } }
      // The grid only knows how near things are up to a point: measured outright.
      if (plan.middle) far = min(...edges.map(e => edgeDistance([e], ...c)));
      else if (!turns) { let best = 0; const from = c, look = (x, y) => (free(x, y) > gap ? min(...nearest(x, y).map(e => edgeDistance([e], x, y))) : 0); for (let y = box.y0; y < box.y1; y += size * 0.12) for (let x = mirror ? 0 : box.x0; x < (mirror ? 1e-9 : box.x1); x += size * 0.12) { const v = edges.reduce((a, e) => (a < best ? a : min(a, edgeDistance([e], x, y))), look(x, y)); if (v > best) { best = v; c = [x, y]; } } far = best || look(...from); }
      else far = min(...edges.map(e => edgeDistance([e], 0, 0)));
      const arms = plan.arms || turns || 6, tall = min(far * 0.34, size * clamp(0.36 + 0.055 * arms, 0.45, 1.1));
      standing(c[1], tall, 0, turns ? turns * max(1, round((tall > size * 0.45 ? 12 : 8) / turns)) : mirror ? 2 * round(clamp(arms, 8, 12) / 2) : clamp(arms, 7, 14), c[0]);
      centres.push({ c, r: tall, form: forms.at(-1), central: !!turns, crossed: mirror });
    }
    const circled = 2 * PI;
    for (const o of centres) {
      const arms = plan.arms || (o.central ? turns * (turns < 3 ? 3 : turns < 5 ? 2 : 1) : clamp(round((circled * (o.r + size * 0.6)) / (size * 1.5)), 5, 9));
      o.left = o.central ? max(1, round(arms / turns)) : o.crossed ? max(1, round(arms / 2)) : arms; o.apart = o.central ? circled / turns / o.left : o.crossed ? PI / o.left : circled / arms;
      const s = sin(o.apart / 2), cap = min(size * 3.2, 1 - 1.55 * s > 0.05 ? ((o.r + gap) * s) / (1 - 1.55 * s) : Infinity, o.central || o.crossed ? Infinity : size * 1.05);
      o.from = o.form ? backs.filter(b => b.parent === o.form) : addRuns(o.ring, () => true);
      o.from = o.from.filter((_, i) => i % 2 === 0); o.want = o.crossed ? Array.from({ length: o.left }, (_, k) => -PI / 2 + (k + 0.5) * o.apart) : null;
      const hold = max(4, round((o.apart * (o.r + gap) * 0.62) / (size * 0.03))); // no arm takes more of the rim than its share
      for (const b of o.from) { b.hold = hold; b.lead = b.arm = b.clings = true; b.cap = max(cap, size * 0.5); b.kinds = all; }
    }
    const wrap = (a, by) => a - by * round(a / by);
    for (let more = true; more;) {
      more = false;
      for (const o of centres) if (o.left > 0) { // turn about, so that neighbours share what lies between them
        let best = null;
        for (const b of o.from) {
          if (o.way && b.dir !== o.way) continue;
          if (b.best === undefined || (b.best && !clear(b.best.kind, b.x, b.y, b.ux, b.uy, b.best.r, b.dir))) b.best = fit(b);
          if (!b.best || b.best.r < size * (o.tight ? 0.24 : 0.36)) continue;
          const [x, y] = poseOf(b.best.kind, b.x, b.y, b.ux, b.uy, b.best.r, b.dir).put([0, 0]), a = atan2(y - o.c[1], x - o.c[0]);
          let off = 0;
          if (o.want) off = min(...o.want.map(w => abs(wrap(a - w, circled)))) / o.apart;
          else if (o.first !== undefined) off = abs(wrap(a - o.first, o.apart)) / o.apart;
          const worth = b.best.score * (1 - 1.1 * off);
          if (off < (plan.middle ? 0.2 : 0.42) && (!best || worth > best.worth)) best = { b, worth, a };
        }
        if (!best) { if (o.tight) o.left = 0; else more = o.tight = true; continue; } // a smaller one, then
        const form = grow(best.b);
        more = true;
        if (!form) { o.from.splice(o.from.indexOf(best.b), 1); continue; }
        o.left--; o.way = best.b.dir; o.first ??= best.a; if (o.want) o.want.splice(o.want.reduce((k, w, i) => (abs(wrap(best.a - w, circled)) < abs(wrap(best.a - o.want[k], circled)) ? i : k), 0), 1);
        form.lead = form.arm = true; leads.push(form);
        offers(addBack(form, form.line, -best.b.dir, gap * 1.05, 0.02, 0.88), form);
      }
    }
    for (const o of centres) for (const b of o.from) { b.arm = false; b.hold = Infinity; }
  }
  // Where the copies meet, a flower with a petal or more for each.
  function atCentre() {
    if (!(ground.at(0, 0) > gap)) return;
    let far = Infinity;
    for (const e of nearest(0, 0)) far = min(far, edgeDistance([e], 0, 0));
    for (const f of forms) for (const [x, y] of f.body) far = min(far, hypot(x, y));
    const tall = min(far - gap * 1.1, size * 0.8);
    if (tall > max(size * 0.12, detail * 6)) standing(0, tall, 0, turns * (turns < 3 ? 4 : turns < 5 ? (tall > size * 0.3 || turns > 3 ? 12 / turns : 2) : tall > size * 0.3 ? 2 : 1));
  }
  // What stands on the axis: a flower where there is most room, another only a good way off; then fans, each opening the way
  // there is more, and drops in what is left.
  function onAxis(before = 0) {
    const room = (x, y) => { if (!(ground.free(x, y) > gap)) return 0; let d = edgeDistance(nearest(x, y), x, y); for (const body of [...forms.map(f => f.body), ...(lace?.plots ?? [])]) for (const [p, q] of body) { let h = (p - x) * (p - x) + (q - y) * (q - y); if (h < d * d) d = sqrt(h); h = (p + x) * (p + x) + (q - y) * (q - y); if (h < d * d) d = sqrt(h); } return d; };
    const flowers = [];
    for (let v = box.y0, all = []; ; ) {
      for (; v < box.y1; v += size * 0.04) all.push([room(0, v), v]);
      const [far, y] = all.filter(([, y]) => flowers.every(f => abs(f - y) > size * 4)).reduce((a, b) => (b[0] > a[0] ? b : a), [0, 0]), tall = min(far - gap * 1.1, size * 0.72);
      if (tall < max(size * 0.3, detail * 12)) break;
      standing(y, tall, flowers.length); flowers.push(y);
    }
    const look = (y, a, most) => { let d = gap; while (d < most) { const g = room(abs(cos(a) * d), y + sin(a) * d) - gap; if (g < gap * 0.3) break; d += max(gap * 0.3, g * 0.8); } return min(d, most) - gap * 0.4; };
    for (let tries = 0; tries < 6; tries++) {
      let best = null;
      for (let y = box.y0; y < box.y1; y += size * 0.09) for (const up of [-PI / 2, PI / 2]) {
        if (room(0, y) < gap * 2.4) continue;
        const most = size * 0.95, rays = [0, 0.35, 0.7, 1.05, 1.4].map(a => look(y, up + a, most)), tall = min(rays[0], rays[1] * 1.04, rays[2] * 1.12, rays[3] * 1.3, rays[4] * 1.5);
        if (tall > size * 0.36 && (!best || tall > best.tall)) best = { y, up, tall };
      }
      if (!best) break;
      const c = [0, best.y], got = halfFlower(best);
      if (got.body.some(p => !(ground.free(...p) > gap * 0.5))) break;
      onIt({ name: 'fan', c, r: best.tall, ...got, lines: [[c, [0, best.y + sin(best.up) * best.tall]]], foot: [...c, 0, sin(best.up)] });
    }
  }
  // Half the flower, or a little more: five petals, the middle one longest, on a round foot.
  function halfFlower({ y, up, tall }) {
    const n = 5, step = 0.56, wide = max(0.034, (detail / tall) * 0.38), put = (t, h) => [h * tall * cos(t + up), y + h * tall * sin(t + up)], long = i => 1 - 0.085 * abs(i - 2) ** 1.3;
    const body = [], marks = [], slit = (t, h0, h1, w) => { const side = z => Array.from({ length: 12 }, (_, i) => { const k = i / 11, h = lerp(h0, h1, k); return put(t + (z * w(k)) / h, h); }); return [...side(-1), ...side(1).reverse()]; };
    for (let i = 0; i < n; i++) for (let j = 0; j <= 20; j++) { const k = j / 20; if (i && !j) continue; const e = k < 0.5 ? (i ? (long(i) + long(i - 1)) / 2 : 0.5) : i < n - 1 ? (long(i) + long(i + 1)) / 2 : 0.5, low = 0.74 * e, t = sin(PI * k) ** 0.6; body.push(put((i - 2 + k - 0.5) * step, lerp(low, long(i), t))); }
    for (let j = 0; j <= 16; j++) { const k = j / 16, t = (n / 2) * step, a = put(t, 0.37), b = put(-t, 0.37), h = sin(PI * k) * 0.02 * tall; if (j > 0 && j < 16) { const q = PI * k, r = hypot(a[0] - b[0], a[1] - b[1]) / 2, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const x = (a[0] - m[0]) * cos(q), d = r * 0.42 * sin(q) + h; body.push([m[0] + x, m[1] - sin(up) * d]); } }
    marks.push(slit(0, 0.2, 0.7, k => wide * 0.7 * (1 - k) ** 0.8));
    for (const i of [0, 1, 3, 4]) marks.push(slit((i - 2) * step, 0.22, 0.66 * long(i), k => wide * 0.7 * (1 - k) ** 0.8));
    for (let i = 1; i < n; i++) marks.push(slit((i - 2.5) * step, 0.21, 0.9 * (long(i) + long(i - 1)) / 2, k => wide * (0.5 + 0.7 * k) * min(1, (1 - k) * 4)));
    const arc = Array.from({ length: 24 }, (_, i) => (i / 23 - 0.5) * n * step * 0.94), thick = t => wide * 0.7 * max(0.15, 1 - (abs(t) / (n * step * 0.47)) ** 4);
    marks.push([...arc.map(t => put(t, 0.2 + thick(t))), ...arc.reverse().map(t => put(t, 0.2 - thick(t)))]);
    return { body, marks };
  }
  // Kept on the axis: the body as ground taken, and its sides as backs for others.
  function onIt({ name, c, r, body, lines, marks, foot, rim = body }) {
    const form = { id: forms.length, kind: 'motif', name, parent: null, r, dir: 0, at: c, alone: true, axial: true, outline: body, body, lines, foot, marks };
    forms.push(form); ground.take(thinned(body, size * 0.004), reach);
    addBack(form, rim, -1, gap * 1.05); addBack(form, rim.slice().reverse(), 1, gap * 1.05);
  }
  function standing(y, tall, before, n = tall > size * 0.45 ? 9 : 7, x0 = 0) {
    const step = (2 * PI) / n, c = [x0, y], up = before % 2 ? PI / 2 : -PI / 2, wide = max(0.034, (detail / tall) * 0.38), put = (t, h) => [x0 + h * tall * cos(t + up), y + h * tall * sin(t + up)];
    const body = Array.from({ length: n * 24 }, (_, i) => { const k = (i % 24) / 24; return put((i / 24 - 0.5) * step, 0.76 + 0.24 * sin(PI * k) ** 0.6 - 0.04 * exp(-(((k - 0.5) / 0.11) ** 2))); });
    const slit = (t, h0, h1, w) => { const side = z => Array.from({ length: 12 }, (_, i) => { const k = i / 11, h = lerp(h0, h1, k); return put(t + (z * w(k)) / h, h); }); return [...side(-1), ...side(1).reverse()]; }, loop = (h, w) => [...circle.map(t => put(t, h + w)), ...circle.slice().reverse().map(t => put(t, h - w))];
    const marks = [loop(0.24, wide)];
    for (let i = 0; i < n; i++) { marks.push(slit((i - 0.5) * step, 0.25, 0.88, k => wide * (0.5 + 0.7 * k) * min(1, (1 - k) * 4))); marks.push(slit(i * step, 0.25, 0.66, k => wide * 0.7 * (1 - k) ** 0.8)); }
    onIt({ name: 'rosette', c, r: tall, body, lines: [[c, body[12]]], foot: [...c, 1, 0], marks, rim: circle.map(t => put(t, 1)) });
  }
  // Fans and half flowers stand in the middle of the long sides, before anything else, and scrolls spring from them both ways.
  const seated = ['palmette', 'bloom'].filter(n => chosen.includes(n));
  if (seated.length) {
    let turn = floor(rnd() * 2);
    const straight = edges.filter(e => e.len > size * 3).sort((a, b) => b.len - a.len);
    for (let left = clamp(round(area / (size * size * 16)), area > size * size * 9 ? 1 : 0, 12), i = 0; left > 0 && i < straight.length; i++) {
      const e = straight[i], many = min(left, max(1, floor(e.len / (size * 9))));
      for (let k = 0; k < many; k++) {
        const q = (k + 0.5) / many, m = [e.ax + e.ux * e.len * q, e.ay + e.uy * e.len * q], way = within(m[0] - e.uy * size * 0.01, m[1] + e.ux * size * 0.01) ? 1 : -1, up = atan2(e.ux * way, -e.uy * way), c = [m[0] + cos(up) * gap * 1.5, m[1] + sin(up) * gap * 1.5];
        const tall = size * (seated[turn % seated.length] === 'bloom' ? 0.42 : 0.58), name = seated[turn % seated.length], fits = (name === 'bloom' ? bloom : palmette)(c, up, rayFrom([c[0] + cos(up) * gap, c[1] + sin(up) * gap], tall * 1.2, tall * 0.12), { fine: detail, tall });
        if (!fits) continue;
        const form = made(name, c, tall, fits), arc = Array.from({ length: 40 }, (_, i) => { const a = up + lerp(-1.45, 1.45, i / 39); return [c[0] + cos(a) * tall, c[1] + sin(a) * tall]; });
        if (form.body.some(p => ground.at(...p) < gap * 0.5) || !alone(form)) continue;
        forms.push(form); ground.take(thinned(form.body, size * 0.004), reach);
        addBack(form, arc, -1, gap * 1.05, 0.05, 1); addBack(form, arc.slice().reverse(), 1, gap * 1.05, 0.05, 1);
        left--; turn++;
      }
    }
  }
  // Wings that turn about a point of their own, one to so much ground, where there is most room.
  if (chosen.includes('wings')) for (let left = floor(area / (size * size * 48) + rnd() * 0.6); left > 0 && forms.length < limit; left--) for (let i = 0; i < 60; i++) {
    const x = lerp(box.x0, box.x1, rnd()), y = lerp(box.y0, box.y1, rnd()), tall = size * lerp(0.62, 0.42, i / 60);
    if (ground.at(x, y) < size * 0.3 || Array.from({ length: 72 }, (_, k) => k).some(k => { const a = (k / 24) * 2 * PI, d = tall * (1.12 - floor(k / 24) * 0.3); return ground.at(x + d * cos(a), y + d * sin(a)) < gap; }) || forms.some(f => f.name === 'wings' && hypot(f.at[0] - x, f.at[1] - y) < size * 4)) continue;
    if (winged([x, y], tall)) break;
  }
  if (plan) compose();
  backs.forEach((b, i) => { if ((i % 3 === 0 || b.parent) && !(b.lead && b.best === undefined)) offer(b); });
  while (forms.length < limit) {
    // From a scroll wherever one can; from the border only to begin, or for somewhere much larger than any scroll reaches.
    const child = next(children), root = next(starts), b = child && (!root || child.best.score > root.best.score * 0.6) ? child : root;
    if (!b) { // then once more, from every place on every back, with every rate: for the hollows the first look missed
      if (!skims && ground.most() > size * 0.5) { skims = true; const more = skimmed(); if (more.length) { for (const o of more) offer(o); continue; } }
      if (every) break;
      every = true;
      for (const o of backs) { if (ground.at(o.x, o.y) < gap * 0.5) continue; o.kinds = all; o.cap = min(o.cap ?? size, size * 0.6); offer(o); }
      continue;
    }
    (b === child ? children : starts).pop();
    const form = grow(b);
    if (!form) continue;
    // What springs from its back turns the other way. The line runs on in, so only its outer turn is a back.
    for (const n of addBack(form, form.line, -b.dir, gap * 1.05, 0.02, 0.88)) offer(n);
  }

  for (const f of forms) if (f.crook?.length > 2) addBack(f, f.crook, f.dir, gap * 1.05 + ground.step * 0.5); // past the stem, which is marked that much fatter

  for (const b of backs) b.best = b.kinds = null;

  // ---- 2. motifs ----
  // Diamonds in corners that the scrolls have left along the border: what is wide enough there, its narrow ends left out.
  if (chosen.includes('check')) {
    const w = size * 0.085, lots = silhouette(corners, () => false, ground.at, w, ground.step).filter(r => r.length > 5), turn = rnd() * 0.5 - 0.25;
    const deep = lots.map(r => ({ r, a: abs(signedArea(r)) / size ** 2 })).filter(({ r, a }) => a > 0.012 && a < 0.5 && r.some(p => edgeDistance(nearest(...p), ...p) < w * 1.7)).sort((a, b) => b.a - a.a);
    for (const { r } of deep.slice(0, ceil(deep.length * 0.4))) {
      const body = silhouette([r], bands([r]), reckoner([r], size / 8), w - gap * 1.15, ground.step).sort((a, b) => abs(signedArea(b)) - abs(signedArea(a)))[0];
      if (!body || body.length < 6) continue;
      const b = body.reduce(([a, c, d, e], [x, y]) => [min(a, x), min(c, y), max(d, x), max(e, y)], [Infinity, Infinity, -Infinity, -Infinity]), line = even([...body, body[0]].map(([x, y]) => [x / size, y / size]), 0.012, 0.012).map(([x, y]) => [x * size, y * size]);
      stand(made('check', [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], max(b[2] - b[0], b[3] - b[1]) / 2, { body: line, marks: check(b, turn, max(detail * 4.4, size * 0.085), detail), clip: true }), [...line, line[0]], 1);
    }
  }
  // Stars in the hollows, the widest first, their petals as long as each has room for.
  if (chosen.includes('star')) {
    const spots = [];
    for (let y = box.y0; y < box.y1; y += size * 0.06) for (let x = box.x0; x < box.x1; x += size * 0.06) { const v = ground.at(x, y); if (v > size * 0.135) spots.push([x, y, v]); }
    let left = ceil(forms.filter(f => f.kind === 'scroll').length * 0.4);
    for (const [x, y] of spots.sort((a, b) => b[2] - a[2])) {
      if (!left || forms.length >= limit) break;
      if (ground.at(x, y) < size * 0.135 || forms.some(f => f.name === 'star' && hypot(f.at[0] - x, f.at[1] - y) < size * 0.9)) continue;
      const fits = star([x, y], rayFrom([x, y], size * 0.5), { fine: detail, rnd, most: size * 0.5 });
      if (fits && stand(made('star', [x, y], size * 0.3, fits), [...fits.body, fits.body[0]], 1)) left--;
    }
  }
  // Where a hollow is large enough for one, some are given a motif instead of a leaf, the roomiest first: no two of a
  // kind near each other, and never two motifs side by side.
  const names = chosen.filter(n => SPRUNG.includes(n)), cut = (cache.cut ??= names.flatMap(name => Array.from({ length: 3 }, () => motif(name, 1 + floor(rnd() * 1e6))))), SMALLEST = { curl: 5.5, bud: 7, blossom: 7.5, berries: 7, comma: 6, flame: 7 }, used = {};
  const wants = heapOf(w => w.score), apartFrom = (x, y, name) => !forms.some(f => f.kind === 'motif' && hypot(f.at[0] - x, f.at[1] - y) < size * style.apart[f.name === name ? 0 : 1]);
  const want = (b, kind) => {
    const smallest = max(detail * SMALLEST[kind.name], size * 0.11), most = size * (cutAmerican ? 0.4 : 0.3), holds = r => clear(kind, b.x, b.y, b.ux, b.uy, r, b.dir);
    if (!holds(smallest)) return null;
    let r = smallest, hi = most;
    for (let k = 0; k < 5; k++) { const m = (r + hi) / 2; if (holds(m)) r = m; else hi = m; }
    return { b, kind, r, score: (r / size) * (kind.name === 'curl' ? 0.9 : 1) * (1 + 0.15 * rnd()) / (1 + 0.35 * (used[kind.name] ?? 0)) };
  };
  if (cut.length) backs.forEach((b, i) => { if (i % 2 === 0 && ground.at(b.x, b.y) > gap * 0.6) for (let n = 0; n < names.length; n++) { const w = want(b, cut[n * 3 + floor(rnd() * 3)]); if (w) wants.push(w); } });
  while (wants.size() && forms.length < limit) {
    const { b, kind, r, score } = wants.pop(), middle = poseOf(kind, b.x, b.y, b.ux, b.uy, r, b.dir).put(kind.order[1]);
    if (!apartFrom(...middle, kind.name)) continue;
    const now = want(b, kind);
    if (!now) continue;
    if (now.score < score * 0.8) { wants.push(now); continue; }
    const { put } = poseOf(kind, b.x, b.y, b.ux, b.uy, now.r, b.dir), body = kind.outline.map(put);
    const form = { id: forms.length, kind: 'motif', name: kind.name, seed: kind.seed, parent: b.parent, r: now.r, dir: b.dir, at: middle, put, outline: body, body, lines: [kind.line.map(put)], foot: [b.x, b.y, b.ux, b.uy] };
    if (!alone(form)) continue;
    used[kind.name] = (used[kind.name] ?? 0) + 1;
    forms.push(form);
    ground.take(thinned(body, size * 0.004), reach);
    // Leaves spring from a tendril too, into its hollow and off its back.
    if (kind.name === 'curl' || kind.name === 'comma') {
      addBack(form, body.slice(-ceil(body.length * 0.34)).reverse(), b.dir, gap * 1.05, 0.15, 1);
      addBack(form, body.slice(0, ceil(body.length * 0.36)), -b.dir, gap * 1.05, 0.15, 1);
    }
  }

  // ---- 3. leaves ----
  // A leaf's lobes are curls that all leave the back the way it runs and bend away from it more and more, so they fan out
  // without ever crossing. A curl is a bend k, away from the back, and a length s: it tightens as it goes, as a scroll's
  // line does. apart is how far two curls stand from each other at s, for each unit of k between them.
  const TIGHT = 0.95 / size, turn = s => s * (0.55 + TIGHT * s), apart = s => s * s * (0.275 + (TIGHT * s) / 3);
  const curl = (k, s) => {
    let f = 0, g = 0; // along the back and away from it, by Gauss's four points
    for (const [at, w] of [[0.0694318442, 0.1739274226], [0.3300094782, 0.3260725774], [0.6699905218, 0.3260725774], [0.9305681558, 0.1739274226]]) { const a = k * turn(at * s); f += w * cos(a); g += w * sin(a); }
    return [f * s, g * s];
  };
  const arc = (b, k, s) => { const [f, g] = curl(k, s); return [b.x + b.ux * f - b.uy * b.dir * g, b.y + b.uy * f + b.ux * b.dir * g]; };
  const step = max(detail, size * 0.035), longest = size * 1.15, BENDS = 34;
  const thin = gap * 0.8;
  // Every place looks along the same curls, so they are worked out once: along and away at each step, and the least ground.
  const bends = Array.from({ length: BENDS + 1 }, (_, i) => lerp(-2.6, 6.5, i / BENDS) / size), curls = bends.map(k => {
    const most = longest * clamp(0.42 + 0.3 * abs(k) * size, 0, 1), out = []; // the straighter, the shorter: nothing grows long and straight
    let s = step;
    while (s < most && abs(k) * turn(s) < 2.5) { out.push(...curl(k, s), min(thin, thin * 0.5 + s * 0.12), s - step); s += step; }
    return { at: Float64Array.from(out), all: s - step };
  });
  const fan = b => {
    if (ground.at(b.x, b.y) < thin * 0.7) return null;
    const reachOf = curls.map(({ at, all }) => {
      for (let i = 0; i < at.length; i += 4) if (!(ground.at(b.x + b.ux * at[i] - b.uy * b.dir * at[i + 1], b.y + b.uy * at[i] + b.ux * b.dir * at[i + 1]) >= at[i + 2])) return at[i + 3];
      return all;
    });
    // The run of neighbouring arcs that covers most ground.
    let best = null, from = -1;
    const shortest = detail * 9, dk = bends[1] - bends[0];
    for (let i = 0; i <= BENDS + 1; i++) {
      if (i <= BENDS && reachOf[i] >= shortest) { if (from < 0) from = i; continue; }
      if (from < 0) continue;
      let ground = 0, tips = 0;
      for (let j = from; j < i; j++) { ground += ((reachOf[j] * apart(reachOf[j])) / 3.4) * dk; tips += apart(reachOf[j]) * dk; }
      if (tips > detail * 4.5 && ground > detail * detail * 60 && (!best || ground > best.area) && i - from > 1) best = { from, to: i - 1, area: ground, tips };
      from = -1;
    }
    return best && { ...best, reachOf, dk };
  };
  const leaf = b => {
    const { from, to, reachOf, dk, tips } = b.fan, want = max(size * 0.27, detail * 4), n = clamp(round(tips / want), 1, 5);
    // Shared out so that every lobe is about as wide at its tip.
    const at = [bends[from]]; let sum = 0;
    for (let j = from; j <= to; j++) { const w = apart(reachOf[j]) * dk; while (at.length < n && sum + w >= (tips * at.length) / n) at.push(clamp(bends[j] - dk / 2 + (dk * ((tips * at.length) / n - sum)) / w, bends[from], bends[to])); sum += w; }
    at.push(bends[to]);
    const far = k => { const j = clamp((k - bends[0]) / dk, from, to), i = min(to - 1, floor(j)); return to === from ? reachOf[from] : lerp(reachOf[max(from, i)], reachOf[max(from, i) + 1], clamp(j - i, 0, 1)); };
    const lobes = at.slice(1).map((k1, i) => { const k0 = at[i]; return { k0, k1, s: min(far(lerp(k0, k1, 0.35)), far(lerp(k0, k1, 0.65)) * 1.05) }; });
    // A lobe: up its hollow side, over in a round tip that leans the way the leaf bends, and down into the notch.
    // Now and then a leaf is a flame: its lobes run out to a point, leaning the same way.
    const LOBE = rnd() < 0.3 ? [[0, 0.66], [0.02, 0.73], [0.1, 0.8], [0.25, 0.87], [0.44, 0.94], [0.64, 1], [0.68, 1], [0.76, 0.93], [0.87, 0.84], [0.96, 0.75], [1, 0.62]] : [[0, 0.74], [0.02, 0.81], [0.12, 0.89], [0.34, 0.96], [0.6, 1], [0.84, 0.985], [0.98, 0.925], [0.99, 0.86], [0.97, 0.79], [0.98, 0.71], [1, 0.62]];
    const shape = [], cuts = [], veins = [], lines = [];
    for (const l of lobes) {
      const make = () => {
        const p = LOBE.map(([v, q]) => arc(b, lerp(l.k0, l.k1, v), l.s * q)), out = [];
        for (let i = 0; i < p.length - 1; i++) { const a = p[max(0, i - 1)], c = p[i], d = p[i + 1], e = p[min(p.length - 1, i + 2)]; for (let q = 0; q < 6; q++) { const t = q / 6; out.push([0, 1].map(o => 0.5 * (2 * c[o] + (d[o] - a[o]) * t + (2 * a[o] - 5 * c[o] + 4 * d[o] - e[o]) * t * t + (3 * c[o] - a[o] - 3 * d[o] + e[o]) * t * t * t))); } }
        return out;
      };
      let pts = make();
      const free = () => { // its edge, and the ground inside it, where something thin could stand
        if (pts.some(p => ground.at(...p) < thin * 0.8)) return false;
        for (let v = 0; v <= 1; v += 0.125) for (let s = step; s < l.s * 0.8; s += step * 0.7) if (ground.at(...arc(b, lerp(l.k0, l.k1, v), s)) < min(thin * 0.8, thin * 0.5 + s * 0.1)) return false;
        return true;
      };
      while (l.s > detail * 5 && !free()) { l.s *= 0.93; pts = make(); }
      l.pts = pts;
    }
    const good = lobes.filter(l => l.s > detail * 8 && (l.k1 - l.k0) * apart(l.s) > detail * 2.8);
    // Only lobes that stand side by side make one leaf: the best run of them.
    const runs = [[]];
    for (const l of lobes) { if (good.includes(l)) runs.at(-1).push(l); else runs.push([]); }
    const run = runs.sort((p, q) => q.reduce((a, l) => a + l.s ** 3 * (l.k1 - l.k0), 0) - p.reduce((a, l) => a + l.s ** 3 * (l.k1 - l.k0), 0))[0];
    if (!run.length) return null;
    const edge = (k, s) => Array.from({ length: 21 }, (_, i) => arc(b, k, (s * i) / 20));
    shape.push(...edge(run[0].k0, run[0].s * 0.73));
    // Arcs draw together toward the root: a mark can start only where they stand that many details apart. And a mark
    // along one, from s0 to s1, half as wide as h says.
    const roomy = (between, many) => { let s = step; while (s < longest && between * apart(s) < many * detail) s += step * 0.5; return s; };
    const sliver = (k, s0, s1, h) => {
      const side = way => Array.from({ length: 15 }, (_, i) => { const s = lerp(s0, s1, i / 14); return arc(b, (typeof k === 'function' ? k(i / 14) : k) + (way * h(i / 14)) / apart(s), s); });
      return [...side(-1), ...side(1).reverse()];
    };
    run.forEach((l, i) => {
      shape.push(...l.pts);
      const next = run[i + 1], bend = (l.k1 - l.k0) / 2;
      lines.push(edge((l.k0 + l.k1) / 2, l.s * 0.95));
      let cutFrom = 0;
      if (next) { // the cut between two lobes: a hair at the root, open into the notch
        const s1 = min(l.s, next.s) * 0.86, s0 = max(s1 * 0.2, roomy(bend * 2, 2.4)), w = clamp(bend * apart(s1) * 0.12, detail * 0.35, detail * 0.8);
        cutFrom = s0;
        if (s1 - s0 > detail * 2) cuts.push(sliver(l.k1, s0, s1, q => w * q ** 1.2 * min(1, (1 - q) * 3)));
      }
      // Its veins come out of the dark, as a scroll's do: each leaves the cut beside the lobe, or the last lobe's own side,
      // the innermost lowest down, and runs up into the lobe, thinning into the light.
      const wide = 2 * bend, count = clamp(floor((wide * apart(l.s * 0.75)) / (detail * 2.1)) - 1, 0, 4);
      const low = next ? cutFrom + l.s * 0.03 : max(l.s * 0.22, roomy(wide, 3)), high = min(l.s, next ? next.s : l.s) * 0.66;
      for (let q = 1; q <= count; q++) {
        const s0 = lerp(high, low, count > 1 ? (q - 1) / (count - 1) : 0.6), s1 = l.s * (0.88 - 0.06 * abs(q - 1.6) - 0.05 * (q % 2)), aside = (wide * q) / (count + 1.5);
        if (s1 - s0 > detail * 3.5) veins.push(sliver(t => l.k1 - aside * (1 - (1 - t) ** 1.8), s0, s1, t => detail * 0.33 * (1 - t) ** 0.75 * min(1, 0.1 + t * 7)));
      }
    });
    shape.push(...edge(run.at(-1).k1, run.at(-1).s * 0.61).reverse());
    // All one line, with no corner where a lobe leaves the side.
    const soft = min(0.026, (run.reduce((a, l) => max(a, l.s), 0) / size) * 0.055), whole = thinned(even(shape.map(q => [q[0] / size, q[1] / size]), soft, soft / 4).map(q => [q[0] * size, q[1] * size]), size * 0.0004);
    // A vein that would begin in the light, or run out of the leaf, is not cut.
    const dark = toEdges([whole, ...cuts]).filter(e => e.len > 0), has = bands([whole]), kept = veins.filter(v => edgeDistance(dark, ...v[0]) < detail * 1.2 && v.filter(p => has(...p)).length > v.length * 0.88);
    return { id: forms.length, kind: 'leaf', parent: b.parent, dir: b.dir, outline: whole, body: whole, cuts, veins: kept, lines, sides: [edge(run[0].k0, run[0].s * 0.7), edge(run.at(-1).k1, run.at(-1).s * 0.6)], foot: [b.x, b.y, b.ux, b.uy] };
  };
  const hopes = heapOf(b => b.fan.area * (b.parent ? 1 : 0.7)), hope = b => { b.fan = fan(b); if (b.fan) hopes.push(b); };
  backs.forEach(hope);
  const spring = () => { while (hopes.size() && forms.length < limit) {
    const b = hopes.pop(), was = b.fan.area;
    b.fan = fan(b);
    if (!b.fan) continue;
    if (b.fan.area < was * 0.98) { hopes.push(b); continue; }
    const form = leaf(b);
    b.fan = null; // done with: large fills have hundreds of thousands
    if (!form || !alone(form)) continue;
    forms.push(form);
    ground.take(thinned(form.outline, size * 0.004), reach);
    hope(b);
    // A smaller leaf can spring from this one, on either side.
    addBack(form, form.sides[0], -b.dir, gap * 1.05, 0.1, 1).forEach(hope);
    addBack(form, form.sides[1], b.dir, gap * 1.05, 0.1, 1).forEach(hope);
  } };
  spring();
  // What is still as empty as that has no back near enough: a flower stands in it, and leaves spring from that.
  const [rx0, ry0, rx1, ry1] = region ?? [box.x0, box.y0, box.x1, box.y1];
  if (chosen.length) for (let y = ry0; y < ry1; y += size * 0.1) for (let x = rx0; x < rx1; x += size * 0.1) {
    if (forms.length >= limit || ground.at(x, y) < size * 0.17) continue;
    let c = [x, y], far = ground.at(x, y);
    for (let k = 0; k < 24; k++) { const a = k * 2.4, d = size * 0.05 * (1 - k / 30), at = [c[0] + d * cos(a), c[1] + d * sin(a)], v = ground.at(...at); if (v > far) { far = v; c = at; } }
    const had = backs.length, tall = min(far - gap * 1.1, size * 0.3);
    if (tall > detail * 6.5 && rosette(c, tall)) { backs.slice(had).forEach(hope); spring(); }
  }

  // ---- 4. drawing ----
  const ink = options.ink ?? '#000', paper = options.paper ?? '#fff', unit = size / 2500;
  const turned = p => (p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + (x - p[0][0]) * (v - p[0][1]) - (u - p[0][0]) * (y - p[0][1]); }, 0) < 0 ? p.slice().reverse() : p); // all one way, so that where two marks overlap neither undoes the other
  const path = pts => {
    let d = '', x = 0, y = 0;
    for (const [px, py] of thinned(pts, unit * 0.8)) {
      const u = round((px - box.x0) / unit), v = round((py - box.y0) / unit);
      if (!d) d = `M${u} ${v}l`; else if (u !== x || v !== y) for (const n of [u - x, v - y]) d += (n >= 0 && /\d$/.test(d) ? ' ' : '') + n;
      [x, y] = [u, v];
    }
    return /l$/.test(d) ? '' : d + 'z';
  };
  // How each scroll's leaves are shared out: large ones have more, small ones fewer. A few dozen patterns are engraved, and
  // each scroll takes the one that has been used least.
  // Live, a form takes the plate its place tells it to, so that it looks the same from one moment to the next.
  const plates = (cache.plates ??= new Map()), settled = (k, had, r, make) => { if (!had.length) had.push({ used: 1, plate: make(random(k.length * 7919 + k.charCodeAt(0) + k.charCodeAt(k.length - 1))) }); return had[floor(r * 7919) % had.length].plate; };
  const engraved = (heavy, first, r) => {
    const big = r / size, luck = () => (kept ? (r * 131) % 1 : rnd()), more = max(FEWEST[first], big > 0.62 ? (luck() < 0.55 ? 1 : 0) : big > 0.42 ? floor(luck() * 3) - 1 : -1), k = `${heavy} ${first} ${more}`;
    if (!plates.has(k)) plates.set(k, []);
    const had = plates.get(k), make = rnd => { const { centre, ink, tips, hair } = engraveScroll({ pos: (t, h) => [h * cos(t * DEG), h * sin(t * DEG)], detail: heavy, tail: FEET[first], first, leaves: share(first, more, rnd) }); return { centre, ink, tips, hair }; };
    if (kept) return settled(k, had, r, make);
    const least = had.length < 8 ? null : had.reduce((a, b) => (b.used < a.used ? b : a));
    if (least) { least.used++; return least.plate; }
    had.push({ used: 1, plate: make(rnd) });
    return had.at(-1).plate;
  };
  // An American scroll the same way: a few cut for each length of tail and weight of tool.
  const cutBy = (heavy, first, open, r) => {
    const k = `${heavy} ${first} ${open}`;
    if (!plates.has(k)) plates.set(k, []);
    const had = plates.get(k), make = rnd => american({ first, detail: heavy, open, rnd });
    if (kept) return settled(k, had, r, make);
    const least = had.length < 5 ? null : had.reduce((a, b) => (b.used < a.used ? b : a));
    if (least) { least.used++; return least.plate; }
    had.push({ used: 1, plate: make(rnd) });
    return had.at(-1).plate;
  };
  // What winds round a hole is drawn up to its edge.
  let eyes = 0;
  const name = `scroll-${forms.reduce((a, f) => (a * 31 + round(((f.foot[0] - box.x0) / size) * 997) + round(((f.foot[1] - box.y0) / size) * 991)) % 2147483647, 7).toString(36)}-`;
  const opened = (f, marks) => {
    if (!f.eye) return marks;
    const id = name + eyes++, w = (box.x1 - box.x0 + box.y1 - box.y0) * 2, [x, y] = f.eye.c ?? f.at, k = f.open ? 1 : 1 + (detail * 0.6) / f.eye.r, ring = path((f.open ?? f.eye.ring).map(([u, v]) => [x + (u - x) * k, y + (v - y) * k]));
    return `<clipPath id="${id}"><path clip-rule="evenodd" d="${path([[x - w, y - w], [x + w, y - w], [x + w, y + w], [x - w, y + w]])}${ring}"/></clipPath><g clip-path="url(#${id})">${marks}</g><path fill="none" stroke="${ink}" stroke-width="30" d="${ring}"/>`;
  };
  const drawn = forms.slice(had).map(f => {
    if (f.clip) { const id = name + eyes++; return `<clipPath id="${id}"><path d="${path(f.body)}"/></clipPath><path fill="${paper}" d="${path(f.body)}"/><path clip-path="url(#${id})" d="${f.marks.map(p => path(turned(p))).join('')}"/>`; }
    if (f.heart) return `<path fill="${paper}" d="${path(f.body)}"/><path d="${f.marks.map(p => path(turned(p))).join('')}"/><path fill="${paper}" d="${f.heart.paper.map(path).join('')}"/><path d="${f.heart.ink.map(p => path(turned(p))).join('')}"/>`;
    if (f.marks) return opened(f, `<path fill="${paper}" d="${path(f.body)}"/><path d="${f.marks.map(p => path(turned(p))).join('')}"/>`);
    if (f.petals) {
      const { n, step, put, tall } = f.petals, cuts = [], wide = detail / tall, slit = (t0, t1, h0, h1, w) => { const side = way => Array.from({ length: 13 }, (_, i) => { const k = i / 12, h = lerp(h0, h1, k); return put(lerp(t0, t1, k) + (way * w(k) * tall) / (f.eye.r + h * tall), h); }); return [...side(-1), ...side(1).reverse()]; };
      for (let i = 0; i < n; i++) {
        cuts.push(slit(i * step, i * step, 0, 0.84, k => max(0.05, wide * 0.6) * (0.15 + 0.85 * k) * min(1, (1 - k) * 4)));
        for (const [o, far] of step * f.eye.r < detail * 5 ? [] : step * f.eye.r < detail * 7 || wide > 0.15 ? [[0.5, 0.6]] : step * f.eye.r < detail * 9 || wide > 0.1 ? [[0.36, 0.55], [0.64, 0.55]] : [[0.28, 0.5], [0.5, 0.68], [0.72, 0.5]]) cuts.push(slit((i + lerp(0.5, o, 0.7)) * step, (i + o) * step, 0, far, k => max(0.016, wide * 0.3) * (1 - k) ** 0.8));
      }
      return opened(f, `<path fill="${paper}" d="${path(f.body)}"/><path d="${cuts.map(p => path(turned(p))).join('')}"/>`);
    }
    if (f.kind === 'leaf') return `<path fill="${paper}" d="${path(f.outline)}"/><path d="${[...f.cuts, ...f.veins].map(p => path(turned(p))).join('')}"/>`;
    if (f.kind === 'motif') {
      const { cuts, lights } = motif(f.name, f.seed, detail / f.r), d = list => list.map(p => path(turned(p.map(f.put)))).join('');
      return `<path fill="${paper}" d="${path(f.outline)}"/><path d="${d(cuts)}"/>${lights.length ? `<path fill="${paper}" d="${d(lights)}"/>` : ''}`;
    }
    if (cutAmerican) {
      const s = cutBy(ceil((detail / f.r) * 100) / 100, f.first, !!f.eye, f.r), foot = f.outline.at(-1), put = p => even([...p, p[0]], 0.001, f.eye ? 0.012 : 0.03).map(f.place);
      // The stem's back comes out to the line it runs into.
      const heavy = lineOf(f.r) * 0.0235 * f.r, back = f.stem.map((p, i) => { const q = f.sliver[i], d = hypot(p[0] - q[0], p[1] - q[1]) || 1, k = (heavy * (i + 1)) / (f.stem.length + 1) / d; return [p[0] + (p[0] - q[0]) * k, p[1] + (p[1] - q[1]) * k]; });
      const root = [...back, ...f.line.slice(0, 3), f.place(s.inner[2]), foot, ...f.sliver.slice().reverse()], across = back.flatMap((p, i) => { const q = f.sliver[i], d = hypot(q[0] - p[0], q[1] - p[1]); return d > detail * 1.6 ? [stroke([p, [lerp(p[0], q[0], 0.6), lerp(p[1], q[1], 0.6)]], k => detail * 0.2 * (1 - 0.8 * k))] : []; });
      return opened(f, `<path fill="${paper}" d="${path(root)}"/>` + s.layers.map(({ ink: cut, paths }) => `<path${cut ? '' : ` fill="${paper}"`} d="${paths.map(p => path(turned(put(p)))).join('')}"/>`).join('') + (across.length ? `<path d="${across.map(p => path(turned(p))).join('')}"/>` : ''));
    }
    // Lines no finer than the detail: a smaller scroll has fewer veins, as heavy as a large one's; the smallest none.
    const heavy = max(1, (detail * 0.55) / (f.r * (f.eye ? 1 - (f.eye.r / f.r) ** 2 : 1) * 0.0124)), s = engraved(heavy > 2.6 ? 0 : ceil(heavy * 3) / 3, f.first, f.r);
    // The line grows out of the stem's own edge.
    // Near an eye that has been opened, a mark's few points stand far apart: a curve is put through them again, but for its corners.
    const full = p => {
      if (!f.eye) return p.map(f.place);
      const n = p.length, out = [], bend = i => { const [a, b, c] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n]], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1]; return ux * vx + uy * vy < 0.75 * hypot(ux, uy) * hypot(vx, vy); };
      for (let i = 0; i < n; i++) {
        const b = p[i], c = p[(i + 1) % n], a = bend(i) ? b : p[(i + n - 1) % n], d = bend((i + 1) % n) ? c : p[(i + 2) % n], near = max(0.02, min(hypot(...b), hypot(...c))), m = clamp(ceil(hypot(c[0] - b[0], c[1] - b[1]) / near / 0.04), 1, 24);
        for (let q = 0; q < m; q++) { const t = q / m; out.push(f.place([0, 1].map(o => 0.5 * (2 * b[o] + (c[o] - a[o]) * t + (2 * a[o] - 5 * b[o] + 4 * c[o] - d[o]) * t * t + (3 * b[o] - a[o] - 3 * c[o] + d[o]) * t * t * t)))); }
      }
      return out;
    };
    const w = lineOf(f.r), left = [], right = [];
    s.centre.forEach(([x, y, full], i, c) => { const h = full * min(1, i / 60), a = c[max(0, i - 1)], b = c[min(c.length - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / d) * h * w, ny = ((b[0] - a[0]) / d) * h * w; left.push([x + nx, y + ny]); right.push([x - nx, y - ny]); });
    const marks = [[...left, ...right.reverse()], ...s.ink, ...s.hair].map(p => path(turned(full(p)))).join('');
    // The round ends in a path of their own: where a thorn's point doubles back, one would undo the other.
    return opened(f, `<path fill="${paper}" d="${path(f.body)}"/><path d="${marks}"/><path d="${s.tips.map(p => path(full(p))).join('')}"/>`);
  });
  const trim = lace ?? (band ? banded(options.border, thinned([...full[0], full[0][0]], band * 0.002).slice(0, -1), band, detail, bands([full[0]])) : null), frame = trim ? `${lace ? '' : `<path fill="none" stroke="${paper}" stroke-width="${round(max(detail * 0.8, band * 0.07) / unit)}" d="${outer.slice(0, outer.length - full.length + 1).map(path).join('')}"/>`}<path fill="${paper}" d="${trim.paper.map(p => path(turned(p))).join('')}"/><path d="${trim.ink.map(p => path(turned(p))).join('')}"/>` : '';
  if (kept) return { forms, had, frame, pieces: drawn, plan: { lace, ground, rings, edges, box, area, size, detail, gap, margin } };
  const border = full.map(path).join(''), pad = size * 0.16, across = box.x1 - box.x0 + 2 * pad, down = box.y1 - box.y0 + 2 * pad;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${+across.toPrecision(8)}" height="${+down.toPrecision(8)}" viewBox="${[-pad, -pad, across, down].map(v => round(v / unit)).join(' ')}">`
    + `<g fill="none" stroke-linejoin="${options.corners === 'sharp' ? 'miter' : 'round'}"><path stroke="${ink}" stroke-width="250" d="${border}"/><path stroke="${paper}" stroke-width="167" d="${border}"/></g>`
    + `<g fill="${ink}"><path fill-rule="evenodd" d="${border}"/>${frame}${drawn.join('')}${inner ? `<path fill="${paper}" fill-rule="evenodd" d="${inner.keep.map(path).join('')}"/><path fill-rule="${inner.rule}" d="${inner.rings.map(path).join('')}"/>` : ''}</g></svg>\n`;
  const routes = forms.flatMap(f => (f.kind === 'scroll' ? [f.line] : f.lines).map(points => ({ id: f.id, parent: f.parent?.id ?? null, kind: f.kind, points })));
  const covered = forms.reduce((a, f) => { let s = 0; f.outline.forEach(([x, y], i, o) => { const [u, v] = o[(i + 1) % o.length]; s += x * v - u * y; }); return a + abs(s) / 2 - (f.eye ? abs(signedArea(f.open ?? f.eye.ring)) : 0); }, 0) / area;
  const scrolls = forms.filter(f => f.kind === 'scroll');
  return { svg, routes, forms, pieces: drawn, frame, plan: { ground, rings, edges, box, area, size, detail, gap, margin, lace }, stats: { scrolls: scrolls.length, leaves: forms.filter(f => f.kind === 'leaf').length, motifs: forms.filter(f => f.kind === 'motif').length, roots: scrolls.filter(f => !f.parent).length, size, detail, covered } };
}

// The shape read first, and then filled. If it comes round to itself as it is turned, as a triangle does, or a star, one part of it
// is composed for all, and they run one into the next about the middle. If it is only the same on both sides of an axis, one half is
// composed and the other is its mirror image. A shape drawn by hand is never quite the same: it is composed on what its parts have
// in common, and what is on each side is then put in its place there, nothing bent, and the gaps filled as they come. With neither, the great scrolls run through the shape as they can.
function composed(input, options) {
  const rings = outerFirst(bitten(readRings(input))), { symmetry = 'any', arms = 0 } = options, given = options.axis !== undefined;
  let spun = options.inner || given || !/^(any|turn)$/.test(symmetry) ? null : turnsOf(rings, { arms });
  // Three parts that are only roughly the same are better drawn each to its own measure than one bent to fit them all.
  const rough = !arms && rings.length === 1 && spun?.turns === 3 && (spun.off > 0.012 || options.loose) && options.bloom !== false;
  if (rough || options.loose) spun = null;
  // So many arms that a shape that turns can't share them out: they spring from its middle as they can, and it is the same on no two sides.
  const bloom = arms > 0 || rough || (options.bloom ?? blooms(rings, spun)), free = !spun && !given && !options.inner && /^(any|turn)$/.test(symmetry);
  // A triangle too uneven to be drawn out of an even one: three arms from the middle of it, each as large as its own corner lets it be.
  const uneven = rough || (free && bloom && !arms && rings.length === 1 && turnsOf(rings, { stretch: 4 })?.turns === 3), loose = free && arms ? turnsOf(rings) : uneven ? {} : null;
  const axis = spun || loose || options.loose || options.inner || !/^(any|mirror)$/.test(symmetry) ? null : given ? options.axis : axisOf(rings);
  if (!axis && !spun) return scrollwork(rings, { ...options, plan: { bloom, arms: uneven ? 3 : arms, middle: loose?.c } });
  const { c, off } = spun ?? axis, breadth = sqrt(rings.reduce((a, r, i) => a + abs(signedArea(r)) * (i ? -1 : 1), 0));
  // From the page it is composed on, where the axis stands upright at 0, or the middle is at 0, 0, to the shape, and back.
  const [ma, mb, mc, md] = spun ? spun.frame : [sin(axis.angle), cos(axis.angle), -cos(axis.angle), sin(axis.angle)], det = ma * md - mb * mc;
  const turn = ([x, y]) => [(md * (x - c[0]) - mb * (y - c[1])) / det, (ma * (y - c[1]) - mc * (x - c[0])) / det], turned = rings.map(r => r.map(turn));
  const ways = spun ? Array.from({ length: spun.turns }, (_, k) => { const a = (2 * PI * k) / spun.turns, co = cos(a), si = sin(a); return { dir: 1, at: (x, y) => [x * co - y * si, x * si + y * co] }; }) : [{ dir: 1, at: (x, y) => [x, y] }, { dir: -1, at: (x, y) => [-x, y] }];
  let even = turned, ease = (x, y) => [x, y];
  if (off > 0.002) {
    const edges = toEdges(turned), near = locator(edges, breadth / 40), within = bands(turned), deep = (x, y) => (within(x, y) ? 1 : -1) * edgeDistance(near(x, y), x, y), step = breadth / 240;
    even = silhouette(turned, () => false, (x, y) => -ways.reduce((a, w) => a + deep(...w.at(x, y)), 0) / ways.length, 0, step, step * 4).filter(r => abs(signedArea(r)) > (breadth * 0.03) ** 2).map(r => thinned([...r, r[0]], step * 0.2).slice(0, -1)).sort((a, b) => abs(signedArea(b)) - abs(signedArea(a)));
    // How far each part of the line has to go to where it was drawn; between, by how near each is.
    // Asked from both sides, so that a corner goes to a corner.
    const soft = (breadth * 0.02) ** 2, evens = toEdges(even), nearer = locator(evens, breadth / 40), pins = [], some = breadth / 45;
    const pin = (from, find, way) => { for (const e of from) for (let i = 0, n = ceil(e.len / some); i < n; i++) {
      const x = e.ax + (e.ux * e.len * i) / n, y = e.ay + (e.uy * e.len * i) / n; let least = Infinity, to = [x, y];
      for (const o of find(x, y)) { const t = clamp((x - o.ax) * o.ux + (y - o.ay) * o.uy, 0, o.len), p = [o.ax + o.ux * t, o.ay + o.uy * t], d = hypot(p[0] - x, p[1] - y); if (d < least) { least = d; to = p; } }
      pins.push(way > 0 ? [x, y, to[0] - x, to[1] - y] : [to[0], to[1], x - to[0], y - to[1]]);
    } };
    pin(evens.filter((e, i, all) => !i || hypot(e.ax - all[i - 1].ax, e.ay - all[i - 1].ay) > 0), near, 1); pin(edges, nearer, -1);
    ease = (x, y) => { let a = 0, b = 0, w = 0; for (const [p, q, u, v] of pins) { const k = 1 / ((p - x) * (p - x) + (q - y) * (q - y) + soft), h = k * k; a += u * h; b += v * h; w += h; } return [x + a / w, y + b / w]; };
  }
  const out = scrollwork(even, { ...options, plan: { ...(spun ? { turns: spun.turns } : { mirror: true }), bloom, arms } }), { size, box: from } = out.plan, unit = size / 2500, full = rings.flat(), least = k => full.reduce((a, p) => min(a, p[k]), Infinity), most = k => full.reduce((a, p) => max(a, p[k]), -Infinity);
  const box = { x0: least(0), y0: least(1), x1: most(0), y1: most(1) }, back = way => ([x, y]) => { const [u, v] = ease(...way.at(x, y)); return [c[0] + ma * u + mb * v, c[1] + mc * u + md * v]; };
  // A path in the half's own units, put where it goes in the whole.
  const laid = (piece, put) => piece.replace(/ d="([^"]*)"/g, (_, d) => ` d="${d.split('z').filter(Boolean).map(ring => {
    const n = ring.match(/-?\d+/g).map(Number), pts = []; let x = 0, y = 0;
    for (let i = 0; i < n.length; i += 2) { x += n[i]; y += n[i + 1]; const [u, v] = put([from.x0 + x * unit, from.y0 + y * unit]); pts.push([round((u - box.x0) / unit), round((v - box.y0) / unit)]); }
    let to = `M${pts[0].join(' ')}l`;
    for (let i = 1; i < pts.length; i++) { const u = pts[i][0] - pts[i - 1][0], v = pts[i][1] - pts[i - 1][1]; if (u || v) to += `${i > 1 && u >= 0 ? ' ' : ''}${u}${v < 0 ? '' : ' '}${v}`; }
    return to + 'z';
  }).join('')}"`);
  const moved = (f, way, put, k) => {
    const { name, kind, alone, axial, lead, arm, twig, eye } = f, g = { kind, r: f.r && f.r * k, way, dir: f.dir * way.dir, alone, axial, lead, arm, twig, eye }, [x, y, u, v] = f.foot, far = size * 0.01, [p, q] = put([x, y]), [a, b] = put([x + u * far, y + v * far]), long = hypot(a - p, b - q) || 1;
    if (name) g.name = name;
    for (const l of ['line', 'outline', 'body', 'stem', 'sliver']) if (f[l]) g[l] = f[l].map(put);
    for (const l of ['lines', 'sides']) if (f[l]) g[l] = f[l].map(p => p.map(put));
    if (f.at) g.at = put(f.at);
    if (!f.eye) g.pure = (f.line ?? f.outline).map(p => way.at(...p));
    g.foot = [p, q, (a - p) / long, (b - q) / long];
    return g;
  };
  let forms = [], pieces = [], frame = '', lace = out.plan.lace;
  const both = new Map(), crooked = off > 0.002 || abs(ma - md) + abs(mb + mc) > 1e-3, puts = new Map(), within = bands(rings), edges = toEdges(rings), near = locator(edges, breadth / 40), { gap, margin, detail } = out.plan, smallest = max(size * STYLES[options.style ?? 'english'].least, detail * 13), boxes = new Map(), own = f => boxes.get(f) ?? boxes.set(f, { box: boxed(f.body), has: bands([f.body]), near: locator(toEdges([thinned([...f.body, f.body[0]], size * 0.002)]).filter(e => e.len > 0), size / 8) }).get(f);
  // Whether a form keeps clear of the line and of those that stand already, but for the one it springs from.
  const clear = (f, off, kin) => {
    if (f.body.some(([x, y]) => !within(x, y) || edgeDistance(near(x, y), x, y) < off)) return false;
    const { box: [a, b, c, d], has } = own(f), far = gap * 0.4;
    return !forms.some(o => { const p = own(o), [e, g, h, l] = p.box, root = kin.has(o); if (root && o === f.parent && !f.lead) return false; if (root && !f.lead) return f.body.some(([x, y]) => hypot(x - f.foot[0], y - f.foot[1]) > size * 0.05 && p.has(x, y)) || o.body.some(([x, y]) => hypot(x - o.foot[0], y - o.foot[1]) > size * 0.05 && has(x, y)); if (root) return f.body.some(([x, y]) => hypot(x - f.foot[0], y - f.foot[1]) > size * 0.14 && p.has(x, y)); // it may lie on its own root by its foot
      return a < h + far && c > e - far && b < l + far && d > g - far && (f.body.some(([x, y]) => x > e - far && x < h + far && y > g - far && y < l + far && (p.has(x, y) || edgeDistance(p.near(x, y), x, y) < far)) || o.body.some(([x, y]) => x > a && x < c && y > b && y < d && has(x, y))); });
  };
  // Where the parts are not quite the same nothing is bent to fit: each form is turned and sized as its place asks, and whatever springs from it goes with it.
  // A great scroll is made as much smaller as it needs, on every side alike. What still has no room is left out, and the gaps are filled afterwards as they come.
  for (const [i, f] of out.forms.entries()) {
    const sides = f.axial ? ways.slice(0, 1) : ways, over = way => { const p = f.parent && both.get(f.parent); return p ? p.find(g => g?.way === way) ?? (f.parent.axial ? p[0] : null) : null; };
    const place = (way, shrink, by, lean = 0) => { // on: turned, sized and moved from where it stands on its own side
      const to = back(way), up = over(way), led = up && puts.get(up);
      if (!crooked || f.eye) return { put: to, k: 1 };
      if (led?.on && !f.lead) return { ...led, put: p => led.on(way.at(...p)) };
      const pts = f.lead ? f.line : f.body, from = pts.map(p => way.at(...p)), foot = f.foot.slice(0, 2), spot = way.at(...foot), t = alike(from, pts.map(to), !f.lead ? (f.kind === 'motif' ? null : [spot, led ? led.put(foot) : to(foot)]) : led ? [spot, led.on ? led.on(spot) : to(foot)] : by === 'foot' ? [spot, to(foot)] : [way.at(...pts.at(-1)), to(pts.at(-1))]), cl = shrink * cos(lean * way.dir), sl = shrink * sin(lean * way.dir), u = t.u * cl - t.v * sl, v = t.v * cl + t.u * sl;
      const on = ([x, y]) => { x -= t.a; y -= t.b; return [t.c + u * x - v * y, t.d + v * x + u * y]; };
      return { on, put: p => on(way.at(...p)), k: hypot(u, v) };
    };
    const one = (way, shrink, by, lean) => { if (f.parent && !over(way)) return null; const p = place(way, shrink, by, lean), g = moved(f, way, p.put, p.k); g.parent = f.parent ? over(way) : null; puts.set(g, p); return g; };
    const fits = g => clear(g, margin * 0.75, new Set([g.parent])), apart = all => !all.some((g, n) => all.some((o, m) => m > n && o.body.some(([x, y]) => own(g).has(x, y) || edgeDistance(own(g).near(x, y), x, y) < gap * 0.4)));
    const tries = f.lead ? [...Array.from({ length: 18 }, (_, k) => [0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15].map(lean => [0.98 ** k, 'foot', lean])).flat(), ...(f.parent ? [] : Array.from({ length: 18 }, (_, k) => [0.98 ** k, 'eye', 0]))] : [[1, 'foot']];
    let done = null;
    if (!crooked) done = sides.map(way => one(way, 1));
    else if (!f.lead) done = sides.map(way => one(way, 1)).reduce((had, g) => [...had, g && (g.eye || ((g.kind !== 'scroll' || g.r > smallest) && clear(g, gap * 0.42, new Set([g.parent, ...forms.filter(o => o.parent && o.parent === g.parent && !o.lead)])))) && apart([...had.filter(Boolean), g]) ? g : null], []);
    else {
      for (const [k, by, lean] of tries) { const all = sides.map(way => one(way, k, by, lean)); if (all.every(g => g && fits(g)) && apart(all)) { done = all; break; } }
      // Too crooked for what is the same on every side: then each part is drawn as suits it, or, where it was asked for, each side is as large as it can be.
      if (!done && (!f.parent || f.arm) && symmetry === 'any' && !given && !arms) return composed(input, { ...options, loose: true });
      if (!done && !f.parent) { done = []; for (const way of sides) { let had = null; for (const [k, by, lean] of tries) { const g = one(way, k, by, lean); if (!g) break; if (fits(g) && apart([...done.filter(Boolean), g])) { had = g; break; } } done.push(had); } }
    }
    both.set(f, done ?? []);
    for (const g of done ?? []) if (g) { g.id = forms.push(g) - 1; pieces.push(laid(out.pieces[i], puts.get(g).put).replace(/(id="|url\(#)([\w-]+)/g, `$1$2-${g.id}`)); }
  }
  if (crooked) {
    const more = scrollwork(rings, { ...options, composed: false, plan: undefined, kept: forms, region: [box.x0, box.y0, box.x1, box.y1], size, detail: out.plan.detail, cache: {}, ...(forms.some(f => f.eye) ? { holes: 'plain' } : {}) }), drawn = new Map(forms.map((f, i) => [f, pieces[i]]));
    forms = more.forms; pieces = forms.map((f, i) => (i < more.had ? drawn.get(f) : more.pieces[i - more.had])); ({ frame } = more); lace = more.plan.lace;
    forms.forEach((f, i) => { f.id = i; });
  } else {
    const put = back(ways[0]); frame = laid(out.frame ?? '', put);
    if (lace) lace = { beds: lace.beds.map(b => ({ ...b, ring: b.ring.map(put) })), plots: lace.plots.map(p => p.map(put)), lines: lace.lines.map(p => p.map(put)) };
  }
  const ink = options.ink ?? '#000', paper = options.paper ?? '#fff', path = r => 'M' + r.map(([x, y]) => `${round((x - box.x0) / unit)} ${round((y - box.y0) / unit)}`).join('L') + 'z', border = rings.map(path).join(''), pad = size * 0.16, across = box.x1 - box.x0 + 2 * pad, down = box.y1 - box.y0 + 2 * pad;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${+across.toPrecision(8)}" height="${+down.toPrecision(8)}" viewBox="${[-pad, -pad, across, down].map(v => round(v / unit)).join(' ')}"><g fill="none" stroke-linejoin="${options.corners === 'sharp' ? 'miter' : 'round'}"><path stroke="${ink}" stroke-width="250" d="${border}"/><path stroke="${paper}" stroke-width="167" d="${border}"/></g><g fill="${ink}"><path fill-rule="evenodd" d="${border}"/>${frame}${pieces.join('')}</g></svg>`;
  const routes = forms.flatMap(f => (f.kind === 'scroll' ? [f.line] : f.lines).map(points => ({ id: f.id, parent: f.parent?.id ?? null, kind: f.kind, points }))), count = kind => forms.filter(f => f.kind === kind).length;
  return { svg, routes, forms, pieces, frame, plan: { ...out.plan, lace, rings, edges: toEdges(rings), box, axis, turns: spun, bloom }, stats: { ...out.stats, scrolls: count('scroll'), leaves: count('leaf'), motifs: count('motif') } };
}

// The same shape with something moved about in it, such as a window dragged across: the scroll is worked out once with
// nothing there, and for each place it is put, only the forms it touches make way, and others grow in their stead, round it.
// So the rest never stirs, and what it has left is as it was. around(ring) → { gone: the ids of forms that made way, forms and
// pieces: what stands there instead, each drawn }.
export function live(input, options = {}) {
  const cache = {}, rings = outerFirst(bitten(readRings(input))), home = scrollwork(rings, { ...options, cache }), { size, detail, margin, gap } = home.plan, boxes = home.forms.map(f => boxed(f.body));
  const rough = forms => forms.map(f => thinned(f.body, size * 0.012)); // for telling quickly what touches what
  const around = ring => {
    const [x0, y0, x1, y1] = boxed(ring), off = margin + gap, near = (b, d) => b[0] < x1 + d && b[2] > x0 - d && b[1] < y1 + d && b[3] > y0 - d, edges = toEdges([ring]), gone = new Set();
    for (const f of home.forms) {
      if (f.parent && f.kind !== 'scroll' && gone.has(f.parent.id)) { gone.add(f.id); continue; }
      if (near(boxes[f.id], off) && (inside([ring], ...f.body[0]) || inside([f.body], ...ring[0]) || f.body.some(p => inside([ring], ...p) || edgeDistance(edges, ...p) < off) || ring.some(p => inside([f.body], ...p)))) gone.add(f.id);
    }
    const kept = home.forms.filter(f => !gone.has(f.id)), region = boxed([[x0, y0], [x1, y1], ...home.forms.filter(f => gone.has(f.id)).flatMap(f => [[boxes[f.id][0], boxes[f.id][1]], [boxes[f.id][2], boxes[f.id][3]]])]);
    const out = scrollwork([...rings, ring], { ...options, size, detail, cache, kept, region });
    const forms = out.forms.slice(kept.length);
    return { gone: [...gone], kept, forms, pieces: out.pieces, outlines: rough(forms), plan: out.plan };
  };
  return { home, outlines: rough(home.forms), around };
}
