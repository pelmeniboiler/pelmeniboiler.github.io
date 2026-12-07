// build/flag-tiers.mjs — a heavy flag's lighter copies, for small screens (Wendy: the full drawing where the screen
// can show it, lighter and lighter below). build/flags.mjs runs it after drawing the flags; on its own it redoes
// only the copies, from the flags in styles/flags/ as they are:
//
//   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/flag-tiers.mjs     (FLAGS_ONLY=ac,ec: just those)
//
// A flag far heavier than what a small rendering shows (a seal's engraving, arms in fine line) is traced as it's
// drawn, at 480, 240 and 120 pixels high (build/trace.mjs): its ground light, its ink dark, its edge as before (a
// shaped flag's, in its window). Each copy is kept only if it's clearly lighter than the next one up (hatched fields,
// drawn as lines, rarely are). styles/flags/<height>/<key>.svg; tiers.json says which exist, and scripts/flags.js
// takes the smallest at least twice as high as the flag is drawn on the screen, else the full one.
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pixels, fitted, pathData, isFrame } from './trace.mjs';

export const TIERS = [960, 480, 240, 120];
const gz = (t) => zlib.gzipSync(t, { level: 9 }).length;
// [drawn at times its height, grid in pixels]
const CANDIDATES = [[1, 1], [2, 1], [2, 2]];

// How far each candidate strays from the drawing, and how far the drawing's own pixels at this height do: pixels of
// this height whose colour (none, light, dark) differs, counted at four times the size (twice, from 480 up).
async function faith(page, ref, cands, W, H) {
    const S = H >= 480 ? 2 : 4;
    return page.evaluate(async ({ ref, cands, W, H, S }) => {
        const cls = async (svg, w, h) => {
            const src = svg.replace(/var\(--flag-dark\)/g, '#000').replace(/var\(--flag-light\)/g, '#fff').replace(/var\(--text-color\)/g, '#000')
                .replace(/<(rect|path)\b[^>]*\bdata-edge=[^>]*\/>/g, '').replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `).replace(/(<svg[^>]*?) xmlns="http:\/\/www\.w3\.org\/2000\/svg"([^>]*?xmlns=)/, '$1$2');
            const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src); await im.decode();
            const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
            g.drawImage(im, 0, 0, w, h);
            const d = g.getImageData(0, 0, w, h).data, o = new Uint8Array(w * h);
            for (let i = 0; i < w * h; i++) o[i] = d[i * 4 + 3] <= 127 ? 0 : d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 3 * 128 ? 2 : 1;
            return o;
        };
        const big = await cls(ref, W * S, H * S), small = await cls(ref, W, H);
        let base = 0;
        for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) if (big[y * W * S + x] !== small[Math.floor(y / S) * W + Math.floor(x / S)]) base++;
        const errs = [];
        for (const c of cands) { const m = await cls(c, W * S, H * S); let e = 0; for (let i = 0; i < m.length; i++) if (m[i] !== big[i]) e++; errs.push(e / (S * S)); }
        return { base: base / (S * S), errs };
    }, { ref, cands, W, H, S });
}

// Pages to work in at once (each flag's tracing and measuring is mostly the browser's).
export const PAGES = Math.max(1, Math.min(6, os.cpus().length));

// pages: browser pages to work in; out: key → the flag as build/flags.mjs draws it (no id, no xmlns).
export async function flagTiers(pages, out) {
    if (!Array.isArray(pages)) pages = [pages];
    const tiers = {}, lite = {};
    // A hatched flag's patterns don't paint when it's drawn from its file by <use> (a page's baked flag; Chrome looks for
    // them in the page), so a hatched flag always has every copy, 960 high as well, its hatching traced into shapes, and
    // a page draws it from one of them (tiers.json's _patterned; the full drawing is for inline use and the editor).
    const patterned = Object.keys(out).filter((k) => /<pattern\b/.test(out[k])).sort();
    const todo = Object.entries(out);
    await Promise.all(pages.map(async (page) => { for (let job; (job = todo.shift());) await one(page, ...job); }));
    async function one(page, k, v) {
        const always = patterned.includes(k);
        if (gz(v) < 1500 && !always) return;
        const vb = v.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
        const svg = v.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
        const noEdge = svg.replace(/<svg x=[^>]*overflow="visible"><path[^>]*data-edge[^>]*\/><\/svg>/, '');
        const edge = (v.match(/<svg x=[^>]*overflow="visible"><path[^>]*data-edge[^>]*\/><\/svg>/) || v.match(/<rect\b[^>]*\bdata-edge=[^>]*\/>/) || [''])[0];
        let above = gz(v);
        for (const H of TIERS) {
            if (H === 960 && !always) continue;
            const unit = H / vb[1];   // pixels of this height to a frame unit
            // The candidates, each its ground light and its ink dark: traced at this height, or at twice it (a detail
            // a pixel wide keeps its shape), on a grid of whole pixels or halves.
            const cands = [], px = {};
            for (const [ss, q] of CANDIDATES) {
                px[ss] = px[ss] || { ink: await pixels(page, noEdge, { H: H * ss, mask: 'dark', edge: false }), ground: await pixels(page, noEdge, { H: H * ss, mask: 'painted', edge: false }) };
                const ink = fitted(px[ss].ink, { ss, grid: q }), ground = fitted(px[ss].ground, { ss, grid: q });
                const f = unit * q, sc = f === 1 ? '' : ` transform="scale(${+(1 / f).toFixed(5)})"`;
                cands.push(`<svg viewBox="0 0 ${vb[0]} ${vb[1]}" fill="var(--flag-dark)">`
                    + (isFrame(ground) ? `<path fill="var(--flag-light)" d="M0 0h${vb[0]}v${vb[1]}H0z" data-l="0"/>` : `<path fill="var(--flag-light)" d="${pathData(ground.loops, q)}"${sc} data-l="0"/>`)
                    + `<path d="${pathData(ink.loops, q)}"${sc} data-l="1"/>${edge}</svg>`);
            }
            // Of those near as true to the drawing as its own pixels at this height (within a tenth: over every flag
            // they come out truer), the lightest, a pixel astray counted as a twentieth of a byte (so a far truer one a
            // few bytes heavier wins); if none is, the truest.
            const { base, errs } = await faith(page, noEdge, cands, Math.round(H * vb[0] / vb[1]), H);
            const ok = cands.map((c, i) => i).filter((i) => errs[i] <= base * 1.1);
            const score = (i) => gz(cands[i]) + 0.05 * errs[i];
            const pick = ok.length ? ok.reduce((a, b) => (score(b) < score(a) ? b : a)) : errs.indexOf(Math.min(...errs));
            const t = cands[pick];
            if (process.env.FLAGS_VERBOSE) console.log(k, H, 'base', base.toFixed(0), cands.map((c, i) => `${CANDIDATES[i]}: ${gz(c)} B, ${errs[i].toFixed(0)}`).join(' | '), '→', CANDIDATES[pick].join());
            if (gz(t) > above * 0.85 && !always) continue;
            (lite[H] = lite[H] || {})[k] = t; (tiers[k] = tiers[k] || []).unshift(H); above = gz(t);
        }
    }
    console.log(`lighter copies: ${Object.keys(tiers).length} flags (${TIERS.map((H) => `${H}: ${Object.keys(lite[H] || {}).length}`).join(', ')})`);
    return { TIERS, tiers, lite, patterned };
}

// On its own: the copies again, from styles/flags/ (or FLAGS_OUT), the drawings left as they are.
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const DIR = process.env.FLAGS_OUT || path.join(ROOT, 'styles', 'flags');
    const ONLY = process.env.FLAGS_ONLY ? new Set(process.env.FLAGS_ONLY.split(',')) : null;
    const out = {};
    for (const k of JSON.parse(await fs.readFile(path.join(DIR, 'index.json'), 'utf8'))) {
        if (ONLY && !ONLY.has(k)) continue;
        out[k] = (await fs.readFile(path.join(DIR, `${k}.svg`), 'utf8')).replace(` id="f-${k}" xmlns="http://www.w3.org/2000/svg"`, '');
    }
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const { tiers, lite } = await flagTiers(await Promise.all(Array.from({ length: PAGES }, () => browser.newPage())), out);
    await browser.close();
    for (const H of TIERS) {
        const d = path.join(DIR, String(H));
        if (!ONLY) await fs.rm(d, { recursive: true, force: true });
        await fs.mkdir(d, { recursive: true });
        for (const k of Object.keys(out)) if (!(lite[H] || {})[k]) await fs.rm(path.join(d, `${k}.svg`), { force: true });
        for (const [k, v] of Object.entries(lite[H] || {})) await fs.writeFile(path.join(d, `${k}.svg`), v.replace('<svg ', `<svg id="f-${k}" xmlns="http://www.w3.org/2000/svg" `));
    }
    const all = JSON.parse(await fs.readFile(path.join(DIR, 'tiers.json'), 'utf8'));
    for (const k of Object.keys(out)) { if (tiers[k]) all[k] = tiers[k]; else delete all[k]; }
    await fs.writeFile(path.join(DIR, 'tiers.json'), JSON.stringify(Object.fromEntries(Object.entries(all).sort())));
}
