// War: armies, levies, movement, battles, sieges and occupation, war score, peace, truces, mercenary contracts.
// warTick(world) runs once a month (sim.js step 5). The helpers below are shared with commands.js and ai.js.
//
// Fields this file keeps beyond ARCHITECTURE.md (all plain JSON):
//   army.home (province it was raised in), army.levy [{pop, province, units}] (pop-size units taken out of pops, given
//   back on disband), army.raised (men when raised), army.progress (movement points toward path[0]), army.siege
//   (months besieging army.siegeProv), army.name.
//   war.battleScore, war.ticking, war.occupation (for the UI: score parts).
//   world.truces [{a, b, until}] (realm ids; no war between a and b until `until`).
//   institution (mercenary_company).men, .employer (realm id or -1), .contractUntil, .pay (coin per month).
//   realm.tributary {to, rate, until}: a tribute imposed by a war (paid here monthly; vassal tribute is economy's).

import { TERRAIN_INFO, CULTURE_TENETS, RELIGION_TENETS } from './defs.js';
import { logEvent, newId, modSum } from './state.js';
import { rngOf } from './rng.js';
import * as politics from './politics.js';

export const WAR = {
    PEACE_SCORE: 60,        // score at which an AI side gives in
    MIN_PEACE_SCORE: 25,    // … falling to this as a war drags on
    TRUCE_MONTHS: 60,
    MAX_WAR_MONTHS: 120,    // exhaustion: a white peace after ten years
    LEVY_SHARE: 15,         // percent of a province's people who can be levied (before compliance, modifiers)
    MEN_PER_UNIT: 100,      // a pop size unit is a hundred people
    RAISE_COST: 2,          // coin per hundred men raised
    UPKEEP: 1,              // coin per hundred levied men per month
    GOAL_WEIGHT: 40,        // score for holding the goal province
    OCCUPATION_WEIGHT: 40,  // score for holding all the rest of the enemy's land
    BATTLE_CAP: 50,
    TICKING_CAP: 25,
};

// ── lookups ──
export function provOf(world, id) {
    if (!Number.isInteger(id) || id < 0) return null;
    const p = world.provinces[id];
    if (p && p.id === id) return p;
    return world.provinces.find((q) => q.id === id) || null;
}
export const realmById = (world, id) => (Number.isInteger(id) && id >= 0 ? world.realms.find((r) => r.id === id) || null : null);
export const charById = (world, id) => (Number.isInteger(id) && id >= 0 ? world.characters.find((c) => c.id === id) || null : null);
export const armyById = (world, id) => (Number.isInteger(id) ? world.armies.find((a) => a.id === id) || null : null);
export const warById = (world, id) => (Number.isInteger(id) ? world.wars.find((w) => w.id === id) || null : null);
export const instById = (world, id) => (Number.isInteger(id) && id >= 0 ? world.institutions.find((i) => i.id === id) || null : null);
/** the living realm this character rules, or null */
export const rulerRealm = (world, charId) => world.realms.find((r) => r.alive && r.ruler === charId) || null;
export const isAI = (world, charId) => !world.players.includes(charId);
export const armiesOf = (world, realmId) => world.armies.filter((a) => a.realm === realmId);
export const armiesIn = (world, provId) => world.armies.filter((a) => a.province === provId);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const label = (world, p) => (p ? p.name || 'province ' + p.id : 'nowhere');
const rname = (world, id) => realmById(world, id)?.name || 'realm ' + id;

// ── sides, alliances, truces ──
export const sideRealms = (war, side) => (side === 'attacker' ? [war.attacker, ...war.attackerAllies] : [war.defender, ...war.defenderAllies]);
export function sideOf(war, realmId) {
    if (war.attacker === realmId || war.attackerAllies.includes(realmId)) return 'attacker';
    if (war.defender === realmId || war.defenderAllies.includes(realmId)) return 'defender';
    return null;
}
export const warsOf = (world, realmId) => world.wars.filter((w) => sideOf(w, realmId));
/** the war in which a and b are on opposite sides (one where they are the leaders first), or null */
export function warBetween(world, a, b) {
    let found = null;
    for (const w of world.wars) {
        const sa = sideOf(w, a), sb = sideOf(w, b);
        if (sa && sb && sa !== sb) {
            if ((w.attacker === a && w.defender === b) || (w.attacker === b && w.defender === a)) return w;
            found = found || w;
        }
    }
    return found;
}
export const isAtWar = (world, a, b) => a >= 0 && b >= 0 && a !== b && !!warBetween(world, a, b);
export function enemiesOf(world, realmId) {
    const s = new Set();
    for (const w of world.wars) {
        const side = sideOf(w, realmId);
        if (side) for (const r of sideRealms(w, side === 'attacker' ? 'defender' : 'attacker')) s.add(r);
    }
    return [...s].sort((x, y) => x - y);
}
/** realms whose rulers have an ally relation with this realm's ruler */
export function alliesOf(world, realmId) {
    const realm = realmById(world, realmId); if (!realm || !realm.alive) return [];
    const out = new Set();
    for (const rel of world.relations) {
        if (rel.type !== 'ally') continue;
        let other = -1;
        if (rel.a === realm.ruler) other = rel.b; else if (rel.b === realm.ruler) other = rel.a; else continue;
        const r = rulerRealm(world, other);
        if (r && r.id !== realmId) out.add(r.id);
    }
    return [...out].sort((x, y) => x - y);
}
export const areAllied = (world, a, b) => alliesOf(world, a).includes(b);
export function hasTruce(world, a, b) {
    for (const t of world.truces || []) if (t.until > world.turn && ((t.a === a && t.b === b) || (t.a === b && t.b === a))) return true;
    return false;
}
/** realms tied by vassalage either way (direct) */
export function vassalTie(world, a, b) {
    const ra = realmById(world, a), rb = realmById(world, b);
    return !!(ra && rb && (ra.overlord === b || rb.overlord === a));
}
/** the realms whose land this realm's armies may stand in: its own, allies', vassal/overlord's, enemies', and no one's (-1) */
export function accessSet(world, realmId) {
    const s = new Set([-1, realmId, ...enemiesOf(world, realmId), ...alliesOf(world, realmId)]);
    const me = realmById(world, realmId);
    if (me && me.overlord >= 0) s.add(me.overlord);
    for (const r of world.realms) if (r.overlord === realmId) s.add(r.id);
    return s;
}
/** may realm's armies stand in this province? own, allied, vassal/overlord, enemy (at war), or nobody's */
export function canEnter(world, realmId, provId, access = null) {
    const p = provOf(world, provId); if (!p) return false;
    const s = access || accessSet(world, realmId);
    return s.has(p.owner) && s.has(p.controller);
}
/**
 * cheapest routes (by terrain movement cost) from a province over land this realm may cross (realmId < 0: any land,
 * as characters travel). → {dist: Map(prov → cost), prev: Map, steps: Map}. Stops at `to` if given.
 */
export function distanceMap(world, from, realmId = -1, maxSteps = Infinity, to = -1) {
    const access = realmId >= 0 ? accessSet(world, realmId) : null;
    const dist = new Map([[from, 0]]), prev = new Map(), steps = new Map([[from, 0]]), done = new Set();
    for (;;) {
        let cur = -1, best = Infinity;
        for (const [id, d] of dist) if (!done.has(id) && (d < best || (d === best && id < cur))) { best = d; cur = id; }
        if (cur < 0 || cur === to) break;
        done.add(cur);
        if (steps.get(cur) >= maxSteps) continue;
        const p = provOf(world, cur);
        const land = p.neighbors || [], sea = p.seaNeighbors || [];
        for (const nb of [...land, ...sea]) {
            if (done.has(nb)) continue;
            const q = provOf(world, nb); if (!q) continue;
            if (access && !(access.has(q.owner) && access.has(q.controller))) continue;
            const d = best + num(TERRAIN_INFO[q.terrain]?.move, 10) + (!land.includes(nb) ? 10 : 0);
            if (!dist.has(nb) || d < dist.get(nb)) { dist.set(nb, d); prev.set(nb, cur); steps.set(nb, steps.get(cur) + 1); }
        }
    }
    return { dist, prev, steps };
}
/** the route from one province to another this realm may take: [] if already there, null if there is none */
export function findPath(world, from, to, realmId = -1, maxSteps = Infinity) {
    if (!provOf(world, from) || !provOf(world, to)) return null;
    if (from === to) return [];
    if (realmId >= 0 && !canEnter(world, realmId, to)) return null;
    const { dist, prev } = distanceMap(world, from, realmId, maxSteps, to);
    if (!dist.has(to)) return null;
    return pathTo(prev, from, to);
}
export function pathTo(prev, from, to) {
    const path = []; let c = to;
    while (c !== from) { if (c === undefined) return null; path.push(c); c = prev.get(c); }
    return path.reverse();
}

// ── levies ──
function tenetSum(world, realm, stat) {
    let s = 0;
    const cul = world.cultures.find((c) => c.id === realm.culture);
    for (const t of cul?.tenets || []) s += num(CULTURE_TENETS[t]?.[stat]);
    const rel = world.religions.find((r) => r.id === realm.religion);
    for (const t of rel?.tenets || []) s += num(RELIGION_TENETS[t]?.[stat]);
    return s;
}
function leviedUnits(world, provId) {
    let n = 0;
    for (const a of world.armies) for (const l of a.levy || []) if (l.province === provId) n += l.units;
    return n;
}
/** men this realm can still levy in a province now (0 if not its own and in its hands) */
export function levyCapacity(world, provId, realmId, popsHere = null) {
    const p = provOf(world, provId); const realm = realmById(world, realmId);
    if (!p || !realm || !realm.alive || p.owner !== realmId || p.controller !== realmId) return 0;
    let cur = 0, spare = 0;
    for (const pop of popsHere || world.pops) if (pop.province === provId) { cur += pop.size; spare += Math.max(0, pop.size - 1); }
    const lev = leviedUnits(world, provId);
    let comp = num(politics.compliance(world, provId), 50); comp = clamp(comp, 0, 100);
    let barracks = 0; for (const b of p.buildings || []) if (b.type === 'barracks') barracks += num(b.level, 1);
    const mod = Math.max(-90, tenetSum(world, realm, 'levy') + modSum(world, 'province', provId, 'levy') + modSum(world, 'realm', realmId, 'levy'));
    const pct = (WAR.LEVY_SHARE + barracks * 5) * comp / 100 * (100 + mod) / 100;
    const cap = Math.floor((cur + lev) * pct / 100) - lev;
    return Math.max(0, Math.min(cap, spare)) * WAR.MEN_PER_UNIT;
}
export const raiseCost = (men) => Math.ceil(men / 100) * WAR.RAISE_COST;
/** take `men` out of a province's pops into a new army (caller has checked capacity and paid). Returns the army. */
export function raiseLevy(world, realmId, provId, men, commander = -1) {
    const units = Math.ceil(men / WAR.MEN_PER_UNIT);
    const pops = world.pops.filter((p) => p.province === provId && p.size > 1).sort((a, b) => b.size - a.size || a.id - b.id);
    const total = pops.reduce((s, p) => s + p.size, 0) || 1;
    const levy = []; let left = units;
    for (const pass of [0, 1]) for (const p of pops) {
        if (left <= 0) break;
        const want = pass === 0 ? Math.ceil(units * p.size / total) : left;
        const take = Math.min(p.size - 1, want, left);
        if (take <= 0) continue;
        p.size -= take; left -= take;
        const rec = levy.find((l) => l.pop === p.id);
        if (rec) rec.units += take; else levy.push({ pop: p.id, province: provId, units: take });
    }
    const size = (units - left) * WAR.MEN_PER_UNIT;
    const p = provOf(world, provId);
    const army = { id: newId(world), realm: realmId, commander, province: provId, size, morale: 70, path: [], mercenary: false, company: -1,
        home: provId, levy, raised: size, progress: 0, siege: 0, siegeProv: -1, name: 'Levy of ' + label(world, p) };
    world.armies.push(army);
    return army;
}
function returnLevy(world, army) {
    const raised = Math.max(1, num(army.raised, army.size));
    const recs = army.levy || [];
    const units = recs.reduce((s, l) => s + l.units, 0);
    let back = Math.floor(units * Math.min(army.size, raised) / raised);   // the survivors, shared out in proportion
    const shares = recs.map((l) => Math.floor(l.units * Math.min(army.size, raised) / raised));
    back -= shares.reduce((s, x) => s + x, 0);
    for (let i = 0; back > 0 && recs.length; i = (i + 1) % recs.length) { if (shares[i] < recs[i].units) { shares[i]++; back--; } }
    recs.forEach((l, i) => {
        if (shares[i] <= 0) return;
        let pop = world.pops.find((p) => p.id === l.pop);
        if (!pop) pop = world.pops.find((p) => p.province === l.province);
        if (pop) pop.size += shares[i];
    });
    army.levy = [];
}
/** send an army home: levies go back to their pops, a company's contract ends */
export function disbandArmy(world, army, why = 'disbanded') {
    returnLevy(world, army);
    if (army.company >= 0) endContract(world, instById(world, army.company), army, why);
    world.armies = world.armies.filter((a) => a !== army);
}
function destroyArmy(world, army) {
    // a routed army scatters: its surviving levies straggle home (the fallen are already gone from army.size)
    if (army.size > 0 && army.levy && army.levy.length) returnLevy(world, army);
    army.levy = [];
    if (army.company >= 0) { const inst = instById(world, army.company); if (inst) inst.men = 0; endContract(world, inst, army, 'destroyed'); }
    world.armies = world.armies.filter((a) => a !== army);
}

// ── mercenaries ──
export const fairPay = (men) => Math.max(1, Math.ceil(num(men) / 100) * 4);
export function companyMen(inst) { return inst ? Math.max(0, Math.floor(num(inst.men, 300 + num(inst.influence) * 10))) : 0; }
export const isEmployed = (inst) => !!inst && Number.isInteger(inst.employer) && inst.employer >= 0;
/** a company enters a realm's service: an army appears at the realm's capital */
export function hireCompany(world, inst, realm, months, pay) {
    const men = companyMen(inst);
    inst.men = men; inst.employer = realm.id; inst.contractUntil = world.turn + months; inst.pay = pay;
    const at = provOf(world, realm.capital) ? realm.capital : world.provinces.find((p) => p.owner === realm.id)?.id;
    const army = { id: newId(world), realm: realm.id, commander: inst.leader, province: at, size: men, morale: 85, path: [], mercenary: true, company: inst.id,
        home: at, levy: [], raised: men, progress: 0, siege: 0, siegeProv: -1, name: inst.name };
    world.armies.push(army);
    return army;
}
function endContract(world, inst, army, why) {
    if (!inst) return;
    if (army && why !== 'destroyed') inst.men = Math.max(0, army.size);
    const employer = inst.employer;
    inst.employer = -1; inst.contractUntil = null; inst.pay = 0;
    if (army && world.armies.includes(army) && why !== 'disbanded' && why !== 'destroyed') world.armies = world.armies.filter((a) => a !== army);
    if (employer >= 0) logEvent(world, 'mercenary', `${inst.name} leave the service of ${rname(world, employer)} (${why}).`, { who: [inst.leader], realms: [employer], data: { inst: inst.id, why } });
}

// ── battle ──
/** the fighting strength of one army in a province (before the dice) */
export function armyStrength(world, army, prov, defending) {
    const realm = realmById(world, army.realm) || { culture: -1, religion: -1 };
    const cmd = charById(world, army.commander);
    const martial = cmd && cmd.alive ? clamp(num(cmd.skills?.martial), 0, 30) : 0;
    const tl = TERRAIN_INFO[prov?.terrain]?.label;
    let pct = 0;
    const cul = world.cultures.find((c) => c.id === realm.culture);
    for (const t of cul?.tenets || []) { const d = CULTURE_TENETS[t]; if (!d) continue; pct += num(defending ? d.defence : d.attack) + num(d.terrain?.[tl]); }
    const rel = world.religions.find((r) => r.id === realm.religion);
    for (const t of rel?.tenets || []) { const d = RELIGION_TENETS[t]; if (d && !defending) pct += num(d.attack); }
    pct += modSum(world, 'realm', army.realm, defending ? 'defence' : 'attack');
    if (defending && prov) pct += num(TERRAIN_INFO[prov.terrain]?.defence) + (prov.controller === army.realm || prov.owner === army.realm ? num(prov.fort) * 15 : 0);
    pct = Math.max(-80, pct);
    const morale = clamp(num(army.morale) + modSum(world, 'realm', army.realm, 'morale'), 1, 100);
    return army.size * morale / 100 * (1 + martial / 40) * (1 + pct / 100);
}
const hostile = (world, a, b) => isAtWar(world, a.realm, b.realm);
/**
 * fight one battle in a province between two groups of armies (`defenders` hold the ground). Mutates sizes and morale,
 * retreats or destroys the losers' armies, logs it. Returns {winner: 'attackers'|'defenders', ...}.
 */
export function resolveBattle(world, prov, attackers, defenders, rng = rngOf(world)) {
    const sA = attackers.reduce((s, a) => s + armyStrength(world, a, prov, false), 0) * rng.range(80, 120) / 100;
    const sD = defenders.reduce((s, a) => s + armyStrength(world, a, prov, true), 0) * rng.range(80, 120) / 100;
    const attackersWin = sA > sD;
    const win = attackersWin ? attackers : defenders, lose = attackersWin ? defenders : attackers;
    const ratio = Math.max(sA, sD) / Math.max(1, Math.min(sA, sD));
    const loseFrac = Math.min(0.5, 0.08 + 0.07 * ratio), winFrac = Math.max(0.02, 0.1 / ratio);
    let winLoss = 0, loseLoss = 0;
    for (const a of win) { const l = Math.floor(a.size * winFrac); a.size -= l; winLoss += l; a.morale = clamp(num(a.morale) - 10, 0, 100); }
    for (const a of lose) { const l = Math.floor(a.size * loseFrac); a.size -= l; loseLoss += l; a.morale = clamp(num(a.morale) - 35, 0, 100); }
    const wRealm = win[0].realm, lRealm = lose[0].realm;
    const routed = [];
    for (const a of lose) {
        if (a.size < 100 || ratio >= 4 || a.morale <= 0) { destroyArmy(world, a); routed.push(a.id); continue; }
        if (!retreat(world, a)) { destroyArmy(world, a); routed.push(a.id); }
    }
    for (const a of win) if (a.size <= 0) destroyArmy(world, a);
    // war score: every war in which the two sides face each other
    const swing = 3 + Math.min(12, Math.floor(loseLoss / 250));
    for (const w of world.wars) {
        const sw = sideOf(w, wRealm), sl = sideOf(w, lRealm);
        if (!sw || !sl || sw === sl) continue;
        w.battleScore = clamp(num(w.battleScore) + (sw === 'attacker' ? swing : -swing), -WAR.BATTLE_CAP, WAR.BATTLE_CAP);
    }
    const ev = logEvent(world, 'battle', `Battle of ${label(world, prov)}: ${rname(world, wRealm)} defeat ${rname(world, lRealm)} (${winLoss} and ${loseLoss} men lost${routed.length ? '; ' + routed.length + ' army destroyed' : ''}).`,
        { realms: [wRealm, lRealm], provinces: [prov.id], who: [...win, ...lose].map((a) => a.commander).filter((c) => c >= 0), data: { winner: wRealm, loser: lRealm, winLoss, loseLoss, ratio: Math.round(ratio * 100) / 100, destroyed: routed } });
    return { winner: attackersWin ? 'attackers' : 'defenders', strengthA: sA, strengthD: sD, winLoss, loseLoss, event: ev };
}
/** move a beaten army one step toward home into a province with no enemy army; false if there is none */
function retreat(world, army) {
    const p = provOf(world, army.province);
    const home = provOf(world, army.home) && canEnter(world, army.realm, army.home) ? army.home : realmById(world, army.realm)?.capital;
    let best = null, bestD = Infinity;
    for (const nb of [...(p?.neighbors || []), ...(p?.seaNeighbors || [])]) {
        if (!canEnter(world, army.realm, nb)) continue;
        if (world.armies.some((o) => o.province === nb && hostile(world, o, army))) continue;
        const q = provOf(world, nb);
        const friendly = q.controller === army.realm || areAllied(world, army.realm, q.controller) ? 0 : 1000;
        const path = home != null ? findPath(world, nb, home, army.realm) : null;
        const d = friendly + (path ? path.length : 500);
        if (d < bestD || (d === bestD && nb < best)) { bestD = d; best = nb; }
    }
    if (best == null) return false;
    army.province = best; army.progress = 0; army.siege = 0;
    army.path = home != null ? findPath(world, best, home, army.realm) || [] : [];
    return true;
}

// ── declaring and ending wars ──
/** start a war, calling in allies, overlords and vassals. Returns the war. */
export function declareWar(world, attacker, defender, goal) {
    const war = { id: newId(world), attacker, defender, attackerAllies: [], defenderAllies: [], goal, score: 0, start: world.turn, battleScore: 0, ticking: 0, occupation: 0 };
    const A = realmById(world, attacker), D = realmById(world, defender);
    const defSide = new Set([defender]);
    const dCand = [...alliesOf(world, defender), ...(D.overlord >= 0 ? [D.overlord] : []), ...world.realms.filter((r) => r.alive && r.overlord === defender).map((r) => r.id)];
    for (const r of dCand) if (r !== attacker && !defSide.has(r) && realmById(world, r)?.alive && !vassalTie(world, r, attacker) && !(areAllied(world, r, attacker) && r !== D.overlord)) { defSide.add(r); war.defenderAllies.push(r); }
    const aCand = [...alliesOf(world, attacker), ...world.realms.filter((r) => r.alive && r.overlord === attacker).map((r) => r.id)];
    const atkSide = new Set([attacker]);
    for (const r of aCand) if (!defSide.has(r) && !atkSide.has(r) && realmById(world, r)?.alive && !areAllied(world, r, defender)) { atkSide.add(r); war.attackerAllies.push(r); }
    world.wars.push(war);
    const goalText = goal.type === 'conquer' ? `to take ${label(world, provOf(world, goal.province))}` : goal.type === 'vassalize' ? 'to make it a vassal' : 'to exact tribute';
    logEvent(world, 'war', `${A.name} declares war on ${D.name}, ${goalText}.`, { who: [A.ruler, D.ruler], realms: [attacker, defender], provinces: goal.province != null ? [goal.province] : [], data: { war: war.id, goal } });
    for (const r of [...war.attackerAllies, ...war.defenderAllies]) {
        logEvent(world, 'call_to_arms', `${rname(world, r)} joins the war on the side of ${rname(world, war.attackerAllies.includes(r) ? attacker : defender)}.`, { realms: [r], data: { war: war.id } });
    }
    return war;
}
/** hand a province to another realm (its ruler becomes holder) */
export function transferProvince(world, p, toRealmId) {
    const from = p.owner; const to = realmById(world, toRealmId);
    const old = charById(world, p.holder);
    if (old) { old.titles = (old.titles || []).filter((t) => t !== p.id); if (!old.titles.length && old.role === 'vassal') old.role = 'courtier'; }
    p.owner = toRealmId; p.controller = toRealmId; p.holder = to ? to.ruler : -1; p.taxCollector = null;
    const ruler = charById(world, p.holder); if (ruler && !ruler.titles.includes(p.id)) ruler.titles.push(p.id);
    for (const b of p.buildings || []) if (b.owner?.kind === 'realm' && b.owner.id === from) b.owner = { kind: 'realm', id: toRealmId };
    const fromRealm = realmById(world, from);
    if (fromRealm && fromRealm.alive) {
        const left = world.provinces.filter((q) => q.owner === from);
        if (!left.length) realmFalls(world, fromRealm);
        else if (fromRealm.capital === p.id) {
            fromRealm.capital = left.slice().sort((a, b) => (b.urban || 0) - (a.urban || 0) || a.id - b.id)[0].id;
            logEvent(world, 'capital', `${fromRealm.name} moves its capital to ${label(world, provOf(world, fromRealm.capital))}.`, { realms: [from], provinces: [fromRealm.capital] });
        }
    }
}
/** a realm with no land left is gone */
export function realmFalls(world, realm) {
    realm.alive = false;
    for (const a of armiesOf(world, realm.id)) destroyArmy(world, a);
    for (const w of world.wars.slice()) {
        if (w.attacker === realm.id || w.defender === realm.id) endWar(world, w, w.attacker === realm.id ? 'defender' : 'attacker', 'one side has fallen', false);
        else { w.attackerAllies = w.attackerAllies.filter((r) => r !== realm.id); w.defenderAllies = w.defenderAllies.filter((r) => r !== realm.id); }
    }
    for (const r of world.realms) if (r.overlord === realm.id) { r.overlord = -1; r.tribute = 0; }
    for (const r of world.realms) if (r.tributary?.to === realm.id) delete r.tributary;
    const ruler = charById(world, realm.ruler);
    if (ruler) { ruler.titles = []; if (ruler.role === 'ruler') ruler.role = 'adventurer'; }
    world.proposals = world.proposals.filter((p) => p.from !== realm.ruler && p.to !== realm.ruler);
    logEvent(world, 'realm_fallen', `${realm.name} is no more.`, { realms: [realm.id], who: ruler ? [ruler.id] : [] });
}
function transfer(world, fromRealm, toRealm, amount) {
    const a = Math.max(0, Math.min(Math.floor(num(fromRealm.treasury)), Math.floor(amount)));
    fromRealm.treasury = num(fromRealm.treasury) - a; toRealm.treasury = num(toRealm.treasury) + a;
    return a;
}
/** end a war. outcome: 'attacker' (its goal is enacted), 'defender' (reparations), 'white'. */
export function enactPeace(world, war, outcome, how = 'peace is made') { return endWar(world, war, outcome, how, true); }
function endWar(world, war, outcome, how, truce) {
    if (!world.wars.includes(war)) return null;
    const A = realmById(world, war.attacker), D = realmById(world, war.defender);
    world.wars = world.wars.filter((w) => w !== war);
    world.proposals = world.proposals.filter((p) => !(p.kind === 'peace' && p.terms?.war === war.id));
    let terms = 'a white peace';
    const prestige = (realm, d) => { const c = charById(world, realm?.ruler); if (c) c.prestige = num(c.prestige) + d; };
    if (outcome === 'attacker' && A?.alive && D) {
        const g = war.goal || {};
        const p = g.type === 'conquer' ? provOf(world, g.province) : null;
        if (g.type === 'conquer' && p && p.owner === D.id) { terms = `${D.name} cedes ${label(world, p)}`; transferProvince(world, p, A.id); }
        else if (g.type === 'vassalize' && D.alive && A.overlord !== D.id) { D.overlord = A.id; D.tribute = Math.max(num(D.tribute), 10); terms = `${D.name} becomes a vassal of ${A.name}`; }
        else if (D.alive) {
            const paid = transfer(world, D, A, num(D.treasury) / 4);
            if (g.type === 'tribute') D.tributary = { to: A.id, rate: 20, until: world.turn + WAR.TRUCE_MONTHS };
            terms = g.type === 'tribute' ? `${D.name} pays ${paid} now and a fifth of its income for five years` : `${D.name} pays ${paid} in reparations`;
        }
        prestige(A, 15); prestige(D, -10);
    } else if (outcome === 'defender' && A && D?.alive) {
        const paid = A.alive ? transfer(world, A, D, num(A.treasury) / 3) : 0;
        terms = `${A.name} gives up and pays ${paid} in reparations`;
        prestige(D, 10); prestige(A, -10);
    }
    // occupied land goes back to its owners where no war remains between them
    for (const p of world.provinces) {
        if (p.controller !== p.owner && !isAtWar(world, p.controller, p.owner)) p.controller = p.owner;
    }
    for (const a of world.armies) {
        if (a.siegeProv >= 0 && !isAtWar(world, a.realm, provOf(world, a.siegeProv)?.controller ?? -1)) { a.siege = 0; a.siegeProv = -1; }
        if (!canEnter(world, a.realm, a.province)) {
            // an army left in land it may no longer stand in marches home (at once: the peace grants it passage)
            const home = provOf(world, a.home) && canEnter(world, a.realm, a.home) ? a.home : realmById(world, a.realm)?.capital;
            if (provOf(world, home)) { a.province = home; a.path = []; a.progress = 0; }
        } else if ((a.path || []).some((x) => !canEnter(world, a.realm, x))) { a.path = []; a.progress = 0; }
    }
    if (truce && A && D) { (world.truces ||= []).push({ a: A.id, b: D.id, until: world.turn + WAR.TRUCE_MONTHS }); }
    logEvent(world, 'peace', `The war of ${A?.name} against ${D?.name} ends: ${terms} (${how}).`, { realms: [war.attacker, war.defender], who: [A?.ruler, D?.ruler].filter((x) => x >= 0), data: { war: war.id, outcome, score: war.score, months: world.turn - war.start } });
    return terms;
}

// ── score ──
export function peaceThreshold(world, war) {
    const months = world.turn - war.start;
    return Math.max(WAR.MIN_PEACE_SCORE, WAR.PEACE_SCORE - Math.max(0, months - 36));
}
function occupationScore(world, war, ownerRealm, bySide, goalProv) {
    let total = 0, held = 0, goal = 0;
    const enemies = sideRealms(war, bySide);
    for (const p of world.provinces) {
        if (p.owner !== ownerRealm) continue;
        const hold = enemies.includes(p.controller);
        if (goalProv != null && p.id === goalProv) { if (hold) goal = WAR.GOAL_WEIGHT; continue; }
        const w = p.id === realmById(world, ownerRealm)?.capital ? 3 : 1;
        total += w; if (hold) held += w;
    }
    return goal + (total ? Math.round(WAR.OCCUPATION_WEIGHT * held / total) : 0);
}
export function updateScore(world, war) {
    const goalProv = war.goal?.type === 'conquer' ? war.goal.province : null;
    const occA = occupationScore(world, war, war.defender, 'attacker', goalProv);
    const occD = occupationScore(world, war, war.attacker, 'defender', null);
    if (goalProv != null && sideRealms(war, 'attacker').includes(provOf(world, goalProv)?.controller)) war.ticking = Math.min(WAR.TICKING_CAP, num(war.ticking) + 1);
    else if (num(war.ticking) > 0) war.ticking = num(war.ticking) - 1;
    war.occupation = occA - occD;
    war.score = clamp(Math.round(num(war.battleScore) + occA - occD + num(war.ticking)), -100, 100);
    return war.score;
}

// ── the month ──
/** contracts, tribute, expiring proposals and tax farms, upkeep. Part of warTick. */
export function upkeepTick(world) {
    world.truces = (world.truces || []).filter((t) => t.until > world.turn);
    world.proposals = world.proposals.filter((p) => p.expires > world.turn && charById(world, p.from)?.alive && charById(world, p.to)?.alive);
    for (const p of world.provinces) {
        const tc = p.taxCollector;
        if (tc && tc.until != null && tc.until <= world.turn) {
            p.taxCollector = null;
            logEvent(world, 'tax_farm', `The tax farm of ${label(world, p)} ends; its taxes go to its realm again.`, { provinces: [p.id], realms: [p.owner] });
        }
    }
    for (const r of world.realms) {
        const t = r.tributary;
        if (!t) continue;
        const to = realmById(world, t.to);
        if (!r.alive || !to || !to.alive || t.until <= world.turn) { delete r.tributary; continue; }
        const base = num(r.income) > 0 ? num(r.income) : num(r.treasury) / 10;
        transfer(world, r, to, base * t.rate / 100);
    }
    for (const inst of world.institutions.slice().sort((a, b) => a.id - b.id)) {
        if (inst.kind !== 'mercenary_company' || !isEmployed(inst)) continue;
        const army = world.armies.find((a) => a.company === inst.id);
        const employer = realmById(world, inst.employer);
        if (!army || !employer || !employer.alive) { endContract(world, inst, army, 'their employer is gone'); continue; }
        if (num(inst.contractUntil) <= world.turn) { endContract(world, inst, army, 'their contract is over'); continue; }
        const pay = Math.max(0, Math.floor(num(inst.pay)));
        if (num(employer.treasury) < pay) { endContract(world, inst, army, 'unpaid'); continue; }
        employer.treasury -= pay; inst.wealth = num(inst.wealth) + pay;
    }
    for (const r of world.realms) {
        if (!r.alive) continue;
        let men = 0; for (const a of world.armies) if (a.realm === r.id && !a.mercenary) men += a.size;
        if (!men) continue;
        const cost = Math.ceil(men / 100) * WAR.UPKEEP;
        if (num(r.treasury) >= cost) r.treasury = num(r.treasury) - cost;
        else { r.treasury = Math.min(num(r.treasury), 0); for (const a of world.armies) if (a.realm === r.id && !a.mercenary) a.morale = clamp(num(a.morale) - 5, 0, 100); }
    }
}

export function warTick(world) {
    world.truces ||= [];
    upkeepTick(world);
    const rng = rngOf(world);
    // dead realms: their armies go, their wars end
    for (const r of world.realms) if (!r.alive && world.armies.some((a) => a.realm === r.id)) for (const a of armiesOf(world, r.id)) destroyArmy(world, a);
    for (const w of world.wars.slice()) {
        const A = realmById(world, w.attacker), D = realmById(world, w.defender);
        if (!A?.alive || !D?.alive) { endWar(world, w, A?.alive ? 'attacker' : D?.alive ? 'defender' : 'white', 'one side has fallen', false); continue; }
        w.attackerAllies = w.attackerAllies.filter((r) => realmById(world, r)?.alive);
        w.defenderAllies = w.defenderAllies.filter((r) => realmById(world, r)?.alive);
    }
    // 1. movement
    for (const a of world.armies.slice().sort((x, y) => x.id - y.id)) {
        if (!a.path || !a.path.length) { a.progress = 0; continue; }
        const next = a.path[0];
        const q = provOf(world, next);
        if (!q || !canEnter(world, a.realm, next)) { a.path = []; a.progress = 0; continue; }
        a.progress = num(a.progress) + 10;
        const cost = num(TERRAIN_INFO[q.terrain]?.move, 10);
        if (a.progress >= cost) { a.progress -= cost; a.province = next; a.path.shift(); a.siege = 0; a.siegeProv = -1; if (!a.path.length) a.progress = 0; }
    }
    // 2. battles
    const fought = new Set();
    const provIds = [...new Set(world.armies.map((a) => a.province))].sort((x, y) => x - y);
    for (const pid of provIds) {
        const prov = provOf(world, pid);
        for (let round = 0; round < 3; round++) {
            const here = world.armies.filter((a) => a.province === pid).sort((x, y) => x.id - y.id);
            let x = null, y = null;
            outer: for (const a of here) for (const b of here) if (a.id < b.id && hostile(world, a, b)) { x = a; y = b; break outer; }
            if (!x) break;
            const sideX = here.filter((a) => !hostile(world, a, x) && hostile(world, a, y));
            const sideY = here.filter((a) => !hostile(world, a, y) && hostile(world, a, x));
            const holds = (side) => side.some((a) => a.realm === prov.controller || (!isAtWar(world, a.realm, prov.controller) && areAllied(world, a.realm, prov.controller)));
            const [atk, def] = holds(sideX) && !holds(sideY) ? [sideY, sideX] : [sideX, sideY];
            resolveBattle(world, prov, atk, def, rng);
            for (const a of [...atk, ...def]) fought.add(a.id);
        }
    }
    // 3. sieges and occupation
    const byProv = new Map();
    for (const a of world.armies) { if (!byProv.has(a.province)) byProv.set(a.province, []); byProv.get(a.province).push(a); }
    for (const pid of [...byProv.keys()].sort((x, y) => x - y)) {
        const prov = provOf(world, pid); const here = byProv.get(pid);
        const besiegers = here.filter((a) => (!a.path || !a.path.length) && isAtWar(world, a.realm, prov.controller) && !here.some((o) => hostile(world, o, a)))
            .sort((x, y) => y.size - x.size || x.id - y.id);
        for (const a of here) if (!besiegers.includes(a)) { if (a.siegeProv === pid) { a.siege = 0; a.siegeProv = -1; } }
        if (!besiegers.length) continue;
        const lead = besiegers[0];
        for (const a of besiegers.slice(1)) { a.siege = 0; a.siegeProv = -1; }
        const men = besiegers.reduce((s, a) => s + a.size, 0);
        const garrison = Math.max(0, num(prov.garrison)) + num(prov.fort) * 300;
        if (lead.siegeProv !== pid) { lead.siegeProv = pid; lead.siege = 0; }
        lead.siege += men >= 3 * Math.max(100, garrison) ? 2 : 1;
        const liberating = prov.owner === lead.realm || areAllied(world, lead.realm, prov.owner);
        const need = liberating ? 1 : 1 + num(prov.fort) * 3 + Math.floor(Math.max(0, num(prov.garrison)) / 300) + (realmById(world, prov.owner)?.capital === pid ? 1 : 0);
        if (lead.siege >= need) {
            const was = prov.controller;
            prov.controller = liberating ? prov.owner : lead.realm;
            lead.siege = 0; lead.siegeProv = -1;
            logEvent(world, liberating ? 'liberation' : 'occupation', liberating ? `${rname(world, lead.realm)} retakes ${label(world, prov)}.` : `${rname(world, lead.realm)} occupies ${label(world, prov)}, taking it from ${rname(world, was)}.`,
                { realms: [lead.realm, was], provinces: [pid], who: lead.commander >= 0 ? [lead.commander] : [] });
        }
    }
    // 4. devastation and morale
    const hostileHere = new Set();
    for (const a of world.armies) {
        const prov = provOf(world, a.province);
        if (!prov) continue;
        if (isAtWar(world, a.realm, prov.owner)) { hostileHere.add(prov.id); prov.devastation = clamp(num(prov.devastation) + (a.siegeProv === prov.id ? 5 : 3), 0, 100); }
        if (!fought.has(a.id)) {
            const home = prov.controller === a.realm || areAllied(world, a.realm, prov.controller);
            a.morale = clamp(num(a.morale) + (home ? 10 : 5), 0, clamp(100 + modSum(world, 'realm', a.realm, 'morale'), 10, 100));
        }
    }
    if (world.turn % 2 === 0) for (const p of world.provinces) if (num(p.devastation) > 0 && !hostileHere.has(p.id)) p.devastation = num(p.devastation) - 1;
    // 5. score and peace
    for (const w of world.wars.slice()) {
        updateScore(world, w);
        const A = realmById(world, w.attacker), D = realmById(world, w.defender);
        const T = peaceThreshold(world, w);
        const months = world.turn - w.start;
        if (w.score >= T && isAI(world, D.ruler)) enactPeace(world, w, 'attacker', `${D.name} accepts the demands`);
        else if (w.score <= -T && isAI(world, A.ruler)) enactPeace(world, w, 'defender', `${A.name} gives up`);
        else if (months >= WAR.MAX_WAR_MONTHS) enactPeace(world, w, 'white', 'both sides are exhausted');
    }
}

/** a rough measure of a realm's military might (used when politics.realmPower is not there) */
export function militaryPower(world, realmId) {
    const realm = realmById(world, realmId); if (!realm || !realm.alive) return 0;
    let men = 0;
    for (const a of world.armies) if (a.realm === realmId) men += a.size * clamp(num(a.morale), 10, 100) / 100;
    for (const p of world.provinces) if (p.owner === realmId) men += levyCapacity(world, p.id, realmId);
    return Math.round(men + num(realm.treasury) / 5);
}
