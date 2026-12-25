// Scroll in and out of other people's programs, to size: outlines read from an SVG or a DXF, and the finished design written as
// an SVG, a DXF or an STL. Everything here is in millimetres once it is read, y down as on a page (a DXF's y is up: it is
// turned over on the way in and back on the way out, so what comes out lies exactly where the file that came in had it).
//
//   const drawing = readDrawing(text)            its outlines: { kind, rings, mm, sure, from, notes, ... }
//   const flat = flatten(design, { ... })        the layers of a design made into plain areas that don't overlap
//   writeSvg, writeDxf, writeStl                 the files
//
// The outline that came in goes out as it was, on a layer of its own: arcs stay arcs, and an SVG's own shapes are copied whole.

import { ClipType, FillRule, EndType, JoinType, PathType, Clipper64, PolyTree64, booleanOp, inflatePaths, simplifyPaths, area } from 'clipper2-ts';
import earcut from 'earcut';
import Delaunator from 'delaunator';
import Constrainautor from '@kninnug/constrainautor';
import { locator, readPath } from './svg-shape.mjs';

const { PI, abs, min, max, hypot, cos, sin, tan, atan2, atan, sqrt, ceil, round, acos } = Math;
const boxOf = rings => rings.flat().reduce((b, [x, y]) => [min(b[0], x), min(b[1], y), max(b[2], x), max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const areaOf = r => r.reduce((a, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return a + (x - r[0][0]) * (v - r[0][1]) - (u - r[0][0]) * (y - r[0][1]); }, 0) / 2;
const bad = why => { throw new Error(why); };

// Pieces of outline whose ends meet, joined into rings. What never closes is left over.
function joined(runs, near) {
  const rings = [], left = [], same = (p, q) => hypot(p[0] - q[0], p[1] - q[1]) <= near, open = [];
  for (const r of runs) (r.length > 3 && same(r[0], r.at(-1)) ? rings : open).push(r);
  while (open.length) {
    let r = open.pop();
    for (let more = true; more && !(r.length > 3 && same(r[0], r.at(-1)));) {
      more = false;
      let best = null, far = near;
      open.forEach((o, i) => { for (const back of [false, true]) { const p = back ? o.at(-1) : o[0], d = hypot(p[0] - r.at(-1)[0], p[1] - r.at(-1)[1]); if (d <= far) { far = d; best = [i, back]; } } });
      if (best) { const [o] = open.splice(best[0], 1); r = [...r, ...(best[1] ? o.slice().reverse() : o).slice(1)]; more = true; }
      else if (!r.turned) { r = r.slice().reverse(); r.turned = more = true; }
    }
    (r.length > 3 && same(r[0], r.at(-1)) ? rings : left).push(r);
  }
  return { rings: rings.map(r => r.slice(0, -1)), left };
}
// The same outline drawn twice, once filled and once for its line, is one.
const once = rings => { const had = []; return rings.filter(r => { const b = boxOf([r]), a = abs(areaOf(r)), wide = max(b[2] - b[0], b[3] - b[1]), off = wide * 1e-4; if (!(a > wide * wide * 1e-8) || had.some(([c, e]) => abs(a - e) < off * wide && c.every((v, i) => abs(v - b[i]) < off))) return false; had.push([b, a]); return true; }); };

// ---- DXF ----

const INSUNITS = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 25.4e-6, 9: 0.0254, 10: 914.4, 13: 0.001, 14: 100 };
export function readDxf(text) {
  if (/^AutoCAD Binary DXF/.test(text)) bad('This is a binary DXF. Save it as a plain (ASCII) DXF.');
  const lines = text.split(/\r\n|\r|\n/), pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([parseInt(lines[i], 10), lines[i + 1].trim()]);
  let section = '', unit = 0, metric = null; const things = [], skipped = {};
  for (let i = 0, at = null; i < pairs.length; i++) {
    const [k, v] = pairs[i];
    if (k === 0) {
      at = null;
      if (v === 'SECTION') { section = pairs[i + 1]?.[1] ?? ''; i++; } else if (v === 'ENDSEC') section = '';
      else if (section === 'ENTITIES') things.push(at = { type: v, codes: [] });
    } else if (section === 'HEADER' && k === 9 && v === '$INSUNITS') unit = +pairs[i + 1]?.[1]; else if (section === 'HEADER' && k === 9 && v === '$MEASUREMENT') metric = +pairs[i + 1]?.[1] === 1;
    else if (at) at.codes.push([k, v]);
  }
  const shapes = [];
  for (let i = 0; i < things.length; i++) {
    const { type, codes } = things[i], n = (k, or = 0) => { const c = codes.find(c => c[0] === k); return c ? +c[1] : or; }, all = k => codes.filter(c => c[0] === k).map(c => +c[1]), over = n(230, 1) < 0, sx = over ? -1 : 1;
    if (n(67)) continue; // on the paper round the drawing, not in it
    if (type === 'LINE') shapes.push({ type: 'line', a: [n(10), n(20)], b: [n(11), n(21)] });
    else if (type === 'CIRCLE') shapes.push({ type: 'circle', c: [n(10) * sx, n(20)], r: n(40) });
    else if (type === 'ARC') shapes.push({ type: 'arc', c: [n(10) * sx, n(20)], r: n(40), from: over ? 180 - n(51) : n(50), to: over ? 180 - n(50) : n(51) });
    else if (type === 'LWPOLYLINE') { const pts = []; for (const [k, v] of codes) { if (k === 10) pts.push([+v * sx, 0, 0]); else if (pts.length && k === 20) pts.at(-1)[1] = +v; else if (pts.length && k === 42) pts.at(-1)[2] = +v * sx; } shapes.push({ type: 'poly', pts, shut: !!(n(70) & 1) }); }
    else if (type === 'POLYLINE') {
      const pts = []; if (n(70) & 80) { skipped['3D mesh'] = 1; continue; }
      while (things[i + 1]?.type === 'VERTEX') { const c = things[++i].codes, m = (k, or = 0) => +(c.find(q => q[0] === k)?.[1] ?? or); if (!(m(70) & 16)) pts.push([m(10) * sx, m(20), m(42) * sx]); }
      shapes.push({ type: 'poly', pts, shut: !!(n(70) & 1) });
    } else if (type === 'ELLIPSE') shapes.push({ type: 'ellipse', c: [n(10), n(20)], long: [n(11), n(21)], k: n(40, 1) * (over ? -1 : 1), from: n(41), to: n(42, 2 * PI) });
    else if (type === 'SPLINE') { const xs = all(10), ys = all(20); shapes.push({ type: 'spline', degree: n(71, 3), knots: all(40), weights: all(41), pts: xs.map((x, j) => [x, ys[j]]), fit: all(11).map((x, j) => [x, all(21)[j]]) }); }
    else if (!['VERTEX', 'SEQEND', 'POINT', 'VIEWPORT'].includes(type)) skipped[type] = (skipped[type] ?? 0) + 1;
  }
  if (!shapes.length) bad(skipped.INSERT ? 'The drawing is in blocks. Explode them, then save it again.' : 'There are no lines or curves in this DXF.');
  const rough = boxOf(shapes.map(s => run(s, 0.3))), wide = max(rough[2] - rough[0], rough[3] - rough[1]), { rings, left } = joined(shapes.map(s => run(s, wide / 40000)).filter(r => r.length > 1), wide * 2e-5), notes = [];
  const loose = left.length ? joined([...left], wide * 2e-3) : { rings: [], left: [] }; // drawn a little carelessly
  if (loose.rings.length) notes.push('Some ends did not quite meet, and were taken to.');
  if (loose.left.length) notes.push(`${loose.left.length} open line${loose.left.length > 1 ? 's' : ''} left out of the fill.`);
  if (Object.keys(skipped).length) notes.push(`Not read: ${Object.entries(skipped).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')}.`);
  if (shapes.some(s => s.type === 'spline' || s.type === 'ellipse')) notes.push('Its splines and ellipses go back out as fine lines, true to a thousandth of a millimeter.');
  const whole = once([...rings, ...loose.rings]);
  if (!whole.length) bad('No line in this DXF closes to make a shape.');
  const mm = INSUNITS[unit] ?? (metric === false ? 25.4 : 1), put = ([x, y]) => [x * mm, -y * mm];
  return { kind: 'dxf', mm, sure: !!INSUNITS[unit], notes, shapes, rings: whole.map(r => r.map(put)) };
}
// One DXF shape as a run of points, no further than off from the true curve; closed ones end where they began.
function run(s, off) {
  const turn = (c, r, a, b) => { const n = max(2, ceil(abs(b - a) / (2 * acos(max(0.5, 1 - off / max(r, 1e-12)))))); return Array.from({ length: n + 1 }, (_, i) => { const t = a + ((b - a) * i) / n; return [c[0] + r * cos(t), c[1] + r * sin(t)]; }); }, D = PI / 180;
  if (s.type === 'line') return [s.a, s.b];
  if (s.type === 'circle') { const p = turn(s.c, s.r, 0, 2 * PI); p[p.length - 1] = p[0]; return p; }
  if (s.type === 'arc') { let to = s.to; while (to <= s.from) to += 360; while (to > s.from + 360) to -= 360; return turn(s.c, s.r, s.from * D, to * D); }
  if (s.type === 'poly') {
    const out = [], n = s.pts.length;
    s.pts.forEach(([x, y, bulge], i) => {
      const q = s.pts[(i + 1) % n]; out.push([x, y]);
      if (!bulge || (i === n - 1 && !s.shut)) return;
      const d = hypot(q[0] - x, q[1] - y), a = 4 * atan(bulge), r = d / (2 * sin(a / 2)), h = r * cos(a / 2), c = [(x + q[0]) / 2 - ((q[1] - y) / d) * h, (y + q[1]) / 2 + ((q[0] - x) / d) * h], from = atan2(y - c[1], x - c[0]);
      if (d) out.push(...turn(c, abs(r), from, from + a).slice(1, -1));
    });
    if (s.shut && n) out.push(out[0]);
    return out;
  }
  if (s.type === 'ellipse') {
    let { from, to } = s; while (to <= from) to += 2 * PI; const [u, v] = s.long, r = hypot(u, v), n = max(8, ceil((to - from) / (2 * acos(max(0.5, 1 - off / r)))));
    const p = Array.from({ length: n + 1 }, (_, i) => { const t = from + ((to - from) * i) / n; return [s.c[0] + u * cos(t) - v * s.k * sin(t), s.c[1] + v * cos(t) + u * s.k * sin(t)]; });
    if (to - from > 2 * PI - 1e-6) p[p.length - 1] = p[0];
    return p;
  }
  const { degree: p, knots: k, pts } = s, w = s.weights.length === pts.length ? s.weights : pts.map(() => 1);
  if (!pts.length || k.length < pts.length + p + 1) return s.fit;
  const at = t => { // de Boor
    let i = p; while (i < pts.length - 1 && t >= k[i + 1]) i++;
    const d = Array.from({ length: p + 1 }, (_, j) => { const q = i - p + j; return [pts[q][0] * w[q], pts[q][1] * w[q], w[q]]; });
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) { const a = k[i - p + j], b = k[i + 1 + j - r], f = b > a ? (t - a) / (b - a) : 0; d[j] = d[j].map((v, o) => (1 - f) * d[j - 1][o] + f * v); }
    return [d[p][0] / d[p][2], d[p][1] / d[p][2]];
  }, out = [];
  const split = (a, pa, b, pb, deep) => { const m = (a + b) / 2, pm = at(m), l = hypot(pb[0] - pa[0], pb[1] - pa[1]), e = l ? abs((pb[0] - pa[0]) * (pm[1] - pa[1]) - (pb[1] - pa[1]) * (pm[0] - pa[0])) / l : hypot(pm[0] - pa[0], pm[1] - pa[1]); if (deep < 3 || (e > off * 0.7 && deep < 14)) { split(a, pa, m, pm, deep + 1); split(m, pm, b, pb, deep + 1); } else out.push(pb); };
  const spans = [...new Set(k.slice(p, pts.length + 1))]; out.push(at(spans[0]));
  for (let i = 0; i + 1 < spans.length; i++) { const e = spans[i + 1] - (i + 2 === spans.length ? (spans[i + 1] - spans[i]) * 1e-9 : 0); split(spans[i], at(spans[i]), e, at(e), 0); }
  return out;
}

// ---- SVG ----

const LENGTHS = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };
const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
function matrix(text) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, name, list] of (text ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = list.trim().split(/[\s,]+/).map(Number), t = (v[0] * PI) / 180;
    if (name === 'matrix') m = times(m, v);
    else if (name === 'translate') m = times(m, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    else if (name === 'scale') m = times(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (name === 'rotate') { const [, x = 0, y = 0] = v; m = times(times(times(m, [1, 0, 0, 1, x, y]), [cos(t), sin(t), -sin(t), cos(t), 0, 0]), [1, 0, 0, 1, -x, -y]); }
    else if (name === 'skewX') m = times(m, [1, 0, tan(t), 1, 0, 0]); else if (name === 'skewY') m = times(m, [1, tan(t), 0, 1, 0, 0]);
  }
  return m;
}
export function readSvgFile(text) {
  const plain = text.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^[>]*(\[[\s\S]*?\])?\s*>/g, ''), stack = [{ m: [1, 0, 0, 1, 0, 0], hide: false }], runs = [], copies = [], skipped = {}, notes = [];
  let root = null, off = 0.01;
  for (const [, shut, name, body, alone] of plain.matchAll(/<(\/?)([\w:.-]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)) {
    if (shut) { if (stack.length > 1) stack.pop(); continue; }
    const has = Object.fromEntries([...body.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, k, a, b]) => [k, a ?? b])), tag = name.replace(/^svg:/, ''), up = stack.at(-1), n = (k, or = 0) => { const v = parseFloat(has[k]); return Number.isFinite(v) ? v : or; };
    const hide = up.hide || /^(defs|clipPath|mask|symbol|pattern|marker|metadata|style)$/.test(tag) || /display\s*:\s*none/.test(has.style ?? '') || has.display === 'none';
    let { m } = up; if (has.transform) m = times(m, matrix(has.transform));
    if (tag === 'svg' && !root) {
      root = has; const box = has.viewBox?.trim().split(/[\s,]+/).map(Number), len = v => { const q = /^\s*([\d.eE+-]+)\s*(mm|cm|in|pt|pc|px|)\s*$/.exec(v ?? ''); return q && +q[1] > 0 ? [+q[1] * LENGTHS[q[2]], !/^(px|)$/.test(q[2])] : null; }, w = len(has.width), h = len(has.height);
      root.box = box?.length === 4 && box[2] > 0 ? box : null;
      // Shown whole and unstretched, as a viewer does.
      const both = root.box && w && h ? min(w[0] / box[2], h[0] / box[3]) : root.box && (w || h) ? (w ? w[0] / box[2] : h[0] / box[3]) : 25.4 / 96;
      root.mm = both; root.sure = !!(w ?? h)?.[1]; off = root.box ? max(box[2], box[3]) / 40000 : 0.01;
    }
    let ds = null;
    if (!hide && tag === 'path') ds = has.d;
    else if (!hide && (tag === 'polygon' || tag === 'polyline')) ds = has.points && `M${has.points}${tag === 'polygon' ? 'z' : ''}`;
    else if (!hide && tag === 'line') ds = `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    else if (!hide && tag === 'rect') { const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(k => n(k)), rx = min(w / 2, n('rx', n('ry'))), ry = min(h / 2, n('ry', n('rx'))); ds = rx && ry ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}z` : `M${x} ${y}h${w}v${h}h${-w}z`; }
    else if (!hide && (tag === 'circle' || tag === 'ellipse')) { const rx = n('r') || n('rx'), ry = n('r') || n('ry'), x = n('cx'), y = n('cy'); if (rx && ry) ds = `M${x - rx} ${y}A${rx} ${ry} 0 0 1 ${x + rx} ${y}A${rx} ${ry} 0 0 1 ${x - rx} ${y}z`; }
    else if (!hide && /^(use|text|image)$/.test(tag)) skipped[tag] = (skipped[tag] ?? 0) + 1;
    if (ds) {
      const k = sqrt(abs(m[0] * m[3] - m[1] * m[2])) || 1; copies.push({ d: ds, m });
      for (const part of parts(ds)) { const r = part.d && readRun(part.d, off / k); if (r?.length > 1) { const q = r.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]); if (part.shut) q.push(q[0]); runs.push(q); } }
    }
    if (!alone && !/^(path|polygon|polyline|line|rect|circle|ellipse|image|use)$/.test(tag)) stack.push({ m, hide }); else if (!alone) stack.push({ m, hide: true });
  }
  if (!root) bad('This is not an SVG.');
  if (!runs.length) bad(skipped.text ? 'There is only text in this SVG. Turn it into outlines (paths) first.' : 'There are no outlines in this SVG.');
  const b = boxOf(runs), wide = max(b[2] - b[0], b[3] - b[1]), { rings, left } = joined(runs, wide * 2e-5), whole = once(rings);
  // A filled path that was never closed is closed by whatever fills it.
  if (!whole.length) whole.push(...once(left.filter(r => r.length > 2)));
  else if (left.length) notes.push(`${left.length} open line${left.length > 1 ? 's' : ''} left out of the fill.`);
  if (!whole.length) bad('No line in this SVG closes to make a shape.');
  if (Object.keys(skipped).length) notes.push(`Not read: ${Object.entries(skipped).map(([k, v]) => `${v} ${{ use: 'copy (use)', text: 'text', image: 'picture' }[k]}`).join(', ')}.`);
  return { kind: 'svg', mm: root.mm, sure: root.sure, notes, copies, page: root.box, rings: whole.map(r => r.map(([x, y]) => [x * root.mm, y * root.mm])) };
}
// Path data cut at each move, every part standing alone; and one part as a run of points, closed or not.
function parts(d) {
  const out = [], bits = d.match(/[a-zA-Z][^a-zA-Z]*(?:[eE][-+]?\d[^a-zA-Z]*)*/g) ?? [];
  let x = 0, y = 0, sx = 0, sy = 0, now = null;
  const end = shut => { if (now) out.push({ d: now, shut }); now = null; };
  for (const bit of bits) {
    const op = bit[0], own = op === op.toLowerCase(), v = (bit.slice(1).match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
    if (/m/i.test(op)) { end(false); x = own ? x + v[0] : v[0]; y = own ? y + v[1] : v[1]; sx = x; sy = y; now = `M${x} ${y}`; if (v.length > 2) { now += (own ? 'l' : 'L') + v.slice(2).join(' '); for (let i = 2; i < v.length; i += 2) { x = own ? x + v[i] : v[i]; y = own ? y + v[i + 1] : v[i + 1]; } } continue; }
    if (/z/i.test(op)) { end(true); x = sx; y = sy; continue; }
    now ??= `M${x} ${y}`; now += bit;
    if (/h/i.test(op)) for (const n of v) x = own ? x + n : n; else if (/v/i.test(op)) for (const n of v) y = own ? y + n : n;
    else if (/a/i.test(op)) { const nums = arcs(bit.slice(1)); for (const [u, w] of nums) { x = own ? x + u : u; y = own ? y + w : w; } }
    else { const step = { l: 2, t: 2, q: 4, s: 4, c: 6 }[op.toLowerCase()]; for (let i = step - 2; i < v.length; i += step) { x = own ? x + v[i] : v[i]; y = own ? y + v[i + 1] : v[i + 1]; } }
  }
  end(false);
  return out;
}
const arcs = s => [...s.matchAll(/([-+]?[\d.]+(?:[eE][-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:[eE][-+]?\d+)?)[\s,]+([-+]?[\d.]+(?:[eE][-+]?\d+)?)[\s,]+([01])[\s,]*([01])[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g)].map(m => [+m[6], +m[7]]);
function readRun(d, off) { // a line of two points is no ring to readPath: one more is put on, and taken off
  const r = readPath(`${d}l0 0l0 0`, off)[0];
  return r?.filter((p, i) => !i || p[0] !== r[i - 1][0] || p[1] !== r[i - 1][1]);
}

export const readDrawing = text => (/<(\w+:)?svg[\s>]/i.test(text.slice(0, 20000)) ? readSvgFile(text) : /^\s*(999\s[\s\S]*?)?0\s*\r?\n\s*SECTION/.test(text.slice(0, 5000)) || /^AutoCAD Binary/.test(text) ? readDxf(text) : bad('Only an SVG or a DXF can be opened.'));

// ---- The design, flat ----

// What is painted over what, worked out: areas that don't overlap. In millimetres, by put, which takes the design's points there.
//   ground    the dark behind everything      shading   the cuts in the scrolls and leaves
//   scroll    the outer edge of every form    border    what is light in a border
//   tool      nothing dark comes out narrower than this
export function flatten(design, { put = p => p, tool = 0 } = {}) {
  const { plan, pieces, frame, routes } = design, unit = plan.size / 2500, S = 8, b = boxOf(plan.rings), [o, q] = [put([b[0], b[1]]), put([b[0] + unit, b[1]])], mm = hypot(q[0] - o[0], q[1] - o[1]) / S; // millimetres in one of its whole numbers
  const { Union: OR, Difference: NOT, Intersection: AND } = ClipType, WIND = FillRule.NonZero, ODD = FillRule.EvenOdd;
  const fine = max(0.5, min(0.004, tool ? tool / 40 : 0.004) / mm); // what no tool can tell
  const does = (how, a, c = [], fill = WIND) => (a.length ? booleanOp(how, a, c, fill) : how === OR && c.length ? booleanOp(OR, c, [], fill) : []);
  const grown = (paths, by, end = EndType.Polygon) => (paths.length ? inflatePaths(tool ? simplifyPaths(paths, fine) : paths, by, JoinType.Round, end, 2, max(1, fine)) : []);
  const toPaths = d => readPath(d, 1).map(r => r.map(([x, y]) => ({ x: round(x * S), y: round(y * S) }))), box = ps => { let v = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of ps) for (const { x, y } of p) { if (x < v[0]) v[0] = x; if (y < v[1]) v[1] = y; if (x > v[2]) v[2] = x; if (y > v[3]) v[3] = y; } return v; }, meet = (a, c) => a[0] <= c[2] && c[0] <= a[2] && a[1] <= c[3] && c[1] <= a[3];
  const region = does(OR, plan.rings.map(r => r.map(([x, y]) => ({ x: round(((x - b[0]) / unit) * S), y: round(((y - b[1]) / unit) * S) }))), [], ODD);
  // One piece's marks, in the order they are laid down: what it covers, and what stays dark on it.
  const painted = text => {
    const clips = new Map(), inside = []; let light = [], dark = [], open = null;
    for (const [, shut, tag, has, alone] of text.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
      const of = k => new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(has)?.[1];
      if (tag === 'clipPath') { open = shut ? null : of('id'); continue; }
      if (tag === 'g') { if (shut) inside.pop(); else inside.push(clips.get(/#([^)]+)/.exec(of('clip-path') ?? '')?.[1])); continue; }
      if (tag !== 'path') continue;
      let p = toPaths(of('d') ?? '');
      if (open) { clips.set(open, does(OR, p, [], of('clip-rule') === 'evenodd' ? ODD : WIND)); continue; }
      const line = +(of('stroke-width') ?? 0), pale = (line ? of('stroke') : of('fill')) === '#fff';
      p = line ? grown(p, (line * S) / 2, EndType.Joined) : does(OR, p, [], of('fill-rule') === 'evenodd' ? ODD : WIND);
      for (const c of [...inside, clips.get(/#([^)]+)/.exec(of('clip-path') ?? '')?.[1])]) if (c) p = does(AND, p, c);
      if (!p.length) continue;
      if (pale) { light = does(OR, light, p); dark = does(NOT, dark, p); } else dark = does(OR, dark, p);
    }
    return { light, dark };
  };
  const all = pieces.map(painted).map(p => ({ ...p, over: box(p.light), under: box(p.dark) })), under = painted(frame || '');
  const scroll = does(AND, does(OR, all.flatMap(p => p.light)), region), dark = all.flatMap((p, i) => { const above = all.slice(i + 1).filter(o => meet(o.over, p.under)).flatMap(o => o.light); return above.length ? does(NOT, p.dark, above) : p.dark; });
  let shading = does(AND, does(OR, dark), scroll), border = does(NOT, does(AND, does(NOT, under.light, under.dark), region), [...scroll, ...dark]), ground = does(NOT, does(NOT, region, scroll), border);
  // A cut can be no finer than what cuts it. A line that is, is cut once along, as wide as the tool; what is too short even for that is left.
  const half = tool / mm / 2, broad = p => (half > 0.5 ? grown(grown(p, -half), half) : p);
  if (half > 0.5) {
    const every = does(OR, simplifyPaths([...ground, ...shading], fine)), wide = broad(every), thin = does(NOT, every, wide).flatMap(p => {
      const long = p.reduce((a, q, i) => { const o = p[(i + 1) % p.length]; return a + hypot(o.x - q.x, o.y - q.y); }, 0) / 2, w = abs(area(p)) / long;
      return area(p) > 0 && long > half * 6 && w < half * 2 ? grown([p], half - w / 2) : [];
    });
    const cut = does(AND, does(OR, wide, broad(does(OR, thin))), region); shading = does(AND, cut, scroll); ground = does(NOT, cut, scroll); border = does(NOT, border, cut);
  }
  const out = ps => ps.filter(p => p.length > 2 && abs(area(p)) * mm * mm > 1e-4).map(p => p.map(({ x, y }) => put([b[0] + (x / S) * unit, b[1] + (y / S) * unit])));
  return { region: out(region), scroll: out(scroll), shading: out(shading), border: out(border), ground: out(ground), centers: (routes ?? []).map(r => r.points.map(put)), raw: { region, dark: does(OR, ground, shading), mm, S, unit, b, put, does, grown, NOT, AND, OR } };
}

// ---- Out ----

const n4 = v => String(+v.toFixed(4)), LAYERS = [['ground', 'Background', 8], ['shading', 'Shading', 1], ['scroll', 'Scroll edges', 5], ['border', 'Border', 3], ['centers', 'Center lines', 4]];
// from: a drawing that was read, whose outline goes back as it came. Without one the outline is the rings, in millimetres.
// more: outlines added to those of the file.
export function writeSvg(flat, { from, rings, more = [] }) {
  // In the units and on the page of the SVG that came in, if one did.
  const own = from?.kind === 'svg', k = own ? from.mm : 1, all = boxOf(rings), pad = max(all[2] - all[0], all[3] - all[1]) * 0.02;
  const view = own && from.page ? from.page : [(all[0] - pad) / k, (all[1] - pad) / k, (all[2] - all[0] + 2 * pad) / k, (all[3] - all[1] + 2 * pad) / k], hair = n4(max(all[2] - all[0], all[3] - all[1]) / 800 / k), s = k === 1 ? n4 : v => String(+(v / k).toFixed(5));
  const d = (rs, z = 'z') => rs.map(r => 'M' + r.map(p => p.map(s).join(' ')).join('L') + z).join(''), layer = (id, name, body, more = '') => `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${name}"${more}>${body}</g>\n`;
  const outline = own ? from.copies.map(c => `<path vector-effect="non-scaling-stroke" d="${c.d.replace(/[<>&"]/g, '')}"${c.m.some((v, i) => v !== [1, 0, 0, 1, 0, 0][i]) ? ` transform="matrix(${c.m.join(' ')})"` : ''}/>`).join('') : from?.kind === 'dxf' ? from.shapes.map(q => `<path d="${asPath(q, from.mm)}"/>`).join('') : `<path d="${d(rings)}"/>`, extra = from && more.length ? `<path d="${d(more)}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${n4(view[2] * k)}mm" height="${n4(view[3] * k)}mm" viewBox="${view.map(s === n4 ? n4 : v => String(+v.toFixed(5))).join(' ')}">\n`
    + layer('background', 'Background', `<path fill="#000" fill-rule="evenodd" d="${d(flat.ground)}"/>`) + layer('shading', 'Shading', `<path fill="#000" fill-rule="evenodd" d="${d(flat.shading)}"/>`)
    + layer('scroll-edges', 'Scroll edges', `<path fill="none" stroke="#000" stroke-width="${hair}" d="${d(flat.scroll)}"/>`, ' style="display:none"') + layer('border', 'Border', `<path fill="none" stroke="#000" stroke-width="${hair}" d="${d(flat.border)}"/>`, ' style="display:none"')
    + layer('center-lines', 'Center lines', `<path fill="none" stroke="#000" stroke-width="${hair}" stroke-linecap="round" d="${d(flat.centers, '')}"/>`, ' style="display:none"')
    + layer('outline', 'Outline', outline + extra, ` fill="none" stroke="#000" stroke-width="${hair}"`) + '</svg>\n';
}
const asPath = (q, mm) => { // a DXF shape, its arcs still arcs
  const p = ([x, y]) => `${+(x * mm).toFixed(6)} ${+(-y * mm).toFixed(6)}`, r = v => +(v * mm).toFixed(6), on = a => [q.c[0] + q.r * cos((a * PI) / 180), q.c[1] + q.r * sin((a * PI) / 180)];
  if (q.type === 'circle') return `M${p([q.c[0] - q.r, q.c[1]])}A${r(q.r)} ${r(q.r)} 0 0 1 ${p([q.c[0] + q.r, q.c[1]])}A${r(q.r)} ${r(q.r)} 0 0 1 ${p([q.c[0] - q.r, q.c[1]])}z`;
  if (q.type === 'arc') return `M${p(on(q.from))}A${r(q.r)} ${r(q.r)} 0 ${(((q.to - q.from) % 360) + 360) % 360 > 180 ? 1 : 0} 0 ${p(on(q.to))}`;
  if (q.type === 'poly') return q.pts.map((a, i) => { if (!i) return `M${p(a)}`; return seg(q.pts[i - 1], a); }).join('') + (q.shut ? seg(q.pts.at(-1), q.pts[0]) + 'z' : '');
  return 'M' + run(q, 0.001 / mm).map(p).join('L');
  function seg(a, b) { if (!a[2]) return `L${p(b)}`; const R = r((hypot(b[0] - a[0], b[1] - a[1]) * (1 + a[2] ** 2)) / (4 * abs(a[2]))); return `A${R} ${R} 0 ${abs(a[2]) > 1 ? 1 : 0} ${a[2] > 0 ? 0 : 1} ${p(b)}`; }
};

// The oldest kind there is, which everything reads. In inches if asked.
export function writeDxf(flat, { from, rings, more = [], inches = false }) {
  const k = inches ? 1 / 25.4 : 1, out = [], w = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(a[i], typeof a[i + 1] === 'number' && a[i] >= 10 && a[i] < 60 ? String(+a[i + 1].toFixed(6)) : a[i + 1]); };
  const poly = (layer, pts, shut) => { w(0, 'POLYLINE', 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, shut ? 1 : 0); for (const [x, y, bulge] of pts) { w(0, 'VERTEX', 8, layer, 10, x, 20, y, 30, 0); if (bulge) w(42, bulge); } w(0, 'SEQEND', 8, layer); }, up = ([x, y]) => [x * k, -y * k];
  const all = boxOf(rings), names = ['OUTLINE', 'BACKGROUND', 'SHADING', 'SCROLL', 'BORDER', 'CENTER'];
  w(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, inches ? 1 : 4, 9, '$EXTMIN', 10, all[0] * k, 20, -all[3] * k, 30, 0, 9, '$EXTMAX', 10, all[2] * k, 20, -all[1] * k, 30, 0, 0, 'ENDSEC');
  w(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0, 0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, names.length); names.forEach((n, i) => w(0, 'LAYER', 2, n, 70, 0, 62, [7, 8, 1, 5, 3, 4][i], 6, 'CONTINUOUS')); w(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  if (from?.kind === 'dxf') {
    const j = from.mm * k, t = p => [p[0] * j, p[1] * j];
    for (const q of from.shapes) {
      if (q.type === 'line') w(0, 'LINE', 8, 'OUTLINE', 10, q.a[0] * j, 20, q.a[1] * j, 30, 0, 11, q.b[0] * j, 21, q.b[1] * j, 31, 0);
      else if (q.type === 'circle') w(0, 'CIRCLE', 8, 'OUTLINE', 10, q.c[0] * j, 20, q.c[1] * j, 30, 0, 40, q.r * j);
      else if (q.type === 'arc') w(0, 'ARC', 8, 'OUTLINE', 10, q.c[0] * j, 20, q.c[1] * j, 30, 0, 40, q.r * j, 50, q.from, 51, q.to);
      else if (q.type === 'poly') poly('OUTLINE', q.pts.map(p => [...t(p), p[2]]), q.shut);
      else { const r = run(q, 0.001 / from.mm), shut = hypot(r[0][0] - r.at(-1)[0], r[0][1] - r.at(-1)[1]) < 1e-9; poly('OUTLINE', (shut ? r.slice(0, -1) : r).map(t), shut); }
    }
  }
  for (const r of from?.kind === 'dxf' ? more : rings) poly('OUTLINE', r.map(up), true);
  for (const [key, layer] of [['ground', 'BACKGROUND'], ['shading', 'SHADING'], ['scroll', 'SCROLL'], ['border', 'BORDER']]) for (const r of flat[key]) poly(layer, r.map(up), true);
  for (const r of flat.centers) if (r.length > 1) poly('CENTER', r.map(up), false);
  w(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// A plate for a printer or a model, cut as an engraver would: the dark goes down from its edges at a slope, so that a line too
// narrow to reach the bottom is a shallower groove, and nothing fine is lost. thick is the whole plate, deep how far down the
// pattern goes, edge how wide its slopes are, rim what stands round the outside; round: true turns every edge and swells the
// leaves a little, false cuts them flat, as a chamfer; sunk: true cuts the light in place of the dark. All one closed skin.
export function reliefOf(flat, { thick = 3, deep = 0.8, edge = 0.4, rim = 0, round: soft = true, sunk = false } = {}) {
  if (!(thick > deep && deep > 0)) bad('The plate has to be thicker than the pattern is deep.');
  if (!(edge > 0)) bad('The edges need some width.');
  const { region, dark, mm, S, unit, b, put, does, grown, NOT, AND, OR } = flat.raw, xy = p => put([b[0] + (p.x / S) * unit, b[1] + (p.y / S) * unit]), key = p => `${p.x},${p.y}`;
  const lip = min(edge, thick / 3), whole = does(OR, simplifyPaths(region, 0.004 / mm)).filter(q => abs(area(q)) * mm * mm > 0.05), bed = grown(whole, -max(rim, lip * 1.4) / mm), pit = does(OR, simplifyPaths(does(AND, sunk ? does(NOT, bed, dark) : dark, bed), 0.004 / mm)).filter(q => abs(area(q)) * mm * mm > 0.002);
  // How far down the skin is, so far into the dark (less than nothing: into the light), and so far in from the outline.
  const swell = max(1.2, edge * 3), belly = soft ? 0.22 : 0, lead = 0.35;
  const down = (into, off) => {
    const t = max(0, min(1, soft ? (into / edge + lead) / (1 + lead) : into / edge)), low = soft ? t * t * (3 - 2 * t) : t, dome = belly * (1 - max(0, min(1, -into / swell))) ** 2;
    const k = max(0, 1 - off / lip), turn = k && (soft ? 1 - sqrt(max(0, 1 - k * k)) : k);
    return min(thick * 0.9, deep * (dome + (1 - belly) * low) + turn * lip);
  };
  // Points where the slope changes: lines at so many distances from every edge, the outline first.
  const under = triangles(whole), pts = [], had = new Map(), at = p => { const k = key(p); let i = had.get(k); if (i === undefined) { had.set(k, i = pts.length); pts.push(p); } return i; }, lines = [];
  const rail = under.edges.map(([p, q]) => [at(p), at(q)]), sides = rings => rings.flatMap(r => r.map((p, i) => { const q = r[(i + 1) % r.length], d = hypot(q.x - p.x, q.y - p.y); return { ax: p.x, ay: p.y, ux: (q.x - p.x) / d, uy: (q.y - p.y) / d, len: d }; })).filter(e => e.len > 0);
  const far = (find, { x, y }) => { let least = Infinity; for (const e of find(x, y)) { const t = max(0, min(e.len, (x - e.ax) * e.ux + (y - e.ay) * e.uy)); least = min(least, hypot(x - e.ax - e.ux * t, y - e.ay - e.uy * t)); } return least * mm; };
  const shore = locator(sides(whole), 2 / mm), cliff = pit.length ? locator(sides(pit), 1 / mm) : null, known = pts.map(() => null);
  const lay = (rings, into) => { for (const r of rings) { const mine = r.map(p => { if (!had.has(key(p)) && far(shore, p) < 3 * mm) return -1; const i = at(p); if (i === known.length) known.push(into); return i; }); mine.forEach((i, n) => { const j = mine[(n + 1) % mine.length]; if (i >= 0 && j >= 0 && i !== j) lines.push([i, j]); }); } };
  const sloped = k => simplifyPaths(grown(pit, (-k * edge) / mm), 0.005 / mm);
  lay(pit, 0);
  for (const k of soft ? [0.07, 0.15, 0.3, 0.45, 0.65, 0.85, 1, -0.15, -0.35] : [0.06, 0.13, 0.25, 0.4, 0.6, 0.8, 1]) lay(k < 0 ? does(AND, sloped(k), bed) : sloped(k), k * edge);
  if (soft) for (const k of [0.3, 0.6, 1]) lay(does(AND, grown(simplifyPaths(pit, 0.015 / mm), (k * swell) / mm), bed).map(r => simplifyPaths([r], 0.01 / mm)[0]), -k * swell); // so gentle that it needs few points
  for (const k of soft ? [0.08, 0.25, 0.5, 0.75, 1] : [1]) lay(grown(whole, (-k * lip) / mm), null);
  // All of them joined into one net, the outline's sides and as many of the lines as can be kept as they are.
  const [x0, y0, x1, y1] = boxOf(whole.map(r => r.map(p => [p.x, p.y]))), pad = (x1 - x0 + y1 - y0) / 4, n = pts.length, net = new Delaunator(Float64Array.from([...pts.flatMap(p => [p.x, p.y]), x0 - pad, y0 - pad, x1 + pad, y0 - pad, x1 + pad, y1 + pad, x0 - pad, y1 + pad])), hold = new Constrainautor(net);
  // It looks through a whole list of flags after every line; only those that are up are kept here, which is many times faster.
  const up = new Set(); hold.flips = { add: e => up.add(e), delete: e => up.delete(e), has: e => up.has(e), set: (e, v) => { if (v) up.add(e); else up.delete(e); return v; }, forEach: f => up.forEach(e => f(e)) };
  for (const [i, j] of rail) hold.constrainOne(i, j);
  for (const [i, j] of lines) try { hold.constrainOne(i, j); } catch { /* it crosses another: the net does without it */ }
  const { triangles: T, halfedges: H } = net, wall = new Set(rail.flatMap(([i, j]) => [i * (n + 4) + j, j * (n + 4) + i])), side = new Int8Array(T.length / 3), todo = [T.findIndex(i => i >= n) / 3 | 0]; side[todo[0]] = 1;
  while (todo.length) { const t = todo.pop(); for (let e = t * 3; e < t * 3 + 3; e++) { if (H[e] < 0) continue; const o = (H[e] / 3) | 0; if (side[o]) continue; side[o] = wall.has(T[e] * (n + 4) + T[e % 3 === 2 ? e - 2 : e + 1]) ? -side[t] : side[t]; todo.push(o); } }
  const inPit = p => { let odd = false; for (const r of pit) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], c = r[j]; if (a.y > p.y !== c.y > p.y && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) odd = !odd; } return odd; };
  const z = pts.map((p, i) => { const off = i < rail.length ? 0 : far(shore, p); let into = known[i] ?? null; if (into === null) into = cliff ? far(cliff, p) * (off > lip * 1.3 && inPit(p) ? 1 : -1) : -Infinity; return thick - down(into, off); });
  const faces = [], box = boxOf(whole.map(r => r.map(xy))), spot = pts.map(p => { const [x, y] = xy(p); return [x - box[0], box[3] - y]; }), low = p => [...spot[had.get(key(p))], 0], high = i => [...spot[i], z[i]]; // the corner is 0, 0
  const put3 = (p, q, r, up) => { const c = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); faces.push(c > 0 === up ? [p, q, r] : [p, r, q]); };
  for (let t = 0; t < side.length; t++) if (side[t] < 0) put3(high(T[t * 3]), high(T[t * 3 + 1]), high(T[t * 3 + 2]), true);
  for (const t of under.out) put3(...t.map(low), false);
  for (const [p, q] of under.edges) { const [i, j] = [had.get(key(p)), had.get(key(q))]; faces.push([low(p), high(j), low(q)], [low(p), high(i), high(j)]); }
  return faces;
  // A flat face cut into triangles by its outlines, no point of which may be lost: the walls stand on them.
  function triangles(paths) {
    const c = new Clipper64(), tree = new PolyTree64(), out = [], sons = n => Array.from({ length: n.count }, (_, i) => n.child(i));
    c.addPaths(paths, PathType.Subject); c.execute(OR, FillRule.NonZero, tree);
    const edges = [], visit = node => { for (const n of sons(node)) { if (!n.isHole) { const rings = [n.poly, ...sons(n).map(h => h.poly)], pts = rings.flat(), at = []; let i = 0; for (const r of rings) { if (i) at.push(i); i += r.length; } cutUp(rings, pts, at, out, edges); } visit(n); } };
    visit(tree); return { out, edges };
  }
  function cutUp(rings, pts, holes, out, edges) {
    const index = earcut(pts.flatMap(p => [p.x, p.y]), holes), tris = [], need = new Map(), cross = (a, p, q) => (p.x - a.x) * (q.y - a.y) - (p.y - a.y) * (q.x - a.x);
    for (let i = 0; i < index.length; i += 3) { const t = [pts[index[i]], pts[index[i + 1]], pts[index[i + 2]]], c = cross(...t); tris.push(c < 0 ? [t[0], t[2], t[1]] : t); }
    // Clipper's outer rings run one way and its holes the other: the area is always on the same hand.
    for (const r of rings) r.forEach((p, i) => { const e = [p, r[(i + 1) % r.length]]; edges.push(e); need.set(`${key(e[0])}>${key(e[1])}`, e); });
    // A point on a straight run may have been passed over: the triangle that passed it is parted there.
    const have = new Set(tris.flatMap(t => t.map((p, i) => `${key(p)}>${key(t[(i + 1) % 3])}`))), gone = new Map([...need].filter(([k]) => !have.has(k)).map(([, e]) => [key(e[0]), e]));
    for (const t of tris) {
      let list = [t];
      for (let i = 0; i < 3 && gone.size; i++) {
        const a = t[i], z = t[(i + 1) % 3]; if (!gone.has(key(a)) || need.has(`${key(a)}>${key(z)}`) || have.has(`${key(z)}>${key(a)}`)) continue;
        const way = [a]; let p = a; while (gone.has(key(p)) && key(p) !== key(z) && way.length < 99) { p = gone.get(key(p))[1]; way.push(p); }
        if (key(p) !== key(z)) continue;
        for (const w of way.slice(0, -1)) gone.delete(key(w));
        list = list.flatMap(u => { const j = u.findIndex((q, m) => key(q) === key(a) && key(u[(m + 1) % 3]) === key(z)); return j < 0 ? [u] : way.slice(1).map((w, m) => [way[m], w, u[(j + 2) % 3]]); });
      }
      out.push(...list);
    }
  }
}
export function writeStl(faces) {
  const out = new ArrayBuffer(84 + faces.length * 50), v = new DataView(out); [...'English scroll, in millimetres'].forEach((c, i) => v.setUint8(i, c.charCodeAt(0))); v.setUint32(80, faces.length, true);
  faces.forEach(([a, b, c], i) => { let at = 84 + i * 50; const p = b.map((q, o) => q - a[o]), q = c.map((r, o) => r - a[o]), n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], l = hypot(...n) || 1; for (const x of [...n.map(x => x / l), ...a, ...b, ...c]) { v.setFloat32(at, x, true); at += 4; } });
  return new Uint8Array(out);
}

// One file in a zip, unpacked: for where a bare DXF may not be downloaded.
export function zipped(name, text) {
  const e = new TextEncoder(), n = e.encode(name), d = e.encode(text), crc = d.reduce((c, b) => { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); return c; }, -1) ^ -1, out = new Uint8Array(30 + n.length + d.length + 46 + n.length + 22), v = new DataView(out.buffer);
  const head = (at, sign, local) => { v.setUint32(at, sign, true); at += local ? 4 : 6; if (!local) v.setUint16(at - 2, 20, true); [20, 0, 0, 0, 0x5c21].forEach((x, i) => v.setUint16(at + i * 2, x, true)); at += 10; [crc >>> 0, d.length, d.length].forEach((x, i) => v.setUint32(at + i * 4, x, true)); v.setUint16(at + 12, n.length, true); };
  head(0, 0x04034b50, true); out.set(n, 30); out.set(d, 30 + n.length); const c = 30 + n.length + d.length; head(c, 0x02014b50, false); out.set(n, c + 46); const z = c + 46 + n.length;
  v.setUint32(z, 0x06054b50, true); v.setUint16(z + 8, 1, true); v.setUint16(z + 10, 1, true); v.setUint32(z + 12, 46 + n.length, true); v.setUint32(z + 16, c, true);
  return out;
}
