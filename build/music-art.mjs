// build/music-art.mjs — album art for music.ogg, the player on the homepage and in posts (Version 8).
//
// A picture cut square and dithered at 96 px, one dot per pixel, like the blog list's squares
// (build/thumbs.mjs): a mask, opaque where the picture is dark, so the stylesheet paints it in the
// theme's two colours (.music-art-img, styles/pelmeni2025.css). The art is committed beside its
// song in sounds/; run this again only to change it.
//
//   node build/music-art.mjs <picture> <out.png> [left top size [brightness [px]]]
//
// With no crop, sharp picks the square (its "attention" strategy); with one, the square is
// left, top and size in the picture's own pixels. Brightness (1 = as taken) lifts a dark
// picture, such as neon at night, before it is dithered. Px (96 = the album art) is the square's
// side; user.about's photo of Wendy (logo/wendy.png) is made the same way at 104.

import sharp from 'sharp';
import { ditherLuminance } from './images.mjs';

export const ART_PX = 96;

export async function musicArt(src, out, crop, brightness = 1, px = ART_PX) {
    let img = sharp(src).rotate().flatten({ background: '#ffffff' });
    img = crop ? img.extract({ left: crop[0], top: crop[1], width: crop[2], height: crop[2] }).resize(px, px)
        : img.resize(px, px, { fit: 'cover', position: 'attention' });
    if (brightness !== 1) img = img.modulate({ brightness });
    const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bw = ditherLuminance(data, info.width, info.height);
    const ga = Buffer.alloc(info.width * info.height * 2);
    for (let p = 0; p < info.width * info.height; p++) ga[2 * p + 1] = bw[p] ? 0 : 255;
    await sharp(ga, { raw: { width: info.width, height: info.height, channels: 2 } }).png({ compressionLevel: 9 }).toFile(out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [src, out, ...c] = process.argv.slice(2);
    if (!src || !out) { console.error('usage: node build/music-art.mjs <picture> <out.png> [left top size [brightness [px]]]'); process.exit(1); }
    await musicArt(src, out, c.length >= 3 ? c.slice(0, 3).map(Number) : null, c[3] ? Number(c[3]) : 1, c[4] ? Number(c[4]) : ART_PX);
}
