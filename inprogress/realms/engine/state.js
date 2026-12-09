// The world: one plain, JSON-serialisable object (typed arrays for the map). See ARCHITECTURE.md for every field.
// Systems mutate it only inside the tick (sim.js) or through commands (commands.js).

import { seedState } from './rng.js';
import { MONTHS_PER_YEAR, START_YEAR } from './defs.js';

export const SAVE_VERSION = 1;

export function createWorld({ seed = 'realms', w = 56, h = 40 } = {}) {
    const n = w * h;
    return {
        version: SAVE_VERSION,
        seed: String(seed),
        rng: seedState(seed),
        turn: 0,                       // months since start
        map: {
            w, h,                      // hex grid, "odd-r" offset rows (odd rows shifted half a hex right)
            elevation: new Int16Array(n),   // metres-ish; <0 is water
            moisture: new Uint8Array(n),    // 0..255
            temperature: new Int8Array(n),  // −50..50 (°C-ish yearly mean)
            terrain: new Uint8Array(n),     // TERRAIN
            river: new Uint8Array(n),       // 0 none, else flow size 1..255
            resource: new Uint8Array(n),    // RESOURCE
            province: new Int16Array(n).fill(-1), // province id, -1 for water
        },
        provinces: [],     // see ARCHITECTURE.md
        seaZones: [],
        cultures: [], religions: [], languages: [],
        pops: [], realms: [], characters: [], institutions: [],
        relations: [],     // { a, b, type, value, since } character ids (b may be 'i:<id>' for an institution)
        markets: [],
        armies: [], wars: [], proposals: [],
        modifiers: [],     // { id, target: {kind,id}, stat, value, until, cause }
        events: [],        // the log: { id, turn, kind, text, who: [character ids], realms: [ids], provinces: [ids], data }
        nextId: 1,
        players: [],       // character ids controlled by humans (or LLMs later); the rest are run by ai.js
        settings: { prehistoryYears: 0 },
    };
}

export const newId = (world) => world.nextId++;
export const dateOf = (turn) => ({ year: START_YEAR + Math.floor(turn / MONTHS_PER_YEAR), month: (turn % MONTHS_PER_YEAR) + 1 });
export const dateString = (turn) => { const d = dateOf(turn); return `${d.year}.${String(d.month).padStart(2, '0')}`; };

/** append to the event log; returns the event */
export function logEvent(world, kind, text, extra = {}) {
    const ev = { id: newId(world), turn: world.turn, kind, text, who: extra.who || [], realms: extra.realms || [], provinces: extra.provinces || [], data: extra.data || null };
    world.events.push(ev);
    if (world.events.length > 4000) world.events.splice(0, world.events.length - 3000);
    return ev;
}

// ── hex helpers (odd-r offset) ──
const ODD = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];
const EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
export const idx = (map, x, y) => y * map.w + x;
export const xy = (map, i) => [i % map.w, Math.floor(i / map.w)];
/** neighbour tile indices (no wrap) */
export function hexNeighbors(map, i) {
    const [x, y] = xy(map, i); const out = [];
    for (const [dx, dy] of (y & 1 ? ODD : EVEN)) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < map.w && ny < map.h) out.push(ny * map.w + nx); }
    return out;
}
/** hex distance between tiles */
export function hexDistance(map, a, b) {
    const toCube = (i) => { const [x, y] = xy(map, i); const q = x - (y - (y & 1)) / 2; return [q, y, -q - y]; };
    const [a1, a2, a3] = toCube(a), [b1, b2, b3] = toCube(b);
    return Math.max(Math.abs(a1 - b1), Math.abs(a2 - b2), Math.abs(a3 - b3));
}

// ── lookups ──
export const byId = (arr, id) => arr.find((x) => x.id === id);
export const realmOf = (world, id) => world.realms.find((r) => r.id === id);
export const charOf = (world, id) => world.characters.find((c) => c.id === id);
export const provincesOfRealm = (world, realmId) => world.provinces.filter((p) => p.owner === realmId);
export const popsOfProvince = (world, provId) => world.pops.filter((p) => p.province === provId);

// ── save / load (typed arrays → arrays and back) ──
const TYPED = { elevation: Int16Array, moisture: Uint8Array, temperature: Int8Array, terrain: Uint8Array, river: Uint8Array, resource: Uint8Array, province: Int16Array };
export function serialize(world) {
    const map = { ...world.map };
    for (const k of Object.keys(TYPED)) map[k] = Array.from(world.map[k]);
    return JSON.stringify({ ...world, map });
}
export function deserialize(json) {
    const w = typeof json === 'string' ? JSON.parse(json) : json;
    for (const [k, T] of Object.entries(TYPED)) w.map[k] = T.from(w.map[k]);
    return w;
}

// G-d is never written out (house rule). Generated names are checked against forbidden strings built at run time.
const FORBIDDEN = [['G', 'd'], ['g', 'd']].map(([a, b]) => a + String.fromCharCode(111) + b);
export const nameIsAllowed = (s) => !FORBIDDEN.some((f) => s.toLowerCase().includes(f.toLowerCase()));

// ── modifiers ──
/** total of active modifiers on a target for a stat (integers; percent for rates, absolute for counts — per stat, see ARCHITECTURE.md) */
export function modSum(world, kind, id, stat) {
    let s = 0;
    for (const m of world.modifiers) if (m.stat === stat && m.target.kind === kind && m.target.id === id && (m.until == null || m.until > world.turn)) s += m.value;
    return s;
}
export function addModifier(world, target, stat, value, months, cause) {
    const m = { id: newId(world), target, stat, value, until: months == null ? null : world.turn + months, cause };
    world.modifiers.push(m);
    return m;
}
