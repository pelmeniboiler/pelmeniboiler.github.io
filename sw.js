// /sw.js — Pelmeniboiler service worker.
// Makes the site installable and readable offline. Pure, hand-written, no
// dependencies. The VERSION below is stamped by the build (build/build.mjs)
// with the same content hash used for ?v= asset cache-busting, so every deploy
// that changes an asset also retires the old cache.

const VERSION = 'dev';
const CACHE = `pelmeniboiler-${VERSION}`;

// The minimal shell needed to render pages offline. Everything else (articles,
// photos, localization) is cached on demand as you read it.
const PRECACHE = [
    '/',
    '/styles/pelmeni2025.css',
    '/scripts/theme-loader.js',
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
    event.waitUntil(
        caches.open(CACHE)
            // cache: 'reload': the files as this deploy has them, not a copy the browser's HTTP cache kept from the last one.
            .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== APP_CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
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

// Which deploy each page is from: the ?v= stamp the build puts on its stylesheets' and scripts' addresses (build/build.mjs
// versionAssets, the same hash as VERSION), read off the start of the page as it arrives. A page with no stamp, or
// one read before this worker last started, counts as this worker's.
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
        const m = text.match(/\.(?:css|js)\?v=([0-9a-f]{8})\b/);
        if (m || text.length > 65536) { reader.cancel().catch(() => {}); return m ? m[1] : null; }
        return step();
    });
    return step().catch(() => null);
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return; // only cache our own site

    if (isApp(url)) { event.respondWith(appResponse(event)); return; }

    if (req.mode === 'navigate') {
        // Pages: network-first so content is always fresh online, with the
        // cached copy as the offline fallback (and the hub as a last resort).
        // IMPORTANT: cache:'no-store' bypasses the *browser's* HTTP cache.
        // GitHub Pages serves HTML with max-age=600, so a plain fetch() would
        // return a page up to 10 minutes stale — exactly why the screensaver
        // kept showing an old version after a deploy. no-store forces a real
        // network round-trip; offline still falls back to the cached copy.
        event.respondWith(
            fetch(req, { cache: 'no-store' })
                .then((res) => {
                    if (res.ok && event.resultingClientId) remember(event.resultingClientId, versionOf(res.clone()));
                    const copy = res.clone();
                    caches.open(CACHE).then((cache) => cache.put(req, copy));
                    return res;
                })
                .catch(() =>
                    caches.match(req, { ignoreSearch: true })
                        .then((hit) => hit || caches.match('/'))),
        );
        return;
    }

    // Assets: cache-first, from this worker's cache, which holds one deploy's files. But a page from another deploy
    // (the first visit after a deploy: the page comes from the network, this worker and its cache are still the last
    // deploy's until the new one takes over) must not get them: it would be drawn with the old stylesheet, fonts,
    // scripts, modules, translations and emoji map, wrong fonts and system emoji until the next load (Dec 2026).
    // Each page's deploy is read off its ?v= stamp (versionOf, below); such a page gets everything from the network,
    // and this cache only offline. A request that asks for a fresh copy (emoji.js's map, cache: 'no-cache') gets
    // the network first too.
    // The emoji sprite and map are matched by their exact URL, ?v= included; the rest ignore ?v=, so a precached
    // bare URL answers for its ?v= twin of the same deploy.
    const exact = url.pathname.startsWith('/styles/emoji/');
    const cached = () => caches.match(req, { ignoreSearch: !exact });
    const network = (store) => fetch(req, store ? undefined : { cache: 'no-cache' }).then((res) => {
        if (store && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
    });
    event.respondWith(
        Promise.resolve(pageVersions.get(event.clientId)).then((v) => {
            if (v && VERSION !== 'dev' && v !== VERSION) return network(false).catch(() => cached().then((hit) => hit || Promise.reject()));
            if (req.cache === 'no-cache' || req.cache === 'no-store' || req.cache === 'reload') return network(true).catch(() => cached().then((hit) => hit || Promise.reject()));
            return cached().then((hit) => hit || network(true));
        }),
    );
});
