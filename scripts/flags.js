// /scripts/flags.js — flags in the theme's two colours (build/flags.mjs made them from flag-icons, MIT).
//
// Each flag's darkest colour is drawn in --flag-dark, its lightest in --flag-light, and the ones between
// as hatching. Which of the theme's text and background is darker plays --flag-dark: in a light theme the
// darkest flag colour is the text colour; in a dark theme the lightest is. Worked out again whenever the
// theme changes (its class, its inline palette, or its stylesheet arriving).
//
//   pbFlags.load('fr', px)        → Promise: that flag fetched, once, as drawn px device pixels high (only flags a
//                                   page shows): the full drawing (styles/flags/fr.svg) where the screen shows it
//                                   all, else a lighter traced copy (styles/flags/<height>/fr.svg, tiers.json), the
//                                   smallest at least twice px high. px left out: the smallest there is.
//   pbFlags.load()                → Promise of the keys there are flags for (styles/flags/index.json)
//   pbFlags.has('fr')             → is that flag here (after a load)
//   pbFlags.element('fr', t, px)  → <span class="emoji emoji-flag"> with the flag, and t (the emoji) for copying
//   pbFlags.fit(span)             → a flag on the page drawn larger than its copy shows swaps to a fuller one
//   pbFlags.px(el)                → how many device pixels high el is drawn
// Keys: a country's two letters (its flag emoji), or two letters, a dash and more (gb-eng, us-ca, ir-pahlavi: the
// black flag and the code in tag letters), so every flag copies as an emoji.
// Used by scripts/emoji.js (flag emoji anywhere) and tools/emojiviewer.html.
(() => {
    if (window.pbFlags) return;
    const NS = 'http://www.w3.org/2000/svg', root = document.documentElement;
    let map = null, keys = null, tiers = {};
    const got = {};
    const json = (u, d) => fetch(u).then((r) => (r.ok ? r.json() : d)).catch(() => d);
    const index = () => keys || (keys = Promise.all([json('/styles/flags/index.json', []), json('/styles/flags/tiers.json', {})]).then(([k, t]) => { tiers = t; return new Set(k); }));
    // Which copy: the smallest traced one at least twice as high as the flag is drawn, else the full drawing (0).
    const tierFor = (key, px) => (tiers[key] || []).find((h) => h >= 2 * (px || 0)) || 0;
    // Drawn from its file by <use>: a hatched flag's patterns don't paint so, so never its full drawing, its fullest copy.
    const useTier = (key, px) => tierFor(key, px) || ((tiers._patterned || []).includes(key) ? (tiers[key] || []).at(-1) || 0 : 0);
    const file = (key, h) => (h ? `/styles/flags/${h}/${key}.svg` : `/styles/flags/${key}.svg`);
    const px = (el) => { const r = el.getBoundingClientRect(); return r.height * (window.devicePixelRatio || 1); };
    const load = (key, size) => (!key ? index() : index().then((k) => {
        if (!k.has(key)) return null;
        const h = tierFor(key, size), id = `${h}/${key}`;
        return got[id] || (got[id] = fetch(file(key, h)).then((r) => (r.ok ? r.text() : null)).catch(() => null)
            .then((svg) => { if (!svg) return null; const first = !map; map = map || {}; map[id] = svg; if (first) ink(); return svg; }));
    }));
    // The copy loaded that suits size best: the one it asks for, else the fullest there is.
    const best = (key, size) => {
        if (!map) return null; const want = `${tierFor(key, size)}/${key}`;
        if (map[want]) return map[want];
        const have = Object.keys(map).filter((id) => id.endsWith(`/${key}`)).sort((a, b) => (+a.split('/')[0] || 1e9) - (+b.split('/')[0] || 1e9));
        return have.length ? map[have.at(-1)] : null;
    };

    // Relative luminance of a CSS colour as the browser computes it.
    let probe = null;
    const lum = (css) => {
        if (!probe) { probe = document.createElement('span'); probe.style.cssText = 'position:absolute;left:-9999px;visibility:hidden'; (document.body || root).append(probe); }
        probe.style.color = css;
        const v = (getComputedStyle(probe).color.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
        return v.map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
    };
    function ink() {
        const textDarker = lum('var(--text-color)') <= lum('var(--win-bg-color, var(--bg-color))');
        root.style.setProperty('--flag-dark', textDarker ? 'var(--text-color)' : 'var(--win-bg-color, var(--bg-color))');
        root.style.setProperty('--flag-light', textDarker ? 'var(--win-bg-color, var(--bg-color))' : 'var(--text-color)');
    }
    let queued = false;
    // Flags baked into the page at build (build/emoji.mjs) need only the colours.
    if (document.querySelector('.emoji-flag[data-baked]')) { map = map || {}; ink(); }
    const again = () => { if (queued || !map) return; queued = true; requestAnimationFrame(() => { queued = false; ink(); }); };
    new MutationObserver(again).observe(root, { attributes: true, attributeFilter: ['class'] });
    // A palette set inline (Funky, Zikit) or a theme's stylesheet arriving changes the colours too.
    new MutationObserver((rs) => { for (const r of rs) for (const n of r.addedNodes) if (n.tagName === 'LINK') n.addEventListener('load', again, { once: true }); again(); })
        .observe(document.head || root, { childList: true });
    let lastStyle = root.getAttribute('style');
    new MutationObserver(() => { const s = root.getAttribute('style'); const strip = (x) => (x || '').replace(/--flag-[a-z]+:[^;]*;?/g, ''); if (strip(s) !== strip(lastStyle)) again(); lastStyle = s; })
        .observe(root, { attributes: true, attributeFilter: ['style'] });

    function element(cc, text, size) {
        const wrap = document.createElement('span');
        wrap.className = 'emoji emoji-flag'; wrap.dataset.key = cc; wrap.dataset.tier = tierFor(cc, size);
        const outer = document.createElementNS(NS, 'svg');
        outer.setAttribute('aria-hidden', 'true'); outer.setAttribute('focusable', 'false');
        const flag = new DOMParser().parseFromString(best(cc, size), 'image/svg+xml').documentElement;
        const [, , w, h] = (flag.getAttribute('viewBox') || '0 0 640 480').split(/\s+/).map(Number);   // its own proportions
        outer.setAttribute('viewBox', `0 0 ${w} ${h}`);
        outer.setAttribute('style', `width:${(w / h).toFixed(3)}em;height:1em;vertical-align:-0.125em`);
        flag.setAttribute('width', w); flag.setAttribute('height', h);
        outer.append(document.importNode(flag, true));
        const t = document.createElement('span');
        t.className = 'emoji-t'; t.textContent = text;
        wrap.append(outer, t);
        return wrap;
    }
    // A flag already on the page, drawn larger than its copy shows: a fuller copy. Baked flags (<use> of a file) only
    // change the file; inline ones are drawn anew.
    function fit(span) {
        const key = span.dataset.baked || span.dataset.key; if (!key || !span.isConnected) return Promise.resolve();
        const size = px(span.querySelector('svg') || span);
        return index().then(() => {
            const use = span.querySelector('use'), h = use ? useTier(key, size) : tierFor(key, size);
            if (use) { const href = `${file(key, h)}#f-${key}`; if (use.getAttribute('href') !== href) use.setAttribute('href', href); return; }
            const now = +span.dataset.tier || 0;   // 0: the full drawing, already the fullest
            if (now === 0 || (h !== 0 && h <= now)) return;
            return load(key, size).then(() => { if (span.isConnected) span.replaceWith(element(key, span.querySelector('.emoji-t')?.textContent || '', size)); });
        });
    }
    // Baked flags: each the copy its size wants, now and when the window's size changes.
    const fitBaked = () => document.querySelectorAll('.emoji-flag[data-baked]').forEach(fit);
    if (document.querySelector('.emoji-flag[data-baked]')) { fitBaked(); let t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fitBaked, 300); }); }
    window.pbFlags = { load, has: (cc) => !!(map && Object.keys(map).some((id) => id.endsWith(`/${cc}`))), element, ink, fit, px };
})();
