// Checks pb_dither_bayer8.v against the site's own dither (ditherLuminance in build/images.mjs).
//
//   node build/hdl/dither/test.mjs [out-dir]
//
// Needs Icarus Verilog (iverilog, vvp). Streams three frames through the block in one go:
// a photo from photos/ at an odd width, every colour on a threshold or one step from one, and
// random pixels at another odd width; then:
//   - the block must match the whole-number model exactly, pixel for pixel;
//   - where it differs from the JavaScript, it must be one of the known float ties (README.md);
//   - sof and eol must come out with the pixels they went in with;
//   - with no gaps and no back-pressure, one pixel a clock, and the same output.
// Writes the photo's output, in the testbench's two colours, to out-dir (default: a temp dir).
import { promises as fs } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BAYER8, ditherLuminance } from '../../images.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const PHOTO = path.join(ROOT, 'photos/gold800/sdim0055.jpg');

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };

// The block's Bayer value: bits of x^y and y, interleaved and reversed. Must be BAYER8.
const bayerHw = (x, y) => {
    const a = (x ^ y) & 7; y &= 7;
    return ((a & 1) << 5) | ((y & 1) << 4) | ((a >> 1 & 1) << 3) | ((y >> 1 & 1) << 2) | ((a >> 2 & 1) << 1) | (y >> 2 & 1);
};
for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    if (bayerHw(x, y) !== BAYER8[y * 8 + x]) fail(`Bayer formula differs from BAYER8 at ${x},${y}`);
}

// The block's arithmetic, in whole numbers.
const lightInt = (r, g, b, x, y) => 1063 * r + 3576 * g + 361 * b > 20000 * BAYER8[(y & 7) * 8 + (x & 7)] + 10000;

// ---- Frames: {w, h, rgba} ----
const frames = [];

{   // A photo, at a width that is not a multiple of 8.
    const { data, info } = await sharp(PHOTO).resize({ width: 203 }).ensureAlpha().raw()
        .toBuffer({ resolveWithObject: true });
    frames.push({ name: 'photo', w: info.width, h: info.height, rgba: data });
}

{   // Every colour on a threshold or one step either side of one (in the block's units),
    // each as a whole 8x8 tile, so every threshold too.
    const ties = [];
    for (let r = 0; r < 256; r++) for (let g = 0; g < 256; g++) for (let b = 0; b < 256; b++) {
        const s = 1063 * r + 3576 * g + 361 * b;
        for (const d of [-1, 0, 1]) {
            const t = (s + d) / 5000;
            if (Number.isInteger(t) && t % 4 === 2 && t <= 254) ties.push([r, g, b]);
        }
    }
    const rgba = Buffer.alloc(ties.length * 64 * 4);
    ties.forEach(([r, g, b], t) => {
        for (let p = 0; p < 64; p++) rgba.set([r, g, b, 255], (t * 64 + p) * 4);
    });
    frames.push({ name: 'ties', w: 8, h: ties.length * 8, rgba });
}

{   // Random pixels, plus black and white, at another odd width.
    let s = 12345;
    const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) >>> 24;
    const w = 13, h = 1500;
    const rgba = Buffer.alloc(w * h * 4);
    for (let p = 0; p < w * h; p++) rgba.set([rnd(), rnd(), rnd(), 255], p * 4);
    rgba.set([0, 0, 0, 255, 255, 255, 255, 255], 0);
    frames.push({ name: 'random', w, h, rgba });
}

// ---- Stimulus and expectations ----
const lines = [];
const expect = [];   // {sof, eol, int, js, frame, x, y, rgb}
for (const f of frames) {
    const js = ditherLuminance(f.rgba, f.w, f.h);
    for (let y = 0, p = 0; y < f.h; y++) for (let x = 0; x < f.w; x++, p++) {
        const [r, g, b] = f.rgba.subarray(p * 4, p * 4 + 3);
        const sof = p === 0 ? 1 : 0, eol = x === f.w - 1 ? 1 : 0;
        lines.push(((sof << 25) | (eol << 24) | (r << 16) | (g << 8) | b).toString(16).padStart(7, '0'));
        expect.push({ sof, eol, int: lightInt(r, g, b, x, y), js: js[p] === 255, frame: f.name, x, y, rgb: [r, g, b] });
    }
}

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'pb-dither-'));
const outDir = path.resolve(process.argv[2] || work);
await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(path.join(work, 'in.hex'), lines.join('\n') + '\n');

execFileSync('iverilog', ['-g2005', '-Wall', '-o', path.join(work, 'sim'),
    path.join(HERE, 'tb_dither.v'), path.join(HERE, 'pb_dither_bayer8.v')], { stdio: 'inherit' });
const log = execFileSync('vvp', ['-n', path.join(work, 'sim'),
    `+IN=${path.join(work, 'in.hex')}`, `+OUT=${path.join(work, 'out.txt')}`, `+N=${lines.length}`, '+SEED=7'],
    { encoding: 'utf8' });
process.stdout.write(log);
if (!/colour mismatches 0\b/.test(log)) fail('the colour output does not follow the bit');

// At full speed it must take a pixel every clock: n pixels in n + 2 cycles (two stages).
const fullLog = execFileSync('vvp', ['-n', path.join(work, 'sim'),
    `+IN=${path.join(work, 'in.hex')}`, `+OUT=${path.join(work, 'out-full.txt')}`, `+N=${lines.length}`, '+FULL'],
    { encoding: 'utf8' });
const cycles = +fullLog.match(/cycles (\d+)/)[1];
console.log(`full speed: ${lines.length} pixels in ${cycles} cycles`);
if (cycles !== lines.length + 2) fail(`full speed took ${cycles} cycles, not ${lines.length + 2}`);
if (await fs.readFile(path.join(work, 'out-full.txt'), 'utf8') !== await fs.readFile(path.join(work, 'out.txt'), 'utf8')) {
    fail('full-speed output differs from the stalled run');
}

// ---- Compare ----
const out = (await fs.readFile(path.join(work, 'out.txt'), 'utf8')).trim().split('\n');
if (out.length !== expect.length) fail(`${out.length} pixels out, ${expect.length} in`);
const perFrame = {};
for (let i = 0; i < Math.min(out.length, expect.length); i++) {
    const e = expect[i];
    const [flags] = out[i].split(' ');
    const sof = +flags[0], eol = +flags[1], bit = flags[2] === '1';
    const st = (perFrame[e.frame] ??= { pixels: 0, vsInt: 0, vsJs: 0, floatTies: 0 });
    st.pixels++;
    if (sof !== e.sof || eol !== e.eol) fail(`sof/eol wrong at pixel ${i}`);
    if (bit !== e.int) { st.vsInt++; if (st.vsInt <= 5) fail(`${e.frame} ${e.x},${e.y} ${e.rgb}: block ${+bit}, model ${+e.int}`); }
    if (bit !== e.js) {
        st.vsJs++;
        // Allowed only where the JavaScript's float rounding put an exact tie above the threshold.
        const [r, g, b] = e.rgb;
        const exactTie = 2126 * r + 7152 * g + 722 * b === 10000 * (BAYER8[(e.y & 7) * 8 + (e.x & 7)] * 4 + 2);
        if (exactTie && e.js && !bit) st.floatTies++;
        else fail(`${e.frame} ${e.x},${e.y} ${e.rgb}: block ${+bit}, JavaScript ${+e.js}, not a float tie`);
    }
}
console.table(perFrame);

// ---- The photo, as the block drew it ----
const photo = frames[0];
const rgb = Buffer.alloc(photo.w * photo.h * 3);
for (let p = 0; p < photo.w * photo.h; p++) rgb.write(out[p].split(' ')[1], p * 3, 'hex');
const png = path.join(outDir, 'photo-from-hardware.png');
await sharp(rgb, { raw: { width: photo.w, height: photo.h, channels: 3 } })
    .resize({ width: photo.w * 3, kernel: 'nearest' }).png().toFile(png);
console.log('wrote', png);

if (process.exitCode) console.error('pb_dither_bayer8: FAILED');
else console.log('pb_dither_bayer8: OK');
