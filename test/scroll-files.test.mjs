// Scroll read from and written to other programs' files (build/scroll-files.mjs): sizes to the hundredth of a millimetre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scrollwork } from '../build/english-scroll.mjs';
import { readDrawing, flatten, writeSvg, writeDxf, writeStl, reliefOf, zipped } from '../build/scroll-files.mjs';

const { PI, abs, min, max, cos, sin } = Math;
const box = rings => { const p = rings.flat(); return [0, 1].map(k => p.reduce((a, q) => max(a, q[k]), -Infinity) - p.reduce((a, q) => min(a, q[k]), Infinity)); };
const area = rings => abs(rings.reduce((a, r) => a + r.reduce((b, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return b + x * v - u * y; }, 0) / 2, 0));
const near = (a, b, off, why) => assert.ok(abs(a - b) <= off, `${why ?? ''} ${a}, not ${b}`);
const dxf = (body, units = 4) => `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${units}\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${body}\n0\nENDSEC\n0\nEOF\n`;
const line = (a, b, c, d) => `0\nLINE\n8\n0\n10\n${a}\n20\n${b}\n11\n${c}\n21\n${d}`;
// A slot, 60 by 20, drawn as two lines and two half rounds, out of order and one line backwards; and a hole in it.
const SLOT = [line(10, 0, 50, 0), `0\nARC\n8\n0\n10\n10\n20\n10\n40\n10\n50\n90\n51\n270`, line(10, 20, 50, 20), `0\nARC\n8\n0\n10\n50\n20\n10\n40\n10\n50\n270\n51\n90`, `0\nCIRCLE\n8\n0\n10\n30\n20\n10\n40\n3`].join('\n');

test('a DXF of loose lines and arcs is joined into its outline, to size, in whatever units', () => {
  const s = readDrawing(dxf(SLOT)); assert.equal(s.rings.length, 2); assert.ok(s.sure);
  const [w, h] = box(s.rings); near(w, 60, 0.002); near(h, 20, 0.002);
  near(area([s.rings.find(r => box([r])[0] > 50)]), 40 * 20 + PI * 100, 0.2);
  near(box(readDrawing(dxf(SLOT, 1)).rings)[0], 60 * 25.4, 0.05, 'inches'); assert.ok(!readDrawing(dxf(SLOT, 0)).sure);
});
test('bulges, ellipses and splines are followed', () => {
  const bulge = readDrawing(dxf('0\nLWPOLYLINE\n8\n0\n90\n2\n70\n1\n10\n0\n20\n0\n42\n1\n10\n10\n20\n0\n42\n1')); near(area(bulge.rings), PI * 25, 0.02, 'a disc of two bulges');
  near(area(readDrawing(dxf('0\nELLIPSE\n8\n0\n10\n0\n20\n0\n11\n20\n21\n0\n40\n0.5\n41\n0\n42\n6.283185307179586')).rings), PI * 200, 0.2, 'an ellipse');
  // A whole circle as a rational spline.
  const w = Math.SQRT1_2, P = [[1, 0, 1], [1, 1, w], [0, 1, 1], [-1, 1, w], [-1, 0, 1], [-1, -1, w], [0, -1, 1], [1, -1, w], [1, 0, 1]], spline = `0\nSPLINE\n8\n0\n70\n5\n71\n2\n${[0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4].map(k => `40\n${k}`).join('\n')}\n${P.map(p => `41\n${p[2]}`).join('\n')}\n${P.map(p => `10\n${p[0] * 10}\n20\n${p[1] * 10}`).join('\n')}`;
  near(area(readDrawing(dxf(spline)).rings), PI * 100, 0.1, 'a spline');
});
test('an SVG is read to size: its units, its page, whatever moves or turns its shapes', () => {
  const read = (attrs, body) => readDrawing(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`);
  let s = read('width="84mm" height="31mm" viewBox="0 0 840 310"', '<rect width="840" height="310"/>'); assert.deepEqual(box(s.rings).map(v => +v.toFixed(4)), [84, 31]); assert.ok(s.sure);
  s = read('width="2in" height="1in" viewBox="0 0 200 100"', '<g transform="translate(10 5) rotate(90)"><path fill="none" d="M0 0h50v-100H0z"/></g>'); assert.deepEqual(box(s.rings).map(v => +v.toFixed(4)), [25.4, 12.7]);
  s = read('viewBox="0 0 96 96"', '<defs><rect width="999" height="999"/></defs><g style="display:none"><circle r="50"/></g><circle cx="48" cy="48" r="48" fill="red"/><circle cx="48" cy="48" r="48" fill="none" stroke="red"/>'); near(box(s.rings)[0], 25.4, 0.01); assert.equal(s.rings.length, 1); assert.ok(!s.sure);
  s = read('width="50mm" height="50mm" viewBox="0 0 50 50"', '<path d="M0 0L50 0"/><path d="M50 50L50 0"/><path d="m50 50-50 0 0-50"/>'); near(area(s.rings), 2500, 0.01, 'four loose sides');
  s = read('width="50mm" height="50mm" viewBox="0 0 50 50"', '<path d="M0 0h50v50h-50zm10 10v5h5v-5z"/>'); assert.equal(s.rings.length, 2, 'a hole in the same path');
  assert.throws(() => read('width="5mm"', '<text>hi</text>'), /text/); assert.throws(() => readDrawing('hello'), /SVG or a DXF/);
});

test('a hole may be read before the outline it is in', () => { const first = readDrawing(dxf(SLOT)).rings.toSorted((a, b) => box([a])[0] - box([b])[0]).map(r => r.map(p => p.map(v => v * 10))); assert.ok(scrollwork(first, { composed: true, seed: 1 }).forms.length > 20); });
const slot = readDrawing(dxf(SLOT)), k = 10, design = scrollwork(slot.rings.map(r => r.map(p => p.map(v => v * k))), { composed: true, seed: 1, border: 'vine' }), flat = flatten(design, { put: ([x, y]) => [x / k, y / k], tool: 0.1 });
test('the layers fill the outline and no more, and none lies on another', () => {
  near(area(flat.region), 800 + PI * 100 - PI * 9, 0.3, 'the slot less its hole');
  near(area(flat.scroll) + area(flat.border) + area(flat.ground), area(flat.region), area(flat.region) * 0.02, 'together');
  assert.ok(area(flat.shading) > 0 && area(flat.shading) < area(flat.scroll) / 2);
});
test('what goes out comes back the same size, in the same place, its arcs still arcs', () => {
  const d = writeDxf(flat, { from: slot, rings: slot.rings }), body = d.split('ENTITIES')[1];
  assert.equal(body.match(/\r\nARC\r\n8\r\nOUTLINE/g).length, 2); assert.equal(body.match(/\r\nCIRCLE\r\n8\r\nOUTLINE/g).length, 1); assert.match(body, /ARC\r\n8\r\nOUTLINE\r\n10\r\n10\r\n20\r\n10\r\n30\r\n0\r\n40\r\n10\r\n50\r\n90\r\n51\r\n270/);
  const back = readDrawing(d); near(box(back.rings)[0], 60, 0.002); near(back.rings.flat().reduce((a, p) => max(a, p[0]), 0), 60, 0.002);
  near(box(readDrawing(writeDxf(flat, { from: slot, rings: slot.rings, inches: true })).rings)[0], 60, 0.002, 'in inches');
  const s = writeSvg(flat, { from: slot, rings: slot.rings }); assert.match(s, /inkscape:label="Outline"[^]*A10 10/);
  const own = readDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="20mm" viewBox="0 0 600 200"><g transform="translate(5)"><path d="M0 0C100 0 200 9 590 0V200H0z"/></g></svg>'), out = writeSvg(flat, { from: own, rings: own.rings });
  assert.match(out, /width="60mm" height="20mm" viewBox="0 0 600 200"/); assert.ok(out.includes('d="M0 0C100 0 200 9 590 0V200H0z" transform="matrix(1 0 0 1 5 0)"'), 'its own path, as it was');
});
test('the plate for a printer is one closed skin, raised or sunk, its edges rounded or chamfered', () => {
  for (const [sunk, round] of [[false, true], [false, false], [true, true]]) {
    const faces = reliefOf(flat, { thick: 3, deep: 0.8, edge: 0.4, round, sunk }), had = new Map(), key = p => p.map(v => v.toFixed(5)).join();
    for (const t of faces) t.forEach((p, i) => { const e = `${key(p)}|${key(t[(i + 1) % 3])}`; assert.ok(key(p) !== key(t[(i + 1) % 3])); had.set(e, (had.get(e) ?? 0) + 1); });
    for (const [e, n] of had) { const [a, b] = e.split('|'); assert.equal(had.get(`${b}|${a}`), n, 'every side has its other'); }
    const full = faces.reduce((s, [a, b, c]) => s + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0), plate = area(flat.region) * 3;
    assert.ok(full < plate * 0.97 && full > plate * 0.73, `${full} of ${plate}`);
    const p = faces.flat(); near(p.reduce((a, q) => max(a, q[2]), 0), 3, round ? 0.06 : 0.02); near(p.reduce((a, q) => min(a, q[2]), 9), 0, 1e-9);
    // Edges slope: no wall stands upright but the plate's own sides, and every depth between top and bottom is there.
    const deep = new Set(p.map(q => Math.round((3 - q[2]) * 10))); for (const d of [0, 1, 2, 3, 5, 8]) assert.ok([d - 1, d, d + 1].some(v => deep.has(v)), `something about ${d / 10} mm down`);
    assert.ok(deep.size >= 6, 'its slopes go down by degrees');
    for (const [a, b, c] of faces) if (min(a[2], b[2], c[2]) > 0) assert.ok(abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 0, 'nothing upright in the carving'); assert.equal(writeStl(faces).length, 84 + faces.length * 50);
  }
  assert.throws(() => reliefOf(flat, { thick: 1, deep: 1 }), /thicker/);
});
test('the zip holds what was put in it', () => {
  const z = zipped('a.dxf', '123456789'), v = new DataView(z.buffer); assert.equal(v.getUint32(14, true), 0xcbf43926); assert.equal(new TextDecoder().decode(z.slice(30, 44)), 'a.dxf123456789');
});
