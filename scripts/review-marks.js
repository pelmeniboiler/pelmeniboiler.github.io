// A review's marks (Sofrut II's 📚, figure.review): the seal of recommendation and the stamp of quality.
// The post keeps only where each was pressed (style: --x, --y, --turn, set by Sofrut II where Wendy clicked);
// the drawing is filled in here, by the build (build.mjs) for the page, and by Sofrut II for the editor and
// its preview (there marked data-shown, never written). One drawing, in the theme's two colours.
//
// The seal: a serrated disc raised off the page (a solid shadow, as the windows have), SEAL OF RECOMMENDATION
// round the top, her motto round the bottom, the ShZh (logo/shzh.svg) in the middle.
// The stamp: rubber, its ink worn (styles/stamp-grain.svg as a mask), a check (or, not good, a cross) and the
// word QUALITY in the page's language (global.json review_quality).

export const SEAL_RING = 'SEAL OF RECOMMENDATION';
export const SEAL_MOTTO = 'צֵא וּלְמַד';   // "Go out and learn": Wendy's call to change.

// The ShZh's outline, from logo/shzh.svg's text.
export const shzhPathFrom = (svgText) => ((svgText || '').match(/<path[^>]*\sd="([^"]+)"/) || [])[1] || '';

export function sealSvg(shzh) {
    const pts = [];
    for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, r = i % 2 ? 53 : 57; pts.push(`${(60 + r * Math.cos(a)).toFixed(2)},${(60 + r * Math.sin(a)).toFixed(2)}`); }
    const edge = pts.join(' ');
    const dot = (x) => `<path d="M${x},57.2 L${x + 2.8},60 L${x},62.8 L${x - 2.8},60 Z"/>`;
    return '<svg class="review-seal-art" viewBox="-2 -2 127 127" aria-hidden="true" focusable="false">'
        + '<defs><path id="seal-top" d="M60,95.5 a35.5,35.5 0 1,1 0,-71 a35.5,35.5 0 1,1 0,71"/><path id="seal-foot" d="M18.5,60 a41.5,41.5 0 0,0 83,0"/></defs>'
        + `<polygon points="${edge}" transform="translate(3.5 3.5)" fill="currentColor"/>`
        + `<polygon points="${edge}" style="fill: var(--win-bg-color, #fff)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`
        + '<g fill="none" stroke="currentColor"><circle cx="60" cy="60" r="47.5" stroke-width="1.8"/><circle cx="60" cy="60" r="45" stroke-width="0.7"/><circle cx="60" cy="60" r="31" stroke-width="1.4"/><circle cx="60" cy="60" r="29" stroke-width="0.6"/></g>'
        + `<g fill="currentColor">${dot(19.5)}${dot(100.5)}</g>`
        + `<text fill="currentColor" font-size="6.9" font-weight="bold" letter-spacing="0.3"><textPath href="#seal-top" startOffset="50%" text-anchor="middle">${SEAL_RING}</textPath></text>`
        + `<text fill="currentColor" font-size="10" font-weight="bold" lang="he"><textPath href="#seal-foot" startOffset="50%" text-anchor="middle">${SEAL_MOTTO}</textPath></text>`
        + (shzh ? `<path d="${shzh}" transform="translate(41 41) scale(0.0475)" fill="currentColor"/>` : '')
        + '</svg>';
}

export const stampSvg = (quality) => '<svg class="review-stamp-art" viewBox="0 0 40 32" aria-hidden="true" focusable="false"><path d="'
    + (quality === 'bad' ? 'M8,5 L32,27 M32,5 L8,27' : 'M5,17 L15,27 L35,4')
    + '" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="square" stroke-linejoin="miter"/></svg>';

// Fill in every mark under root that has no drawing yet. shown: mark the drawings data-shown (Sofrut II).
export function fillReviewMarks(root, shzh, shown = false) {
    const mark = shown ? ' data-shown=""' : '';
    root.querySelectorAll('figure.review .review-seal').forEach((s) => {
        if (s.querySelector('.review-seal-art')) return;
        s.insertAdjacentHTML('afterbegin', sealSvg(shzh).replace('<svg ', `<svg${mark} `));
    });
    root.querySelectorAll('figure.review .review-stamp').forEach((s) => {
        if (s.querySelector('.review-stamp-art')) return;
        const fig = s.closest('figure.review');
        s.insertAdjacentHTML('afterbegin', stampSvg(fig && fig.getAttribute('data-quality')).replace('<svg ', `<svg${mark} `));
    });
}
