// Saves: an autosave after every month, three slots, and a file to take elsewhere. All of it is
// state.js's serialize(), so a save is the whole world, the players included.

import { serialize, deserialize, dateString } from '../engine/state.js';

const AUTO = 'realms-autosave', SLOT = (n) => `realms-slot-${n}`, META = (k) => `${k}-meta`;
export const SLOTS = 3;

function put(key, world) {
    const text = serialize(world);
    const me = world.characters.find((c) => c.id === world.players[0]);
    const meta = { turn: world.turn, date: dateString(world.turn), seed: world.seed, who: me ? me.name : '', bytes: text.length };
    try {
        localStorage.setItem(key, text);
        localStorage.setItem(META(key), JSON.stringify(meta));
        return { ok: true, meta };
    } catch (e) {
        return { ok: false, reason: e && e.name === 'QuotaExceededError' ? 'This browser has no room left for the save.' : String(e && e.message || e) };
    }
}
function get(key) {
    let text = null;
    try { text = localStorage.getItem(key); } catch (_) { return null; }
    if (!text) return null;
    try { return deserialize(text); } catch (_) { return null; }
}
const meta = (key) => { try { return JSON.parse(localStorage.getItem(META(key)) || 'null'); } catch (_) { return null; } };

export const autosave = (world) => put(AUTO, world);
export const loadAutosave = () => get(AUTO);
export const autosaveMeta = () => meta(AUTO);
export const saveSlot = (n, world) => put(SLOT(n), world);
export const loadSlot = (n) => get(SLOT(n));
export const slotMeta = (n) => meta(SLOT(n));
export function clearSlot(n) { try { localStorage.removeItem(SLOT(n)); localStorage.removeItem(META(SLOT(n))); } catch (_) { /* storage unavailable */ } }

/** the world as a file the browser downloads */
export function exportFile(world) {
    const blob = new Blob([serialize(world)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `realms-${world.seed.replace(/[^\w-]+/g, '_')}-${dateString(world.turn)}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
/** a File → a world (or throws) */
export async function importFile(file) {
    const text = await file.text();
    const w = deserialize(text);
    if (!w || !w.map || !Array.isArray(w.provinces)) throw new Error('That file is not a Realms save.');
    return w;
}
