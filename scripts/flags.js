// /scripts/flags.js — flags as SVG in the theme's two colours, for the flag tweaker (tools/flagtweak.html): Standard's
// drawings (pelmeniboiler/standard-flags, served from /styles/flags/ by the build). Flags in text are pictures made
// at build (build/flag-images.mjs, drawn by scripts/emoji.js), not these.
//
// Each flag's darkest colour is drawn in --flag-dark, its lightest in --flag-light, and the ones between as
// hatching. The stylesheet sets them (styles/pelmeni2025.css): the darker of the theme's text and window colours
// is --flag-dark.
//
//   pbFlags.load('fr')            → Promise: that flag's drawing (styles/flags/fr.svg), fetched once
//   pbFlags.load()                → Promise of the keys there are flags for (styles/flags/index.json)
//   pbFlags.has('fr')             → is that flag here (after a load)
//   pbFlags.element('fr', t)      → <span class="emoji emoji-flag"> with the flag, and t (the emoji) for copying
// Keys: a country's two letters (its flag emoji), or two letters, a dash and more (gb-eng, us-ca, ir-pahlavi: the
// black flag and the code in tag letters), so every flag copies as an emoji.
(() => {
    if (window.pbFlags) return;
    const NS = 'http://www.w3.org/2000/svg';
    let keys = null;
    const map = {};
    const index = () => keys || (keys = fetch('/styles/flags/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []).then((k) => new Set(k)));
    const load = (key) => (!key ? index() : index().then((k) => {
        if (!k.has(key)) return null;
        return map[key] || (map[key] = fetch(`/styles/flags/${key}.svg`).then((r) => (r.ok ? r.text() : null)).catch(() => null));
    }));
    const got = {};
    const remember = (key) => load(key).then((svg) => { if (svg) got[key] = svg; return svg; });

    function element(cc, text) {
        const wrap = document.createElement('span');
        wrap.className = 'emoji emoji-flag'; wrap.dataset.key = cc;
        const outer = document.createElementNS(NS, 'svg');
        outer.setAttribute('aria-hidden', 'true'); outer.setAttribute('focusable', 'false');
        const flag = new DOMParser().parseFromString(got[cc], 'image/svg+xml').documentElement;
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
    window.pbFlags = { load: (key) => (key ? remember(key) : index()), has: (cc) => !!got[cc], element };
})();
