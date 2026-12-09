// The command set: schemas, listCommands, a fuzz test (thousands of malformed and hostile commands), and the
// behaviour of each command, positive and negative.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, newId } from '../engine/state.js';
import { TERRAIN, BUILDINGS, RESOURCE } from '../engine/defs.js';
import { Rng } from '../engine/rng.js';
import { newGame } from '../engine/sim.js';
import * as war from '../engine/war.js';
import { COMMANDS, applyCommand, validateCommand, listCommands, describeCommands } from '../engine/commands.js';

/** a line of provinces: realm 0 west (capital 0), realm 1 east; a vassal, a merchant, an adventurer, a captain */
function fixture({ n = 8, seed = 'cmd' } = {}) {
    const world = createWorld({ seed, w: 16, h: 4 });
    for (let i = 0; i < n; i++) {
        world.provinces.push({ id: i, name: 'P' + i, tiles: [i], center: i, neighbors: [i - 1, i + 1].filter((x) => x >= 0 && x < n),
            terrain: i === 3 ? TERRAIN.HILLS : TERRAIN.PLAINS, coastal: i === 0, river: false, resources: i === 2 ? [RESOURCE.IRON] : [], urban: i === 0 || i === n - 1 ? 2 : 0,
            owner: i < n / 2 ? 0 : 1, holder: -1, controller: i < n / 2 ? 0 : 1, market: -1, buildings: [], control: 80, unrest: 10, devastation: 0, fort: 0, garrison: 0, taxCollector: null });
    }
    world.cultures.push({ id: 0, name: 'West', parent: -1, language: 0, tenets: ['plains_raiders'], homeland: 0, pattern: 0 }, { id: 1, name: 'East', parent: -1, language: 0, tenets: ['mountaineers'], homeland: n - 1, pattern: 1 });
    world.religions.push({ id: 0, name: 'Faith', parent: -1, tenets: [], holySite: 0, pattern: 0 });
    const ch = (o) => { const c = { id: newId(world), name: 'C' + world.nextId, born: -360, alive: true, died: null, culture: 0, religion: 0, languages: [], traits: [],
        skills: { diplomacy: 10, martial: 10, stewardship: 10, intrigue: 10, learning: 10 }, wealth: 500, prestige: 0, location: 0, realm: -1, role: 'courtier', titles: [], institution: -1, heir: -1, family: 'F', ...o }; world.characters.push(c); return c; };
    const r0 = ch({ role: 'ruler', realm: 0, location: 0 }), r1 = ch({ role: 'ruler', realm: 1, location: n - 1, culture: 1 });
    world.realms.push({ id: 0, name: 'Westland', ruler: r0.id, capital: 0, culture: 0, religion: 0, treasury: 5000, income: 100, expenses: 0, taxRate: 10, tariff: 5, overlord: -1, tribute: 0, pattern: 0, alive: true, founded: 0 });
    world.realms.push({ id: 1, name: 'Eastland', ruler: r1.id, capital: n - 1, culture: 1, religion: 0, treasury: 5000, income: 100, expenses: 0, taxRate: 10, tariff: 5, overlord: -1, tribute: 0, pattern: 1, alive: true, founded: 0 });
    for (const p of world.provinces) { const r = world.realms[p.owner]; p.holder = r.ruler; world.characters.find((c) => c.id === r.ruler).titles.push(p.id); }
    for (const p of world.provinces) for (const [job, size] of [['farmer', 150], ['miner', 20], ['artisan', 10], ['noble', 3]])
        world.pops.push({ id: newId(world), province: p.id, culture: p.owner, religion: 0, job, size, wealth: 10, income: 0, needsMet: 80, literacy: 10, loyalty: 60, militancy: 10 });
    const vassal = ch({ role: 'vassal', realm: 0, location: 2, wealth: 1000 });
    world.provinces[2].holder = vassal.id; vassal.titles = [2]; r0.titles = r0.titles.filter((t) => t !== 2);
    world.relations.push({ a: vassal.id, b: r0.id, type: 'liege', value: 20, since: 0 });
    const merchant = ch({ role: 'merchant', realm: 0, location: 1, wealth: 3000 });
    const adventurer = ch({ role: 'adventurer', location: 3, wealth: 50 });
    const captain = ch({ role: 'mercenary', location: 4, wealth: 100 });
    const company = { id: newId(world), kind: 'mercenary_company', name: 'Free Company', leader: captain.id, seat: 4, culture: 0, religion: 0, job: 'soldier', wealth: 600, influence: 20, men: 800 };
    world.institutions.push(company); captain.institution = company.id;
    const house = { id: newId(world), kind: 'merchant_house', name: 'House', leader: merchant.id, seat: 1, culture: 0, religion: 0, job: 'merchant', wealth: 2000, influence: 20 };
    world.institutions.push(house); merchant.institution = house.id;
    return { world, r0, r1, vassal, merchant, adventurer, captain, company, house };
}
const ok = (world, cmd) => { const r = applyCommand(world, cmd); assert.ok(r.ok, `${cmd.type}: ${r.reason}`); return r; };
const no = (world, cmd, re) => { const r = applyCommand(world, cmd); assert.equal(r.ok, false, `${cmd?.type} should fail`); if (re) assert.match(r.reason, re); return r; };

const ARG_TYPES = ['int', 'string', 'enum', 'building', 'province', 'realm', 'char', 'army', 'war', 'proposal', 'institution', 'entity'];
const WHOS = ['any', 'ruler', 'holder', 'landless', 'leader', 'mercenary'];

test('every command describes itself', () => {
    assert.ok(Object.keys(COMMANDS).length >= 30);
    for (const [type, d] of Object.entries(COMMANDS)) {
        assert.equal(typeof d.label, 'string', type);
        assert.ok(d.desc.length > 20, type + ' desc');
        assert.ok(WHOS.includes(d.who), type + ' who');
        assert.equal(typeof d.apply, 'function', type);
        assert.equal(typeof d.validate, 'function', type);
        for (const [name, s] of Object.entries(d.args)) {
            assert.ok(ARG_TYPES.includes(s.type), `${type}.${name} type ${s.type}`);
            assert.equal(typeof s.desc, 'string', `${type}.${name} desc`);
            if (s.type === 'int') assert.ok(Number.isInteger(s.min) && Number.isInteger(s.max), `${type}.${name} bounds`);
            if (s.type === 'enum') assert.ok(Array.isArray(s.options) && s.options.length, `${type}.${name} options`);
            if (s.type === 'entity') assert.ok(d.args[s.kindArg]?.type === 'enum', `${type}.${name} kindArg`);
        }
    }
    assert.equal(JSON.parse(JSON.stringify(describeCommands())).length, Object.keys(COMMANDS).length, 'schemas serialise (for an LLM prompt)');
});

test('listCommands lists only what the actor can do now, each with a valid example', () => {
    const f = fixture();
    const types = (c) => listCommands(f.world, c.id).map((x) => x.type);
    for (const who of [f.r0, f.vassal, f.merchant, f.adventurer, f.captain]) {
        for (const entry of listCommands(f.world, who.id)) {
            const v = validateCommand(f.world, { type: entry.type, actor: who.id, args: entry.example });
            assert.ok(v.ok, `${entry.type} for ${who.role}: ${v.reason}`);
        }
    }
    assert.ok(types(f.r0).includes('set_tax') && types(f.r0).includes('declare_war'));
    assert.ok(!types(f.vassal).includes('set_tax') && types(f.vassal).includes('build') && types(f.vassal).includes('raise_levy'));
    assert.ok(types(f.adventurer).includes('move') && !types(f.r0).includes('move'));
    assert.ok(types(f.captain).includes('offer_service') && types(f.captain).includes('recruit'));
    assert.ok(types(f.merchant).includes('invest'));
    assert.ok(!types(f.r0).includes('disband_army'), 'no armies, nothing to disband');
    assert.deepEqual(listCommands(f.world, 99999), []);
    // and in a generated world, for every character
    const world = newGame({ seed: 'list' });
    let n = 0;
    for (const c of world.characters.filter((x) => x.alive)) for (const entry of listCommands(world, c.id)) {
        n++;
        const v = validateCommand(world, { type: entry.type, actor: c.id, args: entry.example });
        assert.ok(v.ok, `${entry.type} for ${c.role} ${c.id}: ${v.reason}`);
    }
    assert.ok(n > 100);
});

// ── fuzz ──
function junk(rng, world) {
    const ids = () => rng.pick([...world.characters.map((c) => c.id), ...world.armies.map((a) => a.id), ...world.provinces.map((p) => p.id), ...world.proposals.map((p) => p.id), ...world.wars.map((w) => w.id), ...world.institutions.map((i) => i.id), 0, 1, 2]);
    return rng.pick([
        () => ids(), () => -1, () => -rng.int(1e9), () => rng.int(1e9), () => 1e300, () => NaN, () => Infinity, () => -Infinity, () => 0.5, () => 2.5,
        () => '1', () => '', () => 'x'.repeat(rng.int(400)), () => 'go' + 'od', () => 'G' + String.fromCharCode(111) + 'd is great', () => null, () => undefined, () => true, () => [], () => [1, 2], () => ({}),
        () => ({ toString() { throw new Error('evil'); } }), () => ({ valueOf() { throw new Error('evil'); } }), () => Symbol('s'), () => 10n,
        () => rng.pick(['conquer', 'white', 'demand', 'purse', 'treasury', 'farm', 'castle', 'char', 'realm', 'institution', 'protection', '__proto__', 'constructor']),
    ])();
}
function randomCommand(rng, world) {
    const types = Object.keys(COMMANDS);
    const type = rng.chance(900) ? rng.pick(types) : rng.pick(['', 'nuke', '__proto__', 'constructor', 'toString', 42, null, undefined, {}]);
    const living = world.characters.filter((c) => c.alive);
    const actor = rng.chance(900) ? rng.pick(rng.chance(500) ? living : world.characters).id : junk(rng, world);
    const def = typeof type === 'string' && Object.hasOwn(COMMANDS, type) ? COMMANDS[type] : null;
    // half of the time start from a valid example and break one thing
    let args = {};
    const real = def && typeof actor === 'number' ? listCommands(world, actor).find((x) => x.type === type) : null;
    if (real && rng.chance(600)) args = { ...real.example };
    else if (def) for (const [name, s] of Object.entries(def.args)) {
        if (s.type === 'int') args[name] = rng.chance(500) ? rng.range(s.min, Math.min(s.max, s.min + 3000)) : junk(rng, world);
        else if (s.type === 'enum') args[name] = rng.chance(600) ? rng.pick(s.options) : junk(rng, world);
        else if (s.type === 'building') args[name] = rng.chance(600) ? rng.pick(Object.keys(BUILDINGS)) : junk(rng, world);
        else if (s.type === 'string') args[name] = rng.chance(600) ? 'Please, my lord.' : junk(rng, world);
        else args[name] = junk(rng, world);
    }
    if (rng.chance(300)) { const keys = Object.keys(args); if (keys.length) args[rng.pick(keys)] = junk(rng, world); }
    if (rng.chance(50)) args.extra = 1;
    if (rng.chance(30)) args = junk(rng, world);
    const cmd = rng.chance(20) ? junk(rng, world) : { type, actor, args };
    if (rng.chance(10) && cmd && typeof cmd === 'object') delete cmd.args;
    return cmd;
}
function checkConsistent(world, label) {
    const fin = (v, what) => assert.ok(typeof v === 'number' && Number.isFinite(v), `${label}: ${what} = ${String(v)}`);
    for (const r of world.realms) { fin(r.treasury, `realm ${r.id} treasury`); fin(r.taxRate, 'tax'); fin(r.tariff, 'tariff'); fin(r.tribute, 'tribute'); }
    for (const c of world.characters) { fin(c.wealth, `char ${c.id} wealth`); fin(c.prestige, 'prestige'); assert.ok(c.wealth >= 0, `${label}: char ${c.id} wealth ${c.wealth}`); }
    for (const i of world.institutions) { fin(i.wealth, `inst ${i.id} wealth`); assert.ok(i.wealth >= 0, `${label}: inst wealth`); }
    for (const p of world.pops) { assert.ok(Number.isInteger(p.size) && p.size >= 1, `${label}: pop ${p.id} size ${p.size}`); }
    for (const a of world.armies) {
        assert.ok(Number.isInteger(a.size) && a.size > 0, `${label}: army ${a.id} size ${a.size}`);
        assert.ok(war.provOf(world, a.province), `${label}: army ${a.id} in province ${a.province}`);
        for (const x of a.path) assert.ok(war.provOf(world, x), `${label}: army path`);
        fin(a.morale, 'morale');
    }
    for (const p of world.provinces) { fin(p.devastation, 'devastation'); fin(p.fort, 'fort'); for (const b of p.buildings) assert.ok(b.level >= 1 && b.level <= 5, 'building level'); }
    for (const r of world.relations) fin(r.value, 'relation value');
}

test('fuzz: thousands of random and malformed commands never throw and never corrupt the world', (t) => {
    for (const [name, make] of [['fixture', () => fixture().world], ['generated', () => newGame({ seed: 'fuzz' })]]) {
        const world = make();
        const rng = new Rng([7, 11, 13, name.length]);
        let okCount = 0; const okTypes = new Set();
        const n = name === 'fixture' ? 4000 : 2500;
        for (let i = 0; i < n; i++) {
            const cmd = randomCommand(rng, world);
            const treasuries = world.realms.map((r) => r.treasury);
            let res;
            assert.doesNotThrow(() => { res = applyCommand(world, cmd); }, `command ${i}`);
            assert.equal(typeof res.ok, 'boolean');
            assert.ok(Array.isArray(res.events));
            if (!res.ok) {
                assert.equal(typeof res.reason, 'string');
                assert.ok(!/internal error/.test(res.reason), `internal error on ${JSON.stringify(cmd, (k, v) => (typeof v === 'bigint' ? 'bigint' : v))}: ${res.reason}`);
                world.realms.forEach((r, j) => assert.equal(r.treasury, treasuries[j], 'a refused command changed nothing'));
            } else { okCount++; okTypes.add(cmd.type); }
            assert.doesNotThrow(() => validateCommand(world, cmd));
            if (i % 50 === 49) { war.warTick(world); world.turn++; checkConsistent(world, `${name} #${i}`); }
            if (i % 500 === 0) for (const c of world.characters.slice(0, 20)) assert.doesNotThrow(() => listCommands(world, c.id));
        }
        checkConsistent(world, name);
        t.diagnostic(`${name}: ${okCount} of ${n} applied; types: ${[...okTypes].sort().join(' ')}`);
        assert.ok(okCount > n / 20, `${name}: some commands went through (${okCount})`);
        for (const r of world.realms) assert.ok(r.treasury >= 0 || r.treasury === undefined, `${name}: realm ${r.id} treasury ${r.treasury}`);
    }
});

// ── behaviour ──
test('malformed commands are refused with reasons', () => {
    const { world, r0 } = fixture();
    no(world, null, /object/);
    no(world, 'set_tax', /object/);
    no(world, { type: 'nuke', actor: r0.id }, /unknown command/);
    no(world, { type: 'set_tax', actor: 'r0', args: { rate: 5 } }, /actor/);
    no(world, { type: 'set_tax', actor: 12345, args: { rate: 5 } }, /no character/);
    no(world, { type: 'set_tax', actor: r0.id }, /needs rate/);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: '5' } }, /whole number/);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: 5.5 } }, /whole number/);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: NaN } }, /whole number/);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: 51 } }, /at most 50/);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: -1 } }, /at least 0/);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: 5, bonus: 1 } }, /no argument "bonus"/);
    no(world, { type: 'set_tax', actor: r0.id, args: [5] }, /args must be an object/);
    no(world, { type: 'build', actor: r0.id, args: { province: 0, building: 'toString' } }, /building must be one of/);
    no(world, { type: 'move_army', actor: r0.id, args: { army: 777, to: 1 } }, /no army 777/);
    r0.alive = false;
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: 5 } }, /dead/);
});

test('set_tax, set_tariff: rulers only', () => {
    const { world, r0, vassal } = fixture();
    ok(world, { type: 'set_tax', actor: r0.id, args: { rate: 20 } });
    assert.equal(world.realms[0].taxRate, 20);
    no(world, { type: 'set_tax', actor: r0.id, args: { rate: 20 } }, /already/);
    no(world, { type: 'set_tax', actor: vassal.id, args: { rate: 30 } }, /only the ruler/);
    ok(world, { type: 'set_tariff', actor: r0.id, args: { rate: 0 } });
    assert.equal(world.realms[0].tariff, 0);
});

test('build and fortify: from the treasury or a vassal\'s purse, by the rules of each building', () => {
    const { world, r0, r1, vassal } = fixture();
    const t = world.realms[0].treasury;
    ok(world, { type: 'build', actor: r0.id, args: { province: 1, building: 'farm' } });
    assert.equal(world.realms[0].treasury, t - BUILDINGS.farm.cost);
    assert.deepEqual(world.provinces[1].buildings[0].owner, { kind: 'realm', id: 0 });
    ok(world, { type: 'build', actor: r0.id, args: { province: 1, building: 'farm' } });
    assert.equal(world.provinces[1].buildings[0].level, 2, 'a second build raises the level');
    no(world, { type: 'build', actor: r0.id, args: { province: 3, building: 'farm' } }, /needs plains/);
    no(world, { type: 'build', actor: r0.id, args: { province: 1, building: 'mine' } }, /needs iron/);
    no(world, { type: 'build', actor: r0.id, args: { province: 1, building: 'weaver' } }, /town/);
    no(world, { type: 'build', actor: r0.id, args: { province: 1, building: 'fishery' } }, /coast/);
    no(world, { type: 'build', actor: r0.id, args: { province: 5, building: 'farm' } }, /not your land/);
    no(world, { type: 'build', actor: r1.id, args: { province: 1, building: 'farm' } }, /not your land/);
    world.realms[0].treasury = 10;
    no(world, { type: 'build', actor: r0.id, args: { province: 0, building: 'farm' } }, /costs 80; you have 10/);
    ok(world, { type: 'build', actor: vassal.id, args: { province: 2, building: 'mine' } });
    assert.equal(vassal.wealth, 1000 - BUILDINGS.mine.cost);
    no(world, { type: 'build', actor: vassal.id, args: { province: 1, building: 'farm' } }, /not your land/);
    ok(world, { type: 'fortify', actor: vassal.id, args: { province: 2 } });
    assert.equal(world.provinces[2].fort, 1);
    world.provinces[2].controller = 1;
    no(world, { type: 'fortify', actor: vassal.id, args: { province: 2 } }, /occupied/);
});

test('raise_levy, move_army, merge_armies, disband_army: only one\'s own armies', () => {
    const { world, r0, r1, vassal } = fixture();
    ok(world, { type: 'raise_levy', actor: r0.id, args: { province: 0, size: 500 } });
    ok(world, { type: 'raise_levy', actor: r0.id, args: { province: 1, size: 500 } });
    ok(world, { type: 'raise_levy', actor: vassal.id, args: { province: 2, size: 300 } });
    no(world, { type: 'raise_levy', actor: vassal.id, args: { province: 1, size: 300 } }, /cannot levy/);
    no(world, { type: 'raise_levy', actor: r1.id, args: { province: 1, size: 300 } }, /cannot levy/);
    const [a, b, c] = world.armies;
    assert.equal(c.realm, 0); assert.equal(c.commander, vassal.id);
    no(world, { type: 'move_army', actor: r1.id, args: { army: a.id, to: 1 } }, /does not answer/);
    no(world, { type: 'move_army', actor: r0.id, args: { army: a.id, to: 5 } }, /no road/);
    no(world, { type: 'move_army', actor: r0.id, args: { army: a.id, to: 0 } }, /already there/);
    ok(world, { type: 'move_army', actor: vassal.id, args: { army: c.id, to: 3 } });
    no(world, { type: 'move_army', actor: vassal.id, args: { army: a.id, to: 3 } }, /does not answer/);
    no(world, { type: 'merge_armies', actor: r0.id, args: { army: a.id, into: b.id } }, /same province/);
    ok(world, { type: 'move_army', actor: r0.id, args: { army: a.id, to: 1 } });
    war.warTick(world);
    ok(world, { type: 'merge_armies', actor: r0.id, args: { army: a.id, into: b.id } });
    assert.equal(b.size, 1000);
    assert.equal(world.armies.length, 2);
    const before = world.pops.reduce((s, p) => s + p.size, 0);
    ok(world, { type: 'disband_army', actor: r0.id, args: { army: b.id } });
    assert.equal(world.pops.reduce((s, p) => s + p.size, 0), before + 10);
});

test('declare_war and offer_peace', () => {
    const { world, r0, r1, vassal } = fixture();
    no(world, { type: 'declare_war', actor: vassal.id, args: { realm: 1, goal: 'tribute' } }, /only the ruler/);
    no(world, { type: 'declare_war', actor: r0.id, args: { realm: 0, goal: 'tribute' } }, /yourself/);
    no(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'conquer' } }, /name the province/);
    no(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'conquer', province: 1 } }, /not Eastland's/);
    no(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'tribute', province: 5 } }, /only a war of conquest/);
    ok(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'conquer', province: 4 } });
    assert.ok(war.isAtWar(world, 0, 1));
    no(world, { type: 'declare_war', actor: r1.id, args: { realm: 0, goal: 'tribute' } }, /already at war/);
    const w = world.wars[0];
    ok(world, { type: 'offer_peace', actor: r1.id, args: { war: w.id, terms: 'concede' } });
    no(world, { type: 'offer_peace', actor: r1.id, args: { war: w.id, terms: 'white' } }, /already/);
    no(world, { type: 'offer_peace', actor: vassal.id, args: { war: w.id, terms: 'white' } }, /only the ruler/);
    const p = world.proposals[0];
    no(world, { type: 'accept_proposal', actor: r1.id, args: { proposal: p.id } }, /not addressed to you/);
    ok(world, { type: 'accept_proposal', actor: r0.id, args: { proposal: p.id } });
    assert.equal(world.wars.length, 0);
    assert.equal(world.provinces[4].owner, 0, 'conceding gives the attacker its goal');
    assert.equal(world.provinces[4].holder, r0.id);
});

test('alliances, vassalage, tribute, release', () => {
    const { world, r0, r1 } = fixture();
    ok(world, { type: 'propose_alliance', actor: r0.id, args: { realm: 1 } });
    no(world, { type: 'propose_alliance', actor: r0.id, args: { realm: 1 } }, /still waiting/);
    ok(world, { type: 'accept_proposal', actor: r1.id, args: { proposal: world.proposals[0].id } });
    assert.ok(war.areAllied(world, 0, 1));
    no(world, { type: 'declare_war', actor: r0.id, args: { realm: 1, goal: 'tribute' } }, /ally/);
    ok(world, { type: 'break_alliance', actor: r0.id, args: { realm: 1 } });
    assert.ok(!war.areAllied(world, 0, 1));
    ok(world, { type: 'demand_vassalage', actor: r0.id, args: { realm: 1 } });
    ok(world, { type: 'reject_proposal', actor: r1.id, args: { proposal: world.proposals[0].id } });
    assert.equal(world.realms[1].overlord, -1);
    ok(world, { type: 'offer_vassalage', actor: r1.id, args: { realm: 0 } });
    ok(world, { type: 'accept_proposal', actor: r0.id, args: { proposal: world.proposals[0].id } });
    assert.equal(world.realms[1].overlord, 0);
    no(world, { type: 'declare_war', actor: r1.id, args: { realm: 0, goal: 'tribute' } }, /vassal realm/);
    no(world, { type: 'demand_vassalage', actor: r1.id, args: { realm: 0 } }, /above you/);
    ok(world, { type: 'set_tribute', actor: r0.id, args: { realm: 1, rate: 30 } });
    assert.equal(world.realms[1].tribute, 30);
    no(world, { type: 'set_tribute', actor: r1.id, args: { realm: 0, rate: 30 } }, /not your vassal/);
    ok(world, { type: 'release_vassal', actor: r0.id, args: { realm: 1 } });
    assert.equal(world.realms[1].overlord, -1);
    assert.equal(world.realms[1].tribute, 0);
});

test('grant_province and revoke_province', () => {
    const { world, r0, vassal, adventurer } = fixture();
    no(world, { type: 'grant_province', actor: r0.id, args: { province: 0, character: adventurer.id } }, /capital/);
    no(world, { type: 'grant_province', actor: r0.id, args: { province: 2, character: adventurer.id } }, /do not hold/);
    ok(world, { type: 'grant_province', actor: r0.id, args: { province: 3, character: adventurer.id } });
    assert.equal(world.provinces[3].holder, adventurer.id);
    assert.equal(adventurer.role, 'vassal');
    assert.equal(adventurer.realm, 0);
    assert.ok(world.relations.some((r) => r.a === adventurer.id && r.b === r0.id && r.type === 'liege'));
    no(world, { type: 'move', actor: adventurer.id, args: { province: 4 } }, /stay with it/);
    const before = world.relations.find((r) => r.a === vassal.id && r.b === r0.id && r.type === 'liege').value;
    ok(world, { type: 'revoke_province', actor: r0.id, args: { province: 3 } });
    assert.equal(world.provinces[3].holder, r0.id);
    assert.equal(adventurer.role, 'courtier');
    assert.ok(world.relations.find((r) => r.a === adventurer.id && r.b === r0.id && r.type === 'rival').value < 0);
    assert.ok(world.relations.find((r) => r.a === vassal.id && r.b === r0.id && r.type === 'liege').value < before, 'other vassals trust less');
    no(world, { type: 'revoke_province', actor: r0.id, args: { province: 3 } }, /hold it already/);
});

test('farm_taxes: a proposal the buyer pays for', () => {
    const { world, r0, merchant, house } = fixture();
    no(world, { type: 'farm_taxes', actor: r0.id, args: { province: 1, to_kind: 'institution', to: house.id, price: 99999 } }, /has only/);
    no(world, { type: 'farm_taxes', actor: r0.id, args: { province: 1, to_kind: 'realm', to: 1, price: 1 } }, /to_kind must be one of/);
    ok(world, { type: 'farm_taxes', actor: r0.id, args: { province: 1, to_kind: 'institution', to: house.id, price: 500 } });
    const p = world.proposals[0];
    assert.equal(p.to, merchant.id, 'the house\'s leader answers');
    const t = world.realms[0].treasury;
    ok(world, { type: 'accept_proposal', actor: merchant.id, args: { proposal: p.id } });
    assert.deepEqual({ kind: world.provinces[1].taxCollector.kind, id: world.provinces[1].taxCollector.id }, { kind: 'inst', id: house.id });
    assert.equal(world.realms[0].treasury, t + 500);
    assert.equal(house.wealth, 1500);
    ok(world, { type: 'end_tax_farm', actor: r0.id, args: { province: 1 } });
    assert.equal(world.provinces[1].taxCollector, null);
});

test('give_gold, lend and repay', () => {
    const { world, r0, merchant, adventurer } = fixture();
    ok(world, { type: 'give_gold', actor: merchant.id, args: { to_kind: 'char', to: adventurer.id, amount: 100 } });
    assert.equal(adventurer.wealth, 150); assert.equal(merchant.wealth, 2900);
    ok(world, { type: 'give_gold', actor: r0.id, args: { to_kind: 'realm', to: 1, amount: 100, from: 'treasury' } });
    assert.equal(world.realms[1].treasury, 5100);
    no(world, { type: 'give_gold', actor: adventurer.id, args: { to_kind: 'realm', to: 1, amount: 10, from: 'treasury' } }, /no treasury/);
    no(world, { type: 'give_gold', actor: adventurer.id, args: { to_kind: 'char', to: merchant.id, amount: 10000 } }, /you have 150/);
    no(world, { type: 'give_gold', actor: r0.id, args: { to_kind: 'realm', to: 0, amount: 10, from: 'treasury' } }, /yourself/);
    ok(world, { type: 'give_gold', actor: merchant.id, args: { to_kind: 'institution', to: world.institutions[0].id, amount: 50, from: 'institution' } });
    ok(world, { type: 'lend', actor: merchant.id, args: { to: r0.id, amount: 1000, interest: 10 } });
    ok(world, { type: 'accept_proposal', actor: r0.id, args: { proposal: world.proposals[0].id } });
    assert.equal(world.realms[0].treasury, 5000 - 100 + 1000, 'a ruler borrows for the treasury');
    const debt = world.relations.find((r) => r.type === 'debt');
    assert.equal(debt.owed, 1100);
    no(world, { type: 'repay', actor: r0.id, args: { to: merchant.id, amount: 2000 } }, /owe only 1100/);
    no(world, { type: 'repay', actor: adventurer.id, args: { to: merchant.id, amount: 1 } }, /owe them nothing/);
    ok(world, { type: 'repay', actor: r0.id, args: { to: merchant.id, amount: 1100 } });
    assert.ok(!world.relations.some((r) => r.type === 'debt'));
    assert.equal(merchant.wealth, 2900 - 1000 + 1100);
});

test('move: landless characters travel up to three provinces a month', () => {
    const { world, r0, adventurer, merchant } = fixture();
    ok(world, { type: 'move', actor: adventurer.id, args: { province: 6 } });
    assert.equal(adventurer.location, 6);
    no(world, { type: 'move', actor: adventurer.id, args: { province: 5 } }, /this month/);
    world.turn++;
    no(world, { type: 'move', actor: adventurer.id, args: { province: 0 } }, /more than three/);
    no(world, { type: 'move', actor: r0.id, args: { province: 1 } }, /stay with it/);
    ok(world, { type: 'move', actor: merchant.id, args: { province: 2 } });
});

test('befriend and insult change opinions, with a cooldown', () => {
    const { world, r0, r1, merchant } = fixture();
    ok(world, { type: 'befriend', actor: merchant.id, args: { character: r0.id } });
    assert.ok(world.relations.some((r) => r.a === r0.id && r.b === merchant.id && r.type === 'friend'));
    no(world, { type: 'befriend', actor: merchant.id, args: { character: r0.id } }, /recently/);
    no(world, { type: 'befriend', actor: merchant.id, args: { character: merchant.id } });
    ok(world, { type: 'insult', actor: r0.id, args: { character: r1.id } });
    assert.ok(world.relations.find((r) => r.a === r1.id && r.b === r0.id && r.type === 'rival').value <= -10);
    world.turn += 6;
    ok(world, { type: 'befriend', actor: merchant.id, args: { character: r0.id } });
});

test('found_institution and invest: how merchants gain sway', () => {
    const { world, merchant, adventurer, house } = fixture();
    no(world, { type: 'found_institution', actor: merchant.id, args: { kind: 'merchant_house', province: 1 } }, /already lead/);
    no(world, { type: 'found_institution', actor: adventurer.id, args: { kind: 'merchant_house', province: 3 } }, /costs 300/);
    adventurer.wealth = 1000;
    no(world, { type: 'found_institution', actor: adventurer.id, args: { kind: 'guild', province: 3 } }, /trade/);
    no(world, { type: 'found_institution', actor: adventurer.id, args: { kind: 'merchant_house', province: 7 } }, /next door/);
    ok(world, { type: 'found_institution', actor: adventurer.id, args: { kind: 'guild', province: 3, job: 'miner' } });
    const g = world.institutions.at(-1);
    assert.equal(g.kind, 'guild'); assert.equal(g.job, 'miner'); assert.equal(g.leader, adventurer.id);
    assert.equal(adventurer.role, 'guildmaster');
    ok(world, { type: 'invest', actor: merchant.id, args: { province: 2, building: 'mine' } });
    assert.ok(world.provinces[2].buildings.some((b) => b.type === 'mine' && b.owner.kind === 'char' && b.owner.id === merchant.id));
    ok(world, { type: 'invest', actor: merchant.id, args: { province: 1, building: 'farm', using: 'institution' } });
    assert.ok(world.provinces[1].buildings.some((b) => b.owner.kind === 'inst' && b.owner.id === house.id));
    assert.equal(house.wealth, 2000 - 80);
    no(world, { type: 'invest', actor: merchant.id, args: { province: 6, building: 'farm' } }, /next door/);
    no(world, { type: 'invest', actor: adventurer.id, args: { province: 2, building: 'mine', using: 'institution' } }, /costs 160; you have 100/);
});

test('mercenaries offer service and recruit', () => {
    const { world, r0, captain, company } = fixture();
    no(world, { type: 'recruit', actor: r0.id, args: { size: 100 } }, /no mercenary company/);
    ok(world, { type: 'recruit', actor: captain.id, args: { size: 500 } });
    assert.equal(company.men, 1300); assert.equal(company.wealth, 100);
    ok(world, { type: 'offer_service', actor: captain.id, args: { realm: 0, months: 3, price: 50 } });
    ok(world, { type: 'accept_proposal', actor: r0.id, args: { proposal: world.proposals[0].id } });
    assert.ok(world.armies.some((a) => a.company === company.id && a.realm === 0 && a.size === 1300));
    no(world, { type: 'offer_service', actor: captain.id, args: { realm: 1, months: 3, price: 50 } }, /already under contract/);
    ok(world, { type: 'disband_army', actor: r0.id, args: { army: world.armies[0].id } });
    assert.equal(company.employer, -1);
});

test('petitions: asked in words, granted or refused', () => {
    const { world, r0, adventurer } = fixture();
    no(world, { type: 'petition', actor: adventurer.id, args: { character: r0.id, request: 'protection', text: '' } }, /empty/);
    no(world, { type: 'petition', actor: adventurer.id, args: { character: r0.id, request: 'protection', text: 'By ' + 'G' + String.fromCharCode(111) + 'd' } }, /house rule/);
    no(world, { type: 'petition', actor: adventurer.id, args: { character: r0.id, request: 'a castle', text: 'please' } }, /request must be one of/);
    ok(world, { type: 'petition', actor: adventurer.id, args: { character: r0.id, request: 'protection', text: 'Wolves take our sheep.' } });
    assert.ok(world.events.some((e) => e.kind === 'proposal' && /Wolves/.test(e.text)));
    ok(world, { type: 'accept_proposal', actor: r0.id, args: { proposal: world.proposals[0].id } });
    assert.ok(world.relations.some((r) => r.a === adventurer.id && r.b === r0.id && r.type === 'protection'));
    ok(world, { type: 'petition', actor: adventurer.id, args: { character: r0.id, request: 'gold', text: 'Alms.' } });
    ok(world, { type: 'reject_proposal', actor: r0.id, args: { proposal: world.proposals[0].id } });
    assert.equal(world.proposals.length, 0);
});

test('proposals lapse after three months', () => {
    const { world, r0, r1 } = fixture();
    ok(world, { type: 'propose_alliance', actor: r0.id, args: { realm: 1 } });
    const id = world.proposals[0].id;
    for (let i = 0; i < 3; i++) { world.turn++; war.warTick(world); }
    assert.equal(world.proposals.length, 0);
    no(world, { type: 'accept_proposal', actor: r1.id, args: { proposal: id } }, /lapsed/);
});
