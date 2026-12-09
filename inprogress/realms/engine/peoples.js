// STUB (to be replaced by the full peoples system): enough cultures, realms, pops and characters, with every field
// ARCHITECTURE.md lists, for the economy, commands, AI and UI to be built against.
import { Rng } from './rng.js';
import { JOBS, TRAITS } from './defs.js';
import { newId } from './state.js';

export function populateWorld(world, { realms = 12 } = {}) {
    const rng = Rng.fromSeed(world.seed + ':peoples-stub');
    world.languages.push({ id: 0, name: 'Old Tongue', parent: -1, phonology: {}, words: {}, born: 0 });
    for (let c = 0; c < 3; c++) world.cultures.push({ id: c, name: 'Culture ' + c, parent: -1, language: 0, tenets: [['plains_raiders', 'agrarian', 'mercantile'][c]], homeland: c, pattern: c });
    for (let r = 0; r < 2; r++) world.religions.push({ id: r, name: 'Faith ' + r, parent: -1, tenets: [['zealous', 'tolerant'][r]], holySite: r, pattern: r });
    const land = world.provinces;
    for (const p of land) { p.name = 'Province ' + p.id; p.owner = -1; p.holder = -1; p.controller = -1; p.market = -1; p.buildings = []; p.control = 60; p.unrest = 10; p.devastation = 0; p.fort = 0; p.garrison = 0; p.taxCollector = null; }
    const n = Math.min(realms, land.length);
    const step = Math.floor(land.length / n);
    const mkChar = (realm, role, loc, culture) => {
        const c = { id: newId(world), name: 'Character ' + world.nextId, born: -12 * rng.range(20, 50), alive: true, died: null, culture, religion: culture % 2, languages: [0],
            traits: [rng.pick(TRAITS)], skills: { diplomacy: rng.range(2, 15), martial: rng.range(2, 15), stewardship: rng.range(2, 15), intrigue: rng.range(2, 15), learning: rng.range(2, 15) },
            wealth: rng.range(50, 400), prestige: 0, location: loc, realm, role, titles: [], institution: -1, heir: -1, family: 'House ' + world.nextId };
        world.characters.push(c); return c;
    };
    for (let r = 0; r < n; r++) {
        const cap = land[r * step];
        const culture = r % 3;
        const realm = { id: r, name: 'Realm ' + r, ruler: -1, capital: cap.id, culture, religion: culture % 2, treasury: 300, income: 0, expenses: 0, taxRate: 10, tariff: 5, overlord: -1, tribute: 0, pattern: r, alive: true, founded: 0 };
        world.realms.push(realm);
        const ruler = mkChar(r, 'ruler', cap.id, culture); realm.ruler = ruler.id;
        for (let k = 0; k < step; k++) { const p = land[r * step + k]; p.owner = r; p.controller = r; p.holder = ruler.id; ruler.titles.push(p.id); }
    }
    for (const p of land) {
        const culture = p.owner >= 0 ? world.realms[p.owner].culture : 0;
        for (const job of ['farmer', 'farmer', 'herder', 'artisan', 'merchant', 'priest', 'noble']) {
            world.pops.push({ id: newId(world), province: p.id, culture, religion: culture % 2, job, size: job === 'farmer' ? 8 : 2, wealth: 20, income: 0, needsMet: 80, literacy: 10, loyalty: 60, militancy: 10 });
        }
    }
    // a landless merchant and a community head, so non-state actors exist
    const m = mkChar(-1, 'merchant', land[1].id, 1); m.wealth = 2000;
    const h = mkChar(0, 'community_head', land[2].id, 2);
    world.institutions.push({ id: newId(world), kind: 'community', name: 'Community of Culture 2', leader: h.id, seat: land[2].id, culture: 2, religion: 0, job: null, wealth: 500, influence: 30 });
    h.institution = world.institutions[0].id;
}
