// The economy: markets, buildings and owners, money conservation, prices, starvation, taxes, tariffs, tax farming,
// and a 20-year run. Run: node --test inprogress/realms/test/economy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, tick } from '../engine/sim.js';
import { serialize } from '../engine/state.js';
import { GOODS, GOOD_INFO, BUILDINGS } from '../engine/defs.js';
import { economyTick, moneySupply, provinceStats, realmStats, ECON, spendOnConstruction } from '../engine/economy.js';

const SEED = 'economy-test';
const totalSize = (w) => w.pops.reduce((a, p) => a + p.size, 0);
const isInt = (v) => Number.isInteger(v);
/** the economy alone, month by month (no AI, politics or war): for behaviour that other systems would blur */
const econMonths = (w, n) => { for (let i = 0; i < n; i++) { economyTick(w); w.turn++; } };
const marketRealm = (w, m) => { const p = w.provinces.find((q) => q.id === m.center); return p.controller >= 0 ? p.controller : p.owner; };

function checkBounds(w) {
    for (const p of w.pops) {
        assert.ok(isInt(p.size) && p.size >= 1, `pop ${p.id} size ${p.size}`);
        assert.ok(isInt(p.wealth) && p.wealth >= 0, `pop ${p.id} wealth ${p.wealth}`);
        assert.ok(isInt(p.income), `pop ${p.id} income ${p.income}`);
        assert.ok(p.needsMet >= 0 && p.needsMet <= 100, `pop ${p.id} needsMet ${p.needsMet}`);
    }
    for (const c of w.characters) assert.ok(Number.isFinite(c.wealth), `char ${c.id} wealth ${c.wealth}`);
    for (const i of w.institutions) assert.ok(Number.isFinite(i.wealth), `inst ${i.id} wealth ${i.wealth}`);
    for (const r of w.realms) { assert.ok(isInt(r.treasury), `realm ${r.id} treasury ${r.treasury}`); assert.ok(isInt(r.income) && isInt(r.expenses)); }
    for (const m of w.markets) {
        assert.ok(isInt(m.cash) && m.cash >= 0, `market ${m.id} cash ${m.cash}`);
        GOODS.forEach((g, i) => {
            const base = GOOD_INFO[g].base;
            assert.ok(isInt(m.stock[i]) && m.stock[i] >= 0, `market ${m.id} ${g} stock ${m.stock[i]}`);
            assert.ok(isInt(m.prices[i]), `market ${m.id} ${g} price ${m.prices[i]}`);
            assert.ok(m.prices[i] >= Math.max(1, Math.floor(base * ECON.PRICE_MIN_PCT / 100)) && m.prices[i] <= Math.floor(base * ECON.PRICE_MAX_PCT / 100), `market ${m.id} ${g} price ${m.prices[i]} out of bounds`);
        });
    }
    for (const p of w.provinces) for (const b of p.buildings) {
        assert.ok(BUILDINGS[b.type], `building type ${b.type}`);
        assert.ok(b.level >= 1 && b.level <= 5, `level ${b.level}`);
        assert.ok(isInt(b.workers) && b.workers >= 0 && b.workers <= b.level * ECON.CAP_PER_LEVEL, `workers ${b.workers}`);
    }
}

test('setup: markets, buildings with owners, staffing, starting prices', () => {
    const w = newGame({ seed: SEED });
    assert.ok(w.markets.length >= Math.min(12, w.provinces.length) && w.markets.length <= 20, `${w.markets.length} markets`);
    for (const p of w.provinces) {
        assert.ok(w.markets[p.market], `province ${p.id} has no market`);
        assert.ok(w.markets[p.market].provinces.includes(p.id));
    }
    for (const m of w.markets) GOODS.forEach((g, i) => assert.equal(m.prices[i], GOOD_INFO[g].base));
    const kinds = new Set();
    let workers = 0;
    for (const p of w.provinces) for (const b of p.buildings) {
        kinds.add(b.owner.kind);
        workers += b.workers;
        const def = BUILDINGS[b.type];
        if (def.coastal) assert.ok(p.coastal, `${b.type} inland`);
    }
    for (const k of ['pop', 'char', 'inst', 'realm']) assert.ok(kinds.has(k), `no building owned by a ${k}`);
    assert.ok(workers > totalSize(w) * 0.8, `only ${workers} of ${totalSize(w)} employed at start`);
    assert.ok(w.ledger && w.ledger.coined > 0 && w.ledger.drift === 0);
    const ps = provinceStats(w, w.provinces[0].id);
    assert.ok(ps.population > 0 && Array.isArray(ps.buildings));
    const rs = realmStats(w, w.realms[0].id);
    assert.ok(rs.provinces > 0 && rs.population > 0);
});

test('determinism: same seed, same months, same world', () => {
    const a = newGame({ seed: SEED }), b = newGame({ seed: SEED });
    for (let i = 0; i < 18; i++) { tick(a); tick(b); }
    assert.equal(serialize(a), serialize(b));
});

test('conservation: economyTick only moves money; drift stays 0 alongside the other systems', () => {
    const w = newGame({ seed: SEED });
    for (let i = 0; i < 24; i++) {
        const before = moneySupply(w);
        economyTick(w); w.turn++;
        assert.equal(moneySupply(w), before, `month ${i}: money changed inside the economy`);
    }
    for (let i = 0; i < 24; i++) tick(w);
    assert.equal(w.ledger.drift, 0);
    // construction paid through the economy lands with the builders, not in the void
    const p = w.provinces.find((q) => w.pops.some((x) => x.province === q.id));
    const r = w.realms.find((x) => x.alive !== false); const before = moneySupply(w);
    r.treasury -= 1000; assert.equal(spendOnConstruction(w, p.id, 1000), 1000);
    assert.equal(moneySupply(w), before);
    checkBounds(w);
});

test('prices move a bounded step and stay within 20%..500% of base', () => {
    const w = newGame({ seed: SEED });
    const m = w.markets[0], g = GOODS.indexOf('tools'), base = GOOD_INFO.tools.base;
    m.prices[g] = base * 5;
    for (const pid of m.provinces) w.provinces.find((p) => p.id === pid).buildings = w.provinces.find((p) => p.id === pid).buildings.filter((b) => b.type !== 'smithy');
    for (const n of m.neighbors) w.markets[n].stock[g] = 0;
    m.stock[g] = 0;
    econMonths(w, 6);
    assert.equal(m.prices[g], base * 5, 'none to be had: tools stay at the ceiling');
    m.stock[g] = 1_000_000;
    const p0 = m.prices[g];
    econMonths(w, 1);
    assert.ok(m.prices[g] < p0 && m.prices[g] >= p0 - Math.max(1, Math.floor(p0 * ECON.PRICE_STEP_PCT / 100)), `glut: ${p0} → ${m.prices[g]}`);
    econMonths(w, 60);
    assert.equal(m.prices[g], Math.floor(base * ECON.PRICE_MIN_PCT / 100), 'a lasting glut sinks to the floor and no further');
    checkBounds(w);
});

test('a starving province shrinks', () => {
    const w = newGame({ seed: SEED });
    const p = w.provinces.filter((q) => w.pops.some((x) => x.province === q.id)).sort((a, b) => totalSize2(w, b) - totalSize2(w, a))[0];
    const start = totalSize2(w, p);
    for (let i = 0; i < 12; i++) {
        p.buildings = [];   // nothing grown, nothing earned
        for (const x of w.pops) if (x.province === p.id) x.wealth = 0;
        tick(w);
    }
    const end = totalSize2(w, p);
    assert.ok(end < start * 0.9, `starving province ${start} → ${end}`);
    assert.ok(w.pops.filter((x) => x.province === p.id).every((x) => x.needsMet < 40));
});
function totalSize2(w, p) { return w.pops.filter((x) => x.province === p.id).reduce((a, x) => a + x.size, 0); }

test('a higher tax rate raises realm income in the short term', () => {
    const a = newGame({ seed: SEED }), b = newGame({ seed: SEED });
    econMonths(a, 6); econMonths(b, 6);
    const r = a.realms.filter((x) => x.alive !== false).sort((x, y) => y.income - x.income)[0];
    b.realms.find((x) => x.id === r.id).taxRate = r.taxRate + 20;
    econMonths(a, 1); econMonths(b, 1);
    const ia = a.realms.find((x) => x.id === r.id).income, ib = b.realms.find((x) => x.id === r.id).income;
    assert.ok(ib > ia, `income at ${r.taxRate}%: ${ia}; at ${r.taxRate + 20}%: ${ib}`);
});

test('tariffs: goods crossing into another realm pay its tariff', () => {
    const w = newGame({ seed: SEED });
    econMonths(w, 2);
    let pair = null;
    for (const B of w.markets) for (const aid of B.neighbors) if (!pair && marketRealm(w, w.markets[aid]) !== marketRealm(w, B) && marketRealm(w, B) >= 0) pair = [w.markets[aid], B];
    assert.ok(pair, 'two neighbouring markets of different realms');
    const [A, B] = pair;
    const realm = w.realms.find((r) => r.id === marketRealm(w, B));
    realm.tariff = 20;
    const grain = GOODS.indexOf('grain');
    // B has no food of its own this month; A is overflowing with grain
    for (const pid of B.provinces) { const p = w.provinces.find((q) => q.id === pid); p.buildings = p.buildings.filter((b) => !['farm', 'pasture', 'fishery'].includes(b.type)); }
    for (const g of [0, 1, 2]) B.stock[g] = 0;
    for (const x of w.pops) if (B.provinces.includes(x.province)) x.wealth += 2000;
    A.stock[grain] = 200_000; A.prices[grain] = 2; B.prices[grain] = 50;
    B.cash += 100_000; w.ledger.total += 100_000; w.ledger.coined += 100_000;
    const t0 = realm.treasury;
    econMonths(w, 1);
    const flows = B.trade.filter((t) => t.from === A.id && t.good === 'grain');
    assert.ok(flows.length && flows[0].qty > 0, 'grain moved from A to B');
    assert.ok(flows[0].tariff > 0 && realm.budget.tariff >= flows[0].tariff, `tariff ${flows[0].tariff}, budget ${realm.budget.tariff}`);
    assert.ok(realm.income >= realm.budget.tariff);
    assert.notEqual(realm.treasury, t0);
    checkBounds(w);
});

test('tax farming routes the tax to the farmer, who pays the realm a fixed farm', () => {
    const a = newGame({ seed: SEED }), b = newGame({ seed: SEED });
    econMonths(a, 3); econMonths(b, 3);
    const holders = new Set(a.provinces.map((p) => p.holder));
    const farmers = new Set(a.provinces.filter((q) => q.taxCollector).map((q) => q.taxCollector.id));
    const farmer = a.characters.find((c) => c.alive !== false && !holders.has(c.id) && !farmers.has(c.id) && c.role !== 'merchant' && c.role !== 'ruler');
    assert.ok(farmer, 'a landless, non-merchant character');
    const p = a.provinces.filter((q) => q.owner >= 0 && q.controller === q.owner && !q.taxCollector).sort((x, y) => provinceStats(a, y.id).income - provinceStats(a, x.id).income)[0];
    b.provinces.find((q) => q.id === p.id).taxCollector = { kind: 'char', id: farmer.id };
    econMonths(a, 1); econMonths(b, 1);
    const pb = b.provinces.find((q) => q.id === p.id);
    const realmB = b.realms.find((r) => r.id === pb.owner);
    const farm = Math.floor(pb.econ.taxOwed * ECON.TAX_FARM_PCT / 100);
    assert.ok(pb.econ.tax > 0, 'the province paid tax');
    const realmA = a.realms.find((r) => r.id === pb.owner);
    assert.equal(pb.econ.farm, farm, 'the farmer paid the fixed farm');
    assert.equal(realmB.budget.farm - realmA.budget.farm, farm, 'and the realm got it');
    assert.ok(realmB.budget.tax + realmB.budget.vassalTax < realmA.budget.tax + realmA.budget.vassalTax, 'the realm no longer collects that tax itself');
    const wa = a.characters.find((c) => c.id === farmer.id).wealth, wb = b.characters.find((c) => c.id === farmer.id).wealth;
    assert.equal(wb - wa, pb.econ.tax - farm, 'the farmer kept the rest');
});

test('20 years: stable prices, modest growth, solvent realms, rich merchants, some poor', () => {
    // the economy alone: the growth target is the economy's own
    const e = newGame({ seed: SEED });
    const s0 = totalSize(e);
    econMonths(e, 240);
    const growth = Math.round((totalSize(e) - s0) * 100 / s0);
    assert.ok(growth >= 3 && growth <= 45, `population ${s0} → ${totalSize(e)} (${growth}%)`);
    checkBounds(e);
    assert.equal(e.ledger.drift, 0);
    assert.ok(e.pops.length <= ECON.MAX_POPS);

    // the whole game
    const w = newGame({ seed: SEED });
    const coined = moneySupply(w), w0 = totalSize(w);
    const initInst = Math.max(...w.institutions.map((i) => i.wealth));
    for (let i = 0; i < 240; i++) tick(w);
    checkBounds(w);
    assert.equal(w.ledger.drift, 0);
    assert.ok(moneySupply(w) <= coined * 2, `money ${coined} → ${moneySupply(w)}`);
    assert.ok(totalSize(w) >= w0 * 0.6, `population ${w0} → ${totalSize(w)}`);
    const alive = w.realms.filter((r) => r.alive !== false && w.provinces.some((p) => p.owner === r.id));
    const positive = alive.filter((r) => r.income > 0);
    assert.ok(positive.length >= alive.length * 0.75, `${positive.length}/${alive.length} realms with income`);
    const rich = w.institutions.filter((i) => i.kind === 'merchant_house' || i.kind === 'guild').sort((x, y) => y.wealth - x.wealth);
    assert.ok(rich.length && rich[0].wealth > initInst * 3, `richest house/guild ${rich[0] && rich[0].wealth} vs ${initInst} at start`);
    assert.ok(w.pops.some((p) => p.needsMet < 50), 'some pops are poor');
    assert.ok(w.pops.filter((p) => p.needsMet >= 70).length > w.pops.length / 2, 'most pops get by');
});
