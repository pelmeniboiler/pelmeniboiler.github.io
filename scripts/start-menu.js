// start-menu.js
// This script also has its DOMContentLoaded wrapper removed.
// It will now correctly listen for the 'translationsReady' event dispatched by settings.js.

function setupStartMenu() {
    // --- Basic setup ---
    const startMenu = document.querySelector('.start-menu');
    if (!startMenu) {
        return;
    }

    const startButton = startMenu.querySelector('.start-button');
    // Windows, not the dialogs some tools draw as little windows inside an overlay (the dictionary
    // manager, editor and confirmations in the Graflect tools): those open and close with their tool.
    const windows = [...document.querySelectorAll('.window')].filter((w) => !w.closest('.ledger-modal-overlay, .modal-overlay, dialog'));
    const windowList = startMenu.querySelector('.window-list');
    let closedWindows = [];

    // **UPDATED:** Initialize highestZIndex from the CSS variable to ensure consistency.
    // We use a default of 10 just in case the variable isn't found.
    let highestZIndex = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--z-window-active')) || 10;

    const isMobile = () => window.innerWidth <= 768;
    // Tiled desktop (developer preview of the no-JS layout): CSS grid owns
    // layout, so no placement or dragging.
    const isTiled = () => document.documentElement.classList.contains('dev-tiles') && !!document.getElementById('desktop');

    // --- Tray (wide screens) ---
    // Windows that STARTED open dock to the tray as icons when closed;
    // init-closed windows (settings etc.) keep using the start-menu list.
    // Initial state is recorded up-front because openWindow strips init-closed.
    const trayIconsEl = document.getElementById('tray-icons');
    const trayClockEl = document.getElementById('tray-clock');
    windows.forEach((win) => {
        if (!('startedOpen' in win.dataset)) {
            win.dataset.startedOpen = win.classList.contains('init-closed') ? '0' : '1';
        }
    });
    let lastTranslations = null, lastLang = null;

    // Icons inside windows that start closed are parked by the build: their
    // <use> has data-href instead of href, so their sprite file is not fetched
    // on arrival (build/emoji.mjs splitSprites). Wake them when the window is
    // first shown, however it gets shown. (Title bars are never parked — the
    // tray and start menu copy those.)
    const wakeEmoji = (root) => root.querySelectorAll('use[data-href]').forEach((u) => { u.setAttribute('href', u.getAttribute('data-href')); u.removeAttribute('data-href'); });
    windows.forEach((win) => {
        if (!win.querySelector('use[data-href]')) return;
        const seen = new MutationObserver(() => { if (getComputedStyle(win).display !== 'none') { wakeEmoji(win); seen.disconnect(); } });
        seen.observe(win, { attributes: true, attributeFilter: ['style', 'class'] });
    });

    function windowIcon(win) {
        const titleEl = win.querySelector('.title-bar .title');
        // Returns HTML. Reuse the title's already-drawn SVG emoji where there is
        // one: re-inserting the bare character would paint it as text for a
        // moment (and make the browser fetch an emoji font to do it).
        const symEl = titleEl?.querySelector('.symbol');
        if (symEl?.textContent?.trim()) return symEl.innerHTML;
        const first = titleEl?.firstChild;
        if (first?.nodeType === Node.ELEMENT_NODE && first.classList.contains('emoji')) return first.outerHTML;
        const text = titleEl?.textContent?.trim() || '❒';
        return [...text][0];
    }

    function renderTray(trayWindows, translations, lang) {
        if (!trayIconsEl) return;
        trayIconsEl.innerHTML = '';
        trayWindows.forEach((win) => {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.className = 'tray-icon';
            btn.innerHTML = `<span class="symbol">${windowIcon(win)}</span>`;
            if (window.pbEmoji) window.pbEmoji.convert(btn); // SVG before any layout: no emoji font fetched
            btn.title = win.querySelector('.title-bar .title')?.textContent?.trim() || 'window';
            btn.addEventListener('click', () => openWindow(win, translations, lang));
            li.appendChild(btn);
            trayIconsEl.appendChild(li);
        });
    }

    // Tray clock: Hebrew-calendar date by default, Japanese era on ja pages.
    // When zman-clock.js is loaded it provides a sunset-adjusted Hebrew date
    // (the Torah day begins at sunset) — prefer it over the midnight-flipping
    // Intl default.
    function updateTrayClock() {
        if (!trayClockEl) return;
        const now = new Date();
        const lang = document.documentElement.lang || 'en';
        let dateText;
        try {
            if (lang === 'ja') {
                dateText = new Intl.DateTimeFormat('ja-u-ca-japanese', { era: 'short', year: 'numeric', month: 'long', day: 'numeric' }).format(now);
            } else if (typeof window.zmanHebrewDate === 'function') {
                dateText = window.zmanHebrewDate(now).replace(/^[^,]+,\s*/, ''); // drop weekday for the tray
            } else {
                return;
            }
        } catch (_) {
            return;
        }
        // Hebrew time of day (hour-letter + chalakim, from zman-clock.js) — never the civil clock or the
        // browser's calendar: until zman-clock.js has loaded, the clock waits (it isn't shown on a phone).
        const time = typeof window.zmanTime === 'function' && window.zmanTime();
        if (!time || typeof window.zmanHebrewDate !== 'function' && lang !== 'ja') return;
        trayClockEl.textContent = `${dateText} · ${time}`;
    }
    updateTrayClock();
    setInterval(updateTrayClock, 30000);
    document.addEventListener('translationsReady', updateTrayClock);
    document.addEventListener('zmanclockready', updateTrayClock);

    // Pinned tray settings button (the tray is the launcher on wide screens).
    // A triple-click also reveals the hidden developer tab.
    document.getElementById('tray-settings')?.addEventListener('click', (e) => {
        const settingsWin = document.getElementById('settings-main-window');
        if (settingsWin) openWindow(settingsWin, lastTranslations, lastLang);
        if (e.detail === 3) document.dispatchEvent(new CustomEvent('pelmeniboiler:devtab'));
    });

    let trayResizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(trayResizeTimer);
        trayResizeTimer = setTimeout(() => {
            updateWindowList(lastTranslations, lastLang);
            // Pull any window the resize left off-screen back into view.
            if (!isMobile() && !isTiled()) {
                windows.forEach((w) => {
                    if (!w.style.left || getComputedStyle(w).display === 'none') return;
                    const p = clampPosition(w, parseFloat(w.style.left), parseFloat(w.style.top));
                    w.style.left = `${p.x}px`; w.style.top = `${p.y}px`;
                });
            }
        }, 200);
    });

    // --- Function Definitions ---

    function updateWindowList(translations, lang) {
        if (!windowList) return;
        lastTranslations = translations; lastLang = lang;
        windowList.innerHTML = '';

        // On wide screens the tray IS the launcher: every closed window docks
        // there as an icon — except settings and the zmanim clock, which have
        // pinned tray buttons of their own. The start-menu list serves mobile.
        const PINNED = ['settings-main-window', 'zman-clock-window', 'keys-window'];
        const toTray = closedWindows.filter((w) => !isMobile() && !PINNED.includes(w.id));
        // A phone has no keyboard to look up (Version 8): system.keys stays out of its launcher.
        const toList = closedWindows.filter((w) => !toTray.includes(w) && !(isMobile() && w.id === 'keys-window'));
        renderTray(toTray, translations, lang);

        toList.forEach((closedItemWindow) => {
            const listItem = document.createElement('li');
            listItem.setAttribute('tabindex', '0');
            listItem.setAttribute('role', 'button');
            const titleElement = closedItemWindow.querySelector('.title');

            const titleKey = titleElement ? titleElement.getAttribute('data-key') : null;
            const titleText = (titleKey && translations && translations[lang] && translations[lang][titleKey]) ?
                translations[lang][titleKey] :
                (titleElement ? titleElement.textContent.trim() : 'Untitled Window');

            // Same reuse as the tray: when the title bar already shows this
            // exact text with its emoji drawn as SVG, copy that markup.
            const plain = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent.trim(); };
            const drawn = titleElement && titleElement.querySelector('.emoji') && plain(titleText) === titleElement.textContent.trim();
            listItem.innerHTML = drawn ? titleElement.innerHTML : titleText;

            const openHandler = (e) => {
                e.preventDefault();
                openWindow(closedItemWindow, translations, lang);
                if (isMobile() && startMenu.classList.contains('open')) {
                    startMenu.classList.remove('open');
                }
                // On a phone the windows are one column: show the one just opened, wherever it fell (no smooth scroll).
                if (isMobile()) closedItemWindow.scrollIntoView({ block: 'start' });
            };

            listItem.addEventListener('click', openHandler);
            listItem.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    openHandler(e);
                }
            });

            windowList.appendChild(listItem);
        });
    }

    function openWindow(windowToOpen, translations, lang) {
        // On mobile, the nav window is handled separately. Clicking it in the start menu should expand it.
        if (isMobile() && windowToOpen.id === 'nav-window') {
            if (!windowToOpen.classList.contains('expanded')) {
                windowToOpen.classList.add('expanded');
                document.body.classList.add('body-no-scroll');
            }
            return;
        }

        windowToOpen.style.display = 'flex';
        windowToOpen.classList.remove('init-closed');

        if (!isMobile()) {
            highestZIndex++;
            windowToOpen.style.zIndex = highestZIndex;
        }

        closedWindows = closedWindows.filter((win) => win !== windowToOpen);
        updateWindowList(translations, lang);
        saveLayout();
        markActive(windowToOpen);
    }

    function closeWindow(windowToClose, translations, lang) {
        // On mobile, the nav window is only collapsed, not truly "closed".
        if (isMobile() && windowToClose.id === 'nav-window') {
            windowToClose.classList.remove('expanded');
            document.body.classList.remove('body-no-scroll');
            // IMPORTANT: Do not add it to the closedWindows array.
            return;
        }

        windowToClose.style.display = 'none';
        if (!closedWindows.includes(windowToClose)) {
            closedWindows.push(windowToClose);
        }
        updateWindowList(translations, lang);
        saveLayout();
        markActive();
    }

    /**
     * UPDATED: Handles the special behavior of the navigation window on mobile devices.
     * It now uses a single event handler on the window itself.
     */
    function setupMobileNav() {
        if (!isMobile()) return;

        const navWindow = document.getElementById('nav-window');
        if (!navWindow) return;

        // Use a data attribute to prevent attaching listeners multiple times.
        if (navWindow.dataset.mobileNavSetup) return;
        navWindow.dataset.mobileNavSetup = 'true';

        const closeBtn = navWindow.querySelector('.close-btn');

        // This class triggers the CSS to turn it into a button.
        navWindow.classList.add('nav-pendant');
        navWindow.style.display = 'flex'; // Ensure it's visible

        // Add a single click handler to the nav window.
        const navClickHandler = (event) => {
            // If the click is on the close button, collapse the menu.
            if (closeBtn && closeBtn.contains(event.target)) {
                event.stopPropagation();
                navWindow.classList.remove('expanded');
                document.body.classList.remove('body-no-scroll');
                return;
            }

            // If the menu is NOT expanded, any other click should expand it.
            if (!navWindow.classList.contains('expanded')) {
                event.stopPropagation();
                navWindow.classList.add('expanded');
                document.body.classList.add('body-no-scroll');
            }
        };

        navWindow.addEventListener('click', navClickHandler);
    }

    function setupWindowInteractions(translations, lang) {
        windows.forEach((window) => {
            // Mobile nav window has its own logic, so we skip it here.
            if (isMobile() && window.id === 'nav-window') {
                return;
            }

            const titleBar = window.querySelector('.title-bar');
            const closeBtn = window.querySelector('.close-btn');

            if (closeBtn) {
                const newBtn = closeBtn.cloneNode(true);
                closeBtn.parentNode.replaceChild(newBtn, closeBtn);
                newBtn.addEventListener('click', () => closeWindow(window, translations, lang));
            }

            // Dragged by its bar where windows float: the bar shows the open hand, the closed one while held.
            window.classList.toggle('draggable', !isMobile() && !isTiled() && !!titleBar);
            if (!isMobile() && !isTiled() && titleBar) {
                // Pointer events: mouse, pen and touch (large tablets) alike.
                // Handlers are assigned as properties so re-initialising is idempotent.
                titleBar.style.touchAction = 'none';
                titleBar.onpointerdown = (e) => {
                    if (e.button !== 0 || e.target.closest('button, a, input, select, .rss-dropdown-container')) return;
                    e.preventDefault();
                    raise(window);
                    const rect = window.getBoundingClientRect();
                    const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
                    try { titleBar.setPointerCapture(e.pointerId); } catch (_) { /* synthetic event */ }
                    window.classList.add('dragging');
                    titleBar.onpointermove = (ev) => {
                        const p = clampPosition(window, ev.clientX - offX, ev.clientY - offY);
                        window.style.left = `${p.x}px`;
                        window.style.top = `${p.y}px`;
                    };
                    titleBar.onpointerup = titleBar.onpointercancel = () => {
                        titleBar.onpointermove = titleBar.onpointerup = titleBar.onpointercancel = null;
                        window.classList.remove('dragging');
                        saveLayout();
                    };
                };
            }

            // Any click or focus inside a window brings it to the front, and keyboard control comes with it
            // (Wendy): the window drawn in front is always the one W, Esc and the arrows act on. Dragging by the
            // title bar stops the click from moving focus itself, so it is moved here; a click on something that
            // takes focus (a field, a link) still gets it, as that happens after this.
            window.addEventListener('pointerdown', () => {
                raise(window);
                if (!window.contains(document.activeElement)) focusTarget(window).focus({ preventScroll: true });
            }, true);
            window.addEventListener('focusin', () => raise(window));
        });
    }

    // --- Window manager helpers -------------------------------------------

    /** What takes a window's keyboard focus: its title bar, or the window itself. */
    function focusTarget(w) {
        const bar = w.querySelector(':scope > .title-bar');
        if (bar && bar.tabIndex === 0) return bar;
        if (!w.hasAttribute('tabindex')) w.tabIndex = -1;
        return w;
    }

    function raise(win) {
        markActive(win);
        if (isMobile() || isTiled()) return;
        if (String(win.style.zIndex) === String(highestZIndex)) return;
        highestZIndex++;
        win.style.zIndex = highestZIndex;
        markActive(win);
    }

    // Version 8 (Wendy): the window in front has its title bar filled and the deeper shadow (.win-active,
    // styles/pelmeni2025.css): the open window with the highest z-index, or, on a phone or the tiled
    // desktop, where nothing is in front of anything, the one last used.
    let lastUsed = null;
    function markActive(win) {
        if (win) lastUsed = win;
        const open = [...windows].filter((w) => getComputedStyle(w).display !== 'none');
        const front = (isMobile() || isTiled())
            ? (open.includes(lastUsed) ? lastUsed : open[0])
            : open.reduce((a, w) => (!a || (parseInt(w.style.zIndex) || 0) > (parseInt(a.style.zIndex) || 0) ? w : a), null);
        windows.forEach((w) => w.classList.toggle('win-active', w === front));
    }

    /** Keep at least 80px of a window and its whole title bar on screen. */
    function clampPosition(win, x, y) {
        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;
        const w = win.offsetWidth;
        const barH = win.querySelector('.title-bar')?.offsetHeight || 32;
        return {
            x: Math.round(Math.min(Math.max(x, 80 - w), vw - 80)),
            y: Math.round(Math.min(Math.max(y, 0), vh - barH)),
        };
    }

    // Positions and closed windows persist per page (localStorage; the reset
    // button in settings clears every pelmeniboiler-* key). theme-loader.js
    // restores them, before the windows are first drawn.
    const LAYOUT_KEY = `pelmeniboiler-layout:${location.pathname}`;
    function saveLayout() {
        if (isMobile() || isTiled()) return;
        const pos = {};
        windows.forEach((w) => {
            if (w.id && w.style.left && w.style.top && getComputedStyle(w).display !== 'none') {
                pos[w.id] = [parseFloat(w.style.left), parseFloat(w.style.top)];
            }
        });
        const closed = closedWindows.filter((w) => w.id && w.dataset.startedOpen === '1').map((w) => w.id);
        const view = [document.documentElement.clientWidth, document.documentElement.clientHeight];
        try { localStorage.setItem(LAYOUT_KEY, JSON.stringify({ pos, closed, view })); } catch (_) { /* storage unavailable */ }
    }
    /** Accessible names and roles; decorative icon glyphs hidden from screen readers. */
    function labelWindows() {
        windows.forEach((w, i) => {
            const title = w.querySelector('.title-bar .title');
            if (title) {
                if (!title.id) title.id = `${w.id || `window-${i}`}-title`;
                // Keep a role the build gave it (the content window is "main"), and
                // never paint over a real <main>/<nav> element's own role.
                if (!w.hasAttribute('role') && /^(DIV|SECTION)$/.test(w.tagName)) w.setAttribute('role', 'region');
                w.setAttribute('aria-labelledby', title.id);
            }
            const close = w.querySelector('.close-btn');
            if (close && !close.hasAttribute('aria-label')) close.setAttribute('aria-label', 'Close');
            // The title bar is the window's keyboard handle: Tab or W lands on
            // it, arrows move the window, Esc closes it (see the keyboard
            // section below).
            const bar = w.querySelector(':scope > .title-bar');
            if (bar && !(isMobile() && w.id === 'nav-window')) {
                bar.tabIndex = 0;
                bar.setAttribute('role', 'toolbar');
                if (title) bar.setAttribute('aria-labelledby', title.id);
            }
        });
        document.querySelectorAll('.title .symbol, .filter-btn .symbol, .app-list .symbol, .app-folder summary .symbol, #tile-bar .symbol')
            .forEach((sym) => sym.setAttribute('aria-hidden', 'true'));
    }

    function setupMobileMenu() {
        if (isMobile()) {
            startButton.addEventListener('click', () => {
                startMenu.classList.toggle('open');
            });
            setupLauncherAway();
        }
    }

    // Phones, in a blog post (Wendy): the launcher goes while the reader scrolls down and is back as soon as
    // they scroll up, or reach the top or the end. No motion: it is there or it isn't (html.launcher-away).
    function setupLauncherAway() {
        if (!/^\/blog\/[^/]+\/[^/]+\/?/.test(location.pathname)) return;
        const root = document.documentElement;
        let last = window.scrollY;
        window.addEventListener('scroll', () => {
            const y = window.scrollY, end = y + window.innerHeight >= root.scrollHeight - 4;
            if (y <= 0 || end || y < last - 6) root.classList.remove('launcher-away');
            else if (y > last + 6 && !startMenu.classList.contains('open')) root.classList.add('launcher-away');
            else return;   // too small a move to count: keep the last direction
            last = y;
        }, { passive: true });
    }

    function initialize(translations, lang) {
        // The windows were arranged before they were first drawn (pbArrange, in
        // theme-loader.js), or were waiting for this page's translation: arrange
        // whatever is still unplaced now, then read off which windows are closed.
        const readClosed = () => windows.forEach(win => {
            const isExplicitlyClosed = win.classList.contains('init-closed');
            const isVisuallyHidden = getComputedStyle(win).display === 'none';
            if ((isExplicitlyClosed || isVisuallyHidden) && !closedWindows.includes(win)) {
                closedWindows.push(win);
            }
        });
        if (window.pbArrange) window.pbArrange(true);
        else document.documentElement.classList.add('pb-arranged');
        readClosed();
        // Still waiting for the fonts: the tray is complete (and drawn) once the windows are arranged.
        const arranged = document.documentElement.classList.contains('pb-arranged');
        if (!arranged) {
            document.addEventListener('pbarranged', () => {
                readClosed();
                updateWindowList(lastTranslations, lastLang);
                trayReady();
            }, { once: true });
        }

        labelWindows();
        setupWindowInteractions(translations, lang);
        setupMobileMenu();
        setupMobileNav();
        updateWindowList(translations, lang);
        // Every script has loaded by now (zman-clock.js's date and time too): the
        // tray is complete, so it can be drawn (see .pb-tray-ready).
        updateTrayClock();
        markActive();
        if (arranged) trayReady();
    }
    // The tray is drawn once its clock's font is here (FrankRuhlTray, its few Hebrew letters: build/font-slices.py),
    // not in a stand-in for a moment; at most 3 s, as the windows wait for theirs (theme-loader.js).
    function trayReady() {
        const done = () => document.documentElement.classList.add('pb-tray-ready');
        const clock = document.getElementById('tray-clock');
        if (!clock || !document.fonts || !document.fonts.load) { done(); return; }
        // Only the first family: load() fetches every face in the list that covers the text, wanted or not.
        const cs = getComputedStyle(clock), first = cs.fontFamily.split(',')[0].trim();
        Promise.race([document.fonts.load(`${cs.fontSize} ${first}`, clock.textContent || 'א'), new Promise((r) => setTimeout(r, 3000))]).then(done, done);
    }

    // --- Keyboard ----------------------------------------------------------
    // Everything the pointer can do to a window, from the keys. The list in
    // #keys-window (modules/start-menu-module.html) is the reference; keep the
    // two in step.
    //   arrows          move the window whose title bar has focus (Shift: farther)
    //   Esc             close the window that has focus
    //   W / Shift+W     next / previous window (focus lands on its title bar)
    //   ? / S C E T L H ...these and W are single-letter shortcuts: never while
    //                   typing, and the checkbox switches them off (WCAG 2.1.4).
    //                   Tab still reaches every title bar without them.
    const KEYS_KEY = 'pelmeniboiler-keys';
    const lettersOn = () => { try { return localStorage.getItem(KEYS_KEY) !== '0'; } catch (_) { return true; } };
    const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const isOpen = (w) => getComputedStyle(w).display !== 'none';
    const focusWindow = (w) => {
        raise(w);
        focusTarget(w).focus();
    };
    const openAndFocus = (w) => { if (!w) return; openWindow(w, lastTranslations, lastLang); focusWindow(w); };
    // The window the keys act on: the one holding focus, or, when nothing has it (a click on a window's text
    // leaves focus nowhere), the window in front, so clicking a window and pressing W gives keys the same
    // window (Wendy).
    const nothingFocused = () => { const a = document.activeElement; return !a || a === document.body || a === document.documentElement; };
    const currentWindow = () => (document.activeElement && document.activeElement.closest('.window'))
        || (nothingFocused() ? document.querySelector('.window.win-active') : null);
    // Does anything in this window scroll? Then the arrows scroll it, as they would anywhere else.
    const scrolls = (w) => [w, ...w.querySelectorAll(':scope > *, :scope > * > *')].some((el) => {
        const cs = getComputedStyle(el);
        return (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(cs.overflowY))
            || (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(cs.overflowX));
    });
    // A link to a window (href="#zman-clock-window") opens it in place; so does
    // arriving with that hash. The clock opens through its tray button, as C does.
    const openById = (id) => {
        const w = id && document.getElementById(id);
        if (!w || !w.classList.contains('window')) return false;
        if (id === 'zman-clock-window' && trayClockEl) { trayClockEl.click(); focusWindow(w); } else openAndFocus(w);
        return true;
    };
    document.addEventListener('click', (e) => {
        const a = e.target.closest && e.target.closest('a[href^="#"]');
        if (a && openById(decodeURIComponent(a.getAttribute('href').slice(1)))) e.preventDefault();
    });
    // Addresses for windows and settings pages (Wendy): /#about, /#settings/information… and the same without the #
    // (/settings/information), whose page the build writes to send the reader here (build/build.mjs, ROUTES).
    // Keep the names in step with ROUTES there. /#logo opens user.about, which holds the logo since Version 8.
    const ROUTE_WINDOWS = { about: 'about-window', blog: 'blog-window', library: 'app-library', music: 'music-window', logo: 'about-window',
        keys: 'keys-window', zmanim: 'zman-clock-window', search: 'blog-window', settings: 'settings-main-window' };
    const SETTINGS_TABS = { language: 'language', appearance: 'theme', information: 'info' };
    const showSettingsTab = (target) => {
        const tab = document.querySelector(`.settings-nav li[data-target="${target}"]`), page = document.getElementById(`settings-page-${target}`);
        if (!tab || !page) return;
        document.querySelectorAll('.settings-page.active, .settings-nav li.active').forEach((el) => el.classList.remove('active'));
        document.querySelectorAll('.settings-nav li').forEach((li) => li.setAttribute('aria-selected', String(li === tab)));
        tab.classList.add('active'); page.classList.add('active');
    };
    const route = (hash) => {
        const [name, sub] = hash.replace(/^\/+|\/+$/g, '').toLowerCase().split('/');
        if (!ROUTE_WINDOWS[name]) return openById(hash);   // a window's own id, as before
        if (!openById(ROUTE_WINDOWS[name])) return false;
        if (name === 'settings' && SETTINGS_TABS[sub]) showSettingsTab(SETTINGS_TABS[sub]);
        if (name === 'search') {
            const go = () => { const btn = document.getElementById('blog-search-btn'); if (btn && !btn.hidden) btn.click(); else document.getElementById('blog-search')?.focus(); };
            go();
            // The windows are hidden until they are arranged (fonts on a slow line), and a hidden box can't take the
            // cursor: it gets it again once they are.
            if (!document.documentElement.classList.contains('pb-arranged')) document.addEventListener('pbarranged', go, { once: true });
        }
        return true;
    };
    const routeFromHash = () => { if (location.hash.length > 1) { try { route(decodeURIComponent(location.hash.slice(1))); } catch (_) { /* malformed hash */ } } };
    routeFromHash();
    window.addEventListener('hashchange', routeFromHash);

    const keysToggle = document.getElementById('keys-toggle');
    if (keysToggle) {
        const sync = () => { keysToggle.checked = lettersOn(); document.getElementById('keys-letters')?.classList.toggle('keys-off', !lettersOn()); };
        keysToggle.addEventListener('change', () => { try { localStorage.setItem(KEYS_KEY, keysToggle.checked ? '1' : '0'); } catch (_) { /* ignore */ } sync(); });
        sync();
        // Switched in another tab: this one follows (settings are the site's, not the page's).
        window.addEventListener('storage', (e) => { if (e.key === KEYS_KEY || e.key === null) sync(); });
        window.addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
    }
    document.getElementById('tray-keys')?.addEventListener('click', () => openAndFocus(document.getElementById('keys-window')));

    const LETTERS = {
        '?': () => openAndFocus(document.getElementById('keys-window')),
        s: () => openAndFocus(document.getElementById('settings-main-window')),
        c: () => { document.getElementById('tray-clock')?.click(); const w = document.getElementById('zman-clock-window'); if (w) focusWindow(w); },
        e: () => document.getElementById('eink-toggle')?.click(),
        // T and L step through their lists, as W steps through the windows: Shift steps back.
        t: (back) => {
            const radios = [...document.querySelectorAll('#theme-setting-group input[name="theme"]')].filter((r) => !r.disabled);
            if (!radios.length) return;
            radios[(radios.findIndex((r) => r.checked) + (back ? -1 : 1) + radios.length) % radios.length].click();
        },
        l: (back) => {
            // Only the languages this page is in (a post lists them in <meta name="page-langs">):
            // choosing one it lacks lands back on English, so the key could never get past it.
            const has = (document.querySelector('meta[name="page-langs"]')?.content || '').split(',').map((s) => s.trim()).filter(Boolean);
            const items = [...document.querySelectorAll('#language-select-custom .custom-dropdown-item')].filter((i) => !has.length || has.includes(i.dataset.value));
            if (!items.length) return;
            const cur = document.documentElement.lang || 'en';
            items[(items.findIndex((i) => i.dataset.value === cur) + (back ? -1 : 1) + items.length) % items.length].click();
        },
        h: () => { if (location.pathname !== '/') location.href = '/'; },
        // The blog list's 🔍, pressed: here, where the page has the list (the home page, /blog/); else the home page's.
        '/': () => {
            const btn = document.getElementById('blog-search-btn');
            if (!btn) { location.href = '/#search'; return; }
            const w = btn.closest('.window');
            if (w) openAndFocus(w);
            if (btn.hidden) document.getElementById('blog-search')?.focus(); else btn.click();
        },
    };

    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const typing = isTyping(e.target);

        if (e.key === 'Escape' && !typing) {
            // An open menu owns Esc first.
            if (document.querySelector('.custom-dropdown-menu.show')) return;
            const w = currentWindow();
            const btn = w && w.querySelector(':scope > .title-bar .close-btn');
            if (!btn) return;
            e.preventDefault();
            btn.click();
            const rest = [...windows].filter(isOpen).sort((a, b) => (parseInt(b.style.zIndex) || 0) - (parseInt(a.style.zIndex) || 0));
            if (rest.length) focusWindow(rest[0]);
            return;
        }

        // Arrows move the window whose title bar has focus, or the window in front when nothing has focus
        // (unless something in it scrolls: then they scroll, as anywhere else).
        const onBar = e.target.classList && e.target.classList.contains('title-bar');
        if (/^Arrow/.test(e.key) && !typing && (onBar || nothingFocused())) {
            if (isMobile() || isTiled()) return;
            const w = onBar ? e.target.closest('.window') : currentWindow();
            if (!w || (!onBar && scrolls(w))) return;
            e.preventDefault();
            const step = e.shiftKey ? 96 : 24;
            const r = w.getBoundingClientRect();
            const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
            const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
            const p = clampPosition(w, r.left + dx, r.top + dy);
            w.style.left = `${p.x}px`; w.style.top = `${p.y}px`;
            saveLayout();
            return;
        }

        if (typing || !lettersOn() || e.key.length !== 1) return;
        if (e.key.toLowerCase() === 'w') {
            const open = [...windows].filter(isOpen);
            if (!open.length) return;
            e.preventDefault();
            // From the window in front when nothing has focus yet, so the first W moves on instead of choosing it again.
            const at = open.indexOf(currentWindow() || document.querySelector('.window.win-active'));
            focusWindow(open[(at + (e.shiftKey ? -1 : 1) + open.length) % open.length]);
            return;
        }
        const run = LETTERS[/^[?/]$/.test(e.key) ? e.key : e.key.toLowerCase()];
        if (!run) return;
        e.preventDefault();
        run(e.shiftKey && !/^[?/]$/.test(e.key));   // (? is itself a shifted key, and / is on some keyboards)
    });

    // --- Event Listener ---
    document.addEventListener('translationsReady', (event) => {
        const { translations, lang } = event.detail;
        initialize(translations, lang);

        let wasMobile = isMobile();
        let resizeTimer;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                const isNowMobile = isMobile();
                if (isNowMobile !== wasMobile) {
                    location.reload();
                }
            }, 250);
        });
    }, { once: true });

    if (window.translationsData) {
        const { translations, lang } = window.translationsData;
        initialize(translations, lang);
    }
}

setupStartMenu();
