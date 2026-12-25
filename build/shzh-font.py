#!/usr/bin/env python3
"""build/shzh-font.py: the ShZh as a font, from Wendy's drawing (logo/source/shzh-drawn.svg).

    npm run shzh      (needs: pip install fonttools brotli skia-pathops)

    Ш U+0428, ZWJ U+200D, Ж U+0416  ->  the ShZh, one glyph   (rlig)
    (ss01: version 5's for light text on a dark page)
    Ш ZWJ Ж ZWJ 1 … 8               ->  version 1's logo … 8's (build/version-logos.py, logo/versions/)

Both letters Cyrillic (Wendy's call), so a browser shapes the three in one run and the
ligature just forms: no bidi, no CSS needed. The mark is her ש and Ж merged into one outline
(build/shzh.py). Two weights: Bold is version 8's mark, as logo/shzh.svg has it; Regular, the
drawing as drawn.

The font has to hold Ш and Ж on their own too, or a browser would draw them from another font
and never hand this one the sequence. Alone they're stand-ins, not letters to set text in: Ш
is her ש, Ж hers with the arms she hid under the ש cut away (its top the shape of the ש's base).
The digits likewise: alone, they're Frank Ruhl's, the site's own.

Writes styles/fonts/ShZh.otf, ShZh.woff2, ShZh-Bold.otf and ShZh-Bold.woff2, and ShZh-Mini.woff2 and
ShZh-Mini-Bold.woff2: the mark alone, no digits or logos, for every page but the one that shows the logos (the
history post, whose own styles take the whole font).
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from shzh import BOLD, difference, drawn_paths, grow, shrink, sweep, union  # noqa: E402
import re  # noqa: E402
import pathops  # noqa: E402
from fontTools.svgLib.path import parse_path  # noqa: E402

try:
    from fontTools.fontBuilder import FontBuilder
    from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
    from fontTools.pens.t2CharStringPen import T2CharStringPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont
    from fontTools import subset
    import brotli  # noqa: F401  (woff2)
except ImportError:
    sys.exit("shzh-font.py needs: pip install fonttools brotli skia-pathops")

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "styles" / "fonts"

UPM = 1000
BASE = 783.8          # the Ж's feet in the drawing: the baseline
SIDE = 40             # side bearings
ASCENT, DESCENT = 900, -200
DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]


def charstring(p, dx, dy):
    """The drawing's y runs down; a font's runs up. Shift so `dy` is the baseline."""
    pen = T2CharStringPen(0, None)
    p.draw(TransformPen(pen, (1, 0, 0, -1, dx, dy)))
    return pen


def build(bold):
    shin, zhe = drawn_paths()
    if bold:
        shin, zhe = grow(shin, BOLD / 2), grow(zhe, BOLD / 2)
    mark = sweep(union(shin, zhe))
    zhe = sweep(difference(zhe, shrink(shin, 1)))
    lift = BOLD / 2 if bold else 0

    glyphs = {".notdef": (None, 500), "space": (None, 300), "zwj": (None, 0)}

    def place(name, p, baseline, frame=None, advance=None):
        x0, _, x1, _ = (frame or p).bounds
        pen = charstring(p, SIDE - x0, baseline)
        glyphs[name] = (pen, round(x1 - x0 + 2 * SIDE) if advance is None else advance)

    place("shzh", mark, BASE + lift)
    place("uni0428", shin, shin.bounds[3])       # Ш alone: her ש, on the baseline
    place("uni0416", zhe, BASE + lift)

    # The digits alone: Frank Ruhl's, at the weight, in the drawing's units (y down, the baseline at 0).
    from fontTools.varLib.instancer import instantiateVariableFont
    fr = instantiateVariableFont(TTFont(OUT / "FrankRuhl.ttf"), {"wght": 700 if bold else 400})
    frk = UPM / fr["head"].unitsPerEm
    gs = fr.getGlyphSet()
    for d in range(10):
        name = DIGITS[d]
        p = pathops.Path()
        gs[name].draw(TransformPen(p.getPen(), (frk, 0, 0, -frk, 0, 0)))
        p.simplify(fix_winding=True)
        pen = charstring(p, 0, 0)
        glyphs[name] = (pen, round(gs[name].width * frk))
    # The versions' logos, standing on the baseline as the mark does.
    for n in range(1, 9):
        src = (ROOT / "logo" / "versions" / f"shzh-v{n}.svg").read_text(encoding="utf-8")
        p = pathops.Path()
        parse_path(re.search(r'<path d="([^"]+)"', src).group(1), p.getPen())
        p.simplify(fix_winding=True)
        place(f"shzh.v{n}", p, p.bounds[3])
        if n == 5:
            v5 = p

    # Version 5's on a dark page: the same drawing with its light parts in the ink, so the leaves stay bright (ss01,
    # styles/pelmeni2025.css). Its outermost line of ink left off, the contours that are left say just that.
    contours = list(v5.contours)
    size = lambda c: (lambda b: (b[2] - b[0]) * (b[3] - b[1]))(c.bounds)
    rim = max(range(len(contours)), key=lambda i: size(contours[i]))
    light = pathops.Path()
    for i, c in enumerate(contours):
        if i != rim:
            c.draw(light.getPen())
    place("shzh.v5.light", light, v5.bounds[3], frame=v5)

    order = list(glyphs)
    fb = FontBuilder(UPM, isTTF=False)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x20: "space", 0x200D: "zwj", 0x0428: "uni0428", 0x0416: "uni0416",
                          **{0x30 + d: DIGITS[d] for d in range(10)}})
    style = "Bold" if bold else "Regular"
    ps = "ShZh-" + style
    charstrings = {}
    for name, (pen, adv) in glyphs.items():
        if pen is None:
            pen = T2CharStringPen(adv, None)
        else:
            pen.width = adv
        charstrings[name] = pen.getCharString()
    fb.setupCFF(ps, {"FullName": f"ShZh {style}"}, charstrings, {})
    fb.setupHorizontalMetrics({n: (adv, 0) for n, (_, adv) in glyphs.items()})
    fb.updateHead(macStyle=1 if bold else 0)
    fb.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
    fb.setupNameTable({
        "familyName": "ShZh",
        "styleName": style,
        "uniqueFontIdentifier": f"pelmeniboiler:{ps}",
        "fullName": f"ShZh {style}",
        "psName": ps,
        "version": "Version 1.000",
        "copyright": "Copyright (c) 2021-2026 Wendy Zhulkovsky. MIT License.",
        "description": "The pelmeniboiler mark: Ш ZWJ Ж is one glyph.",
    })
    fb.setupOS2(
        sTypoAscender=ASCENT, sTypoDescender=DESCENT, sTypoLineGap=0,
        usWinAscent=ASCENT, usWinDescent=-DESCENT,
        usWeightClass=700 if bold else 400,
        fsSelection=0x20 | 0x80 if bold else 0x40 | 0x80,   # BOLD or REGULAR, USE_TYPO_METRICS
        achVendID="PLMN", version=4,
    )
    fb.setupPost()
    addOpenTypeFeaturesFromString(fb.font, """
        languagesystem DFLT dflt;
        languagesystem cyrl dflt;
        feature rlig {
    """ + "".join(f"        sub uni0428 zwj uni0416 zwj {DIGITS[n]} by shzh.v{n};\n" for n in range(1, 9)) + """
            sub uni0428 zwj uni0416 by shzh;
        } rlig;
        feature ss01 {
            sub shzh.v5 by shzh.v5.light;
        } ss01;
    """)

    OUT.mkdir(parents=True, exist_ok=True)
    otf = OUT / (("ShZh-Bold" if bold else "ShZh") + ".otf")
    fb.save(otf)
    f = TTFont(otf)
    f.flavor = "woff2"
    f.save(otf.with_suffix(".woff2"))
    mini = TTFont(otf)
    options = subset.Options(layout_features=["rlig"], hinting=False, desubroutinize=True)
    cut = subset.Subsetter(options)
    cut.populate(unicodes=[0x20, 0x200D, 0x0428, 0x0416])
    cut.subset(mini)
    mini.flavor = "woff2"
    small = OUT / ("ShZh-Mini" + ("-Bold" if bold else "") + ".woff2")
    mini.save(small)
    for p in (otf, otf.with_suffix(".woff2"), small):
        print(f"  {p.relative_to(ROOT)}  {p.stat().st_size:,} bytes")


if __name__ == "__main__":
    build(bold=False)
    build(bold=True)
