// build/thumbs.mjs — a square for each post in the blog list (Wendy, Version 8).
//
// The first picture in a post, cut square and dithered, beside its card at the size of
// Telstar's album art in music.ogg (96 px, one dither dot per pixel). Like that art it is a
// mask, not a picture: opaque where the photo is dark, clear where it is light, so the
// stylesheet paints it in the theme's two colours (.post-thumb, styles/pelmeni2025.css).
// A post with no picture has an emoji instead (THUMB_EMOJI).
//
// Written into the built site at /img/thumbs/<slug>.png; small enough to remake every build.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ditherLuminance } from './images.mjs';

export const THUMB_PX = 96;

// A post with no picture shows an emoji in the square's place instead, without the square's border
// (Wendy). Chosen for each post; a new post without one gets its first keyword's filter icon.
export const THUMB_EMOJI = {
    'claude-emojis': '🌞‍🤠',                                    // a Claudemoji (🌞 + ZWJ + a face: CLAUDE draws it): Claude in a hat
    garaflect: '🖋',                                           // a pen: the letters were drawn with one
    graflect: '✍',
    selyodka: '🐟',                                            // селёдка, a herring
    'this-blog-might-support-your-e-reader': '📖',
    'this-blog-now-supports-rss': '📡',
    'this-blog-now-supports-your-language': '🌐',
    'you-should-sometimes-tell-time-using-proportional-hours': '🕰',
};

/** The emoji for a post with no picture, as an inline SVG centred on its ink (the font's own box carries
 *  side-bearings, so centring that left glyphs off to one side). `ink` is build/emoji.mjs's INK. */
export function thumbGlyph(seq, ink) {
    const g = ink[seq.replace(/[\uFE0E\uFE0F]/g, '')];
    if (!g) return null;
    const [x0, y0, x1, y1] = g.box, s = Math.max(x1 - x0, y1 - y0);
    const cx = (x0 + x1) / 2, cy = -(y0 + y1) / 2;                        // the path is drawn flipped (y down)
    const vb = [cx - s / 2, cy - s / 2, s, s].map((n) => Math.round(n)).join(' ');
    return `<svg viewBox="${vb}" aria-hidden="true" focusable="false"><path transform="scale(1,-1)" d="${g.d}"/></svg>`;
}

// Where the square sits on the picture: the post's first picture may say, in data-square, from 0 (its left or top
// edge) to 1 (its right or bottom edge), along its long side; Sofrut II sets it by dragging the square over the photo.
// Without it, the middle. (No guessing at the subject: "where it is busiest" missed it more than the middle did.)
export function squareAt(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;
}

/** Make /img/thumbs/<slug>.png from `src` (a site path like /photos/…), cut where `square` (data-square) says;
 *  returns its URL, or null. Sofrut II draws the same square (ownThumb in tools/sofrut2.html). */
export async function postThumb(rootDir, slug, src, square) {
    if (!src || /^[a-z]+:/i.test(src)) return null;                    // none, or off the site
    const file = path.join(rootDir, path.posix.resolve('/blog/', src));
    try { await fs.access(file); } catch { return null; }
    // Turned as a browser shows it, on white.
    const pic = await sharp(file).rotate().flatten({ background: '#ffffff' }).raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h, channels } = pic.info, s = Math.min(w, h), at = squareAt(square);
    const { data, info } = await sharp(pic.data, { raw: { width: w, height: h, channels } })
        .extract({ left: Math.round((w - s) * at), top: Math.round((h - s) * at), width: s, height: s })
        .resize(THUMB_PX, THUMB_PX)
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bw = ditherLuminance(data, info.width, info.height);
    // Grey + alpha: the dark dots opaque, the light ones clear.
    const ga = Buffer.alloc(info.width * info.height * 2);
    for (let p = 0; p < info.width * info.height; p++) ga[2 * p + 1] = bw[p] ? 0 : 255;
    const out = path.join(rootDir, 'img', 'thumbs', `${slug}.png`);
    await fs.mkdir(path.dirname(out), { recursive: true });
    await sharp(ga, { raw: { width: info.width, height: info.height, channels: 2 } }).png({ compressionLevel: 9 }).toFile(out);
    return `/img/thumbs/${slug}.png`;
}

// The same square, for sharing (Wendy): a link to a post, and each post in the RSS feeds, carries the picture the
// blog list shows for it. Link previews and feed readers want an opaque picture of a decent size, not a 96 px mask,
// so this is that square in the light theme's two colours, each dither dot SHARE_SCALE pixels wide (nearest
// neighbour, so the dots stay crisp), or the post's emoji at the size the list draws it (68 of 96), centred.
export const SHARE_SCALE = 8;
export const SHARE_PX = THUMB_PX * SHARE_SCALE;
const SHARE_INK = '#000000', SHARE_PAPER = '#ffffff';

/** Make /img/share/<slug>.png from the post's square: `thumb` (its /img/thumbs/ URL) or `svg` (thumbGlyph's). */
export async function shareImage(rootDir, slug, { thumb, svg }) {
    const out = path.join(rootDir, 'img', 'share', `${slug}.png`);
    await fs.mkdir(path.dirname(out), { recursive: true });
    let img;
    if (thumb) {
        // The mask's alpha is the ink: paint it on paper, then blow it up dot for dot.
        const { data, info } = await sharp(path.join(rootDir, thumb)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const g = Buffer.alloc(info.width * info.height);
        for (let p = 0; p < g.length; p++) g[p] = data[4 * p + 3] > 127 ? 0 : 255;
        img = sharp(g, { raw: { width: info.width, height: info.height, channels: 1 } })
            .resize(SHARE_PX, SHARE_PX, { kernel: 'nearest' });
    } else if (svg) {
        const ink = Math.round(SHARE_PX * 68 / 96);
        const glyph = svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${ink}" height="${ink}" fill="${SHARE_INK}" `);
        img = sharp({ create: { width: SHARE_PX, height: SHARE_PX, channels: 3, background: SHARE_PAPER } })
            .composite([{ input: Buffer.from(glyph), gravity: 'centre' }]);
    } else return null;
    await img.png({ compressionLevel: 9, palette: true, colours: 2 }).toFile(out);
    return `/img/share/${slug}.png`;
}
