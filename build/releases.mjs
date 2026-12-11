// build/releases.mjs — what the site takes from her other projects' releases (build/releases.json): for each, its
// repo and "take", which maps a path in the repo (a folder ending in /, or a file) to the folder in the site it goes
// to. Every build takes each project's latest release (a project's main is its prod: what it releases is ready);
// "tag" in an entry holds one back at that release instead. The files are the repo's at the release's tag (each
// project's CI commits its dist/ before tagging), served by jsDelivr's CDN, each checked against the SHA-256
// jsDelivr lists for it. No GitHub API, so no token or rate limit: the latest tag is where github.com's
// /releases/latest leads.
//
//   await fetchReleases(outDir)          (build.mjs) every file, checked, copied into the built site; returns what the
//                                        release widgets in posts show (see releaseInfo)
//   node build/releases.mjs latest NAME  print the release NAME's files would come from
//
// To try an unreleased build: RELEASES_LOCAL=standard-flags=../standard-flags npm run build takes the files from
// that checkout instead, unchecked (several: comma-separated).
//
// Files are kept in .cache/releases/<repo>/<tag>/ (gitignored), so they're downloaded once.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PINS = path.join(ROOT, 'build', 'releases.json');
const CACHE = path.join(ROOT, '.cache', 'releases');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');


const JSD = 'https://cdn.jsdelivr.net/gh', JSD_DATA = 'https://data.jsdelivr.com/v1/packages/gh';
// A fetch, tried again on a network error or a 5xx (jsDelivr can be slow to list a tag it has just seen).
async function retried(url) {
    for (let i = 0; ; i++) {
        const r = await fetch(url, { signal: AbortSignal.timeout(30000) }).catch((e) => ({ ok: false, status: 0, statusText: e.message }));
        if (r.ok || (r.status && r.status < 500) || i === 4) return r;
        await new Promise((d) => setTimeout(d, 1500 * 2 ** i));
    }
}
async function jsdList(repo, tag, take) {
    const r = await retried(`${JSD_DATA}/${repo}@${tag}?structure=flat`);
    if (!r.ok) throw new Error(`jsDelivr ${repo}@${tag}: ${r.status} ${r.statusText}${r.status === 404 ? ' (is the repo public, and the tag pushed?)' : ''}`);
    const wanted = (name) => Object.keys(take).some((from) => (from.endsWith('/') ? name.startsWith(from) : name === from));
    const files = (await r.json()).files.map((f) => ({ name: f.name.replace(/^\//, ''), hash: Buffer.from(f.hash, 'base64').toString('hex') }))
        .filter((f) => wanted(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1));
    if (!files.length) throw new Error(`jsDelivr ${repo}@${tag}: none of ${Object.keys(take).join(', ')}`);
    return files;
}
const dest = (take, name) => {
    const from = Object.keys(take).find((k) => (k.endsWith('/') ? name.startsWith(k) : name === k));
    return path.join(take[from], from.endsWith('/') ? name.slice(from.length) : path.basename(name));
};
async function jsdFetch(outDir, { repo, take }, tag) {
    const files = await jsdList(repo, tag, take);
    const queue = [...files];
    const worker = async () => {
        for (let f; (f = queue.shift());) {
            const cached = path.join(CACHE, repo, tag, f.name);
            let buf = await fs.readFile(cached).catch(() => null);
            if (!buf || sha256(buf) !== f.hash) {
                const url = `${JSD}/${repo}@${tag}/${f.name}`;
                const r = await retried(url);
                if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
                buf = Buffer.from(await r.arrayBuffer());
                if (sha256(buf) !== f.hash) throw new Error(`${repo} ${tag} ${f.name}: not the SHA-256 jsDelivr lists`);
                await fs.mkdir(path.dirname(cached), { recursive: true });
                await fs.writeFile(cached, buf);
            }
            const to = path.join(outDir, dest(take, f.name));
            await fs.mkdir(path.dirname(to), { recursive: true });
            await fs.writeFile(to, buf);
        }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    return files.length;
}

async function latest(repo) {
    const url = `https://github.com/${repo}/releases/latest`;
    const r = await fetch(url, { method: 'HEAD', redirect: 'manual' });
    const tag = (r.headers.get('location') || '').match(/\/releases\/tag\/([^/?#]+)$/);
    if (!tag) throw new Error(`${url}: ${r.status}, no release to take${r.status === 404 ? ' (is the repo public?)' : ''}`);
    return decodeURIComponent(tag[1]);
}
const tagOf = (pin) => pin.tag || latest(pin.repo);

// What a post's release widget (<figure class="release" data-release="NAME">, build.mjs bakeReleases) shows: the
// release taken, when it was published, and the latest commit on main. From github.com's Atom feeds, which are pages
// like /releases/latest (no API, no token). Best effort: a feed that can't be read leaves its line out of the widget
// and the build goes on.
const unxml = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const atomEntries = (xml) => [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    title: unxml((e.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || '').trim(),
    updated: (e.match(/<updated>([^<]+)<\/updated>/) || [])[1] || '',
    href: unxml((e.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/) || e.match(/<link[^>]*href="([^"]+)"/) || [])[1] || ''),
}));
async function atom(url) {
    const r = await retried(url);
    if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
    return atomEntries(await r.text());
}
export async function releaseInfo(repo, tag, { log = console.log } = {}) {
    const info = { repo, url: `https://github.com/${repo}`, tag: tag || null };
    try {
        const rel = await atom(`https://github.com/${repo}/releases.atom`);
        const e = (tag && rel.find((x) => decodeURIComponent(x.href.split('/releases/tag/')[1] || '') === tag)) || (!tag && rel[0]);
        if (e) { info.tag = decodeURIComponent(e.href.split('/releases/tag/')[1] || '') || e.title; info.date = e.updated; }
    } catch (e) { log(`  ${repo}: no release date (${e.message})`); }
    if (info.tag) info.release = `https://github.com/${repo}/releases/tag/${encodeURIComponent(info.tag)}`;
    try {
        const [c] = await atom(`https://github.com/${repo}/commits/main.atom`);
        const sha = (c?.href.match(/\/commit\/([0-9a-f]{7,40})/) || [])[1];
        if (sha) info.commit = { sha, url: c.href, message: c.title.split('\n')[0].trim(), date: c.updated };
    } catch (e) { log(`  ${repo}: no last commit (${e.message})`); }
    return info;
}

export async function fetchReleases(outDir, { log = console.log } = {}) {
    const pins = JSON.parse(await fs.readFile(PINS, 'utf8'));
    const local = Object.fromEntries((process.env.RELEASES_LOCAL || '').split(',').filter(Boolean).map((x) => x.split('=')));
    const infos = {};
    for (const [name, pin] of Object.entries(pins)) {
        const where = [...new Set(Object.values(pin.take))].map((t) => `/${t}/`).join(', ');
        if (local[name]) {   // a checkout of the repo: its files as the entry's take maps them
            const dir = path.resolve(local[name]);
            for (const from of Object.keys(pin.take)) {
                const src = path.join(dir, from);
                if (from.endsWith('/')) await fs.cp(src, path.join(outDir, pin.take[from]), { recursive: true });
                else { await fs.mkdir(path.join(outDir, pin.take[from]), { recursive: true }); await fs.copyFile(src, path.join(outDir, pin.take[from], path.basename(from))); }
            }
            log(`  ${name} from ${dir} (RELEASES_LOCAL, not a release) → ${where}`);
            infos[name] = await releaseInfo(pin.repo, null, { log });   // the widget still shows the published release
            continue;
        }
        let tag = await tagOf(pin), n;
        try { n = await jsdFetch(outDir, pin, tag); } catch (e) {
            // jsDelivr can take a while to list a release it has just seen (or be down for new ones): rather than
            // stop every build, take the newest earlier release it can list, and the new one at a later build.
            // A pinned tag is never swapped.
            if (pin.tag) throw e;
            const older = (await atom(`https://github.com/${pin.repo}/releases.atom`).catch(() => []))
                .map((x) => decodeURIComponent(x.href.split('/releases/tag/')[1] || '')).filter((t) => t && t !== tag);
            for (const t of older) {
                try { n = await jsdFetch(outDir, pin, t); } catch { continue; }
                log(`  ⚠ ${name} ${tag}: ${e.message}; took ${t} instead, ${tag} comes with a later build`);
                tag = t; break;
            }
            if (!n) throw e;
        }
        log(`  ${name} ${tag} via jsDelivr → ${where} (${n} files)`);
        infos[name] = await releaseInfo(pin.repo, tag, { log });
    }
    return infos;
}

const [cmd, name] = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}` && cmd) {
    const pin = JSON.parse(await fs.readFile(PINS, 'utf8'))[name];
    if (cmd !== 'latest' || !pin) { console.error(pin ? 'usage: node build/releases.mjs latest NAME' : `build/releases.json has no ${name}`); process.exit(1); }
    console.log(await tagOf(pin));
}
