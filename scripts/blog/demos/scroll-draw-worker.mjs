// scripts/blog/demos/scroll-draw-worker.mjs: fills what is drawn (scroll-draw.js), and reads and writes files.
import { scrollwork } from '/scripts/acanthus.mjs';
const files = () => import('/scripts/acanthus-files.mjs');
onmessage = async ({ data: d }) => {
    if (d.read !== undefined) { try { const { readDrawing } = await files(); return postMessage({ drawing: readDrawing(d.read) }); } catch (e) { return postMessage({ error: e.message }); } }
    if (d.save) {
      try {
        const { flatten, writeSvg, writeDxf, writeStl, reliefOf, zipped } = await files();
        const { kind, fill, k, o, from, more, inches, tool, plate, name, bare } = d.save, put = ([x, y]) => [(x - o[0]) / k, (y - o[1]) / k];
        const design = scrollwork(fill.rings, { composed: fill.composed, symmetry: fill.symmetry, bloom: fill.bloom, arms: fill.arms, border: fill.border, seed: fill.seed, size: fill.size, detail: Math.max(fill.size / 42, fill.least ?? 0.6), ink: '#000', paper: '#fff' });
        const flat = flatten(design, { put, tool: kind === 'stl' ? 0 : tool }), rings = from?.rings ?? design.plan.rings.map(r => r.map(put)), dxf = () => writeDxf(flat, { from, rings, more: more.map(r => r.map(put)), inches });
        const data = kind === 'svg' ? writeSvg(flat, { from, rings, more: more.map(r => r.map(put)) }) : kind === 'stl' ? writeStl(reliefOf(flat, plate)) : bare ? dxf() : zipped(name + '.dxf', dxf());
        return postMessage({ data, name: name + '.' + (kind === 'dxf' && !bare ? 'zip' : kind) });
      } catch (e) { return postMessage({ error: e.message }); }
    }
    if (d.fill) {
      // What has grown so far, a few times a second: only if it takes long enough to be worth showing.
      let told = performance.now() + 100, fresh = true, bodies = [];
      const grown = f => {
        if (!f) { fresh = true; bodies = []; return; }
        const line = r => 'M' + r.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'z';
        bodies.push(f.pieces ? f : { body: line(f.body) + (f.hole ? line(f.hole) : ''), marks: f.marks?.map(list => list.map(line).join('')) });
        if (performance.now() - told < 150) return;
        postMessage({ n: d.n, grown: bodies, fresh }); told = performance.now(); fresh = false; bodies = [];
      };
      const t = performance.now(), { rings, seed, size, least = 0.6, composed, symmetry, bloom, arms, border, holes, axis } = d.fill;
      try { const { pieces, plan, frame } = scrollwork(rings, { ...(d.show && { grown }), composed, symmetry, bloom, arms, border, ...(holes && { holes }), ...(axis && { axis }), seed, size, detail: Math.max(size / 42, least), ink: 'var(--dark)', paper: 'var(--light)' }); return postMessage({ n: d.n, frame, bloom: plan.bloom, pieces, unit: plan.size / 2500, from: [0, 1].map(k => Math.min(...plan.rings.flat().map(p => p[k]))), rings: plan.rings, ms: performance.now() - t }); }
      catch (e) { return postMessage({ n: d.n, error: e.message }); }
    }
  };
