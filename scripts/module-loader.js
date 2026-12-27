// /scripts/module-loader.js
// This script loads HTML modules into placeholders and then loads the dependent scripts.

document.addEventListener('DOMContentLoaded', () => {
    console.log("Module Loader: DOMContentLoaded event fired. Starting module loading process.");

    // Hold back symbols that scripts insert as plain text until emoji.js (the
    // last script loaded below) can draw them as SVG — see .emoji-pending in
    // the stylesheet. emoji.js lifts the hold; the timer is a safety net in
    // case it never runs.
    document.documentElement.classList.add('emoji-pending');
    setTimeout(() => document.documentElement.classList.remove('emoji-pending'), 4000);
    // emoji.js starts now, on its own — not queued behind the modules and the
    // other scripts — so that hold lasts as short a time as possible. It
    // watches the DOM, so everything injected later is still converted.
    {
        const s = document.createElement('script');
        s.src = '/scripts/emoji.js';
        s.onerror = () => document.documentElement.classList.remove('emoji-pending');
        document.head.appendChild(s);
    }

    // A post's title in its .nav window, fitted again in the reader's own font (the build fitted it in the body font).
    if (document.querySelector('#nav-window li > h1')) {
        const s = document.createElement('script');
        s.src = '/scripts/nav-fit.js';
        document.head.appendChild(s);
    }

    // A post in a frame of scroll: the build drew one for the usual widths; this sees that it fits, and draws one if not.
    if (document.querySelector('.scroll-frame')) {
        const s = document.createElement('script');
        s.src = '/scripts/scroll-fit.js';
        document.head.appendChild(s);
    }

    // Defines which modules to load and where to put them.
    const modules = [
        { id: 'settings-module-placeholder', path: '/modules/settings-module.html' },
        { id: 'start-menu-module-placeholder', path: '/modules/start-menu-module.html' },
        { id: 'share-module-placeholder', path: '/modules/share-module.html' },
        { id: 'chirper-demo-placeholder', path: '/modules/blog/demos/replab.html' },
        { id: 'graflect-module-placeholder', path: '/modules/blog/demos/graflectsubstitution.html' },
        { id: 'slug-module-placeholder', path: '/modules/blog/demos/slug.html' },
        { id: 'romaji-module-placeholder', path: '/modules/blog/demos/romaji.html' },
        { id: 'filtertakeout-module-placeholder', path: '/modules/blog/demos/filtertakeout.html' },
        { id: 'scroll-draw-module-placeholder', path: '/modules/blog/demos/scroll-draw.html' }
    ];

    // Defines the scripts that depend on the modules being loaded first.
    const dependentScripts = [
        '/scripts/settings.js',
        '/scripts/start-menu.js',
        '/scripts/share.js'
    ];
    // Two more load only when wanted (see wanted() below): the e-ink ditherer, in e-ink or once the
    // mode is switched; the zmanim clock, where the tray shows it (wide screens) or once the clock
    // is asked for (its tray button, the C key, a #zman-clock-window link, the start menu).
    const DITHER = '/scripts/eink-dither.js';
    const CLOCK = '/scripts/zman-clock.js';
    // The theme's scrollbar for the page where a touch browser won't draw it (Android Chrome's grey overlay).
    const SCROLLBAR = '/scripts/scrollbar.js';
    const touch = window.matchMedia('(pointer: coarse)');

    /**
     * Fetches the HTML content for a single module and injects it into the DOM.
     * @param {string} id - The ID of the placeholder element.
     * @param {string} path - The path to the module's HTML file.
     * @returns {Promise<void>} A promise that resolves when the module is loaded.
     */
    const loadModule = async (id, path) => {
        const placeholder = document.getElementById(id);
        // (In Sofrut II a post's demo stays a placeholder, or it would be written into the post.)
        if (!placeholder || placeholder.closest('[contenteditable]')) {
            return;
        }
        try {
            const response = await fetch(path);
            if (!response.ok) {
                throw new Error(`Failed to fetch module: ${response.status} ${response.statusText}`);
            }
            const html = await response.text();
            placeholder.outerHTML = html;
        } catch (error) {
            console.error(`Module Loader: Error loading module for '${id}' from '${path}'.`);
            if (placeholder) {
                 placeholder.innerHTML = `<p style="color: red;">Error loading component.</p>`;
            }
            throw error;
        }
    };

    /**
     * UPDATED: Appends a script and returns a Promise that resolves when the script is loaded.
     * @param {string} src - The source path of the script.
     * @returns {Promise<void>}
     */
    const loadScript = (src) => {
        return new Promise((resolve, reject) => {
            console.log(`Module Loader: Appending script '${src}'.`);
            const script = document.createElement('script');
            script.src = src;
            script.defer = true;
            script.onload = () => {
                console.log(`Module Loader: Script '${src}' has loaded successfully.`);
                resolve();
            };
            script.onerror = () => {
                console.error(`Module Loader: Failed to load script '${src}'.`);
                reject(new Error(`Script load error for ${src}`));
            };
            document.body.appendChild(script);
        });
    };

    // Each script loads at most once, however many things ask for it.
    const loading = {};
    const once = (src) => (loading[src] ||= loadScript(src).catch((e) => { delete loading[src]; throw e; }));
    const wide = window.matchMedia('(min-width: 769px)'); // the tray is hidden at 768px and under
    const wanted = () => [
        ...(document.documentElement.classList.contains('eink-mode') ? [DITHER] : []),
        ...(wide.matches || location.hash === '#zman-clock-window' ? [CLOCK] : []),
        ...(touch.matches ? [SCROLLBAR] : []),
    ];
    // Asked for later: the ditherer when the mode changes (it then runs at once, as it would have
    // on the event); the clock when the screen widens, its tray button is pressed (the press is
    // made again once it has loaded, since the clock opens on it) or its window is opened.
    document.addEventListener('einkmodechange', () => { once(DITHER).catch(() => {}); });
    wide.addEventListener('change', () => { if (wide.matches) once(CLOCK).catch(() => {}); });
    document.addEventListener('click', (e) => {
        const btn = e.target.closest && e.target.closest('#tray-clock');
        if (!btn || loading[CLOCK]) return;
        once(CLOCK).then(() => btn.click(), () => {});
    }, true);
    const watchClockWindow = () => {
        const win = document.getElementById('zman-clock-window');
        if (!win || loading[CLOCK]) return;
        const mo = new MutationObserver(() => {
            if (getComputedStyle(win).display === 'none') return;
            mo.disconnect();
            once(CLOCK).catch(() => {});
        });
        mo.observe(win, { attributes: true, attributeFilter: ['style', 'class'] });
    };

    /**
     * Main function to load all modules and then all dependent scripts.
     */
    const initialize = async () => {
        console.log("Module Loader: Initializing modules...");
        const modulePromises = modules.map(module => loadModule(module.id, module.path));
        
        const results = await Promise.allSettled(modulePromises);
        
        results.forEach((result, index) => {
            if (result.status === 'rejected') {
                console.warn(`Module Loader: Module '${modules[index].path}' failed to load. This might be okay if the module isn't needed on this page.`);
            }
        });

        console.log("Module Loader: All modules settled. Waiting for dependent scripts to load...");
        watchClockWindow();
        
        // UPDATED: Wait for all dependent scripts to finish loading before proceeding.
        try {
            await Promise.all([...dependentScripts, ...wanted()].map(scriptSrc => once(scriptSrc)));
            console.log("Module Loader: All dependent scripts have loaded.");
        } catch (error) {
            console.error("Module Loader: A critical dependent script failed to load. Halting execution.", error);
            return; // Stop if a script fails
        }
        
        console.log("Module Loader: Firing 'modulesLoaded' event.");
        document.dispatchEvent(new CustomEvent('modulesLoaded'));
        console.log("Module Loader: 'modulesLoaded' event has been dispatched.");
    };

    // A post's reading log (build.mjs bakeRelated): ← and → step four at a time (two on a phone); at either end, its arrow goes.
    // (The related strip has no arrows: its row scrolls on its own.)
    const relatedLists = document.querySelectorAll('nav.related .related-list');
    if (relatedLists.length) {
        const ends = (list) => { const row = list.parentElement, x = Math.abs(list.scrollLeft), back = row.querySelector('[data-step="-1"]'), on = row.querySelector('[data-step="1"]'); if (back) back.disabled = x <= 1; if (on) on.disabled = x + list.clientWidth >= list.scrollWidth - 1; };   // (scrollLeft runs negative right to left)
        relatedLists.forEach((list) => {
            // The reading log opens on the entry being read, in the middle.
            const here = list.querySelector('.related-here');
            if (here) { const r = here.getBoundingClientRect(), l = list.getBoundingClientRect(); list.scrollLeft += (r.left + r.width / 2) - (l.left + l.width / 2); }
            ends(list); list.addEventListener('scroll', () => ends(list), { passive: true });
        });
        window.addEventListener('resize', () => relatedLists.forEach(ends));
        document.addEventListener('click', (e) => {
            const b = e.target.closest('nav.related .related-step'); if (!b) return;
            const list = b.parentElement.querySelector('.related-list');
            list.scrollBy({ left: list.clientWidth * +b.dataset.step * (document.documentElement.dir === 'rtl' ? -1 : 1), behavior: 'instant' });
        });
    }

    // Start the process.
    initialize();
});
