// /scripts/share.js
// This script handles the logic for the share module with improved highlight linking: the light half,
// run on every page (the share button, the popup over a selection); share-tools.js is the rest.

function setupShareTools() {
    // --- Element References ---
    const sharePopup = document.getElementById('share-popup');
    if (!sharePopup) { return; }
    const shareCopyUrlBtn = document.getElementById('share-copy-url-btn');
    let currentSelectionRange = null;

    // The heavy half (copying, the share sheet and its picture, highlights) is share-tools.js,
    // fetched once, the first time anything here needs it, and early: as soon as text is
    // selected or the share button is pointed at, so it's there by the click.
    let toolsLoading = null;
    const tools = () => toolsLoading || (toolsLoading = new Promise((resolve, reject) => {
        if (window.pbShareTools) return resolve(window.pbShareTools);
        const s = document.createElement('script');
        s.src = '/scripts/share-tools.js';
        s.onload = () => resolve(window.pbShareTools);
        s.onerror = () => { toolsLoading = null; reject(new Error('share-tools.js failed to load')); };
        document.head.appendChild(s);
    }));
    const smartShare = (text, url, message) => tools().then((t) => t.smartShare(text, url, message));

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
            tools();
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
        let url, message;

        if (anchorElement) {
            const dataKey = anchorElement.getAttribute('data-key');
            const preRange = document.createRange();
            preRange.selectNodeContents(anchorElement);
            preRange.setEnd(currentSelectionRange.startContainer, currentSelectionRange.startOffset);
            const start = preRange.toString().length;
            const end = start + currentSelectionRange.toString().length;
            url = `${baseUrl}?l=${lang}#highlight=${dataKey},${start},${end}`;
            message = 'Precise link to selection copied!';
        } else {
            url = `${baseUrl}?l=${lang}#:~:text=${encodeURIComponent(selectedText)}`;
            message = 'Link to selection copied (fallback)!';
        }

        sharePopup.style.display = 'none';
        // One share action: native share sheet with the generated image where
        // supported, otherwise copy the link.
        smartShare(selectedText, url, message);
        currentSelectionRange = null;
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
            button.addEventListener('pointerenter', () => tools(), { once: true });
            button.addEventListener('focus', () => tools(), { once: true });

            button.addEventListener('click', (e) => {
                e.stopPropagation();
                const lang = localStorage.getItem('pelmeniboiler-lang') || 'en';
                const baseUrl = window.location.href.split('?')[0].split('#')[0];
                const url = `${baseUrl}?l=${lang}`;
                // Whole-page share: native sheet with the hero image where
                // supported, otherwise copy the page link.
                smartShare('', url, 'Page link with language copied!');

                const originalText = button.innerHTML;
                button.innerHTML = '✓';
                setTimeout(() => { button.innerHTML = originalText; }, 1000);
            });
        });
    }
    
    // --- Initializations (unchanged) ---
    initializeStaticShareButtons();
    document.addEventListener('contentUpdated', initializeStaticShareButtons);
    document.addEventListener('translationsReady', applyHighlightFromUrl);
}

document.addEventListener('modulesLoaded', setupShareTools);
