// build/metrics/chart.mjs — draw build/metrics/history.jsonl as three line charts in the history
// post (blog/this-blog-used-to-look-different.html, between <!--METRICS:START--> and
// <!--METRICS:END-->): seconds on a slow phone, kilobytes a first visit downloads, axe's issues.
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
const FIXES = Date.parse('2026-12-07T03:10:33Z'); // the review's fixes merged (pull request 214)

const rows = fs.readFileSync(path.join(ROOT, 'build', 'metrics', 'history.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l)).filter((r) => r.m).map((r) => ({ ...r, t: Date.parse(r.date) })).sort((a, b) => a.t - b.t);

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

function chart({ id, title, unit, series }) {
    const W = 640, H = 220, L = 52, R = 92, T = 30, B = 44;
    const t0 = rows[0].t, t1 = rows.at(-1).t;
    const { max, ticks } = axis(Math.max(...series.flatMap((s) => rows.map(s.get))) * 1.05);
    const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
    const y = (v) => T + (1 - v / max) * (H - T - B);
    const base = r1(y(0));
    let o = '';
    for (let i = 0; i <= ticks; i++) {
        const v = (max / ticks) * i, yy = r1(y(v));
        o += `<line class="tl-st" x1="${L - 5}" y1="${yy}" x2="${L}" y2="${yy}"/><text class="tl-t" x="${L - 8}" y="${yy + 4}" text-anchor="end">${Math.round(v).toLocaleString('en')}</text>`;
    }
    o += `<line class="tl-st" x1="${L}" y1="${base}" x2="${W - R}" y2="${base}"/><line class="tl-st" x1="${L}" y1="${T - 6}" x2="${L}" y2="${base}"/>`;
    o += `<text class="tl-t" x="${L}" y="${T - 14}" text-anchor="middle">${unit === 'n' ? 'issues' : unit}</text>`;
    [rows[0].t, rows[Math.floor(rows.length / 2)].t, t1].forEach((t, i) => {
        o += `<text class="tl-t" x="${r1(x(t))}" y="${H - B + 20}" text-anchor="${['start', 'middle', 'end'][i]}">${heb(t)}</text>`;
    });
    o += `<text class="tl-t" x="${W - R}" y="${H - B + 36}" text-anchor="end">${heb(t1, { year: 'numeric' })}</text>`;
    const xf = r1(x(FIXES));
    o += `<line class="tl-st tl-thin" x1="${xf}" y1="${T - 6}" x2="${xf}" y2="${base}"/><text class="tl-t tl-small" x="${xf - 4}" y="${T + 6}" text-anchor="end">review fixes</text>`;
    const ends = [];
    for (const s of series) {
        const pts = rows.map((r) => [r1(x(r.t)), r1(y(s.get(r)))]);
        o += `<polyline class="tl-line${s.dash ? ' tl-dash' : ''}" points="${pts.map((p) => p.join(',')).join(' ')}"/>`;
        for (const [px, py] of pts) o += `<circle class="${s.dash ? 'tl-pt-open' : 'tl-pt'}" cx="${px}" cy="${py}" r="4"/>`;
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
        const tip = `${heb(r.t, { day: 'numeric', month: 'long', year: 'numeric' })} · ${r.sha}\n${series.map((s) => `${s.name}: ${fmt(s.get(r), unit)}`).join('\n')}`;
        o += `<rect class="tl-hit" x="${r1(a)}" y="${T - 6}" width="${r1(b - a)}" height="${r1(base - T + 6)}"><title>${tip}</title></rect>`;
    });
    const desc = rows.map((r) => `${heb(r.t)}: ${series.map((s) => `${s.name} ${fmt(s.get(r), unit)}`).join(', ')}`).join('. ');
    return `<svg class="tl-fig" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${title}</title><desc id="${id}-d">${desc}.</desc>${o}</svg>`;
}

const get = (page, f) => (r) => r.m[page][f];
const svgs = [
    chart({ id: 'mx-s', title: 'Seconds to load on a slow phone, since 6 Kislev', unit: 's',
        series: [{ name: 'article', get: get('article', 's'), dy: -8 }, { name: 'home', get: get('home', 's'), dash: true, dy: 8 }] }),
    chart({ id: 'mx-kb', title: 'Kilobytes a first visit downloads, since 6 Kislev', unit: 'KB',
        series: [{ name: 'article', get: get('article', 'kb'), dy: -8 }, { name: 'home', get: get('home', 'kb'), dash: true, dy: 8 }] }),
    chart({ id: 'mx-ax', title: 'Accessibility issues axe finds on six pages, since 6 Kislev', unit: 'n',
        series: [{ name: 'issues', get: (r) => r.m.axe, dy: -8 }] }),
];
const cell = (v) => `<td>${v}</td>`;
const table = `<details><summary>The numbers</summary><div class="tl-scroll" tabindex="0"><table><thead><tr><th>Day</th><th>Commit</th><th>Article, slow phone</th><th>Home, slow phone</th><th>Article, download</th><th>Home, download</th><th>Issues</th></tr></thead><tbody>${
    rows.map((r) => `<tr>${cell(heb(r.t))}${cell(`<code>${r.sha}</code>`)}${cell(fmt(r.m.article.s, 's'))}${cell(fmt(r.m.home.s, 's'))}${cell(fmt(r.m.article.kb, 'KB'))}${cell(fmt(r.m.home.kb, 'KB'))}${cell(r.m.axe)}</tr>`).join('')
}</tbody></table></div></details>`;

const html = fs.readFileSync(POST, 'utf8');
const a = html.indexOf('<!--METRICS:START-->'), b = html.indexOf('<!--METRICS:END-->');
if (a < 0 || b < a) throw new Error('No <!--METRICS:START--> … <!--METRICS:END--> in the history post');
const block = `<!--METRICS:START-->\n${svgs.join('\n')}\n${table}\n`;
fs.writeFileSync(POST, html.slice(0, a) + block + html.slice(b));
console.log(`Drew ${rows.length} days into the history post.`);
