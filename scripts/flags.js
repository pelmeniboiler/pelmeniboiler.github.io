// /scripts/flags.js — flags as SVG in the theme's two colours (build/flags.mjs made them from flag-icons, MIT), for the
// flag tweaker (tools/flagtweak.html). Flags in text are pictures made at build (build/flag-images.mjs, drawn by
// scripts/emoji.js), not these.
//
// Each flag's darkest colour is drawn in --flag-dark, its lightest in --flag-light, and the ones between as
// hatching. The stylesheet sets them (styles/pelmeni2025.css): the darker of the theme's text and window colours
// is --flag-dark.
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
(() => {
    if (window.pbFlags) return;
    const NS = 'http://www.w3.org/2000/svg';
    let map = null, keys = null, tiers = {};
    const got = {};
    const json = (u, d) => fetch(u).then((r) => (r.ok ? r.json() : d)).catch(() => d);
    const index = () => keys || (keys = Promise.all([json('/styles/flags/index.json', []), json('/styles/flags/tiers.json', {})]).then(([k, t]) => { tiers = t; return new Set(k); }));
    // Which copy: the smallest traced one at least twice as high as the flag is drawn, else the full drawing (0).
    const tierFor = (key, px) => (tiers[key] || []).find((h) => h >= 2 * (px || 0)) || 0;
    const file = (key, h) => (h ? `/styles/flags/${h}/${key}.svg` : `/styles/flags/${key}.svg`);
    const px = (el) => { const r = el.getBoundingClientRect(); return r.height * (window.devicePixelRatio || 1); };
    const load = (key, size) => (!key ? index() : index().then((k) => {
        if (!k.has(key)) return null;
        const h = tierFor(key, size), id = `${h}/${key}`;
        return got[id] || (got[id] = fetch(file(key, h)).then((r) => (r.ok ? r.text() : null)).catch(() => null)
            .then((svg) => { if (!svg) return null; map = map || {}; map[id] = svg; return svg; }));
    }));
    // The copy loaded that suits size best: the one it asks for, else the fullest there is.
    const best = (key, size) => {
        if (!map) return null; const want = `${tierFor(key, size)}/${key}`;
        if (map[want]) return map[want];
        const have = Object.keys(map).filter((id) => id.endsWith(`/${key}`)).sort((a, b) => (+a.split('/')[0] || 1e9) - (+b.split('/')[0] || 1e9));
        return have.length ? map[have.at(-1)] : null;
    };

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
    // A flag already on the page, drawn larger than its copy shows: drawn anew from a fuller copy.
    function fit(span) {
        const key = span.dataset.key; if (!key || !span.isConnected) return Promise.resolve();
        const size = px(span.querySelector('svg') || span);
        return index().then(() => {
            const h = tierFor(key, size), now = +span.dataset.tier || 0;   // 0: the full drawing, already the fullest
            if (now === 0 || (h !== 0 && h <= now)) return;
            return load(key, size).then(() => { if (span.isConnected) span.replaceWith(element(key, span.querySelector('.emoji-t')?.textContent || '', size)); });
        });
    }
    window.pbFlags = { load, has: (cc) => !!(map && Object.keys(map).some((id) => id.endsWith(`/${cc}`))), element, fit, px };
})();
