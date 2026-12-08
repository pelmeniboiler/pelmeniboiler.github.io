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
    'claude-emojis': '🎩',                                     // Claude learns to put on a hat
    graflect: '✍',
    'this-blog-might-support-your-e-reader': '📖',
    'this-blog-now-supports-rss': '📡',
    'this-blog-now-supports-your-language': '🌐',
    'you-should-sometimes-tell-time-using-proportional-hours': '🕰',
};

/** Make /img/thumbs/<slug>.png from `src` (a site path like /photos/…); returns its URL, or null. */
export async function postThumb(rootDir, slug, src) {
    if (!src || /^[a-z]+:/i.test(src)) return null;                    // none, or off the site
    const file = path.join(rootDir, path.posix.resolve('/blog/', src));
    try { await fs.access(file); } catch { return null; }
    const { data, info } = await sharp(file).flatten({ background: '#ffffff' })
        .resize(THUMB_PX, THUMB_PX, { fit: 'cover', position: 'attention' })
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
