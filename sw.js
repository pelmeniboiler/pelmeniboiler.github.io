// /sw.js — Pelmeniboiler service worker.
// Makes the site installable and readable offline. Pure, hand-written, no dependencies.
//
// Every file it keeps is checked against the deploy's list of files (/sw-manifest.json, written by
// build/cache-manifest.mjs): a copy is kept only if its bytes hash to what the list says, so the cache only ever
// holds this deploy's files, never a mix of two deploys' (which drew pages with an old stylesheet or script). A new
// deploy's worker keeps every copy whose hash the new list repeats and downloads only what changed.
// build/cache-epochs.json can throw things away by hand: changing a prefix's number drops what is kept under it.
// VERSION (the deploy) and the precache addresses are stamped by the build.

const VERSION = 'dev';
const CACHE = `pelmeniboiler-${VERSION}`;
const MANIFEST_URL = '/sw-manifest.json';

// The minimal shell needed to render pages offline. Everything else (articles, photos, localization) is kept as
// you read it. The build writes each address as the hub asks for it (?v= and all), so these come out of the
// browser's cache, which the page has just filled.
const PRECACHE = [
    '/',
    '/styles/pelmeni2025.css',
    '/scripts/module-loader.js',
    '/scripts/blog-loader.js',
    '/scripts/settings.js',
    '/scripts/start-menu.js',
    '/scripts/share.js',
    '/scripts/share-tools.js',
    '/scripts/eink-dither.js',
    '/scripts/notify-bell.js',
    '/scripts/zman-clock.js',
    '/scripts/emoji.js',
    '/scripts/tooltip.js',
    '/scripts/native.js',
    '/logo/favicon.svg',
    '/logo/shzh.svg',
    '/manifest.json',
];

// --- This deploy's files ---

/** A file's hash in a manifest, by its address ('/x/' is '/x/index.html'); undefined if the deploy has no such file. */
function hashIn(m, pathname) {
    if (!m) return undefined;
    let p = pathname;
    try { p = decodeURIComponent(p); } catch { /* not encoded */ }
    if (p.endsWith('/')) p += 'index.html';
    const i = p.lastIndexOf('/');
    const dir = m.files[p.slice(0, i + 1)];
    return dir ? dir[p.slice(i + 1)] : undefined;
}
const keyOf = (url) => url.origin + url.pathname; // one copy per file, whatever ?v= it was asked with
async function hex8(buf) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    return Array.from(d.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
}
/** The manifest a cache holds (each worker puts its own in its cache at install). */
async function manifestOf(cache) {
    try { const r = await cache.match(MANIFEST_URL); return r ? await r.json() : null; } catch { return null; }
}
let ownManifest = null;
function manifest() {
    if (!ownManifest) ownManifest = caches.open(CACHE).then(manifestOf).then((m) => { if (!m) ownManifest = null; return m; });
    return ownManifest;
}
/** A response, and whether it is the file this deploy lists (its bytes hash to want). */
async function verified(res, want) {
    if (!want || !res || res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
    try { return (await hex8(await res.clone().arrayBuffer())) === want; } catch { return false; }
}
/** Fetch a file this deploy lists; if what comes is another deploy's (a stale browser or CDN copy), ask again past
 * the browser's cache. Resolves to { res, ok }: ok if res is this deploy's file. */
async function fetchFile(req, want, init) {
    let res = await fetch(req, init);
    if (await verified(res, want)) return { res, ok: true };
    if (res.status === 200 && !(init && init.cache)) {
        const again = await fetch(req, { cache: 'no-cache' }).catch(() => null);
        if (again && await verified(again, want)) return { res: again, ok: true };
        if (again) res = again;
    }
    return { res, ok: false };
}

// Prefixes whose epoch (build/cache-epochs.json) differs from the one this device last applied: what is kept
// under them is thrown away, unchanged or not.
async function flushedPrefixes(m) {
    const applied = await readMeta('/cache-epochs', null);
    if (!applied || !m) return [];
    const keys = new Set([...Object.keys(applied), ...Object.keys(m.epochs || {})]);
    return [...keys].filter((k) => applied[k] !== (m.epochs || {})[k]);
}
const under = (prefixes, pathname) => prefixes.some((p) => pathname.startsWith(p));
/** The other deploys' caches, with their manifests. */
async function oldCaches() {
    const names = (await caches.keys()).filter((k) => k.startsWith('pelmeniboiler-') && k !== CACHE && k !== APP_CACHE && k !== META_CACHE);
    return Promise.all(names.map(async (name) => { const cache = await caches.open(name); return { name, cache, m: await manifestOf(cache) }; }));
}
/** A copy of this file from an older deploy's cache whose manifest gives it the same hash. */
async function keptCopy(olds, url, want, flushed) {
    if (under(flushed, url.pathname)) return null;
    for (const o of olds) {
        if (hashIn(o.m, url.pathname) !== want) continue;
        const hit = await o.cache.match(keyOf(url));
        if (hit) return hit;
    }
    return null;
}

// /ct125/ is an app people install and open in a garage with no signal, so
// its files live in a cache that deploys do not clear: served from the cache
// at once, refreshed from the network in the background.
const APP_CACHE = 'pelmeniboiler-ct125';
const isApp = (url) => url.pathname.startsWith('/ct125/');
function appResponse(event) {
    const req = event.request;
    const key = new URL(req.url); key.search = '';
    const fresh = fetch(req.url, { cache: 'no-cache' }).then((res) => {
        if (res.ok) { const copy = res.clone(); event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.put(key.href, copy))); }
        return res;
    });
    return caches.open(APP_CACHE).then((cache) => cache.match(key.href)).then((hit) => {
        if (hit) { event.waitUntil(fresh.catch(() => {})); return hit; }
        return fresh;
    });
}

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const res = await fetch(`${MANIFEST_URL}?d=${VERSION}`, { cache: 'no-store' });
        const m = await res.json();
        if (m.deploy !== VERSION) throw new Error(`sw: the manifest is deploy ${m.deploy}, this worker is ${VERSION}`); // not live yet: try again later
        const cache = await caches.open(CACHE);
        const olds = await oldCaches();
        const flushed = await flushedPrefixes(m);
        await Promise.all(PRECACHE.map(async (u) => {
            const url = new URL(u, self.location.origin);
            const want = hashIn(m, url.pathname);
            const kept = await keptCopy(olds, url, want, flushed);
            if (kept) return cache.put(keyOf(url), kept);
            const got = await fetchFile(new Request(url.href), want);
            if (!got.ok) throw new Error(`sw: ${url.pathname} isn't deploy ${VERSION}'s yet`);
            return cache.put(keyOf(url), got.res);
        }));
        await cache.put(MANIFEST_URL, new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/json' } }));
        await self.skipWaiting();
    })());
});

// The old deploys' copies that this deploy lists unchanged move into this one's cache; the rest go with them.
// Flags (and anything else outside the manifest that is asked for by a ?v= address) are kept by that address.
self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        const m = await manifestOf(cache);
        const flushed = await flushedPrefixes(m);
        for (const o of await oldCaches()) {
            if (m && o.m) {
                for (const req of await o.cache.keys()) {
                    const url = new URL(req.url);
                    if (url.pathname === MANIFEST_URL || under(flushed, url.pathname)) continue;
                    const want = hashIn(m, url.pathname);
                    const same = want ? hashIn(o.m, url.pathname) === want : (!hashIn(o.m, url.pathname) && url.searchParams.has('v'));
                    if (!same || await cache.match(req)) continue;
                    const hit = await o.cache.match(req);
                    if (hit) await cache.put(req, hit);
                }
            }
            await caches.delete(o.name);
        }
        if (flushed.length) {
            const app = await caches.open(APP_CACHE);
            for (const req of await app.keys()) if (under(flushed, new URL(req.url).pathname)) await app.delete(req);
        }
        if (m) await writeMeta('/cache-epochs', m.epochs || {});
        await self.clients.claim();
    })());
});

// --- New-post notifications (opt-in via the bell in the installed app) ---
// Serverless: no push service, no subscription database. The worker simply
// re-reads our own static blog-manifest.json when the browser wakes it
// (periodic background sync, Chromium/installed only) or when the open app
// asks, and compares against what it last saw. Prefs + last-seen live in the
// Cache API because service workers can't touch localStorage.

const META_CACHE = 'pelmeniboiler-meta'; // survives version bumps on purpose

async function readMeta(key, fallback) {
    try {
        const cache = await caches.open(META_CACHE);
        const hit = await cache.match(key);
        return hit ? await hit.json() : fallback;
    } catch { return fallback; }
}

async function writeMeta(key, value) {
    const cache = await caches.open(META_CACHE);
    await cache.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
}

async function checkForNewPosts() {
    const prefs = await readMeta('/notify-prefs', null);
    if (!prefs || !prefs.enabled) return;

    let manifest;
    try {
        manifest = await (await fetch('/blog/blog-manifest.json', { cache: 'no-store' })).json();
    } catch { return; } // offline — try again next wake
    if (!Array.isArray(manifest)) return;

    const seen = await readMeta('/notify-seen', null);
    const current = manifest.map((p) => p.filename);
    if (seen === null) {
        // First run: baseline silently so enabling the bell doesn't spam
        // notifications for every post that already exists.
        await writeMeta('/notify-seen', current);
        return;
    }

    const seenSet = new Set(seen);
    const fresh = manifest.filter((p) => !seenSet.has(p.filename))
        .filter((p) => prefs.all || (p.keywords || []).some((k) => prefs.keywords.includes(k)));

    for (const post of fresh.slice(0, 3)) { // cap a burst of posts at 3 notes
        try {
            await self.registration.showNotification(post.title, {
                body: post.description || 'New post on Pelmeniboiler',
                icon: '/logo/icon-192.png',
                tag: `pelmeniboiler-${post.slug}`,
                data: { url: `/blog/${post.slug}/en/` },
            });
        } catch {
            // Permission revoked or no notification support: still advance the
            // baseline below, or every wake would retry the same posts forever.
        }
    }
    await writeMeta('/notify-seen', current);
}

self.addEventListener('periodicsync', (event) => {
    if (event.tag === 'check-new-posts') event.waitUntil(checkForNewPosts());
});

self.addEventListener('message', (event) => {
    const msg = event.data || {};
    if (msg.type === 'notify-prefs') {
        event.waitUntil(writeMeta('/notify-prefs', msg.prefs).then(() => checkForNewPosts()));
    } else if (msg.type === 'check-new-posts') {
        event.waitUntil(checkForNewPosts());
    }
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || '/';
    event.waitUntil(self.clients.openWindow(url));
});

// Which deploy each page is from: the <meta name="deploy"> the build puts right after <meta charset>
// (build/cache-manifest.mjs), read off the start of the page as it arrives. A page with no stamp, or one read
// before this worker last started, counts as this worker's.
const pageVersions = new Map();
function remember(clientId, version) {
    if (pageVersions.size > 50) pageVersions.delete(pageVersions.keys().next().value);
    pageVersions.set(clientId, version);
}
function versionOf(res) {
    if (!res.body) return Promise.resolve(null);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let text = '';
    const step = () => reader.read().then(({ done, value }) => {
        if (done) return null;
        text += dec.decode(value, { stream: true });
        const m = text.match(/<meta name="deploy" content="([0-9a-f]{8})">/);
        if (m || text.length > 4096) { reader.cancel().catch(() => {}); return m ? m[1] : null; }
        return step();
    });
    return step().catch(() => null);
}

const store = (event, key, res) => event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, res)).catch(() => {}));

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return; // only cache our own site
    if (req.headers.has('range')) return; // the song, a piece at a time: the browser's own business
    if (url.pathname === MANIFEST_URL) return;

    if (isApp(url)) { event.respondWith(appResponse(event)); return; }

    if (req.mode === 'navigate') {
        // Pages: network-first so content is always fresh online, with the cached copy as the offline fallback
        // (and the hub as a last resort). cache: 'no-cache' asks the server every time (GitHub Pages lets a
        // browser keep HTML 10 minutes, which kept the screensaver an old version after a deploy), but an
        // unchanged page comes back as a 304, not the whole page again. Kept only if it is this deploy's page.
        event.respondWith((async () => {
            try {
                const res = await fetch(req, { cache: 'no-cache' });
                if (res.ok && event.resultingClientId) remember(event.resultingClientId, versionOf(res.clone()));
                const want = hashIn(await manifest(), url.pathname);
                if (await verified(res, want)) store(event, keyOf(url), res.clone());
                return res;
            } catch (err) {
                const cache = await caches.open(CACHE);
                const hit = (await cache.match(keyOf(url))) || (await cache.match(keyOf(new URL('/', url))));
                if (hit) return hit;
                throw err;
            }
        })());
        return;
    }

    // Everything else: from this deploy's cache, which holds only this deploy's files. A page from another deploy
    // (the first visit after a deploy: the page comes from the network, this worker is still the last deploy's
    // until the new one takes over) gets its files from the network, as does a stylesheet or script asked for by
    // another deploy's ?v=; this cache answers them only offline. A request that asks for a fresh copy (emoji.js's
    // map, cache: 'no-cache') goes to the network first too.
    event.respondWith((async () => {
        const m = await manifest();
        const want = hashIn(m, url.pathname);
        const cache = await caches.open(CACHE);
        const v = url.searchParams.get('v');
        if (!want) {
            // Not a file this deploy lists. One asked for by a ?v= address (the flags) is that version for good:
            // kept by its whole address, the other versions of it dropped. Anything else isn't kept.
            if (!m || !v) return fetch(req);
            const hit = await cache.match(req);
            if (hit) return hit;
            const res = await fetch(req);
            if (res.status === 200 && res.type === 'basic') {
                const copy = res.clone();
                event.waitUntil((async () => {
                    for (const old of await cache.keys(req, { ignoreSearch: true })) if (old.url !== req.url) await cache.delete(old);
                    await cache.put(req, copy);
                })().catch(() => {}));
            }
            return res;
        }
        const offline = async (err) => { const hit = await cache.match(keyOf(url)); if (hit) return hit; throw err; };
        // A stylesheet's or script's ?v= is its own hash (build/cache-manifest.mjs): equal to this deploy's, it is
        // this deploy's file whichever deploy's page asks; different, it is another deploy's.
        const stamped = v && /\.(?:css|js)$/.test(url.pathname) && /^[0-9a-f]{8}$/.test(v) ? v : null;
        const pageV = await pageVersions.get(event.clientId);
        const foreign = stamped ? stamped !== want : (pageV && pageV !== VERSION);
        if (foreign) return fetch(req, { cache: 'no-cache' }).catch(offline);
        const fresh = req.cache === 'no-cache' || req.cache === 'no-store' || req.cache === 'reload';
        if (!fresh) { const hit = await cache.match(keyOf(url)); if (hit) return hit; }
        try {
            const got = await fetchFile(req, want, fresh ? { cache: req.cache } : undefined);
            if (got.ok) store(event, keyOf(url), got.res.clone());
            return got.res;
        } catch (err) { return offline(err); }
    })());
});
