# build/claudefont.py — CLAUDE (Cute Little Avatars, Unicode, Dichromatic Emoticons): the Claude sun Theia Vogel drew
# (build/claude/sun.png, CC0; traced into build/claude/sun.json), wearing any of Symbola's faces.
#
#   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/claudefont.mjs   (runs this twice: `faces`, then `build`)
#   → styles/fonts/CLAUDE.otf and .woff2, and CLAUDE.json (its faces, for the emoji viewer); its licence,
#     styles/fonts/CLAUDE-LICENSE.txt, is kept by hand
#
# Typed as a ZWJ sequence that reads right without the font too: 🌞 (sun with face), a zero-width joiner, a face.
#   🌞 ZWJ 😭  → the sun wearing Symbola's 😭 (each face Symbola 9 has)
#   🌞 ZWJ ☺   → the sun as she drew it, ^ω^        🌞 ZWJ ☀ → the sun with no face
# ✻ works as the base too (✻ ZWJ 😭), but a browser draws ✻ and an emoji face in separate runs, so only the build
# (which shapes with fontkit) and the text-style tails (✻ ZWJ ☺, ☀, ☹) join that way; 🌞 joins everywhere. A
# variation selector after the face (☺️) makes Chrome split it off, so the face goes bare.
# A face is Symbola's glyph set on the sun so that its ring lies on the sun's ring (the edge of the disc): what's
# inside the ring is in the disc, the ring itself is the sun's, and what's outside it (a halo, plumes, a tongue, a
# thermometer, an antenna) lies on the sun, white with a black outline (cut out of the sun with a little gap round
# it). The robot's head isn't a ring: it goes whole in the disc, its antenna out on the sun. build/claudefont.mjs
# draws each so in the browser and traces it. One colour: the ink is the sun and the face, the paper the disc and
# the gaps, so it follows the text colour like any letter.
import json, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.areaPen import AreaPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

ROOT = Path(__file__).resolve().parent.parent
SUN = json.loads((ROOT / 'build' / 'claude' / 'sun.json').read_text())
SYM = TTFont(ROOT / 'styles' / 'fonts' / 'Symbola.ttf')
SYM_GS, SYM_CMAP, SYM_UPM = SYM.getGlyphSet(), SYM.getBestCmap(), SYM['head'].unitsPerEm

UPM, FH, BOTTOM, SIDE = 1000, 940, -170, 30      # the sun's height, its foot below the baseline, room either side
STAR, ZWJ, SUNCP, SMILE, VS16, SUNFACE = 0x273B, 0x200D, 0x2600, 0x263A, 0xFE0F, 0x1F31E
# Faces: the smileys, not the hands, people or cats (their heads aren't a ring round a face).
FACES = [cp for cp in [*range(0x1F600, 0x1F638), *range(0x1F641, 0x1F645), 0x2639, *range(0x1F910, 0x1F918),
                       *range(0x1F920, 0x1F926), *range(0x1F927, 0x1F930)] if cp in SYM_CMAP]

def contours(cp):
    rp = DecomposingRecordingPen(SYM_GS); SYM_GS[SYM_CMAP[cp]].draw(rp)
    out, cur = [], []
    for op, args in rp.value:
        cur.append((op, args))
        if op in ('closePath', 'endPath'): out.append(cur); cur = []
    return out

def play(c, pen):
    for op, args in c: getattr(pen, op)(*args)

def measure(c):
    bp, ap = BoundsPen(None), AreaPen(); play(c, bp); play(c, ap); return bp.bounds, ap.value

def geometry(cp):
    """Where a face is, for build/claudefont.mjs to set it on the sun. Most of Symbola's faces are a ring: its inside
    edge is the largest round hole (a halo, horns, plumes or hands joined to the outside of the ring don't change it),
    its outside edge the round outline around that (the narrower way across, so what's joined on doesn't count).
    Where features touch the ring from inside and no round hole is left, Symbola's usual face circle (all its smileys
    share it). A face that isn't round (the robot's head) is its largest outline's box."""
    cs = contours(cp); inf = [measure(c) for c in cs]
    gx0, gy0 = min(f[0][0] for f in inf), min(f[0][1] for f in inf)
    gx1, gy1 = max(f[0][2] for f in inf), max(f[0][3] for f in inf)
    size = max(gx1 - gx0, gy1 - gy0) / 2
    big = max(range(len(cs)), key=lambda i: abs(inf[i][1])); ink = inf[big][1] > 0
    best = None
    for i, ((a, b, c, d), ar) in enumerate(inf):
        if (ar > 0) == ink: continue
        w, h = (c - a) / 2, (d - b) / 2
        if abs(w - h) > 0.1 * max(w, h) or max(w, h) < 0.5 * size: continue
        if not best or w > best[2]: best = ((a + c) / 2, (b + d) / 2, max(w, h), (a, b, c, d))
    if best:
        cx, cy, rin, (a, b, c, d) = best
        around = [min(f[0][2] - f[0][0], f[0][3] - f[0][1]) / 2 for f in inf if (f[1] > 0) == ink and f[0][0] < a and f[0][1] < b and f[0][2] > c and f[0][3] > d]
        rout = min(around) if around else rin * RING
        return {'ring': [cx, cy, rin, max(rin * 1.02, min(rout, rin * 1.3))]}
    cx, cy, r = USUAL
    if gx0 <= cx - r and gx1 >= cx + r and gy0 <= cy - r and gy1 >= cy + r: return {'ring': [cx, cy, r, r * RING]}
    return {'box': list(inf[big][0])}
USUAL, RING = (938.0, 582.0, 756.0), 1.1   # Symbola's usual face circle (inside edge), and its outside edge to inside

def glyph_d(cp):
    sp = SVGPathPen(None); SYM_GS[SYM_CMAP[cp]].draw(sp); return sp.getCommands()

# The sun, from its tracing (pixels, y down) to font units (y up).
s = FH / SUN['h']; WIDTH = round(SUN['w'] * s) + 2 * SIDE
pt = lambda x, y: (SIDE + round(x * s), BOTTOM + FH - round(y * s))
d0, d1 = SUN['disc'][:2], SUN['disc'][2:]
DISC = ((pt(*d0)[0] + pt(*d1)[0]) / 2, (pt(*d0)[1] + pt(*d1)[1]) / 2, (d1[0] - d0[0]) * s / 2)

def draw_loops(pen, loops):
    for loop in loops:   # [[x, y], …]: build/trace.mjs's, its corners already on the font's grid
        pts = [pt(x, y) for x, y in loop]
        pts = [p for i, p in enumerate(pts) if p != pts[i - 1]]
        if len(pts) < 3: continue
        pen.moveTo(pts[0])
        for p in pts[1:]: pen.lineTo(p)
        pen.closePath()

TRACED = {}   # cp → loops of the whole glyph, the sun with that face on it, in the sun's own pixels (build/claudefont.mjs)
def draw_face(pen, cp):
    draw_loops(pen, TRACED[str(cp)]['loops'])

def draw_symbola(pen, cp):   # Symbola's own glyph, at this font's size
    k = UPM / SYM_UPM
    SYM_GS[SYM_CMAP[cp]].draw(ReverseContourPen(TransformPen(pen, (k, 0, 0, k, 0, 0))))
sym_width = lambda cp: round(SYM['hmtx'][SYM_CMAP[cp]][0] * UPM / SYM_UPM)

GLYPHS = {}   # name → (width, draw)
GLYPHS['.notdef'] = (500, lambda p: None); GLYPHS['space'] = (300, lambda p: None)
GLYPHS['zwj'] = (0, lambda p: None); GLYPHS['vs16'] = (0, lambda p: None)
for cp in [STAR, SUNFACE, SUNCP, SMILE, *FACES]: GLYPHS[f'u{cp:04X}'] = (sym_width(cp), lambda p, cp=cp: draw_symbola(p, cp))
# The sun alone and with her ^ω^: traced as the faces are (build/claudefont.mjs), so all share one outline.
GLYPHS['claude'] = (WIDTH, lambda p: draw_loops(p, TRACED['claude']['loops']))
GLYPHS['claude.smile'] = (WIDTH, lambda p: draw_loops(p, TRACED['claude.smile']['loops']))
for cp in FACES: GLYPHS[f'claude.u{cp:04X}'] = (WIDTH, lambda p, cp=cp: draw_face(p, cp))

def preview():
    names = ['claude', 'claude.smile', *[f'claude.u{cp:04X}' for cp in FACES]]
    cols, cw = 12, 1100
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {cols * cw} {((len(names) + cols - 1) // cols) * cw}">']
    for i, n in enumerate(names):
        sp = SVGPathPen(None); GLYPHS[n][1](TransformPen(sp, (1, 0, 0, -1, (i % cols) * cw + 30, (i // cols) * cw + 900)))
        out.append(f'<path d="{sp.getCommands()}"/>')
    print(''.join(out) + '</svg>')

MODE = sys.argv[1] if len(sys.argv) > 1 else ''
if MODE == 'faces':   # for build/claudefont.mjs: each face's outline (font units, y up) and its circle
    print(json.dumps({cp: {'d': glyph_d(cp), **geometry(cp)} for cp in FACES})); sys.exit()
if MODE not in ('build', 'preview'): sys.exit(__name__ == '__main__' and 'usage: node build/claudefont.mjs')
TRACED.update(json.loads(Path(sys.argv[2]).read_text()))
if MODE == 'preview':
    preview(); sys.exit()

order, charstrings, metrics = list(GLYPHS), {}, {}
for name, (w, draw) in GLYPHS.items():
    pen = T2CharStringPen(w, None); draw(pen); charstrings[name] = pen.getCharString(); metrics[name] = (w, 0)
cmap = {0x20: 'space', ZWJ: 'zwj', VS16: 'vs16', **{cp: f'u{cp:04X}' for cp in [STAR, SUNFACE, SUNCP, SMILE, *FACES]}}
# Every base (✻, ✻ with VS16, 🌞), then a joiner, then ☀ (no face), ☺ (hers) or a face, each with or without VS16.
BASES = [[f'u{STAR:04X}'], [f'u{STAR:04X}', 'vs16'], [f'u{SUNFACE:04X}'], [f'u{SUNFACE:04X}', 'vs16']]
TAILS = [(SUNCP, 'claude'), (SMILE, 'claude.smile'), *[(cp, f'claude.u{cp:04X}') for cp in FACES]]
rules = []
for base in BASES:
    for cp, g in TAILS:
        rules += [f"    sub {' '.join(base)} zwj u{cp:04X} vs16 by {g};", f"    sub {' '.join(base)} zwj u{cp:04X} by {g};"]
fea = 'languagesystem DFLT dflt;\nlanguagesystem latn dflt;\nfeature ccmp {\n' + '\n'.join(rules) + '\n} ccmp;\n'

fb = FontBuilder(UPM, isTTF=False)
fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap)
fb.setupCFF('CLAUDE-Regular', {'FullName': 'CLAUDE'}, charstrings, {})
fb.setupHorizontalMetrics(metrics); fb.setupHorizontalHeader(ascent=900, descent=-250)
fb.setupNameTable({
    'familyName': 'CLAUDE', 'styleName': 'Regular', 'uniqueFontIdentifier': 'CLAUDE-Regular-1.0', 'fullName': 'CLAUDE',
    'psName': 'CLAUDE-Regular', 'version': 'Version 1.000',
    'copyright': 'Copyright 2026 Wendy (pelmeniboiler.github.io). Made by Claude, with Wendy. The sun drawn by Theia Vogel; the faces from Symbola, by George Douros.',
    'description': 'Cute Little Avatars, Unicode, Dichromatic Emoticons: the Claude sun wearing any face. Type 🌞, a zero-width joiner, then a face emoji.',
    'licenseDescription': 'CC0 1.0. Credits in CLAUDE-LICENSE.txt.', 'licenseInfoURL': 'https://creativecommons.org/publicdomain/zero/1.0/',
})
fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, sTypoLineGap=0, usWinAscent=900, usWinDescent=250, achVendID='PLMN', fsType=0)
fb.setupPost()
addOpenTypeFeaturesFromString(fb.font, fea)
out = ROOT / 'styles' / 'fonts' / 'CLAUDE.otf'
fb.font.save(out)
w = TTFont(out); w.flavor = 'woff2'; w.save(out.with_suffix('.woff2'))
# The faces it has, for the emoji viewer.
out.with_suffix('.json').write_text(json.dumps({'faces': FACES}) + '\n')
print(f"{len(FACES)} faces → {out.name} ({out.stat().st_size // 1024} KB), CLAUDE.woff2 ({out.with_suffix('.woff2').stat().st_size // 1024} KB)")
