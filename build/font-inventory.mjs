// build/font-inventory.mjs — a font's every character, and how it grew, read from the font the build took.
//
// <figure class="font-inventory" data-font="/styles/fonts/Selyodka.ttf"></figure> is filled with each character the
// font maps, a block per script, set in the font itself (the post's stylesheet picks the family). <figure
// class="font-growth" data-font=… data-from="94"></figure> is a diagram: what the font first had (data-from characters of
// printable ASCII) and an arrow to each script it has now, with its count. Both come from the release's file, so a new
// release shows itself in the post at the next build.
//
// The inventory is the font's own, so it is marked no-emoji: the emoji baker (build/emoji.mjs, scripts/emoji.js) would
// otherwise trade its arrows and maths (← → ↔ ⇒ − ≈ ≠ ≤ …) for the site's emoji pictures, and they'd not be in the font.

import path from 'node:path';
import * as fontkit from 'fontkit';

// The scripts, in the order they're shown; a few of each as the diagram's sample. IPA and Greek since Selyodka 2.200.
const GROUPS = [
    { id: 'ascii', test: (c) => c > 0x20 && c < 0x7F, sample: 'Aa' },
    { id: 'latin', test: (c) => (c >= 0xA0 && c < 0x250) || (c >= 0x1E00 && c < 0x1F00) || (c >= 0x2C60 && c < 0x2C80) || (c >= 0xA720 && c < 0xA800), sample: 'éß' },
    { id: 'ipa', test: (c) => c >= 0x250 && c < 0x2B0, sample: 'əʃ' },
    { id: 'greek', test: (c) => c >= 0x370 && c < 0x400, sample: 'Ωω' },
    { id: 'punct', test: (c) => (c >= 0x2B0 && c < 0x370) || (c >= 0x2000 && c < 0x2C00), sample: '“…”' },
    { id: 'cyrillic', test: (c) => c >= 0x400 && c < 0x530, sample: 'Жж' },
    { id: 'hebrew', test: (c) => (c >= 0x590 && c < 0x600) || (c >= 0xFB1D && c < 0xFB50), sample: 'אש' },
    { id: 'graflect', test: (c) => c >= 0xE000 && c < 0xF900, sample: '' },
];
// The last group, "other", takes whatever the rest don't, so every character the font has is shown.
GROUPS.push({ id: 'other', test: (c) => !GROUPS.some((g) => g.id !== 'other' && g.test(c)), sample: '' });
// Not shown: the spaces, and the marks with no ink (joiners, direction marks, invisible operators).
const visible = (c) => c > 0x20 && c !== 0xA0 && c !== 0xAD && !(c >= 0xFFFE) && !(c >= 0x2000 && c <= 0x200F)
    && !(c >= 0x2028 && c <= 0x202F) && !(c >= 0x205F && c <= 0x206F) && c !== 0x061C && c !== 0x3000;

const cache = new Map();
function groups(rootDir, src) {
    if (!cache.has(src)) {
        const font = fontkit.openSync(path.join(rootDir, src));
        const cps = [...new Set(font.characterSet)].filter(visible).sort((a, b) => a - b);
        cache.set(src, GROUPS.map((g) => ({ ...g, cps: cps.filter(g.test) })).filter((g) => g.cps.length)
            .map((g) => (g.sample ? g : { ...g, sample: String.fromCodePoint(...g.cps.slice(0, 2)) })));
    }
    return cache.get(src);
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inventory(gs) {
    return gs.map((g) => `<p class="font-inventory-block no-emoji" data-script="${g.id}"${g.id === 'hebrew' ? ' dir="rtl"' : ''}>`
        + g.cps.map((c) => `<span>${esc(String.fromCodePoint(c))}</span>`).join(' ') + '</p>').join('');
}

// Boxes in the theme's colour (currentColor); the samples in the font, the counts in the page's.
function growth(gs, from) {
    const W = 560, rowH = 52, H = gs.length * rowH, boxW = 150, leftX = 0, rightX = W - boxW;
    const leftY = (H - 3 * rowH) / 2 + 8, leftH = 3 * rowH - 16;
    let s = `<svg class="font-growth-svg" style="max-width:100%;height:auto" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${from} characters in 2022; now ${gs.map((g) => g.cps.length).join(', ')}, ${gs.reduce((n, g) => n + g.cps.length, 0)} in all." fill="none" stroke="currentColor" stroke-width="2">`;
    s += `<defs><marker id="font-growth-arrow" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor" stroke="none"/></marker></defs>`;
    s += `<rect x="${leftX + 1}" y="${leftY}" width="${boxW - 2}" height="${leftH}"/>`;
    s += `<text x="${leftX + boxW / 2}" y="${leftY + leftH / 2 - 4}" class="font-growth-sample" text-anchor="middle" fill="currentColor" stroke="none">Aa</text>`;
    s += `<text x="${leftX + boxW / 2}" y="${leftY + leftH / 2 + 26}" class="font-growth-count" text-anchor="middle" fill="currentColor" stroke="none">5782 · ${from}</text>`;
    gs.forEach((g, i) => {
        const y = i * rowH + 6, h = rowH - 12, cy = y + h / 2;
        s += `<path d="M${leftX + boxW} ${leftY + leftH / 2} C ${leftX + boxW + 60} ${leftY + leftH / 2}, ${rightX - 60} ${cy}, ${rightX - 2} ${cy}" marker-end="url(#font-growth-arrow)"/>`;
        s += `<rect x="${rightX + 1}" y="${y}" width="${boxW - 2}" height="${h}"/>`;
        s += `<text x="${rightX + 12}" y="${cy + 8}" class="font-growth-sample" fill="currentColor" stroke="none">${esc(g.sample)}</text>`;
        s += `<text x="${rightX + boxW - 12}" y="${cy + 6}" class="font-growth-count" text-anchor="end" fill="currentColor" stroke="none">${g.id === 'ascii' ? '' : '+'}${g.cps.length}</text>`;
    });
    return s + '</svg>';
}

/** Fill a page's font inventories and growth diagrams from the fonts in rootDir (the built site). */
export function bakeFontInventories(doc, rootDir) {
    for (const fig of doc.querySelectorAll('figure.font-inventory[data-font]')) fig.innerHTML = inventory(groups(rootDir, fig.getAttribute('data-font')));
    for (const fig of doc.querySelectorAll('figure.font-growth[data-font]')) {
        fig.innerHTML = growth(groups(rootDir, fig.getAttribute('data-font')), fig.getAttribute('data-from') || '?');
    }
}
