// /scripts/share.js
// This script handles the logic for the share module with improved highlight linking: the light half,
// run on every page (the share button, the popup over a selection); share-tools.js is the rest.

function setupShareTools() {
    // --- Element References ---
    const sharePopup = document.getElementById('share-popup');
    if (!sharePopup) { return; }
    const shareCopyUrlBtn = document.getElementById('share-copy-url-btn');
    let currentSelectionRange = null;

    // Drawing a #highlight= link's highlight is share-tools.js, fetched only when a page opens on one.
    let toolsLoading = null;
    const tools = () => toolsLoading || (toolsLoading = new Promise((resolve, reject) => {
        if (window.pbShareTools) return resolve(window.pbShareTools);
        const s = document.createElement('script');
        s.src = '/scripts/share-tools.js';
        s.onload = () => resolve(window.pbShareTools);
        s.onerror = () => { toolsLoading = null; reject(new Error('share-tools.js failed to load')); };
        document.head.appendChild(s);
    }));

    // Both chain buttons just copy a link (Wendy: no share sheet). Done here, in the click itself,
    // so the browser still counts it as the reader's own act (Safari refuses a later write).
    function copyLink(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
        } else {
            fallbackCopy(text);
        }
    }
    function fallbackCopy(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (_) { /* nothing more to try */ }
        ta.remove();
    }
    // A tick on the button for a second: the copy happened.
    function tick(button, then) {
        if (button.dataset.ticked) return;              // a second click inside the second: still copied
        button.dataset.ticked = '1';
        const was = button.innerHTML;
        button.innerHTML = '<span class="symbol">✓</span>';
        if (window.pbEmoji) window.pbEmoji.convert(button);
        setTimeout(() => { button.innerHTML = was; delete button.dataset.ticked; if (then) then(); }, 1000);
    }

    // --- Popup on Text Selection Logic ---
    // This section is unchanged. It shows the share popup when text is selected.
    document.addEventListener('mouseup', (e) => {
        if (sharePopup.contains(e.target)) return;

        const selection = window.getSelection();
        const selectedText = selection.toString().trim();

        if (selectedText.length > 2) {
            currentSelectionRange = selection.getRangeAt(0);
            const rect = currentSelectionRange.getBoundingClientRect();
            
            sharePopup.style.left = `${rect.left + (rect.width / 2) - (sharePopup.offsetWidth / 2)}px`;
            let popupTop = window.scrollY + rect.top - sharePopup.offsetHeight - 15;
            
            if (popupTop < window.scrollY) {
                popupTop = window.scrollY + rect.bottom + 10;
            }
            sharePopup.style.top = `${popupTop}px`;
            sharePopup.style.display = 'flex';
        } else {
            if (!sharePopup.contains(e.target)) {
                 sharePopup.style.display = 'none';
            }
            currentSelectionRange = null;
        }
    });

    // --- Share Button Logic (unchanged) ---
    shareCopyUrlBtn.addEventListener('click', () => {
        if (!currentSelectionRange) return;

        const selectedText = currentSelectionRange.toString().trim();
        if (!selectedText) return;

        let anchorElement = currentSelectionRange.commonAncestorContainer;
        if (anchorElement.nodeType !== Node.ELEMENT_NODE) {
            anchorElement = anchorElement.parentElement;
        }
        while (anchorElement && !anchorElement.hasAttribute('data-key')) {
            anchorElement = anchorElement.parentElement;
        }

        const lang = localStorage.getItem('pelmeniboiler-lang') || 'en';
        const baseUrl = window.location.href.split('?')[0].split('#')[0];
        let url;

        if (anchorElement) {
            const dataKey = anchorElement.getAttribute('data-key');
            const preRange = document.createRange();
            preRange.selectNodeContents(anchorElement);
            preRange.setEnd(currentSelectionRange.startContainer, currentSelectionRange.startOffset);
            const start = preRange.toString().length;
            const end = start + currentSelectionRange.toString().length;
            url = `${baseUrl}?l=${lang}#highlight=${dataKey},${start},${end}`;
        } else {
            url = `${baseUrl}?l=${lang}#:~:text=${encodeURIComponent(selectedText)}`;
        }

        copyLink(url);
        currentSelectionRange = null;
        tick(shareCopyUrlBtn, () => { sharePopup.style.display = 'none'; });
    });

    // A #highlight= link: draw it once the page's words are in (the tools do the drawing).
    function applyHighlightFromUrl() {
        if (window.location.hash.startsWith('#highlight=')) tools().then((t) => t.applyHighlightFromUrl());
    }

    // --- Static Share Button Logic (unchanged) ---
    function initializeStaticShareButtons() {
        const galleryWindows = document.querySelectorAll('#gallery-window');
        galleryWindows.forEach(win => {
            const titleBar = win.querySelector('.title-bar');
            const closeButton = titleBar ? titleBar.querySelector('.close-btn') : null;

            if (!titleBar || !closeButton || titleBar.querySelector('.share-titlebar-btn')) {
                return;
            }
            
            const button = document.createElement('button');
            button.className = 'share-titlebar-btn';
            button.title = 'Copy link to page';
            button.setAttribute('data-title-key', 'share_copy_page_link_tooltip');
            button.innerHTML = `<span class="symbol">🔗</span>`;
            // Drawn as SVG now, not by the next observer tick: share's layout reads would
            // otherwise make the browser fetch the emoji font for the bare character.
            if (window.pbEmoji) window.pbEmoji.convert(button);

            titleBar.insertBefore(button, closeButton);

            button.addEventListener('click', (e) => {
                e.stopPropagation();
                const lang = localStorage.getItem('pelmeniboiler-lang') || 'en';
                const baseUrl = window.location.href.split('?')[0].split('#')[0];
                const url = `${baseUrl}?l=${lang}`;
                copyLink(url);
                tick(button);
            });
        });
    }
    
    // --- Initializations (unchanged) ---
    initializeStaticShareButtons();
    document.addEventListener('contentUpdated', initializeStaticShareButtons);
    document.addEventListener('translationsReady', applyHighlightFromUrl);
}

document.addEventListener('modulesLoaded', setupShareTools);
