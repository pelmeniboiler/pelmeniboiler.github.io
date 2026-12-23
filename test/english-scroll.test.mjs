// The English scroll router (build/english-scroll.mjs) on shapes chosen to be awkward, and on random ones.
// node test/english-scroll.test.mjs
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { wings } from '../build/scroll-wings.mjs';
import { englishScroll, inside, MOTIF_NAMES } from '../build/english-scroll.mjs';
import { textPath } from '../build/text-path.mjs';
import { readPath, readSvg, signedArea } from '../build/svg-shape.mjs';
import { review, reviewAll } from '../build/scroll-review.mjs';

const random = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const blob = (rnd, n, scale) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, r = scale * (0.15 + 0.85 * rnd());
  return [r * Math.cos(a), r * Math.sin(a)];
});
const round = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i / n * 2 * Math.PI), y + r * Math.sin(i / n * 2 * Math.PI)]);

function check(name, shape, options) {
  const out = englishScroll(shape, options), { svg, stats, forms } = out;
  assert.ok(stats.scrolls > 0, `${name}: no scrolls`);
  assert.ok(!/NaN|Infinity|undefined/.test(svg), `${name}: a bad number in the SVG`);
  for (const f of forms) if (f.parent) assert.ok(f.parent.id < f.id, `${name}: a child before its parent`);
  // Every form whole and on its own ground, springing from a back, every scroll coiled the other way from its parent.
  const { faults, notes } = review(out);
  for (const kind of ['border', 'over', 'loose', 'same', 'kink', 'bent', 'small']) assert.equal(faults[kind], 0, `${name}: ${notes[0]}`);
  // Round a hole, a scroll or a flower with that hole at its middle, and nothing of either in it.
  const eyes = forms.filter(f => f.eye);
  if (options?.eyes === 0) assert.equal(eyes.length, 0, `${name}: a hole was not left plain`); else if (options?.eyes) assert.ok(eyes.length >= options.eyes, `${name}: only ${eyes.length} holes grown round`);
  for (const f of eyes) if (f.name === 'feathers') assert.ok(f.outline.every(p => !inside([f.open], ...p)), `${name}: feathers lie in the hole they go round`); else for (const [x, y] of f.outline) assert.ok(Math.hypot(x - f.eye.c[0], y - f.eye.c[1]) >= f.eye.reach(x - f.eye.c[0], y - f.eye.c[1]) * 0.999, `${name}: a form runs into the hole it goes round`);
  return stats;
}

const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
const mark = readFileSync(new URL('../logo/shzh.svg', import.meta.url), 'utf8'), O = 'M50 0A50 50 0 1 0 50 100 50 50 0 1 0 50 0zM50 12A38 38 0 1 1 50 88 38 38 0 1 1 50 12z';
const scaled = (k, dx = 0, dy = 0) => square.map(([x, y]) => [x * k + dx, y * k + dy]);
// [name, shape, how much must be covered, options]: independent, so shared out between a few threads.
const jobs = [
  ['fine', square, 0.7, { size: 5 }],
  ['ribbon', [[0, 0], [300, 0], [300, 4], [0, 4]], 0.6],
  ['square', square, 0.7],
  ['square, wound the other way', [...square].reverse(), 0.7],
  ['tiny units', scaled(1e-5, 3, -7), 0.7],
  ['huge units', scaled(1e7), 0.7],
  ['hole', [round(0, 0, 50, 90), round(5, 5, 20, 40)], 0.7],
  ['two islands', [square, scaled(1, 150)], 0.7],
  ['spike', [[0, 0], [1000, 30], [0, 60]], 0.6],
  ['bow tie', [[0, 0], [100, 100], [100, 0], [0, 100]], 0.7],
  ['one scroll', square, 0.6, { size: 1000 }],
  ['a logo inside', [[0, 0], [150, 0], [150, 100], [0, 100]], 0.65, { inner: mark }],
  ['a ring inside, and scroll in that', scaled(3), 0.65, { inner: O, innerBox: [60, 60, 180], size: 26 }],
  ['inside a logo', readSvg(mark), 0.6, { size: 70 }],
  ['a sharp line round a logo', [[0, 0], [150, 0], [150, 100], [0, 100]], 0.6, { inner: mark, corners: 'sharp', unround: 15 }],
  ['round words', [[0, 0], [200, 0], [200, 100], [0, 100]], 0.6, { inner: textPath('два\nслова', fileURLToPath(new URL('../styles/fonts/EBGaramond.ttf', import.meta.url))), corners: 'sharp' }],
  ['a coastline', [Array.from({ length: 4000 }, (_, i) => { const t = (i / 4000) * 2 * Math.PI; let r = 40; for (let k = 1; k < 10; k++) r += (9 / 2 ** (k * 0.75)) * Math.sin(2 ** k * t + k * k); return [r * Math.cos(t), r * Math.sin(t)]; })], 0.7, { size: 9 }],
  ['fur', [Array.from({ length: 300 }, (_, i) => { const a = (i / 300) * 2 * Math.PI, r = i % 2 ? 30 : 49; return [r * Math.cos(a), r * Math.sin(a)]; })], 0.45, { size: 9 }],
  ['screws and an opening', [scaled(1).map(([x, y]) => [x * 1.5, y]), round(75, 50, 22, 80), round(24, 24, 5, 40), round(126, 24, 4, 40), round(24, 76, 3, 30), [[118, 70], [130, 70], [130, 82], [118, 82]], round(104, 86, 2, 20)], 0.6, { size: 18, eyes: 4 }],
  ['odd holes', [scaled(1.6), Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5, r = i % 2 ? 8 : 20; return [45 + r * Math.cos(a), 45 + r * Math.sin(a)]; }), [[90, 30], [130, 30], [130, 42], [102, 42], [102, 70], [90, 70]], [[60, 100], [80, 100], [80, 120], [60, 120]], round(118, 112, 11, 60)], 0.55, { size: 20, eyes: 4 }],
  ['a logo in feathers', scaled(3), 0.6, { inner: mark, holes: 'feathers', eyes: 1, size: 30 }],
  ['holes left plain', [square, round(50, 50, 8, 40)], 0.6, { size: 18, holes: 'plain', eyes: 0 }],
  ['leaves alone', square, 0.7, { motifs: [] }],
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
  // Something inside: drawn as it is, all of it, with nothing on it; and refused if it can't be.
  const round8 = [round(50, 50, 22, 40), round(50, 50, 12, 30)], held = englishScroll(square, { inner: round8 });
  assert.ok(held.forms.every(f => f.body.every(([x, y]) => Math.abs(Math.hypot(x - 50, y - 50) - 17) > 5)), 'scroll over what is inside');
  assert.throws(() => englishScroll(square, { inner: round8, innerBox: [80, 80, 44] }), /wholly inside/);
  assert.throws(() => englishScroll(square, { inner: '<svg><path transform="scale(2)" d="M0 0h9v9z"/></svg>' }), /transforms/);
  // An opening is never left blank, however small beside a scroll.
  const small = englishScroll(square, { size: 20, inner: [round(50, 50, 15, 60), round(50, 50, 10, 60)] });
  assert.ok(inside(small.plan.rings, 50, 50) && small.forms.some(f => f.body.every(([x, y]) => Math.hypot(x - 50, y - 50) < 10)), 'an opening is left blank');
  // A square's line is a square, if sharp; and words the font hasn't the letters for are refused.
  const boxed = englishScroll(square, { inner: [scaled(0.4, 30, 30)], corners: 'sharp', halo: 2 }).plan.rings[1];
  for (const x of [28, 72]) for (const y of [28, 72]) assert.ok(boxed.some(p => Math.hypot(p[0] - x, p[1] - y) < 0.1), `no sharp corner at ${x}, ${y}`);
  assert.throws(() => textPath('漢字', fileURLToPath(new URL('../styles/fonts/FrankRuhl.ttf', import.meta.url))), /not every letter/);
  assert.throws(() => englishScroll(square, { motifs: ['dragon'] }), /no motif/);
  assert.deepEqual(readPath('M1 1h2v2H1zm5 5l1 0 0 1z').map(r => r.length), [4, 3]);
  assert.ok(Math.abs(Math.abs(signedArea(readPath('M0 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0z', 1e-3)[0])) - 25 * Math.PI) < 0.05, 'an arc is not round');
  // Every motif is used, each kind held apart from its own.
  const some = englishScroll(square, { size: 9, motifs: MOTIF_NAMES }).forms.filter(f => MOTIF_NAMES.includes(f.name));
  assert.ok(!englishScroll(square, { size: 9 }).forms.some(f => f.name === 'wings'), 'wings are drawn unasked');
  assert.deepEqual([...new Set(some.map(f => f.name))].sort(), [...MOTIF_NAMES].sort());
  for (const f of some) assert.ok(some.every(o => o === f || o.name !== f.name || Math.hypot(o.at[0] - f.at[0], o.at[1] - f.at[1]) > 9 * 1.6), 'two of a kind side by side');
  // No scroll is squashed by the hole in its eye: that is a third of it across, or little more.
  for (let seed = 1; seed < 7; seed++) for (const f of englishScroll([square, round(50, 50, 4 + seed, 40)], { size: 20, seed }).forms) if (f.eye && f.kind === 'scroll') assert.ok(f.eye.most <= f.r * 0.36001, 'an eye too wide for its scroll');
  // Seven wings, alike but turned, not mirrored.
  const { outline: w } = wings({ detail: 0.03 }), n = w.length / 7, turned = w.slice(n, 2 * n);
  assert.ok(Number.isInteger(n) && turned.every(([o, a], i) => Math.abs(o - w[i][0]) < 1e-9 && Math.abs(a - w[i][1] - (2 * Math.PI) / 7) < 1e-9), 'the wings differ');
  // No worse on the review's own shapes than the best so far (npm run scroll:review).
  const best = JSON.parse(readFileSync(new URL('./scroll-review.json', import.meta.url), 'utf8'));
  for (const [kind, was] of Object.entries(best)) {
    const worse = kind === 'covered' ? total[kind] < was - 0.01 : total[kind] > was + (kind === 'bare' ? 0.01 : 0);
    assert.ok(!worse, `the scroll is worse than it was: ${kind} ${total[kind]}, was ${was}. ${notes.find(n => n.includes(kind)) ?? ''}`);
  }
  // And it has eyes: fills spoiled on purpose are found out.
  const spoil = (kind, change) => { const out = englishScroll(square, { size: 20 }); change(out.forms); assert.ok(review(out).faults[kind] > 0, `the review does not see it: ${kind}`); };
  const shift = (f, d) => { f.body = f.body.map(([x, y]) => [x + d, y]); };
  const child = all => all.find(f => f.parent && f.kind === 'scroll');
  spoil('border', all => shift(all[0], 60));
  spoil('over', all => shift(all[1], 8));
  spoil('loose', all => { child(all).foot[0] += 12; });
  spoil('same', all => { const f = child(all); f.dir = f.parent.dir; });
  spoil('kink', all => { const f = child(all).foot; [f[2], f[3]] = [-f[3], f[2]]; });
  spoil('bent', all => { const l = all[0].line; for (let i = 40; i < 70; i++) l[i] = [l[40][0] + ((l[70][0] - l[40][0]) * (i - 40)) / 30, l[40][1] + ((l[70][1] - l[40][1]) * (i - 40)) / 30]; });
  spoil('small', all => { all[0].r /= 9; });
  // Nothing is drawn finer than the detail asked for: a coarse tool gets fewer forms, not smaller ones.
  const coarse = englishScroll(square, { size: 20, detail: 1.2 }), fineTool = englishScroll(square, { size: 20 });
  assert.ok(coarse.forms.length < fineTool.forms.length && review(coarse).faults.small === 0, 'the detail is not minded');
  // And no two scrolls of a fill are the same scroll.
  const looks = fineTool.forms.filter(f => f.kind === 'scroll').map(f => f.line.filter((_, i) => i % 20 === 0).map(([x, y], _, l) => (Math.hypot(x - l[0][0], y - l[0][1]) / f.r).toFixed(2)).join());
  assert.equal(new Set(looks).size, looks.length, 'the same scroll twice');
  // A leaf's veins lie in the leaf, and come out of the dark: each starts at a cut or at the leaf's own edge.
  const close = (p, lines) => Math.min(...lines.flatMap(l => l.map((a, i) => {
    const b = l[(i + 1) % l.length], d = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = d ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / d)) : 0;
    return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1]));
  })));
  let shaded = 0;
  for (const f of fineTool.forms.filter(f => f.kind === 'leaf')) for (const v of f.veins) {
    shaded++;
    assert.ok(v.filter(p => inside([f.outline], ...p)).length > v.length * 0.85, 'a vein runs out of its leaf');
    assert.ok(close(v[0], [f.outline, ...f.cuts]) < fineTool.stats.detail * 1.25, 'a vein starts in the light');
  }
  assert.ok(shaded > 20, 'the leaves are not shaded');
  const low = Math.min(...results.map(r => r.covered));
  console.log(`english scroll: ${results.length} shapes filled, ${(low * 100).toFixed(0)}% covered at the least; ${fine.scrolls} scrolls in the finest`);
} else {
  parentPort.postMessage(jobs.filter((_, i) => i % THREADS === workerData).map(([name, shape, least, options]) => {
    const { covered, scrolls } = check(name, shape, options);
    assert.ok(covered > least, `${name}: only ${covered.toFixed(2)} covered`);
    return { name, covered, scrolls };
  }));
}
