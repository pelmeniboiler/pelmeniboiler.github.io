// scripts/blog/demos/scroll-draw.js: a shape drawn by hand (or its corners tapped out, or read from an SVG or DXF) and
// filled with ACANTHUS's scroll as it changes, then saved as an SVG, a DXF or an STL. In the ACANTHUS post; from the draw
// demo in pelmeniboiler/acanthus. The drawing is made in workers (scroll-draw-worker.mjs), once the demo is on screen.
// Its colours are var(--dark) and var(--light) (article.css, .scroll-draw), so the leaves are bright in every theme.
document.addEventListener('modulesLoaded', () => document.querySelectorAll('.scroll-draw').forEach((root) => {
  // A button's words, and the words for what it's set to, as the page has them: data-words="auto=Bloom: auto|yes=…".
  const word = (id, value) => Object.fromEntries((root.querySelector(`[data-is="${id === 'edge' ? 'edging' : id}"]`).dataset.words || '').split('|').map((w) => w.split('=')))[value] ?? value;
  const start = () => {

  const $ = id => root.querySelector(`[data-is="${id}"]`), sheet = $('sheet'), lines = $('lines'), scroll = $('scroll'), told = $('told');
  const hire = () => new Worker('/scripts/blog/demos/scroll-draw-worker.mjs', { type: 'module' });
  const crew = Array.from({ length: Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)) }, () => ({ w: hire(), busy: false }));
  const EDGES = ['none', 'vine', 'laurel', 'rope', 'wave', 'braid'], LEVELS = [14, 26, 49, 100, 200];
  // A shape is { pts, corners }: corners if it was tapped out, and so can be pulled about by them.
  let shapes = [], corners = [], stroke = null, down = null, border = true, planned = true, mirrored = false, bloom = 'auto', edging = 'none', arms = 0, level = 2, seed = 1, asked = 0, shown = 0, wanted = false, example = true;

  // Sizes. scale is how many of the sheet's points make a millimetre, and origin where the file's 0, 0 lies on it. drawing is the file that was opened, if one was.
  const MM = 25.4, sizes = { tool: 0.1, thick: 3, deep: 0.8, edge: 0.4 };
  let scale = 0, origin = [0, 0], drawing = null, filename = 'scroll', inches = false, sunk = false, soft = true;

  const area = pts => Math.abs(pts.reduce((a, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return a + x * v - u * y; }, 0) / 2);
  const d = (pts, shut = true) => pts.length ? 'M' + pts.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L') + (shut ? 'Z' : '') : '';
  // The points a hand-drawn line can do without.
  const light = (pts, off) => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts.at(-1), l = Math.hypot(bx - ax, by - ay);
    let far = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) { const [x, y] = pts[i], e = l < 1e-6 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / l; if (e > far) { far = e; at = i; } }
    return far > off ? [...light(pts.slice(0, at + 1), off).slice(0, -1), ...light(pts.slice(at), off)] : [pts[0], pts.at(-1)];
  };

  const draw = () => {
    let s = '';
    if (border) s += `<g class="edges">${shapes.map(q => `<path d="${d(q.pts)}"/>`).join('')}</g>`;
    if (border) shapes.forEach((q, i) => {
      if (q.corners) q.pts.forEach(([x, y], j) => { s += `<g tabindex="0" role="button" aria-label="Corner ${j + 1}: move it with the arrow keys" data-i="${i}" data-j="${j}"><rect class="reach" x="${x - 20}" y="${y - 20}" width="40" height="40"/><rect class="grip" x="${x - 5}" y="${y - 5}" width="10" height="10"/></g>`; });
    });
    if (stroke) s += `<path class="open" d="${d(stroke, false)}"/>`;
    if (corners.length) s += `<path class="open" d="${d(corners, false)}"/>` + corners.map(([x, y], i) => `<rect${i ? '' : ' class="first"'} x="${x - 5}" y="${y - 5}" width="10" height="10"/>`).join('');
    lines.innerHTML = s;
    $('border').setAttribute('aria-pressed', border);
    $('undo').disabled = $('clear').disabled = !shapes.length && !corners.length;
    $('mirrored').disabled = $('bloom').disabled = !planned; $('bloom').textContent = word('bloom', bloom); $('edging').textContent = word('edge', edging);
    const still = !planned || bloom === 'no'; $('fewer').disabled = still || !arms; $('more').disabled = still || arms === 12; $('arms').textContent = still ? '' : arms || '∗';
    measure();
    $('again').disabled = !shapes.length; $('finer').disabled = level === LEVELS.length - 1; $('bolder').disabled = level === 0;
  };

  const extent = () => { const p = shapes.flatMap(q => q.pts); return [0, 1].map(k => p.reduce((a, q) => Math.max(a, q[k]), -Infinity) - p.reduce((a, q) => Math.min(a, q[k]), Infinity)); };
  const shows = mm => String(+(inches ? mm / MM : mm).toFixed(inches ? 3 : 2)), unit = () => (inches ? 'in' : 'mm');
  function measure() {
    const any = shapes.length > 0;
    if (any && !scale) scale = extent()[0] / 100;
    const [w, h] = any ? extent().map(v => v / scale) : [0, 0], put = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
    put('wide', any ? shows(w) : ''); $('tall').textContent = any ? `× ${shows(h)}` : ''; $('wide').disabled = !any;
    for (const id in sizes) put(id, shows(sizes[id]));
    for (const e of root.querySelectorAll('.unit')) e.textContent = unit();
    $('mm').setAttribute('aria-pressed', !inches); $('inch').setAttribute('aria-pressed', inches); $('raised').setAttribute('aria-pressed', !sunk); $('sunk').setAttribute('aria-pressed', sunk); $('rounded').setAttribute('aria-pressed', soft); $('chamfered').setAttribute('aria-pressed', !soft);
    for (const id of ['svg', 'dxf', 'stl']) $(id).disabled = !any || saving;
  }

  const request = () => {
    const rings = shapes.map(q => q.pts), whole = Math.max(...rings.map(area)), size = Math.max(14, Math.sqrt(whole / LEVELS[level]));
    return { rings, seed, size, least: Math.min(size / 16, Math.max(0.6, sizes.tool * (scale || 1) * 1.7)), composed: planned, symmetry: mirrored ? 'mirror' : 'any', bloom: { auto: undefined, yes: true, no: false }[bloom], arms: bloom === 'no' ? 0 : arms, border: edging };
  };
  const send = () => {
    const c = wanted && crew.find(c => !c.busy);
    if (!c) return;
    wanted = false; c.busy = true;
    c.w.postMessage({ n: ++asked, fill: request(), show: !down && !document.documentElement.classList.contains('eink-mode') });
  };
  const fill = () => {
    draw();
    if (!shapes.length) { shown = ++asked; wanted = false; scroll.innerHTML = ''; root.removeAttribute('aria-busy'); told.textContent = ''; return; }
    root.setAttribute('aria-busy', 'true'); wanted = true; send();
  };
  let growing = 0;
  for (const c of crew) {
    c.w.onmessage = ({ data: m }) => {
      if (m.grown) { // on the way: where each form stands, before it is engraved. The last one drawn stays until there is something of the next.
        if (m.n !== asked || wanted || down) return;
        if (m.fresh || growing !== m.n) scroll.textContent = '';
        growing = m.n;
        const draw = (name, d) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'path'); e.setAttribute('class', name); e.setAttribute('d', d); scroll.append(e); };
        for (const f of m.grown) {
          if (f.pieces) { const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('transform', `translate(${f.from}) scale(${f.unit})`); g.innerHTML = f.pieces.join(''); scroll.append(g); continue; }
          draw('grown', f.body); for (const d of f.marks ?? []) draw('cut', d);
        }
        return;
      }
      c.busy = false;
      if (m.n > shown && !(growing > m.n)) { // nor one from before what is growing now
        shown = m.n;
        scroll.innerHTML = m.error ? '' : `<g transform="translate(${m.from}) scale(${m.unit})">${m.frame}${m.pieces.join('')}</g>`;
        // Where shapes cross, the line runs round what is left of them.
        const edges = lines.querySelector('.edges'); if (edges && m.rings && m.n === asked && !wanted) edges.innerHTML = m.rings.map(r => `<path d="${d(r)}"/>`).join('');
        told.textContent = m.error ? (/area|size|room/.test(m.error) ? 'That one is too small to fill.' : `That one could not be filled: ${m.error}`) : `${m.pieces.length} forms, ${(m.ms / 1000).toFixed(1)} s`;
      }
      if (shown === asked && !wanted) root.removeAttribute('aria-busy');
      send();
    };
    c.w.onerror = e => { told.textContent = `Something went wrong: ${e.message}`; };
  }

  const add = shape => {
    if (area(shape.pts) < 400) { told.textContent = 'That one is too small to fill.'; return draw(); }
    if (example) { shapes = []; example = false; scroll.innerHTML = ''; }
    if (!shapes.length) { drawing = null; origin = [0, 0]; filename = 'scroll'; }
    shapes.push(shape); fill();
  };
  const close = () => { const pts = corners; corners = []; if (pts.length > 2) add({ pts, corners: true }); else draw(); };
  const place = e => { const b = sheet.getBoundingClientRect(); return [Math.max(4, Math.min(b.width - 4, e.clientX - b.left)), Math.max(4, Math.min(b.height - 4, e.clientY - b.top))]; };
  sheet.addEventListener('pointerdown', e => {
    if (down || e.button) return;
    const p = place(e), g = corners.length ? null : e.target.closest('g[data-i]');
    down = { id: e.pointerId, p, grip: g && [+g.dataset.i, +g.dataset.j] }; sheet.setPointerCapture(e.pointerId);
  });
  sheet.addEventListener('pointermove', e => {
    if (!down || e.pointerId !== down.id) return;
    const p = place(e);
    if (down.grip) { example = false; shapes[down.grip[0]].pts[down.grip[1]] = p; return fill(); }
    if (!stroke && !corners.length && Math.hypot(p[0] - down.p[0], p[1] - down.p[1]) > 8) stroke = [down.p];
    if (stroke) { for (const q of e.getCoalescedEvents?.() ?? []) stroke.push(place(q)); stroke.push(p); draw(); }
  });
  sheet.addEventListener('pointerup', e => {
    if (!down || e.pointerId !== down.id) return;
    const { grip } = down; down = null;
    if (grip) return;
    if (stroke) { const pts = light(stroke, 0.4); stroke = null; return add({ pts }); }
    const p = place(e), near = q => q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 18;
    if (corners.length > 2 && (near(corners[0]) || near(corners.at(-1)))) return close();
    if (!near(corners.at(-1))) corners.push(p);
    draw();
  });
  sheet.addEventListener('pointercancel', () => { down = stroke = null; draw(); });
  lines.addEventListener('keydown', e => {
    const g = e.target.closest('g[data-i]'), by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!g || !by) return;
    e.preventDefault(); example = false;
    const { i, j } = g.dataset, p = shapes[i].pts[j]; shapes[i].pts[j] = [p[0] + by[0] * 8, p[1] + by[1] * 8];
    fill(); lines.querySelector(`g[data-i="${i}"][data-j="${j}"]`).focus();
  });
  const undo = () => { if (corners.length) { corners.pop(); draw(); } else if (shapes.length) { if (shapes.at(-1).file) { shapes = []; drawing = null; } else shapes.pop(); example = false; fill(); } };
  root.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') e.target.blur(); return; }
    if (e.key === 'Escape' && !$('files').hidden) { e.stopPropagation(); toggle(false); }
    else if (e.key === 'Escape' && (corners.length || stroke)) { corners = []; stroke = down = null; draw(); }
    else if (e.key === 'Enter' && corners.length > 2 && e.target.tagName !== 'BUTTON') close();
    else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); }
  });
  $('border').onclick = () => { border = !border; draw(); };
  $('planned').onclick = () => { planned = !planned; $('planned').setAttribute('aria-pressed', planned); fill(); };
  $('mirrored').onclick = () => { mirrored = !mirrored; $('mirrored').setAttribute('aria-pressed', mirrored); fill(); };
  const after = (all, now) => all[(all.indexOf(now) + 1) % all.length];
  $('bloom').onclick = () => { bloom = after(['auto', 'yes', 'no'], bloom); fill(); };
  $('edging').onclick = () => { edging = after(EDGES, edging); fill(); };
  // From as many as suit, by none, to three and up.
  $('more').onclick = () => { arms = arms ? arms + 1 : 3; fill(); };
  $('fewer').onclick = () => { arms = arms > 3 ? arms - 1 : 0; fill(); };
  $('finer').onclick = () => { level++; fill(); };
  $('bolder').onclick = () => { level--; fill(); };
  $('again').onclick = () => { seed++; fill(); };
  $('undo').onclick = undo;
  $('clear').onclick = () => { drawing = null; shapes = []; corners = []; example = false; fill(); };

  // ---- Files ----
  let saving = false, files = null;
  const said = t => { $('said').textContent = t; };
  const toggle = (show = $('files').hidden) => { $('files').hidden = !show; $('panel').setAttribute('aria-expanded', show); $('panel').setAttribute('aria-pressed', show); if (!show) $('panel').focus(); };
  $('panel').onclick = () => toggle(); $('shut').onclick = () => toggle(false);
  const ask = m => new Promise((yes, no) => { const clerk = files ||= hire(); clerk.onmessage = ({ data }) => (data.error ? no(new Error(data.error)) : yes(data)); clerk.onerror = e => no(new Error(e.message)); clerk.postMessage(m); });

  const lay = () => { // the drawing on the sheet, as large as it goes
    const { width: W, height: H } = sheet.getBoundingClientRect(), p = drawing.rings.flat(), lo = k => p.reduce((a, q) => Math.min(a, q[k]), Infinity), hi = k => p.reduce((a, q) => Math.max(a, q[k]), -Infinity), [x, y, w, h] = [lo(0), lo(1), hi(0) - lo(0), hi(1) - lo(1)];
    scale = Math.min((W * 0.92) / w, (H * 0.92) / h); origin = [W / 2 - (x + w / 2) * scale, H / 2 - (y + h / 2) * scale];
    shapes = drawing.rings.map(r => { const q = r.map(([u, v]) => [u * scale + origin[0], v * scale + origin[1]]); return { pts: light([...q, q[0]], 0.05).slice(0, -1), file: true }; }).filter(q => q.pts.length > 2);
  };
  const take = async file => {
    if (!file) return;
    if (saving) return said('One moment: a file is still being made.');
    toggle(true); saving = true; said(`Reading ${file.name}…`); measure();
    try {
      drawing = (await ask({ read: await file.text() })).drawing; filename = file.name.replace(/\.\w+$/, '') || 'scroll'; example = false; corners = []; stroke = null; lay();
      said(drawing.notes.join(' '));
    } catch (e) { said(e.message); }
    saving = false; fill();
  };
  $('open').onclick = () => $('file').click();
  $('file').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
  sheet.addEventListener('dragover', e => { e.preventDefault(); sheet.classList.add('over'); });
  sheet.addEventListener('dragleave', () => { sheet.classList.remove('over'); });
  sheet.addEventListener('drop', e => { e.preventDefault(); sheet.classList.remove('over'); take(e.dataTransfer.files[0]); });

  const typed = id => { const v = parseFloat($(id).value.replace(',', '.')); return v > 0 ? (inches ? v * MM : v) : null; };
  $('wide').onchange = () => {
    const w = typed('wide'), now = extent()[0] / scale;
    if (w && Math.abs(w / now - 1) > 1e-4) {
      scale *= now / w;
      if (drawing) { const f = w / now; drawing.mm *= f; drawing.sure = true; drawing.rings = drawing.rings.map(r => r.map(p => p.map(v => v * f))); }
    }
    $('wide').blur(); fill();
  };
  for (const id in sizes) $(id).onchange = () => { const v = typed(id); if (v) sizes[id] = v; $(id).blur(); if (id === 'tool') fill(); else measure(); };
  $('mm').onclick = () => { inches = false; measure(); }; $('inch').onclick = () => { inches = true; measure(); };
  $('raised').onclick = () => { sunk = false; measure(); }; $('sunk').onclick = () => { sunk = true; measure(); };
  $('rounded').onclick = () => { soft = true; measure(); }; $('chamfered').onclick = () => { soft = false; measure(); };

  const save = async kind => {
    if (saving || !shapes.length) return;
    saving = true; measure(); said(`Making the ${kind.toUpperCase()}…`); root.setAttribute('aria-busy', 'true');
    try {
      const { data, name } = await ask({ save: { kind, fill: request(), k: scale, o: origin, from: drawing, more: drawing ? shapes.filter(q => !q.file).map(q => q.pts) : [], inches, tool: sizes.tool, plate: { ...sizes, round: soft, sunk }, name: filename, bare: true } });
      { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      const [w, h] = extent().map(v => shows(v / scale)); said(`${name}: ${w} × ${h} ${unit()}`);
    } catch (e) { said(`It could not be made: ${e.message}`); }
    saving = false; if (shown === asked && !wanted) root.removeAttribute('aria-busy'); measure();
  };
  for (const kind of ['svg', 'dxf', 'stl']) $(kind).onclick = () => save(kind);

  // The heart to begin with, which the first thing drawn takes the place of; and a sheet of another size.
  let W = 0, H = 0;
  new ResizeObserver(() => {
    const w = sheet.clientWidth, h = sheet.clientHeight;
    if (!w || (w === W && h === H)) return;
    if (example) {
      const r = Math.min(w * 0.46, h * 0.46);
      shapes = [{ pts: Array.from({ length: 120 }, (_, i) => { const a = (i / 60) * Math.PI; return [w / 2 + r * Math.sin(a) ** 3, h / 2 - r * 0.08 - (r * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 17]; }) }]; scale = 0;
    } else {
      const k = Math.min(w / W, h / H), to = ([x, y]) => [w / 2 + (x - W / 2) * k, h / 2 + (y - H / 2) * k];
      for (const s of shapes) s.pts = s.pts.map(to);
      corners = corners.map(to); origin = to(origin); scale *= k;
    }
    W = w; H = h; fill();
  }).observe(sheet);
  };
  const seen = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seen.disconnect(); start(); } }, { rootMargin: '300px' });
  seen.observe(root);
}));
