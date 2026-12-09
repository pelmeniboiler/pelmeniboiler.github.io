// Politics: what people think of each other, how far a realm's orders reach, unrest and revolts, ageing, death and
// succession, new people rising with new wealth, institutions' influence, and the slow drift of faith, tongue and letters.
//
// Order each month (sim.js step 4): relations → control → unrest → revolts and breakaways → ageing, death, succession,
// births and marriages → emergence → institutions → conversion, assimilation, literacy → tidy.
//
// Relations read as in peoples.js: value is a's feeling toward b; kin, spouse, rival, friend and ally are mutual (b feels
// the same toward a); for liege, protection, patron and debt, b feels half of it toward a.

import { rngOf } from './rng.js';
import { CULTURE_TENETS, RELIGION_TENETS, TRAIT_OPPOSITES } from './defs.js';
import { logEvent, modSum, newId } from './state.js';
import { makeName } from './names.js';
import { makeCharacter, addRelation, hops } from './peoples.js';

const MUTUAL = new Set(['kin', 'spouse', 'rival', 'friend', 'ally']);
const OPP = (() => { const o = {}; for (const [a, b] of Object.entries(TRAIT_OPPOSITES)) { o[a] = b; o[b] = a; } return o; })();
const MAX_LIVING = 420;          // characters alive at once (births and emergence stop above it)
const MAX_POPS = 1400;
const EMERGE_WEALTH = 2000;      // a pop this rich can raise someone of its own
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(x)));

// ── lookups ──
const INDEX = new WeakMap();
function charIndex(world) {
    let ix = INDEX.get(world);
    if (!ix || ix.arr !== world.characters || ix.len !== world.characters.length) {
        ix = { arr: world.characters, len: world.characters.length, map: new Map(world.characters.map((c) => [c.id, c])) };
        INDEX.set(world, ix);
    }
    return ix.map;
}
const ch = (world, id) => (id == null || id < 0 ? null : charIndex(world).get(id) || null);
const asChar = (world, x) => (x && typeof x === 'object' ? x : ch(world, x));
const ageOf = (world, c) => Math.floor((world.turn - c.born) / 12);
const realmName = (world, id) => world.realms[id]?.name || 'no realm';
const provName = (world, id) => world.provinces[id]?.name || 'somewhere';

function relTenet(world, relId, key) { const r = world.religions[relId]; return r ? r.tenets.reduce((s, t) => s + (RELIGION_TENETS[t]?.[key] || 0), 0) : 0; }
function culTenet(world, culId, key) { const c = world.cultures[culId]; return c ? c.tenets.reduce((s, t) => s + (CULTURE_TENETS[t]?.[key] || 0), 0) : 0; }

// ── opinion ──
/** what a thinks of b apart from their relations: traits, culture, faith, b's prestige, modifiers on b */
function opinionBase(world, A, B) {
    let o = 0;
    let shared = 0;
    for (const t of A.traits) {
        if (B.traits.includes(t)) { if (t === 'ambitious' || t === 'greedy') o -= 3; else if (shared < 3) { o += 5; shared++; } }
        if (B.traits.includes(OPP[t])) o -= 8;
    }
    if (A.traits.includes('just') && B.traits.includes('deceitful')) o -= 5;
    if (A.traits.includes('honest') && B.traits.includes('cruel')) o -= 5;
    if (A.culture === B.culture) o += 10; else o -= 3;
    if (A.religion === B.religion) o += 10;
    else {
        o -= 5;
        const tenets = world.religions[A.religion]?.tenets || [];
        if (tenets.includes('zealous')) o -= 15;
        if (tenets.includes('tolerant')) o += 5;
        if (A.traits.includes('zealous')) o -= 15;
        if (A.traits.includes('pious')) o -= 5;
    }
    o += clamp((B.prestige || 0) / 25, 0, 15);
    o += modSum(world, 'char', B.id, 'opinion');
    return o;
}

/** a's opinion of b, −100..100 (characters or ids) */
export function opinion(world, a, b) {
    const A = asChar(world, a), B = asChar(world, b);
    if (!A || !B) return 0;
    if (A.id === B.id) return 100;
    let o = opinionBase(world, A, B);
    for (const r of world.relations) {
        if (r.a === A.id && r.b === B.id) o += r.value;
        else if (r.a === B.id && r.b === A.id) o += MUTUAL.has(r.type) ? r.value : Math.trunc(r.value / 2);
    }
    return clamp(o, -100, 100);
}

// ── power and compliance ──
const LEVY = { soldier: 30, noble: 15 };
/** men a province could raise if every order were obeyed */
export function provinceLevy(world, provId) {
    let men = 0;
    for (const p of world.pops) if (p.province === provId) men += p.size * (LEVY[p.job] || 3);
    return men;
}
/** the same for every province at once (index = province id) */
function levies(world) {
    const a = new Array(world.provinces.length).fill(0);
    for (const p of world.pops) if (p.province >= 0 && p.province < a.length) a[p.province] += p.size * (LEVY[p.job] || 3);
    return a;
}
function levyFactor(world, realm) {
    return 100 + culTenet(world, realm.culture, 'levy') + relTenet(world, realm.religion, 'levy') + modSum(world, 'realm', realm.id, 'levy');
}
/** strength without regard to obedience (used inside compliance, so the two don't chase each other) */
function rawPower(world, realmId, lv = levies(world)) {
    const realm = world.realms[realmId];
    if (!realm || !realm.alive) return 0;
    let levy = 0;
    for (const p of world.provinces) if (p.owner === realmId && p.controller === realmId) levy += lv[p.id] + (p.garrison || 0);
    let armies = 0;
    for (const a of world.armies) if (a.realm === realmId) armies += a.size;
    return Math.max(0, Math.round((levy * levyFactor(world, realm) / 100 + armies) / 10 + Math.max(0, realm.treasury || 0) / 20));
}

/** how much of the realm's orders are carried out in a province, 0..100 */
export function compliance(world, provId) { return complianceWith(world, provId, null); }
function complianceWith(world, provId, lv) {
    const p = world.provinces[provId];
    if (!p || p.owner < 0 || p.controller !== p.owner) return 0;
    const realm = world.realms[p.owner];
    if (!realm || !realm.alive) return 0;
    let base = (p.control ?? 50) - (p.unrest || 0) / 2 - (p.devastation || 0) / 4;
    const holder = ch(world, p.holder);
    if (holder && holder.alive && holder.id !== realm.ruler) {
        // a vassal passes on what they choose to
        let will = 50 + opinion(world, holder.id, realm.ruler) / 2;
        if (holder.traits.includes('ambitious')) will -= 10;
        if (holder.traits.includes('content')) will += 10;
        if (holder.traits.includes('honest')) will += 5;
        if (holder.traits.includes('deceitful')) will -= 5;
        lv = lv || levies(world);
        let own = 0; for (const t of holder.titles) own += lv[t] || 0;
        const ratio = own * 100 / Math.max(1, rawPower(world, realm.id, lv) * 10);
        will -= Math.min(30, ratio * 0.6);
        base = base * 0.5 + will * 0.5;
    }
    return clamp(base, 0, 100);
}

/** a realm's strength: armies, levies weighted by compliance (vassals' included), garrisons, treasury */
export function realmPower(world, realmId) {
    const realm = world.realms[realmId];
    if (!realm || !realm.alive) return 0;
    const lv = levies(world);
    let levy = 0;
    for (const p of world.provinces) if (p.owner === realmId && p.controller === realmId) levy += (lv[p.id] * complianceWith(world, p.id, lv)) / 100 + (p.garrison || 0);
    let armies = 0;
    for (const a of world.armies) if (a.realm === realmId) armies += a.size;
    let tribute = 0;
    for (const r of world.realms) if (r.alive && r.overlord === realmId && r.id !== realmId) tribute += rawPower(world, r.id, lv) / 4;
    return Math.max(0, Math.round((levy * levyFactor(world, realm) / 100 + armies) / 10 + Math.max(0, realm.treasury || 0) / 20 + tribute));
}

// ── the month ──
export function politicsTick(world) {
    if (!world.provinces.length || !world.realms.length) return;
    const rng = rngOf(world).fork('politics');
    const ctx = buildCtx(world);
    driftRelations(world, rng, ctx);
    updateControl(world, ctx);
    updateUnrest(world, ctx);
    revolts(world, rng, ctx);
    breakaways(world, rng, ctx);
    lifeAndDeath(world, rng, ctx);
    if (world.turn % 6 === 0) emergence(world, rng, ctx);
    institutions(world, ctx);
    if (world.turn % 3 === 1) faithAndTongue(world, rng, ctx);
    if (world.turn % 12 === 2) literacy(world, ctx);
    tidy(world);
}

function buildCtx(world) {
    const popsIn = new Map();
    for (const p of world.provinces) popsIn.set(p.id, []);
    for (const p of world.pops) popsIn.get(p.province)?.push(p);
    const capDist = new Map();
    for (const r of world.realms) if (r.alive) capDist.set(r.id, hops(world, [r.capital], (id) => world.provinces[id].owner === r.id));
    return { popsIn, capDist };
}

function sizeOf(pops, pred = () => true) { let s = 0; for (const p of pops) if (pred(p)) s += p.size; return s; }

// ── relations ──
function driftRelations(world, rng, ctx) {
    const slow = world.turn % 3 === 0;
    for (const r of world.relations.slice()) {
        const A = ch(world, r.a), B = ch(world, r.b);
        if (!A || !B || !A.alive || !B.alive) continue;
        if (!slow && r.type !== 'liege') continue;
        const base = opinionBase(world, A, B);
        let target;
        switch (r.type) {
            case 'liege': {
                const realm = world.realms[B.realm];
                target = base + 5 - (realm ? (realm.taxRate - 15) : 0) - (A.traits.includes('ambitious') ? 10 : 0) + (B.traits.includes('just') ? 5 : 0) - (B.traits.includes('cruel') ? 8 : 0);
                if (!slow) { if (rng.chance(700)) continue; }
                break;
            }
            case 'friend': target = Math.max(10, base + 15); break;
            case 'rival': target = Math.min(-10, base - 25); break;
            case 'kin': case 'spouse': target = base + 25; break;
            case 'protection': target = base + 15; break;
            case 'debt': target = Math.min(5, base - 5); break;
            default: target = base;
        }
        target = clamp(target, -80, 80);
        if (r.value < target) r.value++; else if (r.value > target) r.value--;
        if (r.type === 'friend' && r.value <= 0) {
            removeRelation(world, r);
            logEvent(world, 'relation', `${A.name} and ${B.name} are friends no longer.`, { who: [A.id, B.id] });
        } else if (r.type === 'rival' && base > 30 && rng.chance(30)) {
            removeRelation(world, r);
            logEvent(world, 'relation', `${A.name} and ${B.name} have set aside their rivalry.`, { who: [A.id, B.id] });
        } else if (r.type === 'protection' && r.value < -40 && rng.chance(100)) {
            removeRelation(world, r);
            addRelation(world, A.id, B.id, 'rival', -30);
            logEvent(world, 'protection', `${B.name} has withdrawn protection from ${A.name} and their people.`, { who: [A.id, B.id], realms: B.realm >= 0 ? [B.realm] : [] });
        }
    }
    // new rivalries between neighbouring rulers, new friendships at court
    if (rng.chance(120)) {
        const alive = world.realms.filter((r) => r.alive);
        if (alive.length >= 2) {
            const r = rng.pick(alive);
            const nbs = neighbourRealms(world, r.id).filter((o) => world.realms[o].alive);
            if (nbs.length) {
                const o = world.realms[rng.pick(nbs)];
                if (!hasRelation(world, r.ruler, o.ruler) && opinion(world, r.ruler, o.ruler) < -10) {
                    addRelation(world, r.ruler, o.ruler, 'rival', -25);
                    logEvent(world, 'relation', `${ch(world, r.ruler).name} of ${r.name} and ${ch(world, o.ruler).name} of ${o.name} have become rivals.`, { who: [r.ruler, o.ruler], realms: [r.id, o.id] });
                }
            }
        }
    }
    if (rng.chance(120)) {
        const living = world.characters.filter((c) => c.alive && c.realm >= 0 && ageOf(world, c) >= 16);
        if (living.length >= 2) {
            const a = rng.pick(living);
            const same = living.filter((c) => c.realm === a.realm && c.id !== a.id);
            if (same.length) {
                const b = rng.pick(same);
                if (!hasRelation(world, a.id, b.id) && opinion(world, a.id, b.id) > 20) {
                    addRelation(world, a.id, b.id, 'friend', 20);
                    logEvent(world, 'relation', `${a.name} and ${b.name} have become friends.`, { who: [a.id, b.id], realms: [a.realm] });
                }
            }
        }
    }
}
function hasRelation(world, a, b) { return world.relations.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)); }
function removeRelation(world, rel) { const i = world.relations.indexOf(rel); if (i >= 0) world.relations.splice(i, 1); }
function neighbourRealms(world, realmId) {
    const s = new Set();
    for (const p of world.provinces) if (p.owner === realmId) for (const n of [...p.neighbors, ...(p.seaNeighbors || [])]) { const o = world.provinces[n].owner; if (o >= 0 && o !== realmId) s.add(o); }
    return [...s].sort((a, b) => a - b);
}

// ── control ──
function updateControl(world, ctx) {
    for (const p of world.provinces) {
        if (p.owner == null) continue;
        let target;
        if (p.owner < 0) target = 25;
        else if (p.controller !== p.owner) target = 10;
        else {
            const realm = world.realms[p.owner];
            const holder = ch(world, p.holder);
            const pops = ctx.popsIn.get(p.id) || [];
            const total = Math.max(1, sizeOf(pops));
            if (!holder || !holder.alive) target = 30;
            else {
                if (holder.id === realm.ruler) { const d = ctx.capDist.get(realm.id)?.[p.id]; target = 92 - 4 * Math.min(10, d === undefined || d === Infinity ? 8 : d); }
                else target = 82;
                target -= 20 * sizeOf(pops, (q) => q.culture !== holder.culture) / total;
                target -= 15 * sizeOf(pops, (q) => q.religion !== holder.religion) / total;
                target += culTenet(world, holder.culture, 'control') + relTenet(world, holder.religion, 'control');
                target += ((holder.skills?.stewardship ?? 10) - 10) / 2;
            }
            for (const b of p.buildings || []) if (b.type === 'manor') target += 5 * (b.level || 1);
            target -= (p.devastation || 0) / 4;
            target += modSum(world, 'province', p.id, 'control');
        }
        target = clamp(target, 0, 100);
        if (p.control < target) p.control = Math.min(target, p.control + 2);
        else if (p.control > target) p.control = Math.max(target, p.control - 2);
    }
}

// ── unrest ──
function unrestTarget(world, p, ctx) {
    const pops = ctx.popsIn.get(p.id) || [];
    const total = Math.max(1, sizeOf(pops));
    let needs = 0, calm = 0;
    for (const q of pops) {
        needs += q.size * (100 - (q.needsMet ?? 75));
        calm += q.size * (culTenet(world, q.culture, 'unrest') + relTenet(world, q.religion, 'unrest'));
    }
    let t = 5 + 0.4 * needs / total + calm / total;
    t += (p.devastation || 0) / 3;
    t += modSum(world, 'province', p.id, 'unrest');
    if (p.owner < 0) return clamp(t, 0, 100);
    const realm = world.realms[p.owner];
    t += (realm.taxRate ?? 10) - 10;
    if (p.taxCollector) t += 5;   // tax farmers squeeze
    const holder = ch(world, p.holder) || ch(world, realm.ruler);
    if (holder) {
        const foreignC = sizeOf(pops, (q) => q.culture !== holder.culture) / total;
        const foreignR = sizeOf(pops, (q) => q.religion !== holder.religion) / total;
        t += 20 * foreignC;
        t += 25 * foreignR * (100 + relTenet(world, holder.religion, 'minorityUnrest')) / 100;
    }
    t -= ((p.control ?? 50) - 50) / 5;
    if (p.controller !== p.owner) t += 15;
    t += modSum(world, 'realm', realm.id, 'unrest');
    return clamp(t, 0, 100);
}
function updateUnrest(world, ctx) {
    for (const p of world.provinces) {
        if (p.owner == null) continue;
        const target = unrestTarget(world, p, ctx);
        if (p.unrest < target) p.unrest = Math.min(target, p.unrest + 3);
        else if (p.unrest > target) p.unrest = Math.max(target, p.unrest - 2);
        for (const q of ctx.popsIn.get(p.id) || []) {
            if (q.militancy < p.unrest) q.militancy++; else if (q.militancy > p.unrest) q.militancy--;
            const loyal = clamp(100 - p.unrest - (p.owner >= 0 && world.realms[p.owner].culture !== q.culture ? 15 : 0), 0, 100);
            if (q.loyalty < loyal) q.loyalty++; else if (q.loyalty > loyal) q.loyalty--;
        }
    }
}

// ── revolts and breakaways ──
function majority(pops, key) {
    const m = new Map();
    for (const q of pops) m.set(q[key], (m.get(q[key]) || 0) + q.size);
    let best = -1, bs = -1;
    for (const [k, v] of [...m.entries()].sort((a, b) => a[0] - b[0])) if (v > bs) { bs = v; best = k; }
    return best;
}

function revolts(world, rng, ctx) {
    let n = 0;
    for (const p of world.provinces) {
        if (n >= 2) break;
        if (p.owner < 0 || p.unrest < 75 || p.controller !== p.owner) continue;
        const realm = world.realms[p.owner];
        if (!realm.alive || realm.capital === p.id) continue;
        if (!rng.chance((p.unrest - 70) * 4)) continue;
        n++;
        const pops = ctx.popsIn.get(p.id) || [];
        const culture = majority(pops, 'culture'), religion = majority(pops, 'religion');
        const holder = ch(world, p.holder);
        const kin = culture !== realm.culture ? neighbourRealms(world, realm.id).filter((o) => world.realms[o].alive && world.realms[o].culture === culture
            && [...world.provinces[p.id].neighbors, ...(p.seaNeighbors || [])].some((x) => world.provinces[x].owner === o)) : [];
        if (kin.length) {
            const to = world.realms[kin[0]];
            transferProvince(world, p.id, to.id, to.ruler);
            logEvent(world, 'revolt', `${p.name} rose against ${realm.name} and joined ${to.name}, ruled by its own people.`, { who: [realm.ruler, to.ruler], realms: [realm.id, to.id], provinces: [p.id] });
        } else if (holder && holder.alive && holder.id !== realm.ruler && holder.role === 'vassal') {
            const titles = holder.titles.slice();
            const nr = makeIndependent(world, rng, holder, titles);
            logEvent(world, 'revolt', `Unrest in ${p.name} became rebellion: ${holder.name} broke with ${realm.name} and now rules ${nr.name}.`, { who: [holder.id, realm.ruler], realms: [realm.id, nr.id], provinces: titles });
        } else {
            const leader = makeCharacter(world, rng, { culture, religion, role: 'ruler', realm: -1, location: p.id, age: rng.range(25, 50), prestige: 30 });
            const nr = makeIndependent(world, rng, leader, [p.id]);
            logEvent(world, 'revolt', `${p.name} rose against ${realm.name}; the rebels' leader ${leader.name} now rules it as ${nr.name}.`, { who: [leader.id, realm.ruler], realms: [realm.id, nr.id], provinces: [p.id] });
        }
        p.unrest = 35; p.control = 40; p.devastation = Math.min(100, (p.devastation || 0) + 10);
        checkRealms(world);
    }
}

function breakaways(world, rng, ctx) {
    for (const v of world.characters.slice()) {
        if (!v.alive || v.role !== 'vassal' || !v.titles.length || v.realm < 0) continue;
        const realm = world.realms[v.realm];
        if (!realm || !realm.alive) continue;
        const op = opinion(world, v.id, realm.ruler);
        if (op >= -25) continue;
        const lv = levies(world);
        let own = 0; for (const t of v.titles) own += lv[t] || 0;
        const ratio = own / Math.max(1, rawPower(world, realm.id, lv) * 10);
        if (ratio < 0.2) continue;
        if (!rng.chance(v.traits.includes('ambitious') ? 30 : 15)) continue;
        const titles = v.titles.slice();
        const nr = makeIndependent(world, rng, v, titles);
        logEvent(world, 'independence', `${v.name}, lord of ${titles.map((t) => provName(world, t)).join(', ')}, renounced allegiance to ${ch(world, realm.ruler)?.name} of ${realm.name} and now rules ${nr.name}.`,
            { who: [v.id, realm.ruler], realms: [realm.id, nr.id], provinces: titles });
        checkRealms(world);
    }
}

/** move a province to another realm, held by `holderId` (that realm's ruler unless given) */
function transferProvince(world, provId, realmId, holderId) {
    const p = world.provinces[provId];
    const oldHolder = ch(world, p.holder);
    if (oldHolder) oldHolder.titles = oldHolder.titles.filter((t) => t !== provId);
    const oldOwner = p.owner;
    p.owner = realmId;
    if (p.controller === oldOwner || p.controller < 0) p.controller = realmId;
    p.holder = holderId;
    p.taxCollector = null;
    const h = ch(world, holderId);
    if (h && !h.titles.includes(provId)) h.titles.push(provId);
}

/** a character takes provinces out of their realm (or out of none) and rules them as a new realm */
function makeIndependent(world, rng, c, provIds) {
    const id = world.realms.length;
    const lang = world.cultures[c.culture]?.language ?? 0;
    const oldRealm = c.realm;
    const pops = world.pops.filter((q) => provIds.includes(q.province));
    const capital = provIds.slice().sort((a, b) => sizeOf(pops.filter((q) => q.province === b)) - sizeOf(pops.filter((q) => q.province === a)) || a - b)[0];
    const treasury = Math.floor((c.wealth || 0) / 2);
    c.wealth -= treasury;
    const realm = { id, name: '', ruler: c.id, capital, culture: c.culture, religion: c.religion, treasury, income: 0, expenses: 0, taxRate: 10, tariff: 5,
        overlord: -1, tribute: 0, pattern: id, alive: true, founded: world.turn };
    world.realms.push(realm);
    realm.name = makeName(world, lang, 'realm', { rng });
    // their liege is theirs no longer
    const old = oldRealm >= 0 ? world.realms[oldRealm] : null;
    for (const r of world.relations.slice()) if (r.a === c.id && r.type === 'liege') removeRelation(world, r);
    if (old && old.ruler !== c.id && !hasRelation(world, c.id, old.ruler)) addRelation(world, c.id, old.ruler, 'rival', -40);
    for (const pid of provIds) transferProvince(world, pid, id, world.provinces[pid].holder === c.id || world.provinces[pid].holder < 0 ? c.id : world.provinces[pid].holder);
    c.role = 'ruler'; c.realm = id; c.location = capital;
    if (c.institution >= 0) handOverInstitution(world, rng, c);
    // their household comes with them
    for (const r of world.relations) if ((r.type === 'kin' || r.type === 'spouse') && (r.a === c.id || r.b === c.id)) {
        const k = ch(world, r.a === c.id ? r.b : r.a);
        if (k && k.alive && k.role === 'courtier' && k.realm === oldRealm) { k.realm = id; k.location = capital; }
    }
    return realm;
}

/** realms with no land die; capitals lost are moved; overlords must live */
function checkRealms(world) {
    for (const r of world.realms) {
        if (!r.alive) continue;
        const own = world.provinces.filter((p) => p.owner === r.id);
        if (!own.length) {
            r.alive = false;
            const ruler = ch(world, r.ruler);
            if (ruler) { ruler.titles = []; ruler.role = ageOf(world, ruler) < 16 ? 'courtier' : 'adventurer'; ruler.realm = -1; }
            for (const c of world.characters) if (c.alive && c.realm === r.id && c.role !== 'ruler') c.realm = -1;
            logEvent(world, 'realm_end', `${r.name} is no more.`, { who: ruler ? [ruler.id] : [], realms: [r.id] });
            continue;
        }
        if (world.provinces[r.capital]?.owner !== r.id) {
            const pick = own.filter((p) => p.holder === r.ruler)[0] || own[0];
            r.capital = pick.id;
            logEvent(world, 'capital', `${r.name} moved its seat to ${pick.name}.`, { realms: [r.id], provinces: [pick.id] });
        }
    }
    for (const r of world.realms) if (r.overlord >= 0 && !world.realms[r.overlord]?.alive) { r.overlord = -1; r.tribute = 0; }
    // a vassal stripped of every holding is a lord no longer
    for (const c of world.characters) if (c.alive && c.role === 'vassal' && !c.titles.length) {
        c.role = 'courtier';
        world.relations = world.relations.filter((r) => !(r.a === c.id && r.type === 'liege'));
    }
}

// ── ageing, death, succession ──
function deathChance(age) {   // per 10,000 a month
    if (age < 5) return 20;
    if (age < 40) return 3;
    return 5 + Math.floor((age - 40) * (age - 40) / 5);
}

function lifeAndDeath(world, rng, ctx) {
    const n = world.characters.length;
    for (let i = 0; i < n; i++) {
        const c = world.characters[i];
        if (!c.alive) continue;
        if (rng.int(10000) < deathChance(ageOf(world, c))) die(world, rng, c);
    }
    // heirs, marriages, births for those who hold something
    let living = 0; for (const c of world.characters) if (c.alive) living++;
    for (let i = 0; i < world.characters.length; i++) {
        const c = world.characters[i];
        if (!c.alive || !(c.role === 'ruler' || c.role === 'vassal')) continue;
        const heir = ch(world, c.heir);
        if (!heir || !heir.alive) {
            const kids = kinOf(world, c).filter((k) => k.family === c.family && (k.role === 'courtier' || k.role === 'adventurer') && k.born > c.born);
            c.heir = kids.length ? kids.sort((a, b) => a.born - b.born || a.id - b.id)[0].id : -1;
        }
        const age = ageOf(world, c);
        const spouse = spouseOf(world, c);
        if (living < MAX_LIVING && !spouse && age >= 18 && age <= 45 && rng.chance(8)) {
            const s = makeCharacter(world, rng, { culture: c.culture, religion: c.religion, role: 'courtier', realm: c.realm, location: c.location, age: Math.max(16, age + rng.range(-8, 3)) });
            addRelation(world, c.id, s.id, 'spouse', 30);
            living++;
            logEvent(world, 'marriage', `${c.name} of ${realmName(world, c.realm)} married ${s.name}.`, { who: [c.id, s.id], realms: c.realm >= 0 ? [c.realm] : [] });
        } else if (living < MAX_LIVING && spouse && age >= 18 && age <= 48 && ageOf(world, spouse) <= 45 && rng.chance(c.heir < 0 ? 30 : 8)) {
            const kid = makeCharacter(world, rng, { culture: c.culture, religion: c.religion, role: 'courtier', realm: c.realm, location: c.location, age: 0, family: c.family });
            kid.born = world.turn;
            addRelation(world, kid.id, c.id, 'kin', 40);
            addRelation(world, kid.id, spouse.id, 'kin', 40);
            living++;
            if (c.heir < 0) c.heir = kid.id;
            logEvent(world, 'birth', `A child, ${kid.name}, was born to ${c.name} and ${spouse.name}.`, { who: [kid.id, c.id, spouse.id], realms: c.realm >= 0 ? [c.realm] : [] });
        }
    }
}

function kinOf(world, c) {
    const out = [];
    for (const r of world.relations) if (r.type === 'kin' && (r.a === c.id || r.b === c.id)) { const k = ch(world, r.a === c.id ? r.b : r.a); if (k && k.alive) out.push(k); }
    return out;
}
function spouseOf(world, c) {
    for (const r of world.relations) if (r.type === 'spouse' && (r.a === c.id || r.b === c.id)) { const s = ch(world, r.a === c.id ? r.b : r.a); if (s && s.alive) return s; }
    return null;
}

const INST_ROLE = { guild: 'guildmaster', clergy: 'priest', merchant_house: 'merchant', community: 'community_head', mercenary_company: 'mercenary' };

function die(world, rng, c, cause = '') {
    c.alive = false; c.died = world.turn;
    const age = ageOf(world, c);
    const realm = c.realm >= 0 ? world.realms[c.realm] : null;
    const what = c.role === 'ruler' && realm ? `ruler of ${realm.name}` : c.role === 'vassal' ? `lord of ${c.titles.map((t) => provName(world, t)).join(', ') || 'nothing'}`
        : c.institution >= 0 ? `head of ${world.institutions.find((i) => i.id === c.institution)?.name}` : c.role.replace('_', ' ');
    logEvent(world, 'death', `${c.name}, ${what}, died aged ${age}${cause}.`, { who: [c.id], realms: realm ? [realm.id] : [], provinces: c.titles.slice() });
    let inheritor = null;
    if (c.role === 'ruler' && realm && realm.alive && realm.ruler === c.id) {
        const s = pickSuccessor(world, rng, c, realm);
        inheritor = s;
        const wasVassal = s.role === 'vassal';
        if (s.institution >= 0) handOverInstitution(world, rng, s);
        for (const t of c.titles) { world.provinces[t].holder = s.id; if (!s.titles.includes(t)) s.titles.push(t); }
        c.titles = [];
        for (const r of world.relations.slice()) if (r.type === 'liege' && r.a === s.id) removeRelation(world, r);
        s.role = 'ruler'; s.realm = realm.id; s.location = realm.capital;
        realm.ruler = s.id;
        // the crown's obligations pass on with it
        for (const r of world.relations) {
            if (r.b === c.id && (r.type === 'liege' || r.type === 'protection' || r.type === 'patron')) { r.b = s.id; r.value = Math.trunc(r.value / 2); r.since = world.turn; }
            if (r.a === c.id && r.type === 'debt') { r.a = s.id; r.since = world.turn; }
        }
        logEvent(world, 'succession', `${s.name} succeeded ${c.name} as ruler of ${realm.name}${wasVassal ? ', the realm passing to a vassal' : ''}.`, { who: [s.id, c.id], realms: [realm.id] });
    } else if (c.role === 'vassal' && c.titles.length && realm && realm.alive) {
        const heir = ch(world, c.heir);
        const s = heir && heir.alive && heir.role !== 'ruler' && heir.role !== 'vassal' ? heir : kinOf(world, c).find((k) => k.family === c.family && k.role === 'courtier' && ageOf(world, k) >= 16);
        const ruler = ch(world, realm.ruler);
        if (s) {
            inheritor = s;
            if (s.institution >= 0) handOverInstitution(world, rng, s);
            for (const t of c.titles) { world.provinces[t].holder = s.id; s.titles.push(t); }
            s.role = 'vassal'; s.realm = realm.id; s.location = c.titles[0];
            addRelation(world, s.id, realm.ruler, 'liege', 10);
            logEvent(world, 'succession', `${s.name} inherited ${c.titles.map((t) => provName(world, t)).join(', ')} from ${c.name}, holding them of ${ruler?.name}.`, { who: [s.id, c.id, realm.ruler], realms: [realm.id], provinces: c.titles.slice() });
        } else if (ruler) {
            for (const t of c.titles) { world.provinces[t].holder = ruler.id; if (!ruler.titles.includes(t)) ruler.titles.push(t); }
            logEvent(world, 'escheat', `${c.name} left no heir; ${c.titles.map((t) => provName(world, t)).join(', ')} returned to ${ruler.name} of ${realm.name}.`, { who: [ruler.id, c.id], realms: [realm.id], provinces: c.titles.slice() });
        }
        c.titles = [];
    } else if (c.titles.length) {
        // holding land without a realm to pass it in: it falls to whoever rules each province's realm
        for (const t of c.titles) { const p = world.provinces[t]; const r = world.realms[p.owner]; if (p.holder === c.id) p.holder = r && r.alive ? r.ruler : -1; }
        c.titles = [];
    }
    if (c.institution >= 0) {
        const s = handOverInstitution(world, rng, c);
        inheritor = inheritor || s;
    }
    // what they owned goes to who follows them, else their heir, else the realm
    const heir = ch(world, c.heir);
    const to = inheritor || (heir && heir.alive ? heir : null);
    if (to) to.wealth += c.wealth;
    else if (realm && realm.alive) realm.treasury += c.wealth;
    c.wealth = 0;
    for (const o of world.characters) if (o.alive && o.heir === c.id) o.heir = -1;
    // a tax farm in a dead merchant's name passes to the successor, else lapses to the treasury
    for (const p of world.provinces) if (p.taxCollector && p.taxCollector.kind === 'char' && p.taxCollector.id === c.id) p.taxCollector = to ? { kind: 'char', id: to.id } : null;
    checkRealms(world);
}

function pickSuccessor(world, rng, c, realm) {
    const heir = ch(world, c.heir);
    if (heir && heir.alive && heir.role !== 'ruler') return heir;
    const kin = kinOf(world, c).filter((k) => k.role !== 'ruler').sort((a, b) => (b.family === c.family) - (a.family === c.family) || (ageOf(world, b) >= 16) - (ageOf(world, a) >= 16) || a.born - b.born || a.id - b.id);
    if (kin.length) return kin[0];
    const vassals = world.characters.filter((v) => v.alive && v.role === 'vassal' && v.realm === realm.id).sort((a, b) => b.prestige - a.prestige || a.id - b.id);
    if (vassals.length) return vassals[0];
    const s = makeCharacter(world, rng, { culture: realm.culture, religion: realm.religion, role: 'courtier', realm: realm.id, location: realm.capital, age: rng.range(18, 40), family: c.family });
    logEvent(world, 'claimant', `With no heir at hand, ${s.name}, a distant cousin of ${c.name}, was called to ${realm.name}.`, { who: [s.id, c.id], realms: [realm.id] });
    return s;
}

/** an institution's leader is gone or busy: their heir, if free, else someone of the institution's people, takes it */
function handOverInstitution(world, rng, c) {
    const inst = world.institutions.find((i) => i.id === c.institution);
    c.institution = -1;
    if (!inst) return null;
    const heir = ch(world, c.heir);
    let s;
    if (heir && heir.alive && heir.institution < 0 && heir.role !== 'ruler' && heir.role !== 'vassal' && ageOf(world, heir) >= 16) {
        s = heir; s.role = INST_ROLE[inst.kind] || s.role;
    } else {
        const culture = inst.culture >= 0 ? inst.culture : c.culture, religion = inst.religion >= 0 ? inst.religion : c.religion;
        s = makeCharacter(world, rng, { culture, religion, role: INST_ROLE[inst.kind] || 'courtier', realm: c.alive ? c.realm : c.realm, location: inst.seat, age: rng.range(28, 55),
            family: inst.kind === 'merchant_house' ? c.family : undefined, wealth: inst.kind === 'merchant_house' ? 0 : undefined });
    }
    inst.leader = s.id; s.institution = inst.id;
    for (const r of world.relations) if (r.a === c.id && (r.type === 'protection' || r.type === 'patron')) { r.a = s.id; r.since = world.turn; }
    logEvent(world, 'leader', `${s.name} now leads ${inst.name}.`, { who: [s.id, c.id], realms: s.realm >= 0 ? [s.realm] : [], provinces: [inst.seat] });
    return s;
}

// ── emergence: new wealth raises new people ──
function emergence(world, rng, ctx) {
    let living = 0; for (const c of world.characters) if (c.alive) living++;
    if (living >= MAX_LIVING || world.institutions.length >= 90) return;
    for (const p of world.provinces) {
        if (p.owner < 0) continue;
        const pops = ctx.popsIn.get(p.id) || [];
        for (const q of pops) {
            if (q.job !== 'artisan' && q.job !== 'merchant') continue;
            const kind = q.job === 'artisan' ? 'guild' : 'merchant_house';
            if (world.institutions.some((i) => i.seat === p.id && i.kind === kind && i.culture === q.culture)) continue;
            let owned = 0;
            for (const b of p.buildings || []) if (b.owner?.kind === 'pop') { const o = pops.find((x) => x.id === b.owner.id); if (o && o.culture === q.culture) owned++; }
            const realm = world.realms[p.owner];
            // the more such bodies a realm already has, the richer a new one's founders must be
            let have = 0; for (const i of world.institutions) if (i.kind === kind && world.provinces[i.seat]?.owner === realm.id) have++;
            if (!(q.wealth >= EMERGE_WEALTH * (1 + have) && q.size >= 2) && owned < 3 + have) continue;
            const role = kind === 'guild' ? 'guildmaster' : 'merchant';
            const take = Math.floor(Math.max(0, q.wealth) * 3 / 10), give = Math.floor(Math.max(0, q.wealth) / 5);
            const c = makeCharacter(world, rng, { culture: q.culture, religion: q.religion, role, realm: realm.id, location: p.id, age: rng.range(25, 45), wealth: take, prestige: 10,
                languages: [world.cultures[realm.culture]?.language ?? 0] });
            q.wealth -= take + give;
            const cname = world.cultures[q.culture]?.name || '';
            const name = kind === 'guild' ? `${cname} ${rng.pick(['Weavers', 'Smiths', 'Masons', 'Dyers', 'Potters'])}' Guild of ${p.name}` : `House of ${c.family}`;
            const inst = { id: newId(world), kind, name, leader: c.id, seat: p.id, culture: q.culture, religion: q.religion, job: q.job, wealth: give, influence: 10 };
            world.institutions.push(inst); c.institution = inst.id;
            logEvent(world, 'emergence', `In ${p.name} the ${cname} ${q.job}s have grown rich enough to found ${inst.name}, led by ${c.name}.`, { who: [c.id], realms: [realm.id], provinces: [p.id] });
            return;   // one a season
        }
    }
}

// ── institutions ──
function institutions(world, ctx) {
    for (const inst of world.institutions) {
        const leader = ch(world, inst.leader);
        const realmId = leader ? leader.realm : -1;
        let members = 0;
        if (inst.kind === 'guild' || inst.kind === 'merchant_house') members = sizeOf(ctx.popsIn.get(inst.seat) || [], (q) => q.job === inst.job && (inst.culture < 0 || q.culture === inst.culture));
        else if (inst.kind === 'clergy') { for (const q of world.pops) if (q.religion === inst.religion && world.provinces[q.province].owner === realmId) members += q.size; members = members / 10; }
        else if (inst.kind === 'community') { for (const q of world.pops) if (q.culture === inst.culture && world.provinces[q.province].owner === realmId) members += q.size; }
        else members = 10;
        let target = Math.sqrt(Math.max(0, inst.wealth || 0)) / 2 + members / 4 + (leader ? leader.prestige / 20 : 0);
        if (inst.kind === 'clergy') target += relTenet(world, inst.religion, 'clergyInfluence') / 2;
        target = clamp(target, 0, 100);
        const before = inst.influence;
        if (inst.influence < target) inst.influence++; else if (inst.influence > target) inst.influence--;
        if (before < 70 && inst.influence >= 70) logEvent(world, 'influence', `${inst.name} has become a power${realmId >= 0 ? ' in ' + realmName(world, realmId) : ''}.`, { who: leader ? [leader.id] : [], realms: realmId >= 0 ? [realmId] : [], provinces: [inst.seat] });
    }
}

// ── faith, tongue and letters ──
function movePart(world, q, size, field, value, ctx) {
    // a part of a pop takes a new religion or culture: join an identical pop if there is one, else split (or convert whole)
    const pops = ctx.popsIn.get(q.province);
    const twin = pops.find((x) => x !== q && x.culture === (field === 'culture' ? value : q.culture) && x.religion === (field === 'religion' ? value : q.religion) && x.job === q.job);
    const whole = size >= q.size;
    const wealth = whole ? q.wealth : Math.floor(q.wealth * size / q.size);
    if (twin) {
        twin.size += size; twin.wealth += wealth;
        if (whole) { world.pops.splice(world.pops.indexOf(q), 1); pops.splice(pops.indexOf(q), 1); }
        else { q.size -= size; q.wealth -= wealth; }
    } else if (whole || world.pops.length >= MAX_POPS - 5) {
        q[field] = value;
    } else {
        const np = { ...q, id: newId(world), size, wealth, [field]: value };
        q.size -= size; q.wealth -= wealth;
        world.pops.splice(world.pops.indexOf(q) + 1, 0, np); pops.push(np);
    }
}

function faithAndTongue(world, rng, ctx) {
    for (const p of world.provinces) {
        if (p.owner < 0 || p.controller !== p.owner) continue;
        const holder = ch(world, p.holder);
        if (!holder || !holder.alive) continue;
        const realmId = p.owner;
        for (const q of (ctx.popsIn.get(p.id) || []).slice()) {
            if (!world.pops.includes(q)) continue;
            if (q.religion !== holder.religion) {
                let rate = 3 + relTenet(world, holder.religion, 'conversion') / 2 + relTenet(world, q.religion, 'conversion') / 4 - (relTenet(world, q.religion, 'conversion') < 0 ? 5 : 0);
                if (world.institutions.some((i) => i.kind === 'community' && i.culture === q.culture && world.provinces[i.seat].owner === realmId)) rate -= 4;
                rate += modSum(world, 'religion', holder.religion, 'conversion');
                if (rate > 0 && rng.chance(rate)) {
                    const n = q.size <= 2 ? q.size : Math.max(1, Math.floor(q.size / 3));
                    const from = world.religions[q.religion]?.name, to = world.religions[holder.religion]?.name;
                    logEvent(world, 'conversion', `In ${p.name}, ${n * 100} ${world.cultures[q.culture]?.name} ${q.job}s left the ${from} faith for the ${to} faith of ${holder.name}.`, { who: [holder.id], realms: [realmId], provinces: [p.id] });
                    movePart(world, q, n, 'religion', holder.religion, ctx);
                    continue;
                }
            }
            if (q.culture !== holder.culture && q.religion === holder.religion) {
                let rate = 3 - (culTenet(world, q.culture, 'unrest') < 0 ? 1 : 0);
                if (world.institutions.some((i) => i.kind === 'community' && i.culture === q.culture && world.provinces[i.seat].owner === realmId)) rate -= 2;
                if (rate > 0 && rng.chance(rate)) {
                    const n = q.size <= 2 ? q.size : Math.max(1, Math.floor(q.size / 4));
                    logEvent(world, 'assimilation', `In ${p.name}, ${n * 100} ${q.job}s of the ${world.cultures[q.culture]?.name} took up the ways and speech of the ${world.cultures[holder.culture]?.name}.`, { who: [holder.id], realms: [realmId], provinces: [p.id] });
                    movePart(world, q, n, 'culture', holder.culture, ctx);
                }
            }
        }
    }
}

const LIT = { farmer: 4, herder: 3, fisher: 4, woodcutter: 3, miner: 4, soldier: 6, artisan: 18, merchant: 35, priest: 55, scholar: 70, noble: 40 };
function literacy(world, ctx) {
    for (const p of world.provinces) {
        let bonus = 0;
        for (const b of p.buildings || []) { if (b.type === 'school') bonus += 5 * (b.level || 1); if (b.type === 'temple') bonus += 2 * (b.level || 1); }
        for (const q of ctx.popsIn.get(p.id) || []) {
            const t = clamp((LIT[q.job] ?? 5) + bonus + relTenet(world, q.religion, 'literacy') / 2 + culTenet(world, q.culture, 'literacy') / 2, 0, 100);
            if (q.literacy < t) q.literacy++; else if (q.literacy > t) q.literacy--;
        }
    }
}

// ── tidy ──
function tidy(world) {
    world.relations = world.relations.filter((r) => {
        const A = ch(world, r.a);
        if (!A || !A.alive) return false;
        if (typeof r.b === 'string') return world.institutions.some((i) => 'i:' + i.id === r.b);
        const B = ch(world, r.b);
        return !!B && B.alive && r.a !== r.b;
    });
    for (const r of world.realms) {
        if (!r.alive) continue;
        const ruler = ch(world, r.ruler);
        if (!ruler || !ruler.alive) {   // should not happen; keep the contract that every living realm has a living ruler
            const rng = rngOf(world).fork('tidy');
            const s = makeCharacter(world, rng, { culture: r.culture, religion: r.religion, role: 'ruler', realm: r.id, location: r.capital, age: 30 });
            for (const p of world.provinces) if (p.owner === r.id && (p.holder === r.ruler || p.holder < 0)) { p.holder = s.id; s.titles.push(p.id); }
            r.ruler = s.id;
            logEvent(world, 'succession', `${s.name} took the rule of ${r.name}.`, { who: [s.id], realms: [r.id] });
        }
    }
}
