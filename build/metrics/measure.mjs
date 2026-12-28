// build/metrics/measure.mjs — Toasterbench: measure one built copy of the site on a pretend toaster.
//
//   node build/metrics/measure.mjs http://localhost:8790     → one line of JSON
//
// The toaster: a Moto G4's screen and browser name (Playwright's 'Moto G4'); 150 ms added to every
// round trip, 1.6 Mbit/s down, 750 kbit/s up (Lighthouse's phone settings); every task 4 times as
// slow as on the computer running this, which each result records (bench: its processor, cores and
// Chromium), since a faster computer makes a faster toaster; a fresh browser for every load, no
// service worker. For the home page and Dixie_and_Vegas.article: seconds to the load event and
// kilobytes over the wire until 1.5 s after it, the median of three loads (one, when a load takes
// over 20 s). Dixie_and_Vegas.article has lived at three addresses; the first that answers is
// measured, and before 2024 it wasn't written yet.
// Each load's bytes are also split by kind (page, styles, scripts, fonts, images, data) and its
// requests counted, the median load's kept: chart.mjs draws the home page's as the scoreboard at the
// top of the post, each version at its lightest.
// Serve the copy with serve.mjs, which compresses as GitHub Pages does.
// build/metrics/history.sh runs this on past days; chart.mjs draws it.
import { createRequire } from 'node:module';
import os from 'node:os';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = process.argv[2];
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });

async function slowPhone(path) {
    const ctx = await browser.newContext({ ...devices['Moto G4'], serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0, requests = 0;
    const by = { page: 0, styles: 0, scripts: 0, fonts: 0, images: 0, data: 0 }, kindOf = new Map();
    cdp.on('Network.responseReceived', (e) => {
        const { type } = e, { url, mimeType: mime = '' } = e.response;
        kindOf.set(e.requestId, type === 'Document' ? 'page' : /css/.test(mime) ? 'styles' : /javascript|ecmascript/.test(mime) ? 'scripts'
            : /font|woff|ttf|otf/.test(mime) || /\.(woff2?|ttf|otf)(\?|$)/.test(url) ? 'fonts' : /^image\//.test(mime) ? 'images' : 'data');
    });
    cdp.on('Network.loadingFinished', (e) => {
        bytes += e.encodedDataLength;
        if (!kindOf.has(e.requestId)) return; // a data: URL, or one the cache answered without asking
        by[kindOf.get(e.requestId)] += e.encodedDataLength;
        requests++;
    });
    const t0 = Date.now();
    let ok = true;
    try { ok = (await page.goto(BASE + path, { waitUntil: 'load', timeout: 240000 })).status() === 200; } catch { ok = false; }
    const ms = Date.now() - t0;
    await page.waitForTimeout(1500); // late requests still count toward the download
    await ctx.close();
    for (const k in by) by[k] = Math.round(by[k] / 1024);
    return { ok, ms, kb: bytes / 1024, requests, by };
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
async function exists(path) {
    const r = await fetch(BASE + path).catch(() => null);
    return r?.status === 200;
}

const out = { bench: { cpu: os.cpus()[0].model, cores: os.cpus().length, chromium: browser.version() } };
for (const [key, paths] of [['home', ['/']], ['article', ['/blog/dixie_and_vegas/en/', '/blog/dixie_and_vegas.html', '/dixie_and_vegas.html']]]) {
    let path = null;
    for (const p of paths) if (await exists(p)) { path = p; break; }
    if (!path) continue;
    const runs = [await slowPhone(path)];
    if (runs[0].ms < 20000) runs.push(await slowPhone(path), await slowPhone(path));
    const kb = median(runs.map((r) => r.kb)), mid = runs.find((r) => r.kb === kb);
    out[key] = { path, ok: runs.every((r) => r.ok), s: median(runs.map((r) => r.ms)) / 1000, kb: Math.round(kb), requests: mid.requests, by: mid.by };
}
console.log(JSON.stringify(out));
await browser.close();
