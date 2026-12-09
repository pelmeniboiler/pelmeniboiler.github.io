// Dev aid: print a world's map as ASCII. Not a test (node --test runs every file in test/, so it does nothing there).
//   node inprogress/realms/test/print-map.mjs [seed] [--w=56 --h=40] [--rivers] [--provinces] [--resources]
// One character per tile, odd rows shifted half a hex right:
//   ~ ocean  = lake  , coast  . plains  " grassland  : steppe  f forest  J jungle  % marsh  _ desert  * tundra
//   n hills  M mountains;  --rivers draws river tiles as r (R for big ones); --provinces draws province borders as |
//   between tiles of different provinces; --resources marks resources by their initial.

import { createWorld } from '../engine/state.js';
import { generateTerrain } from '../engine/worldgen.js';
import { TERRAIN, TERRAIN_NAMES, RESOURCES, isWater } from '../engine/defs.js';

if (!process.env.NODE_TEST_CONTEXT) main();

function main() {
    const args = process.argv.slice(2);
    const flag = (f) => args.includes('--' + f);
    const opt = (f, d) => { const a = args.find((x) => x.startsWith('--' + f + '=')); return a ? a.split('=')[1] : d; };
    const seed = args.find((a) => !a.startsWith('--')) ?? 'realms';
    const w = +opt('w', 56), h = +opt('h', 40);
    const world = createWorld({ seed, w, h });
    const t0 = performance.now();
    generateTerrain(world);
    const ms = performance.now() - t0;
    const { map } = world;
    const CH = { [TERRAIN.OCEAN]: '~', [TERRAIN.LAKE]: '=', [TERRAIN.COAST]: ',', [TERRAIN.PLAINS]: '.', [TERRAIN.GRASSLAND]: '"',
        [TERRAIN.STEPPE]: ':', [TERRAIN.FOREST]: 'f', [TERRAIN.JUNGLE]: 'J', [TERRAIN.MARSH]: '%', [TERRAIN.DESERT]: '_',
        [TERRAIN.TUNDRA]: '*', [TERRAIN.HILLS]: 'n', [TERRAIN.MOUNTAINS]: 'M' };
    const lines = [];
    for (let y = 0; y < h; y++) {
        let s = y & 1 ? ' ' : '';
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            let c = CH[map.terrain[i]];
            if (flag('resources') && map.resource[i]) c = RESOURCES[map.resource[i]][0].toUpperCase();
            else if (flag('rivers') && map.river[i]) c = map.river[i] >= 20 ? 'R' : 'r';
            const right = x + 1 < w ? map.province[i + 1] : -1;
            const sep = flag('provinces') && map.province[i] >= 0 && right >= 0 && right !== map.province[i] ? '|' : ' ';
            s += c + sep;
        }
        lines.push(s.trimEnd());
    }
    console.log(lines.join('\n'));
    {   // summary
        const n = w * h; let land = 0; const count = {};
        for (let i = 0; i < n; i++) { if (!isWater(map.terrain[i])) land++; const k = TERRAIN_NAMES[map.terrain[i]]; count[k] = (count[k] || 0) + 1; }
        const sizes = world.provinces.map((p) => p.tiles.length).sort((a, b) => a - b);
        const rivers = map.river.reduce((a, r) => a + (r ? 1 : 0), 0);
        const urban = [0, 0, 0, 0]; for (const p of world.provinces) urban[p.urban]++;
        console.log(`seed ${seed}  ${w}×${h}  ${ms.toFixed(0)} ms  land ${(100 * land / n).toFixed(1)}%  provinces ${world.provinces.length} ` +
            `(sizes ${sizes[0]}–${sizes[sizes.length - 1]}, median ${sizes[sizes.length >> 1]})  river tiles ${rivers}  urban 0/1/2/3 ${urban.join('/')}`);
        console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  '));
    }
}
