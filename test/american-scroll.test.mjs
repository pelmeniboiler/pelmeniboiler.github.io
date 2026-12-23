// American scroll (build/english-scroll.mjs, style: 'american'), and the motifs and borders that came with it.
import assert from 'node:assert/strict';
import { live, scrollwork, englishScroll, inside, edgeDistance, STYLES } from '../build/english-scroll.mjs';
import { american } from '../build/scroll-american.mjs';
import { BORDERS } from '../build/scroll-fitted.mjs';
import { review, SHAPES } from '../build/scroll-review.mjs';

const { PI, cos, sin, hypot } = Math;
const round = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * cos((i / n) * 2 * PI), y + r * sin((i / n) * 2 * PI)]);
const clean = (name, out) => { const { faults, notes } = review(out); for (const [k, v] of Object.entries(faults)) assert.ok(k === 'bare' ? v < 0.2 : v === 0, `${name}: ${k} ${v} ${notes}`); assert.ok(!/NaN|undefined|Infinity/.test(out.svg), `${name}: a number is missing`); };
const seeded = seed => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

// One scroll: what grows in it stands apart, on ground, and none of it lies over another or over the ball.
for (const first of [0, 1, 2]) for (const seed of [3, 4]) {
  const { layers, grown } = american({ first, detail: 0.02, rnd: seeded(seed) }), white = layers.filter(l => !l.ink).map(l => l.paths[0]);
  assert.ok(grown >= 4, `only ${grown} tendrils and leaves`);
  for (let i = 1; i < white.length; i++) for (let j = 1; j < white.length; j++) if (i !== j) assert.ok(!white[i].some(p => inside([white[j]], ...p)), `leaf ${i} lies over leaf ${j}`);
}

// Every shape, with every border, and with holes.
const all = Object.entries(SHAPES).map(([name, [shape]], i) => [name, shape, { border: [...BORDERS, 'none', 'leaves'][i], seed: i + 1 }]);
all.push(['holes', [[[0, 0], [100, 0], [100, 60], [0, 60]], round(20, 20, 3, 30), round(70, 30, 9, 50)], { size: 15, seed: 2 }]);
for (const [name, shape, options] of all) {
  const out = scrollwork(shape, { style: 'american', ...options });
  clean(name, out);
  assert.ok(out.stats.covered > 0.6, `${name}: ${out.stats.covered} covered`);
}
// The styles share the filling, not the cutting; and either takes the other's motifs.
const panel = SHAPES.panel[0], american2 = scrollwork(panel, { style: 'american' });
assert.equal(american2.svg, scrollwork(panel, { style: 'american' }).svg);
assert.equal(scrollwork(panel, { size: 105 }).svg, englishScroll(panel, { size: 105, style: 'english' }).svg);
const mixed = scrollwork(panel, { size: 105, motifs: STYLES.american.motifs });
clean('english, with the motifs of the other', mixed);
const names = new Set([...american2.forms, ...mixed.forms].map(f => f.name));
for (const m of STYLES.american.motifs) assert.ok(names.has(m), `${m} is never used`);
// A star's petals reach out as far as there is ground, and no further.
for (const f of american2.forms.filter(f => f.name === 'star')) assert.ok(f.lines.length >= 4 && f.lines.length <= 6 && f.lines.every(([, [x, y]]) => edgeDistance(american2.plan.edges, x, y) > 0), 'a star without its petals');
// With a border, the scroll keeps inside the band.
const banded = scrollwork([[0, 0], [100, 0], [100, 60], [0, 60]], { style: 'american', border: 'beads', borderWidth: 5 });
assert.ok(banded.forms.every(f => f.body.every(([x, y]) => x > 5 && x < 95 && y > 5 && y < 55)), 'a form lies in the border');
assert.throws(() => scrollwork(panel, { style: 'martian' }), /no style/);
assert.throws(() => scrollwork(panel, { border: 'dragons' }), /no border/);
assert.throws(() => scrollwork(panel, { border: 'teeth', borderWidth: 500 }), /no room/);
// Something moved about in it: only what it touches makes way, nothing lies over it or over anything else, and the same place
// gives the same forms again, whatever came between.
for (const style of ['english', 'american']) {
  const moving = live([[0, 0], [120, 0], [120, 76], [0, 76]], { size: 11, style, holes: 'plain' }), at = (x, y) => [[x, y], [x + 30, y], [x + 30, y + 19], [x, y + 19]], first = moving.around(at(20, 20));
  for (const [x, y] of [[50, 30], [84, 52]]) {
    const { gone, kept, forms, pieces, plan } = moving.around(at(x, y)), { faults } = review({ forms: [...kept, ...forms], plan });
    assert.ok(forms.length && pieces.length === forms.length && gone.length && gone.length < moving.home.forms.length / 2, `${style}: ${gone.length} made way`);
    for (const k of ['border', 'over', 'kink', 'bent', 'small']) assert.equal(faults[k], 0, `${style}, a window at ${x}, ${y}: ${k}`);
  }
  assert.deepEqual(moving.around(at(20, 20)).pieces, first.pieces, `${style}: not the same twice`);
}
console.log(`american scroll: ${all.length + 3} shapes filled, every motif used`);
