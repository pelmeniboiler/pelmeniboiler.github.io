// The live demo: a window dragged through a panel of scroll, the scroll making way for it (live() in english-scroll.mjs).
// node build/scroll-demo.mjs out.html [draw]   makes it one page, with everything it needs in it; draw is the other demo, where
// a shape is drawn by hand and filled.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = f => fileURLToPath(new URL(f, import.meta.url));
const worker = `
  import { live, scrollwork } from './english-scroll.mjs';
  let engine = null, set = 0;
  onmessage = ({ data: d }) => {
    if (d.fill) {
      const t = performance.now(), { rings, seed, size } = d.fill;
      try { const { pieces, plan } = scrollwork(rings, { seed, size, detail: Math.max(size / 42, 0.6), ink: 'var(--ink)', paper: 'var(--paper)' }); return postMessage({ n: d.n, pieces, unit: plan.size / 2500, from: [0, 1].map(k => Math.min(...rings.flat().map(p => p[k]))), ms: performance.now() - t }); }
      catch (e) { return postMessage({ n: d.n, error: e.message }); }
    }
    if (d.start) {
      const { W, H, style, seed } = d.start, size = Math.sqrt((W * H) / (style === 'english' ? 83 : 46));
      engine = live([[0, 0], [W, 0], [W, H], [0, H]], { style, seed, size, detail: size / 42, holes: 'plain', ink: 'var(--ink)', paper: 'var(--paper)' });
      set = d.set; const u = engine.home.plan.size / 2500;
      return postMessage({ set, home: engine.home.pieces, outlines: engine.outlines, kin: engine.home.forms.map(f => (f.kind === 'scroll' || !f.parent ? -1 : f.parent.id)), view: [0, 0, W / u, H / u].join(' ') });
    }
    const t = performance.now(), { gone, pieces, outlines } = d.set === set ? engine.around(d.ring) : { gone: [], pieces: [], outlines: [] };
    postMessage({ set: d.set, n: d.n, gone, pieces, outlines, ms: performance.now() - t });
  };`;
const { outputFiles: [{ text }] } = await build({ stdin: { contents: worker, resolveDir: here('.') }, bundle: true, format: 'iife', target: 'es2022', write: false });
const css = readFileSync(here('../styles/pelmeni2025.css'), 'utf8'), cursors = ['default', 'pointer', 'grab', 'grabbing', 'progress', 'crosshair', 'not-allowed'].map(n => css.match(new RegExp(`--cur-${n}: [^\\n]*?(?=;\\s*\\n)`))?.[0]).filter(Boolean).join('; ');
const font = `data:font/woff2;base64,${readFileSync(here('../styles/fonts/slices/FrankRuhl-latin.woff2')).toString('base64')}`;
const page = readFileSync(here(process.argv[3] === 'draw' ? 'scroll-draw.html' : 'scroll-demo.html'), 'utf8').replace('FONT', () => font).replace('CURSORS', () => cursors + ';').replace('ENGINE', () => text.replace(/<\/script/g, '<\\/script'));
writeFileSync(process.argv[2], page);
console.log(`${(page.length / 1024).toFixed(0)} KB, ${cursors.split('--cur-').length - 1} cursors`);
