// build/shzh-five.mjs — version 5's logo is a 5 as a post's first letter (build/scroll.mjs), drawn by ACANTHUS: this keeps
// the drawing in logo/source/acanthus-5.svg, its layers as drawn (white the ink, black the paper), for
// build/version-logos.py to make one outline of. npm run shzh runs it; it needs the site built (npm run build).
import { promises as fs } from 'node:fs';
import { letterDrawing } from './scroll.mjs';

const { box, inner } = await letterDrawing('5', new URL('../_site', import.meta.url).pathname);
await fs.writeFile(new URL('../logo/source/acanthus-5.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}">${inner}</svg>\n`);
