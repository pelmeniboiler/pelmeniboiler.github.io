// This version is updated to manage theme/mode classes on both <html> and <body>
// to ensure consistency and support for existing CSS rules.
// It also includes logic to dynamically update the favicon color based on the theme.
// **REMOVED:** The redundant updateWelcomeText() function.

function setupSettings() {
    // Helper to quickly get elements by their ID
    const getElement = (id) => document.getElementById(id);

    // --- DOM ELEMENT REFERENCES ---
    const body = document.body;
    const docEl = document.documentElement; // Reference to <html> element

    // Pre-rendered ("built") per-language pages declare their baked-in language,
    // the base path shared by their sibling-language versions, and which
    // languages exist for that post. On these pages the text is already in the
    // DOM, so we must NOT re-fetch and re-translate (that would clobber it), and
    // the language switcher navigates between sibling pages instead of swapping
    // text in place. The hub has none of these metas and keeps its old behavior.
    const builtLang = document.querySelector('meta[name="built-lang"]')?.content || null;
    // The hub is pre-rendered in this language (build.mjs bakeHub); unlike
    // builtLang it does not pin the language, it only says what is already there.
    const bakedLang = document.querySelector('meta[name="baked-lang"]')?.content || null;
    const pageBase = document.querySelector('meta[name="page-base"]')?.content || null;
    const pageLangs = (document.querySelector('meta[name="page-langs"]')?.content || '')
        .split(',').map((s) => s.trim()).filter(Boolean);

    // Language dropdown elements
    const langDropdown = getElement('language-select-custom');
    const langDropdownToggle = langDropdown?.querySelector('.custom-dropdown-toggle');
    const langDropdownValue = getElement('language-select-value');
    const langDropdownMenu = langDropdown?.querySelector('.custom-dropdown-menu');
    const langDropdownItems = langDropdown?.querySelectorAll('.custom-dropdown-item');

    // Theme and mode control elements
    const einkToggle = getElement('eink-toggle');
    const themeRadios = document.querySelectorAll('input[name="theme"]');
    const settingsNavItems = document.querySelectorAll('.settings-nav li');

    // --- LOCALSTORAGE KEYS ---
    const THEME_KEY = 'pelmeniboiler-theme';
    const MODE_KEY = 'pelmeniboiler-mode';
    const LANG_KEY = 'pelmeniboiler-lang';
    const LAST_COLOR_THEME_KEY = 'pelmeniboiler-last-color-theme'; // To remember the last used color theme when switching back from e-ink mode

    // --- THEME CONFIGURATION ---
    const colorThemes = {
        funky: { random: true } // 'funky' is a special case that generates random colors
    };

    // --- STATE ---
    let loadedTranslations = {}; // To store all loaded language data

    // --- UPDATED FAVICON LOGIC ---
    /**
     * Replace the favicon <link> with a fresh node carrying `href`. Browsers
     * don't reliably repaint the tab icon when an existing link's href is just
     * mutated, so we swap the element each time (keeping its id).
     * @param {string} href - The new icon href (data URI or path).
     */
    function setFaviconHref(href) {
        const old = document.getElementById('dynamic-favicon');
        const link = document.createElement('link');
        link.id = 'dynamic-favicon';
        link.rel = 'icon';
        link.href = href;
        if (old) old.replaceWith(link);
        else document.head.appendChild(link);
    }

    /**
     * Updates the site's favicon based on the current theme's text color.
     * This version parses the SVG and directly manipulates its path elements
     * for a more robust result than regex replacement.
     */
    let faviconSeq = 0;   // only the newest call may set the icon: a theme picked meanwhile wins
    async function updateFavicon() {
        const faviconLink = document.getElementById('dynamic-favicon');
        if (!faviconLink) return; // Exit if the favicon link isn't in the HTML
        const mine = ++faviconSeq;

        try {
            // Read the active theme's colours.
            const cs = getComputedStyle(document.documentElement);
            const textColor = cs.getPropertyValue('--text-color').trim() || '#000000';
            const bgColor = (cs.getPropertyValue('--win-bg-color').trim() ||
                             cs.getPropertyValue('--bg-color').trim() || '#ffffff');
            const borderColor = cs.getPropertyValue('--border-color').trim() || textColor;

            // Default: bg tile with the logo in the text colour. For these themes,
            // invert the relationship — border colour tile, logo in the bg colour.
            const FAVICON_SWAP_THEMES = ['techelet', 'zelyonny', 'akai', 'tapuz'];
            const swap = FAVICON_SWAP_THEMES.some((t) => document.documentElement.classList.contains(`${t}-mode`));
            const tileColor = swap ? borderColor : bgColor;
            const logoColor = swap ? bgColor : textColor;

            // Fetch and parse the SVG logo.
            const response = await fetch('/logo/shzh.svg');
            if (!response.ok) throw new Error('Could not fetch SVG logo.');
            const svgDoc = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
            const svgElement = svgDoc.querySelector('svg');
            if (!svgElement) throw new Error('No SVG element found in the fetched file.');

            // IMPORTANT: the logo ships with an internal <style>.s0{fill:#000}</style>
            // and class="s0" paths. A stylesheet rule beats the fill *attribute* in
            // the SVG cascade, so setting fill alone left the mark stuck black (and
            // therefore invisible in dark mode). Strip the style + class so the
            // theme colour actually applies.
            svgElement.querySelectorAll('style').forEach((s) => s.remove());
            svgElement.querySelectorAll('path').forEach((path) => {
                path.removeAttribute('class');
                path.setAttribute('fill', logoColor);
            });

            const svgUri = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svgElement))}`;

            // Rasterize onto a canvas and export a PNG. PNG favicons render in every
            // browser (SVG data-URI favicons are flaky, e.g. Safari). We paint the
            // theme background first (so colour themes like Funky get a matching
            // tile and the mark is always visible regardless of the tab-bar colour),
            // then draw the text-coloured logo with a little padding.
            const size = 64;
            const img = new Image();
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = () => reject(new Error('Could not rasterize SVG.'));
                img.src = svgUri;
            });
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = tileColor;
            ctx.fillRect(0, 0, size, size);
            const pad = Math.round(size * 0.08);
            ctx.drawImage(img, pad, pad, size - 2 * pad, size - 2 * pad);
            if (mine === faviconSeq) setFaviconHref(canvas.toDataURL('image/png'));

        } catch (error) {
            console.error('Failed to update favicon:', error);
            // If anything goes wrong, fall back to the OS-adaptive static favicon.
            setFaviconHref('/logo/favicon.svg');
        }
    }
    // --- END UPDATED FAVICON LOGIC ---

    /**
     * Injects an SVG file's content directly into the DOM, replacing an <img> element.
     * This allows the SVG's colors to be manipulated with CSS variables.
     * @param {HTMLElement} imgElement - The <img> element to replace.
     * @param {string} svgPath - The path to the .svg file.
     */
    async function injectSVG(imgElement, svgPath) {
        if (!imgElement) return;
        try {
            const response = await fetch(svgPath);
            if (!response.ok) throw new Error(`SVG not found at ${svgPath}`);
            const svgText = await response.text();
            const parser = new DOMParser();
            const svgDoc = parser.parseFromString(svgText, 'image/svg+xml');
            const svgElement = svgDoc.querySelector('svg');
            if (svgElement) {
                // Copy ID and classes from the original image to the new SVG element
                svgElement.id = imgElement.id;
                imgElement.classList.forEach(c => svgElement.classList.add(c));
                imgElement.parentElement.replaceChild(svgElement, imgElement);
            }
        } catch (error) {
            console.error('Failed to inject SVG:', error);
        }
    }

    // Setup navigation tabs within the settings window
    if (settingsNavItems.length > 0) {
        settingsNavItems.forEach(item => {
            // Tabs are <li role="tab" tabindex="0"> (build/aria.mjs): make them
            // work from the keyboard, and keep aria-selected in step with .active.
            item.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.click(); }
            });
            item.addEventListener('click', () => {
                const targetId = `settings-page-${item.dataset.target}`;
                // Deactivate current tab and page
                document.querySelectorAll('.settings-page.active, .settings-nav li.active').forEach(activeEl => {
                    activeEl.classList.remove('active');
                });
                settingsNavItems.forEach((tab) => tab.setAttribute('aria-selected', String(tab === item)));
                // Activate new tab and page
                const targetPage = getElement(targetId);
                if (targetPage) targetPage.classList.add('active');
                item.classList.add('active');
            });
        });
    }

    /**
     * Enable/disable the colour theme presets (the stylesheet strikes a
     * disabled one through). Colour themes are only
     * valid in LCD mode, so they're disabled while e-ink mode is active. Called
     * both when the mode is toggled and on initial load (otherwise a page that
     * loads already in e-ink mode would show the colour presets selectable until
     * the toggle was flipped once).
     * @param {boolean} isEink - Whether e-ink mode is currently active.
     */
    function updateColorThemeAvailability(isEink) {
        const themeSettingGroup = getElement('theme-setting-group');
        if (!themeSettingGroup) return;
        themeSettingGroup.querySelectorAll('.color-theme').forEach(label => {
            const radio = label.querySelector('input');
            if (radio) radio.disabled = isEink;
        });
    }

    /**
     * Applies the display mode (e-ink or lcd) to the page.
     * @param {string} mode - The mode to apply ('eink' or 'lcd').
     */
    function applyMode(mode) {
        const isEink = mode === "eink";
        
        // **FIX:** Apply mode classes to BOTH <html> and <body> for consistency.
        // This ensures that CSS rules targeting either element will work correctly.
        docEl.classList.toggle("eink-mode", isEink);
        body.classList.toggle("eink-mode", isEink);
        docEl.classList.toggle("lcd-mode", !isEink);
        body.classList.toggle("lcd-mode", !isEink);

        if (einkToggle) einkToggle.checked = isEink;

        // Disable color theme options when in e-ink mode.
        updateColorThemeAvailability(isEink);

        const currentTheme = localStorage.getItem(THEME_KEY) || 'light';
        const isCurrentThemeColor = colorThemes.hasOwnProperty(currentTheme) || !['light', 'dark'].includes(currentTheme);

        // If switching to e-ink mode while a color theme is active, default to 'light' theme.
        if (isEink && isCurrentThemeColor) {
            applyTheme('light');
        } else if (!isEink && (docEl.classList.contains('light-mode') || docEl.classList.contains('dark-mode'))) {
             // If switching back to LCD from a monochrome theme, restore the last used color theme.
             const lastColorTheme = localStorage.getItem(LAST_COLOR_THEME_KEY) || 'funky';
             applyTheme(lastColorTheme);
        }

        localStorage.setItem(MODE_KEY, mode);

        // Let listeners (e.g. the e-ink ditherer) react to the mode change.
        document.dispatchEvent(new CustomEvent('einkmodechange', { detail: { isEink } }));
    }

    if (einkToggle) {
        einkToggle.addEventListener('change', () => {
            applyMode(einkToggle.checked ? "eink" : "lcd");
        });
    }

    // --- Gallery background: the photo-article gallery behind the desktop. In
    // colour (LCD) mode it's a slow slideshow that cuts (no fades); in e-ink mode it's a
    // single random photo, dithered (ordered, Bayer) to the theme, held still. ---
    const galleryToggle = getElement('gallery-toggle');
    const GALLERY_KEY = 'pelmeniboiler-gallery';
    let galleryBox = null, galleryLayers = [], galleryActive = 0,
        galleryPhotos = [], galleryIdx = 0, galleryTimer = null, galleryLoading = null,
        galleryCurrentSrc = null;

    const galleryRGB = (s) => (s.match(/\d+/g) || [0, 0, 0]).map(Number).slice(0, 3);
    // Read the theme's *target* ink/paper via a throwaway element, so a running
    // background-color/color transition can't hand us a mid-fade (tinted) colour
    // — that was what let the previous theme's colours bleed into the e-ink dither.
    function themeInkPaper() {
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;left:-9999px;visibility:hidden;transition:none;color:var(--text-color);background-color:var(--bg-color)';
        body.appendChild(probe);
        const pcs = getComputedStyle(probe);
        const ink = galleryRGB(pcs.color), paper = galleryRGB(pcs.backgroundColor);
        probe.remove();
        return { ink, paper };
    }
    // Dither one image to the theme's ink/paper and return it as a data URL.
    function galleryDither(img) {
        const { ink, paper } = themeInkPaper();
        const w = window.innerWidth, h = window.innerHeight;
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        const scale = Math.max(w / img.width, h / img.height);
        const dw = img.width * scale, dh = img.height * scale;
        ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        // Ordered (Bayer) dither, the same table as build/images.mjs.
        const B = [0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21];
        const id = ctx.getImageData(0, 0, w, h), d = id.data;
        for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 4) {
            const lum = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
            const c = lum > (B[(y & 7) * 8 + (x & 7)] + 0.5) * 4 ? paper : ink;
            d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
        }
        ctx.putImageData(id, 0, 0);
        return cv.toDataURL('image/png');
    }
    function galleryNext() {
        if (!galleryPhotos.length) return;
        const p = galleryPhotos[galleryIdx++ % galleryPhotos.length];
        const img = new Image();
        img.onload = () => {
            const nl = galleryLayers[galleryActive ^ 1];
            nl.style.backgroundImage = `url("${p.src}")`;
            nl.style.opacity = '1';
            galleryLayers[galleryActive].style.opacity = '0';
            galleryActive ^= 1;
            galleryCurrentSrc = p.src;
            // If Zikit is riding along, retint the UI to this photo's key colours.
            if (docEl.classList.contains('zikit-mode')) deriveZikitPalette(p.src);
        };
        img.src = p.src;
    }
    // Decide what to render based on the current display mode.
    function galleryRender() {
        clearInterval(galleryTimer); galleryTimer = null;
        if (!galleryPhotos.length) return;
        if (docEl.classList.contains('eink-mode')) {
            // Blank the layers first so no leftover colour photo flashes while the
            // dithered still is being computed; #gallery-bg's own bg (paper) shows.
            galleryLayers.forEach((l) => { l.style.opacity = '0'; l.style.backgroundImage = 'none'; });
            // One random photo, dithered, no motion, no colour.
            const p = galleryPhotos[Math.floor(Math.random() * galleryPhotos.length)];
            const img = new Image();
            img.onload = () => {
                galleryLayers[0].style.backgroundImage = `url("${galleryDither(img)}")`;
                galleryLayers[0].style.opacity = '1';
                galleryLayers[1].style.opacity = '0';
                galleryActive = 0;
            };
            img.src = p.src;
        } else {
            galleryNext();
            const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (!reduce) galleryTimer = setInterval(galleryNext, 9000);
        }
    }
    async function galleryStart() {
        if (!galleryBox) {
            galleryBox = document.createElement('div');
            galleryBox.id = 'gallery-bg';
            galleryBox.innerHTML = '<div class="gallery-layer"></div><div class="gallery-layer"></div>';
            body.appendChild(galleryBox);
            galleryLayers = [...galleryBox.children];
        }
        body.classList.add('gallery-mode');
        if (!galleryPhotos.length && !galleryLoading) {
            galleryLoading = fetch('/screensaver/photos.json').then((r) => r.json())
                .then((d) => { galleryPhotos = (d.photos || []).slice().sort(() => Math.random() - 0.5); })
                .catch(() => { galleryPhotos = []; });
        }
        await galleryLoading;
        galleryRender();
    }
    function galleryStop() {
        body.classList.remove('gallery-mode');
        clearInterval(galleryTimer); galleryTimer = null;
    }
    const galleryOn = localStorage.getItem(GALLERY_KEY) === '1';
    if (galleryToggle) galleryToggle.checked = galleryOn;
    if (galleryOn) galleryStart();
    if (galleryToggle) {
        galleryToggle.addEventListener('change', () => {
            localStorage.setItem(GALLERY_KEY, galleryToggle.checked ? '1' : '0');
            if (galleryToggle.checked) galleryStart(); else galleryStop();
        });
    }
    // --- Hidden developer tab: triple-click the tray's settings button. ---
    const DEV_TILES_KEY = 'pelmeniboiler-dev-tiles';
    function showDevTab(activate) {
        const nav = getElement('settings-nav-dev');
        if (!nav) return;
        nav.hidden = false;
        if (activate) nav.click();
    }
    // Keep the tab visible while the preview is on, so it can be switched off.
    if (document.documentElement.classList.contains('dev-tiles')) showDevTab(false);
    document.addEventListener('pelmeniboiler:devtab', () => showDevTab(true));
    const devTilesToggle = getElement('dev-tiles-toggle');
    if (devTilesToggle) {
        devTilesToggle.checked = document.documentElement.classList.contains('dev-tiles');
        devTilesToggle.addEventListener('change', () => {
            try {
                if (devTilesToggle.checked) localStorage.setItem(DEV_TILES_KEY, '1');
                else localStorage.removeItem(DEV_TILES_KEY);
            } catch (_) { /* storage unavailable */ }
            location.reload();
        });
    }
    getElement('dev-forget-layout-btn')?.addEventListener('click', () => {
        try {
            Object.keys(localStorage).filter((k) => k.startsWith('pelmeniboiler-layout:')).forEach((k) => localStorage.removeItem(k));
        } catch (_) { /* storage unavailable */ }
        location.reload();
    });
    const devInfo = getElement('dev-build-info');
    if (devInfo) {
        const v = document.querySelector('link[href*="pelmeni2025.css"]')?.getAttribute('href')?.split('v=')[1] || 'unversioned';
        devInfo.textContent = `assets ${v} · ${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`;
    }

    // Re-render (colour slideshow ↔ dithered still) whenever the display mode flips.
    document.addEventListener('einkmodechange', () => {
        if (body.classList.contains('gallery-mode')) galleryRender();
    });

    // --- Dynamic cursors: the baked --cur-* URIs (build/generate-cursors.mjs) are
    // per static theme; funky and zikit compute their colours at runtime, so we
    // regenerate the same cursor set live and set --cur-* inline on <html>. ---
    // CURSOR-SHAPES:START (written by build/generate-cursors.mjs from its shapes; npm run cursors)
    const { SHAPES: CURSOR_SHAPES, cursorURI } = (() => {
// --- Cursor shapes (24×24). Each is a function of (ink, halo) colours. ---------
// Every cursor CSS names (but auto and none), drawn in the theme's two colours: the ink, haloed in
// the background colour so it reads on anything. No cursor moves: the hourglass stands still.
// Each ends within 19px right of its hotspot (scripts/tooltip.js sets its labels 18px right of it).
// The author's pointing-hand design (viewBox 0 0 1080 1080; the hand's bbox is
// ~222,235 → 702,893). We crop to that bbox in the cursor and add a bg-colour
// halo under the text-colour fill (never a hardcoded #000 — the "black svg" bug).
const P_HAND = "m690.8 603.9l-49 201.1h-288.8v-265h93.29zm-291.27-287.01c-26.18 0-45.98-19.07-45.98-38.77 0-19.7 20.52-43.12 46.7-43.12 26.18 0 46.54 23.84 46.54 43.54 0 19.7-21.08 38.35-47.26 38.35zm47.34-39.38v262.49h-93.75v-262.49zm45.66 259.38c-26.18 0-45.98-19.07-45.98-38.77 0-19.7 20.53-43.12 46.71-43.12 26.18 0 46.53 23.84 46.53 43.54 0 19.7-21.08 38.35-47.26 38.35zm47.34-39.38v262.49h-93.74v-262.49zm46.65 56.38c-26.18 0-48.35-15.73-48.35-35.42 0-19.7 22.9-46.47 49.08-46.47 26.18 0 46.54 23.84 46.54 43.54 0 19.7-21.09 38.35-47.27 38.35zm47.35-39.38v262.49l-96.17-0.41c0 0-4.28-260.97-0.71-262.06zm29.75 85.54c-21.22 0-37.27-17.94-37.27-36.48 0-18.54 16.64-40.57 37.86-40.57 21.22 0 37.73 22.43 37.73 40.97 0 18.53-17.09 36.08-38.32 36.08zm38.38-37.05l-62.02 249.27h-76l62.02-249.27zm-60 239v91h-290v-91zm-353.17-232.19c-24.83 12.77-52.91 4.34-62.53-14.34-9.61-18.69-1.57-50.92 23.27-63.69 24.83-12.78 55.78-0.09 65.39 18.59 9.61 18.69-1.3 46.66-26.13 59.44zm25.7-60.45l128.06 249-88.93 45.73-128.06-248.99z";
// Her hand is a palm, then each finger as a round tip and a bar (index 1-2, middle 3-4, ring 5-6,
// little 7-8), the cuff (9) and the thumb (10-11). Grab and grabbing are her hand with its fingers
// moved: all of them up, open; the index down among the others, closed.
const handParts = (() => {
    let x = 0, y = 0;
    return P_HAND.split(/(?=m)/).map((p) => {
        const m = p.match(/^m(-?[\d.]+)[ ,]?(-?[\d.]+)/);
        x += +m[1]; y += +m[2];
        return { x, y, rest: p.slice(m[0].length) };
    });
})();
// A finger is raised by lengthening it from where it meets the palm, so its foot stays where she drew it:
// the tip moves up its line, the bar's top with it and the bar grows by as much. Lowered, it slides down.
const hand = (edit) => handParts.map((p, i) => {
    const e = edit[i] || {};
    return `M${+(p.x + (e.dx || 0)).toFixed(2)} ${+(p.y + (e.dy || 0)).toFixed(2)}${e.rest ? e.rest(p.rest) : p.rest}`;
}).join('');
const longer = (by) => (rest) => rest.replace('v262.49', `v${262.49 + by}`).replace('v-262.49', `v-${262.49 + by}`)
    .replace('c0 0-4.28-260.97-0.71-262.06', `c0 0-4.28-${260.97 + by}-0.71-${(262.06 + by).toFixed(2)}`);
const LITTLE = 130 / 249.27; // the little finger leans: raised 130 up its line, it moves right by 62.02 of every 249.27
const P_OPEN = hand({
    3: { dy: -200 }, 4: { dy: -200, rest: longer(200) },
    5: { dy: -180 }, 6: { dy: -180, rest: longer(180) },
    7: { dx: 62.02 * LITTLE, dy: -130 },
    8: { dx: 62.02 * LITTLE, dy: -130, rest: (r) => r.replace('l-62.02 249.27', `l${-(62.02 * (1 + LITTLE)).toFixed(2)} ${379.27}`).replace('l62.02-249.27', `l${(62.02 * (1 + LITTLE)).toFixed(2)}-379.27`) },
});
const P_FIST = hand({ 1: { dy: 220 }, 2: { dy: 220 } });
const handSVG = (d) => (k, h) => `<path d='${d}' fill='${h}' stroke='${h}' stroke-width='58' stroke-linejoin='round'/><path d='${d}' fill='${k}'/>`;

// A solid ink shape, haloed; ink lines, haloed; a shape in the background colour outlined in ink.
const solid = (d, k, h) => `<path d='${d}' fill='${k}' stroke='${h}' stroke-width='1.1' stroke-linejoin='round'/>`;
const lines = (d, k, h, w = 1.5) => `<path d='${d}' stroke='${h}' stroke-width='${w + 1.9}' fill='none' stroke-linecap='round' stroke-linejoin='round'/><path d='${d}' stroke='${k}' stroke-width='${w}' fill='none' stroke-linecap='round' stroke-linejoin='round'/>`;
const outlined = (d, k, h, w = 1.3) => `<path d='${d}' fill='${h}' stroke='${h}' stroke-width='${w + 2.3}' stroke-linejoin='round'/><path d='${d}' fill='${h}' stroke='${k}' stroke-width='${w}' stroke-linejoin='round'/>`;
const ink = (d, k, w = 1.3) => `<path d='${d}' stroke='${k}' stroke-width='${w}' fill='none' stroke-linecap='round'/>`;
const turn = (a, svg) => `<g transform='rotate(${a} 12 12)'>${svg}</g>`;
// The small arrow that copy's glyph sits beside: the arrows with something to say carry it.
const ARROW_S = 'M2,1 L2,13 L5.5,10 L8,15 L9.8,14.2 L7.3,9.3 L11.5,9.2 Z';
const arrowS = (k, h) => `<path d='${ARROW_S}' fill='${k}' stroke='${h}' stroke-width='1' stroke-linejoin='round'/>`;
const ring = (cx, cy, r) => `M${cx + r},${cy} A${r},${r} 0 1 1 ${cx - r},${cy} A${r},${r} 0 1 1 ${cx + r},${cy} Z`;
// The hourglass: glass in the background colour, ink bars, the sand half run through.
const hourglass = (k, h, w = 1.3) => outlined('M5.5,2 H18.5 V4.5 H17 C17,9 13.4,10.6 13.4,12 C13.4,13.4 17,15 17,19.5 H18.5 V22 H5.5 V19.5 H7 C7,15 10.6,13.4 10.6,12 C10.6,10.6 7,9 7,4.5 H5.5 Z', k, h, w)
    + `<path d='M5.5,2 H18.5 V4.5 H5.5 Z M5.5,19.5 H18.5 V22 H5.5 Z M9,7.2 H15 C14.3,9 12.7,10 12,11 C11.3,10 9.7,9 9,7.2 Z M8.4,19.5 C8.8,16.9 11,16 12,15.2 C13,16 15.2,16.9 15.6,19.5 Z' fill='${k}'/>`;
const DOUBLE = 'M2,12 L6.5,7.5 V10.5 H17.5 V7.5 L22,12 L17.5,16.5 V13.5 H6.5 V16.5 Z';
const toEdge = (k, h) => lines('M7,3 H17', k, h, 1.8) + solid('M12,5 L16.5,9.5 H13.5 V21 H10.5 V9.5 H7.5 Z', k, h);
const split = (k, h) => lines('M10.5,4 V20 M13.5,4 V20', k, h, 1.4) + solid('M2,12 L6,8 V10.8 H8.6 V13.2 H6 V16 Z M22,12 L18,16 V13.2 H15.4 V10.8 H18 V8 Z', k, h);
const lens = (k, h, d) => lines('M15,15 L20.5,20.5', k, h, 3) + outlined(ring(10, 10, 6.5), k, h, 1.6) + ink(d, k, 1.6);

// hotspot [x,y] is where the click actually lands. vb/w/h default to a 24×24 box.
const SHAPES = {
    default: { hot: [3, 2], fallback: 'auto', svg: (k, h) =>
        `<path d='M3,2 L3,20 L8,15.5 L11.5,22.5 L14.3,21.2 L10.9,14.6 L17,14.5 Z' fill='${k}' stroke='${h}' stroke-width='1.1' stroke-linejoin='round'/>` },
    'context-menu': { hot: [2, 1], fallback: 'context-menu', svg: (k, h) =>
        arrowS(k, h) + outlined('M11,10 H20 V21 H11 Z', k, h) + ink('M13,13.5 H18 M13,16 H18 M13,18.5 H18', k, 1.2) },
    help: { hot: [2, 1], fallback: 'help', svg: (k, h) =>
        arrowS(k, h) + outlined(ring(15.5, 16, 5.5), k, h) + ink('M13.8,14.6 C13.8,13.4 14.6,12.7 15.5,12.7 C16.5,12.7 17.3,13.4 17.3,14.4 C17.3,15.6 15.5,15.8 15.5,17.2', k, 1.4) + `<circle cx='15.5' cy='19.3' r='0.85' fill='${k}'/>` },
    // The author's pointing hand, cropped to its bbox, ink fill over a bg halo.
    pointer: { hot: [9, 2], fallback: 'pointer', vb: '176 188 572 752', w: 24, h: 32, svg: (k, h) =>
        `<path d='${P_HAND}' fill='${h}' stroke='${h}' stroke-width='58' stroke-linejoin='round'/><path d='${P_HAND}' fill='${k}'/>` },
    progress: { hot: [2, 1], fallback: 'progress', svg: (k, h) =>
        arrowS(k, h) + `<g transform='translate(9.6 9.4) scale(0.52)'>${hourglass(k, h, 2.2)}</g>` },
    wait: { hot: [12, 12], fallback: 'wait', svg: (k, h) => hourglass(k, h) },
    cell: { hot: [12, 12], fallback: 'cell', svg: (k, h) => outlined('M9,3 H15 V9 H21 V15 H15 V21 H9 V15 H3 V9 H9 Z', k, h) },
    crosshair: { hot: [12, 12], fallback: 'crosshair', svg: (k, h) => lines('M12,2 V9 M12,15 V22 M2,12 H9 M15,12 H22', k, h) },
    text: { hot: [12, 12], fallback: 'text', svg: (k, h) =>
        `<path d='M8,3 H16 M8,21 H16 M12,3 V21' stroke='${h}' stroke-width='3.4' fill='none' stroke-linecap='round'/><path d='M8,3 H16 M8,21 H16 M12,3 V21' stroke='${k}' stroke-width='1.5' fill='none' stroke-linecap='round'/>` },
    'vertical-text': { hot: [12, 12], fallback: 'vertical-text', svg: (k, h) => lines('M3,8 V16 M21,8 V16 M3,12 H21', k, h) },
    alias: { hot: [2, 1], fallback: 'alias', svg: (k, h) =>
        arrowS(k, h) + lines('M12.5,21 C12.5,16.5 14,14 17,14', k, h, 1.6) + solid('M16.5,10.5 L20.5,14 L16.5,17.5 Z', k, h) },
    // Arrow plus the two-rectangle "copy" glyph.
    copy: { hot: [2, 1], fallback: 'copy', svg: (k, h) =>
        `<path d='M2,1 L2,13 L5.5,10 L8,15 L9.8,14.2 L7.3,9.3 L11.5,9.2 Z' fill='${k}' stroke='${h}' stroke-width='1' stroke-linejoin='round'/><rect x='13' y='13' width='8' height='9' rx='1.3' fill='${h}' stroke='${k}' stroke-width='1.3'/><rect x='11' y='11' width='8' height='9' rx='1.3' fill='${h}' stroke='${k}' stroke-width='1.3'/>` },
    move: { hot: [12, 12], fallback: 'move', svg: (k, h) =>
        `<path d='M12,2 l3,3 h-2 v5 h5 v-2 l3,3 l-3,3 v-2 h-5 v5 h2 l-3,3 l-3,-3 h2 v-5 h-5 v2 l-3,-3 l3,-3 v2 h5 v-5 h-2 z' fill='${k}' stroke='${h}' stroke-width='1.1' stroke-linejoin='round'/>` },
    'no-drop': { hot: [2, 1], fallback: 'no-drop', svg: (k, h) =>
        arrowS(k, h) + outlined(ring(15.5, 16, 5.5), k, h, 1.6) + ink('M11.6,12.1 L19.4,19.9', k, 1.6) },
    'not-allowed': { hot: [12, 12], fallback: 'not-allowed', svg: (k, h) => lines(`${ring(12, 12, 8)} M6.4,6.4 L17.6,17.6`, k, h, 2.2) },
    grab: { hot: [12, 16], fallback: 'grab', vb: '176 188 610 752', w: 26, h: 32, svg: handSVG(P_OPEN) },
    grabbing: { hot: [12, 18], fallback: 'grabbing', vb: '176 188 572 752', w: 24, h: 32, svg: handSVG(P_FIST) },
    'all-scroll': { hot: [12, 12], fallback: 'all-scroll', svg: (k, h) =>
        solid(`M12,2 L15.5,6.5 H8.5 Z M12,22 L8.5,17.5 H15.5 Z M2,12 L6.5,8.5 V15.5 Z M22,12 L17.5,15.5 V8.5 Z ${ring(12, 12, 2)}`, k, h) },
    'col-resize': { hot: [12, 12], fallback: 'col-resize', svg: split },
    'row-resize': { hot: [12, 12], fallback: 'row-resize', svg: (k, h) => turn(90, split(k, h)) },
    'n-resize': { hot: [12, 12], fallback: 'n-resize', svg: toEdge },
    'e-resize': { hot: [12, 12], fallback: 'e-resize', svg: (k, h) => turn(90, toEdge(k, h)) },
    's-resize': { hot: [12, 12], fallback: 's-resize', svg: (k, h) => turn(180, toEdge(k, h)) },
    'w-resize': { hot: [12, 12], fallback: 'w-resize', svg: (k, h) => turn(270, toEdge(k, h)) },
    'ne-resize': { hot: [12, 12], fallback: 'ne-resize', svg: (k, h) => turn(45, toEdge(k, h)) },
    'nw-resize': { hot: [12, 12], fallback: 'nw-resize', svg: (k, h) => turn(315, toEdge(k, h)) },
    'se-resize': { hot: [12, 12], fallback: 'se-resize', svg: (k, h) => turn(135, toEdge(k, h)) },
    'sw-resize': { hot: [12, 12], fallback: 'sw-resize', svg: (k, h) => turn(225, toEdge(k, h)) },
    'ew-resize': { hot: [12, 12], fallback: 'ew-resize', svg: (k, h) => solid(DOUBLE, k, h) },
    'ns-resize': { hot: [12, 12], fallback: 'ns-resize', svg: (k, h) => turn(90, solid(DOUBLE, k, h)) },
    'nesw-resize': { hot: [12, 12], fallback: 'nesw-resize', svg: (k, h) => turn(-45, solid(DOUBLE, k, h)) },
    'nwse-resize': { hot: [12, 12], fallback: 'nwse-resize', svg: (k, h) => turn(45, solid(DOUBLE, k, h)) },
    'zoom-in': { hot: [10, 10], fallback: 'zoom-in', svg: (k, h) => lens(k, h, 'M7,10 H13 M10,7 V13') },
    'zoom-out': { hot: [10, 10], fallback: 'zoom-out', svg: (k, h) => lens(k, h, 'M7,10 H13') },
};

// One cursor as a CSS value: the SVG as a data URI (only what must be escaped is), its hotspot, and
// the browser's own of that name should the picture ever fail.
const cursorURI = (name, ink, halo) => {
    const { hot, fallback, svg, vb = '0 0 24 24', w = 24, h = 24 } = SHAPES[name];
    const doc = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='${vb}'>${svg(ink, halo)}</svg>`;
    return `url("data:image/svg+xml,${doc.replace(/[%#<>"]/g, (c) => encodeURIComponent(c))}") ${hot[0]} ${hot[1]}, ${fallback}`;
};
return { SHAPES, cursorURI };
})();
    // CURSOR-SHAPES:END
    const applyDynamicCursors = (ink, halo) => {
        for (const name of Object.keys(CURSOR_SHAPES)) docEl.style.setProperty(`--cur-${name}`, cursorURI(name, ink, halo));
    };
    const clearDynamicCursors = () => {
        for (const name of Object.keys(CURSOR_SHAPES)) docEl.style.removeProperty(`--cur-${name}`);
    };

    // --- Zikit theme: derive a palette from a gallery photo's key colours. ---
    const rgbToHsl = (r, g, b) => {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
        let h = 0, s = 0;
        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
            h /= 6;
        }
        return [h * 360, s, l];
    };
    const hsl = (h, s, l) => `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;

    // Sample a downscaled image, find its dominant vibrant colour + average
    // lightness, and compose a readable {bg, text, border, accent} palette that
    // leans light or dark to match the photo.
    function paletteFromImage(img) {
        const n = 28, cv = document.createElement('canvas'); cv.width = n; cv.height = n;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, n, n);
        const d = ctx.getImageData(0, 0, n, n).data;
        let sr = 0, sg = 0, sb = 0, cnt = 0; const buckets = {};
        for (let i = 0; i < d.length; i += 4) {
            const r = d[i], g = d[i + 1], b = d[i + 2];
            sr += r; sg += g; sb += b; cnt++;
            const key = `${r >> 5}_${g >> 5}_${b >> 5}`;
            const bk = buckets[key] || (buckets[key] = { n: 0, r: 0, g: 0, b: 0 });
            bk.n++; bk.r += r; bk.g += g; bk.b += b;
        }
        let dom = [30, 0.3, 0.5], score = -1;
        for (const k in buckets) {
            const bk = buckets[k], r = bk.r / bk.n, g = bk.g / bk.n, b = bk.b / bk.n;
            const [h, s, l] = rgbToHsl(r, g, b);
            const sc = bk.n * (0.2 + s) * (l > 0.12 && l < 0.9 ? 1 : 0.3);
            if (sc > score) { score = sc; dom = [h, s, l]; }
        }
        const [, , avgL] = rgbToHsl(sr / cnt, sg / cnt, sb / cnt);
        const dh = dom[0], sat = Math.min(0.6, Math.max(0.16, dom[1]));
        if (avgL < 0.5) {   // light text on a dark ground: the flags' dark is the ground (inv)
            return { inv: true, bg: hsl(dh, sat * 0.55, 0.14), text: hsl(dh, 0.22, 0.9),
                border: hsl(dh, Math.max(0.4, sat), 0.62), accent: hsl((dh + 32) % 360, Math.max(0.5, sat), 0.6) };
        }
        return { bg: hsl(dh, sat * 0.5, 0.92), text: hsl(dh, 0.35, 0.16),
            border: hsl(dh, Math.max(0.4, sat), 0.42), accent: hsl((dh + 32) % 360, Math.max(0.5, sat), 0.45) };
    }
    async function deriveZikitPalette(src) {
        if (!galleryPhotos.length) {
            if (!galleryLoading) {
                galleryLoading = fetch('/screensaver/photos.json').then((r) => r.json())
                    .then((d) => { galleryPhotos = (d.photos || []).slice().sort(() => Math.random() - 0.5); })
                    .catch(() => { galleryPhotos = []; });
            }
            await galleryLoading;
        }
        // Prefer the photo the gallery is currently showing, so the theme matches
        // what's on screen; otherwise sample a random one from the set.
        const source = src
            || (body.classList.contains('gallery-mode') && galleryCurrentSrc)
            || (galleryPhotos.length ? galleryPhotos[Math.floor(Math.random() * galleryPhotos.length)].src : null);
        if (!source) return; // nothing to sample → keep the neutral fallback
        const img = new Image();
        img.onload = () => {
            const pal = paletteFromImage(img);
            docEl.style.setProperty('--theme-bg-color', pal.bg);
            docEl.style.setProperty('--theme-text-color', pal.text);
            docEl.style.setProperty('--theme-border-color', pal.border);
            docEl.style.setProperty('--theme-accent-color', pal.accent);
            docEl.classList.toggle('flag-inv', !!pal.inv && docEl.classList.contains('zikit-mode'));
            applyDynamicCursors(pal.text, pal.bg);
            updateFavicon();
            if (docEl.classList.contains('eink-mode') && body.classList.contains('gallery-mode')) galleryRender();
        };
        img.src = source;
    }

    /**
     * Applies a specific theme to the page.
     * @param {string} theme - The name of the theme to apply (e.g., 'dark', 'funky').
     */
    function applyTheme(theme) {
        // Helper to get all theme-related classes from an element's class list.
        const themeClassesToRemove = (target) =>
            [...target.classList].filter(c => c.endsWith('-mode') && !['eink-mode', 'lcd-mode', 'gallery-mode'].includes(c));

        // **FIX:** Remove old theme classes from both <html> and <body>.
        docEl.classList.remove(...themeClassesToRemove(docEl));
        body.classList.remove(...themeClassesToRemove(body));
        
        // The theme's own stylesheet, if the build split it out and this page
        // hasn't linked it yet (theme-loader.js links the one active at load).
        const themeCss = window.pbThemeCss && window.pbThemeCss[theme];
        let themeLink = document.querySelector(`link[data-theme-css="${theme}"]`);
        if (themeCss && !themeLink) {
            themeLink = document.createElement('link');
            themeLink.rel = 'stylesheet'; themeLink.href = themeCss; themeLink.dataset.themeCss = theme;
            document.head.appendChild(themeLink);
        }
        // Its colours exist only once that stylesheet has loaded: anything that reads them
        // (the favicon, the e-ink gallery's dither) waits for it. Read sooner, they were the
        // last theme's: the favicon kept the old theme's colours, from the T key and settings alike.
        const themeReady = themeLink && !themeLink.sheet
            ? new Promise((done) => { themeLink.addEventListener('load', done, { once: true }); themeLink.addEventListener('error', done, { once: true }); })
            : Promise.resolve();
        // Until then the page is busy: the arrow with the hourglass.
        if (themeLink && !themeLink.sheet) { docEl.setAttribute('aria-busy', 'true'); themeReady.then(() => docEl.removeAttribute('aria-busy')); }

        // **FIX:** Add the new theme class to both <html> and <body>.
        docEl.classList.add(`${theme}-mode`);
        body.classList.add(`${theme}-mode`);
        // Flags in text take their dark from the darker of text and ground (styles/pelmeni2025.css, .fl): the text,
        // unless a palette picked below has light text.
        docEl.classList.remove('flag-inv');
        
        // Special handling for the 'funky' theme to generate random colors.
        if (theme === 'funky') {
            const randomHue = () => Math.floor(Math.random() * 360);
            const baseHue = randomHue();
            const accentHue = (baseHue + 150) % 360;
            // Random hues, but every pair that carries text is checked for real
            // (WCAG) contrast against the background: HSL lightness alone lies,
            // a "light" blue is darker than a "dark" yellow.
            const lumOf = (h, s, l) => {
                s /= 100; l /= 100;
                const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
                return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))
                    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
                    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
            };
            const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
            const light = Math.random() < 0.5;
            const bgLightness = light ? 68 + Math.random() * 20 : 10 + Math.random() * 20;
            const bgLum = lumOf(baseHue, 50, bgLightness);
            // From a starting lightness, move away from the background until it reads.
            const readable = (hue, sat, start) => { let l = start; while (ratio(lumOf(hue, sat, l), bgLum) < 4.5 && l > 0 && l < 100) l += light ? -2 : 2; return Math.max(0, Math.min(100, l)); };
            const textLightness = readable(baseHue, 15, light ? 18 : 82);
            const barLightness = readable(accentHue, 80, light ? 38 : 66);
            const accentLightness = readable(accentHue, 70, light ? 42 : 62);

            // Set CSS custom properties for the funky theme.
            docEl.style.setProperty('--theme-bg-color', `hsl(${baseHue}, 50%, ${bgLightness}%)`);
            docEl.style.setProperty('--theme-text-color', `hsl(${baseHue}, 15%, ${textLightness}%)`);
            docEl.style.setProperty('--theme-border-color', `hsl(${accentHue}, 80%, ${barLightness}%)`);
            docEl.style.setProperty('--theme-accent-color', `hsl(${accentHue}, 70%, ${accentLightness}%)`);
            docEl.classList.toggle('flag-inv', !light);
            applyDynamicCursors(`hsl(${baseHue}, 15%, ${textLightness}%)`, `hsl(${baseHue}, 50%, ${bgLightness}%)`);
            localStorage.setItem(LAST_COLOR_THEME_KEY, theme);
        } else if (theme === 'zikit') {
            // Zikit derives its palette from a gallery photo's key colours (async).
            deriveZikitPalette();
            localStorage.setItem(LAST_COLOR_THEME_KEY, theme);
        } else {
            // Clear any inline styles from the funky/zikit themes when switching away.
            docEl.style.removeProperty('--theme-bg-color');
            docEl.style.removeProperty('--theme-text-color');
            docEl.style.removeProperty('--theme-border-color');
            docEl.style.removeProperty('--theme-accent-color');
            clearDynamicCursors(); // fall back to the theme's baked --cur-* set

            // If the new theme is a color theme, save it as the last used one.
            if (theme !== 'light' && theme !== 'dark') {
                localStorage.setItem(LAST_COLOR_THEME_KEY, theme);
            }
        }
        
        // Update the radio button selection in the UI.
        const radioToCheck = document.querySelector(`input[name="theme"][value="${theme}"]`);
        if(radioToCheck) radioToCheck.checked = true;
        
        // Save the theme choice to localStorage.
        localStorage.setItem(THEME_KEY, theme);

        // Keep the PWA manifest on the theme's variant, so installing from this
        // session bakes in a matching icon. (Already-installed apps keep theirs.)
        const THEMED_MANIFESTS = ['light', 'dark', 'champagne', 'bubblegum', 'techelet', 'zelyonny', 'akai', 'rindswurst', 'tapuz'];
        const manifestLink = document.querySelector('link[rel="manifest"]');
        if (manifestLink) {
            manifestLink.href = THEMED_MANIFESTS.includes(theme) ? `/manifest-${theme}.json` : '/manifest.json';
        }

        // The favicon, in the theme's colours, once they're there (and only if this is still the theme).
        themeReady.then(() => {
            if (!docEl.classList.contains(`${theme}-mode`)) return;
            updateFavicon();
            // Keep the e-ink gallery still in sync with the theme's ink/paper (it's a
            // one-off dither, so it must be re-rendered when the palette changes).
            if (docEl.classList.contains('eink-mode') && body.classList.contains('gallery-mode')) galleryRender();
        });
    }

    if (themeRadios.length > 0) {
        themeRadios.forEach(radio => {
            radio.addEventListener('change', (e) => {
                if(e.target.checked) applyTheme(e.target.value);
            });
        });
    }

    /**
     * Deeply merges translation data from multiple sources.
     * @param {object} target - The object to merge into.
     * @param {object} source - The object to merge from.
     * @returns {object} The merged object.
     */
    function deepMerge(target, source) {
        if (!source) return target;
        for (const lang in source) {
            if (source.hasOwnProperty(lang)) {
                if (!target[lang]) target[lang] = {};
                Object.assign(target[lang], source[lang]);
            }
        }
        return target;
    }

    /**
     * Applies the loaded translations to all elements on the page with a 'data-key'.
     * @param {object} translations - The complete translation data object.
     * @param {string} lang - The language code to apply (e.g., 'en', 'he').
     */
    function applyTranslationsToPage(translations, lang) {
        if (!translations[lang]) lang = 'en'; // Fallback to English if the language is not found.
        
        // Translate elements with data-key for their innerHTML.
        document.querySelectorAll('[data-key]').forEach(elem => {
            const key = elem.getAttribute('data-key');
            if (!(translations[lang] && translations[lang][key])) return;
            // Already showing exactly this text (the page was built in this
            // language)? Leave the DOM alone: it carries build-time work — emoji
            // drawn as SVG, ARIA — that a raw rewrite would throw away.
            const probe = document.createElement('div');
            probe.innerHTML = translations[lang][key];
            const norm = (t) => t.replace(/\s+/g, ' ').trim();
            if (norm(probe.textContent) === norm(elem.textContent)) return;
            elem.innerHTML = translations[lang][key];
            // Draw any emoji now, before layout can paint them as text.
            if (window.pbEmoji) window.pbEmoji.convert(elem);
        });
        
        // Translate elements with data-title-key for their 'title' attribute (tooltips).
        document.querySelectorAll('[data-title-key]').forEach(elem => {
            const key = elem.getAttribute('data-title-key');
            if (translations[lang] && translations[lang][key]) elem.title = translations[lang][key];
        });
        // ...and data-alt-key for image alt text.
        document.querySelectorAll('[data-alt-key]').forEach(elem => {
            const key = elem.getAttribute('data-alt-key');
            const val = (translations[lang] && translations[lang][key]) || (translations.en && translations.en[key]);
            if (val) elem.alt = val.replace(/<[^>]*>/g, '');
        });

        // Set the language and direction on the root element for CSS and accessibility.
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';

        // Update the language dropdown display.
        if (langDropdownValue && langDropdownMenu) {
            const selectedItem = langDropdownMenu.querySelector(`.custom-dropdown-item[data-value="${lang}"]`);
            if (selectedItem) langDropdownValue.textContent = selectedItem.textContent;
            langDropdownMenu.querySelectorAll('.custom-dropdown-item').forEach((it) => it.setAttribute('aria-selected', String(it === selectedItem)));
        }

        // Save language choice and dispatch an event for other scripts to use the loaded translations.
        localStorage.setItem(LANG_KEY, lang);
        window.translationsData = { translations, lang };
        document.dispatchEvent(new CustomEvent('translationsReady', { detail: { translations, lang } }));
    }

    /**
     * Loads all necessary translation JSON files.
     * @param {string} lang - The target language to apply after loading.
     */
    async function loadAndSetLanguage(lang) {
        try {
            const globalTranslationsPath = '/localization/global.json';
            const pageSourceName = document.querySelector('meta[name="translation-source"]')?.content;
            const pageTranslationsPath = pageSourceName ? `/localization/${pageSourceName}.json` : null;

            // Start fetching the primary translation files.
            const globalPromise = fetch(globalTranslationsPath);
            const pagePromise = pageTranslationsPath ? fetch(pageTranslationsPath) : Promise.resolve(null);
            
            // The blog list's words from every article (titles, blurbs, and any key another
            // page borrows from an article): one small file the build gathers
            // (localization/blog-list.json), not every article's whole file. If it's
            // missing, fall back to the articles' own files, found via the manifest.
            let blogTranslationPromises = [];
            const blogListRes = await fetch('/localization/blog-list.json').catch(() => null);
            if (blogListRes && blogListRes.ok) {
                blogTranslationPromises = [Promise.resolve(blogListRes)];
            } else {
                const blogManifestRes = await fetch('/blog/blog-manifest.json').catch(() => null);
                if (blogManifestRes && blogManifestRes.ok) {
                    const blogManifest = await blogManifestRes.json();
                    if (Array.isArray(blogManifest)) {
                        const blogTranslationSources = [...new Set(blogManifest.map(post => post.translationSource).filter(Boolean))];
                        blogTranslationPromises = blogTranslationSources.map(source => fetch(`/localization/${source}.json`).catch(() => null));
                    }
                }
            }

            // Wait for all fetches to complete.
            const allResponses = await Promise.all([globalPromise, pagePromise, ...blogTranslationPromises]);
            const successfulResponses = allResponses.filter(Boolean).filter(res => res.ok);
            const allJsonData = await Promise.all(successfulResponses.map(res => res.json()));

            // Merge all loaded JSON data into a single object.
            loadedTranslations = allJsonData.reduce((acc, data) => deepMerge(acc, data), {});
            
            // Apply the final merged translations to the page.
            applyTranslationsToPage(loadedTranslations, lang);
        } catch (error) {
            console.error("Error loading translations:", error);
            applyTranslationsToPage({}, 'en'); // Fallback to empty English on error.
        }
    }

    /**
     * Determines the initial language from URL parameters, localStorage, or browser settings.
     * @returns {string} The language code to use.
     */
    function getInitialLanguage() {
        const urlParams = new URLSearchParams(window.location.search);
        const langFromUrl = urlParams.get('l');
        if (langFromUrl) {
            localStorage.setItem(LANG_KEY, langFromUrl);
            return langFromUrl;
        }
        return localStorage.getItem(LANG_KEY) || navigator.language.split('-')[0] || 'en';
    }

    /**
     * The main initialization function for the settings script.
     */
    async function initialize() {
        // Asynchronously inject SVGs.
        await Promise.all([
            injectSVG(getElement('logo-img'), '/logo/shzh.svg'),
            injectSVG(getElement('start-menu-logo'), '/logo/shzh.svg'),
            injectSVG(getElement('tray-logo-img'), '/logo/shzh.svg'),
            injectSVG(getElement('info-mark-img'), '/logo/shzh-8.svg')
        ]);
        
        // Sync UI controls to match the state already set by theme-loader.js.
        const isEink = docEl.classList.contains('eink-mode');
        if (einkToggle) einkToggle.checked = isEink;
        // Sync the colour-theme availability to the loaded mode (not just on toggle).
        updateColorThemeAvailability(isEink);

        const currentThemeClass = [...docEl.classList].find(c => c.endsWith('-mode') && !['eink-mode', 'lcd-mode'].includes(c));
        if (currentThemeClass) {
            const themeValue = currentThemeClass.replace('-mode', '');
            const radioToCheck = document.querySelector(`input[name="theme"][value="${themeValue}"]`);
            if(radioToCheck) radioToCheck.checked = true;
            // Open the theme folder that holds the current theme.
            const folder = radioToCheck?.closest('details.theme-folder');
            if (folder) folder.open = true;

            // Re-apply funky/zikit on load so they regenerate their dynamic palette
            // (funky = random, zikit = sampled from a gallery photo).
            if (themeValue === 'funky' || themeValue === 'zikit') {
                applyTheme(themeValue);
            }
        }
        
        // Load and apply the initial language.
        if (builtLang && !document.querySelector('meta[name="runtime-modules"]')) {
            // Fully pre-rendered page: both the article body AND the chrome
            // (settings / start-menu / share) are baked in `builtLang`, and there
            // are no runtime-injected demo modules needing translation. So we skip
            // the localization fetch entirely and just sync the UI state and
            // notify dependent scripts (e.g. share.js highlight restoration).
            docEl.lang = builtLang;
            docEl.dir = builtLang === 'he' ? 'rtl' : 'ltr';
            if (langDropdownValue && langDropdownMenu) {
                const selectedItem = langDropdownMenu.querySelector(`.custom-dropdown-item[data-value="${builtLang}"]`);
                if (selectedItem) langDropdownValue.textContent = selectedItem.textContent;
                langDropdownMenu.querySelectorAll('.custom-dropdown-item').forEach((it) => it.setAttribute('aria-selected', String(it === selectedItem)));
            }
            window.translationsData = { translations: {}, lang: builtLang };
            document.dispatchEvent(new CustomEvent('translationsReady', { detail: { translations: {}, lang: builtLang } }));
        } else {
            // Hub, or a built page that still has runtime demo modules to
            // translate: run the full pass. On a built page we force `builtLang`
            // (the URL fixes the language); re-applying it to the already-baked
            // body/chrome is idempotent, while the injected demos get translated.
            const initialLang = builtLang || getInitialLanguage();
            if (!builtLang && bakedLang && initialLang === bakedLang) {
                // The hub already shows this language: nothing to fetch. (The
                // strings load the first time another language is picked.)
                applyTranslationsToPage({}, initialLang);
            } else {
                await loadAndSetLanguage(initialLang);
            }
        }

        // Update the favicon on initial page load
        await updateFavicon();
    }
    
    // Setup the language dropdown interactivity.
    if (langDropdown) {
        // One place opens/closes the menu so aria-expanded can never drift.
        const setLangMenuOpen = (open) => {
            langDropdownMenu.classList.toggle('show', open);
            langDropdownToggle.setAttribute('aria-expanded', String(open));
        };
        langDropdownToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            setLangMenuOpen(!langDropdownMenu.classList.contains('show'));
        });
        langDropdownToggle.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') setLangMenuOpen(false);
        });
        langDropdownItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const lang = item.dataset.value;
                setLangMenuOpen(false);
                if (pageBase) {
                    // The choice is the visitor's language everywhere, not only this post's
                    // (the hub and other posts' pickers read it).
                    try { localStorage.setItem(LANG_KEY, lang); } catch (_) { /* storage unavailable */ }
                    // Built per-language page: navigate to the sibling-language
                    // page. If this post isn't translated into `lang`, fall back
                    // to English (or do nothing if even that doesn't exist).
                    if (pageLangs.length && !pageLangs.includes(lang)) {
                        if (pageLangs.includes('en')) window.location.href = `${pageBase}en/`;
                    } else {
                        window.location.href = `${pageBase}${lang}/`;
                    }
                } else {
                    // Hub: swap text in place (lazy translation).
                    loadAndSetLanguage(lang);
                }
            });
        });
        window.addEventListener('click', () => {
            if (langDropdownMenu.classList.contains('show')) setLangMenuOpen(false);
        });
    }

    // Escape hatch: clear every bit of client state this site keeps —
    // settings, easter eggs, notification prefs, offline caches, the service
    // worker itself — then reload fresh from the network. For anyone stuck in
    // liquid glass, a broken cache, or any other odd state.
    const resetBtn = getElement('reset-site-btn');
    if (resetBtn) {
        resetBtn.addEventListener('click', async () => {
            // The theme's dialog; if even that didn't load (the broken state this button is for), the press is the answer.
            if (window.pelmeniDialog && !await window.pelmeniDialog.confirm('Reset all site data (settings, caches, offline copy) and reload?')) return;
            try {
                Object.keys(localStorage)
                    .filter((k) => k.startsWith('pelmeniboiler') || k === 'graflectDictionaries')
                    .forEach((k) => localStorage.removeItem(k));
                if (window.caches) {
                    for (const key of await caches.keys()) await caches.delete(key);
                }
                if (navigator.serviceWorker) {
                    for (const reg of await navigator.serviceWorker.getRegistrations()) await reg.unregister();
                }
            } catch (e) { console.error('Reset ran into trouble (reloading anyway):', e); }
            location.reload();
        });
    }

    // Settings are the site's, not the page's. A page that was already open when they changed
    // elsewhere (another tab, or this page brought back by Back from the browser's
    // back-forward cache) takes them up again: theme-loader.js calls this on 'storage' and on
    // 'pageshow' from that cache. Only what differs is applied, so nothing is written back that
    // isn't already saved.
    window.pbSyncSettings = () => {
        let mode, theme, lang, gallery;
        try {
            mode = localStorage.getItem(MODE_KEY) || 'eink';
            theme = localStorage.getItem(THEME_KEY);
            lang = localStorage.getItem(LANG_KEY);
            gallery = localStorage.getItem(GALLERY_KEY) === '1';
        } catch (_) { return; }
        if (docEl.classList.contains('eink-mode') !== (mode === 'eink')) applyMode(mode);
        // As theme-loader.js picks it: e-ink has only light and dark.
        const want = mode === 'eink' && theme ? (theme === 'dark' ? 'dark' : 'light') : theme;
        if (want && !docEl.classList.contains(`${want}-mode`)) applyTheme(want);
        if (galleryToggle && galleryToggle.checked !== gallery) {
            galleryToggle.checked = gallery;
            if (gallery) galleryStart(); else galleryStop();
        }
        // A built page's address fixes its language; the hub follows the setting.
        if (!builtLang && lang && lang !== docEl.lang) loadAndSetLanguage(lang);
    };

    // Run the main initialization.
    initialize();

    // Make the playAudio function globally available if the music player exists.
    // Version 8: the album art is the button, and its ▶ turns to ⏸ while Telstar plays (and back when it stops).
    if(getElement('music-play-btn')) {
        const audioPlayer = getElement("audio");
        const art = getElement('music-art');
        const glyph = art?.querySelector('.music-glyph');
        const show = (playing) => {
            if (!glyph) return;
            glyph.textContent = playing ? '⏸' : '▶';
            if (window.pbEmoji) window.pbEmoji.convert(glyph);
            art.setAttribute('aria-pressed', playing ? 'true' : 'false');   // its name is Telstar; ▶ and ⏸ are decoration
        };
        if (audioPlayer) {
            audioPlayer.addEventListener('play', () => show(true));
            audioPlayer.addEventListener('pause', () => show(false));
            audioPlayer.addEventListener('ended', () => show(false));
            // Telstar still on its way: the button is busy until it plays.
            const busy = (on) => art && (on ? art.setAttribute('aria-busy', 'true') : art.removeAttribute('aria-busy'));
            audioPlayer.addEventListener('waiting', () => busy(true));
            for (const ev of ['playing', 'pause', 'ended', 'error']) audioPlayer.addEventListener(ev, () => busy(false));
        }
        window.playAudio = function() {
            if (!audioPlayer) return;
            if (audioPlayer.paused) {
                if (audioPlayer.readyState < 3 && art) art.setAttribute('aria-busy', 'true');
                audioPlayer.play().catch(e => { art?.removeAttribute('aria-busy'); console.error("Audio play failed:", e); });
            }
            else audioPlayer.pause();
        }
    }
}

// This script waits for the 'modulesLoaded' event from module-loader.js before running.
// This ensures that all HTML placeholders have been filled.
document.addEventListener('modulesLoaded', setupSettings);
