// build/releases.mjs — what the site takes from her other projects' GitHub releases, pinned in build/releases.json:
// for each, its repo, the release's tag, where its files go in the site, and what they must hash to. Two ways:
//   from GitHub (CLAUDE): the release's files, each pinned by its SHA-256 ("files": { name: sha256 }).
//   through jsDelivr ("via": "jsdelivr"; Standard): files of the repo at the release's tag, served by jsDelivr's CDN.
//     "take" maps a path in the repo (a folder ending in /, or a file) to the folder in the site it goes to; "digest"
//     pins them all at once: the SHA-256 of jsDelivr's list of them (each file's path and SHA-256, a line each, sorted).
//     Each file downloaded is checked against the list, and the list against the digest.
//
//   await fetchReleases(outDir)          (build.mjs) every pinned file, checked, copied into the built site
//   node build/releases.mjs bump NAME [TAG]
//                                        pin NAME to TAG (or its latest release): tag and hashes from GitHub
//   node build/releases.mjs latest NAME  print NAME's latest release tag, or nothing if the pin is already it
//
// To try an unreleased build: RELEASES_LOCAL=claude-emoji=../claude-emoji/dist npm run build takes that folder's
// files instead, unchecked (several: comma-separated); for a jsDelivr one, the repo's checkout
// (RELEASES_LOCAL=standard-flags=../standard-flags).
//
// Files are kept in .cache/releases/<repo>/<tag>/ (gitignored), so they're downloaded once. A file whose hash isn't
// the pinned one fails the build. With GH_TOKEN or GITHUB_TOKEN set, GitHub's API is used (a private repo works, and
// the rate limit is higher), falling back to the public download links if GitHub refuses the token; without one,
// the public links.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PINS = path.join(ROOT, 'build', 'releases.json');
const CACHE = path.join(ROOT, '.cache', 'releases');
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function api(p, accept = 'application/vnd.github+json') {
    const r = await fetch(`https://api.github.com${p}`, { headers: { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) } });
    if (!r.ok) throw new Error(`GitHub ${p}: ${r.status} ${r.statusText}`);
    return accept.includes('json') ? r.json() : Buffer.from(await r.arrayBuffer());
}

async function download(repo, tag, name) {
    if (TOKEN) {
        try {
            const rel = await api(`/repos/${repo}/releases/tags/${tag}`);
            const asset = rel.assets.find((a) => a.name === name);
            if (!asset) throw new Error(`${repo} ${tag} has no ${name}`);
            return await api(`/repos/${repo}/releases/assets/${asset.id}`, 'application/octet-stream');
        } catch (e) {
            // A token GitHub won't take (stale, or a placeholder) mustn't stop a public download.
            if (!/: (401|403|404) /.test(e.message)) throw e;
        }
    }
    const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}${r.status === 404 ? ' (a private repo needs GH_TOKEN)' : ''}`);
    return Buffer.from(await r.arrayBuffer());
}

// --- jsDelivr ---
const JSD = 'https://cdn.jsdelivr.net/gh', JSD_DATA = 'https://data.jsdelivr.com/v1/packages/gh';
async function jsdList(repo, tag, take) {
    const r = await fetch(`${JSD_DATA}/${repo}@${tag}?structure=flat`);
    if (!r.ok) throw new Error(`jsDelivr ${repo}@${tag}: ${r.status} ${r.statusText}${r.status === 404 ? ' (is the repo public, and the tag pushed?)' : ''}`);
    const wanted = (name) => Object.keys(take).some((from) => (from.endsWith('/') ? name.startsWith(from) : name === from));
    const files = (await r.json()).files.map((f) => ({ name: f.name.replace(/^\//, ''), hash: Buffer.from(f.hash, 'base64').toString('hex') }))
        .filter((f) => wanted(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1));
    const digest = sha256(Buffer.from(files.map((f) => `${f.name} ${f.hash}\n`).join('')));
    return { files, digest };
}
const dest = (take, name) => {
    const from = Object.keys(take).find((k) => (k.endsWith('/') ? name.startsWith(k) : name === k));
    return path.join(take[from], from.endsWith('/') ? name.slice(from.length) : path.basename(name));
};
async function jsdFetch(outDir, { repo, tag, take, digest }, log) {
    const { files, digest: got } = await jsdList(repo, tag, take);
    if (got !== digest) throw new Error(`${repo} ${tag}: jsDelivr lists files whose digest is ${got}, but build/releases.json pins ${digest}`);
    const queue = [...files];
    const worker = async () => {
        for (let f; (f = queue.shift());) {
            const cached = path.join(CACHE, repo, tag, f.name);
            let buf = await fs.readFile(cached).catch(() => null);
            if (!buf || sha256(buf) !== f.hash) {
                const url = `${JSD}/${repo}@${tag}/${f.name}`;
                for (let i = 0; ; i++) {
                    const r = await fetch(url).catch((e) => ({ ok: false, status: 0, statusText: e.message }));
                    if (r.ok) { buf = Buffer.from(await r.arrayBuffer()); break; }
                    if (i === 3) throw new Error(`${url}: ${r.status} ${r.statusText}`);
                    await new Promise((d) => setTimeout(d, 1000 * 2 ** i));
                }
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

async function file(repo, tag, name, want) {
    const cached = path.join(CACHE, repo, tag, name);
    let buf = await fs.readFile(cached).catch(() => null);
    if (!buf || sha256(buf) !== want) {
        buf = await download(repo, tag, name);
        const got = sha256(buf);
        if (got !== want) throw new Error(`${repo} ${tag} ${name}: SHA-256 ${got}, but build/releases.json pins ${want}`);
        await fs.mkdir(path.dirname(cached), { recursive: true });
        await fs.writeFile(cached, buf);
    }
    return buf;
}

export async function fetchReleases(outDir, { log = console.log } = {}) {
    const pins = JSON.parse(await fs.readFile(PINS, 'utf8'));
    const local = Object.fromEntries((process.env.RELEASES_LOCAL || '').split(',').filter(Boolean).map((x) => x.split('=')));
    for (const [name, pin] of Object.entries(pins)) {
        const { repo, tag, to, files } = pin;
        if (pin.via === 'jsdelivr') {
            if (local[name]) {   // a checkout of the repo: its files as the pin's take maps them
                const dir = path.resolve(local[name]);
                for (const from of Object.keys(pin.take)) {
                    const src = path.join(dir, from);
                    if (from.endsWith('/')) await fs.cp(src, path.join(outDir, pin.take[from]), { recursive: true });
                    else { await fs.mkdir(path.join(outDir, pin.take[from]), { recursive: true }); await fs.copyFile(src, path.join(outDir, pin.take[from], path.basename(from))); }
                }
                log(`  ${name} from ${dir} (RELEASES_LOCAL, not the pinned ${tag})`);
                continue;
            }
            const n = await jsdFetch(outDir, pin, log);
            log(`  ${name} ${tag} via jsDelivr → ${[...new Set(Object.values(pin.take))].map((t) => `/${t}/`).join(', ')} (${n} files)`);
            continue;
        }
        await fs.mkdir(path.join(outDir, to), { recursive: true });
        if (local[name]) {
            const dir = path.resolve(local[name]);
            for (const f of await fs.readdir(dir)) await fs.copyFile(path.join(dir, f), path.join(outDir, to, f));
            log(`  ${name} from ${dir} (RELEASES_LOCAL, not the pinned ${tag}) → /${to}/`);
            continue;
        }
        for (const [f, want] of Object.entries(files)) await fs.writeFile(path.join(outDir, to, f), await file(repo, tag, f, want));
        log(`  ${name} ${tag} → /${to}/ (${Object.keys(files).length} files)`);
    }
}

async function latest(repo) {
    return (await api(`/repos/${repo}/releases/latest`)).tag_name;
}

const [cmd, name, tagArg] = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}` && cmd) {
    const pins = JSON.parse(await fs.readFile(PINS, 'utf8'));
    const pin = pins[name];
    if (!pin) { console.error(`build/releases.json has no ${name}`); process.exit(1); }
    if (cmd === 'latest') {
        const t = await latest(pin.repo);
        if (t !== pin.tag) console.log(t);
    } else if (cmd === 'bump') {
        const tag = tagArg || await latest(pin.repo);
        if (pin.via === 'jsdelivr') {
            pins[name] = { ...pin, tag, digest: (await jsdList(pin.repo, tag, pin.take)).digest };
            await fs.writeFile(PINS, JSON.stringify(pins, null, 2) + '\n');
            console.log(`${name} pinned to ${tag}`);
            process.exit(0);
        }
        const rel = await api(`/repos/${pin.repo}/releases/tags/${tag}`);
        const files = {};
        for (const a of [...rel.assets].sort((x, y) => (x.name < y.name ? -1 : 1))) {
            // GitHub records each asset's SHA-256; an older asset without one is downloaded and hashed here.
            files[a.name] = a.digest?.startsWith('sha256:') ? a.digest.slice(7) : sha256(await download(pin.repo, tag, a.name));
        }
        pins[name] = { ...pin, tag, files };
        await fs.writeFile(PINS, JSON.stringify(pins, null, 2) + '\n');
        console.log(`${name} pinned to ${tag}`);
    } else { console.error('usage: node build/releases.mjs bump NAME [TAG] | latest NAME'); process.exit(1); }
}
