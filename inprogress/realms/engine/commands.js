// The command set: everything any character (human, AI, later an LLM) can do. Self-describing (listCommands), strictly
// validated (validateCommand), and never throws (applyCommand). A command is { type, actor: charId, args: {...} }.
//
// Argument types (COMMANDS[type].args[name].type):
//   int {min, max}            a whole number
//   string {max}              text (checked against the house rule on the Name)
//   enum {options}            one of the listed strings
//   building                  a BUILDINGS key
//   province|realm|char|army|war|proposal|institution   an id that exists (realms and characters: alive)
//   entity {kindArg}          an id whose kind ('char'|'realm'|'institution') is the value of the argument kindArg
// `optional: true` with `default` marks an argument that may be left out.
//
// Proposals (world.proposals) are how one character asks another: { id, kind, from, to, terms, turn, expires }.
// Kinds: alliance, vassalage, peace, loan, service, tax_farm, petition. The target answers with accept_proposal or
// reject_proposal (the AI does so in aiTick for the characters it runs). They lapse after PROPOSAL_MONTHS (war.js).

import { BUILDINGS, BUILDING_TYPES, RESOURCE, TERRAIN_INFO, JOBS } from './defs.js';
import { logEvent, newId, addModifier, nameIsAllowed } from './state.js';
import { rngOf } from './rng.js';
import * as war from './war.js';
import * as politics from './politics.js';
import { spendOnConstruction } from './economy.js';

const { provOf, realmById, charById, armyById, warById, instById, rulerRealm } = war;
export const PROPOSAL_MONTHS = 3;
const MAX_COIN = 10000000;
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const pname = (p) => (p ? p.name || 'province ' + p.id : '?');
const cname = (c) => (c ? c.name : '?');

// ── shared helpers (exported for ai.js and the UI) ──
export const heldProvinces = (world, charId) => world.provinces.filter((p) => p.holder === charId);
export const isLandless = (world, charId) => !rulerRealm(world, charId) && !world.provinces.some((p) => p.holder === charId);
export function ledInstitution(world, char) { const i = instById(world, char?.institution); return i && i.leader === char.id ? i : null; }
/** may this character give orders to this army? its realm's ruler, or its commander */
export function canCommand(world, actor, army) {
    if (!army) return false;
    const r = rulerRealm(world, actor.id);
    return (r && army.realm === r.id) || army.commander === actor.id;
}
/** can a building of this type stand in this province (terrain, resource, coast, town)? null or a reason */
export function placeReason(p, type) {
    const d = BUILDINGS[type];
    const tl = TERRAIN_INFO[p.terrain]?.label;
    if (d.terrain && !d.terrain.includes(tl)) return `a ${type} needs ${d.terrain.join(' or ')} (this is ${tl})`;
    if (d.resource && !(p.resources || []).includes(RESOURCE[d.resource.toUpperCase()])) return `a ${type} needs ${d.resource} here`;
    if (d.coastal && !p.coastal) return `a ${type} needs a coast`;
    if (d.urban && !(num(p.urban) >= 1)) return `a ${type} needs a town`;
    return null;
}
const sameOwner = (a, b) => a && b && a.kind === b.kind && a.id === b.id;
export const buildCost = (type, level) => BUILDINGS[type].cost * level;
export const fortCost = (fort) => 150 * (fort + 1);
/** the next level a builder would put up (1 for new), or 6 if maxed */
export function nextLevel(p, type, owner) { const b = (p.buildings || []).find((x) => x.type === type && sameOwner(x.owner, owner)); return b ? b.level + 1 : 1; }
/** relation helper: change (or create) a's relation of this type toward b */
export function touchRelation(world, a, b, type, delta, extra) {
    let rel = world.relations.find((r) => r.a === a && r.b === b && r.type === type);
    if (!rel) { rel = { a, b, type, value: 0, since: world.turn }; world.relations.push(rel); }
    rel.value = clamp(Math.round(num(rel.value) + delta), -100, 100);
    rel.touched = world.turn;
    if (extra) Object.assign(rel, extra);
    return rel;
}
export const opinionOf = (world, a, b) => num(politics.opinion(world, a, b));
const near = (world, from, to, steps) => { const path = war.findPath(world, from, to, -1, steps); return !!path && path.length <= steps; };
function pendingBetween(world, kind, from, to, pred = () => true) { return world.proposals.some((p) => p.kind === kind && p.from === from && p.to === to && pred(p)); }
function propose(world, kind, from, to, terms, text) {
    const p = { id: newId(world), kind, from, to, terms, turn: world.turn, expires: world.turn + PROPOSAL_MONTHS };
    world.proposals.push(p);
    const ev = logEvent(world, 'proposal', text, { who: [from, to], data: { proposal: p.id, kind, terms } });
    return [ev];
}
/** the coin a payer has: {kind:'treasury'|'purse'|'institution'} */
function funds(world, actor, source) {
    if (source === 'treasury') return num(rulerRealm(world, actor.id)?.treasury);
    if (source === 'institution') return num(ledInstitution(world, actor)?.wealth);
    return num(actor.wealth);
}
function pay(world, actor, source, amount) {
    if (source === 'treasury') { const r = rulerRealm(world, actor.id); r.treasury = num(r.treasury) - amount; }
    else if (source === 'institution') { const i = ledInstitution(world, actor); i.wealth = num(i.wealth) - amount; }
    else actor.wealth = num(actor.wealth) - amount;
}
/** who answers for an entity: a character, a realm's ruler, an institution's leader */
function voiceOf(world, kind, id) {
    if (kind === 'char') return charById(world, id);
    if (kind === 'realm') return charById(world, realmById(world, id)?.ruler);
    if (kind === 'institution') return charById(world, instById(world, id)?.leader);
    return null;
}
/** who would pay for building in this province: {source, owner} or a reason string */
function builder(world, actor, p) {
    const realm = rulerRealm(world, actor.id);
    if (realm && p.owner === realm.id) return { source: 'treasury', owner: { kind: 'realm', id: realm.id } };
    if (p.holder === actor.id) return { source: 'purse', owner: { kind: 'char', id: actor.id } };
    return 'this is not your land';
}
function levyFor(world, actor, p) {
    const realm = rulerRealm(world, actor.id);
    if (realm && p.owner === realm.id) return { realm: realm.id, source: 'treasury' };
    if (p.holder === actor.id && realmById(world, p.owner)?.alive) return { realm: p.owner, source: 'purse' };
    return null;
}
function overlordChain(world, realmId) { const out = []; let r = realmById(world, realmId); while (r && r.overlord >= 0 && out.length < 50) { out.push(r.overlord); r = realmById(world, r.overlord); } return out; }

// ── proposals: what accepting does ──
export const PROPOSALS = {
    alliance: {
        check(world, p) {
            const a = rulerRealm(world, p.from), b = rulerRealm(world, p.to);
            if (!a || !b) return 'one of them no longer rules';
            if (war.areAllied(world, a.id, b.id)) return 'already allied';
            if (war.isAtWar(world, a.id, b.id)) return 'they are at war';
            return null;
        },
        accept(world, p) {
            touchRelation(world, p.from, p.to, 'ally', 25); touchRelation(world, p.to, p.from, 'ally', 25);
            const a = rulerRealm(world, p.from), b = rulerRealm(world, p.to);
            return [logEvent(world, 'alliance', `${a.name} and ${b.name} are now allies.`, { who: [p.from, p.to], realms: [a.id, b.id] })];
        },
    },
    vassalage: {
        check(world, p) {
            const v = realmById(world, p.terms?.vassal), o = realmById(world, p.terms?.overlord);
            if (!v?.alive || !o?.alive) return 'a realm is gone';
            if (![v.ruler, o.ruler].includes(p.from) || ![v.ruler, o.ruler].includes(p.to)) return 'the rulers have changed';
            if (v.overlord >= 0) return `${v.name} already has an overlord`;
            if (overlordChain(world, o.id).includes(v.id)) return `${o.name} is itself under ${v.name}`;
            if (war.isAtWar(world, v.id, o.id)) return 'they are at war';
            return null;
        },
        accept(world, p) {
            const v = realmById(world, p.terms.vassal), o = realmById(world, p.terms.overlord);
            v.overlord = o.id; v.tribute = Math.max(num(v.tribute), 10);
            touchRelation(world, v.ruler, o.ruler, 'liege', 10);
            return [logEvent(world, 'vassalage', `${v.name} becomes a vassal of ${o.name}.`, { who: [v.ruler, o.ruler], realms: [v.id, o.id] })];
        },
    },
    peace: {
        check(world, p) {
            const w = warById(world, p.terms?.war);
            if (!w) return 'that war is over';
            const a = realmById(world, w.attacker), d = realmById(world, w.defender);
            if (![a?.ruler, d?.ruler].includes(p.from) || ![a?.ruler, d?.ruler].includes(p.to)) return 'the rulers have changed';
            return null;
        },
        accept(world, p) {
            const w = warById(world, p.terms.war);
            const side = p.terms.side, other = side === 'attacker' ? 'defender' : 'attacker';
            const outcome = p.terms.terms === 'white' ? 'white' : p.terms.terms === 'demand' ? side : other;
            war.enactPeace(world, w, outcome, 'terms were offered and accepted');
            return [world.events.findLast((e) => e.kind === 'peace' && e.data?.war === w.id)];
        },
    },
    loan: {
        check(world, p) {
            const lender = charById(world, p.from);
            if (num(lender?.wealth) < p.terms.amount) return 'the lender no longer has the money';
            return null;
        },
        accept(world, p) {
            const lender = charById(world, p.from), borrower = charById(world, p.to);
            const realm = rulerRealm(world, borrower.id);
            lender.wealth -= p.terms.amount;
            if (realm) realm.treasury = num(realm.treasury) + p.terms.amount; else borrower.wealth = num(borrower.wealth) + p.terms.amount;
            const owed = p.terms.amount + Math.floor(p.terms.amount * p.terms.interest / 100);
            const prev = world.relations.find((r) => r.a === borrower.id && r.b === lender.id && r.type === 'debt');
            touchRelation(world, borrower.id, lender.id, 'debt', 5, { owed: num(prev?.owed) + owed, treasury: !!realm });
            return [logEvent(world, 'loan', `${cname(lender)} lends ${p.terms.amount} to ${cname(borrower)}${realm ? ' for ' + realm.name : ''}; ${owed} is owed.`, { who: [lender.id, borrower.id], realms: realm ? [realm.id] : [], data: { amount: p.terms.amount, owed } })];
        },
    },
    service: {
        check(world, p) {
            const inst = instById(world, p.terms?.inst), realm = realmById(world, p.terms?.realm);
            if (!inst || inst.kind !== 'mercenary_company') return 'the company is gone';
            if (!realm?.alive) return 'the realm is gone';
            if (war.isEmployed(inst)) return `${inst.name} is already under contract`;
            if (war.companyMen(inst) < 100) return `${inst.name} has too few men`;
            if (num(realm.treasury) < p.terms.price) return `${realm.name} cannot pay the first month`;
            if (![realm.ruler, inst.leader].includes(p.from) || ![realm.ruler, inst.leader].includes(p.to)) return 'the parties have changed';
            return null;
        },
        accept(world, p) {
            const inst = instById(world, p.terms.inst), realm = realmById(world, p.terms.realm);
            realm.treasury -= p.terms.price; inst.wealth = num(inst.wealth) + p.terms.price;
            const army = war.hireCompany(world, inst, realm, p.terms.months, p.terms.price);
            return [logEvent(world, 'mercenary', `${inst.name} (${army.size} men) enter the service of ${realm.name} for ${p.terms.months} months at ${p.terms.price} a month.`, { who: [inst.leader, realm.ruler], realms: [realm.id], provinces: [army.province], data: { inst: inst.id, army: army.id } })];
        },
    },
    tax_farm: {
        check(world, p) {
            const prov = provOf(world, p.terms?.province), realm = rulerRealm(world, p.from);
            if (!prov || !realm || prov.owner !== realm.id) return 'the province is no longer theirs';
            if (prov.taxCollector) return 'its taxes are already farmed';
            const b = p.terms.buyer;
            const have = b.kind === 'char' ? num(charById(world, b.id)?.wealth) : num(instById(world, b.id)?.wealth);
            if (have < p.terms.price) return 'the buyer cannot pay';
            return null;
        },
        accept(world, p) {
            const prov = provOf(world, p.terms.province), realm = rulerRealm(world, p.from), b = p.terms.buyer;
            const buyer = b.kind === 'char' ? charById(world, b.id) : instById(world, b.id);
            buyer.wealth -= p.terms.price; realm.treasury = num(realm.treasury) + p.terms.price;
            prov.taxCollector = { kind: b.kind === 'char' ? 'char' : 'inst', id: b.id, until: world.turn + p.terms.months };
            return [logEvent(world, 'tax_farm', `${buyer.name} buys the right to collect the taxes of ${pname(prov)} for ${p.terms.price}.`, { who: [p.from, p.to], realms: [realm.id], provinces: [prov.id] })];
        },
    },
    petition: {
        check() { return null; },
        accept(world, p) {
            const from = charById(world, p.from), to = charById(world, p.to);
            let text = `${cname(to)} grants the petition of ${cname(from)}`;
            if (p.terms.request === 'protection') touchRelation(world, from.id, to.id, 'protection', 20);
            else if (p.terms.request === 'gold') {
                const realm = rulerRealm(world, to.id);
                const src = realm && num(realm.treasury) > num(to.wealth) ? realm : to;
                const key = src === realm ? 'treasury' : 'wealth';
                const g = Math.min(100, Math.floor(num(src[key]) / 10));
                src[key] = num(src[key]) - g; from.wealth = num(from.wealth) + g; text += ` and gives ${g}`;
            }
            touchRelation(world, from.id, to.id, 'friend', 10);
            return [logEvent(world, 'petition', text + '.', { who: [from.id, to.id], data: { request: p.terms.request } })];
        },
    },
};

// ── the commands ──
const A = {   // argument shorthands
    rate: (desc) => ({ type: 'int', min: 0, max: 50, desc }),
    coin: (desc, min = 1) => ({ type: 'int', min, max: MAX_COIN, desc }),
};

export const COMMANDS = {
    // ── rulers ──
    set_tax: {
        label: 'Set tax rate', who: 'ruler', desc: 'Set the share of income your realm takes from its people (0–50%). Higher taxes fill the treasury and anger the people.',
        args: { rate: A.rate('percent') },
        validate(world, actor, { rate }) { const r = rulerRealm(world, actor.id); return rate === r.taxRate ? `the tax is already ${rate}%` : null; },
        apply(world, actor, { rate }) {
            const r = rulerRealm(world, actor.id); const old = r.taxRate; r.taxRate = rate;
            return [logEvent(world, 'policy', `${r.name} ${rate > old ? 'raises' : 'lowers'} its tax from ${old}% to ${rate}%.`, { who: [actor.id], realms: [r.id], data: { stat: 'tax', old, rate } })];
        },
        example(world, actor) { const r = rulerRealm(world, actor.id); return { rate: r.taxRate < 50 ? r.taxRate + 1 : r.taxRate - 1 }; },
    },
    set_tariff: {
        label: 'Set tariff', who: 'ruler', desc: 'Set the duty on goods traded across your borders (0–50%).',
        args: { rate: A.rate('percent') },
        validate(world, actor, { rate }) { const r = rulerRealm(world, actor.id); return rate === r.tariff ? `the tariff is already ${rate}%` : null; },
        apply(world, actor, { rate }) {
            const r = rulerRealm(world, actor.id); const old = r.tariff; r.tariff = rate;
            return [logEvent(world, 'policy', `${r.name} sets its tariff to ${rate}% (was ${old}%).`, { who: [actor.id], realms: [r.id], data: { stat: 'tariff', old, rate } })];
        },
        example(world, actor) { const r = rulerRealm(world, actor.id); return { rate: r.tariff < 50 ? r.tariff + 1 : r.tariff - 1 }; },
    },
    build: {
        label: 'Build', who: 'holder', desc: 'Build (or raise a level of) a building in a province you rule or hold. A ruler pays from the treasury and the realm owns it; a vassal pays from their own purse and owns it.',
        args: { province: { type: 'province', desc: 'where' }, building: { type: 'building', desc: 'what' } },
        validate(world, actor, { province, building }) {
            const p = provOf(world, province);
            const b = builder(world, actor, p); if (typeof b === 'string') return b;
            if (p.controller !== p.owner) return `${pname(p)} is occupied`;
            const why = placeReason(p, building); if (why) return why;
            const lvl = nextLevel(p, building, b.owner); if (lvl > 5) return `that ${building} is at its highest level`;
            const cost = buildCost(building, lvl), have = funds(world, actor, b.source);
            return have < cost ? `it costs ${cost}; you have ${have}` : null;
        },
        apply(world, actor, { province, building }) {
            const p = provOf(world, province); const b = builder(world, actor, p);
            const lvl = nextLevel(p, building, b.owner); const cost = buildCost(building, lvl);
            pay(world, actor, b.source, cost); spendOnConstruction(world, p.id, cost);
            p.buildings ||= [];
            if (lvl === 1) p.buildings.push({ type: building, level: 1, owner: b.owner, workers: 0, profit: 0 });
            else p.buildings.find((x) => x.type === building && sameOwner(x.owner, b.owner)).level = lvl;
            return [logEvent(world, 'build', `${cname(actor)} ${lvl === 1 ? 'builds a ' + building : 'raises the ' + building + ' to level ' + lvl} in ${pname(p)} for ${cost}.`, { who: [actor.id], provinces: [p.id], realms: [p.owner], data: { building, level: lvl, cost } })];
        },
        options(world, actor) { const r = rulerRealm(world, actor.id); return { province: world.provinces.filter((p) => (r && p.owner === r.id) || p.holder === actor.id).map((p) => p.id), building: BUILDING_TYPES }; },
    },
    fortify: {
        label: 'Fortify', who: 'holder', desc: 'Raise the fortifications of a province you rule or hold by one level (0–3). Forts slow sieges and help defenders.',
        args: { province: { type: 'province', desc: 'where' } },
        validate(world, actor, { province }) {
            const p = provOf(world, province); const b = builder(world, actor, p); if (typeof b === 'string') return b;
            if (p.controller !== p.owner) return `${pname(p)} is occupied`;
            if (num(p.fort) >= 3) return 'its walls are as strong as they can be';
            const cost = fortCost(num(p.fort)), have = funds(world, actor, b.source);
            return have < cost ? `it costs ${cost}; you have ${have}` : null;
        },
        apply(world, actor, { province }) {
            const p = provOf(world, province); const b = builder(world, actor, p); const cost = fortCost(num(p.fort));
            pay(world, actor, b.source, cost); spendOnConstruction(world, p.id, cost); p.fort = num(p.fort) + 1;
            return [logEvent(world, 'fort', `${cname(actor)} raises the walls of ${pname(p)} to level ${p.fort}.`, { who: [actor.id], provinces: [p.id], realms: [p.owner] })];
        },
        options(world, actor) { return COMMANDS.build.options(world, actor); },
    },
    raise_levy: {
        label: 'Raise levy', who: 'holder', desc: 'Call up men from the people of a province your realm holds (a vassal: one you hold). How many depends on its people, compliance and barracks; they stop working until disbanded. Costs 2 per hundred men.',
        args: { province: { type: 'province', desc: 'where' }, size: { type: 'int', min: 100, max: 1000000, desc: 'men' } },
        validate(world, actor, { province, size }) {
            const p = provOf(world, province); const l = levyFor(world, actor, p);
            if (!l) return 'you cannot levy men there';
            const cap = war.levyCapacity(world, p.id, l.realm);
            if (cap < 100) return `${pname(p)} has no men to spare`;
            if (size > cap) return `${pname(p)} can give at most ${cap} men`;
            const cost = war.raiseCost(size), have = funds(world, actor, l.source);
            return have < cost ? `raising them costs ${cost}; you have ${have}` : null;
        },
        apply(world, actor, { province, size }) {
            const p = provOf(world, province); const l = levyFor(world, actor, p);
            pay(world, actor, l.source, war.raiseCost(size)); spendOnConstruction(world, p.id, war.raiseCost(size));
            const army = war.raiseLevy(world, l.realm, p.id, size, actor.id);
            return [logEvent(world, 'levy', `${cname(actor)} raises ${army.size} men in ${pname(p)}.`, { who: [actor.id], provinces: [p.id], realms: [l.realm], data: { army: army.id, size: army.size } })];
        },
        options(world, actor) { return { province: COMMANDS.build.options(world, actor).province }; },
        example(world, actor) {
            let best = null, cap = 0;
            for (const id of COMMANDS.build.options(world, actor).province) { const l = levyFor(world, actor, provOf(world, id)); const c = l ? war.levyCapacity(world, id, l.realm) : 0; if (c > cap) { cap = c; best = id; } }
            return best == null ? null : { province: best, size: 100 };
        },
    },
    disband_army: {
        label: 'Disband army', who: 'any', desc: 'Send an army home: levies go back to their people (minus the dead); a mercenary company leaves your service.',
        args: { army: { type: 'army', desc: 'which army' } },
        validate(world, actor, { army }) { return canCommand(world, actor, armyById(world, army)) ? null : 'that army does not answer to you'; },
        apply(world, actor, { army }) {
            const a = armyById(world, army); const where = provOf(world, a.province);
            war.disbandArmy(world, a);
            return [logEvent(world, 'disband', `${cname(actor)} disbands ${a.name} (${a.size} men) in ${pname(where)}.`, { who: [actor.id], realms: [a.realm], provinces: [a.province], data: { army: a.id } })];
        },
        options(world, actor) { return { army: world.armies.filter((a) => canCommand(world, actor, a)).map((a) => a.id) }; },
    },
    move_army: {
        label: 'Move army', who: 'any', desc: 'March an army to a province by the quickest road it may take (your land, allies\', enemies\', or no one\'s). One province takes a month on open ground, more in rough land.',
        args: { army: { type: 'army', desc: 'which army' }, to: { type: 'province', desc: 'destination' } },
        validate(world, actor, { army, to }) {
            const a = armyById(world, army);
            if (!canCommand(world, actor, a)) return 'that army does not answer to you';
            if (a.province === to) return 'the army is already there';
            return war.findPath(world, a.province, to, a.realm) ? null : `there is no road ${a.name} may take to ${pname(provOf(world, to))}`;
        },
        apply(world, actor, { army, to }) {
            const a = armyById(world, army); a.path = war.findPath(world, a.province, to, a.realm); a.progress = 0;
            return [logEvent(world, 'army_move', `${a.name} marches for ${pname(provOf(world, to))}.`, { who: [actor.id], realms: [a.realm], provinces: [a.province, to], data: { army: a.id, path: a.path.slice() } })];
        },
        options(world, actor) {
            const armies = world.armies.filter((a) => canCommand(world, actor, a));
            const to = new Set(); for (const a of armies) for (const n of provOf(world, a.province)?.neighbors || []) to.add(n);
            return { army: armies.map((a) => a.id), to: [...to].sort((x, y) => x - y) };
        },
        example(world, actor) {
            for (const a of world.armies) if (canCommand(world, actor, a)) for (const n of provOf(world, a.province)?.neighbors || []) if (war.canEnter(world, a.realm, n)) return { army: a.id, to: n };
            return null;
        },
    },
    merge_armies: {
        label: 'Merge armies', who: 'any', desc: 'Join one of your armies into another in the same province.',
        args: { army: { type: 'army', desc: 'the army to fold in' }, into: { type: 'army', desc: 'the army that remains' } },
        validate(world, actor, { army, into }) {
            const a = armyById(world, army), b = armyById(world, into);
            if (!canCommand(world, actor, a) || !canCommand(world, actor, b)) return 'those armies do not both answer to you';
            if (a === b) return 'that is the same army';
            if (a.realm !== b.realm) return 'they serve different realms';
            if (a.province !== b.province) return 'they are not in the same province';
            if (a.mercenary || b.mercenary) return 'a mercenary company keeps its own ranks';
            return null;
        },
        apply(world, actor, { army, into }) {
            const a = armyById(world, army), b = armyById(world, into);
            b.morale = Math.round((num(a.morale) * a.size + num(b.morale) * b.size) / Math.max(1, a.size + b.size));
            // fold the levy records in proportion to men still alive, so disbanding returns the right people
            const keep = (x) => (x.levy || []).map((l) => ({ ...l, units: Math.floor(l.units * Math.min(x.size, num(x.raised, x.size)) / Math.max(1, num(x.raised, x.size))) }));
            b.levy = [...keep(b), ...keep(a)].filter((l) => l.units > 0);
            b.size += a.size; b.raised = b.size;
            world.armies = world.armies.filter((x) => x !== a);
            return [logEvent(world, 'merge', `${a.name} joins ${b.name} (${b.size} men).`, { who: [actor.id], realms: [b.realm], provinces: [b.province], data: { army: b.id, merged: a.id } })];
        },
        options(world, actor) { const ids = world.armies.filter((a) => canCommand(world, actor, a) && !a.mercenary).map((a) => a.id); return { army: ids, into: ids }; },
        example(world, actor) {
            const mine = world.armies.filter((a) => canCommand(world, actor, a) && !a.mercenary);
            for (const a of mine) for (const b of mine) if (a !== b && a.province === b.province && a.realm === b.realm) return { army: a.id, into: b.id };
            return null;
        },
    },
    declare_war: {
        label: 'Declare war', who: 'ruler', desc: 'Go to war with a realm for a goal: conquer one of its provinces, make it your vassal, or exact tribute. Its allies, overlord and vassals join it; yours join you. Others will think worse of you for some years.',
        args: {
            realm: { type: 'realm', desc: 'the enemy' },
            goal: { type: 'enum', options: ['conquer', 'vassalize', 'tribute'], desc: 'what you fight for' },
            province: { type: 'province', optional: true, default: null, desc: 'for conquer: the province you claim' },
        },
        validate(world, actor, { realm, goal, province }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            if (t.id === me.id) return 'you cannot make war on yourself';
            if (me.overlord >= 0) return 'a vassal realm cannot declare its own wars';
            if (war.isAtWar(world, me.id, t.id)) return `you are already at war with ${t.name}`;
            if (war.hasTruce(world, me.id, t.id)) return `you have a truce with ${t.name}`;
            if (war.vassalTie(world, me.id, t.id)) return `${t.name} is tied to you by vassalage`;
            if (war.areAllied(world, me.id, t.id)) return `${t.name} is your ally`;
            if (goal === 'conquer') {
                if (province == null) return 'name the province you claim';
                if (provOf(world, province).owner !== t.id) return `${pname(provOf(world, province))} is not ${t.name}'s`;
            } else if (province != null) return 'only a war of conquest claims a province';
            if (goal === 'vassalize' && t.overlord >= 0) return `${t.name} already has an overlord`;
            return null;
        },
        apply(world, actor, { realm, goal, province }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            const w = war.declareWar(world, me.id, t.id, goal === 'conquer' ? { type: 'conquer', province } : { type: goal });
            addModifier(world, { kind: 'char', id: actor.id }, 'opinion', -10, 60, 'warmonger');
            touchRelation(world, t.ruler, actor.id, 'rival', -30);
            return world.events.filter((e) => e.data?.war === w.id && (e.kind === 'war' || e.kind === 'call_to_arms'));
        },
        options(world, actor) { const me = rulerRealm(world, actor.id); return { realm: world.realms.filter((r) => r.alive && r.id !== me.id).map((r) => r.id) }; },
        example(world, actor) {
            const me = rulerRealm(world, actor.id);
            for (const r of world.realms) if (r.alive && r.id !== me.id) { const args = { realm: r.id, goal: 'tribute', province: null }; if (!this.validate(world, actor, args)) return { realm: r.id, goal: 'tribute' }; }
            return null;
        },
    },
    offer_peace: {
        label: 'Offer peace', who: 'ruler', desc: 'Offer the other side terms: white (no one gains), concede (they get their war goal, or reparations if they are defending), demand (you get yours). They accept or refuse.',
        args: { war: { type: 'war', desc: 'which war (you must lead a side)' }, terms: { type: 'enum', options: ['white', 'concede', 'demand'], desc: 'the terms' } },
        validate(world, actor, { war: wid, terms }) {
            const w = warById(world, wid), me = rulerRealm(world, actor.id);
            if (w.attacker !== me.id && w.defender !== me.id) return 'you do not lead a side in that war';
            if (world.proposals.some((p) => p.kind === 'peace' && p.from === actor.id && p.terms.war === wid)) return 'you already have an offer waiting';
            return null;
        },
        apply(world, actor, { war: wid, terms }) {
            const w = warById(world, wid), me = rulerRealm(world, actor.id);
            const side = w.attacker === me.id ? 'attacker' : 'defender';
            const other = realmById(world, side === 'attacker' ? w.defender : w.attacker);
            return propose(world, 'peace', actor.id, other.ruler, { war: wid, terms, side }, `${me.name} offers ${other.name} peace (${terms}).`);
        },
        options(world, actor) { const me = rulerRealm(world, actor.id); return { war: world.wars.filter((w) => w.attacker === me.id || w.defender === me.id).map((w) => w.id) }; },
        example(world, actor) { const o = this.options(world, actor).war; for (const id of o) { const args = { war: id, terms: 'white' }; if (!this.validate(world, actor, args)) return args; } return null; },
    },
    propose_alliance: {
        label: 'Propose alliance', who: 'ruler', desc: 'Ask another realm\'s ruler for an alliance: allies are called into each other\'s wars.',
        args: { realm: { type: 'realm', desc: 'with whom' } },
        validate(world, actor, { realm }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            if (t.id === me.id) return 'that is your own realm';
            if (war.areAllied(world, me.id, t.id)) return 'you are already allies';
            if (war.isAtWar(world, me.id, t.id)) return 'you are at war';
            if (pendingBetween(world, 'alliance', actor.id, t.ruler)) return 'your offer is still waiting';
            return null;
        },
        apply(world, actor, { realm }) { const me = rulerRealm(world, actor.id), t = realmById(world, realm); return propose(world, 'alliance', actor.id, t.ruler, { realms: [me.id, t.id] }, `${me.name} proposes an alliance to ${t.name}.`); },
        options(world, actor) { return COMMANDS.declare_war.options(world, actor); },
    },
    break_alliance: {
        label: 'Break alliance', who: 'ruler', desc: 'End an alliance. Your former ally will not forget it.',
        args: { realm: { type: 'realm', desc: 'the ally' } },
        validate(world, actor, { realm }) { const me = rulerRealm(world, actor.id); return war.areAllied(world, me.id, realm) ? null : 'you are not allied'; },
        apply(world, actor, { realm }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            world.relations = world.relations.filter((r) => !(r.type === 'ally' && ((r.a === actor.id && r.b === t.ruler) || (r.a === t.ruler && r.b === actor.id))));
            touchRelation(world, t.ruler, actor.id, 'rival', -25);
            return [logEvent(world, 'alliance', `${me.name} breaks its alliance with ${t.name}.`, { who: [actor.id, t.ruler], realms: [me.id, t.id] })];
        },
        options(world, actor) { return { realm: war.alliesOf(world, rulerRealm(world, actor.id).id) }; },
    },
    demand_vassalage: {
        label: 'Demand vassalage', who: 'ruler', desc: 'Demand that a realm become your vassal (it keeps its land, follows you to war and pays tribute). Refusal is likely unless you are far stronger.',
        args: { realm: { type: 'realm', desc: 'which realm' } },
        validate(world, actor, { realm }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            if (t.id === me.id) return 'that is your own realm';
            if (t.overlord >= 0) return `${t.name} already has an overlord`;
            if (overlordChain(world, me.id).includes(t.id)) return `${t.name} is above you`;
            if (war.isAtWar(world, me.id, t.id)) return 'you are at war: win it, or offer peace';
            if (pendingBetween(world, 'vassalage', actor.id, t.ruler)) return 'your demand is still waiting';
            return null;
        },
        apply(world, actor, { realm }) { const me = rulerRealm(world, actor.id), t = realmById(world, realm); return propose(world, 'vassalage', actor.id, t.ruler, { vassal: t.id, overlord: me.id }, `${me.name} demands that ${t.name} become its vassal.`); },
        options(world, actor) { return COMMANDS.declare_war.options(world, actor); },
    },
    offer_vassalage: {
        label: 'Offer vassalage', who: 'ruler', desc: 'Offer to become the vassal of another realm, for its protection.',
        args: { realm: { type: 'realm', desc: 'your would-be overlord' } },
        validate(world, actor, { realm }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            if (t.id === me.id) return 'that is your own realm';
            if (me.overlord >= 0) return 'you already have an overlord';
            if (overlordChain(world, t.id).includes(me.id)) return `${t.name} is below you`;
            if (war.isAtWar(world, me.id, t.id)) return 'you are at war: offer peace first';
            if (pendingBetween(world, 'vassalage', actor.id, t.ruler)) return 'your offer is still waiting';
            return null;
        },
        apply(world, actor, { realm }) { const me = rulerRealm(world, actor.id), t = realmById(world, realm); return propose(world, 'vassalage', actor.id, t.ruler, { vassal: me.id, overlord: t.id }, `${me.name} offers to become a vassal of ${t.name}.`); },
        options(world, actor) { return COMMANDS.declare_war.options(world, actor); },
    },
    release_vassal: {
        label: 'Release vassal', who: 'ruler', desc: 'Free a vassal realm. It will be grateful.',
        args: { realm: { type: 'realm', desc: 'the vassal' } },
        validate(world, actor, { realm }) { return realmById(world, realm).overlord === rulerRealm(world, actor.id).id ? null : 'that realm is not your vassal'; },
        apply(world, actor, { realm }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm);
            t.overlord = -1; t.tribute = 0;
            world.relations = world.relations.filter((r) => !(r.type === 'liege' && r.a === t.ruler && r.b === actor.id));
            touchRelation(world, t.ruler, actor.id, 'friend', 30);
            return [logEvent(world, 'release', `${me.name} releases ${t.name} from vassalage.`, { who: [actor.id, t.ruler], realms: [me.id, t.id] })];
        },
        options(world, actor) { const me = rulerRealm(world, actor.id); return { realm: world.realms.filter((r) => r.alive && r.overlord === me.id).map((r) => r.id) }; },
    },
    set_tribute: {
        label: 'Set tribute', who: 'ruler', desc: 'Set the share of its income (0–50%) a vassal realm pays you. Raising it angers its ruler.',
        args: { realm: { type: 'realm', desc: 'the vassal' }, rate: A.rate('percent') },
        validate(world, actor, { realm, rate }) {
            const t = realmById(world, realm);
            if (t.overlord !== rulerRealm(world, actor.id).id) return 'that realm is not your vassal';
            return rate === t.tribute ? `its tribute is already ${rate}%` : null;
        },
        apply(world, actor, { realm, rate }) {
            const me = rulerRealm(world, actor.id), t = realmById(world, realm); const old = num(t.tribute); t.tribute = rate;
            touchRelation(world, t.ruler, actor.id, 'liege', -(rate - old));
            return [logEvent(world, 'tribute', `${me.name} sets the tribute of ${t.name} at ${rate}% (was ${old}%).`, { who: [actor.id, t.ruler], realms: [me.id, t.id] })];
        },
        options(world, actor) { return COMMANDS.release_vassal.options(world, actor); },
        example(world, actor) { const v = this.options(world, actor).realm[0]; if (v == null) return null; const t = realmById(world, v); return { realm: v, rate: t.tribute < 50 ? t.tribute + 1 : 49 }; },
    },
    grant_province: {
        label: 'Grant province', who: 'ruler', desc: 'Make a character the holder of one of your provinces: they become your vassal, govern it, may build and levy there, and owe you loyalty. Not your capital.',
        args: { province: { type: 'province', desc: 'which province' }, character: { type: 'char', desc: 'to whom' } },
        validate(world, actor, { province, character }) {
            const me = rulerRealm(world, actor.id), p = provOf(world, province), c = charById(world, character);
            if (p.owner !== me.id || p.holder !== actor.id) return 'you do not hold that province yourself';
            if (p.id === me.capital) return 'you keep your capital';
            if (c.id === actor.id) return 'you already hold it';
            if (rulerRealm(world, c.id)) return `${c.name} rules a realm of their own`;
            if (c.realm !== me.id && c.realm !== -1) return `${c.name} serves another realm`;
            return null;
        },
        apply(world, actor, { province, character }) {
            const me = rulerRealm(world, actor.id), p = provOf(world, province), c = charById(world, character);
            actor.titles = (actor.titles || []).filter((t) => t !== p.id);
            p.holder = c.id; c.titles = [...(c.titles || []).filter((t) => t !== p.id), p.id];
            if (c.role !== 'vassal') c.role = 'vassal';
            c.realm = me.id;
            touchRelation(world, c.id, actor.id, 'liege', 25);
            return [logEvent(world, 'grant', `${cname(actor)} grants ${pname(p)} to ${c.name}, who becomes a vassal of ${me.name}.`, { who: [actor.id, c.id], realms: [me.id], provinces: [p.id] })];
        },
        options(world, actor) {
            const me = rulerRealm(world, actor.id);
            return { province: world.provinces.filter((p) => p.owner === me.id && p.holder === actor.id && p.id !== me.capital).map((p) => p.id),
                character: world.characters.filter((c) => c.alive && c.id !== actor.id && (c.realm === me.id || c.realm === -1) && !rulerRealm(world, c.id)).map((c) => c.id) };
        },
    },
    revoke_province: {
        label: 'Revoke province', who: 'ruler', desc: 'Take a province back from a vassal. They will hate you for it, and your other vassals will trust you less.',
        args: { province: { type: 'province', desc: 'which province' } },
        validate(world, actor, { province }) {
            const me = rulerRealm(world, actor.id), p = provOf(world, province);
            if (p.owner !== me.id) return 'that province is not in your realm';
            if (p.holder === actor.id) return 'you hold it already';
            return null;
        },
        apply(world, actor, { province }) {
            const me = rulerRealm(world, actor.id), p = provOf(world, province), v = charById(world, p.holder);
            p.holder = actor.id; if (!actor.titles.includes(p.id)) actor.titles.push(p.id);
            if (v) {
                v.titles = (v.titles || []).filter((t) => t !== p.id);
                if (!v.titles.length && v.role === 'vassal') v.role = 'courtier';
                touchRelation(world, v.id, actor.id, 'rival', -40);
            }
            const others = new Set(world.provinces.filter((q) => q.owner === me.id && q.holder !== actor.id && q.holder >= 0).map((q) => q.holder));
            for (const o of [...others].sort((x, y) => x - y)) if (o !== v?.id) touchRelation(world, o, actor.id, 'liege', -10);
            return [logEvent(world, 'revoke', `${cname(actor)} revokes ${pname(p)} from ${v ? v.name : 'its holder'}.`, { who: [actor.id, ...(v ? [v.id] : [])], realms: [me.id], provinces: [p.id] })];
        },
        options(world, actor) { const me = rulerRealm(world, actor.id); return { province: world.provinces.filter((p) => p.owner === me.id && p.holder !== actor.id).map((p) => p.id) }; },
    },
    farm_taxes: {
        label: 'Farm out taxes', who: 'ruler', desc: 'Offer to sell, for a price now, the right to collect a province\'s taxes for five years, to a character or an institution (a merchant house, a temple…). They accept or refuse.',
        args: {
            province: { type: 'province', desc: 'which province' },
            to_kind: { type: 'enum', options: ['char', 'institution'], desc: 'a character or an institution' },
            to: { type: 'entity', kindArg: 'to_kind', desc: 'the buyer' },
            price: A.coin('what they pay now', 0),
        },
        validate(world, actor, { province, to_kind, to, price }) {
            const me = rulerRealm(world, actor.id), p = provOf(world, province);
            if (p.owner !== me.id) return 'that province is not in your realm';
            if (p.taxCollector) return 'its taxes are already farmed out';
            const voice = voiceOf(world, to_kind, to);
            if (!voice?.alive) return 'no one would answer for that buyer';
            if (voice.id === actor.id) return 'you cannot sell to yourself';
            const have = to_kind === 'char' ? num(charById(world, to).wealth) : num(instById(world, to).wealth);
            if (have < price) return `the buyer has only ${have}`;
            if (world.proposals.some((q) => q.kind === 'tax_farm' && q.terms.province === p.id)) return 'an offer for it is already waiting';
            return null;
        },
        apply(world, actor, { province, to_kind, to, price }) {
            const p = provOf(world, province), voice = voiceOf(world, to_kind, to);
            const buyerName = to_kind === 'char' ? voice.name : instById(world, to).name;
            return propose(world, 'tax_farm', actor.id, voice.id, { province: p.id, buyer: { kind: to_kind, id: to }, price, months: 60 }, `${cname(actor)} offers ${buyerName} the taxes of ${pname(p)} for ${price}.`);
        },
        options(world, actor) { const me = rulerRealm(world, actor.id); return { province: world.provinces.filter((p) => p.owner === me.id && !p.taxCollector).map((p) => p.id) }; },
        example(world, actor) {
            const prov = this.options(world, actor).province[0]; if (prov == null) return null;
            for (const i of world.institutions) { const args = { province: prov, to_kind: 'institution', to: i.id, price: 0 }; if (!this.validate(world, actor, args)) return args; }
            for (const c of world.characters) if (c.alive && c.id !== actor.id) { const args = { province: prov, to_kind: 'char', to: c.id, price: 0 }; if (!this.validate(world, actor, args)) return args; }
            return null;
        },
    },
    end_tax_farm: {
        label: 'End tax farm', who: 'ruler', desc: 'Take back the right to collect a province\'s taxes before its term. The tax farmer will resent it.',
        args: { province: { type: 'province', desc: 'which province' } },
        validate(world, actor, { province }) { const p = provOf(world, province); return p.owner !== rulerRealm(world, actor.id).id ? 'that province is not in your realm' : !p.taxCollector ? 'its taxes are not farmed out' : null; },
        apply(world, actor, { province }) {
            const p = provOf(world, province), tc = p.taxCollector; p.taxCollector = null;
            const v = tc.kind === 'char' ? charById(world, tc.id) : charById(world, instById(world, tc.id)?.leader);
            if (v) touchRelation(world, v.id, actor.id, 'rival', -20);
            return [logEvent(world, 'tax_farm', `${cname(actor)} takes back the taxes of ${pname(p)}.`, { who: [actor.id], provinces: [p.id], realms: [p.owner] })];
        },
        options(world, actor) { const me = rulerRealm(world, actor.id); return { province: world.provinces.filter((p) => p.owner === me.id && p.taxCollector).map((p) => p.id) }; },
    },
    hire_company: {
        label: 'Hire mercenaries', who: 'ruler', desc: 'Offer a mercenary company a contract: so many months at so much a month (the first month paid on signing). Unpaid, they leave. Fair pay is about 4 a month per hundred men.',
        args: { institution: { type: 'institution', desc: 'the company' }, months: { type: 'int', min: 1, max: 60, desc: 'length of the contract' }, price: A.coin('pay per month') },
        validate(world, actor, { institution, price }) {
            const me = rulerRealm(world, actor.id), i = instById(world, institution);
            if (i.kind !== 'mercenary_company') return `${i.name} is not a mercenary company`;
            if (war.isEmployed(i)) return `${i.name} is already under contract`;
            if (war.companyMen(i) < 100) return `${i.name} has too few men`;
            if (!charById(world, i.leader)?.alive) return `${i.name} has no captain to sign`;
            if (i.leader === actor.id) return 'you lead it yourself';
            if (num(me.treasury) < price) return `the first month costs ${price}; your treasury has ${num(me.treasury)}`;
            if (pendingBetween(world, 'service', actor.id, i.leader)) return 'your offer is still waiting';
            return null;
        },
        apply(world, actor, { institution, months, price }) {
            const me = rulerRealm(world, actor.id), i = instById(world, institution);
            return propose(world, 'service', actor.id, i.leader, { inst: i.id, realm: me.id, months, price }, `${me.name} offers ${i.name} ${months} months' service at ${price} a month.`);
        },
        options(world, actor) { return { institution: world.institutions.filter((i) => i.kind === 'mercenary_company' && !war.isEmployed(i)).map((i) => i.id) }; },
        example(world, actor) { for (const id of this.options(world, actor).institution) { const args = { institution: id, months: 6, price: 1 }; if (!this.validate(world, actor, args)) return args; } return null; },
    },

    // ── mercenary captains ──
    offer_service: {
        label: 'Offer service', who: 'mercenary', desc: 'Offer your company to a realm: so many months at so much a month.',
        args: { realm: { type: 'realm', desc: 'the would-be employer' }, months: { type: 'int', min: 1, max: 60, desc: 'length' }, price: A.coin('pay per month') },
        validate(world, actor, { realm, price }) {
            const i = ledInstitution(world, actor), r = realmById(world, realm);
            if (war.isEmployed(i)) return 'your company is already under contract';
            if (war.companyMen(i) < 100) return 'your company has too few men; recruit first';
            if (r.ruler === actor.id) return 'that is your own realm';
            if (num(r.treasury) < price) return `${r.name} could not pay even the first month`;
            if (pendingBetween(world, 'service', actor.id, r.ruler)) return 'your offer is still waiting';
            return null;
        },
        apply(world, actor, { realm, months, price }) {
            const i = ledInstitution(world, actor), r = realmById(world, realm);
            return propose(world, 'service', actor.id, r.ruler, { inst: i.id, realm: r.id, months, price }, `${i.name} offer ${r.name} ${months} months' service at ${price} a month.`);
        },
        options(world) { return { realm: world.realms.filter((r) => r.alive).map((r) => r.id) }; },
        example(world, actor) { for (const id of this.options(world).realm) { const args = { realm: id, months: 6, price: 1 }; if (!this.validate(world, actor, args)) return args; } return null; },
    },
    recruit: {
        label: 'Recruit', who: 'mercenary', desc: 'Hire more men into your company from its coffers: 1 coin a man. At most 5,000 men.',
        args: { size: { type: 'int', min: 100, max: 5000, desc: 'men' } },
        validate(world, actor, { size }) {
            const i = ledInstitution(world, actor);
            if (war.companyMen(i) + size > 5000) return 'a company of more than 5,000 men cannot be kept together';
            return num(i.wealth) < size ? `the company's coffers hold ${num(i.wealth)}` : null;
        },
        apply(world, actor, { size }) {
            const i = ledInstitution(world, actor); i.wealth -= size;
            const army = world.armies.find((a) => a.company === i.id);
            if (army) { army.size += size; army.raised = num(army.raised, army.size) + size; } else i.men = war.companyMen(i) + size;
            return [logEvent(world, 'recruit', `${i.name} take on ${size} men.`, { who: [actor.id], data: { inst: i.id, size } })];
        },
    },

    // ── anyone ──
    give_gold: {
        label: 'Give gold', who: 'any', desc: 'Give coin to a character, a realm\'s treasury or an institution, from your purse (or, if you rule, your treasury; if you lead an institution, its coffers). Gifts win favour.',
        args: {
            to_kind: { type: 'enum', options: ['char', 'realm', 'institution'], desc: 'whom' },
            to: { type: 'entity', kindArg: 'to_kind', desc: 'the recipient' },
            amount: A.coin('how much'),
            from: { type: 'enum', options: ['purse', 'treasury', 'institution'], optional: true, default: 'purse', desc: 'whose money' },
        },
        validate(world, actor, { to_kind, to, amount, from }) {
            if (from === 'treasury' && !rulerRealm(world, actor.id)) return 'you have no treasury';
            if (from === 'institution' && !ledInstitution(world, actor)) return 'you lead no institution';
            const src = from === 'treasury' ? { kind: 'realm', id: rulerRealm(world, actor.id).id } : from === 'institution' ? { kind: 'institution', id: actor.institution } : { kind: 'char', id: actor.id };
            if (src.kind === to_kind && src.id === to) return 'that is giving to yourself';
            const have = funds(world, actor, from);
            return have < amount ? `you have ${have}` : null;
        },
        apply(world, actor, { to_kind, to, amount, from }) {
            pay(world, actor, from, amount);
            let name;
            if (to_kind === 'char') { const c = charById(world, to); c.wealth = num(c.wealth) + amount; name = c.name; }
            else if (to_kind === 'realm') { const r = realmById(world, to); r.treasury = num(r.treasury) + amount; name = r.name; }
            else { const i = instById(world, to); i.wealth = num(i.wealth) + amount; name = i.name; }
            const voice = voiceOf(world, to_kind, to);
            if (voice && voice.id !== actor.id) { const d = Math.min(25, Math.floor(amount / 20)); if (d > 0) touchRelation(world, voice.id, actor.id, 'friend', d); }
            return [logEvent(world, 'gift', `${cname(actor)} gives ${amount} to ${name}.`, { who: [actor.id, ...(voice && voice.id !== actor.id ? [voice.id] : [])], data: { to_kind, to, amount, from } })];
        },
        example(world, actor) { if (num(actor.wealth) < 1) return null; const c = world.characters.find((x) => x.alive && x.id !== actor.id); return c ? { to_kind: 'char', to: c.id, amount: 1 } : null; },
    },
    lend: {
        label: 'Offer a loan', who: 'any', desc: 'Offer to lend coin from your purse at an interest (paid once, on top). If accepted they owe you, and a ruler borrows for the treasury.',
        args: { to: { type: 'char', desc: 'the borrower' }, amount: A.coin('how much'), interest: { type: 'int', min: 0, max: 100, desc: 'percent on top' } },
        validate(world, actor, { to, amount }) {
            if (to === actor.id) return 'you cannot lend to yourself';
            if (num(actor.wealth) < amount) return `you have ${num(actor.wealth)}`;
            if (pendingBetween(world, 'loan', actor.id, to)) return 'your offer is still waiting';
            return null;
        },
        apply(world, actor, { to, amount, interest }) { return propose(world, 'loan', actor.id, to, { amount, interest }, `${cname(actor)} offers ${charById(world, to).name} a loan of ${amount} at ${interest}%.`); },
        example(world, actor) { if (num(actor.wealth) < 1) return null; const c = world.characters.find((x) => x.alive && x.id !== actor.id && !pendingBetween(world, 'loan', actor.id, x.id)); return c ? { to: c.id, amount: 1, interest: 10 } : null; },
    },
    repay: {
        label: 'Repay debt', who: 'any', desc: 'Pay back some or all of what you owe a lender (a ruler repays the realm\'s debts from the treasury).',
        args: { to: { type: 'char', desc: 'the lender' }, amount: A.coin('how much') },
        validate(world, actor, { to, amount }) {
            const d = world.relations.find((r) => r.a === actor.id && r.b === to && r.type === 'debt' && num(r.owed) > 0);
            if (!d) return 'you owe them nothing';
            if (amount > d.owed) return `you owe only ${d.owed}`;
            const have = d.treasury && rulerRealm(world, actor.id) ? num(rulerRealm(world, actor.id).treasury) : num(actor.wealth);
            return have < amount ? `you have ${have}` : null;
        },
        apply(world, actor, { to, amount }) {
            const d = world.relations.find((r) => r.a === actor.id && r.b === to && r.type === 'debt' && num(r.owed) > 0);
            const realm = d.treasury ? rulerRealm(world, actor.id) : null;
            if (realm) realm.treasury -= amount; else actor.wealth -= amount;
            const lender = charById(world, to); lender.wealth = num(lender.wealth) + amount;
            d.owed -= amount;
            if (d.owed <= 0) { world.relations = world.relations.filter((r) => r !== d); touchRelation(world, to, actor.id, 'friend', 5); }
            return [logEvent(world, 'repay', `${cname(actor)} repays ${amount} to ${lender.name}${d.owed > 0 ? '; ' + d.owed + ' still owed' : ', clearing the debt'}.`, { who: [actor.id, to], data: { amount, owed: Math.max(0, d.owed) } })];
        },
        options(world, actor) { return { to: world.relations.filter((r) => r.a === actor.id && r.type === 'debt' && num(r.owed) > 0).map((r) => r.b) }; },
        example(world, actor) { for (const to of this.options(world, actor).to) { const args = { to, amount: 1 }; if (!this.validate(world, actor, args)) return args; } return null; },
    },
    move: {
        label: 'Travel', who: 'landless', desc: 'Travel to a province up to three provinces away (once a month). Those who hold land stay with it.',
        args: { province: { type: 'province', desc: 'where to' } },
        validate(world, actor, { province }) {
            if (actor.location === province) return 'you are already there';
            if (actor.movedTurn === world.turn) return 'you have travelled this month already';
            if (!provOf(world, actor.location)) return null;   // lost somewhere: may go anywhere
            return near(world, actor.location, province, 3) ? null : 'that is more than three provinces away';
        },
        apply(world, actor, { province }) {
            const from = actor.location; actor.location = province; actor.movedTurn = world.turn;
            return [logEvent(world, 'travel', `${cname(actor)} travels to ${pname(provOf(world, province))}.`, { who: [actor.id], provinces: [from, province].filter((x) => x >= 0) })];
        },
        options(world, actor) { return { province: [...(provOf(world, actor.location)?.neighbors || [])] }; },
    },
    befriend: {
        label: 'Befriend', who: 'any', desc: 'Court someone\'s friendship (diplomacy helps; it may not take). Once every six months per person.',
        args: { character: { type: 'char', desc: 'whom' } },
        validate(world, actor, { character }) {
            if (character === actor.id) return 'you are already your own friend';
            const r = world.relations.find((x) => x.a === character && x.b === actor.id && (x.type === 'friend' || x.type === 'rival') && num(x.touched, x.since) > world.turn - 6);
            return r ? 'you have dealt with them too recently' : null;
        },
        apply(world, actor, { character }) {
            const t = charById(world, character), rng = rngOf(world);
            const chance = clamp(400 + 30 * (num(actor.skills?.diplomacy) - num(t.skills?.intrigue) / 2), 100, 900);
            const ok = rng.chance(chance);
            const d = ok ? 5 + rng.int(11) + Math.floor(num(actor.skills?.diplomacy) / 2) : 0;
            touchRelation(world, t.id, actor.id, 'friend', d);
            return [logEvent(world, 'befriend', ok ? `${cname(actor)} wins the friendship of ${t.name}.` : `${cname(actor)} courts ${t.name}, without success.`, { who: [actor.id, t.id], data: { ok, delta: d } })];
        },
    },
    insult: {
        label: 'Insult', who: 'any', desc: 'Insult someone in public. They will hate you; a cutting tongue (intrigue) makes it sting more and wins you a little prestige.',
        args: { character: { type: 'char', desc: 'whom' } },
        validate(world, actor, { character }) {
            if (character === actor.id) return 'self-deprecation is not a policy';
            const r = world.relations.find((x) => x.a === character && x.b === actor.id && (x.type === 'friend' || x.type === 'rival') && num(x.touched, x.since) > world.turn - 6);
            return r ? 'you have dealt with them too recently' : null;
        },
        apply(world, actor, { character }) {
            const t = charById(world, character), rng = rngOf(world);
            const d = 10 + rng.int(11) + Math.floor(num(actor.skills?.intrigue) / 2);
            touchRelation(world, t.id, actor.id, 'rival', -d);
            const friend = world.relations.find((x) => x.a === t.id && x.b === actor.id && x.type === 'friend'); if (friend) friend.touched = world.turn;
            actor.prestige = num(actor.prestige) + 1;
            return [logEvent(world, 'insult', `${cname(actor)} insults ${t.name}.`, { who: [actor.id, t.id], data: { delta: -d } })];
        },
    },
    found_institution: {
        label: 'Found institution', who: 'any', desc: 'Found an institution you will lead, where you are (or next door): a merchant house (300), a guild of a trade (200) or a mercenary company (400, 300 men). Half the cost becomes its coffers.',
        args: {
            kind: { type: 'enum', options: ['merchant_house', 'guild', 'mercenary_company'], desc: 'what kind' },
            province: { type: 'province', desc: 'its seat' },
            job: { type: 'enum', options: JOBS, optional: true, default: null, desc: 'for a guild: the trade' },
        },
        validate(world, actor, { kind, province, job }) {
            if (ledInstitution(world, actor)) return 'you already lead an institution';
            if (provOf(world, actor.location) && !near(world, actor.location, province, 1)) return 'you must be there or next door';
            if (kind === 'guild' && !job) return 'name the trade of the guild';
            if (kind !== 'guild' && job) return 'only a guild has a trade';
            const cost = FOUND_COST[kind];
            return num(actor.wealth) < cost ? `it costs ${cost}; you have ${num(actor.wealth)}` : null;
        },
        apply(world, actor, { kind, province, job }) {
            const p = provOf(world, province), cost = FOUND_COST[kind];
            actor.wealth -= cost; spendOnConstruction(world, p.id, cost - Math.floor(cost / 2));
            const base = kind === 'guild' ? `${pname(p)} ${job}s' guild` : kind === 'merchant_house' ? `${actor.family || actor.name} trading house of ${pname(p)}` : `${pname(p)} free company`;
            const name = nameIsAllowed(base) ? base : `Institution ${world.nextId}`;
            const inst = { id: newId(world), kind, name, leader: actor.id, seat: p.id, culture: actor.culture, religion: actor.religion, job: kind === 'guild' ? job : null, wealth: Math.floor(cost / 2), influence: 10 };
            if (kind === 'mercenary_company') { inst.men = 300; inst.employer = -1; inst.pay = 0; inst.contractUntil = null; }
            world.institutions.push(inst);
            actor.institution = inst.id;
            if (isLandless(world, actor.id)) actor.role = kind === 'guild' ? 'guildmaster' : kind === 'merchant_house' ? 'merchant' : 'mercenary';
            return [logEvent(world, 'found', `${cname(actor)} founds the ${name}.`, { who: [actor.id], provinces: [p.id], realms: p.owner >= 0 ? [p.owner] : [], data: { inst: inst.id, kind } })];
        },
        example(world, actor) { if (ledInstitution(world, actor) || num(actor.wealth) < 300) return null; const p = provOf(world, actor.location) ? actor.location : world.provinces[0]?.id; return p == null ? null : { kind: 'merchant_house', province: p }; },
    },
    invest: {
        label: 'Invest', who: 'any', desc: 'Build (or raise a level of) a building you will own, with your own money or your institution\'s, where you are or next door. Its profit is yours: this is how merchants gain sway.',
        args: {
            province: { type: 'province', desc: 'where' }, building: { type: 'building', desc: 'what' },
            using: { type: 'enum', options: ['purse', 'institution'], optional: true, default: 'purse', desc: 'whose money' },
        },
        validate(world, actor, { province, building, using }) {
            const p = provOf(world, province);
            if (using === 'institution' && !ledInstitution(world, actor)) return 'you lead no institution';
            if (provOf(world, actor.location) && !near(world, actor.location, province, 1)) return 'you must be there or next door';
            if (p.owner >= 0 && p.controller !== p.owner) return `${pname(p)} is occupied`;
            const why = placeReason(p, building); if (why) return why;
            const owner = using === 'institution' ? { kind: 'inst', id: actor.institution } : { kind: 'char', id: actor.id };
            const lvl = nextLevel(p, building, owner); if (lvl > 5) return 'it is at its highest level';
            const cost = buildCost(building, lvl), have = funds(world, actor, using);
            return have < cost ? `it costs ${cost}; you have ${have}` : null;
        },
        apply(world, actor, { province, building, using }) {
            const p = provOf(world, province);
            const owner = using === 'institution' ? { kind: 'inst', id: actor.institution } : { kind: 'char', id: actor.id };
            const lvl = nextLevel(p, building, owner), cost = buildCost(building, lvl);
            pay(world, actor, using, cost); spendOnConstruction(world, p.id, cost);
            p.buildings ||= [];
            if (lvl === 1) p.buildings.push({ type: building, level: 1, owner, workers: 0, profit: 0 });
            else p.buildings.find((x) => x.type === building && sameOwner(x.owner, owner)).level = lvl;
            const who = using === 'institution' ? ledInstitution(world, actor).name : cname(actor);
            return [logEvent(world, 'invest', `${who} ${lvl === 1 ? 'builds a ' + building : 'raises its ' + building + ' to level ' + lvl} in ${pname(p)} for ${cost}.`, { who: [actor.id], provinces: [p.id], realms: p.owner >= 0 ? [p.owner] : [], data: { building, level: lvl, cost, owner } })];
        },
        options(world, actor) { const here = provOf(world, actor.location); return { province: here ? [here.id, ...(here.neighbors || [])] : [], building: BUILDING_TYPES }; },
    },
    petition: {
        label: 'Petition', who: 'any', desc: 'Ask someone (usually a ruler) for protection, gold, justice or a favour, in your own words. They grant or refuse it.',
        args: {
            character: { type: 'char', desc: 'whom you petition' },
            request: { type: 'enum', options: ['protection', 'gold', 'justice', 'favour'], desc: 'what you ask for' },
            text: { type: 'string', max: 280, desc: 'your petition, in your words' },
        },
        validate(world, actor, { character }) {
            if (character === actor.id) return 'you cannot petition yourself';
            if (pendingBetween(world, 'petition', actor.id, character)) return 'your petition is still waiting';
            return null;
        },
        apply(world, actor, { character, request, text }) {
            const t = charById(world, character);
            return propose(world, 'petition', actor.id, t.id, { request, text }, `${cname(actor)} petitions ${t.name} for ${request}: “${text}”`);
        },
        example(world, actor) { const r = world.realms.find((x) => x.alive && x.ruler !== actor.id && !pendingBetween(world, 'petition', actor.id, x.ruler)); return r ? { character: r.ruler, request: 'protection', text: 'I ask for your protection.' } : null; },
    },
    accept_proposal: {
        label: 'Accept', who: 'any', desc: 'Accept a proposal made to you (alliance, vassalage, peace, loan, service, tax farm, petition).',
        args: { proposal: { type: 'proposal', desc: 'which proposal' } },
        validate(world, actor, { proposal }) {
            const p = world.proposals.find((x) => x.id === proposal);
            if (p.to !== actor.id) return 'that proposal is not addressed to you';
            const h = PROPOSALS[p.kind]; if (!h) return 'unknown kind of proposal';
            return h.check(world, p);
        },
        apply(world, actor, { proposal }) {
            const p = world.proposals.find((x) => x.id === proposal);
            world.proposals = world.proposals.filter((x) => x !== p);
            const evs = PROPOSALS[p.kind].accept(world, p).filter(Boolean);
            touchRelation(world, p.from, p.to, 'friend', 3);
            return evs;
        },
        options(world, actor) { return { proposal: world.proposals.filter((p) => p.to === actor.id).map((p) => p.id) }; },
        example(world, actor) { for (const id of this.options(world, actor).proposal) if (!this.validate(world, actor, { proposal: id })) return { proposal: id }; return null; },
    },
    reject_proposal: {
        label: 'Refuse', who: 'any', desc: 'Refuse a proposal made to you.',
        args: { proposal: { type: 'proposal', desc: 'which proposal' } },
        validate(world, actor, { proposal }) { return world.proposals.find((x) => x.id === proposal).to === actor.id ? null : 'that proposal is not addressed to you'; },
        apply(world, actor, { proposal }) {
            const p = world.proposals.find((x) => x.id === proposal);
            world.proposals = world.proposals.filter((x) => x !== p);
            touchRelation(world, p.from, p.to, 'rival', p.kind === 'petition' ? -5 : -2);
            return [logEvent(world, 'proposal_rejected', `${cname(actor)} refuses ${cname(charById(world, p.from))}'s ${p.kind.replace('_', ' ')} proposal.`, { who: [actor.id, p.from], data: { proposal: p.id, kind: p.kind } })];
        },
        options(world, actor) { return COMMANDS.accept_proposal.options(world, actor); },
    },
};
const FOUND_COST = { merchant_house: 300, guild: 200, mercenary_company: 400 };

// ── who may issue a command ──
const WHO = {
    any: () => null,
    ruler: (world, a) => (rulerRealm(world, a.id) ? null : 'only the ruler of a realm can do this'),
    holder: (world, a) => (rulerRealm(world, a.id) || world.provinces.some((p) => p.holder === a.id) ? null : 'you hold no land'),
    landless: (world, a) => (isLandless(world, a.id) ? null : 'those who hold land stay with it'),
    leader: (world, a) => (ledInstitution(world, a) ? null : 'you lead no institution'),
    mercenary: (world, a) => (ledInstitution(world, a)?.kind === 'mercenary_company' ? null : 'you lead no mercenary company'),
};

// ── argument checking ──
const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o) && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
function checkId(world, kind, v, name) {
    if (!Number.isInteger(v)) return `${name} must be the id (a whole number) of a ${kind}`;
    switch (kind) {
    case 'province': return provOf(world, v) ? null : `there is no province ${v}`;
    case 'realm': { const r = realmById(world, v); return !r ? `there is no realm ${v}` : r.alive ? null : `${r.name} is no more`; }
    case 'char': { const c = charById(world, v); return !c ? `there is no character ${v}` : c.alive ? null : `${c.name} is dead`; }
    case 'army': return armyById(world, v) ? null : `there is no army ${v}`;
    case 'war': return warById(world, v) ? null : `there is no war ${v}`;
    case 'proposal': return world.proposals.some((p) => p.id === v) ? null : `there is no proposal ${v} (it may have lapsed)`;
    case 'institution': return instById(world, v) ? null : `there is no institution ${v}`;
    }
    return `unknown kind ${kind}`;
}
function checkArg(world, name, s, v, all) {
    switch (s.type) {
    case 'int':
        if (!Number.isInteger(v)) return `${name} must be a whole number`;
        if (s.min != null && v < s.min) return `${name} must be at least ${s.min}`;
        if (s.max != null && v > s.max) return `${name} must be at most ${s.max}`;
        return null;
    case 'string':
        if (typeof v !== 'string') return `${name} must be text`;
        if (!v.trim()) return `${name} must not be empty`;
        if (v.length > (s.max || 280)) return `${name} must be at most ${s.max || 280} characters`;
        return nameIsAllowed(v) ? null : `${name}: the Name is not written out here (house rule; hyphenate it)`;
    case 'enum': return typeof v === 'string' && s.options.includes(v) ? null : `${name} must be one of: ${s.options.join(', ')}`;
    case 'building': return typeof v === 'string' && Object.hasOwn(BUILDINGS, v) ? null : `${name} must be one of: ${BUILDING_TYPES.join(', ')}`;
    case 'entity': { const k = all[s.kindArg]; return checkId(world, k === 'char' ? 'char' : k === 'realm' ? 'realm' : 'institution', v, name); }
    default: return checkId(world, s.type, v, name);
    }
}
/** full check: shape, actor, authority, arguments, then the command's own rules. → {ok, reason, args (normalised)} */
export function validateCommand(world, cmd) {
    try {
        if (!isPlain(cmd)) return { ok: false, reason: 'a command must be an object {type, actor, args}' };
        const { type, actor: actorId } = cmd;
        if (typeof type !== 'string' || !Object.hasOwn(COMMANDS, type)) return { ok: false, reason: `unknown command type ${JSON.stringify(String(type)).slice(0, 60)}` };
        const def = COMMANDS[type];
        if (!Number.isInteger(actorId)) return { ok: false, reason: 'actor must be a character id' };
        const actor = charById(world, actorId);
        if (!actor) return { ok: false, reason: `there is no character ${actorId}` };
        if (!actor.alive) return { ok: false, reason: `${actor.name} is dead` };
        const raw = cmd.args === undefined ? {} : cmd.args;
        if (!isPlain(raw)) return { ok: false, reason: 'args must be an object' };
        for (const k of Object.keys(raw)) if (!Object.hasOwn(def.args, k)) return { ok: false, reason: `${type} takes no argument "${k}" (it takes: ${Object.keys(def.args).join(', ') || 'none'})` };
        const args = {};
        for (const [name, s] of Object.entries(def.args)) {
            const v = raw[name];
            if (v === undefined || (v === null && s.optional)) {
                if (s.optional) { args[name] = s.default ?? null; continue; }
                return { ok: false, reason: `${type} needs ${name} (${s.desc})` };
            }
            const why = checkArg(world, name, s, v, raw);
            if (why) return { ok: false, reason: why };
            args[name] = v;
        }
        const who = WHO[def.who](world, actor);
        if (who) return { ok: false, reason: who };
        const why = def.validate ? def.validate.call(def, world, actor, args) : null;
        if (why) return { ok: false, reason: why };
        return { ok: true, reason: null, args };
    } catch (e) {
        return { ok: false, reason: 'invalid command (' + (e && e.message ? e.message : 'error') + ')' };
    }
}
/** validate and carry out a command. Never throws. → {ok, reason, events} */
export function applyCommand(world, cmd) {
    const v = validateCommand(world, cmd);
    if (!v.ok) return { ok: false, reason: v.reason, events: [] };
    try {
        const actor = charById(world, cmd.actor);
        const events = COMMANDS[cmd.type].apply.call(COMMANDS[cmd.type], world, actor, v.args) || [];
        return { ok: true, reason: null, events: events.filter(Boolean) };
    } catch (e) {
        // a bug, not bad input: report it rather than crash the tick
        return { ok: false, reason: 'internal error: ' + (e && e.message ? e.message : String(e)), events: [] };
    }
}
/** schema of every command for documentation and LLM prompts (no world needed) */
export function describeCommands() {
    return Object.entries(COMMANDS).map(([type, d]) => ({ type, label: d.label, who: d.who, desc: d.desc, args: d.args }));
}
/**
 * the commands this character may issue now: [{type, label, who, desc, args, options?, example}]. `options` lists
 * candidate values for some arguments; `example` is a set of arguments that validates now. Only commands with at
 * least one valid example are listed.
 */
export function listCommands(world, actorId) {
    const actor = charById(world, actorId);
    if (!actor || !actor.alive) return [];
    const out = [];
    for (const [type, d] of Object.entries(COMMANDS)) {
        if (WHO[d.who](world, actor)) continue;
        let example = null;
        try { example = findExample(world, actor, type, d); } catch { example = null; }
        if (!example) continue;
        const entry = { type, label: d.label, who: d.who, desc: d.desc, args: d.args, example };
        if (d.options) { try { entry.options = d.options.call(d, world, actor); } catch { /* none */ } }
        out.push(entry);
    }
    return out;
}
function findExample(world, actor, type, d) {
    const ok = (args) => args && validateCommand(world, { type, actor: actor.id, args }).ok;
    if (d.example) { const a = d.example.call(d, world, actor); return ok(a) ? a : null; }
    // otherwise try options × small values
    const opts = d.options ? d.options.call(d, world, actor) : {};
    const names = Object.keys(d.args);
    const cand = names.map((n) => {
        const s = d.args[n];
        if (opts[n]) return opts[n];
        if (s.optional) return [undefined];
        if (s.type === 'int') return [s.min ?? 0];
        if (s.type === 'enum') return s.options;
        if (s.type === 'building') return BUILDING_TYPES;
        if (s.type === 'char') return world.characters.filter((c) => c.alive && c.id !== actor.id).slice(0, 40).map((c) => c.id);
        if (s.type === 'realm') return world.realms.filter((r) => r.alive).map((r) => r.id);
        if (s.type === 'province') return world.provinces.map((p) => p.id);
        return [];
    });
    let tries = 0;
    const rec = (i, acc) => {
        if (tries > 400) return null;
        if (i === names.length) { tries++; const a = {}; for (const [k, v] of Object.entries(acc)) if (v !== undefined) a[k] = v; return ok(a) ? a : null; }
        for (const v of cand[i]) { const r = rec(i + 1, { ...acc, [names[i]]: v }); if (r) return r; if (tries > 400) return null; }
        return null;
    };
    return rec(0, {});
}
