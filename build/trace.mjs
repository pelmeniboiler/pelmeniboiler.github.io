// build/trace.mjs — a flag's ink as outlines: draw it black on white in the browser, follow the pixels' edges, and
// straighten them to within `tol` pixels. Used by build/flags.mjs (a heavy flag's light version) and build/flagfont.mjs
// (the font's glyphs). Our own, so no tracer needs installing.
//
//   await trace(page, svgText, { H: 720, tol: 0.5, mask: 'dark' | 'painted', edge: true })
//     → { w, h, loops: [[x0, y0, x1, y1, …], …] }   pixels, y down; outlines one way round, holes the other.
// mask 'dark': what's drawn in the dark (black enough); 'painted': anything drawn at all. edge: false leaves out the
// frame's edge (data-edge), which is drawn in the text colour, not the flag's.
export async function trace(page, svg, { H = 720, tol = 0.5, mask = 'dark', edge = true } = {}) {
    return page.evaluate(async ({ svg, H, tol, mask, edge }) => {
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
                if (pts.length >= 6) loops.push(pts);
            }
        }
        // Straightened: a point within tol of the line past it is dropped (Douglas–Peucker, the loop split at its far point).
        const simplify = (p) => {
            const n = p.length / 2, X = (i) => p[2 * (i % n)], Y = (i) => p[2 * (i % n) + 1], keep = new Uint8Array(n);
            const dp = (a, b) => {
                const ax = X(a), ay = Y(a), bx = X(b), by = Y(b), len = Math.hypot(bx - ax, by - ay) || 1; let far = -1, fd = tol;
                for (let i = a + 1; i < b; i++) { const dd = Math.abs((bx - ax) * (ay - Y(i)) - (ax - X(i)) * (by - ay)) / len; if (dd > fd) { fd = dd; far = i; } }
                if (far >= 0) { keep[far] = 1; dp(a, far); dp(far, b); }
            };
            let f = 0, fd = -1; for (let i = 1; i < n; i++) { const dd = Math.hypot(X(i) - X(0), Y(i) - Y(0)); if (dd > fd) { fd = dd; f = i; } }
            keep[0] = keep[f] = 1; dp(0, f); dp(f, n);
            const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(X(i), Y(i));
            return o;
        };
        return { w: W, h: H, loops: loops.map(simplify).filter((l) => l.length >= 6) };
    }, { svg, H, tol, mask, edge });
}

// Loops as SVG path data, in units of `unit` pixels (so a 960-high trace in units of 2 is drawn in a 480-high frame):
// absolute first point, then relative steps, integers; the shortest form SVG has.
export function pathData(loops, unit = 1) {
    let d = '', cx = 0, cy = 0;
    for (const l of loops) {
        const P = []; for (let i = 0; i < l.length; i += 2) P.push([Math.round(l[i] / unit), Math.round(l[i + 1] / unit)]);
        const Q = P.filter((p, i) => i === 0 || p[0] !== P[i - 1][0] || p[1] !== P[i - 1][1]);
        if (Q.length < 3) continue;
        const num = (v, first) => (v < 0 ? `${v}` : first ? `${v}` : ` ${v}`);
        d += `M${Q[0][0]} ${Q[0][1]}`; cx = Q[0][0]; cy = Q[0][1];
        for (let i = 1; i < Q.length; i++) {
            const dx = Q[i][0] - cx, dy = Q[i][1] - cy; cx = Q[i][0]; cy = Q[i][1];
            d += dx === 0 ? `v${dy}` : dy === 0 ? `h${dx}` : `l${dx}${num(dy)}`;
        }
        d += 'z';
    }
    return d;
}
