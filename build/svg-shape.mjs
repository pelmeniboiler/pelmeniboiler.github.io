// Outlines from an SVG, as rings of points, and the silhouette round a shape some way off: for setting a logo inside a
// panel of scroll.

const { PI, min, max, abs, sin, cos, hypot, sqrt, ceil, atan2 } = Math;

// Every closed outline in path data, curves cut to within off.
export function readPath(d, off = 0.05) {
  const rings = [], bad = why => { throw new Error(`svg-shape: ${why}`); };
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, last = '', ring = null;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const num = () => { skip(); const m = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(d.slice(i, i + 40)); if (!m) bad(`a number was expected in the path, at ${JSON.stringify(d.slice(i, i + 12))}`); i += m[0].length; return +m[0]; };
  const flag = () => { skip(); if (d[i] !== '0' && d[i] !== '1') bad('an arc has a bad flag'); return +d[i++]; };
  const more = () => { skip(); return i < d.length && /[-+.\d]/.test(d[i]); };
  const to = (a, b) => { ring ??= [[x, y]]; ring.push([a, b]); x = a; y = b; };
  const end = () => { if (ring && ring.length > 2) rings.push(ring); ring = null; };
  const cubic = (a, b, c, e, u, v) => {
    const [px, py] = [x, y], n = min(200, ceil(sqrt(hypot(max(abs(px - 2 * a + c), abs(a - 2 * c + u)), max(abs(py - 2 * b + e), abs(b - 2 * e + v))) * 0.75 / off)) + 1);
    for (let k = 1; k <= n; k++) { const t = k / n, s = 1 - t; to(s * s * s * px + 3 * s * s * t * a + 3 * s * t * t * c + t * t * t * u, s * s * s * py + 3 * s * s * t * b + 3 * s * t * t * e + t * t * t * v); }
    cx = c; cy = e;
  };
  const quad = (a, b, u, v) => { const [px, py] = [x, y]; cubic(px + (2 / 3) * (a - px), py + (2 / 3) * (b - py), u + (2 / 3) * (a - u), v + (2 / 3) * (b - v), u, v); cx = a; cy = b; };
  const arc = (rx, ry, tilt, large, sweep, u, v) => {
    if (!rx || !ry || (u === x && v === y)) return to(u, v);
    rx = abs(rx); ry = abs(ry);
    const f = (tilt * PI) / 180, c = cos(f), s = sin(f), dx = (x - u) / 2, dy = (y - v) / 2, p = c * dx + s * dy, q = c * dy - s * dx, over = sqrt((p / rx) ** 2 + (q / ry) ** 2);
    if (over > 1) { rx *= over; ry *= over; }
    const k = sqrt(max(0, (rx * ry) ** 2 / ((rx * q) ** 2 + (ry * p) ** 2) - 1)) * (large === sweep ? -1 : 1), a = (k * rx * q) / ry, b = (-k * ry * p) / rx;
    const mx = c * a - s * b + (x + u) / 2, my = s * a + c * b + (y + v) / 2, from = atan2((q - b) / ry, (p - a) / rx);
    let turn = atan2((-q - b) / ry, (-p - a) / rx) - from;
    if (sweep && turn < 0) turn += 2 * PI; if (!sweep && turn > 0) turn -= 2 * PI;
    const n = min(400, ceil(abs(turn) / (2 * Math.acos(max(0.5, 1 - off / max(rx, ry))))) + 1);
    for (let j = 1; j < n; j++) { const t = from + (turn * j) / n; to(mx + rx * cos(t) * c - ry * sin(t) * s, my + rx * cos(t) * s + ry * sin(t) * c); }
    to(u, v);
  };
  for (skip(); i < d.length; skip()) {
    let op = /[a-z]/i.test(d[i]) ? d[i++] : bad(`the path has ${JSON.stringify(d.slice(i, i + 12))} where a command should be`);
    if (/z/i.test(op)) { end(); x = sx; y = sy; last = 'z'; continue; }
    if (!/[mlhvcsqta]/i.test(op)) bad(`no path command ${op}`);
    do {
      const own = op === op.toLowerCase(), o = own ? x : 0, p = own ? y : 0, kind = op.toLowerCase();
      if (kind === 'm') { end(); x = o + num(); y = p + num(); sx = x; sy = y; op = own ? 'l' : 'L'; }
      else if (kind === 'l') to(o + num(), p + num());
      else if (kind === 'h') to(o + num(), y);
      else if (kind === 'v') to(x, p + num());
      else if (kind === 'c') cubic(o + num(), p + num(), o + num(), p + num(), o + num(), p + num());
      else if (kind === 's') { const on = /[cs]/.test(last); cubic(on ? 2 * x - cx : x, on ? 2 * y - cy : y, o + num(), p + num(), o + num(), p + num()); }
      else if (kind === 'q') quad(o + num(), p + num(), o + num(), p + num());
      else if (kind === 't') { const on = /[qt]/.test(last); quad(on ? 2 * x - cx : x, on ? 2 * y - cy : y, o + num(), p + num()); }
      else arc(num(), num(), num(), flag(), flag(), o + num(), p + num());
      last = kind;
    } while (more());
  }
  end();
  return rings;
}

// The outlines drawn in an SVG file, or path data on its own. Only plain shapes: anything moved, clipped or merely stroked
// has to be made an outline first.
export function readSvg(text) {
  if (!text.includes('<')) return readPath(text);
  const plain = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<(defs|clipPath|mask|symbol)\b[\s\S]*?<\/\1>/g, ''), rings = [];
  if (/\stransform\s*=/.test(plain) || /<(use|text|image)\b/.test(plain)) throw new Error('svg-shape: this SVG has transforms, text, pictures or copies in it; save it with everything turned into plain outlines');
  const box = /viewBox\s*=\s*["']([^"']+)/.exec(plain)?.[1].trim().split(/[\s,]+/).map(Number), off = box ? max(box[2], box[3]) / 8000 : 0.05;
  for (const [, tag, has] of plain.matchAll(/<(path|polygon|rect|circle|ellipse)\b([^>]*)>/g)) {
    if (/fill\s*[=:]\s*["']?\s*none/.test(has)) continue;
    const of = n => Number(new RegExp(`\\s${n}\\s*=\\s*["']([^"']+)`).exec(has)?.[1] ?? 0), str = n => new RegExp(`\\s${n}\\s*=\\s*["']([^"']+)`).exec(has)?.[1] ?? '';
    if (tag === 'path') rings.push(...readPath(str('d'), off));
    else if (tag === 'polygon') rings.push(...readPath(`M${str('points')}z`, off));
    else if (tag === 'rect') { const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(of); rings.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); }
    else { const rx = of('r') || of('rx'), ry = of('r') || of('ry'); rings.push(Array.from({ length: 160 }, (_, i) => [of('cx') + rx * cos((i / 80) * PI), of('cy') + ry * sin((i / 80) * PI)])); }
  }
  if (!rings.length) throw new Error('svg-shape: no filled outline in this SVG');
  return rings;
}

// The line that runs round a shape at a distance, as rings: outer ones and the holes in them. filled(x, y) says what is
// inside the shape, distance(x, y) how far its edge is.
export function silhouette(rings, filled, distance, away, step, room = away) {
  const all = rings.flat(), x0 = all.reduce((a, p) => min(a, p[0]), Infinity) - max(0, room) - 2 * step, y0 = all.reduce((a, p) => min(a, p[1]), Infinity) - max(0, room) - 2 * step;
  const wide = ceil((all.reduce((a, p) => max(a, p[0]), -Infinity) + max(0, room) + 2 * step - x0) / step) + 1, tall = ceil((all.reduce((a, p) => max(a, p[1]), -Infinity) + max(0, room) + 2 * step - y0) / step) + 1;
  const v = new Float64Array(wide * tall);
  const value = (x, y) => (filled(x, y) ? -distance(x, y) : distance(x, y)) - away || 1e-12, T = 8;
  for (let q = 0; q < tall; q += T) for (let p = 0; p < wide; p += T) { // a tile that the line can't come through is all one
    const middle = value(x0 + (p + T / 2) * step, y0 + (q + T / 2) * step), all = abs(middle) > T * step * 1.2;
    for (let j = q; j < min(tall, q + T); j++) for (let i = p; i < min(wide, p + T); i++) v[j * wide + i] = all ? middle : value(x0 + i * step, y0 + j * step);
  }
  // Marching squares: each crossed side of a cell is a point, kept once; each cell joins two, or four in pairs.
  const next = new Map(), at = new Map(), side = (i, j, down) => {
    const k = (j * wide + i) * 2 + down, a = v[j * wide + i], b = down ? v[(j + 1) * wide + i] : v[j * wide + i + 1], t = a / (a - b);
    if (!at.has(k)) at.set(k, [x0 + (i + (down ? 0 : t)) * step, y0 + (j + (down ? t : 0)) * step]);
    return k;
  };
  for (let j = 0; j + 1 < tall; j++) for (let i = 0; i + 1 < wide; i++) {
    const a = v[j * wide + i] < 0, b = v[j * wide + i + 1] < 0, c = v[(j + 1) * wide + i + 1] < 0, d = v[(j + 1) * wide + i] < 0;
    // Going round the cell, in to out and out to in: joined so that the shape is always on the same hand.
    const cross = [[a, b, () => side(i, j, 0)], [b, c, () => side(i + 1, j, 1)], [c, d, () => side(i, j + 1, 0)], [d, a, () => side(i, j, 1)]].filter(([p, q]) => p !== q).map(([p, , f]) => [p, f()]);
    for (let k = 0; k < cross.length; k++) if (cross[k][0]) next.set(cross[k][1], cross[(k + 1) % cross.length][1]);
  }
  const out = [];
  while (next.size) {
    const ring = [];
    for (let k = next.keys().next().value; next.has(k);) { ring.push(at.get(k)); const to = next.get(k); next.delete(k); k = to; }
    if (ring.length > 2) out.push(ring);
  }
  return out;
}

// Corners cut off by the grid, or by a last trace of rounding, put back: a few very short sides, short long together at
// most, between two longer ones, that all turn the same way.
export function cornered(ring, short) {
  const n = ring.length, side = i => { const a = ring[(i + n) % n], b = ring[(i + 1 + n) % n]; return [b[0] - a[0], b[1] - a[1]]; }, turn = ([a, b], [c, d]) => atan2(a * d - b * c, a * c + b * d), gone = new Set(), put = new Map();
  if (n < 5 || !short) return ring;
  for (let i = 0; i < n; i++) {
    const a = side(i - 1);
    if (hypot(...a) <= short || gone.has(i)) continue;
    let long = 0, all = turn(a, side(i)), k = i, same = true;
    while (hypot(...side(k)) <= short && long <= short && k < i + 12) { long += hypot(...side(k)); const t = turn(side(k), side(k + 1)); same &&= t * all > 0; all += t; k++; }
    if (k === i || !same || long > short || abs(all) < 0.5 || abs(all) > 2.6) continue;
    const c = side(k), p = ring[i], q = ring[k % n], f = ((q[0] - p[0]) * c[1] - (q[1] - p[1]) * c[0]) / (a[0] * c[1] - a[1] * c[0]);
    if (!(f > 0) || f * hypot(...a) > short * 3) continue;
    put.set(i, [p[0] + a[0] * f, p[1] + a[1] * f]);
    for (let m = i + 1; m <= k; m++) gone.add(m % n);
  }
  return ring.map((p, i) => put.get(i) ?? p).filter((_, i) => !gone.has(i) || put.has(i));
}

const far = (e, x, y) => { const t = max(0, min(e.len, (x - e.ax) * e.ux + (y - e.ay) * e.uy)), a = x - e.ax - e.ux * t, b = y - e.ay - e.uy * t; return sqrt(a * a + b * b); };
// For any point, the few sides that could be the nearest to it: looked up in blocks, and those in larger blocks, so that a
// shape of thousands of sides costs little more than one of ten. spread keeps those up to so many times as far too.
export function locator(sides, block, spread = 1) {
  const x0 = sides[0].ax, y0 = sides[0].ay, blocks = [new Map(), new Map(), new Map(), new Map()];
  const about = (i, j, size, level) => {
    const k = i * 67108864 + j;
    let near = blocks[level].get(k);
    if (!near) {
      const from = level < 3 ? about(Math.floor(i / 6), Math.floor(j / 6), size * 6, level + 1) : sides, x = x0 + (i + 0.5) * size, y = y0 + (j + 0.5) * size, d = new Float64Array(from.length);
      let least = Infinity;
      for (let n = 0; n < d.length; n++) least = min(least, d[n] = far(from[n], x, y));
      least = (least + size * 0.75) * spread + size * 0.75;
      near = from.filter((_, n) => d[n] <= least);
      blocks[level].set(k, near);
    }
    return near;
  };
  return (x, y) => about(Math.floor((x - x0) / block), Math.floor((y - y0) / block), block, 0);
}

// How far a point is from the edge of a shape, looked up in blocks, with only the sides that can matter in each.
export function reckoner(rings, block, mitre = 0, hand = 1) {
  const all = rings.flatMap(r => {
    const p = r.filter((q, i) => { const o = r[(i + 1) % r.length]; return q[0] !== o[0] || q[1] !== o[1]; });
    const way = p.map((a, i) => { const b = p[(i + 1) % p.length], d = hypot(b[0] - a[0], b[1] - a[1]); return { ax: a[0], ay: a[1], ux: (b[0] - a[0]) / d, uy: (b[1] - a[1]) / d, len: d }; });
    way.forEach((e, i) => { e.next = way[(i + 1) % way.length]; e.juts = (e.ux * e.next.uy - e.uy * e.next.ux) * hand > 0; });
    return way;
  });
  const near = locator(all, block, max(1, mitre));
  return (x, y) => {
    let best = Infinity;
    for (const e of near(x, y)) {
      const d = far(e, x, y), f = e.next, past = (x - f.ax) * e.ux + (y - f.ay) * e.uy, before = (x - f.ax) * f.ux + (y - f.ay) * f.uy;
      // Round a corner that juts out, as far as from the nearer to its two sides drawn on: so a line round it keeps the corner.
      if (mitre && e.juts && past >= 0 && before <= 0) best = min(best, max(hypot(x - f.ax, y - f.ay) / mitre, hand * ((x - f.ax) * e.uy - (y - f.ay) * e.ux), hand * ((x - f.ax) * f.uy - (y - f.ay) * f.ux)));
      else best = min(best, d);
    }
    return best;
  };
}

export const signedArea = ring => ring.reduce((a, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return a + (x - ring[0][0]) * (v - ring[0][1]) - (u - ring[0][0]) * (y - ring[0][1]); }, 0) / 2;
