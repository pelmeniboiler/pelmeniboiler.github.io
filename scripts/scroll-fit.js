// /scripts/scroll-fit.js — a post in a frame of scroll (build/scroll.mjs, bakeFrame). ACANTHUS draws the frame here, in a
// worker, at just the size the words come to, and again whenever they come to another (the reader's own font or size,
// something opened on the page, the window turned). A demonstration of ACANTHUS, so the browser always draws it: there's
// no frame drawn ahead to download, and a slow phone shows the words first and the frame when it's done.
(() => {
    const page = document.querySelector('.scroll-page'), frame = page && page.querySelector('.scroll-frame');
    if (!frame) return;
    const SPARE = 130;   // more than this left over, and the frame is too long for its words
    let worker = null, busy = false, again = false, live = null;   // live: { W, H, urls } of the frame drawn here
    const words = () => {   // how tall it would be with nothing left over
        const s = getComputedStyle(frame);
        return Math.ceil(frame.querySelector('.scroll-text').offsetHeight + frame.querySelector('.scroll-tail').offsetHeight + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom));
    };
    const fits = () => { const h = parseFloat(getComputedStyle(frame).getPropertyValue('--h')) || 0, n = words(); return h >= n && h - n <= SPARE; };
    const set = (o) => { for (const k of ['--w', '--h', '--frame', '--frame-edge', '--head', '--head-edge']) if (o && o[k]) frame.style.setProperty(k, o[k]); else frame.style.removeProperty(k); };
    const drop = () => { if (live) live.urls.forEach((u) => URL.revokeObjectURL(u)); live = null; };
    const check = () => {
        if (busy) { again = true; return; }
        if (live && live.room === page.clientWidth && fits()) return;
        set(null);
        if (page.classList.contains('drawn') && fits()) { drop(); return; }
        const W = Math.min(880, page.clientWidth), room = page.clientWidth;
        if (W < 200) return;
        page.classList.add('drawn');
        set({ '--w': `${W}px`, '--h': '0px', '--frame': 'none', '--frame-edge': 'none' });
        const H = words() + 24;
        busy = true;
        worker = worker || new Worker('/scripts/scroll-live.mjs', { type: 'module' });
        const done = () => { busy = false; if (again) { again = false; check(); } };
        worker.onerror = done;
        worker.onmessage = ({ data }) => {
            drop();
            const urls = [data.frame.ink, data.frame.edge, data.head.ink, data.head.edge].map((svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
            live = { room, urls };
            set({ '--w': `${W}px`, '--h': `${H}px`, '--frame': `url(${urls[0]})`, '--frame-edge': `url(${urls[1]})`, '--head': `url(${urls[2]})`, '--head-edge': `url(${urls[3]})` });
            done();
        };
        worker.postMessage({ W, H });
    };
    let wait;
    const soon = () => { clearTimeout(wait); wait = setTimeout(check, 250); };
    const start = () => document.fonts.ready.then(() => { const seen = new ResizeObserver(soon); seen.observe(page); seen.observe(frame.querySelector('.scroll-text')); });
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
