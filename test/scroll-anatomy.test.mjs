// Is it still an English scroll? The anatomy of build/scroll-anatomy.mjs, held to what was measured on an engraver's
// construction sheet. node test/scroll-anatomy.test.mjs
import assert from 'node:assert/strict';
import { engraveScroll, lineRadius, LINE_END, DEG } from '../build/scroll-anatomy.mjs';

const pos = (t, r) => [r * Math.cos(t * DEG), r * Math.sin(t * DEG)];
const { plan, ink, hair, body } = engraveScroll({ pos, start: -125, tail: -100 });

// The line: always inward; level round the outside, steep through the tail and as it turns in.
for (let t = -100; t < LINE_END; t += 5) assert.ok(lineRadius(t + 5) < lineRadius(t), `the line turns out again at ${t}`);
const fall = (a, b) => (lineRadius(a) - lineRadius(b)) / (b - a);
assert.ok(fall(0, 100) < fall(-100, 0) / 4 && fall(0, 100) < fall(190, 290) / 2, 'the line is not level round the outside');

const across = (side, u) => { // where a side of a cut is, at a depth
  for (let i = 1; i < side.length; i++) {
    const [t0, u0] = side[i - 1], [t1, u1] = side[i];
    if ((u0 <= u) !== (u1 <= u)) return t0 + ((t1 - t0) * (u - u0)) / (u1 - u0);
  }
  return NaN;
};
assert.equal(plan.cuts.length, 6, 'six cuts, tail and eye included');
plan.cuts.forEach((cut, i) => {
  const name = `cut ${i + 1}`, wide = [];
  if (i < 5) {
    assert.ok(cut.back[0][1] > 0.03, `${name} joins the line`);
    for (let u = 0.2; u < 0.99; u += 0.01) wide.push([across(cut.back, u) - across(cut.hollow, u), u]);
    const [belly, at] = wide.reduce((a, b) => (b[0] > a[0] ? b : a));
    assert.ok(at > 0.45 && at < 0.8, `${name} is widest at ${at.toFixed(2)} of the way in`);
    const neck = Math.min(...wide.filter(([, u]) => u > at).map(([w]) => w));
    assert.ok(neck > 0 && neck < belly * 0.7, `${name} has no neck: ${neck.toFixed(1)} of ${belly.toFixed(1)}`);
    const gap = plan.cuts[i + 1].neck - cut.neck, part = (plan.thorns[i] - cut.neck) / gap;
    assert.ok(gap > 45 && gap < 110, `${name}: ${gap} degrees to the next`);
    assert.ok(part > 0.3 && part < 0.5, `${name}: its leaf is parted ${part.toFixed(2)} of the way over`);
  }
});
assert.equal(plan.thorns.length, 5, 'one thorn to a leaf');
assert.ok(hair.length > 30, 'shade over the backs and in the hollows');
assert.ok([...ink, ...hair, body].flat().every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])), 'a bad number');
console.log('scroll anatomy: line, 6 cuts, 5 thorns and shade as measured');
