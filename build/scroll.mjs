// build/scroll.mjs — scroll in posts, drawn by ACANTHUS (pelmeniboiler/acanthus; build/releases.json takes it into
// _site/scripts/acanthus.mjs) here at the build, so every reader gets the same drawing and nothing to run.
//
// First letters: <p class="initial" data-key="…"> opens with its first letter in a square of scroll. The letter is each
// language's own (so this runs once its words are in), in the first font below that has it; a letter none of them has
// stays a big plain one (article.css, .initial:not(.drawn)). The drawing is a mask in the theme's text colour, one file
// a letter in /styles/scroll/, and the real letter stays in the text for screen readers, search and copying.
//
// Dividers: <hr class="scroll">, drawn at two sizes, for wide pages and for phones.
//
// Shapes: <span class="scroll-shape" data-scroll="star">, from build/scroll-shapes.mjs.
//
// The frame: a post whose head says <meta name="scroll" content="frame"> gets one round it, with a headpiece and a
// tailpiece. bakeFrame wraps the words; the reader's browser draws the frame round them (scripts/scroll-fit.js).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openSync } from 'fontkit';
import { lighter, ornament, edge } from '../scripts/scroll-draw.mjs';
import { shape, boxOf } from './scroll-shapes.mjs';

const FONTS = [['FrankRuhl.ttf', 900], ['EBGaramond.ttf', 800], ['Garaflect.ttf']];
const DIR = 'styles/scroll';
const OP = { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' };
const SIDE = 100, LETTER = 0.76;   // the square's side, and how much of it the letter's longer side takes
const FINE = 0.04;                 // the drawing's points stand on a grid this fine (a twentieth of a pixel on the page)

// Its outline, in the middle of the square, or null.
function outline(letter, fontsDir) {
    for (const [file, wght] of FONTS) {
        let font = openSync(path.join(fontsDir, file));
        if (wght) font = font.getVariation({ wght });
        const run = font.layout(letter);
        if (!run.glyphs.length || run.glyphs.some((g) => g.id === 0)) continue;
        const cmds = [];   // (a letter with marks is several glyphs)
        let x = 0;
        run.glyphs.forEach((g, i) => { const p = run.positions[i]; for (const c of g.path.commands) cmds.push([OP[c.command], c.args.map((v, j) => v + (j % 2 ? p.yOffset : x + p.xOffset))]); x += p.xAdvance; });
        const xs = cmds.flatMap(([, a]) => a.filter((_, j) => !(j % 2))), ys = cmds.flatMap(([, a]) => a.filter((_, j) => j % 2));
        if (!xs.length) return null;
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = (SIDE * LETTER) / Math.max(x1 - x0, y1 - y0);
        return cmds.map(([op, a]) => op + a.map((v, j) => (SIDE / 2 + (j % 2 ? (y0 + y1) / 2 - v : v - (x0 + x1) / 2) * k).toFixed(3)).join(' ')).join('');
    }
    return null;
}

/** A letter in a square of scroll, from the site built in outDir: { box, inner, all }, or null where no font here has it. */
export async function letterDrawing(letter, outDir) {
    const d = outline(letter, path.join(outDir, 'styles', 'fonts'));
    if (!d) return null;
    const { scrollwork, readSvg } = await import(pathToFileURL(path.join(outDir, 'scripts', 'acanthus.mjs')).href);
    const rings = [[[0, 0], [SIDE, 0], [SIDE, SIDE], [0, SIDE]], ...readSvg(`<svg viewBox="0 0 ${SIDE} ${SIDE}"><path d="${d}"/></svg>`)];
    // White is what shows of a mask, so the ink is white.
    const { svg } = scrollwork(rings, { composed: true, symmetry: 'none', holes: 'plain', bloom: false, size: SIDE * 0.3, detail: 0.75, seed: 5, ink: '#fff', paper: '#000' });
    const at = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), step = (FINE * at[2]) / (SIDE * 1.096), box = at.map((v) => Math.round(v / step));
    const inner = lighter(svg.trim().replace(/^<svg[^>]*>|<\/svg>$/g, ''), step), [x, y, w, h] = box, all = `x="${x}" y="${y}" width="${w}" height="${h}"`;
    return { box, inner, all };
}

// A drawing and its outline (scripts/scroll-draw.mjs), as the properties article.css takes them by.
const look = (as, file) => `--${as}:url(/${file});--${as}-edge:url(/${file.replace(/\.svg$/, '-edge.svg')})`;
const drawn = new Map();   // letter → its file, as look() gives it, or null
async function letterFile(letter, outDir) {
    if (!drawn.has(letter)) drawn.set(letter, (async () => {
        const got = await letterDrawing(letter, outDir);
        if (!got) return null;
        const { box, inner, all } = got, [x, y, w, h] = box;
        const name = [...letter].map((c) => c.codePointAt(0).toString(16)).join('-');
        await fs.mkdir(path.join(outDir, DIR), { recursive: true });
        await fs.writeFile(path.join(outDir, DIR, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box.join(' ')}"><mask id="m" maskUnits="userSpaceOnUse" ${all}>${inner}</mask><rect ${all} mask="url(#m)"/></svg>`);
        await fs.writeFile(path.join(outDir, DIR, `${name}-edge.svg`), edge(box, `M0 0h${w + 2 * x}v${h + 2 * y}H0z`, (w + 2 * x) * 0.0205));
        return look('ink', `${DIR}/${name}.svg`);
    })());
    return drawn.get(letter);
}

/** Draws the first letter of every p.initial in a page whose words are in. */
export async function bakeInitials(doc, lang, outDir) {
    for (const p of doc.querySelectorAll('p.initial')) {
        const walk = doc.createTreeWalker(p, 4 /* text */);
        let t; while ((t = walk.nextNode()) && !t.data.trim());
        if (!t) continue;
        // An opening mark goes with the letter: “When… opens with a W.
        const [, before, rest] = t.data.match(/^(\s*[\p{Pi}\p{Ps}\p{Po}\p{Pd}"]*)([\s\S]*)$/u);
        const letter = rest && [...new Intl.Segmenter(lang === 'gt' ? 'en' : lang, { granularity: 'grapheme' }).segment(rest)][0].segment;
        const file = letter && await letterFile(letter, outDir);
        if (!file) continue;
        const real = doc.createElement('span'), box = doc.createElement('span');
        real.className = 'initial-letter'; real.textContent = before + letter;
        box.className = 'initial-scroll'; box.setAttribute('aria-hidden', 'true');
        box.setAttribute('style', file);
        t.data = rest.slice(letter.length); t.before(real);
        p.prepend(box); p.classList.add('drawn');
    }
}

const WIDE = { rule: 420, tail: 400 }, NARROW = 180;
async function ornamentFile(kind, W, outDir) {
    const file = `${DIR}/${kind}-${W}.svg`;
    if (!drawn.has(file)) drawn.set(file, (async () => {
        const { scrollwork } = await import(pathToFileURL(path.join(outDir, 'scripts', 'acanthus.mjs')).href);
        await fs.mkdir(path.join(outDir, DIR), { recursive: true });
        const o = ornament(scrollwork, kind, W);
        await fs.writeFile(path.join(outDir, file), o.ink); await fs.writeFile(path.join(outDir, file.replace(/\.svg$/, '-edge.svg')), o.edge);
        return file;
    })());
    return drawn.get(file);
}
const bothSizes = async (kind, outDir) => `${look('wide', await ornamentFile(kind, WIDE[kind], outDir))};${look('narrow', await ornamentFile(kind, NARROW, outDir))}`;

/** Draws every hr.scroll. */
export async function bakeDividers(doc, outDir) {
    for (const hr of doc.querySelectorAll('hr.scroll')) hr.setAttribute('style', await bothSizes('rule', outDir));
}

/** Draws every .scroll-shape. */
export async function bakeShapes(doc, outDir) {
    for (const el of doc.querySelectorAll('.scroll-shape[data-scroll]')) {
        const name = el.getAttribute('data-scroll'), box = boxOf(name), file = `${DIR}/shape-${name}.svg`;
        if (!box) throw new Error(`scroll: no shape called "${name}" (build/scroll-shapes.mjs)`);
        if (!drawn.has(file)) drawn.set(file, (async () => {
            const { scrollwork, readSvg } = await import(pathToFileURL(path.join(outDir, 'scripts', 'acanthus.mjs')).href);
            const letter = (c, x, y, w) => { const rings = readSvg(`<svg viewBox="0 0 ${SIDE} ${SIDE}"><path d="${outline(c, path.join(outDir, 'styles', 'fonts'))}"/></svg>`), k = w / (SIDE * LETTER); return rings.map((r) => r.map(([u, v]) => [x + (u - SIDE / 2) * k, y + (v - SIDE / 2) * k])); };
            const o = shape(scrollwork, name, letter);
            await fs.mkdir(path.join(outDir, DIR), { recursive: true });
            await fs.writeFile(path.join(outDir, file), o.ink); await fs.writeFile(path.join(outDir, file.replace(/\.svg$/, '-edge.svg')), o.edge);
        })());
        await drawn.get(file);
        el.setAttribute('style', `${look('ink', file)};aspect-ratio:${box.join('/')}`);
    }
}

/** The article's words in a frame, if its head asks; the strip of related posts stays outside it. */
export async function bakeFrame(doc, outDir) {
    const article = doc.querySelector('meta[name="scroll"][content="frame"]') && doc.querySelector('article.content');
    if (!article) return;
    const div = (cls) => { const d = doc.createElement('div'); d.className = cls; return d; };
    const page = div('scroll-page'), frame = div('scroll-frame'), text = div('scroll-text'), head = div('scroll-head'), tail = div('scroll-tail');
    for (const e of [head, tail]) e.setAttribute('aria-hidden', 'true');
    tail.setAttribute('style', await bothSizes('tail', outDir));
    text.append(head, ...[...article.childNodes].filter((n) => !(n.nodeType === 1 && n.matches('nav.related'))));
    frame.append(text, tail); page.append(frame); article.prepend(page); article.classList.add('framed');
}

/** The article's words again without the scroll (the zine, which hasn't the article's stylesheet). */
export function plainScroll(root) {
    root.querySelectorAll('.scroll-head, .scroll-tail').forEach((e) => e.remove());
    root.querySelectorAll('.scroll-page').forEach((e) => { e.replaceWith(...e.querySelector('.scroll-text').childNodes); });
    root.querySelectorAll('hr.scroll').forEach((e) => { e.removeAttribute('class'); e.removeAttribute('style'); });
    plainInitials(root);
}

/** The same paragraphs as plain ones. */
function plainInitials(root) {
    root.querySelectorAll('.initial-scroll').forEach((e) => e.remove());
    root.querySelectorAll('.initial-letter').forEach((e) => { e.replaceWith(...e.childNodes); });
    root.querySelectorAll('p.initial').forEach((p) => { p.removeAttribute('class'); p.normalize(); });
}
