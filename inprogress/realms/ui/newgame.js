// A new world: its seed, how many realms, how many years the AI plays before you; then whom you play,
// a ruler or anyone without land (a merchant, a guildmaster, a community's head, a captain, an adventurer).

import { newGame, tick } from '../engine/sim.js';
import { dateString } from '../engine/state.js';
import { h, num, words, realmOf, instOf, provOf, age } from './util.js';

const root = () => document.getElementById('newgame');
const body = () => document.getElementById('ng-body');
const LANDED = new Set(['ruler', 'vassal']);
const later = () => new Promise((r) => setTimeout(r, 0));

const randomSeed = () => {
    const c = 'bcdfghklmnprstvz', v = 'aeiou';
    let s = ''; for (let i = 0; i < 3; i++) s += c[Math.floor(Math.random() * c.length)] + v[Math.floor(Math.random() * v.length)];
    return s;
};

export function hideNewGame() { root().hidden = true; }

/** the form; resolves (through onStart) with a world and the chosen character's id */
export function showNewGame({ onStart, onCancel } = {}) {
    const r = root(); r.hidden = false;
    document.getElementById('ng-title').textContent = '⬡ realms: a new world';
    const seed = h('input', { id: 'ng-seed', type: 'text', value: randomSeed(), autocomplete: 'off', spellcheck: false });
    const realms = h('input', { id: 'ng-realms', type: 'number', min: 2, max: 30, value: 12, inputMode: 'numeric' });
    const pre = h('select', { id: 'ng-pre' }, [0, 10, 25, 50].map((y) => h('option', { value: String(y), selected: y === 10 }, y ? `${y} years` : 'none')));
    const status = h('p', { class: 'ng-status', 'aria-live': 'polite' });
    const go = h('button', { type: 'submit', class: 'normal-btn', id: 'ng-create' }, 'Make the world');
    const form = h('form', { class: 'ng-form' },
        h('div', { class: 'field' }, h('label', { htmlFor: 'ng-seed' }, 'Seed'), seed, h('button', { type: 'button', class: 'normal-btn', title: 'Another seed', 'aria-label': 'Another seed', onclick: () => { seed.value = randomSeed(); } }, '⟳')),
        h('div', { class: 'field' }, h('label', { htmlFor: 'ng-realms' }, 'Realms'), realms),
        h('div', { class: 'field' }, h('label', { htmlFor: 'ng-pre' }, 'History first'), pre),
        h('div', { class: 'ng-actions' }, onCancel ? h('button', { type: 'button', class: 'normal-btn', onclick: () => { hideNewGame(); onCancel(); } }, 'Back') : null, go),
        status);
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (go.disabled) return;
        go.disabled = true;
        const win = r.querySelector('.window'); win.setAttribute('aria-busy', 'true');
        const years = +pre.value || 0;
        const n = Math.max(2, Math.min(30, Math.round(+realms.value || 12)));
        status.textContent = 'Making the world…';
        await later();
        let world;
        try {
            world = newGame({ seed: seed.value.trim() || randomSeed(), realms: n, prehistoryYears: 0 });
            world.settings.prehistoryYears = years;
            for (let m = 0; m < years * 12; m++) {
                tick(world);
                if (m % 3 === 2) { status.textContent = `History: ${dateString(world.turn)} of ${dateString(years * 12)}`; await later(); }
            }
        } catch (err) {
            win.removeAttribute('aria-busy'); go.disabled = false; status.textContent = '';
            console.warn(err);
            await window.pelmeniDialog.alert('The world could not be made: ' + (err && err.message || err));
            return;
        }
        win.removeAttribute('aria-busy');
        showPicker(world, { onPick: (id) => { world.players = [id]; hideNewGame(); onStart(world, id); }, onBack: () => showNewGame({ onStart, onCancel }) });
    });
    body().replaceChildren(form);
    seed.focus();
}

/** whom to play: everyone alive, rulers first; landless people are as playable as kings */
export function showPicker(world, { onPick, onBack, title = 'Whom will you play?', only = null } = {}) {
    root().hidden = false;
    document.getElementById('ng-title').textContent = '⬡ realms: ' + title.toLowerCase().replace(/\?$/, '');
    let filter = 'all', query = '';
    const people = world.characters.filter((c) => c.alive !== false && (!only || only.includes(c.id)));
    const provs = new Map(); for (const p of world.provinces) if (p.owner >= 0) provs.set(p.owner, (provs.get(p.owner) || 0) + 1);
    const rank = (c) => (c.role === 'ruler' ? 0 : c.role === 'vassal' ? 1 : 2);
    people.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? (provs.get(b.realm) || 0) - (provs.get(a.realm) || 0) : 0) || (b.wealth || 0) - (a.wealth || 0) || a.id - b.id);
    const list = h('ul', { class: 'pick-list', id: 'pick-list' });
    const count = h('span', { class: 'pick-count', 'aria-live': 'polite' });
    const render = () => {
        const q = query.toLowerCase();
        const shown = people.filter((c) => (filter === 'all' || (filter === 'landed' ? LANDED.has(c.role) : !LANDED.has(c.role)))
            && (!q || [c.name, c.role, realmOf(world, c.realm)?.name || ''].join(' ').toLowerCase().includes(q)));
        count.textContent = `${shown.length} ${shown.length === 1 ? 'person' : 'people'}`;
        list.replaceChildren(...shown.slice(0, 300).map((c) => {
            const realm = realmOf(world, c.realm), inst = instOf(world, c.institution);
            const where = provOf(world, c.location);
            const role = c.role === 'ruler' && realm ? `ruler of ${realm.name}` : words(c.role);
            const sub = [role, inst ? inst.name : null, c.role !== 'ruler' && realm ? realm.name : null, where && where.name ? where.name : null, age(world, c) != null ? `age ${age(world, c)}` : null].filter(Boolean).join(' · ');
            return h('li', {}, h('button', { type: 'button', class: 'pick', 'data-char': c.id, onclick: () => onPick(c.id) },
                h('span', { class: 'pick-name' }, c.name),
                h('span', { class: 'pick-wealth', title: 'Wealth' }, `${num(c.wealth)} coin`),
                h('span', { class: 'pick-sub' }, sub),
                realm && c.role === 'ruler' ? h('span', { class: 'pick-sub' }, `${provs.get(realm.id) || 0} provinces · treasury ${num(realm.treasury)}`) : null));
        }));
    };
    const chip = (id, label) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(filter === id), 'data-filter': id, onclick: (e) => { filter = id; for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b.dataset.filter === id)); render(); } }, label);
    const search = h('input', { type: 'search', id: 'pick-search', placeholder: 'Find', autocomplete: 'off', oninput: (e) => { query = e.target.value; render(); } });
    body().replaceChildren(
        h('div', { class: 'pick-head' },
            h('div', { class: 'chips', role: 'group', 'aria-label': 'Who' }, chip('all', 'Everyone'), chip('landed', 'Rulers'), chip('landless', 'Landless')),
            h('label', { htmlFor: 'pick-search', class: 'visually-hidden' }, 'Find a person'), search, count),
        list,
        onBack ? h('div', { class: 'ng-actions' }, h('button', { type: 'button', class: 'normal-btn', onclick: onBack }, 'Another world')) : null);
    render();
    list.querySelector('button')?.focus({ preventScroll: true });
}
