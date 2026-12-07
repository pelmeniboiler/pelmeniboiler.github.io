// build/metrics/measure.mjs — measure one built copy of the site, as the 27 Kislev 5787 review did.
//
//   node build/metrics/measure.mjs http://localhost:8790     → one line of JSON
//
// Speed and size: the home page and Dixie and Vegas on a slow phone (Moto G4, slow 3G: 150 ms,
// 1.6 Mbit/s down; its processor slowed 4×), no service worker; seconds to the load event and
// kilobytes over the wire, the median of three loads. Accessibility: the rules axe-core breaks on
// six pages, counted per page. build/metrics/history.sh runs this on past days; chart.mjs draws it.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const BASE = process.argv[2];
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });

async function slowPhone(path) {
    const ctx = await browser.newContext({ ...devices['Moto G4'], serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
    const t0 = Date.now();
    let ok = true;
    try { ok = (await page.goto(BASE + path, { waitUntil: 'load', timeout: 90000 })).status() === 200; } catch { ok = false; }
    const ms = Date.now() - t0;
    await page.waitForTimeout(1500); // late requests still count toward the download
    await ctx.close();
    return { ok, ms, kb: bytes / 1024 };
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const out = {};
for (const [key, path] of [['home', '/'], ['article', '/blog/dixie_and_vegas/en/']]) {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await slowPhone(path));
    out[key] = { ok: runs.every((r) => r.ok), s: median(runs.map((r) => r.ms)) / 1000, kb: Math.round(median(runs.map((r) => r.kb))) };
}
out.axe = 0;
out.axePages = {};
for (const path of ['/', '/blog/', '/404.html', '/blog/dixie_and_vegas/en/', '/blog/sunshine/en/', '/blog/this-blog-now-supports-rss/en/']) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
    try {
        if ((await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 })).status() !== 200) { out.axePages[path] = 'missing'; continue; }
        await page.waitForTimeout(1500);
        await page.addScriptTag({ content: axe });
        const broken = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => v.id));
        out.axePages[path] = broken;
        out.axe += broken.length;
    } catch { out.axePages[path] = 'error'; } finally { await page.close(); }
}
console.log(JSON.stringify(out));
await browser.close();
