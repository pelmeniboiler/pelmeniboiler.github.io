// engine/worldgen.js: terrain, rivers, resources, provinces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, hexNeighbors } from '../engine/state.js';
import { generateTerrain } from '../engine/worldgen.js';
import { TERRAIN, RESOURCES, isWater } from '../engine/defs.js';

const make = (seed, w = 56, h = 40) => { const world = createWorld({ seed, w, h }); generateTerrain(world); return world; };
const MAP_KEYS = ['elevation', 'moisture', 'temperature', 'terrain', 'river', 'resource', 'province'];
const SEEDS = ['realms', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
const worlds = SEEDS.map((s) => make(s));
const small = ['x', 'y', 'z'].map((s) => make(s, 32, 24));
const all = [...worlds, ...small];

test('same seed → identical map and provinces; different seeds differ', () => {
    const a = make('determinism'), b = make('determinism'), c = make('determinism2');
    for (const k of MAP_KEYS) assert.deepEqual(Array.from(a.map[k]), Array.from(b.map[k]), k);
    assert.equal(JSON.stringify(a.provinces), JSON.stringify(b.provinces));
    assert.notDeepEqual(Array.from(a.map.terrain), Array.from(c.map.terrain));
});

test('fast enough', () => {
    const world = createWorld({ seed: 'speed' });
    const t0 = performance.now(); generateTerrain(world);
    assert.ok(performance.now() - t0 < 1000);
});

test('land is 40–55% of the map', () => {
    for (const w of all) {
        const n = w.map.w * w.map.h; let land = 0;
        for (let i = 0; i < n; i++) if (!isWater(w.map.terrain[i])) land++;
        assert.ok(land / n >= 0.4 && land / n <= 0.55, `${w.seed}: ${land / n}`);
    }
});

test('values are finite and consistent: water < 0 elevation, land ≥ 0, terrain and resource ids valid', () => {
    const maxT = Math.max(...Object.values(TERRAIN));
    for (const w of all) {
        const { map } = w; const n = map.w * map.h;
        for (const k of MAP_KEYS) for (let i = 0; i < n; i++) assert.ok(Number.isFinite(map[k][i]), `${k}[${i}]`);
        for (let i = 0; i < n; i++) {
            assert.ok(map.terrain[i] <= maxT);
            assert.ok(map.resource[i] < RESOURCES.length);
            assert.equal(isWater(map.terrain[i]), map.elevation[i] < 0, `tile ${i}`);
            if (isWater(map.terrain[i])) { assert.equal(map.river[i], 0); assert.equal(map.resource[i], 0); }
        }
    }
});

test('coast is land beside the ocean; lakes are enclosed', () => {
    for (const w of all) {
        const { map } = w; const n = map.w * map.h;
        for (let i = 0; i < n; i++) {
            const t = map.terrain[i]; const nb = hexNeighbors(map, i);
            const byOcean = nb.some((j) => map.terrain[j] === TERRAIN.OCEAN);
            if (t === TERRAIN.COAST) assert.ok(byOcean);
            else if (!isWater(t) && t !== TERRAIN.MOUNTAINS) assert.ok(!byOcean, `${w.seed} tile ${i} by the ocean but not coast`);
            if (t === TERRAIN.LAKE) assert.ok(!byOcean, `${w.seed} lake tile ${i} touches the ocean`);
        }
    }
});

test('every land tile has a province, every water tile −1', () => {
    for (const w of all) {
        const { map } = w; const n = map.w * map.h;
        for (let i = 0; i < n; i++) {
            if (isWater(map.terrain[i])) assert.equal(map.province[i], -1);
            else { assert.ok(map.province[i] >= 0 && map.province[i] < w.provinces.length); assert.ok(w.provinces[map.province[i]].tiles.includes(i)); }
        }
        const total = w.provinces.reduce((s, p) => s + p.tiles.length, 0);
        let land = 0; for (let i = 0; i < n; i++) if (!isWater(map.terrain[i])) land++;
        assert.equal(total, land);
    }
});

test('province shape: ids in order, geometry fields, contiguous, centre inside', () => {
    for (const w of all) {
        const { map } = w;
        w.provinces.forEach((p, k) => {
            assert.equal(p.id, k);
            assert.deepEqual(Object.keys(p).sort(), ['center', 'coastal', 'id', 'name', 'neighbors', 'resources', 'river', 'seaNeighbors', 'terrain', 'tiles', 'urban']);
            assert.equal(p.name, '');
            assert.ok(p.tiles.includes(p.center));
            assert.ok(p.urban >= 0 && p.urban <= 3);
            const set = new Set(p.tiles); const seen = new Set([p.tiles[0]]); const q = [p.tiles[0]];
            for (let a = 0; a < q.length; a++) for (const j of hexNeighbors(map, q[a])) if (set.has(j) && !seen.has(j)) { seen.add(j); q.push(j); }
            assert.equal(seen.size, set.size, `${w.seed} province ${k} not contiguous`);
            assert.equal(p.coastal, p.tiles.some((t) => hexNeighbors(map, t).some((j) => map.terrain[j] === TERRAIN.OCEAN)));
            assert.equal(p.river, p.tiles.some((t) => map.river[t] > 0));
            const res = [...new Set(p.tiles.map((t) => map.resource[t]).filter((r) => r))].sort((a, b) => a - b);
            assert.deepEqual(p.resources, res);
            assert.ok(p.tiles.filter((t) => map.terrain[t] === p.terrain).length > 0);
        });
    }
});

test('neighbours and sea neighbours are sorted and symmetric; everything is reachable', () => {
    for (const w of all) {
        const P = w.provinces;
        for (const p of P) {
            for (const key of ['neighbors', 'seaNeighbors']) {
                assert.deepEqual(p[key], [...p[key]].sort((a, b) => a - b));
                assert.ok(!p[key].includes(p.id));
                for (const o of p[key]) assert.ok(P[o][key].includes(p.id), `${w.seed} ${key} ${p.id}↔${o}`);
            }
            const touching = new Set();
            for (const t of p.tiles) for (const j of hexNeighbors(w.map, t)) { const q = w.map.province[j]; if (q >= 0 && q !== p.id) touching.add(q); }
            assert.deepEqual(p.neighbors, [...touching].sort((a, b) => a - b));
        }
        const seen = new Set([0]); const q = [0];
        for (let k = 0; k < q.length; k++) for (const o of [...P[q[k]].neighbors, ...P[q[k]].seaNeighbors]) if (!seen.has(o)) { seen.add(o); q.push(o); }
        assert.equal(seen.size, P.length, `${w.seed}: islands cut off`);
    }
});

test('province count and sizes', () => {
    for (const w of worlds) {
        assert.ok(w.provinces.length >= 140 && w.provinces.length <= 190, `${w.seed}: ${w.provinces.length}`);
        const sizes = w.provinces.map((p) => p.tiles.length);
        const avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
        assert.ok(avg >= 5.5 && avg <= 8.5, `${w.seed} mean ${avg}`);
    }
    for (const w of all) {
        for (const p of w.provinces) {
            assert.ok(p.tiles.length <= 13, `${w.seed} province ${p.id}: ${p.tiles.length} tiles`);
            if (p.tiles.length < 4) assert.equal(p.neighbors.length, 0, `${w.seed} small province ${p.id} is not an island`);
        }
    }
    for (const w of small) assert.ok(w.provinces.length >= 35 && w.provinces.length <= 80, `${w.seed}: ${w.provinces.length}`);
});

test('urban: a handful of 2–3', () => {
    for (const w of worlds) {
        const hi = w.provinces.filter((p) => p.urban >= 2).length;
        assert.ok(hi >= 5 && hi <= 25, `${w.seed}: ${hi}`);
    }
});

test('rivers run downhill to water or the map edge', () => {
    for (const w of all) {
        const { map } = w; const n = map.w * map.h; let rivers = 0;
        for (let i = 0; i < n; i++) {
            if (!map.river[i]) continue; rivers++;
            const x = i % map.w, y = Math.floor(i / map.w);
            const edge = x === 0 || y === 0 || x === map.w - 1 || y === map.h - 1;
            const nb = hexNeighbors(map, i);
            const ok = edge || nb.some((j) => isWater(map.terrain[j])) || nb.some((j) => map.river[j] && map.elevation[j] < map.elevation[i]);
            assert.ok(ok, `${w.seed}: river tile ${i} has nowhere to go`);
        }
        if (w.map.w === 56) assert.ok(rivers >= 20, `${w.seed}: only ${rivers} river tiles`);
    }
});

test('biomes and resources vary and fit the land', () => {
    const seenT = new Set();
    for (const w of worlds) {
        const { map } = w; const n = map.w * map.h; const here = new Set(); let res = 0, land = 0;
        for (let i = 0; i < n; i++) {
            const t = map.terrain[i]; seenT.add(t); here.add(t);
            if (isWater(t)) continue; land++;
            const r = RESOURCES[map.resource[i]];
            if (r !== 'none') res++;
            if (r === 'gems') assert.ok([TERRAIN.MOUNTAINS, TERRAIN.HILLS, TERRAIN.DESERT, TERRAIN.JUNGLE].includes(t));
            if (r === 'fish') assert.ok([TERRAIN.COAST, TERRAIN.MARSH, TERRAIN.TUNDRA].includes(t));
            if (r === 'horses') assert.ok([TERRAIN.STEPPE, TERRAIN.GRASSLAND, TERRAIN.PLAINS].includes(t));
        }
        assert.ok(here.size >= 9, `${w.seed}: ${here.size} terrains`);
        assert.ok(res / land > 0.02 && res / land < 0.15, `${w.seed}: resources ${res}/${land}`);
        assert.ok(here.has(TERRAIN.MOUNTAINS) && here.has(TERRAIN.HILLS));
    }
    for (const t of ['OCEAN', 'COAST', 'PLAINS', 'GRASSLAND', 'FOREST', 'HILLS', 'MOUNTAINS', 'DESERT', 'MARSH', 'TUNDRA', 'STEPPE', 'JUNGLE'])
        assert.ok(seenT.has(TERRAIN[t]), `no ${t} in ten seeds`);
});

test('temperature falls toward the poles', () => {
    for (const w of worlds) {
        const { map } = w; const rowMean = (y) => { let s = 0; for (let x = 0; x < map.w; x++) s += map.temperature[y * map.w + x]; return s / map.w; };
        const mid = rowMean(map.h >> 1);
        assert.ok(rowMean(0) < mid - 20 && rowMean(map.h - 1) < mid - 20);
    }
});
