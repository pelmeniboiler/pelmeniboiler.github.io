// Shapes that cross. A hole wholly inside a shape is already a hole; one that runs over its edge takes a bite out of it, and what
// of it lies outside is nothing. Holes that cross each other are one hole. The rest of the scroll need know nothing of it.
const { min, max, hypot } = Math;
const area = r => r.reduce((a, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return a + (x - r[0][0]) * (v - r[0][1]) - (u - r[0][0]) * (y - r[0][1]); }, 0) / 2;
const boxOf = r => r.reduce(([a, b, c, d], [x, y]) => [min(a, x), min(b, y), max(c, x), max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
const holds = (r, x, y) => { let hit = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [c, d] = r[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit; } return hit; };

export function cut(rings) {
  if (rings.length < 2) return rings;
  const boxes = rings.map(boxOf), far = boxes.reduce((n, [a, b, c, d]) => max(n, c - a, d - b), 0), eps = far * 1e-9, sides = rings.map(r => r.map((p, i) => ({ a: p, b: r[(i + 1) % r.length], at: [] })));
  const kin = rings.map((_, i) => i), root = i => { while (kin[i] !== i) i = kin[i]; return i; };
  // Where a side of one meets a side of another; on a side they share, each is parted at the other's ends.
  const meet = (s, t) => {
    const [px, py] = s.a, [qx, qy] = t.a, ux = s.b[0] - px, uy = s.b[1] - py, vx = t.b[0] - qx, vy = t.b[1] - qy, long = hypot(ux, uy), wide = hypot(vx, vy), k = ux * vy - uy * vx, wx = qx - px, wy = qy - py;
    if (Math.abs(k) < 1e-9 * long * wide) {
      if (Math.abs(wx * uy - wy * ux) > eps * long) return false;
      const on = (e, p) => { const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1]; return ((p[0] - e.a[0]) * dx + (p[1] - e.a[1]) * dy) / (dx * dx + dy * dy); };
      const [f, g] = [on(s, t.a), on(s, t.b)]; if (min(max(f, g), 1) - max(min(f, g), 0) < 1e-9) return false;
      for (const [e, o] of [[s, t], [t, s]]) for (const p of [o.a, o.b]) { const h = on(e, p); if (h > 0 && h < 1) e.at.push([h, p]); }
      return true;
    }
    const f = (wx * vy - wy * vx) / k, g = (wx * uy - wy * ux) / k, m = eps / long, n = eps / wide;
    if (f < -m || f > 1 + m || g < -n || g > 1 + n) return false;
    const p = f < m ? s.a : f > 1 - m ? s.b : g < n ? t.a : g > 1 - n ? t.b : [px + ux * f, py + uy * f];
    if (p !== s.a && p !== s.b) s.at.push([f, p]);
    if (p !== t.a && p !== t.b) t.at.push([g, p]);
    return true;
  };
  for (let i = 0; i < rings.length; i++) for (let j = 0; j < i; j++) {
    const [a, b, c, d] = boxes[i], [e, f, g, h] = boxes[j];
    if (a > g || c < e || b > h || d < f) continue;
    for (const s of sides[i]) {
      const x0 = min(s.a[0], s.b[0]) - eps, x1 = max(s.a[0], s.b[0]) + eps, y0 = min(s.a[1], s.b[1]) - eps, y1 = max(s.a[1], s.b[1]) + eps;
      if (x0 > g || x1 < e || y0 > h || y1 < f) continue;
      for (const t of sides[j]) if ((t.a[0] >= x0 || t.b[0] >= x0) && (t.a[0] <= x1 || t.b[0] <= x1) && (t.a[1] >= y0 || t.b[1] >= y0) && (t.a[1] <= y1 || t.b[1] <= y1) && meet(s, t)) kin[root(i)] = root(j);
    }
  }
  const crowds = new Map();
  rings.forEach((_, i) => { const k = root(i); crowds.set(k, [...(crowds.get(k) ?? []), i]); });
  if (crowds.size === rings.length) return rings;
  const key = ([x, y]) => `${Math.round(x / (eps * 20))},${Math.round(y / (eps * 20))}`;
  const left = [...crowds.values()].flatMap(crowd => {
    if (crowd.length < 2) return [rings[crowd[0]]];
    // The largest is the shape, and the others are taken from it; unless it is itself a hole in something, and then they are all one.
    const list = crowd.slice().sort((i, j) => Math.abs(area(rings[j])) - Math.abs(area(rings[i]))), [first, ...rest] = list.map(i => rings[i]);
    const hollow = rings.filter((r, i) => !crowd.includes(i) && holds(r, ...first[0])).length % 2, solid = (x, y) => (hollow ? list.some(i => holds(rings[i], x, y)) : holds(first, x, y) && !rest.some(r => holds(r, x, y)));
    const from = new Map(), seen = new Set(), nudge = far * 1e-7;
    for (const i of list) for (const s of sides[i]) {
      const stops = [[0, s.a], ...s.at.sort((p, q) => p[0] - q[0]), [1, s.b]];
      for (let k = 1; k < stops.length; k++) {
        let [p, q] = [stops[k - 1][1], stops[k][1]]; const [n, m] = [key(p), key(q)], long = hypot(q[0] - p[0], q[1] - p[1]);
        if (n === m || seen.has(`${n} ${m}`) || seen.has(`${m} ${n}`)) continue;
        seen.add(`${n} ${m}`);
        const x = (p[0] + q[0]) / 2, y = (p[1] + q[1]) / 2, u = (-(q[1] - p[1]) / long) * nudge, v = ((q[0] - p[0]) / long) * nudge, left = solid(x + u, y + v), right = solid(x - u, y - v);
        if (left === right) continue;
        if (!left) [p, q] = [q, p]; // the shape is on its left
        const at = key(p); from.set(at, [...(from.get(at) ?? []), { p, q, to: key(q) }]);
      }
    }
    const out = [];
    for (const [start, ways] of from) while (ways.length) {
      const ring = []; let at = start, was = null;
      do {
        const on = from.get(at); if (!on?.length) break;
        // Where several meet, round the sharpest way, so that two parts which only touch stay two.
        const turn = e => { if (!was) return 0; const a = [was.q[0] - was.p[0], was.q[1] - was.p[1]], b = [e.q[0] - e.p[0], e.q[1] - e.p[1]]; return Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]); };
        const e = on.reduce((a, b) => (turn(b) > turn(a) ? b : a)); on.splice(on.indexOf(e), 1);
        ring.push(e.p); was = e; at = e.to;
      } while (at !== start);
      if (at === start && ring.length > 2 && Math.abs(area(ring)) > Math.abs(area(first)) * 1e-5) out.push(ring);
    }
    return out;
  });
  if (!left.length) throw new Error('scroll-cut: the holes leave nothing of the shape');
  return left;
}
