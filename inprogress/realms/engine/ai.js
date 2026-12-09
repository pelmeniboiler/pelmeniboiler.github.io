// The algorithmic AI: every character not in world.players decides, once a month, what commands to issue. It has no
// powers a player lacks: everything goes through validateCommand/applyCommand. Utility-based and staggered: armies
// and proposals every month; a realm's economy every three months; war plans every six; diplomacy once a year.
// Only commands that validate now are emitted; a few may still fail when applied, because characters earlier in the
// same month change the world first (sim.js applies the batch in order).

import { BUILDINGS, BUILDING_TYPES, CULTURE_TENETS, GOOD_INFO, GOODS, TERRAIN_INFO } from './defs.js';
import { rngOf } from './rng.js';
import * as war from './war.js';
import * as politics from './politics.js';
import * as economy from './economy.js';
import { validateCommand, PROPOSALS, placeReason, nextLevel, buildCost, fortCost, ledInstitution, isLandless, opinionOf } from './commands.js';

const { provOf, realmById, charById, rulerRealm } = war;
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const has = (c, t) => (c.traits || []).includes(t);

/** a realm's might: politics.realmPower if it exists, else war.militaryPower (cached per tick).
 * TODO: drop the fallback once politics exports realmPower. */
function power(ctx, realmId) {
    if (!ctx.power.has(realmId)) {
        const p = typeof politics.realmPower === 'function' ? num(politics.realmPower(ctx.world, realmId), NaN) : NaN;
        ctx.power.set(realmId, Number.isFinite(p) ? p : war.militaryPower(ctx.world, realmId));
    }
    return ctx.power.get(realmId);
}
const sidePower = (ctx, realmId) => power(ctx, realmId) + war.alliesOf(ctx.world, realmId).reduce((s, r) => s + power(ctx, r) * 0.6, 0);
function price(world, p, good) {
    const m = world.markets.find((x) => x.id === p.market);
    const i = GOODS.indexOf(good);
    return num(m?.prices?.[i], GOOD_INFO[good].base);
}
function popsIn(ctx, provId) { return ctx.pops.get(provId) || []; }

/** a rough yearly return per coin for building (or raising) this building here */
function buildingValue(ctx, p, type, realm) {
    const world = ctx.world, d = BUILDINGS[type];
    const existing = (p.buildings || []).filter((b) => b.type === type);
    let gross = 0;
    for (const [g, q] of Object.entries(d.out)) gross += q * price(world, p, g);
    for (const [g, q] of Object.entries(d.in)) gross -= q * price(world, p, g);
    const workers = popsIn(ctx, p.id).filter((x) => x.job === d.job).reduce((s, x) => s + x.size, 0);
    const already = existing.reduce((s, b) => s + num(b.level, 1), 0);
    let value = gross * (1 + Math.min(workers, 20) / 10) / (1 + already);
    for (const b of existing) if (num(b.profit) > 0) value = Math.max(value, num(b.profit) * 1.5);
    if (!Object.keys(d.out).length) {   // buildings that serve the state rather than trade
        if (type === 'market') value = num(p.urban) * 30;
        if (type === 'temple') value = num(p.unrest) > 30 ? 60 : 5;
        if (type === 'manor') value = num(p.control, 100) < 40 ? 50 : 5;
        if (type === 'barracks') value = realm && war.warsOf(world, realm.id).length ? 40 : 5;
        if (type === 'school') value = num(p.urban) * 10;
        if (!realm) value = type === 'market' ? value : 0;   // private investors want trade
    }
    return value * 12 / BUILDINGS[type].cost;
}
/** best building to put up with `budget` in these provinces for this owner: {province, building, cost} or null */
function bestBuild(ctx, provinces, owner, budget, realm, job = null) {
    let best = null;
    for (const p of provinces) {
        if (p.owner >= 0 && p.controller !== p.owner) continue;
        for (const type of BUILDING_TYPES) {
            if (job && BUILDINGS[type].job !== job) continue;
            if (placeReason(p, type)) continue;
            const lvl = nextLevel(p, type, owner); if (lvl > 5) continue;
            const cost = buildCost(type, lvl); if (cost > budget) continue;
            const v = buildingValue(ctx, p, type, realm) / lvl;
            if (v > 0.5 && (!best || v > best.v || (v === best.v && p.id < best.province))) best = { province: p.id, building: type, cost, v };
        }
    }
    return best;
}

// ── proposals ──
function answerProposals(ctx, c, emit) {
    const world = ctx.world;
    for (const p of world.proposals.filter((x) => x.to === c.id).sort((a, b) => a.id - b.id)) {
        if (p.turn === world.turn && p.from !== c.id && ctx.rng.chance(500)) continue;   // think about it a month
        const h = PROPOSALS[p.kind];
        let ok = h && !h.check(world, p) && wantsProposal(ctx, c, p);
        // one claim per thing per month: a company hired twice, a realm's peace made twice…
        const key = p.kind === 'service' ? 'inst:' + p.terms.inst : p.kind === 'peace' ? 'war:' + p.terms.war : p.kind === 'tax_farm' ? 'prov:' + p.terms.province : p.kind === 'vassalage' ? 'vassal:' + p.terms.vassal : p.kind === 'alliance' ? 'ally:' + [p.from, p.to].sort((a, b) => a - b).join('-') : null;
        if (ok && key) { if (ctx.claimed.has(key)) ok = false; else ctx.claimed.add(key); }
        emit({ type: ok ? 'accept_proposal' : 'reject_proposal', actor: c.id, args: { proposal: p.id } });
    }
}
function wantsProposal(ctx, c, p) {
    const world = ctx.world, t = p.terms || {};
    const op = opinionOf(world, c.id, p.from);
    const me = rulerRealm(world, c.id);
    switch (p.kind) {
    case 'alliance': {
        const them = rulerRealm(world, p.from); if (!me || !them) return false;
        if (war.alliesOf(world, me.id).length >= 3) return false;
        if (war.enemiesOf(world, them.id).some((e) => war.areAllied(world, me.id, e))) return false;
        const threatened = war.warsOf(world, me.id).length > 0;
        return op + (threatened ? 20 : 0) + (power(ctx, them.id) > power(ctx, me.id) ? 10 : 0) >= 0;
    }
    case 'vassalage': {
        const v = realmById(world, t.vassal), o = realmById(world, t.overlord);
        if (me?.id === o?.id) return !war.warsOf(world, v.id).some((w) => !war.sideOf(w, o.id));   // a new vassal, unless it brings strange wars
        const w = war.warBetween(world, v.id, o.id);
        return power(ctx, o.id) > 3 * power(ctx, v.id) && op > -30 && !w && !has(c, 'ambitious');
    }
    case 'peace': {
        const w = war.warById(world, t.war); if (!w || !me) return false;
        const mySide = war.sideOf(w, me.id);
        const myScore = mySide === 'attacker' ? w.score : -w.score;
        const months = world.turn - w.start;
        if (t.terms === 'concede') return true;
        if (t.terms === 'white') return myScore < 25 || months > 60;
        return myScore <= -Math.floor(war.peaceThreshold(world, w) / 2);
    }
    case 'loan': {
        if (me) return num(me.treasury) < 300 && t.interest <= 25;
        return num(c.wealth) < 100 && t.interest <= 20;
    }
    case 'service': {
        const inst = war.instById(world, t.inst);
        const fair = war.fairPay(war.companyMen(inst));
        if (inst?.leader === c.id) return t.price >= Math.floor(fair * 0.8);
        if (!me) return false;
        return war.warsOf(world, me.id).length > 0 && t.price <= fair * 1.5 && t.price * 4 <= num(me.treasury);
    }
    case 'tax_farm': {
        const prov = provOf(world, t.province);
        const stats = typeof economy.provinceStats === 'function' ? economy.provinceStats(world, t.province) : null;
        const yearly = num(stats?.tax) > 0 ? num(stats.tax) * 12 : popsIn(ctx, t.province).reduce((s, x) => s + x.size, 0) * num(realmById(world, prov?.owner)?.taxRate, 10) / 10;
        const wealth = t.buyer.kind === 'char' ? num(charById(world, t.buyer.id)?.wealth) : num(war.instById(world, t.buyer.id)?.wealth);
        return t.price <= yearly * 3 && wealth - t.price >= 100;
    }
    case 'petition': {
        if (t.request === 'protection') return op >= -10;
        if (t.request === 'gold') return op > 10 && (num(me?.treasury) > 1000 || num(c.wealth) > 1000);
        return op >= 0;
    }
    }
    return false;
}

// ── rulers ──
function rulerAI(ctx, c, realm, emit) {
    const world = ctx.world, turn = world.turn, rng = ctx.rng;
    const budget = { coin: num(realm.treasury) };
    const spend = (cmd, cost) => { if (cost > budget.coin) return false; if (emit(cmd)) { budget.coin -= cost; return true; } return false; };
    const wars = war.warsOf(world, realm.id);
    const enemies = war.enemiesOf(world, realm.id);

    // war: peace offers, levies, armies
    if (wars.length) {
        for (const w of wars) {
            if (w.attacker !== realm.id && w.defender !== realm.id) continue;
            if ((turn + c.id) % 3) continue;
            const side = w.attacker === realm.id ? 'attacker' : 'defender';
            const myScore = side === 'attacker' ? w.score : -w.score;
            const months = turn - w.start;
            const foe = realmById(world, side === 'attacker' ? w.defender : w.attacker);
            const foeIsPlayer = !war.isAI(world, foe.ruler);
            let terms = null;
            if (myScore <= -30 && (foeIsPlayer || months > 24)) terms = 'concede';
            else if (myScore >= 40 && foeIsPlayer) terms = 'demand';
            else if (months > 36 && Math.abs(w.score) < 15) terms = 'white';
            if (terms) emit({ type: 'offer_peace', actor: c.id, args: { war: w.id, terms } });
        }
        raiseLevies(ctx, c, realm, budget, enemies, 4);
        commandArmies(ctx, c, realm, enemies, wars, emit);
        if ((turn + c.id) % 4 === 0 && budget.coin > 600) {
            for (const inst of world.institutions) {
                if (inst.kind !== 'mercenary_company' || war.isEmployed(inst)) continue;
                const men = war.companyMen(inst); if (men < 200) continue;
                const fair = war.fairPay(men);
                if (fair * 6 > budget.coin || ctx.claimed.has('inst:' + inst.id)) continue;
                if (world.proposals.some((p) => p.kind === 'service' && p.terms.inst === inst.id)) continue;
                ctx.claimed.add('inst:' + inst.id);
                if (spend({ type: 'hire_company', actor: c.id, args: { institution: inst.id, months: 12, price: fair } }, fair * 3)) break;
            }
        }
    } else {
        // at peace: send the levies home
        for (const a of world.armies.filter((x) => x.realm === realm.id).sort((x, y) => x.id - y.id)) emit({ type: 'disband_army', actor: c.id, args: { army: a.id } });
    }

    // the economy, every three months
    if ((turn + c.id) % 3 === 0) {
        // TODO: economy.realmStats is in the contract but not exported yet; realm.income/expenses stand in until then
        const stats = typeof economy.realmStats === 'function' ? economy.realmStats(world, realm.id) : null;
        const mine = world.provinces.filter((p) => p.owner === realm.id);
        const unrest = mine.length ? mine.reduce((s, p) => s + num(p.unrest), 0) / mine.length : 0;
        const income = num(stats?.income, num(realm.income)), expenses = num(stats?.expenses, num(realm.expenses));
        if ((turn + c.id) % 6 === 0) {
            let rate = realm.taxRate;
            const greedy = has(c, 'greedy') ? 5 : has(c, 'generous') ? -5 : 0;
            const months = num(realm.treasury) / Math.max(1, expenses, income / 2);   // how long the treasury would last
            if (unrest > 45 + greedy) rate -= 2;
            else if ((months < 6 || income < expenses) && unrest < 25 + greedy && months < 24) rate += 2;
            else if (unrest < 10 && rate < 12 + greedy) rate += 1;
            else if (months > 36 && unrest > 15 - greedy) rate -= 1;
            rate = clamp(rate, 3, 35);
            if (rate !== realm.taxRate) emit({ type: 'set_tax', actor: c.id, args: { rate } });
        }
        const reserve = wars.length ? 500 : 250;
        if (budget.coin > reserve) {
            const pick = bestBuild(ctx, mine, { kind: 'realm', id: realm.id }, budget.coin - reserve, realm);
            if (pick) spend({ type: 'build', actor: c.id, args: { province: pick.province, building: pick.building } }, pick.cost);
        }
        // walls on the border with a strong neighbour
        if (budget.coin > reserve + 300 && rng.chance(200)) {
            const border = mine.filter((p) => p.controller === realm.id && num(p.fort) < 2 && (p.neighbors || []).some((n) => { const q = provOf(world, n); return q && q.owner >= 0 && q.owner !== realm.id && power(ctx, q.owner) > power(ctx, realm.id); }));
            const p = border.sort((a, b) => num(b.urban) - num(a.urban) || a.id - b.id)[0];
            if (p) spend({ type: 'fortify', actor: c.id, args: { province: p.id } }, fortCost(num(p.fort)));
        }
        // repay the realm's debts when flush
        for (const d of world.relations.filter((r) => r.a === c.id && r.type === 'debt' && num(r.owed) > 0)) {
            const amt = Math.min(d.owed, Math.floor((budget.coin - reserve) / 2));
            if (amt > 0) spend({ type: 'repay', actor: c.id, args: { to: d.b, amount: amt } }, amt);
        }
    }

    // war plans, every six months
    if (!wars.length && realm.overlord < 0 && (turn + c.id * 7) % 6 === 0) planWar(ctx, c, realm, budget, emit);

    // diplomacy, once a year
    if ((turn + c.id) % 12 === 5) {
        const allies = war.alliesOf(world, realm.id);
        if (allies.length < 2) {
            const cands = neighbourRealms(world, realm.id, 2).filter((r) => !allies.includes(r) && !war.isAtWar(world, realm.id, r) && realmById(world, r).overlord < 0);
            let best = null, bestOp = -Infinity;
            for (const r of cands) { const o = opinionOf(world, c.id, realmById(world, r).ruler); if (o > bestOp || (o === bestOp && r < best)) { bestOp = o; best = r; } }
            if (best != null && bestOp >= -5 && !ctx.claimed.has('ally:' + [c.id, realmById(world, best).ruler].sort((a, b) => a - b).join('-'))) emit({ type: 'propose_alliance', actor: c.id, args: { realm: best } });
        }
        // a weak realm under a strong neighbour's shadow may seek its protection
        if (realm.overlord < 0 && !wars.length) {
            const big = neighbourRealms(world, realm.id, 1).filter((r) => realmById(world, r).overlord < 0 && power(ctx, r) > 4 * power(ctx, realm.id));
            const r = big.find((x) => opinionOf(world, c.id, realmById(world, x).ruler) > 10);
            if (r != null && has(c, 'content')) emit({ type: 'offer_vassalage', actor: c.id, args: { realm: r } });
        }
        // grant a far province to a courtier when there is too much to govern alone
        const held = world.provinces.filter((p) => p.owner === realm.id && p.holder === c.id && p.id !== realm.capital);
        if (held.length > 6) {
            const courtier = world.characters.find((x) => x.alive && x.realm === realm.id && x.role === 'courtier' && !rulerRealm(world, x.id) && !world.provinces.some((p) => p.holder === x.id));
            if (courtier) {
                const cap = provOf(world, realm.capital);
                const far = held.sort((a, b) => (cap ? hexD(world, b, cap) - hexD(world, a, cap) : 0) || a.id - b.id)[0];
                emit({ type: 'grant_province', actor: c.id, args: { province: far.id, character: courtier.id } });
            }
        }
    }
}
function hexD(world, a, b) { const m = world.map; const [ax, ay] = [a.center % m.w, Math.floor(a.center / m.w)], [bx, by] = [b.center % m.w, Math.floor(b.center / m.w)]; return Math.abs(ax - bx) + Math.abs(ay - by); }
/** realms whose land lies within `hops` provinces of this realm's */
function neighbourRealms(world, realmId, hops = 1) {
    let frontier = new Set(world.provinces.filter((p) => p.owner === realmId).map((p) => p.id));
    const seen = new Set(frontier), out = new Set();
    for (let h = 0; h < hops; h++) {
        const next = new Set();
        for (const id of frontier) for (const n of [...(provOf(world, id)?.neighbors || []), ...(provOf(world, id)?.seaNeighbors || [])]) {
            if (seen.has(n)) continue; seen.add(n); next.add(n);
            const q = provOf(world, n); if (q && q.owner >= 0 && q.owner !== realmId && realmById(world, q.owner)?.alive) out.add(q.owner);
        }
        frontier = next;
    }
    return [...out].sort((a, b) => a - b);
}
function planWar(ctx, c, realm, budget, emit) {
    const world = ctx.world, rng = ctx.rng;
    let chance = 180;
    if (has(c, 'ambitious')) chance += 150; if (has(c, 'wrathful')) chance += 80; if (has(c, 'brave')) chance += 40;
    if (has(c, 'content')) chance -= 120; if (has(c, 'craven')) chance -= 80; if (has(c, 'just')) chance -= 40; if (has(c, 'patient')) chance -= 30;
    const cul = world.cultures.find((x) => x.id === realm.culture);
    for (const t of cul?.tenets || []) chance += num(CULTURE_TENETS[t]?.expansion) * 3 + num(CULTURE_TENETS[t]?.attack) * 2;
    if (!rng.chance(clamp(chance, 30, 700))) return;
    const mine = power(ctx, realm.id);
    let best = null;
    for (const r of neighbourRealms(world, realm.id, 1)) {
        const t = realmById(world, r);
        if (ctx.claimed.has('ally:' + [c.id, realmById(world, r).ruler].sort((a, b) => a - b).join('-'))) continue;
        if (war.hasTruce(world, realm.id, r) || war.areAllied(world, realm.id, r) || war.vassalTie(world, realm.id, r) || war.isAtWar(world, realm.id, r)) continue;
        const ratio = mine / Math.max(1, sidePower(ctx, r));
        if (ratio < 1.25) continue;
        // the province to claim: theirs, next to ours, in land our people love
        let goal = null, gScore = -Infinity;
        for (const p of world.provinces) {
            if (p.owner !== r) continue;
            if (!(p.neighbors || []).some((n) => provOf(world, n)?.owner === realm.id)) continue;
            const tl = TERRAIN_INFO[p.terrain]?.label;
            let s = 10 + num(p.urban) * 6 + (p.resources || []).length * 4 - num(p.fort) * 6 - num(TERRAIN_INFO[p.terrain]?.defence) / 5;
            for (const tn of cul?.tenets || []) s += num(CULTURE_TENETS[tn]?.terrain?.[tl]);
            if (p.id === t.capital) s -= 8;
            if (s > gScore || (s === gScore && p.id < goal)) { gScore = s; goal = p.id; }
        }
        if (goal == null) continue;
        const score = ratio * 10 + gScore - opinionOf(world, c.id, t.ruler) / 5;
        if (!best || score > best.score) best = { realm: r, goal, ratio, score };
    }
    if (!best) return;
    const t = realmById(world, best.realm);
    let args = { realm: best.realm, goal: 'conquer', province: best.goal };
    if (best.ratio > 3 && t.overlord < 0 && rng.chance(300)) args = { realm: best.realm, goal: 'vassalize' };
    else if (rng.chance(120)) args = { realm: best.realm, goal: 'tribute' };
    if (emit({ type: 'declare_war', actor: c.id, args })) raiseLevies(ctx, c, realm, budget, [best.realm], 6);
}
/** call up men in the provinces that can give the most, keeping some coin */
function raiseLevies(ctx, c, realm, budget, enemies, maxProvinces) {
    const world = ctx.world;
    const caps = [];
    for (const p of world.provinces) {
        if (p.owner !== realm.id || p.controller !== realm.id) continue;
        const cap = war.levyCapacity(world, p.id, realm.id, popsIn(ctx, p.id));
        if (cap >= 200) caps.push({ id: p.id, cap });
    }
    caps.sort((a, b) => b.cap - a.cap || a.id - b.id);
    for (const { id, cap } of caps.slice(0, maxProvinces)) {
        // a margin: other commands this month (a tax, a slight) may lower compliance before this one is applied
        const size = Math.min(Math.floor(cap * 0.85 / 100) * 100, Math.floor((budget.coin - 150) / war.WAR.RAISE_COST) * 100);
        if (size < 200) break;
        const cmd = { type: 'raise_levy', actor: c.id, args: { province: id, size } };
        if (ctx.emit(cmd)) budget.coin -= war.raiseCost(size);
    }
}
const strength = (a) => a.size * clamp(num(a.morale), 10, 100) / 100;
function commandArmies(ctx, c, realm, enemies, wars, emit) {
    const world = ctx.world;
    const mine = world.armies.filter((a) => a.realm === realm.id).sort((a, b) => b.size - a.size || a.id - b.id);
    if (!mine.length) return;
    // fold idle levies standing together into one
    const gone = new Set();
    const byProv = new Map();
    for (const a of mine) if (!a.mercenary && !(a.path || []).length) { if (!byProv.has(a.province)) byProv.set(a.province, []); byProv.get(a.province).push(a); }
    for (const [, group] of [...byProv].sort((x, y) => x[0] - y[0])) {
        if (group.length < 2) continue;
        for (const a of group.slice(1)) if (emit({ type: 'merge_armies', actor: c.id, args: { army: a.id, into: group[0].id } })) gone.add(a.id);
    }
    const enemyArmies = world.armies.filter((a) => enemies.includes(a.realm));
    const access = war.accessSet(world, realm.id);
    // what to take: the war goal above all, then land of ours they hold, then their land
    const weight = new Map();
    for (const w of wars) {
        const side = war.sideOf(w, realm.id);
        const foes = war.sideRealms(w, side === 'attacker' ? 'defender' : 'attacker');
        const friends = war.sideRealms(w, side);
        for (const p of world.provinces) {
            if (friends.includes(p.owner) && foes.includes(p.controller)) weight.set(p.id, Math.max(weight.get(p.id) || 0, 35));
            else if (foes.includes(p.owner) && foes.includes(p.controller)) {
                let wt = 5;
                if (side === 'attacker' && w.goal?.type === 'conquer' && w.goal.province === p.id) wt = 60;
                else if (p.owner === w.defender && realmById(world, w.defender)?.capital === p.id) wt = side === 'attacker' && w.goal?.type !== 'conquer' ? 40 : 12;
                weight.set(p.id, Math.max(weight.get(p.id) || 0, wt));
            }
        }
    }
    const main = mine.find((a) => !gone.has(a.id) && !a.mercenary) || mine[0];
    for (const a of mine) {
        if (gone.has(a.id)) continue;
        if ((a.path || []).length) continue;
        const here = provOf(world, a.province);
        const besieging = here && enemies.includes(here.controller) && !enemyArmies.some((e) => e.province === here.id);
        const { dist } = war.distanceMap(world, a.province, realm.id, 12);
        const s = strength(a);
        // danger: a much stronger enemy close by → fall back on the main army or the capital
        const danger = enemyArmies.some((e) => dist.has(e.province) && dist.get(e.province) <= 20 && strength(e) > 1.5 * s);
        if (danger) {
            const refuge = a !== main && main && dist.has(main.province) ? main.province : realm.capital;
            if (refuge !== a.province && dist.has(refuge)) { emit({ type: 'move_army', actor: c.id, args: { army: a.id, to: refuge } }); continue; }
        }
        if (besieging && !danger) continue;   // keep at the siege
        // a small band joins the main army first
        if (a !== main && !a.mercenary && main && a.size < main.size / 2 && dist.has(main.province) && main.province !== a.province) {
            emit({ type: 'move_army', actor: c.id, args: { army: a.id, to: main.province } }); continue;
        }
        let best = null, bestScore = Infinity;
        for (const e of enemyArmies) {
            if (!dist.has(e.province) || strength(e) > s * 1.1) continue;
            const sc = dist.get(e.province) - 25;
            if (sc < bestScore || (sc === bestScore && e.province < best)) { bestScore = sc; best = e.province; }
        }
        for (const [pid, wt] of weight) {
            if (!dist.has(pid) || !access.has(provOf(world, pid).owner)) continue;
            const guarded = enemyArmies.filter((e) => e.province === pid).reduce((t, e) => t + strength(e), 0);
            if (guarded > s * 1.1) continue;
            const sc = dist.get(pid) - wt;
            if (sc < bestScore || (sc === bestScore && pid < best)) { bestScore = sc; best = pid; }
        }
        if (best != null && best !== a.province) emit({ type: 'move_army', actor: c.id, args: { army: a.id, to: best } });
    }
}

// ── everyone else ──
function vassalAI(ctx, c, emit) {
    const world = ctx.world;
    if ((world.turn + c.id) % 6) return;
    const held = world.provinces.filter((p) => p.holder === c.id);
    const reserve = 150;
    if (num(c.wealth) > reserve + 60) {
        const pick = bestBuild(ctx, held, { kind: 'char', id: c.id }, num(c.wealth) - reserve, null);
        if (pick) emit({ type: 'build', actor: c.id, args: { province: pick.province, building: pick.building } });
    }
}
function merchantAI(ctx, c, emit) {
    const world = ctx.world, rng = ctx.rng;
    if ((world.turn + c.id) % 3) return;
    const inst = ledInstitution(world, c);
    const useInst = inst && (inst.kind === 'merchant_house' || inst.kind === 'guild');
    const purse = useInst ? num(inst.wealth) : num(c.wealth);
    const here = provOf(world, c.location);
    const reserve = 200;
    let acted = false;
    if (here && purse > reserve + 60) {
        const near = [here, ...(here.neighbors || []).map((n) => provOf(world, n)).filter(Boolean)];
        const owner = useInst ? { kind: 'inst', id: inst.id } : { kind: 'char', id: c.id };
        let pick = bestBuild(ctx, near, owner, purse - reserve, null);
        if (pick && inst?.kind === 'guild' && inst.job && BUILDINGS[pick.building].job !== inst.job) {
            // a guild builds for its own trade if it can
            const own = bestBuild(ctx, near, owner, purse - reserve, null, inst.job);
            if (own) pick = own;
        }
        if (pick) acted = emit({ type: 'invest', actor: c.id, args: { province: pick.province, building: pick.building, ...(useInst ? { using: 'institution' } : {}) } });
    }
    // lend to a ruler short of coin
    if (!acted && num(c.wealth) > 700 && rng.chance(300)) {
        const realm = here ? realmById(world, here.owner) : null;
        if (realm?.alive && num(realm.treasury) < 200 && realm.ruler !== c.id) acted = emit({ type: 'lend', actor: c.id, args: { to: realm.ruler, amount: 300, interest: has(c, 'greedy') ? 25 : 15 } });
    }
    if (!acted && !inst && c.role === 'merchant' && num(c.wealth) > 700 && here) acted = emit({ type: 'found_institution', actor: c.id, args: { kind: 'merchant_house', province: here.id } });
    if (!acted && isLandless(world, c.id) && here && rng.chance(120)) {
        // go where trade is: the most urban province nearby
        const opts = (here.neighbors || []).map((n) => provOf(world, n)).filter(Boolean).sort((a, b) => num(b.urban) - num(a.urban) || a.id - b.id);
        if (opts[0]) emit({ type: 'move', actor: c.id, args: { province: opts[0].id } });
    }
}
function mercenaryAI(ctx, c, emit) {
    const world = ctx.world;
    const inst = ledInstitution(world, c);
    if ((world.turn + c.id) % 2) return;
    if (!inst) {
        const here = provOf(world, c.location);
        if (here && num(c.wealth) >= 450) emit({ type: 'found_institution', actor: c.id, args: { kind: 'mercenary_company', province: here.id } });
        return;
    }
    if (inst.kind !== 'mercenary_company') return;
    const men = war.companyMen(inst);
    if (!war.isEmployed(inst) && men < 1500 && num(inst.wealth) >= 300) emit({ type: 'recruit', actor: c.id, args: { size: Math.min(500, Math.floor((num(inst.wealth) - 100) / 100) * 100, 5000 - men) } });
    if (war.isEmployed(inst) || men < 100) return;
    // offer the company to a realm at war that can pay
    const fair = war.fairPay(men);
    const cands = world.realms.filter((r) => r.alive && war.warsOf(world, r.id).length && num(r.treasury) >= fair * 4 && r.ruler !== c.id)
        .sort((a, b) => num(b.treasury) - num(a.treasury) || a.id - b.id);
    if (ctx.claimed.has('inst:' + inst.id) || world.proposals.some((p) => p.kind === 'service' && p.terms.inst === inst.id)) return;
    if (cands[0]) emit({ type: 'offer_service', actor: c.id, args: { realm: cands[0].id, months: 12, price: fair } });
}
function communityAI(ctx, c, emit) {
    const world = ctx.world;
    if ((world.turn + c.id) % 24 !== 0) return;
    const here = provOf(world, c.location);
    const realm = realmById(world, here?.owner ?? c.realm);
    if (!realm?.alive || realm.ruler === c.id) return;
    if (world.relations.some((r) => r.a === c.id && r.b === realm.ruler && r.type === 'protection')) return;
    const inst = ledInstitution(world, c);
    emit({ type: 'petition', actor: c.id, args: { character: realm.ruler, request: 'protection', text: `${inst ? 'The ' + inst.name : 'My people'} ask${inst ? '' : ''} the protection of ${realm.name}.` } });
}
function wandererAI(ctx, c, emit) {
    const world = ctx.world, rng = ctx.rng;
    const here = provOf(world, c.location);
    if (c.role === 'adventurer' && isLandless(world, c.id) && here && (world.turn + c.id) % 4 === 0 && rng.chance(500)) {
        const n = here.neighbors || [];
        if (n.length) emit({ type: 'move', actor: c.id, args: { province: n[rng.int(n.length)] } });
    }
    if ((world.turn + c.id) % 12 === 7) {
        // make a friend: the ruler of the land one lives in, or someone in the same place
        const realm = realmById(world, here?.owner ?? -1);
        const target = realm?.alive && realm.ruler !== c.id ? realm.ruler : world.characters.find((x) => x.alive && x.id !== c.id && x.location === c.location)?.id;
        if (target != null) emit({ type: 'befriend', actor: c.id, args: { character: target } });
    }
}
function repayDebts(ctx, c, emit) {
    const world = ctx.world;
    if ((world.turn + c.id) % 6 !== 3 || rulerRealm(world, c.id)) return;
    for (const d of world.relations.filter((r) => r.a === c.id && r.type === 'debt' && num(r.owed) > 0)) {
        const amt = Math.min(d.owed, Math.floor((num(c.wealth) - 100) / 2));
        if (amt > 0) emit({ type: 'repay', actor: c.id, args: { to: d.b, amount: amt } });
    }
}

/** how many commands the last aiTick emitted, and how many it considered and dropped as invalid (for tests) */
export const lastStats = { emitted: 0, dropped: 0 };
/** the month's commands for every character the AI runs */
export function aiTick(world) {
    const ctx = { world, rng: rngOf(world), power: new Map(), pops: new Map(), claimed: new Set(), stats: { emitted: 0, dropped: 0 } };
    for (const p of world.pops) { if (!ctx.pops.has(p.province)) ctx.pops.set(p.province, []); ctx.pops.get(p.province).push(p); }
    const out = [];
    ctx.emit = (cmd) => {
        const v = validateCommand(world, cmd);
        if (!v.ok) { ctx.stats.dropped++; return false; }
        ctx.stats.emitted++; out.push(cmd); return true;
    };
    for (const c of world.characters.slice().sort((a, b) => a.id - b.id)) {
        if (!c.alive || world.players.includes(c.id)) continue;
        answerProposals(ctx, c, ctx.emit);
        const realm = rulerRealm(world, c.id);
        if (realm) { rulerAI(ctx, c, realm, ctx.emit); continue; }
        if (world.provinces.some((p) => p.holder === c.id)) { vassalAI(ctx, c, ctx.emit); repayDebts(ctx, c, ctx.emit); continue; }
        const inst = ledInstitution(world, c);
        if (inst?.kind === 'mercenary_company' || c.role === 'mercenary') mercenaryAI(ctx, c, ctx.emit);
        else if (inst?.kind === 'merchant_house' || inst?.kind === 'guild' || c.role === 'merchant' || c.role === 'guildmaster') merchantAI(ctx, c, ctx.emit);
        else if (inst?.kind === 'community' || c.role === 'community_head') communityAI(ctx, c, ctx.emit);
        else wandererAI(ctx, c, ctx.emit);
        repayDebts(ctx, c, ctx.emit);
    }
    lastStats.emitted = ctx.stats.emitted; lastStats.dropped = ctx.stats.dropped;
    return out;
}
