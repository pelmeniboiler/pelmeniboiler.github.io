#!/usr/bin/env python3
"""build/shzh-font.py: the ShZh as a font, from Wendy's drawing (logo/source/shzh-drawn.svg).

    npm run shzh      (needs: pip install fonttools brotli skia-pathops)

    ש U+05E9, ZWJ U+200D, Ж U+0416  ->  the ShZh, one glyph   (rlig)

The mark is her ש and Ж merged into one outline (build/shzh.py). Two weights: Bold is
version 8's mark, as logo/shzh.svg has it; Regular, the drawing as drawn.

Browsers shape Hebrew and Cyrillic as separate runs, so they never hand the font all three
characters at once, and the ligature above only forms where something does. For them, ש
before a ZWJ becomes the mark's ש with no width of its own, and the Ж after it, drawn in its
own run, is the rest of the mark: the two lie on each other as in her drawing. The Ж is hers
with her hidden arms cut away, all but a lip of LIP units running up under the ש, so the two
overlap a little rather than meet edge to edge (which would leave a hairline seam where their
antialiasing meets). Alone, ש is hers set down on the baseline; Ж is that same Ж, its top
the shape of the ש's base, which is a fallback, not a Ж to set text in.

Writes styles/fonts/ShZh.otf, ShZh.woff2, ShZh-Bold.otf and ShZh-Bold.woff2.
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from shzh import BOLD, difference, drawn_paths, grow, shrink, sweep, union  # noqa: E402

try:
    from fontTools.fontBuilder import FontBuilder
    from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
    from fontTools.pens.t2CharStringPen import T2CharStringPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont
    import brotli  # noqa: F401  (woff2)
except ImportError:
    sys.exit("shzh-font.py needs: pip install fonttools brotli skia-pathops")

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "styles" / "fonts"

UPM = 1000
BASE = 783.8          # the Ж's feet in the drawing: the baseline
SIDE = 40             # side bearings
LIP = 8               # how far the Ж runs up under the ש in the browsers' two-glyph mark
ASCENT, DESCENT = 900, -200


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
    zhe = sweep(difference(zhe, shrink(shin, LIP)))
    lift = BOLD / 2 if bold else 0

    glyphs = {".notdef": (None, 500), "space": (None, 300), "zwj": (None, 0)}

    def place(name, p, baseline, frame=None, advance=None):
        x0, _, x1, _ = (frame or p).bounds
        pen = charstring(p, SIDE - x0, baseline)
        glyphs[name] = (pen, round(x1 - x0 + 2 * SIDE) if advance is None else advance)

    # The mark, the Ж and the mark's own ש share one frame, so the last, with no width of its
    # own, lands on the Ж exactly as her ש lies on her Ж.
    place("shzh", mark, BASE + lift)
    place("uni0416", zhe, BASE + lift, frame=mark)
    place("uni05E9.mark", shin, BASE + lift, frame=mark, advance=0)
    place("uni05E9", shin, shin.bounds[3])       # ש alone, on the baseline

    order = list(glyphs)
    fb = FontBuilder(UPM, isTTF=False)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x20: "space", 0x200D: "zwj", 0x05E9: "uni05E9", 0x0416: "uni0416"})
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
        "description": "The pelmeniboiler mark: ש ZWJ Ж is one glyph.",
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
        languagesystem hebr dflt;
        languagesystem cyrl dflt;
        lookup SHZH { sub uni05E9 zwj uni0416 by shzh; } SHZH;
        lookup SHIN { sub uni05E9' zwj by uni05E9.mark; } SHIN;
        feature rlig { lookup SHZH; lookup SHIN; } rlig;
    """)

    OUT.mkdir(parents=True, exist_ok=True)
    otf = OUT / (("ShZh-Bold" if bold else "ShZh") + ".otf")
    fb.save(otf)
    f = TTFont(otf)
    f.flavor = "woff2"
    f.save(otf.with_suffix(".woff2"))
    for p in (otf, otf.with_suffix(".woff2")):
        print(f"  {p.relative_to(ROOT)}  {p.stat().st_size:,} bytes")


if __name__ == "__main__":
    build(bold=False)
    build(bold=True)
