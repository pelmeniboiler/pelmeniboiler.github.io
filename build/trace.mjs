// build/trace.mjs — a drawing's ink as outlines: draw it black on white in the browser, follow the pixels' edges, and
// fit them with straight lines. Used by build/flag-tiers.mjs (a heavy flag's lighter copies) and build/flagfont.mjs
// (the font's glyphs). Our own, so no tracer needs installing.
//
//   await trace(page, svgText, { H: 720, mask: 'dark' | 'painted', edge: true, grid: 0, ss: 1 })
//     → { w, h, loops: [[[x, y], [x, y], …], …] }   pixels, y down; outlines one way round, holes the other.
// mask 'dark': what's drawn in the dark (black enough); 'painted': anything drawn at all. edge: false leaves out the
// frame's edge (data-edge), which is drawn in the text colour, not the flag's. grid: corners on a grid of that many to
// a pixel (1: whole pixels; a font's units a pixel), each where its two edges stay nearest where they were. ss: drawn
// that many times as large and fitted there, then scaled back, so a detail a pixel wide keeps its shape.
//
// The fit is potrace's polygon (Peter Selinger's, written afresh here): the fewest straight lines each within half a
// pixel of the stairs it stands for, then each corner placed, to a fraction of a pixel, where its two lines meet. A
// staircase becomes the slope it stands for, a square corner stays square, and a curve is a run of short lines.
// (Curves were tried, potrace's and refitted ones: at these sizes they cost more bytes than the lines they replace,
// gzipped or not, for no truer a likeness.)
export async function trace(page, svg, { H = 720, mask = 'dark', edge = true, grid = 0, ss = 1 } = {}) {
    return fitted(await pixels(page, svg, { H: H * ss, mask, edge }), { grid, ss });
}

// The drawing's pixel edges, H high: { w, h, raw: [[x0, y0, x1, y1, …], …] } (each loop a unit step at a time).
export async function pixels(page, svg, { H = 720, mask = 'dark', edge = true } = {}) {
    return page.evaluate(async ({ svg, H, mask, edge }) => {
        const vb = (svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) || [0, 640, 480]).slice(1).map(Number);
        const W = Math.round(H * vb[0] / vb[1]);
        let src = svg.replace(/var\(--flag-dark\)/g, '#000').replace(/var\(--flag-light\)/g, '#fff').replace(/var\(--text-color\)/g, '#000');
        if (!edge) src = src.replace(/<(rect|path)\b[^>]*\bdata-edge=[^>]*\/>/g, '');
        src = src.replace('<svg ', `<svg width="${W}" height="${H}" `);
        const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src); await im.decode();
        const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
        g.drawImage(im, 0, 0, W, H);
        const d = g.getImageData(0, 0, W, H).data;
        const on = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) on[i] = d[i * 4 + 3] > 127 && (mask === 'painted' || (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) < 3 * 128) ? 1 : 0;
        const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? on[y * W + x] : 0);
        // The boundary, as edges between pixel corners, each with the ink on its right.
        const V = W + 1, next = new Map();
        const add = (x0, y0, x1, y1) => { const k = y0 * V + x0, e = y1 * V + x1; const l = next.get(k); if (l) l.push(e); else next.set(k, [e]); };
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (!on[y * W + x]) continue;
            if (!at(x, y - 1)) add(x, y, x + 1, y);
            if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
            if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
            if (!at(x - 1, y)) add(x, y + 1, x, y);
        }
        const loops = [];
        for (const [start] of next) {
            while (next.has(start)) {
                const pts = []; let k = start, prev = null;
                for (;;) {
                    const l = next.get(k); if (!l) break;
                    let i = 0;   // where two inked pixels touch at a corner, turn so each stays its own shape
                    if (l.length > 1 && prev !== null) {
                        const dx = k % V - prev % V, dy = Math.floor(k / V) - Math.floor(prev / V);
                        i = Math.max(0, l.findIndex((e) => e % V - k % V === -dy && Math.floor(e / V) - Math.floor(k / V) === dx));
                    }
                    const e = l.splice(i, 1)[0]; if (!l.length) next.delete(k);
                    pts.push(k % V, Math.floor(k / V)); prev = k; k = e;
                    if (k === start) break;
                }
                if (pts.length >= 8) loops.push(pts);
            }
        }
        return { w: W, h: H, raw: loops };
    }, { svg, H, mask, edge });
}

// pixels() drawn ss times as large → outlines at 1/ss of their size, corners on `grid` to a pixel of that.
export function fitted({ w, h, raw }, { grid = 0, ss = 1 } = {}) {
    const loops = raw.map((l) => polygon(l, grid / ss)).filter(Boolean).map((l) => l.map(([x, y]) => [x / ss, y / ss]));
    return { w: w / ss, h: h / ss, loops };
}

// One loop of pixel corners (x0, y0, x1, y1, …, a unit step each) → its polygon, [[x, y], …]. The fewest lines that
// each stay within half a pixel of the steps they stand for (a straight run uses at most three of the four directions,
// and the corners it passes keep to their sides of it), the least-squares among those; then each vertex placed, within
// half a pixel of its corner, where its two lines come closest to meeting.
const mod = (a, n) => ((a % n) + n) % n;
const cyc = (a, b, c) => (a <= c ? a <= b && b < c : a <= b || b < c);   // b in [a, c) going round
const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const xp = (a, b) => a[0] * b[1] - a[1] * b[0];
function polygon(flat, grid = 0) {
    const n = flat.length / 2; if (n < 4) return null;
    const pt = []; for (let i = 0; i < n; i++) pt.push([flat[2 * i], flat[2 * i + 1]]);
    const x0 = pt[0][0], y0 = pt[0][1];
    // running sums of x, y, x², xy, y² (from pt[0]) for any run's centre and spread
    const S = [[0, 0, 0, 0, 0]];
    for (let i = 0; i < n; i++) {
        const x = pt[i][0] - x0, y = pt[i][1] - y0, s = S[i];
        S.push([s[0] + x, s[1] + y, s[2] + x * x, s[3] + x * y, s[4] + y * y]);
    }
    // nc[i]: the next index where both coordinates differ from pt[i]'s
    const nc = new Int32Array(n);
    for (let i = n - 1, k = 0; i >= 0; i--) { if (pt[i][0] !== pt[k][0] && pt[i][1] !== pt[k][1]) k = i + 1; nc[i] = k; }
    const pivk = new Int32Array(n);
    for (let i = n - 1; i >= 0; i--) {
        const ct = [0, 0, 0, 0];
        const nx = pt[mod(i + 1, n)];
        ct[(3 + 3 * (nx[0] - pt[i][0]) + (nx[1] - pt[i][1])) / 2]++;
        const c0 = [0, 0], c1 = [0, 0];
        let k = nc[i], k1 = i, found = false;
        for (;;) {
            ct[(3 + 3 * sign(pt[k][0] - pt[k1][0]) + sign(pt[k][1] - pt[k1][1])) / 2]++;
            if (ct[0] && ct[1] && ct[2] && ct[3]) { pivk[i] = k1; found = true; break; }
            const cur = [pt[k][0] - pt[i][0], pt[k][1] - pt[i][1]];
            if (xp(c0, cur) < 0 || xp(c1, cur) > 0) break;
            if (Math.abs(cur[0]) > 1 || Math.abs(cur[1]) > 1) {
                let off = [cur[0] + (cur[1] >= 0 && (cur[1] > 0 || cur[0] < 0) ? 1 : -1), cur[1] + (cur[0] <= 0 && (cur[0] < 0 || cur[1] < 0) ? 1 : -1)];
                if (xp(c0, off) >= 0) { c0[0] = off[0]; c0[1] = off[1]; }
                off = [cur[0] + (cur[1] <= 0 && (cur[1] < 0 || cur[0] < 0) ? 1 : -1), cur[1] + (cur[0] >= 0 && (cur[0] > 0 || cur[1] < 0) ? 1 : -1)];
                if (xp(c1, off) <= 0) { c1[0] = off[0]; c1[1] = off[1]; }
            }
            k1 = k; k = nc[k1];
            if (!cyc(k, i, k1)) break;
        }
        if (!found) {
            const dk = [sign(pt[k][0] - pt[k1][0]), sign(pt[k][1] - pt[k1][1])];
            const cur = [pt[k1][0] - pt[i][0], pt[k1][1] - pt[i][1]];
            const a = xp(c0, cur), b = xp(c0, dk), c = xp(c1, cur), d = xp(c1, dk);
            let j = 1e9;
            if (b < 0) j = Math.floor(a / -b);
            if (d > 0) j = Math.min(j, Math.floor(-c / d));
            pivk[i] = mod(k1 + j, n);
        }
    }
    const lon = new Int32Array(n);
    let j = pivk[n - 1]; lon[n - 1] = j;
    for (let i = n - 2; i >= 0; i--) { if (cyc(i + 1, pivk[i], j)) j = pivk[i]; lon[i] = j; }
    for (let i = n - 1; cyc(mod(i + 1, n), j, lon[i]); i--) lon[i] = j;
    // the penalty of a line from i to j: its points' root-mean-square distance from it, times its length
    const pen3 = (i, j) => {
        let r = 0; if (j >= n) { j -= n; r = 1; }
        const s = S[j + 1], t = S[i], N = S[n];
        const x = s[0] - t[0] + r * N[0], y = s[1] - t[1] + r * N[1], x2 = s[2] - t[2] + r * N[2], xy = s[3] - t[3] + r * N[3], y2 = s[4] - t[4] + r * N[4];
        const k = j + 1 - i + r * n;
        const px = (pt[i][0] + pt[j][0]) / 2 - x0, py = (pt[i][1] + pt[j][1]) / 2 - y0;
        const ey = pt[j][0] - pt[i][0], ex = -(pt[j][1] - pt[i][1]);
        const a = (x2 - 2 * x * px) / k + px * px, b = (xy - x * py - y * px) / k + px * py, c = (y2 - 2 * y * py) / k + py * py;
        return Math.sqrt(Math.max(0, ex * ex * a + 2 * ex * ey * b + ey * ey * c));
    };
    // the best polygon: fewest segments, then least penalty
    const clip0 = new Int32Array(n), clip1 = new Int32Array(n + 1), seg0 = new Int32Array(n + 1), seg1 = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) { let c = mod(lon[mod(i - 1, n)] - 1, n); if (c === i) c = mod(i + 1, n); clip0[i] = c < i ? n : c; }
    for (let i = 0, jj = 1; i < n; i++) while (jj <= clip0[i]) clip1[jj++] = i;
    let m = 0; for (let i = 0; i < n; m++) { seg0[m] = i; i = clip0[i]; } seg0[m] = n;
    for (let i = n, jj = m; jj > 0; jj--) { seg1[jj] = i; i = clip1[i]; } seg1[0] = 0;
    const pen = new Float64Array(n + 1), prev = new Int32Array(n + 1);
    for (let jj = 1; jj <= m; jj++) for (let i = seg1[jj]; i <= seg0[jj]; i++) {
        let best = -1;
        for (let k = seg0[jj - 1]; k >= clip1[i]; k--) { const p = pen3(k, i) + pen[k]; if (best < 0 || p < best) { prev[i] = k; best = p; } }
        pen[i] = best;
    }
    const po = new Int32Array(m); for (let i = n, jj = m - 1; i > 0; jj--) { i = prev[i]; po[jj] = i; }
    if (m < 3) return null;
    // each segment's line (centre, direction) by least squares over its corners
    const line = (i, j) => {
        let r = 0; while (j >= n) { j -= n; r++; } while (i >= n) { i -= n; r--; } while (j < 0) { j += n; r--; } while (i < 0) { i += n; r++; }
        const s = S[j + 1], t = S[i], N = S[n];
        const x = s[0] - t[0] + r * N[0], y = s[1] - t[1] + r * N[1], x2 = s[2] - t[2] + r * N[2], xy = s[3] - t[3] + r * N[3], y2 = s[4] - t[4] + r * N[4];
        const k = j + 1 - i + r * n, ctr = [x / k, y / k];
        let a = (x2 - x * x / k) / k, b = (xy - x * y / k) / k, c = (y2 - y * y / k) / k;
        const l2 = (a + c + Math.sqrt((a - c) * (a - c) + 4 * b * b)) / 2; a -= l2; c -= l2;
        let dir = [0, 0];
        if (Math.abs(a) >= Math.abs(c)) { const l = Math.hypot(a, b); if (l) dir = [-b / l, a / l]; }
        else { const l = Math.hypot(c, b); if (l) dir = [-c / l, b / l]; }
        return [ctr, dir];
    };
    const Q = [];
    for (let i = 0; i < m; i++) {
        const jx = mod(po[mod(i + 1, m)] - po[i], n) + po[i];
        const [ctr, dir] = line(po[i], jx), d = dir[0] * dir[0] + dir[1] * dir[1];
        const q = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        if (d) { const v = [dir[1], -dir[0], 0]; v[2] = -v[1] * ctr[1] - v[0] * ctr[0]; for (let l = 0; l < 3; l++) for (let k = 0; k < 3; k++) q[l][k] = v[l] * v[k] / d; }
        Q.push(q);
    }
    const qf = (q, w) => { const v = [w[0], w[1], 1]; let s = 0; for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) s += v[i] * q[i][k] * v[k]; return s; };
    const out = [];
    for (let i = 0; i < m; i++) {
        const s = [pt[po[i]][0] - x0, pt[po[i]][1] - y0], qa = Q[mod(i - 1, m)], qb = Q[i];
        const q = [0, 1, 2].map((l) => [0, 1, 2].map((k) => qa[l][k] + qb[l][k]));
        let w = null;
        for (let guard = 0; guard < 3; guard++) {
            const det = q[0][0] * q[1][1] - q[0][1] * q[1][0];
            if (Math.abs(det) > 1e-12) { w = [(-q[0][2] * q[1][1] + q[1][2] * q[0][1]) / det, (q[0][2] * q[1][0] - q[1][2] * q[0][0]) / det]; break; }
            // parallel: add an axis across, through the pixel's corner
            let v; if (q[0][0] > q[1][1]) v = [-q[0][1], q[0][0]]; else if (q[1][1]) v = [-q[1][1], q[1][0]]; else v = [1, 0];
            const d = v[0] * v[0] + v[1] * v[1]; v.push(-v[1] * s[1] - v[0] * s[0]);
            for (let l = 0; l < 3; l++) for (let k = 0; k < 3; k++) q[l][k] += v[l] * v[k] / d;
        }
        const put = (x, y) => {
            if (!grid) return out.push([x + x0, y + y0]);
            // on the grid: of the grid points round it, the one that keeps its two lines most nearly where they were
            let bx = 0, by = 0, bc = Infinity;
            for (const gx of [Math.floor((x + x0) * grid), Math.ceil((x + x0) * grid)]) for (const gy of [Math.floor((y + y0) * grid), Math.ceil((y + y0) * grid)]) {
                const c = qf(q, [gx / grid - x0, gy / grid - y0]); if (c < bc - 1e-12) { bc = c; bx = gx; by = gy; }
            }
            out.push([bx / grid, by / grid]);
        };
        if (w && Math.abs(w[0] - s[0]) <= 0.5 && Math.abs(w[1] - s[1]) <= 0.5) { put(w[0], w[1]); continue; }
        // else the nearest within the half-pixel square round the corner
        let min = qf(q, s), xm = s[0], ym = s[1];
        if (q[0][0]) for (let z = 0; z < 2; z++) { const wy = s[1] - 0.5 + z, wx = -(q[0][1] * wy + q[0][2]) / q[0][0], c = qf(q, [wx, wy]); if (Math.abs(wx - s[0]) <= 0.5 && c < min) { min = c; xm = wx; ym = wy; } }
        if (q[1][1]) for (let z = 0; z < 2; z++) { const wx = s[0] - 0.5 + z, wy = -(q[1][0] * wx + q[1][2]) / q[1][1], c = qf(q, [wx, wy]); if (Math.abs(wy - s[1]) <= 0.5 && c < min) { min = c; xm = wx; ym = wy; } }
        for (let l = 0; l < 2; l++) for (let k = 0; k < 2; k++) { const w2 = [s[0] - 0.5 + l, s[1] - 0.5 + k], c = qf(q, w2); if (c < min) { min = c; xm = w2[0]; ym = w2[1]; } }
        put(xm, ym);
    }
    // On a grid, two corners can land together, or one on the straight way between its neighbours: it goes.
    for (let i = 0; out.length > 3 && i < out.length;) {
        const p = out[(i - 1 + out.length) % out.length], q = out[(i + 1) % out.length];
        if (distSeg(out[i], p, q) < 1e-9) out.splice(i, 1); else i++;
    }
    return out.length >= 3 ? out : null;
}

const len = (a) => Math.hypot(a[0], a[1]);
const distSeg = (p, a, b) => {   // from p to the segment a–b
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return len([p[0] - a[0], p[1] - a[1]]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    return len([p[0] - a[0] - t * dx, p[1] - a[1] - t * dy]);
};

// Whether a traced shape is just its w × h frame.
export const isFrame = (t) => t.loops.length === 1 && t.loops[0].length === 4
    && t.loops[0].every(([x, y]) => (Math.abs(x) < 0.01 || Math.abs(x - t.w) < 0.01) && (Math.abs(y) < 0.01 || Math.abs(y - t.h) < 0.01));

// Loops as SVG path data, each coordinate times `scale` and rounded to a whole number: the first loop from the
// corner, each next from where the last began (where z leaves the pen), in an order that keeps those jumps short;
// then relative steps, h and v where they can be, a command's letter once for a run of it.
export function pathData(loops, scale = 1) {
    let d = '', lx = 0, ly = 0, first = true;
    for (const l of order(loops)) {
        const P = [];
        for (const [x, y] of l) {
            const p = [Math.round(x * scale), Math.round(y * scale)], q = P.at(-1);
            if (!q || p[0] !== q[0] || p[1] !== q[1]) P.push(p);
        }
        while (P.length > 1 && P.at(-1)[0] === P[0][0] && P.at(-1)[1] === P[0][1]) P.pop();
        if (P.length < 3) continue;
        const num = (v, lead) => (v < 0 || lead ? `${v}` : ` ${v}`);
        let [cx, cy] = P[0], cmd = '';
        d += first ? `M${cx}${num(cy)}` : `m${cx - lx}${num(cy - ly)}`;
        first = false; lx = cx; ly = cy;
        for (let i = 1; i < P.length; i++) {
            const dx = P[i][0] - cx, dy = P[i][1] - cy; cx = P[i][0]; cy = P[i][1];
            const [c, vs] = dy === 0 ? ['h', [dx]] : dx === 0 ? ['v', [dy]] : ['l', [dx, dy]];
            d += (c === cmd ? num(vs[0]) : c + vs[0]) + (vs.length > 1 ? num(vs[1]) : '');
            cmd = c;
        }
        d += 'z';
    }
    return d;
}

// The nearest loop next, from the top left.
function order(loops) {
    const left = loops.slice(), out = [];
    let x = 0, y = 0;
    while (left.length) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < left.length; i++) { const [px, py] = left[i][0], d = Math.abs(px - x) + Math.abs(py - y); if (d < bd) { bd = d; bi = i; } }
        const l = left.splice(bi, 1)[0]; out.push(l); [x, y] = l[0];
    }
    return out;
}
