// A shape read before it is filled: its axis found, and a design composed on it (build/scroll-plan.mjs, composed in
// build/english-scroll.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { axisOf } from '../build/scroll-plan.mjs';
import { scrollwork } from '../build/english-scroll.mjs';
import { review, SHAPES } from '../build/scroll-review.mjs';

const { sin, cos, PI, abs, hypot } = Math;
const heart = (off = 0, turn = 0) => Array.from({ length: 120 }, (_, i) => { const a = (i / 60) * PI, x = 430 * sin(a) ** 3 + off * sin(2 * a + 1), y = (-430 * (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a))) / 17 + off * sin(3 * a); return [500 + x * cos(turn) - y * sin(turn), 500 + x * sin(turn) + y * cos(turn)]; });
const round = (x, y, r) => Array.from({ length: 40 }, (_, i) => [x + r * cos((i / 20) * PI), y + r * sin((i / 20) * PI)]);
const clean = (name, out) => { const { faults, notes } = review(out); for (const [k, v] of Object.entries(faults)) assert.ok(k === 'bare' ? v < 0.24 : v === 0, `${name}: ${k} ${v} ${notes}`); assert.ok(!/NaN|undefined|Infinity/.test(out.svg), `${name}: a number is missing`); };

test('the axis of a shape is found, however it stands, and there is none where there is none', () => {
  for (const turn of [0, 0.35, 1.2]) { const a = axisOf([heart(0, turn)]); assert.ok(a && abs(a.angle - (PI / 2 + turn) % PI) < 0.02, `turned ${turn}: ${a?.angle}`); }
  assert.ok(axisOf([heart(12, 0.35)]), 'a heart drawn by hand still has one');
  assert.equal(axisOf([[[0, 0], [800, 0], [800, 560], [0, 560]]]).angle, PI / 2, 'of a panel\'s two, the upright');
  assert.ok(axisOf([heart(), round(500, 480, 60)]), 'with a hole on it');
  assert.equal(axisOf([heart(), round(330, 330, 80)]), null, 'with one to a side');
  assert.ok(axisOf([round(200, 200, 90), round(500, 200, 90)]), 'two shapes side by side');
  assert.equal(axisOf([SHAPES.lockplate[0]]), null);
});

test('a heart is two great scrolls, one the mirror of the other, with smaller ones off their tails', () => {
  const out = scrollwork([heart()], { composed: true, seed: 5 }), lead = out.forms.filter(f => f.lead), { size } = out.plan;
  clean('heart', out);
  assert.equal(lead.length, 2);
  assert.ok(lead[0].r > size * 1.5, 'larger than any other would be');
  assert.equal(lead[0].dir, -lead[1].dir);
  lead[0].line.forEach(([x, y], i) => { const [u, v] = lead[1].line[i]; assert.ok(hypot(x + u - 1000, y - v) < 1e-6 * size); });
  assert.ok(out.forms.some(f => f.twig && f.parent === lead[0]) && out.forms.some(f => f.twig && f.parent === lead[1]));
  assert.ok(out.forms.some(f => f.axial && f.name === 'rosette'), 'a flower on the axis');
  assert.equal(out.svg, scrollwork([heart()], { composed: true, seed: 5 }).svg, 'the same again');
});

test('one drawn by hand is composed all the same, and nothing crosses the line', () => {
  const ring = heart(12, 0.35), out = scrollwork([ring], { composed: true, seed: 2 }), inside = ([x, y]) => ring.reduce((n, [a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; return n !== (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)); }, false);
  assert.equal(out.forms.filter(f => f.lead).length, 2);
  for (const f of out.forms) assert.ok(f.body.every(inside), `${f.kind} ${f.name ?? ''} at ${f.foot}`);
  const { faults } = review(out); for (const k of ['over', 'loose', 'same', 'kink']) assert.equal(faults[k], 0, k);
});

test('a shape without an axis gets a line of great scrolls, and one with a hole goes round it', () => {
  const lock = scrollwork([SHAPES.lockplate[0]], { composed: true, seed: 1 });
  clean('lockplate', lock); assert.ok(lock.forms.filter(f => f.lead).length > 1);
  clean('holed', scrollwork([heart(), round(500, 480, 60)], { composed: true, seed: 1 }));
});
