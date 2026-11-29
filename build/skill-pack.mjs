// build/skill-pack.mjs — refresh the pelmeni-theme skill (.claude/skills/pelmeni-theme/)
// from the site's own sources, so artifacts other Claudes make keep matching the site.
//
//   assets/theme.css  ← assets/theme.src.css + the palettes and cursors in styles/pelmeni2025.css
//   assets/theme.js   ← scripts/native.js + scripts/tooltip.js, verbatim
//   pelmeni-theme.zip ← the folder, ready to upload as a skill (only with --zip)
//
// Usage:  npm run skill        (add -- --zip for the upload bundle)

import { promises as fs } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = process.cwd();
const SKILL = path.join(ROOT, '.claude/skills/pelmeni-theme');
const css = await fs.readFile(path.join(ROOT, 'styles/pelmeni2025.css'), 'utf8');

// The colour themes that are real palettes, not gimmicks (win98, glass, y2k, wordart, plastilin,
// zikit and funky draw chrome or colours a single page can't honestly copy).
const PALETTES = ['champagne', 'bubblegum', 'techelet', 'zelyonny', 'akai', 'rindswurst', 'tapuz', 'moroz'];

const block = (sel) => {
    const m = css.match(new RegExp(`${sel.replace(/[.*]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
    if (!m) throw new Error(`no ${sel} block in pelmeni2025.css`);
    return m[1];
};
const prop = (body, p) => (body.match(new RegExp(`${p}\\s*:\\s*([^;]+);`)) || [])[1]?.trim();

const palettes = PALETTES.map((name) => {
    const b = block(`:root.${name}-mode`);
    const [bg, text, border, accent] = ['bg', 'text', 'border', 'accent'].map((k) => prop(b, `--theme-${k}-color`));
    if (!bg || !text || !border || !accent) throw new Error(`incomplete palette: ${name}`);
    return `:root[data-theme="${name}"] { --bg-color: ${bg}; --win-bg-color: ${bg}; --text-color: ${text}; --border-color: ${border}; ` +
        `--inv-bg-color: ${border}; --inv-text-color: ${bg}; --link-hover-bg: ${accent}; --link-hover-color: ${bg}; --accent-color: ${accent}; color-scheme: light; }`;
});
palettes.push(`${PALETTES.map((n) => `:root[data-theme="${n}"] ::selection`).join(',\n')} { background: var(--accent-color); color: var(--bg-color); }`);

// The generated cursor blocks, re-keyed from the site's classes to data-theme.
const gen = (css.match(/\/\*CURSORS:START[^\n]*\n([\s\S]*?)\/\*CURSORS:END\*\//) || [])[1];
if (!gen) throw new Error('no CURSORS block in pelmeni2025.css');
const curBlock = (sel) => {
    const m = gen.match(new RegExp(`^${sel.replace(/[.*]/g, '\\$&')} \\{\\n([\\s\\S]*?)\\n\\}`, 'm'));
    if (!m) throw new Error(`no cursors for ${sel}`);
    return m[1];
};
const cursors = [
    `:root {\n${curBlock(':root')}\n}`,
    `@media (prefers-color-scheme: dark) {\n:root:not([data-theme="light"]) {\n${curBlock(':root.dark-mode')}\n}\n}`,
    `:root[data-theme="dark"] {\n${curBlock(':root.dark-mode')}\n}`,
    ...PALETTES.map((n) => `:root[data-theme="${n}"] {\n${curBlock(`:root.${n}-mode`)}\n}`),
];

const fill = (src, tag, body) => src.replace(new RegExp(`/\\*${tag}:START\\*/[\\s\\S]*?/\\*${tag}:END\\*/`), `/*${tag}:START*/\n${body}\n/*${tag}:END*/`);
let theme = await fs.readFile(path.join(SKILL, 'assets/theme.src.css'), 'utf8');
theme = fill(theme, 'PALETTES', palettes.join('\n'));
theme = fill(theme, 'CURSORS', cursors.join('\n'));
await fs.writeFile(path.join(SKILL, 'assets/theme.css'), theme);

const js = ['native.js', 'tooltip.js'];
const parts = await Promise.all(js.map((f) => fs.readFile(path.join(ROOT, 'scripts', f), 'utf8')));
await fs.writeFile(path.join(SKILL, 'assets/theme.js'),
    `// pelmeni-theme: the site's own dialogs, select menus, file buttons, calendar and tooltips.\n` +
    `// Copied verbatim from ${js.map((f) => `scripts/${f}`).join(' and ')} by build/skill-pack.mjs; do not edit here.\n\n` +
    parts.join('\n'));

console.log(`✅ pelmeni-theme: theme.css (${palettes.length - 1} palettes, ${cursors.length} cursor sets), theme.js`);

if (process.argv.includes('--zip')) {
    const zip = path.join(SKILL, 'pelmeni-theme.zip');
    await fs.rm(zip, { force: true });
    execFileSync('zip', ['-qr', zip, 'pelmeni-theme', '-x', 'pelmeni-theme/pelmeni-theme.zip', 'pelmeni-theme/assets/theme.src.css'], { cwd: path.dirname(SKILL) });
    console.log(`📦 ${path.relative(ROOT, zip)}`);
}
