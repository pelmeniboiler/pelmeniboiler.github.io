#!/usr/bin/env python3
"""build/metrics/logo.py — Toasterbench's logo, made of Symbola's 📱 and 🍞 (styles/fonts/Symbola-ModifiedNoRI.ttf).

    python3 build/metrics/logo.py      (needs fonttools; then node build/metrics/chart.mjs draws it in)

The loaf is the toaster. Its front, the slice, is the phone's thick bezel, with a thin rim inside the crust as the
phone has; the phone's screen and keypad are set into it, upright at the sides and fanned like < between the slice's
crown and its bottom edge, so the rows follow the loaf's perspective; the phone's antenna stands on the loaf's back.

Writes build/metrics/logo.svg: an <svg> whose shapes carry the history post's classes (tl-ink, tl-paper, tl-gap),
so it takes the theme's two colours, and whose clip-path ids start with ID-, which chart.mjs makes unique per copy.
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.svgPathPen import SVGPathPen

ROOT = Path(__file__).resolve().parent.parent.parent
font = TTFont(ROOT / "styles" / "fonts" / "Symbola-ModifiedNoRI.ttf")
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()


def contours(cp):
    pen = RecordingPen()
    glyphs[cmap[cp]].draw(pen)
    out, cur = [], []
    for op, args in pen.value:
        cur.append((op, args))
        if op in ("closePath", "endPath"):
            out.append(cur)
            cur = []
    return out


def path(cs, fn=None):
    pen = SVGPathPen(None)
    for c in cs:
        for op, args in c:
            getattr(pen, op)(*[fn(*p) if fn else p for p in args])
    return pen.getCommands()


phone, bread = contours(0x1F4F1), contours(0x1F35E)
# phone: 0 its silhouette (antenna included), 1 the antenna's shine, 6 the body's shine (left out: at the slice's
# notch it doubles the rim), the rest the screen, its shadow and the keys. bread: 0 the outline, 2 the front slice.

# The phone's body inside its rim (font units) → the slice: sides at XL and XR; the bottom along the slice's bottom
# edge, (264,-132) to (874,-313); the top tilted two thirds as much, so the face opens out a little to the right.
PX0, PY0, PX1, PY1 = 113, -287, 865, 1253
XL, XR, B0, T0, KB, KT = 250, 980, -20, 860, -0.297, -0.20


def fan(x, y):
    u, v = (x - PX0) / (PX1 - PX0), (y - PY0) / (PY1 - PY0)
    X = XL + u * (XR - XL)
    bottom, top = B0 + KB * (X - XL), T0 + KT * (X - XL)
    return (round(X, 1), round(bottom + v * (top - bottom), 1))


face = path(bread[2:3])
holes = path([c for i, c in enumerate(phone) if i not in (0, 1, 6)], fan)
RIM = 34                                   # the thin gap inside the crust, as inside the phone's rim
AX, AY, AS = 1650, 1420, 1.4               # the antenna's foot on the loaf's back, and its size
ANT_Y = 1262                               # where the phone's body ends and its antenna begins

X0, Y0, X1, Y1 = 72, -402, 2038, round(AY + (1557 - ANT_Y) * AS) + 10
W, H = X1 - X0, Y1 - Y0
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" aria-hidden="true">
<defs><clipPath id="ID-face"><path d="{face}"/></clipPath><clipPath id="ID-ant"><rect x="200" y="{ANT_Y}" width="160" height="400"/></clipPath></defs>
<g transform="matrix(1 0 0 -1 {-X0} {Y1})">
<g transform="translate({AX - 280 * AS:.0f} {AY - ANT_Y * AS:.0f}) scale({AS})" clip-path="url(#ID-ant)"><path class="tl-ink" d="{path(phone[:1])}"/><path class="tl-paper" d="{path(phone[1:2])}"/></g>
<path class="tl-paper" d="{path(bread[:1])}"/><path class="tl-ink" d="{path(bread)}"/>
<g clip-path="url(#ID-face)"><path class="tl-ink" d="{face}"/><path class="tl-gap" stroke-width="{RIM * 2}" d="{face}"/><path class="tl-paper" d="{holes}"/></g>
</g></svg>
'''
out = ROOT / "build" / "metrics" / "logo.svg"
out.write_text(svg, encoding="utf-8")
print(f"Wrote {out.relative_to(ROOT)} ({W} × {H}, {len(svg) / 1024:.1f} KB)")
