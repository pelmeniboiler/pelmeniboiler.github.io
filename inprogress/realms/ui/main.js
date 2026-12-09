// Realms in the browser: the map, the panels, the turn. The engine (../engine) runs here on the main thread; long
// runs go a month at a time with a pause between, so the page keeps answering. Nothing on the page moves.

import { tick } from '../engine/sim.js';
import { dateString, dateOf } from '../engine/state.js';
import { MapView, MODES } from './map.js';
import { onThemeChange } from './theme.js';
import { h, charOf, realmOf, provOf } from './util.js';
import { provincePanel, realmPanel, charPanel, mePanel, ledgerPanel, eventsPanel } from './panels.js';
import { renderCommands, commandList, proposalsBlock, fillProvince } from './commands.js';
import { showNewGame, showPicker, hideNewGame } from './newgame.js';
import * as saves from './save.js';

const $ = (id) => document.getElementById(id);
const later = () => new Promise((r) => setTimeout(r, 0));
const dialog = () => window.pelmeniDialog;

const TABS = [
    { id: 'province', label: 'Province' }, { id: 'realm', label: 'Realm' }, { id: 'char', label: 'Character' },
    { id: 'me', label: 'Me' }, { id: 'commands', label: 'Commands' }, { id: 'ledger', label: 'Ledger' },
    { id: 'events', label: 'Events' }, { id: 'game', label: 'Game' },
];

const state = {
    world: null, me: -1, tab: 'me', prov: -1, realm: -1, char: -1, ledger: -1,
    queue: [], results: [], allEvents: false, busy: false, openCmd: null,
};
window.realms = state;   // for the console, and for the smoke test (with window.realmsMap)

let map;

// ── layout ──
function buildChrome() {
    const modes = $('modes');
    modes.replaceChildren(...MODES.map((m) => h('button', { type: 'button', class: 'chip', 'data-mode': m.id, 'aria-pressed': 'false', 'aria-keyshortcuts': m.key, title: `${m.label} (${m.key})`, onclick: () => setMode(m.id) },
        h('span', { class: 'key', 'aria-hidden': 'true' }, m.key), ' ', m.label)));
    $('tabs').replaceChildren(...TABS.map((t) => h('button', { type: 'button', role: 'tab', id: `tab-${t.id}`, 'data-tab': t.id, 'aria-controls': 'panel-body', 'aria-selected': 'false', tabIndex: -1, onclick: () => showTab(t.id) }, t.label)));
    $('tabs').addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = TABS.findIndex((t) => t.id === state.tab), j = (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
        e.preventDefault(); showTab(TABS[j].id); $(`tab-${TABS[j].id}`).focus();
    });
    $('sheet-toggle').addEventListener('click', () => setSheet($('panel').classList.contains('folded')));
    $('next-month').addEventListener('click', () => advance(1));
    $('six-months').addEventListener('click', () => advance(6));
    $('one-year').addEventListener('click', () => advance(12));
    $('zoom-in').addEventListener('click', () => map.zoomAt(1.4));
    $('zoom-out').addEventListener('click', () => map.zoomAt(1 / 1.4));
    $('zoom-home').addEventListener('click', () => { map.fit(map.homeTile()); });
    if (matchMedia('(max-width: 899px)').matches) $('legend-box').open = false;
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || !state.world || state.busy) return;
        const t = e.target;
        if (t && (t.closest('input, select, textarea, [contenteditable="true"], .pel-overlay, .custom-dropdown') || !$('newgame').hidden)) return;
        const m = MODES.find((x) => x.key === e.key);
        if (m) { e.preventDefault(); setMode(m.id); }
    });
}

function setSheet(open) {
    $('panel').classList.toggle('folded', !open);
    const b = $('sheet-toggle');
    b.setAttribute('aria-expanded', String(open));
    b.textContent = open ? '▾' : '▴';
    b.title = open ? 'Fold' : 'Unfold';
}

function setMode(id) {
    map.setMode(id);
    for (const b of $('modes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === id));
}

function showTab(id) {
    state.tab = id;
    for (const b of $('tabs').children) { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    $('panel-title').textContent = TABS.find((t) => t.id === id)?.label || '';
    $('panel-body').scrollTop = 0;
    if ($('panel').classList.contains('folded')) setSheet(true);
    renderPanel();
}

// ── panels ──
const ctx = {
    get me() { return state.me; },
    get allEvents() { return state.allEvents; },
    showProv: (id, centre = false) => { selectProvince(id, { centre, tab: true }); },
    showRealm: (id) => { state.realm = id; showTab('realm'); },
    showChar: (id) => { state.char = id; showTab('char'); },
    ledgerFor: (id) => { state.ledger = id; renderPanel(); },
    setAllEvents: (v) => { state.allEvents = v; renderPanel(); },
    pickAnyone: () => pickAnyone(),
    playAs: async (id) => { const c = charOf(state.world, id); if (await dialog().confirm(`Play as ${c.name} from now on?`)) setPlayer(id); },
};

function renderPanel(keepScroll = false) {
    const w = state.world, body = $('panel-body');
    if (!w) return;
    const top = body.scrollTop;
    let nodes = [];
    try {
        switch (state.tab) {
            case 'province': nodes = provincePanel(w, state.prov, ctx); break;
            case 'realm': nodes = realmPanel(w, state.realm, ctx); break;
            case 'char': nodes = charPanel(w, state.char, ctx); break;
            case 'me': nodes = mePanel(w, state.me, { ...ctx, showProv: ctx.showProv, showRealm: ctx.showRealm, showChar: ctx.showChar, pickAnyone: ctx.pickAnyone, proposals: proposalsBlock(w, state.me, commandList(w, state.me), cmdCtx()) }); break;
            case 'commands': nodes = renderCommands(w, state.me, cmdCtx()); break;
            case 'ledger': nodes = ledgerPanel(w, state.ledger >= 0 ? state.ledger : myRealm(), ctx); break;
            case 'events': nodes = eventsPanel(w, state.me, ctx); break;
            case 'game': nodes = gamePanel(); break;
        }
    } catch (e) {
        console.error(e);
        nodes = [h('p', { class: 'error' }, 'This panel failed: ' + (e && e.message || e))];
    }
    body.replaceChildren(...[nodes].flat(Infinity).filter(Boolean));
    if (keepScroll) body.scrollTop = top;
    $('queued-count').textContent = state.queue.length ? ` (${state.queue.length})` : '';
    $('next-month').title = state.queue.length ? `${state.queue.length} order${state.queue.length > 1 ? 's' : ''} this month` : '';
}

function cmdCtx() {
    return {
        queue: state.queue, results: state.results, selectedProv: state.prov,
        get openCmd() { return state.openCmd; }, set openCmd(v) { state.openCmd = v; },
        onQueue: (command, label) => { state.queue.push({ command, label }); renderPanel(true); },
        onRemove: (i) => { state.queue.splice(i, 1); renderPanel(true); },
    };
}

function myRealm() {
    const c = charOf(state.world, state.me);
    const ruled = state.world.realms.find((r) => r.ruler === state.me);
    return ruled ? ruled.id : c ? c.realm : -1;
}

function selectProvince(id, { centre = false, tab = true } = {}) {
    const w = state.world;
    state.prov = provOf(w, id) ? id : -1;
    map.select(state.prov);
    if (centre && state.prov >= 0) map.centreOn(state.prov);
    if (state.prov >= 0) {
        const p = provOf(w, state.prov);
        if (p.owner >= 0) state.realm = p.owner;
        fillProvince(state.prov);
    }
    if (tab && state.tab !== 'commands') showTab('province'); else renderPanel(true);
}

// ── the game panel: saves, files, a new world ──
function gamePanel() {
    const w = state.world;
    const auto = saves.autosaveMeta();
    const slots = [];
    for (let n = 1; n <= saves.SLOTS; n++) {
        const m = saves.slotMeta(n);
        slots.push(h('li', { class: 'slot' },
            h('span', { class: 'slot-name' }, `Slot ${n}: `, m ? `${m.who || '?'}, ${m.date} (${m.seed})` : 'empty'),
            h('span', { class: 'row' },
                h('button', { type: 'button', class: 'normal-btn', 'data-save': n, onclick: async () => { if (m && !(await dialog().confirm(`Save over slot ${n}?`))) return; const r = saves.saveSlot(n, w); if (!r.ok) dialog().alert(r.reason); renderPanel(true); } }, 'Save'),
                h('button', { type: 'button', class: 'normal-btn', 'data-load': n, disabled: !m, onclick: async () => { if (!(await dialog().confirm(`Load slot ${n}? This month’s orders are dropped.`))) return; const lw = saves.loadSlot(n); if (lw) startWorld(lw); else dialog().alert('That save could not be read.'); } }, 'Load'),
                h('button', { type: 'button', class: 'normal-btn', disabled: !m, 'aria-label': `Empty slot ${n}`, title: 'Empty', onclick: async () => { if (await dialog().confirm(`Empty slot ${n}?`)) { saves.clearSlot(n); renderPanel(true); } } }, '×'))));
    }
    const file = h('input', { type: 'file', id: 'import-file', accept: '.json,application/json' });
    file.addEventListener('change', async () => {
        const f = file.files && file.files[0]; if (!f) return;
        try { startWorld(await saves.importFile(f)); } catch (e) { dialog().alert('That file could not be read: ' + (e && e.message || e)); }
    });
    return [
        h('p', {}, `World “${w.seed}”, ${dateString(w.turn)}.`, auto ? ` Saved by itself at ${auto.date}.` : ''),
        h('section', { class: 'block' }, h('h3', {}, 'Saves'), h('ul', { class: 'plain slots' }, slots)),
        h('section', { class: 'block' }, h('h3', {}, 'File'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'normal-btn', id: 'export', onclick: () => saves.exportFile(w) }, 'Export')),
            h('div', { class: 'field' }, h('label', { htmlFor: 'import-file' }, 'Import'), file)),
        h('section', { class: 'block' }, h('h3', {}, 'Play'),
            h('div', { class: 'row' },
                h('button', { type: 'button', class: 'normal-btn', onclick: () => pickAnyone() }, 'Play as someone else'),
                h('button', { type: 'button', class: 'normal-btn', id: 'new-game', onclick: async () => { if (await dialog().confirm('Leave this world for a new one? It stays in the slots you saved it in.')) newWorld(true); } }, 'New world'))),
    ];
}

// ── the turn ──
function setBusy(on) {
    state.busy = on;
    $('map-wrap').setAttribute('aria-busy', String(on));
    for (const id of ['next-month', 'six-months', 'one-year']) $(id).disabled = on;
}
function showDate() {
    const w = state.world, d = dateOf(w.turn);
    $('date').textContent = dateString(w.turn);
    $('date').title = `Year ${d.year}, month ${d.month}`;
}

/** what in the month just past should stop a long run: a war on you, a proposal to you, your death or a succession */
function interruption(w, seen) {
    const me = charOf(w, state.me);
    if (!me || me.alive === false) return 'death';
    const realm = myRealm();
    for (const war of w.wars) {
        if (seen.wars.has(war.id)) continue;
        seen.wars.add(war.id);
        if (realm >= 0 && (war.defender === realm || (war.defenderAllies || []).includes(realm))) return `${realmOf(w, war.attacker)?.name || 'Someone'} has declared war on you.`;
    }
    for (const p of w.proposals) {
        if (seen.proposals.has(p.id)) continue;
        seen.proposals.add(p.id);
        if (p.to === state.me) return `${charOf(w, p.from)?.name || 'Someone'} has a proposal for you.`;
    }
    for (let i = w.events.length - 1; i >= 0 && w.events[i].id > seen.event; i--) {
        const e = w.events[i];
        if (/succe|inherit|heir/i.test(e.kind || '') && ((e.who || []).includes(state.me) || (e.realms || []).includes(realm))) { seen.event = w.events.at(-1)?.id ?? seen.event; return e.text; }
    }
    seen.event = w.events.at(-1)?.id ?? seen.event;
    return null;
}

async function advance(months) {
    if (state.busy || !state.world) return;
    const w = state.world;
    setBusy(true);
    const seen = { wars: new Set(w.wars.map((x) => x.id)), proposals: new Set(w.proposals.map((x) => x.id)), event: w.events.at(-1)?.id ?? 0 };
    let stop = null;
    await later();
    for (let m = 0; m < months; m++) {
        const orders = m === 0 ? state.queue : [];
        let res;
        try { res = tick(w, orders.map((q) => q.command)); } catch (e) {
            console.error(e);
            setBusy(false);
            await dialog().alert('The month could not be run: ' + (e && e.message || e));
            break;
        }
        if (m === 0) { state.results = (res && res.results || []).map((r, i) => ({ ...r, label: orders[i]?.label })); state.queue = []; }
        stop = interruption(w, seen);
        showDate();
        if (stop) break;
        if (m < months - 1) { map.changed(); await later(); }
    }
    const r = saves.autosave(w);
    if (!r.ok) console.warn('autosave:', r.reason);
    map.changed();
    setBusy(false);
    renderPanel(true);
    if (stop === 'death') await onDeath();
    else if (stop && months > 1) { await dialog().alert(stop); }
}

async function onDeath() {
    const w = state.world, dead = charOf(w, state.me);
    let heir = dead && dead.heir >= 0 && charOf(w, dead.heir)?.alive !== false ? dead.heir : -1;
    if (heir < 0) {
        const r = w.realms.find((x) => x.ruler !== state.me && dead && dead.titles?.length && x.id === dead.realm);
        if (r && r.ruler >= 0 && charOf(w, r.ruler)?.alive !== false) heir = r.ruler;
    }
    if (heir >= 0 && await dialog().confirm(`${dead ? dead.name : 'You'} has died. Play on as ${charOf(w, heir).name}, the heir?`)) { setPlayer(heir); return; }
    pickAnyone(dead ? `${dead.name} has died. Whom now?` : 'Whom will you play?');
}

function pickAnyone(title = 'Whom will you play?') {
    showPicker(state.world, { title, onPick: (id) => { hideNewGame(); setPlayer(id); }, onBack: () => { hideNewGame(); } });
}

function setPlayer(id) {
    const w = state.world;
    w.players = [id];
    state.me = id; state.queue = []; state.results = []; state.char = id;
    map.me = id; map.changed();
    saves.autosave(w);
    state.tab = 'me';
    const c = charOf(w, id); if (c) selectProvince(c.location, { centre: true, tab: false });
    showTab('me');
}

// ── a world: started, loaded ──
function startWorld(world) {
    state.world = world;
    state.me = world.players && world.players.length ? world.players[0] : -1;
    state.queue = []; state.results = []; state.prov = -1; state.char = state.me; state.ledger = -1;
    state.realm = myRealm();
    $('app').hidden = false;
    hideNewGame();
    map.setWorld(world, state.me);
    showDate();
    saves.autosave(world);
    const c = charOf(world, state.me);
    if (c) { state.prov = c.location; map.select(c.location); }
    showTab('me');
    if (matchMedia('(max-width: 899px)').matches) setSheet(false);   // on a phone, the map first
    if (!c) pickAnyone();
    else if (c.alive === false) onDeath();
}

function newWorld(canGoBack) {
    showNewGame({ onStart: (world) => startWorld(world), onCancel: canGoBack ? () => {} : null });
}

// ── start ──
function boot() {
    buildChrome();
    map = new MapView($('map'), { legendEl: $('legend'), onSelect: (prov) => selectProvince(prov, { tab: true }) });
    window.realmsMap = map;
    setMode('terrain');
    setSheet(true);
    onThemeChange(() => { map.theme = null; map.request(); });
    document.fonts?.ready?.then(() => { map.theme = null; map.request(); });
    const saved = saves.loadAutosave();
    if (saved) { try { startWorld(saved); return; } catch (e) { console.warn('autosave unreadable', e); } }
    $('app').hidden = false;
    newWorld(false);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
