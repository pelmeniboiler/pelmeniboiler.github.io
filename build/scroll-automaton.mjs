// Scroll as a cellular automaton. There is no plan and no list of forms: a sheet of cells, every one under the same rule, all
// changed at once, each by what it can see of the cells no further off than two large scrolls are wide.
//
//   a cell is bare, or the eye of a scroll: how large that is to be, which way it turns, where its foot is, and its age
//   it buds      when it is bare and rested, has room, and a grown scroll is near enough to spring from. It is as large as
//                its room, turns the other way from the one it springs from, and has its foot where they touch. Where two
//                cells would bud into each other the larger does, and a cell with little room waits longer than one with much,
//                so that large scrolls come first and small things fill what they leave
//   it grows     from the eye outward. A growth spiral that turns as it swells runs along its own line, so none is ever bent
//   it gives way when it is only a flower, a bud or the like, and a scroll buds over it: a scroll doesn't see them at all,
//                and nothing springs from them. Without this, small things take all the ground there is
//   it lays its  long stem two steps after it buds, if there is room for one beside what else has budded; or else keeps a short one
//   it withers   when it is old, if scrolls wither at all, back into its eye; and the ground it stood on rests for a while
import { engraveScroll, lineRadius, outline, share, FEET, DEG } from './scroll-anatomy.mjs';
import { motif } from './scroll-motifs.mjs';

const { min, max, abs, floor, ceil, sin, cos, hypot, atan2, PI, sqrt, log } = Math;
export const RULE = { most: 8, scroll: 2.1, least: 0.95, ripe: 5, grown: 9, life: 110, gone: 7, rest: 4, wait: 1.3 }; // sizes in cells, times in steps
const PHI = (1 + sqrt(5)) / 2;

// Chance that a cell can work out by itself: from where it is and what the time is.
const chance = (i, t, s) => { let h = (i * 374761393 + t * 668265263 + s * 974634777) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// room(x, y): how far a cell is from the edge of the shape, in cells; less than nothing outside it.
export function sheet(w, h, room = () => Infinity, seed = 1) {
  const n = w * h, s = { w, h, seed, time: 0, room: new Float32Array(n), size: new Float32Array(n), hand: new Int8Array(n), foot: new Float32Array(n), stem: new Uint8Array(n), age: new Int16Array(n), end: new Int16Array(n), rest: new Int16Array(n), wait: new Int16Array(n) };
  for (let i = 0; i < n; i++) s.room[i] = room(i % w, floor(i / w));
  return s;
}
export function plant(s, x, y, size = RULE.most, hand = 1) {
  const i = floor(y) * s.w + floor(x), { gap } = around(s, RULE.most * 2, RULE.scroll);
  const fits = min(size, s.room[i], gap[i]);
  if (!(fits > RULE.scroll)) return false;
  s.size[i] = fits; s.hand[i] = hand; s.foot[i] = roomiest(s, i, fits, hand); s.stem[i] = 0; s.age[i] = 1; s.end[i] = 0; s.rest[i] = 0;
  return true;
}
// One planted by hand springs from nothing: its foot goes where there is most room for its stem.
const roomiest = (s, i, r, hand) => {
  const x = i % s.w, y = floor(i / s.w), from = chance(i, s.time, 5) * 2 * PI, tip = a => { const u = floor(x + 1.75 * r * cos(a) + 0.5), v = floor(y + 1.75 * r * sin(a) + 0.5); return u < 0 || v < 0 || u >= s.w || v >= s.h ? -Infinity : min(s.room[v * s.w + u], 2); };
  let best = from, most = -Infinity;
  for (let k = 0; k < 24; k++) { const a = from + (k * PI) / 12, room = min(tip(a), tip(a - hand * 0.5)); if (room > most) { most = room; best = a; } }
  return best;
};
// Pulls up whatever stands within r of there; the ground is ready at once.
export function prune(s, x, y, r) {
  let had = false;
  for (let i = 0; i < s.size.length; i++) if (s.size[i] && hypot((i % s.w) - x, floor(i / s.w) - y) < max(r, s.size[i] * 0.8)) { s.size[i] = 0; s.rest[i] = 0; had = true; }
  return had;
}
// Where a scroll's long stem lies, as a circle: that ground is its too.
const LIES = -52, BACK = FEET[1];
const stemOf = (s, i) => { const a = s.foot[i] + s.hand[i] * (LIES - BACK) * DEG, r = s.size[i], d = r * lineRadius(LIES) * 0.86; return [(i % s.w) + d * cos(a), floor(i / s.w) + d * sin(a), r * 0.3]; };
// What each cell sees: how far it is to the nearest scroll's edge, which that is, and whether a withering one stands over it.
function around(s, reach, least = 0) {
  const { w, h, size, end } = s, gap = new Float32Array(w * h).fill(Infinity), of = new Int32Array(w * h).fill(-1), under = new Uint8Array(w * h);
  for (let i = 0; i < size.length; i++) {
    if (!(size[i] > least)) continue;
    const own = [i % w, floor(i / w), size[i]];
    for (const [x, y, r] of s.stem[i] ? [own, stemOf(s, i)] : [own]) {
      const far = ceil(r + reach);
      for (let v = max(0, floor(y - far)); v <= min(h - 1, y + far); v++) for (let u = max(0, floor(x - far)); u <= min(w - 1, x + far); u++) {
        const d = hypot(u - x, v - y) - r, k = v * w + u;
        if (d < gap[k]) { gap[k] = d; of[k] = i; }
        if (end[i] && d < 0) under[k] = 1;
      }
    }
  }
  return { gap, of, under };
}

export function step(s, { withers = true } = {}) {
  const { w, h, room, size, hand, foot, stem, age, end, rest, wait, seed } = s, t = ++s.time, { gap, of, under } = around(s, RULE.most + 1, RULE.scroll), all = around(s, RULE.scroll + 1).gap, offer = new Float32Array(w * h), key = new Float32Array(w * h), would = [], born = [], lay = [];
  for (let i = 0; i < size.length; i++) {
    if (size[i] > RULE.scroll || room[i] < RULE.least) continue;
    if (under[i]) { rest[i] = RULE.rest; wait[i] = 0; continue; }
    if (rest[i]) { rest[i]--; continue; }
    const from = of[i];
    let can = min(gap[i], room[i], RULE.most);
    if (can <= RULE.scroll) can = size[i] ? 0 : min(can, all[i]);
    if (from < 0 || can < RULE.least || (can > RULE.scroll && gap[i] - can > can * 0.45 + 0.5) || age[from] < RULE.ripe || end[from]) { wait[i] = 0; continue; }
    if (++wait[i] < (RULE.most - can) * RULE.wait) continue;
    offer[i] = can; key[i] = can + chance(i, t, seed) * 0.9; would.push(i);
  }
  for (const i of would) {
    const x = i % w, y = floor(i / w), far = ceil(offer[i] + RULE.most);
    let first = true;
    for (let v = max(0, y - far); first && v <= min(h - 1, y + far); v++) for (let u = max(0, x - far); u <= min(w - 1, x + far); u++) { const k = v * w + u; if (key[k] > key[i] && hypot(u - x, v - y) < offer[k] + offer[i]) { first = false; break; } }
    if (first) born.push(i);
  }
  // What a scroll has budded over is gone.
  for (const i of born) if (offer[i] > RULE.scroll) for (let y = floor(i / w), v = max(0, y - 10); v <= min(h - 1, y + 10); v++) for (let x = i % w, u = max(0, x - 10); u <= min(w - 1, x + 10); u++) { const k = v * w + u; if (size[k] && size[k] <= RULE.scroll && hypot(u - x, v - y) < offer[i] + size[k] * 0.6) size[k] = 0; }
  for (let i = 0; i < size.length; i++) {
    if (!size[i]) continue;
    if (++age[i] === 3 && size[i] > RULE.scroll) lay.push(i);
    if (end[i]) { if (++end[i] > RULE.gone) { size[i] = 0; rest[i] = RULE.rest; } } else if (withers && age[i] > RULE.life * (0.7 + 0.6 * chance(i, 0, seed))) end[i] = 1;
  }
  // Two steps on, when it can see what has budded beside it, a scroll lays a long stem if there is room for one.
  const roomy = lay.filter(i => {
    const [x, y, r] = stemOf(s, i), k = floor(y + 0.5) * w + floor(x + 0.5), far = ceil(r * 1.2 + RULE.most * 1.6);
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1 || room[k] < r * 1.1) return false;
    for (const [t, out] of [[BACK, 1], [BACK - 30, 1.02]]) { const a = foot[i] + hand[i] * (t - BACK) * DEG, d = size[i] * lineRadius(t) * out, u = floor((i % w) + d * cos(a) + 0.5), v = floor(floor(i / w) + d * sin(a) + 0.5); if (u < 0 || v < 0 || u >= w || v >= h || room[v * w + u] < 0.5) return false; } // its end keeps inside the shape too
    for (let v = max(0, floor(y - far)); v <= min(h - 1, y + far); v++) for (let u = max(0, floor(x - far)); u <= min(w - 1, x + far); u++) {
      const o = v * w + u; if (o === i || !(size[o] > RULE.scroll)) continue;
      if (hypot(u - x, v - y) < size[o] + r * 0.75) return false;
      if (stem[o]) { const [a, b, q] = stemOf(s, o); if (hypot(a - x, b - y) < q + r) return false; }
    }
    return true;
  });
  for (const i of roomy) stem[i] = 1;
  for (const i of born) {
    const p = of[i], x = i % w, y = floor(i / w);
    size[i] = offer[i]; hand[i] = -hand[p]; foot[i] = atan2(floor(p / w) - y, (p % w) - x); age[i] = 1; end[i] = 0; wait[i] = 0;
    stem[i] = 0;
  }
  return born.length;
}

// ---- how a cell is drawn ----
// The same scrolls and motifs as everywhere, engraved once and only turned, sized and put in their places.
const seeded = n => () => { n = (n * 48271) % 2147483647; return n / 2147483647; };
const text = rings => rings.map(r => 'M' + r.map(p => p.map(v => +v.toFixed(3)).join(' ')).join('L') + 'Z').join('');
const oneWay = p => (p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + x * v - u * y; }, 0) < 0 ? p.slice().reverse() : p);
export function plates() {
  const scrolls = [], small = {};
  for (const [first, more] of [[1, 0], [1, 1], [1, 0], [2, 0], [2, 0], [2, 0]]) for (const fine of [1, 2]) {
    const m = engraveScroll({ pos: (t, h) => [h * cos(t * DEG), h * sin(t * DEG)], detail: fine, tail: FEET[first], first, leaves: share(first, more, seeded(77 + scrolls.length * 13)) }), { line, leaf } = outline(first), left = [], right = [], f = FEET[first], open = log(lineRadius(f) / lineRadius(f + 1)), end = leaf.at(-1), wide = lineRadius(f) - hypot(...end), long = 34; // its stem runs on as it was opening, out to a point
    const stem = side => Array.from({ length: 16 }, (_, i) => { const a = (long * (i + 1)) / 16, h = lineRadius(f) * Math.exp(open * a) - side * wide * (1 - a / long) ** 0.9 * min(1, a / 6 + 1), t = f - a; return [h * cos(t * DEG), h * sin(t * DEG)]; });
    m.centre.forEach(([x, y, full], i, c) => { const a = c[max(0, i - 1)], b = c[min(c.length - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]), k = (full * min(1, i / 60)) / d; left.push([x - (b[1] - a[1]) * k, y + (b[0] - a[0]) * k]); right.push([x + (b[1] - a[1]) * k, y - (b[0] - a[0]) * k]); });
    scrolls.push({ fine, first, body: text([[...stem(0).reverse(), ...line, ...leaf, ...stem(1)]]), marks: text([[...left, ...right.reverse()], ...m.ink, ...m.hair].map(oneWay)), tips: text(m.tips), foot: FEET[first] * DEG, out: lineRadius(FEET[first]) });
  }
  for (const name of ['curl', 'bud', 'blossom', 'berries']) small[name] = [1, 2, 3].map(q => {
    const m = motif(name, q * 7 + 1, 0.05), all = m.outline, mid = [0, 1].map(k => (max(...all.map(p => p[k])) + min(...all.map(p => p[k]))) / 2), r = max(...all.map(p => hypot(p[0] - mid[0], p[1] - mid[1]))), put = p => [(p[0] - mid[0]) / r, (p[1] - mid[1]) / r];
    return { body: text([m.outline.map(put)]), marks: text(m.cuts.map(c => oneWay(c.map(put)))), foot: atan2(-mid[1], -mid[0]) };
  });
  return { scrolls, small };
}
// Every eye on the sheet, as what to draw and where: { plate, x, y, r, turn, hand }, those that spring from others first, so that their feet are under:
export function forms(s, { scrolls, small }) {
  const out = [];
  for (let i = 0; i < s.size.length; i++) {
    if (!s.size[i]) continue;
    const r = s.size[i], hand = s.hand[i], pick = floor(chance(i, 0, 3) * 997), open = min(1, s.age[i] / RULE.grown) * (s.end[i] ? 1 - s.end[i] / (RULE.gone + 1) : 1), swell = 0.18 + 0.82 * open;
    const plate = r > RULE.scroll ? scrolls.filter(p => p.fine === (r > 4.6 ? 1 : 2) && p.first === (s.stem[i] ? 1 : 2))[pick % 3] : small[['bud', 'blossom', 'berries', 'curl', 'bud', 'blossom'][pick % 6]][pick % 3];
    // As it swells by the golden ratio it makes half a turn: so its line only ever runs on.
    const unrolled = r > RULE.scroll ? (log(swell) / log(PHI)) * PI : 0;
    out.push({ plate, x: s.w && i % s.w, y: floor(i / s.w), r: r * swell * (r > RULE.scroll ? 0.95 : 1.3), hand, turn: s.foot[i] - hand * (plate.foot - unrolled), age: s.age[i], scroll: r > RULE.scroll });
  }
  return out.sort((a, b) => a.scroll - b.scroll || a.age - b.age); // the young go under the old
}
