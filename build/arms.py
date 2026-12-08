#!/usr/bin/env python3
"""build/arms.py: Wendy's arms, drawn in the theme's two colours, the tinctures hatched as engravers do
(Petra Sancta: Or dotted, Vert in diagonal lines, Sable solid, Argent plain).

    npm run arms        (needs: pip install fonttools skia-pathops)

Blazon:
    Arms: Sable, a chevron Or charged with three billets (keys) Sable, between in chief two lilies (fleurs-de-lis)
    Argent and in base an egg Argent charged with the ShZh Sable.
    Crest: on a wreath Or and Sable, a cauldron Sable boiling, pelmeni Or rising from it, steam Argent.
    Mantling: Sable doubled Or.
    Supporters: dexter a cock, sinister a hen, both proper (engraved).
    Compartment: a grassy mound Vert.
    Motto: EX OVO OMNIA.

The lilies are Shoshana's; the egg, the hens and the cock are the family's egg farm; the keys the keyboards;
the cauldron the pelmeni boiler; the ShZh is the mark (logo/shzh.svg). The cock, the hen and the lilies are
Symbola's (George Douros, free for any use); the motto is set in EB Garamond (SIL OFL 1.1).

Writes logo/arms.svg.
"""
from pathlib import Path
import math
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from shzh import ROOT, bold_mark, font_glyph, grow, shrink, svg_d, transformed, union, difference  # noqa: E402

import pathops  # noqa: E402

SYMBOLA = ROOT / "styles" / "fonts" / "Symbola.ttf"
GARAMOND = ROOT / "styles" / "fonts" / "EBGaramond.ttf"
OUT = ROOT / "logo" / "arms.svg"
INK, PAPER = "#000", "#fff"


def placed(p, box, flip=False):
    """`p` scaled into box (x0, y0, x1, y1), centred, kept in proportion; mirrored if `flip`."""
    x0, y0, x1, y1 = p.bounds
    bx0, by0, bx1, by1 = box
    s = min((bx1 - bx0) / (x1 - x0), (by1 - by0) / (y1 - y0))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    sx = -s if flip else s
    return transformed(p, (sx, 0, 0, s, (bx0 + bx1) / 2 - sx * cx, (by0 + by1) / 2 - s * cy))


def silhouette(p, close=0):
    """Every contour filled: the shape's outline with nothing inside it, to lay paper behind line art. With
    `close`, gaps in the outline narrower than twice that are closed first (an engraving's lines seldom meet)."""
    if close:
        p = grow(p, close)
    out = None
    for c in p.contours:
        q = pathops.Path()
        c.draw(q.getPen())
        q.simplify(fix_winding=True)
        if abs(q.area) < 1:
            continue
        out = q if out is None else union(out, q)
    return shrink(out, close) if close else out


def glyph(ch, box, flip=False):
    return placed(font_glyph(SYMBOLA, ch), box, flip)


def path(d, fill, stroke=None, width=0, extra=""):
    s = f' stroke="{stroke}" stroke-width="{width}" stroke-linejoin="round"' if stroke else ""
    return f'<path d="{d}" fill="{fill}"{s}{extra}/>'


def text_path(text, x, y, size):
    """`text` in EB Garamond capitals, centred on x, baseline y, as one outline."""
    from fontTools.ttLib import TTFont
    from fontTools.pens.transformPen import TransformPen
    f = TTFont(GARAMOND)
    gs, cmap, hmtx = f.getGlyphSet(), f.getBestCmap(), f["hmtx"]
    upm = f["head"].unitsPerEm
    k = size / upm
    track = 0.12 * upm
    names = [cmap[ord(c)] for c in text]
    width = sum(hmtx[n][0] + track for n in names) - track
    out = pathops.Path()
    pen = out.getPen()
    cx = -width / 2
    for n in names:
        gs[n].draw(TransformPen(pen, (k, 0, 0, -k, x + cx * k, y)))
        cx += hmtx[n][0] + track
    out.simplify(fix_winding=True)
    return out


def ellipse(cx, cy, rx, ry, rot=0.0, n=48):
    p = pathops.Path()
    pen = p.getPen()
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    for i in range(n):
        t = 2 * math.pi * i / n
        x, y = rx * math.cos(t), ry * math.sin(t)
        pt = (cx + x * c - y * s, cy + x * s + y * c)
        (pen.moveTo if i == 0 else pen.lineTo)(pt)
    pen.closePath()
    return p


def bezier(p0, p1, p2, p3, t):
    u = 1 - t
    return tuple(u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3))


def strand(spine, width, twists, curl):
    """One strand of the mantling: a ribbon of cloth along `spine` (a cubic Bézier), `width` at the helm and
    tapering, twisting `twists` times so that its lining shows, and ending in a curl of `curl` turns. Returns
    the pieces, face out (Sable) and lining out (Or)."""
    pts = [bezier(*spine, i / 80) for i in range(81)]
    (x0, y0), (x1, y1) = pts[-2], pts[-1]
    heading = math.atan2(y1 - y0, x1 - x0)
    step = math.hypot(x1 - x0, y1 - y0)
    turn = 1 if (spine[3][0] - spine[0][0]) * (spine[3][1] - spine[2][1]) > 0 else -1
    n_curl = int(40 * curl)
    for i in range(n_curl):                      # the curl: tighter as it goes
        heading += turn * 2 * math.pi * curl / n_curl * (1 + i / n_curl)
        step *= 0.985
        x1, y1 = x1 + math.cos(heading) * step, y1 + math.sin(heading) * step
        pts.append((x1, y1))
    n = len(pts) - 1

    def normal(i):
        (ax, ay), (bx, by) = pts[max(i - 1, 0)], pts[min(i + 1, n)]
        L = math.hypot(bx - ax, by - ay) or 1
        return (-(by - ay) / L, (bx - ax) / L)

    def half(i):
        t = i / n
        w = width * (1 - t) ** 0.8 + 2
        return w * math.cos(math.pi * twists * t + 0.0001), w

    pieces, cur, sign = [], [], None
    for i in range(n + 1):
        h, _ = half(i)
        sg = h >= 0
        if sign is not None and sg != sign:
            pieces.append((sign, cur))
            cur = [cur[-1]]
        sign = sg
        (x, y), (nx, ny) = pts[i], normal(i)
        cur.append(((x + nx * h, y + ny * h), (x - nx * h, y - ny * h)))
    pieces.append((sign, cur))
    out = []
    for face, seg in pieces:
        if len(seg) < 2:
            continue
        q = pathops.Path()
        pen = q.getPen()
        pen.moveTo(seg[0][0])
        for l, _ in seg[1:]:
            pen.lineTo(l)
        for _, r in seg[::-1]:
            pen.lineTo(r)
        pen.closePath()
        q.simplify(fix_winding=True)
        out.append((face, q))
    return out


def mantling_side():
    """The left half of the mantling: strands of cloth from the helm, falling and curling beside the shield,
    twisting to show their lining. Drawn back to front."""
    H = (452, 330)
    strands = [
        (((440, 300), (360, 230), (230, 250), (200, 360)), 30, 2.5, 1.1),
        (((445, 330), (340, 300), (250, 340), (250, 460)), 34, 3.5, 1.2),
        (((440, 360), (360, 370), (300, 420), (300, 520)), 30, 2.5, 1.0),
        (((450, 390), (390, 420), (345, 460), (335, 560)), 22, 1.5, 0.9),
        (((430, 270), (400, 200), (330, 190), (300, 250)), 22, 1.5, 0.9),
    ]
    return [piece for spine, w, tw, c in strands for piece in strand(spine, w, tw, c)]


def build():
    parts = []
    W, H = 1000, 1240

    # ---- defs: hatchings
    defs = f'''<defs>
<pattern id="or" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="{PAPER}"/><circle cx="3" cy="3" r="1.6" fill="{INK}"/><circle cx="9" cy="9" r="1.6" fill="{INK}"/></pattern>
<pattern id="vert" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="{PAPER}"/><rect width="3" height="10" fill="{INK}"/></pattern>
<clipPath id="shield"><path id="shield-path" d="M340 430H660V620C660 730 585 800 500 842C415 800 340 730 340 620Z"/></clipPath>
</defs>'''

    # ---- mantling (behind everything): Sable doubled Or
    for face, piece in mantling_side():
        for q in (piece, transformed(piece, (-1, 0, 0, 1, 1000, 0))):
            parts.append(path(svg_d(q), INK if face else "url(#or)", INK, 3))

    # ---- compartment: a grassy mound Vert, tufted
    mound = "M110 1000C130 910 260 884 500 884C740 884 870 910 890 1000Z"
    parts.append(path(mound, "url(#vert)", INK, 5))
    tufts = []
    for x in range(140, 870, 22):
        y = 1000 - 112 * math.sin(math.pi * (x - 110) / 780) ** 0.45 + 6
        for dx, lean, tall in ((-5, -7, 20), (0, 2, 28), (5, 9, 18)):
            tufts.append(f"M{x + dx - 2.5} {y:.0f}Q{x + dx} {y - tall / 2:.0f} {x + dx + lean} {y - tall:.0f}Q{x + dx + 1} {y - tall / 2:.0f} {x + dx + 2.5} {y:.0f}Z")
    parts.append(f'<path d="{" ".join(tufts)}" fill="{INK}" stroke="{INK}" stroke-width="1.5" stroke-linejoin="round"/>')

    # ---- supporters: dexter a cock, sinister a hen, facing the shield
    for ch, box, flip in (("\U0001F413", (96, 548, 368, 1004), True), ("\U0001F414", (624, 512, 884, 958), False)):
        g = glyph(ch, box, flip)
        parts.append(path(svg_d(silhouette(g, close=7)), PAPER))
        parts.append(path(svg_d(g), INK))

    # ---- the shield: Sable
    parts.append(f'<use href="#shield-path" fill="{INK}"/>')
    inside = []
    # chevron Or, three billets (keys) Sable on it
    inside.append(path("M310 720L500 548L690 720V800L500 628L310 800Z", "url(#or)", INK, 4))
    for cx, cy, rot in ((418, 646, -42), (500, 588, 0), (582, 646, 42)):
        inside.append(f'<g transform="translate({cx} {cy}) rotate({rot})"><rect x="-17" y="-20" width="34" height="40" rx="6" fill="{INK}"/>'
                      f'<rect x="-11" y="-15" width="22" height="24" rx="4" fill="none" stroke="{PAPER}" stroke-width="2.5"/></g>')
    # two lilies Argent in chief
    for cx in (412, 588):
        g = glyph("⚜", (cx - 42, 452, cx + 42, 540))
        inside.append(path(svg_d(silhouette(g)), PAPER))
        inside.append(path(svg_d(g), INK))
    # an egg Argent in base, the ShZh Sable on it
    egg = glyph("\U0001F95A", (452, 668, 548, 790))
    inside.append(path(svg_d(silhouette(egg)), PAPER))
    inside.append(path(svg_d(egg), INK))
    inside.append(path(svg_d(placed(bold_mark(), (474, 706, 526, 762))), INK))
    parts.append(f'<g clip-path="url(#shield)">{"".join(inside)}</g>')
    parts.append(f'<use href="#shield-path" fill="none" stroke="{INK}" stroke-width="8"/>')

    # ---- the helm, affronty, barred: Argent (steel)
    helm = ("M500 268C452 268 432 300 432 345V392C432 410 455 424 500 428C545 424 568 410 568 392V345"
            "C568 300 548 268 500 268Z")
    parts.append(path("M455 418L430 448H570L545 418Z", PAPER, INK, 5))      # the gorget, on the shield's top
    parts.append(path(helm, PAPER, INK, 6))
    parts.append(path("M456 330H544V400C530 410 470 410 456 400Z", INK))      # the face, dark between the bars
    bars = "".join(f"M{x} 324V{406 if 470 < x < 530 else 400}" for x in range(466, 540, 14))
    parts.append(f'<path d="{bars}" stroke="{PAPER}" stroke-width="5" stroke-linecap="round"/>')
    parts.append(path("M452 326H548", "none", INK, 6))
    parts.append(f'<circle cx="500" cy="296" r="6" fill="{INK}"/>')

    # ---- the wreath: Or and Sable, twisted
    for i in range(6):
        x = 428 + i * 24
        fill = "url(#or)" if i % 2 == 0 else INK
        parts.append(f'<path d="M{x} 270C{x + 4} 256 {x + 20} 252 {x + 28} 258L{x + 26} 278C{x + 18} 272 {x + 6} 274 {x} 284Z" fill="{fill}" stroke="{INK}" stroke-width="3"/>')

    # ---- the crest: a cauldron Sable boiling, pelmeni Or, steam Argent
    for i, (x, rot) in enumerate(((474, -20), (500, 0), (526, 20))):
        parts.append(f'<g transform="translate({x} {176 - (8 if i == 1 else 0)}) rotate({rot})">'
                     f'<path d="M-17 6C-17 -14 17 -14 17 6Z" fill="url(#or)" stroke="{INK}" stroke-width="3"/>'
                     f'<path d="M-12 -3l3 3M-6 -8l2 4M0 -10v4M6 -8l-2 4M12 -3l-3 3" stroke="{INK}" stroke-width="2"/></g>')
    steam = "M470 150c-10-14 10-22 0-36s10-22 0-36 M500 140c-10-14 10-22 0-36s10-22 0-36 M530 150c-10-14 10-22 0-36s10-22 0-36"
    parts.append(f'<path d="{steam}" fill="none" stroke="{INK}" stroke-width="4" stroke-linecap="round"/>')
    parts.append(path("M438 184H562C562 226 538 250 500 250C462 250 438 226 438 184Z", INK, INK, 4))   # the pot
    parts.append(path("M432 178H568V192H432Z", INK, INK, 3))                                           # its rim
    parts.append(path("M438 196C420 196 418 214 434 216", "none", INK, 6))
    parts.append(path("M562 196C580 196 582 214 566 216", "none", INK, 6))
    parts.append(path("M462 240L452 262M538 240L548 262M500 250V266", "none", INK, 7))

    # ---- the motto, on a scroll
    scroll = ("M240 1012C340 996 660 996 760 1012L772 1076C660 1060 340 1060 228 1076Z")
    parts.append(path("M240 1012L178 1006L208 1046L176 1090L228 1076Z", PAPER, INK, 5))
    parts.append(path("M760 1012L822 1006L792 1046L824 1090L772 1076Z", PAPER, INK, 5))
    parts.append(path(scroll, PAPER, INK, 5))
    parts.append(path(svg_d(text_path("EX OVO OMNIA", 500, 1056, 46)), INK))

    note = ("Wendy's arms, drawn by build/arms.py. Sable, a chevron Or charged with three billets (keys) Sable, "
            "between in chief two lilies Argent and in base an egg Argent charged with the ShZh Sable. "
            "Crest: a cauldron boiling pelmeni. Supporters: a cock and a hen. Motto: EX OVO OMNIA. "
            "Tinctures hatched: Or dotted, Vert diagonal, Sable solid, Argent plain.")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
           f"<title>Arms of Wendy Shoshana Zhulkovsky</title>\n<desc>{note}</desc>\n{defs}\n"
           f'<rect width="{W}" height="{H}" fill="{PAPER}"/>\n' + "\n".join(parts) + "\n</svg>\n")
    OUT.write_text(svg, encoding="utf-8")
    print(f"  {OUT.relative_to(ROOT)}  {len(svg.encode()):,} bytes")


if __name__ == "__main__":
    build()
