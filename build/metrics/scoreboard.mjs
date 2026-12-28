// build/metrics/scoreboard.mjs — the scoreboard at the top of the history post: each version's home
// page at its lightest, as Toasterbench downloaded it (build/metrics/history.jsonl), a pie of its
// kinds of file with its area the download, all drawn to one scale. A version's lightest day is the
// lightest of the days measured while it was the newest, so the newest version's can still fall, and
// once the next begins it stays. Under each version's screenshot, what its first day downloaded.
// chart.mjs calls this; between <!--SCOREBOARD:START--> and <!--SCOREBOARD:END-->, and in each
// version's <p class="tl-meta" data-weight>.

const KINDS = ['page', 'styles', 'scripts', 'fonts', 'images', 'data'];
// How each kind is filled: the theme's two colours only.
const FILL = {
    page: 'class="tl-paper tl-st"', styles: 'class="tl-st" fill="url(#tl-cross)"', scripts: 'class="tl-st" fill="url(#tl-horiz)"',
    fonts: 'class="tl-ink"', images: 'class="tl-st" fill="url(#tl-diag)"', data: 'class="tl-st" fill="url(#tl-dots)"',
};
const DEFS = `<defs>
<pattern id="tl-dots" width="7" height="7" patternUnits="userSpaceOnUse"><rect class="tl-paper" width="7" height="7"/><circle class="tl-ink" cx="3.5" cy="3.5" r="1.4"/></pattern>
<pattern id="tl-diag" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="tl-paper" width="7" height="7"/><rect class="tl-ink" width="2.2" height="7"/></pattern>
<pattern id="tl-horiz" width="7" height="7" patternUnits="userSpaceOnUse"><rect class="tl-paper" width="7" height="7"/><rect class="tl-ink" width="7" height="2.2"/></pattern>
<pattern id="tl-cross" width="8" height="8" patternUnits="userSpaceOnUse"><rect class="tl-paper" width="8" height="8"/><rect class="tl-ink" width="8" height="1.6"/><rect class="tl-ink" width="1.6" height="8"/></pattern>
</defs>`;
// The first three logos sit a little off their pies' middles, where their letters' weight looks centred.
const NUDGE = { 1: 6, 2: 5, 3: 6 };
const R = 38, CY = 84, MIN_R = 2.5;

const n1 = (v) => Math.round(v * 10) / 10;
const kb = (v) => `${v.toLocaleString('en')} KB`;

function pie(cx, r, by) {
    const total = KINDS.reduce((s, k) => s + (by[k] || 0), 0) || 1;
    const at = (f) => `${n1(cx + r * Math.sin(f * 2 * Math.PI))} ${n1(CY - r * Math.cos(f * 2 * Math.PI))}`;
    let from = 0, out = '';
    for (const k of KINDS) {
        const part = (by[k] || 0) / total;
        if (!part) continue;
        out += part > 0.9995
            ? `<circle ${FILL[k]} cx="${cx}" cy="${CY}" r="${r}"/>`
            : `<path ${FILL[k]} d="M ${cx} ${CY} L ${at(from)} A ${r} ${r} 0 ${part > 0.5 ? 1 : 0} 1 ${at(from + part)} Z"/>`;
        from += part;
    }
    return `${out}<circle class="tl-rim" cx="${cx}" cy="${CY}" r="${r}"/>`;
}

// rows: history.jsonl's results, oldest first; versions: { sha: number }; heb: the calendar's formatter.
export function scoreboard(rows, versions, heb) {
    const starts = rows.filter((r) => versions[r.sha]).map((r) => ({ v: versions[r.sha], t: r.t, first: r })).sort((a, b) => a.t - b.t);
    for (const s of starts) {
        const next = starts.find((o) => o.t > s.t);
        const days = rows.filter((r) => r.t >= s.t && (!next || r.t < next.t) && r.m.home?.by);
        s.best = days.reduce((b, r) => (!b || r.m.home.kb < b.m.home.kb ? r : b), null);
        s.newest = !next;
    }
    const shown = starts.filter((s) => s.best);
    const most = Math.max(...shown.map((s) => s.best.m.home.kb));
    const step = shown.length > 1 ? 560 / (shown.length - 1) : 0;
    const said = (h) => KINDS.filter((k) => h.by[k]).map((k) => `${k} ${h.by[k]}`).join(', ');
    const desc = shown.map((s) => {
        const h = s.best.m.home;
        return `Version ${s.v}, ${s.newest ? 'lightest so far' : 'at its lightest'} on ${heb(s.best.t, { day: 'numeric', month: 'long', year: 'numeric' })} (${s.best.sha}): ${kb(h.kb)}, ${h.requests} requests (${said(h)}).`;
    }).join(' ');
    let body = '';
    shown.forEach((s, i) => {
        const cx = n1(40 + i * step), h = s.best.m.home;
        const r = Math.max(MIN_R, n1(R * Math.sqrt(h.kb / most)));
        body += pie(cx, r, h.by)
            + `<text class="tl-t" x="${cx}" y="172" text-anchor="middle">${heb(s.best.t, { month: 'long' })}</text>`
            + `<text class="tl-t" x="${cx}" y="188" text-anchor="middle">${heb(s.best.t, { year: 'numeric' })}</text>`
            + `<text class="tl-t" x="${cx}" y="208" text-anchor="middle">${kb(h.kb)}</text>`
            + `<text class="tl-n shzh" x="${n1(cx + (NUDGE[s.v] || 0))}" y="40" text-anchor="middle">Ш‍Ж‍${s.v}</text>`;
    });
    const legend = KINDS.map((k, i) => `<rect ${FILL[k]} x="${40 + i * 100}" y="230" width="16" height="16"/><rect class="tl-rim" x="${40 + i * 100}" y="230" width="16" height="16"/><text class="tl-t" x="${62 + i * 100}" y="243">${k}</text>`).join('');
    const svg = `<svg class="tl-fig" viewBox="0 -32 640 290" role="img" aria-labelledby="tlc-t tlc-d"><title id="tlc-t">Each version’s home page at its lightest: Toasterbench’s download, in kilobytes, drawn to one scale</title><desc id="tlc-d">${desc}</desc>${DEFS}${body}${legend}</svg>`;
    // Under each version's screenshot: its first day.
    const firsts = Object.fromEntries(starts.filter((s) => s.first.m.home?.by).map((s) => {
        const h = s.first.m.home;
        const kinds = KINDS.filter((k) => h.by[k]).sort((a, b) => h.by[b] - h.by[a]).map((k) => `${k} ${h.by[k].toLocaleString('en')}`).join(' · ');
        return [s.v, `${kb(h.kb)} · ${h.requests} requests — ${kinds}`];
    }));
    return { svg, firsts };
}

// Puts both into the post's html.
export function intoPost(html, { svg, firsts }) {
    const a = html.indexOf('<!--SCOREBOARD:START-->'), b = html.indexOf('<!--SCOREBOARD:END-->');
    if (a < 0 || b < a) throw new Error('No <!--SCOREBOARD:START--> … <!--SCOREBOARD:END--> in the history post');
    html = html.slice(0, a) + `<!--SCOREBOARD:START-->\n${svg}\n` + html.slice(b);
    return html.replace(/(<h2 id="v(\d+)">[\s\S]*?<p class="tl-meta" data-weight>)[^<]*(<\/p>)/g, (m, pre, v, post) => (firsts[v] ? pre + firsts[v] + post : m));
}
