// build/flags.mjs — every flag in the theme's two colours, for scripts/emoji.js.
//
//   node build/flags.mjs path/to/flag-icons/flags/4x3     (npm pack flag-icons; MIT, see styles/flags/LICENSE.txt)
//
// Writes styles/flags/flags.json: { "fr": "<svg …>", … }. Each flag's colours are sorted by lightness: the
// darkest becomes var(--flag-dark), the lightest var(--flag-light), and the ones between become hatching
// (dark lines on light): denser for darker, and each at its own angle, so two colours of the same
// lightness (Italy's green and red) still differ. At most four hatches: a crest's dozens of colours go to
// the nearest of those chosen, so it reads as a crest, not a smudge. scripts/emoji.js sets --flag-dark to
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

        // How much of the flag each colour covers: drawn at 160×120 and counted, pixel by pixel.
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
        await img.decode();
        const cv = document.createElement('canvas'); cv.width = 160; cv.height = 120;
        const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, 160, 120);
        const px = cx.getImageData(0, 0, 160, 120).data, area = new Map();
        const list = [...colours].map(([h, c]) => ({ h, c, l: lum(c) }));
        for (let i = 0; i < px.length; i += 4) {
            if (px[i + 3] < 250) continue;
            const p = [px[i], px[i + 1], px[i + 2]];
            let best = null, bd = 1e9; for (const k of list) { const d = dist(p, k.c); if (d < bd) { bd = d; best = k; } }
            if (best && bd < 24) area.set(best.h, (area.get(best.h) || 0) + 1);   // edges between colours don't count
        }
        const total = [...area.values()].reduce((a, b) => a + b, 0) || 1;
        list.forEach((k) => { k.w = (area.get(k.h) || 0) / total; });
        // Nearly the same colour twice (an artist's #fff and #fefefe): one colour.
        const used = list.filter((k) => k.w > 0).sort((a, b) => b.w - a.w), kept = [];
        for (const k of used) { const same = kept.find((x) => dist(x.c, k.c) < 40); if (same) { same.w += k.w; k.to = same; } else kept.push(k); }

        // Darkest and lightest; up to four between, the largest, as hatches.
        const byLum = [...kept].sort((a, b) => a.l - b.l);
        const dark = byLum[0], light = byLum.length > 1 ? byLum.at(-1) : null;
        const mids = kept.filter((k) => k !== dark && k !== light && k.w >= 0.004).slice(0, 4).sort((a, b) => a.l - b.l);
        const ANG = [45, 135, 0, 90], WIDTH = [52, 40, 28, 18];   // darker: wider lines (of 80)
        mids.forEach((k, i) => { k.tok = `url(#f-${cc}-h${i})`; k.width = WIDTH[Math.min(3, Math.round(i * 3 / Math.max(1, mids.length - 1)))]; k.angle = ANG[i]; });
        if (dark) dark.tok = 'var(--flag-dark)';
        if (light) light.tok = 'var(--flag-light)';
        const chosen = [dark, light, ...mids].filter(Boolean);
        const solid = [dark, light].filter(Boolean);
        const pick = (c, onlySolid) => { const from = onlySolid ? solid : chosen; let best = from[0], bd = 1e9; for (const k of from) { const d = onlySolid ? Math.abs(lum(c) - k.l) : dist(c, k.c); if (d < bd) { bd = d; best = k; } } return best.tok; };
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
