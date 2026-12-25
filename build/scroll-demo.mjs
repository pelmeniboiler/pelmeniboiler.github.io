// The live demo: a window dragged through a panel of scroll, the scroll making way for it (live() in english-scroll.mjs).
// node build/scroll-demo.mjs out.html [draw|article|automaton]   makes it one page, with everything it needs in it; draw is another demo,
// where a shape is drawn by hand and filled, article is a page of text with scroll for its border and
// its ornaments, and automaton is scroll that grows by itself, cell by cell (scroll-automaton.mjs).
// Her heading font comes with the built site, so npm run build comes first.
import { build } from 'esbuild';
import { openSync } from 'fontkit';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = f => fileURLToPath(new URL(f, import.meta.url));
const worker = `
  import { live, scrollwork } from './english-scroll.mjs';
  import { readDrawing, flatten, writeSvg, writeDxf, writeStl, reliefOf, zipped } from './scroll-files.mjs';
  let engine = null, set = 0;
  onmessage = ({ data: d }) => {
    if (d.read !== undefined) { try { return postMessage({ drawing: readDrawing(d.read) }); } catch (e) { return postMessage({ error: e.message }); } }
    if (d.save) {
      try {
        const { kind, fill, k, o, from, more, inches, tool, plate, name, bare } = d.save, put = ([x, y]) => [(x - o[0]) / k, (y - o[1]) / k];
        const design = scrollwork(fill.rings, { composed: fill.composed, symmetry: fill.symmetry, bloom: fill.bloom, arms: fill.arms, border: fill.border, seed: fill.seed, size: fill.size, detail: Math.max(fill.size / 42, fill.least ?? 0.6), ink: '#000', paper: '#fff' });
        const flat = flatten(design, { put, tool: kind === 'stl' ? 0 : tool }), rings = from?.rings ?? design.plan.rings.map(r => r.map(put)), dxf = () => writeDxf(flat, { from, rings, more: more.map(r => r.map(put)), inches });
        const data = kind === 'svg' ? writeSvg(flat, { from, rings, more: more.map(r => r.map(put)) }) : kind === 'stl' ? writeStl(reliefOf(flat, plate)) : bare ? dxf() : zipped(name + '.dxf', dxf());
        return postMessage({ data, name: name + '.' + (kind === 'dxf' && !bare ? 'zip' : kind) });
      } catch (e) { return postMessage({ error: e.message }); }
    }
    if (d.fill) {
      const t = performance.now(), { rings, seed, size, least = 0.6, composed, symmetry, bloom, arms, border, holes, axis } = d.fill;
      try { const { pieces, plan, frame } = scrollwork(rings, { composed, symmetry, bloom, arms, border, ...(holes && { holes }), ...(axis && { axis }), seed, size, detail: Math.max(size / 42, least), ink: 'var(--ink)', paper: 'var(--paper)' }); return postMessage({ n: d.n, frame, bloom: plan.bloom, pieces, unit: plan.size / 2500, from: [0, 1].map(k => Math.min(...plan.rings.flat().map(p => p[k]))), rings: plan.rings, ms: performance.now() - t }); }
      catch (e) { return postMessage({ n: d.n, error: e.message }); }
    }
    if (d.start) {
      const { W, H, seed } = d.start, size = Math.sqrt((W * H) / 83);
      engine = live([[0, 0], [W, 0], [W, H], [0, H]], { seed, size, detail: size / 42, holes: 'plain', ink: 'var(--ink)', paper: 'var(--paper)' });
      set = d.set; const u = engine.home.plan.size / 2500;
      return postMessage({ set, home: engine.home.pieces, outlines: engine.outlines, kin: engine.home.forms.map(f => (f.kind === 'scroll' || !f.parent ? -1 : f.parent.id)), view: [0, 0, W / u, H / u].join(' ') });
    }
    const t = performance.now(), { gone, pieces, outlines } = d.set === set ? engine.around(d.ring) : { gone: [], pieces: [], outlines: [] };
    postMessage({ set: d.set, n: d.n, gone, pieces, outlines, ms: performance.now() - t });
  };`;
const { outputFiles: [{ text }] } = await build({ stdin: { contents: process.argv[3] === 'automaton' ? `export * from './scroll-automaton.mjs';` : worker, resolveDir: here('.') }, bundle: true, format: 'iife', globalName: 'automaton', target: 'es2022', write: false });
const css = readFileSync(here('../styles/pelmeni2025.css'), 'utf8'), cursors = ['default', 'pointer', 'grab', 'grabbing', 'progress', 'crosshair', 'not-allowed', 'text'].map(n => css.match(new RegExp(`--cur-${n}: [^\\n]*?(?=;\\s*\\n)`))?.[0]).filter(Boolean).join('; ');
const font = `data:font/woff2;base64,${readFileSync(here('../styles/fonts/slices/FrankRuhl-latin.woff2')).toString('base64')}`;
const heading = `data:font/woff2;base64,${readFileSync(here('../_site/styles/fonts/Selyodka.woff2')).toString('base64')}`;
// The letter the article opens with, as an outline, at its heaviest: scroll is grown round it.
const initial = () => {
  const { path, bbox: b } = openSync(here('../styles/fonts/FrankRuhl.ttf')).getVariation({ wght: 900 }).glyphForCodePoint('L'.codePointAt(0)), k = 1 / Math.max(b.maxX - b.minX, b.maxY - b.minY);
  return path.commands.map(({ command, args }) => ({ moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' })[command] + args.map((v, i) => +((i % 2 ? (b.maxY + b.minY) / 2 - v : v - (b.maxX + b.minX) / 2) * k).toFixed(4)).join(' ')).join('');
};
const page = readFileSync(here({ draw: 'scroll-draw.html', article: 'scroll-article.html', automaton: 'scroll-automaton.html' }[process.argv[3]] ?? 'scroll-demo.html'), 'utf8').replace('HEADING', () => heading).replace('INITIAL', initial).replace('FONT', () => font).replace('CURSORS', () => cursors + ';').replace('ENGINE', () => text.replace(/<\/script/g, '<\\/script'));
writeFileSync(process.argv[2], page);
console.log(`${(page.length / 1024).toFixed(0)} KB, ${cursors.split('--cur-').length - 1} cursors`);
