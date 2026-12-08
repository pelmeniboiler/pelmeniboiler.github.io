// /scripts/share-tools.js
// The share tools' other half, loaded by share.js only when a #highlight= link is opened: drawing a
// shared highlight. (The chain buttons just copy a link, in share.js: no share sheet, Wendy.)
// Defines window.pbShareTools = { applyHighlightFromUrl }.
(function () {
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

    window.pbShareTools = { applyHighlightFromUrl };
})();
