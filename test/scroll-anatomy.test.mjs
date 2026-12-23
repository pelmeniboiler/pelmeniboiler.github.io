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

// No elbows: the line always bends the same way, and never suddenly less.
const bend = t => {
  const [a, b, c] = [t - 4, t, t + 4].map(x => pos(x, lineRadius(x))), v = [b[0] - a[0], b[1] - a[1]], w = [c[0] - b[0], c[1] - b[1]];
  return Math.atan2(v[0] * w[1] - v[1] * w[0], v[0] * w[0] + v[1] * w[1]) / ((Math.hypot(...v) + Math.hypot(...w)) / 2);
};
for (let t = -120; t < 200; t += 4) {
  assert.ok(bend(t) > 0, `the line bends back at ${t}`);
  assert.ok(bend(t + 4) > bend(t) * 0.88 && bend(t + 4) < bend(t) * 1.3, `an elbow at ${t}: ${bend(t).toFixed(2)}, ${bend(t + 4).toFixed(2)}`);
}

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

// The layers: the cuts are only what the leaves leave between them, and the shade is the leaves' own veins.
assert.equal(plan.leaves.length, 5, 'a leaf between each two cuts');
plan.leaves.forEach((leaf, i) => {
  const name = `leaf ${i + 1}`;
  assert.equal(leaf.near, plan.cuts[i].back, `${name} does not begin at its cut`);
  assert.equal(leaf.far, plan.cuts[i + 1].hollow, `${name} does not end at the next`);
  assert.ok(leaf.parts > 0.08 && leaf.parts < 0.6, `${name}: its first lobe is ${leaf.parts.toFixed(2)} of it`);
  for (let u = 0.15; u < 1; u += 0.05) {
    let last = -Infinity;
    for (let v = 0; v <= 1; v += 0.1) {
      const t = leaf.vein(v, u);
      assert.ok(t > last, `${name}: its veins cross at ${u.toFixed(2)}`);
      last = t;
    }
  }
});
assert.ok(hair.length > 30, 'shade over the backs and in the hollows');
assert.ok([...ink, ...hair, body].flat().every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])), 'a bad number');
console.log('scroll anatomy: line, 6 cuts, 5 thorns and shade as measured');
