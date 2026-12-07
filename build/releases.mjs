// build/releases.mjs — what the site takes from her other projects' GitHub releases, pinned in build/releases.json:
// for each, its repo, the release's tag, where its files go in the site, and each file's SHA-256.
//
//   await fetchReleases(outDir)          (build.mjs) every pinned file, checked, copied into the built site
//   node build/releases.mjs bump NAME [TAG]
//                                        pin NAME to TAG (or its latest release): tag and hashes from GitHub
//   node build/releases.mjs latest NAME  print NAME's latest release tag, or nothing if the pin is already it
//
// To try an unreleased build: RELEASES_LOCAL=claude-emoji=../claude-emoji/dist npm run build takes that folder's
// files instead, unchecked (several: comma-separated).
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
    for (const [name, { repo, tag, to, files }] of Object.entries(pins)) {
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
