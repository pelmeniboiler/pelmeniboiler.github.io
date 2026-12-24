// Fills a shape with scroll from the command line. What the options mean is told in english-scroll.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scrollwork } from './english-scroll.mjs';
import { readSvg } from './svg-shape.mjs';

const files = [], options = {};
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (!arg.startsWith('--')) { files.push(arg); continue; }
  const value = process.argv[++i];
  const name = arg.slice(2);
  if (name === 'inner') options.inner = readFileSync(value, 'utf8');
  else if (name === 'inner-box') options.innerBox = value.split(',').map(Number);
  else if (name === 'border-width') options.borderWidth = Number(value);
  else if (name === 'bloom') options.bloom = value !== 'no';
  else if (name === 'composed') options.composed = value !== 'no';
  else if (name === 'motifs') options.motifs = value === 'none' ? [] : value.split(',');
  else options[name] = /^(size|detail|arms|seed|margin|limit|halo|unround)$/.test(name) ? Number(value) : value;
}
if (files.length !== 2) {
  console.error('node build/scroll-cli.mjs shape.json out.svg [--size 40] [--detail 1] [--seed 1] [--composed yes] [--symmetry any|turn|mirror|none] [--bloom yes|no] [--border vine|laurel|rope|wave|braid|leaves|beads|teeth] [--arms 7] [--ink "#000"] [--paper "#fff"] [--inner logo.svg] [--inner-box x,y,width] [--halo 6] [--corners sharp] [--unround 13] [--motifs curl,bud,...|none] [--style american] [--border leaves|beads|teeth] [--holes plain|feathers] [--text "words" --font font.ttf]');
  process.exit(1);
}
if (options.text) options.inner = (await import('./text-path.mjs')).textPath(options.text, options.font ?? fileURLToPath(new URL('../styles/fonts/FrankRuhl.ttf', import.meta.url)));
const shape = readFileSync(files[0], 'utf8'), { svg, stats } = scrollwork(/\.svg$/i.test(files[0]) ? readSvg(shape) : JSON.parse(shape), options);
writeFileSync(files[1], svg);
console.log(stats);
