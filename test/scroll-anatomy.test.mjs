// One English scroll (build/scroll-anatomy.mjs): what a graver never does.
// node test/scroll-anatomy.test.mjs
import assert from 'node:assert/strict';
import { engraveScroll, lineRadius } from '../build/scroll-anatomy.mjs';

const pos = (t, r) => [r * Math.cos((t * Math.PI) / 180), r * Math.sin((t * Math.PI) / 180)];
const { centre, ink, hair, veins, edges } = engraveScroll({ pos });
for (const shape of [centre, ...ink, ...hair]) for (const p of shape) assert.ok(p.every(Number.isFinite), 'a point is not a number');

// Where two lines cross, or null.
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crossing = (p, q) => {
  for (let i = 1; i < p.length; i++) for (let j = 1; j < q.length; j++) {
    const [a, b, c, d] = [p[i - 1], p[i], q[j - 1], q[j]];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return a.map(v => +v.toFixed(2));
  }
  return null;
};
veins.forEach((v, i) => {
  veins.forEach((w, j) => { if (j < i) assert.equal(crossing(v, w), null, `vein ${i} crosses vein ${j}`); });
  // They come out of the black, so only past their start.
  edges.forEach((e, j) => assert.equal(crossing(v.slice(Math.ceil(v.length * 0.12)), e), null, `vein ${i} runs into edge ${j}`));
});
for (let t = -140; t < 600; t += 2) assert.ok(lineRadius(t + 2) < lineRadius(t) + 1e-9, `the line turns outward at ${t}`);
console.log(`scroll anatomy: 6 cuts, 5 thorns, ${veins.length} veins, none crossing`);
