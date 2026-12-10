// /scripts/search.js — search.posts: every post, in every language it is in.
// Loaded by module-loader.js once the window is first shown (the tray's 🔍, the / key, /#search). The index,
// /blog/search-index.json, is written by the build (build/build.mjs, generateSearchIndex) and fetched here
// once. The language chips are the blog list's own (.filter-btn); 🌐 is all of them.
(() => {
    const win = document.getElementById('search-window');
    const input = document.getElementById('search-input');
    const chips = document.getElementById('search-filter');
    const list = document.getElementById('search-results');
    if (!win || !input || !chips || !list || win.dataset.ready) return;
    win.dataset.ready = '1';

    const RTL = new Set(['he', 'ar', 'fa', 'ur']);
    const MAX = 30;          // results drawn at once
    const AROUND = 70;       // characters of context on each side of a match
    let index = null;
    let chosen = 'all';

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

    const load = async () => {
        list.setAttribute('aria-busy', 'true');
        try {
            const res = await fetch('/blog/search-index.json');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            for (const p of data.posts) for (const e of Object.values(p.entries)) {
                e.ft = fold(e.t); e.fd = fold(e.d); e.fx = fold(e.x);
            }
            index = data;
            drawChips();
            run();
        } catch (err) {
            console.error('search.posts: no index', err);
            list.innerHTML = '<p class="search-none">∅</p>';
        } finally {
            list.removeAttribute('aria-busy');
        }
    };

    function drawChips() {
        const chip = (value, html, lang) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `filter-btn${value === chosen ? ' active' : ''}`;
            b.dataset.lang = value;
            b.setAttribute('aria-pressed', String(value === chosen));
            if (lang && lang !== 'gt') b.lang = lang;
            b.innerHTML = html;
            return b;
        };
        chips.innerHTML = '';
        chips.appendChild(chip('all', '<span class="symbol" aria-hidden="true">🌐</span>'));
        chips.lastChild.setAttribute('aria-label', 'all');
        for (const [l, name] of Object.entries(index.langs)) chips.appendChild(chip(l, `<span class="search-lang-name">${name || l}</span>`, l));
    }

    chips.addEventListener('click', (e) => {
        const b = e.target.closest('.filter-btn');
        if (!b) return;
        chosen = b.dataset.lang;
        chips.querySelectorAll('.filter-btn').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        run();
    });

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

    // The original text, its matches marked.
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

    const href = (slug, lang) => `/blog/${slug}/${lang}/`;
    const langAttrs = (l) => `${l === 'gt' ? '' : ` lang="${l}"`} dir="${RTL.has(l) ? 'rtl' : 'ltr'}"`;

    function run() {
        if (!index) return;
        const q = fold(input.value.trim()).s;
        const terms = q.split(/\s+/).filter(Boolean);
        list.innerHTML = '';
        if (!terms.length) return;
        const reader = readerLang();
        const found = [];
        for (const p of index.posts) {
            const langs = chosen === 'all' ? Object.keys(p.entries) : (p.entries[chosen] ? [chosen] : []);
            const hits = langs.map((l) => ({ l, s: score(p.entries[l], terms) })).filter((h) => h.s);
            if (!hits.length) continue;
            // One result per post: in the reader's language where it matches, else English, else the best match.
            const best = hits.find((h) => h.l === reader) || hits.find((h) => h.l === 'en') || hits.reduce((a, b) => (b.s > a.s ? b : a));
            found.push({ p, best, others: hits.filter((h) => h !== best).map((h) => h.l), s: Math.max(...hits.map((h) => h.s)) });
        }
        found.sort((a, b) => b.s - a.s);
        if (!found.length) { list.innerHTML = '<p class="search-none">∅</p>'; return; }
        list.innerHTML = found.slice(0, MAX).map(({ p, best, others }) => {
            const e = p.entries[best.l];
            const more = others.map((l) => `<a class="search-other" href="${href(p.slug, l)}"${langAttrs(l)}>${index.langs[l] || l}</a>`).join('');
            return `<article class="search-result"${langAttrs(best.l)}>
  <h3 aria-level="2"><a href="${href(p.slug, best.l)}">${marked(e.ft, e.t, terms, 0, e.t.length)}</a></h3>
  <p class="search-snippet">${snippet(e, terms)}</p>
  <p class="search-langs"><span class="search-here">${index.langs[best.l] || best.l}</span>${more}</p>
</article>`;
        }).join('');
    }

    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
        // Enter opens the first result. Esc empties the field; on an empty one it hands the keys back to the
        // window's title bar, where Esc closes it as it does any window.
        if (e.key === 'Enter') { const a = list.querySelector('.search-result a'); if (a) { e.preventDefault(); a.click(); } }
        if (e.key === 'Escape') {
            e.preventDefault();
            if (input.value) { input.value = ''; run(); } else win.querySelector(':scope > .title-bar')?.focus();
        }
    });
    // The reader's language changed: their language leads again.
    document.addEventListener('translationsReady', run);

    load();
})();
