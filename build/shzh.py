#!/usr/bin/env python3
"""build/shzh.py: the ShZh, from Wendy's drawing to the files the site uses.

    npm run shzh        (needs: pip install fonttools brotli skia-pathops)

logo/source/shzh-drawn.svg is the mark as Wendy drew it: two paths, ש and Ж, laid over
each other, the Ж's arms running up hidden inside the ש. Version 8 is bold, so the site's
mark is that drawing merged into one outline (a boolean union) and grown by 12 units all
round: the fill plus the 24-unit round-joined stroke the site used to draw in CSS, now in
the outline itself. From that:

    logo/shzh.svg        the mark, one path (class s0, which the site's scripts recolour)
    logo/favicon.svg     the same, following the OS colour scheme
    logo/shzh-8.svg      its letters swapped for the merged mark (the 8 and its clip kept)
    logo/variants/*.svg  more ShZhs: ש and Ж from other fonts, and other styles of the mark

build/shzh-font.py makes the ShZh font from the same drawing.
"""
from pathlib import Path
import math
import re
import sys

try:
    import pathops
    from fontTools.pens.recordingPen import RecordingPen
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.svgLib.path import parse_path
    from fontTools.ttLib import TTFont
except ImportError:
    sys.exit("shzh.py needs: pip install fonttools skia-pathops")

ROOT = Path(__file__).resolve().parent.parent
DRAWN = ROOT / "logo" / "source" / "shzh-drawn.svg"
BOLD = 24             # the stroke-width version 8 drew the mark with
CRUMB = 1.5           # segments shorter than this are swept up after a union

# ---------------------------------------------------------------- geometry

def drawn_paths():
    """Wendy's ש and Ж, as pathops paths in the drawing's units (800 square, y down)."""
    src = DRAWN.read_text(encoding="utf-8")
    out = []
    for name in ("ש", "Ж"):
        m = re.search(rf'id="{name}"[^>]*\sd="([^"]+)"', src)
        if not m:
            sys.exit(f"{DRAWN}: expected the path {name}")
        p = pathops.Path()
        parse_path(m.group(1), p.getPen())
        p.simplify(fix_winding=True)   # the Ж crosses itself in its hidden scribble
        out.append(p)
    return out


def union(*paths):
    out = paths[0]
    for p in paths[1:]:
        out = pathops.op(out, p, pathops.PathOp.UNION, fix_winding=True)
    return out


def difference(a, b):
    return pathops.op(a, b, pathops.PathOp.DIFFERENCE, fix_winding=True)


def stroked(p, width):
    s = pathops.Path()
    p.draw(s.getPen())
    s.stroke(width, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    s.convertConicsToQuads()
    s.simplify(fix_winding=True)
    return s


def grow(p, by):
    """The outline moved out by `by` all round (round corners)."""
    return sweep(union(p, stroked(p, 2 * by)))


def shrink(p, by):
    """The outline moved in by `by` all round."""
    return sweep(difference(p, stroked(p, 2 * by)))


def sweep(p, crumb=CRUMB):
    """Drop segments whose every point lies within `crumb` of where they start: the slivers
    a union leaves where two edges meet nearly head on."""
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


def transformed(p, matrix):
    out = pathops.Path()
    p.draw(TransformPen(out.getPen(), matrix))
    return out


def merged():
    """The drawing as one outline, as drawn."""
    return sweep(union(*drawn_paths()))


def bold_mark():
    """Version 8's mark: the merged drawing, grown by half the stroke."""
    return grow(merged(), BOLD / 2)


def svg_d(p):
    pen = SVGPathPen(None, ntos=lambda v: ("%.1f" % v).rstrip("0").rstrip("."))
    p.draw(pen)
    return pen.getCommands()


def fit(p, box=(20, 20, 780, 780)):
    """Scale and move `p` to sit in `box`, centred across, on the box's floor."""
    x0, y0, x1, y1 = p.bounds
    bx0, by0, bx1, by1 = box
    s = min((bx1 - bx0) / (x1 - x0), (by1 - by0) / (y1 - y0))
    dx = (bx0 + bx1) / 2 - s * (x0 + x1) / 2
    return transformed(p, (s, 0, 0, s, dx, by1 - s * y1))

# ---------------------------------------------------------------- files

def mark_svg(d, title="שЖ", note=None, style=".s0 { fill: #000000 }"):
    note = f"\t<!-- {note} -->\n" if note else ""
    return (f'<svg version="1.2" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">\n'
            f"\t<title>{title}</title>\n{note}\t<style>\n\t\t{style}\n\t</style>\n"
            f'\t<path class="s0" d="{d}"/>\n</svg>\n')


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    print(f"  {path.relative_to(ROOT)}  {len(text.encode()):,} bytes")


def write_logos(mark):
    d = svg_d(mark)
    note = ("Version 8's mark, made by build/shzh.py from Wendy's drawing (logo/source/shzh-drawn.svg): "
            "her ש and Ж merged into one outline, bold.")
    write(ROOT / "logo" / "shzh.svg", mark_svg(d, note=note))
    write(ROOT / "logo" / "favicon.svg", mark_svg(d, note=note, style=(
        "/* Standalone favicon: follow the OS colour scheme so the mark is never\n"
        "\t\t   invisible in a dark tab bar. When JS is available, settings.js\n"
        "\t\t   overrides this with the exact active-theme text colour. */\n"
        "\t\t.s0 { fill: #000000 }\n"
        "\t\t@media (prefers-color-scheme: dark) { .s0 { fill: #ffffff } }")))
    # The 8: its letters were the two drawn paths, stroked 24 wide in the <use>s; now they're the bold mark itself.
    p8 = ROOT / "logo" / "shzh-8.svg"
    src = p8.read_text(encoding="utf-8")
    src = re.sub(r'<g id="shzh8-letters">.*?</g>', f'<g id="shzh8-letters"><path d="{d}"/></g>', src, count=1, flags=re.S)
    src = src.replace('class="shzh8-ink" transform="translate(400 400) skewX(-12) translate(-400 -400)" stroke-width="24" stroke-linejoin="round"',
                      'class="shzh8-ink" transform="translate(400 400) skewX(-12) translate(-400 -400)"')
    src = src.replace(".shzh8-ink{fill:#000;stroke:#000}", ".shzh8-ink{fill:#000}")
    write(p8, src)

# ---------------------------------------------------------------- variants

def font_glyph(path, char):
    """A character's outline from a font, y down, in font units."""
    f = TTFont(path, fontNumber=0)
    gs = f.getGlyphSet()
    name = f.getBestCmap()[ord(char)]
    out = pathops.Path()
    gs[name].draw(TransformPen(out.getPen(), (1, 0, 0, -1, 0, 0)))
    out.simplify(fix_winding=True)
    return out


def waist_down(p, y):
    """A box over everything of `p` below the line y."""
    x0, _, x1, y1 = p.bounds
    out = pathops.Path()
    pen = out.getPen()
    pen.moveTo((x0 - 1, y)); pen.lineTo((x1 + 1, y)); pen.lineTo((x1 + 1, y1 + 1)); pen.lineTo((x0 - 1, y1 + 1)); pen.closePath()
    return out


def span_at(p, y, n=400):
    """The outermost ink of `p` along the line y, as (left, right); None if there's none."""
    x0, _, x1, _ = p.bounds
    inked = [x for x in (x0 + (x1 - x0) * i / n for i in range(n + 1)) if p.contains((x, y))]
    return (inked[0], inked[-1]) if inked else None


def underside(p, x, y0, y1, step=2):
    """The lowest inked y of `p` in the column x, looking from y1 up to y0; None if none."""
    y = y1
    while y >= y0:
        if p.contains((x, y)):
            return y
        y -= step
    return None


def compose(shin, zhe, cover=1.05):
    """Wendy's arrangement with other letters. Her mark is a ש standing on the lower part of a
    Ж, whose arms run up into the ש and are lost in it, and (her call) the Hebrew and the Russian
    take up equal parts. So the Ж is cut, and the ש is sized to stand as tall above the cut as
    the Ж runs below it, its base sunk into the cut and lined up by its ink there (a ש's base
    is seldom in the middle of its box). It sinks deep enough to be `cover` times as wide as the
    Ж at the cut; only if no depth does is it widened. Of the cuts and depths that ask the least
    widening, the shallowest wins, then the cut nearest the Ж's middle."""
    zx0, zy0, zx1, zy1 = zhe.bounds
    h = zy1 - zy0
    best = None
    for i in range(7):
        w = 0.35 + 0.05 * i
        cut = zy0 + w * h
        legs = pathops.op(zhe, waist_down(zhe, cut), pathops.PathOp.INTERSECTION, fix_winding=True)
        lx0, lx1 = span_at(legs, cut + h / 100)
        part = zy1 - cut
        for j in range(6):
            sink = 0.1 + 0.05 * j
            k = part * (1 + sink) / (shin.bounds[3] - shin.bounds[1])
            sc = transformed(shin, (k, 0, 0, k, 0, 0))
            level = sc.bounds[3] - sink * part
            a, b = span_at(sc, level) or (sc.bounds[0], sc.bounds[2])
            widen = max(1, cover * (lx1 - lx0) / (b - a))
            score = (round(widen, 2), sink, abs(w - 0.5))
            if best is None or score < best[0]:
                best = (score, cut, legs, (lx0 + lx1) / 2, sc, level, widen, (a + b) / 2)
    _, cut, legs, mid, sc, level, widen, base = best
    sc = transformed(sc, (widen, 0, 0, 1, base * (1 - widen), 0))
    sc = transformed(sc, (1, 0, 0, 1, mid - base, cut - level))
    # Nothing of the Ж may show inside the ש's counters: in each column it stops a little
    # above the ש's lowest ink.
    sx0, sy0, sx1, sy1 = sc.bounds
    lip = h / 50
    under = pathops.Path()
    pen = under.getPen()
    xs = [zx0 - 1 + (zx1 - zx0 + 2) * i / 300 for i in range(301)]
    pen.moveTo((xs[0], zy1 + 1))
    for x in xs:
        u = underside(sc, x, sy0, sy1, step=h / 300) if sx0 <= x <= sx1 else None
        pen.lineTo((x, cut if u is None else max(cut, u - lip)))
    pen.lineTo((xs[-1], zy1 + 1))
    pen.closePath()
    legs = pathops.op(legs, under, pathops.PathOp.INTERSECTION, fix_winding=True)
    return fit(sweep(union(sc, legs)))


SYS = Path("/usr/share/fonts")
FONT_VARIANTS = [
    # name, ש from, Ж from, credit
    ("frank", ROOT / "styles/fonts/FrankRuhl.ttf", ROOT / "styles/fonts/EBGaramond.ttf",
     "ש from Frank Ruhl Libre, Ж from EB Garamond: the site's own body fonts (SIL OFL 1.1)"),
    ("fairfax", ROOT / "styles/fonts/FairfaxHD.ttf", None, "Fairfax HD, Kreative Software (SIL OFL 1.1)"),
    ("unifont", SYS / "opentype/unifont/unifont.otf", None, "GNU Unifont (SIL OFL 1.1)"),
    ("serif", SYS / "truetype/liberation/LiberationSerif-Bold.ttf", None, "Liberation Serif Bold (SIL OFL 1.1)"),
    ("sans", SYS / "truetype/liberation/LiberationSans-Bold.ttf", None, "Liberation Sans Bold (SIL OFL 1.1)"),
    ("mono", SYS / "truetype/liberation/LiberationMono-Bold.ttf", None, "Liberation Mono Bold (SIL OFL 1.1)"),
    ("dejavu", SYS / "truetype/dejavu/DejaVuSans-Bold.ttf", None, "DejaVu Sans Bold (Bitstream Vera licence)"),
]


def pixelate(p, cells=20):
    """The mark on a grid of `cells` across: a square wherever a cell's middle is inked."""
    x0, y0, x1, y1 = p.bounds
    size = max(x1 - x0, y1 - y0) / cells
    out = pathops.Path()
    pen = out.getPen()
    for j in range(math.ceil((y1 - y0) / size)):
        for i in range(math.ceil((x1 - x0) / size)):
            cx, cy = x0 + (i + 0.5) * size, y0 + (j + 0.5) * size
            if p.contains((cx, cy)):
                a, b = x0 + i * size, y0 + j * size
                pen.moveTo((a, b)); pen.lineTo((a + size, b)); pen.lineTo((a + size, b + size)); pen.lineTo((a, b + size)); pen.closePath()
    out.simplify(fix_winding=True)
    return out


def style_variants(mark):
    drawn = merged()
    ring = lambda p, w: difference(p, shrink(p, w))
    shadow = transformed(mark, (1, 0, 0, 1, 24, 24))
    return [
        ("drawn", fit(drawn), "Wendy's drawing as she drew it, before version 8's bold, merged"),
        ("outline", fit(ring(mark, 16)), "the bold mark's outline, the inside left open"),
        ("inline", fit(difference(mark, ring(shrink(mark, 14), 8))), "the bold mark with a line cut round inside it"),
        ("shadow", fit(union(ring(mark, 16), difference(shadow, mark))), "an outlined mark with a solid shadow 24 down and right, as version 8 does the window in front"),
        ("italic", fit(transformed(mark, (1, 0, math.tan(math.radians(-12)), 1, 0, 0))), "the bold mark slanted 12°, as in the 8"),
        ("pixel", fit(pixelate(mark)), "the bold mark on a 20-square grid"),
    ]


def write_variants(mark):
    out = ROOT / "logo" / "variants"
    for old in out.glob("*.svg"):
        old.unlink()
    rows = []
    for name, shin_font, zhe_font, credit in FONT_VARIANTS:
        if not shin_font.exists() or not (zhe_font or shin_font).exists():
            print(f"  (skipped {name}: font not here)")
            continue
        p = compose(font_glyph(shin_font, "ש"), font_glyph(zhe_font or shin_font, "Ж"))
        rows.append((name, p, credit))
    rows += style_variants(mark)
    for name, p, credit in rows:
        write(out / f"shzh-{name}.svg", mark_svg(svg_d(p), title=f"שЖ {name}", note=f"build/shzh.py: {credit}."))


if __name__ == "__main__":
    mark = bold_mark()
    write_logos(mark)
    write_variants(mark)
