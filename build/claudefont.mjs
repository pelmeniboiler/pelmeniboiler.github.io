// build/claudefont.mjs — CLAUDE (Cute Little Avatars, Unicode Dichromatic Emoticons), the Claude sun wearing any of
// Symbola's faces. See build/claudefont.py, which this runs twice.
//
//   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/claudefont.mjs [preview]
//
// Each face is drawn in the browser cut to the circle just inside its ring, and traced (build/trace.mjs): the ring and
// all outside it go, and what touches the ring from inside keeps its inner part. Writes styles/fonts/CLAUDE.otf and
// .woff2; with `preview`, prints a sheet of every glyph as SVG instead.
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { trace } from './trace.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PY = path.join(ROOT, 'build', 'claudefont.py');
const SIDE = 480;   // pixels across the circle: features to well under a pixel at a font's sizes
const faces = JSON.parse(spawnSync('python3', [PY, 'faces'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
const out = {};
for (const [cp, { d, circle: [cx, cy, r] }] of Object.entries(faces)) {
    const k = SIDE / (2 * r), rc = r * 0.97;   // a hair inside the ring, so none of it shows
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIDE} ${SIDE}"><defs><clipPath id="c"><circle cx="${cx}" cy="${cy}" r="${rc}"/></clipPath></defs>`
        + `<g transform="matrix(${k} 0 0 ${-k} ${SIDE / 2 - cx * k} ${SIDE / 2 + cy * k})"><path d="${d}" clip-path="url(#c)"/></g></svg>`;
    out[cp] = { side: SIDE, ...(({ loops }) => ({ loops }))(await trace(page, svg, { H: SIDE, tol: 0.6, mask: 'dark', edge: false })) };
}
await browser.close();
const tmp = path.join(os.tmpdir(), 'claudefont-traced.json');
await fs.writeFile(tmp, JSON.stringify(out));
const mode = process.argv[2] === 'preview' ? 'preview' : 'build';
const r = spawnSync('python3', [PY, mode, tmp], { stdio: 'inherit' });
process.exit(r.status ?? 1);
