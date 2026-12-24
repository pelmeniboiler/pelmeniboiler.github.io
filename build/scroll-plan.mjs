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
