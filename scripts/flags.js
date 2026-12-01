// /scripts/flags.js — flags in the theme's two colours (build/flags.mjs made them from flag-icons, MIT).
//
// Each flag's darkest colour is drawn in --flag-dark, its lightest in --flag-light, and the ones between
// as hatching. Which of the theme's text and background is darker plays --flag-dark: in a light theme the
// darkest flag colour is the text colour; in a dark theme the lightest is. Worked out again whenever the
// theme changes (its class, its inline palette, or its stylesheet arriving).
//
//   pbFlags.load('fr')        → Promise: that flag fetched (styles/flags/fr.svg, once; only flags a page shows)
//   pbFlags.load()            → Promise of the keys there are flags for (styles/flags/index.json)
//   pbFlags.has('fr')         → is that flag here (after its load)
//   pbFlags.element('fr', t)  → <span class="emoji emoji-flag"> with the flag, and t (the emoji) for copying
// Keys: a country's two letters (its flag emoji), or two letters, a dash and more (gb-eng, us-ca, ir-pahlavi: the
// black flag and the code in tag letters), so every flag copies as an emoji.
// Used by scripts/emoji.js (flag emoji anywhere) and tools/emojiviewer.html.
(() => {
    if (window.pbFlags) return;
    const NS = 'http://www.w3.org/2000/svg', root = document.documentElement;
    let map = null, keys = null;
    const got = {};
    const index = () => keys || (keys = fetch('/styles/flags/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []).then((k) => new Set(k)));
    const load = (key) => (!key ? index() : index().then((k) => (!k.has(key) ? null : got[key] || (got[key] = fetch(`/styles/flags/${key}.svg`)
        .then((r) => (r.ok ? r.text() : null)).catch(() => null)
        .then((svg) => { if (!svg) return null; const first = !map; map = map || {}; map[key] = svg; if (first) ink(); return svg; })))));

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

    function element(cc, text) {
        const wrap = document.createElement('span');
        wrap.className = 'emoji emoji-flag';
        const outer = document.createElementNS(NS, 'svg');
        outer.setAttribute('aria-hidden', 'true'); outer.setAttribute('focusable', 'false');
        const flag = new DOMParser().parseFromString(map[cc], 'image/svg+xml').documentElement;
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
    window.pbFlags = { load, has: (cc) => !!(map && map[cc]), element, ink };
})();
