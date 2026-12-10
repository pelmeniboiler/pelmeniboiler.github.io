#!/usr/bin/env python3
"""build/font-slices.py — cut the two big fallback fonts, and the body font, into slices.

    npm run fonts        (runs this after build/fonts.py; needs fonttools + brotli)

EB Garamond (290 KB) and Fairfax HD (750 KB) are fallbacks: a page needs a
handful of their glyphs — some Cyrillic, the Graflect block — or none at all.
Declared as one file each, the browser has to download the whole font to draw
one character, and has to download it merely to find out it CAN'T draw one.

So each font is declared as several @font-face rules of the same family, each
a slice with an exact `unicode-range`. The browser picks, per page, only the
slices whose range covers a character actually on that page:

    both       latin · latin-ext-a · latin-ext-b · ipa · marks · latin-ext-add ·
               greek · cyrillic · symbols · rest
    FairfaxHD  also graflect (U+EC70–ECEF) and cjk
    FrankRuhl  (the body font, every page) latin · hebrew · rest: 74 KB whole, 48 KB for an
               English page; and FrankRuhlTray, the tray clock's eleven Hebrew characters

FrankRuhl is variable (weights 300–900), and its weight axis is most of each slice's bytes. A
page sets it in regular and bold, so its Latin, the slice every page loads, is also cut at those two
weights (STATIC): about 16 KB each against 45 KB for the whole. Every other weight (the Information
tab's 900) still comes from the variable slice, so nothing looks different. A family's faces must
share their weights, or bold Hebrew would leave FrankRuhl: so each FrankRuhl slice is declared once per
weight and per range between them, the same file where it has no cut of its own (fetched once).

Slices follow Unicode blocks, so one stray character (an IPA ɪ, a ①) costs a
few KB, not the hundred-odd its neighbours would add.

The slices (styles/fonts/slices/*.woff2) are committed; the @font-face rules
are written into styles/pelmeni2025.css between the FONT-SLICES markers.
"""
from pathlib import Path
import re
import io
import sys

try:
    from fontTools.ttLib import TTFont
    from fontTools import subset
    from fontTools.varLib import instancer
    import brotli  # noqa: F401
except ImportError:
    sys.exit("font-slices.py needs: pip install fonttools brotli")

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "styles" / "fonts"
OUT = FONTS / "slices"
CSS = ROOT / "styles" / "pelmeni2025.css"

R = lambda a, b=None: (a, a if b is None else b)
LATIN = [R(0x0000, 0x00FF), R(0x0131), R(0x0152, 0x0153), R(0x02BB, 0x02BC), R(0x02C6), R(0x02DA), R(0x02DC),
         R(0x2000, 0x206F), R(0x20AC), R(0x2122), R(0x2191), R(0x2193), R(0x2212), R(0x2215), R(0xFEFF), R(0xFFFD)]
LATIN_EXT_A = [R(0x0100, 0x017F)]
LATIN_EXT_B = [R(0x0180, 0x024F)]
IPA = [R(0x0250, 0x02FF)]                       # IPA extensions + spacing modifiers (ɪ ʃ ː …)
MARKS = [R(0x0300, 0x036F)]                     # combining diacritics
LATIN_EXT_ADD = [R(0x1E00, 0x1EFF), R(0x2C60, 0x2C7F), R(0xA720, 0xA7FF)]
GREEK = [R(0x0370, 0x03FF), R(0x1F00, 0x1FFF)]
CYRILLIC = [R(0x0400, 0x052F), R(0x1C80, 0x1C88), R(0x2DE0, 0x2DFF), R(0xA640, 0xA69F)]
SYMBOLS = [R(0x2000, 0x2BFF)]                   # arrows, enclosed numbers, shapes (what LATIN left)
CJK = [R(0x2E80, 0x9FFF), R(0xFF00, 0xFFEF)]    # kana and the kanji Fairfax has
GRAFLECT = [R(0xEC70, 0xECEF)]
HEBREW = [R(0x0590, 0x05FF), R(0xFB1D, 0xFB4F)]
# What the tray clock writes on a page in any other language: the hour's letter (א–י, יא, יב), its
# geresh, and the ח after the chalakim (scripts/zman-clock.js, zmanTime).
TRAY = [R(0x05D0, 0x05D9), R(0x05F3)]

BLOCKS = [("latin", LATIN), ("latin-ext-a", LATIN_EXT_A), ("latin-ext-b", LATIN_EXT_B), ("ipa", IPA), ("marks", MARKS),
          ("latin-ext-add", LATIN_EXT_ADD), ("greek", GREEK), ("cyrillic", CYRILLIC), ("symbols", SYMBOLS)]

# family, source, [(slice name, ranges or None for "everything left"), ...],
# gap to merge in the CSS range of "rest", layout features (None = fontTools' default set)
PLAN = [
    # Garamond keeps only the default OpenType features (kerning, ligatures,
    # marks): its small caps, swashes and the rest double each slice, and the
    # site never asks for them. Fairfax keeps everything (Graflect shaping).
    ("Garamond", "EBGaramond.ttf", BLOCKS + [("rest", None)], 0, None),
    ("FairfaxHD", "FairfaxHD.ttf", [("graflect", GRAFLECT)] + BLOCKS + [("cjk", CJK), ("rest", None)], 256, ["*"]),
    # The body font: an English page needs only its Latin, a Hebrew page both. Every layout
    # feature stays (the Hebrew points are placed by them).
    ("FrankRuhl", "FrankRuhl.ttf", [("latin", LATIN), ("hebrew", HEBREW), ("rest", None)], 0, ["*"]),
    # The tray clock's few Hebrew letters, a family of their own (#tray-clock in styles/pelmeni2025.css),
    # so an English page needn't fetch all of Hebrew to tell the time. A slice of FrankRuhl itself
    # couldn't do it: on a Hebrew page its letters would come from one file and their points from another.
    ("FrankRuhlTray", "FrankRuhl.ttf", [("tray", TRAY)], 0, ["*"]),
]


# Families whose slices are also cut at fixed weights, and which slices get the cuts (see above).
STATIC = {"FrankRuhl": ([400, 700], {"latin"})}


def weight_faces(axis, cuts):
    """The variable font's weight range → [(font-weight descriptor, cut weight or None)], each cut
    weight on its own and the ranges between them, so that every face of the family has the same ones."""
    lo, hi = axis
    out, at = [], lo
    for w in cuts:
        if at < w:
            out.append((f"{at} {w - 1}" if at < w - 1 else f"{at}", None))
        out.append((f"{w}", w))
        at = w + 1
    if at <= hi:
        out.append((f"{at} {hi}" if at < hi else f"{at}", None))
    return out


def to_ranges(cps, gap=0, keep_out=()):
    """Sorted codepoints → [(start, end)], merging runs separated by <= gap.

    A merge never swallows a codepoint in `keep_out` (another slice's
    characters): two slices claiming the same character would make the browser
    fetch both, which is the whole thing this file exists to prevent.
    """
    import bisect
    fence = sorted(keep_out)
    out = []
    for cp in sorted(cps):
        if out and cp - out[-1][1] <= gap + 1:
            i = bisect.bisect_right(fence, out[-1][1])
            if i >= len(fence) or fence[i] > cp:
                out[-1][1] = cp
                continue
        out.append([cp, cp])
    return out


def css_range(ranges):
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in ranges)


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.woff2"):
        old.unlink()
    rules = []
    print("Writing font slices:")
    for family, src, slices, gap, features in PLAN:
        cmap = set(TTFont(FONTS / src).getBestCmap())
        left = set(cmap)
        for name, ranges in slices:
            want = set(left) if ranges is None else {cp for cp in left if any(a <= cp <= b for a, b in ranges)}
            left -= want
            if not want:
                continue
            opts = subset.Options()
            opts.flavor = "woff2"
            if features:
                opts.layout_features = features
            opts.name_IDs = ["*"]          # keep the copyright/licence records
            opts.notdef_outline = True
            opts.hinting = False           # hint programs are dead weight on modern rasterisers
            font = TTFont(FONTS / src)
            sub = subset.Subsetter(options=opts)
            sub.populate(unicodes=sorted(want))
            sub.subset(font)
            font.flavor = "woff2"
            urange = css_range(to_ranges(want, gap if ranges is None else 0, cmap - want))
            face = lambda file, weight=None: (
                f"@font-face {{\n  font-family: '{family}';\n  src: url('fonts/slices/{file}') format('woff2');\n"
                + (f"  font-weight: {weight};\n" if weight else "")
                + f"  font-display: swap;\n  unicode-range: {urange};\n}}")
            if family not in STATIC:
                out = OUT / f"{Path(src).stem}-{name}.woff2"
                font.save(out)
                print(f"  {out.name:30} {out.stat().st_size / 1e3:7.1f} KB  ({len(want)} characters)")
                rules.append(face(out.name))
                continue
            # A slice of a family cut at fixed weights: the variable slice, and the cuts where this slice has them.
            cuts, cut_slices = STATIC[family]
            axis = next(a for a in font["fvar"].axes if a.axisTag == "wght")
            buf = io.BytesIO()
            font.save(buf)
            var = f"{Path(src).stem}-{name}{'-var' if name in cut_slices else ''}.woff2"
            (OUT / var).write_bytes(buf.getvalue())
            print(f"  {var:30} {(OUT / var).stat().st_size / 1e3:7.1f} KB  ({len(want)} characters)")
            for weight, cut in weight_faces((int(axis.minValue), int(axis.maxValue)), cuts):
                file = var
                if cut is not None and name in cut_slices:
                    # The regular cut keeps the slice's plain name: the pages preload it.
                    file = f"{Path(src).stem}-{name}{'' if cut == 400 else f'-{cut}'}.woff2"
                    inst = instancer.instantiateVariableFont(TTFont(io.BytesIO(buf.getvalue())), {"wght": cut})
                    inst.flavor = "woff2"
                    inst.save(OUT / file)
                    print(f"  {file:30} {(OUT / file).stat().st_size / 1e3:7.1f} KB  (weight {cut})")
                rules.append(face(file, weight))
    block = "/*FONT-SLICES:START (generated by build/font-slices.py — do not edit) */\n" + "\n".join(rules) + "\n/*FONT-SLICES:END*/"
    css = CSS.read_text(encoding="utf-8")
    if "/*FONT-SLICES:START" not in css:
        sys.exit("styles/pelmeni2025.css has no FONT-SLICES markers")
    CSS.write_text(re.sub(r"/\*FONT-SLICES:START[\s\S]*?/\*FONT-SLICES:END\*/", lambda _m: block, css), encoding="utf-8")
    print(f"  → {len(rules)} @font-face rules written to {CSS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
