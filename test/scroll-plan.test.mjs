// A shape read before it is filled: its axis found, and a design composed on it (build/scroll-plan.mjs, composed in
// build/english-scroll.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { axisOf, turnsOf } from '../build/scroll-plan.mjs';
import { scrollwork, deformed, TRUE } from '../build/english-scroll.mjs';
import { cut } from '../build/scroll-cut.mjs';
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
  const great = out.forms.filter(f => f.lead).length; assert.ok(great >= 2 && great % 2 === 0, `${great} great scrolls`);
  for (const f of out.forms) assert.ok(f.body.every(inside), `${f.kind} ${f.name ?? ''} at ${f.foot}`);
  const { faults } = review(out); for (const k of ['over', 'loose', 'same', 'kink']) assert.equal(faults[k], 0, k);
});

test('a shape without an axis gets a line of great scrolls, and one with a hole goes round it', () => {
  const lock = scrollwork([SHAPES.lockplate[0]], { composed: true, seed: 1 });
  clean('lockplate', lock); assert.ok(lock.forms.filter(f => f.lead).length > 1);
  clean('holed', scrollwork([heart(), round(500, 480, 60)], { composed: true, seed: 1 }));
});

const EVEN = [[500, 40], [960, 836], [40, 836]], UNEVEN = [[250, 60], [950, 700], [60, 860]], PANEL = [[0, 0], [800, 0], [800, 560], [0, 560]];
test('how often a shape comes round to itself is found, and any triangle is three', () => {
  for (const [name, ring, n] of [['triangle', EVEN, 3], ['uneven triangle', UNEVEN, 3], ['square', [[0, 0], [800, 0], [800, 800], [0, 800]], 4], ['star', SHAPES.star[0], 5], ['disc', Array.from({ length: 120 }, (_, i) => [500 + 400 * cos((i / 60) * PI), 500 + 400 * sin((i / 60) * PI)]), 6], ['panel', PANEL, 2]]) { const t = turnsOf([ring]); assert.equal(t?.turns, n, name); }
  assert.equal(turnsOf([heart()]), null); assert.equal(turnsOf([SHAPES.lockplate[0]]), null);
});

test('a triangle is three great scrolls, one the other turned, about a flower in the middle', () => {
  const out = scrollwork([EVEN], { composed: true, bloom: false, seed: 1 }), lead = out.forms.filter(f => f.lead);
  clean('triangle', out);
  assert.equal(lead.length, 3); assert.ok(lead.every(f => f.dir === lead[0].dir), 'all turning one way');
  const c = [500, (40 + 836 * 2) / 3], a = (2 * PI) / 3, spun = ([x, y]) => [c[0] + (x - c[0]) * cos(a) - (y - c[1]) * sin(a), c[1] + (x - c[0]) * sin(a) + (y - c[1]) * cos(a)];
  // Its sides are within a thousandth of even, and so are its scrolls.
  lead[0].line.forEach((p, i) => { const q = spun(p), r = lead[1].line[i]; assert.ok(hypot(q[0] - r[0], q[1] - r[1]) < 2, `${q} ${r}`); });
  const middle = out.forms.filter(f => f.axial); assert.equal(middle.length, 1); assert.ok(hypot(middle[0].at[0] - c[0], middle[0].at[1] - c[1]) < 2);
});

test('so are an uneven one, a star and one with a hole; a panel turns, or is mirrored if asked', () => {
  clean('uneven', scrollwork([UNEVEN], { composed: true, seed: 1 }));
  clean('star', scrollwork([SHAPES.star[0]], { composed: true, seed: 1 }));
  clean('holed', scrollwork([EVEN, round(500, 571, 90)], { composed: true, seed: 1 }));
  const panel = symmetry => scrollwork([PANEL], { composed: true, seed: 1, symmetry }).forms.filter(f => f.lead).map(f => f.dir);
  const [a, b] = panel('any'), [c, d] = panel('mirror'); assert.equal(a, b); assert.equal(c, -d);
});

const disc = Array.from({ length: 120 }, (_, i) => [500 + 400 * cos((i / 60) * PI), 500 + 400 * sin((i / 60) * PI)]);
test('a design blooms from the middle, with as many arms as asked for', () => {
  for (const [name, ring, arms, turns] of [['disc', disc, 7, 7], ['square', [[0, 0], [800, 0], [800, 800], [0, 800]], 8, 4], ['triangle', EVEN, 3, 3]]) {
    const out = scrollwork([ring], { composed: true, bloom: true, arms, seed: 1 }), flower = out.forms[0], from = out.forms.filter(f => f.arm);
    clean(name, out); assert.equal(out.plan.turns.turns, turns, name); assert.equal(flower.name, 'rosette'); assert.equal(from.length, arms, name); assert.ok(from.every(f => f.parent === flower && f.dir === from[0].dir), name);
  }
  const loose = scrollwork([[[0, 0], [800, 0], [800, 800], [0, 800]]], { composed: true, arms: 5, seed: 1 });
  clean('five from a square', loose); assert.equal(loose.forms.filter(f => f.arm).length, 5); assert.ok(hypot(loose.forms[0].at[0] - 400, loose.forms[0].at[1] - 400) < 8);
});

test('and from every hole there is', () => {
  const holes = [[230, 230, 75], [620, 400, 95], [850, 170, 50]], out = scrollwork([[[0, 0], [1000, 0], [1000, 640], [0, 640]], ...holes.map(h => round(...h))], { composed: true, bloom: true, seed: 1 });
  clean('three holes', out);
  for (const [x, y] of holes) { const f = out.forms.find(f => f.name === 'flower' && hypot(f.at[0] - x, f.at[1] - y) < 5); assert.ok(f, `a flower at ${x}, ${y}`); assert.ok(out.forms.filter(a => a.arm && a.parent === f).length > 1, `arms from ${x}, ${y}`); }
  for (const [name, rings] of [['heart', [heart(), round(500, 520, 70)]], ['triangle', [EVEN, round(500, 571, 90)]]]) { const o = scrollwork(rings, { composed: true, bloom: true, seed: 1 }); clean(name, o); assert.ok(o.forms.some(f => f.arm && f.parent.name === 'flower'), name); }
});

test('a hole and its copy are each cut out of their own flower', () => {
  const out = scrollwork([[[0, 0], [1000, 0], [1000, 640], [0, 640]], round(250, 320, 80), round(750, 320, 80)], { composed: true, bloom: true, seed: 1 }), ids = [...out.pieces.join('').matchAll(/ id="([^"]+)"/g)].map(m => m[1]), used = [...out.pieces.join('').matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]);
  assert.ok(ids.length >= 2); assert.equal(new Set(ids).size, ids.length); assert.deepEqual([...used].sort(), [...ids].sort());
});

test('it blooms where there is a middle to bloom from, and is told otherwise', () => {
  const box = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]], blooming = (rings, more) => scrollwork(rings, { composed: true, seed: 1, ...more }).forms.some(f => f.arm);
  for (const [name, rings, want] of [['disc', [disc], true], ['triangle', [EVEN], true], ['panel', [box(800, 560)], true], ['heart', [heart()], false], ['long panel', [box(1200, 300)], false], ['long panel with a hole', [box(1200, 300), round(600, 150, 50)], true]]) assert.equal(blooming(rings), want, name);
  assert.equal(blooming([disc], { bloom: false }), false); assert.equal(blooming([heart()], { bloom: true }), true);
});

test('scrolls break through a border, and nothing lies on it', () => {
  const borders = ['vine', 'laurel', 'rope', 'wave', 'braid'], shapes = { disc: [disc], shield: [[[60, 40], [940, 40], [900, 500], [500, 960], [100, 500]]], square: [[[0, 0], [800, 0], [800, 800], [0, 800]]], triangle: [EVEN, round(500, 571, 90)], heart: [heart()], panel: [[[0, 0], [800, 0], [800, 560], [0, 560]]] };
  Object.entries(shapes).forEach(([name, rings], i) => {
    const out = scrollwork(rings, { composed: true, border: borders[i % 5], seed: 1 });
    clean(`${name}, ${borders[i % 5]}`, out); assert.ok(out.frame.length > 1000, name); assert.ok(!/NaN|undefined/.test(out.svg), name);
    const long = r => r.slice(1).reduce((a, p, k) => a + hypot(p[0] - r[k][0], p[1] - r[k][1]), 0), left = out.plan.lace.lines.reduce((a, l) => a + long(l), 0) / long([...rings[0], rings[0][0]]);
    assert.ok(left > 0.35 && (name === 'heart' || left < 0.93), `${name}: ${left.toFixed(2)} of the border stands`);
  });
  const plain = scrollwork(shapes.square, { border: 'vine', seed: 1 }); clean('not composed', plain); assert.equal(plain.plan.lace.lines.length, 1);
  assert.throws(() => scrollwork(shapes.square, { border: 'vine', borderWidth: 900 }), /no room/);
});

test('a border is the same on both sides of its shape, whatever the scrolls do', () => {
  for (const border of ['vine', 'laurel', 'rope', 'wave', 'braid']) for (const [name, ring, x0] of [['heart', heart(), 500], ['panel', [[0, 0], [800, 0], [800, 560], [0, 560]], 400]]) {
    const { size, lace } = scrollwork([ring], { border, seed: 1 }).plan, middle = p => [0, 1].map(k => p.reduce((a, q) => a + q[k], 0) / p.length), at = lace.paper.map(middle);
    const worst = Math.max(...at.map(([x, y]) => Math.min(...at.map(([u, v]) => hypot(2 * x0 - x - u, y - v)))));
    assert.ok(worst < size * 0.04, `${name}, ${border}: ${(worst / size).toFixed(3)} of a scroll out`);
  }
});

test('an uneven triangle has three true scrolls, not stretched ones, and one with holes a flower in the middle', () => {
  const tall = scrollwork([[[500, 40], [820, 900], [180, 900]]], { composed: true, seed: 1 });
  clean('tall', tall); assert.equal(tall.plan.turns ?? null, null); assert.equal(tall.forms.filter(f => f.arm).length, 3);
  const holed = scrollwork([EVEN, round(500, 310, 62), round(726, 702, 62), round(274, 702, 62)], { composed: true, border: 'vine', seed: 1 });
  clean('holed', holed); assert.equal(holed.forms.filter(f => f.name === 'flower').length, 3); assert.equal(holed.forms.filter(f => f.name === 'rosette' && f.axial).length, 1);
});

test('holes that do not match are not taken to, and leave no ground bare', () => {
  const disc = Array.from({ length: 90 }, (_, i) => [500 + 460 * Math.cos((i * Math.PI) / 45), 500 + 460 * Math.sin((i * Math.PI) / 45)]);
  const star = Array.from({ length: 10 }, (_, i) => [300 + (i % 2 ? 45 : 110) * Math.sin((i * Math.PI) / 5), 330 - (i % 2 ? 45 : 110) * Math.cos((i * Math.PI) / 5)]);
  const ell = [[600, 420], [680, 420], [680, 640], [820, 640], [820, 720], [600, 720]];
  const out = scrollwork([disc, star, ell], { composed: true, seed: 1 }), { faults } = review(out);
  assert.ok(!out.plan.axis && !out.plan.turns);
  assert.ok(faults.bare < 0.25, `bare ${faults.bare}`);
  assert.equal(faults.border + faults.over + faults.loose, 0);
});

test('a border gives way in an arm too thin for one down each side, and the scrolls have it', () => {
  const comb = [[0, 0], [1000, 0], [1000, 200], [820, 200], [820, 480], [755, 480], [755, 200], [500, 200], [500, 520], [440, 520], [440, 200], [0, 200]];
  const out = scrollwork([comb], { composed: true, seed: 1, border: 'vine' }), { faults, notes } = review(out);
  assert.equal(faults.band + faults.border + faults.over + faults.loose, 0, notes.join('; '));
  assert.ok(out.forms.some(f => f.body.some(([x, y]) => x > 755 && x < 820 && y > 300)));
  assert.ok(out.plan.lace.beds.length && !out.plan.lace.beds.some(b => b.run && b.ring.every(([, y]) => y > 300)));
});

test('a hole over the edge takes a bite out of the shape, exactly', () => {
  const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], areas = rings => cut(rings).map(r => abs(r.reduce((a, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return a + x * v - u * y; }, 0) / 2));
  assert.deepEqual(areas([box(0, 0, 100, 100), box(80, 80, 50, 50)]), [9600]);
  assert.deepEqual(areas([box(0, 0, 100, 100), box(40, 0, 20, 30)]), [9400], 'one side shared');
  assert.deepEqual(areas([box(0, 0, 100, 100), box(40, -10, 20, 120)]), [4000, 4000], 'cut in two');
  assert.deepEqual(areas([box(0, 0, 100, 100), box(20, 20, 30, 30), box(40, 40, 30, 30)]), [10000, 1700], 'two holes are one');
  const apart = [box(0, 0, 100, 100), box(20, 20, 30, 30)]; assert.equal(cut(apart), apart);
  assert.throws(() => cut([box(0, 0, 100, 100), box(0, 0, 100, 100)]), /nothing/);
  clean('bitten', scrollwork([box(0, 0, 900, 600), round(880, 300, 130), round(300, 10, 90)], { composed: true, seed: 1 }));
  for (const r of [50, 70, 100]) assert.equal(axisOf(cut([box(0, 0, 900, 600), round(300, 0, r), round(900, 300, 90)])), null, `a panel bitten ${r} deep on one side only is not the same on both`);
});

test('no spiral is bent out of its curve to fit: something else is done', () => {
  const plate = cut([[[0, 0], [900, 0], [900, 600], [0, 600]], round(880, 300, 130), round(300, 10, 90)]);
  const bent = o => Math.max(...o.forms.map(deformed)), forced = scrollwork(plate, { composed: true, seed: 1, axis: { c: [437, 310], angle: 0, off: 0.0226 } });
  for (const o of [scrollwork(plate, { composed: true, seed: 1 }), forced, scrollwork([[[42, 70], [315, 228], [670, 46], [734, 608], [55, 616]]], { composed: true, seed: 1 }), scrollwork([[[0, 900], [430, 0], [900, 900]]], { composed: true, seed: 1 })]) assert.ok(bent(o) < TRUE, bent(o));
  const one = forced.forms.find(f => f.lead && f.pure); one.line = one.line.map(([x, y]) => [x * 1.06, y]);
  assert.ok(review(forced).faults.bent, 'and the review sees one that is');
});
