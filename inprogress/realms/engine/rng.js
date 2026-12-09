// Deterministic randomness. Never Math.random in the engine: every device must compute the same world from the
// same seed and the same commands (saves, replays, and later lockstep multiplayer depend on it).
// sfc32: four 32-bit words of state, kept as a plain array so it serialises with the world.

export function hashString(s) {
    // xmur3: a string → a 32-bit seed
    let h = 1779033703 ^ s.length;
    for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
}

export function seedState(seed) {
    const s = String(seed);
    const st = [hashString(s + 'a'), hashString(s + 'b'), hashString(s + 'c'), hashString(s + 'd')];
    const r = new Rng(st);
    for (let i = 0; i < 15; i++) r.next();
    return st;
}

export class Rng {
    /** @param {number[]} state four uint32s; mutated in place, so a world's rng array stays its source of truth */
    constructor(state) { this.s = state; }
    static fromSeed(seed) { return new Rng(seedState(seed)); }
    /** a uint32 */
    next() {
        const s = this.s;
        let a = s[0] >>> 0, b = s[1] >>> 0, c = s[2] >>> 0, d = s[3] >>> 0;
        const t = (((a + b) >>> 0) + d) >>> 0;
        d = (d + 1) >>> 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) >>> 0;
        c = (c << 21) | (c >>> 11);
        c = (c + t) >>> 0;
        s[0] = a >>> 0; s[1] = b; s[2] = c; s[3] = d;
        return t;
    }
    /** an integer in [0, n) */
    int(n) { return n <= 0 ? 0 : this.next() % n; }
    /** an integer in [lo, hi] */
    range(lo, hi) { return lo + this.int(hi - lo + 1); }
    /** true with probability permille/1000 */
    chance(permille) { return this.int(1000) < permille; }
    /** a float in [0,1): fine for + - * / ; never feed it to sin/exp/log/pow (they differ between browsers) */
    float() { return this.next() / 4294967296; }
    pick(arr) { return arr[this.int(arr.length)]; }
    /** index chosen with integer weights */
    weighted(weights) {
        let total = 0; for (const w of weights) total += Math.max(0, w);
        if (total <= 0) return -1;
        let r = this.int(total);
        for (let i = 0; i < weights.length; i++) { r -= Math.max(0, weights[i]); if (r < 0) return i; }
        return weights.length - 1;
    }
    shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = this.int(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
    /** an independent stream derived from this one (e.g. one per subsystem), so adding a draw in one system doesn't reshuffle another */
    fork(label) { return new Rng(seedState(label + ':' + this.next())); }
}

/** the world's own stream (state lives in world.rng) */
export const rngOf = (world) => new Rng(world.rng);
