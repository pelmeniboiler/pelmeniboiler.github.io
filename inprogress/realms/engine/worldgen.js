// Terrain, rivers, resources and provinces: `generateTerrain(world)` fills world.map's arrays and world.provinces'
// geometry fields (id … urban, seaNeighbors). Deterministic: every draw comes from Rng.fromSeed(seed + ':terrain')
// and its forks; the noise is hashed lattice values blended with a smoothstep polynomial, so only + - * / and
// Math.floor/sqrt/abs/min/max are used (see ARCHITECTURE.md).

import { TERRAIN, RESOURCE, isWater } from './defs.js';
import { hexNeighbors } from './state.js';
import { Rng, hashString } from './rng.js';

const SQRT3_2 = 0.8660254037844386;

// ── noise ──

/** a float in [0,1) for a lattice point; integer hashing only */
function lattice(ix, iy, salt) {
    let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
const smooth = (t) => t * t * (3 - 2 * t);
function valueNoise(x, y, salt) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    const a = lattice(ix, iy, salt), b = lattice(ix + 1, iy, salt);
    const c = lattice(ix, iy + 1, salt), d = lattice(ix + 1, iy + 1, salt);
    const top = a + (b - a) * fx, bot = c + (d - c) * fx;
    return top + (bot - top) * fy;
}
/** fractal value noise in [0,1): `octaves` layers, frequency doubling and amplitude halving */
function fbm(x, y, salt, octaves) {
    let sum = 0, amp = 1, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
        sum += valueNoise(x * f, y * f, salt + o * 1013) * amp;
        norm += amp; amp *= 0.5; f *= 2;
    }
    return sum / norm;
}

// ── small helpers ──

/** a binary min-heap of [key, tie, value] (tie keeps pops deterministic when keys are equal) */
class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    less(i, j) { const x = this.a[i], y = this.a[j]; return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); }
    push(item) {
        const a = this.a; a.push(item); let i = a.length - 1;
        while (i > 0) { const p = (i - 1) >> 1; if (!this.less(i, p)) break; [a[i], a[p]] = [a[p], a[i]]; i = p; }
    }
    pop() {
        const a = this.a; const top = a[0]; const last = a.pop();
        if (a.length) {
            a[0] = last; let i = 0;
            for (;;) {
                const l = 2 * i + 1, r = l + 1; let m = i;
                if (l < a.length && this.less(l, m)) m = l;
                if (r < a.length && this.less(r, m)) m = r;
                if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m;
            }
        }
        return top;
    }
}

/** the value below which `frac` of `values` fall */
function quantile(values, frac) {
    const s = Float64Array.from(values).sort();
    if (!s.length) return 0;
    return s[Math.min(s.length - 1, Math.max(0, Math.floor(frac * s.length)))];
}

// ── the generator ──

export function generateTerrain(world) {
    const { map } = world;
    const { w, h } = map; const n = w * h;
    const rng = Rng.fromSeed(world.seed + ':terrain');
    const salt = hashString(world.seed + ':noise') | 0;
    const nb = new Array(n); for (let i = 0; i < n; i++) nb[i] = hexNeighbors(map, i);
    const px = new Float64Array(n), py = new Float64Array(n);
    for (let i = 0; i < n; i++) { const x = i % w, y = Math.floor(i / w); px[i] = x + (y & 1) * 0.5; py[i] = y * SQRT3_2; }
    const W = w, H = h * SQRT3_2;              // map size in hex-pixel units
    const scale = Math.sqrt((w * h) / (56 * 40));  // features scale with the map

    const height = shapeLand(rng.fork('land'), { n, px, py, W, H, salt, scale });
    const ridge = ranges(rng.fork('ranges'), { n, px, py, salt, scale, height });

    // sea level: a chosen fraction of the map is land
    const landFrac = 0.47 + rng.int(7) / 100;
    const surface = new Float64Array(n); for (let i = 0; i < n; i++) surface[i] = height[i] + ridge[i] * 0.25;
    const sea = quantile(surface, 1 - landFrac);
    // land height: the ridges make the ranges, the continent's swell the uplands. Mapped piecewise so the top 7% of
    // land is mountain (≥1900) and the next 12% hills (≥1150).
    const raw = new Float64Array(n); const landRaw = [];
    for (let i = 0; i < n; i++) if (surface[i] >= sea) { raw[i] = (surface[i] - sea) * 0.6 + ridge[i]; landRaw.push(raw[i]); }
    const q81 = quantile(landRaw, 0.81), q93 = quantile(landRaw, 0.93), qTop = quantile(landRaw, 0.999);
    const lerp = (v, a, b, A, B) => A + (B - A) * Math.max(0, Math.min(1, (v - a) / ((b - a) || 1)));
    const deep = sea - quantile(surface, 0.002) || 1;
    for (let i = 0; i < n; i++) {
        if (surface[i] < sea) { map.elevation[i] = -Math.max(1, Math.min(4000, Math.round(((sea - surface[i]) / deep) * 4000))); continue; }
        const v = raw[i];
        map.elevation[i] = Math.round(v < q81 ? lerp(v, 0, q81, 1, 1149) : v < q93 ? lerp(v, q81, q93, 1150, 1899) : lerp(v, q93, qTop, 1900, 3800));
    }

    classifyWater(map, nb);
    const drain = drainage(map, nb);            // every land tile's downstream tile (toward water)
    climate(rng.fork('climate'), map, nb, { px, py, salt, scale });
    rivers(map, drain);
    biomes(rng.fork('biomes'), map, nb, { px, py, salt, scale });
    resources(rng.fork('resources'), map, nb);
    provinces(rng.fork('provinces'), world, nb, { px, py });
}

/** continents and islands: blobs of high ground warped by noise, plus fractal noise */
function shapeLand(rng, { n, px, py, W, H, salt, scale }) {
    const blobs = [];
    // each continent is a chain of overlapping blobs along a random direction (no trig: a random unit vector by rejection)
    const nCont = 1 + rng.int(2);
    const centres = nCont === 1 ? [[0.5, 0.5]] : rng.int(2) ? [[0.27, 0.42], [0.73, 0.58]] : [[0.27, 0.58], [0.73, 0.42]];
    for (const [cx0, cy0] of centres) {
        let dx, dy, d2;
        do { dx = rng.float() * 2 - 1; dy = rng.float() * 2 - 1; d2 = dx * dx + dy * dy; } while (d2 > 1 || d2 < 0.05);
        const d = Math.sqrt(d2); dx /= d; dy /= d;
        const cx = W * (cx0 + (rng.float() - 0.5) * 0.08), cy = H * (cy0 + (rng.float() - 0.5) * 0.12);
        const len = (nCont === 1 ? 0.34 : 0.2) * W;
        const parts = nCont === 1 ? 5 : 3;
        for (let k = 0; k < parts; k++) {
            const t = parts === 1 ? 0 : (k / (parts - 1) - 0.5) * 2 * (0.7 + rng.float() * 0.3);
            const r = (nCont === 1 ? 0.2 : 0.17) * W * (0.8 + rng.float() * 0.4);
            blobs.push({ x: cx + dx * t * len * 0.5 + (rng.float() - 0.5) * r * 0.6, y: cy + dy * t * len * 0.5 * (H / W) * 1.4 + (rng.float() - 0.5) * r * 0.6, rx: r, ry: r * 0.95, a: 0.9 + rng.float() * 0.2 });
        }
    }
    const nIsl = 4 + rng.int(5);
    for (let k = 0; k < nIsl; k++) {
        const r = (2 + rng.int(4)) * scale;
        blobs.push({ x: W * (0.06 + rng.float() * 0.88), y: H * (0.08 + rng.float() * 0.84), rx: r, ry: r, a: 0.55 + rng.float() * 0.3 });
    }
    const out = new Float64Array(n);
    const f = 1 / (11 * scale), wf = 1 / (9 * scale);
    for (let i = 0; i < n; i++) {
        // domain warp: bend coastlines
        const wx = px[i] + (fbm(px[i] * wf, py[i] * wf, salt + 11, 3) - 0.5) * 14 * scale;
        const wy = py[i] + (fbm(px[i] * wf, py[i] * wf, salt + 23, 3) - 0.5) * 14 * scale;
        let b = 0;
        for (const bl of blobs) {
            const dx = (wx - bl.x) / bl.rx, dy = (wy - bl.y) / bl.ry;
            const d2 = dx * dx + dy * dy;
            if (d2 < 1) { const v = (1 - d2) * bl.a; b = Math.max(b, v) + Math.min(b, v) * 0.25; }
        }
        const noise = fbm(px[i] * f, py[i] * f, salt + 37, 5);
        // keep the rim of the map wet
        const ex = Math.min(px[i], W - px[i]) / (W * 0.08), ey = Math.min(py[i], H - py[i]) / (H * 0.11);
        const edge = Math.min(1, ex, ey);
        out[i] = (b * 0.85 + (noise - 0.5) * 1.25) * edge - (1 - edge) * 0.4;
    }
    return out;
}

/** mountain ranges: ridged noise (1 − |2n − 1|) sharpened, gated by a slow "tectonic" mask so ranges are lines */
function ranges(rng, { n, px, py, salt, scale, height }) {
    const out = new Float64Array(n);
    const f = 1 / (12 * scale), mf = 1 / (14 * scale);
    const s1 = salt + 101 + rng.int(1000);
    for (let i = 0; i < n; i++) {
        const r = 1 - Math.abs(2 * fbm(px[i] * f, py[i] * f, s1, 2) - 1);
        let ridge = r * r; ridge *= ridge; ridge *= r;   // r^5: thin crests
        const mask = Math.max(0, Math.min(1, fbm(px[i] * mf, py[i] * mf, s1 + 7, 2) * 2.4 - 0.9));
        const onLand = Math.max(0, Math.min(1, height[i] * 3 + 0.5));
        out[i] = ridge * mask * onLand;
    }
    return out;
}

/** OCEAN for water bodies touching the rim or large; LAKE for small enclosed ones */
function classifyWater(map, nb) {
    const { w, h, elevation, terrain } = map; const n = w * h;
    const seen = new Uint8Array(n);
    for (let s = 0; s < n; s++) {
        if (seen[s] || elevation[s] >= 0) continue;
        const comp = [s]; seen[s] = 1; let edge = false;
        for (let k = 0; k < comp.length; k++) {
            const i = comp[k]; const x = i % w, y = Math.floor(i / w);
            if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
            for (const j of nb[i]) if (!seen[j] && elevation[j] < 0) { seen[j] = 1; comp.push(j); }
        }
        const lake = !edge && comp.length <= Math.max(12, Math.floor(n / 180));
        for (const i of comp) {
            terrain[i] = lake ? TERRAIN.LAKE : TERRAIN.OCEAN;
            if (lake) elevation[i] = Math.max(elevation[i], -40);   // lakes are shallow
        }
    }
    for (let i = 0; i < n; i++) if (elevation[i] >= 0) terrain[i] = TERRAIN.PLAINS;   // placeholder until biomes()
}

/**
 * priority flood from all water: each land tile drains to the neighbour it was reached from, so every path ends in
 * water. Pits are filled (raised to one above their outlet), so rivers run strictly downhill.
 */
function drainage(map, nb) {
    const { elevation, terrain } = map; const n = elevation.length;
    const down = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heap = new Heap();
    for (let i = 0; i < n; i++) if (isWater(terrain[i])) { done[i] = 1; heap.push([elevation[i], i, i]); }
    const order = [];
    while (heap.size) {
        const [lvl, , i] = heap.pop();
        for (const j of nb[i]) {
            if (done[j]) continue;
            done[j] = 1; down[j] = i;
            if (!isWater(terrain[i]) && elevation[j] <= elevation[i]) elevation[j] = elevation[i] + 1;
            order.push(j);
            heap.push([Math.max(lvl, elevation[j]), j, j]);
        }
    }
    return { down, order };   // order: downstream before upstream
}

/** temperature by latitude and height; moisture by noise, wind-carried sea air and rain shadows */
function climate(rng, map, nb, { px, py, salt, scale }) {
    const { w, h, elevation, terrain, temperature, moisture } = map; const n = w * h;
    // the equator lies across the middle, give or take; poles top and bottom
    const eq = h * (0.42 + rng.float() * 0.16);
    const f = 1 / (8 * scale);
    const lat = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const y = Math.floor(i / w);
        lat[i] = Math.min(1, Math.abs(y - eq) / (y < eq ? eq : h - 1 - eq || 1));
        const base = 29 - 18 * lat[i] - 36 * lat[i] * lat[i];         // 29 at the equator, −25 at a pole
        const lapse = elevation[i] > 0 ? elevation[i] * 0.0065 : 0;
        const wobble = (fbm(px[i] * f, py[i] * f, salt + 211, 2) - 0.5) * 8;
        temperature[i] = Math.max(-50, Math.min(50, Math.round(base - lapse + wobble)));
    }
    // wind: easterly trades in the tropics, westerlies in the mid-latitudes, easterlies at the poles
    const hum = new Float64Array(n);
    for (let y = 0; y < h; y++) {
        const l = lat[y * w];
        const westerly = l > 0.33 && l < 0.7;
        let carry = 1;
        for (let k = 0; k < w; k++) {
            const x = westerly ? k : w - 1 - k; const i = y * w + x;
            if (isWater(terrain[i])) carry = Math.min(1, carry + 0.35);
            else {
                const e = elevation[i];
                const loss = e > 1800 ? 0.45 : e > 1000 ? 0.22 : 0.06;   // mountains wring the air out
                hum[i] = carry * (0.6 + Math.min(0.4, e / 4000));          // windward slopes get the rain
                carry *= 1 - loss;
            }
        }
    }
    // distance to the sea softens dryness by the shore
    const dist = new Int32Array(n).fill(-1); const q = [];
    for (let i = 0; i < n; i++) if (terrain[i] === TERRAIN.OCEAN) { dist[i] = 0; q.push(i); }
    for (let k = 0; k < q.length; k++) for (const j of nb[q[k]]) if (dist[j] < 0) { dist[j] = dist[q[k]] + 1; q.push(j); }
    // raw wetness, then ranked so land moisture spreads evenly over 0..255 (biome thresholds are then shares of land)
    const raw = new Float64Array(n); const landTiles = [];
    for (let i = 0; i < n; i++) {
        if (isWater(terrain[i])) { moisture[i] = 255; continue; }
        const l = lat[i];
        // belts: wet equator, dry horse latitudes, wet mid-latitudes, dry poles
        const belt = l < 0.15 ? 0.95 : l < 0.38 ? 0.95 - (l - 0.15) / 0.23 * 0.6 : l < 0.6 ? 0.35 + (l - 0.38) / 0.22 * 0.4 : 0.75 - (l - 0.6) * 0.8;
        const shore = dist[i] < 0 ? 0 : Math.max(0, 1 - dist[i] / (6 * scale));
        const noise = fbm(px[i] * f, py[i] * f, salt + 307, 3);
        raw[i] = belt * 0.42 + hum[i] * 0.3 + shore * 0.15 + (noise - 0.5) * 0.7;
        landTiles.push(i);
    }
    landTiles.sort((a, b) => raw[a] - raw[b] || a - b);
    landTiles.forEach((i, k) => { moisture[i] = Math.floor((k * 256) / landTiles.length); });
}

/** flow accumulation down the drainage tree; tiles past a threshold carry a river */
function rivers(map, { down, order }) {
    const { elevation, terrain, moisture, temperature, river } = map; const n = elevation.length;
    const flow = new Float64Array(n);
    for (const i of order) {
        // frozen and parched ground gives less water
        const t = temperature[i];
        flow[i] += (moisture[i] / 255) * (t < -5 ? 0.4 : 1) + (elevation[i] > 1500 ? 0.4 : 0);
    }
    for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; const d = down[i]; if (d >= 0 && !isWater(terrain[d])) flow[d] += flow[i]; }
    const threshold = 7 * Math.sqrt(n / 2240);
    river.fill(0);
    for (let i = 0; i < n; i++) if (!isWater(terrain[i]) && flow[i] >= threshold) river[i] = Math.max(1, Math.min(255, Math.round(flow[i])));
    // drop stubs: a river system (everything draining to one mouth) must run at least 4 tiles from source to sea
    const len = new Int32Array(n);
    for (const i of order) if (river[i]) len[i] = 1;
    for (let k = order.length - 1; k >= 0; k--) {
        const i = order[k]; const d = down[i];
        if (river[i] && d >= 0 && river[d] && len[i] + 1 > len[d]) len[d] = len[i] + 1;
    }
    for (const i of order) {   // downstream first: a tile inherits its mouth's verdict
        if (!river[i]) continue;
        const d = down[i];
        if (d >= 0 && river[d]) len[i] = len[d];   // the longest run of the system it joins
        if (len[i] < 4) river[i] = 0;
    }
}

/** land terrain from height, temperature and moisture; COAST beside the ocean */
function biomes(rng, map, nb, { px, py, salt, scale }) {
    const { elevation, terrain, temperature: T, moisture: M, river } = map; const n = elevation.length;
    const f = 1 / (5 * scale);
    for (let i = 0; i < n; i++) {
        if (isWater(terrain[i])) continue;
        const e = elevation[i], t = T[i], m = M[i];
        const jitter = (fbm(px[i] * f, py[i] * f, salt + 401, 2) - 0.5) * 50;   // soft biome borders
        const mm = (m + jitter) / 255;   // ≈ the share of land drier than this tile
        let k;
        if (e >= 1900) k = TERRAIN.MOUNTAINS;
        else if (e >= 1150) k = t < -6 ? TERRAIN.TUNDRA : TERRAIN.HILLS;
        else if (t < -5) k = TERRAIN.TUNDRA;
        else if ((mm > 0.8 && e < 500 && river[i]) || (mm > 0.93 && e < 400)) k = t > 21 ? TERRAIN.JUNGLE : TERRAIN.MARSH;
        else if (t > 18) k = mm < 0.2 ? TERRAIN.DESERT : mm < 0.34 ? TERRAIN.STEPPE : mm < 0.5 ? TERRAIN.GRASSLAND : mm < 0.68 ? TERRAIN.PLAINS : TERRAIN.JUNGLE;
        else if (t > 5) k = mm < 0.1 ? TERRAIN.DESERT : mm < 0.25 ? TERRAIN.STEPPE : mm < 0.42 ? TERRAIN.GRASSLAND : mm < 0.64 ? TERRAIN.PLAINS : TERRAIN.FOREST;
        else k = mm < 0.3 ? TERRAIN.STEPPE : mm < 0.45 ? TERRAIN.GRASSLAND : TERRAIN.FOREST;
        terrain[i] = k;
    }
    // hills fringe the ranges
    for (let i = 0; i < n; i++) {
        if (terrain[i] === TERRAIN.MOUNTAINS || isWater(terrain[i]) || terrain[i] === TERRAIN.TUNDRA || elevation[i] < 700) continue;
        if (nb[i].some((j) => terrain[j] === TERRAIN.MOUNTAINS)) terrain[i] = TERRAIN.HILLS;
    }
    for (let i = 0; i < n; i++) {
        if (isWater(terrain[i]) || terrain[i] === TERRAIN.MOUNTAINS) continue;
        if (nb[i].some((j) => terrain[j] === TERRAIN.OCEAN)) terrain[i] = TERRAIN.COAST;
    }
}

/** at most one resource per tile, sparse, by what the land would yield */
function resources(rng, map, nb) {
    const { terrain, temperature, resource } = map; const n = terrain.length;
    const R = RESOURCE;
    resource.fill(0);
    for (let i = 0; i < n; i++) {
        const k = terrain[i]; if (isWater(k)) continue;
        const warm = temperature[i] > 12;
        const nearDesert = nb[i].some((j) => terrain[j] === TERRAIN.DESERT);
        let options;   // [resource, permille]
        switch (k) {
            case TERRAIN.MOUNTAINS: options = [[R.IRON, 90], [R.GEMS, 55], [R.STONE, 60]]; break;
            case TERRAIN.HILLS: options = [[R.IRON, 60], [R.STONE, 70], [R.WINE, warm ? 60 : 0], [R.GEMS, 10]]; break;
            case TERRAIN.COAST: options = [[R.FISH, 90], [R.SALT, nearDesert || warm ? 35 : 15], [R.WINE, warm ? 15 : 0]]; break;
            case TERRAIN.DESERT: options = [[R.SALT, 60], [R.GEMS, 10], [R.STONE, 15]]; break;
            case TERRAIN.STEPPE: options = [[R.HORSES, 85], [R.SALT, nearDesert ? 25 : 0]]; break;
            case TERRAIN.GRASSLAND: options = [[R.HORSES, 55], [R.WINE, warm ? 15 : 0]]; break;
            case TERRAIN.PLAINS: options = [[R.WINE, warm ? 45 : 0], [R.HORSES, 15], [R.SALT, nearDesert ? 20 : 0]]; break;
            case TERRAIN.FOREST: options = [[R.TIMBER, 110], [R.IRON, 10]]; break;
            case TERRAIN.JUNGLE: options = [[R.TIMBER, 70], [R.GEMS, 15]]; break;
            case TERRAIN.MARSH: options = [[R.SALT, 20], [R.FISH, 25]]; break;
            case TERRAIN.TUNDRA: options = [[R.IRON, 20], [R.STONE, 15], [R.FISH, nb[i].some((j) => terrain[j] === TERRAIN.OCEAN) ? 40 : 0]]; break;
            default: options = [];
        }
        let roll = rng.int(1000);
        for (const [r, p] of options) { if (roll < p) { resource[i] = r; break; } roll -= p; }
    }
}

// ── provinces ──

function provinces(rng, world, nb, { px, py }) {
    const { map } = world; const { terrain, river, province } = map; const n = terrain.length;
    const land = []; for (let i = 0; i < n; i++) if (!isWater(terrain[i])) land.push(i);
    const target = 6.6;                       // mean tiles per province
    const MIN = 4, MAX = 13;
    province.fill(-1);
    const region = new Int32Array(n).fill(-1);
    let next = 0;

    // cost of stepping onto a tile: mountains and rivers make borders
    const stepCost = (a, b) => {
        let c = 10;
        if (terrain[b] === TERRAIN.MOUNTAINS) c += 25;
        else if (terrain[b] === TERRAIN.HILLS) c += 6;
        if ((river[a] > 0) !== (river[b] > 0)) c += 12;
        return c;
    };

    /** grow regions from seeds over `tiles` (one connected set); returns labels in region[] */
    const grow = (tiles, seeds, labels) => {
        const inSet = new Set(tiles);
        const dist = new Map();
        const heap = new Heap();
        seeds.forEach((s, k) => { dist.set(s, 0); region[s] = labels[k]; heap.push([0, s, s]); });
        while (heap.size) {
            const [d, , i] = heap.pop();
            if (d > dist.get(i)) continue;
            for (const j of nb[i]) {
                if (!inSet.has(j)) continue;
                const nd = d + stepCost(i, j);
                const old = dist.get(j);
                if (old === undefined || nd < old) { dist.set(j, nd); region[j] = region[i]; heap.push([nd, j, j]); }
            }
        }
    };
    const nearestToCentroid = (tiles) => {
        let sx = 0, sy = 0; for (const t of tiles) { sx += px[t]; sy += py[t]; }
        sx /= tiles.length; sy /= tiles.length;
        let best = tiles[0], bd = Infinity;
        for (const t of tiles) { const dx = px[t] - sx, dy = py[t] - sy; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = t; } }
        return best;
    };

    // land components
    const seen = new Uint8Array(n); const comps = [];
    for (const s of land) {
        if (seen[s]) continue;
        const c = [s]; seen[s] = 1;
        for (let k = 0; k < c.length; k++) for (const j of nb[c[k]]) if (!seen[j] && !isWater(terrain[j])) { seen[j] = 1; c.push(j); }
        comps.push(c.sort((a, b) => a - b));
    }
    for (const comp of comps) {
        if (comp.length <= MAX) { for (const t of comp) region[t] = next; next++; continue; }
        const k = Math.max(2, Math.round(comp.length / target));
        // seeds: spread out by picking, each time, the tile farthest (in hops) from those chosen, with a little noise
        const seeds = [comp[rng.int(comp.length)]];
        const hop = new Map(); const inC = new Set(comp);
        const bfsFrom = (s) => { const q = [s]; const d = new Map([[s, 0]]); for (let a = 0; a < q.length; a++) for (const j of nb[q[a]]) if (inC.has(j) && !d.has(j)) { d.set(j, d.get(q[a]) + 1); q.push(j); } return d; };
        for (const [t, d] of bfsFrom(seeds[0])) hop.set(t, d);
        while (seeds.length < k) {
            let best = -1, bd = -1;
            for (const t of comp) { const d = hop.get(t) + rng.float() * 1.5; if (d > bd) { bd = d; best = t; } }
            seeds.push(best);
            for (const [t, d] of bfsFrom(best)) if (d < hop.get(t)) hop.set(t, d);
        }
        const labels = seeds.map((_, j) => next + j);
        // Lloyd relaxation: regrow from each region's middle
        for (let it = 0; it < 4; it++) {
            grow(comp, seeds, labels);
            const members = labels.map(() => []);
            for (const t of comp) members[region[t] - next].push(t);
            for (let j = 0; j < seeds.length; j++) if (members[j].length) seeds[j] = nearestToCentroid(members[j]);
        }
        grow(comp, seeds, labels);
        next += k;
    }

    // tidy sizes: split the big, merge the small into their smallest land neighbour
    const membersOf = () => { const m = Array.from({ length: next }, () => []); for (const t of land) m[region[t]].push(t); return m; };
    for (let pass = 0; pass < 10; pass++) {
        let changed = false;
        let mem = membersOf();
        for (let r = 0; r < mem.length; r++) {
            const tiles = mem[r]; if (tiles.length <= MAX) continue;
            // two far-apart seeds within the region
            const inR = new Set(tiles);
            const far = (s) => { const q = [s]; const d = new Map([[s, 0]]); for (let a = 0; a < q.length; a++) for (const j of nb[q[a]]) if (inR.has(j) && !d.has(j)) { d.set(j, 1); q.push(j); } return q[q.length - 1]; };
            const a = far(tiles[0]), b = far(a);
            // grow the halves in turns, a tile each, so they come out near equal and each in one piece
            const fronts = [[a], [b]], heads = [0, 0], labels = [r, next];
            for (const t of tiles) region[t] = -2;
            region[a] = r; region[b] = next;
            for (let turn = 0, stuck = 0; stuck < 2; turn ^= 1) {
                const f = fronts[turn]; let took = false;
                while (heads[turn] < f.length && !took) {
                    const i = f[heads[turn]];
                    const j = nb[i].find((x) => inR.has(x) && region[x] === -2);
                    if (j === undefined) { heads[turn]++; continue; }
                    region[j] = labels[turn]; f.push(j); took = true;
                }
                stuck = took ? 0 : stuck + 1;
            }
            next++; changed = true;
        }
        mem = membersOf();
        const size = mem.map((m) => m.length);
        for (let r = 0; r < mem.length; r++) {
            if (!size[r] || size[r] >= MIN) continue;
            let best = -1;
            for (const t of mem[r]) for (const j of nb[t]) {
                const q = region[j]; if (q < 0 || q === r || isWater(terrain[j])) continue;
                if (best < 0 || size[q] < size[best] || (size[q] === size[best] && q < best)) best = q;
            }
            if (best < 0) continue;   // a lone islet keeps its own province (an oversized merge is split next pass)
            for (const t of mem[r]) region[t] = best;
            size[best] += size[r]; size[r] = 0; mem[best] = mem[best].concat(mem[r]); mem[r] = []; changed = true;
        }
        if (!changed) break;
    }

    // number provinces in order of their first tile
    const mem = membersOf().filter((m) => m.length).map((m) => m.sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
    world.provinces = [];
    mem.forEach((tiles, id) => { for (const t of tiles) province[t] = id; });
    for (let id = 0; id < mem.length; id++) {
        const tiles = mem[id];
        const nbs = new Set(); const counts = new Map(); const res = new Set();
        let coastal = false, hasRiver = false;
        for (const t of tiles) {
            counts.set(terrain[t], (counts.get(terrain[t]) || 0) + 1);
            if (map.resource[t]) res.add(map.resource[t]);
            if (river[t]) hasRiver = true;
            for (const j of nb[t]) {
                if (terrain[j] === TERRAIN.OCEAN) coastal = true;
                const q = province[j]; if (q >= 0 && q !== id) nbs.add(q);
            }
        }
        let dom = -1, dc = -1;
        for (const [k, c] of [...counts].sort((a, b) => a[0] - b[0])) if (c > dc) { dc = c; dom = k; }
        world.provinces.push({
            id, name: '', tiles, center: nearestToCentroid(tiles),
            neighbors: [...nbs].sort((a, b) => a - b), terrain: dom, coastal, river: hasRiver,
            resources: [...res].sort((a, b) => a - b), urban: 0, seaNeighbors: [],
        });
    }
    seaLinks(world, nb);
    urbanise(rng, world);
}

/** provinces linked across ≤3 ocean tiles; any island group still cut off is linked to its nearest province by sea */
function seaLinks(world, nb) {
    const { map, provinces: P } = world; const { terrain, province } = map;
    const sea = P.map(() => new Set());
    for (const p of P) {
        const depth = new Map(); const q = [];
        for (const t of p.tiles) for (const j of nb[t]) if (terrain[j] === TERRAIN.OCEAN && !depth.has(j)) { depth.set(j, 1); q.push(j); }
        for (let k = 0; k < q.length; k++) {
            const i = q[k]; const d = depth.get(i);
            for (const j of nb[i]) {
                const pj = province[j];
                if (pj >= 0) { if (pj !== p.id) sea[p.id].add(pj); continue; }
                if (d < 3 && terrain[j] === TERRAIN.OCEAN && !depth.has(j)) { depth.set(j, d + 1); q.push(j); }
            }
        }
    }
    // connect components of the land + sea graph
    for (;;) {
        const comp = new Int32Array(P.length).fill(-1); let nc = 0;
        for (const p of P) {
            if (comp[p.id] >= 0) continue;
            const q = [p.id]; comp[p.id] = nc;
            for (let k = 0; k < q.length; k++) for (const o of [...P[q[k]].neighbors, ...sea[q[k]]]) if (comp[o] < 0) { comp[o] = nc; q.push(o); }
            nc++;
        }
        if (nc <= 1) break;
        // from the smallest component, the nearest province of another one across any amount of ocean
        const sizes = new Array(nc).fill(0); for (let i = 0; i < P.length; i++) sizes[comp[i]]++;
        let c = 0; for (let k = 1; k < nc; k++) if (sizes[k] < sizes[c]) c = k;
        const from = new Map(); const q = [];
        for (const p of P) if (comp[p.id] === c) for (const t of p.tiles) for (const j of nb[t]) if (terrain[j] === TERRAIN.OCEAN && !from.has(j)) { from.set(j, p.id); q.push(j); }
        let link = null;
        for (let k = 0; k < q.length && !link; k++) {
            const i = q[k];
            for (const j of nb[i]) {
                const pj = province[j];
                if (pj >= 0 && comp[pj] !== c) { link = [from.get(i), pj]; break; }
                if (terrain[j] === TERRAIN.OCEAN && !from.has(j)) { from.set(j, from.get(i)); q.push(j); }
            }
        }
        if (!link) break;   // a lake-locked world: nothing to do
        sea[link[0]].add(link[1]); sea[link[1]].add(link[0]);
    }
    for (const p of P) p.seaNeighbors = [...sea[p.id]].sort((a, b) => a - b);
}

/** 0..3: river mouths and fertile coasts grow towns; a handful of 2–3 */
function urbanise(rng, world) {
    const P = world.provinces; const { map } = world;
    const fertile = new Set([TERRAIN.PLAINS, TERRAIN.GRASSLAND, TERRAIN.COAST]);
    const score = P.map((p) => {
        let s = (p.river ? 3 : 0) + (p.coastal ? 2 : 0) + (fertile.has(p.terrain) ? 2 : 0) + (p.river && p.coastal ? 2 : 0);
        s += p.resources.length * 0.5;
        if (p.terrain === TERRAIN.MOUNTAINS || p.terrain === TERRAIN.TUNDRA || p.terrain === TERRAIN.DESERT) s -= 2;
        let maxFlow = 0; for (const t of p.tiles) if (map.river[t] > maxFlow) maxFlow = map.river[t];
        s += Math.min(3, maxFlow / 20);
        return s + rng.float() * 1.5;
    });
    const order = P.map((p) => p.id).sort((a, b) => score[b] - score[a] || a - b);
    const n3 = Math.max(1, Math.round(P.length * 0.03)), n2 = Math.max(1, Math.round(P.length * 0.06)), n1 = Math.round(P.length * 0.25);
    order.forEach((id, k) => { P[id].urban = k < n3 ? 3 : k < n3 + n2 ? 2 : k < n3 + n2 + n1 ? 1 : 0; });
}
