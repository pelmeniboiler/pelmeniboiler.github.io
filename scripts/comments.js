// /scripts/comments.js — the comment list for a page, on this site or any other.
//
//   <section class="comments" data-thread="claude-emojis"></section>
//   <script src="https://pelmeniboiler.github.io/scripts/comments.js" defer></script>
//
// The thread is any short name of lowercase letters, digits and dashes (a post's slug). The server is
// comments-worker/worker.mjs; data-endpoint on the section (or the script) points at it, else ENDPOINT below.
// A commenter's name is their IP address and their flag is where that is, both decided by the server. On this site
// the strings follow the page's language, dates the site's calendar, and flags are drawn by scripts/emoji.js.
(function () {
    const ENDPOINT = '';   // the worker's address once it's deployed, e.g. https://comments.<account>.workers.dev
    const me = document.currentScript;
    const STRINGS = {
        cm_title: 'Comments',
        cm_note: 'Your IP address will be your name, as on Wikipedia.',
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
        const bar = el('div', 'cm-bar'); bar.append(note, button);
        form.append(area, hp, bar, status);
        box.replaceChildren(title, list, form);
        let comments = [], said = '';

        const draw = () => {
            title.textContent = t('cm_title'); note.textContent = t('cm_note'); button.textContent = t('cm_post'); area.setAttribute('aria-label', t('cm_label'));
            status.textContent = said ? t(said) : '';
            list.replaceChildren(...comments.map((c) => {
                const li = el('div', 'cm-item'); li.id = `comment-${c.id}`; li.setAttribute('role', 'listitem');
                const who = el('div', 'cm-who');
                if (c.flag) who.append(el('span', 'cm-flag', flagEmoji(c.flag)));
                const time = el('time', null, dateOf(c.time)); time.dateTime = c.time;
                who.append(el('span', 'cm-ip', c.ip), time);
                li.append(who, el('div', 'cm-text', c.text));
                return li;
            }));
        };
        draw();
        document.addEventListener('translationsReady', draw);
        fetch(`${endpoint}/comments?thread=${thread}`).then((r) => (r.ok ? r.json() : [])).then((l) => { comments = Array.isArray(l) ? l : []; draw(); }).catch(() => {});

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const text = area.value.trim();
            if (!text) return;
            button.disabled = true; said = ''; draw();
            fetch(`${endpoint}/comments`, {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ thread, text, page: location.origin + location.pathname, t: Math.round(performance.now() - shown), website: hp.value }),
            }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((r) => {
                area.value = '';
                if (r.status === 'published' && r.comment) comments.push(r.comment); else said = 'cm_held';
            }).catch(() => { said = 'cm_failed'; }).then(() => { button.disabled = false; draw(); });
        });
    }

    const start = () => document.querySelectorAll('.comments[data-thread]').forEach(mount);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
