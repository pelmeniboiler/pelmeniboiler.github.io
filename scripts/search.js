// /scripts/search.js — the blog list's search box (Wendy: a box above the filter buttons).
// Loaded by blog-loader.js the first time something is typed in it; fetches /blog/search-index.json once (written by
// the build: build/build.mjs, generateSearchIndex), every post in every language it is in. A card that doesn't match
// is hidden (.search-miss), whatever the filter buttons show; one that does gets the words around the match, and the
// languages it matched in when that isn't only the reader's.
(() => {
    const input = document.getElementById('blog-search');
    const list = document.getElementById('blog-posts-list');
    if (!input || !list || input.dataset.ready) return;
    input.dataset.ready = '1';

    const RTL = new Set(['he', 'ar', 'fa', 'ur']);
    const AROUND = 70;       // characters of context on each side of a match
    let index = null;

    // Case, accents and niqqud don't count: each character's folded form, and where in the original it came from.
    const fold = (s) => {
        let out = ''; const at = [];
        for (let i = 0; i < s.length; i++) {
            let c = s[i];
            if (c >= '\uD800' && c <= '\uDBFF' && i + 1 < s.length) c += s[++i];
            const f = c.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
            for (let k = 0; k < f.length; k++) at.push(i - c.length + 1);
            out += f;
        }
        at.push(s.length);
        return { s: out, at };
    };
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const readerLang = () => document.documentElement.lang || 'en';
    const langAttrs = (l) => `${l === 'gt' ? '' : ` lang="${l}"`} dir="${RTL.has(l) ? 'rtl' : 'ltr'}"`;

    // Every word of the query in the title, blurb or text; the title counts most.
    function score(e, terms) {
        let s = 0;
        for (const t of terms) {
            const inT = e.ft.s.includes(t), inD = e.fd.s.includes(t), inX = e.fx.s.includes(t);
            if (!inT && !inD && !inX) return 0;
            s += (inT ? 10 : 0) + (inD ? 4 : 0) + (inX ? 1 : 0);
        }
        return s;
    }

    // The original text between from and to, its matches marked.
    function marked(f, orig, terms, from, to) {
        const hits = [];
        for (const t of terms) {
            let i = f.s.indexOf(t, Math.max(0, f.at.findIndex((a) => a >= from)));
            while (i !== -1 && f.at[i] < to) { hits.push([f.at[i], f.at[i + t.length]]); i = f.s.indexOf(t, i + t.length); }
        }
        hits.sort((a, b) => a[0] - b[0]);
        let html = '', pos = from;
        for (const [a, b] of hits) {
            if (a < pos) continue;
            html += esc(orig.slice(pos, a)) + `<mark>${esc(orig.slice(a, Math.min(b, to)))}</mark>`;
            pos = Math.min(b, to);
        }
        return html + esc(orig.slice(pos, to));
    }

    function snippet(e, terms) {
        const first = Math.min(...terms.map((t) => { const i = e.fx.s.indexOf(t); return i === -1 ? Infinity : e.fx.at[i]; }));
        if (first === Infinity) return marked(e.fd, e.d, terms, 0, e.d.length);
        let from = Math.max(0, first - AROUND), to = Math.min(e.x.length, first + AROUND * 2);
        if (from > 0) { const sp = e.x.indexOf(' ', from); if (sp !== -1 && sp < first) from = sp + 1; }
        if (to < e.x.length) { const sp = e.x.lastIndexOf(' ', to); if (sp > first) to = sp; }
        return `${from > 0 ? '… ' : ''}${marked(e.fx, e.x, terms, from, to)}${to < e.x.length ? ' …' : ''}`;
    }

    const cards = () => [...list.querySelectorAll('.blog-post')];
    const slugOf = (card) => card.querySelector('a[data-slug]')?.dataset.slug;

    function clear() {
        list.querySelectorAll('.search-found, .search-none').forEach((el) => el.remove());
        cards().forEach((c) => c.classList.remove('search-miss'));
    }

    function run() {
        if (!index) return;
        clear();
        const terms = fold(input.value.trim()).s.split(/\s+/).filter(Boolean);
        if (!terms.length) return;
        const reader = readerLang();
        let shown = 0;
        for (const card of cards()) {
            const p = index.posts[slugOf(card)];
            const hits = p ? Object.keys(p.entries).map((l) => ({ l, s: score(p.entries[l], terms) })).filter((h) => h.s) : [];
            if (!hits.length) { card.classList.add('search-miss'); continue; }
            if (card.style.display !== 'none') shown++;
            // The words around the match: in the reader's language where it matches, else English, else the best.
            const best = hits.find((h) => h.l === reader) || hits.find((h) => h.l === 'en') || hits.reduce((a, b) => (b.s > a.s ? b : a));
            const langs = hits.length === 1 && best.l === reader ? ''
                : `<span class="search-langs">${hits.map((h) => `<a href="/blog/${p.slug}/${h.l}/"${langAttrs(h.l)}${h === best ? ' class="search-here"' : ''}>${index.langs[h.l] || h.l}</a>`).join('')}</span>`;
            const found = document.createElement('p');
            found.className = 'search-found';
            found.innerHTML = `<span class="search-snippet"${langAttrs(best.l)}>${snippet(p.entries[best.l], terms)}</span>${langs}`;
            const more = card.querySelector('a[href]:not([data-key]):not(.post-thumb)')?.closest('p');
            card.insertBefore(found, more || null);
        }
        if (!shown) list.insertAdjacentHTML('beforeend', '<p class="search-none">∅</p>');
    }

    const load = async () => {
        list.setAttribute('aria-busy', 'true');
        try {
            const res = await fetch('/blog/search-index.json');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const posts = {};
            for (const p of data.posts) {
                for (const e of Object.values(p.entries)) { e.ft = fold(e.t); e.fd = fold(e.d); e.fx = fold(e.x); }
                posts[p.slug] = p;
            }
            index = { langs: data.langs, posts };
            run();
        } catch (err) {
            console.error('blog search: no index', err);
        } finally {
            list.removeAttribute('aria-busy');
        }
    };

    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
        // Enter opens the first post found; Esc empties the box.
        if (e.key === 'Enter') {
            const card = cards().find((c) => !c.classList.contains('search-miss') && c.style.display !== 'none');
            const a = card && card.querySelector('h3 a');
            if (a && input.value.trim()) { e.preventDefault(); a.click(); }
        }
        if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; run(); }
    });
    // A filter button pressed while searching: count again what is left to see.
    document.getElementById('blog-filter-container')?.addEventListener('click', (e) => { if (e.target.closest('.filter-btn')) setTimeout(run); });
    // The reader's language changed: their language leads again.
    document.addEventListener('translationsReady', run);

    load();
})();
