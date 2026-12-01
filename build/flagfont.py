# build/flagfont.py — compiles Pelmeniboiler Flags from the outlines build/flagfont.mjs traced (run that, not this).
#
# Each flag is a glyph, 0.8 em high (4:3 flags 1.07 em wide, square ones 0.8), sitting on the baseline's drop like an
# emoji. The ligatures, in 'ccmp' (every shaper applies it): two Regional Indicators → a country's flag (🇫🇷 → fr);
# the black flag, tag letters and the cancel tag → a subdivision's or another flag's (🏴 u s g a d, cancel → us-gad).
# A Regional Indicator with no flag is a dashed box; the tag letters take no room; the black flag alone is a flag.
import json, sys
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'styles' / 'fonts'
traced = json.loads(Path(sys.argv[1]).read_text())

UPM, FH, BOTTOM, SIDE = 1000, 800, -150, 40     # flag height, its foot below the baseline, room either side
name = lambda k: 'flag_' + k.replace('-', '_')
order, charstrings, metrics, cmap = ['.notdef', 'space'], {}, {}, {0x20: 'space'}

def glyph(gname, width, draw):
    pen = T2CharStringPen(width, None)
    draw(pen)
    charstrings[gname] = pen.getCharString()
    metrics[gname] = (width, 0)
    if gname not in order: order.append(gname)

def rect(pen, x0, y0, x1, y1):   # anticlockwise: ink
    pen.moveTo((x0, y0)); pen.lineTo((x1, y0)); pen.lineTo((x1, y1)); pen.lineTo((x0, y1)); pen.closePath()

def hole(pen, x0, y0, x1, y1):   # clockwise: a hole in the ink around it
    pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()

glyph('.notdef', 600, lambda p: (rect(p, 50, BOTTOM, 550, BOTTOM + FH), hole(p, 100, BOTTOM + 50, 500, BOTTOM + FH - 50)))
glyph('space', 300, lambda p: None)

# The flags, from their traced outlines (pixels, y down) to font units (y up).
for key, t in sorted(traced.items()):
    s = FH / t['h']; width = round(t['w'] * s) + 2 * SIDE
    def draw(pen, t=t, s=s):
        for loop in t['loops']:
            pts = [(SIDE + round(loop[i] * s), BOTTOM + FH - round(loop[i + 1] * s)) for i in range(0, len(loop), 2)]
            clean = [p for i, p in enumerate(pts) if p != pts[i - 1]]   # no two points the same after rounding
            if len(clean) < 3: continue
            pen.moveTo(clean[0])
            for p in clean[1:]: pen.lineTo(p)
            pen.closePath()
    glyph(name(key), width, draw)

# Regional Indicators: a dashed box each, when no flag takes them.
def dashed(pen, w=520):
    x0, x1, y0, y1, t = 40, w - 40, BOTTOM + 120, BOTTOM + FH - 120, 36
    for x in range(x0, x1, 96): rect(pen, x, y0, min(x + 60, x1), y0 + t); rect(pen, x, y1 - t, min(x + 60, x1), y1)
    for y in range(y0 + t + 24, y1 - t, 96): rect(pen, x0, y, x0 + t, min(y + 60, y1 - t)); rect(pen, x1 - t, y, x1, min(y + 60, y1 - t))
for i in range(26):
    cp = 0x1F1E6 + i; g = f'u{cp:X}'; glyph(g, 520, dashed); cmap[cp] = g
# The black flag (alone, a black flag on its pole), and the tags, which take no room.
def black(pen):
    rect(pen, 60, BOTTOM, 120, BOTTOM + FH)
    pen.moveTo((120, BOTTOM + FH)); pen.lineTo((620, BOTTOM + FH - 60)); pen.lineTo((620, BOTTOM + 330)); pen.lineTo((120, BOTTOM + 380)); pen.closePath()
glyph('u1F3F4', 680, black); cmap[0x1F3F4] = 'u1F3F4'
for cp in list(range(0xE0020, 0xE007F)) + [0xE007F]:
    g = f'u{cp:X}'; glyph(g, 0, lambda p: None); cmap[cp] = g

# The ligatures.
lines = []
for key in sorted(traced):
    if len(key) == 2:
        lines.append(f"    sub u{0x1F1E6 + ord(key[0]) - 97:X} u{0x1F1E6 + ord(key[1]) - 97:X} by {name(key)};")
    else:
        tags = ' '.join(f'u{0xE0000 + ord(c):X}' for c in key.replace('-', ''))
        lines.append(f"    sub u1F3F4 {tags} uE007F by {name(key)};")
fea = 'languagesystem DFLT dflt;\nlanguagesystem latn dflt;\nfeature ccmp {\n' + '\n'.join(lines) + '\n} ccmp;\n'

fb = FontBuilder(UPM, isTTF=False)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(cmap)
fb.setupCFF('PelmeniboilerFlags-Regular', {'FullName': 'Pelmeniboiler Flags'}, charstrings, {})
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=900, descent=-250)
fb.setupNameTable({
    'familyName': 'Pelmeniboiler Flags', 'styleName': 'Regular', 'uniqueFontIdentifier': 'PelmeniboilerFlags-Regular-1.0',
    'fullName': 'Pelmeniboiler Flags', 'psName': 'PelmeniboilerFlags-Regular', 'version': 'Version 1.000',
    'description': 'Every flag on pelmeniboiler.github.io, in one colour: type a flag emoji and get its flag.',
    'licenseDescription': 'Each flag keeps the licence of the drawing it comes from (see PelmeniboilerFlags-LICENSE.txt); '
                          'taken together, CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).',
    'licenseInfoURL': 'https://creativecommons.org/licenses/by-sa/4.0/',
})
fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, sTypoLineGap=0, usWinAscent=900, usWinDescent=250, achVendID='PLMN', fsType=0)
fb.setupPost()
addOpenTypeFeaturesFromString(fb.font, fea)
OUT.mkdir(parents=True, exist_ok=True)
otf = OUT / 'PelmeniboilerFlags.otf'
fb.font.save(otf)
w = TTFont(otf); w.flavor = 'woff2'; w.save(OUT / 'PelmeniboilerFlags.woff2')
lic = (ROOT / 'styles' / 'flags' / 'LICENSE.txt').read_text()
(OUT / 'PelmeniboilerFlags-LICENSE.txt').write_text(
    'Pelmeniboiler Flags: the flags of pelmeniboiler.github.io, made by build/flagfont.mjs and build/flagfont.py.\n'
    'Each glyph is a flag traced from the site\'s drawing of it, and keeps the licence of the drawing it comes from,\n'
    'listed below. Taken together, the font is shared under CC BY-SA 4.0\n'
    '(https://creativecommons.org/licenses/by-sa/4.0/), the licence the share-alike drawings ask for.\n\n' + lic)
print(f"{len(traced)} flags → {otf.name} ({otf.stat().st_size // 1024} KB), PelmeniboilerFlags.woff2 ({(OUT / 'PelmeniboilerFlags.woff2').stat().st_size // 1024} KB)")
