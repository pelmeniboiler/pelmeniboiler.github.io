// build/font-sandwich.mjs — the font stack in the glyphs post, drawn as a sandwich: a slice per font, a column per
// character. A character falls through the fonts that don't have it (a line), lands on the first that does (its glyph,
// solid), and the fonts under that one, which have it too, are covered (their glyph in outline). The first row is the
// page itself: plain characters, which the build draws as it draws every emoji on the site; the last two, the reader's
// browser and device.
//
//   node build/font-sandwich.mjs     (after a build, which fetches Standard into _site; prints the figure; it goes in blog/the-glyphs-no-monochrome-emoji-font-dare-touch.html)
import * as fontkit from 'fontkit';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const P = 'tgnmefdt';
// Standard is first for flags (the build draws them from its drawings, which are Standard's); then --font-emoji.
const SLICES = [
    ['Standard', ['Standard.otf']],
    ['Symbola', ['Symbola-ModifiedNoRI.ttf']],
    ['Noto Emoji', ['NotoEmoji-Regular-NoRI.ttf']],
    ['Android Emoji', ['AndroidEmojiNoRI.ttf']],
    ['Twemoji', ['TwitterBWEmoji.woff2']],
    ['Noto Sans Symbols 2', ['NotoSansSymbols2-Gaps.woff2']],
    ['Noto Sans Math', ['NotoSansMath-Gaps.woff2']],
    ['Unifont', ['Unifont-Gaps.woff2', 'UnifontUpper-Gaps.woff2']],
];
const CHARS = ['🇯🇵', '⛄', '♇', '🥺', '🝿', '⯾', '🄯'];

// Standard comes from its release (pelmeniboiler/standard-flags), which the build puts in _site/styles/fonts.
const fontFile = (f) => path.join(ROOT, /^Standard/.test(f) ? '_site' : '', 'styles/fonts', f);
const fonts = SLICES.map(([name, files]) => [name, files.map((f) => fontkit.openSync(fontFile(f)))]);
const glyphOf = (list, ch) => {
    for (const f of list) {
        let run; try { run = f.layout(ch); } catch { continue; }
        if (run.glyphs.length === 1 && run.glyphs[0].id !== 0) return { f, g: run.glyphs[0] };
    }
    return null;
};
const svg = ({ f, g }, solid) => {
    const asc = f.ascent, desc = f.descent, adv = g.advanceWidth || f.unitsPerEm;
    const d = g.path.toSVG().replace(/-?\d*\.\d+/g, (n) => String(Math.round(parseFloat(n))));
    return `<svg aria-hidden="true" viewBox="0 ${-asc} ${adv} ${asc - desc}" style="height:1.3em;width:${(1.3 * adv / (asc - desc)).toFixed(2)}em"><path transform="scale(1,-1)" d="${d}"${solid ? '' : ' fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"'}/></svg>`;
};

const won = CHARS.map(() => false);
const I = '            ';
const rows = fonts.map(([name, list]) => {
    const cells = CHARS.map((ch, i) => {
        const hit = glyphOf(list, ch);
        if (!hit) return won[i] ? '<td></td>' : '<td class="fall"></td>';
        const first = !won[i]; won[i] = true;
        return `<td${first ? ' class="won"' : ''}>${svg(hit, first)}</td>`;
    });
    return `${I}        <tr><th><i>${name}</i></th>${cells.join('')}</tr>`;
});
// Then the reader's: their browser's emoji (Apple's, as Safari draws them) and their device's (Windows'), what they'd
// show if a character got that far, in colour (grey in e-ink: styles/article.css). Apple's aren't free to copy, so its
// row is drawn here in their manner (build/font-sandwich/apple-*.svg); Windows' are Microsoft's Fluent Emoji (MIT). Where
// neither has an emoji: a plain text symbol (♇), or the empty box of a missing glyph. Windows draws no country flags:
// Japan's is its two letters.
const sim = (file) => fs.readFileSync(path.join(ROOT, 'build/font-sandwich', `${file}.svg`), 'utf8').trim()
    .replace('<svg ', '<svg class="sim" aria-hidden="true" style="height:1.3em;width:1.3em" ');
const symbola = fonts.find(([n]) => n === 'Symbola')[1];
const text = (ch) => svg(glyphOf(symbola, ch), true);
const tofu = '<svg aria-hidden="true" viewBox="0 0 10 16" style="height:1.3em;width:0.81em"><rect x="1" y="1.5" width="8" height="13" fill="none" stroke="currentColor" stroke-width="1"/></svg>';
const DEVICE = {
    stack_browser: ['apple-japan', 'apple-snowman', '♇', 'apple-pleading', null, null, null],
    stack_os: ['JP', 'windows-snowman', '♇', 'windows-pleading', null, null, null],
};
const cell = (v, i) => (v === null ? tofu : v === 'JP' ? '<span class="sim-letters">JP</span>' : v === CHARS[i] ? text(v) : sim(v));
const theirs = (key) => `${I}        <tr class="device"><th data-key="${P}_${key}"></th>${DEVICE[key].map((v, i) => `<td>${cell(v, i)}</td>`).join('')}</tr>`;
rows.push(theirs('stack_browser'), theirs('stack_os'));
// The page on top: its characters fall from it through the fonts.
rows.unshift(`${I}        <tr class="page"><th data-key="${P}_stack_page"></th>${CHARS.map((ch) => `<td>${ch}</td>`).join('')}</tr>`);
console.log(`${I}<figure class="font-sandwich">\n${I}    <table>\n${rows.join('\n')}\n${I}    </table>\n${I}</figure>`);
