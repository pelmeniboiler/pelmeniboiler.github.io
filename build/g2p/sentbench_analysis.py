# build/g2p/sentbench_analysis.py — where the sentence bench is decided: every contestant's words against Wendy's,
# by kind of word (in her dictionary, never written by her, Hebrew), and where the misses come from in sounds.
# Writes build/g2p/sentbench/analysis.json and the figure gg-bench-kinds in inprogress/graflect-graded.html
# (a figure only: the words around it are Wendy's). Run after grading and the chart:
#   python3 build/g2p/sentbench.py grade && python3 build/g2p/sentbench_chart.py && python3 build/g2p/sentbench_analysis.py
import collections, difflib, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..')); sys.path.insert(0, HERE)
import sentbench as sb
from slugmap import to_glyph
WHO = {'opus': 'Opus', 'sonnet': 'Sonnet', 'tohru2': 'Tohru 2', 'rules': 'The rules', 'kanna': 'Kanna', 'haiku': 'Haiku'}
HER = json.load(open(os.path.join(sb.DIR, 'wendy.json'), encoding='utf-8'))['answers']; GOT = sb.opened()
NAMES = [n for n in WHO if n in GOT]
# Her dictionary as the contestants learned it, frozen when they sealed their answers (she has corrected it since:
# frst → furst); falls back to today's.
try: DICT = json.load(open(os.path.join(sb.DIR, 'dictionary.sealed.json'), encoding='utf-8'))['words']
except FileNotFoundError: DICT, _, _ = sb.hers()

# SLUG units, as sounds (graflect.html's table), to say where two spellings differ.
IPA = {'p': 'p', 'b': 'b', 't': 't', 'd': 'd', 'k': 'k', 'g': 'ɡ', 'f': 'f', 'v': 'v', 'th': 'θ', 'dh': 'ð', 's': 's', 'z': 'z', 'š': 'ʃ', 'ž': 'ʒ',
       'h': 'h', 'm': 'm', 'n': 'n', 'ng': 'ŋ', 'l': 'l', 'r': 'ɹ', 'w': 'w', 'y': 'j', 'ī': 'iː', 'i': 'ɪ', 'u': 'ʊ', 'ü': 'u', 'e': 'ɛ', 'æ': 'æ',
       'x': 'ə', 'á': 'ɑ', 'ē': 'eɪ', 'ä': 'ɛə', 'ai': 'aɪ', 'ow': 'aʊ', 'ō': 'oʊ', 'õ': 'ɔ', 'ö': 'ɜː', '4': 'ɛəɹ', 'c': 'tʃ', 'j': 'dʒ', 'yu': 'ju',
       'wī': 'wi', 'rä': 'ɹɛə', 'yh': 'ɥi', 'kh': 'x', 'rr': 'ɾ', 'rh': 'ʁ'}
UNITS = sorted(list(IPA) + ['yü'], key=len, reverse=True)
VOW = {'ī', 'i', 'u', 'ü', 'e', 'æ', 'x', 'á', 'ē', 'ä', 'ai', 'ow', 'ō', 'õ', 'ö', '4', 'yu', 'wī'}

def tokens(slug):
    """Her words (or a contestant's) in SLUG, split as sentbench.words() splits them."""
    out = []
    for t in re.sub(r'[—–]', ' ', slug or '').split():
        bare = t.strip(sb.PUNCT.replace('-', '').replace('‹', '').replace('›', ''))
        m = sb.CENSORED.match(bare.replace('’', "'"))
        if m: out.append('G-D' + ("'s" if m.group(1) else '')); continue
        t = t.strip(sb.PUNCT)
        if t: out.append(t)
    return out

def units(t):
    out, i = [], 0
    while i < len(t):
        if t[i] == '‹': j = t.find('›', i); j = len(t) - 1 if j < 0 else j; out.append(t[i:j + 1]); i = j + 1; continue
        if t[i] == '·': i += 1; continue
        u = next((u for u in UNITS if t.startswith(u, i)), None)
        if u: out.append('yu' if u == 'yü' else u); i += len(u)
        else: out.append(t[i]); i += 1
    return out

def matched(a, b):
    """Positions in a matched by the longest common subsequence with b (the grader's alignment)."""
    n, m = len(a), len(b); dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            dp[i][j] = dp[i + 1][j + 1] + 1 if a[i] == b[j] else max(dp[i + 1][j], dp[i][j + 1])
    i = j = 0; out = []
    while i < n and j < m:
        if a[i] == b[j]: out.append((i, j)); i += 1; j += 1
        elif dp[i + 1][j] >= dp[i][j + 1]: i += 1
        else: j += 1
    return out

KINDS = ['ʊɹ or əɹ for a plain syllabic ɹ', 'a full vowel for ɪ or ə', 'another vowel', 'a vowel more or less', 'voicing (d for t, z for s)',
         'ŋɡ for ŋ', 'tʃ or dʒ for t or d', 'other consonants', 'a name left in Latin letters', 'a different word']
def kinds(h, m):
    """Where her word h and a contestant's word m differ, in sounds."""
    if '‹' in m: return {KINDS[8]}
    hu, mu = units(h), units(m); sm = difflib.SequenceMatcher(a=hu, b=mu, autojunk=False)
    if sm.ratio() < 0.45: return {KINDS[9]}
    out = set()
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == 'equal': continue
        A, B = hu[i1:i2], mu[j1:j2]; nh = hu[i2] if i2 < len(hu) else ''; nm = mu[j2] if j2 < len(mu) else ''
        if (A == ['g'] and not B and i1 and hu[i1 - 1] == 'ng') or (B == ['g'] and not A and j1 and mu[j1 - 1] == 'ng'): out.add(KINDS[5])
        elif sorted([A, B]) in ([['c'], ['t']], [['d'], ['j']]): out.add(KINDS[6])
        elif (len(A) == 1 and A[0] in VOW and not B and nh == 'r') or (len(B) == 1 and B[0] in VOW and not A and nm == 'r'): out.add(KINDS[0])
        elif len(A) == 1 and len(B) == 1 and A[0] in VOW and B[0] in VOW and (B[0] in ('i', 'x')) != (A[0] in ('i', 'x')): out.add(KINDS[1])
        elif A and B and all(x in VOW for x in A + B): out.add(KINDS[2])
        elif (A and not B and all(x in VOW for x in A)) or (B and not A and all(x in VOW for x in B)): out.add(KINDS[3])
        elif len(A) == len(B) == 1 and sorted(A + B) in (['d', 't'], ['s', 'z'], ['f', 'v'], ['g', 'k'], ['b', 'p'], ['dh', 'th'], ['ž', 'š']): out.add(KINDS[4])
        else: out.add(KINDS[7])
    return out

WORD = re.compile(r"[A-Za-zÀ-ɏ]+(?:['’-][A-Za-z]+)*|\d+")
rows = []
for i, text in sb.lines():
    if not HER.get(i): continue
    ht = tokens(HER[i]); hg = [to_glyph(t) for t in ht]
    heb = len(re.findall(r'[֐-׿]+', text.split('—')[0])) if '—' in text else 0
    en = WORD.findall(text.split('—')[-1])
    for n in NAMES:
        mt = tokens(GOT[n].get(i)); mg = [to_glyph(t) for t in mt]
        P = matched(hg, mg); hit = {a for a, _ in P}; paired = {}
        for (a0, b0), (a1, b1) in zip([(-1, -1)] + P, P + [(len(hg), len(mg))]):
            if a1 - a0 == b1 - b0:
                for x, y in zip(range(a0 + 1, a1), range(b0 + 1, b1)): paired[x] = mt[y]
        for k, t in enumerate(ht):
            if k < heb: kind = 'hebrew'
            elif len(en) != len(ht) - heb: kind = None   # her words don't line up one to one with the English here
            else:
                w = en[k - heb].lower().replace('’', "'")
                kind = 'new' if w not in DICT else 'dictionary' if to_glyph(DICT[w]) == to_glyph(t) else 'respelled'
            rows.append((n, kind, k in hit, t, paired.get(k)))

GROUPS = [('dictionary', 'Words in my dictionary, spelled as there'), ('new', 'Words I had never written'), ('hebrew', 'Hebrew')]
score = {g: {n: [sum(1 for r in rows if r[0] == n and r[1] == g and r[2]), sum(1 for r in rows if r[0] == n and r[1] == g)] for n in NAMES} for g, _ in GROUPS + [('respelled', '')]}
miss = {n: collections.Counter() for n in NAMES}
for n, kind, hit, h, m in rows:
    if hit or kind in ('hebrew', None) or not m or re.search(r'[֐-׿]', m): continue
    for k in kinds(h, m): miss[n][k] += 1
json.dump({'score': score, 'misses': {n: dict(miss[n]) for n in NAMES}}, open(os.path.join(sb.DIR, 'analysis.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

pc = lambda w, of: f'{100 * w / max(of, 1):.0f}%'
def bar(n, w, of):
    return (f'<div class="gg-row gg-row3"><span class="gg-v">{WHO[n]}</span><div><div class="gg-bar" style="width: 100%">'
            f'<span class="gg-seg gg-k-right" style="flex: {w} 1 0" title="{WHO[n]}: right, {w}"></span>'
            f'<span class="gg-seg gg-k-cmu" style="flex: {of - w} 1 0" title="{WHO[n]}: missed, {of - w}"></span></div></div><span class="gg-p">{pc(w, of)}</span></div>')
blocks = ''.join(f'<div class="gg-sub">{label} ({score[g][NAMES[0]][1]})</div>' + ''.join(bar(n, *score[g][n]) for n in NAMES) for g, label in GROUPS)
desc = ' '.join(f'{label}: ' + ', '.join(f'{WHO[n]} {pc(*score[g][n])}' for n in NAMES) + '.' for g, label in GROUPS)
fig = ('<figure class="gg-wide"><div class="gg-cap" id="gg-bench-kinds-t">Where the sentence bench is decided</div>'
       '<ul class="gg-legend"><li><span class="gg-seg gg-k-right"></span>Right</li><li><span class="gg-seg gg-k-cmu"></span>Missed</li></ul>'
       f'<div role="img" aria-labelledby="gg-bench-kinds-t" aria-describedby="gg-bench-kinds-d"><p hidden id="gg-bench-kinds-d">{desc}</p>{blocks}</div>'
       '<details class="gg-numbers"><summary>Where the misses come from, on English words</summary><div><table><thead><tr><th scope="col">Their word has…</th>'
       + ''.join(f'<th scope="col">{WHO[n]}</th>' for n in NAMES) + '</tr></thead><tbody>'
       + ''.join(f'<tr><th scope="row">{k}</th>' + ''.join(f'<td>{miss[n][k]}</td>' for n in NAMES) + '</tr>' for k in KINDS if any(miss[n][k] for n in NAMES))
       + '</tbody></table></div></details></figure>')
p = os.path.join(ROOT, 'inprogress/graflect-graded.html'); s = open(p, encoding='utf-8').read()
if 'id="gg-bench-kinds-t"' in s:
    a = s.rindex('<figure', 0, s.index('id="gg-bench-kinds-t"')); b = s.index('</figure>', a) + 9; s = s[:a] + fig + s[b:]
else:   # after the bench's own figure
    a = s.index('id="gg-bench-t"'); b = s.index('</figure>', a) + 9; s = s[:b] + '\n' + fig + s[b:]
open(p, 'w', encoding='utf-8').write(s)
for g, label in GROUPS + [('respelled', 'In my dictionary, spelled otherwise this time')]:
    print(f'{label} ({score[g][NAMES[0]][1]}): ' + ', '.join(f'{WHO[n]} {pc(*score[g][n])}' for n in NAMES))
for n in NAMES: print(WHO[n], dict(miss[n].most_common()))
