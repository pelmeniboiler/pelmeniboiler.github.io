// The AI: twenty years of an all-AI world. No crash; wars start and end; land changes hands; the AI's commands are
// valid; no war goes on forever; the same seed gives the same history.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, tick } from '../engine/sim.js';
import { serialize } from '../engine/state.js';
import { aiTick } from '../engine/ai.js';
import { applyCommand } from '../engine/commands.js';
import { economyTick } from '../engine/economy.js';
import { politicsTick } from '../engine/politics.js';
import { warTick, WAR } from '../engine/war.js';

/** sim.js's tick, with the AI's commands counted (keep in step with sim.js) */
function countedTick(world, stats) {
    for (const c of aiTick(world)) {
        const r = applyCommand(world, c);
        stats.total++; stats.byType[c.type] = (stats.byType[c.type] || 0) + 1;
        if (!r.ok) { stats.invalid++; stats.reasons[c.type + ': ' + r.reason.replace(/\d+/g, 'N')] = (stats.reasons[c.type + ': ' + r.reason.replace(/\d+/g, 'N')] || 0) + 1; }
    }
    economyTick(world);
    politicsTick(world);
    warTick(world);
    world.modifiers = world.modifiers.filter((m) => m.until == null || m.until > world.turn);
    world.turn++;
}

test('twenty years of an all-AI world', (t) => {
    const world = newGame({ seed: 'realms' });
    const owners = world.provinces.map((p) => p.owner);
    const stats = { total: 0, invalid: 0, byType: {}, reasons: {} };
    const kinds = {}; let lastId = 0;
    const warStart = new Map(), lengths = [];
    for (let m = 0; m < 240; m++) {
        countedTick(world, stats);
        for (const e of world.events) {
            if (e.id <= lastId) continue;
            kinds[e.kind] = (kinds[e.kind] || 0) + 1;
            if (e.kind === 'war') warStart.set(e.data.war, e.turn);
            if (e.kind === 'peace' && warStart.has(e.data.war)) lengths.push(e.turn - warStart.get(e.data.war));
        }
        lastId = world.events.at(-1)?.id ?? lastId;
        for (const w of world.wars) assert.ok(world.turn - w.start <= WAR.MAX_WAR_MONTHS + 1, `war ${w.id} has gone on ${world.turn - w.start} months`);
    }
    const changed = world.provinces.filter((p, i) => p.owner !== owners[i]).length;
    const ceded = world.events.filter((e) => e.kind === 'peace' && /cedes/.test(e.text)).length;
    t.diagnostic(`commands ${stats.total}, invalid ${stats.invalid} (${(100 * stats.invalid / Math.max(1, stats.total)).toFixed(2)}%)`);
    t.diagnostic(`wars ${kinds.war || 0}, peace ${kinds.peace || 0}, battles ${kinds.battle || 0}, occupations ${kinds.occupation || 0}, provinces ceded ${ceded}, owners changed ${changed}, realms fallen ${kinds.realm_fallen || 0}, war lengths ${lengths.join(',')}`);
    t.diagnostic('by type ' + JSON.stringify(stats.byType));
    if (stats.invalid) t.diagnostic('invalid ' + JSON.stringify(stats.reasons));
    assert.ok(stats.total > 1000, 'the AI acts');
    assert.ok(stats.invalid / stats.total < 0.01, 'the AI issues valid commands');
    assert.ok((kinds.war || 0) >= 2, 'wars start');
    assert.ok((kinds.peace || 0) >= 2, 'wars end');
    assert.ok((kinds.battle || 0) >= 1, 'armies fight');
    assert.ok(changed >= 1 || ceded >= 1, 'land changes hands');
    for (const k of ['build', 'invest', 'levy', 'army_move', 'proposal']) assert.ok(kinds[k] > 0, 'the AI does ' + k);
    for (const a of world.armies) assert.ok(a.size > 0 && world.provinces.some((p) => p.id === a.province));
    for (const r of world.realms) assert.ok(Number.isFinite(r.treasury));
});

test('the AI is deterministic', () => {
    const go = () => { const w = newGame({ seed: 'ai-det' }); for (let m = 0; m < 30; m++) tick(w); return serialize(w); };
    assert.equal(go(), go());
});

test('the AI leaves players alone and answers their proposals', () => {
    const world = newGame({ seed: 'ai-player' });
    const me = world.realms[0], them = world.realms[1];
    world.players = [me.ruler];
    const res = applyCommand(world, { type: 'propose_alliance', actor: me.ruler, args: { realm: them.id } });
    assert.ok(res.ok, res.reason);
    const cmds = [];
    for (let m = 0; m < 4; m++) { const out = aiTick(world); cmds.push(...out); for (const c of out) applyCommand(world, c); world.turn++; }
    assert.ok(!cmds.some((c) => c.actor === me.ruler), 'no orders for the player');
    assert.ok(cmds.some((c) => c.actor === them.ruler && (c.type === 'accept_proposal' || c.type === 'reject_proposal')), 'the AI answered');
});
