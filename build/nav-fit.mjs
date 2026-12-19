/**
 * The post titles in the .nav windows, set to take three lines at most (scripts/nav-fit.js does
 * the sum; this measures in the body font, so the built page has it before any script runs).
 */
import path from 'node:path';
import * as fontkit from 'fontkit';
import '../scripts/nav-fit.js';

const { fit } = globalThis.pbNavFit;
let fonts = null;

// The body font's stack (--font-body): FrankRuhl, Garamond, then Garaflect (Graflect) and FairfaxHD; h1 is bold.
function load(rootDir) {
    if (!fonts) {
        fonts = ['FrankRuhl.ttf', 'EBGaramond.ttf', 'Garaflect.ttf', 'FairfaxHD.ttf'].map((f) => {
            const font = fontkit.openSync(path.join(rootDir, 'styles', 'fonts', f));
            return font.variationAxes?.wght ? font.getVariation({ wght: 700 }) : font;
        });
    }
    return fonts;
}

/** Width of s in em, from the first font in the stack that has each character (1em if none has it: emoji, CJK). */
function measure(s) {
    let em = 0;
    for (const ch of s) {
        const cp = ch.codePointAt(0);
        const font = fonts.find((f) => f.hasGlyphForCodePoint(cp));
        em += font ? font.glyphForCodePoint(cp).advanceWidth / font.unitsPerEm : 1;
    }
    // Kerning, where the whole string is in one font.
    // (Not FairfaxHD's: fontkit can't read its layout tables, and it has no kerning to read.)
    const one = fonts.slice(0, 2).find((f) => [...s].every((ch) => f.hasGlyphForCodePoint(ch.codePointAt(0))));
    return one ? one.layout(s).advanceWidth / one.unitsPerEm : em;
}

export function fitNavTitles(doc, rootDir) {
    load(rootDir);
    fit(doc, () => measure);
}
