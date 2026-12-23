// Words as path data, for scroll to grow round: textPath('Two\nlines', 'styles/fonts/FrankRuhl.ttf'). Lines are centred.
// Each line is in one script; the font sees to its direction, joins and marks.

import { openSync } from 'fontkit';

export function textPath(text, file) {
  const font = openSync(file), tall = (font.ascent - font.descent + font.lineGap) * 0.95;
  return text.split('\n').map((line, row) => {
    const { glyphs, positions, advanceWidth } = font.layout(line);
    if (glyphs.some(g => g.id === 0)) throw new Error(`text-path: ${font.familyName} has not every letter of ${JSON.stringify(line)}`);
    let x = -advanceWidth / 2;
    return glyphs.map((g, i) => { const p = positions[i], d = g.path.scale(1, -1).translate(x + p.xOffset, row * tall - p.yOffset).toSVG(); x += p.xAdvance; return d; }).join('');
  }).join('');
}
