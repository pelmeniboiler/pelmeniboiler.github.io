// build/cache-manifest.mjs — what each deploy is made of, file by file, for the service worker (sw.js) and the
// browser's own cache.
//
// Runs last, on the site as it is served. It
//   1. stamps every page's stylesheet and script addresses with that file's own hash (?v=), so a deploy that
//      leaves a file alone leaves its address alone, and the browser keeps the copy it has;
//   2. names the deploy (a hash of every file) and writes it into each page (<meta name="deploy">, read by
//      sw.js) and into Settings → Information;
//   3. writes /sw-manifest.json, every file's hash, which the service worker checks each file against before it
//      keeps it, and which a new worker compares with the last one's to keep what didn't change;
//   4. stamps sw.js with the deploy, and its precache list with the addresses the hub asks for, so installing
//      the worker takes the files the page has just downloaded instead of downloading them again.
//
// build/cache-epochs.json is the way to throw a cached thing away by hand: a path prefix and a number. Change the
// number and, at that deploy, every visitor's worker drops what it keeps under that prefix, unchanged or not.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Not for the worker: the feeds and the sitemap are for other programs; the flags are kept by their own address,
// which carries their version (build/flag-images.mjs), and are too many to list.
const SKIP = /^\/(?:sw\.js|sw-manifest\.json|sitemap\.xml|robots\.txt|rss\/|img-flags\/|[^/]*\.md$|\.nojekyll$)/;
const hash8 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);

async function walk(root) {
    const out = [];
    const go = async (dir) => {
        for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) await go(full);
            else out.push('/' + path.relative(root, full).split(path.sep).join('/'));
        }
    };
    await go(root);
    return out.filter((p) => !SKIP.test(p)).sort();
}

// A page's stylesheet and script addresses: href="…css" / src="…js", with or without a ?v= already.
const REF = /((?:href|src)=")((?:\/|(?![a-z]+:))[^"?#]*\.(?:css|js))(?:\?v=[0-9a-f]+)?(")/g;

/** The hub's (or any page's) address for a file, resolved from the page's own place. */
const resolve = (page, ref) => (ref.startsWith('/') ? ref : path.posix.join(path.posix.dirname(page), ref));

export async function writeCacheManifest(root, epochsFile) {
    const epochs = JSON.parse(await fs.readFile(epochsFile, 'utf-8'));
    for (const [k, v] of Object.entries(epochs)) {
        if (!k.startsWith('/') || !Number.isInteger(v)) throw new Error(`cache-epochs.json: "${k}": ${v} — a path starting with / and a whole number`);
    }
    const files = await walk(root);
    const read = (p) => fs.readFile(path.join(root, p));
    const isPage = (p) => p.endsWith('.html');
    const hashes = new Map();
    for (const p of files) if (!isPage(p)) hashes.set(p, hash8(await read(p)));

    // 1. Each page's assets by their own hash.
    const pages = new Map();
    for (const p of files.filter(isPage)) {
        const html = (await read(p)).toString('utf-8');
        pages.set(p, html.replace(REF, (m, pre, ref, post) => {
            const h = hashes.get(resolve(p, ref));
            return h ? `${pre}${ref}?v=${h}${post}` : m;
        }));
    }

    // 2. The deploy: every file, pages as they are before the deploy is written into them.
    const all = crypto.createHash('sha256');
    for (const p of files) all.update(`${p}\0${hashes.get(p) ?? hash8(pages.get(p))}\0`);
    all.update(JSON.stringify(epochs));
    const deploy = all.digest('hex').slice(0, 8);

    const BUILD_FROM = '<span class="info-build">dev</span>', BUILD_TO = `<span class="info-build">${deploy}</span>`;
    for (const [p, raw] of pages) {
        let html = raw.split(BUILD_FROM).join(BUILD_TO);
        // Right after <meta charset>, where sw.js reads it off the start of the page.
        html = html.replace(/<meta name="deploy" content="[^"]*">/, '')
            .replace(/(<meta charset="[^"]*">)/i, `$1<meta name="deploy" content="${deploy}">`);
        if (html !== (await read(p)).toString('utf-8')) await fs.writeFile(path.join(root, p), html);
        hashes.set(p, hash8(Buffer.from(html, 'utf-8')));
    }

    // 3. The manifest, by folder (shorter than whole paths).
    const tree = {};
    for (const p of files) {
        const i = p.lastIndexOf('/');
        (tree[p.slice(0, i + 1)] ??= {})[p.slice(i + 1)] = hashes.get(p);
    }
    await fs.writeFile(path.join(root, 'sw-manifest.json'), JSON.stringify({ deploy, epochs, files: tree }));

    // 4. The worker: its deploy, and the precache list as the hub asks for each file.
    const hub = pages.get('/index.html') ? (await read('/index.html')).toString('utf-8') : '';
    const asked = new Map();
    for (const m of hub.matchAll(REF)) {
        const full = m[0].match(/="([^"]+)"/)[1];
        asked.set(resolve('/index.html', m[2]), full.startsWith('/') ? full : '/' + full);
    }
    const swPath = path.join(root, 'sw.js');
    let sw = await fs.readFile(swPath, 'utf-8');
    sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${deploy}';`);
    sw = sw.replace(/(const PRECACHE = \[)([^\]]*)(\];)/, (_m, a, list, b) => a + list.replace(/'([^']+)'/g, (q, u) => {
        const bare = u.split('?')[0];
        if (bare !== '/' && !hashes.has(bare)) throw new Error(`sw.js precaches ${bare}, which the site doesn't have`);
        return `'${asked.get(bare) || bare}'`;
    }) + b);
    await fs.writeFile(swPath, sw);
    const kb = Buffer.byteLength(JSON.stringify(tree)) / 1024;
    console.log(`  → deploy ${deploy}: ${files.length} files (${kb.toFixed(0)} KB manifest).`);
    return deploy;
}

/**
 * Every file's modification time, from its content. GitHub Pages names a file's version (its ETag) by its
 * modification time and size, and the build writes every file afresh, so each deploy (the daily one too) gave
 * every file a new ETag: a browser asking "is my copy still good?" got the whole file again, never a 304. Dated by
 * its hash, a file that didn't change keeps its date and its ETag. The dates are in 2010-2018, never the future;
 * a changed file's date may be earlier than its last one, which is safe where the server compares dates exactly
 * (nginx, whose ETags GitHub's are), and an ETag, which browsers send with it, decides anyway.
 */
export async function dateByContent(root) {
    const BASE = Date.UTC(2010, 0, 1) / 1000;
    let n = 0;
    const go = async (dir) => {
        for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) { await go(full); continue; }
            const t = BASE + parseInt(crypto.createHash('sha256').update(await fs.readFile(full)).digest('hex').slice(0, 7), 16);
            await fs.utimes(full, t, t);
            n++;
        }
    };
    await go(root);
    return n;
}
