// /scripts/emoji.js — draw emoji with OUR glyphs, never the OS colour font.
//
// build/emoji.mjs extracts every emoji the site uses from our font stack
// (Symbola → Noto Emoji → Android Emoji → Twemoji B&W) into one SVG sprite
// plus a map. This swaps emoji text for <svg><use> into that sprite — on
// load and whenever content changes (translations, blog list, tray, …). The
// glyphs are fill: currentColor, so themes and e-ink colour them like text.
// The character stays in the DOM, unseen over its picture, for copy, search,
// screen readers and textContent. Build-generated pages already arrive
// converted, so no-JS readers get the same glyphs.
(function () {
    const RE = /\u273B\uFE0F?\u200D(?:[\u2600\u263A]|\p{Extended_Pictographic})[\uFE0E\uFE0F]?|\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]+\u{E007F}|\p{RI}\p{RI}|[#*0-9]️?⃣|\p{Extended_Pictographic}[︎️]?\p{EMod}?(?:‍\p{Extended_Pictographic}[︎️]?\p{EMod}?)*|(?![\u0000-\u218F])[\p{So}\p{Sm}\u2768-\u2775][\uFE0E\uFE0F]?/gu;
    // Non-global twin for quick tests: a /g regex's lastIndex would make the
    // following matchAll() start after the first emoji.
    const HAS = new RegExp(RE.source, 'u');
    const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'OPTION', 'TITLE', 'CODE', 'PRE', 'svg', 'SVG', 'NOSCRIPT']);
    const SVG_NS = 'http://www.w3.org/2000/svg';
    let map = null;
    // glyph id → sprite file already referenced by this page (build/emoji.mjs splitSprites).
    const local = new Map();
    const learn = () => document.querySelectorAll('.emoji use').forEach((u) => { const [file, id] = (u.getAttribute('href') || u.getAttribute('data-href') || '').split('#'); if (id && !local.has(id)) local.set(id, file); });

    const keyOf = (s) => s.replace(/[︎️]/g, '');
    // As build/emoji.mjs glyphsFor: a sequence no font draws whole is drawn a picture per part, each keeping the
    // joiners and variation selectors after it, so it still copies as it was written.
    function glyphsFor(seq) {
        const key = keyOf(seq);
        if (map.glyphs[key]) return [{ g: map.glyphs[key], text: seq }];
        const comps = [...key].filter((c) => c !== '‍');
        if (comps.length < 2 || !comps.every((c) => map.glyphs[c] || !/\p{Extended_Pictographic}/u.test(c))) return null;
        const out = [];
        for (const c of seq) {
            const last = out.length - 1;
            if (last >= 0 && /[‍︎️]/.test(c)) { if (typeof out[last] === 'string') out[last] += c; else out[last].text += c; continue; }
            out.push(map.glyphs[c] ? { g: map.glyphs[c], text: c } : c);
        }
        return out;
    }
    function element([id, w, h, va], text) {
        const wrap = document.createElement('span');
        wrap.className = 'emoji';
        // A Claudemoji is read by its name ("Claude, nerd face"; map.names, build/emoji.mjs), not as its parts.
        const name = map.names && map.names[keyOf(text)];
        if (name) { wrap.setAttribute('role', 'img'); wrap.setAttribute('aria-label', name); }
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.setAttribute('style', `width:${w}em;height:${h}em;vertical-align:${va}em`);
        const use = document.createElementNS(SVG_NS, 'use');
        // The page's own (small) sprite files if they already hold this glyph;
        // the full sprite only for one that first turns up at runtime.
        use.setAttribute('href', `${local.get(id) || map.sprite}#${id}`);
        svg.append(use);
        const t = document.createElement('span');
        t.className = 'emoji-t';
        t.textContent = text;
        wrap.append(svg, t);
        return wrap;
    }
    // Flags are pictures in the theme's colours, made at build (build/flag-images.mjs; map.flags: each flag's
    // version, width and the themes): a flag is a <span class="fl fl-KEY">, and a rule naming its pictures. Baked pages
    // carry the rules for their own flags (<style data-flags>); a flag that turns up later gets its rule here.
    // A flag this site has no picture for gets our font's glyph, as before.
    // A country: two Regional Indicator letters (🇫🇷 → fr). A subdivision: the black flag, its code in tag
    // letters, and a cancel tag (🏴 g b e n g → gb-eng, 🏴 u s c a → us-ca).
    const RI = /^(?:\p{RI}\p{RI}|\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]+\u{E007F})$/u;
    const ccOf = (seq) => {
        const cps = [...seq].map((c) => c.codePointAt(0));
        if (cps[0] === 0x1F3F4) { const t = cps.slice(1, -1).map((c) => String.fromCharCode(c - 0xE0000)).join(''); return `${t.slice(0, 2)}-${t.slice(2)}`; }
        return cps.map((c) => String.fromCharCode(c - 0x1F1E6 + 97)).join('');
    };
    let ruled = null, sheet = null;
    function rule(key) {
        if (!ruled) { ruled = new Set(); document.querySelectorAll('style[data-flags]').forEach((st) => { for (const m of st.textContent.matchAll(/\.fl-([a-z0-9-]+)\{/g)) ruled.add(m[1]); }); }
        const v = map.flags && map.flags.v[key];
        if (!v || ruled.has(key)) return; ruled.add(key);
        if (!sheet) { sheet = document.createElement('style'); sheet.dataset.flags = ''; document.head.append(sheet); }
        const url = (dir) => `url(/img-flags/${dir}/${key}.webp?v=${v})`;
        sheet.append(`.fl-${key}{${map.flags.themes.map((t) => `--fl-${t}:${url(t)}`).join(';')};--fl-st:${url('stencil')}}\n`);
    }
    // A baked flag in content that arrived without its page's rule (a fragment, a JSON file's HTML).
    const ruleBaked = (root) => { if (root.querySelectorAll) root.querySelectorAll('.emoji-flag[data-baked]').forEach((e) => rule(e.dataset.baked)); };
    function flagOf(seq) {
        const cc = ccOf(seq);
        if (!map.flags || !map.flags.v[cc]) return null;
        rule(cc);
        const wrap = document.createElement('span');
        wrap.className = 'emoji emoji-flag'; wrap.dataset.baked = cc;
        const pic = document.createElement('span');
        pic.className = `fl fl-${cc}`; pic.setAttribute('aria-hidden', 'true'); pic.style.width = `${map.flags.w[cc]}em`;
        const t = document.createElement('span'); t.className = 'emoji-t'; t.textContent = seq;
        wrap.append(pic, t);
        return wrap;
    }
    function skipped(node) {
        for (let el = node.parentElement; el; el = el.parentElement) {
            if (SKIP.has(el.tagName) || el.isContentEditable) return true;
            if (el.classList.contains('emoji') || el.classList.contains('no-emoji')) return true;
        }
        return false;
    }
    function convertText(node) {
        const text = node.data;
        if (!HAS.test(text) || skipped(node)) return;
        const frag = document.createDocumentFragment();
        let last = 0;
        for (const m of text.matchAll(RE)) {
            const flag = RI.test(m[0]) && flagOf(m[0]);
            if (flag) {
                if (m.index > last) frag.append(text.slice(last, m.index));
                frag.append(flag); last = m.index + m[0].length; continue;
            }
            const parts = glyphsFor(m[0]);
            if (!parts) continue;
            if (m.index > last) frag.append(text.slice(last, m.index));
            for (const p of parts) frag.append(typeof p === 'string' ? p : element(p.g, p.text));
            last = m.index + m[0].length;
        }
        if (last === 0) return;
        if (last < text.length) frag.append(text.slice(last));
        node.replaceWith(frag);
    }
    function convert(root) {
        if (!root) return;
        if (root.nodeType === Node.TEXT_NODE) { convertText(root); return; }
        if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
        ruleBaked(root);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(convertText);
    }

    // --- Screen readers: decorations are skipped ---------------------------------------------------------------
    // Two kinds (Wendy): an icon (a .symbol) beside a label, or on a control its title or aria-label names, which
    // would otherwise be read in its place (📡 as "satellite antenna"); and a symbol that isn't an emoji framing
    // a label, before or after it (❯ Wendy ❮, ♩ Telstar ♪, ❏ a heading, ◈ ce.nav, read more →). Emoji, and
    // symbols with a label of their own or in a sentence (the glyphs post's ♇, ≠ in a table) are still read.
    const CONTROL = 'a, button, summary, label, [role="button"], [role="tab"], [role="menuitem"], [role="link"]';
    const LABEL = `${CONTROL}, .title, h1, h2, h3, h4, h5, h6, li, dt, dd, th, td, figcaption, legend, caption`;
    const WORDS = /[\p{L}\p{N}]/u;
    const MATH = /[\u2200-\u22FF\u27C0-\u27EF\u2980-\u2AFF]/u;
    const ornament = (t) => { const c = keyOf(t); return !!c && !/\p{Emoji}/u.test(c) && !MATH.test(c); };
    // The text of `box` before or after `node`, the hidden characters of other ornaments left out.
    function beside(box, node, after) {
        const r = document.createRange();
        r.selectNodeContents(box);
        if (after) r.setStartAfter(node); else r.setEndBefore(node);
        const frag = r.cloneContents();
        frag.querySelectorAll('.emoji').forEach((e) => { if (ornament(e.textContent)) e.remove(); });
        frag.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove());
        return frag.textContent;
    }
    function quiet(root) {
        const el = root && (root.nodeType === Node.ELEMENT_NODE ? root : root.parentElement);
        if (!el) return;
        const scope = el.closest(LABEL) || el;
        const found = [...scope.querySelectorAll('.emoji')];
        if (scope.classList.contains('emoji')) found.push(scope);
        for (const e of found) {
            if (e.closest('[aria-hidden="true"]')) continue;
            const sym = e.parentElement && e.parentElement.closest('.symbol');
            const box = e.closest(LABEL);
            if (sym && (sym.hasAttribute('role') || sym.hasAttribute('aria-label'))) continue;   // named (build/aria.mjs)
            if (sym && box && box !== sym && box.contains(sym)) {
                const control = sym.closest(CONTROL);
                const named = control && (control.hasAttribute('aria-label') || control.hasAttribute('aria-labelledby') || control.title);
                if (named || WORDS.test(beside(box, sym, false) + beside(box, sym, true))) { sym.setAttribute('aria-hidden', 'true'); continue; }
            }
            if (!box || !ornament(e.textContent)) continue;
            const before = beside(box, e, false), after = beside(box, e, true);
            if (!WORDS.test(before + after)) continue;  // the ornament is all there is: it's the label
            if (!WORDS.test(before) || !WORDS.test(after)) e.setAttribute('aria-hidden', 'true');
        }
    }

    // --- Selecting ------------------------------------------------------------------------------------------------
    // ::selection colours text only: a selected emoji is marked .emoji-sel and the stylesheet draws it in the
    // selection's colours.
    let marked = new Set();
    function paint() {
        const s = getSelection(), next = new Set();
        for (let i = 0; i < s.rangeCount; i++) {
            const r = s.getRangeAt(i);
            if (r.collapsed) continue;
            const c = r.commonAncestorContainer, top = c.nodeType === Node.ELEMENT_NODE ? c : c.parentElement;
            if (!top) continue;
            const own = top.closest('.emoji');
            for (const e of own ? [own] : top.querySelectorAll('.emoji')) {
                const t = e.querySelector('.emoji-t');
                if (!t || !t.firstChild) continue;
                const ch = document.createRange();
                ch.selectNodeContents(t);
                if (r.compareBoundaryPoints(Range.START_TO_END, ch) > 0 && r.compareBoundaryPoints(Range.END_TO_START, ch) < 0) next.add(e);
            }
        }
        marked.forEach((e) => { if (!next.has(e)) e.classList.remove('emoji-sel'); });
        next.forEach((e) => e.classList.add('emoji-sel'));
        marked = next;
    }
    // A character positioned over its picture is a block of its own to the browser: a triple click in a paragraph
    // with emoji would stop at the first one, and a double click on an emoji select nothing. Both as in plain text.
    const BLOCK = /^(?:block|list-item|table-cell|table-caption|flow-root|flex|grid)$/;
    function clicks(ev) {
        if (ev.detail !== 2 && ev.detail !== 3) return;
        const s = getSelection();
        const target = ev.target && ev.target.nodeType === Node.ELEMENT_NODE ? ev.target : null;
        if (!target || target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
        if (ev.detail === 2) {
            const e = target.closest('.emoji');
            if (e && e.querySelector('.emoji-t') && !e.closest(CONTROL) && getComputedStyle(e).userSelect !== 'none') s.selectAllChildren(e);
            return;
        }
        if (!s.rangeCount) return;
        let box = s.getRangeAt(0).commonAncestorContainer;
        if (box.nodeType !== Node.ELEMENT_NODE) box = box.parentElement;
        while (box && box !== document.body && !BLOCK.test(getComputedStyle(box).display)) box = box.parentElement;
        if (!box || box === document.body || !box.querySelector('.emoji') || getComputedStyle(box).userSelect === 'none') return;
        s.selectAllChildren(box);
    }

    async function start() {
        try {
            const res = await fetch('/styles/emoji/map.json', { cache: 'no-cache' });
            if (!res.ok) throw new Error(res.status);
            map = await res.json();
        } catch (_) {
            // Offline without a cached map: text emoji it is. Lift the CSS
            // hold on symbols so the emoji fonts draw them.
            document.documentElement.classList.remove('emoji-pending');
            return;
        }
        learn();
        convert(document.body);
        quiet(document.body);
        document.addEventListener('selectionchange', paint);
        document.addEventListener('click', clicks);
        // Translations, the blog list, the tray etc. rewrite content later.
        let pending = new Set();
        const flush = () => { const batch = pending; pending = new Set(); batch.forEach(convert); batch.forEach((n) => n.isConnected && quiet(n)); };
        new MutationObserver((records) => {
            for (const r of records) {
                if (r.type === 'characterData') pending.add(r.target);
                else r.addedNodes.forEach((n) => pending.add(n));
            }
            queueMicrotask(flush);
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
        // Synchronous entry point for scripts that insert text and want it
        // drawn before the next layout (the observer above runs a tick later).
        window.pbEmoji = { convert: (root) => { convert(root); if (root && root.isConnected) quiet(root); } };
        document.documentElement.classList.add('emoji-svg');
        document.documentElement.classList.remove('emoji-pending');
    }
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
