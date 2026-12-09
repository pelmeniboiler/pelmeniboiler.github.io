// The panels: what's known about a province, a realm, a person, yourself, your accounts, and what happened.
// Each takes the world and a context of callbacks ({ showProv, showRealm, showChar, … }) and returns nodes.

import { TERRAIN_INFO, RESOURCES, GOODS, SKILLS } from '../engine/defs.js';
import { dateString } from '../engine/state.js';
import * as economy from '../engine/economy.js';
import * as politics from '../engine/politics.js';
import { h, num, words, cap, charOf, realmOf, instOf, provOf, cultureOf, religionOf, table, facts, age } from './util.js';
import { fmtMen } from './map.js';

const safe = (f, fallback = null) => { try { return f(); } catch (e) { console.warn(e); return fallback; } };

// ── links between panels ──
export function link(kind, id, text, ctx) {
    if (id == null || id < 0 || text == null) return text ?? '–';
    const go = { prov: ctx.showProv, realm: ctx.showRealm, char: ctx.showChar }[kind];
    return h('button', { type: 'button', class: 'link', 'data-kind': kind, 'data-id': id, onclick: () => go(id) }, text);
}
const charLink = (w, id, ctx) => { const c = charOf(w, id); return c ? link('char', id, c.name + (c.alive === false ? ' †' : ''), ctx) : '–'; };
const realmLink = (w, id, ctx) => { const r = realmOf(w, id); return r ? link('realm', id, r.name, ctx) : '–'; };
const provLink = (w, id, ctx) => { const p = provOf(w, id); return p ? link('prov', id, p.name || `Province ${id}`, ctx) : '–'; };
const ownerOf = (w, o, ctx) => {
    if (!o) return '–';
    if (o.kind === 'char') return charLink(w, o.id, ctx);
    if (o.kind === 'realm') return realmLink(w, o.id, ctx);
    if (o.kind === 'inst') return instOf(w, o.id)?.name || 'an institution';
    if (o.kind === 'pop') { const p = w.pops.find((x) => x.id === o.id); return p ? `${words(p.job)}s (${cultureOf(w, p.culture)?.name || '?'})` : 'the people'; }
    return words(o.kind);
};

/** any value an engine function returns, drawn as well as its shape allows */
export function anyValue(v, depth = 0) {
    if (v == null) return '–';
    if (typeof v === 'number') return num(v);
    if (typeof v !== 'object') return String(v);
    if (Array.isArray(v)) {
        if (v.length === GOODS.length && v.every((x) => typeof x === 'number')) return table(['good', 'amount'], GOODS.map((g, i) => [g, num(v[i])]).filter((r, i) => v[i]));
        if (v.every((x) => typeof x !== 'object' || x == null)) return v.map((x) => (typeof x === 'number' ? num(x) : String(x))).join(', ') || '–';
        const keys = [...new Set(v.flatMap((x) => Object.keys(x || {})))].slice(0, 8);
        return table(keys.map(words), v.slice(0, 50).map((x) => keys.map((k) => (typeof x[k] === 'object' && x[k] ? JSON.stringify(x[k]) : typeof x[k] === 'number' ? num(x[k]) : String(x[k] ?? '–')))));
    }
    const entries = Object.entries(v);
    if (entries.length && entries.every(([k, x]) => typeof x === 'number') && entries.every(([k]) => GOODS.includes(k))) return table(['good', 'amount'], entries.map(([k, x]) => [k, num(x)]));
    if (depth > 2) return JSON.stringify(v);
    return facts(entries.map(([k, x]) => [cap(words(k)), anyValue(x, depth + 1)]));
}

// ── Province ──
export function provincePanel(w, id, ctx) {
    const out = [provincePicker(w, id, ctx)];
    const p = provOf(w, id);
    if (!p) return out;
    const realm = realmOf(w, p.owner);
    const occupied = p.controller >= 0 && p.controller !== p.owner;
    const market = w.markets.find((m) => m.id === p.market);
    const tax = p.taxCollector ? (p.taxCollector.kind === 'char' ? charLink(w, p.taxCollector.id, ctx) : instOf(w, p.taxCollector.id)?.name || 'an institution') : (realm ? 'the realm' : '–');
    out.push(h('h2', { class: 'name' }, p.name || `Province ${p.id}`));
    out.push(facts([
        ['Terrain', [TERRAIN_INFO[p.terrain]?.label || '–', p.coastal ? ', coast' : '', p.river ? ', river' : ''].join('')],
        ['Realm', realm ? realmLink(w, p.owner, ctx) : 'nobody’s'],
        ['Held by', charLink(w, p.holder, ctx)],
        occupied ? ['Occupied by', realmLink(w, p.controller, ctx)] : null,
        ['Control', num(p.control)], ['Unrest', num(p.unrest)],
        p.devastation ? ['Devastation', num(p.devastation)] : null,
        ['Fort', num(p.fort)], ['Garrison', num(p.garrison)],
        p.urban ? ['Town', '▪'.repeat(p.urban)] : null,
        p.resources?.length ? ['Resources', p.resources.map((r) => RESOURCES[r] || r).join(', ')] : null,
        ['Market', market?.name || '–'], ['Tax goes to', tax],
    ]));
    const st = safe(() => economy.provinceStats?.(w, p.id));
    if (st && Object.values(st).some((v) => v && (typeof v !== 'object' || Object.keys(v).length))) out.push(h('details', { class: 'block' }, h('summary', {}, 'Accounts'), anyValue(st)));

    const pops = w.pops.filter((x) => x.province === p.id).sort((a, b) => b.size - a.size || a.id - b.id);
    const total = pops.reduce((s, x) => s + (x.size || 0), 0);
    out.push(h('section', { class: 'block' }, h('h3', {}, `People (${num(total * 100)})`),
        pops.length ? table(['culture', 'religion', 'job', 'size', 'wealth', 'needs'], pops.map((x) => [cultureOf(w, x.culture)?.name || '?', religionOf(w, x.religion)?.name || '?', words(x.job), num(x.size), num(x.wealth), `${num(x.needsMet)}%`]), 'pops') : h('p', { class: 'quiet' }, 'Nobody.')));

    if (p.buildings?.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Buildings'),
        table(['building', 'level', 'owner', 'workers', 'profit'], p.buildings.map((b) => [words(b.type), num(b.level), ownerOf(w, b.owner, ctx), num(b.workers), num(b.profit)]))));

    if (market && market.prices?.length) out.push(h('details', { class: 'block' }, h('summary', {}, `Prices at ${market.name || 'market'}`),
        table(['good', 'price', 'supply', 'demand'], GOODS.map((g, i) => [g, num(market.prices[i]), num(market.supply?.[i]), num(market.demand?.[i])]))));

    const people = w.characters.filter((c) => c.alive !== false && c.location === p.id);
    if (people.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Here'), h('ul', { class: 'plain' }, people.map((c) => h('li', {}, charLink(w, c.id, ctx), ` · ${words(c.role)}`)))));
    const armies = w.armies.filter((a) => a.province === p.id);
    if (armies.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Armies'), h('ul', { class: 'plain' }, armies.map((a) => h('li', {}, `${fmtMen(a.size)} men of `, realmLink(w, a.realm, ctx), a.commander >= 0 ? [' under ', charLink(w, a.commander, ctx)] : '', `, morale ${num(a.morale)}`)))));
    return out;
}
function provincePicker(w, id, ctx) {
    const sel = h('select', { id: 'prov-pick' }, h('option', { value: '-1' }, '—'), w.provinces.filter((p) => p.tiles?.length).slice().sort((a, b) => (a.name || '').localeCompare(b.name || '')).map((p) => h('option', { value: String(p.id), selected: p.id === id }, p.name || `Province ${p.id}`)));
    sel.addEventListener('change', () => ctx.showProv(+sel.value, true));
    return h('div', { class: 'field picker' }, h('label', { htmlFor: 'prov-pick' }, 'Province'), sel);
}

// ── Realm ──
export function realmPanel(w, id, ctx) {
    const sel = h('select', { id: 'realm-pick' }, h('option', { value: '-1' }, '—'), w.realms.filter((r) => r.alive !== false).slice().sort((a, b) => a.name.localeCompare(b.name)).map((r) => h('option', { value: String(r.id), selected: r.id === id }, r.name)));
    sel.addEventListener('change', () => ctx.showRealm(+sel.value));
    const out = [h('div', { class: 'field picker' }, h('label', { htmlFor: 'realm-pick' }, 'Realm'), sel)];
    const r = realmOf(w, id);
    if (!r) return out;
    const provs = w.provinces.filter((p) => p.owner === r.id);
    const power = safe(() => politics.realmPower?.(w, r.id));
    out.push(h('h2', { class: 'name' }, r.name + (r.alive === false ? ' (fallen)' : '')));
    out.push(facts([
        ['Ruler', charLink(w, r.ruler, ctx)], ['Capital', provLink(w, r.capital, ctx)],
        ['Culture', cultureOf(w, r.culture)?.name], ['Religion', religionOf(w, r.religion)?.name],
        ['Treasury', num(r.treasury)], ['Income', num(r.income)], ['Expenses', num(r.expenses)],
        ['Tax', `${num(r.taxRate)}%`], ['Tariff', `${num(r.tariff)}%`],
        r.overlord >= 0 ? ['Overlord', realmLink(w, r.overlord, ctx)] : null,
        r.overlord >= 0 ? ['Tribute', `${num(r.tribute)}%`] : null,
        ['Provinces', num(provs.length)],
        power != null ? ['Power', typeof power === 'object' ? anyValue(power) : num(power)] : null,
        ['Founded', dateString(r.founded || 0)],
    ]));
    const vassals = w.realms.filter((x) => x.overlord === r.id && x.alive !== false);
    const vassalChars = w.characters.filter((c) => c.alive !== false && c.role === 'vassal' && c.realm === r.id);
    if (vassals.length || vassalChars.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Vassals'), h('ul', { class: 'plain' },
        vassals.map((v) => h('li', {}, realmLink(w, v.id, ctx), ` (tribute ${num(v.tribute)}%)`)),
        vassalChars.map((c) => h('li', {}, charLink(w, c.id, ctx), ` · ${c.titles?.length || 0} provinces`)))));
    const wars = w.wars.filter((x) => [x.attacker, x.defender, ...(x.attackerAllies || []), ...(x.defenderAllies || [])].includes(r.id));
    out.push(h('section', { class: 'block' }, h('h3', {}, 'Wars'), wars.length ? h('ul', { class: 'plain' }, wars.map((x) => warItem(w, x, ctx))) : h('p', { class: 'quiet' }, 'At peace.')));
    const armies = w.armies.filter((a) => a.realm === r.id);
    if (armies.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Armies'), h('ul', { class: 'plain' }, armies.map((a) => h('li', {}, `${fmtMen(a.size)} at `, provLink(w, a.province, ctx), a.mercenary ? ' (hired)' : '')))));
    out.push(h('details', { class: 'block' }, h('summary', {}, `Provinces (${provs.length})`), h('ul', { class: 'plain cols' }, provs.map((p) => h('li', {}, provLink(w, p.id, ctx))))));
    return out;
}
function warItem(w, x, ctx) {
    const goal = x.goal ? (x.goal.type === 'conquer' ? ['to take ', provLink(w, x.goal.province, ctx)] : words(x.goal.type)) : '';
    return h('li', {}, realmLink(w, x.attacker, ctx), ' against ', realmLink(w, x.defender, ctx), ', ', goal, ` · score ${num(x.score)} · since ${dateString(x.start || 0)}`);
}

// ── Character ──
export function charPanel(w, id, ctx) {
    const c = charOf(w, id);
    if (!c) return [h('p', { class: 'quiet' }, 'Nobody chosen.')];
    const realm = realmOf(w, c.realm), inst = instOf(w, c.institution);
    const out = [h('h2', { class: 'name' }, c.name + (c.alive === false ? ' †' : ''))];
    out.push(facts([
        ['Role', cap(words(c.role)) + (c.role === 'ruler' && realm ? ` of ${realm.name}` : '')],
        ['Age', c.alive === false ? `${num(age(w, c))} (died ${dateString(c.died ?? w.turn)})` : num(age(w, c))],
        ['Realm', realm ? realmLink(w, realm.id, ctx) : 'none'],
        ['In', provLink(w, c.location, ctx)],
        ['Culture', cultureOf(w, c.culture)?.name], ['Religion', religionOf(w, c.religion)?.name],
        ['Wealth', num(c.wealth)], ['Prestige', num(c.prestige)],
        ['Family', c.family], c.heir >= 0 ? ['Heir', charLink(w, c.heir, ctx)] : null,
        inst ? ['Leads', `${inst.name} (${words(inst.kind)}, influence ${num(inst.influence)}, wealth ${num(inst.wealth)})`] : null,
        ['Traits', (c.traits || []).join(', ') || '–'],
    ]));
    out.push(h('section', { class: 'block' }, h('h3', {}, 'Skills'), table(SKILLS.map((s) => s.slice(0, 4)), [SKILLS.map((s) => num(c.skills?.[s]))], 'skills')));
    if (c.titles?.length) out.push(h('section', { class: 'block' }, h('h3', {}, `Holds (${c.titles.length})`), h('ul', { class: 'plain cols' }, c.titles.map((p) => h('li', {}, provLink(w, p, ctx))))));
    const rels = w.relations.filter((r) => r.a === c.id || r.b === c.id);
    const others = new Map();
    for (const r of rels) { const o = r.a === c.id ? r.b : r.a; if (typeof o !== 'number') continue; if (!others.has(o)) others.set(o, []); others.get(o).push(r.a === c.id ? r.type : `${r.type} (of)`); }
    out.push(h('section', { class: 'block' }, h('h3', {}, 'Relations'), others.size ? table(['who', 'how', 'opinion'], [...others].slice(0, 60).map(([o, types]) => [charLink(w, o, ctx), types.map(words).join(', '), num(safe(() => politics.opinion?.(w, c.id, o), null))]))
        : h('p', { class: 'quiet' }, 'None.')));
    if (ctx.me !== c.id && c.alive !== false && ctx.playAs) out.push(h('div', { class: 'row' }, h('button', { type: 'button', class: 'normal-btn', onclick: () => ctx.playAs(c.id) }, 'Play as ' + c.name)));
    return out;
}

// ── Me ──
export function mePanel(w, me, ctx) {
    const c = charOf(w, me);
    if (!c) return [h('p', {}, 'You play nobody.'), h('button', { type: 'button', class: 'normal-btn', onclick: () => ctx.pickAnyone() }, 'Choose someone')];
    const realm = realmOf(w, c.realm);
    const ruling = realm && realm.ruler === c.id;
    const out = [h('h2', { class: 'name' }, c.name + (c.alive === false ? ' †' : ''))];
    out.push(facts([
        ['You are', cap(words(c.role)) + (ruling ? ` of ${realm.name}` : realm ? `, in ${realm.name}` : '')],
        ['Wealth', num(c.wealth)], ['Prestige', num(c.prestige)], ['In', provLink(w, c.location, ctx)],
        ruling ? ['Treasury', num(realm.treasury)] : null,
        ruling ? ['Income', `${num(realm.income)} − ${num(realm.expenses)}`] : null,
        c.titles?.length ? ['Provinces', num(c.titles.length)] : null,
        c.institution >= 0 ? ['Leads', instOf(w, c.institution)?.name] : null,
        c.heir >= 0 ? ['Heir', charLink(w, c.heir, ctx)] : null,
    ]));
    out.push(h('div', { class: 'row' },
        h('button', { type: 'button', class: 'normal-btn', onclick: () => ctx.showChar(c.id) }, 'Character'),
        realm ? h('button', { type: 'button', class: 'normal-btn', onclick: () => ctx.showRealm(realm.id) }, 'Realm') : null,
        h('button', { type: 'button', class: 'normal-btn', onclick: () => ctx.showProv(c.location, true) }, 'Where I am')));
    if (realm) {
        const wars = w.wars.filter((x) => [x.attacker, x.defender, ...(x.attackerAllies || []), ...(x.defenderAllies || [])].includes(realm.id));
        if (wars.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Wars'), h('ul', { class: 'plain' }, wars.map((x) => warItem(w, x, ctx)))));
    }
    if (ctx.proposals) out.push(ctx.proposals);
    const recent = concerning(w, me, false).slice(0, 8);
    if (recent.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Lately'), eventList(w, recent, ctx)));
    return out;
}

// ── Ledger ──
export function ledgerPanel(w, realmId, ctx) {
    const sel = h('select', { id: 'ledger-pick' }, w.realms.filter((r) => r.alive !== false).map((r) => h('option', { value: String(r.id), selected: r.id === realmId }, r.name)));
    sel.addEventListener('change', () => ctx.ledgerFor(+sel.value));
    const out = [h('div', { class: 'field picker' }, h('label', { htmlFor: 'ledger-pick' }, 'Realm'), sel)];
    const r = realmOf(w, realmId);
    if (!r) return out;
    out.push(facts([['Treasury', num(r.treasury)], ['Income', num(r.income)], ['Expenses', num(r.expenses)], ['Tax', `${num(r.taxRate)}%`], ['Tariff', `${num(r.tariff)}%`]]));
    const st = economy.realmStats ? safe(() => economy.realmStats(w, realmId)) : null;
    out.push(st ? h('section', { class: 'block' }, h('h3', {}, 'Accounts'), anyValue(st)) : h('p', { class: 'quiet' }, 'No accounts kept yet.'));
    return out;
}

// ── Events ──
/** the events that concern this character: theirs, their realm's, their provinces', newest first */
export function concerning(w, me, all) {
    const c = charOf(w, me);
    const realms = new Set(), provs = new Set(), people = new Set([me]);
    if (c) {
        if (c.realm >= 0) realms.add(c.realm);
        for (const r of w.realms) if (r.ruler === me) realms.add(r.id);
        for (const t of c.titles || []) provs.add(t);
        if (c.heir >= 0) people.add(c.heir);
        for (const p of w.provinces) if (p.holder === me) provs.add(p.id);
    }
    const out = [];
    for (let i = w.events.length - 1; i >= 0 && out.length < 300; i--) {
        const e = w.events[i];
        if (all || (e.who || []).some((x) => people.has(x)) || (e.realms || []).some((x) => realms.has(x)) || (e.provinces || []).some((x) => provs.has(x))) out.push(e);
    }
    return out;
}
export function eventList(w, events, ctx) {
    return h('ol', { class: 'plain events' }, events.map((e) => h('li', {},
        h('span', { class: 'when' }, dateString(e.turn)), ' ',
        h('span', {}, e.text),
        e.provinces?.length ? [' ', h('button', { type: 'button', class: 'link small', 'aria-label': `Show ${provOf(w, e.provinces[0])?.name || 'the province'}`, title: 'Show on the map', onclick: () => ctx.showProv(e.provinces[0], true) }, '⌖')] : null)));
}
export function eventsPanel(w, me, ctx) {
    const box = h('input', { type: 'checkbox', id: 'ev-all', checked: !!ctx.allEvents, onchange: (e) => ctx.setAllEvents(e.target.checked) });
    const evs = concerning(w, me, ctx.allEvents);
    return [h('div', { class: 'field field-check' }, box, h('label', { htmlFor: 'ev-all' }, 'Everything, not only mine')),
        evs.length ? eventList(w, evs, ctx) : h('p', { class: 'quiet' }, 'Nothing yet.')];
}
