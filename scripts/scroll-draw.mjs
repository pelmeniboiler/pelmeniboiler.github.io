// /scripts/scroll-draw.mjs — the scroll around and inside a post, as masks. Each drawing is two: { ink, edge }, what is
// dark in it (the ground and the cuts), and its whole outline. A theme with dark text paints the ink; one with light text
// paints the outline less the ink, so the leaves are bright on a dark ground in both (article.css).
// The build draws with it (build/scroll.mjs, build/scroll-frames.mjs), and so does a reader's browser when the build has
// no frame that fits (scripts/scroll-live.mjs), so the two are the same drawing. scrollwork comes from acanthus.mjs.

const { sin, cos, min, max, PI } = Math;
const arc = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const outline = (rings) => rings.map((r) => 'M' + r.map((p) => p.map((v) => +v.toFixed(2)).join(' ')).join('L') + 'Z').join('');

/** A drawing's outline: d (in a box), drawn out by half the width of a line. The line hides under the ink's own edge. */
export const edge = (box, d, line) => `<svg xmlns="http://www.w3.org/2000/svg" width="${box[2]}" height="${box[3]}" viewBox="${box.join(' ')}"><path fill-rule="evenodd" stroke="#000" stroke-linejoin="round" stroke-width="${+line.toFixed(2)}" d="${d}"/></svg>`;

/** Paths (M, then L or l and whole numbers, then z) on a grid step of their units wide, less the points that then add nothing. */
export function lighter(svg, step) {
    const path = (d) => d.replace(/M(-?[\d.]+)[ ,]?(-?[\d.]+)([^M]*)/g, (_all, mx, my, rest) => {
        let at = [+mx, +my]; const pts = [at];
        for (const [, op, nums] of rest.matchAll(/([lL])([^a-zA-Z]*)/g)) {
            const n = (nums.match(/-?\d*\.?\d+/g) || []).map(Number);
            for (let i = 0; i < n.length; i += 2) pts.push(at = op === 'l' ? [at[0] + n[i], at[1] + n[i + 1]] : [n[i], n[i + 1]]);
        }
        if (/[^lLzZ\d\s.,-]/.test(rest)) throw new Error(`scroll: a path with ${rest.match(/[^lLzZ\d\s.,-]/)[0]} in it`);
        const g = [];
        for (const p of pts) {
            const q = [Math.round(p[0] / step), Math.round(p[1] / step)], a = g[g.length - 1], b = g[g.length - 2];
            if (a && a[0] === q[0] && a[1] === q[1]) continue;
            if (b && (a[0] - b[0]) * (q[1] - a[1]) === (a[1] - b[1]) * (q[0] - a[0]) && (a[0] - b[0]) * (q[0] - a[0]) + (a[1] - b[1]) * (q[1] - a[1]) > 0) g.pop();
            g.push(q);
        }
        if (g.length < 2) return '';
        let out = `M${g[0][0]} ${g[0][1]}l`;
        for (let i = 1; i < g.length; i++) { const dx = g[i][0] - g[i - 1][0], dy = g[i][1] - g[i - 1][1]; out += `${i > 1 && dx >= 0 ? ' ' : ''}${dx}${dy >= 0 ? ' ' : ''}${dy}`; }
        return out + (/z\s*$/i.test(rest) ? 'z' : '');
    });
    const inner = svg.replace(/ d="([^"]*)"/g, (_m, d) => ` d="${path(d)}"`)
        .replace(/stroke-width="([\d.]+)"/g, (_m, v) => `stroke-width="${+(v / step).toFixed(2)}"`)
        .replace(/<path[^>]* d=""[^>]*\/>/g, '');
    if (/transform=/.test(inner)) throw new Error('scroll: a transform in the drawing');
    return inner;
}

// Scroll in the rings, its two sides mirror images, so one is written and the other is the same turned over.
function mirrored(scrollwork, W, H, ground, rings, options, fine) {
    const s = scrollwork(rings, { ...options, composed: true, axis: { c: [W / 2, H / 2], angle: PI / 2, off: 0 }, ink: '#fff', paper: '#000' });
    const x0 = min(...rings.flat().map((p) => p[0])), y0 = min(...rings.flat().map((p) => p[1])), unit = s.plan.size / 2500, step = fine / unit;
    const some = (is) => lighter(s.pieces.filter((_p, i) => is(s.forms[i])).join(''), step);
    const body = `${s.frame ? lighter(s.frame, step) : ''}<g id="h">${some((f) => !f.axial && f.way.dir === 1)}</g><use href="#h" transform="matrix(-1 0 0 1 ${+((W - 2 * x0) / fine).toFixed(2)} 0)"/>${some((f) => f.axial)}`;
    const all = `x="0" y="0" width="${W}" height="${H}"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><mask id="m" maskUnits="userSpaceOnUse" ${all}>${ground}<g fill="#fff" transform="translate(${+x0.toFixed(3)} ${+y0.toFixed(3)}) scale(${fine})">${body}</g></mask><rect ${all} mask="url(#m)"/></svg>`;
}

/** How wide the frame's band is on a page W wide (article.css says the same: --band). */
export const band = (W) => min(92, max(40, W * 0.106));

/** The frame for a page of W by H, its inner corners stepped back in a quarter round. */
export function frame(scrollwork, W, H) {
    const w = band(W);
    const edges = (out, gap) => {
        const b = w - gap, c = w * 0.65 - gap, round = (x, y, a) => arc(12, (k) => { const t = ((a - k * 90) * PI) / 180; return [x + c * cos(t), y + c * sin(t)]; });
        return [[[out, out], [W - out, out], [W - out, H - out], [out, H - out]], [...round(b, b, 90), ...round(W - b, b, 180), ...round(W - b, H - b, 270), ...round(b, H - b, 360)]];
    };
    const d = outline(edges(w * 0.06, 0)), size = w * (w < 60 ? 0.75 : 0.62);
    const ground = `<path fill="#fff" fill-rule="evenodd" d="${d}"/><path fill="none" stroke="#fff" stroke-width="${+(w * 0.11).toFixed(2)}" d="${d}"/><path fill="none" stroke="#000" stroke-width="${+(w * 0.05).toFixed(2)}" d="${d}"/>`;
    return { ink: mirrored(scrollwork, W, H, ground, edges(w * 0.1, w * 0.04), { size, seed: 3, detail: max(size / 42, 1.1) }, 0.08), edge: edge([0, 0, W, H], d, w * 0.08) };
}

const KINDS = {
    head: { tall: 1 / 4, size: 0.55, seed: 4, rings: (W, H) => [[[0, H], ...arc(60, (k) => [W / 2 - (W / 2) * cos(k * PI), H - H * 0.14 - H * 0.86 * sin(k * PI) ** 0.8]), [W, H]]] },
    rule: { tall: 1 / 5, size: 0.55, seed: 2, rings: (W, H) => [[...arc(40, (k) => [W * k, H / 2 - (H / 2) * sin(k * PI)]), ...arc(40, (k) => [W - W * k, H / 2 + (H / 2) * sin(k * PI)]).slice(1, -1)]] },
    tail: { tall: 1 / 1.6, size: 0.24, seed: 3, border: 'vine', rings: (W, H) => [[...arc(30, (k) => [W * k, H * 0.07 - H * 0.07 * sin(k * PI)]), ...arc(50, (k) => [W / 2 + (W / 2) * max(0, cos((k * PI) / 2)) ** 1.5, H * 0.07 + H * 0.93 * sin((k * PI) / 2) ** 1.5]).slice(1), ...arc(50, (k) => [W / 2 - (W / 2) * sin((k * PI) / 2) ** 1.5, H * 0.07 + H * 0.93 * max(0, cos((k * PI) / 2)) ** 1.5]).slice(1, -1)]] },
};

/** A headpiece, divider or tailpiece W wide. */
export function ornament(scrollwork, kind, W) {
    const k = KINDS[kind], H = Math.round(W * k.tall), size = H * k.size;
    const rings = k.rings(W, H).map((r) => r.map(([x, y]) => [3 + (x * (W - 6)) / W, 3 + (y * (H - 6)) / H])), d = outline(rings);
    const ground = `<path fill="#fff" d="${d}"/><g fill="none" stroke-linejoin="round"><path stroke="#fff" stroke-width="5" d="${d}"/><path stroke="#000" stroke-width="2.2" d="${d}"/></g>`;
    return { ink: mirrored(scrollwork, W, H, ground, rings, { size, seed: k.seed, detail: max(size / 42, 0.8), ...(k.border && { border: k.border }) }, 0.05), edge: edge([0, 0, W, H], d, 3.6) };
}

/** The width inside the frame, where the words and the headpiece go (article.css: the same). */
export const inside = (W) => Math.floor(W - 2 * (band(W) + min(52, max(14, W * 0.05))));
