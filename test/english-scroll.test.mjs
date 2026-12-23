// The English scroll router (build/english-scroll.mjs) on shapes chosen to be awkward, and on random ones.
// node test/english-scroll.test.mjs
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { englishScroll, inside, edgeDistance } from '../build/english-scroll.mjs';
import { review, reviewAll } from '../build/scroll-review.mjs';

const random = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const blob = (rnd, n, scale) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, r = scale * (0.15 + 0.85 * rnd());
  return [r * Math.cos(a), r * Math.sin(a)];
});
const round = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i / n * 2 * Math.PI), y + r * Math.sin(i / n * 2 * Math.PI)]);

function check(name, shape, options) {
  const out = englishScroll(shape, options), { svg, stats, plan, strokes } = out;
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
  // Every leaf whole, clear of the border, on its stem, its tip in sight.
  const { faults, notes } = review(out);
  for (const kind of ['border', 'hidden', 'through', 'loose', 'kink']) assert.equal(faults[kind], 0, `${name}: ${notes[0]}`);
  assert.ok(strokes.length > nodes.length, `${name}: no leaves`);
  return stats;
}

const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
const scaled = (k, dx = 0, dy = 0) => square.map(([x, y]) => [x * k + dx, y * k + dy]);
// [name, shape, how much must be covered, options]: independent, so shared out between a few threads.
const jobs = [
  ['fine', square, 0.7, { size: 5 }],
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
  const working = Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: i });
    let got = null;
    worker.on('message', m => { got = m; });
    worker.on('error', fail);
    worker.on('exit', code => (code || !got ? fail(new Error(`thread ${i} stopped, code ${code}`)) : done(got)));
  })));
  const { total, notes } = reviewAll(); // while the threads work
  const results = (await working).flat();
  assert.equal(results.length, jobs.length, 'a shape was not checked');
  const fine = results.find(r => r.name === 'fine');
  assert.ok(fine.scrolls > 100);
  assert.equal(englishScroll(square, { seed: 4 }).svg, englishScroll(square, { seed: 4 }).svg);
  assert.notEqual(englishScroll(square, { seed: 4 }).svg, englishScroll(square, { seed: 5 }).svg);
  for (const bad of [[], [[0, 0], [1, 1]], [[0, 0], [1, 1], [2, 2]], [[0, 0], [1, NaN], [2, 0]]]) assert.throws(() => englishScroll(bad), /english-scroll/);
  // No worse on the review's own shapes than the best so far (npm run scroll:review).
  const best = JSON.parse(readFileSync(new URL('./scroll-review.json', import.meta.url), 'utf8'));
  for (const [kind, was] of Object.entries(best)) {
    const worse = kind === 'covered' ? total[kind] < was - 0.01 : total[kind] > was + (kind === 'bare' ? 0.01 : 0);
    assert.ok(!worse, `the scroll is worse than it was: ${kind} ${total[kind]}, was ${was}. ${notes.find(n => n.includes(kind)) ?? ''}`);
  }
  // And it has eyes: fills spoiled on purpose are found out.
  const spoil = (kind, change) => { const out = englishScroll(square, { size: 20 }); change(out.strokes); assert.ok(review(out).faults[kind] > 0, `the review does not see it: ${kind}`); };
  const shift = (s, d) => { s.st.spine = s.st.spine.map(([x, y]) => [x + d, y]); };
  spoil('border', all => shift(all[0], 100));
  spoil('loose', all => shift(all[0], 15));
  spoil('hidden', all => { // a tip put under a stem
    const s = all[0], [x, y] = all.at(-1).st.spine[60], [u, v] = s.st.spine.at(-1);
    s.st.spine = s.st.spine.map(p => [p[0] + x - u, p[1] + y - v]);
  });
  spoil('through', all => { const s = all.find(s => s.kind === 'inner'); s.st.w = s.st.w.map(w => w * 3); });
  spoil('kink', all => { const l = all.at(-1).st.left; l[50] = [-l[50][1], l[50][0]]; });
  const low = Math.min(...results.map(r => r.covered));
  console.log(`english scroll: ${results.length} shapes filled, ${(low * 100).toFixed(0)}% covered at the least; ${fine.scrolls} scrolls in the finest`);
} else {
  parentPort.postMessage(jobs.filter((_, i) => i % THREADS === workerData).map(([name, shape, least, options]) => {
    const { covered, scrolls } = check(name, shape, options);
    assert.ok(covered > least, `${name}: only ${covered.toFixed(2)} covered`);
    return { name, covered, scrolls };
  }));
}
