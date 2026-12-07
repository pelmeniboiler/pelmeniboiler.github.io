// build/metrics/chart.mjs — draw Toasterbench's results (build/metrics/history.jsonl) in the history
// post (blog/this-blog-used-to-look-different.html, between <!--METRICS:START--> and <!--METRICS:END-->):
// seconds to load and kilobytes downloaded over the whole history, each version's start numbered and
// the big changes noted, with buttons and gestures to zoom (scripts/metrics-chart.js, which also
// draws them here), and a table of every number.
//
//   node build/metrics/chart.mjs
//
// The theme's two colours only: lines in ink, told apart by solid and dashed; no grid. Dates on the
// Hebrew calendar, written here so the page never asks the browser for one.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const POST = path.join(ROOT, 'blog', 'this-blog-used-to-look-different.html');
const VERSIONS = { '1a77ffb': 1, c82dd40: 2, '190b263': 3, '0cce3ef': 4, '02559ad': 5, '97c4142': 6, '520f8d9': 7 };
// What changed, at the commits where the lines jump (found by listing each copy's biggest downloads).
const NOTES = [
    { sha: '850e33c', text: 'a 2 MB GIF on the home page' },
    { sha: 'c82dd40', text: 'GIF gone; the article’s 18 MB of photos' },
    { sha: 'ce56c0f', text: 'two text fonts, 2.4 MB' },
    { sha: '1584d3c', text: 'a 6.8 MB emoji font' },
    { sha: 'afe1885', text: 'WOFF2 fonts, AVIF photos' },
    { sha: 'abc2a26', text: 'emoji drawn, not fonts' },
];
const SERIES = ['Dixie_and_Vegas.article', 'home page'];
const CHARTS = [
    { id: 'mx-s', key: 's', unit: 's', title: 'Toasterbench: seconds to load' },
    { id: 'mx-kb', key: 'kb', unit: 'KB', title: 'Toasterbench: kilobytes downloaded' },
];

const sandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'scripts', 'metrics-chart.js'), 'utf8'), sandbox);
const { draw } = sandbox.pbMetricsChart;

const heb = (t, opts) => new Intl.DateTimeFormat('en-u-ca-hebrew', { ...opts, timeZone: 'UTC' }).format(new Date(t));
const rows = fs.readFileSync(path.join(ROOT, 'build', 'metrics', 'history.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l)).filter((r) => r.m).map((r) => ({ ...r, t: Date.parse(r.date) })).sort((a, b) => a.t - b.t)
    .map((r) => ({
        t: r.t, sha: r.sha, v: VERSIONS[r.sha] || 0,
        day: heb(r.t, { day: 'numeric', month: 'long' }), year: heb(r.t, { year: 'numeric' }),
        date: heb(r.t, { day: 'numeric', month: 'long', year: 'numeric' }),
        s: [r.m.article?.s ?? null, r.m.home?.s ?? null], kb: [r.m.article?.kb ?? null, r.m.home?.kb ?? null],
    }));
// Each new year (Rosh Hashanah) in the span, for the bottom of the whole history.
const years = [];
for (let d = Date.UTC(...(() => { const x = new Date(rows[0].t); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()]; })()), prev = null; d <= rows.at(-1).t; d += 864e5) {
    const n = heb(d, { year: 'numeric' });
    if (prev && n !== prev) years.push({ t: d, name: n });
    prev = n;
}
for (const n of NOTES) if (!rows.some((r) => r.sha === n.sha)) throw new Error(`A note for ${n.sha}, which wasn't measured`);
const v7 = rows.find((r) => r.v === 7).t;
const data = { rows, years, notes: NOTES, series: SERIES, v7 };

const full = [rows[0].t, rows.at(-1).t];
const key = (dash) => `<svg class="mx-key" viewBox="0 0 34 10" aria-hidden="true"><line class="tl-line${dash ? ' tl-dash' : ''}" x1="2" y1="5" x2="32" y2="5"/><circle class="${dash ? 'tl-pt-open' : 'tl-pt'}" cx="17" cy="5" r="3"/></svg>`;
const legend = `<p class="mx-legend">${SERIES.map((s, i) => `<span>${key(i)} ${s}</span>`).join(' ')}</p>`;
const buttons = `<div class="mx-buttons" role="group" aria-label="Span of the charts" hidden><button type="button" class="filter-btn active" data-range="all" aria-pressed="true">Whole history</button> <button type="button" class="filter-btn" data-range="v7" aria-pressed="false">Version 7 only</button></div>`;
const charts = CHARTS.map((c) => `<div class="mx-chart" data-chart='${JSON.stringify(c)}'>${draw(data, c, full)}</div>`).join('\n');
const fmt = (v, unit) => (v == null ? '–' : unit === 's' ? `${v.toFixed(1)} s` : `${Math.round(v).toLocaleString('en')} KB`);
const cell = (v) => `<td>${v}</td>`;
const table = `<details><summary>The numbers</summary><div class="tl-scroll" tabindex="0"><table><thead><tr><th>Day</th><th>Commit</th><th>${SERIES[0]}, seconds</th><th>Home page, seconds</th><th>${SERIES[0]}, download</th><th>Home page, download</th></tr></thead><tbody>${
    rows.map((r) => `<tr>${cell(r.date)}${cell(`<code>${r.sha}</code>${r.v ? ` (Version ${r.v})` : ''}`)}${cell(fmt(r.s[0], 's'))}${cell(fmt(r.s[1], 's'))}${cell(fmt(r.kb[0], 'KB'))}${cell(fmt(r.kb[1], 'KB'))}</tr>`).join('')
}</tbody></table></div></details>`;
const json = JSON.stringify(data).replace(/</g, '\\u003c');

const html = fs.readFileSync(POST, 'utf8');
const a = html.indexOf('<!--METRICS:START-->'), b = html.indexOf('<!--METRICS:END-->');
if (a < 0 || b < a) throw new Error('No <!--METRICS:START--> … <!--METRICS:END--> in the history post');
const block = `<!--METRICS:START-->\n${legend}\n<div id="mx-zoom" class="mx-zoom">${buttons}\n${charts}\n</div>\n<script type="application/json" id="mx-data">${json}</script>\n<script src="/scripts/metrics-chart.js" defer></script>\n${table}\n`;
fs.writeFileSync(POST, html.slice(0, a) + block + html.slice(b));
console.log(`Drew ${rows.length} days into the history post.`);
