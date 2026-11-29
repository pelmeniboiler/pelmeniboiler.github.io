// pelmeni-theme: the site's own dialogs, select menus, file buttons, calendar and tooltips.
// Copied verbatim from scripts/native.js and scripts/tooltip.js by build/skill-pack.mjs; do not edit here.

// /scripts/native.js — the theme's own controls in place of the browser's and the system's.
//
// The rule (CLAUDE.md): always the theme, never the browser's or the OS's visuals. Started by
// theme-loader.js on every page, so a page gets these without asking:
//   • pelmeniDialog.alert(text), .confirm(text), .prompt(text, value): little theme windows, as Promises
//     (true/false, or the text / null), in place of alert(), confirm() and prompt().
//   • every <select> drawn as the theme's dropdown (.custom-dropdown); the select stays, hidden, holding the
//     value, and gets its input and change events as before.
//   • every <input type="file"> shown as a theme button and the file's name; the system's file chooser
//     still opens, since only it can reach the files.
//   • every <input type="date"> shown as a button that opens the site's calendar; the input keeps the
//     ISO date and gets its events.
// Nothing moves: no transitions, no fades. The theme's two colours only.
(() => {
    if (window.pelmeniDialog) return;
    const css = `
.pel-overlay { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; padding: 16px; box-sizing: border-box; }
.pel-overlay > .pel-dialog { max-width: min(460px, 100%); width: 100%; background: var(--win-bg-color); color: var(--text-color); border: 2px solid var(--border-color); box-sizing: border-box; }
.pel-dialog .title-bar { cursor: var(--cur-default, default); }
.pel-dialog .pel-body { padding: 12px; }
.pel-dialog p { margin: 0 0 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.pel-dialog input { width: 100%; box-sizing: border-box; margin: 0 0 12px; padding: 6px; font: inherit; color: var(--text-color); background: var(--win-bg-color); border: 2px solid var(--border-color); }
.pel-dialog .pel-buttons { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.pel-btn, .pel-dialog .pel-buttons button { font: inherit; color: var(--text-color); background: var(--win-bg-color); border: 2px solid var(--border-color); padding: 4px 12px; cursor: var(--cur-pointer, pointer); }
.pel-btn:hover, .pel-btn:focus-visible, .pel-dialog .pel-buttons button:hover, .pel-dialog .pel-buttons button:focus-visible { background: var(--text-color); color: var(--win-bg-color); outline: none; }
.pel-btn:disabled { text-decoration: line-through; cursor: var(--cur-default, default); }
.custom-dropdown.pel-select { display: inline-block; width: auto; min-width: 8em; vertical-align: middle; }
.custom-dropdown.pel-select .custom-dropdown-toggle { gap: 8px; padding: 4px 8px; font-size: inherit; }
.custom-dropdown.pel-select .custom-dropdown-menu { min-width: 100%; width: max-content; max-width: 90vw; max-height: 60vh; overflow: auto; }
.custom-dropdown.pel-select .custom-dropdown-item { cursor: var(--cur-pointer, pointer); white-space: nowrap; }
.custom-dropdown.pel-select .custom-dropdown-item[aria-selected="true"], .custom-dropdown.pel-select .custom-dropdown-item:hover, .custom-dropdown.pel-select .custom-dropdown-item:focus { background: var(--text-color); color: var(--win-bg-color); outline: none; }
.custom-dropdown.pel-select .custom-dropdown-item[aria-disabled="true"] { text-decoration: line-through; cursor: var(--cur-default, default); }
.pel-file { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cal { position: absolute; z-index: 2147483001; width: 292px; padding: 8px; box-sizing: border-box; background: var(--win-bg-color); color: var(--text-color); border: 2px solid var(--text-color); }
.cal button { border: 1px solid transparent; background: none; color: inherit; padding: 0; font: inherit; cursor: var(--cur-pointer, pointer); }
.cal button:hover, .cal button:focus-visible { border-color: var(--text-color); outline: none; }
.cal-head { display: flex; align-items: center; gap: 2px; margin-bottom: 6px; }
.cal-head b { flex: 1; text-align: center; }
.cal-head button { width: 32px; height: 32px; font-size: 1.1rem; }
.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.cal-dow { text-align: center; font-size: .78rem; font-weight: bold; padding: 2px 0; }
.cal-day { height: 36px; font-variant-numeric: tabular-nums; }
.cal-day.today { border: 1px dashed var(--text-color) !important; }
.cal .cal-day[aria-pressed="true"] { background: var(--text-color); color: var(--win-bg-color); border-color: var(--text-color); }
.cal-foot { display: flex; justify-content: space-between; margin-top: 6px; }
.cal-foot button { padding: 4px 10px; border-color: var(--text-color); }
input[type=number] { -moz-appearance: textfield; appearance: textfield; }
input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
`;
    const style = document.createElement('style'); style.id = 'pel-native-css'; style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
    const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e; };
    const fire = (t) => { t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); };

    // ---------- dialogs ----------
    let open = Promise.resolve();
    function dialog(kind, text, value) {
        const run = () => new Promise((resolve) => {
            const before = document.activeElement;
            const title = el('span', { className: 'title', textContent: document.title || 'pelmeniboiler' });
            const msg = el('p', { textContent: String(text ?? '') });
            const input = kind === 'prompt' ? el('input', { type: 'text', value: value == null ? '' : String(value) }) : null;
            const ok = el('button', { type: 'button', textContent: 'OK' });
            const cancel = kind === 'alert' ? null : el('button', { type: 'button', textContent: 'Cancel' });
            const win = el('div', { className: 'pel-dialog' }, el('div', { className: 'title-bar' }, title),
                el('div', { className: 'pel-body' }, msg, ...(input ? [input] : []), el('div', { className: 'pel-buttons' }, ...(cancel ? [cancel] : []), ok)));
            win.setAttribute('role', kind === 'alert' ? 'alertdialog' : 'dialog'); win.setAttribute('aria-modal', 'true');
            title.id = 'pel-dlg-t-' + Math.random().toString(36).slice(2); msg.id = title.id + 'm';
            win.setAttribute('aria-labelledby', title.id); win.setAttribute('aria-describedby', msg.id);
            const overlay = el('div', { className: 'pel-overlay modal-overlay' }, win);
            const done = (v) => { overlay.remove(); document.removeEventListener('keydown', keys, true); try { before && before.focus && before.focus({ preventScroll: true }); } catch (_) { /* gone */ } resolve(v); };
            const yes = () => done(kind === 'prompt' ? input.value : kind === 'confirm' ? true : undefined);
            const no = () => done(kind === 'prompt' ? null : kind === 'confirm' ? false : undefined);
            ok.addEventListener('click', yes); cancel && cancel.addEventListener('click', no);
            const keys = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); no(); }
                else if (e.key === 'Enter' && (e.target === input || e.target === ok || !win.contains(e.target))) { e.preventDefault(); e.stopPropagation(); yes(); }
                else if (e.key === 'Tab') {   // keep focus in the window
                    const f = [...win.querySelectorAll('input, button')]; const i = f.indexOf(document.activeElement);
                    e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
                }
            };
            document.addEventListener('keydown', keys, true);
            (document.body || document.documentElement).appendChild(overlay);
            (input || ok).focus({ preventScroll: true }); if (input) input.select();
        });
        const p = open.then(run); open = p.catch(() => {}); return p;
    }
    window.pelmeniDialog = {
        alert: (text) => dialog('alert', text),
        confirm: (text) => dialog('confirm', text),
        prompt: (text, value) => dialog('prompt', text, value),
    };

    // ---------- the site's calendar ----------
    const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const fmtDate = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T12:00:00'));
    let cal = null;
    function closeCalendar(refocus = true) { if (cal) { cal.el.remove(); const b = cal.btn; cal = null; if (refocus && b) b.focus({ preventScroll: true }); } }
    // pelmeniCalendar(anchor, current ISO or '', onPick(iso), canClear): onPick('') when cleared.
    function openCalendar(btn, current, onPick, canClear = false) {
        closeCalendar(false);
        const sel = current ? new Date(current + 'T12:00:00') : null;
        let focus = sel || new Date(), view = new Date(focus.getFullYear(), focus.getMonth(), 1);
        const c = el('div', { className: 'cal' }); c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Choose a date');
        const draw = () => {
            const y = view.getFullYear(), m = view.getMonth(), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), t = isoDay(new Date());
            c.innerHTML = `<div class="cal-head"><button type="button" data-step="-12" aria-label="Previous year">«</button><button type="button" data-step="-1" aria-label="Previous month">‹</button><b>${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(view)}</b><button type="button" data-step="1" aria-label="Next month">›</button><button type="button" data-step="12" aria-label="Next year">»</button></div>
                <div class="cal-grid" role="grid">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => `<span class="cal-dow">${d}</span>`).join('')}${'<span></span>'.repeat(first)}${Array.from({ length: days }, (_, i) => { const iso = isoDay(new Date(y, m, i + 1)); return `<button type="button" class="cal-day${iso === t ? ' today' : ''}" data-iso="${iso}" aria-pressed="${iso === current}" tabindex="${iso === isoDay(focus) ? 0 : -1}">${i + 1}</button>`; }).join('')}</div>
                <div class="cal-foot">${canClear ? '<button type="button" data-iso="">Clear</button>' : '<span></span>'}<button type="button" data-iso="${t}">Today</button></div>`;
            c.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
        };
        c.addEventListener('mousedown', (e) => e.preventDefault());
        c.addEventListener('click', (e) => {
            e.stopPropagation(); e.preventDefault();
            const st = e.target.closest('[data-step]'); if (st) { view = new Date(view.getFullYear(), view.getMonth() + +st.dataset.step, 1); focus = new Date(view); draw(); return; }
            const d = e.target.closest('[data-iso]'); if (d) { closeCalendar(); onPick(d.dataset.iso); }
        });
        c.addEventListener('keydown', (e) => {
            const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
            if (mv || e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); focus = mv ? new Date(focus.getFullYear(), focus.getMonth(), focus.getDate() + mv) : new Date(focus.getFullYear(), focus.getMonth() + (e.key === 'PageUp' ? -1 : 1), focus.getDate()); view = new Date(focus.getFullYear(), focus.getMonth(), 1); draw(); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCalendar(); }
        });
        document.body.appendChild(c);
        const r = btn.getBoundingClientRect();
        c.style.left = `${scrollX + Math.max(8, Math.min(r.left, innerWidth - 300))}px`;
        c.style.top = `${scrollY + (r.bottom + 4 + 320 > innerHeight - 48 && r.top > 330 ? r.top - 4 - 320 : r.bottom + 4)}px`;
        cal = { el: c, btn };
        draw();
    }
    document.addEventListener('mousedown', (e) => { if (cal && !cal.el.contains(e.target) && !cal.btn?.contains(e.target)) closeCalendar(false); });
    window.pelmeniCalendar = openCalendar;

    // ---------- selects, file inputs and date inputs ----------
    const label = (input, b) => {   // clicking the input's label reaches its stand-in
        const ids = [...(input.labels || [])].map((l) => { if (!l.id) l.id = 'pel-l-' + Math.random().toString(36).slice(2); l.addEventListener('click', (e) => { e.preventDefault(); b.focus(); b.click(); }); return l.id; });
        if (ids.length) b.setAttribute('aria-labelledby', ids.join(' '));
        else if (input.getAttribute('aria-label')) b.setAttribute('aria-label', input.getAttribute('aria-label'));
    };
    const hide = (input) => { input.hidden = true; input.style.setProperty('display', 'none', 'important'); input.tabIndex = -1; };

    function select(s) {
        if (s.__pel || s.multiple || s.size > 1) return; s.__pel = true;
        const wrap = el('div', { className: 'custom-dropdown pel-select' });
        const btn = el('button', { type: 'button', className: 'custom-dropdown-toggle' }, el('span'), el('span', { textContent: '▾', ariaHidden: 'true' }));
        const menu = el('div', { className: 'custom-dropdown-menu' }); menu.setAttribute('role', 'listbox');
        btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
        wrap.append(btn, menu); s.after(wrap); hide(s); label(s, btn);
        const refresh = () => {
            const o = s.options[s.selectedIndex]; btn.firstChild.textContent = o ? o.textContent : ''; btn.disabled = s.disabled;
            menu.replaceChildren(...[...s.options].map((x, i) => { const it = el('div', { className: 'custom-dropdown-item', textContent: x.textContent, tabIndex: -1 }); it.setAttribute('role', 'option'); it.setAttribute('aria-selected', String(i === s.selectedIndex)); if (x.disabled) it.setAttribute('aria-disabled', 'true'); it.dataset.i = i; return it; }));
        };
        s.__pelRefresh = refresh;
        const close = (refocus) => { menu.classList.remove('show'); btn.setAttribute('aria-expanded', 'false'); if (refocus) btn.focus(); };
        const show = () => { refresh(); menu.classList.add('show'); btn.setAttribute('aria-expanded', 'true'); (menu.querySelector('[aria-selected="true"]') || menu.firstChild)?.focus(); };
        const pick = (i) => { if (s.options[i]?.disabled) return; const changed = s.selectedIndex !== i; s.selectedIndex = i; refresh(); close(true); if (changed) fire(s); };
        btn.addEventListener('click', () => (menu.classList.contains('show') ? close(false) : show()));
        btn.addEventListener('keydown', (e) => { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); show(); } });
        menu.addEventListener('click', (e) => { const it = e.target.closest('.custom-dropdown-item'); if (it) pick(+it.dataset.i); });
        menu.addEventListener('keydown', (e) => {
            const items = [...menu.children], i = items.indexOf(document.activeElement);
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); }
            else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) pick(i); }
            else if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); close(e.key === 'Escape'); }
        });
        document.addEventListener('mousedown', (e) => { if (!wrap.contains(e.target)) close(false); });
        new MutationObserver(refresh).observe(s, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label'] });
        s.addEventListener('change', refresh);
        refresh();
    }
    // A value set from code changes no event: catch it at the property.
    for (const prop of ['value', 'selectedIndex']) {
        const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
        if (d && d.set) Object.defineProperty(HTMLSelectElement.prototype, prop, { ...d, set(v) { d.set.call(this, v); this.__pelRefresh && this.__pelRefresh(); } });
    }

    function file(input) {
        if (input.__pel) return; input.__pel = true;
        if (input.hidden || getComputedStyle(input).display === 'none') return;   // the page already shows its own button
        const btn = el('button', { type: 'button', className: 'pel-btn', textContent: input.multiple ? 'Choose files…' : 'Choose a file…' });
        const name = el('span', { textContent: 'none chosen' });
        input.after(el('span', { className: 'pel-file' }, btn, name)); hide(input); label(input, btn);
        btn.addEventListener('click', () => input.click());
        const show = () => { const f = [...(input.files || [])]; name.textContent = f.length ? f.map((x) => x.name).join(', ') : 'none chosen'; };
        input.addEventListener('change', show);
        btn.disabled = input.disabled;
    }

    function date(input) {
        if (input.__pel) return; input.__pel = true;
        const btn = el('button', { type: 'button', className: 'pel-btn' });
        input.after(btn); hide(input); label(input, btn);
        const show = () => { btn.textContent = input.value ? fmtDate(input.value) : 'choose a date'; btn.disabled = input.disabled; };
        btn.addEventListener('click', () => openCalendar(btn, input.value, (iso) => { if (iso !== input.value) { input.value = iso; fire(input); } show(); }, !input.required));
        input.addEventListener('change', show); input.addEventListener('input', show);
        const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        Object.defineProperty(input, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); show(); } });
        show();
    }

    const scan = (root) => {
        if (!root.querySelectorAll) return;
        if (root.matches?.('select')) select(root); else if (root.matches?.('input[type=file]')) file(root); else if (root.matches?.('input[type=date]')) date(root);
        root.querySelectorAll('select').forEach(select);
        root.querySelectorAll('input[type=file]').forEach(file);
        root.querySelectorAll('input[type=date]').forEach(date);
    };
    const start = () => {
        scan(document);
        new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n); }).observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// /scripts/tooltip.js — the site's own tooltips, in place of the system's.
//
// Anything with a title (an HTML title attribute, or an SVG <title> child)
// gets a label in the theme's two colours that rides beside the cursor, clear
// of it, instead of the operating system's yellow or grey box that the custom
// cursor sits on top of. Started by theme-loader.js on every page.
//
// To keep the system's tooltip from showing as well, the title is lifted off
// the element while the pointer is on it, and put back the moment the pointer
// leaves, a key is pressed or a button goes down (so nothing that saves or
// copies the page in that moment sees it missing). Touch is left alone:
// browsers show no tooltips for it.
//
// From the keyboard, the same label shows for whatever Tab, or one of the
// site's own keys (W, the menus' arrows…), moves focus to: under it, since
// there is no cursor to sit beside. Escape or the mouse moving puts it away.
(() => {
    if (window.__pelmeniTip) return;
    window.__pelmeniTip = true;

    const DELAY = 350;  // ms of resting on something before its label shows
    const WARM = 600;   // ms after a label hides during which the next shows at once
    // Beside the cursor: every cursor in the set ends within 15px right of its hotspot.
    const RIGHT = 18, DOWN = 2, LEFT = 12, EDGE = 4;
    const BELOW = 4; // from the keyboard: this far under (or over) the focused element

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const lifted = new Map();  // element → its title text, while lifted
    let host = null, text = '', tip = null, timer = 0, warmUntil = 0, dismissed = false, shown = false;
    let x = 0, y = 0, frame = 0;
    let anchor = null, byKey = false; // the focused element a label is showing for; the last thing done was a key

    // While a title is lifted, scripts still read it where it was.
    const E = Element.prototype, get = E.getAttribute, has = E.hasAttribute;
    const hasTitle = (el) => has.call(el, 'title');
    {
        const held = (el, name) => lifted.has(el) && el.namespaceURI !== SVG_NS && String(name).toLowerCase() === 'title' && !has.call(el, 'title');
        E.getAttribute = function (name) { return held(this, name) ? lifted.get(this) : get.call(this, name); };
        E.hasAttribute = function (name) { return held(this, name) || has.call(this, name); };
        const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'title');
        if (d && d.get) Object.defineProperty(HTMLElement.prototype, 'title', { ...d, get() { return held(this, 'title') ? lifted.get(this) : d.get.call(this); } });
    }

    const titleChild = (el) => {
        if (el.namespaceURI !== SVG_NS) return null;
        for (const c of el.children) if (c.localName === 'title' && c.namespaceURI === SVG_NS) return c;
        return null;
    };
    // The title an element would show, whether it is still on the element or lifted.
    function own(el) {
        if (lifted.has(el)) return lifted.get(el);
        if (el.localName === 'iframe') return ''; // its title names the frame; browsers don't show it
        if (el.namespaceURI === SVG_NS) { const t = titleChild(el); return t ? t.textContent.trim() : ''; }
        return hasTitle(el) ? get.call(el, 'title') : '';
    }
    // The nearest element with a title, from the one under the pointer outwards.
    function owner(el) {
        for (; el && el.nodeType === 1; el = el.parentElement || (el.parentNode && el.parentNode.host)) {
            if (own(el)) return el;
        }
        return null;
    }
    // Lift every title from the owner outwards: an outer one would show natively otherwise.
    function lift(from) {
        for (let el = from; el && el.nodeType === 1; el = el.parentElement) {
            if (lifted.has(el)) {
                // Something set a new title while it was lifted (a translation, say): take that one.
                if (el.namespaceURI !== SVG_NS && hasTitle(el)) { lifted.set(el, get.call(el, 'title')); el.removeAttribute('title'); }
                continue;
            }
            const t = own(el);
            if (!t) continue;
            lifted.set(el, t);
            if (el.namespaceURI === SVG_NS) titleChild(el).textContent = '';
            else el.removeAttribute('title');
        }
    }
    function putBack() {
        for (const [el, t] of lifted) {
            if (el.namespaceURI === SVG_NS) { const c = titleChild(el); if (c && !c.textContent) c.textContent = t; }
            else if (!hasTitle(el)) el.setAttribute('title', t);
        }
        lifted.clear();
    }

    function make() {
        tip = document.createElement('div');
        tip.className = 'tip';
        tip.setAttribute('aria-hidden', 'true'); // the title itself stays the accessible name
        tip.dir = 'auto';
        tip.hidden = true;
        document.body.appendChild(tip);
    }
    function place() {
        frame = 0;
        if (!tip || tip.hidden) return;
        const w = tip.offsetWidth, h = tip.offsetHeight;
        let left, top;
        if (anchor) {
            const r = anchor.getBoundingClientRect();
            left = Math.min(r.left, innerWidth - EDGE - w); top = r.bottom + BELOW;
            if (top + h > innerHeight - EDGE) top = r.top - BELOW - h;
        } else {
            left = x + RIGHT; top = y + DOWN;
            if (left + w > innerWidth - EDGE) left = x - LEFT - w;
        }
        left = Math.max(EDGE, left);
        top = Math.max(EDGE, Math.min(top, innerHeight - EDGE - h));
        tip.style.left = `${left}px`;
        tip.style.top = `${top}px`;
    }
    function show() {
        timer = 0;
        if ((!host && !anchor) || dismissed || !text || !document.body) return;
        if (!tip || !tip.isConnected) make();
        if (tip.textContent !== text) tip.textContent = text;
        tip.hidden = false;
        shown = true;
        place();
    }
    function hide() {
        clearTimeout(timer); timer = 0;
        if (shown) warmUntil = Date.now() + WARM;
        shown = false;
        if (tip) tip.hidden = true;
    }
    function leave() {
        hide();
        putBack();
        host = null; anchor = null; text = ''; dismissed = false;
    }
    function enter(el) {
        host = el; text = own(el); dismissed = false;
        lift(el);
        clearTimeout(timer);
        if (Date.now() < warmUntil) show(); else timer = setTimeout(show, DELAY);
    }

    const eink = () => document.documentElement.classList.contains('eink-mode');
    // The mouse takes over from the keyboard only when it really moves (not when the page scrolls under it).
    const mouseMoved = (e) => {
        const moved = e.clientX !== x || e.clientY !== y;
        x = e.clientX; y = e.clientY;
        if (moved) { byKey = false; if (anchor) { hide(); anchor = null; text = ''; } }
        return moved;
    };
    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        if (!mouseMoved(e) && anchor) return;
        const el = owner(e.target);
        if (el === host) return;
        leave();
        if (el) enter(el);
    }, true);
    document.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        // (Back from the keyboard, the pointer may already be on something titled: take it up from here.)
        if (!host) { if (mouseMoved(e)) { const el = owner(e.target); if (el) enter(el); } return; }
        mouseMoved(e);
        if (!lifted.size || (host.namespaceURI !== SVG_NS && hasTitle(host))) {
            // Put back by a key or a click, or retitled by a script: lift it again.
            lift(host);
            const t = own(host);
            if (t !== text) { text = t; if (shown) show(); }
        }
        // E-ink: the label stays where it first appeared (every move would be a refresh).
        if (shown && !eink() && !frame) frame = requestAnimationFrame(place);
    }, true);
    document.addEventListener('pointerout', (e) => { if (!e.relatedTarget && host) leave(); }, true);
    // As the system's do: a click or a key dismisses the label until the pointer moves on.
    const dismiss = () => { if (!host) return; dismissed = true; hide(); putBack(); };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismiss, true);
    addEventListener('wheel', dismiss, { capture: true, passive: true });
    addEventListener('scroll', () => { if (anchor) { if (!frame) frame = requestAnimationFrame(place); } else if (shown) dismiss(); }, true);
    addEventListener('resize', () => { if (anchor && !frame) frame = requestAnimationFrame(place); });

    // The keyboard.
    document.addEventListener('keydown', (e) => {
        byKey = true;
        if (e.key === 'Escape' && anchor) { hide(); anchor = null; text = ''; }
    }, true);
    document.addEventListener('pointerdown', () => { byKey = false; }, true);
    document.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!byKey || !el || el.nodeType !== 1 || el === anchor) return;
        const t = own(el); // its own title: a container's would describe the container, not this
        leave();
        if (!t) return;
        anchor = el; text = t;
        show();
    }, true);
    document.addEventListener('focusout', (e) => { if (e.target === anchor) { hide(); anchor = null; text = ''; } }, true);
    addEventListener('blur', leave);
    document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
    addEventListener('pagehide', putBack);
})();
