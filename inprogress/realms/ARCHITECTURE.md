# Realms (working name): architecture

A pop-based map strategy game where authority is a network of people, not a property of a realm. This folder is the
minimum viable product: terrain, peoples, realms, an economy of abstracted pops, war, a command set, an algorithmic
AI, and a phone-first two-colour map. Later layers (an LLM game master, LLM characters, conlangs in depth, lobbies)
sit on top of the command set and the event log described here.

It is self-contained so it can move to its own repository later (as claude-emoji and standard-flags did).

## Rules every file keeps

- **Deterministic.** No `Math.random`, no `Date`, no `Math.sin/cos/tan/exp/log/pow` with non-integer exponents in
  `engine/` (they differ between browsers). Use `engine/rng.js`. `+ - * /`, `Math.floor/round/sqrt/abs/min/max` are fine.
  Money and goods are integers (round explicitly). Iterate arrays in id order, never over object keys whose order
  could depend on insertion from random draws without sorting.
- **Engine is pure ES modules**, no dependencies, runs in Node 22 and in the browser unchanged. No DOM in `engine/`.
- **The UI keeps the site's house rules** (/CLAUDE.md): theme colours only (two: `--text-color` on `--win-bg-color`),
  no motion (no transitions/animations/smooth scrolling), theme cursors (`var(--cur-pointer, pointer)` etc., never a
  bare `cursor: pointer`), `pelmeniDialog` from /scripts/native.js not alert/confirm/prompt, the site's stylesheet.
- **Never write the Name.** Generated names pass `nameIsAllowed()` (engine/state.js). No deity names or the word for
  a deity in any language in generated text; religions are described by tenets and holy places.
- **Small.** About 1,400 pops at most across the world: pops are abstractions (a pop is a group of size `size`, in
  hundreds of people, sharing province, culture, religion and job).

## Files and owners

| File | What | Exports |
|---|---|---|
| `engine/rng.js` | seeded PRNG (sfc32) | `Rng`, `rngOf(world)`, `hashString`, `seedState` |
| `engine/defs.js` | vocabulary: terrain, goods, buildings/jobs, needs, tenets, traits, roles | constants |
| `engine/state.js` | world shape, ids, event log, hex helpers, modifiers, save/load | `createWorld`, `newId`, `logEvent`, `hexNeighbors`, `hexDistance`, `modSum`, `addModifier`, `serialize`, `deserialize`, `dateString`, `nameIsAllowed` … |
| `engine/sim.js` | the month tick and `newGame` | `newGame(opts)`, `tick(world, commands)` |
| `engine/worldgen.js` | terrain, rivers, resources, provinces | `generateTerrain(world)` |
| `engine/names.js` | languages: phonology, words, names, daughter languages by sound change | `makeLanguage(rng, parent?)`, `makeName(world, languageId, kind)` |
| `engine/peoples.js` | languages, cultures, religions, pops, realms, characters, institutions, relations | `populateWorld(world, {realms})` |
| `engine/economy.js` | markets, buildings, production, consumption, prices, trade, wages/profit, taxes/tariffs/tribute, investment, growth | `setupEconomy(world)`, `economyTick(world)`, `provinceStats(world, id)`, `realmStats(world, id)` |
| `engine/politics.js` | opinions, compliance, control, unrest, revolts, ageing/death/succession, character emergence, institutions' influence | `politicsTick(world)`, `opinion(world, a, b)`, `compliance(world, provId)`, `realmPower(world, realmId)` |
| `engine/war.js` | armies, movement, battles, sieges, occupation, war score, peace | `warTick(world)`, plus helpers used by commands/ai |
| `engine/commands.js` | the command set: validate + apply; self-describing | `COMMANDS`, `applyCommand(world, cmd)`, `listCommands(world, actorId)`, `validateCommand(world, cmd)` |
| `engine/ai.js` | algorithmic AI for every character not in `world.players` | `aiTick(world)` → commands |
| `index.html`, `ui/*.js`, `ui/realms.css` | the game in the browser | — |
| `test/*.test.mjs` | `node --test` suites, one per system | — |

Cross-module imports allowed: everything may import `defs`, `state`, `rng`. `economy` → `politics.compliance`.
`commands` → `war`, `politics`, `economy`. `ai` → `commands`, `politics`, `economy`, `war`. `politics` → `names`, `peoples` (makeCharacter, addRelation, hops),
`economy.provinceStats`. `peoples` → `names`. Nothing imports `ui/`.

## Tick order (engine/sim.js)

1. players' commands (validated, applied; results returned)
2. `aiTick` → commands for every AI character, applied the same way (the AI has no powers a player lacks)
3. `economyTick`: production → consumption → prices → trade → income to owners → taxes, tariffs, tribute → investment → growth
4. `politicsTick`: opinions → compliance/control → unrest → revolts → ageing/death/succession → emergence
5. `warTick`: movement → battles → sieges/occupation → war score → AI peace acceptance
6. modifiers expire; `world.turn++` (one turn = one month)

## The world (engine/state.js `createWorld`)

Map: hex grid `w × h` (default 56 × 40), odd-r offset. Per-tile typed arrays: `elevation` (<0 water), `moisture`,
`temperature`, `terrain` (TERRAIN), `river` (flow, 0 none), `resource` (RESOURCE), `province` (id or −1).

**province** `{ id, name, tiles: [tile], center: tile, neighbors: [provId], seaNeighbors: [provId], terrain, coastal, river,
resources: [RESOURCE], urban: 0..3, owner: realmId|-1, holder: charId|-1, controller: realmId|-1, market: marketId, buildings: [building],
control: 0..100, unrest: 0..100, devastation: 0..100, fort: 0..3, garrison: int, taxCollector: {kind,id}|null }`
- Geometry fields (`id … urban`, `seaNeighbors`) are set by worldgen; `name` by peoples (worldgen leaves `''`).
  `seaNeighbors` = provinces reachable across ≤3 ocean tiles (sorted, symmetric; may overlap `neighbors`), plus a
  longer link where needed so no island is cut off from the rest.
- `owner` = whose realm it belongs to by right; `controller` = who occupies it now (= owner in peace);
  `holder` = the character who governs it (the realm's ruler, or a vassal).
- `control` = how firmly the holder governs locally; `taxCollector` = who holds the right to collect its tax
  (`null` = the holder's realm treasury; or `{kind:'char', id}` a tax farmer, `{kind:'inst', id}` e.g. a temple).

**building** `{ type (BUILDINGS key), level: 1..5, owner: {kind:'pop'|'char'|'inst'|'realm', id}, workers: int (pop-size
units employed, set by economy), profit: int (last month) }`

**pop** `{ id, province, culture, religion, job (JOBS), size (hundreds of people, ≥1), wealth, income, needsMet: 0..100,
literacy: 0..100, loyalty: 0..100, militancy: 0..100 }`

**market** `{ id, name, provinces: [id], center: provId, prices: [int per GOODS index], supply: [], demand: [], stock: [] }`

**language** `{ id, name, parent: id|-1, phonology: {...}, words: {meaning: word}, born: turn }`
**culture** `{ id, name, parent, language, tenets: [CULTURE_TENETS key], homeland: provId, pattern: int }`
**religion** `{ id, name, parent, tenets: [RELIGION_TENETS key], holySite: provId, pattern: int }`

**realm** `{ id, name, ruler: charId, capital: provId, culture, religion, treasury, income, expenses, taxRate: 0..50,
tariff: 0..50, overlord: realmId|-1, tribute: 0..50 (percent of income owed to overlord), pattern: int, alive: bool, founded: turn }`

**character** `{ id, name, born: turn, alive, died: turn|null, culture, religion, languages: [id], traits: [TRAITS],
skills: {diplomacy, martial, stewardship, intrigue, learning: 0..20}, wealth, prestige, location: provId, realm: realmId|-1
(realm they live in / serve), role (ROLES), titles: [provId] (provinces held), institution: instId|-1 (leads), heir: charId|-1,
family: dynasty string }`

**institution** `{ id, kind (INSTITUTION_KINDS), name, leader: charId, seat: provId, culture|-1, religion|-1, job|null
(for guilds: which job's pops it represents), wealth, influence: 0..100 }` — e.g. a weavers' guild, a temple hierarchy,
a merchant house, a community without a state of its own (a culture's minority in a realm not of its culture),
a mercenary company.

**relation** `{ a: charId, b: charId, type (RELATION_TYPES), value: −100..100, since: turn }` — `liege` means b is a's liege.
Opinion of a toward b = sum of relation values + trait affinities + shared culture/religion + modifiers (`politics.opinion`).

**army** `{ id, realm, commander: charId|-1, province, size (men), morale: 0..100, path: [provId], mercenary: bool,
company: instId|-1 }`
**war** `{ id, attacker: realmId, defender: realmId, attackerAllies: [], defenderAllies: [], goal: {type:'conquer',province}|
{type:'vassalize'}|{type:'tribute'}, score: −100..100 (+ favours attacker), start: turn }`
**proposal** `{ id, kind, from: charId, to: charId, terms: {}, turn, expires: turn }` — peace, alliance, vassalage, loan,
service (mercenary contract), grant.

**modifier** `{ id, target: {kind:'province'|'realm'|'char'|'pop'|'culture'|'religion', id}, stat, value, until, cause }`.
Stats read by systems (percent unless noted): `production`, `trade`, `tax`, `growth`, `unrest` (points), `control`
(points), `attack`, `defence`, `morale` (points), `opinion` (points; for target char, from everyone), `levy`.
These are how later systems (the game master) create effects: any system that computes one of these stats adds
`modSum(world, kind, id, stat)`.

**event** `{ id, turn, kind, text, who: [charId], realms: [id], provinces: [id], data }` — the log. Every meaningful thing
any system does is logged with a plain-English `text`, so the UI, the AI and later the LLM game master can read it.

## Commands

A command is `{ type, actor: charId, args: {...} }`. `COMMANDS[type] = { label, who: 'ruler'|'holder'|'any'|..., args:
{name: {type:'province'|'realm'|'char'|'army'|'int'|'building'|'string'|'war'|'proposal', min?, max?, desc}}, desc,
validate(world, actor, args) → null | reason string, apply(world, actor, args) → events }`.
`listCommands(world, actorId)` returns the commands this actor may issue now with their argument schemas: the UI builds
its forms from it, and an LLM will read the same list. All authority goes through characters: a realm acts through its
ruler; a landless character acts with their own wealth, relationships and institution.

## Pops are abstractions

Target ~6–10 pops per land province, ~150–180 land provinces, ≤ 1,400 pops. A pop splits when it grows past a size or
when part of it changes job/religion; pops of identical (province, culture, religion, job) merge.

## Tests

`node --test inprogress/realms/test/` (also `npm run test:realms` at the site root). Each system has its own suite that
builds a world with `newGame` (or a fixture) and checks invariants: determinism (same seed → same serialised world),
conservation (goods and money don't appear from nowhere), bounds (no NaN, no negative sizes), and behaviour.
