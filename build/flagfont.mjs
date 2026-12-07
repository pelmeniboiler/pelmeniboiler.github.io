// build/flagfont.mjs — the site's flags as a font anyone can install: Standard (Standard Typeface Alternative
// Non-color Display Approach for Regional Designators).
//
//   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/flagfont.mjs     (after build/flags.mjs)
//
// Each flag in styles/flags/ is drawn black on white, 720 high, and traced: its black is the glyph, its white
// is the paper, as on the site in a light theme. One colour, so it follows the text colour wherever it's typed.
// The tracing is build/trace.mjs's (the pixels' edges as the fewest straight lines within half a pixel of them, their
// corners on the font's grid), so no tracer needs installing. build/flagfont.py then makes the font: a flag emoji
// (two Regional Indicators, 🇫🇷, or the black flag and its code in tag letters, 🏴 g b e n g) becomes its flag, by a
// ligature.
// Writes styles/fonts/Standard.otf and .woff2 (its licence, styles/fonts/Standard-LICENSE.txt, is kept by hand).
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { trace } from './trace.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIR = path.join(ROOT, 'styles', 'flags');
const H = 720;   // pixels high: a flag's detail, at a font's sizes, to well under a pixel
const GRID = 800 / H;   // build/flagfont.py's units a pixel (a flag is 800 high): corners land on whole units
const keys = JSON.parse(await fs.readFile(path.join(DIR, 'index.json'), 'utf8'));
const ONLY = process.env.FLAGS_ONLY ? new Set(process.env.FLAGS_ONLY.split(',')) : null;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
const out = {};
for (const key of keys) {
    if (ONLY && !ONLY.has(key)) continue;
    const svg = await fs.readFile(path.join(DIR, `${key}.svg`), 'utf8');
    out[key] = await trace(page, svg, { H, mask: 'dark', grid: GRID });
}
await browser.close();
const tmp = path.join(os.tmpdir(), 'flagfont-traced.json');
await fs.writeFile(tmp, JSON.stringify(out));
console.log(`${Object.keys(out).length} flags traced`);
const r = spawnSync('python3', [path.join(ROOT, 'build', 'flagfont.py'), tmp], { stdio: 'inherit' });
process.exit(r.status ?? 1);
