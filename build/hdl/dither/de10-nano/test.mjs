// Runs sw/dither.c, the board's program, against a Verilator model of the DE10-Nano design
// (pb_dither_avalon: bus, buffers and the block), and checks what it saves against the site's
// own ditherLuminance (build/images.mjs).
//
//   node build/hdl/dither/de10-nano/test.mjs [out-dir]
//
// Needs Verilator and a C++ compiler. Pictures: a photo at 640 wide (lines longer than a
// buffer), the same photo at 203 (lines shorter), one pixel wide, and a single pixel; each
// with the bus idle a few clocks between accesses and back to back (PB_SIM_IDLE=0).
// dither.c checks every pixel itself (bit, colour, line marks, overflow) and says OK; here
// the saved picture must also equal the site's dither, but for the known float ties
// (../README.md).
import { promises as fs } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BAYER8, ditherLuminance } from '../../../images.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const PHOTO = path.join(ROOT, 'photos/gold800/sdim0055.jpg');
const LIGHT = [0xf4, 0xec, 0xd8], DARK = [0x21, 0x30, 0x4a];
const hex = (c) => c.map((v) => v.toString(16).padStart(2, '0')).join('');

let failed = false;
const fail = (msg) => { console.error('FAIL', msg); failed = true; };

execFileSync('make', ['-s', 'dither-sim'], { cwd: HERE, stdio: 'inherit' });

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'pb-de10-'));
const outDir = path.resolve(process.argv[2] || work);
await fs.mkdir(outDir, { recursive: true });

const ppm = (w, h, rgb) => Buffer.concat([Buffer.from(`P6\n# a comment, as some tools write\n${w} ${h}\n255\n`), rgb]);
const fromPpm = (buf) => {
    const m = buf.toString('latin1', 0, 64).match(/^P6\s+(\d+)\s+(\d+)\s+255\s/);
    return { w: +m[1], h: +m[2], rgb: buf.subarray(m[0].length) };
};

const pictures = [];
for (const width of [640, 203]) {
    const { data, info } = await sharp(PHOTO).resize({ width }).removeAlpha().raw()
        .toBuffer({ resolveWithObject: true });
    pictures.push({ name: `photo-${width}`, w: info.width, h: info.height, rgb: data });
}
{
    const rgb = Buffer.alloc(300 * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 37) & 255;
    pictures.push({ name: 'one-wide', w: 1, h: 300, rgb });
}
pictures.push({ name: 'one-pixel', w: 1, h: 1, rgb: Buffer.from([200, 100, 50]) });

for (const pic of pictures) {
    const inPath = path.join(work, `${pic.name}.ppm`);
    await fs.writeFile(inPath, ppm(pic.w, pic.h, pic.rgb));

    // The site's dither, as the reference.
    const rgba = Buffer.alloc(pic.w * pic.h * 4);
    for (let p = 0; p < pic.w * pic.h; p++) rgba.set([...pic.rgb.subarray(p * 3, p * 3 + 3), 255], p * 4);
    const js = ditherLuminance(rgba, pic.w, pic.h);

    for (const idle of ['3', '0']) {
        const outPath = path.join(outDir, `${pic.name}-idle${idle}.ppm`);
        let log;
        try {
            log = execFileSync(path.join(HERE, 'dither-sim'), ['-l', hex(LIGHT), '-d', hex(DARK), inPath, outPath],
                { encoding: 'utf8', env: { ...process.env, PB_SIM_IDLE: idle } });
        } catch (e) {
            fail(`${pic.name}, idle ${idle}: dither-sim exited ${e.status}\n${e.stdout}${e.stderr}`);
            continue;
        }
        if (!/^OK$/m.test(log)) fail(`${pic.name}, idle ${idle}: ${log}`);

        const got = fromPpm(await fs.readFile(outPath));
        if (got.w !== pic.w || got.h !== pic.h) { fail(`${pic.name}: saved ${got.w}x${got.h}`); continue; }
        let ties = 0, bad = 0;
        for (let p = 0; p < pic.w * pic.h; p++) {
            const c = [...got.rgb.subarray(p * 3, p * 3 + 3)];
            const light = hex(c) === hex(LIGHT);
            if (!light && hex(c) !== hex(DARK)) { bad++; continue; }
            if (light === (js[p] === 255)) continue;
            const x = p % pic.w, y = Math.floor(p / pic.w);
            const [r, g, b] = pic.rgb.subarray(p * 3, p * 3 + 3);
            const tie = 2126 * r + 7152 * g + 722 * b === 10000 * (BAYER8[(y & 7) * 8 + (x & 7)] * 4 + 2);
            if (tie && !light) ties++; else bad++;
        }
        console.log(`${pic.name.padEnd(10)} ${String(pic.w).padStart(4)}x${String(pic.h).padEnd(4)} idle ${idle}: `
            + `${log.split('\n')[1]}; vs the site: ${bad} wrong, ${ties} float ties`);
        if (bad) fail(`${pic.name}, idle ${idle}: ${bad} pixels differ from the site's dither`);
    }
}

// The 640 photo as a PNG, to look at.
const shown = fromPpm(await fs.readFile(path.join(outDir, 'photo-640-idle3.ppm')));
await sharp(shown.rgb, { raw: { width: shown.w, height: shown.h, channels: 3 } })
    .png().toFile(path.join(outDir, 'photo-640.png'));

console.log(failed ? 'de10-nano: FAILED' : 'de10-nano: OK');
if (failed) process.exitCode = 1;
