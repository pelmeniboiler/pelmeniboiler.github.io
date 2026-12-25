// build/scroll.mjs — scroll in posts, drawn by ACANTHUS (pelmeniboiler/acanthus; build/releases.json takes it into
// _site/scripts/acanthus.mjs) here at the build, so every reader gets the same drawing and nothing to run.
//
// First letters: <p class="initial" data-key="…"> opens with its first letter in a square of scroll. The letter is each
// language's own (so this runs once its words are in), in the first font below that has it; a letter none of them has
// stays a big plain one (article.css, .initial:not(.drawn)). The drawing is a mask in the theme's text colour, one file
// a letter in /styles/scroll/, and the real letter stays in the text for screen readers, search and copying.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openSync } from 'fontkit';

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

// ACANTHUS writes for any size; here the size is known, so its points go on a coarser grid, and those that then add
// nothing go. (Its paths are M, then L or l and whole numbers, then z.)
function lighter(svg) {
    const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), step = (FINE * w) / (SIDE * 1.096);
    const path = (d) => d.replace(/M(-?[\d.]+)[ ,]?(-?[\d.]+)([^M]*)/g, (all, mx, my, rest) => {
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
    const inner = svg.trim().replace(/^<svg[^>]*>|<\/svg>$/g, '')
        .replace(/ d="([^"]*)"/g, (_m, d) => ` d="${path(d)}"`)
        .replace(/stroke-width="([\d.]+)"/g, (_m, v) => `stroke-width="${+(v / step).toFixed(2)}"`)
        .replace(/<path[^>]* d=""[^>]*\/>/g, '');
    if (/transform=/.test(inner)) throw new Error('scroll: a transform in the drawing');
    return { box: [x, y, w, h].map((v) => Math.round(v / step)), inner };
}

const drawn = new Map();   // letter → its file's address, or null
async function letterFile(letter, outDir) {
    if (!drawn.has(letter)) drawn.set(letter, (async () => {
        const d = outline(letter, path.join(outDir, 'styles', 'fonts'));
        if (!d) return null;
        const { scrollwork, readSvg } = await import(pathToFileURL(path.join(outDir, 'scripts', 'acanthus.mjs')).href);
        const rings = [[[0, 0], [SIDE, 0], [SIDE, SIDE], [0, SIDE]], ...readSvg(`<svg viewBox="0 0 ${SIDE} ${SIDE}"><path d="${d}"/></svg>`)];
        // White is what shows of a mask, so the ink is white.
        const { svg } = scrollwork(rings, { composed: true, symmetry: 'none', holes: 'plain', bloom: false, size: SIDE * 0.3, detail: 0.75, seed: 5, ink: '#fff', paper: '#000' });
        const { box, inner } = lighter(svg), [x, y, w, h] = box, all = `x="${x}" y="${y}" width="${w}" height="${h}"`;
        const name = [...letter].map((c) => c.codePointAt(0).toString(16)).join('-');
        await fs.mkdir(path.join(outDir, DIR), { recursive: true });
        await fs.writeFile(path.join(outDir, DIR, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box.join(' ')}"><mask id="m" maskUnits="userSpaceOnUse" ${all}>${inner}</mask><rect ${all} mask="url(#m)"/></svg>`);
        return `/${DIR}/${name}.svg`;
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
        box.setAttribute('style', `-webkit-mask-image:url(${file});mask-image:url(${file})`);
        t.data = rest.slice(letter.length); t.before(real);
        p.prepend(box); p.classList.add('drawn');
    }
}

/** The same paragraphs as plain ones (the zine, which hasn't the article's stylesheet). */
export function plainInitials(root) {
    root.querySelectorAll('.initial-scroll').forEach((e) => e.remove());
    root.querySelectorAll('.initial-letter').forEach((e) => { e.replaceWith(...e.childNodes); });
    root.querySelectorAll('p.initial').forEach((p) => { p.removeAttribute('class'); p.normalize(); });
}
