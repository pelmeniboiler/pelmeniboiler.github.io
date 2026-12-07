// build/metrics/chart.mjs — draw build/metrics/history.jsonl as line charts in the history post
// (blog/this-blog-used-to-look-different.html, between <!--METRICS:START--> and <!--METRICS:END-->):
// seconds on a slow phone and kilobytes a first visit downloads, over the whole history, each
// version's start marked; then the seconds again since Version 7, day by day.
//
//   node build/metrics/chart.mjs
//
// The theme's two colours only: lines in ink, told apart by solid and dashed and named at their
// ends; no grid. Dates on the Hebrew calendar. Each day has a hover target whose <title> the site's
// tooltip (scripts/tooltip.js) shows; the <desc> and the table under the charts give every number.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const POST = path.join(ROOT, 'blog', 'this-blog-used-to-look-different.html');
const VERSIONS = { '1a77ffb': 1, c82dd40: 2, '190b263': 3, '0cce3ef': 4, '02559ad': 5, '97c4142': 6, '520f8d9': 7 };

const all = fs.readFileSync(path.join(ROOT, 'build', 'metrics', 'history.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l)).filter((r) => r.m).map((r) => ({ ...r, t: Date.parse(r.date) })).sort((a, b) => a.t - b.t);

const V7 = all.find((r) => VERSIONS[r.sha] === 7).t;
const heb = (t, opts = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('en-u-ca-hebrew', { ...opts, timeZone: 'UTC' }).format(new Date(t));
const fmt = (v, unit) => (unit === 's' ? `${v.toFixed(1)} s` : unit === 'KB' ? `${Math.round(v).toLocaleString('en')} KB` : `${v}`);
const r1 = (n) => Math.round(n * 10) / 10;
// A round step (1, 2, 2.5 or 5 × a power of ten), at most four intervals: every tick a round number.
const axis = (top) => {
    const raw = top / 4, p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= raw);
    const n = Math.ceil(top / step);
    return { max: n * step, ticks: n };
};

function chart({ id, title, unit, series, rows, marks, long }) {
    const W = 640, H = 220, L = 52, R = 92, T = 30, B = 44;
    const t0 = rows[0].t, t1 = rows.at(-1).t;
    const { max, ticks } = axis(Math.max(...series.flatMap((s) => rows.map(s.get).filter((v) => v != null))) * 1.05);
    const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
    const y = (v) => T + (1 - v / max) * (H - T - B);
    const base = r1(y(0));
    let o = '';
    for (let i = 0; i <= ticks; i++) {
        const v = (max / ticks) * i, yy = r1(y(v));
        o += `<line class="tl-st" x1="${L - 5}" y1="${yy}" x2="${L}" y2="${yy}"/><text class="tl-t" x="${L - 8}" y="${yy + 4}" text-anchor="end">${Math.round(v).toLocaleString('en')}</text>`;
    }
    o += `<line class="tl-st" x1="${L}" y1="${base}" x2="${W - R}" y2="${base}"/><line class="tl-st" x1="${L}" y1="${T - 6}" x2="${L}" y2="${base}"/>`;
    o += `<text class="tl-t" x="${L - 8}" y="${T - 14}" text-anchor="end">${unit}</text>`;
    if (long) {
        // A tick at each new year (Rosh Hashanah), named by the year.
        let yr = null;
        for (let d = t0; d <= t1; d += 864e5) {
            const n = heb(d, { year: 'numeric' });
            if (yr && n !== yr && x(d) > L + 16 && x(d) < W - R - 16) {
                o += `<line class="tl-st" x1="${r1(x(d))}" y1="${base}" x2="${r1(x(d))}" y2="${base + 5}"/><text class="tl-t" x="${r1(x(d))}" y="${H - B + 20}" text-anchor="middle">${n}</text>`;
            }
            yr = n;
        }
    } else {
        [t0, rows[Math.floor(rows.length / 2)].t, t1].forEach((t, i) => {
            o += `<text class="tl-t" x="${r1(x(t))}" y="${H - B + 20}" text-anchor="${['start', 'middle', 'end'][i]}">${heb(t)}</text>`;
        });
        o += `<text class="tl-t" x="${W - R}" y="${H - B + 36}" text-anchor="end">${heb(t1, { year: 'numeric' })}</text>`;
    }
    for (const [t, label, anchor] of marks) {
        const xm = r1(x(t));
        o += `<line class="tl-st tl-thin" x1="${xm}" y1="${T - 6}" x2="${xm}" y2="${base}"/><text class="tl-t tl-small" x="${anchor === 'end' ? xm - 4 : xm}" y="${anchor === 'end' ? T + 6 : T - 10}" text-anchor="${anchor}">${label}</text>`;
    }
    const ends = [];
    for (const s of series) {
        const pts = rows.map((r) => (s.get(r) == null ? null : [r1(x(r.t)), r1(y(s.get(r)))]));
        // A page that didn't exist yet leaves a gap: the line starts where the page does.
        const runs = [[]];
        for (const p of pts) if (p) runs.at(-1).push(p); else if (runs.at(-1).length) runs.push([]);
        for (const run of runs) if (run.length) o += `<polyline class="tl-line${s.dash ? ' tl-dash' : ''}" points="${run.map((p) => p.join(',')).join(' ')}"/>`;
        for (const p of pts) if (p) o += `<circle class="${s.dash ? 'tl-pt-open' : 'tl-pt'}" cx="${p[0]}" cy="${p[1]}" r="${long ? 3 : 4}"/>`;
        ends.push({ s, x: pts.at(-1)[0], y: pts.at(-1)[1] });
    }
    // Each line's name and last value at its end; where ends crowd, the labels spread apart (a
    // two-line label needs 30px) and a thin leader joins each to its line.
    ends.sort((p, q) => p.y - q.y);
    ends.forEach((e, i) => { e.ly = Math.max(e.y - 8, i ? ends[i - 1].ly + 30 : -Infinity); });
    const over = ends.length ? ends.at(-1).ly + 18 - (H - B + 4) : 0;
    if (over > 0) ends.forEach((e) => { e.ly -= over; });
    for (const e of ends) {
        const lx = e.x + 22;
        o += `<line class="tl-st tl-lead" x1="${e.x + 6}" y1="${e.y}" x2="${lx - 3}" y2="${r1(e.ly - 4)}"/>`;
        o += `<text class="tl-t" x="${lx}" y="${r1(e.ly)}">${e.s.name}</text><text class="tl-t tl-small" x="${lx}" y="${r1(e.ly + 14)}">${fmt(e.s.get(rows.at(-1)), unit)}</text>`;
    }
    rows.forEach((r, i) => {
        const a = i ? (x(rows[i - 1].t) + x(r.t)) / 2 : L, b = i < rows.length - 1 ? (x(r.t) + x(rows[i + 1].t)) / 2 : W - R;
        const tip = `${heb(r.t, { day: 'numeric', month: 'long', year: 'numeric' })} · ${r.sha}${VERSIONS[r.sha] ? ` · Version ${VERSIONS[r.sha]}` : ''}\n${series.map((s) => `${s.name}: ${s.get(r) == null ? 'not written yet' : fmt(s.get(r), unit)}`).join('\n')}`;
        o += `<rect class="tl-hit" x="${r1(a)}" y="${T - 6}" width="${r1(b - a)}" height="${r1(base - T + 6)}"><title>${tip}</title></rect>`;
    });
    const desc = rows.map((r) => `${heb(r.t, long ? { day: 'numeric', month: 'long', year: 'numeric' } : undefined)}: ${series.filter((s) => s.get(r) != null).map((s) => `${s.name} ${fmt(s.get(r), unit)}`).join(', ')}`).join('. ');
    return `<svg class="tl-fig" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${title}</title><desc id="${id}-d">${desc}.</desc>${o}</svg>`;
}

const get = (page, f) => (r) => r.m[page]?.[f] ?? null;
const both = (f) => [{ name: 'article', get: get('article', f) }, { name: 'home', get: get('home', f), dash: true }];
const vmarks = all.filter((r) => VERSIONS[r.sha]).map((r) => [r.t, String(VERSIONS[r.sha]), 'middle']);
const recent = all.filter((r) => r.t >= V7);
const svgs = [
    chart({ id: 'mx-s', title: 'Seconds to load on a slow phone, each version’s start numbered', unit: 's', series: both('s'), rows: all, marks: vmarks, long: true }),
    chart({ id: 'mx-kb', title: 'Kilobytes a first visit downloads, each version’s start numbered', unit: 'KB', series: both('kb'), rows: all, marks: vmarks, long: true }),
    chart({ id: 'mx-v7', title: 'Seconds to load on a slow phone, day by day since Version 7', unit: 's', series: both('s'), rows: recent, marks: [] }),
];
const cell = (v) => `<td>${v}</td>`;
const or = (v, unit) => (v == null ? '–' : fmt(v, unit));
const table = `<details><summary>The numbers</summary><div class="tl-scroll" tabindex="0"><table><thead><tr><th>Day</th><th>Commit</th><th>Article, slow phone</th><th>Home, slow phone</th><th>Article, download</th><th>Home, download</th></tr></thead><tbody>${
    all.map((r) => `<tr>${cell(heb(r.t, { day: 'numeric', month: 'long', year: 'numeric' }))}${cell(`<code>${r.sha}</code>${VERSIONS[r.sha] ? ` (Version ${VERSIONS[r.sha]})` : ''}`)}${cell(or(r.m.article?.s, 's'))}${cell(or(r.m.home?.s, 's'))}${cell(or(r.m.article?.kb, 'KB'))}${cell(or(r.m.home?.kb, 'KB'))}</tr>`).join('')
}</tbody></table></div></details>`;

const html = fs.readFileSync(POST, 'utf8');
const a = html.indexOf('<!--METRICS:START-->'), b = html.indexOf('<!--METRICS:END-->');
if (a < 0 || b < a) throw new Error('No <!--METRICS:START--> … <!--METRICS:END--> in the history post');
const block = `<!--METRICS:START-->\n${svgs.join('\n')}\n${table}\n`;
fs.writeFileSync(POST, html.slice(0, a) + block + html.slice(b));
console.log(`Drew ${all.length} days into the history post.`);
