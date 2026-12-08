// build/generate-cursors.mjs
// Generate the site's custom SVG cursor set, tinted to each theme's text colour
// (with a bg-colour halo so they stay legible on any background). Cursor url()s
// can't read CSS variables, so we bake one data-URI per theme and expose them as
// --cur-* custom properties; the element rules just reference those.
//
// Output is injected into styles/pelmeni2025.css between the CURSORS markers, so
// it rides the file's existing ?v= hash. Re-run (npm run cursors) if the theme
// palette or a shape changes.  Usage:  npm run cursors

import { promises as fs } from 'node:fs';
import path from 'node:path';

const CSS = path.join(process.cwd(), 'styles/pelmeni2025.css');

// --- Cursor shapes (24×24). Each is a function of (ink, halo) colours. ---------
// Every cursor CSS names (but auto and none), drawn in the theme's two colours: the ink, haloed in
// the background colour so it reads on anything. No cursor moves: the hourglass stands still.
// Each ends within 19px right of its hotspot (scripts/tooltip.js sets its labels 18px right of it).
// The author's pointing-hand design (viewBox 0 0 1080 1080; the hand's bbox is
// ~222,235 → 702,893). We crop to that bbox in the cursor and add a bg-colour
// halo under the text-colour fill (never a hardcoded #000 — the "black svg" bug).
const P_HAND = "m690.8 603.9l-49 201.1h-288.8v-265h93.29zm-291.27-287.01c-26.18 0-45.98-19.07-45.98-38.77 0-19.7 20.52-43.12 46.7-43.12 26.18 0 46.54 23.84 46.54 43.54 0 19.7-21.08 38.35-47.26 38.35zm47.34-39.38v262.49h-93.75v-262.49zm45.66 259.38c-26.18 0-45.98-19.07-45.98-38.77 0-19.7 20.53-43.12 46.71-43.12 26.18 0 46.53 23.84 46.53 43.54 0 19.7-21.08 38.35-47.26 38.35zm47.34-39.38v262.49h-93.74v-262.49zm46.65 56.38c-26.18 0-48.35-15.73-48.35-35.42 0-19.7 22.9-46.47 49.08-46.47 26.18 0 46.54 23.84 46.54 43.54 0 19.7-21.09 38.35-47.27 38.35zm47.35-39.38v262.49l-96.17-0.41c0 0-4.28-260.97-0.71-262.06zm29.75 85.54c-21.22 0-37.27-17.94-37.27-36.48 0-18.54 16.64-40.57 37.86-40.57 21.22 0 37.73 22.43 37.73 40.97 0 18.53-17.09 36.08-38.32 36.08zm38.38-37.05l-62.02 249.27h-76l62.02-249.27zm-60 239v91h-290v-91zm-353.17-232.19c-24.83 12.77-52.91 4.34-62.53-14.34-9.61-18.69-1.57-50.92 23.27-63.69 24.83-12.78 55.78-0.09 65.39 18.59 9.61 18.69-1.3 46.66-26.13 59.44zm25.7-60.45l128.06 249-88.93 45.73-128.06-248.99z";
// Her hand is a palm, then each finger as a round tip and a bar (index 1-2, middle 3-4, ring 5-6,
// little 7-8), the cuff (9) and the thumb (10-11). Grab and grabbing are her hand with its fingers
// moved: all of them up, open; the index down among the others, closed.
const handParts = (() => {
    let x = 0, y = 0;
    return P_HAND.split(/(?=m)/).map((p) => {
        const m = p.match(/^m(-?[\d.]+)[ ,]?(-?[\d.]+)/);
        x += +m[1]; y += +m[2];
        return { x, y, rest: p.slice(m[0].length) };
    });
})();
// A finger is raised by lengthening it from where it meets the palm, so its foot stays where she drew it:
// the tip moves up its line, the bar's top with it and the bar grows by as much. Lowered, it slides down.
const hand = (edit) => handParts.map((p, i) => {
    const e = edit[i] || {};
    return `M${+(p.x + (e.dx || 0)).toFixed(2)} ${+(p.y + (e.dy || 0)).toFixed(2)}${e.rest ? e.rest(p.rest) : p.rest}`;
}).join('');
const longer = (by) => (rest) => rest.replace('v262.49', `v${262.49 + by}`).replace('v-262.49', `v-${262.49 + by}`)
    .replace('c0 0-4.28-260.97-0.71-262.06', `c0 0-4.28-${260.97 + by}-0.71-${(262.06 + by).toFixed(2)}`);
const LITTLE = 130 / 249.27; // the little finger leans: raised 130 up its line, it moves right by 62.02 of every 249.27
const P_OPEN = hand({
    3: { dy: -200 }, 4: { dy: -200, rest: longer(200) },
    5: { dy: -180 }, 6: { dy: -180, rest: longer(180) },
    7: { dx: 62.02 * LITTLE, dy: -130 },
    8: { dx: 62.02 * LITTLE, dy: -130, rest: (r) => r.replace('l-62.02 249.27', `l${-(62.02 * (1 + LITTLE)).toFixed(2)} ${379.27}`).replace('l62.02-249.27', `l${(62.02 * (1 + LITTLE)).toFixed(2)}-379.27`) },
});
const P_FIST = hand({ 1: { dy: 220 }, 2: { dy: 220 } });
const handSVG = (d) => (k, h) => `<path d='${d}' fill='${h}' stroke='${h}' stroke-width='58' stroke-linejoin='round'/><path d='${d}' fill='${k}'/>`;

// A solid ink shape, haloed; ink lines, haloed; a shape in the background colour outlined in ink.
const solid = (d, k, h) => `<path d='${d}' fill='${k}' stroke='${h}' stroke-width='1.1' stroke-linejoin='round'/>`;
const lines = (d, k, h, w = 1.5) => `<path d='${d}' stroke='${h}' stroke-width='${w + 1.9}' fill='none' stroke-linecap='round' stroke-linejoin='round'/><path d='${d}' stroke='${k}' stroke-width='${w}' fill='none' stroke-linecap='round' stroke-linejoin='round'/>`;
const outlined = (d, k, h, w = 1.3) => `<path d='${d}' fill='${h}' stroke='${h}' stroke-width='${w + 2.3}' stroke-linejoin='round'/><path d='${d}' fill='${h}' stroke='${k}' stroke-width='${w}' stroke-linejoin='round'/>`;
const ink = (d, k, w = 1.3) => `<path d='${d}' stroke='${k}' stroke-width='${w}' fill='none' stroke-linecap='round'/>`;
const turn = (a, svg) => `<g transform='rotate(${a} 12 12)'>${svg}</g>`;
// The small arrow that copy's glyph sits beside: the arrows with something to say carry it.
const ARROW_S = 'M2,1 L2,13 L5.5,10 L8,15 L9.8,14.2 L7.3,9.3 L11.5,9.2 Z';
const arrowS = (k, h) => `<path d='${ARROW_S}' fill='${k}' stroke='${h}' stroke-width='1' stroke-linejoin='round'/>`;
const ring = (cx, cy, r) => `M${cx + r},${cy} A${r},${r} 0 1 1 ${cx - r},${cy} A${r},${r} 0 1 1 ${cx + r},${cy} Z`;
// The hourglass: glass in the background colour, ink bars, the sand half run through.
const hourglass = (k, h, w = 1.3) => outlined('M5.5,2 H18.5 V4.5 H17 C17,9 13.4,10.6 13.4,12 C13.4,13.4 17,15 17,19.5 H18.5 V22 H5.5 V19.5 H7 C7,15 10.6,13.4 10.6,12 C10.6,10.6 7,9 7,4.5 H5.5 Z', k, h, w)
    + `<path d='M5.5,2 H18.5 V4.5 H5.5 Z M5.5,19.5 H18.5 V22 H5.5 Z M9,7.2 H15 C14.3,9 12.7,10 12,11 C11.3,10 9.7,9 9,7.2 Z M8.4,19.5 C8.8,16.9 11,16 12,15.2 C13,16 15.2,16.9 15.6,19.5 Z' fill='${k}'/>`;
const DOUBLE = 'M2,12 L6.5,7.5 V10.5 H17.5 V7.5 L22,12 L17.5,16.5 V13.5 H6.5 V16.5 Z';
const toEdge = (k, h) => lines('M7,3 H17', k, h, 1.8) + solid('M12,5 L16.5,9.5 H13.5 V21 H10.5 V9.5 H7.5 Z', k, h);
const split = (k, h) => lines('M10.5,4 V20 M13.5,4 V20', k, h, 1.4) + solid('M2,12 L6,8 V10.8 H8.6 V13.2 H6 V16 Z M22,12 L18,16 V13.2 H15.4 V10.8 H18 V8 Z', k, h);
const lens = (k, h, d) => lines('M15,15 L20.5,20.5', k, h, 3) + outlined(ring(10, 10, 6.5), k, h, 1.6) + ink(d, k, 1.6);

// hotspot [x,y] is where the click actually lands. vb/w/h default to a 24×24 box.
const SHAPES = {
    default: { hot: [3, 2], fallback: 'auto', svg: (k, h) =>
        `<path d='M3,2 L3,20 L8,15.5 L11.5,22.5 L14.3,21.2 L10.9,14.6 L17,14.5 Z' fill='${k}' stroke='${h}' stroke-width='1.1' stroke-linejoin='round'/>` },
    'context-menu': { hot: [2, 1], fallback: 'context-menu', svg: (k, h) =>
        arrowS(k, h) + outlined('M11,10 H20 V21 H11 Z', k, h) + ink('M13,13.5 H18 M13,16 H18 M13,18.5 H18', k, 1.2) },
    help: { hot: [2, 1], fallback: 'help', svg: (k, h) =>
        arrowS(k, h) + outlined(ring(15.5, 16, 5.5), k, h) + ink('M13.8,14.6 C13.8,13.4 14.6,12.7 15.5,12.7 C16.5,12.7 17.3,13.4 17.3,14.4 C17.3,15.6 15.5,15.8 15.5,17.2', k, 1.4) + `<circle cx='15.5' cy='19.3' r='0.85' fill='${k}'/>` },
    // The author's pointing hand, cropped to its bbox, ink fill over a bg halo.
    pointer: { hot: [9, 2], fallback: 'pointer', vb: '176 188 572 752', w: 24, h: 32, svg: (k, h) =>
        `<path d='${P_HAND}' fill='${h}' stroke='${h}' stroke-width='58' stroke-linejoin='round'/><path d='${P_HAND}' fill='${k}'/>` },
    progress: { hot: [2, 1], fallback: 'progress', svg: (k, h) =>
        arrowS(k, h) + `<g transform='translate(9.6 9.4) scale(0.52)'>${hourglass(k, h, 2.2)}</g>` },
    wait: { hot: [12, 12], fallback: 'wait', svg: (k, h) => hourglass(k, h) },
    cell: { hot: [12, 12], fallback: 'cell', svg: (k, h) => outlined('M9,3 H15 V9 H21 V15 H15 V21 H9 V15 H3 V9 H9 Z', k, h) },
    crosshair: { hot: [12, 12], fallback: 'crosshair', svg: (k, h) => lines('M12,2 V9 M12,15 V22 M2,12 H9 M15,12 H22', k, h) },
    text: { hot: [12, 12], fallback: 'text', svg: (k, h) =>
        `<path d='M8,3 H16 M8,21 H16 M12,3 V21' stroke='${h}' stroke-width='3.4' fill='none' stroke-linecap='round'/><path d='M8,3 H16 M8,21 H16 M12,3 V21' stroke='${k}' stroke-width='1.5' fill='none' stroke-linecap='round'/>` },
    'vertical-text': { hot: [12, 12], fallback: 'vertical-text', svg: (k, h) => lines('M3,8 V16 M21,8 V16 M3,12 H21', k, h) },
    alias: { hot: [2, 1], fallback: 'alias', svg: (k, h) =>
        arrowS(k, h) + lines('M12.5,21 C12.5,16.5 14,14 17,14', k, h, 1.6) + solid('M16.5,10.5 L20.5,14 L16.5,17.5 Z', k, h) },
    // Arrow plus the two-rectangle "copy" glyph.
    copy: { hot: [2, 1], fallback: 'copy', svg: (k, h) =>
        `<path d='M2,1 L2,13 L5.5,10 L8,15 L9.8,14.2 L7.3,9.3 L11.5,9.2 Z' fill='${k}' stroke='${h}' stroke-width='1' stroke-linejoin='round'/><rect x='13' y='13' width='8' height='9' rx='1.3' fill='${h}' stroke='${k}' stroke-width='1.3'/><rect x='11' y='11' width='8' height='9' rx='1.3' fill='${h}' stroke='${k}' stroke-width='1.3'/>` },
    move: { hot: [12, 12], fallback: 'move', svg: (k, h) =>
        `<path d='M12,2 l3,3 h-2 v5 h5 v-2 l3,3 l-3,3 v-2 h-5 v5 h2 l-3,3 l-3,-3 h2 v-5 h-5 v2 l-3,-3 l3,-3 v2 h5 v-5 h-2 z' fill='${k}' stroke='${h}' stroke-width='1.1' stroke-linejoin='round'/>` },
    'no-drop': { hot: [2, 1], fallback: 'no-drop', svg: (k, h) =>
        arrowS(k, h) + outlined(ring(15.5, 16, 5.5), k, h, 1.6) + ink('M11.6,12.1 L19.4,19.9', k, 1.6) },
    'not-allowed': { hot: [12, 12], fallback: 'not-allowed', svg: (k, h) => lines(`${ring(12, 12, 8)} M6.4,6.4 L17.6,17.6`, k, h, 2.2) },
    grab: { hot: [12, 16], fallback: 'grab', vb: '176 188 610 752', w: 26, h: 32, svg: handSVG(P_OPEN) },
    grabbing: { hot: [12, 18], fallback: 'grabbing', vb: '176 188 572 752', w: 24, h: 32, svg: handSVG(P_FIST) },
    'all-scroll': { hot: [12, 12], fallback: 'all-scroll', svg: (k, h) =>
        solid(`M12,2 L15.5,6.5 H8.5 Z M12,22 L8.5,17.5 H15.5 Z M2,12 L6.5,8.5 V15.5 Z M22,12 L17.5,15.5 V8.5 Z ${ring(12, 12, 2)}`, k, h) },
    'col-resize': { hot: [12, 12], fallback: 'col-resize', svg: split },
    'row-resize': { hot: [12, 12], fallback: 'row-resize', svg: (k, h) => turn(90, split(k, h)) },
    'n-resize': { hot: [12, 12], fallback: 'n-resize', svg: toEdge },
    'e-resize': { hot: [12, 12], fallback: 'e-resize', svg: (k, h) => turn(90, toEdge(k, h)) },
    's-resize': { hot: [12, 12], fallback: 's-resize', svg: (k, h) => turn(180, toEdge(k, h)) },
    'w-resize': { hot: [12, 12], fallback: 'w-resize', svg: (k, h) => turn(270, toEdge(k, h)) },
    'ne-resize': { hot: [12, 12], fallback: 'ne-resize', svg: (k, h) => turn(45, toEdge(k, h)) },
    'nw-resize': { hot: [12, 12], fallback: 'nw-resize', svg: (k, h) => turn(315, toEdge(k, h)) },
    'se-resize': { hot: [12, 12], fallback: 'se-resize', svg: (k, h) => turn(135, toEdge(k, h)) },
    'sw-resize': { hot: [12, 12], fallback: 'sw-resize', svg: (k, h) => turn(225, toEdge(k, h)) },
    'ew-resize': { hot: [12, 12], fallback: 'ew-resize', svg: (k, h) => solid(DOUBLE, k, h) },
    'ns-resize': { hot: [12, 12], fallback: 'ns-resize', svg: (k, h) => turn(90, solid(DOUBLE, k, h)) },
    'nesw-resize': { hot: [12, 12], fallback: 'nesw-resize', svg: (k, h) => turn(-45, solid(DOUBLE, k, h)) },
    'nwse-resize': { hot: [12, 12], fallback: 'nwse-resize', svg: (k, h) => turn(45, solid(DOUBLE, k, h)) },
    'zoom-in': { hot: [10, 10], fallback: 'zoom-in', svg: (k, h) => lens(k, h, 'M7,10 H13 M10,7 V13') },
    'zoom-out': { hot: [10, 10], fallback: 'zoom-out', svg: (k, h) => lens(k, h, 'M7,10 H13') },
};

// One cursor as a CSS value: the SVG as a data URI (only what must be escaped is), its hotspot, and
// the browser's own of that name should the picture ever fail.
const cursorURI = (name, ink, halo) => {
    const { hot, fallback, svg, vb = '0 0 24 24', w = 24, h = 24 } = SHAPES[name];
    const doc = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='${vb}'>${svg(ink, halo)}</svg>`;
    return `url("data:image/svg+xml,${doc.replace(/[%#<>"]/g, (c) => encodeURIComponent(c))}") ${hot[0]} ${hot[1]}, ${fallback}`;
};

const uri = cursorURI;

const vars = (ink, halo) => Object.keys(SHAPES).map((n) => `    --cur-${n}: ${uri(n, ink, halo)};`).join('\n');

// Pull (text, bg) for a theme from a `:root...` block by its custom properties.
function colours(css, selector, textProp, bgProp) {
    const block = css.match(new RegExp(`${selector.replace(/[.*]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
    if (!block) return null;
    const get = (p) => (block[1].match(new RegExp(`${p}\\s*:\\s*([^;]+);`)) || [])[1]?.trim();
    const text = get(textProp), bg = get(bgProp);
    return (text && bg) ? { text, bg } : null;
}

// Route every existing `cursor: <keyword>` through the themed variables, so
// class rules keep their specificity but pick up the custom cursor. Idempotent
// (already-var'd declarations don't match), and safe: it only touches actual
// `cursor:` declarations, never the --cur-* definitions or the ", pointer" fallbacks.
const KEYWORDS = Object.keys(SHAPES).sort((a, b) => b.length - a.length).join('|');
const varifyKeywords = (s) => s.replace(new RegExp(`cursor:\\s*(${KEYWORDS})(?![\\w-])`, 'g'), 'cursor: var(--cur-$1, $1)');

async function main() {
    let css = varifyKeywords(await fs.readFile(CSS, 'utf8'));

    // Apply the same conversion to the other stylesheets (they share :root's vars).
    for (const rel of ['styles/article.css', 'styles/blog/demos/graflect/romaji.css']) {
        const fp = path.join(process.cwd(), rel);
        try {
            const before = await fs.readFile(fp, 'utf8');
            const after = varifyKeywords(before);
            if (after !== before) { await fs.writeFile(fp, after); console.log(`  ↻ var-ified cursors in ${rel}`); }
        } catch (_) { /* file optional */ }
    }

    // Which selector carries which theme's colours. funky is random per visit —
    // it just inherits the base cursor.
    const themes = [
        [':root', '--text-color', '--bg-color'],
        [':root.dark-mode', '--text-color', '--bg-color'],
        [':root.champagne-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.bubblegum-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.techelet-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.zelyonny-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.akai-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.rindswurst-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.tapuz-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.moroz-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.plastilin-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.win98-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.glass-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.y2k-mode', '--theme-text-color', '--theme-bg-color'],
        [':root.wordart-mode', '--theme-text-color', '--theme-bg-color'],
    ];

    const blocks = [];
    for (const [sel, tp, bp] of themes) {
        const c = colours(css, sel, tp, bp);
        if (!c) { console.warn(`  (skipped ${sel}: colours not found)`); continue; }
        blocks.push(`${sel} {\n${vars(c.text, c.bg)}\n}`);
    }

    // Base rules for elements that carry no explicit cursor of their own. The
    // existing keyword rules (cursor: pointer/default/move…) are separately
    // rewritten to var(--cur-*) below, so THEY win at their own specificity —
    // this covers plain <a>/<button>/text/inputs, and says what a click does
    // where the site does the same thing everywhere: a copy button copies, a
    // window is dragged by its bar (start-menu.js marks .draggable and .dragging),
    // a disabled control can't be used, and something working is busy:
    // aria-busy="true" on what is working (the arrow and hourglass: the rest
    // still answers), html.pb-wait while nothing can be done but wait.
    const apply = `html, body { cursor: var(--cur-default); }
a, button, summary, label, select, [role="button"],
input[type="checkbox"], input[type="radio"], input[type="range"],
input[type="submit"], input[type="button"] { cursor: var(--cur-pointer); }
p, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt, figcaption, td, th, code, pre,
input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="submit"]):not([type="button"]),
textarea, [contenteditable="true"] { cursor: var(--cur-text); }
button.share-btn, button.share-titlebar-btn, button#copy-btn, button[data-copy], .copy-on-click { cursor: var(--cur-copy); }
abbr[title], dfn[title] { cursor: var(--cur-help); }
:root.js .window.draggable > .title-bar { cursor: var(--cur-grab); }
:root.js .window.dragging > .title-bar, :root.js .window.dragging > .title-bar * { cursor: var(--cur-grabbing); }
button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled="true"],
label:has(> input:disabled), input:disabled + label { cursor: var(--cur-not-allowed); }
[aria-busy="true"], [aria-busy="true"] * { cursor: var(--cur-progress) !important; }
:root.pb-wait, :root.pb-wait * { cursor: var(--cur-wait) !important; }`;

    const generated = `/*CURSORS:START — generated by build/generate-cursors.mjs; do not edit by hand */\n${blocks.join('\n')}\n${apply}\n/*CURSORS:END*/`;

    let out;
    if (/\/\*CURSORS:START[\s\S]*?CURSORS:END\*\//.test(css)) {
        out = css.replace(/\/\*CURSORS:START[\s\S]*?CURSORS:END\*\//, generated);
    } else {
        out = `${css.replace(/\s*$/, '')}\n\n${generated}\n`;
    }
    await fs.writeFile(CSS, out);

    // The same shapes, for the themes whose colours are only known in the browser (Funky, Zikit):
    // scripts/settings.js draws them live from this copy.
    const SETTINGS = path.join(process.cwd(), 'scripts/settings.js');
    const self = await fs.readFile(new URL(import.meta.url), 'utf8');
    const region = self.slice(self.indexOf('// --- Cursor shapes'), self.indexOf('const uri'));
    const block = `    // CURSOR-SHAPES:START (written by build/generate-cursors.mjs from its shapes; npm run cursors)\n`
        + `    const { SHAPES: CURSOR_SHAPES, cursorURI } = (() => {\n${region.trim()}\nreturn { SHAPES, cursorURI };\n})();\n`
        + `    // CURSOR-SHAPES:END`;
    const js = await fs.readFile(SETTINGS, 'utf8');
    if (!/\/\/ CURSOR-SHAPES:START[\s\S]*?\/\/ CURSOR-SHAPES:END/.test(js)) throw new Error('no CURSOR-SHAPES markers in scripts/settings.js');
    await fs.writeFile(SETTINGS, js.replace(/ {4}\/\/ CURSOR-SHAPES:START[\s\S]*?\/\/ CURSOR-SHAPES:END/, () => block));
    console.log(`✅ Generated cursors for ${blocks.length} themes → styles/pelmeni2025.css`);
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
