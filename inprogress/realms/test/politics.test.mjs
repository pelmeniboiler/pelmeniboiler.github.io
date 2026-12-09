// Politics: the month runs for twenty years without breaking anything; rulers die and are succeeded; opinion,
// compliance and power stay in range and answer to what they should; unrest answers to taxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, addModifier } from '../engine/state.js';
import { generateTerrain } from '../engine/worldgen.js';
import { populateWorld } from '../engine/peoples.js';
import { newGame, tick } from '../engine/sim.js';
import { politicsTick, opinion, compliance, realmPower } from '../engine/politics.js';

function build(seed = 'realms') {
    const world = createWorld({ seed });
    generateTerrain(world);
    populateWorld(world, { realms: 12 });
    return world;
}
/** politics alone, month by month */
function run(world, months) { for (let i = 0; i < months; i++) { politicsTick(world); world.turn++; } return world; }

function finite(world) {
    const bad = [];
    const check = (what, o) => { for (const [k, v] of Object.entries(o)) if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${what}.${k}=${v}`); };
    for (const p of world.provinces) check(`province ${p.id}`, p);
    for (const p of world.pops) check(`pop ${p.id}`, p);
    for (const r of world.realms) check(`realm ${r.id}`, r);
    for (const c of world.characters) { check(`char ${c.id}`, c); check(`char ${c.id} skills`, c.skills); }
    for (const i of world.institutions) check(`inst ${i.id}`, i);
    for (const r of world.relations) check('relation', r);
    return bad;
}
function invariants(world) {
    const byId = new Map(world.characters.map((c) => [c.id, c]));
    for (const r of world.realms) {
        if (!r.alive) continue;
        const ruler = byId.get(r.ruler);
        assert.ok(ruler && ruler.alive, `${r.name} has a living ruler`);
        assert.equal(ruler.realm, r.id);
        assert.equal(world.provinces[r.capital].owner, r.id, `${r.name} owns its capital`);
    }
    for (const p of world.provinces) {
        for (const k of ['control', 'unrest', 'devastation']) assert.ok(p[k] >= 0 && p[k] <= 100, `${k} ${p[k]}`);
        if (p.owner >= 0) {
            assert.ok(world.realms[p.owner].alive, `${p.name} belongs to a living realm`);
            const h = byId.get(p.holder);
            assert.ok(h && h.alive && h.titles.includes(p.id), `${p.name} has a living holder who holds it`);
        }
        const c = compliance(world, p.id);
        assert.ok(Number.isInteger(c) && c >= 0 && c <= 100, `compliance ${c}`);
    }
    for (const c of world.characters) if (c.alive) for (const t of c.titles) assert.equal(world.provinces[t].holder, c.id);
    for (const r of world.relations) assert.ok(byId.get(r.a)?.alive && byId.get(r.b)?.alive, 'relations are between the living');
    for (const i of world.institutions) assert.ok(byId.get(i.leader)?.alive && byId.get(i.leader).institution === i.id, `${i.name} has a living leader`);
    assert.ok(world.pops.length <= 1400);
}

test('240 months of the whole game: no NaN, no crash, the contracts hold', () => {
    const world = newGame({ seed: 'realms' });
    for (let m = 0; m < 240; m++) {
        tick(world);
        if (m % 60 === 59) { assert.deepEqual(finite(world), []); invariants(world); }
    }
    for (const r of world.realms) if (r.alive) { const p = realmPower(world, r.id); assert.ok(Number.isInteger(p) && p >= 0); }
});

test('politics alone is deterministic and conserves people', () => {
    const a = build(), b = build();
    const people = (w) => w.pops.reduce((s, p) => s + p.size, 0);
    const before = people(a);
    run(a, 48); run(b, 48);
    assert.equal(serialize(a), serialize(b));
    assert.equal(people(a), before, 'conversion and assimilation move people, they do not make or lose them');
    assert.deepEqual(finite(a), []);
    invariants(a);
});

test('rulers grow old, die, and are succeeded', () => {
    const world = build();
    const realm = world.realms[0];
    const old = world.characters.find((c) => c.id === realm.ruler);
    old.born = world.turn - 12 * 88;
    const heir = old.heir;
    run(world, 240);
    assert.equal(old.alive, false);
    assert.ok(old.died >= 0 && old.titles.length === 0);
    assert.notEqual(realm.ruler, old.id);
    assert.ok(world.events.some((e) => e.kind === 'death' && e.who.includes(old.id)));
    assert.ok(world.events.some((e) => e.kind === 'succession' && e.who.includes(old.id) && e.realms.includes(realm.id)));
    const succ = world.events.find((e) => e.kind === 'succession' && e.who.includes(old.id)).who[0];
    const heirC = world.characters.find((c) => c.id === heir);
    if (heirC && (heirC.died === null || heirC.died > old.died)) assert.equal(succ, heir, 'the living heir succeeds');
    const deaths = world.events.filter((e) => e.kind === 'death').length;
    assert.ok(deaths >= 3, `${deaths} deaths in twenty years`);
    invariants(world);
});

test('opinion: bounded, self is 100, relations count both ways, faith and modifiers matter', () => {
    const world = build();
    const cs = world.characters;
    for (let i = 0; i < cs.length; i += 7) for (let j = 0; j < cs.length; j += 11) {
        const o = opinion(world, cs[i].id, cs[j].id);
        assert.ok(Number.isInteger(o) && o >= -100 && o <= 100);
    }
    const [a, b] = cs.filter((c) => c.role === 'adventurer' || c.role === 'mercenary');
    assert.equal(opinion(world, a.id, a.id), 100);
    const ab = opinion(world, a.id, b.id), ba = opinion(world, b.id, a.id);
    world.relations.push({ a: a.id, b: b.id, type: 'friend', value: 30, since: 0 });
    assert.equal(opinion(world, a.id, b.id), Math.min(100, ab + 30));
    assert.equal(opinion(world, b.id, a.id), Math.min(100, ba + 30), 'friendship is mutual');
    world.relations.pop();
    world.relations.push({ a: a.id, b: b.id, type: 'liege', value: 40, since: 0 });
    assert.equal(opinion(world, b.id, a.id), Math.min(100, ba + 20), 'a liege feels half of it back');
    world.relations.pop();
    addModifier(world, { kind: 'char', id: b.id }, 'opinion', 25, 12, 'test');
    assert.equal(opinion(world, a.id, b.id), Math.max(-100, Math.min(100, ab + 25)));
    world.modifiers.pop();
    // a zealous faith dislikes other faiths
    const z = world.religions.findIndex((r) => r.tenets.includes('zealous'));
    if (z >= 0) {
        const x = { ...a, id: -5, religion: z, traits: [], prestige: 0 }, y = { ...a, id: -6, traits: [], prestige: 0 };
        const same = opinion(world, x, { ...y, religion: z }), other = opinion(world, x, { ...y, religion: (z + 1) % world.religions.length });
        assert.ok(same - other >= 25, `zealous: ${same} vs ${other}`);
    }
});

test('compliance: occupied and unowned obey no one; a hostile vassal passes on less', () => {
    const world = build();
    const unowned = world.provinces.find((p) => p.owner < 0 && p.tiles.length);
    if (unowned) assert.equal(compliance(world, unowned.id), 0);
    const vp = world.provinces.find((p) => p.owner >= 0 && p.holder !== world.realms[p.owner].ruler);
    const liege = world.relations.find((r) => r.type === 'liege' && r.a === vp.holder);
    liege.value = 100; const hi = compliance(world, vp.id);
    liege.value = -100; const lo = compliance(world, vp.id);
    assert.ok(hi > lo + 15, `loyal ${hi} vs hostile ${lo}`);
    const cap = world.provinces[world.realms[0].capital];
    assert.ok(compliance(world, cap.id) >= 60, 'the capital obeys');
    cap.controller = 1;
    assert.equal(compliance(world, cap.id), 0);
    cap.controller = cap.owner;
    // power: a fuller treasury, more power
    const p0 = realmPower(world, 0);
    world.realms[0].treasury += 2000;
    assert.ok(realmPower(world, 0) > p0);
    assert.ok(realmPower(world, 0) > 0);
});

test('unrest answers to taxes', () => {
    const avg = (w, r) => { const ps = w.provinces.filter((p) => p.owner === r); return ps.reduce((s, p) => s + p.unrest, 0) / ps.length; };
    const low = build(), high = build();
    low.realms[0].taxRate = 0; high.realms[0].taxRate = 50;
    run(low, 24); run(high, 24);
    assert.ok(avg(high, 0) >= avg(low, 0) + 20, `taxed ${avg(high, 0)} vs untaxed ${avg(low, 0)}`);
});

test('high unrest ends in revolt; new wealth raises new people', () => {
    const world = build();
    const realm = world.realms[0];
    const far = world.provinces.filter((p) => p.owner === realm.id && p.id !== realm.capital);
    for (const p of far) addModifier(world, { kind: 'province', id: p.id }, 'unrest', 100, null, 'test');
    // the richest merchants anywhere
    const m = world.pops.find((p) => p.job === 'merchant' && world.provinces[p.province].owner >= 0 && !world.institutions.some((i) => i.seat === p.province && i.kind === 'merchant_house' && i.culture === p.culture));
    m.wealth = 100000; m.size = Math.max(2, m.size);
    const insts = world.institutions.length, chars = world.characters.length;
    run(world, 60);
    assert.ok(world.events.some((e) => e.kind === 'revolt' || e.kind === 'independence'), 'someone rose');
    assert.ok(world.provinces.filter((p) => p.owner === realm.id).length < far.length + 1, 'the realm lost land');
    assert.ok(world.institutions.length > insts && world.characters.length > chars);
    assert.ok(world.events.some((e) => e.kind === 'emergence'));
    invariants(world);
});
