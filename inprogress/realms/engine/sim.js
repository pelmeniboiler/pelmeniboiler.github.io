// The month tick: the one place the order of systems is decided. Deterministic: same world + same commands → same world.

import { createWorld } from './state.js';
import { generateTerrain } from './worldgen.js';
import { populateWorld } from './peoples.js';
import { setupEconomy, economyTick } from './economy.js';
import { politicsTick } from './politics.js';
import { warTick } from './war.js';
import { applyCommand } from './commands.js';
import { aiTick } from './ai.js';

/** a new world, ready to play: terrain → peoples and realms → economy → (optionally) years of history run by the AI */
export function newGame({ seed = 'realms', w = 56, h = 40, realms = 12, prehistoryYears = 0 } = {}) {
    const world = createWorld({ seed, w, h });
    generateTerrain(world);
    populateWorld(world, { realms });
    setupEconomy(world);
    world.settings.prehistoryYears = prehistoryYears;
    for (let m = 0; m < prehistoryYears * 12; m++) tick(world);
    return world;
}

/**
 * one month. `commands` are the human players' orders for this month; the AI's are generated inside.
 * Returns { results: [{command, ok, reason, events}] } for the given commands.
 */
export function tick(world, commands = []) {
    const results = commands.map((c) => ({ command: c, ...applyCommand(world, c) }));
    for (const c of aiTick(world)) applyCommand(world, c);
    economyTick(world);
    politicsTick(world);
    warTick(world);
    // expire modifiers
    world.modifiers = world.modifiers.filter((m) => m.until == null || m.until > world.turn);
    world.turn++;
    return { results };
}
