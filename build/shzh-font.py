#!/usr/bin/env python3
"""build/shzh-font.py: the ShZh as a font, from logo/shzh.svg.

    npm run font:shzh      (needs: pip install fonttools brotli skia-pathops)

logo/shzh.svg is two paths, ש and Ж, laid over each other: the Ж's upper arms run up
inside the ש (its serifs and a scribble hidden under the ש's arms), so only the two
together make the mark. Here they are merged into one outline (a boolean union), the
crumbs the union leaves where an edge of the Ж meets an edge of the ש are swept up, and
the result becomes one glyph:

    ש U+05E9, ZWJ U+200D, Ж U+0416  ->  the ShZh   (rlig and liga)

Two weights. Regular is the mark as drawn; Bold is the mark as the site sets it in
user.about and the 8 (fill plus a 24-unit round-joined stroke, styles/pelmeni2025.css),
baked into the outline, since a font can't stroke. Alone, ש and Ж are Wendy's own two
paths, ש set down on the baseline; the Ж alone still has the ש's hidden scaffolding in
it, so it's only a fallback.

Writes styles/fonts/ShZh.otf, ShZh.woff2, ShZh-Bold.otf and ShZh-Bold.woff2.
"""
from pathlib import Path
import math
import re
import sys

try:
    import pathops
    from fontTools.fontBuilder import FontBuilder
    from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
    from fontTools.pens.recordingPen import RecordingPen
    from fontTools.pens.t2CharStringPen import T2CharStringPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.svgLib.path import parse_path
    from fontTools.ttLib import TTFont
    import brotli  # noqa: F401  (woff2)
except ImportError:
    sys.exit("shzh-font.py needs: pip install fonttools brotli skia-pathops")

ROOT = Path(__file__).resolve().parent.parent
SVG = ROOT / "logo" / "shzh.svg"
OUT = ROOT / "styles" / "fonts"

UPM = 1000
BASE = 783.8          # the Ж's feet in the drawing: the baseline
SIDE = 40             # side bearings
BOLD = 24             # the site's stroke-width for the bold mark
CRUMB = 1.5           # segments shorter than this (drawing units) are swept up
ASCENT, DESCENT = 900, -200


def svg_paths():
    src = SVG.read_text(encoding="utf-8")
    shin = re.search(r'id="ש"[^>]*\sd="([^"]+)"', src)
    zhe = re.search(r'id="Ж"[^>]*\sd="([^"]+)"', src)
    if not (shin and zhe):
        sys.exit(f"{SVG}: expected the paths ש and Ж")
    return shin.group(1), zhe.group(1)


def to_path(d):
    p = pathops.Path()
    parse_path(d, p.getPen())
    p.simplify(fix_winding=True)   # the Ж crosses itself in its hidden scribble
    return p


def union(*paths):
    out = paths[0]
    for p in paths[1:]:
        out = pathops.op(out, p, pathops.PathOp.UNION, fix_winding=True)
    return out


def embolden(p, width=BOLD):
    """Fill plus a round-joined stroke of `width`: the outline grown by width/2 all round."""
    s = pathops.Path()
    p.draw(s.getPen())
    s.stroke(width, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    s.convertConicsToQuads()
    return union(p, s)


def sweep(p, crumb=CRUMB):
    """One pass over the outline, dropping segments whose every point lies within `crumb`
    of where they start: the slivers a union leaves where two edges meet nearly head on."""
    rec = RecordingPen()
    p.draw(rec)
    out = pathops.Path()
    pen = out.getPen()
    cur = None
    for op, pts in rec.value:
        if op == "moveTo":
            cur = pts[0]
            pen.moveTo(cur)
        elif op in ("lineTo", "qCurveTo", "curveTo"):
            if all(math.dist(cur, q) < crumb for q in pts):
                continue
            getattr(pen, op)(*pts)
            cur = pts[-1]
        elif op == "closePath":
            pen.closePath()
        elif op == "endPath":
            pen.endPath()
    out.simplify(fix_winding=True)
    return out


def charstring(p, dx, dy):
    """The drawing's y runs down; a font's runs up. Shift so `dy` is the baseline."""
    pen = T2CharStringPen(0, None)
    p.draw(TransformPen(pen, (1, 0, 0, -1, dx, dy)))
    return pen


def build(bold):
    d_shin, d_zhe = svg_paths()
    shin, zhe = to_path(d_shin), to_path(d_zhe)
    mark = sweep(union(shin, zhe))
    grow = BOLD / 2 if bold else 0
    if bold:
        mark, shin, zhe = (sweep(embolden(p)) for p in (mark, shin, zhe))

    glyphs = {".notdef": (None, 500), "space": (None, 300), "zwj": (None, 0)}

    def place(name, p, baseline, frame=None, advance=None):
        x0, _, x1, _ = (frame or p).bounds
        pen = charstring(p, SIDE - x0, baseline)
        glyphs[name] = (pen, round(x1 - x0 + 2 * SIDE) if advance is None else advance)

    # The mark, the Ж and the mark's own ש share one frame, so the last, with no width of its
    # own, lands on the Ж exactly as the ש lies on it in logo/shzh.svg.
    place("shzh", mark, BASE + grow)
    place("uni0416", zhe, BASE + grow, frame=mark)
    place("uni05E9.mark", shin, BASE + grow, frame=mark, advance=0)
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
