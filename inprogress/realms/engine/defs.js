// The shared vocabulary: terrains, goods, buildings and jobs, tenets, traits. Every system reads these; only this
// file defines them. Numbers are integers unless noted. Amounts of goods are "units"; money is "coin" (integer).

export const TERRAIN = {
    OCEAN: 0, LAKE: 1, COAST: 2, PLAINS: 3, GRASSLAND: 4, FOREST: 5, HILLS: 6, MOUNTAINS: 7,
    DESERT: 8, MARSH: 9, TUNDRA: 10, STEPPE: 11, JUNGLE: 12,
};
export const TERRAIN_NAMES = Object.fromEntries(Object.entries(TERRAIN).map(([k, v]) => [v, k.toLowerCase()]));
export const isWater = (t) => t === TERRAIN.OCEAN || t === TERRAIN.LAKE;

// Per terrain: how many people the land feeds (per tile, in pop-size units), movement cost (army months ×10),
// defence bonus (percent), and which jobs it favours.
export const TERRAIN_INFO = {
    [TERRAIN.OCEAN]:     { carry: 0,  move: 10, defence: 0,  label: 'ocean' },
    [TERRAIN.LAKE]:      { carry: 0,  move: 10, defence: 0,  label: 'lake' },
    [TERRAIN.COAST]:     { carry: 8,  move: 10, defence: 0,  label: 'coast' },
    [TERRAIN.PLAINS]:    { carry: 12, move: 10, defence: 0,  label: 'plains' },
    [TERRAIN.GRASSLAND]: { carry: 9,  move: 10, defence: 0,  label: 'grassland' },
    [TERRAIN.STEPPE]:    { carry: 4,  move: 10, defence: 0,  label: 'steppe' },
    [TERRAIN.FOREST]:    { carry: 5,  move: 15, defence: 20, label: 'forest' },
    [TERRAIN.JUNGLE]:    { carry: 4,  move: 20, defence: 30, label: 'jungle' },
    [TERRAIN.HILLS]:     { carry: 5,  move: 15, defence: 30, label: 'hills' },
    [TERRAIN.MOUNTAINS]: { carry: 2,  move: 25, defence: 60, label: 'mountains' },
    [TERRAIN.DESERT]:    { carry: 1,  move: 20, defence: 10, label: 'desert' },
    [TERRAIN.MARSH]:     { carry: 3,  move: 20, defence: 30, label: 'marsh' },
    [TERRAIN.TUNDRA]:    { carry: 1,  move: 15, defence: 10, label: 'tundra' },
};

// Goods. base = the price (coin per unit) a market starts at and drifts around.
export const GOODS = ['grain', 'livestock', 'fish', 'timber', 'stone', 'iron', 'salt', 'cloth', 'tools', 'wine', 'horses', 'luxuries'];
export const GOOD = Object.fromEntries(GOODS.map((g, i) => [g.toUpperCase(), i]));
export const GOOD_INFO = {
    grain: { base: 10, food: true }, livestock: { base: 14, food: true }, fish: { base: 12, food: true },
    timber: { base: 8 }, stone: { base: 8 }, iron: { base: 20 }, salt: { base: 16 },
    cloth: { base: 18 }, tools: { base: 30 }, wine: { base: 24 }, horses: { base: 40 }, luxuries: { base: 60 },
};

// Map resources: a tile may have one; it lets a building produce more of something.
export const RESOURCES = ['none', 'iron', 'salt', 'stone', 'horses', 'wine', 'fish', 'gems', 'timber'];
export const RESOURCE = Object.fromEntries(RESOURCES.map((r, i) => [r.toUpperCase(), i]));

// Jobs (what a pop does) and the buildings that employ them. A building of level L employs up to L*jobsPerLevel pops'
// worth of people (pop size units, see ARCHITECTURE.md). inputs/outputs are per 100 workers per month.
export const JOBS = ['farmer', 'herder', 'fisher', 'woodcutter', 'miner', 'artisan', 'merchant', 'priest', 'soldier', 'noble', 'scholar'];
export const BUILDINGS = {
    farm:      { job: 'farmer',     out: { grain: 14 },          in: {},                       terrain: ['plains', 'grassland', 'coast', 'marsh', 'jungle'], cost: 80 },
    pasture:   { job: 'herder',     out: { livestock: 8 },       in: {},                       terrain: ['grassland', 'steppe', 'hills', 'plains', 'tundra', 'desert'], cost: 60 },
    stud:      { job: 'herder',     out: { horses: 3 },          in: { grain: 2 },             resource: 'horses', terrain: ['steppe', 'grassland', 'plains'], cost: 150 },
    fishery:   { job: 'fisher',     out: { fish: 10 },           in: { timber: 1 },            coastal: true, cost: 70 },
    lumbercamp:{ job: 'woodcutter', out: { timber: 12 },         in: { tools: 1 },             terrain: ['forest', 'jungle', 'hills'], cost: 60 },
    quarry:    { job: 'miner',      out: { stone: 10 },          in: { tools: 1 },             terrain: ['hills', 'mountains'], cost: 90 },
    mine:      { job: 'miner',      out: { iron: 6 },            in: { tools: 1, timber: 1 },  resource: 'iron', cost: 160 },
    saltworks: { job: 'miner',      out: { salt: 6 },            in: { timber: 1 },            resource: 'salt', cost: 120 },
    vineyard:  { job: 'farmer',     out: { wine: 5 },            in: {},                       resource: 'wine', cost: 140 },
    weaver:    { job: 'artisan',    out: { cloth: 8 },           in: { livestock: 3 },         urban: true, cost: 150 },
    smithy:    { job: 'artisan',    out: { tools: 5 },           in: { iron: 3, timber: 2 },   urban: true, cost: 200 },
    jeweller:  { job: 'artisan',    out: { luxuries: 2 },        in: { tools: 1 },             resource: 'gems', urban: true, cost: 250 },
    market:    { job: 'merchant',   out: {},                     in: {},                       urban: true, cost: 180 },  // trade capacity
    temple:    { job: 'priest',     out: {},                     in: { wine: 1 },              cost: 150 },               // piety, literacy
    barracks:  { job: 'soldier',    out: {},                     in: { grain: 4, iron: 1 },    cost: 200 },               // levy cap
    school:    { job: 'scholar',    out: {},                     in: { cloth: 1 },             urban: true, cost: 220 },  // literacy, tech
    manor:     { job: 'noble',      out: {},                     in: { wine: 1, luxuries: 1 }, cost: 300 },               // control
};
export const BUILDING_TYPES = Object.keys(BUILDINGS);
export const WORKERS_PER_LEVEL = 100;   // pop-size units one building level employs

// What 100 people consume per month, by job class. Unmet needs raise unrest and slow growth.
export const NEEDS = {
    basic: { food: 10, cloth: 1 },               // everyone; "food" = any food good, cheapest first
    middle: { food: 10, cloth: 2, tools: 1, wine: 1 },      // artisan, merchant, priest, scholar
    high: { food: 12, cloth: 3, wine: 2, luxuries: 1 },     // noble
};
export const JOB_CLASS = { farmer: 'basic', herder: 'basic', fisher: 'basic', woodcutter: 'basic', miner: 'basic', soldier: 'basic',
    artisan: 'middle', merchant: 'middle', priest: 'middle', scholar: 'middle', noble: 'high' };

// Culture tenets: each favours terrains (expansion, combat, growth) and/or activities. Effects are percent modifiers.
export const CULTURE_TENETS = {
    plains_raiders:   { label: 'plains raiders',   terrain: { plains: 20, steppe: 25, grassland: 20 }, attack: 15, expansion: 30 },
    horse_lords:      { label: 'horse lords',      terrain: { steppe: 30, grassland: 15 }, attack: 10, produce: { horses: 30 } },
    seafarers:        { label: 'seafarers',        terrain: { coast: 25 }, produce: { fish: 25 }, trade: 20 },
    mountaineers:     { label: 'mountaineers',     terrain: { mountains: 30, hills: 20 }, defence: 20, produce: { iron: 15, stone: 15 } },
    forest_folk:      { label: 'forest folk',      terrain: { forest: 30, jungle: 20 }, defence: 15, produce: { timber: 20 } },
    agrarian:         { label: 'agrarian',         terrain: { plains: 15, grassland: 10 }, produce: { grain: 20 }, growth: 15 },
    pastoral:         { label: 'pastoral',         terrain: { grassland: 20, hills: 10 }, produce: { livestock: 25 } },
    mercantile:       { label: 'mercantile',       trade: 30, produce: { cloth: 10, luxuries: 10 } },
    martial:          { label: 'martial',          attack: 15, defence: 10, levy: 25 },
    artisans:         { label: 'artisans',         produce: { tools: 20, cloth: 15, luxuries: 15 } },
    desert_wanderers: { label: 'desert wanderers', terrain: { desert: 40, steppe: 10 }, trade: 10 },
    marsh_dwellers:   { label: 'marsh dwellers',   terrain: { marsh: 40, coast: 10 }, defence: 20 },
    communal:         { label: 'communal',         growth: 10, unrest: -15 },
    litigious:        { label: 'litigious',        control: 15 },
    oral_tradition:   { label: 'oral tradition',   literacy: -20, unrest: -10 },
};
export const RELIGION_TENETS = {
    proselytizing: { label: 'proselytizing', conversion: 40 },
    tolerant:      { label: 'tolerant',      minorityUnrest: -50 },
    zealous:       { label: 'zealous',       attack: 10, minorityUnrest: 30, conversion: 20 },
    ascetic:       { label: 'ascetic',       needs: -15, growth: -5 },
    hierarchical:  { label: 'hierarchical',  control: 10, clergyInfluence: 30 },
    ancestral:     { label: 'ancestral',     unrest: -10, conversion: -30 },
    scriptural:    { label: 'scriptural',    literacy: 25 },
    pacifist:      { label: 'pacifist',      attack: -20, unrest: -10, levy: -30 },
    mercantile:    { label: 'mercantile',    trade: 15 },
    pastoral_rite: { label: 'pastoral rite', produce: { livestock: 15 } },
};

export const TRAITS = ['brave', 'craven', 'ambitious', 'content', 'greedy', 'generous', 'pious', 'cynical', 'just', 'cruel',
    'diligent', 'lazy', 'honest', 'deceitful', 'reformer', 'traditionalist', 'scholarly', 'zealous', 'patient', 'wrathful'];
export const TRAIT_OPPOSITES = { brave: 'craven', ambitious: 'content', greedy: 'generous', pious: 'cynical', just: 'cruel',
    diligent: 'lazy', honest: 'deceitful', reformer: 'traditionalist', patient: 'wrathful' };
export const SKILLS = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning'];

// Characters' roles. Only 'ruler' and 'vassal' hold land; the rest have sway through what they own and whom they lead.
export const ROLES = ['ruler', 'vassal', 'guildmaster', 'merchant', 'priest', 'community_head', 'mercenary', 'adventurer', 'courtier'];
// Institutions: actors that aren't states.
export const INSTITUTION_KINDS = ['guild', 'clergy', 'merchant_house', 'community', 'mercenary_company'];

// Relationship types between characters (and characters ↔ institutions).
export const RELATION_TYPES = ['liege', 'kin', 'spouse', 'debt', 'patron', 'protection', 'rival', 'friend', 'ally'];

export const MONTHS_PER_YEAR = 12;
export const START_YEAR = 1;
