// The English scroll router (build/english-scroll.mjs) on shapes chosen to be awkward, and on random ones.
// node test/english-scroll.test.mjs
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { englishScroll, inside, edgeDistance } from '../build/english-scroll.mjs';

const random = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const blob = (rnd, n, scale) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, r = scale * (0.15 + 0.85 * rnd());
  return [r * Math.cos(a), r * Math.sin(a)];
});
const round = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i / n * 2 * Math.PI), y + r * Math.sin(i / n * 2 * Math.PI)]);

function check(name, shape, options) {
  const { svg, routes, stats, plan, leaves } = englishScroll(shape, options);
  const { nodes, rings, edges, size, margin, gap } = plan;
  const e = size * 1e-6;
  assert.ok(stats.scrolls > 0, `${name}: no scrolls`);
  assert.ok(!/NaN|Infinity|undefined/.test(svg), `${name}: a bad number in the SVG`);
  for (const n of nodes) {
    assert.ok(inside(rings, n.x, n.y), `${name}: a scroll outside the shape`);
    assert.ok(edgeDistance(edges, n.x, n.y) >= n.r + margin - e, `${name}: a scroll over the edge`);
    if (n.parent) {
      assert.ok(n.parent.id < n.id, `${name}: a child before its parent`);
      assert.ok(Math.abs(Math.hypot(n.x - n.parent.x, n.y - n.parent.y) - n.r - n.parent.r) < e, `${name}: a child adrift`);
      assert.equal(n.dir, -n.parent.dir, `${name}: a child turning its parent's way`);
    }
    for (const o of nodes) {
      if (o.id >= n.id) break;
      const room = n.parent === o ? 0 : gap;
      assert.ok(Math.hypot(n.x - o.x, n.y - o.y) >= n.r + o.r + room - e, `${name}: two scrolls overlap`);
    }
  }
  for (const r of routes) {
    for (let i = 0; i < r.points.length; i++) {
      const [x, y] = r.points[i];
      assert.ok(inside(rings, x, y), `${name}: a stem outside the shape`);
      if (i < 2 || r.leaf) continue; // no kinks: a stem never turns sharply from one step to the next
      const [ax, ay] = r.points[i - 2], [bx, by] = r.points[i - 1];
      const turn = Math.atan2((bx - ax) * (y - by) - (by - ay) * (x - bx), (bx - ax) * (x - bx) + (by - ay) * (y - by));
      assert.ok(Math.abs(turn) < 0.9, `${name}: a kink of ${turn.toFixed(2)} at step ${i} of stem ${r.id}`);
    }
  }
  // Every leaf whole, clear of the border, and its tip on ground of its own.
  leaves.forEach((leaf, i) => {
    for (const [x, y] of leaf) {
      assert.ok(inside(rings, x, y) && edgeDistance(edges, x, y) > margin * 0.5, `${name}: leaf ${i} reaches the border`);
    }
    const [x, y] = leaf[leaf.length / 2];
    leaves.forEach((other, j) => {
      if (i === j || Math.hypot(other[0][0] - x, other[0][1] - y) > size * 2.5) return; // none is longer than 1.45
      assert.ok(!inside([other], x, y), `${name}: the tip of leaf ${i} is under leaf ${j}`);
    });
  });
  return stats;
}

const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
const scaled = (k, dx = 0, dy = 0) => square.map(([x, y]) => [x * k + dx, y * k + dy]);
// [name, shape, how much must be covered, options]: independent, so shared out between a few threads.
const jobs = [
  ['fine', square, 0.7, { size: 2.5 }],
  ['ribbon', [[0, 0], [1000, 0], [1000, 4], [0, 4]], 0.6],
  ['square', square, 0.7],
  ['square, wound the other way', [...square].reverse(), 0.7],
  ['tiny units', scaled(1e-5, 3, -7), 0.7],
  ['huge units', scaled(1e7), 0.7],
  ['hole', [round(0, 0, 50, 90), round(5, 5, 20, 40)], 0.7],
  ['two islands', [square, scaled(1, 150)], 0.7],
  ['spike', [[0, 0], [1000, 30], [0, 60]], 0.6],
  ['bow tie', [[0, 0], [100, 100], [100, 0], [0, 100]], 0.7],
  ['one scroll', square, 0.6, { size: 1000 }],
];
for (let seed = 1; seed <= 20; seed++) {
  const rnd = random(seed * 7919);
  jobs.push([`blob ${seed}`, blob(rnd, 3 + Math.floor(rnd() * 25), 10 ** (rnd() * 6 - 3)), 0.5, { seed }]);
}

const THREADS = 3;
if (isMainThread) {
  const results = (await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: i });
    let got = null;
    worker.on('message', m => { got = m; });
    worker.on('error', fail);
    worker.on('exit', code => (code || !got ? fail(new Error(`thread ${i} stopped, code ${code}`)) : done(got)));
  })))).flat();
  assert.equal(results.length, jobs.length, 'a shape was not checked');
  const fine = results.find(r => r.name === 'fine');
  assert.ok(fine.scrolls > 300);
  assert.equal(englishScroll(square, { seed: 4 }).svg, englishScroll(square, { seed: 4 }).svg);
  assert.notEqual(englishScroll(square, { seed: 4 }).svg, englishScroll(square, { seed: 5 }).svg);
  for (const bad of [[], [[0, 0], [1, 1]], [[0, 0], [1, 1], [2, 2]], [[0, 0], [1, NaN], [2, 0]]]) assert.throws(() => englishScroll(bad), /english-scroll/);
  const low = Math.min(...results.map(r => r.covered));
  console.log(`english scroll: ${results.length} shapes filled, ${(low * 100).toFixed(0)}% covered at the least; ${fine.scrolls} scrolls in the finest`);
} else {
  parentPort.postMessage(jobs.filter((_, i) => i % THREADS === workerData).map(([name, shape, least, options]) => {
    const { covered, scrolls } = check(name, shape, options);
    assert.ok(covered > least, `${name}: only ${covered.toFixed(2)} covered`);
    return { name, covered, scrolls };
  }));
}
