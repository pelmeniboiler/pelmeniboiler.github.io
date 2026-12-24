// Reading a shape before it is filled, as an engraver does: is it the same on both sides of a line, and of which?
// What is made of that is in english-scroll.mjs (composed).

const { PI, min, abs, cos, sin, hypot, sqrt } = Math;

const spread = (ring, many) => { // points evenly along a ring
  const n = ring.length, long = ring.map(([x, y], i) => hypot(ring[(i + 1) % n][0] - x, ring[(i + 1) % n][1] - y)), step = long.reduce((a, b) => a + b, 0) / many, out = [];
  let left = 0;
  ring.forEach(([x, y], i) => { const [u, v] = ring[(i + 1) % n]; for (; left < long[i]; left += step) out.push([x + ((u - x) * left) / long[i], y + ((v - y) * left) / long[i]]); left -= long[i]; });
  return out;
};
const middle = rings => { // the middle of the ground, and how much there is
  let a = 0, x = 0, y = 0;
  const [ox, oy] = rings[0][0];
  const holds = (r, [x, y]) => r.reduce((n, [a, b], i) => { const [c, d] = r[(i + 1) % r.length]; return n !== (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)); }, false);
  rings.forEach(ring => {
    let s = 0, p = 0, q = 0;
    ring.forEach(([a0, b0], i) => { const [a1, b1] = ring[(i + 1) % ring.length], c = (a0 - ox) * (b1 - oy) - (a1 - ox) * (b0 - oy); s += c / 2; p += ((a0 + a1 - 2 * ox) * c) / 6; q += ((b0 + b1 - 2 * oy) * c) / 6; });
    const way = (rings.filter(r => r !== ring && holds(r, ring[0])).length % 2 ? -1 : 1) * Math.sign(s || 1); // a ring in a ring is a hole
    a += s * way; x += p * way; y += q * way;
  });
  return { c: [ox + x / a, oy + y / a], area: abs(a) };
};

// The line a shape is the same on both sides of: { c, angle, off }, a point on it, the way it runs and how far the two sides
// differ, to the shape's breadth; or null, if there is none. A shape drawn by hand need only be nearly the same. Of
// several lines as good, the most upright.
export function axisOf(rings, most = 0.045) {
  const { c, area } = middle(rings), breadth = sqrt(area), pts = rings.flatMap(r => spread(r, rings.length > 1 ? 120 : 200)).map(([x, y]) => [x - c[0], y - c[1]]);
  const differ = (angle, enough = Infinity) => {
    const co = cos(2 * angle), si = sin(2 * angle);
    let sum = 0;
    for (const [x, y] of pts) {
      const u = x * co + y * si, v = x * si - y * co; let least = Infinity;
      for (const [p, q] of pts) { const d = (p - u) ** 2 + (q - v) ** 2; if (d < least) least = d; }
      sum += sqrt(least);
      if (sum > enough) return Infinity;
    }
    return sum / pts.length / breadth;
  };
  const upright = a => abs(((a % PI) + PI) % PI - PI / 2), looks = Array.from({ length: 90 }, (_, i) => { const a = (i * PI) / 90; return { a, d: differ(a) }; });
  const best = looks.filter((l, i) => l.d <= looks[(i + 89) % 90].d && l.d <= looks[(i + 1) % 90].d).sort((p, q) => p.d - q.d).slice(0, 8).map(l => {
    for (let step = PI / 180; step > 1e-4; step /= 2) for (const a of [l.a - step, l.a + step]) { const d = differ(a); if (d < l.d) l = { a, d }; }
    return l;
  }).sort((p, q) => p.d - q.d);
  if (!best.length || best[0].d > most) return null;
  const l = best.filter(q => q.d < best[0].d + 0.006).sort((p, q) => upright(p.a) - upright(q.a))[0], a = ((l.a % PI) + PI) % PI;
  // Upright or level, if that is as good: the points looked at are never quite the same on both sides themselves.
  const plain = [PI / 2, 0].find(p => min(abs(a - p), PI - abs(a - p)) < 0.02 && differ(p) < l.d + 0.003);
  return { c, angle: plain ?? a, off: plain === undefined ? l.d : differ(plain) };
}

// How many times a shape comes round to itself in one full turn: { turns, c, frame, off }, about c; or null, if it doesn't.
// Any triangle has three corners that should answer each other, so one that isn't even-sided is taken as an even one drawn
// out: frame is how, as [a, b, c, d], from x and y to a x + b y and c x + d y. stretch is the most it may be drawn out by.
export function turnsOf(rings, { most = 0.03, highest = 6, stretch = 1.6, arms = 0 } = {}) {
  const { c, area } = middle(rings), breadth = sqrt(area), all = rings.flatMap(r => spread(r, rings.length > 1 ? 120 : 200)), hard = rings.flat().length < 40 ? rings.flat() : [];
  const differ = (n, [a, b, d, e], o) => {
    const det = a * e - b * d, pts = [...all, ...hard].map(([x, y]) => [(e * (x - o[0]) - b * (y - o[1])) / det, (a * (y - o[1]) - d * (x - o[0])) / det]), co = cos((2 * PI) / n), si = sin((2 * PI) / n);
    let sum = 0;
    for (const [x, y] of pts) { const u = x * co - y * si, v = x * si + y * co; let least = Infinity; for (const [p, q] of pts) { const k = (p - u) ** 2 + (q - v) ** 2; if (k < least) least = k; } sum += sqrt(least); }
    return sum / pts.length / breadth;
  };
  const same = [1, 0, 0, 1];
  // So many arms asked for: as many parts, if it has them, as a disc has any number; or as many as go into them.
  if (arms > 1) for (let n = arms; n > 1; n--) if (arms % n === 0) { const off = differ(n, same, c); if (off < most * (n > 6 ? 0.4 : 1)) return { turns: n, c, frame: same, off }; }
  for (let n = arms ? 0 : highest; n > 2; n--) { const off = differ(n, same, c); if (off < most) return { turns: n, c, frame: same, off }; }
  const t = arms % 3 === 0 && rings.length < 3 && triangleOf(rings[0], area);
  if (t && t.stretch < stretch) { const off = differ(3, t.frame, t.c); if (off < most) return { turns: 3, c: t.c, frame: t.frame, off }; }
  if (arms % 2) return null;
  const off = differ(2, same, c);
  return off < most ? { turns: 2, c, frame: same, off } : null;
}
// The three corners of a shape that is all but a triangle, and how an even-sided one is drawn out to it.
function triangleOf(ring, area) {
  const pts = ring.length > 90 ? ring.filter((_, i) => i % Math.ceil(ring.length / 90) === 0) : ring, cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let best = 0, at = null;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) for (let k = j + 1; k < pts.length; k++) { const s = cross(pts[i], pts[j], pts[k]); if (abs(s) > abs(best)) { best = s; at = [pts[i], pts[j], pts[k]]; } }
  if (!at || abs(best) / 2 < area * 0.84 || abs(best) / 2 > area * 1.1) return null;
  if (best < 0) at.reverse();
  // Even-sided, about 0, of the same area: side s, corners at 90, 210 and 330 degrees, wound the same way.
  const r = sqrt((abs(best) / 2) * 4 / (3 * sqrt(3))), e = [0, 1, 2].map(i => [r * cos(PI / 2 + (i * 2 * PI) / 3), r * sin(PI / 2 + (i * 2 * PI) / 3)]);
  const [p, q, u, v] = [e[1][0] - e[0][0], e[2][0] - e[0][0], e[1][1] - e[0][1], e[2][1] - e[0][1]], det = p * v - q * u, [f, g, h, i] = [at[1][0] - at[0][0], at[2][0] - at[0][0], at[1][1] - at[0][1], at[2][1] - at[0][1]];
  const frame = [(f * v - g * u) / det, (g * p - f * q) / det, (h * v - i * u) / det, (i * p - h * q) / det], sum = frame.reduce((a, b) => a + b * b, 0), d = abs(frame[0] * frame[3] - frame[1] * frame[2]), root = sqrt(Math.max(0, sum * sum - 4 * d * d));
  return { c: [0, 1].map(k => (at[0][k] + at[1][k] + at[2][k]) / 3), frame, stretch: sqrt((sum + root) / (sum - root)) };
}
