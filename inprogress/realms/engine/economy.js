// The economy: markets, buildings, production, consumption, prices, trade, wages and profits, taxes, tariffs, tithes,
// tribute, investment, growth. Pops work in buildings; buildings make goods; goods sell in markets; money goes to whoever
// owns the building, holds the right to the tax, or leads the temple. Nothing here treats "the realm" as the nation:
// every coin lands with a particular pop, character, institution or treasury.
//
// Money is conserved inside economyTick: every coin moves from one holder to another (pop.wealth, character.wealth,
// institution.wealth, realm.treasury, market.cash, world.ledger.unclaimed). The only money ever made is the coinage at
// setupEconomy (pops' purses topped up to two months of needs, each market's trading float), recorded in
// world.ledger.coined. Goods are made only by buildings and leave only by being consumed (needs, inputs) or spoiling.
// world.ledger.drift is the difference between the money supply before and after a tick that no documented flow
// explains (it must stay 0); world.ledger.external is what other systems (politics, war, commands) added or removed
// between economy ticks.
//
// Units: a pop's size is in hundreds of people; NEEDS and BUILDINGS' in/out are per size unit (100 people) per month.
// A building level employs ECON.CAP_PER_LEVEL size units (WORKERS_PER_LEVEL / 10: a level is a thousand workers).

import { GOODS, GOOD_INFO, BUILDINGS, WORKERS_PER_LEVEL, NEEDS, JOB_CLASS, JOBS, TERRAIN_INFO, TERRAIN_NAMES, RESOURCES,
    CULTURE_TENETS, RELIGION_TENETS } from './defs.js';
import { logEvent, hexDistance, modSum } from './state.js';
import { Rng, seedState } from './rng.js';
import { compliance } from './politics.js';

export const ECON = {
    CAP_PER_LEVEL: Math.max(1, Math.round(WORKERS_PER_LEVEL / 10)),
    MAX_LEVEL: 5,
    MAX_BUILDINGS_PER_PROVINCE: 24,
    MAX_POPS: 1400,
    PRICE_MIN_PCT: 20, PRICE_MAX_PCT: 500, PRICE_STEP_PCT: 10,
    SPOIL_FOOD_PCT: 10, SPOIL_PCT: 3,
    // share of a building's value added that goes to its workers, by owner (a pop that works its own building keeps all)
    WAGE_SHARE: { pop: 65, char: 65, realm: 70, guild: 75, clergy: 70, merchant_house: 60, community: 80, mercenary_company: 60, inst: 70 },
    STIPEND: { priest: 90, soldier: 80, scholar: 100 },  // coin per size unit a month, paid by the owner of a temple, barracks, school
    MANOR_DUES_PCT: 8,       // of what a province's land buildings yield, owed in kind to its (staffed) manor
    TITHE_IN_KIND_PCT: 4,    // of the same, owed in kind to its (staffed) temple
    TITHE_PCT: 3, TITHE_HIERARCHICAL_PCT: 5,
    VASSAL_KEEP_PCT: 50,     // a vassal holder keeps this share of the tax his province pays
    TAX_FARM_PCT: 70,        // a tax farmer pays the realm this share of the tax owed (before evasion)
    ARMY_COST_PER_100: 40,   // coin a month per 100 men, spent where the army stands (provisions, pay)
    COURT_BASE: 20, COURT_PER_PROVINCE: 4,
    // a realm spends ECON.WORKS_PCT of its treasury above RESERVE.realmMonths of income on public works (wages)
    COST_SCALE: 10,          // a level costs BUILDINGS.cost × level × COST_SCALE, paid as wages to the province's builders
    MARKET_PAYOUT_PCT: 30,   // of a market's cash paid each month to its market buildings (merchants and their owners)
    MARKET_FLOAT_PER_PROVINCE: 400,
    MATERIALS_PCT: { timber: 15, stone: 15 },   // of a construction's cost spent on materials
    // a market's monthly import capacity (coin of goods at the exporter's price): base + its exchanges + its merchants,
    // then + 5% per coastal province (≤30%) + culture/religion 'trade' tenets + 'trade' modifiers
    TRADE_BASE: 1000, TRADE_PER_MARKET_WORKER: 100, TRADE_PER_MARKET_LEVEL: 200, TRADE_PER_MERCHANT: 40,
    TRADE_MARGIN_PCT: 110,   // goods move only when the dear price is above this share of the cheap one (plus the tariff)
    PRODUCTIVITY_PCT: 130,   // every building's output (defs' out per 100 workers, raised so a realistic job mix feeds itself)
    GROWTH_FED: 17, GROWTH_FED_POOR: 9, STARVE_PER_POINT: 4,   // per 10,000 a month (see growth())
    CARRY_PER_FOOD_LEVEL: 5, // each level of a farm, pasture or fishery feeds this many more size units
    LAND_WITHOUT_INPUTS_PCT: 50, // land buildings (camps, mines, fisheries) still work at this share without their tools
    // what holders do with money beyond a reserve: spend this share of the excess a month, on comforts at the market
    // and, for the rest, on servants and labour (wages to the working pops where they live)
    SPEND_PCT: { pop: 10, char: 6, inst: 5 },
    RESERVE: { popMonths: 6, char: 500, inst: 500, realmMonths: 6 },
    WORKS_PCT: 10,
};

const G = GOODS.length;
const FOODS = GOODS.map((g, i) => (GOOD_INFO[g].food ? i : -1)).filter((i) => i >= 0);
const BASE = GOODS.map((g) => GOOD_INFO[g].base);
const gi = (name) => GOODS.indexOf(name);
const NEED_KEYS = ['food', 'cloth', 'tools', 'wine', 'luxuries'];
const LAND_TYPES = new Set(['farm', 'pasture', 'stud', 'vineyard', 'fishery', 'lumbercamp', 'quarry', 'mine', 'saltworks']);
const STIPEND_TYPES = new Set(['temple', 'barracks', 'school']);
// a building without a resource requirement gets +50% where the province has the matching resource
const RESOURCE_BONUS = { quarry: 'stone', lumbercamp: 'timber', fishery: 'fish', pasture: 'horses' };

// ───────────────────────────── helpers ─────────────────────────────

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const priceMin = (g) => Math.max(1, Math.floor(BASE[g] * ECON.PRICE_MIN_PCT / 100));
const priceMax = (g) => Math.floor(BASE[g] * ECON.PRICE_MAX_PCT / 100);
const outGood = (def) => { const k = Object.keys(def.out)[0]; return k ? gi(k) : -1; };
const capOf = (b) => b.level * ECON.CAP_PER_LEVEL;

/** split integer `total` among weights (cumulative floor: exact total, deterministic) */
function apportion(total, weights) {
    let sum = 0; for (const w of weights) sum += w;
    const out = new Array(weights.length).fill(0);
    if (sum <= 0 || total <= 0) return out;
    let cum = 0, prev = 0;
    for (let i = 0; i < weights.length; i++) { cum += weights[i]; const v = Math.floor(total * cum / sum); out[i] = v - prev; prev = v; }
    return out;
}

function hasResource(p, name) { return (p.resources || []).some((r) => r === name || RESOURCES[r] === name); }

function provTerrains(world, p) {
    const s = new Set([TERRAIN_NAMES[p.terrain]]);
    for (const t of p.tiles) s.add(TERRAIN_NAMES[world.map.terrain[t]]);
    return s;
}

/** may this building type stand in this province? (urban buildings also in market centres) */
export function buildingAllowed(world, p, type) {
    const def = BUILDINGS[type]; if (!def) return false;
    if (def.resource && !hasResource(p, def.resource)) return false;
    if (def.coastal && !p.coastal) return false;
    if (def.urban && !(p.urban >= 1 || (world.markets[p.market] && world.markets[p.market].center === p.id))) return false;
    if (def.terrain) {
        const ts = provTerrains(world, p);
        if (!def.terrain.some((t) => ts.has(t)) && !(type === 'farm' && p.river)) return false;
    }
    return true;
}

function sumTenets(list, table, key) { let s = 0; for (const t of list || []) { const v = table[t] && table[t][key]; if (typeof v === 'number') s += v; } return s; }
function produceTenet(list, table, good) { let s = 0; for (const t of list || []) { const pr = table[t] && table[t].produce; if (pr && pr[good]) s += pr[good]; } return s; }

function needsOf(ctx, pop) {
    const n = NEEDS[JOB_CLASS[pop.job] || 'basic'];
    const rel = ctx.religion.get(pop.religion);
    const mod = rel ? sumTenets(rel.tenets, RELIGION_TENETS, 'needs') : 0;
    const want = {};
    for (const k of NEED_KEYS) want[k] = n[k] ? Math.max(0, Math.round(n[k] * pop.size * (100 + mod) / 100)) : 0;
    return want;
}
function needsValue(want, prices) {
    let v = 0;
    for (const k of NEED_KEYS) if (want[k]) v += want[k] * (k === 'food' ? Math.min(...FOODS.map((g) => prices[g])) : prices[gi(k)]);
    return v;
}

// ── money holders ──
function holderOf(ctx, ref) {
    if (!ref) return null;
    if (ref.kind === 'pop') return ctx.pop.get(ref.id) || null;
    if (ref.kind === 'char') return ctx.char.get(ref.id) || null;
    if (ref.kind === 'inst') return ctx.inst.get(ref.id) || null;
    if (ref.kind === 'realm') return ctx.realm.get(ref.id) || null;
    return null;
}
function balance(ctx, ref) {
    const h = holderOf(ctx, ref); if (!h) return 0;
    return ref.kind === 'realm' ? h.treasury : h.wealth;
}
/** add money to a holder (a missing holder's coin is parked in world.ledger.unclaimed, never lost) */
function give(ctx, ref, amt) {
    if (amt === 0) return;
    const h = holderOf(ctx, ref);
    if (!h) { ctx.world.ledger.unclaimed += amt; return; }
    if (ref.kind === 'realm') h.treasury += amt; else h.wealth += amt;
    if (ref.kind === 'pop') h.income += amt;
}
/** take up to amt (all of it from a realm if allowDebt); returns what was taken */
function take(ctx, ref, amt, allowDebt = false) {
    if (amt <= 0) return 0;
    const h = holderOf(ctx, ref); if (!h) return 0;
    if (ref.kind === 'realm') { const t = allowDebt ? amt : Math.max(0, Math.min(amt, h.treasury)); h.treasury -= t; return t; }
    const t = Math.max(0, Math.min(amt, h.wealth)); h.wealth -= t; return t;
}

/** every coin in the world (the conserved quantity) */
export function moneySupply(world) {
    let s = 0;
    for (const p of world.pops) s += p.wealth;
    for (const c of world.characters) s += c.wealth;
    for (const i of world.institutions) s += i.wealth;
    for (const r of world.realms) s += r.treasury;
    for (const m of world.markets) { s += m.cash || 0; if (m.pending) for (const v of m.pending) s += v; }
    return s + ((world.ledger && world.ledger.unclaimed) || 0);
}
/** every unit of goods in market stocks, by good */
export function goodsInStock(world) {
    const out = new Array(G).fill(0);
    for (const m of world.markets) for (let g = 0; g < G; g++) out[g] += m.stock[g];
    return out;
}

function makeCtx(world) {
    const ctx = {
        world,
        prov: new Map(world.provinces.map((p) => [p.id, p])),
        pop: new Map(world.pops.map((p) => [p.id, p])),
        char: new Map(world.characters.map((c) => [c.id, c])),
        inst: new Map(world.institutions.map((i) => [i.id, i])),
        realm: new Map(world.realms.map((r) => [r.id, r])),
        culture: new Map(world.cultures.map((c) => [c.id, c])),
        religion: new Map(world.religions.map((r) => [r.id, r])),
        popsByProv: new Map(),
        flows: new Map(),
        emp: new Map(),
    };
    for (const p of world.provinces) ctx.popsByProv.set(p.id, []);
    for (const pop of world.pops) { const a = ctx.popsByProv.get(pop.province); if (a) a.push(pop); }
    return ctx;
}
function flow(ctx, realmId) {
    let f = ctx.flows.get(realmId);
    if (!f) { f = { tax: 0, tariff: 0, farm: 0, vassalTax: 0, occupation: 0, buildings: 0, marketDues: 0, tributeIn: 0,
        army: 0, court: 0, stipends: 0, inputs: 0, works: 0, tributeOut: 0 }; ctx.flows.set(realmId, f); }
    return f;
}
const realmAlive = (ctx, id) => { const r = ctx.realm.get(id); return !!(r && r.alive !== false); };
const charAlive = (ctx, id) => { const c = ctx.char.get(id); return !!(c && c.alive !== false); };

function ownerName(ctx, ref) {
    const h = holderOf(ctx, ref); if (!h) return 'someone';
    if (ref.kind === 'pop') { const c = ctx.culture.get(h.culture); return `the ${c ? c.name + ' ' : ''}${h.job}s`; }
    return h.name || 'someone';
}

// ───────────────────────────── setup ─────────────────────────────

/** markets, buildings with owners, staffing, starting coin */
export function setupEconomy(world) {
    const rng = Rng.fromSeed(world.seed + ':economy');
    for (const p of world.provinces) {
        if (!Array.isArray(p.buildings)) p.buildings = [];
        if (p.taxCollector === undefined) p.taxCollector = null;
        if (typeof p.devastation !== 'number') p.devastation = 0;
        p.econ = { production: new Array(G).fill(0), tax: 0, taxOwed: 0, income: 0 };
    }
    world.ledger = { coined: 0, unclaimed: 0, external: 0, drift: 0, total: 0, last: null };
    buildMarkets(world);
    const ctx = makeCtx(world);
    if (!world.provinces.some((p) => p.buildings.length)) createBuildings(ctx, rng);
    for (const pop of world.pops) {
        if (typeof pop.income !== 'number') pop.income = 0;
        if (typeof pop.needsMet !== 'number') pop.needsMet = 80;
        pop.grow = pop.grow || 0;
        const m = world.markets[ctx.prov.get(pop.province)?.market];
        const want = needsOf(ctx, pop);
        const purse = 2 * needsValue(want, m ? m.prices : BASE);
        if (pop.wealth < purse) { world.ledger.coined += purse - pop.wealth; pop.wealth = purse; }
    }
    for (const m of world.markets) { m.cash = ECON.MARKET_FLOAT_PER_PROVINCE * m.provinces.length; world.ledger.coined += m.cash; }
    staff(ctx);
    for (const p of world.provinces) for (const b of p.buildings) b.wageRate = estimateWage(ctx, p, b);
    world.ledger.total = moneySupply(world);
}

function buildMarkets(world) {
    const provs = world.provinces.filter((p) => p.tiles && p.tiles.length);
    const n = provs.length;
    world.markets = [];
    if (!n) return;
    const K = Math.min(n, clamp(Math.round(n / 9), 12, 20));
    const landTiles = provs.reduce((a, p) => a + p.tiles.length, 0);
    const minD = Math.max(2, Math.floor(Math.sqrt(landTiles / K)));
    const capitals = new Set(world.realms.map((r) => r.capital));
    const score = (p) => (p.urban || 0) * 10 + (capitals.has(p.id) ? 15 : 0) + (p.coastal ? 2 : 0) + (p.river ? 2 : 0);
    const cand = provs.slice().sort((a, b) => score(b) - score(a) || a.id - b.id);
    const centers = [];
    const map = world.map;
    for (const p of cand) {
        if (centers.length >= K) break;
        if (score(p) <= 0) break;
        if (centers.every((c) => hexDistance(map, c.center, p.center) >= minD)) centers.push(p);
    }
    while (centers.length < K) {   // farthest-point fill
        let best = null, bestD = -1;
        for (const p of provs) {
            if (centers.includes(p)) continue;
            const d = centers.length ? Math.min(...centers.map((c) => hexDistance(map, c.center, p.center))) : 0;
            if (d > bestD) { bestD = d; best = p; }
        }
        if (!best) break;
        centers.push(best);
    }
    // Dijkstra over the province graph from every centre; crossing out of the centre's realm costs extra
    const byId = new Map(provs.map((p) => [p.id, p]));
    const dist = new Map(), owner = new Map();
    centers.forEach((c, i) => { dist.set(c.id, 0); owner.set(c.id, i); });
    const done = new Set();
    for (;;) {
        let u = null, ud = Infinity;
        for (const [id, d] of dist) if (!done.has(id) && (d < ud || (d === ud && id < u))) { u = id; ud = d; }
        if (u === null) break;
        done.add(u);
        const mi = owner.get(u), cRealm = centers[mi].owner;
        for (const nb of byId.get(u).neighbors) {
            const q = byId.get(nb); if (!q) continue;
            const nd = ud + 2 + (q.owner !== cRealm ? 3 : 0);
            const od = dist.get(nb);
            if (od === undefined || nd < od || (nd === od && mi < owner.get(nb))) { dist.set(nb, nd); owner.set(nb, mi); }
        }
    }
    centers.forEach((c, i) => {
        world.markets.push({ id: i, name: c.name || `Market ${i + 1}`, provinces: [], center: c.id,
            prices: BASE.slice(), supply: new Array(G).fill(0), demand: new Array(G).fill(0), stock: new Array(G).fill(0),
            cash: 0, neighbors: [], trade: [], pending: new Array(G).fill(0), pendingSold: new Array(G).fill(0) });
    });
    for (const p of provs) {
        let mi = owner.get(p.id);
        if (mi === undefined) {  // an island the graph doesn't reach: the nearest centre
            let bd = Infinity; mi = 0;
            centers.forEach((c, i) => { const d = hexDistance(map, c.center, p.center); if (d < bd) { bd = d; mi = i; } });
        }
        p.market = mi; world.markets[mi].provinces.push(p.id);
    }
    // neighbouring markets: provinces touch, or across the sea (province.seaNeighbors, or a sea zone's coasts)
    const link = new Set();
    const add = (a, b) => { if (a !== b && a >= 0 && b >= 0) { link.add(a * 1000 + b); link.add(b * 1000 + a); } };
    for (const p of provs) {
        for (const nb of p.neighbors) { const q = byId.get(nb); if (q) add(p.market, q.market); }
        for (const nb of p.seaNeighbors || []) { const q = byId.get(nb); if (q) add(p.market, q.market); }
    }
    for (const z of world.seaZones || []) {
        const ps = (z && (z.provinces || z.coasts || z.coastalProvinces)) || [];
        const ms = [...new Set(ps.map((id) => byId.get(id)).filter(Boolean).map((p) => p.market))];
        for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) add(ms[i], ms[j]);
    }
    for (const m of world.markets) m.neighbors = world.markets.filter((o) => link.has(m.id * 1000 + o.id)).map((o) => o.id);
}

// owners for setup and investment
function findInst(ctx, kind, p, filter = () => true) {
    let best = null, bd = Infinity;
    for (const inst of ctx.world.institutions) {
        if (inst.kind !== kind || !filter(inst)) continue;
        const seat = ctx.prov.get(inst.seat);
        let d = seat ? hexDistance(ctx.world.map, seat.center, p.center) : 999;
        if (seat && seat.owner !== p.owner) d += 50;
        if (inst.seat === p.id) d = -1;
        if (d < bd) { bd = d; best = inst; }
    }
    return best;
}
function findMerchantChar(ctx, p) {
    let best = null, bd = Infinity;
    for (const c of ctx.world.characters) {
        if (c.alive === false || c.role !== 'merchant') continue;
        const loc = ctx.prov.get(c.location);
        const d = loc ? hexDistance(ctx.world.map, loc.center, p.center) : 999;
        if (d < bd) { bd = d; best = c; }
    }
    return best;
}
const clergyFor = (ctx, p, religion) => findInst(ctx, 'clergy', p, (i) => i.religion === religion);
const guildFor = (ctx, p, pop) => findInst(ctx, 'guild', p, (i) => (i.job == null || i.job === pop.job) && (i.culture == null || i.culture < 0 || i.culture === pop.culture || i.seat === p.id));
function merchantOwner(ctx, p) {
    const h = findInst(ctx, 'merchant_house', p); if (h) return { kind: 'inst', id: h.id };
    const c = findMerchantChar(ctx, p); if (c) return { kind: 'char', id: c.id };
    return null;
}
const holderRef = (ctx, p) => (p.holder >= 0 && charAlive(ctx, p.holder) ? { kind: 'char', id: p.holder } : null);
const realmRef = (ctx, p) => (p.owner >= 0 && realmAlive(ctx, p.owner) ? { kind: 'realm', id: p.owner } : null);

const JOB_TYPES = {};
for (const [t, d] of Object.entries(BUILDINGS)) (JOB_TYPES[d.job] ||= []).push(t);
const PRIMARY = { farmer: ['farm', 'vineyard'], herder: ['pasture', 'stud'], fisher: ['fishery'], woodcutter: ['lumbercamp'],
    miner: ['quarry', 'mine', 'saltworks'], artisan: ['weaver', 'smithy', 'jeweller'], merchant: ['market'], priest: ['temple'],
    soldier: ['barracks'], noble: ['manor'], scholar: ['school'] };

function setupOwner(ctx, rng, p, pop, type) {
    const self = { kind: 'pop', id: pop.id };
    const r = rng.int(100);
    const holder = holderRef(ctx, p), realm = realmRef(ctx, p);
    const gentry = (ctx.popsByProv.get(p.id) || []).find((q) => q.job === 'noble');
    const or = (...refs) => refs.find(Boolean) || self;
    switch (type) {
        case 'farm': case 'vineyard': {
            if (r < 55) return self;
            if (r < 75) return or(holder);
            if (r < 85) return or(gentry && { kind: 'pop', id: gentry.id }, holder);
            const cl = clergyFor(ctx, p, pop.religion); return or(cl && { kind: 'inst', id: cl.id }, holder);
        }
        case 'pasture': case 'stud': {
            if (r < 70) return self;
            if (r < 90) return or(holder);
            const cl = clergyFor(ctx, p, pop.religion); return or(cl && { kind: 'inst', id: cl.id }, holder);
        }
        case 'fishery': return r < 75 ? self : r < 90 ? or(merchantOwner(ctx, p)) : or(holder);
        case 'lumbercamp': return r < 50 ? self : r < 80 ? or(holder) : or(realm);
        case 'quarry': return r < 50 ? self : or(realm, holder);
        case 'mine': case 'saltworks': return r < 45 ? or(realm) : r < 80 ? or(merchantOwner(ctx, p), realm) : or(holder);
        case 'weaver': case 'smithy': case 'jeweller': {
            if (r < 45) return self;
            if (r < 80) { const g = guildFor(ctx, p, pop); return or(g && { kind: 'inst', id: g.id }, merchantOwner(ctx, p)); }
            return or(merchantOwner(ctx, p));
        }
        case 'market': {
            if (r < 40) return self;
            if (r < 80) { const h = findInst(ctx, 'merchant_house', p); return or(h && { kind: 'inst', id: h.id }, merchantOwner(ctx, p)); }
            const c = findMerchantChar(ctx, p); return or(c && { kind: 'char', id: c.id });
        }
        case 'temple': { const cl = clergyFor(ctx, p, pop.religion); return or(cl && { kind: 'inst', id: cl.id }); }
        case 'barracks': return or(realm);
        case 'manor': return or(holder);
        case 'school': { if (r < 50) return or(realm); const cl = clergyFor(ctx, p, pop.religion); return or(cl && { kind: 'inst', id: cl.id }, realm); }
        default: return self;
    }
}

function newBuilding(type, level, owner) { return { type, level, owner, workers: 0, profit: 0, staff: [], frac: 0, out: 0, revenue: 0, inputCost: 0, wageRate: 0 }; }

function createBuildings(ctx, rng) {
    const { world } = ctx;
    for (const p of world.provinces) {
        const pops = ctx.popsByProv.get(p.id);
        for (const pop of pops) {
            const type = (PRIMARY[pop.job] || []).find((t) => buildingAllowed(world, p, t));
            if (!type) continue;   // no work here for this job: the pop starts unemployed and may switch
            let left = pop.size;
            while (left > 0 && p.buildings.length < ECON.MAX_BUILDINGS_PER_PROVINCE) {
                const lv = clamp(Math.ceil(left / ECON.CAP_PER_LEVEL), 1, ECON.MAX_LEVEL);
                // one temple, manor, barracks, school, market per owner per province: grow it instead of adding another
                const same = STIPEND_TYPES.has(type) || type === 'manor' || type === 'market'
                    ? p.buildings.find((b) => b.type === type) : null;
                if (same) { same.level = clamp(same.level + Math.ceil(left / ECON.CAP_PER_LEVEL), 1, ECON.MAX_LEVEL); break; }
                p.buildings.push(newBuilding(type, lv, setupOwner(ctx, rng, p, pop, type)));
                left -= lv * ECON.CAP_PER_LEVEL;
            }
        }
        // estates: one small secondary building where the land allows and the job is present
        const jobs = new Set(pops.map((q) => q.job));
        for (const [type, job, own] of [['vineyard', 'farmer', 'clergy'], ['stud', 'herder', 'holder'], ['mine', 'miner', 'realm'],
            ['saltworks', 'miner', 'merchant'], ['jeweller', 'artisan', 'merchant'], ['smithy', 'artisan', 'guild'],
            ['fishery', 'fisher', 'merchant'], ['lumbercamp', 'woodcutter', 'holder']]) {
            if (!jobs.has(job) || p.buildings.some((b) => b.type === type) || !buildingAllowed(world, p, type)) continue;
            if (p.buildings.length >= ECON.MAX_BUILDINGS_PER_PROVINCE) break;
            const pop = pops.find((q) => q.job === job);
            let owner = null;
            if (own === 'clergy') { const c = clergyFor(ctx, p, pop.religion); owner = c && { kind: 'inst', id: c.id }; }
            else if (own === 'guild') { const g = guildFor(ctx, p, pop); owner = g && { kind: 'inst', id: g.id }; }
            else if (own === 'merchant') owner = merchantOwner(ctx, p);
            else if (own === 'realm') owner = realmRef(ctx, p);
            p.buildings.push(newBuilding(type, 1, owner || holderRef(ctx, p) || realmRef(ctx, p) || { kind: 'pop', id: pop.id }));
        }
    }
    // every market centre has a market building (the merchants' exchange)
    for (const m of world.markets) {
        const p = ctx.prov.get(m.center);
        if (p.buildings.some((b) => b.type === 'market')) continue;
        const mp = ctx.popsByProv.get(p.id).find((q) => q.job === 'merchant');
        p.buildings.push(newBuilding('market', 1, merchantOwner(ctx, p) || (mp && { kind: 'pop', id: mp.id }) || realmRef(ctx, p) || holderRef(ctx, p) || { kind: 'realm', id: p.owner }));
    }
}

// ───────────────────────────── staffing ─────────────────────────────

/** owners that no longer exist pass to an heir, the holder, or the realm */
function fixOwners(ctx) {
    for (const p of ctx.world.provinces) {
        const pops = ctx.popsByProv.get(p.id);
        for (const b of p.buildings) {
            const o = b.owner;
            let ok = !!holderOf(ctx, o);
            if (ok && o.kind === 'char' && !charAlive(ctx, o.id)) {
                const c = ctx.char.get(o.id);
                if (c.heir >= 0 && charAlive(ctx, c.heir)) { b.owner = { kind: 'char', id: c.heir }; continue; }
                ok = false;
            }
            if (ok && o.kind === 'realm' && !realmAlive(ctx, o.id)) ok = false;
            if (ok) continue;
            const job = BUILDINGS[b.type].job;
            const same = pops.find((q) => q.job === job);
            b.owner = holderRef(ctx, p) || realmRef(ctx, p) || (same && { kind: 'pop', id: same.id }) || (pops[0] && { kind: 'pop', id: pops[0].id }) || b.owner;
        }
    }
}

function staff(ctx) {
    ctx.emp = new Map();
    for (const p of ctx.world.provinces) {
        const pops = ctx.popsByProv.get(p.id) || [];
        for (const b of p.buildings) { b.workers = 0; b.staff = []; }
        const assign = (pop, b) => {
            const free = capOf(b) - b.workers, e = ctx.emp.get(pop.id) || 0, n = Math.min(free, pop.size - e);
            if (n <= 0) return;
            b.workers += n; b.staff.push([pop.id, n]); ctx.emp.set(pop.id, e + n);
        };
        for (const pop of pops) for (const b of p.buildings) if (b.owner.kind === 'pop' && b.owner.id === pop.id && BUILDINGS[b.type].job === pop.job) assign(pop, b);
        const byJob = new Map();
        for (const b of p.buildings) { const j = BUILDINGS[b.type].job; if (!byJob.has(j)) byJob.set(j, []); byJob.get(j).push(b); }
        for (const list of byJob.values()) list.sort((a, b) => (b.wageRate || 0) - (a.wageRate || 0));
        for (const pop of pops) for (const b of byJob.get(pop.job) || []) assign(pop, b);
    }
}

function wageShare(ctx, b) {
    const o = b.owner;
    if (o.kind === 'pop') return b.staff.some(([id]) => id === o.id) ? 100 : ECON.WAGE_SHARE.pop;
    if (o.kind === 'inst') { const i = ctx.inst.get(o.id); return (i && ECON.WAGE_SHARE[i.kind]) || ECON.WAGE_SHARE.inst; }
    return ECON.WAGE_SHARE[o.kind] || 65;
}

function staffMult(ctx, b, good) {
    if (!b.workers) return 0;
    let s = 0;
    const name = GOODS[good];
    for (const [id, n] of b.staff) {
        const pop = ctx.pop.get(id); if (!pop) continue;
        const c = ctx.culture.get(pop.culture), r = ctx.religion.get(pop.religion);
        s += n * ((c ? produceTenet(c.tenets, CULTURE_TENETS, name) : 0) + (r ? produceTenet(r.tenets, RELIGION_TENETS, name) : 0));
    }
    return Math.round(s / b.workers);
}

/** percent multiplier on a building's output */
function prodMult(ctx, p, b, good) {
    let m = 100;
    const rb = RESOURCE_BONUS[b.type];
    if (rb && hasResource(p, rb)) m += 50;
    if (b.type === 'farm') { const t = TERRAIN_NAMES[p.terrain]; m += t === 'plains' ? 10 : (t === 'marsh' || t === 'jungle') ? -20 : 0; if (p.river) m += 20; }
    if (b.type === 'pasture' && p.river) m += 10;
    m += staffMult(ctx, b, good);
    m += modSum(ctx.world, 'province', p.id, 'production');
    if (p.owner >= 0) m += modSum(ctx.world, 'realm', p.owner, 'production');
    m = Math.max(0, m);
    return Math.floor(m * (100 - clamp(p.devastation || 0, 0, 100)) / 100);
}

/** what a size unit would earn in this building, from last month or from prices */
function estimateWage(ctx, p, b) {
    const def = BUILDINGS[b.type];
    const m = ctx.world.markets[p.market]; if (!m) return 0;
    if (STIPEND_TYPES.has(b.type)) return ECON.STIPEND[def.job] || 100;
    if (b.workers > 0) return b.wageRate || 0;   // what it actually paid last month
    const g = outGood(def);
    if (g < 0) return b.wageRate || 40;
    // from prices, scaled down when the market hasn't the inputs for a level's worth of workers
    let avail = 100;
    for (const [k, q] of Object.entries(def.in)) avail = Math.min(avail, Math.floor(m.stock[gi(k)] * 100 / (q * ECON.CAP_PER_LEVEL)));
    if (LAND_TYPES.has(b.type)) avail = Math.max(avail, ECON.LAND_WITHOUT_INPUTS_PCT);
    let v = def.out[GOODS[g]] * m.prices[g] * prodMult(ctx, p, b, g) * ECON.PRODUCTIVITY_PCT / 10000 * clamp(avail, 0, 100) / 100;
    for (const [k, q] of Object.entries(def.in)) v -= q * m.prices[gi(k)] * clamp(avail, 0, 100) / 100;
    return Math.max(0, Math.floor(v * wageShare(ctx, b) / 100));
}

// ───────────────────────────── the tick ─────────────────────────────

export function economyTick(world) {
    if (!world.markets || !world.markets.length || !world.ledger) return;
    const ctx = makeCtx(world);
    ctx.rng = new Rng(seedState(world.seed + ':econ:' + world.turn));
    const L = world.ledger;
    const before = moneySupply(world);
    L.external += before - L.total;

    for (const pop of world.pops) pop.income = 0;
    ctx.profits = [];   // { prov, ref, amt }: owners' taxable profit, by province
    const M = world.markets.length;
    ctx.pool = Array.from({ length: M }, () => new Array(G).fill(0));
    ctx.sold = Array.from({ length: M }, () => new Array(G).fill(0));
    ctx.fresh = Array.from({ length: M }, () => new Array(G).fill(0));
    ctx.producers = Array.from({ length: M }, () => Array.from({ length: G }, () => []));
    ctx.ownFood = new Map();
    // last month's construction purchases are paid out with this month's sales
    for (const m of world.markets) { ensureMarket(m); for (let g = 0; g < G; g++) { ctx.pool[m.id][g] += m.pending[g]; ctx.sold[m.id][g] += m.pendingSold[g]; m.pending[g] = 0; m.pendingSold[g] = 0; } }
    for (const m of world.markets) { m.demand = new Array(G).fill(0); m.supply = new Array(G).fill(0); m.trade = []; }
    for (const p of world.provinces) p.econ = { production: new Array(G).fill(0), tax: 0, taxOwed: 0, income: 0 };

    fixOwners(ctx);
    staff(ctx);
    production(ctx);
    consumption(ctx);
    prices(ctx);
    trade(ctx);
    income(ctx);
    taxes(ctx);
    investment(ctx);
    growth(ctx);
    spoil(world);

    const after = moneySupply(world);
    L.drift += after - before;
    L.total = after;
}

// 1. production
function production(ctx) {
    const { world } = ctx;
    const all = [];
    for (const p of world.provinces) for (const b of p.buildings) { b.out = 0; b.revenue = 0; b.inputCost = 0; b.stipend = 0; b.supplied = 100; all.push([p, b]); }
    const n = all.length, off = n ? world.turn % n : 0;
    const order = []; for (let k = 0; k < n; k++) order.push(all[(k + off) % n]);
    const phaseA = order.filter(([, b]) => !Object.keys(BUILDINGS[b.type].in).length);
    const phaseB = order.filter(([, b]) => Object.keys(BUILDINGS[b.type].in).length);
    for (const [p, b] of phaseA) produce(ctx, p, b, 100);
    for (const [p, b] of phaseB) {
        const m = world.markets[p.market]; if (!m || !b.workers) { b.supplied = 0; continue; }
        const def = BUILDINGS[b.type];
        const req = Object.entries(def.in).map(([k, q]) => [gi(k), q * b.workers]);
        let f = 100, cost = 0;
        for (const [g, r] of req) { m.demand[g] += r; f = Math.min(f, Math.floor(m.stock[g] * 100 / r)); cost += r * m.prices[g]; }
        const purse = balance(ctx, b.owner);
        if (cost > 0) f = Math.min(f, Math.floor(Math.max(0, purse) * 100 / cost));
        f = clamp(f, 0, 100);
        let paid = 0;
        for (const [g, r] of req) {
            const q = Math.min(m.stock[g], Math.ceil(r * f / 100));
            if (q <= 0) continue;
            const c = take(ctx, b.owner, q * m.prices[g]);
            const got = Math.min(q, Math.floor(c / m.prices[g]));
            const refund = c - got * m.prices[g];
            if (refund) give(ctx, b.owner, refund);
            m.stock[g] -= got; ctx.pool[m.id][g] += got * m.prices[g]; ctx.sold[m.id][g] += got; paid += got * m.prices[g];
        }
        b.inputCost = paid; b.supplied = f;
        if (b.owner.kind === 'pop') { const pop = ctx.pop.get(b.owner.id); if (pop) pop.income -= paid; }   // income is net of what it buys for its own workshop
        if (b.owner.kind === 'realm') flow(ctx, b.owner.id).inputs += paid;
        produce(ctx, p, b, LAND_TYPES.has(b.type) ? ECON.LAND_WITHOUT_INPUTS_PCT + Math.floor((100 - ECON.LAND_WITHOUT_INPUTS_PCT) * f / 100) : f);
    }
    // the supply a price answers to: this month's goods and a quarter of what was left from before
    for (const m of world.markets) for (let g = 0; g < G; g++) {
        const fresh = ctx.fresh[m.id][g], old = Math.max(0, m.stock[g] + ctx.sold[m.id][g] - fresh);
        m.supply[g] = fresh + Math.floor(old / 4);
    }
}
function produce(ctx, p, b, inFrac) {
    const def = BUILDINGS[b.type], g = outGood(def);
    const m = ctx.world.markets[p.market];
    if (g < 0 || !m || !b.workers) return;
    const raw = def.out[GOODS[g]] * b.workers * prodMult(ctx, p, b, g) * inFrac * ECON.PRODUCTIVITY_PCT + (b.frac || 0);
    const q = Math.floor(raw / 1000000); b.frac = raw % 1000000;
    if (q <= 0) return;
    p.econ.production[g] += q;
    // dues in kind: the manor's share and the temple's tithe of what the land yields, sold at market for them
    let left = q;
    if (LAND_TYPES.has(b.type)) {
        for (const [type, pct] of [['manor', ECON.MANOR_DUES_PCT], ['temple', ECON.TITHE_IN_KIND_PCT]]) {
            const takers = p.buildings.filter((x) => x.type === type && x.workers > 0);
            if (!takers.length) continue;
            const due = Math.floor(q * pct / 100); if (due <= 0) continue;
            apportion(due, takers.map((x) => x.level)).forEach((v, k) => {
                if (v <= 0) return;
                m.stock[g] += v; ctx.fresh[m.id][g] += v; ctx.producers[m.id][g].push({ b: takers[k], out: v });
            });
            left -= due;
        }
    }
    // subsistence: the people who grow food eat their share of it first; only the rest goes to market
    let eaten = 0;
    if (GOOD_INFO[GOODS[g]].food) {
        const shares = apportion(left, b.staff.map(([, n]) => n));
        b.staff.forEach(([id], k) => {
            const pop = ctx.pop.get(id); if (!pop) return;
            const had = ctx.ownFood.get(id) || 0;
            const e = Math.min(shares[k], Math.max(0, needsOf(ctx, pop).food - had));
            if (e > 0) { ctx.ownFood.set(id, had + e); eaten += e; }
        });
    }
    b.eaten = eaten;
    const sell = left - eaten;
    if (sell <= 0) return;
    b.out = sell; b.good = g;
    m.stock[g] += sell; ctx.fresh[m.id][g] += sell; ctx.producers[m.id][g].push({ b, out: sell });
}

// 2. consumption: pops' needs (food first, cheapest food first), rich pops' and characters' comforts
function consumption(ctx) {
    const { world } = ctx;
    ctx.foodMet = new Map();
    const byMarket = world.markets.map(() => []);
    for (const pop of world.pops) { const p = ctx.prov.get(pop.province); if (p && p.market >= 0) byMarket[p.market].push(pop); }
    for (const m of world.markets) {
        const pops = byMarket[m.id];
        const want = pops.map((pop) => needsOf(ctx, pop));
        const got = pops.map((pop) => ({ food: ctx.ownFood.get(pop.id) || 0, cloth: 0, tools: 0, wine: 0, luxuries: 0 }));
        const buy = (g, reqs, onGot) => {   // proportional rationing of one good among requests [i, qty]
            let R = 0; const rs = reqs.map(([i, q]) => { const a = Math.max(0, Math.min(q, Math.floor(pops[i].wealth / m.prices[g]))); R += a; return a; });
            m.demand[g] += R;
            if (!R) return;
            const avail = m.stock[g];
            const qs = R <= avail ? rs : apportion(avail, rs);
            reqs.forEach(([i], k) => {
                const q = qs[k]; if (q <= 0) return;
                const c = take(ctx, { kind: 'pop', id: pops[i].id }, q * m.prices[g]);
                m.stock[g] -= q; ctx.pool[m.id][g] += c; ctx.sold[m.id][g] += q;
                onGot(i, q);
            });
        };
        // food: the cheapest first; foods priced within a quarter of the cheapest count as one, shared by their stocks
        const foods = FOODS.slice().sort((a, b) => m.prices[a] - m.prices[b] || a - b);
        const group = foods.filter((g) => m.stock[g] > 0 && m.prices[g] * 100 <= m.prices[foods[0]] * 125);
        const gStock = group.reduce((a, g) => a + m.stock[g], 0);
        const need0 = want.map((w, i) => w.food - got[i].food);
        if (group.length > 1) for (const g of group) buy(g, pops.map((_, i) => [i, Math.min(want[i].food - got[i].food, Math.ceil(need0[i] * m.stock[g] / gStock))]).filter(([, q]) => q > 0), (i, q) => { got[i].food += q; });
        for (const g of foods) buy(g, pops.map((_, i) => [i, want[i].food - got[i].food]).filter(([, q]) => q > 0), (i, q) => { got[i].food += q; });
        for (const k of ['cloth', 'tools', 'wine', 'luxuries']) {
            const g = gi(k);
            buy(g, pops.map((_, i) => [i, want[i][k]]).filter(([, q]) => q > 0), (i, q) => { got[i][k] += q; });
        }
        pops.forEach((pop, i) => {
            const w = want[i];
            const food = w.food ? got[i].food * 100 / w.food : 100;
            let ow = 0, og = 0;
            for (const k of ['cloth', 'tools', 'wine', 'luxuries']) { ow += w[k] * BASE[gi(k)]; og += got[i][k] * BASE[gi(k)]; }
            const other = ow ? og * 100 / ow : 100;
            pop.needsMet = clamp(Math.round(food * 0.6 + other * 0.4), 0, 100);
            ctx.foodMet.set(pop.id, clamp(Math.round(food), 0, 100));
        });
    }
    // holders with money beyond a reserve spend part of the excess: comforts first (wine, luxuries, cloth, tools at
    // the market where they live); the rest of that budget pays servants and labour later this month (spendSurplus)
    ctx.surplus = [];
    const comforts = [gi('luxuries'), gi('wine'), gi('cloth'), gi('tools')];
    const shop = (ref, m, budget) => {
        for (const g of comforts) {
            const pr = m.prices[g];
            const want = Math.floor(budget / pr); m.demand[g] += want;
            const q = Math.min(m.stock[g], want); if (q <= 0) continue;
            const paid = take(ctx, ref, q * pr);
            const got = Math.floor(paid / pr);
            if (paid - got * pr) give(ctx, ref, paid - got * pr);
            m.stock[g] -= got; ctx.pool[m.id][g] += got * pr; ctx.sold[m.id][g] += got;
            budget -= got * pr;
        }
        return budget;
    };
    for (const pop of world.pops) {
        const p = ctx.prov.get(pop.province); const m = p && world.markets[p.market]; if (!m) continue;
        const reserve = ECON.RESERVE.popMonths * needsValue(needsOf(ctx, pop), m.prices);
        if (pop.wealth <= reserve) continue;
        const budget = Math.floor((pop.wealth - reserve) * ECON.SPEND_PCT.pop / 100); if (budget <= 0) continue;
        const ref = { kind: 'pop', id: pop.id };
        ctx.surplus.push([ref, p.id, shop(ref, m, Math.floor(budget / 2)) + budget - Math.floor(budget / 2)]);
    }
    for (const c of world.characters) {
        if (c.alive === false || c.wealth <= ECON.RESERVE.char) continue;
        const p = ctx.prov.get(c.location); const m = p && world.markets[p.market]; if (!m) continue;
        const budget = Math.floor((c.wealth - ECON.RESERVE.char) * ECON.SPEND_PCT.char / 100); if (budget <= 0) continue;
        const ref = { kind: 'char', id: c.id };
        ctx.surplus.push([ref, p.id, shop(ref, m, Math.floor(budget / 2)) + budget - Math.floor(budget / 2)]);
    }
}

// 3. prices move toward base × demand / supply, a bounded step a month, within 20%..500% of base
function prices(ctx) {
    for (const m of ctx.world.markets) for (let g = 0; g < G; g++) {
        const p = m.prices[g], s = m.supply[g], d = m.demand[g];
        let target = s > 0 ? Math.floor(BASE[g] * d / s) : d > 0 ? priceMax(g) : BASE[g];
        target = clamp(target, priceMin(g), priceMax(g));
        const diff = target - p;
        const maxStep = Math.max(1, Math.floor(p * ECON.PRICE_STEP_PCT / 100));
        let mv = Math.trunc(diff / 2); if (mv === 0 && diff !== 0) mv = Math.sign(diff);
        m.prices[g] = clamp(p + clamp(mv, -maxStep, maxStep), priceMin(g), priceMax(g));
    }
}

/** the realm that holds a market's centre now (its tariff applies) */
function marketRealm(ctx, m) {
    const p = ctx.prov.get(m.center); if (!p) return -1;
    return p.controller >= 0 ? p.controller : p.owner;
}

function tradeCapacity(ctx, m) {
    let cap = ECON.TRADE_BASE;
    let coastal = 0;
    for (const id of m.provinces) {
        const p = ctx.prov.get(id); if (p.coastal) coastal++;
        for (const b of p.buildings) if (b.type === 'market') cap += ECON.TRADE_PER_MARKET_WORKER * b.workers + ECON.TRADE_PER_MARKET_LEVEL * b.level;
        for (const pop of ctx.popsByProv.get(id)) if (pop.job === 'merchant') cap += ECON.TRADE_PER_MERCHANT * pop.size;
    }
    const c = ctx.prov.get(m.center);
    let mod = Math.min(30, 5 * coastal);
    const realm = ctx.realm.get(c.owner);
    const cul = ctx.culture.get(realm ? realm.culture : -1), rel = ctx.religion.get(realm ? realm.religion : -1);
    if (cul) mod += sumTenets(cul.tenets, CULTURE_TENETS, 'trade');
    if (rel) mod += sumTenets(rel.tenets, RELIGION_TENETS, 'trade');
    mod += modSum(ctx.world, 'province', c.id, 'trade');
    if (c.owner >= 0) mod += modSum(ctx.world, 'realm', c.owner, 'trade');
    return Math.max(0, Math.floor(cap * (100 + mod) / 100));
}

// 4. trade: each market's merchants buy what is short at home where a neighbouring market has it cheap; the
// goods arrive in the home stock and their sale pays back into the home market's cash. Importing across a border
// pays the importing realm's tariff.
function trade(ctx) {
    const { world } = ctx;
    for (const B of world.markets) {
        let capLeft = tradeCapacity(ctx, B);
        const rB = marketRealm(ctx, B), realmB = ctx.realm.get(rB);
        for (const aid of B.neighbors) {
            const A = world.markets[aid];
            const rA = marketRealm(ctx, A);
            const tariff = rA !== rB && realmB && realmB.alive !== false ? clamp(realmB.tariff || 0, 0, 100) : 0;
            for (let g = 0; g < G; g++) {
                if (capLeft <= 0) break;
                const pA = A.prices[g], pB = B.prices[g];
                if (A.stock[g] <= 0 || pB * 100 <= pA * (ECON.TRADE_MARGIN_PCT + tariff)) continue;
                const short = B.demand[g] - B.supply[g] - B.stock[g];
                if (short <= 0) continue;
                const unit = pA + Math.ceil(pA * tariff / 100);
                let q = Math.min(Math.floor(A.stock[g] / 3), short, Math.floor(capLeft / pA), Math.floor(B.cash / unit));
                if (q <= 0) continue;
                const value = q * pA, duty = Math.floor(value * tariff / 100);
                B.cash -= value + duty;
                ctx.pool[A.id][g] += value; ctx.sold[A.id][g] += q;
                if (duty) { realmB.treasury += duty; flow(ctx, rB).tariff += duty; }
                A.stock[g] -= q; B.stock[g] += q; capLeft -= value;
                B.trade.push({ from: A.id, good: GOODS[g], qty: q, value, tariff: duty });
            }
        }
    }
}

// 5. income: sales revenue to producers, market cash to merchants, manor dues, stipends, then wages and profits
function income(ctx) {
    const { world } = ctx;
    for (const m of world.markets) for (let g = 0; g < G; g++) {
        const pool = ctx.pool[m.id][g]; if (!pool) continue;
        const sold = ctx.sold[m.id][g], fresh = ctx.fresh[m.id][g];
        const toProducers = sold <= fresh ? pool : Math.floor(pool * fresh / sold);
        const prods = ctx.producers[m.id][g];
        const shares = apportion(toProducers, prods.map((e) => e.out));
        let paid = 0; prods.forEach((e, k) => { e.b.revenue += shares[k]; paid += shares[k]; });
        m.cash += pool - paid;   // the sale of old stock and imports: the market's merchants' money
    }
    // market payouts
    for (const m of world.markets) {
        const out = Math.floor(m.cash * ECON.MARKET_PAYOUT_PCT / 100); if (out <= 0) continue;
        const mbs = [];
        for (const id of m.provinces) for (const b of ctx.prov.get(id).buildings) if (b.type === 'market') mbs.push(b);
        const w = mbs.map((b) => b.workers + 2 * b.level);
        if (w.some((x) => x > 0)) { m.cash -= out; apportion(out, w).forEach((v, k) => { mbs[k].revenue += v; }); continue; }
        const r = marketRealm(ctx, m);
        if (realmAlive(ctx, r)) { m.cash -= out; give(ctx, { kind: 'realm', id: r }, out); flow(ctx, r).marketDues += out; }
    }
    for (const p of world.provinces) {
        // stipends paid by the owners of temples, barracks, schools
        for (const b of p.buildings) {
            if (!STIPEND_TYPES.has(b.type) || !b.workers) continue;
            if (b.owner.kind === 'pop' && b.staff.some(([id]) => id === b.owner.id)) continue;   // its own priests: they live on tithes
            const want = b.workers * (ECON.STIPEND[BUILDINGS[b.type].job] || 100);
            const got = take(ctx, b.owner, want);   // no one pays wages on credit (armies are the one debt a realm runs)
            b.stipend = got; b.revenue += got;
            if (b.owner.kind === 'realm') flow(ctx, b.owner.id).stipends += got;
        }
        // split
        for (const b of p.buildings) {
            const stip = STIPEND_TYPES.has(b.type) ? b.stipend : 0;
            const wagesPool = stip ? b.revenue : Math.floor(Math.max(0, b.revenue - b.inputCost) * wageShare(ctx, b) / 100);
            let wages = 0;
            if (b.workers && wagesPool > 0) {
                const parts = apportion(wagesPool, b.staff.map(([, n]) => n));
                b.staff.forEach(([id], k) => { if (parts[k]) { give(ctx, { kind: 'pop', id }, parts[k]); wages += parts[k]; } });
            }
            const ownerGets = b.revenue - wages;
            give(ctx, b.owner, ownerGets);
            b.profit = ownerGets - b.inputCost - stip;
            b.wageRate = b.workers ? Math.floor(wages / b.workers) : 0;
            const o = b.owner;
            if (o.kind === 'char' || o.kind === 'inst') { if (ownerGets - b.inputCost > 0) ctx.profits.push({ prov: p.id, ref: o, amt: ownerGets - b.inputCost }); }
            else if (o.kind === 'realm') flow(ctx, o.id).buildings += ownerGets;
        }
    }
}

const occupier = (p) => (p.controller >= 0 && p.owner >= 0 && p.controller !== p.owner ? p.controller : -1);

// 6. taxes (by who holds the right), tithes, realm expenses (armies, court, works), tribute
function taxes(ctx) {
    const { world } = ctx;
    const profitsBy = new Map();
    for (const e of ctx.profits) { if (!profitsBy.has(e.prov)) profitsBy.set(e.prov, []); profitsBy.get(e.prov).push(e); }
    for (const p of world.provinces) {
        const pops = ctx.popsByProv.get(p.id);
        let inc = 0; for (const pop of pops) inc += pop.income; p.econ.income = inc;
        if (p.owner < 0 || !realmAlive(ctx, p.owner)) continue;
        const realm = ctx.realm.get(p.owner);
        const rate = clamp(Math.floor((realm.taxRate || 0) * (100 + modSum(world, 'province', p.id, 'tax') + modSum(world, 'realm', realm.id, 'tax')) / 100), 0, 100);
        const comp = clamp(compliance(world, p.id), 0, 100);
        let owed = 0, collected = 0;
        const levy = (ref, base) => {
            const o = Math.floor(Math.max(0, base) * rate / 100); if (!o) return;
            owed += o; collected += take(ctx, ref, Math.floor(o * comp / 100));
        };
        for (const pop of pops) levy({ kind: 'pop', id: pop.id }, pop.income);
        for (const e of profitsBy.get(p.id) || []) levy(e.ref, e.amt);
        p.econ.tax = collected; p.econ.taxOwed = owed;
        if (!collected && !owed) continue;
        const occ = occupier(p);
        const tc = p.taxCollector;
        if (occ >= 0 && realmAlive(ctx, occ)) { give(ctx, { kind: 'realm', id: occ }, collected); flow(ctx, occ).occupation += collected; }
        else if (tc && holderOf(ctx, tc) && !(tc.kind === 'char' && !charAlive(ctx, tc.id))) {
            give(ctx, tc, collected);
            const farm = take(ctx, tc, Math.floor(owed * ECON.TAX_FARM_PCT / 100));
            give(ctx, { kind: 'realm', id: realm.id }, farm); flow(ctx, realm.id).farm += farm;
            p.econ.farm = farm;
        } else if (p.holder >= 0 && p.holder !== realm.ruler && charAlive(ctx, p.holder)) {
            const keep = Math.floor(collected * ECON.VASSAL_KEEP_PCT / 100);
            give(ctx, { kind: 'char', id: p.holder }, keep);
            give(ctx, { kind: 'realm', id: realm.id }, collected - keep); flow(ctx, realm.id).vassalTax += collected - keep;
        } else { give(ctx, { kind: 'realm', id: realm.id }, collected); flow(ctx, realm.id).tax += collected; }
    }
    // tithes: to the clergy of the pop's religion (its realm's first), else the temple of its province
    const clergyCache = new Map();
    for (const pop of world.pops) {
        const rel = ctx.religion.get(pop.religion);
        const base = pop.income; if (base <= 0) continue;
        const pct = rel && (rel.tenets || []).includes('hierarchical') ? ECON.TITHE_HIERARCHICAL_PCT : ECON.TITHE_PCT;
        const amt = Math.floor(base * pct / 100); if (!amt) continue;
        const p = ctx.prov.get(pop.province);
        const key = pop.religion + ':' + p.owner;
        if (!clergyCache.has(key)) {
            let best = null;
            for (const i of world.institutions) if (i.kind === 'clergy' && i.religion === pop.religion) { const s = ctx.prov.get(i.seat); if (!best || (s && s.owner === p.owner && !(ctx.prov.get(best.seat)?.owner === p.owner))) best = i; }
            clergyCache.set(key, best);
        }
        const cl = clergyCache.get(key);
        if (cl) { give(ctx, { kind: 'inst', id: cl.id }, take(ctx, { kind: 'pop', id: pop.id }, amt)); continue; }
        const temple = p.buildings.find((b) => b.type === 'temple' && b.workers);
        if (!temple) continue;
        const paid = take(ctx, { kind: 'pop', id: pop.id }, amt);
        if (temple.owner.kind === 'inst') { give(ctx, temple.owner, paid); continue; }
        apportion(paid, temple.staff.map(([, n]) => n)).forEach((v, k) => give(ctx, { kind: 'pop', id: temple.staff[k][0] }, v));
    }
    // realm expenses and tribute
    const provCount = new Map();
    for (const p of world.provinces) if (p.owner >= 0) provCount.set(p.owner, (provCount.get(p.owner) || 0) + 1);
    const spendOn = (pops, amt) => { const parts = apportion(amt, pops.map((q) => q.size)); pops.forEach((q, k) => give(ctx, { kind: 'pop', id: q.id }, parts[k])); };
    const realmPops = new Map();
    for (const p of world.provinces) if (p.owner >= 0) { if (!realmPops.has(p.owner)) realmPops.set(p.owner, []); realmPops.get(p.owner).push(...ctx.popsByProv.get(p.id)); }
    for (const realm of world.realms) {
        if (realm.alive === false) continue;
        const f = flow(ctx, realm.id);
        const R = { kind: 'realm', id: realm.id };
        for (const a of world.armies || []) {
            if (a.realm !== realm.id) continue;
            const cost = Math.floor(Math.max(0, a.size || 0) * ECON.ARMY_COST_PER_100 / 100); if (!cost) continue;
            if (a.mercenary && a.company >= 0 && ctx.inst.get(a.company)) { give(ctx, { kind: 'inst', id: a.company }, take(ctx, R, cost, true)); f.army += cost; continue; }
            const pops = (ctx.popsByProv.get(a.province) || []).length ? ctx.popsByProv.get(a.province) : (ctx.popsByProv.get(realm.capital) || []);
            if (!pops.length) continue;
            spendOn(pops, take(ctx, R, cost, true)); f.army += cost;
        }
        const court = ECON.COURT_BASE + ECON.COURT_PER_PROVINCE * (provCount.get(realm.id) || 0);
        const courtiers = world.characters.filter((c) => c.alive !== false && c.realm === realm.id && c.role === 'courtier');
        const payees = courtiers.length ? courtiers : (charAlive(ctx, realm.ruler) ? [ctx.char.get(realm.ruler)] : []);
        if (payees.length) {
            const got = take(ctx, R, court); f.court += got;
            apportion(got, payees.map(() => 1)).forEach((v, k) => give(ctx, { kind: 'char', id: payees[k].id }, v));
        }
        const inc = f.tax + f.tariff + f.farm + f.vassalTax + f.occupation + f.buildings + f.marketDues;
        const reserve = ECON.RESERVE.realmMonths * Math.max(100, inc);
        const pops = realmPops.get(realm.id) || [];
        if (realm.treasury > reserve && pops.length) {
            const works = Math.floor((realm.treasury - reserve) * ECON.WORKS_PCT / 100);
            if (works > 0) { spendOn(pops, take(ctx, R, works)); f.works += works; }
        }
        f.base = inc;
    }
    for (const realm of world.realms) {
        if (realm.alive === false || realm.overlord == null || realm.overlord < 0 || !realmAlive(ctx, realm.overlord)) continue;
        const f = flow(ctx, realm.id);
        const due = Math.floor(Math.max(0, f.base || 0) * clamp(realm.tribute || 0, 0, 100) / 100);
        const paid = take(ctx, { kind: 'realm', id: realm.id }, due);
        if (!paid) continue;
        give(ctx, { kind: 'realm', id: realm.overlord }, paid);
        f.tributeOut += paid; flow(ctx, realm.overlord).tributeIn += paid;
    }
    for (const realm of world.realms) {
        const f = flow(ctx, realm.id);
        realm.income = f.tax + f.tariff + f.farm + f.vassalTax + f.occupation + f.buildings + f.marketDues + f.tributeIn;
        realm.expenses = f.army + f.court + f.stipends + f.inputs + f.works + f.tributeOut;
        delete f.base;
        realm.budget = f;
    }
    // institutions keep their members (guilds their craftsmen, clergy their priests, houses their merchants,
    // communities their people) with part of what they hold beyond a reserve
    for (const inst of world.institutions) {
        const amt = Math.floor((inst.wealth - ECON.RESERVE.inst) * ECON.SPEND_PCT.inst / 100); if (amt <= 0) continue;
        const seat = ctx.prov.get(inst.seat); if (!seat) continue;
        const job = inst.kind === 'guild' ? (inst.job || 'artisan') : inst.kind === 'merchant_house' ? 'merchant' : inst.kind === 'mercenary_company' ? 'soldier' : null;
        let members;
        if (inst.kind === 'community') members = world.pops.filter((q) => q.culture === inst.culture && ctx.prov.get(q.province)?.owner === seat.owner);
        else if (inst.kind === 'clergy') members = world.pops.filter((q) => q.job === 'priest' && q.religion === inst.religion && ctx.prov.get(q.province)?.owner === seat.owner);
        else members = world.pops.filter((q) => q.job === job && ctx.prov.get(q.province)?.market === seat.market);
        if (!members.length) members = ctx.popsByProv.get(seat.id);
        if (!members.length) continue;
        spendOn(members, take(ctx, { kind: 'inst', id: inst.id }, amt));
    }
    // the rest of rich pops' and characters' spending: servants and labour where they live
    for (const [ref, provId, amt] of ctx.surplus) {
        if (amt <= 0) continue;
        const pops = ctx.popsByProv.get(provId).filter((q) => JOB_CLASS[q.job] === 'basic' && !(ref.kind === 'pop' && q.id === ref.id));
        if (!pops.length) continue;
        spendOn(pops, take(ctx, ref, amt));
    }
}

// 7. investment: owners with money expand buildings that are full or whose goods are dear, or build new ones
function investment(ctx) {
    const { world, rng } = ctx;
    for (const p of world.provinces) {
        const m = world.markets[p.market]; if (!m) continue;
        const pops = ctx.popsByProv.get(p.id);
        if (!pops.length) continue;
        // candidate projects: [type, reason]
        const projects = [];
        const unemp = new Map();
        for (const pop of pops) { const u = pop.size - (ctx.emp.get(pop.id) || 0); if (u > 0) unemp.set(pop.job, (unemp.get(pop.job) || 0) + u); }
        for (const [job, u] of [...unemp].sort((a, b) => b[1] - a[1] || JOBS.indexOf(a[0]) - JOBS.indexOf(b[0]))) {
            if (u < 2) continue;
            const types = (JOB_TYPES[job] || []).filter((t) => buildingAllowed(world, p, t) && !STIPEND_TYPES.has(t));
            types.sort((a, b) => estimateWage(ctx, p, newBuilding(b, 1, { kind: 'pop', id: -1 })) - estimateWage(ctx, p, newBuilding(a, 1, { kind: 'pop', id: -1 })));
            if (types[0]) projects.push([types[0], 'work']);
        }
        // hungry or idle people with no better work here: the best-paying land work the province allows
        let distress = 0;
        for (const pop of pops) if (pop.needsMet < 50 || pop.size - (ctx.emp.get(pop.id) || 0) > 0) distress += pop.size;
        if (distress >= 3) {
            const types = [...LAND_TYPES].filter((t) => buildingAllowed(world, p, t));
            const est = new Map(types.map((t) => [t, estimateWage(ctx, p, newBuilding(t, 1, { kind: 'pop', id: -1 })) + (GOOD_INFO[Object.keys(BUILDINGS[t].out)[0]].food ? 50 : 0)]));
            types.sort((a, b) => est.get(b) - est.get(a));
            if (types[0]) projects.push([types[0], 'work']);
        }
        if (rng.chance(250)) for (let g = 0; g < G; g++) {
            if (m.prices[g] * 100 < BASE[g] * 150) continue;
            for (const [t, d] of Object.entries(BUILDINGS)) if (d.out[GOODS[g]] && buildingAllowed(world, p, t)) projects.push([t, 'price']);
        }
        for (const [type, reason] of projects) if (tryBuild(ctx, rng, p, type, reason)) break;
    }
}
function tryBuild(ctx, rng, p, type, reason) {
    const { world } = ctx;
    const m = world.markets[p.market];
    const pops = ctx.popsByProv.get(p.id);
    const def = BUILDINGS[type];
    const full = (b) => b.workers * 100 >= capOf(b) * 80;
    const reserveOf = (ref) => {
        if (ref.kind === 'pop') { const q = ctx.pop.get(ref.id); return 3 * needsValue(needsOf(ctx, q), m.prices); }
        return ref.kind === 'char' ? 200 : 100;
    };
    const can = (ref, cost) => {
        if (ref.kind === 'realm') return false;   // realms invest through their rulers' commands (ai.js)
        if (balance(ctx, ref) < cost + reserveOf(ref)) return false;
        if (ref.kind === 'char') {
            const c = ctx.char.get(ref.id);
            const tr = c.traits || [];
            const pm = 300 + 25 * ((c.skills && c.skills.stewardship) || 0) + (tr.includes('greedy') ? 200 : 0) + (tr.includes('ambitious') ? 100 : 0) - (tr.includes('content') ? 150 : 0) - (tr.includes('lazy') ? 150 : 0);
            return rng.chance(pm);
        }
        return true;
    };
    const exist = p.buildings.filter((b) => b.type === type && b.level < ECON.MAX_LEVEL && full(b));
    if (reason === 'price' && p.buildings.some((b) => b.type === type && !full(b))) return false;   // room already
    for (const b of exist) {
        const cost = def.cost * (b.level + 1) * ECON.COST_SCALE;
        if (can(b.owner, cost)) { pay(ctx, p, b.owner, cost); b.level++; note(ctx, p, b, b.owner, cost, false); return true; }
    }
    if (p.buildings.length >= ECON.MAX_BUILDINGS_PER_PROVINCE) return false;
    if (reason === 'work' && p.buildings.some((b) => b.type === type && !full(b))) return false;
    const cost = def.cost * ECON.COST_SCALE;
    const cands = [];
    for (const pop of pops.filter((q) => q.job === def.job).sort((a, b) => b.wealth - a.wealth || a.id - b.id)) cands.push({ kind: 'pop', id: pop.id });
    const h = holderRef(ctx, p); if (h) cands.push(h);
    const instKinds = def.job === 'artisan' ? ['guild', 'merchant_house'] : def.job === 'merchant' ? ['merchant_house'] : def.job === 'priest' || type === 'farm' || type === 'vineyard' ? ['clergy'] : ['mine', 'saltworks', 'fishery', 'jeweller'].includes(type) ? ['merchant_house'] : [];
    for (const k of instKinds) for (const inst of world.institutions) if (inst.kind === k && ctx.prov.get(inst.seat)?.market === p.market) cands.push({ kind: 'inst', id: inst.id });
    for (const c of world.characters) if (c.alive !== false && c.role === 'merchant' && ctx.prov.get(c.location)?.market === p.market) cands.push({ kind: 'char', id: c.id });
    for (const ref of cands) {
        if (!can(ref, cost)) continue;
        pay(ctx, p, ref, cost);
        const b = newBuilding(type, 1, ref); b.wageRate = estimateWage(ctx, p, b);
        p.buildings.push(b);
        note(ctx, p, b, ref, cost, true);
        return true;
    }
    return false;
}
/** construction: part of the cost buys timber and stone at the province's market (their sellers are paid next
 * month, with that month's sales), the rest is paid as wages to the province's working people */
function pay(ctx, p, ref, cost) {
    let got = take(ctx, ref, cost);
    const m = ctx.world.markets[p.market];
    if (m) got -= buyMaterials(m, got);
    const pops = ctx.popsByProv.get(p.id);
    const builders = pops.filter((q) => JOB_CLASS[q.job] === 'basic');
    const to = builders.length ? builders : pops;
    if (!to.length) { give(ctx, ref, got); return; }
    apportion(got, to.map((q) => q.size)).forEach((v, k) => give(ctx, { kind: 'pop', id: to[k].id }, v));
}
function buyMaterials(m, budget) {
    ensureMarket(m);
    let spent = 0;
    for (const [name, pct] of [['timber', ECON.MATERIALS_PCT.timber], ['stone', ECON.MATERIALS_PCT.stone]]) {
        const g = gi(name), pr = m.prices[g];
        const want = Math.floor(budget * pct / 100 / pr);
        m.demand[g] += want;
        const q = Math.min(want, m.stock[g]); if (q <= 0) continue;
        m.stock[g] -= q; m.pending[g] += q * pr; m.pendingSold[g] += q; spent += q * pr;
    }
    return spent;
}
/**
 * For other systems (commands, AI): spend `amount` coin already taken from a payer on construction in a province:
 * timber and stone from its market, the rest as wages to its working people. Use it instead of letting the coin vanish.
 * Returns the amount placed (all of it, unless the province has no people: then 0, and the caller keeps the coin).
 */
export function spendOnConstruction(world, provId, amount) {
    if (!world.ledger || !(amount > 0)) return 0;
    const ctx = makeCtx(world);
    const p = ctx.prov.get(provId); if (!p) return 0;
    const pops = ctx.popsByProv.get(p.id); if (!pops.length) return 0;
    const m = world.markets[p.market];
    let left = amount;
    if (m) left -= buyMaterials(m, amount);
    const builders = pops.filter((q) => JOB_CLASS[q.job] === 'basic');
    const to = builders.length ? builders : pops;
    apportion(left, to.map((q) => q.size)).forEach((v, k) => { to[k].wealth += v; });
    world.ledger.total += amount;   // the caller took this out and it comes back in here: not "external"
    return amount;
}
function ensureMarket(m) {
    if (!m.pending) m.pending = new Array(G).fill(0);
    if (!m.pendingSold) m.pendingSold = new Array(G).fill(0);
}
function note(ctx, p, b, ref, cost, isNew) {
    if (!(isNew && ref.kind !== 'pop') && cost < 3000) return;
    const who = ref.kind === 'char' ? [ref.id] : ref.kind === 'inst' ? [ctx.inst.get(ref.id)?.leader].filter((x) => x >= 0) : [];
    const text = isNew ? `${ownerName(ctx, ref)} built a ${b.type} in ${p.name}.` : `${ownerName(ctx, ref)} enlarged their ${b.type} in ${p.name} to level ${b.level}.`;
    logEvent(ctx.world, 'invest', text, { who, realms: p.owner >= 0 ? [p.owner] : [], provinces: [p.id], data: { type: b.type, level: b.level, cost, owner: ref } });
}

// 8. growth, job changes, merges
/** how many (size units) the province feeds: its land, plus what its farms, pastures and fisheries add */
function carryOf(ctx, p) {
    let c = 0;
    for (const t of p.tiles) c += (TERRAIN_INFO[ctx.world.map.terrain[t]] || { carry: 0 }).carry;
    for (const b of p.buildings) if (b.type === 'farm' || b.type === 'pasture' || b.type === 'fishery') c += b.level * ECON.CARRY_PER_FOOD_LEVEL;
    return Math.floor(c * (100 + modSum(ctx.world, 'province', p.id, 'growth')) / 100);
}
function growth(ctx) {
    const { world } = ctx;
    const dead = new Set();
    for (const p of world.provinces) {
        const pops = ctx.popsByProv.get(p.id); if (!pops.length) continue;
        let size = 0; for (const q of pops) size += q.size;
        const cap = carryOf(ctx, p);
        const full = size >= cap, over = size * 100 > cap * 120;
        const pmod = modSum(world, 'province', p.id, 'growth');
        for (const pop of pops) {
            // per 10,000 a month: fed and comfortable grows ~2% a year; hunger shrinks up to 2.4% a month
            const nm = pop.needsMet, food = ctx.foodMet.has(pop.id) ? ctx.foodMet.get(pop.id) : nm;
            let rate = food >= 95 ? (nm >= 70 ? ECON.GROWTH_FED : ECON.GROWTH_FED_POOR) : food >= 80 ? 3 : food >= 60 ? 0 : -(60 - food) * ECON.STARVE_PER_POINT;
            if (rate > 0) {
                if (over) rate = -10; else if (full) rate = 0;
                else {
                    const c = ctx.culture.get(pop.culture), r = ctx.religion.get(pop.religion);
                    const mod = (c ? sumTenets(c.tenets, CULTURE_TENETS, 'growth') : 0) + (r ? sumTenets(r.tenets, RELIGION_TENETS, 'growth') : 0) + pmod + modSum(world, 'pop', pop.id, 'growth');
                    rate = Math.floor(rate * Math.max(0, 100 + mod) / 100);
                }
            }
            pop.grow = (pop.grow || 0) + pop.size * rate;
            while (pop.grow >= 10000) { pop.size++; pop.grow -= 10000; }
            while (pop.grow <= -10000 && pop.size > 0) { pop.size--; pop.grow += 10000; }
            if (pop.size <= 0) dead.add(pop.id);
        }
    }
    switchJobs(ctx);
    // the last of a pop: its purse goes to its neighbours in the province (or to the province's realm)
    if (dead.size) {
        for (const id of dead) {
            const pop = ctx.pop.get(id); if (!pop || pop.size > 0) continue;
            const heirs = ctx.popsByProv.get(pop.province).filter((q) => q.size > 0 && q.id !== id);
            const p = ctx.prov.get(pop.province);
            if (heirs.length) { heirs[0].wealth += pop.wealth; remapOwner(ctx, id, heirs[0].id); }
            else if (realmAlive(ctx, p.owner)) { ctx.realm.get(p.owner).treasury += pop.wealth; remapOwner(ctx, id, null, p); }
            else { world.ledger.unclaimed += pop.wealth; remapOwner(ctx, id, null, p); }
            pop.wealth = 0;
        }
        world.pops = world.pops.filter((q) => q.size > 0);
        rebuildIndex(ctx);
    }
    mergePops(ctx);
}
function rebuildIndex(ctx) {
    ctx.pop = new Map(ctx.world.pops.map((p) => [p.id, p]));
    for (const k of ctx.popsByProv.keys()) ctx.popsByProv.set(k, []);
    for (const pop of ctx.world.pops) ctx.popsByProv.get(pop.province)?.push(pop);
}
function remapOwner(ctx, fromId, toId, p) {
    for (const prov of p ? [p] : ctx.world.provinces) for (const b of prov.buildings) {
        if (b.owner.kind !== 'pop' || b.owner.id !== fromId) continue;
        b.owner = toId != null ? { kind: 'pop', id: toId } : (holderRef(ctx, prov) || realmRef(ctx, prov) || b.owner);
    }
}

const MIDDLE_JOBS = new Set(['priest', 'scholar']);
const HIRED_JOBS = new Set(['noble', 'priest', 'soldier', 'scholar']);
function switchJobs(ctx) {
    const { world } = ctx;
    const added = [];
    for (const p of world.provinces) {
        const pops = ctx.popsByProv.get(p.id); if (!pops.length) continue;
        const free = new Map(), best = new Map();
        for (const b of p.buildings) {
            const j = BUILDINGS[b.type].job, f = capOf(b) - b.workers;
            if (f <= 0) continue;
            free.set(j, (free.get(j) || 0) + f);
            best.set(j, Math.max(best.get(j) || 0, estimateWage(ctx, p, b)));
        }
        if (!free.size) continue;
        for (const pop of pops.slice()) {
            const e = ctx.emp.get(pop.id) || 0, u = pop.size - e;
            if (HIRED_JOBS.has(pop.job) && u <= 0) continue;   // nobles, priests, soldiers, scholars leave only when idle
            const pay = pop.size ? Math.floor(pop.income / pop.size) : 0;
            let target = null, tw = -1;
            for (const [j, f] of free) {
                if (f <= 0 || j === pop.job || j === 'noble' || j === 'soldier' || j === 'priest' || j === 'scholar') continue;   // these are hired by their owners
                if (MIDDLE_JOBS.has(j) && (pop.literacy || 0) < 30) continue;
                const w = best.get(j) || 0;
                if (u <= 0 && w * 100 <= Math.max(pay, 5) * 125) continue;
                if (w > tw) { tw = w; target = j; }
            }
            if (!target) continue;
            const amt = Math.min(free.get(target), u > 0 ? u : Math.max(1, Math.floor(pop.size / 10)), pop.size);
            if (amt <= 0) continue;
            free.set(target, free.get(target) - amt);
            if (amt >= pop.size) { if (pop.job === 'noble' || !ownsAny(p, pop.id)) { pop.job = target; } continue; }
            const into = pops.find((q) => q !== pop && q.culture === pop.culture && q.religion === pop.religion && q.job === target);
            const w = Math.floor(pop.wealth * amt / pop.size);
            if (into) { into.size += amt; into.wealth += w; pop.size -= amt; pop.wealth -= w; continue; }
            if (world.pops.length + added.length >= ECON.MAX_POPS) continue;
            const np = { ...pop, id: world.nextId++, job: target, size: amt, wealth: w, income: 0, grow: 0 };
            pop.size -= amt; pop.wealth -= w;
            added.push(np); pops.push(np);
        }
    }
    if (added.length) { world.pops.push(...added); rebuildIndex(ctx); }
}
const ownsAny = (p, popId) => p.buildings.some((b) => b.owner.kind === 'pop' && b.owner.id === popId);

function mergePops(ctx) {
    const { world } = ctx;
    const keep = new Map(), gone = new Set();
    for (const pop of world.pops) {
        const k = `${pop.province}|${pop.culture}|${pop.religion}|${pop.job}`;
        const a = keep.get(k);
        if (!a) { keep.set(k, pop); continue; }
        const s = a.size + pop.size;
        const avg = (x, y) => Math.round(((x || 0) * a.size + (y || 0) * pop.size) / s);
        a.needsMet = avg(a.needsMet, pop.needsMet); a.literacy = avg(a.literacy, pop.literacy);
        a.loyalty = avg(a.loyalty, pop.loyalty); a.militancy = avg(a.militancy, pop.militancy);
        a.size = s; a.wealth += pop.wealth; a.income += pop.income; a.grow = (a.grow || 0) + (pop.grow || 0);
        while (a.grow >= 10000) { a.size++; a.grow -= 10000; }
        while (a.grow <= -10000 && a.size > 1) { a.size--; a.grow += 10000; }
        remapOwner(ctx, pop.id, a.id, ctx.prov.get(pop.province));
        gone.add(pop.id);
    }
    if (gone.size) { world.pops = world.pops.filter((q) => !gone.has(q.id)); rebuildIndex(ctx); }
}

function spoil(world) {
    for (const m of world.markets) for (let g = 0; g < G; g++) {
        const pct = GOOD_INFO[GOODS[g]].food ? ECON.SPOIL_FOOD_PCT : ECON.SPOIL_PCT;
        m.stock[g] -= Math.floor(m.stock[g] * pct / 100);
    }
}

// ───────────────────────────── stats for the UI and AI ─────────────────────────────

/** a province's economy last month. population is in people (pop size × 100). */
export function provinceStats(world, provId) {
    const p = world.provinces.find((q) => q.id === provId);
    if (!p) return { population: 0, size: 0, wealth: 0, income: 0, production: {}, tax: 0, taxOwed: 0, buildings: [] };
    let size = 0, wealth = 0, inc = 0;
    for (const pop of world.pops) if (pop.province === provId) { size += pop.size; wealth += pop.wealth; inc += pop.income; }
    const production = {};
    const prod = (p.econ && p.econ.production) || [];
    GOODS.forEach((g, i) => { if (prod[i]) production[g] = prod[i]; });
    return {
        population: size * 100, size, wealth, income: inc, production,
        tax: (p.econ && p.econ.tax) || 0, taxOwed: (p.econ && p.econ.taxOwed) || 0,
        market: p.market,
        buildings: (p.buildings || []).map((b) => ({ type: b.type, level: b.level, owner: b.owner, workers: b.workers, capacity: capOf(b), profit: b.profit })),
    };
}

/** a realm's economy last month */
export function realmStats(world, realmId) {
    const r = world.realms.find((x) => x.id === realmId);
    if (!r) return { population: 0, provinces: 0, income: 0, expenses: 0, treasury: 0, armySize: 0, wealthOfSubjects: 0 };
    const provs = new Set(world.provinces.filter((p) => p.owner === realmId).map((p) => p.id));
    let size = 0, wealth = 0;
    for (const pop of world.pops) if (provs.has(pop.province)) { size += pop.size; wealth += pop.wealth; }
    let army = 0; for (const a of world.armies || []) if (a.realm === realmId) army += a.size || 0;
    return { population: size * 100, provinces: provs.size, income: r.income || 0, expenses: r.expenses || 0, treasury: r.treasury,
        armySize: army, wealthOfSubjects: wealth, budget: r.budget || null };
}
