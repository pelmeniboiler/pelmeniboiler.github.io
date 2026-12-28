// build/metrics/scoreboard.mjs — the scoreboard at the top of the history post: each version's home
// page at its lightest, as Toasterbench downloaded it (build/metrics/history.jsonl), a pie of its
// kinds of file with its area the download, all drawn to one scale. A version's lightest day is the
// lightest of the days measured while it was the newest, so the newest version's can still fall, and
// once the next begins it stays. A click on a version (or Enter on it) rings its pie and opens its
// kinds of file as one bar under the pies (scripts/metrics-chart.js shows and hides them; they're drawn here). Under each
// version's screenshot, what its first day downloaded.
// chart.mjs calls this; between <!--SCOREBOARD:START--> and <!--SCOREBOARD:END-->, and in each
// version's <p class="tl-meta" data-weight>.

const KINDS = ['page', 'styles', 'scripts', 'fonts', 'images', 'data'];
// How each kind is filled: the theme's two colours only.
const FILL = {
    page: 'class="tl-paper tl-st"', styles: 'class="tl-st" fill="url(#tl-cross)"', scripts: 'class="tl-st" fill="url(#tl-horiz)"',
    fonts: 'class="tl-ink"', images: 'class="tl-st" fill="url(#tl-diag)"', data: 'class="tl-st" fill="url(#tl-dots)"',
};
// The fills' patterns, and each again in the other colour, for a pressed version, which inverts as the site's buttons do.
const PATTERN = {
    dots: (id, ground, ink) => `<pattern id="tl-dots${id}" width="7" height="7" patternUnits="userSpaceOnUse"><rect class="${ground}" width="7" height="7"/><circle class="${ink}" cx="3.5" cy="3.5" r="1.4"/></pattern>`,
    diag: (id, ground, ink) => `<pattern id="tl-diag${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="${ground}" width="7" height="7"/><rect class="${ink}" width="2.2" height="7"/></pattern>`,
    horiz: (id, ground, ink) => `<pattern id="tl-horiz${id}" width="7" height="7" patternUnits="userSpaceOnUse"><rect class="${ground}" width="7" height="7"/><rect class="${ink}" width="7" height="2.2"/></pattern>`,
    cross: (id, ground, ink) => `<pattern id="tl-cross${id}" width="8" height="8" patternUnits="userSpaceOnUse"><rect class="${ground}" width="8" height="8"/><rect class="${ink}" width="8" height="1.6"/><rect class="${ink}" width="1.6" height="8"/></pattern>`,
};
const DEFS = `<defs>
${['dots', 'diag', 'horiz', 'cross'].map((n) => PATTERN[n]('', 'tl-paper', 'tl-ink') + PATTERN[n]('-inv', 'tl-ink', 'tl-paper')).join('\n')}
</defs>`;
// The first three logos sit a little off their pies' middles, where their letters' weight looks centred.
const NUDGE = { 1: 6, 2: 5, 3: 6 };
const R = 38, CY = 84, MIN_R = 2.5;

const n1 = (v) => Math.round(v * 10) / 10;
const kb = (v) => `${v.toLocaleString('en')} KB`;
const share = (f) => (f < 0.005 ? '&lt;1%' : `${Math.round(100 * f)}%`);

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
    let body = '', bars = '';
    shown.forEach((s, i) => {
        const cx = n1(40 + i * step), h = s.best.m.home;
        const r = Math.max(MIN_R, n1(R * Math.sqrt(h.kb / most)));
        const when = heb(s.best.t, { day: 'numeric', month: 'long', year: 'numeric' });
        const name = `Version ${s.v}, ${s.newest ? 'lightest so far' : 'at its lightest'}`;
        // The whole column is what's pressed, so even a pie a few pixels across is easy to hit.
        body += `<g class="tl-pie" role="button" tabindex="0" aria-expanded="false" aria-controls="tl-bars-${s.v}" aria-label="${name}: ${kb(h.kb)}. Show its kinds of file"><rect class="tl-hit" x="${n1(cx - step / 2)}" y="-32" width="${n1(step)}" height="250"/>`
            + `<circle class="tl-sel" cx="${cx}" cy="${CY}" r="${n1(r + 5)}"/>` + pie(cx, r, h.by)
            + `<text class="tl-t" x="${cx}" y="172" text-anchor="middle">${heb(s.best.t, { month: 'long' })}</text>`
            + `<text class="tl-t" x="${cx}" y="188" text-anchor="middle">${heb(s.best.t, { year: 'numeric' })}</text>`
            + `<text class="tl-t" x="${cx}" y="208" text-anchor="middle">${kb(h.kb)}</text>`
            + `<text class="tl-n shzh" x="${n1(cx + (NUDGE[s.v] || 0))}" y="40" text-anchor="middle">Ш‍Ж‍${s.v}</text></g>`;
        bars += barsOf(s.v, `${name}: ${kb(h.kb)}, ${h.requests} requests, ${when} · ${s.best.sha}`, h);
    });
    const legend = KINDS.map((k, i) => `<rect ${FILL[k]} x="${40 + i * 100}" y="230" width="16" height="16"/><rect class="tl-rim" x="${40 + i * 100}" y="230" width="16" height="16"/><text class="tl-t" x="${62 + i * 100}" y="243">${k}</text>`).join('');
    const svg = `<svg class="tl-fig tl-board" viewBox="0 -32 640 290" role="group" aria-labelledby="tlc-t tlc-d"><title id="tlc-t">Each version’s home page at its lightest: Toasterbench’s download, in kilobytes, drawn to one scale</title><desc id="tlc-d">${desc}</desc>${DEFS}${body}${legend}</svg>`;
    // Under each version's screenshot: its first day.
    const firsts = Object.fromEntries(starts.filter((s) => s.first.m.home?.by).map((s) => {
        const h = s.first.m.home;
        const kinds = KINDS.filter((k) => h.by[k]).sort((a, b) => h.by[b] - h.by[a]).map((k) => `${k} ${h.by[k].toLocaleString('en')}`).join(' · ');
        return [s.v, `${kb(h.kb)} · ${h.requests} requests — ${kinds}`];
    }));
    return { svg: `${svg}\n<div class="tl-bars-box" data-zine="drop">${bars}</div>`, firsts };
}

// One version's kinds of file: one bar the pies' width, cut in the pie's order and fills, each part's
// kilobytes and share under it on a leader. Nothing the pies already say (the version, its total, the
// kinds' names) is said again, except to a screen reader.
function barsOf(v, head, h) {
    const kinds = KINDS.filter((k) => h.by[k]);
    const total = kinds.reduce((t, k) => t + h.by[k], 0) || 1;
    const X0 = 40, X1 = 600, TOP = 6, BOT = 36, GAP = 62;
    let x = X0;
    const parts = kinds.map((k) => { const w = (X1 - X0) * h.by[k] / total, p = { k, x, w, mid: x + w / 2 }; x += w; return p; });
    // Labels under their parts, pushed apart where parts are narrow: right as needed, then back from the end.
    const at = parts.map((p) => p.mid);
    for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + GAP);
    at[at.length - 1] = Math.min(at[at.length - 1], X1 - 20);
    for (let i = at.length - 2; i >= 0; i--) at[i] = Math.min(at[i], at[i + 1] - GAP);
    let body = '';
    parts.forEach((p, i) => {
        body += `<rect ${FILL[p.k]} x="${n1(p.x)}" y="${TOP}" width="${n1(Math.max(p.w, 0.5))}" height="${BOT - TOP}"/>`;
        body += `<line class="tl-st tl-lead" x1="${n1(p.mid)}" y1="${BOT}" x2="${n1(at[i])}" y2="${BOT + 18}"/>`
            + `<text class="tl-t" x="${n1(at[i])}" y="${BOT + 34}" text-anchor="middle">${kb(h.by[p.k])}</text>`
            + `<text class="tl-t" x="${n1(at[i])}" y="${BOT + 50}" text-anchor="middle">${share(h.by[p.k] / total)}</text>`;
    });
    body += `<rect class="tl-rim" x="${X0}" y="${TOP}" width="${X1 - X0}" height="${BOT - TOP}"/>`;
    return `<svg class="tl-fig tl-bars" id="tl-bars-${v}" viewBox="0 0 640 ${BOT + 58}" role="img" aria-labelledby="tl-bars-${v}-t" hidden><title id="tl-bars-${v}-t">${head}: ${kinds.map((k) => `${k} ${kb(h.by[k])}`).join(', ')}</title>${body}</svg>`;
}

// Puts both into the post's html.
export function intoPost(html, { svg, firsts }) {
    const a = html.indexOf('<!--SCOREBOARD:START-->'), b = html.indexOf('<!--SCOREBOARD:END-->');
    if (a < 0 || b < a) throw new Error('No <!--SCOREBOARD:START--> … <!--SCOREBOARD:END--> in the history post');
    html = html.slice(0, a) + `<!--SCOREBOARD:START-->\n${svg}\n` + html.slice(b);
    return html.replace(/(<h2 id="v(\d+)">[\s\S]*?<p class="tl-meta" data-weight>)[^<]*(<\/p>)/g, (m, pre, v, post) => (firsts[v] ? pre + firsts[v] + post : m));
}
