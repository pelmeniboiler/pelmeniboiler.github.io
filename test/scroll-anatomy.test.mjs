// One English scroll (build/scroll-anatomy.mjs): what a graver never does.
// node test/scroll-anatomy.test.mjs
import assert from 'node:assert/strict';
import { engraveScroll, lineRadius, share, FEET, FEWEST } from '../build/scroll-anatomy.mjs';

const pos = (t, r) => [r * Math.cos((t * Math.PI) / 180), r * Math.sin((t * Math.PI) / 180)];
// Where two lines cross, or null.
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crossing = (p, q) => {
  for (let i = 1; i < p.length; i++) for (let j = 1; j < q.length; j++) {
    const [a, b, c, d] = [p[i - 1], p[i], q[j - 1], q[j]];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return a.map(v => +v.toFixed(2));
  }
  return null;
};
const boxed = p => ({ p, x0: Math.min(...p.map(q => q[0])), y0: Math.min(...p.map(q => q[1])), x1: Math.max(...p.map(q => q[0])), y1: Math.max(...p.map(q => q[1])) });
const cross = (a, b) => (a.x0 > b.x1 || b.x0 > a.x1 || a.y0 > b.y1 || b.y0 > a.y1 ? null : crossing(a.p, b.p));
const check = (name, { centre, ink, hair, veins, edges }) => {
  for (const shape of [centre, ...ink, ...hair]) for (const p of shape) assert.ok(p.every(Number.isFinite), `${name}: a point is not a number`);
  const whole = veins.map(boxed), out = veins.map(v => boxed(v.slice(Math.ceil(v.length * 0.12)))), sides = edges.map(boxed);
  whole.forEach((v, i) => {
    whole.forEach((w, j) => { if (j < i) assert.equal(cross(v, w), null, `${name}: vein ${i} crosses vein ${j}`); });
    // They come out of the black, so only past their start.
    sides.forEach((e, j) => assert.equal(cross(out[i], e), null, `${name}: vein ${i} runs into edge ${j}`));
  });
  return veins.length;
};
const count = check('the sheet', engraveScroll({ pos }));
// And with the leaves shared out otherwise: more, fewer, wider, narrower.
let seen = 0;
const looks = new Set();
for (let seed = 1; seed <= 12; seed++) for (const first of [0, 1, 2]) for (let more = FEWEST[first]; more <= 1; more++) {
  let k = seed * 7919 + first * 31 + more;
  const s = engraveScroll({ pos, first, tail: FEET[first], leaves: share(first, more, () => (k = (k * 48271) % 2147483647) / 2147483647) });
  check(`tail ${first}, ${more} leaves more, ${seed}`, s);
  looks.add(s.ink.map(p => p.length).join()); seen++;
}
assert.ok(looks.size > seen * 0.9, 'the leaves are hardly ever shared out otherwise');
for (let t = -140; t < 600; t += 2) assert.ok(lineRadius(t + 2) < lineRadius(t) + 1e-9, `the line turns outward at ${t}`);
console.log(`scroll anatomy: 6 cuts, 5 thorns, ${count} veins, and ${seen} other sharings of the leaves; none crossing`);
