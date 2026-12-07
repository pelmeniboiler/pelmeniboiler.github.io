// /scripts/share-tools.js
// The share tools' heavy half, loaded by share.js the first time it's needed (text selected, the
// share button pointed at or focused, a #highlight= link opened): copying, the native share
// sheet with a picture of the selection, and drawing a shared highlight. Defines
// window.pbShareTools = { smartShare, copyToClipboard, applyHighlightFromUrl }.
(function () {
    // --- Clipboard Logic ---
    // This section is unchanged. It handles copying text to the clipboard.
    function copyToClipboard(text, message = 'Copied to clipboard!') {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                console.log(message);
            }).catch(err => {
                console.error('Async copy failed, falling back.', err);
                fallbackCopy(text);
            });
        } else {
            fallbackCopy(text);
        }
    }

    function fallbackCopy(text) {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.top = '0';
        textArea.style.left = '0';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
            document.execCommand('copy');
            console.log('Fallback: Copied to clipboard!');
        } catch (err) {
            console.error('Fallback: Oops, unable to copy', err);
        }
        document.body.removeChild(textArea);
    }

    // --- Share as image (canvas — no dependency) ---
    // Renders the selected text over the article's hero image (or the theme
    // colours when there's no image), then shares it via the Web Share API where
    // available, otherwise downloads the PNG. No selection => just the hero image.
    const cssVar = (name, fallback) =>
        getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

    function wrapText(ctx, text, maxWidth, maxLines) {
        const words = text.split(/\s+/);
        const lines = [];
        let line = '';
        for (const w of words) {
            const test = line ? line + ' ' + w : w;
            if (ctx.measureText(test).width > maxWidth && line) {
                lines.push(line); line = w;
                if (lines.length === maxLines) break;
            } else { line = test; }
        }
        if (line && lines.length < maxLines) lines.push(line);
        if (lines.length === maxLines) { // ran out of room → ellipsis
            let last = lines[maxLines - 1];
            while (last.length && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
            lines[maxLines - 1] = last + '…';
        }
        return lines;
    }

    function drawCover(ctx, img, W, H) {
        const ir = img.naturalWidth / img.naturalHeight, cr = W / H;
        let dw, dh;
        if (ir > cr) { dh = H; dw = H * ir; } else { dw = W; dh = W / ir; }
        ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }

    async function buildShareCanvas(text) {
        if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (_) { /* ignore */ } }
        const W = 1200, H = 630, pad = 84;
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext('2d');
        const hero = document.querySelector('article.content img');
        const heroReady = hero && hero.complete && hero.naturalWidth > 0;
        let overImage = false;
        if (heroReady) {
            drawCover(ctx, hero, W, H);
            if (text) { ctx.fillStyle = 'rgba(0,0,0,0.58)'; ctx.fillRect(0, 0, W, H); overImage = true; }
        } else {
            ctx.fillStyle = cssVar('--win-bg-color', cssVar('--bg-color', '#ffffff'));
            ctx.fillRect(0, 0, W, H);
        }
        const fg = overImage ? '#ffffff' : cssVar('--text-color', '#000000');
        const title = (document.querySelector('#title')?.textContent || document.title || '').trim();
        const main = text ? `“${text}”` : title;

        if (main) {
            ctx.fillStyle = fg;
            ctx.textBaseline = 'top';
            const fontSize = main.length > 170 ? 40 : main.length > 90 ? 50 : 62;
            ctx.font = `bold ${fontSize}px 'FrankRuhl', Garamond, Georgia, serif`;
            const lines = wrapText(ctx, main, W - pad * 2, 6);
            const lh = fontSize * 1.3;
            let y = Math.max(pad, (H - lines.length * lh - 70) / 2);
            for (const ln of lines) { ctx.fillText(ln, pad, y); y += lh; }
        }

        // Footer: article title (when the main text is a quote) + the site.
        ctx.font = "26px 'FrankRuhl', Georgia, serif";
        ctx.fillStyle = overImage ? 'rgba(255,255,255,0.85)' : cssVar('--text-color', '#000000');
        ctx.textBaseline = 'alphabetic';
        ctx.fillText((text && title ? title + '  ·  ' : '') + 'pelmeniboiler.github.io', pad, H - 46);
        return canvas;
    }

    // One "share" action, behind the chain button: on platforms that can share
    // files (mostly mobile), open the native share sheet with the generated image
    // AND the link; everywhere else, copy the link. `text` is the selection (or ''
    // for a whole-page share).
    async function smartShare(text, url, copyMessage) {
        if (navigator.canShare) {
            try {
                const canvas = await buildShareCanvas(text);
                const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
                const slug = location.pathname.split('/').filter(Boolean).slice(-2, -1)[0] || 'pelmeniboiler';
                const file = blob && new File([blob], `${slug}.png`, { type: 'image/png' });
                if (file && navigator.canShare({ files: [file] })) {
                    await navigator.share({ files: [file], url, title: document.title });
                    return;
                }
            } catch (e) {
                if (e && e.name === 'AbortError') return; // user dismissed the share sheet
                // otherwise fall through to copying the link
            }
        }
        copyToClipboard(url, copyMessage);
    }

    // --- [UPDATED] Highlighting Logic on Page Load ---
    // This function now applies a permanent style using the .shared-highlight class.
    function applyHighlightFromUrl() {
        const hash = window.location.hash;
        if (!hash.startsWith('#highlight=')) return;

        try {
            const params = hash.substring('#highlight='.length).split(',');
            if (params.length !== 3) return;

            const [dataKey, startStr, endStr] = params;
            const start = parseInt(startStr, 10);
            const end = parseInt(endStr, 10);

            if (isNaN(start) || isNaN(end)) return;

            const targetElement = document.querySelector(`[data-key="${dataKey}"]`);
            if (!targetElement) {
                console.warn(`Highlight target with data-key "${dataKey}" not found.`);
                return;
            }

            targetElement.scrollIntoView({ behavior: 'instant', block: 'center' });   // no motion: e-ink first

            const walker = document.createTreeWalker(targetElement, NodeFilter.SHOW_TEXT, null, false);
            
            let charCount = 0;
            let startNode, endNode, startOffset, endOffset;
            let currentNode;

            while (currentNode = walker.nextNode()) {
                const nodeLength = currentNode.textContent.length;
                
                if (startNode === undefined && start < charCount + nodeLength) {
                    startNode = currentNode;
                    startOffset = start - charCount;
                }

                if (endNode === undefined && end <= charCount + nodeLength) {
                    endNode = currentNode;
                    endOffset = end - charCount;
                    break;
                }
                charCount += nodeLength;
            }

            if (startNode && endNode) {
                const range = document.createRange();
                range.setStart(startNode, startOffset);
                range.setEnd(endNode, endOffset);

                // **MODIFIED**: Create a <span> with the .shared-highlight class from your CSS.
                // This makes the highlight permanent and theme-aware.
                const highlightSpan = document.createElement('span');
                highlightSpan.className = 'shared-highlight';
                
                try {
                    // Wrap the selected text range with the new span.
                    range.surroundContents(highlightSpan);
                } catch (e) {
                    // Fallback if surroundContents fails (e.g., range crosses complex element boundaries)
                    // Just select the text instead.
                    console.error("Could not wrap range with highlight span, falling back to selection.", e);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
            } else {
                console.warn("Could not resolve the highlight range from URL parameters.");
            }
        } catch (e) {
            console.error("Error applying highlight from URL:", e);
        }
    }

    window.pbShareTools = { smartShare, copyToClipboard, applyHighlightFromUrl };
})();
