// build/scroll-shapes.mjs — shapes filled with scroll, each drawn once at the build and shown as a mask, like the
// ornaments (scripts/scroll-draw.mjs): <span class="scroll-shape" data-scroll="star"></span>. "acanthus" is ACANTHUS's
// logo, an A in a circle.
import { edge, lighter } from '../scripts/scroll-draw.mjs';

const { sin, cos, sqrt, max, min, PI } = Math;
const round = (n, f) => Array.from({ length: n }, (_, i) => f(i / n));
const oval = (x, y, a, b = a) => round(120, (k) => [x + a * cos(k * 2 * PI), y + b * sin(k * 2 * PI)]);
const star = (x, y, r) => round(12, (k) => { const a = k * 2 * PI - PI / 2, d = Math.round(k * 12) % 2 ? r / sqrt(3) : r; return [x + d * cos(a), y + d * sin(a)]; });

const bloom = (arms, border) => ({ composed: true, bloom: true, arms, border, size: 42, detail: 1, seed: 3 });
const SHAPES = {
    triangle: { box: [280, 244], rings: () => [[[140, 4], [276, 240], [4, 240]], oval(140, 161, 30)], options: bloom(3, 'vine') },
    square: { box: [280, 280], rings: () => [[[4, 4], [276, 4], [276, 276], [4, 276]]], options: bloom(7, 'braid') },
    rectangle: { box: [280, 188], rings: () => [[[4, 4], [276, 4], [276, 184], [4, 184]]], options: bloom(5, 'laurel') },
    star: { box: [280, 280], rings: () => [star(140, 140, 136)], options: bloom(3, 'vine') },
    circle: { box: [280, 280], rings: () => [oval(140, 140, 136)], options: bloom(7, 'laurel') },
    oval: { box: [280, 188], rings: () => [oval(140, 94, 136, 90)], options: bloom(5, 'wave') },
    acanthus: { box: [100, 100], line: 2, rings: (letter) => [oval(50, 50, 48), ...letter('A', 50, 47, 50)], options: { composed: true, symmetry: 'none', holes: 'plain', bloom: false, size: 22, detail: 0.75, seed: 3 } },
};
export const boxOf = (name) => SHAPES[name]?.box;

/** { ink, edge } of a shape. letter(char, x, y, width) gives a letter's rings. */
export function shape(scrollwork, name, letter) {
    const { box: [W, H], rings: make, options, line = 4 } = SHAPES[name], rings = make(letter);
    const s = scrollwork(rings, { ...options, ink: '#fff', paper: '#000' });   // white is what shows of a mask
    const unit = s.plan.size / 2500, step = 0.05 / unit, x0 = min(...rings.flat().map((p) => p[0])), y0 = min(...rings.flat().map((p) => p[1]));
    const d = rings.map((r) => 'M' + r.map((p) => p.map((v) => +v.toFixed(2)).join(' ')).join('L') + 'Z').join('');
    const all = `x="0" y="0" width="${W}" height="${H}"`, rim = (ink, w) => `<path fill="none" stroke="${ink}" stroke-linejoin="round" stroke-width="${w}" d="${d}"/>`;
    const body = lighter((s.frame || '') + s.pieces.join(''), step);
    return {
        ink: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><mask id="m" maskUnits="userSpaceOnUse" ${all}><path fill="#fff" fill-rule="evenodd" d="${d}"/>${rim('#fff', line)}${rim('#000', line * 0.45)}<g fill="#fff" transform="translate(${+x0.toFixed(3)} ${+y0.toFixed(3)}) scale(0.05)">${body}</g></mask><rect ${all} mask="url(#m)"/></svg>`,
        edge: edge([0, 0, W, H], d, max(line * 0.72, 1)),
    };
}
