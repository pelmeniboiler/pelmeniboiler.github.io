# build/flags-extra/arms/draw.py: arms drawn for this site (no one's artwork copied), for countries whose
# arms on Commons are share-alike or wouldn't download. Simple heraldic shapes, in the arms' own colours;
# build/flags.mjs turns them into the theme's two colours.
#
#   python3 build/flags-extra/arms/draw.py      writes at, nl, ru, lu, gn, ci, sn, ng, sl .svg beside it
import math, os

HERE = os.path.dirname(os.path.abspath(__file__))
GOLD, RED, BLUE, GREEN, BLACK, WHITE = '#f2c200', '#c8102e', '#1f4aa8', '#138a3e', '#111111', '#ffffff'

def f(v): return f'{v:.1f}'.rstrip('0').rstrip('.')

def pts(ps): return ' '.join(f'{f(x)},{f(y)}' for x, y in ps)

def tr(ps, dx=0, dy=0, s=1, mirror=None):
    out = []
    for x, y in ps:
        if mirror is not None: x = 2 * mirror - x
        out.append((dx + x * s, dy + y * s))
    return out

def shield(x, y, w, h, fill, stroke=BLACK, sw=3):
    """A heater shield: straight top and sides, curving to a point."""
    k = h * 0.55
    d = (f'M{f(x)} {f(y)}H{f(x + w)}V{f(y + k)}C{f(x + w)} {f(y + h * 0.85)} {f(x + w * 0.62)} {f(y + h * 0.95)} {f(x + w / 2)} {f(y + h)}'
         f'C{f(x + w * 0.38)} {f(y + h * 0.95)} {f(x)} {f(y + h * 0.85)} {f(x)} {f(y + k)}Z')
    return d, f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'

def clip(id_, d): return f'<clipPath id="{id_}"><path d="{d}"/></clipPath>'

CLIP = 'c'

def star(cx, cy, r, fill, n=5, inner=0.4, rot=0):
    ps = []
    for i in range(2 * n):
        a = math.pi * i / n - math.pi / 2 + rot
        rr = r if i % 2 == 0 else r * inner
        ps.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return f'<polygon points="{pts(ps)}" fill="{fill}"/>'

def royal_crown(cx, y, w, fill=GOLD, stroke=BLACK):
    """A closed royal crown: band, five points with pearls, arches, an orb on top."""
    h = w * 0.55
    x0 = cx - w / 2
    band = f'<rect x="{f(x0)}" y="{f(y + h * 0.72)}" width="{f(w)}" height="{f(h * 0.22)}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
    ps = [(x0, y + h * 0.72)]
    for i in range(5):
        px = x0 + w * i / 4
        ps += [(px, y + h * 0.25 if i % 2 == 0 else y + h * 0.4)]
    ps += [(x0 + w, y + h * 0.72)]
    body = f'<polygon points="{pts(ps)}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
    pearls = ''.join(f'<circle cx="{f(x0 + w * i / 4)}" cy="{f(y + h * (0.2 if i % 2 == 0 else 0.35))}" r="{f(w * 0.045)}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>' for i in range(5))
    arch = f'<path d="M{f(x0 + w * 0.08)} {f(y + h * 0.5)}Q{f(cx)} {f(y - h * 0.15)} {f(x0 + w * 0.92)} {f(y + h * 0.5)}" fill="none" stroke="{stroke}" stroke-width="2"/>'
    orb = f'<circle cx="{f(cx)}" cy="{f(y + h * 0.02)}" r="{f(w * 0.07)}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
    cross = f'<path d="M{f(cx)} {f(y - h * 0.32)}V{f(y - h * 0.06)}M{f(cx - w * 0.06)} {f(y - h * 0.2)}H{f(cx + w * 0.06)}" stroke="{stroke}" stroke-width="3"/>'
    return arch + body + band + pearls + orb + cross

def mural_crown(cx, y, w, fill=GOLD, stroke=BLACK):
    h = w * 0.45
    x0 = cx - w / 2
    ps = [(x0, y + h)]
    n = 5
    for i in range(n):
        a, b = x0 + w * i / n, x0 + w * (i + 1) / n
        ps += [(a, y), (a + (b - a) * 0.6, y), (a + (b - a) * 0.6, y + h * 0.35), (b, y + h * 0.35)]
    ps[-1] = (x0 + w, y)
    ps += [(x0 + w, y + h)]
    return f'<polygon points="{pts(ps)}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'

def wing(sx, sy, side, span, fill, stroke):
    """A displayed eagle's wing from the shoulder (sx, sy); side -1 to the left, 1 to the right. Feathers fan
    from pointing up to pointing down and out."""
    ps = [(sx, sy + span * 0.25)]
    n = 7
    for i in range(n + 1):
        a = math.radians(-75 + 95 * i / n)
        L = span * (1.0 - 0.25 * (i / n))
        tip = (sx + side * L * math.cos(a), sy + L * math.sin(a))
        ps.append(tip)
        if i < n:
            a2 = math.radians(-75 + 95 * (i + 0.5) / n)
            L2 = L * 0.82
            ps.append((sx + side * L2 * math.cos(a2), sy + L2 * math.sin(a2)))
    ps.append((sx + side * span * 0.15, sy + span * 0.45))
    return f'<polygon points="{pts(ps)}" fill="{fill}" stroke="{stroke}" stroke-width="2" stroke-linejoin="round"/>'

def eagle_head(cx, cy, r, facing, fill, beak, stroke, tongue=None):
    """A head facing left (facing=-1) or right (1): round head, hooked beak."""
    b = [(cx + facing * r * 0.7, cy - r * 0.35), (cx + facing * r * 1.9, cy + r * 0.05), (cx + facing * r * 1.55, cy + r * 0.5), (cx + facing * r * 0.75, cy + r * 0.45)]
    out = f'<polygon points="{pts(b)}" fill="{beak}" stroke="{stroke}" stroke-width="1.5"/>'
    out += f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
    out += f'<circle cx="{f(cx + facing * r * 0.35)}" cy="{f(cy - r * 0.2)}" r="{f(r * 0.17)}" fill="{WHITE}"/>'
    return out

def eagle(cx, top, size, fill, beak=GOLD, stroke=BLACK, heads=1, legs=True):
    """A displayed eagle, wings spread; one head facing the viewer's left, or two back to back."""
    s = size
    body = f'<ellipse cx="{f(cx)}" cy="{f(top + s * 0.55)}" rx="{f(s * 0.17)}" ry="{f(s * 0.3)}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
    tail = [(cx - s * 0.1, top + s * 0.78), (cx - s * 0.2, top + s * 1.02), (cx - s * 0.1, top + s * 0.97), (cx, top + s * 1.05), (cx + s * 0.1, top + s * 0.97), (cx + s * 0.2, top + s * 1.02), (cx + s * 0.1, top + s * 0.78)]
    out = f'<polygon points="{pts(tail)}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
    out += wing(cx - s * 0.12, top + s * 0.38, -1, s * 0.62, fill, stroke) + wing(cx + s * 0.12, top + s * 0.38, 1, s * 0.62, fill, stroke)
    out += body
    if legs:
        for side in (-1, 1):
            lx = cx + side * s * 0.12
            out += f'<path d="M{f(lx)} {f(top + s * 0.74)}L{f(lx + side * s * 0.08)} {f(top + s * 0.9)}" stroke="{stroke}" stroke-width="{f(s * 0.05)}" stroke-linecap="round"/>'
            for k in (-1, 0, 1):
                out += f'<path d="M{f(lx + side * s * 0.08)} {f(top + s * 0.9)}l{f(side * s * 0.05 + k * s * 0.04)} {f(s * 0.05)}" stroke="{stroke}" stroke-width="{f(s * 0.02)}" stroke-linecap="round"/>'
    if heads == 1:
        out += f'<path d="M{f(cx - s * 0.08)} {f(top + s * 0.3)}Q{f(cx - s * 0.1)} {f(top + s * 0.2)} {f(cx - s * 0.06)} {f(top + s * 0.14)}L{f(cx + s * 0.06)} {f(top + s * 0.2)}Q{f(cx + s * 0.1)} {f(top + s * 0.28)} {f(cx + s * 0.08)} {f(top + s * 0.32)}Z" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
        out += eagle_head(cx - s * 0.03, top + s * 0.13, s * 0.08, -1, fill, beak, stroke)
    else:
        for side in (-1, 1):
            nx = cx + side * s * 0.13
            out += f'<path d="M{f(cx + side * s * 0.03)} {f(top + s * 0.32)}Q{f(nx)} {f(top + s * 0.25)} {f(nx)} {f(top + s * 0.15)}L{f(nx + side * s * 0.06)} {f(top + s * 0.18)}Q{f(cx + side * s * 0.15)} {f(top + s * 0.3)} {f(cx + side * s * 0.1)} {f(top + s * 0.36)}Z" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
            out += eagle_head(nx + side * s * 0.02, top + s * 0.12, s * 0.07, side, fill, beak, stroke)
    return out

# A lion rampant, facing the viewer's left, in a 100×120 box.
LION = ('M12 23Q13 15 21 12L25 5L29 10Q37 4 45 9Q53 15 51 25Q57 31 53 41Q63 49 69 61Q73 69 72 77'
        'Q83 72 88 60Q92 50 87 41L95 35L91 44L99 42L91 50Q94 63 86 75Q81 82 76 85L76 96Q72 107 79 115L66 118Q60 110 62 99'
        'L57 93Q47 99 41 108L30 111L35 105L28 103L37 98Q45 90 48 82Q40 73 37 59L23 63L14 67L17 61L10 59L19 54L31 50L35 46'
        'L24 41L16 43L19 37L12 35L22 30L34 33L31 30Q22 32 13 29L19 26Z')
# A lion passant (walking), facing the viewer's left, in a 130×80 box.
LION_PASSANT = ('M8 22Q9 13 17 10L20 3L24 8Q33 3 41 8Q48 14 46 24Q54 22 66 24Q86 27 100 28Q112 28 116 20Q118 10 112 6'
                'L120 3L118 10L126 9L119 15Q124 26 116 35Q110 40 102 40L104 58Q101 68 108 74L96 76Q91 68 92 57L86 46'
                'Q72 50 60 47L56 60Q52 70 58 76L46 78Q42 69 45 58L44 46Q34 45 30 38L28 56Q24 66 30 74L18 76Q14 66 18 55'
                'L20 37Q14 33 12 27Q10 27 6 25Z')

def lion(x, y, s, fill, stroke=BLACK, sw=2, passant=False, mirror=False):
    d = LION_PASSANT if passant else LION
    w = 130 if passant else 100
    t = f'translate({f(x + (w * s if mirror else 0))} {f(y)}) scale({f(-s if mirror else s)} {f(s)})'
    return f'<path d="{d}" transform="{t}" fill="{fill}" stroke="{stroke}" stroke-width="{f(sw / s)}" stroke-linejoin="round"/>'

def svg(w, h, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">{body}</svg>\n'

def ribbon(cx, y, w, fill=WHITE, stroke=BLACK):
    h = w * 0.12
    x0 = cx - w / 2
    d = (f'M{f(x0)} {f(y)}Q{f(cx)} {f(y + h * 1.6)} {f(x0 + w)} {f(y)}L{f(x0 + w + h)} {f(y + h * 1.4)}L{f(x0 + w - h * 0.2)} {f(y + h * 1.3)}'
         f'Q{f(cx)} {f(y + h * 2.9)} {f(x0 + h * 0.2)} {f(y + h * 1.3)}L{f(x0 - h)} {f(y + h * 1.4)}Z')
    return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'

def palm_branch(x, y, h, side, fill=GREEN, stroke=BLACK):
    out = f'<path d="M{f(x)} {f(y)}Q{f(x + side * h * 0.25)} {f(y - h * 0.5)} {f(x + side * h * 0.05)} {f(y - h)}" fill="none" stroke="{stroke}" stroke-width="2.5"/>'
    for i in range(1, 9):
        t = i / 9
        px = x + side * h * (0.25 * 2 * t * (1 - t) * 2 + 0.05 * t * t)
        py = y - h * t
        out += f'<ellipse cx="{f(px - side * h * 0.07)}" cy="{f(py)}" rx="{f(h * 0.07)}" ry="{f(h * 0.025)}" transform="rotate({f(side * 35)} {f(px)} {f(py)})" fill="{fill}" stroke="{stroke}" stroke-width="1"/>'
        out += f'<ellipse cx="{f(px + side * h * 0.07)}" cy="{f(py)}" rx="{f(h * 0.07)}" ry="{f(h * 0.025)}" transform="rotate({f(-side * 35)} {f(px)} {f(py)})" fill="{fill}" stroke="{stroke}" stroke-width="1"/>'
    return out

def torch(x, y, h, stroke=BLACK):
    w = h * 0.18
    out = f'<path d="M{f(x - w / 2)} {f(y + h * 0.35)}L{f(x - w * 0.25)} {f(y + h)}H{f(x + w * 0.25)}L{f(x + w / 2)} {f(y + h * 0.35)}Z" fill="{BLACK}"/>'
    out += f'<path d="M{f(x - w * 0.7)} {f(y + h * 0.35)}Q{f(x - w)} {f(y + h * 0.1)} {f(x)} {f(y)}Q{f(x + w)} {f(y + h * 0.15)} {f(x + w * 0.7)} {f(y + h * 0.35)}Z" fill="{RED}" stroke="{stroke}" stroke-width="1"/>'
    return out

def write(name, s):
    open(os.path.join(HERE, f'{name}.svg'), 'w').write(s.replace('id="c"', f'id="{name}-c"').replace('url(#c)', f'url(#{name}-c)'))

# Austria: the federal eagle, black, with a mural crown, the red-white-red shield on its breast, a sickle and
# a hammer in its claws, and broken chains.
def austria():
    b = eagle(150, 60, 200, BLACK, GOLD)
    b += mural_crown(144, 50, 40)
    sd, sh = shield(130, 142, 40, 50, RED)
    b += sh + f'<rect x="130" y="158" width="40" height="16" fill="{WHITE}"/>' + f'<path d="{sd}" fill="none" stroke="{BLACK}" stroke-width="2"/>'
    b += f'<path d="M110 244q-30 4-30-24" fill="none" stroke="{GOLD}" stroke-width="7" stroke-linecap="round"/><path d="M108 244l8 14" stroke="{BLACK}" stroke-width="6"/>'
    b += f'<path d="M190 244l20-4" stroke="{BLACK}" stroke-width="6" stroke-linecap="round"/><rect x="206" y="228" width="12" height="22" rx="2" fill="{GOLD}" stroke="{BLACK}" stroke-width="2"/>'
    for side in (-1, 1):
        x = 150 + side * 40
        b += f'<ellipse cx="{x}" cy="262" rx="7" ry="4.5" fill="none" stroke="{GOLD}" stroke-width="3"/><ellipse cx="{x + side * 11}" cy="268" rx="4.5" ry="7" fill="none" stroke="{GOLD}" stroke-width="3"/>'
    write('at', svg(300, 285, b))

# The Netherlands: a crowned shield, blue with gold billets and a crowned gold lion holding a sword and arrows.
def netherlands():
    sd, sh = shield(40, 70, 160, 190, BLUE)
    b = clip(CLIP, sd) + sh + f'<g clip-path="url(#{CLIP})">'
    for i, (x, y) in enumerate([(55, 85), (85, 82), (150, 82), (178, 88), (52, 140), (180, 150), (60, 200), (175, 205), (95, 235), (140, 238), (120, 90)]):
        b += f'<rect x="{x}" y="{y}" width="11" height="18" fill="{GOLD}" stroke="{BLACK}" stroke-width="1"/>'
    b += '</g>'
    b += f'<path d="M78 120L58 88" stroke="{BLACK}" stroke-width="5"/><path d="M58 88l-4-9 9 4z" fill="{WHITE}" stroke="{BLACK}"/>'
    b += lion(66, 102, 1.25, GOLD) + royal_crown(110, 92, 22)
    b += f'<path d="M88 205l-18 18M92 208l-14 22M96 210l-8 24" stroke="{BLACK}" stroke-width="2.5"/>'
    b += royal_crown(120, 18, 92)
    write('nl', svg(240, 270, b))

# Russia: a red shield with a gold double-headed eagle, three crowns, a small red shield on its breast.
def russia():
    sd, sh = shield(20, 20, 260, 300, RED)
    b = sh + eagle(150, 92, 170, GOLD, GOLD, heads=2)
    for x, y, w in ((122, 86, 28), (178, 86, 28), (150, 52, 40)):
        b += royal_crown(x, y, w)
    sd2, sh2 = shield(135, 165, 30, 38, RED)
    b += sh2 + f'<path d="M142 192l7-15 7 10 5-5" fill="none" stroke="{WHITE}" stroke-width="3"/>'
    b += f'<line x1="110" y1="250" x2="90" y2="212" stroke="{BLACK}" stroke-width="4"/><circle cx="196" cy="252" r="9" fill="{GOLD}" stroke="{BLACK}" stroke-width="2"/>'
    write('ru', svg(300, 340, b))

# Luxembourg: barry of ten white and blue, a red lion rampant crowned gold, a royal crown above.
def luxembourg():
    sd, sh = shield(40, 70, 160, 190, WHITE)
    b = clip(CLIP, sd) + sh + f'<g clip-path="url(#{CLIP})">'
    for i in range(10):
        if i % 2: b += f'<rect x="40" y="{70 + 19 * i}" width="160" height="19" fill="{BLUE}"/>'
    b += '</g>' + f'<path d="{sd}" fill="none" stroke="{BLACK}" stroke-width="3"/>'
    b += lion(66, 100, 1.3, RED)
    b += royal_crown(110, 90, 24)
    b += royal_crown(120, 18, 92)
    write('lu', svg(240, 270, b))

# Guinea: a white dove with an olive branch over a gold shield, a ribbon below.
def guinea():
    sd, sh = shield(50, 40, 160, 180, GOLD)
    b = sh
    dove = ('M70 140Q90 120 120 128Q135 100 165 92Q150 110 152 124Q175 118 196 104Q186 134 160 146Q150 160 128 160'
            'Q110 168 96 158Q80 160 66 152Q74 148 70 140Z')
    b += f'<path d="{dove}" fill="{WHITE}" stroke="{BLACK}" stroke-width="3" stroke-linejoin="round"/><circle cx="84" cy="141" r="3" fill="{BLACK}"/>'
    b += f'<path d="M70 146L54 152L68 152Z" fill="{GOLD}" stroke="{BLACK}" stroke-width="2"/>'
    b += f'<path d="M58 150Q48 168 56 186" fill="none" stroke="{GREEN}" stroke-width="3"/>'
    for i, (x, y, r) in enumerate([(52, 162, 30), (60, 172, -30), (50, 176, 30), (58, 184, -30)]):
        b += f'<ellipse cx="{x}" cy="{y}" rx="8" ry="3.5" transform="rotate({r} {x} {y})" fill="{GREEN}" stroke="{BLACK}" stroke-width="1"/>'
    b += ribbon(130, 232, 200)
    write('gn', svg(260, 280, b))

# Côte d'Ivoire: a green shield with a white elephant's head, a rising sun above, two palms beside, a ribbon.
def cote_divoire():
    b = ''
    for i in range(11):
        a = math.radians(200 + 140 * i / 10)
        b += f'<path d="M150 70L{f(150 + 60 * math.cos(a))} {f(70 + 60 * math.sin(a))}" stroke="{GOLD}" stroke-width="6"/>'
    b += f'<path d="M118 70A32 32 0 0 1 182 70Z" fill="{GOLD}" stroke="{BLACK}" stroke-width="2"/>'
    for side in (-1, 1):
        x = 150 + side * 100
        b += f'<path d="M{x} 270Q{x + side * 4} 180 {x - side * 2} 110" fill="none" stroke="{BLACK}" stroke-width="7"/>'
        for k in range(6):
            a = math.radians(-160 + 140 * k / 5)
            b += f'<path d="M{x - side * 2} 110q{f(30 * math.cos(a))} {f(20 * math.sin(a) - 10)} {f(48 * math.cos(a))} {f(30 * math.sin(a) + 10)}" fill="none" stroke="{GREEN}" stroke-width="7" stroke-linecap="round"/>'
    sd, sh = shield(90, 80, 120, 150, GREEN)
    b += sh
    head = ('M150 112Q172 112 176 130Q200 118 204 148Q206 178 182 176Q172 176 166 168Q162 186 164 206Q162 220 154 218'
            'Q156 200 148 186Q138 200 140 214Q132 214 132 196Q134 180 136 168Q128 176 118 176Q94 178 96 148Q100 118 124 130Q128 112 150 112Z')
    b += f'<path d="{head}" fill="{WHITE}" stroke="{BLACK}" stroke-width="2.5" stroke-linejoin="round"/>'
    b += f'<path d="M137 170q-12 10-14 22M163 170q12 10 14 22" fill="none" stroke="{WHITE}" stroke-width="6"/><circle cx="140" cy="146" r="3" fill="{BLACK}"/><circle cx="160" cy="146" r="3" fill="{BLACK}"/>'
    b += ribbon(150, 240, 200)
    write('ci', svg(300, 290, b))

# Senegal: a green star above a shield, per pale red with a gold lion and gold with a green baobab over a
# wavy green fess; palm branches around, a ribbon below.
def senegal():
    b = star(150, 40, 24, GREEN)
    b += palm_branch(86, 250, 190, -1) + palm_branch(214, 250, 190, 1)
    sd, sh = shield(90, 75, 120, 160, GOLD)
    b += clip(CLIP, sd) + sh + f'<g clip-path="url(#{CLIP})"><rect x="90" y="75" width="60" height="160" fill="{RED}"/>'
    b += f'<path d="M150 190q8-6 15 0t15 0 15 0 15 0V202q-8 6-15 0t-15 0-15 0-15 0Z" fill="{GREEN}"/></g>'
    b += f'<path d="{sd}" fill="none" stroke="{BLACK}" stroke-width="3"/><line x1="150" y1="75" x2="150" y2="232" stroke="{BLACK}" stroke-width="2"/>'
    b += lion(94, 112, 0.56, GOLD)
    b += f'<path d="M176 186V150q-12-2-14-14 4-14 16-12 4-12 14-6 10-2 12 10 8 8 0 16-6 6-14 4V186Z" fill="{GREEN}" stroke="{BLACK}" stroke-width="2"/>'
    b += ribbon(150, 250, 180)
    write('sn', svg(300, 300, b))

# Nigeria: a black shield with a white wavy pall, a red eagle above on a wreath, two white horses beside.
def nigeria():
    b = f'<ellipse cx="150" cy="78" rx="44" ry="8" fill="{GREEN}" stroke="{BLACK}" stroke-width="2"/>'
    b += eagle(150, -2, 92, RED, RED, legs=False)
    sd, sh = shield(95, 90, 110, 140, BLACK)
    b += clip(CLIP, sd) + sh + f'<g clip-path="url(#{CLIP})">'
    b += f'<path d="M100 92q12 18 30 30t20 34q2-18 20-34t30-30M150 156q-8 20 0 40t0 40" fill="none" stroke="{WHITE}" stroke-width="12"/></g>'
    horse = ('M10 40Q4 20 18 10L22 2L26 9Q36 8 42 16Q48 28 52 40Q60 46 62 60L58 100L50 100L52 66Q44 70 36 68L34 100L26 100'
             'L28 64Q22 56 26 44Q20 44 14 46Z')
    b += f'<path d="{horse}" transform="translate(38 112) scale(0.95)" fill="{WHITE}" stroke="{BLACK}" stroke-width="2.5" stroke-linejoin="round"/>'
    b += f'<path d="{horse}" transform="translate(262 112) scale(-0.95 0.95)" fill="{WHITE}" stroke="{BLACK}" stroke-width="2.5" stroke-linejoin="round"/>'
    b += f'<path d="M60 236Q150 256 240 236" fill="none" stroke="{GREEN}" stroke-width="10"/>'
    for x in (80, 120, 180, 220):
        b += f'<circle cx="{x}" cy="{240 if x in (80, 220) else 246}" r="7" fill="{RED}" stroke="{BLACK}" stroke-width="1.5"/>'
    b += ribbon(150, 254, 170)
    write('ng', svg(300, 316, f'<g transform="translate(0 26)">{b}</g>'))

# Sierra Leone: a white chief, zigzagged below, with three torches; green with a gold lion passant; wavy white
# and blue below; gold lions either side.
def sierra_leone():
    b = lion(4, 120, 0.62, GOLD, passant=False) + lion(296 - 62, 120, 0.62, GOLD, passant=False, mirror=True)
    sd, sh = shield(80, 40, 140, 190, GREEN)
    b += clip(CLIP, sd) + sh + f'<g clip-path="url(#{CLIP})">'
    zig = [(80, 40), (220, 40), (220, 95)] + [(220 - 14 * i, 95 if i % 2 == 0 else 108) for i in range(11)] + [(80, 95)]
    b += f'<polygon points="{pts(zig)}" fill="{WHITE}" stroke="{BLACK}" stroke-width="1.5"/>'
    for i in range(4):
        y = 168 + 16 * i
        b += f'<path d="M78 {y}q12-7 23 0t23 0 23 0 23 0 23 0 23 0 23 0V{y + 8}q-12 7-23 0t-23 0-23 0-23 0-23 0-23 0-23 0Z" fill="{WHITE if i % 2 == 0 else BLUE}"/>'
    b += '</g>' + f'<path d="{sd}" fill="none" stroke="{BLACK}" stroke-width="3"/>'
    for x in (112, 150, 188): b += torch(x, 48, 42)
    b += lion(102, 112, 0.74, GOLD, passant=True)
    b += ribbon(150, 238, 220)
    write('sl', svg(300, 290, b))

for fn in (austria, netherlands, russia, luxembourg, guinea, cote_divoire, senegal, nigeria, sierra_leone): fn()
