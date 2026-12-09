// Peoples and names: determinism, bounds, every field, the network of authority, stateless peoples, clean names,
// daughter languages that share their parents' roots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, nameIsAllowed } from '../engine/state.js';
import { generateTerrain } from '../engine/worldgen.js';
import { populateWorld } from '../engine/peoples.js';
import { makeLanguage, makeName, nameIsClean, MEANINGS } from '../engine/names.js';
import { Rng } from '../engine/rng.js';
import { JOBS, TRAITS, TRAIT_OPPOSITES, SKILLS, ROLES, INSTITUTION_KINDS, RELATION_TYPES, CULTURE_TENETS, RELIGION_TENETS, isWater } from '../engine/defs.js';

function build(seed = 'realms', realms = 12) {
    const world = createWorld({ seed });
    generateTerrain(world);
    populateWorld(world, { realms });
    return world;
}
const W = build();
const land = W.provinces.filter((p) => p.tiles.length && !isWater(p.terrain));
const charById = new Map(W.characters.map((c) => [c.id, c]));
const int = (x) => Number.isInteger(x);

test('same seed, same peoples; another seed, others', () => {
    assert.equal(serialize(build('realms')), serialize(W));
    assert.notEqual(serialize(build('other')), serialize(W));
});

test('pops: within the budget, every field, in range', () => {
    assert.ok(W.pops.length <= 1400, `${W.pops.length} pops`);
    assert.ok(W.pops.length >= 5 * land.length, `${W.pops.length} pops for ${land.length} provinces`);
    const ids = new Set();
    for (const p of W.pops) {
        assert.ok(!ids.has(p.id)); ids.add(p.id);
        assert.ok(W.provinces[p.province], 'province');
        assert.ok(W.cultures[p.culture] && W.religions[p.religion], 'culture/religion');
        assert.ok(JOBS.includes(p.job), p.job);
        assert.ok(int(p.size) && p.size >= 1);
        for (const k of ['wealth', 'income']) assert.ok(int(p[k]), k);
        for (const k of ['needsMet', 'literacy', 'loyalty', 'militancy']) assert.ok(int(p[k]) && p[k] >= 0 && p[k] <= 100, k);
    }
    // identical pops are merged
    const keys = new Set(W.pops.map((p) => [p.province, p.culture, p.religion, p.job].join()));
    assert.equal(keys.size, W.pops.length);
    // most provinces have 6–10 pops
    const per = new Map(); for (const p of W.pops) per.set(p.province, (per.get(p.province) || 0) + 1);
    const ok = land.filter((p) => (per.get(p.id) || 0) >= 5).length;
    assert.ok(ok >= land.length * 0.8, `${ok}/${land.length} provinces with 5+ pops`);
    // the land's work is most of it
    const sz = (pred) => W.pops.filter(pred).reduce((a, p) => a + p.size, 0);
    assert.ok(sz((p) => ['farmer', 'herder', 'fisher', 'woodcutter', 'miner'].includes(p.job)) > sz(() => true) * 0.6);
});

test('provinces: named, every field, owners and holders agree', () => {
    for (const p of land) {
        assert.ok(p.name && nameIsAllowed(p.name) && nameIsClean(p.name), p.name);
        for (const k of ['owner', 'holder', 'controller', 'market', 'control', 'unrest', 'devastation', 'fort', 'garrison']) assert.ok(int(p[k]), `${k} of ${p.id}`);
        assert.equal(p.market, -1);
        assert.deepEqual(p.buildings, []);
        for (const k of ['control', 'unrest', 'devastation']) assert.ok(p[k] >= 0 && p[k] <= 100, k);
        assert.ok(p.fort >= 0 && p.fort <= 3 && p.garrison >= 0);
        assert.equal(p.controller, p.owner);
        if (p.owner < 0) { assert.equal(p.holder, -1); continue; }
        const h = charById.get(p.holder);
        assert.ok(h && h.alive && h.titles.includes(p.id), `holder of ${p.name}`);
        assert.equal(h.realm, p.owner);
        const realm = W.realms[p.owner];
        if (h.id !== realm.ruler) assert.ok(W.relations.some((r) => r.type === 'liege' && r.a === h.id && r.b === realm.ruler), 'a vassal has a liege');
        if (p.taxCollector) {
            const { kind, id } = p.taxCollector;
            assert.ok(kind === 'char' ? charById.has(id) : W.institutions.some((i) => i.id === id), 'tax collector exists');
        }
    }
    assert.equal(new Set(land.map((p) => p.name)).size, land.length, 'place names unique');
    assert.ok(land.some((p) => p.owner < 0), 'some land is unowned');
    assert.ok(land.filter((p) => p.owner >= 0).length >= land.length * 0.6, 'most land is owned');
    assert.ok(land.some((p) => p.taxCollector), 'some tax is farmed');
    for (const r of W.realms) assert.ok(W.provinces[r.capital].fort >= 1, 'capitals are fortified');
});

test('realms: ids are indices, living rulers whose titles match, vassals, tributaries', () => {
    assert.equal(W.realms.length, 12);
    W.realms.forEach((r, i) => assert.equal(r.id, i));
    W.cultures.forEach((c, i) => assert.equal(c.id, i));
    W.religions.forEach((c, i) => assert.equal(c.id, i));
    W.languages.forEach((c, i) => assert.equal(c.id, i));
    for (const r of W.realms) {
        const ruler = charById.get(r.ruler);
        assert.ok(ruler && ruler.alive && ruler.role === 'ruler' && ruler.realm === r.id);
        assert.equal(W.provinces[r.capital].owner, r.id);
        assert.equal(W.provinces[r.capital].holder, r.ruler);
        for (const k of ['treasury', 'income', 'expenses', 'taxRate', 'tariff', 'overlord', 'tribute', 'pattern', 'founded']) assert.ok(int(r[k]), k);
        assert.ok(r.taxRate >= 0 && r.taxRate <= 50 && r.tariff >= 0 && r.tariff <= 50 && r.tribute >= 0 && r.tribute <= 50);
        assert.equal(r.alive, true);
        assert.ok(nameIsClean(r.name));
        assert.ok(ruler.heir >= 0 && charById.get(ruler.heir).alive, 'rulers have heirs');
    }
    for (const c of W.characters) for (const t of c.titles) assert.equal(W.provinces[t].holder, c.id);
    assert.ok(W.characters.some((c) => c.role === 'vassal' && c.titles.length), 'vassals');
    const tribs = W.realms.filter((r) => r.overlord >= 0);
    assert.ok(tribs.length >= 1 && tribs.length <= 3, 'a couple of tributaries');
    for (const t of tribs) { assert.notEqual(t.overlord, t.id); assert.ok(t.tribute > 0); }
    assert.equal(new Set(W.realms.map((r) => r.name)).size, W.realms.length);
});

test('characters: every field, skills and traits sane', () => {
    for (const c of W.characters) {
        assert.ok(c.name && nameIsClean(c.name), c.name);
        assert.ok(ROLES.includes(c.role), c.role);
        assert.ok(int(c.born) && c.born <= W.turn && c.alive === true && c.died === null);
        assert.ok(W.cultures[c.culture] && W.religions[c.religion]);
        assert.ok(c.languages.length >= 1 && c.languages.every((l) => W.languages[l]));
        assert.ok(c.traits.length >= 2 && c.traits.length <= 3, c.traits.join());
        assert.ok(c.traits.every((t) => TRAITS.includes(t)));
        for (const [a, b] of Object.entries(TRAIT_OPPOSITES)) assert.ok(!(c.traits.includes(a) && c.traits.includes(b)), `${a} & ${b}`);
        for (const s of SKILLS) assert.ok(int(c.skills[s]) && c.skills[s] >= 0 && c.skills[s] <= 20, s);
        assert.ok(int(c.wealth) && int(c.prestige) && int(c.location) && int(c.realm) && int(c.institution) && int(c.heir));
        assert.ok(typeof c.family === 'string' && c.family.length);
        if (c.role !== 'ruler' && c.role !== 'vassal') assert.equal(c.titles.length, 0);
    }
    const roles = new Set(W.characters.map((c) => c.role));
    for (const r of ROLES) assert.ok(roles.has(r), `someone is a ${r}`);
});

test('institutions: every kind, led by someone who leads them', () => {
    const kinds = new Set(W.institutions.map((i) => i.kind));
    for (const k of INSTITUTION_KINDS) assert.ok(kinds.has(k), k);
    for (const i of W.institutions) {
        const l = charById.get(i.leader);
        assert.ok(l && l.alive && l.institution === i.id, i.name);
        assert.ok(nameIsClean(i.name), i.name);
        assert.ok(int(i.wealth) && int(i.influence) && i.influence >= 0 && i.influence <= 100);
        assert.ok(W.provinces[i.seat]);
    }
});

test('relations reference living characters and known types', () => {
    const types = new Set();
    for (const r of W.relations) {
        assert.ok(charById.has(r.a) && charById.has(r.b) && r.a !== r.b);
        assert.ok(RELATION_TYPES.includes(r.type), r.type);
        assert.ok(int(r.value) && r.value >= -100 && r.value <= 100);
        types.add(r.type);
    }
    for (const t of ['liege', 'kin', 'spouse', 'debt', 'protection', 'rival', 'friend', 'patron']) assert.ok(types.has(t), t);
    // rulers owe merchants
    assert.ok(W.relations.some((r) => r.type === 'debt' && charById.get(r.a).role === 'ruler' && charById.get(r.b).role === 'merchant' && r.amount > 0));
});

test('peoples without a state live in others\' towns, led by heads under a ruler\'s protection', () => {
    const stateless = W.cultures.filter((c) => !W.realms.some((r) => r.culture === c.id) && W.pops.some((p) => p.culture === c.id && W.provinces[p.province].owner >= 0
        && W.provinces[p.province].urban >= 0 && !W.realms.some((r) => r.culture === c.id)));
    const withCommunity = stateless.filter((c) => W.institutions.some((i) => i.kind === 'community' && i.culture === c.id));
    assert.ok(withCommunity.length >= 2, `${withCommunity.length} stateless peoples with communities`);
    for (const i of W.institutions.filter((x) => x.kind === 'community')) {
        const head = charById.get(i.leader);
        assert.equal(head.role, 'community_head');
        const realm = W.realms[W.provinces[i.seat].owner];
        assert.notEqual(realm.culture, i.culture);
        assert.ok(W.relations.some((r) => r.type === 'protection' && r.a === head.id && r.b === realm.ruler), 'under the ruler\'s protection');
    }
});

test('cultures and religions: tenets suit, fewer faiths than peoples', () => {
    for (const c of W.cultures) {
        assert.ok(c.tenets.length >= 1 && c.tenets.length <= 3 && c.tenets.every((t) => CULTURE_TENETS[t]));
        assert.ok(W.languages[c.language] && W.provinces[c.homeland]);
        assert.ok(nameIsClean(c.name));
    }
    assert.ok(W.religions.length < W.cultures.length);
    for (const r of W.religions) {
        assert.ok(r.tenets.length >= 2 && r.tenets.every((t) => RELIGION_TENETS[t]));
        assert.ok(!(r.tenets.includes('zealous') && r.tenets.includes('tolerant')));
        assert.ok(W.provinces[r.holySite] && nameIsClean(r.name));
    }
    // a culture with a terrain tenet: its homeland's surroundings have that terrain
    const near = (c) => { const s = new Set([c.homeland, ...W.provinces[c.homeland].neighbors]); for (const x of [...s]) for (const n of W.provinces[x].neighbors) s.add(n); return [...s]; };
    let fits = 0, withTerrain = 0;
    for (const c of W.cultures) for (const t of c.tenets) if (CULTURE_TENETS[t].terrain) {
        withTerrain++;
        const names = Object.keys(CULTURE_TENETS[t].terrain);
        if (near(c).some((id) => W.provinces[id].tiles.some((tile) => names.includes(['ocean', 'lake', 'coast', 'plains', 'grassland', 'forest', 'hills', 'mountains', 'desert', 'marsh', 'tundra', 'steppe', 'jungle'][W.map.terrain[tile]])))) fits++;
    }
    assert.ok(fits >= withTerrain * 0.7, `${fits}/${withTerrain} terrain tenets fit their homeland`);
});

// ── names ──
const similar = (a, b) => { // 1 − edit distance / length: a rough cognate test
    const A = Array.from(a), B = Array.from(b);
    let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
    for (let i = 1; i <= A.length; i++) {
        const cur = [i];
        for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
        prev = cur;
    }
    return 1 - prev[B.length] / Math.max(A.length, B.length);
};

test('daughter languages share roots with their parents and differ from them', () => {
    const rng = Rng.fromSeed('lang-test');
    for (let f = 0; f < 5; f++) {
        const p = makeLanguage(rng); p.id = 0;
        const d = makeLanguage(rng, p);
        const other = makeLanguage(rng);
        let cognate = 0, changed = 0, chance = 0;
        for (const m of MEANINGS) {
            if (similar(p.words[m], d.words[m]) >= 0.5) cognate++;
            if (p.words[m] !== d.words[m]) changed++;
            if (similar(p.words[m], other.words[m]) >= 0.5) chance++;
        }
        assert.ok(cognate >= MEANINGS.length * 0.6, `cognates ${cognate}`);
        assert.ok(changed >= MEANINGS.length * 0.12, `changed ${changed}`);
        assert.ok(chance < cognate, 'unrelated languages share less');
        assert.ok(d.phonology.changes.length >= 2 && d.phonology.changes.length <= 4);
        assert.equal(d.parent, 0);
    }
    // in the world: every daughter has a living parent language
    for (const l of W.languages) if (l.parent >= 0) assert.ok(W.languages[l.parent]);
    assert.ok(W.languages.filter((l) => l.parent < 0).length >= 2, 'several families');
});

test('names: every kind, clean, varied, unique where they must be', () => {
    for (const lang of W.languages.slice(0, 6)) for (const kind of ['person', 'dynasty', 'place', 'realm', 'culture', 'religion', 'institution', 'language']) {
        const names = []; for (let i = 0; i < 12; i++) names.push(makeName(W, lang.id, kind, Rng.fromSeed(`${lang.id}${kind}${i}`)));
        for (const n of names) { assert.ok(n.length >= 3 && nameIsAllowed(n) && nameIsClean(n), n); assert.match(n[0], /\p{Lu}/u); }
        assert.ok(new Set(names).size >= 8, `${kind}: ${names.join(', ')}`);
    }
    // the check catches the Name (spelled here only from char codes) and its kin across languages, folded
    const nm = String.fromCharCode(103, 111, 100);
    for (const bad of ['Ma' + nm + 'ri', nm.toUpperCase(), 'X' + String.fromCharCode(100, 101, 117, 115), 'Th' + String.fromCharCode(233, 111, 115), String.fromCharCode(103, 246, 100) + 'a']) assert.equal(nameIsClean(bad), false, bad);
    for (const ok of ['Tarim', 'Ostrevan', 'Kelmir']) assert.equal(nameIsClean(ok), true, ok);
    const fams = new Set(W.characters.map((c) => c.family));
    assert.ok(fams.size >= W.characters.length / 4, 'many families');
});
