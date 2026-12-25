// build/minify.mjs — the scripts and stylesheets as served: without their comments and spaces.
//
// The sources keep every comment; on the toaster (Toasterbench's 1.6 Mbit/s) the home page's load
// time follows its bytes, and minifying /_site/scripts and /_site/styles took it from 1.49 s to
// 1.32 s (83 KB of them gzipped to 46 KB). esbuild only drops comments and spaces and shortens local
// names: no syntax is rewritten (so no strings are joined or escapes spelled out, see below), no
// top-level name changes (the scripts share the page's globals), and nothing is lowered for older
// browsers. Licence comments (/*! … */) stay.
//
// The Name is never written out (CLAUDE.md): code that must find it builds it at run time. A
// minifier could spell it out of such code, so every file is checked, and the build fails if one
// would hold it where its source didn't.
import fs from 'node:fs/promises';
import path from 'node:path';
import { transform } from 'esbuild';

// Data that tools read as text (build/gt-eval.mjs, build/tl-auto.mjs, the tests): served as it is.
const KEEP = new Set(['scripts/blog/demos/graflect-data.js']);

// Built at run time, like the site's own code does (see CLAUDE.md, "Words").
const NAME = new RegExp(['\\bG' + 'od\\b', '\\bD' + 'ios\\b', '\\bD' + 'eo\\b', 'אלקים'.replace('ק', 'ה')].join('|'), 'i');

async function minify(code, loader, file) {
    const out = (await transform(code, {
        loader, charset: 'utf8', legalComments: 'inline',
        minifyWhitespace: true, minifyIdentifiers: true, minifySyntax: false,
    })).code;
    if (NAME.test(out) && !NAME.test(code)) throw new Error(`minify: ${file} would spell the Name out; leave it unminified`);
    return out;
}

/** A script, minified (theme-loader.js, before it is inlined into every page). */
export const minifyJs = (code, file = 'inline script') => minify(code, 'js', file);

/** Minify every .js under /_site/scripts and .css under /_site/styles, in place. */
export async function minifyAssets(rootDir) {
    let before = 0, after = 0, n = 0;
    const walk = async (dir, ext, loader) => {
        for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) { await walk(full, ext, loader); continue; }
            if (!ent.name.endsWith(ext) || /\.min\./.test(ent.name) || KEEP.has(path.relative(rootDir, full))) continue;
            const code = await fs.readFile(full, 'utf-8');
            const out = await minify(code, loader, path.relative(rootDir, full));
            await fs.writeFile(full, out);
            before += Buffer.byteLength(code); after += Buffer.byteLength(out); n += 1;
        }
    };
    await walk(path.join(rootDir, 'scripts'), '.js', 'js');
    await walk(path.join(rootDir, 'styles'), '.css', 'css');
    console.log(`  → ${n} files, ${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB.`);
}

// A page's comments are notes for whoever edits its source; served, they are bytes every reader downloads (5-6%
// of a page, gzipped). Left alone: anything inside <script>, <style>, <pre>, <textarea>, <template> or <xmp>
// (where "<!--" is text or code), conditional comments, and notes for Claude.
const RAW = /<(script|style|pre|textarea|template|xmp)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENT = /<!--(?!\[|>)([\s\S]*?)-->/g;
export function stripComments(html) {
    let out = '', at = 0;
    const drop = (s) => s.replace(COMMENT, (m, body) => (/note for Claude/i.test(body) ? m : ''));
    for (const m of html.matchAll(RAW)) { out += drop(html.slice(at, m.index)) + m[0]; at = m.index + m[0].length; }
    return out + drop(html.slice(at));
}
/** Every page under /_site without its comments, in place. */
export async function minifyPages(rootDir) {
    let before = 0, after = 0;
    const walk = async (dir) => {
        for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) { await walk(full); continue; }
            if (!ent.name.endsWith('.html')) continue;
            const html = await fs.readFile(full, 'utf-8');
            const out = stripComments(html);
            if (out !== html) await fs.writeFile(full, out);
            before += Buffer.byteLength(html); after += Buffer.byteLength(out);
        }
    };
    await walk(rootDir);
    console.log(`  → pages without their comments: ${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB.`);
}
