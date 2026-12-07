// build/releases.mjs — what the site takes from her other projects' releases (build/releases.json): for each, its
// repo and "take", which maps a path in the repo (a folder ending in /, or a file) to the folder in the site it goes
// to. Every build takes each project's latest release (a project's main is its prod: what it releases is ready);
// "tag" in an entry holds one back at that release instead. The files are the repo's at the release's tag (each
// project's CI commits its dist/ before tagging), served by jsDelivr's CDN, each checked against the SHA-256
// jsDelivr lists for it. No GitHub API, so no token or rate limit: the latest tag is where github.com's
// /releases/latest leads.
//
//   await fetchReleases(outDir)          (build.mjs) every file, checked, copied into the built site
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
        const r = await fetch(url).catch((e) => ({ ok: false, status: 0, statusText: e.message }));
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

export async function fetchReleases(outDir, { log = console.log } = {}) {
    const pins = JSON.parse(await fs.readFile(PINS, 'utf8'));
    const local = Object.fromEntries((process.env.RELEASES_LOCAL || '').split(',').filter(Boolean).map((x) => x.split('=')));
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
            continue;
        }
        const tag = await tagOf(pin);
        const n = await jsdFetch(outDir, pin, tag);
        log(`  ${name} ${tag} via jsDelivr → ${where} (${n} files)`);
    }
}

const [cmd, name] = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}` && cmd) {
    const pin = JSON.parse(await fs.readFile(PINS, 'utf8'))[name];
    if (cmd !== 'latest' || !pin) { console.error(pin ? 'usage: node build/releases.mjs latest NAME' : `build/releases.json has no ${name}`); process.exit(1); }
    console.log(await tagOf(pin));
}
