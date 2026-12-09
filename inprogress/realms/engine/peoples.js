// Peoples: languages (families of daughters), cultures, religions, the names of places, pops, realms grown over the
// land, and the people who hold sway — rulers and their families, vassals, guildmasters, merchants, priests, heads of
// communities without a state of their own, mercenary captains, adventurers — with the relations between them.
//
// Ids: languages, cultures, religions and realms are 0..n-1 (index = id); characters, pops, institutions and relations
// take world ids (newId). Every field ARCHITECTURE.md lists is set here.
//
// Relations: { a, b, type, value, since } (+ amount for 'debt'). Directional types read "a … b": liege (b is a's liege),
// protection (b protects a), patron (b is a's patron), debt (a owes b `amount` coin). kin, spouse, rival, friend and ally
// are mutual. politics.opinion reads value as a's feeling toward b (and, for mutual types, b's toward a).

import { Rng } from './rng.js';
import { TERRAIN, TERRAIN_INFO, TERRAIN_NAMES, isWater, CULTURE_TENETS, RELIGION_TENETS, TRAITS, TRAIT_OPPOSITES, JOB_CLASS } from './defs.js';
import { newId } from './state.js';
import { makeLanguage, makeName, nameIsClean } from './names.js';

const MAX_POPS = 1400;

// ── small helpers (exported for politics) ──
export const OPPOSITE = (() => { const o = {}; for (const [a, b] of Object.entries(TRAIT_OPPOSITES)) { o[a] = b; o[b] = a; } return o; })();

/** 2–3 traits, none contradicting another; `favour` traits are likelier */
export function pickTraits(rng, favour = [], n = rng.range(2, 3)) {
    const out = [];
    for (let t = 0; t < 30 && out.length < n; t++) {
        const tr = favour.length && rng.chance(450) ? rng.pick(favour) : rng.pick(TRAITS);
        if (out.includes(tr) || out.includes(OPPOSITE[tr])) continue;
        out.push(tr);
    }
    return out;
}

const ROLE_TRAITS = {
    ruler: ['ambitious', 'just', 'brave', 'diligent'],
    vassal: ['ambitious', 'brave', 'greedy', 'content', 'wrathful'],
    guildmaster: ['diligent', 'traditionalist', 'greedy', 'honest'],
    merchant: ['greedy', 'diligent', 'deceitful', 'patient', 'reformer'],
    priest: ['pious', 'scholarly', 'zealous', 'patient', 'traditionalist'],
    community_head: ['patient', 'just', 'scholarly', 'pious', 'honest'],
    mercenary: ['brave', 'wrathful', 'greedy', 'cruel'],
    adventurer: ['ambitious', 'brave', 'deceitful', 'reformer'],
    courtier: ['content', 'generous', 'lazy', 'honest'],
};
const ROLE_SKILL = { ruler: 'diplomacy', vassal: 'martial', guildmaster: 'stewardship', merchant: 'stewardship', priest: 'learning',
    community_head: 'diplomacy', mercenary: 'martial', adventurer: 'intrigue', courtier: 'intrigue' };
const ROLE_WEALTH = { ruler: [200, 600], vassal: [100, 400], guildmaster: [400, 1000], merchant: [1500, 4000], priest: [100, 300],
    community_head: [300, 900], mercenary: [200, 600], adventurer: [20, 100], courtier: [20, 150] };

export function rollSkills(rng, role) {
    const s = { diplomacy: rng.range(2, 12), martial: rng.range(2, 12), stewardship: rng.range(2, 12), intrigue: rng.range(2, 12), learning: rng.range(2, 12) };
    const main = ROLE_SKILL[role];
    if (main) s[main] = Math.min(20, s[main] + rng.range(3, 8));
    return s;
}

/**
 * a new character with every field set. o: { culture, religion, role, realm, location, age (years), family, languages?, traits?, name? }
 * Used by peoples and by politics (heirs, emergence, new rulers).
 */
export function makeCharacter(world, rng, o) {
    const culture = world.cultures[o.culture];
    const lang = culture ? culture.language : 0;
    const given = o.name || makeName(world, lang, 'person', { rng });
    const family = o.family || makeName(world, lang, 'dynasty', { rng });
    const [lo, hi] = ROLE_WEALTH[o.role] || [20, 100];
    const c = {
        id: newId(world), name: `${given} ${family}`, born: world.turn - (o.age ?? 30) * 12 - rng.int(12), alive: true, died: null,
        culture: o.culture, religion: o.religion, languages: [...new Set([lang, ...(o.languages || [])])],
        traits: o.traits || pickTraits(rng, ROLE_TRAITS[o.role] || []), skills: rollSkills(rng, o.role),
        wealth: o.wealth ?? rng.range(lo, hi), prestige: o.prestige ?? rng.range(0, 40), location: o.location, realm: o.realm ?? -1,
        role: o.role, titles: [], institution: -1, heir: -1, family,
    };
    world.characters.push(c);
    return c;
}

export function addRelation(world, a, b, type, value, extra = {}) {
    const r = { a, b, type, value: Math.max(-100, Math.min(100, Math.round(value))), since: world.turn, ...extra };
    world.relations.push(r);
    return r;
}

/**
 * distances in hops from a set of provinces over land neighbours (1) and sea crossings (seaNeighbors, `sea` hops),
 * only through provinces `allowed` passes if given. Unreachable: Infinity.
 */
export function hops(world, sources, allowed = null, sea = 3) {
    const d = new Array(world.provinces.length).fill(Infinity);
    const buckets = [[]];
    for (const s of sources) { d[s] = 0; buckets[0].push(s); }
    for (let k = 0; k < buckets.length; k++) {
        const b = buckets[k]; if (!b) continue;
        for (let i = 0; i < b.length; i++) {
            const id = b[i]; if (d[id] !== k) continue;
            const p = world.provinces[id];
            const step = (n, w) => { if (d[n] > k + w && (!allowed || allowed(n))) { d[n] = k + w; (buckets[k + w] ||= []).push(n); } };
            for (const n of p.neighbors) step(n, 1);
            if (sea > 0 && p.seaNeighbors) for (const n of p.seaNeighbors) step(n, sea);
        }
    }
    return d;
}

const terrainName = (t) => TERRAIN_NAMES[t];

/** per province: count of tiles by terrain name */
function terrainMix(world, p) {
    const m = {};
    const tiles = p.tiles && p.tiles.length ? p.tiles : [p.center];
    for (const t of tiles) {
        let tt = world.map.terrain[t];
        if (isWater(tt) || tt === undefined) tt = p.terrain;
        const n = terrainName(tt); m[n] = (m[n] || 0) + 1;
    }
    return m;
}

function capacity(world, p, mix) {
    let c = 0;
    for (const [n, k] of Object.entries(mix)) c += TERRAIN_INFO[TERRAIN[n.toUpperCase()]].carry * k;
    if (p.river) c += Math.ceil(c / 5);
    if (p.coastal) c += 4;
    c += (p.urban || 0) * 20;
    return Math.max(2, c);
}

/** farthest-point sampling over hop distance among candidate provinces, starting from the best-scored */
function spreadPick(world, rng, candidates, n, score) {
    const out = [];
    if (!candidates.length) return out;
    const sorted = candidates.slice().sort((a, b) => score(b) - score(a) || a - b);
    out.push(sorted[0]);
    let dist = hops(world, [sorted[0]]);
    while (out.length < n && out.length < candidates.length) {
        let best = -1, bestV = -Infinity;
        for (const c of candidates) {
            if (out.includes(c)) continue;
            const d = dist[c] === Infinity ? 50 : dist[c];
            const v = d * 100 + score(c) / 10 + rng.int(40);
            if (v > bestV) { bestV = v; best = c; }
        }
        if (best < 0) break;
        out.push(best);
        const d2 = hops(world, [best]);
        dist = dist.map((x, i) => Math.min(x, d2[i]));
    }
    return out;
}

const TERRAIN_TENETS = Object.entries(CULTURE_TENETS).filter(([, t]) => t.terrain).map(([k]) => k);
const OTHER_TENETS = ['mercantile', 'martial', 'artisans', 'communal', 'litigious', 'oral_tradition'];
const RELIGION_CLASH = [['zealous', 'tolerant'], ['zealous', 'pacifist'], ['proselytizing', 'ancestral'], ['tolerant', 'proselytizing']];
const PLACE_HINTS = {
    plains: ['field', 'river', 'town'], grassland: ['field', 'spring', 'hill'], steppe: ['field', 'land', 'spring'],
    forest: ['forest', 'valley', 'spring'], jungle: ['forest', 'river', 'lake'], hills: ['hill', 'valley', 'fort'],
    mountains: ['mountain', 'stone', 'fort'], desert: ['spring', 'stone', 'land'], marsh: ['lake', 'ford', 'island'],
    tundra: ['land', 'hill', 'lake'], coast: ['sea', 'island', 'home'],
};

export function populateWorld(world, { realms: nRealms = 12 } = {}) {
    const rng = Rng.fromSeed(world.seed + ':peoples');
    const P = world.provinces;
    const land = P.filter((p) => p.tiles && p.tiles.length && !isWater(p.terrain)).map((p) => p.id);
    const isLand = new Set(land);
    const info = new Map();
    for (const id of land) { const p = P[id]; const mix = terrainMix(world, p); info.set(id, { mix, cap: capacity(world, p, mix) }); }
    const townScore = (id) => (P[id].urban || 0) * 100 + info.get(id).cap + (P[id].coastal ? 20 : 0) + (P[id].river ? 20 : 0);
    const byTown = land.slice().sort((a, b) => townScore(b) - townScore(a) || a - b);
    const townRank = new Map(byTown.map((id, i) => [id, i]));
    const isTown = (id) => (P[id].urban || 0) >= 1 || townRank.get(id) < Math.max(3, Math.floor(land.length / 6));

    // every province gets the default fields first, so nothing is ever missing
    for (const p of P) Object.assign(p, { name: p.name || '', owner: -1, holder: -1, controller: -1, market: -1, buildings: [], control: 30,
        unrest: 0, devastation: 0, fort: 0, garrison: 0, taxCollector: null });
    if (!land.length) return;

    // ── languages: families of daughters ──
    const nCultures = Math.max(5, Math.min(20, nRealms + 2));
    const nDiaspora = nRealms >= 4 ? 2 : 1;
    const nFamilies = Math.max(2, Math.min(5, Math.round((nCultures + nDiaspora) / 4)));
    const famCenters = spreadPick(world, rng, land, nFamilies, (id) => info.get(id).cap);
    const families = [];
    for (let f = 0; f < famCenters.length; f++) {
        const proto = makeLanguage(rng.fork('lang' + f));
        proto.id = world.languages.length; proto.born = -12 * rng.range(1200, 2000);
        proto.name = 'Old ' + proto.name;
        world.languages.push(proto);
        families.push({ proto, center: famCenters[f], daughters: [] });
    }
    const famRegion = new Array(P.length).fill(-1);
    { const d = famCenters.map((c) => hops(world, [c])); for (const id of land) { let b = 0; for (let f = 1; f < d.length; f++) if (d[f][id] < d[b][id]) b = f; famRegion[id] = b; } }
    const newDaughter = (fam) => {
        const parent = rng.chance(250) && fam.daughters.length ? world.languages[rng.pick(fam.daughters)] : fam.proto;
        const lang = makeLanguage(rng.fork('daughter' + world.languages.length), parent);
        lang.id = world.languages.length; lang.born = parent.born + 12 * rng.range(300, 900);
        world.languages.push(lang);
        if (world.languages.some((l) => l !== lang && l.name === lang.name) || !nameIsClean(lang.name)) { lang.name = ''; lang.name = makeName(world, lang.id, 'language', { rng }); }
        fam.daughters.push(lang.id);
        return lang;
    };

    // ── cultures ──
    const settled = [];   // homelands of cultures with a land of their own
    const famOf = [];
    for (let c = 0; c < nCultures; c++) famOf.push(c % families.length);
    for (let f = 0; f < families.length; f++) {
        const mine = famOf.map((x, i) => (x === f ? i : -1)).filter((i) => i >= 0);
        const region = land.filter((id) => famRegion[id] === f);
        const homes = spreadPick(world, rng, region.length ? region : land, mine.length, (id) => info.get(id).cap);
        mine.forEach((ci, k) => { settled[ci] = homes[k]; });
    }
    // a family's region too small for all its peoples: the rest settle wherever is farthest from the others
    const missing = settled.map((h, i) => (h === undefined ? i : -1)).filter((i) => i >= 0);
    if (missing.length) {
        const extra = spreadPick(world, rng, land.filter((id) => !settled.includes(id)), missing.length + settled.filter((h) => h !== undefined).length, (id) => info.get(id).cap)
            .filter((id) => !settled.includes(id));
        missing.forEach((ci, k) => { settled[ci] = extra[k] ?? land[(ci * 7) % land.length]; });
    }
    const tenetUse = {};
    for (let c = 0; c < nCultures + nDiaspora; c++) {
        const diaspora = c >= nCultures;
        const f = diaspora ? (c - nCultures + 1) % families.length : famOf[c];
        const lang = newDaughter(families[f]);
        let homeland = settled[c];
        if (diaspora) { const region = land.filter((id) => famRegion[id] === f); homeland = rng.pick(region.length ? region : land); }
        const tenets = diaspora ? diasporaTenets(rng) : cultureTenets(world, rng, homeland, info, tenetUse);
        for (const t of tenets) tenetUse[t] = (tenetUse[t] || 0) + 1;
        const culture = { id: c, name: '', parent: -1, language: lang.id, tenets, homeland, pattern: c, diaspora };
        world.cultures.push(culture);
        culture.name = makeName(world, lang.id, 'culture', { rng });
    }
    const cultures = world.cultures;
    const settledCultures = cultures.filter((c) => !c.diaspora);
    const diasporas = cultures.filter((c) => c.diaspora);

    // the culture of each province: grown from homelands, cheaper over each culture's favoured terrain
    const baseCulture = new Array(P.length).fill(-1);
    {
        const cost = new Array(P.length).fill(Infinity);
        const open = [];
        for (const c of settledCultures) { cost[c.homeland] = 0; baseCulture[c.homeland] = c.id; open.push([0, c.homeland, c.id]); }
        while (open.length) {
            let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0] || (open[i][0] === open[bi][0] && open[i][1] < open[bi][1])) bi = i;
            const [d, id, c] = open.splice(bi, 1)[0];
            if (d > cost[id]) continue;
            for (const [n, extra] of [...P[id].neighbors.map((x) => [x, 0]), ...(P[id].seaNeighbors || []).map((x) => [x, 15])]) {
                if (!isLand.has(n)) continue;
                const nd = d + extra + stepCost(world, cultures[c], P[n]);
                if (nd < cost[n]) { cost[n] = nd; baseCulture[n] = c; open.push([nd, n, c]); }
            }
        }
        for (const id of land) if (baseCulture[id] < 0) baseCulture[id] = settledCultures[id % settledCultures.length].id;
    }

    // ── religions: fewer than cultures; one belongs to a people without a land ──
    const nRel = Math.max(2, Math.min(6, Math.round(settledCultures.length / 3)));
    const holy = spreadPick(world, rng, settledCultures.map((c) => c.homeland), nRel, (id) => info.get(id).cap);
    for (let r = 0; r < holy.length; r++) world.religions.push({ id: r, name: '', parent: -1, tenets: religionTenets(rng), holySite: holy[r], pattern: r });
    const holyD = world.religions.map((r) => hops(world, [r.holySite]));
    const nearestRel = (id) => { let b = 0; for (let r = 1; r < holyD.length; r++) if (holyD[r][id] < holyD[b][id]) b = r; return b; };
    for (const c of settledCultures) c.religion = nearestRel(c.homeland);
    // a schism: one religion grew out of another
    if (world.religions.length >= 3) { const r = world.religions[world.religions.length - 1]; r.parent = nearestOther(world.religions, holyD, r.id); }
    // the first diaspora keeps a faith of its own, its holy site in the homeland it lost
    diasporas.forEach((c, i) => {
        if (i === 0) {
            const id = world.religions.length;
            const t = ['scriptural', rng.pick(['ancestral', 'pacifist', 'ascetic', 'mercantile'])];
            world.religions.push({ id, name: '', parent: -1, tenets: t, holySite: c.homeland, pattern: id });
            c.religion = id;
        } else c.religion = rng.chance(500) ? diasporas[0].religion : nearestRel(c.homeland);
    });
    for (const r of world.religions) {
        const c = cultures.find((cc) => cc.homeland === r.holySite) || cultures[baseCulture[r.holySite]];
        r.name = makeName(world, c.language, 'religion', { rng });
    }

    // ── place names ──
    for (const id of land) {
        const p = P[id], c = cultures[baseCulture[id]];
        const hint = [...(PLACE_HINTS[terrainName(p.terrain)] || []), ...(p.river ? ['river', 'ford', 'bridge'] : []), ...(p.coastal ? ['sea'] : []), ...((p.urban || 0) >= 1 ? ['town', 'fort'] : [])];
        p.name = makeName(world, c.language, 'place', { rng, hint });
    }

    // ── realms: seeded at good spots, grown over the land each culture favours ──
    const n = Math.max(1, Math.min(nRealms, Math.floor(land.length / 3)));
    // each realm rises in a different people's homeland (the largest peoples first); more realms than peoples: spread out
    const regionSize = (c) => land.filter((id) => baseCulture[id] === c.id).length;
    const seeds = settledCultures.slice().sort((a, b) => regionSize(b) - regionSize(a) || a.id - b.id).slice(0, n).map((c) => c.homeland);
    for (let i = seeds.length - 1; i > 0; i--) if (seeds.indexOf(seeds[i]) < i) seeds.splice(i, 1);
    if (seeds.length < n) for (const s of spreadPick(world, rng, land.filter((id) => !seeds.includes(id)), n - seeds.length, townScore)) seeds.push(s);
    const goal = Math.round(land.length * 0.84);
    const weights = seeds.map((_, i) => (i < Math.ceil(n / 4) ? rng.range(14, 22) : rng.range(4, 14)));
    const wsum = weights.reduce((a, b) => a + b, 0);
    const target = weights.map((w) => Math.max(2, Math.round(goal * w / wsum)));
    const realmCulture = seeds.map((s) => baseCulture[s]);
    const owner = new Array(P.length).fill(-1);
    {
        const open = seeds.map((s, r) => [0, s, r]);
        const size = new Array(n).fill(0);
        let claimed = 0;
        while (open.length && claimed < goal) {
            let bi = 0; for (let i = 1; i < open.length; i++) { const a = open[i], b = open[bi]; if (a[0] < b[0] || (a[0] === b[0] && (a[2] < b[2] || (a[2] === b[2] && a[1] < b[1])))) bi = i; }
            const [d, id, r] = open.splice(bi, 1)[0];
            if (owner[id] >= 0 || size[r] >= target[r]) continue;
            owner[id] = r; size[r]++; claimed++;
            const c = cultures[realmCulture[r]];
            const tenetExp = c.tenets.some((t) => CULTURE_TENETS[t].expansion) ? 0.8 : 1;
            const sea = c.tenets.includes('seafarers') ? 8 : 20;
            for (const [nb, extra] of [...P[id].neighbors.map((x) => [x, 0]), ...(P[id].seaNeighbors || []).map((x) => [x, sea])]) if (isLand.has(nb) && owner[nb] < 0) {
                open.push([d + Math.round((stepCost(world, c, P[nb]) + extra + (baseCulture[nb] !== c.id ? 12 : 0) + rng.int(5)) * tenetExp), nb, r]);
            }
            // a realm hemmed in leaves its share to the others
            if (!open.length && claimed < goal) for (let k = 0; k < n; k++) target[k] = Math.ceil(target[k] * 1.5);
        }
        // the land left over: realms with room to grow take it, up to half again their share
        if (claimed < goal) {
            for (let k = 0; k < n; k++) target[k] = Math.ceil(target[k] * 1.5);
            const open2 = [];
            for (const id of land) if (owner[id] >= 0) for (const nb of [...P[id].neighbors, ...(P[id].seaNeighbors || [])]) if (isLand.has(nb) && owner[nb] < 0) open2.push([stepCost(world, cultures[realmCulture[owner[id]]], P[nb]), nb, owner[id]]);
            while (open2.length && claimed < goal) {
                let bi = 0; for (let i = 1; i < open2.length; i++) { const a = open2[i], b = open2[bi]; if (a[0] < b[0] || (a[0] === b[0] && (a[2] < b[2] || (a[2] === b[2] && a[1] < b[1])))) bi = i; }
                const [d, id, r] = open2.splice(bi, 1)[0];
                if (owner[id] >= 0 || size[r] >= target[r]) continue;
                owner[id] = r; size[r]++; claimed++;
                for (const nb of P[id].neighbors) if (isLand.has(nb) && owner[nb] < 0) open2.push([d + stepCost(world, cultures[realmCulture[r]], P[nb]), nb, r]);
            }
        }
    }
    for (let r = 0; r < n; r++) {
        const c = cultures[realmCulture[r]];
        world.realms.push({ id: r, name: '', ruler: -1, capital: seeds[r], culture: c.id, religion: c.religion, treasury: 0, income: 0, expenses: 0,
            taxRate: rng.range(8, 18), tariff: rng.range(3, 10), overlord: -1, tribute: 0, pattern: r, alive: true, founded: -12 * rng.range(20, 300) });
        world.realms[r].name = makeName(world, c.language, 'realm', { rng });
    }
    for (const id of land) { P[id].owner = owner[id]; P[id].controller = owner[id]; }
    const provsOf = (r) => land.filter((id) => owner[id] === r);
    for (const realm of world.realms) realm.treasury = 150 + 40 * provsOf(realm.id).length + rng.range(0, 150);

    // tributaries: a couple of small realms paying a larger neighbour
    {
        const sizes = world.realms.map((r) => provsOf(r.id).length);
        const borders = realmBorders(world, land, owner);
        let made = 0;
        for (const [maxSize, ratio] of [[4, 2], [8, 1.5], [99, 1]]) {
            const cand = world.realms.filter((r) => sizes[r.id] <= maxSize && r.overlord < 0).sort((a, b) => sizes[a.id] - sizes[b.id] || a.id - b.id);
            for (const r of cand) {
                if (made >= 2) break;
                const big = [...(borders.get(r.id) || [])].filter((o) => sizes[o] >= ratio * sizes[r.id] && sizes[o] > sizes[r.id] && world.realms[o].overlord < 0 && !world.realms.some((x) => x.overlord === r.id))
                    .sort((a, b) => sizes[b] - sizes[a] || a - b);
                if (!big.length) continue;
                r.overlord = big[0]; r.tribute = rng.range(10, 25); made++;
            }
            if (made) break;
        }
    }

    // ── rulers, their families, vassals ──
    const rulerOf = [];
    for (const realm of world.realms) {
        const mine = provsOf(realm.id);
        const ruler = makeCharacter(world, rng, { culture: realm.culture, religion: realm.religion, role: 'ruler', realm: realm.id, location: realm.capital,
            age: rng.range(22, 62), prestige: 40 + 12 * mine.length + rng.range(0, 60) });
        realm.ruler = ruler.id; rulerOf[realm.id] = ruler;
        for (const id of mine) { P[id].holder = ruler.id; ruler.titles.push(id); }
    }
    for (const realm of world.realms) {
        const ruler = rulerOf[realm.id];
        const age = Math.floor((world.turn - ruler.born) / 12);
        // a spouse: sometimes another ruler's sister or brother, a marriage between houses
        let spouse = null;
        if (age >= 18 && rng.chance(850)) {
            const other = world.realms.length > 1 && rng.chance(350) ? rulerOf[(realm.id + 1 + rng.int(world.realms.length - 1)) % world.realms.length] : null;
            spouse = makeCharacter(world, rng, other
                ? { culture: other.culture, religion: other.religion, role: 'courtier', realm: realm.id, location: realm.capital, age: Math.max(18, age + rng.range(-8, 4)), family: other.family, languages: [cultures[realm.culture].language] }
                : { culture: realm.culture, religion: realm.religion, role: 'courtier', realm: realm.id, location: realm.capital, age: Math.max(18, age + rng.range(-8, 4)) });
            addRelation(world, ruler.id, spouse.id, 'spouse', rng.range(10, 60));
            if (other) addRelation(world, spouse.id, other.id, 'kin', rng.range(20, 50));
        }
        const kids = [];
        const nk = age >= 20 ? rng.range(spouse ? 1 : 0, 3) : 0;
        for (let k = 0; k < nk; k++) {
            const kid = makeCharacter(world, rng, { culture: realm.culture, religion: realm.religion, role: 'courtier', realm: realm.id, location: realm.capital, age: rng.range(0, Math.max(0, age - 18)), family: ruler.family });
            kids.push(kid);
            addRelation(world, kid.id, ruler.id, 'kin', rng.range(20, 60));
            if (spouse) addRelation(world, kid.id, spouse.id, 'kin', rng.range(20, 60));
        }
        for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) addRelation(world, kids[i].id, kids[j].id, 'kin', rng.range(-10, 40));
        kids.sort((a, b) => a.born - b.born || a.id - b.id);
        if (kids.length) ruler.heir = kids[0].id;
        else {
            const sib = makeCharacter(world, rng, { culture: realm.culture, religion: realm.religion, role: 'courtier', realm: realm.id, location: realm.capital, age: Math.max(16, age + rng.range(-10, 6)), family: ruler.family });
            addRelation(world, sib.id, ruler.id, 'kin', rng.range(-20, 50));
            ruler.heir = sib.id;
        }

        // vassals hold the far provinces of larger realms
        const mine = provsOf(realm.id).filter((id) => id !== realm.capital);
        const nv = Math.min(4, Math.floor((mine.length - 1) / 4));
        if (nv <= 0) continue;
        const dCap = hops(world, [realm.capital], (id) => owner[id] === realm.id);
        const free = new Set(mine);
        for (let v = 0; v < nv; v++) {
            const far = [...free].sort((a, b) => (dCap[b] === Infinity ? 99 : dCap[b]) - (dCap[a] === Infinity ? 99 : dCap[a]) || a - b);
            if (!far.length) break;
            const fief = [far[0]]; free.delete(far[0]);
            const want = rng.range(1, 3);
            for (let i = 0; i < fief.length && fief.length < want; i++) for (const nb of P[fief[i]].neighbors) if (free.has(nb) && fief.length < want) { fief.push(nb); free.delete(nb); }
            const local = cultures[baseCulture[fief[0]]];
            const vc = local.id !== realm.culture && rng.chance(600) ? local : cultures[realm.culture];
            const vassal = makeCharacter(world, rng, { culture: vc.id, religion: rng.chance(750) ? realm.religion : vc.religion, role: 'vassal', realm: realm.id, location: fief[0],
                age: rng.range(20, 60), prestige: rng.range(15, 70), languages: [cultures[realm.culture].language] });
            for (const id of fief) { P[id].holder = vassal.id; vassal.titles.push(id); ruler.titles.splice(ruler.titles.indexOf(id), 1); }
            addRelation(world, vassal.id, ruler.id, 'liege', rng.range(-15, 45));
            if (rng.chance(500)) {
                const vAge = Math.floor((world.turn - vassal.born) / 12);
                if (vAge >= 34) {
                    const h = makeCharacter(world, rng, { culture: vc.id, religion: vassal.religion, role: 'courtier', realm: realm.id, location: fief[0], age: rng.range(14, vAge - 18), family: vassal.family });
                    addRelation(world, h.id, vassal.id, 'kin', rng.range(10, 50));
                    vassal.heir = h.id;
                }
            }
            if (free.size < Math.ceil(mine.length * 0.45)) break;
        }
    }

    // ── pops ──
    const capitals = new Set(world.realms.map((r) => r.capital));
    const budget = Math.max(5, Math.min(10, Math.floor((MAX_POPS - 60) / land.length)));
    const religionOfCulture = (c) => cultures[c].religion;
    const mkPop = (province, culture, religion, job, size, essential = false) => {
        const cls = JOB_CLASS[job];
        const lit = { farmer: 4, herder: 3, fisher: 4, woodcutter: 3, miner: 4, soldier: 6, artisan: 18, merchant: 35, priest: 55, scholar: 70, noble: 40 }[job];
        const scriptural = world.religions[religion].tenets.includes('scriptural') ? 12 : 0;
        const oral = cultures[culture].tenets.includes('oral_tradition') ? -8 : 0;
        const pop = { id: 0, province, culture, religion, job, size: Math.max(1, Math.round(size)),
            wealth: 0, income: 0, needsMet: 75, literacy: clamp(lit + scriptural + oral + rng.range(-3, 6), 0, 100),
            loyalty: 60, militancy: rng.range(5, 15), essential };
        pop.wealth = pop.size * (cls === 'high' ? 80 : cls === 'middle' ? 20 : 5);
        return pop;
    };
    const perProv = new Map();
    const medianCap = land.map((id) => info.get(id).cap).sort((a, b) => a - b)[land.length >> 1];
    for (const id of land) {
        const p = P[id], { mix, cap } = info.get(id);
        const c = baseCulture[id], rel = religionOfCulture(c);
        const total = Math.max(4, Math.round(cap * (60 + rng.int(25)) / 100));
        const town = isTown(id);
        const pops = [];
        // the land's work, by terrain
        const w = { farmer: 0, herder: 0, fisher: 0, woodcutter: 0, miner: 0 };
        for (const [t, k] of Object.entries(mix)) {
            if (['plains', 'grassland', 'coast', 'marsh', 'jungle'].includes(t)) w.farmer += k * (t === 'plains' ? 10 : 6);
            if (['grassland', 'steppe', 'hills', 'tundra', 'desert'].includes(t)) w.herder += k * (t === 'steppe' ? 8 : 4);
            if (['forest', 'jungle'].includes(t)) w.woodcutter += k * 6;
            if (['hills', 'mountains'].includes(t)) w.miner += k * (t === 'mountains' ? 6 : 2);
            if (t === 'hills') w.woodcutter += k;
        }
        if (p.coastal) w.fisher += 6 + Math.ceil((mix.coast || 0) * 4);
        if (p.river) w.fisher += 3;
        for (const r of p.resources || []) { if (r === 1 || r === 2 || r === 3 || r === 7) w.miner += 6; if (r === 4) w.herder += 4; if (r === 6) w.fisher += 4; if (r === 8) w.woodcutter += 4; if (r === 5) w.farmer += 3; }
        let wsum2 = Object.values(w).reduce((a, b) => a + b, 0);
        if (wsum2 === 0) { w.farmer = 1; wsum2 = 1; }
        const urbanShare = town ? 10 + 5 * (p.urban || 0) : 0;
        const special = urbanShare + 3 + (owner[id] >= 0 ? 2 : 0) + (capitals.has(id) ? 3 : 0);
        const landShare = Math.max(55, 100 - special);
        const jobs = Object.entries(w).filter(([, v]) => v * 100 >= wsum2 * 8).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 4);
        const jw = jobs.reduce((a, [, v]) => a + v, 0);
        for (const [job, v] of jobs) pops.push(mkPop(id, c, rel, job, total * landShare / 100 * v / jw));
        if (town) {
            pops.push(mkPop(id, c, rel, 'artisan', total * urbanShare * 0.6 / 100));
            pops.push(mkPop(id, c, rel, 'merchant', total * urbanShare * 0.3 / 100));
            if ((p.urban || 0) >= 2 || (capitals.has(id) && (p.urban || 0) >= 1)) pops.push(mkPop(id, c, rel, 'scholar', total * 0.02));
        } else {
            if (p.coastal || p.river) pops.push(mkPop(id, c, rel, 'merchant', total * 0.02));
            if (cap >= medianCap) pops.push(mkPop(id, c, rel, 'artisan', total * 0.04));   // village crafts
        }
        pops.push(mkPop(id, c, rel, 'priest', total * 0.03));
        if (owner[id] >= 0) pops.push(mkPop(id, c, rel, 'noble', total * 0.02));
        if (capitals.has(id) || (owner[id] >= 0 && (p.terrain === TERRAIN.HILLS || p.terrain === TERRAIN.MOUNTAINS || rng.chance(250)))) pops.push(mkPop(id, c, rel, 'soldier', total * (capitals.has(id) ? 0.04 : 0.02)));
        // minorities: a neighbouring people across a culture border, or a converted village
        const other = P[id].neighbors.filter((nb) => isLand.has(nb) && baseCulture[nb] !== c).map((nb) => baseCulture[nb]);
        if (other.length && rng.chance(650)) {
            const oc = rng.pick(other);
            const take = Math.max(1, Math.round(pops[0].size * rng.range(10, 30) / 100)); pops[0].size = Math.max(1, pops[0].size - take);
            pops.push(mkPop(id, oc, religionOfCulture(oc), pops[0].job, take));
        }
        if (rng.chance(220) && world.religions.length > 1) {
            const orel = (rel + 1 + rng.int(world.religions.length - 1)) % world.religions.length;
            if (!(diasporas.length && orel === diasporas[0].religion)) {
                const take = Math.max(1, Math.round(pops[0].size * rng.range(10, 25) / 100)); pops[0].size = Math.max(1, pops[0].size - take);
                pops.push(mkPop(id, c, orel, pops[0].job, take));
            }
        }
        perProv.set(id, pops);
    }
    // diasporas live in the towns of other peoples' realms, as artisans and merchants (and a priest or two)
    for (const dc of diasporas) {
        const towns = byTown.filter((id) => owner[id] >= 0).slice(0, Math.max(8, Math.floor(land.length / 4)));
        const homes = rng.shuffle(towns.slice()).slice(0, rng.range(3, 6)).sort((a, b) => a - b);
        for (const id of homes) {
            const pops = perProv.get(id);
            const total = pops.reduce((a, p) => a + p.size, 0);
            pops.push(mkPop(id, dc.id, dc.religion, rng.chance(500) ? 'artisan' : 'merchant', Math.max(2, total * rng.range(4, 9) / 100), true));
            if (rng.chance(500)) pops.push(mkPop(id, dc.id, dc.religion, rng.pick(['merchant', 'artisan', 'priest']), Math.max(1, total * 2 / 100), true));
        }
    }
    // trim to the budget: fold the smallest non-essential pops into the province's largest of the same culture
    for (const id of land) {
        const pops = perProv.get(id);
        const cap = budget + pops.filter((p) => p.essential).length;
        while (pops.length > cap) {
            let si = -1;
            for (let i = 0; i < pops.length; i++) if (!pops[i].essential && pops[i].job !== 'priest' && (si < 0 || pops[i].size < pops[si].size)) si = i;
            if (si < 0) break;
            const [sm] = pops.splice(si, 1);
            const into = pops.filter((p) => p.culture === sm.culture).sort((a, b) => b.size - a.size)[0] || pops[0];
            into.size += sm.size; into.wealth += sm.wealth;
        }
    }
    // merge identical (culture, religion, job) in a province; then give ids in order
    for (const id of land) {
        const merged = [];
        for (const p of perProv.get(id)) {
            const same = merged.find((q) => q.culture === p.culture && q.religion === p.religion && q.job === p.job);
            if (same) { same.size += p.size; same.wealth += p.wealth; } else merged.push(p);
        }
        for (const p of merged) { delete p.essential; p.id = newId(world); world.pops.push(p); }
    }
    while (world.pops.length > MAX_POPS) {   // never expected, but the cap is a contract
        const last = world.pops.pop();
        const into = world.pops.find((p) => p.province === last.province) || world.pops[0];
        into.size += last.size; into.wealth += last.wealth;
    }
    const popsIn = new Map(land.map((id) => [id, []]));
    for (const p of world.pops) popsIn.get(p.province).push(p);

    // ── institutions and the people without land ──
    const mkInst = (kind, name, leader, seat, culture, religion, job, wealth, influence) => {
        const inst = { id: newId(world), kind, name: nameIsClean(name) ? name : kind, leader: leader.id, seat, culture, religion, job, wealth, influence };
        world.institutions.push(inst); leader.institution = inst.id;
        return inst;
    };
    // clergy: one per realm, of the realm's faith
    const clergyOf = [];
    for (const realm of world.realms) {
        const rel = world.religions[realm.religion];
        const seat = provsOf(realm.id).includes(rel.holySite) ? rel.holySite : realm.capital;
        const priest = makeCharacter(world, rng, { culture: realm.culture, religion: realm.religion, role: 'priest', realm: realm.id, location: seat, prestige: rng.range(20, 60) });
        const size = provsOf(realm.id).length;
        clergyOf[realm.id] = mkInst('clergy', `${rel.name} clergy of ${realm.name}`, priest, seat, -1, realm.religion, 'priest',
            300 + 60 * size + rng.range(0, 300), clamp(25 + 2 * size + (rel.tenets.includes('hierarchical') ? 15 : 0), 0, 100));
        addRelation(world, priest.id, realm.ruler, rng.chance(700) ? 'friend' : 'rival', rng.chance(700) ? rng.range(10, 40) : rng.range(-40, -10));
    }
    // guilds: where artisans are many
    const artisanPops = world.pops.filter((p) => p.job === 'artisan' && P[p.province].owner >= 0).sort((a, b) => b.size - a.size || a.id - b.id);
    const nGuilds = Math.min(artisanPops.length, Math.max(3, Math.round(world.realms.length * 0.7)));
    const guildSeats = new Set();
    for (const pop of artisanPops) {
        if (guildSeats.size >= nGuilds) break;
        if (guildSeats.has(pop.province)) continue;
        guildSeats.add(pop.province);
        const realm = world.realms[P[pop.province].owner];
        const craft = rng.pick(['Weavers', 'Smiths', 'Masons', 'Dyers', 'Coopers', 'Potters', 'Tanners']);
        const gm = makeCharacter(world, rng, { culture: pop.culture, religion: pop.religion, role: 'guildmaster', realm: realm.id, location: pop.province,
            languages: [cultures[realm.culture].language] });
        mkInst('guild', `${craft}' Guild of ${P[pop.province].name}`, gm, pop.province, pop.culture, pop.religion, 'artisan', rng.range(300, 1200), rng.range(15, 45));
        addRelation(world, gm.id, realm.ruler, 'patron', rng.range(0, 30));
    }
    // merchant houses: in the busiest towns, often run by diaspora merchants
    const merchants = [];
    const mPops = world.pops.filter((p) => p.job === 'merchant' && P[p.province].owner >= 0).sort((a, b) => (cultures[b.culture].diaspora - cultures[a.culture].diaspora) || b.size - a.size || a.id - b.id);
    const houseSeats = new Set();
    const nHouses = Math.min(mPops.length, Math.max(3, Math.round(world.realms.length / 2)));
    for (const pop of mPops) {
        if (merchants.length >= nHouses) break;
        if (houseSeats.has(pop.province)) continue;
        houseSeats.add(pop.province);
        const realm = world.realms[P[pop.province].owner];
        const m = makeCharacter(world, rng, { culture: pop.culture, religion: pop.religion, role: 'merchant', realm: realm.id, location: pop.province,
            languages: [cultures[realm.culture].language], prestige: rng.range(10, 50) });
        mkInst('merchant_house', `House of ${m.family}`, m, pop.province, pop.culture, pop.religion, 'merchant', rng.range(1000, 3000), rng.range(20, 50));
        merchants.push(m);
    }
    // communities: each diaspora, in each realm it lives in, led by a head under the ruler's protection
    for (const dc of diasporas) {
        const byRealm = new Map();
        for (const p of world.pops) if (p.culture === dc.id) {
            const r = P[p.province].owner; if (r < 0) continue;
            const cur = byRealm.get(r);
            if (!cur || p.size > cur.size) byRealm.set(r, p);
        }
        for (const r of [...byRealm.keys()].sort((a, b) => a - b)) {
            const pop = byRealm.get(r), realm = world.realms[r];
            const head = makeCharacter(world, rng, { culture: dc.id, religion: dc.religion, role: 'community_head', realm: r, location: pop.province,
                languages: [cultures[realm.culture].language], prestige: rng.range(10, 40) });
            mkInst('community', `${dc.name} community of ${P[pop.province].name}`, head, pop.province, dc.id, dc.religion, null, rng.range(300, 1000), rng.range(15, 40));
            addRelation(world, head.id, realm.ruler, 'protection', rng.range(5, 40));
        }
    }
    // mercenary companies: captains of martial or hill peoples, for hire, of no realm
    const martial = cultures.filter((c) => c.tenets.some((t) => t === 'martial' || t === 'mountaineers' || t === 'plains_raiders' || t === 'horse_lords'));
    for (let k = 0; k < 2; k++) {
        const c = martial.length ? martial[(k * 3 + rng.int(martial.length)) % martial.length] : rng.pick(settledCultures);
        const loc = rng.pick(land.filter((id) => baseCulture[id] === c.id)) ?? rng.pick(land);
        const cap = makeCharacter(world, rng, { culture: c.id, religion: c.religion, role: 'mercenary', realm: -1, location: loc, age: rng.range(25, 50), prestige: rng.range(10, 50) });
        const word = rng.pick(['Company', 'Band', 'Free Company', 'Host']);
        mkInst('mercenary_company', `${makeName(world, c.language, 'institution', { rng })} ${word}`, cap, loc, c.id, c.religion, 'soldier', rng.range(400, 1000), rng.range(15, 35));
    }
    // adventurers: landless and ambitious
    for (let k = 0; k < 2; k++) {
        const c = rng.pick(cultures);
        makeCharacter(world, rng, { culture: c.id, religion: c.religion, role: 'adventurer', realm: -1, location: rng.pick(land), age: rng.range(18, 35),
            traits: pickTraits(rng, ['ambitious', 'brave'], 2).concat([]) });
    }

    // ── province state ──
    for (const id of land) {
        const p = P[id];
        if (owner[id] < 0) { p.control = 20 + rng.int(20); p.unrest = rng.range(5, 20); p.fort = P[id].terrain === TERRAIN.MOUNTAINS ? 1 : 0; continue; }
        const realm = world.realms[owner[id]];
        const isCap = id === realm.capital;
        const d = hops(world, [realm.capital], (x) => owner[x] === realm.id)[id];
        const vassalHeld = p.holder !== realm.ruler;
        p.control = clamp((isCap ? 95 : vassalHeld ? 75 : 85 - 4 * (d === Infinity ? 6 : d)) + rng.range(-5, 5), 10, 100);
        const foreign = popsIn.get(id).filter((q) => q.culture !== realm.culture).reduce((a, q) => a + q.size, 0);
        const all = popsIn.get(id).reduce((a, q) => a + q.size, 0);
        p.unrest = clamp(rng.range(0, 12) + Math.round(20 * foreign / Math.max(1, all)), 0, 100);
        p.fort = isCap ? rng.range(1, 2) : (p.terrain === TERRAIN.MOUNTAINS || p.terrain === TERRAIN.HILLS) && rng.chance(300) ? 1 : 0;
        p.garrison = isCap ? 300 + 100 * rng.range(2, 6) : p.fort ? 200 : 0;
    }
    // tax farms: some provinces' tax collected by a merchant or by the realm's temple
    for (const id of land) {
        const p = P[id];
        if (p.owner < 0 || id === world.realms[p.owner].capital) continue;
        const roll = rng.int(1000);
        if (roll < 80 && merchants.length) {
            const local = merchants.filter((m) => m.realm === p.owner);
            const m = local.length ? rng.pick(local) : rng.pick(merchants);
            p.taxCollector = { kind: 'char', id: m.id };
        } else if (roll < 130) p.taxCollector = { kind: 'inst', id: clergyOf[p.owner].id };
    }

    // ── relations between rulers and the moneyed ──
    const borders = realmBorders(world, land, owner);
    for (const r of world.realms) for (const o of [...(borders.get(r.id) || [])].sort((a, b) => a - b)) {
        if (o <= r.id) continue;
        const roll = rng.int(1000);
        if (roll < 350) addRelation(world, r.ruler, world.realms[o].ruler, 'rival', rng.range(-50, -20));
        else if (roll < 450) addRelation(world, r.ruler, world.realms[o].ruler, 'friend', rng.range(15, 40));
    }
    // an alliance or two between rulers of the same faith who don't share a border
    let allies = 0;
    for (const r of world.realms) for (const o of world.realms) {
        if (allies >= 2 || o.id <= r.id || r.religion !== o.religion || borders.get(r.id)?.has(o.id)) continue;
        if (rng.chance(300)) { addRelation(world, r.ruler, o.ruler, 'ally', rng.range(20, 50)); allies++; }
    }
    // the crown's debts: rulers owe merchants
    if (merchants.length) {
        const debtors = rng.shuffle(world.realms.slice()).slice(0, Math.min(world.realms.length, rng.range(3, 5))).sort((a, b) => a.id - b.id);
        for (const r of debtors) { const m = rng.pick(merchants); addRelation(world, r.ruler, m.id, 'debt', rng.range(-15, 5), { amount: 50 * rng.range(4, 30) }); }
    }
    // friendships at court
    for (const r of world.realms) {
        const court = world.characters.filter((c) => c.alive && c.realm === r.id && c.id !== r.ruler && ['vassal', 'merchant', 'guildmaster', 'community_head'].includes(c.role));
        if (court.length && rng.chance(500)) addRelation(world, r.ruler, rng.pick(court).id, 'friend', rng.range(10, 40));
        const vass = court.filter((c) => c.role === 'vassal');
        if (vass.length >= 2 && rng.chance(400)) { const [a, b] = rng.shuffle(vass.slice()); addRelation(world, a.id, b.id, 'rival', rng.range(-40, -10)); }
    }
    // tributaries resent their overlords
    for (const r of world.realms) if (r.overlord >= 0) addRelation(world, r.ruler, world.realms[r.overlord].ruler, rng.chance(500) ? 'rival' : 'friend', rng.chance(500) ? rng.range(-40, -10) : rng.range(0, 20));

    for (const c of world.cultures) delete c.diaspora;
}

// ── helpers ──
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(x))); }

function nearestOther(religions, holyD, r) {
    let best = -1;
    for (const o of religions) if (o.id !== r && (best < 0 || holyD[r][o.holySite] < holyD[r][religions[best].holySite])) best = o.id;
    return best;
}

/** cost for a people to spread into a province: dear over rough land, cheap over the land its tenets favour */
function stepCost(world, culture, p) {
    const t = terrainName(p.terrain);
    let bonus = 0;
    for (const tn of culture.tenets) bonus += CULTURE_TENETS[tn].terrain?.[t] || 0;
    return Math.max(2, TERRAIN_INFO[p.terrain].move - Math.round(bonus / 3));
}

function cultureTenets(world, rng, homeland, info, used = {}) {
    const near = hops(world, [homeland]);
    const count = {};
    for (const [id, v] of info) if (near[id] <= 2) for (const [t, k] of Object.entries(v.mix)) count[t] = (count[t] || 0) + k * (near[id] === 0 ? 2 : 1);
    // a tenet already common elsewhere is less likely again, so peoples differ
    const scores = TERRAIN_TENETS.map((tn) => { let s = 0; for (const [t, b] of Object.entries(CULTURE_TENETS[tn].terrain)) s += (count[t] || 0) * b; return Math.round(s * 100 / (100 + 70 * (used[tn] || 0))); });
    const max = Math.max(...scores);
    const out = [];
    if (max > 0) {
        // pick among the best fits, weighted
        const w = scores.map((s) => (s * 100 >= max * 60 ? s : 0));
        out.push(TERRAIN_TENETS[rng.weighted(w)]);
    }
    const extra = rng.range(out.length ? 0 : 1, 2);
    for (let i = 0; i < extra; i++) {
        const t = OTHER_TENETS[rng.weighted(OTHER_TENETS.map((x) => Math.round(100 / (1 + (used[x] || 0)))))];
        if (out.includes(t) || (t === 'oral_tradition' && out.includes('litigious')) || (t === 'litigious' && out.includes('oral_tradition'))) continue;
        out.push(t);
    }
    if (!out.length) out.push('agrarian');
    return out;
}

function diasporaTenets(rng) {
    const out = [rng.pick(['mercantile', 'artisans'])];
    const t = rng.pick(['litigious', 'communal', 'artisans', 'mercantile']);
    if (!out.includes(t)) out.push(t);
    return out;
}

function religionTenets(rng) {
    const keys = Object.keys(RELIGION_TENETS);
    const n = rng.range(2, 3), out = [];
    for (let t = 0; t < 30 && out.length < n; t++) {
        const k = rng.pick(keys);
        if (out.includes(k) || RELIGION_CLASH.some(([a, b]) => (a === k && out.includes(b)) || (b === k && out.includes(a)))) continue;
        out.push(k);
    }
    return out;
}

/** realm id → Set of realm ids it borders */
export function realmBorders(world, land, owner = null) {
    const own = (id) => (owner ? owner[id] : world.provinces[id].owner);
    const m = new Map();
    for (const id of land) {
        const a = own(id); if (a < 0) continue;
        for (const nb of [...world.provinces[id].neighbors, ...(world.provinces[id].seaNeighbors || [])]) {
            const b = own(nb); if (b < 0 || b === a) continue;
            if (!m.has(a)) m.set(a, new Set()); m.get(a).add(b);
        }
    }
    return m;
}
