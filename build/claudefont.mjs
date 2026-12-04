// build/claudefont.mjs — CLAUDE (Cute Little Avatars, Unicode Dichromatic Emoticons), the Claude sun wearing any of
// Symbola's faces. See build/claudefont.py, which this runs twice.
//
//   CHROMIUM_PATH=/opt/pw-browsers/chromium node build/claudefont.mjs [preview]
//
// Each face is set on the sun in the browser, in the sun's own pixels (build/claude/sun.json, 720 high):
//   its ring on the sun's ring (the inside edge of the face's ring on the edge of the disc), so what's inside the
//   ring is in the disc and the ring itself is lost in the sun's own; the robot's head, which isn't a ring, whole
//   inside the disc. The face is laid on the sun as it looks on paper: all its outline encloses white, its lines
//   black, with a gap of GAP pixels of white round it, except where it meets its ring, so what lies outside (a halo,
//   plumes, a tongue, a thermometer, an antenna) is white with a black outline on the sun, joined to the face.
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
        let cx, cy, k;
        if (face.ring) { const [fx, fy, rin] = face.ring; cx = fx; cy = fy; k = DR / rin; }
        else { const [a, b, c, d] = face.box; cx = (a + c) / 2; cy = (b + d) / 2; k = DR * 0.94 / (Math.hypot(c - a, d - b) / 2); }   // its corners inside the disc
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
        // The face as it looks on paper, laid on the sun: all its outline encloses (the face, a halo, a tongue, a tear)
        // is white, its lines black, and a gap of white round it, but not where it meets its ring: there the ring is
        // the sun's own black, so what grows out of the ring stays joined to it.
        const reach = new Uint8Array(W * H), st = [];
        const seed = (i) => { if (!F[i] && !reach[i]) { reach[i] = 1; st.push(i); } };
        for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
        for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
        while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W; if (x > 0) seed(i - 1); if (x < W - 1) seed(i + 1); if (y > 0) seed(i - W); if (y < H - 1) seed(i + W); }
        let ringOut = 0;   // the ring's outside edge: out from the disc while there's ink most of the way round
        if (face.ring) {
            const at = (x, y) => { const u = Math.floor(x), v = Math.floor(y); return u >= 0 && v >= 0 && u < W && v < H && F[v * W + u]; };
            const cover = (r) => { let c = 0; for (let a = 0; a < 360; a++) if (at(DX + r * Math.cos(a * Math.PI / 180), DY + r * Math.sin(a * Math.PI / 180))) c++; return c / 360; };
            ringOut = DR; while (ringOut < DR * 1.4 && cover(ringOut + 0.5) > 0.5) ringOut += 0.5;
        }
        const white = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (reach[y * W + x]) continue;   // the face's own shape, filled
            white[y * W + x] = 1;
            for (let v = Math.max(0, y - GAP); v <= Math.min(H - 1, y + GAP); v++) for (let u = Math.max(0, x - GAP); u <= Math.min(W - 1, x + GAP); u++) {
                if ((u - x) ** 2 + (v - y) ** 2 > GAP * GAP) continue;
                if (face.ring && Math.hypot(u + 0.5 - DX, v + 0.5 - DY) < ringOut + GAP + 1) continue;   // no gap round the ring
                white[v * W + u] = 1;
            }
        }
        const c = new OffscreenCanvas(W, H), g = c.getContext('2d'), im = g.createImageData(W, H);
        for (let i = 0; i < W * H; i++) { const on = F[i] || (sun[i] && !white[i]); im.data[i * 4 + 3] = 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = on ? 0 : 255; }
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
