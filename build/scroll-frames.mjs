// build/scroll-frames.mjs — the frames of scroll round posts that ask for one (build/scroll.mjs, bakeFrame).
//
// A frame is drawn for one width and one height and never stretched, so the page fits the frame: for each width below,
// each language's page is laid out in Chromium, its height is rounded up (article.css puts what is left over round the
// tailpiece), and ACANTHUS draws a frame of just that size. The page carries a rule for each width, and the browser takes
// the widest that fits, so a reader loads one finished picture. A page that comes out another height (the reader's own
// font, a larger size, something opened) has its frame drawn there instead: scripts/scroll-fit.js.
//
// Frames are named by their size and what drew them and kept between builds in /_site/img-scroll (cached in CI), so only
// new sizes are drawn.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { frame, ornament, inside } from '../scripts/scroll-draw.mjs';

export const FRAME_DIR = 'img-scroll';   // in /_site
// An article's width on the phones people have (the screen's less 24), then every 40 pixels up to the widest.
const WIDTHS = [296, 320, 336, 351, 360, 366, 378, 388, 404, 416, ...Array.from({ length: 12 }, (_, i) => 440 + i * 40)];
// Heights go by STEP, with at least SPARE left over: other browsers break lines a little differently.
const STEP = 40, SPARE = 44;
const PAGES_AT_ONCE = 4;

const edgeOf = (name) => name.replace(/\.svg$/, '-edge.svg');
if (!isMainThread && workerData?.scrollFrames) {
    const { scrollwork } = await import(workerData.engine);
    parentPort.on('message', async ({ file, kind, W, H }) => {
        const { ink, edge } = kind === 'frame' ? frame(scrollwork, W, H) : ornament(scrollwork, kind, W);
        await fs.writeFile(edgeOf(file), edge); await fs.writeFile(file, ink);   // (the ink last: a drawing is there once it is)
        parentPort.postMessage(file);
    });
}

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', webp: 'image/webp', avif: 'image/avif' };
const serve = (root) => new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
        try {
            let f = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
            if (f.endsWith(path.sep)) f += 'index.html';
            const body = await fs.readFile(f);
            res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); res.end(body);
        } catch { res.writeHead(404); res.end(); }
    }).listen(0, '127.0.0.1', () => resolve(server));
});

/** How tall a page comes out at each width. */
async function heights(page, url, widths) {
    await page.goto(url, { waitUntil: 'load' });
    const out = [];
    for (const W of widths) {
        await page.setViewportSize({ width: W <= 480 ? W + 24 : W + 300, height: 900 });
        out.push([W, await page.evaluate(async (w) => {
            document.querySelector('.scroll-page').classList.add('drawn');
            const f = document.querySelector('.scroll-frame');
            f.style.setProperty('--w', `${w}px`); f.style.setProperty('--h', '0px');
            await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            await document.fonts.ready;
            return f.offsetHeight;
        }, W)]);
    }
    return out;
}

async function drawAll(jobs, engine) {
    const queue = [...jobs];
    await Promise.all(Array.from({ length: Math.min(os.availableParallelism(), queue.length) }, () => new Promise((resolve, reject) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { scrollFrames: true, engine } });
        const next = () => { const job = queue.shift(); if (job) w.postMessage(job); else w.terminate().then(resolve); };
        w.on('message', next); w.on('error', reject); next();
    })));
}

export async function drawFrames(root, only, widths = WIDTHS) {
    const dir = path.join(root, FRAME_DIR), pages = [];
    for (const post of await fs.readdir(path.join(root, 'blog'), { withFileTypes: true })) {
        if (!post.isDirectory()) continue;
        for (const lang of await fs.readdir(path.join(root, 'blog', post.name), { withFileTypes: true })) {
            const file = path.join(root, 'blog', post.name, lang.name, 'index.html');
            const html = lang.isDirectory() && (!only || only === post.name) && await fs.readFile(file, 'utf8').catch(() => '');
            if (html && html.includes('class="scroll-page"')) pages.push({ file, html, url: `/blog/${post.name}/${lang.name}/` });
        }
    }
    if (!pages.length) { if (!only) await fs.rm(dir, { recursive: true, force: true }); return []; }
    await fs.mkdir(dir, { recursive: true });

    const engine = path.join(root, 'scripts', 'acanthus.mjs'), hash = crypto.createHash('sha1');
    for (const f of [engine, new URL('../scripts/scroll-draw.mjs', import.meta.url)]) hash.update(await fs.readFile(f));
    const by = hash.digest('hex').slice(0, 8);

    const { chromium } = await import('playwright');
    const server = await serve(root), browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    try {
        const queue = [...pages];
        await Promise.all(Array.from({ length: Math.min(PAGES_AT_ONCE, pages.length) }, async () => {
            const context = await browser.newContext({ serviceWorkers: 'block' });
            await context.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
            const page = await context.newPage();
            for (let p; (p = queue.shift());) p.sizes = (await heights(page, `http://127.0.0.1:${server.address().port}${p.url}`, widths)).map(([W, h]) => [W, Math.ceil((h + SPARE) / STEP) * STEP]);
        }));
    } finally { await browser.close(); server.close(); }

    const files = new Map(), want = (name, job) => { files.set(name, { ...job, file: path.join(dir, name) }); return (as) => `--${as}:url(/${FRAME_DIR}/${name});--${as}-edge:url(/${FRAME_DIR}/${edgeOf(name)})`; };
    for (const p of pages) {
        const rules = p.sizes.map(([W, H]) => `@container scroll-page (min-width:${W}px){.scroll-frame{--w:${W}px;--h:${H}px;${want(`${W}x${H}-${by}.svg`, { kind: 'frame', W, H })('frame')};${want(`head-${inside(W)}-${by}.svg`, { kind: 'head', W: inside(W) })('head')}}}`).join('');
        await fs.writeFile(p.file, p.html.replace('<div class="scroll-page">', `<style>${rules}</style><div class="scroll-page drawn">`));
    }
    const have = new Set(await fs.readdir(dir)), todo = [...files].filter(([name]) => !have.has(name)).map(([, job]) => job);
    await drawAll(todo.sort((a, b) => (b.H || 0) - (a.H || 0)), pathToFileURL(engine).href);
    if (!only) for (const name of have) if (!files.has(name.replace(/-edge\.svg$/, '.svg'))) await fs.rm(path.join(dir, name));
    console.log(`  → scroll frames for ${pages.length} pages: ${files.size} drawings, ${todo.length} of them new.`);
    return pages;
}
