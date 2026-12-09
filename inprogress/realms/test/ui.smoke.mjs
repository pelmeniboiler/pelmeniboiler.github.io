// Realms UI smoke test (Playwright; not part of `node --test`). Run from the site root:
//     node inprogress/realms/test/ui.smoke.mjs
// It serves the repository itself, loads /inprogress/realms/ on a phone and on a desktop, makes a world, picks
// someone (a ruler on the phone, someone landless on the desktop), switches every map mode, taps a province,
// opens every panel, queues a command if any are offered, runs months, saves, reloads and checks the autosave,
// switches the theme and checks the map redraws in its colours. Exits non-zero on any console error or failure.
// Env: CHROMIUM_PATH (browser binary), SHOTS=dir (save screenshots there), BASE=http://… (use a running server).

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon' };

function serve() {
    const server = http.createServer(async (req, res) => {
        try {
            let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
            let f = path.join(ROOT, p);
            if (!f.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
            const st = await fs.stat(f).catch(() => null);
            if (st && st.isDirectory()) f = path.join(f, 'index.html');
            const body = await fs.readFile(f);
            res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
            res.end(body);
        } catch { res.writeHead(404); res.end('not found'); }
    });
    return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const failures = [];
const check = (cond, what) => { if (!cond) failures.push(what); console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); };

async function run(browser, base, name, view, landless) {
    const ctx = await browser.newContext({ ...view, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => { errors.push('native dialog: ' + d.message()); d.dismiss(); });
    const shot = async (label) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `realms-ui-${name}-${label}.png`) }); };
    // a dialog of the theme's (pelmeniDialog): answer yes
    const answer = async () => { const b = await page.$('.pel-dialog .pel-buttons button:last-child'); if (b) { await b.click(); return true; } return false; };

    await page.goto(`${base}/inprogress/realms/`, { waitUntil: 'load' });
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('realms-')) localStorage.removeItem(k); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#newgame:not([hidden]) #ng-seed');
    await page.fill('#ng-seed', 'smoke');
    await page.fill('#ng-realms', '8');
    await page.evaluate(() => { const s = document.getElementById('ng-pre'); s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await shot('newgame');
    await page.click('#ng-create');
    await page.waitForSelector('.pick', { timeout: 60000 });
    if (landless) await page.click('.chips [data-filter="landless"]');
    await shot('picker');
    const chosen = await page.$eval('.pick', (b) => +b.dataset.char);
    await page.click('.pick');
    await page.waitForFunction(() => window.realms && window.realms.world && document.getElementById('newgame').hidden);
    const me = await page.evaluate(() => window.realms.me);
    check(me === chosen, `${name}: playing the character picked (${me})`);
    const role = await page.evaluate(() => window.realms.world.characters.find((c) => c.id === window.realms.me)?.role);
    check(landless ? !['ruler', 'vassal'].includes(role) : true, `${name}: a ${landless ? 'landless ' : ''}character (${role})`);

    // every map mode, by key, and the chips follow
    await page.focus('#map');
    for (const key of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']) {
        await page.keyboard.press(key);
        const pressed = await page.$eval(`#modes [aria-keyshortcuts="${key}"]`, (b) => b.getAttribute('aria-pressed'));
        check(pressed === 'true', `${name}: key ${key} switches the map mode`);
        if (key === '2' || key === '0') await shot(`mode-${key}`);
    }
    await page.keyboard.press('2');

    // tap a province: the middle of one on land, brought into view
    const box = await page.evaluate(() => {
        const m = window.realmsMap, w = window.realms.world, c = document.getElementById('map').getBoundingClientRect();
        const p = w.provinces.find((x) => x.owner >= 0 && x.tiles.length > 2) || w.provinces[0];
        m.centreOn(p.id); m.draw();
        const [x, y] = m.centre(p.center);
        return { x: c.left + m.ox + x * m.R, y: c.top + m.oy + y * m.R, want: p.id };
    });
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(100);
    const prov = await page.evaluate(() => window.realms.prov);
    check(prov === box.want, `${name}: tapping the map chooses that province (${prov}, wanted ${box.want})`);
    const tab = await page.evaluate(() => window.realms.tab);
    check(tab === 'province', `${name}: … and shows it (${tab})`);
    await shot('province');

    // a drag pans
    const before = await page.evaluate(() => window.realms && document.getElementById('map').toDataURL().length);
    await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x + 80, box.y + 30, { steps: 4 }); await page.mouse.up();
    await page.click('#zoom-in'); await page.waitForTimeout(250);
    const after = await page.evaluate(() => document.getElementById('map').toDataURL().length);
    check(before !== after, `${name}: dragging and zooming redraw the map`);

    // every panel
    for (const t of ['province', 'realm', 'char', 'me', 'commands', 'ledger', 'events', 'game']) {
        await page.click(`#tab-${t}`);
        const n = await page.$eval('#panel-body', (b) => b.childElementCount);
        check(n > 0, `${name}: the ${t} panel has something in it`);
    }
    // commands: queue the first one offered, if any
    await page.click('#tab-commands');
    const cmds = await page.$$('.cmd');
    if (cmds.length) {
        await page.click('.cmd > summary');
        await page.click('.cmd[open] button[type="submit"]');
        const q = await page.evaluate(() => window.realms.queue.length);
        const err = await page.$eval('.cmd[open] .error', (e) => e.textContent).catch(() => '');
        check(q > 0 || err, `${name}: a command queues (or says why not: ${err || q})`);
    } else console.log(`     ${name}: no commands offered yet`);
    await shot('commands');

    // months
    const d0 = await page.$eval('#date', (e) => e.textContent);
    await page.click('#next-month');
    await page.waitForFunction((d) => document.getElementById('date').textContent !== d && !window.realms.busy, d0, { timeout: 60000 });
    while (await answer()) await page.waitForTimeout(50);
    const d1 = await page.$eval('#date', (e) => e.textContent);
    check(d1 !== d0, `${name}: Next month (${d0} → ${d1})`);
    await page.click('#six-months');
    await page.waitForFunction(() => !window.realms.busy, null, { timeout: 120000 });
    await page.waitForTimeout(50);
    while (await answer()) await page.waitForTimeout(50);
    // a death on the way opens the picker: pick someone
    if (await page.$('#newgame:not([hidden]) .pick')) await page.click('.pick');
    const d2 = await page.$eval('#date', (e) => e.textContent);
    check(d2 !== d1, `${name}: +6 months (${d1} → ${d2})`);
    await page.click('#tab-events'); await shot('events');

    // save to a slot, reload: the autosave comes back
    await page.click('#tab-game');
    await page.click('[data-save="1"]');
    while (await answer()) await page.waitForTimeout(50);
    const slot = await page.evaluate(() => !!localStorage.getItem('realms-slot-1'));
    check(slot, `${name}: saved to slot 1`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.realms && window.realms.world);
    const d3 = await page.$eval('#date', (e) => e.textContent);
    check(d3 === d2 && (await page.evaluate(() => document.getElementById('newgame').hidden)), `${name}: reloading resumes the autosave (${d3})`);

    // the theme changes: the map redraws in the new colours
    const corner = () => page.evaluate(() => { const c = document.getElementById('map'); const d = c.getContext('2d').getImageData(1, 1, 1, 1).data; return [d[0], d[1], d[2]].join(','); });
    const paper = () => page.evaluate(() => { const g = document.createElement('canvas').getContext('2d'); g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--win-bg-color').trim(); g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(','); });
    const c0 = await corner();
    await page.evaluate(() => { const dark = !document.documentElement.classList.contains('dark-mode'); for (const el of [document.documentElement, document.body]) { el.classList.remove('light-mode', 'dark-mode'); el.classList.add(dark ? 'dark-mode' : 'light-mode'); } });
    await page.waitForTimeout(300);
    const c1 = await corner(), p1 = await paper();
    check(c0 !== c1 && c1 === p1, `${name}: a theme change redraws the map in its colours (${c0} → ${c1}, paper ${p1})`);
    await shot('dark');

    // nothing moves, nothing grey: no transitions or animations running
    const anims = await page.evaluate(() => document.getAnimations().length);
    check(anims === 0, `${name}: nothing animates (${anims})`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check(wide, `${name}: the page is no wider than the screen`);

    check(errors.length === 0, `${name}: no console errors${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
    await ctx.close();
}

const server = process.env.BASE ? null : await serve();
const base = process.env.BASE || `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
    await run(browser, base, 'phone', { ...devices['iPhone 13'] }, false);
    await run(browser, base, 'desktop', { viewport: { width: 1280, height: 800 } }, true);
} catch (e) {
    failures.push(String(e && e.stack || e));
    console.error(e);
} finally {
    await browser.close();
    server?.close();
}
if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log('\nall ok');
