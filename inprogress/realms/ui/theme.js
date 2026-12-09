// The theme's two colours, read at draw time, and word of when they change.
//
// The map is drawn in --text-color on --win-bg-color only. Whatever changes the theme (the settings window in
// another tab, the eink switch, Funky's palette on :root's style, a theme stylesheet arriving late) ends in
// onThemeChange's callback, once the new theme's stylesheet has loaded (its colours exist only then).

const probe = document.createElement('canvas').getContext('2d');

/** a CSS colour → [r, g, b] (via the canvas, which normalises any CSS colour to #rrggbb or rgba()) */
export function rgbOf(css, fallback = [0, 0, 0]) {
    probe.fillStyle = '#010203';
    probe.fillStyle = css || '';
    const v = probe.fillStyle;
    if (v === '#010203' && css && css.trim() !== '#010203') return fallback;
    if (v[0] === '#') return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
    const m = v.match(/[\d.]+/g);
    return m ? m.slice(0, 3).map(Number) : fallback;
}

/** { ink, paper, inkRgb, paperRgb, key, font } — the theme as it is now */
export function themeColours() {
    const root = getComputedStyle(document.documentElement);
    const ink = root.getPropertyValue('--text-color').trim() || '#000000';
    const paper = (root.getPropertyValue('--win-bg-color').trim() || root.getPropertyValue('--bg-color').trim()) || '#ffffff';
    const inkRgb = rgbOf(ink, [0, 0, 0]);
    const paperRgb = rgbOf(paper, [255, 255, 255]);
    const font = getComputedStyle(document.body || document.documentElement).fontFamily || 'serif';
    return { ink: `rgb(${inkRgb.join(',')})`, paper: `rgb(${paperRgb.join(',')})`, inkRgb, paperRgb, font, key: inkRgb.join(',') + '|' + paperRgb.join(',') + '|' + font };
}

const THEME_KEY = 'pelmeniboiler-theme', MODE_KEY = 'pelmeniboiler-mode';

// Another tab's settings changed the theme: do here what theme-loader.js does at load (and settings.js's
// applyTheme does in its own page): the classes on <html> and <body>, and the theme's own stylesheet.
function mirrorStoredTheme() {
    let theme, mode;
    try { mode = localStorage.getItem(MODE_KEY) || 'lcd'; theme = localStorage.getItem(THEME_KEY); } catch (_) { return; }
    if (mode === 'eink') theme = theme === 'dark' ? 'dark' : 'light';
    else theme = theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    for (const el of [document.documentElement, document.body]) {
        if (!el) continue;
        el.classList.remove(...[...el.classList].filter((c) => c.endsWith('-mode')));
        el.classList.add(`${theme}-mode`, `${mode}-mode`);
    }
    const css = window.pbThemeCss && window.pbThemeCss[theme];
    if (css && !document.querySelector(`link[data-theme-css="${theme}"]`)) {
        const link = document.createElement('link');
        link.rel = 'stylesheet'; link.href = css; link.dataset.themeCss = theme;
        document.head.appendChild(link);
    }
    document.dispatchEvent(new CustomEvent('einkmodechange', { detail: { isEink: mode === 'eink' } }));
}

/** call `fn` whenever the theme may have changed, after any theme stylesheet still loading has loaded */
export function onThemeChange(fn) {
    let timer = 0;
    const settle = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const loading = [...document.querySelectorAll('link[rel="stylesheet"]')].filter((l) => !l.sheet);
            if (!loading.length) { fn(); return; }
            let left = loading.length;
            const one = () => { if (--left === 0) fn(); };
            for (const l of loading) { l.addEventListener('load', one, { once: true }); l.addEventListener('error', one, { once: true }); }
        }, 0);
    };
    const mo = new MutationObserver(settle);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
    if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    mo.observe(document.head, { childList: true });
    document.addEventListener('einkmodechange', settle);
    window.addEventListener('storage', (e) => { if (e.key === THEME_KEY || e.key === MODE_KEY) mirrorStoredTheme(); });
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', settle);
    document.fonts?.addEventListener?.('loadingdone', settle);
}
