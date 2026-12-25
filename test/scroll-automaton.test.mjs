import test from 'node:test';
import assert from 'node:assert/strict';
import { sheet, plant, prune, step, plates, forms, RULE } from '../build/scroll-automaton.mjs';

const W = 80, H = 50, edge = (x, y) => Math.min(x, y, W - 1 - x, H - 1 - y) + 0.5, eyes = s => [...s.size].flatMap((r, i) => (r ? [{ i, r, x: i % W, y: Math.floor(i / W) }] : []));
const grown = (steps, seed = 1, options) => { const s = sheet(W, H, edge, seed); assert.ok(plant(s, 40, 25)); for (let i = 0; i < steps; i++) step(s, options); return s; };
const clear = (s, about) => { const all = eyes(s).filter(e => e.r > RULE.scroll); all.forEach((a, n) => all.slice(n + 1).forEach(b => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 1e-3, about))); };

test('no scroll buds into another or over the edge, at any time', () => {
  const s = sheet(W, H, edge, 3); plant(s, 40, 25);
  for (let t = 0; t < 400; t++) { step(s); if (t % 8 === 0) { clear(s, `at step ${t}`); for (const e of eyes(s)) assert.ok(e.r <= edge(e.x, e.y) + 1e-3); } }
});
test('from one seed it covers the sheet, and it neither dies out nor turns to small things', () => {
  for (const seed of [1, 2, 3]) {
    const s = grown(120, seed);
    for (let t = 0; t < 1500; t++) { step(s); if (t % 100 === 0) { const big = eyes(s).filter(e => e.r > RULE.scroll), share = big.reduce((a, e) => a + Math.PI * e.r ** 2, 0) / (W * H); assert.ok(share > 0.25, `scrolls stand on ${share.toFixed(2)} of the sheet at step ${t}`); assert.ok(big.some(e => e.r > 5), 'large ones among them'); } }
  }
});
test('without withering it settles, and stays as it is', () => {
  const s = grown(400, 2, { withers: false }), was = s.size.slice();
  for (let i = 0; i < 40; i++) step(s, { withers: false });
  assert.deepEqual(s.size, was);
});
test('each cell goes by its neighbours alone: what is far off makes no difference', () => {
  const a = sheet(160, 50, () => 99, 1), b = sheet(160, 50, () => 99, 1), far = 2 * (3 * RULE.most + 2);
  plant(a, 20, 25); plant(b, 20, 25); plant(b, 150, 25);
  step(a); step(b);
  for (let t = 0; t < 6; t++) { step(a); step(b); }
  for (let y = 0; y < 50; y++) for (let x = 0; x < 150 - far; x++) assert.equal(a.size[y * 160 + x], b.size[y * 160 + x]);
});
test('bare ground stays bare, and what is pruned grows back', () => {
  const s = sheet(W, H, edge); for (let i = 0; i < 20; i++) step(s);
  assert.equal(eyes(s).length, 0);
  const g = grown(80); assert.ok(prune(g, 40, 25, 9)); const left = eyes(g).length;
  for (let i = 0; i < 60; i++) step(g, { withers: false });
  assert.ok(eyes(g).length > left); clear(g, 'grown back');
});
test('everything on the sheet can be drawn', () => {
  const p = plates(), list = forms(grown(100), p);
  assert.ok(list.length > 30);
  for (const f of list) { assert.ok(f.plate.body && f.plate.marks && !/NaN/.test(f.plate.body + f.plate.marks)); assert.ok([f.x, f.y, f.r, f.turn].every(Number.isFinite)); }
});
