// build/site-metrics.mjs — the build's last word: how big the site is, and how heavy its first visit, against the
// site as it's live now, so a change that makes it worse is seen the day it's made.
//
//   In the build's log: a table, each number with the live site's beside it and the change.
//   In CI: the same table on the run's page (GITHUB_STEP_SUMMARY).
//   In /_site/site-metrics.json: these numbers, which the next build fetches from the live site to compare with.
//
// What's counted, all from the built files, no browser:
//   the whole site (MB, and as a share of the 1 GB GitHub Pages will publish; files; pages) and its five biggest folders and three biggest files, which say where the
//   size is; a first visit: the home page and what the service worker fetches with it (sw.js, PRECACHE), gzipped
//   as GitHub Pages sends them; the base stylesheet and the worker's list of every file, each gzipped, since every
//   page needs the one and every deploy sends the other; and Toasterbench's newest result (build/metrics/history.jsonl),
//   which is measured when it's run (npm run toasterbench), not at each build, so it says which day it's from.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const LIVE = 'https://pelmeniboiler.github.io/site-metrics.json';
const OUT = 'site-metrics.json';

async function walk(dir, base = dir, out = []) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p, base, out);
        else if (e.isFile()) out.push({ rel: path.relative(base, p).split(path.sep).join('/'), size: (await fs.stat(p)).size });
    }
    return out;
}
const gz = async (file) => zlib.gzipSync(await fs.readFile(file)).length;
const fileOf = (root, url) => path.join(root, decodeURIComponent(url.split('?')[0]).replace(/\/$/, '/index.html'));

async function measure(root, srcDir) {
    const files = (await walk(root)).filter((f) => f.rel !== OUT);
    const total = files.reduce((t, f) => t + f.size, 0);
    const folders = new Map();
    for (const f of files) { const top = f.rel.includes('/') ? f.rel.split('/')[0] + '/' : '(top)'; folders.set(top, (folders.get(top) || 0) + f.size); }
    const sw = await fs.readFile(path.join(root, 'sw.js'), 'utf8');
    const precache = [...(sw.match(/const PRECACHE = \[([\s\S]*?)\];/)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    let first = 0;
    for (const u of precache) first += await gz(fileOf(root, u)).catch(() => 0);
    const rows = (await fs.readFile(path.join(srcDir, 'build', 'metrics', 'history.jsonl'), 'utf8').catch(() => '')).trim().split('\n')
        .filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.m).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const tb = rows.at(-1);
    return {
        site: { mb: total / 1048576, files: files.length, pages: files.filter((f) => f.rel.endsWith('.html')).length },
        folders: [...folders].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, size]) => ({ name, mb: size / 1048576 })),
        biggest: [...files].sort((a, b) => b.size - a.size).slice(0, 3).map((f) => ({ name: f.rel, mb: f.size / 1048576 })),
        first: { kb: first / 1024, files: precache.length },
        home: { kb: (await gz(path.join(root, 'index.html'))) / 1024 },
        css: { kb: (await gz(path.join(root, 'styles', 'pelmeni2025.css'))) / 1024 },
        manifest: { kb: (await gz(path.join(root, 'sw-manifest.json')).catch(() => 0)) / 1024 },
        toasterbench: tb && { date: tb.date.slice(0, 10), sha: tb.sha, home: tb.m.home && { s: tb.m.home.s, kb: tb.m.home.kb }, article: tb.m.article && { s: tb.m.article.s, kb: tb.m.article.kb } },
    };
}

// One line of the table: what it is, now, live, and the change, marked when it grows (every number here is better smaller).
const pct = (mb) => (100 * mb) / 1024;   // GitHub Pages publishes at most 1 GB
const row = (name, now, was, unit, digits = 1) => {
    const f = (v) => (v == null ? '–' : `${v.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`);
    let change = '';
    if (now != null && was != null) {
        const d = now - was, rel = was ? (100 * d) / was : 0;
        const by = unit === '%' ? `${Math.abs(d).toFixed(digits)} pt` : f(Math.abs(d));   // a share's change, in points
        change = Math.abs(d) < 0.5 * 10 ** -digits ? 'same' : `${d > 0 ? '▲ +' : '▼ −'}${by}${was && unit !== '%' ? ` (${d > 0 ? '+' : '−'}${Math.abs(rel).toFixed(1)}%)` : ''}`;
    }
    return [name, f(now), f(was), change];
};

export async function reportSite(root, srcDir) {
    const now = await measure(root, srcDir);
    await fs.writeFile(path.join(root, OUT), JSON.stringify(now));
    // The live site's, to compare with; a build with no network, or the first with this file, goes without.
    let was = null;
    try { const r = await fetch(LIVE, { signal: AbortSignal.timeout(8000) }); if (r.ok) was = await r.json(); } catch {}
    const n = now, w = was || {};
    const rows = [
        row('Site', n.site.mb, w.site?.mb, 'MB'),
        row('  of GitHub Pages\' 1 GB limit', pct(n.site.mb), w.site && pct(w.site.mb), '%'),
        row('Files', n.site.files, w.site?.files, '', 0),
        row('Pages', n.site.pages, w.site?.pages, '', 0),
        row(`First visit (home + ${n.first.files} the worker fetches, gz)`, n.first.kb, w.first?.kb, 'KB'),
        row('Home page HTML (gz)', n.home.kb, w.home?.kb, 'KB'),
        row('Base stylesheet (gz)', n.css.kb, w.css?.kb, 'KB'),
        row('Worker\'s file list, each deploy (gz)', n.manifest.kb, w.manifest?.kb, 'KB'),
    ];
    const tb = n.toasterbench, tw = w.toasterbench;
    if (tb) {
        const same = tw && tw.sha === tb.sha;
        const label = `Toasterbench, ${tb.date} (${tb.sha})${same ? '' : tw ? `, live: ${tw.date}` : ''}`;
        rows.push(row(`${label}: home`, tb.home?.s, tw?.home?.s, 's', 2), row('  home download', tb.home?.kb, tw?.home?.kb, 'KB', 0),
            row('  Dixie_and_Vegas.article', tb.article?.s, tw?.article?.s, 's', 2), row('  article download', tb.article?.kb, tw?.article?.kb, 'KB', 0));
    }
    const widths = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => r[i].length), ['', 'now', 'live', 'change'][i].length));
    const line = (r) => `  ${r[0].padEnd(widths[0])}  ${r[1].padStart(widths[1])}  ${r[2].padStart(widths[2])}  ${r[3]}`;
    const where = (list) => list.map((x) => `${x.name} ${x.mb.toFixed(1)} MB`).join(' · ');
    console.log(`\n📏 The site, against the live one${was ? '' : ' (not reached: no comparison)'}:`);
    console.log(line(['', 'now', 'live', 'change']));
    for (const r of rows) console.log(line(r));
    console.log(`  Biggest folders: ${where(n.folders)}`);
    console.log(`  Biggest files: ${where(n.biggest)}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
        const md = ['### 📏 The site, against the live one', '', '| | now | live | change |', '|---|--:|--:|---|',
            ...rows.map((r) => `| ${r[0].trim()} | ${r[1]} | ${r[2]} | ${r[3]} |`), '',
            `Biggest folders: ${where(n.folders)}`, '', `Biggest files: ${n.biggest.map((x) => `\`${x.name}\` ${x.mb.toFixed(1)} MB`).join(' · ')}`, ''].join('\n');
        await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, md + '\n');
    }
    return now;
}
