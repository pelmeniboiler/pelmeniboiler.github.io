// /scripts/scrollbar.js — the theme's scrollbar for the page, where the browser won't draw it.
//
// Chrome on Android (and other touch browsers) ignores ::-webkit-scrollbar for the page and draws its
// own grey overlay bar that fades in and out: not the theme's, and moving. Where that is so (the page
// scrolls but its scrollbar takes no room: an overlay), this hides the browser's and draws the site's
// own in its place, the same as everywhere else (styles/pelmeni2025.css, "OWN SCROLLBAR"): a track in
// the window colour, a bordered thumb, always shown, never fading. The thumb can be dragged; a tap on
// the track jumps there. module-loader.js loads it on touch screens only.

(function () {
    const root = document.documentElement;
    const scroller = document.scrollingElement || root;

    // Does the page's own scrollbar take room? Then the browser draws the theme's, and there is nothing to do.
    const overlay = () => root.clientWidth === window.innerWidth;
    if (!overlay()) return;

    root.classList.add('pb-own-sb');
    const track = document.createElement('div');
    track.id = 'pb-scrollbar';
    track.setAttribute('aria-hidden', 'true');
    const thumb = document.createElement('div');
    thumb.className = 'pb-sb-thumb';
    track.appendChild(thumb);
    document.body.appendChild(track);

    const MIN = 32;   // px: a thumb you can still put a finger on
    let geom = null;
    function draw() {
        const view = window.innerHeight, full = scroller.scrollHeight;
        const show = full > view + 1;
        track.hidden = !show;
        root.classList.toggle('pb-sb-shown', show);   // the page keeps the bar's width clear (the stylesheet)
        const h = track.clientHeight;
        if (!show || h <= 0) { geom = null; return; }
        const t = Math.max(MIN, Math.round(h * view / full));
        const room = full - view;
        const y = Math.round((h - t) * Math.min(1, Math.max(0, scroller.scrollTop / room)));
        thumb.style.height = `${t}px`;
        thumb.style.transform = `translateY(${y}px)`;
        geom = { h, t, room };
    }
    let queued = false;
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    if (window.ResizeObserver) new ResizeObserver(later).observe(document.body);
    // The launcher stepping away (html.launcher-away) changes where the track ends.
    new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ['class'] });
    draw();

    // Drag the thumb; a tap on the track puts the thumb's middle there. Jumps, never glides.
    const scrollFor = (thumbTop) => { if (geom) scroller.scrollTop = (thumbTop / Math.max(1, geom.h - geom.t)) * geom.room; };
    track.addEventListener('pointerdown', (e) => {
        if (!geom) return;
        e.preventDefault();
        const box = track.getBoundingClientRect();
        const onThumb = e.target === thumb;
        const grab = onThumb ? e.clientY - thumb.getBoundingClientRect().top : geom.t / 2;
        if (!onThumb) scrollFor(e.clientY - box.top - grab);
        track.setPointerCapture(e.pointerId);
        const move = (ev) => scrollFor(ev.clientY - box.top - grab);
        const up = () => { track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up); };
        track.addEventListener('pointermove', move);
        track.addEventListener('pointerup', up);
        track.addEventListener('pointercancel', up);
    });
})();
