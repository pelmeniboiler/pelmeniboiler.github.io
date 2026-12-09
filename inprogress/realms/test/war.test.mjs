// War: a two-realm fixture (a line of provinces) through declaration, battle, siege, occupation and peace;
// determinism; Monte-Carlo sanity of battles; mercenaries, truces, exhaustion, a realm's fall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, newId, serialize } from '../engine/state.js';
import { TERRAIN } from '../engine/defs.js';
import { Rng } from '../engine/rng.js';
import * as war from '../engine/war.js';
import { applyCommand } from '../engine/commands.js';

/** a line of `n` provinces, realm 0 west (0..n/2-1, capital 0), realm 1 east (capital n-1) */
export function fixture({ n = 8, seed = 'war', terrain = TERRAIN.PLAINS } = {}) {
    const world = createWorld({ seed, w: 16, h: 4 });
    for (let i = 0; i < n; i++) {
        world.provinces.push({ id: i, name: 'P' + i, tiles: [i], center: i, neighbors: [i - 1, i + 1].filter((x) => x >= 0 && x < n), terrain, coastal: false, river: false,
            resources: [], urban: i === 0 || i === n - 1 ? 1 : 0, owner: i < n / 2 ? 0 : 1, holder: -1, controller: i < n / 2 ? 0 : 1, market: -1, buildings: [],
            control: 80, unrest: 10, devastation: 0, fort: 0, garrison: 0, taxCollector: null });
    }
    world.cultures.push({ id: 0, name: 'West', parent: -1, language: 0, tenets: [], homeland: 0, pattern: 0 }, { id: 1, name: 'East', parent: -1, language: 0, tenets: [], homeland: n - 1, pattern: 1 });
    world.religions.push({ id: 0, name: 'Faith', parent: -1, tenets: [], holySite: 0, pattern: 0 });
    const ch = (o) => { const c = { id: newId(world), name: 'C' + world.nextId, born: -360, alive: true, died: null, culture: 0, religion: 0, languages: [], traits: [],
        skills: { diplomacy: 10, martial: 10, stewardship: 10, intrigue: 10, learning: 10 }, wealth: 500, prestige: 0, location: 0, realm: -1, role: 'courtier', titles: [], institution: -1, heir: -1, family: 'F', ...o }; world.characters.push(c); return c; };
    const r0 = ch({ role: 'ruler', realm: 0, location: 0 }), r1 = ch({ role: 'ruler', realm: 1, location: n - 1, culture: 1 });
    world.realms.push({ id: 0, name: 'Westland', ruler: r0.id, capital: 0, culture: 0, religion: 0, treasury: 5000, income: 100, expenses: 0, taxRate: 10, tariff: 5, overlord: -1, tribute: 0, pattern: 0, alive: true, founded: 0 });
    world.realms.push({ id: 1, name: 'Eastland', ruler: r1.id, capital: n - 1, culture: 1, religion: 0, treasury: 5000, income: 100, expenses: 0, taxRate: 10, tariff: 5, overlord: -1, tribute: 0, pattern: 1, alive: true, founded: 0 });
    for (const p of world.provinces) { const r = world.realms[p.owner]; p.holder = r.ruler; world.characters.find((c) => c.id === r.ruler).titles.push(p.id); }
    for (const p of world.provinces) for (const [job, size] of [['farmer', 150], ['herder', 30], ['artisan', 10], ['noble', 3]]) {
        const culture = p.owner;
        world.pops.push({ id: newId(world), province: p.id, culture, religion: 0, job, size, wealth: 10, income: 0, needsMet: 80, literacy: 10, loyalty: 60, militancy: 10 });
    }
    return { world, r0, r1 };
}
const army = (world, realm, province, size, extra = {}) => {
    const a = { id: newId(world), realm, commander: -1, province, size, morale: 100, path: [], mercenary: false, company: -1, home: province, levy: [], raised: size, progress: 0, siege: 0, siegeProv: -1, name: 'A', ...extra };
    world.armies.push(a); return a;
};
const run = (world, months) => { for (let i = 0; i < months; i++) { war.warTick(world); world.turn++; } };

test('a war from declaration to a ceded province', () => {
    const { world, r0, r1 } = fixture();
    let res = applyCommand(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'conquer', province: 5 } });
    assert.ok(res.ok, res.reason);
    const w = world.wars[0];
    assert.equal(w.goal.province, 5);
    res = applyCommand(world, { type: 'raise_levy', actor: r0.id, args: { province: 1, size: 1500 } });
    assert.ok(res.ok, res.reason);
    const big = world.armies[0];
    assert.equal(big.size, 1500);
    const small = army(world, 1, 4, 300);
    assert.ok(applyCommand(world, { type: 'move_army', actor: r0.id, args: { army: big.id, to: 5 } }).ok);
    assert.deepEqual(big.path, [2, 3, 4, 5]);
    run(world, 3);
    assert.equal(big.province, 4);
    assert.ok(world.events.some((e) => e.kind === 'battle'), 'the armies met');
    assert.ok(!world.armies.includes(small) || small.province !== 4, 'the beaten army retreated or died');
    run(world, 8);
    assert.equal(big.province, 5);
    assert.equal(world.provinces[5].controller, 0, 'occupied');
    assert.ok(world.events.some((e) => e.kind === 'occupation'));
    run(world, 40);
    assert.equal(world.wars.length, 0, 'peace was made');
    const peace = world.events.find((e) => e.kind === 'peace');
    assert.match(peace.text, /cedes P5/);
    assert.equal(world.provinces[5].owner, 0);
    assert.equal(world.provinces[5].holder, r0.id);
    assert.ok(r0.titles.includes(5) && !r1.titles.includes(5));
    for (const p of world.provinces) assert.equal(p.controller, p.owner, 'controllers reset');
    assert.ok(war.hasTruce(world, 0, 1));
    assert.equal(applyCommand(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'tribute' } }).ok, false, 'truce holds');
});

test('determinism: same world, same orders, same result', () => {
    const go = () => {
        const { world, r0 } = fixture({ seed: 'det' });
        applyCommand(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'vassalize' } });
        applyCommand(world, { type: 'raise_levy', actor: r0.id, args: { province: 0, size: 1000 } });
        applyCommand(world, { type: 'move_army', actor: r0.id, args: { army: world.armies[0].id, to: 7 } });
        army(world, 1, 6, 900);
        run(world, 30);
        return serialize(world);
    };
    assert.equal(go(), go());
});

test('battles: the bigger army usually wins; terrain defence matters', () => {
    const trial = (sizeA, sizeD, terrain, n = 600) => {
        let wins = 0; const rng = new Rng([1, 2, 3, 4]);
        for (let i = 0; i < n; i++) {
            const { world } = fixture({ terrain });
            world.wars.push({ id: 999, attacker: 0, defender: 1, attackerAllies: [], defenderAllies: [], goal: { type: 'tribute' }, score: 0, start: 0, battleScore: 0, ticking: 0 });
            const a = army(world, 0, 4, sizeA), d = army(world, 1, 4, sizeD);
            if (war.resolveBattle(world, world.provinces[4], [a], [d], rng).winner === 'attackers') wins++;
        }
        return wins / n;
    };
    assert.ok(trial(2000, 1000, TERRAIN.PLAINS) > 0.9, 'twice the men wins on open ground');
    assert.ok(trial(1300, 1000, TERRAIN.PLAINS) > 0.7);
    const even = trial(1000, 1000, TERRAIN.PLAINS);
    assert.ok(even > 0.3 && even < 0.7, 'an even fight is a coin toss: ' + even);
    assert.ok(trial(1000, 1000, TERRAIN.MOUNTAINS) < 0.1, 'defenders hold mountains');
    assert.ok(trial(1300, 1000, TERRAIN.MOUNTAINS) < trial(1300, 1000, TERRAIN.PLAINS), 'terrain helps the defender');
});

test('battle losses, retreat and war score', () => {
    const { world } = fixture();
    world.wars.push({ id: 999, attacker: 0, defender: 1, attackerAllies: [], defenderAllies: [], goal: { type: 'tribute' }, score: 0, start: 0, battleScore: 0, ticking: 0 });
    const a = army(world, 0, 4, 3000), d = army(world, 1, 4, 1000, { home: 7 });
    const r = war.resolveBattle(world, world.provinces[4], [a], [d], new Rng([5, 6, 7, 8]));
    assert.equal(r.winner, 'attackers');
    assert.ok(a.size < 3000 && a.size > 2500, 'winner lost few');
    assert.ok(!world.armies.includes(d) || (d.province === 5 && d.size < 1000), 'loser destroyed or fell back east');
    assert.ok(world.wars[0].battleScore > 0);
});

test('levies come out of pops and go back on disband', () => {
    const { world, r0 } = fixture();
    const total = () => world.pops.filter((p) => p.province === 1).reduce((s, p) => s + p.size, 0);
    const before = total();
    const cap = war.levyCapacity(world, 1, 0);
    assert.ok(cap >= 1000, 'cap ' + cap);
    assert.equal(applyCommand(world, { type: 'raise_levy', actor: r0.id, args: { province: 1, size: cap + 100 } }).ok, false, 'not more than the cap');
    assert.ok(applyCommand(world, { type: 'raise_levy', actor: r0.id, args: { province: 1, size: 1000 } }).ok);
    assert.equal(total(), before - 10);
    assert.equal(war.levyCapacity(world, 1, 0), cap - 1000);
    for (const p of world.pops) assert.ok(p.size >= 1);
    const a = world.armies[0]; a.size = 500; a.raised = 1000;    // half of them died
    assert.ok(applyCommand(world, { type: 'disband_army', actor: r0.id, args: { army: a.id } }).ok);
    assert.equal(total(), before - 5);
    assert.equal(world.armies.length, 0);
});

test('mercenaries: hired by contract, paid monthly, leave unpaid', () => {
    const { world, r0 } = fixture();
    const cap = world.characters[0];
    const captain = { ...cap, id: newId(world), role: 'mercenary', realm: -1, titles: [], name: 'Captain' }; world.characters.push(captain);
    const inst = { id: newId(world), kind: 'mercenary_company', name: 'Free Company', leader: captain.id, seat: 2, culture: 0, religion: 0, job: 'soldier', wealth: 0, influence: 20, men: 800 };
    world.institutions.push(inst); captain.institution = inst.id;
    let res = applyCommand(world, { type: 'hire_company', actor: r0.id, args: { institution: inst.id, months: 6, price: 40 } });
    assert.ok(res.ok, res.reason);
    const prop = world.proposals[0];
    assert.equal(applyCommand(world, { type: 'accept_proposal', actor: r0.id, args: { proposal: prop.id } }).ok, false, 'only the captain answers');
    res = applyCommand(world, { type: 'accept_proposal', actor: captain.id, args: { proposal: prop.id } });
    assert.ok(res.ok, res.reason);
    const a = world.armies.find((x) => x.company === inst.id);
    assert.ok(a && a.mercenary && a.size === 800 && a.realm === 0);
    assert.equal(world.realms[0].treasury, 5000 - 40);
    run(world, 2);
    assert.equal(world.realms[0].treasury, 5000 - 120);
    world.realms[0].treasury = 10;
    run(world, 1);
    assert.ok(!world.armies.includes(a), 'unpaid, they left');
    assert.equal(inst.employer, -1);
    assert.equal(inst.men, 800);
    assert.ok(world.events.some((e) => e.kind === 'mercenary' && /unpaid/.test(e.text)));
});

test('allies are called in; exhaustion ends a war; a realm with no land falls', () => {
    const { world, r0, r1 } = fixture({ n: 6 });
    // a third realm allied to the east
    const r2c = { ...r1, id: newId(world), titles: [], name: 'Third' }; world.characters.push(r2c);
    world.realms.push({ ...world.realms[1], id: 2, name: 'Thirdland', ruler: r2c.id, capital: 5 });
    world.provinces[5].owner = 2; world.provinces[5].controller = 2; world.provinces[5].holder = r2c.id; r1.titles = r1.titles.filter((t) => t !== 5); r2c.titles = [5];
    world.relations.push({ a: r1.id, b: r2c.id, type: 'ally', value: 20, since: 0 }, { a: r2c.id, b: r1.id, type: 'ally', value: 20, since: 0 });
    assert.ok(applyCommand(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'conquer', province: 4 } }).ok);
    const w = world.wars[0];
    assert.deepEqual(w.defenderAllies, [2]);
    assert.ok(war.isAtWar(world, 0, 2));
    world.turn += war.WAR.MAX_WAR_MONTHS; run(world, 1);
    assert.equal(world.wars.length, 0);
    assert.match(world.events.findLast((e) => e.kind === 'peace').text, /white peace/);
    // Eastland has 3 and 4; give away 3, then lose 4 by treaty
    world.provinces[3].owner = 0; world.provinces[3].controller = 0;
    world.truces = [];
    assert.ok(applyCommand(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'conquer', province: 4 } }).ok);
    war.enactPeace(world, world.wars[0], 'attacker', 'test');
    assert.equal(world.realms[1].alive, false);
    assert.ok(world.events.some((e) => e.kind === 'realm_fallen'));
});

test('paths avoid neutral land and cross enemy land only in war', () => {
    const { world } = fixture();
    assert.equal(war.findPath(world, 0, 6, 0), null, 'no passage through a neutral realm');
    world.wars.push({ id: 999, attacker: 0, defender: 1, attackerAllies: [], defenderAllies: [], goal: { type: 'tribute' }, score: 0, start: 0, battleScore: 0, ticking: 0 });
    assert.deepEqual(war.findPath(world, 0, 6, 0), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(war.findPath(world, 3, 3, 0), []);
    assert.equal(war.findPath(world, 0, 99, 0), null);
});
