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
export function silhouette(rings, filled, distance, away, step) {
  const all = rings.flat(), x0 = all.reduce((a, p) => min(a, p[0]), Infinity) - away - 2 * step, y0 = all.reduce((a, p) => min(a, p[1]), Infinity) - away - 2 * step;
  const wide = ceil((all.reduce((a, p) => max(a, p[0]), -Infinity) + away + 2 * step - x0) / step) + 1, tall = ceil((all.reduce((a, p) => max(a, p[1]), -Infinity) + away + 2 * step - y0) / step) + 1;
  const v = new Float64Array(wide * tall);
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) { const x = x0 + i * step, y = y0 + j * step; v[j * wide + i] = (filled(x, y) ? -distance(x, y) : distance(x, y)) - away || 1e-12; }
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

export const signedArea = ring => ring.reduce((a, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return a + (x - ring[0][0]) * (v - ring[0][1]) - (u - ring[0][0]) * (y - ring[0][1]); }, 0) / 2;
// Inside as SVG fills by itself: wound round at all.
export const wound = (rings, x, y) => {
  let n = 0;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) n += by > ay ? 1 : -1;
  }
  return n !== 0;
};
