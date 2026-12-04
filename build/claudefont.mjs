// build/claudefont.mjs — CLAUDE (Cute Little Avatars, Unicode Dichromatic Emoticons), the Claude sun wearing any of
// Symbola's faces. See build/claudefont.py, which this runs twice.
//
//   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/claudefont.mjs [preview]
//
// Each face is set on the sun in the browser, in the sun's own pixels (build/claude/sun.json, 720 high):
//   its ring on the sun's ring (the inside edge of the face's ring on the edge of the disc), so what's inside the
//   ring is in the disc and the ring itself is lost in the sun's own; the robot's head, which isn't a ring, whole
//   inside the disc. What lies outside (a halo, plumes, a tongue, a thermometer, an antenna) goes on the sun: cut
//   out of it, filled in, with a gap of GAP pixels round it, and drawn there, so it's white with a black outline.
//   Rings are found by measuring (ink all the way round at one distance), so none shows past the sun's.
// Then the whole glyph is traced (build/trace.mjs). Writes styles/fonts/CLAUDE.otf and .woff2; with `preview`,
// prints a sheet of every glyph as SVG instead.
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { trace } from './trace.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PY = path.join(ROOT, 'build', 'claudefont.py');
const GAP = 4;   // pixels of the sun's 720 between it and what's laid on it
const SUN = JSON.parse(await fs.readFile(path.join(ROOT, 'build', 'claude', 'sun.json'), 'utf8'));
const faces = JSON.parse(spawnSync('python3', [PY, 'faces'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
const out = {};
for (const [cp, face] of Object.entries(faces)) {
    const png = await page.evaluate(({ SUN, face, GAP }) => {
        const W = SUN.w, H = SUN.h, [x0, y0, x1, y1] = SUN.disc, DX = (x0 + x1) / 2, DY = (y0 + y1) / 2, DR = (x1 - x0) / 2;
        const mask = (draw) => { const c = new OffscreenCanvas(W, H), g = c.getContext('2d'); draw(g); const d = g.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0; return m; };
        const loopsPath = (loops) => { const p = new Path2D(); for (const l of loops) { p.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]); p.closePath(); } return p; };
        const sun = mask((g) => g.fill(loopsPath(SUN.body), 'evenodd'));
        // The face, font units (y up) to the sun's pixels.
        let cx, cy, k, beyond, thick = 0;
        if (face.ring) { const [fx, fy, rin, rout] = face.ring; cx = fx; cy = fy; k = DR / rin; beyond = rout * k + 2; }
        else { const [a, b, c, d] = face.box; cx = (a + c) / 2; cy = (b + d) / 2; k = DR * 0.94 / (Math.hypot(c - a, d - b) / 2); beyond = DR; }   // its corners inside the disc
        const draw = () => mask((g) => { g.setTransform(k, 0, 0, -k, DX - cx * k, DY + cy * k); g.fill(new Path2D(face.d)); });
        let F = draw();
        // The ring, fitted: the circle with ink most of the way round it (a little bigger wins a near tie), searched
        // coarse then fine round where the outline says it is; then its inside edge, where the ink around begins.
        // Then the face is set again so that edge is the disc's.
        if (face.ring) {
            const at = (x, y) => { const u = Math.floor(x), v = Math.floor(y); return u >= 0 && v >= 0 && u < W && v < H && F[v * W + u]; };
            const cover = (x, y, r, n) => { let c = 0; for (let a = 0; a < n; a++) if (at(x + r * Math.cos(2 * Math.PI * a / n), y + r * Math.sin(2 * Math.PI * a / n))) c++; return c / n; };
            let best = [0, DX, DY, DR];
            const search = (x0, y0, dxy, step, r0, r1, rs, n) => { for (let y = y0 - dxy; y <= y0 + dxy; y += step) for (let x = x0 - dxy; x <= x0 + dxy; x += step) for (let r = r0; r <= r1; r += rs) { const sc = cover(x, y, r, n) + r * 0.0004; if (sc > best[0]) best = [sc, x, y, r]; } };
            search(DX, DY, DR * 0.3, 3, DR * 0.8, DR * 1.4, 2, 90);
            const [, bx, by, br] = best; best = [0, bx, by, br];
            search(bx, by, 3, 1, br - 3, br + 3, 1, 240);
            const [, fx, fy, fr] = best;
            let rin = fr; while (rin > fr * 0.7 && cover(fx, fy, rin - 0.5, 240) > 0.5) rin -= 0.5;
            // the face's units: that centre and inside edge, back through the transform
            cx = cx + (fx - DX) / k; cy = cy - (fy - DY) / k; k = k * DR / rin;
            F = draw();
        }
        // The rings, measured: at each distance out from the disc's edge, at how many of 720 angles there's ink. A
        // distance where more than about half the way round is inked is a ring (the face's own, or an outline round
        // it, as the angel has): it goes, lost in the sun. What's at a distance only some of the way round (a halo, a
        // tongue, a thermometer) stays.
        const band = new Set();
        if (face.ring) {
            const at = (x, y) => { const u = Math.floor(x), v = Math.floor(y); return u >= 0 && v >= 0 && u < W && v < H && F[v * W + u]; };
            for (let r = Math.floor(DR); r < DR * 1.6; r++) {
                let n = 0; for (let a = 0; a < 720; a++) if (at(DX + (r + 0.5) * Math.cos(a * Math.PI / 360), DY + (r + 0.5) * Math.sin(a * Math.PI / 360))) n++;
                if (n > 720 * 0.45) { band.add(r - 1); band.add(r); band.add(r + 1); }
            }
            thick = Math.max(0, ...band) - DR; beyond = DR;
        }
        const dist = (i) => Math.hypot(i % W + 0.5 - DX, Math.floor(i / W) + 0.5 - DY);
        const inside = new Uint8Array(W * H), outside = new Uint8Array(W * H);
        // A ring that's a little out of round leaves a sliver just inside the disc: a margin there is the sun's.
        const edge = face.ring ? Math.max(2, DR * 0.03) : 0.5;
        for (let i = 0; i < W * H; i++) { if (!F[i]) continue; const r = dist(i); if (r < DR - edge) inside[i] = 1; else if (r > beyond && !band.has(Math.floor(r))) outside[i] = 1; }
        // What's outside, less specks: the pieces left of the ring where it's cut away.
        const seen = new Uint8Array(W * H);
        for (let s = 0; s < W * H; s++) {
            if (!outside[s] || seen[s]) continue;
            const st = [s], part = []; seen[s] = 1;
            while (st.length) { const i = st.pop(); part.push(i); const x = i % W, y = (i - x) / W; for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { if (u < 0 || v < 0 || u >= W || v >= H) continue; const j = v * W + u; if (outside[j] && !seen[j]) { seen[j] = 1; st.push(j); } } }
            // and slivers of the ring past the band where it's out of round: a piece that never gets well clear of it.
            if (part.length < 30 || (face.ring && Math.max(...part.map(dist)) < DR + thick + 4)) for (const i of part) outside[i] = 0;
        }
        // Filled in (its holes too), and a gap round that: the white it's laid on.
        const reach = new Uint8Array(W * H), st = [];
        for (let x = 0; x < W; x++) for (const y of [0, H - 1]) { const i = y * W + x; if (!outside[i] && !reach[i]) { reach[i] = 1; st.push(i); } }
        for (let y = 0; y < H; y++) for (const x of [0, W - 1]) { const i = y * W + x; if (!outside[i] && !reach[i]) { reach[i] = 1; st.push(i); } }
        while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W; for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { if (u < 0 || v < 0 || u >= W || v >= H) continue; const j = v * W + u; if (!outside[j] && !reach[j]) { reach[j] = 1; st.push(j); } } }
        const white = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (reach[y * W + x]) continue;
            for (let v = Math.max(0, y - GAP); v <= Math.min(H - 1, y + GAP); v++) for (let u = Math.max(0, x - GAP); u <= Math.min(W - 1, x + GAP); u++) if ((u - x) ** 2 + (v - y) ** 2 <= GAP * GAP) white[v * W + u] = 1;
        }
        const c = new OffscreenCanvas(W, H), g = c.getContext('2d'), im = g.createImageData(W, H);
        for (let i = 0; i < W * H; i++) { const on = (sun[i] && !white[i]) || outside[i] || inside[i]; im.data[i * 4 + 3] = 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = on ? 0 : 255; }
        g.putImageData(im, 0, 0);
        return c.convertToBlob({ type: 'image/png' }).then((b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }));
    }, { SUN, face, GAP });
    const t = await trace(page, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SUN.w} ${SUN.h}"><image href="${png}" width="${SUN.w}" height="${SUN.h}"/></svg>`, { H: SUN.h, tol: 0.6, mask: 'dark', edge: false });
    out[cp] = { loops: t.loops };
}
await browser.close();
const tmp = path.join(os.tmpdir(), 'claudefont-traced.json');
await fs.writeFile(tmp, JSON.stringify(out));
const mode = process.argv[2] === 'preview' ? 'preview' : 'build';
const r = spawnSync('python3', [PY, mode, tmp], { stdio: 'inherit' });
process.exit(r.status ?? 1);
