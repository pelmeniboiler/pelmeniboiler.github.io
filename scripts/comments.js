// /scripts/comments.js — the comment list for a page, on this site or any other.
//
//   <section class="comments" data-thread="claude-emojis"></section>
//   <script src="https://pelmeniboiler.github.io/scripts/comments.js" defer></script>
//
// The thread is any short name of lowercase letters, digits and dashes (a post's slug). The server is
// comments-worker/worker.mjs; data-endpoint on the section (or the script) points at it, else ENDPOINT below.
// A commenter's name is their IP address and their flag is where that is, both decided by the server. On this site
// the strings follow the page's language, dates the site's calendar, and flags are drawn by scripts/emoji.js (the
// theme's picture). On any other site a flag is the site's picture of it too (/img-flags/, made at build from
// Standard), its stencil painted in the text colour.
(function () {
    const ENDPOINT = '';   // the worker's address once it's deployed, e.g. https://comments.<account>.workers.dev
    const me = document.currentScript;
    const STRINGS = {
        cm_title: 'Comments',
        cm_note: 'Posting under {who}',
        cm_reply: 'Reply',
        cm_replying: 'Replying to {who}',
        cm_cancel: 'Cancel',
        cm_post: 'Post',
        cm_held: 'Thank you! It will appear once it has been read.',
        cm_failed: 'That didn’t go through. Try again in a little while.',
        cm_label: 'Your comment',
    };
    const lang = () => (window.translationsData && window.translationsData.lang) || document.documentElement.lang || 'en';
    const t = (k) => { const d = window.translationsData && window.translationsData.translations; return (d && ((d[lang()] && d[lang()][k]) || (d.en && d.en[k]))) || STRINGS[k]; };
    // The site's calendar: Anno Mundi, or the Japanese era in Japanese (as blog-loader.js and build/build.mjs).
    const dateOf = (iso) => {
        const d = new Date(iso), l = lang();
        try {
            if (l === 'ja') return new Intl.DateTimeFormat('ja-u-ca-japanese', { era: 'short', year: 'numeric', month: 'long', day: 'numeric' }).format(d);
            return new Intl.DateTimeFormat(`${({ he: 'he', de: 'de', ru: 'ru' })[l] || 'en'}-u-ca-hebrew`, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
        } catch (_) { return iso.slice(0, 10); }
    };
    const flagEmoji = (key) => {
        if (!key) return '';
        if (/^[a-z]{2}$/.test(key)) return String.fromCodePoint(...[...key.toUpperCase()].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65));
        return '\u{1F3F4}' + [...key.replace('-', '')].map((c) => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join('') + '\u{E007F}';
    };
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    // Off this site: each flag's picture from the site (styles/emoji/map.json: its version and width), the emoji kept
    // under it for copying. On it, scripts/emoji.js draws the flag emoji as it draws every one.
    const home = me && me.src ? new URL('..', new URL('.', me.src)).href : '';
    const offSite = !!home && new URL(home).origin !== location.origin;
    let flagMap = null;
    const flags = () => flagMap || (flagMap = fetch(new URL('styles/emoji/map.json', home)).then((r) => (r.ok ? r.json() : {})).then((m) => m.flags || null).catch(() => null));
    const flagOf = (key) => {
        const s = el('span', 'cm-flag'); s.append(el('span', 'cm-emoji', flagEmoji(key)));
        if (offSite) flags().then((f) => {
            if (!f || !f.v[key]) return;
            const pic = el('span', 'cm-fl'); pic.setAttribute('aria-hidden', 'true'); pic.style.width = `${f.w[key]}em`;
            pic.style.setProperty('--cm-fl', `url(${new URL(`img-flags/stencil/${key}.webp?v=${f.v[key]}`, home).href})`);
            s.classList.add('cm-pic'); s.prepend(pic);
        });
        return s;
    };

    // Its stylesheet, from wherever this script came from.
    if (me && me.src && !document.querySelector('link[data-comments-css]')) {
        const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('../styles/comments.css', me.src).href; l.dataset.commentsCss = '';
        document.head.append(l);
    }

    function mount(box) {
        const endpoint = (box.dataset.endpoint || (me && me.dataset.endpoint) || ENDPOINT).replace(/\/+$/, '');
        const thread = box.dataset.thread || '';
        if (!endpoint || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(thread)) return;
        const shown = performance.now();
        const title = el('h2', 'cm-title'), list = el('div', 'cm-list'), form = el('form', 'cm-form');   // divs: an article's own list and paragraph styles stay out
        list.setAttribute('role', 'list');
        const area = el('textarea'); area.name = 'text'; area.maxLength = 2000; area.required = true; area.rows = 4;
        const hp = el('input', 'cm-hp'); hp.name = 'website'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true');
        const note = el('span', 'cm-note'), button = el('button'), status = el('p', 'cm-status'); button.type = 'submit'; status.setAttribute('role', 'status');
        const replying = el('div', 'cm-replying'), cancel = el('button', 'cm-act'); cancel.type = 'button';
        const bar = el('div', 'cm-bar'); bar.append(note, button);
        form.append(replying, area, hp, bar, status);
        box.replaceChildren(title, list, form);
        // comments: what's up; mine: the address and flag a comment would go up under (the note says so before
        // anything is posted, so the button waits for it); replyTo: the comment the form answers, if any.
        let comments = [], said = '', mine = null, replyTo = null;

        // An address and its flag, as the note and every comment show them: "203.0.113.7 🇺🇸".
        const who = (ip, flag) => { const s = el('span', 'cm-who-is'); s.append(el('span', 'cm-ip', ip)); if (flag) s.append(' ', flagOf(flag)); return s; };
        const fill = (tpl, node) => { const [a, b = ''] = tpl.split('{who}'); return [a, node, b].filter((x) => x !== ''); };

        const draw = () => {
            title.textContent = t('cm_title'); button.textContent = t('cm_post'); cancel.textContent = t('cm_cancel'); area.setAttribute('aria-label', t('cm_label'));
            note.replaceChildren(...(mine ? fill(t('cm_note'), who(mine.ip, mine.flag)) : []));
            button.disabled = !mine;
            status.textContent = said ? t(said) : '';
            // A reply sits under what it answers, a step in, up to four steps; one to a comment that's gone stands alone.
            const ids = new Set(comments.map((c) => c.id)), kids = new Map();
            for (const c of comments) { const k = c.parent && ids.has(c.parent) ? c.parent : ''; kids.set(k, [...(kids.get(k) || []), c]); }
            const item = (c, depth) => {
                const li = el('div', 'cm-item'); li.id = `comment-${c.id}`; li.setAttribute('role', 'listitem');
                const head = el('div', 'cm-who'), time = el('time', null, dateOf(c.time)); time.dateTime = c.time;
                const reply = el('button', 'cm-act', t('cm_reply')); reply.type = 'button';
                reply.addEventListener('click', () => { replyTo = c.id; said = ''; draw(); area.focus(); });
                head.append(who(c.ip, c.flag), time, reply);
                li.append(head, el('div', 'cm-text', c.text));
                if (c.id === replyTo) li.append(form);
                const under = kids.get(c.id) || [];
                if (!under.length) return [li];
                if (depth >= 3) return [li, ...under.flatMap((x) => item(x, depth))];   // four steps in at most: deeper ones alongside
                const r = el('div', 'cm-replies'); r.setAttribute('role', 'list');
                r.append(...under.flatMap((x) => item(x, depth + 1)));
                li.append(r);
                return [li];
            };
            list.replaceChildren(...(kids.get('') || []).flatMap((c) => item(c, 0)));
            const to = replyTo && comments.find((c) => c.id === replyTo);
            if (!to) { replyTo = null; box.append(form); }
            replying.replaceChildren(...(to ? [...fill(t('cm_replying'), who(to.ip, to.flag)), ' ', cancel] : []));
        };
        cancel.addEventListener('click', () => { replyTo = null; draw(); area.focus(); });
        draw();
        document.addEventListener('translationsReady', draw);
        fetch(`${endpoint}/comments?thread=${thread}`).then((r) => (r.ok ? r.json() : [])).then((l) => { comments = Array.isArray(l) ? l : []; draw(); }).catch(() => {});
        fetch(`${endpoint}/whoami`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((w) => { if (w && w.ip) { mine = w; draw(); } }).catch(() => {});

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const text = area.value.trim();
            if (!text || !mine) return;
            button.disabled = true; said = ''; status.textContent = '';
            form.setAttribute('aria-busy', 'true');
            fetch(`${endpoint}/comments`, {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ thread, text, page: location.origin + location.pathname, t: Math.round(performance.now() - shown), website: hp.value, ...(replyTo ? { parent: replyTo } : {}) }),
            }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((r) => {
                area.value = '';
                if (r.status === 'published' && r.comment) comments.push(r.comment); else said = 'cm_held';
                replyTo = null;
            }).catch(() => { said = 'cm_failed'; }).then(() => { form.removeAttribute('aria-busy'); draw(); });
        });
    }

    const start = () => document.querySelectorAll('.comments[data-thread]').forEach(mount);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
