// build/cursor-history.mjs — the cursor sets' history, drawn in the history post
// (blog/this-blog-used-to-look-different.html, between <!--CURSORS:vN:START--> and <!--CURSORS:vN:END-->
// in each version's entry).
//
//   node build/cursor-history.mjs        (npm run cursor-history; needs the whole git history)
//
// Each commit that changed build/generate-cursors.mjs is read as it stood then; a commit whose shapes
// differ from the one before is a milestone, and its set is drawn. A version's entry gets the set in
// force when it began and every milestone during it. Before the site had a set of its own, the entry
// lists the keywords it asked the browser for instead (cursor: pointer and its kin).
// The theme's two colours only: the ink as the ink, the halo as the paper. Dates on the Hebrew calendar.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const POST = path.join(ROOT, 'blog', 'this-blog-used-to-look-different.html');
const GEN = 'build/generate-cursors.mjs';
// Each version's first commit, as in build/metrics/chart.mjs.
const VERSIONS = ['1a77ffb', 'c82dd40', '190b263', '0cce3ef', '02559ad', '97c4142', '520f8d9', 'c2e802c'];

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
    console.error('❌ A shallow clone: run `git fetch --unshallow` first.');
    process.exit(1);
}
const when = (c) => Date.parse(git('show', '-s', '--format=%cI', c).trim());
const heb = (t) => new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(t));

// The shapes as a commit had them: generate-cursors.mjs from its shapes to its `uri` helper, run alone.
function shapesAt(c) {
    const src = git('show', `${c}:${GEN}`);
    const a = src.indexOf('// --- Cursor shapes'), b = src.indexOf('const uri');
    if (a < 0 || b < 0) throw new Error(`${c}: no shapes found in ${GEN}`);
    return vm.runInNewContext(`${src.slice(a, b)};SHAPES`, {});
}

// One cursor as an SVG fragment in the theme's colours: fill='INK' becomes class tl-cf-ink, and so on.
function cursor(shape) {
    const raw = shape.svg('INK', 'PAPER');
    return raw.replace(/<(\w+)([^<>]*?)(\/?)>/g, (m, tag, attrs, close) => {
        const cls = [];
        const rest = attrs.replace(/\s(fill|stroke)='(INK|PAPER)'/g, (_, a, k) => {
            cls.push(`tl-c${a[0]}-${k === 'INK' ? 'ink' : 'paper'}`);
            return '';
        });
        return `<${tag}${cls.length ? ` class="${cls.join(' ')}"` : ''}${rest}${close}>`;
    });
}

// The milestones: every commit that touched the generator, kept when its shapes changed.
const milestones = [];
for (const line of git('log', '--reverse', '--format=%h %cI', '--', GEN).trim().split('\n')) {
    const [sha, date] = line.split(' ');
    const shapes = shapesAt(sha);
    const drawn = Object.keys(shapes).map((n) => n + cursor(shapes[n]) + JSON.stringify([shapes[n].vb, shapes[n].w, shapes[n].h])).join('|');
    if (milestones.length && milestones.at(-1).drawn === drawn) continue;
    milestones.push({ sha, t: Date.parse(date), shapes, drawn });
}

// Five cursors to a line, as many lines as the set needs; the set's date and commit beside its first.
const CELL = 96, LABEL = 160, ROW = 104, COLS = 5;
function figure(id, sets) {
    let y = 0;
    const body = sets.map((m) => {
        const names = Object.keys(m.shapes), top = y;
        const cells = names.map((n, i) => {
            const s = m.shapes[n], col = i % COLS, yy = top + Math.floor(i / COLS) * ROW;
            const w = (s.w || 24) * 2, hh = (s.h || 24) * 2;
            const x = LABEL + col * CELL + (CELL - w) / 2;
            return `<svg x="${x}" y="${yy + 6 + (64 - hh) / 2}" width="${w}" height="${hh}" viewBox="${s.vb || '0 0 24 24'}" overflow="visible">${cursor(s)}</svg>`
                + `<text class="tl-t tl-small" x="${LABEL + col * CELL + CELL / 2}" y="${yy + 92}" text-anchor="middle">${n}</text>`;
        }).join('');
        y += Math.ceil(names.length / COLS) * ROW;
        return `<text class="tl-t" x="0" y="${top + 40}">${heb(m.t)}</text><text class="tl-t tl-mono" x="0" y="${top + 60}">${m.sha}</text>` + cells;
    }).join('\n');
    const desc = sets.map((m) => `${heb(m.t)}, ${m.sha}: ${Object.keys(m.shapes).join(', ')}.`).join(' ');
    return `<svg class="tl-fig tl-cursors" viewBox="0 0 640 ${y}" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">The cursors</title><desc id="${id}-d">${desc}</desc>\n${body}\n</svg>`;
}

let html = fs.readFileSync(POST, 'utf8');
const starts = VERSIONS.map(when);
VERSIONS.forEach((v, i) => {
    const from = starts[i], to = starts[i + 1] ?? Infinity;
    const before = milestones.filter((m) => m.t <= from).at(-1);
    const during = milestones.filter((m) => m.t > from && m.t < to);
    const rows = [...(before ? [before] : []), ...during];
    let out = '';
    if (!before) {
        // The keywords this version asked the browser for, most used first.
        const count = {};
        let found = '';
        try { found = git('grep', '-h', '-o', '-E', 'cursor[[:space:]]*:[[:space:]]*[a-z-]+', v, '--', '*.css', '*.html', '*.js'); } catch { /* none */ }
        for (const m of found.matchAll(/cursor\s*:\s*([a-z-]+)/g)) count[m[1]] = (count[m[1]] || 0) + 1;
        const kw = Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k]) => `<code>${k}</code>`);
        if (kw.length) out += `<p class="tl-meta">cursor: ${kw.join(' ')}</p>`;
    }
    if (rows.length) out += (out ? '\n' : '') + figure(`cur-v${i + 1}`, rows);
    const re = new RegExp(`<!--CURSORS:v${i + 1}:START-->[\\s\\S]*?<!--CURSORS:v${i + 1}:END-->`);
    if (!re.test(html)) { console.warn(`  (no CURSORS:v${i + 1} markers in the post)`); return; }
    html = html.replace(re, `<!--CURSORS:v${i + 1}:START-->\n${out ? `${out}\n` : ''}<!--CURSORS:v${i + 1}:END-->`);
});
fs.writeFileSync(POST, html);
console.log(`✅ ${milestones.length} cursor sets (${milestones.map((m) => m.sha).join(', ')}) → ${path.relative(ROOT, POST)}`);
