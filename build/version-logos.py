#!/usr/bin/env python3
"""build/version-logos.py: a logo for each version of the site, 1 to 7 (8's is logo/shzh-8.svg).

    python3 build/version-logos.py     (npm run shzh runs it; needs: pip install fonttools skia-pathops)

Wendy's brief, Kislev 5787:
    1  a stylized 01 in Boston Traffic, in an oval of the paper outlined in the ink, stencilled like the numbers
    2  a thick, bold sans 2 in a version 2 window (rounded, the title bar version.second, its icon a 2, and its ×),
       doves round it as in that version's favicon.ico, facing it from the four points of the compass: the 2 and
       the doves in the paper, on one block of the ink
    3  the same, a really thick and bold serif 3 in the ink, in a version 3 window (its title bar filled)
    4  a retro ShZh, a 4 sharing its waist and its right leg
    5  an ornate, thin, serify 5 in the paper on a square of the ink, a Renaissance manuscript's first letter,
       scroll and vine round it
    6  version 6 brought more styles: the ShZh tessellation (Escher's way) in an upright oval, a sans 6 in the
       paper on it
    7  refinement, performance, lightness, a new paradigm: a thick sans 7 intertwined with a sans ShZh, its
       foot on the ShZh's baseline (her sketch)
4 to 6 were heavy versions, bloating the home page, and look it; 7 is light.

Each is one ink on the paper, the paper as holes: the theme's two colours, whatever they are. They're drawn
in the ShZh drawing's units (800 high, y down, the baseline at 800) and written to logo/versions/shzh-vN.svg;
build/shzh-font.py sets them in the ShZh font as Ш ZWJ Ж ZWJ N.

Sources: Wendy's drawing (logo/source/shzh-drawn.svg, as versions 4 to 7 had it) and the ShZhs build/shzh.py
makes from it (its tile, and logo/variants/shzh-sans.svg); version 2's doves, traced from its coa.png
(logo/source/doves.svg); Boston Traffic's 0 and 1 (logo/source/boston-01.svg, from Vic Fieger's font); the
site's Frank Ruhl; and, for the title bars and version 2's 2, Liberation Serif Bold and Inter Black from the
system (/usr/share/fonts), as the variants in build/shzh.py are.
"""
from pathlib import Path
import math
import random
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from shzh import (bold_mark, difference, drawn_paths, grow, merged, shrink, stroked, svg_d, sweep,  # noqa: E402
                  transformed, union, write)

import pathops  # noqa: E402
from fontTools.pens.transformPen import TransformPen  # noqa: E402
from fontTools.svgLib.path import parse_path  # noqa: E402
from fontTools.ttLib import TTFont  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "logo" / "versions"
SRC = ROOT / "logo" / "source"
FONTS = ROOT / "styles" / "fonts"
SYS = Path("/usr/share/fonts")
SERIF_BOLD = SYS / "truetype" / "liberation" / "LiberationSerif-Bold.ttf"
SANS_BLACK = SYS / "opentype" / "inter" / "Inter-Black.otf"
H = 800

# ---------------------------------------------------------------- shapes


def intersect(a, b):
    return pathops.op(a, b, pathops.PathOp.INTERSECTION, fix_winding=True)


def xor(a, b):
    return pathops.op(a, b, pathops.PathOp.XOR, fix_winding=True)


def poly(pts):
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo(pts[0])
    for q in pts[1:]:
        pen.lineTo(q)
    pen.closePath()
    p.simplify(fix_winding=True)
    return p


def rect(x0, y0, x1, y1):
    return poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


K = 0.5523


def ellipse(cx, cy, rx, ry):
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo((cx + rx, cy))
    pen.curveTo((cx + rx, cy + K * ry), (cx + K * rx, cy + ry), (cx, cy + ry))
    pen.curveTo((cx - K * rx, cy + ry), (cx - rx, cy + K * ry), (cx - rx, cy))
    pen.curveTo((cx - rx, cy - K * ry), (cx - K * rx, cy - ry), (cx, cy - ry))
    pen.curveTo((cx + K * rx, cy - ry), (cx + rx, cy - K * ry), (cx + rx, cy))
    pen.closePath()
    return p


def rrect(x0, y0, x1, y1, r):
    p = pathops.Path()
    pen = p.getPen()
    k = r * (1 - K)
    pen.moveTo((x0 + r, y0))
    pen.lineTo((x1 - r, y0))
    pen.curveTo((x1 - k, y0), (x1, y0 + k), (x1, y0 + r))
    pen.lineTo((x1, y1 - r))
    pen.curveTo((x1, y1 - k), (x1 - k, y1), (x1 - r, y1))
    pen.lineTo((x0 + r, y1))
    pen.curveTo((x0 + k, y1), (x0, y1 - k), (x0, y1 - r))
    pen.lineTo((x0, y0 + r))
    pen.curveTo((x0, y0 + k), (x0 + k, y0), (x0 + r, y0))
    pen.closePath()
    return p


def line(pts, width, cap=pathops.LineCap.ROUND_CAP, join=pathops.LineJoin.ROUND_JOIN):
    """A stroke of `width` along the points."""
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo(pts[0])
    for q in pts[1:]:
        pen.lineTo(q)
    pen.endPath()
    p.stroke(width, cap, join, 4)
    p.convertConicsToQuads()
    p.simplify(fix_winding=True)
    return p


def curve(pts, width, cap=pathops.LineCap.ROUND_CAP):
    """A stroke along cubic Béziers: pts is start, then (c1, c2, end) threes."""
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo(pts[0])
    for i in range(1, len(pts), 3):
        pen.curveTo(*pts[i:i + 3])
    pen.endPath()
    p.stroke(width, cap, pathops.LineJoin.ROUND_JOIN, 4)
    p.convertConicsToQuads()
    p.simplify(fix_winding=True)
    return p


def svg_path(text):
    p = pathops.Path()
    parse_path(text, p.getPen())
    p.simplify(fix_winding=True)
    return p


def source(name):
    """Every path in logo/source/<name>, as one."""
    src = (SRC / name).read_text(encoding="utf-8")
    return union(*[svg_path(d) for d in re.findall(r'\sd="([^"]+)"', src)])


def glyph(font, name=None, char=None, wght=None):
    """A glyph's outline, y down, its baseline at 0, in the font's units."""
    f = TTFont(font, fontNumber=0)
    if wght is not None:
        from fontTools.varLib.instancer import instantiateVariableFont
        f = instantiateVariableFont(f, {"wght": wght})
    gs = f.getGlyphSet()
    name = name or f.getBestCmap()[ord(char)]
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    rec = DecomposingRecordingPen(gs)
    gs[name].draw(rec)
    out = pathops.Path()
    rec.replay(TransformPen(out.getPen(), (1, 0, 0, -1, 0, 0)))
    out.simplify(fix_winding=True)
    return out, gs[name].width


def text(font, s, size, wght=None, track=0):
    """A line of text, y down, its baseline at 0, starting at x 0, `size` to the em; and its width."""
    f = TTFont(font, fontNumber=0)
    k = size / f["head"].unitsPerEm
    cmap = f.getBestCmap()
    out, x = pathops.Path(), 0.0
    for ch in s:
        g, adv = glyph(font, cmap[ord(ch)], wght=wght)
        out = union(out, transformed(g, (k, 0, 0, k, x, 0)))
        x += adv * k + track
    return out, x - track


def fit(p, box, keep=True):
    """`p` scaled into box (x0, y0, x1, y1) and centred in it; keep: the same scale both ways."""
    x0, y0, x1, y1 = p.bounds
    bx0, by0, bx1, by1 = box
    sx, sy = (bx1 - bx0) / (x1 - x0), (by1 - by0) / (y1 - y0)
    if keep:
        sx = sy = min(sx, sy)
    dx = (bx0 + bx1) / 2 - sx * (x0 + x1) / 2
    dy = (by0 + by1) / 2 - sy * (y0 + y1) / 2
    return transformed(p, (sx, 0, 0, sy, dx, dy))


def move(p, dx, dy):
    return transformed(p, (1, 0, 0, 1, dx, dy))


def rotate(p, deg, cx, cy):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return transformed(p, (c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy))


def rough(p, amp, step, seed):
    """The outline worn like a stencil's sprayed edge: every point nudged a little, in or out."""
    rnd = random.Random(seed)
    from fontTools.pens.recordingPen import RecordingPen
    flat = pathops.Path()
    pen = flat.getPen()
    rec = RecordingPen()
    p.draw(rec)
    # Flatten to short lines, then jitter each.
    from fontTools.pens.basePen import BasePen

    class Flat(BasePen):
        def __init__(self):
            super().__init__(None)
            self.contours, self.cur = [], None

        def _moveTo(self, pt):
            self.contours.append([pt])

        def _lineTo(self, pt):
            a = self.contours[-1][-1]
            n = max(1, int(math.dist(a, pt) / step))
            self.contours[-1] += [(a[0] + (pt[0] - a[0]) * i / n, a[1] + (pt[1] - a[1]) * i / n) for i in range(1, n + 1)]

        def _curveToOne(self, c1, c2, pt):
            a = self.contours[-1][-1]
            n = max(2, int((math.dist(a, c1) + math.dist(c1, c2) + math.dist(c2, pt)) / step))
            for i in range(1, n + 1):
                t = i / n
                u = 1 - t
                self.contours[-1].append(tuple(u ** 3 * a[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t ** 3 * pt[j] for j in (0, 1)))

        def _closePath(self):
            pass

    fp = Flat()
    rec.replay(fp)
    for c in fp.contours:
        pts = [(x + rnd.uniform(-amp, amp), y + rnd.uniform(-amp, amp)) for x, y in c]
        pen.moveTo(pts[0])
        for q in pts[1:]:
            pen.lineTo(q)
        pen.closePath()
    flat.simplify(fix_winding=True)
    return flat


# ---------------------------------------------------------------- the version windows

def window(x0, y0, x1, y1, title, icon, filled, rounded):
    """A window as version 2 (rounded, its bar the paper, ruled off) or 3 (square, its bar the ink) drew it:
    the frame, the title bar with its icon, title and ×. Returns the window's ink and the inside of its body."""
    border = 22
    bar = 118
    outer = rrect(x0, y0, x1, y1, 70) if rounded else rect(x0, y0, x1, y1)
    inner = shrink(outer, border) if rounded else rect(x0 + border, y0 + border, x1 - border, y1 - border)
    ink = difference(outer, inner)
    by1 = y0 + border + bar
    size = 74
    label, w = text(SERIF_BOLD, title, size)
    ic, iw = icon
    gap = 18
    lx = x0 + border + 26
    words = union(move(ic, lx, by1 - 34), move(label, lx + iw + gap, by1 - 34))
    xr = x1 - border - 30 - 52
    cross = union(line([(xr, by1 - 90), (xr + 52, by1 - 38)], 15), line([(xr + 52, by1 - 90), (xr, by1 - 38)], 15))
    words = union(words, cross)
    if filled:
        barp = intersect(rect(x0, y0, x1, by1), inner)
        ink = union(ink, difference(barp, words))
        body = rect(x0 + border, by1, x1 - border, y1 - border)
    else:
        ink = union(ink, words, rect(x0 + border, by1, x1 - border, by1 + 10))
        body = intersect(inner, rect(x0, by1 + 10, x1, y1))
    return ink, body


# ---------------------------------------------------------------- the logos

def v1():
    """01 in Boston Traffic, in a stencilled oval."""
    digits = source("boston-01.svg")
    cx, cy, rx, ry = 520, 400, 500, 380
    ring = difference(ellipse(cx, cy, rx, ry), ellipse(cx, cy, rx - 74, ry - 66))
    # The stencil's bridges, where a cut-out ring would hold its middle on: four, a little off the axes.
    for a in (62, 152, 242, 332):
        t = math.radians(a)
        px, py = cx + rx * math.cos(t), cy + ry * math.sin(t)
        qx, qy = cx + (rx - 80) * math.cos(t), cy + (ry - 72) * math.sin(t)
        ring = difference(ring, line([(2 * qx - px, 2 * qy - py), (2 * px - qx, 2 * py - qy)], 26, cap=pathops.LineCap.BUTT_CAP))
    ring = rough(ring, 2.6, 7, 1)
    digits = fit(digits, (cx - 290, cy - 250, cx + 290, cy + 250))
    return union(ring, digits)


def doves():
    return source("doves.svg")


def v2():
    """A version 2 window, version.second: the 2 and four doves in the paper, knocked out of one block of the
    ink, the doves at the four points of the compass round the 2, each facing it."""
    two, adv = glyph(SANS_BLACK, char="2")
    icon = fit(two, (0, -54, 40, 0))
    ink, body = window(0, 0, 960, 960, "version.second", (icon, 40), filled=False, rounded=True)
    bx0, by0, bx1, by1 = body.bounds
    cx, cy = (bx0 + bx1) / 2, (by0 + by1) / 2
    block = rrect(bx0 + 34, by0 + 34, bx1 - 34, by1 - 34, 46)
    two = fit(two, (cx - 90, cy - 115, cx + 90, cy + 115))
    # The favicon's right-hand dove faces left, towards its middle: it stays so on the right, is mirrored for
    # the left, and turned a quarter for the top (facing down) and the bottom (facing up).
    dove = max(doves().contours, key=lambda c: c.bounds[0])
    size, reach = 165, 262
    flock = union(
        fit(dove, (cx + reach - size / 2, cy - size / 2, cx + reach + size / 2, cy + size / 2)),
        fit(transformed(dove, (-1, 0, 0, 1, 0, 0)), (cx - reach - size / 2, cy - size / 2, cx - reach + size / 2, cy + size / 2)),
        fit(rotate(dove, -90, 0, 0), (cx - size / 2, cy - reach - size / 2 + 20, cx + size / 2, cy - reach + size / 2 + 20)),
        fit(rotate(dove, 90, 0, 0), (cx - size / 2, cy + reach - size / 2 - 20, cx + size / 2, cy + reach + size / 2 - 20)),
    )
    return union(ink, difference(block, union(two, flock)))


def v3():
    """A version 3 window, version.third, its 3 a really heavy serif."""
    three, _ = glyph(FONTS / "FrankRuhl.ttf", "three", wght=900)
    small, _ = glyph(SERIF_BOLD, char="3")
    icon = fit(small, (0, -56, 36, 0))
    ink, body = window(0, 0, 1040, 800, "version.third", (icon, 36), filled=True, rounded=False)
    bx0, by0, bx1, by1 = body.bounds
    three = grow(three, 44)
    three = fit(three, (bx0 + 60, by0 + 40, bx1 - 60, by1 - 40))
    return union(ink, three)


SLANT = 0.575         # the Ж's right leg: across for each unit down, in the drawing


def leg_x(y):
    """The middle of the Ж's right leg at the height y, carried on up or down its line."""
    return 557 + SLANT * (y - 540)


def four():
    """A 4 on the ShZh: its crossbar the waist (y 420 to 500), its stem the right leg carried up its slant,
    its diagonal from the stem's top to the crossbar's far end."""
    half = 50
    top, foot = 150, 784
    stem = poly([(leg_x(top) - half, top), (leg_x(top) + half, top), (leg_x(foot) + half, foot), (leg_x(foot) - half, foot)])
    bar = poly([(84, 420), (leg_x(420) + half + 120, 420), (leg_x(500) + half + 120, 500), (84, 500)])
    diag = poly([(leg_x(top) - half, top), (leg_x(top) + half - 10, top), (190, 420), (84, 420)])
    return union(stem, bar, diag)


def extrude(p, dx, dy, steps=12):
    """The solid `p` would cast, moved (dx, dy) in steps: a block shadow."""
    out = p
    for i in range(1, steps + 1):
        out = union(out, move(p, dx * i / steps, dy * i / steps))
    return out


def v4(front="4"):
    """Retro: the ShZh and a 4 interlocked, a gap of the paper where one crosses the other, the 4's crossbar and
    stem the ShZh's own waist and right leg; the lot outlined on a block shadow, down and to the right."""
    mark = merged()
    f = four()
    legs = intersect(mark, rect(0, 420, 800, 800))
    shin = difference(mark, legs)
    if front == "4":
        both = union(difference(mark, difference(grow(f, 16), grow(legs, 4))), f)
    else:
        both = union(shin, difference(union(f, legs), grow(shin, 16)), intersect(legs, f))
    solid = grow(both, 1)
    shade = difference(extrude(solid, 34, 34), grow(solid, 12))
    return union(both, shade)


def spiral(cx, cy, r0, r1, a0, turns, n=90):
    """Points on a spiral round (cx, cy) from radius r0 at angle a0 (degrees) to r1, `turns` times round
    (negative: the other way)."""
    pts = []
    for i in range(n + 1):
        t = i / n
        r = r0 * (r1 / r0) ** t
        a = math.radians(a0 + 360 * turns * t)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def leaf(x, y, deg, length, width):
    """An almond leaf from (x, y), pointing at the angle deg."""
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo((0, 0))
    pen.curveTo((length * 0.3, -width), (length * 0.75, -width * 0.8), (length, 0))
    pen.curveTo((length * 0.75, width * 0.8), (length * 0.3, width), (0, 0))
    pen.closePath()
    return rotate(move(p, x, y), deg, x, y) if False else move(rotate(p, deg, 0, 0), x, y)


def tendril(pts, width, leaves=(), leaf_len=46, leaf_w=16):
    """A vine along the points, a leaf at each index in `leaves`, off to alternate sides."""
    out = line(pts, width)
    for k, i in enumerate(leaves):
        (x0, y0), (x1, y1) = pts[i], pts[min(i + 1, len(pts) - 1)]
        a = math.degrees(math.atan2(y1 - y0, x1 - x0)) + (50 if k % 2 else -50)
        out = union(out, leaf(x0, y0, a, leaf_len, leaf_w))
    return out


def wave(p0, p1, amp, waves, n=120):
    """Points along the line p0 to p1, waving across it `waves` half-waves of `amp`."""
    (ax, ay), (bx, by) = p0, p1
    L = math.hypot(bx - ax, by - ay)
    nx, ny = -(by - ay) / L, (bx - ax) / L
    return [(ax + (bx - ax) * t + nx * amp * math.sin(math.pi * waves * t),
             ay + (by - ay) * t + ny * amp * math.sin(math.pi * waves * t)) for t in (i / n for i in range(n + 1))]


def rinceau(x, y0, y1, side, width=9):
    """A column of vine scroll: a stem waving down x from y0 to y1, curls branching off it towards `side` (1
    right, -1 left) at its crests that way, and a leaf off its other side at each crest the other way."""
    n, amp = 4, 14
    stem = wave((x, y0), (x, y1), amp, n, n=160)
    out = line(stem, width)
    seg = (y1 - y0) / n
    r = 30
    for i in range(n):
        cy = y0 + seg * (i + 0.5)
        bulge = -amp if i % 2 == 0 else amp          # where the stem is at this crest, across
        if bulge * side > 0:
            # Off the stem, round, and in: a curl that starts on the stem, on the side of the 5.
            sx = x + bulge
            out = union(out, line(spiral(sx + side * r, cy, r, 6, 180 if side > 0 else 0, 1.2 * side), width * 0.9))
        else:
            out = union(out, leaf(x + bulge, cy, 115 if side > 0 else 65, 46, 15))
    return out


def v5():
    """A Renaissance manuscript's first letter: a thin, serifed 5 in the paper on a square of the ink, ruled
    round inside, vine scroll in the paper either side of it; outside, a vine in the ink down the margin and
    along the foot, each end a scroll, a rosette at the corner."""
    x0, y0, x1, y1 = 120, 20, 760, 660
    cx = (x0 + x1) / 2
    block = rect(x0, y0, x1, y1)
    rules = union(difference(rect(x0 + 16, y0 + 16, x1 - 16, y1 - 16), rect(x0 + 22, y0 + 22, x1 - 22, y1 - 22)),
                  difference(rect(x0 + 32, y0 + 32, x1 - 32, y1 - 32), rect(x0 + 35, y0 + 35, x1 - 35, y1 - 35)))
    five, _ = glyph(FONTS / "FrankRuhl.ttf", "five", wght=300)
    five = fit(five, (cx - 150, y0 + 70, cx + 150, y1 - 70))
    outline = difference(grow(five, 20), grow(five, 14))
    vines = union(rinceau(x0 + 76, y0 + 64, y1 - 64, 1), rinceau(x1 - 76, y0 + 64, y1 - 64, -1))
    vines = difference(intersect(vines, rect(x0 + 44, y0 + 44, x1 - 44, y1 - 44)), grow(five, 30))
    inside = difference(block, union(rules, five, outline, vines))
    # Outside: the margin vine, a gap of the paper from the square.
    g = 40
    corner = (x0 - g, y1 + g)
    left = wave((x0 - g, y0 + 70), corner, 14, 5)
    foot = wave(corner, (x1 - 70, y1 + g), 14, 7)
    top = spiral(x0 - g - 30, y0 + 70, 30, 6, 0, -1.2)
    end = spiral(x1 - 70, y1 + g + 30, 30, 6, -90, 1.2)
    out = union(tendril(left, 12, leaves=range(12, 120, 22), leaf_len=40, leaf_w=13),
                tendril(foot, 12, leaves=range(12, 120, 16), leaf_len=40, leaf_w=13),
                line(top, 12), line(end, 12))
    rose = pathops.Path()
    for i in range(6):
        rose = union(rose, leaf(corner[0], corner[1], i * 60 + 15, 34, 13))
    out = union(difference(out, ellipse(*corner, 28, 28)), rose, ellipse(*corner, 12, 12))
    return union(inside, difference(out, grow(block, g - 14)))


def tessellation(box):
    """M. C. Escher's way with the ShZh (build/shzh.py's tile): the plane tiled with it, in three fills, so
    that no two that touch share one: the ink, the paper, and hatching in the ink. Clipped to `box`, scaled."""
    from shzh import tile, TILE_W, TILE_H, TILE_S
    k = 0.19
    t = transformed(tile(), (k, 0, 0, k, 0, 0))
    x0, y0, x1, y1 = box
    stripes = pathops.Path()
    for i in range(-80, 80):
        stripes = union(stripes, rotate(rect(x0 + i * 16, y0 - 900, x0 + i * 16 + 6, y1 + 900), 45, (x0 + x1) / 2, (y0 + y1) / 2))
    clip = rect(*box)
    out = pathops.Path()
    for j in range(-2, int((y1 - y0) / (TILE_H * k)) + 3):
        for i in range(-3, int((x1 - x0) / (TILE_W * k)) + 4):
            fill = (i + j) % 3
            if fill == 1:
                continue
            cell = intersect(move(t, x0 + (i * TILE_W + j * TILE_S) * k, y0 + j * TILE_H * k), clip)
            out = union(out, cell if fill == 0 else intersect(cell, stripes))
    return out


def v6():
    """Version 6 brought more styles (Wendy: kept simple): the ShZhs tiling the plane, as Escher would, in an
    upright oval rimmed in the ink; on them a sans 6 in the paper, edged in the ink."""
    cx, cy, rx, ry = 300, 400, 284, 384
    oval = ellipse(cx, cy, rx, ry)
    ground = intersect(tessellation((cx - rx, cy - ry, cx + rx, cy + ry)), oval)
    rim = difference(oval, ellipse(cx, cy, rx - 16, ry - 16))
    six, _ = glyph(SANS_BLACK, char="6")
    six = fit(six, (cx - 160, cy - 230, cx + 160, cy + 230))
    edge = difference(grow(six, 16), six)
    return union(rim, difference(ground, six), edge)


def bezier(p0, c1, c2, p1, n=80):
    return [tuple((1 - t) ** 3 * p0[j] + 3 * (1 - t) ** 2 * t * c1[j] + 3 * (1 - t) * t * t * c2[j] + t ** 3 * p1[j]
                  for j in (0, 1)) for t in (i / n for i in range(n + 1))]


def swelling(pts, w0, w1):
    """A stroke along the points, `w0` wide at their start and `w1` at their end, its ends square."""
    left, right = [], []
    for i, (x, y) in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1
        w = (w0 + (w1 - w0) * i / (len(pts) - 1)) / 2
        left.append((x - dy / L * w, y + dx / L * w))
        right.append((x + dy / L * w, y - dx / L * w))
    return poly(left + right[::-1])


def v7(bar_y=194, foot_x=234, first_over=True):
    """Light, and new: version 7's ShZh in a sans (logo/variants/shzh-sans.svg, Liberation Sans Bold), and a sans
    7 as heavy, woven through it (Wendy's sketch): the bar across the ש's arms, the stem from its end down to the
    ShZh's own foot, standing on its baseline between the Ж's left leg and its middle; over and under by turns,
    a gap of the paper where one passes the other."""
    mark = fit(source("../variants/shzh-sans.svg"), (40, 40, 760, 784))
    w = 84
    left, right, foot = 10, mark.bounds[2], mark.bounds[3]
    top = bar_y - w / 2
    # The stem as thick as the bar across its own slant: wider, measured level.
    half = w / 2 * math.hypot(right - foot_x, foot - top) / (foot - top)
    seven = union(rect(left, top, right, top + w),
                  intersect(poly([(right - 2 * half, top), (right, top), (foot_x + half, foot), (foot_x - half, foot)]),
                            rect(0, top, 800, foot)))
    def along(c):
        x0, y0, x1, y1 = c.bounds
        return (x0 + x1) / 2 if y1 < bar_y + w else 1000 + (y0 + y1) / 2
    pieces = sorted(intersect(seven, mark).contours, key=along)
    gap = 14
    for i, c in enumerate(pieces):
        zone = grow(c, 4 * gap)
        if (i % 2 == 0) == first_over:
            mark = difference(mark, intersect(grow(seven, gap), zone))
        else:
            seven = difference(seven, intersect(grow(mark, gap), zone))
    return union(mark, seven)


def v8():
    """Version 8's mark, logo/shzh-8.svg, in one ink: its letters, the 8 through them (its outline the ink, its
    inside the paper, a halo of the paper round it), and the letters again in front where its clip says."""
    src = (ROOT / "logo" / "shzh-8.svg").read_text(encoding="utf-8")
    t = math.tan(math.radians(-12))
    skew = (1, 0, t, 1, -t * 400, 0)
    letters = transformed(svg_path(re.search(r'<g id="shzh8-letters"><path d="([^"]+)"', src).group(1)), skew)
    m = re.search(r'<path id="shzh8-8" transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+) ([-\d.]+)\) '
                  r'translate\(([-\d.]+) ([-\d.]+)\)" d="([^"]+)"', src)
    tx, ty, sx, sy, ux, uy = map(float, m.groups()[:6])
    eight = transformed(transformed(svg_path(m.group(7)), (sx, 0, 0, sy, tx + sx * ux, ty + sy * uy)), skew)
    # Its strokes are drawn in the 8's own units, scaled as it is.
    halo = float(re.search(r'class="shzh8-halo" stroke-width="([\d.]+)"', src).group(1)) / 2 * abs(sx)
    ring = float(re.search(r'class="shzh8-eight" stroke-width="([\d.]+)"', src).group(1)) / 2 * abs(sx)
    front = move(svg_path(re.search(r'<clipPath id="shzh8-front"><path transform="translate\(-60 -60\)" d="([^"]+)"', src).group(1)), -60, -60)
    return union(difference(letters, grow(eight, halo)), difference(grow(eight, ring), shrink(eight, ring)),
                 intersect(letters, front))


LOGOS = {1: v1, 2: v2, 3: v3, 4: v4, 5: v5, 6: v6, 7: v7, 8: v8}


def main(only=None):
    OUT.mkdir(parents=True, exist_ok=True)
    for n, make in LOGOS.items():
        if only and n not in only:
            continue
        p = sweep(make())
        x0, y0, x1, y1 = p.bounds
        p = fit(p, (16, 16, 16 + (x1 - x0) * 768 / (y1 - y0), 784))
        x0, y0, x1, y1 = p.bounds
        w = math.ceil(x1 + x0)
        write(OUT / f"shzh-v{n}.svg",
              f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {H}">\n'
              f'<title>Version {n}</title>\n<path d="{svg_d(p)}"/>\n</svg>\n')


if __name__ == "__main__":
    main({int(a) for a in sys.argv[1:]} or None)
