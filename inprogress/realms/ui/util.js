// Small DOM helpers and the names of things, shared by the panels.

export function h(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
        else if (k in e && !k.startsWith('aria') && k !== 'role' && !k.startsWith('data')) e[k] = v;
        else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
    return e;
}

export const num = (n) => (n == null || Number.isNaN(n) ? '–' : typeof n === 'number' ? (Math.abs(n) >= 10000 ? Math.round(n).toLocaleString('en-GB') : String(Math.round(n * 10) / 10)) : String(n));
export const cap = (s) => (s ? String(s)[0].toUpperCase() + String(s).slice(1) : '');
export const words = (s) => String(s ?? '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, (m, a, b) => `${a} ${b.toLowerCase()}`);

export const charOf = (w, id) => w.characters.find((c) => c.id === id);
export const realmOf = (w, id) => w.realms.find((r) => r.id === id);
export const instOf = (w, id) => w.institutions.find((i) => i.id === id);
export const provOf = (w, id) => w.provinces[id] && w.provinces[id].id === id ? w.provinces[id] : w.provinces.find((p) => p.id === id);
export const cultureOf = (w, id) => w.cultures.find((c) => c.id === id);
export const religionOf = (w, id) => w.religions.find((c) => c.id === id);

/** a table from rows of cells; the first row is the header */
export function table(head, rows, cls = '') {
    return h('table', { class: 'grid ' + cls },
        h('thead', {}, h('tr', {}, head.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))));
}

/** a definition list from [label, value] pairs (values may be nodes) */
export function facts(pairs) {
    return h('dl', { class: 'facts' }, pairs.filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v == null || v === '' ? '–' : v)]));
}

export const age = (w, c) => (c && c.born != null ? Math.floor(((c.died ?? w.turn) - c.born) / 12) : null);
