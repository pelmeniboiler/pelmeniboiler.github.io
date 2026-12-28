/**
 * theme-loader.js (Robust Version)
 *
 * This script runs immediately to prevent a "flash of unstyled content" (FOUC).
 * It reads the user's saved theme and mode from localStorage and applies the corresponding
 * classes to both the <html> and <body> elements.
 *
 * This version is designed to be robust and will REMOVE any hardcoded theme/mode
 * classes from the <body> tag to ensure the user's settings are always respected.
 */
(function() {
    // Define the keys used for storing settings in localStorage.
    const THEME_KEY = 'pelmeniboiler-theme';
    const MODE_KEY = 'pelmeniboiler-mode';
    const DEV_TILES_KEY = 'pelmeniboiler-dev-tiles';

    // Progressive enhancement flag. The floating window manager only applies
    // under html.js; without JavaScript the hub renders as tiles instead.
    // html.dev-tiles previews that tiled layout with JS on, for testing; it is
    // switched from the hidden developer tab (triple-click the tray's settings
    // button) and isn't offered to visitors.
    document.documentElement.classList.add('js');
    try {
        if (localStorage.getItem(DEV_TILES_KEY) === '1') document.documentElement.classList.add('dev-tiles');
    } catch (_) { /* storage unavailable */ }

    // The frost theme was renamed kfor → moroz; migrate any saved selection.
    try {
        if (localStorage.getItem(THEME_KEY) === 'kfor') localStorage.setItem(THEME_KEY, 'moroz');
        if (localStorage.getItem('pelmeniboiler-last-color-theme') === 'kfor') localStorage.setItem('pelmeniboiler-last-color-theme', 'moroz');
    } catch (_) { /* storage unavailable */ }

    try {
        // Retrieve the saved theme and mode from localStorage.
        const savedTheme = localStorage.getItem(THEME_KEY);
        const savedMode = localStorage.getItem(MODE_KEY);

        // The mode: e-ink unless the reader has chosen colour (LCD) in settings.
        const mode = savedMode || 'eink';
        let theme;
        const osDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

        // Prevent color themes from being applied in e-ink mode.
        if (mode === 'eink') {
            // If mode is 'eink', the theme can only be 'light' or 'dark': the saved one, or the OS's if none is saved.
            theme = savedTheme ? (savedTheme === 'dark' ? 'dark' : 'light') : (osDark() ? 'dark' : 'light');
        } else {
            // If mode is 'lcd', use any saved theme, fall back to OS preference, then default to 'light'.
            theme = savedTheme || (osDark() ? 'dark' : 'light');
        }
        
        const docEl = document.documentElement;
        const correctThemeClass = `${theme}-mode`;
        const correctModeClass = `${mode}-mode`;

        // Apply correct classes to the <html> element immediately.
        docEl.classList.add(correctThemeClass, correctModeClass);

        // The active theme's own stylesheet. The build splits every theme but
        // light/dark out of the main sheet (build/css-split.mjs) and fills in
        // this table; unbuilt, it is empty and the main sheet has everything.
        // The build also calls pbThemeLink() right after the main stylesheet's
        // <link>, so the theme sheet lands after it and blocks first paint
        // exactly like the main one (no flash of the wrong colours).
        const THEME_CSS = /*THEME-CSS*/{};
        window.pbThemeCss = THEME_CSS;
        window.pbThemeLink = function () {
            if (THEME_CSS[theme]) document.write('<link rel="stylesheet" href="' + THEME_CSS[theme] + '" data-theme-css="' + theme + '">');
        };

        // E-ink mode: point each photo at its pre-dithered file as the parser
        // creates it, before the browser has fetched the colour one. (Without
        // this every photo was downloaded twice: colour first, then dithered
        // once eink-dither.js ran.) Same markers as eink-dither.js, so
        // switching back to colour restores everything.
        if (mode === 'eink') {
            const toEink = (img) => {
                if (!img.dataset || !img.dataset.einkSrc || img.classList.contains('dithered')) return;
                const pic = img.parentElement;
                if (pic && pic.tagName === 'PICTURE') pic.querySelectorAll('source').forEach((s) => { if (s.hasAttribute('srcset')) { s.dataset.srcset = s.getAttribute('srcset'); s.removeAttribute('srcset'); } });
                img.dataset.origSrc = img.getAttribute('src');
                img.src = img.dataset.einkSrc;
                img.classList.add('dithered');
            };
            const imgWatch = new MutationObserver((records) => {
                for (const r of records) for (const n of r.addedNodes) {
                    if (n.nodeType !== 1) continue;
                    if (n.tagName === 'IMG') toEink(n); else if (n.querySelectorAll) n.querySelectorAll('img[data-eink-src]').forEach(toEink);
                }
            });
            imgWatch.observe(docEl, { childList: true, subtree: true });
            document.addEventListener('DOMContentLoaded', () => imgWatch.disconnect());
        }

        // Point the PWA manifest at the current theme's variant so an install
        // picks up a matching icon + colours. (Installed apps keep the icon
        // they were installed with — the platform offers no way to change it
        // afterwards — so this decides the icon at install time.)
        const THEMED_MANIFESTS = ['light', 'dark', 'champagne', 'bubblegum', 'techelet', 'zelyonny', 'akai', 'rindswurst', 'tapuz'];
        // (A page that is its own app, like /ct125/, marks its manifest data-own.)
        const manifestLink = document.querySelector('link[rel="manifest"]:not([data-own])');
        if (manifestLink && THEMED_MANIFESTS.includes(theme)) {
            manifestLink.href = `/manifest-${theme}.json`;
        }

        /**
         * This function finds the <body> tag, removes any outdated theme or mode classes
         * that might be hardcoded in the HTML, and applies the correct ones from localStorage.
         */
        const fixBodyClasses = () => {
            if (!document.body) return; // Body element doesn't exist yet.

            // Find all classes on the body that end with '-mode'.
            const classesToRemove = [...document.body.classList].filter(c => c.endsWith('-mode'));
            
            // Remove any incorrect classes.
            if (classesToRemove.length > 0) {
                document.body.classList.remove(...classesToRemove);
            }

            // Add the correct, user-selected classes.
            document.body.classList.add(correctThemeClass, correctModeClass);
        };

        // A MutationObserver is the modern, efficient way to wait for the <body> to be added to the DOM.
        // It's faster and more reliable than using setInterval.
        const observer = new MutationObserver((mutations, obs) => {
            if (document.body) {
                fixBodyClasses();
                obs.disconnect(); // We've done our job, so we can stop observing.
            }
        });

        // Start observing the document for changes.
        observer.observe(document.documentElement, { childList: true, subtree: true });

    } catch (e) {
        console.error("Failed to apply initial theme from theme-loader.js", e);
    }

    // Window arrangement, before the windows are first drawn. The stylesheet keeps every
    // window invisible (html.js:not(.pb-arranged)) until this has run: the build calls it
    // from the last thing in <body>, once the windows are parsed and can be measured, so
    // they are drawn once, where they belong, and never jump. (It used to run after the
    // modules and translations had loaded, seconds later on a slow line, and push windows
    // that were already showing down out of each other's way.) Each open window starts at
    // its own CSS spot and, taken from the top down, moves down past the ones placed before it; a window that would
    // land off the screen starts closed. Then the visitor's saved positions and closed
    // windows for this page, if they were saved on a screen this size. start-menu.js calls
    // it again with late=true, for windows that arrive later (it places only new ones).
    // It waits for the web fonts if they are still loading (at most 3 s).
    // On a page that settings.js is about to translate into another language the windows
    // change size, so they wait for the translation (translationsReady), with a fallback.
    (function () {
        const docEl = document.documentElement;
        const LAYOUT_KEY = 'pelmeniboiler-layout:' + location.pathname;
        const willTranslate = () => {
            const meta = (n) => { const m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : null; };
            // A page built in its language stays in it; one without the settings window is never translated.
            if (meta('built-lang') || !document.getElementById('settings-main-window') && !document.getElementById('settings-module-placeholder')) return false;
            let lang = null;
            try { lang = new URLSearchParams(location.search).get('l') || localStorage.getItem('pelmeniboiler-lang'); } catch (_) { /* storage unavailable */ }
            lang = lang || (navigator.language || 'en').split('-')[0] || 'en';
            return lang !== (meta('baked-lang') || 'en');   // (unbaked pages are written in English)
        };
        const place = () => {
            if (!document.querySelector('.start-menu')) return;                         // not a desktop of windows
            if (window.innerWidth <= 768) return;                                       // phones: windows flow
            if (docEl.classList.contains('dev-tiles') && document.getElementById('desktop')) return; // CSS grid
            const vw = docEl.clientWidth, vh = docEl.clientHeight;
            const shown = (w) => getComputedStyle(w).display !== 'none';
            const wins = [].filter.call(document.querySelectorAll('.window'), (w) => !w.closest('.ledger-modal-overlay, .modal-overlay, dialog'));
            // Top to bottom: a window higher up keeps its spot and the ones below it move down, never the other way.
            const fresh = wins.filter((w) => !w.dataset.pbPlaced && !w.classList.contains('init-closed') && shown(w))
                .map((w) => [w, w.getBoundingClientRect().top]).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
            if (!fresh.length) return;
            const box = (l, t, w, h) => ({ left: l, top: t, right: l + w, bottom: t + h });
            const placed = wins.filter((w) => w.dataset.pbPlaced && shown(w)).map((w) => { const r = w.getBoundingClientRect(); return box(r.left, r.top, r.width, r.height); });
            fresh.forEach((win) => {
                win.dataset.pbPlaced = '1';
                const r = win.getBoundingClientRect();
                let top = r.top;
                for (let hit = true; hit;) {
                    hit = false;
                    for (const p of placed) {
                        if (!(r.right < p.left || r.left > p.right || top + r.height < p.top || top > p.bottom)) { top = p.bottom + 15; hit = true; break; }
                    }
                }
                if (top + 50 > window.innerHeight || r.left + 50 > window.innerWidth) { win.style.display = 'none'; return; }
                win.style.left = r.left + 'px';
                win.style.top = top + 'px';
                placed.push(box(r.left, top, r.width, r.height));
            });
            // The saved layout (start-menu.js saves it; settings' reset clears it).
            let saved = {};
            try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)) || {}; } catch (_) { /* none */ }
            const pos = saved.pos || {}, closed = saved.closed || [], view = saved.view;
            // Positions are only worth restoring on a screen like the one they were arranged on:
            // moved on a wide screen, they would hang off a narrower one. A layout saved before
            // the size was kept counts if it all fits. Closed windows stay closed either way.
            const fits = view ? Math.abs(view[0] - vw) <= 40 && Math.abs(view[1] - vh) <= 120
                : fresh.every((w) => !pos[w.id] || pos[w.id][0] + w.offsetWidth <= vw);
            fresh.forEach((w) => {
                if (!w.id) return;
                if (closed.indexOf(w.id) >= 0) { w.style.display = 'none'; return; }
                const p = fits && pos[w.id];
                if (!p) return;
                // Keep at least 80px of the window and its whole title bar on screen (as start-menu.js's clampPosition).
                const bar = w.querySelector('.title-bar');
                w.style.left = Math.round(Math.min(Math.max(p[0], 80 - w.offsetWidth), vw - 80)) + 'px';
                w.style.top = Math.round(Math.min(Math.max(p[1], 0), vh - ((bar && bar.offsetHeight) || 32))) + 'px';
            });
        };
        let waiting = false, fontsWaited = false, fontsPending = false;
        window.pbArrange = function (late) {
            if (fontsPending) return;              // the wait for the fonts below arranges everything
            if (!late && willTranslate()) {
                if (!waiting) { waiting = true; setTimeout(() => window.pbArrange(true), 8000); } // in case the translation never comes
                return;
            }
            // The windows are measured in the fonts they will be drawn in: if those are still on their
            // way (a cold cache, a slow line), wait for them, at most 3 s. (Measuring forces the layout,
            // which is what asks for them: until then the font set can read as loaded.)
            if (!fontsWaited && document.fonts) {
                fontsWaited = true;
                void docEl.offsetHeight;
                if (document.fonts.status === 'loading') {
                    fontsPending = true;
                    const go = () => { if (fontsPending) { fontsPending = false; window.pbArrange(true); } };
                    document.fonts.ready.then(go, go);
                    setTimeout(go, 3000);
                    return;
                }
            }
            try { place(); } catch (e) { console.error('Window arrangement failed', e); }
            docEl.classList.add('pb-arranged');
            document.dispatchEvent(new CustomEvent('pbarranged'));   // (start-menu.js reads off the closed windows)
        };
        // The tray waits for start-menu.js to fill it (pb-tray-ready); if that never comes, show it anyway.
        setTimeout(() => docEl.classList.add('pb-tray-ready'), 10000);
        // The translated page is ready (settings.js), whether or not this page has start-menu.js.
        document.addEventListener('translationsReady', () => window.pbArrange(true));
        // The build calls it at the end of <body>; this is for a page it hasn't seen.
        document.addEventListener('DOMContentLoaded', () => { if (!docEl.classList.contains('pb-arranged')) window.pbArrange(); });
    })();

    // Register the service worker (PWA: installable + offline reading). This
    // script is on every page, so registration is site-wide. Deferred to the
    // load event so it never competes with rendering the page.
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            // updateViaCache:'none' — never serve /sw.js itself from the HTTP
            // cache (GitHub Pages sets max-age=600 on it), so a new worker
            // version is picked up on the very next visit instead of up to 10
            // minutes later. Paired with the no-store navigation fetch in sw.js,
            // this makes stale pages after a deploy essentially impossible.
            navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
                .catch(() => { /* offline support is optional */ });
        });
    }

    // Settings are the site's, not the page's. localStorage is shared by every page, but a page
    // that is already open doesn't read it again: another tab, or a page the browser brings back
    // from its back-forward cache on Back, kept the theme it was loaded with. So when a setting
    // changes elsewhere, or such a page is shown again, it takes them up: through settings.js
    // where the page has it (pbSyncSettings), and where it doesn't, by loading the page again if
    // its theme or mode is out of date.
    {
        const SYNCED = [THEME_KEY, MODE_KEY, 'pelmeniboiler-lang', 'pelmeniboiler-gallery'];
        let pending = 0;
        const sync = () => {
            clearTimeout(pending);
            // One change can write several keys (e-ink: the theme, then the mode); act once, on the last.
            pending = setTimeout(() => {
                if (typeof window.pbSyncSettings === 'function') { window.pbSyncSettings(); return; }
                let mode, saved;
                try { mode = localStorage.getItem(MODE_KEY) || 'eink'; saved = localStorage.getItem(THEME_KEY); } catch (_) { return; }
                const want = mode === 'eink' && saved ? (saved === 'dark' ? 'dark' : 'light') : saved;
                const cl = document.documentElement.classList;
                if (!cl.contains(`${mode}-mode`) || (want && !cl.contains(`${want}-mode`))) location.reload();
            }, 50);
        };
        window.addEventListener('storage', (e) => { if (e.key === null || SYNCED.includes(e.key)) sync(); });
        window.addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
    }

    // The site's own tooltips in place of the system's (see tooltip.js). Started
    // here, on its own, because this script is the one every page has.
    {
        const s = document.createElement('script');
        s.src = '/scripts/tooltip.js';
        (document.head || document.documentElement).appendChild(s);
    }

    // The theme's own dialogs, select menus, file buttons and calendar in place of the
    // browser's (see native.js): the same reason, the same place.
    {
        const s = document.createElement('script');
        s.src = '/scripts/native.js';
        (document.head || document.documentElement).appendChild(s);
    }

    // The Liquid Glass theme's real refraction needs an SVG displacement filter
    // present in the document (CSS `backdrop-filter: url(#…)` references it). Inject
    // it once, hidden, on every page. Inert unless the theme references it.
    document.addEventListener('DOMContentLoaded', () => {
        if (document.getElementById('pb-glass-defs')) return;
        const holder = document.createElement('div');
        holder.id = 'pb-glass-defs';
        holder.setAttribute('aria-hidden', 'true');
        holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
        holder.innerHTML =
            '<svg><filter id="pb-liquid-glass" x="-25%" y="-25%" width="150%" height="150%">'
            + '<feTurbulence type="fractalNoise" baseFrequency="0.009 0.013" numOctaves="2" seed="42" result="n"/>'
            + '<feGaussianBlur in="n" stdDeviation="1.1" result="b"/>'
            + '<feDisplacementMap in="SourceGraphic" in2="b" scale="60" xChannelSelector="R" yChannelSelector="G"/>'
            + '</filter></svg>';
        document.body.appendChild(holder);
    });
})();
