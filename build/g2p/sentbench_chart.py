# build/g2p/sentbench_chart.py — the sentence bench's figure in inprogress/graflect-graded.html, rebuilt from
# build/g2p/sentbench/results.json (sentbench.py grade). Run after grading:
#   python3 build/g2p/sentbench.py grade && python3 build/g2p/sentbench_chart.py
# A figure only: the words around it are Wendy's.
import json, os
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
R = json.load(open(os.path.join(HERE, 'sentbench/results.json'), encoding='utf-8'))
P = json.load(open(os.path.join(ROOT, 'tools/sentbench-passages.json'), encoding='utf-8'))['passages']
WHO = {'opus': 'Opus', 'sonnet': 'Sonnet', 'haiku': 'Haiku', 'kanna': 'Kanna', 'tohru2': 'Tohru 2', 'rules': 'The rules'}
TITLE = {'eyre': 'Jane Eyre', 'derech': 'Tefilat HaDerech', 'eco': 'Foucault’s Pendulum', 'calvino': 'Calvino', 'nabokov': 'Nabokov', 'mishima': 'Mishima', 'trava': 'Trava u Doma'}
total = sum(len(p['lines']) for p in P)
rows = []
for r in R:
    per = r['passages']; w = sum(v[0] for v in per.values()); of = sum(v[1] for v in per.values())
    rows.append((WHO.get(r['name'], r['name']), w, of, sum(v[2] for v in per.values()), sum(v[3] for v in per.values()), per))
answered = rows[0][4] if rows else 0
done = [p['id'] for p in P if rows and p['id'] in rows[0][5]]
def bar(n, w, of, *_):
    return (f'<div class="gg-row gg-row3"><span class="gg-v">{n}</span><div><div class="gg-bar" style="width: 100%">'
            f'<span class="gg-seg gg-k-right" style="flex: {w} 1 0" title="{n}: right, {w}"></span>'
            f'<span class="gg-seg gg-k-cmu" style="flex: {of - w} 1 0" title="{n}: missed, {of - w}"></span></div></div>'
            f'<span class="gg-p">{100 * w / max(of, 1):.1f}%</span></div>')
cap = f'The sentence bench: {answered} of {total} lines I spelled blind' + (' so far' if answered < total else '')
fig = (f'<figure class="gg-wide"><div class="gg-cap" id="gg-bench-t">{cap}</div>'
       '<ul class="gg-legend"><li><span class="gg-seg gg-k-right"></span>My words, in order</li><li><span class="gg-seg gg-k-cmu"></span>Missed</li></ul>'
       '<div role="img" aria-labelledby="gg-bench-t" aria-describedby="gg-bench-d"><p hidden id="gg-bench-d">'
       + f'Of my {rows[0][2] if rows else 0} words in {answered} lines, in order: ' + '; '.join(f'{n} {100 * w / max(of, 1):.1f}%' for n, w, of, *_ in rows)
       + f'. Lines exactly right: ' + ', '.join(f'{n} {ex}' for n, _, _, ex, *_ in rows) + '.</p>'
       + ''.join(bar(*r) for r in rows) + '</div>'
       '<details class="gg-numbers"><summary>The numbers</summary><div><table><thead><tr><th scope="col">Who</th><th scope="col">Words right</th><th scope="col">Lines exact</th>'
       + ''.join(f'<th scope="col">{TITLE.get(p, p)}</th>' for p in done) + '</tr></thead><tbody>'
       + ''.join(f'<tr><th scope="row">{n}</th><td>{w} of {of}</td><td>{ex} of {ln}</td>' + ''.join(f'<td>{per[p][0]} of {per[p][1]}</td>' for p in done) + '</tr>' for n, w, of, ex, ln, per in rows)
       + '</tbody></table></div></details></figure>')
p = os.path.join(ROOT, 'inprogress/graflect-graded.html'); s = open(p, encoding='utf-8').read()
if 'id="gg-bench-t"' in s:
    a = s.rindex('<figure', 0, s.index('id="gg-bench-t"')); b = s.index('</figure>', a) + 9; s = s[:a] + fig + s[b:]
else:   # after the Tohru figure
    a = s.index('id="gg-tohru-t"'); b = s.index('</figure>', a) + 9; s = s[:b] + '\n' + fig + s[b:]
open(p, 'w', encoding='utf-8').write(s)
print(cap); print('\n'.join(f'{n}: {w}/{of} ({100 * w / max(of, 1):.1f}%), lines exact {ex}/{ln}' for n, w, of, ex, ln, _ in rows))
