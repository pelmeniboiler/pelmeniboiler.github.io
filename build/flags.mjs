// build/flags.mjs — every flag in the theme's two colours, for scripts/emoji.js.
//
//   node build/flags.mjs path/to/flag-icons/flags/4x3     (npm pack flag-icons; MIT, see styles/flags/LICENSE.txt)
//
// Writes styles/flags/flags.json: { "fr": "<svg …>", … }. Each flag's colours are sorted by lightness: the
// darkest becomes var(--flag-dark), the lightest var(--flag-light), and the ones between become hatching
// (dark lines on light) where hatching reads, denser for darker, each at its own angle, so two colours of
// the same lightness (Italy's green and red) still differ; otherwise the flag is drawn in the two colours
// alone (stripes, crosses, crests, busy flags: see "Hatch or two colours" below). scripts/flags.js sets --flag-dark to
// whichever of the theme's text and background is darker, so in a light theme the darkest flag colour is
// the text colour, and in a dark theme the lightest is.
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node build/flags.mjs path/to/flag-icons/flags/4x3'); process.exit(1); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'styles', 'flags', 'flags.json');

const files = (await fs.readdir(SRC)).filter((f) => /^[a-z]{2}\.svg$/.test(f)).sort();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');

const out = {};
for (const f of files) {
    const cc = f.slice(0, 2), svg = await fs.readFile(path.join(SRC, f), 'utf8');
    out[cc] = await page.evaluate(async ({ cc, svg }) => {
        const norm = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#010203'; x.fillStyle = c; const v = x.fillStyle; if (v === '#010203' && !/^#010203$/i.test(c)) return null; const m = v.match(/^#(..)(..)(..)$/); return m ? m.slice(1).map((h) => parseInt(h, 16)) : v.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number); };
        const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
        const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

        // The palette: every colour written in it, and black where a shape has no fill of its own.
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml'), root = doc.documentElement;
        const PAINT = ['fill', 'stroke', 'stop-color'];
        const colours = new Map();   // hex → rgb
        const note = (v) => { if (!v) return; v = v.trim(); if (/^(none|transparent|inherit|currentcolor)$/i.test(v) || v.startsWith('url(')) return; const c = norm(v); if (c) colours.set(hex(c), c); };
        for (const el of root.querySelectorAll('*')) {
            for (const a of PAINT) note(el.getAttribute(a));
            const st = el.getAttribute('style') || '';
            for (const m of st.matchAll(/(fill|stroke|stop-color)\s*:\s*([^;]+)/g)) note(m[2]);
        }
        colours.set('#000000', [0, 0, 0]);

        // The flag drawn at 320×240, each pixel given the colour it's painted in (blends at edges: none).
        const W = 320, H = 240;
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
        await img.decode();
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, W, H);
        const px = cx.getImageData(0, 0, W, H).data;
        const list = [...colours].map(([h, c]) => ({ h, c, l: lum(c), n: 0 }));
        const at = new Int16Array(W * H).fill(-1);
        for (let i = 0; i < W * H; i++) {
            if (px[i * 4 + 3] < 250) continue;
            const p = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
            let best = -1, bd = 1e9; list.forEach((k, j) => { const d = dist(p, k.c); if (d < bd) { bd = d; best = j; } });
            if (bd < 24) { at[i] = best; list[best].n++; }
        }
        // Nearly the same colour twice (an artist's #fff and #fefefe): one colour.
        const kept = [];
        for (const k of [...list].filter((k) => k.n).sort((a, b) => b.n - a.n)) { const same = kept.find((x) => dist(x.c, k.c) < 40); if (same) { same.n += k.n; k.to = same; } else { k.to = k; kept.push(k); } }
        const lab = new Int16Array(W * H).fill(-1);
        for (let i = 0; i < W * H; i++) if (at[i] >= 0) lab[i] = kept.indexOf(list[at[i]].to);
        const total = kept.reduce((s, k) => s + k.n, 0) || 1;
        kept.forEach((k) => { k.w = k.n / total; });
        // How thick each colour's shapes are (how far, typically, from the edge of its own colour, of the
        // flag's height) and in how many pieces (of 0.3% or more): thin stripes and broken fields hatch badly.
        const D = new Float32Array(W * H).fill(1e9);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, l = lab[i];
            if ((x > 0 && lab[i - 1] !== l) || (y > 0 && lab[i - W] !== l) || (x < W - 1 && lab[i + 1] !== l) || (y < H - 1 && lab[i + W] !== l)) D[i] = 0; }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x;
            if (x > 0) D[i] = Math.min(D[i], D[i - 1] + 1); if (y > 0) D[i] = Math.min(D[i], D[i - W] + 1);
            if (x > 0 && y > 0) D[i] = Math.min(D[i], D[i - W - 1] + 1.414); if (x < W - 1 && y > 0) D[i] = Math.min(D[i], D[i - W + 1] + 1.414); }
        for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x;
            if (x < W - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < H - 1) D[i] = Math.min(D[i], D[i + W] + 1);
            if (x < W - 1 && y < H - 1) D[i] = Math.min(D[i], D[i + W + 1] + 1.414); if (x > 0 && y < H - 1) D[i] = Math.min(D[i], D[i + W - 1] + 1.414); }
        const seen = new Uint8Array(W * H);
        kept.forEach((k) => { k.pieces = 0; k.ds = []; });
        for (let s0 = 0; s0 < W * H; s0++) {
            if (seen[s0] || lab[s0] < 0) continue;
            const k = lab[s0]; let n = 0; const st = [s0]; seen[s0] = 1;
            while (st.length) { const i = st.pop(); n++; kept[k].ds.push(D[i]); const y = (i / W) | 0, x = i % W;
                for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && !seen[j] && lab[j] === k) { seen[j] = 1; st.push(j); } }
            if (n > W * H * 0.003) kept[k].pieces++;
        }
        kept.forEach((k) => { k.ds.sort((a, b) => a - b); k.thick = k.ds.length ? k.ds[Math.floor(k.ds.length * 0.75)] / H : 0; delete k.ds; });

        // Hatch or two colours. The darkest and lightest are chosen among colours of 2% or more (a speck
        // of white in a motto is not the flag's lightest). Between them, a colour is hatched only where
        // hatching reads: 8% or more of the flag, shapes thick enough for the lines (not stripes), in at
        // most three pieces (not a field cut up by crosses), and not a field over half the flag with real
        // dark shapes on it. A flag of five colours or more is drawn in two. Every other colour goes to
        // the dark or the light, whichever it's nearer in lightness. (Tuned on Wendy's picks: two colours
        // for US, ZA, GB, BR, LR, MY, PN, ES, CD, CC; hatching for BB, BA, BY, BF, DO, AX.)
        const big = kept.filter((k) => k.w >= 0.02), from = big.length >= 2 ? big : kept;
        const byLum = [...from].sort((a, b) => a.l - b.l);
        const dark = byLum[0], light = byLum.length > 1 ? byLum.at(-1) : null;
        const busy = big.length >= 5;
        const mids = busy ? [] : kept.filter((k) => k !== dark && k !== light && k.w >= 0.08 && k.thick >= 0.04 && k.pieces <= 3 && !(k.w >= 0.5 && dark && dark.w >= 0.10))
            .sort((a, b) => b.w - a.w).slice(0, 4).sort((a, b) => a.l - b.l);
        const ANG = [45, 135, 0, 90], WIDTH = [52, 40, 28, 18];   // darker: wider lines (of 80)
        mids.forEach((k, i) => { k.tok = `url(#f-${cc}-h${i})`; k.width = WIDTH[Math.min(3, Math.round(i * 3 / Math.max(1, mids.length - 1)))]; k.angle = ANG[i]; });
        if (dark) dark.tok = 'var(--flag-dark)';
        if (light) light.tok = 'var(--flag-light)';
        const Lstar = (c) => { const y = lum(c); return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; };
        const snap = (c) => (!light || Math.abs(Lstar(c) - Lstar(dark.c)) <= Math.abs(Lstar(c) - Lstar(light.c)) ? dark.tok : light.tok);
        const pick = (c, onlySolid) => {
            const rep = kept.find((k) => dist(k.c, c) < 40);
            if (rep && rep.tok && (!onlySolid || rep === dark || rep === light)) return rep.tok;
            return snap(c);
        };
        const tokenOf = (v, onlySolid) => {
            if (!v) return v; const t = v.trim();
            if (/^(none|transparent|inherit|currentcolor)$/i.test(t) || t.startsWith('url(')) return v;
            const c = norm(t); return c ? pick(c, onlySolid) : v;
        };

        // Ids made unique to this flag, so many flags can share a page.
        const ids = new Map();
        root.querySelectorAll('[id]').forEach((el) => { const n = `f-${cc}-${el.id}`; ids.set(el.id, n); el.id = n; });
        const fixRef = (v) => v && v.replace(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g, (m, id) => ids.has(id) ? `url(#${ids.get(id)})` : m);
        for (const el of root.querySelectorAll('*')) {
            for (const a of ['href', 'xlink:href']) { const h = el.getAttribute(a); if (h && h.startsWith('#') && ids.has(h.slice(1))) el.setAttribute(a, '#' + ids.get(h.slice(1))); }
            for (const a of ['fill', 'stroke', 'clip-path', 'mask', 'filter']) { const v = el.getAttribute(a); if (v) el.setAttribute(a, fixRef(a === 'fill' ? tokenOf(v) : a === 'stroke' ? tokenOf(v, true) : v)); }
            const sc = el.getAttribute('stop-color'); if (sc) el.setAttribute('stop-color', tokenOf(sc, true));
            const st = el.getAttribute('style');
            if (st) el.setAttribute('style', st.replace(/(fill|stroke|stop-color)\s*:\s*([^;]+)/g, (m, p, v) => `${p}:${fixRef(tokenOf(v, p !== 'fill'))}`));
        }
        // A shape with no fill of its own is black: the darkest's token, or the nearest.
        root.setAttribute('fill', pick([0, 0, 0]));
        root.removeAttribute('width'); root.removeAttribute('height'); root.removeAttribute('id');
        const NS = 'http://www.w3.org/2000/svg';
        const defs = doc.createElementNS(NS, 'defs');
        for (const [i, k] of mids.entries()) {
            const p = doc.createElementNS(NS, 'pattern');
            p.setAttribute('id', `f-${cc}-h${i}`); p.setAttribute('patternUnits', 'userSpaceOnUse'); p.setAttribute('width', '80'); p.setAttribute('height', '80');
            p.setAttribute('patternTransform', `rotate(${k.angle})`);
            p.innerHTML = `<rect width="80" height="80" fill="var(--flag-light)"/><rect width="${k.width}" height="80" fill="var(--flag-dark)"/>`;
            defs.append(p);
        }
        root.prepend(defs);
        // An edge in the text colour, so a flag never vanishes into the page: light on light, or dark on dark.
        const edge = doc.createElementNS(NS, 'rect');
        [['width', 640], ['height', 480], ['fill', 'none'], ['stroke', 'var(--text-color)'], ['stroke-width', 24]].forEach(([a, v]) => edge.setAttribute(a, v));
        root.append(edge);
        return new XMLSerializer().serializeToString(root).replace(/\s+xmlns:xlink="[^"]*"/, (m) => /xlink:/.test(svg) ? m : '').replace(/>\s+</g, '><');
    }, { cc, svg });
}
await browser.close();
await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(out));
console.log(`${Object.keys(out).length} flags → ${path.relative(ROOT, OUT)} (${(JSON.stringify(out).length / 1024).toFixed(0)} KB)`);
