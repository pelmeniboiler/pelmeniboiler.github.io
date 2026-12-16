// /scripts/nav-fit.js
// A post's title in its .nav window takes at most three lines: a long one is set smaller, as
// small as it must be and no smaller (styles/article.css, #nav-window h1[data-fit]).
//
// Wrapping scales: a title set at size s in a column w wide breaks where it would at size ks in a
// column kw wide. So one number, the largest size that keeps it to three lines with its longest
// word whole, per column width, sets it for every width; CSS multiplies it by the column (cqi).
//
// The build works that number out from the body font's own widths (build/build.mjs, fontkit), so
// the first paint is right and pages without JS get it too. Here the same sum runs again in the
// reader's browser, with the font they actually see: a theme with its own font (Win98's Tahoma,
// WordArt's Comic Sans), or the title in another language.
//
// The subheadings' leading em spaces (the localization's &emsp;) become a padding the same width,
// so a subheading that wraps lines up under itself rather than under the margin.
//
// One file for both: the build imports it (it sets globalThis.pbNavFit and nothing else), the
// page loads it like any script (module-loader.js).
(function () {
    const LINES = 3;
    // A hair under the full column: the browser's widths round, and kerning across words differs.
    const SLACK = 0.96;
    const EM_SPACE = /^[\u2003]+/;
    // Scripts that break between any two characters (no spaces between words).
    const ANYWHERE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/u;

    /** The breakable pieces of a title: words, and every CJK character on its own. */
    function pieces(text) {
        const out = [];
        for (const word of text.trim().split(/\s+/).filter(Boolean)) {
            let run = '';
            for (const ch of word) {
                if (ANYWHERE.test(ch)) { if (run) out.push(run); out.push(ch); run = ''; }
                else run += ch;
            }
            if (run) out.push(run);
        }
        return out;
    }

    /**
     * The largest size, in column widths per em, at which `text` wraps in at most LINES lines with
     * no word cut. `measure(s)` is the width of s in em (at a font size of 1).
     */
    function ratio(text, measure) {
        const words = pieces(text);
        if (!words.length) return null;
        // Whether a space goes before each piece (not between two CJK characters).
        const gap = [];
        { let i = 0; const flat = text.trim();
          for (const w of words) { const at = flat.indexOf(w, i); gap.push(at > 0 && /\s/.test(flat[at - 1])); i = at + w.length; } }
        const widths = words.map(measure);
        const space = measure(' ');
        const lines = (s) => {
            let n = 1, x = 0;
            widths.forEach((w, i) => {
                const add = (x && gap[i] ? space : 0) + w;
                if (x && (x + add) * s > 1) { n++; x = w; } else x += add;
            });
            return n;
        };
        let hi = 1 / Math.max(...widths), lo = 0;
        if (lines(hi) <= LINES) return +(hi * SLACK).toFixed(4);
        for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (lines(mid) <= LINES) lo = mid; else hi = mid; }
        return +(lo * SLACK).toFixed(4);
    }

    /** Fit every .nav title in `doc` with `measureFor(h1)` → measure(s), and line up its subheadings. */
    function fit(doc, measureFor) {
        doc.querySelectorAll('#nav-window li > a').forEach((a) => {
            const lead = a.firstChild && a.firstChild.nodeType === 3 && a.firstChild.data.match(EM_SPACE);
            if (!lead) return;
            a.firstChild.data = a.firstChild.data.slice(lead[0].length);
            a.style.setProperty('--indent', String(lead[0].length));
        });
        doc.querySelectorAll('#nav-window li > h1').forEach((h1) => {
            const r = ratio(h1.textContent, measureFor(h1));
            if (r) h1.setAttribute('data-fit', String(r)); else h1.removeAttribute('data-fit');
            if (r) h1.style.setProperty('--fit', String(r));
        });
    }

    globalThis.pbNavFit = { ratio, fit, pieces };

    if (typeof document === 'undefined' || typeof window === 'undefined' || !window.HTMLElement) return;

    // In the browser: measure in the title's own font, on a canvas.
    const ctx = document.createElement('canvas').getContext('2d');
    const measureFor = (h1) => {
        const cs = getComputedStyle(h1);
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
        return (s) => ctx.measureText(s).width / 100;
    };
    const refit = () => fit(document, measureFor);
    let queued = false;
    const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; refit(); }); } };

    if (!document.querySelector('#nav-window li > h1')) return;
    soon();
    if (document.fonts) { document.fonts.ready.then(soon); document.fonts.addEventListener('loadingdone', soon); }
    // Another language's title, from settings.js.
    document.addEventListener('translationsReady', soon);
    // Another theme: its font is in its own stylesheet, which may still be on its way.
    new MutationObserver(() => {
        soon();
        document.querySelectorAll('link[data-theme-css]').forEach((l) => { if (!l.sheet) l.addEventListener('load', soon, { once: true }); });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'lang'] });
})();
