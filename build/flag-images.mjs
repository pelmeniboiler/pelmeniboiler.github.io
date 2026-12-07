// build/flag-images.mjs — every flag as a small picture in each theme's colours, for flags in text.
//
// A flag emoji in a page (baked by build/emoji.mjs, or turned up later and drawn by scripts/emoji.js) is a
// picture, not the flag's SVG: at text size a 64-pixel picture is all a screen shows, and the browser has
// nothing to work out. The colours are settled here, not on the reader's machine:
//
//   - Every theme whose colours are fixed (light, dark, champagne … wordart: its palette read from
//     styles/pelmeni2025.css) gets its own copy of each flag, coloured here: the darker of the theme's text
//     and window colours plays the flag's dark, the other its light, and the flag's edge is the text colour.
//     img-flags/<theme>/<key>.webp
//   - Funky and Zikit pick their colours in the browser (at random, or from a photo), so they get a stencil:
//     img-flags/stencil/<key>.webp, three frames one above the other: the flag's shape, what is dark when
//     the edge is dark, what is dark when the edge is light. The stylesheet paints the shape in --flag-light
//     and the dark in --flag-dark (styles/pelmeni2025.css, .fl); settings.js marks :root.flag-inv when the
//     palette it picked has light text, which swaps them and takes the third frame.
//
// Each flag is drawn once by Chromium (its full drawing, from Standard's release: pelmeniboiler/standard-flags, fetched
// by build/releases.mjs into /_site/styles/flags/<key>.svg; in black and white: the
// engine that draws it on a page; librsvg gets the squeezed flags wrong), and every copy is coloured from
// those pixels. Outputs live in /_site/img-flags, kept between builds and cached in CI; a flag is drawn
// again only when its drawing, the palettes or this file change (cache.json), so Chromium is launched only
// then. map.json (build/emoji.mjs) carries each flag's version for the pages and scripts/emoji.js.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { SPLIT_THEMES } from './css-split.mjs';

export const STENCIL_THEMES = ['funky', 'zikit'];
export const FLAG_THEMES = ['light', 'dark', ...SPLIT_THEMES.filter((t) => !STENCIL_THEMES.includes(t))];
export const FLAG_PX = 64;            // high: a flag in text is 1em, so 64 covers 2em at 2x and 1em at 3x and more
export const FLAG_DIR = 'img-flags';  // in /_site
const VERSION = 1;                    // bump when the drawing or colouring below changes

// --- The palettes ----------------------------------------------------------------------------------------

const hex = (s) => {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
    if (!m) throw new Error(`flag-images: not a #hex colour: ${s}`);
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const lum = (rgb) => rgb.map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);

/** { theme: { dark: [r,g,b], light: [r,g,b], edgeLight } } for every fixed theme, from the stylesheet. */
export function palettes(css) {
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const block = (sel) => {
        const m = new RegExp(`(?:^|\\})\\s*${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css);
        if (!m) throw new Error(`flag-images: no ${sel} block in the stylesheet`);
        return Object.fromEntries([...m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((d) => [d[1], d[2].trim()]));
    };
    const base = block(':root');
    // var(--x, fallback), nested, against the theme's declarations over the base ones.
    const resolve = (value, vars, depth = 0) => {
        if (depth > 10) throw new Error('flag-images: var() loop');
        const at = value.indexOf('var(');
        if (at < 0) return value.trim();
        let i = at + 4, d = 1, comma = -1;
        for (; i < value.length && d; i++) { if (value[i] === '(') d++; else if (value[i] === ')') d--; else if (value[i] === ',' && d === 1 && comma < 0) comma = i; }
        const inner = value.slice(at + 4, i - 1), name = (comma < 0 ? inner : value.slice(at + 4, comma)).trim();
        const fallback = comma < 0 ? null : value.slice(comma + 1, i - 1);
        const got = vars[name] != null ? resolve(vars[name], vars, depth + 1) : fallback != null ? resolve(fallback, vars, depth + 1) : null;
        if (got == null) throw new Error(`flag-images: ${name} has no value`);
        return resolve(value.slice(0, at) + got + value.slice(i), vars, depth + 1);
    };
    const out = {};
    for (const t of FLAG_THEMES) {
        const vars = t === 'light' ? base : { ...base, ...block(`:root.${t}-mode`) };
        const text = hex(resolve('var(--text-color)', vars)), paper = hex(resolve('var(--win-bg-color, var(--bg-color))', vars));
        const textDarker = lum(text) <= lum(paper);
        out[t] = textDarker ? { dark: text, light: paper, edgeLight: false } : { dark: paper, light: text, edgeLight: true };
    }
    return out;
}

// --- Drawing ---------------------------------------------------------------------------------------------

const BW = (svg, edge) => svg.replaceAll('var(--flag-dark)', '#000').replaceAll('var(--flag-light)', '#fff')
    .replaceAll('var(--text-color)', edge);

/** The flag drawn W×H twice, edge dark then edge light: { w, h, a: RGBA, b: RGBA }. */
async function draw(page, svg) {
    const [vw, vh] = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) || [0, 640, 480]).slice(1).map(Number);
    const h = FLAG_PX, w = Math.round((h * vw) / vh);
    const src = (edge) => `data:image/svg+xml;base64,${Buffer.from(BW(svg, edge)).toString('base64')}`;
    await page.setContent(`<style>html,body{margin:0;background:transparent}img{display:block;width:${w}px;height:${h}px}</style>`
        + `<img src="${src('#000')}"><img src="${src('#fff')}">`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: w, height: 2 * h }, omitBackground: true });
    const raw = await sharp(png).ensureAlpha().raw().toBuffer();
    const n = w * h * 4;
    return { w, h, a: raw.subarray(0, n), b: raw.subarray(n, 2 * n) };
}

// The black-and-white drawing in a theme's two colours: how dark a pixel is says how much of each.
function colour(px, { dark, light }) {
    const out = Buffer.alloc(px.length);
    for (let i = 0; i < px.length; i += 4) {
        const k = 1 - px[i] / 255;
        for (let c = 0; c < 3; c++) out[i + c] = Math.round(light[c] + (dark[c] - light[c]) * k);
        out[i + 3] = px[i + 3];
    }
    return out;
}
// Three frames of alpha: the shape, the dark with the edge dark, the dark with the edge light.
function stencil({ w, h, a, b }) {
    const n = w * h * 4, out = Buffer.alloc(3 * n);
    for (let i = 0; i < n; i += 4) {
        out[i + 3] = a[i + 3];
        out[n + i + 3] = Math.round((a[i + 3] * (255 - a[i])) / 255);
        out[2 * n + i + 3] = Math.round((b[i + 3] * (255 - b[i])) / 255);
    }
    return out;
}
const webp = (raw, w, h, file) => sharp(raw, { raw: { width: w, height: h, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(file);

// --- The build step --------------------------------------------------------------------------------------

/**
 * Writes /_site/img-flags for every flag in outDir/styles/flags (Standard's drawings, fetched there by
 * build/releases.mjs; only what changed since the last build), its palettes from srcDir's stylesheet, and
 * returns { v: { key: version }, w: { key: width in em }, themes: FLAG_THEMES } for map.json.
 */
export async function flagImages(srcDir, outDir, { log = console.log } = {}) {
    const flagDir = path.join(outDir, 'styles', 'flags'), out = path.join(outDir, FLAG_DIR);
    let keys;
    try { keys = JSON.parse(await fs.readFile(path.join(flagDir, 'index.json'), 'utf8')); }
    catch { throw new Error(`flag-images: no flags in ${flagDir} (Standard's latest release, build/releases.json)`); }
    const pal = palettes(await fs.readFile(path.join(srcDir, 'styles', 'pelmeni2025.css'), 'utf8'));
    const dirs = [...FLAG_THEMES, 'stencil'];
    await Promise.all(dirs.map((d) => fs.mkdir(path.join(out, d), { recursive: true })));
    let cache = {};
    try { cache = JSON.parse(await fs.readFile(path.join(out, 'cache.json'), 'utf8')); } catch { /* first build */ }

    const salt = JSON.stringify([VERSION, FLAG_PX, FLAG_THEMES, pal]);
    const v = {}, w = {}, todo = [];
    const exists = (k) => Promise.all(dirs.map((d) => fs.access(path.join(out, d, `${k}.webp`)).then(() => true, () => false))).then((x) => x.every(Boolean));
    for (const k of keys) {
        const svg = await fs.readFile(path.join(flagDir, `${k}.svg`), 'utf8');
        v[k] = crypto.createHash('sha1').update(salt).update(svg).digest('hex').slice(0, 8);
        const [vw, vh] = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) || [0, 640, 480]).slice(1).map(Number);
        w[k] = +(vw / vh).toFixed(3);
        if (cache[k] !== v[k] || !(await exists(k))) todo.push([k, svg]);
    }

    if (todo.length) {
        const { chromium } = await import('playwright');
        let browser;
        try { browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}); }
        catch (e) { throw new Error(`flag-images: ${todo.length} flag picture(s) to draw and no Chromium (npx playwright install chromium, or set CHROMIUM_PATH): ${e.message.split('\n')[0]}`); }
        const queue = [...todo];
        const worker = async () => {
            const page = await browser.newPage();
            for (let job; (job = queue.shift());) {
                const [k, svg] = job, d = await draw(page, svg);
                await Promise.all([
                    ...FLAG_THEMES.map((t) => webp(colour(pal[t].edgeLight ? d.b : d.a, pal[t]), d.w, d.h, path.join(out, t, `${k}.webp`))),
                    webp(stencil(d), d.w, 3 * d.h, path.join(out, 'stencil', `${k}.webp`)),
                ]);
                cache[k] = v[k];
            }
            await page.close();
        };
        try { await Promise.all(Array.from({ length: 4 }, worker)); } finally { await browser.close(); }
    }

    // Flags no longer drawn go, and anything else left in the folder.
    for (const f of await fs.readdir(out)) if (!dirs.includes(f) && f !== 'cache.json') await fs.rm(path.join(out, f), { recursive: true, force: true });
    const keep = new Set(keys);
    for (const d of dirs) for (const f of await fs.readdir(path.join(out, d))) if (!keep.has(f.replace(/\.webp$/, ''))) await fs.rm(path.join(out, d, f));
    for (const k of Object.keys(cache)) if (!keep.has(k)) delete cache[k];
    await fs.writeFile(path.join(out, 'cache.json'), JSON.stringify(Object.fromEntries(Object.entries(cache).sort())));
    log(`  → ${keys.length} flags × ${FLAG_THEMES.length} themes + stencils (${todo.length} drawn, ${keys.length - todo.length} cached).`);
    return { v, w, themes: FLAG_THEMES };
}

/** The rule a page needs for a flag: its picture in each theme, and its stencil. */
export const flagRule = (key, ver, themes = FLAG_THEMES) =>
    `.fl-${key}{${themes.map((t) => `--fl-${t}:url(/${FLAG_DIR}/${t}/${key}.webp?v=${ver})`).join(';')};--fl-st:url(/${FLAG_DIR}/stencil/${key}.webp?v=${ver})}`;
