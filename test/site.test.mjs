// test/site.test.mjs
// Browser smoke tests for the built site. Run `npm run build` first, then
// `npm test`. Drives real headless Chromium (Playwright) against a throwaway
// local server and asserts the behaviors we've shipped keep working:
// language routing, no-clobber hydration, favicon theming, e-ink dithering,
// offline PWA, share, print, zine, canonical links, the notify bell, etc.
//
// CHROMIUM_PATH env var overrides the browser binary (useful in sandboxes);
// otherwise Playwright's own installed Chromium is used.

import { chromium, devices } from 'playwright';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AsyncLocalStorage } from 'node:async_hooks';

// Tests run against the built site (npm run build), not the sources.
const ROOT = path.join(process.cwd(), '_site');
const PORT = 8123;
const BASE = `http://localhost:${PORT}`;

const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.xml': 'application/xml', '.ogg': 'audio/ogg', '.woff2': 'font/woff2',
    '.ttf': 'font/ttf', '.otf': 'font/otf',
};

function startServer() {
    const server = http.createServer(async (req, res) => {
        try {
            let urlPath = decodeURIComponent(new URL(req.url, BASE).pathname);
            if (urlPath.endsWith('/')) urlPath += 'index.html';
            const filePath = path.join(ROOT, path.normalize(urlPath).replace(/^([/\\])+/, ''));
            if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
            const data = await fs.readFile(filePath);
            res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
            res.end(data);
        } catch {
            res.writeHead(404); res.end('not found');
        }
    });
    return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

// Each test below is a block of its own (its own browser context, nothing shared but the browser and the server),
// so they run side by side, TEST_JOBS at a time (TEST_JOBS=1: one after another, as they used to). They mostly
// wait on pages, not the processor: twice the cores is the default. Each block's lines are printed together,
// in the file's order, whatever order they finish in. slow: started first, so the longest don't finish last.
let pass = 0, fail = 0;
const lines = new AsyncLocalStorage();
const ok = (cond, msg) => {
    (cond ? pass++ : fail++);
    const line = `${cond ? '✅' : '❌'} ${msg}`, mine = lines.getStore();
    mine ? mine.push(line) : console.log(line);
};
const tests = [];
const test = (fn, { slow = false } = {}) => tests.push({ fn, slow, at: tests.length, line: new Error().stack.split('\n')[2]?.match(/:(\d+):\d+\)?$/)?.[1] });
async function run() {
    const jobs = Math.max(1, Number(process.env.TEST_JOBS) || os.availableParallelism() * 2);
    // TEST_ONLY=1234,2050: only the tests that start on those lines (TEST_TIMES lists them), each as many times as named.
    if (process.env.TEST_ONLY) {
        const want = process.env.TEST_ONLY.split(',');
        tests.splice(0, tests.length, ...want.flatMap((l) => tests.filter((t) => t.line === l)).map((t, at) => ({ ...t, at })));
    }
    const queue = [...tests].sort((a, b) => b.slow - a.slow || a.at - b.at);
    const out = tests.map(() => null);
    let shown = 0;
    const show = () => { for (; shown < tests.length && out[shown]; shown++) out[shown].forEach((l) => console.log(l)); };
    await Promise.all(Array.from({ length: Math.min(jobs, tests.length) }, async () => {
        for (let t; (t = queue.shift());) {
            const mine = [], t0 = Date.now();
            try { await lines.run(mine, t.fn); } catch (e) { fail++; mine.push(`❌ threw: ${e?.stack || e}`); }
            t.ms = Date.now() - t0; t.first = mine[0];
            out[t.at] = mine; show();
        }
    }));
    // TEST_TIMES=1: the slowest tests, to see what holds the run up.
    if (process.env.TEST_TIMES) {
        console.log('\nSlowest:');
        [...tests].sort((a, b) => b.ms - a.ms).slice(0, 15).forEach((t) => console.log(`${(t.ms / 1000).toFixed(1).padStart(6)} s  line ${t.line}  ${(t.first || '').slice(0, 90)}`));
    }
    await browser.close();
    server.close();
}
// The theme's dialogs (scripts/native.js) in place of the browser's: answer every one OK, typing `text`
// into a prompt first, as p.on('dialog', (d) => d.accept(text)) did for the browser's.
const acceptDialogs = (p, text) => p.addInitScript((t) => {
    new MutationObserver(() => {
        const d = document.querySelector('.pel-dialog:not([data-answered])'); if (!d) return;
        d.dataset.answered = '1'; const i = d.querySelector('input'); if (i && t != null) i.value = t;
        setTimeout(() => d.querySelector('.pel-buttons button:last-child').click(), 0);
    }).observe(document, { childList: true, subtree: true });
}, text ?? null);

const server = await startServer();
const chrome = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
});
// Every page notes when the site says it is ready (the module loader's modulesLoaded, settings' translationsReady),
// so settled() below can wait for that rather than for a fixed time.
const MARKS = () => {
    document.addEventListener('modulesLoaded', () => { window.__pbModules = true; });
    document.addEventListener('translationsReady', () => { window.__pbWords = true; });
};
const browser = {
    newContext: async (o) => { const c = await chrome.newContext(o); await c.addInitScript(MARKS); return c; },
    newPage: async (o) => { const p = await chrome.newPage(o); await p.addInitScript(MARKS); return p; },
    close: () => chrome.close(),
};
// A first visit is in e-ink (scripts/theme-loader.js). A test of colour (LCD) mode starts there with this: colour unless
// the test, or the page, has already saved a mode, so a switch to e-ink and a reload stay in e-ink.
const colour = (c) => c.addInitScript(() => { try { if (!localStorage.getItem('pelmeniboiler-mode')) localStorage.setItem('pelmeniboiler-mode', 'lcd'); } catch (_) {} }).then(() => c);
// The page as a reader gets it: loaded; its scripts in and wired, and its words in, where the page has the module
// loader; its fonts in; and nothing more on its way for half a second (Playwright's networkidle). Each step gives
// up after 10 s, and the test's own check then says what was missing.
const settled = async (p) => {
    await p.waitForLoadState('load').catch(() => {});
    await p.waitForFunction(() => !document.querySelector('script[src*="module-loader"]') || (window.__pbModules && window.__pbWords), null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))).catch(() => {});
    await p.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
};
// Waits until fn (run in the page) returns something truthy, for up to 5 s; the check that follows reads the state.
const until = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 5000 }).catch(() => {});
// Two frames: what a click or a key does is drawn by then (for effects that wait on something, use until).
const frame = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
// The clipboard once something is in it (up to 5 s).
const clipboardFilled = (p) => p.evaluate(async () => { for (let i = 0; i < 50 && !(await navigator.clipboard.readText()); i++) await new Promise((r) => setTimeout(r, 100)); });

{
    // ============ HUB ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await page.waitForSelector('#blog-posts-list a[data-slug]', { timeout: 10000 });

        const href = await page.getAttribute('#blog-posts-list a[data-slug="sunshine"]', 'href');
        ok(href === '/blog/sunshine/en/', `Hub: sunshine link defaults to English page (got ${href})`);

        const cardCount = await page.locator('#blog-posts-list .blog-post').count();
        ok(cardCount >= 6, `Hub: blog list is baked static HTML (${cardCount} cards)`);

        await page.evaluate(() => document.querySelector('.filter-btn[data-keyword="Photos"]').click());
        const hidden = await page.evaluate(() => {
            const card = document.querySelector('#blog-posts-list a[data-slug="sunshine"]')?.closest('.blog-post');
            return card && getComputedStyle(card).display === 'none';
        });
        ok(hidden, 'Hub: keyword filter hides non-matching cards');
        await page.evaluate(() => document.querySelector('.filter-btn[data-keyword="All"]').click());

        const dateText = (await page.textContent('#blog-posts-list .post-date'))?.trim();
        ok(/57\d\d/.test(dateText), `Hub: dates render Anno Mundi (got "${dateText}")`);

        const about = await page.evaluate(() => document.querySelector('[data-key="about_p"]')?.textContent || '');
        ok(about.startsWith('Interlinked interdisciplinary'), `Hub: inter-wordplay about text baked (got "${about.slice(0, 40)}…")`);

        await page.evaluate(() => document.querySelector('.custom-dropdown-item[data-value="ja"]').click());
        await page.waitForFunction(() =>
            document.querySelector('#blog-posts-list a[data-slug="sunshine"]')?.getAttribute('href') === '/blog/sunshine/ja/',
            { timeout: 10000 }).catch(() => {});
        const jaHref = await page.getAttribute('#blog-posts-list a[data-slug="sunshine"]', 'href');
        ok(jaHref === '/blog/sunshine/ja/', `Hub: switching to JA re-points links (got ${jaHref})`);
        const jaDate = (await page.textContent('#blog-posts-list .post-date'))?.trim();
        ok(/令和|平成/.test(jaDate), `Hub: JA dates use the imperial era (got "${jaDate}")`);
        await ctx.close();
    });

    // ============ ARTICLE (fully baked, no demos) ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        let locReqs = 0;
        page.on('request', (r) => { if (r.url().includes('/localization/')) locReqs++; });

        await page.goto(`${BASE}/blog/sunshine/ja/`, { waitUntil: 'load' });
        await settled(page);
        ok(locReqs === 0, `Article JA (no demos): zero localization fetches (got ${locReqs})`);

        const h1 = (await page.textContent('#title'))?.trim();
        ok(/[぀-ヿ一-鿿]/.test(h1 || ''), `Article JA: heading stays Japanese (got "${h1}")`);
        ok(await page.getAttribute('html', 'lang') === 'ja', 'Article JA: <html lang> is ja');

        const chrome = await page.evaluate(() => document.querySelector('[data-key="win_settings_title"]')?.innerHTML || '');
        ok(/システム/.test(chrome), 'Article JA: baked settings chrome is localized');

        await page.evaluate(() => document.querySelector('.custom-dropdown-item[data-value="en"]').click());
        await page.waitForURL('**/blog/sunshine/en/', { timeout: 10000 }).catch(() => {});
        ok(new URL(page.url()).pathname === '/blog/sunshine/en/', `Article: language switch NAVIGATES (${page.url()})`);
        await ctx.close();
    });

    // ============ RTL + demo pages still fetch ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        let locReqs = 0;
        page.on('request', (r) => { if (r.url().includes('/localization/')) locReqs++; });
        await page.goto(`${BASE}/blog/graflect/he/`, { waitUntil: 'load' });
        await settled(page);
        ok(await page.getAttribute('html', 'dir') === 'rtl', 'Article HE: <html dir> is rtl');
        ok(locReqs > 0, `Article with demos: DOES fetch localization (got ${locReqs})`);
        await ctx.close();
    });

    // ============ E-INK: theme lock + true dithering ============
    test(async () => {
        const ctx = await browser.newContext();
        await ctx.addInitScript(() => {
            localStorage.setItem('pelmeniboiler-mode', 'eink');
            localStorage.setItem('pelmeniboiler-theme', 'light');
        });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await settled(page);

        const funkyDisabled = await page.evaluate(() =>
            document.querySelector('input[name="theme"][value="funky"]')?.disabled === true);
        ok(funkyDisabled, 'E-ink on load: colour presets disabled without toggling');

        await page.waitForFunction(() => document.querySelector('article.content img.dithered'), { timeout: 10000 }).catch(() => {});
        const dither = await page.evaluate(() => {
            const img = document.querySelector('article.content img.dithered');
            if (!img) return null;
            const c = document.createElement('canvas');
            const w = c.width = Math.min(200, img.naturalWidth); const h = c.height = Math.min(200, img.naturalHeight);
            const x = c.getContext('2d'); x.drawImage(img, 0, 0);
            const d = x.getImageData(0, 0, w, h).data;
            let bw = 0, other = 0;
            for (let i = 0; i < d.length; i += 4) {
                const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
                if ((r === g && g === b) && (r < 8 || r > 247)) bw++; else other++;
            }
            return { bw, other, src: img.currentSrc || img.src };
        });
        ok(dither && /\/img\/photos\/.+-eink\.png$/.test(dither.src) && dither.bw > dither.other * 20,
            `E-ink: photos use the build-time 1-bit dither (bw=${dither?.bw}, other=${dither?.other}, src=${dither?.src.split('/').pop()})`);
        await ctx.close();
    });

    // ============ FAVICON theming ============
    test(async () => {
        const ctx = await browser.newContext();
        await ctx.addInitScript(() => {
            localStorage.setItem('pelmeniboiler-mode', 'eink');
            localStorage.setItem('pelmeniboiler-theme', 'dark');
        });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await page.waitForFunction(() =>
            document.getElementById('dynamic-favicon')?.getAttribute('href')?.startsWith('data:image/png'),
            { timeout: 5000 }).catch(() => {});
        const fav = await page.evaluate(async () => {
            const href = document.getElementById('dynamic-favicon')?.getAttribute('href') || '';
            if (!href.startsWith('data:image/png')) return null;
            const img = new Image();
            await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = href; });
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
            const x = c.getContext('2d'); x.drawImage(img, 0, 0);
            const d = x.getImageData(0, 0, c.width, c.height).data;
            let dark = 0, light = 0;
            for (let i = 0; i < d.length; i += 4) {
                const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
                if (l < 96) dark++; else if (l > 160) light++;
            }
            return { dark, light };
        });
        ok(fav && fav.dark > 50 && fav.light > 50, `Favicon (dark theme): dark tile + light logo (${JSON.stringify(fav)})`);
        await ctx.close();
    });

    // ============ PRINT styles ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await page.emulateMedia({ media: 'print' });
        const r = await page.evaluate(() => ({
            nav: getComputedStyle(document.querySelector('#nav-window')).display,
            pos: getComputedStyle(document.querySelector('#gallery-window')).position,
        }));
        ok(r.nav === 'none' && r.pos === 'static', `Print: chrome hidden, article reflows (${JSON.stringify(r)})`);
        await ctx.close();
    });

    // ============ SHARE PICTURES (the blog list's square, for link previews and the feeds) ============
    test(async () => {
        const manifest = JSON.parse(await fs.readFile(path.join(ROOT, 'blog/blog-manifest.json'), 'utf-8'));
        const feed = await fs.readFile(path.join(ROOT, 'rss/en/feed.xml'), 'utf-8');
        const bad = [];
        for (const p of manifest) {
            const pic = p.share && `https://pelmeniboiler.github.io${p.share}`;
            const exists = p.share && await fs.access(path.join(ROOT, p.share)).then(() => true, () => false);
            const head = await fs.readFile(path.join(ROOT, 'blog', p.slug, 'en', 'index.html'), 'utf-8').catch(() => '');
            const inFeed = feed.includes(`<media:thumbnail url="${pic}"`) && feed.includes(`<enclosure url="${pic}"`);
            if (!exists || !head.includes(`<meta property="og:image" content="${pic}">`) || !inFeed) bad.push(p.slug);
        }
        ok(manifest.length > 0 && bad.length === 0, `Share pictures: every post's square is its og:image and its feed thumbnail (missing: ${bad.join(', ') || 'none'})`);
    });

    // ============ .NAV TITLES (three lines at most, no word cut; subheadings wrap under themselves) ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        const res = [];
        for (const [w, slug] of [[1280, 'you-should-sometimes-tell-time-using-proportional-hours/en'], [1280, 'the-glyphs-no-monochrome-emoji-font-dare-touch/en'],
            [1280, 'you-should-sometimes-tell-time-using-proportional-hours/gt'], [390, 'you-should-sometimes-tell-time-using-proportional-hours/en'],
            [1280, 'this-blog-now-supports-rss/en']]) {
            await page.setViewportSize({ width: w, height: 800 });
            await page.goto(`${BASE}/blog/${slug}/`, { waitUntil: 'load' });
            await settled(page);
            if (w < 769) { await page.click('#nav-window'); await frame(page); }
            res.push(await page.evaluate(() => {
                const h = document.querySelector('#nav-window li > h1'), cs = getComputedStyle(h);
                const sub = [...document.querySelectorAll('#nav-window li > a[style*="--indent"]')];
                return { lines: Math.round(h.getBoundingClientRect().height / parseFloat(cs.lineHeight)), size: parseFloat(cs.fontSize),
                    cut: h.scrollWidth > h.clientWidth + 1, emsp: sub.some((a) => a.textContent.includes('\u2003')), subs: sub.length };
            }));
        }
        ok(res.every((r) => r.lines <= 3 && !r.cut && !r.emsp) && res[4].size === 32 && res[0].size < 32 && res[0].subs > 0,
            `.nav titles: three lines at most, no word cut, a short one at full size; subheadings indented by margin (${JSON.stringify(res)})`);
        await ctx.close();
    });

    // ============ SHARE (single chain button, copies highlight link) ============
    test(async () => {
        const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await settled(page);
        const btns = await page.locator('#gallery-window .title-bar .share-titlebar-btn').count();
        ok(btns === 1, `Share: exactly one titlebar share button (got ${btns})`);
        await page.evaluate(() => {
            const el = document.querySelector('article.content p');
            const r = document.createRange(); r.selectNodeContents(el);
            const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        });
        await page.waitForSelector('#share-copy-url-btn', { state: 'visible', timeout: 3000 });
        await page.click('#share-copy-url-btn');
        await clipboardFilled(page);
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        ok(clip.startsWith(`${BASE}/blog/sunshine/en/#highlight=`), `Share: chain button copies precise highlight link, no ?l= (${clip})`);
        await ctx.close();
    });

    // Share's other half (share-tools.js, drawing highlights) waits until it's wanted: not fetched with the
    // page nor by the share button, which copies the page link itself; a #highlight= link still draws its
    // highlight on arrival.
    test(async () => {
        const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
        const page = await ctx.newPage();
        const got = [];
        page.on('request', (r) => { if (/share-tools\.js/.test(r.url())) got.push(r.url()); });
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await settled(page);
        const atLoad = got.length;
        await page.hover('#gallery-window .share-titlebar-btn');
        await page.waitForTimeout(400);
        const onHover = got.length;
        await page.click('#gallery-window .share-titlebar-btn');
        await clipboardFilled(page);
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        const key = await page.$eval('article.content p[data-key]', (p) => p.dataset.key);
        await ctx.close();
        const c2 = await browser.newContext();
        const p2 = await c2.newPage();
        const heFonts = [];
        p2.on('request', (r) => { const m = r.url().match(/FrankRuhl[^/?]*\.woff2/); if (m) heFonts.push(m[0]); });
        await p2.goto(`${BASE}/blog/sunshine/en/#highlight=${key},0,12`, { waitUntil: 'load' });
        await p2.waitForSelector('.shared-highlight', { timeout: 5000 }).catch(() => {});
        const lit = await p2.$$eval('.shared-highlight', (s) => s.map((x) => x.textContent.length));
        await c2.close();
        ok(atLoad === 0 && onHover === 0 && clip === `${BASE}/blog/sunshine/en/` && lit.length === 1 && lit[0] === 12,
            `Share: its tools load only for a highlight, the page button copies the page link, a highlight link draws (${JSON.stringify({ atLoad, onHover, clip, lit })})`);
    });

    // The body font comes in slices: an English page fetches the Latin one and the tray clock's few
    // Hebrew letters, never the whole font, all of its Hebrew or the rest; a Hebrew page preloads
    // Latin and Hebrew, draws its Hebrew in FrankRuhl, and needs no tray slice. A saved theme and mode still take hold with the settings
    // window shut.
    test(async () => {
        const c = await browser.newContext();
        await c.addInitScript(() => { localStorage.setItem('pelmeniboiler-mode', 'lcd'); localStorage.setItem('pelmeniboiler-theme', 'techelet'); });
        const p = await c.newPage();
        const fonts = [];
        p.on('request', (r) => { const m = r.url().match(/FrankRuhl[^/?]*\.woff2/); if (m) fonts.push(m[0]); });
        await p.goto(`${BASE}/blog/dixie_and_vegas/en/`, { waitUntil: 'load' });
        await settled(p);
        const state = await p.evaluate(() => ({
            tray: !!document.getElementById('tray-clock') && /FrankRuhlTray/.test(getComputedStyle(document.getElementById('tray-clock')).fontFamily) && document.fonts.check('13px FrankRuhlTray', 'א׳'),
            theme: document.documentElement.classList.contains('techelet-mode'),
            lcd: document.documentElement.classList.contains('lcd-mode'),
            settingsShut: !document.getElementById('settings-window') || getComputedStyle(document.getElementById('settings-window')).display === 'none',
        }));
        await c.close();
        const c2 = await browser.newContext();
        const p2 = await c2.newPage();
        const heFonts = [];
        p2.on('request', (r) => { const m = r.url().match(/FrankRuhl[^/?]*\.woff2/); if (m) heFonts.push(m[0]); });
        await p2.goto(`${BASE}/blog/dixie_and_vegas/he/`, { waitUntil: 'load' });
        await settled(p2);
        const he = await p2.evaluate(() => ({
            preloads: [...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => l.getAttribute('href').split('/').pop()),
            drawn: document.fonts.check('16px FrankRuhl', 'שלום') && [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'FrankRuhl' && f.status === 'loaded' && /5D0/.test(f.unicodeRange)),
        }));
        await c2.close();
        ok(fonts.includes('FrankRuhl-latin.woff2') && fonts.includes('FrankRuhl-tray.woff2') && state.tray
            && !fonts.includes('FrankRuhl.woff2') && !fonts.includes('FrankRuhl-hebrew.woff2') && !fonts.includes('FrankRuhl-rest.woff2')
            && !heFonts.includes('FrankRuhl-tray.woff2') && he.preloads.includes('FrankRuhl-latin.woff2') && he.preloads.includes('FrankRuhl-hebrew.woff2') && he.drawn
            && state.theme && state.lcd && state.settingsShut,
        `Body font in slices, by the page's language; a saved theme holds with settings shut (${JSON.stringify({ fonts, heFonts, he, state })})`);
    });

    // A first visit is in e-ink, light or dark as the OS is; a reader who chose colour stays in colour, with their theme.
    test(async () => {
        const visit = async (o, saved) => {
            const c = await browser.newContext({ viewport: { width: 1200, height: 900 }, ...o });
            if (saved) await c.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, saved);
            const p = await c.newPage(); await p.goto(`${BASE}/index.html`, { waitUntil: 'load' }); await settled(p);
            const r = await p.evaluate(() => ({ cl: document.documentElement.className, toggle: document.getElementById('eink-toggle')?.checked }));
            await c.close(); return r;
        };
        const first = await visit({}), dark = await visit({ colorScheme: 'dark' }), chose = await visit({}, { 'pelmeniboiler-mode': 'lcd', 'pelmeniboiler-theme': 'techelet' });
        const has = (r, ...k) => k.every((x) => r.cl.split(' ').includes(x));
        ok(has(first, 'eink-mode', 'light-mode') && first.toggle === true && has(dark, 'eink-mode', 'dark-mode') && has(chose, 'lcd-mode', 'techelet-mode') && chose.toggle === false,
            `A first visit is in e-ink, dark if the OS is; colour once chosen stays (${JSON.stringify({ first, dark, chose })})`);
    });

    // The zmanim clock and the e-ink ditherer load only when wanted. A phone in colour fetches
    // neither; opening the clock from the start menu loads it and it runs; switching to e-ink
    // loads the ditherer, which dithers the photos at once. A wide screen, whose tray shows the
    // clock, loads it with the page and the tray tells Hebrew time.
    test(async () => {
        const c = await colour(await browser.newContext({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true }));
        const p = await c.newPage();
        const got = [];
        p.on('request', (r) => { const m = r.url().match(/(zman-clock|eink-dither)\.js/); if (m) got.push(m[1]); });
        await p.goto(`${BASE}/blog/dixie_and_vegas/en/`, { waitUntil: 'load' });
        await p.waitForFunction(() => document.querySelector('.start-menu .window-list li'), null, { timeout: 8000 }).catch(() => {});
        await settled(p);
        const atLoad = [...got];
        await p.click('.start-button');
        const item = p.locator('.start-menu .window-list li', { hasText: 'shaon' }).first();
        await item.click().catch(() => {});
        await p.waitForFunction(() => /\d/.test(document.getElementById('zman-chalakim')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
        const clock = await p.evaluate(() => ({
            open: getComputedStyle(document.getElementById('zman-clock-window')).display !== 'none',
            chalakim: document.getElementById('zman-chalakim')?.textContent || '',
        }));
        await p.evaluate(() => document.getElementById('eink-toggle')?.click());
        await p.waitForFunction(() => document.querySelector('img.dithered'), null, { timeout: 8000 }).catch(() => {});
        const dithered = await p.locator('img.dithered').count();
        await c.close();
        const w = await colour(await browser.newContext({ viewport: { width: 1280, height: 800 } }));
        const wp = await w.newPage();
        const wideGot = [];
        wp.on('request', (r) => { const m = r.url().match(/(zman-clock|eink-dither)\.js/); if (m) wideGot.push(m[1]); });
        await wp.goto(`${BASE}/blog/dixie_and_vegas/en/`, { waitUntil: 'load' });
        await wp.waitForFunction(() => /[א-י]׳/.test(document.getElementById('tray-clock')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
        const tray = await wp.textContent('#tray-clock');
        await w.close();
        ok(atLoad.length === 0 && got.includes('zman-clock') && clock.open && /\d/.test(clock.chalakim)
            && got.includes('eink-dither') && dithered > 0
            && wideGot.includes('zman-clock') && !wideGot.includes('eink-dither') && /[א-י]׳/.test(tray),
        `Clock and ditherer load when wanted (${JSON.stringify({ atLoad, got, clock, dithered, wideGot, tray })})`);
    });

    // ============ ZINE ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/zine/en/`, { waitUntil: 'load' });
        const arts = await page.locator('.zine-article').count();
        const firstDateAfterCover = await page.evaluate(() => document.querySelector('.zine-article .post-date')?.textContent || '');
        ok(arts >= 6, `Zine: contains all articles (${arts})`);
        ok(/57\d\d/.test(firstDateAfterCover), `Zine: Anno Mundi dates (got "${firstDateAfterCover}")`);
        const jaZine = await page.goto(`${BASE}/zine/ja/`, { waitUntil: 'load' });
        ok(jaZine.ok() && await page.getAttribute('html', 'lang') === 'ja', 'Zine: per-language editions exist');
        await ctx.close();
    });

    // ============ CANONICAL on legacy flat pages ============
    test(async () => {
        const html = await fs.readFile(path.join(ROOT, 'blog/sunshine.html'), 'utf-8');
        const m = html.match(/<link rel="canonical" href="([^"]+)"/);
        ok(m && m[1].endsWith('/blog/sunshine/en/'), `Legacy page canonical → per-language URL (got ${m && m[1]})`);
    });

    // ============ SELYODKA: the font's own characters stay in the font ============
    // Its arrows and maths (← → ⇒ ≠ ≤ …) are in the emoji baker's range; in the inventory and the specimen they're
    // Selyodka's, not the site's emoji pictures, at build or after the scripts run.
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/blog/selyodka/en/`, { waitUntil: 'load' });
        await settled(page);
        const s = await page.evaluate(() => ({
            chars: document.querySelectorAll('.font-inventory-block span').length,
            arrows: [...document.querySelectorAll('.font-inventory-block')].some((b) => /[←→⇒≠≤]/.test(b.textContent)),
            baked: document.querySelectorAll('.font-inventory .emoji, .selyodka-specimen .emoji').length,
        }));
        ok(s.chars > 300 && s.arrows && s.baked === 0, `Selyodka: its inventory's arrows and maths are set in the font, not as emoji (${JSON.stringify(s)})`);
        await ctx.close();
    });

    // ============ NOTIFY BELL (dev-forced standalone) ============
    test(async () => {
        const ctx = await browser.newContext({ permissions: ['notifications'] });
        await ctx.addInitScript(() => localStorage.setItem('pelmeniboiler-force-bell', '1'));
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await page.waitForSelector('#notify-bell-btn', { timeout: 5000 }).catch(() => {});
        ok(await page.locator('#notify-bell-btn').count() === 1, 'Bell: appears in (forced) standalone mode');

        await page.click('#notify-bell-btn');
        const rows = await page.locator('.notify-dropdown .notify-row').count();
        ok(rows >= 3, `Bell: dropdown offers All + categories (${rows} rows)`);

        await page.check('#notify-enabled');
        // The worker writes the prefs and the baseline of seen posts: wait for both (a busy machine takes longer than 800 ms).
        await page.evaluate(async () => {
            const cache = await caches.open('pelmeniboiler-meta');
            for (let i = 0; i < 50 && !((await cache.match('/notify-prefs')) && (await cache.match('/notify-seen'))); i++) await new Promise((r) => setTimeout(r, 200));
        });
        const prefs = await page.evaluate(async () => {
            const cache = await caches.open('pelmeniboiler-meta');
            const hit = await cache.match('/notify-prefs');
            return hit ? await hit.json() : null;
        });
        ok(prefs && prefs.enabled === true, `Bell: prefs reach the service worker store (${JSON.stringify(prefs)})`);

        // Baseline was written on enable; simulate a NEW post by removing one
        // from "seen", ask the worker to check, and expect seen to be restored.
        const recheck = await page.evaluate(async () => {
            const cache = await caches.open('pelmeniboiler-meta');
            const seen = await (await cache.match('/notify-seen')).json();
            const removed = seen.slice(1);
            await cache.put('/notify-seen', new Response(JSON.stringify(removed)));
            const reg = await navigator.serviceWorker.ready;
            reg.active.postMessage({ type: 'check-new-posts' });
            // Poll rather than sleep a fixed 1.2 s: CI runners are slower than a laptop.
            let after = removed;
            for (let i = 0; i < 50 && after.length !== seen.length; i++) {
                await new Promise((r) => setTimeout(r, 200));
                after = await (await cache.match('/notify-seen')).json();
            }
            return { before: seen.length, mid: removed.length, after: after.length };
        });
        ok(recheck.after === recheck.before, `Bell: worker detects new posts and re-baselines (${JSON.stringify(recheck)})`);
        await ctx.close();
    });

    // ============ BELL ABSENT in a normal tab ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(page);
        ok(await page.locator('#notify-bell-btn').count() === 0, 'Bell: hidden in a plain browser tab');
        await ctx.close();
    });

    // ============ THEMED MANIFEST (icon follows theme at install time) ============
    test(async () => {
        const ctx = await browser.newContext();
        await ctx.addInitScript(() => {
            localStorage.setItem('pelmeniboiler-mode', 'lcd');
            localStorage.setItem('pelmeniboiler-theme', 'techelet');
        });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        const mhref = await page.getAttribute('link[rel="manifest"]', 'href');
        ok(mhref === '/manifest-techelet.json', `Manifest follows theme (got ${mhref})`);
        const mResp = await page.evaluate(async () => (await fetch('/manifest-techelet.json')).json());
        ok(mResp.theme_color === '#4169E1' && mResp.icons[0].src.includes('techelet'),
            `Techelet manifest carries themed colours + icons (${mResp.theme_color})`);
        await ctx.close();
    });

    // ============ Windows are drawn once, in place (no layout shift) ============
    // pbArrange (theme-loader.js) arranges them before the first paint; they used to be drawn
    // at their CSS spots and pushed apart seconds later. The Hebrew visitor waits for the
    // hub's translation instead, and every visitor for web fonts still on their way (here held
    // back 800 ms). Same arrangement either way: nothing overlaps.
    for (const [w, h, locale, slowFonts] of [[1366, 768, 'en-US'], [800, 600, 'en-US'], [1366, 768, 'he-IL'], [1280, 800, 'en-US', true]]) test(async () => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale });
        if (slowFonts) await ctx.route(/\.woff2?(\?|$)/, async (route) => { await new Promise((res) => setTimeout(res, 800)); route.continue(); });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
            window.__cls = 0;
            new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
        });
        await page.goto(`${BASE}/`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.documentElement.classList.contains('pb-tray-ready'));
        await settled(page);
        const r = await page.evaluate(() => {
            const open = [...document.querySelectorAll('#desktop > .window')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.getBoundingClientRect());
            const overlaps = open.filter((a, i) => open.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
            return { cls: +window.__cls.toFixed(4), open: open.length, overlaps };
        });
        ok(r.cls < 0.001 && r.open >= 3 && r.overlaps === 0, `Hub at ${w}×${h} (${locale}${slowFonts ? ', slow fonts' : ''}): windows drawn once, in place (${JSON.stringify(r)})`);
        await ctx.close();
    });

    // ============ SOFRUT multiplex (no page scroll on wide screens) ============
    test(async () => {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/tools/sofrut.html`, { waitUntil: 'load' });
        await settled(page);
        const r = await page.evaluate(() => ({
            display: getComputedStyle(document.querySelector('.forge')).display,
            pageScroll: document.scrollingElement.scrollHeight - window.innerHeight,
            panes: document.querySelectorAll('.forge > .window').length,
        }));
        ok(r.display === 'grid' && r.panes === 6 && r.pageScroll <= 1,
            `Sofrut: 6 panes multiplexed in a grid, no page scroll (${JSON.stringify(r)})`);
        await ctx.close();
    });

    // ============ APP LIBRARY (baked) ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        const lib = await page.evaluate(() => {
            const demosFolder = document.querySelector('#app-library .app-folder-demos');
            return {
                exists: !!document.getElementById('app-library'),
                // hoi4 folder: a top-level folder that isn't the demos container.
                hoiItems: [...document.querySelectorAll('#app-library .app-folder .app-list a')]
                    .filter((a) => !a.closest('.app-folder-demos')).length,
                // demos.from.articles: each host article is its own nested folder.
                demoArticleFolders: demosFolder ? demosFolder.querySelectorAll('.app-folder').length : 0,
                demos: demosFolder ? demosFolder.querySelectorAll('.app-list a').length : 0,
                workbench: document.getElementById('app-library').textContent.includes('graflect.workbench'),
            };
        });
        ok(lib.exists && lib.hoiItems === 2 && lib.demoArticleFolders >= 1 && lib.demos >= 3 && !lib.workbench,
            `App library: hoi4 folder + per-article demo folders, graflect.workbench suppressed (${JSON.stringify(lib)})`);
        await ctx.close();
    });

    // ============ TRAY: minimized windows + calendar clock ============
    test(async () => {
        const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(page);

        const clock = (await page.textContent('#tray-clock').catch(() => '')) || '';
        ok(/57\d\d/.test(clock) && /[א-ת]{1,2}׳/.test(clock) && /ח/.test(clock) && !/\d{2}:\d{2}/.test(clock),
            `Tray clock: Anno Mundi date + HEBREW time of day, no civil HH:MM (got "${clock}")`);

        // Close a window that started open → docks to tray as an icon.
        await page.evaluate(() => {
            const win = document.getElementById('about-window');
            win.querySelector('.close-btn').click();
        });
        await frame(page);
        const trayCount = await page.locator('#tray-icons .tray-icon').count();
        ok(trayCount === 1, `Tray: closed started-open window docks as icon (${trayCount})`);

        await page.click('#tray-icons .tray-icon');
        await frame(page);
        const reopened = await page.evaluate(() =>
            getComputedStyle(document.getElementById('about-window')).display !== 'none');
        const trayAfter = await page.locator('#tray-icons .tray-icon').count();
        ok(reopened && trayAfter === 0, 'Tray: clicking the icon restores the window');
        await ctx.close();
    });

    // ============ TRAY IS THE LAUNCHER (wide): logo, settings, clock window ============
    test(async () => {
        const ctx = await colour(await browser.newContext({ viewport: { width: 1400, height: 900 } }));
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(page);

        const launcher = await page.evaluate(() => ({
            startMenuHidden: getComputedStyle(document.querySelector('.start-menu')).display === 'none',
            logo: !!document.getElementById('tray-logo'),
            settings: !!document.getElementById('tray-settings'),
        }));
        ok(launcher.startMenuHidden && launcher.logo && launcher.settings,
            `Tray is the launcher on wide: start-menu hidden, ShZh + ⚙ present (${JSON.stringify(launcher)})`);

        // Custom themed SVG cursors: default on the page, yod-pointer on links,
        // move on title bars — all baked data-URIs (no fallback to a keyword).
        const cursors = await page.evaluate(() => {
            const c = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).cursor : ''; };
            return { body: c('body'), link: c('a'), titlebar: c('.title-bar') };
        });
        ok(/^url\("data:image\/svg/.test(cursors.body) && /^url\("data:image\/svg/.test(cursors.link)
            && /^url\("data:image\/svg/.test(cursors.titlebar),
            `Custom SVG cursors applied (default/pointer/move are data-URIs)`);

        await page.click('#tray-settings');
        await frame(page);
        const settingsOpen = await page.evaluate(() =>
            getComputedStyle(document.getElementById('settings-main-window')).display !== 'none');
        ok(settingsOpen, 'Tray ⚙ opens the settings window');

        // Zmanim clock: click the tray clock, verify the window + live values.
        await page.click('#tray-clock');
        await until(page, () => getComputedStyle(document.getElementById('zman-clock-window') || document.body).display !== 'none' && /\d/.test(document.getElementById('zman-regaim')?.textContent || '')); await until(page, () => /\d/.test(document.getElementById('zman-chalakim')?.textContent || ''));
        const zman = await page.evaluate(() => ({
            open: getComputedStyle(document.getElementById('zman-clock-window')).display !== 'none',
            chalakim: parseInt(document.getElementById('zman-chalakim').textContent, 10),
            heb: document.getElementById('zman-hebdate').textContent,
            letters: document.querySelectorAll('#zman-letters text').length,
            hand: document.getElementById('zman-hand').getAttribute('transform') || '',
            // The day/night indicator must be an SVG shape, NOT an OS colour emoji.
            dnSvg: document.querySelectorAll('#zman-daynight circle, #zman-daynight path, #zman-daynight line').length,
            dnText: (document.getElementById('zman-daynight')?.textContent || '').trim(),
            loc: document.getElementById('zman-loc-label')?.textContent || '',
            zmanim: document.querySelectorAll('#zman-list li').length,
            zmanNext: document.querySelectorAll('#zman-list li.zman-next').length,
            zmanimText: (document.getElementById('zman-list')?.textContent || '').trim(),
            zmarks: document.querySelectorAll('#zman-zmarks circle').length,
            zmanTableFolded: !document.querySelector('.zman-details')?.open,
            molad: (document.getElementById('zman-molad')?.textContent || '').trim(),
        }));
        const regaimA = await page.textContent('#zman-regaim');
        await page.waitForTimeout(250);
        const regaimB = await page.textContent('#zman-regaim');
        ok(zman.open && zman.letters === 12 && zman.chalakim >= 0 && zman.chalakim < 1080,
            `Zmanim clock opens: 12 Hebrew hour letters, chalakim in range (${zman.chalakim})`);
        ok(/57\d\d|5\d{3}/.test(zman.heb) && /Yom|Shabbat/.test(zman.heb) && !/[A-Z][a-z]+day/.test(zman.heb),
            `Zmanim clock: sunset-adjusted date with transliterated weekday (got "${zman.heb}")`);
        ok(/rotate\(-/.test(zman.hand), `Zmanim clock: hour hand runs COUNTERCLOCKWISE (${zman.hand})`);
        ok(zman.dnSvg >= 1 && zman.dnText === '',
            `Zmanim clock: day/night drawn as monochrome SVG, no emoji glyph (shapes=${zman.dnSvg})`);
        ok(zman.loc === 'Jerusalem', `Zmanim clock: default location localized in the geo button (got "${zman.loc}")`);
        ok(zman.zmanim === 8 && zman.zmarks === 6 && zman.zmanTableFolded && zman.zmanNext <= 1
            && !/\d{2}:\d{2}/.test(zman.zmanimText) && /Molad/i.test(zman.molad) && /Yom|Shabbat/.test(zman.molad),
            `Zmanim clock: 6 dial dots + foldaway 8-row table in sha'ot zmaniyot (no civil time) + molad (marks=${zman.zmarks}, folded=${zman.zmanTableFolded})`);
        ok(regaimA !== regaimB, `Zmanim clock: regaim tick live in LCD (${regaimA} → ${regaimB})`);

        // Sha'ot zmaniyot: in Israel's summer the DAYTIME hours run longer than
        // the nighttime hours (and the reverse in winter) — the whole point.
        const dayNight = await page.evaluate(() => ({
            summer: window.zmanPeriodLengths(new Date('2026-07-03T09:00:00Z')),
            winter: window.zmanPeriodLengths(new Date('2026-01-03T09:00:00Z')),
        }));
        ok(dayNight.summer.day > dayNight.summer.night && dayNight.winter.day < dayNight.winter.night,
            `Sha'ot zmaniyot: summer day-hours > night-hours, winter reversed (${Math.round(dayNight.summer.day / 60000)}m vs ${Math.round(dayNight.summer.night / 60000)}m)`);

        const subs = await page.evaluate(() => ({
            chCoarse: document.getElementById('zman-sub-ch-coarse')?.getAttribute('transform') || '',
            chFine: document.getElementById('zman-sub-ch-fine')?.getAttribute('transform') || '',
            rg: document.getElementById('zman-sub-rg')?.getAttribute('transform') || '',
            ticks: document.querySelectorAll('#zman-ch-ticks .zman-subtick').length,
            labels: [...document.querySelectorAll('.zman-units [data-key]')].map((e) => e.dataset.key),
        }));
        ok(/rotate\(-/.test(subs.chCoarse) && /rotate\(-/.test(subs.chFine) && /rotate\(-/.test(subs.rg)
            && subs.ticks === 12 && subs.labels.length === 2,
            `Zmanim clock: two-hand chalakim register (12 marks) + regaim subdial turning, labels localized (${JSON.stringify(subs.labels)})`);

        // E-INK: the clock must NOT animate — regaim frozen between samples.
        const einkCtx2 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
        await einkCtx2.addInitScript(() => localStorage.setItem('pelmeniboiler-mode', 'eink'));
        const einkPage = await einkCtx2.newPage();
        await einkPage.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(einkPage);
        await einkPage.click('#tray-clock');
        await until(einkPage, () => getComputedStyle(document.getElementById('zman-clock-window') || document.body).display !== 'none' && /\d/.test(document.getElementById('zman-regaim')?.textContent || ''));
        const eA = await einkPage.textContent('#zman-regaim');
        await einkPage.waitForTimeout(500);
        const eB = await einkPage.textContent('#zman-regaim');
        ok(eA === eB && eA !== '–', `Zmanim clock: NO animation in e-ink mode (${eA} = ${eB})`);
        await einkCtx2.close();

        // REDUCED MOTION: prefers-reduced-motion halts the needle too (like e-ink).
        const rmCtx = await browser.newContext({ viewport: { width: 1400, height: 900 }, reducedMotion: 'reduce' });
        const rmPage = await rmCtx.newPage();
        await rmPage.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(rmPage);
        await rmPage.click('#tray-clock');
        await until(rmPage, () => getComputedStyle(document.getElementById('zman-clock-window') || document.body).display !== 'none' && /\d/.test(document.getElementById('zman-regaim')?.textContent || ''));
        const rA = await rmPage.textContent('#zman-regaim');
        await rmPage.waitForTimeout(500);
        const rB = await rmPage.textContent('#zman-regaim');
        ok(rA === rB && rA !== '–', `Zmanim clock: NO animation with prefers-reduced-motion (${rA} = ${rB})`);
        await rmCtx.close();

        // About window: description wraps at the heading's width.
        const about = await page.evaluate(() => {
            const h2 = document.querySelector('#about-window h1').getBoundingClientRect().width;
            const p = document.querySelector('#about-window p').getBoundingClientRect().width;
            return { h2: Math.round(h2), p: Math.round(p) };
        });
        ok(about.p <= about.h2 + 2, `About: description no wider than the name heading (${JSON.stringify(about)})`);
        await ctx.close();
    });

    // ============ RESET BUTTON: clears state + caches ============
    test(async () => {
        const ctx = await browser.newContext();
        await ctx.addInitScript(() => {
            // Init scripts run on EVERY navigation — including the post-reset
            // reload — so seed the state to be cleared only once.
            if (!sessionStorage.getItem('reset-test-seeded')) {
                sessionStorage.setItem('reset-test-seeded', '1');
                localStorage.setItem('pelmeniboiler-theme', 'akai');
                localStorage.setItem('pelmeniboiler-liquid-glass', '1');
            }
        });
        const page = await ctx.newPage(); await acceptDialogs(page);   // (it asks first, in the theme's dialog)
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await page.waitForSelector('#reset-site-btn', { state: 'attached', timeout: 8000 });
        // The button exists once the module HTML is injected, but its handler is
        // bound by settings.js — wait for settings to finish wiring first.
        await page.waitForFunction(() => window.translationsData, { timeout: 10000 });
        // It resets and reloads: wait for the new page, settled.
        await Promise.all([page.waitForEvent('load', { timeout: 10000 }).catch(() => {}), page.evaluate(() => document.getElementById('reset-site-btn').click())]);
        await settled(page);
        const after = await page.evaluate(() => ({
            theme: localStorage.getItem('pelmeniboiler-theme'),
            glass: localStorage.getItem('pelmeniboiler-liquid-glass'),
            glassClass: document.documentElement.classList.contains('liquid-glass'),
        }));
        ok(after.theme === null && after.glass === null && !after.glassClass,
            `Reset button clears saved state and reloads clean (${JSON.stringify(after)})`);
        await ctx.close();
    });

    // ============ FONTS: every face loads, WOFF2 only, emoji monochrome ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        const fontUrls = [];
        page.on('request', (r) => { if (r.resourceType() === 'font') fontUrls.push(r.url()); });
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        const r = await page.evaluate(async () => {
            const faces = [...document.fonts];
            await Promise.all(faces.map((f) => f.load().catch(() => {})));
            const declared = new Set(faces.map((f) => f.family.replace(/["']/g, '')));
            const stack = getComputedStyle(document.documentElement).getPropertyValue('--font-emoji');
            const named = [...stack.matchAll(/'([^']+)'/g)].map((m) => m[1]);
            const c = document.createElement('canvas'); c.width = c.height = 80;
            const g = c.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, 80, 80);
            g.font = '64px TwitterBWEmoji'; g.fillStyle = '#000'; g.textBaseline = 'top';
            g.fillText('\u{1F339}', 4, 4); // rose: red + green in the colour font
            const d = g.getImageData(0, 0, 80, 80).data;
            let ink = 0, colour = 0;
            for (let i = 0; i < d.length; i += 4) {
                const [R, G, B] = [d[i], d[i + 1], d[i + 2]];
                if (R < 200) ink++;
                if (Math.max(R, G, B) - Math.min(R, G, B) > 40) colour++;
            }
            return {
                failed: faces.filter((f) => f.status !== 'loaded').map((f) => f.family),
                undeclared: named.filter((n) => !declared.has(n)),
                ink, colour,
            };
        });
        ok(r.failed.length === 0, `Fonts: every @font-face loads (failed: ${JSON.stringify(r.failed)})`);
        ok(r.undeclared.length === 0, `Fonts: every --font-emoji name is a declared face (undeclared: ${JSON.stringify(r.undeclared)})`);
        ok(fontUrls.length > 0 && fontUrls.every((u) => u.endsWith('.woff2')),
            `Fonts: browsers fetch WOFF2, never TTF (${fontUrls.map((u) => u.split('/').pop()).join(', ')})`);
        ok(r.ink > 200 && r.colour === 0, `Fonts: Twemoji renders monochrome (ink=${r.ink}, colour=${r.colour})`);
        await ctx.close();
    });

    // ============ IMAGES: <picture>, modern formats, sizes, e-ink never fetches originals ============
    test(async () => {
        const fetched = async (mode) => {
            const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
            await ctx.addInitScript((m) => localStorage.setItem('pelmeniboiler-mode', m), mode);
            const page = await ctx.newPage();
            const urls = [];
            page.on('request', (r) => { if (r.resourceType() === 'image') urls.push(decodeURI(new URL(r.url()).pathname)); });
            await page.goto(`${BASE}/blog/elizabeth_park/en/`, { waitUntil: 'load' });
            await settled(page);
            const info = await page.evaluate(() => {
                const imgs = [...document.querySelectorAll('article.content img[src^="/photos/"]')];
                return {
                    total: imgs.length,
                    inPicture: imgs.filter((i) => i.parentElement.tagName === 'PICTURE').length,
                    sized: imgs.filter((i) => i.getAttribute('width') && i.getAttribute('height')).length,
                    lazy: imgs.filter((i) => i.loading === 'lazy').length,
                    first: imgs[0]?.currentSrc || '',
                };
            });
            await ctx.close();
            return { urls, info };
        };
        const lcd = await fetched('lcd');
        ok(lcd.info.total > 10 && lcd.info.inPicture === lcd.info.total && lcd.info.sized === lcd.info.total,
            `Images: every photo is a sized <picture> (${JSON.stringify(lcd.info)})`);
        ok(lcd.info.lazy === lcd.info.total - 1, `Images: all but the first photo lazy-load (${lcd.info.lazy}/${lcd.info.total})`);
        ok(/\.avif$/.test(lcd.info.first) && !lcd.urls.some((u) => u.startsWith('/photos/')),
            `Images: LCD mode loads AVIF and never the original PNGs (first=${lcd.info.first.split('/').pop()})`);
        // Alt text: every article image in every built language page has some.
        const missing = [];
        for (const dir of await fs.readdir(path.join(ROOT, 'blog'), { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            for (const lang of await fs.readdir(path.join(ROOT, 'blog', dir.name)).catch(() => [])) {
                const html = await fs.readFile(path.join(ROOT, 'blog', dir.name, lang, 'index.html'), 'utf8').catch(() => '');
                for (const m of html.matchAll(/<img\b[^>]*>/g)) {
                    if (!/\balt="[^"]+"/.test(m[0]) && /\/photos\//.test(m[0])) missing.push(`${dir.name}/${lang}`);
                }
            }
        }
        ok(missing.length === 0, `Images: every article photo has alt text in every language page (${missing.length} missing${missing.length ? ': ' + [...new Set(missing)].join(', ') : ''})`);

        const eink = await fetched('eink');
        ok(eink.urls.some((u) => u.endsWith('-eink.png')) && !eink.urls.some((u) => u.startsWith('/photos/')),
            `Images: e-ink mode loads pre-dithered files, never the original PNGs (${eink.urls.filter((u) => u.startsWith('/photos/')).length} originals)`);
    });

    // ============ TILED DESKTOP: no-JS layout + hidden developer preview ============
    test(async () => {
        const PANES = ['blog-window', 'app-library', 'music-window', 'about-window'];
        const layout = (page) => page.evaluate((ids) => {
            const vw = innerWidth, vh = innerHeight;
            const rects = ids.map((id) => {
                const el = document.getElementById(id);
                const r = el.getBoundingClientRect();
                return { id, shown: getComputedStyle(el).display !== 'none', l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width };
            });
            let overlaps = 0;
            const shown = rects.filter((r) => r.shown);
            for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
                const a = shown[i], b = shown[j];
                if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) overlaps++;
            }
            const bar = document.getElementById('tile-bar');
            return {
                shown: shown.length, overlaps,
                inView: shown.every((r) => r.l >= 0 && r.r <= vw + 1 && r.b <= vh + 1),
                hScroll: document.documentElement.scrollWidth > vw + 1,
                bar: getComputedStyle(bar).display !== 'none' ? bar.querySelectorAll('a').length : 0,
                closeBtns: [...document.querySelectorAll('#desktop > .window .close-btn')].filter((b) => getComputedStyle(b).display !== 'none').length,
                rects: Object.fromEntries(rects.map((r) => [r.id, { ...r, h: r.b - r.t }])),
                logo: (() => {
                    // Version 8: the logo sits in user.about, at the start of the name.
                    const i = document.querySelector('#about-window > .content > .about-photo'), h = document.querySelector('#about-window > .content > h1');
                    const rg = document.createRange(); rg.selectNodeContents(h);
                    const ir = i.getBoundingClientRect(), line = rg.getClientRects()[0];
                    if (!line) return null;   // user.about hidden (another pane zoomed)
                    return { beside: line.left >= ir.right - 2 && ir.top < line.bottom, w: Math.round(ir.width) };
                })(),
            };
        }, PANES);

        // No JS, wide: six panes in a grid, nothing overlapping, all on screen.
        const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        let L = await layout(page);
        ok(L.shown === 4 && L.overlaps === 0 && L.inView, `No-JS hub: 4 tiled panes, no overlap, all on screen (${JSON.stringify({ shown: L.shown, overlaps: L.overlaps, inView: L.inView })})`);
        ok(L.bar === 5 && L.closeBtns === 0, `No-JS hub: window bar (5 links), no dead close buttons (bar=${L.bar}, close=${L.closeBtns})`);
        // Content-aware sizing: the blog gets the most room; music hugs its content.
        const R = L.rects;
        ok(R['blog-window'].w * R['blog-window'].h > Math.max(...PANES.filter((p) => p !== 'blog-window').map((p) => R[p].w * R[p].h)) * 1.5,
            `No-JS hub: blog pane is clearly the largest (${Math.round(R['blog-window'].w)}×${Math.round(R['blog-window'].h)})`);
        ok(L.logo.beside && L.logo.w > 60, `No-JS hub: the photo sits beside the name in user.about (${JSON.stringify(L.logo)})`);
        const music = await page.evaluate(() => {
            const a = document.querySelector('#music-window a.music-art'), b = document.querySelector('#music-window button.music-art');
            return { link: a && getComputedStyle(a).display !== 'none' ? a.getAttribute('href') : null, button: getComputedStyle(b).display, controls: document.getElementById('audio').controls };
        });
        ok(music.link === 'sounds/telstar.ogg' && music.button === 'none' && !music.controls,
            `No-JS hub: ▶ is a styled link to the track, no unstyled native player (${JSON.stringify(music)})`);

        // Status bar zooms a pane via :target.
        await page.click('#tile-bar a[href="#blog-window"]');
        L = await layout(page);
        ok(L.shown === 1 && L.rects['blog-window'].w > 1200, `No-JS hub: window-bar entry zooms its pane (shown=${L.shown}, width=${Math.round(L.rects['blog-window'].w)})`);
        await page.click('#tile-bar .tile-all');
        L = await layout(page);
        ok(L.shown === 4, `No-JS hub: ▦ shows all panes again (shown=${L.shown})`);

        // CSS-only blog filter.
        await page.click('label[for="bf-Photos"]');
        const vis = await page.evaluate(() => [...document.querySelectorAll('#blog-posts-list .blog-post')]
            .filter((p) => getComputedStyle(p).display !== 'none').map((p) => p.dataset.keywords));
        ok(vis.length > 0 && vis.every((k) => k.includes('Photos')), `No-JS hub: Photos filter shows only photo posts (${vis.length})`);
        await ctx.close();

        // No JS, phone: panes stack, no sideways scroll.
        const pctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
        const ppage = await pctx.newPage();
        await ppage.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        L = await layout(ppage);
        ok(L.overlaps === 0 && !L.hScroll, `No-JS phone: panes stack without overlap or sideways scroll (${JSON.stringify({ overlaps: L.overlaps, hScroll: L.hScroll })})`);
        await pctx.close();

        // No JS, article: plain language links, current one marked.
        const actx = await browser.newContext({ javaScriptEnabled: false });
        const apage = await actx.newPage();
        await apage.goto(`${BASE}/blog/sunshine/he/`, { waitUntil: 'load' });
        const langs = await apage.evaluate(() => {
            const nav = document.querySelector('.lang-links');
            return nav && getComputedStyle(nav).display !== 'none'
                ? { n: nav.querySelectorAll('a').length, cur: nav.querySelector('[aria-current]')?.getAttribute('href') } : null;
        });
        ok(langs && langs.n >= 6 && langs.cur === '/blog/sunshine/he/', `No-JS article: language links visible, current marked (${JSON.stringify(langs)})`);
        await actx.close();

        // JS on, default: floating desktop, no window bar, no visible tiles option.
        const fctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const fpage = await fctx.newPage();
        await fpage.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(fpage);
        const floating = await fpage.evaluate(() => ({
            pos: getComputedStyle(document.getElementById('blog-window')).position,
            bar: getComputedStyle(document.getElementById('tile-bar')).display,
            devTabHidden: document.getElementById('settings-nav-dev')?.hidden,
        }));
        const playJs = await fpage.evaluate(() => [...document.querySelectorAll('#music-window .music-art')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.tagName));
        ok(JSON.stringify(playJs) === '["BUTTON"]', `JS hub: music shows exactly one ▶, the JS button (${JSON.stringify(playJs)})`);
        ok(floating.pos === 'absolute' && floating.bar === 'none' && floating.devTabHidden === true,
            `JS hub (default): floating windows, no window bar, developer tab hidden (${JSON.stringify(floating)})`);

        // Triple-clicking the tray's ⚙ opens settings on the developer tab.
        await fpage.click('#tray-settings', { clickCount: 3 });
        await frame(fpage);
        const dev = await fpage.evaluate(() => ({
            tab: !document.getElementById('settings-nav-dev').hidden,
            page: document.getElementById('settings-page-dev').classList.contains('active'),
            toggle: !!document.getElementById('dev-tiles-toggle'),
        }));
        ok(dev.tab && dev.page && dev.toggle, `Settings: triple-click ⚙ reveals the developer tab (${JSON.stringify(dev)})`);
        await fctx.close();

        // Themes are foldered; the folder holding the current theme opens.
        const thctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        await thctx.addInitScript(() => { localStorage.setItem('pelmeniboiler-mode', 'lcd'); localStorage.setItem('pelmeniboiler-theme', 'akai'); });
        const thpage = await thctx.newPage();
        await thpage.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(thpage);
        const folders = await thpage.evaluate(() => {
            const f = [...document.querySelectorAll('#theme-setting-group details.theme-folder')];
            const vals = (d) => [...d.querySelectorAll('input[name="theme"]')].map((i) => i.value);
            const top = [...document.querySelectorAll('#theme-setting-group > label input[name="theme"]')].map((i) => i.value);
            return { top, colors: vals(f[0]), silly: vals(f[1]), open: f.map((d) => d.open) };
        });
        ok(JSON.stringify(folders.top) === '["light","dark","zikit"]' && folders.colors.includes('akai') && folders.silly[0] === 'funky' && folders.silly.includes('wordart')
            && folders.open[0] === true && folders.open[1] === false,
            `Settings: themes foldered (Funky in silly), current theme's folder open (${JSON.stringify(folders)})`);
        await thctx.close();

        // Developer preview on: same tiles with JS, dragging disabled, settings gets a tall row.
        const tctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        await tctx.addInitScript(() => localStorage.setItem('pelmeniboiler-dev-tiles', '1'));
        const tpage = await tctx.newPage();
        await tpage.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(tpage);
        L = await layout(tpage);
        ok(L.shown === 4 && L.overlaps === 0 && L.inView && L.bar === 5, `Dev tiles: 4 panes, no overlap, window bar (${JSON.stringify({ shown: L.shown, overlaps: L.overlaps, bar: L.bar })})`);
        const before = L.rects['about-window'];
        const tb = await tpage.locator('#about-window .title-bar').boundingBox();
        await tpage.mouse.move(tb.x + 20, tb.y + 10); await tpage.mouse.down();
        await tpage.mouse.move(tb.x - 200, tb.y - 200, { steps: 5 }); await tpage.mouse.up();
        L = await layout(tpage);
        ok(Math.abs(L.rects['about-window'].l - before.l) < 1 && Math.abs(L.rects['about-window'].t - before.t) < 1, 'Dev tiles: title-bar drag does not move panes');
        await tpage.click('#tray-settings');
        await frame(tpage);
        const st = await tpage.evaluate(() => {
            const r = document.getElementById('settings-main-window').getBoundingClientRect();
            return { h: Math.round(r.height), w: Math.round(r.width), devTab: !document.getElementById('settings-nav-dev').hidden };
        });
        ok(st.h >= 320 && st.w > 1000 && st.devTab, `Dev tiles: settings opens as a tall full-width pane, dev tab stays visible (${JSON.stringify(st)})`);
        await tctx.close();
    });

    // ============ WINDOW MANAGER: pointer drag, clamp, raise, persistence, a11y ============
    test(async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await settled(page);
        const box = (id) => page.evaluate((i) => {
            const el = document.getElementById(i); const r = el.getBoundingClientRect();
            return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), z: +getComputedStyle(el).zIndex || 0, shown: getComputedStyle(el).display !== 'none' };
        }, id);
        const drag = async (id, dx, dy) => {
            const tb = await page.locator(`#${id} .title-bar .title`).boundingBox();
            await page.mouse.move(tb.x + 10, tb.y + 8); await page.mouse.down();
            await page.mouse.move(tb.x + 10 + dx, tb.y + 8 + dy, { steps: 6 }); await page.mouse.up();
        };

        const a0 = await box('about-window');
        await drag('about-window', 120, 60);
        const a1 = await box('about-window');
        ok(Math.abs(a1.x - a0.x - 120) <= 2 && Math.abs(a1.y - a0.y - 60) <= 2, `WM: pointer drag moves a window (${a0.x},${a0.y} → ${a1.x},${a1.y})`);

        await drag('about-window', -3000, -3000);
        const a2 = await box('about-window');
        ok(a2.y >= 0 && a2.x + a2.w >= 80, `WM: dragging off-screen is clamped (title bar stays reachable: x=${a2.x}, y=${a2.y})`);

        const before = await box('music-window');
        await page.click('#music-window .music-text');
        const after = await box('music-window');
        const maxZ = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#desktop > .window')].map((w) => +getComputedStyle(w).zIndex || 0)));
        ok(after.z === maxZ && after.z > before.z, `WM: clicking inside a window raises it (z ${before.z} → ${after.z}, max ${maxZ})`);
        // Version 8: the window in front, and only it, has the filled title bar and the deeper shadow.
        const v8 = await page.evaluate(() => {
            const act = [...document.querySelectorAll('.window.win-active')].map((w) => w.id);
            const bar = (id) => getComputedStyle(document.querySelector(`#${id} > .title-bar`)).backgroundColor;
            const sh = (id) => getComputedStyle(document.getElementById(id)).boxShadow;
            const sq = [...document.querySelectorAll('#blog-window .blog-post.has-thumb > .post-thumb:not(.post-thumb-emoji)')];
            const ms = sq.map((t) => getComputedStyle(t.firstElementChild).maskImage || getComputedStyle(t.firstElementChild).webkitMaskImage);
            const thumbs = { n: sq.length, size: sq[0] && sq[0].offsetWidth, masks: ms.every((m) => /\/img\/thumbs\/[^/]+\.png/.test(m)), left: sq[0] && sq[0].getBoundingClientRect().right <= sq[0].parentElement.querySelector('h3').getBoundingClientRect().left };
            return { act, front: bar('music-window'), back: bar('about-window'), shFront: sh('music-window'), shBack: sh('about-window'), h: document.querySelector('#music-window > .title-bar').offsetHeight, thumbs };
        });
        const thumbOk = v8.thumbs.n > 0 && v8.thumbs.masks && v8.thumbs.left && v8.thumbs.size === 100
            && (await (await fetch(`${BASE}/img/thumbs/sunshine.png`)).arrayBuffer()).byteLength > 100;
        ok(thumbOk, `Version 8: each post with a picture has its dithered square at its start (${JSON.stringify(v8.thumbs)})`);
        ok(v8.act.length === 1 && v8.act[0] === 'music-window' && v8.front !== v8.back && / 6px 6px 0px/.test(v8.shFront) && / 3px 3px 0px/.test(v8.shBack) && v8.h === 44,
            `Version 8: one window in front, its title bar filled and shadow deeper (${JSON.stringify(v8)})`);

        await page.click('#music-window .close-btn');
        await page.reload({ waitUntil: 'load' });
        await settled(page);
        const a3 = await box('about-window');
        const music = await box('music-window');
        const trayHasMusic = await page.evaluate(() => [...document.querySelectorAll('#tray-icons .tray-icon')].some((b) => /music/.test(b.title)));
        ok(Math.abs(a3.x - a2.x) <= 2 && Math.abs(a3.y - a2.y) <= 2 && !music.shown && trayHasMusic,
            `WM: positions and closed windows survive a reload (about ${a3.x},${a3.y}; music closed=${!music.shown}, in tray=${trayHasMusic})`);

        const a11y = await page.evaluate(() => {
            const wins = [...document.querySelectorAll('#desktop > .window:not(.init-closed)')];
            return {
                named: wins.filter((w) => ['region', 'main'].includes(w.getAttribute('role')) && document.getElementById(w.getAttribute('aria-labelledby'))?.textContent.trim()).length,
                total: wins.length,
                closeLabelled: [...document.querySelectorAll('.close-btn')].every((b) => b.getAttribute('aria-label')),
                iconsHidden: [...document.querySelectorAll('.title .symbol')].every((s) => s.getAttribute('aria-hidden') === 'true'),
            };
        });
        ok(a11y.named === a11y.total && a11y.closeLabelled && a11y.iconsHidden, `WM: windows are named regions, close buttons labelled, title icons hidden from screen readers (${JSON.stringify(a11y)})`);
        await ctx.close();
    });

    // ============ EMOJI: our glyphs as SVG, never the OS colour font ============
    test(async () => {
        const EXT = /\p{Extended_Pictographic}/u;
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        await ctx.addInitScript(() => localStorage.setItem('pelmeniboiler-mode', 'lcd'));
        const page = await ctx.newPage();
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.documentElement.classList.contains('emoji-svg'), null, { timeout: 8000 }).catch(() => {});
        await settled(page);
        const hub = await page.evaluate((src) => {
            const ext = new RegExp(src, 'u');
            const skip = (el) => el.closest('script,style,textarea,input,option,title,code,pre,svg,noscript,.emoji-t,.no-emoji');
            const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const bare = [];
            while (w.nextNode()) {
                const n = w.currentNode;
                if (!ext.test(n.data) || skip(n.parentElement)) continue;
                const t = n.data.replace(/[©®™]/g, '');
                if (ext.test(t) && n.parentElement.getClientRects().length) bare.push(t.trim().slice(0, 12));
            }
            const uses = [...document.querySelectorAll('.emoji > svg')];
            // Only glyphs actually on screen (closed windows and folders measure 0).
            const shown = uses.filter((s) => s.getClientRects().length && s.getBoundingClientRect().width > 0);
            const drawn = shown.filter((s) => { try { return s.querySelector('use').getBBox().width > 0; } catch { return false; } }).length;
            return { svgs: uses.length, shown: shown.length, drawn, bare, blogTitle: document.querySelector('#blog-window .title').textContent };
        }, EXT.source);
        ok(hub.svgs > 20 && hub.bare.length === 0, `Emoji: hub draws every emoji as SVG, none left to the OS font (${hub.svgs} svg; bare: ${JSON.stringify(hub.bare)})`);
        ok(hub.shown > 5 && hub.drawn === hub.shown, `Emoji: every on-screen SVG glyph resolves in the sprite (${hub.drawn}/${hub.shown})`);
        ok(hub.blogTitle.includes('\u{1F4D3}'), `Emoji: the character stays in the text for copy/search (${JSON.stringify(hub.blogTitle)})`);
        await ctx.close();

        const nctx = await browser.newContext({ javaScriptEnabled: false });
        const npage = await nctx.newPage();
        await npage.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        const art = await npage.evaluate(() => document.querySelectorAll('.emoji > svg use[href*="/styles/emoji/"]').length);
        ok(art > 5, `Emoji: built pages arrive with SVG emoji for no-JS readers (${art})`);
        await nctx.close();

        // Selecting over emoji: each copies, is drawn selected, and a paragraph's triple click takes it all.
        const sctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
        const sp = await sctx.newPage();
        await sp.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await sp.waitForFunction(() => window.pbEmoji, null, { timeout: 8000 });
        await sp.evaluate(() => {
            const d = document.createElement('div');
            d.style.cssText = 'position:fixed;top:60px;left:40px;z-index:99999;width:900px;font-size:28px;background:var(--bg-color);color:var(--text-color)';
            d.innerHTML = '<p id="sa">Hello 🌞 world 🔥 cats 🇫🇷 end</p><p id="sb" dir="rtl" lang="he">שלום 🌞 עולם 🔥 סוף</p><p id="sd">🌞🔥🌞</p><p id="sc">x 🔥‍🌈 y 🌞‍🤓 z</p>';
            document.body.append(d); window.pbEmoji.convert(d);
        });
        const at = (sel, f) => sp.evaluate(([q, f]) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x + r.width * f, r.y + r.height / 2]; }, [sel, f]);
        const drag = async (a, z) => { await sp.evaluate(() => getSelection().removeAllRanges()); await sp.mouse.move(...a); await sp.mouse.down(); await sp.mouse.move(...z, { steps: 6 }); await sp.mouse.up(); return sp.evaluate(() => getSelection().toString()); };
        const got = {
            one: await drag(await at('#sa .emoji', 0.1), await at('#sa .emoji', 0.9)),
            flag: await drag(await at('#sa .emoji-flag', 0.1), await at('#sa .emoji-flag', 0.9)),
            rtl: await drag(await at('#sb .emoji', 0.9), await at('#sb .emoji', 0.1)),
            lineEnd: await drag(await at('#sd .emoji', 0.1), await at('#sd', 0.9)),
        };
        got.drawn = await sp.evaluate(() => { const p = getComputedStyle(document.getElementById('sd')); return [...document.querySelectorAll('#sd .emoji')].every((e) => { const c = getComputedStyle(e); return e.classList.contains('emoji-sel') && c.backgroundColor === p.color && c.color !== p.color; }); });
        await sp.evaluate(() => getSelection().removeAllRanges());
        const [hx, hy] = await at('#sa .emoji', -2);
        await sp.mouse.click(hx, hy, { clickCount: 3 });
        got.triple = await sp.evaluate(() => getSelection().toString().trim());
        await sp.evaluate(() => getSelection().removeAllRanges());
        await sp.mouse.dblclick(...await at('#sa .emoji', 0.5));
        got.double = await sp.evaluate(() => getSelection().toString());
        got.zwj = await sp.evaluate(() => document.getElementById('sc').textContent);
        // No room before the picture: an article's paragraphs indent their first line, and an inline-block would too.
        got.flush = await sp.evaluate(() => { const p = document.getElementById('sa'); p.style.textIndent = '2em'; const out = [...p.querySelectorAll('.emoji')].every((e) => Math.abs(e.getBoundingClientRect().left - e.firstElementChild.getBoundingClientRect().left) < 0.5); p.style.textIndent = ''; return out; });
        got.claude = await sp.evaluate(() => document.querySelector('#sc [role="img"]')?.getAttribute('aria-label'));
        ok(got.one === '🌞' && got.flag === '🇫🇷' && got.rtl === '🌞' && got.lineEnd === '🌞🔥🌞', `Emoji: dragging over an emoji, a flag, in Hebrew and to a line's end selects it (${JSON.stringify(got)})`);
        ok(got.drawn, 'Emoji: a selected emoji is drawn in the selection\'s colours');
        ok(got.flush, 'Emoji: no space before an emoji\'s picture in an indented paragraph');
        ok(got.triple === 'Hello 🌞 world 🔥 cats 🇫🇷 end' && got.double === '🌞', `Emoji: a triple click takes the whole paragraph, a double click the emoji (${JSON.stringify([got.triple, got.double])})`);
        ok(got.zwj === 'x 🔥\u200D🌈 y 🌞\u200D🤓 z' && got.claude === 'Claude, nerd face', `Emoji: a sequence drawn in parts keeps its joiner; a Claudemoji is read by name (${JSON.stringify([got.zwj, got.claude])})`);
        await sctx.close();

        const vctx = await browser.newContext();
        const vpage = await vctx.newPage();
        await vpage.goto(`${BASE}/tools/emojiviewer.html`, { waitUntil: 'load' });
        await vpage.waitForSelector('.symbol-item', { timeout: 8000 }).catch(() => {});
        const ev = await vpage.evaluate(async () => {
            // Every character the viewer shows must be one our font stack draws:
            // no tofu, and nothing left for the OS emoji font to fill in.
            const cov = await (await fetch('/styles/emoji/coverage.json')).json();
            const has = (cp) => cov.some(([a, b]) => cp >= a && cp <= b);
            const cps = [...document.querySelectorAll('.symbol-item .glyph')].flatMap((s) => [...s.textContent].map((c) => c.codePointAt(0)));
            const missing = [...new Set(cps.filter((cp) => !has(cp)))].map((cp) => 'U+' + cp.toString(16).toUpperCase());
            // Layers: the losers on the left must each be a different font from
            // the winner, and the page may use only the theme's two colours.
            const sample = [...document.querySelectorAll('.symbol-item')].find((i) => i.querySelectorAll('.stack span').length >= 2);
            const fams = sample ? [sample.querySelector('.glyph'), ...sample.querySelectorAll('.stack span')].map((e) => getComputedStyle(e).fontFamily) : [];
            const root = getComputedStyle(document.documentElement);
            const probe = document.createElement('span'); document.body.append(probe);
            const rgb = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
            const allowed = new Set([rgb(root.getPropertyValue('--text-color')), rgb(root.getPropertyValue('--bg-color')), rgb(root.getPropertyValue('--win-bg-color')), 'rgba(0, 0, 0, 0)']);
            probe.remove();
            const offTheme = new Set();
            for (const el of document.querySelectorAll('body, .container *')) {
                const cs = getComputedStyle(el);
                for (const v of [cs.color, cs.backgroundColor, cs.borderTopColor]) if (!allowed.has(v)) offTheme.add(v);
                if (cs.boxShadow !== 'none' || parseFloat(cs.borderTopLeftRadius) > 0) offTheme.add('shadow/radius on ' + el.className);
            }
            return { family: getComputedStyle([...document.querySelectorAll('.symbol-item .glyph')].find((g) => !g.dataset.flag && !/CLAUDE/.test(g.style.fontFamily))).fontFamily, shown: cps.length, missing,
                layers: document.querySelectorAll('.symbol-item .stack span').length, distinct: new Set(fams).size === fams.length && fams.length >= 3, offTheme: [...offTheme].slice(0, 5) };
        });
        ok(!/Color Emoji|Segoe UI Emoji/i.test(ev.family) && /SymbolaNoRI/.test(ev.family) && ev.shown > 2000 && ev.missing.length === 0,
            `Emoji viewer: our stack only, every character shown is one our fonts draw (${ev.shown} shown; missing: ${JSON.stringify(ev.missing.slice(0, 20))}${ev.missing.length > 20 ? '…' : ''})`);
        ok(ev.layers > 1000 && ev.distinct, `Emoji viewer: each character shows the rest of the font stack beside the winner (${ev.layers} layers)`);
        ok(ev.offTheme.length === 0, `Emoji viewer: theme colours only, no shadows or rounded corners (${JSON.stringify(ev.offTheme)})`);
        await vctx.close();
    });

    // ============ EMOJI FONTS STAY ON THE SHELF ============
    // With every symbol drawn from the sprite, ordinary pages must never
    // download an emoji font (they are megabytes each).
    test(async () => {
        for (const url of ['/', '/blog/sunshine/en/', '/screensaver/']) {
            const ctx = await browser.newContext({ serviceWorkers: 'block' });
            const page = await ctx.newPage();
            const fonts = [];
            page.on('request', (r) => { if (/Symbola|Emoji|Gaps/.test(r.url())) fonts.push(r.url().split('/').pop()); });
            await page.route(/youtube/, (r) => r.abort());
            await page.goto(`${BASE}${url}`, { waitUntil: 'load' });
            await page.waitForTimeout(2500);
            ok(fonts.length === 0, `Emoji fonts: ${url} downloads none (${fonts.join(', ') || 'none'})`);
            await ctx.close();
        }
    });

    // ============ KEYBOARD ============
    test(async () => {
        const ctx = await colour(await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }));
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.querySelector('#blog-window > .title-bar')?.tabIndex === 0, null, { timeout: 8000 });
        const at = () => page.evaluate(() => document.activeElement?.closest('.window')?.id || null);
        const shown = (id) => page.evaluate((i) => getComputedStyle(document.getElementById(i)).display !== 'none', id);

        const front0 = await page.evaluate(() => document.querySelector('.window.win-active')?.id || null);
        await page.keyboard.press('w');
        const first = await at();
        // Version 8: focus raises the window, and its filled bar is the only mark: no outline, no second ring.
        const inverted = await page.evaluate(() => { const b = document.activeElement, cs = getComputedStyle(b); return cs.outlineStyle === 'none' && cs.boxShadow === 'none' && b.closest('.window').classList.contains('win-active') && document.querySelectorAll('.win-active').length === 1 && cs.backgroundColor !== getComputedStyle(document.querySelector('.window:not(:focus-within) > .title-bar')).backgroundColor; });
        await page.keyboard.press('w');
        const second = await at();
        await page.keyboard.press('Shift+W');
        ok(first && second && first !== second && first !== front0 && (await at()) === first, `Keys: W / Shift+W walk the open windows, the first W past the one in front (${front0} → ${first} → ${second} → back)`);
        ok(inverted, 'Keys: the focused title bar is the one filled bar, with no outline or ring');

        const before = await page.evaluate(() => document.activeElement.closest('.window').getBoundingClientRect().left);
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Shift+ArrowRight');
        const after = await page.evaluate(() => document.activeElement.closest('.window').getBoundingClientRect().left);
        ok(Math.round(after - before) === 120, `Keys: arrows on a focused title bar move the window (${Math.round(after - before)}px)`);

        await page.keyboard.press('Escape');
        ok(!(await shown(first)) && (await at()) !== first && (await at()) !== null, `Keys: Esc closes the focused window and focus moves on (now ${await at()})`);

        await page.keyboard.press('?');
        const keysOpen = (await shown('keys-window')) && (await at()) === 'keys-window';
        await page.keyboard.press('s');
        const settingsOpen = (await shown('settings-main-window')) && (await at()) === 'settings-main-window';
        ok(keysOpen && settingsOpen, `Keys: ? opens the key list and S opens settings, each taking focus (${keysOpen}, ${settingsOpen})`);

        const theme0 = await page.evaluate(() => document.querySelector('input[name="theme"]:checked')?.value);
        await page.keyboard.press('t');
        const theme1 = await page.evaluate(() => document.querySelector('input[name="theme"]:checked')?.value);
        await page.keyboard.press('e');
        const eink = await page.evaluate(() => document.documentElement.classList.contains('eink-mode'));
        await page.keyboard.press('e');
        ok(theme0 !== theme1 && eink, `Keys: T steps the theme (${theme0} → ${theme1}) and E toggles e-ink (${eink})`);

        // Off switch (WCAG 2.1.4) and never while typing.
        await page.evaluate(() => document.getElementById('keys-toggle').click());
        const theme2 = await page.evaluate(() => document.querySelector('input[name="theme"]:checked')?.value);
        await page.keyboard.press('t');
        const theme3 = await page.evaluate(() => document.querySelector('input[name="theme"]:checked')?.value);
        const here = await at();
        await page.keyboard.press('w');
        ok(theme2 === theme3 && (await at()) === here, `Keys: letter keys can be switched off (${theme2} = ${theme3}, focus stayed on ${here})`);
        await ctx.close();
    });

    // ============ SEARCH (the blog list's box) ============
    test(async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        const asked = [];
        page.on('request', (r) => { if (/search(-index\.json|\.js)/.test(r.url())) asked.push(r.url()); });
        await page.goto(`${BASE}/`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.querySelector('#blog-window > .title-bar')?.tabIndex === 0, null, { timeout: 8000 });
        const index = await (await fetch(`${BASE}/blog/search-index.json`)).json();
        const manifest = await (await fetch(`${BASE}/blog/blog-manifest.json`)).json();
        const every = manifest.every((m) => (m.languages || []).every((l) => index.posts.find((p) => p.slug === m.slug)?.entries[l]?.x));
        ok(every, `Search: the index has every post in every language it is in (${index.posts.length} posts)`);
        // A 🔍 chip before the buttons, the box folded away until it is pressed.
        const folded = await page.evaluate(() => { const btn = document.getElementById('blog-search-btn'), box = document.getElementById('blog-search-box');
            const chips = [...document.querySelectorAll('#blog-filter-container button.filter-btn')];
            return !!btn && chips[0] === btn && getComputedStyle(btn).display !== 'none' && getComputedStyle(box).display === 'none' && btn.offsetHeight === chips[1].offsetHeight; });
        await page.click('#blog-search-btn');
        const opened = await page.evaluate(() => document.activeElement?.id === 'blog-search' && getComputedStyle(document.getElementById('blog-search-btn')).display === 'none');
        await page.keyboard.press('Escape');
        const back = await page.evaluate(() => document.activeElement?.id === 'blog-search-btn' && getComputedStyle(document.getElementById('blog-search-box')).display === 'none');
        await page.waitForTimeout(300);
        ok(folded && opened && back && asked.length === 0, `Search: a 🔍 chip before the buttons opens into the box and Esc folds it back; nothing of it loads before something is typed (${JSON.stringify({ folded, opened, back, asked: asked.length })})`);

        // / presses the 🔍.
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('/');
        ok(await page.evaluate(() => document.activeElement?.id === 'blog-search'), 'Search: / opens the box with the cursor in it');

        // A word only a German page has: its post stays, marked, with Deutsch among the languages it was found in.
        const de = index.posts.find((p) => p.entries.de && p.entries.en);
        const word = de.entries.de.t.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '')).find((w) => w.length > 4 && !de.entries.en.x.toLowerCase().includes(w.toLowerCase()));
        await page.keyboard.type(word);
        await page.waitForFunction(() => document.querySelector('#blog-posts-list .search-miss'), null, { timeout: 8000 });
        const r = await page.evaluate((s) => {
            const shown = [...document.querySelectorAll('#blog-posts-list .blog-post')].filter((c) => getComputedStyle(c).display !== 'none');
            const card = shown.find((c) => c.querySelector(`a[data-slug="${s}"]`));
            return { shown: shown.length, all: document.querySelectorAll('#blog-posts-list .blog-post').length, mark: !!card?.querySelector('mark'),
                de: !!card?.querySelector(`.search-langs a[href="/blog/${s}/de/"]`) };
        }, de.slug);
        ok(r.shown > 0 && r.shown < r.all && r.mark && r.de, `Search: "${word}" keeps only the posts that have it, marked, in the language it was found in (${JSON.stringify(r)})`);
        await page.keyboard.press('Escape');
        const cleared = await page.evaluate(() => document.getElementById('blog-search').value === '' && !document.querySelector('.search-miss, .search-found'));
        ok(cleared, 'Search: Esc empties the box and every post is back');
        await ctx.close();

        const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
        const p2 = await c2.newPage();
        await p2.goto(`${BASE}/search/`, { waitUntil: 'load' });
        // (It forwards to /#search: wait for that page, or the wait below can end with the page it leaves.)
        await p2.waitForURL(/#search$/, { timeout: 8000 }).catch(() => {});
        await p2.waitForFunction(() => document.activeElement?.id === 'blog-search', null, { timeout: 8000 }).catch(() => {});
        const landed = await p2.evaluate(() => ({ hash: location.hash, focus: document.activeElement?.id || document.activeElement?.tagName, box: !document.getElementById('blog-search-box')?.hidden }));
        ok(landed.hash === '#search' && landed.focus === 'blog-search', `Search: /search lands in the box (${JSON.stringify(landed)})`);
        await c2.close();
    });

    // ============ ONLY THE SLICES A PAGE NEEDS ============
    // Garamond and FairfaxHD are cut into unicode-range slices, and the emoji
    // sprite into a shared core plus a per-page set (build/font-slices.py,
    // build/emoji.mjs splitSprites).
    test(async () => {
        const load = async (url) => {
            const ctx = await browser.newContext({ serviceWorkers: 'block' });
            const page = await ctx.newPage();
            const got = [];
            page.on('request', (r) => { const u = new URL(r.url()).pathname; if (/\/fonts\/|\/styles\/emoji\/.*\.svg/.test(u)) got.push(u.split('/').pop()); });
            await page.route(/youtube/, (r) => r.abort());
            await page.goto(`${BASE}${url}`, { waitUntil: 'load' });
            await page.waitForTimeout(2500);
            const drawn = await page.evaluate(() => [...document.querySelectorAll('.emoji > svg')].filter((s) => s.getBoundingClientRect().width > 0).every((s) => { try { return s.querySelector('use').getBBox().width > 0; } catch { return false; } }));
            await ctx.close();
            return { got, drawn };
        };
        const gt = await load('/blog/dixie_and_vegas/gt/');
        ok(gt.got.includes('Garaflect.woff2') && !gt.got.some((f) => /FairfaxHD-rest|EBGaramond/.test(f)),
            `Fonts: a Graflect page fetches Garaflect, not the whole of FairfaxHD (${gt.got.filter((f) => /woff2/.test(f)).join(', ')})`);
        const ru = await load('/blog/elizabeth_park/ru/');
        ok(ru.got.includes('EBGaramond-cyrillic.woff2') && !ru.got.some((f) => /EBGaramond-(latin|rest|greek)|FairfaxHD/.test(f)),
            `Fonts: a Russian page fetches only the Cyrillic slice (${ru.got.filter((f) => /woff2/.test(f)).join(', ')})`);
        const sprites = [...gt.got, ...ru.got].filter((f) => /\.svg$/.test(f));
        ok(sprites.length > 0 && sprites.every((f) => /^(core|set)-[0-9a-f]{8}\.svg$/.test(f)) && gt.drawn && ru.drawn,
            `Emoji: pages use the core + per-page sprites, never the full one, and every glyph draws (${[...new Set(sprites)].join(', ')})`);

        // Icons inside windows that start closed wait for the window to open.
        {
            const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
            const page = await ctx.newPage();
            const got = [];
            page.on('request', (r) => { const u = new URL(r.url()).pathname; if (/\/styles\/emoji\/lazy-/.test(u)) got.push(u); });
            await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
            await page.waitForTimeout(1500);
            const early = got.length;
            const parked = await page.evaluate(() => document.querySelectorAll('#settings-main-window use[data-href]').length);
            await page.keyboard.press('s');
            await until(page, () => !document.querySelector('#settings-main-window .emoji use[data-href]')); await settled(page);
            const after = await page.evaluate(() => {
                const uses = [...document.querySelectorAll('#settings-main-window .emoji use')];
                const seen = uses.filter((u) => u.getClientRects().length);
                return { left: uses.filter((u) => u.hasAttribute('data-href')).length, drawn: seen.length > 0 && seen.every((u) => { try { return u.getBBox().width > 0; } catch { return false; } }) };
            });
            ok(early === 0 && parked > 0 && got.length === 1 && after.left === 0 && after.drawn,
                `Emoji: settings icons load when settings opens, not before (early=${early}, parked=${parked}, fetched=${got.length}, ${JSON.stringify(after)})`);
            await ctx.close();
        }
    });

    // ============ THE HUB TRAVELS LIGHT ============
    // Pre-rendered in English with its chrome baked in: an English visitor
    // fetches no translations, no modules, and only the one text font. The
    // gallery background uses the encoded photos, never the originals.
    test(async () => {
        const ctx = await browser.newContext({ serviceWorkers: 'block' });
        const page = await ctx.newPage();
        const hits = [];
        page.on('request', (r) => { const u = new URL(r.url()).pathname; if (/^\/(localization|modules)\/|Garamond|Fairfax/.test(u)) hits.push(u); });
        await page.goto(`${BASE}/`, { waitUntil: 'load' });
        await page.waitForTimeout(2500);
        const hub = await page.evaluate(() => ({ tray: !!document.getElementById('tray'), settings: !!document.getElementById('settings-main-window'), main: document.querySelectorAll('[role="main"], main:not([role="none"])').length }));
        ok(hits.length === 0 && hub.tray && hub.settings, `Hub: chrome is baked in and nothing extra is fetched (${hits.join(', ') || 'none'}; ${JSON.stringify(hub)})`);
        ok(hub.main === 1, `Hub: exactly one main landmark (${hub.main})`);
        const photos = (await (await fetch(`${BASE}/screensaver/photos.json`)).json()).photos;
        ok(photos.length > 10 && photos.every((p) => /^\/img\/.*\.webp$/.test(p.src) && p.full), `Gallery/screensaver: every photo is served as an encoded WebP (${photos.length} photos)`);
        await ctx.close();
    });

    // ============ LEGACY ROOT URLS + HUB HEAD ============
    test(async () => {
        const ctx = await browser.newContext({ javaScriptEnabled: false });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/dixie_and_vegas.html`, { waitUntil: 'load' });
        await page.waitForURL('**/blog/dixie_and_vegas/en/', { timeout: 5000 }).catch(() => {});
        ok(page.url().endsWith('/blog/dixie_and_vegas/en/'), `Legacy /dixie_and_vegas.html redirects without JS (got ${page.url()})`);
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        const head = await page.evaluate(() => ({
            charsetFirst: document.head.firstElementChild?.getAttribute('charset')?.toLowerCase() === 'utf-8',
            desc: !!document.querySelector('meta[name="description"]')?.content,
            og: document.querySelector('meta[property="og:image"]')?.content || '',
            audioInBody: !!document.querySelector('body audio#audio') && !document.querySelector('head audio'),
        }));
        ok(head.charsetFirst && head.desc && /\.png$/.test(head.og) && head.audioInBody,
            `Hub head: charset first, description, PNG og:image, <audio> in body (${JSON.stringify(head)})`);
        await ctx.close();
    });

    // ============ OFFLINE PWA ============
    test(async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'load' });
        await page.evaluate(() => navigator.serviceWorker.ready);
        await page.waitForTimeout(800);
        await page.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' });
        await settled(page);
        await ctx.setOffline(true);
        await page.reload({ waitUntil: 'load' }).catch(() => {});
        const h1 = (await page.textContent('#title').catch(() => ''))?.trim();
        ok(h1 === 'Sunshine Experimental Keyboard', `Offline: cached article still reads (got "${h1}")`);
        await page.goto(`${BASE}/`, { waitUntil: 'load' }).catch(() => {});
        const cards = await page.locator('#blog-posts-list .blog-post').count().catch(() => 0);
        ok(cards >= 6, `Offline: hub renders from cache (${cards} cards)`);
        await ctx.close();
    });
    // ============ THE WORKER ACROSS DEPLOYS (build/cache-manifest.mjs, sw.js) ============
    // A second deploy, served from memory: one script changed. The worker installs from what the page already
    // downloaded, keeps every file the new manifest lists unchanged, takes the changed one, and never keeps a copy
    // whose bytes aren't the deploy's (a stale copy from the network), nor anything under a prefix whose epoch moved.
    test(async () => {
        const crypto = await import('node:crypto');
        const h8 = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 8);
        const M1 = JSON.parse(await fs.readFile(path.join(ROOT, 'sw-manifest.json'), 'utf-8'));
        const changed = '/scripts/emoji.js';
        const newJs = Buffer.concat([await fs.readFile(path.join(ROOT, changed)), Buffer.from('\n/* deploy 2 */')]);
        let deploy = null, asked = [];
        const make = (id, { stale = false, epochs = null } = {}) => {
            const m = JSON.parse(JSON.stringify(M1)); m.deploy = id; if (epochs) m.epochs = epochs;
            m.files['/scripts/']['emoji.js'] = h8(newJs);
            return { id, m, js: stale ? null : newJs };
        };
        const server = http.createServer(async (q, r) => {
            let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
            asked.push(q.url);
            let body;
            try { body = deploy && deploy.js && p === changed ? deploy.js : await fs.readFile(path.join(ROOT, path.normalize(p))); } catch { r.writeHead(404); return r.end(); }
            if (deploy && p === '/sw-manifest.json') body = Buffer.from(JSON.stringify(deploy.m));
            else if (deploy && p === '/sw.js') body = Buffer.from(body.toString().replace(`'${M1.deploy}'`, `'${deploy.id}'`));
            else if (deploy && p.endsWith('.html')) {
                body = Buffer.from(body.toString().split(M1.deploy).join(deploy.id));
                const i = p.lastIndexOf('/'); deploy.m.files[p.slice(0, i + 1)][p.slice(i + 1)] = h8(body);
            }
            const tag = `"${h8(body)}"`;
            if (q.headers['if-none-match'] === tag) { r.writeHead(304, { etag: tag }); return r.end(); }
            r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600', etag: tag });
            r.end(body);
        });
        await new Promise((res) => server.listen(0, '127.0.0.1', res));
        const base = `http://localhost:${server.address().port}`;
        const kept = (page) => page.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).map((q) => new URL(q.url).pathname); return o; });
        const until = async (page, fn) => { for (let i = 0; i < 60; i++) { if (fn(await kept(page))) return true; await page.waitForTimeout(250); } return false; };
        try {
            for (const mode of ['plain', 'stale', 'epoch']) {
                deploy = null;
                const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
                const page = await ctx.newPage();
                await page.goto(`${base}/`, { waitUntil: 'load' });
                asked = [];
                await page.evaluate(() => navigator.serviceWorker.ready);
                await until(page, (c) => c[`pelmeniboiler-${M1.deploy}`]?.includes('/sw-manifest.json'));
                if (mode === 'plain') {
                    // The precache's stylesheets and scripts that the hub itself loads (share-tools and eink-dither it doesn't).
                    const pre = new Set([...(await fs.readFile(path.join(ROOT, 'sw.js'), 'utf-8')).match(/const PRECACHE = \[([^\]]*)\]/)[1].matchAll(/'([^'?]+)/g)].map((x) => x[1]));
                    const again = asked.map((u) => u.split('?')[0]).filter((u) => pre.has(u) && /^\/(scripts|styles)\//.test(u) && !/share-tools|eink-dither/.test(u));
                    ok(again.length === 0, `Worker: installing takes the hub's own downloads, not fresh copies (asked again: ${again.join(' ') || 'nothing'})`);
                }
                await page.goto(`${base}/blog/dixie_and_vegas/en/`, { waitUntil: 'load' }); await page.waitForTimeout(800);
                const before = await kept(page);
                deploy = make('d2d2d2d2', { stale: mode === 'stale', epochs: mode === 'epoch' ? { ...M1.epochs, '/img/': 99 } : null });
                asked = [];
                await page.goto(`${base}/`, { waitUntil: 'load' });
                const moved = await until(page, (c) => c['pelmeniboiler-d2d2d2d2']?.includes('/sw-manifest.json') && !c[`pelmeniboiler-${M1.deploy}`]);
                const after = (await kept(page))['pelmeniboiler-d2d2d2d2'] || [];
                if (mode === 'plain') {
                    const img = (before[`pelmeniboiler-${M1.deploy}`] || []).filter((u) => u.startsWith('/img/'));
                    ok(moved && after.includes(changed) && after.includes('/scripts/settings.js') && img.length > 0 && img.every((u) => after.includes(u)),
                        `Worker: a deploy keeps what it didn't change (${img.length} photos, settings.js) and takes the changed script (${JSON.stringify({ moved, n: after.length })})`);
                    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(500);
                    const tail = await page.evaluate(async (u) => (await (await fetch(u)).text()).slice(-15), changed);
                    ok(tail.includes('deploy 2'), `Worker: the next load gets the new deploy's script (${JSON.stringify(tail)})`);
                } else if (mode === 'stale') {
                    ok(!moved && !after.includes(changed), `Worker: a copy that isn't the deploy's (a stale server) is never kept; the old deploy stays (${JSON.stringify({ moved, has: after.includes(changed) })})`);
                } else {
                    ok(moved && !after.some((u) => u.startsWith('/img/')) && after.includes('/scripts/settings.js'),
                        `Worker: moving an epoch (cache-epochs.json) throws away what is kept under it, and only that (${after.filter((u) => u.startsWith('/img/')).length} photos left)`);
                }
                await ctx.close();
            }
        } finally { server.close(); }
    }, { slow: true });

    // --- ARIA stamped by build/aria.mjs, kept live by the runtime ---
    test(async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: 'load' });
        await page.waitForSelector('#settings-main-window', { state: 'attached', timeout: 8000 });
        const st = await page.evaluate(() => {
            const wins = [...document.querySelectorAll('.window')];
            const q = (s) => document.querySelector(s);
            return {
                unlabelled: wins.filter((w) => w.id && !document.getElementById(w.getAttribute('aria-labelledby') || '')).map((w) => w.id),
                close: [...document.querySelectorAll('.close-btn')].every((b) => b.getAttribute('aria-label')),
                tabs: document.querySelectorAll('.settings-nav [role="tab"][aria-controls]').length,
                listbox: q('.custom-dropdown-menu')?.getAttribute('role'),
                expanded: q('.custom-dropdown-toggle')?.getAttribute('aria-expanded'),
                pressed: [...document.querySelectorAll('button.filter-btn:not(.search-toggle)')].map((b) => b.getAttribute('aria-pressed')).join(','),
            };
        });
        ok(st.unlabelled.length === 0 && st.close, `ARIA: every window is labelled by its title and every close button is named (unlabelled: ${st.unlabelled.join(',') || 'none'})`);
        ok(st.tabs >= 3 && st.listbox === 'listbox' && st.expanded === 'false', `ARIA: settings tabs + language listbox are stamped (${JSON.stringify(st)})`);
        ok(/^true(,false)+$/.test(st.pressed), `ARIA: filter buttons carry aria-pressed (${st.pressed})`);

        // Read the dropdown straight away: any later click on the page closes it.
        const opened = await page.evaluate(() => {
            const t = document.querySelector('.custom-dropdown-toggle');
            t.click();
            return t.getAttribute('aria-expanded');
        });
        await page.evaluate(() => {
            document.querySelector('#settings-tab-theme').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            document.querySelectorAll('button.filter-btn:not(.search-toggle)')[1].click();
        });
        const live = await page.evaluate(() => ({
            expanded: document.querySelector('.custom-dropdown-toggle').getAttribute('aria-expanded'),
            tab: document.querySelector('#settings-tab-theme').getAttribute('aria-selected'),
            panel: document.querySelector('#settings-page-theme').classList.contains('active'),
            pressed: [...document.querySelectorAll('button.filter-btn:not(.search-toggle)')].map((b) => b.getAttribute('aria-pressed')).slice(0, 2).join(','),
        }));
        ok(opened === 'true' && live.expanded === 'false' && live.tab === 'true' && live.panel && live.pressed === 'false,true',
            `ARIA: states follow the UI — dropdown, keyboard tab switch, filter toggle (${JSON.stringify(live)})`);
        await ctx.close();
    });

    // ============ /ct125/: the manual app ============
    test(async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const page = await ctx.newPage();
        const errors = [], imgs = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('request', (r) => { if (r.resourceType() === 'image' && !/icon|favicon|logo|bike\.svg|^blob:|^data:/.test(r.url())) imgs.push(r.url()); });
        await page.goto(`${BASE}/ct125/`, { waitUntil: 'load' });
        await page.waitForSelector('.quick button');
        const manifest = await page.evaluate(() => document.querySelector('link[rel="manifest"]').getAttribute('href'));
        ok(manifest === '/ct125/manifest.json', `CT125: keeps its own app manifest (${manifest})`);

        await page.fill('#q', 'bash plate');
        await page.waitForSelector('#v-search .card');
        const found = await page.evaluate(() => [...document.querySelectorAll('#v-search .card h3')].map((h) => h.textContent).join(' | '));
        ok(/under cover/i.test(found), `CT125: an owner's word finds Honda's ("bash plate" → ${found.slice(0, 80)})`);

        // Every torque and spec row cites a manual page.
        await page.click('.tabs [data-v=torque]');
        const cited = await page.evaluate(() => { const rows = [...document.querySelectorAll('#v-torque .tq:last-of-type .row:not(.hd)')]; return { rows: rows.length, cited: rows.filter((r) => r.querySelector('.pg')).length }; });
        ok(cited.rows > 80 && cited.rows === cited.cited, `CT125: every specified torque cites its page (${cited.cited}/${cited.rows})`);

        // Odometer and ticks are kept on the device.
        await page.click('.tabs [data-v=service]');
        await page.click('#bedit'); await page.fill('#odo', '7450'); await page.click('#bsave');
        await page.click('.chk input');
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('.odometer');
        const kept = await page.evaluate(() => ({ odo: (document.querySelector('.odometer')?.getAttribute('aria-label') || ''), ticks: document.querySelectorAll('.chk input:checked').length, title: document.querySelector('.box .bh h3').textContent }));
        ok(/^7,450 mi/.test(kept.odo) && kept.ticks === 1 && /8,000/.test(kept.title), `CT125: odometer, due service and ticked jobs survive a reload (${JSON.stringify(kept)})`);

        // A second bike keeps its own odometer and ticks; the first is untouched.
        await page.click('#bedit'); await page.fill('#bname', 'Red'); await page.click('#bsave');
        await page.click('#bpick .custom-dropdown-toggle'); await page.click('#bpick .custom-dropdown-item[data-value="new"]');
        await page.waitForFunction(() => document.querySelector('#bike.editing') && document.querySelector('#odo').value === '');
        await page.click('#bsave');
        await page.waitForFunction(() => document.querySelectorAll('#bpick .custom-dropdown-item').length === 4);
        const second = await page.evaluate(() => ({ ticks: document.querySelectorAll('.chk input:checked').length, names: [...document.querySelectorAll('#bpick .custom-dropdown-item')].map((o) => o.textContent) }));
        await page.click('#bpick .custom-dropdown-toggle'); await page.click('#bpick .custom-dropdown-item >> text=Red');
        await page.waitForFunction(() => /^7,450/.test((document.querySelector('.odometer')?.getAttribute('aria-label') || '')));
        const first = await page.evaluate(() => ({ name: document.querySelector('.bike-name').textContent, ticks: document.querySelectorAll('.chk input:checked').length }));
        ok(second.ticks === 0 && first.name === 'Red' && first.ticks === 1, `CT125: each bike has its own name, odometer and ticks (${JSON.stringify({ second, first })})`);

        // A tick is dated, and the bike can switch to kilometres: the reading converts and the service list leads with km.
        {
            const tick = await page.evaluate(() => document.querySelector('.chk .tick-date')?.dataset.value);
            await page.click('#bedit'); await page.click('#bunit .custom-dropdown-toggle'); await page.click('#bunit .custom-dropdown-item[data-value="km"]');
            const field = await page.inputValue('#odo');
            await page.click('#bsave');
            await page.waitForFunction(() => /km/.test(document.querySelector('.odometer')?.getAttribute('aria-label') || ''));
            await page.click('.tabs [data-v=service]');
            const km = await page.evaluate(() => ({ odo: document.querySelector('.odometer').getAttribute('aria-label'), first: document.querySelector('.ms button b').textContent, under: document.querySelector('.ms button span').textContent }));
            ok(/^\d{4}-\d\d-\d\d$/.test(tick || '') && field === '11990' && /^11,990 km/.test(km.odo) && km.first === '1,000' && km.under === '600 mi', `CT125: ticks are dated; a bike can switch to km (${JSON.stringify({ tick, field, ...km })})`);
            await page.click('#bedit'); await page.click('#bunit .custom-dropdown-toggle'); await page.click('#bunit .custom-dropdown-item[data-value="mi"]'); await page.click('#bsave');
            await page.waitForFunction(() => /mi/.test(document.querySelector('.odometer')?.getAttribute('aria-label') || ''));
        }

        // History opens as a printable page; share bike makes a link and QR code that bring the bike to another device.
        {
            await page.click('.tabs [data-v=service]');
            await page.click('#hist');
            const hist = await page.evaluate(() => ({ shown: !document.querySelector('#histwin').hidden, services: document.querySelectorAll('#hbody section').length, jobs: document.querySelectorAll('#hbody li').length, rules: document.querySelectorAll('#hbody .blank').length, sign: /Owner's signature/.test(document.querySelector('#hbody').textContent), logo: !!document.querySelector('#hbody .doc-logo') }));
            await page.waitForSelector('#hqr svg');
            await page.click('#hclose');
            await page.click('#bshare');
            await page.waitForSelector('#qr svg');
            const url = await page.inputValue('#shareurl');
            await page.click('#shareclose');
            const other = await browser.newContext();
            const p4 = await other.newPage();
            // (the link names the public site; open it on the test server)
            await p4.goto(url.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: 'load' });
            await p4.waitForSelector('#sharewin:not([hidden]) [data-imp=add]');
            await p4.click('[data-imp=add]');
            await p4.waitForFunction(() => document.querySelector('.bike-name')?.textContent === 'Red' && /7,450/.test(document.querySelector('.odometer')?.getAttribute('aria-label') || ''));
            const recs = await p4.evaluate(() => Object.keys(localStorage).filter((k) => /:chk:/.test(k)).length);
            await other.close();
            ok(hist.shown && hist.services >= 1 && hist.jobs >= 1 && hist.rules > hist.jobs && hist.sign && hist.logo && /^https:\/\/pelmeniboiler\.github\.io\/ct125\/#bike=/.test(url) && recs >= 1, `CT125: history page and share-bike link round trip (${JSON.stringify({ ...hist, recs, len: url.length })})`);
        }

        // A photo on a ticked job travels in the bike file, is checked against its fingerprint, and imports read-only.
        {
            await page.click('.tabs [data-v=service]');
            for (let i = 0; i < 7 && !(await page.$('.addph')); i++) await page.click(`.ms button >> nth=${i}`);
            const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } });
            const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.addph')]);
            await chooser.setFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: shot });
            await page.waitForFunction(() => document.querySelector('.thumb img')?.naturalWidth > 0);
            // (read in the page: the site's tooltip lifts a title off whatever the mouse rests on, which only the page's own scripts still see)
            const dated = /^added \d/.test(await page.$eval('.thumb', (e) => e.getAttribute('title')));
            await page.click('#bshare');
            await page.waitForFunction(() => /photo\)/.test(document.querySelector('#sharefile')?.textContent || ''));
            const note = await page.textContent('#sharebody');
            const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#sharefile')]);
            const file = await dl.path();
            await page.click('#shareclose');
            const other = await browser.newContext();
            const p5 = await other.newPage();
            await p5.goto(`${BASE}/ct125/`, { waitUntil: 'load' });
            await p5.waitForSelector('#bpick');
            await p5.setInputFiles('#bikefilepick', file);
            await p5.waitForSelector('#sharewin:not([hidden]) [data-imp=add]');
            const imp = await p5.evaluate(() => ({ text: document.querySelector('#sharebody').textContent, ro: document.querySelector('#impro').getAttribute('aria-pressed') === 'true' }));
            await p5.click('[data-imp=add]');
            await p5.waitForFunction(() => /🔒/.test(document.querySelector('.bike-year')?.textContent || ''));
            await p5.click('.tabs [data-v=service]');
            for (let i = 0; i < 7 && !(await p5.$('.thumb')); i++) await p5.click(`.ms button >> nth=${i}`);
            await p5.waitForFunction(() => document.querySelector('.thumb img')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {});
            const got = await p5.evaluate(() => ({ year: document.querySelector('.bike-year').textContent, locked: document.querySelectorAll('.chk input[type=checkbox]:disabled').length, photo: document.querySelector('.thumb img')?.naturalWidth > 0, add: document.querySelectorAll('.addph').length }));
            await other.close();
            ok(dated && /use the bike file/.test(note) && /matches its fingerprint/.test(imp.text) && imp.ro && /🔒/.test(got.year) && got.locked > 0 && got.photo && got.add === 0,
                `CT125: a job's photo travels in the bike file, matches its fingerprint, and imports read-only (${JSON.stringify({ ro: imp.ro, ...got })})`);
        }

        // Upload for 72 hours (Litterbox, mocked): the link names the file, and a fresh device fetches the photos
        // and checks them against their fingerprints. Once the upload has expired, the link says so.
        {
            let uploaded = '', form = '';
            const litter = async (route) => {
                const req = route.request();
                if (req.method() === 'POST') { form = req.postData() || ''; uploaded = form.slice(form.indexOf('<!DOCTYPE html>'), form.lastIndexOf('</html>') + 7); return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: 'https://litter.catbox.moe/ab12cd.html' }); }
                return uploaded && /ab12cd\.html$/.test(req.url()) ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain' }, body: uploaded }) : route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
            };
            await page.context().route(/catbox\.moe/, (r) => r.abort('namenotresolved'));
            await page.click('#bshare');
            await page.waitForSelector('#shareup');
            const ways = await page.textContent('#sharebody');
            await page.click('#shareup');
            await page.click('#upgo');
            await page.waitForSelector('#upback');
            const blocked = await page.textContent('#sharebody');
            await page.click('#upback');
            await page.click('#shareclose');
            await page.context().unroute(/catbox\.moe/);
            await page.context().route(/catbox\.moe/, litter);
            await page.click('#bshare');
            await page.waitForSelector('#shareup');
            await page.click('#shareup');
            const warn = await page.textContent('#sharebody');
            await page.click('#upgo');
            await page.waitForFunction(() => /online until/.test(document.querySelector('#sharebody')?.textContent || ''));
            const url = await page.inputValue('#shareurl'), noUp = !(await page.$('#shareup'));
            await page.click('#shareclose');
            const other = await browser.newContext();
            await other.route(/catbox\.moe/, litter);
            const p7 = await other.newPage();
            await p7.goto(url.replace('https://pelmeniboiler.github.io', BASE), { waitUntil: 'load' });
            await p7.waitForSelector('#sharewin:not([hidden]) [data-imp=add]');
            const imp = await p7.textContent('#sharebody');
            await p7.click('[data-imp=add]');
            await p7.waitForFunction(() => /🔒/.test(document.querySelector('.bike-year')?.textContent || ''));
            await p7.click('.tabs [data-v=service]');
            for (let i = 0; i < 7 && !(await p7.$('.thumb')); i++) await p7.click(`.ms button >> nth=${i}`);
            await p7.waitForFunction(() => document.querySelector('.thumb img')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {});
            const photo = await p7.evaluate(() => document.querySelector('.thumb img')?.naturalWidth > 0);
            const p8 = await other.newPage();
            await p8.goto(url.replace('https://pelmeniboiler.github.io', BASE).replace(/until=\d+/, 'until=1000000000'), { waitUntil: 'load' });
            await p8.waitForSelector('#sharewin:not([hidden]) [data-imp]');
            const gone = await p8.textContent('#sharebody');
            await other.close();
            await page.context().unroute(/catbox\.moe/);
            ok(/third party/.test(ways) && /couldn’t reach Litterbox/.test(blocked) && /Is this okay\?/.test(warn) && /Litterbox/.test(warn) && /can’t be taken down/.test(warn) && /time"\r?\n\r?\n72h/.test(form) && /&file=ab12cd\.html&until=\d+$/.test(url) && noUp && /matches its fingerprint/.test(imp) && photo && /online until/.test(gone) && !/matches/.test(gone),
                `CT125: upload for 72 hours brings the photos along by link, and says when it has expired (${JSON.stringify({ url: url.slice(-40), noUp, photo, imp: imp.slice(0, 120), gone: gone.slice(0, 160) })})`);
        }

        // On a phone the share window stays centred and whole (the site's phone layout pins .window to the corner).
        {
            const ph = await browser.newContext({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true });
            const pp = await ph.newPage();
            await pp.goto(`${BASE}/ct125/`, { waitUntil: 'load' });
            await pp.click('#bshare');
            await pp.waitForSelector('#shareurl');
            const r = await pp.evaluate(() => { const b = document.querySelector('#sharewin').getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); });
            await ph.close();
            ok(r[0] >= 0 && r[1] >= 0 && r[2] <= 412 && r[3] <= 839, `CT125: the share window fits a phone screen (${r})`);
        }

        // Owners: an earlier owner can be added; back-filling an old service takes its mileage, leaves the date open,
        // and is credited to whoever owned the bike then. Services after the current owner's handover don't ask.
        {
            const o2 = await browser.newContext();
            const p6 = await o2.newPage();
            await p6.goto(`${BASE}/ct125/`, { waitUntil: 'load' });
            await p6.waitForSelector('#bedit');
            await p6.click('#bedit'); await p6.fill('#odo', '6971');
            await p6.click('#addowner'); await p6.fill('.owner-row:last-child .ow-n', 'W.S. Zhulkovsky'); await p6.fill('.owner-row:last-child .ow-o', '1500');
            await p6.click('#addowner'); await p6.fill('.owner-row:last-child .ow-n', 'Charles Doe'); await p6.fill('.owner-row:last-child .ow-o', '0');
            await p6.click('#bsave');
            await p6.waitForFunction(() => /Zhulkovsky’s/.test(document.querySelector('.bike-year')?.textContent || ''));
            await p6.click('.tabs [data-v=service]'); await p6.click('.ms button >> nth=0');
            await p6.click('.chk input[type=checkbox] >> nth=0');
            const old = await p6.evaluate(() => ({ odo: document.querySelector('.tick-odo').value, date: document.querySelector('.tick-date').dataset.value, by: document.querySelector('.by-dd .custom-dropdown-toggle')?.textContent.trim() }));
            await p6.click('.ms button >> nth=2'); await p6.click('.chk input[type=checkbox] >> nth=0');
            const fresh = await p6.evaluate(() => ({ pickers: document.querySelectorAll('.by-dd').length, date: document.querySelector('.tick-date').dataset.value }));
            await p6.click('#bedit'); await p6.click('#bro'); await p6.click('#bsave');
            const count = await p6.evaluate(() => document.querySelector('.owner-count')?.textContent);
            const chuck = await p6.evaluate(() => /formerly Chuck’s/.test(document.querySelector('.bike-year').textContent));
            const look = await p6.evaluate(() => ({ worth: /no date/.test(document.querySelector('.ro-note')?.textContent || ''), tip: !!document.querySelector('.look') }));
            await p6.goto(`${BASE}/ct125/#page=2-16`, { waitUntil: 'load' });
            await p6.waitForFunction(() => !document.querySelector('#viewer').hidden);
            const cited = await p6.evaluate(() => [...document.querySelectorAll('#vpanel .gbtn')].map((b) => b.textContent).join('|'));
            await o2.close();
            ok(count === '2 owners' && chuck && look.worth && look.tip && /Valve clearance/.test(cited) && old.odo === '600' && old.date === '' && /Charles Doe/.test(old.by) && fresh.pickers === 0 && /^\d{4}-/.test(fresh.date), `CT125: owner history and who did each job (${JSON.stringify({ old, fresh, count, chuck, look, cited })})`);
        }

        // Dates use the app's own calendar (two colours, no browser picker), and number fields have no spinners.
        {
            const native = await page.evaluate(() => document.querySelectorAll('#v-service input[type=date]').length);
            await page.click('.chk .tick-date');
            await page.waitForSelector('.cal');
            await page.click('.cal-foot button >> text=Today');
            const picked = await page.evaluate(() => ({ open: !!document.querySelector('.cal'), value: document.querySelector('.chk .tick-date').dataset.value, spin: getComputedStyle(document.querySelector('.tick-odo')).appearance }));
            ok(native === 0 && !picked.open && /^\d{4}-\d\d-\d\d$/.test(picked.value) && picked.spin === 'textfield', `CT125: dates use the app's calendar; numbers have no spinners (${JSON.stringify({ native, ...picked })})`);
        }

        // Things people do by accident or on purpose.
        {
            const probe = async (opts, fn) => { const cx = await browser.newContext(opts); const pp = await cx.newPage(); const errs = []; pp.on('pageerror', (e) => errs.push(e.message)); try { return { ...(await fn(pp)), errs: errs.length }; } finally { await cx.close(); } };
            const proto = await probe({}, async (pp) => { await pp.goto(`${BASE}/ct125/#tab=__proto__`, { waitUntil: 'load' }); await pp.waitForSelector('.quick button'); return { ok: true }; });
            const late = await probe({ timezoneId: 'America/Los_Angeles' }, async (pp) => {
                await pp.clock.setFixedTime(new Date('2026-11-17T20:30:00-08:00'));
                await pp.goto(`${BASE}/ct125/#tab=service`, { waitUntil: 'load' }); await pp.waitForSelector('.chk input');
                await pp.click('.chk input[type=checkbox] >> nth=0');
                return { day: await pp.getAttribute('.tick-date', 'data-value') };
            });
            const odo = await probe({}, async (pp) => {
                await pp.goto(`${BASE}/ct125/`, { waitUntil: 'load' }); await pp.waitForSelector('#bedit');
                await pp.click('#bedit'); await pp.fill('#odo', '12345678'); await pp.click('#bsave');
                const big = await pp.getAttribute('.odometer', 'aria-label');
                await pp.click('#bedit'); await pp.fill('#odo', '-50'); await pp.click('#bsave');
                return { big, neg: await pp.getAttribute('.odometer', 'aria-label') };
            });
            const bad = await probe({}, async (pp) => { await pp.goto(`${BASE}/ct125/#bike=zAAAA`, { waitUntil: 'load' }); await pp.waitForSelector('#sharewin:not([hidden])'); return { text: await pp.textContent('#sharebody') }; });
            const visit = await probe({}, async (pp) => { await pp.goto(`${BASE}/ct125/#year=2023&tab=service`, { waitUntil: 'load' }); await pp.waitForSelector('.chk input'); return { locked: await pp.$eval('.chk input[type=checkbox]', (x) => x.disabled) }; });
            ok(proto.errs === 0 && late.day === '2026-11-17' && /^12,345,678 mi/.test(odo.big) && /^0 mi/.test(odo.neg) && /incomplete or damaged/.test(bad.text) && visit.locked,
                `CT125: odd links, a US evening, huge or negative odometers, broken share links, and a year opened from a link (${JSON.stringify({ proto, late, odo, bad: !!bad.text, visit })})`);
        }

        // Tools owned counts every tool on the list, not only the priced ones.
        await page.click('.tabs [data-v=tools]');
        const tools = await page.evaluate(() => ({ shown: document.querySelector('.tl-sum b').textContent, rows: document.querySelector('#v-tools .box').querySelectorAll('.trow').length, opt: document.querySelector('#v-tools .box').querySelectorAll('.tag2').length }));
        ok(tools.shown === `0 / ${tools.rows - tools.opt}` && tools.rows > 8, `CT125: tools owned is out of all listed tools (${JSON.stringify(tools)})`);
        await page.click('.tabs [data-v=service]');
        const inst = await page.evaluate(() => { const b = document.querySelector('#install'); b.click(); return { shown: !b.hidden, how: document.querySelector('#installhow').textContent }; });
        ok(inst.shown && /Install app|Home Screen/i.test(inst.how), `CT125: Install is offered at the top and says where to find it when the browser has no prompt (${inst.how})`);

        // The 2023+ (JA65) year: km schedule with the oil filter, its own part numbers and prices, both code systems.
        {
            const p2 = await ctx.newPage();
            await acceptDialogs(p2); // (changing the model of a bike with ticks asks first)
            await p2.goto(`${BASE}/ct125/`, { waitUntil: 'load' });
            await p2.waitForSelector('#bedit');
            await p2.click('#bedit');
            const labels = await p2.evaluate(() => [...document.querySelectorAll('#byear .custom-dropdown-item')].map((o) => o.textContent).join(' / '));
            await p2.click('#byear .custom-dropdown-toggle'); await p2.click('#byear .custom-dropdown-item[data-value="2023:2024"]'); await p2.click('#bsave');
            await p2.waitForFunction(() => /JA65/.test(document.querySelector('.bike-year')?.textContent || '') && /2023/.test(document.querySelector('#sub')?.textContent || ''));
            await p2.click('.tabs [data-v=service]');
            const y = await p2.evaluate(() => ({ unit: document.querySelector('.box .bh h3').textContent, filter: [...document.querySelectorAll('.chk .nm2')].some((n) => /oil filter$/i.test(n.firstChild.textContent.trim())), pn: document.querySelector('#shopbox')?.textContent.includes('15412-MGS-D21'), tools: !document.querySelector('.tabs [data-v=tools]').hidden }));
            y.labels = labels;
            await p2.click('.tabs [data-v=codes]');
            const codes = await p2.evaluate(() => document.querySelectorAll('#v-codes .dt').length);
            ok(/^(12,000 km|7,500 mi)$/.test(y.unit) && y.filter && y.pn && y.tools && codes === 3 && /2022 \(JA55\) \/ 2023 \(JA65\)/.test(y.labels), `CT125: the 2023+ year has its km schedule, oil filter part, tools and both code tables (${JSON.stringify({ ...y, codes })})`);
            await p2.click('#bedit'); await p2.click('#byear .custom-dropdown-toggle'); await p2.click('#byear .custom-dropdown-item[data-value="2021:2021"]'); await p2.click('#bsave');
            await p2.waitForFunction(() => /2021/.test(document.querySelector('#sub')?.textContent || ''));
            await p2.close();
        }

        // Links open what they name, and the address follows what is on screen.
        {
            const p3 = await ctx.newPage();
            await p3.goto(`${BASE}/ct125/#year=2023&guide=engine-oil-filter`, { waitUntil: 'load' });
            await p3.waitForFunction(() => !document.querySelector('#guide').hidden);
            const g = await p3.evaluate(() => ({ title: document.querySelector('#gtitle').textContent, year: document.querySelector('.bike-year').textContent }));
            await p3.click('#gclose');
            await p3.click('.tabs [data-v=specs]');
            await p3.fill('#sf', 'fork');
            await p3.waitForFunction(() => /tab=specs&q=fork/.test(location.hash));
            ok(g.title === 'Engine oil filter' && /JA65/.test(g.year), `CT125: a link opens its guide and year, and the address tracks the view (${JSON.stringify(g)})`);
            await p3.close();
        }

        // No page of Honda's manual is ever served: a citation opens as text.
        await page.click('.chk .pg');
        const cite = await page.evaluate(() => ({ nopdf: document.querySelector('#viewer').classList.contains('nopdf'), load: !!document.querySelector('#vpanel [data-do=pick]'), img: !document.querySelector('#vimg').hidden }));
        ok(cite.nopdf && cite.load && !cite.img && imgs.length === 0 && errors.length === 0, `CT125: without the owner's PDF a page is a citation, no scans requested (${JSON.stringify(cite)}, images=${imgs.length}, errors=${errors.join(';') || 'none'})`);
        await page.keyboard.press('Escape');

        // The owner's own PDF, read on their device, fills the viewer and is remembered.
        const mk = await ctx.newPage();
        await mk.setContent(Array.from({ length: 3 }, (_, i) => `<div style="page-break-after:always;font:90px sans-serif">PDF ${i + 1}</div>`).join(''));
        const pdfBytes = await mk.pdf({ width: '8.5in', height: '11in' });
        await mk.close();
        await page.click('.tabs [data-v=pages]');
        await page.setInputFiles('#pdfpick', { name: 'mine.pdf', mimeType: 'application/pdf', buffer: pdfBytes });
        await page.waitForFunction(() => document.querySelector('.prow img')?.src.startsWith('blob:'), null, { timeout: 20000 });
        await page.reload({ waitUntil: 'load' });
        const again = await page.waitForFunction(() => document.querySelector('.prow img')?.src.startsWith('blob:'), null, { timeout: 20000 }).then(() => true, () => false);
        await page.click('.prow');
        const shown = await page.waitForFunction(() => !document.querySelector('#vimg').hidden && document.querySelector('#vimg').naturalWidth > 1000, null, { timeout: 20000 }).then(() => true, () => false);
        const warn = await page.evaluate(() => !!document.querySelector('#v-pages .flag'));
        ok(again && shown && warn, `CT125: a loaded PDF renders pages, is remembered, and a wrong page count is flagged (remembered=${again}, shown=${shown}, flagged=${warn})`);
        // A PDF whose fingerprint the year's data lists is recognised and gets its page offset.
        {
            await page.keyboard.press('Escape');
            const fp = (await import('node:crypto')).createHash('sha256').update(pdfBytes).digest('hex').slice(0, 16);
            const shown1 = await page.textContent('#v-pages .bar');
            const fc = await browser.newContext({ serviceWorkers: 'block' });
            await fc.route(/\/ct125\/data\/\d+\.json$/, async (r) => { const res = await r.fetch(); const d = await res.json(); d.source.files = [{ fp, shift: 2 }]; r.fulfill({ response: res, json: d }); });
            const pf = await fc.newPage();
            await pf.goto(`${BASE}/ct125/`, { waitUntil: 'load' });
            await pf.waitForSelector('#bedit'); // the app is ready: a click before this lands on nothing on a slow machine
            await pf.click('.tabs [data-v=pages]');
            await pf.waitForSelector('#v-pages .bar', { timeout: 20000 }).catch(() => {});
            await pf.setInputFiles('#pdfpick', { name: 'mine.pdf', mimeType: 'application/pdf', buffer: pdfBytes });
            await pf.waitForFunction(() => /indexed copy/.test(document.querySelector('#v-pages .bar')?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
            const got = await pf.evaluate(() => ({ bar: (document.querySelector('#v-pages .bar')?.textContent || '(no bar)').replace(/\s+/g, ' '), flag: !!document.querySelector('#v-pages .flag') }));
            await fc.close();
            ok(shown1.includes(`fingerprint ${fp}`) && /✓ indexed copy/.test(got.bar) && /Page offset\s*−\s*2\s*\+/.test(got.bar) && !got.flag,
                `CT125: a PDF shows its fingerprint, and a listed one is recognised with its page offset (${JSON.stringify({ fp, ...got })})`);
        }
        await ctx.close();
    }, { slow: true });

    // Roundup: page-level regressions found by a sweep of every page, theme and screen size.
    test(async () => {
        const lum = (c) => { const m = c.match(/color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/); const v = m ? m.slice(1, 4).map(Number) : c.match(/[\d.]+/g).slice(0, 3).map((x) => x / 255); return v.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0); };
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const themed = async (theme, view = { viewport: { width: 1280, height: 800 } }) => { const c = await browser.newContext({ ...view, serviceWorkers: 'block' }); await c.addInitScript((t) => { localStorage.setItem('pelmeniboiler-theme', t); localStorage.setItem('pelmeniboiler-mode', 'lcd'); }, theme); return c; };
        const phone = { viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true };

        // The build puts its theme <script> after real stylesheet links only, never inside a script's text.
        const c1 = await browser.newContext({ serviceWorkers: 'block' }); const errs = [];
        for (const u of ['/tools/sofrut.html', '/tools/sofrut2.html']) { const p = await c1.newPage(); p.on('pageerror', (e) => errs.push(`${u}: ${e.message}`)); await p.goto(`${BASE}${u}`, { waitUntil: 'load' }); await p.close(); }
        ok(errs.length === 0, `Roundup: sofrut tools load without script errors (${errs.join('; ') || 'none'})`);
        // The zine fits its column on a phone.
        const pz = await (await browser.newContext({ ...phone, serviceWorkers: 'block' })).newPage();
        await pz.goto(`${BASE}/zine/en/`, { waitUntil: 'load' });
        const zw = await pz.evaluate(() => document.documentElement.scrollWidth);
        await pz.context().close(); await c1.close();
        ok(zw <= 412, `Roundup: the zine's pictures fit a phone screen (page ${zw}px wide)`);
        // Pages that once ran wider than a phone: Graflect text (its own word space now wraps) and two tools.
        const pw2 = await browser.newContext({ ...phone, serviceWorkers: 'block' }); const widths = {};
        for (const u of ['/blog/graflect.html', '/tools/gt.html', '/tools/definitionviewer.html']) { const p = await pw2.newPage(); await p.goto(`${BASE}${u}`, { waitUntil: 'load' }); widths[u] = await p.evaluate(() => Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('aside')].map((a) => a.scrollWidth - a.clientWidth + 412))); await p.close(); }
        await pw2.close();
        ok(Object.values(widths).every((w) => w <= 412), `Roundup: Graflect text and the tools fit a phone (${JSON.stringify(widths)})`);
        // Right-to-left: the RSS menu opens inwards in Hebrew instead of widening the page.
        const ph = await browser.newContext({ ...phone, serviceWorkers: 'block' }); await ph.addInitScript(() => localStorage.setItem('pelmeniboiler-lang', 'he'));
        const pr = await ph.newPage(); await pr.goto(`${BASE}/`, { waitUntil: 'load' }); await pr.click('#blog-window .rss-btn'); await settled(pr);
        const rw = await pr.evaluate(() => { const r = document.querySelector('#blog-window .rss-dropdown-content').getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, left: Math.round(r.left) }; });
        await ph.close();
        ok(rw.sw <= 412 && rw.left >= 0, `Roundup: the RSS menu stays on screen in Hebrew (${JSON.stringify(rw)})`);
        // Moroz: title text readable on its frosted bar.
        const cm = await themed('moroz'); const pm = await cm.newPage(); await pm.goto(`${BASE}/`, { waitUntil: 'load' });
        const mz = await pm.evaluate(() => { const t = document.querySelector('.title-bar'); return [getComputedStyle(t).color, getComputedStyle(t).backgroundColor]; });
        await cm.close();
        ok(ratio(...mz) >= 3, `Roundup: Moroz title bars are readable (contrast ${ratio(...mz).toFixed(2)})`);
        // WordArt: the launcher bar fits a phone.
        const cw = await themed('wordart', phone); const pw = await cw.newPage(); await pw.goto(`${BASE}/`, { waitUntil: 'load' });
        const ww = await pw.evaluate(() => document.querySelector('.start-menu').getBoundingClientRect().right);
        await cw.close();
        ok(ww <= 412, `Roundup: WordArt's launcher fits a phone (right edge ${Math.round(ww)}px)`);
        // Funky: every random palette keeps title-bar text and body text readable. (There are no fades;
        // the wait for running colour transitions stays as a guard.)
        const cf = await themed('funky'); const pf = await cf.newPage(); let worst = 99;
        for (let i = 0; i < 30; i++) { await pf.goto(`${BASE}/`, { waitUntil: 'load' }); await pf.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running' && /color/i.test(a.transitionProperty || ''))); const [bar, text, bg] = await pf.evaluate(() => { const t = getComputedStyle(document.querySelector('.title-bar')); return [t.backgroundColor, getComputedStyle(document.body).color, getComputedStyle(document.body).backgroundColor].concat([t.color]); }).then((v) => [[v[3], v[0]], [v[1], v[2]]]).then(([a, b]) => [ratio(...a), ratio(...b), 0]); worst = Math.min(worst, bar, text); }
        await cf.close();
        ok(worst >= 3, `Roundup: Funky's random palettes stay readable (worst contrast over 30 draws ${worst.toFixed(2)})`);
    }, { slow: true });

    // A link to a window opens it: the clock link in the proportional-hours post, and arriving at /index.html#zman-clock-window.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage();
        const isOpen = () => p.evaluate(() => { const w = document.getElementById('zman-clock-window'); return !!w && getComputedStyle(w).display !== 'none' && !w.classList.contains('init-closed'); });
        await p.goto(`${BASE}/blog/you-should-sometimes-tell-time-using-proportional-hours.html`, { waitUntil: 'load' });
        await p.waitForSelector('a[href="#zman-clock-window"]');
        const before = await isOpen();
        await p.click('a[href="#zman-clock-window"]'); await frame(p);
        const fromLink = await isOpen();
        await p.goto(`${BASE}/index.html#zman-clock-window`, { waitUntil: 'load' }); await settled(p);
        const onArrival = await isOpen();
        await c.close();
        ok(!before && fromLink && onArrival, `Window links: the clock link opens shaon.zmanim, and so does arriving with its hash (${JSON.stringify({ before, fromLink, onArrival })})`);
    });

    // The vault: a translation that makes the author a man, adds a dash she didn't write, drops her
    // semicolon, or misnames a settled term is caught; a faithful one isn't.
    test(async () => {
        const { judge, loadRules } = await import('../build/vault-check.mjs');
        const rules = await loadRules();
        const rulesOf = (lang, en, t) => judge(rules, lang, en, t).map((h) => h.rule).sort();
        const bad = {
            masc: rulesOf('ru', 'I was sure.', 'Я был уверен.'),
            mascHe: rulesOf('he', "I'm glad.", 'אני שמח.'),
            dash: rulesOf('de', 'Motorcycles are great, mostly.', 'Motorräder sind toll — meistens.'),
            semi: rulesOf('ja', 'It works; mostly.', 'うまくいきます。だいたいは。'),
            term: rulesOf('de', 'The Great Escape', 'Die große Flucht'),
            claude: rulesOf('ru', 'Claude', 'Клод'),
        };
        const good = [rulesOf('ru', 'I was sure.', 'Я была уверена.'), rulesOf('he', "I'm glad.", 'אני שמחה.'), rulesOf('de', 'The Great Escape', 'Gesprengte Ketten'), rulesOf('ru', 'Washington', 'Вашингтон')];
        const caught = bad.masc.includes('author-feminine') && bad.mascHe.includes('author-feminine') && bad.dash.includes('no-new-dash')
            && bad.semi.includes('keep-semicolons') && bad.term.some((r) => r.startsWith('term:')) && bad.claude.includes('claude-latin') && good.every((g) => g.length === 0);
        // ...and the Graflect dictionary ships the words learned from her articles.
        const gd = await fs.readFile(path.join(ROOT, 'scripts/blog/demos/graflect-data.js'), 'utf-8');
        const learned = Object.keys(JSON.parse((gd.match(/const articleWordMap = (\{.*\});/) || [, '{}'])[1])).length;
        ok(caught && learned > 1000, `Vault rules catch the wrong lines and pass the right ones; Graflect learned ${learned} words from the articles (${JSON.stringify({ bad, good })})`);
        // The Graflect grader: leave one article out, score against her own Graflect. The dictionary is the floor.
        const ev = await import('../build/gt-eval.mjs');
        const rows = await ev.evaluate(ev.dictionarySystem(await ev.graflectData()));
        const right = rows.reduce((a, r) => a + r.right, 0), words = rows.reduce((a, r) => a + r.words, 0);
        ok(rows.length >= 8 && right / words >= 0.6, `Graflect grader: the dictionary spells ${(100 * right / words).toFixed(0)}% of held-out words as she does, over ${rows.length} articles`);
    });

    // The Graflect queue: lines with no Graflect, drafted from the dictionary, published (mocked) as one commit.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        let tree = null;
        await c.route('https://api.github.com/**', async (route) => {
            const req = route.request(), u = new URL(req.url());
            const j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            const m = u.pathname.match(/\/contents\/(.+)$/);
            if (m) return j({ content: Buffer.from(await fs.readFile(path.join(ROOT, m[1]), 'utf-8'), 'utf8').toString('base64') });
            if (/ref\/heads\/main$/.test(u.pathname)) return j({ object: { sha: 'base1' } });
            if (/git\/refs$/.test(u.pathname)) return j({}, 201);
            if (/git\/commits\/base1$/.test(u.pathname)) return j({ tree: { sha: 't0' } });
            if (/git\/trees$/.test(u.pathname)) { tree = JSON.parse(req.postData()); return j({ sha: 't1' }); }
            if (/git\/commits$/.test(u.pathname)) return j({ sha: 'c1' });
            if (/git\/refs\/heads\//.test(u.pathname)) return j({});
            if (/pulls$/.test(u.pathname)) return j({ html_url: 'https://github.com/x/y/pull/1' });
            return j({ message: 'unexpected' }, 500);
        });
        // A built draft (build/g2p/draft.py) wins over the word list for its piece of text; the rest draft as before.
        // Its own queue (what's still missing changes as she writes): Sunshine's photo descriptions.
        const sunEn = JSON.parse(await fs.readFile(path.join(ROOT, 'localization/sunshine.json'), 'utf-8')).en;
        const fixtureQueue = { files: { sunshine: Object.entries(sunEn).filter(([k]) => k.startsWith('sunshine_alt')).slice(0, 8).map(([key, en]) => ({ key, en })) } };
        await c.route(`${BASE}/tools/gt-queue.json`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureQueue) }));
        const q0 = fixtureQueue.files.sunshine[0].en;
        await c.route(`${BASE}/tools/gt-drafts.json`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ segments: { [q0]: 'lüs wait kīkæps ‹test›' } }) }));
        await p.goto(`${BASE}/tools/gt.html`, { waitUntil: 'load' });
        await p.waitForSelector('#queue-list button');
        await p.click('#queue-list button:has-text("sunshine")');
        const built = await p.evaluate(() => document.getElementById('slug-input').value);
        await p.click('#skip-btn');
        const first = await p.evaluate(() => ({ slug: document.getElementById('slug-input').value, gt: document.getElementById('graflect-input').value, latin: document.getElementById('queue-status').textContent }));
        let n = 0; while (await p.evaluate(() => !document.getElementById('submit-btn').hidden) && n < 40) { await p.click('#submit-btn'); n++; }
        await p.fill('#gh-token', 'test-token'); await p.dispatchEvent('#gh-token', 'change');
        await p.click('#queue-publish-btn'); await p.waitForFunction(() => /published|✗/.test(document.getElementById('queue-pub-status').textContent));
        const committed = tree ? tree.tree.map((t) => t.path).sort() : [];
        const sun = tree && JSON.parse(tree.tree.find((t) => t.path === 'localization/sunshine.json').content);
        const left = await p.evaluate(() => localStorage.getItem('pelmeniboiler-gt-queue'));
        await c.close();
        ok(built === 'lüs wait kīkæps ‹test›' && /[-]/.test(first.gt) && /‹[^›]+›/.test(first.slug) && /Left in Latin/.test(first.latin)
            && JSON.stringify(committed) === JSON.stringify(['localization/sunshine.json', 'localization/tl-status.json'])
            && sun && fixtureQueue.files.sunshine.slice(1).every(({ key }) => /[\uE000-\uF8FF]/.test(sun.gt[key] || '')) && left === '{}' && !errs.length,
            `Graflect queue: uses a built draft where there is one, drafts the rest in SLUG from the dictionary, marks Latin, publishes the file and the tracker in one commit (${JSON.stringify({ built, n, committed, left, errs })})`);
    });

    // The Graflect queue spells text at every depth (inside <i>, <b>, <li>…), keeps the tags, and leaves keyboard keys alone.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        const line = '<i>Like paper, no less.</i> I <b>use</b> the <kbd>HEEL</kbd> key';
        await c.route(`${BASE}/tools/gt-queue.json`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: { nested: [{ key: 'k1', en: line }] } }) }));
        await c.route(`${BASE}/tools/gt-drafts.json`, (r) => r.fulfill({ status: 404, body: '' }));
        await p.goto(`${BASE}/tools/gt.html`, { waitUntil: 'load' });
        await p.waitForSelector('#queue-list button');
        await p.click('#queue-list button:has-text("nested")');
        const segs = [];
        for (let n = 0; n < 10 && await p.evaluate(() => !document.getElementById('submit-btn').hidden && document.getElementById('current-segment-container').textContent !== '---'); n++) {
            segs.push(await p.evaluate(() => document.getElementById('current-segment-container').textContent));
            await p.click('#submit-btn');
        }
        const saved = JSON.parse(await p.evaluate(() => localStorage.getItem('pelmeniboiler-gt-queue')) || '{}')['nested::k1'] || '';
        await c.close();
        const inside = (tag) => ((saved.match(new RegExp(`<${tag}>(.*?)</${tag}>`)) || [])[1] || '');
        ok(segs.length === 5 && /[\uE000-\uF8FF]/.test(inside('i')) && !/[A-Za-z]{3}/.test(inside('i')) && /[\uE000-\uF8FF]/.test(inside('b')) && saved.includes('<kbd>HEEL</kbd>') && !errs.length,
            `Graflect queue: spells the text inside formatting, keeps the tags, leaves keys alone (${JSON.stringify({ segs, kbd: saved.includes('<kbd>HEEL</kbd>'), errs })})`);
    });

    // Translation review: lines with back-translations, questions with options; her answers go back as one commit.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 900 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await acceptDialogs(p, 'Is this the right word for tyres?');
        let tree = null;
        // A fixture, so the test doesn't depend on how far the real review has got: CT125 with every question open.
        const fixture = JSON.parse(await fs.readFile(path.join(process.cwd(), 'vault/reviews/ct125.json'), 'utf-8'));
        fixture.round = 1;
        for (const q of fixture.questions) { q.status = 'open'; delete q.answer; q.thread = q.thread.filter((t) => t.who === 'claude').slice(0, 1); }
        const reviewFile = JSON.stringify(fixture);
        // A second article in another language (a Graflect round), to switch to.
        const gtFile = JSON.stringify({ article: 'gtfix', kind: 'graflect', title: 'Graflect proofreading', round: 1, langs: ['gt'], lines: { w: { en: 'we', gt: { text: '\uece7', back: 'wī' } } },
            questions: [{ id: 'g1', key: 'w', lang: 'gt', ask: '“we”?', options: [{ text: 'wī', why: 'yours' }, { text: 'w·ī', why: 'CMUdict' }], pick: 0, status: 'open', thread: [] }] });
        await c.route(`${BASE}/localization/reviews/**`, (route) => { const u = route.request().url(); route.fulfill({ status: 200, contentType: 'application/json',
            body: u.endsWith('index.json') ? JSON.stringify([{ article: 'ct125', title: fixture.title, round: 1, open: fixture.questions.length }, { article: 'gtfix', title: 'Graflect proofreading', round: 1, open: 1 }]) : u.endsWith('gtfix.json') ? gtFile : reviewFile }); });
        await c.route('https://api.github.com/**', async (route) => {
            const req = route.request(), u = new URL(req.url());
            const j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            if (/\/contents\/vault\/reviews\/ct125\.json/.test(u.pathname)) return j({ content: Buffer.from(reviewFile, 'utf8').toString('base64') });
            if (/ref\/heads\/main$/.test(u.pathname) && req.method() === 'GET') return j({ object: { sha: 'base1' } });
            if (/git\/commits\/base1$/.test(u.pathname)) return j({ tree: { sha: 't0' } });
            if (/git\/trees$/.test(u.pathname)) { tree = JSON.parse(req.postData()); return j({ sha: 't1' }); }
            if (/git\/commits$/.test(u.pathname)) return j({ sha: 'c1' });
            if (/git\/refs\/heads\/main$/.test(u.pathname)) return j({});
            return j({ message: 'unexpected' }, 500);
        });
        await p.goto(`${BASE}/tools/review.html?article=ct125`, { waitUntil: 'load' });
        await p.waitForSelector('.line .back');
        const shown = await p.evaluate(() => ({ lines: document.querySelectorAll('.line').length, backs: document.querySelectorAll('.back').length, qs: document.querySelectorAll('.q[data-id]').length, en: document.querySelector('.line .en').textContent }));
        const firstQ = await p.$eval('.q[data-id]', (q) => q.dataset.id);
        await p.click(`.q[data-id="${firstQ}"] .opt[data-pick="1"]`);
        await p.fill(`.q[data-id="${firstQ}"] textarea[data-field="note"]`, 'This one, please.');
        await p.click('.line [data-ask]');
        await p.click('details.gh summary'); await p.fill('#gh-token', 'test-token'); await p.dispatchEvent('#gh-token', 'change');
        await p.click('#send'); await p.waitForFunction(() => /Sent|✗/.test(document.getElementById('status').textContent));
        const sent = tree && JSON.parse(tree.tree[0].content);
        const q = sent && sent.questions.find((x) => x.id === firstQ), asked = sent && sent.questions.at(-1);
        // Switching articles shows the new article's languages, not the old one's.
        await p.click('#pick-article + .pel-select .custom-dropdown-toggle'); await p.click('#pick-article + .pel-select .custom-dropdown-item >> text=/Graflect/'); await p.waitForFunction(() => /Graflect/.test(document.getElementById('review-title').textContent));
        const switched = await p.$$eval('.q[data-id] .opt', (o) => o.length);
        await c.close();
        ok(shown.lines > 20 && shown.backs > 40 && shown.qs > 5 && shown.en.trim() && tree && tree.tree[0].path === 'vault/reviews/ct125.json'
            && q.status === 'answered' && q.answer.pick === 1 && q.thread.at(-1).who === 'wendy' && asked.thread[0].text === 'Is this the right word for tyres?' && switched === 2 && !errs.length,
            `Translation review: shows lines, back-translations and questions; sends her pick, note and new question as one commit; switching articles shows the new one's questions (${JSON.stringify({ shown: { ...shown, en: undefined }, switched, errs })})`);
    });

    // The daylight figure: the north pole turns the axis through the year, dated in the Hebrew calendar.
    test(async () => {
        const c = await colour(await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }));
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/blog/you-should-sometimes-tell-time-using-proportional-hours.html`, { waitUntil: 'load' });
        await p.waitForSelector('#zh-daylight .zh-knob');
        const read = () => p.evaluate(() => ({ date: document.querySelector('#zh-daylight .zh-knob').getAttribute('aria-valuetext'), text: document.querySelector('#zh-daylight .zh-scene').textContent }));
        const caption = await p.evaluate(() => !!document.querySelector('#zh-daylight')?.closest('figure')?.querySelector('figcaption'));
        await p.$eval('#zh-daylight', (s) => s.scrollIntoView({ block: 'center' }));
        // LCD: on screen, it walks through the year by itself. (Dragging the pole is checked by hand: a test's
        // pointer can't reliably grab a handle that is walking.)
        const w0 = (await read()).date; await p.waitForTimeout(1200); const w1 = (await read()).date;
        await p.focus('#zh-daylight .zh-knob'); const before = await read();
        await p.waitForTimeout(800); const held = (await read()).date === before.date; // focused: it stays put
        await p.keyboard.press('PageUp'); await p.keyboard.press('ArrowRight');
        const later = await read();
        // The hours figure: clock times wander through the year; proportional ones stay 0 / 6 / 12.
        const hours = () => p.evaluate(() => { const t = document.querySelector('#zh-hours .zh-scene').textContent; return { date: document.querySelector('#zh-hours .zh-knob').getAttribute('aria-valuetext'), noon: (t.match(/midday (\d+:\d\d)/) || [])[1] }; });
        await p.focus('#zh-hours .zh-knob'); await p.keyboard.press('Home'); const h0 = await hours();
        for (let i = 0; i < 6; i++) await p.keyboard.press('PageUp');
        const h1 = await hours();
        // E-ink: buttons appear and step the date; LCD: they don't.
        const lcdButtons = await p.$eval('.zh-steps[data-for="zh-hours"]', (e) => getComputedStyle(e).display);
        await p.evaluate(() => localStorage.setItem('pelmeniboiler-mode', 'eink')); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#zh-hours .zh-knob');
        await p.$eval('#zh-hours', (s) => s.scrollIntoView({ block: 'center' }));
        const e0 = await hours(); await p.waitForTimeout(800); const einkStill = (await hours()).date === e0.date;
        await p.click('.zh-steps[data-for="zh-hours"] button[data-step="30"]'); const e1 = await hours();
        const einkButtons = await p.$eval('.zh-steps[data-for="zh-hours"]', (e) => getComputedStyle(e).display);
        await p.evaluate(() => localStorage.removeItem('pelmeniboiler-mode'));
        // The zine keeps the figures and drops their controls; the Time filter has its own icon.
        await p.goto(`${BASE}/zine/en/index.html`, { waitUntil: 'load' });
        const zine = await p.evaluate(() => ({ figs: document.querySelectorAll('.zine-article .zh-fig').length, controls: document.querySelectorAll('.zine-article [data-zine="drop"], .zine-article .zh-steps').length }));
        await p.goto(`${BASE}/blog/index.html`, { waitUntil: 'load' });
        const timeIcon = await p.$eval('[data-keyword="Time"] .symbol', (s) => s.textContent.trim());
        await c.close();
        ok(h0.noon && h1.noon && h0.noon !== h1.noon && h0.date !== h1.date && lcdButtons === 'none' && einkButtons === 'flex' && einkStill && e0.date !== e1.date
            && zine.figs === 2 && zine.controls === 0 && timeIcon === '⌛',
            `Hours figure: midday moves through the year, e-ink buttons step the date, the zine drops the controls, Time has ⌛ (${JSON.stringify({ h0, h1, lcdButtons, einkButtons, einkStill, e0: e0.date, e1: e1.date, zine, timeIcon })})`);
        ok(!caption && w0 !== w1 && held && later.date !== before.date && !errs.length,
            `Daylight figure: walks through the year until focused; keys move the date (${JSON.stringify({ caption, w0, w1, held, before: before.date, later: later.date, errs })})`);
    });

    // Comments (scripts/comments.js, against a fake worker): names are addresses, flags are drawn by the site, dates
    // are the site's calendar, the form is the theme's and says what it posts under, a reply sits under what it
    // answers and is sent with it; the emails' page (tools/comments.html) shows the comment and puts it up.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        const posted = [];
        await c.route('https://comments.test/**', async (route) => {
            const req = route.request(), u = new URL(req.url());
            const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(o) });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            if (u.pathname === '/whoami') return j({ ip: '192.0.2.44', flag: 'gb-sct' });
            if (u.pathname === '/comments' && req.method() === 'GET') return j([{ id: 'a1', ip: '203.0.113.7', flag: 'us-ca', text: 'What a lovely hat.', time: '2026-12-04T12:00:00Z' }, { id: 'b2', ip: '2001:db8::5', flag: 'jp', text: 'Two\nlines', time: '2026-12-05T12:00:00Z', parent: 'a1' }]);
            if (u.pathname === '/comments') { const b = JSON.parse(req.postData()); posted.push(b); return j(b.parent ? { status: 'published', comment: { id: 'c3', ip: '192.0.2.44', flag: 'gb-sct', text: b.text, time: '2026-12-05T13:00:00Z', parent: b.parent } } : { status: 'held' }); }
            if (u.pathname === '/moderate') { posted.push(JSON.parse(req.postData())); return j({ status: 'published' }); }
            return route.fulfill({ status: 404, body: '{}' });
        });
        await p.goto(`${BASE}/blog/claude-emojis/en/`, { waitUntil: 'load' });
        await p.evaluate(() => {
            const s = document.createElement('section'); s.className = 'comments'; s.dataset.thread = 'claude-emojis'; s.dataset.endpoint = 'https://comments.test';
            document.querySelector('article').append(s);
            const sc = document.createElement('script'); sc.src = '/scripts/comments.js'; document.body.append(sc);
        });
        await p.waitForFunction(() => document.querySelectorAll('.comments .cm-item').length === 2 && document.querySelector('.comments .cm-note .cm-ip'), null, { timeout: 8000 }).catch(() => {});
        await settled(p);
        const shown = await p.evaluate(() => {
            const li = [...document.querySelectorAll('.comments .cm-item')];
            const b = document.querySelector('.comments button[type=submit]'), ta = document.querySelector('.comments textarea');
            return { n: li.length, ips: li.map((x) => x.querySelector('.cm-ip').textContent), flags: li.map((x) => !!x.querySelector('.cm-flag .emoji, .cm-flag svg')),
                nested: !!document.querySelector('#comment-a1 > .cm-replies > #comment-b2'),
                date: li[0] && li[0].querySelector('time').textContent, title: document.querySelector('.comments .cm-title').textContent,
                note: document.querySelector('.comments .cm-note').textContent.trim(), noteFlag: !!document.querySelector('.comments .cm-note .cm-flag .emoji, .comments .cm-note .cm-flag svg'),
                resize: getComputedStyle(ta).resize, cursor: getComputedStyle(b).cursor, enabled: !b.disabled };
        });
        await p.fill('.comments textarea', 'Hello from the test');
        await p.click('.comments button[type=submit]');
        await p.waitForFunction(() => document.querySelector('.comments .cm-status').textContent.length > 0, null, { timeout: 5000 }).catch(() => {});
        const status = await p.textContent('.comments .cm-status');
        await p.click('#comment-b2 .cm-act');
        const moved = await p.evaluate(() => ({ inside: !!document.querySelector('#comment-b2 > .cm-form'), replying: document.querySelector('.comments .cm-replying').textContent }));
        await p.fill('.comments textarea', 'A reply');
        await p.click('.comments button[type=submit]');
        await p.waitForFunction(() => document.querySelector('#comment-b2 .cm-replies #comment-c3'), null, { timeout: 5000 }).catch(() => {});
        const replied = await p.evaluate(() => ({ reply: !!document.querySelector('#comment-b2 > .cm-replies > #comment-c3'), formBack: document.querySelector('.comments > .cm-form') !== null }));
        const sent = posted[0] || {}, sentReply = posted[1] || {};
        ok(shown.n === 2 && shown.ips.join() === '203.0.113.7,2001:db8::5' && shown.flags.every(Boolean) && shown.nested && /57\d\d/.test(shown.date) && shown.title === 'Comments'
            && shown.note.startsWith('Posting under 192.0.2.44') && shown.noteFlag && shown.enabled && shown.resize === 'none' && shown.cursor !== 'pointer'
            && /appear once/.test(status) && sent.thread === 'claude-emojis' && sent.text === 'Hello from the test' && !sent.parent && /\/blog\/claude-emojis\/en\/$/.test(sent.page)
            && moved.inside && /Replying to 2001:db8::5/.test(moved.replying) && sentReply.parent === 'b2' && replied.reply && replied.formBack && !errs.length,
            `Comments: addresses and the site's flags and calendar, posting under one's own, replies under what they answer (${JSON.stringify({ ...shown, cursor: shown.cursor.slice(0, 12), status, moved, replied, sent, sentReply, errs })})`);
        const tok = Buffer.from(JSON.stringify({ act: 'publish', thread: 'claude-emojis', id: 'x1', ip: '198.51.100.9', flag: 'gb-sct', text: 'Held one', reason: 'unsure' })).toString('base64url') + '.sig';
        await p.goto(`${BASE}/tools/comments.html#e=${encodeURIComponent('https://comments.test')}&t=${tok}`, { waitUntil: 'load' });
        await settled(p);
        const before = await p.evaluate(() => ({ ip: document.getElementById('ip').textContent, text: document.getElementById('text').textContent, up: !document.getElementById('publish').hidden, down: !document.getElementById('remove').hidden }));
        await p.click('#publish');
        await p.waitForFunction(() => document.getElementById('status').textContent === 'Up.', null, { timeout: 5000 }).catch(() => {});
        const after = await p.evaluate(() => ({ status: document.getElementById('status').textContent, up: !document.getElementById('publish').hidden, down: !document.getElementById('remove').hidden }));
        const mod = posted.at(-1) || {};
        ok(before.ip === '198.51.100.9' && before.text === 'Held one' && before.up && !before.down && after.status === 'Up.' && !after.up && after.down && mod.token === tok && mod.action === 'publish' && !errs.length,
            `Comments: the email's page shows the comment and puts it up, then can take it down (${JSON.stringify({ before, after, mod, errs })})`);
        await c.close();
    });

    // Sofrut II: emoji typed into the post are drawn live by the site's fonts (CLAUDE, Standard, the stack), never the device's.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.keyboard.press('Escape');
        await p.click('#doc');
        await p.keyboard.insertText('ab \u{1F31E}\u200D\u{1F920} \u{1F1EF}\u{1F1F5} \u26C4 \u{1F31E}');
        const r = await p.evaluate(async () => {
            await document.fonts.ready; await new Promise((res) => setTimeout(res, 300)); await document.fonts.ready;
            const doc = document.getElementById('doc');
            const loaded = (fam) => [...document.fonts].some((f) => f.family.replace(/["']/g, '') === fam && f.status === 'loaded');
            const width = (s) => { const sp = document.createElement('span'); sp.textContent = s; doc.appendChild(sp); const w = sp.getBoundingClientRect().width; sp.remove(); return w; };
            return { family: getComputedStyle(doc).fontFamily.split(',')[0].replace(/["']/g, ''), claude: loaded('CLAUDE'), standard: loaded('Standard'), symbola: loaded('SymbolaNoRI'),
                joined: Math.abs(width('\u{1F31E}\u200D\u{1F920}') - width('\u{1F31E}')) < 1, swapped: doc.querySelectorAll('.emoji').length };
        });
        ok(r.family === 'CLAUDE' && r.claude && r.standard && r.symbola && r.joined && !r.swapped && !errs.length,
            `Sofrut II: emoji are drawn live by the site's fonts as they're typed (${JSON.stringify({ ...r, errs })})`);
        await c.close();
    });

    // Sofrut II: a picture from this device shows in the post as it's written, and sending puts it beside the post
    // (photos/<slug>/<name>, its own blob), the post pointing there.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        let tree = null, blob = null;
        await c.route('https://api.github.com/**', async (route) => {
            const req = route.request(), u = new URL(req.url());
            const j = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            if (/ref\/heads\/main$/.test(u.pathname)) return j({ object: { sha: 'base1' } });
            if (/ref\/heads\/sofrut\//.test(u.pathname)) return j({ message: 'Not Found' }, 404);
            if (/git\/refs$/.test(u.pathname)) return j({}, 201);
            if (/git\/blobs$/.test(u.pathname)) { blob = JSON.parse(req.postData()); return j({ sha: 'pic1' }, 201); }
            if (/git\/commits\/base1$/.test(u.pathname)) return j({ tree: { sha: 'tree0' } });
            if (/git\/trees$/.test(u.pathname)) { tree = JSON.parse(req.postData()); return j({ sha: 'tree1' }, 201); }
            if (/git\/commits$/.test(u.pathname)) return j({ sha: 'c1', html_url: 'https://github.com/o/r/commit/c1' }, 201);
            if (/git\/refs\/heads\//.test(u.pathname)) return j({});
            if (/\/pulls$/.test(u.pathname)) return j({ html_url: 'https://github.com/o/r/pull/998' }, 201);
            return j({ message: 'unexpected' }, 500);
        });
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.evaluate(() => { try { localStorage.removeItem('pelmeniboiler-sofrut2-uploads'); } catch (_) { /* none */ } });
        await p.fill('#title', 'Picture Test'); await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('Before the picture.');
        await p.click('#tb button[data-name="Image"]');
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
        await p.setInputFiles('#askf-file', { name: 'My Dog.PNG', mimeType: 'image/png', buffer: png });
        await p.fill('#askf-alt', 'a dog'); await p.press('#askf-alt', 'Enter');
        await p.waitForFunction(() => document.querySelector('#doc img[srcset^="data:image/png"]'), null, { timeout: 5000 }).catch(() => {});
        const shown = await p.$eval('#doc img', (im) => ({ src: im.getAttribute('src'), data: (im.getAttribute('srcset') || '').slice(0, 15) })).catch(() => null);
        await p.evaluate(() => { localStorage.setItem('pelmeniboiler-sofrut2-github', JSON.stringify({ token: 'github_pat_test', repo: 'pelmeniboiler/pelmeniboiler.github.io', base: 'main', mode: 'pr' })); });
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=publish]');
        await p.waitForFunction(() => /published|✗/.test(document.querySelector('#pub-status').textContent) && !/publishing/.test(document.querySelector('#pub-status').textContent), null, { timeout: 10000 }).catch(() => {});
        const paths = tree ? tree.tree.map((x) => x.path) : [], pic = tree && tree.tree.find((x) => x.path.startsWith('photos/'));
        const post = tree && tree.tree.find((x) => x.path.startsWith('blog/'));
        await c.close();
        ok(shown && shown.src === '/photos/_upload/my-dog.png' && shown.data.startsWith('data:image/png') && blob && blob.encoding === 'base64' && pic && pic.path === 'photos/picture-test/my-dog.png' && pic.sha === 'pic1'
            && post && post.content.includes('src="/photos/picture-test/my-dog.png"') && !post.content.includes('data:image') && !errs.length,
            `Sofrut II: a picture from this device shows as written, and goes up beside the post (${JSON.stringify({ shown, paths, errs })})`);
    });

    // Sofrut II: a picture in the post, clicked, can be put in another's place (🔄, its description asked again) or taken
    // out (🗑️; a review's art back to its kind's mark, which takes a picture the same way). A tall one is drawn as the post
    // draws it (not stretched), and the e-ink preview dithers the pictures not sent yet.
    test(async () => {
        const sharp = (await import('sharp')).default;
        const pic = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 60, b: 40 } } }).png().toBuffer();
        const [tall, wide, square] = await Promise.all([pic(400, 600), pic(1200, 400), pic(500, 500)]);
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.evaluate(() => { try { localStorage.removeItem('pelmeniboiler-sofrut2-uploads'); } catch (_) { /* none */ } });
        await p.fill('#title', 'Swap Test'); await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('Words.');
        const put = async (name, file, alt, cap) => {
            await p.click(`#tb button[data-name="${name}"]`); await p.waitForSelector('#dlg-ask:not([hidden])');
            await p.setInputFiles('#askf-file', { name: file[0], mimeType: 'image/png', buffer: file[1] });
            if (alt) await p.fill('#askf-alt', alt); if (cap) await p.fill('#askf-cap', cap);
            await p.click('#ask-form button[type=submit]'); await until(p, (a) => document.getElementById('dlg-ask').hidden && document.querySelector(`#doc img[alt="${a}"]`), alt);
        };
        await put('Image', ['tall.png', tall], 'tall');
        await put('Figure with caption', ['wide.png', wide], 'wide', 'A caption');
        await p.click('#tb button[data-name="Review"]'); await p.waitForSelector('#dlg-ask:not([hidden])');
        await p.fill('#askf-title', 'A Book'); await p.setInputFiles('#askf-file', { name: 'cover.png', mimeType: 'image/png', buffer: square });
        await p.click('#ask-form button[type=submit]'); await until(p, () => document.getElementById('dlg-ask').hidden && document.querySelector('#doc figure.review img.review-art'));
        // Its seal and stamp are fetched, then held to be pressed: Escape drops them where they fall, once they are in hand.
        await until(p, () => document.querySelector('#doc.pressing')); await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('#doc.pressing'));
        await until(p, () => { const i = document.querySelector('#doc img[alt="tall"]'); return i && i.complete && i.naturalWidth; }); await frame(p);
        const box = await p.$eval('#doc img[alt="tall"]', (im) => { const r = im.getBoundingClientRect(); return Math.round((r.width / r.height) * 100) / 100; });
        // Replace the tall one: its description is asked again, as it was.
        await p.click('#doc img[alt="tall"]');
        const bar = await p.$eval('#pic-bar', (b) => !b.hidden && !b.querySelector('[data-pic=delete]').hidden);
        const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#pic-bar [data-pic=replace]')]);
        await fc.setFiles({ name: 'other.png', mimeType: 'image/png', buffer: wide });
        await p.waitForSelector('#dlg-ask:not([hidden])'); const was = await p.inputValue('#askf-alt');
        await p.fill('#askf-alt', 'now wide'); await p.click('#ask-form button[type=submit]'); await until(p, () => document.querySelector('#doc img[alt="now wide"]'));
        // Take out the figure, caption and all, and the review's art.
        await p.click('#doc > figure img'); await p.click('#pic-bar [data-pic=delete]');
        await p.click('#doc img.review-art'); await p.click('#pic-bar [data-pic=delete]'); await until(p, () => document.querySelector('#doc span.review-art'));
        const mark = await p.$eval('#doc span.review-art', (s) => s.textContent).catch(() => null);
        const markBar = await p.click('#doc span.review-art').then(() => p.$eval('#pic-bar', (b) => !b.hidden && b.querySelector('[data-pic=delete]').hidden));
        await p.keyboard.press('Escape');
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act="files"]'); await until(p, () => document.getElementById('out-html')?.value);
        const out = await p.evaluate(() => ({ h: document.getElementById('out-html').value, j: JSON.parse(document.getElementById('out-json').value).en }));
        await p.keyboard.press('Escape');
        const art = out.h.split('<article class="content">')[1] || '';
        // The e-ink preview: each picture dithered (scripts/eink-dither.js), from the data kept here.
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act="preview"]'); await until(p, () => document.querySelector('#pv-frames iframe'));
        await p.click('[data-pv-mode=eink]');
        const fr = p.frameLocator('#pv-frames iframe');
        await p.waitForFunction(() => document.querySelector('#pv-frames iframe')?.contentDocument?.querySelector('article img.dithered'), null, { timeout: 10000 }).catch(() => {});
        const dith = await fr.locator('article img').evaluateAll((a) => a.map((i) => i.classList.contains('dithered'))).catch(() => []);
        await c.close();
        ok(box > 0.6 && box < 0.73 && bar && was === 'tall' && /src="\/photos\/swap-test\/other\.png" alt="now wide"/.test(art) && !/wide\.png|cover\.png|<figure>|A caption/.test(art)
            && !Object.values(out.j).includes('A caption') && mark && mark.includes('📖') && markBar && !/review-art" src/.test(art) && !/pic-on|srcset/.test(art)
            && dith.length === 1 && dith[0] && !errs.length,
            `Sofrut II: a picture is replaced or deleted with a click, tall ones keep their shape, and e-ink preview dithers them (${JSON.stringify({ box, bar, was, mark, markBar, dith, errs, art: art.slice(0, 600) })})`);
    });

    // The blog list's square for a post (build/thumbs.mjs) is cut from its first picture where its data-square says
    // (0 left/top … 1 right/bottom), the middle without it; Sofrut II sets it by dragging the square over the photo.
    test(async () => {
        const sharp = (await import('sharp')).default;
        const { postThumb } = await import(path.join(process.cwd(), 'build', 'thumbs.mjs'));
        // Dark on its left half, light on its right: 600 × 200 (so in the editor, the square and the screens beside it are as wide).
        const half = Buffer.alloc(600 * 200 * 3, 255); for (let y = 0; y < 200; y++) half.fill(0, y * 1800, y * 1800 + 900);
        const png = await sharp(half, { raw: { width: 600, height: 200, channels: 3 } }).png().toBuffer();
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thumbs-')); await fs.mkdir(path.join(dir, 'photos')); await fs.writeFile(path.join(dir, 'photos', 'half.png'), png);
        const ink = async (at) => { const u = await postThumb(dir, `t${at}`, '/photos/half.png', at); const { data } = await sharp(path.join(dir, u)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); let n = 0; for (let i = 3; i < data.length; i += 4) n += data[i] > 127; return Math.round((100 * n) / (data.length / 4)); };
        const built = { left: await ink('0'), middle: await ink(null), right: await ink('1') };
        await fs.rm(dir, { recursive: true, force: true });
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.evaluate(() => { try { localStorage.removeItem('pelmeniboiler-sofrut2-uploads'); } catch (_) { /* none */ } });
        await p.fill('#title', 'Square Test'); await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('Words.');
        await p.click('#tb button[data-name="Image"]'); await p.waitForSelector('#dlg-ask:not([hidden])');
        await p.setInputFiles('#askf-file', { name: 'half.png', mimeType: 'image/png', buffer: png }); await p.fill('#askf-alt', 'half');
        await p.click('#ask-form button[type=submit]'); await until(p, () => { const i = document.querySelector('#doc img[alt="half"]'); return i && i.complete && i.naturalWidth; }); await frame(p);
        await p.click('#doc img[alt="half"]'); await frame(p);
        const sq = await p.$eval('#pic-square', (s) => { const [a, b, c] = [...s.children].map((e) => Math.round(e.getBoundingClientRect().width)); return { shown: !s.hidden, a, b, c }; });
        const r = await p.locator('#pic-square').boundingBox();
        await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); await p.mouse.move(r.x + 2, r.y + r.height / 2, { steps: 4 }); await p.mouse.up();
        const dragged = await p.$eval('#doc img[alt="half"]', (i) => i.getAttribute('data-square'));
        await p.focus('#pic-square > b'); await p.keyboard.press('End');
        const keyed = await p.$eval('#doc img[alt="half"]', (i) => i.getAttribute('data-square'));
        await p.keyboard.press('Escape'); const gone = await p.$eval('#pic-square', (s) => s.hidden);
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act="files"]'); await until(p, () => document.getElementById('out-html')?.value);
        const art = (await p.inputValue('#out-html')).split('<article class="content">')[1] || '';
        await c.close();
        ok(built.left > 95 && built.right < 5 && built.middle > 40 && built.middle < 60 && sq.shown && Math.abs(sq.a - sq.c) <= 1 && Math.abs(sq.a - sq.b) <= 2
            && dragged === '0' && keyed === '1' && gone && /<img [^>]*half\.png"[^>]*data-square="1">/.test(art) && !errs.length,
            `The blog list's square: cut in the middle, or where the post says; Sofrut II drags it over the photo (${JSON.stringify({ built, sq, dragged, keyed, gone, errs, art: art.slice(0, 300) })})`);
    });

    // Sofrut II: inline tags start and stop at the caret, notes for Claude stay out of the article,
    // one click publishes both files to GitHub (mocked), and pasted translation replies survive prose and fences.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        let tree = null; const calls = [];
        await c.route('https://api.github.com/**', async (route) => {
            const req = route.request(), u = new URL(req.url()); calls.push(`${req.method()} ${u.pathname}`);
            const j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            if (/ref\/heads\/main$/.test(u.pathname)) return j({ object: { sha: 'base1' } });
            if (/ref\/heads\/sofrut\//.test(u.pathname)) return j({ message: 'Not Found' }, 404);
            if (/git\/refs$/.test(u.pathname)) return j({}, 201);
            if (/git\/commits\/base1$/.test(u.pathname)) return j({ tree: { sha: 'tree0' } });
            if (/git\/trees$/.test(u.pathname)) { tree = JSON.parse(req.postData()); return j({ sha: 'tree1' }, 201); }
            if (/git\/commits$/.test(u.pathname)) return j({ sha: 'c1', html_url: 'https://github.com/o/r/commit/c1' }, 201);
            if (/git\/refs\/heads\//.test(u.pathname)) return j({});
            if (/\/pulls$/.test(u.pathname)) return j({ html_url: 'https://github.com/pelmeniboiler/pelmeniboiler.github.io/pull/999' }, 201);
            return j({ message: 'unexpected' }, 500);
        });
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.waitForFunction(() => document.querySelectorAll('#kw-pool .chip').length > 0, null, { timeout: 5000 }).catch(() => {});
        const startsWithProps = await p.isVisible('#dlg-props');
        await p.fill('#title', 'Gear Test');
        const prefix = await p.inputValue('#prefix');
        await p.click('#dlg-props .chip[data-close]');
        const tag = (name) => p.click(`#tb button[data-name="${name}"]`);
        await p.click('#doc'); await p.keyboard.type('E=mc');
        await tag('Superscript'); await p.keyboard.type('2'); await tag('Superscript'); await p.keyboard.type(' and ');
        await tag('Code'); await p.keyboard.type('ls'); await tag('Code'); await p.keyboard.type(' done');
        await p.keyboard.press('Enter'); await tag('Note for Claude'); await p.keyboard.type('pun on Zen and the Art');
        await p.keyboard.press('Enter'); await p.keyboard.type('Back to prose.');
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const html = await p.inputValue('#out-html'), json = JSON.parse(await p.inputValue('#out-json'));
        await p.keyboard.press('Escape');
        const en = Object.values(json.en).join(' | ');
        ok(startsWithProps && prefix !== 'gt' && /E=mc<sup>2<\/sup> and <code>ls<\/code> done/.test(en) && /Back to prose\./.test(en) && !/pun on Zen/.test(en) && html.includes('<!-- note for Claude: pun on Zen and the Art -->'),
            `Sofrut II: tags start and stop at the caret, a note for Claude stays out of the article (${JSON.stringify({ startsWithProps, prefix, en })})`);
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=publish]');
        await p.waitForSelector('#dlg-github:not([hidden])'); await p.fill('#gh-token', 'github_pat_test'); await p.click('#gh-save');
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=publish]');
        await p.waitForFunction(() => /published|✗/.test(document.querySelector('#pub-status').textContent), null, { timeout: 10000 });
        const pub = await p.textContent('#pub-status');
        ok(/pull\/999/.test(pub) && tree && tree.tree.map((x) => x.path).join() === `blog/gear-test.html,localization/${prefix}.json` && calls.some((x) => /POST .*\/pulls$/.test(x)),
            `Sofrut II: publish puts both files in one commit and opens a pull request (${pub}; ${calls.length} calls)`);
        // A translator note on a phrase: kept out of the English, saved beside it, published with it, kept in the draft.
        await p.evaluate(() => { const t = [...document.querySelectorAll('#doc p')].find((x) => /Back to prose/.test(x.textContent)).firstChild; const r = document.createRange(); r.setStart(t, 8); r.setEnd(t, 13); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
        await tag('Note for translators');
        await p.fill('#askf-note', 'keep the pun'); await p.press('#askf-note', 'Enter');
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const en2 = JSON.parse(await p.inputValue('#out-json')).en, notes = JSON.parse(await p.inputValue('#out-notes') || '{}');
        await p.keyboard.press('Escape');
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=publish]');
        await p.waitForFunction(() => /published|✗/.test(document.querySelector('#pub-status').textContent) && !/publishing/.test(document.querySelector('#pub-status').textContent), null, { timeout: 10000 });
        const paths = tree.tree.map((x) => x.path);
        await p.reload({ waitUntil: 'load' });
        const kept = await p.evaluate(() => document.querySelectorAll('#doc span[data-tl]').length);
        await c.close();
        const noteKey = Object.keys(notes)[0];
        ok(noteKey && notes[noteKey][0].text === 'prose' && notes[noteKey][0].note === 'keep the pun' && /Back to prose\./.test(en2[noteKey]) && !/data-tl|span/.test(JSON.stringify(en2)) && paths.includes(`localization/notes/${prefix}.json`) && kept === 1 && errs.length === 0,
            `Sofrut II: a translator note stays out of the English, goes to localization/notes/ and is published with it (${JSON.stringify({ notes, paths, kept, errs })})`);
    });

    // Sofrut II: details (a summary that opens), a post in progress opened from its pull request and published
    // back to the same branch, and the theme's scrollbar on the article pane.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        const files = {}; let tree = null, msg = '', patched = '';
        await c.route('https://api.github.com/**', async (route) => {
            const req = route.request(), u = new URL(req.url());
            const j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
            const raw = (t) => route.fulfill({ status: t == null ? 404 : 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: t == null ? '{"message":"Not Found"}' : t });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            if (/\/pulls$/.test(u.pathname) && req.method() === 'GET' && u.searchParams.get('state') === 'open' && !u.searchParams.get('head')) return j([
                { number: 7, title: 'Post: Folding Test', updated_at: '2026-11-30T10:00:00Z', head: { ref: 'sofrut/folding-test', repo: { full_name: 'pelmeniboiler/pelmeniboiler.github.io' } } },
                { number: 8, title: 'Someone else', updated_at: '2026-11-30T10:00:00Z', head: { ref: 'feature/x', repo: { full_name: 'pelmeniboiler/pelmeniboiler.github.io' } } }]);
            if (/\/pulls\/7\/files$/.test(u.pathname)) return j([{ filename: 'photos/folding-test/a.png', status: 'added' }, { filename: 'blog/folding-test.html', status: 'added' }]);
            if (/\/contents\//.test(u.pathname)) { const path = decodeURIComponent(u.pathname.replace(/^.*\/contents\//, '')); return raw(u.searchParams.get('ref') === 'sofrut/folding-test' ? files[path] : null); }
            if (/ref\/heads\/sofrut\/folding-test$/.test(u.pathname)) return j({ object: { sha: 'd1' } });
            if (/ref\/heads\/main$/.test(u.pathname)) return j({ object: { sha: 'base1' } });
            if (/git\/commits\/d1$/.test(u.pathname)) return j({ tree: { sha: 'tree0' } });
            if (/git\/trees$/.test(u.pathname)) { tree = JSON.parse(req.postData()); return j({ sha: 'tree1' }, 201); }
            if (/git\/commits$/.test(u.pathname)) { msg = JSON.parse(req.postData()).message; return j({ sha: 'c2' }, 201); }
            if (/git\/refs\/heads\//.test(u.pathname)) { patched = u.pathname; return j({}); }
            if (/\/pulls$/.test(u.pathname) && req.method() === 'POST') return j({ message: 'A pull request already exists' }, 422);
            if (/\/pulls$/.test(u.pathname)) return j([{ html_url: 'https://github.com/pelmeniboiler/pelmeniboiler.github.io/pull/7' }]);
            return j({ message: 'unexpected' }, 500);
        });
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.waitForSelector('#dlg-props:not([hidden])');
        await p.fill('#title', 'Folding Test'); await p.fill('#prefix', 'foldt');
        await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('Before.'); await p.keyboard.press('Enter'); await p.keyboard.type('Inside, folded.');
        await p.click('#tb button[data-name="Details"]'); await p.keyboard.type('Open me'); await p.keyboard.press('Enter'); await p.keyboard.type(' Still inside.');
        const inEditor = await p.evaluate(() => { const d = document.querySelector('#doc details'); return d && { open: d.open, sum: d.firstElementChild.tagName + ':' + d.firstElementChild.textContent, body: [...d.children].slice(1).map((x) => x.textContent) }; });
        // a click on the summary leaves it open (it is typed in, not toggled)
        await p.click('#doc summary'); const stillOpen = await p.evaluate(() => document.querySelector('#doc details').open);
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        files['blog/folding-test.html'] = await p.inputValue('#out-html'); files['localization/foldt.json'] = await p.inputValue('#out-json');
        await p.keyboard.press('Escape');
        const en = JSON.parse(files['localization/foldt.json']).en;
        ok(inEditor && inEditor.open && stillOpen && inEditor.sum === 'SUMMARY:Open me' && /<details data-key="foldt_details1"><\/details>/.test(files['blog/folding-test.html'])
            && en.foldt_details1 === '<summary>Open me</summary><p>Inside, folded. Still inside.</p>' && en.foldt_p1 === 'Before.',
            `Sofrut II: details fold the paragraph under a summary, written as one keyed block (${JSON.stringify({ inEditor, stillOpen, en })})`);
        // The scrollbar is the theme's (16px, --sb-size), not the OS's.
        await p.evaluate(() => { for (let i = 0; i < 80; i++) document.querySelector('#doc').insertAdjacentHTML('beforeend', '<p>filler line</p>'); });
        // (Headless Chromium hides scrollbars, so: the pane scrolls, and the theme's rule is for every scroller, not a list of them.)
        const sb = await p.evaluate(() => { const w = document.querySelector('#doc-wrap'), rules = [...document.styleSheets].filter((x) => /pelmeni2025\.css/.test(x.href || '')).flatMap((x) => [...x.cssRules]).map((r) => r.selectorText || '');
            return [w.scrollHeight > w.clientHeight, rules.filter((r) => /^::-webkit-scrollbar(-thumb|-track, ::-webkit-scrollbar-corner)?$/.test(r))]; });
        ok(sb[0] && sb[1].length === 3, `Sofrut II: the article pane scrolls with the theme's scrollbar, as does every scroller (${JSON.stringify(sb)})`);
        // Open it again as a post in progress: from its branch, and published back to it.
        await p.evaluate(() => { localStorage.setItem('pelmeniboiler-sofrut2-github', JSON.stringify({ token: 'github_pat_test', repo: 'pelmeniboiler/pelmeniboiler.github.io', base: 'main', mode: 'pr' })); });
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=new]');
        await frame(p); if (await p.isVisible('#dlg-props')) await p.click('#dlg-props .chip[data-close]');
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=open]');
        await p.waitForSelector('#open-drafts button');
        const listed = await p.$$eval('#open-drafts button', (bs) => bs.map((b) => b.textContent));
        await p.click('#open-drafts button');
        await p.waitForFunction(() => document.querySelector('#doc details'), null, { timeout: 5000 });
        const back = await p.evaluate(() => ({ sum: document.querySelector('#doc summary').textContent, open: document.querySelector('#doc details').open, title: document.querySelector('#title').value }));
        await p.evaluate(() => { const s = document.querySelector('#doc summary'); s.textContent = 'Open me now'; });
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=publish]');
        await p.waitForFunction(() => /published|✗/.test(document.querySelector('#pub-status').textContent), null, { timeout: 10000 });
        const pub = await p.textContent('#pub-status');
        const json2 = JSON.parse(tree.tree.find((x) => x.path === 'localization/foldt.json').content);
        await c.close();
        ok(listed.length === 1 && /Folding Test/.test(listed[0]) && back.sum === 'Open me' && back.open && back.title === 'Folding Test' && /refs\/heads\/sofrut\/folding-test$/.test(patched) && msg === 'Post: Folding Test' && /pull\/7/.test(pub)
            && json2.en.foldt_details1 === '<summary>Open me now</summary><p>Inside, folded. Still inside.</p>' && errs.length === 0,
            `Sofrut II: a post in progress opens from its pull request's branch and publishes back to it (${JSON.stringify({ listed, back, patched, msg, pub, errs })})`);
    });

    // First letters in scroll (build/scroll.mjs): sofrut.ii marks the paragraph, the post says class="initial", and the
    // build draws each language's own letter, the words reading as they did.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.fill('#title', 'Letter Test'); await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('When it opens');
        await p.click('#tb button[data-name="First letter"]');
        const lit = await p.waitForFunction(() => document.querySelector('#tb button[data-name="First letter"]').classList.contains('on'), null, { timeout: 2000 }).then(() => true, () => false);
        await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('And goes on');
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const html = await p.inputValue('#out-html'), en = JSON.parse(await p.inputValue('#out-json')).en, ps = [...html.matchAll(/<p( class="initial")? data-key="([^"]+)"><\/p>/g)].map((m) => [!!m[1], en[m[2]]]);
        ok(lit && JSON.stringify(ps) === '[[true,"When it opens"],[false,"And goes on"]]' && !errs.length, `Sofrut II: a first letter in scroll is its paragraph's alone (${JSON.stringify({ lit, ps, errs })})`);
        await c.close();
        const { bakeInitials, plainScroll } = await import('../build/scroll.mjs'), { JSDOM } = await import('jsdom'), out = new URL('../_site', import.meta.url).pathname;
        const words = ['\u201CWhen <b>it</b> opens', '<em>\u041E\u0434\u043D\u043E</em> \u0441\u043B\u043E\u0432\u043E', '\u05D0\u05D7\u05EA', '\u65E5\u672C'], doc = new JSDOM(words.map((w) => `<p class="initial">${w}</p>`).join('')).window.document;
        const was = [...doc.querySelectorAll('p')].map((e) => e.textContent), before = [...doc.querySelectorAll('p')].map((e) => e.innerHTML);
        await bakeInitials(doc, 'en', out);
        const after = [...doc.querySelectorAll('p')], files = after.map((e) => (e.querySelector('.initial-scroll')?.getAttribute('style').match(/url\(([^)]+)\)/) || [])[1]);
        const svgs = await Promise.all(files.slice(0, 3).map((f) => f && fs.readFile(out + f, 'utf8'))), sound = svgs.every((x) => x && new JSDOM(x, { contentType: 'image/svg+xml' }).window.document.querySelectorAll('mask path').length > 20 && x.length < 150000);
        const same = after.every((e, i) => e.textContent === was[i]), plain = !files[3] && !after[3].classList.contains('drawn'), letters = after.slice(0, 3).map((e) => e.querySelector('.initial-letter').textContent).join('');
        plainScroll(doc.body);
        ok(sound && same && plain && letters === '\u201CW\u041E\u05D0' && [...doc.querySelectorAll('p')].slice(0, 3).every((e, i) => !e.className && e.innerHTML === before[i]),
            `First letters: Latin, Russian and Hebrew drawn at the build, words unchanged, one no font has left plain (${JSON.stringify({ files, sound, same, plain, letters })})`);
    });

    // Scroll round a post and between its parts: sofrut.ii writes them, the build wraps the words, and the browser draws
    // the frame at exactly the page's size, nothing drawn ahead downloaded, and again when the page comes out another size.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.fill('#title', 'Frame Test'); await p.click('[data-around="frame"]'); await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('Before');
        await p.click('#tb button[data-name="Scroll divider"]'); await p.keyboard.type('After');
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const html = await p.inputValue('#out-html');
        ok(/<meta name="scroll" content="frame">/.test(html) && /<hr class="scroll">/.test(html) && !/data-scroll/.test(html) && !errs.length, `Sofrut II: a frame of scroll and a divider are written (${JSON.stringify({ errs })})`);
        await c.close();

        const { bakeDividers, bakeFrame, plainScroll } = await import('../build/scroll.mjs'), { JSDOM } = await import('jsdom');
        const os = await import('node:os'), path = await import('node:path'), site = new URL('../_site', import.meta.url).pathname, tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'scroll-'));
        let server, own; const got = [];   // the drawings the server sent
        try {
            for (const d of await fs.readdir(site)) if (!['blog', 'styles'].includes(d)) await fs.symlink(path.join(site, d), path.join(tmp, d));
            await fs.mkdir(path.join(tmp, 'styles')); for (const d of await fs.readdir(path.join(site, 'styles'))) if (d !== 'scroll') await fs.symlink(path.join(site, 'styles', d), path.join(tmp, 'styles', d));
            const dom = new JSDOM(await fs.readFile(path.join(site, 'blog', 'claude-emojis', 'en', 'index.html'), 'utf8')), doc = dom.window.document, article = doc.querySelector('article.content');
            const words = article.textContent, line = '<p>The words of the post go in the middle, and the scroll goes round.</p>'.repeat(12);
            article.innerHTML = `<h1>Frame</h1>${line}<hr class="scroll">${line}<nav class="related" data-related="auto"></nav>`; const was = article.textContent;
            doc.head.insertAdjacentHTML('beforeend', '<meta name="scroll" content="frame">');
            await bakeDividers(doc, tmp); await bakeFrame(doc, tmp);
            const zine = article.cloneNode(true); plainScroll(zine);
            ok(words && article.textContent === was && article.querySelector(':scope > nav.related') && !zine.querySelector('div, [class^="scroll"], [style]') && zine.querySelectorAll('hr').length === 1, 'Scroll frame: the words are the same inside it, and plain again in the zine');
            const dir = path.join(tmp, 'blog', 'framed', 'en'); await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, 'index.html'), dom.serialize());
            const types = { css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json' };
            server = (await import('node:http')).createServer(async (q, r) => { if (/img-scroll|acanthus/.test(q.url)) got.push(q.url); try { let f = path.join(tmp, new URL(q.url, 'http://x').pathname); if (f.endsWith('/')) f += 'index.html'; const b = await fs.readFile(f); r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'text/html', 'cache-control': 'max-age=600' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
            await new Promise((r) => server.listen(0, '127.0.0.1', r));
            own = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
            const q = await own.newPage();
            const drawn = (w) => q.waitForFunction((w) => { const s = getComputedStyle(document.querySelector('.scroll-frame')); return s.getPropertyValue('--frame').startsWith('url(blob:') && parseFloat(s.getPropertyValue('--w')) !== w; }, w, { timeout: 60000 }).catch(() => {});
            await q.goto(`http://127.0.0.1:${server.address().port}/blog/framed/en/`, { waitUntil: 'load' }); await drawn(0); await q.waitForTimeout(700);
            const see = () => q.evaluate(() => { const f = document.querySelector('.scroll-frame'), s = getComputedStyle(f), a = document.querySelector('article.content'); return { w: parseFloat(s.getPropertyValue('--w')), h: parseFloat(s.getPropertyValue('--h')), real: [f.offsetWidth, f.offsetHeight], from: s.getPropertyValue('--frame').slice(4, 9), over: a.scrollWidth - a.clientWidth }; });
            const fit = (x) => x.w === x.real[0] && x.h === x.real[1] && x.over === 0;
            const phone = await see();
            await q.setViewportSize({ width: 1024, height: 800 }); await drawn(phone.w); await q.waitForTimeout(700); const wide = await see();
            ok(fit(phone) && phone.from === 'blob:' && fit(wide) && wide.from === 'blob:' && wide.w > phone.w && got.some((u) => /acanthus/.test(u)) && !got.some((u) => /img-scroll/.test(u)), `Scroll frame: drawn in the browser, exactly the page's size, phone and desktop, nothing drawn ahead downloaded (${JSON.stringify({ phone, wide, got })})`);
            // Light or dark theme, the leaves are the bright part: inside its outline the drawing is the same.
            const sharp = (await import('sharp')).default, shot = async (dark) => { await q.evaluate((d) => { document.documentElement.classList.toggle('dark-mode', d); document.documentElement.classList.toggle('light-mode', !d); document.querySelector('hr.scroll').scrollIntoView({ block: 'center' }); }, dark); await q.waitForTimeout(400); const b = await q.locator('hr.scroll').boundingBox(); return sharp(await q.screenshot({ clip: { x: b.x + b.width * 0.3, y: b.y + b.height * 0.25, width: b.width * 0.4, height: b.height * 0.5 } })).greyscale().raw().toBuffer(); };
            const ink = () => q.evaluate(() => getComputedStyle(document.querySelector('.scroll-text p')).color), day = await shot(false), dayInk = await ink(), night = await shot(true), nightInk = await ink(), mean = (b) => b.reduce((x, y) => x + y, 0) / b.length, apart = day.reduce((x, v, i) => x + Math.abs(v - night[i]), 0) / day.length;
            ok(dayInk !== nightInk && apart < 12 && mean(day) > 50 && mean(day) < 205, `Scroll: bright leaves on a dark ground in light and dark themes alike (text ${dayInk} and ${nightInk}, ${apart.toFixed(1)} of 255 apart, ${mean(day).toFixed(0)} bright)`);
            await shot(false);
            await q.evaluate(() => { document.querySelector('.scroll-text').insertAdjacentHTML('beforeend', '<p style="height:300px">more</p>'); });
            await q.waitForFunction((h) => parseFloat(getComputedStyle(document.querySelector('.scroll-frame')).getPropertyValue('--h')) > h, wide.h, { timeout: 60000 }).catch(() => {}); await q.waitForTimeout(300);
            const grown = await see();
            ok(fit(grown) && grown.from === 'blob:' && grown.real[1] > wide.real[1], `Scroll frame: a page that comes out taller gets one drawn for it there (${JSON.stringify(grown)})`);
        } finally { if (own) await own.close(); if (server) server.close(); await fs.rm(tmp, { recursive: true, force: true }); }
    });

    // Sofrut II: a Cloute (Wendy and a Claude talking) and Claudementary written fresh, as the posts have them,
    // then opened again from the post's pull request: shown as they were written, and written back the same.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        const files = {};
        await c.route('https://api.github.com/**', async (route) => {
            const req = route.request(), u = new URL(req.url());
            const j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
            if (/\/pulls$/.test(u.pathname)) return j([{ number: 9, title: 'Post: Talk Test', updated_at: '2026-12-12T10:00:00Z', head: { ref: 'sofrut/talk-test', repo: { full_name: 'pelmeniboiler/pelmeniboiler.github.io' } } }]);
            if (/\/pulls\/9\/files$/.test(u.pathname)) return j([{ filename: 'blog/talk-test.html', status: 'added' }]);
            if (/\/contents\//.test(u.pathname)) { const t = files[decodeURIComponent(u.pathname.replace(/^.*\/contents\//, ''))]; return route.fulfill({ status: t == null ? 404 : 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: t == null ? '{}' : t }); }
            return j({ message: 'unexpected' }, 500);
        });
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.waitForSelector('#dlg-props:not([hidden])');
        await p.fill('#title', 'Talk Test'); await p.fill('#prefix', 'talk'); await p.click('#dlg-props .chip[data-close]');
        await p.click('#doc'); await p.keyboard.type('Before we talk.'); await p.keyboard.press('Enter');
        // 🗨️ by its shortcut: Wendy first; Enter at the end of one starts the other's answer, Enter on an empty one ends the talk.
        await p.keyboard.press('Control+Alt+KeyW'); await p.waitForSelector('#dlg-ask:not([hidden])'); await p.click('#ask-form [type=submit]');
        await p.keyboard.type('Q: Do you like serifs?'); await p.keyboard.press('Enter'); await p.keyboard.type('A: I do.');
        const lit = await p.waitForFunction(() => document.querySelector('#tb button[data-name="Cloute"]').classList.contains('on'), null, { timeout: 2000 }).then(() => true, () => false);
        await p.keyboard.press('Enter'); await p.keyboard.type('Q: Why?'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
        await p.keyboard.type('After the talk.'); await p.keyboard.press('Enter');
        // 🌞 by its button: a box with a Claudemoji picked for it, Claude's words, and a caption.
        await p.click('#tb button[data-name="Claudementary"]'); await p.waitForSelector('#dlg-ask:not([hidden])');
        const faces = await p.$$eval('#askf-face option', (os) => os.map((o) => o.value));
        await p.evaluate(() => { document.querySelector('#askf-face').value = '🌞‍🤓'; }); await p.click('#ask-form [type=submit]');
        await p.keyboard.type('Claude wrote this.'); await p.keyboard.press('Enter'); await p.keyboard.type('And this.');
        await p.evaluate(() => { const f = document.querySelector('#doc section figcaption'), r = document.createRange(); r.selectNodeContents(f); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.keyboard.type('A caption.'); await p.keyboard.press('Enter'); await p.keyboard.type('The end.');
        const shown = await p.evaluate(() => ({ talk: [...document.querySelectorAll('#doc blockquote[data-cloute]')].map((q) => `${q.dataset.cloute}:${q.textContent}`), box: [...document.querySelectorAll('#doc section[data-claude] > *')].map((x) => x.textContent), mark: document.querySelector('#doc section[data-claude]').dataset.claude, last: document.querySelector('#doc').lastElementChild.outerHTML }));
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        files['blog/talk-test.html'] = await p.inputValue('#out-html'); files['localization/talk.json'] = await p.inputValue('#out-json'); await p.keyboard.press('Escape');
        const art = files['blog/talk-test.html'].match(/<article[^>]*>([\s\S]*?)<\/article>/)[1].trim().split('\n').map((l) => l.trim()), en = JSON.parse(files['localization/talk.json']).en;
        ok(lit && faces.length > 20 && faces.includes('🌞‍🙂') && JSON.stringify(shown.talk) === JSON.stringify(['wendy:Q: Do you like serifs?', 'claude:A: I do.', 'wendy:Q: Why?']) && shown.last === '<p>The end.</p>'
            && JSON.stringify(shown.box) === JSON.stringify(['Claude wrote this.', 'And this.', 'A caption.']) && shown.mark === '🌞‍🤓'
            && JSON.stringify(art) === JSON.stringify(['<h1 id="title" data-key="talk_title"></h1>', '<p data-key="talk_p1"></p>',
                '<figure class="cloute cloute-wendy"><span class="cloute-pfp shzh" aria-hidden="true">Ш‍Ж</span><blockquote data-key="talk_quote1"></blockquote></figure>',
                '<figure class="cloute cloute-claude"><blockquote data-key="talk_quote2"></blockquote><span class="cloute-pfp claude-mark" aria-hidden="true">🌞‍🙂</span></figure>',
                '<figure class="cloute cloute-wendy"><span class="cloute-pfp shzh" aria-hidden="true">Ш‍Ж</span><blockquote data-key="talk_quote3"></blockquote></figure>',
                '<p data-key="talk_p2"></p>', '<figure class="claude-box">', '<p data-key="talk_p3"></p>', '<p data-key="talk_p4"></p>',
                '<figcaption><span class="claude-mark" aria-hidden="true">🌞‍🤓</span><span data-key="talk_cap1"></span></figcaption>', '</figure>', '<p data-key="talk_p5"></p>'])
            && en.talk_quote2 === 'A: I do.' && en.talk_quote3 === 'Q: Why?' && en.talk_p3 === 'Claude wrote this.' && en.talk_cap1 === 'A caption.' && en.talk_p5 === 'The end.',
            `Sofrut II: a Cloute and Claudementary written fresh are written as the posts have them (${JSON.stringify({ lit, faces: faces.length, shown, art, en })})`);
        // Opened again: a conversation and a box, not kept markup; left alone, the same files; Claude's answer changed, only its English.
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=new]');
        await frame(p); if (await p.isVisible('#dlg-props')) await p.click('#dlg-props .chip[data-close]');
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=open]');
        await p.waitForSelector('#open-drafts button'); await p.click('#open-drafts button');
        await p.waitForFunction(() => document.querySelector('#doc section[data-claude]'), null, { timeout: 5000 });
        const back = await p.evaluate(() => ({ talk: document.querySelectorAll('#doc blockquote[data-cloute]').length, box: document.querySelectorAll('#doc section[data-claude] > p').length, kept: document.querySelectorAll('#doc div[data-raw]').length }));
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const same = await p.inputValue('#out-html') === files['blog/talk-test.html'] && await p.inputValue('#out-json') === files['localization/talk.json']; await p.keyboard.press('Escape');
        await p.evaluate(() => { document.querySelector('#doc blockquote[data-cloute="claude"]').textContent = 'A: I do, a lot.'; document.querySelector('#doc section[data-claude]').dataset.claude = '🌞‍😊'; });
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const html2 = await p.inputValue('#out-html'), en2 = JSON.parse(await p.inputValue('#out-json')).en; await p.keyboard.press('Escape');
        ok(back.talk === 3 && back.box === 2 && back.kept === 0 && same && en2.talk_quote2 === 'A: I do, a lot.' && Object.keys(en).every((k) => k === 'talk_quote2' || en2[k] === en[k])
            && html2.includes('<span class="claude-mark" aria-hidden="true">🌞‍😊</span><span data-key="talk_cap1"></span>') && html2.replace('🌞‍😊</span><span data-key="talk_cap1">', '🌞‍🤓</span><span data-key="talk_cap1">') === files['blog/talk-test.html'] && !errs.length,
            `Sofrut II: a Cloute and Claudementary open again as written, write back the same, and edit in place (${JSON.stringify({ back, same, quote: en2.talk_quote2, errs })})`);
        await c.close();
    });

    // Sofrut II, round two: description, the site's calendar (never the browser's), shortcuts, undo,
    // source view that can't run code, themed cursors, and a sheet the window manager leaves alone.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        await c.addInitScript(() => { localStorage.setItem('pelmeniboiler-theme', 'moroz'); localStorage.setItem('pelmeniboiler-mode', 'lcd'); });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.waitForSelector('#dlg-props:not([hidden])');
        const native = await p.evaluate(() => document.querySelectorAll('input[type=date], input[type=time], input[type=datetime-local]').length);
        await p.fill('#title', 'Calendar Test'); await p.fill('#desc', 'A "quoted" <description>');
        await p.click('#date'); await p.waitForSelector('.cal');
        await p.click('.cal [data-step="-1"]'); await p.click('.cal .cal-day >> nth=14');
        const picked = await p.getAttribute('#date', 'data-value'), dateText = await p.textContent('#date');
        await p.click('#dlg-props .chip[data-close]');
        const mod = await p.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Meta' : 'Control'));
        await p.click('#doc'); await p.keyboard.type('Water is H');
        await p.keyboard.press(`${mod}+Comma`); await p.keyboard.type('2'); await p.keyboard.press(`${mod}+Comma`); await p.keyboard.type('O on ');
        await p.click('#tb button[data-name="Date"]'); await p.waitForSelector('.cal'); await p.click('.cal-foot button:has-text("Today")');
        await p.keyboard.type(' and ');
        await p.keyboard.press(`${mod}+KeyB`); await p.keyboard.type('bold'); await p.keyboard.press(`${mod}+KeyB`);
        await p.keyboard.press(`${mod}+Alt+Digit2`);
        const afterKeys = await p.$eval('#doc', (d) => d.innerHTML.replace(/\u200B/g, '').replace(/&nbsp;/g, ' '));
        await p.keyboard.press(`${mod}+KeyZ`);
        const afterUndo = await p.$eval('#doc', (d) => d.innerHTML);
        await p.keyboard.press(`${mod}+Shift+KeyZ`);
        const afterRedo = await p.$eval('#doc', (d) => d.innerHTML);
        // Source view: a would-be script and an image error handler must never run.
        await p.evaluate(() => { window.__ran = 0; });
        await p.keyboard.press(`${mod}+Slash`);
        await p.fill('#src', '<p>safe</p><img src="x" onerror="window.__ran=1"><script>window.__ran=2<\/script><style>p{}</style><a href="javascript:window.__ran=3">x</a>');
        await p.keyboard.press(`${mod}+Slash`); await frame(p);
        const ran = await p.evaluate(() => window.__ran), cleaned = await p.$eval('#doc', (d) => d.innerHTML);
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]');
        const html = await p.inputValue('#out-html'), en = JSON.parse(await p.inputValue('#out-json')).en;
        await p.keyboard.press('Escape');
        const look = await p.evaluate(() => {
            const cur = (el) => { const v = getComputedStyle(el).cursor; return v.startsWith('url') ? decodeURIComponent((v.match(/fill(?:%3D|=)'([^']+)'/) || [])[1] || '') : v; };
            return { doc: cur(document.querySelector('#doc')) || 'svg', dlgBar: getComputedStyle(document.querySelector('#dlg-props .title-bar')).cursor.slice(0, 3), body: cur(document.body), sheetIsWindow: document.querySelector('.pane-doc').classList.contains('window') };
        });
        await c.close();
        ok(native === 0 && /^\d{4}-\d\d-15$/.test(picked) && /15 /.test(dateText) && html.includes(`<meta name="pubDate" content="${picked}T00:00:00Z">`),
            `Sofrut II: dates come from the site's calendar, never the browser's (${JSON.stringify({ native, picked, dateText })})`);
        ok(html.includes('<meta name="description" content="A &quot;quoted&quot; &lt;description&gt;">') && en.ct_desc === '<i>A &quot;quoted&quot; &lt;description&gt;</i>' && /data-key="ct_title"><\/h1>\s*<p data-key="ct_desc">/.test(html),
            `Sofrut II: the description is the meta description and the italic first paragraph (${JSON.stringify(en.ct_desc)})`);
        ok(/H<sub>2<\/sub>O on <time datetime="\d{4}-\d\d-\d\d">\d+ \w+ \d{4}<\/time>/.test(afterKeys) && /<b>bold<\/b>/.test(afterKeys) && /^<h2>/.test(afterKeys) && /^<p>/.test(afterUndo) && /^<h2>/.test(afterRedo),
            `Sofrut II: shortcuts, the 📅 tag and undo/redo work (${JSON.stringify({ afterKeys: afterKeys.slice(0, 160), undo: afterUndo.slice(0, 12), redo: afterRedo.slice(0, 12) })})`);
        ok(ran === 0 && !/script|style|onerror|javascript:/i.test(cleaned) && /safe/.test(cleaned),
            `Sofrut II: HTML from source view is cleaned before it can run (${JSON.stringify({ ran, cleaned })})`);
        ok(look.doc && /17303F/i.test(look.body) && look.dlgBar === 'url' && !look.sheetIsWindow && errs.length === 0,
            `Sofrut II: themed cursors everywhere, no plain OS arrow on dialog title bars (${JSON.stringify({ ...look, errs })})`);
    });

    // Sofrut II, found by trying to break it: formatting across paragraphs, dialogs keeping the selection
    // (links, abbreviations), and blocks nested by broken source.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' }); await p.waitForSelector('#dlg-props:not([hidden])');
        await p.fill('#title', 'Break Test'); await p.click('#dlg-props .chip[data-close]');
        const tag = (n) => p.click(`#tb button[data-name="${n}"]`);
        const sel = (a, ai, z, zi) => p.evaluate(([a, ai, z, zi]) => { const ps = [...document.querySelectorAll('#doc > *')]; const tn = (el) => document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode(); const r = document.createRange(); r.setStart(tn(ps[a]), ai); r.setEnd(tn(ps[z]), zi); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }, [a, ai, z, zi]);
        await p.click('#doc'); await p.keyboard.type('the GRA says to read the manual'); await p.keyboard.press('Enter'); await p.keyboard.type('Second paragraph here.');
        await sel(0, 4, 0, 7); await tag('Abbreviation'); await p.fill('#askf-title', 'Vilna Gaon'); await p.press('#askf-title', 'Enter');
        await p.evaluate(() => { const w = document.createTreeWalker(document.querySelector('#doc p'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.data.includes('manual')); const i = n.data.indexOf('manual'), r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 6); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
        await tag('Link'); await p.fill('#askf-href', 'https://example.com/m'); await p.press('#askf-href', 'Enter');
        await p.evaluate(() => { const ps = document.querySelectorAll('#doc > p'), r = document.createRange(); r.setStart(ps[0], 0); r.setEnd(document.createTreeWalker(ps[1], NodeFilter.SHOW_TEXT).nextNode(), 6); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
        await tag('Italic');
        const across = await p.$eval('#doc', (d) => d.innerHTML.replace(/​/g, ''));
        await p.keyboard.press('Control+Slash'); await p.fill('#src', '<h2><b>head<p>para</p></b></h2><aside><p>one</p><p>two</p></aside>'); await p.keyboard.press('Control+Slash');
        const nested = await p.$eval('#doc', (d) => d.innerHTML);
        await c.close();
        ok(/<abbr title="Vilna Gaon">GRA<\/abbr>/.test(across) && /<a href="https:\/\/example.com\/m">manual<\/a>/.test(across) && (across.match(/<i>/g) || []).length === 2 && /<\/i><\/p><p><i>/.test(across) && !/<(p|h2)\b[^>]*>[^<]*<(b|i)>[^<]*<p>/.test(nested) && /<aside>one<br>two<\/aside>/.test(nested) && errs.length === 0,
            `Sofrut II: formatting across paragraphs, dialogs keep the selection, nested blocks unwrapped (${JSON.stringify({ across: across.slice(0, 220), nested })})`);
    });

    // Sofrut II: File → Open takes a published post from the repository (mocked with the sources here) and,
    // left alone, writes back the very same files; an edit changes only what was edited; a sketch goes in as an SVG.
    test(async () => {
        // The editor, in a context of its own: the sweep of every post below is shared among three of them.
        const SRC = process.cwd(), errs = [];
        const editor = async () => {
            const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
            const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
            await c.route('https://api.github.com/**', async (route) => {
                const m = new URL(route.request().url()).pathname.match(/\/contents\/(.+)$/);
                const f = m && path.join(SRC, decodeURIComponent(m[1]));
                const body = f && f.startsWith(SRC) ? await fs.readFile(f).catch(() => null) : null;
                route.fulfill({ status: body ? 200 : 404, headers: { 'access-control-allow-origin': '*' }, body: body || '{}' });
            });
            await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
            await p.keyboard.press('Escape');
            await p.waitForFunction(() => document.querySelectorAll('#kw-pool .chip').length > 0, null, { timeout: 5000 }).catch(() => {});
            const open = async (i) => {
                await p.click('#doc'); await p.keyboard.press('Control+O');
                await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });   // so "done" can't be the old status
                await p.click(`#open-list button[data-i="${i}"]`);
                await p.waitForFunction(() => !document.querySelector('.pel-dialog') && !['·', 'opening…'].includes(document.querySelector('#pub-status').textContent));
            };
            const files = async () => { await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]'); const o = { html: await p.inputValue('#out-html'), json: await p.inputValue('#out-json'), notes: await p.inputValue('#out-notes') }; await p.keyboard.press('Escape'); return o; };
            // The post as a reader sees it in English (its title and description aside: the editor writes those itself).
            const reads = (html, json) => p.evaluate(([h, j]) => {
                const en = JSON.parse(j).en || {}, a = new DOMParser().parseFromString(h, 'text/html').querySelector('article');
                a.querySelectorAll('script, style').forEach((e) => e.remove()); [...a.children].forEach((e) => { if (e.matches('h1#title, p[data-key$="_desc"]')) e.remove(); });
                a.querySelectorAll('[data-key]').forEach((e) => { const k = e.getAttribute('data-key'); if (k in en) e.innerHTML = en[k]; });
                return JSON.stringify({ text: a.textContent.replace(/\s+/g, ' ').trim(), imgs: [...a.querySelectorAll('img')].map((i) => i.getAttribute('src')), alts: [...a.querySelectorAll('[data-alt-key],[data-aria-key]')].map((e) => en[e.getAttribute('data-alt-key') || e.getAttribute('data-aria-key')] || ''),
                    cloutes: a.querySelectorAll('.cloute').length, boxes: a.querySelectorAll('.claude-box').length });
            }, [html, json]);
            return { c, p, open, files, reads };
        };
        const { c, p, open, files, reads } = await editor();
        const posts = JSON.parse(await fs.readFile(path.join(ROOT, 'blog/blog-manifest.json'), 'utf-8')).filter((x) => x.translationSource && x.slug);
        const differ = [], hidden = [], badEdit = [], badAnew = [];
        const first = { c, p, open, files, reads };
        await Promise.all([0, 1, 2].map(async (share) => {
            const { c, p, open, files, reads } = share ? await editor() : first;
            for (let i = share; i < posts.length; i += 3) {
                await open(i);
                const o = await files(), pre = posts[i].translationSource;
                const html0 = await fs.readFile(path.join(SRC, 'blog', posts[i].filename), 'utf-8'), json0 = await fs.readFile(path.join(SRC, 'localization', `${pre}.json`), 'utf-8'), j0 = JSON.parse(json0);
                const same = o.html === html0 && o.json === json0
                    && o.notes === await fs.readFile(path.join(SRC, 'localization/notes', `${pre}.json`), 'utf-8').catch(() => '');
                if (!same) differ.push(posts[i].slug);
                // Every word the article has (a Cloute's, a Claudementary's, an older post's sections') is shown, and can be changed where it stands.
                const unseen = await p.evaluate(([h, en, pre]) => [...new Set([...new DOMParser().parseFromString(h, 'text/html').querySelectorAll('article [data-key]')].map((e) => e.getAttribute('data-key')))]
                    .filter((k) => en[k] && en[k].replace(/<[^>]+>/g, '').trim() && k !== `${pre}_title` && k !== `${pre}_desc`)
                    .filter((k) => { const e = document.querySelector(`#doc [data-key="${CSS.escape(k)}"]`); return !(e && e.isContentEditable && e.textContent.trim()); }), [html0, j0.en, pre]);
                if (unseen.length) hidden.push(`${posts[i].slug}: ${unseen.slice(0, 3).join(' ')}`);
                // All of it changed at once: the page stays as it was, and only those keys' English changes.
                const edited = await p.evaluate(() => [...document.querySelectorAll('#doc [data-key]')].filter((e) => e.isContentEditable && e.textContent.trim()).map((e) => { e.append(' ⁂'); return e.getAttribute('data-key'); }));
                const o2 = await files(), j2 = JSON.parse(o2.json);
                // A contents entry (pre_nav_x) follows its heading (pre_h2_x, pre_h3_x…), as the editor keeps them in step.
                const follows = (k) => { const m = k.match(/_nav_(.+)$/); return !!m && edited.some((e) => e.endsWith(`_${m[1]}`) && /_h\d_/.test(e))
                    && j2.en[k] === j0.en[k].replace(/((?:<\/[^>]+>)*)$/, ' ⁂$1'); };
                if (o2.html !== html0 || edited.some((k) => !(j2.en[k] || '').endsWith('⁂')) || Object.keys(j0.en).some((k) => !edited.includes(k) && j2.en[k] !== j0.en[k] && !follows(k))
                    || Object.keys(j0).some((l) => l !== 'en' && JSON.stringify(j0[l]) !== JSON.stringify(j2[l]))) badEdit.push(posts[i].slug);
                // Written anew (as a new post, not over the old one), it reads the same.
                await open(i);
                await p.evaluate(() => { const k = 'pelmeniboiler-sofrut2-draft', d = JSON.parse(localStorage.getItem(k)); d.opened = null; localStorage.setItem(k, JSON.stringify(d)); });
                await p.reload({ waitUntil: 'load' }); await p.keyboard.press('Escape');
                const o3 = await files();
                if (await reads(o3.html, o3.json) !== await reads(html0, json0)) badAnew.push(posts[i].slug);
                await p.evaluate(() => localStorage.removeItem('pelmeniboiler-sofrut2-draft')); await p.reload({ waitUntil: 'load' }); await p.keyboard.press('Escape');
                await p.waitForFunction(() => document.querySelectorAll('#kw-pool .chip').length > 0, null, { timeout: 5000 }).catch(() => {});
            }
            if (share) await c.close();
        }));
        [differ, hidden, badEdit, badAnew].forEach((a) => a.sort());
        ok(posts.length > 0 && !differ.length && !errs.length, `Sofrut II: every published post opens and, left alone, writes back byte for byte (${posts.length} posts${differ.length ? `; differ: ${differ.join(', ')}` : ''}${errs.length ? `; ${errs[0]}` : ''})`);
        ok(posts.length > 0 && !hidden.length, `Sofrut II: every published post's words are shown and editable, Cloutes, Claudementary and older posts' sections too (${hidden.join('; ') || 'all'})`);
        ok(posts.length > 0 && !badEdit.length, `Sofrut II: every word of every post changed at once changes only its English, never the page or another language (${badEdit.join(', ') || 'all'})`);
        ok(posts.length > 0 && !badAnew.length, `Sofrut II: every published post, written anew from the editor, reads the same (${badAnew.join(', ') || 'all'})`);

        // An edit: a paragraph changed, one deleted, one added, a sketch drawn.
        const pi = posts.findIndex((x) => x.translationSource === 'yssttuph');
        await open(pi);
        const before = JSON.parse(await fs.readFile(path.join(SRC, 'localization/yssttuph.json'), 'utf-8'));
        const ro = await p.$eval('#slug', (e) => e.readOnly);
        await p.evaluate(() => {
            document.querySelector('#doc [data-key="yssttuph_p3"]').remove();
            const p2 = document.querySelector('#doc [data-key="yssttuph_p2"]'), r = document.createRange();
            r.selectNodeContents(p2); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        });
        await p.keyboard.type(' Edited.'); await p.keyboard.press('Enter'); await p.keyboard.type('A new paragraph.');
        await p.click('#tb button[data-name="Sketch"]');
        const b = await (await p.$('#sk')).boundingBox();
        await p.mouse.move(b.x + 40, b.y + b.height - 40); await p.mouse.down();
        for (let k = 1; k <= 12; k++) await p.mouse.move(b.x + 40 + k * 40, b.y + b.height - 40 - k * 20);
        await p.mouse.up();
        await p.click('#sk-tools [data-tool=text]'); await p.mouse.click(b.x + 300, b.y + 60); await p.keyboard.type('peak'); await p.keyboard.press('Enter');
        await p.keyboard.press('Control+Z'); await p.keyboard.press('Control+Shift+Z'); // the pad's own undo, not the article's
        await p.click('#dlg-sketch .bar [data-close]');
        const o = await files(), j = JSON.parse(o.json);
        const sketch = /<figure class="sketch" data-sketch=""><svg [^>]*viewBox="0 0 640 \d+"[^>]*><path d="M[^"]+"><\/path><text [^>]*>peak<\/text><\/svg><\/figure>/.test(o.html);
        const newKey = Object.keys(j.en).find((k) => j.en[k] === 'A new paragraph.');
        const untouched = Object.keys(before.en).filter((k) => !['yssttuph_p2', 'yssttuph_p3'].includes(k)).every((k) => j.en[k] === before.en[k]);
        ok(ro && sketch && /Edited\.$/.test(j.en.yssttuph_p2) && !('yssttuph_p3' in j.en) && !('yssttuph_p3' in (j.gt || {})) && newKey && !(newKey in before.en) && untouched
            && o.html.includes('<meta name="pubDate" content="2026-11-18T00:00:00Z">') && !errs.length,
            `Sofrut II: an opened post's edit changes only what was edited; a deleted block's key goes in every language; a new one gets a fresh key; a sketch is an SVG (${JSON.stringify({ ro, sketch, newKey, untouched, errs })})`);
        await c.close();
    }, { slow: true });

    // Sofrut II: the posts in progress (inprogress/) are listed and open from there, and are written back there; a post
    // saved as a .sefer (one file: the post, its English and translations, its pictures) opens from this device and,
    // left alone, writes back the same files; an opened post survives a reload; the post is drawn by the article's
    // own stylesheet, and what is only shown (a release's lines) is never written out.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block', acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        const SRC = process.cwd();
        await c.route('https://api.github.com/**', async (route) => {
            const m = new URL(route.request().url()).pathname.match(/\/contents\/(.+)$/);
            const f = m && path.join(SRC, decodeURIComponent(m[1]));
            const body = f && f.startsWith(SRC) ? await fs.readFile(f).catch(() => null) : null;
            route.fulfill({ status: body ? 200 : 404, headers: { 'access-control-allow-origin': '*' }, body: body || '{}' });
        });
        const fresh = async () => {
            await p.evaluate(() => localStorage.removeItem('pelmeniboiler-sofrut2-draft')); await p.reload({ waitUntil: 'load' }); await p.keyboard.press('Escape');
            await p.waitForFunction(() => document.querySelectorAll('#kw-pool .chip').length > 0, null, { timeout: 5000 }).catch(() => {});
        };
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' }); await fresh();
        const settle = () => p.waitForFunction(() => !['·', 'opening…', 'packing…'].includes(document.querySelector('#pub-status').textContent));
        const open = async (sel) => {
            await p.click('#doc'); await p.keyboard.press('Control+O');
            await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });
            await p.waitForSelector(sel); await p.click(sel); await settle();
        };
        const files = async () => { await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]'); const o = { name: await p.textContent('#out-html-name'), html: await p.inputValue('#out-html'), json: await p.inputValue('#out-json') }; await p.keyboard.press('Escape'); return o; };
        const src = (f) => fs.readFile(path.join(SRC, f), 'utf-8');
        const wip = JSON.parse(await fs.readFile(path.join(ROOT, 'tools/inprogress.json'), 'utf-8')).filter((w) => !w.scheduled);
        const badWip = [];
        for (let i = 0; i < wip.length; i++) {
            await open(`#open-wip button[data-i="${i}"]`);
            const o = await files();
            if (o.name !== wip[i].path || o.html !== await src(wip[i].path) || o.json !== await src(`localization/${wip[i].translationSource}.json`)) badWip.push(wip[i].path);
            await fresh();
        }
        ok(wip.length > 0 && wip.every((w) => w.path.startsWith('inprogress/')) && !badWip.length,
            `Sofrut II: the posts in progress are listed, open from inprogress/ and, left alone, write back the same files there (${wip.map((w) => w.path).join(', ')}${badWip.length ? `; differ: ${badWip.join(', ')}` : ''})`);

        // A published post with pictures, saved as a .sefer and opened again from this device.
        const posts = JSON.parse(await fs.readFile(path.join(ROOT, 'blog/blog-manifest.json'), 'utf-8')).filter((x) => x.translationSource && x.slug);
        const pi = posts.findIndex((x) => x.translationSource === 'ct125'), post = posts[pi];
        await open(`#open-list button[data-i="${pi}"]`);
        const [dl] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+S')]);
        const sefer = path.join(await fs.mkdtemp('/tmp/sefer-'), dl.suggestedFilename()); await dl.saveAs(sefer);
        const zipped = await fs.readFile(sefer);
        const names = await p.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)), v = new DataView(u8.buffer); let e = u8.length - 22; while (v.getUint32(e, true) !== 0x06054b50) e--;
            let q = v.getUint32(e + 16, true); const out = []; for (let i = v.getUint16(e + 10, true); i > 0; i--) { const nl = v.getUint16(q + 28, true); out.push(new TextDecoder().decode(u8.subarray(q + 46, q + 46 + nl))); q += 46 + nl + v.getUint16(q + 30, true) + v.getUint16(q + 32, true); } return out; }, zipped.toString('base64'));
        await fresh();
        await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });
        await p.setInputFiles('#open-file', sefer); await settle();
        const back = await files(), ro = await p.$eval('#slug', (e) => e.readOnly);
        ok(dl.suggestedFilename() === `${post.slug}.sefer` && names.includes('sefer.json') && names.includes(`blog/${post.filename}`) && names.includes('localization/ct125.json') && names.some((n) => n.startsWith('photos/ct125/'))
            && back.name === `blog/${post.filename}` && back.html === await src(`blog/${post.filename}`) && back.json === await src('localization/ct125.json') && ro && !errs.length,
            `Sofrut II: a post saved as a .sefer holds its page, its English and translations and its pictures, and opened from this device writes back the same files (${JSON.stringify({ names: names.length, ro, errs })})`);

        // Reloaded, the opened post is still the opened post (its files written back in place, its slug fixed).
        await p.reload({ waitUntil: 'load' }); await p.keyboard.press('Escape');
        const again = await files(), ro2 = await p.$eval('#slug', (e) => e.readOnly);
        ok(again.html === back.html && again.json === back.json && ro2, `Sofrut II: an opened post is still opened after a reload (${JSON.stringify({ same: again.html === back.html, ro2 })})`);

        // A new post with a picture from this device: saved as a .sefer, opened again, the picture is shown and goes with it.
        await fresh();
        await p.evaluate(() => { document.querySelector('#title').value = 'Sefer Test'; document.querySelector('#title').dispatchEvent(new Event('input')); });
        await p.click('#doc'); await p.keyboard.type('A first paragraph.');
        await p.click('#tb button[data-name="Image"]');
        await p.setInputFiles('#askf-file', { name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
        await p.fill('#askf-alt', 'a dot'); await p.click('#ask-form button[type=submit]');
        const made = await files();
        const [dl2] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+S')]);
        const sefer2 = path.join(path.dirname(sefer), dl2.suggestedFilename()); await dl2.saveAs(sefer2);
        await fresh(); await p.evaluate(() => localStorage.removeItem('pelmeniboiler-sofrut2-uploads')); await p.reload({ waitUntil: 'load' }); await p.keyboard.press('Escape');
        await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });
        await p.setInputFiles('#open-file', sefer2); await settle();
        const reopened = await files();
        const pic = await p.evaluate(() => { const im = document.querySelector('#doc img'); return im && { src: im.getAttribute('src'), shown: (im.getAttribute('srcset') || '').startsWith('data:image/png') }; });
        ok(made.html.includes('src="/photos/sefer-test/dot.png"') && reopened.html === made.html && reopened.json === made.json && pic && pic.src === '/photos/sefer-test/dot.png' && pic.shown && !errs.length,
            `Sofrut II: a new post's .sefer brings back the same files and its picture from this device, shown in the post (${JSON.stringify({ pic, errs })})`);

        // As the post shows it: the article's own stylesheet; an older post's own header, not the editor's title; a
        // release's version and download as the build draws them, shown but never written out.
        await fresh();
        const si = posts.findIndex((x) => x.slug === 'sunshine'), ci = posts.findIndex((x) => x.slug === 'claude-emojis');
        await open(`#open-list button[data-i="${si}"]`);
        const old = await p.evaluate(() => ({ title: !document.querySelector('#doc-h1').hidden, header: !!document.querySelector('#doc div[data-raw] h1') }));
        await fresh();
        await open(`#open-list button[data-i="${ci}"]`);
        await p.waitForSelector('#doc figure.release .release-line', { timeout: 5000 }).catch(() => {});
        const rel = await p.evaluate(() => ({ lines: document.querySelectorAll('#doc figure.release .release-line').length, button: !!document.querySelector('#doc figure.release .release-download svg'), indent: getComputedStyle(document.querySelector('#doc > p[data-key]')).textIndent, title: !document.querySelector('#doc-h1').hidden }));
        const relOut = await files();
        ok(!old.title && old.header && rel.title && rel.indent !== '0px' && rel.lines > 0 && rel.button && relOut.html === await src('blog/claude-emojis.html') && !/release-line|release-download/.test(relOut.html) && !errs.length,
            `Sofrut II: a post looks as it does on its page (its own header, the article's indents, a release's version and download), and what's only shown isn't written (${JSON.stringify({ old, rel, errs })})`);
        await c.close();
    }, { slow: true });

    // Sofrut II (Tevet 5787): footnotes (a number in the text, its note at the end, written as the post has them and
    // read back the same), a picture pasted in, the related strip, a .sefer kept every two minutes, the changes against
    // what was opened, and the preview (the post's own page in a frame, in its languages, on a phone, with settings of
    // its own that leave the browser's alone). And the old post whose lists sat in paragraphs has real lists now.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        const SRC = process.cwd();
        await c.route('https://api.github.com/**', async (route) => {
            const m = new URL(route.request().url()).pathname.match(/\/contents\/(.+)$/);
            const f = m && path.join(SRC, decodeURIComponent(m[1]));
            const body = f && f.startsWith(SRC) ? await fs.readFile(f).catch(() => null) : null;
            route.fulfill({ status: body ? 200 : m ? 404 : 200, headers: { 'access-control-allow-origin': '*' }, body: body || (m ? '{}' : '[]') });
        });
        await p.clock.install();
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' }); await p.waitForFunction(() => window.translationsData, null, { timeout: 10000 }).catch(() => {});   // (its own language settled first)
        await p.evaluate(() => { ['pelmeniboiler-sofrut2-draft', 'pelmeniboiler-sofrut2-uploads'].forEach((k) => localStorage.removeItem(k)); localStorage.setItem('pelmeniboiler-lang', 'de'); });
        await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#dlg-props:not([hidden])');
        await p.waitForFunction(() => document.querySelectorAll('#kw-pool .chip').length > 0);
        await p.fill('#title', 'Footnote Test');
        await p.click('#kw-pool .chip[data-kw="Projects"]'); await p.click('#kw-pool .chip[data-kw="Language"]');
        await p.evaluate(() => { const s = document.getElementById('related'); s.value = 'auto'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.click('#dlg-props [data-close]');
        const note = async (text) => { await p.keyboard.press('Control+Alt+KeyF'); await p.waitForSelector('#dlg-ask:not([hidden])'); await p.keyboard.type(text); await p.keyboard.press('Enter'); await p.waitForSelector('#dlg-ask', { state: 'hidden' }); };
        await p.click('#doc p'); await p.keyboard.type('A claim that needs a source'); await note('The source, page 4.');
        await p.keyboard.type(' and more words.'); await p.keyboard.press('Enter'); await p.keyboard.type('Second paragraph'); await note('Another note');
        await p.evaluate(async () => { const b = await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')).blob(); const dt = new DataTransfer(); dt.items.add(new File([b], 'Dot Pic.png', { type: 'image/png' })); document.getElementById('doc').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
        await p.waitForSelector('#dlg-ask:not([hidden])'); await p.keyboard.type('a dot'); await p.keyboard.press('Enter');
        await p.waitForSelector('#doc nav.related li', { timeout: 5000 }).catch(() => {});
        const files = async () => { await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]'); const o = { html: await p.inputValue('#out-html'), json: await p.inputValue('#out-json') }; await p.keyboard.press('Escape'); return o; };
        const ed = await p.evaluate(() => ({ marks: [...document.querySelectorAll('#doc sup[data-fn]')].map((m) => m.textContent).join(','), notes: document.querySelectorAll('#doc ol[data-footnotes] > li').length, related: document.querySelectorAll('#doc nav.related li').length }));
        const made = await files(), en = JSON.parse(made.json).en;
        ok(ed.marks === '1,2' && ed.notes === 2 && ed.related > 0 && /<section class="footnotes">\s*<ol>\s*<li id="fn-1"><span data-key="ft_fn1"><\/span> <a href="#fnref-1" class="fn-back">↩︎<\/a><\/li>/.test(made.html)
            && en.ft_p1 === 'A claim that needs a source<sup class="fn"><a href="#fn-1" id="fnref-1">1</a></sup> and more words.' && en.ft_fn2 === 'Another note'
            && made.html.includes('<nav class="related" data-related="auto"></nav>') && !made.html.includes('related-list') && /<img src="\/photos\/footnote-test\/dot-pic\.png" alt="a dot"/.test(made.html),
            `Sofrut II: footnotes, a pasted picture and the related strip are written as the post has them (${JSON.stringify({ ed, p1: en.ft_p1 })})`);
        // Two minutes on: a .sefer kept in this browser.
        await p.clock.fastForward(125000); await p.waitForTimeout(1000);
        await p.click('.menubar .top:has-text("File")'); await p.click('[data-act=versions]'); await p.waitForSelector('#versions-list .vrow', { timeout: 5000 }).catch(() => {});
        const vers = await p.textContent('#versions-list'); await p.keyboard.press('Escape');
        // Saved as a .sefer and opened again: the same files, its footnotes the editor's again.
        const [dl] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+S')]);
        const sefer = path.join(await fs.mkdtemp('/tmp/sefer-'), dl.suggestedFilename()); await dl.saveAs(sefer);
        await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });
        await p.setInputFiles('#open-file', sefer); await p.waitForFunction(() => /^opened/.test(document.querySelector('#pub-status').textContent));
        const back = await files(), marks = await p.$$eval('#doc sup[data-fn]', (m) => m.length);
        ok(/Footnote Test/.test(vers) && back.html === made.html && back.json === made.json && marks === 2, `Sofrut II: a .sefer is kept every two minutes, and a post with footnotes opens again as it was (${JSON.stringify({ vers: vers.slice(0, 60), same: back.html === made.html, marks })})`);
        // Changes against what was opened, word by word.
        await p.click('#doc p'); await p.keyboard.press('End'); await p.keyboard.type(' Edited!');
        await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=changes]');
        const chg = await p.innerHTML('#changes-body'); await p.keyboard.press('Escape');
        // The preview: the page itself, with what was just written; the related strip filled in.
        await p.keyboard.press('Control+Alt+KeyP');
        const fr = p.frameLocator('#pv-frames iframe').first();
        await fr.locator('article').waitFor({ timeout: 10000 }).catch(() => {});
        await fr.locator('nav.related li').first().waitFor({ timeout: 5000 }).catch(() => {});
        // (Its words are put in after the article shows: on a busy machine, a moment later.)
        await fr.locator('article', { hasText: 'Edited!' }).filter({ hasText: 'The source, page 4.' }).waitFor({ timeout: 10000 }).catch(() => {});
        const pv = { text: await fr.locator('article').innerText().catch(() => ''), related: await fr.locator('nav.related li').count().catch(() => 0) };
        ok(/~ p1/.test(chg) && /<ins> Edited!<\/ins>/.test(chg) && /Edited!/.test(pv.text) && /The source, page 4\./.test(pv.text) && pv.related > 0,
            `Sofrut II: the changes show the words put in, and the preview is the post's page as it will be (${JSON.stringify({ chg: chg.replace(/<[^>]+>/g, ' ').slice(0, 120), related: pv.related })})`);
        await p.click('#pv-close');
        // An old post in Hebrew on a phone: the page's language is the preview's own; the browser's stays German.
        await p.click('#doc'); await p.keyboard.press('Control+O');
        const ti = await p.evaluate(() => [...document.querySelectorAll('#open-list button')].findIndex((b) => /RSS/.test(b.textContent)));
        await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });
        await p.click(`#open-list button[data-i="${ti}"]`); await p.waitForFunction(() => document.querySelector('#pub-status').textContent !== '·' && document.querySelector('#pub-status').textContent !== 'opening…');
        await p.keyboard.press('Control+Alt+KeyP'); await p.click('[data-pv-lang="he"]'); await p.click('[data-pv-width="phone"]');
        await p.waitForFunction(() => { const f = document.querySelector('#pv-frames iframe'); return f && f.contentDocument && f.contentDocument.documentElement.lang === 'he'; }, null, { timeout: 10000 }).catch(() => {});
        const he = await p.evaluate(() => { const f = document.querySelector('#pv-frames iframe'); return { lang: f.contentDocument.documentElement.lang, dir: f.contentDocument.documentElement.dir, width: Math.round(f.getBoundingClientRect().width), list: f.contentDocument.querySelectorAll('article ul[data-key="tbns_p6"] > li').length, stored: localStorage.getItem('pelmeniboiler-lang') }; });
        ok(he.lang === 'he' && he.dir === 'rtl' && he.width < 420 && he.list === 6 && he.stored === 'de' && !errs.length, `Sofrut II: the preview shows a post in any of its languages, on a phone, leaving the browser's own settings alone (${JSON.stringify({ he, errs })})`);
        await c.close();
        // The old post's lists are lists on its page, in every language (they were inside paragraphs, which the page split).
        const t = await browser.newPage();
        const lists = [];
        for (const l of ['en', 'he', 'ja']) { await t.goto(`${BASE}/blog/this-blog-now-supports-rss/${l}/`, { waitUntil: 'domcontentloaded' }); lists.push(await t.evaluate(() => ({ ol: document.querySelectorAll('article ol[data-key="tbns_p3"] > li').length, ul: document.querySelectorAll('article ul[data-key] > li').length, inP: document.querySelectorAll('article p ul, article p ol').length, aside: !!document.querySelector('article aside[data-key="tbns_aside1"]') }))); }
        ok(lists.every((x) => x.ol === 2 && x.ul === 13 && !x.inP && x.aside), `Old posts: the RSS post's lists are lists in every language (${JSON.stringify(lists)})`);
        await t.close();
    }, { slow: true });

    // Sofrut II's 📚 review: an entry in her reading log. A card (its art, title, by, ISBN, length, link, the seal of
    // recommendation and the stamp of quality) at the start of the post, the keyword, and the log's strip at the bottom,
    // which shows the entries around this one with it marked; written as the post has them and opened again the same.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await acceptDialogs(p);
        await c.route('**/blog/blog-manifest.json', async (route) => {
            const list = await (await route.fetch()).json();
            list.push({ slug: 'an-earlier-read', title: 'An Earlier Read', date: '2026-01-01T00:00:00Z', review: 'book', keywords: ['Reading log'], languages: ['en'] });
            route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) });
        });
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.evaluate(() => ['pelmeniboiler-sofrut2-draft', 'pelmeniboiler-sofrut2-uploads'].forEach((k) => localStorage.removeItem(k)));
        await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#dlg-props:not([hidden])');
        await p.waitForFunction(() => document.querySelectorAll('#kw-pool .chip').length > 0);
        await p.fill('#title', 'Review Test'); await p.click('#dlg-props [data-close]');
        await p.click('#doc p'); await p.keyboard.type('What I thought of it.');
        await p.click('#tb button[data-name="Review"]'); await p.waitForSelector('#dlg-ask:not([hidden])');
        await p.fill('#askf-title', 'A Book'); await p.fill('#askf-by', 'Someone, 1999'); await p.fill('#askf-isbn', '978-0-00-000000-2');
        await p.fill('#askf-length', '300 pages'); await p.fill('#askf-link', 'https://example.com/listen'); await p.fill('#askf-linkText', 'Audiobook');
        await p.click('#ask-form button[type=submit]'); await p.waitForSelector('#dlg-ask', { state: 'hidden' });
        // Pressed where she clicks: the seal at the card's left edge (turned about -45°), the stamp at its right (about 45°).
        // In hand, no words: the seal follows the pointer, turned as it would land.
        await p.waitForSelector('#doc figure.review .review-seal.press-ghost');
        const card = await p.locator('#doc figure.review').boundingBox();
        await p.mouse.move(card.x + card.width * 0.02, card.y + card.height / 2);
        const held = await p.evaluate(() => { const g = document.querySelector('#doc .press-ghost'); return { turn: g.style.getPropertyValue('--turn'), status: document.querySelector('#pub-status').textContent }; });
        await p.mouse.click(card.x + card.width * 0.02, card.y + card.height / 2);
        await p.waitForSelector('#doc figure.review .review-stamp.press-ghost');
        await p.mouse.click(card.x + card.width * 0.98, card.y + card.height / 2);
        await p.waitForFunction(() => document.querySelector('#doc .review-stamp[style]'));
        await p.waitForSelector('#doc nav.related li', { timeout: 5000 }).catch(() => {});
        const ed = await p.evaluate(() => ({ seal: !!document.querySelector('#doc .review-seal svg.review-seal-art[data-shown]'), stamp: !!document.querySelector('#doc .review-stamp svg.review-stamp-art[data-shown]'), first: document.querySelector('#doc').firstElementChild.matches('div[data-raw]') && !!document.querySelector('#doc > div[data-raw]:first-child figure.review'),
            kw: [...document.querySelectorAll('#kw-pool .chip.on')].map((x) => x.textContent.trim()), log: [...document.querySelectorAll('#doc nav.related li')].map((l) => (l.classList.contains('related-here') ? '*' : '') + l.textContent.trim()),
            label: (document.querySelector('#doc nav.related .title') || {}).textContent }));
        const files = async () => { await p.click('.menubar .top:has-text("View")'); await p.click('[data-act=files]'); const o = { html: await p.inputValue('#out-html'), json: await p.inputValue('#out-json') }; await p.keyboard.press('Escape'); return o; };
        const made = await files(), en = JSON.parse(made.json).en;
        const turn = (cls) => +((made.html.match(new RegExp(`class="${cls}"[^>]*--turn: (-?\\d+)deg`)) || [])[1] ?? NaN);
        ok(/^-4\d+deg$/.test(held.turn) && !held.status.trim() && ed.seal && ed.stamp && turn('review-seal') <= -40 && turn('review-stamp') >= 40 && !/review-seal-art|review-stamp-art|to-press/.test(made.html) && ed.first && ed.kw.some((k) => /Reading log/.test(k)) && ed.log.length === 2 && ed.log[0] === 'An Earlier Read' && ed.log[1] === '*Review Test' && /Reading log/.test(ed.label)
            && made.html.includes('<figure class="review" data-review="book" data-recommended="" data-quality="good"><span class="review-art" aria-hidden="true">')
            && made.html.includes('<p class="review-title" data-key="rt_review_title"></p><p class="review-by" data-key="rt_review_by"></p>')
            && made.html.includes('<span class="review-isbn">ISBN 978-0-00-000000-2</span> · <span class="review-length" data-key="rt_review_length"></span> · <a href="https://example.com/listen" class="review-link" data-key="rt_review_link"></a>')
            && /<div class="review-marks"><span class="review-seal" role="img" data-aria-key="review_seal" style="--x: -?\d+px; --y: -?\d+px; --turn: -?\d+deg;"><\/span><span class="review-stamp" role="img" data-aria-key="review_good" style="[^"]+"><span class="review-stamp-word" data-key="review_quality">Quality<\/span><\/span><\/div>/.test(made.html)
            && made.html.includes('<nav class="related" data-related="log"></nav>') && !/style=""|contenteditable|data-island|new_review/.test(made.html)
            && en.rt_review_title === 'A Book' && en.rt_review_by === 'Someone, 1999' && en.rt_review_length === '300 pages' && en.rt_review_link === 'Audiobook' && /Reading log/.test(made.html),
            `Sofrut II: a 📚 review is written as the post has it, its seal and stamp pressed where she clicked, with its keyword and the reading log's strip (${JSON.stringify({ ed, en, turns: [turn('review-seal'), turn('review-stamp')] })})`);
        // Double-clicking the card (not its words) edits it: now not good, and no seal.
        const fb = await p.locator('#doc figure.review').boundingBox();
        await p.dblclick('#doc figure.review', { position: { x: 4, y: fb.height - 4 } }); await p.waitForSelector('#dlg-ask:not([hidden])');
        const was = await p.evaluate(() => ({ title: document.querySelector('#askf-title').value, isbn: document.querySelector('#askf-isbn').value }));
        await p.evaluate(() => [['askf-seal', ''], ['askf-stamp', 'bad']].forEach(([id, v]) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }));
        await p.click('#ask-form button[type=submit]'); await p.waitForSelector('#dlg-ask', { state: 'hidden' });
        const edited = await files();
        // Saved as a .sefer and opened again: the same files.
        const [dl] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+S')]);
        const sefer = path.join(await fs.mkdtemp('/tmp/sefer-'), dl.suggestedFilename()); await dl.saveAs(sefer);
        await p.evaluate(() => { document.querySelector('#pub-status').textContent = '·'; });
        await p.setInputFiles('#open-file', sefer); await p.waitForFunction(() => /^opened/.test(document.querySelector('#pub-status').textContent));
        const back = await files();
        ok(was.title === 'A Book' && was.isbn === '978-0-00-000000-2' && edited.html.includes('<figure class="review" data-review="book" data-quality="bad">') && edited.html.includes(`<span class="review-stamp" role="img" data-aria-key="review_bad" style="${(made.html.match(/class="review-stamp"[^>]*style="([^"]+)"/) || [])[1]}">`)
            && !edited.html.includes('review-seal') && back.html === edited.html && back.json === edited.json && !errs.length,
            `Sofrut II: a review is edited by double-clicking its card, and opens again as it was (${JSON.stringify({ was, same: back.html === edited.html, errs })})`);
        // A stamp picked up off the card and pressed again, at its right edge this time: it turns the other way.
        const sb = await p.locator('#doc figure.review .review-stamp:not(.press-ghost)').boundingBox();
        await p.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
        await p.waitForSelector('#doc figure.review .review-stamp.press-ghost');
        const cb = await p.locator('#doc figure.review').boundingBox();
        await p.mouse.click(cb.x + cb.width * 0.02, cb.y + cb.height / 2);
        await p.waitForFunction(() => !document.querySelector('#doc .press-ghost'));
        const again = await files();
        ok(/class="review-stamp"[^>]*--turn: -4\d+deg/.test(again.html) && !/held|press-ghost/.test(again.html), `Sofrut II: a stamp is picked up off the card and pressed anew (${(again.html.match(/class="review-stamp"[^>]*/) || [''])[0]})`);
        await c.close();
    });

    // The site's tooltip: a title shows beside the cursor in the theme's colours instead of the system's; the
    // title comes off while the pointer is on it (page scripts still read it) and goes back when it leaves.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
        const p = await c.newPage();
        await p.goto(`${BASE}/tools/sofrut2.html`, { waitUntil: 'load' });
        await p.keyboard.press('Escape');
        const sel = '#tb button[data-name="Bold"]', bb = await (await p.$(sel)).boundingBox();
        await p.mouse.move(bb.x + 8, bb.y + 8); await until(p, () => document.querySelector('.tip') && !document.querySelector('.tip').hidden);
        const on = await p.evaluate((s) => { const t = document.querySelector('.tip'), e = document.querySelector(s), r = t && t.getBoundingClientRect(), cs = t && getComputedStyle(t);
            return { shown: !!t && !t.hidden, text: t && t.textContent, left: r && Math.round(r.left), raw: Element.prototype.hasAttribute.call(e, 'title') && e.outerHTML.includes('title='), read: e.title, color: cs && cs.color, bg: cs && cs.backgroundColor }; }, sel);
        await p.mouse.move(bb.x + 8, bb.y + 300); await until(p, () => document.querySelector('.tip').hidden);
        const off = await p.evaluate((s) => ({ hidden: document.querySelector('.tip').hidden, back: document.querySelector(s).outerHTML.includes('title=') }), sel);
        ok(on.shown && /^Bold/.test(on.text) && on.left >= bb.x + 8 + 14 && !on.raw && /^Bold/.test(on.read) && on.color !== on.bg && off.hidden && off.back,
            `Tooltip: the site's own, beside the cursor, and the title is back when the pointer leaves (${JSON.stringify({ on, off })})`);
        // From the keyboard: Tab onto a titled button shows its label under it; Escape puts it away; the mouse takes over when it moves.
        await p.evaluate(() => document.querySelector('#tb button[data-name="Claudementary"]').focus());
        await p.keyboard.press('Tab');
        const key = await p.evaluate((s) => { const t = document.querySelector('.tip'), r = t.getBoundingClientRect(), b = document.querySelector(s).getBoundingClientRect();
            return { focused: document.activeElement === document.querySelector(s), shown: !t.hidden, text: t.textContent, under: r.top >= b.bottom && r.top - b.bottom < 10, left: Math.round(r.left - b.left) }; }, sel);
        await p.keyboard.press('Escape');
        const esc = await p.evaluate(() => document.querySelector('.tip').hidden);
        await p.keyboard.press('Tab'); // the next button
        const next = await p.evaluate(() => { const t = document.querySelector('.tip'); return !t.hidden && t.textContent; });
        await p.mouse.move(bb.x + 8, bb.y + 8, { steps: 3 }); await until(p, () => document.querySelector('.tip') && !document.querySelector('.tip').hidden);
        const mouse = await p.evaluate(() => { const t = document.querySelector('.tip'); return !t.hidden && t.textContent; });
        ok(key.focused && key.shown && /^Bold/.test(key.text) && key.under && key.left === 0 && esc && /^Italic/.test(next) && /^Bold/.test(mouse),
            `Tooltip: from the keyboard, under what has focus; Escape hides it; the mouse takes over (${JSON.stringify({ key, esc, next, mouse })})`);
        await c.close();
    });

    // type.ime on the Graflect article: space opens the chooser and it stays open (a disabled editor used to
    // lose focus, which reset it at once); Enter takes the dictionary's spelling; a mouse click picks too.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1300, height: 900 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/blog/graflect/en/`, { waitUntil: 'load' });
        await p.waitForFunction(() => [...document.querySelectorAll('#tray-icons .tray-icon')].some((b) => /ime/.test(b.title)));
        await p.evaluate(() => [...document.querySelectorAll('#tray-icons .tray-icon')].find((b) => /ime/.test(b.title)).click());
        const ed = '#romaji-output-editor', shown = () => p.$eval('#ime-floater', (f) => getComputedStyle(f).display !== 'none');
        await p.click(ed); await p.keyboard.type('the'); await p.keyboard.press('Space'); await until(p, () => getComputedStyle(document.getElementById('ime-floater')).display !== 'none');
        const open = await shown();
        await p.keyboard.press('Enter'); await frame(p);
        const first = await p.$eval(ed, (e) => e.value);
        await p.keyboard.type('the'); await p.keyboard.press('Space');
        await p.click('#suggestions-dropdown .suggestion-item'); await frame(p);
        const second = await p.$eval(ed, (e) => e.value);
        await c.close();
        const glyphs = (s) => [...s].filter((ch) => ch >= '' && ch <= '').length;
        ok(open && glyphs(first) > 0 && first.endsWith(' ') && !/the/.test(second) && glyphs(second) === 2 * glyphs(first) && errs.length === 0,
            `type.ime: the chooser stays open; Enter and a click both write Graflect (${JSON.stringify({ open, first, second, errs })})`);
    });

    // The spelling test: one word at a time, glyphs as she types, answers kept across a reload, and the
    // download holds them (the models' answers are never on the page).
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 800 }, acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/spelltest.html`, { waitUntil: 'load' }); await p.waitForFunction(() => document.getElementById('word').textContent);
        const first = await p.textContent('#word');
        await p.fill('#slug', 'kæt/kát'); const glyphs = await p.textContent('#glyphs');
        await p.press('#slug', 'Enter'); const second = await p.textContent('#word');
        await p.reload({ waitUntil: 'load' }); await p.waitForFunction(() => document.getElementById('word').textContent);
        const count = await p.textContent('#count'), resumed = await p.textContent('#word');
        const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#download')]);
        const saved = JSON.parse(await fs.readFile(await dl.path(), 'utf8'));
        const words = (await p.$$eval('#list button', (b) => b.length));
        await c.close();
        ok(first && second && first !== second && /[-].* \/ .*[-]/.test(glyphs) && /1 answered/.test(count) && resumed === second && saved.answers[first] === 'kæt/kát' && words === 80 && !errs.length,
            `Spelling test: a word at a time, glyphs as she types, kept across a reload, downloadable (${JSON.stringify({ first, second, resumed, glyphs, count, saved: saved.answers, words, errs })})`);
    });

    // The sentence test: a line at a time, shown in its passage (Hebrew lines read right to left), glyphs
    // as she types, kept across a reload and downloadable; and the passages never write G-d out.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 800 }, acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/sentbench.html`, { waitUntil: 'load' }); await p.waitForFunction(() => document.getElementById('word').textContent);
        const first = await p.textContent('#word'), title = await p.textContent('#ptitle');
        await p.fill('#slug', 'enībxdī mē blēm mī'); const glyphs = await p.textContent('#glyphs');
        await p.press('#slug', 'Enter'); const second = await p.textContent('#word'), here = await p.textContent('#passage p.here');
        await p.click('#list button:nth-child(2)'); const hebrew = await p.$eval('#passage p [lang="he"]', (e) => getComputedStyle(e).direction);
        await p.reload({ waitUntil: 'load' }); await p.waitForFunction(() => document.getElementById('word').textContent);
        const count = await p.textContent('#count');
        const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#download')]);
        const saved = JSON.parse(await fs.readFile(await dl.path(), 'utf8'));
        const passages = JSON.parse(await fs.readFile(path.join(ROOT, 'tools/sentbench-passages.json'), 'utf8')).passages;
        const all = passages.flatMap((x) => x.lines).join('\n');
        // The Name is spelled only at run time (from G-d, and from escapes), never in this file.
        const written = all.match(new RegExp(`\\b${'G-d'.replace('-', 'o')}s?\\b`, 'g')) || [], name = all.normalize('NFD').replace(/[֑-ׇ]/g, '').match(/\u05D9\u05D4\u05D5\u05D4|(?<![א-ת])ו?[הבלמכ]?\u05D0\u05DC\u05D4(?:ים|ינו|י|יך|יכם)(?![א-ת])/g) || [];
        await c.close();
        ok(/Jane Eyre/.test(title) && first.startsWith('Anybody') && here === second && /[-]/.test(glyphs) && /1 answered/.test(count) && saved.answers['eyre:1'] === 'enībxdī mē blēm mī'
            && hebrew === 'rtl' && passages.length === 7 && !written.length && !name.length && !errs.length,
            `Sentence test: a line at a time in its passage, Hebrew right to left, kept and downloadable, G-d never written out (${JSON.stringify({ title, first: first.slice(0, 20), here: (here || '').slice(0, 20), count, saved: saved.answers, hebrew, written, name, errs })})`);
    });

    // The sentence test names letters Graflect doesn't have as she types (a plain a or o), word by word, and lets
    // the censored Name and Latin in ‹› pass.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 800 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/sentbench.html`, { waitUntil: 'load' }); await p.waitForFunction(() => document.getElementById('word').textContent);
        await p.fill('#slug', 'haz ov G-D ‹Adèle› hæz'); const stray = await p.textContent('#stray');
        await p.fill('#slug', 'hæz xv G-D’s ‹Adèle›'); const clean = await p.textContent('#stray');
        await c.close();
        ok(/a in “haz”/.test(stray) && /o in “ov”/.test(stray) && !/G-D|Adèle|hæz/.test(stray) && clean === '' && !errs.length,
            `Sentence test: letters Graflect doesn't have are named as she types (${JSON.stringify({ stray, clean, errs })})`);
    });

    // The flag tweaker: every flag, with how it's drawn; filters; a call on many flags at once, kept in this browser
    // and downloaded as the file the build reads (build/flag-tweaks.json).
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/flagtweak.html`, { waitUntil: 'load' }); await p.waitForFunction(() => document.querySelectorAll('#grid .tile').length > 300);
        const index = JSON.parse(await fs.readFile(path.join(ROOT, 'styles/flags/index.json'), 'utf8'));
        const tiles = await p.$$eval('#grid .tile', (t) => t.length);
        const show = (v) => p.evaluate((v) => { const s = document.getElementById('show'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
        await show('shaped'); const shaped = await p.$$eval('#grid .tile', (t) => t.map((e) => e.dataset.k).sort());
        await show(''); await p.fill('#find', 'us-c'); await p.click('.tile[data-k="us-ca"] input'); await p.click('.tile[data-k="us-co"] input');
        await p.click('.actions [data-how="two"]'); const mine = await p.textContent('.tile[data-k="us-ca"] .mine');
        const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#download')]);
        const saved = JSON.parse(await fs.readFile(await dl.path(), 'utf8')).flags;
        await c.close();
        ok(tiles === index.length && shaped.join() === 'cz-prague,eg-ayyubid,it-spqr,it-venice,np,tr-byzantine,us-oh' && mine === 'two colours' && saved['us-ca'].how === 'two' && saved['us-co'].how === 'two' && !errs.length,
            `Flag tweaker: every flag, filtered by how it's drawn; a call on two at once, downloaded for the build (${JSON.stringify({ tiles, index: index.length, shaped, mine, saved, errs })})`);
    });

    // The flag tweaker's editor: a flag's layers (numbered by the build, top first), its outline and its edge,
    // changed live and kept as her call; the build marks every flag's layers, outlines and edge for it.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/flagtweak.html`, { waitUntil: 'load' }); await p.waitForFunction(() => document.querySelectorAll('#grid .tile').length > 300);
        await p.fill('#find', 'dj'); await p.click('.tile[data-k="dj"] .edit'); await p.waitForSelector('#ed-flag svg');
        const rows = await p.$$eval('#ed-layers li', (l) => l.map((e) => e.dataset.l));
        const sw = () => p.$eval('#ed-flag [data-o]', (e) => +e.getAttribute('stroke-width'));
        const before = await sw(); await p.click('[data-step="ow"][data-by="-2"]'); const thinner = await sw();
        await p.evaluate(() => { const s = document.getElementById('ed-oc'); s.value = 'text'; s.dispatchEvent(new Event('change', { bubbles: true })); });
        const stroke = await p.$eval('#ed-flag [data-o]', (e) => e.getAttribute('stroke'));
        await p.click('#ed-layers li:first-child button[aria-label^="Hide"]');
        const hid = await p.$eval(`#ed-flag [data-l="${rows[0]}"]`, (e) => e.getAttribute('display'));
        await p.click('#ed-layers li:first-child button[aria-label^="Lower"]');
        const top = await p.$eval('#ed-layers li:first-child', (e) => e.dataset.l);
        await p.click('#ed-keep'); const mine = await p.textContent('.tile[data-k="dj"] .mine');
        const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#download')]);
        const saved = JSON.parse(await fs.readFile(await dl.path(), 'utf8')).flags.dj;
        await c.close();
        const files = (await fs.readdir(path.join(ROOT, 'styles/flags'))).filter((f) => f.endsWith('.svg'));
        const unmarked = [];
        for (const f of files) { const t = await fs.readFile(path.join(ROOT, 'styles/flags', f), 'utf8'); if (!/data-l="0"/.test(t) || (!/data-edge="[\d.]+"/.test(t) && f !== 'it-spqr.svg')) unmarked.push(f); }   // Rome's vexilloid has no edge
        ok(rows.length === 4 && rows[0] === '3' && thinner < before && Math.abs(thinner / before - 18 / 20) < 0.01 && stroke === 'var(--text-color)' && hid === 'none' && top === '2'
            && saved.outlineWidth === 18 && saved.outlineColour === 'text' && saved.layers.order.join() === '0,1,3,2' && saved.layers.hidden.join() === '3' && /layers/.test(mine)
            && !unmarked.length && !errs.length,
            `Flag tweaker editor: layers top first, hidden and moved, outline thinner and recoloured, kept and downloaded (${JSON.stringify({ rows, before, thinner, stroke, hid, top, mine, saved, unmarked: unmarked.slice(0, 5), errs })})`);
    });

    // Flags baked at build (build/emoji.mjs): each a picture in the theme's colours, coloured at build for every fixed
    // theme (build/flag-images.mjs), painted from a stencil in Funky's and Zikit's; no script and no flag drawing
    // fetched, the emoji kept for copying. And the flag font: a flag emoji typed in it is one flag (Regional
    // Indicators, or the black flag and tag letters), the width of a 4:3 flag, not two boxes.
    test(async () => {
        const { JSDOM } = await import('jsdom');
        const { emojifyDocument, setFlagImages } = await import(new URL('../build/emoji.mjs', import.meta.url));
        const map = JSON.parse(await fs.readFile(path.join(ROOT, 'styles/emoji/map.json'), 'utf8'));
        setFlagImages(map.flags);
        const tag = (k) => '\u{1F3F4}' + [...k.replace('-', '')].map((c) => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join('') + '\u{E007F}';
        const dom = new JSDOM('<!doctype html><p>🇺🇸 ' + tag('cz-prague') + ' 🇿🇿 ' + tag('us-id') + '</p>');
        emojifyDocument(dom.window.document, map);
        const baked = [...dom.window.document.querySelectorAll('.emoji-flag[data-baked] > .fl')].map((e) => e.parentElement.dataset.baked + ':' + e.className);
        const kept = dom.window.document.querySelector('p').textContent;
        const { default: sharp } = await import('sharp');
        const page = '/blog/the-glyphs-no-monochrome-emoji-font-dare-touch/en/';
        const themes = {};
        for (const theme of ['light', 'dark', 'bubblegum', 'win98', 'funky', 'zikit']) {
            const c = await browser.newContext({ viewport: { width: 1200, height: 900 } });
            await c.addInitScript((t) => { localStorage.setItem('pelmeniboiler-theme', t); localStorage.setItem('pelmeniboiler-mode', 'lcd'); }, theme);
            const p = await c.newPage(); const errs = [], fetched = []; p.on('pageerror', (e) => errs.push(e.message));
            p.on('request', (r) => { if (/\/scripts\/flags\.js|\/styles\/flags\//.test(r.url())) fetched.push(r.url()); });
            await p.goto(`${BASE}${page}`, { waitUntil: 'load' });
            await p.waitForFunction((t) => document.documentElement.classList.contains(`${t}-mode`), theme, { timeout: 10000 }).catch(() => {});
            await settled(p);
            const info = await p.evaluate(() => {
                const rgb = (v) => { const s = document.createElement('span'); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color.match(/[\d.]+/g).slice(0, 3).map(Number); s.remove(); return c; };
                const lum = (c) => c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((t, x, i) => t + x * [0.2126, 0.7152, 0.0722][i], 0);
                const text = rgb('var(--text-color)'), paper = rgb('var(--win-bg-color, var(--bg-color))');
                const [dark, light] = lum(text) <= lum(paper) ? [text, paper] : [paper, text];
                return { dark, light, flagDark: rgb('var(--flag-dark)'), n: document.querySelectorAll('.emoji-flag[data-baked] > .fl').length, rules: (document.querySelector('style[data-flags]')?.textContent.match(/\.fl-/g) || []).length };
            });
            // Plain rectangles, so nothing of the page shows through: every pixel is the theme's dark, its light, or between.
            const shots = [];
            for (const k of ['de', 'jp', 'ua', 'il', 'us-ny']) {
                const el = await p.$(`.emoji-flag[data-baked="${k}"] > .fl`); if (!el) continue;
                await el.scrollIntoViewIfNeeded(); const r = await el.boundingBox();
                shots.push(await p.screenshot({ clip: { x: r.x + 1, y: r.y + 1, width: r.width - 2, height: r.height - 2 } }));
            }
            let off = 0, nDark = 0, nLight = 0, all = 0;
            const A = info.dark, AB = info.light.map((v, j) => v - A[j]), L = AB.reduce((t, v) => t + v * v, 0) || 1;
            for (const png of shots) {
                const { data, info: im } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
                for (let i = 0; i < data.length; i += im.channels) {
                    const P = [data[i], data[i + 1], data[i + 2]], u = Math.max(0, Math.min(1, P.reduce((t, v, j) => t + (v - A[j]) * AB[j], 0) / L));
                    if (Math.hypot(...P.map((v, j) => v - (A[j] + u * AB[j]))) > 40) off++;
                    if (u < 0.15) nDark++; else if (u > 0.85) nLight++; all++;
                }
            }
            themes[theme] = { shots: shots.length, n: info.n, rules: info.rules, off: +(off / (all || 1)).toFixed(3), dark: +(nDark / (all || 1)).toFixed(2), light: +(nLight / (all || 1)).toFixed(2), flagDarkOk: info.flagDark.join() === info.dark.join(), fetched, errs };
            await c.close();
        }
        const widths = await (async () => {
            const c = await browser.newContext(); const p = await c.newPage(); await p.goto(`${BASE}/404.html`, { waitUntil: 'load' });
            const w = await p.evaluate(async (seqs) => {
                const f = new FontFace('PBFlags', 'url(/styles/fonts/Standard.woff2)'); await f.load(); document.fonts.add(f);
                return seqs.map((t) => { const s = document.createElement('span'); s.style.cssText = 'font:100px PBFlags;white-space:pre'; s.textContent = t; document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return +w.toFixed(1); });
            }, ['🇫🇷', tag('cz-prague'), '🇿🇿']);
            await c.close(); return w;
        })();
        // Every flag's picture for one theme together stays under a megabyte (Wendy's budget, the traced copies'
        // before: a page loads only the flags it shows).
        let flagBytes = 0; for (const t of ['light', 'stencil']) { let n = 0; for (const f of await fs.readdir(path.join(ROOT, 'img-flags', t))) n += (await fs.stat(path.join(ROOT, 'img-flags', t, f))).size; flagBytes = Math.max(flagBytes, n); }
        // The emoji viewer shows this machine's own drawing of each character: nothing baked into it.
        const viewer = await fs.readFile(path.join(ROOT, 'tools/emojiviewer.html'), 'utf8');
        const viewerBaked = /class="emoji[ "]/.test(viewer) || !/<body class="no-emoji"/.test(viewer);
        const good = Object.values(themes).every((t) => t.shots === 5 && t.n > 40 && t.rules > 40 && t.off < 0.01 && t.dark > 0.05 && t.light > 0.05 && t.flagDarkOk && !t.fetched.length && !t.errs.length);
        ok(good && flagBytes < 1e6 && !viewerBaked && baked.join() === 'us:fl fl-us,cz-prague:fl fl-cz-prague,us-id:fl fl-us-id' && kept.includes('🇺🇸') && Math.abs(widths[0] - 114.7) < 1 && Math.abs(widths[1] - 114.7) < 1 && widths[2] > 100 && widths[2] < 110,
            `Flags baked into pages are pictures in the theme's two colours, every theme, with no script; every flag's picture for a theme under 1 MB all together; the flag font makes each flag emoji one flag (${JSON.stringify({ baked, themes, widths, viewerBaked, flagKB: Math.round(flagBytes / 1e3) })})`);
    }, { slow: true });

    // CLAUDE: the Claude sun wearing a face. 🌞 ZWJ a face (and ✻ ZWJ ☺, her own) is one glyph, the sun's width; the
    // emoji viewer shows every face and costume it has, and each as a cat (🐈), and the ^ω^ cat.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/emojiviewer.html`, { waitUntil: 'load' });
        await p.waitForFunction(() => !document.querySelector('[aria-busy]'), null, { timeout: 20000 }).catch(() => {});
        const r = await p.evaluate(async () => {
            const f = new FontFace('CLT', 'url(/styles/fonts/CLAUDE.woff2)'); await f.load(); document.fonts.add(f);
            const w = (t) => { const s = document.createElement('span'); s.style.cssText = 'font:100px CLT;white-space:pre'; s.textContent = t; document.body.append(s); const x = s.getBoundingClientRect().width; s.remove(); return Math.round(x); };
            const J = await (await fetch('/styles/fonts/CLAUDE.json')).json(), faces = J.faces, costumes = Object.keys(J.costumes || {}).length;
            const looks = faces.length + 2 + costumes, cats = J.cat ? 1 + looks - faces.filter((cp) => cp >= 0x1F638 && cp <= 0x1F640).length : 0;
            const block = [...document.querySelectorAll('.unicode-block')].find((b) => b.querySelector('h2').textContent === 'CLAUDE');
            return { sun: w('\u{1F31E}‍☀'), cry: w('\u{1F31E}‍\u{1F62D}'), think: w('\u{1F31E}‍\u{1F914}'), hers: w('✻‍☺'), apart: w('\u{1F31E}\u{1F62D}'), faces: faces.length, costumes, want: looks + cats, shown: block ? block.querySelectorAll('.symbol-item').length : 0 };
        });
        await c.close();
        ok(r.faces >= 70 && r.cry === r.sun && r.think === r.sun && r.hers === r.sun && r.apart > r.sun * 1.5 && r.costumes >= 7 && r.shown === r.want && errs.length === 0,
            `CLAUDE: the sun wearing a face is one glyph (🌞 ZWJ face, ✻ ZWJ ☺); the emoji viewer shows each, costumes and cats too (${JSON.stringify({ ...r, errs })})`);
    });

    // ShZh: Ш ZWJ Ж set in .shzh is the mark, one glyph's width, in left-to-right and right-to-left text; bold unless
    // set otherwise (version 8's mark), the drawing as drawn at normal weight; without the ZWJ it's two letters.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 600 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/`, { waitUntil: 'load' });
        const r = await p.evaluate(async () => {
            const w = async (t, dir = 'ltr', weight = 'bold') => {
                const d = document.createElement('div'); d.dir = dir; d.style.cssText = 'font-size:100px;white-space:pre';
                const s = document.createElement('span'); s.className = 'shzh'; s.style.fontWeight = weight; s.textContent = t; d.append(s); document.body.append(d);
                await document.fonts.load(`${weight} 100px ShZh`, t); const x = s.getBoundingClientRect().width; d.remove(); return Math.round(x);
            };
            return { mark: await w('Ш‍Ж'), rtl: await w('Ш‍Ж', 'rtl'), drawn: await w('Ш‍Ж', 'ltr', 'normal'), zhe: await w('Ж'), apart: await w('ШЖ'),
                bold: getComputedStyle(Object.assign(document.body.appendChild(document.createElement('span')), { className: 'shzh' })).fontWeight };
        });
        await c.close();
        ok(r.mark === 86 && r.rtl === 86 && r.drawn === 84 && r.zhe === 86 && r.apart > 140 && r.bold === '700' && errs.length === 0,
            `ShZh: Ш ZWJ Ж in .shzh is the mark, one glyph, in LTR and RTL text, bold unless set otherwise (${JSON.stringify({ ...r, errs })})`);
    });

    // The ACANTHUS post: its shapes are drawn, bright on dark in both kinds of theme; its demo fills what is drawn, cuts a hole
    // where a shape lies in another, and saves it; and nothing in it is in the zine, which can't run it.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1180, height: 900 }, serviceWorkers: 'block' });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('response', (q) => { if (q.status() >= 400) errs.push(q.url()); });
        await p.goto(`${BASE}/blog/acanthus/en/`, { waitUntil: 'load' });
        const r = await p.evaluate(async () => {
            const all = [...document.querySelectorAll('.scroll-shape')], files = [];
            for (const e of all) for (const v of ['--ink', '--ink-edge']) files.push((await fetch(getComputedStyle(e).getPropertyValue(v).slice(4, -1).replace(/["']/g, ''))).ok);
            const root = document.documentElement, box = document.querySelector('.scroll-draw'), tone = () => { const l = (v) => { const i = document.createElement('i'); i.style.color = `var(${v})`; box.append(i); const n = getComputedStyle(i).color.match(/\d+/g).reduce((a, b) => a + +b, 0); i.remove(); return n; }; return l('--light') > l('--dark'); };
            const was = root.classList.contains('dark-mode'), bright = [false, true].map((d) => { root.classList.toggle('dark-mode', d); return tone(); }); root.classList.toggle('dark-mode', was);
            box.scrollIntoView({ block: 'center' });
            return { shapes: all.length, sized: all.every((e) => e.offsetWidth > 60 && e.offsetHeight > 60), files: files.length && files.every(Boolean), bright, notes: /note for Claude/.test(root.outerHTML) };
        });
        const forms = () => p.waitForFunction(() => { const d = document.querySelector('.scroll-draw'); return !d.hasAttribute('aria-busy') && d.querySelectorAll('[data-is="scroll"] path').length > 20; }, null, { timeout: 30000 });
        await forms();
        const b = await p.locator('.scroll-draw [data-is="sheet"]').boundingBox(), tap = (x, y) => p.mouse.click(b.x + b.width * x, b.y + b.height * y);
        const four = async (l, t, rr, bb) => { for (const [x, y] of [[l, t], [rr, t], [rr, bb], [l, bb], [l, t]]) await tap(x, y); };
        await four(0.1, 0.1, 0.9, 0.9); await forms(); await four(0.4, 0.4, 0.6, 0.6); await p.waitForTimeout(100); await forms();
        r.edges = await p.locator('.scroll-draw .edges path').count();
        await p.click('.scroll-draw [data-is="panel"]');
        r.saved = {};
        for (const kind of ['svg', 'dxf', 'stl']) {
            const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click(`.scroll-draw [data-is="${kind}"]`)]);
            r.saved[d.suggestedFilename()] = (await fs.stat(await d.path())).size;
            if (kind === 'svg') r.svg = (await fs.readFile(await d.path(), 'utf8')).slice(0, 400).includes('<svg');
            await p.waitForFunction(() => !document.querySelector('.scroll-draw [data-is="svg"]').disabled);
        }
        await p.setInputFiles('.scroll-draw [data-is="file"]', { name: 'plate.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="40mm" viewBox="0 0 80 40"><path d="M0 0H80V40H0Z"/></svg>') });
        await p.waitForFunction(() => document.querySelector('.scroll-draw [data-is="wide"]').value === '80', null, { timeout: 20000 }).catch(() => {});
        r.wide = await p.inputValue('.scroll-draw [data-is="wide"]');
        r.zine = /scroll-draw/.test(await (await p.request.get(`${BASE}/zine/en/`)).text());
        await c.close();
        ok(r.shapes === 7 && r.sized && r.files && r.bright.every(Boolean) && !r.notes && r.edges === 2 && r.svg && Object.keys(r.saved).join() === 'scroll.svg,scroll.dxf,scroll.stl' && Object.values(r.saved).every((n) => n > 5000) && r.wide === '80' && !r.zine && errs.length === 0,
            `ACANTHUS post: shapes and logo drawn; the demo fills a shape with a hole, saves SVG, DXF and STL, and reads an SVG at its size (${JSON.stringify({ ...r, errs })})`);
    }, { slow: true });

    // The versions' logos (build/version-logos.py): Ш ZWJ Ж ZWJ 1 … 8 in .shzh is version N's logo, one glyph, narrower
    // than Ш, Ж and the digit set apart; the history post sets them before each version's heading and over its pie.
    // They're in the whole font, which that post alone takes: other pages get the mark, a kilobyte or so.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 600 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/blog/this-blog-used-to-look-different.html`, { waitUntil: 'load' });
        const r = await p.evaluate(async () => {
            const w = async (t) => {
                const s = document.createElement('span'); s.className = 'shzh tl-logo'; s.style.cssText = 'font-size:100px;white-space:pre'; s.textContent = t; document.body.append(s);
                await document.fonts.load('bold 100px "ShZh Versions"', t); const x = s.getBoundingClientRect().width; s.remove(); return Math.round(x);
            };
            const letters = await w('ШЖ'), logos = [];
            for (let n = 1; n <= 8; n++) logos.push({ n, lig: await w(`Ш‍Ж‍${n}`), apart: letters + await w(String(n)) });
            const want = (n) => `Ш‍Ж‍${n}`;
            const five = document.querySelector('h2#v5 > .shzh.tl-logo'), theme = document.documentElement.classList, was = theme.contains('dark-mode');
            const look = (dark) => { theme.toggle('dark-mode', dark); return getComputedStyle(five).fontFeatureSettings; }, light = [look(false), look(true)]; theme.toggle('dark-mode', was);
            return { light, logos, heads: [...document.querySelectorAll('h2[id^="v"] > .shzh.tl-logo')].map((e, i) => e.textContent === want(i + 1)).filter(Boolean).length,
                pies: [...document.querySelectorAll('svg text.tl-n.shzh')].map((e, i) => e.textContent === want(i + 1)).filter(Boolean).length };
        });
        const got = []; p.on('response', (q) => { if (/ShZh/.test(q.url())) got.push(new URL(q.url()).pathname.split('/').pop()); });
        await p.goto(`${BASE}/blog/garaflect.html`, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); r.elsewhere = got;
        r.mini = (await fs.stat(new URL('../_site/styles/fonts/ShZh-Mini-Bold.woff2', import.meta.url))).size;
        await c.close();
        ok(r.logos.every((l) => l.lig > 50 && l.lig < l.apart - 40) && new Set(r.logos.map((l) => l.lig)).size >= 6 && r.heads === 8 && r.pies === 8 && r.light[0] === "normal" && /ss01/.test(r.light[1]) && r.elsewhere.join() === 'ShZh-Mini-Bold.woff2' && r.mini < 3000 && errs.length === 0,
            `ShZh: Ш ZWJ Ж ZWJ 1…8 is each version's logo, one glyph, before its heading and over its pie (${JSON.stringify({ ...r, errs })})`);
    });

    // The sentence test's letter keys: 7×7 as on maycxc.github.io/type.html; a tap puts in the letter's
    // SLUG at the cursor, with · where two letters would read as one (d then h is d·h, not dh); ⌫ deletes.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1000, height: 900 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/tools/sentbench.html`, { waitUntil: 'load' }); await p.waitForFunction(() => document.querySelectorAll('#keys button').length > 49);
        const cells = await p.$$eval('#keys button', (b) => [b.length, b.filter((x) => x.getAttribute('aria-label')).length]);
        await p.fill('#slug', '');
        await p.click('#keys button[aria-label="d"]'); await p.click('#keys button[aria-label="h"]'); await p.click('#keys button[aria-label="ä"]');
        const typed = await p.inputValue('#slug'), glyphs = (await p.textContent('#glyphs')).length, focused = await p.evaluate(() => document.activeElement.id);
        await p.click('#keys button[title="delete"]'); const deleted = await p.inputValue('#slug');
        await c.close();
        ok(cells[0] === 52 && cells[1] === 47 && typed === 'd·hä' && glyphs === 3 && deleted === 'd·h' && focused === 'slug' && !errs.length,
            `Sentence test: the 7×7 letter keys type SLUG at the cursor, with · where letters would merge (${JSON.stringify({ cells, typed, glyphs, deleted, focused, errs })})`);
    });

    // The theme's cursors, not the browser's: no page's own styles say cursor: pointer (or default, move…)
    // unless it's the fallback inside var(--cur-…). On the CT125 manual, a button gets the theme's hand.
    test(async () => {
        const plain = [];
        const walk = async (dir) => {
            for (const e of await fs.readdir(dir, { withFileTypes: true })) {
                const f = path.join(dir, e.name);
                if (e.isDirectory()) { if (!['node_modules', 'data', 'logo', 'fonts'].includes(e.name)) await walk(f); continue; }
                if (!/\.(html|css)$/.test(e.name)) continue;
                const s = (await fs.readFile(f, 'utf8')).replace(/var\(--cur-[\w-]+,\s*[\w-]+\)/g, '').replace(/--cur-[\w-]+:[^;]*;/g, '');
                for (const m of s.matchAll(/cursor:\s*(default|context-menu|help|pointer|progress|wait|cell|crosshair|text|vertical-text|alias|copy|move|no-drop|not-allowed|grab|grabbing|all-scroll|col-resize|row-resize|[ns]?[ew]?-resize|nesw-resize|nwse-resize|zoom-in|zoom-out)(?![\w-])/g)) plain.push(`${path.relative(ROOT, f)}: ${m[0]}`);
            }
        };
        await walk(ROOT);
        const c = await browser.newContext({ viewport: { width: 1000, height: 800 } });
        const p = await c.newPage();
        await p.goto(`${BASE}/ct125/`, { waitUntil: 'load' }); await p.waitForFunction(() => document.querySelector('button'));
        const btn = await p.$eval('button', (b) => getComputedStyle(b).cursor.slice(0, 4));
        // The browser's drag shows the system's cursors (Wendy's red no-entry sign): a picture or link held and
        // moved starts none; inside an editor, text still drags.
        await p.waitForFunction(() => window.pelmeniDialog);
        const drag = await p.evaluate(() => {
            const starts = (el) => { const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true }); el.dispatchEvent(ev); return !ev.defaultPrevented; };
            const ed = document.body.appendChild(Object.assign(document.createElement('div'), { contentEditable: 'true', textContent: 'draft' }));
            const r = { link: starts(document.querySelector('img, a[href]') || document.body), editor: starts(ed.firstChild.parentElement) };
            ed.remove(); return r;
        });
        await c.close();
        ok(!plain.length && btn === 'url(' && !drag.link && drag.editor, `Cursors: every page uses the theme's, CT125's buttons get its hand, and the system's drag starts only in an editor (${JSON.stringify({ plain: plain.slice(0, 8), btn, drag })})`);
    });

    // The whole family, in the theme: every cursor CSS names has its picture, and each says what a click
    // does where the site does it: the chain in an article's bar copies, a window's bar is dragged with the
    // open hand (the closed one while held), a disabled button can't be used, a busy page shows the hourglass.
    test(async () => {
        const NAMES = ['default', 'context-menu', 'help', 'pointer', 'progress', 'wait', 'cell', 'crosshair', 'text', 'vertical-text', 'alias', 'copy',
            'move', 'no-drop', 'not-allowed', 'grab', 'grabbing', 'all-scroll', 'col-resize', 'row-resize', 'n-resize', 'e-resize', 's-resize', 'w-resize',
            'ne-resize', 'nw-resize', 'se-resize', 'sw-resize', 'ew-resize', 'ns-resize', 'nesw-resize', 'nwse-resize', 'zoom-in', 'zoom-out'];
        const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
        const p = await c.newPage();
        const kind = (v) => (/^url\(/.test(v) ? v.replace(/^url\([\s\S]*\)\s*[\d.]+\s+[\d.]+,\s*/, '') : `bare ${v}`);
        await p.goto(`${BASE}/`, { waitUntil: 'load' }); await settled(p);
        const set = await p.evaluate((names) => names.filter((n) => !/^url\(/.test(getComputedStyle(document.documentElement).getPropertyValue(`--cur-${n}`).trim())), NAMES);
        const bar = await p.$eval('#blog-window > .title-bar', (b) => getComputedStyle(b).cursor);
        const box = await p.$eval('#blog-window > .title-bar', (b) => { const r = b.getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; });
        await p.mouse.move(box.x, box.y); await p.mouse.down();
        const held = await p.$eval('#blog-window > .title-bar', (b) => getComputedStyle(b).cursor);
        await p.mouse.up();
        const busy = await p.evaluate(() => { const b = document.createElement('button'); document.body.append(b); b.disabled = true; const off = getComputedStyle(b).cursor;
            document.documentElement.setAttribute('aria-busy', 'true'); const prog = getComputedStyle(b).cursor; document.documentElement.removeAttribute('aria-busy');
            document.documentElement.classList.add('pb-wait'); const wait = getComputedStyle(document.body).cursor; document.documentElement.classList.remove('pb-wait'); b.remove();
            return { off, prog, wait }; });
        await p.goto(`${BASE}/blog/this-blog-used-to-look-different.html`, { waitUntil: 'load' });
        await p.waitForSelector('.share-titlebar-btn');
        const chain = await p.$eval('.share-titlebar-btn', (b) => getComputedStyle(b).cursor);
        await c.close();
        const got = { set, bar: kind(bar), held: kind(held), off: kind(busy.off), prog: kind(busy.prog), wait: kind(busy.wait), chain: kind(chain) };
        ok(!set.length && got.bar === 'grab' && got.held === 'grabbing' && got.off === 'not-allowed' && got.prog === 'progress' && got.wait === 'wait' && got.chain === 'copy',
            `Cursors: all ${NAMES.length} drawn in the theme; the bar grabs, the chain copies, disabled is not-allowed, busy is the hourglass (${JSON.stringify(got)})`);
    });

    // No fades, no motion: no stylesheet or page declares a transition or an animation (but none).
    // The keys do what settings does: T's favicon is the one a fresh load of that theme draws; L reaches
    // every language a post is in; and the 404 window holds still once e-ink is switched on.
    test(async () => {
        const moving = [];
        const walk = async (dir) => {
            for (const e of await fs.readdir(dir, { withFileTypes: true })) {
                const f = path.join(dir, e.name);
                if (e.isDirectory()) { if (!['node_modules', 'data', 'logo', 'fonts'].includes(e.name)) await walk(f); continue; }
                if (!/\.(html|css)$/.test(e.name) || path.relative(ROOT, f) === 'tools/definitionviewer.html') continue;
                const s = await fs.readFile(f, 'utf8');
                for (const m of s.matchAll(/(?:transition|animation)(?:-duration)?\s*:\s*([^;}"']+)/g)) if (!/^\s*(none|0s?)\b/.test(m[1]) && !/0\.001ms/.test(m[1])) moving.push(`${path.relative(ROOT, f)}: ${m[0].slice(0, 60)}`);
            }
        };
        await walk(ROOT);
        const c = await colour(await browser.newContext({ viewport: { width: 1200, height: 900 } }));
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/index.html`, { waitUntil: 'load' }); await settled(p);
        const fav = () => p.evaluate(() => document.getElementById('dynamic-favicon')?.href);
        let theme = '';
        for (let i = 0; i < 8 && theme !== 'techelet'; i++) { await p.keyboard.press('t'); await frame(p); theme = await p.evaluate(() => localStorage.getItem('pelmeniboiler-theme')); }
        await settled(p); const byKey = await fav();
        const q = await c.newPage(); await q.goto(`${BASE}/index.html`, { waitUntil: 'load' }); await settled(q);
        const fresh = await q.evaluate(() => document.getElementById('dynamic-favicon')?.href); await q.close();
        await p.goto(`${BASE}/blog/this-blog-might-support-your-e-reader/en/`, { waitUntil: 'load' }); await settled(p);
        await p.keyboard.press('l'); await p.waitForURL(/\/gt\/$/, { timeout: 5000 }).catch(() => {});
        const lang = new URL(p.url()).pathname;
        await p.goto(`${BASE}/404.html`, { waitUntil: 'load' }); await settled(p);
        const box = async () => p.$eval('.window', (w) => { const r = w.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
        await p.evaluate(() => { document.documentElement.classList.add('eink-mode'); document.dispatchEvent(new CustomEvent('einkmodechange', { detail: { isEink: true } })); });
        const at = await box(), r = await p.$eval('.window', (w) => w.getBoundingClientRect().toJSON());
        for (let i = 0; i < 6; i++) await p.mouse.move(r.left + r.width / 2 + i * 10, r.top + r.height / 2);
        await p.waitForTimeout(300); const after = await box();
        await c.close();
        ok(!moving.length && theme === 'techelet' && byKey === fresh && /\/gt\/$/.test(lang) && at.join() === after.join() && !errs.length,
            `No fades; the keys match settings: T's favicon, L to every language, the 404 still in e-ink (${JSON.stringify({ moving: moving.slice(0, 8), theme, favicon: byKey === fresh, lang, at, after, errs })})`);
    });

    // The daylight figure's leaders, every day of a year: none runs into the earth or along its rim,
    // and none crosses another, so each dot plainly belongs to its box. And the ⌂← home link is the
    // same (heading) size on every article as on Graflect's.
    test(async () => {
        const vm = await import('node:vm');
        const m = { exports: {} }; vm.runInNewContext(await fs.readFile(path.join(ROOT, 'scripts/blog/demos/daylight.js'), 'utf8'), { module: m, Intl, Date, Math });
        const cx = 175, cy = 235, R = 150, problems = [];
        const near = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + t * dx - cx, a[1] + t * dy - cy); };
        const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        for (let d = 0; d < 366; d++) {
            const day = new Date(Date.UTC(2027, 0, 1 + d, 12));
            const leads = [...m.exports.daylightFigure(day).matchAll(/<polyline class="zh-thin" points="([^"]+)"/g)].map((x) => x[1].split(' ').map((q) => q.split(',').map(Number)));
            leads.forEach((L, i) => {
                for (let k = 2; k < L.length; k++) if (near(L[k - 1], L[k]) < R + 4) problems.push(`${day.toISOString().slice(0, 10)}: leader ${i} on the earth`);
                for (let j = i + 1; j < leads.length; j++) for (let a = 1; a < L.length; a++) for (let b = 1; b < leads[j].length; b++) {
                    const [p, q, r, s] = [L[a - 1], L[a], leads[j][b - 1], leads[j][b]];
                    if (o(p, q, r) * o(p, q, s) < 0 && o(r, s, p) * o(r, s, q) < 0) problems.push(`${day.toISOString().slice(0, 10)}: leaders ${i} and ${j} cross`);
                }
            });
        }
        const c = await browser.newContext({ viewport: { width: 1200, height: 900 } }); const p = await c.newPage(); const sizes = {};
        for (const u of ['/blog/graflect/en/', '/blog/your-service-manual-should-be-an-app/en/', '/blog/you-should-sometimes-tell-time-using-proportional-hours/en/', '/blog/this-blog-now-supports-your-language/en/']) {
            await p.goto(`${BASE}${u}`, { waitUntil: 'load' });
            sizes[u] = await p.$eval('a[data-key="gt_nav_h2_home"]', (a) => getComputedStyle(a).fontSize + (a.parentElement.tagName === 'H2' ? ' h2' : ''));
        }
        await c.close();
        ok(!problems.length && new Set(Object.values(sizes)).size === 1 && /h2$/.test(Object.values(sizes)[0]),
            `Daylight leaders never touch the earth or cross, all year; ⌂← is one size everywhere (${JSON.stringify({ problems: problems.slice(0, 6), sizes })})`);
    });

    // Flags in the theme's two colours (build/flags.mjs, build/flag-images.mjs): a flag emoji anywhere becomes a
    // picture in them (scripts/emoji.js), and --flag-dark is whichever of the theme's text and background is darker
    // (the text in a light theme, the background in a dark one). The emoji viewer types every flag in the flag
    // font, Standard, as it is before anything the build does.
    test(async () => {
        const res = {};
        for (const theme of ['light', 'dark']) {
            const c = await browser.newContext({ viewport: { width: 1000, height: 800 } });
            await c.addInitScript((t) => { localStorage.setItem('pelmeniboiler-theme', t); localStorage.setItem('pelmeniboiler-mode', 'lcd'); }, theme);
            const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
            await p.goto(`${BASE}/tools/emojiviewer.html`, { waitUntil: 'load' });
            await p.waitForFunction(() => document.getElementById('symbol-container').style.visibility === '' && document.querySelector('.glyph[data-flag]'), null, { timeout: 20000 });
            const viewer = await p.evaluate(() => {
                const gs = [...document.querySelectorAll('.glyph[data-flag]')];
                // Standard where its ink is the darker colour (a light theme), Standard Dark where it's the lighter (a dark one).
                const want = document.documentElement.classList.contains('dark-mode') ? /^["']?Standard Dark["']?$/ : /^["']?Standard["']?$/;
                return { flags: gs.length, drawn: gs.filter((g) => want.test(getComputedStyle(g).fontFamily) && g.textContent.length >= 4).length,
                    font: document.fonts.check(want.source.includes('Dark') ? '40px "Standard Dark"' : '40px Standard', '\u{1F1EB}\u{1F1F7}'), pictures: document.querySelectorAll('#symbol-container .emoji-flag, #symbol-container .fl').length, pbFlags: !!window.pbFlags };
            });
            await p.goto(`${BASE}/index.html`, { waitUntil: 'load' }); await p.waitForFunction(() => window.pbEmoji);
            // A country (two letters), a nation of the UK and a US state (tag sequences: the state's file loads too).
            await p.evaluate(() => { const q = document.createElement('p'); q.id = 'flag-test'; q.textContent = 'Israel 🇮🇱, Japan 🇯🇵, Scotland \u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} California \u{1F3F4}\u{E0075}\u{E0073}\u{E0063}\u{E0061}\u{E007F} and the Gadsden flag \u{1F3F4}\u{E0075}\u{E0073}\u{E0067}\u{E0061}\u{E0064}\u{E007F}'; document.querySelector('.window .content').append(q); });
            await p.waitForFunction(() => document.querySelectorAll('#flag-test .emoji-flag > .fl').length === 5, null, { timeout: 15000 }).catch(() => {});
            await settled(p);
            const page = await p.evaluate(() => {
                const cs = getComputedStyle(document.documentElement), q = document.getElementById('flag-test');
                const rgb = (v) => { const s = document.createElement('span'); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
                const ratio = [...q.querySelectorAll('.emoji-flag > .fl')].map((s) => +(s.getBoundingClientRect().width / s.getBoundingClientRect().height).toFixed(2));
                // Each with its pictures named (a rule added for a flag that turned up later), its picture this theme's.
                const pic = [...q.querySelectorAll('.emoji-flag > .fl')].every((s) => { const b = getComputedStyle(s).backgroundImage; return /\/img-flags\/(light|dark)\//.test(b) && b.includes(document.documentElement.classList.contains('dark-mode') ? '/dark/' : '/light/'); });
                return { inText: q.querySelectorAll('.emoji-flag > .fl').length, ratio, pic, noScript: !window.pbFlags, copy: q.textContent.includes('🇮🇱') && q.textContent.includes('\u{E0063}\u{E0061}'), dark: rgb('var(--flag-dark)'), text: rgb('var(--text-color)'), bg: rgb('var(--win-bg-color)') };
            });
            res[theme] = { ...viewer, ...page, errs }; await c.close();
        }
        // Every flag copies as an emoji: its key two letters, or two letters, a dash and more (tag letters).
        const badKeys = JSON.parse(await fs.readFile(path.join(ROOT, 'styles/flags/index.json'), 'utf8')).filter((k) => !/^[a-z]{2}(-[a-z0-9]+)?$/.test(k));
        // Wendy's picks: these read best in two colours, these hatched.
        const F = Object.fromEntries(await Promise.all('us za gb br lr my pn es cd cc us-nen bb ba by bf do ax'.split(' ').map(async (k) => [k, await fs.readFile(path.join(ROOT, `styles/flags/${k}.svg`), 'utf8')])));
        // (Her later calls in the flag tweaker win: a flag she has since called otherwise isn't held to the old pick.)
        let called = {}; try { called = JSON.parse(await fs.readFile(path.join(ROOT, 'styles/flags/tweaks.json'), 'utf8')).flags || {}; } catch { /* none */ }
        const mine = (x) => called[x] && called[x].how;
        const two = 'us za gb br lr my pn es cd cc us-nen'.split(' ').filter((x) => !mine(x) && F[x].includes('<pattern'));
        const hatched = 'bb ba by bf do ax'.split(' ').filter((x) => !mine(x) && !F[x].includes('<pattern'));
        // And these outlined instead of hatched: no pattern, a band of light round the dark.
        for (const k of 'kw dj us-co'.split(' ')) F[k] = await fs.readFile(path.join(ROOT, `styles/flags/${k}.svg`), 'utf8');
        const outlined = 'kw dj us-co'.split(' ').filter((x) => F[x].includes('<pattern') || !/stroke="var\(--flag-light\)"[^>]*paint-order="stroke"/.test(F[x]));
        // Square flags stay square; a canton keeps its shape (the stripes beside it give instead).
        const head = async (k) => (await fs.readFile(path.join(ROOT, `styles/flags/${k}.svg`), 'utf8')).slice(0, 120);
        const shape = { ch: (await head('ch')).includes('viewBox="0 0 480 480"'), 'us-ri': (await head('us-ri')).includes('viewBox="0 0 480 480"'), us: (await head('us')).includes('viewBox="0 0 640 480"'),
            gaWindows: ((await fs.readFile(path.join(ROOT, 'styles/flags/us-tx.svg'), 'utf8')).match(/<svg x=/g) || []).length };
        res.picks = { wrongTwo: two, wrongHatched: hatched, wrongOutlined: outlined, shape, badKeys };
        const L = res.light, D = res.dark;
        ok(L.flags > 300 && L.drawn === L.flags && D.drawn === D.flags && L.font && D.font && !L.pictures && !L.pbFlags && L.pic && D.pic && L.noScript && L.inText === 5 && D.inText === 5 && L.ratio.length === 5 && !badKeys.length && L.ratio.every((r) => r === 1.33) && L.copy && D.copy && L.dark === L.text && D.dark === D.bg && ![...L.errs, ...D.errs].length && !two.length && !hatched.length && !outlined.length && shape.ch && shape['us-ri'] && shape.us && shape.gaWindows > 1,
            `Flags in the theme's two colours: flag emoji anywhere as pictures, dark and light swapped by theme, hatching only where it reads; the viewer's flags in Standard, in a dark theme Standard Dark (${JSON.stringify(res)})`);
    });

    // Shift steps back, as Shift+W does: Shift+T to the previous theme, Shift+L to the previous language.
    test(async () => {
        const c = await colour(await browser.newContext({ viewport: { width: 1200, height: 900 } }));
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/index.html`, { waitUntil: 'load' }); await settled(p);
        const theme = () => p.evaluate(() => localStorage.getItem('pelmeniboiler-theme') || 'light');
        const t0 = await theme(); await p.keyboard.press('t'); await until(p, (was) => (localStorage.getItem('pelmeniboiler-theme') || 'light') !== was, t0); const t1 = await theme();
        await p.keyboard.press('Shift+T'); await until(p, (was) => (localStorage.getItem('pelmeniboiler-theme') || 'light') !== was, t1); const t2 = await theme();
        await p.keyboard.press('Shift+T'); await until(p, (was) => (localStorage.getItem('pelmeniboiler-theme') || 'light') !== was, t2); const t3 = await theme();
        const langs = await p.$$eval('#language-select-custom .custom-dropdown-item', (i) => i.map((x) => x.dataset.value));
        const lang = () => p.evaluate(() => document.documentElement.lang);
        await p.keyboard.press('Shift+L'); await p.waitForFunction((l) => document.documentElement.lang === l, langs.at(-1), { timeout: 5000 }).catch(() => {});
        const back = await lang();
        await p.keyboard.press('l'); await p.waitForFunction((l) => document.documentElement.lang === l, langs[0], { timeout: 5000 }).catch(() => {});
        const fwd = await lang();
        await c.close();
        ok(t1 !== t0 && t2 === t0 && t3 !== t0 && t3 !== t1 && back === langs.at(-1) && fwd === langs[0] && !errs.length,
            `Shift steps back: Shift+T the previous theme, Shift+L the previous language (${JSON.stringify({ t0, t1, t2, t3, back, fwd, errs })})`);
    });

    // The theme, never the browser: no page calls alert(), confirm() or prompt(), or scrolls smoothly; the
    // theme's dialog answers as confirm() did; a select is drawn as the theme's dropdown and still changes;
    // a date input opens the site's calendar. (The definition viewer is exempt: it relies on its colours.)
    test(async () => {
        const LEGACY = new Set(['tools/definitionviewer.html', 'scripts/native.js']);   // (the definition viewer is exempt: its colours are its point; native.js names what it replaces)
        const found = [];
        const walk = async (dir) => {
            for (const e of await fs.readdir(dir, { withFileTypes: true })) {
                const f = path.join(dir, e.name);
                if (e.isDirectory()) { if (!['node_modules', 'data', 'logo', 'fonts'].includes(e.name)) await walk(f); continue; }
                if (!/\.(html|js)$/.test(e.name) || LEGACY.has(path.relative(ROOT, f))) continue;
                const s = await fs.readFile(f, 'utf8');
                for (const m of s.matchAll(/(?<![.\w$])(?:window\.)?(alert|confirm|prompt)\s*\(|behavior:\s*['"]smooth|scroll-behavior:\s*smooth/g)) found.push(`${path.relative(ROOT, f)}: ${m[0]}`);
            }
        };
        await walk(ROOT);
        const c = await browser.newContext({ viewport: { width: 1000, height: 800 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        let native = 0; p.on('dialog', (d) => { native++; d.dismiss(); });
        await p.goto(`${BASE}/tools/sofrut.html`, { waitUntil: 'load' }); await p.waitForFunction(() => window.pelmeniDialog && document.querySelector('.pel-select'));
        const asked = p.evaluate(() => pelmeniDialog.confirm('Sure?'));
        await p.waitForSelector('.pel-dialog'); const look = await p.$eval('.pel-dialog', (d) => [getComputedStyle(d).borderTopStyle, d.querySelector('p').textContent]);
        await p.click('.pel-dialog .pel-buttons button:first-child'); const no = await asked;
        const shown = await p.$$eval('select', (s) => s.filter((x) => x.offsetParent).length);
        await p.click('#eink + .pel-select .custom-dropdown-toggle');
        const items = await p.$$eval('#eink + .pel-select .custom-dropdown-item', (i) => i.map((x) => x.textContent));
        const want = await p.$eval('#eink', (s) => [...s.options].findIndex((o, i) => i !== s.selectedIndex));
        let changed = false; await p.exposeFunction('__changed', () => { changed = true; }); await p.evaluate(() => document.getElementById('eink').addEventListener('change', () => window.__changed()));
        await p.click(`#eink + .pel-select .custom-dropdown-item:nth-child(${want + 1})`); await frame(p);
        const picked = await p.$eval('#eink', (s) => s.selectedIndex);
        const dateShown = await p.$eval('#date', (d) => !!d.offsetParent);
        await p.click('#date + .pel-btn'); await p.waitForSelector('.cal'); await p.click('.cal-foot button:last-child');
        const day = await p.$eval('#date', (d) => d.value);
        await c.close();
        ok(!found.length && look[0] === 'solid' && look[1] === 'Sure?' && no === false && !shown && items.length > 1 && picked === want && changed && !dateShown && /^\d{4}-\d\d-\d\d$/.test(day) && !native && !errs.length,
            `The theme, never the browser: no alert/confirm/prompt or smooth scrolling anywhere; the theme's dialog, dropdown and calendar work (${JSON.stringify({ found: found.slice(0, 8), look, no, shown, items: items.length, picked, want, changed, dateShown, day, native, errs })})`);
    });

    // Saved window positions come back only on a screen the size they were saved on: arranged on a wide
    // screen, they'd hang off a narrower one, so there the fresh arrangement stands.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 960, height: 900 } });
        const p = await c.newPage();
        await p.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        const at = async (layout) => {
            await p.evaluate((l) => localStorage.setItem('pelmeniboiler-layout:/index.html', JSON.stringify(l)), layout);
            await p.reload({ waitUntil: 'load' }); await settled(p);
            return p.$eval('#music-window', (w) => { const r = w.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
        };
        const wide = await at({ pos: { 'music-window': [1300, 500] }, closed: [], view: [1600, 900] });
        const old = await at({ pos: { 'music-window': [1300, 500] }, closed: [] });
        const same = await at({ pos: { 'music-window': [300, 500] }, closed: [], view: await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.clientHeight]) });
        await c.close();
        ok(wide[1] <= 960 && old[1] <= 960 && same[0] === 300, `Windows: positions saved on a wider screen aren't restored on a narrower one; same size, they are (${JSON.stringify({ wide, old, same })})`);
    });

    // The Graflect tools' dialogs (manage, edit, confirm, create) are drawn as little windows, but they
    // aren't windows: they never land in the tray, and the dictionary manager still opens from its tool.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 960, height: 428 } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(`${BASE}/blog/graflect/en/`, { waitUntil: 'load' });
        await p.waitForFunction(() => document.querySelectorAll('#tray-icons .tray-icon').length);
        const tray = await p.$$eval('#tray-icons .tray-icon', (b) => b.map((x) => x.title));
        await p.evaluate(() => [...document.querySelectorAll('#tray-icons .tray-icon')].find((b) => /translit/.test(b.title)).click());
        await p.click('#manage-dict-btn');
        const shown = await p.$eval('#dictionary-manager-modal', (m) => getComputedStyle(m).display !== 'none');
        await c.close();
        ok(tray.length && tray.every((t) => /\.\w/.test(t)) && shown && !errs.length, `Graflect page: only real windows in the tray, and the dictionary manager still opens (${JSON.stringify({ tray, shown, errs })})`);
    });

    // Tabbing onto a blog filter shows it: inverted like the rest of the chrome, or ringed if it's the chosen one.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1366, height: 850 } });
        const p = await c.newPage();
        await p.goto(`${BASE}/blog/`, { waitUntil: 'load' }); await settled(p);
        const looks = (sel) => p.$eval(sel, (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.outlineStyle].join(); });
        const seen = [];
        for (const sel of ['#blog-filter-container .filter-btn.active', '#blog-filter-container .filter-btn:not(.active)']) {
            const before = await looks(sel);
            await p.evaluate((s) => document.querySelector(s).focus({ focusVisible: true }), sel); // as by Tab
            seen.push(before !== await looks(sel));
        }
        await c.close();
        ok(seen.every(Boolean), `Blog filters: focus is visible on the chosen filter and the others (${JSON.stringify(seen)})`);
    });

    // On a slow phone an article never downloads an emoji font: every icon, including those scripts add
    // (share, bell, tray), is drawn from the SVG sprite before the browser lays it out as text.
    test(async () => {
        const c = await browser.newContext({ ...devices['Moto G4'] });
        const p = await c.newPage();
        const cdp = await c.newCDPSession(p);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
        const fonts = [];
        p.on('request', (r) => { if (/Symbola|NotoEmoji|AndroidEmoji|TwitterBW/.test(r.url())) fonts.push(r.url().split('/').pop()); });
        await p.goto(`${BASE}/blog/claude-emojis/en/`, { waitUntil: 'load', timeout: 60000 }); await settled(p);
        await c.close();
        ok(!fonts.length, `Slow phone: an article downloads no emoji font (${JSON.stringify(fonts)})`);
    });

    // On a phone the article navigator is a slim tab at the top of the side it comes in from: left, > ;
    // in Hebrew right, mirrored to <.
    test(async () => {
        const seen = {};
        for (const lang of ['en', 'he']) {
            const c = await browser.newContext({ ...devices['Moto G4'] });
            const p = await c.newPage();
            await p.goto(`${BASE}/blog/dixie_and_vegas/${lang}/`, { waitUntil: 'load' }); await settled(p);
            seen[lang] = await p.$eval('#nav-window', (n) => { const r = n.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(innerWidth - r.right), w: Math.round(r.width), h: Math.round(r.height), arrow: getComputedStyle(n, '::before').content }; });
            await c.close();
        }
        const { en, he } = seen;
        ok(en.left === 0 && he.right === 0 && en.w < 30 && en.h > en.w * 2 && en.arrow === '">"', `Phone navigator: a slim tab on the starting edge (${JSON.stringify(seen)})`);
    });

    // The blog list fetches its words from every article as one small gathered file, not each article's whole file.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1366, height: 850 } });
        const p = await c.newPage();
        const got = [];
        p.on('request', (r) => { const m = r.url().match(/\/localization\/([^/?]+)\.json/); if (m) got.push(m[1]); });
        await p.goto(`${BASE}/blog/?l=he`, { waitUntil: 'load' }); await settled(p);
        const titles = await p.$$eval('#blog-posts-list a[data-key]', (a) => a.map((x) => x.textContent.trim()));
        await c.close();
        const articles = got.filter((n) => !['global', 'blog-list'].includes(n));
        const he = titles.filter((t) => /[֐-׿]/.test(t)).length;
        ok(got.includes('blog-list') && !articles.length && he > 0, `Blog list: one gathered translation file, titles in Hebrew (${JSON.stringify({ got, he })})`);
    });

    // Toasterbench's charts (the history post): pinch, Ctrl and the wheel, or a sideways scroll move
    // their time in the colour modes and nothing in e-ink, where buttons show instead; on a phone the
    // charts are drawn at its width, so their words stay full size.
    test(async () => {
        const URL = `${BASE}/blog/this-blog-used-to-look-different/en/`;
        const span = (p) => p.$eval('#mx-zoom', (b) => Math.round((b.dataset.to - b.dataset.from) / 864e5));
        const open = async (opts, mode) => {
            const c = await browser.newContext(opts);
            await c.addInitScript((m) => localStorage.setItem('pelmeniboiler-mode', m), mode);
            const p = await c.newPage();
            await p.goto(URL, { waitUntil: 'load' }); await settled(p);
            await p.locator('.mx-chart').first().scrollIntoViewIfNeeded();
            return { c, p };
        };
        const seen = {};
        for (const mode of ['lcd', 'eink']) {
            const { c, p } = await open({ viewport: { width: 1200, height: 900 } }, mode);
            const b = await p.locator('.mx-chart').first().boundingBox();
            const whole = await span(p);
            await p.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.6);
            await p.keyboard.down('Control'); for (let i = 0; i < 5; i++) await p.mouse.wheel(0, -100); await p.keyboard.up('Control');
            const wheeled = await span(p);
            const from = await p.$eval('#mx-zoom', (x) => +x.dataset.from);
            await p.mouse.wheel(-200, 0);
            const moved = (await p.$eval('#mx-zoom', (x) => +x.dataset.from)) !== from;
            const shown = { buttons: await p.isVisible('.mx-buttons'), hint: await p.isVisible('.mx-hint') };
            let v7 = null, back = null;
            if (shown.buttons) {
                await p.click('[data-range="v7"]');
                v7 = [await span(p), await p.$eval('[data-range="v7"]', (x) => x.getAttribute('aria-pressed'))];
                await p.click('[data-range="all"]');
                back = await span(p);
            }
            seen[mode] = { whole, wheeled, moved, shown, v7, back };
            await c.close();
        }
        {
            const { c, p } = await open({ ...devices['Pixel 5'] }, 'lcd');
            const cdp = await c.newCDPSession(p);
            const b = await p.locator('.mx-chart').first().boundingBox();
            const at = (d) => [{ x: b.x + b.width * 0.7 - d, y: b.y + b.height * 0.6, id: 1 }, { x: b.x + b.width * 0.7 + d, y: b.y + b.height * 0.6, id: 2 }];
            const whole = await span(p);
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(20) });
            for (let d = 25; d <= 120; d += 5) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(d) });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            seen.phone = { whole, pinched: await span(p), text: await p.$eval('.mx-chart text.tl-t', (t) => Math.round(t.getBoundingClientRect().height)) };
            await c.close();
        }
        {
            // As fingers land: the first drifts down a little before the second comes, then they spread.
            const { c, p } = await open({ ...devices['Pixel 5'] }, 'lcd');
            const cdp = await c.newCDPSession(p);
            const b = await p.locator('.mx-chart').first().boundingBox();
            const x = b.x + b.width * 0.6, y = b.y + b.height * 0.5;
            const T = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
            await T('touchStart', [{ x: x - 20, y, id: 1 }]);
            for (let i = 1; i <= 6; i++) { await T('touchMove', [{ x: x - 20, y: y + i * 3, id: 1 }]); await p.waitForTimeout(20); }
            await T('touchStart', [{ x: x - 20, y: y + 18, id: 1 }, { x: x + 20, y: y + 18, id: 2 }]);
            for (let d = 25; d <= 120; d += 5) { await T('touchMove', [{ x: x - d, y: y + 18, id: 1 }, { x: x + d, y: y + 18, id: 2 }]); await p.waitForTimeout(20); }
            await T('touchEnd', []);
            const pinched = await span(p);
            // And one finger up the chart still scrolls the page, and leaves the chart be.
            const top = await p.evaluate(() => document.scrollingElement.scrollTop);
            await T('touchStart', [{ x, y, id: 1 }]);
            for (let i = 1; i <= 25; i++) { await T('touchMove', [{ x, y: y - i * 12, id: 1 }]); await p.waitForTimeout(16); }
            await T('touchEnd', []); await p.waitForTimeout(500);
            seen.thumb = { pinched, scrolled: (await p.evaluate(() => document.scrollingElement.scrollTop)) - top, after: await span(p) };
            await c.close();
        }
        {
            // The scoreboard: a version pressed shows its bars, another changes them, pressed again they go; Enter too.
            const { c, p } = await open({ ...devices['Pixel 5'] }, 'lcd');
            const shown = () => p.$$eval('.tl-bars', (s) => s.filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.id).join());
            await p.locator('.tl-board').scrollIntoViewIfNeeded();
            const board = [await shown()];
            await p.locator('.tl-pie').nth(7).click(); board.push(await shown());
            await p.locator('.tl-pie').nth(1).click(); board.push(await shown());
            await p.locator('.tl-pie').nth(1).click(); board.push(await shown());
            await p.locator('.tl-pie').nth(3).focus(); await p.keyboard.press('Enter'); board.push(await shown());
            seen.board = board.join(' / ');
            await c.close();
        }
        const { lcd, eink, phone, thumb } = seen;
        ok(lcd.wheeled < lcd.whole / 3 && lcd.moved && !lcd.shown.buttons && lcd.shown.hint
            && eink.wheeled === eink.whole && !eink.moved && eink.shown.buttons && !eink.shown.hint
            && eink.v7[0] < eink.whole / 10 && eink.v7[1] === 'true' && eink.back === eink.whole
            && phone.pinched < phone.whole / 2 && phone.text >= 12
            && thumb.pinched < phone.whole / 3 && thumb.scrolled > 150 && thumb.after === thumb.pinched
            && seen.board === ' / tl-bars-8 / tl-bars-2 /  / tl-bars-4',
        `Toasterbench charts: gestures zoom in colour, buttons in e-ink; a pinch whose fingers land apart; full-size words on a phone; the scoreboard's pies open their bars (${JSON.stringify(seen)})`);
    });

    // Version 8 on a phone (Wendy): the launcher is the whole bottom, the ShZh between two grips; settings and
    // the clock are in its list (no keyboard window, no tray buttons); in a blog post it goes while scrolling
    // down and is back scrolling up; the homepage doesn't zoom; settings' tabs are one row with their emoji.
    test(async () => {
        const c = await browser.newContext({ ...devices['Moto G4'] });
        const p = await c.newPage();
        await p.goto(`${BASE}/`, { waitUntil: 'load' }); await settled(p);
        const home = await p.evaluate(() => {
            const m = document.querySelector('.start-menu').getBoundingClientRect(), sb = document.querySelector('.start-button');
            const logo = sb.querySelector('svg, img').getBoundingClientRect();
            return { full: Math.round(m.width) === innerWidth && Math.round(m.bottom) === innerHeight, centred: Math.abs((logo.left + logo.right) / 2 - innerWidth / 2) < 2,
                grips: getComputedStyle(sb, '::before').backgroundImage.includes('radial') && getComputedStyle(sb, '::after').backgroundImage.includes('radial'),
                tray: getComputedStyle(document.getElementById('tray')).display, zoom: document.querySelector('meta[name=viewport]').content, touch: getComputedStyle(document.documentElement).touchAction };
        });
        await p.click('.start-button'); await frame(p);
        const list = await p.$$eval('.window-list li', (ls) => ls.map((l) => l.textContent.trim()));
        await p.evaluate(() => [...document.querySelectorAll('.window-list li')].find((l) => /settings/.test(l.textContent)).click()); await frame(p);
        const tabs = await p.evaluate(() => [...document.querySelectorAll('.settings-nav li')].filter((l) => getComputedStyle(l).display !== 'none').map((l) => ({ icon: !!l.querySelector('.symbol .emoji, .symbol svg'), top: Math.round(l.getBoundingClientRect().top) })));
        const blog = await p.evaluate(() => ({ globe: document.querySelector('.filter-btn[data-keyword="Language"] .emoji-t')?.textContent, hat: !!document.querySelector('.post-thumb-emoji'), hatBorder: document.querySelector('.post-thumb-emoji') && getComputedStyle(document.querySelector('.post-thumb-emoji')).borderTopColor }));
        await p.goto(`${BASE}/blog/sunshine/en/`, { waitUntil: 'load' }); await settled(p);
        const shown = () => p.evaluate(() => getComputedStyle(document.querySelector('.start-menu')).display !== 'none');
        const away = [await shown()];
        await p.evaluate(() => scrollBy(0, 300)); await frame(p); away.push(await shown());
        await p.evaluate(() => scrollBy(0, -100)); await frame(p); away.push(await shown());
        await c.close();
        ok(home.full && home.centred && home.grips && home.tray === 'none' && /user-scalable=no/.test(home.zoom) && /pan-x pan-y/.test(home.touch)
            && list.some((t) => /settings/.test(t)) && list.some((t) => /zmanim/.test(t)) && !list.some((t) => /keys/.test(t))
            && tabs.length === 3 && tabs.every((t) => t.icon && t.top === tabs[0].top)
            && blog.globe === '🌐' && blog.hat && blog.hatBorder === 'rgba(0, 0, 0, 0)'
            && away.join() === 'true,false,true',
        `Version 8 phone: the launcher is the bottom, settings in it, tabs in a row, the globe, an emoji for a post with no picture, away while scrolling down (${JSON.stringify({ home, list, tabs, blog, away })})`);
    });

    // Android Chrome draws its own grey, fading bar for the page and ignores ::-webkit-scrollbar: there the site
    // hides it and draws the theme's (scripts/scrollbar.js), which follows the page and drags. Not on a desktop.
    test(async () => {
        const c = await browser.newContext({ ...devices['Pixel 7'] });
        const p = await c.newPage();
        await p.goto(`${BASE}/`, { waitUntil: 'load' }); await settled(p);
        const st = () => p.evaluate(() => { const t = document.getElementById('pb-scrollbar'); return { own: document.documentElement.classList.contains('pb-own-sb'), native: getComputedStyle(document.documentElement).scrollbarWidth, shown: !!t && !t.hidden, top: t && Math.round(t.firstChild.getBoundingClientRect().top), y: Math.round(scrollY) }; });
        const a = await st();
        await p.evaluate(() => scrollTo(0, (document.scrollingElement.scrollHeight - innerHeight) / 2)); await frame(p);
        const b = await st();
        await c.close();
        const d = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const q = await d.newPage();
        await q.goto(`${BASE}/`, { waitUntil: 'load' }); await settled(q);
        const desk = await q.evaluate(() => ({ own: document.documentElement.classList.contains('pb-own-sb'), el: !!document.getElementById('pb-scrollbar') }));
        await d.close();
        ok(a.own && a.native === 'none' && a.shown && b.top > a.top + 50 && !desk.own && !desk.el,
            `Touch screens: the theme's own scrollbar replaces the browser's grey overlay, and follows the page; desktops keep theirs (${JSON.stringify({ a, b, desk })})`);
    });

    // The music heading starts level with the album art, and the developer tab stays hidden until asked for.
    test(async () => {
        const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const p = await c.newPage();
        await p.goto(`${BASE}/`, { waitUntil: 'load' }); await settled(p);
        const r = await p.evaluate(() => ({ art: document.getElementById('music-art').getBoundingClientRect().top, h3: document.querySelector('.music-text h3').getBoundingClientRect().top,
            dev: getComputedStyle(document.getElementById('settings-nav-dev')).display }));
        // A post with no picture: its emoji's ink centred where the square would be; Claude's is a Claudemoji.
        const em = await p.evaluate(() => [...document.querySelectorAll('#blog-window .post-thumb-emoji')].map((a) => {
            const box = a.getBoundingClientRect(), ink = a.querySelector('path').getBoundingClientRect();
            return { off: Math.round(Math.max(Math.abs((ink.left + ink.right) / 2 - (box.left + box.right) / 2), Math.abs((ink.top + ink.bottom) / 2 - (box.top + box.bottom) / 2))), slug: a.dataset.slug };
        }));
        const info = await p.evaluate(() => ({ build: document.querySelector('.info-build')?.textContent, rules: document.querySelectorAll('#settings-page-info .info-rule').length, version: document.querySelector('[data-key="info_version"]')?.textContent }));
        // Keyboard control follows the pointer: with system.keys focused, a click on another window's title bar
        // makes that window both the one in front and the one the keys act on.
        await p.keyboard.press('?'); await frame(p);
        const bar = await p.$eval('#about-window > .title-bar .title', (t) => { const r = t.getBoundingClientRect(); return [r.left + 10, r.top + 10]; });
        await p.mouse.click(bar[0], bar[1]); await frame(p);
        const follow = await p.evaluate(() => ({ focus: document.activeElement?.closest('.window')?.id, active: [...document.querySelectorAll('.win-active')].map((w) => w.id).join() }));
        await p.keyboard.press('Escape'); await frame(p);
        follow.afterEsc = await p.evaluate(() => getComputedStyle(document.getElementById('about-window')).display);
        // A click on a window's text leaves nothing focused: the arrows still move that window, as after W.
        const mx = () => p.evaluate(() => Math.round(document.getElementById('music-window').getBoundingClientRect().left));
        // (Low in the text: system.keys, still open, reaches down over its top.)
        const txt = await p.$eval('#music-window .music-text', (t) => { const r = t.getBoundingClientRect(); return [r.left + 8, r.bottom - 8]; });
        await p.mouse.click(txt[0], txt[1]); await frame(p);
        const m0 = await mx(); await p.keyboard.press('ArrowRight'); await frame(p);
        follow.arrowAfterClick = (await mx()) - m0;
        // A blog-list square inverts under the pointer like a link: an emoji's square fills in, a picture's dither swaps.
        const inv = {};
        await p.evaluate(() => { const k = document.getElementById('keys-window'); if (k && getComputedStyle(k).display !== 'none') k.querySelector('.close-btn').click(); });
        for (const [k, sel] of [['emoji', '#blog-window .post-thumb-emoji'], ['pic', '#blog-window .post-thumb:not(.post-thumb-emoji)']]) {
            await p.hover(sel); await frame(p);
            inv[k] = await p.$eval(sel, (a) => { const x = getComputedStyle(a), ink = a.querySelector('path') || a.querySelector('span'); const c = getComputedStyle(ink); return { bg: x.backgroundColor, ink: ink.tagName === 'path' ? c.fill : c.backgroundColor }; });
        }
        await p.mouse.move(2, 2);
        // app.library's folders invert under the pointer, like its links.
        await p.hover('#app-library .app-folder summary'); await frame(p);
        const folder = await p.$eval('#app-library .app-folder summary', (e) => { const probe = document.createElement('span'); probe.style.color = 'var(--link-hover-bg)'; document.body.append(probe); const want = getComputedStyle(probe).color; probe.remove(); return { bg: getComputedStyle(e).backgroundColor, want }; });
        await p.mouse.move(2, 2);
        const manifest = await (await fetch(`${BASE}/blog/blog-manifest.json`)).json();
        const claude = (Array.isArray(manifest) ? manifest : manifest.posts).find((x) => x.slug === 'claude-emojis');
        await c.close();
        ok(Math.abs(r.h3 - r.art) < 3 && r.dev === 'none', `Music heading level with the album art; developer tab hidden (${JSON.stringify(r)})`);
        ok(em.length >= 5 && em.every((e) => e.off <= 1) && claude.thumbEmoji === '\u{1F31E}\u200D\u{1F920}',
            `Blog list: each emoji square centred on its ink; Claude's post has a Claudemoji (${JSON.stringify({ em, claude: claude.thumbEmoji })})`);
        ok(follow.focus === 'about-window' && follow.active === 'about-window' && follow.afterEsc === 'none' && follow.arrowAfterClick === 24,
            `Keys: a click on a window gives it keyboard control too: Esc closes it, the arrows move it (${JSON.stringify(follow)})`);
        ok(inv.emoji.bg === folder.want && inv.emoji.ink !== inv.emoji.bg && inv.pic.bg === folder.want && inv.pic.ink !== inv.pic.bg,
            `Blog list: a square inverts under the pointer, its emoji or dither still showing (${JSON.stringify(inv)})`);
        ok(folder.bg === folder.want, `app.library: a folder inverts under the pointer, like the links (${JSON.stringify(folder)})`);
        ok(/^[0-9a-f]{6,}$/.test(info.build || '') && info.rules === 2 && info.version === 'Version 8', `Settings → Information: version and build id, the copyright in three sections (${JSON.stringify(info)})`);
    });
}

await run();

console.log(`\n${fail === 0 ? '🎉 ALL PASS' : '⚠️  FAILURES'} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
