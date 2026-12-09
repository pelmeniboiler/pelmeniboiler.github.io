// The Commands panel, built from whatever listCommands(world, me) says this character may do now: a form per
// command, an input per argument by its type. Submit queues the order for this month; the turn applies it.

import * as commands from '../engine/commands.js';
import { GOODS, BUILDING_TYPES, JOBS } from '../engine/defs.js';
import { h, words, cap, charOf, realmOf, provOf } from './util.js';
import { fmtMen } from './map.js';

/** the commands this character may issue, each { type, label, desc, args: [{ name, type, min, max, desc, options }], options, example } */
export function commandList(world, me) {
    let list = [];
    try { list = commands.listCommands?.(world, me) || []; } catch (e) { console.warn('listCommands', e); list = []; }
    if (!Array.isArray(list)) list = Object.keys(list || {});
    return list.map((item) => normalise(item)).filter((c) => c.type);
}
function normalise(item) {
    const type = typeof item === 'string' ? item : item && (item.type || item.id || item.name);
    const def = (commands.COMMANDS && commands.COMMANDS[type]) || {};
    const o = item && typeof item === 'object' ? item : {};
    const raw = o.args || def.args || {};
    const args = Array.isArray(raw) ? raw.map((a) => (typeof a === 'string' ? { name: a, type: 'string' } : { ...a })) : Object.entries(raw).map(([name, spec]) => (typeof spec === 'string' ? { name, type: spec } : { name, ...spec }));
    return { type, label: o.label || def.label || cap(words(type)), desc: o.desc || def.desc || '', who: o.who || def.who, args,
        options: o.options && typeof o.options === 'object' ? o.options : {}, example: o.example && typeof o.example === 'object' ? o.example : null };
}

/** what validateCommand says, as a reason string or null */
export function reasonAgainst(world, cmd) {
    try {
        if (!commands.validateCommand) return null;
        const r = commands.validateCommand(world, cmd);
        if (r == null || r === true) return null;
        if (typeof r === 'string') return r;
        if (typeof r === 'object') return r.ok === false ? (r.reason || 'not allowed') : null;
        return r ? null : 'not allowed';
    } catch (e) { return String(e && e.message || e); }
}

const ID_TYPES = new Set(['province', 'realm', 'char', 'character', 'army', 'war', 'proposal', 'int', 'number', 'institution', 'inst', 'pop', 'market', 'entity']);
const byName = (a, b) => String(a[1]).localeCompare(String(b[1]));

/** every value an argument of this type could take, as [value, label] */
function valuesOf(world, me, type) {
    switch (type) {
        case 'province': return world.provinces.filter((p) => p.tiles?.length).map((p) => [String(p.id), labelOf(world, type, p.id)]).sort(byName);
        case 'realm': return world.realms.filter((r) => r.alive !== false).map((r) => [String(r.id), r.name]).sort(byName);
        case 'char': case 'character': return world.characters.filter((x) => x.alive !== false && x.id !== me).map((x) => [String(x.id), labelOf(world, 'char', x.id)]).sort(byName);
        case 'institution': case 'inst': return world.institutions.map((i) => [String(i.id), i.name]).sort(byName);
        case 'army': { const mine = charOf(world, me)?.realm; return [...world.armies].sort((a, b) => (b.realm === mine) - (a.realm === mine) || a.id - b.id).map((a) => [String(a.id), labelOf(world, type, a.id)]); }
        case 'war': return world.wars.map((w) => [String(w.id), labelOf(world, type, w.id)]);
        case 'proposal': return world.proposals.filter((p) => p.to === me || p.from === me).map((p) => [String(p.id), labelOf(world, type, p.id)]);
        case 'building': return BUILDING_TYPES.map((b) => [b, b]);
        case 'good': return GOODS.map((g) => [g, g]);
        case 'job': return JOBS.map((g) => [g, g]);
        default: return null;
    }
}
/** the choices for one argument: the command's own candidates if it lists them, else the type's */
function optionsFor(world, me, spec, cmd, kind) {
    const type = spec.type === 'entity' ? (kind === 'char' ? 'char' : kind === 'realm' ? 'realm' : 'institution') : spec.type;
    const cands = spec.type !== 'entity' && cmd.options && Array.isArray(cmd.options[spec.name]) ? cmd.options[spec.name] : null;
    const given = cands || spec.options || spec.values || spec.enum || spec.choices;
    if (Array.isArray(given)) return given.map((o) => (o && typeof o === 'object' ? [String(o.value ?? o.id), o.label ?? o.name ?? String(o.value ?? o.id)] : [String(o), labelOf(world, type, o)]));
    return valuesOf(world, me, type);
}
function labelOf(world, type, v) {
    if (v == null || v === '') return '';
    switch (type) {
        case 'province': return provOf(world, +v)?.name || `province ${v}`;
        case 'realm': return realmOf(world, +v)?.name || String(v);
        case 'char': case 'character': { const x = charOf(world, +v); return x ? `${x.name} (${words(x.role)}${realmOf(world, x.realm) ? ', ' + realmOf(world, x.realm).name : ''})` : String(v); }
        case 'institution': case 'inst': return world.institutions.find((i) => i.id === +v)?.name || String(v);
        case 'army': { const a = world.armies.find((x) => x.id === +v); return a ? `${realmOf(world, a.realm)?.name || 'army'}: ${fmtMen(a.size)} at ${provOf(world, a.province)?.name || '?'}` : String(v); }
        case 'war': { const w = world.wars.find((x) => x.id === +v); return w ? `${realmOf(world, w.attacker)?.name || '?'} against ${realmOf(world, w.defender)?.name || '?'}` : String(v); }
        case 'proposal': { const p = world.proposals.find((x) => x.id === +v); return p ? `${words(p.kind)} from ${charOf(world, p.from)?.name || '?'}` : String(v); }
        default: return words(String(v));
    }
}

/** one argument's input; returns { node, read(), fill(provinceId)?, setKind(kind)? } */
function argInput(world, me, cmd, spec, ctx, i) {
    const id = `cmd-${cmd.type}-${spec.name}-${i}`.replace(/[^\w-]/g, '_');
    const label = h('label', { htmlFor: id }, cap(words(spec.label || spec.name)));
    const start = cmd.example && cmd.example[spec.name] != null ? cmd.example[spec.name] : spec.default;
    const kind0 = spec.type === 'entity' ? (cmd.example?.[spec.kindArg] ?? 'char') : null;
    const opts = optionsFor(world, me, spec, cmd, kind0);
    let input, read, fill = null, setKind = null;
    if (spec.type === 'bool' || spec.type === 'boolean') {
        input = h('input', { id, type: 'checkbox', checked: !!start });
        read = () => input.checked;
        return { node: h('div', { class: 'field field-check' }, input, label), read };
    }
    if (opts) {
        const numeric = ID_TYPES.has(spec.type) && spec.type !== 'int' && !(opts.length && isNaN(+opts[0][0]));
        const fillOpts = (list) => {
            input.replaceChildren(...(spec.optional || !list.length ? [h('option', { value: '' }, spec.optional ? '(none)' : '(nobody)')] : []), ...list.map(([v, t]) => h('option', { value: v }, t)));
        };
        input = h('select', { id });
        let current = opts;
        fillOpts(opts);
        if (start != null && opts.some(([v]) => v === String(start))) input.value = String(start);
        if (spec.type === 'province') {
            const pick = ctx.selectedProv;
            if (pick >= 0 && !spec.optional && opts.some(([v]) => +v === pick)) input.value = String(pick);
            fill = (p) => { if (current.some(([v]) => +v === p)) input.value = String(p); };
        }
        if (spec.type === 'entity') setKind = (k) => { current = optionsFor(world, me, spec, cmd, k); fillOpts(current); };
        read = () => (input.value === '' ? null : numeric || spec.type === 'entity' ? +input.value : input.value);
    } else if (spec.type === 'int' || spec.type === 'number') {
        const v0 = start != null ? start : (spec.min != null && spec.min > 0 ? spec.min : 0);
        input = h('input', { id, type: 'number', inputMode: 'numeric', step: spec.step || 1, min: spec.min, max: spec.max, value: String(v0) });
        read = () => { let v = Math.round(+input.value || 0); if (spec.min != null) v = Math.max(spec.min, v); if (spec.max != null) v = Math.min(spec.max, v); return v; };
    } else {
        input = h('input', { id, type: 'text', autocomplete: 'off', maxLength: spec.max || 280, value: start ?? '' });
        read = () => input.value;
    }
    const help = spec.desc ? h('span', { class: 'hint', id: id + '-d' }, spec.desc) : null;
    if (help) input.setAttribute('aria-describedby', id + '-d');
    const row = h('div', { class: 'field' }, label, input, spec.type === 'province' ? h('button', { type: 'button', class: 'normal-btn small', title: 'The province chosen on the map', 'aria-label': `${spec.name}: the province chosen on the map`, onclick: () => { if (ctx.selectedProv >= 0) fill?.(ctx.selectedProv); } }, '⌖') : null, help);
    return { node: row, read, fill, setKind, input };
}

const fillers = new Set();
/** a province chosen on the map fills every open form's province arguments */
export function fillProvince(id) { for (const f of fillers) f(id); }

/** the proposals waiting for this character, with accept and reject (through whichever command answers them) */
export function proposalsBlock(world, me, cmds, ctx) {
    const mine = (world.proposals || []).filter((p) => p.to === me);
    if (!mine.length) return null;
    const answering = cmds.filter((c) => c.args.some((a) => a.type === 'proposal'));
    for (const t of ['accept_proposal', 'reject_proposal']) if (commands.COMMANDS?.[t] && !answering.some((c) => c.type === t)) answering.push(normalise(t));
    const find = (re) => answering.find((c) => re.test(c.type) || re.test(c.label));
    const accept = find(/accept|agree|yes/i), reject = find(/reject|decline|refuse|no\b/i);
    const generic = !accept && !reject ? answering.find((c) => /respond|answer|reply/i.test(c.type)) : null;
    const send = (cmd, p, yes) => {
        const pa = cmd.args.find((a) => a.type === 'proposal');
        const args = { [pa.name]: p.id };
        for (const a of cmd.args) if (a !== pa && /accept|answer|yes|agree/i.test(a.name)) args[a.name] = a.type === 'bool' || a.type === 'boolean' ? yes : yes ? 1 : 0;
        ctx.onQueue({ type: cmd.type, actor: me, args }, `${yes ? 'Accept' : 'Reject'} ${words(p.kind)} from ${charOf(world, p.from)?.name || '?'}`);
    };
    return h('section', { class: 'block proposals' }, h('h3', {}, 'Proposals to you'),
        h('ul', { class: 'plain' }, mine.map((p) => {
            const terms = Object.entries(p.terms || {}).map(([k, v]) => `${words(k)}: ${labelOf(world, k, v)}`).join(', ');
            const canYes = accept || generic, canNo = reject || generic;
            return h('li', { class: 'proposal' },
                h('span', {}, `${cap(words(p.kind))} from ${charOf(world, p.from)?.name || '?'}${terms ? ' (' + terms + ')' : ''}${p.expires != null ? `, until ${p.expires - world.turn} months from now` : ''}`),
                h('span', { class: 'row' },
                    h('button', { type: 'button', class: 'normal-btn', disabled: !canYes, title: canYes ? null : 'Nothing answers proposals yet', onclick: () => send(accept || generic, p, true) }, 'Accept'),
                    h('button', { type: 'button', class: 'normal-btn', disabled: !canNo, title: canNo ? null : 'Nothing answers proposals yet', onclick: () => send(reject || generic, p, false) }, 'Reject')));
        })));
}

/** the whole Commands panel */
export function renderCommands(world, me, ctx) {
    fillers.clear();
    const cmds = commandList(world, me);
    const out = [];
    const prop = proposalsBlock(world, me, cmds, ctx); if (prop) out.push(prop);

    // queued for this month
    out.push(h('section', { class: 'block' }, h('h3', {}, `This month (${ctx.queue.length})`),
        ctx.queue.length ? h('ol', { class: 'plain queue' }, ctx.queue.map((q, i) => h('li', {},
            h('span', {}, q.label || q.command.type),
            h('button', { type: 'button', class: 'normal-btn small', 'aria-label': `Remove ${q.label || q.command.type}`, title: 'Remove', onclick: () => ctx.onRemove(i) }, '×')))) : h('p', { class: 'quiet' }, 'Nothing yet.')));

    // what last month's orders came to
    if (ctx.results && ctx.results.length) out.push(h('section', { class: 'block' }, h('h3', {}, 'Last month'),
        h('ul', { class: 'plain results' }, ctx.results.map((r) => h('li', {}, h('strong', {}, r.ok ? '✓ ' : '✗ '), r.label || r.command?.type, r.ok ? '' : `: ${r.reason || 'failed'}`)))));

    // the commands
    if (!cmds.length) out.push(h('p', { class: 'quiet' }, 'No commands for you this month.'));
    cmds.forEach((cmd, ci) => {
        const inputs = cmd.args.map((a, i) => argInput(world, me, cmd, a, ctx, ci * 100 + i));
        inputs.forEach((inp, i) => { if (inp.fill && !cmd.args[i].optional) fillers.add(inp.fill); });
        cmd.args.forEach((a, i) => {   // an entity's list follows the kind chosen beside it
            if (a.type !== 'entity' || !inputs[i].setKind) return;
            const k = cmd.args.findIndex((x) => x.name === a.kindArg);
            if (k >= 0 && inputs[k].input) inputs[k].input.addEventListener('change', () => inputs[i].setKind(inputs[k].read()));
        });
        const err = h('p', { class: 'error', role: 'alert' });
        const form = h('form', { class: 'cmd-form', 'data-cmd': cmd.type },
            cmd.desc ? h('p', { class: 'desc' }, cmd.desc) : null,
            inputs.map((x) => x.node),
            h('div', { class: 'row' }, h('button', { type: 'submit', class: 'normal-btn' }, 'Queue')), err);
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const args = {}; cmd.args.forEach((a, i) => { args[a.name] = inputs[i].read(); });
            const command = { type: cmd.type, actor: me, args };
            const why = reasonAgainst(world, command);
            if (why) { err.textContent = why; return; }
            err.textContent = '';
            const summary = cmd.args.map((a) => labelOf(world, a.type, args[a.name])).filter((x) => x !== '' && x != null).join(', ');
            ctx.onQueue(command, summary ? `${cmd.label}: ${summary}` : cmd.label);
        });
        out.push(h('details', { class: 'cmd', open: ctx.openCmd === cmd.type, ontoggle: (e) => { if (e.target.open) ctx.openCmd = cmd.type; } }, h('summary', {}, cmd.label), form));
    });
    return out;
}

