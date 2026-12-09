// STUB (to be replaced): a flat island so other systems can run.
import { TERRAIN } from './defs.js';
import { hexNeighbors } from './state.js';
export function generateTerrain(world) {
    const { map } = world; const n = map.w * map.h;
    for (let i = 0; i < n; i++) { const x = i % map.w, y = Math.floor(i / map.w); const edge = x < 2 || y < 2 || x >= map.w - 2 || y >= map.h - 2; map.terrain[i] = edge ? TERRAIN.OCEAN : TERRAIN.PLAINS; map.elevation[i] = edge ? -100 : 100; }
    let id = 0;
    for (let by = 2; by < map.h - 2; by += 4) for (let bx = 2; bx < map.w - 2; bx += 4) {
        const tiles = []; for (let y = by; y < Math.min(by + 4, map.h - 2); y++) for (let x = bx; x < Math.min(bx + 4, map.w - 2); x++) { const i = y * map.w + x; tiles.push(i); map.province[i] = id; }
        world.provinces.push({ id, name: '', tiles, center: tiles[0], neighbors: [], terrain: TERRAIN.PLAINS, coastal: false, river: false, resources: [], urban: 0 }); id++;
    }
    for (const p of world.provinces) { const s = new Set(); for (const t of p.tiles) for (const nb of hexNeighbors(map, t)) { const q = map.province[nb]; if (q >= 0 && q !== p.id) s.add(q); } p.neighbors = [...s].sort((a, b) => a - b); }
}
