// Patterns in the theme's two colours: every pixel is the ink or the paper, never between (drawn as ImageData,
// not stroked, so nothing is antialiased into a third colour). Densities are ordered (Bayer) dithers; categories
// are hatches, told apart by angle, spacing, dots, checks… .

// 8×8 Bayer matrix (0..63)
const BAYER = (() => {
    const m = [[0]];
    let cur = m;
    for (let n = 1; n < 8; n *= 2) {
        const next = [];
        for (let y = 0; y < n * 2; y++) { next.push([]); for (let x = 0; x < n * 2; x++) { const q = (y < n ? 0 : 2) + (x < n ? 0 : 1); next[y].push(4 * cur[y % n][x % n] + [0, 2, 3, 1][q]); } }
        cur = next;
    }
    return cur;
})();

export const DENSITY_LEVELS = 9;   // 0 = blank … 8 = solid

// Hatches on a 12×12 cell (a pattern pixel is `u` device pixels). Each says which pattern pixels are ink.
const md = (a, b) => ((a % b) + b) % b;
export const HATCHES = [
    { name: 'diagonal', f: (x, y) => md(x + y, 6) === 0 },
    { name: 'back diagonal', f: (x, y) => md(x - y, 6) === 0 },
    { name: 'horizontal', f: (x, y) => y % 4 === 0 },
    { name: 'vertical', f: (x, y) => x % 4 === 0 },
    { name: 'grid', f: (x, y) => x % 6 === 0 || y % 6 === 0 },
    { name: 'cross-hatch', f: (x, y) => md(x + y, 6) === 0 || md(x - y, 6) === 0 },
    { name: 'dots', f: (x, y) => x % 4 === 0 && y % 4 === 0 },
    { name: 'checks', f: (x, y) => ((Math.floor(x / 3) + Math.floor(y / 3)) & 1) === 0 && x % 3 !== 2 && y % 3 !== 2 },
    { name: 'wide diagonal', f: (x, y) => md(x + y, 12) < 2 },
    { name: 'double lines', f: (x, y) => y % 6 < 2 },
    { name: 'bricks', f: (x, y) => y % 6 === 0 || (y % 12 < 6 ? x % 12 === 0 : x % 12 === 6) },
    { name: 'zigzag', f: (x, y) => { const t = x % 6; return y % 6 === (t < 3 ? t : 6 - t); } },
    { name: 'rings', f: (x, y) => { const dx = x % 6 - 2.5, dy = y % 6 - 2.5, r = dx * dx + dy * dy; return r > 2.5 && r < 6.6; } },
    { name: 'dashes', f: (x, y) => y % 4 === 0 && x % 6 < 3 },
    { name: 'staggered dots', f: (x, y) => (y % 6 === 0 && x % 6 === 0) || (y % 6 === 3 && x % 6 === 3) },
    { name: 'large grid', f: (x, y) => x % 12 === 0 || y % 12 === 0 },
    { name: 'dense diagonal', f: (x, y) => md(x + y, 3) === 0 },
    { name: 'vertical dashes', f: (x, y) => x % 4 === 0 && y % 6 < 3 },
    { name: 'plus signs', f: (x, y) => { const a = x % 6, b = y % 6; return (a === 3 && b > 1 && b < 6) || (b === 3 && a > 1 && a < 6); } },
    { name: 'diamonds', f: (x, y) => Math.abs((x % 12) - 6) + Math.abs((y % 12) - 6) === 5 },
    { name: 'fine dots', f: (x, y) => x % 2 === 0 && y % 2 === 0 && md(x + y, 4) === 0 },
    { name: 'steps', f: (x, y) => y % 6 === 0 && x % 12 < 6 || x % 12 === 6 && y % 12 < 6 || y % 12 === 6 && x % 12 >= 6 },
    { name: 'scales', f: (x, y) => { const cx = (y % 12 < 6 ? 0 : 3), dx = md(x - cx, 6) - 3, dy = y % 6; return dx * dx + dy * dy >= 7 && dx * dx + dy * dy <= 10; } },
    { name: 'thick horizontal', f: (x, y) => y % 6 < 3 },
    { name: 'squares', f: (x, y) => { const a = x % 6, b = y % 6; return (a === 1 || a === 4) && b >= 1 && b <= 4 || (b === 1 || b === 4) && a >= 1 && a <= 4; } },
    { name: 'v-hatch', f: (x, y) => x % 6 === 0 || md(x + y, 6) === 0 },
];

/** a pattern pixel size in device pixels: about one CSS pixel, at least 1 */
export const unitFor = (dpr) => Math.max(1, Math.round(dpr));

function paint(cell, u, ink, paper, f) {
    const size = cell * u;
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size), d = img.data;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const on = f(Math.floor(x / u), Math.floor(y / u));
        const col = on ? ink : paper, o = (y * size + x) * 4;
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
}

/** the patterns for one theme and pixel size: { hatch(i), density(level), tiles: canvases for legends } */
export function makePatterns(ctx, theme, u) {
    const ink = theme.inkRgb, paper = theme.paperRgb;
    const hatchC = [], densC = [], hatchP = [], densP = [];
    const hatchCanvas = (i) => (hatchC[i] ||= paint(12, u, ink, paper, HATCHES[i % HATCHES.length].f));
    const densCanvas = (l) => (densC[l] ||= paint(8, u, ink, paper, (x, y) => BAYER[y % 8][x % 8] < Math.round((l / (DENSITY_LEVELS - 1)) * 64)));
    return {
        key: theme.key + '|' + u,
        hatch: (i) => { const k = md(i, HATCHES.length); return (hatchP[k] ||= ctx.createPattern(hatchCanvas(k), 'repeat')); },
        density: (l) => { const k = Math.max(0, Math.min(DENSITY_LEVELS - 1, l)); return (densP[k] ||= ctx.createPattern(densCanvas(k), 'repeat')); },
        hatchCanvas: (i) => hatchCanvas(md(i, HATCHES.length)),
        densCanvas: (l) => densCanvas(Math.max(0, Math.min(DENSITY_LEVELS - 1, l))),
        // a 2-colour pattern from any predicate (for terrain and occupation)
        custom: (() => { const cache = new Map(); return (name, cell, f) => { if (!cache.has(name)) cache.set(name, ctx.createPattern(paint(cell, u, ink, paper, f), 'repeat')); return cache.get(name); }; })(),
        customCanvas: (() => { const cache = new Map(); return (name, cell, f) => { if (!cache.has(name)) cache.set(name, paint(cell, u, ink, paper, f)); return cache.get(name); }; })(),
    };
}

/** a value 0..1 → a density level */
export const levelOf = (v) => (v > 0 ? Math.max(1, Math.min(DENSITY_LEVELS - 1, Math.round(v * (DENSITY_LEVELS - 1)))) : 0);
